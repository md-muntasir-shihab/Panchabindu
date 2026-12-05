# Product & Category Studio — Full Audit Report (2026-12-05)

> **Page:** `Product & Category Studio` (`/admin` -> `product_studio` tab: `All Products Catalog`, `Category Manager`, `Review Moderation`, `Product Linkage Review` + `CatalogImportPanel` CSV Import + 4 Modals: **Product Editor**, **Product Linkage Snapshot**, **Archive Confirmation**, **Category Editor**)
> **Role:** Super Admin (catalog/category writes, CSV bulk import, media staging/approval, publish status) + Marketing Manager (`moderate_product_review` via `catalog:update`)
> **Branch:** `audit/product-studio-2026-12-05`
> **Date:** 2026-12-05

## 1. Scope & Connection Map (Step A)

- **UI Surfaces:** `artifacts/panchabindu/src/components/admin/product-studio-panel.tsx` (`ProductManagementStudioPanel`), `artifacts/panchabindu/src/components/admin/catalog-import-panel.tsx` (`CatalogImportPanel`), `artifacts/panchabindu/src/lib/admin/product-visibility.ts`. `[TRACED]`
- **Backend Endpoints & Services:** `artifacts/api-server/imported/app/api/admin/workspace/route.ts` (`upsert_product`, `delete_product`, `set_product_status`, `upsert_category`, `moderate_product_review`), `artifacts/api-server/imported/app/api/catalog/import/route.ts`, `artifacts/api-server/imported/app/api/media/route.ts`, `artifacts/api-server/imported/app/api/media/[assetId]/route.ts`, `artifacts/api-server/imported/src/lib/db/repository.ts` (and FE mirror `artifacts/panchabindu/src/lib/db/repository.ts`), `artifacts/api-server/imported/src/lib/media/catalog-import.ts`. `[TRACED]`

## 2. Findings Resolved & Verified

| ID | Severity | Finding | Root Cause Fix | Verification |
| --- | --- | --- | --- | --- |
| **PS-01** | **P2** | `upsert_product` silently clamped invalid variant weights (`< 100g`) up to `100g` instead of rejecting (weight parity gap vs CSV import `CAT-02`), while Zod allowed `weightGrams >= 10` | Enforced `weightGrams` integer bounds `100..100_000` in both Zod (`workspace/route.ts`) and `upsertAdminProduct` (`repository.ts` FE/BE mirrors) | `[EXECUTED]` `verify_product_studio.mjs` (`weightGrams=50` rejected HTTP `400`), `test:catalog:import-weight` (`2/2` PASS) |
| **PS-02** | **P2** | `upsertAdminProduct` auto-injected fake `"100% Original & Verified"` specs whenever `specs` was submitted empty, regenerated product/category slugs on English name renames, and defaulted `isFeatured: true` / `status: 'active'` on raw backend calls | Removed fake default spec injection (`specs: normalizedSpecs`), preserved `existingProduct.slug` / `existingCategory.slug` on updates without explicit slug override, and defaulted new records to `isFeatured: false` & `status: 'draft'` in both `repository.ts` mirrors | `[EXECUTED]` `verify_product_studio.mjs` (empty `specs: []` stays `0`; `nameEn` rename preserves `slug`), `test:catalog:api` (`7/7` PASS) |
| **PS-03** | **P2** | Creating a new draft product in `ProductManagementStudioPanel` failed to populate `publishProductId` on the status banner (`editingProduct.productId` was `undefined` before save), hiding the one-click `"Publish now"` / `"এখনই লাইভ করুন"` CTA | Resolved `savedProductId` from server `data.product.productId` when setting draft save banner feedback | `[EXECUTED]` `verify_product_studio.mjs` across Chromium/Firefox/WebKit (`Publish now` / `এখনই লাইভ করুন` banner visible, `>=44px` height) |
| **PS-04** | **P2** | `/api/catalog/import` lacked `.strict()` schema validation, control-character checks on `mapping`, explicit `INVALID_JSON` 400 handling, and `Cache-Control: private, no-store`; `/api/media` & `/api/media/[assetId]` lacked bounds on `productId`/`assetId` and `Cache-Control: private, no-store`; workspace product/category/review schemas lacked `.strict()` | Tightened Zod `.strict()` schemas on `workspace/route.ts` and `/api/catalog/import`, added linear control-char & length guards on `mapping`/`productId`/`assetId`, added structured `400 INVALID_JSON` handling, and added `Cache-Control: private, no-store` headers on import & media endpoints | `[EXECUTED]` `verify_product_studio.mjs` (`400 INVALID_JSON`, `.strict()` key rejection, `private, no-store` header assertions), `catalog-import.test.ts` (`2/2` PASS), `test:catalog:api` (`7/7` PASS) |
| **PS-05** | **P3** | Stale unreachable frontend duplicate `artifacts/panchabindu/src/lib/media/catalog-import.ts` (`CAT-01`) imported server/node modules in the SPA tree | Deleted dead duplicate `artifacts/panchabindu/src/lib/media/catalog-import.ts` (`fe71a36` / verified removed in tree) | `[EXECUTED]` `Test-Path` = `False`, `npm run typecheck` (`0`), `npm run build` (`0`) |
| **PS-06** | **P3** | Review Moderation tab leaked Bangla status labels (`অনুমোদিত`/`মুলতুবি`/`বাতিলকৃত`) in EN locale, `ProductManagementStudioPanel` used hardcoded `emerald-*`/`amber-*`/`sky-*` colors instead of semantic tokens, and new product modal could default to an inactive vendor | Added bilingual EN review status labels, replaced hardcoded palette classes with high-contrast semantic tokens (`text-ink` on `bg-success/10` / `bg-warning/10` / `bg-info/10`), and preferred `vendors.find(v => v.status === 'active')` | `[EXECUTED]` `verify_product_studio.mjs` (0 EN Bangla status leaks across Chromium/Firefox/WebKit), `test:catalog:browser` (0 Axe WCAG 2.1 AA violations) |
| **PS-07** | **P3** | Mobile touch target height fell below `44px` on the CSV file input (`csv-file` `16px`) and mobile feedback banner dismiss button (`32px`) | Added `min-h-11 py-2` on CSV file input in `catalog-import-panel.tsx` and `min-h-11 min-w-11 lg:min-h-8 lg:min-w-8` on banner dismiss button in `product-studio-panel.tsx` | `[EXECUTED]` `verify_product_studio.mjs` (`csv-file` height >= 40px, mobile banner dismiss >= 44px on Chromium/Firefox/WebKit), `test:catalog:browser` (9 viewports 0 overflow/smallInputs) |

## 3. Shared Files Changed & Verification Summary

- **Shared files touched (`7950f87` + `fe71a36`):** `artifacts/api-server/imported/app/api/admin/workspace/route.ts`, `artifacts/api-server/imported/app/api/catalog/import/route.ts`, `artifacts/api-server/imported/app/api/media/route.ts`, `artifacts/api-server/imported/app/api/media/[assetId]/route.ts`, `artifacts/api-server/imported/src/lib/db/repository.ts`, `artifacts/panchabindu/src/lib/db/repository.ts`, `artifacts/panchabindu/src/components/admin/product-studio-panel.tsx`, `artifacts/panchabindu/src/components/admin/catalog-import-panel.tsx`, deleted `artifacts/panchabindu/src/lib/media/catalog-import.ts`.
- **Commands executed after final code edit (`[EXECUTED]`):**
  - `npm run audit:eslint:catalog` -> exit `0`
  - `npm run typecheck` (all 4 packages: `libs`, `api-server`, `panchabindu`, `scripts`) -> exit `0`
  - `npm run test:catalog:visibility` -> `19/19 PASS` (`15` UI/helper + `4` stock-intake server cases)
  - `npx tsx --tsconfig artifacts/api-server/tsconfig.json --test artifacts/api-server/imported/src/lib/media/catalog-import.test.ts` (temp sandbox fixture) -> `2/2 PASS`
  - `npm run test:catalog:api` (against isolated preview on `127.0.0.1:3198`) -> `7/7 PASS`
  - `npm run test:catalog:import-weight` (against `127.0.0.1:3198`) -> `2/2 PASS`
  - `npm run test:catalog:browser` (against `127.0.0.1:3198`) -> PASS across all 9 viewports (`0px` overflow, `0` `<16px` inputs, `0` console/HTTP errors) + 9 Axe WCAG 2.1 AA scans (`0` violations)
  - Cross-browser post-fix regression (`verify_product_studio.mjs` against `127.0.0.1:3198`) -> `5/5` API checks + Chromium, Firefox, WebKit mobile (`360x800`) & desktop (`1440x900`) PASS
  - `.venv\Scripts\semgrep.exe --config p/typescript --config p/react --config p/owasp-top-ten --no-git-ignore --quiet ...` -> exit `0` (`0` findings)
  - `npm run build` -> exit `0`
  - `npm run audit:gitleaks` -> exit `0` (`16` commits scanned, `0` leaks)
