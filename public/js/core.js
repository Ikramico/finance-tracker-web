'use strict';
/* Shared helpers, defaults, API client, sign-in and workspace state. */

const $ = (id) => document.getElementById(id);
const f = (n) => Math.round(n || 0).toLocaleString('en-US');
const pad = (n) => String(n).padStart(2, '0');
const today = () => {
  const d = new Date();
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt() + ';');
const add = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const mo = (d) => d.slice(0, 7);
const nextM = (m, n) => {
  const [y, x] = m.split('-').map(Number), t = y * 12 + x - 1 + n;
  return Math.floor(t / 12) + '-' + pad((t % 12) + 1);
};
const monthsBetween = (a, b) => {
  const [y1, m1] = a.split('-').map(Number), [y2, m2] = b.split('-').map(Number);
  return y2 * 12 + m2 - (y1 * 12 + m1);
};
const monthDays = (m) => {
  const [y, x] = m.split('-').map(Number);
  return new Date(Date.UTC(y, x, 0)).getUTCDate();
};
const sum = (arr, fn) => arr.reduce((s, x) => s + fn(x), 0);

// ---- pages for long lists: 30 rows a page, or 50, 100, all -------------------------------------------------
const PG = {};
function pager(key, rows) {
  const s = PG[key] || (PG[key] = { page: 1, size: 30, n: -1 }), n = rows.length;
  if (s.n !== n) s.page = 1; // a new filter or a new entry starts at page 1
  s.n = n;
  const size = s.size || n || 1, pages = Math.max(1, Math.ceil(n / size));
  s.page = Math.min(Math.max(1, s.page), pages);
  const from = (s.page - 1) * size, to = Math.min(n, from + size);
  s.bar = n <= 30 ? '' : `<div class=pgbar><small>${from + 1}–${to} of ${n}</small><span class=pgb><button class=g ${s.page <= 1 ? 'disabled' : ''} onclick="pgGo('${key}',${s.page - 1})">‹ Previous</button><b>Page ${s.page} of ${pages}</b><button class=g ${s.page >= pages ? 'disabled' : ''} onclick="pgGo('${key}',${s.page + 1})">Next ›</button></span><span class=pgs>Per page <select class=pgsel onchange="pgSize('${key}',this.value)">${[30, 50, 100, 0].map((v) => `<option value=${v}${s.size === v ? ' selected' : ''}>${v || 'All'}</option>`).join('')}</select></span></div>`;
  return { rows: rows.slice(from, from + size), bar: s.bar };
}
const pgGo = (k, p) => {
  PG[k].page = p;
  render();
};
const pgSize = (k, v) => {
  PG[k].size = +v;
  PG[k].page = 1;
  render();
};
// A list of rows with its page bar above and below. For table rows use pagedRows and put PG[key].bar after the table.
const paged = (key, rows, fn, empty = '') => {
  const p = pager(key, rows);
  return p.rows.length ? p.bar + p.rows.map(fn).join('') + p.bar : empty;
};
const pagedRows = (key, rows, fn) => pager(key, rows).rows.map(fn).join('');
const bdt = (v) => (v < 0 ? '−' : '') + '৳' + f(Math.abs(v));
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const mlabel = (m, short) => MON[+m.slice(5, 7) - 1] + ' ' + (short ? m.slice(2, 4) : m.slice(0, 4));
const pct = (v) => (v == null || !Number.isFinite(v) ? '' : (v * 100).toFixed(1) + '%');

// Workspace defaults. Everything here can be changed in Settings or on the Apps tab.
const DEF = {
  me: 'A', apps: [], groups: {}, appGroup: {},
  c: 10.1, b: 1.1, kw: 25, kp: 40,        // decay and promo boost per 1,000 spent (the starting point; see auto)
  auto: true,                               // let the forecast tune decay and promo effect from the recorded days
  rebase: 7, fmin: 0.2, fmax: 3, promoDelay: 0, // re-basing on the last N real days, factor limits, days until promo pays
  open: 0, cashFrom: '',                    // opening cash, and the date cash counting starts
  bd: 0.9,                                  // share of your total income that comes from the apps
  planStart: '', planMonths: 13, promoBudget: 0, promoLead: 1, // promo is paid promoLead months before the days it runs
  cost: { living: 13500, medical: 5000, agency: 10500, dps: 5000, other: 0, tour: 15000, tourStart: 4, tourEvery: 3 },
  loans: [],
  agencyId: null, agFounder: '',            // which Agency book is linked, and who you are in it
};
// A group is the people and percentages behind one or more apps.
const GDEF = { share: 0.3785, lag: 1, pool: 0.7, investors: [], partners: [] };
const TPL = {
  apps: ['NoorKids', 'Newsdeck', 'NewsBriefAI', 'Predict', 'Labbaik', 'Match Feed', 'NewsQuicky'],
  share: 0.3785, lag: 1, pool: 0.7, me: 'A',
  investors: ['A', 'Other investor'],
  partners: [['A', 50], ['Other investor', 50]],
};
const normCfg = (cfg) => {
  const c = { ...DEF, ...cfg, cost: { ...DEF.cost, ...((cfg && cfg.cost) || {}) }, loans: ((cfg && cfg.loans) || []).map((l) => ({ ...l })) };
  c.apps = c.apps.slice();
  if (!c.groups || !Object.keys(c.groups).length) {
    // Older workspaces had one set of people for every app: turn that into a single group.
    c.groups = { Main: { share: c.share ?? GDEF.share, lag: c.lag ?? GDEF.lag, pool: c.pool ?? GDEF.pool, investors: (c.investors || []).slice(), partners: (c.partners || []).map((p) => p.slice()) } };
  }
  const names = Object.keys(c.groups);
  for (const g of names) c.groups[g] = { ...GDEF, ...c.groups[g] };
  c.appGroup = { ...(c.appGroup || {}) };
  for (const a of c.apps) if (!c.groups[c.appGroup[a]]) c.appGroup[a] = names[0];
  return c;
};
// The workspace config for a brand new account: your BDApps setup as one group.
const starterCfg = () => ({
  me: TPL.me, apps: TPL.apps, groups: { BDApps: { share: TPL.share, lag: TPL.lag, pool: TPL.pool, investors: TPL.investors, partners: TPL.partners } },
  appGroup: Object.fromEntries(TPL.apps.map((a) => [a, 'BDApps'])),
});
const groupNames = () => Object.keys(W.cfg.groups);
const grpOf = (r) => (r.grp && W.cfg.groups[r.grp] ? r.grp : groupNames()[0]);

const M = document.getElementById('M');

// State
let T = localStorage.t, WS = [], W = null, D = { daily: [], led: [], base: [], agl: [], osrc: [], ecat: [] };
let tab = 'dash', dd = today();

// Counts requests in flight: while any is running the page shows a progress bar and a spinner (see style.css).
let BUSY = 0;
const busy = (n) => {
  BUSY += n;
  document.body.classList.toggle('busy', BUSY > 0);
};
const api = async (method, url, body) => {
  busy(1);
  try {
    const r = await fetch('/api' + url, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + T },
      body: body && JSON.stringify(body),
    });
    if (r.status === 401 && T) {
      out();
      throw new Error('Session expired. Please log in again.');
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.e || 'Request failed (' + r.status + ')');
    return j;
  } catch (e) {
    if (e instanceof TypeError) throw new Error('Could not reach the server. Check your internet connection.');
    throw e;
  } finally {
    busy(-1);
  }
};
// A small message that fades away.
let toastT;
const toast = (msg) => {
  let t = $('toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.className = 'show';
  clearTimeout(toastT);
  toastT = setTimeout(() => (t.className = ''), 2200);
};
// Wraps a handler so errors show as an alert instead of vanishing.
const run = (fn) => async (...a) => {
  try { await fn(...a); } catch (e) { alert(e.message); }
};

function out() {
  T = null;
  W = null;
  delete localStorage.t;
  render();
}

// ---- sign in ---------------------------------------------------------------
let am = 'login', recQ = null; // sign-in mode: login, register or recover

function authView() {
  const sample = [['Jan', 4200], ['Feb', 11800], ['Mar', 3100], ['Apr', -6400], ['May', -17900], ['Jun', -9200]];
  const field = (id, label, type = 'text', extra = '') => `<label><span>${label}</span><input id=${id} type=${type} ${extra}></label>`;
  const title = { login: 'Welcome back', register: 'Create your account', recover: 'Reset your password' }[am];
  M.innerHTML = `<div class=auth><section class=brand>
<div class=logo><i><svg viewBox="0 0 24 24"><path d="M4 17l6-6 4 4 6-8"/></svg></i>Finance Tracker</div>
<h2>Know if the money covers the month.</h2>
<p>Daily app revenue, investors, loans and your agency books in one place, with a plan that shows the month cash runs short.</p>
<div><div class=rw>${sample.map(([m, v]) => `<div class="rc ${v < 0 ? 'neg' : ''}"><small>${m}</small><b>${v < 0 ? '−' : ''}${Math.abs(v / 1000).toFixed(1)}k</b></div>`).join('')}</div><small>Sample plan: green months have cash, red months are short.</small></div>
</section>
<section class=formside><form class=fcard onsubmit="authGo(event)" novalidate>
<h1>${title}</h1>
${am === 'recover' ? '<small>Answer your security question to set a new password.</small>' : ''}
${am === 'recover' ? '' : `<div class=seg><button type=button class="${am === 'login' ? 'on' : ''}" onclick="am='login';authView()">Log in</button><button type=button class="${am === 'register' ? 'on' : ''}" onclick="am='register';authView()">Create account</button></div>`}
<div class=stack>
${field('u', 'Username', 'text', 'autocapitalize=off autocomplete=username autofocus')}
${am === 'recover' && !recQ ? '' : field('p', am === 'recover' ? 'New password' : 'Password', 'password', `autocomplete=${am === 'login' ? 'current-password' : 'new-password'} ${am !== 'login' ? 'placeholder="At least 8 characters"' : ''}`)}
${am === 'register' ? field('sq', 'Security question', 'text', 'placeholder="Used if you forget your password"') + field('sa', 'Security answer') : ''}
${am === 'recover' && recQ ? `<label><span>${esc(recQ)}</span><input id=sa autocomplete=off></label>` : ''}
</div>
<div class=err id=aerr role=alert></div>
<button class=go type=submit>${{ login: 'Log in', register: 'Create account', recover: recQ ? 'Set new password' : 'Continue' }[am]}</button>
<div class=links>${am === 'recover' ? '<button type=button class=linkbtn onclick="am=\'login\';recQ=null;authView()">Back to log in</button>' : '<button type=button class=linkbtn onclick="am=\'recover\';recQ=null;authView()">Forgot password?</button>'}<span></span></div>
</form></section></div>`;
}

const authGo = async (e) => {
  e.preventDefault();
  const err = (m) => ($('aerr').textContent = m);
  const u = $('u').value.trim();
  try {
    if (!u) return err('Enter your username.');
    let j;
    if (am === 'recover') {
      if (!recQ) {
        recQ = (await api('POST', '/recover', { u })).q;
        return authView(), ($('u').value = u);
      }
      j = await api('POST', '/recover', { u, sa: $('sa').value, pw: $('p').value });
    } else {
      if (!$('p').value) return err('Enter your password.');
      j = await api('POST', '/' + am, { u, pw: $('p').value, sq: am === 'register' ? $('sq').value : '', sa: am === 'register' ? $('sa').value : '' });
    }
    T = j.token;
    localStorage.t = T;
    localStorage.un = u.toLowerCase();
    recQ = null;
    await boot();
  } catch (x) {
    err(x.message);
  }
};

const boot = run(async () => {
  M.innerHTML = '<div class=splash><div class=spin></div><p>Loading your finances…</p></div>';
  WS = (await api('GET', '/ws')).map((w) => ({ ...w, cfg: normCfg(w.cfg) }));
  if (!WS.length) {
    await api('POST', '/ws', { name: 'My finances', cfg: starterCfg() });
    return boot();
  }
  W = WS[0]; // one workspace is all you need
  await Promise.all([load(), loadAgency()]);
  render();
});
// Results of calc() and loanInfo() are kept until the data changes (or the screen is drawn again).
let CK = {};
const load = async () => {
  CK = {};
  D = await api('GET', `/ws/${W.id}/data`);
  D.base = D.base || [];
  D.agl = D.agl || [];
  D.osrc = D.osrc || [];
  D.ecat = D.ecat || [];
};
// Save changes to the workspace settings (merged into the current ones).
const saveCfg = async (patch, name) => {
  const cfg = { ...W.cfg, ...patch };
  await api('PUT', '/ws/' + W.id, { name: name || W.name, cfg });
  W.cfg = cfg;
  if (name) W.name = name;
};
