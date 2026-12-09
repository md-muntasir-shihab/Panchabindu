import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertBatchDate,
  assertSafeOrderNo,
  buildPbDocumentName,
  buildPbBatchName,
  dhakaBatchDate,
} from './naming';

test('document names follow the PB convention for every copy type', () => {
  assert.equal(
    buildPbDocumentName('261106-0014', '20261208', 'full'),
    'PB_20261208_ORDER-261106-0014_FULL.pdf',
  );
  assert.equal(
    buildPbDocumentName('261106-0014', '20261208', 'customer'),
    'PB_20261208_ORDER-261106-0014_CUSTOMER.pdf',
  );
  assert.equal(
    buildPbDocumentName('261106-0014', '20261208', 'full', 2),
    'PB_20261208_ORDER-261106-0014_REPRINT-02.pdf',
  );
  assert.equal(buildPbBatchName('20261208'), 'PB_ORDERS_20261208_BATCH-001.pdf');
  assert.equal(buildPbBatchName('20261208', 12), 'PB_ORDERS_20261208_BATCH-012.pdf');
});

test('file names never contain customer data and reject path-like order numbers', () => {
  assert.throws(() => buildPbDocumentName('../etc/passwd', '20261208', 'full'));
  assert.throws(() => buildPbDocumentName('ORD 1', '20261208', 'full'));
  assert.throws(() => assertSafeOrderNo(''));
  assert.throws(() => buildPbBatchName('20261208', 0));
  assert.throws(() => buildPbBatchName('20261208', 1000));
  assert.throws(() => buildPbDocumentName('ORD-1', '20261208', 'full', 1));
});

test('batch dates are validated against the real calendar', () => {
  assert.equal(assertBatchDate('20261208'), '20261208');
  assert.throws(() => assertBatchDate('20260230'));
  assert.throws(() => assertBatchDate('2026-12-08'));
});

test('dhakaBatchDate returns an eight digit day', () => {
  assert.match(dhakaBatchDate(new Date('2026-12-08T20:00:00Z')), /^\d{8}$/);
});
