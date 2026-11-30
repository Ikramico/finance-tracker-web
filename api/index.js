// Finance Tracker API: Express app that runs as a single Vercel function.
// Needs two environment variables: DATABASE_URL (Neon) and SECRET (any long random string).
const express = require('express');
const { neon } = require('@neondatabase/serverless');
const crypto = require('crypto');

let client;
const Q = (text, params = []) => (client || (client = neon(process.env.DATABASE_URL))).query(text, params);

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
  res.json({ id: x.id });
}));

app.put('/api/ws/:id', own, wrap(async (req, res) => {
  await Q('update ws set name = $1, cfg = $2 where id = $3', [text(req.body.name, 80) || req.w.name, JSON.stringify(req.body.cfg || {}), req.w.id]);
  res.json({ ok: 1 });
}));

app.delete('/api/ws/:id', own, wrap(async (req, res) => {
  for (const t of ['daily', 'led', 'base']) await Q(`delete from ${t} where ws = $1`, [req.w.id]);
  await Q('delete from ws where id = $1', [req.w.id]);
  res.json({ ok: 1 });
}));

app.get('/api/ws/:id/data', own, wrap(async (req, res) => {
  const id = req.w.id;
  const [daily, led, base] = await Promise.all([
    Q('select d, app, rev, web, push from daily where ws = $1', [id]),
    Q('select * from led where ws = $1 order by d desc, id desc', [id]),
    Q('select d, app, rev from base where ws = $1', [id]),
  ]);
  res.json({ daily, led, base });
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
app.post('/api/ws/:id/led', own, wrap(async (req, res) => {
  const { d, cat, amt, note, party, kind } = req.body;
  if (!isDate(d) || !(+amt > 0)) return fail(res, 400, 'Date and a positive amount are required');
  const insert = 'insert into led(ws, d, cat, amt, note, party, link) values';
  if (kind === 'agency') {
    // Client money passed straight to the agency: two linked entries, cash unchanged.
    const link = crypto.randomBytes(6).toString('hex');
    await Q(insert + "($1, $2, 'Client payment (pass-through)', $3, $4, $5, $6), ($1, $2, 'Sent to agency', $3, $4, $5, $6)", [req.w.id, d, +amt, text(note, 300), text(party, 100), link]);
  } else {
    if (!cat) return fail(res, 400, 'Category is required');
    await Q(insert + '($1, $2, $3, $4, $5, $6, null)', [req.w.id, d, text(cat, 100), +amt, text(note, 300), text(party, 100)]);
  }
  res.json({ ok: 1 });
}));

app.put('/api/ws/:id/led/:lid', own, wrap(async (req, res) => {
  const { d, cat, amt, note, party } = req.body;
  if (!/^\d+$/.test(req.params.lid)) return res.sendStatus(404);
  if (!isDate(d) || !(+amt > 0)) return fail(res, 400, 'Date and a positive amount are required');
  const [row] = await Q('select * from led where id = $1 and ws = $2', [req.params.lid, req.w.id]);
  if (!row) return res.sendStatus(404);
  if (row.link) {
    // Both halves of an agency pass-through change together; their category stays.
    await Q('update led set d = $1, amt = $2, note = $3, party = $4 where ws = $5 and link = $6', [d, +amt, text(note, 300), text(party, 100), req.w.id, row.link]);
  } else {
    if (!cat) return fail(res, 400, 'Category is required');
    await Q('update led set d = $1, cat = $2, amt = $3, note = $4, party = $5 where id = $6', [d, text(cat, 100), +amt, text(note, 300), text(party, 100), row.id]);
  }
  res.json({ ok: 1 });
}));

app.delete('/api/ws/:id/led/:lid', own, wrap(async (req, res) => {
  if (!/^\d+$/.test(req.params.lid)) return res.sendStatus(404);
  await Q('delete from led where ws = $1 and (id = $2 or (link is not null and link = (select link from led where id = $2 and ws = $1)))', [req.w.id, req.params.lid]);
  res.json({ ok: 1 });
}));

// ---- bulk import / backup restore / baseline --------------------------------
// Body: { replace, daily: [{d, app, rev, web, push}], led: [{d, cat, amt, note, party}], base: [{d, app, rev}] }
// Send big imports in chunks of about 1,500 rows, with replace:true only on the first chunk.
const LIMIT = 5000;
app.post('/api/ws/:id/import', own, wrap(async (req, res) => {
  const { replace, daily = [], led = [], base = [] } = req.body;
  if ([daily, led, base].some((x) => !Array.isArray(x) || x.length > LIMIT)) return fail(res, 400, `Send at most ${LIMIT} rows per kind per request`);
  const id = req.w.id;
  if (replace) for (const t of ['daily', 'led', 'base']) await Q(`delete from ${t} where ws = $1`, [id]);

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
      `insert into led(ws, d, cat, amt, note, party, link)
       select $1::int, d, cat, amt, note, party, null from unnest($2::text[], $3::text[], $4::float8[], $5::text[], $6::text[]) as t(d, cat, amt, note, party)`,
      [id, ll.map((r) => r.d), ll.map((r) => text(r.cat, 100)), ll.map((r) => +r.amt), ll.map((r) => text(r.note, 300)), ll.map((r) => text(r.party, 100))]
    );

  const bl = dedupe(base.filter((r) => isDate(r.d) && r.app && numOrNull(r.rev) != null), (r) => r.d + '|' + r.app);
  if (bl.length)
    await Q(
      `insert into base(ws, d, app, rev)
       select $1::int, d, app, rev from unnest($2::text[], $3::text[], $4::float8[]) as t(d, app, rev)
       on conflict(ws, d, app) do update set rev = excluded.rev`,
      [id, bl.map((r) => r.d), bl.map((r) => text(r.app, 100)), bl.map((r) => +r.rev)]
    );
  res.json({ daily: dl.length, led: ll.length, base: bl.length });
}));

// Malformed JSON etc.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  fail(res, err.status || 500, err.status ? 'Bad request' : 'Server error');
});

module.exports = app;
