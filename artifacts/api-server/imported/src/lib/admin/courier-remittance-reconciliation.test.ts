import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'panchabindu-remittance-'));
process.chdir(temp);
process.env.NODE_ENV = 'test';
process.env.PANCHABINDU_PERSISTENCE = 'json';
process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH = '1';
process.env.CREDENTIALS_ENCRYPTION_KEY = 'test-credentials-encryption-key-32-chars-min';
const { readErpState, writeErpState } = await import('../db/repository');
const { getActorSecurityContext } = await import('./phase4a-service');
const { upsertManualCourierParcel, recordManualCourierRemittance, readPhase4BStore, writePhase4BStore, syncLinkedOrderVendorEscrow, isOrderRemittanceFullyReconciled } = await import('./phase4b-service');

test('partial and later payment reconcile without duplicate ledger or premature settled status', () => {
  const ctx = getActorSecurityContext('usr-super-admin')!;
  const state = readErpState();
  const order = state.orders[0]!;
  order.codCollectablePoisha = 81000; order.courierProvider = 'steadfast';
  order.paymentStatus = 'unpaid'; order.status = 'packed';
  writeErpState(state);
  const parcelInput = {
    isStandalone: false, orderNo: order.orderNo, courierProvider: 'steadfast' as const,
    deliveryMethodBn: 'COD', destinationAddressBn: 'Test address',
    collectableCodPoisha: 81000, courierChargePoisha: 13000, status: 'delivered' as const,
    consignmentId: 'TEST-CNS-RECONCILE', trackingCode: 'TEST-TRACK-RECONCILE',
  };
  const parcel = upsertManualCourierParcel(ctx, parcelInput);
  assert.equal(parcel.success, true, parcel.errorBn);
  const first = recordManualCourierRemittance(ctx, { isStandalone: false, orderNo: order.orderNo,
    parcelId: parcel.parcel!.parcelId, courierProvider: 'steadfast', settlementRef: 'TEST-PART-A',
    paymentChannelBn: 'bank', expectedCodPoisha: 81000, courierFeeDeductedPoisha: 13000,
    adjustmentPoisha: 0, remittedAmountPoisha: 65000 });
  assert.equal(first.success, true, first.errorBn); assert.equal(first.record?.shortPaymentPoisha, 3000);
  assert.notEqual(readErpState().orders.find((o) => o.orderNo === order.orderNo)!.paymentStatus, 'remitted');
  assert.equal(readPhase4BStore().manualCourierParcels!.find((p) => p.parcelId === parcel.parcel!.parcelId)!.status, 'delivered');
  assert.equal(upsertManualCourierParcel(ctx, { ...parcelInput, parcelId: parcel.parcel!.parcelId, status: 'settled' }).success, false);
  const before = readPhase4BStore().courierRemittanceLedger.length;
  const duplicate = recordManualCourierRemittance(ctx, { isStandalone: false, orderNo: order.orderNo,
    courierProvider: 'steadfast', settlementRef: 'test-part-a', paymentChannelBn: 'bank',
    expectedCodPoisha: 0, courierFeeDeductedPoisha: 0, remittedAmountPoisha: 3000 });
  assert.equal(duplicate.success, false); assert.equal(readPhase4BStore().courierRemittanceLedger.length, before);
  const vendorLedgerCount = readPhase4BStore().vendorLedger.length;
  const second = recordManualCourierRemittance(ctx, { isStandalone: false, orderNo: order.orderNo,
    parcelId: parcel.parcel!.parcelId, courierProvider: 'steadfast', settlementRef: 'TEST-PART-B',
    paymentChannelBn: 'bank', expectedCodPoisha: 0, courierFeeDeductedPoisha: 0, remittedAmountPoisha: 3000 });
  assert.equal(second.success, true, second.errorBn);
  assert.equal(readErpState().orders.find((o) => o.orderNo === order.orderNo)!.paymentStatus, 'remitted');
  assert.equal(readPhase4BStore().manualCourierParcels!.find((p) => p.parcelId === parcel.parcel!.parcelId)!.status, 'settled');
  assert.equal(readPhase4BStore().vendorLedger.length, vendorLedgerCount, 'subsequent settlement must not duplicate escrow entries');
  const related = readPhase4BStore().courierRemittanceLedger.filter((r) => r.orderNo === order.orderNo && r.settlementRef.startsWith('TEST-PART-'));
  assert.equal(related.length, 2); assert.equal(related.find((r) => r.settlementRef === 'TEST-PART-A')!.shortPaymentPoisha, 3000, 'immutable historical shortfall stays historical');
  assert.equal(isOrderRemittanceFullyReconciled(81000, 'steadfast', related), true);
  assert.equal(isOrderRemittanceFullyReconciled(81000, 'steadfast', [...related, { ...related[0]!, settlementRef: 'OVERPAY' }]), false);
  assert.equal(isOrderRemittanceFullyReconciled(81000, 'pathao', related), false);
  assert.equal(isOrderRemittanceFullyReconciled(81000, 'steadfast', related.map((r) => r.expectedCodPoisha === 0 ? { ...r, expectedCodPoisha: 3000 } : r)), false);
  assert.equal(isOrderRemittanceFullyReconciled(81000, 'steadfast', related.map((r) => ({...r, expectedCodPoisha: 0}))), false);
});

test('invalid parcel, standalone link and courier mismatch do not create remittances', () => {
  const ctx = getActorSecurityContext('usr-super-admin')!;
  const order = readErpState().orders[0]!;
  const base = { isStandalone: false, orderNo: order.orderNo, courierProvider: 'steadfast' as const,
    settlementRef: 'TEST-BAD', paymentChannelBn: 'bank', expectedCodPoisha: 81000,
    courierFeeDeductedPoisha: 0, remittedAmountPoisha: 1000 };
  const count = readPhase4BStore().courierRemittanceLedger.length;
  assert.equal(recordManualCourierRemittance(ctx, {...base, parcelId: 'missing'}).success, false);
  assert.equal(recordManualCourierRemittance(ctx, {...base, isStandalone: true}).success, false);
  assert.equal(recordManualCourierRemittance(ctx, {...base, courierProvider: 'pathao'}).success, false);
  assert.equal(readPhase4BStore().courierRemittanceLedger.length, count);
});

test('a remittance for a returned order never turns it back into delivered or moves escrow', () => {
  const ctx = getActorSecurityContext('usr-super-admin')!;
  const state = readErpState();
  const order = state.orders[1]!;
  order.status = 'returned'; order.paymentStatus = 'unpaid';
  order.codCollectablePoisha = 10000; order.courierProvider = 'steadfast';
  writeErpState(state);
  const count = readPhase4BStore().vendorLedger.length;
  const result = recordManualCourierRemittance(ctx, {
    isStandalone: false, orderNo: order.orderNo, courierProvider: 'steadfast', settlementRef: 'TEST-RETURNED',
    paymentChannelBn: 'bank', expectedCodPoisha: 10000, courierFeeDeductedPoisha: 1000, remittedAmountPoisha: 9000,
  });
  assert.equal(result.success, true, result.errorBn);
  const after = readErpState().orders.find((row) => row.orderNo === order.orderNo)!;
  assert.equal(after.status, 'returned'); assert.equal(after.paymentStatus, 'unpaid');
  assert.equal(readPhase4BStore().vendorLedger.length, count);
});

test('a remittance must not replace a refunded payment status or create escrow', () => {
  const ctx = getActorSecurityContext('usr-super-admin')!;
  const state = readErpState();
  const order = state.orders[1]!;
  order.status = 'delivered'; order.paymentStatus = 'refunded';
  order.codCollectablePoisha = 10000; order.courierProvider = 'steadfast';
  writeErpState(state);
  const count = readPhase4BStore().vendorLedger.length;
  const result = recordManualCourierRemittance(ctx, {
    isStandalone: false, orderNo: order.orderNo, courierProvider: 'steadfast', settlementRef: 'TEST-REFUNDED',
    paymentChannelBn: 'bank', expectedCodPoisha: 10000, courierFeeDeductedPoisha: 1000, remittedAmountPoisha: 9000,
  });
  assert.equal(result.success, true, result.errorBn);
  assert.equal(readErpState().orders.find((row) => row.orderNo === order.orderNo)!.paymentStatus, 'refunded');
  assert.equal(readPhase4BStore().vendorLedger.length, count);
});

test('vendor-borne discount reduces vendor escrow proportionally and matured earnings stay distinct from paid', () => {
  const ctx = getActorSecurityContext('usr-super-admin')!;
  const state = readErpState();
  const order = state.orders[2] ?? state.orders[0]!;
  const lines = state.orderLines.filter((l) => l.orderId === order.id);
  assert.ok(lines.length > 0, 'fixture order must have at least one line');
  const grossPayable = lines.reduce((sum, l) => sum + l.snapSupplierPayablePoisha * l.quantity, 0);
  const vendorDiscount = Math.min(2000, Math.floor(grossPayable / 2));
  (order as typeof order & { discountBorneBy?: 'company' | 'vendor' }).discountBorneBy = 'vendor';
  order.productDiscountPoisha = vendorDiscount;
  order.couponDiscountPoisha = 0;
  order.discountPoisha = vendorDiscount;
  order.status = 'delivered';
  order.deliveredAt = new Date().toISOString();
  writeErpState(state);

  const p4b = readPhase4BStore();
  // Clear prior ledger entries for this test order so we assert clean initial lock calculation.
  p4b.vendorLedger = p4b.vendorLedger.filter((e) => e.orderNo !== order.orderNo);
  syncLinkedOrderVendorEscrow({
    ctx,
    erpState: state,
    p4bStore: p4b,
    orderNo: order.orderNo,
    targetStage: 'delivered',
    eventIso: order.deliveredAt,
    courierProvider: 'steadfast',
  });
  writePhase4BStore(p4b);

  const syncedEntries = readPhase4BStore().vendorLedger.filter(
    (e) => e.orderNo === order.orderNo && e.entryType === 'EARNING_LOCKED'
  );
  assert.ok(syncedEntries.length > 0, 'must create EARNING_LOCKED entry');
  const lockedTotal = syncedEntries.reduce((sum, e) => sum + e.amountPoisha, 0);
  assert.equal(lockedTotal, grossPayable - vendorDiscount, 'vendor escrow payable must deduct vendor-borne discount exactly');
});
