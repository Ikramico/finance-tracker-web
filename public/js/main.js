'use strict';
/* Navigation, chart helper and the main render loop. Loaded last. */

let CH = [];
const PAL = ['#0a6b4e', '#2c5a87', '#c98a1f', '#7b4b94', '#b83227', '#2f9aa8', '#7d9a2f', '#c24f87'];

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

const CHARTS = { dash: chartsDash, bd: chartsBd, other: chartsOther, plan: chartsPlan, agency: chartsAgency };
function charts() {
  CH.forEach((c) => c.destroy());
  CH = [];
  if (typeof Chart == 'undefined' || !CHARTS[tab]) return;
  CHARTS[tab]();
}

const IC = {
  dash: '<path d="M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z"/>',
  daily: '<rect x=3 y=4 width=18 height=18 rx=2 /><path d="M16 2v4M8 2v4M3 10h18"/>',
  fc: '<path d="M3 18c3-8 6-8 9-4s6 2 9-8"/><path d="M3 21h18"/>',
  led: '<path d="M4 4h16v16H4zM8 9h8M8 13h8M8 17h5"/>',
  apps: '<rect x=3 y=3 width=7 height=7 rx=1.5 /><rect x=14 y=3 width=7 height=7 rx=1.5 /><rect x=3 y=14 width=7 height=7 rx=1.5 /><path d="M17.5 14v7M14 17.5h7"/>',
  loans: '<path d="M3 10l9-6 9 6M5 10v9M9 10v9M15 10v9M19 10v9M3 21h18"/>',
  invest: '<path d="M3 17l6-6 4 4 8-8M14 7h7v7"/>',
  plan: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  bd: '<rect x=6 y=2 width=12 height=20 rx=2 /><path d="M11 18h2"/>',
  other: '<path d="M3 7h15a3 3 0 0 1 3 3v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 7l11-4v4M16 14h3"/>',
  agency: '<rect x=2 y=7 width=20 height=14 rx=2 /><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/>',
  set: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
};
const TABS = [['dash', 'Dashboard', dash], ['bd', 'BDApps', bdapps], ['other', 'Other earning', other], ['led', 'Ledger', led], ['loans', 'Loans', loans], ['plan', 'Plan', plan], ['agency', 'Agency', agency], ['set', 'Settings', set]];

function render() {
  if (!T) return authView();
  if (!W) return;
  const cur = TABS.find((x) => x[0] == tab) || TABS[0];
  const nav = TABS.map(([k, v]) => `<button class="nb ${tab == k ? 'on' : ''}" onclick="go('${k}')"><svg viewBox="0 0 24 24">${IC[k]}</svg><span>${v}</span></button>`).join('');
  M.innerHTML = `<div class=app><aside class=side><div class=logo><i><svg viewBox="0 0 24 24"><path d="M4 17l6-6 4 4 6-8"/></svg></i>Finance Tracker</div>${nav}<button class="nb out" onclick=out()><svg viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg><span>Log out</span></button></aside>
<div class=main><div class=pg><div class=top><div><h1>${cur[1]}</h1><small>${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</small></div></div>${cur[2]()}</div></div></div>`;
  charts();
}
const go = (k) => {
  tab = k;
  render();
  window.scrollTo(0, 0);
};

T ? boot() : render();
