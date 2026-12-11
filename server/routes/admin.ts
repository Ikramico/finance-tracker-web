// Admin area. Every route needs a role from the database AND two-factor sign-in; every change needs a fresh authenticator
// code (step-up) and a reason, and is written to the audit log in the same transaction as the change.
import { Router } from 'express';
import { Q, batch } from '../db.js';
import { auditStmts, firstBrokenAuditRow } from '../audit.js';
import { activate } from '../billing/service.js';
import { bad, fail, isId, norm, numOrNull, param, wrap } from '../http.js';
import { hasRole, needReason, stepUp, type Role } from '../security/guards.js';
import { revokeAll } from '../security/sessions.js';

export const admin = Router();
const staff = hasRole('support', 'billing', 'owner');
const roleOnly = (...r: Role[]) => hasRole(...r, 'owner'); // owners can do everything

const who = (req: { user?: { id: number; u: string } }) => ({ actorUid: req.user!.id, actor: req.user!.u });
const userId = (req: Parameters<typeof param>[0]): number => {
  const id = param(req, 'id');
  if (!isId(id)) throw bad('No such user', 404);
  return Number(id);
};

admin.get('/summary', staff, wrap(async (_req, res) => {
  const [a] = await Q(
    `select (select count(*)::int from users) users,
            (select count(*)::int from subscriptions where status = 'active' and tier <> 'free' and (current_period_end is null or current_period_end > $1)) pro,
            (select count(*)::int from users where disabled) suspended,
            (select count(*)::int from payments where status = 'submitted') waiting,
            (select count(*)::int from ws where kind = 'group') groups,
            (select count(*)::int from agency) books`,
    [Date.now()],
  );
  res.json(a);
}));

// ---- users ----------------------------------------------------------------
admin.get('/users', roleOnly('support', 'billing'), wrap(async (req, res) => {
  const q = norm(req.query.q).replace(/[%_\\]/g, '');
  const rows = await Q(
    `select u.id, u.u, u.created, u.disabled, u.mfa_enabled, s.tier, s.current_period_end,
            (select count(*)::int from sessions x where x.uid = u.id and x.revoked_at is null and x.expires > $2) sessions,
            exists(select 1 from admin_roles r where r.uid = u.id) as staff
       from users u left join subscriptions s on s.uid = u.id
      where ($1 = '' or u.u like '%' || $1 || '%') order by u.created desc nulls last, u.id desc limit 200`,
    [q, Date.now()],
  );
  const now = Date.now();
  res.json(rows.map((x) => {
    const end = x.current_period_end == null ? null : Number(x.current_period_end);
    const active = x.tier && x.tier !== 'free' && (end === null || end > now);
    return { id: x.id, u: x.u, created: x.created ? Number(x.created) : null, disabled: x.disabled, mfa: x.mfa_enabled, plan: active ? x.tier : 'free', planUntil: active ? end : null, sessions: x.sessions, staff: x.staff };
  }));
}));

admin.post('/users/:id/suspend', roleOnly('support'), stepUp, wrap(async (req, res) => {
  const id = userId(req), on = !!req.body.on, reason = needReason(req.body.reason);
  const [t] = await Q('select id, u, disabled from users where id = $1', [id]);
  if (!t) throw bad('No such user', 404);
  if ((await Q('select 1 from admin_roles where uid = $1', [id])).length) throw bad('Remove their admin role first', 400);
  await batch([
    { text: 'update users set disabled = $1 where id = $2', params: [on, id] },
    { text: 'update sessions set revoked_at = $1 where uid = $2 and revoked_at is null and $3::boolean', params: [Date.now(), id, on] },
    ...auditStmts({ ...who(req), action: on ? 'admin.user_suspended' : 'admin.user_restored', targetType: 'user', targetId: id, reason, before: { disabled: t.disabled }, after: { disabled: on }, req }),
  ]);
  res.json({ ok: 1 });
}));

admin.post('/users/:id/revoke-sessions', roleOnly('support'), stepUp, wrap(async (req, res) => {
  const id = userId(req), reason = needReason(req.body.reason);
  const [t] = await Q('select id from users where id = $1', [id]);
  if (!t) throw bad('No such user', 404);
  await revokeAll(id);
  await batch(auditStmts({ ...who(req), action: 'admin.sessions_revoked', targetType: 'user', targetId: id, reason, req }));
  res.json({ ok: 1 });
}));

// A plan given by hand (a gift, a correction). Paid plans arrive through payments instead.
admin.post('/users/:id/plan', roleOnly('billing'), stepUp, wrap(async (req, res) => {
  const id = userId(req), tier = req.body.tier === 'pro' ? 'pro' : req.body.tier === 'free' ? 'free' : null, reason = needReason(req.body.reason);
  if (!tier) throw bad('Plan must be free or pro');
  const days = Math.min(Math.max(0, Math.round(numOrNull(req.body.days) ?? 0)), 3650), now = Date.now();
  const [t] = await Q('select u.id, s.tier, s.current_period_end from users u left join subscriptions s on s.uid = u.id where u.id = $1', [id]);
  if (!t) throw bad('No such user', 404);
  const end = tier === 'free' ? null : days > 0 ? now + days * 864e5 : null; // pro with 0 days = no end date
  await batch([
    { text: `insert into subscriptions(uid, tier, status, current_period_end, source, updated) values($1, $2, 'active', $3, 'admin', $4)
             on conflict (uid) do update set tier = excluded.tier, status = 'active', current_period_end = excluded.current_period_end, source = 'admin', updated = excluded.updated`, params: [id, tier, end, now] },
    ...auditStmts({ ...who(req), action: 'admin.plan_set', targetType: 'user', targetId: id, reason, before: { tier: t.tier ?? 'free', end: t.current_period_end ?? null }, after: { tier, end }, req, alert: true }),
  ]);
  res.json({ ok: 1 });
}));

// ---- payments (the exceptions queue) ----------------------------------------
admin.get('/payments', roleOnly('billing'), wrap(async (req, res) => {
  const st = ['pending', 'submitted', 'succeeded', 'failed', 'revoked'].includes(String(req.query.status)) ? String(req.query.status) : 'submitted';
  const rows = await Q(
    `select p.id, u.u, p.plan, p.amount, p.provider, p.status, p.trx_id, p.created, p.submitted_at, p.verified_at, p.decided_by, p.reason, p.note
       from payments p join users u on u.id = p.uid where p.status = $1 order by p.created desc limit 200`,
    [st],
  );
  res.json(rows.map((r) => ({ ...r, created: Number(r.created), submitted_at: r.submitted_at ? Number(r.submitted_at) : null, verified_at: r.verified_at ? Number(r.verified_at) : null })));
}));

admin.get('/sms-events', roleOnly('billing'), wrap(async (_req, res) => {
  const rows = await Q('select id, received, trx_id, amount, matched_payment, payload from payment_events where provider = $1 order by id desc limit 100', ['sms']);
  res.json(rows.map((r) => ({ id: Number(r.id), received: Number(r.received), trx_id: r.trx_id, amount: r.amount == null ? null : Number(r.amount), matched: r.matched_payment, from: r.payload?.from })));
}));

const paymentId = (req: Parameters<typeof param>[0]): string => {
  const id = param(req, 'id');
  if (!/^[0-9a-f-]{36}$/.test(id)) throw bad('Payment not found', 404);
  return id;
};

admin.post('/payments/:id/approve', roleOnly('billing'), stepUp, wrap(async (req, res) => {
  const id = paymentId(req), reason = needReason(req.body.reason);
  const ok = await activate(id, 'admin:' + req.user!.u);
  if (!ok) throw bad('That payment is not waiting for approval');
  await batch(auditStmts({ ...who(req), action: 'admin.payment_approved', targetType: 'payment', targetId: id, reason, req, alert: true }));
  res.json({ ok: 1 });
}));

admin.post('/payments/:id/reject', roleOnly('billing'), stepUp, wrap(async (req, res) => {
  const id = paymentId(req), reason = needReason(req.body.reason);
  const [p] = await Q("select status from payments where id = $1 and status in ('pending', 'submitted')", [id]);
  if (!p) throw bad('That payment is not waiting');
  await batch([
    { text: "update payments set status = 'failed', reason = $2, decided_by = $3 where id = $1 and status in ('pending', 'submitted')", params: [id, reason, 'admin:' + req.user!.u] },
    ...auditStmts({ ...who(req), action: 'admin.payment_rejected', targetType: 'payment', targetId: id, reason, req }),
  ]);
  res.json({ ok: 1 });
}));

// Takes back a payment that turned out to be fake: its days come off the person's plan.
admin.post('/payments/:id/revoke', roleOnly('billing'), stepUp, wrap(async (req, res) => {
  const id = paymentId(req), reason = needReason(req.body.reason), now = Date.now();
  const [p] = await Q("select p.uid, pl.period_days from payments p join plans pl on pl.code = p.plan where p.id = $1 and p.status = 'succeeded'", [id]);
  if (!p) throw bad('Only a completed payment can be revoked');
  await batch([
    { text: "update payments set status = 'revoked', reason = $2, decided_by = $3 where id = $1 and status = 'succeeded'", params: [id, reason, 'admin:' + req.user!.u] },
    { text: 'update subscriptions set current_period_end = greatest($2::bigint, current_period_end - $3::bigint), updated = $2::bigint where uid = $1 and current_period_end is not null', params: [p.uid, now, Number(p.period_days) * 864e5] },
    ...auditStmts({ ...who(req), action: 'admin.payment_revoked', targetType: 'payment', targetId: id, reason, req, alert: true }),
  ]);
  res.json({ ok: 1 });
}));

// ---- plans and prices ----------------------------------------------------------
admin.get('/plans', roleOnly('billing'), wrap(async (_req, res) => {
  res.json(await Q('select code, tier, name, price_bdt, period_days, active from plans order by pos'));
}));
admin.put('/plans/:code', roleOnly('billing'), stepUp, wrap(async (req, res) => {
  const code = param(req, 'code'), reason = needReason(req.body.reason);
  const price = Math.round(numOrNull(req.body.price_bdt) ?? -1), active = !!req.body.active;
  if (price < 0 || price > 1_000_000) throw bad('Enter a price in taka');
  if (active && price === 0) throw bad('A plan on sale needs a price above 0');
  const [old] = await Q('select code, price_bdt, active from plans where code = $1', [code]);
  if (!old) throw bad('No such plan', 404);
  await batch([
    { text: 'update plans set price_bdt = $2, active = $3 where code = $1', params: [code, price, active] },
    ...auditStmts({ ...who(req), action: 'admin.plan_updated', targetType: 'plan', targetId: code, reason, before: { price: old.price_bdt, active: old.active }, after: { price, active }, req, alert: true }),
  ]);
  res.json({ ok: 1 });
}));

// ---- staff roles ----------------------------------------------------------------
admin.get('/roles', roleOnly(), wrap(async (_req, res) => {
  res.json(await Q('select u.id, u.u, r.role, r.granted_by, r.granted_at from admin_roles r join users u on u.id = r.uid order by u.u, r.role'));
}));
admin.post('/roles', roleOnly(), stepUp, wrap(async (req, res) => {
  const role = ['support', 'billing', 'owner'].includes(req.body.role) ? (req.body.role as Role) : null, reason = needReason(req.body.reason);
  if (!role) throw bad('Role must be support, billing or owner');
  const [t] = await Q('select id, u, mfa_enabled from users where u = $1', [norm(req.body.u)]);
  if (!t) throw bad('No user with that username', 404);
  if (!t.mfa_enabled) throw bad('That person must turn on two-factor sign-in first.');
  await batch([
    { text: 'insert into admin_roles(uid, role, granted_by, granted_at) values($1, $2, $3, $4) on conflict do nothing', params: [t.id, role, req.user!.u, Date.now()] },
    ...auditStmts({ ...who(req), action: 'admin.role_granted', targetType: 'user', targetId: t.id, reason, after: { role }, req, alert: true }),
  ]);
  res.json({ ok: 1 });
}));
admin.delete('/roles/:id/:role', roleOnly(), stepUp, wrap(async (req, res) => {
  const id = userId(req), role = param(req, 'role'), reason = needReason(req.body.reason);
  if (role === 'owner') {
    const [n] = await Q("select count(*)::int n from admin_roles where role = 'owner'");
    if (Number(n?.n) <= 1) return fail(res, 400, 'There must always be one owner');
  }
  await batch([
    { text: 'delete from admin_roles where uid = $1 and role = $2', params: [id, role] },
    { text: 'update sessions set expires = least(expires, $2::bigint) where uid = $1 and revoked_at is null', params: [id, Date.now()] }, // admin sessions end now
    ...auditStmts({ ...who(req), action: 'admin.role_revoked', targetType: 'user', targetId: id, reason, before: { role }, req, alert: true }),
  ]);
  res.json({ ok: 1 });
}));

// ---- audit log -----------------------------------------------------------------
admin.get('/audit', roleOnly('support', 'billing'), wrap(async (req, res) => {
  const before = numOrNull(req.query.before);
  const rows = await Q(
    `select id, ts, actor, action, target_type, target_id, reason, before, after from audit_log where ($1::bigint is null or id < $1::bigint) order by id desc limit 100`,
    [before],
  );
  res.json(rows.map((r) => ({ ...r, id: Number(r.id), ts: Number(r.ts) })));
}));
admin.get('/audit/verify', roleOnly(), wrap(async (_req, res) => {
  const broken = await firstBrokenAuditRow();
  const [n] = await Q('select count(*)::int n from audit_log');
  res.json({ ok: broken === null, brokenAt: broken, rows: Number(n?.n) });
}));
