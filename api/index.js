// Finance Tracker API: Express app that runs as a single Vercel function.
// Needs two environment variables: DATABASE_URL (Neon) and SECRET (any long random string).
const express = require('express');
const { neon } = require('@neondatabase/serverless');
const crypto = require('crypto');

let client;
const Q = (text, params = []) => (client || (client = neon(process.env.DATABASE_URL))).query(text, params);

// 003_expense_categories.sql: the default expense categories (with budgets from the old monthly costs) for workspaces that have none.
const SEED_ECAT = `insert into ecat(ws, name, monthly, every_n, start_m, pos)
select w.id, c.name,
  case c.name
    when 'Living, not itemised' then coalesce((w.cfg::json->'cost'->>'living')::numeric, 13500)
    when 'Medical' then coalesce((w.cfg::json->'cost'->>'medical')::numeric, 5000)
    when 'Business (agency, API, dues)' then coalesce((w.cfg::json->'cost'->>'agency')::numeric, 10500)
    when 'Travel / tour' then coalesce((w.cfg::json->'cost'->>'tour')::numeric, 15000)
    when 'Savings (DPS)' then coalesce((w.cfg::json->'cost'->>'dps')::numeric, 5000)
    when 'Other' then coalesce((w.cfg::json->'cost'->>'other')::numeric, 0)
    else 0 end,
  case when c.name = 'Travel / tour' then greatest(1, coalesce((w.cfg::json->'cost'->>'tourEvery')::numeric, 3)::int) else 1 end,
  case when c.name = 'Travel / tour' then to_char((coalesce(nullif(w.cfg::json->>'planStart', ''), to_char(now(), 'YYYY-MM')) || '-01')::date + make_interval(months => greatest(0, coalesce((w.cfg::json->'cost'->>'tourStart')::numeric, 4)::int - 1)), 'YYYY-MM') end,
  c.pos
from ws w cross join (values ('Rent & utilities', 1), ('Groceries', 2), ('Restaurant & snacks', 3), ('Shopping', 4), ('Transport', 5), ('Medical', 6), ('Business (agency, API, dues)', 7), ('Travel / tour', 8), ('Savings (DPS)', 9), ('Family & gifts', 10), ('Living, not itemised', 11), ('Other', 12)) as c(name, pos)
where not exists (select 1 from ecat e where e.ws = w.id)
returning ws`;
const RENAME_EXPENSES = [['Expense: Living', 'Expense: Living, not itemised'], ['Expense: Agency', 'Expense: Business (agency, API, dues)'], ['Expense: Tour', 'Expense: Travel / tour'], ['Expense: DPS', 'Expense: Savings (DPS)']];

let ready;
const init = () =>
  ready ||
  (ready = (async () => {
    await Q('create table if not exists users(id serial primary key, u text unique, pw text, q text, a text)');
    await Q('create table if not exists ws(id serial primary key, uid int, name text, cfg text)');
    await Q('create table if not exists daily(ws int, d text, app text, rev double precision, web double precision, push double precision, primary key(ws, d, app))');
    await Q('create table if not exists led(id serial primary key, ws int, d text, cat text, amt double precision, note text, party text, link text)');
    await Q('create table if not exists base(ws int, d text, app text, rev double precision, primary key(ws, d, app))');
    await Q('create table if not exists tries(k text, t bigint)');
    await Q('alter table led add column if not exists grp text');
    await Q('create table if not exists agency(id serial primary key, owner int, name text, cfg text)');
    await Q('create table if not exists agency_m(agency int, uid int, primary key(agency, uid))');
    await Q('create table if not exists agtx(id serial primary key, agency int, d text, type text, cat text, descr text, founder text, amt double precision, emp text, note text, src int)');
    await Q('create table if not exists agemp(id serial primary key, agency int, name text, desig text, started text, ended text, monthly double precision)');
    // 002_other_earning.sql
    await Q('create table if not exists osrc(id serial primary key, ws int not null, name text not null, monthly double precision default 0, from_m text, to_m text, unique (ws, name))');
    await Q('create index if not exists led_ws_cat_d on led(ws, cat, d)');
    // 003_expense_categories.sql
    await Q('create table if not exists ecat(id serial primary key, ws int not null, name text not null, monthly double precision default 0, every_n int default 1, start_m text, pos int default 0, unique (ws, name))');
    // Workspaces that have no categories yet: move old expense names to the new ones, clear the people tag, then add the categories.
    const fresh = (await Q('select id from ws w where not exists (select 1 from ecat e where e.ws = w.id)')).map((r) => r.id);
    if (fresh.length) {
      for (const [a, b] of RENAME_EXPENSES) await Q('update led set cat = $1 where cat = $2 and ws = any($3::int[])', [b, a, fresh]);
      await Q("update led set grp = null where cat like 'Expense:%' and grp is not null and ws = any($1::int[])", [fresh]);
      await Q(SEED_ECAT);
    }
  })().catch((e) => {
    ready = null;
    throw e;
  }));

// ---- helpers -------------------------------------------------------------
const hash = (s) => {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(s, salt, 32).toString('hex');
};
const verify = (s, h) => {
  const [salt, key] = String(h || '').split(':');
  if (!salt || !key) return false;
  const a = Buffer.from(key, 'hex'), b = crypto.scryptSync(s, salt, 32);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
const mac = (p) => crypto.createHmac('sha256', process.env.SECRET).update(p).digest('hex');
const token = (id) => {
  const p = id + '.' + (Date.now() + 30 * 864e5);
  return p + '.' + mac(p);
};
const norm = (s) => String(s || '').trim().toLowerCase();
const fail = (res, code, e) => res.status(code).json({ e });
const wrap = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch((e) => {
    if (e.status) return fail(res, e.status, e.msg || 'Bad request');
    console.error(e);
    fail(res, 500, 'Server error');
  });
// Too many wrong attempts: 8 per 15 minutes per key.
const tooMany = async (key) => {
  await Q('delete from tries where t < $1', [Date.now() - 9e5]);
  const [{ n }] = await Q('select count(*)::int n from tries where k = $1', [key]);
  if (n >= 8) return true;
  await Q('insert into tries values($1, $2)', [key, Date.now()]);
  return false;
};
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const numOrNull = (v) => (v === '' || v == null || !Number.isFinite(+v) ? null : +v);
const text = (v, max = 200) => (v == null || v === '' ? null : String(v).slice(0, max));

const app = express();
app.use(express.json({ limit: '4mb' }));

// Refuse to run without configuration, with a readable message.
app.use(
  wrap(async (req, res, next) => {
    if (!process.env.SECRET || !process.env.DATABASE_URL) return fail(res, 500, 'Server not configured: set SECRET and DATABASE_URL in Vercel environment variables, then redeploy');
    await init();
    next();
  })
);

app.get('/api/health', (req, res) => res.json({ ok: true }));

// ---- accounts ------------------------------------------------------------
app.post('/api/register', wrap(async (req, res) => {
  if (process.env.ALLOW_REGISTER === '0') return fail(res, 403, 'Sign-up is closed on this server');
  const { u, pw, sq, sa } = req.body;
  if (!u || !pw || pw.length < 8 || !sq || !sa) return fail(res, 400, 'Username, password (8+ characters), security question and answer are required');
  try {
    const [x] = await Q('insert into users(u, pw, q, a) values($1, $2, $3, $4) returning id', [norm(u), hash(pw), sq, hash(norm(sa))]);
    res.json({ token: token(x.id) });
  } catch {
    fail(res, 400, 'Username already taken');
  }
}));

app.post('/api/login', wrap(async (req, res) => {
  const u = norm(req.body.u);
  if (await tooMany((req.headers['x-forwarded-for'] || '') + u)) return fail(res, 429, 'Too many attempts. Wait 15 minutes.');
  const [x] = await Q('select * from users where u = $1', [u]);
  if (!x || !verify(req.body.pw || '', x.pw)) return fail(res, 401, 'Wrong username or password');
  res.json({ token: token(x.id) });
}));

app.post('/api/recover', wrap(async (req, res) => {
  const u = norm(req.body.u);
  const [x] = await Q('select * from users where u = $1', [u]);
  if (!req.body.sa) return x ? res.json({ q: x.q }) : fail(res, 404, 'No such user');
  if (!x || (await tooMany('rec' + u)) || !verify(norm(req.body.sa), x.a) || (req.body.pw || '').length < 8) return fail(res, 401, 'Wrong answer or new password too short');
  await Q('update users set pw = $1 where id = $2', [hash(req.body.pw), x.id]);
  res.json({ token: token(x.id) });
}));

// Everything below needs a valid token.
app.use('/api', (req, res, next) => {
  const t = (req.headers.authorization || '').slice(7).split('.');
  if (t.length !== 3 || mac(t[0] + '.' + t[1]) !== t[2] || +t[1] < Date.now()) return res.sendStatus(401);
  req.uid = +t[0];
  next();
});

// Loads req.w and makes sure the workspace belongs to the caller.
const own = wrap(async (req, res, next) => {
  if (!/^\d+$/.test(req.params.id)) return res.sendStatus(404);
  const [w] = await Q('select * from ws where id = $1 and uid = $2', [req.params.id, req.uid]);
  if (!w) return res.sendStatus(404);
  req.w = w;
  next();
});

// ---- workspaces ----------------------------------------------------------
app.get('/api/ws', wrap(async (req, res) => {
  const rows = await Q('select id, name, cfg from ws where uid = $1 order by id', [req.uid]);
  res.json(rows.map((w) => ({ ...w, cfg: JSON.parse(w.cfg) })));
}));

app.post('/api/ws', wrap(async (req, res) => {
  const [x] = await Q('insert into ws(uid, name, cfg) values($1, $2, $3) returning id', [req.uid, text(req.body.name, 80) || 'Workspace', JSON.stringify(req.body.cfg || {})]);
  await Q(SEED_ECAT);
  res.json({ id: x.id });
}));

app.put('/api/ws/:id', own, wrap(async (req, res) => {
  await Q('update ws set name = $1, cfg = $2 where id = $3', [text(req.body.name, 80) || req.w.name, JSON.stringify(req.body.cfg || {}), req.w.id]);
  res.json({ ok: 1 });
}));

app.delete('/api/ws/:id', own, wrap(async (req, res) => {
  await Q('delete from agtx where src in (select id from led where ws = $1)', [req.w.id]);
  for (const t of ['daily', 'led', 'base', 'osrc', 'ecat']) await Q(`delete from ${t} where ws = $1`, [req.w.id]);
  await Q('delete from ws where id = $1', [req.w.id]);
  res.json({ ok: 1 });
}));

app.get('/api/ws/:id/data', own, wrap(async (req, res) => {
  const id = req.w.id;
  const [daily, led, base, agl, osrc, ecat] = await Promise.all([
    Q('select d, app, rev, web, push from daily where ws = $1', [id]),
    Q('select * from led where ws = $1 order by d desc, id desc', [id]),
    Q('select d, app, rev from base where ws = $1', [id]),
    Q('select a.src, a.agency, a.type, a.cat from agtx a join led l on l.id = a.src where l.ws = $1', [id]),
    Q('select id, name, monthly, from_m, to_m from osrc where ws = $1 order by id', [id]),
    Q('select id, name, monthly, every_n, start_m from ecat where ws = $1 order by pos, id', [id]),
  ]);
  res.json({ daily, led, base, agl, osrc, ecat });
}));

// ---- daily ---------------------------------------------------------------
app.put('/api/ws/:id/daily', own, wrap(async (req, res) => {
  const { d, app: a, rev, web, push } = req.body;
  if (!isDate(d) || !a) return fail(res, 400, 'Date and app are required');
  const v = [numOrNull(rev), numOrNull(web), numOrNull(push)];
  if (v.every((x) => x == null)) await Q('delete from daily where ws = $1 and d = $2 and app = $3', [req.w.id, d, a]);
  else await Q('insert into daily(ws, d, app, rev, web, push) values($1, $2, $3, $4, $5, $6) on conflict(ws, d, app) do update set rev = excluded.rev, web = excluded.web, push = excluded.push', [req.w.id, d, a, ...v]);
  res.json({ ok: 1 });
}));

// ---- ledger --------------------------------------------------------------
const AG_TYPES = ['Earning', 'Expense', 'Investment', 'Withdrawal', 'Transfer'];
const canBook = async (uid, book) => /^\d+$/.test(String(book)) && (await Q('select 1 from agency_m where agency = $1 and uid = $2', [book, uid])).length > 0;

// Keeps the Agency book entry that mirrors a personal ledger entry in step with it.
// agency = null removes the mirror; { book, type, cat, founder } creates or updates it.
const syncAgency = async (uid, ledId, row, agency) => {
  if (!agency) return Q('delete from agtx where src = $1', [ledId]);
  if (!(await canBook(uid, agency.book))) throw Object.assign(new Error('bad'), { status: 400, msg: 'You are not a member of that Agency book' });
  const type = ['Earning', 'Expense', 'Investment'].includes(agency.type) ? agency.type : 'Expense';
  const founder = type === 'Earning' ? 'N/A' : text(agency.founder, 60) || 'N/A';
  const vals = [+agency.book, row.d, type, text(agency.cat, 100) || 'Other', text(row.note || row.party || row.cat, 200), founder, +row.amt, text(row.note, 300), ledId];
  const have = await Q('select id from agtx where src = $1', [ledId]);
  if (have.length) await Q('update agtx set agency = $1, d = $2, type = $3, cat = $4, descr = $5, founder = $6, amt = $7, note = $8 where src = $9', vals);
  else await Q('insert into agtx(agency, d, type, cat, descr, founder, amt, note, src) values($1, $2, $3, $4, $5, $6, $7, $8, $9)', vals);
};

app.post('/api/ws/:id/led', own, wrap(async (req, res) => {
  const { d, cat, amt, note, party, kind, grp, agency } = req.body;
  if (!isDate(d) || !(+amt > 0)) return fail(res, 400, 'Date and a positive amount are required');
  const insert = 'insert into led(ws, d, cat, amt, note, party, link, grp) values';
  if (kind === 'agency') {
    // Client money passed straight to the agency: two linked entries, your cash does not change.
    const link = crypto.randomBytes(6).toString('hex');
    const ids = await Q(insert + "($1, $2, 'Client payment (pass-through)', $3, $4, $5, $6, null), ($1, $2, 'Sent to agency', $3, $4, $5, $6, null) returning id", [req.w.id, d, +amt, text(note, 300), text(party, 100), link]);
    if (agency && agency.book) await syncAgency(req.uid, ids[0].id, { d, amt, note: note || 'Client payment: ' + (party || ''), party, cat: 'Client Payment' }, { book: agency.book, type: 'Earning', cat: 'Client Payment' });
  } else {
    if (!cat) return fail(res, 400, 'Category is required');
    const [x] = await Q(insert + '($1, $2, $3, $4, $5, $6, null, $7) returning id', [req.w.id, d, text(cat, 100), +amt, text(note, 300), text(party, 100), text(grp, 100)]);
    if (agency) await syncAgency(req.uid, x.id, { d, amt, note, party, cat }, agency);
  }
  res.json({ ok: 1 });
}));

app.put('/api/ws/:id/led/:lid', own, wrap(async (req, res) => {
  const { d, cat, amt, note, party, grp } = req.body;
  if (!/^\d+$/.test(req.params.lid)) return res.sendStatus(404);
  if (!isDate(d) || !(+amt > 0)) return fail(res, 400, 'Date and a positive amount are required');
  const [row] = await Q('select * from led where id = $1 and ws = $2', [req.params.lid, req.w.id]);
  if (!row) return res.sendStatus(404);
  if (row.link) {
    // Both halves of an agency pass-through change together; their category stays.
    await Q('update led set d = $1, amt = $2, note = $3, party = $4 where ws = $5 and link = $6', [d, +amt, text(note, 300), text(party, 100), req.w.id, row.link]);
  } else {
    if (!cat) return fail(res, 400, 'Category is required');
    await Q('update led set d = $1, cat = $2, amt = $3, note = $4, party = $5, grp = $6 where id = $7', [d, text(cat, 100), +amt, text(note, 300), text(party, 100), text(grp, 100), row.id]);
  }
  if ('agency' in req.body) await syncAgency(req.uid, row.id, { d, amt, note, party, cat: cat || row.cat }, req.body.agency);
  else if (row.link) await Q('update agtx set d = $1, amt = $2 where src = $3', [d, +amt, row.id]);
  res.json({ ok: 1 });
}));

app.delete('/api/ws/:id/led/:lid', own, wrap(async (req, res) => {
  if (!/^\d+$/.test(req.params.lid)) return res.sendStatus(404);
  const gone = await Q('select id from led where ws = $1 and (id = $2 or (link is not null and link = (select link from led where id = $2 and ws = $1)))', [req.w.id, req.params.lid]);
  for (const g of gone) {
    await Q('delete from agtx where src = $1', [g.id]);
    await Q('delete from led where id = $1', [g.id]);
  }
  res.json({ ok: 1 });
}));

// ---- other earning sources -----------------------------------------------
// One row per source with the amount expected each month. Saving a name that exists updates it.
const isMonth = (s) => (typeof s === 'string' && /^\d{4}-\d{2}$/.test(s) ? s : null);
app.post('/api/ws/:id/osrc', own, wrap(async (req, res) => {
  const name = text(req.body.name, 80);
  if (!name) return fail(res, 400, 'Source name is required');
  await Q('insert into osrc(ws, name, monthly, from_m, to_m) values($1, $2, $3, $4, $5) on conflict(ws, name) do update set monthly = excluded.monthly, from_m = excluded.from_m, to_m = excluded.to_m',
    [req.w.id, name, numOrNull(req.body.monthly) ?? 0, isMonth(req.body.from_m), isMonth(req.body.to_m)]);
  res.json({ ok: 1 });
}));

app.delete('/api/ws/:id/osrc/:oid', own, wrap(async (req, res) => {
  if (!/^\d+$/.test(req.params.oid)) return res.sendStatus(404);
  await Q('delete from osrc where id = $1 and ws = $2', [req.params.oid, req.w.id]);
  res.json({ ok: 1 });
}));

// ---- expense categories ------------------------------------------------------
// Entries are led rows with cat = 'Expense: <name>'. Renaming a category renames its entries; removing one moves them to Other.
app.post('/api/ws/:id/ecat', own, wrap(async (req, res) => {
  const name = text(req.body.name, 80);
  if (!name) return fail(res, 400, 'Category name is required');
  const monthly = numOrNull(req.body.monthly) ?? 0, every = Math.max(1, Math.round(numOrNull(req.body.every_n) ?? 1)), start = isMonth(req.body.start_m);
  const ws = req.w.id;
  try {
    if (req.body.id) {
      if (!/^\d+$/.test(String(req.body.id))) return res.sendStatus(404);
      const [old] = await Q('select name from ecat where id = $1 and ws = $2', [req.body.id, ws]);
      if (!old) return res.sendStatus(404);
      await Q('update ecat set name = $1, monthly = $2, every_n = $3, start_m = $4 where id = $5 and ws = $6', [name, monthly, every, start, req.body.id, ws]);
      if (old.name !== name) await Q('update led set cat = $1 where ws = $2 and cat = $3', ['Expense: ' + name, ws, 'Expense: ' + old.name]);
    } else {
      const [last] = await Q('select coalesce(max(pos), 0) + 1 as p from ecat where ws = $1', [ws]);
      await Q('insert into ecat(ws, name, monthly, every_n, start_m, pos) values($1, $2, $3, $4, $5, $6) on conflict(ws, name) do update set monthly = excluded.monthly, every_n = excluded.every_n, start_m = excluded.start_m', [ws, name, monthly, every, start, last.p]);
    }
  } catch (e) {
    if (e.code === '23505') return fail(res, 400, 'A category with that name already exists');
    throw e;
  }
  res.json({ ok: 1 });
}));

app.delete('/api/ws/:id/ecat/:cid', own, wrap(async (req, res) => {
  if (!/^\d+$/.test(req.params.cid)) return res.sendStatus(404);
  const ws = req.w.id, [row] = await Q('select name from ecat where id = $1 and ws = $2', [req.params.cid, ws]);
  if (!row) return res.sendStatus(404);
  if (row.name === 'Other') return fail(res, 400, 'Other stays: it catches everything that has no category');
  await Q("insert into ecat(ws, name, pos) values($1, 'Other', 99) on conflict(ws, name) do nothing", [ws]);
  await Q("update led set cat = 'Expense: Other' where ws = $1 and cat = $2", [ws, 'Expense: ' + row.name]);
  await Q('delete from ecat where id = $1 and ws = $2', [req.params.cid, ws]);
  res.json({ ok: 1 });
}));

// Renaming a group: the money entries that belong to it follow the new name.
app.post('/api/ws/:id/group-rename', own, wrap(async (req, res) => {
  const from = text(req.body.from, 100), to = text(req.body.to, 100);
  if (!from || !to) return fail(res, 400, 'Both names are required');
  await Q('update led set grp = $1 where ws = $2 and grp = $3', [to, req.w.id, from]);
  res.json({ ok: 1 });
}));

// ---- bulk import / backup restore / baseline --------------------------------
// Body: { replace, daily: [{d, app, rev, web, push}], led: [{d, cat, amt, note, party}], base: [{d, app, rev}], osrc: [{name, monthly, from_m, to_m}], ecat: [{name, monthly, every_n, start_m}] }
// osrc and ecat are only touched when sent (a JSON backup); an Excel import leaves your sources and categories alone.
// Send big imports in chunks of about 1,500 rows, with replace:true only on the first chunk.
const LIMIT = 5000;
app.post('/api/ws/:id/import', own, wrap(async (req, res) => {
  const { replace, daily = [], led = [], base = [], osrc, ecat } = req.body;
  const hasO = Array.isArray(osrc), hasE = Array.isArray(ecat);
  if ([daily, led, base, ...(hasO ? [osrc] : []), ...(hasE ? [ecat] : [])].some((x) => !Array.isArray(x) || x.length > LIMIT)) return fail(res, 400, `Send at most ${LIMIT} rows per kind per request`);
  const id = req.w.id;
  if (replace) {
    await Q('delete from agtx where src in (select id from led where ws = $1)', [id]);
    for (const t of ['daily', 'led', 'base']) await Q(`delete from ${t} where ws = $1`, [id]);
    if (hasO) await Q('delete from osrc where ws = $1', [id]);
    if (hasE) await Q('delete from ecat where ws = $1', [id]);
  }

  const dedupe = (rows, key) => [...new Map(rows.map((r) => [key(r), r])).values()];
  const dl = dedupe(daily.filter((r) => isDate(r.d) && r.app), (r) => r.d + '|' + r.app);
  if (dl.length)
    await Q(
      `insert into daily(ws, d, app, rev, web, push)
       select $1::int, d, app, rev, web, push from unnest($2::text[], $3::text[], $4::float8[], $5::float8[], $6::float8[]) as t(d, app, rev, web, push)
       on conflict(ws, d, app) do update set rev = excluded.rev, web = excluded.web, push = excluded.push`,
      [id, dl.map((r) => r.d), dl.map((r) => text(r.app, 100)), dl.map((r) => numOrNull(r.rev)), dl.map((r) => numOrNull(r.web)), dl.map((r) => numOrNull(r.push))]
    );

  const ll = led.filter((r) => isDate(r.d) && r.cat && +r.amt > 0);
  if (ll.length)
    await Q(
      `insert into led(ws, d, cat, amt, note, party, link, grp)
       select $1::int, d, cat, amt, note, party, null, grp from unnest($2::text[], $3::text[], $4::float8[], $5::text[], $6::text[], $7::text[]) as t(d, cat, amt, note, party, grp)`,
      [id, ll.map((r) => r.d), ll.map((r) => text(r.cat, 100)), ll.map((r) => +r.amt), ll.map((r) => text(r.note, 300)), ll.map((r) => text(r.party, 100)), ll.map((r) => text(r.grp, 100))]
    );

  const bl = dedupe(base.filter((r) => isDate(r.d) && r.app && numOrNull(r.rev) != null), (r) => r.d + '|' + r.app);
  if (bl.length)
    await Q(
      `insert into base(ws, d, app, rev)
       select $1::int, d, app, rev from unnest($2::text[], $3::text[], $4::float8[]) as t(d, app, rev)
       on conflict(ws, d, app) do update set rev = excluded.rev`,
      [id, bl.map((r) => r.d), bl.map((r) => text(r.app, 100)), bl.map((r) => +r.rev)]
    );
  const ol = hasO ? dedupe(osrc.filter((r) => text(r.name, 80)), (r) => text(r.name, 80)) : [];
  if (ol.length)
    await Q(
      `insert into osrc(ws, name, monthly, from_m, to_m)
       select $1::int, name, monthly, from_m, to_m from unnest($2::text[], $3::float8[], $4::text[], $5::text[]) as t(name, monthly, from_m, to_m)
       on conflict(ws, name) do update set monthly = excluded.monthly, from_m = excluded.from_m, to_m = excluded.to_m`,
      [id, ol.map((r) => text(r.name, 80)), ol.map((r) => numOrNull(r.monthly) ?? 0), ol.map((r) => isMonth(r.from_m)), ol.map((r) => isMonth(r.to_m))]
    );
  const el = hasE ? dedupe(ecat.filter((r) => text(r.name, 80)), (r) => text(r.name, 80)) : [];
  if (el.length)
    await Q(
      `insert into ecat(ws, name, monthly, every_n, start_m, pos)
       select $1::int, name, monthly, every_n, start_m, pos from unnest($2::text[], $3::float8[], $4::int[], $5::text[], $6::int[]) as t(name, monthly, every_n, start_m, pos)
       on conflict(ws, name) do update set monthly = excluded.monthly, every_n = excluded.every_n, start_m = excluded.start_m, pos = excluded.pos`,
      [id, el.map((r) => text(r.name, 80)), el.map((r) => numOrNull(r.monthly) ?? 0), el.map((r) => Math.max(1, Math.round(numOrNull(r.every_n) ?? 1))), el.map((r) => isMonth(r.start_m)), el.map((_, i) => i + 1)]
    );
  res.json({ daily: dl.length, led: ll.length, base: bl.length, osrc: ol.length, ecat: el.length });
}));

// ---- agency books (shared between the founders) ----------------------------
// Loads req.ag and checks the caller is a member of the book.
const member = wrap(async (req, res, next) => {
  if (!/^\d+$/.test(req.params.id)) return res.sendStatus(404);
  const [b] = await Q('select a.* from agency a join agency_m m on m.agency = a.id where a.id = $1 and m.uid = $2', [req.params.id, req.uid]);
  if (!b) return res.sendStatus(404);
  req.ag = b;
  next();
});

app.get('/api/agency', wrap(async (req, res) => {
  const rows = await Q('select a.id, a.name, a.cfg, a.owner from agency a join agency_m m on m.agency = a.id where m.uid = $1 order by a.id', [req.uid]);
  res.json(rows.map((b) => ({ ...b, cfg: JSON.parse(b.cfg || '{}'), mine: b.owner === req.uid })));
}));

app.post('/api/agency', wrap(async (req, res) => {
  const [b] = await Q('insert into agency(owner, name, cfg) values($1, $2, $3) returning id', [req.uid, text(req.body.name, 80) || 'Agency', JSON.stringify(req.body.cfg || {})]);
  await Q('insert into agency_m(agency, uid) values($1, $2)', [b.id, req.uid]);
  res.json({ id: b.id });
}));

app.put('/api/agency/:id', member, wrap(async (req, res) => {
  await Q('update agency set name = $1, cfg = $2 where id = $3', [text(req.body.name, 80) || req.ag.name, JSON.stringify(req.body.cfg || {}), req.ag.id]);
  res.json({ ok: 1 });
}));

app.delete('/api/agency/:id', member, wrap(async (req, res) => {
  if (req.ag.owner !== req.uid) return fail(res, 403, 'Only the person who created the book can delete it');
  for (const t of ['agtx', 'agemp', 'agency_m']) await Q(`delete from ${t} where agency = $1`, [req.ag.id]);
  await Q('delete from agency where id = $1', [req.ag.id]);
  res.json({ ok: 1 });
}));

app.get('/api/agency/:id/data', member, wrap(async (req, res) => {
  const id = req.ag.id;
  const [tx, emp, mem] = await Promise.all([
    Q('select * from agtx where agency = $1 order by d, id', [id]),
    Q('select * from agemp where agency = $1 order by id', [id]),
    Q('select u.u, a.owner = u.id as owner from agency_m m join users u on u.id = m.uid join agency a on a.id = m.agency where m.agency = $1 order by u.id', [id]),
  ]);
  res.json({ tx, emp, members: mem });
}));

// Add a founder by username. They must have registered first.
app.post('/api/agency/:id/members', member, wrap(async (req, res) => {
  const [u] = await Q('select id from users where u = $1', [norm(req.body.u)]);
  if (!u) return fail(res, 404, 'No user with that username. Ask them to create an account first.');
  await Q('insert into agency_m(agency, uid) values($1, $2) on conflict do nothing', [req.ag.id, u.id]);
  res.json({ ok: 1 });
}));

app.delete('/api/agency/:id/members/:u', member, wrap(async (req, res) => {
  if (req.ag.owner !== req.uid) return fail(res, 403, 'Only the owner can remove people');
  const [u] = await Q('select id from users where u = $1', [norm(req.params.u)]);
  if (u && u.id !== req.ag.owner) await Q('delete from agency_m where agency = $1 and uid = $2', [req.ag.id, u.id]);
  res.json({ ok: 1 });
}));

const txVals = (b) => [b.d, b.type, text(b.cat, 100), text(b.descr, 200), text(b.founder, 60) || 'N/A', +b.amt, text(b.emp, 80), text(b.note, 300)];
const txOk = (b) => isDate(b.d) && AG_TYPES.includes(b.type) && +b.amt > 0;

app.post('/api/agency/:id/tx', member, wrap(async (req, res) => {
  if (!txOk(req.body)) return fail(res, 400, 'Date, type and a positive amount are required');
  await Q('insert into agtx(agency, d, type, cat, descr, founder, amt, emp, note) values($1, $2, $3, $4, $5, $6, $7, $8, $9)', [req.ag.id, ...txVals(req.body)]);
  res.json({ ok: 1 });
}));

app.put('/api/agency/:id/tx/:tid', member, wrap(async (req, res) => {
  if (!/^\d+$/.test(req.params.tid) || !txOk(req.body)) return fail(res, 400, 'Date, type and a positive amount are required');
  const [t] = await Q('select src from agtx where id = $1 and agency = $2', [req.params.tid, req.ag.id]);
  if (!t) return res.sendStatus(404);
  if (t.src) return fail(res, 400, 'This entry comes from a personal ledger. Edit it there.');
  await Q('update agtx set d = $1, type = $2, cat = $3, descr = $4, founder = $5, amt = $6, emp = $7, note = $8 where id = $9', [...txVals(req.body), req.params.tid]);
  res.json({ ok: 1 });
}));

app.delete('/api/agency/:id/tx/:tid', member, wrap(async (req, res) => {
  if (!/^\d+$/.test(req.params.tid)) return res.sendStatus(404);
  const [t] = await Q('select src from agtx where id = $1 and agency = $2', [req.params.tid, req.ag.id]);
  if (!t) return res.sendStatus(404);
  if (t.src) return fail(res, 400, 'This entry comes from a personal ledger. Delete it there.');
  await Q('delete from agtx where id = $1', [req.params.tid]);
  res.json({ ok: 1 });
}));

const empVals = (b) => [text(b.name, 80), text(b.desig, 80), isDate(b.started) ? b.started : null, isDate(b.ended) ? b.ended : null, numOrNull(b.monthly)];
app.post('/api/agency/:id/emp', member, wrap(async (req, res) => {
  if (!text(req.body.name, 80)) return fail(res, 400, 'Name is required');
  await Q('insert into agemp(agency, name, desig, started, ended, monthly) values($1, $2, $3, $4, $5, $6)', [req.ag.id, ...empVals(req.body)]);
  res.json({ ok: 1 });
}));
app.put('/api/agency/:id/emp/:eid', member, wrap(async (req, res) => {
  if (!/^\d+$/.test(req.params.eid) || !text(req.body.name, 80)) return fail(res, 400, 'Name is required');
  await Q('update agemp set name = $1, desig = $2, started = $3, ended = $4, monthly = $5 where id = $6 and agency = $7', [...empVals(req.body), req.params.eid, req.ag.id]);
  res.json({ ok: 1 });
}));
app.delete('/api/agency/:id/emp/:eid', member, wrap(async (req, res) => {
  if (!/^\d+$/.test(req.params.eid)) return res.sendStatus(404);
  await Q('delete from agemp where id = $1 and agency = $2', [req.params.eid, req.ag.id]);
  res.json({ ok: 1 });
}));

// Bulk import (Excel or backup). Send at most 5,000 rows of each kind per request.
app.post('/api/agency/:id/import', member, wrap(async (req, res) => {
  const { replace, tx = [], emp = [] } = req.body;
  if ([tx, emp].some((x) => !Array.isArray(x) || x.length > LIMIT)) return fail(res, 400, `Send at most ${LIMIT} rows per request`);
  const id = req.ag.id;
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

// Malformed JSON etc.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  fail(res, err.status || 500, err.msg || (err.status ? 'Bad request' : 'Server error'));
});

module.exports = app;
