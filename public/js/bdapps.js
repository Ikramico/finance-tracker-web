'use strict';
/* BDApps tab: everything about the app income, in sub-tabs like the Agency tab.
   Overview, Daily entry, Forecast, Promotion, Apps and their people, Investments, Predicted vs actual. */

let bdTab = 'over';
const BDTABS = [['over', 'Overview'], ['daily', 'Daily'], ['money', 'Money'], ['fc', 'Forecast'], ['promo', 'Promotion'], ['apps', 'Apps'], ['invest', 'Investments'], ['pva', 'Predicted vs actual']];
const goBd = (s) => {
  bdTab = s;
  go('bd');
};

function bdapps() {
  const body = { over: bdOver, daily, money: bdMoney, fc: forecast, promo, apps, invest, pva: compare }[bdTab]();
  return `<div class=pills>${BDTABS.map(([k, v]) => `<button class="${bdTab == k ? 'on' : ''}" onclick="bdTab='${k}';render()">${v}</button>`).join('')}</div>${body}`;
}

// Key numbers and the two main charts. Used here and in the BDApps section of the main dashboard.
function bdSummary() {
  const k = calc(), t = today(), cm = mo(t), cur = k.rows.find((r) => r.m == cm) || { earn: 0, pm: 0, fm: 0, act: false };
  const rev30 = sum(Object.entries(k.gdA).filter(([d]) => d > add(t, -30) && d <= t), ([, v]) => v);
  const mtd = sum(D.daily.filter((r) => r.rev != null && mo(r.d) == cm), (r) => r.rev);
  return `<div class=stats>${tile('Revenue, last 30 days', rev30, 'all apps')}${tile('Revenue this month', mtd, 'recorded days so far')}${tile('Platform earning this month', cur.earn, cur.act ? 'recorded' : 'estimated')}${tile('Your earning this month', cur.fm, 'your profit from the apps')}${tile('Investment return this month', cur.pm, 'your money back, not earning')}${tile('Still to recover', k.outstanding, 'all investors')}</div>
<div class=split><div class=c><div class=hd><b>Daily revenue: actual and forecast</b><span class=seg>${[14, 30, 60].map((n) => `<button class="${rng == n ? 'on' : ''}" onclick="rng=${n};render()">±${n} days</button>`).join('')}</span></div><div class="ch tall"><canvas id=c1></canvas></div></div>
<div class=c><b>Your profit by group</b><div class="ch tall"><canvas id=c2></canvas></div></div></div>`;
}

function bdOver() {
  if (!D.daily.length)
    return `<div class=c><h3>No app revenue yet</h3><p>Enter the first day of revenue for your apps, or bring in your Excel file from Settings.</p><button onclick="goBd('daily')">Enter daily revenue</button> <button class=g onclick="go('set')">Import from Excel</button></div>`;
  const k = calc(), gn = groupNames(), cm = mo(today());
  return `${bdSummary()}
<div class=cols><div class=c><b>Revenue by app, last 30 days</b><div class=ch><canvas id=c3></canvas></div></div></div>
<div class="c w" style=margin-top:16px><b>Monthly forecast (BDT)</b><br><small>Earning is the revenue of earlier months times the platform share (set per group on the Apps tab). Earning you record in the ledger replaces the estimate (*).</small>
<table class=n><tr><th>Month<th>Revenue<th>Earning<th>Investment return<th>Your profit${gn.length > 1 ? gn.map((g) => '<th>' + esc(g)).join('') : ''}</tr>${k.rows.map((r) => `<tr${r.m == cm ? ' style=font-weight:650' : ''}><td>${r.m}<td>${f(r.gross)}<td>${f(r.earn)}${r.act ? '*' : ''}<td>${f(r.pm)}<td>${f(r.fm)}${gn.length > 1 ? gn.map((g) => '<td>' + f(r.by[g].earn)).join('') : ''}</tr>`).join('')}</table></div>`;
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
  }, { scales: { x: { ticks: { maxTicksLimit: 8 } }, y: { beginAtZero: true } } }, (p) => {
    dd = days[p.index]; // click a day to enter or change its revenue
    goBd('daily');
  });

  const rs = k.rows.filter((r) => r.m >= nextM(cm, -3) && r.m <= nextM(cm, 6));
  mk('c2', 'bar', { labels: rs.map((r) => r.m), datasets: groupNames().map((g, i) => ({ label: g, data: rs.map((r) => r.by[g].fm), backgroundColor: PAL[i % 8], borderRadius: 4 })) },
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

// ---- Money: what the platform paid, who invested, and payouts back ------------------------------------
// Ledger rows "Earning (received)", "Invest: <who>", "Return: <who>", "Profit share: <who>".
let editB = null;
const BD_RE = /^(Earning \(received\)|Invest|Return|Profit share)/;
const bdRows = () => D.led.filter((r) => BD_RE.test(r.cat));
const bdCatList = (g) => {
  const c = W.cfg, gc = c.groups[g] || c.groups[groupNames()[0]];
  return ['Earning (received)', ...gc.investors.flatMap((n) => ['Invest: ' + n, 'Return: ' + n]), ...(gc.investors.includes(c.me) ? ['Invest (loan-funded): ' + c.me] : []), ...gc.partners.map((p) => 'Profit share: ' + p[0])];
};
const bdLabel = (cat) => {
  let m;
  if (cat === 'Earning (received)') return 'Platform paid the earning';
  if ((m = cat.match(/^Invest \(loan-funded\): (.+)$/))) return m[1] + ' invested (loan money)';
  if ((m = cat.match(/^Invest: (.+)$/))) return m[1] + ' invested';
  if ((m = cat.match(/^Return: (.+)$/))) return m[1] + ' got investment back';
  if ((m = cat.match(/^Profit share: (.+)$/))) return m[1] + ' got profit share';
  return cat;
};
function bdForm(e) {
  const gn = groupNames(), g0 = e ? grpOf(e) : gn[0], list = bdCatList(g0);
  if (e && !list.includes(e.cat)) list.push(e.cat);
  const cat = e ? e.cat : list[0];
  return `<div class=stack>
${gn.length > 1 ? `<label>Group<select id=b_g onchange=bdFill()>${gn.map((g) => `<option${g === g0 ? ' selected' : ''}>${esc(g)}</option>`).join('')}</select></label>` : ''}
<label>What happened?<select id=b_c onchange=bdKind()>${list.map((x) => `<option value="${esc(x)}"${x === cat ? ' selected' : ''}>${esc(bdLabel(x))}</option>`).join('')}</select></label>
<label id=b_pw style="${cat === 'Earning (received)' ? '' : 'display:none'}">Which app<select id=b_p>${W.cfg.apps.map((a) => `<option${e && e.party === a ? ' selected' : ''}>${esc(a)}</option>`).join('')}</select></label>
<label>Amount<input id=b_a type=number step=any inputmode=decimal value="${e ? e.amt : ''}"></label>
<label>Note<input id=b_n value="${e ? esc(e.note) : ''}"></label>
<label>Date<input type=date id=b_d value="${e ? e.d : today()}"></label></div>
<button onclick=saveBd()>${e ? 'Save changes' : 'Save'}</button>${e ? ' <button class=g onclick="editB=null;render()">Cancel</button>' : ''}`;
}
const bdFill = () => {
  const keep = $('b_c').value, list = bdCatList($('b_g').value);
  $('b_c').innerHTML = list.map((x) => `<option value="${esc(x)}"${x === keep ? ' selected' : ''}>${esc(bdLabel(x))}</option>`).join('');
  bdKind();
};
const bdKind = () => {
  $('b_pw').style.display = $('b_c').value === 'Earning (received)' ? '' : 'none';
};
const saveBd = run(async () => {
  const cat = $('b_c').value, amt = +$('b_a').value, d = $('b_d').value;
  if (!(amt > 0)) throw new Error('Enter an amount above zero.');
  let grp = $('b_g') ? $('b_g').value : groupNames()[0], party = '';
  if (cat === 'Earning (received)') {
    party = $('b_p').value;
    if (!party) throw new Error('Add an app first (Apps tab).');
    if (W.cfg.appGroup[party]) grp = W.cfg.appGroup[party];
  }
  const b = { d, cat, amt, note: $('b_n').value, party, grp };
  if (editB) await api('PUT', `/ws/${W.id}/led/${editB}`, b);
  else await api('POST', `/ws/${W.id}/led`, b);
  const was = editB;
  editB = null;
  await load();
  render();
  toast(was ? 'Changes saved' : 'Saved');
});
const editBd = (id) => {
  editB = id;
  render();
  window.scrollTo(0, 0);
};
function bdMoney() {
  const e = editB && D.led.find((r) => r.id == editB), multi = groupNames().length > 1;
  return `<div class=side2><div class=c><b>${e ? 'Edit' : 'Record money'}</b><p><small>Money between you, the investors and the platform: what the platform paid, who invested, and what was paid back.</small></p>${bdForm(e)}</div>
<div class="c w"><b>Recent</b>${bdRows().slice(0, 100).map((r) => `<div class=lr><div class=lt><b><span class=pill>${esc(bdLabel(r.cat))}</span>${esc(r.party || '')}${r.note ? ' · ' + esc(r.note) : ''}</b><small>${r.d}${multi && r.grp ? ' · ' + esc(r.grp) : ''}</small></div><div class=la>${f(r.amt)}</div><div style=white-space:nowrap><button class=g onclick="editBd(${r.id})">Edit</button> <button class=d onclick="delL(${r.id})">Delete</button></div></div>`).join('') || '<p>Nothing recorded yet.</p>'}</div></div>`;
}
