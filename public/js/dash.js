'use strict';
/* Dashboard: key numbers, charts and the monthly forecast. */

let rng = 30;

const fmtK = (v) => (v < 0 ? '−' : '') + (Math.abs(v) >= 1000 ? (Math.abs(v) / 1000).toFixed(Math.abs(v) >= 100000 ? 0 : 1) + 'k' : f(Math.abs(v)));

function dash() {
  if (!D.daily.length && !D.led.length) {
    return `<div class=c><h3>Start here</h3><p>Nothing is recorded yet. Enter the first day of revenue, or bring in your Excel file.</p>
<button onclick="tab='daily';render()">Enter daily revenue</button> <button class=g onclick="tab='set';render()">Import from Excel</button></div>`;
  }
  const k = calc(), gn = groupNames(), t = today(), cm = mo(t), cur = k.rows.find((r) => r.m == cm) || { earn: 0 };
  const rev30 = sum(Object.entries(k.gdA).filter(([d]) => d > add(t, -30) && d <= t), ([, v]) => v);
  const owed = sum(loanInfo(), (x) => x.owed), pl = planCalc();
  const stat = (l, v, s) => `<div><small>${l}</small><div class="n ${v < 0 ? 'neg' : ''}">${bdt(v)}</div><small>${s}</small></div>`;
  const low = Math.min(...pl.months.map((x) => x.run));
  const lastM = mlabel(pl.months[pl.months.length - 1].m);
  const head = pl.ok ? `Cash covers every month through ${lastM}.` : `Cash runs short from ${mlabel(pl.firstNeg)}.`;
  const sub = pl.ok ? `Lowest balance in the plan: ${bdt(pl.low)}.` : `Extra money needed by ${lastM}: ${bdt(-pl.low)}.`;
  return `<div class="hero ${pl.ok ? '' : 'bad'}"><div class=hd><div><h2>${esc(head)}</h2><small>${esc(sub)} Months up to now use what you really recorded.</small></div><button class=g onclick="tab='plan';render()">Open the plan</button></div>
<div class=rw>${pl.months.map((x) => `<div class="rc ${x.run < 0 ? 'neg' : ''} ${x.run === low ? 'low' : ''}"><small>${mlabel(x.m, 1)}</small><b>${fmtK(x.run)}</b></div>`).join('')}</div></div>
<div class=stats>${stat('Cash balance', k.cash, 'your money in minus out')}${stat('Revenue, last 30 days', rev30, 'all apps')}${stat('Earning this month', cur.earn, cur.act ? 'recorded' : 'estimated')}${stat('Still to recover', k.outstanding, 'all investors')}${stat('Loans still owed', owed, 'all loans')}</div>
<div class=split><div class=c><div class=hd><b>Daily revenue: actual and forecast</b><span class=seg>${[14, 30, 60].map((n) => `<button class="${rng == n ? 'on' : ''}" onclick="rng=${n};render()">±${n} days</button>`).join('')}</span></div><div class="ch tall"><canvas id=c1></canvas></div></div>
<div class=c><b>Your share by group</b><div class="ch tall"><canvas id=c2></canvas></div></div></div>
<div class=cols><div class=c><b>Cash in and out</b><div class=ch><canvas id=c5></canvas></div></div><div class=c><b>Revenue by app, last 30 days</b><div class=ch><canvas id=c3></canvas></div></div><div class=c><b>Spending, last 30 days</b><div class=ch><canvas id=c4></canvas></div></div></div>
<div class="c w" style=margin-top:16px><b>Monthly forecast (BDT)</b><br><small>Earning is the revenue of earlier months times the platform share (set per group on the Apps tab). Earning you record in the ledger replaces the estimate (*).</small>
<table class=n><tr><th>Month<th>Revenue<th>Earning<th>Your share${gn.length > 1 ? gn.map((g) => '<th>' + esc(g)).join('') : ''}</tr>${k.rows.map((r) => `<tr${r.m == cm ? ' style=font-weight:650' : ''}><td>${r.m}<td>${f(r.gross)}<td>${f(r.earn)}${r.act ? '*' : ''}<td>${f(r.pm + r.fm)}${gn.length > 1 ? gn.map((g) => '<td>' + f(r.by[g].earn)).join('') : ''}</tr>`).join('')}</table></div>`;
}

function chartsDash() {
  const k = calc(), t = today(), cm = mo(t), me = W.cfg.me, days = [];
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

  const isIn = (r) => /^(Other income|New loan)$/.test(r.cat) || r.cat == 'Return: ' + me || r.cat == 'Profit share: ' + me;
  const isOut = (r) => /^(Expense|Loan repayment)/.test(r.cat) || r.cat == 'Invest: ' + me;
  const ms = [...Array(6)].map((_, i) => nextM(cm, i - 5)), sm = (fn, m) => sum(D.led.filter((r) => fn(r) && mo(r.d) == m), (r) => r.amt);
  mk('c5', 'bar', { labels: ms, datasets: [
    { label: 'Money in', data: ms.map((m) => sm(isIn, m)), backgroundColor: PAL[0], borderRadius: 4 },
    { label: 'Money out', data: ms.map((m) => sm(isOut, m)), backgroundColor: PAL[4], borderRadius: 4 }] });

  const g = (rows, key, val) => {
    const o = {};
    rows.forEach((r) => (o[key(r)] = (o[key(r)] || 0) + val(r)));
    return o;
  };
  const pie = (o) => ({ labels: Object.keys(o), datasets: [{ data: Object.values(o), backgroundColor: PAL, borderWidth: 0 }] });
  mk('c3', 'doughnut', pie(g(D.daily.filter((r) => r.rev != null && r.d > add(t, -30) && r.d <= t), (r) => r.app, (r) => r.rev)), { cutout: '62%' });
  mk('c4', 'doughnut', pie(g(D.led.filter((r) => r.d > add(t, -30) && /^(Expense|Loan repayment)/.test(r.cat)), (r) => r.cat.replace('Expense: ', ''), (r) => r.amt)), { cutout: '62%' });
}
