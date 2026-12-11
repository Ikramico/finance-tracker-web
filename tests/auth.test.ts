import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PASSWORD, codeFor, enableMfa, fakeClock, signUp, startWorld, tick, type World } from './harness.js';

let w: World;
beforeAll(async () => {
  w = await startWorld();
  fakeClock();
});
afterAll(async () => {
  vi.useRealTimers();
  await w.close();
});

describe('registration and sessions', () => {
  it('registers, sets an HttpOnly cookie and hands out recovery codes once', async () => {
    const c = w.client();
    const r = await c.post('/auth/register', { u: 'alice', pw: PASSWORD });
    expect(r.status).toBe(200);
    expect(r.json.recoveryCodes).toHaveLength(10);
    expect(r.headers.get('set-cookie')).toMatch(/HttpOnly/);
    expect(r.headers.get('set-cookie')).toMatch(/SameSite=Lax/);
    expect((await c.get('/auth/me')).json.u).toBe('alice');
  });

  it('refuses short passwords and taken names', async () => {
    const c = w.client();
    expect((await c.post('/auth/register', { u: 'shorty', pw: 'tooshort' })).status).toBe(400);
    expect((await c.post('/auth/register', { u: 'alice', pw: PASSWORD })).json.e).toMatch(/taken/);
  });

  it('stores only a hash of the session cookie', async () => {
    const { c } = await signUp(w);
    const value = decodeURIComponent(c.cookie.split('=')[1]!);
    const rows = await w.db.q('select id_hash from sessions');
    expect(rows.some((r) => r.id_hash === value)).toBe(false);
    expect(rows.some((r) => r.id_hash === crypto.createHash('sha256').update(value).digest('hex'))).toBe(true);
  });

  it('logout ends the session on the server, so a copied cookie stops working', async () => {
    const { c } = await signUp(w);
    const stolen = c.cookie;
    await c.post('/auth/logout');
    const thief = w.client();
    thief.cookie = stolen;
    expect((await thief.get('/auth/me')).status).toBe(401);
  });

  it('changing the password signs out every other device', async () => {
    const { c, u } = await signUp(w);
    const other = w.client();
    await other.post('/auth/login', { u, pw: PASSWORD });
    expect((await other.get('/auth/me')).status).toBe(200);
    const r = await c.post('/auth/password', { pw: PASSWORD, newPw: 'a brand new long passphrase' });
    expect(r.status).toBe(200);
    expect((await other.get('/auth/me')).status).toBe(401);
    expect((await c.get('/auth/me')).status).toBe(200);
  });

  it('idle sessions expire after 14 days', async () => {
    const { c } = await signUp(w);
    tick(15 * 864e5);
    expect((await c.get('/auth/me')).status).toBe(401);
  });
});

describe('request protection', () => {
  it('blocks state changes without the custom header and from other origins', async () => {
    const r1 = await fetch(w.base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    expect(r1.status).toBe(403);
    const c = w.client();
    const r2 = await c.req('POST', '/auth/login', { u: 'x', pw: 'y' }, { origin: 'https://evil.example' });
    expect(r2.status).toBe(403);
  });
  it('sends security headers on API answers', async () => {
    const r = await w.client().get('/health');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('cache-control')).toBe('no-store');
  });
  it('needs a session for data routes', async () => {
    expect((await w.client().get('/ws')).status).toBe(401);
  });
});

describe('passwords and rate limits', () => {
  it('upgrades an old scrypt hash to Argon2id on a successful login', async () => {
    const salt = crypto.randomBytes(16).toString('hex'), key = crypto.scryptSync('legacy-password-1', salt, 32).toString('hex');
    await w.db.q("insert into users(u, pw, created) values('legacy', $1, 1)", [salt + ':' + key]);
    const c = w.client();
    expect((await c.post('/auth/login', { u: 'legacy', pw: 'legacy-password-1' })).status).toBe(200);
    const [u] = await w.db.q("select pw from users where u = 'legacy'");
    expect(u!.pw).toMatch(/^\$argon2id\$/);
    expect((await w.client().post('/auth/login', { u: 'legacy', pw: 'legacy-password-1' })).status).toBe(200);
  });

  it('backs off after repeated failures, counting failures only', async () => {
    const { u } = await signUp(w);
    for (let i = 0; i < 10; i++) expect((await w.client().post('/auth/login', { u, pw: 'wrong-wrong-wrong' })).status).toBe(401);
    const blocked = await w.client().post('/auth/login', { u, pw: PASSWORD });
    expect(blocked.status).toBe(429);
    tick(31_000);
    expect((await w.client().post('/auth/login', { u, pw: PASSWORD })).status).toBe(200);
  });

  it('many successful logins never lock anyone out', async () => {
    const { u } = await signUp(w);
    for (let i = 0; i < 15; i++) expect((await w.client().post('/auth/login', { u, pw: PASSWORD })).status).toBe(200);
  });

  it('answers unknown users like wrong passwords', async () => {
    const r = await w.client().post('/auth/login', { u: 'nobody-here', pw: 'whatever-whatever' });
    expect(r.status).toBe(401);
    expect(r.json.e).toBe('Wrong username or password');
  });
});

describe('two-factor sign-in and recovery', () => {
  it('requires a code after enrolment, and refuses a replayed code', async () => {
    const { c, u } = await signUp(w);
    const { secret } = await enableMfa(c);
    const step1 = await w.client().post('/auth/login', { u, pw: PASSWORD });
    expect(step1.json.mfa).toBe(true);
    expect(step1.headers.get('set-cookie')).toBeNull();
    tick();
    const code = codeFor(secret);
    const ok = w.client();
    expect((await ok.post('/auth/login', { u, pw: PASSWORD, code })).status).toBe(200);
    expect((await w.client().post('/auth/login', { u, pw: PASSWORD, code })).status).toBe(401); // same code again
    expect((await w.client().post('/auth/login', { u, pw: PASSWORD, code: '000000' })).status).toBe(401);
  });

  it('stores the authenticator secret encrypted', async () => {
    const { c } = await signUp(w);
    const { secret } = await enableMfa(c);
    const rows = await w.db.q('select mfa_secret from users where mfa_secret is not null');
    expect(rows.every((r) => r.mfa_secret.startsWith('v1:') && !r.mfa_secret.includes(secret))).toBe(true);
  });

  it('a recovery code signs in once and then is spent', async () => {
    const { c, u } = await signUp(w);
    const { codes } = await enableMfa(c);
    expect((await w.client().post('/auth/login', { u, pw: PASSWORD, code: codes[0] })).status).toBe(200);
    expect((await w.client().post('/auth/login', { u, pw: PASSWORD, code: codes[0] })).status).toBe(401);
  });

  it('a recovery code resets a forgotten password and signs out all sessions', async () => {
    const { c, u, codes } = await signUp(w);
    const r = await w.client().post('/auth/recover', { u, code: codes[1], pw: 'a new long passphrase here' });
    expect(r.status).toBe(200);
    expect((await c.get('/auth/me')).status).toBe(401);
    expect((await w.client().post('/auth/login', { u, pw: 'a new long passphrase here' })).status).toBe(200);
    expect((await w.client().post('/auth/recover', { u, code: codes[1], pw: 'another long passphrase 2' })).status).toBe(401);
  });

  it('turning two-factor off needs the password and a code', async () => {
    const { c } = await signUp(w);
    const { secret } = await enableMfa(c);
    expect((await c.post('/auth/mfa/disable', { pw: 'wrong', code: '123456' })).status).toBe(401);
    tick();
    expect((await c.post('/auth/mfa/disable', { pw: PASSWORD, code: codeFor(secret) })).status).toBe(200);
    expect((await c.get('/auth/me')).json.mfa).toBe(false);
  });

  it('sharing features need two-factor on', async () => {
    const { c } = await signUp(w);
    const ws = await c.post('/ws', { name: 'Main', cfg: {} });
    const r = await c.post(`/ws/${ws.json.id}/share-group`, { group: 'x' });
    expect(r.status).toBe(403);
    expect(r.json.code).toBe('MFA_REQUIRED');
  });

  it('legacy accounts can still use their security question until they save recovery codes', async () => {
    const hashed = await (await import('../server/security/passwords.js')).hashPassword('old-answer');
    await w.db.q("insert into users(u, pw, q, a, created) values('oldtimer', $1, 'First pet?', $2, 1)", [hashed, hashed]);
    expect((await w.client().post('/auth/recover/question', { u: 'oldtimer' })).json.q).toBe('First pet?');
    expect((await w.client().post('/auth/recover/question', { u: 'ghost' })).json.q).toBeNull();
    const r = await w.client().post('/auth/recover', { u: 'oldtimer', sa: 'old-answer', pw: 'a new long passphrase here' });
    expect(r.status).toBe(200);
  });
});
