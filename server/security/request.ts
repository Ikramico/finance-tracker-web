import crypto from 'node:crypto';
import type { Request } from 'express';
import { env } from '../env.js';

/** Vercel sets these itself; a client cannot supply them. */
export const clientIp = (req: Request): string => {
  const h = req.headers['x-vercel-forwarded-for'] ?? req.headers['x-real-ip'] ?? req.socket.remoteAddress ?? '';
  return String(Array.isArray(h) ? h[0] : h).split(',')[0]!.trim() || 'unknown';
};
export const hmac = (label: string, value: string): string => crypto.createHmac('sha256', env.secret).update(label + ':' + value).digest('hex');
/** Constant-time comparison of two strings. */
export const safeEqual = (a: string, b: string): boolean => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
export const sha256 = (value: string): string => crypto.createHash('sha256').update(value).digest('hex');
export const ipHash = (req: Request): string => hmac('ip', clientIp(req)).slice(0, 16);
export const userAgent = (req: Request): string => String(req.headers['user-agent'] ?? '').slice(0, 200);
