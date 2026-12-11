import { Q } from '../db.js';

export interface Entitlement {
  plan: string;
  until: number | null;
}
/** The plan an account has right now. A subscription whose end date has passed counts as free. */
export async function entitlementOf(uid: number): Promise<Entitlement> {
  const [s] = await Q('select tier, status, current_period_end from subscriptions where uid = $1', [uid]);
  const end = s?.current_period_end == null ? null : Number(s.current_period_end);
  if (s && s.status === 'active' && s.tier !== 'free' && (end === null || end > Date.now())) return { plan: s.tier, until: end };
  return { plan: 'free', until: null };
}
