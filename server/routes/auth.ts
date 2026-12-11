import { Router } from 'express';
import QRCode from 'qrcode';
import { Q } from '../db.js';
import { audit } from '../audit.js';
import { env } from '../env.js';
import { entitlementOf } from '../billing/entitlement.js';
import { bad, fail, norm, param, wrap } from '../http.js';
import { redeem } from '../invites.js';
import { signedIn } from '../security/guards.js';
import { beginEnrol, looksLikeRecoveryCode, newRecoveryCodes, recoveryLeft, storeRecoveryCodes, useRecoveryCode, verifyTotp } from '../security/mfa.js';
import { burnTime, checkNewPassword, hashPassword, verifyPassword } from '../security/passwords.js';
import { clearFails, guard, recordFail } from '../security/ratelimit.js';
import { clientIp } from '../security/request.js';
import { clearCookie, createSession, listSessions, markStepUp, revokeAll, revokeCurrent, revokeOne } from '../security/sessions.js';

export const auth = Router();

/** What the app needs to know about the signed-in account. */
export async function meOf(uid: number) {
  const [u] = await Q('select u, created, mfa_enabled, q, a from users where id = $1', [uid]);
  if (!u) return null;
  const [ent, roles, left, total] = await Promise.all([
    entitlementOf(uid),
    Q('select role from admin_roles where uid = $1', [uid]),
    recoveryLeft(uid),
    Q('select count(*)::int n from recovery_codes where uid = $1', [uid]),
  ]);
  return {
    u: u.u as string,
    plan: ent.plan,
    planUntil: ent.until,
    created: u.created ? Number(u.created) : null,
    mfa: !!u.mfa_enabled,
    roles: roles.map((r) => r.role as string),
    recoveryLeft: left,
    // Accounts from the first version still have a security question until they save recovery codes.
    legacyRecovery: !!(u.q && u.a) && Number(total[0]?.n ?? 0) === 0,
  };
}

const USERNAME = /^[a-z0-9._-]{3,30}$/;
const failKeys = (u: string, ip: string): Array<[string, number]> => [[`login:u:${u}`, 10], [`login:ip:${ip}`, 30]];

auth.post('/register', wrap(async (req, res) => {
  if (!env.allowRegister) return fail(res, 403, 'Sign-up is closed');
  const u = norm(req.body.u), ip = clientIp(req);
  if (!USERNAME.test(u)) throw bad('Username: 3 to 30 characters, letters, numbers, dot, dash or underscore');
  await guard([[`reg:ip:${ip}`, Number(process.env.REGISTER_FREE_PER_IP ?? 20)]]); // shared mobile-network IPs are common, so this is generous
  const pw = await checkNewPassword(req.body.pw);
  let id = 0;
  try {
    id = Number((await Q('insert into users(u, pw, created, pw_changed) values($1, $2, $3, $3) returning id', [u, await hashPassword(pw), Date.now()]))[0]!.id);
  } catch (e) {
    if ((e as { code?: string }).code === '23505' || /unique|duplicate/i.test(String((e as Error).message))) {
      await recordFail(`reg:ip:${ip}`);
      throw bad('That username is taken');
    }
    throw e;
  }
  await recordFail(`reg:ip:${ip}`);
  const codes = newRecoveryCodes();
  await storeRecoveryCodes(id, codes);
  let joined = null;
  if (req.body.invite) joined = await redeem(id, req.body.invite).catch(() => null);
  await createSession(req, res, id, false);
  await audit({ actorUid: id, actor: u, action: 'auth.register', targetType: 'user', targetId: id, req });
  // The recovery codes are shown once, now.
  res.json({ me: await meOf(id), recoveryCodes: codes, joined });
}));

auth.post('/login', wrap(async (req, res) => {
  const u = norm(req.body.u), pw = String(req.body.pw ?? ''), code = req.body.code, ip = clientIp(req);
  const keys = failKeys(u, ip);
  await guard(keys);
  const [x] = await Q('select id, u, pw, disabled, mfa_enabled from users where u = $1', [u]);
  const v = x ? await verifyPassword(pw, x.pw) : (await burnTime(pw), { ok: false, rehash: false });
  if (!x || !v.ok) {
    await recordFail(keys[0]![0], keys[1]![0]);
    if (x) await audit({ actorUid: x.id, actor: u, action: 'auth.login_failed', targetType: 'user', targetId: x.id, req });
    throw bad('Wrong username or password', 401);
  }
  if (x.disabled) throw bad('This account is suspended. Contact the administrator.', 403);
  let usedRecovery = false;
  if (x.mfa_enabled) {
    if (!code) {
      res.json({ mfa: true });
      return;
    }
    usedRecovery = looksLikeRecoveryCode(code);
    const ok = usedRecovery ? await useRecoveryCode(x.id, code) : await verifyTotp(x.id, code);
    if (!ok) {
      await recordFail(keys[0]![0], keys[1]![0]);
      await audit({ actorUid: x.id, actor: u, action: 'auth.mfa_failed', targetType: 'user', targetId: x.id, req });
      throw bad('That code is not right', 401, 'BAD_CODE');
    }
  }
  await clearFails(keys[0]![0]);
  if (v.rehash) await Q('update users set pw = $1 where id = $2', [await hashPassword(pw), x.id]);
  const isAdmin = (await Q('select 1 from admin_roles where uid = $1', [x.id])).length > 0;
  await createSession(req, res, x.id, isAdmin);
  await audit({ actorUid: x.id, actor: u, action: usedRecovery ? 'auth.login_recovery_code' : 'auth.login', targetType: 'user', targetId: x.id, req, alert: isAdmin });
  res.json({ ok: 1, me: await meOf(x.id) });
}));

// Everything below needs a session.
auth.post('/logout', wrap(async (req, res) => {
  await revokeCurrent(req);
  clearCookie(res);
  res.json({ ok: 1 });
}));

// Password recovery. First step: which question (only accounts from the first version have one). Same answer for unknown names.
auth.post('/recover/question', wrap(async (req, res) => {
  const [x] = await Q('select q, a from users where u = $1', [norm(req.body.u)]);
  const legacy = x?.q && x.a ? String(x.q) : null;
  res.json({ q: legacy });
}));
auth.post('/recover', wrap(async (req, res) => {
  const u = norm(req.body.u), ip = clientIp(req), keys: Array<[string, number]> = [[`rec:u:${u}`, 5], [`rec:ip:${ip}`, 15]];
  await guard(keys);
  const [x] = await Q('select id, u, q, a from users where u = $1', [u]);
  const generic = bad('That did not match. Check the username, the recovery code and try again.', 401);
  if (!x) { await burnTime(String(req.body.code ?? req.body.sa ?? '')); await recordFail(keys[0]![0], keys[1]![0]); throw generic; }
  const newPw = await checkNewPassword(req.body.pw);
  let ok = false;
  if (req.body.code) ok = await useRecoveryCode(x.id, req.body.code);
  else if (req.body.sa && x.q && x.a && !(await recoveryLeft(x.id))) ok = (await verifyPassword(norm(req.body.sa), x.a)).ok; // legacy path, closes once codes are saved
  if (!ok) { await recordFail(keys[0]![0], keys[1]![0]); throw generic; }
  await Q('update users set pw = $1, pw_changed = $2 where id = $3', [await hashPassword(newPw), Date.now(), x.id]);
  await revokeAll(x.id);
  await clearFails(keys[0]![0]);
  await audit({ actorUid: x.id, actor: x.u, action: 'auth.password_recovered', targetType: 'user', targetId: x.id, req });
  res.json({ ok: 1 });
}));

auth.use(signedIn);

auth.get('/me', wrap(async (req, res) => {
  const me = await meOf(req.user!.id);
  if (!me) return fail(res, 401, 'Sign in again');
  res.json(me);
}));

auth.post('/join', wrap(async (req, res) => {
  const uid = req.user!.id, key = `join:${uid}`;
  await guard([[key, 5]]);
  try {
    res.json(await redeem(uid, req.body.code));
  } catch (e) {
    await recordFail(key);
    throw e;
  }
}));

auth.get('/sessions', wrap(async (req, res) => {
  const rows = await listSessions(req.user!.id);
  res.json(rows.map((s) => ({ pid: s.pid, created: Number(s.created), lastSeen: Number(s.last_seen), ua: s.ua, current: s.pid === req.user!.pid })));
}));
auth.delete('/sessions/:pid', wrap(async (req, res) => {
  const ok = await revokeOne(req.user!.id, param(req, 'pid'));
  if (!ok) {
    res.sendStatus(404);
    return;
  }
  await audit({ actorUid: req.user!.id, actor: req.user!.u, action: 'auth.session_revoked', targetType: 'user', targetId: req.user!.id, req });
  res.json({ ok: 1 });
}));
auth.post('/logout-all', wrap(async (req, res) => {
  await revokeAll(req.user!.id);
  clearCookie(res);
  await audit({ actorUid: req.user!.id, actor: req.user!.u, action: 'auth.logout_all', targetType: 'user', targetId: req.user!.id, req });
  res.json({ ok: 1 });
}));

/** What happened on this account lately: sign-ins, failed attempts, security changes. */
auth.get('/activity', wrap(async (req, res) => {
  const rows = await Q(
    `select ts, action from audit_log where (actor_uid = $1 and action like 'auth.%') or (target_type = 'user' and target_id = $1::text and action not like 'auth.%')
      order by id desc limit 30`,
    [req.user!.id],
  );
  res.json(rows.map((r) => ({ ts: Number(r.ts), action: r.action as string })));
}));

// Re-proves the second factor so a sensitive admin action can go ahead for the next five minutes.
auth.post('/step-up', wrap(async (req, res) => {
  const key = `stepup:${req.user!.id}`;
  await guard([[key, 5]]);
  if (!req.user!.mfa) throw bad('Turn on two-factor sign-in first', 403, 'MFA_REQUIRED');
  if (!(await verifyTotp(req.user!.id, req.body.code))) {
    await recordFail(key);
    throw bad('That code is not right', 401, 'BAD_CODE');
  }
  await markStepUp(req.user!.pid);
  res.json({ ok: 1 });
}));

/** Re-checks the password, and the authenticator code when two-factor is on. Used before security changes. */
async function reauth(uid: number, pw: unknown, code: unknown): Promise<{ u: string; mfa: boolean }> {
  const key = `reauth:${uid}`;
  await guard([[key, 5]]);
  const [x] = await Q('select u, pw, mfa_enabled from users where id = $1', [uid]);
  if (!x || !(await verifyPassword(String(pw ?? ''), x.pw)).ok) {
    await recordFail(key);
    throw bad('Wrong password', 401);
  }
  if (x.mfa_enabled && !(await verifyTotp(uid, code))) {
    await recordFail(key);
    throw bad('That authenticator code is not right', 401, 'BAD_CODE');
  }
  await clearFails(key);
  return { u: x.u, mfa: !!x.mfa_enabled };
}

auth.post('/password', wrap(async (req, res) => {
  const { u } = await reauth(req.user!.id, req.body.pw, req.body.code);
  const newPw = await checkNewPassword(req.body.newPw);
  await Q('update users set pw = $1, pw_changed = $2 where id = $3', [await hashPassword(newPw), Date.now(), req.user!.id]);
  await revokeAll(req.user!.id, req.user!.pid); // every other device is signed out
  await audit({ actorUid: req.user!.id, actor: u, action: 'user.password_changed', targetType: 'user', targetId: req.user!.id, req });
  res.json({ ok: 1 });
}));

auth.post('/mfa/begin', wrap(async (req, res) => {
  if (req.user!.mfa) throw bad('Two-factor sign-in is already on');
  const { secret, uri } = await beginEnrol(req.user!.id, req.user!.u);
  res.json({ secret, uri, qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }) });
}));
auth.post('/mfa/enable', wrap(async (req, res) => {
  const uid = req.user!.id;
  if (req.user!.mfa) throw bad('Two-factor sign-in is already on');
  const key = `mfa-enable:${uid}`;
  await guard([[key, 5]]);
  if (!(await verifyTotp(uid, req.body.code))) {
    await recordFail(key);
    throw bad('That code is not right. Check the time on your phone and try the next code.', 400, 'BAD_CODE');
  }
  await Q('update users set mfa_enabled = true where id = $1', [uid]);
  const codes = newRecoveryCodes();
  await storeRecoveryCodes(uid, codes); // new codes replace any older set
  await markStepUp(req.user!.pid);
  await audit({ actorUid: uid, actor: req.user!.u, action: 'user.mfa_enabled', targetType: 'user', targetId: uid, req });
  res.json({ ok: 1, recoveryCodes: codes });
}));
auth.post('/mfa/disable', wrap(async (req, res) => {
  const uid = req.user!.id;
  if ((await Q('select 1 from admin_roles where uid = $1', [uid])).length) throw bad('Administrators cannot turn two-factor sign-in off', 403);
  const { u } = await reauth(uid, req.body.pw, req.body.code);
  await Q('update users set mfa_enabled = false, mfa_secret = null, mfa_last_step = null where id = $1', [uid]);
  await revokeAll(uid, req.user!.pid);
  await audit({ actorUid: uid, actor: u, action: 'user.mfa_disabled', targetType: 'user', targetId: uid, req, alert: true });
  res.json({ ok: 1 });
}));
auth.post('/recovery-codes', wrap(async (req, res) => {
  const uid = req.user!.id;
  const { u } = await reauth(uid, req.body.pw, req.body.code);
  const codes = newRecoveryCodes();
  await storeRecoveryCodes(uid, codes);
  await audit({ actorUid: uid, actor: u, action: 'user.recovery_codes_regenerated', targetType: 'user', targetId: uid, req });
  res.json({ recoveryCodes: codes });
}));

// Delete the account and everything personal in it. Groups and agency books you own must be handed over or deleted first.
auth.delete('/account', wrap(async (req, res) => {
  const uid = req.user!.id;
  const { u } = await reauth(uid, req.body.pw, req.body.code);
  const [g] = await Q("select count(*)::int n from ws where uid = $1 and kind = 'group'", [uid]);
  const [a] = await Q('select count(*)::int n from agency where owner = $1', [uid]);
  if (g!.n || a!.n) throw bad('You own a shared group or Agency book. Delete it first (or ask the others to leave) so nobody loses data.');
  const mine = (await Q("select id from ws where uid = $1 and kind = 'personal'", [uid])).map((x) => x.id as number);
  if (mine.length) {
    await Q('delete from agtx where src in (select id from led where ws = any($1::int[]))', [mine]);
    for (const t of ['daily', 'led', 'base', 'osrc', 'ecat']) await Q(`delete from ${t} where ws = any($1::int[])`, [mine]);
    await Q('delete from ws where id = any($1::int[])', [mine]);
  }
  for (const t of ['ws_m', 'agency_m', 'sessions', 'recovery_codes', 'admin_roles', 'subscriptions']) await Q(`delete from ${t} where uid = $1`, [uid]);
  await Q('delete from users where id = $1', [uid]);
  await audit({ actorUid: uid, actor: u, action: 'user.account_deleted', targetType: 'user', targetId: uid, req });
  clearCookie(res);
  res.json({ ok: 1 });
}));
