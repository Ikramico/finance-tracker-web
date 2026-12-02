'use strict';
/* Daily entry: revenue and promo spend per app, with month-to-date totals. */

function daily() {
  const rec = (a) => D.daily.find((r) => r.d == dd && r.app == a) || {};
  const input = (p, i, v) => `<td><input id=${p}${i} type=number step=any style=width:90px value="${v ?? ''}">`;
  const mtd = (a, d) => sum(D.daily.filter((r) => (!a || r.app == a) && r.rev != null && mo(r.d) == mo(d) && r.d <= d), (r) => r.rev);
  const days = [...new Set(D.daily.filter((r) => r.rev != null && mo(r.d) == mo(dd)).map((r) => r.d))].sort();
  const day = sum(D.daily.filter((r) => r.d == dd && r.rev != null), (r) => r.rev);
  const fa = forecastEngine().fa;
  return `<div class=split><div class=c><div class=hd><b>Daily entry</b><span class=seg><button onclick="dd=nextM(mo(dd),-1)+'-01';render()">Previous month</button><button onclick="dd=nextM(mo(dd),1)+'-01';render()">Next month</button></span></div>
<input type=date id=dd value=${dd} onchange="dd=this.value||dd;render()"> <small>Month to date counts from the 1st of ${mo(dd)} up to ${dd}.</small>
<div class=w><table class=n><tr><th>App<th>Revenue<th>Web promo spend<th>Push promo spend<th>Forecast<th>Month to date</tr>
${W.cfg.apps.map((a, i) => { const r = rec(a), fv = fa[a] && fa[a][dd]; return `<tr><td>${esc(a)}${input('r', i, r.rev)}${input('w', i, r.web)}${input('p', i, r.push)}<td>${fv == null ? '' : f(fv)}<td>${f(mtd(a, dd))}</tr>`; }).join('')}
<tr style=font-weight:700><td>Total<td>${f(day)}<td><td><td><td>${f(mtd(null, dd))}</tr></table></div><br>
<button onclick=saveDaily()>Save day</button> <small>Clear all three boxes of an app and save to remove that day's entry.</small></div>
<div class="c w"><b>${mo(dd)}: daily log</b><br><small>Select a row to open that day.</small><table class=n><tr><th>Date<th>Revenue<th>Cumulative</tr>${days.map((d) => `<tr style="cursor:pointer${d == dd ? ';font-weight:700' : ''}" onclick="dd='${d}';render()"><td>${d}<td>${f(sum(D.daily.filter((r) => r.d == d), (r) => r.rev || 0))}<td>${f(mtd(null, d))}</tr>`).join('')}${days.length ? '' : '<tr><td colspan=3>No entries this month</tr>'}</table></div></div>`;
}

const saveDaily = run(async () => {
  for (const [i, a] of W.cfg.apps.entries()) {
    const v = ['r', 'w', 'p'].map((p) => $(p + i).value);
    if (v.every((x) => x === '') && !D.daily.some((r) => r.d == dd && r.app == a)) continue;
    await api('PUT', `/ws/${W.id}/daily`, { d: dd, app: a, rev: v[0], web: v[1], push: v[2] });
  }
  await load();
  render();
});
