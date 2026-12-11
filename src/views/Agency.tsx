import { useState, type ChangeEvent, type ReactNode } from 'react';
import type { AgEmp, AgTx } from '../lib/types';
import { bind } from '../lib/form';
import { W, AG, ui, setUI, type Ui } from '../lib/state';
import { api, run, saveCfg, loadAgency } from '../lib/actions';
import { f, bdt, pct, sum, mo, today } from '../lib/core';
import { PAL } from '../lib/theme';
import { AGTYPES, AGCATS, agCalc, parseAgencyWorkbook } from '../lib/agency';
import { ensureXLSX } from '../lib/sheet';
import { saveWorkbook } from '../lib/excel';
import { editRow } from '../lib/nav';
import ChartBox from '../components/ChartBox';
import { Pills, pager } from '../components/ui';

// Agency book: shared by the founders. Same rules as the agency Excel:
// Earning, Expense, Investment, Withdrawal and Transfer; expenses a founder pays personally count as
// that founder's investment; a fair-share check against the agreed split; salary tracking.
type AgImport = ReturnType<typeof parseAgencyWorkbook>;
interface BodyProps { importCard: ReactNode; setImp: (i: AgImport | null) => void }
const TABS: Array<[string, string]> = [['over', 'Overview'], ['tx', 'Transactions'], ['emp', 'Employees'], ['fnd', 'Founders'], ['mon', 'Monthly'], ['agset', 'Settings']];

export default function Agency() {
  const [imp, setImp] = useState<AgImport | null>(null); // an Excel file waiting for confirmation
  const importCard = imp ? <ImportCard imp={imp} onCancel={() => setImp(null)} onDone={() => setImp(null)} /> : null;
  if (!AG.id) return <Start importCard={importCard} setImp={setImp} />;
  const Body = ({ over: Over, tx: Tx, emp: Emp, fnd: Fnd, mon: Mon, agset: AgSet } as Record<string, (p: BodyProps) => JSX.Element>)[ui.agt] ?? Over;
  return (
    <>
      <Pills items={TABS} value={ui.agt} onPick={(k) => setUI({ agt: k })} />
      <Body importCard={importCard} setImp={setImp} />
    </>
  );
}

const pickAgencyFile = (setImp: BodyProps['setImp']) => run(async (e: ChangeEvent<HTMLInputElement>) => {
  const input = e.target, file = input.files?.[0];
  if (!file) return;
  setImp(parseAgencyWorkbook(await ensureXLSX(), await file.arrayBuffer()));
  input.value = '';
});

function Start({ importCard, setImp }: BodyProps) {
  const [s, setS] = useState({ an1: 'Agency', af1: '', ap1: 50, af2: '', ap2: 50 });
  const u = bind(setS);
  const create = run(async () => {
    const f1 = s.af1.trim(), f2 = s.af2.trim();
    if (!f1 || !f2) throw new Error('Enter both founder names.');
    const cfg = { founders: [{ name: f1, pct: +s.ap1 || 0 }, { name: f2, pct: +s.ap2 || 0 }], countPersonal: true, openCash: 0 };
    const j = await api('POST', '/agency', { name: s.an1, cfg });
    await saveCfg({ agencyId: j.id });
    await loadAgency();
  });
  return (
    <>
      {importCard}
      <div className="cols">
        <div className="c"><b>Bring in your agency Excel</b>
          <p><small>Reads Transactions, Employees and Settings from Total_Agency_Budget_Report_Smart_v2.xlsx and creates the book for you. You see a preview first.</small></p>
          <label>Choose the .xlsx file<input type="file" accept=".xlsx" onChange={pickAgencyFile(setImp)} style={{ height: 'auto', padding: 6 }} /></label>
        </div>
        <div className="c"><b>Or start an empty book</b>
          <div className="form">
            <label>Agency name<input value={s.an1} onChange={u('an1')} /></label>
            <label>Founder 1<input value={s.af1} onChange={u('af1')} /></label>
            <label>Founder 1 share, %<input type="number" value={s.ap1} onChange={u('ap1')} /></label>
            <label>Founder 2<input value={s.af2} onChange={u('af2')} /></label>
            <label>Founder 2 share, %<input type="number" value={s.ap2} onChange={u('ap2')} /></label>
          </div>
          <button onClick={create}>Create the book</button>
        </div>
      </div>
    </>
  );
}

function ImportCard({ imp, onCancel, onDone }: { imp: AgImport; onCancel: () => void; onDone: () => void }) {
  const types: Record<string, number> = {};
  imp.tx.forEach((r) => (types[r.type] = (types[r.type] || 0) + r.amt));
  const go = run(async () => {
    if (AG.id && !confirm('This replaces the transactions and employees in "' + AG.name + '". Continue?')) return;
    let id = AG.id;
    if (!id) {
      id = (await api('POST', '/agency', { name: 'Agency', cfg: imp.cfg })).id;
      await saveCfg({ agencyId: id });
    } else await api('PUT', '/agency/' + id, { name: AG.name, cfg: { ...AG.cfg, ...imp.cfg } });
    const CH = 1500, steps = Math.max(1, Math.ceil(Math.max(imp.tx.length, imp.emp.length) / CH));
    for (let i = 0; i < steps; i++) await api('POST', `/agency/${id}/import`, { replace: i === 0, tx: imp.tx.slice(i * CH, (i + 1) * CH), emp: imp.emp.slice(i * CH, (i + 1) * CH) });
    await loadAgency();
    setUI({ agt: 'over' });
    onDone();
  });
  return (
    <div className="c" style={{ borderColor: 'var(--g)' }}><b>Ready to import</b>
      <p>{imp.tx.length} transactions and {imp.emp.length} employees. Founders: {imp.cfg.founders.map((x) => x.name + ' ' + x.pct + '%').join(', ')}.{imp.skipped ? ' ' + imp.skipped + ' incomplete rows were left out.' : ''}</p>
      <table className="n"><tbody>
        <tr><th>Type</th><th>Amount</th></tr>
        {Object.entries(types).map(([k, v]) => <tr key={k}><td>{k}</td><td>{f(v)}</td></tr>)}
      </tbody></table><br />
      <button onClick={go}>{AG.id ? 'Replace this book with the file' : 'Create the book and import'}</button> <button className="g" onClick={onCancel}>Cancel</button>
    </div>
  );
}

const Stat = ({ l, v, s, neg }: { l: ReactNode; v: number | string; s?: ReactNode; neg?: boolean }) => <div><small>{l}</small><div className={'n ' + (neg && typeof v === 'number' && v < 0 ? 'neg' : '')}>{typeof v === 'number' ? bdt(v) : v}</div><small>{s}</small></div>;

function Over() {
  const k = agCalc(), c = AG.cfg, cat: Record<string, number> = {};
  AG.tx.filter((r) => r.type === 'Expense').forEach((r) => (cat[r.cat || 'Other'] = (cat[r.cat || 'Other'] || 0) + r.amt));
  const under = k.founders.filter((x) => x.diff < -0.5), over = k.founders.filter((x) => x.diff > 0.5);
  const settle = under.length && over.length ? `${under[0].name} is under-funded by ${f(-under[0].diff)}. To square up, ${under[0].name} puts in ${f(-under[0].diff)} more or ${over[0].name} takes ${f(-under[0].diff)} out.` : 'Both founders are at their agreed share.';
  return (
    <>
      {k.checks.length ? <div className="note"><b>{k.checks.length} thing{k.checks.length > 1 ? 's' : ''} to fix.</b> <small>{k.checks.slice(0, 4).join('; ')}{k.checks.length > 4 ? '; and more on the Transactions tab' : ''}</small></div> : null}
      <div className="stats">
        <Stat l="Client revenue" v={k.totRev} s="all earnings" />
        <Stat l="Operating expense" v={k.totExp} s="excludes founder investment" />
        <Stat l="Operating profit" v={k.profit} s="revenue minus expense" neg />
        <Stat l="Company cash" v={k.cash} s="includes founder funding" neg />
        <Stat l="Runway" v={k.runway == null ? 'n/a' : k.runway.toFixed(1) + ' months'} s={'at ' + f(k.avgExp) + ' a month'} />
      </div>
      <div className="stats">
        <Stat l="Founder funding" v={k.totNet} s="net of withdrawals" />
        {k.founders.map((x) => <Stat key={x.name} l={x.name + ' net contribution'} v={x.net} s={'fair share ' + f(x.fair)} />)}
        <Stat l="Salary paid" v={k.salary} s={k.totExp ? 'share of expense ' + pct(k.salary / k.totExp) : ''} />
        <Stat l="Active employees" v={k.active + ' of ' + k.emps.length} s="on the team list" />
      </div>
      <div className="split">
        <div className="c"><b>Revenue and expense by month</b>
          <ChartBox tall type="bar" data={{ labels: k.months.map((m) => m.m), datasets: [
            { label: 'Revenue', data: k.months.map((m) => m.rev), backgroundColor: PAL[0], borderRadius: 4 },
            { label: 'Expense', data: k.months.map((m) => m.exp), backgroundColor: PAL[4], borderRadius: 4 }] }} />
        </div>
        <div className="c"><b>Expense by category</b>
          <ChartBox tall type="doughnut" options={{ cutout: '60%' }} data={{ labels: Object.keys(cat), datasets: [{ data: Object.values(cat), backgroundColor: PAL.slice(), borderWidth: 0 }] }} />
        </div>
      </div>
      <div className="c"><b>Founder balance</b><p>{settle}</p><small>Agreed split: {c.founders.map((x) => x.name + ' ' + x.pct + '%').join(', ')}. See the Founders tab for the working.</small></div>
    </>
  );
}

// ---- transactions ----------------------------------------------------------
function TxForm({ e }: { e: AgTx | null }) {
  const c = AG.cfg, v = (k: keyof AgTx, d: string | number = ''): string | number => (e ? (e[k] as string | number | null) ?? d : d);
  const [s, setS] = useState({ d: e ? e.d : today(), type: v('type', 'Expense'), cat: v('cat', 'Operational Cost'), descr: v('descr'), founder: v('founder', 'N/A'), amt: v('amt'), emp: v('emp'), note: v('note') });
  const u = bind(setS);
  const cats = [...new Set([...AGCATS, ...AG.tx.map((r) => r.cat).filter((x): x is string => !!x), String(s.cat)])];
  const opt = (list: string[]) => list.map((x) => <option key={x}>{x}</option>);
  const save = run(async () => {
    if (e) await api('PUT', `/agency/${AG.id}/tx/${e.id}`, s);
    else await api('POST', `/agency/${AG.id}/tx`, s);
    setUI({ agTxEdit: null, fk: ui.fk + 1 });
    await loadAgency();
  });
  return (
    <>
      <div className="stack">
        <label>Date<input type="date" value={s.d} onChange={u('d')} /></label>
        <label>Type<select value={s.type} onChange={u('type')}>{opt(AGTYPES)}</select></label>
        <label>Category<select value={s.cat} onChange={u('cat')}>{opt(cats)}</select></label>
        <label>Description<input value={s.descr} onChange={u('descr')} /></label>
        <label>Founder (who invested, paid or received)<select value={s.founder} onChange={u('founder')}>{opt(['N/A', ...c.founders.map((x) => x.name)])}</select></label>
        <label>Amount<input type="number" step="any" value={s.amt} onChange={u('amt')} /></label>
        <label>Employee (for salary)<select value={s.emp} onChange={u('emp')}><option value="">None</option>{opt(AG.emp.map((x) => x.name))}</select></label>
        <label>Notes<input value={s.note} onChange={u('note')} /></label>
      </div>
      <button onClick={save}>{e ? 'Save changes' : 'Add transaction'}</button>{e ? <> <button className="g" onClick={() => setUI({ agTxEdit: null })}>Cancel</button></> : null}
      <p><small>Transfer: choose the founder who <b>received</b> the money. An expense with a founder named counts as that founder’s investment.</small></p>
    </>
  );
}

const agDelTx = (id: number) => run(async () => {
  if (!confirm('Delete this transaction?')) return;
  await api('DELETE', `/agency/${AG.id}/tx/${id}`);
  await loadAgency();
})();

function Tx() {
  const e = ui.agTxEdit && AG.tx.find((r) => r.id === ui.agTxEdit), agf = ui.agf;
  const months = [...new Set(AG.tx.map((r) => mo(r.d)))].sort().reverse();
  const q = agf.q.trim().toLowerCase();
  const shown = AG.tx.slice().sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : (b.id ?? 0) - (a.id ?? 0))).filter((r) => (!agf.m || mo(r.d) === agf.m) && (!agf.t || r.type === agf.t) && (!q || [r.descr, r.cat, r.emp, r.note, r.founder].join(' ').toLowerCase().includes(q)));
  const [qv, setQv] = useState(agf.q), set = (patch: Partial<Ui['agf']>): void => setUI({ agf: { ...agf, ...patch } });
  const pg = pager('ag', shown);
  return (
    <div className="side2">
      <div className="c"><b>{e ? 'Edit transaction' : 'Add transaction'}</b><TxForm key={'t' + (ui.agTxEdit || '') + ui.fk} e={e || null} /></div>
      <div className="c w">
        <div className="hd"><b>Transactions</b>
          <span>
            <select value={agf.m} onChange={(x) => set({ m: x.target.value })}><option value="">All months</option>{months.map((m) => <option key={m}>{m}</option>)}</select>
            <select value={agf.t} onChange={(x) => set({ t: x.target.value })}><option value="">All types</option>{AGTYPES.map((t) => <option key={t}>{t}</option>)}</select>
            <input placeholder="Search" value={qv} style={{ width: 140 }} onChange={(x) => setQv(x.target.value)} onBlur={() => qv !== agf.q && set({ q: qv })} onKeyDown={(x) => x.key === 'Enter' && set({ q: qv })} />
          </span>
        </div>
        <small>{shown.length} transactions, total {f(sum(shown, (r) => r.amt))}</small>
        <table><tbody>
          <tr><th>Date</th><th>Type</th><th>Category</th><th>Description</th><th>Founder</th><th style={{ textAlign: 'right' }}>Amount</th><th></th></tr>
          {pg.rows.map((r) => (
            <tr key={r.id}>
              <td className="dt">{r.d.slice(0, 7)}</td><td>{r.type}</td><td>{r.cat}</td><td>{r.descr}{r.emp ? <> <small>({r.emp})</small></> : null}</td><td>{r.founder}</td><td style={{ textAlign: 'right' }}>{f(r.amt)}</td>
              <td style={{ whiteSpace: 'nowrap' }}>{r.src ? <span className="tag">From ledger</span> : <><button className="g" onClick={() => editRow('agTxEdit', r.id ?? null)}>Edit</button> <button className="d" onClick={() => agDelTx(r.id!)}>Delete</button></>}</td>
            </tr>
          ))}
        </tbody></table>
        {pg.bar}
      </div>
    </div>
  );
}

// ---- employees -------------------------------------------------------------
function EmpForm({ e }: { e: AgEmp | null }) {
  const v = (k: keyof AgEmp, d: string | number = ''): string | number => (e ? (e[k] as string | number | null) ?? d : d);
  const [s, setS] = useState({ name: v('name'), desig: v('desig'), started: v('started'), ended: v('ended'), monthly: v('monthly') });
  const u = bind(setS);
  const save = run(async () => {
    if (e) await api('PUT', `/agency/${AG.id}/emp/${e.id}`, s);
    else await api('POST', `/agency/${AG.id}/emp`, s);
    setUI({ agEmpEdit: null, fk: ui.fk + 1 });
    await loadAgency();
  });
  return (
    <>
      <div className="stack">
        <label>Name<input value={s.name} onChange={u('name')} /></label>
        <label>Designation<input value={s.desig} onChange={u('desig')} /></label>
        <label>Started<input type="date" value={s.started} onChange={u('started')} /></label>
        <label>Ended<input type="date" value={s.ended} onChange={u('ended')} /></label>
        <label>Agreed monthly salary (optional)<input type="number" step="any" value={s.monthly} onChange={u('monthly')} /></label>
      </div>
      <button onClick={save}>{e ? 'Save changes' : 'Add employee'}</button>{e ? <> <button className="g" onClick={() => setUI({ agEmpEdit: null })}>Cancel</button></> : null}
    </>
  );
}
const agDelEmp = (id: number) => run(async () => {
  if (!confirm('Delete this employee? Their salary transactions stay.')) return;
  await api('DELETE', `/agency/${AG.id}/emp/${id}`);
  await loadAgency();
})();

function Emp() {
  const k = agCalc(), e = ui.agEmpEdit && AG.emp.find((x) => x.id === ui.agEmpEdit);
  const salM = [...new Set(AG.tx.filter((r) => r.type === 'Expense' && r.cat === 'Salary').map((r) => mo(r.d)))].sort();
  const sal = (n: string, m: string): number => sum(AG.tx.filter((r) => r.type === 'Expense' && r.cat === 'Salary' && r.emp === n && mo(r.d) === m), (r) => r.amt);
  const stColor: Record<string, string> = { Active: 'var(--g)', Left: 'var(--mute)', 'Not joined': 'var(--a)' };
  return (
    <div className="side2">
      <div className="c"><b>{e ? 'Edit employee' : 'Add employee'}</b><EmpForm key={'e' + (ui.agEmpEdit || '') + ui.fk} e={e || null} /></div>
      <div>
        <div className="c w"><b>Team</b>
          <table className="n"><tbody>
            <tr><th>Name</th><th>Status</th><th>Started</th><th>Ended</th><th>Paid</th><th>Months</th><th>Avg a month</th><th>Agreed</th><th>Earned to date</th><th>Outstanding</th><th>Share</th><th></th></tr>
            {k.emps.length ? k.emps.map((x) => (
              <tr key={x.e.id}>
                <td>{x.e.name}<br /><small>{x.e.desig}</small></td><td style={{ textAlign: 'right', color: stColor[x.status] ?? '' }}>{x.status}</td><td>{x.e.started || ''}</td><td>{x.e.ended || ''}</td>
                <td>{f(x.paid)}</td><td>{x.months.toFixed(2)}</td><td>{x.avg == null ? '' : f(x.avg)}</td><td>{x.e.monthly == null ? '' : f(x.e.monthly)}</td><td>{x.earned == null ? '' : f(x.earned)}</td>
                <td className={(x.owed ?? 0) < 0 ? 'neg' : ''}>{x.owed == null ? '' : f(x.owed)}</td><td>{pct(x.share)}</td>
                <td style={{ whiteSpace: 'nowrap' }}><button className="g" onClick={() => editRow('agEmpEdit', x.e.id ?? null)}>Edit</button> <button className="d" onClick={() => agDelEmp(x.e.id!)}>Delete</button></td>
              </tr>
            )) : <tr><td colSpan={12}>No employees yet.</td></tr>}
          </tbody></table>
          <small>Outstanding is what the agreed salary says you owe so far minus what was paid. A negative number means overpaid.</small>
        </div>
        <div className="c w"><b>Salary paid by month</b>
          <table className="n"><tbody>
            <tr><th>Employee</th>{salM.map((m) => <th key={m}>{m}</th>)}<th>Total</th></tr>
            {k.emps.map((x) => <tr key={x.e.id}><td>{x.e.name}</td>{salM.map((m) => <td key={m}>{sal(x.e.name, m) ? f(sal(x.e.name, m)) : ''}</td>)}<td>{f(x.paid)}</td></tr>)}
          </tbody></table>
        </div>
      </div>
    </div>
  );
}

// ---- founders and months ---------------------------------------------------
function Fnd() {
  const k = agCalc(), F = k.founders, cum = F.map(() => 0);
  return (
    <>
      <div className="c w"><b>Who has put in what</b>
        <p><small>Net contribution = capital invested + expenses paid personally − withdrawals + transfers received from the other founder − transfers received.</small></p>
        <table className="n"><tbody>
          <tr><th>Founder</th><th>Agreed share</th><th>Capital invested</th><th>Paid personally</th><th>Withdrawals</th><th>Transfers (net)</th><th>Net contribution</th><th>Actual share</th><th>Fair share</th><th>Over (+) / under (−)</th></tr>
          {F.map((x) => <tr key={x.name}><td>{x.name}</td><td>{x.pct}%</td><td>{f(x.capital)}</td><td>{f(x.pexp)}</td><td>{f(x.wd)}</td><td>{f(x.trf)}</td><td>{f(x.net)}</td><td>{pct(x.share)}</td><td>{f(x.fair)}</td><td className={x.diff < 0 ? 'neg' : ''}>{f(x.diff)}</td></tr>)}
          <tr className="tot"><td>Total</td><td>{sum(F, (x) => x.pct)}%</td><td>{f(sum(F, (x) => x.capital))}</td><td>{f(sum(F, (x) => x.pexp))}</td><td>{f(sum(F, (x) => x.wd))}</td><td>{f(sum(F, (x) => x.trf))}</td><td>{f(k.totNet)}</td><td></td><td></td><td></td></tr>
        </tbody></table>
      </div>
      <div className="c w"><b>Month by month</b>
        <table className="n"><tbody>
          <tr><th>Month</th>{F.map((x) => <th key={x.name + 't'}>{x.name}<br />this month</th>)}{F.map((x) => <th key={x.name + 'c'}>{x.name}<br />cumulative</th>)}<th>Total cumulative</th></tr>
          {k.months.map((m) => {
            m.fn.forEach((x, i) => (cum[i] += x.net));
            return <tr key={m.m}><td>{m.m}</td>{m.fn.map((x, i) => <td key={'t' + i}>{f(x.net)}</td>)}{cum.map((x, i) => <td key={'c' + i}>{f(x)}</td>)}<td>{f(sum(cum, (x) => x))}</td></tr>;
          })}
        </tbody></table>
      </div>
    </>
  );
}

function Mon() {
  const k = agCalc(), cats = [...new Set(AG.tx.filter((r) => r.type === 'Expense').map((r) => r.cat || 'Other'))].sort();
  const e = (cat: string, m: string): number => sum(AG.tx.filter((r) => r.type === 'Expense' && (r.cat || 'Other') === cat && mo(r.d) === m), (r) => r.amt);
  return (
    <>
      <div className="c w"><b>Monthly summary (BDT)</b>
        <table className="n"><tbody>
          <tr><th>Month</th><th>Revenue</th><th>Founder investment (net)</th><th>Total inflow</th><th>Operating expense</th><th>Net cash flow</th><th>Profit</th><th>Expense ÷ revenue</th><th>Cash balance</th></tr>
          {k.months.map((m) => <tr key={m.m}><td>{m.m}</td><td>{f(m.rev)}</td><td>{f(m.invNet)}</td><td>{f(m.inflow)}</td><td>{f(m.exp)}</td><td className={m.net < 0 ? 'neg' : ''}>{f(m.net)}</td><td className={m.profit < 0 ? 'neg' : ''}>{f(m.profit)}</td><td>{m.rev ? pct(m.exp / m.rev) : ''}</td><td>{f(m.cash)}</td></tr>)}
          <tr className="tot"><td>Total</td><td>{f(k.totRev)}</td><td>{f(sum(k.months, (m) => m.invNet))}</td><td>{f(sum(k.months, (m) => m.inflow))}</td><td>{f(k.totExp)}</td><td>{f(sum(k.months, (m) => m.net))}</td><td>{f(k.profit)}</td><td></td><td>{f(k.cash)}</td></tr>
        </tbody></table>
      </div>
      <div className="c w"><b>Expense by category</b>
        <table className="n"><tbody>
          <tr><th>Category</th>{k.months.map((m) => <th key={m.m}>{m.m}</th>)}<th>Total</th></tr>
          {cats.length ? cats.map((c) => <tr key={c}><td>{c}</td>{k.months.map((m) => <td key={m.m}>{e(c, m.m) ? f(e(c, m.m)) : ''}</td>)}<td>{f(sum(k.months, (m) => e(c, m.m)))}</td></tr>) : <tr><td>No expenses yet</td></tr>}
        </tbody></table>
      </div>
    </>
  );
}

// ---- settings, people, import ---------------------------------------------
const agRemoveMember = (u: string) => run(async () => {
  if (!confirm(`Remove ${u} from this book?`)) return;
  await api('DELETE', `/agency/${AG.id}/members/${encodeURIComponent(u)}`);
  await loadAgency();
})();
const agDelBook = run(async () => {
  if (!confirm('Delete the whole Agency book for everyone? This cannot be undone.')) return;
  await api('DELETE', '/agency/' + AG.id);
  await saveCfg({ agencyId: null });
  await loadAgency();
  setUI({ agt: 'over' });
});
const agExport = run(async () => {
  const X = await ensureXLSX(), wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, X.utils.json_to_sheet(AG.tx.map((r) => ({ Date: r.d, Type: r.type, Category: r.cat, Description: r.descr, Founder: r.founder, Amount: r.amt, Employee: r.emp, Notes: r.note }))), 'Transactions');
  X.utils.book_append_sheet(wb, X.utils.json_to_sheet(AG.emp.map((e) => ({ Name: e.name, Designation: e.desig, Started: e.started, Ended: e.ended, 'Agreed monthly salary': e.monthly }))), 'Employees');
  saveWorkbook(X, wb, `agency-${today()}.xlsx`);
});

function AgSet({ importCard, setImp }: BodyProps) {
  const c = AG.cfg, me = W.cfg.agFounder;
  const [s, setS] = useState({ as0: AG.name, as1: c.founders[0]?.name ?? '', as2: c.founders[0]?.pct ?? 50, as3: c.founders[1]?.name ?? '', as4: c.founders[1]?.pct ?? 50, as5: c.countPersonal ? '1' : '0', as6: c.openCash, as7: (c.firstMonth || '').slice(0, 7), as8: c.reportDate, as9: me || '' });
  const [member, setMember] = useState(''), [inviteCode, setInviteCode] = useState('');
  const makeInvite = run(async () => setInviteCode((await api('POST', `/agency/${AG.id}/invite`)).code));
  const u = bind(setS);
  const I = (k: keyof typeof s, label: string, type = 'text', hint = '') => <label>{label}<input type={type} step={type === 'number' ? 'any' : undefined} value={s[k] ?? ''} onChange={u(k)} />{hint ? <small>{hint}</small> : null}</label>;
  const save = run(async () => {
    const f1 = s.as1.trim(), f2 = s.as3.trim();
    if (!f1 || !f2) throw new Error('Both founders need a name.');
    const cfg = { ...AG.cfg, founders: [{ name: f1, pct: +s.as2 || 0 }, { name: f2, pct: +s.as4 || 0 }], countPersonal: s.as5 === '1', openCash: +s.as6 || 0, firstMonth: s.as7 ? s.as7 + '-01' : '', reportDate: s.as8 || '' };
    await api('PUT', '/agency/' + AG.id, { name: s.as0 || AG.name, cfg });
    await saveCfg({ agFounder: s.as9 });
    await loadAgency();
  });
  const addMember = run(async () => {
    await api('POST', `/agency/${AG.id}/members`, { u: member });
    setMember('');
    await loadAgency();
  });
  return (
    <>
      {importCard}
      <div className="cols">
        <form className="c" onSubmit={(e) => { e.preventDefault(); save(); }}><b>Agency settings</b>
          <div className="form">
            {I('as0', 'Agency name')}{I('as1', 'Founder 1')}{I('as2', 'Founder 1 share, %', 'number')}{I('as3', 'Founder 2')}{I('as4', 'Founder 2 share, %', 'number')}
            <label>Count expenses a founder paid personally as investment<select value={s.as5} onChange={u('as5')}><option value="1">Yes</option><option value="0">No</option></select></label>
            {I('as6', 'Opening company cash', 'number')}{I('as7', 'First month tracked', 'month')}{I('as8', 'Report date', 'date', 'Blank = today. Used for employee months.')}
            <label>Who am I<select value={s.as9} onChange={u('as9')}><option value="">Choose</option>{c.founders.map((x) => <option key={x.name}>{x.name}</option>)}</select><small>Used when you tick “Also record in the Agency book” on a ledger entry.</small></label>
          </div>
          <div className="savebar"><button type="submit">Save settings</button></div>
        </form>
        <div className="c"><b>People with access</b>
          <p><small>Everyone listed here can see and change this book, and nothing else of yours. A founder needs their own account first.</small></p>
          <table><tbody>
            <tr><th>Username</th><th></th></tr>
            {AG.members.map((m) => <tr key={m.u}><td>{m.u}{m.owner ? <> <span className="tag">Owner</span></> : null}</td><td style={{ textAlign: 'right' }}>{AG.mine && !m.owner ? <button className="d" onClick={() => agRemoveMember(m.u)}>Remove</button> : null}</td></tr>)}
          </tbody></table>
          <div className="form"><label>Add by username<input autoCapitalize="off" value={member} onChange={(x) => setMember(x.target.value)} /></label></div>
          <button onClick={addMember}>Give access</button> <button className="g" onClick={makeInvite}>Make an invite code</button>
          {inviteCode ? <p>Invite code: <b style={{ letterSpacing: 2 }}>{inviteCode}</b> <small>For someone without an account. They enter it when they sign up or under Settings › Join. It works once.</small></p> : null}
        </div>
        <div className="c"><b>Data</b>
          <p><small>Importing replaces the transactions and employees in this book (entries that came from a personal ledger stay).</small></p>
          <div className="form"><label>Import from Excel (.xlsx)<input type="file" accept=".xlsx" onChange={pickAgencyFile(setImp)} style={{ height: 'auto', padding: 6 }} /></label></div>
          <button className="g" onClick={agExport}>Download Excel</button> {AG.mine ? <button className="d" onClick={agDelBook}>Delete this book</button> : null}
        </div>
      </div>
    </>
  );
}
