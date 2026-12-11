// Append-only audit log with a hash chain. A row's hash covers the previous row's hash, so editing or removing
// history breaks the chain and verifyAuditChain() finds where. UPDATE and DELETE are also blocked by a trigger.
import type { Request } from 'express';
import { Q, batch, type Stmt } from './db.js';
import { sendAlert } from './alerts.js';
import { ipHash, userAgent } from './security/request.js';

export interface AuditInput {
  actorUid?: number | null;
  actor?: string;
  action: string;
  targetType?: string;
  targetId?: string | number;
  reason?: string | null;
  before?: unknown;
  after?: unknown;
  req?: Request;
  /** Also send this event to the admin alert channel. */
  alert?: boolean;
}

const LOCK = 'select pg_advisory_xact_lock(727001)';
const INSERT = `
with v as (select $1::bigint as ts, $2::int as actor_uid, $3::text as actor, $4::text as action, $5::text as ttype, $6::text as tid,
  $7::text as reason, $8::jsonb as before, $9::jsonb as after, $10::text as ip_hash, $11::text as ua),
prev as (select coalesce((select hash from audit_log order by id desc limit 1), 'genesis') as h)
insert into audit_log(ts, actor_uid, actor, action, target_type, target_id, reason, before, after, ip_hash, ua, prev_hash, hash)
select v.ts, v.actor_uid, v.actor, v.action, v.ttype, v.tid, v.reason, v.before, v.after, v.ip_hash, v.ua, prev.h,
  encode(sha256(convert_to(prev.h || '|' || v.ts::text || '|' || coalesce(v.actor_uid::text, '') || '|' || coalesce(v.actor, '') || '|' || v.action || '|' ||
    coalesce(v.ttype, '') || '|' || coalesce(v.tid, '') || '|' || coalesce(v.reason, '') || '|' || coalesce(v.before::text, '') || '|' || coalesce(v.after::text, ''), 'UTF8')), 'hex')
from v, prev`;

const json = (v: unknown): string | null => (v === undefined ? null : JSON.stringify(v));

/** Statements to put at the END of a batch, so the audit row commits or fails together with the change it records. */
export const auditStmts = (a: AuditInput): Stmt[] => [
  { text: LOCK },
  {
    text: INSERT,
    params: [Date.now(), a.actorUid ?? null, a.actor ?? null, a.action, a.targetType ?? null, a.targetId == null ? null : String(a.targetId), a.reason ?? null, json(a.before), json(a.after), a.req ? ipHash(a.req) : null, a.req ? userAgent(a.req) : null],
  },
];

export async function audit(a: AuditInput): Promise<void> {
  await batch(auditStmts(a));
  if (a.alert) await sendAlert(`${a.action} by ${a.actor ?? a.actorUid ?? 'system'}${a.targetId != null ? ' on ' + a.targetType + ' ' + a.targetId : ''}${a.reason ? ': ' + a.reason : ''}`);
}

/** Returns the id of the first row whose hash or link to the previous row does not add up, or null when the whole chain is intact. */
export async function firstBrokenAuditRow(): Promise<number | null> {
  const [r] = await Q(`select id from (
    select id, hash, prev_hash, lag(hash) over (order by id) as lh,
      encode(sha256(convert_to(prev_hash || '|' || ts::text || '|' || coalesce(actor_uid::text, '') || '|' || coalesce(actor, '') || '|' || action || '|' ||
        coalesce(target_type, '') || '|' || coalesce(target_id, '') || '|' || coalesce(reason, '') || '|' || coalesce(before::text, '') || '|' || coalesce(after::text, ''), 'UTF8')), 'hex') as calc
    from audit_log) t where hash <> calc or prev_hash <> coalesce(lh, 'genesis') order by id limit 1`);
  return r ? Number(r.id) : null;
}
