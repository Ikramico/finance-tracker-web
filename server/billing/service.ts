import crypto from 'node:crypto';
import { Q, type Row } from '../db.js';
import { audit } from '../audit.js';
import { sendAlert } from '../alerts.js';
import { bad } from '../http.js';
import { activeProvider, providerFor } from './providers.js';
import { parseReceivedSms } from './sms.js';

/**
 * Turns a payment into a subscription period, once. The status guard makes it idempotent: a second call (a repeated
 * webhook, the cron job and the person's page all racing) finds nothing to change. A renewal adds to the time left.
 */
export async function activate(paymentId: string, by: string): Promise<boolean> {
  const now = Date.now();
  const [r] = await Q(
    `with p as (
       update payments set status = 'succeeded', verified_at = $2::bigint, decided_by = $3::text
        where id = $1::text and status in ('pending', 'submitted') returning uid, plan),
     s as (
       insert into subscriptions(uid, tier, status, current_period_end, source, updated)
       select p.uid, pl.tier, 'active', $2::bigint + pl.period_days::bigint * 86400000, $3::text, $2::bigint from p join plans pl on pl.code = p.plan
       on conflict (uid) do update set
         tier = excluded.tier, status = 'active', source = excluded.source, updated = $2::bigint,
         current_period_end = case when subscriptions.status = 'active' and subscriptions.tier <> 'free' and subscriptions.current_period_end is null then null
           else greatest(coalesce(subscriptions.current_period_end, 0), $2::bigint) + (excluded.current_period_end - $2::bigint) end
       returning uid)
     select (select count(*) from p)::int as n`,
    [paymentId, now, by],
  );
  const done = Number(r?.n ?? 0) === 1;
  if (done) {
    const [p] = await Q('select uid, plan, amount from payments where id = $1', [paymentId]);
    await audit({ actor: by, action: 'billing.payment_activated', targetType: 'payment', targetId: paymentId, after: { uid: p?.uid, plan: p?.plan, amount: p?.amount } });
  }
  return done;
}

export async function createCheckout(user: { id: number; u: string }, planCode: unknown, idempotencyKey: unknown, callbackUrl: string) {
  const [plan] = await Q('select code, name, price_bdt from plans where code = $1 and active and price_bdt > 0', [String(planCode ?? '')]);
  if (!plan) throw bad('That plan is not on sale yet.');
  const key = idempotencyKey ? String(idempotencyKey).slice(0, 64) : null;
  if (key) {
    const [again] = await Q('select id, status, amount, plan from payments where uid = $1 and idempotency_key = $2', [user.id, key]);
    if (again) return { payment: again as Row, instructions: undefined, redirectUrl: undefined };
  }
  const [open] = await Q("select count(*)::int n from payments where uid = $1 and status in ('pending', 'submitted')", [user.id]);
  if (Number(open?.n) >= 3) throw bad('You already have payments waiting. Finish or wait for them first.');
  const provider = activeProvider(), id = crypto.randomUUID(), amount = Number(plan.price_bdt);
  await Q("insert into payments(id, uid, plan, amount, provider, status, idempotency_key, created) values($1, $2, $3, $4, $5, 'pending', $6, $7)", [id, user.id, plan.code, amount, provider.name, key, Date.now()]);
  try {
    const out = await provider.createCheckout({ paymentId: id, amount, username: user.u, callbackUrl });
    if (out.providerRef) await Q('update payments set provider_ref = $1 where id = $2', [out.providerRef, id]);
    return { payment: { id, status: 'pending', amount, plan: plan.code } as Row, instructions: out.instructions, redirectUrl: out.redirectUrl };
  } catch (e) {
    console.error('checkout failed', e instanceof Error ? e.message : e);
    await Q("update payments set status = 'failed', note = 'could not start' where id = $1", [id]);
    throw bad('Could not start the payment. Try again later.', 502);
  }
}

/** The person says "I paid, here is the TrxID". If the signed SMS already arrived, Pro starts right away. */
export async function submitTrx(uid: number, paymentId: string, trx: unknown): Promise<{ status: string }> {
  const trxId = String(trx ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9]{8,14}$/.test(trxId)) throw bad('Enter the transaction ID exactly as bKash shows it (letters and numbers).');
  const [p] = await Q('select id, status, provider from payments where id = $1 and uid = $2', [paymentId, uid]);
  if (!p) throw bad('Payment not found', 404);
  if (p.provider !== 'manual') throw bad('This payment is completed on the bKash page.');
  if (p.status !== 'pending') throw bad('This payment was already submitted.');
  try {
    await Q("update payments set status = 'submitted', trx_id = $1, submitted_at = $2 where id = $3 and status = 'pending'", [trxId, Date.now(), paymentId]);
  } catch (e) {
    if ((e as { code?: string }).code === '23505' || /unique|duplicate/i.test(String((e as Error).message))) throw bad('That transaction ID has already been used.');
    throw e;
  }
  await audit({ actorUid: uid, action: 'billing.payment_submitted', targetType: 'payment', targetId: paymentId });
  await tryAutoMatch(paymentId);
  const [after] = await Q('select status from payments where id = $1', [paymentId]);
  return { status: String(after?.status) };
}

/** Matches a submitted payment to a signed SMS with the same TrxID and amount. One automatic activation per person per day. */
export async function tryAutoMatch(paymentId: string): Promise<boolean> {
  const [p] = await Q("select id, uid, trx_id, amount from payments where id = $1 and status = 'submitted'", [paymentId]);
  if (!p) return false;
  const [ev] = await Q("select id from payment_events where provider = 'sms' and trx_id = $1 and amount = $2 and matched_payment is null limit 1", [p.trx_id, p.amount]);
  if (!ev) return false;
  const [recent] = await Q("select count(*)::int n from payments where uid = $1 and status = 'succeeded' and decided_by = 'sms-auto' and verified_at > $2", [p.uid, Date.now() - 864e5]);
  if (Number(recent?.n) >= 1) return false; // a second one in a day goes to a person to look at
  const claimed = await Q('update payment_events set matched_payment = $1 where id = $2 and matched_payment is null returning id', [paymentId, ev.id]);
  if (!claimed.length) return false;
  return activate(paymentId, 'sms-auto');
}

/** Stores a signed SMS. Replays (same body) are ignored. Returns whether it activated something. */
export async function ingestSms(rawBody: string, payload: { from?: unknown; text?: unknown }): Promise<{ stored: boolean; activated: boolean }> {
  const allow = (process.env.SMS_SENDER_ALLOW || 'bKash').split(',').map((s) => s.trim().toLowerCase());
  const from = String(payload.from ?? '').trim().toLowerCase();
  const parsed = allow.includes(from) ? parseReceivedSms(String(payload.text ?? '')) : null;
  const eventId = crypto.createHash('sha256').update(rawBody).digest('hex');
  const ins = await Q(
    "insert into payment_events(provider, event_id, kind, payload, received, trx_id, amount) values('sms', $1, 'sms', $2::jsonb, $3, $4, $5) on conflict (provider, event_id) do nothing returning id",
    [eventId, JSON.stringify({ from, text: String(payload.text ?? '').slice(0, 500) }), Date.now(), parsed?.trxId ?? null, parsed?.amount ?? null],
  );
  if (!ins.length || !parsed) return { stored: ins.length > 0, activated: false };
  const [p] = await Q("select id from payments where status = 'submitted' and trx_id = $1 and amount = $2", [parsed.trxId, parsed.amount]);
  return { stored: true, activated: p ? await tryAutoMatch(p.id as string) : false };
}

/** Asks the provider what happened and settles the payment. Used by the redirect, the cron job and the person's page. */
export async function finalizeProviderPayment(paymentId: string): Promise<'succeeded' | 'failed' | 'pending'> {
  const [p] = await Q('select id, uid, provider, provider_ref, amount, status from payments where id = $1', [paymentId]);
  if (!p) return 'failed';
  if (p.status === 'succeeded') return 'succeeded';
  if (p.status !== 'pending' || !p.provider_ref) return 'failed';
  const v = await providerFor(p.provider).verify(p.provider_ref);
  if (v.status === 'pending') return 'pending';
  const matches = v.status === 'paid' && v.invoice === p.id && v.amount === Number(p.amount) && (v.currency || 'BDT') === 'BDT';
  if (!matches) {
    await Q("update payments set status = 'failed', note = $2 where id = $1 and status = 'pending'", [p.id, v.status === 'paid' ? 'amount or invoice did not match' : 'not completed']);
    if (v.status === 'paid') await sendAlert(`Payment ${p.id} was reported paid but did not match (amount/invoice). Check bKash.`);
    return 'failed';
  }
  if (v.trxId) await Q('update payments set trx_id = $1 where id = $2 and trx_id is null', [v.trxId, p.id]).catch(() => undefined);
  return (await activate(p.id as string, 'provider')) || (await Q("select 1 from payments where id = $1 and status = 'succeeded'", [p.id])).length ? 'succeeded' : 'failed';
}
