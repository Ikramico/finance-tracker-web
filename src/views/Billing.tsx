import { useEffect, useState } from 'react';
import { ME } from '../lib/state';
import { api, refreshMe, run, toast } from '../lib/actions';
import { LIMITS, limits, planName } from '../lib/plan';
import { bdt } from '../lib/core';

interface PlanOpt { code: string; name: string; price_bdt: number; period_days: number }
interface PlansReply { plans: PlanOpt[]; provider: 'manual' | 'bkash'; payTo: string | null }
interface Pay { id: string; plan: string; amount: number; provider: string; status: string; trx_id: string | null; created: number }

const STATUS: Record<string, string> = {
  pending: 'Waiting for payment',
  submitted: 'Waiting for confirmation',
  succeeded: 'Paid',
  failed: 'Not completed',
  revoked: 'Cancelled by an administrator',
};
const date = (ms: number): string => new Date(ms).toLocaleDateString('en-GB');

/** Your plan, what it includes, and how to buy or extend Pro. */
export default function Billing() {
  const [info, setInfo] = useState<PlansReply | null>(null), [pays, setPays] = useState<Pay[]>([]);
  const [plan, setPlan] = useState(''), [trx, setTrx] = useState<Record<string, string>>({});
  const pn = planName(), L = limits();

  const reload = run(async () => {
    const [i, p] = await Promise.all([api<PlansReply>('GET', '/billing/plans'), api<Pay[]>('GET', '/billing/payments')]);
    setInfo(i);
    setPays(p);
    setPlan((cur) => cur || i.plans[0]?.code || '');
  });
  useEffect(() => {
    void reload();
    // Coming back from bKash's page: show how it went.
    const q = new URLSearchParams(window.location.search).get('billing');
    if (q) {
      history.replaceState(null, '', window.location.pathname);
      toast(q === 'ok' ? 'Payment received. Pro is on.' : q === 'pending' ? 'Payment is still being confirmed.' : 'The payment was not completed.');
      void refreshMe();
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const buy = run(async () => {
    const r = await api<{ redirectUrl?: string }>('POST', '/billing/checkout', { plan, key: crypto.randomUUID() });
    if (r.redirectUrl) {
      window.location.href = r.redirectUrl; // bKash's page
      return;
    }
    await reload();
  });
  const submit = (id: string) => run(async () => {
    const r = await api<{ status: string }>('POST', `/billing/payments/${id}/submit`, { trxId: trx[id] ?? '' });
    toast(r.status === 'succeeded' ? 'Payment confirmed. Pro is on.' : 'Thanks. We are confirming your payment.');
    await Promise.all([reload(), refreshMe()]);
  })();
  const check = (id: string) => run(async () => {
    const r = await api<{ status: string }>('POST', `/billing/payments/${id}/check`);
    toast(r.status === 'succeeded' ? 'Payment confirmed. Pro is on.' : 'Not confirmed yet.');
    await Promise.all([reload(), refreshMe()]);
  })();

  const chosen = info?.plans.find((p) => p.code === plan);
  const open = pays.filter((p) => p.status === 'pending' && p.provider === 'manual');
  return (
    <>
      <div className="c"><b>Your plan</b> <span className="tag">{L.name}</span>
        <p><small>Signed in as {ME.u}.{ME.planUntil ? ' Current until ' + new Date(ME.planUntil).toLocaleDateString('en-GB') + '.' : ''}</small></p>
        <table className="n"><tbody>
          <tr><th></th>{Object.entries(LIMITS).map(([k, v]) => <th key={k}>{v.name}{k === pn ? ' (yours)' : ''}</th>)}</tr>
          <tr><td>Predicts ahead</td>{Object.values(LIMITS).map((v, i) => <td key={i}>{v.months} months</td>)}</tr>
          <tr><td>Expense suggestions</td>{Object.values(LIMITS).map((v, i) => <td key={i}>{v.suggestions ? 'Yes' : 'No'}</td>)}</tr>
          <tr><td>Sharing groups and books</td>{Object.values(LIMITS).map((v, i) => <td key={i}>Yes</td>)}</tr>
        </tbody></table>
        {pn === 'free' ? <p><small>Everything in Free works without limits on the data you record.</small></p> : null}
      </div>
      <div className="c"><b>{pn === 'pro' ? 'Extend Pro' : 'Get Pro'}</b>
        {info && !info.plans.length ? <p><small>Paid plans are not open yet.</small></p> : null}
        {info?.plans.length ? (
          <>
            <div className="form">
              <label>Plan<select value={plan} onChange={(e) => setPlan(e.target.value)}>{info.plans.map((p) => <option key={p.code} value={p.code}>{p.name} · {bdt(p.price_bdt)}</option>)}</select></label>
            </div>
            {pn === 'pro' ? <p><small>Extending adds the days to what you have left.</small></p> : null}
            <button onClick={() => void buy()} disabled={!chosen}>{info.provider === 'bkash' ? 'Pay with bKash' : 'Continue'}</button>
          </>
        ) : null}
        {open.map((p) => (
          <div key={p.id} className="note" style={{ marginTop: 12 }}>
            <b>Send {bdt(p.amount)} by bKash</b>
            <p><small>Use <b>Send Money</b> to <b>{info?.payTo ?? 'the number the administrator gave you'}</b>. Then enter the transaction ID (TrxID) from the bKash message. Your plan starts as soon as the payment is confirmed.</small></p>
            <div className="form"><label>TrxID<input value={trx[p.id] ?? ''} autoCapitalize="characters" autoComplete="off" onChange={(e) => setTrx((o) => ({ ...o, [p.id]: e.target.value }))} placeholder="e.g. 8N7A6D5E4C" /></label></div>
            <button onClick={() => submit(p.id)}>I have paid</button>
          </div>
        ))}
      </div>
      {pays.length ? (
        <div className="c w"><b>Payments</b>
          <table className="n"><tbody>
            <tr><th>Date</th><th>Plan</th><th>Amount</th><th>Status</th><th></th></tr>
            {pays.map((p) => (
              <tr key={p.id}><td>{date(p.created)}</td><td>{p.plan}</td><td>{bdt(p.amount)}</td><td>{STATUS[p.status] ?? p.status}</td>
                <td>{p.status === 'pending' && p.provider === 'bkash' ? <button className="g" onClick={() => check(p.id)}>Check</button> : null}</td></tr>
            ))}
          </tbody></table>
        </div>
      ) : null}
    </>
  );
}
