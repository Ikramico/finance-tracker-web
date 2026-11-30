'use strict';
/* Settings, data tools (import, export, backup) and workspace deletion. */

function set() {
  const c = W.cfg, k = c.cost;
  const I = (id, label, v, type = 'text') => `<label>${label}<input id=${id} type=${type} ${type === 'number' ? 'step=any' : ''} value="${esc(v)}"></label>`;
  return `${importCard()}
<div class=c><b>Data: import, export, backup</b><br>
<small>Import reads your Finance_Tracker.xlsx (Daily, Ledger, Baseline and Setup sheets) or a JSON backup made here. You get a preview before anything is saved.</small><br>
<label>Choose file (.xlsx or .json)<input type=file accept=".xlsx,.json" onchange="pickFile(this)"></label>
<button class=g onclick=exportXlsx()>Download Excel</button> <button class=g onclick=exportJson()>Download backup (JSON)</button> <button class=g onclick=freezeBase()>Save current forecast as baseline</button></div>
<div class=c><b>Workspace settings</b>
<div class=form>${I('sn', 'Name', W.name)}${I('sa', 'Apps (comma separated)', c.apps.join(', '))}
${I('ss', 'Your share of app revenue, %', +(c.share * 100).toFixed(4), 'number')}${I('sl', 'Payout lag, months', c.lag, 'number')}
${I('sp', 'Investment-return pool, % of earning (rest is profit)', +(c.pool * 100).toFixed(4), 'number')}${I('sm', 'Who is "you" (must match a name below)', c.me)}
${I('si', 'Investors (comma separated)', c.investors.join(', '))}${I('sr', 'Profit partners, name:percent', c.partners.map((p) => p.join(':')).join(', '))}</div>
<b>Cash and plan</b>
<div class=form>${I('so', 'Cash in hand before the plan starts', c.open, 'number')}${I('sf', 'Count cash from this date (blank = everything)', c.cashFrom, 'date')}
${I('sps', 'Plan start month', c.planStart, 'month')}${I('spn', 'Plan length, months', c.planMonths, 'number')}
${I('sbd', 'Share of your total income that comes from these apps, %', +(c.bd * 100).toFixed(2), 'number')}${I('spb', 'Promo spend paid by investors (not charged to you)', c.promoBudget, 'number')}</div>
<b>Your monthly costs (forecast)</b>
<div class=form>${I('k1', 'Living', k.living, 'number')}${I('k2', 'Medical reserve', k.medical, 'number')}${I('k3', 'Agency running costs', k.agency, 'number')}${I('k4', 'DPS deposit', k.dps, 'number')}${I('k5', 'Other expense', k.other, 'number')}
${I('k6', 'Tour amount', k.tour, 'number')}${I('k7', 'Tour: first month number (1 = plan start)', k.tourStart, 'number')}${I('k8', 'Tour: repeat every N months', k.tourEvery, 'number')}</div>
<b>Forecast tuning</b>
<div class=form>${I('sc', 'Decay c (days)', c.c, 'number')}${I('sb', 'Decay exponent b', c.b, 'number')}${I('sk', 'Web promo: extra revenue per 1,000 spent', c.kw, 'number')}${I('su', 'Push promo: extra revenue per 1,000 spent', c.kp, 'number')}
${I('sre', 'Re-base on the last N real days', c.rebase, 'number')}${I('sfl', 'Lowest allowed adjustment factor', c.fmin, 'number')}${I('sfh', 'Highest allowed adjustment factor', c.fmax, 'number')}${I('spd', 'Days from promo spend to first extra revenue', c.promoDelay, 'number')}</div>
<small>Do not rename an app: its history is stored under the old name.</small><br>
<button onclick=saveSet()>Save</button> <button class=g onclick=delWs()>Delete workspace</button></div>`;
}

const saveSet = run(async () => {
  const g = (i) => $(i).value, L = (s) => s.split(',').map((x) => x.trim()).filter(Boolean), n = (i) => +g(i) || 0;
  const cfg = {
    apps: L(g('sa')), share: n('ss') / 100, lag: n('sl'), pool: n('sp') / 100, me: g('sm').trim(), investors: L(g('si')),
    partners: L(g('sr')).map((x) => { const [a, p] = x.split(':'); return [a.trim(), +p || 0]; }),
    open: n('so'), cashFrom: g('sf'), planStart: g('sps'), planMonths: Math.max(1, n('spn') || 13), bd: Math.min(1, Math.max(0.01, n('sbd') / 100)), promoBudget: n('spb'),
    cost: { living: n('k1'), medical: n('k2'), agency: n('k3'), dps: n('k4'), other: n('k5'), tour: n('k6'), tourStart: n('k7'), tourEvery: Math.max(1, n('k8') || 1) },
    c: n('sc'), b: n('sb'), kw: n('sk'), kp: n('su'), rebase: Math.max(1, n('sre') || 7), fmin: n('sfl') || 0.2, fmax: n('sfh') || 3, promoDelay: n('spd'),
  };
  await saveCfg(cfg, g('sn') || W.name);
  render();
});
const delWs = run(async () => {
  if (!confirm('Delete this workspace and ALL its data?')) return;
  await api('DELETE', '/ws/' + W.id);
  delete localStorage.w;
  boot();
});
