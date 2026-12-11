import type { CSSProperties, ReactNode } from 'react';
import { f, bdt, pct } from '../lib/core';
import { isPro, limits } from '../lib/plan';
import { W } from '../lib/state';
import { calc, cashFromDate } from '../lib/calc';
import { ui, render } from '../lib/state';

// A big number with a caption, and an optional bar for actual / predicted.
export const Tile = ({ l, v, s, ratio, bad }: { l: ReactNode; v: number; s?: ReactNode; ratio?: number | null; bad?: boolean }) => (
  <div>
    <small>{l}</small>
    <div className={'n' + (v < 0 ? ' neg' : '')}>{bdt(v)}</div>
    {ratio == null ? null : <div className="bar"><i className={bad ? 'bad' : ''} style={{ width: Math.min(100, Math.max(0, ratio * 100)) + '%' }} /></div>}
    <small>{s}</small>
  </div>
);

// Predicted X under a number, with a bar for actual / predicted. For money out, going over turns the bar red.
export const PA = ({ l, p, a, out, extra }: { l: ReactNode; p: number; a: number; out?: boolean; extra?: string }) => <Tile l={l} v={a} s={'Predicted ' + bdt(p) + (extra ? ' · ' + extra : '')} ratio={p > 0 ? a / p : null} bad={out && a > p} />;

export const SH = ({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) => (
  <div className="sh">
    <div><h2>{title}</h2>{sub ? <small>{sub}</small> : null}</div>
    {children}
  </div>
);

export const Ring = ({ v, col = 'var(--in)', sm }: { v: number; col?: string; sm?: boolean }) => {
  const p = Math.max(0, Math.min(100, Math.round((v || 0) * 100)));
  return <span className={'ring ' + (sm ? 'sm ' : '') + (p >= 100 ? 'done' : '')} style={{ '--p': p, '--c': col } as CSSProperties}><b>{p >= 100 ? '✓' : p + '%'}</b></span>;
};
export const RingCell = ({ v }: { v: number }) => <div className="rg"><Ring v={v} col={v >= 1 ? 'var(--in)' : 'var(--actual)'} sm /><small>{pct(v)}</small></div>;

export const Empty = ({ title, children }: { title?: ReactNode; children?: ReactNode }) => <div className="c">{title ? <h3>{title}</h3> : null}{children}</div>;

// A row of buttons that picks one value (sub-tabs, ranges).
export const Pills = ({ items, value, onPick, children }: { items: Array<[string, ReactNode]>; value: string; onPick: (k: string) => void; children?: ReactNode }) => (
  <div className="pills">
    {items.map(([k, v]) => <button key={k} className={value === k ? 'on' : ''} onClick={() => onPick(k)}>{v}</button>)}
    {children}
  </div>
);

// ---- long lists: 30 rows a page, or 50, 100, all -----------------------------------------------------
// The page of each list is kept in ui.pg so it survives the screen being redrawn.
const pgGo = (k: string, p: number): void => { ui.pg[k]!.page = p; render(); };
const pgSize = (k: string, v: string): void => { ui.pg[k]!.size = +v; ui.pg[k]!.page = 1; render(); };
export function pager<T>(key: string, rows: T[]) {
  const s = ui.pg[key] || (ui.pg[key] = { page: 1, size: 30, n: -1 }), n = rows.length;
  if (s.n !== n) s.page = 1; // a new filter or a new entry starts at page 1
  s.n = n;
  const size = s.size || n || 1, pages = Math.max(1, Math.ceil(n / size));
  s.page = Math.min(Math.max(1, s.page), pages);
  const from = (s.page - 1) * size, to = Math.min(n, from + size);
  const bar = n <= 30 ? null : (
    <div className="pgbar">
      <small>{from + 1}–{to} of {n}</small>
      <span className="pgb">
        <button className="g" disabled={s.page <= 1} onClick={() => pgGo(key, s.page - 1)}>‹ Previous</button>
        <b>Page {s.page} of {pages}</b>
        <button className="g" disabled={s.page >= pages} onClick={() => pgGo(key, s.page + 1)}>Next ›</button>
      </span>
      <span className="pgs">Per page <select className="pgsel" value={s.size} onChange={(e) => pgSize(key, e.target.value)}>{[30, 50, 100, 0].map((v) => <option key={v} value={v}>{v || 'All'}</option>)}</select></span>
    </div>
  );
  return { rows: rows.slice(from, from + size), bar };
}

// A list of rows with its page bar above and below.
export function Paged<T>({ id, rows, empty = null, children }: { id: string; rows: T[]; empty?: ReactNode; children: (row: T, i: number) => ReactNode }) {
  const p = pager(id, rows);
  return p.rows.length ? <>{p.bar}{p.rows.map(children)}{p.bar}</> : empty;
}

// One line of a money list: label, small text, amount and the buttons.
export const LR = ({ pill, title, small, amt, children }: { pill?: ReactNode; title: ReactNode; small?: ReactNode; amt?: number | null; children?: ReactNode }) => (
  <div className="lr">
    <div className="lt"><b>{pill ? <span className="pill">{pill}</span> : null}{title}</b><small>{small}</small></div>
    {amt == null ? <span /> : <div className="la">{f(amt)}</div>}
    <div style={{ whiteSpace: 'nowrap' }}>{children}</div>
  </div>
);

export const Neg = ({ v, children }: { v: number; children?: ReactNode }) => <td className={v < 0 ? 'neg' : ''}>{children}</td>;

// Shown where the free plan stops: the horizon and what Pro adds. Billing is not switched on yet.
export const ProNote = ({ what }: { what?: string }) => (isPro() ? null : (
  <div className="note" style={{ marginTop: 12 }}>
    <b>Free plan: {limits().months} months ahead.</b> <small>{what || 'Pro predicts up to 12 months and gives expense suggestions.'} Ask for Pro under Settings › Your plan.</small>
  </div>
));

// The cash arithmetic, in one line anyone can check: opening + money in − money out.
export function CashMath() {
  const k = calc(), cf = cashFromDate();
  return (
    <div className="c">
      <div className="hd"><b>Cash in hand</b><span className={'n' + (k.cash < 0 ? ' neg' : '')} style={{ fontSize: 22 }}>{bdt(k.cash)}</span></div>
      <small>= opening {bdt(+W.cfg.open || 0)} + money in {bdt(k.cin)} − money out {bdt(k.cout)}{cf ? ', counted from ' + cf : ''}. Investments made by other people, and investments paid for with a loan, are not in these numbers.</small>
    </div>
  );
}
