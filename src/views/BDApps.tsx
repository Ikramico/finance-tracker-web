import { useState } from 'react';
import type { LedRow } from '../lib/types';
import { D, W, ui, setUI, groupNames, grpOf } from '../lib/state';
import { api, run, load, delL, toStore, wsOfGroup, canWriteGroup } from '../lib/actions';
import { f, bdt, sum, mo, today, add, nextM } from '../lib/core';
import { PAL } from '../lib/theme';
import { calc } from '../lib/calc';
import { bdRows, bdCatList, bdLabel } from '../lib/ledger';
import { go, goBd, finish } from '../lib/nav';
import ChartBox from '../components/ChartBox';
import { Tile, Pills, Paged, LR, ProNote } from '../components/ui';
import { horizonEnd } from '../lib/plan';
import Daily from './bd/Daily';
import { Forecast, Promo } from './bd/Forecast';
import Apps from './bd/Apps';
import Invest from './bd/Invest';
import { Compare } from './Plan';

// BDApps tab: everything about the app income, in sub-tabs like the Agency tab.
const BDTABS: Array<[string, string]> = [['over', 'Overview'], ['money', 'Money'], ['invest', 'Investors'], ['apps', 'Groups & apps'], ['daily', 'Daily'], ['fc', 'Forecast'], ['promo', 'Promotion'], ['pva', 'Predicted vs actual']];

export default function BDApps() {
  const Body = ({ over: BdOver, daily: Daily, money: BdMoney, fc: Forecast, promo: Promo, apps: Apps, invest: Invest, pva: Compare } as Record<string, () => JSX.Element>)[ui.bdTab] ?? BdOver;
  return (
    <>
      <Pills items={BDTABS} value={ui.bdTab} onPick={(k) => setUI({ bdTab: k })} />
      <Body />
    </>
  );
}

// Key numbers and the two main charts. Used here and in the BDApps section of the main dashboard.
export function BdSummary() {
  const k = calc(), t = today(), cm = mo(t), cur = k.rows.find((r) => r.m === cm) || { earn: 0, pm: 0, fm: 0, act: false };
  const rev30 = sum(Object.entries(k.gdA).filter(([d]) => d > add(t, -30) && d <= t), ([, v]) => v);
  const mtd = sum(D.daily.filter((r) => r.rev != null && mo(r.d) === cm), (r) => r.rev ?? 0);
  const days: string[] = [];
  for (let i = -ui.rng; i <= ui.rng; i++) days.push(add(t, i));
  const rs = k.rows.filter((r) => r.m >= nextM(cm, -3) && r.m <= nextM(cm, 6) && r.m <= horizonEnd());
  const hasApps = W.cfg.apps.length > 0;
  return (
    <>
      <div className="stats">
        {hasApps ? <><Tile l="Revenue, last 30 days" v={rev30} s="all apps" /><Tile l="Revenue this month" v={mtd} s="recorded days so far" /><Tile l="Platform earning this month" v={cur.earn} s={cur.act ? 'recorded' : 'estimated'} /></> : null}
        <Tile l="Your earning this month" v={cur.fm} s="your profit from the apps" />
        <Tile l="Investment return this month" v={cur.pm} s="your money back, not earning" />
        <Tile l="My investment to recover" v={k.myOut} s={'other investors: ' + bdt(k.otherOut)} />
      </div>
      {hasApps ? <div className="split">
        <div className="c">
          <div className="hd"><b>Daily revenue: actual and forecast</b><span className="seg">{[14, 30, 60].map((n) => <button key={n} className={ui.rng === n ? 'on' : ''} onClick={() => setUI({ rng: n })}>±{n} days</button>)}</span></div>
          <ChartBox tall type="line" options={{ scales: { x: { ticks: { maxTicksLimit: 8 } }, y: { beginAtZero: true } } }}
            pick={(p) => { setUI({ dd: days[p.index], bdTab: 'daily', tab: 'bd' }); window.scrollTo(0, 0); }} // click a day to enter or change its revenue
            data={{ labels: days.map((d) => d.slice(5)), datasets: [
              { label: 'Actual', data: days.map((d) => k.gdA[d] ?? null), borderColor: PAL[0], fill: true, spanGaps: true, tension: 0.25, pointRadius: 3, pointBackgroundColor: PAL[0] },
              { label: 'Forecast', data: days.map((d) => (k.gdA[d] == null ? k.gdF[d] ?? null : null)), borderColor: PAL[2], borderDash: [6, 4], tension: 0.3, pointRadius: 0, spanGaps: true }] }} />
        </div>
        <div className="c"><b>Your profit by group</b>
          <ChartBox tall type="bar" options={{ scales: { x: { stacked: true }, y: { stacked: true } } }}
            data={{ labels: rs.map((r) => r.m), datasets: groupNames().map((g, i) => ({ label: g, data: rs.map((r) => r.by[g].fm), backgroundColor: PAL[i % PAL.length], borderRadius: 4 })) }} />
        </div>
      </div> : null}
    </>
  );
}

function BdOver() {
  if (!D.daily.length && !D.led.some((r) => /^(Invest|Return|Profit share)/.test(r.cat))) {
    return (
      <div className="c">
        <h3>Nothing recorded here yet</h3>
        <p>Record an investment, a return or your share of the profit on the Money tab. If you run apps, add them under Groups &amp; apps and enter their daily revenue.</p>
        <button onClick={() => goBd('money')}>Record money</button> <button className="g" onClick={() => goBd('daily')}>Enter daily revenue</button> <button className="g" onClick={() => go('set')}>Import from Excel</button>
      </div>
    );
  }
  const k = calc(), gn = groupNames(), cm = mo(today()), t = today(), by: Record<string, number> = {};
  D.daily.filter((r) => r.rev != null && r.d > add(t, -30) && r.d <= t).forEach((r) => (by[r.app] = (by[r.app] || 0) + (r.rev ?? 0)));
  return (
    <>
      <BdSummary />
      <ProNote what="Pro forecasts up to a year ahead." />
      <div className="cols">
        <div className="c"><b>Revenue by app, last 30 days</b>
          <ChartBox type="doughnut" options={{ cutout: '62%' }} data={{ labels: Object.keys(by), datasets: [{ data: Object.values(by), backgroundColor: PAL.slice(), borderWidth: 0 }] }} />
        </div>
      </div>
      <div className="c w" style={{ marginTop: 16 }}>
        <b>Monthly forecast (BDT)</b><br />
        <small>Earning is the revenue of earlier months times the platform share (set per group on the Apps tab). Earning you record in the ledger replaces the estimate (*).</small>
        <table className="n"><tbody>
          <tr><th>Month</th><th>Revenue</th><th>Earning</th><th>Investment return</th><th>Your profit</th>{gn.length > 1 ? gn.map((g) => <th key={g}>{g}</th>) : null}</tr>
          {k.rows.filter((r) => r.m <= horizonEnd()).map((r) => (
            <tr key={r.m} style={r.m === cm ? { fontWeight: 650 } : undefined}>
              <td>{r.m}</td><td>{f(r.gross)}</td><td>{f(r.earn)}{r.act ? '*' : ''}</td><td>{f(r.pm)}</td><td>{f(r.fm)}</td>
              {gn.length > 1 ? gn.map((g) => <td key={g}>{f(r.by[g].earn)}</td>) : null}
            </tr>
          ))}
        </tbody></table>
      </div>
    </>
  );
}

// ---- Money: what the platform paid, who invested, and payouts back ------------------------------------
// Ledger rows "Earning (received)", "Invest: <who>", "Return: <who>", "Profit share: <who>".
function BdForm({ e }: { e?: LedRow | null }) {
  const gn = groupNames();
  const [grp, setGrp] = useState(e ? grpOf(e) : gn[0]);
  const list = bdCatList(grp);
  if (e && !list.includes(e.cat)) list.push(e.cat);
  const [cat, setCat] = useState(e ? e.cat : list[0]), [party, setParty] = useState(e && e.party ? e.party : W.cfg.apps[0] || '');
  const [amt, setAmt] = useState(e ? String(e.amt) : ''), [note, setNote] = useState(e ? e.note || '' : ''), [d, setDate] = useState(e ? e.d : today());
  const onGrp = (g: string) => {
    setGrp(g);
    const l = bdCatList(g);
    setCat(l.includes(cat) ? cat : l[0]);
  };
  const save = run(async () => {
    const a = +amt;
    if (!(a > 0)) throw new Error('Enter an amount above zero.');
    let g = grp, p = '';
    if (cat === 'Earning (received)') {
      p = party;
      if (!p) throw new Error('Add an app first (Apps tab).');
      if (W.cfg.appGroup[p]) g = W.cfg.appGroup[p];
    }
    if (!canWriteGroup(g)) throw new Error('You can only view this group.');
    const b = { d, cat: toStore(cat, g), amt: a, note, party: p, grp: g };
    if (e) await api('PUT', `/ws/${e.shared ? e.ws : W.id}/led/${e.id}`, b);
    else await api('POST', `/ws/${wsOfGroup(g)}/led`, b);
    await load();
    finish('b', e ? 'Changes saved' : 'Saved', { editB: null });
  });
  return (
    <>
      <div className="stack">
        {gn.length > 1 ? <label>Group<select value={grp} onChange={(x) => onGrp(x.target.value)}>{gn.filter(canWriteGroup).map((g) => <option key={g}>{g}</option>)}</select></label> : null}
        <label>What happened?<select value={cat} onChange={(x) => setCat(x.target.value)}>{list.map((x) => <option key={x} value={x}>{bdLabel(x)}</option>)}</select></label>
        <label style={{ display: cat === 'Earning (received)' ? '' : 'none' }}>Which app<select value={party} onChange={(x) => setParty(x.target.value)}>{W.cfg.apps.map((a) => <option key={a}>{a}</option>)}</select></label>
        <label>Amount<input type="number" step="any" inputMode="decimal" value={amt} onChange={(x) => setAmt(x.target.value)} /></label>
        <label>Note<input value={note} onChange={(x) => setNote(x.target.value)} /></label>
        <label>Date<input type="date" value={d} onChange={(x) => setDate(x.target.value)} /></label>
      </div>
      <button onClick={save}>{e ? 'Save changes' : 'Save'}</button>
      {e ? <> <button className="g" onClick={() => setUI({ editB: null })}>Cancel</button></> : null}
    </>
  );
}

function BdMoney() {
  const e = ui.editB && D.led.find((r) => r.id === ui.editB), multi = groupNames().length > 1;
  return (
    <div className="side2">
      <div className="c">
        <b>{e ? 'Edit' : 'Record money'}</b>
        <p><small>Money between you, the investors and the platform: what the platform paid, who invested, and what was paid back.</small></p>
        <BdForm key={'b' + (ui.editB || '') + ui.fk} e={e || null} />
      </div>
      <div className="c w"><b>Recent</b>
        <Paged id="bdm" rows={bdRows()} empty={<p>Nothing recorded yet.</p>}>
          {(r) => (
            <LR key={r.id} pill={bdLabel(r.cat)} title={<>{r.party || ''}{r.note ? ' · ' + r.note : ''}</>} small={r.d + (multi && r.grp ? ' · ' + r.grp : '') + (r.added_by ? ' · added by ' + r.added_by : '')} amt={r.amt}>
              {canWriteGroup(grpOf(r)) ? <><button className="g" onClick={() => { setUI({ editB: r.id }); window.scrollTo(0, 0); }}>Edit</button> <button className="d" onClick={() => delL(r.id)}>Delete</button></> : null}
            </LR>
          )}
        </Paged>
      </div>
    </div>
  );
}
