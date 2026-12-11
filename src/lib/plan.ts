// What each plan includes. Plans are bought in Settings and approved automatically (see docs/SYSTEM_DESIGN_SECURITY_BILLING.md).
import { ME } from './state';
import { mo, nextM, today } from './core';

export interface PlanLimits { name: string; months: number; daysAhead: number; suggestions: boolean }
export const LIMITS: Record<string, PlanLimits> = {
  free: { name: 'Free', months: 4, daysAhead: 130, suggestions: false },
  pro: { name: 'Pro', months: 12, daysAhead: 395, suggestions: true },
};
export const planName = (): string => (LIMITS[ME.plan] ? ME.plan : 'free');
export const limits = (): PlanLimits => LIMITS[planName()]!;
export const isPro = (): boolean => planName() === 'pro';
// The last month the plan may predict: this month plus (months - 1) more.
export const horizonEnd = (): string => nextM(mo(today()), limits().months - 1);
export const horizonLabel = (): string => limits().months + ' months';
