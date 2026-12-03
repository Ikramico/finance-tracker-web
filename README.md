# Finance Tracker

Daily app revenue, ledger, loans, investors per app, monthly plan, predicted-vs-actual and a shared agency book, built from Finance_Tracker.xlsx and the agency workbook.
Plain JavaScript frontend (`public/`), one Express function (`api/index.js`), Neon Postgres.

## Deploy (GitHub + Vercel)

1. Push this folder to a GitHub repo. Do not commit `.env` or `node_modules` (already in `.gitignore`).
2. Create a Neon project and copy its connection string (the pooled one, starts with `postgresql://`).
3. In Vercel: Add New > Project > import the repo. Framework preset: **Other**. Leave build and output settings empty.
4. Before deploying, open Settings > Environment Variables and add, for Production, Preview and Development:
   - `DATABASE_URL` = your Neon connection string
   - `SECRET` = a long random string (32+ characters) that signs logins
   - `ALLOW_REGISTER` = `0` (optional: add after you have created your account, so nobody else can sign up)
5. Deploy. Vercel detects `bun.lock` and installs with bun automatically. Tables are created on the first request.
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

- **Dashboard**: this month (predicted and actual earning and expense), the 12-month plan, BDApps, other earning, cash, spending and loans.
- **BDApps**: Overview, Daily, Forecast, Promotion, Apps, Investments, Predicted vs actual.
- **Other earning**: income that is not from the apps, with expected monthly amounts per source.
- **Ledger, Loans, Plan, Agency, Settings**.

## Database (SQL)

The server creates its tables on the first request, so deploying is enough. The same statements are in `sql/`:
`001_baseline.sql` (the schema before) and `002_other_earning.sql` (table `osrc` and an index on `led`).
To run them yourself, paste each file into the Neon SQL editor, in order.

## Local run

    bun install
    cp .env.example .env     # fill in DATABASE_URL and SECRET
    bun run dev              # then open http://localhost:3000

## Android APK (optional)

Edit `capacitor.config.json` and set `server.url` to your Vercel address, then add Capacitor (`bun add -d @capacitor/cli @capacitor/core @capacitor/android`, `bunx cap add android`, `bunx cap open android`).

See `docs/DESIGN.md` for how it is built and `docs/RESEARCH.md` for the usability test script.
