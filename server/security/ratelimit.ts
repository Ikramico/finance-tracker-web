// Counts FAILED attempts only, with exponential back-off: after `free` failures within 24 hours the wait is
// 30 s, then 60 s, 120 s ... up to 15 minutes since the last failure. A successful sign-in clears the account's count.
import { Q } from '../db.js';
import { bad } from '../http.js';

const DAY = 864e5, BASE = 30_000, CAP = 15 * 60_000;

export async function retryAfterMs(key: string, free: number): Promise<number> {
  const [r] = await Q('select count(*)::int n, max(t) last from auth_fail where k = $1 and t > $2', [key, Date.now() - DAY]);
  const n = Number(r?.n ?? 0);
  if (n < free) return 0;
  const wait = Math.min(BASE * 2 ** (n - free), CAP);
  return Math.max(0, Number(r?.last ?? 0) + wait - Date.now());
}
/** Throws 429 when any of the keys is waiting out a back-off. Each entry is [key, failures allowed before back-off]. */
export async function guard(keys: Array<[string, number]>): Promise<void> {
  for (const [k, free] of keys) {
    const ms = await retryAfterMs(k, free);
    if (ms > 0) throw bad(`Too many failed attempts. Try again in ${Math.ceil(ms / 1000)} seconds.`, 429, 'RATE_LIMIT');
  }
}
export async function recordFail(...keys: string[]): Promise<void> {
  for (const k of keys) await Q('insert into auth_fail(k, t) values($1, $2)', [k, Date.now()]);
  if (Math.random() < 0.02) await Q('delete from auth_fail where t < $1', [Date.now() - DAY]);
}
export const clearFails = (...keys: string[]): Promise<unknown> => Q('delete from auth_fail where k = any($1::text[])', [keys]);
