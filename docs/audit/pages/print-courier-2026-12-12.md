# Print Engine + Courier 360 — connected audit (2026-12-12)

## Scope and safety

- Owner explicitly selected **both** Print Engine & Invoice Studio and Courier 360, Manifest & Rates.
- Branch `audit/print-courier-2026-12-12`, from `audit/admin-security-sync-2026-12-12`; inherited 22 modified + 4 untracked files preserved. No staging, commit, push, deployment or migration.
- Existing SKU collision fix in `artifacts/api-server/imported/src/lib/pdf/invoice-page1.ts` was inspected and preserved, not authored here.
- Local Node **22.20.0** / cached pnpm **10.34.9** used. No package installation or lockfile changes.
- `SAFE_LOCAL` applies only to the inspected disposable fixture: temp working directory, environment allowlist, JSON-only data, blocked server outbound networking, same-origin-only browser requests. No production/database/provider safety claim.
- Preview refusal in production and marked isolated startup: `scripts/src/preview.test.mjs` **2/2 PASS [EXECUTED]**.

## Active connections [TRACED]

`artifacts/api-server/src/app.ts` mounts `src/routes/imported.ts`, whose handlers import `artifacts/api-server/imported/app/api`. The **imported backend**, not the old frontend service implementation, serves these routes. `api/index.mjs` exports the bundled Express app for Vercel; no deployment was run.

| Surface | Consumers |
| --- | --- |
| `/admin` → `print_engine` | `admin-erp-client.tsx` → `print-engine-panel.tsx`: queue, A4/thermal, PDF, settings, history, packaging, admin A–Z overview |
| Order quick print | `orders-grid-minimal.tsx` → `order-print-preview-sheet.tsx` → shared iframe renderer |
| `/admin` → `courier_360` | `courier-and-escrow-panel.tsx` → accounts, CSV/manifest, rates |
| Shared bulk sheet | `admin-erp-client.tsx` → `courier-bulk-csv-panel.tsx`; same weights/output/error handling |
| Complete order | Print overview and Courier row actions open the existing order-details sheet |
| Workspace operations | print slips/config, packaging, manual parcel/remittance, district rates, courier metadata, geo sync |
| PDF routes | `/api/print/:orderNo`, `/api/admin/print/bulk[/stream]`, `/api/account/orders/:orderNo/invoice` |
| Persistence | Existing ERP/admin/phase4B JSON/DB contracts, snapshots and immutable audit logs; no new table |

UI uses frontend type-only imports. Runtime fixes target the active imported server only. Canonical shared-module parity tests remain green.

## Findings / changes

| ID | Priority | Fix | Proof |
| --- | --- | --- | --- |
| PC-01 | P1 | Courier editor no longer substitutes private `internalStaffNote` for public instructions. Uses courier-safe preview seed/public fields. | Unit allowlist + actual row editor check [EXECUTED] |
| PC-02 | P1 | Direct parcel POST/service calls can no longer newly declare COD `settled` without remittance. Prior UI-only option hiding was insufficient. Existing settled records remain editable. | Rejection + unchanged stored parcel state regression [EXECUTED] |
| PC-03 | P2 | Server clears stale delivery/return dates when status is back in transit, independently of client. | Service regression [EXECUTED] |
| PC-04 | P2 | PDF uses the exact visible sorted selection; refuses >50 instead of silently slicing; defaults to customer copy; confidential full copy is Super Admin only. | Unit bounds/order + actual PDF request/download + staff permission/redaction tests [EXECUTED] |
| PC-05 | P2 | Packing target follows first visible selected role-safe slip. PDF completion refreshes counts/history. | Shared selection helper + browser [EXECUTED] |
| PC-06 | P2 | CSV/clipboard/manifest honor search/warning filter and readiness; flagged rows excluded by default. Geo sync always carries explicit displayed order numbers. | Browser CSV excludes search-hidden order [EXECUTED] |
| PC-07 | P2 | Failed courier saves now throw to the editor, retain drafts and show in-dialog errors; sync exceptions get visible feedback. | Browser fixture 403 → alert + still-open draft [EXECUTED] |
| PC-08 | P3 | Both CSV consumers receive minimal product/variant/weight projections; row editor uses computed quantity-weight. | 2×750g →1500g regression; typecheck/build [EXECUTED] |
| PC-09 | P2 | District selected ID matches rate record, absent/saving records disable write, decimal rates accepted at 0.01 steps. | Actual isolated rate save [EXECUTED] |
| PC-10 | P2 | Internal PDF aggregates all exact order-linked remittances and latest valid settlement date, instead of first matching record/insertion date. No assigning standalone batches to orders. | Pure two-remittance regression [EXECUTED] |
| PC-11 | P2 | Preview drawer clears previous slip, invalidates stale effect responses and checks matching order before showing/printing. | Connected drawer smoke + typecheck [EXECUTED]; exhaustive delayed-response race NOT TESTED |
| PC-12 | P2 | Fixed help touch target, scroll-table focus, profile-chip accessible-name mismatch, risk-score contrast behind drawer, keyboard CSV cells and responsive controls. | Chromium viewport/Axe + Firefox/WebKit print [EXECUTED] |
| PC-13 | P3 | Internal PDF header no longer compares distinct RGB object references to WHITE; subtitle uses resolved accessible ink. | Renderer/geometry rerun [EXECUTED], source trace [TRACED] |

### New outputs

- **A4 courier handover manifest:** 8 explicit rows/page, page number, store heading, recipient/address/public instruction, COD/weight, per-page COD subtotal, handover signatures. Only allowlisted courier-preview fields are rendered, never whole-order serialization. Extreme content fails visibly rather than being clipped by the native print fitter.
- **Admin A–Z overview:** six responsive groups (identity, items, payment, courier/readiness, internal finance, checks/history), outside `.print-slips` and gated by Super Admin + server internal DTO. Missing values show `—`; complete details remain in existing order sheet. Not a new all-data export.
- Existing Bengali server invoices, internal reports, barcode/QR, branding controls and overflow-continuation contracts preserved; pre-existing Page 1 SKU change untouched.

## Verification [EXECUTED]

| Check | Result |
| --- | --- |
| `pnpm run typecheck` | PASS: libs, API, frontend, scripts |
| `pnpm run test:print:ui` | 8/8 PASS |
| PDF shaping/renderers/design/naming/mapper/bulk/geometry + pure settlement | 44/44 PASS; final header + geometry rerun 5/5 PASS |
| `pnpm run test:print:courier` | 6/6 isolated files PASS: security, settlement, phase4B, manual courier/vendor, fee basis, CSV |
| `pnpm run test:print:api` | 14/14 PASS: auth/input/no-store, counters/reprint, PDF/stream, owner invoice, settings |
| Courier helper + canonical parity | 9/9 PASS |
| `pnpm run test:print:browser` | PASS: 9 Chromium viewports; 0 overflow/small inputs/small targets/application errors; Axe queue/thermal/settings/history/drawer; Firefox/WebKit iframe print |
| `pnpm run test:print:courier:browser` | PASS: 360/390/768/1024/1440/1920px Print/CSV; scoped PDF/CSV, summary, decimal save, manifest, rejected row save; Axe `main` on selected surfaces |
| Focused production-file ESLint | 0 errors/warnings. Shared backend phase4B retains 15 pre-existing unused-variable warnings |
| API + frontend builds | PASS; existing shared print module static/dynamic import chunk warning remains |
| `git diff --check` | PASS |

Historical browser harness now selects the labeled Part 1 height field, not the first numeric PDF-design input. Every browser context blocks external resources; expected blocked-external network errors are distinguished from application errors. Existing global lint/audit baseline was not rewritten.

Latest browser evidence (sample data only) is kept outside Git at `C:\Users\MUNTAS~1\AppData\Local\Temp\panchabindu-print-courier-evidence-ccAk2S`: actual customer PDF, scoped CSV, screenshots, manifest HTML/screenshot/PDF, `checks.json`. Fixture data is cleaned up on shutdown.

## Limits / follow-ups

- No live DB, courier portal validation, credentials, production call or deployment. Existing CSV column/rate contracts were preserved, not certified against current providers.
- No physical printer or owner reference PDF. Native manifest screenshot visually reviewed; server-PDF shaping/geometry is not pixel-perfect reference parity. No standalone PDF rasterizer installed.
- Accounts/remittance domain tests pass, but not every form/currency/date/provider combination was clicked. Staff/customer/vendor security is API/domain-verified, not all-role browser certified.
- CSV retains its existing Bengali-first labels even when outer admin locale is English. No complete English-translation claim.
- Existing Vite HMR/env deprecations, bundle chunk warning, unused backend mirror, lint debt and production HarfBuzz WASM tracing remain separate. No whole-project security certification.
- Primary guidance: W3C WAI ACT **0ssw9k** (keyboard-reachable scroll regions), official React/Playwright docs via Context7. Narrow eslint tabindex exception is documented at the affected read-only table.

No commit/push/deploy. Review this task's diff separately from inherited dirty work before committing.