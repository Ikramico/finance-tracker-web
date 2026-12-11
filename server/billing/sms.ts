// The phone that receives bKash payments forwards each confirmation SMS to /api/billing/sms-webhook.
// The request is signed (HMAC-SHA256 over "timestamp.body") with a secret only your phone and the server know.
import crypto from 'node:crypto';

export const SIGNATURE_WINDOW_MS = 5 * 60_000;

export const sign = (secret: string, timestamp: string, rawBody: string): string =>
  crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');

export function signatureOk(secret: string, timestamp: string, rawBody: string, given: string): boolean {
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > SIGNATURE_WINDOW_MS) return false;
  const want = Buffer.from(sign(secret, timestamp, rawBody), 'hex'), got = Buffer.from(given, 'hex');
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

export interface ParsedSms {
  amount: number;
  trxId: string;
}
/** Pulls the amount and TrxID out of a "you have received" message. Returns null when it is not one. */
export function parseReceivedSms(body: string): ParsedSms | null {
  if (!/received/i.test(body)) return null;
  const amount = /(?:Tk\.?|BDT|৳)\s?([\d,]+(?:\.\d{1,2})?)/i.exec(body);
  const trx = /TrxID\s*[:#]?\s*([A-Z0-9]{8,14})/i.exec(body);
  if (!amount || !trx) return null;
  return { amount: Number(amount[1]!.replace(/,/g, '')), trxId: trx[1]!.toUpperCase() };
}
