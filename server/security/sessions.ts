// Server-side sessions. The browser holds a random 256-bit value in an HttpOnly cookie; the database holds only its
// SHA-256, so a database leak cannot be replayed. Every request looks the session up, so revoking is immediate.
import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { Q } from '../db.js';
import { env } from '../env.js';
import type { AuthUser } from '../types.js';
import { ipHash, sha256, userAgent } from './request.js';

const IDLE = 14 * 864e5, ABSOLUTE = 30 * 864e5, ADMIN_ABSOLUTE = 8 * 36e5, TOUCH_EVERY = 5 * 60_000;
export const STEPUP_MS = 5 * 60_000;
const cookieName = (): string => (env.isProd ? '__Host-sid' : 'sid');

const readCookie = (req: Request, name: string): string | null => {
  for (const part of String(req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
};
const setCookie = (res: Response, value: string, maxAgeS: number): void => {
  res.append('Set-Cookie', `${cookieName()}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeS}${env.isProd ? '; Secure' : ''}`);
};
export const clearCookie = (res: Response): void => setCookie(res, '', 0);

export async function createSession(req: Request, res: Response, uid: number, isAdmin: boolean): Promise<void> {
  const id = crypto.randomBytes(32).toString('base64url'), now = Date.now(), life = isAdmin ? ADMIN_ABSOLUTE : ABSOLUTE;
  await Q('insert into sessions(id_hash, pid, uid, created, last_seen, expires, ip_hash, ua) values($1, $2, $3, $4, $4, $5, $6, $7)', [sha256(id), crypto.randomBytes(8).toString('hex'), uid, now, now + life, ipHash(req), userAgent(req)]);
  setCookie(res, id, Math.floor(life / 1000));
}

export async function loadSession(req: Request): Promise<AuthUser | null> {
  const id = readCookie(req, cookieName());
  if (!id || id.length > 100) return null;
  const now = Date.now();
  const [s] = await Q(
    `select s.pid, s.uid, s.last_seen, s.stepup_until, u.u, u.mfa_enabled
       from sessions s join users u on u.id = s.uid
      where s.id_hash = $1 and s.revoked_at is null and s.expires > $2 and s.last_seen > $3 and not u.disabled`,
    [sha256(id), now, now - IDLE],
  );
  if (!s) return null;
  if (now - Number(s.last_seen) > TOUCH_EVERY) await Q('update sessions set last_seen = $1 where id_hash = $2', [now, sha256(id)]);
  return { id: s.uid, u: s.u, pid: s.pid, mfa: !!s.mfa_enabled, stepupUntil: Number(s.stepup_until ?? 0) };
}

export const revokeCurrent = (req: Request): Promise<unknown> => {
  const id = readCookie(req, cookieName());
  return id ? Q('update sessions set revoked_at = $1 where id_hash = $2 and revoked_at is null', [Date.now(), sha256(id)]) : Promise.resolve();
};
/** Ends every session of an account, except the one with public id `keepPid` when given. */
export const revokeAll = (uid: number, keepPid?: string): Promise<unknown> =>
  Q('update sessions set revoked_at = $1 where uid = $2 and revoked_at is null and ($3::text is null or pid <> $3)', [Date.now(), uid, keepPid ?? null]);
export const revokeOne = async (uid: number, pid: string): Promise<boolean> =>
  (await Q('update sessions set revoked_at = $1 where uid = $2 and pid = $3 and revoked_at is null returning pid', [Date.now(), uid, pid])).length === 1;
export const markStepUp = (pid: string): Promise<unknown> => Q('update sessions set stepup_until = $1 where pid = $2', [Date.now() + STEPUP_MS, pid]);
export const listSessions = (uid: number) =>
  Q('select pid, created, last_seen, expires, ua from sessions where uid = $1 and revoked_at is null and expires > $2 order by last_seen desc', [uid, Date.now()]);
