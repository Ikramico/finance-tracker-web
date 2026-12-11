import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { Q } from '../db.js';
import { fail, isId, wrap } from '../http.js';

// Loads req.w and the caller's role in it: 'owner', 'editor' or 'viewer'.
// A personal workspace belongs to one account. A group (kind = 'group') is open to the members listed in ws_m.
const RANK: Record<string, number> = { viewer: 1, editor: 2, owner: 3 };
const access = (need: 'viewer' | 'editor' | 'owner'): RequestHandler =>
  wrap(async (req: Request, res: Response, next: NextFunction) => {
    const uid = req.user!.id;
    if (!isId(req.params.id)) return void res.sendStatus(404);
    const [w] = await Q('select w.*, m.role as mrole, m.who as mwho from ws w left join ws_m m on m.ws = w.id and m.uid = $2 where w.id = $1', [req.params.id, uid]);
    if (!w) return void res.sendStatus(404);
    const role: string | null = w.kind === 'group' ? w.mrole : w.uid === uid ? 'owner' : null;
    if (!role || !RANK[role]) return void res.sendStatus(404);
    if (RANK[role]! < RANK[need]!) return fail(res, 403, need === 'owner' ? 'Only the owner of this group can do that' : 'You can only view this group');
    req.w = w;
    req.role = role;
    if (w.kind === 'group' && need !== 'viewer') req.uname = req.user!.u;
    next();
  });
export const own = access('owner'), edit = access('editor'), view = access('viewer');
/** Routes that only make sense for a personal workspace. */
export const personal: RequestHandler = (req, res, next) => (req.w?.kind === 'group' ? fail(res, 400, 'Not available for a shared group') : next());
