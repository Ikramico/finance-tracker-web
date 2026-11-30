'use strict';
/* Navigation, chart helper and the main render loop. Loaded last. */

let CH = [];
const PAL = ['#0f766e', '#2563eb', '#d97706', '#9333ea', '#dc2626', '#0891b2', '#65a30d', '#db2777'];

function mk(id, type, data, opt = {}) {
  const el = $(id);
  if (!el) return;
  if (data.datasets.every((x) => !x.data.some((v) => v))) {
    el.parentNode.innerHTML = '<div class=empty>No data yet</div>';
    return;
  }
  Chart.defaults.color = getComputedStyle(document.body).color;
  Chart.defaults.borderColor = 'rgba(128,140,138,.18)';
  const pie = type == 'doughnut';
  const plugins = {
    legend: { position: 'bottom', labels: { boxWidth: 10, usePointStyle: true } },
    tooltip: { callbacks: { label: (x) => ' ' + (pie ? x.label : x.dataset.label) + ': ' + f(pie ? x.parsed : x.parsed.y) } },
    ...(opt.plugins || {}),
  };
  CH.push(new Chart(el, { type, data, options: { responsive: true, maintainAspectRatio: false, ...opt, plugins } }));
}

const CHARTS = { dash: chartsDash, invest: chartsInvest, plan: chartsPlan };
function charts() {
  CH.forEach((c) => c.destroy());
  CH = [];
  if (typeof Chart == 'undefined' || !CHARTS[tab]) return;
  CHARTS[tab]();
}

const IC = {
  dash: '<path d="M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z"/>',
  daily: '<rect x=3 y=4 width=18 height=18 rx=2 /><path d="M16 2v4M8 2v4M3 10h18"/>',
  led: '<path d="M4 4h16v16H4zM8 9h8M8 13h8M8 17h5"/>',
  loans: '<path d="M3 10l9-6 9 6M5 10v9M9 10v9M15 10v9M19 10v9M3 21h18"/>',
  invest: '<path d="M3 17l6-6 4 4 8-8M14 7h7v7"/>',
  plan: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  ag: '<rect x=2 y=7 width=20 height=14 rx=2 /><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/>',
  set: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
};
const TABS = [['dash', 'Dashboard', dash], ['daily', 'Daily', daily], ['led', 'Ledger', led], ['loans', 'Loans', loans], ['invest', 'Investments', invest], ['plan', 'Plan', plan], ['ag', 'Agency', ag], ['set', 'Settings', set]];

function render() {
  if (!T) return authView();
  if (!W) return;
  const cur = TABS.find((x) => x[0] == tab) || TABS[0];
  M.innerHTML = `<div class=app><aside class=side><div class=logo>◆ Finance Tracker</div>${TABS.map(([k, v]) => `<button class="nb ${tab == k ? 'on' : ''}" onclick="tab='${k}';render();window.scrollTo(0,0)"><svg viewBox="0 0 24 24">${IC[k]}</svg><span>${v}</span></button>`).join('')}<button class="nb out" onclick=out()><svg viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg><span>Log out</span></button></aside>
<div class=main><header class=top><div><small>Workspace</small><br><select onchange=pick(this.value)>${WS.map((w) => `<option value=${w.id}${w.id == W.id ? ' selected' : ''}>${esc(w.name)}</option>`).join('')}</select></div><button class=g onclick=newWs()>+ New workspace</button></header>
<div class=pg><h1>${cur[1]}</h1>${cur[2]()}</div></div></div>`;
  charts();
}

T ? boot() : render();
