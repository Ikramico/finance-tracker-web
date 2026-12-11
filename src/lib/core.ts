// Pure helpers and workspace defaults (no React, no state).
import type { Cfg, Group } from './types';

export const f = (n: number | null | undefined): string => Math.round(n || 0).toLocaleString('en-US');
export const pad = (n: number | string): string => String(n).padStart(2, '0');
export const today = (): string => {
  const d = new Date();
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
};
export const add = (d: string, n: number): string => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
export const mo = (d: string): string => d.slice(0, 7);
export const nextM = (m: string, n: number): string => {
  const [y, x] = m.split('-').map(Number), t = y * 12 + x - 1 + n;
  return Math.floor(t / 12) + '-' + pad((t % 12) + 1);
};
export const monthsBetween = (a: string, b: string): number => {
  const [y1, m1] = a.split('-').map(Number), [y2, m2] = b.split('-').map(Number);
  return y2 * 12 + m2 - (y1 * 12 + m1);
};
export const monthDays = (m: string): number => {
  const [y, x] = m.split('-').map(Number);
  return new Date(Date.UTC(y, x, 0)).getUTCDate();
};
export const sum = <T,>(arr: readonly T[], fn: (x: T) => number): number => arr.reduce((s, x) => s + fn(x), 0);
export const bdt = (v: number): string => (v < 0 ? '−' : '') + '৳' + f(Math.abs(v));
export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const mlabel = (m: string, short?: boolean | number): string => MON[+m.slice(5, 7) - 1] + ' ' + (short ? m.slice(2, 4) : m.slice(0, 4));
export const pct = (v: number | null | undefined): string => (v == null || !Number.isFinite(v) ? '' : (v * 100).toFixed(1) + '%');
export const fmtK = (v: number): string => (v < 0 ? '−' : '') + (Math.abs(v) >= 1000 ? (Math.abs(v) / 1000).toFixed(Math.abs(v) >= 100000 ? 0 : 1) + 'k' : f(Math.abs(v)));
export const monthTitle = (m: string): string => new Date(m + '-15T00:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

// Workspace defaults. Everything here can be changed in Settings or on the Apps tab.
export const DEF: Cfg = {
  me: 'A', apps: [], groups: {}, appGroup: {},
  c: 10.1, b: 1.1, kw: 25, kp: 40,
  auto: true,
  rebase: 7, fmin: 0.2, fmax: 3, promoDelay: 0,
  open: 0, cashFrom: '',
  bd: 1,
  planStart: '', planMonths: 13, promoBudget: 0, promoLead: 0,
  cost: { living: 13500, medical: 5000, agency: 10500, dps: 5000, other: 0, tour: 15000, tourStart: 4, tourEvery: 3 },
  loans: [],
  agencyId: null, agFounder: '',
};
// A group is the people and percentages behind one or more apps.
export const GDEF: Group = { share: 0.3785, lag: 1, pool: 0.7, investors: [], partners: [] };
export const TPL = {
  apps: ['NoorKids', 'Newsdeck', 'NewsBriefAI', 'Predict', 'Labbaik', 'Match Feed', 'NewsQuicky'],
  share: 0.3785, lag: 1, pool: 0.7, me: 'A',
  investors: ['A', 'Other investor'],
  partners: [['A', 50], ['Other investor', 50]],
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const normCfg = (cfg: any): Cfg => {
  // Older workspaces stored one set of people at the top level; they are read here.
  const c: any = { ...DEF, ...cfg, cost: { ...DEF.cost, ...((cfg && cfg.cost) || {}) }, loans: ((cfg && cfg.loans) || []).map((l: object) => ({ name: '', principal: 0, rate: 0, months: 0, before: 0, ...l })) };
  c.apps = (c.apps as string[]).slice();
  if (!c.groups || !Object.keys(c.groups).length) {
    // Older workspaces had one set of people for every app: turn that into a single group.
    c.groups = { 'My investments': { share: c.share ?? GDEF.share, lag: c.lag ?? GDEF.lag, pool: c.pool ?? GDEF.pool, investors: (c.investors || []).length ? c.investors.slice() : [c.me], partners: (c.partners || []).length ? c.partners.map((p: unknown[]) => p.slice()) : [[c.me, 100]] } };
  }
  const names = Object.keys(c.groups);
  for (const g of names) c.groups[g] = { ...GDEF, ...c.groups[g] };
  c.appGroup = { ...(c.appGroup || {}) };
  for (const a of c.apps) if (!c.groups[c.appGroup[a]]) c.appGroup[a] = names[0];
  return c;
};
// The workspace config for a brand new account: just you, with one place to record investments, returns and earning.
// Nothing here is specific to any business; apps, loans and other sources are added from the app.
export const starterCfg = (me?: string) => ({
  me: me || 'Me', apps: [], appGroup: {},
  groups: { 'My investments': { share: GDEF.share, lag: GDEF.lag, pool: GDEF.pool, investors: [me || 'Me'], partners: [[me || 'Me', 100]] } },
});
