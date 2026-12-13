# Unified Dashboard and owner-alert delivery follow-up

## Baseline actually verified

- Work started from `212a931c9e4a08797cb74660fc54f528cde16296`, in the isolated `feat/unified-dashboard` worktree. PR #125 was already merged at `2026-12-13T13:19:15Z`; its notification implementation is already in main. No unrelated local work was staged.
- Main's CI run `49121307775`, job `151103015003`, failed in `vercel-bundle.test.mjs`: the test still searched for the old catch-all rewrite after service-worker exclusions were added. The production Vercel status for that SHA reported success at `2026-12-13T14:33:47Z`.
- Cloudflare Workers check `151103379970` failed but supplied only a dashboard/build link, not failure logs. No Cloudflare credentials/tools were available through the connected GitHub integration. This change does not replace the Node/Vercel runtime with a Workers implementation or bypass that check.
- GitHub Actions repository variables and secrets were both empty when queried. Therefore the optional owner-notification scheduler is **not configured**. The Vercel configuration deliberately does not add a frequent cron incompatible with some deployment plans.
- Public HTTP probes of `/api/health` and `/sw.js` returned HTML 429 responses. The application, service worker and production provider configuration could not be validated through that edge response. No WAF settings were changed.

## UI and data

One sidebar entry, **Dashboard**, now combines operational queues with the owner-only business overview. Briefing, reconciliation and alert review are internal Dashboard sections, not a second sidebar destination. Staff retain their role-filtered operations screen; the executive API remains Super Admin only.

The green header, eight tinted KPI cards, briefing/financial/alert panels, visitor/sales/liability charts, status donut, activity counts, rankings, recent orders and inventory health all use the persisted executive API projection. The existing chart and icon packages are reused; no dependency or lockfile changes. Entry/chart animations respect reduced motion. Chart values have a readable table alternative. Unknown analytics coverage remains `null`/Unavailable, not fabricated visitors or conversion rates.

Clarifications:

- Visitors are consenting unique visitors; sessions use the five-minute heartbeat window.
- The activity visualization is event counts, **not** a unique-customer conversion funnel. `checkout_step` is the existing event type.
- Sales and order statuses use Dhaka placement-date cohorts and current order status. Gross item sales exclude shipping and precede discounts.
- Estimated result includes discounts, recorded expenses and return-resolution loss, and is not a GL P&L or bank reconciliation. Current liability/inventory tiles are labelled snapshots, not period movements.
- Recent order summaries contain only order number, status, item subtotal and creation time; no customer contact data is added to the report.
- The requested Dashboard reference attachment could not be found among the three recovered attachments (those show vendor/product screens). The new design follows the requested emerald, colorful, chart-led direction; exact image parity is not claimed.

## Delivery fixes

- Test-send and retry now attempt the selected persisted delivery before the HTTP response completes. Provider calls happen only **after** the authenticated/CSRF-checked mutation commits and a separate persisted worker claim succeeds. Provider rejection is shown in history, never translated into a false delivery success.
- Successful business mutations opportunistically drain at most two already-due deliveries after commit. This does not create reports, run a background loop, or replace the external scheduler. Remaining deliveries/retries/report generation require the configured scheduler or the explicit bounded manual action.
- Owner settings expose pending/failed counts, oldest queue timestamp (API), missing provider/VAPID/webhook configuration, and absent/stale worker activity. **Process pending alerts now** claims up to four due deliveries and is server-rate-limited. This operator-triggered action can generate due reports.
- The bell refreshes the persistent feed every 15 seconds while visible, groups owner events by business category, and opens the relevant workspace. Its settings shortcut opens the email/alerts section instead of the unrelated storefront editor.
- No credentials, webhook endpoints in provider dashboards, recipients or production opt-in state were changed. A configured key is not proof of correct DNS/sender verification or mailbox arrival.

## Verification

Executed locally with downloaded SHA256-verified Node **22.24.0**, matching the CI major:

- All workspace typechecks; API and storefront production builds.
- Owner notification tests including committed fast-path delivery, provider-rejection history, CSRF and rate limits.
- Existing email/persistence suites and serverless route/bundle regression.
- Executive API authorization, private projection, cohort totals, inventory and unknown-analytics assertions.
- Chromium owner settings/read-state/service-worker smoke; operations queue navigation and staff restrictions; Dashboard responsive matrix, Bangla/English, light/dark WCAG checks, reconciliation capture and alert acknowledgement.

Full artifact lint: zero errors; existing warnings remain. Theme audits wait for shared theme transitions to settle rather than auditing an intermediate background/foreground frame.

The first PR CI run passed the repaired Vercel rewrite test, notification contracts/browser regression and operations navigation, then caught a 360px Linux-only intrinsic-width overflow in a Dashboard control. The follow-up adds explicit shrink/wrap constraints to fields, labels and forms, without clipping or weakening the overflow assertion. Overflow diagnostics now identify offending elements in CI logs.

CI run `49141406493` confirmed the fixed Dashboard browser gate passes on Linux, along with typecheck, lint, preview, notification and operations gates. Additional local Node 22 checks: security 17/17 isolated files, payments 5/5 isolated files, and strict-auth preview 4/4. The root-start test had an obsolete readiness string (expected `0.0.0.0` while the strict-auth demo fallback deliberately binds `127.0.0.1`); accepting either documented bind address fixes the harness, without changing the server or bypass policy. The fixed root-start authentication assertions pass.

## Still required for production sign-off

1. Resolve the Cloudflare build failure using authenticated build logs, or have the owner explicitly determine whether that separate deployment is intended. Do not silently remove its check or merge over failures.
2. Resolve the edge 429 responses and verify the deployed SHA, authenticated Dashboard, `/sw.js` content type and service-worker installation.
3. Set `CRON_SECRET` in the app and matching `OWNER_NOTIFICATION_CRON_SECRET` in GitHub, plus `OWNER_NOTIFICATIONS_ENABLED=true` and the correct HTTPS `OWNER_NOTIFICATION_BASE_URL`; or configure an equivalent authorized scheduler.
4. Verify the approved Resend sender/key, signed webhook secret and callback registration, real mailbox arrival, background browser push with stable VAPID keys, and daily/weekly reports on the target HTTPS environment.
5. Re-run claims/reports against production-like Postgres concurrency; JSON fixtures and provider mocks do not establish genuine production delivery.