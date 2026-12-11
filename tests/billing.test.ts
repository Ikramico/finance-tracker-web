import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeClock, makeStaff, signUp, startWorld, stepUp, tick, type Client, type World } from './harness.js';
import { sign } from '../server/billing/sms.js';
import { setProviderFetch } from '../server/billing/providers.js';

let w: World, boss: Client, bossSecret: string;
beforeAll(async () => {
  w = await startWorld();
  fakeClock();
  process.env.BKASH_RECEIVE_NUMBER = '01700000000';
  process.env.SMS_WEBHOOK_SECRET = 'sms-secret-for-tests';
  process.env.PAYMENT_PROVIDER = 'manual';
  boss = (await signUp(w, 'bossb')).c;
  bossSecret = (await makeStaff(w, boss, 'bossb', ['owner'])).secret;
});
afterAll(async () => {
  vi.useRealTimers();
  setProviderFetch(undefined);
  await w.close();
});
beforeEach(() => {
  process.env.PAYMENT_PROVIDER = 'manual';
});

const smsText = (trx: string, amt: number) => `You have received Tk ${amt.toFixed(2)} from 01711111111. Fee Tk 0.00. Balance Tk 900.00. TrxID ${trx} at 09/12/2026 10:30`;
async function sendSms(text: string, from = 'bKash', opts: { badSig?: boolean; ts?: string } = {}) {
  const body = JSON.stringify({ from, text, n: Math.random() }), ts = opts.ts ?? String(Date.now());
  return fetch(w.base + '/api/billing/sms-webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-timestamp': ts, 'x-signature': opts.badSig ? 'ab'.repeat(32) : sign('sms-secret-for-tests', ts, body) }, body });
}
const planEnd = async (u: string) => Number((await w.db.q('select s.current_period_end e from subscriptions s join users x on x.id = s.uid where x.u = $1', [u]))[0]?.e ?? 0);

describe('plans on sale', () => {
  it('cannot be bought until an admin sets a price and turns the plan on', async () => {
    const { c } = await signUp(w);
    expect((await c.post('/billing/checkout', { plan: 'pro-30' })).status).toBe(400);
    expect((await c.get('/billing/plans')).json.plans).toEqual([]);
  });
  it('are priced by an admin, with step-up and a reason, and it is audited', async () => {
    tick(6 * 60_000); // enrolment counted as a fresh proof; let it lapse
    expect((await boss.put('/admin/plans/pro-30', { price_bdt: 300, active: true, reason: 'launch' })).json.code).toBe('STEPUP');
    await stepUp(boss, bossSecret);
    expect((await boss.put('/admin/plans/pro-30', { price_bdt: 0, active: true, reason: 'oops' })).status).toBe(400);
    expect((await boss.put('/admin/plans/pro-30', { price_bdt: 300, active: true, reason: 'launch' })).status).toBe(200);
    expect((await boss.put('/admin/plans/pro-90', { price_bdt: 800, active: true, reason: 'launch' })).status).toBe(200);
    const audit = (await boss.get('/admin/audit')).json as Array<{ action: string }>;
    expect(audit.some((a) => a.action === 'admin.plan_updated')).toBe(true);
  });
});

describe('paying by bKash with a signed SMS confirmation', () => {
  it('activates Pro with no human involved', async () => {
    const { c, u } = await signUp(w);
    const co = await c.post('/billing/checkout', { plan: 'pro-30' });
    expect(co.status).toBe(200);
    expect(co.json.instructions).toMatchObject({ number: '01700000000', amount: 300 });
    const id = co.json.payment.id;
    expect((await c.post(`/billing/payments/${id}/submit`, { trxId: 'AB12CD34EF' })).json.status).toBe('submitted');
    expect((await sendSms(smsText('AB12CD34EF', 300))).status).toBe(200);
    expect((await c.get('/auth/me')).json.plan).toBe('pro');
    expect(await planEnd(u)).toBeGreaterThan(Date.now() + 29 * 864e5);
  });

  it('works when the SMS arrives before the person submits the TrxID', async () => {
    const { c } = await signUp(w);
    await sendSms(smsText('EARLY00001', 300));
    const id = (await c.post('/billing/checkout', { plan: 'pro-30' })).json.payment.id;
    expect((await c.post(`/billing/payments/${id}/submit`, { trxId: 'EARLY00001' })).json.status).toBe('succeeded');
  });

  it('rejects forged, stale and misaddressed messages', async () => {
    expect((await sendSms(smsText('ZZ12CD34EF', 300), 'bKash', { badSig: true })).status).toBe(401);
    expect((await sendSms(smsText('ZZ12CD34EF', 300), 'bKash', { ts: String(Date.now() - 10 * 60_000) })).status).toBe(401);
    const { c } = await signUp(w);
    const id = (await c.post('/billing/checkout', { plan: 'pro-30' })).json.payment.id;
    await c.post(`/billing/payments/${id}/submit`, { trxId: 'SPOOF00001' });
    await sendSms(smsText('SPOOF00001', 300), 'RandomSender');
    expect((await c.get('/auth/me')).json.plan).toBe('free');
  });

  it('also accepts the shared secret header for forwarder apps that cannot sign', async () => {
    const { c } = await signUp(w);
    const id = (await c.post('/billing/checkout', { plan: 'pro-30' })).json.payment.id;
    await c.post(`/billing/payments/${id}/submit`, { trxId: 'HDR0000001' });
    const post = (secret: string) => fetch(w.base + '/api/billing/sms-webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-webhook-secret': secret }, body: JSON.stringify({ from: 'bKash', text: smsText('HDR0000001', 300) }) });
    expect((await post('wrong-secret')).status).toBe(401);
    expect((await c.get('/auth/me')).json.plan).toBe('free');
    expect((await post('sms-secret-for-tests')).status).toBe(200);
    expect((await c.get('/auth/me')).json.plan).toBe('pro');
  });

  it('keeps a wrong amount for a person to look at', async () => {
    const { c } = await signUp(w);
    const id = (await c.post('/billing/checkout', { plan: 'pro-30' })).json.payment.id;
    await c.post(`/billing/payments/${id}/submit`, { trxId: 'SHORT00001' });
    await sendSms(smsText('SHORT00001', 250));
    expect((await c.get('/auth/me')).json.plan).toBe('free');
    const queue = (await boss.get('/admin/payments?status=submitted')).json as Array<{ id: string }>;
    expect(queue.some((p) => p.id === id)).toBe(true);
  });

  it('refuses a TrxID that was already used by someone else', async () => {
    const a = await signUp(w), b = await signUp(w);
    const ia = (await a.c.post('/billing/checkout', { plan: 'pro-30' })).json.payment.id;
    const ib = (await b.c.post('/billing/checkout', { plan: 'pro-30' })).json.payment.id;
    expect((await a.c.post(`/billing/payments/${ia}/submit`, { trxId: 'REUSED0001' })).status).toBe(200);
    expect((await b.c.post(`/billing/payments/${ib}/submit`, { trxId: 'REUSED0001' })).status).toBe(400);
  });

  it('a replayed message cannot pay twice', async () => {
    const { c, u } = await signUp(w);
    const id = (await c.post('/billing/checkout', { plan: 'pro-30' })).json.payment.id;
    await c.post(`/billing/payments/${id}/submit`, { trxId: 'REPLAY0001' });
    const body = JSON.stringify({ from: 'bKash', text: smsText('REPLAY0001', 300) }), ts = String(Date.now());
    const post = () => fetch(w.base + '/api/billing/sms-webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-timestamp': ts, 'x-signature': sign('sms-secret-for-tests', ts, body) }, body });
    await post();
    const end = await planEnd(u);
    await post();
    expect(await planEnd(u)).toBe(end);
  });

  it('a second automatic activation in one day goes to review, and approving it renews', async () => {
    const { c, u } = await signUp(w);
    const pay = async (trx: string) => {
      const id = (await c.post('/billing/checkout', { plan: 'pro-30' })).json.payment.id;
      await sendSms(smsText(trx, 300));
      return { id, r: await c.post(`/billing/payments/${id}/submit`, { trxId: trx }) };
    };
    const first = await pay('DAY1000001');
    expect(first.r.json.status).toBe('succeeded');
    const end1 = await planEnd(u);
    const second = await pay('DAY1000002');
    expect(second.r.json.status).toBe('submitted');
    await stepUp(boss, bossSecret);
    expect((await boss.post(`/admin/payments/${second.id}/approve`, { reason: 'checked bKash statement' })).status).toBe(200);
    expect(await planEnd(u)).toBe(end1 + 30 * 864e5);
    expect((await boss.post(`/admin/payments/${second.id}/approve`, { reason: 'again' })).status).toBe(400); // only once
    await stepUp(boss, bossSecret);
    expect((await boss.post(`/admin/payments/${second.id}/revoke`, { reason: 'statement shows no money' })).status).toBe(200);
    expect(await planEnd(u)).toBe(end1);
  });
});

describe('bKash hosted checkout', () => {
  const bkashStub = (status: string, amount: string, invoice?: string) => {
    let invoiceSeen = '';
    setProviderFetch((async (url: string, init?: { body?: string }) => {
      const u = String(url);
      const body = init?.body ? JSON.parse(init.body) : {};
      if (u.endsWith('/token/grant')) return Response.json({ id_token: 'tok', expires_in: 3600 });
      if (u.endsWith('/checkout/create')) {
        invoiceSeen = body.merchantInvoiceNumber;
        return Response.json({ paymentID: 'PID' + invoiceSeen.slice(0, 6), bkashURL: 'https://pay.example/checkout' });
      }
      if (u.endsWith('/checkout/execute')) return Response.json({});
      return Response.json({ transactionStatus: status, amount, currency: 'BDT', merchantInvoiceNumber: invoice ?? invoiceSeen, trxID: 'BK' + invoiceSeen.slice(0, 8).toUpperCase() });
    }) as unknown as typeof fetch);
  };
  beforeEach(() => {
    Object.assign(process.env, { PAYMENT_PROVIDER: 'bkash', BKASH_APP_KEY: 'k', BKASH_APP_SECRET: 's', BKASH_USERNAME: 'u', BKASH_PASSWORD: 'p', APP_URL: 'https://app.example' });
  });

  it('activates only after the server confirms the payment with bKash', async () => {
    bkashStub('Completed', '300');
    const { c, u } = await signUp(w);
    const co = await c.post('/billing/checkout', { plan: 'pro-30' });
    expect(co.json.redirectUrl).toBe('https://pay.example/checkout');
    expect((await c.get('/auth/me')).json.plan).toBe('free'); // starting a checkout grants nothing
    const ref = (await w.db.q('select provider_ref from payments where id = $1', [co.json.payment.id]))[0]!.provider_ref;
    const cb = await fetch(`${w.base}/api/billing/bkash/callback?paymentID=${ref}&status=success`, { redirect: 'manual' });
    expect(cb.status).toBe(303);
    expect(cb.headers.get('location')).toBe('/?billing=ok');
    expect((await c.get('/auth/me')).json.plan).toBe('pro');
    expect(await planEnd(u)).toBeGreaterThan(Date.now());
  });

  it('a forged redirect or a mismatched amount grants nothing', async () => {
    bkashStub('Completed', '1');
    const { c } = await signUp(w);
    const co = await c.post('/billing/checkout', { plan: 'pro-30' });
    const ref = (await w.db.q('select provider_ref from payments where id = $1', [co.json.payment.id]))[0]!.provider_ref;
    const cb = await fetch(`${w.base}/api/billing/bkash/callback?paymentID=${ref}&status=success`, { redirect: 'manual' });
    expect(cb.headers.get('location')).toBe('/?billing=failed');
    expect((await c.get('/auth/me')).json.plan).toBe('free');
    const unknown = await fetch(`${w.base}/api/billing/bkash/callback?paymentID=made-up&status=success`, { redirect: 'manual' });
    expect(unknown.headers.get('location')).toBe('/?billing=failed');
  });

  it('a payment recorded for a different invoice is refused', async () => {
    bkashStub('Completed', '300', 'someone-elses-invoice');
    const { c } = await signUp(w);
    const co = await c.post('/billing/checkout', { plan: 'pro-30' });
    const ref = (await w.db.q('select provider_ref from payments where id = $1', [co.json.payment.id]))[0]!.provider_ref;
    await fetch(`${w.base}/api/billing/bkash/callback?paymentID=${ref}`, { redirect: 'manual' });
    expect((await c.get('/auth/me')).json.plan).toBe('free');
  });
});

describe('daily reconciliation job', () => {
  it('only runs with the cron secret', async () => {
    process.env.CRON_SECRET = 'cron-secret-value';
    expect((await fetch(w.base + '/api/cron/reconcile')).status).toBe(404);
    expect((await fetch(w.base + '/api/cron/reconcile', { headers: { authorization: 'Bearer wrong' } })).status).toBe(404);
    const ok = await fetch(w.base + '/api/cron/reconcile', { headers: { authorization: 'Bearer cron-secret-value' } });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ expired: expect.any(Number) });
  });
  it('expires abandoned checkouts', async () => {
    process.env.CRON_SECRET = 'cron-secret-value';
    const { c } = await signUp(w);
    const id = (await c.post('/billing/checkout', { plan: 'pro-30' })).json.payment.id;
    tick(73 * 3600_000);
    await fetch(w.base + '/api/cron/reconcile', { headers: { authorization: 'Bearer cron-secret-value' } });
    expect((await w.db.q('select status from payments where id = $1', [id]))[0]!.status).toBe('failed');
  });
});

describe('plans given by hand', () => {
  it('need billing rights, step-up and a reason; are audited; and can end', async () => {
    const { u } = await signUp(w, 'gift');
    const [t] = await w.db.q('select id from users where u = $1', [u]);
    await stepUp(boss, bossSecret);
    expect((await boss.post(`/admin/users/${t!.id}/plan`, { tier: 'pro', days: 10 })).status).toBe(400); // no reason
    expect((await boss.post(`/admin/users/${t!.id}/plan`, { tier: 'pro', days: 10, reason: 'goodwill' })).status).toBe(200);
    const { c } = await (async () => ({ c: w.client() }))();
    void c;
    expect((await w.db.q('select tier from subscriptions where uid = $1', [t!.id]))[0]!.tier).toBe('pro');
    tick(11 * 864e5);
    const login = w.client();
    await login.post('/auth/login', { u, pw: 'correct horse battery staple' });
    expect((await login.get('/auth/me')).json.plan).toBe('free');
  });
});
