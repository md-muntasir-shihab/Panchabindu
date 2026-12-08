# ভেন্ডরস ড্যাশবোর্ড — সার্বিক হিসাব ট্যাব (2026-12-08)

> **Page:** `০৮. ভেন্ডরস` → sub-tab `সার্বিক হিসাব · শুধু দেখা` — `/admin` (`vendors` → `overview`)
> **Role:** Super Admin (screenshot header `SUPER_ADMIN`); the same tab renders for staff roles with server totals absent
> **Input:** one customer screenshot (BN, 1600px desktop)
> **Base:** `audit/vendors-dashboard-2026-12-08` (branched from `audit/product-studio-2026-12-08`, which carries the P0 merge repair needed for `typecheck`)
> **Note:** the page sits behind admin login, so the sweep below is code + static-render only.

## 1. Scope & connection map

- **UI:** `artifacts/panchabindu/src/components/admin/vendors-overview-tab.tsx` (read-only overview, 592 lines), `vendors-unified-panel.tsx` (loads `/api/admin/vendors` control snapshot, merges rows), `admin-erp-client.tsx` (tab `vendors`). `[TRACED]`
- **API:** `GET /api/admin/vendors` → `vendor-admin-service.buildVendorAdminSnapshot` (`overviewTotals`). `[TRACED]`
- **Services / data:** `p4b` vendor profiles + `vendorLedger`, `payoutRequests`, `returnResolutions`, `p7.consignmentLots`, `erp.products`, `phase6` scorecards/commission summary. `[TRACED]`
- **Consumers checked, unaffected:** vendor 360 drawer, payouts tab, bulk/CSV tab (they read the same snapshot but not the KPI row).

## 2. Screenshot reconciliation (checked before reporting anything)

| Card | Screenshot | Reconciles? |
| --- | --- | --- |
| মোট ভেন্ডর পার্টনার | `৪ / ৫`, caption `১ অপেক্ষমাণ · ০ স্থগিত` | YES — 4 active of 5, 1 pending |
| স্টোর কনসাইনমেন্ট স্টক মূল্য | `৳ ১,০৯,২৪০`, `৬ পণ্য · ১১৩ পিস মজুদ` | YES — server computes `stockAvailable × supplierCostPoisha` |
| এসক্রো ফাউন্ড ওয়াটারফল | header `৳ ৩১,৩২০`; ৩,১২০ (10.0%) + ২৪,২০০ (77.3%) + ৪,০০০ (12.8%) | YES — segments sum to the header and each share matches its base |

An earlier reading of `৳ ৮,০০০` / `৮ / ৬` was a Bengali-digit misread (৪ vs ৮, ৫ vs ৬). No defect there — recorded so it is not re-reported.

## 3. Findings fixed

| ID | Sev | Finding | Fix | Verification |
| --- | --- | --- | --- | --- |
| **VD-01** | P2 | Non-super-admin staff never receive `supplierCostPoisha` (Product 360 redacts it unless `isSuperAdmin`), and `loadControlSnapshot()` early-returns for them, so `overviewTotals` is null and the tab recomputes the KPI row client-side. Result: "স্টোর কনসাইনমেন্ট স্টক মূল্য" silently printed **৳ ০** instead of the real valuation, with no hint that cost data was redacted. | The stock card now renders `—` plus "ক্রয়মূল্য আপনার রোলে দেখা যায় না" when no variant exposes `supplierCostPoisha` and server totals are missing. | `[EXECUTED]` new render test (no cost data → em dash + hint; server totals → `৳ ১,০৯,২৪০`) |
| **VD-02** | P2 | When `overviewTotals` is unavailable the fallback silently switches definitions (commission from scorecard margin instead of realized commission, returns from ledger reversals instead of return resolutions, stock value from `supplierPayablePoisha` instead of `supplierCostPoisha`) while the cards keep the same labels. | The KPI grid now leads with a `role="status"` notice: server totals unavailable, figures below are estimated from the workspace snapshot. | `[EXECUTED]` render test asserts the notice present without totals and absent with them |
| **VD-03** | P3 | "ভেন্ডরদের মোট অর্জিত" caption read `নিট বিক্রয়` (net sales) in BN but `Gross Sales` in EN for `totalNetSalesPoisha`. | EN label corrected to `Net Sales`. | `[EXECUTED]` render test: EN contains `Net Sales:`, never `Gross Sales:` |
| **VD-04** | P3 | Escrow bar gave every bucket a `2%` floor (`Math.max(2, pct)`), so a run of tiny buckets pushed the row past 100% and `overflow-hidden` silently clipped the last segment. | Widths are strictly proportional again (they sum to exactly 100% by construction). | `[EXECUTED]` render test with a 0.28% bucket: 3 segments, each ≤100%, sum 100 |

## 4. Verification

| Command | Result |
| --- | --- |
| `npx tsx --tsconfig artifacts/panchabindu/tsconfig.json --test …/vendors-overview-tab.test.ts` | `[EXECUTED]` 4/4 pass |
| `npm run typecheck` | `[EXECUTED]` exit 0 |
| `npx eslint vendors-overview-tab.tsx vendors-overview-tab.test.ts` | `[EXECUTED]` exit 0, no warnings |
| `npm run test:vendors` | `[EXECUTED]` 29/29 pass (25 existing + 4 new) |
| Browser matrix / Axe | NOT RUN — admin credentials unavailable |

## 5. Deferred / observed

| ID | Sev | Item | Why not fixed |
| --- | --- | --- | --- |
| VD-05 | P3 | `overviewTotals` is skipped entirely for non-super-admin (`loadControlSnapshot` early return), so staff never see authoritative totals — only the estimate. | Fetching the snapshot for read-only staff raises a permission question for the page owner. |
| VD-06 | P3 | `totalCommissionPoisha` fallback uses `scorecard.platformMarginGeneratedPoisha` (generated margin) vs the server's realized `commissionSummary`. | Covered by the new estimate notice until the definitions are unified. |
| VD-07 | P4 | Escrow percentages are rounded per segment, so on some datasets they can sum to 100.1%. | Display-only. |
