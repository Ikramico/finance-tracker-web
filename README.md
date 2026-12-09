# Finance Tracker

Daily app revenue, ledger, loans, investors per app, monthly plan, predicted-vs-actual and a shared agency book, built from Finance_Tracker.xlsx and the agency workbook.
React + Vite frontend (`src/`), one Express function (`api/index.js`), Neon Postgres.

## Deploy (GitHub + Vercel)

1. Push this folder to a GitHub repo. Do not commit `.env` or `node_modules` (already in `.gitignore`).
2. Create a Neon project and copy its connection string (the pooled one, starts with `postgresql://`).
3. In Vercel: Add New > Project > import the repo. Framework preset: **Vite** (build `vite build`, output `dist`; `vercel.json` already says so).
4. Before deploying, open Settings > Environment Variables and add, for Production, Preview and Development:
   - `DATABASE_URL` = your Neon connection string
   - `SECRET` = a long random string (32+ characters) that signs logins
   - `ALLOW_REGISTER` = `0` (optional: add after you have created your account, so nobody else can sign up)
5. Deploy. Tables are created on the first request.
6. Open `https://YOUR-APP.vercel.app/api/health`. You should see `{"ok":true}`. If you see a "Server not configured" message, a variable is missing; add it and redeploy.

## Agency book (shared with Taqi)

1. Taqi creates his own account on the same site.
2. In the Agency tab (Settings), you add him by username. He then sees the agency book and nothing else of yours.
3. First time: Agency tab > choose your agency Excel > preview > create the book and import.
4. On any ledger entry, tick "Also record in the Agency book" (it ticks itself if the text says "agency"). Set who you are under Agency > Settings.

## First use

Create an account, open Settings, choose your `Finance_Tracker.xlsx` under "Data", check the preview, and Import.
It reads the Daily, Ledger, Baseline and Setup sheets (apps, shares, costs, loans, plan start).

## Tabs

- **Dashboard**: this month (cash in hand, investment return, earning from BDApps and other sources, expense, loan instalments, each predicted vs actual), last / this / next month, BDApps, other earning, cash and loans.
- **Earning**: money from outside the apps, with expected monthly amounts per source.
- **Expense**: money out, one category per entry, with a monthly budget per category.
- **Loans**: the loan register, payments and new borrowing.
- **BDApps**: Overview, Daily, Money, Forecast, Promotion, Apps (groups), Investments, Predicted vs actual.
- **Plan, Agency, Settings**.
- The **+** button adds an expense, an earning or a loan entry from any screen.

Investment return (your own money coming back) is money in but not earning. Earning is your profit from the apps plus other sources.
Promotion is paid in advance (Settings, default 1 month before it runs). Investor money in the ledger pays for promo first; only the promo above it is charged to your cash.

## Database (SQL)

The server creates and fills its tables on the first request, so deploying is enough. The same steps are in `sql/`, run in order in the Neon SQL editor if you prefer:

1. `001_baseline.sql`: the original schema.
2. `002_other_earning.sql`: other-earning sources (`osrc`) and an index.
3. `003_expense_categories.sql`: expense categories (`ecat`), moves old expense names to the new ones, clears the group tag on expenses.
4. `004_sort_expense_categories.sql`: optional, sorts your existing expenses into the finer categories (from your Excel segments, then by words in the note) and splits the old Living budget.

## Local run

    npm install
    cp .env.example .env     # fill in DATABASE_URL and SECRET
    npm run dev              # React app and API together at http://localhost:5173

`npm run build` writes the site to `dist/`.

## Code map (src/)

- `lib/core.js` helpers and workspace defaults; `lib/state.js` shared state and the `useStore` hook; `lib/actions.js` API client, load/save.
- `lib/calc.js` forecast, earning split, loans, plan (unchanged logic); `lib/agency.js`, `lib/excel.js`, `lib/sheet.js` Excel and agency logic; `lib/ledger.js` ledger helpers.
- `views/` one component per tab; `components/` charts, forms, shared pieces.
- Database and API are unchanged: the `sql/` files and `api/index.js` are the same as before.

## How the cash maths works

- **Money in:** other income, loans you took, returns and profit paid to you.
- **Money out:** spending, loan payments, and your own money you invested.
- **Cash in hand = opening cash + money in − money out**, counted from the plan start month. The Money in and Money out tabs show this line with the numbers.
- Investments made by other people, and investments paid for with a loan, never change your cash. A loan-funded investment is paid back through the loan instalments (money out).
- Past months show only what was recorded. This month and later use what you recorded, otherwise the forecast and your budgets. Promo you type on Daily is charged to your cash from this month on, except the part investors paid for (Settings › Promo money already paid by investors).
- Loans: what is still owed is spread evenly from this month to the last month.
- Everyone who has an investment or return in a group (even if missing from its people list) gets a share of the return pool, split by "still to recover". Profit is split by the profit % set under Groups & apps › People and percentages.

## Importing the Excel again

An Excel import is a sync, not a wipe. Money entries are matched one for one by date, category and amount.
- Entries already in the app that match are kept.
- New rows in the file are added.
- Entries that came from an earlier import and are no longer in the file are removed.
- **Entries that exist only in the app are never deleted**, and an entry you edit in the app is yours from then on.
- You see these counts before anything is saved. Migration: `sql/006_import_sync.sql` (`led.src`).

## Sharing

- **Shared groups.** On Investments › Groups & apps, a group (its apps, daily revenue, forecast settings, investors, partners and money entries) has a **Share this group** button. Sharing moves the group's data into a shared group you own; your cash, expenses, loans and other income stay private.
- Invite by **username** (they already have an account) or by a one-time **invite code** (entered at sign-up or Settings › Join). Each person gets a *name in the group* (so their money is counted as theirs) and a role: **Can add and change** or **Can only view**. Only the owner changes percentages, apps, members and forecast settings.
- Everyone sees the same forecast, investments, returns and payments, and who added each entry. A partner's own cash plan counts only their own rows.
- **Agency books** work the same way: add a founder by username, or make an invite code.
- Migration `sql/005_sharing_and_plans.sql` adds this (the API also applies it by itself on start).

## Plans (billing comes later)

| | Free | Pro |
|---|---|---|
| Predicts ahead | 4 months | 12 months |
| Expense suggestions | no | yes |
| Sharing | yes | yes |

Limits live in `src/lib/plan.js`. Until billing exists, set a plan by hand in the database:

    update users set plan = 'pro' where u = 'someone';
    update users set plan = 'pro', plan_until = (extract(epoch from now() + interval '30 days') * 1000)::bigint where u = 'someone';

or call `POST /api/admin/plan` with header `x-admin-key: <ADMIN_KEY>` and body `{"u": "someone", "plan": "pro", "days": 30}`. Optional env vars: `ADMIN_KEY`, `ALLOW_REGISTER=0` (close sign-up).

## Android APK (optional)

Edit `capacitor.config.json` and set `server.url` to your Vercel address, then add Capacitor (`npm i -D @capacitor/cli @capacitor/core @capacitor/android`, `npx cap add android`, `npx cap open android`).

See `docs/DESIGN.md` for how it is built and `docs/RESEARCH.md` for the usability test script.
