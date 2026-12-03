'use strict';
/* Monthly plan (can the cash cover the loans?) and predicted vs actual. */

let pvaMonth = '';

function plan() {
  const p = planCalc(), cm = mo(today());
  const lines = ['Living', 'Medical', 'Agency', 'Tour', 'DPS', 'Other'];
  const row = (label, fn, cls = '') => `<tr class="${cls}"><td>${label}${p.months.map((x) => '<td class="' + (fn(x) < 0 ? 'neg' : '') + '">' + f(fn(x))).join('')}</tr>`;
  return `<div class="hero ${p.ok ? '' : 'bad'}"><h2>${esc(p.verdict)}</h2><small>Months up to now use your real ledger numbers. Later months use the forecast and the monthly costs from Settings. Change the start month, number of months and costs in Settings.</small></div>
<div class=c><b>Cash balance by month</b><div class=ch><canvas id=c6></canvas></div></div>
<div class="c w"><b>Monthly plan (BDT)</b><table class="plan n"><tr><th>${''}${p.months.map((x) => `<th${x.m == cm ? ' style=color:var(--m)' : ''}>${x.m}`).join('')}</tr>
<tr class=sec><td>Money in${p.months.map(() => '<td>').join('')}</tr>
${row('From the investment pool', (x) => x.pool)}${row('From the profit', (x) => x.prof)}${row('Other income', (x) => x.oi)}${row('New loan cash kept', (x) => x.nl)}${row('Total money in', (x) => x.moneyIn, 'tot')}
<tr class=sec><td>Money out${p.months.map(() => '<td>').join('')}</tr>
${lines.map((l) => row(l, (x) => x.exp[l])).join('')}${row('Promo spend charged to you', (x) => x.promoCharge)}${row('Loan instalments', (x) => x.loans)}${row('Own money invested', (x) => x.own)}${row('Total money out', (x) => x.moneyOut, 'tot')}
${row('Left over (+) / short (−)', (x) => x.left, 'tot')}${row('Cash balance', (x) => x.run, 'tot')}</table></div>`;
}

function compare() {
  const cr = compareCalc().rows.filter((r) => r.hasBase || r.actual);
  if (!D.base.length)
    return `<div class=c><b>Predicted vs actual</b><p>No baseline forecast is saved yet. Import your Excel file (it carries the Baseline sheet), or save today's forecast as the baseline from Settings, and this table will compare it with what really happened.</p></div>`;
  const sel = cr.find((r) => r.m == pvaMonth) || cr.filter((r) => r.hasBase).slice(-1)[0] || cr[0];
  const v = (a, b) => (b == null || a == null ? '' : f(a - b));
  return `<div class="c w"><b>Predicted vs actual revenue</b><br><small>Only days where you entered an actual are compared, so a month in progress is fair.</small>
<table class=n><tr><th>Month<th>Days<th>Predicted<th>Actual<th>Variance<th>%<th>Earning predicted<th>Earning received<th>Variance</tr>
${cr.map((r) => `<tr style="cursor:pointer${sel && r.m == sel.m ? ';font-weight:700' : ''}" onclick="pvaMonth='${r.m}';render()"><td>${r.m}<td>${r.days}<td>${f(r.pred)}<td>${f(r.actual)}<td class="${r.actual - r.pred < 0 ? 'neg' : ''}">${v(r.actual, r.pred)}<td>${r.pred ? pct((r.actual - r.pred) / r.pred) : ''}<td>${r.ep == null ? '' : f(r.ep)}<td>${r.ea == null ? '' : f(r.ea)}<td>${r.ep == null || r.ea == null ? '' : v(r.ea, r.ep)}</tr>`).join('')}</table></div>
${sel ? `<div class="c w"><b>${sel.m} by app</b> <small>tap a month above to change</small><table class=n><tr><th>App<th>Predicted<th>Actual<th>Variance<th>%</tr>${sel.byApp.map((x) => `<tr><td>${esc(x.a)}<td>${f(x.p)}<td>${f(x.v)}<td class="${x.v - x.p < 0 ? 'neg' : ''}">${f(x.v - x.p)}<td>${x.p ? pct((x.v - x.p) / x.p) : ''}</tr>`).join('')}</table></div>` : ''}
<div class=c><b>Predicted vs actual by month</b><div class=ch><canvas id=c8></canvas></div></div>`;
}

function chartsPlan() {
  const p = planCalc();
  mk('c6', 'bar', { labels: p.months.map((x) => x.m), datasets: [{ label: 'Cash balance', data: p.months.map((x) => x.run), backgroundColor: p.months.map((x) => (x.run < 0 ? PAL[4] : PAL[0])), borderRadius: 4 }] },
    { plugins: { legend: { display: false } } });
}

function chartsPva() {
  const cr = compareCalc().rows.filter((r) => r.pred > 0);
  mk('c8', 'bar', { labels: cr.map((r) => r.m), datasets: [
    { label: 'Predicted', data: cr.map((r) => r.pred), backgroundColor: PAL[2], borderRadius: 4 },
    { label: 'Actual', data: cr.map((r) => r.actual), backgroundColor: PAL[0], borderRadius: 4 }] });
}
