# System design: account security, admin, and automatic plan billing

Status: built in v4.0 (see README, "What is and is not done"). Sections 4.1 to 4.5 and 4.7, the admin console, the audit log,
the SMS-matching billing path and the daily reconciliation job are implemented and covered by tests. Not built yet: passkeys,
Row-Level Security, the two-person manual recovery flow, and a live test of the bKash gateway adapter against bKash's sandbox.
Scope: sign-in and sessions, admin access, plan billing, audit and monitoring.
Not in scope: the forecast and ledger logic, the Flutter rebuild.

## 0. Why this exists

The first admin panel was a quick patch: admin = a username in an env var, plan approval = a person reading a payment reference. For an app that holds people's money records that is not good enough. This document lists what is actually weak in the code today, then designs the replacement.

## 1. Audit: what is weak today

Each item was checked in the code (`api/index.js`, `src/lib/actions.js`, `vercel.json`).

| # | Finding | Why it matters | Sev |
|---|---|---|---|
| 1 | Admin is a **username** in `ADMIN_USERS`. If that username is not registered yet and sign-up is open, anyone can register it and become admin | Full admin takeover by name squatting | High |
| 2 | Admin can **set any user's password** | A stolen or malicious admin account can take over every user's finances | High |
| 3 | Session token is a stateless HMAC string valid 30 days. Logout, password change and suspend do **not** revoke it. Suspend is only checked at login and `/me` | A stolen token works for a month | High |
| 4 | Token lives in `localStorage` | Any XSS bug reads it | High |
| 5 | No security headers at all (no CSP, HSTS, frame-ancestors, nosniff) | Clickjacking, weaker XSS defence, downgrade | High |
| 6 | Account recovery by **security question** and no second factor anywhere | Low-entropy answers; recovery ends logged in with no notification | High |
| 7 | Payment reference (`plan_req.ref`) is **not unique** | The same bKash TrxID can be reused for several upgrades | Med |
| 8 | Password hashing is scrypt with default cost (N=16384) through `scryptSync`, which blocks the event loop | Below current OWASP minimums; cheap to brute force offline | Med |
| 9 | Token MAC compared with `!==`, single secret, no rotation | Timing leak, no key rollover | Med |
| 10 | Rate limiting only on auth, counts successful attempts too, keyed on a raw `x-forwarded-for` string | Locks real users out, easy to dodge | Med |
| 11 | No audit trail of admin actions or sign-in events | Cannot answer "who did what" after an incident | Med |
| 12 | Tenant isolation is enforced only by app code (`access()` + `where ws = ...`) | One forgotten check leaks another user's data | Med |
| 13 | Plan approval is manual | Admin work on every upgrade, slow for the user, error-prone | Ops |

Items 1, 2 and 7 were introduced by the admin patch. Items 3-6 and 8-12 were already there.

## 2. Requirements

Functional
- Sign up, sign in, sign out, change password, recover access.
- Second factor, device/session list, "sign out everywhere".
- Plans (Free, Pro) bought online with bKash or a Bangladeshi gateway; Pro activates by itself.
- Admin console for exceptions only: stuck payments, disputes, suspending abusers, viewing the audit log.

Non-functional (assumed, correct me)
- Up to about 2,000 accounts and 50 requests/second at peak; a few thousand ledger rows per account.
- Cost: free tier to about 20 USD/month. One developer maintains it.
- Stack stays: React/Vite, one Express function on Vercel, Neon Postgres. Capacitor APK later (its webview loads the Vercel origin, so cookies keep working).
- Bangladesh users. No email or phone is collected today.
- Money handled by the app: only plan fees. It never holds user funds.

Threats considered: credential stuffing, XSS token theft, stolen or malicious admin, a curious member of a shared group, payment fraud (reused or forged proof of payment), lost webhooks, a bug that leaks across tenants.

## 3. High-level design

```
 Browser / Capacitor webview
   |  HTTPS, cookie __Host-sid (HttpOnly, Secure, SameSite=Lax)
   v
 Vercel edge: security headers (CSP, HSTS, ...)
   v
 Express function  ---------------------------------------------+
   |  auth middleware: session lookup -> req.user, req.roles    |
   |  can(user, action, resource)   one place for permissions   |
   |  routes: /auth  /ws  /agency  /billing  /admin             |
   |  adminAction() -> audit_log (every admin write)            |
   v                                                            |
 Neon Postgres                                                  |
   users  credentials  sessions  mfa_totp  recovery_codes       |
   admin_roles  audit_log (append-only)                         |
   plans  subscriptions  payments  payment_events               |
   ws  led  daily  ... (existing)                               |
                                                                |
 Payment provider (bKash PGW / gateway) <--- server-to-server --+
   ^ redirect + IPN/webhook (treated as a hint, always re-verified)
 Vercel Cron: reconcile pending payments, daily
 Alerts: Telegram or Slack webhook
```

### Billing flow (automatic)

```
user clicks Upgrade (Pro, 30 days)
  -> POST /billing/checkout          server picks the price, creates payments(status=pending, idempotency_key)
  -> provider.createCheckout()       returns a hosted-checkout URL
  -> user pays on the provider page
  -> provider redirects to /billing/return  AND/OR calls the webhook
  -> server calls provider.verify(ref)      server-to-server: status, amount, currency, our invoice id
  -> one DB transaction: payment=succeeded (provider_ref UNIQUE), subscription period extended
  -> /me now says Pro. No human involved.
lost webhook? -> cron re-verifies pending payments older than 15 min
```

The redirect and the webhook are never trusted on their own. A forged call can at most trigger a verify that fails.

## 4. Deep dive

### 4.1 Sessions (replaces the HMAC token)

- Random 256-bit session id in an `HttpOnly; Secure; SameSite=Lax; Path=/` cookie named `__Host-sid`. JavaScript can never read it.
- Server stores only `sha256(id)` in `sessions(id_hash, uid, created, last_seen, expires, ip_hash, ua, revoked_at)`.
- Idle timeout 14 days (sliding), absolute 30 days. Admin sessions: 8 hours absolute.
- Revoked on: logout, "sign out everywhere", password change, MFA reset, suspend. Effect is immediate because every request checks the row.
- CSRF: `SameSite=Lax`, state-changing routes accept only `application/json` plus a custom header, and the server checks `Origin`.
- Cost: one indexed lookup per request. At the assumed load that is trivial for Neon.

Why not JWT: it cannot be revoked without a lookup anyway, so it gives the complexity without the benefit.

### 4.2 Passwords, MFA, recovery

- Argon2id (OWASP minimum: 19 MiB memory, 2 iterations, 1 lane) through `@node-rs/argon2`, async, no event-loop blocking. Hash string carries its parameters, so old scrypt hashes verify once and are **re-hashed on login**.
- Minimum 10 characters, no composition rules, check against Pwned Passwords with the k-anonymity range API (only a 5-character hash prefix leaves the server; fail open if the service is down).
- TOTP second factor (RFC 6238), secret stored encrypted with a key from env (`MFA_KEY`). Mandatory for admins and for owners of shared groups or Agency books; strongly nudged for everyone else.
- 10 single-use **recovery codes** shown once at sign-up/enrolment, stored hashed. They replace the security question. Existing users keep the question until they generate codes, then it is deleted.
- Passkeys (WebAuthn) in phase 3 as a phishing-resistant option.
- Rate limits: per account and per IP, **failures only**, exponential back-off, on login, MFA, recovery and billing routes. IP from the platform header, not a client-supplied string.

### 4.3 Roles and admin

- `admin_roles(uid, role, granted_by, granted_at)`; roles: `support` (suspend, revoke sessions, view user metadata), `billing` (payments, manual grant or refund with a reason), `owner` (grant roles). Nothing in an admin role can read ledger data; admin endpoints return metadata and counts only.
- **No admin can set or see a password.** "Account locked out" is handled by revoking sessions and having the user recover with a recovery code. A verified manual recovery is a phase-3 flow with a two-person rule and a 24-hour delay.
- **Bootstrapping the first admin:** run `node scripts/make-admin.js <username>` on your own machine with `DATABASE_URL`. Proof of ownership is database access, not a name. This removes the `ADMIN_USERS` squatting hole. Further admins are granted by an `owner` with a fresh TOTP.
- **Step-up:** suspend, role grant, manual plan grant and refund each require a TOTP code entered within the last 5 minutes.
- Every admin write goes through `adminAction(actor, action, target, reason, before, after)`, which writes the audit row in the same transaction as the change.

### 4.4 Audit log

- `audit_log(id, ts, actor_uid, actor_role, action, target_type, target_id, reason, before, after, ip_hash, ua, prev_hash, hash)`.
- Append-only: the application's DB role has INSERT and SELECT only; a trigger rejects UPDATE and DELETE. The optional `prev_hash/hash` chain makes tampering detectable.
- Also logged: sign-in success/failure, MFA changes, password changes, session revocations, billing events. Users see their own "Recent activity" in Settings so they can spot a stranger.
- Retention 12 months, then archived.

### 4.5 Billing model

```
plans(code, name, price_bdt, period_days, features jsonb, active)
subscriptions(uid, plan, status, current_period_end, source)      -- entitlement = f(subscription, now)
payments(id, uid, plan, amount, currency, provider, provider_ref UNIQUE,
         idempotency_key UNIQUE, status, created, verified_at)
payment_events(id, provider, event_id UNIQUE, payload jsonb, received)   -- raw, append-only, dedupes webhooks
```

- The price is decided on the server from `plans`; the client sends only the plan code.
- `provider_ref UNIQUE` and `idempotency_key UNIQUE` make double-processing and reuse of one payment impossible.
- Expiry needs no cron: the plan is computed from `current_period_end` at read time (as `planOf` does today).
- Provider adapters share one interface: `createCheckout(payment)`, `verify(ref)`, `parseWebhook(req)`. The rest of the app does not know which provider is active.

### 4.6 Choosing the payment provider

What I found when checking (details change, confirm with each provider):
- bKash's own gateway needs a merchant account and goes through sandbox, validation, production credentials and a go-live check that includes your backend security. Payments are confirmed with its execute and query APIs; a webhook is optional.
- Gateways such as SSLCommerz, shurjoPay and PayStation ask for business paperwork: a trade license or business registration, a bank account, NID, and often TIN.

So the adapter choice depends on one fact: **do you (or Ikram Ico) hold a trade license and a business bank account?**

- **Yes:** apply for bKash PGW or an aggregator, build the adapter against the sandbox, go live. Fully automatic, highest assurance. Target state.
- **Not yet, interim path ("assisted-manual"):** the user pays your bKash number and submits the TrxID and amount. The server enforces unique TrxID, amount matching the plan price, a time window and rate limits. Verification is automated by an **SMS-forwarder** on your phone that posts bKash confirmation messages to `/billing/sms-webhook` with an HMAC signature and replay protection; a match on TrxID + amount activates Pro. Anything unmatched goes to the admin queue. This cuts manual work to exceptions, but it is lower assurance: it depends on SMS wording, your phone being online and a device secret staying secret. Reconcile against your bKash statement weekly. Replace it with the gateway as soon as the paperwork exists.

### 4.7 Security headers (can ship immediately)

Set in `vercel.json` for all routes: `Strict-Transport-Security` (2 years, includeSubDomains), `Content-Security-Policy` (`default-src 'self'`, `script-src 'self'`, `style-src 'self' 'unsafe-inline'` because React uses style attributes, `img-src 'self' data:`, `connect-src 'self'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (deny camera, mic, geolocation). Test the CSP against the Vite build and Chart.js before enabling it in enforce mode (start with Report-Only).

### 4.8 Tenant isolation

Phase 2: an automated test that logs in as user A and tries every route with user B's ids; the suite must pass in CI. Phase 3: Postgres Row-Level Security, setting the user id with `set_config` inside the same Neon transaction as each query, so a missing `where` clause cannot leak data.

## 5. Scale and reliability

- Load: 50 req/s peak is about 1-2 DB round trips each. Neon handles this; session lookups are by primary key.
- Failure modes: provider down (checkout shows "try again", nothing is charged without a verified payment); webhook lost (cron reconciles); Neon cold start (first request slower, acceptable); cron skipped (the user's billing page also re-verifies on open).
- Backups: enable Neon point-in-time restore and **test a restore** once a quarter. Keep the JSON/Excel export as a user-level backup.
- Monitoring and alerts to a Telegram or Slack webhook: login-failure spikes, MFA failures, any admin action, webhook verify failures, payments pending over 1 hour, 5xx rate.
- Secrets: `DATABASE_URL`, `MFA_KEY`, provider credentials, SMS webhook secret in Vercel env; rotate `MFA_KEY` with a key-id field on each encrypted secret.

## 6. Trade-offs and decisions

| Decision | Chosen | Alternative | Why / cost |
|---|---|---|---|
| Auth | Own accounts with maintained libraries (argon2, TOTP, WebAuthn) | Managed auth (Clerk, Auth0, etc.) | Accounts have no email or phone, user base is small, data stays in Neon. Cost: you own the auth code. **Revisit if you would rather not own it; this is the biggest call in the doc.** |
| Sessions | Opaque, server-side, revocable | JWT | Revocation matters more than saving one query |
| Admin identity | DB role, bootstrapped by CLI | Env var of usernames | Env var can be claimed by name |
| Password reset by admin | Removed | Keep with audit | Too much power for one account |
| Recovery | Recovery codes now, two-person manual recovery later | Security question, email | No email channel yet; codes are strong and offline |
| Billing | Provider adapters + server-side verify | Admin approves by eye | Removes manual work and fraud from reused references |
| Interim billing | SMS-forwarder auto-match | Keep manual | Lower assurance but only exceptions reach a human |
| Isolation | App checks + tests now, RLS later | RLS first | RLS needs transaction plumbing; tests catch most mistakes sooner |
| Field-level encryption of ledger | Not now | KMS-encrypted notes/amounts | Browser does the calculations, so the server would decrypt anyway; Neon encrypts at rest |

## 7. Rollout plan (rough effort for one developer)

**Phase 0 - today, no code**
- Make sure your own admin username is already registered, or set `ALLOW_REGISTER=0` until phase 1 ships.
- Turn on Neon point-in-time restore.

**Phase 1 - foundation (about 2-3 days)**
- Security headers (report-only, then enforce).
- Sessions table and cookie auth; revoke on password change/suspend/logout; constant-time compares.
- Argon2id with rehash on login; new rate limiter (failures only, per account and IP).
- `admin_roles` + `scripts/make-admin.js`; remove `ADMIN_USERS`; remove admin password reset.
- `audit_log` (append-only) and `adminAction()`; unique `payment_ref` right now.

**Phase 2 - MFA and billing (about 3-5 days)**
- TOTP, recovery codes, device list, "Recent activity"; MFA required for admins and group owners.
- `plans`, `subscriptions`, `payments`, `payment_events`; checkout and verify flow with the interim SMS-forwarder adapter; reconcile cron; admin exceptions queue; alerts.
- Cross-tenant test suite in CI.

**Phase 3 - hardening (as the user base and paperwork allow)**
- bKash PGW or aggregator adapter live; retire the interim path.
- Passkeys; two-person manual recovery; Row-Level Security.

## 8. What I would revisit as it grows

- Move to a managed auth provider if you reach a few thousand users or want email/SMS flows without building them.
- Serve the admin console from a separate origin with an IP allowlist.
- Put webhook processing on a queue if volume ever makes the verify step slow.
- Field-level encryption if the app ever stores bank account numbers or similar secrets.
- A proper security review or penetration test before charging real customers at scale.

## 9. Open questions

1. Do you or Ikram Ico have a trade license and a business bank account (decides gateway vs interim billing)?
2. Plan prices and periods (30/90/365 days assumed).
3. Own auth on maintained libraries (proposed) or a managed provider?
4. Is a Telegram or Slack channel fine for alerts?
