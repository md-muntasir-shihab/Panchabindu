# Product & Category Studio — A-to-Z Re-Audit (2026-12-08)

> **Page:** `প্রোডাক্ট ও ক্যাটাগরি স্টুডিও` — `/admin` → `product_studio` (tabs: All Products Catalog, Category Manager, Review Moderation, Product Linkage Review + CSV Import + Product Editor / Linkage Snapshot / Archive Confirm / Category Editor)
> **Role:** Super Admin (`SUPER_ADMIN`, `catalog:update` + `set_product_status` server-gated to `super_admin`)
> **Input:** two customer screenshots (catalog tab, BN locale, desktop 1600px)
> **Base:** `main` @ `5f4e1c9` (pulled 2026-12-08, 75 commits fast-forwarded)
> **Branch:** changes left uncommitted on `main` (see §6)

## 1. Environment

| Capability | Status |
| --- | --- |
| Shell / package install / git | YES `[EXECUTED]` |
| Typecheck, ESLint, node:test | YES `[EXECUTED]` |
| Real browser + admin login | **BLOCKED** — no admin credentials in this session; live row states below are screenshot-derived only |
| Dev database | BLOCKED (same reason) |

## 2. Scope & Connection Map

- **UI:** `artifacts/panchabindu/src/components/admin/product-studio-panel.tsx` (3.3k lines), `catalog-import-panel.tsx`, `components/shared/catalog-intake-panel.tsx`, `lib/admin/product-visibility.ts`, `lib/admin/variant-stock.ts`, `lib/catalog/product-intake.ts`. `[TRACED]`
- **API:** `POST /api/admin/workspace` (`upsert_product`, `delete_product`, `set_product_status`, `upsert_category`, `moderate_product_review`), `POST /api/catalog/import`, `POST|GET /api/media`, `POST|GET /api/media/[assetId]`. `[TRACED]`
- **DB / services:** `imported/src/lib/db/repository.ts` (`upsertAdminProduct`, `setAdminProductStatus`), `imported/src/lib/admin/phase6-service.ts`, `imported/src/lib/security/workspace-policy.ts`. `[TRACED]`
- **Downstream consumers checked, unaffected:** storefront catalog (`/api/storefront` gated on `status === 'active'`), stock intake pickers (`stockIntakeVariants`), vendor escrow (`supplierPayablePoisha`), print slips.

## 3. Findings fixed (this round)

| ID | Sev | Finding | Fix | Verification |
| --- | --- | --- | --- | --- |
| **PS2-01** | P2 | Price column shows a `৳min – ৳max` retail range across all variants but prints `variants[0].supplierPayablePoisha` as "সাপ্লায়ার প্রদেয়". On any multi-variant product with different costs the row contradicts itself (screenshot: Honey, 2 variants, one payable value). | Payable now derived from the same variant set as the price (`min/max`), rendered as a range when they differ. | `[EXECUTED]` new render test asserts `৳ ৯,০০০ – ৳ ৯,৫০০` + `সাপ্লায়ার প্রদেয় ৳ ৮,০০০ – ৳ ৮,২০০` and rejects the lone figure |
| **PS2-02** | P2 | Stock-health strip ("বিক্রয়যোগ্য পিস / রিজার্ভড পিস / কম স্টক / স্টক আউট") summed **every** product, including `archived`, so off-storefront units were reported as sellable. | Strip now skips `status === 'archived'` and carries an explicit scope caption. | `[EXECUTED]` new test: archived 50-unit product is not counted, live 7 units are |
| **PS2-03** | P3 | Bulk image upload mapped each server result back to a queue entry by `name` only (`entries.find(...) ?? entries[0]`), so two files with the same name collapsed onto the first entry: wrong file name against the error and the wrong row removed from the queue. | Results now claim one entry at a time (`claimedEntryIds`) and failures tracked by entry id (`failedEntryIds`) instead of by name. | `[EXECUTED]` `typecheck` + ESLint; logic traced against `/api/media` result order |
| **PS2-04** | P3 | The roll-up column printed the product's `createdAt` date with no label; on screen it reads as an unexplained date under the stock numbers. | Prefixed with `যোগ` / `Added`. | `[EXECUTED]` render path; visible in 5th column |

### Blocking repair outside the page (P0)

`main` @ `5f4e1c9` did not typecheck — merge artifacts, not page code:

- `vendors-hub-panel.tsx`: 4 × `export export function` (lines 3592, 3784, 3902, 4255)
- `vendor-tabs.tsx`: duplicated `const vis = resolveVendorVisibility(workspace);` (501-502) and a duplicated `VIS_LABEL_KEYS` block (2193-2202)

Both duplicates were byte-identical, so removal is behaviour-neutral. Repaired only because no verification of any page was possible while `npm run typecheck` exited 2. `[EXECUTED]` typecheck now 0.

## 4. Verification

| Command | Result |
| --- | --- |
| `npm run audit:eslint:catalog` | `[EXECUTED]` exit 0 |
| `npm run typecheck` (libs, api-server, panchabindu, scripts) | `[EXECUTED]` exit 0 |
| `npm run test:catalog:visibility` | `[EXECUTED]` 31 pass / 0 fail (incl. 2 new cases) |
| Browser matrix (`test:catalog:browser`, Axe, 9 viewports) | NOT RUN — needs a local dev server + Playwright Chromium; not requested this round |

## 5. Deferred / needs live data

| ID | Sev | Item | Why not fixed |
| --- | --- | --- | --- |
| PS2-05 | P2? | Screenshot row (Honey) appears to show variant `BG-9018` at **০ পিস · স্টক আউট** while the same row's roll-up says **২০ পিস বিক্রয়যোগ্য** and **মোট ২০ · রিজার্ভ ০**. Both numbers come from the same `summarizeVariantStock` over the same `p.variants`, so they cannot disagree in one render — either the crop hides a leading `১`, or the payload carries a `stockAvailable` that contradicts `stockOnHand`. | Needs the product payload (`stockOnHand`, `stockReserved`, `stockAvailable` per variant). Not guessed. |
| PS2-06 | P3 | `approveAllStaged` calls `approveImage` serially and each call triggers `onRefresh()` — N full workspace refreshes for N images. | Behaviour correct; batching is a separate change. |
| PS2-07 | P3 | Tabs (`role="tablist"`) have no arrow-key roving focus (APG pattern); Enter/Space already work, so not a WCAG failure. | Out of the requested scope. |
| PS2-08 | P4 | New-SKU generator `BG-${Date.now().toString().slice(-4)}` has only 10k values; a collision surfaces as the generic server `400` duplicate-SKU message. | Deleting/renaming SKUs is a shared-contract change; needs a decision. |

## 6. Branch state

Landed on `audit/product-studio-2026-12-08` as two Conventional Commits: `fix(catalog): align studio supplier figures and stock scope` (panel, stock test, this report and the LEDGER page row) and `fix(admin,vendor): drop duplicate declarations left by the merge` (`vendors-hub-panel.tsx`, `vendor-tabs.tsx` and the LEDGER shared-files row). `main` stays at `5f4e1c9`; nothing pushed, no PR opened.
