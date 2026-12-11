import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { hash as argonHash, verify as argonVerify } from '@node-rs/argon2';
import { env } from '../env.js';
import { bad } from '../http.js';

const scrypt = promisify(crypto.scrypt) as (pw: string, salt: string, len: number) => Promise<Buffer>;

// OWASP minimum for Argon2id: 19 MiB memory, 2 iterations, 1 lane.
const PARAMS = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;
export const hashPassword = (pw: string): Promise<string> => argonHash(pw, PARAMS);

const outdated = (stored: string): boolean => {
  const m = /m=(\d+),t=(\d+),p=(\d+)/.exec(stored);
  return !m || +m[1]! < PARAMS.memoryCost || +m[2]! < PARAMS.timeCost || +m[3]! < PARAMS.parallelism;
};

export interface Verified {
  ok: boolean;
  /** True when the password is right but the stored hash is old (scrypt or weaker Argon2): store a new one. */
  rehash: boolean;
}
export async function verifyPassword(pw: string, stored: string | null | undefined): Promise<Verified> {
  const s = stored ?? '';
  if (s.startsWith('$argon2id$')) {
    const ok = await argonVerify(s, pw).catch(() => false);
    return { ok, rehash: ok && outdated(s) };
  }
  // Hashes made by the first version of the app: "salt:key" (scrypt, default cost).
  const [salt, key] = s.split(':');
  if (!salt || !key) return { ok: false, rehash: false };
  const want = Buffer.from(key, 'hex'), got = await scrypt(pw, salt, 32);
  return { ok: want.length === got.length && crypto.timingSafeEqual(want, got), rehash: true };
}

// Checking an unknown username costs the same as a wrong password, so timing does not reveal which accounts exist.
let dummy: Promise<string> | undefined;
export const burnTime = async (pw: string): Promise<void> => {
  dummy ??= hashPassword(crypto.randomBytes(16).toString('hex'));
  await verifyPassword(pw, await dummy);
};

// Pwned Passwords k-anonymity range API: only the first 5 characters of the SHA-1 leave the server. Fails open.
export async function isBreached(pw: string): Promise<boolean> {
  if (!env.hibpEnabled) return false;
  const sha = crypto.createHash('sha1').update(pw).digest('hex').toUpperCase();
  try {
    const r = await fetch('https://api.pwnedpasswords.com/range/' + sha.slice(0, 5), { headers: { 'Add-Padding': 'true' }, signal: AbortSignal.timeout(2000) });
    if (!r.ok) return false;
    const suffix = sha.slice(5);
    return (await r.text()).split('\n').some((line) => {
      const [h, n] = line.trim().split(':');
      return h === suffix && Number(n) > 0;
    });
  } catch {
    return false;
  }
}

/** Rules for a NEW password: length matters, composition rules do not. */
export async function checkNewPassword(pw: unknown): Promise<string> {
  if (typeof pw !== 'string' || pw.length < 10) throw bad('The password needs 10 or more characters');
  if (pw.length > 200) throw bad('The password is too long (200 characters at most)');
  if (await isBreached(pw)) throw bad('That password appears in known data breaches. Choose a different one.');
  return pw;
}
