import { useEffect, useRef } from 'react';
import { Chart, registerables, type ChartConfiguration, type ChartType } from 'chart.js';
import type { MutableRefObject } from 'react';
import { f, sum, fmtK } from '../lib/core';
import { cssv, areaFill, isHex } from '../lib/theme';

Chart.register(...registerables);

// Chart.js options and callbacks are deeply generic; at this boundary they are kept loose on purpose.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
export interface ChartDataset { label?: string; data: Array<number | null>; [k: string]: Any }
export interface ChartInput { labels: string[]; datasets: ChartDataset[] }
export interface Picked { label: string; index: number; ds: number }
type PickFn = (p: Picked) => void;

// The total (of the slices still shown) in the middle of a doughnut.
const centerPlugin = {
  id: 'center',
  afterDraw(chart: Any) {
    if (chart.config.type !== 'doughnut') return;
    const d = chart.data.datasets[0], t = sum(d.data as Array<number | null>, (v) => v || 0), meta = chart.getDatasetMeta(0).data[0];
    if (!meta) return;
    const shown = sum((d.data as Array<number | null>).filter((_, i) => chart.getDataVisibility(i)), (v) => v || 0), { ctx } = chart;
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

// Hover shows every series for that point (and the total or the difference), the legend toggles series,
// and pick({label, index, ds}) runs when you click a bar, point or slice.
function buildConfig(type: ChartType, data0: ChartInput, opt: Any, pickRef: MutableRefObject<PickFn | undefined>): ChartConfiguration {
  Chart.defaults.color = cssv('--mute');
  Chart.defaults.borderColor = cssv('--line2');
  Chart.defaults.font.family = cssv('--f');
  Chart.defaults.font.size = 12;
  const SC = Chart.defaults.scales as Any;
  SC.category.grid = { ...SC.category.grid, display: false };
  SC.linear.border = { ...SC.linear.border, display: false };
  const data = { ...data0, datasets: data0.datasets.map((d): ChartDataset => ({ ...d })) };
  const pie = type === 'doughnut', horiz = opt.indexAxis === 'y', stacked = !!(opt.scales && opt.scales.x && opt.scales.x.stacked);
  const val = (x: Any): number => (horiz ? x.parsed.x : x.parsed.y);
  data.datasets.forEach((d) => {
    if (type === 'bar') {
      // Only the end of a bar is rounded. In a stack only the last series is rounded, so the pieces meet cleanly.
      const last = d === data.datasets[data.datasets.length - 1], rd = (c: Any): Any => {
        if (stacked && !last) return 0;
        const v = horiz ? c.parsed.x : c.parsed.y, r = 6;
        return horiz ? (v < 0 ? { topLeft: r, bottomLeft: r } : { topRight: r, bottomRight: r }) : v < 0 ? { bottomLeft: r, bottomRight: r } : { topLeft: r, topRight: r };
      };
      Object.assign(d, { borderRadius: rd, borderSkipped: false, minBarLength: 5, maxBarThickness: 48, hoverBorderColor: cssv('--ink'), hoverBorderWidth: 2 });
    }
    if (type === 'line') {
      const col = d.borderColor;
      if (d.fill && isHex(col)) d.backgroundColor = areaFill(col);
      Object.assign(d, { borderWidth: 3, tension: d.tension ?? 0.35, pointHoverRadius: 6, pointBackgroundColor: col, pointBorderColor: cssv('--surface'), pointBorderWidth: 2 });
    }
    if (pie) Object.assign(d, { hoverOffset: 14, borderRadius: 8, spacing: 3, borderWidth: 0 });
  });
  const plugins: Any = {
    legend: { position: 'bottom', labels: { boxWidth: 8, boxHeight: 8, usePointStyle: true, pointStyle: 'circle', padding: 16 } },
    tooltip: {
      padding: 12, boxPadding: 5, usePointStyle: true, cornerRadius: 10, backgroundColor: cssv('--raised'), titleColor: cssv('--ink'), bodyColor: cssv('--ink'), footerColor: cssv('--forecast'), borderColor: cssv('--line'), borderWidth: 1,
      callbacks: {
        label: (x: Any) => {
          if (!pie) return ' ' + x.dataset.label + ': ' + f(val(x));
          const t = sum(x.dataset.data as number[], (v) => v);
          return ' ' + x.label + ': ' + f(x.parsed) + ' (' + (t ? Math.round((x.parsed / t) * 100) : 0) + '%)';
        },
        footer: (items: Any[]) => {
          if (pie || items.length < 2) return '';
          const v = items.map(val), n = items.map((i: Any) => i.dataset.label as string);
          if (items.length === 2 && /^(predicted|budget)$/i.test(n[0]) && /^(actual|recorded|spent)$/i.test(n[1])) {
            const d = v[1] - v[0];
            return n[1] + ' vs predicted: ' + (d > 0 ? '+' : d < 0 ? '−' : '') + f(Math.abs(d));
          }
          return stacked ? 'Total: ' + f(sum(v, (x) => x)) : '';
        },
      },
    },
    ...(opt.plugins || {}),
  };
  const click = pickRef.current && {
    onHover: (e: Any, els: Any[]) => (e.native.target.style.cursor = els.length ? 'pointer' : 'default'),
    onClick: (_e: Any, els: Any[], chart: Any) => {
      if (els.length && pickRef.current) pickRef.current({ label: chart.data.labels[els[0].index], index: els[0].index, ds: els[0].datasetIndex });
    },
  };
  // Bars rise one after another, rings sweep round.
  const animation = { duration: 900, easing: 'easeOutQuart', delay: (c: Any) => (c.type === 'data' && c.mode === 'default' ? c.dataIndex * 45 : 0) };
  return { type, data, plugins: pie ? [centerPlugin] : [], options: { responsive: true, maintainAspectRatio: false, animation, interaction: pie ? {} : { mode: 'index', intersect: false }, ...(pie ? { cutout: '68%' } : {}), ...click, ...opt, plugins } };
}

// <ChartBox type="bar" data={{labels, datasets}} options={{...}} pick={({label, index, ds}) => ...} tall />
export default function ChartBox({ type, data, options = {}, pick, tall }: { type: ChartType; data: ChartInput; options?: Any; pick?: PickFn; tall?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null), pickRef = useRef<PickFn | undefined>(pick);
  pickRef.current = pick;
  const empty = data.datasets.every((x) => !x.data.some((v) => v));
  // Redraw only when what the chart shows changes (functions in the options are left out of the key).
  const key = JSON.stringify([type, data, options]);
  useEffect(() => {
    if (empty || !ref.current) return;
    const chart = new Chart(ref.current, buildConfig(type, data, options, pickRef));
    return () => chart.destroy();
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className={'ch' + (tall ? ' tall' : '')}>{empty ? <div className="empty">No data yet</div> : <canvas ref={ref} />}</div>;
}
