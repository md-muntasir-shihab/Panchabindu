# Order invoice requirements audit — 2026-12-09

## Scope and limitations

This is a source-code and automated-test audit, not production certification. The supplied one-page three-part reference was inspected in the subsequent turn; the comparison below is based on its visible content, not a live copy of the underlying order or ledger. No live production database, payment gateway, courier account, physical printer or barcode scanner was accessed. Do not interpret passing tests as confirmation of all requested fields or financial transactions.

## Implemented or existing

- The PDF renderer produces customer invoice/sticker and, for super admin only, internal report pages; continuation pages preserve long content. Existing automated tests exercise A4 geometry, long content and customer/internal separation.
- Order slips and the PDF mapper use existing order, customer, item, packaging and accounting data. The customer DTO excludes internal cost/vendor fields. The owner-only customer invoice endpoint and server-side copy permission checks already exist.
- Order date filtering uses Asia/Dhaka. The queue loads batches of 100 instead of silently dropping later orders. Selected visible orders are exported in groups of 50 and presented as separate PDF downloads, not a ZIP download or combined PDF. Server progress and per-order failures are exposed. Bulk export is super-admin-only; the repository currently has no separate general admin role.
- ZIP names and per-order names use the existing safe naming functions. ZIP bytes are generated before audit entries and existing snapshot writes; generated documents are individually recorded. Subsequent PDF reprint numbering considers prior PDF audit entries as well as native print counts.
- The printed QR is limited to the opaque tracking URL at the trusted configured HTTPS origin; when unavailable, no QR is printed. The internal report branding now comes from the order slip's business settings, not a fixed brand literal.
- Existing configuration, courier provider mapping, packaging status/checklist, audit records and financial logic remain in use. A print snapshot archive migration is included but has not been deployed.

## Material gaps and release blockers

1. The reference was reviewed, but an end-to-end field-by-field comparison using the same underlying order and production data is still needed. Multi-vendor, address and historical financial parity are not signed off.
2. The mapper and report do not currently expose every field requested in the specification: for example, there is no complete transaction and courier settlement breakdown, no full per-supplier settlement and payout-date detail, and no per-activity staff/time evidence for every requested event. Missing actual values must not be invented or substituted with estimates.
3. Some requested business profile, product, delivery and staff-assignment fields and design controls are not mapped or do not have a verified existing data source. Product thumbnails support bounded PNG and JPEG, with at most eight distinct URLs fetched per order; some branding is optional. Customer instructions are now mandatory in the PDF when supplied. Mandatory field behavior, full address parity and all settings need a detailed follow-up.
4. Page 2 remains restricted to `super_admin` by user decision; the repository has no separate general admin role. Marketing and packaging staff are not granted internal profit. A separate general admin role may be designed later if requested.
5. Migration `0012_print_snapshot_archive.sql` introduces a service-only append-only archive, backfills still-retained snapshots and commits snapshot/audit records together with the runtime revision. It has been tested in an isolated Postgres-compatible database, but must be applied and verified on the target Supabase project before deployment. Historical snapshots discarded before migration cannot be recovered. Original PDF bytes are not stored.
6. The historical bulk PDF and default stream endpoints reject multi-order combined PDF requests. This is a breaking change for legacy callers; single-order requests remain supported. The stream ZIP format is retained only as the internal batch transport for the separate-download UI.
7. For a ZIP request, a server batch is limited to 50 orders; the UI sends multiple batches. The existing rate limit is 10 batch requests per five minutes. Large requests can therefore produce a clearly reported partial set of PDFs. Network interruptions are reported as uncertain and require a manual retry with a reason; client-side PDF memory use, concurrent exports, and durable idempotent retry/resumption require further work. Browser end-to-end multiple-download and production-scale testing remain outstanding.
8. Remote PDF images now require an explicitly configured exact HTTPS origin, public-only DNS answers, a pinned TLS connection, no redirects, streaming byte/time limits and bounded PNG dimensions. Configure and verify approved origins on staging; no live production CDN was tested.
9. A digital QR decode test exists for the trusted tracking payload; a physical barcode/QR scan, printer test, comprehensive per-field accounting reconciliation, actual courier integration, migration and live settlement test have not been performed. Deployment is not recommended until these checks and production-data reconciliation are complete.

## Files changed

- `artifacts/panchabindu/src/components/admin/print-engine-panel.tsx`, `admin-erp-client.tsx`, `print-engine-panel.settings.test.ts`: queue selection, Dhaka date, ZIP UI, role/feedback and UI tests.
- `artifacts/api-server/imported/app/api/admin/print/bulk/stream/route.ts`, `bulk-print-request.ts`, `print-v2-service.ts`, `pdf/order-print-bulk.ts`: individual PDFs in ZIP stream, progress, snapshot inputs and reprint handling.
- `artifacts/api-server/imported/app/api/print/[orderNo]/route.ts`: PDF reprint sequence considers PDF audit events.
- `pdf/order-document-mapper.ts`, `pdf/invoice-page1.ts`: configured internal branding and opaque-only QR payload.
- `scripts/src/admin-print-engine-audit-api.test.mjs`: ZIP integration test.
- `artifacts/panchabindu/package.json`, `pnpm-lock.yaml`: JSZip browser dependency.
- This document and `artifacts/api-server/supabase/migrations/0012_print_snapshot_archive.sql` are new.

## Validation run

`npm run test:print:api`, `test:print:v2`, `test:print:bulk`, `test:print:p5p6`, `test:print:ui`, `test:order:financials`, `audit:eslint:print`, and frontend/backend workspace typechecks passed. These use isolated fixtures and do not validate real production data.

## Deployment preparation (after blockers are resolved)

Use Node 22 and the repository lockfile: `corepack pnpm install --frozen-lockfile`, then `npm run typecheck` and `npm run build` or the repository's existing Vercel build pipeline. Set `PDF_TRUSTED_TRACKING_ORIGIN` to the verified HTTPS storefront origin for opaque tracking QR generation, and review `PDF_PUBLIC_BASE_URL` and asset fetching policy. Preserve existing session/security and persistence environment configuration; never put courier credentials in client settings. Back up the production data before deployment, verify migrations separately if future work adds any, and smoke-test authenticated customer, packaging and super-admin flows on a staging environment using representative orders before release.

## Reference PDF comparison and subsequent fixes

The supplied legacy document has one A4 page divided into a customer invoice, courier sticker and restricted warehouse/supplier copy. The visible reference includes product/variant/SKU, customer and destination, customer/courier charges, COD, holding policy, order/call/risk/print information, supplier line economics and supplier payout split, an estimated profit calculation, QC and three sign-off roles. The new customer and internal renderers map these categories, but this is a source-level comparison only; no live reproduction of the referenced order was performed.

The reference's example arithmetic is covered by a test: product sale 680, supplier cost 450, supplier profit 100, payable 550, delivery charge/cost 130 and packaging/tax 21.50 yield estimated net profit 108.50. These numbers are test inputs, not hardcoded business data.

This turn fixes relative opaque tracking links so they are resolved only against the configured trusted HTTPS origin and decoded in the generated QR test; protects customer instructions from being suppressed by optional display settings; corrects the VAT preview base to post-discount merchandise less supplier payable; distinguishes estimated profit using an actual courier fee from verified actual profit; reports each existing remittance and refund record with its status instead of only the first settlement; and no longer treats expected COD or delivery status as proof of money actually remitted. Customer copies never receive the internal records.

Remaining caveats include unverified exact reference field parity, missing transaction/settlement sources and historical formula snapshots, production application and verification of the snapshot migration, legacy caller compatibility, physical scanning, browser-scale downloads and staging verification of approved image origins. Internal PDF length may grow onto continuation pages when the recorded data cannot fit legibly. No production database or courier service was modified.

## PDF image-fetch hardening

`pdf/safe-media.ts` rejects unapproved origins, IP-literal URLs, private/reserved or mixed DNS answers, redirects and oversized/slow responses. It pins a validated IP while retaining hostname TLS validation and bounds PNG dimensions, including courier data-URL logos. `npm run test:print:media` exercises allowlist bypass attempts, DNS/IP checks, pinning, redirect handling, stream limits and timeout with mocked transport. Configure the exact HTTPS storefront origin in `PDF_PUBLIC_BASE_URL` and other trusted CDN origins in comma-separated `PDF_MEDIA_ALLOWED_ORIGINS`; without appropriate configuration images are deliberately omitted rather than fetched unsafely. Verify configured hosts, DNS and actual PDF appearance in staging before deploying. Product thumbnails now accept validated JPEG as well as PNG; logos remain PNG-only. The budget remains eight distinct image URLs per order.

## Print history archive and rollout

The archive migration creates an append-only, service-only snapshot table and backfills all snapshots still present in the current runtime document. A trigger writes new snapshots atomically with the validated runtime and audit commit; an absent migration fails PDF history commits closed. Snapshot version counters no longer reset when the bounded runtime cache rolls over. Already-discarded legacy snapshots cannot be reconstructed. The archive stores generation inputs/metadata and hashes, not PDF bytes. Super admins can search the paginated history by order number; customers and packaging roles cannot access it.

The NDJSON export now buffers per-order events until rendering and the transaction finish, preventing history from being lost when a response is returned too early. Its per-order progress therefore is not live. Large, long-running exports and serverless timeout limits still need a durable background job design.

Before deploying the code, back up production, apply `artifacts/api-server/supabase/migrations/0012_print_snapshot_archive.sql` using the normal migration process, verify existing retained snapshots have been backfilled and test super-admin ZIP/history and denied roles in staging. The migration was exercised using PGlite (`npm run test:print:archive`), not the live Supabase project. Never reinitialize or overwrite existing runtime state to apply this migration.

## Partial ZIP export and manual retry

`bulk-pdf-export.ts` accounts for each requested order as generated, failed, not attempted, or uncertain. Missing orders no longer block valid orders in a ZIP batch. A lost or invalid response may follow a committed print, so it is never automatically retried: the UI marks it uncertain and requires a reprint reason before retrying only listed orders. The server remains the authority for reprint validation. Rate-limited batches are not submitted again automatically; the response wait time is displayed when provided. Previously successful batches remain available as individual PDF downloads. Archive entry names and per-order accounting are validated before inclusion. The request uses the existing CSRF-aware admin fetch wrapper.

`npm run test:print:export` covers partial failures, lost responses, rate limiting, malformed responses and wrong ZIP entries. This is not an idempotent job system: manual retries of uncertain orders can produce another audited version. The browser retains individual PDFs in memory for fallback download links, so large exports can exhaust memory or encounter serverless limits; no production-scale browser test was performed.

## Separate downloads (supersedes ZIP download requirement)

The user clarified that bulk selection should download each order as a separate PDF, not a ZIP file. The UI now extracts each verified PDF from the existing internal batch transport, initiates separate browser downloads and provides individual fallback links while the page remains open. No combined PDF is produced for multiple orders: legacy PDF-format bulk endpoints reject such requests. Internal ZIP transport remains on the wire to avoid per-order rate-limit exhaustion; it is not offered as a download by this UI. Existing legacy API consumers must be updated for the rejection. Browsers can block automatic multiple downloads, so users may need to grant permission or use the links. Browser end-to-end and production-scale verification remain outstanding.

## Internal order activity continuation

Removed the 40-entry limits from both the admin-store-to-PDF mapping and the page renderer. All matching `targetType = order` audit entries currently retained in the runtime admin store for that order are included, newest-first in store order; customer copies still do not map or render the internal page. Tests build a real full PDF from 55 retained events, check other orders' entries are excluded and customer data remains separate, and observe all 65 sample activity entries across continuation pages within layout margins. The generation's own audit entry is recorded only after rendering and therefore appears on later prints, not on the document it records.

This does not reconstruct events absent from the runtime admin store or import a separate historical source. Very long histories increase PDF rendering time, page count, and snapshot size; no production-scale or deployed-database test has been performed. A durable scalable audit source and asynchronous print jobs may be needed as histories grow.

## Courier reconciliation review

The manual remittance ledger records net cash received, deducted fee, adjustment, expected COD and the shortfall calculated for that individual entry. Net remittance is not proof of the gross COD collected from the customer. The order financial calculation now supports unknown gross collection/outstanding (`null`) instead of treating the net transfer as customer payment; it keeps net remitted cash separately. For the print report only individually order-linked records contribute to recorded fees and settlement detail; standalone/batch remittances cannot safely be apportioned without verified allocation. Uncovered parcel charges are no longer mixed into the recorded fee. The report labels fee-based profit as an estimate, and each historical record's shortfall as that record's shortfall (not a current balance after later payments).

An isolated service-to-PDF test records a short settlement and later payment, checks both individual records and fee aggregation, excludes a batch record and verifies customer-copy separation. Unit tests cover unknown gross COD, estimate/actual fee separation and a fee subtracted once in profit. This does not establish gross customer collection, current courier balance, or complete profit/refund accounting. Existing manual settlement workflow marks order and parcel as settled/remitted even for a short or partial payment, and the aggregate courier accounts may sum per-record shortfalls even after later payments. These existing broader workflow issues require separate design and reconciliation; no production ledger or courier integration was verified or changed.

## Partial courier remittance status safeguards

For newly recorded individually order-linked remittances, the order/parcel is no longer automatically marked fully remitted/settled for a partial or ambiguous record. Automatic completion requires a positive order COD, at least one matching full expected-COD entry, unique references, consistent provider, valid nonnegative amounts and exact coverage by the sum of order-linked net transfers, recorded fees and adjustments. This is reconciliation of manually entered ledger amounts, not independent verification of customer collection or courier proof. Unmatched/overpaid/mixed/standalone batches fail closed and require review. The manual parcel endpoint also rejects newly marking an order-linked parcel settled without that reconciliation. Duplicate references for the same target/provider and inconsistent parcel/order/provider links are rejected. Follow-up entry defaults no longer repeat the original fee or payment, and the UI labels per-entry shortfall without claiming complete settlement.

Existing records/statuses are not rewritten or automatically repaired. Partial remittance still follows the pre-existing delivery/escrow policy: delivery moves vendor escrow to locked independent of full remittance; this change does not alter maturity policy. Existing aggregate shortPaymentTotal fields still sum historical per-entry shortfalls and must not be treated as a current balance; standalone batch allocation, legacy duplicate records, ambiguous COD, partial payments with differing expected values and independent proof need further reconciliation design. The original shortfall fields are retained as immutable historical facts. `npm run test:courier:reconciliation` covers partial then later payment, duplicate refs, mixed/ambiguous entries, status, escrow idempotence, invalid links and returns in an isolated store. No live financial records were modified.

## Customer PDF layout and remaining label limitation

Fixed stale page references after a continuation-page break, item/variant/SKU overlap, item text width when thumbnails are present, and checklist row spacing/pagination. Oversized product descriptions and notes use paginated field/paragraph rendering instead of drawing past the page margin. A normal fixture still generates one customer page and one internal page; dense cases can produce continuation pages. Tests check long item and note content, large checklists, page geometry and QR/barcode collisions.

The detachable courier sticker has finite space. If address, sender or courier information cannot fit without collision, generation now fails that order explicitly instead of silently printing an unreadable label; other bulk orders continue. Supporting every arbitrarily long sticker while retaining a detachable scannable label remains unresolved. Product thumbnails support PNG and JPEG, but only eight distinct URLs are fetched per order.

A Chromium browser audit was attempted using a local npm-provided binary, but could not start because the sandbox lacks `libnspr4.so`, `libnss3.so` and `libnssutil3.so`. Therefore the real browser multiple-download flow was not verified; unit and API tests do not replace that test. No live services were changed.

## Flexible detachable courier label

The sticker now grows vertically within a single A4 page for longer recipient, address, sender and courier details, with multiline courier fields and a separate bottom barcode band. It preserves the standard text sizes rather than shrinking address/name to fit the old fixed-height box. A geometry test checks an expanded label's margins and that text does not enter the barcode or QR image. The prior reject-on-first-overflow restriction is therefore narrowed: exceptionally long content that cannot fit on one detachable A4 label still fails that order explicitly, rather than omitting it or drawing over the code. A real printer and scanner have not been tested.

A newly recorded remittance also leaves a returned order or refunded payment state unchanged and does not create vendor escrow entries for it; manual settled parcel editing is rejected for returned/refunded linked orders. These safeguards do not retroactively correct historical states.

## Bulk-job durability: remaining design and release gate

The user chose to retain super-admin-only full PDF access for now. Single and batch rendering enforce this independently of print or finance permission overrides; a regression test covers marketing, packaging and vendor roles.

Bulk exports are **not durable jobs**: the current request renders and commits a batch before responding, and the client holds the resulting individual PDFs in memory. Closing the browser loses the download links, and an interrupted response may leave the commit outcome unknown. The snapshot archive contains metadata and hashes, not retrievable PDF bytes. Do not present the existing progress events as a durable background queue.

A production implementation requires a durable per-order job/item store with a unique idempotency key, conditional claims with expiring leases and fencing against stale workers, and atomic coordination with each print snapshot and audit event. It also requires private encrypted PDF storage, authenticated downloads with role revalidation, retention and deletion policy, bounded upload/download sizes, recovery of orphaned objects, and a worker or reliable request-driven execution mechanism compatible with serverless timeouts. Downloading or polling an existing committed item must not create another print snapshot; an explicit reprint must remain separately audited. The UI must resume jobs after reload and preserve individual PDF downloads and per-item errors. Concurrent workers, crashes before/after commit, network loss, permission revocation and cleanup must be tested against the real persistence/storage architecture before release. No job table, worker, or production storage change has been deployed as part of this note.

### Product thumbnails update

Product thumbnail fetching accepts bounded baseline, extended sequential and progressive 8-bit JPEGs alongside PNG, with the same approved-origin, public-DNS pinning, body-size and deadline restrictions. JPEG dimensions are checked before embedding. The eight-image cap now applies to distinct nonempty URLs, and repeated images can appear on later rows without another fetch. More than eight distinct URLs, unsupported formats or unavailable/unsafe assets are still omitted; this is not complete all-thumbnail support. Brand/courier logos remain PNG-only. Tests cover JPEG embedding and security limits with mocked transport, not live CDN behavior.

### Regression verification after all changes

The isolated print renderer, bulk/geometry, archive migration, media, print settings/mapping/snapshots, UI/export and print API suites passed. Financial summary, courier reconciliation and fees, contracts, order management, payments-domain, Vercel routes, full TypeScript checks, Vercel build and isolated audit/security suites passed. The legacy orders API suite passed against a disposable sandbox server after its required server was provided (11 tests). Audit exposed a missing 0012 manifest entry and policy coverage; these were corrected and the archive migration was retested in PGlite. The existing RBAC snapshot was stale for three pre-existing workspace operations; it was regenerated after reviewing their existing policy assignments. Lint of changed source files completed with no errors and 34 warnings; Vite reported chunk-size and ineffective dynamic-import warnings.

Browser print testing was attempted again but Chromium could not start because `libnspr4.so` is missing in the environment; no browser or physical printer/scanner result is claimed. No production Supabase migration, real CDN, live financial/courier, or deployment verification was performed. Passing isolated tests does not make the remaining bulk-job and thumbnail limitations complete.

## Isolated print-sync verification (2026-12-14)

Added a service integration test that creates an order, updates its customer/address/instructions, quantity and delivery charge through the order amendment service, and checks the persisted order against a newly generated slip and both customer and internal PDF inputs. It verifies supplier payable and estimated profit match the slip, and that customer PDF inputs omit the internal page. A separate multi-supplier fixture checks the vendor split sum and COD against the stored order lines. A design-settings change is checked against the regenerated PDF design, including that the preview tax rate does not alter recorded profit.

Added an authenticated, disposable-server API test which saves courier address, landmark, postcode, area, weight and instructions through the admin workspace endpoint and confirms a fresh print preview returns them. This mutation test skips when an external `TEST_BASE_URL` is provided; it never modifies an external environment. `npm run test:print:api`, `npm run test:print:p5p6`, `npm run test:order:financials`, `npm run test:print:ui`, and backend typecheck passed locally.

These tests exercise synthetic JSON fixture data, not production Supabase, actual courier bookings, payment gateway settlement, browser-to-printer rendering, every requested field, or all combinations of historical orders and settings. The PDF tests compare actual service-produced document inputs and generate PDF bytes; they do not visually certify a physical print. Native browser print and PDF have distinct renderers and not every PDF design control applies to browser print. The other release blockers above remain relevant; do not infer end-to-end production synchronization from these isolated tests.

## Follow-up: template and courier print consistency

The PDF internal checklist now receives the same admin print-template checklist as the browser copy (in addition to its existing fixed physical checklist). The browser courier label uses the configured courier sender name and phone. The PDF barcode uses a printable courier tracking ID when available and otherwise explicitly labels the fallback as an order barcode; browser print follows the same selection. The internal report address suppresses repeated stored fragments without modifying the order. The PDF-design form now explains that its design controls do not change the separate browser print renderer.

Tests passed: `test:print:page1`, `test:print:p5p6`, `test:print:ui`, `test:print:bulk`, `test:print:api`, plus frontend and backend typechecks. Barcode selection is tested digitally at the value-selection level, not with a physical scanner. Full field-by-field parity, fully unified browser/PDF design controls, missing source records, real integrations, and production/printer validation remain open.
