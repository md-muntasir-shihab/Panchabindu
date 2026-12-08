# Order / Invoice / Courier PDF v2 — field matrix (P0)

> Branch: `audit/messaging-hub-2026-12-08` · 2026-12-08
> Baseline: the shipped three-part A4/thermal engine (`generateOrderPrintSlips` +
> `PrintableSlipsDocument`). No reference PDF file exists in the repo (`**/*.pdf` = 0), so
> this matrix is against the live implementation, not the customer's uploaded sample.

Legend: **P1** = new Page 1 (customer invoice + sticker + packaging) · **P2** = new Page 2
(internal report) · **new** = value is not persisted today and needs a column/table in P1.

## 1. Customer-safe part (`CustomerSafeSlipPartDTO`)

| Current field | Source | New home | Notes |
| --- | --- | --- | --- |
| `orderNo` | `orders.order_no` | P1 header, P1 sticker, P2 header | |
| `createdAt` | order | P1 invoice date/time, P2 created | split into date + time cells |
| `senderBrandNameBn/En` | `siteSettings.courierSenderNameBn ?? brandNameBn` | P1 header + sticker | no hardcoding; keep fallback chain |
| `senderSupportPhone` | `courierSenderPhone ?? supportPhone` | P1 header + sticker | |
| `senderAddressBn` / `senderPostCode` | `siteSettings` / warehouse address | P1 sticker sender block | the DTO currently falls back to a literal Dhaka address — must come from settings only (P1) |
| `customerName` | order | P1 customer card + sticker | |
| `customerPhone` | order (vendor-masked) | P1 + sticker | keep vendor masking |
| — (`customerId`) | `orders.customer_id` | P1 customer card | **new to DTO**, no column needed |
| — (alternate phone) | — | P1 customer card | **new column** `customers.alternate_phone` |
| — (email) | `orders.customerEmail` / `customers.email` | P1 customer card | **new to DTO** |
| — (mobile carrier) | — | P1 (optional) | **new column** `customers.mobile_carrier` |
| — (customer type) | derive: guest vs registered (`customerId`), repeat (`customers.total_orders`) | P1 badge | derived, no column |
| `districtNameBn` | order | P1 address + sticker | |
| `upazilaNameBn` | order | P1 + sticker | |
| `divisionNameBn` | order (`ord.divisionNameBn`) | P1 address | **new to DTO** (already stored) |
| `postCode` | order / geo | P1 + sticker | |
| `postOffice` | order / geo (`ord.postOffice`) | P1 address + sticker | **new to DTO** (already stored) |
| `recipientCity` / `recipientZone` / `recipientArea` | order | P1 address, sticker route | |
| `streetAddress` | order | P1 + sticker | |
| `landmark` | order | P1 + sticker | also serves as "additional address instructions" |
| `specialInstruction` | `ord.specialInstruction ?? customerNote` | P1 highlighted notes box | hide the box when empty |
| `totalWeightGrams` | derived | P1 sticker, P2 | |
| `bdPostServiceType` / `bdPostDeclaredValuePoisha` | order / settings | P1 sticker (BD Post only) | |
| `courierProvider` | order | P1 sticker, P2 courier block | provider label must be the selected one only (P2 requirement 5) |
| `consignmentId`, `trackingCode`, `trackingUrl` | order | P1 sticker (barcode + QR) | QR must only carry the secure tracking token |
| `paymentMethod`, `paymentStatus` | order | P1 + P2 | |
| `subtotalPoisha`, `discountPoisha`, `deliveryChargePoisha`, `totalPayablePoisha`, `advancePaidPoisha`, `codCollectablePoisha` | order | P1 payment summary + sticker COD | product vs coupon discount split is **new columns**; additional charge is a **new column** |
| `items[]` (name, variant, publicSku, imageUrl, qty, unit price, line subtotal) | order lines + product | P1 table | add size/colour/spec columns from variant (already in catalog JSON) |

## 2. Internal part (`InternalSlipPart3DTO`)

| Current field | New home (P2) | Notes |
| --- | --- | --- |
| `orderNo`, `createdAt`, `orderStatus`, `orderSource` | A. Order information | |
| `callStatus`, `callAttempts` | A | |
| `fraudRiskTierBn`, `addressQualityScore` | A (risk status/score) | risk score itself from `orders.risk_score` — **new to DTO** |
| `postCode`, `recipientCity/Zone`, `totalWeightGrams` | A (post code, delivery zone, weight) | |
| `courierReadinessReady`, `courierMissingSummaryBn`, `escrowHoldDays`, `estimatedMaturityDaysLabelBn` | A (holding policy, payout eligibility) | |
| `manualPaymentTrxId`, `paymentStatus`, `paymentVerifiedBy` | F. Transactions | verified-by is on the order — **new to DTO** |
| `lines[]` supplier/vendor identity, lot (`consignmentLotRef`), bin, weights | B. Product & supplier | |
| `lines[]` cost/profit/payable/margin/commission/promo/net margin | B + C payable split | already snapshotted per line |
| `accountingSummary.*` (sales, supplier, customer, courier estimate, packaging, VAT, net profit) | D. Ledger + profit | must be produced by one pure helper (`computeOrderFinancials`) so nothing is counted twice; Estimated and Actual kept as separate fields |
| `checklistItemsBn` | H. QC checklist | now persisted per order (packaging table), not just config text |
| `internalStaffNote` | A / G | keep super-admin only |

## 3. Requested-but-missing data (unreviewed `0012_print_v2.sql` draft + rollback)

The SQL is quarantined in `artifacts/api-server/supabase/drafts/`, not a runnable migration. See the implementation audit for historical-data and rollback blockers.

| Item | Storage | Why |
| --- | --- | --- |
| Customer alternate phone, carrier, type | `customers.alternate_phone text null`, `customers.mobile_carrier text null` (type is derived) | Page 1 customer card |
| Product vs coupon discount, additional charge | `orders.product_discount_poisha bigint default 0`, `orders.coupon_discount_poisha bigint default 0`, `orders.additional_charge_poisha bigint default 0` | Page 1 payment summary must not merge discounts |
| Packaging state | new `order_packaging` (order_id, status enum pending/processing/packed/ready_for_dispatch/shipped, 9 checklist booleans, packed_by, qc_by, timestamps) | G + H; `orders.packed_at` alone cannot hold a checklist |
| Courier configuration | new `courier_configs` (provider, logo, tracking URL template, required/optional fields, api credential reference, label settings) | section 5, admin control |
| Print snapshot + history | new `print_snapshots` (order_id, version, copy_type, file_name, sha256, snapshot jsonb, created_by, created_at); `print_logs` gains `copy_type`, `file_name`, `snapshot_id` | reprint and audit trail, "same PDF after reprint" |
| Delivery zone / route | derived from `recipientCity → recipientZone` | no column |

## 4. Fields the request lists that the system does not have at all

Reported so nothing is invented in the PDF:

- "Courier service type" exists only for BD Post (`bdPostServiceType`); Pathao/Steadfast expose no
  service-type field → print the provider + delivery method instead, and add the field to
  `courier_configs.required_fields` when a courier actually supplies one.
- "Courier COD charge / return charge / additional charge" are not separate columns today; only
  `courierFeeDeductedPoisha` and `adjustmentPoisha` per remittance. P2 must derive them and label
  them as derived, or the migration adds them to the remittance record.
- "Supplier commission" vs "platform commission" are the same snapshot (`snapPlatformMarginPoisha`);
  do not print both as if they were separate numbers.
- "Tax provision" is `estimatedVatOnMarginPoisha` (estimated only) — must be labelled Estimated.
