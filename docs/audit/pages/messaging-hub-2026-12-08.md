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
