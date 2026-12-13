# Vendors Fixed Unit Fee & Escrow Release — December 13, 2026

Branch: `audit/vendors-fixed-fee-escrow-2026-12-13`. Scope: Admin Vendors, payout register, vendor workspace, commission history and its CSV, and the upstream escrow summary used for reconciliation. All writes and payout records exercised by HTTP and browser tests were made against disposable local fixtures. No historical ledger backfill or rewrite, production query, real money transfer, commit, push or deployment.

## Accounting and operator flow

| Item | Source and interpretation |
| --- | --- |
| Fixed unit platform fee | The recorded order-line unit amount, shown in taka. It is neither a percentage deduction nor a payout charge; current catalog edits do not recalculate it. |
| Net platform amount | Snapshotted line platform amount after its allocated discount. Fixture example: 2 units × ৳450, less ৳300 promotion = ৳600; vendor payable stays ৳4,000. A reversed line reports zero net platform amount and payable while retaining its historical unit fee. Return debits reduce the shown vendor payable without editing the original snapshot. |
| Pending, locked and withdrawable | Ledger buckets, with withdrawable reflecting debits and reservations already posted. Release appends equal locked debit and available credit entries; it leaves total owed, payout row count and gross disbursements unchanged. |
| Payout held | Only requested/approved reservations tied to a unique, matching hold entry for the vendor. Settling a different request, or recording a direct payment, does not consume those holds. Unmatched historical holds are not silently repaired or added back to withdrawable. |
| Gross settled, fee, net received | Gross settled is the amount debited or previously held; fee is the amount recorded from the transfer receipt; net received is gross minus fee for new settlements. An omitted fee defaults to zero. Historic recorded amounts remain intact. |

The release form requires one order, confirmation of its displayed amount, and an audit reason. The server checks super-admin authority, same-origin CSRF protection, the emergency stop, delivered status, underlying order-linked collection records, matching vendor ownership and payable snapshot, refund/return and reversal state, and the current locked amount. If authenticator verification is required or enrolled, the server requires a fresh, unused code. A completed external transfer is recorded separately using its transaction reference. The release operation never sends funds or creates a payout. Older payouts do not consume a lot released later in commission history; attribution is chronological FIFO, not a provider’s order-level proof.

## Verification

- `git diff --check` and `npm run typecheck`: passed.
- `npm run test:admin:payouts`: 13/13. Coverage includes incomplete collection, mismatched vendor, stale amount, staff, missing CSRF, emergency stop, blocked bulk promotion and duplicate/concurrent release. Exactly one of two concurrent releases succeeded and wrote one audit entry with the actor, vendor, order, reason and amount. The same vendor's pending, locked, withdrawable and held figures matched the admin register and vendor workspace. A later recorded transfer added disbursement and appeared on the vendor side with the correct gross, fee and net. A second request's hold survived both an approved-request settlement and a direct settlement.
- `npm run test:vendors` (29/29), `npm run test:vendors:commission` (12/12), `npm run test:admin:contracts` (3/3), `npm run test:audit` (26/26 files), and `npm run test:payments:domain` (5/5 files): passed. Isolated Phase 7 coverage checks a pending refund, missing/replayed authenticator codes and acceptance of a fresh code. Commission tests cover quantities, discounts, returns/reversal presentation and historical payout ordering.
- `node scripts/src/vendor-admin-audit-browser.mjs`: passed at 1280 and 360 px. The 360 px test exercised keyboard confirmation/submission, checked no horizontal overflow, and recorded the completed transfer in a separate form. Axe had no violations in the scanned release form. A refresh no longer re-applies the initial tab while the operator is working.
- `npm run test:vendors:browser`: passed; zero layout/accessibility findings, page errors, and unexpected failed responses in the audit. This includes the Chromium 360 px viewport and Firefox/WebKit spot checks. Vite deprecation warnings and nine ignored Axe stylesheet-preload CSP tooling notices were reported.

## Not signed off

- Reconcile live order-linked courier/MFS collection, genuine payout references, receipt charges and net transfers against authorized statements. Historical or standalone receipts without order-level evidence remain ineligible until reconciled. Verify concurrent behavior on the deployment's database backend; the race here was tested with the disposable application fixture.
- Historical orphan or mismatched holds, refund-adjusted Finance P&L/cash/GL and VAT adjustments still need review. The separate Finance executive summary still contains a legacy illustrative tariff schedule; it is not a source for vendor payout charges and should not be treated as a verified provider rate. Existing API paths for separately recorded stand-alone advances are outside the order-release flow.