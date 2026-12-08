// API client, loading, saving and the small helpers every screen uses.
import { T, W, D, AG, WS, SHARED, setT, setWS, setW, setD, setME, setShared, render, logout } from './state.js';
import { normCfg, starterCfg, GDEF } from './core.js';
import { normAg } from './agency.js';

// Counts requests in flight: while any is running the page shows a progress bar and a spinner (see style.css).
let BUSY = 0;
const busy = (n) => {
  BUSY += n;
  document.body.classList.toggle('busy', BUSY > 0);
};
export const api = async (method, url, body) => {
  busy(1);
  try {
    const r = await fetch('/api' + url, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + T },
      body: body && JSON.stringify(body),
    });
    if (r.status === 401 && T) {
      logout();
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
export const toast = (msg) => {
  let t = document.getElementById('toast');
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
// Returns true when it worked, and redraws the screen either way.
export const run = (fn) => async (...a) => {
  try {
    await fn(...a);
    return true;
  } catch (e) {
    alert(e.message);
    return false;
  } finally {
    render();
  }
};

// ---- workspace data ----------------------------------------------------------------
// Shared groups arrive next to your own data. Each member sees the group with their own name (who -> your name),
// and everything of the group is tagged so it is saved back to the group, not to your personal workspace.
const mapName = (n, g, me) => (n === g.who ? me : n);
const mapCat = (cat, g, me) => (g.who === me ? cat : cat.replace(/: (.+)$/, (_, n) => ': ' + mapName(n, g, me)));
// the opposite, when saving to the group
export const toStore = (cat, gname) => {
  const g = SHARED.find((x) => Object.keys(x.cfg.groups)[0] === gname);
  return g && g.who !== W.raw.me ? cat.replace(/: (.+)$/, (_, n) => ': ' + (n === W.raw.me ? g.who : n)) : cat;
};

function compose(raw, shared) {
  const cfg = { ...raw, groups: { ...raw.groups }, apps: [...raw.apps], appGroup: { ...raw.appGroup } };
  for (const g of shared) {
    const name = Object.keys(g.cfg.groups || {})[0];
    if (!name) continue;
    const gc = g.cfg.groups[name], me = raw.me;
    cfg.groups[name] = {
      ...GDEF, ...gc, investors: (gc.investors || []).map((n) => mapName(n, g, me)), partners: (gc.partners || []).map((p) => [mapName(p[0], g, me), p[1]]),
      shared: g.id, role: g.role, who: g.who, owner: g.mine, members: g.members,
    };
    (g.cfg.apps || []).forEach((a) => {
      if (!cfg.apps.includes(a)) cfg.apps.push(a);
      cfg.appGroup[a] = name;
    });
    // One forecast for everyone in the group: its settings replace yours for the forecast.
    if (g.cfg.params && !cfg.paramsFrom) Object.assign(cfg, g.cfg.params, { paramsFrom: g.id });
  }
  return normCfg(cfg);
}

export const load = async () => {
  const d = await api('GET', `/ws/${W.id}/data`);
  const shared = d.shared || [], me = W.raw.me;
  delete d.shared;
  d.base = d.base || [];
  d.agl = d.agl || [];
  d.osrc = d.osrc || [];
  d.ecat = d.ecat || [];
  for (const g of shared) {
    const name = Object.keys(g.cfg.groups || {})[0];
    d.daily.push(...g.daily.map((r) => ({ ...r, ws: g.id, shared: true })));
    d.base.push(...g.base.map((r) => ({ ...r, ws: g.id, shared: true })));
    d.led.push(...g.led.map((r) => ({ ...r, cat: mapCat(r.cat, g, me), grp: r.grp || name, shared: true })));
  }
  setShared(shared);
  W.cfg = compose(W.raw, shared);
  setD(d);
};
// Save changes to the workspace settings (merged into the stored ones). What belongs to a shared group is never saved here.
export const saveCfg = async (patch, name) => {
  const sg = Object.keys(W.cfg.groups).filter((n) => W.cfg.groups[n].shared), sapps = new Set(W.cfg.apps.filter((a) => sg.includes(W.cfg.appGroup[a])));
  const clean = { ...patch };
  if (clean.groups) clean.groups = Object.fromEntries(Object.entries(clean.groups).filter(([n]) => !sg.includes(n)));
  if (clean.apps) clean.apps = clean.apps.filter((a) => !sapps.has(a));
  if (clean.appGroup) clean.appGroup = Object.fromEntries(Object.entries(clean.appGroup).filter(([a]) => !sapps.has(a)));
  ['paramsFrom'].forEach((k) => delete clean[k]);
  const raw = { ...W.raw, ...clean };
  await api('PUT', '/ws/' + W.id, { name: name || W.name, cfg: raw });
  W.raw = raw;
  if (name) W.name = name;
  W.cfg = compose(raw, SHARED);
};

// Where a change goes: the group's own workspace for shared apps and entries, your personal one for the rest.
export const wsOfGroup = (g) => (W.cfg.groups[g] && W.cfg.groups[g].shared) || W.id;
export const wsOfApp = (a) => wsOfGroup(W.cfg.appGroup[a]);
export const groupRole = (g) => (W.cfg.groups[g] && W.cfg.groups[g].shared ? W.cfg.groups[g].role : 'owner');
export const canWriteGroup = (g) => groupRole(g) !== 'viewer';
export const canWriteApp = (a) => canWriteGroup(W.cfg.appGroup[a]);
// Change a shared group's own settings (owner only). `change` receives the stored settings and edits them in place.
export const saveGroupCfg = async (gname, change) => {
  const g = SHARED.find((x) => Object.keys(x.cfg.groups)[0] === gname);
  if (!g) throw new Error('That group is not shared');
  if (!g.mine) throw new Error('Only the owner of the group can change this');
  const cfg = JSON.parse(JSON.stringify(g.cfg));
  change(cfg);
  await api('PUT', '/groups/' + g.id, { name: gname, cfg });
  await load();
};

export async function loadAgency() {
  const books = await api('GET', '/agency');
  const pick = books.find((b) => W && b.id == W.cfg.agencyId) || books[0];
  AG.books = books;
  if (!pick) {
    Object.assign(AG, { id: null, name: '', cfg: null, tx: [], emp: [], members: [] });
    return;
  }
  const d = await api('GET', `/agency/${pick.id}/data`);
  Object.assign(AG, { id: pick.id, name: pick.name, cfg: normAg(pick.cfg), mine: pick.mine, tx: d.tx, emp: d.emp, members: d.members });
  const patch = {};
  if (W && W.cfg.agencyId !== pick.id) patch.agencyId = pick.id;
  if (W && !AG.cfg.founders.some((x) => x.name === W.cfg.agFounder)) {
    const me = AG.cfg.founders.find((x) => x.name.toLowerCase() === (localStorage.un || ''));
    if (me) patch.agFounder = me.name;
  }
  if (Object.keys(patch).length) await saveCfg(patch);
}

export const boot = run(async () => {
  setW(null);
  render();
  const me = await api('GET', '/me');
  setME({ u: me.u, plan: me.plan, planUntil: me.planUntil });
  let list = await api('GET', '/ws');
  if (!list.length) {
    const nice = me.u.charAt(0).toUpperCase() + me.u.slice(1);
    await api('POST', '/ws', { name: 'My finances', cfg: starterCfg(nice) });
    list = await api('GET', '/ws');
  }
  setWS(list);
  const w0 = list[0];
  setW({ ...w0, raw: normCfg(w0.cfg), cfg: normCfg(w0.cfg) }); // one personal workspace is all you need
  await Promise.all([load(), loadAgency()]);
  render();
});

// Join a shared group or Agency book with an invite code.
export const joinCode = run(async (code) => {
  const j = await api('POST', '/join', { code });
  await Promise.all([load(), loadAgency()]);
  toast('Joined ' + j.name);
});

export const signIn = async (token, username) => {
  setT(token);
  localStorage.t = token;
  localStorage.un = username.toLowerCase();
  await boot();
};

// Re-read your personal settings (after something moved on the server) and everything else.
export const reloadWs = async () => {
  const list = await api('GET', '/ws');
  const w = list.find((x) => x.id === W.id);
  W.raw = normCfg(w.cfg);
  await load();
};

export const delL = run(async (id) => {
  const row = D.led.find((r) => r.id === id) || {};
  const linked = D.agl.some((x) => x.src == id);
  if (!confirm('Delete this entry?' + (linked ? ' It is also in the Agency book, so that entry is removed too.' : ''))) return;
  await api('DELETE', `/ws/${row.shared ? row.ws : W.id}/led/${id}`);
  await Promise.all([load(), loadAgency()]);
  render();
  toast('Deleted');
});
