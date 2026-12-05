'use strict';
/* Navigation, chart helper and the main render loop. Loaded last. */

let CH = [];
// Colours come from the CSS tokens in style.css, so one place sets the whole look.
// Order: 0 money in / actual, 1 info, 2 forecast / predicted, 3 extra, 4 money out, then the rest for categories.
const cssv = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const PAL = ['--in', '--info', '--forecast', '--extra', '--out', '--teal', '--lime', '--pink', '--orange', '--actual', '--indigo', '--sun'].map(cssv);
const rgba = (hex, a) => {
  const h = hex.replace('#', ''), n = h.length === 3 ? h.replace(/./g, '$&$&') : h;
  return `rgba(${parseInt(n.slice(0, 2), 16)},${parseInt(n.slice(2, 4), 16)},${parseInt(n.slice(4, 6), 16)},${a})`;
};
const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{3,6}$/i.test(v);
// A bar fades from its colour to a softer tint across the chart (Chart.js resolves this before a bar has its final
// size, so the gradient is measured on the chart area, not on the bar). For per-bar colours, pass the array.
const barFill = (col) => (c) => {
  const { ctx, chartArea } = c.chart, hex = Array.isArray(col) ? col[c.dataIndex] : col;
  if (!chartArea || !isHex(hex)) return hex;
  const h = c.chart.options.indexAxis === 'y', g = h ? ctx.createLinearGradient(chartArea.left, 0, chartArea.right, 0) : ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
  g.addColorStop(h ? 1 : 0, hex);
  g.addColorStop(h ? 0 : 1, rgba(hex, 0.62));
  return g;
};
// A line's area fills from its colour down to nothing.
const areaFill = (hex) => (c) => {
  const { ctx, chartArea } = c.chart;
  if (!chartArea) return rgba(hex, 0.2);
  const g = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
  g.addColorStop(0, rgba(hex, 0.38));
  g.addColorStop(1, rgba(hex, 0));
  return g;
};
// The total (of the slices still shown) in the middle of a doughnut.
const centerPlugin = {
  id: 'center',
  afterDraw(chart) {
    if (chart.config.type !== 'doughnut') return;
    const d = chart.data.datasets[0], t = sum(d.data, (v) => v || 0), meta = chart.getDatasetMeta(0).data[0];
    if (!meta) return;
    const shown = sum(d.data.filter((_, i) => chart.getDataVisibility(i)), (v) => v || 0), { ctx } = chart;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = cssv('--ink');
    ctx.font = '700 ' + Math.max(15, Math.min(26, meta.innerRadius * 0.34)) + 'px ' + cssv('--f');
    ctx.fillText(fmtK(shown), meta.x, meta.y + 2);
    ctx.fillStyle = cssv('--mute');
    ctx.font = '500 12px ' + cssv('--f');
    ctx.fillText(shown === t ? 'total' : 'shown', meta.x, meta.y + 20);
    ctx.restore();
  },
};

// A completion ring for a share between 0 and 1. A full ring glows.
const ring = (v, col = 'var(--in)', sm) => {
  const p = Math.max(0, Math.min(100, Math.round((v || 0) * 100)));
  return `<span class="ring ${sm ? 'sm' : ''} ${p >= 100 ? 'done' : ''}" style="--p:${p};--c:${col}"><b>${p >= 100 ? '✓' : p + '%'}</b></span>`;
};

// Draws a chart. Hover shows every series for that point (and the total or the difference), the legend toggles series,
// and pick({label, index, ds}) runs when you click a bar, point or slice.
function mk(id, type, data, opt = {}, pick) {
  const el = $(id);
  if (!el) return;
  if (data.datasets.every((x) => !x.data.some((v) => v))) {
    el.parentNode.innerHTML = '<div class=empty>No data yet</div>';
    return;
  }
  Chart.defaults.color = cssv('--mute');
  Chart.defaults.borderColor = rgba(cssv('--mute').startsWith('#') ? cssv('--mute') : '#8fa59a', 0.14);
  Chart.defaults.font.family = cssv('--f');
  Chart.defaults.font.size = 12;
  const SC = Chart.defaults.scales;
  SC.category.grid = { ...SC.category.grid, display: false };
  SC.linear.border = { ...SC.linear.border, display: false };
  const pie = type == 'doughnut', horiz = opt.indexAxis === 'y', stacked = !!(opt.scales && opt.scales.x && opt.scales.x.stacked);
  const val = (x) => (horiz ? x.parsed.x : x.parsed.y);
  data.datasets.forEach((d) => {
    if (type == 'bar') {
      const col = d.backgroundColor;
      if (Array.isArray(col) ? col.every(isHex) : isHex(col)) d.backgroundColor = barFill(col);
      Object.assign(d, { borderRadius: 8, borderSkipped: false, minBarLength: 5, maxBarThickness: 48, hoverBorderColor: cssv('--ink'), hoverBorderWidth: 2 });
    }
    if (type == 'line') {
      const col = d.borderColor;
      if (d.fill && isHex(col)) d.backgroundColor = areaFill(col);
      Object.assign(d, { borderWidth: 3, tension: d.tension ?? 0.35, pointHoverRadius: 6, pointBackgroundColor: col, pointBorderColor: cssv('--surface'), pointBorderWidth: 2 });
    }
    if (pie) Object.assign(d, { hoverOffset: 14, borderRadius: 8, spacing: 3, borderWidth: 0 });
  });
  const plugins = {
    legend: { position: 'bottom', labels: { boxWidth: 8, boxHeight: 8, usePointStyle: true, pointStyle: 'circle', padding: 16 } },
    tooltip: {
      padding: 12, boxPadding: 5, usePointStyle: true, cornerRadius: 10, backgroundColor: cssv('--raised'), titleColor: cssv('--ink'), bodyColor: cssv('--ink'), footerColor: cssv('--forecast'), borderColor: cssv('--line'), borderWidth: 1,
      callbacks: {
        label: (x) => {
          if (!pie) return ' ' + x.dataset.label + ': ' + f(val(x));
          const t = sum(x.dataset.data, (v) => v);
          return ' ' + x.label + ': ' + f(x.parsed) + ' (' + (t ? Math.round((x.parsed / t) * 100) : 0) + '%)';
        },
        footer: (items) => {
          if (pie || items.length < 2) return '';
          const v = items.map(val), n = items.map((i) => i.dataset.label);
          if (items.length == 2 && /^(predicted|budget)$/i.test(n[0]) && /^(actual|recorded|spent)$/i.test(n[1])) {
            const d = v[1] - v[0];
            return n[1] + ' vs predicted: ' + (d > 0 ? '+' : d < 0 ? '−' : '') + f(Math.abs(d));
          }
          return stacked ? 'Total: ' + f(sum(v, (x) => x)) : '';
        },
      },
    },
    ...(opt.plugins || {}),
  };
  const click = pick && {
    onHover: (e, els) => (e.native.target.style.cursor = els.length ? 'pointer' : 'default'),
    onClick: (e, els, chart) => {
      if (els.length) pick({ label: chart.data.labels[els[0].index], index: els[0].index, ds: els[0].datasetIndex });
    },
  };
  // Bars rise one after another, rings sweep round.
  const animation = { duration: 900, easing: 'easeOutQuart', delay: (c) => (c.type === 'data' && c.mode === 'default' ? c.dataIndex * 45 : 0) };
  CH.push(new Chart(el, { type, data, plugins: pie ? [centerPlugin] : [], options: { responsive: true, maintainAspectRatio: false, animation, interaction: pie ? {} : { mode: 'index', intersect: false }, ...(pie ? { cutout: '68%' } : {}), ...click, ...opt, plugins } }));
}

const CHARTS = { dash: chartsDash, bd: chartsBd, other: chartsOther, exp: chartsExpense, loans: chartsLoans, plan: chartsPlan, agency: chartsAgency };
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
  exp: '<path d="M12 3v14M6 11l6 6 6-6M4 21h16"/>',
  agency: '<rect x=2 y=7 width=20 height=14 rx=2 /><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/>',
  set: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
};
const TABS = [['dash', 'Dashboard', dash], ['other', 'Earning', other], ['exp', 'Expense', expense], ['loans', 'Loans', loans], ['bd', 'BDApps', bdapps], ['plan', 'Plan', plan], ['agency', 'Agency', agency], ['set', 'Settings', set]];

function render() {
  CK = {};
  if (!T) return authView();
  if (!W) return;
  const cur = TABS.find((x) => x[0] == tab) || TABS[0];
  const nav = TABS.map(([k, v]) => `<button class="nb ${tab == k ? 'on' : ''}" onclick="go('${k}')"><svg viewBox="0 0 24 24">${IC[k]}</svg><span>${v}</span></button>`).join('');
  M.innerHTML = `<div class=app><aside class=side><div class=logo><i><svg viewBox="0 0 24 24"><path d="M4 17l6-6 4 4 6-8"/></svg></i>Finance Tracker</div>${nav}<button class="nb out" onclick=out()><svg viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg><span>Log out</span></button></aside>
<div class=main><div class=pg><div class=top><div><h1>${cur[1]}</h1><small>${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</small></div></div>${cur[2]()}</div></div>${tab == 'set' ? '' : '<button class=fab onclick="openAdd()" aria-label="Add an entry" title="Add an entry">+</button>'}</div>`;
  charts();
}
const go = (k) => {
  tab = k;
  render();
  window.scrollTo(0, 0);
};

T ? boot() : render();
