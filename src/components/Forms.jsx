import { useState } from 'react';
import { W, D, AG, ui, setUI } from '../lib/state.js';
import { api, run, load, loadAgency, saveCfg, toast } from '../lib/actions.js';
import { today, nextM, mo } from '../lib/core.js';
import { EXP, ecats } from '../lib/calc.js';
import { catName, suggestCat, otherRows, srcName } from '../lib/ledger.js';
import { AGCATS, AGTYPE_CAT } from '../lib/agency.js';
import { finish, closeAdd } from '../lib/nav.js';

// ---- "Also record in the Agency book" --------------------------------------------------
function useAgencyBox(al) {
  const [on, setOn] = useState(!!al), [type, setType] = useState(al ? al.type : 'Expense'), [cat, setCat] = useState(al ? al.cat : AGTYPE_CAT.Expense), [touched, setTouched] = useState(false);
  return {
    on, type, cat, setCat, setType: (t) => { setType(t); setCat(AGTYPE_CAT[t]); },
    toggle: (v) => { setTouched(true); setOn(v); },
    // Tick the box by itself when the category or note mentions "agency" (until you tick or untick it yourself).
    auto: (text) => { if (!touched) setOn(/agency/i.test(text)); },
    // undefined = no agency box on this form, null = unticked, object = record it
    body: () => {
      if (!on) return null;
      const founder = W.cfg.agFounder;
      if (type !== 'Earning' && !founder) throw new Error('Open the Agency tab > Settings and choose who you are in the Agency book first.');
      return { book: AG.id, type, cat, founder };
    },
  };
}
function AgencyBox({ ag }) {
  return (
    <div className="note" style={{ marginTop: 10 }}>
      <label className="ck"><input type="checkbox" checked={ag.on} onChange={(e) => ag.toggle(e.target.checked)} /> Also record in the Agency book</label>
      <div className="stack" style={{ display: ag.on ? '' : 'none' }}>
        <label>Agency entry type
          <select value={ag.type} onChange={(e) => ag.setType(e.target.value)}>
            <option value="Expense">Expense (I paid it)</option>
            <option value="Investment">Investment (I put money in)</option>
            <option value="Earning">Earning (client paid)</option>
          </select>
        </label>
        <label>Agency category
          <select value={ag.cat} onChange={(e) => ag.setCat(e.target.value)}>{AGCATS.map((x) => <option key={x}>{x}</option>)}</select>
        </label>
      </div>
    </div>
  );
}

// ---- expense ------------------------------------------------------------------------
// The form used on the Expense page (p = 'x') and in the + sheet (p = 'q').
export function ExpForm({ p, e }) {
  const names = ecats().map((x) => x.name), cur = e ? catName(e) : '';
  if (cur && !names.includes(cur)) names.push(cur);
  const [amt, setAmt] = useState(e ? String(e.amt) : ''), [note, setNote] = useState(e ? e.note || '' : ''), [cat, setCat] = useState(cur);
  const [manual, setManual] = useState(!!e), [d, setDate] = useState(e ? e.d : today());
  const ag = useAgencyBox(e && D.agl.find((x) => x.src == e.id));
  const showAg = AG.id && !(e && e.link);

  const onNote = (v) => {
    setNote(v);
    const s = manual ? '' : suggestCat(v); // a category you picked yourself is not changed by the note
    if (s) setCat(s);
    ag.auto((s || cat) + ' ' + v);
  };
  const pick = (n) => { setManual(true); setCat(n); ag.auto(n + ' ' + note); };
  const save = run(async () => {
    const a = +amt;
    if (!(a > 0)) throw new Error('Enter an amount above zero.');
    if (!cat) throw new Error('Pick a category.');
    if (!d) throw new Error('Choose a date.');
    const b = { d, cat: EXP + cat, amt: a, note }, agb = showAg ? ag.body() : undefined, id = e ? e.id : null;
    if (id) {
      if (agb !== undefined) b.agency = agb;
      await api('PUT', `/ws/${W.id}/led/${id}`, b);
    } else {
      if (agb) b.agency = agb;
      await api('POST', `/ws/${W.id}/led`, b);
    }
    await Promise.all([load(), loadAgency()]);
    finish(p, id ? 'Changes saved' : 'Expense added', { editX: null });
  });
  return (
    <>
      <div className="stack">
        <label>Amount<input type="number" step="any" inputMode="decimal" autoFocus={p === 'q'} value={amt} onChange={(x) => setAmt(x.target.value)} onKeyDown={(x) => x.key === 'Enter' && save()} /></label>
        <label>What for?<input value={note} placeholder="e.g. fish, rickshaw, electricity bill" autoComplete="off" onChange={(x) => onNote(x.target.value)} /></label>
        <div>
          <small>Category{e ? '' : ' (picked from the note, tap to change)'}</small>
          <div className="chips">{names.map((n) => <button key={n} type="button" className={'chip' + (n === cat ? ' on' : '')} onClick={() => pick(n)}>{n}</button>)}</div>
        </div>
        <label>Date<input type="date" value={d} onChange={(x) => setDate(x.target.value)} /></label>
      </div>
      {showAg ? <AgencyBox ag={ag} /> : null}
      <button onClick={save}>{e ? 'Save changes' : 'Add expense'}</button>
      {e && p === 'x' ? <> <button className="g" onClick={() => finish('x', '', { editX: null })}>Cancel</button></> : null}
    </>
  );
}

// ---- earning (money that does not come from the apps) --------------------------------------
// Used on the Earning page (e), the dashboard (d) and in the + sheet (q).
export function EarnForm({ p, e }) {
  const names = [...new Set([...(D.osrc || []).map((s) => s.name), ...otherRows().map(srcName).filter((n) => n !== 'No source')])];
  const [amt, setAmt] = useState(e ? String(e.amt) : ''), [src, setSrc] = useState(e && srcName(e) !== 'No source' ? e.party : '');
  const [note, setNote] = useState(e ? e.note || '' : ''), [d, setDate] = useState(e ? e.d : today());
  const save = run(async () => {
    const a = +amt;
    if (!(a > 0)) throw new Error('Enter an amount above zero.');
    if (!d) throw new Error('Choose a date.');
    const b = { d, cat: 'Other income', amt: a, note, party: src.trim() }, id = e ? e.id : null;
    if (id) await api('PUT', `/ws/${W.id}/led/${id}`, b);
    else await api('POST', `/ws/${W.id}/led`, b);
    await load();
    finish(p, id ? 'Changes saved' : 'Earning added', { editE: null });
  });
  return (
    <>
      <div className="stack">
        <label>Amount<input type="number" step="any" inputMode="decimal" autoFocus={p === 'q'} value={amt} onChange={(x) => setAmt(x.target.value)} onKeyDown={(x) => x.key === 'Enter' && save()} /></label>
        <div>
          <small>Source</small>
          {names.length ? <div className="chips">{names.map((n) => <button key={n} type="button" className={'chip' + (src === n ? ' on' : '')} onClick={() => setSrc(n)}>{n}</button>)}</div> : null}
          <input placeholder="e.g. Agency, Freelance, Job" value={src} autoComplete="off" onChange={(x) => setSrc(x.target.value)} />
        </div>
        <label>Note<input value={note} onChange={(x) => setNote(x.target.value)} /></label>
        <label>Date<input type="date" value={d} onChange={(x) => setDate(x.target.value)} /></label>
      </div>
      <button onClick={save}>{e ? 'Save changes' : 'Add earning'}</button>
      {e && p === 'e' ? <> <button className="g" onClick={() => finish('e', '', { editE: null })}>Cancel</button></> : null}
    </>
  );
}

// ---- loans: a payment, or money you borrowed -----------------------------------------------
// Used on the Loans page (l) and in the + sheet (q).
export function LoanForm({ p, e }) {
  const names = W.cfg.loans.map((l) => l.name);
  const known = e && names.find((n) => n.toLowerCase() === (e.party || '').trim().toLowerCase());
  const [type, setType] = useState(e ? e.cat : names.length ? 'Loan repayment' : 'New loan');
  const [sel, setSel] = useState(e ? known || '__new' : names[0] || '__new'), [ln, setLn] = useState(e && !known ? e.party || '' : '');
  const [amt, setAmt] = useState(e ? String(e.amt) : ''), [note, setNote] = useState(e ? e.note || '' : ''), [d, setDate] = useState(e ? e.d : today());
  const isNew = type === 'New loan';
  const onType = (t) => {
    if (!names.length && t !== 'New loan') t = 'New loan'; // nothing to pay back yet
    setType(t);
    setSel(names.includes(sel) ? sel : names[0] || '__new');
  };
  const save = run(async () => {
    const a = +amt, id = e ? e.id : null, party = sel === '__new' ? ln.trim() : sel;
    if (!(a > 0)) throw new Error('Enter an amount above zero.');
    if (!party) throw new Error(type === 'New loan' ? 'Type the name of the loan.' : 'There is no loan to pay yet. Choose “I borrowed” and name it, or add it in the register below.');
    // A loan that is not in the register yet is added to it; what you borrowed counts towards what you owe.
    if (type === 'New loan' && !W.cfg.loans.some((l) => l.name.trim().toLowerCase() === party.toLowerCase()))
      await saveCfg({ loans: [...W.cfg.loans, { name: party, principal: 0, rate: 0, months: 12, first: nextM(mo(today()), 1), before: 0 }] });
    const b = { d, cat: type, amt: a, note, party };
    if (id) await api('PUT', `/ws/${W.id}/led/${id}`, b);
    else await api('POST', `/ws/${W.id}/led`, b);
    await load();
    finish(p, id ? 'Changes saved' : type === 'New loan' ? 'Borrowing recorded' : 'Payment recorded', { editLn: null });
  });
  return (
    <>
      <div className="stack">
        <label>What happened?
          <select value={type} onChange={(x) => onType(x.target.value)}>
            <option value="Loan repayment">I paid back</option>
            <option value="New loan">I borrowed</option>
          </select>
        </label>
        <label>Loan
          <select value={sel} onChange={(x) => setSel(x.target.value)}>
            {names.map((n) => <option key={n}>{n}</option>)}
            {isNew ? <option value="__new">New loan…</option> : null}
          </select>
        </label>
        <label style={{ display: sel === '__new' ? '' : 'none' }}>New loan name<input value={ln} onChange={(x) => setLn(x.target.value)} /></label>
        <label>Amount<input type="number" step="any" inputMode="decimal" autoFocus={p === 'q'} value={amt} onChange={(x) => setAmt(x.target.value)} onKeyDown={(x) => x.key === 'Enter' && save()} /></label>
        <label>Note<input value={note} onChange={(x) => setNote(x.target.value)} /></label>
        <label>Date<input type="date" value={d} onChange={(x) => setDate(x.target.value)} /></label>
      </div>
      <button onClick={save}>{e ? 'Save changes' : 'Save'}</button>
      {e && p === 'l' ? <> <button className="g" onClick={() => finish('l', '', { editLn: null })}>Cancel</button></> : null}
    </>
  );
}

// Client money that you pass straight on to the agency (your cash does not change).
export function PassCard() {
  const [d, setDate] = useState(today()), [party, setParty] = useState(''), [amt, setAmt] = useState(''), [note, setNote] = useState('');
  if (!AG.id) return null;
  const save = run(async () => {
    await api('POST', `/ws/${W.id}/led`, { kind: 'agency', d, party, amt, note, agency: { book: AG.id } });
    await Promise.all([load(), loadAgency()]);
    setParty(''); setAmt(''); setNote('');
    toast('Recorded');
  });
  return (
    <div className="c">
      <b>Client money passed to the agency</b>
      <p><small>The client pays you and you send all of it on. Two linked entries (your cash does not change) and an Earning in the Agency book.</small></p>
      <div className="stack">
        <label>Date<input type="date" value={d} onChange={(x) => setDate(x.target.value)} /></label>
        <label>Client<input value={party} onChange={(x) => setParty(x.target.value)} /></label>
        <label>Amount<input type="number" step="any" value={amt} onChange={(x) => setAmt(x.target.value)} /></label>
        <label>Note<input value={note} onChange={(x) => setNote(x.target.value)} /></label>
      </div>
      <button onClick={save}>Record</button>
    </div>
  );
}

// ---- the + button: add an expense, an earning or a loan entry from any screen -------------------
export function Sheet() {
  const kind = ui.sheet;
  if (!kind) return null;
  const forms = { exp: <ExpForm key={'q' + ui.fk} p="q" />, earn: <EarnForm key={'q' + ui.fk} p="q" />, loan: <LoanForm key={'q' + ui.fk} p="q" /> };
  return (
    <div className="sheetbg" onClick={closeAdd}>
      <div className="sheetc" onClick={(e) => e.stopPropagation()}>
        <div className="hd"><b className="big">Add</b><button className="g" onClick={closeAdd}>Close</button></div>
        <div className="tabs2">
          {[['exp', 'Expense'], ['earn', 'Earning'], ['loan', 'Loan']].map(([k, v]) => <button key={k} className={kind === k ? 'on' : ''} onClick={() => setUI({ sheet: k })}>{v}</button>)}
        </div>
        {forms[kind]}
      </div>
    </div>
  );
}
