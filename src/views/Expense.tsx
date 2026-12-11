import { useState } from 'react';
import { bind } from '../lib/form';
import { D, W, ui, setUI, type Ui } from '../lib/state';
import type { Ecat, LedRow } from '../lib/types';
import { api, run, load, delL, toast } from '../lib/actions';
import { f, bdt, sum, mo, today, nextM, mlabel, pct } from '../lib/core';
import { PAL } from '../lib/theme';
import { ecats, inLiving, groupLiving, catColors, ecatPred, monthView, EXP } from '../lib/calc';
import { expRows, catName, livingStray, outRows, outLabel } from '../lib/ledger';
import { editRow } from '../lib/nav';
import ChartBox from '../components/ChartBox';
import { Tile, Paged, LR, CashMath } from '../components/ui';
import { isPro } from '../lib/plan';
import { expenseSuggestions } from '../lib/suggest';
import { MoneyOutForm, PassCard } from '../components/Forms';

// Expense: money out. Each entry has one category; the categories (with a monthly budget) are managed here.

// ---- categories and budgets ------------------------------------------------------------
function CatRow({ x }: { x: Ecat }) {
  const [s, setS] = useState({ n: x.name, m: x.monthly || 0, e: x.every_n || 1 });
  const u = bind(setS);
  const save = run(async () => {
    const name = s.n.trim();
    if (!name) throw new Error('Give the category a name.');
    await api('POST', `/ws/${W.id}/ecat`, { id: x.id, name, monthly: +s.m || 0, every_n: Math.max(1, +s.e || 1), start_m: x.start_m });
    await load();
    toast('Saved');
  });
  const del = run(async () => {
    const n = expRows().filter((r) => catName(r) === x.name).length;
    if (!confirm(`Delete “${x.name}”?` + (n ? ` Its ${n} entries move to Other.` : ''))) return;
    await api('DELETE', `/ws/${W.id}/ecat/${x.id}`);
    await load();
    toast('Deleted');
  });
  return (
    <div className="bgt">
      <input value={s.n} onChange={u('n')} />
      <input type="number" step="any" value={s.m} onChange={u('m')} />
      <input type="number" min="1" value={s.e} onChange={u('e')} />
      <span style={{ whiteSpace: 'nowrap' }}><button className="g" onClick={save}>Save</button> <button className="d" onClick={del}>×</button></span>
    </div>
  );
}

function Categories({ cats }: { cats: Ecat[] }) {
  const [s, setS] = useState({ n: '', m: '', e: 1 });
  const u = bind(setS);
  const add = run(async () => {
    const name = s.n.trim();
    if (!name) throw new Error('Give the new category a name.');
    await api('POST', `/ws/${W.id}/ecat`, { name, monthly: +s.m || 0, every_n: Math.max(1, +s.e || 1) });
    await load();
    setS({ n: '', m: '', e: 1 });
    toast('Category added');
  });
  return (
    <div className="c w"><b>Categories and monthly budgets</b>
      <p><small>The budget is what the plan uses for a month that has no entries in that category. “Every” repeats it every N months (a tour every 3 months). Renaming a category renames its entries; deleting one moves them to Other.</small></p>
      <div className="bgt" style={{ color: 'var(--mute)', fontSize: 12.5 }}><span>Category</span><span>Budget a month</span><span>Every (months)</span><span></span></div>
      {cats.map((x) => <CatRow key={x.id + ':' + x.name} x={x} />)}
      <div className="bgt">
        <input placeholder="New category" value={s.n} onChange={u('n')} />
        <input type="number" step="any" placeholder="Budget" value={s.m} onChange={u('m')} />
        <input type="number" min="1" value={s.e} onChange={u('e')} />
        <button onClick={add}>Add</button>
      </div>
      <small>Total of all budgets: {f(sum(cats, (x) => x.monthly))} (counting each as if due every month).</small>
    </div>
  );
}

// Entries sitting in "Living, not itemised" whose note points to a category of its own (fish -> Groceries, bill -> Rent & utilities).
const sortLiving = run(async () => {
  const L = livingStray();
  if (!L.length) return;
  if (!confirm(`Move ${L.length} entries out of "Living, not itemised" into the category their note points to? Amounts, dates and notes stay the same.`)) return;
  for (const { r, to } of L) await api('PUT', `/ws/${W.id}/led/${r.id}`, { d: r.d, cat: EXP + to, amt: r.amt, note: r.note });
  await load();
  toast(L.length + ' moved');
});

// Pro: where your budgets and your real spending disagree, and what to do about it.
const applyBudget = (cat: Ecat, monthly: number) => run(async () => {
  await api('POST', `/ws/${W.id}/ecat`, { id: cat.id, name: cat.name, monthly, every_n: cat.every_n || 1, start_m: cat.start_m });
  await load();
  toast('Budget updated');
})();

function Suggestions() {
  if (!isPro()) {
    return (
      <div className="c"><b>Expense suggestions</b> <span className="tag">Pro</span>
        <p><small>Pro compares what you budget with what you really spend, spots categories that are growing, shows the easiest savings and what it would take to keep the cash plan above zero. Pro subscriptions open soon.</small></p>
      </div>
    );
  }
  const { list, note } = expenseSuggestions();
  return (
    <div className="c w"><b>Expense suggestions</b> <span className="tag">Pro</span>
      <p><small>{note}</small></p>
      {list.length ? list.map((x, i) => (
        <div className="lr" key={i}>
          <div className="lt"><b>{x.title}</b><small>{x.detail}</small></div><span></span>
          <div style={{ whiteSpace: 'nowrap' }}>{x.apply != null && x.cat ? <button className="g" onClick={() => applyBudget(x.cat!, x.apply!)}>{x.kind === 'cut' ? 'Set budget ' : 'Apply '}{f(x.apply)}</button> : null}</div>
        </div>
      )) : <p>Nothing to suggest. Your budgets match your spending.</p>}
    </div>
  );
}

export default function Expense() {
  const xf = ui.xf, cm = mo(today()), ps = W.cfg.planStart || cm, sel = xf.m && xf.m !== 'all' ? xf.m : cm, cats = ecats();
  const mv = monthView(sel), spent = sum(expRows(sel), (r) => r.amt), budget = mv.predExp - mv.promo, outTotal = sum(outRows(sel), (r) => r.amt);
  const months = [...new Set([cm, ...outRows().map((r) => mo(r.d))])].sort().reverse();
  const q = xf.q.trim().toLowerCase();
  const inCat = (r: LedRow): boolean => !xf.c || (xf.c === 'Living' ? r.cat.startsWith(EXP) && inLiving(catName(r)) : outLabel(r) === xf.c);
  const shown = outRows(xf.m === 'all' ? '' : sel).filter((r) => inCat(r) && (!q || (r.note || '').toLowerCase().includes(q)));
  const e = ui.editX && D.led.find((r) => r.id === ui.editX);
  const nStray = livingStray().length;
  const setX = (patch: Partial<Ui['xf']>): void => setUI({ xf: { ...xf, ...patch } });

  // charts
  const by: Record<string, number> = {};
  outRows(sel).forEach((r) => (by[outLabel(r)] = (by[outLabel(r)] || 0) + r.amt));
  const ent = groupLiving(Object.entries(by).sort((a, b) => b[1] - a[1]));
  const ms = [...Array(6)].map((_, i) => nextM(sel, i - 5));

  return (
    <>
      <CashMath />
      <div className="stats">
        <Tile l={'Money out in ' + mlabel(sel)} v={outTotal} s="spending, loan payments, my investments" />
        <Tile l="Spending" v={spent} s="recorded in categories" />
        <Tile l={'Budget for ' + mlabel(sel)} v={budget} s={cats.length ? 'sum of category budgets due' : 'set budgets below'} ratio={budget > 0 ? spent / budget : null} />
        <Tile l={budget - spent >= 0 ? 'Left in budget' : 'Over budget'} v={budget - spent} s={budget ? pct(spent / budget) + ' used' : ''} />
        <Tile l="Loan payments" v={mv.actLoans} s={'planned ' + bdt(mv.predLoans)} />
        <Tile l="My money invested" v={mv.actOwn} s="paid from my cash" />
      </div>
      {nStray ? <div className="note">{nStray} entr{nStray > 1 ? 'ies are' : 'y is'} in “Living, not itemised” but {nStray > 1 ? 'have' : 'has'} a category of its own by the note (like Groceries or Rent & utilities). <button onClick={sortLiving}>Move {nStray > 1 ? 'them' : 'it'}</button></div> : null}
      <div className="side2">
        <div>
          <div className="c"><b>{e ? 'Edit money out' : 'Add money out'}</b><MoneyOutForm key={'x' + (ui.editX || '') + ui.fk} p="x" e={e || null} /></div>
          <PassCard />
        </div>
        <div>
          <div className="cols">
            <div className="c">
              <div className="hd"><b>Where the money went</b>
                <select value={sel} onChange={(x) => setX({ m: x.target.value, c: '' })}>{months.map((m) => <option key={m} value={m}>{mlabel(m)}</option>)}</select>
              </div>
              <ChartBox type="doughnut" options={{ cutout: '62%' }} pick={(p) => setX({ c: xf.c === p.label ? '' : p.label })}
                data={{ labels: ent.map((x) => x[0]), datasets: [{ data: ent.map((x) => x[1]), backgroundColor: catColors(ent.map((x) => x[0])), borderWidth: 0 }] }} />
              <small>Tap a slice to filter the list.</small>
            </div>
            <div className="c"><b>Spending: budget and actual</b>
              <ChartBox type="bar" pick={(p) => setX({ m: p.label, c: '' })} data={{ labels: ms, datasets: [
                { label: 'Predicted', data: ms.map((m) => sum(ecats(), (c) => ecatPred(c, m, ps))), backgroundColor: PAL[2], borderRadius: 4 },
                { label: 'Actual', data: ms.map((m) => sum(expRows(m), (r) => r.amt)), backgroundColor: PAL[4], borderRadius: 4 }] }} />
              <small>Tap a bar to open that month.</small>
            </div>
          </div>
          <div className="c w">
            <div className="hd"><b>All money out</b>
              <span>
                <select value={xf.m === 'all' ? 'all' : sel} onChange={(x) => setX({ m: x.target.value })}>
                  <option value="all">All months</option>
                  {months.map((m) => <option key={m} value={m}>{mlabel(m)}</option>)}
                </select>
                <select value={xf.c} onChange={(x) => setX({ c: x.target.value })}>
                  <option value="">All categories</option>
                  <option value="Living">Living (all lines)</option>
                  {cats.map((x) => <option key={x.id}>{x.name}</option>)}
                  <option>Loan payment</option>
                  <option>Invested (my money)</option>
                </select>
                <SearchBox value={xf.q} onCommit={(v) => setX({ q: v })} />
              </span>
            </div>
            <small>{shown.length} entries, total {f(sum(shown, (r) => r.amt))}</small>
            <Paged id="exp" rows={shown} empty={<p>Nothing for this filter.</p>}>
              {(r) => (
                <LR key={r.id} pill={outLabel(r)} title={<>{r.cat.startsWith('Loan') ? r.party || '' : r.cat.startsWith('Invest') ? r.grp || '' : ''}{r.note ? (r.cat.startsWith(EXP) ? '' : ' · ') + r.note : ''}</>} small={r.d + (D.agl.some((x) => x.src == r.id) ? ' · in the Agency book' : '')} amt={r.amt}>
                  <button className="g" onClick={() => editRow('editX', r.id)}>Edit</button> <button className="d" onClick={() => delL(r.id)}>Delete</button>
                </LR>
              )}
            </Paged>
          </div>
          <Suggestions />
          <Categories cats={cats} />
        </div>
      </div>
    </>
  );
}

// Search applies when you leave the box or press Enter, like the old page did on change.
function SearchBox({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [v, setV] = useState(value);
  return <input placeholder="Search" value={v} style={{ width: 130 }} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onCommit(v)} onKeyDown={(e) => e.key === 'Enter' && onCommit(v)} />;
}
