# Completion Report — Vendor Portal (`/vendor`)

- **Branch:** `audit/vendor-portal-2026-12-05`
- **Date:** 2026-12-05
- **Role Scope:** `vendor` (`VendorClient` `/vendor`, 7 workspace tabs + Login/First-Login 2FA gate + Request Payout drawer)

---

## 1. Page Identified

- **Page:** Vendor Portal (`VendorClient`)
- **Route:** `/vendor` (`artifacts/panchabindu/src/App.tsx`, lazy-loaded)
- **Roles:** Authenticated `vendor` (`usr-vendor-001` / active vendor users; non-vendor staff accounts rejected at login & `/api/vendor/*` returns `403`, unauthenticated `/api/vendor/workspace` returns `401`)
- **Primary Components:**
  - `artifacts/panchabindu/src/components/vendor/vendor-client.tsx` (`VendorClient`: auth/2FA/first-login enrollment form, sticky header, `Request Payout` `<ResponsiveSheet>`, 7-tab nav bar, toast alerts)
  - `artifacts/panchabindu/src/components/vendor/vendor-tabs.tsx` (`DashboardTab`, `ProductsTab`, `ProductEditor`, `OrdersTab`, `EarningsTab`, `ProfileTab`)
  - `artifacts/panchabindu/src/components/vendor/commission-history-tab.tsx` (`CommissionHistoryTab`)
  - `artifacts/panchabindu/src/components/vendor/support-panel.tsx` (`SupportPanel`, `mode="vendor"`)
  - `artifacts/panchabindu/src/components/vendor/kyc-panel.tsx` (`KycPanel`, `mode="vendor"`)
  - `artifacts/panchabindu/src/components/shared/catalog-intake-panel.tsx` (`CatalogIntakePanel`, `variant="compact"`)
  - `artifacts/panchabindu/src/components/security/account-security.tsx` (`AccountSecurity`, MFA setup/disable/password change)

---

## 2. Functions & Sub-Functions Inspected

- **11 React components / tab & panel views** (`VendorClient` Login/Enrollment, Header/Nav, Request Payout Sheet, `DashboardTab`, `ProductsTab`, `ProductEditor`, `OrdersTab`, `EarningsTab`, `CommissionHistoryTab`, `SupportPanel`, `ProfileTab` + `KycPanel` + `AccountSecurity` + `CatalogIntakePanel`) `[TRACED]`.
- **11 API routes** (`GET /api/vendor/workspace`, `GET /api/vendor/overview`, `POST /api/vendor/products`, `POST /api/vendor/stock`, `POST /api/vendor/price-proposals`, `POST /api/vendor/payouts`, `POST /api/vendor/profile`, `POST /api/vendor/onboarding`, `GET /api/vendor/statement`, `GET/POST /api/vendor/support`, `GET/POST /api/vendor/kyc`) + `POST/GET /api/admin/auth` `[TRACED]`.
- **6 backend modules** (`vendor-auth.ts`, `vendor-workspace-service.ts`, `vendor-commission-core.ts`, `vendor-commission-service.ts`, `vendor-support.ts`, `vendor-kyc.ts`) and **2 client helper libs** (`commission-history.ts`, `product-intake.ts`) `[TRACED]`.

---

## 3. Connection Map & Verification Status

| Connected Surface / Module / API | Direction | Status | Notes |
| --- | --- | --- | --- |
| `/admin` (`VendorsHubPanel`, `VendorCommissionPanel`, `/api/admin/vendor-commissions`) | Bidirectional (Shared `vendor-commission-core.ts` & `KycPanel`) | **RE-TESTED** `[EXECUTED]` | `VendorCommissionPanel` render & commission tests pass (`25/25` `test:vendors`, `11/11` `test:vendors:commission`) after cancelled-order zeroing in `vendor-commission-core.ts`. |
| `/admin` (`VendorPayoutsLedgerPanel`, `/api/admin/vendor-payouts`, `/api/admin/vendors`) | Feeds & Consumes (Payouts, Capabilities, Self-Service Profile/Onboarding) | **VERIFIED** `[EXECUTED]` | `vendor-routes.test.ts` (`16/16`) verifies capability toggles, payout approve/reject/paid flows, and audit logs. |
| `/admin` (`Orders` / Courier Dispatch) | Feeds (`vendorLedger`, `orders`, `returnResolutions`) | **VERIFIED** `[EXECUTED]` | Order delivery & return resolution feed `OrdersTab`, `EarningsTab`, `CommissionHistoryTab`; validated in `test:domain` (`25/25`). |
| `/api/admin/auth` & `AccountSecurity` | Auth / Session / MFA / Password | **VERIFIED** `[EXECUTED]` | HttpOnly cookie session, CSRF double-submit, staff rejection (`403`/logout), first-login rotation tested live in Chromium. |
| Private Supabase Storage (`private-ops-evidence`, `KYC_BUCKET`) | Outbound (`POST/GET /api/vendor/kyc`) | **MOCK-TESTED / LIVE BLOCKED** `[EXECUTED]` / `[ASSUMED]` | Unit/security tests (`vendor-kyc.test.ts` `4/4`) pass with mock bucket; live Supabase Storage bucket unavailable in local sandbox (`503 PRIVATE_STORAGE_UNAVAILABLE`). |

---

## 4. Duplicates & Dead Code Scan

- Checked all vendor component/helper imports across `artifacts/` `[TRACED]`.
- Removed stale `eslint-disable-next-line react-hooks/exhaustive-deps` in `vendor-client.tsx` (`[EXECUTED]`).
- Reused `isSafeHttpUrl` from `@/lib/admin/order-management`, `localizedFetch` from `@/lib/i18n/localized-fetch`, and `uiText` from `@/lib/i18n/ui-text` instead of re-implementing URL/i18n translation logic `[TRACED]`.
- Replicated linear CSV formula-escaping logic (`bulk-csv-exporter.ts`) inside `statement/route.ts` without changing the existing leading-whitespace preservation tested by `vendor-routes.test.ts` (`' \t=HYPERLINK...'`).

---

## 5. Threat Matrix Summary & Stack Advisories

Full details saved in [`docs/audit/pages/vendor-portal-threats.md`](file:///F:/CODE/Panchagarh/docs/audit/pages/vendor-portal-threats.md).

- **Stack Advisories Verified:**
  - `react`/`react-dom@19.3.1`: patched against 2025/2026 RSC RCE/DoS advisories (`CVE-2025-55182`, `CVE-2026-126187`); pure client SPA doesn't expose RSC `[TRACED]`.
  - `vite@8.3.8`, `express@5.3.0`, `zod@4.6.7`: `osv-scanner` / `pnpm audit` show **0 production dependency vulnerabilities** (`cross-spawn@7.0.6` is devDependency-only under `eslint`/`orval`) `[EXECUTED]`.
- **Tested Abuse Cases:**
  - Unauthenticated access -> `401`; Admin/Staff session calling `/api/vendor/*` -> `403`; Vendor calling `/api/admin/*` -> `403` `[EXECUTED]`.
  - Cross-tenant BOLA/IDOR (`vendorId` query/body params, foreign `productId`/`variantId`/`ticketId`/`documentId`) -> `404`/`409` `[EXECUTED]`.
  - Missing CSRF / hostile `Origin` -> `403` `[EXECUTED]`.
  - Mass assignment on vendor POST schemas -> `400` (`strict()`) `[EXECUTED]`.
  - Support POST body > 16 KiB -> `413` `[EXECUTED]`.
  - Unsafe proof/product image URLs (`javascript:`, `data:`, control chars, creds) -> rejected (`400`) and stripped from UI links `[EXECUTED]` / `[TRACED]`.
  - CSV formula injection (`=`, `+`, `-`, `@`, `|`, tab, control chars) -> neutralized (`'`) `[EXECUTED]`.
  - Cancelled/reversed order inflation & clawback double-subtraction -> fixed and regression-tested `[EXECUTED]`.

---

## 6. Problems Found & Repairs Completed

| ID | Sev | Category | Finding & Root Cause | Fix & File(s) |
| --- | --- | --- | --- | --- |
| `VND-01` | **P1** | Security (XSS / Unsafe URL) | `lot.qcProofUrl`, `payout.proofUrl`, `entry.proofUrl` rendered raw `<a href=...>` with `rel="noreferrer"` (missing `noopener` & scheme validation); `vendorUpsertProduct` accepted `javascript:`/`data:` URLs in `images` and `variant.imageUrl`. | Guarded links with `isSafeProofHref` (`isSafeHttpUrl` / safe single-slash `/...`) + `rel="noopener noreferrer"` in `vendor-tabs.tsx`; enforced `isSafeVendorMediaUrl` in `vendor-workspace-service.ts`. |
| `VND-02` | **P1** | Security (Validation / CSRF / Body Caps) | `/api/vendor/support` POST lacked `assertJsonBodySize` cap; 6 vendor POST Zod schemas lacked `.strict()`; `statement/route.ts` failed ESLint `no-control-regex` and omitted `|` / fullwidth formula escapes; `SupportPanel`, `KycPanel`, and `EarningsTab` bypassed `localizedFetch`. | Added `assertJsonBodySize` (`support/route.ts`), `.strict()` across `payouts/profile/stock/price-proposals/onboarding/products`, linear `charCodeAt` CSV escaper (`statement/route.ts`), and `localizedFetch(..., 'admin')` + safe `sessionStorage` + mount guards (`support-panel.tsx`, `kyc-panel.tsx`, `vendor-tabs.tsx`). |
| `VND-03` | **P1** | Financial / Data Integrity | (a) `buildCommissionHistory` kept charging commission & payable (`Still to be paid: ৳ 20,750`) on `cancelled`/`reversed` orders lacking `returnResolution` rows; (b) `totalOwedPoisha` double-subtracted `clawbackDebtPoisha` (`availablePoisha` already included negative clawback entries); (c) Dashboard `Total Owed` hint omitted Pending + In-Request breakdown. | Zeroed realized `netSalePoisha`, `commissionPoisha`, `effectiveCommissionBp`, `payablePoisha`, `settledPoisha` when `escrow.stage === 'reversed'` (`vendor-commission-core.ts`, preserving `lineSubtotalPoisha`/`grossPayablePoisha`); removed double `- escrow.clawbackDebtPoisha` (`vendor-workspace-service.ts`); updated Dashboard KPI hints & `CommissionHistoryTab` reversed display (`vendor-tabs.tsx`, `commission-history-tab.tsx`). |
| `VND-04` | **P2** | UI / Localization / Wrapping | English mode displayed raw lowercase statuses (`delivered`, `cancelled`, `approved`, `requested`), raw `paymentStatus` (`unpaid`), raw ledger enums (`PAYOUT_HOLD`, `available`) & Bangla descriptions, US `MM/DD/YYYY` dates, and `৳` wrapping onto its own line in `CommissionHistoryTab`. | Bilingual `STATUS_LABELS`, `LEDGER_ENTRY_LABELS`, `BUCKET_LABELS`, `uiText()` localization, `formatShortDate`/`formatCommissionDate`, and `whitespace-nowrap` on numeric table cells (`vendor-tabs.tsx`, `commission-history-tab.tsx`). |
| `VND-05` | **P3** | Responsive / Touch / Code Quality | 44 baseline findings across 9 viewports & 3 engines: `40px` buttons/selects/search inputs (`Dashboard`, `Orders`, `CommissionHistory`), `38px`/`41px` `SupportPanel` input, `32px` toast dismiss button, ESLint `detect-unsafe-regex` (`parseTaka`) & stale `react-hooks` comment, un-cleared toast timer. | Upgraded all interactive controls to `min-h-[44px]` + `text-base md:text-sm|xs`, fixed `parseTaka` without nested regex, cleaned `toastTimerRef` on unmount/re-notify (`vendor-client.tsx`, `vendor-tabs.tsx`, `commission-history-tab.tsx`, `support-panel.tsx`, `kyc-panel.tsx`). |

---

## 7. Responsive Results Table (After Final Edit — `[EXECUTED]`)

Tested via `npm run test:vendors:browser` (`scripts/src/vendor-portal-audit-browser.mjs`):

| Viewport / Engine | Horizontal Overflow | Inputs `< 16px` (Mobile) | Touch Targets `< 44px` | Axe WCAG 2.1 AA | Status |
| --- | --- | --- | --- | --- | --- |
| Chromium `360x800` (all tabs) | `0px` | `0` | `0` | N/A (tested at 1440) | **FIXED / PASS** `[EXECUTED]` |
| Chromium `390x844` (all tabs) | `0px` | `0` | `0` | N/A | **FIXED / PASS** `[EXECUTED]` |
| Chromium `430x932` (all tabs) | `0px` | `0` | `0` | N/A | **FIXED / PASS** `[EXECUTED]` |
| Chromium `844x390` landscape | `0px` | `0` | `0` | N/A | **FIXED / PASS** `[EXECUTED]` |
| Chromium `768x1024` tablet | `0px` | `0` | `0` | N/A | **FIXED / PASS** `[EXECUTED]` |
| Chromium `1024x768` laptop | `0px` | N/A | `0` | N/A | **FIXED / PASS** `[EXECUTED]` |
| Chromium `1280x800` desktop | `0px` | N/A | `0` | N/A | **FIXED / PASS** `[EXECUTED]` |
| Chromium `1440x900` (Login + 7 tabs + Drawer) | `0px` | N/A | `0` | `0` violations across all 9 surfaces | **FIXED / PASS** `[EXECUTED]` |
| Chromium `1920x1080` desktop | `0px` | N/A | `0` | N/A | **FIXED / PASS** `[EXECUTED]` |
| Firefox `390x844` & `1280x800` | `0px` | `0` | `0` | N/A | **FIXED / PASS** `[EXECUTED]` |
| WebKit `390x844` & `1280x800` | `0px` | `0` | `0` | N/A | **FIXED / PASS** `[EXECUTED]` |

---

## 8. Test Results Summary (After Final Edit)

| Suite / Tool | Result | Evidence Tag | Notes |
| --- | --- | --- | --- |
| `npm run audit:eslint:vendor` | **PASS** (0 errors, 0 warnings across 20 vendor files) | `[EXECUTED]` | Security + a11y + TS rules. |
| `npm run typecheck` | **PASS** (all 4 workspace targets) | `[EXECUTED]` | `@workspace/{libs,api-server,panchabindu,scripts}`. |
| `npm run test:vendors:commission` | **PASS** (`11/11`) | `[EXECUTED]` | Includes cancelled-order zeroing assertion. |
| `npm run test:vendors` | **PASS** (`25/25`) | `[EXECUTED]` | Includes `CommissionHistoryTab`, `VendorCommissionPanel`, `VendorLedgerSupplyPanel`, CSV escaping. |
| `npm run test:intake` | **PASS** (`16/16`) | `[EXECUTED]` | `CatalogIntakePanel`, `DashboardTab`, `ProductsTab` intake metrics. |
| `npm run test:vendors:browser` | **PASS** (0 findings, 0 console/page/HTTP failures) | `[EXECUTED]` | Live Chromium (9 VPs + 7 tabs + Login/Staff-Reject/Support E2E/Drawer + Axe), Firefox, WebKit. |
| `vendor-routes.test.ts` (via `test:security`) | **PASS** (`16/16`) | `[EXECUTED]` | Includes URL validation, `.strict()` mass assignment, support 16 KiB limit, CSV pipe escape, clawback math. |
| `vendor-kyc.test.ts` (via `test:security`) | **PASS** (`4/4`) | `[EXECUTED]` | KYC metadata/mime/private-bucket checks (mock Supabase bucket). |
| `npm run test:domain --workspace=@workspace/scripts` | **PASS** (`25/25`) | `[EXECUTED]` | Shared money, validators, geo, persistence. |
| `npm run test:payments` & `test:admin:abuse` | **PASS** (`4/4` & `5/5`) | `[EXECUTED]` | Admin onboarding strict-key & bKash flows. |
| `npm run build` | **PASS** (`exit 0`) | `[EXECUTED]` | Production `esbuild` + Vite bundle. |
| Semgrep CE (`79` rules across 16 modified + 22 vendor files) | **PASS** (`0 findings`) | `[EXECUTED]` | Re-run after final `statement/route.ts` edit. |
| `npm run audit:gitleaks` | **PASS** (`0 leaks`) | `[EXECUTED]` | `main..HEAD`. |
| `test:security` overall (`10/12` files) | **PARTIAL (pre-existing)** | `[EXECUTED]` | 2 pre-existing `EMAIL-01` RBAC snapshot failures (`phase1-reconciliation.test.ts`, `workspace-rbac-snapshot.test.ts`) unrelated to `/vendor`. |
| OWASP ZAP / `testssl.sh` | **BLOCKED** | `[EXECUTED]` | Docker/WSL absent on host. |

---

## 9. Tests Added

1. `artifacts/api-server/imported/src/lib/vendor/vendor-commission-core.test.ts`: Cancelled/reversed line zero-commission / zero-payable / zero-net-sale assertion.
2. `artifacts/api-server/imported/src/lib/vendor/vendor-routes.test.ts`: Mass assignment `.strict()` rejections, Support `413` 16 KiB cap, statement CSV pipe/control char escaping, `totalOwedPoisha` clawback non-double-subtraction, unsafe `javascript:` image URL rejection.
3. `scripts/src/vendor-portal-audit-browser.mjs` + root `package.json` (`test:vendors:browser` & `audit:eslint:vendor`): End-to-end strict-auth Login, staff rejection, Support ticket creation + XSS probe, 7-tab & drawer Axe WCAG 2.1 AA, and 9-viewport x 3-engine responsive gate.

---

## 10. Manual Verification Checklist (Human)

1. **Real iPhone Safari / Mobile Device:** Log into `/vendor`, tap filters in `Commission History` & `Support` inputs (`font-size >= 16px`, zero zoom), open `Request Payout` sheet, check scroll lock & keyboard dismissal.
2. **Live Supabase Storage KYC Bucket:** On staging, verify private bucket `private-ops-evidence` exists with `public: false`, upload a real JPG/PNG in `Profile -> Private verification documents`, and test download via admin & vendor accounts.
3. **Production Database / RLS & Auth:** Verify `.env` `PANCHAGARH_ENABLE_SANDBOX_AUTH` is unset in production, test full TOTP 2FA enrollment + recovery code flow, and run `testssl.sh` / ZAP against staging.

---

## 11. Overall Verdict

- **Status:** **PASS WITH KNOWN SANDBOX GAPS (95%)** — Every in-scope P1/P2/P3 finding across `/vendor` is fixed and verified by automated + multi-browser tests; remaining 5% corresponds to Docker-blocked DAST (ZAP/testssl) and live Supabase Storage KYC bucket upload verification on staging.
