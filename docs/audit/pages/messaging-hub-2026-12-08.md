# Messaging Hub — Re-Audit (2026-12-08)

Page: `/admin` → tab `messaging_hub` · Branch: `audit/messaging-hub-2026-12-08` (from `audit/courier-360-2026-12-08` @ `5001db9`)
Why: the LEDGER carried `messaging_hub` as "AUDITED (2026-11-24) + re-auditing" and `admin-panel-threats-2026-11-24.md` still listed the tab as `NOT YET`. The earlier round only fixed two server preview fallbacks; the panel itself was never re-read end-to-end.

## 1. Scope map

| Surface | Files |
| --- | --- |
| Panel shell, 3 sub-tabs, breadth of UI | `artifacts/panchabindu/src/components/admin/messaging-hub-panel.tsx` |
| Customer inquiry triage (`update_inquiry_status`) | same + `phase4c-service.ts` / workspace route schema |
| Vendor inbox (`GET/POST /api/admin/vendor-support`) | same + `app/api/admin/vendor-support/route.ts`, `lib/vendor/vendor-support.ts` |
| Order message generator (`preview_order_message`) + automation (`toggle_automation_rule`, `simulate_automation_rule`) | same + workspace route + `phase4c-service.ts` |
| RBAC | `workspace-policy.ts` (`preview_order_message: messaging/read`, `update_message_template: messaging/update`, …) |
| Tests | `scripts/src/messaging-preview-fallback.test.mjs` (live-server MSG-01/02), new `messaging-hub-panel.test.ts` |

## 2. Findings

```
ID: MSG2-01
Severity: P2 | Category: Functional (stuck control) / wrong message type
Where: messaging-hub-panel.tsx — order/message generator selection state
What: `selectedOrderNo` initialises to `availableOrderNos[0]`, which is '' while the workspace snapshot is still loading (the panel mounts before `orders` arrive, e.g. a hard refresh on `?tab=messaging_hub`). Once orders load, the <select> visibly shows the first order but state stays '' -> "Generate Preview" is permanently disabled, and re-picking that same first option fires no onChange. The event <select> had the same class of bug the other way round: `selectedEventKey` stayed `ORDER_CONFIRMED` even when `messageTemplates` arrived without that key (or with reordered keys), so the marked option and the sent `eventKey` disagreed — a preview for a different template than the one on screen (client-side sibling of the already-fixed MSG-02).
Fix: pure `resolveSelectedOption()` + two mount/update effects that re-validate the stored key against the current option list.
Status: FIXED
```

```
ID: MSG2-02
Severity: P3 | Category: Accessibility / mobile
Where: messaging-hub-panel.tsx
What: Customer and vendor filter chips were `min-h-[38px]`, and the Call / WhatsApp / Copy-preview links were `min-h-[40px]` — under the 44px touch-target rule used everywhere else. Both search inputs used `text-sm` (14px) on mobile, which triggers iOS auto-zoom on focus.
Fix: chips and links raised to `min-h-[44px]`; search inputs use `text-base md:text-sm`.
Status: FIXED
```

```
ID: MSG2-03
Severity: P2 | Category: Functional gap (feature)
Where: Templates & Automation tab
What: `update_message_template` existed in the workspace schema, route handler and RBAC (`messaging/update`, marketing allowed) but **no UI called it**, so the bilingual template text could not be edited anywhere in the app.
Fix (owner-approved, 2026-12-08): super-admin template editor in the Templates tab — BN/EN textareas with character counters and the renderer's placeholder tokens, all five channel toggles (paid channels flagged), delay minutes, inline issue list, save/cancel. `buildTemplateUpdatePayload` always sends the complete record (the route blanks omitted fields), validates empty/over-1200 text and delay `0..1440`, and the workspace schema now enforces the same bounds (`.max(1200)`, `delayMinutes.max(1440)`).
Status: FIXED (super admin only — the service still rejects marketing, see §5)
```

```
ID: MSG2-04
Severity: P3 | Category: Workflow note
Where: Customer Inbox
What: The status list offers `replied`, but the inbox has no in-app reply channel — replies happen through the Call/WhatsApp links, so "Replied" is a manual bookkeeping state with no record of what was said.
Deferred (by design?): if an in-app reply is intended, it needs a server-side channel; otherwise the label should say so.
```

```
ID: MSG2-05
Severity: P3 | Category: Verification gap
What: No browser / viewport / Axe pass was run (no admin session available in this environment); SSR render + unit tests only.
How to check: sign in as super admin, open `/admin` → Messaging → hard-refresh directly on the tab, then Templates: the order dropdown and Generate button must be usable immediately; re-check at 360/768/1280px.
```

## 3. Verified-safe (traced, no change)

- `vendor-support` route re-verifies the signed session **and** that `session.roleSlug === actor.roleSlug`, is super_admin-only, enforces Origin+CSRF on POST, rate-limits 40/min, validates `.strict()` Zod (`uuid`, `text 1..2000`) and returns 409 on a closed ticket.
- MSG-01/MSG-02 server guards are in place (no `orders[0]` / `templates[0]` fallback in `renderOrderMessagePreview`).
- The dead duplicate `contact-management-panel.tsx` from MSG-03 is gone from the tree.
- No `dangerouslySetInnerHTML` anywhere in the panel; inquiry/ ticket text renders as React text nodes.
- All money/message mutations on this page go through `adminFetch` (cookie session + CSRF header) and are audit-logged server-side.

## 4. Verification

| Check | Result |
| --- | --- |
| `npm run typecheck` | `[EXECUTED]` exit 0 (4/4 packages) |
| `npm run test:messaging` | `[EXECUTED]` 9/9 pass (selection resolver, empty-order state, 44px/16px classes, valid BD call/WhatsApp links, editor visibility by role, full payload, validation, bilingual issue text) |
| ESLint `--max-warnings=0` on the 3 files | `[EXECUTED]` exit 0 |
| `test:messaging:api` (MSG-01/02 live server) | not run — needs a running strict-auth preview |
| Browser / Axe matrix | `[ASSUMED]` not run — no admin session |

## 5. Remaining

- MSG2-03 is delivered for super admins. The service (`updateMessageTemplateAndTrigger`) still hard-rejects non-super-admins while `workspace-policy.ts` allows `messaging/update` for marketing — decide which one is the truth before exposing the editor to marketing.
- MSG2-04 (manual "replied" label) and MSG2-05 (browser/Axe pass + live `test:messaging:api`) remain open.

## 2026-12-09 Android SMS gateway investigation — INCOMPLETE

**Requested:** Android SIM gateway integration in Customer Inbox, Vendor Inbox & Templates with manual/automatic send, settings and history. **Status: NOT INTEGRATED.** No gateway connection, phone setup, real send, auto-trigger or deployment has been performed; the new panel is an informational setup notice only. Existing SMS/WhatsApp links still require a human to send.

### Inventory and partial fixes
- `admin-erp-client.tsx` quick order message now reads the matching stored template instead of separate hardcoded strings; `order-message-template.ts` uses single-pass interpolation. `ADVANCE_REMINDER` is added as a default template for existing as well as new stores and can be saved through the existing super-admin template editor. Empty/missing templates fail closed to an empty message; the operator can still edit before opening the messaging app.
- `phase4c-service.ts` previously generated a hardcoded third-party domain with a sequential order number. It now uses the actual non-expired opaque token and HTTPS `APP_URL` only; absent/invalid configuration or expired token produces no link. New preview history redacts this bearer URL and never persists the deep link. Existing historical logs are unchanged and may still need privacy review. History labels distinguish preview from sending.
- `messaging-hub-panel.tsx` explicitly says gateway not connected and current automation is simulation; existing template/channel switches must not be interpreted as a functional SMS dispatcher. Customer/vendor inbox behavior is unchanged. Shared service, workspace schema and frontend library changed; depends on template editor, preview, order quick-message modal and RBAC.

### Gateway repository and plan (not implemented)
- Read-only inspection of `https://github.com/capcom6/android-sms-gateway` master at commit `996b0aca5c30210ff48d9f35fb8f4313c887a8ab`, Apache-2.0. Android app provides local and cloud APIs, explicit cloud registration, optional private server, message IDs/statuses and optional E2E; secure release build is recommended. Cloud relay is a third party and may receive customer data unless supported encryption is actually integrated. Do not expose a phone's local HTTP server to the public internet.
- **High:** current `backendRoute` performs one optimistic runtime commit *after* the handler; an outbound SMS sent inside that transaction could succeed while the commit fails, creating invisible or duplicate sends. Existing global post-response promises are not a durable transactional outbox. An integration needs a durable atomic enqueue and claim, stable provider message ID, timeout/409 reconciliation without blind resends, persistently authenticated configuration, status polling/webhook authenticity, throttling, and a worker/scheduler compatible with serverless hosting.
- **High:** automatic outbound consent/opt-out is not represented by the current analytics-consent model. Establish a separate purpose-specific, revocable messaging policy and default off; ensure current kill switch stops real delivery before scheduling or dispatch. Marketing and transactional messages need distinct treatment.
- **High:** provider status `Pending`/accepted is not sent or delivered; device/carrier delivery reporting may be unavailable. Phone offline, SIM selection, permissions, balance, network, battery restrictions, operator rules, Unicode multipart cost and ambiguous timeout must be surfaced. Protect credentials server-side and validate/allowlist remote endpoints against SSRF; no private keys in client/logs. Per-recipient data minimisation, authenticated audit/history, retry policy, retention and consent also apply to customer/vendor messages.
- Full implementation still requires backend state/migration and concurrency tests, event-trigger integration, actual API adapter, secure setup/revoke, UI manual composer/automation and history, mock provider tests plus an explicitly authorized end-to-end test with a real Android device. Do not claim connected or enable live sending until these are complete.

### Tests and use
Root typecheck passed; UI/template tests 10/10; isolated audit 23/23 files including `phase4c.test.ts`; contract tests passed; build:vercel passed with existing bundle warnings. No browser, accessibility, real gateway, Android, delivery or operator tests run. For now: Super Admin → Messaging → Templates to change templates; order quick messages use saved entries, but sends still happen manually in the opened app. HTTPS `APP_URL` must be properly configured server-side for a real tracking link; never share credentials in chat.

### 2026-12-09 continuation: gateway transport groundwork only
- Read upstream `capcom6/sms-gateway` server at `f07dbc74c353e87a7781203d8af74918aa6784c8`; current server exposes plural `/3rdparty/v1/messages` with a caller-supplied message ID and `202` accepted state. Upstream app README also shows a legacy singular endpoint; compatibility with the user's actual installed app/server has not been tested.
- Added `artifacts/api-server/imported/src/lib/notifications/android-sms-gateway.ts` as an **unwired server-only adapter**, plus `android-sms-gateway.test.ts`. It uses a fixed HTTPS cloud endpoint, Basic credentials in server memory only, single validated BD recipient, stable ID, no redirect or blind retry, bounded response and distinct accepted/rejected/unknown outcomes. Status lookup uses the same ID and returns only status, not message or recipient. Mock transport tests 5/5; no real connection or SMS. A provider 409 is ambiguous and does not prove the stored payload matches; caller must reconcile and fail closed.
- **Not finished:** adapter is not connected to UI, runtime persistence, order events, scheduler or credentials. There is no real gateway history, consent/opt-out, device health, kill-switch enforcement, safe retry/recovery, or automatic/manual send. The shared cloud relay can receive phone and message content: E2E encryption is not implemented. Do not enter credentials or claim the integration is usable yet. No phone pairing, production changes or deployment occurred.

### 2026-12-09 continuation: encrypted outbox primitives (still NOT CONNECTED)
- Added `android-sms-outbox.ts` and isolated `android-sms-outbox.test.ts`; optional `smsGatewayOutbox` array in `phase4c-service.ts` retains compatibility with existing documents and validates array shape. Each operation requires a runtime transaction and a super-admin actor. Manual enqueue requires an explicit operator consent attestation and idempotency key, encrypts destination/text/consent evidence with the existing AES-GCM at-rest key, returns metadata only and refuses key reuse with different content. This is only operator attestation, not an implemented customer opt-in or withdrawal workflow.
- Claims are persisted before a future caller is allowed to dispatch. Concurrent local test claims result in a single owner. Accepted, sent, delivered, failed, cancelled and unknown are distinct. Interrupted claims must age 60 seconds before marked unknown; they are never automatically requeued. Uncertain timeout can be reconciled only by same message ID; a provider conflict requires manual review. Queued messages can be cancelled before claiming. Kill switch/emergency-stop blocks enqueue and claim. No transactional guarantee exists between a committed claim and external send; the future worker must recheck stop/consent as late as possible and document the unavoidable in-flight race.
- Metadata/history is operational state stored in the runtime JSON document, **not an immutable audit log**. Runtime document revisions protect Postgres commits optimistically; conflict/retry orchestration and a genuinely concurrent Postgres/PGlite test have not been added. Only isolated local transaction/concurrency was tested. At-rest key must be securely configured and preserved; rotation/recovery and retention are not implemented.
- Results: adapter/outbox mock and isolated local tests 10/10, root typecheck, isolated audit 23/23, contracts and build:vercel passed. No actual provider, device, browser or production testing. **No HTTP endpoint, credential setup UI, scheduler/worker, order-event triggers, customer consent flow, real status polling or inbox history UI is wired.** Do not enable or describe SMS sending as functional. Shared cloud relay may see unencrypted message content; E2E remains unimplemented.

### 2026-12-09 continuation: manual Messaging Hub integration (automatic remains INCOMPLETE)
This section supersedes older statements above that the adapter, credentials and queue are entirely unwired.
- Super Admin → Messaging Hub → Templates now has `sms-gateway-panel.tsx`: cloud credential save/revoke, explicit operator-attested consent, manual queue/cancel, manual single-message dispatch and status lookup/history. `admin/sms-gateway` uses first-login-cleared, matching super-admin session, CSRF, rate limit, strict request schemas, encrypted credentials, and no-store responses with neither plaintext credentials nor destination/message. Credential changes add an admin audit event. `smsGatewayCredentials` and `smsGatewayOutbox` are optional fields of the existing phase4c runtime document. No new migration.
- `admin/sms-gateway/dispatch` uses a committed claim transaction, rechecks session, kill-switch and credential version, then does one HTTPS gateway request outside the transaction and records the result in a separate commit. Conflicting claims cannot both be committed. A crash or commit conflict after sending leaves an uncertain/dispatching entry and is never automatically re-sent. A kill-switch or credential revocation can still race with a network request already in flight; it cannot recall an SMS. Rate limits are existing app limits, not a shared distributed quota. Gateway status accepted is not delivery.
- `admin/sms-gateway/status` performs an authenticated gateway state lookup and commits same-ID status; old dispatch claims become unknown after 60 seconds; 409 conflicts remain manual-review-only. No provider webhooks. Provider-reported delivered does not independently prove receipt and may not exist on all carriers.
- Isolated local mocked gateway + route tests verify authentication, CSRF, encryption, super-admin scope, audit, dedupe, kill-switch, concurrent claims and pending/delivered status. Adapter/outbox/route 11/11, messaging UI/templating 10/10, root typecheck, security 17/17 files, audit 23/23 files, contracts and Vercel build passed. Browser/real phone/provider, production Postgres concurrency and actual delivered SMS were not tested.
- **Still missing:** automatic event-trigger enqueue, independently scheduled worker, actual opt-in/opt-out management, SMS content E2E encryption, device health, SIM selection UI, quota controls, retention/key rotation and historical plaintext content. Consent field is an operator assertion, not proof of consent. The shared third-party cloud relay can read recipient and content. `workerEnabled` describes only the explicit manual worker, not background processing; `automaticEnabled` remains false. No production credentials, phone pairing, deployment or real SMS was used. This is not certified production ready.

### 2026-12-09 continuation: independent worker (order-event trigger still missing)
- Added `/api/cron/sms-gateway` and Express route. It validates a minimum-24-character `CRON_SECRET` bearer with timing-safe comparison, stays disabled by default, checks an active first-login-cleared super-admin owner, encrypted gateway credentials, global kill switch and emergency stop. A super admin can explicitly enable/disable the background worker in Messaging Hub; revoking credentials disables it. The switch changes are audit logged. Every invocation claims at most one already-queued consent-attested message in a committed transaction, rechecks state, calls the fixed gateway endpoint once, and records the outcome separately. Overlapping local transactions test one send per item. It cannot recall a request already in flight.
- `vercel.json` schedules the worker daily at 20:05 UTC (02:05 Bangladesh time the following day); **only one queued SMS per scheduled invocation**, so this is not a timely/high-volume queue. A different authenticated scheduler and appropriate hosting plan would be necessary for higher frequency; do not put its secret in a URL. Actual deployed cron behavior/plan limits have not been checked. `CRON_SECRET` and `CREDENTIALS_ENCRYPTION_KEY` must be set securely in server environment; credentials are entered only via the restricted UI, not chat. No deployment or configuration was performed.
- **Still incomplete:** no order-status event queues an SMS, and there is no real recipient-managed messaging consent/withdrawal flow. Current consent is operator-attested per queued message. `automaticEnabled` remains false. No automatic SMS is produced from order events. Auto event implementation still requires an explicit, revocable per-recipient grant, event/transition deduplication within the order transaction, revocation checks before dispatch, template/date correctness, PostgreSQL concurrency and end-to-end device testing. Cloud relay sees phone/text because E2E is not implemented. Status reports still require manual lookup.
- Isolated local mock suite adapter/outbox/routes 12/12, messaging UI/template 10/10, full typecheck, contracts, security 17/17 files and build:vercel passed. No actual gateway, Android phone, scheduler, Postgres concurrency, browser, or SMS delivery tests; no real messages were sent. Prior dated "worker missing" notes above describe earlier state, not this continuation.

### Independent regression rerun
On 2026-12-09 reran isolated SMS adapter/outbox/admin/cron mock tests (12/12), Messaging Hub/template tests (10/10), contracts, security (17/17 files), audit (23/23 files), Vercel route tests (5/5), typecheck and Vercel build: all passed. These tests do not establish real Android/cloud delivery, deployed scheduler execution, browser behavior, or PostgreSQL contention. Order-event auto-queue and recipient-managed withdrawal remain unimplemented.

### 2026-12-09: order-status automation dependency audit (not implemented)
- Status changes are not confined to `executeOrderStateTransition`: direct mutations also occur in `phase3-inventory-order-engine.ts` (fulfillment/cancellation/return paths), `phase4a-service.ts` (call outcomes), `phase4b-service.ts` (courier status and remittance), `phase5-courier-notification-engine.ts` (BD Post), and `repository.ts` (customer cancellation). A hook only in the transition function would miss real status updates; care is needed not to bypass stock, courier or settlement side effects while unifying or instrumenting paths.
- No SMS-specific recipient opt-in/withdrawal record exists in checkout or the order schema. The existing per-message operator attestation is not a customer-managed revocable grant. Automatically treating order placement or operator attestation as SMS opt-in would be an unsafe assumption.
- Current cron claims only one item daily. The runtime uses multi-document snapshots and commit conflict detection; queue insertion must share the committed order-change transaction and gateway calls must remain outside it. A deployable implementation requires dedupe, consent tied to the destination, withdrawal and phone-change handling, test coverage for each direct path and concurrent workers, and an appropriately frequent supported scheduler. No order-event hook or real SMS was enabled by this audit.
- Follow-up: comparing only the initial/final runtime snapshots at commit is insufficient for “every status change”: multiple transitions in a single transaction would be collapsed, and a rollback must not produce a message. Event capture has to be attached to each actual mutation with transactional, stable transition identifiers (including fulfillment rollups and manual courier paths), rather than only diffing final state. Current worker schedule is not immediate and cannot fulfill the requested latency.

### 2026-12-09: order-status SMS implementation on `arena/cbe71b8e-panchabindu` (supersedes the earlier “Still incomplete” note above — order events do queue transactional SMS now, behind an explicit Super Admin switch; recipient-managed opt-in/withdrawal is still not implemented)
- Super Admin → Order table → **মেসেজ** now includes an Android SIM Gateway section. It can send the currently edited message directly through the connected phone gateway and can enable/disable order-status SMS automation for every order with a phone number, per the user's explicit selection. Gateway send is restricted to Super Admin; credentials remain in Messaging Hub and are never sent to the browser.
- A new internal transactional auto-SMS path records an encrypted outbox entry in the same runtime transaction as the order state change, then commits that order change before one HTTPS gateway attempt. The network call runs only after commit through the tracked post-response mechanism with the parent transaction context removed; an ambiguous timeout/5xx/409 is recorded `unknown` and is never blindly resent. Queued entries are not committed if the order transaction rolls back.
- The actual mutations hooked are the state-machine transition/idempotent no-op exclusion, reservation-expiry cancellation, vendor fulfillment-group parent rollup, Return QC, BD Post manual status, courier webhooks, manual courier parcel/remittance, full-order edit, customer cancellation/return, and the customer return request engine. A same-state edit or state-machine replay does not generate another status SMS. Event IDs are stable or transition-derived where available; full-order editing uses an order/status pair key.
- Dispatch no longer assumes the committed outbox entry is visible the instant the mutation returns: it briefly polls (0–2500 ms) for the entry to become `queued`, then claims it once. Because claiming moves the entry to `dispatching` atomically, cron/background workers cannot double-dispatch the same entry. Repeat `A→B→A→B` transitions now use unique transition event IDs (full-details edit, BD Post manual status and vendor rollup) so a legitimate re-transition is never silently swallowed; the state machine continues to use the generated `transitionId`, webhooks keep the provider event ID, and manual courier/remittance/return-QC paths key on the underlying record. A same-state no-op edit or a state-machine replay enqueues and sends nothing (tested).
- `ORDER_CANCELLED` was added to the template event registry for older stores through the phase4c normalization path. Existing fields remain optional; no new database migration was added. `smsStatusAutoSms` is an optional phase4c runtime-document setting.
- The order-message UI and Messaging Hub expose the automation switch. It is disabled until a Super Admin enables it. Delivery is still not guaranteed: `accepted` is not `sent`, and carrier/device reporting can be unavailable. No real phone, gateway credentials or production deployment was touched. Tests cover post-commit dispatch, idempotency and disabled automation; broader route/browser/production validation and device testing remain required.

### 2026-12-09: Messaging Hub — "লগ ও হিস্টোরি" tab and chat-style send surface (branch `arena/c0ff6f14-panchabindu`)
- A new **লগ ও হিস্টোরি (Logs & History)** tab sits next to কাস্টমার ইনবক্স / ভেন্ডর ইনবক্স in the Messaging Hub. It shows every message-related record the system stores: preview logs (`messageLogs`, wa.me/SMS-app/WhatsApp Cloud deep links — not proof of sending) and the Android SIM gateway outbox (status/history only; phone and text are never persisted server-side, by design).
- Preview logs are normalized (Bangla digits tolerated) and grouped into WhatsApp-style chat threads per phone (phone → counterpart name resolved from inquiries when possible): dark list rail on the left, outgoing bubble timeline on the right, color-coded by channel/status with timestamps. Filter chips (সব / Android SIM / প্রিভিউ) and search cover phone, order number and message text.
- The right pane includes a send composer (Super Admin only): chat-style textarea (Enter to send, Shift+Enter for newline, 1200-char counter, live gateway state line), same idempotency-keyed queue + post-commit dispatch as the order message panel, and a confirmation step. Successful dispatch reports `accepted` honestly — never "delivered". Kill switch, emergency stop or missing credentials disable sending with guidance.
- The Android SIM entries render as a separate selectable section with a vertical lifecycle timeline (queued → dispatching → accepted/sent/delivered/failed/unknown/cancelled) and an explicit warning for `unknown` (no automatic retry; verify manually). No phone/text is shown — that data does not exist server-side.
- Non-super-admins see preview logs only; the SIM outbox and composer are hidden/disabled. Tracking links and message contents remain visible exactly as they were already exposed in the wa.me preview flow to non-vendor admin roles.
- Tests: `message-history-panel.test.ts` (grouping, super-admin gating, empty state, tab presence) — suite green; production build green. Nothing committed, merged, deployed or sent to any real recipient.

### 2026-12-09: Unified professional inbox design; custom composer moved into Logs & History (session #4)
- The Logs & History tab was restyled from chat-bubble styling to the same professional, neutral enterprise language used by the rest of the admin (flat timeline rows, token-locked surfaces, monochrome avatars from `message-avatar.tsx`, tabular numerals, `rounded-[var(--radius-md)]` throughout).
- Customer Inbox and Vendor Inbox list rows and detail headers now use the same avatar + two-line meta + status-chip layout as the history tab, so the three message surfaces read as one product. Vendor thread detail gained the same avatar header; per-conversation WhatsApp-bubble styling is gone everywhere.
- The order-screen "গ্রাহক মেসেজ প্যানেল" (custom-message sheet: quick templates, editable body, wa.me / SMS-app / copy / Android SIM send) was removed from the order grid and order details sheet. The send action now lives in the Logs & History composer only: the order screens navigate there pre-filled (`logsCompose` → `composeRequest`), with the message body built from the same quick-template renderer. One place to compose; no duplicate send paths.
- The composer is available to all admin roles (type + wa.me / SMS-app / copy) exactly as the sheet allowed; only the Android SIM dispatch remains Super Admin-only. The redundant ORDER_STATUS_AUTO hide-toggle inside the sheet was dropped (the canonical toggle lives in the SMS gateway panel). No backend behavior changed.

### 2026-12-12: Split into মেসেজ হিস্টোরি (History) and লগস (Logs) tabs (branch `arena/c2ee5d41-panchabindu`)
- The merged "লগ ও হিস্টোরি" tab is now two tabs next to কাস্টমার ইনবক্স / ভেন্ডর ইনবক্স: **মেসেজ হিস্টোরি (Message History)** answers "which number, what message, when", and **লগস (Logs)** is the audit trail beside it.
- Message History keeps the per-number threads, detail timeline and the single send composer. Each list row now shows the canonical `01XXXXXXXXX` number, the latest message text and the time, so the list itself answers the question without opening the thread. Order-screen message flows (`logsCompose`) now land on this tab (`messagingSubTab: 'history'`).
- Logs renders one row per dispatch record with সময় / প্রাপক নম্বর (normalized + customer name) / অর্ডার ও ইভেন্ট / চ্যানেল / কী মেসেজ / অবস্থা, sorted newest first, with text search, status filter chips with counts, "full message" expansion and 40-row paging. Below it: the Android SIM dispatch audit (Super Admin only, lifecycle per outbox entry fetched from the gateway metadata API) and the automation run log (dry-run vs live badges).
- No backend change: the tab reads the same `messageLogs` / `automationLogs` workspace snapshot and the existing `/api/admin/sms-gateway` metadata. SIM phone numbers and message text are still never persisted server-side; the Logs tab states that explicitly instead of inventing a recipient. Preview logs are still labelled "প্রিভিউ (পাঠানো হয়নি)" and never presented as delivery.
- Styling follows the admin token system (Card/Badge/Button primitives, `rounded-[var(--radius-md)]`, `border-border`/`bg-surface`, tabular numerals, 44px touch targets, `text-base md:text-sm` inputs). Shared phone normalization moved to `messaging-phone.ts` so History and Logs group by the same value.
- Tests: `message-logs-panel.test.ts` added (row content, never-delivered claim, empty state, super-admin gating, automation rows, both tabs present); `message-history-panel.test.ts` and the Playwright messaging smoke (`scripts/src/admin-messaging-audit-browser.mjs`) updated for the new labels. `test:messaging` now runs the history panel test too. No message was sent and no deployment was made.
