// Runs the real Express app against an in-process Postgres (PGlite) with the real migrations.
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import * as OTPAuth from 'otpauth';
import { vi } from 'vitest';
import { setDb, type Db } from '../server/db.js';
import { pgliteDb } from '../server/db-pglite.js';
import { createApp } from '../server/app.js';
import { resetMigrationState } from '../server/migrations.js';

process.env.SECRET = 'test-secret-test-secret-test-secret-123456';
process.env.MFA_KEY = Buffer.alloc(32, 7).toString('base64');
process.env.HIBP_DISABLED = '1';
process.env.NODE_ENV = 'test';
process.env.REGISTER_FREE_PER_IP = '100000';

export interface Reply {
  status: number;
  json: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  headers: Headers;
}

export class Client {
  cookie = '';
  constructor(private base: string) {}
  async req(method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<Reply> {
    const headers: Record<string, string> = { 'x-requested-with': 'fetch', ...extra };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (this.cookie) headers.cookie = this.cookie;
    const r = await fetch(this.base + '/api' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
    const set = r.headers.get('set-cookie');
    if (set) {
      const [pair] = set.split(';');
      this.cookie = pair!.endsWith('=') ? '' : pair!;
    }
    const text = await r.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* not json */
    }
    return { status: r.status, json, headers: r.headers };
  }
  get = (p: string) => this.req('GET', p);
  post = (p: string, b: unknown = {}) => this.req('POST', p, b);
  put = (p: string, b: unknown = {}) => this.req('PUT', p, b);
  del = (p: string, b?: unknown) => this.req('DELETE', p, b);
}

export interface World {
  db: Db;
  server: Server;
  base: string;
  client: () => Client;
  close: () => Promise<void>;
}

export async function startWorld(): Promise<World> {
  const db = pgliteDb();
  setDb(db);
  resetMigrationState();
  const server = await new Promise<Server>((ok) => {
    const s = createApp().listen(0, '127.0.0.1', () => ok(s));
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    db,
    server,
    base,
    client: () => new Client(base),
    close: async () => {
      await new Promise((ok) => server.close(ok));
      setDb(undefined);
    },
  };
}

let n = 0;
export const PASSWORD = 'correct horse battery staple';
/** Creates an account and returns a signed-in client. */
export async function signUp(w: World, name?: string): Promise<{ c: Client; u: string; codes: string[] }> {
  const u = name ?? `user${++n}`, c = w.client();
  const r = await c.post('/auth/register', { u, pw: PASSWORD });
  if (r.status !== 200) throw new Error('register failed: ' + JSON.stringify(r.json));
  return { c, u, codes: r.json.recoveryCodes };
}

// ---- two-factor helpers. The server refuses a code step it has already accepted, so tests move the clock forward. ----
export const fakeClock = () => vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
export const tick = (ms = 30_000) => vi.setSystemTime(Date.now() + ms);
export const codeFor = (secret: string, u = 'x') =>
  new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret), digits: 6, period: 30, algorithm: 'SHA1', label: u }).generate();

/** Turns two-factor on for a signed-in client. Returns the secret (for later codes) and the recovery codes. */
export async function enableMfa(c: Client): Promise<{ secret: string; codes: string[] }> {
  const b = await c.post('/auth/mfa/begin');
  const secret = b.json.secret as string;
  tick();
  const e = await c.post('/auth/mfa/enable', { code: codeFor(secret) });
  if (e.status !== 200) throw new Error('enable failed: ' + JSON.stringify(e.json));
  return { secret, codes: e.json.recoveryCodes };
}

/** Gives an account an admin role directly in the database (what `npm run make-admin` does), after it has two-factor on. */
export async function makeStaff(w: World, c: Client, u: string, roles: string[] = ['owner']): Promise<{ secret: string }> {
  const { secret } = await enableMfa(c);
  const [row] = await w.db.q('select id from users where u = $1', [u]);
  for (const r of roles) await w.db.q('insert into admin_roles(uid, role, granted_by, granted_at) values($1, $2, $3, $4)', [row!.id, r, 'test', Date.now()]);
  return { secret };
}
/** Proves the second factor again so sensitive admin calls are allowed for five minutes. */
export async function stepUp(c: Client, secret: string): Promise<void> {
  tick();
  const r = await c.post('/auth/step-up', { code: codeFor(secret) });
  if (r.status !== 200) throw new Error('step-up failed: ' + JSON.stringify(r.json));
}
