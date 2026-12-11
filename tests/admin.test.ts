import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PASSWORD, enableMfa, fakeClock, makeStaff, signUp, startWorld, stepUp, tick, type Client, type World } from './harness.js';
import { firstBrokenAuditRow } from '../server/audit.js';

let w: World;
let boss: Client, bossSecret: string;
beforeAll(async () => {
  w = await startWorld();
  fakeClock();
  const s = await signUp(w, 'boss');
  boss = s.c;
  bossSecret = (await makeStaff(w, boss, 'boss', ['owner'])).secret;
});
afterAll(async () => {
  vi.useRealTimers();
  await w.close();
});

describe('who counts as an admin', () => {
  it('ordinary accounts see the admin routes as missing', async () => {
    const { c } = await signUp(w);
    expect((await c.get('/admin/summary')).status).toBe(404);
    expect((await c.get('/admin/users')).status).toBe(404);
  });

  it('a username in the old ADMIN_USERS setting grants nothing (no name squatting)', async () => {
    process.env.ADMIN_USERS = 'squatter';
    const { c } = await signUp(w, 'squatter');
    expect((await c.get('/admin/summary')).status).toBe(404);
    expect((await c.get('/auth/me')).json.roles).toEqual([]);
    delete process.env.ADMIN_USERS;
  });

  it('a role without two-factor is not enough', async () => {
    const { c, u } = await signUp(w);
    const [row] = await w.db.q('select id from users where u = $1', [u]);
    await w.db.q("insert into admin_roles(uid, role, granted_by, granted_at) values($1, 'support', 'test', 1)", [row!.id]);
    const r = await c.get('/admin/summary');
    expect(r.status).toBe(403);
    expect(r.json.code).toBe('MFA_REQUIRED');
  });

  it('admin sessions last 8 hours, not 30 days', async () => {
    const c = w.client();
    const { secret } = await makeStaff(w, (await signUp(w, 'shift')).c, 'shift', ['support']);
    expect(secret).toBeTruthy();
    tick();
    const { codeFor } = await import('./harness.js');
    expect((await c.post('/auth/login', { u: 'shift', pw: PASSWORD, code: codeFor(secret) })).status).toBe(200);
    expect((await c.get('/admin/summary')).status).toBe(200);
    tick(9 * 36e5);
    expect((await c.get('/auth/me')).status).toBe(401);
  });
});

describe('sensitive actions', () => {
  it('need a fresh authenticator code and a reason', async () => {
    const { u } = await signUp(w, 'victim1');
    const [t] = await w.db.q('select id from users where u = $1', [u]);
    tick(6 * 60_000); // earlier step-up has lapsed
    const noStep = await boss.post(`/admin/users/${t!.id}/suspend`, { on: true, reason: 'abuse' });
    expect(noStep.status).toBe(403);
    expect(noStep.json.code).toBe('STEPUP');
    await stepUp(boss, bossSecret);
    expect((await boss.post(`/admin/users/${t!.id}/suspend`, { on: true, reason: '' })).status).toBe(400);
    expect((await boss.post(`/admin/users/${t!.id}/suspend`, { on: true, reason: 'abuse reports' })).status).toBe(200);
  });

  it('suspending signs the person out at once and blocks login until restored', async () => {
    const { c, u } = await signUp(w, 'victim2');
    const [t] = await w.db.q('select id from users where u = $1', [u]);
    await stepUp(boss, bossSecret);
    expect((await boss.post(`/admin/users/${t!.id}/suspend`, { on: true, reason: 'test' })).status).toBe(200);
    expect((await c.get('/auth/me')).status).toBe(401);
    expect((await w.client().post('/auth/login', { u, pw: PASSWORD })).status).toBe(403);
    expect((await boss.post(`/admin/users/${t!.id}/suspend`, { on: false, reason: 'resolved' })).status).toBe(200);
    expect((await w.client().post('/auth/login', { u, pw: PASSWORD })).status).toBe(200);
  });

  it('no admin route can set or read a password', async () => {
    const { u } = await signUp(w, 'victim3');
    const [t] = await w.db.q('select id from users where u = $1', [u]);
    await stepUp(boss, bossSecret);
    for (const p of [`/admin/users/${t!.id}/password`, `/admin/users/${t!.id}/reset-password`]) expect((await boss.post(p, { pw: 'new password here' })).status).toBe(404);
    const list = JSON.stringify((await boss.get('/admin/users')).json);
    expect(list).not.toMatch(/argon2|pw"|mfa_secret/);
  });

  it('staff cannot be suspended, roles need two-factor on the target, and the last owner stays', async () => {
    const [b] = await w.db.q("select id from users where u = 'boss'");
    await stepUp(boss, bossSecret);
    expect((await boss.post(`/admin/users/${b!.id}/suspend`, { on: true, reason: 'x test' })).status).toBe(400);
    const { u: plain } = await signUp(w);
    expect((await boss.post('/admin/roles', { u: plain, role: 'support', reason: 'new hire' })).status).toBe(400);
    const peer = await signUp(w, 'peer');
    await enableMfa(peer.c);
    expect((await boss.post('/admin/roles', { u: 'peer', role: 'billing', reason: 'new hire' })).status).toBe(200);
    expect((await boss.del(`/admin/roles/${b!.id}/owner`, { reason: 'cleanup' })).status).toBe(400);
  });
});

describe('audit log', () => {
  it('records admin actions with the actor and reason, and the chain is intact', async () => {
    const rows = (await boss.get('/admin/audit')).json as Array<{ actor: string; action: string; reason: string | null }>;
    expect(rows.some((r) => r.action === 'admin.user_suspended' && r.actor === 'boss' && r.reason)).toBe(true);
    expect((await boss.get('/admin/audit/verify')).json).toMatchObject({ ok: true, brokenAt: null });
  });

  it('refuses edits and deletes', async () => {
    await expect(w.db.q("update audit_log set actor = 'someone else' where id = 1")).rejects.toThrow(/append-only/);
    await expect(w.db.q('delete from audit_log')).rejects.toThrow(/append-only/);
    await expect(w.db.q('truncate audit_log')).rejects.toThrow(/append-only/);
  });

  it('detects tampering even by someone who removes the trigger', async () => {
    expect(await firstBrokenAuditRow()).toBeNull();
    await w.db.q('alter table audit_log disable trigger audit_log_no_change');
    await w.db.q("update audit_log set reason = 'rewritten' where id = (select min(id) + 3 from audit_log)");
    expect(await firstBrokenAuditRow()).not.toBeNull();
    const res = (await boss.get('/admin/audit/verify')).json;
    expect(res.ok).toBe(false);
    await w.db.q('alter table audit_log enable trigger audit_log_no_change');
  });
});
