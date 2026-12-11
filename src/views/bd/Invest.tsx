import { D, W, ui, setUI, groupNames, grpOf } from '../../lib/state';
import { f, sum, mo, pct, mlabel, today } from '../../lib/core';
import { PAL } from '../../lib/theme';
import { calc, ledSum, type Calc } from '../../lib/calc';
import { ivModel, type IvRow } from '../../lib/ledger';
import type { LedRow } from '../../lib/types';
import ChartBox from '../../components/ChartBox';
import { Tile, ProNote } from '../../components/ui';

// Month by month from the first investment ("month 1"): what went in, what came back, profit, and what is still to recover.
// Months up to your last recorded return, profit or earning use what you recorded. Later months are predicted:
// the app forecasts the revenue, your platform share of it is the earning, the investors' pool takes its share of the earning
// until the money invested is paid back, and everything after that is profit.
function Timeline() {
  const gn = groupNames(), groups = ui.ivG && gn.includes(ui.ivG) ? [ui.ivG] : gn, M = ivModel(groups, ui.ivMe), cm = mo(today());
  const pills = (
    <div className="pills">
      {['', ...gn].map((g) => <button key={g || 'all'} className={(ui.ivG || '') === g ? 'on' : ''} onClick={() => setUI({ ivG: g })}>{g || 'All groups'}</button>)}
      <span className="seg" style={{ marginLeft: 'auto' }}>
        <button className={ui.ivMe ? '' : 'on'} onClick={() => setUI({ ivMe: false })}>Whole group</button>
        <button className={ui.ivMe ? 'on' : ''} onClick={() => setUI({ ivMe: true })}>My share</button>
      </span>
    </div>
  );
  if (!M) {
    return <>{pills}<div className="c"><b>Investment timeline</b><p>No investment recorded yet. Record money in on the Earning tab, then each month’s return and profit appears here with the months after it predicted.</p></div></>;
  }
  const s = M.sum, ml = (r: IvRow | undefined): string => (r ? `${mlabel(r.m)}${r.actual ? '' : ' (predicted)'}` : 'not within the forecast');
  const rs = M.rows, lab = rs.map((r) => r.m), pr = (r: IvRow): boolean => !r.actual, pick = (fn: (r: IvRow) => number, want: boolean) => rs.map((r) => (pr(r) === want ? fn(r) : null));
  const dash = (c: { p1DataIndex: number }) => (pr(rs[c.p1DataIndex]!) ? [6, 5] : undefined);
  return (
    <>
      {pills}
      <div className="stats">
        <Tile l="Invested so far" v={s.inv} s="month 1 to now" />
        <Tile l="Returned so far" v={s.ret} s={s.inv ? pct(s.ret / s.inv) + ' of what you put in' : ''} ratio={s.inv ? s.ret / s.inv : null} />
        <Tile l="Profit so far" v={s.prof} s="after the returns" />
        <Tile l="Still to recover" v={s.out} s="investment return still due" />
        <Tile l={'Next ' + (s.next3n || 3) + ' months'} v={s.next3} s="predicted return + profit" />
      </div>
      <div className="stats">
        <div><small>Investment paid back</small><div className="n" style={{ fontSize: 19 }}>{ml(s.repaid)}</div><small>when the returns add up to what was invested</small></div>
        <div><small>Break-even with profit</small><div className="n" style={{ fontSize: 19 }}>{ml(s.breakEven)}</div><small>returns + profit − invested reaches 0</small></div>
      </div>
      <div className="cols">
        <div className="c"><b>Return and profit by month</b>
          <ChartBox type="bar" options={{ scales: { x: { stacked: true }, y: { stacked: true } } }} data={{ labels: lab, datasets: [
            { label: 'Returned', data: pick((r) => r.ret, false), backgroundColor: PAL[0] },
            { label: 'Profit', data: pick((r) => r.prof, false), backgroundColor: PAL[9] },
            { label: 'Returned (predicted)', data: pick((r) => r.ret, true), backgroundColor: PAL[2] },
            { label: 'Profit (predicted)', data: pick((r) => r.prof, true), backgroundColor: PAL[11] }] }} />
        </div>
        <div className="c"><b>Invested vs what came back</b>
          <ChartBox type="line" data={{ labels: lab, datasets: [
            { label: 'Invested (total)', data: rs.map((r) => r.cI), borderColor: PAL[1], pointRadius: 2, segment: { borderDash: dash } },
            { label: 'Returned + profit (total)', data: rs.map((r) => r.cR + r.cP), borderColor: PAL[0], pointRadius: 2, segment: { borderDash: dash } }] }} />
        </div>
      </div>
      <ProNote what="Pro predicts the investment timeline up to a year ahead." />
      <div className="c w"><b>Month by month, from the first investment</b>{' '}
        <small>{ui.ivMe ? 'Your share only' : 'Whole group'}. <span style={{ color: 'var(--a)', fontStyle: 'italic' }}>Amber italics</span> are predicted: revenue from the forecast, your platform share of it as the earning, the investors’ pool until the money is paid back, then all profit.</small>
        <table className="n"><tbody>
          <tr><th>Month</th><th>Date</th><th>App revenue</th><th>Earning</th><th>Invested</th><th>Returned</th><th>Profit</th><th>Still to recover</th><th>Net position</th></tr>
          {M.rows.map((r) => (
            <tr key={r.m} className={r.actual ? '' : 'pred'}>
              <td>{r.n}</td><td>{r.m}{r.m === cm ? <> <span className="tag">now</span></> : null}</td><td>{f(r.gross)}</td><td>{f(r.earn)}</td><td>{f(r.inv)}</td><td>{f(r.ret)}</td><td>{f(r.prof)}</td><td>{f(r.out)}</td><td className={r.net < 0 ? 'neg' : ''}>{f(r.net)}</td>
            </tr>
          ))}
        </tbody></table>
        <small>Net position = everything returned and paid as profit so far − everything invested. The prediction follows the forecast model, which tunes itself as you record more days (see BDApps › Forecast).</small>
      </div>
    </>
  );
}

// Who gets what: each investor's money, how much is still to come back, their part of the return pool and their profit %.
function Shares({ g, k }: { g: string; k: Calc }) {
  const t = k.G[g]!, gc = t.gc, pp = t.pp;
  const rows = t.people.map((n) => {
    const v = t.iv[n] || { i: 0, r: 0, o: 0 }, p = t.partners.find((x) => x[0] === n);
    return { n, ...v, pool: t.tot ? v.o / t.tot : 0, profit: p ? (+p[1] || 0) / pp : 0, isInv: !!t.iv[n] };
  });
  const noProfit = rows.filter((r) => r.isInv && !r.profit).map((r) => r.n);
  return (
    <>
      <table className="n"><tbody>
        <tr><th>Person</th><th>Invested</th><th>Returned</th><th>Still to recover</th><th>Share of return pool</th><th>Profit share</th></tr>
        {rows.map((r) => <tr key={r.n}><td>{r.n}{r.n === W.cfg.me ? <> <span className="tag">you</span></> : null}</td><td>{f(r.i)}</td><td>{f(r.r)}</td><td>{f(r.o)}</td><td>{r.isInv ? pct(r.pool) : ''}</td><td>{pct(r.profit)}</td></tr>)}
        <tr className="tot"><td>Total</td><td>{f(sum(rows, (r) => r.i))}</td><td>{f(sum(rows, (r) => r.r))}</td><td>{f(t.tot)}</td><td>{t.tot ? '100.0%' : ''}</td><td>{pct(sum(rows, (r) => r.profit))}</td></tr>
      </tbody></table>
      <small>Of every 100 the platform pays: {Math.round(t.poolOn * 100)} goes to the investors’ return pool, split by “still to recover” (until the money is paid back), and {Math.round((1 - t.poolOn) * 100)} is profit, split by profit share. The platform pays {(gc.share * 100).toFixed(2)}% of app revenue as earning.</small>
      {noProfit.length ? <p className="neg"><small>{noProfit.join(', ')} {noProfit.length > 1 ? 'have' : 'has'} money in this group but no profit share. Set it in Groups &amp; apps › People and percentages.</small></p> : null}
    </>
  );
}

type LineKey = 'i' | 'loan' | 'ret' | 'o' | 'prof' | 'net';
function Section({ g, k }: { g: string; k: Calc }) {
  const S = (fn: (r: LedRow) => boolean): number => ledSum((r) => grpOf(r) === g && fn(r));
  const t = k.G[g]!, names = t.people;
  const rows = names.map((n) => {
    const own = S((r) => r.cat === 'Invest: ' + n), loan = S((r) => r.cat === 'Invest (loan-funded): ' + n);
    const ret = S((r) => r.cat === 'Return: ' + n), prof = S((r) => r.cat === 'Profit share: ' + n);
    const o = Math.max(0, own + loan - ret);
    return { n, i: own + loan, loan, ret, prof, o, net: ret + prof - own - loan, sh: t.tot ? o / t.tot : 0 };
  });
  const T0 = (key: LineKey): number => sum(rows, (r) => r[key]);
  const months = [...new Set(D.led.filter((r) => grpOf(r) === g && /^(Invest|Return|Profit share)/.test(r.cat)).map((r) => mo(r.d)))].sort();
  const mv = (m: string, pre: string, n: string): number => S((r) => mo(r.d) === m && (r.cat === pre + n || (pre === 'Invest: ' && r.cat === 'Invest (loan-funded): ' + n)));
  const lines: Array<[string, LineKey]> = [['Total invested', 'i'], ['of which loan-funded', 'loan'], ['Return investment received', 'ret'], ['Still to recover', 'o'], ['Profit share received', 'prof'], ['Net position (returns + profit − invested)', 'net']];
  return (
    <div className="c w"><b>{g}</b> <small>{t.apps.join(', ') || 'no apps'}</small>
      <Shares g={g} k={k} />
      <details><summary>Totals by person</summary>
      <table className="n"><tbody>
        <tr><th></th>{rows.map((r) => <th key={r.n}>{r.n}</th>)}<th>Total</th></tr>
        {lines.map(([l, key]) => <tr key={key}><td>{l}</td>{rows.map((r) => <td key={r.n} className={r[key] < 0 ? 'neg' : ''}>{f(r[key])}</td>)}<td>{f(T0(key))}</td></tr>)}
        <tr><td>Share of the outstanding amount</td>{rows.map((r) => <td key={r.n}>{pct(r.sh)}</td>)}<td>{t.tot ? '100.0%' : ''}</td></tr>
      </tbody></table>
      </details>
      <details><summary>Month by month</summary>
        <table className="n"><tbody>
          <tr><th>Month</th>{rows.map((r) => [<th key={r.n + 'i'}>{r.n}<br />invested</th>, <th key={r.n + 'r'}>{r.n}<br />returned</th>, <th key={r.n + 'p'}>{r.n}<br />profit</th>])}</tr>
          {months.length ? months.map((m) => <tr key={m}><td>{m}</td>{rows.map((r) => [<td key={r.n + 'i'}>{f(mv(m, 'Invest: ', r.n))}</td>, <td key={r.n + 'r'}>{f(mv(m, 'Return: ', r.n))}</td>, <td key={r.n + 'p'}>{f(mv(m, 'Profit share: ', r.n))}</td>])}</tr>) : <tr><td>No investment entries yet</td></tr>}
        </tbody></table>
      </details>
    </div>
  );
}

export default function Invest() {
  const k = calc(), gn = groupNames();
  return (
    <>
      <Timeline />
      <h2 style={{ marginTop: 22 }}>By investor</h2>
      {gn.map((g) => <Section key={g} g={g} k={k} />)}
      <small>The investment-return pool is split by each investor’s “still to recover” share, separately for each group.</small>
    </>
  );
}
