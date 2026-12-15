# Historical Financial Reconciliation Worksheet — Panchabindu

> **Governance Rule:** This worksheet is strictly **read-only investigation + external statement tie-out**. **NEVER** rewrite historical `vendorLedger`, `courierRemittanceLedger`, `payoutRequests`, `customerRefunds`, or `auditLogs` entries directly. Any verified discrepancy discovered against bank, bKash, or courier settlement statements must be settled via an authorized, maker-checker-approved **forward compensating entry** (e.g., `MANUAL_ADJUSTMENT` or `POST_PAYOUT_CLAWBACK`) with statement proof attached.

**Reference Date:** 2026-12-15  
**Target Environment:** Staging (post-restore from prod dump) first, then Production Read-Only Verification  
**Source Endpoints (Super Admin session required):**
- `GET /api/admin/executive?range=30` → `reconciliation.findings`, `reconciliation.counts`, `reconciliation.trialBalance`, `reconciliation.accounts`, `alerts`
- `GET /api/admin/vendor-payouts` → `rows`, `totals`, `vendorRollups` (with `totalEarnedPoisha`, `totalPaidPoisha`, `totalOwedPoisha`, `balance`)
- `GET /api/admin/workspace` → `remittanceLedger`, `courierAccountsSummary`, `courier360`, `vendorEscrow`, `manualBkashSubmissions`, `customerRefunds`

---

## 1. Read-Only Pre-Reconciliation Extraction (Staging / Production SQL)

Run read-only counts & anomaly checks against the target database (or restored staging dump) before reviewing individual rows:

```sql
-- 1A. Runtime row & revision baseline (READ-ONLY)
SELECT
  revision,
  updated_at,
  jsonb_array_length(documents->'erp-store.json'->'orders') AS orders_count,
  jsonb_array_length(documents->'erp-phase4b-store.json'->'vendors') AS vendors_count,
  jsonb_array_length(documents->'erp-phase4b-store.json'->'vendorLedger') AS vendor_ledger_count,
  jsonb_array_length(documents->'erp-phase4b-store.json'->'payoutRequests') AS payout_requests_count,
  jsonb_array_length(documents->'erp-phase4b-store.json'->'courierRemittanceLedger') AS courier_remit_count,
  coalesce(jsonb_array_length(documents->'erp-phase7-store.json'->'customerRefunds'), 0) AS refunds_count
FROM public.erp_runtime_state
WHERE id = TRUE;

-- 1B. Duplicate paymentTrxId across PAID vendor payouts (REG-004 check, READ-ONLY)
SELECT
  upper(trim(p->>'paymentTrxId')) AS trx_id,
  count(*) AS payout_count,
  array_agg(p->>'payoutId') AS payout_ids,
  array_agg(p->>'vendorId') AS vendor_ids
FROM public.erp_runtime_state s,
     jsonb_array_elements(s.documents->'erp-phase4b-store.json'->'payoutRequests') p
WHERE s.id = TRUE
  AND p->>'status' = 'paid'
  AND coalesce(trim(p->>'paymentTrxId'), '') <> ''
GROUP BY upper(trim(p->>'paymentTrxId'))
HAVING count(*) > 1;

-- 1C. Non-zero PAYOUT_DISBURSED entries on non-direct_settlement payouts (REG-003 double-debit check, READ-ONLY)
SELECT
  p->>'payoutId' AS payout_id,
  p->>'vendorId' AS vendor_id,
  p->>'entryType' AS payout_entry_type,
  (p->>'requestedAmountPoisha')::bigint AS requested_poisha,
  (l->>'amountPoisha')::bigint AS disbursed_ledger_poisha
FROM public.erp_runtime_state s,
     jsonb_array_elements(s.documents->'erp-phase4b-store.json'->'payoutRequests') p,
     jsonb_array_elements(s.documents->'erp-phase4b-store.json'->'vendorLedger') l
WHERE s.id = TRUE
  AND p->>'status' = 'paid'
  AND coalesce(p->>'entryType', 'payout_request') <> 'direct_settlement'
  AND l->>'entryType' = 'PAYOUT_DISBURSED'
  AND l->>'payoutId' = p->>'payoutId'
  AND (l->>'amountPoisha')::bigint <> 0;

-- 1D. Rejected payouts missing matching PAYOUT_HOLD_RELEASE (REG-003 check, READ-ONLY)
SELECT
  p->>'payoutId' AS payout_id,
  p->>'vendorId' AS vendor_id,
  p->>'holdLedgerEntryId' AS hold_entry_id,
  (p->>'requestedAmountPoisha')::bigint AS requested_poisha
FROM public.erp_runtime_state s,
     jsonb_array_elements(s.documents->'erp-phase4b-store.json'->'payoutRequests') p
WHERE s.id = TRUE
  AND p->>'status' = 'rejected'
  AND EXISTS (
    SELECT 1
    FROM jsonb_array_elements(s.documents->'erp-phase4b-store.json'->'vendorLedger') h
    WHERE h->>'id' = p->>'holdLedgerEntryId' AND h->>'entryType' = 'PAYOUT_HOLD'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(s.documents->'erp-phase4b-store.json'->'vendorLedger') r
    WHERE r->>'payoutId' = p->>'payoutId' AND r->>'entryType' = 'PAYOUT_HOLD_RELEASE'
  );

-- 1E. Orphaned PAYOUT_HOLD entries with no matching payoutRequest (REG-003 check, READ-ONLY)
SELECT
  l->>'id' AS ledger_id,
  l->>'vendorId' AS vendor_id,
  (l->>'amountPoisha')::bigint AS amount_poisha,
  l->>'createdAt' AS created_at
FROM public.erp_runtime_state s,
     jsonb_array_elements(s.documents->'erp-phase4b-store.json'->'vendorLedger') l
WHERE s.id = TRUE
  AND l->>'entryType' = 'PAYOUT_HOLD'
  AND NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(s.documents->'erp-phase4b-store.json'->'payoutRequests') p
    WHERE p->>'holdLedgerEntryId' = l->>'id' AND p->>'vendorId' = l->>'vendorId'
  );

-- 1F. Duplicate refundTrxId on approved_paid customer refunds (READ-ONLY)
SELECT
  upper(trim(r->>'refundTrxId')) AS refund_trx_id,
  count(*) AS refund_count,
  array_agg(r->>'refundId') AS refund_ids
FROM public.erp_runtime_state s,
     jsonb_array_elements(coalesce(s.documents->'erp-phase7-store.json'->'customerRefunds', '[]'::jsonb)) r
WHERE s.id = TRUE
  AND r->>'status' = 'approved_paid'
  AND coalesce(trim(r->>'refundTrxId'), '') <> ''
GROUP BY upper(trim(r->>'refundTrxId'))
HAVING count(*) > 1;
```

---

## 2. Worksheet A — Vendor Payouts & Bank/bKash Disbursement Tie-Out

**Invariants to Verify:**
1. `netPaidPoisha = requestedAmountPoisha - feePoisha` (with `0 <= feePoisha <= requestedAmountPoisha`).
2. Every `paid` payout has a unique, non-empty `paymentTrxId` verified against the real bKash Merchant / Bank statement.
3. For requested payouts (`entryType !== 'direct_settlement'`), `PAYOUT_HOLD` (`-requestedAmountPoisha`) was already deducted from `available`, so `PAYOUT_DISBURSED` must equal `0` (no double debit). For `direct_settlement`, `PAYOUT_DISBURSED` equals `-requestedAmountPoisha`.
4. Sub-ledger parity: for every vendor, `totalOwedPoisha = max(0, pending + locked + available + payoutHoldPoisha + orphanedHoldPoisha)` matches `vendorRollups[].totalOwedPoisha` and Vendor Portal statement.

| Payout ID | Vendor Code | Status | Requested (Poisha) | Fee (Poisha) | Net Paid (Poisha) | `paymentTrxId` | Bank / bKash Statement Match? (Y/N) | Statement Amount (Poisha) | Variance (Poisha) | Discrepancy / Action |
|---|---|---|---:|---:|---:|---|---|---:|---:|---|
| *e.g. PO-001* | *VND-001* | `paid` | | | | | | | `0` | *Verify statement* |
| | | | | | | | | | | |

---

## 3. Worksheet B — `PAYOUT_HOLD` & `PAYOUT_HOLD_RELEASE` Anomalies

Populate every finding from `GET /api/admin/executive` (`check = 'payout'` with `status` in `missing_ledger`, `amount_mismatch`, `duplicate`, `unmatched`) and Queries **1C / 1D / 1E** above:

| Anomaly Type (`1C`/`1D`/`1E`) | `payoutId` / `orphan-hold:<id>` | Vendor ID | Hold Amount (Poisha) | Release / Disbursed Amount (Poisha) | Currently Included in `orphanedHoldPoisha`? | Real External Payout Occurred? (Y/N + Statement Ref) | Compensating Forward Action Required | Maker / Checker Sign-off |
|---|---|---|---:|---:|---|---|---|---|
| *Orphaned `PAYOUT_HOLD`* | | | | | Yes (via `vendor-financial-core.ts`) | | *If paid -> record link; if unpaid -> forward `PAYOUT_HOLD_RELEASE`* | |
| *Unreleased `rejected` payout* | | | | | Yes (if unmatched) | | *Forward `PAYOUT_HOLD_RELEASE` for `requestedAmountPoisha`* | |
| *Non-zero `PAYOUT_DISBURSED` double-debit* | | | | | No (reduces `available` twice) | | *Forward positive `MANUAL_ADJUSTMENT` if underpaid* | |

---

## 4. Worksheet C — Courier Remittances & COD Reconciliation

**Governance Reminder:** Every row in `courierRemittanceLedger` is flagged `cod:external:unverified` in `inspectExecutiveReconciliation` (`executive-reconciliation.ts:59`) until matched to an actual courier settlement invoice & bank/bKash deposit. **CSV import or courier status is NOT proof of remittance.**

**Invariants to Verify:**
1. For each delivered COD order (`codCollectablePoisha > 0`): `remittedAmountPoisha + courierFeeDeductedPoisha + adjustmentPoisha == order.codCollectablePoisha`.
2. Total cash deposited into company bank/bKash from Steadfast / Pathao / RedX / Manual equals `sum(remittedAmountPoisha)` for that provider & period.
3. No remittances remain attached to `cancelled` or `returned` orders (`cod:operational:unmatched` or `amount_mismatch`).

| Order No / Settlement Ref | Courier Provider | Order Status | Expected COD (`codCollectablePoisha`) | Booked Remitted (Poisha) | Courier Fee Deducted (Poisha) | Adjustment (Poisha) | Courier Invoice / Bank Deposit Ref | Actual Bank Credit (Poisha) | Variance (Poisha) | Resolution |
|---|---|---|---:|---:|---:|---:|---|---:|---:|---|
| *ORD-...* | `steadfast` / `pathao` / `redx` / `manual` | | | | | | | | | |
| | | | | | | | | | | |

---

## 5. Worksheet D — Customer Refunds & Returns Reconciliation

**Invariants to Verify:**
1. Every `approved_paid` refund has cumulative non-rejected refunds `<= order.collectedPoisha`.
2. `refundTrxId` is globally unique across `customerRefunds` and matches an actual outgoing bKash/bank transfer on statement.
3. Each `approved_paid` refund has exactly one balanced `CUSTOMER_REFUND_DISBURSED` GL journal (`refund_journal:accounting:matched`).
4. Any `returned` COD order settled prior to remittance has verified cash-collected evidence before payout.

| Refund ID | Order No | Order Payment Status | Collected (`collectedPoisha`) | Refund Amount (Poisha) | `refundTrxId` | GL Journal (`CUSTOMER_REFUND_DISBURSED`) | Outgoing Statement Match? (Y/N) | Variance (Poisha) | Resolution |
|---|---|---|---:|---:|---|---|---|---|---|
| | | | | | | | | | |
| | | | | | | | | | |

---

## 6. Operator Sign-Off

| Role | Name | Date (Asia/Dhaka) | Reconciliation Outcome | Notes |
|---|---|---|---|---|
| Finance / Super Admin (Maker) | | | `[ ] Clean` / `[ ] Compensating entries posted` | |
| Independent Checker | | | `[ ] Verified against bank/bKash/courier statements` | |
