import test from 'node:test';
import assert from 'node:assert/strict';
import { nativePrintName } from './native-print-name';

test('browser PDF names identify business date, order and copy without personal data', () => {
  const now = new Date('2026-12-08T20:00:00Z');
  assert.equal(nativePrintName(['ORD-123'], false, now), 'PB_20261209_ORDER-ORD-123_CUSTOMER-COURIER');
  assert.equal(nativePrintName(['ORD-123'], true, now), 'PB_20261209_ORDER-ORD-123_WITH-INTERNAL-SUMMARY');
  assert.equal(nativePrintName(['ORD-1', 'ORD-2'], true, now), 'PB_20261209_ORDERS-2_WITH-INTERNAL-SUMMARY');
  assert.equal(nativePrintName(['../customer'], false, now), 'PB_20261209_ORDERS-1_CUSTOMER-COURIER');
});
