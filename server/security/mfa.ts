// Two-factor sign-in: TOTP (RFC 6238) with the secret encrypted at rest, plus single-use recovery codes.
import crypto from 'node:crypto';
import * as OTPAuth from 'otpauth';
import { Q } from '../db.js';
import { env } from '../env.js';
import { hmac } from './request.js';

// ---- secret encryption (AES-256-GCM, key from MFA_KEY, version tag for rotation) ----
export const encryptSecret = (plain: string): string => {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', env.mfaKey, iv);
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return 'v1:' + Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
};
export const decryptSecret = (stored: string): string => {
  if (!stored.startsWith('v1:')) throw new Error('Unknown secret format');
  const b = Buffer.from(stored.slice(3), 'base64'), d = crypto.createDecipheriv('aes-256-gcm', env.mfaKey, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
};

const totp = (secretB32: string, label: string): OTPAuth.TOTP =>
  new OTPAuth.TOTP({ issuer: 'Finance Tracker', label, algorithm: 'SHA1', digits: 6, period: 30, secret: OTPAuth.Secret.fromBase32(secretB32) });

/** Starts enrolment: a new secret is stored (encrypted) but not active until a code from it is confirmed. */
export async function beginEnrol(uid: number, username: string): Promise<{ secret: string; uri: string }> {
  const secret = new OTPAuth.Secret({ size: 20 }).base32;
  await Q('update users set mfa_secret = $1, mfa_last_step = null where id = $2 and not mfa_enabled', [encryptSecret(secret), uid]);
  return { secret, uri: totp(secret, username).toString() };
}

/** Checks a 6-digit code. A code that was already accepted (same or earlier 30-second step) is refused, so it cannot be replayed. */
export async function verifyTotp(uid: number, code: unknown): Promise<boolean> {
  const digits = String(code ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(digits)) return false;
  const [u] = await Q('select u, mfa_secret from users where id = $1', [uid]);
  if (!u?.mfa_secret) return false;
  const delta = totp(decryptSecret(u.mfa_secret), u.u).validate({ token: digits, window: 1 });
  if (delta === null) return false;
  const step = Math.floor(Date.now() / 30_000) + delta;
  const won = await Q('update users set mfa_last_step = $1 where id = $2 and (mfa_last_step is null or mfa_last_step < $1) returning id', [step, uid]);
  return won.length === 1;
}

// ---- recovery codes ----
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const normCode = (c: string): string => c.toUpperCase().replace(/[^A-Z0-9]/g, '');
export const looksLikeRecoveryCode = (c: unknown): boolean => normCode(String(c ?? '')).length === 10;
const codeHash = (c: string): string => hmac('recovery', normCode(c));

export const newRecoveryCodes = (n = 10): string[] =>
  Array.from({ length: n }, () => {
    const s = Array.from({ length: 10 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
    return s.slice(0, 5) + '-' + s.slice(5);
  });
export async function storeRecoveryCodes(uid: number, codes: string[]): Promise<void> {
  await Q('delete from recovery_codes where uid = $1', [uid]);
  await Q('insert into recovery_codes(uid, code_hash) select $1, unnest($2::text[])', [uid, codes.map(codeHash)]);
}
export async function useRecoveryCode(uid: number, code: unknown): Promise<boolean> {
  if (!looksLikeRecoveryCode(code)) return false;
  const r = await Q('update recovery_codes set used_at = $3 where uid = $1 and code_hash = $2 and used_at is null returning code_hash', [uid, codeHash(String(code)), Date.now()]);
  return r.length === 1;
}
export const recoveryLeft = async (uid: number): Promise<number> => Number((await Q('select count(*)::int n from recovery_codes where uid = $1 and used_at is null', [uid]))[0]?.n ?? 0);
