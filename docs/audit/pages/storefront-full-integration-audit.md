# Storefront integration audit · 2026-12-16

**Partial — not release approval.** Baseline `43c6237fc9d00b115bbc1bbcd2a2575625e9bf79` (fetched main). Dedicated worktree; no local environment files copied. Windows, Node 22.20.0, pnpm 10.34.9 frozen lockfile, Playwright 1.65.2. Only disposable JSON fixtures; no provider or production verification.

## Baseline

Typecheck and build exited 0; ESLint 0 errors / 193 warnings. Production-style frontend: 88 JS assets, 4,846,013 bytes (sum of raw `.js` files in the public assets directory, not a first-load measurement). Passing scripts (test counts): `test:preview` 4, `test:checkout` 5, `test:fe:regressions` 21, `test:order:financials` 10, `test:hero` 9, `test:contracts` 12, `test:catalog:commerce` 3, `test:catalog:api` 7, `test:catalog:visibility` 36, `test:login` 6, `test:payments` 5, `test:auth` 15, `test:pwa:install` 2, `test:parity` 5, `test:contacts` 1, `test:quarantine` 7, `test:admin:roundtrip` 7, `test:fin:regressions` 7, `test:be:regressions` 11, `test:qa:regressions` 8, `test:db:hardening` 1. These results are not full UI coverage.

## Scope and evidence

Application and tests: `69dfa330f1646f17865190297d59ed10649ab830` on `audit/storefront-full-integration`. The subsequent evidence-only commit is not a different application build.

[Interaction sites](storefront-interactions.csv) join [contract defaults](storefront-contracts.json) by `contract`. An ID is component + source line + optional occurrence on that line. This is a **partial source-site inventory**, not an exhaustive count of distinct runtime interactions. A TypeScript JSX walk found 330 candidate sites across 26 source files, including shared sheets and gallery controls. Excluded the nested footer icon and five profile-editor sites hidden by `showProfileNameForm={false}`. Repeated items at the same render site count once. Conditional controls, forms and submitters can be separate sites. Some labels and handlers are abbreviated source expressions, not final accessible names. Manually verify the remaining bindings before using the registry as a specification.

| Indexed sites | Executed | PASS | FIXED-VERIFIED | FAIL | BLOCKED | NOT TESTED |
|---:|---:|---:|---:|---:|---:|---:|
| 324 | 70 (21.6%) | 63 | 7 | 0 | 0 | 254 |

This is a conservative count of directly attributed browser assertions, not a percentage of the whole site. A page scan, API test, code review or separate passing regression does not make all of that page's controls PASS. Suite-level failures below are separate from these 70 sites. Prioritize the remaining account/address/security, mobile drawer, filter/sort, post-purchase and payment sites; then reconcile generated and conditional controls against browser snapshots in both languages.

`App.tsx` uses Wouter, lazy components and `/api/page-data`. Vite/Express, not a Next.js runtime. The imported routes use a repository backed here by temporary JSON. `scripts/src/sandbox-fixture-app.mjs` denies outbound server connections. New browser contexts allow only the disposable origin, and block service workers; this is **not** a PWA/offline test. Guest and customer requests use real handlers. Admin setup uses the repository's existing sandbox account, first-login rotation, Origin and CSRF helper. Its pre-existing sandbox 2FA exemption is not evidence of a real TOTP login. No app authentication policy changed.

The ledger, system map, December 15 registry, release candidate, limitations and page reports informed triage, not pass marks. Reference scope: [OWASP ASVS 5.0](https://asvs.owasp.org/) and [WSTG 4.2 authorization](https://wstg.owasp.org/v4.2/4-Web_Application_Security_Testing/05-Authorization_Testing/) (session, authorization, validation and business logic), [WCAG 2.2 AA](https://www.w3.org/TR/WCAG22/) (contrast, label in name, keyboard, reflow). No formal conformance claim.

| Route / surface | Source and runtime scope |
|---|---|
| `/` | HomepageClient; active public catalog and sanitized settings. Header, footer, consent, hero, collections, install prompt and drawers have separate sites. |
| `/shop`, `/search` | ShopCatalogClient; page-data `q`/category, client-side facets and sorting. No server-side pagination endpoint. |
| `/categories` | Redirect to `/shop` in App. Direct redirect execution not counted. |
| `/category/:slug` | CategoryDetailClient; public categories, local budget and sort. |
| `/product/:slug` | ProductDetailClient; getPublicProductBySlug, variants, approved reviews, JSON-LD, related cards and gallery. |
| `/checkout` | CheckoutClient; identifiers and quantities → page-data quote → order POST. District/thana and local addresses are distinct from customer profiles. |
| `/account` | AccountClient; login/register/MFA, tracking, history, addresses and browser-local wishlist. HTTP ownership tests do not prove each tab. |
| `/reset-password` | ResetPasswordPage and ForgotPasswordForm. Existing auth tests; no external recovery delivery. |
| `/order-tracking`, `/order-tracking/:orderNo` | Tracking client; opaque guest link or owned order lookup. Recorded state, not live courier data. |
| `/contact`, `/about` | ContactClient modes; inquiry, socials, configured album and vendor carousel. |
| `/legal/:slug` | LegalPage; settings-backed content verified with synthetic page. |
| unmatched, loading, error | App fallback and boundary; exhaustive stale URL and retry cases outstanding. Admin/vendor pages not counted as storefront routes. |

## Findings and repair evidence

* **High – changed total. FIXED-VERIFIED for the storefront client.** Changed a variant price after quote. The new regression first got success rather than a rejection. The new client sends `expectedTotalPoisha` solely for comparison; after checking for an already completed replay, the server computes its own total and rejects differences (409) before reservation. Requote requires a second confirmation. The domain test compares state before/after rejection, retries and checks a single order. The HTTP test checks history and reserved quantity. The field is optional for legacy clients. Same-total substitutions and a browser reload after a lost order response are not covered.
* **P2 REG-079 – FIXED-VERIFIED.** Set a persisted cart price to 99900 and a non-HTTPS image. Two units rendered as 199800 against the server's 132000. The response now includes only product ID, variant ID, quantity and line subtotal from the existing integer snapshot. The client checks line identity, count and subtotal, hides stale values, bounds quote waiting and sanitizes images. A separate failure-injection test rejects mismatched lines and 503, then retries against the real API.
* **P2 REG-008 – FIXED-VERIFIED for new storefront line snapshots only.** A 1101-poisha discount previously recorded 600 on a line with 600 margin. Keep margin-first distribution, respect vendor eligibility and allocate the excess within eligible line subtotals. Regression checks line sum and unchanged supplier payable. **Open:** separate smart-order edits, print calculations that independently round shares, mixed-vendor loss cases, refund and ledger parity. No history rewritten.
* **P3 REG-091 – FIXED-VERIFIED for card pricing.** Sold-out first SKU at 55000 and available second at 66000: displayed and added prices now match. Shared SKU selection also drives PDP defaults, header suggestions and category pricing. Repeated cart adds refresh SKU data and use current stock, capped at the public quantity limit. The catalog Previous/Next handlers use the displayed page, not stale page state. Raw chart style is outside this change.
* **Category reset – FIXED-VERIFIED.** A 12,500 BDT item disappeared after resetting the budget because reset used a hardcoded 10,000 ceiling. Restore the computed maximum and use it for the filter count. The 17-item regression also checks a reduced 3→2 page result, both page directions, nine distinct filtered products and Bangla search.
* **P2 REG-085 – FIXED-VERIFIED on sampled surfaces.** The language switch measured 40px in landscape (the repository targets 44px); axe found 3.86:1 inactive language text, 2.7:1 inactive account tabs and visible-name mismatches. Increased existing ink opacity, kept visible button text in accessible names and labeled the category slider. Keyboard Enter changes language, Escape closes the mobile menu. No claim for every modal, contrast state or assistive technology.
* **WebKit background exception – FIXED-VERIFIED.** Two mobile checkout runs threw in the renderer's uniform lookup. Forcing a failed WebGL program link reproduced the same two TypeErrors in Chromium. OGL returns a partially initialized program on this path. Check link status before mounting, dispose resources on failure, and stop requesting draws after context loss. The forced-failure case verifies a usable cart with no canvas or uncaught exceptions; the real WebKit journey passed after repair.
* **Duplicate payment error – FIXED-VERIFIED on order creation.** No longer reflects a submitted reference or another order number. Duplicate and replay assertions check one pending claim and zero advance credited. This is not provider confirmation.
* **Header logout – FIXED-VERIFIED.** A failed revocation previously took the same redirect as success. Injected 503 initially produced no alert. Require HTTP and JSON confirmation, bound the request, keep retry available and announce failure. Development regression checked the live session after failure, then the anonymous session after a successful retry.

| Synthetic fixture | Before | After |
|---|---|---|
| Quick-add | ![Before: 550](storefront-before-card.png) | ![After: 660](storefront-after-card.png) |
| Checkout | ![Stale row](storefront-before-row.png) | ![Server row](storefront-after-row.png) |

## Round trips

| Action and authority | Observed result |
|---|---|
| Admin workspace `upsert_product`, `set_product_status` → ERP → shop and search | PASS: created two SKUs, read back pricing, draft/active/archived absence or presence. Product Studio commerce tests also cover edits. |
| `update_storefront_content` → siteSettings → page-data | PASS: brand name, email and hero title read back; new legal content rendered. Featured SKU selection, edited media, category hierarchy and every banner destination NOT TESTED. |
| `update_branding_thresholds`, `upsert_promo_code` | PASS: threshold boundary made both quotes free, fixed promotion validated then disabled. Per-zone edits, expiration through admin, payment configuration and stock intake through to the shop NOT TESTED. |
| Customer order → ERP → admin `order_grid_action` → customer | PASS: persisted SKU, order lines, totals, single reservation on replay, confirmed state after admin action. Tested using authenticated HTTP, not admin UI. |
| Customer browser → account → review → Buy Now → order history | PASS: register, log out, sign in, choose available SKU, apply/remove promotion, select delivery, persist order note, find order, download PDF, open matching tracking details. |
| Session A/B, customer invoice, cancellation and returns | PASS: logout invalidation, owner PDF with no-store, guest 401, other customer 404, other customer's cancellation denied; repeat owner cancellation releases once. Unowned and undelivered returns rejected. Successful delivered return/refund NOT TESTED. |
| Customer bKash claim → pending record | PASS: evidence remains unpaid, COD unchanged, registering with guest phone cannot claim order. Approval/rejection UI, standalone submission endpoint and provider verification NOT TESTED. |
| Inquiry and review POST → admin read | PASS: mobile contact form submitted and cleared with one unread inquiry; signed-in customer submitted a four-star review and the admin moderation queue contained its ID. Separate commerce suite checks moderation visibility. |

## Cleanup and remaining risk

REMOVE: second duplicate-reference check in createStorefrontOrder; only validated COD/manual methods can reach it, same state as earlier check, no intervening claim mutation. Replay/duplicate regressions retained. MERGE: duplicated display/quick-add SKU choice. KEEP: parity-protected shared brand helpers used by server metadata. DEFER: Knip flagged 9 files, 4 dependencies, 33 development dependencies and 328 exports; Madge reported 12 cycles repository-wide. No bulk deletion. OSV reported one medium finding in glob 7.2.3 via rimraf → chrome-launcher → LHCI (dev); do not force an incompatible major override. No lockfile changes.

NOT TESTED: remaining controls in the CSV, exhaustive dynamic branches, full cross-tab/session expiry, offline caching, provider boundaries, concurrent last-unit purchases and production database behavior. Review phone-blur abandoned-cart consent, saved-address and recent tracking-link retention, stale promo feedback and same-total changes before approval. The service worker source does not install a fetch cache. No physical devices. CodeRabbit Coding Agent/Verify were not exposed by the connected tools or local CLI; no new service authorized. No deployment, external messages, payments or live customer operations.

## How to reproduce

Use a fresh worktree with no local settings, provider credentials or real data. Use Node 22, `pnpm install --frozen-lockfile`, then the workspace Playwright browser installation from CI. Run `pnpm run test:storefront:e2e` for the development fixture. After `pnpm run build` and `pnpm run build:vercel`, set `PANCHABINDU_TEST_BUILT=1` for built frontend assets. `PB_STOREFRONT_MATRIX=1` adds Firefox/WebKit, WebGL failure injection, broader axe/reflow and a larger catalog. The API in these fixtures runs from source. `test:vercel:routes` and `test:vercel:bundle` separately load the staged build. Do not run those against a source HTML shell. Never invoke production database initialization for this audit.

Chromium 159.0.8154.6, Firefox 159.0 and WebKit 27.2 launched. Firefox/WebKit cover quick-add, PDP default and stale-price mobile checkout, **not** every flow. Chromium reflow: `/`, `/account`, `/shop`, `/search`, category, product, contact and tracking at 320, 360, 375, 390, 430, 768, 844×390, 1024, 1280, 1440 and 1920 CSS pixels. Axe uses 844×390 on these routes and 390×844 for menu/search (search contrast only). This checks document overflow, not pixel overlap at every width. No physical-device, screen-reader or production certification.

## Regression ledger

Counts below are individual script results from the branch, not additive coverage. Run using `pnpm run <script>`; CI remains authoritative. Scripts ran in batches, not all at one commit.

* PASS: `test:checkout` 7, `test:fe:regressions` 22, `test:payments` 5, `test:payments:domain` 15, `test:order:financials` 10, `test:finance:domain` 8, `test:fin:regressions` 7, `test:security` 82, `test:audit` 137, `test:analytics` 68, `test:login` 6, `test:auth` 15, `test:contacts` 1, `test:quarantine` 7, `test:contracts` 12, `test:parity` 5, `test:be:regressions` 11, `test:qa:regressions` 8, `test:db:hardening` 1.
* PASS: `test:preview` 4 and `test:admin:vendors` 13 on isolated rerun after failures under concurrent load. `test:start-auth` 2, `test:home:api` 4, `test:hero` 9, `test:pwa:install` 2, `test:catalog:api` 7, `test:catalog:commerce` 3, `test:catalog:visibility` 36, `test:admin:roundtrip` 7, `test:admin:contracts` 3, `test:admin:payouts` 13, `test:intake` 16, `test:uptime` 6, `test:dashboard` 33, `test:dashboard:api` 3, `test:executive:api` 5.
* PASS: `test:vendors` 30, `test:vendors:commission` 12, `test:vendors:browser` and `test:vendors:admin-browser` exit 0, `test:order-management` 9, `test:courier:fees` 6, `test:print:v2` 35, `test:print:p5p6` 35, `test:print:bulk` 9, `test:print:ui` 19. CI's handler plus security baseline 7; money, validators, runtime persistence, owner notifications and customer invoice-access files 32 combined; notification browser 1.
* FAIL on both the branch and an independent, frozen-install detached baseline at `43c6237`: `test:executive:browser` measured 386px scroll width inside a 336px dashboard region at 360px. `test:dashboard:browser` hit a 30s click timeout on both, also navigation timeout on the branch. Development `test:print:browser` hit a 30s `innerText` timeout on both. These are not passing gates. Timeouts establish reproduction in this environment, not root cause. No unrelated dashboard/vendor redesign edits.
* FAIL: built `test:print:browser` exited 1. The same command on the detached baseline also exited 1 (`innerText` timeout); the branch's captured built log did not isolate its exact assertion. This does not negate the separate successful customer invoice download and ownership checks.
* PASS: `typecheck`, `lint` (0 errors, 193 warnings), `build`, `build:vercel`, `test:vercel:routes` 6 and `test:vercel:bundle` 5. Staged HTML before handler tests; no changes to deployment entrypoints or function count.
* PASS: `PANCHABINDU_TEST_BUILT=1 PB_STOREFRONT_MATRIX=1 node --test scripts/src/storefront-integration.test.mjs` on the application/test tree committed as `69dfa33`: 17 passed, 0 failed. Earlier matrix runs failed WebKit's no-exception assertion; it was retained. The development suite passed its initial eight cases, with WebGL and logout additionally retested in isolation in development. The extended 17-case run used built assets, not Vite development mode.
* PASS: existing `scripts/src/home-audit-browser.mjs` against the built disposable server, via `AUDIT_BASE_URL` pointing at that server. Earlier runs timed out or flagged the language target and mobile accessible name. The unchanged suite exited 0 with its completion marker on sequential rerun. The site counts above credit only the new suite's mapped assertions.
* PASS: `git diff --check` and redacted Gitleaks scan over the three implementation commits. Gitleaks is not a full privacy review. Manual diff review checked the public monetary field allowlist, pre-write guard versus replay ordering, scope of the snapshot changes, fixture boundaries, and preservation of existing CI gates.

## Performance samples

Raw built JS assets changed from 88 / 4,846,013 bytes to 86 / 4,847,728 bytes (+1,715 bytes). Single Lighthouse samples of the built disposable homepage used bundled Chromium, headless, HTTPS requests blocked, performance/accessibility/SEO categories. Baseline 33/100/100, LCP 18.28s; final 33/100/100, LCP 18.22s. These are neither production timings nor proof of improvement. Investigate slow LCP separately with stable load and representative assets.