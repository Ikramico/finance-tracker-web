-- 004_sort_expense_categories.sql
-- Sorts your EXISTING expenses into the finer categories. Run after 003, once.
--
-- Step 1 uses the Segment you gave each expense in Finance_Tracker.xlsx (38 entries, matched by date, amount and note).
--        An entry that had two segments (for example Groceries + Transport) goes to its first segment.
-- Step 2 sorts the other old "Living" entries by words in the note (fish, rice, snack, rickshaw, bill ...).
--        What it cannot tell stays in "Living, not itemised"; change those in the app with Edit.
-- Step 3 splits your old Living budget over the living categories by how you really spent.
--
-- It is safe to run on a database that does not match: an update that finds no rows changes nothing.

-- Step 1: from your Excel
update led set cat = 'Expense: Rent & utilities' where cat like 'Expense:%' and d = '2026-10-01' and abs(amt - 5700.0) < 0.01 and coalesce(note, '') = 'Rent (Oct actual)';
update led set cat = 'Expense: Rent & utilities' where cat like 'Expense:%' and d = '2026-10-01' and abs(amt - 2000.0) < 0.01 and coalesce(note, '') = 'Utilities (Oct actual)';
update led set cat = 'Expense: Business (agency, API, dues)' where cat like 'Expense:%' and d = '2026-10-01' and abs(amt - 10500.0) < 0.01 and coalesce(note, '') = 'Running costs (Oct actual)';
update led set cat = 'Expense: Medical' where cat like 'Expense:%' and d = '2026-10-01' and abs(amt - 10000.0) < 0.01 and coalesce(note, '') = 'Medical / urgency (Oct actual)';
update led set cat = 'Expense: Travel / tour' where cat like 'Expense:%' and d = '2026-10-01' and abs(amt - 12500.0) < 0.01 and coalesce(note, '') = 'Tour (Oct actual)';
update led set cat = 'Expense: Business (agency, API, dues)' where cat like 'Expense:%' and d = '2026-10-31' and abs(amt - 1400.0) < 0.01 and coalesce(note, '') = 'AI API';
update led set cat = 'Expense: Living, not itemised' where cat like 'Expense:%' and d = '2026-10-31' and abs(amt - 3600.0) < 0.01 and coalesce(note, '') = 'Oct living: balance of your typed 11,300 total (Ledger already had 7,700)';
update led set cat = 'Expense: Savings (DPS)' where cat like 'Expense:%' and d = '2026-10-31' and abs(amt - 5000.0) < 0.01 and coalesce(note, '') = 'Oct DPS (moved from your typed Predicted vs Actual figure)';
update led set cat = 'Expense: Other' where cat like 'Expense:%' and d = '2026-10-31' and abs(amt - 700.0) < 0.01 and coalesce(note, '') = 'Oct other expenses (moved from your typed Predicted vs Actual figure)';
update led set cat = 'Expense: Rent & utilities' where cat like 'Expense:%' and d = '2026-11-03' and abs(amt - 1000.0) < 0.01 and coalesce(note, '') = 'electiricty bill';
update led set cat = 'Expense: Medical' where cat like 'Expense:%' and d = '2026-11-04' and abs(amt - 2500.0) < 0.01 and coalesce(note, '') = '';
update led set cat = 'Expense: Shopping' where cat like 'Expense:%' and d = '2026-11-04' and abs(amt - 8200.0) < 0.01 and coalesce(note, '') = 'Shama''s product';
update led set cat = 'Expense: Restaurant & snacks' where cat like 'Expense:%' and d = '2026-11-04' and abs(amt - 750.0) < 0.01 and coalesce(note, '') = 'restaurant';
update led set cat = 'Expense: Groceries' where cat like 'Expense:%' and d = '2026-11-09' and abs(amt - 740.0) < 0.01 and coalesce(note, '') = 'Groceries, Transportation';
update led set cat = 'Expense: Business (agency, API, dues)' where cat like 'Expense:%' and d = '2026-11-10' and abs(amt - 400.0) < 0.01 and coalesce(note, '') = 'Short Registration';
update led set cat = 'Expense: Rent & utilities' where cat like 'Expense:%' and d = '2026-11-10' and abs(amt - 7950.0) < 0.01 and coalesce(note, '') = 'Gas, Home Rent';
update led set cat = 'Expense: Groceries' where cat like 'Expense:%' and d = '2026-11-11' and abs(amt - 300.0) < 0.01 and coalesce(note, '') = 'Groceries, Transportation';
update led set cat = 'Expense: Groceries' where cat like 'Expense:%' and d = '2026-11-13' and abs(amt - 1000.0) < 0.01 and coalesce(note, '') = 'Groceries, Transportation';
update led set cat = 'Expense: Business (agency, API, dues)' where cat like 'Expense:%' and d = '2026-11-13' and abs(amt - 1000.0) < 0.01 and coalesce(note, '') = 'Due payment of Rafid';
update led set cat = 'Expense: Groceries' where cat like 'Expense:%' and d = '2026-11-15' and abs(amt - 350.0) < 0.01 and coalesce(note, '') = 'Snacks, Fruits';
update led set cat = 'Expense: Groceries' where cat like 'Expense:%' and d = '2026-11-17' and abs(amt - 100.0) < 0.01 and coalesce(note, '') = 'Groceries, Evening Snacks';
update led set cat = 'Expense: Business (agency, API, dues)' where cat like 'Expense:%' and d = '2026-11-18' and abs(amt - 8100.0) < 0.01 and coalesce(note, '') = 'Imtiaz, Nion Salary';
update led set cat = 'Expense: Groceries' where cat like 'Expense:%' and d = '2026-11-18' and abs(amt - 1100.0) < 0.01 and coalesce(note, '') = 'Groceries & Stationary';
update led set cat = 'Expense: Groceries' where cat like 'Expense:%' and d = '2026-11-19' and abs(amt - 100.0) < 0.01 and coalesce(note, '') = 'Groceries';
update led set cat = 'Expense: Savings (DPS)' where cat like 'Expense:%' and d = '2026-11-19' and abs(amt - 5000.0) < 0.01 and coalesce(note, '') = 'DPS';
update led set cat = 'Expense: Restaurant & snacks' where cat like 'Expense:%' and d = '2026-11-19' and abs(amt - 1250.0) < 0.01 and coalesce(note, '') = '';
update led set cat = 'Expense: Groceries' where cat like 'Expense:%' and d = '2026-11-20' and abs(amt - 3500.0) < 0.01 and coalesce(note, '') = 'Monthly groceries (Swapno)';
update led set cat = 'Expense: Restaurant & snacks' where cat like 'Expense:%' and d = '2026-11-20' and abs(amt - 100.0) < 0.01 and coalesce(note, '') = 'Snacks';
update led set cat = 'Expense: Living, not itemised' where cat like 'Expense:%' and d = '2026-11-22' and abs(amt - 1025.0) < 0.01 and coalesce(note, '') = 'Shama''s skincare';
update led set cat = 'Expense: Groceries' where cat like 'Expense:%' and d = '2026-11-22' and abs(amt - 100.0) < 0.01 and coalesce(note, '') = 'Groceries';
update led set cat = 'Expense: Restaurant & snacks' where cat like 'Expense:%' and d = '2026-11-22' and abs(amt - 100.0) < 0.01 and coalesce(note, '') = 'Snacks';
update led set cat = 'Expense: Groceries' where cat like 'Expense:%' and d = '2026-11-24' and abs(amt - 1800.0) < 0.01 and coalesce(note, '') = 'Rice';
update led set cat = 'Expense: Living, not itemised' where cat like 'Expense:%' and d = '2026-11-24' and abs(amt - 200.0) < 0.01 and coalesce(note, '') = 'Laundry';
update led set cat = 'Expense: Restaurant & snacks' where cat like 'Expense:%' and d = '2026-11-24' and abs(amt - 60.0) < 0.01 and coalesce(note, '') = 'Snacks';
update led set cat = 'Expense: Restaurant & snacks' where cat like 'Expense:%' and d = '2026-11-24' and abs(amt - 50.0) < 0.01 and coalesce(note, '') = 'Snacks';
update led set cat = 'Expense: Groceries' where cat like 'Expense:%' and d = '2026-11-25' and abs(amt - 200.0) < 0.01 and coalesce(note, '') = 'Groceries & Transportation';
update led set cat = 'Expense: Restaurant & snacks' where cat like 'Expense:%' and d = '2026-11-25' and abs(amt - 100.0) < 0.01 and coalesce(note, '') = 'Lunch';
update led set cat = 'Expense: Other' where cat like 'Expense:%' and d = '2026-11-26' and abs(amt - 475.0) < 0.01 and coalesce(note, '') = 'Proappsbd domain purchase';

-- Step 2: by words in the note (only entries still in "Living, not itemised")
update led set cat = 'Expense: Rent & utilities' where cat = 'Expense: Living, not itemised' and coalesce(note, '') ~* 'rent|electric|elect|bill|\mgas\M|water|internet|wifi|utilit';
update led set cat = 'Expense: Medical' where cat = 'Expense: Living, not itemised' and coalesce(note, '') ~* 'medic|doctor|pharmac|hospital';
update led set cat = 'Expense: Groceries' where cat = 'Expense: Living, not itemised' and coalesce(note, '') ~* 'grocer|fish|rice|vegetable|veggie|egg|meat|chicken|beef|fruit|milk|bazar|market|swapno|potato|onion';
update led set cat = 'Expense: Restaurant & snacks' where cat = 'Expense: Living, not itemised' and coalesce(note, '') ~* 'snack|\mtea\M|coffee|restaurant|lunch|dinner|breakfast|biryani|juice|fuchka|cake|burger|pizza|food';
update led set cat = 'Expense: Transport' where cat = 'Expense: Living, not itemised' and coalesce(note, '') ~* 'transport|rickshaw|\mbus\M|\mcng\M|uber|pathao|fuel|petrol|taxi|train|fare';
update led set cat = 'Expense: Shopping' where cat = 'Expense: Living, not itemised' and coalesce(note, '') ~* 'shopping|cloth|dress|shoe|skincare|cosmetic|product';

-- Step 3: share the Living budget between the living categories in proportion to what you spent in each
with l as (
  select ws, sum(monthly) as tot from ecat
  where name in ('Rent & utilities', 'Groceries', 'Restaurant & snacks', 'Transport', 'Living, not itemised') group by ws),
s as (
  select ws, substr(cat, 10) as name, sum(amt) as spent from led
  where cat in ('Expense: Rent & utilities', 'Expense: Groceries', 'Expense: Restaurant & snacks', 'Expense: Transport', 'Expense: Living, not itemised')
  group by ws, cat),
t as (select ws, sum(spent) as total from s group by ws)
update ecat e set monthly = round(l.tot * s.spent / t.total)
from l, s, t
where e.ws = l.ws and s.ws = e.ws and s.name = e.name and t.ws = e.ws and t.total > 0 and l.tot > 0;

-- Check:  select cat, count(*), sum(amt) from led where cat like 'Expense:%' group by cat order by 3 desc;
