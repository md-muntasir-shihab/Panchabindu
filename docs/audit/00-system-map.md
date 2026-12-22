# 00 — System Map (Panchabindu Storefront & Consignment Platform)

> **2026-12-22 Full `/admin` Panel Audit Update (`audit/admin-panel-full-2026-12-22` from `7c7f273`):** Hardened `/admin` auth timing oracle (`ADMIN-SEC-01`), Smart Order discount/bKash parity (`ADMIN-SEC-02`), excluded MFS & session-role binding (`ADMIN-SEC-03`), Print Slip Part 3 exact integer discount/margin parity (`ADMIN-FIN-01`/`REG-008`), Control Center centralization (single Vault Resend key + truthful manifest export + bilingual `EN`/`BN` DTOs), WCAG 2.2 AA accessibility (28 `role="region"` labels, keyboard rows, contrast, 44px mobile targets, `laptop-1024` 0px overflow), and lazy `OrderPrintPreviewSheet` split (`admin-erp-client` `596,341 B` → `374,583 B`, `-37.2%`). Verified **40/40** static, build, security, contract, API, and 3-browser suites PASS (`0` Axe violations across all 15 tabs + sub-tabs, 9 viewports + 200% zoom). Inventory: [`pages/admin-panel-full-inventory.md`](pages/admin-panel-full-inventory.md); Threats: [`pages/admin-panel-full-threats.md`](pages/admin-panel-full-threats.md); Report: [`pages/admin-panel-full-report.md`](pages/admin-panel-full-report.md).

> **2026-12-15 Full-System Audit Update (`panchabindu_full_system_audit` @ `446a5db`):** Verified actual runtime persistence is the 10-document single-row JSONB store (`public.erp_runtime_state`, `0009` + `0014_audit_hardening.sql`) plus `erp_print_snapshot_archive` (`0012`); relational tables (`0002`–`0008`) have RLS enabled with direct `anon`/`authenticated` grants revoked. Migrations `0001`–`0014` + `seed.sql` (64 districts, 499 upazilas, 108 metro thanas) replayed cleanly in disposable PGlite. Full A–O report: [`a-o-audit-2026-12-15.md`](a-o-audit-2026-12-15.md).

> 2026-12-09 current Print Engine source/data-flow update: `pages/print-engine-inventory.md`. Customer invoice now requires order customer-ID ownership and enters the production runtime context; guest orders are not claimed by phone. Prior environment and branch details below are historical, not the current environment.

> Living architectural map maintained across page-by-page audits. Updated: 2026-12-01 (4-Screen Re-Audit Baseline on `audit/4-screens-2026-12-01`; prior baseline: 2026-11-30 Full `/admin` panel audit — 17 tabs mapped).

## 1. Tech Stack & Runtime

| Layer | Technology | Version / Notes |
| --- | --- | --- |
| Frontend SPA | React + Vite + Wouter + TanStack Query + Zustand + Tailwind CSS v4 | React `19.3.1`, Vite `8.3.8`, Tailwind `4.x` (`artifacts/panchabindu`) |
| Backend API | Express 5 + adapted route handlers + Pino logger | Express `5.3.0` (`artifacts/api-server`) |
| Persistence | Dual-mode runtime store: local JSON fixture in sandbox/dev preview (`scripts/src/sandbox-fixture-app.mjs`) or PostgreSQL/Supabase (`DATABASE_URL`) in production | `artifacts/api-server/imported/src/lib/db/*` |
| Shared Packages | `@workspace/api-server`, `@workspace/panchabindu`, `@workspace/scripts`, `lib/*` | pnpm workspaces + `pnpm-lock.yaml` |
| Dev Preview Server | `node scripts/src/preview.mjs` (proxies SPA + Express API) | Strict auth by default; bypass requires both isolated-preview context and exact `PANCHABINDU_BYPASS_AUTH='1'` on a non-3000 disposable preview, is disabled outright on shared port 3000, and is always disabled by direct/root start paths; exits if `NODE_ENV=production` or `VERCEL` |
| Language & Currency | Bilingual `BN` (default) / `EN`, currency `BDT` stored in integer `poisha` (`100 poisha = 1 BDT`) | `artifacts/panchabindu/src/lib/storefront/*` |

## 1.1 Environment Capability Report & .env Safety Gate (2026-12-01)

- **`.env` Safety Gate Verdict**: **SAFE (Local Sandbox)** `[EXECUTED]` — `.env.local` (gitignored) sets only `PANCHAGARH_ENABLE_SANDBOX_AUTH=1`. No `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, or production secrets are configured locally; `.env.example` contains empty template placeholders only.
- **Shell & Package Installation**: Windows PowerShell 5.1, Node `v26.13.1` (`nvm` also has `v22.20.0` matching CI `"engines": "22.x"`), `pnpm 12.23.0` (`pnpm install --frozen-lockfile` exits `0`), Python `3.12.10` (`venv` + `pip`) `[EXECUTED]`.
- **Local App Startup & Dev Persistence**: `scripts/src/preview.mjs` boots Express 5 + Vite SPA with strict auth default (`PANCHABINDU_BYPASS_AUTH='0'`, disabled outright on port 3000) and isolated local JSON persistence (`runtime-persistence.ts` / `.data/*.json` temp fixtures; PostgreSQL/Supabase mode inactive when `DATABASE_URL` is unset) `[TRACED]` / `[EXECUTED]`.
- **Real Browser & Accessibility**: Playwright `1.65.1` with cached Chromium (`chromium-1255`), Firefox (`firefox-1572`), WebKit (`webkit-2388`), `@axe-core/playwright ^4.14.0`, and `@lhci/cli 0.16.1` + Google Chrome `[EXECUTED]`.
- **Git & Scanners**: `git` clean on audit branch `audit/4-screens-2026-12-01` (`main` untouched); `gitleaks 8.30.1`, `osv-scanner 2.7.1`, `knip 6.49.0`, `madge 8.0.0`, `semgrep 1.187.0` (`.venv`), `schemathesis 4.34.4` (`.venv`) `[EXECUTED]`.
- **Blocked Capabilities**: Docker / WSL (`docker` absent, `wsl -l -q` empty `[EXECUTED]`) -> OWASP ZAP Baseline and `testssl.sh` marked `BLOCKED` in `docs/audit/01-toolchain.md`.
- **Web Search**: Available for live threat/advisory research in M2–M5 `[TRACED]`.

## 2. Application Routes (Client SPA — `artifacts/panchabindu/src/App.tsx`)

| Route | Component | Audience / Role | Audit Status |
| --- | --- | --- | --- |
| `/` | `HomepageClient` | Public Storefront Customer | **AUDITED (2026-11-21)** |
| `/shop`, `/search` | `ShopCatalogClient` | Public Storefront Customer | NOT YET PROVIDED (smoke-checked as `StorefrontShell`/`ProductCard` consumer) |
| `/category/:slug` | `CategoryDetailClient` | Public Storefront Customer | NOT YET PROVIDED (smoke-checked as consumer) |
| `/product/:slug` | `ProductDetailClient` | Public Storefront Customer | NOT YET PROVIDED |
| `/checkout` | `CheckoutClient` | Public / Customer | NOT YET PROVIDED (smoke-checked as consumer) |
| `/order-tracking`, `/order-tracking/:orderNo` | `OrderTrackingClient` | Public / Customer (token/phone) | NOT YET PROVIDED (smoke-checked as consumer) |
| `/account` | `AccountClient` | Customer | NOT YET PROVIDED |
| `/contact` | `ContactClient` | Public Customer | NOT YET PROVIDED |
| `/legal/:slug` | `LegalPage` | Public Customer | NOT YET PROVIDED (smoke-checked as consumer) |
| `/vendor` | `VendorClient`, `DashboardTab`, `ProductsTab`, `OrdersTab`, `EarningsTab`, `CommissionHistoryTab`, `SupportPanel`, `ProfileTab`, `KycPanel` | Vendor (RBAC protected; hidden from public storefront nav) | **AUDITED & FIXED (2026-12-05)** (`vendor-portal-2026-12-05.md`) |
| `/admin` (Shell, Unified Dashboard & Auth/2FA) | `AdminErpClient` -> `AdminCommandDashboard` (merged Today Queues + Money/ROAS/P&L), `AdminNotificationCenter`, `AccountSecurity` | Admin / Staff / Super Admin (RBAC) | **AUDITED & CONSOLIDATED (2026-12-05)** (`admin-consolidation-2026-12-05.md`) |
| `/admin` (Orders Grid & Verification — `orders_grid`) | `AdminErpClient` -> `OrdersGridMinimal`, `OrderDetailsSheet`, `OrderDispatchSheet`, `CourierBulkCsvPanel` modal, `OrderPrintPreviewSheet` | Admin / Marketing / Packaging / Super Admin (RBAC) | **AUDITED & FIXED (2026-12-05)** (`orders-grid-2026-12-05.md`) |
| `/admin` (Smart Order Entry — `smart_order_entry`) | `AdminErpClient` -> Smart Order Form (`createSmartAdminOrder`, phone lookup, 64-district/Pathao geo, margin math) | Admin / Marketing / Super Admin (RBAC) | **AUDITED & FIXED (2026-12-05)** (`smart-order-entry-2026-12-05.md`) |
| `/admin` (Print Engine & Invoice Studio — `print_engine`) | `AdminErpClient` -> `PrintEnginePanel` (`Print queue`, `Template settings`, `Print history`) + `OrderPrintPreviewSheet` + `/api/print/:orderNo` | Super Admin (full) / Warehouse & Ops Staff (`print_engine:create`, Part 3 server-redacted) | **AUDITED & FIXED (2026-12-05)** (`print-engine-2026-12-05.md`) |
| `/admin` (Courier 360, Manifest & Rates — `courier_360`) | `AdminErpClient` -> `Courier360AndRatesPanel` (`courier-and-escrow-panel.tsx`), `CourierReceivablesPanel`, `CourierBulkCsvPanel` | Super Admin / Packaging / Marketing (role-gated subtabs) | **AUDITED (2026-12-08)** (`courier-360-2026-12-08.md`; CR2-01..05 fixed); prior: 2026-12-01 re-audit, 2026-11-24 & 2026-11-30 |
| `/admin` (Vendors Hub & Payouts) | `AdminErpClient` -> `VendorsHubPanel` (directory, approvals, ledger/supply, perf, commissions, KYC/360° drawer), `VendorPayoutsLedgerPanel` | Super Admin (finance/control) / Staff (consignment supply intake) | **AUDITED (2026-11-24)** + re-auditing |
| `/admin` (Product & Category Studio) | `AdminErpClient` -> `ProductManagementStudioPanel` (4 tabs + 4 modals) + `CatalogImportPanel` + `/api/catalog/import` + `/api/media` | Super Admin (catalog/category/CSV/media/publish writes) + Marketing Manager (review moderation) | **AUDITED & FIXED (2026-12-05)** (`product-studio-2026-12-05.md`) |
| `/admin` (Finance, Money Map, Accounting & Promo — `finance_product360`) | `AdminErpClient` -> `FinanceProduct360AndExpensesPanel` (`finance-panel.tsx`: Money Map/P&L/Expenses, Executive Accounting/Escrow Liability/5% VAT/Refunds, Promos & Margin-Safe Flash Campaigns, `!` `FunctionInfoBadge` explainers) | Super Admin (full Money Map / Accounting / Escrow / Promos) + Marketing (ROAS / Ad Spend / Flash Campaigns) | **AUDITED & CONSOLIDATED (2026-12-05)** (`admin-consolidation-2026-12-05.md`) |
| `/admin` (CRM & Customer 360 — `crm_contacts`) | `AdminErpClient` -> `CrmContactsPanel`, `CustomerAZProfileView`, `CustomerPrivacySections`, `/api/admin/customer-privacy` | Admin / Marketing / Super Admin (role-masked PII; reveal/export/anonymize) | **AUDITED & UPGRADED (2026-12-05)** (`admin-consolidation-2026-12-05.md`) |
| `/admin` (Messaging Hub) | `AdminErpClient` -> `MessagingHubPanel` (templates, logs, vendor/customer inbox) | Admin / Marketing / Super Admin (RBAC) | **AUDITED (2026-12-08)** (`messaging-hub-2026-12-08.md`; MSG2-01/02 fixed, MSG2-03 deferred); prior 2026-11-24 |
| `/admin` (System & Security: Sync/Health/Analytics, Phase 5 Readiness, Users & RBAC, Control Center) | `AdminErpClient` -> `SyncHealthPanel` (with embedded `AnalyticsPanel`), `Phase5ReadinessPanel`, `StorefrontContentPanel`, `ControlCenter`/`UsersRbac` tabs | Super Admin (security/control/analytics/backups) / Staff (role-filtered) | **AUDITED & CONSOLIDATED (2026-12-05)** (`admin-consolidation-2026-12-05.md`) |
| `/categories` | `<Redirect to="/shop" />` | Redirect | N/A |

## 3. API Endpoints (`artifacts/api-server/src/routes/imported.ts` & `app.ts`)

### Public Storefront & Page Data
- `GET /api/healthz` — Health check (`artifacts/api-server/src/routes/health.ts`)
- `GET /api/diagnostics`, `POST /api/diagnostics` — Deployment runtime & body stream diagnostics (`artifacts/api-server/src/routes/diagnostics.ts`)
- `GET /api/page-data?pagePath=...&q=...&category=...` — Unified page loader (`artifacts/api-server/src/routes/page-data.ts`)
- `GET /api/storefront` — Catalog, product detail, and BD district/weight delivery quote (`artifacts/api-server/imported/app/api/storefront/route.ts`)
- `POST /api/storefront/inquiry` — Contact/storefront inquiry
- `GET /api/media`, `GET /api/media/:assetId` — Storefront & product media delivery
- `POST /api/cart/abandoned`, `POST /api/analytics/ingest`, `POST /api/promo/validate`, `POST /api/orders`, `GET/POST /api/reviews`
- `GET /api/orders/track/:secureToken`, `POST /api/orders/cancellation-request`, `POST /api/orders/return-request`
- `POST /api/payments/manual-bkash/submissions`, `GET /api/account/orders`, `POST /api/print/:orderNo`
- `GET /manifest.webmanifest`, `GET /sitemap.xml`, `GET /robots.txt`

### Vendor Portal Endpoints (Direct route only; server-side signed session + CSRF + ownership checks)
- `/api/vendor/overview`, `/api/vendor/workspace`, `/api/vendor/statement`, `/api/vendor/products`, `/api/vendor/stock`, `/api/vendor/price-proposals`, `/api/vendor/payouts`, `/api/vendor/profile`, `/api/vendor/onboarding`, `/api/vendor/kyc`, `/api/vendor/support`

### Admin & Internal Operations Endpoints (Direct route only; server-side RBAC + CSRF)
- `/api/admin/auth`, `/api/admin/workspace`, `/api/admin/emergency`, `/api/admin/brand-media`, `/api/admin/analytics`, `/api/admin/customer-privacy`, `/api/admin/system-health`, `/api/admin/vendors`, `/api/admin/vendor-kyc`, `/api/admin/vendor-payouts`, `/api/admin/vendor-commissions`, `/api/admin/vendor-support`, `/api/catalog/import`
- `/api/webhooks/courier`, `/api/cron/courier-status`, `/api/cron/analytics-maintenance`

## 4. Client State Stores (`artifacts/panchabindu/src/lib/storefront/`)

- `useCartStore` (`cart-store.ts`): Persisted `localStorage` cart items, drawer open state, undo-remove buffer, subtotal & free-delivery threshold math.
- `useWishlistStore` (`wishlist-store.ts`): Persisted `localStorage` saved product IDs.
- `useLocaleStore` (`locale-store.ts`): Persisted `localStorage` `bn` | `en` locale + `<html lang>` sync.
- `useQuery(['page-data', location, search])` (`App.tsx`): TanStack Query fetcher for `/api/page-data`.

## 5. Shared Components & Utilities (Blast Radius)

| Shared File | Consumers |
| --- | --- |
| `artifacts/api-server/src/app.ts` | Every `/api/*` endpoint across Storefront, Customer, Vendor, Admin |
| `artifacts/api-server/src/routes/page-data.ts` | Every SPA route (`/`, `/shop`, `/category/:slug`, `/product/:slug`, `/checkout`, `/account`, `/order-tracking`, `/contact`, `/legal/:slug`, `/admin`, `/vendor`) |
| `artifacts/api-server/imported/app/api/storefront/route.ts` | Homepage quote/storefront helpers, Checkout delivery quote, Shop/Category queries |
| `artifacts/api-server/imported/src/lib/admin/phase4a-service.ts` | All `/api/admin/workspace` order, courier, and ERP operations |
| `artifacts/api-server/imported/src/lib/admin/phase4b-service.ts` & `artifacts/panchabindu/src/lib/admin/phase4b-service.ts` | Print Engine slip generation (`generateOrderPrintSlips`, role-redacted `internalPart3`), Print Template config (`updatePrintTemplateConfig`), and Print History audit trail |
| `artifacts/api-server/imported/src/lib/security/workspace-policy.ts` & `artifacts/panchabindu/src/lib/security/workspace-policy.ts` | All `/api/admin/workspace` HTTP RBAC allow/deny rules (`generate_print_slips` mapped to `print_engine:create`; `update_print_config` locked to `settings_control_center:update`) |
| `artifacts/panchabindu/src/components/admin/print-engine-panel.tsx` & `order-print-preview-sheet.tsx` | Print Engine & Invoice Studio (all 3 tabs) and Admin Orders Print Preview drawer (`PrintableSlipsDocument`, `executeNativeSlipPrint`) |
| `artifacts/panchabindu/src/components/admin/product-studio-panel.tsx` & `catalog-import-panel.tsx` | Product & Category Studio (4 tabs, CSV bulk import, 4 modals: Product Editor, Linkage Snapshot, Archive Confirmation, Category Modal) |
| `artifacts/api-server/imported/src/lib/db/repository.ts` & `artifacts/api-server/imported/src/lib/media/catalog-import.ts` | Product upsert/soft-archive (`deleteAdminProduct`), category unique-slug upsert, and atomic CSV draft catalog import |
| `artifacts/panchabindu/src/components/ui/responsive-sheet.tsx` | All Admin ERP operational sheets (`OrderDetailsSheet`, `OrderDispatchSheet`, `CourierBulkCsvPanel`, `OrderPrintPreviewSheet`) and Storefront slide-overs |
| `artifacts/panchabindu/src/lib/admin/order-management.ts` | `OrdersGridMinimal`, `OrderDispatchSheet`, `OrderDetailsSheet`, `CourierBulkCsvPanel` |
| `artifacts/panchabindu/src/lib/courier/bulk-csv-exporter.ts` | `CourierBulkCsvPanel`, Courier export routines |
| `artifacts/panchabindu/src/styles/tokens.css` & `src/index.css` | All storefront and portal pages |
| `artifacts/panchabindu/src/components/storefront/storefront-shell.tsx` | `HomepageClient`, `ShopCatalogClient`, `CategoryDetailClient`, `ProductDetailClient`, `CheckoutClient`, `OrderTrackingClient`, `AccountClient`, `ContactClient`, `LegalPage` |
| `artifacts/panchabindu/src/components/storefront/product-card.tsx` | `HomepageClient`, `ShopCatalogClient`, `CategoryDetailClient` |
| `artifacts/panchabindu/src/lib/storefront/product-image.ts` | `HomepageClient`, `ProductCard`, `StorefrontShell`, `ProductDetailClient`, `CheckoutClient`, `ShopCatalogClient`, `CategoryDetailClient` |
