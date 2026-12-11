// API client, loading, saving and the small helpers every screen uses.
import { SIGNED_IN, W, D, AG, SHARED, setSignedIn, setWS, setW, setD, setME, setShared, render, logout, ME } from './state';
import { normCfg, starterCfg, GDEF } from './core';
import { normAg } from './agency';
import type { Cfg, Data, Me, SharedGroup } from './types';

// Settings that come from the server or a file are only partly known; the fields the app reads are typed in Cfg.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Bag = Record<string, any>;

// Counts requests in flight: while any is running the page shows a progress bar and a spinner (see style.css).
let BUSY = 0;
const busy = (n: number): void => {
  BUSY += n;
  document.body.classList.toggle('busy', BUSY > 0);
};

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}

// The session is an HttpOnly cookie the browser sends by itself. The extra header is the CSRF defence: a page on another
// site cannot add it to a request it makes in your name.
const send = (method: string, url: string, body: unknown): Promise<Response> =>
  fetch('/api' + url, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

/** For sensitive admin actions the server asks for a fresh authenticator code; one prompt, then the request is repeated. */
async function stepUp(): Promise<boolean> {
  const code = window.prompt('Enter the 6-digit code from your authenticator app to confirm this action.');
  if (!code) return false;
  const r = await send('POST', '/auth/step-up', { code: code.trim() });
  if (!r.ok) throw new ApiError(((await r.json().catch(() => ({}))) as Bag).e || 'That code is not right', r.status);
  return true;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const api = async <T = any>(method: string, url: string, body?: unknown): Promise<T> => {
  busy(1);
  try {
    let r = await send(method, url, body);
    let j = (await r.json().catch(() => ({}))) as Bag;
    if (r.status === 403 && j.code === 'STEPUP' && (await stepUp())) {
      r = await send(method, url, body);
      j = (await r.json().catch(() => ({}))) as Bag;
    }
    if (r.status === 401 && SIGNED_IN && !url.startsWith('/auth/')) {
      logout();
      throw new ApiError('Session expired. Please log in again.', 401);
    }
    if (!r.ok) throw new ApiError(j.e || 'Request failed (' + r.status + ')', r.status, j.code);
    return j as T;
  } catch (e) {
    if (e instanceof TypeError) throw new Error('Could not reach the server. Check your internet connection.');
    throw e;
  } finally {
    busy(-1);
  }
};

// A small message that fades away.
let toastT: ReturnType<typeof setTimeout> | undefined;
export const toast = (msg: string): void => {
  let t = document.getElementById('toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.className = 'show';
  clearTimeout(toastT);
  toastT = setTimeout(() => (t!.className = ''), 2200);
};
// Wraps a handler so errors show as an alert instead of vanishing.
// Returns true when it worked, and redraws the screen either way.
export const run =
  <A extends unknown[]>(fn: (...a: A) => unknown) =>
  async (...a: A): Promise<boolean> => {
    try {
      await fn(...a);
      return true;
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      render();
    }
  };

// ---- workspace data ----------------------------------------------------------------
// Shared groups arrive next to your own data. Each member sees the group with their own name (who -> your name),
// and everything of the group is tagged so it is saved back to the group, not to your personal workspace.
const mapName = (n: string, g: SharedGroup, me: string): string => (n === g.who ? me : n);
const mapCat = (cat: string, g: SharedGroup, me: string): string => (g.who === me ? cat : cat.replace(/: (.+)$/, (_, n: string) => ': ' + mapName(n, g, me)));
// the opposite, when saving to the group
export const toStore = (cat: string, gname: string): string => {
  const g = SHARED.find((x) => Object.keys(x.cfg.groups)[0] === gname);
  return g && g.who !== W.raw.me ? cat.replace(/: (.+)$/, (_, n: string) => ': ' + (n === W.raw.me ? g.who : n)) : cat;
};

function compose(raw: Cfg, shared: SharedGroup[]): Cfg {
  const cfg: Cfg & Bag = { ...raw, groups: { ...raw.groups }, apps: [...raw.apps], appGroup: { ...raw.appGroup } };
  for (const g of shared) {
    const name = Object.keys(g.cfg.groups || {})[0];
    if (!name) continue;
    const gc = g.cfg.groups[name]!, me = raw.me;
    cfg.groups[name] = {
      ...GDEF, ...gc, investors: (gc.investors || []).map((n) => mapName(n, g, me)), partners: (gc.partners || []).map((p): [string, number] => [mapName(p[0], g, me), p[1]]),
      shared: g.id, role: g.role, who: g.who, owner: g.mine, members: g.members,
    };
    (g.cfg.apps || []).forEach((a) => {
      if (!cfg.apps.includes(a)) cfg.apps.push(a);
      cfg.appGroup[a] = name;
    });
    // One forecast for everyone in the group: its settings replace yours for the forecast.
    const params = (g.cfg as Bag).params;
    if (params && !cfg.paramsFrom) Object.assign(cfg, params, { paramsFrom: g.id });
  }
  return normCfg(cfg);
}

export const load = async (): Promise<void> => {
  const d = await api<Data & { shared?: SharedGroup[] }>('GET', `/ws/${W.id}/data`);
  const shared = d.shared || [], me = W.raw.me;
  delete d.shared;
  d.base = d.base || [];
  d.agl = d.agl || [];
  d.osrc = d.osrc || [];
  d.ecat = d.ecat || [];
  for (const g of shared) {
    const name = Object.keys(g.cfg.groups || {})[0] ?? '';
    d.daily.push(...g.daily.map((r) => ({ ...r, ws: g.id, shared: true })));
    d.base.push(...g.base.map((r) => ({ ...r, ws: g.id, shared: true })));
    d.led.push(...g.led.map((r) => ({ ...r, cat: mapCat(r.cat, g, me), grp: r.grp || name, shared: true })));
  }
  setShared(shared);
  W.cfg = compose(W.raw, shared);
  setD(d);
};
// Save changes to the workspace settings (merged into the stored ones). What belongs to a shared group is never saved here.
export const saveCfg = async (patch: Bag, name?: string): Promise<void> => {
  const sg = Object.keys(W.cfg.groups).filter((n) => W.cfg.groups[n]!.shared), sapps = new Set(W.cfg.apps.filter((a) => sg.includes(W.cfg.appGroup[a]!)));
  const clean: Bag = { ...patch };
  if (clean.groups) clean.groups = Object.fromEntries(Object.entries(clean.groups).filter(([n]) => !sg.includes(n)));
  if (clean.apps) clean.apps = (clean.apps as string[]).filter((a) => !sapps.has(a));
  if (clean.appGroup) clean.appGroup = Object.fromEntries(Object.entries(clean.appGroup).filter(([a]) => !sapps.has(a)));
  ['paramsFrom'].forEach((k) => delete clean[k]);
  const raw = { ...W.raw, ...clean } as Cfg;
  await api('PUT', '/ws/' + W.id, { name: name || W.name, cfg: raw });
  W.raw = raw;
  if (name) W.name = name;
  W.cfg = compose(raw, SHARED);
};

// Where a change goes: the group's own workspace for shared apps and entries, your personal one for the rest.
export const wsOfGroup = (g: string): number => (W.cfg.groups[g] && W.cfg.groups[g]!.shared) || W.id;
export const wsOfApp = (a: string): number => wsOfGroup(W.cfg.appGroup[a]!);
export const groupRole = (g: string): string => (W.cfg.groups[g] && W.cfg.groups[g]!.shared ? W.cfg.groups[g]!.role ?? 'viewer' : 'owner');
export const canWriteGroup = (g: string): boolean => groupRole(g) !== 'viewer';
export const canWriteApp = (a: string): boolean => canWriteGroup(W.cfg.appGroup[a]!);
// Change a shared group's own settings (owner only). `change` receives the stored settings and edits them in place.
export const saveGroupCfg = async (gname: string, change: (cfg: Bag) => void): Promise<void> => {
  const g = SHARED.find((x) => Object.keys(x.cfg.groups)[0] === gname);
  if (!g) throw new Error('That group is not shared');
  if (!g.mine) throw new Error('Only the owner of the group can change this');
  const cfg = JSON.parse(JSON.stringify(g.cfg)) as Bag;
  change(cfg);
  await api('PUT', '/groups/' + g.id, { name: gname, cfg });
  await load();
};

export async function loadAgency(): Promise<void> {
  const books = await api<Bag[]>('GET', '/agency');
  const pick = books.find((b) => W.id && b.id == W.cfg.agencyId) || books[0];
  AG.books = books;
  if (!pick) {
    Object.assign(AG, { id: null, name: '', cfg: normAg(null), tx: [], emp: [], members: [] });
    return;
  }
  const d = await api<Bag>('GET', `/agency/${pick.id}/data`);
  Object.assign(AG, { id: pick.id, name: pick.name, cfg: normAg(pick.cfg), mine: pick.mine, tx: d.tx, emp: d.emp, members: d.members });
  const patch: Bag = {};
  if (W.id && W.cfg.agencyId !== pick.id) patch.agencyId = pick.id;
  if (W.id && !AG.cfg.founders.some((x) => x.name === W.cfg.agFounder)) {
    const me = AG.cfg.founders.find((x) => x.name.toLowerCase() === ME.u.toLowerCase());
    if (me) patch.agFounder = me.name;
  }
  if (Object.keys(patch).length) await saveCfg(patch);
}

export const boot = run(async () => {
  setW(null);
  render();
  const me = await api<Me>('GET', '/auth/me');
  setME(me);
  setSignedIn(true);
  let list = await api<Array<{ id: number; name: string; kind?: string; cfg: Bag }>>('GET', '/ws');
  if (!list.length) {
    const nice = me.u.charAt(0).toUpperCase() + me.u.slice(1);
    await api('POST', '/ws', { name: 'My finances', cfg: starterCfg(nice) });
    list = await api('GET', '/ws');
  }
  setWS(list);
  const w0 = list[0]!;
  setW({ id: w0.id, name: w0.name, kind: w0.kind, raw: normCfg(w0.cfg), cfg: normCfg(w0.cfg) }); // one personal workspace is all you need
  await Promise.all([load(), loadAgency()]);
  render();
});

/** On page load: is there already a valid session cookie? Quiet when there is not (the sign-in screen shows instead). */
export async function restoreSession(): Promise<boolean> {
  try {
    const r = await send('GET', '/auth/me', undefined);
    if (!r.ok) return false;
  } catch {
    return false;
  }
  setSignedIn(true);
  await boot();
  return true;
}

// Join a shared group or Agency book with an invite code.
export const joinCode = run(async (code: string) => {
  const j = await api<{ name: string }>('POST', '/auth/join', { code });
  await Promise.all([load(), loadAgency()]);
  toast('Joined ' + j.name);
});

/** Called once the server has accepted a sign-in or sign-up (the cookie is already set). */
export const signIn = async (): Promise<void> => {
  setSignedIn(true);
  await boot();
};

/** Refreshes the account details shown in Settings (two-factor, recovery codes left, plan). */
export const refreshMe = async (): Promise<void> => {
  setME(await api<Me>('GET', '/auth/me'));
  render();
};

export const signOut = async (): Promise<void> => {
  try {
    await api('POST', '/auth/logout');
  } finally {
    logout();
  }
};

// Re-read your personal settings (after something moved on the server) and everything else.
export const reloadWs = async (): Promise<void> => {
  const list = await api<Array<{ id: number; cfg: Bag }>>('GET', '/ws');
  const w = list.find((x) => x.id === W.id);
  if (!w) throw new Error('Workspace not found');
  W.raw = normCfg(w.cfg);
  await load();
};

export const delL = run(async (id: number) => {
  const row = D.led.find((r) => r.id === id);
  const linked = D.agl.some((x) => x.src == id);
  if (!confirm('Delete this entry?' + (linked ? ' It is also in the Agency book, so that entry is removed too.' : ''))) return;
  await api('DELETE', `/ws/${row?.shared ? row.ws : W.id}/led/${id}`);
  await Promise.all([load(), loadAgency()]);
  render();
  toast('Deleted');
});
