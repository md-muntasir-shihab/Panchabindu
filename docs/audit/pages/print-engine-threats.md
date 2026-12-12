# Print Engine — threat matrix (2026-12-09)

| Finding | Priority | Evidence / disposition |
| --- | --- | --- |
| Customer invoice object access by unverified phone | P0 | Registration accepts an unverified phone; the invoice route previously accepted a phone match to any order. Fixed to require the authenticated principal's exact order customer ID. Missing and unauthorized orders both return 404. Guest orders cannot be claimed by phone. |
| Customer invoice outside runtime transaction | P1 | Production session verification requires a durable runtime context; direct handler was not wrapped. Fixed with `backendRoute`; mock production RPC test covers owner download. Live Supabase not tested. |
| Loss of downloads or ambiguous outcome after interruption | P1 | Current batch buffers work and audit commit, then returns PDF bytes; no durable job or idempotent resume exists. Uncertain outcomes require explicit reprint reason. Unresolved. |
| Private PDF media / SSRF | P1 | Exact origin, DNS/address pinning, no redirects, timeout, bytes and dimensions are checked in `safe-media.ts`; mocked tests pass. Actual CDN not checked. |
| Excessive render size / serverless duration | P2 | 50 orders per batch; image budget is eight unique URLs per order. Very long orders and unbounded retained activity remain a scale risk. No benchmark or production scale test. |
| Browser download blocking / inaccessible layouts | P2/P3 | Browser test was blocked because no Playwright browser executable is installed. No viewport or accessibility claims. |
| Financial data leakage | P1 | Full PDF is restricted to super admin; customer mapping excludes page 2. Existing isolated regression tests pass; comprehensive live role/accounting audit remains. |

Research: OWASP API Security Top 10 API1:2023 requires authorization on each accessed object: https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/ .

### Identity refresh (2026-12-09)
The identity strip uses the existing order number and creation timestamp only; it does not add customer or financial fields to QR, metadata or filenames. The existing server-side authorization and customer/internal data separation remain the boundary, not the conditional markup. The PDF observation callbacks can expose private order data and are intended for in-process tests only, not logging. Physical print and browser layout remain unverified.

### Two-page correction (2026-12-09)
A physical page break is a usability aid, not an authorization boundary. Server-side role checks remain mandatory and non-super-admin markup omits the internal sheet. Native output is a summary; the full PDF remains super-admin-only. Large native sheets fail closed rather than clipping; full PDFs use continuation pages. Legacy saved thermal defaults are ignored, not migrated in production.
