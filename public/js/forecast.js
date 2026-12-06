'use strict';
/* Forecast tab: daily revenue by app (real days and forecast days) with month-to-date totals,
   a chart, monthly revenue by app with a running total, and promo spend against the extra earning it brings. */

let fcApp = '', fcDays = 0; // 0 = the running month, 1st to last day
// The days shown: the running month by default, or a week back and the next N days.
function fcRange() {
  const t = today(), out = [];
  if (!fcDays) {
    const m = mo(t);
    for (let i = 1; i <= monthDays(m); i++) out.push(m + '-' + String(i).padStart(2, '0'));
    return out;
  }
  for (let i = -7; i <= fcDays; i++) out.push(add(t, i));
  return out;
}

// How the forecast tunes itself, and how close it would have been over the last weeks.
function modelCard() {
  const F = fitModel(), c = W.cfg, p1 = (v) => (v == null ? '·' : (v * 100).toFixed(1) + '%'), r1 = (v) => Math.round(v * 100) / 100;
  if (!F.on || !F.ready) {
    return `<div class=c><b>Forecast model</b><p><small>${esc(F.why)} The decay (age ${r1(+c.c)}, exponent ${r1(+c.b)}) and the promo effect (${r1(+c.kw)} web, ${r1(+c.kp)} push per 1,000) come from Settings.${F.on && F.err0 != null ? ` Replaying the last weeks, the forecast was off by ${p1(F.err0)} on average.` : ''}</small></p></div>`;
  }
  return `<div class="c w"><b>Forecast model</b> <span class=tag>tuned from your data</span>
<p><small>The app replayed the last weeks (${F.n} test days): forecast from an earlier day, then compared with what really came in. The decay and promo effect below fit that best, weighted ${Math.round(F.w * 100)}% towards your data and the rest towards your Settings. They update by themselves as you record more days. Average miss: <b>${p1(F.errUsed)}</b> now, ${p1(F.err0)} with the fixed Settings numbers.</small></p>
<table class=n><tr><th>Setting<th>In Settings<th>Used now</tr>
<tr><td>Decay age c, days<td>${r1(+c.c)}<td>${r1(F.C)}</tr>
<tr><td>Decay exponent b<td>${r1(+c.b)}<td>${r1(F.B)}</tr></table>
<table class=n><tr><th>App<th>Promo effect<th>Web per 1,000<th>Push per 1,000<th>Test days<th>Miss before<th>Miss after</tr>
${Object.entries(F.apps).map(([a, x]) => `<tr><td>${esc(a)}<td>×${r1(x.m)}<td>${r1(+c.kw * x.m)}<td>${r1(+c.kp * x.m)}<td>${x.n}<td>${p1(x.err0)}<td>${p1(x.err)}</tr>`).join('')}</table></div>`;
}

function forecast() {
  const c = W.cfg, E = forecastEngine(), t = today();
  const has = c.apps.filter((a) => E.fa[a] || D.daily.some((r) => r.app == a && r.rev != null));
  if (!has.length) return `<div class=c><h3>No forecast yet</h3><p>Enter real revenue for at least one app on the Daily tab. The forecast starts from your last real days.</p><button onclick="goBd('daily')">Go to Daily</button></div>`;
  const shown = fcApp ? [fcApp] : has;
  const act = new Map(D.daily.filter((r) => r.rev != null).map((r) => [r.d + '|' + r.app, r.rev]));
  // A day you entered shows as real. Any other day with a model value (skipped days and days ahead) shows as forecast.
  const cell = (a, d) => (act.has(d + '|' + a) ? { v: act.get(d + '|' + a), real: true } : E.fa[a] && E.fa[a][d] != null ? { v: E.fa[a][d] } : null);
  const rowTotal = (d) => sum(shown, (a) => (cell(a, d) || { v: 0 }).v);
  const mtd = (d) => {
    let s = 0;
    for (let x = d.slice(0, 7) + '-01'; x <= d; x = add(x, 1)) s += rowTotal(x);
    return s;
  };
  const days = fcRange();
  const show = (x) => (x ? `<span style="${x.real ? '' : 'color:var(--a);font-style:italic'}">${f(x.v)}</span>` : '<small>·</small>');

  const months = [...new Set(shown.flatMap((a) => Object.keys(E.ga[a] || {})))].sort();
  const mv = (a, m) => (E.ga[a] && E.ga[a][m]) || 0;
  let run = 0;
  const monthly = months.map((m) => {
    const total = sum(shown, (a) => mv(a, m));
    run += total;
    return { m, total, run };
  });

  return `<div class=c><div class=hd><span><label style="flex-direction:row;align-items:center;gap:8px">App <select onchange="fcApp=this.value;render()"><option value="">All apps</option>${has.map((a) => `<option${fcApp == a ? ' selected' : ''}>${esc(a)}</option>`).join('')}</select></label></span>
<span class=seg>${[0, 30, 60, 90].map((n) => `<button class="${fcDays == n ? 'on' : ''}" onclick="fcDays=${n};render()">${n ? 'Next ' + n + ' days' : 'This month'}</button>`).join('')}</span></div>
<div class="ch tall"><canvas id=c11></canvas></div>
<small>Solid numbers are days you entered. <span style="color:var(--a);font-style:italic">Amber italics</span> are forecast, including days you skipped before your last entry (they use the model, like the Excel). A dot means no data for that app yet.</small></div>
${modelCard()}
<div class="c w"><b>Daily revenue by app (BDT)</b>
<table class=n><tr><th>Date${shown.map((a) => '<th>' + esc(a)).join('')}<th>Total<th>Month to date</tr>${(fcDays ? (rs, fn) => pagedRows('fc', rs, fn) : (rs, fn) => { PG.fc = { ...(PG.fc || {}), bar: '' }; return rs.map(fn).join(''); })(days, (d) => `<tr${d == t ? ' style=font-weight:650;background:var(--g2)' : ''}><td class=dt>${d}${d == t ? ' <span class=tag>today</span>' : ''}${shown.map((a) => '<td>' + show(cell(a, d))).join('')}<td>${f(rowTotal(d))}<td>${f(mtd(d))}</tr>`)}</table>${PG.fc.bar}</div>
<div class="c w"><b>Monthly revenue by app (BDT)</b><br><small>Real days plus forecast for the rest of each month. The last column adds the months up.</small>
<table class=n><tr><th>Month${shown.map((a) => '<th>' + esc(a)).join('')}<th>Total<th>Cumulative total</tr>${monthly.map((r) => `<tr><td>${r.m}${shown.map((a) => '<td>' + f(mv(a, r.m))).join('')}<td>${f(r.total)}<td>${f(r.run)}</tr>`).join('')}</table></div>`;
}

function chartsForecast() {
  const c = W.cfg, E = forecastEngine(), days = fcRange();
  const act = new Map(D.daily.filter((r) => r.rev != null).map((r) => [r.d + '|' + r.app, r.rev]));
  const val = (a, d) => (act.has(d + '|' + a) ? act.get(d + '|' + a) : E.fa[a] && E.fa[a][d] != null ? E.fa[a][d] : null);
  const labels = days.map((d) => d.slice(5));
  if (fcApp) {
    mk('c11', 'line', { labels, datasets: [
      { label: 'Real', data: days.map((d) => (act.has(d + '|' + fcApp) ? act.get(d + '|' + fcApp) : null)), borderColor: PAL[0], fill: true, spanGaps: true, tension: 0.25, pointRadius: 3 },
      { label: 'Forecast', data: days.map((d) => (act.has(d + '|' + fcApp) ? null : val(fcApp, d))), borderColor: PAL[2], borderDash: [6, 4], spanGaps: true, tension: 0.3, pointRadius: 0 }] },
    { scales: { y: { beginAtZero: true } } });
  } else {
    mk('c11', 'bar', { labels, datasets: c.apps.map((a, i) => ({ label: a, data: days.map((d) => val(a, d)), backgroundColor: PAL[i % PAL.length] })) },
      { scales: { x: { stacked: true, ticks: { maxTicksLimit: 12 } }, y: { stacked: true } } });
  }
}

// ---- promotion: what you spend and the extra earning it brings ----------------
function promoRows() {
  const c = W.cfg, E = forecastEngine();
  const apps = c.apps.filter((a) => E.ga[a] || D.daily.some((r) => r.app == a && (r.web || 0) + (r.push || 0) > 0));
  const shown = fcApp && apps.includes(fcApp) ? [fcApp] : apps;
  // Extra earning = the extra revenue from promo spend, times the platform share of that app's group.
  const share = (a) => (c.groups[c.appGroup[a]] || { share: 0 }).share;
  const spent = (r) => (r.web || 0) + (r.push || 0);
  const months = [...new Set([...shown.flatMap((a) => Object.keys(E.ga[a] || {})), ...D.daily.filter((r) => spent(r) > 0 && shown.includes(r.app)).map((r) => mo(r.d))])].sort();
  let cs = 0, ce = 0;
  const rows = months.map((m) => {
    const spend = sum(D.daily.filter((r) => shown.includes(r.app) && mo(r.d) === m), spent);
    const extraRev = sum(shown, (a) => (E.px[a] && E.px[a][m]) || 0), extraEarn = sum(shown, (a) => ((E.px[a] && E.px[a][m]) || 0) * share(a));
    cs += spend;
    ce += extraEarn;
    return { m, spend, cs, extraRev, extraEarn, ce, back: cs > 0 ? ce / cs : null };
  });
  return { apps, rows };
}

function promo() {
  const { apps, rows } = promoRows();
  if (!D.daily.some((r) => (r.web || 0) + (r.push || 0) > 0))
    return `<div class=c><h3>No promotion yet</h3><p>Enter web or push promo spend for an app on the Daily tab. This page then shows what each month of spend costs and how much extra earning it brings back.</p><button onclick="goBd('daily')">Go to Daily</button></div>`;
  return `<div class=c><div class=hd><b>Promotion: spend and extra earning</b><span><label style="flex-direction:row;align-items:center;gap:8px">App <select onchange="fcApp=this.value;render()"><option value="">All apps</option>${apps.map((a) => `<option${fcApp == a ? ' selected' : ''}>${esc(a)}</option>`).join('')}</select></label></span></div>
<div class=ch><canvas id=c12></canvas></div></div>
<div class="c w"><b>Promotions: spend and extra earning (BDT)</b><br><small>Extra earning = the extra revenue from the promo spend you entered, times the platform share. Payback = cumulative extra earning ÷ cumulative spend.</small>
<table class=n><tr><th>Month<th>Promo spend<th>Cumulative spend<th>Extra revenue<th>Extra earning<th>Cumulative extra earning<th>Payback</tr>${rows.map((r) => `<tr><td>${r.m}<td>${f(r.spend)}<td>${f(r.cs)}<td>${f(r.extraRev)}<td>${f(r.extraEarn)}<td>${f(r.ce)}<td>${r.back == null ? '' : pct(r.back)}</tr>`).join('')}</table></div>`;
}

function chartsPromo() {
  const { rows } = promoRows();
  mk('c12', 'bar', { labels: rows.map((r) => r.m), datasets: [
    { label: 'Promo spend', data: rows.map((r) => r.spend), backgroundColor: PAL[4], borderRadius: 4 },
    { label: 'Extra earning', data: rows.map((r) => r.extraEarn), backgroundColor: PAL[0], borderRadius: 4 }] });
}
