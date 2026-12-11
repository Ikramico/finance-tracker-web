import { useState } from 'react';
import { bind } from '../lib/form';
import { D, W, ui, setUI } from '../lib/state';
import { run, saveCfg, delL } from '../lib/actions';
import { f, sum, mo, today, nextM } from '../lib/core';
import { PAL } from '../lib/theme';
import { loanInfo } from '../lib/calc';
import { loanRows } from '../lib/ledger';
import { editRow } from '../lib/nav';
import ChartBox from '../components/ChartBox';
import { Paged, LR, RingCell } from '../components/ui';
import { LoanForm } from '../components/Forms';

// Loans: register, repayment progress and the instalment schedule.
function RegisterForm() {
  const cm = mo(today()), idx = ui.editLoan, e = idx != null && idx >= 0 ? W.cfg.loans[idx] : null;
  const [s, setS] = useState({ n: e ? e.name : '', p: e ? e.principal : '', r: e ? e.rate : 0, m: e ? e.months : 12, f: e ? e.first : nextM(cm, 1), b: e ? e.before || 0 : 0 });
  const u = bind(setS);
  const save = run(async () => {
    const L = { name: s.n.trim(), principal: +s.p, rate: +s.r || 0, months: Math.max(1, +s.m || 12), first: s.f, before: +s.b || 0 };
    if (!L.name || !(L.principal > 0)) throw new Error('Loan name and a principal above zero are required.');
    const list = W.cfg.loans.slice();
    if (e && idx != null) list[idx] = L;
    else list.push(L);
    await saveCfg({ loans: list });
    setUI({ editLoan: null });
  });
  return (
    <div className="c"><b>{e ? 'Edit loan' : idx === -1 ? 'New loan' : 'Add a loan'}</b>
      <div className="form">
        <label>Loan name<input value={s.n} onChange={u('n')} /></label>
        <label>Original amount<input type="number" step="any" value={s.p} onChange={u('p')} /></label>
        <label>Annual interest % (flat)<input type="number" step="any" value={s.r} onChange={u('r')} /></label>
        <label>Months to repay<input type="number" value={s.m} onChange={u('m')} /></label>
        <label>First instalment month<input type="month" value={s.f} onChange={u('f')} /></label>
        <label>Already repaid before you started recording<input type="number" step="any" value={s.b} onChange={u('b')} /></label>
      </div>
      <button onClick={save}>{e ? 'Save loan' : 'Add loan'}</button>{idx != null ? <> <button className="g" onClick={() => setUI({ editLoan: null })}>Cancel</button></> : null}
    </div>
  );
}

const delLoan = (i: number) => run(async () => {
  if (!confirm('Remove this loan from the register? Your recorded payments are not deleted.')) return;
  await saveCfg({ loans: W.cfg.loans.filter((_, j) => j !== i) });
})();

const Kpi = ({ l, v }: { l: string; v: number }) => <div className="c"><small>{l}</small><div className="n">{f(v)}</div></div>;

export default function Loans() {
  const li = loanInfo(), cm = mo(today());
  const total = sum(li, (x) => x.total), paid = sum(li, (x) => x.paid), owed = sum(li, (x) => x.owed);
  const months = [...new Set(li.flatMap((x) => Object.keys(x.sch)))].sort();
  const le = ui.editLn && D.led.find((r) => r.id === ui.editLn);
  return (
    <>
      <div className="g2">
        <Kpi l="Total to repay" v={total} /><Kpi l="Paid so far" v={paid} /><Kpi l="Still owed" v={owed} /><Kpi l="Due next month" v={sum(li, (x) => x.sch[nextM(cm, 1)] || 0)} />
      </div>
      <div className="side2">
        <div className="c"><b>{le ? 'Edit entry' : 'Record a payment'}</b><LoanForm key={'l' + (ui.editLn || '') + ui.fk} p="l" e={le || null} /></div>
        <div>
          <div className="c"><b>Paid and still owed</b>
            <ChartBox type="bar" options={{ indexAxis: 'y', scales: { x: { stacked: true }, y: { stacked: true } } }} data={{ labels: li.map((x) => x.L.name), datasets: [
              { label: 'Paid', data: li.map((x) => x.paid), backgroundColor: PAL[0], borderRadius: 4 },
              { label: 'Still owed', data: li.map((x) => x.owed), backgroundColor: PAL[4], borderRadius: 4 }] }} />
          </div>
          <div className="c w"><b>Payments and borrowing</b>
            <Paged id="loan" rows={loanRows()} empty={<p>Nothing recorded yet.</p>}>
              {(r) => (
                <LR key={r.id} pill={r.cat === 'New loan' ? 'Borrowed' : 'Paid'} title={<>{r.party}{r.note ? ' · ' + r.note : ''}</>} small={r.d} amt={r.amt}>
                  <button className="g" onClick={() => editRow('editLn', r.id)}>Edit</button> <button className="d" onClick={() => delL(r.id)}>Delete</button>
                </LR>
              )}
            </Paged>
          </div>
        </div>
      </div>
      <div className="c w"><b>Loan register</b>
        <table><tbody>
          <tr><th>Loan</th><th>Borrowed later</th><th>Total to repay</th><th>Paid</th><th>Still owed</th><th>Repaid</th><th>Last month</th><th></th></tr>
          {li.length ? li.map((x, i) => (
            <tr key={i}>
              <td>{x.L.name}{x.overdue ? <> <span className="neg">overdue {f(x.overdue)}</span></> : null}</td>
              <td>{f(x.added)}</td><td>{f(x.total)}</td><td>{f(x.paid)}</td><td>{f(x.owed)}</td><td><RingCell v={x.pct} /></td><td>{x.end}</td>
              <td><button className="g" onClick={() => setUI({ editLoan: i })}>✎</button> <button className="g" onClick={() => delLoan(i)}>×</button></td>
            </tr>
          )) : <tr><td colSpan={8}>No loans yet. Add one below.</td></tr>}
        </tbody></table>
        <small>Payments come from what you record above. “Borrowed later” is everything you recorded as borrowed for that loan; it is added to the original amount. Months up to now show what you really paid; later months share the remaining balance evenly.</small>
      </div>
      <RegisterForm key={'r' + ui.editLoan} />
      <div className="c w"><b>Instalment schedule</b>
        <table className="n"><tbody>
          <tr><th>Month</th>{li.map((x, i) => <th key={i}>{x.L.name}</th>)}<th>Total</th></tr>
          {months.length ? months.map((m) => (
            <tr key={m} style={m === cm ? { fontWeight: 700 } : undefined}>
              <td>{m}{m <= cm ? <> <small>paid</small></> : null}</td>{li.map((x, i) => <td key={i}>{f(x.sch[m] || 0)}</td>)}<td>{f(sum(li, (x) => x.sch[m] || 0))}</td>
            </tr>
          )) : <tr><td>Nothing scheduled</td></tr>}
        </tbody></table>
      </div>
    </>
  );
}
