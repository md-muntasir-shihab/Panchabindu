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
