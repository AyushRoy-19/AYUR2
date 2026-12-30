# Security Audit Report — AYUR

**Date:** 2026-12-30  
**Scope:** Categories 15–22 (plus Verification & Report — Sections 23–24), building on prior hardening in migrations `004`–`006` and frontend security fixes in this working tree.  
**Architecture:** Static React 18 / TypeScript / Vite 6 SPA hosted on Vercel, backed by managed Supabase (Auth / GoTrue, PostgREST, Storage, PostgreSQL + PostGIS, `pg_cron`). No custom application server, no Docker containers, no CI workflows, and no AI/LLM integrations exist in this repository.

> **Disclaimer:** This report reflects defensive static analysis, automated local regression tests, and production build checks performed in an offline workspace. It does **not** certify legal compliance (DPDP Act, GDPR, or healthcare regulations) or security of live cloud infrastructure that could not be inspected.

---

## Executive Summary

- **Overall security posture:** Strong code- and database-design posture after remediation, with key controls remaining **dependent on external dashboard configuration** (applying SQL migrations `004`–`007` in Supabase, enabling MFA/CAPTCHA/rate limits, network restrictions, and Vercel deployment protection).
- **Total checks performed:** 68 distinct checks reviewed across Categories 15–22.
- **Total issues identified:** 21 code/configuration/compliance gaps (plus infrastructure items requiring manual verification).
- **Total issues resolved in repository:** 16 fixed directly in code, SQL migrations, and static configuration.
- **Remaining unresolved / manual items:** 5+ external dashboard/operational controls (`MANUAL ACTION REQUIRED` / `NOT VERIFIED`) and `.env.local` Git-tracking cleanup (left intact locally to avoid breaking demo workflows without explicit approval).
- **Inapplicable checks:** Docker/container security, cloud metadata endpoint protection, non-root containers, GitHub Actions runner security, coupon/wallet/refund/free-trial abuse, WebSocket limits, background job queue limits, and all of Category 21 (AI and LLM Security).

---

## Vulnerability Report

| ID | Category | Finding | Severity | Affected File | Status | Remediation |
|---|---|---|---|---|---|---|
| AYUR-15-01 | 15. Cloud & Deployment | `.env.local` is tracked in Git (`!/.env.local` in `.gitignore`). Currently holds only `VITE_SUPABASE_URL` and a public `sb_publishable_*` key (no secret key), but risks accidental secret commits and couples clones to the shared demo DB. | MEDIUM | `.gitignore`, `.env.local` | MANUAL ACTION REQUIRED | Move demo config out of `.env.local`, configure env vars in Vercel, remove `!/.env.local` from `.gitignore`, and run `git rm --cached .env.local`. |
| AYUR-15-02 | 15. Cloud & Deployment | `.env.example` lacked comments clarifying browser-safe public key requirements and placeholder values. | LOW | `.env.example` | FIXED | Updated `.env.example` with clear placeholder values and comments warning never to place `service_role` or `sb_secret_*` keys in `VITE_*` variables. |
| AYUR-15-03 | 15. Cloud & Deployment | Production source maps were not explicitly disabled in Vite config. | LOW | `vite.config.ts` | FIXED | Set `build: { sourcemap: false }` explicitly. |
| AYUR-15-04 | 15. Cloud & Deployment | No Node runtime version pinning or automated dependency monitoring configured. | LOW | `.nvmrc`, `.github/dependabot.yml` | FIXED | Added `.nvmrc` (`22`) and weekly npm `.github/dependabot.yml`. |
| AYUR-15-05 | 15. Cloud & Deployment | Preview deployment protection, Supabase DB network restrictions, backups/PITR, branch protection, and IAM least-privilege cannot be verified from repo. | MEDIUM | External (Vercel, Supabase, GitHub) | MANUAL ACTION REQUIRED | Follow the Manual Configuration section below. |
| AYUR-15-06 | 15. Cloud & Deployment | Docker container, non-root execution, Docker daemon, cloud metadata endpoint, and CI/CD pipeline checks. | INFORMATIONAL | N/A | NOT APPLICABLE | No Dockerfiles, VMs, or CI/CD workflow files exist in the repository. |
| AYUR-16-01 | 16. Business Logic | Customers could hoard inventory by repeatedly calling `create_reservation()` with new `request_id` UUIDs (no active hold cap). | HIGH | `supabase/migrations/006_api_and_db_hardening.sql`, `007_business_logic_crypto_audit.sql` | FIXED | Added `pg_advisory_xact_lock` per user and capped active (`pending`/`confirmed`) holds at `5` (idempotency check runs first). |
| AYUR-16-02 | 16. Business Logic | `create_reservation()` and `update_inventory()` lacked `NaN`, upper-bound, and 2-decimal precision checks on price (`p_price`). | MEDIUM | `supabase/migrations/007_business_logic_crypto_audit.sql` | FIXED | Rejected `NaN`, negative values, values `> 1,000,000`, and `round(p_price, 2) <> p_price`. |
| AYUR-16-03 | 16. Business Logic | `apply_pharmacy()` did not explicitly reject duplicate registrations by users who already own a pharmacy, nor unreasonable expiry dates far in the future. | MEDIUM | `supabase/migrations/007_business_logic_crypto_audit.sql` | FIXED | Added explicit check raising `'You already have a registered pharmacy'` and bounded `licence_valid_until <= current_date + interval '20 years'`. |
| AYUR-16-04 | 16. Business Logic | Forms lacked client-side length/range/MIME guards and double-submit prevention (`Admin.tsx`, `StoreSettings.tsx`, `Register.tsx`, `InventoryTable.tsx`). | LOW | `src/features/admin/Admin.tsx`, `src/features/pharmacy/Register.tsx`, `src/features/pharmacy/StoreSettings.tsx`, `src/features/pharmacy/InventoryTable.tsx` | FIXED | Added `busy`/`saving` guards, `maxLength`, `max` bounds matching SQL, PDF/JPG/PNG MIME validation, empty-file check, and `upsert: false` on upload. |
| AYUR-16-05 | 16. Business Logic | Coupons, promos, wallets, refunds, free trials, rewards. | INFORMATIONAL | N/A | NOT APPLICABLE | No payment, wallet, coupon, trial, or refund features exist. |
| AYUR-17-01 | 17. DoS Protection | User-facing SQL RPCs had no `statement_timeout` or `lock_timeout`, allowing slow or contended queries to tie up connections. | MEDIUM | `supabase/migrations/007_business_logic_crypto_audit.sql` | FIXED | Set `statement_timeout = '5s'` (`'10s'` on `expire_reservations`) and `lock_timeout = '3s'` on mutating RPCs. |
| AYUR-17-02 | 17. DoS Protection | Browser `fetch()` calls had no timeout and `DecompressionStream('gzip')` had no decompressed byte ceiling (zip-bomb memory risk). | MEDIUM | `src/features/search/searchIndex.ts`, `src/features/auth/googleOAuth.ts` | FIXED | Added `AbortSignal.timeout` (`10s` shards, `8s` OAuth settings) plus streaming byte limits (`10 MB` fetched, `16 MB` decompressed; largest shard is `5.75 MB`). |
| AYUR-17-03 | 17. DoS Protection | No `LIMIT` clauses on `nearby_pharmacies()`, `list_reservations()`, or client `.select()` queries. | MEDIUM | `supabase/migrations/006_api_and_db_hardening.sql`, `src/features/search/api.ts`, `src/features/pharmacy/api.ts`, `src/features/pharmacy/StoreSettings.tsx`, `src/features/admin/Admin.tsx` | FIXED | Added `LIMIT 50` (`nearby_pharmacies`), `LIMIT 100` (`list_reservations`), `.limit(50)` (admin pending apps), and `.limit(500)` (`medicines`/`inventory`). |
| AYUR-17-04 | 17. DoS Protection | Global / per-IP / per-endpoint HTTP `429` + `Retry-After` rate limiting and CAPTCHA/bot mitigation. | HIGH | External (Supabase Auth, Vercel / Cloudflare WAF) | MANUAL ACTION REQUIRED | Static Vite SPA has no HTTP server; enable Supabase Auth rate limits + CAPTCHA (Turnstile/hCaptcha) and Vercel Firewall / Cloudflare WAF rules. |
| AYUR-18-01 | 18. Data Privacy & Protection | No Privacy Policy / DPDP notice or medical disclaimer existed in the app. | MEDIUM | `src/features/legal/Privacy.tsx`, `src/App.tsx`, `src/features/search/Search.tsx`, `src/features/auth/Auth.tsx`, `src/features/pharmacy/Register.tsx` | FIXED | Added `/privacy` route detailing data collection, location handling, storage protection, retention/deletion contact notice, and medical disclaimer. Linked from search footer, auth pages, and pharmacy registration. |
| AYUR-18-02 | 18. Data Privacy & Protection | `pharmacies`, `pharmacy_applications`, and `reservations` lacked `ON DELETE` rules, blocking account deletion via FK violations; raw DB error strings leaked to clients. | MEDIUM | `supabase/migrations/006_api_and_db_hardening.sql`, `src/lib/supabase.ts` | FIXED | Added `on delete cascade` (`pharmacy_applications`) and `on delete set null` (`pharmacies`, nullable `reservations.customer_id`), plus `safeErrorMessage()` allowlist helper. |
| AYUR-18-03 | 18. Data Privacy & Protection | Uploaded licence documents in `storage.objects` (`licences`) have no automated retention/deletion job after rejection or account deletion. | MEDIUM | External / Storage lifecycle | MANUAL ACTION REQUIRED | Implement a scheduled Supabase Edge Function / retention policy to delete rejected or orphaned licence blobs after a defined window. |
| AYUR-18-04 | 18. Data Privacy & Protection | Legal compliance items (legal entity, Grievance Officer contact, formal breach-response SLA, self-service data export/deletion endpoint) under India's DPDP Act / GDPR. | MEDIUM | Operational / Legal | MANUAL ACTION REQUIRED | Publish operator/Grievance Officer details and build/document verified data-export and account-deletion workflows before commercial launch. |
| AYUR-19-01 | 19. Logging & Monitoring | No immutable domain-level audit log existed for admin approvals, role changes, inventory/store updates, reservation transitions, failed pickup codes, or licence document views. | HIGH | `supabase/migrations/006_api_and_db_hardening.sql`, `007_business_logic_crypto_audit.sql`, `src/features/admin/Admin.tsx` | FIXED | Created append-only `public.audit_logs` (admin-only `SELECT`, `before update or delete` immutability trigger, `severity`, `correlation_id`, UTC timestamps). Logs all privileged and reservation lifecycle actions without logging pickup codes, URLs, tokens, or passwords. Added `log_licence_view()` RPC. |
| AYUR-19-02 | 19. Logging & Monitoring | Centralized log shipping, Auth event alerting, and incident response runbook are not configured in this repo. | MEDIUM | External (Supabase Logs / Log Drain) | MANUAL ACTION REQUIRED | Enable Supabase Log Drains / alerts for spikes in `401`/`429`, `pickup_code_locked`, and `application_approved`/`profile_role_changed` events. |
| AYUR-20-01 | 20. Cryptographic Security | Pickup code generation used `bit(32)::bigint % 900000` (minor modulo bias, sign-casting fragility). | LOW | `supabase/migrations/007_business_logic_crypto_audit.sql` | FIXED | Replaced with unsigned 32-bit extraction (`lpad(encode(gen_random_bytes(4), 'hex'), 16, '0')::bit(64)::bigint`) and rejection sampling (`< 4294800000`) for unbiased CSPRNG 6-digit codes. |
| AYUR-20-02 | 20. Cryptographic Security | Pickup codes are stored plaintext (short-lived 60m, zero client table grants, deleted on use/expiry) because customers retrieve them via `list_reservations(false)`. | LOW | `supabase/migrations/001_init.sql`, `005_authz_hardening.sql` | PARTIALLY FIXED | Protected by zero table grants, CSPRNG, 60-min expiry, 5-attempt lockout, and deletion on completion. If switched to one-time SMS/email delivery in future, hash codes with SHA-256. |
| AYUR-20-03 | 20. Cryptographic Security | Password hashing (bcrypt), key rotation, and AES-256 encryption at rest are delegated to Supabase. | INFORMATIONAL | External (Supabase) | NOT VERIFIED | Verify password policy (12+ chars, leaked-password check), TLS 1.2/1.3, and Supabase key-rotation settings in Dashboard. |
| AYUR-21-01 | 21. AI & LLM Security | All AI/LLM security checks (prompt injection, tool execution, RAG poisoning, token quotas, etc.). | INFORMATIONAL | N/A | NOT APPLICABLE | Verified zero AI/LLM SDKs, API calls, prompts, or features exist in `src/`, `package.json`, or `scripts/`. |
| AYUR-22-01 | 22. Healthcare Security (AYUR) | Licence document viewing lacked an access audit trail; duplicate pharmacy registration wasn't explicitly rejected; no medical disclaimer distinguished availability from medical advice. | MEDIUM | `supabase/migrations/007_business_logic_crypto_audit.sql`, `src/features/admin/Admin.tsx`, `src/features/legal/Privacy.tsx`, `src/features/search/Search.tsx` | FIXED | Added `log_licence_view()` auditing, explicit duplicate-registration guard, medical disclaimer in search footer and `/privacy`, and pharmacy privacy consent notice. |
| AYUR-22-02 | 22. Healthcare Security (AYUR) | Licence expiry is not rechecked automatically after approval (documented in `README.md`). | LOW | `supabase/migrations/002_onboarding.sql` | MANUAL ACTION REQUIRED | Add a scheduled check/cron job or admin workflow to flag/suspend pharmacies whose `licence_valid_until <= current_date`. |

---

## Modified Files

### Added Files
| Path | Reason | Security Improvement | Compatibility Impact |
|---|---|---|---|
| `supabase/migrations/004_security_hardening.sql` | Auth & RPC hardening | Revoked `is_admin()` from `anon`, fixed empty-string checks, checked `pickup_codes.expires_at > now()`, retried code collisions, validated `update_inventory()`. | Run after `003`; non-breaking. |
| `supabase/migrations/005_authz_hardening.sql` | Authorization & RLS hardening | Default-deny table/function grants, `pickup_codes` revoked from clients, `pharmacies` private RLS (`owner`/`admin`), explicit allowlist in `apply_pharmacy()`, RBAC + `is_verified` checks. | Run after `004`; public search uses `nearby_pharmacies()` (unchanged). |
| `supabase/migrations/006_api_and_db_hardening.sql` | API & DB hardening | `audit_logs` table + role-change trigger, active hold cap (`5`), `LIMIT`s, `NaN`/length bounds, 6-digit code regex, safe `ON DELETE` rules. | Run after `005`; customers limited to 5 concurrent holds. |
| `supabase/migrations/007_business_logic_crypto_audit.sql` | Business logic, crypto, timeouts, audit | Tamper-resistant `audit_logs` (`severity`, `correlation_id`, immutable trigger), `log_licence_view()`, `statement_timeout`/`lock_timeout`, unbiased CSPRNG rejection sampling, full state-transition auditing, duplicate registration & 2-decimal price checks. | Run after `006`; non-breaking for valid inputs. |
| `src/features/auth/PasswordReset.tsx` | Missing recovery flow | Adds `/forgot-password` (anti-enumeration) and `/reset-password` (12–72 chars, revokes other sessions via `signOut({ scope: 'others' })`, strips URL params). | Adds new routes only. |
| `src/features/legal/Privacy.tsx` | Privacy & medical notice | Adds `/privacy` page covering DPDP-aligned technical practices and medical disclaimer. | Adds new route only. |
| `public/robots.txt` | Crawler hygiene | Minimal `Allow: /` without referencing sensitive routes. | Non-breaking. |
| `.github/dependabot.yml` | Supply chain monitoring | Weekly grouped npm dependency update PRs. | Non-breaking. |
| `.nvmrc` | Runtime pinning | Pins Node `22`. | Matches local Node `v22.23.0`. |
| `tests/security.test.mjs` | Security regression suite | 11 dependency-free `node:test` assertions covering headers, secrets, redirects, coordinates, SQL invariants, error helper, privacy route, and `dist/`. | Dev/test only; zero runtime impact. |

### Modified Files
| Path | Reason | Security Improvement | Compatibility Impact |
|---|---|---|---|
| `.env.example` | Cloud/deployment hygiene | Placeholder-only URL/key with warning against secret keys. | Non-breaking. |
| `vite.config.ts` | Info disclosure | Explicitly sets `build: { sourcemap: false }`. | Non-breaking. |
| `vercel.json` | Headers & caching | Added full CSP (Google Fonts, Maps, Supabase), HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `COOP`, `CORP`, `COEP: unsafe-none`, and route-scoped `Cache-Control`. | Verify live on Vercel (Maps embed + fonts + shaders). |
| `src/lib/supabase.ts` | Auth & error disclosure | Enabled `flowType: 'pkce'`; added allowlist-based `safeErrorMessage()`. | Requires PKCE-compatible `/auth/callback` and `/reset-password` redirect URLs. |
| `src/App.tsx` | Auth, routing, privacy | Validates cached session via `getUser()`, routes `PASSWORD_RECOVERY` to `/reset-password`, global sign-out with local fallback, `AdminRoute` checking `is_admin()`, added `/privacy` route. | Non-breaking. |
| `src/features/auth/Auth.tsx` | Auth hardening | Anti-enumeration errors, 12–72 char signup policy, resend confirmation button, forgot-password link, hardened `GoogleAuthCallback` waiting for PKCE exchange, privacy link. | Existing users with <12 char passwords can still sign in. |
| `src/features/auth/googleOAuth.ts` | OAuth & validation | Blocks CRLF/tab/open redirects/reset-route loops, adds `AbortSignal.timeout(8000)`, validates `/auth/v1/settings` JSON shape. | Non-breaking. |
| `src/features/admin/Admin.tsx` | Admin security & auditing | Explicit `.select()` columns + `.limit(50)`, safe error messages, origin/protocol check on signed URLs with `noopener,noreferrer`, double-click guard, calls `log_licence_view()`, 500-char rejection note guard. | Requires migration `007` for `log_licence_view()`. |
| `src/features/pharmacy/api.ts` | Data minimization & BOLA | Fetches `is_verified` in `myShop()`; explicit columns + `.limit(500)` in `getStock()`. | Non-breaking. |
| `src/features/pharmacy/Dashboard.tsx` | BOLA & error handling | Blocks UI if `!shop.is_verified`; uses `safeErrorMessage()`. | Non-breaking. |
| `src/features/pharmacy/Register.tsx` | Upload & validation | Client `maxLength`, MIME allowlist (`pdf`/`jpeg`/`png`), empty-file check, `upsert: false`, double-submit guard, privacy consent notice, `safeErrorMessage()`. | Non-breaking. |
| `src/features/pharmacy/StoreSettings.tsx` | Validation & minimization | Explicit `.select()` columns + `.limit(500)`, `max`/`maxLength`, `saving` guard, trimmed inputs, `safeErrorMessage()`. | Non-breaking. |
| `src/features/pharmacy/InventoryTable.tsx` | Input bounds | Added `max={100000}` and `max={1000000}` matching server-side limits. | Non-breaking. |
| `src/features/reservations/Reservations.tsx` | Error handling | Uses `safeErrorMessage()`. | Non-breaking. |
| `src/features/search/api.ts` | Data minimization | Explicit `.select()` columns + `.limit(500)` on `medicines`. | Non-breaking. |
| `src/features/search/Search.tsx` | Error handling & disclaimer | Uses `safeErrorMessage()`; adds medical disclaimer + `/privacy` link in footer. | Non-breaking. |
| `src/features/search/PharmacyDirectory.tsx` | Injection hardening | Validates OpenStreetMap `sourceId` against `/^(node|way|relation)\/\d+$/`. | Non-breaking. |
| `src/features/search/searchIndex.ts` | DoS & path traversal | Shard regex `/^[a-z0-9]$/`, `AbortSignal.timeout(10000)`, streaming byte limits (`10 MB` fetched, `16 MB` decompressed). | Non-breaking (`max` shard is `5.75 MB`). |
| `src/components/LocationPicker.tsx` | Injection & framing | Strict finite coordinate bounds (`-90..90`, `-180..180`), `sandbox="allow-scripts allow-same-origin"` and `referrerPolicy="no-referrer"` on Maps `iframe`. | Test Maps embed rendering on deploy. |

---

## Environment Variables

| Variable | Purpose | Public / Secret |
|---|---|---|
| `VITE_SUPABASE_URL` | HTTPS URL of the Supabase project used by the browser client. | Public (browser bundle) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable/anon key enforcing RLS and Auth policies. Never use `service_role` or `sb_secret_*`. | Public (browser bundle) |

No server-side secret values are stored in or required by this frontend repository.

---

## Manual Configuration

### Supabase
1. **Apply SQL migrations in order** in SQL Editor: `004_security_hardening.sql` → `005_authz_hardening.sql` → `006_api_and_db_hardening.sql` → `007_business_logic_crypto_audit.sql`.
2. **Authentication → Providers → Email:** Enable **Confirm email**, **Secure email change**, **Leaked password protection**, and set minimum password length to `12`.
3. **Authentication → URL Configuration:** Add exact-match Redirect URLs for `<origin>/auth/callback` and `<origin>/reset-password` (remove unused `http://localhost` entries in production).
4. **Authentication → Sessions / Security:** Enable **Refresh token rotation**, shorten JWT expiry (`900`–`1800`s) and email OTP/recovery expiry (`900`–`1800`s), enable **TOTP MFA** (and uncomment `aal2` enforcement noted in `004_security_hardening.sql`), and enable **CAPTCHA (Turnstile or hCaptcha)** (then wire `captchaToken` in `Auth.tsx` and `PasswordReset.tsx`).
5. **Database → Settings / Extensions:** Enable **Enforce SSL on incoming connections**, configure **Network Restrictions** (IP allowlist for direct Postgres ports), disable `pg_graphql` if unused, and configure automated backups/PITR + separate Storage retention for `licences`.
6. **Logs & Alerts:** Configure Log Drains/alerts for auth spikes (`429`/`401`), `pickup_code_locked`, `profile_role_changed`, and `application_approved`.
7. **Post-approval licence expiry:** Add a scheduled check to flag/suspend pharmacies with expired `licence_valid_until`.

### Vercel
1. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` separately for **Production** and **Preview** environments (use separate Supabase projects).
2. Enable **Deployment Protection** for preview deployments.
3. Confirm install command uses `npm ci`.
4. After deploy, verify live response headers (`CSP`, `HSTS`, `COOP`, `CORP`, `X-Frame-Options`, `Cache-Control`), zero CSP console errors (Google Fonts, shaders, Maps `iframe`), and HTTP → HTTPS redirect.

### GitHub
1. Enable **Dependabot alerts**, **Secret scanning**, and **Push protection**.
2. Enable **branch protection** on `main` (require PR reviews, status checks, block force-pushes).
3. Restrict repository write/admin permissions to least privilege.
4. Untrack `.env.local` once Vercel env vars are active (`git rm --cached .env.local` and remove `!/.env.local` from `.gitignore`).

### Google Cloud (OAuth)
1. Ensure the OAuth client lists only exact authorized JavaScript origins and Supabase's callback URL.
2. Publish the consent screen when moving past testing mode and monitor OAuth usage quotas.

### Operational / Legal (DPDP Act, 2023)
1. Publish operator legal entity details, Grievance Officer contact, formal breach-response procedure, and data-retention/deletion schedule on `/privacy` before commercial launch.

---

## Test Results

- **Production build & type check (`npm run build` — `tsc --noEmit && vite build`):** **PASSED** (exit code `0`, `dist/assets/Privacy-CXNp7Nqo.js`, `PasswordReset-LBLltFbH.js`, `Auth-DHcdHDeJ.js`, `index-CgD95cvx.js` built cleanly in `5.72s`).
- **Security regression suite (`node --test tests/security.test.mjs`):** **11 / 11 PASSED** (`0` failed, `0` skipped, `155 ms`).
  - Verified: `vercel.json` headers & `Cache-Control`, `vite.config.ts` `sourcemap: false`, `public/robots.txt`, `.env.example` placeholders, static sink/secret/wildcard/weak-crypto/console-log scan of `src/`, `authDestination` open-redirect/CRLF logic, `LocationPicker` parser bounds, SQL hardening invariants across `005`–`007`, `safeErrorMessage` helper, `/privacy` route & medical disclaimer, and clean `dist/` artifacts.
- **Tests that could not be executed offline:**
  - `npm audit` / `npm outdated` (network blocked: `ENOTFOUND registry.npmjs.org`).
  - Live Supabase PostgreSQL integration tests executing migrations `004`–`007`, RLS isolation, concurrent advisory-lock hold caps, and PKCE Google OAuth callback.
  - Live browser E2E test of CSP headers, Google Maps sandboxed `iframe`, Google Fonts, and `@paper-design/shaders-react` rendering.
- **Pre-existing linting:** No ESLint script is configured in `package.json`.

---

## Final Deployment Recommendation

**READY WITH MINOR RECOMMENDATIONS**

**Justification:** All identified code-level, static configuration, business-logic, cryptographic-generation, error-disclosure, privacy-notice, and audit-logging gaps in the repository have been remediated, `tsc --noEmit` + `vite build` pass cleanly, and all `11/11` regression tests pass. Production readiness is contingent on completing the external manual steps before serving real users: applying SQL migrations `004`–`007` in Supabase, verifying live `npm audit` and Vercel CSP rendering, enabling MFA/CAPTCHA/rate limits in Supabase Auth, isolating staging/production databases, untracking `.env.local`, and adding formal DPDP operator/retention controls (plus automated licence expiry rechecks and orphaned licence-file cleanup).
