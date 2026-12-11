import type { DailyRow } from '../../lib/types';
import { useState } from 'react';
import { D, W, ui, setUI } from '../../lib/state';
import { api, run, load, wsOfApp, canWriteApp } from '../../lib/actions';
import { f, sum, mo, nextM } from '../../lib/core';
import { forecastEngine } from '../../lib/calc';

// Daily entry: revenue and promo spend per app, with month-to-date totals.
export default function Daily() {
  const dd = ui.dd;
  const mtd = (a: string | null, d: string): number => sum(D.daily.filter((r) => (!a || r.app === a) && r.rev != null && mo(r.d) === mo(d) && r.d <= d), (r) => r.rev ?? 0);
  const days = [...new Set(D.daily.filter((r) => r.rev != null && mo(r.d) === mo(dd)).map((r) => r.d))].sort();
  const day = sum(D.daily.filter((r) => r.d === dd && r.rev != null), (r) => r.rev ?? 0);
  const fa = forecastEngine().fa;
  return (
    <div className="split">
      <div className="c">
        <div className="hd">
          <b>Daily entry</b>
          <span className="seg">
            <button onClick={() => setUI({ dd: nextM(mo(dd), -1) + '-01' })}>Previous month</button>
            <button onClick={() => setUI({ dd: nextM(mo(dd), 1) + '-01' })}>Next month</button>
          </span>
        </div>
        <input type="date" value={dd} onChange={(e) => setUI({ dd: e.target.value || dd })} /> <small>Month to date counts from the 1st of {mo(dd)} up to {dd}.</small>
        <DayEntry key={dd} dd={dd} fa={fa} mtd={mtd} day={day} />
      </div>
      <div className="c w">
        <b>{mo(dd)}: daily log</b><br /><small>Select a row to open that day.</small>
        <table className="n"><tbody>
          <tr><th>Date</th><th>Revenue</th><th>Cumulative</th></tr>
          {days.map((d) => (
            <tr key={d} style={{ cursor: 'pointer', ...(d === dd ? { fontWeight: 700 } : {}) }} onClick={() => setUI({ dd: d })}>
              <td>{d}</td><td>{f(sum(D.daily.filter((r) => r.d === d), (r) => r.rev || 0))}</td><td>{f(mtd(null, d))}</td>
            </tr>
          ))}
          {days.length ? null : <tr><td colSpan={3}>No entries this month</td></tr>}
        </tbody></table>
      </div>
    </div>
  );
}

// The boxes for one day. A new key (another day) starts them from what is saved for that day.
function DayEntry({ dd, fa, mtd, day }: { dd: string; fa: Record<string, Record<string, number>>; mtd: (a: string | null, d: string) => number; day: number }) {
  const rec = (a: string): Partial<DailyRow> => D.daily.find((r) => r.d === dd && r.app === a) || {};
  type Cell3 = { r: number | string; w: number | string; p: number | string };
  const [v, setV] = useState<Cell3[]>(() => W.cfg.apps.map((a) => { const r = rec(a); return { r: r.rev ?? '', w: r.web ?? '', p: r.push ?? '' }; }));
  const set = (i: number, k: keyof Cell3, val: string): void => setV((all) => all.map((x, j) => (j === i ? { ...x, [k]: val } : x)));
  const save = run(async () => {
    for (const [i, a] of W.cfg.apps.entries()) {
      const x = v[i];
      if (x.r === '' && x.w === '' && x.p === '' && !D.daily.some((r) => r.d === dd && r.app === a)) continue;
      if (!canWriteApp(a)) continue;
      await api('PUT', `/ws/${wsOfApp(a)}/daily`, { d: dd, app: a, rev: x.r, web: x.w, push: x.p });
    }
    await load();
    setUI({});
  });
  const box = (i: number, k: keyof Cell3) => <td><input type="number" step="any" style={{ width: 90 }} disabled={!canWriteApp(W.cfg.apps[i])} value={v[i] ? v[i]![k] : ''} onChange={(e) => set(i, k, e.target.value)} /></td>;
  return (
    <>
      <div className="w">
        <table className="n"><tbody>
          <tr><th>App</th><th>Revenue</th><th>Web promo spend</th><th>Push promo spend</th><th>Forecast</th><th>Month to date</th></tr>
          {W.cfg.apps.map((a, i) => {
            const fv = fa[a] && fa[a][dd];
            return <tr key={a}><td>{a}{W.cfg.groups[W.cfg.appGroup[a]].shared ? <> <span className="tag">{canWriteApp(a) ? 'shared' : 'view only'}</span></> : null}</td>{box(i, 'r')}{box(i, 'w')}{box(i, 'p')}<td>{fv == null ? '' : f(fv)}</td><td>{f(mtd(a, dd))}</td></tr>;
          })}
          <tr style={{ fontWeight: 700 }}><td>Total</td><td>{f(day)}</td><td></td><td></td><td></td><td>{f(mtd(null, dd))}</td></tr>
        </tbody></table>
      </div>
      <br />
      <button onClick={save}>Save day</button> <small>Clear all three boxes of an app and save to remove that day’s entry.</small>
    </>
  );
}
