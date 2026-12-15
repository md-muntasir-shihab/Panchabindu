# Panchabindu Release Candidate Package — 2026-12-15

- **Source Branch:** `panchabindu_full_system_audit`
- **Target Branch:** `main` (baseline `3b967630e9cc9bd3c7bdf18b370e81bb046e9337`)
- **Verified Merged Code HEAD:** `2f01c8af3d3a0ea85c793cd531d81a6a929f260d`
- **Verdict:** **RELEASE CANDIDATE READY FOR STAGING & OPERATOR CUTOVER** *(NOT production-certified until the `[BLOCKED-AUTH]` operator actions below are executed and verified against live Supabase & GitHub Actions)*
- **Final Issue Disposition (91 Unique Issues):** **65 `fixed-verified`** (`2/2 P0`, `27/28 P1`, `36/45 P2`) | **1 `partial`** (`REG-024` — code fixed, remote GH secrets `[BLOCKED-AUTH]`) | **23 `confirmed` backlog** (8 deferred non-critical P2 + 15 P3) | **2 `blocked`** (`REG-030` live prod Supabase, `REG-063` remote `gh` Actions)

---

## 1. Release-Candidate Checklist

### A. Pre-Merge (Local / CI — Complete `[EXECUTED]`)
- [x] **Zero merge conflicts** across all 5 worker branches (Phase 2 Wave 1 + Phase 4 P2 wave) on `panchabindu_full_system_audit`.
- [x] **Repo-wide gates PASS on `2f01c8a` (Node `v22.20.0`, pnpm `10.34.9`):** `typecheck` (4/4), `lint` (0 errors), `build`, `build:vercel`, `audit:gitleaks:tree` (0 leaks / 14.08 MB), `test:parity` (5/5), `test:contracts` (10/10), `test:vercel:routes` (6/6), `test:vercel:bundle` (5/5), `test:uptime` (6/6).
- [x] **All 5 new audit regression suites PASS:** `test:fin:regressions` (7/7), `test:be:regressions` (11/11), `test:fe:regressions` (21/21), `test:db:hardening` (1/1 PGlite), `test:qa:regressions` (7/7).
- [x] **All core & browser suites PASS:** `test:audit` (26/26), `test:security` (17/17 files), `test:auth` (15/15), `test:login` (6/6), `test:admin:gate` (9/9), `test:admin:payouts` (13/13), `test:vendors:commission` (12/12), `test:courier:reconciliation` (4/4), `test:courier:fees` (6/6), `test:finance` (11/11), `test:finance:domain` (8/8), `test:vendors` (29/29), `test:rbac:ui`, `customer-invoice-access.test.ts` (3/3 Windows), and all 6 browser suites (`rbac`, `dashboard`, `finance`, `executive`, `vendors`, `print:courier:browser`).
- [x] **Zero historical financial records rewritten**; Nagad/Rocket remain excluded from accounting; unverified courier integrations remain fail-closed (`503 NOT_INTEGRATED`).

### B. Staging Verification (Before Production Cutover)
- [ ] Open PR `panchabindu_full_system_audit` → `main` and confirm GitHub Actions `CI` workflow is 100% green on Ubuntu/Node 22.
- [ ] Apply `0012_print_snapshot_archive.sql`, `0013_future_public_objects_least_privilege.sql`, and `0014_audit_hardening.sql` to a staging Supabase instance; confirm zero errors.
- [ ] Verify staging `erp_commit_runtime_state` latency (<50 ms for unchanged-doc commits) and test an admin login, manual bKash approval/rejection, vendor payout request, and PDF bulk print.
- [ ] Run `pnpm run audit:lhci` against staging build to capture post-merge Lighthouse metrics.

### C. Production Cutover (`[BLOCKED-AUTH]` — Operator Only)
- [ ] Trigger an encrypted `pg_dump` backup (`backup.yml` or manual `pg_dump | age`) and verify archive header before touching production DB.
- [ ] Apply any unapplied migrations (`0012`, `0013`, `0014_audit_hardening.sql`) in order **before** deploying the API bundle.
- [ ] Merge PR to `main` (triggers Vercel production deploy per `vercel.json`).
- [ ] Run read-only post-deploy smoke checks (`/api/health`, `/api/healthz`, `/api/diagnostics`, `/api/admin/system-health` as `super_admin`).

### D. Rollback Plan
- **Application rollback:** Instant rollback to previous Vercel deployment (`3b96763`) or `git revert` of the merge commit on `main`.
- **Database rollback (if `0014_audit_hardening.sql` causes unexpected rejection):** Re-apply `erp_validate_runtime_values`, `erp_validate_runtime_documents`, and `erp_commit_runtime_state` function definitions from `0009_runtime_transactions_and_access.sql` (non-destructive; `0014` drops no tables or columns and mutates no historical financial records).

---

## 2. Detailed PR Summary (`panchabindu_full_system_audit` → `main`)

### Summary
Full 6-agent security, financial, database, backend, frontend, and QA/DevOps audit and remediation closing **65 confirmed defects** (100% of P0s, 96.4% of P1s + 1 operational P1 code-fixed, 80.0% of P2s) with **5 new automated regression suites** (`47` new test cases) and **0 regressions** across all 51 integrated suites.

### Changes by Domain
1. **Financial & Accounting (`@finance` — `f2c8a73`, `a0b242e`, `1fae27c`, `a90f607`):**
   - **P0 `REG-035`:** Locked terminal bKash states (`rejected`/`reversed`) against reopening to `under_review`/`approved` and enforced global cross-order `findDuplicateBkashTrxId` on approval (`manual-bkash-review.ts`).
   - **P0 `REG-036`:** Fixed `createLedgerReversalRequest`/`resolveLedgerReversalRequest` (`phase7-service.ts`) to preserve signed effective balances, target original `escrowBucket`, block `PAYOUT_*` & duplicate pending reversals, enforce case-insensitive maker-checker + `{ enforceReplayGuard: true }`, and read `adminStore` after TOTP verification (preventing backup-code resurrection).
   - **P1/P2 (`REG-001..007`, `010..016`, `038`, `039`, `044`, `046`):** Dynamic Dhaka `YYYY-MM` GL period + operational GL wiring (`phase4-general-ledger-engine.ts`), orphaned `PAYOUT_HOLD` / unreleased-rejection anomaly detection (`executive-reconciliation.ts`, `vendor-financial-core.ts`), global cross-vendor `paymentTrxId` dedupe (`phase4b-service.ts`, `vendor-admin-service.ts`), `parseTakaStringToPoisha` & fail-closed rollback on bulk imports, fixed `estimatedOwnLiquidCashPoisha` & integer P&L without float `*0.78` (`phase4c-service.ts`), Courier 360 partial-remittance/`manual`/`packed` fixes, manual remittance closed-order & over-remittance guards, refund maker-checker & returned-COD eligibility, `payoutId`-isolated holds in both mirrored `money.ts` copies, `receiveConsignmentStockWithQc` audit persistence, fault-free return commission preservation (`vendor-commission-core.ts`), delivered-only Channel ROAS/CPO, FIFO courier fee allocation, and `admin/vendor-commissions` RBAC parity.
2. **Database & Runtime Persistence (`@database` — `d4e5a1f`, `ad168a5`, `87fa917`, `5495a67`):**
   - Added forward migration **`0014_audit_hardening.sql`**: changed-document-only validation, skip `analyticsEvents` recursion, O(N) `EXCEPT ALL` immutability checks incl. `courierRemittanceLedger`, `stockAvailable = stockOnHand - stockReserved` invariant, metro thana & `NULL` URL normalization, tightened relational RLS & `require_2fa_override`, pinned `fn_set_updated_at()` `search_path` + `REVOKE ALL FROM PUBLIC`.
   - Guarded `0011_geo_thana_expansion.sql` on fresh unseeded DBs & fixed `seed.sql` (`REG-022`); added bounded jittered conflict retry + `DATABASE_READ_FAILED` split in `runtime-persistence.ts` (`REG-020`, `REG-028`); aligned `backend-route.ts` body caps & `verify_mfa_login` emergency-stop allowlist (`REG-045`, `REG-052`); added SHA-256 checksums to `json-to-supabase-migrator.ts` (`REG-026`); added PGlite suite `scripts/src/db-audit-hardening.test.mjs`.
3. **Backend API & Security (`@backend` — `41be2ee`, `05505b8`, `f488d73`, `fc6261c`, `c91d337`, `b22c2aa`, `50e53cf`):**
   - HTTP-layer bKash resurrection/TrxID defense-in-depth & `super_admin` gate on `courierAccountsSummary` (`admin/workspace/route.ts`); blocked post-ship/delivered edits in `updateFullOrderDetails` (`phase4a-service.ts`); preserved `supplierProfitPoisha` & SKU price-freeze in `vendorUpsertProduct` (`vendor-workspace-service.ts`); single-use password-recovery token + GoTrue `signOut` (`password-reset.ts`, `recovery-gateway.ts`); 10-doc backup snapshot & real `upazilaId` (`phase6-service.ts`); uniform constant-time admin login (`REG-043`); customer 2FA `change_password` TOTP + MFA login attempt lockout (`REG-047`); persisted return reasons & cancellation `totalSoldCount`/reservation cleanup (`REG-048`); real managed bucket names in `system-health` (`REG-051`); integer-poisha parsing in MFS/CSV routes (`REG-018`); KYC dynamic MIME (`REG-029`), 413 cap (`imported.ts`), `timingSafeEqual` cron/CSRF (`REG-049`), safe `decodeURIComponent` (`REG-050`), `0014` manifest parity, Windows CWD fix (`customer-invoice-access.test.ts`), and `phase6-catalog-facets.ts` parity mirror.
4. **Frontend & UI/UX (`@frontend` — `e05c4cb`, `3e92f1b`, `7ec83fa`, `450f960`, `81e1eb2`):**
   - Unnested `ForgotPasswordForm` (`REG-064`), `isSafeProofHref()` on 5 admin proof links (`REG-065`), full Vendor & Customer logout cleanup (`REG-066`, `REG-067`), exact integer-poisha `money-input.ts` across OrderDetailsSheet, Checkout & all admin courier/payout parsers (`REG-068`, `REG-070`, `REG-018`), Control Center `catch` & decimal `freeDeliveryTaka` (`REG-069`), Checkout Summary parity (`REG-071`), Vendor `OrdersTab` hook order (`REG-072`), truthful Cash Received & Courier Receivables labels (`REG-011`, `REG-017`), Finance/Vendors escrow & clawback parity (`REG-073`, `REG-074`), Bulk CSV ops access (`REG-075`), mobile nav Vendors role gate (`REG-076`), `freeDeliveryThresholdPoisha <= 0` disabled (`REG-078`), Vendor onboarding pre-fill submit (`REG-080`), ProductEditor per-`variantId` price lock (`REG-081`), CommissionHistory server totals (`REG-082`), Category dynamic budget/facets/search click (`REG-083`), reset-password query strip (`REG-084`), `0014` manifest parity.
5. **QA & DevOps (`@qa-devops` — `5410f65`, `17c6985`, `94e3f47`, `9daabee`, `73f6ccf`):**
   - Scrubbed demo data & corrupt geo FKs from `runtime-state-seed.json` + `SUPABASE_URL` fallback (`REG-023`), fail-closed `backup.yml` on missing scheduled secrets (`REG-024`), fixed `generate-bd-geo.mjs` (`REG-022`), switched `ci.yml`/`package.json` to `pnpm --filter` + `packageManager` (`REG-055`), tightened `.gitleaks.toml` (`REG-058`), fixed `print-courier-audit-browser.mjs`, `sandbox-smoke.mjs`, `lighthouserc.json`, `scripts/tsconfig.json`, and registered all 5 new audit regression scripts (`REG-059`).

---

## 3. Prioritized Deferred P2 Backlog (8 Non-Critical Items)

| ID | Aliases | Area | Owner | Rationale for Deferral | Est. Effort |
|---|---|---|---|---|---|
| **REG-085** | `FE-024a` | Storefront live WCAG 2.1 AA axe contrast/label violations | frontend | Visual a11y polish; zero functional/security blockage | Small (2–4h) |
| **REG-079** | `FE-018` | Checkout line items render localStorage prices vs server `quote.subtotalPoisha` + `item.imageUrl` sanitization | frontend | Server quote & order creation remain authoritative; display polish | Small (2h) |
| **REG-008** | `FIN-017` | Promo discount > platform margin in `orderLines.lineDiscountPoisha`; Print Slip Part 3 proportional recompute; 3 profit formulas | finance + backend | Order totals & supplier payables are accurate; internal margin display alignment | Medium (4h) |
| **REG-054** | `QA-002` | Pin all 7 GitHub Actions `uses:` to immutable 40-char commit SHAs | qa-devops | CI supply-chain hardening; zero runtime impact | Small (1h) |
| **REG-057** | `QA-005` | Vercel Hobby 12/12 function cap (remove duplicate `api/vendor/overview.mjs`), standardize `maxDuration`/`bodyParser`, CSP nonce evaluation | qa-devops + backend | Current deploy works; needed before adding any new serverless entrypoint | Medium (3–4h) |
| **REG-060** | `QA-008`, `FE-024b` | 596 kB `admin-erp-client` chunk, ineffective `print-engine-panel.tsx` dynamic import, 968 KB hero JPG, 3.9 MB mobile homepage | frontend | Performance optimization; does not affect correctness | Medium (4–6h) |
| **REG-077** | `FE-015` | Bulk PDF buffers full NDJSON (`response.text()`), 50 sync `anchor.click()` downloads, raw `window.print()` on vendor statements | frontend | Print UX enhancement; PDF generation & geometry verified PASS | Medium (4h) |
| **REG-031** | `DB-012` | 67/100 relational FKs lack leading indexes | database | Zero runtime impact while on JSONB `erp_runtime_state`; bundle with relational cutover | Small (2h) |

---

## 4. Lower-Priority P3 Improvement Backlog (15 Open + 1 Blocked)

- **Accessibility & i18n (Frontend):** `REG-086` (27 unlabeled `role="region"` containers), `REG-087` (mouse-only vendor `<tr>` rows + unbound Smart Order selects), `REG-088` (40+ Bangla-only labels/Suspense fallbacks in EN mode), `REG-009` (`RETURN_FAULT_LABELS` legacy lowercase keys in `commission-history.ts`).
- **Dead Code & Hygiene (Frontend/DB/Finance/Backend):** `REG-089` (unreachable Notification Drawer, unmounted `VendorsHubPanel`), `REG-034` (stale server-only DB copies in `artifacts/panchabindu/src/lib/db/*`), `REG-090` (read-only KYC upload copy, unguarded `sessionStorage`, stale `lotVariantId`), `REG-091` (unclamped ShopCatalog Prev, ProductCard OOS price mismatch, unused `ChartStyle`), `REG-019` (dead `nagad_manual`/`rocket_manual` Zod enum & legacy CSV), `REG-032` (legacy `free_tier_ecommerce_setup.sql`, wrong runbook path, draft FK), `REG-033` (NDJSON `.json` geo files & 6 legacy spellings), `REG-053` (`BE-015a..f` minor hardening bundle).
- **Tooling & Dependencies (QA/DevOps):** `REG-056` (`api/courier-status-cron.mjs` unused Hobby function slot while courier is `503 NOT_INTEGRATED`), `REG-061` (dev-only `glob@7.2.3` via `@lhci/cli`, 0 prod vulns; add time-boxed `.osv-scanner.toml`), `REG-062` (knip unused deps/files, 9 circular backend deps, 185 lint warnings).
- **Blocked Operations:** `REG-063` (remote GitHub Actions run/var inspection via `gh` CLI).

---

## 5. Complete Operator Certification Action List (`[BLOCKED-AUTH]`)

Production certification requires an authorized operator to complete and record evidence for:

1. **Supabase Production Database (`REG-030`, `REG-020`, `REG-021`, `REG-022`, `REG-025`, `REG-026`):**
   - Verify whether `0012_print_snapshot_archive.sql` and `0013_future_public_objects_least_privilege.sql` are applied; apply `0014_audit_hardening.sql`.
   - Run Supabase **Security Advisor** and **Performance Advisor** and confirm 0 critical/high findings, RLS enabled on all public tables, and private visibility (`public = false`) on `private-ops-evidence` and `product-staging`.
2. **GitHub Repository Secrets & Variables (`REG-024`, `REG-063`):**
   - Configure exact repository **Secrets**:
     - `BACKUP_DATABASE_URL`
     - `BACKUP_AGE_RECIPIENT`
     - `OWNER_INCIDENT_SECRET`
     - `OWNER_NOTIFICATION_CRON_SECRET`
   - Configure exact repository **Variables**:
     - `OWNER_NOTIFICATION_BASE_URL`
     - `OWNER_NOTIFICATIONS_ENABLED=true`
   - Trigger `backup.yml` manually and verify an encrypted `.pg.age` artifact is produced and downloadable, and verify `owner-notifications.yml` and `uptime.yml` succeed on `main`.
3. **Authorized Historical Financial Reconciliation:**
   - Reconcile production historical vendor payouts, orphaned `PAYOUT_HOLD` records, courier remittances, and customer refunds against real bank/bKash/courier statements (read-only audit; never rewrite historical ledger rows).
