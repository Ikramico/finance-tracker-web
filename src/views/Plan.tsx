import { Fragment, type ReactNode } from 'react';
import { D, ui, setUI } from '../lib/state';
import { f, mo, today, pct } from '../lib/core';
import { PAL } from '../lib/theme';
import { planCalc, compareCalc, ecats, inLiving, LIVING, LIVING_SUBS, type PlanModel } from '../lib/calc';

type PM = PlanModel['months'][number];
import ChartBox from '../components/ChartBox';
import { ProNote } from '../components/ui';

// Monthly plan (can the cash cover the loans?) and predicted vs actual.
export default function Plan() {
  const p = planCalc(), cm = mo(today());
  // Living is shown as a total, with its own lines indented underneath. The money-out total below counts each line once.
  const names = ecats().map((e) => e.name), kids = [...LIVING_SUBS.filter((n) => names.includes(n)), ...(names.includes(LIVING) ? [LIVING] : [])];
  const lines = [...names.filter((n) => !inLiving(n)), ...(kids.length ? ['\u0000living', ...kids] : []), ...(p.months.some((x) => x.exp['No category']) ? ['No category'] : [])];
  const cur = (x: PM): string => (x.m === cm ? ' cur' : '');
  // Predicted and actual for each month. A month after this one has no actual yet. The balance is the plan: actual where it
  // has happened, forecast after.
  const cell = (v: number, x: PM, future?: boolean) => <td className={(v < 0 ? 'neg' : '') + cur(x)}>{future && !v ? '—' : f(v)}</td>;
  const row = (key: string, label: ReactNode, fn: (x: PM) => [number, number], cls = '', hide?: boolean) => (hide && !p.months.some((x) => fn(x).some((v) => v)) ? null : (
    <tr key={key} className={cls}>
      <td>{label}</td>
      {p.months.map((x) => { const [a, b] = fn(x); return <Fragment key={x.m}>{cell(a, x)}{cell(b, x, x.m > cm)}</Fragment>; })}
    </tr>
  ));
  const sec = (t: string) => <tr key={t} className="sec"><td>{t}</td>{p.months.map((x) => <Fragment key={x.m}><td className={cur(x).trim()}></td><td className={cur(x).trim()}></td></Fragment>)}</tr>;
  const line = (l: string) => {
    if (l === '\u0000living') return row(l, <b>Living, total</b>, (x) => [x.mv.living.pred, x.mv.living.act], 'grp');
    const kid = kids.includes(l);
    return row(l, kid ? <span className="ind">{l === LIVING ? 'Not itemised' : l}</span> : l, (x) => { const e = x.mv.lines.find((y) => y.label === l); return e ? [e.pred, e.act] : [0, 0]; }, kid ? 'kid' : '');
  };
  const life = p.months.find((x) => x.mv.promoRun);
  return (
    <>
      <div className={'hero ' + (p.ok ? '' : 'bad')}>
        <h2>{p.verdict}</h2>
        <small>Predicted is the forecast and your category budgets. Actual is what you recorded. Months up to now use the actual numbers for the balance, later months use the forecast. Investment return is your own money coming back: money in, not earning. Change the start month and number of months in Settings.</small>
      </div>
      <ProNote what="Pro extends the plan to 12 months." />
      <div className="c"><b>Cash balance by month</b>
        <ChartBox type="bar" options={{ plugins: { legend: { display: false } } }} data={{ labels: p.months.map((x) => x.m), datasets: [{ label: 'Cash balance', data: p.months.map((x) => x.run), backgroundColor: p.months.map((x) => (x.run < 0 ? PAL[4] : PAL[0])), borderRadius: 4 }] }} />
        <small>Tap a month for its details below.</small>
      </div>
      <div className="c w"><b>Monthly plan (BDT)</b>
        <table className="plan pa n"><tbody>
          <tr><th rowSpan={2}></th>{p.months.map((x) => <th key={x.m} colSpan={2} className={cur(x).trim()}>{x.m}{x.m === cm ? ' · now' : ''}</th>)}</tr>
          <tr>{p.months.map((x) => <Fragment key={x.m}><th className={'sub' + cur(x)}>Predicted</th><th className={'sub' + cur(x)}>Actual</th></Fragment>)}</tr>
          {sec('Money in')}
          {row('ret', <>Investment return <small>(not earning)</small></>, (x) => [x.mv.predRet, x.mv.actRet])}
          {row('apps', 'Earning from BDApps', (x) => [x.mv.predApps, x.mv.actApps])}
          {row('oth', 'Earning from other sources', (x) => [x.mv.predOther, x.mv.actOther])}
          {row('nl', 'New loan cash kept', (x) => [0, x.mv.actNl], '', true)}
          {row('tin', 'Total money in', (x) => [x.mv.predIn, x.mv.actIn], 'tot')}
          {sec('Money out')}
          {lines.map(line)}
          {row('pp', <>Promotion paid <small>(for the run {(life || p.months[0]).mv.promoLead} month later)</small></>, (x) => [x.promoCharge, x.promoCharge])}
          {row('pr', <>Promotion running <small>(paid earlier, not counted here)</small></>, (x) => [x.mv.promoRun, x.mv.promoRun], 'mut', true)}
          {row('li', 'Loan instalments', (x) => [x.m === cm ? x.loans : x.mv.predLoans, x.mv.actLoans])}
          {row('own', 'Own money invested', (x) => [0, x.mv.actOwn], '', true)}
          {row('tout', 'Total money out', (x) => [x.mv.predExp + x.mv.predLoans, x.mv.actExp + x.mv.actLoans + x.mv.actOwn], 'tot')}
          {row('left', 'Left over (+) / short (−)', (x) => [x.mv.predLeft, x.mv.actLeft], 'tot')}
          <tr className="tot"><td>Cash balance in the plan</td>{p.months.map((x) => <td key={x.m} colSpan={2} className={(x.run < 0 ? 'neg' : '') + cur(x)} style={{ textAlign: 'center' }}>{f(x.run)}</td>)}</tr>
        </tbody></table>
      </div>
    </>
  );
}

export function Compare() {
  const all = compareCalc().rows, cr = all.filter((r) => r.hasBase || r.actual);
  if (!D.base.length) {
    return <div className="c"><b>Predicted vs actual</b><p>No baseline forecast is saved yet. Import your Excel file (it carries the Baseline sheet), or save today’s forecast as the baseline from Settings, and this table will compare it with what really happened.</p></div>;
  }
  const sel = cr.find((r) => r.m === ui.pvaMonth) || cr.filter((r) => r.hasBase).slice(-1)[0] || cr[0];
  const v = (a: number | null | undefined, b: number | null | undefined): string => (b == null || a == null ? '' : f(a - b));
  const cp = all.filter((r) => r.pred > 0);
  return (
    <>
      <div className="c w"><b>Predicted vs actual revenue</b><br /><small>Only days where you entered an actual are compared, so a month in progress is fair.</small>
        <table className="n"><tbody>
          <tr><th>Month</th><th>Days</th><th>Predicted</th><th>Actual</th><th>Variance</th><th>%</th><th>Earning predicted</th><th>Earning received</th><th>Variance</th></tr>
          {cr.map((r) => (
            <tr key={r.m} style={{ cursor: 'pointer', ...(sel && r.m === sel.m ? { fontWeight: 700 } : {}) }} onClick={() => setUI({ pvaMonth: r.m })}>
              <td>{r.m}</td><td>{r.days}</td><td>{f(r.pred)}</td><td>{f(r.actual)}</td>
              <td className={r.actual - r.pred < 0 ? 'neg' : ''}>{v(r.actual, r.pred)}</td>
              <td>{r.pred ? pct((r.actual - r.pred) / r.pred) : ''}</td>
              <td>{r.ep == null ? '' : f(r.ep)}</td><td>{r.ea == null ? '' : f(r.ea)}</td><td>{r.ep == null || r.ea == null ? '' : v(r.ea, r.ep)}</td>
            </tr>
          ))}
        </tbody></table>
      </div>
      {sel ? (
        <div className="c w"><b>{sel.m} by app</b> <small>tap a month above to change</small>
          <table className="n"><tbody>
            <tr><th>App</th><th>Predicted</th><th>Actual</th><th>Variance</th><th>%</th></tr>
            {sel.byApp.map((x) => <tr key={x.a}><td>{x.a}</td><td>{f(x.p)}</td><td>{f(x.v)}</td><td className={x.v - x.p < 0 ? 'neg' : ''}>{f(x.v - x.p)}</td><td>{x.p ? pct((x.v - x.p) / x.p) : ''}</td></tr>)}
          </tbody></table>
        </div>
      ) : null}
      <div className="c"><b>Predicted vs actual by month</b>
        <ChartBox type="bar" data={{ labels: cp.map((r) => r.m), datasets: [
          { label: 'Predicted', data: cp.map((r) => r.pred), backgroundColor: PAL[2], borderRadius: 4 },
          { label: 'Actual', data: cp.map((r) => r.actual), backgroundColor: PAL[9], borderRadius: 4 }] }} />
      </div>
    </>
  );
}
