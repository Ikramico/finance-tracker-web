// Daily safety net (Vercel Cron). Settles payments whose redirect or SMS was missed, expires abandoned ones,
// and alerts when something has been waiting for a person too long.
import { Router } from 'express';
import { Q } from '../db.js';
import { sendAlert } from '../alerts.js';
import { env } from '../env.js';
import { wrap } from '../http.js';
import { finalizeProviderPayment, tryAutoMatch } from '../billing/service.js';
import { safeEqual } from '../security/request.js';

export const cron = Router();

cron.get('/reconcile', wrap(async (req, res) => {
  const secret = env.cronSecret;
  if (!secret || !safeEqual(String(req.headers.authorization ?? ''), `Bearer ${secret}`)) return void res.sendStatus(404);
  const now = Date.now(), out = { settled: 0, matched: 0, expired: 0, waiting: 0 };

  // bKash checkouts the person never came back from.
  for (const p of await Q("select id from payments where status = 'pending' and provider = 'bkash' and provider_ref is not null and created < $1 limit 100", [now - 15 * 60_000])) {
    if ((await finalizeProviderPayment(p.id as string).catch(() => 'pending')) === 'succeeded') out.settled++;
  }
  // Submitted TrxIDs whose SMS arrived later.
  for (const p of await Q("select id from payments where status = 'submitted' limit 200")) if (await tryAutoMatch(p.id as string)) out.matched++;
  // Abandoned checkouts.
  out.expired = (await Q("update payments set status = 'failed', note = 'expired' where status = 'pending' and created < $1 returning id", [now - 72 * 3600_000])).length;
  // Needs a person.
  const [w] = await Q("select count(*)::int n from payments where status = 'submitted' and submitted_at < $1", [now - 3600_000]);
  out.waiting = Number(w?.n ?? 0);
  if (out.waiting > 0) await sendAlert(`${out.waiting} payment(s) have waited over an hour for approval. Open Admin, Payments.`);
  await Q('delete from auth_fail where t < $1', [now - 864e5]);
  res.json(out);
}));
