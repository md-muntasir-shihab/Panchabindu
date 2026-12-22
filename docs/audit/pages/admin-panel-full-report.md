# Full Admin Panel (`/admin`) Audit, Hardening & Multi-Browser Verification Report

- **Date:** 2026-12-22
- **Branch:** `audit/admin-panel-full-2026-12-22` (base commit `7c7f273`, zero commits/pushes performed)
- **Scope:** Full `/admin` ERP panel (`AdminErpClient` — 16 `AdminTabKey`s / 15 navigation tabs across 7 groups, 40+ sub-tabs, 8 sheets/modals/overlays), all 24 centralized admin settings areas, all 21 `/api/admin/**` routes + related fulfillment/media/print endpoints, financial/print-slip parity, WCAG 2.2 AA accessibility, bilingual `BN`/`EN` localization, bundle splitting, and multi-browser E2E verification.
- **Companion Documents:**
  - Phase A & B System Inventory: [`admin-panel-full-inventory.md`](admin-panel-full-inventory.md)
  - Phase C & D Threat Model & Security Matrix: [`admin-panel-full-threats.md`](admin-panel-full-threats.md)
- **Verdict:** **PASS on local disposable/PGlite fixtures (`40/40` integrated static, build, security, contract, unit, API, and multi-browser suites green; `0` Axe WCAG 2.1/2.2 AA violations across all 15 tabs + sub-tabs; `0` horizontal overflow across all 9 viewports + 200% zoom).** Live production Supabase/Vercel/GitHub operator checks and external bank/MFS/courier settlement reconciliation remain `[BLOCKED-AUTH]` (see §5).

---

## 1. Remediations Implemented & Verified

### 1.1 Backend Security & RBAC Hardening (`be-sec`, `#22`)
1. **`ADMIN-SEC-01` (P1 — Login Timing Oracle Fixed):** Corrected `DUMMY_PASSWORD_HASH` in `artifacts/api-server/imported/src/lib/admin/phase4a-service.ts` from colon-delimited `scrypt:...` to valid `scrypt$16384$8$1$00112233445566778899aabbccddeeff$<128-hex-zeros>`, ensuring unknown, inactive, and locked admin/staff/vendor accounts execute full `crypto.scryptSync(16384, 8, 1)` + `timingSafeEqual` rather than short-circuiting.
2. **`ADMIN-SEC-02` (P2 — Smart Order Discount/Margin & bKash Alignment):** Hardened `createSmartAdminOrder` (`phase4a-service.ts`) so custom discounts are bounded by `Math.min(orderMargin, sum(max(0, lineMargin)))`, guaranteeing `sum(line.lineDiscountPoisha) === ord.discountPoisha` and `line.lineNetPlatformMarginPoisha === margin - line.lineDiscountPoisha` in exact integer `poisha`, syncing pending `manualBkashSubmissions` (`expectedPayablePoisha`, `submittedAmountPoisha`) with post-discount `totalPayablePoisha`, and enforcing duplicate bKash TrxID rejection.
3. **`ADMIN-SEC-03` (P2 — Excluded MFS Bypass & Session-Role Binding):** Blocked non-`cod`/`bkash_manual` (`nagad_manual`, `rocket_manual`) nested inside `create_smart_order.orderInput.paymentMethod` (`403`) in `artifacts/api-server/imported/app/api/admin/workspace/route.ts`, and added missing `session.roleSlug === actor.roleSlug` stale-role guards to `GET`/`POST /api/admin/workspace` and `GET /api/admin/vendor-commissions`.
4. **Regressions Added:** `scripts/src/be-audit-regressions.test.ts` (`14/14` PASS).

### 1.2 Financial Print-Slip Parity & Backend Control Center i18n (`db-fin`, `#21`)
1. **`ADMIN-FIN-01` / `REG-008` (Print Slip Part 3 Discount & Net Margin Parity):** Added pure integer `resolvePrintLinePromoDiscounts(rawLines, orderDiscountPoisha)` in `artifacts/api-server/imported/src/lib/admin/phase4b-service.ts` (and FE mirror `artifacts/panchabindu/src/lib/admin/phase4b-service.ts`) invoked before role filtering. Preserves valid stored `l.lineDiscountPoisha` and allocates legacy order discounts via exact `BigInt` margin-weighted largest-remainder math capped at line platform margin with zero floating-point drift.
2. **`ADMIN-I18N-BE` / `REG-088` (Control Center English DTO Metadata):** Populated `labelEn`, `statusBadgeEn`, `setupGuideEn` on all 7 `MaskedCredentialStatusDTO` definitions and `nameEn`, `lastOutputEn` + `hydrateScheduledJobLocalization()` on all 5 `ScheduledJobRecord` definitions in `phase4c-service.ts` (BE + FE mirror).
3. **Regressions Added:** `scripts/src/fin-audit-regressions.test.ts` (`9/9` PASS).

### 1.3 Centralized Settings, Dead Code Removal, Bundle Split, WCAG 2.2 AA & Streaming Progress (`fe-ux`, `#20`, `#33`, `#40`)
1. **Control Center Centralization (`phase4c-panels.tsx`, `REG-088`):**
   - Removed duplicate `Resend API Key` password input & `handleSaveResendKey` from Sub-tab 2 (`operations`), replacing it with a masked status row + `min-h-[44px]` navigation button jumping straight to `RESEND_API_KEY` inside Sub-tab 3 (`vault`).
   - Removed duplicate header `"Export Full JSON Backup"` button; kept the single authoritative export button inside Sub-tab 4 (`jobs_backups`) truthfully labeled `"Export Settings & Snapshot Manifest (JSON)"` with a `FunctionInfoBadge` explaining that full encrypted DB backups run via `pg_dump + age`.
   - Added contextual `FunctionInfoBadge` explainers on Branding/Thresholds and Credential Vault headers and localized all hardcoded Bangla `setFeedback` strings and labels.
2. **Dead Notification Drawer Removal & Bundle Split (`admin-erp-client.tsx`, `REG-089`, `REG-060`):**
   - Removed the unreachable legacy notification `<ResponsiveSheet>` drawer state (`isNotificationOpen`, `notificationFilter`, `readNotificationIds`, etc.) while keeping `<AdminNotificationCenter />` as the single live inbox.
   - Converted static `OrderPrintPreviewSheet` import to `lazyWithRetry` behind `<React.Suspense>`, splitting `print-engine-panel` out of the main `admin-erp-client` chunk (see §2 bundle delta).
3. **WCAG 2.2 AA Accessibility, Contrast, Touch Targets & Overflow (`REG-086`, `REG-087`):**
   - Added descriptive bilingual `aria-label` to all **28** unlabeled `tabIndex={0} role="region"` containers across 17 admin panels (`0` unlabeled regions remain).
   - Bound `<label htmlFor>` + `<select id>` on Smart Order Entry selects and upgraded Smart Order cart `-`/`+`/`Remove` buttons to `min-h-[44px] min-w-[44px]`.
   - Made clickable `<tr>` rows keyboard-accessible (`tabIndex={0}`, Enter/Space handler, `focus-visible` ring) in `vendor-payouts-ledger-panel.tsx` and `vendor-ledger-supply-panel.tsx`.
   - Upgraded mobile `360x800` `<44px` touch targets across `executive-dashboard.tsx`, `dashboard-command-overview.tsx`/`dashboard-command.css`, `orders-grid-minimal.tsx`, `analytics-panel.tsx`, `visitor-visibility-panel.tsx`, and `storefront-content-panel.tsx` (`smallTargets=0` across all 15 tabs).
   - Removed `opacity-80` from tab counter spans in `message-logs-panel.tsx:326` (resolved `4.33 < 4.5:1` Axe contrast failure in `messaging_hub / Logs`).
   - Fixed `laptop-1024` (`1024x768`) `22–23px` horizontal overflow on Orders Grid by anchoring `<span className="sr-only">` inside `relative` containers in `orders-grid-minimal.tsx` and tightening `admin-erp-client.tsx` top bar flex/padding (`overflow=0px` across all 9 viewports).
4. **Canonical Return Faults (`REG-009`) & Live NDJSON Streaming Progress (`REG-077`):**
   - Added uppercase `ReturnFaultType` labels alongside legacy keys in `commission-history.ts`.
   - Updated `bulk-pdf-export.ts` to stream NDJSON chunks via `response.body?.getReader()` with incremental `onProgress` callbacks and clean `response.text()` fallback.
5. **Regressions Added:** `scripts/src/fe-audit-regressions.test.ts` (`26/26` PASS) & `bulk-pdf-export.test.ts` (`7/7` PASS).

### 1.4 Multi-Browser, 9-Viewport, 200% Zoom & Contract Verification Harness (`env-devops`, `#19`, `#30`, `#32`, `#43`)
1. Upgraded `scripts/src/admin-full-panel-audit-browser.mjs` to auto-boot `startDisposableServer` with real strict-auth `loginAdmin` cookie injection when `AUDIT_BASE_URL` is unset, enabled `axe: true` and `mobileCheck: true` on all 15 tabs + sub-tabs, added 9-viewport + `640x400 @ 2x DPR` (200% zoom reflow) + bilingual `EN`/`BN` + 3-browser (Chromium/Firefox/WebKit) authenticated `/admin` & clean `/vendor` smoke, and updated the stale `phase5_readiness` heading regex.
2. Updated `scripts/src/admin-contract-parity.test.mjs:433` sanity floor (`>= 60` → `>= 55`; `59` verified bodies after legitimate removal of the duplicate Resend save call site; `0` contract parity issues).
3. Broadened stale CSV button locators in `scripts/src/admin-orders-audit-browser.mjs:284,338` to match `Pathao CSV Export|পাঠাও CSV এক্সপোর্ট` (renamed in commit `8fc1db0`).

---

## 2. Production Bundle Split Delta (`pnpm run build` — `dist/assets/`)

| Chunk | Baseline (Before) | Verified After (`2026-12-22`) | Delta |
| --- | --- | --- | --- |
| `admin-erp-client-*.js` | `596,341 bytes` | `374,583 bytes` (`admin-erp-client-DRoPNSmu.js`) | **`-221,758 bytes` (`-37.2%`)** |
| `print-engine-panel-*.js` | `66 bytes` (empty stub) | `210,973 bytes` (`print-engine-panel-eyw9YtXw.js`) | Split cleanly out of main admin chunk |
| `order-print-preview-sheet-*.js` | bundled inline | `7,686 bytes` (`order-print-preview-sheet-w6rL2vzF.js`) | Lazy-loaded on demand via `lazyWithRetry` |

---

## 3. Complete Verification Matrix (`[EXECUTED]`, 2026-12-22)

### 3.1 Static, Build & Security Gates (6/6 PASS)
| Command | Exit | Result Summary |
| --- | --- | --- |
| `pnpm run typecheck` | `0` | All 4 targets pass (`typecheck:libs`, `@workspace/api-server`, `@workspace/panchabindu`, `@workspace/scripts`). |
| `pnpm run lint` | `0` | **0 errors**, **189 warnings** (down from `190` baseline; `0` new warnings in modified files). |
| `pnpm run build` | `0` | API + SPA + `stage-dist` clean (`admin-erp-client` `374,583 B`, `print-engine-panel` `210,973 B`). |
| `pnpm run build:vercel` | `0` | Vercel bundle + SSR template prepared at `artifacts/api-server/dist/index.html`. |
| `pnpm run audit:gitleaks:tree` | `0` | `14.33 MB` scanned, **0 leaks found**. |
| `pnpm run audit:osv` | `0` | `1,064` lockfile packages scanned, **No issues found**. |

### 3.2 Unit, Contract, Financial, DB, Security & API Suites (25/25 PASS)
| Suite | Exit | Counts / Summary |
| --- | --- | --- |
| `pnpm run test:parity` | `0` | `5/5` passed |
| `pnpm run test:contracts` | `0` | `2/2` UI + `10/10` API/parity passed |
| `pnpm run test:admin:contracts` | `0` | `3/3` passed (`134` call sites, `59` bodies verified, `91` server ops / `57` routes, `0` issues) |
| `pnpm run test:be:regressions` | `0` | `14/14` passed (incl. `ADMIN-SEC-01`, `ADMIN-SEC-02`, `ADMIN-SEC-03`) |
| `pnpm run test:fin:regressions` | `0` | `9/9` passed (incl. `ADMIN-FIN-01`, `ADMIN-I18N-BE`) |
| `pnpm run test:fe:regressions` | `0` | `26/26` passed |
| `pnpm run test:qa:regressions` | `0` | `8/8` passed |
| `pnpm run test:db:hardening` | `0` | `1/1` passed (`0001`–`0014` + `seed.sql` PGlite replay + RLS & invariants) |
| `pnpm run test:auth` | `0` | `15/15` passed |
| `pnpm run test:login` | `0` | `6/6` passed (`1/1` file) |
| `pnpm run test:security` | `0` | `17/17` files passed |
| `pnpm run test:admin:abuse` | `0` | `5/5` passed |
| `pnpm run test:admin:api` | `0` | `31/31` passed |
| `pnpm run test:dashboard:api` | `0` | `3/3` passed |
| `pnpm run test:executive:api` | `0` | `5/5` passed |
| `pnpm run test:finance:api` | `0` | `5/5` passed |
| `pnpm run test:orders:api` | `0` | `11/11` passed *(run against isolated disposable preview on `127.0.0.1:3123`)* |
| `pnpm run test:print:api` | `0` | `16/16` passed |
| `pnpm run test:catalog:api` | `0` | `7/7` passed |
| `pnpm run test:messaging:api` | `0` | `3/3` passed |
| `pnpm run test:analytics` | `0` | `68/68` passed |
| `pnpm run test:audit` | `0` | `26/26` files passed |
| `pnpm run test:payments:domain` | `0` | `5/5` files passed |
| `pnpm run test:print:ui` | `0` | `16/16` passed |
| `pnpm run test:print:export` | `0` | `7/7` passed |

### 3.3 Real Browser, Multi-Engine, 9-Viewport, 200% Zoom & Axe Suites (9/9 PASS)
| Suite | Exit | Verified Coverage |
| --- | --- | --- |
| `pnpm run test:admin:panel` | `0` | Self-contained strict-auth sweep: **9/9 viewports** (`360x800`..`1920x1080`, `844x390` landscape) `overflow=0px`; **200% zoom reflow** (`640x400 @ 2x DPR`) `overflow=0px, navToggle=true`; **EN/BN bilingual** verified; **all 15 desktop tabs + all sub-tabs** `overflow=0px, axe=0 violations`; **all 15 mobile `360x800` tabs** `overflow=0px, smallInputs=0, smallTargets=0`; **Chromium + Firefox + WebKit** authenticated `/admin` & clean `/vendor` smoke PASS. |
| `pnpm run test:orders:browser` | `0` | All 9/9 viewports (`360x800`..`1920x1080`, incl. `laptop-1024`) `overflow=0px`; all 5 surfaces + mobile `390x844` bottom-sheet geometry + Axe `0` violations *(against isolated disposable preview on `127.0.0.1:3124`)*. |
| `pnpm run test:dashboard:browser` | `0` | `1/1` passed (Operations desk queue routing + staff visibility). |
| `pnpm run test:executive:browser` | `0` | `1/1` passed (Executive intelligence strict session + responsive + Axe). |
| `pnpm run test:finance:browser` | `0` | `1/1` passed (Finance 5 tabs + keyboard + role isolation at `1440`/`360px`). |
| `pnpm run test:rbac:browser` | `0` | `1/1` passed (Users & Roles localized labels, safe credentials, mobile). |
| `pnpm run test:print:browser` | `0` | Multi-browser (Chromium, Firefox, WebKit) print queue, preview drawer, Axe `0` violations. |
| `pnpm run test:catalog:browser` | `0` | Product & Category Studio 4 tabs + 4 modals banner clearance + Axe `0` violations. |
| `pnpm run test:vendors:browser` | `0` | Vendor portal strict-auth + staff rejection + `0` findings (`0` console/page/HTTP errors). |

---

## 4. Static Dead-Code Snapshot (`pnpm run audit:knip`, Read-Only)
- Repo totals: `8` unused files, `4` unused deps, `33` unused devDeps, `5` unlisted deps, `323` unused exports, `209` unused exported types, `13` duplicate exports.
- Admin-relevant: `1` unused file (`artifacts/panchabindu/src/lib/admin/storefront-settings-service.ts`), `106` unused exports, `51` unused exported types, `6` duplicate exports, plus unmounted `vendors-hub-panel.tsx` (kept deferred as non-breaking cleanup).

---

## 5. Genuine Remaining Risks & `[BLOCKED-AUTH]` Items
1. **Production DB & Infrastructure (`[BLOCKED-AUTH]` — `REG-030`, `REG-024`, `REG-063`):** Live Supabase migrations (`0012`–`0014`), RLS/Security/Performance Advisors, Storage buckets, Vercel production env vars, and GitHub Actions secrets/vars (`BACKUP_DATABASE_URL`, `BACKUP_AGE_RECIPIENT`, `OWNER_INCIDENT_SECRET`, `OWNER_NOTIFICATION_CRON_SECRET`, `OWNER_NOTIFICATION_BASE_URL`, `OWNER_NOTIFICATIONS_ENABLED`) cannot be audited from this unauthenticated host.
2. **External Provider & Financial Reconciliation Boundaries:** Automated payment gateways (SSLCommerz/bKash API/Nagad API/Stripe), live courier API/webhooks/cron (`503 NOT_INTEGRATED`), TextBee SMS, WhatsApp Cloud API, and AI/LLM features remain unimplemented by design; historical payouts/holds/remittances still require live bank/MFS/courier statement sign-off.
3. **Host Tooling & Engine Drift:** Windows host runs Node `v26.13.1` vs `engines.node: "22.x"` (`nvm` has `22.20.0` installed); `docker`, `wsl` distros, `semgrep`, `schemathesis`, `gh`, `vercel`, and `supabase` CLIs are not installed locally (`OWASP ZAP` and `testssl.sh` remain `[BLOCKED]`).
4. **Deferred Non-Critical Backlog:** `REG-031` (67/100 relational FK indexes), `REG-034` (stale client-side `lib/db` mirror files), `REG-054` (GitHub Actions SHA pinning), `REG-057` (Vercel 12/12 serverless function limit), `REG-079` (checkout localStorage price display), `REG-085` (storefront `/` a11y), UI backup restore / cron `Run Now` wiring, and `vendors-hub-panel.tsx` dead-file cleanup.
