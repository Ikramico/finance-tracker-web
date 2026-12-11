import crypto from 'node:crypto';
import { Router } from 'express';
import { Q, type Row } from '../db.js';
import { SEED_ECAT } from '../migrations.js';
import { bad, fail, isDate, isMonth, numOrNull, text, wrap } from '../http.js';
import { own, edit, view, personal } from './access.js';

export const workspaces = Router();
const router = workspaces;

// ---- workspaces ----------------------------------------------------------
router.get('/ws', wrap(async (req, res) => {
  const rows = await Q("select id, name, cfg from ws where uid = $1 and kind = 'personal' order by id", [req.user!.id]);
  res.json(rows.map((w) => ({ ...w, cfg: JSON.parse(w.cfg) })));
}));

router.post('/ws', wrap(async (req, res) => {
  const [x] = await Q('insert into ws(uid, name, cfg) values($1, $2, $3) returning id', [req.user!.id, text(req.body.name, 80) || 'Workspace', JSON.stringify(req.body.cfg || {})]);
  await Q(SEED_ECAT);
  res.json({ id: x.id });
}));

router.put('/ws/:id', own, wrap(async (req, res) => {
  await Q('update ws set name = $1, cfg = $2 where id = $3', [text(req.body.name, 80) || req.w!.name, JSON.stringify(req.body.cfg || {}), req.w!.id]);
  res.json({ ok: 1 });
}));

router.delete('/ws/:id', own, wrap(async (req, res) => {
  await Q('delete from agtx where src in (select id from led where ws = $1)', [req.w!.id]);
  for (const t of ['daily', 'led', 'base', 'osrc', 'ecat', 'ws_m']) await Q(`delete from ${t} where ws = $1`, [req.w!.id]);
  if (req.w!.kind === 'group') await Q("delete from invite where kind = 'group' and target = $1", [req.w!.id]);
  await Q('delete from ws where id = $1', [req.w!.id]);
  res.json({ ok: 1 });
}));

// Data of one workspace. A personal workspace also gets every shared group the caller belongs to, so the screens can
// show your own records and the group's together.
const wsData = async (id: number) => {
  const [daily, led, base, agl, osrc, ecat] = await Promise.all([
    Q('select d, app, rev, web, push, added_by from daily where ws = $1', [id]),
    Q('select * from led where ws = $1 order by d desc, id desc', [id]),
    Q('select d, app, rev from base where ws = $1', [id]),
    Q('select a.src, a.agency, a.type, a.cat from agtx a join led l on l.id = a.src where l.ws = $1', [id]),
    Q('select id, name, monthly, from_m, to_m from osrc where ws = $1 order by id', [id]),
    Q('select id, name, monthly, every_n, start_m from ecat where ws = $1 order by pos, id', [id]),
  ]);
  return { daily, led, base, agl, osrc, ecat, shared: [] as Row[] };
};
router.get('/ws/:id/data', view, wrap(async (req, res) => {
  const out = await wsData(req.w!.id);
  if (req.w!.kind === 'personal') {
    const gs = await Q("select w.id, w.name, w.cfg, w.uid as owner, m.who, m.role from ws w join ws_m m on m.ws = w.id where m.uid = $1 and w.kind = 'group' order by w.id", [req.user!.id]);
    for (const g of gs) {
      const [d, mem] = await Promise.all([
        wsData(g.id),
        Q('select u.u, m.who, m.role, (w.uid = m.uid) as owner from ws_m m join users u on u.id = m.uid join ws w on w.id = m.ws where m.ws = $1 order by m.uid', [g.id]),
      ]);
      out.shared.push({ id: g.id, name: g.name, cfg: JSON.parse(g.cfg || '{}'), role: g.role, who: g.who, mine: g.owner === req.user!.id, members: mem, daily: d.daily, led: d.led, base: d.base });
    }
  }
  res.json(out);
}));

// ---- daily ---------------------------------------------------------------
router.put('/ws/:id/daily', edit, wrap(async (req, res) => {
  const { d, app: a, rev, web, push } = req.body;
  if (!isDate(d) || !a) return fail(res, 400, 'Date and app are required');
  const v = [numOrNull(rev), numOrNull(web), numOrNull(push)];
  if (v.every((x) => x == null)) await Q('delete from daily where ws = $1 and d = $2 and app = $3', [req.w!.id, d, a]);
  else await Q('insert into daily(ws, d, app, rev, web, push, added_by) values($1, $2, $3, $4, $5, $6, $7) on conflict(ws, d, app) do update set rev = excluded.rev, web = excluded.web, push = excluded.push, added_by = excluded.added_by', [req.w!.id, d, a, ...v, req.uname || null]);
  res.json({ ok: 1 });
}));

// ---- ledger --------------------------------------------------------------
export const AG_TYPES = ['Earning', 'Expense', 'Investment', 'Withdrawal', 'Transfer'];
const canBook = async (uid: number, book: unknown): Promise<boolean> => /^\d+$/.test(String(book)) && (await Q('select 1 from agency_m where agency = $1 and uid = $2', [book, uid])).length > 0;

// Keeps the Agency book entry that mirrors a personal ledger entry in step with it.
// agency = null removes the mirror; { book, type, cat, founder } creates or updates it.
const syncAgency = async (uid: number, ledId: number, row: Row, agency: Row | null | undefined): Promise<void> => {
  if (!agency) {
    await Q('delete from agtx where src = $1', [ledId]);
    return;
  }
  if (!(await canBook(uid, agency.book))) throw bad('You are not a member of that Agency book');
  const type = ['Earning', 'Expense', 'Investment'].includes(agency.type) ? agency.type : 'Expense';
  const founder = type === 'Earning' ? 'N/A' : text(agency.founder, 60) || 'N/A';
  const vals = [+agency.book, row.d, type, text(agency.cat, 100) || 'Other', text(row.note || row.party || row.cat, 200), founder, +row.amt, text(row.note, 300), ledId];
  const have = await Q('select id from agtx where src = $1', [ledId]);
  if (have.length) await Q('update agtx set agency = $1, d = $2, type = $3, cat = $4, descr = $5, founder = $6, amt = $7, note = $8 where src = $9', vals);
  else await Q('insert into agtx(agency, d, type, cat, descr, founder, amt, note, src) values($1, $2, $3, $4, $5, $6, $7, $8, $9)', vals);
};

router.post('/ws/:id/led', edit, wrap(async (req, res) => {
  const { d, cat, amt, note, party, kind, grp, agency } = req.body;
  if (!isDate(d) || !(+amt > 0)) return fail(res, 400, 'Date and a positive amount are required');
  const insert = 'insert into led(ws, d, cat, amt, note, party, link, grp) values';
  if (kind === 'agency') {
    if (req.w!.kind === 'group') return fail(res, 400, 'Not available for a shared group');
    // Client money passed straight to the agency: two linked entries, your cash does not change.
    const link = crypto.randomBytes(6).toString('hex');
    const ids = await Q(insert + "($1, $2, 'Client payment (pass-through)', $3, $4, $5, $6, null), ($1, $2, 'Sent to agency', $3, $4, $5, $6, null) returning id", [req.w!.id, d, +amt, text(note, 300), text(party, 100), link]);
    if (agency && agency.book) await syncAgency(req.user!.id, ids[0].id, { d, amt, note: note || 'Client payment: ' + (party || ''), party, cat: 'Client Payment' }, { book: agency.book, type: 'Earning', cat: 'Client Payment' });
  } else {
    if (!cat) return fail(res, 400, 'Category is required');
    const [x] = await Q(insert + '($1, $2, $3, $4, $5, $6, null, $7) returning id', [req.w!.id, d, text(cat, 100), +amt, text(note, 300), text(party, 100), text(grp, 100)]);
    if (req.uname) await Q('update led set added_by = $1 where id = $2', [req.uname, x.id]);
    if (agency && req.w!.kind === 'personal') await syncAgency(req.user!.id, x.id, { d, amt, note, party, cat }, agency);
  }
  res.json({ ok: 1 });
}));

router.put('/ws/:id/led/:lid', edit, wrap(async (req, res) => {
  const { d, cat, amt, note, party, grp } = req.body;
  if (!/^\d+$/.test(req.params.lid)) return void res.sendStatus(404);
  if (!isDate(d) || !(+amt > 0)) return fail(res, 400, 'Date and a positive amount are required');
  const [row] = await Q('select * from led where id = $1 and ws = $2', [req.params.lid, req.w!.id]);
  if (!row) return void res.sendStatus(404);
  // An entry you edit by hand no longer follows the Excel file.
  await Q('update led set src = null where id = $1 and ws = $2', [row.id, req.w!.id]);
  if (row.link) {
    // Both halves of an agency pass-through change together; their category stays.
    await Q('update led set d = $1, amt = $2, note = $3, party = $4 where ws = $5 and link = $6', [d, +amt, text(note, 300), text(party, 100), req.w!.id, row.link]);
  } else {
    if (!cat) return fail(res, 400, 'Category is required');
    await Q('update led set d = $1, cat = $2, amt = $3, note = $4, party = $5, grp = $6 where id = $7', [d, text(cat, 100), +amt, text(note, 300), text(party, 100), text(grp, 100), row.id]);
  }
  if ('agency' in req.body && req.w!.kind === 'personal') await syncAgency(req.user!.id, row.id, { d, amt, note, party, cat: cat || row.cat }, req.body.agency);
  else if (row.link) await Q('update agtx set d = $1, amt = $2 where src = $3', [d, +amt, row.id]);
  res.json({ ok: 1 });
}));

router.delete('/ws/:id/led/:lid', edit, wrap(async (req, res) => {
  if (!/^\d+$/.test(req.params.lid)) return void res.sendStatus(404);
  const gone = await Q('select id from led where ws = $1 and (id = $2 or (link is not null and link = (select link from led where id = $2 and ws = $1)))', [req.w!.id, req.params.lid]);
  for (const g of gone) {
    await Q('delete from agtx where src = $1', [g.id]);
    await Q('delete from led where id = $1', [g.id]);
  }
  res.json({ ok: 1 });
}));

// ---- other earning sources -----------------------------------------------
// One row per source with the amount expected each month. Saving a name that exists updates it.
router.post('/ws/:id/osrc', own, personal, wrap(async (req, res) => {
  const name = text(req.body.name, 80);
  if (!name) return fail(res, 400, 'Source name is required');
  await Q('insert into osrc(ws, name, monthly, from_m, to_m) values($1, $2, $3, $4, $5) on conflict(ws, name) do update set monthly = excluded.monthly, from_m = excluded.from_m, to_m = excluded.to_m',
    [req.w!.id, name, numOrNull(req.body.monthly) ?? 0, isMonth(req.body.from_m), isMonth(req.body.to_m)]);
  res.json({ ok: 1 });
}));

router.delete('/ws/:id/osrc/:oid', own, personal, wrap(async (req, res) => {
  if (!/^\d+$/.test(req.params.oid)) return void res.sendStatus(404);
  await Q('delete from osrc where id = $1 and ws = $2', [req.params.oid, req.w!.id]);
  res.json({ ok: 1 });
}));

// ---- expense categories ------------------------------------------------------
// Entries are led rows with cat = 'Expense: <name>'. Renaming a category renames its entries; removing one moves them to Other.
router.post('/ws/:id/ecat', own, personal, wrap(async (req, res) => {
  const name = text(req.body.name, 80);
  if (!name) return fail(res, 400, 'Category name is required');
  const monthly = numOrNull(req.body.monthly) ?? 0, every = Math.max(1, Math.round(numOrNull(req.body.every_n) ?? 1)), start = isMonth(req.body.start_m);
  const ws = req.w!.id;
  try {
    if (req.body.id) {
      if (!/^\d+$/.test(String(req.body.id))) return void res.sendStatus(404);
      const [old] = await Q('select name from ecat where id = $1 and ws = $2', [req.body.id, ws]);
      if (!old) return void res.sendStatus(404);
      await Q('update ecat set name = $1, monthly = $2, every_n = $3, start_m = $4 where id = $5 and ws = $6', [name, monthly, every, start, req.body.id, ws]);
      if (old.name !== name) await Q('update led set cat = $1 where ws = $2 and cat = $3', ['Expense: ' + name, ws, 'Expense: ' + old.name]);
    } else {
      const [last] = await Q('select coalesce(max(pos), 0) + 1 as p from ecat where ws = $1', [ws]);
      await Q('insert into ecat(ws, name, monthly, every_n, start_m, pos) values($1, $2, $3, $4, $5, $6) on conflict(ws, name) do update set monthly = excluded.monthly, every_n = excluded.every_n, start_m = excluded.start_m', [ws, name, monthly, every, start, last.p]);
    }
  } catch (e) {
    if ((e as { code?: string }).code === '23505') return fail(res, 400, 'A category with that name already exists');
    throw e;
  }
  res.json({ ok: 1 });
}));

router.delete('/ws/:id/ecat/:cid', own, personal, wrap(async (req, res) => {
  if (!/^\d+$/.test(req.params.cid)) return void res.sendStatus(404);
  const ws = req.w!.id, [row] = await Q('select name from ecat where id = $1 and ws = $2', [req.params.cid, ws]);
  if (!row) return void res.sendStatus(404);
  if (row.name === 'Other') return fail(res, 400, 'Other stays: it catches everything that has no category');
  await Q("insert into ecat(ws, name, pos) values($1, 'Other', 99) on conflict(ws, name) do nothing", [ws]);
  await Q("update led set cat = 'Expense: Other' where ws = $1 and cat = $2", [ws, 'Expense: ' + row.name]);
  await Q('delete from ecat where id = $1 and ws = $2', [req.params.cid, ws]);
  res.json({ ok: 1 });
}));

// Renaming a group: the money entries that belong to it follow the new name.
router.post('/ws/:id/group-rename', own, personal, wrap(async (req, res) => {
  const from = text(req.body.from, 100), to = text(req.body.to, 100);
  if (!from || !to) return fail(res, 400, 'Both names are required');
  await Q('update led set grp = $1 where ws = $2 and grp = $3', [to, req.w!.id, from]);
  res.json({ ok: 1 });
}));

// Renaming a person (investor or profit partner) inside a group: their money entries
// ("Invest: X", "Return: X", "Profit share: X") follow the new name.
// `grp` limits it to one group of a personal workspace; `first` is true when that group is the default one,
// which also owns the entries that carry no group.
router.post('/ws/:id/person-rename', own, wrap(async (req, res) => {
  const from = text(req.body.from, 100), to = text(req.body.to, 100), grp = text(req.body.grp, 100) || null;
  if (!from || !to) return fail(res, 400, 'Both names are required');
  for (const p of ['Invest: ', 'Return: ', 'Profit share: ']) {
    await Q(
      'update led set cat = $1 where ws = $2 and cat = $3 and ($4::text is null or grp = $4 or ($5::boolean and grp is null))',
      [p + to, req.w!.id, p + from, grp, !!req.body.first]
    );
  }
  res.json({ ok: 1 });
}));

// ---- bulk import / backup restore / baseline --------------------------------
// Body: { replace, daily: [{d, app, rev, web, push}], led: [{d, cat, amt, note, party}], base: [{d, app, rev}], osrc: [{name, monthly, from_m, to_m}], ecat: [{name, monthly, every_n, start_m}] }
// osrc and ecat are only touched when sent (a JSON backup); an Excel import leaves your sources and categories alone.
// Send big imports in chunks of about 1,500 rows, with replace:true only on the first chunk.
export const LIMIT = 5000;
interface ImportBody { replace?: boolean; sync?: boolean; src?: string; daily?: Row[]; led?: Row[]; base?: Row[]; osrc?: Row[]; ecat?: Row[] }
router.post('/ws/:id/import', own, wrap(async (req, res) => {
  const { replace, daily = [], led = [], base = [], osrc, ecat } = req.body as ImportBody;
  const hasO = Array.isArray(osrc), hasE = Array.isArray(ecat);
  if ([daily, led, base, ...(hasO ? [osrc] : []), ...(hasE ? [ecat] : [])].some((x) => !Array.isArray(x) || x.length > LIMIT)) return fail(res, 400, `Send at most ${LIMIT} rows per kind per request`);
  const id = req.w!.id, sync = !!req.body.sync;
  let ledStats: Record<string, number> | null = null;
  if (replace && !sync) {
    await Q('delete from agtx where src in (select id from led where ws = $1)', [id]);
    for (const t of ['daily', 'led', 'base']) await Q(`delete from ${t} where ws = $1`, [id]);
    if (hasO) await Q('delete from osrc where ws = $1', [id]);
    if (hasE) await Q('delete from ecat where ws = $1', [id]);
  }

  const dedupe = (rows: Row[], key: (r: Row) => unknown): Row[] => [...new Map(rows.map((r) => [key(r), r])).values()];
  const dl = dedupe(daily.filter((r) => isDate(r.d) && r.app), (r) => r.d + '|' + r.app);
  if (dl.length)
    await Q(
      `insert into daily(ws, d, app, rev, web, push)
       select $1::int, d, app, rev, web, push from unnest($2::text[], $3::text[], $4::float8[], $5::float8[], $6::float8[]) as t(d, app, rev, web, push)
       on conflict(ws, d, app) do update set rev = excluded.rev, web = excluded.web, push = excluded.push`,
      [id, dl.map((r) => r.d), dl.map((r) => text(r.app, 100)), dl.map((r) => numOrNull(r.rev)), dl.map((r) => numOrNull(r.web)), dl.map((r) => numOrNull(r.push))]
    );

  const ll = led.filter((r) => isDate(r.d) && r.cat && +r.amt > 0);
  const ins = async (rows: Row[], src: string | null): Promise<void> => {
    if (!rows.length) return;
    await Q(
      `insert into led(ws, d, cat, amt, note, party, link, grp, src)
       select $1::int, d, cat, amt, note, party, null, grp, $8 from unnest($2::text[], $3::text[], $4::float8[], $5::text[], $6::text[], $7::text[]) as t(d, cat, amt, note, party, grp)`,
      [id, rows.map((r) => r.d), rows.map((r) => text(r.cat, 100)), rows.map((r) => +r.amt), rows.map((r) => text(r.note, 300)), rows.map((r) => text(r.party, 100)), rows.map((r) => text(r.grp, 100)), src]
    );
  };
  if (sync) {
    // Match each Excel row to an entry that is already here (same date, category and amount, one for one).
    const key = (r: Row): string => r.d + '|' + r.cat + '|' + Math.round(+r.amt * 100);
    const have = await Q('select id, d, cat, amt, src from led where ws = $1', [id]), pool = new Map<string, Row[]>();
    have.forEach((r) => pool.set(key(r), [...(pool.get(key(r)) || []), r]));
    const fresh: Row[] = [], matched: Array<{ id: number; r: Row }> = [];
    for (const r of ll) {
      const hit = (pool.get(key({ d: r.d, cat: text(r.cat, 100), amt: r.amt })) || []).shift();
      if (hit) matched.push({ id: hit.id, r });
      else fresh.push(r);
    }
    const gone = have.filter((r) => r.src === 'xlsx' && !matched.some((m) => m.id === r.id)).map((r) => r.id);
    if (gone.length) {
      await Q('delete from agtx where src = any($1::int[])', [gone]);
      await Q('delete from led where id = any($1::int[])', [gone]);
    }
    for (const m of matched) await Q('update led set note = $1, party = $2, grp = $3, src = \'xlsx\' where id = $4 and (src is null or src = \'xlsx\')', [text(m.r.note, 300), text(m.r.party, 100), text(m.r.grp, 100), m.id]);
    await ins(fresh, 'xlsx');
    const remaining = have.filter((r) => !gone.includes(r.id) && !matched.some((m) => m.id === r.id));
    ledStats = { added: fresh.length, matched: matched.length, removed: gone.length, kept: remaining.length };
  } else await ins(ll, req.body.src || null);

  const bl = dedupe(base.filter((r) => isDate(r.d) && r.app && numOrNull(r.rev) != null), (r) => r.d + '|' + r.app);
  if (bl.length)
    await Q(
      `insert into base(ws, d, app, rev)
       select $1::int, d, app, rev from unnest($2::text[], $3::text[], $4::float8[]) as t(d, app, rev)
       on conflict(ws, d, app) do update set rev = excluded.rev`,
      [id, bl.map((r) => r.d), bl.map((r) => text(r.app, 100)), bl.map((r) => +r.rev)]
    );
  const ol = hasO ? dedupe(osrc!.filter((r) => text(r.name, 80)), (r) => text(r.name, 80)) : [];
  if (ol.length)
    await Q(
      `insert into osrc(ws, name, monthly, from_m, to_m)
       select $1::int, name, monthly, from_m, to_m from unnest($2::text[], $3::float8[], $4::text[], $5::text[]) as t(name, monthly, from_m, to_m)
       on conflict(ws, name) do update set monthly = excluded.monthly, from_m = excluded.from_m, to_m = excluded.to_m`,
      [id, ol.map((r) => text(r.name, 80)), ol.map((r) => numOrNull(r.monthly) ?? 0), ol.map((r) => isMonth(r.from_m)), ol.map((r) => isMonth(r.to_m))]
    );
  const el = hasE ? dedupe(ecat!.filter((r) => text(r.name, 80)), (r) => text(r.name, 80)) : [];
  if (el.length)
    await Q(
      `insert into ecat(ws, name, monthly, every_n, start_m, pos)
       select $1::int, name, monthly, every_n, start_m, pos from unnest($2::text[], $3::float8[], $4::int[], $5::text[], $6::int[]) as t(name, monthly, every_n, start_m, pos)
       on conflict(ws, name) do update set monthly = excluded.monthly, every_n = excluded.every_n, start_m = excluded.start_m, pos = excluded.pos`,
      [id, el.map((r) => text(r.name, 80)), el.map((r) => numOrNull(r.monthly) ?? 0), el.map((r) => Math.max(1, Math.round(numOrNull(r.every_n) ?? 1))), el.map((r) => isMonth(r.start_m)), el.map((_, i) => i + 1)]
    );
  res.json({ daily: dl.length, led: ll.length, base: bl.length, osrc: ol.length, ecat: el.length, sync: ledStats });
}));
