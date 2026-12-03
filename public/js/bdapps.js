'use strict';
/* BDApps tab: everything about the app income, in sub-tabs like the Agency tab.
   Overview, Daily entry, Forecast, Promotion, Apps and their people, Investments, Predicted vs actual. */

let bdTab = 'over';
const BDTABS = [['over', 'Overview'], ['daily', 'Daily'], ['fc', 'Forecast'], ['promo', 'Promotion'], ['apps', 'Apps'], ['invest', 'Investments'], ['pva', 'Predicted vs actual']];
const goBd = (s) => {
  bdTab = s;
  go('bd');
};

function bdapps() {
  const body = { over: bdOver, daily, fc: forecast, promo, apps, invest, pva: compare }[bdTab]();
  return `<div class=pills>${BDTABS.map(([k, v]) => `<button class="${bdTab == k ? 'on' : ''}" onclick="bdTab='${k}';render()">${v}</button>`).join('')}</div>${body}`;
}

// Key numbers and the two main charts. Used here and in the BDApps section of the main dashboard.
function bdSummary() {
  const k = calc(), t = today(), cm = mo(t), cur = k.rows.find((r) => r.m == cm) || { earn: 0, pm: 0, fm: 0, act: false };
  const rev30 = sum(Object.entries(k.gdA).filter(([d]) => d > add(t, -30) && d <= t), ([, v]) => v);
  const mtd = sum(D.daily.filter((r) => r.rev != null && mo(r.d) == cm), (r) => r.rev);
  return `<div class=stats>${tile('Revenue, last 30 days', rev30, 'all apps')}${tile('Revenue this month', mtd, 'recorded days so far')}${tile('Platform earning this month', cur.earn, cur.act ? 'recorded' : 'estimated')}${tile('Your share this month', cur.pm + cur.fm, 'investment return + profit')}${tile('Still to recover', k.outstanding, 'all investors')}</div>
<div class=split><div class=c><div class=hd><b>Daily revenue: actual and forecast</b><span class=seg>${[14, 30, 60].map((n) => `<button class="${rng == n ? 'on' : ''}" onclick="rng=${n};render()">±${n} days</button>`).join('')}</span></div><div class="ch tall"><canvas id=c1></canvas></div></div>
<div class=c><b>Your share by group</b><div class="ch tall"><canvas id=c2></canvas></div></div></div>`;
}

function bdOver() {
  if (!D.daily.length)
    return `<div class=c><h3>No app revenue yet</h3><p>Enter the first day of revenue for your apps, or bring in your Excel file from Settings.</p><button onclick="goBd('daily')">Enter daily revenue</button> <button class=g onclick="go('set')">Import from Excel</button></div>`;
  const k = calc(), gn = groupNames(), cm = mo(today());
  return `${bdSummary()}
<div class=cols><div class=c><b>Revenue by app, last 30 days</b><div class=ch><canvas id=c3></canvas></div></div></div>
<div class="c w" style=margin-top:16px><b>Monthly forecast (BDT)</b><br><small>Earning is the revenue of earlier months times the platform share (set per group on the Apps tab). Earning you record in the ledger replaces the estimate (*).</small>
<table class=n><tr><th>Month<th>Revenue<th>Earning<th>Your share${gn.length > 1 ? gn.map((g) => '<th>' + esc(g)).join('') : ''}</tr>${k.rows.map((r) => `<tr${r.m == cm ? ' style=font-weight:650' : ''}><td>${r.m}<td>${f(r.gross)}<td>${f(r.earn)}${r.act ? '*' : ''}<td>${f(r.pm + r.fm)}${gn.length > 1 ? gn.map((g) => '<td>' + f(r.by[g].earn)).join('') : ''}</tr>`).join('')}</table></div>`;
}

function chartsBdRevenue() {
  const k = calc(), t = today(), cm = mo(t), days = [];
  for (let i = -rng; i <= rng; i++) days.push(add(t, i));
  mk('c1', 'line', {
    labels: days.map((d) => d.slice(5)),
    datasets: [
      { label: 'Actual', data: days.map((d) => k.gdA[d] ?? null), borderColor: PAL[0], backgroundColor: 'rgba(10,107,78,.12)', fill: true, spanGaps: true, tension: 0.25, pointRadius: 3, pointBackgroundColor: PAL[0] },
      { label: 'Forecast', data: days.map((d) => (k.gdA[d] == null ? k.gdF[d] ?? null : null)), borderColor: PAL[2], borderDash: [6, 4], tension: 0.3, pointRadius: 0, spanGaps: true },
    ],
  }, { interaction: { mode: 'index', intersect: false }, scales: { x: { ticks: { maxTicksLimit: 8 } }, y: { beginAtZero: true } } });

  const rs = k.rows.filter((r) => r.m >= nextM(cm, -3) && r.m <= nextM(cm, 6));
  mk('c2', 'bar', { labels: rs.map((r) => r.m), datasets: groupNames().map((g, i) => ({ label: g, data: rs.map((r) => r.by[g].pm + r.by[g].fm), backgroundColor: PAL[i % 8], borderRadius: 4 })) },
    { scales: { x: { stacked: true }, y: { stacked: true } } });

  const by = {};
  D.daily.filter((r) => r.rev != null && r.d > add(t, -30) && r.d <= t).forEach((r) => (by[r.app] = (by[r.app] || 0) + r.rev));
  mk('c3', 'doughnut', { labels: Object.keys(by), datasets: [{ data: Object.values(by), backgroundColor: PAL, borderWidth: 0 }] }, { cutout: '62%' });
}

function chartsBd() {
  if (bdTab === 'over') chartsBdRevenue();
  else if (bdTab === 'fc') chartsForecast();
  else if (bdTab === 'promo') chartsPromo();
  else if (bdTab === 'invest') chartsInvest();
  else if (bdTab === 'pva') chartsPva();
}
