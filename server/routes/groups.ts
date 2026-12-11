import { Router } from 'express';
import { Q } from '../db.js';
import { fail, norm, text, wrap } from '../http.js';
import { INVITE_TTL, newCode } from '../invites.js';
import { needMfa } from '../security/guards.js';
import { own, personal, view } from './access.js';

export const groups = Router();
const router = groups;

// ---- shared groups ------------------------------------------------------------
// A group is a workspace of its own (kind = 'group') that holds the apps, daily revenue, forecast settings and the money
// entries of one set of partners and investors. Everyone in it sees the same forecast, investments and payments.
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
const GROUP_PARAMS = ['c', 'b', 'kw', 'kp', 'rebase', 'fmin', 'fmax', 'promoDelay', 'auto'];

// Turn one group of a personal workspace into a shared group. Its data moves over; nothing is copied, so there is one truth.
router.post('/ws/:id/share-group', own, personal, needMfa, wrap(async (req, res) => {
  const cfg = JSON.parse(req.w!.cfg || '{}'), name = String(req.body.group || '');
  const gc = cfg.groups && cfg.groups[name];
  if (!gc) return fail(res, 400, 'That group does not exist');
  const apps = strs(cfg.apps).filter((a) => (cfg.appGroup || {})[a] === name);
  const gcfg = { apps, appGroup: Object.fromEntries(apps.map((a) => [a, name])), groups: { [name]: gc }, params: Object.fromEntries(GROUP_PARAMS.filter((k) => cfg[k] != null).map((k) => [k, cfg[k]])) };
  const [g] = await Q("insert into ws(uid, name, cfg, kind) values($1, $2, $3, 'group') returning id", [req.user!.id, text(name, 80), JSON.stringify(gcfg)]);
  await Q("insert into ws_m(ws, uid, who, role) values($1, $2, $3, 'owner')", [g.id, req.user!.id, text(cfg.me, 60) || 'Me']);
  if (apps.length) {
    await Q('update daily set ws = $1 where ws = $2 and app = any($3::text[])', [g.id, req.w!.id, apps]);
    await Q('update base set ws = $1 where ws = $2 and app = any($3::text[])', [g.id, req.w!.id, apps]);
  }
  // Only the group's own money entries move. Loans, expenses and other income stay yours, whatever tag they carry.
  await Q("update led set ws = $1 where ws = $2 and grp = $3 and (cat = 'Earning (received)' or cat like 'Invest%' or cat like 'Return:%' or cat like 'Profit share:%')", [g.id, req.w!.id, name]);
  await Q('update led set grp = null where ws = $1 and grp = $2', [req.w!.id, name]);
  const rest = { ...cfg, groups: { ...cfg.groups }, appGroup: { ...(cfg.appGroup || {}) } };
  delete rest.groups[name];
  rest.apps = strs(cfg.apps).filter((a) => !apps.includes(a));
  apps.forEach((a) => delete rest.appGroup[a]);
  await Q('update ws set cfg = $1 where id = $2', [JSON.stringify(rest), req.w!.id]);
  res.json({ id: g.id });
}));

// People in a group. who = the name this person has in the group's investor / partner lists.
const roleOf = (r: unknown): string => (r === 'viewer' ? 'viewer' : 'editor');
router.post('/ws/:id/members', own, needMfa, wrap(async (req, res) => {
  if (req.w!.kind !== 'group') return fail(res, 400, 'Only a shared group has members');
  const [u] = await Q('select id from users where u = $1', [norm(req.body.u)]);
  if (!u) return fail(res, 404, 'No user with that username. Send them an invite code instead.');
  const who = text(req.body.who, 60);
  if (!who) return fail(res, 400, 'Choose the name this person has in the group');
  await Q('insert into ws_m(ws, uid, who, role) values($1, $2, $3, $4) on conflict(ws, uid) do update set who = excluded.who, role = case when ws_m.role = \'owner\' then \'owner\' else excluded.role end', [req.w!.id, u.id, who, roleOf(req.body.role)]);
  res.json({ ok: 1 });
}));
router.put('/ws/:id/members/:u', own, wrap(async (req, res) => {
  const [u] = await Q('select id from users where u = $1', [norm(req.params.u)]);
  if (!u || u.id === req.w!.uid) return fail(res, 400, 'The owner cannot be changed');
  await Q('update ws_m set who = coalesce($1, who), role = $2 where ws = $3 and uid = $4', [text(req.body.who, 60), roleOf(req.body.role), req.w!.id, u.id]);
  res.json({ ok: 1 });
}));
// The owner removes anyone; everybody else can only remove themselves (leave).
router.delete('/ws/:id/members/:u', view, wrap(async (req, res) => {
  const [u] = await Q('select id from users where u = $1', [norm(req.params.u)]);
  if (!u || u.id === req.w!.uid) return fail(res, 400, 'The owner cannot be removed. Delete the group instead.');
  if (req.role !== 'owner' && u.id !== req.user!.id) return fail(res, 403, 'Only the owner can remove other people');
  await Q('delete from ws_m where ws = $1 and uid = $2', [req.w!.id, u.id]);
  res.json({ ok: 1 });
}));
router.post('/ws/:id/invite', own, needMfa, wrap(async (req, res) => {
  if (req.w!.kind !== 'group') return fail(res, 400, 'Only a shared group can be shared');
  const who = text(req.body.who, 60);
  if (!who) return fail(res, 400, 'Choose the name this person will have in the group');
  const code = newCode();
  await Q("insert into invite(code, kind, target, who, role, by_uid, created, expires) values($1, 'group', $2, $3, $4, $5, $6, $7)", [code, req.w!.id, who, roleOf(req.body.role), req.user!.id, Date.now(), Date.now() + INVITE_TTL]);
  res.json({ code });
}));
// Change the group's apps, percentages and forecast settings (owner only).
router.put('/groups/:id', own, wrap(async (req, res) => {
  if (req.w!.kind !== 'group') return fail(res, 400, 'Not a shared group');
  await Q('update ws set name = $1, cfg = $2 where id = $3', [text(req.body.name, 80) || req.w!.name, JSON.stringify(req.body.cfg || {}), req.w!.id]);
  res.json({ ok: 1 });
}));
