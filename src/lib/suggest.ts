// Expense suggestions (Pro): what you really spend against what you budget, where it is growing,
// and what trimming would do for the cash plan. Pure arithmetic on your own entries.
import { W, D } from './state';
import { f, sum, mo, today, nextM } from './core';
import { ecats, planCalc, LIVING } from './calc';
import { expRows, catName } from './ledger';
import type { Ecat } from './types';

const round100 = (v: number): number => Math.max(0, Math.round(v / 100) * 100);
const DISCRETIONARY = /restaurant|snack|shopping|gift|entertain|subscription/i;

export interface Suggestion { kind: string; cat?: Ecat; impact: number; title: string; detail: string; apply?: number }
export function expenseSuggestions(): { list: Suggestion[]; note: string } {
  const cm = mo(today()), last = [1, 2, 3].map((i) => nextM(cm, -i)), rows = expRows();
  const withData = last.filter((m) => rows.some((r) => mo(r.d) === m)), n = withData.length;
  if (!n) return { list: [], note: 'Record at least one full month of expenses and suggestions will appear here.' };
  const spent = (name: string, m: string): number => sum(rows.filter((r) => catName(r) === name && mo(r.d) === m), (r) => r.amt);
  const avg = (name: string): number => sum(withData, (m) => spent(name, m)) / n;
  const list: Suggestion[] = [];
  const cats = ecats();
  for (const c of cats) {
    const a = avg(c.name), b = +c.monthly || 0, every = Math.max(1, +c.every_n || 1);
    if (every > 1) continue; // yearly or quarterly items are not judged by a monthly average
    if (b > 0 && a > b * 1.15) list.push({ kind: 'up', cat: c, impact: a - b, title: `${c.name}: budget is too low`, detail: `You spend about ${f(a)} a month but budget ${f(b)}. A realistic budget is ${f(round100(a))}, so the plan stops understating your costs.`, apply: round100(a) });
    else if (b === 0 && a > 0) list.push({ kind: 'set', cat: c, impact: a, title: `${c.name}: no budget yet`, detail: `You spend about ${f(a)} a month here. Setting a budget lets the plan count it in the months ahead.`, apply: round100(a) });
    else if (b > 0 && a < b * 0.6) list.push({ kind: 'down', cat: c, impact: b - a, title: `${c.name}: budget is higher than you spend`, detail: `You budget ${f(b)} but spend about ${f(a)}. Lowering it to ${f(round100(a * 1.1))} frees ${f(b - round100(a * 1.1))} a month in the plan.`, apply: round100(a * 1.1) });
  }
  // growth: last month against the two before it
  if (n >= 3) {
    const tot = (m: string): number => sum(rows.filter((r) => mo(r.d) === m), (r) => r.amt), prev = (tot(last[1]) + tot(last[2])) / 2;
    if (prev > 0 && tot(last[0]) > prev * 1.2) {
      const grow = cats.map((c) => ({ c, d: spent(c.name, last[0]) - (spent(c.name, last[1]) + spent(c.name, last[2])) / 2 })).sort((x, y) => y.d - x.d)[0];
      list.push({ kind: 'trend', impact: tot(last[0]) - prev, title: 'Spending is rising', detail: `Last month you spent ${f(tot(last[0]))}, ${Math.round((tot(last[0]) / prev - 1) * 100)}% more than the two months before.${grow && grow.d > 0 ? ` Most of the increase is in ${grow.c.name} (+${f(grow.d)}).` : ''}` });
    }
  }
  // easy savings: the two biggest discretionary categories
  cats.filter((c) => DISCRETIONARY.test(c.name) || c.name === 'Other').map((c) => ({ c, a: avg(c.name) })).filter((x) => x.a > 0).sort((x, y) => y.a - x.a).slice(0, 2)
    .forEach((x) => list.push({ kind: 'cut', cat: x.c, impact: x.a * 0.1, title: `Trim ${x.c.name} by 10%`, detail: `About ${f(x.a)} a month goes here. Ten percent less saves ${f(x.a * 0.1)} a month, ${f(x.a * 1.2)} over a year.`, apply: round100(x.a * 0.9) }));
  // not itemised
  const living = avg(LIVING), all = sum(cats, (c) => avg(c.name));
  if (living > 0 && all > 0 && living / all > 0.35) list.push({ kind: 'itemise', impact: living * 0.05, title: 'Itemise your living costs', detail: `${Math.round((living / all) * 100)}% of your spending is in “${LIVING}”. Picking a category for each entry shows where the money really goes.` });
  // cash plan
  const p = planCalc();
  if (!p.ok) {
    const months = p.months.length, need = Math.ceil(-p.low / Math.max(1, months));
    list.push({ kind: 'cash', impact: need * 12, title: 'The plan runs short of cash', detail: `Cash goes negative from ${p.firstNeg}. Spending ${f(need)} less every month through ${p.months[months - 1].m} would cover the gap of ${f(-p.low)} (or add income of the same size).` });
  }
  list.sort((a, b) => b.impact - a.impact);
  return { list, note: `Based on your last ${n} month${n > 1 ? 's' : ''} of entries.` };
}
void D; void W;
