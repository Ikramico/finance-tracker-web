// Versioned migrations. Every statement is idempotent, so an existing database (created by the old API) upgrades in place.
import { Q, type Row } from './db.js';

// The default expense categories (budgets come from the old monthly costs) for workspaces that have none.
export const SEED_ECAT = `insert into ecat(ws, name, monthly, every_n, start_m, pos)
select w.id, c.name,
  case c.name
    when 'Living, not itemised' then coalesce((w.cfg::json->'cost'->>'living')::numeric, 13500)
    when 'Medical' then coalesce((w.cfg::json->'cost'->>'medical')::numeric, 5000)
    when 'Business (agency, API, dues)' then coalesce((w.cfg::json->'cost'->>'agency')::numeric, 10500)
    when 'Travel / tour' then coalesce((w.cfg::json->'cost'->>'tour')::numeric, 15000)
    when 'Savings (DPS)' then coalesce((w.cfg::json->'cost'->>'dps')::numeric, 5000)
    when 'Other' then coalesce((w.cfg::json->'cost'->>'other')::numeric, 0)
    else 0 end,
  case when c.name = 'Travel / tour' then greatest(1, coalesce((w.cfg::json->'cost'->>'tourEvery')::numeric, 3)::int) else 1 end,
  case when c.name = 'Travel / tour' then to_char((coalesce(nullif(w.cfg::json->>'planStart', ''), to_char(now(), 'YYYY-MM')) || '-01')::date + make_interval(months => greatest(0, coalesce((w.cfg::json->'cost'->>'tourStart')::numeric, 4)::int - 1)), 'YYYY-MM') end,
  c.pos
from ws w cross join (values ('Rent & utilities', 1), ('Groceries', 2), ('Restaurant & snacks', 3), ('Shopping', 4), ('Transport', 5), ('Medical', 6), ('Business (agency, API, dues)', 7), ('Travel / tour', 8), ('Savings (DPS)', 9), ('Family & gifts', 10), ('Living, not itemised', 11), ('Other', 12)) as c(name, pos)
where w.kind = 'personal' and not exists (select 1 from ecat e where e.ws = w.id)
returning ws`;

const RENAME_EXPENSES = [
  ['Expense: Living', 'Expense: Living, not itemised'],
  ['Expense: Agency', 'Expense: Business (agency, API, dues)'],
  ['Expense: Tour', 'Expense: Travel / tour'],
  ['Expense: DPS', 'Expense: Savings (DPS)'],
] as const;

interface Migration {
  id: string;
  sql?: string[];
  run?: () => Promise<void>;
}

const MIGRATIONS: Migration[] = [
  {
    id: '001_baseline',
    sql: [
      'create table if not exists users(id serial primary key, u text unique, pw text, q text, a text)',
      'create table if not exists ws(id serial primary key, uid int, name text, cfg text)',
      "alter table ws add column if not exists kind text not null default 'personal'",
      'create table if not exists daily(ws int, d text, app text, rev double precision, web double precision, push double precision, primary key(ws, d, app))',
      'alter table daily add column if not exists added_by text',
      'create table if not exists led(id serial primary key, ws int, d text, cat text, amt double precision, note text, party text, link text)',
      'alter table led add column if not exists grp text',
      'alter table led add column if not exists src text',
      'alter table led add column if not exists added_by text',
      'create index if not exists led_ws_cat_d on led(ws, cat, d)',
      'create table if not exists base(ws int, d text, app text, rev double precision, primary key(ws, d, app))',
      'create table if not exists agency(id serial primary key, owner int, name text, cfg text)',
      'create table if not exists agency_m(agency int, uid int, primary key(agency, uid))',
      'create table if not exists agtx(id serial primary key, agency int, d text, type text, cat text, descr text, founder text, amt double precision, emp text, note text, src int)',
      'create table if not exists agemp(id serial primary key, agency int, name text, desig text, started text, ended text, monthly double precision)',
      'create table if not exists osrc(id serial primary key, ws int not null, name text not null, monthly double precision default 0, from_m text, to_m text, unique (ws, name))',
      'create table if not exists ecat(id serial primary key, ws int not null, name text not null, monthly double precision default 0, every_n int default 1, start_m text, pos int default 0, unique (ws, name))',
      'create table if not exists ws_m(ws int not null, uid int not null, who text not null, role text not null default \'editor\', primary key (ws, uid))',
      'create index if not exists ws_m_uid on ws_m(uid)',
      "create table if not exists invite(code text primary key, kind text not null, target int not null, who text, role text default 'editor', by_uid int, created bigint, used_by int)",
      "alter table users add column if not exists plan text not null default 'free'",
      'alter table users add column if not exists plan_until bigint',
      'alter table users add column if not exists created bigint',
    ],
  },
  {
    // Workspaces that have no categories yet: move old expense names to the new ones, clear the people tag, add the categories.
    id: '002_expense_categories',
    run: async () => {
      const fresh = (await Q("select id from ws w where w.kind = 'personal' and not exists (select 1 from ecat e where e.ws = w.id)")).map((r: Row) => r.id);
      if (!fresh.length) return;
      for (const [a, b] of RENAME_EXPENSES) await Q('update led set cat = $1 where cat = $2 and ws = any($3::int[])', [b, a, fresh]);
      await Q("update led set grp = null where cat like 'Expense:%' and grp is not null and ws = any($1::int[])", [fresh]);
      await Q(SEED_ECAT);
    },
  },
  {
    id: '003_security',
    sql: [
      'alter table users add column if not exists disabled boolean not null default false',
      'alter table users add column if not exists mfa_secret text',
      'alter table users add column if not exists mfa_enabled boolean not null default false',
      'alter table users add column if not exists mfa_last_step bigint',
      'alter table users add column if not exists pw_changed bigint',
      'alter table invite add column if not exists expires bigint',
      // Server-side sessions: only a hash of the cookie value is stored.
      `create table if not exists sessions(
         id_hash text primary key, pid text not null unique, uid int not null, created bigint not null, last_seen bigint not null, expires bigint not null,
         ip_hash text, ua text, revoked_at bigint, stepup_until bigint)`,
      'create index if not exists sessions_uid on sessions(uid) where revoked_at is null',
      'create table if not exists recovery_codes(uid int not null, code_hash text not null, used_at bigint, primary key (uid, code_hash))',
      'create table if not exists admin_roles(uid int not null, role text not null, granted_by text, granted_at bigint, primary key (uid, role))',
      // Failed attempts only. Successful sign-ins are not counted.
      'create table if not exists auth_fail(k text not null, t bigint not null)',
      'create index if not exists auth_fail_k on auth_fail(k, t)',
      // Append-only, hash-chained audit log.
      `create table if not exists audit_log(
         id bigserial primary key, ts bigint not null, actor_uid int, actor text, action text not null, target_type text, target_id text,
         reason text, before jsonb, after jsonb, ip_hash text, ua text, prev_hash text not null, hash text not null)`,
      `create or replace function audit_log_immutable() returns trigger as $$
       begin raise exception 'audit_log is append-only'; end; $$ language plpgsql`,
      'drop trigger if exists audit_log_no_change on audit_log',
      'create trigger audit_log_no_change before update or delete on audit_log for each row execute function audit_log_immutable()',
      'drop trigger if exists audit_log_no_truncate on audit_log',
      'create trigger audit_log_no_truncate before truncate on audit_log for each statement execute function audit_log_immutable()',
    ],
  },
  {
    id: '004_billing',
    sql: [
      `create table if not exists plans(
         code text primary key, tier text not null, name text not null, price_bdt int not null default 0, period_days int not null, active boolean not null default false, pos int not null default 0)`,
      // Prices are set by an admin. Until a plan is active with a price, nobody can buy it.
      `insert into plans(code, tier, name, price_bdt, period_days, active, pos) values
         ('pro-30', 'pro', 'Pro, 30 days', 0, 30, false, 1),
         ('pro-90', 'pro', 'Pro, 90 days', 0, 90, false, 2),
         ('pro-365', 'pro', 'Pro, 365 days', 0, 365, false, 3)
       on conflict (code) do nothing`,
      // One row per account. current_period_end null = no end date.
      `create table if not exists subscriptions(
         uid int primary key, tier text not null, status text not null default 'active', current_period_end bigint, source text, updated bigint)`,
      `create table if not exists payments(
         id text primary key, uid int not null, plan text not null, amount int not null, currency text not null default 'BDT', provider text not null,
         provider_ref text, trx_id text, idempotency_key text, status text not null, note text, created bigint not null, submitted_at bigint,
         verified_at bigint, decided_by text, reason text)`,
      'create unique index if not exists payments_provider_ref on payments(provider, provider_ref) where provider_ref is not null',
      "create unique index if not exists payments_trx on payments(trx_id) where trx_id is not null and status in ('submitted', 'succeeded')",
      'create unique index if not exists payments_idem on payments(uid, idempotency_key) where idempotency_key is not null',
      'create index if not exists payments_status on payments(status, created)',
      // Everything a provider or phone told us, kept as received. event_id makes a replay harmless.
      `create table if not exists payment_events(
         id bigserial primary key, provider text not null, event_id text not null, kind text not null, payload jsonb, received bigint not null,
         trx_id text, amount numeric, matched_payment text, unique (provider, event_id))`,
      'create index if not exists payment_events_trx on payment_events(trx_id)',
      // Accounts that were already Pro keep it.
      `insert into subscriptions(uid, tier, status, current_period_end, source, updated)
         select id, plan, 'active', plan_until, 'legacy', 0 from users where plan <> 'free' on conflict (uid) do nothing`,
    ],
  },
];

let ready: Promise<void> | undefined;
export const migrate = (): Promise<void> =>
  (ready ??= (async () => {
    await Q('create table if not exists schema_migrations(id text primary key, applied bigint not null)');
    const done = new Set((await Q('select id from schema_migrations')).map((r) => r.id as string));
    for (const m of MIGRATIONS) {
      if (done.has(m.id)) continue;
      for (const s of m.sql ?? []) await Q(s);
      await m.run?.();
      await Q('insert into schema_migrations(id, applied) values($1, $2) on conflict do nothing', [m.id, Date.now()]);
    }
  })().catch((e: unknown) => {
    ready = undefined;
    throw e;
  }));
/** Tests start from an empty database each time. */
export const resetMigrationState = (): void => {
  ready = undefined;
};
