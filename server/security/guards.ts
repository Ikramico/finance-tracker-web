import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { Q } from '../db.js';
import { bad, fail, wrap } from '../http.js';
import { loadSession } from './sessions.js';

export const ROLES = ['support', 'billing', 'owner'] as const;
export type Role = (typeof ROLES)[number];

/** Security headers for every API answer. The page itself gets its headers from vercel.json. */
export const apiHeaders: RequestHandler = (_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
};

/**
 * CSRF defence on top of SameSite=Lax cookies: a state-changing request must carry a custom header (a cross-site form
 * cannot add one) and, when the browser sends an Origin, it must be this site.
 */
export const csrf: RequestHandler = (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.path.startsWith('/billing/sms-webhook')) return next(); // signed by the phone, no cookie involved
  if (req.headers['x-requested-with'] !== 'fetch') return fail(res, 403, 'Blocked: missing request header');
  const origin = req.headers.origin;
  if (origin) {
    let host = '';
    try {
      host = new URL(origin).host;
    } catch {
      /* falls through to the refusal below */
    }
    if (host !== req.headers.host) return fail(res, 403, 'Blocked: request came from another site');
  }
  next();
};

export const signedIn: RequestHandler = wrap(async (req, res, next) => {
  const u = await loadSession(req);
  if (!u) return fail(res, 401, 'Sign in again');
  req.user = u;
  next();
});

/** Needed for sharing features and everything admin: the account must have two-factor sign-in on. */
export const needMfa: RequestHandler = (req, res, next) => {
  if (!req.user?.mfa) return fail(res, 403, 'Turn on two-factor sign-in first (Settings, Security).', 'MFA_REQUIRED');
  next();
};

/** Admin access: a role from the database (never a username in config), with two-factor on. */
export const hasRole =
  (...allowed: Role[]): RequestHandler =>
  wrap(async (req: Request, res: Response, next: NextFunction) => {
    const user = req.user;
    if (!user) return fail(res, 401, 'Sign in again');
    const rows = await Q('select role from admin_roles where uid = $1', [user.id]);
    const roles = rows.map((r) => r.role as string);
    if (!roles.some((r) => allowed.includes(r as Role))) return res.sendStatus(404); // looks like the route does not exist
    if (!user.mfa) return fail(res, 403, 'Turn on two-factor sign-in to use the admin area.', 'MFA_REQUIRED');
    req.roles = roles;
    next();
  });

/** Sensitive admin actions need a fresh authenticator code (entered within the last 5 minutes). */
export const stepUp: RequestHandler = (req, res, next) => {
  if (!req.user || req.user.stepupUntil < Date.now()) return fail(res, 403, 'Enter your authenticator code to continue.', 'STEPUP');
  next();
};

export const needReason = (v: unknown): string => {
  const s = String(v ?? '').trim();
  if (s.length < 3) throw bad('A reason is required (it goes in the audit log)');
  return s.slice(0, 300);
};
