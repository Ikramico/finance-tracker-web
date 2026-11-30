# Finance Tracker

Daily app revenue, ledger, loans, investments, monthly plan and predicted-vs-actual, built from Finance_Tracker.xlsx.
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

## First use

Create an account, open Settings, choose your `Finance_Tracker.xlsx` under "Data", check the preview, and Import.
It reads the Daily, Ledger, Baseline and Setup sheets (apps, shares, costs, loans, plan start).

## Local run

    bun install
    cp .env.example .env     # fill in DATABASE_URL and SECRET
    bunx vercel dev

## Android APK (optional)

Edit `capacitor.config.json` and set `server.url` to your Vercel address, then add Capacitor (`bun add -d @capacitor/cli @capacitor/core @capacitor/android`, `bunx cap add android`, `bunx cap open android`).
