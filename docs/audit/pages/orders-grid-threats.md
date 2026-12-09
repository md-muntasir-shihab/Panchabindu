# Threat Model & Security Audit Matrix — Orders Grid & Verification (`orders_grid`)

> **Page:** `Orders Grid & Verification` (`orders_grid` tab + `OrderDetailsSheet`, `OrderDispatchSheet`, `CourierBulkCsvPanel`, `OrderPrintPreviewSheet`, and Customer Message Studio)
> **Route:** `/admin`
> **Roles:** `super_admin` (full control), scoped staff (`marketing_manager`, `packaging_manager`, custom RBAC), `vendor` (read-only masked vendor orders, zero MFS/CSV/dispatch mutation)
> **Updated:** 2026-12-05 (supersedes/extends [admin-orders-threats.md](file:///f:/CODE/Panchagarh/docs/audit/pages/admin-orders-threats.md))

---

## 1. Stack Advisories (Lockfile + Live Verification)

Verified via `pnpm audit`, `osv-scanner` (`npm run audit:osv`), and `search_web` on 2026-12-05:

| Package | Version | Advisory / CVE | Severity | Patched In | Reachable from `orders_grid`? |
|---|---|---|---|---|---|
| `react` / `react-dom` | `19.3.1` | RSC advisories (`CVE-2026-126187`, `CVE-2026-130165` context from prior session web search) | Critical/High | `19.3.1` | **No** (`[TRACED]`): Pure client Vite SPA without React Server Components, and already on `19.3.1`. |
| `vite` | `8.3.8` | Dev-server / fs advisories (`CVE-2026-112946`, `CVE-2026-140097` context from prior session) | High | `8.3.8` | **No** (`[EXECUTED]`): Patched on `8.3.8`. |
| `express` | `5.3.0` | Earlier 5.x path/redirect checks (`CVE-2024-51999`, `CVE-2024-10491`) | Medium | `5.x` current (`5.3.0`) | **No** (`[TRACED]`): API routes validate strict URL parsing, Zod schemas, and do not reflect open redirects. |
| `drizzle-orm` | `0.45.2` | `CVE-2026-39356` (prior search) | High | `0.45.2` | **No** (`[TRACED]`): Already on `0.45.2` using parameterized queries. |
| `cross-spawn` | `7.0.6` | `GHSA-ghv9-86vm-4v8m` (Critical 9.2), `GHSA-m6qr-m48x-3xhh` (High 8.3), `GHSA-w3gc-668g-rf8f` (High) | Critical/High | `>=7.1.1` | **No** (`[EXECUTED]` `audit:osv`): Transitive dev-only under `eslint` / `orval > execa`. |
| `glob` | `<=14.0.5` | `GHSA-c6wh-w8c3-cv3g` | Moderate | `>=14.0.6` | **No** (`[EXECUTED]` `audit:osv`): Dev-only (`@lhci/cli`). |
| `minimatch` | `11.0.6–11.0.9` | `GHSA-3924-r96c-gp9w` | Low | `>=11.0.10` | **No** (`[EXECUTED]` `audit:osv`): Dev/build-only. |

---

## 2. Page-Type Attack Patterns & Sources

1. **OWASP Top 10:2025** (`A01:2025` Broken Access Control & SSRF, `A02:2025` Security Misconfiguration, `A03:2025` Software Supply Chain Failures, `A05:2025` Injection, `A06:2025` Insecure Design, `A08:2025` Software or Data Integrity Failures, `A09:2025` Security Logging & Alerting Failures, `A10:2025` Mishandling of Exceptional Conditions) — OWASP Foundation (2025, `search_web` 2026-12-05).
2. **OWASP API Security Top 10:2023** (`API1` BOLA/IDOR, `API3` Broken Object Property Level Authorization / Mass Assignment & Excessive Data Exposure, `API4` Unrestricted Resource Consumption, `API5` Broken Function Level Authorization, `API6` Unrestricted Access to Sensitive Business Flows, `API7` SSRF).
3. **CSV / Formula Injection Prevention** — OWASP CSV Injection guidance (`=`, `+`, `-`, `@`, `\t`, `\r`, `\n`, full-width equivalents, quote/separator escaping; `search_web` 2026-12-05).
4. **Orders Grid & Verification E-Commerce Abuse Patterns** — Direct state-skipping (e.g. `pending -> delivered`), post-cancellation MFS advance approval (fraudulent cash/journal booking on `cancelled`/`returned` orders), corrupted courier tracking URLs (`NG/?CONSIGNMENT_ID=NONE` / `javascript:` URI / placeholder strings), maker-checker self-approval without reason, TOCTOU double-verification, vendor cross-tenant IDOR, CSV formula injection in courier & order exports.

---

## 3. Threat Matrix — Orders Grid & Verification (`orders_grid`)

| ID | Threat | Framework Ref | Applies? | Concrete Test / Verification |
|---|---|---|---|---|
| **T-OG-01** | **Unauthenticated / Missing CSRF / Wrong Origin on Workspace Mutations** | A01:2025, API2/API5 | Yes | `GET/POST /api/admin/workspace` without session cookie (`401`), missing `x-csrf-token` (`403`), cross-origin `Origin: https://evil.test` (`403`), pre-enrollment token (`401/403`). |
| **T-OG-02** | **Broken Function Level Auth / Staff RBAC Escalation (`vendor`, `marketing_manager`, `packaging_manager`)** | A01:2025, API5 | Yes | Verify `vendor` cannot view PII (`***` phone/address masking), cannot trigger `verify_bkash`, `verify_advance`, `input_manual_mfs`, `review_manual_bkash`, `update_full_order`, `export_courier_csv`. Verify non-`super_admin` staff cannot approve financial MFS claims without permission. |
| **T-OG-03** | **Cross-Vendor IDOR (BOLA) in Details, Dispatch, Print, Message** | A01:2025, API1 | Yes | Log in as `rupganj_vendor` and invoke `getSingleOrderForActorOr404` / `executeOrderGridAction` / `attach_tracking` on another vendor's or platform order -> must return `403`/`404` and leak zero fields. |
| **T-OG-04** | **Post-Cancel / Post-Return bKash Claim Approval (Accounting Fraud / State Integrity)** | A06:2025, A08:2025, API6 | Yes | **Confirmed in Screenshot 1 (`ORD-261106-0007`, `-0005`, `-0004`).** Test `verify_bkash`, `verify_advance`, `review_manual_bkash(approved)`, `input_manual_mfs` on `cancelled` and `returned` orders -> server must refuse with `400`, ledger must stay unchanged, and Orders Grid must hide actionable `Verify bKash` CTA + exclude closed orders from `todayQueues.verifyBkashCount`. |
| **T-OG-05** | **Placeholder / URL-Fragment / Unsafe Tracking Code Injection (`NG/?CONSIGNMENT_ID=NONE`, `javascript:`)** | A05:2025, A06:2025, A08:2025 | Yes | **Confirmed in Screenshot 1 (`ORD-261106-0008`, `-0006`).** Test attaching `NG/?CONSIGNMENT_ID=NONE`, `https://evil.com/track`, `javascript:alert(1)`, `n/a`, `null` via FE validation + API (`attach_tracking`, `update_courier`, `update_full_order`, `bulk_attach_tracking`) -> must reject on write and neutralize legacy corrupted codes when rendering tracking links. |
| **T-OG-06** | **CSV Formula Injection in Order Backup Export & Backend Courier Bulk CSV** | A05:2025 | Yes | **Confirmed mirror drift in `artifacts/api-server/imported/src/lib/courier/bulk-csv-exporter.ts`.** Create/seed order with `=CMD(...)`, `+SUM(...)`, `\t=1+1`, `｜=1` in name/address/note, inspect Order CSV & Backend Courier CSV exports -> must neutralize with leading `'`. |
| **T-OG-07** | **Integer Overflow, Negative / Decimal Poisha & Over-Due Advance Manipulation** | A06:2025, A08:2025, API6 | Yes | Submit negative/float/oversized `amountPoisha`, `deliveryChargePoisha`, `discountPoisha`, `qty` on `verify_advance`, `input_manual_mfs`, `update_full_order` -> Zod + service must reject `>=400` and preserve `advancePaidPoisha + codCollectablePoisha === totalPayablePoisha`. |
| **T-OG-08** | **State Machine Transition Bypass & Bulk Partial Failure Silent Corruption** | A06:2025, A08:2025 | Yes | Attempt direct `pending -> delivered` skip or updating `cancelled`/`returned` order items/dispatch -> state machine must block invalid transitions; `bulk_status` must report partial/failed orders cleanly. |
| **T-OG-09** | **Maker-Checker Bypass & Double-Credit / Idempotency Race** | A08:2025, API6 | Yes | Attempt self-approval without `selfApprovalOverrideReasonBn` (>=5 chars), re-verify approved `trxId`, fire concurrent approval calls -> max 1 credit succeeds, no double journal entry. |
| **T-OG-10** | **XSS / Unsanitized URLs & PII Exposure in Exports/Console/Bundle** | A02:2025, A05:2025, API3 | Yes | Payload `<img src=x onerror=alert(1)>` in notes/customer/courier name, `javascript:` in tracking URL / custom courier URL, verify escaped React rendering, `assertSafeExternalHttpUrl`, no stack trace or secrets in 4xx/5xx responses. |

### 2026-12-09: CRM and date/export follow-up
CRM access reuses role-filtered data and is hidden for vendors; it requires an exact order match plus valid normalized phone. Existing phone-based aggregation can merge shared-number contacts and should not be used as identity verification. Export actions must remain role-authorized and escape spreadsheet formulas; date selection uses Bangladesh time. Actual courier import schema compatibility and browser accessibility have not been verified. Backup CSV must not be mistaken for a courier import template.

### পুনঃপরীক্ষা: 2026-12-09
Private staff note কুরিয়ার instruction-এ implicit fallback হওয়া বন্ধ (উচ্চ, `courier-bulk-csv-panel.tsx`); selection হারালে print queue সব অর্ডারে প্রসারিত হওয়া বন্ধ (উচ্চ, `print-engine-panel.tsx`)। দুটি ক্ষেত্রেই synthetic regression যুক্ত। প্রকৃত কুরিয়ার import ও browser interaction এখনো যাচাই বাকি।
