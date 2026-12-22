# Admin Panel (`/admin`) Full System Inventory — Phases A & B

- **Branch**: `audit/admin-panel-full-2026-12-22` (base `7c7f273`)
- **Date**: 2026-12-22
- **Scope**: Complete code-verified inventory of `/admin` (`AdminErpClient`), all 16 `AdminTabKey`s (15 active navigation tabs + 1 hidden/standalone route alias), 40+ sub-tabs, sheets & modals, all 24 centralized admin settings areas, all 21 `/api/admin/*` + 9 related backend endpoints, all 10 `erp-*.json` runtime documents, all 57 PostgreSQL tables (`0001`–`0014`), and shared-module blast radius.
- **Evidence Basis**: Direct inspection of `artifacts/panchabindu/src/components/admin/**` (44 `.tsx` components + helpers), `artifacts/api-server/imported/app/api/**`, `artifacts/api-server/imported/src/lib/**`, and `artifacts/api-server/supabase/migrations/0001`..`0014`.

---

## 1. Navigation Tabs (`AdminTabKey`), Sub-Tabs & Role Access Matrix

Defined in `artifacts/panchabindu/src/components/admin/admin-types.ts` (16 union members) and mounted in `artifacts/panchabindu/src/components/admin/admin-erp-client.tsx` (15 visible nav items; `visitor_analytics` is consolidated inside `sync_health` as a sub-tab while retaining its `AdminTabKey` compatibility).

| # | `AdminTabKey` | Nav Group | Primary Component(s) | Sub-Tabs / Views | Authorized Staff Roles (`workspace-policy.ts`) |
|---|---|---|---|---|---|
| 1 | `dashboard` | Operations | `admin-command-dashboard.tsx`, `dashboard-command-overview.tsx` | Operations Desk queues (call, address, bKash, packing, courier, low-stock, reviews), 7-day order chart, KPIs, Money snapshot | `super_admin`, `marketing_manager`, `packaging_manager` (role-filtered figures) |
| 2 | `executive` | Analytics | `executive-dashboard.tsx` | Executive Overview, P&L & Cash Reconciliation, Evidence Findings (`matched`/`missing_ledger`/`unsettled`/`unverified`), Period comparisons | `super_admin` |
| 3 | `orders_grid` | Orders | `orders-grid-minimal.tsx`, `order-operations-summary.tsx` | All Orders, Pending Confirmation, Confirmed, Packed, Shipped/OFD, Delivered, Returned/Cancelled, Manual bKash Queue + Bulk Actions | `super_admin`, `marketing_manager`, `packaging_manager` (mutations role-gated) |
| 4 | `smart_order_entry` | Orders | `admin-erp-client.tsx` (inline Smart Order form) | Product/Variant Cart Builder, 64-District/607-Upazila/Thana Geo Picker, Custom Discount, Manual bKash/COD Entry | `super_admin`, `marketing_manager` |
| 5 | `print_engine` | Fulfillment | `print-engine-panel.tsx`, `courier-manifest.tsx` | 1. Order Print Queue (A4 2-Page / 3-Part / 4×6 Thermal, Bulk PDF/ZIP Stream), 2. Courier Handover Manifest, 3. Print History & Snapshots, 4. Template & Courier Settings (`super_admin` only) | `super_admin`, `packaging_manager` (Part 3 financial redaction & template settings `super_admin`-only) |
| 6 | `courier_360` | Fulfillment | `courier-and-escrow-panel.tsx`, `courier-receivables-panel.tsx`, `courier-bulk-csv-panel.tsx` | 1. Courier Accounts & COD Receivables (`steadfast`/`pathao`/`bd_post`/`manual`), 2. Parcel & Remittance Ledger, 3. Bulk CSV Booking Exporter, 4. 64-District Delivery Rate Overrides, 5. Courier Claims | `super_admin` (full accounts/remittances/rates); `packaging_manager` / `marketing_manager` (operational CSV export) |
| 7 | `vendors` | Supply & Vendors | `vendors-unified-panel.tsx`, `vendors-overview-tab.tsx`, `vendor-payouts-ledger-panel.tsx`, `vendor-ledger-supply-panel.tsx`, `vendor-commission-panel.tsx`, `vendors-bulk-sla-tab.tsx` | 1. Overview (সার্বিক হিসাব), 2. Directory & Profiles / KYC / Support, 3. Payouts Register & Escrow Release, 4. Money & Supply Ledger + Consignment Lots, 5. Per-Product Commission History, 6. Approvals (Onboarding / Price Proposals / QC Lots), 7. Bulk Import/Export & SLA Scorecards | `super_admin` (full); `packaging_manager` (consignment stock intake only) |
| 8 | `product_studio` | Catalog | `product-studio-panel.tsx`, `product-studio-reviews.tsx`, `catalog-import-panel.tsx` | 1. Product Overview, 2. All Products & 3-Tier Variant Pricing Editor, 3. Categories Manager, 4. Bulk CSV Draft Importer, 5. Product-Linked Reviews Moderation Queue | `super_admin` (catalog/category/CSV/media writes); `marketing_manager` (review moderation) |
| 9 | `finance_product360` | Finance | `finance-panel.tsx`, `finance-visuals.tsx` | 1. Money Map (Cashflow Pipeline), 2. P&L Waterfall, 3. Expenses & Channel ROAS, 4. VAT (5% margin) & Escrow Liability + Refunds, 5. Promo Codes & Discount Impact Simulator | `super_admin` (all 5 tabs); `marketing_manager` (`expenses` tab only) |
| 10 | `crm_contacts` | Customers | `crm-contacts-panel.tsx`, `customer-az-profile-view.tsx`, `customer-privacy-sections.tsx` | 1. Customer 360 Directory (search/district/risk/CSV), 2. A-Z Customer Profile Drawer (orders, fraud score, blacklist), 3. Privacy & DSR (Consent, Export, Anonymize), 4. Abandoned Carts & Inquiries | `super_admin` (full incl. DSR export/anonymize); `marketing_manager` (CRM & inquiries, no DSR erasure) |
| 11 | `messaging_hub` | Communications | `messaging-hub-panel.tsx`, `sms-gateway-panel.tsx`, `message-history-panel.tsx`, `message-logs-panel.tsx` | 1. Customer Inbox & Order Message Composer (`wa.me` / `sms:` / Android SIM SMS), 2. Vendor Support Inbox, 3. Message Templates & Trigger Matrix, 4. Automation Rules & Kill Switch, 5. Dispatch History & SMS Outbox Logs | `super_admin` (full); `marketing_manager` (customer inbox/preview) |
| 12 | `sync_health` | System | `sync-health-panel.tsx`, `analytics-panel.tsx`, `visitor-visibility-panel.tsx` | 1. Live System & Database Health, 2. First-Party Visitor Analytics & Storage Budget, 3. Analytics Visibility Controls, 4. Google Sheets One-Way Mirror Sync (8 tabs) | `super_admin` |
| 13 | `visitor_analytics` | System *(consolidated)* | `analytics-panel.tsx`, `visitor-visibility-panel.tsx` | Retained `AdminTabKey` alias; rendered inside `sync_health` analytics sub-views | `super_admin` |
| 14 | `control_center` | Settings | `phase4c-panels.tsx`, `storefront-content-panel.tsx`, `owner-notifications-panel.tsx`, `sms-gateway-panel.tsx` | 1. Store Design & Content (`storefront`: hero, sections, trust strip, legal, contact/about, SEO/pixels, brand media), 2. Branding, Thresholds, Courier Defaults & Owner Email/Push Notifications (`operations`), 3. Server-Encrypted Credential Vault & Android SMS Credentials (`vault`), 4. Cron Jobs Status, Emergency Stop & SHA-256 Backup Snapshots (`jobs_backups`) | `super_admin` |
| 15 | `users_and_rbac` | Security | `users-rbac-panel.tsx` | 1. Staff & Vendor Directory + Create User / Security Reset, 2. Role & Permission Matrix, 3. Immutable Audit Logs Viewer, 4. Personal Account Security (Password & TOTP 2FA) | `super_admin` (all 4 sub-tabs); all authenticated staff (Personal Security drawer) |
| 16 | `phase5_readiness` | Security | `phase5-readiness-panel.tsx` | Migration Manifest (`0001`–`0014`), Storage Bucket Guards, RLS Coverage Verifier, Credential Readiness, Integration Boundaries | `super_admin` |

> **Note on Dead / Unmounted Legacy Component**: `vendors-hub-panel.tsx` remains on disk (`REG-089`) while `vendors-unified-panel.tsx` is the active mounted Vendors workspace.

---

## 2. Attached Sheets, Modals & Global Chrome Overlays

Mounted from `artifacts/panchabindu/src/components/admin/admin-erp-client.tsx`:

1. **`OrderDetailsSheet`** (`order-details-sheet.tsx` via `ResponsiveSheet`): Full order inspection, line editing (pre-ship), manual bKash TrxID submission & maker-checker review, internal notes, invoice/packing summary.
2. **`OrderDispatchSheet`** (`order-dispatch-sheet.tsx` via `ResponsiveSheet`): Courier booking/handover (`ship`, `out_for_delivery`, `edit`), tracking code uniqueness & placeholder validation, parcel weight & COD check.
3. **`OrderPrintPreviewSheet`** (`order-print-preview-sheet.tsx`, lazy-loaded via `lazyWithRetry`): On-demand A4 2-Page / 3-Part / 4×6 print preview, copy selection, fit validation, reprint reason gate.
4. **`CourierBulkCsvPanel` Modal** (`courier-bulk-csv-panel.tsx`): Quick bulk Steadfast/Pathao/BD Post CSV export modal from Orders Grid.
5. **`OperationalHelpModal`** (`operational-help-modal.tsx`): Context-sensitive bilingual operational runbook per active `AdminTabKey`.
6. **Admin Profile & 2FA Sheet** (`profileSheetOpen` in `admin-erp-client.tsx` + `AccountSecurity`): Self-service password change, TOTP enrollment/disable, backup codes.
7. **User Security Reset Modal** (`securityResetModal`): One-time temporary password & forced reset display with super-admin TOTP verification.
8. **`AdminNotificationCenter`** (`admin-notification-center.tsx`): Live header popover inbox for owner notifications (unread counts, read/acknowledge, category filters).

---

## 3. Centralized Admin Settings & Controls Map (All 24 Areas)

| # | Area | Authoritative `/admin` Location | Backend Endpoint(s) | Status |
|---|---|---|---|---|
| 1 | Branding & Identity | `control_center` → `storefront` & `operations` | `/api/admin/workspace`, `/api/admin/brand-media` | Functional |
| 2 | Storefront / CMS | `control_center` → `storefront` | `/api/admin/workspace` | Functional |
| 3 | Navigation & Home Layout | `control_center` → `storefront` | `/api/admin/workspace` | Functional |
| 4 | Legal & Contact Pages | `control_center` → `storefront` | `/api/admin/workspace` | Functional |
| 5 | Users & RBAC | `users_and_rbac` | `/api/admin/workspace`, `/api/admin/auth` | Functional |
| 6 | Vendors & Escrow | `vendors`, `messaging_hub` → `vendor` | `/api/admin/vendors`, `/api/admin/vendor-payouts`, `/api/admin/vendor-commissions`, `/api/admin/vendor-kyc`, `/api/admin/vendor-support` | Functional |
| 7 | Customers & Privacy (DSR) | `crm_contacts` | `/api/admin/workspace`, `/api/admin/customer-privacy` | Functional |
| 8 | Products & Categories | `product_studio` | `/api/admin/workspace`, `/api/catalog/import`, `/api/media` | Functional |
| 9 | Inventory & QC Stock | `product_studio`, `vendors` → `approvals`, `dashboard` | `/api/admin/workspace`, `/api/admin/vendors` | Functional |
| 10 | Orders & Fulfillment | `orders_grid`, `smart_order_entry`, `print_engine` | `/api/admin/workspace`, `/api/print/[orderNo]`, `/api/admin/print/*` | Functional |
| 11 | Payments (Manual bKash/COD) | `orders_grid`, `control_center` → `operations`, `finance_product360` → `vat_escrow` | `/api/admin/workspace` | Partial (no automated gateway; Nagad/Rocket excluded) |
| 12 | Couriers & Remittances | `courier_360`, `print_engine` → `templates`, `control_center` → `vault` | `/api/admin/workspace` | Functional (manual/CSV; live APIs fail-closed `503`) |
| 13 | Shipping & District Rates | `courier_360` → `district_rates`, `control_center` → `operations` | `/api/admin/workspace` | Functional |
| 14 | Email (Resend) | `control_center` → `operations` (routing/toggles) & `vault` (`RESEND_API_KEY`) | `/api/admin/workspace`, `/api/admin/notifications` | Functional |
| 15 | SMS (Android SIM Gateway) | `control_center` → `vault` (creds) & `messaging_hub` (outbox/toggles) | `/api/admin/sms-gateway`, `/api/admin/sms-gateway/{dispatch,status}` | Functional |
| 16 | Owner Notifications & Push | `AdminNotificationCenter` & `control_center` → `operations` | `/api/admin/notifications`, `/api/cron/owner-notifications` | Functional |
| 17 | AI Integrations | None | None | Not implemented (0 SDKs/routes/UI) |
| 18 | SEO & Pixels | `control_center` → `storefront` (Meta Pixel/GA4 consent-gated) | `/api/admin/workspace` | Partial (no per-product SEO editor) |
| 19 | Tax (5% Margin VAT) & Currency | `finance_product360` → `vat_escrow` | `/api/admin/workspace`, `/api/admin/executive` | Partial (hardcoded BDT/Poisha & 500 bp margin VAT) |
| 20 | Security, 2FA & Emergency Stop | `users_and_rbac`, `control_center` → `vault` & `jobs_backups`, `phase5_readiness` | `/api/admin/auth`, `/api/admin/emergency`, `/api/admin/workspace` | Functional |
| 21 | System Health & Analytics | `sync_health` (`health`, `visitor_analytics`, `visibility`) | `/api/admin/system-health`, `/api/admin/analytics`, `/api/admin/analytics/visibility` | Functional |
| 22 | Backups & Scheduled Jobs | `control_center` → `jobs_backups` + `.github/workflows/backup.yml` | `/api/admin/workspace` (`create_system_backup_snapshot`) | Partial (no UI restore; `Run Now` disabled/unwired) |
| 23 | Immutable Audit Logs | `users_and_rbac` → `audit` | `/api/admin/workspace` | Functional |
| 24 | External Integrations | `control_center` → `vault`, `sync_health` → `sheets` | `/api/admin/workspace` | Functional (encrypted at rest `AES-256-GCM`) |

---

## 4. Complete Backend API Surface Serving `/admin`

### A. `/api/admin/*` Endpoints (21 Route Files)
1. `/api/admin/auth` — Admin/staff/vendor login (`scrypt` + TOTP 2FA), logout, session check, password change, MFA setup/disable.
2. `/api/admin/workspace` — Consolidated role-scoped workspace snapshot (`GET`) & allowlisted mutation dispatcher (`POST`, validated by `workspace-policy.ts`).
3. `/api/admin/executive` — Super-admin Executive Accounting, P&L, and GL/Operational/External reconciliation findings.
4. `/api/admin/vendors` — Vendor directory, create/update/suspend, capabilities, onboarding review, bulk CSV/JSON import & export.
5. `/api/admin/vendor-payouts` — Vendor payout register, create/approve/reject/mark-paid, direct settlement, single-order escrow early release.
6. `/api/admin/vendor-commissions` — Per-product vendor commission ledger & CSV export (`vendor-commission-core.ts`).
7. `/api/admin/vendor-kyc` — Admin KYC document list, signed private view, approve/reject.
8. `/api/admin/vendor-support` — Vendor support ticket queue & admin replies.
9. `/api/admin/brand-media` — Logo/favicon/hero/category image uploads to Supabase Storage (`public-catalog-media`).
10. `/api/admin/print/bulk` — Batch order PDF/ZIP generation.
11. `/api/admin/print/bulk/stream` — Streaming NDJSON progress + PDF/ZIP export.
12. `/api/admin/print/history` — Paginated print snapshot archive (`erp_list_print_snapshot_archive` in Postgres mode).
13. `/api/admin/customer-privacy` — Customer 360 consent record, activity read, DSR export (`CUSTOMER_DATA_EXPORTED`), and erasure/anonymization (`CUSTOMER_ANONYMIZED`).
14. `/api/admin/analytics` — First-party visitor analytics overview, daily rollups, storage budget & CSV export.
15. `/api/admin/analytics/visibility` — Visitor analytics visibility/exclusion toggles.
16. `/api/admin/notifications` — Owner notification inbox, read/ack, Web Push VAPID subscribe/unsubscribe, Resend alert settings.
17. `/api/admin/sms-gateway` — Android SMS gateway credentials (`enc:v1:`), outbox list, auto-SMS & background worker switches.
18. `/api/admin/sms-gateway/dispatch` — Manual/worker SMS dispatch trigger.
19. `/api/admin/sms-gateway/status` — Delivery receipt status lookup.
20. `/api/admin/system-health` — Live DB probe (`erp_read_runtime_state`), storage buckets, runtime mode & persistence diagnostics.
21. `/api/admin/emergency` — Super-admin global write/cron kill switch (`emergencyStopActive`).

### B. Related Non-`/api/admin/*` Endpoints Used by `/admin` & Operations (9 Route Files + 3 Express Health Routes)
- `/api/print/[orderNo]` — Single-order A4/4×6 PDF download & reprint audit gate.
- `/api/catalog/import` — Bulk CSV draft product catalog importer (`300 KB` cap).
- `/api/media` & `/api/media/[assetId]` — Managed product media staging upload (`63 MB` batch cap) & super-admin approval promotion (`product-staging` → `public-catalog-media`).
- `/api/cron/analytics-maintenance`, `/api/cron/owner-notifications`, `/api/cron/owner-notification-incidents`, `/api/cron/sms-gateway`, `/api/cron/courier-status` (`503 NOT_INTEGRATED`).
- Express root endpoints: `/api/health`, `/api/healthz`, `/api/diagnostics`.

---

## 5. Persistence Layer: 10 Runtime JSONB Documents & 57 PostgreSQL Tables

- **Engine & Access**: PostgreSQL via Supabase (`@supabase/supabase-js`, zero ORM). Application runtime uses `public.erp_runtime_state (id=TRUE, revision BIGINT, documents JSONB)` via `service_role` RPCs (`erp_read_runtime_state`, `erp_commit_runtime_state`, `erp_commit_print_runtime_state`, `erp_list_print_snapshot_archive`) with optimistic concurrency, `0014_audit_hardening.sql` O(N) `EXCEPT ALL` immutability checks, and local `.data/*.json` atomic lock/journal mode for non-production fixtures.

| # | Runtime JSONB Document | Core Entities / Keys | Primary Service Owner(s) |
|---|---|---|---|
| 1 | `erp-store.json` | `products`, `categories`, `reviews`, `orders`, `orderLines`, `siteSettings`, `idempotencyKeys`, `abandonedCarts`, `inquiries`, `manualBkashSubmissions`, `mediaAssets`, `customerProfiles` | `db/repository.ts`, `finance/manual-bkash-review.ts` |
| 2 | `erp-admin-store.json` | `users`, `roles`, `auditLogs` *(append-only)*, `orderMeta`, `blacklistedPhones` | `admin/admin-store.ts`, `admin/phase4a-service.ts` |
| 3 | `erp-security-sessions.json` | `customerPrincipals`, `adminSessions`, `customerSessions`, `customerOtpChallenges`, `rateLimits` | `security/crypto-session.ts` |
| 4 | `erp-phase3-store.json` | `warehouses`, `stockMovements` *(append-only)*, `stockReservations`, `transitionHistory`, `returnInspections`, `fulfillmentGroupsByOrder`, `orthogonalOrderStates` | `inventory/phase3-inventory-order-engine.ts` |
| 5 | `erp-phase4b-store.json` | `pickupBatches`, `courierRemittanceLedger` *(append-only)*, `courierClaims`, `vendors`, `vendorLedger` *(append-only)*, `payoutRequests`, `returnResolutions`, `printConfig`, `districtRateOverrides`, `manualCourierParcels`, `printSnapshots` *(archived to `erp_print_snapshot_archive`)*, `courierConfigs`, `orderPackaging`, KYC/support/controls | `admin/phase4b-service.ts`, `vendor/vendor-payout-register.ts`, `vendor/vendor-admin-service.ts` |
| 6 | `erp-phase4c-store.json` | `expenses`, `messageTemplates`, `messageLogs`, `automationRules`, `automationLogs`, `sheetsSyncHistory`, `scheduledJobs`, `encryptedCredentialsVault`, `automationKillSwitchActive`, `emergencyStopActive`, SMS & owner-notification state | `admin/phase4c-service.ts`, `db/backend-route.ts`, `notifications/owner-notification-*.ts` |
| 7 | `erp-phase4-gl-store.json` | `periods`, `journals` *(immutable when POSTED/REVERSED)*, `disputeHolds`, `reconciliations` | `finance/phase4-general-ledger-engine.ts` |
| 8 | `erp-phase5-courier-notif-store.json` | `shipmentBookings`, `webhookEvents`, `inAppNotifications`, `notificationLogs` | `courier/phase5-courier-notification-engine.ts` |
| 9 | `erp-phase6-store.json` | `abandonedCarts`, `webhookEvents`, `backupSnapshots`, `reviewModerationStatus`, `analyticsEvents`, `analyticsDaily`, `analyticsVisitorLinks`, `analyticsConsentRecords` | `admin/phase6-service.ts`, `analytics/analytics-repository.ts` |
| 10 | `erp-phase7-store.json` | `consignmentLots`, `priceProposals`, `flashCampaigns`, `maturityBatches`, `supplierProductOffers`, `fulfillmentGroups`, `customerRefunds`, `ledgerReversals` | `admin/phase7-service.ts` |

- **SQL Migrations (`artifacts/api-server/supabase/migrations/0001`–`0014`)**: **57 tables total** (55 relational domain tables across `0002`–`0008` + `erp_runtime_state` in `0009` + append-only `erp_print_snapshot_archive` in `0012`), 100% RLS-enabled, default public-schema least-privilege in `0013`, and O(N) runtime validation/immutability/geo/RLS hardening in `0014_audit_hardening.sql`. All 14 migrations are tracked in `phase5-service.ts:getSqlMigrationsManifest()` and verified on fresh PGlite via `pnpm run test:db:hardening`.

---

## 6. Shared-Module Blast Radius Map

| Shared Module | Consuming Surfaces | Regression Suites Covering Blast Radius |
|---|---|---|
| `lib/admin/phase4b-service.ts` (BE & FE mirror) | Print Engine (A4/3-Part/PDF v2), Orders Print Preview, Courier 360, Vendor Payouts, Escrow, Executive Accounting | `test:fin:regressions`, `test:order:financials`, `test:print:api`, `test:print:v2`, `test:admin:payouts`, `test:courier:fees`, `test:courier:reconciliation`, `test:print:browser` |
| `lib/admin/phase4c-service.ts` (BE & FE mirror) | Control Center (Vault, Jobs, Branding), Finance (P&L, Expenses, ROAS), Messaging Hub, Google Sheets Sync, Product 360 / Stock Intake | `test:fin:regressions`, `test:finance`, `test:finance:domain`, `test:finance:api`, `test:dashboard`, `test:messaging:api`, `test:audit` |
| `lib/admin/phase4a-service.ts` & `lib/security/*` | All `/api/admin/*`, `/api/vendor/*`, `/api/account/*`, Smart Order Entry, Orders Grid, RBAC & 2FA | `test:be:regressions`, `test:auth`, `test:login`, `test:security`, `test:admin:abuse`, `test:orders:api`, `test:parity` |
| `lib/money.ts` & `lib/i18n/ui-text.ts` (byte-identical FE/BE) | Storefront cart/checkout, Admin Finance/Vendors/Orders/Print, Vendor Portal, GL Engine | `test:parity`, `test:contracts`, `test:order:financials`, `test:vendors:commission`, `test:audit` |
| `components/admin/admin-erp-client.tsx` & `phase4c-panels.tsx` | All 15 `/admin` tabs, sheets, modals, Control Center, lazy chunk split | `test:fe:regressions`, `test:admin:panel`, `test:dashboard:browser`, `test:executive:browser`, `test:finance:browser`, `test:rbac:browser`, `test:orders:browser`, `test:print:browser`, `test:catalog:browser`, `test:vendors:browser` |
