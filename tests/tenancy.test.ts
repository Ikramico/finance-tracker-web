// Can one account reach another account's money data? Every route that takes an id is tried with someone else's id.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { enableMfa, fakeClock, signUp, startWorld, type Client, type World } from './harness.js';

let w: World;
let a: Client, b: Client, wsA: number, ledA: number, wsB: number;
beforeAll(async () => {
  w = await startWorld();
  fakeClock();
  a = (await signUp(w, 'amy')).c;
  b = (await signUp(w, 'ben')).c;
  wsA = (await a.post('/ws', { name: 'Amy main', cfg: { secret: 'amy-only' } })).json.id;
  wsB = (await b.post('/ws', { name: 'Ben main', cfg: {} })).json.id;
  expect((await a.post(`/ws/${wsA}/led`, { d: '2026-01-05', cat: 'Expense: Rent', amt: 5000, note: 'private' })).status).toBe(200);
  ledA = (await a.get(`/ws/${wsA}/data`)).json.led[0].id;
});
afterAll(async () => {
  vi.useRealTimers();
  await w.close();
});

const mustNotReach = (r: { status: number }) => expect([403, 404]).toContain(r.status);

describe("another account's personal workspace", () => {
  it('cannot be read, listed, changed or deleted', async () => {
    mustNotReach(await b.get(`/ws/${wsA}/data`));
    mustNotReach(await b.put(`/ws/${wsA}`, { name: 'hacked', cfg: {} }));
    mustNotReach(await b.del(`/ws/${wsA}`));
    mustNotReach(await b.put(`/ws/${wsA}/daily`, { d: '2026-01-01', app: 'x', rev: 1 }));
    mustNotReach(await b.post(`/ws/${wsA}/led`, { d: '2026-01-05', cat: 'x', amt: 1 }));
    mustNotReach(await b.post(`/ws/${wsA}/osrc`, { name: 'x', monthly: 1 }));
    mustNotReach(await b.post(`/ws/${wsA}/ecat`, { name: 'x' }));
    mustNotReach(await b.post(`/ws/${wsA}/import`, { replace: true, led: [] }));
    mustNotReach(await b.post(`/ws/${wsA}/group-rename`, { from: 'a', to: 'b' }));
    mustNotReach(await b.post(`/ws/${wsA}/person-rename`, { from: 'a', to: 'b' }));
    expect((await b.get('/ws')).json.map((x: { id: number }) => x.id)).toEqual([wsB]);
  });

  it("cannot reach a ledger entry by using it with the caller's own workspace id", async () => {
    mustNotReach(await b.put(`/ws/${wsB}/led/${ledA}`, { d: '2026-01-05', cat: 'x', amt: 1 }));
    await b.del(`/ws/${wsB}/led/${ledA}`); // a no-op: it matches nothing in Ben's workspace
    const mine = await a.get(`/ws/${wsA}/data`);
    expect(mine.json.led).toHaveLength(1);
    expect(mine.json.led[0].amt).toBe(5000);
  });

  it('does not leak through error messages or the data of a different workspace', async () => {
    const r = await b.get(`/ws/${wsB}/data`);
    expect(JSON.stringify(r.json)).not.toMatch(/private|amy/);
  });

  it('rejects malformed ids without touching the database', async () => {
    mustNotReach(await a.get('/ws/abc/data'));
    mustNotReach(await a.get(`/ws/${wsA};drop table users/data`));
    mustNotReach(await a.del(`/ws/${wsA}/led/1%20or%201=1`));
  });
});

describe('agency books', () => {
  let book: number, owner: Client, member: Client, outsider: Client;
  beforeAll(async () => {
    owner = (await signUp(w, 'olive')).c;
    member = (await signUp(w, 'mark')).c;
    outsider = (await signUp(w, 'oscar')).c;
    await enableMfa(owner);
    await enableMfa(member);
    book = (await owner.post('/agency', { name: 'Studio', cfg: {} })).json.id;
    expect((await owner.post(`/agency/${book}/members`, { u: 'mark' })).status).toBe(200);
  });
  it('are closed to outsiders on every route', async () => {
    mustNotReach(await outsider.get(`/agency/${book}/data`));
    mustNotReach(await outsider.post(`/agency/${book}/tx`, { d: '2026-01-01', type: 'Expense', amt: 1 }));
    mustNotReach(await outsider.post(`/agency/${book}/import`, { replace: true }));
    mustNotReach(await outsider.del(`/agency/${book}`));
    mustNotReach(await outsider.post(`/agency/${book}/members`, { u: 'oscar' }));
    expect((await outsider.get('/agency')).json).toEqual([]);
  });
  it('can be used by members, but only the owner adds people or deletes the book', async () => {
    expect((await member.post(`/agency/${book}/tx`, { d: '2026-01-01', type: 'Expense', amt: 10, cat: 'Tools' })).status).toBe(200);
    expect((await member.post(`/agency/${book}/members`, { u: 'oscar' })).status).toBe(403);
    expect((await member.post(`/agency/${book}/invite`, {})).status).toBe(403);
    expect((await member.del(`/agency/${book}`)).status).toBe(403);
    expect((await owner.post(`/agency/${book}/invite`, {})).json.code).toMatch(/^[A-Z2-9]{12}$/);
  });
});

describe('shared groups', () => {
  let group: number, owner: Client, editor: Client, viewer: Client, stranger: Client;
  beforeAll(async () => {
    const o = await signUp(w, 'gina'), e = await signUp(w, 'eddie'), v = await signUp(w, 'vera');
    owner = o.c; editor = e.c; viewer = v.c; stranger = (await signUp(w, 'sam')).c;
    const ids = await w.db.q("select id, u from users where u in ('gina', 'eddie', 'vera')");
    const id = (u: string) => ids.find((r) => r.u === u)!.id;
    group = (await w.db.q("insert into ws(uid, name, cfg, kind) values($1, 'Partners', '{}', 'group') returning id", [id('gina')]))[0]!.id;
    for (const [u, role] of [['gina', 'owner'], ['eddie', 'editor'], ['vera', 'viewer']] as const) {
      await w.db.q('insert into ws_m(ws, uid, who, role) values($1, $2, $3, $4)', [group, id(u), u, role]);
    }
  });
  it('lets editors write and viewers only read', async () => {
    expect((await editor.post(`/ws/${group}/led`, { d: '2026-02-01', cat: 'Invest: Eddie', amt: 100 })).status).toBe(200);
    expect((await viewer.post(`/ws/${group}/led`, { d: '2026-02-01', cat: 'Invest: Vera', amt: 100 })).status).toBe(403);
    expect((await viewer.get(`/ws/${group}/data`)).json.led).toHaveLength(1);
  });
  it('keeps changes to the group itself with the owner', async () => {
    expect((await editor.put(`/groups/${group}`, { name: 'x', cfg: {} })).status).toBe(403);
    expect((await viewer.put(`/groups/${group}`, { name: 'x', cfg: {} })).status).toBe(403);
    expect((await owner.put(`/groups/${group}`, { name: 'Partners', cfg: {} })).status).toBe(200);
  });
  it('is invisible to non-members', async () => {
    mustNotReach(await stranger.get(`/ws/${group}/data`));
    mustNotReach(await stranger.post(`/ws/${group}/led`, { d: '2026-02-01', cat: 'x', amt: 1 }));
  });
});
