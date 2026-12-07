import { useState } from 'react';
import { W } from '../lib/state.js';
import { run, saveCfg } from '../lib/actions.js';
import { f } from '../lib/core.js';
import { go } from '../lib/nav.js';
import { readImportFile, runImport, exportXlsx, exportJson, freezeBase } from '../lib/excel.js';

// Settings: data tools (import, export, backup), cash plan and forecast tuning.
function ImportCard({ imp, onCancel, onDone }) {
  const [replace, setReplace] = useState(true), [useCfg, setUseCfg] = useState(true);
  const by = {};
  imp.led.forEach((r) => {
    const k = r.cat.replace(/: .*/, '');
    by[k] = by[k] || [0, 0];
    by[k][0]++;
    by[k][1] += r.amt;
  });
  const go2 = run(async () => {
    if (replace && !confirm('This replaces all daily, ledger and baseline data in "' + W.name + '". Continue?')) return;
    await runImport(imp, replace, useCfg);
    onDone();
  });
  return (
    <div className="c" style={{ borderColor: 'var(--g)' }}><b>Ready to import</b>
      <p>{imp.daily.length} daily rows, {imp.led.length} ledger entries, {imp.base.length} baseline forecast rows{imp.apps.length ? ', apps: ' + imp.apps.join(', ') : ''}.</p>
      <div className="w"><table className="n"><tbody>
        <tr><th>Ledger type</th><th>Entries</th><th>Amount</th></tr>
        {Object.entries(by).map(([k, v]) => <tr key={k}><td>{k}</td><td>{v[0]}</td><td>{f(v[1])}</td></tr>)}
      </tbody></table></div>
      {imp.skipped.length ? <><small>{imp.skipped.length} rows were left out ({[...new Set(imp.skipped.map((s) => s.why))].join('; ')}).</small><br /></> : null}
      {imp.warnings.map((w, i) => <p key={i} className="neg">{w}</p>)}
      <label className="ck"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Replace everything in this workspace (untick to add to it; ledger entries would double if already imported)</label>
      <label className="ck"><input type="checkbox" checked={useCfg} onChange={(e) => setUseCfg(e.target.checked)} /> Also apply the settings from the file (apps and their people, shares, costs, loans, plan start)</label>
      <button onClick={go2}>Import now</button> <button className="g" onClick={onCancel}>Cancel</button>
    </div>
  );
}

export default function Settings() {
  const c = W.cfg, [imp, setImp] = useState(null);
  const [s, setS] = useState({ so: c.open, sf: c.cashFrom, sps: c.planStart, spn: c.planMonths, sbd: +(c.bd * 100).toFixed(2), spb: c.promoBudget, spl: c.promoLead, sc: c.c, sb: c.b, sk: c.kw, su: c.kp, sre: c.rebase, sfl: c.fmin, sfh: c.fmax, spd: c.promoDelay, auto: c.auto !== false });
  const u = (k) => (e) => setS((o) => ({ ...o, [k]: e.target.value }));
  const I = (k, label, type = 'text', hint = '') => <label>{label}<input type={type} step={type === 'number' ? 'any' : undefined} value={s[k] ?? ''} onChange={u(k)} />{hint ? <small>{hint}</small> : null}</label>;
  const pick = run(async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setImp(await readImportFile(file));
    e.target.value = '';
  });
  const save = run(async () => {
    const n = (k) => +s[k] || 0;
    await saveCfg({
      open: n('so'), cashFrom: s.sf || '', planStart: s.sps || '', planMonths: Math.max(1, n('spn') || 13), bd: Math.min(1, Math.max(0.01, n('sbd') / 100)), promoBudget: n('spb'), promoLead: Math.max(0, Math.round(n('spl'))),
      c: n('sc'), b: n('sb'), kw: n('sk'), kp: n('su'), rebase: Math.max(1, n('sre') || 7), fmin: n('sfl') || 0.2, fmax: n('sfh') || 3, promoDelay: n('spd'), auto: s.auto,
    });
  });
  return (
    <>
      {imp ? <ImportCard imp={imp} onCancel={() => setImp(null)} onDone={() => setImp(null)} /> : null}
      <div className="c"><b>Data</b>
        <p><small>Import reads your Finance_Tracker.xlsx (Daily, Ledger, Baseline and Setup sheets) or a JSON backup made here. You see a preview before anything is saved.</small></p>
        <div className="form"><label>Choose a file (.xlsx or .json)<input type="file" accept=".xlsx,.json" onChange={pick} style={{ height: 'auto', padding: 6 }} /></label></div>
        <button className="g" onClick={exportXlsx}>Download Excel</button> <button className="g" onClick={exportJson}>Download backup (JSON)</button> <button className="g" onClick={freezeBase}>Save current forecast as baseline</button>
      </div>
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div className="cols">
          <div className="c"><b>Cash and plan</b>
            <p><small>You are “{c.me}” in the investor lists. Platform share, payout lag and the investment pool are set per group on the Apps tab.</small></p>
            <div className="form">
              {I('so', 'Cash in hand before the plan starts', 'number')}
              {I('sf', 'Count cash from this date', 'date', 'Leave blank to count everything')}
              {I('sps', 'Plan start month', 'month', 'Blank = this month')}
              {I('spn', 'Plan length, months', 'number')}
              {I('sbd', 'Share of your total income that comes from these apps, %', 'number', 'The rest is estimated as other income')}
              {I('spb', 'Extra promo money not in the ledger', 'number', 'Investor money in the ledger already pays for promo. Add here only money that is not recorded there (usually 0)')}
              {I('spl', 'Promotion is paid this many months before it runs', 'number', '1 = last month’s money pays for this month’s promo')}
            </div>
          </div>
          <div className="c"><b>Monthly costs</b><p><small>Expense categories and their budgets now live on the Expense tab.</small></p><button className="g" type="button" onClick={() => go('exp')}>Open Expense</button></div>
          <div className="c"><b>Forecast tuning</b>
            <label className="chk"><input type="checkbox" checked={s.auto} onChange={(e) => setS((o) => ({ ...o, auto: e.target.checked }))} /> Tune decay and promo effect from my recorded days (the numbers below are the starting point)</label>
            <div className="form">
              {I('sc', 'Decay age c, days', 'number')}{I('sb', 'Decay exponent b', 'number')}
              {I('sk', 'Web promo: extra revenue per 1,000 spent', 'number')}{I('su', 'Push promo: extra revenue per 1,000 spent', 'number')}
              {I('sre', 'Re-base on the last N real days', 'number')}{I('sfl', 'Lowest adjustment factor', 'number')}
              {I('sfh', 'Highest adjustment factor', 'number')}{I('spd', 'Days from promo spend to first extra revenue', 'number')}
            </div>
          </div>
        </div>
        <div className="savebar"><button type="submit">Save settings</button></div>
      </form>
    </>
  );
}
