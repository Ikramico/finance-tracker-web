// Payment providers share one small interface, so the rest of the app does not care which one is active.
//  - manual: the person sends money to your bKash number and submits the TrxID; a signed SMS from your phone confirms it.
//  - bkash:  bKash tokenized checkout. The server creates the payment, the person pays on bKash's page, and the server
//            confirms with bKash directly (execute + query) before anything is activated.
import { env } from '../env.js';

export interface CheckoutInput {
  paymentId: string;
  amount: number;
  username: string;
  callbackUrl: string;
}
export interface CheckoutResult {
  /** The provider's id for this payment, if it has one. */
  providerRef?: string;
  /** Where to send the person (hosted checkout). */
  redirectUrl?: string;
  /** What to show the person for providers without a hosted page. */
  instructions?: { method: string; number: string; amount: number; reference: string };
}
export interface Verification {
  status: 'paid' | 'pending' | 'failed';
  amount?: number;
  currency?: string;
  /** Our own payment id as the provider recorded it. Must equal the payment being verified. */
  invoice?: string;
  trxId?: string;
}
export interface Provider {
  name: 'manual' | 'bkash';
  createCheckout(i: CheckoutInput): Promise<CheckoutResult>;
  /** Asks the provider (server to server) what happened. Never trusts a redirect or a webhook body. */
  verify(providerRef: string): Promise<Verification>;
}

const manual: Provider = {
  name: 'manual',
  async createCheckout(i) {
    const number = process.env.BKASH_RECEIVE_NUMBER;
    if (!number) throw new Error('BKASH_RECEIVE_NUMBER is not set');
    return { instructions: { method: 'bkash-send-money', number, amount: i.amount, reference: i.paymentId.slice(0, 8).toUpperCase() } };
  },
  async verify() {
    return { status: 'pending' }; // confirmation arrives as a signed SMS, not by asking
  },
};

// ---- bKash tokenized checkout (documented v1.2.0-beta flow). Run bKash's sandbox checks before using it live. ----
type Fetch = typeof fetch;
let fetcher: Fetch = (...a) => fetch(...a);
/** Tests replace the network. */
export const setProviderFetch = (f: Fetch | undefined): void => {
  fetcher = f ?? ((...a) => fetch(...a));
};

const bk = () => {
  const base = process.env.BKASH_BASE_URL || 'https://tokenized.sandbox.bka.sh/v1.2.0-beta';
  const key = process.env.BKASH_APP_KEY, secret = process.env.BKASH_APP_SECRET, user = process.env.BKASH_USERNAME, pass = process.env.BKASH_PASSWORD;
  if (!key || !secret || !user || !pass) throw new Error('bKash credentials are not set');
  return { base, key, secret, user, pass };
};
let token: { v: string; exp: number } | undefined;
async function bkToken(): Promise<string> {
  if (token && token.exp > Date.now() + 60_000) return token.v;
  const c = bk();
  const r = await fetcher(`${c.base}/tokenized/checkout/token/grant`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', username: c.user, password: c.pass },
    body: JSON.stringify({ app_key: c.key, app_secret: c.secret }),
    signal: AbortSignal.timeout(10_000),
  });
  const j = (await r.json()) as { id_token?: string; expires_in?: number };
  if (!j.id_token) throw new Error('bKash did not give a token');
  token = { v: j.id_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 };
  return token.v;
}
async function bkPost(path: string, body: unknown): Promise<Record<string, unknown>> {
  const c = bk();
  const r = await fetcher(`${c.base}/tokenized/checkout/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', authorization: await bkToken(), 'x-app-key': c.key },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  return (await r.json()) as Record<string, unknown>;
}

const bkash: Provider = {
  name: 'bkash',
  async createCheckout(i) {
    const j = await bkPost('create', { mode: '0011', payerReference: i.username, callbackURL: i.callbackUrl, amount: String(i.amount), currency: 'BDT', intent: 'sale', merchantInvoiceNumber: i.paymentId });
    if (!j.paymentID || !j.bkashURL) throw new Error('bKash could not start the payment');
    return { providerRef: String(j.paymentID), redirectUrl: String(j.bkashURL) };
  },
  async verify(providerRef) {
    // Executing is what actually takes the money; querying afterwards is the source of truth for the result.
    await bkPost('execute', { paymentID: providerRef }).catch(() => undefined);
    const j = await bkPost('payment/status', { paymentID: providerRef });
    const state = String(j.transactionStatus ?? '');
    const status = state === 'Completed' ? 'paid' : ['Initiated', 'Authorized'].includes(state) ? 'pending' : 'failed';
    return { status, amount: Number(j.amount), currency: String(j.currency ?? ''), invoice: String(j.merchantInvoiceNumber ?? ''), trxId: String(j.trxID ?? '') };
  },
};

export const providerFor = (name: string): Provider => (name === 'bkash' ? bkash : manual);
export const activeProvider = (): Provider => providerFor(env.provider);
