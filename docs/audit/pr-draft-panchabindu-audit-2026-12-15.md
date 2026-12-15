# GitHub Pull Request Draft — `release/ci-recovery-and-phase4-5` → `main`

- **Base branch:** `main` (`f2af0b7e759891fecabf7c02b6a7107e79b17377`, post-PR #147)
- **Head branch:** `release/ci-recovery-and-phase4-5`
- **Scope:** CI failure root-cause recovery (`vercel-handler.test.mjs:44`), unmerged Phase 4 P1/P2 repairs (16 confirmed issues across financial, backend security, and frontend), and Phase 5 staging validation & production cutover runbook + historical financial reconciliation worksheet.
- **Note:** PR #147 already merged Phase 1–3 (`495cf50`). This PR carries over **only** verified post-PR-#147 commits and the CI recovery fix without duplicating PR #147.

---

## Suggested PR Title

```text
fix(ci,audit): fix CI SSR build ordering, complete Phase 4 P1/P2 repairs, and publish Phase 5 cutover runbook
```

---

## Suggested PR Body (copy/paste into GitHub)

```markdown
## Summary

Follow-up release-preparation PR based on latest `main` (`f2af0b7`, post-PR #147):

1. **CI Recovery (Root Cause of run `#49508602851` — `scripts/src/vercel-handler.test.mjs:44`):**
   - **Root Cause:** In PR #147 (`REG-055`), `.github/workflows/ci.yml:50` changed `pnpm run build --workspace=@workspace/api-server` (which previously ran the root `build` script because `pnpm` ignores `--workspace=`) to `pnpm --filter @workspace/api-server run build`. As a result, `vercel-handler.test.mjs` at line 54 ran *before* `@workspace/panchabindu` was built (line 151) and *before* `prepare-vercel-ssr.mjs` staged `artifacts/api-server/dist/index.html`. `html-shell.ts` fell back to the unbuilt Vite dev shell (`artifacts/panchabindu/index.html` referencing `/src/main.tsx`), failing line 44 (`/\/assets\/[^" ]+\.js/`).
   - **Fix (no test weakening):**
     - `.github/workflows/ci.yml`: Build `@workspace/api-server` + `@workspace/panchabindu` + `scripts/src/stage-dist.mjs` (for `server.ts`/`test:start-auth`) + `scripts/src/prepare-vercel-ssr.mjs` (for Vercel SSR shell `artifacts/api-server/dist/index.html`) once before `vercel-handler.test.mjs`; remove the redundant storefront build step; add the 5 new audit regression suites (`test:fin/db/be/fe/qa:regressions`) to CI.
     - `artifacts/api-server/src/routes/html-shell.ts`: Never fall back to unbuilt dev `artifacts/panchabindu/index.html` (`/src/main.tsx`) when `NODE_ENV === 'production'` (fail closed `503` instead).
     - `scripts/src/vercel-handler.test.mjs`: Strengthened both legacy `/api/__metadata/__html` and concrete `/api/html` tests to assert compiled `/assets/*.js` and reject `/src/main.tsx`.
     - `scripts/src/qa-devops-audit-regressions.test.mjs`: Added regression guard asserting `ci.yml` builds `@workspace/panchabindu` and runs `stage-dist.mjs` + `prepare-vercel-ssr.mjs` before `vercel-handler.test.mjs`.
   - **Secondary CI Fix (`test:print:p5p6` — `print-snapshots.test.ts:183`):** Aligned the partial-remittance test fixture with `orders[0].codCollectablePoisha` (`245000`) instead of hardcoded `81000`, which failed once PR #147's `REG-013` guard enforced `expectedCodPoisha === linkedOrder.codCollectablePoisha` (zero weakening of `REG-013` or test assertions).

2. **Phase 4 Remaining Code-Level Repairs (16 Issues Closed — 65/91 Total `fixed-verified`):**
   - **Partial Closures:** `REG-011` (P1 — Finance Cash Received subtitle explicitly labels verified bKash advances + recorded/unverified manual courier remittances net of disbursed refunds) and `REG-046` (P2 — `receiveConsignmentStockWithQc` now calls `writeAdminStore(adminStore)`). `REG-024` remains code-complete locally; external GitHub secrets/vars stay `[BLOCKED-AUTH]`.
   - **Financial (`REG-006`, `REG-007`, `REG-015`, `REG-016`):** Verified fail-closed bulk ledger rollback, preserved commission on fault-free `WAREHOUSE_PACKAGING_FAULT`/`COURIER_NEGLIGENCE` returns, delivered-only Channel ROAS/CPO with BigInt math, FIFO courier parcel allocation + `countedOrderKeys` tracking.
   - **Backend Security, Lifecycle & Storage (`REG-043`, `REG-047`, `REG-048`, `REG-051`, `REG-018`):** Constant-time uniform admin login error/timing, customer 2FA enforcement on `changeCustomerPassword` + MFA login lockouts + stronger password entropy, persisted customer return reasons + `totalSoldCount`/reservation cleanup on self-cancel, real managed storage bucket names in `system-health`, integer-poisha parsing in MFS/CSV routes, and `phase6-catalog-facets.ts` parity mirror.
   - **Frontend UX, Parity & Integer Poisha (`REG-018`, `REG-075`, `REG-078`, `REG-080`, `REG-081`, `REG-082`, `REG-083`):** Integer-poisha parsing across admin courier/payout panels (with relative imports for `test:contracts`), Bulk CSV ops access for non-`super_admin`, disabled `freeDeliveryThresholdPoisha <= 0` parity, Vendor onboarding untouched pre-fill submit, ProductEditor per-`variantId` price-freeze + Bangla-digit poisha parsing, `CommissionHistoryTab` authoritative server totals, and dynamic category budget/facets/search clicks.

3. **Phase 5 Staging Validation & Production Cutover Documentation:**
   - `docs/runbooks/phase5-staging-cutover-runbook-2026-12-15.md` (step-by-step runbook, GitHub Secrets/Variables checklist, `pg_dump | age` backup & restore drill, staging `0012`→`0013`→`0014` migration & rollback plan, smoke tests, Lighthouse, and production blockers vs acceptable deferred work classification).
   - `docs/audit/historical-reconciliation-worksheet-2026-12-15.md` (read-only SQL + Worksheets A–D for Vendor Payouts, `PAYOUT_HOLD`, Courier Remittances, and Refunds; zero historical ledger rewrites).
   - `docs/audit/release-candidate-2026-12-15.md` & updated `docs/audit/swarm-2026-12-15/MASTER-REGISTRY.md` (+ `.json`).

## Operator Actions Still Required Before Production Certification (`[BLOCKED-AUTH]`)
1. Configure GitHub Secrets (`BACKUP_DATABASE_URL`, `BACKUP_AGE_RECIPIENT`, `OWNER_INCIDENT_SECRET`, `OWNER_NOTIFICATION_CRON_SECRET`) and Variables (`OWNER_NOTIFICATIONS_ENABLED=true`, `OWNER_NOTIFICATION_BASE_URL`, `UPTIME_BASE_URL`, `UPTIME_EXTRA_HOSTS`).
2. Take encrypted backup + staging restore drill, then verify/apply `0012`, `0013`, and `0014_audit_hardening.sql` on Staging and Production Supabase + run Security & Performance Advisors.
3. Run staging smoke tests, Lighthouse audit, and complete the Historical Financial Reconciliation Worksheet against bank/bKash/courier statements.

## Verification (Executed on Node v22.20.0 / pnpm 10.34.9 from clean dist)
- Exact CI build order (`api-server build && panchabindu build && stage-dist && prepare-vercel-ssr`) + `node --test scripts/src/vercel-handler.test.mjs`: **PASS (4/4)**
- Full CI-equivalent verification (typecheck, lint, builds, `test:vercel:routes`, `test:vercel:bundle`, `test:uptime`, `test:start-auth`, `PANCHABINDU_TEST_BUILT=1 test:print:browser`, all 5 audit regression suites, core domain/security/financial suites, `audit:gitleaks:tree`): **PASS**
```
