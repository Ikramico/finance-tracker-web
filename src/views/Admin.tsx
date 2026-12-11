// Admin console. Opens only for accounts that hold an admin role AND have two-factor on (the server checks both on every call).
// Changes ask for a reason (it goes in the audit log) and the server asks for a fresh authenticator code.
import { useEffect, useState, type ReactNode } from 'react';
import { ME, ui, setUI } from '../lib/state';
import { api, run, toast } from '../lib/actions';
import { bdt } from '../lib/core';
import { Pills } from '../components/ui';

interface Summary { users: number; pro: number; suspended: number; waiting: number; groups: number; books: number }
interface PayRow { id: string; u: string; plan: string; amount: number; provider: string; status: string; trx_id: string | null; created: number; submitted_at: number | null; decided_by: string | null; reason: string | null; note: string | null }
interface UserRow { id: number; u: string; created: number | null; disabled: boolean; mfa: boolean; plan: string; planUntil: number | null; sessions: number; staff: boolean }
interface PlanRow { code: string; name: string; price_bdt: number; period_days: number; active: boolean }
interface RoleRow { id: number; u: string; role: string; granted_by: string | null; granted_at: number | null }
interface AuditRow { id: number; ts: number; actor: string | null; action: string; target_type: string | null; target_id: string | null; reason: string | null }

const has = (...r: string[]): boolean => ME.roles.includes('owner') || r.some((x) => ME.roles.includes(x));
const dt = (ms: number | null): string => (ms ? new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const day = (ms: number | null): string => (ms ? new Date(ms).toLocaleDateString('en-GB') : '—');
/** Every change needs a reason; it is stored in the audit log with who did it. */
const ask = (what: string): string | null => {
  const r = window.prompt(`${what}\n\nReason (kept in the audit log):`);
  return r && r.trim().length >= 3 ? r.trim() : null;
};

function Stats({ tick }: { tick: number }) {
  const [s, setS] = useState<Summary | null>(null);
  useEffect(() => { void run(async () => setS(await api('GET', '/admin/summary')))(); }, [tick]);
  if (!s) return null;
  const items: Array<[string, number]> = [['Accounts', s.users], ['Pro now', s.pro], ['Payments waiting', s.waiting], ['Suspended', s.suspended], ['Shared groups', s.groups], ['Agency books', s.books]];
  return <div className="stats">{items.map(([l, v]) => <div key={l}><small>{l}</small><div className="n">{v}</div></div>)}</div>;
}

function Payments({ bump }: { bump: () => void }) {
  const [st, setSt] = useState('submitted'), [rows, setRows] = useState<PayRow[] | null>(null);
  const load = run(async () => setRows(await api('GET', '/admin/payments?status=' + st)));
  useEffect(() => { void load(); }, [st]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = (id: string, verb: 'approve' | 'reject' | 'revoke', label: string) => run(async () => {
    const reason = ask(`${label} this payment?`);
    if (!reason) return;
    await api('POST', `/admin/payments/${id}/${verb}`, { reason });
    toast('Done');
    await load();
    bump();
  })();
  return (
    <div className="c w">
      <div className="hd"><b>Payments</b>
        <span className="seg">{[['submitted', 'Needs a look'], ['pending', 'Unpaid'], ['succeeded', 'Paid'], ['failed', 'Failed'], ['revoked', 'Cancelled']].map(([k, v]) => <button key={k} className={st === k ? 'on' : ''} onClick={() => setSt(k!)}>{v}</button>)}</span>
      </div>
      <small>Payments confirmed by a signed bKash SMS or by bKash itself activate on their own. This list is what could not be matched automatically: wrong amount, a second payment in a day, or a missing message. Check your bKash statement before approving.</small>
      <table className="n"><tbody>
        <tr><th>Person</th><th>Plan</th><th>Amount</th><th>TrxID</th><th>Sent</th><th>Via</th><th>Note</th><th></th></tr>
        {rows?.length ? rows.map((p) => (
          <tr key={p.id}>
            <td>{p.u}</td><td>{p.plan}</td><td>{bdt(p.amount)}</td><td>{p.trx_id ?? '—'}</td><td>{dt(p.submitted_at ?? p.created)}</td><td>{p.provider}{p.decided_by ? ' · ' + p.decided_by : ''}</td><td>{p.reason ?? p.note ?? ''}</td>
            <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
              {p.status === 'submitted' || p.status === 'pending' ? <><button onClick={() => act(p.id, 'approve', 'Approve')}>Approve</button> <button className="d" onClick={() => act(p.id, 'reject', 'Reject')}>Reject</button></> : null}
              {p.status === 'succeeded' ? <button className="d" onClick={() => act(p.id, 'revoke', 'Revoke')}>Revoke</button> : null}
            </td>
          </tr>
        )) : <tr><td colSpan={8}>{rows ? 'Nothing here.' : 'Loading…'}</td></tr>}
      </tbody></table>
    </div>
  );
}

function Users({ bump }: { bump: () => void }) {
  const [q, setQ] = useState(''), [rows, setRows] = useState<UserRow[] | null>(null), [sel, setSel] = useState<UserRow | null>(null), [tier, setTier] = useState('pro'), [days, setDays] = useState('30');
  const fetchRows = async (): Promise<void> => {
    const r = await api<UserRow[]>('GET', '/admin/users?q=' + encodeURIComponent(q.trim()));
    setRows(r);
    setSel((o) => (o ? r.find((x) => x.id === o.id) ?? null : null));
  };
  const load = run(fetchRows);
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const change = (path: string, body: Record<string, unknown>, what: string) => run(async () => {
    const reason = ask(what);
    if (!reason) return;
    await api('POST', `/admin/users/${sel!.id}/${path}`, { ...body, reason });
    await fetchRows();
    bump();
    toast('Done');
  })();
  return (
    <>
      {sel ? (
        <div className="c"><b>{sel.u}</b> <span className="tag">{sel.plan}</span>{sel.disabled ? <> <span className="tag">Suspended</span></> : null}{sel.mfa ? <> <span className="tag">2FA on</span></> : null}
          <p><small>Joined {day(sel.created)}. {sel.planUntil ? 'Plan runs until ' + day(sel.planUntil) + '.' : sel.plan !== 'free' ? 'No end date on the plan.' : ''} {sel.sessions} device{sel.sessions === 1 ? '' : 's'} signed in.</small></p>
          {has('billing') ? (
            <div className="form">
              <label>Give plan<select value={tier} onChange={(e) => setTier(e.target.value)}><option value="pro">Pro</option><option value="free">Free</option></select></label>
              <label>Days (0 = no end date)<input type="number" value={days} onChange={(e) => setDays(e.target.value)} /></label>
            </div>
          ) : null}
          {has('billing') ? <button onClick={() => change('plan', { tier, days: +days || 0 }, `Set ${sel.u} to ${tier}${tier === 'pro' ? ' for ' + (+days || 0) + ' days' : ''}?`)}>Set plan</button> : null}{' '}
          {has('support') && !sel.staff ? <button className="d" onClick={() => change('suspend', { on: !sel.disabled }, `${sel.disabled ? 'Restore' : 'Suspend'} ${sel.u}?`)}>{sel.disabled ? 'Restore account' : 'Suspend account'}</button> : null}{' '}
          {has('support') ? <button className="g" onClick={() => change('revoke-sessions', {}, `Sign ${sel.u} out of every device?`)}>Sign out all devices</button> : null}{' '}
          <button className="g" onClick={() => setSel(null)}>Close</button>
          <p><small>Administrators cannot see or set anyone's password. If someone is locked out, they use a recovery code.</small></p>
        </div>
      ) : null}
      <div className="c w">
        <div className="hd"><b>Users</b></div>
        <div className="form"><label>Search by username<input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void load()} /></label></div>
        <button onClick={() => void load()}>Search</button>
        <table className="n"><tbody>
          <tr><th>Username</th><th>Plan</th><th>Until</th><th>Joined</th><th>2FA</th><th>Status</th><th></th></tr>
          {rows?.length ? rows.map((x) => (
            <tr key={x.id}><td>{x.u}{x.staff ? <> <span className="tag">Staff</span></> : null}</td><td>{x.plan}</td><td>{day(x.planUntil)}</td><td>{day(x.created)}</td><td>{x.mfa ? 'On' : 'Off'}</td><td>{x.disabled ? 'Suspended' : 'Active'}</td>
              <td style={{ textAlign: 'right' }}><button className="g" onClick={() => setSel(x)}>Manage</button></td></tr>
          )) : <tr><td colSpan={7}>{rows ? 'No accounts found.' : 'Loading…'}</td></tr>}
        </tbody></table>
        <small>Newest 200 matches.</small>
      </div>
    </>
  );
}

function Plans() {
  const [rows, setRows] = useState<PlanRow[] | null>(null), [edit, setEdit] = useState<Record<string, { price: string; active: boolean }>>({});
  const load = run(async () => setRows(await api('GET', '/admin/plans')));
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const save = (p: PlanRow) => run(async () => {
    const e = edit[p.code] ?? { price: String(p.price_bdt), active: p.active };
    const reason = ask(`Set ${p.name} to ${bdt(+e.price || 0)}, ${e.active ? 'on sale' : 'not on sale'}?`);
    if (!reason) return;
    await api('PUT', '/admin/plans/' + p.code, { price_bdt: +e.price, active: e.active, reason });
    toast('Saved');
    await load();
  })();
  return (
    <div className="c w"><b>Plans and prices</b>
      <small>A plan cannot be bought until it has a price above 0 and is switched on. Changes are logged.</small>
      <table className="n"><tbody>
        <tr><th>Plan</th><th>Days</th><th>Price (BDT)</th><th>On sale</th><th></th></tr>
        {(rows ?? []).map((p) => {
          const e = edit[p.code] ?? { price: String(p.price_bdt), active: p.active };
          return (
            <tr key={p.code}><td>{p.name}</td><td>{p.period_days}</td>
              <td><input type="number" style={{ width: 110 }} value={e.price} onChange={(x) => setEdit((o) => ({ ...o, [p.code]: { ...e, price: x.target.value } }))} /></td>
              <td><input type="checkbox" checked={e.active} onChange={(x) => setEdit((o) => ({ ...o, [p.code]: { ...e, active: x.target.checked } }))} /></td>
              <td><button onClick={() => save(p)}>Save</button></td></tr>
          );
        })}
      </tbody></table>
    </div>
  );
}

function Roles() {
  const [rows, setRows] = useState<RoleRow[] | null>(null), [u, setU] = useState(''), [role, setRole] = useState('support');
  const load = run(async () => setRows(await api('GET', '/admin/roles')));
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const grant = run(async () => {
    const reason = ask(`Give ${u.trim()} the ${role} role? They must already have two-factor on.`);
    if (!reason) return;
    await api('POST', '/admin/roles', { u: u.trim(), role, reason });
    setU('');
    await load();
  });
  const revoke = (r: RoleRow) => run(async () => {
    const reason = ask(`Remove the ${r.role} role from ${r.u}?`);
    if (!reason) return;
    await api('DELETE', `/admin/roles/${r.id}/${r.role}`, { reason });
    await load();
  })();
  return (
    <div className="c w"><b>Staff roles</b>
      <small>support: suspend accounts and sign devices out. billing: payments, plans and prices. owner: everything, and can grant roles. Staff sessions last 8 hours.</small>
      <table className="n"><tbody>
        <tr><th>Person</th><th>Role</th><th>Given by</th><th>On</th><th></th></tr>
        {(rows ?? []).map((r) => <tr key={r.id + r.role}><td>{r.u}</td><td>{r.role}</td><td>{r.granted_by}</td><td>{dt(r.granted_at)}</td><td><button className="d" onClick={() => revoke(r)}>Remove</button></td></tr>)}
      </tbody></table>
      <div className="form">
        <label>Username<input value={u} onChange={(e) => setU(e.target.value)} /></label>
        <label>Role<select value={role} onChange={(e) => setRole(e.target.value)}><option value="support">support</option><option value="billing">billing</option><option value="owner">owner</option></select></label>
      </div>
      <button onClick={() => void grant()}>Give role</button>
    </div>
  );
}

function Audit() {
  const [rows, setRows] = useState<AuditRow[]>([]), [more, setMore] = useState(true), [check, setCheck] = useState<string>('');
  const loadMore = run(async () => {
    const r = await api<AuditRow[]>('GET', '/admin/audit' + (rows.length ? '?before=' + rows[rows.length - 1]!.id : ''));
    setRows((o) => [...o, ...r]);
    setMore(r.length === 100);
  });
  useEffect(() => { void loadMore(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const verify = run(async () => {
    const r = await api<{ ok: boolean; brokenAt: number | null; rows: number }>('GET', '/admin/audit/verify');
    setCheck(r.ok ? `The log is intact (${r.rows} entries checked).` : `The log was changed: it stops adding up at entry ${r.brokenAt}.`);
  });
  let body: ReactNode = null;
  if (rows.length) {
    body = rows.map((r) => (
      <tr key={r.id}><td>{dt(r.ts)}</td><td>{r.actor ?? 'system'}</td><td>{r.action}</td><td>{r.target_type ? `${r.target_type} ${r.target_id ?? ''}` : ''}</td><td>{r.reason ?? ''}</td></tr>
    ));
  }
  return (
    <div className="c w"><div className="hd"><b>Audit log</b>{has('owner') ? <button className="g" onClick={() => void verify()}>Check integrity</button> : null}</div>
      {check ? <div className="note">{check}</div> : null}
      <table className="n"><tbody><tr><th>When</th><th>Who</th><th>What</th><th>About</th><th>Reason</th></tr>{body}</tbody></table>
      {more ? <button className="g" onClick={() => void loadMore()}>Older</button> : null}
    </div>
  );
}

export default function Admin() {
  const [tick, setTick] = useState(0), bump = (): void => setTick((n) => n + 1);
  const tabs: Array<[string, string]> = [];
  if (has('billing')) tabs.push(['pay', 'Payments']);
  if (has('support', 'billing')) tabs.push(['users', 'Users']);
  if (has('billing')) tabs.push(['plans', 'Plans']);
  if (has('owner')) tabs.push(['roles', 'Staff']);
  if (has('support', 'billing')) tabs.push(['audit', 'Audit log']);
  const cur = tabs.some(([k]) => k === ui.adTab) ? ui.adTab : tabs[0]?.[0] ?? '';
  return (
    <>
      <Stats tick={tick} />
      <Pills items={tabs} value={cur} onPick={(k) => setUI({ adTab: k })} />
      {cur === 'pay' ? <Payments bump={bump} /> : cur === 'users' ? <Users bump={bump} /> : cur === 'plans' ? <Plans /> : cur === 'roles' ? <Roles /> : cur === 'audit' ? <Audit /> : <div className="c">Nothing to show for your role.</div>}
    </>
  );
}
