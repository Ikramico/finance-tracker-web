-- 006: re-importing the Excel replaces what came from the Excel and keeps what was logged only in the app.
-- src = 'xlsx' marks a ledger entry that came from an Excel import. Entries added or edited in the app have src null.
-- A re-import matches Excel rows to existing rows (same date, category and amount), adds the new ones, removes xlsx rows
-- that are no longer in the file, and never deletes an entry that has no src = 'xlsx'.
-- Safe to run more than once. The API also runs this on start.
alter table led add column if not exists src text;
