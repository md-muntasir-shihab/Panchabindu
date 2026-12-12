# Print Engine — audit report (2026-12-09)

## Scope and outcome

Current branch `arena/8df9a2f8-panchabindu`, base `5cfd9be1495560dc6c996683923bf171d73bf027`. See `print-engine-inventory.md` for component/API/storage map and `print-engine-threats.md` for risks. Status: **FAIL / not release-ready** pending browser, physical and live staging checks and previously documented feature gaps; no defensible completion percentage exists.

## Fixes

1. **P0 customer invoice BOLA**: unverified phone matching no longer grants an invoice. Exact customer ID ownership is required, consistent with account order listings; unrelated or guest orders return 404. This is an intentional compatibility restriction for guest orders; safe ownership-linking is not implemented.
2. **P1 production invoice availability**: the customer GET handler now enters `backendRoute` before session verification and repository reads. Previously `verifyCustomerSessionToken` rejected production requests without a durable runtime context.

No shared persistence or role policy code changed. The shared CI workflow adds just the new invoice-access regression to the existing print test step. Its consumers are CI runs; full typecheck/build, print API, render, security and mocked runtime tests were run.

## Evidence

- `customer-invoice-access.test.ts`: 2 passed, local account-ID owner PDF, anonymous/other account/guest rejection, and production-mode mock Supabase RPC owner download. Mock is not a real Postgres or hosted Supabase test.
- `test:print:api` 15, `test:print:v2` 23, `test:print:bulk` 8, `test:print:p5p6` 30, `test:print:export` 5, `test:print:ui` 6, `test:print:media` 6, and `test:print:archive` 1 passed. `test:security` 17/17 files passed. Full typecheck and `build:vercel` passed.
- Targeted lint: 0 errors, 3 filesystem-path warnings in fixture test files. Build emits large chunk and ineffective dynamic import warnings.
- `test:print:browser` **BLOCKED**: Playwright Chromium executable not present; no viewports, browser console, accessibility, zoom or multiple-download flow verified.
- No production database, real CDN, courier, printer, scanner or customer data tested. Prior isolated PGlite migration test is not deployment validation.

## Remaining work

Durable resumable/idempotent bulk jobs, safe private PDF storage and retention; 8-unique-image limit and unsupported image formats; exceptionally oversized detachable labels; actual printer/scanner and browser tests; live financial reconciliation and production migration 0012 verification. The internal bulk ZIP transport is not a user-facing ZIP. See `docs/audit/order-invoice-requirements-2026-12-09.md` for details.

## Next steps

Exercise test suite with approved browser tooling on isolated data; verify migration/rollback and role tests on an authorized staging project; resolve bulk jobs and image limits with bounded resource and retention designs. Do not deploy before resolving release blockers and reviewing customer access impact.

## 2026-12-09: three-part identity and layout refresh

- Customer invoice, detachable courier label, restricted internal copy and thermal label now identify the order with its actual creation date in Asia/Dhaka. PDF continuation pages carry the same identity; the first page no longer draws a redundant running header beneath the branded header. Missing dates show an unknown marker rather than the PDF generation time. The separate label intentionally repeats the identity because it can be detached.
- Internal PDF removes the repeated order number/date and the second status field that used the same order-status value; escrow and reprint facts remain. HTML corrects the address-quality label and does not invent a storefront source when absent. Financial calculations, permissions, snapshot persistence and separate-download flow are unchanged.
- Changed: `layout.ts` (shared customer/internal PDF page writer and date formatter), `invoice-page1.ts` (branded/plain invoice and measured detachable label), `internal-report-page2.ts` (restricted header), `order-document-mapper.ts` and `print-v2-service.ts` (order timestamp fallback), `print-engine-panel.tsx` (A4/thermal markup); corresponding PDF, mapping and UI tests cover synthetic identifiers, timezone rollover, continuations, geometry and role-dependent markup. Running-header diagnostic events can contain private data and must not be logged.
- Regression results: PDF rendering 25/25, bulk/geometry 8/8, mapping/design/archive unit suite 31/31, separate-export 5/5, HTML markup 7/7; full typecheck and `build:vercel` passed. Browser visual, accessibility, real printer/scanner and production data/services were not tested. Build still reports chunk-size and ineffective dynamic-import warnings. No production migration or deployment was performed.
- ব্যবহার নির্দেশনা: Print Engine-এ প্রয়োজনীয় অর্ডার ও অংশ নির্বাচন করুন; অর্ডারের তারিখ বাংলাদেশ সময় অনুযায়ী দেখাবে। একাধিক অর্ডার নির্বাচন করলে প্রতিটির PDF আলাদা ডাউনলোড হবে। অভ্যন্তরীণ পূর্ণ কপি কেবল সুপার অ্যাডমিনের জন্য; প্রিন্টের আগে প্রিভিউ এবং কুরিয়ার স্টিকার কেটে ব্যবহারযোগ্যতা নিজের প্রিন্টারে যাচাই করুন।

## 2026-12-09: two-page A4 correction and thermal removal

- The native A4 document now creates two separate sheets per super-admin order: customer invoice and detachable courier sticker on the first, internal summary on the second. Customer-only access receives the first sheet; internal data is never rendered for other roles. Each order remains separate, including in bulk selection. The PDF renderer already places the customer document before the full internal report; ordinary synthetic test orders produce two pages. For unusually long content the PDF may use continuation pages rather than lose data. Native printing checks both sheets independently and refuses an unreadable fit, directing the operator to the PDF.
- Removed thermal rendering, selectors, template option, print-specific styles and misleading help; the workspace API rejects newly submitted thermal defaults. Old stored default values are ignored by the A4 renderer and rewritten to A4 on a template save, without a production migration. Internal type unions still accept the legacy stored value to read existing records safely.
- Simplified both Print Engine and order preview by removing paper-mode and individual-section choices. Date sorting, order selection, separate PDFs and reprint protections are retained. The native internal page is a **summary**, not the complete PDF: the PDF includes additional transaction, settlement, refund and activity details. The UI points super admins to the full PDF. This difference is a remaining limitation; native printing is not a substitute for the full financial report.
- Shared changes: A4 print styles (`index.css`, `tokens.css`), template validation (`phase4b-service.ts`, workspace route), shared A4 document and order preview; print-related help/status text updated. Tests: synthetic native markup 8/8 including per-order sheet order and customer/internal separation, isolated API 15/15 including rejection of thermal mode, PDF 25/25, geometry/bulk 8/8, mapping/design 31/31, separate exports 5/5, full typecheck and Vercel build passed. Browser test attempted but Chromium executable is absent; no physical printer/scanner or production deployment was tested. Existing build warnings persist.
- ব্যবহার: অর্ডার বেছে A4 প্রিন্ট করুন। পূর্ণ অ্যাডমিন তথ্যসহ রিপোর্টের জন্য সুপার অ্যাডমিন আলাদা PDF ডাউনলোড করে প্রিন্ট করুন; প্রয়োজনের তুলনায় তথ্য বেশি হলে PDF-এ ধারাবাহিক পৃষ্ঠা আসতে পারে। একাধিক অর্ডারে ZIP বা সম্মিলিত PDF নয়—প্রতিটি PDF আলাদা।

### 2026-12-09 Orders Grid পুনঃপরীক্ষা
Available orders পরিবর্তনে পূর্বনির্বাচিত ID আর না থাকলে queue এখন ফাঁকা থাকে; সব অর্ডার নীরবে নির্বাচন হয় না। Shared print panel-এর UI suite 9/9, root typecheck ও build সফল। বাস্তব browser pagination এবং printer যাচাই হয়নি।

### 2026-12-09 Customer invoice/payment follow-up
Customer copy now shows the stored payment reference; only the super-admin internal page includes payment submissions and staff review notes. Submitted amounts are not substituted for verified totals. See `customer-invoice-reviews-payment-2026-12-09.md` for ownership, disclosure, archived snapshot and testing limitations.
