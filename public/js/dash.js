'use strict';
/* Dashboard: key numbers, charts and the monthly forecast. */

let rng = 30;

function dash() {
  if (!D.daily.length && !D.led.length) {
    return `<div class=c><h3>Welcome</h3><p>This workspace is empty. Add your first daily revenue, or import your Excel file from Settings.</p>
<button onclick="tab='daily';render()">Go to Daily entry</button> <button class=g onclick="tab='set';render()">Import from Excel</button></div>`;
  }
  const k = calc(), c = W.cfg, t = today(), cm = mo(t), cur = k.rows.find((r) => r.m == cm) || { earn: 0 };
  const rev30 = sum(Object.entries(k.gdA).filter(([d]) => d > add(t, -30) && d <= t), ([, v]) => v);
  const rec = sum(Object.values(k.iv), (x) => x.o), owed = sum(loanInfo(), (x) => x.owed), pl = planCalc();
  const kp = (l, v, s) => `<div class=kpi><small>${l}</small><div class="n ${v < 0 ? 'neg' : ''}">৳${f(v)}</div><small>${s}</small></div>`;
  return `<div class="c verdict ${pl.ok ? 'ok' : 'bad'}"><b>${esc(pl.verdict)}</b> <a href=# onclick="tab='plan';render();return false">see plan</a></div>
<div class=kpis>${kp('Cash balance', k.cash, 'your money in − out')}${kp('Revenue, last 30 days', rev30, 'all apps')}${kp('Earning this month', cur.earn, cur.act ? 'recorded' : 'estimated')}${kp('Still to recover', rec, 'all investors')}${kp('Loans still owed', owed, 'all loans')}</div>
<div class=c><div class=hd><b>Daily revenue: actual and forecast</b><span class=seg>${[14, 30, 60].map((n) => `<button class="${rng == n ? 'on' : ''}" onclick="rng=${n};render()">±${n}d</button>`).join('')}</span></div><div class=ch><canvas id=c1></canvas></div></div>
<div class=cols><div class=c><b>Monthly earning split</b><div class=ch><canvas id=c2></canvas></div></div><div class=c><b>Cash in vs out</b><div class=ch><canvas id=c5></canvas></div></div></div>
<div class=cols><div class=c><b>Revenue by app (30 days)</b><div class=ch><canvas id=c3></canvas></div></div><div class=c><b>Spending (30 days)</b><div class=ch><canvas id=c4></canvas></div></div></div>
<div class="c w"><b>Monthly forecast (BDT)</b><br><small>Earning = revenue of ${c.lag} month(s) earlier × ${+(c.share * 100).toFixed(2)}%. Earning you record in the ledger replaces the estimate (*).</small>
<table><tr><th>Month<th>Revenue<th>Earning${k.people.map((p) => '<th>' + esc(p)).join('')}</tr>${k.rows.map((r) => `<tr${r.m == cm ? ' style=font-weight:700' : ''}><td>${r.m}<td>${f(r.gross)}<td>${f(r.earn)}${r.act ? '*' : ''}${k.people.map((p) => '<td>' + f(r.sh[p])).join('')}</tr>`).join('')}</table></div>`;
}

function chartsDash() {
  const k = calc(), t = today(), cm = mo(t), me = W.cfg.me, days = [];
  for (let i = -rng; i <= rng; i++) days.push(add(t, i));
  mk('c1', 'line', {
    labels: days.map((d) => d.slice(5)),
    datasets: [
      { label: 'Actual', data: days.map((d) => k.gdA[d] ?? null), borderColor: PAL[0], backgroundColor: 'rgba(15,118,110,.14)', fill: true, tension: 0.3, pointRadius: 0 },
      { label: 'Forecast', data: days.map((d) => (k.gdA[d] == null ? k.gdF[d] ?? null : null)), borderColor: PAL[2], borderDash: [6, 4], tension: 0.3, pointRadius: 0 },
    ],
  }, { interaction: { mode: 'index', intersect: false }, scales: { x: { ticks: { maxTicksLimit: 8 } }, y: { beginAtZero: true } } });

  const rs = k.rows.filter((r) => r.m >= nextM(cm, -3) && r.m <= nextM(cm, 6));
  mk('c2', 'bar', { labels: rs.map((r) => r.m), datasets: k.people.map((p, i) => ({ label: p, data: rs.map((r) => r.sh[p]), backgroundColor: PAL[i % 8], borderRadius: 4 })) },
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
