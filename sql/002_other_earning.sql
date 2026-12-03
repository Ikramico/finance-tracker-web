-- 002_other_earning.sql
-- Other earning: income that does not come from the apps (agency, freelance, a job, anything else).
--
-- Entries themselves stay in the existing ledger table `led` with cat = 'Other income'
-- and the source name in `party`, so no column changes are needed there.
-- This migration adds the list of sources with the amount you expect from each one every month.
-- The dashboard uses it as the "predicted" other earning.
--
-- Run it in the Neon SQL editor, or just deploy: api/index.js runs the same statements on the first request.

create table if not exists osrc(
  id      serial primary key,
  ws      int not null,                 -- workspace (ws.id)
  name    text not null,                -- source name, must match led.party to be counted against it
  monthly double precision default 0,   -- expected amount per month
  from_m  text,                         -- first month it applies, 'YYYY-MM' (empty = from the start)
  to_m    text,                         -- last month it applies, 'YYYY-MM' (empty = no end)
  unique (ws, name)
);

-- The dashboard now sums the ledger by category and month on every screen.
create index if not exists led_ws_cat_d on led(ws, cat, d);
