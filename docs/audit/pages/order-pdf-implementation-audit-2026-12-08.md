# Order PDF implementation audit — 2026-12-08

## Status: work in progress, not production-ready

No reference PDF was included in this checkout or the current request's attachments. The
existing `PrintableSlipsDocument` and `generateOrderPrintSlips` are the available baseline;
`order-pdf-v2-field-matrix.md` is an initial field inventory, not a comparison against the
missing reference. The user confirmed that the existing implementation is the baseline; no external PDF comparison is required.

The deployed application uses runtime state through `readErpState`, with persistence configured
by the repository. The separate SQL schema is not by itself evidence that an application write
uses those tables. The current `POST /api/print/:orderNo` returns JSON, not a PDF; the new
`lib/pdf/*` renderers are not connected to a production endpoint or UI. The user no longer requires bulk ZIP: individual order downloads are sufficient.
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
  to an HTTPS URL with an opaque existing tracking token and no query or fragment. The renderer
  now requires the URL origin to match a trusted HTTPS origin supplied from server configuration;
  it omits the QR if that setting is absent or mismatched. The future caller must never source
  this setting from request headers or order data. Relative URLs are omitted.
- `artifacts/api-server/imported/src/lib/pdf/order-print-bulk.ts`: bound batches to 50,
  validate date/batch and safe filenames, reject duplicates, mismatched order IDs and incomplete
  FULL copies, while reporting individual failures and retaining valid entries.
- Tests in `phase4b.test.ts`, `invoice-page1.test.ts` and `order-print-bulk.test.ts` cover
  these changes, including checking the content streams of continuation pages.

### Blocking gaps and risks

1. A normal test invoice itself spans multiple pages; internal report also continues. Dynamic
   fitting to two readable A4 pages, complete content and visual QA are not implemented.
   Existing rendering has fixed-size areas, truncation (`clamp`) and potential overlaps.
2. Page 2 can now render supplier lot, contact and additional per-line snapshots when supplied,
   but has no production DTO mapping. Many requested ledger, transaction and activity fields
   remain missing, and some values do not have a verified source.
3. No authorized individual PDF API, ownership-protected customer download, packaging-only copy,
   download UI, print snapshots/reprint history integration or full admin configuration
   exists for the new renderer. Its DTO boundary is not a substitute for server-side RBAC.
4. The existing `0012_print_v2.sql` is not wired to the application's runtime-state persistence.
   It backfills historical total discounts as product discounts without evidence, and its rollback
   script lacks a `COMMIT`. Both scripts are now quarantined in `supabase/drafts/` outside
   the runnable migrations directory. Their role permissions, snapshot
   lifecycle, historical data and migration ordering must be reviewed and tested in an isolated
   database before any deployment. **Do not apply it as a production migration.**
5. The existing financial mapping supplies a hardcoded tax basis; it sums expected COD as
   received and can treat delivered manual parcel fees as actual. Supplier payout/settlement,
   refunds, and other expenses are not fully integrated. Do not rely on the output as an actual
   financial ledger without reconciling authoritative transactions and formula versions.
6. The QR image embedded in a generated PDF was decoded by a test; physical print/scan and
   barcode decoding have not been tested. The hardcoded fonts/colors,
   missing logo/thumbnails integration, URL origin selection, metadata, and serverless asset
   tracing remain to be addressed. Existing tracking tokens expire, so label lifetimes require
   policy review.
7. Checkout idempotency hashes do not currently include the note, post office or several other address fields; changing those on an idempotent replay is not detected. Historical records may already be missing submitted fields.
8. No end-to-end role isolation, DB migration test, real
   courier integration/settlement test, deployed build or print/scan visual test was performed.

### Checks run

- `corepack pnpm run test:print:page1`, `test:print:page2`, `test:print:bulk`,
  `test:order:financials`: pass. These exercise existing renderer/helper behavior; they do not
  certify the production workflows above.
- `corepack pnpm run typecheck:libs`, API-server and frontend `typecheck`: pass. `PORT=3000 BASE_PATH=/ corepack pnpm run build:vercel`: pass (local build, not a deployment).
- On the follow-up branch, `test:audit`: 23/23 files passed after quarantining the unreviewed SQL. `test:security`: 17/17 files passed after returning explicitly non-secret security state from the reset action and fixing the test clock so TOTP replay/window checks remain enforced. Full workspace typecheck and lint passed (lint reports 166 warnings). Page 1 and bulk helper tests passed with the trusted-origin QR guard. These checks do not certify the PDF workflow.
- `test:print:api` and `print-address.test.ts` passed in the earlier audit.

### Deployment

The existing Vercel project is linked to the GitHub repository, and its production Supabase URL points to the Panchabindu Supabase project. Database and REST health checks passed. A metadata-only inspection found the existing runtime-state, order and customer tables, but not the new print tables. No database, live Supabase, or Vercel changes were made. PR #97 was merged at user request and its Vercel production deployment was reported READY and promoted; that does not demonstrate a working PDF system. No database migrations were applied. No deployment is recommended for the
new PDF system. After completing the gaps above, review the migration against the actual runtime
architecture, run it with rollback on a disposable production-like database, verify real role
boundaries and print scans, and follow `docs/runbooks/deployment.md` for the normal release.

### Follow-up CI and migration safety changes

The two password-policy copies no longer trigger `no-useless-assignment` during ESLint.
The vendor security reset returns only user ID and three non-secret security flags, matching
the existing route contract test; no credential hashes or TOTP secrets are returned. The
vendor test now advances the verifier clock to the next TOTP period rather than using a code
outside the allowed window. The draft SQL was moved out of automatic migration discovery,
not fixed or applied. The previous ledger entry describing it under `migrations/` is historical;
its current location is `artifacts/api-server/supabase/drafts/`.

- Subsequent local CI checks passed: serverless routes/bundle/uptime, contracts/shared parity,
  auth (twice with an isolated fixture), domain logic, analytics, payment, dashboard, vendor,
  intake, order management, payments-domain, quarantine, login, contacts and checkout suites.
  Shared `types/domain.ts` was synchronized to restore the existing parity contract. The
  password recovery test now expects the existing self-service policy (the account owner chose
  the new password, so no second forced change) and uses a fresh temporary data directory.
  The first pre-fix local auth run used the ignored workspace `.data` fixture and changed
  seeded vendor credential/session/audit state; it did not use production data. A remote CI
  run and Cloudflare diagnosis remain outstanding.

### Follow-up: renderer layout and individual-document safeguards

- Long unbroken strings now wrap at Unicode grapheme boundaries using measured widths. In the
  internal renderer, key/value rows, product/supplier details, staff notes, vendor split and QC
  text paginate line-by-line rather than being drawn into fixed-height boxes or truncated. The
  renderer accepts more existing internal DTO fields when supplied; missing monetary fields are
  omitted instead of invented as zero. Mapping those fields from live data is still required.
- The invoice packaging checklist and footer now wrap and paginate instead of being cut to
  fixed character limits or drawn off-page. Other invoice blocks remain uncorrected.
- The internal report is now deliberately more verbose to preserve the supplied details. It is
  not yet optimized to fit normal orders on one internal A4 page. Page 1 still has fixed blocks,
  truncation and overlap risks; these changes do not satisfy the two-page layout requirement.
- A single-document builder rejects empty or mismatched order numbers across customer and
  internal inputs. This is a data-integrity check, **not authorization**. A test checks the
  customer renderer does not read extra internal properties; it does not prove endpoint RBAC.
- `test:print:v2` exercises wrapping and continuation-page baselines, customer-only renderer
  boundaries, mismatched orders and decoding the PDF's embedded QR image to its trusted URL.
  It is now included in CI alongside financial helper tests. No PDF rasterization, physical QR
  or barcode scan, deployed render, or complete visual overlap test was performed. Full local
  workspace typecheck, focused ESLint, `test:print:v2` (14 tests), financial helper tests (8),
  and legacy bulk regression tests passed. Do not enable the renderer until the blockers above
  are resolved.
