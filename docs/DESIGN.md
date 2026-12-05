# Design notes

## What it must do
- Track daily app revenue, split earning between the people behind each app, show investor positions, loans and a monthly plan.
- Keep a shared agency book for two founders, and mirror personal entries that mention the agency.
- Import the two Excel workbooks and match their numbers.
- Cost almost nothing to run and need no server to look after.

## Shape of the system
Browser (plain JavaScript, no build step) -> one Express function on Vercel (`api/index.js`) -> Neon Postgres.
The browser does all calculation (forecast, earning split, loans, plan, agency totals). The server stores rows and enforces who may see them.
Why: one user group, small data (a few thousand rows), and calculations that change often. Keeping them in the browser means a formula change is a file change, not a migration.

## Data model
- `ws` one row per account: the workspace config (apps, groups, costs, loans) as JSON.
- Group = the people and percentages behind one or more apps. Each app belongs to one group. Ledger rows carry `grp`, so two apps with different investors never mix.
- `daily` (revenue and promo per app per day), `base` (saved baseline forecast), `led` (ledger).
- `osrc` expected monthly amount per other-earning source (`sql/002_other_earning.sql`). Other earning entries are ordinary `led` rows with cat "Other income" and the source in `party`.
- Agency: `agency` (book and settings), `agency_m` (who may open it), `agtx` (transactions), `agemp` (employees).
- Mirror rule: an `agtx` row with `src` set came from a personal ledger entry. It is created, updated and deleted by that entry and is read-only inside the agency book. Taqi never sees the personal ledger, only the mirrored agency row.

## Access
Every route needs a signed token. A workspace is readable only by its owner. An agency book is readable and editable by its members; only the owner removes people or deletes the book. `ALLOW_REGISTER=0` closes sign-up once the founders have accounts.

## Trade-offs
- Calculating in the browser means large histories (tens of thousands of rows) will slow screens. Fine now; move the forecast to SQL or the server if that changes.
- Serverless functions are slow on the first request after idle, and each request opens a fresh database connection through Neon's HTTP driver. Acceptable for this load.
- Config is JSON in one row. Simple and flexible, but two browser tabs saving at once can overwrite each other (last write wins).
- Imports are not one transaction. They send chunks of rows; with "replace" ticked, running the import again fixes a partial import.
- The forecast follows the Excel model: baseline curve plus promo boost, scaled by the last real days. It is a model, not a promise.

## What to revisit
1. Save conflicts between two people editing the same book at once (add a version number).
2. Per-person permissions inside a book (today every member can change everything).
3. An audit trail of who changed what in the agency book.
4. Offline entry for the daily revenue screen.

## Colour system (semantic tokens)
Every colour lives in `public/style.css` as a token, grouped by role, never as a hex in a screen.
- Surfaces: `--bg`, `--surface`, `--raised`, `--line`. Content: `--ink`, `--mute`, `--on-brand`.
- Roles: `--in` (money in, mint), `--out` (money out, coral), `--forecast` (predicted, amber), `--actual` (recorded, cyan), `--info` (blue), `--extra` (violet), plus lime, orange, teal, pink, indigo and sun for categories.
- `--brand` and `--out-grad` are the two gradients (buttons, bars, active states).
- Dark is the default; a light set is swapped in with `prefers-color-scheme: light`.
- Charts read the same tokens (`PAL` in `main.js`): 0 money in, 1 info, 2 predicted, 3 extra, 4 money out, 9 actual. Bars fade from their colour, areas fill to nothing, doughnuts show their total in the middle, and loans show a completion ring that glows at 100%.

## Promotion and cash
Promo is paid with investor money first (loan-funded and other investors, from the first month with promo spend). Only promo above that money is charged to your cash. The setting "Extra promo money not in the ledger" adds to the investor money and is normally 0.
