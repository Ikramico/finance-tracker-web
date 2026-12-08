import { useState } from 'react';
import { W, ME, SHARED, logout } from '../lib/state.js';
import { api, run, saveCfg, saveGroupCfg, joinCode } from '../lib/actions.js';
import { LIMITS, limits, planName } from '../lib/plan.js';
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

// Your plan, what it includes, and joining something that was shared with you.
function AccountCard() {
  const [code, setCode] = useState(''), [pw, setPw] = useState(''), pn = planName(), L = limits();
  const del = run(async () => {
    if (!confirm('Delete your account and all your personal data? This cannot be undone.')) return;
    await api('DELETE', '/me', { pw });
    logout();
  });
  return (
    <div className="cols">
      <div className="c"><b>Your plan</b> <span className="tag">{L.name}</span>
        <p><small>Signed in as {ME.u}.{ME.planUntil ? ' Current until ' + new Date(ME.planUntil).toLocaleDateString('en-GB') + '.' : ''}</small></p>
        <table className="n"><tbody>
          <tr><th></th>{Object.entries(LIMITS).map(([k, v]) => <th key={k}>{v.name}{k === pn ? ' (yours)' : ''}</th>)}</tr>
          <tr><td>Predicts ahead</td>{Object.values(LIMITS).map((v, i) => <td key={i}>{v.months} months</td>)}</tr>
          <tr><td>Expense suggestions</td>{Object.values(LIMITS).map((v, i) => <td key={i}>{v.suggestions ? 'Yes' : 'No'}</td>)}</tr>
          <tr><td>Sharing groups and books</td>{Object.values(LIMITS).map((v, i) => <td key={i}>Yes</td>)}</tr>
        </tbody></table>
        {pn === 'free' ? <p><small>Pro subscriptions open soon. Until then everything in Free works without limits on the data you record.</small></p> : null}
      </div>
      <div className="c"><b>Join a shared group or book</b>
        <p><small>Someone sent you an invite code? Enter it here. It adds their group or Agency book to your account.</small></p>
        <div className="form"><label>Invite code<input value={code} autoCapitalize="characters" onChange={(e) => setCode(e.target.value)} /></label></div>
        <button onClick={async () => { if (await joinCode(code)) setCode(''); }}>Join</button>
      </div>
      <div className="c"><b>Delete my account</b>
        <p><small>Removes your personal data and your access to shared groups. If you own a shared group or Agency book, delete it or hand it over first.</small></p>
        <div className="form"><label>Password<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} /></label></div>
        <button className="d" onClick={del}>Delete account</button>
      </div>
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
    const params = { c: n('sc'), b: n('sb'), kw: n('sk'), kp: n('su'), rebase: Math.max(1, n('sre') || 7), fmin: n('sfl') || 0.2, fmax: n('sfh') || 3, promoDelay: n('spd'), auto: s.auto };
    // One forecast for everyone in a shared group: its owner sets the forecast tuning there.
    if (W.cfg.paramsFrom) {
      const gname = Object.keys(W.cfg.groups).find((g) => W.cfg.groups[g].shared === W.cfg.paramsFrom);
      if (W.cfg.groups[gname].owner) await saveGroupCfg(gname, (x) => { x.params = { ...(x.params || {}), ...params }; });
    }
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
      <AccountCard />
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div className="cols">
          <div className="c"><b>Cash and plan</b>
            <p><small>You are “{c.me}” in the investor lists. Platform share, payout lag and the investment pool are set per group on the Apps tab.</small></p>
            <div className="form">
              {I('so', 'Cash in hand before the plan starts', 'number', 'Your real cash on the plan start date. Money recorded after the “count cash from” date is added to it.')}
              {I('sf', 'Count cash from this date', 'date', 'Leave blank to count everything')}
              {I('sps', 'Plan start month', 'month', 'Blank = this month')}
              {I('spn', 'Plan length, months', 'number', 'Your plan shows up to ' + limits().months + ' months from today (' + limits().name + ' plan).')}
              {I('sbd', 'Share of your total income that comes from these apps, %', 'number', 'The rest is estimated as other income')}
              {I('spb', 'Promo money already paid by investors', 'number', 'Promo you type on Daily is charged to your cash, except this much that investors put in for it. Ledger investments are not used automatically.')}
              {I('spl', 'Promotion is paid this many months before it runs', 'number', '1 = last month’s money pays for this month’s promo')}
            </div>
          </div>
          <div className="c"><b>Monthly costs</b><p><small>Expense categories and their budgets now live on the Expense tab.</small></p><button className="g" type="button" onClick={() => go('exp')}>Open Expense</button></div>
          <div className="c"><b>Forecast tuning</b>
            {c.paramsFrom ? <p><small>These come from your shared group, so everyone in it sees the same forecast. Only its owner can change them.</small></p> : null}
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
