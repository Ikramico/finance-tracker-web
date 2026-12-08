-- 005: shared groups (a BDApps-style group of apps, partners and investors that several accounts see together),
-- invite codes, who added each entry, and plans (free / pro) for the SaaS.
-- Safe to run more than once. The API also runs these statements by itself on start, so running this file is optional.

-- A workspace is either a personal one (kind = 'personal') or a shared group (kind = 'group').
-- A group keeps its apps, daily revenue, forecast settings and money entries in the same tables as a personal workspace.
alter table ws add column if not exists kind text not null default 'personal';

-- Who can open a group. who = the name this person has in the group's investor / partner lists.
-- role: owner (everything), editor (add and change revenue and money entries), viewer (read only).
create table if not exists ws_m(
  ws   int  not null,
  uid  int  not null,
  who  text not null,
  role text not null default 'editor',
  primary key (ws, uid)
);
create index if not exists ws_m_uid on ws_m(uid);

-- Who added an entry in a shared group.
alter table led   add column if not exists added_by text;
alter table daily add column if not exists added_by text;

-- One-time invite codes for people who do not have an account yet (kind = 'group' or 'agency').
create table if not exists invite(
  code    text primary key,
  kind    text   not null,
  target  int    not null,
  who     text,
  role    text   default 'editor',
  by_uid  int,
  created bigint,
  used_by int
);

-- Plans. 'free' predicts 4 months; 'pro' predicts up to 12 months and gives expense suggestions.
-- Billing comes later: until then set a plan by hand, for example
--   update users set plan = 'pro' where u = 'someone';
--   update users set plan = 'pro', plan_until = (extract(epoch from now() + interval '30 days') * 1000)::bigint where u = 'someone';
alter table users add column if not exists plan text not null default 'free';
alter table users add column if not exists plan_until bigint;
alter table users add column if not exists created bigint;
