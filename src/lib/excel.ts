// Excel import and export, JSON backup and restore, baseline freezing.
import { W, D, render, setUI } from './state';
import { api, run, load, saveCfg, toStore, wsOfApp, groupRole } from './actions';
import { today, GDEF } from './core';
import { LIVING, catFromNote, forecastEngine, loanInfo } from './calc';
import { ensureXLSX, sheetRows, serialDate, isNum, type Cell } from './sheet';
import type { BaseRow, DailyRow, Ecat, LedRow, Osrc } from './types';

/** Data read from a file the user picked: its shape is only known once it has been checked, so settings stay loosely typed. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Bag = Record<string, any>;
export type ImpLed = Omit<LedRow, 'id'> & { id?: number };
export interface ImportData {
  json?: boolean;
  apps: string[];
  daily: DailyRow[];
  led: ImpLed[];
  base: BaseRow[];
  osrc?: Osrc[];
  ecat?: Ecat[];
  cfg: Bag;
  skipped: Array<{ d: string; type: Cell; cat: Cell; amt: Cell; why: string }>;
  warnings: string[];
}
type Mapped = { cat?: string; party?: string; skip?: string };

// Maps one Ledger row of the Excel model to this app's categories.
function mapLedger(rawCat: Cell | undefined, me: string, other: string): Mapped {
  const cat = String(rawCat || '').trim();
  let m: RegExpMatchArray | null;
  if ((m = cat.match(/^Earning: (.+)$/))) return { cat: 'Earning (received)', party: m[1].trim() };
  if (cat === 'A invests (loan-funded)') return { cat: 'Invest (loan-funded): ' + me };
  if (cat === 'A invests (own money)') return { cat: 'Invest: ' + me };
  if (cat === 'Other investor invests') return { cat: 'Invest: ' + other };
  if (cat === 'A: return investment received') return { cat: 'Return: ' + me };
  if (cat === 'Other investor: return investment') return { cat: 'Return: ' + other };
  if (cat === 'A: profit share received') return { cat: 'Profit share: ' + me };
  if (cat === 'Other investor: profit share') return { cat: 'Profit share: ' + other };
  const OLD: Record<string, string> = { Living: 'Living, not itemised', Medical: 'Medical', Agency: 'Business (agency, API, dues)', Tour: 'Travel / tour', DPS: 'Savings (DPS)', Other: 'Other' };
  if ((m = cat.match(/^Expense: (Living|Medical|Agency|Tour|DPS|Other)$/))) return { cat: 'Expense: ' + OLD[m[1]!] };
  if ((m = cat.match(/^Loan repayment: (.+)$/))) return { cat: 'Loan repayment', party: m[1].trim() };
  if (cat === 'New loan' || cat === 'Other income') return { cat };
  return { skip: 'unknown category "' + cat + '"' };
}

// Reads the Finance_Tracker.xlsx layout. X is the SheetJS library, buf an ArrayBuffer.
export function parseWorkbook(X: typeof import('xlsx'), buf: ArrayBuffer, cfg: { me: string }): ImportData {
  const wb = X.read(buf, { type: 'array' });
  const rows = (n: string): Cell[][] => (wb.Sheets[n] ? sheetRows(X, wb.Sheets[n]) : []);
  const me = cfg.me, other = 'Other investor', GROUP = 'BDApps';
  const out: ImportData = { apps: [], daily: [], led: [], base: [], skipped: [], cfg: {}, warnings: [] };

  // Daily: actual revenue and promo spend per app
  const dl = rows('Daily'), hi = dl.findIndex((r) => r && r[0] === 'Date' && r.includes('Actual total'));
  if (hi < 0) throw new Error('Could not find the Daily sheet with its "Actual total" column. Is this the Finance Tracker workbook?');
  const h = dl[hi]!, iF = h.indexOf('Forecast total'), iA = h.indexOf('Actual total'), n = iF - 3;
  out.apps = h.slice(3, iF).map((x) => String(x).trim());
  const actCol = out.apps.map((_, j) => iA - n + j);
  const promo: Array<[number, string, 'web' | 'push']> = [];
  h.forEach((x, j) => {
    const mt = typeof x === 'string' && x.match(/^(.*?)\s*\n\s*(Web|Push)\s*$/i);
    if (mt) promo.push([j, mt[1]!.trim(), mt[2]!.toLowerCase() as 'web' | 'push']);
  });
  for (const r of dl.slice(hi + 1)) {
    if (!r || !isNum(r[0])) continue;
    const d = serialDate(r[0]), by: Record<string, { rev?: number; web?: number; push?: number }> = {};
    out.apps.forEach((a, j) => {
      const v = r[actCol[j]!];
      if (isNum(v)) (by[a] = by[a] || {}).rev = v;
    });
    for (const [j, a, kind] of promo) {
      const v = r[j];
      if (isNum(v) && v > 0) (by[a] = by[a] || {})[kind] = v;
    }
    for (const a of Object.keys(by)) out.daily.push({ d, app: a, rev: by[a]!.rev ?? null, web: by[a]!.web ?? null, push: by[a]!.push ?? null });
  }

  // Baseline: the saved no-new-promotion forecast, used for Predicted vs Actual
  const bs = rows('Baseline'), bi = bs.findIndex((r) => r && r[0] === 'Date');
  if (bi >= 0) {
    const names = bs[bi]!.slice(1).map((x) => (x == null ? '' : String(x).trim()));
    for (const r of bs.slice(bi + 1)) {
      if (!r || !isNum(r[0])) continue;
      const d = serialDate(r[0]);
      names.forEach((a, j) => {
        const v = r[j + 1];
        if (a && a !== 'Total' && out.apps.includes(a) && isNum(v)) out.base.push({ d, app: a, rev: v });
      });
    }
  }

  // Ledger
  const lg = rows('Ledger'), li = lg.findIndex((r) => r && r[0] === 'Date' && r[2] === 'Type');
  if (li < 0) throw new Error('Could not find the Ledger sheet.');
  for (const r of lg.slice(li + 1)) {
    if (!r || !isNum(r[0]) || !isNum(r[4]) || !(r[4] > 0)) continue;
    const m = mapLedger(r[3], me, other);
    if (m.skip) {
      out.skipped.push({ d: serialDate(r[0]), type: r[2]!, cat: r[3]!, amt: r[4], why: m.skip });
      continue;
    }
    // An expense uses the first Segment you picked in Excel as its category; money for the apps keeps its group.
    const mcat = m.cat as string, isExp = mcat.startsWith('Expense: '), seg = isExp && typeof r[6] === 'string' ? r[6].trim() : '';
    out.led.push({ d: serialDate(r[0]), cat: seg ? 'Expense: ' + seg : mcat === 'Expense: ' + LIVING ? 'Expense: ' + (catFromNote(r[5] == null ? null : String(r[5])) || LIVING) : mcat, amt: r[4], note: r[5] == null ? null : String(r[5]), party: m.party || null, grp: /^(Earning \(received\)|Invest|Return|Profit share)/.test(mcat) ? GROUP : null } as ImpLed);
  }

  // Setup: assumptions
  const S = rows('Setup');
  const val = (prefix: string): number | undefined => {
    const r = S.find((x) => x && typeof x[0] === 'string' && x[0].toLowerCase().startsWith(prefix.toLowerCase()) && isNum(x[1]));
    return r ? (r[1] as number) : undefined;
  };
  const set = (o: Bag, k: string, v: unknown): void => { if (v !== undefined) o[k] = v; };
  const c = out.cfg, cost: Bag = {}, g: Bag = { investors: [me, other], partners: [[me, 50], [other, 50]] };
  set(g, 'lag', val('Payout lag'));
  set(c, 'open', val("A's cash in hand"));
  set(g, 'share', val('Your share of each app'));
  set(g, 'pool', val('Investment-return pool share'));
  set(c, 'bd', val("BDApps share of A"));
  set(c, 'kw', val('Web promo'));
  set(c, 'kp', val('Push promo'));
  set(c, 'rebase', val('Re-base each app'));
  set(c, 'fmin', val('Lowest allowed'));
  set(c, 'fmax', val('Highest allowed'));
  set(c, 'promoDelay', val('Days from spend date'));
  set(c, 'promoBudget', val('Promo budget funded'));
  c.promoLead = 0; // the Excel charges promo in the month it is typed on Daily
  set(c, 'c', val('Decay age'));
  set(c, 'b', val('Decay exponent'));
  const pa = val("A's share of the profit");
  if (pa !== undefined) g.partners = [[me, +(pa * 100).toFixed(4)], [other, +((1 - pa) * 100).toFixed(4)]];
  set(cost, 'living', val('Living'));
  set(cost, 'medical', val('Medical'));
  set(cost, 'agency', val('Agency running'));
  set(cost, 'dps', val('DPS deposit'));
  set(cost, 'other', val('Other monthly expense'));
  set(cost, 'tour', val('Tour amount'));
  set(cost, 'tourStart', val('Tour: first'));
  set(cost, 'tourEvery', val('Tour: repeat'));
  c.cost = cost;
  const ps = S.find((x) => x && typeof x[0] === 'string' && x[0].startsWith('Plan start month'));
  if (ps && isNum(ps[1])) {
    c.planStart = serialDate(ps[1]).slice(0, 7);
    c.cashFrom = '';
  }
  const lh = S.findIndex((x) => x && x[0] === 'Loan' && x[1] === 'Principal (BDT)');
  if (lh >= 0) {
    c.loans = [];
    for (const r of S.slice(lh + 1)) {
      if (!r || !r[0] || r[0] === 'Total' || !isNum(r[1])) break;
      c.loans.push({ name: String(r[0]), principal: r[1], rate: +((Number(r[2] || 0) * 100).toFixed(4)), months: Number(r[3]) || 12, first: isNum(r[4]) ? serialDate(r[4]).slice(0, 7) : '', before: 0 });
    }
  }
  c.groups = { [GROUP]: { ...GDEF, ...g } };
  c.apps = out.apps;
  c.appGroup = Object.fromEntries(out.apps.map((x) => [x, GROUP]));
  return out;
}


// ---- import flow ---------------------------------------------------------
// Reads a chosen file into the preview object shown on the Settings tab.
export async function readImportFile(file: File): Promise<ImportData> {
  const buf = await file.arrayBuffer();
  if (/\.json$/i.test(file.name)) {
    const j = JSON.parse(new TextDecoder().decode(buf));
    if (!j || !Array.isArray(j.daily) || !Array.isArray(j.led)) throw new Error('This does not look like a Finance Tracker backup.');
    return { json: true, daily: j.daily, led: j.led, base: j.base || [], osrc: j.osrc || [], ecat: j.ecat || [], cfg: j.cfg || {}, skipped: [], warnings: [], apps: (j.cfg && j.cfg.apps) || [] };
  }
  const X = await ensureXLSX();
  return parseWorkbook(X, buf, W.cfg);
}

export async function runImport(IMP: ImportData, replace: boolean, useCfg: boolean) {
  // If the BDApps group is shared, its revenue and money entries go to the shared group (when you may change it);
  // everything personal (expenses, loans, other income) goes to your own workspace.
  const gname = 'BDApps', gid = W.cfg.groups[gname] && W.cfg.groups[gname].shared;
  interface Part { daily: DailyRow[]; led: ImpLed[]; base: BaseRow[] }
  let own: Part = { daily: IMP.daily, led: IMP.led, base: IMP.base }, grp: Part | null = null;
  if (gid) {
    if (groupRole(gname) !== 'owner') throw new Error('The BDApps group is shared and only its owner can import into it. Ask the owner to import this file.');
    const apps = new Set(W.cfg.apps.filter((a) => W.cfg.appGroup[a] === gname)), inG = (r: ImpLed): boolean => r.grp === gname;
    grp = { daily: IMP.daily.filter((r) => apps.has(r.app)), base: IMP.base.filter((r) => apps.has(r.app)), led: IMP.led.filter(inG).map((r) => ({ ...r, cat: toStore(r.cat, gname) })) };
    own = { daily: IMP.daily.filter((r) => !apps.has(r.app)), base: IMP.base.filter((r) => !apps.has(r.app)), led: IMP.led.filter((r) => !inG(r)) };
  }
  // A backup (JSON) restores exactly what it holds (replace). An Excel file is synced: its rows replace the Excel rows already
  // here, and entries that only exist in the app stay.
  const stats: Array<{ added: number; matched: number; removed: number; kept: number }> = [];
  const send = async (ws: number, part: Part, rep: boolean, extra: Bag | null): Promise<void> => {
    if (!IMP.json) {
      const r = await api('POST', `/ws/${ws}/import`, { sync: true, led: part.led });
      stats.push(r.sync);
    }
    const CH = 1500, steps = Math.max(1, Math.ceil(Math.max(part.daily.length, part.base.length, IMP.json ? part.led.length : 0) / CH));
    for (let i = 0; i < steps; i++) {
      const sl = <T,>(arr: T[]): T[] => arr.slice(i * CH, (i + 1) * CH);
      await api('POST', `/ws/${ws}/import`, { replace: IMP.json && rep && i === 0, daily: sl(part.daily), base: sl(part.base), led: IMP.json ? sl(part.led) : [], ...(extra && i === 0 ? extra : {}) });
    }
  };
  await send(W.id, own, replace, IMP.json ? { osrc: IMP.osrc || [], ecat: IMP.ecat || [] } : null);
  if (grp && gid) await send(gid, grp, replace, null);
  if (useCfg && Object.keys(IMP.cfg).length) {
    const patch = { ...IMP.cfg };
    if (IMP.json) {
      delete patch.agencyId; // the Agency book link belongs to this account
      delete patch.agFounder;
    } else {
      // Excel: the BDApps group and its apps are added to what you already have.
      if (gid) {
        delete patch.groups; // the shared group keeps its own settings
        delete patch.apps;
        delete patch.appGroup;
      } else {
        patch.groups = { ...W.cfg.groups, ...patch.groups };
        patch.apps = [...new Set([...W.cfg.apps, ...patch.apps])];
        patch.appGroup = { ...W.cfg.appGroup, ...patch.appGroup };
      }
    }
    if (patch.cost) patch.cost = { ...W.cfg.cost, ...patch.cost };
    await saveCfg(patch);
  }
  await load();
  setUI({ tab: 'dash' });
  return stats.reduce((t, x) => ({ added: t.added + x.added, matched: t.matched + x.matched, removed: t.removed + x.removed, kept: t.kept + x.kept }), { added: 0, matched: 0, removed: 0, kept: 0 });
}

// ---- export and backup -----------------------------------------------------
export const download = (name: string, blob: Blob): void => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
export const saveWorkbook = (X: typeof import('xlsx'), wb: import('xlsx').WorkBook, name: string): void => download(name, new Blob([X.write(wb, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
export const exportJson = () => download(`finance-backup-${today()}.json`, new Blob([JSON.stringify({ name: W.name, cfg: W.raw, daily: D.daily.filter((r) => !r.shared), led: D.led.filter((r) => !r.shared), base: D.base.filter((r) => !r.shared), osrc: D.osrc, ecat: D.ecat })], { type: 'application/json' }));
export const exportXlsx = run(async () => {
  const X = await ensureXLSX(), wb = X.utils.book_new(), sheet = (n: string, rows: object[]) => X.utils.book_append_sheet(wb, X.utils.json_to_sheet(rows), n);
  sheet('Daily', D.daily.slice().sort((a, b) => (a.d < b.d ? -1 : 1)).map((r) => ({ Date: r.d, App: r.app, Revenue: r.rev, 'Web promo': r.web, 'Push promo': r.push })));
  sheet('Ledger', D.led.slice().reverse().map((r) => ({ Date: r.d, Category: r.cat, Amount: r.amt, Note: r.note, Party: r.party })));
  sheet('Loans', loanInfo().map((x) => ({ Loan: x.L.name, Principal: x.L.principal, 'Annual interest %': x.L.rate, Months: x.L.months, 'First instalment': x.first, 'Total to repay': x.total, Paid: x.paid, 'Still owed': x.owed })));
  sheet('Other earning sources', (D.osrc || []).map((s) => ({ Source: s.name, 'Expected a month': s.monthly, From: s.from_m, To: s.to_m })));
  sheet('Expense categories', (D.ecat || []).map((e) => ({ Category: e.name, 'Budget a month': e.monthly, 'Every N months': e.every_n, 'First month': e.start_m })));
  sheet('Baseline', D.base.slice().sort((a, b) => (a.d < b.d ? -1 : 1)).map((r) => ({ Date: r.d, App: r.app, Revenue: r.rev })));
  saveWorkbook(X, wb, `finance-tracker-${today()}.xlsx`);
});

// Saves today's forecast (per app, per day) as the baseline that later Actual numbers are compared with.
export const freezeBase = run(async () => {
  const E = forecastEngine(true), fa = E.fa, rows: BaseRow[] = [];
  for (const a of Object.keys(fa)) for (const [d, v] of Object.entries(fa[a]!)) if (d > E.lastBy[a]!) rows.push({ d, app: a, rev: Math.round(v * 100) / 100 });
  if (!rows.length) throw new Error('Enter some real daily revenue first, so there is a forecast to save.');
  if (!confirm(`Save the current forecast without promo boosts (${rows.length} app-days after each app's last real day) as the baseline? Existing baseline values for those days are replaced.`)) return;
  const by: Record<number, BaseRow[]> = {};
  rows.forEach((r) => (by[wsOfApp(r.app)] = by[wsOfApp(r.app)] || []).push(r));
  for (const [ws, list] of Object.entries(by)) {
    if (+ws !== W.id && !Object.keys(W.cfg.groups).some((g) => W.cfg.groups[g]!.shared === +ws && W.cfg.groups[g]!.owner)) throw new Error('Only the owner of a shared group can save its baseline.');
    for (let i = 0; i < list.length; i += 1500) await api('POST', `/ws/${ws}/import`, { base: list.slice(i, i + 1500) });
  }
  await load();
  render();
});

// What a re-import of this Excel would do, shown before anything is saved. Same matching as the server:
// same date, category and amount, one for one. Entries that exist only in the app are always kept.
export function previewSync(IMP: ImportData) {
  const key = (r: { d: string; cat: string; amt: number }): string => r.d + '|' + r.cat + '|' + Math.round(+r.amt * 100), pool = new Map<string, LedRow[]>();
  D.led.forEach((r) => pool.set(key(r), [...(pool.get(key(r)) || []), r]));
  let matched = 0, fresh = 0;
  const used = new Set<number>();
  for (const r of IMP.led) {
    const hit = (pool.get(key(r)) || []).shift();
    if (hit) { matched++; used.add(hit.id); } else fresh++;
  }
  const rest = D.led.filter((r) => !used.has(r.id));
  const removed = rest.filter((r) => r.src === 'xlsx' && !r.shared), kept = rest.filter((r) => !(r.src === 'xlsx' && !r.shared));
  return { matched, fresh, removed: removed.length, kept: kept.length, keptRows: kept.slice().sort((a, b) => (a.d < b.d ? 1 : -1)).slice(0, 12) };
}
