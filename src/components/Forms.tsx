import { useState } from 'react';
import type { AgLink, LedRow } from '../lib/types';
import { W, D, AG, ui, setUI, groupNames, grpOf } from '../lib/state';
import { api, run, load, loadAgency, saveCfg, toast, toStore, wsOfGroup, canWriteGroup } from '../lib/actions';
import { today, nextM, mo } from '../lib/core';
import { EXP, ecats } from '../lib/calc';
import { catName, suggestCat, otherRows, srcName } from '../lib/ledger';
import { AGCATS, AGTYPE_CAT } from '../lib/agency';
import { finish, closeAdd } from '../lib/nav';

type FormProps = { p: string; e?: LedRow | null };
type Bag = Record<string, unknown>;

// ---- "Also record in the Agency book" --------------------------------------------------
function useAgencyBox(al?: AgLink | null) {
  const [on, setOn] = useState(!!al), [type, setType] = useState(al ? al.type : 'Expense'), [cat, setCat] = useState(al ? al.cat : AGTYPE_CAT.Expense), [touched, setTouched] = useState(false);
  return {
    on, type, cat, setCat, setType: (t: string) => { setType(t); setCat(AGTYPE_CAT[t] ?? 'Other'); },
    toggle: (v: boolean) => { setTouched(true); setOn(v); },
    // Tick the box by itself when the category or note mentions "agency" (until you tick or untick it yourself).
    auto: (text: string) => { if (!touched) setOn(/agency/i.test(text)); },
    // undefined = no agency box on this form, null = unticked, object = record it
    body: () => {
      if (!on) return null;
      const founder = W.cfg.agFounder;
      if (type !== 'Earning' && !founder) throw new Error('Open the Agency tab > Settings and choose who you are in the Agency book first.');
      return { book: AG.id, type, cat, founder };
    },
  };
}
function AgencyBox({ ag }: { ag: ReturnType<typeof useAgencyBox> }) {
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
export function ExpForm({ p, e }: FormProps) {
  const names = ecats().map((x) => x.name), cur = e ? catName(e) : '';
  if (cur && !names.includes(cur)) names.push(cur);
  const [amt, setAmt] = useState(e ? String(e.amt) : ''), [note, setNote] = useState(e ? e.note || '' : ''), [cat, setCat] = useState(cur);
  const [manual, setManual] = useState(!!e), [d, setDate] = useState(e ? e.d : today());
  const ag = useAgencyBox(e && D.agl.find((x) => x.src == e.id));
  const showAg = AG.id && !(e && e.link);

  const onNote = (v: string) => {
    setNote(v);
    const s = manual ? '' : suggestCat(v); // a category you picked yourself is not changed by the note
    if (s) setCat(s);
    ag.auto((s || cat) + ' ' + v);
  };
  const pick = (n: string) => { setManual(true); setCat(n); ag.auto(n + ' ' + note); };
  const save = run(async () => {
    const a = +amt;
    if (!(a > 0)) throw new Error('Enter an amount above zero.');
    if (!cat) throw new Error('Pick a category.');
    if (!d) throw new Error('Choose a date.');
    const b: Bag = { d, cat: EXP + cat, amt: a, note }, agb = showAg ? ag.body() : undefined, id = e ? e.id : null;
    if (id) {
      if (agb !== undefined) b.agency = agb;
      await api('PUT', `/ws/${W.id}/led/${id}`, b);
    } else {
      if (agb) b.agency = agb;
      await api('POST', `/ws/${W.id}/led`, b);
    }
    await Promise.all([load(), loadAgency()]);
    finish(p, id ? 'Changes saved' : 'Money out recorded', { editX: null });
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
      <button onClick={save}>{e ? 'Save changes' : 'Add spending'}</button>
      {e && p !== 'q' ? <> <button className="g" onClick={() => finish(p, '')}>Cancel</button></> : null}
    </>
  );
}

// ---- earning (money that does not come from the apps) --------------------------------------
// Used on the Earning page (e), the dashboard (d) and in the + sheet (q).
export function EarnForm({ p, e }: FormProps) {
  const names = [...new Set([...(D.osrc || []).map((s) => s.name), ...otherRows().map(srcName).filter((n) => n !== 'No source')])];
  const [amt, setAmt] = useState(e ? String(e.amt) : ''), [src, setSrc] = useState<string>(e && srcName(e) !== 'No source' ? e.party || '' : '');
  const [note, setNote] = useState(e ? e.note || '' : ''), [d, setDate] = useState(e ? e.d : today());
  const save = run(async () => {
    const a = +amt;
    if (!(a > 0)) throw new Error('Enter an amount above zero.');
    if (!d) throw new Error('Choose a date.');
    const b = { d, cat: 'Other income', amt: a, note, party: src.trim() }, id = e ? e.id : null;
    if (id) await api('PUT', `/ws/${W.id}/led/${id}`, b);
    else await api('POST', `/ws/${W.id}/led`, b);
    await load();
    finish(p, id ? 'Changes saved' : 'Money in recorded', { editE: null });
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
      <button onClick={save}>{e ? 'Save changes' : 'Add income'}</button>
      {e && p !== 'q' ? <> <button className="g" onClick={() => finish(p, '')}>Cancel</button></> : null}
    </>
  );
}

// ---- loans: a payment, or money you borrowed -----------------------------------------------
// Used on the Loans page (l) and in the + sheet (q).
export function LoanForm({ p, e, only }: FormProps & { only?: string }) {
  const names = W.cfg.loans.map((l) => l.name);
  const known = e && names.find((n) => n.toLowerCase() === (e.party || '').trim().toLowerCase());
  const [type, setType] = useState(e ? e.cat : only === 'borrow' ? 'New loan' : only === 'repay' ? 'Loan repayment' : names.length ? 'Loan repayment' : 'New loan');
  const [sel, setSel] = useState(e ? known || '__new' : names[0] || '__new'), [ln, setLn] = useState(e && !known ? e.party || '' : '');
  const [amt, setAmt] = useState(e ? String(e.amt) : ''), [note, setNote] = useState(e ? e.note || '' : ''), [d, setDate] = useState(e ? e.d : today());
  const isNew = type === 'New loan';
  const onType = (t: string) => {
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
        {only ? null : <label>What happened?
          <select value={type} onChange={(x) => onType(x.target.value)}>
            <option value="Loan repayment">I paid back</option>
            <option value="New loan">I borrowed</option>
          </select>
        </label>}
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
      {e && p !== 'q' ? <> <button className="g" onClick={() => finish(p, '')}>Cancel</button></> : null}
    </>
  );
}

// Return or profit paid to you, or your own money put into a group. It belongs to the group (shared groups keep it there).
const GROUP_KIND: Record<string, [string, string, string]> = { return: ['Return: ', 'Return received', 'Add return'], profit: ['Profit share: ', 'Profit share received', 'Add profit share'], invest: ['Invest: ', 'My money invested', 'Add investment'] };
export function GroupMoneyForm({ p, e, kind }: FormProps & { kind: string }) {
  const gn = groupNames().filter(canWriteGroup), [pre, , btn] = GROUP_KIND[kind]!;
  const [g, setG] = useState(e ? grpOf(e) : gn[0]);
  const [amt, setAmt] = useState(e ? String(e.amt) : ''), [note, setNote] = useState(e ? e.note || '' : ''), [d, setDate] = useState(e ? e.d : today());
  const save = run(async () => {
    const a = +amt;
    if (!(a > 0)) throw new Error('Enter an amount above zero.');
    if (!g) throw new Error('You can only view your groups.');
    const b = { d, cat: toStore(pre + W.cfg.me, g), amt: a, note, party: '', grp: g };
    if (e) await api('PUT', `/ws/${e.shared ? e.ws : W.id}/led/${e.id}`, b);
    else await api('POST', `/ws/${wsOfGroup(g)}/led`, b);
    await load();
    finish(p, e ? 'Changes saved' : 'Saved');
  });
  return (
    <>
      <div className="stack">
        {gn.length > 1 ? <label>Group<select value={g} onChange={(x) => setG(x.target.value)}>{gn.map((x) => <option key={x}>{x}</option>)}</select></label> : null}
        <label>Amount<input type="number" step="any" inputMode="decimal" autoFocus={p === 'q'} value={amt} onChange={(x) => setAmt(x.target.value)} onKeyDown={(x) => x.key === 'Enter' && save()} /></label>
        <label>Note<input value={note} onChange={(x) => setNote(x.target.value)} /></label>
        <label>Date<input type="date" value={d} onChange={(x) => setDate(x.target.value)} /></label>
      </div>
      <button onClick={save}>{e ? 'Save changes' : btn}</button>{e && p !== 'q' ? <> <button className="g" onClick={() => finish(p, '')}>Cancel</button></> : null}
      <p><small>{kind === 'invest' ? 'Only money paid from your own cash. Money other people invested, or that a loan paid for, is recorded under Investments › Money and does not change your cash.' : 'Only money paid to you. What other investors received is recorded under Investments › Money.'}</small></p>
    </>
  );
}

// One form with a type picker: what kind of money came in / went out.
const IN_TYPES: Array<[string, string]> = [['income', 'Income'], ['return', 'Return'], ['profit', 'Profit share'], ['loan', 'Loan received']];
const OUT_TYPES: Array<[string, string]> = [['spend', 'Spending'], ['loan', 'Loan payment'], ['invest', 'Investment']];
const inType = (c?: string | null): string => (!c || c === 'Other income' ? 'income' : c === 'New loan' ? 'loan' : c.startsWith('Return:') ? 'return' : 'profit');
const outType = (c?: string | null): string => (!c || c.startsWith(EXP) ? 'spend' : c === 'Loan repayment' ? 'loan' : 'invest');
function TypeTabs({ list, value, onPick, locked }: { list: Array<[string, string]>; value: string; onPick: (k: string) => void; locked?: boolean }) {
  return <div className="tabs2" style={{ marginBottom: 12 }}>{list.map(([k, v]) => <button key={k} type="button" className={value === k ? 'on' : ''} disabled={locked && value !== k} onClick={() => onPick(k)}>{v}</button>)}</div>;
}
export function MoneyInForm({ p, e }: FormProps) {
  const [t, setT] = useState(inType(e && e.cat)), k = String(e ? e.id : 'n') + ui.fk + t;
  return (
    <>
      <TypeTabs list={IN_TYPES} value={t} onPick={setT} locked={!!e} />
      {t === 'income' ? <EarnForm key={k} p={p} e={e} /> : t === 'loan' ? <LoanForm key={k} p={p} e={e} only="borrow" /> : <GroupMoneyForm key={k} p={p} e={e} kind={t} />}
    </>
  );
}
export function MoneyOutForm({ p, e }: FormProps) {
  const [t, setT] = useState(outType(e && e.cat)), k = String(e ? e.id : 'n') + ui.fk + t;
  return (
    <>
      <TypeTabs list={OUT_TYPES} value={t} onPick={setT} locked={!!e} />
      {t === 'spend' ? <ExpForm key={k} p={p} e={e} /> : t === 'loan' ? <LoanForm key={k} p={p} e={e} only="repay" /> : <GroupMoneyForm key={k} p={p} e={e} kind="invest" />}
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
  const out = kind === 'exp' || kind === 'loan';
  return (
    <div className="sheetbg" onClick={closeAdd}>
      <div className="sheetc" onClick={(e) => e.stopPropagation()}>
        <div className="hd"><b className="big">Add</b><button className="g" onClick={closeAdd}>Close</button></div>
        <div className="tabs2">
          <button className={out ? '' : 'on'} onClick={() => setUI({ sheet: 'earn' })}>Money in</button>
          <button className={out ? 'on' : ''} onClick={() => setUI({ sheet: 'exp' })}>Money out</button>
        </div>
        {out ? <MoneyOutForm key={'qo' + ui.fk} p="q" e={null} /> : <MoneyInForm key={'qi' + ui.fk} p="q" e={null} />}
      </div>
    </div>
  );
}
