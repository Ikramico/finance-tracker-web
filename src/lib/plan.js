// What each plan includes. Billing comes later: today a plan is set on the account (see sql/005 and README).
import { ME } from './state.js';
import { mo, nextM, today } from './core.js';

export const LIMITS = {
  free: { name: 'Free', months: 4, daysAhead: 130, suggestions: false },
  pro: { name: 'Pro', months: 12, daysAhead: 395, suggestions: true },
};
export const planName = () => (LIMITS[ME.plan] ? ME.plan : 'free');
export const limits = () => LIMITS[planName()];
export const isPro = () => planName() === 'pro';
// The last month the plan may predict: this month plus (months - 1) more.
export const horizonEnd = () => nextM(mo(today()), limits().months - 1);
export const horizonLabel = () => limits().months + ' months';
