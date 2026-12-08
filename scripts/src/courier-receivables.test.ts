import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canSelectParcelStatus,
  courierStage,
  nextParcelDeliveredAt,
  parseRateTakaToPoisha,
  summarizeCourierOrders,
  validPoisha,
} from '../../artifacts/panchabindu/src/components/admin/courier-receivables';

test('only recorded delivered and shipped COD is included, without claiming remittance or deducting fees', () => {
  const rows = [
    { orderNo: 'A', status: 'delivered' as const, paymentStatus: 'remitted' as const, codCollectablePoisha: 10001 },
    { orderNo: 'B', status: 'shipped' as const, codCollectablePoisha: 200 },
    { orderNo: 'C', status: 'out_for_delivery' as const, codCollectablePoisha: 300 },
    { orderNo: 'D', status: 'packed' as const, codCollectablePoisha: 999999 },
    { orderNo: 'E', status: 'returned' as const, codCollectablePoisha: 999999 },
  ];
  const before = structuredClone(rows);
  assert.deepEqual(summarizeCourierOrders(rows), { delivered: 10001, transit: 500, deliveredCount: 1, transitCount: 2 });
  assert.deepEqual(rows, before);
  assert.equal(courierStage('return_initiated'), 'excluded');
});

test('missing, invalid, overflow and duplicate data fail closed instead of inventing totals', () => {
  for (const value of [undefined, -1, NaN, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(validPoisha(value), false);
    assert.equal(summarizeCourierOrders([{ orderNo: 'A', status: 'delivered', codCollectablePoisha: value }]).delivered, null);
  }
  assert.equal(summarizeCourierOrders([{ status: 'shipped', codCollectablePoisha: 100 }]).transit, null);
  const duplicate = [{ orderNo: 'A', status: 'delivered' as const, codCollectablePoisha: 1 }, { orderNo: 'a', status: 'delivered' as const, codCollectablePoisha: 1 }];
  assert.equal(summarizeCourierOrders(duplicate.slice(0, 1), duplicate).delivered, null);
  assert.equal(summarizeCourierOrders([{ orderNo: 'A', status: 'delivered', codCollectablePoisha: Number.MAX_SAFE_INTEGER }, { orderNo: 'B', status: 'delivered', codCollectablePoisha: 1 }]).delivered, null);
  assert.deepEqual(summarizeCourierOrders([]), { delivered: 0, transit: 0, deliveredCount: 0, transitCount: 0 });
});

test('reverting a delivered parcel clears the stale delivery timestamp', () => {
  const delivered = '2026-01-01T00:00:00.000Z';
  assert.equal(nextParcelDeliveredAt(delivered, 'in_transit'), null);
  assert.equal(nextParcelDeliveredAt(delivered, 'returned'), null);
  assert.equal(nextParcelDeliveredAt(delivered, 'dispatched'), null);
  assert.equal(nextParcelDeliveredAt(delivered, 'delivered'), delivered);
  const stamped = nextParcelDeliveredAt(null, 'settled');
  assert.ok(typeof stamped === 'string' && Number.isFinite(Date.parse(stamped)));
});

test('manual parcel entry never newly declares a settled parcel', () => {
  assert.equal(canSelectParcelStatus('settled', 'settled'), true);
  assert.equal(canSelectParcelStatus('settled', 'delivered'), false);
  for (const option of ['dispatched', 'in_transit', 'delivered', 'returned'] as const) {
    assert.equal(canSelectParcelStatus(option, 'dispatched'), true);
  }
});

test('district rate input parses to whole poisha and rejects blank or negative values', () => {
  assert.equal(parseRateTakaToPoisha('60'), 6000);
  assert.equal(parseRateTakaToPoisha(' 20.5 '), 2050);
  assert.equal(parseRateTakaToPoisha('0'), 0);
  for (const bad of ['', '   ', '-1', 'abc', 'NaN', 'Infinity']) {
    assert.equal(parseRateTakaToPoisha(bad), null);
  }
});
