import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizePrintedCourierSettlement } from './print-courier-settlement';
import type { CourierRemittanceLedgerRecord } from './phase4b-service';

test('internal report includes all order remittances and uses the actual latest settlement date', () => {
  const records = [
    { orderNo: 'O1', expectedCodPoisha: 10000, remittedAmountPoisha: 8000, shortPaymentPoisha: 1000, courierFeeDeductedPoisha: 1000, settledAt: '2026-12-10T10:00:00Z', createdAt: '2026-12-12T10:00:00Z' },
    { orderNo: 'O1', expectedCodPoisha: 20000, remittedAmountPoisha: 18000, shortPaymentPoisha: 1000, courierFeeDeductedPoisha: 1000, settledAt: '2026-12-11T10:00:00Z', createdAt: '2026-12-12T10:00:00Z' },
    { orderNo: '', expectedCodPoisha: 999999, remittedAmountPoisha: 999999, shortPaymentPoisha: 0, courierFeeDeductedPoisha: 0, createdAt: '2026-12-12T10:00:00Z' },
    { orderNo: 'o1', isStandalone: true, expectedCodPoisha: 900000, remittedAmountPoisha: 900000, shortPaymentPoisha: 0, courierFeeDeductedPoisha: 900000, createdAt: '2026-12-13T10:00:00Z' },
  ] as CourierRemittanceLedgerRecord[];
  assert.deepEqual(summarizePrintedCourierSettlement('o1', records), {
    expectedCodPoisha: 30000, remittedPoisha: 26000, shortPaymentPoisha: 2000, feePoisha: 2000, settledAt: '2026-12-11T10:00:00Z',
  });
  assert.equal(summarizePrintedCourierSettlement('UNKNOWN', records), undefined);
});