import { Router } from 'express';
import { Q } from '../db.js';
import { env } from '../env.js';
import { bad, fail, param, wrap } from '../http.js';
import { createCheckout, finalizeProviderPayment, ingestSms, submitTrx } from '../billing/service.js';
import { signatureOk } from '../billing/sms.js';
import { safeEqual } from '../security/request.js';

/** No session: the caller proves itself some other way (a signature, or the provider's own answer). */
export const billingPublic = Router();

// The phone that receives bKash SMS posts here. Body is JSON {"from": "bKash", "text": "..."}.
// Two ways to prove it is your phone: a signature (x-timestamp + x-signature, replay-proof) or, for forwarder apps that
// cannot compute one, the shared secret in an x-webhook-secret header (a replay is harmless: the same message is ignored).
billingPublic.post('/sms-webhook', wrap(async (req, res) => {
  const secret = process.env.SMS_WEBHOOK_SECRET;
  if (!secret) return void res.sendStatus(404);
  const ts = String(req.headers['x-timestamp'] ?? ''), sig = String(req.headers['x-signature'] ?? ''), raw = req.rawBody?.toString('utf8') ?? '';
  const given = String(req.headers['x-webhook-secret'] ?? '');
  if (!raw || !((given && safeEqual(given, secret)) || signatureOk(secret, ts, raw, sig))) return fail(res, 401, 'Not allowed');
  const out = await ingestSms(raw, req.body ?? {});
  res.json({ ok: 1, activated: out.activated });
}));

// bKash sends the person back here. The query string is not trusted: the server asks bKash what happened.
billingPublic.get('/bkash/callback', wrap(async (req, res) => {
  const ref = String(req.query.paymentID ?? '');
  const [p] = ref ? await Q("select id from payments where provider = 'bkash' and provider_ref = $1", [ref]) : [];
  const result = p ? await finalizeProviderPayment(p.id as string).catch(() => 'pending' as const) : 'failed';
  res.redirect(303, `/?billing=${result === 'succeeded' ? 'ok' : result}`);
}));

export const billing = Router();

// What can be bought, and (for the manual provider) where to send the money.
billing.get('/plans', wrap(async (_req, res) => {
  const plans = await Q('select code, tier, name, price_bdt, period_days from plans where active and price_bdt > 0 order by pos');
  res.json({ plans, provider: env.provider, payTo: env.provider === 'manual' ? process.env.BKASH_RECEIVE_NUMBER ?? null : null });
}));

billing.get('/payments', wrap(async (req, res) => {
  const rows = await Q('select id, plan, amount, provider, status, trx_id, created, submitted_at, verified_at from payments where uid = $1 order by created desc limit 20', [req.user!.id]);
  res.json(rows.map((r) => ({ ...r, created: Number(r.created), submitted_at: r.submitted_at ? Number(r.submitted_at) : null, verified_at: r.verified_at ? Number(r.verified_at) : null })));
}));

billing.post('/checkout', wrap(async (req, res) => {
  const base = process.env.APP_URL || `https://${req.headers.host}`;
  res.json(await createCheckout(req.user!, req.body.plan, req.body.key, `${base}/api/billing/bkash/callback`));
}));

billing.post('/payments/:id/submit', wrap(async (req, res) => {
  if (!/^[0-9a-f-]{36}$/.test(param(req, 'id'))) throw bad('Payment not found', 404);
  res.json(await submitTrx(req.user!.id, param(req, 'id'), req.body.trxId));
}));

// Re-checks a bKash payment (when the person comes back and the redirect was missed).
billing.post('/payments/:id/check', wrap(async (req, res) => {
  const [p] = await Q('select id from payments where id = $1 and uid = $2', [param(req, 'id'), req.user!.id]);
  if (!p) return void res.sendStatus(404);
  res.json({ status: await finalizeProviderPayment(p.id as string).catch(() => 'pending') });
}));
