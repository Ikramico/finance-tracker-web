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
const pct = (v) => (v == null || !Number.isFinite(v) ? '' : (v * 100).toFixed(1) + '%');

// Workspace defaults. Everything here can be changed in Settings.
const DEF = {
  c: 10.1, b: 1.1, kw: 25, kp: 40,        // decay and promo boost per 1,000 spent
  rebase: 7, fmin: 0.2, fmax: 3, promoDelay: 0, // re-basing on the last N real days, factor limits, days until promo pays
  open: 0, cashFrom: '',                    // opening cash, and the date cash counting starts
  bd: 0.9,                                  // share of your total income that comes from the apps
  planStart: '', planMonths: 13, promoBudget: 0,
  cost: { living: 13500, medical: 5000, agency: 10500, dps: 5000, other: 0, tour: 15000, tourStart: 4, tourEvery: 3 },
  loans: [],
};
const TPL = {
  a: {
    apps: ['NoorKids', 'Newsdeck', 'NewsBriefAI', 'Predict', 'Labbaik', 'Match Feed', 'NewsQuicky'],
    share: 0.3785, lag: 1, pool: 0.7, me: 'A',
    investors: ['A', 'Other investor'],
    partners: [['A', 50], ['Other investor', 50]],
  },
  solo: { apps: ['App 1'], share: 0.3785, lag: 1, pool: 0, me: 'Me', investors: ['Me'], partners: [['Me', 100]] },
};
const normCfg = (cfg) => ({
  ...DEF,
  ...cfg,
  cost: { ...DEF.cost, ...((cfg && cfg.cost) || {}) },
  loans: ((cfg && cfg.loans) || []).map((l) => ({ ...l })),
});

const M = document.getElementById('M');

// State
let T = localStorage.t, WS = [], W = null, D = { daily: [], led: [], base: [] };
let tab = 'dash', dd = today();

const api = async (method, url, body) => {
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

function authView() {
  M.innerHTML = `<div class=c><h2>Finance Tracker</h2>
<input id=u placeholder=Username autocapitalize=off autocomplete=username><br>
<input id=p type=password placeholder="Password (8+ characters)" autocomplete=current-password><br>
<small>Only for a new account or password recovery:</small><br>
<input id=sq placeholder="Security question"><br><input id=sa placeholder="Security answer"><br><br>
<button onclick="login('login')">Log in</button> <button class=g onclick="login('register')">Create account</button> <button class=g onclick="rec()">Forgot password</button></div>`;
}
const login = run(async (kind) => {
  const j = await api('POST', '/' + kind, { u: $('u').value, pw: $('p').value, sq: $('sq').value, sa: $('sa').value });
  T = j.token;
  localStorage.t = T;
  await boot();
});
const rec = run(async () => {
  const u = $('u').value, j = await api('POST', '/recover', { u });
  const sa = prompt(j.q);
  if (!sa) return;
  const pw = prompt('New password (8+ characters)');
  if (!pw) return;
  const k = await api('POST', '/recover', { u, sa, pw });
  T = k.token;
  localStorage.t = T;
  await boot();
});

const boot = run(async () => {
  WS = (await api('GET', '/ws')).map((w) => ({ ...w, cfg: normCfg(w.cfg) }));
  if (!WS.length) {
    await api('POST', '/ws', { name: 'BDApps (A + partner)', cfg: TPL.a });
    return boot();
  }
  W = WS.find((w) => w.id == localStorage.w) || WS[0];
  await load();
  render();
});
const load = async () => {
  D = await api('GET', `/ws/${W.id}/data`);
  D.base = D.base || [];
};
const pick = run(async (id) => {
  W = WS.find((w) => w.id == id);
  localStorage.w = id;
  await load();
  render();
});
const newWs = run(async () => {
  const n = prompt('Workspace name');
  if (!n) return;
  const a = confirm("OK = start from A's setup (70% investment pool / 30% profit, 50-50 partners).\nCancel = solo / fully custom (100% yours, edit in Settings).");
  const j = await api('POST', '/ws', { name: n, cfg: a ? TPL.a : TPL.solo });
  localStorage.w = j.id;
  boot();
});
// Save changes to the workspace settings (merged into the current ones).
const saveCfg = async (patch, name) => {
  const cfg = { ...W.cfg, ...patch };
  await api('PUT', '/ws/' + W.id, { name: name || W.name, cfg });
  W.cfg = cfg;
  if (name) W.name = name;
};
