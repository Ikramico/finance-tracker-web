import { useState } from 'react';
import { bind } from '../lib/form';
import { D, W, ui, setUI } from '../lib/state';
import { api, run, load, delL, toast } from '../lib/actions';
import { f, bdt, sum, mo, today, nextM, mlabel } from '../lib/core';
import { PAL } from '../lib/theme';
import { monthView } from '../lib/calc';
import { otherRows, otherBySource, otherSeries, inRows, inLabel } from '../lib/ledger';
import { goBd, editRow } from '../lib/nav';
import type { Picked } from '../components/ChartBox';
import ChartBox from '../components/ChartBox';
import { Tile, Paged, LR, CashMath } from '../components/ui';
import { MoneyInForm } from '../components/Forms';

// Earning: money that does not come from the apps (agency, freelance, a job, anything else).
// Entries are ledger rows with category "Other income" and the source name in "party", so they count in cash and the plan.
// The amount you expect from each source every month is kept in the osrc table and is the "predicted" earning.

// Open the Earning page on a month (from a chart click).
const pickEarnMonth = (p: Picked): void => {
  setUI({ otM: p.label, ...(ui.tab === 'other' ? {} : { tab: 'other' }) });
  window.scrollTo(0, 0);
};

// Predicted and recorded other earning by month. Used here and on the dashboard.
export function OtherChart() {
  const cm = mo(today()), ms = [...Array(12)].map((_, i) => nextM(cm, i - 5)), ser = otherSeries(ms);
  return (
    <ChartBox type="bar" pick={pickEarnMonth} data={{ labels: ms, datasets: [
      { label: 'Predicted', data: ser.map((x) => x.pred), backgroundColor: PAL[2], borderRadius: 4 },
      { label: 'Recorded', data: ser.map((x) => x.act), backgroundColor: PAL[9], borderRadius: 4 }] }} />
  );
}

// Add or change a source. Saving a name that exists updates it.
interface SrcInit { n: string; m: number | string; f: string; t: string }
function SourceForm({ init }: { init: SrcInit | null }) {
  const [s, setS] = useState<SrcInit>(init || { n: '', m: '', f: '', t: '' });
  const u = bind(setS);
  const save = run(async () => {
    const name = s.n.trim();
    if (!name) throw new Error('Enter the source name.');
    await api('POST', `/ws/${W.id}/osrc`, { name, monthly: s.m, from_m: s.f, to_m: s.t });
    await load();
    toast('Source saved');
  });
  return (
    <div className="c"><b>Add or change a source</b>
      <p><small>A source is somewhere money comes from every month. Saving a name that exists updates it. The amount counts from “From” to “To”; leave both empty for no limit.</small></p>
      <div className="stack">
        <label>Source name<input autoComplete="off" value={s.n} onChange={u('n')} /></label>
        <label>Expected per month<input type="number" step="any" value={s.m} onChange={u('m')} /></label>
        <label>From month<input type="month" value={s.f} onChange={u('f')} /></label>
        <label>To month<input type="month" value={s.t} onChange={u('t')} /></label>
      </div>
      <button onClick={save}>Save source</button>
    </div>
  );
}

export default function Earning() {
  const cm = mo(today()), mv = monthView(cm), all = otherRows(), S = D.osrc || [];
  const months = [...new Set([...all.map((r) => mo(r.d)), ...[...Array(12)].map((_, i) => nextM(cm, i))])].sort();
  const sel = ui.otM && months.includes(ui.otM) ? ui.otM : cm, by = otherBySource(sel);
  const allIn = inRows(), last3 = sum([1, 2, 3], (i) => sum(inRows(nextM(cm, -i)), (r) => r.amt)), ytd = sum(allIn.filter((r) => r.d.slice(0, 4) === cm.slice(0, 4)), (r) => r.amt);
  const e = ui.editE && D.led.find((r) => r.id === ui.editE);
  const [fill, setFill] = useState<{ id: number; at: number; vals: SrcInit } | null>(null);
  const delSrc = run(async (id) => {
    if (!confirm('Remove this source? Earning you already recorded from it stays.')) return;
    await api('DELETE', `/ws/${W.id}/osrc/${id}`);
    await load();
  });
  const dif = (a: number, p: number) => <td className={a - p < 0 ? 'neg' : ''}>{a - p > 0 ? '+' : a - p < 0 ? '−' : ''}{f(Math.abs(a - p))}</td>;
  return (
    <>
      <CashMath />
      <div className="stats">
        <Tile l="Money in this month, planned" v={mv.predIn} s="returns, profit, income" />
        <Tile l="Money in this month, recorded" v={mv.actIn} s="so far" ratio={mv.predIn > 0 ? mv.actIn / mv.predIn : null} />
        <Tile l="Last 3 months" v={last3} s="recorded" />
        <Tile l="This year" v={ytd} s="recorded" />
      </div>
      <div className="side2">
        <div>
          <div className="c"><b>{e ? 'Edit money in' : 'Add money in'}</b><MoneyInForm key={'e' + (ui.editE || '') + ui.fk} p="e" e={e || null} /></div>
          <SourceForm key={fill ? fill.at : 'new'} init={fill ? fill.vals : null} /> {/* "Edit" on a source below fills the boxes */}
        </div>
        <div>
          <div className="c">
            <div className="hd"><b>Return and profit from investments</b><button className="g" onClick={() => goBd('over')}>Open Investments</button></div>
            <div className="g2"><div><small>Predicted</small><div className="n">{bdt(mv.predApps)}</div></div><div><small>Received</small><div className="n">{bdt(mv.actApps)}</div></div></div>
          </div>
          <div className="c"><b>Predicted and recorded by month</b><OtherChart /><small>Tap a month to see its sources below.</small></div>
          <div className="c w"><b>{mlabel(sel)}: by source</b>
            <table className="n"><tbody>
              <tr><th>Source</th><th>Predicted</th><th>Recorded</th><th>Difference</th></tr>
              {by.length ? by.map((x) => <tr key={x.name}><td>{x.name}</td><td>{f(x.pred)}</td><td>{f(x.act)}</td>{dif(x.act, x.pred)}</tr>) : <tr><td colSpan={4}>Nothing for this month</td></tr>}
            </tbody></table>
          </div>
          <div className="c w"><b>Sources</b>
            {S.length ? S.map((s) => (
              <div className="lr" key={s.id}>
                <div className="lt"><b>{s.name}</b><small>{f(s.monthly)} a month{s.from_m ? ' from ' + s.from_m : ''}{s.to_m ? ' to ' + s.to_m : ''}</small></div><span></span>
                <div style={{ whiteSpace: 'nowrap' }}>
                  <button className="g" onClick={() => setFill({ id: s.id, at: Date.now(), vals: { n: s.name, m: s.monthly ?? '', f: s.from_m || '', t: s.to_m || '' } })}>Edit</button> <button className="d" onClick={() => delSrc(s.id)}>Remove</button>
                </div>
              </div>
            )) : <p>No sources yet. Add the ones you expect money from every month. Until then the Settings share is used as an estimate.</p>}
          </div>
          <div className="c w"><b>All money in</b>
            <Paged id="earn" rows={allIn} empty={<p>Nothing recorded yet.</p>}>
              {(r) => (
                <LR key={r.id} pill={inLabel(r)} title={<>{r.cat.startsWith('Return:') || r.cat.startsWith('Profit') ? r.grp || '' : ''}{r.note ? (r.grp ? ' · ' : '') + r.note : ''}</>} small={r.d + (r.added_by ? ' · added by ' + r.added_by : '')} amt={r.amt}>
                  <button className="g" onClick={() => editRow('editE', r.id)}>Edit</button> <button className="d" onClick={() => delL(r.id)}>Delete</button>
                </LR>
              )}
            </Paged>
          </div>
        </div>
      </div>
    </>
  );
}
