import crypto from 'node:crypto';
import { Q } from './db.js';
import { bad } from './http.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const INVITE_TTL = 14 * 864e5;
/** 12 characters from a 32-symbol alphabet (60 bits), single use, valid for 14 days. */
export const newCode = (): string => Array.from({ length: 12 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');

export interface Joined {
  kind: 'group' | 'agency';
  id: number;
  name: string;
}
/** Joins the person to whatever the invite code is for. */
export async function redeem(uid: number, code: unknown): Promise<Joined> {
  const c = String(code ?? '').trim().toUpperCase().replace(/[\s-]+/g, '');
  const [inv] = await Q('select * from invite where code = $1 and used_by is null and (expires is null or expires > $2)', [c, Date.now()]);
  if (!inv) throw bad('That invite code is not valid, has expired, or was already used');
  if (inv.kind === 'group') {
    const [g] = await Q("select id, name from ws where id = $1 and kind = 'group'", [inv.target]);
    if (!g) throw bad('That group no longer exists', 404);
    await Q('insert into ws_m(ws, uid, who, role) values($1, $2, $3, $4) on conflict(ws, uid) do nothing', [g.id, uid, inv.who || 'Partner', inv.role || 'editor']);
    await Q('update invite set used_by = $1 where code = $2', [uid, c]);
    return { kind: 'group', id: g.id, name: g.name };
  }
  const [a] = await Q('select id, name from agency where id = $1', [inv.target]);
  if (!a) throw bad('That book no longer exists', 404);
  await Q('insert into agency_m(agency, uid) values($1, $2) on conflict do nothing', [a.id, uid]);
  await Q('update invite set used_by = $1 where code = $2', [uid, c]);
  return { kind: 'agency', id: a.id, name: a.name };
}
