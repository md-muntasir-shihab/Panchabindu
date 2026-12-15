# Audit Ledger

## Full-System Audit & Wave 1 Repairs — 2026-12-15

`panchabindu_full_system_audit` @ `2f01c8a`: **51/51 Phase 3 + 27/27 Phase 4 integrated suites PASS on disposable local/PGlite fixtures; release candidate ready for staging, NOT production-certified**. Closed **65/91 issues** (`2/2 P0`, `27/28 P1`, `36/45 P2`) across Finance, Database (`0014_audit_hardening.sql`), Backend, Frontend, and QA/DevOps, with 1 operational partial (`REG-024`), 8 deferred non-critical P2s, 15 P3s, and 2 `[BLOCKED]`. Zero historical financial records rewritten. Full A–O report: [`a-o-audit-2026-12-15.md`](a-o-audit-2026-12-15.md); RC package: [`release-candidate-2026-12-15.md`](release-candidate-2026-12-15.md); registry: [`swarm-2026-12-15/MASTER-REGISTRY.md`](swarm-2026-12-15/MASTER-REGISTRY.md).

## Admin Operations Desk — 2026-12-13

Consolidated the dashboard and wired its actions to matching queue, date, stock, review, messaging, CRM, payout and Finance views. [Local redesign evidence](pages/admin-operations-desk-2026-12-13.md). Existing backend permissions and financial calculations are unchanged by the redesign.

## Product Studio Commerce & Reviews — 2026-12-13

Sales units no longer depend on packed courier weight. Product Overview is separate from All Products, with improved category management and Catalog Health. The linked review queue uses role-scoped evidence and approval now controls storefront comments and rating aggregates. [Local evidence and rollout checks](pages/product-studio-commerce-2026-12-13.md).

## Vendors Fixed Fee & Single-Order Escrow Release — 2026-12-13

Admin Vendors and vendor portal: **verified on disposable fixtures; not signed off against live statements**. Historical unit platform fees are displayed independently of discounts, vendor payable, and actual payout fees. Super admins can append a balanced locked-to-withdrawable transfer for one eligible order, without creating a payout or disbursing funds. Open payout reservations reconcile against their own hold entries, including when another request is settled. [Reconciliation evidence and remaining issues](pages/vendors-fixed-fee-escrow-2026-12-13.md).

## Users & RBAC Security Matrix — 2026-12-13

`/admin` → `users_and_rbac`: **local hardening and fixture verification complete**. Separate directory, matrix, audit and self-service views; localized role labels with unchanged identifiers; scoped credential confirmation and preserved temporary-password expiry on unlock. [Findings and verification](pages/users-rbac-security-matrix-2026-12-13.md). No permission expansion, deployment or data migration.

## Finance, Money Map, VAT & Promo — 2026-12-13

`/admin` → `finance_product360`, branch `audit/finance-money-map-vat-promo-2026-12-13`: **local hardening/fixture verification complete, financial reconciliation not signed off**. Executive accounting now uses delivered-order snapshots rather than catalog counters; refund duplicate/receipt/partial-state guards, exact-decimal promo editing, scope/expiry preservation, expense calendar/money validation and audit persistence, role-aligned navigation, hidden flash quarantine, honest estimates and shared CSV safety. [Findings, evidence, and explicit remaining accounting boundaries](pages/finance-money-map-vat-promo-2026-12-13.md). No production operation or historical ledger rewrite.

## Operations & Finance Dashboard — 2026-12-13

`/admin` → `dashboard`, branch `audit/operations-finance-dashboard-2026-12-13`: corrected duplicate courier-return loss in P&L, aligned Marketing/staff Dashboard visibility and action controls with the API, and standardized daily/monthly reporting on Dhaka time. [Scope, evidence, and limitations](pages/operations-finance-dashboard-2026-12-13.md). The sibling Finance tab's separate December 13 evidence is linked above.

## Current connected Print/Courier round — 2026-12-12

**[EXECUTED]** Both owner-selected modules implemented and tested on `audit/print-courier-2026-12-12`: shareable/full PDF separation, scoped selection/export, private-note redaction, server-enforced remittance-only settlement, A4 handover manifest, admin A–Z overview, weight plumbing, rates and accessibility. Typecheck/build/API/domain/PDF/UI/browser checks pass. No production/provider/deployment/physical-printer validation; no commit. Historical entries below retain their original dates and do not supersede this limited local evidence.

Full evidence and limitations: `f:\CODE\Panchagarh\docs\audit\pages\print-courier-2026-12-12.md`.
## P1 auth-bypass regression fix (2026-12-10)

`PANCHABINDU_BYPASS_AUTH` fail-open regression: the earlier fix `db9d4b1` was reverted by the `cab448f` merge, so the disposable preview (`scripts/src/preview.mjs`) and root `server.ts` again defaulted bypass to enabled, and the shared `isAuthBypassEnabled` helper (`crypto-session.ts`) treated an unset flag as enabled. Resolved on `audit/preview-auth-default-2026-12-10` with a strict three-layer contract: (1) new `scripts/src/auth-bypass-policy.mjs` (`resolveAuthBypassPolicy`) — strict by default, opt-in only on the exact value `1`, hard-blocked on shared port 3000; (2) `isAuthBypassEnabled` is fail-closed and additionally requires the isolated-preview marker `PANCHABINDU_ISOLATED_PREVIEW=1`, so the flag alone never enables bypass; (3) root `server.ts` seeds random 256-bit admin/vendor bootstrap passwords and ignores any bypass flag. Regressions covered by `test:preview` (policy matrix + 401 on admin/workspace), `test:start-auth` (root-launcher 401 + stderr), extended `phase1-security` env matrix, and `unit-test-isolation` env cleanup list. Docs: `README.md` + `00-system-map.md` strict-auth contract.

## Admin ERP full test-and-fix (2026-12-10)

`/admin` — all 14 consolidated tabs and the 40 sub-tabs inside them: **TESTED & FIXED** on `audit/admin-full-test-fix-2026-12-10` (baseline commit `e6a7c3a`); nothing deployed or pushed. Twelve defects fixed (AD-01…AD-12, two of them P1: the bulk-import tab could never import, and saving e-mail settings silently re-enabled muted events). `test:orders:browser`, `test:print:browser`, `test:catalog:browser`, `test:vendors:browser` and the new `test:admin:panel` sweep are green; `test:admin:contracts` + `test:admin:api` (22 tests) are new. Full evidence: `pages/admin-full-test-fix-2026-12-10.md`.

## Latest Print Engine audit (2026-12-09)

`/admin` print engine and customer invoice: **IN PROGRESS / NOT RELEASE-READY** on `arena/8df9a2f8-panchabindu`; the historical DONE rows below refer to earlier audits, not current release readiness. See `pages/print-engine-report.md`. Shared CI workflow changed only to run the new customer-invoice access regression; no shared business or persistence module was modified.

> Maintained across every page audit. Updated: 2026-12-01 (Milestone M1 baseline on `audit/4-screens-2026-12-01`; prior update: 2026-11-24 / 2026-11-30 / 2026-12-01 § 5).

## 1. Pages Status

| Page | Route | Role | Status | Audit Branch | Date |
| --- | --- | --- | --- | --- | --- |
| Admin ERP — Full panel test-and-fix (all 14 tabs + 40 sub-tabs, HTTP contracts) | `/admin` | Super Admin + RBAC staff | **DONE (2026-12-10)** — AD-01…AD-12 fixed; 5 browser audits + new contract/API suites green (`pages/admin-full-test-fix-2026-12-10.md`) | `audit/admin-full-test-fix-2026-12-10` | 2026-12-10 |
| Homepage | `/` | Public Storefront Customer | **DONE** | `audit/home-2026-11-21` | 2026-11-21 |
| Shop / Search Catalog | `/shop`, `/search` | Public Storefront Customer | PENDING (smoke-checked as consumer) | — | — |
| Category Detail | `/category/:slug` | Public Storefront Customer | PENDING (smoke-checked as consumer) | — | — |
| Product Detail | `/product/:slug` | Public Storefront Customer | PENDING | — | — |
| Checkout | `/checkout` | Public / Customer | PENDING (smoke-checked as consumer) | — | — |
| Order Tracking | `/order-tracking`, `/order-tracking/:orderNo` | Public / Customer | PENDING (smoke-checked as consumer) | — | — |
| Customer Account | `/account` | Customer | PENDING | — | — |
| Contact | `/contact` | Public Customer | PENDING | — | — |
| Legal Pages | `/legal/:slug` | Public Customer | PENDING (smoke-checked as consumer) | — | — |
| Vendor Portal | `/vendor` (7 tabs, Login/2FA, Payout drawer, KYC, Support) | Vendor (RBAC) | **DONE** (`pages/vendor-portal-2026-12-05.md`) | `audit/vendor-portal-2026-12-05` | 2026-12-05 |
| Admin ERP — Orders Grid & 4 Sheets | `/admin` (Orders tab) | Admin / Staff / Super Admin (RBAC) | **DONE** | `audit/admin-orders-2026-11-21` | 2026-11-21 |
| Admin ERP — Orders Grid & Manual bKash Verification chain | `/admin` (orders_grid + today_screen queue) | Super Admin (review), staff RBAC | **TRACE DONE 2026-11-24** — `pages/orders-verification-trace-2026-11-24.md`; ORD-V03 needs user-run `test:payments`/`test:security` before PASS | `audit/admin-panel-2026-11-24` | 2026-11-24 |
| Admin ERP — Orders Grid live-view round (screenshot) | `/admin` (orders_grid) | Super Admin | **DONE** — OG-01 (duplicate tracking) and OG-02 (NONE placeholder) now enforced in `phase4a-service.ts` (cross-order uniqueness + placeholder regex); stale patch doc removed 2026-11-19. OG-03 self-approval override verified safe | `audit/admin-panel-2026-11-24` | 2026-11-24 |
| Admin ERP — Print Engine & Invoice Studio + Print Preview | `/admin` (Print & Invoice tab + Orders Print Preview) | Super Admin + Warehouse/Ops Staff (Part 3 server-redacted) | **DONE** | `audit/admin-print-engine-2026-11-21` | 2026-11-21 |
| Admin ERP — Product & Category Studio | `/admin` (Product Studio: 4 tabs, CSV Import, 4 modals) | Super Admin (catalog/category/CSV/media writes) + Marketing Manager (review moderation) | **DONE** (`pages/product-studio-2026-12-05.md`) | `audit/product-studio-2026-12-05` | 2026-12-05 |
| Admin ERP — Product & Category Studio (post-`5f4e1c9` re-audit, screenshot-driven) | `/admin` (`product_studio`) | Super Admin | **PARTIAL** — PS2-01..04 fixed & tested, PS2-05 (row vs roll-up stock contradiction) needs live payload (`pages/product-studio-2026-12-08.md`) | `audit/product-studio-2026-12-08` | 2026-12-08 |
| Admin ERP — Vendors & Payouts money-core (security trace) | `/admin` (vendors_hub + vendor_payouts) | Super Admin | PASS WITH KNOWN RISKS `[TRACED 2026-11-24]` | `audit/admin-panel-2026-11-24` | 2026-11-24 |
| Admin ERP — Courier 360 (accounts / bulk CSV / district rates) | `/admin` (courier_360) | Super Admin | **DONE** — CR-01/02/03 applied (see §2); stale patch doc removed 2026-11-19. Trace: `pages/courier360-trace-2026-11-24.md` | `audit/admin-panel-2026-11-24` | 2026-11-24 |
| Admin ERP — Full panel inventory + Threat Matrix (Step A+B) | `/admin` (all 15 tabs mapped) | Super Admin + RBAC staff | **INVENTORY + THREATS DONE** (see `pages/admin-panel-threats-2026-11-24.md`) | `audit/admin-panel-2026-11-24` | 2026-11-24 |
| Admin ERP — Remaining Tabs (Today screen actions, Smart Order Entry, Finance, CRM, Messaging, Sync, Users/RBAC, Control Center, Phase5, Analytics, Vendors/Payouts, Courier 360, Orders) | `/admin` (all 17 tabs) | Super Admin + RBAC staff | **FIXED & AUDITED 2026-11-30** (`pages/admin-full-audit-2026-11-30.md`) | `audit/admin-panel-full-2026-11-30` | 2026-11-30 |
| Admin ERP — 02. ORDERS — Orders Grid & Verification (`orders_grid`) | `/admin` (`orders_grid` + 4 sheets + Message Studio) | Admin / Marketing / Packaging / Super Admin (RBAC) | **DONE** (`pages/orders-grid-2026-12-05.md`, commit `b1c1b77`) | `audit/4-screens-2026-12-01` | 2026-12-05 |
| Admin ERP — 02. ORDERS — Smart Order Entry (`smart_order_entry`) | `/admin` (`smart_order_entry`) | Admin / Marketing / Super Admin (RBAC) | **DONE** (`pages/smart-order-entry-2026-12-05.md`, commit `d318764`) | `audit/4-screens-2026-12-01` | 2026-12-05 |
| Admin ERP — 06. COURIER — Courier 360, Manifest & Rates (`courier_360`) | `/admin` (`courier_360` + Receivables + Bulk CSV + District Rates) | Super Admin / Packaging / Marketing (RBAC) | **PROVIDED NOW (2026-12-01 re-audit)** — QUEUED for M4 | `audit/4-screens-2026-12-01` | 2026-12-01 |
| Admin ERP — 10. PRINT & INVOICE — Print Engine & Invoice Studio (`print_engine`) | `/admin` (`print_engine` + `OrderPrintPreviewSheet` + `/api/print/:orderNo`) | Super Admin (full) / Warehouse & Ops Staff (Part 3 redacted) | **DONE** (`pages/print-engine-2026-12-05.md`) | `audit/print-engine-2026-12-05` | 2026-12-05 |
| Admin ERP — Consolidation & FE-BE Upgrade (`dashboard`, `sync_health`, `finance_product360`, `crm_contacts`) | `/admin` (15 consolidated tabs) | Super Admin + RBAC staff | **DONE** (`pages/admin-consolidation-2026-12-05.md`) | `audit/admin-consolidation-2026-12-05` | Admin ERP — 08. VENDORS — overview (সার্বিক হিসাব) tab, screenshot-driven | `/admin` (`vendors` → overview) | Super Admin (screenshot) + RBAC staff (fallback path) | **DONE (2026-12-08)** — VD-01..03 fixed & render-tested (`pages/vendors-dashboard-2026-12-08.md`) | `audit/vendors-dashboard-2026-12-08` | 2026-12-08 |
| Admin ERP — 06. COURIER — Courier 360, Manifest & Rates (`courier_360`) | `/admin` (`courier_360` + Receivables + Bulk CSV + District Rates) | Super Admin / Packaging / Marketing (RBAC) | **AUDIT IN PROGRESS (2026-12-08)** — CR2-01..05 fixed & unit-tested, CR2-06/07 deferred (`pages/courier-360-2026-12-08.md`); browser pass still needs a super-admin session | `audit/courier-360-2026-12-08` | 2026-12-08 |
| Admin ERP — Messaging Hub (`messaging_hub`) | `/admin` (`messaging_hub`: Customer Inbox, Vendor Inbox, Templates & Automation) | Super Admin (vendor inbox, automation, templates) + Marketing (preview/template RBAC) | **DONE (2026-12-08)** — MSG2-01 (stuck generator selection), MSG2-02 (44px/16px) and MSG2-03 (super-admin template editor + schema bounds) fixed (`pages/messaging-hub-2026-12-08.md`) | `audit/messaging-hub-2026-12-08` | 2026-12-08 |

## 2. Shared Files Modified (Blast Radius Log)

| File | Reason | Known Consumers | Post-Fix Consumer Check |
| --- | --- | --- | --- |
| `artifacts/api-server/src/app.ts` | Disable `X-Powered-By`, add security headers (`nosniff`, `Referrer-Policy`, `Permissions-Policy`), restrict wildcard CORS to allowlist, add `1mb` body limit | All `/api/*` endpoints | `[EXECUTED]` `test:home:api`, `test:orders:api`, `test:domain` |
| `artifacts/api-server/src/routes/page-data.ts` | Reject overlong (`>512`) and malformed percent-encoded `pagePath` with `400 INVALID_PATH` (`no-store`) instead of `503` crash | All SPA routes via `App.tsx` | `[EXECUTED]` `test:home:api`, `test:home:browser` consumer routes |
| `artifacts/api-server/imported/app/api/storefront/route.ts` | Validate `districtId`, `weightGrams`, `subtotalPoisha`, `slug`, `category` bounds to prevent `NaN` / negative quote responses | Homepage, Checkout, Shop, Category | `[EXECUTED]` `test:home:api` (6 abuse cases + valid quote) |
| `artifacts/api-server/imported/src/lib/admin/phase4a-service.ts` | Enforce strict `http:`/`https:` URL check (no control chars, no embedded credentials) in `updateOrderCourierMeta` and `executeOrderGridAction` (`attach_tracking`) | All `/api/admin/workspace` courier/order mutations | `[EXECUTED]` `test:orders:api` (5 malicious URL probes blocked), `test:domain` |
| `artifacts/panchabindu/src/components/ui/responsive-sheet.tsx` | Measure sticky `body > [role="status"]` preview banner height and offset overlay, desktop `top`, and mobile `max-h` via `--preview-banner-h` so zero drawers clip | All Admin ERP sheets + Storefront drawers | `[EXECUTED]` `test:orders:browser` (all 4 sheets on desktop & mobile), `test:home:browser` |
| `artifacts/panchabindu/src/styles/tokens.css` & `src/index.css` | Boost `--color-muted` (`#52525B`), `--color-info` (`#1D4ED8` for `>=4.5:1` on `bg-info/10`), & light semantic tokens to WCAG 2.1 AA contrast; extend mobile/coarse-pointer `16px` input font-size rule globally to prevent iOS auto-zoom | All Storefront (`.storefront-theme` keeps `--color-info: #1B4332`) and Admin ERP pages | `[EXECUTED]` `test:orders:browser`, `test:print:browser`, `test:catalog:browser`, `admin-full-panel-audit-browser.mjs` (0 contrast violations, 0 `<16px` inputs) |
| `artifacts/panchabindu/src/lib/admin/order-management.ts` & `src/lib/courier/bulk-csv-exporter.ts` | Harden `isSafeHttpUrl` (no control chars or embedded credentials) and `escapeCsvCell` (OWASP CSV formula injection including `|` and leading whitespace/control chars) | `OrdersGridMinimal`, `OrderDispatchSheet`, `OrderDetailsSheet`, `CourierBulkCsvPanel` | `[EXECUTED]` `audit:eslint:orders`, `test:orders:browser`, `test:domain` |
| `artifacts/api-server/imported/src/lib/security/workspace-policy.ts` & `artifacts/panchabindu/src/lib/security/workspace-policy.ts` | Align `generate_print_slips` with `print_engine:create` (`super_admin`, `packaging_manager`, `order_moderator`); keep `vendor` & `marketing_manager` denied and `update_print_config` `super_admin`-only | All `/api/admin/workspace` operations + RBAC snapshot | `[EXECUTED]` `phase1-reconciliation.test.ts`, `phase4b.test.ts`, `workspace-rbac-snapshot.test.ts` (Test 1 PASS), `test:print:api` |
| `artifacts/api-server/imported/src/lib/admin/phase4b-service.ts` & `artifacts/panchabindu/src/lib/admin/phase4b-service.ts` | Enforce server-side `internalPart3: null` redaction + disable vendor sort oracle + filter `PRINT_FINANCE` events for non-`super_admin`; cap batch (`<=100`), deduplicate `orderNos`, surface top-level `printCount`/`lastPrintedAt`/`lastPrintedBy`/`printEvents`, enforce strict bounds + `PRINT_TEMPLATE_UPDATED` audit log in `updatePrintTemplateConfig` | `PrintEnginePanel`, `OrderPrintPreviewSheet`, `/api/admin/workspace` | `[EXECUTED]` `test:print:api`, `test:orders:api`, `phase4b.test.ts`, `phase1-reconciliation.test.ts` |
| `artifacts/api-server/imported/app/api/admin/workspace/route.ts` & `artifacts/api-server/imported/app/api/print/[orderNo]/route.ts` | Tighten Zod schemas for `generate_print_slips`, `update_print_config`, `upsert_product`, `delete_product`, and `upsert_category`; validate `orderNo` length (`1..64`) on `/api/print/:orderNo` | `/api/admin/workspace`, `/api/print/:orderNo` | `[EXECUTED]` `test:catalog:api`, `test:print:api`, `test:orders:api` |
| `artifacts/api-server/imported/src/lib/db/repository.ts` & `artifacts/panchabindu/src/lib/db/repository.ts` | Convert `deleteAdminProduct` to always soft-archive (`status = 'archived'`, `isFeatured = false`); add linear control-char & length guards on product/category mutations; enforce unique category `slug` collision check | Product & Category Studio, Storefront catalog, Orders, Inventory | `[EXECUTED]` `test:catalog:api`, `test:home:api`, `test:home:browser`, `test:domain` |
| `artifacts/api-server/imported/src/lib/media/catalog-import.ts` & `artifacts/api-server/imported/src/lib/admin/phase6-service.ts` | Hoist category/vendor lookup `Set`s out of CSV row loop, add linear control-char & length caps, add `structuredClone` rollback on mid-batch commit error; enforce `hasModulePermission(ctx, 'catalog', 'update')` & `isFirstLoginGateCleared(ctx)` in `moderateProductReview` | `/api/catalog/import`, `CatalogImportPanel`, Review Moderation | `[EXECUTED]` `audit:eslint:catalog`, `test:catalog:api` |
| `artifacts/panchabindu/src/components/admin/product-studio-panel.tsx` & `catalog-import-panel.tsx` | Remove `window.alert`/`confirm` (inline Archive Confirmation dialog + dismissible status banners), fix sticky preview banner clearance across all 4 modals, lock existing variant stock read-only with audit hint, remove fake cotton spec injection + add spec remove button, role-gate catalog writes, fix EN/BN copy & pluralization, wire `useId()` `htmlFor`/`id` + `tablist`/`tabpanel` ARIA, enforce `>=16px` mobile inputs & `44px` touch targets | Product & Category Studio (4 tabs, CSV Import, 4 modals) | `[EXECUTED]` `audit:eslint:catalog`, `test:catalog:browser` (9 viewports, 9 Axe 0-violation scans) |
| `artifacts/panchabindu/src/components/admin/print-engine-panel.tsx` & `order-print-preview-sheet.tsx` | Add `resolveSafeQrUrl` + `sanitizePrintableClone` DOM/iframe sanitizer + `safeStoreUrl` product thumbnail guard + `cleanupTimer` leak fix; role-gate Part 3 & `Template settings` tab; fix `2 selected` spacing, full-width footer input, `16px` mobile inputs, `44px` touch targets, accessible `<label>` cards & `tablist`/`tabpanel` ARIA; upgrade `Print History` with empty state + audit timestamps/operators/events | `PrintEnginePanel`, `OrderPrintPreviewSheet` | `[EXECUTED]` `audit:eslint:print`, `test:print:browser`, `test:orders:browser` |
| `artifacts/panchabindu/src/lib/storefront/product-image.ts` | Enforce strict URL allowlist (relative `/` without `//` or control chars, or credential-free `https:`); block `javascript:`, `data:`, `vbscript:` | `HomepageClient`, `ProductCard`, `StorefrontShell`, `ProductDetailClient`, `CheckoutClient`, `ShopCatalogClient`, `CategoryDetailClient` | `[EXECUTED]` `tsx` XSS assertions + `test:home:browser` |
| `artifacts/panchabindu/src/components/storefront/storefront-shell.tsx` | Remove public `/admin` & `/vendor` links; remove dead horizontal scroll code; fix `<1280px` `/` search shortcut; clear query on category pick; sanitize `whatsapp`/`tel:`/`socialLinks`; fix Axe labels, contrast, and `44px` touch targets | All 9 public storefront pages | `[EXECUTED]` `test:home:browser` on `/`, `/shop`, `/category/traditional-wear`, `/checkout`, `/order-tracking`, `/legal/about` |
| `artifacts/panchabindu/src/components/storefront/product-card.tsx` | Fix `justAdded` timeout leak on unmount; sanitize `variant.imageUrl`; upgrade Wishlist & Quick-Add to `44px` touch targets + `aria-pressed`; boost muted text contrast | `HomepageClient`, `ShopCatalogClient`, `CategoryDetailClient` | `[EXECUTED]` `test:home:browser` on `/`, `/shop`, `/category/traditional-wear` |
| `artifacts/api-server/imported/app/api/admin/auth/route.ts` (AUTH-01) | Login/first-login-complete response bodies no longer echo the full admin session token; HttpOnly cookie is the sole carrier (csrf token kept in body for double-submit CSRF). Enrollment (600s) branch unchanged. | `/api/admin/auth` + every admin/vendor API route (cookie-first token read), vendor portal auth, admin login flow tests | `[EXECUTED]` `test:security` (`12/12` files, `61/61` tests), `admin-auth-csrf-abuse.test.mjs` (`5/5`) PASS |
| `artifacts/api-server/imported/src/lib/security/self-service-security.test.ts` | AUTH-01 regression test — reads session token from `set-cookie` header, asserts JSON body no longer contains `sessionToken` | test:security suite | `[EXECUTED]` `test:security` (`self-service-security.test.ts` `1/1` PASS) |
| `artifacts/panchabindu/src/components/admin/courier-receivables-panel.tsx` (`CR-01`, `CR-02` & mobile/catch) | Fix Net-Receivable formula label, BN/EN singular/plural parcel copy, `text-base md:text-sm` mobile input sizing, and `catch` error handling in `handleQuickParcelStatus` | Courier 360 accounts sub-view | `[EXECUTED]` `typecheck`, ESLint (`0` warnings), `admin-full-panel-audit-browser.mjs` PASS |
| `artifacts/panchabindu/src/components/admin/courier-and-escrow-panel.tsx`, `sync-health-panel.tsx`, `phase4c-panels.tsx` & `admin-erp-client.tsx` (`CR-03`, a11y, AUTH-01, Phase5, dead code) | Remove dead props (`CR-03`), fix `htmlFor`/`id`/`aria-label`/plain-string `<option>` labels, remove scroll traps & `opacity-80` contrast issue, fix stale ESLint comments, complete `AUTH-01` sessionStorage token removal, replace `window.confirm`/`prompt` with `<ResponsiveSheet>` & inline form, un-blank `Phase5ReadinessPanel`, lazy-load `/admin` & `/vendor` in `App.tsx`, delete 5 unused admin panels, suppress `ConsentBanner` on admin/vendor | All 17 `/admin` tabs + `/vendor` + Storefront `App.tsx` | `[EXECUTED]` `typecheck`, ESLint (`0` errors / `0` warnings), `admin-full-panel-audit-browser.mjs` (`0` Axe violations across all 17 tabs, 9 viewports) PASS |
| `artifacts/api-server/imported/src/lib/admin/phase4a-service.ts` (`OG-01`, `OG-02`, `CRM-01`), `phase4b-service.ts`, `phase4c-service.ts` (x2), `phase6-service.ts` (x2), `phase7-service.ts`, `repository.ts` (x2), `workspace-policy.ts` (x2) | Enforce tracking uniqueness & reject placeholder codes (`OG-01`/`OG-02`); enforce fraud blacklist in storefront, order edit, & abandoned-cart recovery (`CRM-01`); remove `orders[0]`/`templates[0]` preview fallbacks (`MSG-01`/`MSG-02`); redact non-`super_admin` `internalVendorSku`/`supplierCostPoisha` (`StockIntakeVariantDTO`); gate `set_product_status` to `super_admin` & align `workspace-rbac-snapshot.md` | All admin workspace routes, order creation, stock intake, RBAC snapshot tests | `[EXECUTED]` `test:security` (12/12 files), `test:catalog:visibility`, `typecheck` PASS |
| `artifacts/panchabindu/src/lib/admin/order-management.ts` (`OG-02`) | Reject placeholder tracking codes (`N/A`, `none`, `pending`, `-`, etc.) in `validateDispatchInput` | `OrderDispatchSheet`, `OrderDetailsSheet`, `OrdersGridMinimal` | `[EXECUTED]` `audit:eslint:orders` & `test:security` PASS |
| `artifacts/api-server/imported/app/api/admin/{customer-privacy,analytics,vendors,vendor-payouts}/route.ts`, `/api/vendor/onboarding/route.ts`, `diagnostics.ts`, `vendor-workspace-service.ts`, `vendor-admin-service.ts` | Enforce POST CSRF & cookie-first `session.roleSlug === actor.roleSlug` on `customer-privacy` and `.strict()`/`.max()` on `vendors`; restrict `/api/admin/analytics` GET to `super_admin`; mask `payoutAccountNo` in request DTOs (`VP-01`); whitelist 15 onboarding keys (`VP-02`); bound `diagnostics` `bodyProbe` at 1 MiB (clean `413` drain) & redact production `database.error` + env var name | Admin privacy, analytics, vendor portal, diagnostics, Customer 360 (`adminFetch`) | `[EXECUTED]` `test:analytics` (37/37), `test:domain` (25/25), `test:vendors` (25/25), `test:vendor-profile` (3/3), `admin-auth-csrf-abuse.test.mjs` (5/5), `vercel-handler.test.mjs` (3/3), `typecheck` PASS |

| `artifacts/api-server/imported/app/api/admin/workspace/route.ts` (CAT-VIS-01) | Expose `stockIntakeVariants` (all non-vendor roles) for the stock-receiving pickers; add `set_product_status` operation (audit-logged `PRODUCT_PUBLISHED` / `PRODUCT_STATUS_CHANGED`); seed the phase-4B document at the start of every mutation so the first product save on a cold runtime no longer fails with "সক্রিয় ভেন্ডর পাওয়া যায়নি" | Admin workspace GET (all tabs), Vendors Hub stock intake, Finance QC receipt, Product Studio save | `[EXECUTED]` `test:catalog:visibility`; preview: fresh runtime first POST → `success:true`; draft→active via one click → product appears in `/api/storefront` | 
| `artifacts/api-server/imported/src/lib/admin/phase4c-service.ts` (CAT-VIS-01) | `StockIntakeVariantDTO` + `buildStockIntakeVariants` (newest product first, drafts and zero-stock rows kept) + `computeStockIntakeVariants` (vendor role → `[]`) | `/api/admin/workspace` snapshot, client mirror type | `[EXECUTED]` `test:catalog:visibility` (3 server cases) | 
| `artifacts/api-server/imported/src/lib/db/repository.ts` (CAT-VIS-01) | New `setAdminProductStatus(productId, status)` — publishes/unpublishes/archives without touching price or stock | `set_product_status` route branch, Product Studio publish button | `[EXECUTED]` preview draft→active round trip (`HTTP 200`, storefront count 4→5) | 
| `artifacts/api-server/imported/src/lib/security/workspace-policy.ts` + `artifacts/panchabindu/src/lib/security/workspace-policy.ts` | Register `set_product_status: ['catalog', 'update']` in both copies (fail-closed allowlist) | Every admin workspace mutation | `[EXECUTED]` publish call as super admin returned 200; unknown-op guard unchanged | 
| `artifacts/panchabindu/src/components/admin/product-studio-panel.tsx` + `src/lib/admin/product-visibility.ts` (CAT-VIS-02) | Bilingual storefront-visibility chip per row ("ওয়েবসাইটে দৃশ্যমান" / "ড্রাফট — ওয়েবসাইটে দেখা যাচ্ছে না"), one-click "লাইভ করুন" with confirm, live/draft summary strip, post-save draft warning banner with inline "এখনই লাইভ করুন", status-select hint | Admin Product Studio (catalog tab + editor) | `[EXECUTED]` `test:catalog:visibility` (6 helper + 3 render cases), `audit:eslint:catalog`, modules served by Vite dev (`200`) | 
| `artifacts/panchabindu/src/components/admin/vendors-hub-panel.tsx`, `phase4c-panels.tsx`, `admin-erp-client.tsx`, `src/lib/admin/stock-intake-options.ts` (CAT-VIS-01) | Stock-intake and QC variant pickers now use `stockIntakeVariants` with Product 360 only as fallback; labels show SKU · product (variant) · stock · draft/active, Bangla digits, "নতুন" marker for ≤7-day-old products | Vendors Hub (panel + vendor profile intake), Finance QC receipt | `[EXECUTED]` `test:catalog:visibility` (6 picker cases); preview snapshot `stockIntakeVariants: 8` rows with the new draft product first |
| `artifacts/api-server/imported/src/lib/vendor/vendor-commission-core.ts` & `vendor-workspace-service.ts` (`VND-01`..`VND-03`) | Zero realized commission/payable/net-sale on `cancelled`/`reversed` rows; fix double-subtracted `clawbackDebtPoisha` in `totalOwedPoisha`; validate `images`/`imageUrl` media URLs | `/vendor` (`VendorClient`, `CommissionHistoryTab`, `ProfileTab`), `/admin` (`VendorCommissionPanel`, `/api/admin/vendor-commissions`) | `[EXECUTED]` `test:vendors` (`25/25`), `test:vendors:commission` (`11/11`), `vendor-routes.test.ts` (`16/16`) |
| `artifacts/panchabindu/src/components/vendor/kyc-panel.tsx` & `support-panel.tsx` (`VND-02`, `VND-05`) | Use `localizedFetch(..., 'admin')` in `vendor` mode, safe `sessionStorage` CSRF read, mount cleanup guards, skeleton loading, `44px` touch targets, `text-base md:text-sm` inputs | `/vendor` (`VendorClient` Support & Profile), `/admin` (`VendorsHubPanel` KYC tab) | `[EXECUTED]` `audit:eslint:vendor`, `test:vendors:browser`, `vendor-kyc.test.ts` (`4/4`) |
| Print Engine & Print Preview (`print-engine-panel.tsx`, `order-print-preview-sheet.tsx`, `phase4b-service.ts`, `/api/print/[orderNo]/route.ts`, `workspace/route.ts`, `repository.ts` [x2], `orders-grid-minimal.tsx`) (`PRT-01`..`PRT-10`) | Enforce `.strict()` + control-char + `Cache-Control: private, no-store` + repeat `PRINT_FINANCE` `422 REPRINT_REASON_REQUIRED` on `/api/print/:orderNo`; restore missing `ORD-261106-0002` seeded `orderLines` (`BG-WAL-203`, `BG-HNY-205`); sanitize slip `imageUrl`, strip all `data:` URLs + inject iframe CSP; add `transform: scale()` fallback & `PrintItemThumb` broken-image hide; remove dangling `PATHAO ·` dot, clamp `safePart1H`, fix height draft inputs & History Reprint filter clear, fix `44px` tablet/mobile `<select>` touch targets, complete EN labels & WCAG AA tokens | `PrintEnginePanel`, `OrderPrintPreviewSheet`, `OrdersGridMinimal`, `/api/admin/workspace`, `/api/print/:orderNo` | `[EXECUTED]` `audit:eslint:print`, `audit:eslint:orders`, `isolated-domain-tests.mjs audit` (`16/16`), `test:print:api` (`6/6`), `test:print:browser` (9 viewports + Axe `0`), `compile_applet`, `lint_applet` |
| Product & Category Studio (`product-studio-panel.tsx`, `catalog-import-panel.tsx`, `repository.ts` x2, `/api/admin/workspace/route.ts`, `/api/catalog/import/route.ts`, `/api/media/**`) (`PS-01`..`PS-07`) | Enforce `100..100_000g` weight parity, `.strict()` schemas, control-char guards, `INVALID_JSON` 400, `private, no-store`, preserve slugs on edit, remove fake default specs injection, default `status: 'draft'` / `isFeatured: false`, fix new-draft banner `publishProductId`, EN review statuses, semantic tokens, `44px` CSV/banner targets, delete dead FE `catalog-import.ts` | `ProductManagementStudioPanel`, `CatalogImportPanel`, `/api/admin/workspace`, `/api/catalog/import`, `/api/media`, Storefront catalog | `[EXECUTED]` `audit:eslint:catalog`, `typecheck`, `test:catalog:visibility` (`19/19`), `catalog-import.test.ts` (`2/2`), `test:catalog:api` (`7/7`), `test:catalog:import-weight` (`2/2`), `test:catalog:browser` (9 viewports + 9 Axe `0`), Chromium/Firefox/WebKit regression, Semgrep (`0`), `build`, `audit:gitleaks` (`0`) |
| Product & Category Studio re-audit (`product-studio-panel.tsx`, `product-studio-stock.test.ts`, `vendors-hub-panel.tsx`, `vendor-tabs.tsx`) (`PS2-01`..`PS2-04`) | Pair the retail range with the matching supplier-payable range; exclude `archived` products from the sellable/reserved/low/out strip; claim bulk-upload results per entry instead of per filename; label the `createdAt` date in the roll-up column. Plus P0 merge-artifact repair on `main`: 4 × `export export function` and duplicated `vis` / `VIS_LABEL_KEYS` declarations (byte-identical, behaviour-neutral) | `ProductManagementStudioPanel`; `AdminStockIntakeForm`/`VendorRequestRow`/`NewVendorForm`/`MultiSupplierOffersSection`; vendor products tab | `[EXECUTED]` `audit:eslint:catalog` (0), `typecheck` (4/4, was 2 before repair), `test:catalog:visibility` (31/31 incl. 2 new). Browser matrix NOT run (no admin session) |
| Admin Consolidation (`admin-command-dashboard.tsx`, `admin-erp-client.tsx`, `sync-health-panel.tsx`, `analytics-panel.tsx`, `finance-panel.tsx`, `phase4c-panels.tsx`, `crm-contacts-panel.tsx`, `customer-az-profile-view.tsx`, `customer-privacy-sections.tsx`, `primitives.tsx`, `phase4c-service.ts` x2, `workspace/route.ts`) | Merge `today_screen` into `dashboard`; merge `analytics` into `sync_health` under `settings` & delete dead `MessagingAutomationAndSheetsPanel`; remove `product360` overview from Finance, expose Escrow Liability + Operating Expenses + Flash Campaigns + Promo Active toggle + Refund Resolve + `!` `FunctionInfoBadge` explainers; align `high_risk >= 60`, add CRM 5-KPI/District/CSV/Pagination/Cart filters & Privacy error propagation | `/admin` (all 15 consolidated tabs), Customer 360 Privacy, `/api/admin/workspace`, `/api/admin/analytics`, `/api/admin/system-health` | `[EXECUTED]` ESLint (`0`), `typecheck` (4/4), `test:dashboard` (`15/15`), `test:analytics` (`37/37`), `test:payments` (`4/4`), `phase4c.test.ts` (`5/5`) + `phase7.test.ts` (`6/6`), `test:orders:api` (`8/8`), `crm-blacklist-enforcement` (`3/3`), `admin-full-panel-audit-browser.mjs` (3 browsers x 9 viewports + 15 tabs + Axe `0`), Semgrep (`0`), `build` (`0`), `audit:gitleaks` (`0`) |
| `artifacts/panchabindu/src/components/admin/vendors-overview-tab.tsx` (VD-01..03) | Show `—` + a role hint instead of a fabricated `৳ 0` when purchase cost is redacted; add an `role="status"` estimate notice when `/api/admin/vendors` totals are missing; fix the EN caption for net sales | `vendors-unified-panel.tsx` only (page-scoped) | `[EXECUTED]` `vendors-overview-tab.test.ts` (3/3), `typecheck`, `test:vendors` |
| `artifacts/panchabindu/src/components/admin/courier-receivables.ts`, `courier-receivables-panel.tsx`, `courier-and-escrow-panel.tsx`, `courier-bulk-csv-panel.tsx`, `admin-erp-client.tsx` (CR2-01..05) | Strip the stale delivery timestamp on status revert; stop manual `settled` without a remittance; validate district-rate input and surface server/network errors; send an explicit order list to geo auto-sync; pass `siteSettings` into the embedded CSV studio | Courier 360 tab + `test:contracts` courier test | `[EXECUTED]` `courier-receivables.test.ts` (5/5), `typecheck` (4/4), ESLint `--max-warnings=0` (0) |
| `artifacts/panchabindu/src/components/admin/messaging-hub-panel.tsx` + new `messaging-selection.ts` (MSG2-01/02) | Re-validate the order/template selection against the option list that actually arrived (a stuck `''` disabled Generate; a stale event key previewed a template that was not on screen); raise filter chips and call/WhatsApp links to 44px; keep mobile inputs at 16px | Messaging Hub tab + `test:messaging` | `[EXECUTED]` `messaging-hub-panel.test.ts` (4/4), `typecheck` (4/4), ESLint `--max-warnings=0` (0) |
| `artifacts/panchabindu/src/components/admin/messaging-hub-panel.tsx` + new `messaging-template.ts`, `api/admin/workspace/route.ts` (MSG2-03) | Super-admin template editor that always posts the complete template record (the route blanks omitted fields), validates BN/EN length and delay client-side, and enforces the same bounds in the Zod schema | Messaging Hub Templates tab + `test:messaging` | `[EXECUTED]` `test:messaging` (9/9), `typecheck` (4/4), ESLint `--max-warnings=0` (0) |
| `artifacts/api-server/imported/src/lib/admin/phase4b-service.ts` (`computeCourierProviderFees`, CR2-07) | Accrued fee basis for courier receivables: remittance fees plus delivered/settled parcel charges not covered by a parcel-linked, order-linked or standalone batch remittance | Courier 360 receivable cards (`courier-receivables-panel`, `courier-and-escrow-panel`, workspace `courierAccountsSummary`) | `[EXECUTED]` `test:courier:fees` (6/6), `typecheck` (4/4), ESLint 0 errors / same 11 pre-existing warnings |
| `artifacts/api-server/imported/src/lib/pdf/bangla-typesetter.ts` + `scripts/pdf-engine-spike.ts` + `src/assets/fonts/NotoSansBengali-Regular.ttf` (PDF-v2 P0) | Server-side Bangla PDF engine proven: HarfBuzz shaping, vector glyphs, Code128 + QR, 50-order ZIP; deps `pdf-lib`/`harfbuzzjs`/`jszip`/`bwip-js`/`fontkit` (+ dev `jsqr`) | Future two-page order PDF (Page 1 invoice/sticker, Page 2 internal report); nothing user-facing changed yet | `[EXECUTED]` spike (A4 595.28x841.89, QR round-trip, 34.6 KB/PDF, 50 PDFs + ZIP 4.8 s/1.46 MB/RSS 262 MB), api-server `typecheck` 0, ESLint 0 |
| `supabase/migrations/0012_print_v2.sql` (+ rollback) & `imported/src/lib/admin/order-financials.ts` (PDF-v2 P1) | Additive schema for the two-page document (customer alt phone/carrier, product vs coupon discount split, additional charge, `order_packaging` with 9 checklist flags, `courier_configs`, immutable `print_snapshots`, `print_logs` copy/file/snapshot columns, `custom` courier provider) and one pure ledger helper so the PDF cannot disagree with the workspace numbers | Page 1 payment summary + packaging checklist; Page 2 supplier split + estimated vs actual profit | `[EXECUTED]` `test:order:financials` (8/8), api-server `typecheck` 0, ESLint 0 | SQL not executed (`[ASSUMED]` — no Postgres in this environment) |

## 3. Deferred Issues Log (Out-of-Scope Pages — Do Not Fix Until Provided)

| Target Page / Area | Issue | Severity | Suggested Fix |
| --- | --- | --- | --- |
| `/admin` Vendors & Payouts (`workspace-rbac-snapshot.test.ts`) | ~~8 vendor/payout UI mutations not in snapshot~~ | **RESOLVED (2026-11-30)** | Fixed on `audit/admin-panel-full-2026-11-30`: snapshot test maps `/api/admin/vendors` + `/api/admin/vendor-payouts`, CRLF normalized, `set_product_status` & `verify_advance` added. |
| `scripts/src/preview.test.mjs` | Subtest 2 hardcodes legacy Chromium path `/repl/tools/bin/chromium`, failing in containers where Playwright installs Chromium under `/ms-playwright/` | **P2** | Fallback to `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` or default Playwright binary when `/repl/tools/bin/chromium` is absent. |
| `metadata.json` & `artifacts/panchabindu/index.html` | Public HTML `<title>` and meta description contain internal phrase `"Multi-Vendor Consignment F-Commerce & ERP"` / `"Panchagarh"` instead of customer-facing `"Panchindu"` storefront copy | **P2** | Deferred per AI Studio platform constraint (do not rename `metadata.json` or desync `index.html`). Update manually in production deployment metadata. |
| Dev/Build Dependencies (`bun.lock`) | `bun audit` reports 2 moderate dev/build-only advisories (`esbuild`, `postcss-selector-parser` on legacy bun.lock) | **P3 (PNPM CLEAN)** | `pnpm audit` exits 0 (`No known vulnerabilities found`) on `pnpm-lock.yaml`; remove stale `bun.lock` if switching strictly to pnpm. |
| Dev tooling — Vite (SEC-01) | ~~`vite 7.3.2` dev-server RCE `GHSA-p4f5-76q4-ffq7`~~ | **RESOLVED (2026-11-30)** | Workspace runs Vite `8.3.8`; `pnpm audit` reports 0 vulnerabilities. |
| `/admin` vendors_hub — Money & Supply | Payout-hold totals may be overstated after zero-amount `PAYOUT_DISBURSED` entries (known-limitations.md); roll-forward not reconciled to GL | **P3** | Reconciliation design decision needed from owner before changing ledger math. |
| `/admin` vendors_hub — vendor-control reset (VEN-01) | ~~`resetVendorControls()` discards `actorUsername`~~ | **RESOLVED (2026-11-30)** | Caller `adminResetVendorCapabilities` logs `VENDOR_CAPABILITIES_RESET` audit event with `actor`; unused param removed from `resetVendorControls`. |
| Money engine duplication (DUP-01) | `artifacts/panchabindu/src/lib/money.ts` and `artifacts/api-server/imported/src/lib/money.ts` are byte-identical 23,265 B copies kept in sync by hand | **P4** | Add a parity test asserting both files match, or move to a shared workspace package. |
| Orders — verified payment entity (ORD-V01) | No separate `payment_transactions` entity; verified advance lives as `orders.advancePaidPoisha` increment + journal (planning B6 PARTIAL). Atomic in doc-store today; normalized schema is Phase D | **P2 (design-gap)** | Phase D additive `payment_transactions` migration per planning doc 04 §2 — owner decision required. |
| Orders — payment states (ORD-V02) | No `needs_clarification`/`disputed` payment states (B7); maker-checker threshold not owner-configurable (B5) | **P3 (design-gap)** | Phase D planning decisions D-05/D-06 scope. |
| Orders — refund coverage (ORD-V03) | ~~Refund maker-checker test coverage recorded UNVERIFIED~~ | **RESOLVED (2026-11-30)** | `[EXECUTED]` `test:payments` (`5/5` files, `15/15` tests) + `test:security` (`12/12` files, `61/61` tests) PASS. |
| Storefront Homepage (`/`) | Pre-existing `test:home:browser` findings: `844x390` landscape language button height (`40px < 44px`), `.text-ink/65` contrast (`3.9:1`), and language toggle `label-content-name-mismatch` | **P2** | Out of `/admin` scope; fix in storefront header/homepage-client on next `/` maintenance pass. |
| Orders — dual approval entry points (ORD-V04) | `review_manual_bkash` and staff `MFS_INPUT_*` flow both post approvals for the same money event; both audit-log but dual path is a consolidation candidate | **P4** | Finance module round: unify to a single approval service function. |
| Orders Grid — Google Translate overlay (OG-04) | Screenshot shows a Google Translate floating widget overlapping the admin header; app does not ship one `[TRACED]` — most likely reviewer's browser extension. If it persists in a clean incognito session, treat as injected third-party script (e-skimming class) and escalate to P0 security review. | **P4 (ASSUMED)** | User verifies in incognito with extensions disabled. |
| Security suite (`phase1-reconciliation.test.ts` & `workspace-rbac-snapshot.test.ts`) | Pre-existing 2 failures on branch (`send_test_notification_email` and `update_notification_email_settings` in `workspace/route.ts` not synced into `WORKSPACE_ACTIONS` in `workspace-policy.ts` / RBAC snapshot from earlier `EMAIL-01` feature commit). | **P2 (pre-existing)** | Add both notification operations to `WORKSPACE_ACTIONS` (FE & BE) + RBAC snapshot table cleanly on Control Center / System & Security audit. |
| Sandbox E2E script (`scripts/src/sandbox-smoke.mjs:38`) | Passes raw Windows `require.resolve('tsx/esm')` path to `fork` `execArgv` `--import` without `pathToFileURL`, causing all 18 tests in `test:sandbox` to exit `ERR_UNSUPPORTED_ESM_URL_SCHEME` on Windows Node 26. | **P3 (tooling)** | Wrap `require.resolve('tsx/esm')` in `pathToFileURL(...).href`. |
| Print Preview & Courier 360 (`order-print-preview-sheet.tsx`, `courier_360`) | ~~Offline broken external thumbnail placeholder in `OrderPrintPreviewSheet`~~ (`courier_360` M4 still queued) | **PARTIAL — M5 FIXED (`PrintItemThumb` + iframe cleanup 2026-12-05); M4 (`courier_360`) pending** | Verify `courier_360` in M4 pass. |
| Dev tooling — `cross-spawn@7.0.6` (`GHSA-ghv9-86vm-4v8m`, M1 2026-12-01) | `osv-scanner` (`1053` pkgs) and `pnpm audit` (`exit 1`) report 1 Critical advisory (`CVSS 9.2`, fixed in `7.1.0`) in `cross-spawn@7.0.6`. `pnpm why cross-spawn` `[EXECUTED]` confirms devDependencies-only (`eslint@10.15.0`, `@workspace/api-spec` `orval@8.48.0 > execa@9.6.1`); `0` production dependency vulnerabilities. (Supersedes earlier "pnpm audit exits 0" note on `bun.lock` row.) | **P3 (dev-only)** | Add `'cross-spawn@^7': ^7.1.0` override in `pnpm-workspace.yaml` or upgrade `eslint`/`execa` in maintenance pass. |
| Architecture — `madge` circular dependencies (M1 2026-12-01) | `npm run audit:madge` (`346` files, `exit 1`) finds `19` circular dependencies (`17` in `panchabindu/src + api-server/src` plus `2` in `imported` `phase6-service` <-> `analytics-link`); includes `admin-command-dashboard.tsx` <-> `admin-erp-client.tsx` <-> `operational-help-modal.tsx` and `phase4a`/`repository`/`phase4-general-ledger-engine`/`phase4b`/`phase3` cycles. | **P3 (architecture)** | Extract shared types/contracts out of `admin-erp-client.tsx` and break `repository` <-> GL/order engine mutual imports in dedicated refactoring pass. |
| Dead code & mirror parity — `knip` baseline (M1 2026-12-01) | `npm run audit:knip` (`exit 1`) surfaces `274` unused exports, `179` unused exported types, `9` unused files (frontend mirrors), and `13` duplicate exports — notably `VendorEscrowAndReturnPanel` (`artifacts/panchabindu/src/components/admin/courier-and-escrow-panel.tsx:379:17`, 0 external imports). | **P3 / M4 target** | Clean up `VendorEscrowAndReturnPanel` and Courier mirror drift (`bulk-csv-exporter.ts`) in M4 (`courier_360`); evaluate non-target mirror cleanup separately. |
| Secret scan pattern — `gitleaks` onboarding literals (M1 2026-12-01) | `gitleaks detect --source="." --no-git --no-banner` (`exit 1`, `82` hits) and `--config=.gitleaks.toml` on `artifacts/*/src` (`10` FE + `4` BE = `14` hits) match `generic-api-key` on benign `ONBOARDING` question identifiers (`key: 'q3_consignment_agreement'`, `'q4_...'`, `'q7_...'`, `'q13_...'` in `phase4b-service.ts` [x2], `vendors-hub-panel.tsx`, `courier-and-escrow-panel.tsx`), plus gitignored `.next/`, `.data/`, `dist/`, `.venv/`. `audit:gitleaks` (`main..HEAD`) exits `0` (`0` leaks). | **P4 (false positive)** | Rename or allowlist `q[0-9]+_[a-z_]+` keys carefully without masking real `generic-api-key` matches; keep `.data`/`.next`/`dist`/`.venv` excluded from `--no-git` scans. |

| `/admin` vendors_hub — escrow waterfall (VD-04) | ~~Per-segment `Math.max(2, pct)` widths can exceed 100% when several buckets are tiny; the last segment is clipped by `overflow-hidden`~~ | **RESOLVED (2026-12-08)** | Widths are proportional again (sum to exactly 100%); regression test renders a 0.28% bucket on `audit/vendors-dashboard-2026-12-08`. |
| `/admin` vendors_hub — staff totals (VD-05) | `loadControlSnapshot()` early-returns for non-`super_admin`, so staff never receive the server `overviewTotals` and the tab can only estimate | **P3** | Decide whether read-only staff may fetch the control snapshot, then drop the early return for that read. |
| `/admin` vendors_hub — commission fallback (VD-06) | Fallback KPI uses `scorecard.platformMarginGeneratedPoisha` (generated margin) while the server reports realized `commissionSummary` | **P3** | Unify on the realized commission definition once VD-05 gives staff server totals. |
| `/admin` courier_360 — bulk CSV weight lookup (CR2-06) | The embedded CSV studio receives no `products` list, so a manually created order without a synced weight exports the default weight | **P3** | Add an `ExporterProductWeightLookup` adapter and pass `snapshot.products` (same gap on the standalone bulk-CSV sheet). |
| `/admin` courier_360 — receivable fee basis (CR2-07) | ~~Remittance-recorded fees hidden every unremitted parcel charge~~ | **RESOLVED (2026-12-08)** | `computeCourierProviderFees` now adds remittance fees plus the charge of delivered/settled parcels no remittance covers (standalone batch remittances absorb the oldest uncovered parcels by expected COD). `test:courier:fees` 6/6. |
| `/admin` courier_360 — verification (CR2-08) | No browser / viewport / Axe pass on the tab; no super-admin session available in this environment | **P3** | Run the manual pass listed in `pages/courier-360-2026-12-08.md` §2 CR2-08. |
| `/admin` messaging_hub — template editor (MSG2-03) | ~~`update_message_template` had no UI~~ | **RESOLVED (2026-12-08)** | Super-admin editor shipped; `updateMessageTemplateAndTrigger` still hard-rejects marketing while `workspace-policy.ts` allows `messaging/update` — decide the intended role before opening it to marketing. |
| `/admin` messaging_hub — customer reply channel (MSG2-04) | The inquiry status offers `replied` but replies only happen via external Call/WhatsApp links, so no message content is recorded | **P3** | Decide whether an in-app reply channel is wanted; otherwise label the status as manual outreach. |
| `/admin` messaging_hub — verification (MSG2-05) | No browser / viewport / Axe pass, and `test:messaging:api` (MSG-01/02 live probe) was not run; no admin session or preview server | **P3** | Run both after a super-admin login and a strict-auth preview. |
## 4. Catalog Visibility & Stock-Intake Fix (2026-11-19)

**Reported:** "নতুন এড করা প্রোডাক্ট দেখা যাচ্ছে না" — scoped to the stock-receipt entry surface.

**Root causes (two, both verified in the isolated preview):**

1. **Storefront gate.** `/api/storefront` lists only `status:'active'` products; the studio created every new product as `draft`. Drafts stayed invisible with no explanation until the status was switched manually.
2. **Picker gate.** The stock-intake dropdown and the QC receipt form were built from `product360`, which the workspace route computes **only for `super_admin`**. Every other admin role got an empty dropdown, so a newly created product could not be selected for stock entry. Draft and zero-stock variants were additionally easy to miss.

**Fix:**

- New role-safe snapshot field `stockIntakeVariants` (`computeStockIntakeVariants`), newest product first, drafts and zero-stock rows included; vendor role gets `[]`.
- Pickers use that list, falling back to Product 360 when an older snapshot lacks it.
- Product Studio: per-row bilingual visibility chip, one-click **লাইভ করুন** (`set_product_status`), live/draft summary strip, editor hint under the status select, and a post-save warning banner with an inline publish action.
- Cold-start guard: the phase-4B document is seeded at the start of every workspace mutation (first-ever product save used to fail with "সক্রিয় ভেন্ডর পাওয়া যায়নি").

**Verification (isolated preview, disposable fixture):**

| Check | Result |
| --- | --- |
| Cold runtime, first POST `upsert_product` (no prior GET) | `HTTP 200`, `success:true`, `status:"draft"` |
| Same product in `stockIntakeVariants` | present, first row, `productStatus:"draft"`, `stockAvailable:0` |
| `/api/storefront` before publish | 4 products, new SKU absent |
| `set_product_status` → `active` | `HTTP 200`, `success:true`, `status:"active"` |
| `/api/storefront` after publish | 5 products, new SKU present |
| `test:catalog:visibility` / `test:intake` / `test:vendors` / `test:catalog:import-weight` | 18 / 16 / 25 / 2 passing |

**Operator note:** products still start as `draft` on purpose (a half-filled catalogue must never go live by accident). The difference is that the studio now says so and offers one click to publish.

## 5. Admin Panel Re-Audit (2026-12-01)

**Scope:** all 17 `/admin` tabs + auth gate, re-run on Windows/Node 26 against the disposable preview.

| Finding | Severity | Root cause | Fix | Evidence |
| --- | --- | --- | --- | --- |
| `GATE-02` — login screen shows "The admin service is unavailable" for every signed-out visitor | **P2** | Two copies of the session-probe decision: `fetchWorkspace()` used `res.status !== 401` (correct) while the mount `useEffect` used `!ok`, so the expected signed-out `401` from `/api/admin/workspace` was reported as an outage. | New `lib/admin/workspace-load-state.ts#resolveWorkspaceLoadOutcome()` is now the only decision, consumed by a single `fetchWorkspace` loader that serves both the mount probe and every later refresh, so the two call sites cannot disagree again. | `[EXECUTED]` strict-auth preview: alert present before, absent after (login form renders); preview dashboard unaffected; `test:admin:gate` 8/8. |
| `ABUSE-RUN-01` — strict-auth abuse suite could not run green (`node --test` → `ERR_UNSUPPORTED_DIR_IMPORT`, then `@/src` alias); with `tsx`, the tsconfig stopped resolving after the suite `chdir`s into its fixture | **P3 (tooling)** | The suite imports the TS API app directly, so it needs the tsx loader **and** an absolute tsconfig path that survives the fixture `chdir`. | `scripts/src/run-admin-abuse-suite.mjs` resolves an absolute tsconfig and runs `tsx --test`; wired as `npm run test:admin:abuse`. | `[EXECUTED]` `npm run test:admin:abuse` → 5/5 pass, exit 0 (previously crashed before any assertion). |
| `EMAIL-01` — Resend admin-email pipeline (encrypted vault secret, admin settings, per-event toggles, test send, transition-triggered order mail, delivery log) | **P2 (feature)** | No order-status notification channel existed; the integration vault stored secrets in plaintext and there was no Resend adapter, settings UI, or delivery log. | New `resend-client.ts` (8s AbortController timeout, `RESEND_API_BASE_URL` override, key never logged) + `admin-email.ts` (`ORDER_EMAIL_EVENTS`, `NotificationEmailSettings`, get/update settings, `sendTestAdminEmail`, `sendOrderStatusEmail`, 100-entry `notificationEmailLog`); `phase4c-service.ts` vault now stores `encryptedSecret` (AES-256-GCM) + `readIntegrationSecret()`; `phase3-inventory-order-engine.ts` fires non-blocking `void import('../notifications/admin-email')` on transition success; workspace route adds `update_notification_email_settings` / `send_test_notification_email` ops + snapshot fields; UI card in `phase4c-panels.tsx` + `admin-erp-client.tsx`. | `[EXECUTED]` `admin-email.test.ts` 5/5 (mock Resend server, vault round-trip, toggles, 422 failure log); `phase5-courier-notification.test.ts` 3/3 isolated cwd; `phase4a.test.ts` 6/7 (Case 1 pre-existing env failure); `npm run typecheck` 0. |
| `PORT-3000-01` — stale bypass-auth preview on port 3000 produced false "admin is open" signals; `scripts/src/preview.mjs` defaulted `PANCHABINDU_BYPASS_AUTH` to `'1'` and the shared preview port to `3000` | **P2 (tooling)** | The disposable preview defaulted to auth bypass on the same port testers used for the real server, so `npm run dev` launched a bypass-auth server on 3000 and testers read its 200s as an auth hole instead of hitting the strict-auth server on 3100. | Killed the stale listener (PID 3204); `preview.mjs` now defaults `PANCHABINDU_BYPASS_AUTH` to `'0'` and hard-forces `'0'` whenever the port is 3000 (an explicit `PANCHABINDU_BYPASS_AUTH=1` is ignored and logged to stderr), so a bypass-auth server cannot come back on 3000 while 3100 stays strict-auth. | `[EXECUTED]` `PORT=3000 PANCHABINDU_BYPASS_AUTH=1 node scripts/src/preview.mjs` → warning printed, `GET /api/admin/workspace` → `401`; default launch on 3000 → `401`; 3100 strict-auth → `401`; nothing listening on 3000; `npm run typecheck` 0. |
| `DOCS-01` — committed docs still described the old bypass-auth default (`PANCHABINDU_BYPASS_AUTH=1`) and/or a port-3000 preview launch, so a reader following them could mistake a bypass-auth server for the strict-auth one | **P2 (docs)** | Code was guarded but `README.md`, `docs/audit/00-system-map.md`, and `docs/audit/pages/home-threats.md` still described the pre-guard default, contradicting the strict-auth-only contract. | Reconciled the three docs with the guarded code: README now states strict-auth default and documents the 3100 verification launch; system map records `PANCHABINDU_BYPASS_AUTH` defaulting to `'0'` with bypass disabled on the shared preview port; home-threats note now says strict-auth default. No code changed; the `preview.mjs` port-3000 guard is untouched. | `[EXECUTED]` `code_search BYPASS` under `docs/` → only the ledger's historical port-guard row and the code-behavior threat-matrix note remain (no truthy default or 3000 launch instruction); `grep PANCHABINDU_BYPASS_AUTH=1` on committed docs → none; `npm run typecheck` 0. |

**Re-run results `[EXECUTED]`:** `typecheck` 4/4 packages exit 0 · ESLint `--max-warnings=0` on all changed files exit 0 · `test:security` 12/12 files · `test:orders:api` 8/8 · `test:print:api` 5/5 · `test:catalog:api` 7/7 · `test:payments` 4/4 · `test:dashboard` 15/15 · `test:vendors` 25/25 · `test:intake` 16/16 · `test:analytics` 37/37 · `test:crm` 3/3 · `test:vendor-profile` 3/3 · `test:home:api` 4/4 · `test:messaging:api` 3/3 · `test:catalog:import-weight` 2/2 · `test:vendors:commission` 11/11 · `admin-full-panel-audit-browser.mjs` PASS (17 tabs desktop + 14 mobile, 3 browsers, 9 viewports, 0 console errors, 0 Axe violations, 0px overflow).

## 6. Orders Grid & Smart Order Entry Re-Audit (2026-12-05 — M2 & M3 on `audit/4-screens-2026-12-01`)

- **Reports:** `docs/audit/pages/orders-grid-2026-12-05.md`, `docs/audit/pages/smart-order-entry-2026-12-05.md`, `docs/audit/pages/orders-grid-threats.md`, `docs/audit/pages/smart-order-entry-threats.md`.
- **Shared files modified cleanly (`b1c1b77` + `d318764`):**
  - `artifacts/panchabindu/src/lib/admin/order-management.ts` & `artifacts/api-server/imported/src/lib/admin/phase4a-service.ts` & `artifacts/api-server/imported/app/api/admin/workspace/route.ts` (tracking regex/URL/fragment validation, closed-order `verify_advance`/`verify_bkash` block + auto-reject claims on cancel/return, `redx` guard, `orderNos.max(200)`).
  - `artifacts/api-server/imported/src/lib/db/repository.ts` (closed-order `submitManualBkashPayment` & `reviewManualBkashSubmission(approved)` guard, `archived`/`draft` product rejection in `createStorefrontOrder`, repeat-customer `customerTotalOrders`/`customerReturnedOrders` risk evaluation).
  - `artifacts/api-server/imported/src/lib/db/backend-route.ts` (failed `ok: false`/`success: false` items inside HTTP 200 JSON responses map `effectiveStatus = 400` in English fallback).
  - `artifacts/api-server/imported/src/lib/courier/bulk-csv-exporter.ts` & `artifacts/panchabindu/src/lib/courier/bulk-csv-exporter.ts` (FE/BE CSV formula-injection parity incl. `\r\n`, control chars, `|`, `＝＋－＠`).
  - `artifacts/panchabindu/src/components/admin/{orders-grid-minimal.tsx,order-details-sheet.tsx,courier-bulk-csv-panel.tsx,admin-erp-client.tsx}` (mobile header wrap, `>=44px` tap targets, BN CSV localization, staff-note error check, Savar Geo sync, UUID draft key, bKash advance input + persistent Staff Note, 1% COD fee profit parity, full post-submit form reset).
- **Post-edit verification `[EXECUTED]`:** `npm run typecheck` (exit 0), `audit:eslint:orders` & ESLint `admin-erp-client.tsx` (0 warnings), Semgrep SAST on all 11 changed TS/TSX files (79 rules, 0 findings), `audit:gitleaks` (`main..HEAD`, 5 commits, 0 leaks), `order-management.test.ts` (8/8), `test:domain` (25/25), `test:payments` (5/5 files), `test:admin:abuse` (5/5), `npm run build` (exit 0), and strict-auth multi-browser Playwright audits for `orders_grid` & `smart_order_entry` across 9 viewports x Chromium/Firefox/WebKit (`smallTouch=0`, `smallFont=0`, `overflow=false`, Axe `[]`). Pre-existing branch failures in `test:security` (2 `EMAIL-01` snapshot assertions) and `test:sandbox` (Windows `execArgv` ESM URL path) documented in §3.

## 5. Repository Cleanup (2026-11-19)

Owner request: "রেপোজিটরি একদম ক্লিন করো — যা লাগবে না বা জাংক হয়ে আছে সেগুলো রিমুভ করো; WordPress-সংক্রান্ত সব কাজ বাদ দাও।"

**Removed — WordPress (all of it):**

| Path | What it was |
| --- | --- |
| `artifacts/wordpress-theme/**` | Installable PHP theme (23 files, ~920 KB) that mirrored the React storefront |
| `docs/design/wordpress-theme.md` | Theme design/install notes |
| `scripts/src/wordpress-theme-audit.mjs`, `wordpress-theme-preview.mjs`, `wordpress-catalog-export.mjs` | Theme audit, static preview and catalogue export |
| `package.json` → `audit:wordpress`, `wordpress:preview`, `wordpress:export` | Scripts for the above |
| `.github/workflows/ci.yml` → "WordPress theme audit" step | PHP audit that no longer has a target |
| `knip.json` / `.gitignore` / `README.md` → WordPress entries | Ignores, zip rule and the theme section |

**Removed — dead scaffolding and stale artifacts:**

| Path | Why it was junk |
| --- | --- |
| `artifacts/mockup-sandbox/**` | 69-file Replit/shader UI sandbox, never imported by any workspace; already excluded from knip |
| `lib/db/**`, `lib/api-client-react/**` | Drizzle scaffolding and an orval-generated API client; zero imports anywhere (`@workspace/db`, `@workspace/api-client-react` deps + tsconfig references dropped) |
| `bun.lock` | Second lockfile; pnpm is the only configured installer (CI, Vercel) |
| `patches/admin-notification-center-wireup.patch` | Already applied in `admin-erp-client.tsx`; `git apply --check` fails, so the file could never be reused |
| `.github/workflows/sync-lockfile.yml` | One-off lockfile sync + patch workflow bound to `feat/analytics-customers-2026-11-24` |
| `scripts/src/hello.ts` + `scripts/package.json` → `hello` | "Hello from @workspace/scripts" stub |
| `cookie-parser`, `@types/cookie-parser`, `drizzle-orm` (api-server), `@replit/connectors-sdk` (root) | Dependencies with zero imports |
| `docs/audit/patches/{crm-01,msg-01-02,rbac-01}.md`, `docs/audit/pages/{courier360-fix-patch,orders-grid-liveview-2026-11-24}.md` | Patch docs whose fixes are already in code (CRM-01 blacklist at storefront/phase4a/phase6, MSG-01/02 preview guards, RBAC-01 via the `adminFetch` shim, CR-01/02/03, OG-01/02) |

**Not removed (owner decision):** Replit config (`.replit`, `.replitignore`, `replit.md`, `scripts/post-merge.sh`) and the dated audit reports under `docs/audit/`.

**Also fixed while cleaning:** four regression suites existed but no script ran them —
`vercel-gateway.test.mjs`, `vercel-page-data.test.mjs`, `product-image-ui.test.ts` and
`courier-receivables.test.ts`. They pass; they are now wired as `test:vercel:routes` and
`test:contracts` and run in CI.

**Verification after cleanup**

| Check | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | PASS (lockfile regenerated: 801 deletions / 160 insertions) |
| `pnpm run typecheck` (all workspaces) | PASS |
| `pnpm run build` (api bundle + storefront + stage-dist) | PASS |
| `test:payments` / `test:analytics` / `test:dashboard` | 4 / 44 / 15 pass |
| `test:vendors` / `test:vendors:commission` | 25 / 11 pass |
| `test:intake` / `test:catalog:visibility` / `test:print:api` | 16 / 19 / 6 pass |
| `test:contracts` / `test:vercel:routes` | 4 / 2 pass (newly wired) |
| Preview smoke (`/api/storefront`, `/api/admin/workspace`, `/admin`) | 200 / 200 / 200 |

## 6. Vercel Functions Storage (2026-11-19, follow-up)

**Reported:** Vercel free plan shows `Functions Storage 10.1 GB / 10 GB — Exceeded free resources`.

**Why it grew (measured, not guessed):** every Vercel deployment stores one copy of the API bundle
per serverless entry point, and the project has 11 entries under `/api/` (`__gateway`, `[...route]`,
`index`, `admin/auth`, `admin/workspace`, `media`, `media/[assetId]`, `page-data`, `vendor/overview`,
`vendor-overview`, `courier-status-cron`). Each entry was shipping **19 MB** (`includeFiles` matched the
whole `dist/`: `app.mjs` 6.49 MB + `vercel.mjs` 6.49 MB + `index.mjs` 6.49 MB + pino files), i.e.
**~209 MB of function storage per deployment**; the 30-day retention then multiplied that to ~10 GB.

**Fix:**

| Change | Effect |
| --- | --- |
| `api/index.mjs` re-exports `dist/app.mjs`; `src/vercel.ts` deleted and no longer built | 3 bundles → 1 bundle (vercel.mjs was a 5-line re-export of app) |
| `vercel.json` → `functions.*.includeFiles` = `"artifacts/api-server/dist/*.mjs"` (a **string** — Vercel's schema rejects arrays) and the Vercel build no longer emits `index.mjs` | no function ships a second bundle |
| esbuild `minify` + `keepNames` when `VERCEL` is set | `app.mjs` 6.49 MB → 3.94 MB, `dist` 19 MB → 7.8 MB |

**Per-deployment function payload: ~209 MB → ~4.1 MB × 11 ≈ 45 MB (4.6× smaller).**

**Verified:** `typecheck`, `build`, `vercel-handler` (3), `vercel-gateway`/`page-data` (2),
`test:payments`/`analytics`/`vendors`/`intake`/`catalog:visibility`/`contracts`/`vercel:bundle` all pass — including a
run with `dist/index.mjs` removed, proving the trimmed `includeFiles` list is sufficient.

**Note on `ed461ae`:** that commit (pushed to `main` after the §5 cleanup) re-added all 137 deleted files
(mockup-sandbox, WordPress theme, `lib/db`, `lib/api-client-react`, `bun.lock`, the sync-lockfile workflow,
the stale patch docs) without regenerating `pnpm-lock.yaml`, so its production deployment failed with
`ERR_PNPM_OUTDATED_LOCKFILE`. This branch merges it, keeps its 9 real source changes, and re-applies the
cleanup; the frozen-lockfile install passes again.

## 7. Uptime probe now also keeps Supabase awake (2026-12-06)

Supabase free-tier projects pause after 7 idle days. The anti-pause endpoint (`GET /api/health`,
which performs a real Postgres read) existed but nothing called it: `.github/workflows/uptime.yml`
only probed `/`, `/api/healthz` and `/api/diagnostics`, and `/api/healthz` never touches the database.

- `scripts/uptime-check.mjs` now also probes `/api/health` and prints the database mode / active /
  read latency. It is **informational only**: a slow or unhappy database shows a ⚠️ row in the step
  summary but never fails the run or opens a tracking issue.
- The default base URL was wrong (`https://panchabindu.com`, which is not attached to the project);
  it now defaults to `https://panchabindu.vercel.app`. `UPTIME_BASE_URL` still overrides it.
- New `test:uptime` suite (3 tests) runs the probe against a local HTTP server: green run, a failing
  keep-alive that must stay green, and a failing gating check that must exit 1. Wired into CI.

Result: the 15-minute schedule doubles as the Supabase keep-alive (≈96 DB reads/day, kilobytes of
egress), so no external cron service is needed.

## 8. Password recovery + mandatory email (2026-12-06)

**Owner request:** wire Supabase's "forgot password" for vendors, staff roles and customers, make an
email address mandatory for every user, and let the admin panel set/change password, phone and email.

**How it works (no change to the existing login):** the shop keeps its own scrypt hashes and HMAC
sessions; Supabase Auth is used only as the *mailbox + token authority*.

1. `POST /api/auth/password-reset { action: 'request', email, scope }` — always the same Bangla reply
   (no account enumeration), rate limited 3 per mailbox / 10 per IP per 15 min. For known accounts the
   server mirrors the address into `auth.users` (email pre-confirmed, random password) and calls
   `resetPasswordForEmail` with `redirectTo = APP_URL + /reset-password?scope=…`.
2. The email link lands on the new `/reset-password` page (access token in the fragment, or
   `?token_hash=`), which posts `{ action: 'complete', accessToken | tokenHash, newPassword }`.
3. The server verifies the token with Supabase, resolves the account **by the verified email only**,
   writes the new scrypt hash, revokes every live session and unlocks the account. Staff, vendor and
   customer accounts are handled by the same path.

**Data model:** `AdminUserAccount` / `SanitizedAdminUserDTO` gained `email` and `phone`
(`normalizeEmail` / `normalizePhone` in `lib/identity/contact.ts` — emails lower-cased, BD numbers
stored as `01XXXXXXXXX`). `create_user` rejects a missing/invalid/duplicate email, `update_user_profile`
can change both (an email change revokes sessions), and storefront registration now requires an email.

**UI:** "পাসওয়ার্ড ভুলে গেছেন?" on the admin, vendor and storefront logins; `/reset-password` page with
a request-again fallback; the Users & Security panel has email/phone fields on create and edit.

**Supabase project config:** `site_url` → `https://panchabindu.vercel.app`, redirect allow-list includes
`/reset-password` for production and localhost. Built-in SMTP is still used, so delivery is throttled —
attach custom SMTP in Supabase → Auth → SMTP for production volumes.

**Tests:** `test:auth` (14) — contact normalisation, enumeration-safe requests, real rate limiter, token
swap for staff and customer, weak/invalid token refusal, and `create_user` email enforcement. Wired into CI.

**Note:** the seeded accounts (admin, rupganj_vendor, marketing_lead, packing_lead, new_staff) have no
real email, so they cannot receive recovery mail until a super admin fills it in on the Users panel.

## 2026-12-09 — Order PDF v2: P5 design/courier control + P6 bulk ZIP route

**What:** the admin can now control the two-page PDF design (brand colour, logo position, text
scale, bold headings, section/field visibility with mandatory fields locked) and per-courier
configuration from the existing Template Settings tab. `POST /api/admin/print/bulk` renders one
PDF per order into `PB_ORDERS_YYYYMMDD_BATCH-001.zip`, records an immutable audit entry and a
print snapshot (`copyType`, file name, sha256, mapped document, audit id) per file, and returns
`application/zip` with `PB_` naming. Page 2 is built only for a super admin — the mapper throws for
every other role, so a customer or packaging copy cannot contain cost or margin data even if the
UI is bypassed. Single-order binary PDFs use `copy: 'pdf_full' | 'pdf_customer'`.

**Persistence:** runtime JSON store (`printConfigV2`, `courierConfigs`, `printSnapshots`, newest
500). No new table; `0012_print_v2.sql` stays a draft.

**Tests:** `test:print:p5p6` (new, 20), `test:print:v2` 14, `test:print:bulk` 3, `test:parity` 4,
`test:print:api` 10 (4 new bulk cases) — all pass; `npm run typecheck` exit 0.

**Not verified:** Vercel wasm tracing (no deploy), pixel-level visual check (no rasteriser), the
admin UI in a browser, and reference-PDF parity (the file is still absent).

**Details:** `docs/audit/pages/order-pdf-p5-p6-2026-12-09.md`.
