<!-- coderabbit-ai-generated:v1 -->




# Vendor management audit · 15 December 2026

## Dependency map before changes (652278e)

- `admin-erp-client` lazy mounts `VendorsUnifiedPanel`. Parent targets select overview, directory/status, approvals/filter, payouts/subtab/vendor/status/create mode and focused vendor. Workspace refresh, product/order navigation, notices and TOTP flow back through props. Keep the five IDs `overview`, `directory`, `payouts`, `approvals`, `bulk_sla`.
- Unified → Overview + directory → ResponsiveSheet → `Vendor360ProfileBody`. `VendorsHubPanel` itself is legacy but supplies this body, credentials, intake, profile request rows, status metadata and creation form. Ledger/supply uses `vendor-ledger-summary`; orders, controls, KYC, onboarding, product and login management remain in profile. Bulk/SLA hosts supplier offers, fulfillment, scorecards and the shared read-only commission panel.
- GET admin/vendors (Super Admin) → vendor-admin-service → phase4b profiles, ledger, payouts and returns; phase7 QC lots; ERP store variants; vendor-commission-service/core net sales and fixed fees from order snapshots. GET admin/workspace supplies role-filtered escrow, product360, scorecards, pending KYC, proposals and reversals. The old UI rendered the same fallback during loading, restriction and failure. Store totals include all products; active product count is not a vendor SKU count.
- vendor-financial-core → money: linked open holds, available, pending, locked and debt. Earned excludes internal payout movements; paid sums gross paid records. Owed includes orphan adjustments and signed available; do not subtract clawback twice. Executive reconciliation checks discrepancies separately. Channels are recorded payments, not provider confirmations.
- Super Admin writes: admin/vendors profile, login, capability, visibility, self-service decisions and explicit bulk commit; admin/vendor-payouts → payout register → phase4b requests, checker decisions and settlement; admin/workspace → phase7 QC, proposal review, maturity and reversal review. Retain CSRF, conditional TOTP, maker separation, reasons and audit at service boundaries. KYC review uses admin/vendor-kyc. GET admin/vendor-commissions is history only. Vendor workspace/overview, support, KYC, onboarding, stock, profile, price proposals and payouts use separate vendor session routes; portal requests feed these queues.
- Coverage: admin-vendors-api (permissions, CSRF, bulk atomicity), admin-vendor-payouts-api (reservations, fees, references, checker, concurrency), roundtrip and contracts (workspace), vendors (render, supply, history), commission core (allocation), portal browser and previously unwired vendor-admin-audit-browser (release and direct settlement).
## Implementation and migration notes

- **Overview** now puts active/total vendors, net owed, withdrawable and requests awaiting payment first. The task list splits requested from approved, links to the filtered register and reversal drawer, and routes lots, proposals, profile/KYC and onboarding through existing filters. Missing supply focuses the balance list filtered to unresolved rows. That quantity includes pending QC; the two figures must not be added. Support stays in the existing inbox action. No financial mutation was added to Overview.
- **Vendor Cards** and search in the balance table open the existing profile sheet. Balance search accepts both business names, owner, code and phone; status, unresolved supply and four sort choices work on the full list before pagination (20 per page). Native buttons use current/pressed states, with explicit named scroll regions, captions, column headers and focus indicators. A controlled sheet opts in to moving focus inside and restoring the launching element. Its close label follows the admin locale independently of storefront language.
- **Payouts & Escrow** retains register, manual external settlement, proof/reference, gross/fee/net, locked-order release and maturity, maker-checker reversal, and return liability. Payout roll-up filtering and SLA profile navigation now use explicit keyboard buttons. **Approvals & QC** retains QC acceptance/rejection reasons, intake, price decisions, profile requests, KYC and onboarding. **Bulk & SLA** keeps CSV/JSON, samples, preview then explicit commit, supplier offers, fulfillment, scorecards and read-only historical commissions/CSV. The hub's exported components remain shared; no legacy module was deleted.
- Removed the repetitive full-width explanatory strip, redundant header refresh on this module, equal weighting of eight cards, mouse-only row handlers, insufficient-contrast badge styling and interpolation of financial amounts during animation. The vendor refresh invokes both workspace and controls. Existing parent destinations, initial props, callbacks, URL handling, write routes, authentication, migration state and financial algorithms are retained.

## Financial and permission checks

`GET /api/admin/vendors` returns `overviewTotals` for Super Admin via `getAdminVendorControlSnapshot`. The previous render used a null control snapshot for loading, errors and access restrictions. The local signed-in fixture returned the totals. No source screenshot, failing network trace or deployment logs accompanied the task; the exact cause in another environment cannot be inferred. Initial loading withholds estimates for Super Admin. Failure or a missing summary gives a localized error and Retry. Refresh keeps a previous snapshot marked stale on failure. Older responses cannot replace a newer request. Non-owner roles receive empty escrow arrays from the current workspace route, so the UI explains the restriction. Where a scoped workspace contains rows, its fallback states that figures are estimates. Missing acquisition cost is an em dash. Stored names, notes, descriptions, payout method values and references retain their recorded language.

| Display | Authority and interpretation |
| --- | --- |
| Earned / paid / owed | `computeVendorFinancialTotals` on signed ledger entries and payout records. Paid is gross, not net received. Owed includes unmatched hold adjustments. Unmatched holds are flagged for review, never treated as cash. |
| Escrow | `computeVendorBalanceWithPayouts` and `computeVendorEscrowBalance`. The bar uses positive stages (pending, contract hold, withdrawable, linked open hold); the percentages describe those stages, not total liability. Signed available and unmatched holds can make liability different. Debt is shown separately alongside server net owed. Hold days may vary by contract. |
| Payout backlog / channels | Requested and approved Poisha subtotals, and paid channel counts, gross and fees from phase 4B. The application records settlement evidence; this does not prove a provider transfer. |
| Net sales / platform amount | Commission service `netSalePoisha` / `commissionPoisha`, preserving historical line snapshots, fixed unit fees, reversals and attribution. |
| Returns | `returnResolutions.vendorDebitPoisha` and resolution count; ledger clawback is not deducted again. |
| Inventory | Additive `vendorInventory` summary over products linked to known vendors: active-product variants for SKUs, nonnegative available units at recorded supplier cost across linked stock. Unknown cost on stocked variants yields null. The original all-store fields remain compatible. Pending QC uses dispatched quantity and lot cost; pending supply estimate follows `summarizeSupply`. |

## Regression notes

Tests use authenticated disposable JSON fixtures and synthetic accounts. No remote financial, database, courier or payment operations were performed. The full admin harness now prepares its own authenticated fixture by default and preserves explicit external URL mode. The prior smoke assertion searched for a fixed “12-Point” label; the existing service produces CHK-01 through CHK-13. The sweep now requires every individual ID and waits for Finance navigation before measuring the lazy panel. Separate small mobile target and contrast fixes address observed Dashboard, Visitor Analytics, archived content and message log failures. CI installs all three Playwright engines required by the Portal, then runs the dedicated admin browser suite and API commands in the existing verify job.


### Browser evidence

| Check | Observed result |
| --- | --- |
| Admin Vendors on Playwright Chromium | 10/10 widths (320, 360, 390, 430, 768, 844×390, 1024, 1280, 1440, 1920). Each width visits all five primary sections. The 320px Overview is also checked with root text at 200%. |
| Interaction flows | 2/2 (1280 EN, 360 BN). Search / empty results / status, keyboard profile tabs and Escape restoration, filtered profile-to-register navigation, requested payout, price and QC links, approval filters, tools and finance navigation, refresh/loading, intentional 503, stale and retry. Staff API denials asserted. The 360 flow confirms collection, releases one order then records an external payment in the disposable fixture. |
| Accessibility | axe with WCAG 2 A/AA, 2.1 A/AA and 2.2 AA tags on the five sections, seven profile tabs, tools and returns at 1280; original form audit at both sizes. Final run had no reported violations or unexpected API/page errors. Manual shared Chromium: Enter, tab selection, Escape and focus return, 320px reflow and 200% text. Additional control-boundary inspection across nine views at 320/768/1024 passed after scrolling the target clear of the mobile bar. |
| Portal | Chromium, WebKit and Firefox smoke; zero page errors, unexpected responses or reported layout/axe findings. |

Evidence in task Outputs: `vendors/overview.png`, `directory.png`, `profile.png`, `payouts.png`, `approvals.png`, `tools.png`, `commissions.png`, `overview-bn-mobile.png`, `reflow-bn.png`. Screens show local fixture data only.

### Validation matrix

Local equivalent of the workflow commands, Node 22.24.0, pnpm 10.34.9, frozen lockfile, disposable test services. Counts use TAP summaries (including isolated runs). Commands without TAP are single executable gates; do not sum overlapping suites. Typecheck is included in the root build. The GitHub Actions environment itself was not invoked.

| Command | Result (exit code) | Passed / failed / skipped |
| --- | --- | --- |
| `node --test scripts/src/vercel-handler.test.mjs` | PASS (0) | 4 / 0 / 0 |
| `pnpm run test:vercel:routes` | PASS (0) | 6 / 0 / 0 |
| `node --test scripts/src/security-baseline.test.mjs` | PASS (0) | 3 / 0 / 0 |
| `pnpm run test:uptime` | PASS (0) | 6 / 0 / 0 |
| `pnpm run test:auth` | PASS (0) | 15 / 0 / 0 |
| `pnpm run test:contracts` | PASS (0) | 12 / 0 / 0 |
| `npx tsx --tsconfig artifacts/api-server/tsconfig.json --test artifacts/api-server/imported/src/lib/money.test.ts artifacts/api-server/imported/src/lib/validators/validators.test.ts artifacts/api-server/imported/src/lib/db/runtime-persistence.test.ts` | PASS (0) | 20 / 0 / 0 |
| `pnpm run test:analytics` | PASS (0) | 68 / 0 / 0 |
| `pnpm run test:payments` | PASS (0) | 5 / 0 / 0 |
| `pnpm exec tsx --tsconfig artifacts/api-server/tsconfig.json --test artifacts/api-server/imported/src/lib/notifications/owner-notifications.test.ts` | PASS (0) | 9 / 0 / 0 |
| `node --test scripts/src/owner-notifications-browser.test.mjs` | PASS (0) | 1 / 0 / 0 |
| `pnpm run test:dashboard` | PASS (0) | 33 / 0 / 0 |
| `pnpm run test:dashboard:api` | PASS (0) | 3 / 0 / 0 |
| `pnpm run test:dashboard:browser` | PASS (0) | 1 / 0 / 0 |
| `pnpm run test:executive:api` | PASS (0) | 5 / 0 / 0 |
| `pnpm run test:executive:browser` | PASS (0) | 1 / 0 / 0 |
| `pnpm run test:vendors:commission` | PASS (0) | 12 / 0 / 0 |
| `pnpm run test:intake` | PASS (0) | 16 / 0 / 0 |
| `pnpm run test:order-management` | PASS (0) | 9 / 0 / 0 |
| `pnpm run test:pwa:install` | PASS (0) | 2 / 0 / 0 |
| `pnpm run test:print:v2` | PASS (0) | 33 / 0 / 0 |
| `pnpm run test:order:financials` | PASS (0) | 10 / 0 / 0 |
| `pnpm run test:print:browser` | PASS (0) | one command |
| `pnpm run test:print:p5p6` | PASS (0) | 35 / 0 / 0 |
| `pnpm run test:print:bulk` | PASS (0) | 9 / 0 / 0 |
| `pnpm run test:print:ui` | PASS (0) | 16 / 0 / 0 |
| `pnpm exec tsx --tsconfig artifacts/api-server/tsconfig.json --test artifacts/api-server/imported/src/lib/admin/customer-invoice-access.test.ts` | PASS (0) | 3 / 0 / 0 |
| `pnpm run test:security` | PASS (0) | 82 / 0 / 0 |
| `pnpm run test:payments:domain` | PASS (0) | 15 / 0 / 0 |
| `pnpm run test:quarantine` | PASS (0) | 7 / 0 / 0 |
| `pnpm run test:audit` | PASS (0) | 137 / 0 / 0 |
| `pnpm run test:login` | PASS (0) | 6 / 0 / 0 |
| `pnpm run test:contacts` | PASS (0) | 1 / 0 / 0 |
| `pnpm run test:checkout` | PASS (0) | 5 / 0 / 0 |
| `pnpm run test:fin:regressions` | PASS (0) | 7 / 0 / 0 |
| `pnpm run test:db:hardening` | PASS (0) | 1 / 0 / 0 |
| `pnpm run test:be:regressions` | PASS (0) | 11 / 0 / 0 |
| `pnpm run test:fe:regressions` | PASS (0) | 21 / 0 / 0 |
| `pnpm run test:qa:regressions` | PASS (0) | 8 / 0 / 0 |
| `pnpm run test:vendors:admin-browser` | PASS (0) | one command |
| `pnpm run test:vendors` | PASS (0) | 30 / 0 / 0 |
| `pnpm run test:admin:vendors` | PASS (0) | 12 / 0 / 0 |
| `pnpm run test:admin:payouts` | PASS (0) | 13 / 0 / 0 |
| `pnpm run test:admin:roundtrip` | PASS (0) | 7 / 0 / 0 |
| `pnpm run test:admin:contracts` | PASS (0) | 3 / 0 / 0 |
| `pnpm run typecheck` | PASS (0, via build) | one command |
| `pnpm run lint` | PASS (0) | one command |
| `pnpm run test:vendors:browser` | PASS (0) | one command |
| `pnpm run test:admin:panel` | PASS (0) | one command |
| `pnpm run build` | PASS (0) | one command |
| `node scripts/src/prepare-vercel-ssr.mjs` | PASS (0) | one command |
| `pnpm run test:vercel:bundle` | PASS (0) | 5 / 0 / 0 |
| `pnpm run test:preview` | PASS (0) | 4 / 0 / 0 |
| `PANCHABINDU_TEST_BUILT=1 pnpm run test:print:browser` | PASS (0) | one command |
| `pnpm run test:start-auth` | PASS (0) | 1 / 0 / 0 |
| `git diff --check` | PASS (0) | one command |
| `pnpm exec eslint scripts/src/admin-full-panel-audit-browser.mjs scripts/src/vendor-admin-audit-browser.mjs scripts/src/admin-vendors-api.test.mjs` | PASS (0) | one command |
| `gitleaks detect --config=.gitleaks.toml --source=. --no-banner --redact` | FAIL (1) | one command |
| `gitleaks detect --config=.gitleaks.toml --source=/tmp/vendor-scan --no-git --no-banner --redact` | PASS (0) | one command |

### Issues encountered and retested

- The first Vercel runs lacked `dist/app.mjs` (handler: 1 failed, routes: 3 failed). Building and staging the bundles resolved both. Initial TypeScript validation caught a missing `vendorId` in the control-row balance type; the workspace ID is retained when merging balances. The first frontend audit was 20/21; the net-after-clawback caption is restored with a rendered-value test against the server's net amount.
- Early dedicated browser passes caught a 4.25:1 hover contrast ratio and failure to restore focus after profile tab changes. The corrected suite checks actual focus on return. The first full admin sweep recorded six findings: asynchronous Finance content, the obsolete fixed audit label, log count contrast and short targets in three other screens. The second sweep found the remaining two 36px alert buttons and three 38px date controls, which were increased to 44px. The third sweep passed all 15 desktop sections, 42 sub-tabs, nine viewport checks, the 12 selected mobile sections and three browser smoke checks. The drawer's focus behavior was changed to explicitly focus the close button when the sheet opens, resolving the lint finding for automatic focus. No test suite or financial control was disabled.
- Local Gitleaks 8.16.0 with the repository config reported **112 matches across 376 scanned historical commits** (exit 1). These were not inspected, classified or changed. The separate redacted scan on changed files passed (exit 0). The GitHub hosted secret scan may use a different version or commit range.

- Final lint: 0 errors / 190 warnings across artifacts; 0 errors / 1 warning in the three browser/API test scripts. The root build staged 12 entries and warned about chunk size and mixed loading of the print panel. The workspace validation record retains command outcomes and hashes of the tested files.

### Limits

This is local evidence, not a production deployment or a WCAG certification. Stored user-entered names, original transaction notes and references are not translated. The locale and interaction runs cover fixture-reachable states; not every possible error, role, combination of live account flags or data volume can be exhaustively verified. Production provider settlement, real identity checks, OTP devices, database isolation under production load and historical reconciliation require authorized operational verification. The test fixture's two-factor configuration is isolated; separate service regressions exercise replay protection. No historical data, external settlements or live balances were modified. No merge or deployment was performed.


## File inventory

Modified:

- `.github/workflows/ci.yml`
- `artifacts/api-server/imported/src/lib/vendor/vendor-admin-service.ts`
- `artifacts/panchabindu/src/components/admin/admin-erp-client.tsx`
- `artifacts/panchabindu/src/components/admin/analytics-panel.tsx`
- `artifacts/panchabindu/src/components/admin/dashboard-command.css`
- `artifacts/panchabindu/src/components/admin/executive-dashboard.tsx`
- `artifacts/panchabindu/src/components/admin/message-logs-panel.tsx`
- `artifacts/panchabindu/src/components/admin/storefront-content-panel.tsx`
- `artifacts/panchabindu/src/components/admin/vendor-commission-panel.tsx`
- `artifacts/panchabindu/src/components/admin/vendor-ledger-supply-panel.tsx`
- `artifacts/panchabindu/src/components/admin/vendor-payouts-ledger-panel.tsx`
- `artifacts/panchabindu/src/components/admin/vendors-bulk-sla-tab.tsx`
- `artifacts/panchabindu/src/components/admin/vendors-hub-panel.tsx`
- `artifacts/panchabindu/src/components/admin/vendors-overview-tab.test.ts`
- `artifacts/panchabindu/src/components/admin/vendors-overview-tab.tsx`
- `artifacts/panchabindu/src/components/admin/vendors-unified-panel.tsx`
- `artifacts/panchabindu/src/components/admin/visitor-visibility-panel.tsx`
- `artifacts/panchabindu/src/components/ui/responsive-sheet.tsx`
- `artifacts/panchabindu/src/lib/vendor/vendor-types.ts`
- `package.json`
- `scripts/src/admin-full-panel-audit-browser.mjs`
- `scripts/src/admin-vendors-api.test.mjs`
- `scripts/src/vendor-admin-audit-browser.mjs`

Added: `docs/audit/pages/vendors-management-redesign-2026-12-15.md` (this audit). No source files deleted.


