// API client, loading, saving and the small helpers every screen uses.
import { T, W, D, AG, WS, setT, setWS, setW, setD, render, logout } from './state.js';
import { normCfg, starterCfg } from './core.js';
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
export const load = async () => {
  const d = await api('GET', `/ws/${W.id}/data`);
  d.base = d.base || [];
  d.agl = d.agl || [];
  d.osrc = d.osrc || [];
  d.ecat = d.ecat || [];
  setD(d);
};
// Save changes to the workspace settings (merged into the current ones).
export const saveCfg = async (patch, name) => {
  const cfg = { ...W.cfg, ...patch };
  await api('PUT', '/ws/' + W.id, { name: name || W.name, cfg });
  W.cfg = cfg;
  if (name) W.name = name;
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
  const list = (await api('GET', '/ws')).map((w) => ({ ...w, cfg: normCfg(w.cfg) }));
  if (!list.length) {
    await api('POST', '/ws', { name: 'My finances', cfg: starterCfg() });
    return boot();
  }
  setWS(list);
  setW(list[0]); // one workspace is all you need
  await Promise.all([load(), loadAgency()]);
  render();
});

export const signIn = async (token, username) => {
  setT(token);
  localStorage.t = token;
  localStorage.un = username.toLowerCase();
  await boot();
};

export const delL = run(async (id) => {
  const linked = D.agl.some((x) => x.src == id);
  if (!confirm('Delete this entry?' + (linked ? ' It is also in the Agency book, so that entry is removed too.' : ''))) return;
  await api('DELETE', `/ws/${W.id}/led/${id}`);
  await Promise.all([load(), loadAgency()]);
  render();
  toast('Deleted');
});
