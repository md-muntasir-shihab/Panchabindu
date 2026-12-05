# Threat Model & Security Audit Matrix — Smart Order Entry (`smart_order_entry`)

> **Page:** `Smart Order Entry (Manual & Social Channels)` (`smart_order_entry` tab)
> **Route:** `/admin`
> **Roles:** `super_admin` & authorized internal staff (`marketing_manager`, `packaging_manager` — RBAC `create_smart_order` / `lookup_phone`); hidden and forbidden for `vendor`
> **Updated:** 2026-12-05

---

## 1. Stack Advisories (Lockfile + Live Verification)

Shares the workspace SPA & Express API stack verified via `pnpm audit`, `npm run audit:osv`, and `search_web` (2026-12-05):
- `react@19.3.1` (`CVE-2026-126187` / `CVE-2026-130165` patched & N/A to pure CSR Vite SPA `[TRACED]`)
- `vite@8.3.8` (`CVE-2026-112946` / `CVE-2026-140097` patched `[EXECUTED]`)
- `express@5.3.0` (`CVE-2024-51999`, `CVE-2024-10491` N/A / hardened `[TRACED]`)
- `drizzle-orm@0.45.2` (`CVE-2026-39356` patched `[TRACED]`)
- Transitive OS/dev-only advisories (`cross-spawn@7.0.6`, `glob<=14.0.5`, `minimatch@11.0.6-11.0.9`) are unreachable at runtime (`[EXECUTED]`).

---

## 2. Page-Type Attack Patterns & Sources

1. **OWASP Top 10:2025** (`A01:2025` Broken Access Control, `A02:2025` Security Misconfiguration, `A05:2025` Injection, `A06:2025` Insecure Design, `A08:2025` Software/Data Integrity Failures, `A10:2025` Exceptional Conditions) & **OWASP API Security Top 10:2023** (`API1`, `API3`, `API4`, `API5`, `API6`).
2. **OWASP CSV Injection Prevention** (`search_web` 2026-12-05) & **OWASP Business Logic Testing (WSTG-BUSL)**: manual/Telesales order entry exposes high-trust backend mutations where missing server-side recalculation, stock reservation locks, idempotency scoping, or geo/blacklist checks directly enable inventory drain, duplicate-order corruption, or profit misreporting.

---

## 3. Threat Matrix — Smart Order Entry (`smart_order_entry`)

| ID | Threat | Framework Ref | Applies? | Concrete Test / Verification |
|---|---|---|---|---|
| **T-SE-01** | **Unauthenticated / CSRF / Cross-Origin / Vendor Role Bypass** | A01:2025, API2/API5 | Yes | `vendor` & unauthenticated calls to `lookup_phone` and `create_smart_order` (`POST /api/admin/workspace`) must return `401`/`403`; missing `x-csrf-token` or foreign `Origin` must return `403`. |
| **T-SE-02** | **Client Price, Delivery Charge, or Commission Tampering (Mass Assignment / BOPLA)** | A06:2025, A08:2025, API3 | Yes | Inject forged `totalPayablePoisha`, `deliveryChargePoisha`, `supplierPayablePoisha`, or custom discounts in `create_smart_order` body -> server must ignore/reject client pricing fields and recalculate from catalog + `districtRates`. |
| **T-SE-03** | **Negative, Zero, Decimal, Oversized Qty & Concurrent Stock Race (TOCTOU)** | A06:2025, A08:2025, API6 | Yes | Submit `quantity: 0`, `-1`, `1.5`, `999999`, archived product/variant, and parallel `create_smart_order` requests racing for remaining stock -> must reject invalid quantities/archived variants cleanly and never decrement stock below `0`. |
| **T-SE-04** | **Customer Risk Score & Repeat-Return History Bypass** | A06:2025, A08:2025 | Yes | **Confirmed in `repository.ts:1976-1986`.** Blacklisted phone & repeat-return customer (`customerTotalOrders`, `customerReturnedOrders`) must be evaluated from persisted customer history rather than hardcoded `0, 0`. |
| **T-SE-05** | **Cross-Reload Idempotency Key Collision & Accidental Double-Submit** | A08:2025, A10:2025 | Yes | **Confirmed in `admin-erp-client.tsx:1248,3566`.** Static `useRef(100)` generates `adm-ord-<phone>-100` after every page reload, colliding with prior orders for the same customer. Verify distinct UUID/timestamped draft key per submission and idempotency protection on rapid double-click. |
| **T-SE-06** | **24-Hour Duplicate Order & Confirmation Override Bypass** | A06:2025 | Yes | Create order for `017XXXXXXXX`, attempt second order within 24h without `duplicateOverrideReason` (>=4 chars) -> must be rejected cleanly with actionable UI prompt; with reason -> logged in audit trail. |
| **T-SE-07** | **Corrupted Courier Geo / Mismatched Post Code at Initialization & Profile Lookup** | A08:2025 | Yes | **Confirmed in Screenshot 2.** Initial `Dhaka / Savar (365)` state rendered `Post Code = 1209` (`Dhanmondi`) and `Pathao Zone = Dhanmondi`. Also rapid phone typing causes stale async `lookup_phone` response race. Verify synchronous `resolveGeoCourierDefaults` + AbortController/seq cancellation. |
| **T-SE-08** | **Manual bKash + Free Delivery Advance Claim Gap & Hidden Staff Note** | A06:2025 | Yes | **Confirmed in `admin-erp-client.tsx:3595,3941`.** Free-delivery item + `bkash_manual` previously hid Staff Note and had no manual advance amount input (`advancePaidPoisha: 0`). Verify explicit advance amount handling + persistent Staff Note input. |
| **T-SE-09** | **Estimated Profit Preview Drift (`codFeePoisha` 1% Omitted)** | A08:2025 | Yes | Compare FE `Estimated Net Profit` vs persisted `orders[i].estimatedNetProfitPoisha` for COD and Advance orders -> must reconcile to exact Poisha. |
| **T-SE-10** | **Stored XSS & CSV Formula Injection via Manual Order Fields** | A05:2025 | Yes | Submit `<img src=x onerror=alert(1)>` and `=CMD(...)` in customer name, street address, landmark, staff note -> must escape cleanly in Orders Grid, Details Sheet, and CSV exports. |
