import { Fragment, type ReactNode } from 'react';
import type { LedRow } from '../lib/types';
import { D, W, ui } from '../lib/state';
import { f, bdt, sum, mo, today, add, nextM, mlabel, fmtK, monthTitle } from '../lib/core';
import { PAL } from '../lib/theme';
import { calc, monthView, planCalc, loanInfo, inLiving, LIVING, groupLiving, catColors, cashFromDate } from '../lib/calc';
import { otherBySource, otherRows } from '../lib/ledger';
import { go, goBd, goExp } from '../lib/nav';
import ChartBox, { type Picked } from '../components/ChartBox';
import { Tile, PA, SH, RingCell } from '../components/ui';
import { EarnForm } from '../components/Forms';
import { BdSummary } from './BDApps';
import { OtherChart } from './Earning';

// Main dashboard, in this order: this month (predicted and actual earning and expense), the plan, BDApps,
// other earning, then cash, spending and loans. BDApps and the Agency are parts of the picture, not the whole of it.
// First screen of a new account: three steps, each one opens the place where it is done.
function Welcome() {
  const steps: Array<[string, string, () => void, string]> = [
    ['Record an investment', 'Money you put into something, and what it pays back or earns for you.', () => goBd('money'), 'Add investment'],
    ['Add your money in', 'A job, freelance, a shop: the amount you expect each month. This is what the plan predicts from.', () => go('other'), 'Add a source'],
    ['Check your budgets', 'Rent, food, transport and more already have starter categories. Set what you plan to spend.', () => go('exp'), 'Open money out'],
  ];
  return (
    <>
      <div className="hero"><h2>Welcome. Let’s set up your plan.</h2><small>Record a little, and the plan predicts your cash for the next 4 months. Nothing here is shared unless you share it.</small></div>
      <div className="cols">
        {steps.map(([t, d, fn, b], i) => <div className="c" key={t}><b>{i + 1}. {t}</b><p><small>{d}</small></p><button onClick={fn}>{b}</button></div>)}
      </div>
      <div className="c"><b>Already tracking in a spreadsheet, or got an invite?</b>
        <p><small>Bring in a Finance Tracker Excel file or a backup, or join a group or Agency book a partner shared with you.</small></p>
        <button className="g" onClick={() => go('set')}>Import or join</button> <button className="g" onClick={() => goBd('apps')}>I run apps (BDApps and others)</button>
      </div>
    </>
  );
}

export default function Dashboard() {
  if (!D.daily.length && !D.led.length) return <Welcome />;
  const cm = mo(today());
  return (
    <>
      <ThisMonth cm={cm} />
      <Twelve />
      <SH title="Investments and apps" sub="Your investments, what comes back, and the apps and partners behind them."><button className="g" onClick={() => goBd('over')}>Open Investments</button></SH>
      <BdSummary />
      <OtherSection cm={cm} />
      <CashSection />
    </>
  );
}

type Line = [string, number, number];
function ThisMonth({ cm }: { cm: string }) {
  const v = monthView(cm), k = calc(), col = [PAL[2], PAL[9]];
  const left = Math.max(0, v.predExp - v.actExp) + Math.max(0, v.predLoans - v.actLoans); // still to pay this month
  const cash = k.cash >= left ? `Covers the ${bdt(left)} still to pay this month` : `Short by ${bdt(left - k.cash)} for what is still to pay`;
  const lead = v.promoLead, paidIn = mlabel(nextM(cm, -lead));

  // Click a bar to open the screen behind it.
  const open: Record<string, () => void> = { 'Investment return': () => goBd('invest'), 'BDApps earning': () => goBd('over'), 'Other earning': () => go('other'), Expense: () => go('exp'), Loans: () => go('loans'), 'Left over': () => go('plan') };
  // The biggest lines (categories, promo, loans), biggest first. Living comes as one total with its own lines right under it (marked with an arrow).
  const kids = v.lines.filter((l) => inLiving(l.label) && (l.pred || l.act)).sort((a, b) => Math.max(b.pred, b.act) - Math.max(a.pred, a.act)).map((l): Line => ['↳ ' + (l.label === LIVING ? 'Not itemised' : l.label), l.pred, l.act]);
  const base: Line[] = [...v.lines.filter((l) => !inLiving(l.label)).map((l): Line => [l.label, l.pred, l.act]), ['Living, total', v.living.pred, v.living.act], ['Promo', v.promo, v.promo], ['Loan instalments', v.predLoans, v.actLoans]];
  const top: Line[] = base
    .filter((x) => x[1] || x[2]).sort((a, b) => Math.max(b[1], b[2]) - Math.max(a[1], a[2])).slice(0, 6);
  const L = top.flatMap((x) => (x[0] === 'Living, total' ? [x, ...kids] : [x]));
  const pickLine = (p: Picked) => {
    if (p.label === 'Loan instalments') return go('loans');
    if (p.label === 'Promo') return goBd('promo');
    goExp(p.label === 'Living, total' ? 'Living' : p.label.startsWith('↳ ') ? (p.label.slice(2) === 'Not itemised' ? LIVING : p.label.slice(2)) : p.label);
  };

  return (
    <>
      <SH title={monthTitle(cm)} sub="Predicted comes from the forecast and your budgets. Actual is what you have recorded so far." />
      <div className="stats">
        <Tile l="Cash in hand" v={k.cash} s={'Opening ' + bdt(+W.cfg.open || 0) + ' + in ' + bdt(k.cin) + ' − out ' + bdt(k.cout) + (cashFromDate() ? ' since ' + cashFromDate() : '') + '. ' + cash} />
        <PA l="My investment return" p={v.predRet} a={v.actRet} extra={'my part still to recover ' + bdt(k.myOut)} />
        <PA l="Earning from BDApps" p={v.predApps} a={v.actApps} />
        <PA l="Earning from other sources" p={v.predOther} a={v.actOther} />
        <PA l="Expense" p={v.predExp} a={v.actExp} out />
        <PA l="Loan instalments" p={v.predLoans} a={v.actLoans} out />
      </div>
      <small style={{ display: 'block', margin: '8px 2px 12px' }}>Investment return is your own money coming back, so it is money in but not earning. Earning is your profit from the apps plus other sources.</small>
      {v.promoRun || v.promo ? (
        <div className="note" style={{ marginBottom: 12 }}>
          <b>Promotion.</b>{' '}
          {v.promoRun ? `${bdt(v.promoRun)} is running this month` + (lead ? `. It was paid in ${paidIn}, so it is in ${mlabel(nextM(cm, -lead), 1)}’s expense, not this month’s.` : ' and is paid this month.') : 'Nothing is running this month.'}
          {v.promo && lead ? ` Paid this month for ${mlabel(nextM(cm, lead))}: ${bdt(v.promo)} (included in the expense below).` : ''}
        </div>
      ) : null}
      <div className="cols">
        <div className="c"><b>Predicted vs actual</b>
          <ChartBox type="bar" pick={(p) => open[p.label]()} data={{ labels: Object.keys(open), datasets: [
            { label: 'Predicted', data: [v.predRet, v.predApps, v.predOther, v.predExp, v.predLoans, v.predLeft], backgroundColor: col[0], borderRadius: 4 },
            { label: 'Actual', data: [v.actRet, v.actApps, v.actOther, v.actExp, v.actLoans, v.actLeft], backgroundColor: col[1], borderRadius: 4 }] }} />
        </div>
        <div className="c"><b>Expense by line</b>
          <ChartBox tall type="bar" pick={pickLine} options={{ indexAxis: 'y', scales: { y: { ticks: { autoSkip: false } } } }} data={{ labels: L.map((x) => x[0]), datasets: [
            { label: 'Predicted', data: L.map((x) => x[1]), backgroundColor: col[0], borderRadius: 4 },
            { label: 'Actual', data: L.map((x) => x[2]), backgroundColor: col[1], borderRadius: 4 }] }} />
        </div>
      </div>
    </>
  );
}

// Last month, this month and next month: predicted and actual side by side.
function Twelve() {
  const pl = planCalc(), li = loanInfo(), k = calc(), cm = mo(today()), ms = [nextM(cm, -1), cm, nextM(cm, 1)];
  const low = Math.min(...pl.months.map((x) => x.run)), lastM = mlabel(pl.months[pl.months.length - 1].m);
  const head = pl.ok ? `Cash covers every month through ${lastM}.` : `Cash runs short from ${mlabel(pl.firstNeg ?? '')}.`;
  const sub = pl.ok ? `Lowest balance in the plan: ${bdt(pl.low)}.` : `Extra money needed by ${lastM}: ${bdt(-pl.low)}.`;
  const mvs = ms.map((m) => monthView(m)), run = ms.map((m) => pl.months.find((x) => x.m === m)?.run ?? 0);
  // One row: predicted and actual for each of the three months. Next month has no actual yet.
  const row = (label: ReactNode, fn: (v: ReturnType<typeof monthView>) => [number, number], cls = '') => (
    <tr className={cls}>
      <td>{label}</td>
      {mvs.map((v, i) => {
        const [p, a] = fn(v), cur = ms[i] === cm ? ' cur' : '';
        return (
          <Fragment key={i}>
            <td className={(p < 0 ? 'neg' : '') + cur}>{f(p)}</td>
            <td className={(a < 0 ? 'neg' : '') + cur}>{ms[i] > cm && !a ? '—' : f(a)}</td>
          </Fragment>
        );
      })}
    </tr>
  );
  return (
    <>
      <SH title="The plan" sub="Last month, this month and next month. The whole plan is on the Plan tab." />
      <div className={'hero ' + (pl.ok ? '' : 'bad')}>
        <div className="hd">
          <div><h2>{head}</h2><small>{sub}</small></div>
          <button className="g" onClick={() => go('plan')}>Open the plan</button>
        </div>
        <div className="rw">
          {pl.months.map((x) => (
            <div key={x.m} onClick={() => go('plan')} title="Open the plan" style={{ cursor: 'pointer' }} className={'rc ' + (x.run < 0 ? 'neg ' : '') + (x.run === low ? 'low' : '')}>
              <small>{mlabel(x.m, 1)}</small><b>{fmtK(x.run)}</b>
            </div>
          ))}
        </div>
      </div>
      <div className="stats">
        <Tile l="Lowest balance in plan" v={pl.low} s={mlabel(pl.months.find((x) => x.run === low)?.m ?? '')} />
        <Tile l="Loans still owed" v={sum(li, (x) => x.owed)} s="all loans" />
        <Tile l="Loan instalments next month" v={sum(li, (x) => x.sch[nextM(cm, 1)] || 0)} s={mlabel(nextM(cm, 1))} />
        <Tile l="My investment to recover" v={k.myOut} s={'other investors: ' + bdt(k.otherOut)} />
      </div>
      <div className="c w">
        <table className="plan pa n"><tbody>
          <tr><th rowSpan={2}></th>{ms.map((m) => <th key={m} colSpan={2} className={m === cm ? 'cur' : ''}>{mlabel(m)}{m === cm ? ' · now' : ''}</th>)}</tr>
          <tr>{ms.map((m) => <Fragment key={m}><th className={'sub' + (m === cm ? ' cur' : '')}>Predicted</th><th className={'sub' + (m === cm ? ' cur' : '')}>Actual</th></Fragment>)}</tr>
          {row(<>Investment return <small>(money in)</small></>, (v) => [v.predRet, v.actRet])}
          {row('Earning from BDApps', (v) => [v.predApps, v.actApps])}
          {row('Earning from other sources', (v) => [v.predOther, v.actOther])}
          {row('Expense', (v) => [v.predExp, v.actExp])}
          {row('Loan instalments', (v) => [v.predLoans, v.actLoans])}
          {row('Left over (+) / short (−)', (v) => [v.predLeft, v.actLeft], 'tot')}
          <tr className="tot"><td>Cash balance in the plan</td>{ms.map((m, i) => <td key={m} colSpan={2} className={(run[i] < 0 ? 'neg' : '') + (m === cm ? ' cur' : '')} style={{ textAlign: 'center' }}>{run[i] == null ? '' : f(run[i])}</td>)}</tr>
        </tbody></table>
      </div>
    </>
  );
}

function OtherSection({ cm }: { cm: string }) {
  const v = monthView(cm), by = otherBySource(cm);
  return (
    <>
      <SH title="Other money in" sub="Income that does not come from your investments."><button className="g" onClick={() => go('other')}>Open Money in</button></SH>
      <div className="stats">
        <Tile l="Predicted this month" v={v.predOther} s={(D.osrc || []).length ? 'from your sources' : 'estimate from Settings'} />
        <Tile l="Recorded this month" v={v.actOther} s="so far" />
        <Tile l="Last 3 months" v={sum([1, 2, 3], (i) => sum(otherRows(nextM(cm, -i)), (r) => r.amt))} s="recorded" />
      </div>
      <div className="split">
        <div className="c"><b>Predicted and recorded by month</b><OtherChart /></div>
        <div className="c"><b>Add earning</b><EarnForm key={'d' + ui.fk} p="d" /></div>
      </div>
      {by.length ? (
        <div className="c w"><b>{monthTitle(cm)}: by source</b>
          <table className="n"><tbody>
            <tr><th>Source</th><th>Predicted</th><th>Recorded</th></tr>
            {by.map((x) => <tr key={x.name}><td>{x.name}</td><td>{f(x.pred)}</td><td>{f(x.act)}</td></tr>)}
          </tbody></table>
        </div>
      ) : null}
    </>
  );
}

function CashSection() {
  const li = loanInfo(), t = today(), cm = mo(t), me = W.cfg.me;
  const isIn = (r: LedRow): boolean => /^(Other income|New loan)$/.test(r.cat) || r.cat === 'Return: ' + me || r.cat === 'Profit share: ' + me;
  const isOut = (r: LedRow): boolean => /^(Expense|Loan repayment)/.test(r.cat) || r.cat === 'Invest: ' + me;
  const ms = [...Array(6)].map((_, i) => nextM(cm, i - 5)), sm = (fn: (r: LedRow) => boolean, m: string): number => sum(D.led.filter((r) => fn(r) && mo(r.d) === m), (r) => r.amt);
  const o: Record<string, number> = {};
  D.led.filter((r) => r.d > add(t, -30) && /^(Expense|Loan repayment)/.test(r.cat)).forEach((r) => {
    const k = r.cat.replace('Expense: ', '');
    o[k] = (o[k] || 0) + r.amt;
  });
  const oe = groupLiving(Object.entries(o));
  return (
    <>
      <SH title="Cash, spending and loans" />
      <div className="cols">
        <div className="c"><b>Cash in and out</b>
          <ChartBox type="bar" pick={() => go('plan')} data={{ labels: ms, datasets: [
            { label: 'Money in', data: ms.map((m) => sm(isIn, m)), backgroundColor: PAL[0], borderRadius: 4 },
            { label: 'Money out', data: ms.map((m) => sm(isOut, m)), backgroundColor: PAL[4], borderRadius: 4 }] }} />
        </div>
        <div className="c"><b>Spending, last 30 days</b>
          <ChartBox type="doughnut" options={{ cutout: '62%' }} data={{ labels: oe.map((x) => x[0]), datasets: [{ data: oe.map((x) => x[1]), backgroundColor: catColors(oe.map((x) => x[0])), borderWidth: 0 }] }}
            pick={(p) => (/^Loan repayment/.test(p.label) ? go('loans') : goExp(p.label))} />
        </div>
      </div>
      <div className="c w" style={{ marginTop: 16 }}>
        <div className="hd"><b>Loans</b><button className="g" onClick={() => go('loans')}>Open Loans</button></div>
        <table className="n"><tbody>
          <tr><th>Loan</th><th>Still owed</th><th>Repaid</th><th>Next instalment</th><th>Last month</th></tr>
          {li.length ? li.map((x, i) => <tr key={i}><td>{x.L.name}</td><td>{f(x.owed)}</td><td><RingCell v={x.pct} /></td><td>{f(x.next)}</td><td>{x.end}</td></tr>) : <tr><td colSpan={5}>No loans yet</td></tr>}
        </tbody></table>
      </div>
    </>
  );
}
