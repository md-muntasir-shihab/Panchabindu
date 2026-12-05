# Admin ERP Consolidation & FE-BE Upgrade Audit (2026-12-05)

- **Branch:** `audit/admin-consolidation-2026-12-05`
- **Role / Scope:** `/admin` Consolidated Panels (`dashboard`, `sync_health`, `finance_product360`, `crm_contacts`) + supporting BE/FE services (`phase4c-service.ts`, `workspace/route.ts`, `primitives.tsx`, `operational-help-modal.tsx`, `admin-erp-client.tsx`).

## 1. Consolidated Modules & Root-Cause Changes

### A. Unified Dashboard (`ড্যাশবোর্ড` / `Dashboard`, commit `ddaed3e`)
- **Removed standalone `today_screen` ("Today Operational Command Center"):** Merged all actionable queues (`CALL_TO_CONFIRM`, `FIX_ADDRESS`, `VERIFY_BKASH_TRX`, `READY_TO_PACK`, `READY_TO_BOOK_COURIER`, `Low Stock`), Super-Admin follow-up tiles (Unread Inquiries, Manual Claims, Payout Queue, Vendor Approvals, Abandoned Carts), clickable pipeline status bar, actionable orders table/cards (`Call`, `wa.me`, `Verify bKash`, `Confirm`, `Pack`, `Ship`), Low-Stock alerts, and collapsible glossary directly into `AdminCommandDashboard`.
- **Responsive + Single-Source:** Replaced horizontal vendor table overflow on mobile with stacked mobile cards (`sm:hidden`) + desktop table (`hidden sm:block`), removed cross-tab `"Today's work"` redirects, added `All Overview` / `Today Operations` / `Money & Analytics` view filter, and updated mobile bottom navigation button #1 to `dashboard`.

### B. Sync, Health & Analytics under `System & Security` (commit `47527b9`)
- **Merged `analytics` into `sync_health` under `settings` (`System & Security`):** Removed standalone `'analytics'` nav item (`AnalyticsPanel`) from `CRM & Messaging` (which now contains strictly CRM & Messaging).
- **Root-cause upgrades:** Rewrote `analytics-panel.tsx` strictly with `.admin-theme` semantic tokens (`bg-surface`, `text-ink`, `text-muted`, `text-success`, `text-danger`), exposed `jsErrors`, resolved `topProducts` UUIDs to localized product names/SKUs + avg dwell, added `server_orders` to conversion funnel, deduplicated event storage telemetry into `SyncHealthPanel`'s `'health'` tab alongside `/api/healthz` & `/api/admin/system-health`, and deleted dead `MessagingAutomationAndSheetsPanel` (~670 lines) from `phase4c-panels.tsx`.

### C. Finance, Money Map, Accounting & Promo (`finance_product360`, commit `c35f7ed`)
- **Removed `product360` ("Product and inventory overview") tab & duplicated stock/QC intake form** from Finance (`finance-panel.tsx` extracted cleanly and re-exported from `phase4c-panels.tsx`); renamed nav entry to `Finance, Money Map, VAT & Promo`.
- **Added missing backend-connected features & fixes:**
  - Fixed `upsertPromoCodeRule` `isActive` bug in BOTH `artifacts/api-server/imported/src/lib/admin/phase4c-service.ts` and `artifacts/panchabindu/src/lib/admin/phase4c-service.ts`, plus forwarded `isActive` in `artifacts/api-server/imported/app/api/admin/workspace/route.ts` and enforced percentage cap (`<= 10000 bp`).
  - Exposed previously hidden `ExecutiveAccountingSummaryDTO` fields (`totalVendorPendingLiabilityPoisha`, `totalVendorLockedLiabilityPoisha`, `totalVendorAvailableLiabilityPoisha`, `totalOperatingAndAdExpensesPoisha`) as an explicit **Vendor Escrow Liability Breakdown** section + `Operating & Ad Expenses` card.
  - Added bilingual expense form fields (`expenseDate`, `isRecurring`), category/channel filter pills, formula-safe CSV exports (`channel-roas.csv`, `expense-ledger.csv`), customer refund status badges + inline `Approve`/`Reject` actions (`resolve_customer_refund`), Promo Codes Directory with `Edit` & one-click `Activate`/`Pause` (`upsert_promo_code`), and **Margin-Safe Flash Campaign Engine** (`create_flash_campaign` + D-08 status indicator).
- **Accessible `!` Explainers (`FunctionInfoBadge`):** Added `variant?: 'info' | 'exclaim'` and exported `FunctionInfoBadge` in `primitives.tsx`; attached accessible `!` popovers (formal Title, Purpose, Formula/Rules, Financial Impact, Escape/outside-click dismiss, edge-aware positioning) to every Finance card, KPI group, table, and form.

### D. CRM, Contacts Directory, Cart Recovery & Blacklist (commit `5eefb5b`)
- **Fixed `high_risk` filter threshold:** Aligned `segment === 'high_risk'` in `crm-contacts-panel.tsx` to `fraudScore >= 60` (matching the red risk badge threshold).
- **Upgraded Directory, Cart Recovery, Blacklist & Privacy UX:**
  - Added 5-metric KPI strip (including `High Risk (60+)`, pending cart recoverable BDT, and lifetime revenue), dynamic District dropdown, pagination (`25/page`), formula-safe CSV export (`downloadCsv` using masked phone), mobile stacked contact cards (`sm:hidden`) + desktop table (`hidden sm:block`), and `<FunctionInfoBadge>` (`!`) explainers.
  - Added Abandoned Cart status filters (`All` / `Pending` / `Recovered`) + blacklisted customer warning badge & conversion block (`isCartBlacklisted`).
  - Added Blacklist search + cross-linked customer name / order & return counts + `"View 360"` jump.
  - Propagated error feedback cleanly on Privacy `Reveal` / `Export` / `Anonymise` (`customer-az-profile-view.tsx` + `customer-privacy-sections.tsx`; confirmed `adminFetch` handles `x-csrf-token` on `/api/admin/customer-privacy`).
  - Ensured all mobile filters/inputs use `>= 16px` (`text-base md:text-xs`) to prevent iOS zoom.

## 2. Verification Summary (`[EXECUTED]` Post-Final-Edit)

| Check | Result | Scope |
| --- | --- | --- |
| ESLint (`--max-warnings=0`) | **PASS (0 warnings)** | All modified/new Phase 1–5 TSX/TS/MJS files |
| `npm run typecheck` | **PASS (4/4 packages)** | Workspace libs, `@workspace/api-server`, `@workspace/panchabindu`, `@workspace/scripts` |
| `npm run build` | **PASS (exit 0)** | Server bundle + Vite production bundle |
| `npm run test:dashboard` | **15/15 PASS** | Unified Dashboard & summary math |
| `npm run test:analytics` | **37/37 PASS** | Analytics repository, maintenance, CSV, consent, privacy CSRF/auth |
| `npm run test:payments` | **4/4 PASS** | Manual bKash maker-checker verification |
| `phase4c.test.ts` & `phase7.test.ts` (isolated tmpdir) | **5/5 + 6/6 PASS** | Product/Money Map, Flash Margin Guard, Escrow Accounting, Refunds, Blacklist |
| `admin-orders-audit-api.test.mjs` (`preview.mjs:3198`) | **8/8 PASS** | Orders API & state-machine security |
| `crm-blacklist-enforcement.test.mjs` (`preview.mjs:3198`) | **3/3 PASS** | Cart recovery blacklist enforcement & risk parity |
| `admin-full-panel-audit-browser.mjs` (`preview.mjs:3198`) | **PASS** | Chromium/Firefox/WebKit smoke (`/admin` + `/vendor`), 9 viewports (`0px` overflow, `0` `<16px` inputs), all 15 consolidated Admin tabs desktop + 12 mobile, WCAG 2.1 AA Axe (`0` violations) |
| Targeted live verifications (`verify_phase1..4`) | **PASS** | Live `!` badges, Expense add, Promo Active/Pause toggle, Sync/Health/Analytics 3 sub-tabs, Privacy Reveal CSRF POST |
| Semgrep SAST (`p/typescript`, `p/react`, `p/owasp-top-ten`) | **0 findings (79 rules / 14 files)** | All modified/added FE + BE source files |
