# Finance Tracker (v4, TypeScript)

Daily app revenue, a ledger, loans, investors per app, a monthly cash plan, predicted-versus-actual, and a shared agency book.
React + Vite frontend (`src/`), one Express API that runs as a single Vercel function (`api/index.ts`, `server/`), Neon Postgres.
Everything is TypeScript with `strict` on, and unused imports are compile errors.

v4 replaces the old token login and the env-var admin with real account security and automatic plan billing.
The reasoning is in [`docs/SYSTEM_DESIGN_SECURITY_BILLING.md`](docs/SYSTEM_DESIGN_SECURITY_BILLING.md).

## Run it on your computer

```bash
npm install
cp .env.example .env     # fill SECRET and MFA_KEY (the file says how); DATABASE_URL=pglite:./.data/dev needs no account
npm run dev              # app and API together on http://localhost:5173
npm test                 # 56 integration tests against a real Postgres engine
npm run typecheck        # server and client
```

`pglite:` keeps a small Postgres in the `.data` folder, so you can try everything without Neon.

## Deploy (GitHub + Vercel + Neon)

1. Push this folder to GitHub (`.env`, `node_modules` and `.data` are already ignored).
2. Create a Neon project and copy the **pooled** connection string.
3. Vercel: Add New, Project, import the repo (framework Vite; `vercel.json` already sets the build, the API route, security headers and the daily job).
4. Environment variables (Production, Preview and Development):
   `DATABASE_URL`, `SECRET`, `MFA_KEY` (see `.env.example`), and `CRON_SECRET` (any long random string; Vercel sends it to the daily job).
5. Deploy, then open `https://YOUR-APP.vercel.app/api/health`. It should answer `{"ok":1}`.
   If anything shows "Server is not configured", the Vercel log names the missing variable.
   **Check this first**: the API is TypeScript running as a Vercel function, which I could not deploy from here.
6. Tables are created or upgraded on the first request (versioned migrations in `server/migrations.ts`).

### Your first admin

1. Create your account in the app and turn on two-factor sign-in (Settings, Security). Save the recovery codes.
2. On your own computer, with the production `DATABASE_URL`:
   `DATABASE_URL="postgresql://..." npm run make-admin -- yourusername`
3. Sign in again. An **Admin** tab appears. There is no admin setting in Vercel any more: the role lives in the database,
   and only someone with database access can create the first one. Later staff are given roles inside the app (Admin, Staff).

Roles: `support` (suspend, sign devices out), `billing` (payments, plans, prices, manual grants), `owner` (everything, grants roles).
Every admin change asks for a reason and a fresh authenticator code, and is written to the append-only, hash-chained audit log.

## Plans and billing

Plans start switched **off with no price**. Set prices in Admin, Plans (the screen asks for a reason and your authenticator code).

**Send money plus signed SMS (default, no merchant account needed).**
The person sends the price to your bKash number and enters the TrxID. Your phone forwards the bKash confirmation SMS to
`POST /api/billing/sms-webhook` with JSON `{"from":"bKash","text":"<the sms>"}`. When the TrxID and amount match, Pro starts by itself.
Set `BKASH_RECEIVE_NUMBER` and `SMS_WEBHOOK_SECRET`, then in an SMS-forwarder app on that phone add the header
`x-webhook-secret: <your secret>` (or sign the request: `x-timestamp` and `x-signature` = HMAC-SHA256 of `timestamp.body`).
Anything that does not match (wrong amount, a second payment within a day, a missing SMS) waits in Admin, Payments for you.
Read "limits" below: this path trusts SMS text.

**bKash hosted checkout (`PAYMENT_PROVIDER=bkash`).** The server creates the payment, sends the person to bKash, and confirms with
bKash directly before activating anything. Needs a bKash merchant account (see `.env.example`). It is written to bKash's documented
flow but **has not been run against bKash's sandbox**: do their sandbox checks before turning it on.

A daily job (`/api/cron/reconcile`) settles payments whose redirect or SMS was missed, expires abandoned checkouts, and alerts you
(Telegram or a webhook) about anything waiting more than an hour.

## Upgrading from the JavaScript version

- Your Neon data upgrades in place; nothing is dropped.
- **Everyone must sign in again** (old tokens are not accepted). Old passwords keep working and are upgraded to Argon2id on login.
- Accounts that used a security question keep it until they make recovery codes (Settings, Security).
- `ADMIN_USERS` and `ADMIN_KEY` no longer do anything. Use `make-admin` above.
- Accounts that were Pro keep it (copied into subscriptions). Old pending upgrade requests from the first admin panel are not carried over.
- Sharing a group, inviting people, or creating an Agency book now needs two-factor on. Agency invites and adding members are owner-only.
- Invite codes are now 12 characters and expire after 14 days.
- The hard-coded "Other investor" name from the Excel import can be renamed under Investments, Groups and apps; past entries follow the new name.

## What is and is not done

Built and tested: server-side sessions in an HttpOnly cookie; Argon2id with leaked-password check; TOTP with encrypted secrets and replay
protection; recovery codes; failure-only rate limits with back-off; CSRF header and origin checks; role-based admin with step-up;
audit log; billing tables, checkout, TrxID matching, activation that cannot run twice; reconciliation job; tenant-isolation tests;
security headers in `vercel.json`.

**Limits you should know about**
- SMS matching trusts message text. A fake SMS from a spoofed sender could activate one Pro period. Mitigations built in: sender allow-list,
  one automatic activation per person per day, and Admin, Payments, Paid shows what was automatic so you can check your bKash statement
  and Revoke any that has no money behind it.
- A rate limit per account means someone can briefly slow a victim's sign-in by typing wrong passwords. Back-off is capped at 15 minutes.
- Not built: passkeys, Postgres Row-Level Security, two-person account recovery.
- The Content-Security-Policy and the screens were type-checked and served in a dev server, but not driven in a real browser here.
  If the console shows CSP violations after deploy, loosen `vercel.json`.
- `xlsx@0.18.5` (the last version on npm) has published security advisories. It only reads files you choose, in your own browser;
  SheetJS recommends installing their newer build from their own site when you can.

## Layout

```
api/index.ts          Vercel function entry
server/               app, db (Neon / PGlite), migrations, audit, alerts, invites
  security/           passwords, sessions, mfa, rate limit, guards (csrf, roles, step-up)
  billing/            providers (manual, bkash), SMS parsing, service (checkout, activation)
  routes/             auth, workspaces, groups, agency, billing, admin, cron
scripts/make-admin.ts first owner, run from your computer
src/                  React app: lib/ (state, calculations, API client), views/, components/
tests/                integration tests (auth, tenancy, admin, billing)
docs/                 design documents
```

Mobile app: `capacitor.config.json` points a Capacitor shell at your deployed site, so sign-in cookies work the same way.
