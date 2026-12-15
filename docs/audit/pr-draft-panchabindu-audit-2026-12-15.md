# GitHub Pull Request Draft — `panchabindu_full_system_audit` → `main`

- **Base branch:** `main` (at `3b967630e9cc9bd3c7bdf18b370e81bb046e9337`)
- **Head branch:** `panchabindu_full_system_audit`
- **Verified Code HEAD:** `2f01c8af3d3a0ea85c793cd531d81a6a929f260d`
- **Status:** Ready to push & open PR upon operator approval. **DO NOT MERGE** until CI passes and staging migrations (`0012` → `0013` → `0014`) are verified. (`vercel.json` pins `git.deploymentEnabled` to `main: true`, `*: false`, so pushing the PR branch triggers GitHub Actions CI without spending a Vercel deploy until manually triggered or merged.)

---

## Suggested PR Title

```text
fix(audit): resolve P0/P1/P2 financial, security, database, UI and CI defects (full-system audit 2026-12-15)
```

---

## Suggested PR Body (copy/paste into GitHub)

```markdown
## Summary

Full-system audit and verified remediation across Financial Ledger, Database/Migrations, Backend API/Security, Frontend (Storefront, Admin ERP, Vendor Portal), and QA/CI/DevOps.

- **Registry & Full Report:** `docs/audit/swarm-2026-12-15/MASTER-REGISTRY.md`, `docs/audit/a-o-audit-2026-12-15.md`, `docs/audit/release-candidate-2026-12-15.md`
- **Issue Disposition (91 unique confirmed issues):** **65 `fixed-verified`** (`2/2 P0`, `27/28 P1`, `36/45 P2`), **1 `partial`** (`REG-024` P1 — workflow & in-app backup fixed; requires live GitHub secrets/vars), **23 deferred backlog** (8 non-critical P2 + 15 P3), **2 `[BLOCKED-AUTH]`** (`REG-030` prod Supabase, `REG-063` remote `gh` Actions).
- **Zero historical financial records rewritten**; Nagad/Rocket remain excluded from accounting; unverified courier/remittance integrations remain fail-closed (`503 NOT_INTEGRATED`).

## Key Changes by Area

### 1. Financial Integrity & Ledger (`@finance`)
- **P0 `REG-035` (`manual-bkash-review.ts`, `admin/workspace/route.ts`):** Locked terminal `rejected`/`reversed` bKash states against reopening to `under_review`/`approved`; enforced global cross-order `findDuplicateBkashTrxId` on approval.
- **P0 `REG-036` (`phase7-service.ts`):** Fixed `createLedgerReversalRequest` / `resolveLedgerReversalRequest` to preserve signed effective balances, target original `escrowBucket`, block `PAYOUT_*` and duplicate pending reversals, enforce case-insensitive maker-checker + `{ enforceReplayGuard: true }`, and re-read `adminStore` after TOTP check (preventing backup-code resurrection).
- **P1/P2 (`REG-001..007`, `010..016`, `038`, `039`, `044`, `046`):** Dynamic Dhaka `YYYY-MM` GL period + operational GL posting (`phase4-general-ledger-engine.ts`), orphaned `PAYOUT_HOLD` & unreleased-rejection anomaly detection without history rewrites (`executive-reconciliation.ts`, `vendor-financial-core.ts`), global cross-vendor `paymentTrxId` dedupe (`phase4b-service.ts`, `vendor-admin-service.ts`), integer `parseTakaStringToPoisha` & fail-closed bulk ledger rollback, corrected `estimatedOwnLiquidCashPoisha` & integer P&L without float `* 0.78` (`phase4c-service.ts`), Courier 360 & manual remittance closed-order/COD/over-remittance guards, refund maker-checker & returned-COD eligibility, `payoutId`-isolated holds in both mirrored `money.ts` copies, `receiveConsignmentStockWithQc` audit persistence, fault-free return commission preservation, delivered-only Channel ROAS/CPO, FIFO courier fee allocation, and `admin/vendor-commissions` RBAC parity.

### 2. Database, Migrations & Runtime Persistence (`@database`)
- **New Migration `0014_audit_hardening.sql`:** Changed-document-only validation in `erp_commit_runtime_state`, skip recursing into high-volume `analyticsEvents`, O(N) `EXCEPT ALL` immutability checks including `courierRemittanceLedger`, `stockAvailable = stockOnHand - stockReserved` invariant, metro thana `is_metropolitan_thana = TRUE` & `NULL` URL normalization, tightened relational RLS & `require_2fa_override`, pinned `fn_set_updated_at()` `search_path = public, pg_temp` + `REVOKE ALL FROM PUBLIC`.
- Guarded `0011_geo_thana_expansion.sql` on fresh unseeded DBs & fixed `seed.sql` (`REG-022`); added bounded jittered conflict retry + `DATABASE_READ_FAILED` split in `runtime-persistence.ts` (`REG-020`, `REG-028`); aligned `backend-route.ts` body caps & `verify_mfa_login` emergency-stop allowlist (`REG-045`, `REG-052`); added SHA-256 migration checksums in `json-to-supabase-migrator.ts` (`REG-026`).

### 3. Backend API & Security (`@backend`)
- Blocked post-ship/delivered financial/item edits in `updateFullOrderDetails` (`REG-037`), stripped company-wide `courierAccountsSummary` from non-`super_admin` responses (`REG-040`), preserved `supplierProfitPoisha` & SKU price-freeze in `vendorUpsertProduct` (`REG-041`), enforced single-use password-recovery token + GoTrue `signOut` (`REG-042`), implemented uniform constant-time admin login error/timing (`REG-043`), enforced customer 2FA on `changeCustomerPassword` & MFA login lockouts + stronger password entropy (`REG-047`), persisted customer return reasons & cleaned up `totalSoldCount`/stock reservations on self-cancel (`REG-048`), fixed `system-health` real storage bucket names (`REG-051`), converted backend MFS/CSV Taka parsers to `parseTakaStringToPoisha` (`REG-018`), fixed 10-doc backup snapshot (`REG-024`), KYC dynamic MIME (`REG-029`), 413 body cap (`imported.ts`), `timingSafeEqual` cron/CSRF (`REG-049`), safe `decodeURIComponent` (`REG-050`), `0014` manifest parity, and Windows CWD test cleanup (`customer-invoice-access.test.ts`).

### 4. Frontend & UI/UX (`@frontend`)
- Fixed nested `<form>` breaking password reset across Admin/Vendor/Customer (`REG-064`), added `isSafeProofHref()` on all 5 Admin `proofUrl`/`qcProofUrl` links (`REG-065`), cleared Vendor & Customer state/CSRF/`localStorage` on logout & 401/403 (`REG-066`, `REG-067`), replaced float money math with exact Bangla-digit integer-poisha `money-input.ts` in OrderDetailsSheet, Checkout & admin courier/payout forms (`REG-068`, `REG-070`, `REG-018`), added Control Center `catch` blocks & decimal-safe `freeDeliveryTaka` (`REG-069`), aligned Checkout Summary with Step 3 (`REG-071`), fixed Vendor `OrdersTab` Rules-of-Hooks crash (`REG-072`), clarified Finance Cash Received & Courier Receivables labels (`REG-011`, `REG-017`), aligned Finance/Vendors escrow & clawback totals (`REG-073`, `REG-074`), unlocked Bulk CSV for ops roles (`REG-075`), role-gated mobile bottom nav Vendors button (`REG-076`), aligned disabled free-delivery threshold (`REG-078`), fixed Vendor onboarding pre-fill submit & ProductEditor per-`variantId` price lock (`REG-080`, `REG-081`), used authoritative `history.totals` in `CommissionHistoryTab` (`REG-082`), fixed Category budget/facets/search dropdown (`REG-083`), stripped URL query tokens on reset-password (`REG-084`), and synced `0014` manifest parity.

### 5. QA, CI/CD & Tooling (`@qa-devops`)
- Scrubbed demo orders/ledgers/expenses & corrupt geo FKs from `scripts/database/runtime-state-seed.json` + `SUPABASE_URL` fallback in `initialize-production-runtime.mjs` (`REG-023`); made `.github/workflows/backup.yml` fail non-zero on missing scheduled default-branch secrets (`REG-024`); fixed `generate-bd-geo.mjs` (`REG-022`); switched `ci.yml` & `package.json` to `pnpm --filter` + `packageManager` (`REG-055`); tightened `.gitleaks.toml` allowlists (`REG-058`); fixed `print-courier-audit-browser.mjs`, `sandbox-smoke.mjs`, `scripts/tsconfig.json`, added `lighthouserc.json`, and registered 5 new audit regression suites (`REG-059`).

## Migration & Deployment Order (Critical)
1. Take encrypted pre-migration database backup (`backup.yml` or manual `pg_dump | age`).
2. Apply any unapplied Supabase migrations in order **before** deploying production API code:
   `0012_print_snapshot_archive.sql` -> `0013_future_public_objects_least_privilege.sql` -> `0014_audit_hardening.sql`.
3. Merge PR to `main` (triggers Vercel production deployment).
4. Execute post-deploy smoke checks and historical financial reconciliation (`docs/runbooks/phase5-staging-cutover-runbook-2026-12-15.md`).

## Verification (Executed Locally on Node v22.20.0 / pnpm 10.34.9)
- **Phase 3 Full Integrated Matrix:** 51/51 suites PASS (incl. 6 Playwright browser suites).
- **Phase 4 Final Verification Matrix (`2f01c8a`):** 27/27 suites PASS:
  - `typecheck` (4/4), `lint` (0 errors), `build`, `build:vercel`, `audit:gitleaks:tree` (0 leaks), `test:parity` (5/5), `test:contracts` (10/10)
  - New audit suites: `test:fin:regressions` (7/7), `test:be:regressions` (11/11), `test:fe:regressions` (21/21), `test:db:hardening` (1/1 PGlite), `test:qa:regressions` (7/7)
  - Core suites: `test:audit` (26/26), `test:auth` (15/15), `test:security` (17/17 files), `test:login` (6/6), `test:admin:gate` (9/9), `test:order-management` (9/9), `test:checkout` (5/5), `test:vendors:commission` (12/12), `test:courier:reconciliation` (4/4), `test:courier:fees` (6/6), `test:finance:domain` (8/8), `test:finance` (11/11), `test:admin:payouts` (13/13), `test:vendors` (29/29), `test:rbac:ui`.
```

---

## CI Workflow Requirements Reference (`.github/workflows/ci.yml`)

When pushed to GitHub and a PR is opened against `main`, `.github/workflows/ci.yml` runs two jobs:

1. **`verify` (`Typecheck, tests and builds` on `ubuntu-latest`, timeout 25 min):**
   - Pinned `pnpm@10.34.9` + Node `22` + `pnpm install --frozen-lockfile`
   - `pnpm run typecheck` (4 workspaces)
   - `pnpm run lint`
   - Playwright Chromium install + `pnpm run test:preview`
   - `pnpm --filter @workspace/api-server run build` + `vercel-handler.test.mjs` + `test:vercel:routes` + `security-baseline.test.mjs` + `test:vercel:bundle` + `test:uptime`
   - Domain/feature suites: `test:auth`, `test:contracts`, `money.test.ts` + `validators.test.ts` + `runtime-persistence.test.ts`, `test:analytics`, `test:payments`, `owner-notifications.test.ts`, `owner-notifications-browser.test.mjs`, `test:dashboard`, `test:dashboard:api`, `test:dashboard:browser`, `test:executive:api`, `test:executive:browser`, `test:vendors`, `test:vendors:commission`, `test:intake`, `test:order-management`, `test:pwa:install`, `test:print:v2`, `test:order:financials`, `test:print:browser`, `test:print:p5p6`, `test:print:bulk`, `test:print:ui`, `customer-invoice-access.test.ts`, `test:security`, `test:payments:domain`, `test:quarantine`, `test:audit`, `test:login`, `test:contacts`, `test:checkout`
   - `pnpm --filter @workspace/panchabindu run build` + `PANCHABINDU_TEST_BUILT=1 pnpm run test:print:browser` + `test:start-auth`
   - *Note:* Notice the 5 new regression scripts (`test:fin:regressions`, `test:be:regressions`, `test:fe:regressions`, `test:db:hardening`, `test:qa:regressions`) are registered in root `package.json` and pass locally; adding them to `ci.yml` can be done in Wave 2 or a follow-up CI commit if desired, and running them locally before merge covers all 47 regression cases.
2. **`secrets` (`Secret scan` on `ubuntu-latest`, timeout 10 min):**
   - Full-history checkout (`fetch-depth: 0`) + `gitleaks/gitleaks-action@v2` using `.gitleaks.toml`.
   - *Important:* Because `fetch-depth: 0` scans commit history across the PR branch, `pnpm run audit:gitleaks:tree` (14.08 MB) and `pnpm run audit:gitleaks` were both verified with **0 leaks** locally.
