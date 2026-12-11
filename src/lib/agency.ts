import { AG } from './state';
import { sum, mo, nextM, monthsBetween, today, pad } from './core';
import { serialDate, sheetRows, type Cell } from './sheet';
import type { AgCfg, AgEmp, AgTx } from './types';

export const AGTYPES = ['Earning', 'Expense', 'Investment', 'Withdrawal', 'Transfer'];
export const AGCATS = ['Client Payment', 'Founder Investment', 'Founder Withdrawal', 'Internal Transfer', 'Operational Cost', 'Contractor Payment', 'Salary', 'Tool/Subscription', 'Branding', 'Marketing / Ads', 'Rent & Utilities', 'Other'];
export const AGTYPE_CAT: Record<string, string> = { Expense: 'Operational Cost', Investment: 'Founder Investment', Earning: 'Client Payment' };

export const normAg = (c?: Partial<AgCfg> | null): AgCfg => ({
  founders: [{ name: 'Founder 1', pct: 50 }, { name: 'Founder 2', pct: 50 }], countPersonal: true, openCash: 0, firstMonth: '', reportDate: '',
  ...c,
});

export function agCalc() {
  const c = AG.cfg, F = c.founders, tx = AG.tx, rep = c.reportDate || today(), repM = mo(rep);
  const isP = (r: AgTx): boolean => !!r.founder && r.founder !== 'N/A';
  const first = c.firstMonth ? mo(c.firstMonth) : tx.length ? mo(tx.reduce((m, r) => (r.d < m ? r.d : m), tx[0]!.d)) : mo(today());
  const lastTx = tx.length ? mo(tx.reduce((m, r) => (r.d > m ? r.d : m), tx[0]!.d)) : first;
  const end = [nextM(first, 11), lastTx].sort().pop() as string;
  const S = (fn: (r: AgTx) => boolean): number => sum(tx.filter(fn), (r) => r.amt);
  const months: Array<{ m: string; rev: number; invNet: number; inflow: number; exp: number; tr: number; net: number; profit: number; salary: number; fn: Array<{ name: string; net: number }>; cash: number }> = [];
  for (let m = first; m <= end; m = nextM(m, 1)) {
    const x = (fn: (r: AgTx) => boolean): number => S((r) => mo(r.d) === m && fn(r));
    const rev = x((r) => r.type === 'Earning'), inv = x((r) => r.type === 'Investment'), wd = x((r) => r.type === 'Withdrawal');
    const pers = c.countPersonal ? x((r) => r.type === 'Expense' && isP(r)) : 0, exp = x((r) => r.type === 'Expense');
    const invNet = inv + pers - wd, inflow = rev + invNet;
    const fn = F.map((fd) => ({ name: fd.name, net: contribution(fd.name, (r) => mo(r.d) === m) }));
    months.push({ m, rev, invNet, inflow, exp, tr: x((r) => r.type === 'Transfer'), net: inflow - exp, profit: rev - exp, salary: x((r) => r.type === 'Expense' && r.cat === 'Salary'), fn, cash: 0 });
  }
  function contribution(name: string, scope: (r: AgTx) => boolean): number {
    const rows = tx.filter(scope), s = (fn: (r: AgTx) => boolean): number => sum(rows.filter(fn), (r) => r.amt);
    return s((r) => r.type === 'Investment' && r.founder === name) + (c.countPersonal ? s((r) => r.type === 'Expense' && r.founder === name) : 0)
      - s((r) => r.type === 'Withdrawal' && r.founder === name) + s((r) => r.type === 'Transfer' && isP(r) && r.founder !== name) - s((r) => r.type === 'Transfer' && r.founder === name);
  }
  const run = months.filter((m) => m.m <= end);
  let cum = +c.openCash || 0;
  months.forEach((m) => { cum += m.net; m.cash = cum; });
  const cash = (+c.openCash || 0) + sum(run, (m) => m.net);
  const totExp = sum(months, (m) => m.exp), totRev = sum(months, (m) => m.rev);
  const elapsed = Math.max(1, monthsBetween(first, repM) + 1), avgExp = totExp / elapsed;
  const founders = F.map((fd) => {
    const s = S;
    const capital = s((r) => r.type === 'Investment' && r.founder === fd.name), pexp = c.countPersonal ? s((r) => r.type === 'Expense' && r.founder === fd.name) : 0;
    const wd = s((r) => r.type === 'Withdrawal' && r.founder === fd.name);
    const trf = s((r) => r.type === 'Transfer' && isP(r) && r.founder !== fd.name) - s((r) => r.type === 'Transfer' && r.founder === fd.name);
    return { name: fd.name, pct: fd.pct, capital, pexp, wd, trf, net: capital + pexp - wd + trf, fair: 0, diff: 0, share: 0 };
  });
  const totNet = sum(founders, (x) => x.net);
  founders.forEach((x) => { x.fair = (x.pct / 100) * totNet; x.diff = x.net - x.fair; x.share = totNet ? x.net / totNet : 0; });
  // Employees
  const salary = S((r) => r.type === 'Expense' && r.cat === 'Salary');
  const emps = AG.emp.map((e) => {
    const paid = S((r) => r.type === 'Expense' && r.cat === 'Salary' && r.emp === e.name);
    const endD = e.ended && e.ended < rep ? e.ended : rep;
    const months2 = e.started && e.started <= rep ? Math.max(0, (Date.parse(endD) - Date.parse(e.started)) / 864e5 / 30.4375) : 0;
    const status = e.ended && e.ended <= rep ? 'Left' : e.started && e.started <= rep ? 'Active' : 'Not joined';
    const earned = e.monthly != null && months2 > 0 ? e.monthly * months2 : null;
    return { e, paid, status, months: months2, avg: months2 > 0 ? paid / months2 : null, earned, owed: earned != null ? earned - paid : null, share: salary ? paid / salary : 0 };
  });
  // Things worth fixing
  const checks: string[] = [];
  const names = new Set(AG.emp.map((e) => e.name));
  tx.forEach((r) => {
    const w = (m: string): void => void checks.push(`${r.d} ${r.descr || r.cat || r.type}: ${m}`);
    if (r.type === 'Expense' && r.cat === 'Salary' && !r.emp) w('a salary needs an employee');
    if (r.emp && !names.has(r.emp)) w(`employee "${r.emp}" is not on the Employees list`);
    if (['Investment', 'Withdrawal', 'Transfer'].includes(r.type) && !isP(r)) w(`${r.type.toLowerCase()} needs a founder`);
    if (isP(r) && !F.some((x) => x.name === r.founder)) w(`founder "${r.founder}" is not in the settings`);
  });
  return { months, cash, totExp, totRev, profit: totRev - totExp, avgExp, runway: avgExp > 0 ? cash / avgExp : null, founders, totNet, salary, emps, checks, rep, active: emps.filter((x) => x.status === 'Active').length };
}

// Reads the agency Excel layout (Transactions, Employees & Expense, Settings).
export function parseAgencyWorkbook(X: typeof import('xlsx'), buf: ArrayBuffer) {
  const wb = X.read(buf, { type: 'array' });
  const rows = (n: string): Cell[][] => (wb.Sheets[n] ? sheetRows(X, wb.Sheets[n]) : []);
  const ser = (v: Cell | undefined): string => (typeof v === 'number' && v > 20000 ? serialDate(v) : '');
  const MN = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const out: { tx: AgTx[]; emp: AgEmp[]; cfg: { founders: Array<{ name: string; pct: number }>; countPersonal: boolean; openCash: number; firstMonth: string }; skipped: number } = { tx: [], emp: [], cfg: { founders: [], countPersonal: true, openCash: 0, firstMonth: '' }, skipped: 0 };
  const st = rows('Settings');
  const row = (label: string): Cell[] | undefined => st.find((r) => r && typeof r[1] === 'string' && r[1].toLowerCase().startsWith(label));
  for (const key of ['founder 1', 'founder 2']) {
    const r = row(key);
    if (r && r[2]) out.cfg.founders.push({ name: String(r[2]).trim(), pct: Math.round((Number(r[3]) || 0) * 10000) / 100 });
  }
  const cp = row('count expenses');
  if (cp) out.cfg.countPersonal = String(cp[2]).toLowerCase() !== 'no';
  const fm = row('first month tracked');
  if (fm) out.cfg.firstMonth = ser(fm[2]);
  const oc = row('opening company cash');
  if (oc && typeof oc[2] === 'number') out.cfg.openCash = oc[2];
  if (out.cfg.founders.length < 2) throw new Error('Could not find the two founders on the Settings sheet.');

  const tr = rows('Transactions'), th = tr.findIndex((r) => r && r[0] === 'Month' && r[1] === 'Year');
  if (th < 0) throw new Error('Could not find the Transactions sheet.');
  for (const r of tr.slice(th + 1)) {
    const mi = MN.indexOf(String(r && r[0]).trim().toLowerCase());
    if (!r || mi < 0 || !r[2] || !(typeof r[6] === 'number' && r[6] > 0)) {
      if (r && (r[2] || r[6])) out.skipped++;
      continue;
    }
    out.tx.push({ d: `${Math.round(Number(r[1]))}-${pad(mi + 1)}-01`, type: String(r[2]).trim(), cat: r[3] ? String(r[3]) : null, descr: r[4] ? String(r[4]) : null, founder: r[5] ? String(r[5]).trim() : 'N/A', amt: Number(r[6]), emp: r[7] ? String(r[7]) : null, note: r[8] ? String(r[8]) : null });
  }
  const es = rows('Employees & Expense');
  for (const r of es.slice(1)) {
    if (!r || !r[1]) break; // the team list ends at the first empty row
    out.emp.push({ name: String(r[1]).trim(), desig: r[0] ? String(r[0]) : null, started: ser(r[2]), ended: ser(r[3]), monthly: typeof r[8] === 'number' ? r[8] : null });
  }
  return out;
}
