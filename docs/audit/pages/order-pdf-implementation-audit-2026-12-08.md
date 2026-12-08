# Order PDF implementation audit — 2026-12-08

## Status: work in progress, not production-ready

No reference PDF was included in this checkout or the current request's attachments. The
existing `PrintableSlipsDocument` and `generateOrderPrintSlips` are the available baseline;
`order-pdf-v2-field-matrix.md` is an initial field inventory, not a comparison against the
missing reference. The user confirmed that the existing implementation is the baseline; no external PDF comparison is required.

The deployed application uses runtime state through `readErpState`, with persistence configured
by the repository. The separate SQL schema is not by itself evidence that an application write
uses those tables. The current `POST /api/print/:orderNo` returns JSON, not a PDF; the new
`lib/pdf/*` renderers and bulk ZIP function are not connected to a production endpoint or UI.
The existing print UI remains the three-part browser print layout. Do not market, enable, or
release the new renderer as the requested finished feature.

### Work in this change

- `artifacts/api-server/imported/src/lib/db/repository.ts`: retain customer note and submitted post office, and snapshot division/district/upazila names from the existing address directory on new orders. Historical missing notes or post offices cannot be reconstructed.
- `artifacts/panchabindu/src/lib/admin/print-address.ts`: format available address components without inventing missing values; the existing browser print shows the address and customer instructions.
- `artifacts/api-server/imported/src/lib/admin/phase4b-service.ts`: do not invent a sender
  address/postcode; supply BD Post-only fields only for a BD Post order.
- `artifacts/panchabindu/src/components/admin/print-engine-panel.tsx`: do not label another
  courier's route as Pathao; retain the weight display.
- `artifacts/api-server/imported/src/lib/pdf/invoice-page1.ts`: draw product rows, totals,
  sticker, and checklist on the active continuation page after pagination; restrict QR input
  to an HTTPS URL with an opaque existing tracking token and no query or fragment. A caller
  must use its own trusted configured origin; this helper does not verify the URL host. Relative
  URLs are deliberately omitted because they are not standalone scannable links.
- `artifacts/api-server/imported/src/lib/pdf/order-print-bulk.ts`: bound batches to 50,
  validate date/batch and safe filenames, reject duplicates, mismatched order IDs and incomplete
  FULL copies, while reporting individual failures and retaining valid entries.
- Tests in `phase4b.test.ts`, `invoice-page1.test.ts` and `order-print-bulk.test.ts` cover
  these changes, including checking the content streams of continuation pages.

### Blocking gaps and risks

1. A normal test invoice itself spans multiple pages; internal report also continues. Dynamic
   fitting to two readable A4 pages, complete content and visual QA are not implemented.
   Existing rendering has fixed-size areas, truncation (`clamp`) and potential overlaps.
2. Page 2 lacks fields present in the old internal DTO (including supplier lot, contact and
   several per-line snapshots) and many requested ledger, transaction and activity fields.
   Some requested values do not have a verified source. No reference-PDF comparison exists.
3. No authorized PDF or ZIP API, ownership-protected customer download, packaging-only copy,
   progress/error UI, print snapshots/reprint history integration or full admin configuration
   exists for the new renderer. Its DTO boundary is not a substitute for server-side RBAC.
4. The existing `0012_print_v2.sql` is not wired to the application's runtime-state persistence.
   It backfills historical total discounts as product discounts without evidence, and its rollback
   script is in the migrations directory and lacks a `COMMIT`. Its role permissions, snapshot
   lifecycle, historical data and migration ordering must be reviewed and tested in an isolated
   database before any deployment. **Do not apply it as a production migration.**
5. The existing financial mapping supplies a hardcoded tax basis; it sums expected COD as
   received and can treat delivered manual parcel fees as actual. Supplier payout/settlement,
   refunds, and other expenses are not fully integrated. Do not rely on the output as an actual
   financial ledger without reconciling authoritative transactions and formula versions.
6. QR/barcode were not decoded from printed PDFs in this change. The hardcoded fonts/colors,
   missing logo/thumbnails integration, URL origin selection, metadata, and serverless asset
   tracing remain to be addressed. Existing tracking tokens expire, so label lifetimes require
   policy review.
7. Checkout idempotency hashes do not currently include the note, post office or several other address fields; changing those on an idempotent replay is not detected. Historical records may already be missing submitted fields.
8. No end-to-end role isolation, 50-order production stress test, DB migration test, real
   courier integration/settlement test, deployed build or print/scan visual test was performed.

### Checks run

- `corepack pnpm run test:print:page1`, `test:print:page2`, `test:print:bulk`,
  `test:order:financials`: pass. These exercise existing renderer/helper behavior; they do not
  certify the production workflows above.
- `corepack pnpm run typecheck:libs`, API-server and frontend `typecheck`: pass. `PORT=3000 BASE_PATH=/ corepack pnpm run build:vercel`: pass (local build, not a deployment).
- `test:print:api` and `print-address.test.ts`: pass. `test:audit`: 22/23 files passed; the migration manifest test expects 11 SQL files but finds 13, including the unreviewed 0012 migration and rollback.
- `corepack pnpm run test:security`: 16/17 isolated files passed; the existing vendor-routes
  suite failed in `vendor credentials are isolated from /api/admin/workspace and enforced
  exclusively via /api/admin/vendors` (expected `true`, got `undefined`). The print-slip tests,
  including the new sender/courier test, passed. Its cause has not yet been established and needs investigation.

### Deployment

The existing Vercel project is linked to the GitHub repository, and its production Supabase URL points to the Panchabindu Supabase project. Database and REST health checks passed. A metadata-only inspection found the existing runtime-state, order and customer tables, but not the new print tables. No database, live Supabase, or Vercel changes were made. No deployment is recommended for the
new PDF system. After completing the gaps above, review the migration against the actual runtime
architecture, run it with rollback on a disposable production-like database, verify real role
boundaries and print scans, and follow `docs/runbooks/deployment.md` for the normal release.
