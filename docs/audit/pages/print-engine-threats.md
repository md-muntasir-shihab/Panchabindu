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
