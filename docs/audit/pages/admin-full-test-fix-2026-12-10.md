# Admin ERP — full test-and-fix (2026-12-10)

Branch `audit/admin-full-test-fix-2026-12-10` (baseline commit `e6a7c3a`, no history before it).
Scope: `/admin` — all 14 consolidated tabs plus the 40 sub-tabs inside them — their HTTP
contracts, and every suite that covers them. Plan: `implementation_plan.md`.

Nothing was deployed, pushed, migrated or added as a dependency. Every shared-library
rule was respected (the one server change is in `api-server/imported` only; `test:parity`
stays green).

## 1. Baseline → result

| Check | Baseline (before this branch) | Final |
| --- | --- | --- |
| `test:orders:browser` | FAIL — 2 axe violations | PASS |
| `test:print:browser` | FAIL — axe + a 36px touch target | PASS |
| `test:catalog:browser` | FAIL — 15 contrast + 1 name violation | PASS |
| `test:vendors:browser` | FAIL — stale navigation, never reached the tabs | PASS (0 findings) |
| `test:admin:panel` (full sweep, see § 3) | FAIL on the first audited tab | PASS — 14 tabs + 40 sub-tabs, 0 violations |
| `test:admin:contracts` (new) | — | PASS 3/3 |
| `test:admin:api` (new: vendors 8, payouts 7, round-trip 7) | — | PASS 22/22 |
| unit / contract / API / isolated suites (28 + 7 + 6 + 2) | all exit 0 | all exit 0 |
| `npm run typecheck` | exit 0 | exit 0 |
| `npm run lint` | 0 errors, 188 warnings | 0 errors, 188 warnings |

Storefront `test:home:browser` (OUT-01) was already red and is outside this scope.

## 2. Defects found and fixed

| ID | Sev | Defect | Fix | Regression test |
| --- | --- | --- | --- | --- |
| AD-01 | P1 | Vendors › Bulk import was dead: the panel posted `rawPayload`, the strict schema requires `content`, so every import answered 400. | `vendors-bulk-sla-tab.tsx` sends `content`. | `admin-vendors-api` (dry-run counts, all-or-nothing commit, legacy key → 400) and `admin-contract-parity` (built-in mutation) |
| AD-02 | P1 | Sidebar account chip: `aria-label` replaced the visible name as the accessible name (WCAG 2.5.3) on every admin page. | `admin-erp-client.tsx`: label removed, `title` kept, bilingual `sr-only` suffix. | orders / print / catalog browser suites (axe) |
| AD-03 | P2 | Order risk score at `opacity-85` fell to ~4.3:1. | `orders-grid-minimal.tsx`: full opacity. | orders browser suite |
| AD-04 | P2 | Status text on `/10` tints measured 4.4:1 (success) and 3.5:1 (warning). | New tokens `--color-success-ink` / `--color-warning-ink` (light + dark) in `tokens.css`, exposed in `index.css`; 27 class expressions in 12 files use them. | catalog browser suite + full sweep |
| AD-05 | P2 | The `!` function-info trigger was 36×36 on touch screens (78 usages). | `InfoTooltip` in `primitives.tsx`: 44×44 below `lg`, layout footprint unchanged. | print browser suite (9 viewports) |
| AD-06 | P2 | zod's JIT probe ran `new Function` under the production CSP on every page load (console error + `securitypolicyviolation`). | `lib/zod-runtime-config.ts` sets `z.config({ jitless: true })`; it is the first import of `main.tsx`. | orders / vendors console assertions |
| AD-07 | P1 | Saving notification e-mail settings without `events` reset every toggle to its default, re-enabling muted events. | `admin-email.ts`: `events` is a partial patch over the stored toggles. | `admin-email.test.ts` (+1 test, mutation-checked) and `admin-workspace-roundtrip-api` |
| AD-09 | P3 | PDF-design number inputs snapped back to `"0"` when cleared (`Number('')`). | `DraftNumberInput` in `print-engine-panel.tsx` (4 inputs). | print browser suite |
| AD-10 | P2 | Password-reveal buttons were 36–40px (vendor portal profile, account security, reset password). | 44×44 hit areas in `account-security.tsx`, `reset-password.tsx`, `vendor-client.tsx`. | vendors browser suite |
| AD-11 | P2 | Full sweep axe: 3 scrollable regions without keyboard access, an unnamed icon-only button (Vendor Inbox reload), and a send button whose name excluded its visible text. | `tabIndex={0} role="region"` on 33 scroll containers; `aria-label` on both buttons. | `test:admin:panel` |
| AD-12 | P2 | 90 controls under 44px at 360px across 7 panels (filters, summaries, "Remove", "Dismiss"). | Mobile minimum raised to 44px with desktop sizes kept via `lg:`. | `test:admin:panel` (touch-target check) |

Verified as **not** a defect: the `connect-src … fonts.googleapis.com` console message is
axe-core's own stylesheet-preload XHR, which the production CSP correctly blocks. A probe
showed zero console errors before axe runs, one blocked XHR per axe run, and all font
files loading with 200. The CSP was deliberately left unchanged; the audit scripts now
count that notice separately instead of reporting it as an app error.

## 3. Test-suite defects fixed

The suites themselves had drifted away from the UI, which hid the defects above:

- **Vendor portal audit (AD-08)**: waited for header tabs that no longer exist. It now
  models the real navigation (5 header tabs + 3 sections inside *Earnings*), fails loudly
  on navigation drift, lets entrance animations finish before axe, and reports app
  console errors separately from tooling notices.
- **Orders audit**: trigger label (`Courier import CSV`), the retired thermal toggle is
  now asserted absent, collapsed order-date groups are expanded before row actions are
  looked up, and axe notices are filtered only on pages axe actually ran on.
- **Print engine audit**: drives the current `Print A4 (n)` trigger (disabled until a slip
  is selected), replaces the removed layout switch with a sort + courier filter pass, and
  prints the failing selector for any small touch target.
- **Full-panel sweep** → `npm run test:admin:panel`: now fail-soft (every tab is audited
  and all findings are reported together), audits every sub-tab, checks 44px touch
  targets at 360px, and passes on all 14 tabs + 40 sub-tabs.

New suites (`scripts/src/`): `admin-test-helpers.mjs` (disposable sandbox server + real
super-admin/staff sessions), `admin-contract-parity.test.mjs` (TypeScript-AST guard:
130 call sites, 63 operation bodies verified against 90 server operations, 0 mismatches),
`admin-vendors-api.test.mjs`, `admin-vendor-payouts-api.test.mjs`,
`admin-workspace-roundtrip-api.test.mjs`.

npm scripts added: `test:admin:contracts`, `test:admin:vendors`, `test:admin:payouts`,
`test:admin:roundtrip`, `test:admin:api`, `test:admin:panel`.

## 4. How to reproduce

```bash
npm run typecheck && npm run lint
npm run test:admin:contracts && npm run test:admin:api
npm run test:print:browser && npm run test:vendors:browser      # boot their own server
# Orders, catalog and the full sweep need a preview server on :3000 (or AUDIT_BASE_URL):
node scripts/src/preview.mjs &   # then:
npm run test:orders:browser && npm run test:catalog:browser && npm run test:admin:panel
```

## 5. Known limitations

- `test:admin:panel`, `test:orders:browser` and `test:catalog:browser` are not
  self-bootstrapping: they expect the preview server on port 3000.
- The contract guard verifies statically what is static: 63 of 130 call sites. The rest
  build URL, operation or body dynamically (24 / 14 / 3) or go through workspace
  wrappers keyed by UI action (10); those are covered by the HTTP suites instead.
- Touch targets are enforced at 360px for controls inside `main`; axe runs at 1280px.
- Audits run in light mode only; dark-mode contrast of the base status colours was not
  measured.
- Verified locally on Node v26.13.1 (CI pins 22.x) and Chromium 159 / Firefox / WebKit
  from the pinned Playwright.
- Remaining test hygiene outside this scope: other API tests still leave their temp
  fixture directories behind (`admin-email.test.ts` now cleans up).

## 6. Files touched

App: `vendors-bulk-sla-tab.tsx`, `admin-erp-client.tsx`, `orders-grid-minimal.tsx`,
`product-studio-panel.tsx`, `print-engine-panel.tsx`, `primitives.tsx`, `vendor-tabs.tsx`,
`account-security.tsx`, `reset-password.tsx`, `vendor-client.tsx`, `messaging-hub-panel.tsx`,
`message-history-panel.tsx`, `tokens.css`, `index.css`, `main.tsx`, `zod-runtime-config.ts`
(new), 14 more admin panels (scroll-region focus + touch-target classes),
`api-server/imported/src/lib/notifications/admin-email.ts`.

Tests/tooling: `admin-test-helpers.mjs` and the four suites above, the four browser
audits, `admin-email.test.ts`, `eslint.config.mjs` (allows `role="region"` next to
`tabpanel` for `no-noninteractive-tabindex`), `package.json`.

