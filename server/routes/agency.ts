import { Router } from 'express';
import { Q, type Row } from '../db.js';
import { fail, isDate, norm, numOrNull, text, wrap } from '../http.js';
import { INVITE_TTL, newCode } from '../invites.js';
import { needMfa } from '../security/guards.js';
import { AG_TYPES, LIMIT } from './workspaces.js';

export const agency = Router();
const router = agency;

// ---- agency books (shared between the founders) ----------------------------
// Loads req.ag! and checks the caller is a member of the book.
const member = wrap(async (req, res, next) => {
  if (!/^\d+$/.test(req.params.id)) return void res.sendStatus(404);
  const [b] = await Q('select a.* from agency a join agency_m m on m.agency = a.id where a.id = $1 and m.uid = $2', [req.params.id, req.user!.id]);
  if (!b) return void res.sendStatus(404);
  req.ag = b;
  next();
});

router.get('/agency', wrap(async (req, res) => {
  const rows = await Q('select a.id, a.name, a.cfg, a.owner from agency a join agency_m m on m.agency = a.id where m.uid = $1 order by a.id', [req.user!.id]);
  res.json(rows.map((b) => ({ ...b, cfg: JSON.parse(b.cfg || '{}'), mine: b.owner === req.user!.id })));
}));
router.post('/agency', needMfa, wrap(async (req, res) => {
  const [b] = await Q('insert into agency(owner, name, cfg) values($1, $2, $3) returning id', [req.user!.id, text(req.body.name, 80) || 'Agency', JSON.stringify(req.body.cfg || {})]);
  await Q('insert into agency_m(agency, uid) values($1, $2)', [b.id, req.user!.id]);
  res.json({ id: b.id });
}));

router.post('/agency/:id/invite', member, needMfa, wrap(async (req, res) => {
  if (req.ag!.owner !== req.user!.id) return fail(res, 403, 'Only the owner can invite people');
  const code = newCode();
  await Q("insert into invite(code, kind, target, by_uid, created, expires) values($1, 'agency', $2, $3, $4, $5)", [code, req.ag!.id, req.user!.id, Date.now(), Date.now() + INVITE_TTL]);
  res.json({ code });
}));

router.put('/agency/:id', member, wrap(async (req, res) => {
  await Q('update agency set name = $1, cfg = $2 where id = $3', [text(req.body.name, 80) || req.ag!.name, JSON.stringify(req.body.cfg || {}), req.ag!.id]);
  res.json({ ok: 1 });
}));

router.delete('/agency/:id', member, wrap(async (req, res) => {
  if (req.ag!.owner !== req.user!.id) return fail(res, 403, 'Only the person who created the book can delete it');
  for (const t of ['agtx', 'agemp', 'agency_m']) await Q(`delete from ${t} where agency = $1`, [req.ag!.id]);
  await Q('delete from agency where id = $1', [req.ag!.id]);
  res.json({ ok: 1 });
}));

router.get('/agency/:id/data', member, wrap(async (req, res) => {
  const id = req.ag!.id;
  const [tx, emp, mem] = await Promise.all([
    Q('select * from agtx where agency = $1 order by d, id', [id]),
    Q('select * from agemp where agency = $1 order by id', [id]),
    Q('select u.u, a.owner = u.id as owner from agency_m m join users u on u.id = m.uid join agency a on a.id = m.agency where m.agency = $1 order by u.id', [id]),
  ]);
  res.json({ tx, emp, members: mem });
}));

// Add a founder by username. They must have registered first.
router.post('/agency/:id/members', member, needMfa, wrap(async (req, res) => {
  if (req.ag!.owner !== req.user!.id) return fail(res, 403, 'Only the owner can add people');
  const [u] = await Q('select id from users where u = $1', [norm(req.body.u)]);
  if (!u) return fail(res, 404, 'No user with that username. Ask them to create an account first.');
  await Q('insert into agency_m(agency, uid) values($1, $2) on conflict do nothing', [req.ag!.id, u.id]);
  res.json({ ok: 1 });
}));

router.delete('/agency/:id/members/:u', member, wrap(async (req, res) => {
  if (req.ag!.owner !== req.user!.id) return fail(res, 403, 'Only the owner can remove people');
  const [u] = await Q('select id from users where u = $1', [norm(req.params.u)]);
  if (u && u.id !== req.ag!.owner) await Q('delete from agency_m where agency = $1 and uid = $2', [req.ag!.id, u.id]);
  res.json({ ok: 1 });
}));

const txVals = (b: Row) => [b.d, b.type, text(b.cat, 100), text(b.descr, 200), text(b.founder, 60) || 'N/A', +b.amt, text(b.emp, 80), text(b.note, 300)];
const txOk = (b: Row): boolean => isDate(b.d) && AG_TYPES.includes(b.type) && +b.amt > 0;

router.post('/agency/:id/tx', member, wrap(async (req, res) => {
  if (!txOk(req.body)) return fail(res, 400, 'Date, type and a positive amount are required');
  await Q('insert into agtx(agency, d, type, cat, descr, founder, amt, emp, note) values($1, $2, $3, $4, $5, $6, $7, $8, $9)', [req.ag!.id, ...txVals(req.body)]);
  res.json({ ok: 1 });
}));

router.put('/agency/:id/tx/:tid', member, wrap(async (req, res) => {
  if (!/^\d+$/.test(req.params.tid) || !txOk(req.body)) return fail(res, 400, 'Date, type and a positive amount are required');
  const [t] = await Q('select src from agtx where id = $1 and agency = $2', [req.params.tid, req.ag!.id]);
  if (!t) return void res.sendStatus(404);
  if (t.src) return fail(res, 400, 'This entry comes from a personal ledger. Edit it there.');
  await Q('update agtx set d = $1, type = $2, cat = $3, descr = $4, founder = $5, amt = $6, emp = $7, note = $8 where id = $9', [...txVals(req.body), req.params.tid]);
  res.json({ ok: 1 });
}));

router.delete('/agency/:id/tx/:tid', member, wrap(async (req, res) => {
  if (!/^\d+$/.test(req.params.tid)) return void res.sendStatus(404);
  const [t] = await Q('select src from agtx where id = $1 and agency = $2', [req.params.tid, req.ag!.id]);
  if (!t) return void res.sendStatus(404);
  if (t.src) return fail(res, 400, 'This entry comes from a personal ledger. Delete it there.');
  await Q('delete from agtx where id = $1', [req.params.tid]);
  res.json({ ok: 1 });
}));

const empVals = (b: Row) => [text(b.name, 80), text(b.desig, 80), isDate(b.started) ? b.started : null, isDate(b.ended) ? b.ended : null, numOrNull(b.monthly)];
router.post('/agency/:id/emp', member, wrap(async (req, res) => {
  if (!text(req.body.name, 80)) return fail(res, 400, 'Name is required');
  await Q('insert into agemp(agency, name, desig, started, ended, monthly) values($1, $2, $3, $4, $5, $6)', [req.ag!.id, ...empVals(req.body)]);
  res.json({ ok: 1 });
}));
router.put('/agency/:id/emp/:eid', member, wrap(async (req, res) => {
  if (!/^\d+$/.test(req.params.eid) || !text(req.body.name, 80)) return fail(res, 400, 'Name is required');
  await Q('update agemp set name = $1, desig = $2, started = $3, ended = $4, monthly = $5 where id = $6 and agency = $7', [...empVals(req.body), req.params.eid, req.ag!.id]);
  res.json({ ok: 1 });
}));
router.delete('/agency/:id/emp/:eid', member, wrap(async (req, res) => {
  if (!/^\d+$/.test(req.params.eid)) return void res.sendStatus(404);
  await Q('delete from agemp where id = $1 and agency = $2', [req.params.eid, req.ag!.id]);
  res.json({ ok: 1 });
}));

// Bulk import (Excel or backup). Send at most 5,000 rows of each kind per request.
router.post('/agency/:id/import', member, wrap(async (req, res) => {
  const { replace, tx = [], emp = [] } = req.body as { replace?: boolean; tx?: Row[]; emp?: Row[] };
  if ([tx, emp].some((x) => !Array.isArray(x) || x.length > LIMIT)) return fail(res, 400, `Send at most ${LIMIT} rows per request`);
  const id = req.ag!.id;
  if (replace) {
    await Q('delete from agtx where agency = $1 and src is null', [id]);
    await Q('delete from agemp where agency = $1', [id]);
  }
  const tl = tx.filter(txOk);
  if (tl.length)
    await Q(
      `insert into agtx(agency, d, type, cat, descr, founder, amt, emp, note)
       select $1::int, d, type, cat, descr, founder, amt, emp, note from unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::float8[], $8::text[], $9::text[]) as t(d, type, cat, descr, founder, amt, emp, note)`,
      [id, tl.map((r) => r.d), tl.map((r) => r.type), tl.map((r) => text(r.cat, 100)), tl.map((r) => text(r.descr, 200)), tl.map((r) => text(r.founder, 60) || 'N/A'), tl.map((r) => +r.amt), tl.map((r) => text(r.emp, 80)), tl.map((r) => text(r.note, 300))]
    );
  const el = emp.filter((r) => text(r.name, 80));
  if (el.length)
    await Q(
      `insert into agemp(agency, name, desig, started, ended, monthly)
       select $1::int, name, desig, started, ended, monthly from unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::float8[]) as t(name, desig, started, ended, monthly)`,
      [id, el.map((r) => text(r.name, 80)), el.map((r) => text(r.desig, 80)), el.map((r) => (isDate(r.started) ? r.started : null)), el.map((r) => (isDate(r.ended) ? r.ended : null)), el.map((r) => numOrNull(r.monthly))]
    );
  res.json({ tx: tl.length, emp: el.length });
}));
