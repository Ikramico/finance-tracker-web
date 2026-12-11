import { D, W, ui, setUI } from '../../lib/state';
import { f, sum, mo, today, add, monthDays, pct } from '../../lib/core';
import { PAL } from '../../lib/theme';
import { forecastEngine, fitModel } from '../../lib/calc';
import { goBd } from '../../lib/nav';
import ChartBox from '../../components/ChartBox';
import { pager, ProNote } from '../../components/ui';
import { horizonEnd, isPro } from '../../lib/plan';

// Forecast tab: daily revenue by app (real days and forecast days) with month-to-date totals,
// a chart, monthly revenue by app with a running total, and promo spend against the extra earning it brings.

// The days shown: the running month by default, or a week back and the next N days.
function fcRange() {
  const t = today(), out = [];
  if (!ui.fcDays) {
    const m = mo(t);
    for (let i = 1; i <= monthDays(m); i++) out.push(m + '-' + String(i).padStart(2, '0'));
    return out;
  }
  for (let i = -7; i <= Math.min(ui.fcDays, isPro() ? 365 : 120); i++) out.push(add(t, i));
  return out;
}

// How the forecast tunes itself, and how close it would have been over the last weeks.
function ModelCard() {
  const F = fitModel(), c = W.cfg, p1 = (v: number | null | undefined): string => (v == null ? '·' : (v * 100).toFixed(1) + '%'), r1 = (v: number): number => Math.round(v * 100) / 100;
  if (!F.on || !F.ready) {
    return (
      <div className="c"><b>Forecast model</b>
        <p><small>{F.why} The decay (age {r1(+c.c)}, exponent {r1(+c.b)}) and the promo effect ({r1(+c.kw)} web, {r1(+c.kp)} push per 1,000) come from Settings.{F.on && F.err0 != null ? ` Replaying the last weeks, the forecast was off by ${p1(F.err0)} on average.` : ''}</small></p>
      </div>
    );
  }
  return (
    <div className="c w"><b>Forecast model</b> <span className="tag">tuned from your data</span>
      <p><small>The app replayed the last weeks ({F.n} test days): forecast from an earlier day, then compared with what really came in. The decay and promo effect below fit that best, weighted {Math.round(F.w * 100)}% towards your data and the rest towards your Settings. They update by themselves as you record more days. Average miss: <b>{p1(F.errUsed)}</b> now, {p1(F.err0)} with the fixed Settings numbers.</small></p>
      <table className="n"><tbody>
        <tr><th>Setting</th><th>In Settings</th><th>Used now</th></tr>
        <tr><td>Decay age c, days</td><td>{r1(+c.c)}</td><td>{r1(F.C)}</td></tr>
        <tr><td>Decay exponent b</td><td>{r1(+c.b)}</td><td>{r1(F.B)}</td></tr>
      </tbody></table>
      <table className="n"><tbody>
        <tr><th>App</th><th>Promo effect</th><th>Web per 1,000</th><th>Push per 1,000</th><th>Test days</th><th>Miss before</th><th>Miss after</th></tr>
        {Object.entries(F.apps).map(([a, x]) => <tr key={a}><td>{a}</td><td>×{r1(x.m)}</td><td>{r1(+c.kw * x.m)}</td><td>{r1(+c.kp * x.m)}</td><td>{x.n}</td><td>{p1(x.err0)}</td><td>{p1(x.err)}</td></tr>)}
      </tbody></table>
    </div>
  );
}

const AppPick = ({ apps }: { apps: string[] }) => (
  <label style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>App
    <select value={ui.fcApp} onChange={(e) => setUI({ fcApp: e.target.value })}>
      <option value="">All apps</option>
      {apps.map((a) => <option key={a}>{a}</option>)}
    </select>
  </label>
);

export function Forecast() {
  const c = W.cfg, E = forecastEngine(), t = today();
  const has = c.apps.filter((a) => E.fa[a] || D.daily.some((r) => r.app === a && r.rev != null));
  if (!has.length) {
    return (
      <div className="c">
        <h3>No forecast yet</h3>
        <p>Enter real revenue for at least one app on the Daily tab. The forecast starts from your last real days.</p>
        <button onClick={() => goBd('daily')}>Go to Daily</button>
      </div>
    );
  }
  const shown = ui.fcApp ? [ui.fcApp] : has;
  const act = new Map<string, number>(D.daily.filter((r) => r.rev != null).map((r): [string, number] => [r.d + '|' + r.app, r.rev as number]));
  // A day you entered shows as real. Any other day with a model value (skipped days and days ahead) shows as forecast.
  type Cell = { v: number; real?: boolean };
  const cell = (a: string, d: string): Cell | null => (act.has(d + '|' + a) ? { v: act.get(d + '|' + a)!, real: true } : E.fa[a] && E.fa[a]![d] != null ? { v: E.fa[a]![d]! } : null);
  const rowTotal = (d: string): number => sum(shown, (a) => (cell(a, d) || { v: 0 }).v);
  const mtd = (d: string): number => {
    let s = 0;
    for (let x = d.slice(0, 7) + '-01'; x <= d; x = add(x, 1)) s += rowTotal(x);
    return s;
  };
  const days = fcRange();
  const show = (x: Cell | null) => (x ? <span style={x.real ? undefined : { color: 'var(--a)', fontStyle: 'italic' }}>{f(x.v)}</span> : <small>·</small>);

  const months = [...new Set(shown.flatMap((a) => Object.keys(E.ga[a] || {})))].sort().filter((m) => m <= horizonEnd());
  const mv = (a: string, m: string): number => (E.ga[a] && E.ga[a]![m]) || 0;
  let run = 0;
  const monthly = months.map((m) => {
    const total = sum(shown, (a) => mv(a, m));
    run += total;
    return { m, total, run };
  });

  // chart
  const val = (a: string, d: string): number | null => (act.has(d + '|' + a) ? act.get(d + '|' + a)! : E.fa[a] && E.fa[a]![d] != null ? E.fa[a]![d]! : null);
  const labels = days.map((d) => d.slice(5));
  const chart = ui.fcApp ? (
    <ChartBox tall type="line" options={{ scales: { y: { beginAtZero: true } } }} data={{ labels, datasets: [
      { label: 'Real', data: days.map((d) => (act.has(d + '|' + ui.fcApp) ? act.get(d + '|' + ui.fcApp)! : null)), borderColor: PAL[0], fill: true, spanGaps: true, tension: 0.25, pointRadius: 3 },
      { label: 'Forecast', data: days.map((d) => (act.has(d + '|' + ui.fcApp) ? null : val(ui.fcApp, d))), borderColor: PAL[2], borderDash: [6, 4], spanGaps: true, tension: 0.3, pointRadius: 0 }] }} />
  ) : (
    <ChartBox tall type="bar" options={{ scales: { x: { stacked: true, ticks: { maxTicksLimit: 12 } }, y: { stacked: true } } }}
      data={{ labels, datasets: c.apps.map((a, i) => ({ label: a, data: days.map((d) => val(a, d)), backgroundColor: PAL[i % PAL.length] })) }} />
  );

  const pg = ui.fcDays ? pager('fc', days) : { rows: days, bar: null };
  return (
    <>
      <div className="c">
        <div className="hd">
          <span><AppPick apps={has} /></span>
          <span className="seg">{(isPro() ? [0, 30, 60, 90, 180, 365] : [0, 30, 60, 90]).map((n) => <button key={n} className={ui.fcDays === n ? 'on' : ''} onClick={() => setUI({ fcDays: n })}>{n ? 'Next ' + n + ' days' : 'This month'}</button>)}</span>
        </div>
        {chart}
        <small>Solid numbers are days you entered. <span style={{ color: 'var(--a)', fontStyle: 'italic' }}>Amber italics</span> are forecast, including days you skipped before your last entry (they use the model, like the Excel). A dot means no data for that app yet.</small>
      </div>
      <ProNote what="Pro forecasts up to a year ahead." />
      <ModelCard />
      <div className="c w"><b>Daily revenue by app (BDT)</b>
        <table className="n"><tbody>
          <tr><th>Date</th>{shown.map((a) => <th key={a}>{a}</th>)}<th>Total</th><th>Month to date</th></tr>
          {pg.rows.map((d) => (
            <tr key={d} style={d === t ? { fontWeight: 650, background: 'var(--g2)' } : undefined}>
              <td className="dt">{d}{d === t ? <> <span className="tag">today</span></> : null}</td>
              {shown.map((a) => <td key={a}>{show(cell(a, d))}</td>)}
              <td>{f(rowTotal(d))}</td><td>{f(mtd(d))}</td>
            </tr>
          ))}
        </tbody></table>
        {pg.bar}
      </div>
      <div className="c w"><b>Monthly revenue by app (BDT)</b><br /><small>Real days plus forecast for the rest of each month. The last column adds the months up.</small>
        <table className="n"><tbody>
          <tr><th>Month</th>{shown.map((a) => <th key={a}>{a}</th>)}<th>Total</th><th>Cumulative total</th></tr>
          {monthly.map((r) => <tr key={r.m}><td>{r.m}</td>{shown.map((a) => <td key={a}>{f(mv(a, r.m))}</td>)}<td>{f(r.total)}</td><td>{f(r.run)}</td></tr>)}
        </tbody></table>
      </div>
    </>
  );
}

// ---- promotion: what you spend and the extra earning it brings ----------------
function promoRows() {
  const c = W.cfg, E = forecastEngine();
  const apps = c.apps.filter((a) => E.ga[a] || D.daily.some((r) => r.app === a && (r.web || 0) + (r.push || 0) > 0));
  const shown = ui.fcApp && apps.includes(ui.fcApp) ? [ui.fcApp] : apps;
  // Extra earning = the extra revenue from promo spend, times the platform share of that app's group.
  const share = (a: string): number => (c.groups[c.appGroup[a]!] || { share: 0 }).share;
  const spent = (r: { web?: number | null; push?: number | null }): number => (r.web || 0) + (r.push || 0);
  const months = [...new Set([...shown.flatMap((a) => Object.keys(E.ga[a] || {})), ...D.daily.filter((r) => spent(r) > 0 && shown.includes(r.app)).map((r) => mo(r.d))])].sort();
  let cs = 0, ce = 0;
  const rows = months.map((m) => {
    const spend = sum(D.daily.filter((r) => shown.includes(r.app) && mo(r.d) === m), spent);
    const extraRev = sum(shown, (a) => (E.px[a] && E.px[a][m]) || 0), extraEarn = sum(shown, (a) => ((E.px[a] && E.px[a][m]) || 0) * share(a));
    cs += spend;
    ce += extraEarn;
    return { m, spend, cs, extraRev, extraEarn, ce, back: cs > 0 ? ce / cs : null };
  });
  return { apps, rows };
}

export function Promo() {
  const { apps, rows } = promoRows();
  if (!D.daily.some((r) => (r.web || 0) + (r.push || 0) > 0)) {
    return (
      <div className="c">
        <h3>No promotion yet</h3>
        <p>Enter web or push promo spend for an app on the Daily tab. This page then shows what each month of spend costs and how much extra earning it brings back.</p>
        <button onClick={() => goBd('daily')}>Go to Daily</button>
      </div>
    );
  }
  return (
    <>
      <div className="c">
        <div className="hd"><b>Promotion: spend and extra earning</b><span><AppPick apps={apps} /></span></div>
        <ChartBox type="bar" data={{ labels: rows.map((r) => r.m), datasets: [
          { label: 'Promo spend', data: rows.map((r) => r.spend), backgroundColor: PAL[4], borderRadius: 4 },
          { label: 'Extra earning', data: rows.map((r) => r.extraEarn), backgroundColor: PAL[0], borderRadius: 4 }] }} />
      </div>
      <div className="c w"><b>Promotions: spend and extra earning (BDT)</b><br />
        <small>Extra earning = the extra revenue from the promo spend you entered, times the platform share. Payback = cumulative extra earning ÷ cumulative spend.</small>
        <table className="n"><tbody>
          <tr><th>Month</th><th>Promo spend</th><th>Cumulative spend</th><th>Extra revenue</th><th>Extra earning</th><th>Cumulative extra earning</th><th>Payback</th></tr>
          {rows.map((r) => <tr key={r.m}><td>{r.m}</td><td>{f(r.spend)}</td><td>{f(r.cs)}</td><td>{f(r.extraRev)}</td><td>{f(r.extraEarn)}</td><td>{f(r.ce)}</td><td>{r.back == null ? '' : pct(r.back)}</td></tr>)}
        </tbody></table>
      </div>
    </>
  );
}
