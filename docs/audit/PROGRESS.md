# Audit Progress

## Production Auth, Universal 2FA, Password Reset & Fixed-Taka Commission Pass — 2026-12-22

- **Branch / Base HEAD:** `audit/prod-auth-2fa-reset-commission-2026-12-22` (based on `origin/main` `932f804`; zero commits, merges, pushes, or deploys; `stash@{0}` `admin-panel-full-7c7f273-backup` preserved).
- **Fixes Landed & Verified:**
  - **Workspace Alignment (`env-devops`, `#51`):** Ported all 48 prior `/admin` audit files from `7c7f273` onto `origin/main` (`932f804`), reconciling 17 overlapping files + FE `phase4c-service.ts` mirror while preserving all `origin/main` features (8 system roles, guest customer controls, Brevo/HTTP SMS, dedicated customer invoice PDF, `0015_security_rls_storage_hardening.sql`) and all `/admin` audit fixes.
  - **Backend Auth, Universal 2FA & Password Reset (`be-sec`, `#56`, `#58`):** Added non-throwing `tryDecryptSecretAtRest`/`tryDecryptTotpBase32Secret`, constant-time SHA-256 bootstrap break-glass recovery, `twoFactorDefaultOffRepairV3At` default-off migration, Bangla `০-৯` `normalizeTotpInput` + `window: 2` (±60s) drift tolerance, optional vendor 2FA (`roleRequire2fa` on `GET /api/admin/auth`), `DATABASE_COMMIT_FAILED` error logging, `initialize-production-runtime.mjs` idempotent TOTP/V3 repair, Supabase `generateLink` → Resend/Brevo failover recovery dispatch, `?scope=` removal from `buildRecoveryRedirect`, single-use `accessToken`/`tokenHash` tracking, and OTP-to-password customer upgrade.
  - **Frontend Universal 2FA, Reset Landing & Fixed-Taka UI (`fe-ux`, `#54`):** Added remount-safe `recovery-url-state.ts` + `/` recovery callback redirect to `/reset-password` + inline `<ForgotPasswordForm scope="any" />` fallback; wired `normalizeTotpCodeInput` across all 6 TOTP surfaces + rotated CSRF continuity in `AccountSecurity`/`VendorClient`/`AdminErpClient`; replaced Product Studio `%` commission with fixed-Taka `3. Platform Commission (৳) *` (`commissionOverrideBp: null`) and aligned Print Engine Part 3 & Vendor Portal copy to fixed Taka.
  - **Fixed-Taka Backend Math & Financial PDF (`db-fin`, `#53`):** Added `computeFixedCommissionPricing` (exact integer `poisha`, BE/FE `money.ts` parity), defaulted `GLOBAL_DEFAULT_COMMISSION_BP` / `globalDefaultCommissionBp` to `0`, enabled direct `platformMarginPoisha` in `upsertAdminProduct`, added `proposedPlatformMarginPoisha` in `phase7-service.ts`, and removed `কমিশন (bp)` from `internal-report-page2.ts` PDF Page 2.
  - **E2E Verification (`verifier`, `#64`):** Added `scripts/src/auth-2fa-reset-commission-e2e.test.mjs` (`built: true`) passing **5/5** scenarios (`0` console/page/5xx errors, `0px` overflow).
- **Verification:** `typecheck` (4/4), `lint` (0 errors / 197 warnings), `build` (`admin-erp-client` `389.03 kB`, `print-engine-panel` `239.71 kB`), `build:vercel`, `audit:osv` (0 issues), `21/24` unit/API/contract suites PASS, `5/5` new production-build Playwright E2E + `test:orders:browser`, `test:catalog:browser`, `test:vendors:browser` PASS. Seven pre-existing upstream `origin/main` baseline drifts (`gitleaks` test fixture in `notification-failover.test.ts:542`, `phase5.test.ts:104`, `admin-vendor-payouts-api.test.mjs:597`, `consent-link-route.test.mjs`, `admin-rbac-audit-browser.test.mjs:53`, `admin-print-engine-audit-browser.mjs:512`, `test:admin:panel` 3 UI polish items) are recorded transparently in [`pages/auth-2fa-reset-commission-report.md`](pages/auth-2fa-reset-commission-report.md).
- **Pending Manual User / Operator Actions (`[BLOCKED-AUTH]`):**
  1. Authorize commit + push/merge of `audit/prod-auth-2fa-reset-commission-2026-12-22` into `main` to deploy on Vercel (`main`-only deploy policy).
  2. Verify Supabase SQL migrations (`0012`–`0015`) are applied in production and `db:initialize-runtime` succeeds during Vercel production build.
  3. Confirm Supabase Auth **Redirect URLs** include `https://panchabindu.vercel.app/reset-password` (and any custom production domain) and Vercel/Vault env keys (`CREDENTIALS_ENCRYPTION_KEY`, `SUPABASE_*`, Resend/Brevo, optional bootstrap recovery vars) are properly set.

## Full Admin Panel (`/admin`) Audit, Hardening & Multi-Browser Verification — 2026-12-22

- **Branch / Base HEAD:** `audit/admin-panel-full-2026-12-22` (base `7c7f273`; zero commits, merges, or pushes).
- **Fixes Landed & Verified:**
  - **Security (`be-sec`):** Fixed `ADMIN-SEC-01` (`scrypt$` dummy hash timing oracle), `ADMIN-SEC-02` (Smart Order multi-line discount/margin & pending bKash alignment), `ADMIN-SEC-03` (blocked nested Nagad/Rocket in `create_smart_order` + enforced `session.roleSlug === actor.roleSlug` on `/api/admin/workspace` & `/api/admin/vendor-commissions`).
  - **Finance & Backend i18n (`db-fin`):** Fixed `ADMIN-FIN-01`/`REG-008` (Print Slip Part 3 exact integer margin-capped discount parity) and `ADMIN-I18N-BE`/`REG-088` (Control Center Vault & Cron English DTOs + legacy store hydration).
  - **Frontend, Settings, WCAG 2.2 AA & Perf (`fe-ux`):** Centralized Resend key to Credential Vault & truthful manifest export in Control Center, removed dead notification drawer (`REG-089`), lazy-split `OrderPrintPreviewSheet` (`REG-060`: `admin-erp-client` `596,341 B` → `374,583 B`, `-37.2%`; `print-engine-panel` `66 B` → `210,973 B`), labeled all 28 `role="region"` containers, added keyboard rows, fixed `messaging_hub/Logs` contrast, upgraded all mobile `<44px` touch targets, fixed `laptop-1024` `sr-only` overflow (`0px`), added canonical `ReturnFaultType` labels (`REG-009`), and implemented live NDJSON bulk PDF progress streaming (`REG-077`).
  - **Verification Harness (`env-devops`):** Upgraded `test:admin:panel` to self-contained strict-auth disposable server covering 9 viewports, 200% zoom reflow (`640x400 @ 2x DPR`), EN/BN bilingual rendering, Axe + mobile `360x800` on all 15 tabs + sub-tabs, and 3-browser (Chromium/Firefox/WebKit) smoke; updated `admin-contract-parity.test.mjs` floor (`>= 55`) and `admin-orders-audit-browser.mjs` CSV button locator.
- **Verification:** **40/40 gates PASS** (`typecheck`, `lint` 0 errors / 189 warnings, `build`, `build:vercel`, `audit:gitleaks:tree` 0 leaks, `audit:osv` 0 issues, `25/25` unit/contract/financial/DB/security/API suites, `9/9` browser suites).
- **Remaining / `[BLOCKED-AUTH]`:** Live production Supabase (`0012`–`0014`), Vercel env, GitHub Actions secrets/vars (`REG-024`, `REG-030`, `REG-063`), historical bank/MFS/courier statement reconciliation, and deferred non-critical backlog (`REG-031`, `REG-034`, `REG-054`, `REG-057`, `REG-079`, `REG-085`). Reports: [`pages/admin-panel-full-report.md`](pages/admin-panel-full-report.md), [`pages/admin-panel-full-inventory.md`](pages/admin-panel-full-inventory.md), [`pages/admin-panel-full-threats.md`](pages/admin-panel-full-threats.md).

## Full-System 6-Agent Audit & Wave 1 Repairs — 2026-12-15

- **Branch / Merged Code HEAD:** `panchabindu_full_system_audit` @ `2f01c8af3d3a0ea85c793cd531d81a6a929f260d` (baseline `3b96763`; Phase 3 `495cf50` + Phase 4 P2 wave).
- **Results:** 91 unique findings consolidated (`2 P0`, `28 P1`, `45 P2`, `16 P3`). Fixed and independently verified **65 issues** (`2/2 P0`, `27/28 P1`, `36/45 P2`), with 1 partial (`REG-024` remote GH secrets `[BLOCKED-AUTH]`), 23 deferred backlog (`8 P2`, `15 P3`), and 2 `[BLOCKED]` (`REG-030`, `REG-063`).
- **Verification:** **51/51 Phase 3 + 27/27 Phase 4 integrated suites PASS** (`typecheck`, `lint`, `build`, `build:vercel`, `audit:gitleaks:tree` 0 leaks, `test:parity`, `test:contracts`, all 5 audit regression suites: `fin` 7/7, `be` 11/11, `fe` 21/21, `db` 1/1 PGlite, `qa` 7/7, `test:audit` 26/26, `test:security` 17/17, and 6/6 browser suites).
- **Verdict:** **Release candidate ready for staging / NOT production-certified** (live Supabase `0012`/`0013`/`0014`, 6 GitHub secrets/vars, and historical bank/MFS/courier reconciliation remain `[BLOCKED-AUTH]`). Reports: [`a-o-audit-2026-12-15.md`](a-o-audit-2026-12-15.md), [`release-candidate-2026-12-15.md`](release-candidate-2026-12-15.md), [`MASTER-REGISTRY.md`](swarm-2026-12-15/MASTER-REGISTRY.md).

## Admin operations desk — 2026-12-13

The Admin landing page now shows active queues, a clickable seven-day order chart, and authorized follow-ups in place of duplicated workspaces. [Navigation and local verification](pages/admin-operations-desk-2026-12-13.md). Product Studio staging checks and vendor reconciliation remain separate.

## Product Studio commerce — 2026-12-13

Local Product Studio update: grouped sales units, regular/offer pricing, optional variant attributes, separate overview and catalog tabs, and a unified product-linked moderation queue. Authenticated fixture results, compatibility decisions, and staging checks are in the [Product Studio report](pages/product-studio-commerce-2026-12-13.md). The Vendors production handoff below remains open.

- **Current Phase**: Vendors fixed unit fee, escrow release, and payout accounting, December 13, 2026. Local implementation and disposable verification complete. [Vendor audit evidence](pages/vendors-fixed-fee-escrow-2026-12-13.md).
- **Active Branch**: `audit/vendors-fixed-fee-escrow-2026-12-13`. Inherited Dashboard, Finance, RBAC and other working-tree changes preserved. No commit, push, deployment, migration, or real transfer.
- **Verification**: Typecheck and diff check passed; payout HTTP 13/13, vendor UI/helpers 29/29, commission 12/12, admin contract parity 3/3, isolated audit 26/26 files, and payments domain 5/5 files. Admin Vendors Chromium at 1280 and 360 px and the vendor portal browser matrix passed.
- **Remaining**: Production reconciliation still needs authorized bank, MFS and courier statements and scrutiny of historical payout holds, refunds and reversals. No production or multi-instance database verification. The independent [RBAC](pages/users-rbac-security-matrix-2026-12-13.md), [Finance](pages/finance-money-map-vat-promo-2026-12-13.md) and [Dashboard](pages/operations-finance-dashboard-2026-12-13.md) handoffs are preserved.

## Connected Print Engine + Courier 360 (2026-12-12)

Locally implemented and fixture-verified on `audit/print-courier-2026-12-12`; no production/deployment verification or commit. [Evidence](pages/print-courier-2026-12-12.md). The old M4 QUEUED status is superseded for that local scope only.
## Messaging/courier/auth follow-up (2026-12-11)

Mobile app handoff, explicit SIM recipient-consent evidence, customer-inbox compose navigation, post-persist full-order SMS enqueue and disabled-by-default courier-sync UI corrected in the local working tree. Authenticated disposable HTTP verifies vendor/staff password and role endpoints; live provider delivery and courier auto-sync remain **NOT INTEGRATED**. Historical payout-hold reconciliation still blocked on ledger/bank evidence. Details: `pages/messaging-courier-auth-recheck-2026-12-11.md`. No deployment or real SMS.

## বর্তমান handoff — Vendor/payout focused recheck (2026-12-11)

Branch `audit/preview-auth-default-2026-12-10`-এ isolated JSON fixture-এ চারটি নিশ্চিত payout defect (fee>amount, duplicate TrxID, legacy rejected payout পুনঃreject, bulk partial commit) সংশোধন ও regression-test করা হয়েছে। Admin vendor/payout API, security ১৭/১৭ files, payments ৫/৫ files, vendor/browser ও authenticated Vendors-only desktop/mobile smoke PASS; production database/provider যাচাই হয়নি। Unreconciled payout-hold KPI এবং standalone preview-dependent test-এর `ECONNREFUSED` সহ বিস্তারিত: `pages/vendor-payout-focused-recheck-2026-12-11.md`। নিচের সব branch/date historical।

## Current handoff — Admin full test-and-fix (2026-12-10)

Branch `audit/admin-full-test-fix-2026-12-10`. `/admin` was exercised end to end (14 tabs + 40 sub-tabs, every admin HTTP route) and every confirmed defect was fixed: 12 app defects (AD-01…AD-12) plus the four browser audits, which had drifted away from the UI and were hiding them. Final state: typecheck 0 errors, lint 0 errors / 188 pre-existing warnings, unit/contract/API/isolated suites all exit 0, `test:orders:browser`, `test:print:browser`, `test:catalog:browser`, `test:vendors:browser`, `test:admin:panel` PASS, new `test:admin:contracts` + `test:admin:api` PASS. Report and limitations: `pages/admin-full-test-fix-2026-12-10.md`. Not done / out of scope: storefront `test:home:browser` (already red), CI run on Node 22.x, dark-mode contrast.

## Current handoff — Print Engine (2026-12-09)

Active branch `arena/8df9a2f8-panchabindu`. P0 invoice phone-claim and P1 missing durable transaction context fixed and covered by isolated tests. Current verification and blockers: `pages/print-engine-report.md`; inventory and threats are in the adjacent `print-engine-inventory.md` and `print-engine-threats.md`. Browser binary, physical scanning, staging migration and durable jobs remain outstanding. No production change or deployment was performed. Older branch/status references below are historical.

- **Current Phase**: 4-Screen Re-Audit, Threat Research, Root-Cause Fix & Verification (`orders_grid`, `smart_order_entry`, `courier_360`, `print_engine`) on branch `audit/4-screens-2026-12-01` (building on 2026-11-30 Full Admin ERP audit).
- **Active Branch**: `audit/4-screens-2026-12-01` (`main` untouched).

## 4-Screen Re-Audit Progress (2026-12-01 — `audit/4-screens-2026-12-01`)

| Milestone | Scope | Status | Evidence |
| --- | --- | --- | --- |
| **M1** | Audit branch (`audit/4-screens-2026-12-01`), `.env` safety gate, pinned toolchain installs (`knip@6.49.0`, `madge@8.0.0`, `@lhci/cli@0.16.1`, `.venv` `semgrep==1.187.0` + `schemathesis==4.34.4`), `knip.json`, `audit:*` scripts, and global baseline scans | **DONE (`[EXECUTED]`)** | `docs/audit/01-toolchain.md` § 1B, `docs/audit/00-system-map.md` § 1.1 |
| **M2** | Screen 1: `02. ORDERS — Orders Grid & Verification` (`orders_grid`) | **DONE (`[EXECUTED]`)** | `docs/audit/pages/orders-grid-threats.md`, `docs/audit/pages/orders-grid-2026-12-05.md` (`b1c1b77`) |
| **M3** | Screen 2: `02. ORDERS — Smart Order Entry` (`smart_order_entry`) | **DONE (`[EXECUTED]`)** | `docs/audit/pages/smart-order-entry-threats.md`, `docs/audit/pages/smart-order-entry-2026-12-05.md` (`d318764`) |
| **M4** | Screen 3: `06. COURIER — Courier 360, Manifest & Rates` (`courier_360`) | **QUEUED** | — |
| **M5** | Screen 4: `10. PRINT & INVOICE — Print Engine & Invoice Studio` (`print_engine`) | **DONE (`[EXECUTED]`)** | `docs/audit/pages/admin-print-engine-threats.md`, `docs/audit/pages/print-engine-2026-12-05.md` |
| **M6** | Final Whole-Project Verification, Shared-Consumer Re-Test & Reconciliation | **PLANNED** | — |

## Full Admin ERP Carryover (2026-11-30 — `audit/admin-panel-full-2026-11-30`)

- **Prior Phase**: Full Admin ERP (`/admin` A-to-Z Audit, Security Research & Root-Cause Auto-Fix) completed on branch `audit/admin-panel-full-2026-11-30`.
- **Resolved Carryover Findings**:
  - `AUTH-01`: Removed remaining `bg_admin_session_token` sessionStorage reads/writes from `admin-erp-client.tsx`.
  - `CRM-01` / `CRM-02`: Enforced fraud blacklist across `createStorefrontOrder`, `updateFullOrderDetails`, and `recoverAbandonedCartToOrder`; aligned UI `fraudScore`.
  - `MSG-01` / `MSG-02`: Removed silent `orders[0]` / `templates[0]` fallbacks in `renderOrderMessagePreview`.
  - `OG-01` / `OG-02`: Added duplicate active tracking guard & placeholder tracking rejection in `phase4a-service.ts`, `phase4b-service.ts`, and `order-management.ts`.
  - `CR-01` / `CR-02` / `CR-03`: Fixed Courier 360 Net Receivable label, parcel pluralization, and dead props.
  - `FIN-01` / `FIN-02` / `FIN-03` & `PHASE5-01`: Fixed Finance spacing, localized enum/CPO labels, `Phase5ReadinessPanel` blank load & `'12/12'` badge.
  - `VP-01` / `VP-02` / `VEN-01` & `PRIV-CSRF-01` / `ANALYTICS-01` / `DIAG-01`: Masked payout account numbers in request DTOs, whitelisted 15 onboarding keys, removed unused `resetVendorControls` param, hardened `/api/admin/{customer-privacy,analytics,vendors,vendor-payouts}` and `/api/diagnostics`.
  - `LINT-A11Y-MOBILE-DEAD`: Eliminated all ESLint errors/warnings across admin/security files, replaced `window.confirm`/`prompt`, fixed mobile `16px` inputs & `44px` tap targets, lazy-loaded `/admin` & `/vendor`, suppressed `ConsentBanner` inside portals, and deleted 5 unused legacy admin panel files.
  - `AXE-WCAG-MOBILE-2`: Boosted `--color-info` (`#1D4ED8`) contrast (`>=4.5:1`), removed `opacity-80` contrast issue & nested scroll traps, wired accessible `<label>`/`aria-label` attributes, and fixed `diagnostics.ts` clean `413` drain without TCP RST.
- **Full Report**: `docs/audit/pages/admin-full-audit-2026-11-30.md`.

## AUTH-01 & Control Center Resolution State (2026-11-30)

- **Resolved on `audit/admin-panel-full-2026-11-30`:** Both `AUTH-01` (all `bg_admin_session_token` reads/writes removed from `admin-erp-client.tsx`) and `CONTROL-CENTER-01` / `VEN-01` (`resetVendorControls` dead param removed, all 17 Admin ERP tabs + modals Playwright/Axe/responsive tested and verified) are closed `[EXECUTED]`.
- Remaining historical items below predate `audit/admin-panel-full-2026-11-30` (`account-client.tsx` redesign and `checkout` responsive pass remain pending separate page audits).

## Storefront shared pages pass (prior branch)

| Page | File | Fixes | Status |
|---|---|---|---|
| Loading | `pages/loading.tsx` | hardcoded hex → semantic tokens (LOAD-01) | COMMITTED `3a0e446` |
| 404 | `pages/not-found.tsx` | hardcoded palette → tokens, locale-aware, 44px CTA (NF-01) | COMMITTED `3aaee02`+`dc0e176` |
| Error | `pages/error-page.tsx` | locale-aware text (ERR-01) | COMMITTED `3aaee02` |

## Completed Pages
1. `/` — Homepage (`audit/home-2026-11-21`)
2. `/admin` — Orders Grid & 4 Attached Sheets (`audit/admin-orders-2026-11-21`)
3. `/` — Print Engine & Invoice Studio (`audit/admin-print-engine-2026-11-21`)
4. `/admin` — Product & Category Studio (`audit/admin-product-studio-2026-11-21`)
5. `/admin` — Vendors & Payouts money-core security trace (`audit/admin-panel-2026-11-24`, `[TRACED]`) — doc: `modules/vendors-payouts-security-trace-2026-11-24.md`
6. Storefront shared pages (loading/404/error) + AUTH-01 frontend cleanup phase 1 (`audit/account-2026-11-24`)
7. `/admin` — **Full Admin ERP (all 17 tabs, sheets, modals, auth & APIs)** (`audit/admin-panel-full-2026-11-30`) — doc: `pages/admin-full-audit-2026-11-30.md` (**DONE** `[EXECUTED]`)
8. `/admin` — **Orders Grid & Verification (`orders_grid`) + 4 Sheets & Message Studio** (`audit/4-screens-2026-12-01`) — docs: `pages/orders-grid-threats.md`, `pages/orders-grid-2026-12-05.md` (**DONE** `[EXECUTED]`)
9. `/admin` — **Smart Order Entry (`smart_order_entry`)** (`audit/4-screens-2026-12-01`) — docs: `pages/smart-order-entry-threats.md`, `pages/smart-order-entry-2026-12-05.md` (**DONE** `[EXECUTED]`)
10. `/vendor` — **Vendor Portal (7 tabs, Login/2FA, Payout drawer, Support, KYC)** (`audit/vendor-portal-2026-12-05`) — docs: `pages/vendor-portal-threats.md`, `pages/vendor-portal-2026-12-05.md` (**DONE** `[EXECUTED]`)
11. `/admin` — **Print Engine & Invoice Studio (`print_engine`) + `OrderPrintPreviewSheet` + `/api/print/:orderNo`** (`audit/print-engine-2026-12-05`) — docs: `pages/admin-print-engine-threats.md`, `pages/print-engine-2026-12-05.md` (**DONE** `[EXECUTED]`)
12. `/admin` — **Product & Category Studio (`product_studio`) + `CatalogImportPanel` + `/api/catalog/import` + `/api/media`** (`audit/product-studio-2026-12-05`) — docs: `pages/admin-product-studio-threats.md`, `pages/admin-product-studio-recheck-2026-11-24.md`, `pages/product-studio-2026-12-05.md` (**DONE** `[EXECUTED]`)
13. `/admin` — **Admin Consolidation & Upgrade (`dashboard`, `sync_health`, `finance_product360`, `crm_contacts`)** (`audit/admin-consolidation-2026-12-05`) — doc: `pages/admin-consolidation-2026-12-05.md` (**DONE** `[EXECUTED]`)

## Open findings
- **CONTROL-CENTER-01**: **RESOLVED (`audit/admin-panel-full-2026-11-30`)** (`admin-full-panel-audit-browser.mjs` + `admin-auth-csrf-abuse.test.mjs` + `gitleaks` + `pnpm audit` executed).
- **AUTH-01**: **RESOLVED (`audit/admin-panel-full-2026-11-30`)** (`admin-erp-client.tsx` sessionStorage cleanup completed & tested).
- **VEN-01**: **RESOLVED (`audit/admin-panel-full-2026-11-30`)** (`resetVendorControls` dead param removed).
- **ACCT-BLOCK (P1, out-of-scope `/account`)**: `account-client.tsx` redesign deferred to `/account` page audit.
- **STOREFRONT-HOME-A11Y (P2, out-of-scope `/`)**: Pre-existing `test:home:browser` findings on `/` (`844x390` landscape 40px lang button, `.text-ink/65` contrast, `label-content-name-mismatch`) logged in `docs/audit/LEDGER.md`.

## Next
1. Audit remaining out-of-scope pages (`/account`, `/checkout`, `/vendor`) when requested by the user.
