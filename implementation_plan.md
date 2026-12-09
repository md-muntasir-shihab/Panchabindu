# Implementation Plan — P5 (Admin PDF Design + Courier Config) and P6 (Bulk Print Route, Snapshots, Security/QA)

> This document replaces the earlier draft plan. The earlier draft assumed no PDF engine existed. That is no longer true: P0–P4 are already committed on `audit/messaging-hub-2026-12-08` (PR #96). This plan covers only what is left, and it was written after reading the real files.

## [Overview]

**Goal:** finish the two remaining phases of the approved two-page A4 order PDF system — let a super admin control the PDF design and courier configuration from the existing admin print panel (P5), then add a server-side bulk print endpoint that emits a ZIP of per-order PDFs, records a print snapshot for every generated file, and never lets a non-super-admin receive the internal cost/margin page (P6).

**Scope.** Only the order-document vertical: `artifacts/api-server/imported/src/lib/pdf/*`, `artifacts/api-server/imported/src/lib/admin/phase4b-service.ts`, the admin workspace route, one new route file, the route registry, the existing admin print panel, and tests. Nothing else is restyled or refactored.

**What already exists (verified by reading the code):**

- `src/lib/pdf/invoice-page1.ts` (916 lines) — `buildInvoicePage1Pdf(input)`, `InvoicePage1Input`, `buildStickerQrPayload`, `toBanglaDigitString`. Draws header, customer/address, items, totals, dashed cut, sticker (Code128 + QR), COD box, packaging checklist, footer. Colours are module constants (`BRAND`, `BRAND_DARK`, `BRAND_WASH`, `COD_WASH`, `DISCOUNT`). No logo drawing.
- `src/lib/pdf/internal-report-page2.ts` (372 lines) — `buildInternalReportPage2Pdf(input)`, `InternalReportPage2Input` (order info, supplier lines, accounting, courier, transactions, checklist, footer).
- `src/lib/pdf/layout.ts` (308 lines) — `A4`, `PageWriter` (cursor + continuation pages), `DensityProfile`, `pickDensityProfile`, `sanitizeText`, `INK/MUTED/RULE/WHITE`.
- `src/lib/pdf/order-print-document.ts` — merges Page 1 + optional Page 2 into one PDF, rejects mismatched order numbers.
- `src/lib/pdf/order-print-bulk.ts` — JSZip bulk builder, caps at 50 orders, dedupes order numbers, isolates failures, but hardcodes `PB_{date}_ORDER-{no}_FULL.pdf` and `PB_ORDERS_{date}_BATCH-{nnn}.zip`.
- `src/lib/admin/phase4b-service.ts` — `generateOrderPrintSlips()` already builds `CustomerSafeSlipPartDTO` (branding, customer, alternate phone, carrier, customer type, full address, notes, totals, items) and `InternalSlipPart3DTO` (supplier lines, vendor split, accounting, courier). It already enforces super-admin-only cost fields. It already contains types `OrderPackagingRecord`, `PrintSnapshotRecord`, `CourierConfigRecord`, `OrderPrintConfig`, and functions `readOrderPackaging`, `updateOrderPackaging`, `getCourierConfig`, `upsertCourierConfig`, `recordPrintSnapshot`, `listPrintSnapshots`, plus store keys `orderPackagingRecords`, `printSnapshots`, `courierConfigs`, `printConfigV2`.
- `updatePrintTemplateConfig()` validates the legacy 3-part config; the workspace operation `update_print_config` is gated by `settings_control_center:update` and super_admin.
- `app/api/print/[orderNo]/route.ts` — session + CSRF + reprint-reason + `PRINT_*` audit; `finance` copy returns JSON Part 3 and is super-admin only.
- `artifacts/panchabindu/src/components/admin/print-engine-panel.tsx` — 3 tabs (queue/templates/history); the templates tab is already super-admin-only and already POSTs `update_print_config`.

**What is actually missing (this is the work):**

1. Renderers take no design input. `accentHex`, logo position, field visibility, font scale are not wired anywhere.
2. `OrderPrintConfig`, `CourierConfigRecord` and `PrintSnapshotRecord` are declared but never seeded, never validated, never exposed by the workspace API, never rendered in the UI, and `upsertCourierConfig` accepts any object with no validation.
3. There is **no mapper** from live ERP state to `InvoicePage1Input` / `InternalReportPage2Input`. The renderers are only used by tests with fixtures. This is the largest hidden item and it blocks P6.
4. No `/api/admin/print/bulk` route. No binary PDF response anywhere. The ZIP builder always names files `FULL`.
5. `printSnapshots` is never written by any code path; `orderPackagingRecords` is never read by the UI.
6. `0012_print_v2.sql` is a **draft**, not an applied migration (`supabase/drafts/`); live persistence is the JSON runtime store. No SQL migration will be added in P5/P6.

## Key decisions (state these assumptions)

- **D-1 Persistence = runtime JSON store.** `printConfigV2`, `courierConfigs`, `printSnapshots` live in `erp-phase4b-store.json` through `readPhase4BStore`/`writePhase4BStore`, like the existing `printConfig`. The draft SQL `0012` stays a draft. Reason: the live system has no applied `print_snapshots` table, and adding one would create a second source of truth.
- **D-2 "Link to print_logs" = link to the immutable audit log.** The live log of record is `adminStore.auditLogs`. `PrintSnapshotRecord` gets `auditLogId?: string` and stores the id returned by `appendImmutableAuditLog()` (`admin-store.ts:599` returns the record). No draft-table dependency.
- **D-3 Font setting is limited to what can really render.** Only `NotoSansBengali-Regular.ttf` is bundled and Bangla needs HarfBuzz shaping. The admin can set **font scale** and **bold headings**, not swap families. Offering a family list would either break Bangla shaping or silently ignore the setting. This is documented in the UI help text.
- **D-4 Admin UI lives inside the existing Template Settings tab.** The tab is already super-admin-only and already saves config. A new page/route would duplicate navigation, permissions and fetch logic.
- **D-5 Bulk endpoint always returns a ZIP** (1–50 orders, one PDF per order, never a combined PDF), `application/zip`, `PB_ORDERS_YYYYMMDD_BATCH-001.zip`. Single-order binary PDF download stays on `/api/print/[orderNo]` (new `full` / `customer` PDF branches).
- **D-6 Logo is optional and fail-open.** The PDF fetches `siteSettings.storefront.logoUrl` server-side with a short timeout and an HTTPS-only check; on failure it draws the brand initial mark. Logo URL is never accepted from the request.
- **D-7 Mapper reuses `generateOrderPrintSlips`.** It already produces the role-safe DTOs, so the mapper adapts `OrderPrintSlipBundle` → page inputs instead of re-deriving business fields. One mapping path, no duplicated financial logic.

## [Types]

1. **`OrderPrintConfig` (extend, `phase4b-service.ts`)** — keep every existing field, add:
   - `layout.logoPosition: 'left' | 'center' | 'right' | 'hidden'`
   - `layout.showItemThumbnails: boolean`
   - `typography: { fontScale: number; boldHeadings: boolean }` (fontScale 0.85–1.15, step 0.05)
   - `fields` keys become a closed set: `customerName | customerPhone | customerAlternatePhone | customerEmail | customerCarrier | customerType | fullAddress | customerNote | itemSku | itemVariant | itemThumbnail | paymentBreakdown | advancePaid | packagingChecklist | courierSticker`. The last four are `lockProtected: true` and cannot be turned off.
2. **`DEFAULT_ORDER_PRINT_CONFIG: OrderPrintConfig`** — new export, seeded from `siteSettings` where relevant, used when `printConfigV2` is absent and by `readPrintDesignSettings()`.
3. **`PdfDesignSettings` (new, `src/lib/pdf/design.ts`)** — renderer-facing, framework-free:
   ```ts
   export interface PdfDesignSettings {
     accentHex: string;              // '#0f6bff'
     logoPosition: 'left' | 'center' | 'right' | 'hidden';
     fontScale: number;              // 0.85..1.15
     boldHeadings: boolean;
     showSection: { businessHeader: boolean; customerInfo: boolean; address: boolean; items: boolean; totals: boolean; notes: boolean; packaging: boolean; sticker: boolean };
     showField: Record<string, boolean>;
   }
   export const DEFAULT_PDF_DESIGN: PdfDesignSettings;
   export function normalizeHexColor(value: string): string | null; // '#rgb' | '#rrggbb' | '#rrggbbaa' → '#rrggbb'
   export function resolvePdfDesign(config: OrderPrintConfig | undefined): PdfDesignSettings;
   ```
4. **`PrintSnapshotRecord` (extend)** — add `auditLogId?: string` and `copyType: 'full' | 'customer' | 'reprint'` stays. `snapshotJson` holds `{ page1, page2Hash?, totals, courier, designVersion }` (page 2 body is **not** stored verbatim for customer copies; it is `null`).
5. **`CourierConfigRecord` (tighten)** — `logoPng` is `Uint8Array` today, which JSON cannot round-trip. Change to `logoDataUrl?: string` (`data:image/png;base64,...`, ≤ 64 KB decoded) and keep `credentialKeyNames: string[]` (names only — never secret values).
6. **`PrintDocumentCopy = 'full' | 'customer'`** (new, `src/lib/pdf/naming.ts`) — `full` = Page 1 + Page 2; `customer` = Page 1 only.
7. **`BulkPrintInput`** (`src/lib/admin/print-v2-service.ts`):
   ```ts
   { orderNos: string[]; copy: PrintDocumentCopy; reprintReason?: string; batchDate: string; batchNumber?: number }
   ```
8. **`BulkPrintResult`**: `{ fileName: string; bytes: Uint8Array; includedOrderNos: string[]; failures: Array<{ orderNo: string; error: string }>; page2Included: boolean }`.
9. **`PdfPalette`** (`layout.ts`): `{ ink; muted; rule; white; brand; brandDark; brandWash }` — passed into `PageWriter` so both renderers read one palette.

## [Files]

### New files

1. `artifacts/api-server/imported/src/lib/pdf/design.ts` — `PdfDesignSettings`, defaults, hex validation, `resolvePdfDesign(config)`, palette derivation (`hexToRgb`).
2. `artifacts/api-server/imported/src/lib/pdf/order-document-mapper.ts` — `mapSlipToPage1Input()`, `mapSlipToPage2Input()`, `buildOrderDocumentInputs(ctx, orderNo, design, logoBytes?)`. Adapts `CustomerSafeSlipPartDTO` / `InternalSlipPart3DTO` (from `generateOrderPrintSlips`) plus `readOrderPackaging()`, `getCourierConfig()`, order extras (risk score, call status, packaging status). Asserts page-2 output is only built for `super_admin`.
3. `artifacts/api-server/imported/src/lib/pdf/naming.ts` — `buildPbDocumentName(orderNo, batchDate, copy, reprintSeq?)`, `buildPbZipName(batchDate, batchNumber)`. Single source of names used by the bulk builder, the snapshot writer and the route's `Content-Disposition`.
4. `artifacts/api-server/imported/src/lib/admin/print-v2-service.ts` — orchestration: `buildSingleOrderPdf(ctx, orderNo, copy, reprintSeq?)`, `buildBulkOrderPdfZip(ctx, input)`, `buildPrintSnapshotPayload()`. Loads logo bytes (HTTPS-only, 2 s timeout), calls the mapper and renderers, writes the snapshot + audit link, returns bytes + filename.
5. `artifacts/api-server/imported/app/api/admin/print/bulk/route.ts` — `POST /api/admin/print/bulk`: session → CSRF → zod body → RBAC → per-order build → ZIP → `PRINT_FINANCE`/`PRINT_BULK` audit → snapshots → `application/zip` response.
6. `artifacts/api-server/imported/src/lib/pdf/design.test.ts` — hex parsing, defaults, lock-protected fields, font scale clamp.
7. `artifacts/api-server/imported/src/lib/pdf/naming.test.ts` — exact names for `full`, `customer`, `reprint`, ZIP.
8. `artifacts/api-server/imported/src/lib/pdf/order-document-mapper.test.ts` — customer copy has no cost/vendor keys, address complete, courier label matches provider, page 2 refused for non-super-admin.
9. `artifacts/api-server/imported/src/lib/admin/print-v2-service.test.ts` — snapshot written once per file, version increments, audit id recorded, design applied to output (accent + hidden field).
10. `artifacts/api-server/imported/app/api/admin/print/bulk/route.test.ts` — RBAC (401/403/200), `application/zip` + `Content-Disposition`, `PK` magic bytes, per-order entry names, one bad order does not kill the batch, snapshot rows created.
11. `docs/audit/pages/order-pdf-p5-p6-2026-12-09.md` — implementation record + how to verify.

### Modified files

1. `artifacts/api-server/imported/src/lib/pdf/layout.ts` — add `PdfPalette`, optional `palette` in `PageWriterOptions`, `palette` getter; keep `INK/MUTED/RULE/WHITE` exports for compatibility.
2. `artifacts/api-server/imported/src/lib/pdf/invoice-page1.ts` — `buildInvoicePage1Pdf(input, options?: { design?: PdfDesignSettings; logoPng?: Uint8Array })`; replace module colour constants with the palette; honour `showSection`/`showField`; draw logo (or initial mark) at `logoPosition`; scale fonts by `fontScale`; hide fields without leaving empty gaps (reuse existing layout flow, no truncation).
3. `artifacts/api-server/imported/src/lib/pdf/internal-report-page2.ts` — same options; palette + `fontScale`; no field hiding on Page 2 except `boldHeadings` (internal report keeps every field by design).
4. `artifacts/api-server/imported/src/lib/pdf/order-print-document.ts` — accept `options` and forward; accept `copy` so `customer` skips Page 2 even if `page2` is supplied.
5. `artifacts/api-server/imported/src/lib/pdf/order-print-bulk.ts` — accept `copy` and `reprintSeqByOrderNo`; use `naming.ts`; keep 50-order cap, dedupe and failure isolation.
6. `artifacts/api-server/imported/src/lib/admin/phase4b-service.ts` — export `DEFAULT_ORDER_PRINT_CONFIG`; add `readPrintDesignSettings()`, `updatePrintDesignSettings(ctx, patch)`, `listCourierConfigs()`, `readPrintSnapshot()`; validation in `upsertCourierConfig` (hex/data-URL size, tracking template must be `https://` with `{tracking}` placeholder, credential key names only); `recordPrintSnapshot()` accepts `auditLogId`; `updateOrderPackaging` validates status enum + booleans.
7. `artifacts/api-server/imported/app/api/admin/workspace/route.ts` — GET: `printConfigV2` and `courierConfigs` only for `super_admin`; POST: `update_print_design` → `updatePrintDesignSettings`, `upsert_courier_config` → `upsertCourierConfig`.
8. `artifacts/api-server/imported/src/lib/security/workspace-policy.ts` — add `update_print_design: ['settings_control_center','update']`, `upsert_courier_config: ['settings_control_center','update']`.
9. `artifacts/api-server/imported/app/api/print/[orderNo]/route.ts` — accept `copy: 'customer' | 'full'` and return binary PDF (`application/pdf`, `Content-Disposition: attachment; filename="PB_..."`) after snapshot; keep `finance`/`packaging` JSON branches untouched for backward compatibility.
10. `artifacts/api-server/src/routes/imported.ts` — import the new route and register `['/api/admin/print/bulk', bulkPrint]` beside `/api/print/:orderNo`.
11. `artifacts/panchabindu/src/lib/admin/phase4b-service.ts` — mirror the new types/fields (shared-parity file).
12. `artifacts/panchabindu/src/components/admin/print-engine-panel.tsx` — Template Settings tab gains two sections: **PDF Design** (accent colour, logo position, font scale, bold headings, section and field toggles with locked fields disabled) and **Courier Config** (per-provider label, tracking URL template, API mode, credential key names, active). Plus a **Download PDF (ZIP)** button in the queue toolbar that calls the new bulk endpoint with a progress state and an error list.
13. `package.json` — `test:print:p5p6` (unit tests), extend `test:print:v2`.
14. `docs/audit/LEDGER.md` — P5/P6 evidence.

## [Functions]

### New

1. `resolvePdfDesign(config?: OrderPrintConfig): PdfDesignSettings` — `design.ts`.
2. `hexToRgb(hex: string): { r: number; g: number; b: number } | null` — `design.ts`.
3. `buildPbDocumentName(orderNo: string, batchDate: string, copy: PrintDocumentCopy, reprintSeq?: number): string` — `naming.ts`.
4. `buildPbZipName(batchDate: string, batchNumber?: number): string` — `naming.ts`.
5. `mapSlipToPage1Input(slip, options): InvoicePage1Input` — `order-document-mapper.ts`.
6. `mapSlipToPage2Input(slip, options): InternalReportPage2Input` — `order-document-mapper.ts`; throws `Page2RequiresSuperAdmin` for other roles.
7. `buildSingleOrderPdf(ctx, orderNo, copy, reprintSeq?): Promise<{ fileName; bytes; warnings }>` — `print-v2-service.ts`.
8. `buildBulkOrderPdfZip(ctx, input): Promise<BulkPrintResult>` — `print-v2-service.ts`.
9. `loadLogoPng(url: string | undefined): Promise<Uint8Array | null>` — HTTPS-only, 2 s timeout, ≤ 512 KB (in `print-v2-service.ts`).
10. `readPrintDesignSettings(): OrderPrintConfig` — `phase4b-service.ts`.
11. `updatePrintDesignSettings(ctx, patch): { success; errorBn?; config? }` — validates hex, enums, 0.85–1.15 scale, locked fields, audit `PRINT_DESIGN_UPDATED`.
12. `listCourierConfigs(): CourierConfigRecord[]` — `phase4b-service.ts`.
13. `POST /api/admin/print/bulk` — body `{ orderNos: string[], copy: 'full'|'customer', reprintReason?: string }`, size-capped at 8 KB.

### Modified

1. `buildInvoicePage1Pdf(input, options?)` — design + logo.
2. `buildInternalReportPage2Pdf(input, options?)` — design.
3. `buildOrderPrintDocumentPdf(input, options?)` — `copy` + design pass-through.
4. `buildOrderPrintBulkZip(input)` — `copy`, `reprintSeqByOrderNo`, `naming.ts`.
5. `PageWriter` constructor — optional `palette`.
6. `recordPrintSnapshot(ctx, orderNo, copy, fileName, sha256, snapshot, auditLogId?)`.
7. `upsertCourierConfig` — full validation.
8. `updateOrderPackaging` — enum/boolean validation.

## [Classes]

- **`PageWriter`** (existing): add an optional palette option and a `palette` getter. No new class.
- No new classes. Renderers stay function-based; the service stays a module of functions. This matches the current style and keeps the diff small.

## [Dependencies]

**No new packages.** `pdf-lib`, `harfbuzzjs`, `bwip-js`, `jszip`, `zod` and `node:crypto` already cover everything. The logo fetch uses built-in `fetch` with `AbortSignal.timeout`.

## [Testing]

Unit (node:test via tsx, existing convention):

1. `design.test.ts` — `#0f6bff` accepted, `0f6bff`/`red`/`#zzz` rejected; `fontScale` clamped; locked fields cannot be hidden by `resolvePdfDesign`.
2. `naming.test.ts` — `PB_20261208_ORDER-261106-0014_FULL.pdf`, `..._CUSTOMER.pdf`, `..._REPRINT-02.pdf`, `PB_ORDERS_20261208_BATCH-001.zip`; invalid order numbers rejected.
3. `order-document-mapper.test.ts` — customer page 1 has no `vendorCode`, `snapSupplierCostPoisha`, `internalVendorSku`; full address parts all present; `steadfast` order never prints "Pathao"; page 2 build for `vendor` / `marketing_manager` throws.
4. `print-v2-service.test.ts` — one snapshot per generated file, `version` increments, `auditLogId` set, snapshot JSON contains no page-2 body for `customer` copies.
5. `invoice-page1.test.ts` (extend) — accent colour changes the header fill; hiding `customerNote` removes the note text and does not leave a blank block; QR decode still matches the trusted tracking URL.
6. `order-print-bulk.test.ts` (extend) — `copy: 'customer'` entries end `_CUSTOMER.pdf`; a `reprintSeqByOrderNo` entry ends `_REPRINT-02.pdf`; 50-order cap and duplicate rejection still hold.
7. `app/api/admin/print/bulk/route.test.ts` — unauthenticated → 401; packaging_manager → 403; super_admin → 200 `application/zip` with `PK\x03\x04` and `Content-Disposition: attachment; filename="PB_ORDERS_..."`; archive entries match order numbers; one failing order appears in `X-PB-Failures` count/log but the archive still contains the others; snapshot rows written. Uses the existing disposable server pattern (`scripts/src/sandbox-fixture-app.mjs`).
8. `print-engine-panel` behaviour is covered by the existing browser audit script, not a new unit test.

Commands (run at the end):

```
npm run typecheck
npx eslint <every touched file> --max-warnings=0
npm run test:print:v2
npm run test:print:p5p6
npm run test:parity
npm run test:print:api
```

Known blockers, stated in advance:

- `harfbuzz.wasm` Vercel tracing is still unverified; `test:print:assets` covers the bundle layout, but no deploy is run in this turn.
- No rasteriser is installed, so "does it look right" is verified by unit assertions on the PDF content stream and by opening the file, not by pixel comparison.
- The reference PDF is still absent, so parity is checked against the current three-part DTOs, field by field, via the matrix document.

## [Implementation Order]

1. **Design kernel** — `design.ts` + `layout.ts` palette + `design.test.ts`; keep both renderers working with defaults.
2. **Renderer wiring** — `invoice-page1.ts`, `internal-report-page2.ts`, `order-print-document.ts` accept design/logo; extend page-1 and page-2 tests. Run `test:print:v2`.
3. **Naming** — `naming.ts` + test; refactor `order-print-bulk.ts` to use it with `copy`/`reprintSeq`; run `test:print:bulk`.
4. **Config layer** — `DEFAULT_ORDER_PRINT_CONFIG`, `readPrintDesignSettings`, `updatePrintDesignSettings`, hardened `upsertCourierConfig` / `updateOrderPackaging`, `recordPrintSnapshot(auditLogId)`; types mirrored to `artifacts/panchabindu/src/lib/admin/phase4b-service.ts`; run `test:parity`.
5. **Workspace API** — GET exposes `printConfigV2` + `courierConfigs` (super_admin only); POST ops `update_print_design`, `upsert_courier_config`; update `workspace-policy.ts`.
6. **Mapper** — `order-document-mapper.ts` reusing `generateOrderPrintSlips`; page-2 gate; mapper test.
7. **Service** — `print-v2-service.ts` (single + bulk + logo loader + snapshot writer); service test.
8. **Routes** — new `/api/admin/print/bulk`; extend `/api/print/[orderNo]` with binary `full`/`customer`; register in `src/routes/imported.ts`; route tests.
9. **Admin UI** — Template Settings: PDF Design + Courier Config sections; queue toolbar: ZIP download with progress and error list; keep legacy 3-part path untouched.
10. **Full verification** — typecheck, lint on touched files, every print/parity test, `test:print:api`, then update `docs/audit/LEDGER.md` and the P5/P6 implementation doc; report each result with an `[EXECUTED]` / `[TRACED]` / `[ASSUMED]` tag.

## Risks / open items

- **Page 2 mapper breadth.** `InternalSlipPart3DTO` does not carry every field the Page 2 input accepts (risk score, call attempts, transaction id, activity timeline). The mapper fills what exists and leaves the rest `undefined`; the renderer already prints "—" for missing values. Extending the Part 3 DTO is out of scope unless a field is required by the spec.
- **Logo fetching on serverless.** Remote fetch may fail or be slow; the 2 s timeout and initial-mark fallback keep the PDF generation deterministic.
- **Snapshot growth.** `printSnapshots` is an unbounded array in one JSON document. The plan caps stored snapshots at the newest 500 per order set and records the trim in the audit metadata; a hard cap needs a decision on retention, so it is flagged, not silently added.
- **Bulk audit volume.** One audit entry per order plus one batch entry; the batch entry carries the same `reprintReason`.
