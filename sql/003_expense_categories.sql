-- 003_expense_categories.sql
-- Expense categories: the list from your Finance_Tracker.xlsx (its "Segments"), each with a monthly budget.
--
--  * Table ecat: one row per category per workspace: budget per month, repeat every N months, first month due.
--  * Existing expense entries move to the new names (Living -> Living, not itemised, Agency -> Business, Tour -> Travel / tour,
--    DPS -> Savings (DPS)). Medical and Other keep their names.
--  * Expenses no longer carry a "people behind it" group, so that tag is cleared.
--  * Your old monthly costs (Settings > Your monthly costs) become the budgets of the matching categories.
--
-- Run it ONCE in the Neon SQL editor, or just deploy: api/index.js does the same on the first request.
-- Then run 004_sort_expense_categories.sql to sort your existing expenses into the finer categories.

create table if not exists ecat(
  id       serial primary key,
  ws       int not null,                 -- workspace (ws.id)
  name     text not null,                -- category name; entries are led.cat = 'Expense: ' || name
  monthly  double precision default 0,   -- budget per month (used for months without entries)
  every_n  int default 1,                -- the budget is due every N months
  start_m  text,                         -- first month it is due, 'YYYY-MM' (empty = from the plan start)
  pos      int default 0,                -- order in lists
  unique (ws, name)
);

-- 1. Move existing expense entries to the new category names (before the table is filled, so only old data is touched).
update led set cat = 'Expense: Living, not itemised' where cat = 'Expense: Living' and ws in (select id from ws w where not exists (select 1 from ecat e where e.ws = w.id));
update led set cat = 'Expense: Business (agency, API, dues)' where cat = 'Expense: Agency' and ws in (select id from ws w where not exists (select 1 from ecat e where e.ws = w.id));
update led set cat = 'Expense: Travel / tour' where cat = 'Expense: Tour' and ws in (select id from ws w where not exists (select 1 from ecat e where e.ws = w.id));
update led set cat = 'Expense: Savings (DPS)' where cat = 'Expense: DPS' and ws in (select id from ws w where not exists (select 1 from ecat e where e.ws = w.id));
update led set grp = null where cat like 'Expense:%' and grp is not null and ws in (select id from ws w where not exists (select 1 from ecat e where e.ws = w.id));

-- 2. Add the categories, with budgets from the old monthly costs, to workspaces that have none yet.
insert into ecat(ws, name, monthly, every_n, start_m, pos)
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
where not exists (select 1 from ecat e where e.ws = w.id);

-- Check:  select ws, name, monthly, every_n, start_m from ecat order by ws, pos;
