'use strict';
/* Settings: data tools (import, export, backup), cash plan, monthly costs and forecast tuning. */

function set() {
  const c = W.cfg, k = c.cost;
  const I = (id, label, v, type = 'text', hint = '') => `<label>${label}<input id=${id} type=${type} ${type === 'number' ? 'step=any' : ''} value="${esc(v)}">${hint ? '<small>' + hint + '</small>' : ''}</label>`;
  return `${importCard()}
<div class=c><b>Data</b>
<p><small>Import reads your Finance_Tracker.xlsx (Daily, Ledger, Baseline and Setup sheets) or a JSON backup made here. You see a preview before anything is saved.</small></p>
<div class=form><label>Choose a file (.xlsx or .json)<input type=file accept=".xlsx,.json" onchange="pickFile(this)" style=height:auto;padding:6px></label></div>
<button class=g onclick=exportXlsx()>Download Excel</button> <button class=g onclick=exportJson()>Download backup (JSON)</button> <button class=g onclick=freezeBase()>Save current forecast as baseline</button></div>
<form onsubmit="saveSet();return false">
<div class=cols>
<div class=c><b>Cash and plan</b><p><small>You are “${esc(c.me)}” in the investor lists. Platform share, payout lag and the investment pool are set per group on the Apps tab.</small></p>
<div class=form>${I('so', 'Cash in hand before the plan starts', c.open, 'number')}${I('sf', 'Count cash from this date', c.cashFrom, 'date', 'Leave blank to count everything')}
${I('sps', 'Plan start month', c.planStart, 'month', 'Blank = this month')}${I('spn', 'Plan length, months', c.planMonths, 'number')}
${I('sbd', 'Share of your total income that comes from these apps, %', +(c.bd * 100).toFixed(2), 'number', 'The rest is estimated as other income')}${I('spb', 'Promo spend paid by investors', c.promoBudget, 'number', 'Promo above this is charged to your cash')}</div></div>
<div class=c><b>Your monthly costs, used for months without entries</b>
<div class=form>${I('k1', 'Living', k.living, 'number')}${I('k2', 'Medical reserve', k.medical, 'number')}${I('k3', 'Agency running costs', k.agency, 'number')}${I('k4', 'DPS deposit', k.dps, 'number')}${I('k5', 'Other expense', k.other, 'number')}
${I('k6', 'Tour amount', k.tour, 'number')}${I('k7', 'Tour: first month number', k.tourStart, 'number', '1 = the plan start month')}${I('k8', 'Tour: repeat every N months', k.tourEvery, 'number')}</div></div>
<div class=c><b>Forecast tuning</b>
<div class=form>${I('sc', 'Decay age c, days', c.c, 'number')}${I('sb', 'Decay exponent b', c.b, 'number')}${I('sk', 'Web promo: extra revenue per 1,000 spent', c.kw, 'number')}${I('su', 'Push promo: extra revenue per 1,000 spent', c.kp, 'number')}
${I('sre', 'Re-base on the last N real days', c.rebase, 'number')}${I('sfl', 'Lowest adjustment factor', c.fmin, 'number')}${I('sfh', 'Highest adjustment factor', c.fmax, 'number')}${I('spd', 'Days from promo spend to first extra revenue', c.promoDelay, 'number')}</div></div>
</div>
<button type=submit>Save settings</button></form>`;
}

const saveSet = run(async () => {
  const g = (i) => $(i).value, n = (i) => +g(i) || 0;
  await saveCfg({
    open: n('so'), cashFrom: g('sf'), planStart: g('sps'), planMonths: Math.max(1, n('spn') || 13), bd: Math.min(1, Math.max(0.01, n('sbd') / 100)), promoBudget: n('spb'),
    cost: { living: n('k1'), medical: n('k2'), agency: n('k3'), dps: n('k4'), other: n('k5'), tour: n('k6'), tourStart: n('k7'), tourEvery: Math.max(1, n('k8') || 1) },
    c: n('sc'), b: n('sb'), kw: n('sk'), kp: n('su'), rebase: Math.max(1, n('sre') || 7), fmin: n('sfl') || 0.2, fmax: n('sfh') || 3, promoDelay: n('spd'),
  });
  render();
});
