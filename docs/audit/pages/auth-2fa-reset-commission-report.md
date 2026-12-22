# Production Auth, Universal 2FA, Password Reset & Fixed-Taka Commission Audit Report

- **Date:** 2026-12-22
- **Branch:** `audit/prod-auth-2fa-reset-commission-2026-12-22` (based on `origin/main` commit `932f804559df1d905432a3f4acc52f01b46ef9d4`; zero commits, merges, pushes, or deploys performed)
- **Prior Baseline Carried Forward:** All 48 `/admin` audit files from `audit/admin-panel-full-2026-12-22` (`#51`, 17 overlapping files cleanly reconciled onto `origin/main` with `stash@{0}` `admin-panel-full-7c7f273-backup` + scratch backups preserved)
- **Scope:** Four live-production issues reported against `https://panchabindu.vercel.app` (`dpl_6XbqMUw53smzSFQ4pY7wNo6p4Z4S`):
  1. **Admin Login Reliability on Vercel + Supabase** (bootstrap break-glass recovery, encrypted TOTP auto-healing, non-throwing secret reads, and runtime persistence diagnostics)
  2. **Universal 2FA Across Admin, Staff, Vendor & Customer Portals** (default-off V3 migration, Bangla digit `০-৯` normalization, `±60s` clock drift tolerance, optional vendor 2FA, rotated CSRF continuity, and customer MFA login challenge)
  3. **Supabase Password Reset Link Recovery** (redirecting root `/` recovery callbacks to `/reset-password`, preserving tokens across remounts, direct Resend/Brevo recovery email delivery, OTP-to-password customer upgrade, and single-use token consumption)
  4. **Fixed-Taka (`৳`) Vendor Commission Unification** (replacing percentage/basis-point commission UI and default 15% calculation with exact integer `poisha` fixed Taka platform margin across backend math, Product Studio, Vendor Portal, Print Engine Part 3, and PDF Page 2)
- **Verdict:** **PASS on local production-built disposable/PGlite fixtures (`5/5` new Playwright E2E scenarios PASS against `built: true` with `0` console/page/5xx errors and `0px` overflow; `0` regressions across all Step 1/2 changes; `typecheck`, `lint`, `build`, `build:vercel`, `audit:osv`, and `21/24` unit/API/contract suites green).** Seven pre-existing upstream `origin/main` baseline test/scanner drifts are documented transparently in §4, and live production Supabase/Vercel/GitHub operator actions remain `[BLOCKED-AUTH]` (see §5).

---

## 1. Root Causes, Remediations & Verified Files

### 1.1 Admin Login on Vercel + Supabase (`be-sec`, `#56`)
- **Root Causes:**
  - `readAdminStore` and login paths invoked raw `decryptSecretAtRest`, which could throw on corrupt, legacy, or key-rotated `totpSecretEncrypted` values instead of self-healing.
  - Lockouts or mismatched bootstrap credentials had no break-glass recovery path aligned with `PANCHABINDU_BOOTSTRAP_*` / `PANCHAGARH_BOOTSTRAP_*` env variables, and `initialize-production-runtime.mjs` lacked idempotent TOTP/default-off repair on already-initialized databases.
  - Non-conflict `DATABASE_COMMIT_FAILED` errors dropped Postgres error codes/details needed for production diagnosis.
- **Fixes Implemented:**
  - `artifacts/api-server/imported/src/lib/security/crypto-session.ts` & `artifacts/panchabindu/src/lib/security/crypto-session.ts`: Exported `hasValidMasterEncryptionKey()`, `tryDecryptSecretAtRest()`, `tryDecryptTotpBase32Secret()`, and `isValidTotpBase32Secret()`.
  - `artifacts/api-server/imported/src/lib/admin/admin-store.ts` & `artifacts/panchabindu/src/lib/admin/admin-store.ts`: Defaulted missing `orderMeta`/`blacklistedPhones` to `{}`, preserved `consumedRecoveryTokens`, added `twoFactorDefaultOffRepairV3At`, auto-healed corrupt/missing/non-Base32 `totpSecretEncrypted` (strictly guarded by `hasValidMasterEncryptionKey()` so reads without the master key never crash or destroy valid `enc:v1:` secrets), replaced raw `decryptSecretAtRest` in `getCurrentTotpCodeForUser` / `verifyAdminActorTotp`, and logged sanitized error name/code with `{ cause: err }` in `readAdminStore`.
  - `artifacts/api-server/imported/src/lib/admin/phase4a-service.ts` & `artifacts/panchabindu/src/lib/admin/phase4a-service.ts`: Added constant-time SHA-256 `timingSafeEqual` bootstrap break-glass recovery in `authenticateAdminUser` (`PANCHABINDU_BOOTSTRAP_*_PASSWORD || PANCHAGARH_BOOTSTRAP_*_PASSWORD`, `>= 16` chars, non-placeholder) that unlocks locked accounts, syncs `passwordHash`, and records `BOOTSTRAP_CREDENTIAL_RECOVERY_LOGIN`; auto-healed corrupt enrolled TOTP secrets into `requiresFirstLoginGate: true` with fresh `totpSetupUri` (`TOTP_SECRET_AUTO_HEALED`).
  - `artifacts/api-server/imported/src/lib/db/runtime-persistence.ts`: Logged `result.error?.code` and sanitized 160-char message slice on non-conflict `DATABASE_COMMIT_FAILED`.
  - `scripts/database/initialize-production-runtime.mjs`: Supported both `PANCHABINDU_*` and `PANCHAGARH_*` bootstrap passwords/emails, allowed admin-only seeding, and added idempotent TOTP/V3 default-off repair on already-initialized databases.

### 1.2 Universal 2FA Across Admin, Staff, Vendor & Customer (`be-sec`, `#56`, `#58`; `fe-ux`, `#54`)
- **Root Causes:**
  - Bangla digits (`০-৯`) and spaces/hyphens in 6-digit TOTP codes failed validation; `window: 1` (`±30s`) was overly strict for mobile clock skew.
  - Vendor users were blocked from disabling optional 2FA (`mandatory2fa` hardcoded `true` on the client and enforced server-side even when the `vendor` role did not require 2FA), and enabling/disabling 2FA rotated the session CSRF token without updating `VendorClient`'s `csrfRef` / `sessionStorage`, causing immediate `403 CSRF` failures on subsequent vendor actions.
  - Customer MFA routes used raw `decryptSecretAtRest` instead of non-throwing decryption.
- **Fixes Implemented:**
  - **Backend (`crypto-session.ts`, `admin-store.ts`, `phase4a-service.ts`, `app/api/admin/auth/route.ts`, `app/api/account/orders/route.ts`):**
    - Exported `normalizeTotpInput()` (Bangla `০-৯` → `0-9`, strips spaces/6-digit hyphens, preserves 8-char backup codes) and applied it across all admin, vendor, and customer TOTP routes.
    - Raised `verifyTotpWithReplayGuard` drift tolerance to `window: 2` (`±60s`) while retaining strict `currentStep <= lastUsedStep` replay protection.
    - Updated `requireTwoFactorByDefault()` to check both `PANCHABINDU_REQUIRE_2FA_BY_DEFAULT === '1'` and `PANCHAGARH_REQUIRE_2FA_BY_DEFAULT === '1'`; applied one-time `twoFactorDefaultOffRepairV3At` migration while preserving subsequent voluntary 2FA opt-ins.
    - Allowed `vendor` users to disable optional 2FA unless `store.roles` (`vendor`) explicitly has `require2fa === true`, and exposed `roleRequire2fa: matchedRole?.require2fa === true` on `GET /api/admin/auth`.
    - Migrated all customer MFA paths (`loginPasswordCustomer`, `completeCustomerMfaLogin`, `changeCustomerPassword`, `startCustomerMfaSetup`, `enableCustomerMfa`, `disableCustomerMfa`) to `tryDecryptTotpBase32Secret`.
  - **Frontend (`two-factor-setup.tsx`, `account-security.tsx`, `admin-erp-client.tsx`, `vendor-client.tsx`, `account-client.tsx`, `customer-auth-modal.tsx`):**
    - Exported and wired `normalizeTotpCodeInput` across all 6 TOTP UI surfaces.
    - Updated `account-security.tsx` to send `credentials: 'include'`, hydrate missing staff `csrfToken` via `GET /api/admin/auth`, and emit `{ totpActive, csrfToken: data.csrfToken }` to `onSecurityChanged`.
    - Updated `vendor-client.tsx` to sync `csrfRef.current` and `sessionStorage` from `onSecurityChanged({ csrfToken })` and derive `mandatory2fa` from server `roleRequire2fa`.
    - Updated `admin-erp-client.tsx` to sync `csrfToken` on security change and render a contextual recovery-email notice whenever `!currentUser.email`.

### 1.3 Supabase Password Reset Link Recovery (`be-sec`, `#56`; `fe-ux`, `#54`)
- **Root Causes:**
  - Supabase recovery links that land on the Site URL `/` (`/#access_token=...&type=recovery` or `/?token_hash=...&type=recovery`) instead of `/reset-password` were not captured or redirected before SPA routing/scrubbing.
  - `buildRecoveryRedirect` appended `?scope=...`, which caused Supabase Redirect URL allowlist mismatches; `ensureMailbox` lacked an `email_exists` (`422`) paginated `listUsers` fallback; and OTP-only customer accounts were not upgraded to password login on email reset.
  - `ResetPasswordPage` risked losing scrubbed recovery parameters on remount and needed an inline recovery request fallback when links expired or arrived in PKCE `code` format.
- **Fixes Implemented:**
  - **Backend (`recovery-gateway.ts`, `password-reset.ts`, `phase4a-service.ts`, `crypto-session.ts`):**
    - Added `isMailboxAlreadyExistsError` (`email_exists`, `422`, regex) + paginated `listUsers` fallback in `ensureMailbox`.
    - Preferred `admin.auth.admin.generateLink({ type: 'recovery' })` → `${origin}/reset-password?token_hash=...&type=recovery` dispatched via `sendRoutedEmail` (Resend/Brevo failover) with fallback to `resetPasswordForEmail`; updated `verifyRecoveryToken` to try `admin.auth.getUser` first.
    - Removed `?scope=` from `buildRecoveryRedirect` (`${appUrl}/reset-password`) and enforced single-use consumed-token tracking for both `accessToken` and `tokenHash`.
    - Added `PANCHABINDU_BOOTSTRAP_ADMIN_EMAIL || PANCHAGARH_BOOTSTRAP_ADMIN_EMAIL` fallback in `findAdminUserByEmail` / `setAdminPasswordByEmail` when `usr-super-admin` has no email, and updated `findPasswordCustomerByEmail` / `resetCustomerPasswordByEmail` to upgrade active `authMethod: 'otp'` customer principals to `'password'` while revoking active sessions.
  - **Frontend (`artifacts/panchabindu/src/lib/recovery-url-state.ts`, `App.tsx`, `pages/reset-password.tsx`):**
    - Created `recovery-url-state.ts` (`captureRecoveryParamsFromLocation`, `readCapturedRecoveryParams`, `hasRecoveryCallback`, `clearCapturedRecoveryParams`) capturing `accessToken`, `tokenHash`, `pkceCode`, `type`, and `linkError` at module load before URL scrubbing.
    - Added immediate `<Redirect to="/reset-password" replace />` + `RecoveryRedirectGuard` in `App.tsx` whenever `hasRecoveryCallback()` is true outside `/reset-password`.
    - Updated `reset-password.tsx` to read captured recovery params, clear on success, scrub `'access_token', 'token_hash', 'code', 'error', 'error_description'` from query/hash, and render inline `<ForgotPasswordForm scope="any" />` (outside the reset `<form>`) on expired/invalid/PKCE links.

### 1.4 Fixed-Taka (`৳`) Vendor Commission Unification (`db-fin`, `#53`; `fe-ux`, `#54`)
- **Root Causes:**
  - Backend defaults (`GLOBAL_DEFAULT_COMMISSION_BP = 1500` / 15%), Product Studio (`Product commission (%) *`), Print Engine Part 3 preview (`%`), PDF Page 2 (`কমিশন (bp)`), and Vendor Portal proposals/history mixed percentage basis-point commissions with fixed Taka margins.
- **Fixes Implemented:**
  - **Backend & Financial PDF (`money.ts` [BE+FE], `product-sync.ts` [BE+FE], `repository.ts` [BE+FE], `phase7-service.ts` [BE+FE], `internal-report-page2.ts`):**
    - Added `computeFixedCommissionPricing` (exact safe-integer `poisha`: `cost + profit = payable`, `payable + margin = salePrice`) and defaulted `globalDefaultCommissionBp = 0` in `buildOrderItemPricingSnapshot`, `product-sync.ts`, and `repository.ts` seed `siteSettings`, making explicit fixed `unitPlatformMarginPoisha` authoritative while keeping statutory 5% VAT, promo discounts, Postgres `0014`/`0015` invariants, and backward-compatible DTO fields (`commissionBp` / `effectiveCommissionBp`) intact.
    - Updated BE `upsertAdminProduct` to accept direct fixed-Taka `platformMarginPoisha` with optional `salePricePoisha` (`salePricePoisha = payablePoisha + platformMarginPoisha`).
    - Added `proposedPlatformMarginPoisha` (with legacy hydration in `readPhase7Store`) and set `proposedCommissionBp = 0` on new/seed proposals in `phase7-service.ts`.
    - Removed the `কমিশন (bp)` row from `internal-report-page2.ts` `drawProductLines` so Page 2 PDF displays platform commission strictly in Taka.
  - **Frontend (`product-commission.ts`, `product-studio-panel.tsx`, `print-engine-panel.tsx`, `commission-history-tab.tsx`, `vendors-hub-panel.tsx`, `vendor-tabs.tsx`):**
    - Added `parseFixedCommissionPoisha` (exact integer `poisha`, ASCII & Bangla digits).
    - Replaced `Product commission (%) *` in `product-studio-panel.tsx` with direct per-variant `3. Platform Commission (৳) *` (`platformMarginBdt`), deriving `platformMarginPoisha = salePricePoisha - payablePoisha` and sending `commissionOverrideBp: null`.
    - Removed `%` display from `print-engine-panel.tsx` Part 3 internal preview and aligned `commission-history-tab.tsx`, `vendors-hub-panel.tsx`, and `vendor-tabs.tsx` copy to fixed Taka (`৳`) margin wording.

### 1.5 Step 1 Porting & Step 3 E2E Verification Harness (`env-devops`, `#51`; `verifier`, `#64`)
- Ported all 48 uncommitted `/admin` audit files from `7c7f273` onto `origin/main` (`932f804`), reconciling 17 overlapping files (plus syncing FE `phase4c-service.ts` mirror with `BREVO_API_KEY`, `HTTP_SMS_GATEWAY_URL`, `HTTP_SMS_API_KEY` English DTOs) while preserving all `origin/main` features (8 system roles, guest customer controls, Brevo/HTTP SMS, dedicated customer invoice PDF, `0015_security_rls_storage_hardening.sql`) alongside all `/admin` audit fixes.
- Created `scripts/src/auth-2fa-reset-commission-e2e.test.mjs` (`built: true`, ESLint 0 errors/0 warnings, `tsc` 0 errors) verifying all 4 production flows end-to-end in real Chromium against the production build.

---

## 2. Complete Verification Matrix (`[EXECUTED]`, 2026-12-22 — `#64`)

### 2.1 Static, Build & Security Scanners
| Command | Exit | Verified Result |
| --- | --- | --- |
| `pnpm run typecheck` | `0` | All 4 packages pass (`libs`, `@workspace/api-server`, `@workspace/panchabindu`, `@workspace/scripts`). |
| `pnpm run lint` | `0` | **0 errors**, `197` warnings. |
| `pnpm run build` | `0` | API + SPA + `stage-dist` clean (`admin-erp-client`: `389.03 kB`, `print-engine-panel`: `239.71 kB`). |
| `pnpm run build:vercel` | `0` | Vercel bundle + SSR template prepared at `artifacts/api-server/dist/index.html`. |
| `pnpm run audit:osv` | `0` | `1,064` lockfile packages scanned, `No issues found`. |
| `pnpm run audit:gitleaks:tree` | `1` | **0 leaks** in any modified file; `1` pre-existing `origin/main` hit (see §4 #1). |

### 2.2 Unit, Contract, Financial, DB, Security & API Suites (`21/24` PASS; `3` upstream drifts)
| Suite | Exit | Counts / Notes |
| --- | --- | --- |
| `pnpm run test:parity` | `0` | `5/5` passed (confirms BE/FE `money.ts` & shared canonical file parity) |
| `pnpm run test:contracts` | `0` | `2/2` UI + `10/10` API/parity passed |
| `pnpm run test:admin:contracts` | `0` | `3/3` passed (`60` bodies verified across `105` server ops / `58` admin routes, `0` parity issues) |
| `pnpm run test:be:regressions` | `0` | `14/14` passed |
| `pnpm run test:fin:regressions` | `0` | `9/9` passed |
| `pnpm run test:fe:regressions` | `0` | `28/28` passed (incl. updated `REG-084` + new `REG-090`) |
| `pnpm run test:qa:regressions` | `0` | `8/8` passed |
| `pnpm run test:db:hardening` | `0` | `1/1` passed |
| `pnpm run test:auth` | `0` | `19/19` passed |
| `pnpm run test:login` | `0` | `6/6` passed (`1/1` file) |
| `pnpm run test:security` | `0` | `18/18` files passed (`phase4a` 17/17, `self-service-security` 2/2, `customer-mfa` 2/2, `vendor-routes` 19/19, etc.) |
| `pnpm run test:admin:abuse` | `0` | `5/5` passed |
| `pnpm run test:catalog:visibility` | `0` | `32/32` + `4/4` passed |
| `pnpm run test:payments:domain` | `0` | `5/5` files passed |
| `pnpm run test:print:v2` | `0` | `35/35` passed (incl. `internal-report-page2` Taka-only commission) |
| `pnpm run test:print:ui` | `0` | `19/19` passed |
| `pnpm run test:print:export` | `0` | `7/7` passed |
| `pnpm run test:orders:api` | `0` | `11/11` passed *(isolated preview `127.0.0.1:3125`)* |
| `pnpm run test:catalog:api` | `0` | `7/7` passed |
| `pnpm run test:vendors` | `0` | `30/30` passed |
| `pnpm run test:vendors:commission` | `0` | `12/12` passed |
| Direct FE/BE unit (`commission-history-tab`, `product-commission`, `money`, `vendor-commission-core`, `product-sync`, `repository`) | `0` | `100%` PASS (`product-sync`/`repository` verified inside isolated `test:audit`) |
| `pnpm run test:audit` | `1` | `25/26` files passed — `1` pre-existing `origin/main` drift (see §4 #2) |
| `pnpm run test:admin:api` (`test:admin:payouts`) | `1` | `32/33` passed — `1` pre-existing `origin/main` drift (see §4 #3) |
| `pnpm run test:analytics` | `1` | `65/68` passed — `1` pre-existing `origin/main` drift (see §4 #4) |

### 2.3 Real-Browser Playwright E2E Suites
| Suite | Exit | Verified Coverage |
| --- | --- | --- |
| **NEW** `scripts/src/auth-2fa-reset-commission-e2e.test.mjs` (`built: true`) | `0` | **5/5 PASS (`60s`, `0` console/page/5xx errors, `0px` overflow)**: (1) `/admin` login + full TOTP 2FA lifecycle (QR `<svg>`, manual Base32 secret, Bangla `০-৯` normalization + `window: 2`, backup codes, logout, re-login with Bangla TOTP, disable); (2) `/vendor` login + optional 2FA + **rotated CSRF continuity** (`POST /api/vendor/support` 2xx right after enabling 2FA) + re-login + disable; (3) `/account` customer register + 2FA (Bangla digits) + logout + `verify_mfa_login` MFA challenge + disable; (4) Supabase `/` recovery callback (`/#access_token=...&type=recovery`) → `/reset-password` redirect + URL scrub + password form + expired-link inline `<ForgotPasswordForm>`; (5) `/admin` Product Studio fixed-Taka `3. Platform Commission (৳) *` (`commissionOverrideBp === null`, `platformMarginPoisha === 15000`, `salePricePoisha === 75000`), Print Engine Part 3 & Vendors Commission History Taka-only check. |
| `pnpm run test:orders:browser` | `0` | `9/9` viewports `overflow=0px`, 5 surfaces + mobile-390 + Axe `0` *(isolated preview `127.0.0.1:3127`)* |
| `pnpm run test:catalog:browser` | `0` | PASS, `0` Axe violations |
| `pnpm run test:vendors:browser` | `0` | PASS, `0` findings |
| `pnpm run test:rbac:browser` | `1` | Pre-existing `origin/main` drift (see §4 #5) |
| `pnpm run test:print:browser` | `1` | Pre-existing `origin/main` drift (see §4 #6) |
| `pnpm run test:admin:panel` | `1` | `0` regressions in Step 1/2 changes; surfaced 3 pre-existing `origin/main` UI polish items (see §4 #7) |

---

## 3. Regression & Security Assessment
- **Zero regressions** introduced across any Step 1 or Step 2 modified file (`0` type errors, `0` ESLint errors, `0` gitleaks hits in modified files, `5/5` new E2E scenarios green against the production build).
- **Backward Compatibility Preserved:** Legacy order lines, historical financial ledgers, statutory 5% VAT calculation, customer promo discounts, and `commissionBp`/`effectiveCommissionBp` DTO fields remain intact without rewriting historical records.

---

## 4. Pre-Existing Upstream `origin/main` Baseline Drifts (Recorded Unaltered)

The 7 items below exist in `origin/main` (`932f804`) independently of this pass and are documented transparently without suppressing checks or altering unrelated tests:

1. **`audit:gitleaks:tree` (`EXIT 1`):** `1` pre-existing `generic-api-key` hit on a synthetic test fixture in `artifacts/api-server/imported/src/lib/notifications/notification-failover.test.ts:542`. (`0` leaks in any file modified on this branch.)
2. **`test:audit` (`25/26` files PASS):** `phase5.test.ts:104` expects `14` SQL migrations, whereas `origin/main` added `supabase/migrations/0015_security_rls_storage_hardening.sql` (15 total).
3. **`test:admin:api` / `test:admin:payouts` (`32/33` PASS):** `admin-vendor-payouts-api.test.mjs:597` concurrent double-reserve test received `[201, 429]` instead of `[201, 400]` because `origin/main`'s rate limiter intercepted the second concurrent request (double reservation is still blocked).
4. **`test:analytics` (`65/68` PASS):** `consent-link-route.test.mjs:105,134,156` received `400` because `origin/main` made `fullName` required on `POST /api/account/orders` (`action: 'register'`, `account/orders/route.ts:59`), which the legacy test payload omits.
5. **`test:rbac:browser` (`EXIT 1`):** `admin-rbac-audit-browser.test.mjs:53` still asserts the legacy 4 system roles while `origin/main` expanded to **8 system roles** (`Admin`, `Customer Support`, `Finance Manager`, `Marketing Manager`, `Order Manager`, `Super Admin`, `Supply & Packaging Manager`, `Vendor / Supplier`).
6. **`test:print:browser` (`EXIT 1`):** `admin-print-engine-audit-browser.mjs:512` timed out waiting for legacy `.print-slips` DOM container after `origin/main` Print Engine v2 changes (all 9 viewports, desktop/mobile geometry, and broken-image self-hide passed prior to line 512).
7. **`test:admin:panel` (`EXIT 1`):** Surfaced 3 `origin/main` UI polish items:
   - `dashboard`: `.dc-brief-day-link` / `.dc-progress-head > strong` `#16834a` contrast (`4.36 < 4.5:1`) and `<select>` height `40px` at `360x800`.
   - `print_engine`: `.text-info` `#4a71e0` contrast (`3.93 < 4.5:1`).
   - `control_center`: `About Us, Gallery (20), Story` button height `40px` at `360x800`.

---

## 5. Pending Manual Operator Actions (`[BLOCKED-AUTH]`)

1. **Git Review, Commit, Push & Production Deployment:** Review `git diff` on `audit/prod-auth-2fa-reset-commission-2026-12-22`, then explicitly authorize commit + push/PR merge into `main` to trigger the Vercel production deployment (`vercel.json` deploys `main` only). Keep `stash@{0}` (`admin-panel-full-7c7f273-backup`) until post-deploy verification succeeds.
2. **Supabase Database Migrations & Runtime State:** Verify `supabase/migrations/0012_print_v2.sql` through `0015_security_rls_storage_hardening.sql` are applied on the production Supabase project, and confirm `vercel.json` production build executes `pnpm run db:initialize-runtime` cleanly (running idempotent TOTP/V3 default-off repair).
3. **Supabase Auth Redirect URLs & Email Templates:** Confirm `https://panchabindu.vercel.app/reset-password` (and any custom production domain `/reset-password`) is listed in Supabase Auth → URL Configuration → **Redirect URLs**, and verify Reset Password template compatibility (and that Resend/Brevo keys + verified sender domains are present in Credential Vault / Vercel env for direct recovery dispatch).
4. **Vercel Environment Variables:** Confirm `CREDENTIALS_ENCRYPTION_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, optional `PANCHABINDU_BOOTSTRAP_ADMIN_PASSWORD` / `PANCHABINDU_BOOTSTRAP_ADMIN_EMAIL` (for break-glass recovery), and `PANCHABINDU_REQUIRE_2FA_BY_DEFAULT` (leave unset/0 for optional-by-default 2FA) are configured accurately in Vercel Production.
5. **Post-Deploy Live Smoke Check:** After deploying to `https://panchabindu.vercel.app`, verify live admin login, optional 2FA enable/disable with Bangla/ASCII digits, a real password-reset email round-trip, and creating/editing a Product Studio item with fixed-Taka `৳` commission.
