'use strict';
/* Forecast tab: daily revenue by app (real days and forecast days), a chart, and monthly totals per app. */

let fcApp = '', fcDays = 30;

function forecast() {
  const c = W.cfg, E = forecastEngine(), t = today();
  const has = c.apps.filter((a) => E.fa[a] || D.daily.some((r) => r.app == a && r.rev != null));
  if (!has.length) return `<div class=c><h3>No forecast yet</h3><p>Enter real revenue for at least one app on the Daily tab. The forecast starts from your last real days.</p><button onclick="go('daily')">Go to Daily</button></div>`;
  const days = [];
  for (let i = -7; i <= fcDays; i++) days.push(add(t, i));
  const act = new Map(D.daily.filter((r) => r.rev != null).map((r) => [r.d + '|' + r.app, r.rev]));
  const cell = (a, d) => (act.has(d + '|' + a) ? { v: act.get(d + '|' + a), real: true } : E.fa[a] && E.fa[a][d] != null ? { v: E.fa[a][d] } : null);
  const shown = fcApp ? [fcApp] : has;
  const show = (x) => (x ? `<span style="${x.real ? '' : 'color:var(--a);font-style:italic'}">${f(x.v)}</span>` : '<small>·</small>');
  const rowTotal = (d) => sum(shown, (a) => (cell(a, d) || { v: 0 }).v);
  const months = [...new Set(shown.flatMap((a) => Object.keys(E.ga[a] || {})))].sort();
  const mv = (a, m) => (E.ga[a] && E.ga[a][m]) || 0;
  return `<div class=c><div class=hd><span><label style="flex-direction:row;align-items:center;gap:8px">App <select onchange="fcApp=this.value;render()"><option value="">All apps</option>${has.map((a) => `<option${fcApp == a ? ' selected' : ''}>${esc(a)}</option>`).join('')}</select></label></span>
<span class=seg>${[14, 30, 60, 90].map((n) => `<button class="${fcDays == n ? 'on' : ''}" onclick="fcDays=${n};render()">Next ${n} days</button>`).join('')}</span></div>
<div class="ch tall"><canvas id=c11></canvas></div>
<small>Solid numbers are real days you entered. <span style="color:var(--a);font-style:italic">Amber italics</span> are forecast. A dot means no real entry and no forecast for that day. The forecast starts from each app's last real days, follows your baseline curve and adds the boost from promo spend.</small></div>
<div class="c w"><b>Daily revenue by app (BDT)</b>
<table class=n><tr><th>Date${shown.map((a) => '<th>' + esc(a)).join('')}<th>Total</tr>${days.map((d) => `<tr${d == t ? ' style=font-weight:650;background:var(--g2)' : ''}><td class=dt>${d}${d == t ? ' <span class=tag>today</span>' : ''}${shown.map((a) => '<td>' + show(cell(a, d))).join('')}<td>${f(rowTotal(d))}</tr>`).join('')}</table></div>
<div class="c w"><b>Monthly revenue by app (BDT)</b><br><small>Real days plus forecast for the rest of each month.</small>
<table class=n><tr><th>Month${shown.map((a) => '<th>' + esc(a)).join('')}<th>Total</tr>${months.map((m) => `<tr><td>${m}${shown.map((a) => '<td>' + f(mv(a, m))).join('')}<td>${f(sum(shown, (a) => mv(a, m)))}</tr>`).join('')}</table></div>`;
}

function chartsForecast() {
  const c = W.cfg, E = forecastEngine(), t = today(), days = [];
  for (let i = -7; i <= fcDays; i++) days.push(add(t, i));
  const act = new Map(D.daily.filter((r) => r.rev != null).map((r) => [r.d + '|' + r.app, r.rev]));
  const val = (a, d) => (act.has(d + '|' + a) ? act.get(d + '|' + a) : E.fa[a] && E.fa[a][d] != null ? E.fa[a][d] : null);
  const labels = days.map((d) => d.slice(5));
  if (fcApp) {
    mk('c11', 'line', { labels, datasets: [
      { label: 'Real', data: days.map((d) => (act.has(d + '|' + fcApp) ? act.get(d + '|' + fcApp) : null)), borderColor: PAL[0], backgroundColor: 'rgba(10,107,78,.12)', fill: true, spanGaps: true, tension: 0.25, pointRadius: 3 },
      { label: 'Forecast', data: days.map((d) => (E.fa[fcApp] && E.fa[fcApp][d] != null ? E.fa[fcApp][d] : null)), borderColor: PAL[2], borderDash: [6, 4], spanGaps: true, tension: 0.3, pointRadius: 0 }] },
    { scales: { y: { beginAtZero: true } } });
  } else {
    mk('c11', 'bar', { labels, datasets: c.apps.map((a, i) => ({ label: a, data: days.map((d) => val(a, d)), backgroundColor: PAL[i % 8] })) },
      { scales: { x: { stacked: true, ticks: { maxTicksLimit: 12 } }, y: { stacked: true } } });
  }
}
