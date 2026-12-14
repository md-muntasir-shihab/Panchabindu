import type { CourierRemittanceLedgerRecord } from './phase4b-service';

/** Include every order-linked remittance; never assign a standalone batch to an order. */
export function summarizePrintedCourierSettlement(orderNo: string, ledger: CourierRemittanceLedgerRecord[]) {
  const normalizedOrderNo = orderNo.trim().toUpperCase();
  const records = ledger.filter(
    (record) => !record.isStandalone && (record.orderNo ?? '').trim().toUpperCase() === normalizedOrderNo,
  );
  if (!records.length) return undefined;
  const sum = (key: 'expectedCodPoisha' | 'remittedAmountPoisha' | 'shortPaymentPoisha' | 'courierFeeDeductedPoisha') =>
    records.reduce((total, record) => total + record[key], 0);
  const dates = records.map((record) => record.settledAt || record.createdAt)
    .filter((value) => Number.isFinite(Date.parse(value))).sort((a, b) => Date.parse(b) - Date.parse(a));
  return {
    expectedCodPoisha: sum('expectedCodPoisha'),
    remittedPoisha: sum('remittedAmountPoisha'),
    shortPaymentPoisha: sum('shortPaymentPoisha'),
    feePoisha: sum('courierFeeDeductedPoisha'),
    settledAt: dates[0] ?? null,
  };
}