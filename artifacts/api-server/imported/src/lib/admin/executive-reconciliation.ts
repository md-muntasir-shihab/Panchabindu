import type { ExecutiveFinding, ExecutiveFindingStatus } from '../../../../../../lib/executive-contract';
import { computeGeneralLedgerTrialBalance, inspectGeneralLedger } from '../finance/phase4-general-ledger-engine';
import type { ErpPersistentState } from '../db/repository';
import { isOrderRemittanceFullyReconciled, type readPhase4BStore } from './phase4b-service';
import type { readPhase7Store } from './phase7-service';
import type { readPhase4CStore } from './phase4c-service';
import type { GLFlowType } from '../finance/phase4-general-ledger-engine';
import { sumPoisha } from './executive-period';

export const findingStatuses: ExecutiveFindingStatus[] = ['matched', 'unmatched', 'missing_ledger', 'duplicate', 'amount_mismatch', 'unsettled', 'unverified', 'unbalanced'];
export function indexBy<T>(rows: T[], key: (row: T) => string) {
  const result = new Map<string, T[]>();
  for (const row of rows) {
    const id = key(row);
    const bucket = result.get(id);
    if (bucket) bucket.push(row);
    else result.set(id, [row]);
  }
  return result;
}
const reference = (value?: string | null) => value?.trim().toUpperCase() ?? '';

export function inspectExecutiveReconciliation(erp: ErpPersistentState, vendor: ReturnType<typeof readPhase4BStore>, refunds: NonNullable<ReturnType<typeof readPhase7Store>['customerRefunds']>, expenses: ReturnType<typeof readPhase4CStore>['expenses']) {
  const ledger = inspectGeneralLedger();
  const trial = ledger ? computeGeneralLedgerTrialBalance(ledger) : null;
  const findings: ExecutiveFinding[] = [];
  const add = (check: ExecutiveFinding['check'], layer: ExecutiveFinding['layer'], status: ExecutiveFindingStatus, record: string, expectedPoisha: number | null, observedPoisha: number | null, orderNo?: string) => {
    findings.push({ id: `${check}:${layer}:${record}`, check, layer, status, record, expectedPoisha: sumPoisha([expectedPoisha]), observedPoisha: sumPoisha([observedPoisha]), orderNo });
  };
  const byOrder = new Set(erp.orders.map(o => reference(o.orderNo)));
  const ordersById = new Map(erp.orders.map(o => [o.id, o]));
  const remittances = indexBy(vendor.courierRemittanceLedger.filter(r => !r.isStandalone), r => reference(r.orderNo));
  const posted = ledger?.journals.filter(j => j.status === 'POSTED') ?? [];
  const deliveryJournals = indexBy(posted.filter(j => j.flowType === 'ORDER_DELIVERED_COD_RECOGNITION'), j => reference(j.orderNo));
  const journalsByReference = indexBy(posted, j => `${j.flowType}:${reference(j.referenceId)}`);
  const checkJournal = (check: ExecutiveFinding['check'], flow: GLFlowType, record: string, expected: number | null, orderNo?: string, journalRef = record) => {
    const rows = (journalsByReference.get(`${flow}:${reference(journalRef)}`) ?? []).filter(j => !orderNo || reference(j.orderNo) === reference(orderNo));
    const observed = rows.length === 1 ? rows[0]!.totalDebitPoisha : null;
    add(check, 'accounting', rows.length === 0 ? 'missing_ledger' : rows.length > 1 ? 'duplicate' :
      expected === null ? 'unmatched' : observed !== expected ? 'amount_mismatch' : 'matched', record, expected, observed, orderNo);
  };
  for (const order of erp.orders) {
    if (order.status !== 'delivered') continue;
    const journals = deliveryJournals.get(reference(order.orderNo)) ?? [];
    const expectedSale = sumPoisha([order.subtotalPoisha, order.deliveryChargePoisha]);
    const observedSale = journals.length === 1 ? journals[0]!.totalCreditPoisha : null;
    add('delivery_journal', 'accounting', journals.length === 0 ? 'missing_ledger' : journals.length > 1 ? 'duplicate' : expectedSale === null || expectedSale !== observedSale ? 'amount_mismatch' : 'matched', order.orderNo, expectedSale, observedSale, order.orderNo);
    if (!(order.codCollectablePoisha > 0)) continue;
    const rows = remittances.get(reference(order.orderNo)) ?? [];
    const booked = sumPoisha(rows.flatMap(r => [r.remittedAmountPoisha, r.courierFeeDeductedPoisha, r.adjustmentPoisha ?? 0]));
    const refs = rows.map(r => reference(r.settlementRef)).filter(Boolean);
    const status = isOrderRemittanceFullyReconciled(order.codCollectablePoisha, order.courierProvider, rows) ? 'matched'
      : new Set(refs).size < refs.length ? 'duplicate' : !rows.length || (booked !== null && booked < order.codCollectablePoisha) ? 'unsettled'
      : booked !== null && booked > order.codCollectablePoisha ? 'amount_mismatch' : 'unmatched';
    add('cod', 'operational', status, order.orderNo, order.codCollectablePoisha, booked, order.orderNo);
  }
  for (const [order, rows] of remittances) if (!byOrder.has(order)) for (const r of rows) add('cod', 'operational', 'unmatched', r.id, null, r.remittedAmountPoisha, r.orderNo || undefined);
  for (const r of vendor.courierRemittanceLedger) {
    add('cod', 'external', 'unverified', r.id, r.remittedAmountPoisha, null, !r.isStandalone ? r.orderNo : undefined);
    if (!r.isStandalone && r.orderNo && reference(r.settlementRef)) {
      // Compare cash to the cash leg, never gross COD to the transfer amount.
      const rows = (journalsByReference.get(`COURIER_REMITTANCE_SETTLED:${reference(r.settlementRef)}`) ?? []).filter(j => reference(j.orderNo) === reference(r.orderNo));
      const observed = rows.length === 1 ? sumPoisha(rows[0]!.lines.filter(l => l.accountCode === '1010').map(l => l.debitPoisha)) : null;
      add('remittance_journal', 'accounting', !rows.length ? 'missing_ledger' : rows.length > 1 ? 'duplicate' : observed !== r.remittedAmountPoisha ? 'amount_mismatch' : 'matched', r.id, r.remittedAmountPoisha, observed, r.orderNo);
    }
  }
  const payoutLedger = indexBy(vendor.vendorLedger.filter(r => r.entryType === 'PAYOUT_DISBURSED'), r => r.payoutId ?? '');
  const releaseLedger = indexBy(vendor.vendorLedger.filter(r => r.entryType === 'PAYOUT_HOLD_RELEASE'), r => r.payoutId ?? '');
  const ledgerById = indexBy(vendor.vendorLedger, r => r.id);
  const payoutByHoldId = new Map(vendor.payoutRequests.map(p => [p.holdLedgerEntryId, p]));
  const paid = vendor.payoutRequests.filter(p => p.status === 'paid');
  // Global cross-vendor paymentTrxId deduplication (REG-004).
  const paidRefs = indexBy(paid.filter(p => reference(p.paymentTrxId)), p => reference(p.paymentTrxId));
  for (const p of vendor.payoutRequests) {
    if (p.status === 'rejected') {
      // Detect rejected payouts missing exact 1:1 PAYOUT_HOLD_RELEASE (REG-003).
      const holds = (ledgerById.get(p.holdLedgerEntryId) ?? []).filter(h => h.vendorId === p.vendorId && h.entryType === 'PAYOUT_HOLD');
      const releases = (releaseLedger.get(p.payoutId) ?? []).filter(r => r.vendorId === p.vendorId);
      if (holds.length > 0) {
        const releaseStatus: ExecutiveFindingStatus = releases.length === 0 ? 'missing_ledger'
          : releases.length > 1 ? 'duplicate'
          : releases[0]!.amountPoisha !== p.requestedAmountPoisha ? 'amount_mismatch'
          : 'matched';
        if (releaseStatus !== 'matched') {
          add('payout', 'operational', releaseStatus, `${p.payoutId}:release`, p.requestedAmountPoisha, releases[0]?.amountPoisha ?? null);
        }
      }
      continue;
    }
    const direct = p.entryType === 'direct_settlement';
    const holds = ledgerById.get(p.holdLedgerEntryId) ?? [];
    const relevant = holds.filter(h => h.vendorId === p.vendorId && h.entryType === (direct ? 'PAYOUT_DISBURSED' : 'PAYOUT_HOLD') && (!h.payoutId || h.payoutId === p.payoutId));
    const rows = payoutLedger.get(p.payoutId) ?? [];
    const duplicate = holds.length > 1 || rows.length > 1 || (paidRefs.get(reference(p.paymentTrxId))?.length ?? 0) > 1;
    // Detect non-zero PAYOUT_DISBURSED on non-direct paid payouts (double-debit anomaly, REG-003).
    const nonZeroRequestedDisbursement = !direct && p.status === 'paid' && rows.length === 1 && rows[0]!.amountPoisha !== 0;
    const status = duplicate ? 'duplicate' : !relevant.length || (p.status === 'paid' && !rows.length) ? 'missing_ledger'
      : relevant[0]?.amountPoisha !== -p.requestedAmountPoisha || nonZeroRequestedDisbursement ? 'amount_mismatch'
      : p.status === 'paid' && (!reference(p.paymentTrxId) || rows[0]?.vendorId !== p.vendorId || reference(rows[0]?.referenceNo) !== reference(p.paymentTrxId)) ? 'unmatched' : 'matched';
    add('payout', 'operational', status, p.payoutId, p.requestedAmountPoisha, relevant[0] ? -relevant[0].amountPoisha : null);
    if (p.status === 'paid') {
      add('payout', 'external', 'unverified', p.payoutId, p.netPaidPoisha ?? null, null);
      checkJournal('payout_journal', 'SUPPLIER_SETTLEMENT_DISBURSED', p.payoutId, p.requestedAmountPoisha);
    }
  }
  // Scan vendorLedger for orphaned PAYOUT_HOLD entries with no matching payoutRequest (REG-003, read-only).
  for (const entry of vendor.vendorLedger) {
    if (entry.entryType !== 'PAYOUT_HOLD') continue;
    const matched = payoutByHoldId.get(entry.id);
    if (!matched || matched.vendorId !== entry.vendorId) {
      add('payout', 'operational', 'unmatched', `orphan-hold:${entry.id}`, null, Math.abs(entry.amountPoisha));
    }
  }
  const settledRefunds = refunds.filter(r => r.status === 'approved_paid');
  const refundRefs = indexBy(settledRefunds.filter(r => reference(r.refundTrxId)), r => reference(r.refundTrxId));
  for (const r of settledRefunds) {
    const duplicate = (refundRefs.get(reference(r.refundTrxId))?.length ?? 0) > 1;
    add('refund', 'operational', duplicate ? 'duplicate' : !byOrder.has(reference(r.orderNo)) || !reference(r.refundTrxId) ? 'unmatched' : 'matched', r.refundId, r.refundAmountPoisha, null, r.orderNo);
    add('refund', 'external', 'unverified', r.refundId, r.refundAmountPoisha, null, r.orderNo);
    checkJournal('refund_journal', 'CUSTOMER_REFUND_DISBURSED', r.refundId, r.refundAmountPoisha, r.orderNo);
  }
  const approved = (erp.manualBkashSubmissions ?? []).filter(p => p.status === 'approved');
  const paymentRefs = indexBy(approved.filter(p => reference(p.trxId)), p => `${p.provider ?? 'bkash'}:${reference(p.trxId)}`);
  for (const p of approved) {
    const duplicate = (paymentRefs.get(`${p.provider ?? 'bkash'}:${reference(p.trxId)}`)?.length ?? 0) > 1;
    add('payment', 'operational', duplicate ? 'duplicate' : !byOrder.has(reference(p.orderNo)) || !p.reviewedAt || !reference(p.trxId) ? 'unmatched' : 'matched', p.submissionId, null, p.submittedAmountPoisha, p.orderNo);
    add('payment', 'external', 'unverified', p.submissionId, p.submittedAmountPoisha, null, p.orderNo);
    checkJournal('payment_journal', 'MANUAL_BKASH_VERIFIED', p.submissionId, p.submittedAmountPoisha, p.orderNo);
  }
  for (const e of expenses) checkJournal('expense_journal', 'OPERATING_EXPENSE_RECORDED', e.id, e.amountPoisha);
  for (const j of ledger?.journals ?? []) {
    const debit = sumPoisha(j.lines.map(l => l.debitPoisha));
    const credit = sumPoisha(j.lines.map(l => l.creditPoisha));
    if (debit === null || debit <= 0 || debit !== credit || debit !== j.totalDebitPoisha || credit !== j.totalCreditPoisha) add('journal_balance', 'accounting', 'unbalanced', j.journalNo, debit, credit, j.orderNo ?? undefined);
  }
  for (const [i, line] of erp.orderLines.entries()) {
    const payable = sumPoisha([line.snapSupplierCostPoisha, line.snapSupplierProfitPoisha]);
    const sale = sumPoisha([line.snapSupplierPayablePoisha, line.snapPlatformMarginPoisha]);
    const amount = sumPoisha([line.snapUnitSalePricePoisha * line.quantity]);
    const order = ordersById.get(line.orderId);
    if (!order || payable === null || sale === null || amount === null || payable !== line.snapSupplierPayablePoisha || sale !== line.snapUnitSalePricePoisha || amount !== line.lineSubtotalPoisha) {
      const [expected, observed] = payable !== line.snapSupplierPayablePoisha ? [payable, line.snapSupplierPayablePoisha] : sale !== line.snapUnitSalePricePoisha ? [sale, line.snapUnitSalePricePoisha] : [amount, line.lineSubtotalPoisha];
      add('order_line', 'accounting', order ? 'amount_mismatch' : 'unmatched', `${order?.orderNo ?? line.orderId}:${line.variantId}:${i}`, expected, observed, order?.orderNo);
    }
  }
  const trialBalance = { posted: trial?.postedJournalsCount ?? 0, debitPoisha: trial?.postedJournalsCount ? sumPoisha([trial.totalDebitPoisha]) : null, creditPoisha: trial?.postedJournalsCount ? sumPoisha([trial.totalCreditPoisha]) : null };
  const counts = Object.fromEntries(findingStatuses.map(s => [s, 0])) as Record<ExecutiveFindingStatus, number>;
  for (const row of findings) counts[row.status]++;
  findings.sort((a, b) => Number(a.status === 'matched') - Number(b.status === 'matched') || Number(a.status === 'unverified') - Number(b.status === 'unverified') || a.id.localeCompare(b.id));
  const accounts = trial && trial.postedJournalsCount > 0 ? trial.accounts.map(a => ({ code: a.accountCode, nameBn: a.accountNameBn, nameEn: a.accountNameEn,
    debitPoisha: sumPoisha([a.totalDebitPoisha]), creditPoisha: sumPoisha([a.totalCreditPoisha]), balancePoisha: sumPoisha([a.netBalancePoisha]) })) : [];
  return { findings, counts, trialBalance, accounts };
}