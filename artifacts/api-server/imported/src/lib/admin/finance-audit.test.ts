import assert from 'node:assert/strict';
import test from 'node:test';
import { getActorSecurityContext } from './phase4a-service';
import { readErpState, writeErpState } from '../db/repository';
import { readPhase4BStore, writePhase4BStore } from './phase4b-service';
import {
  addExpenseOrAdSpendEntry,
  computeFinancialMoneyMapAndPnl,
  updateSiteBrandingAndThresholds,
  upsertPromoCodeRule,
} from './phase4c-service';
import { computeExecutiveAccountingSummary, executeCustomerRefundWorkflow, resolveCustomerRefundRequest, readPhase7Store, writePhase7Store } from './phase7-service';

const owner = () => getActorSecurityContext('usr-super-admin')!;

test('Executive accounting reconciles to delivered-order P&L, not mutable catalog sales counters', () => {
  const pnl = computeFinancialMoneyMapAndPnl(owner())!;
  const summary = computeExecutiveAccountingSummary(owner())!;
  assert.equal(summary.totalDeliveredGrossRevenuePoisha, pnl.deliveredGrossSalesPoisha);
  assert.equal(summary.grossPlatformCommissionEarnedPoisha,
    pnl.deliveredGrossSalesPoisha! - pnl.totalSupplierPayablePoisha!);
  assert.equal(summary.totalCourierUnsettledReceivablePoisha, pnl.courierDeliveredUnsettledCodPoisha);
  const erp = readErpState();
  const original = structuredClone(erp);
  try {
    erp.products[0]!.totalSoldCount += 100;
    erp.products[0]!.variants[0]!.salePricePoisha += 12345;
    writeErpState(erp);
    assert.deepEqual(computeExecutiveAccountingSummary(owner()), summary);
  } finally { writeErpState(original); }
});

test('executive accounting is Super Admin only, even for direct service calls', () => {
  assert.equal(computeExecutiveAccountingSummary(getActorSecurityContext('usr-marketing-01')!), null);
});

test('positive delivered commission, discounts and half-up VAT reconcile without shipping or catalog inflation', () => {
  const original = structuredClone(readErpState());
  try {
    const erp = structuredClone(original);
    erp.orders = [erp.orders[0]!];
    Object.assign(erp.orders[0]!, { status: 'delivered', subtotalPoisha: 10001,
      snapTotalSupplierPayablePoisha: 7001, discountPoisha: 10, deliveryChargePoisha: 1000,
      totalPayablePoisha: 10991 });
    writeErpState(erp);
    const summary = computeExecutiveAccountingSummary(owner())!;
    const pnl = computeFinancialMoneyMapAndPnl(owner())!;
    assert.equal(summary.totalDeliveredGrossRevenuePoisha, 10001);
    assert.equal(summary.grossPlatformCommissionEarnedPoisha, 3000);
    assert.equal(summary.totalPromoAndFlashSubsidyPoisha, 10);
    assert.equal(summary.estimatedVatOnMarginPoisha, 150); // 149.5 rounds half-up
    assert.equal(summary.netRetainedPlatformProfitPoisha, pnl.autoNetProfitPoisha! - 150);
  } finally { writeErpState(original); }
});

test('negative commission remains a loss while estimated VAT cannot be negative', () => {
  const original = structuredClone(readErpState());
  try {
    const erp = structuredClone(original);
    erp.orders = [erp.orders[0]!];
    Object.assign(erp.orders[0]!, {
      status: 'delivered', subtotalPoisha: 10000, snapTotalSupplierPayablePoisha: 15000,
      discountPoisha: 1000,
    });
    writeErpState(erp);
    const pnl = computeFinancialMoneyMapAndPnl(owner())!;
    const summary = computeExecutiveAccountingSummary(owner())!;
    assert.equal(summary.grossPlatformCommissionEarnedPoisha, -5000);
    assert.equal(summary.estimatedVatOnMarginPoisha, 0);
    assert.equal(summary.netRetainedPlatformProfitPoisha, pnl.autoNetProfitPoisha);
  } finally { writeErpState(original); }
});

test('promo status update preserves original vendor eligibility and expiry', () => {
  const original = structuredClone(readErpState());
  try {
    const erp = structuredClone(original);
    erp.promoCodes.unshift({ code: 'AUDIT-SCOPED', discountType: 'fixed_poisha', discountValue: 1000,
      minOrderSubtotalPoisha: 10000, maxDiscountPoisha: 2000, allowedVendorIds: ['vendor-a', 'vendor-b'],
      isActive: true, expiresAt: '2025-01-01T00:00:00.000Z' });
    writeErpState(erp);
    const result = upsertPromoCodeRule(owner(), { code: 'AUDIT-SCOPED', titleBn: 'fixture',
      discountType: 'fixed_poisha', discountValue: 1000, minOrderAmountPoisha: 10000,
      maxDiscountCapPoisha: 2000, vendorIdScope: null, isActive: false });
    assert.equal(result.success, true);
    assert.deepEqual(result.promo?.allowedVendorIds, ['vendor-a', 'vendor-b']);
    assert.equal(result.promo?.expiresAt, '2025-01-01T00:00:00.000Z');
  } finally { writeErpState(original); }
});

test('expense service rejects malformed calendar dates and unsafe or fractional Poisha', () => {
  const base = { category: 'ad_spend' as const, sourceChannel: 'facebook' as const,
    campaignName: 'Fixture', amountPoisha: 100, expenseDate: '2026-12-13', isRecurring: false, noteBn: 'Fixture' };
  for (const patch of [{ expenseDate: '2026-02-30' }, { expenseDate: 'not-a-date' },
    { amountPoisha: Number.NaN }, { amountPoisha: 100.5 }, { amountPoisha: Number.MAX_SAFE_INTEGER + 1 }]) {
    assert.equal(addExpenseOrAdSpendEntry(owner(), { ...base, ...patch }).success, false, JSON.stringify(patch));
  }
});

test('refunds enforce collected funds, unique references, cumulative limits, and partial status', () => {
  const original = structuredClone(readErpState());
  const originalRefunds = structuredClone(readPhase7Store());
  const originalCourier = structuredClone(readPhase4BStore());
  try {
    const erp = structuredClone(original);
    const order = erp.orders[0]!;
    Object.assign(order, { status: 'confirmed', paymentStatus: 'partial_verified',
      totalPayablePoisha: 10000, advancePaidPoisha: 5000, codCollectablePoisha: 5000 });
    writeErpState(erp);
    const courier = structuredClone(originalCourier);
    courier.courierRemittanceLedger = [];
    writePhase4BStore(courier);
    const store = structuredClone(originalRefunds);
    store.customerRefunds = [];
    writePhase7Store(store);
    const base = { orderNo: order.orderNo, refundChannel: 'bkash_manual' as const,
      refundAmountPoisha: 1000, refundTrxId: 'AUDIT-REFUND-01', reasonBn: 'Fixture refund' };
    assert.equal(executeCustomerRefundWorkflow(owner(), { ...base, refundAmountPoisha: 5001 }).success, false);
    assert.equal(executeCustomerRefundWorkflow(owner(), { ...base, vendorClawbackPoisha: 1 }).success, false);
    assert.equal(executeCustomerRefundWorkflow(owner(), base).success, true);
    assert.equal(readErpState().orders[0]!.paymentStatus, 'partial_verified');
    assert.equal(executeCustomerRefundWorkflow(owner(), { ...base, refundTrxId: ' audit-refund-01 ' }).success, false);
    assert.equal(executeCustomerRefundWorkflow(owner(), { ...base, refundAmountPoisha: 4001, refundTrxId: 'AUDIT-REFUND-02' }).success, false);
    assert.equal(executeCustomerRefundWorkflow(owner(), { ...base, refundAmountPoisha: 4000, refundTrxId: 'AUDIT-REFUND-03' }).success, true);
    assert.equal(readErpState().orders[0]!.paymentStatus, 'refunded');
    assert.equal(readPhase7Store().customerRefunds.length, 2);
  } finally {
    writeErpState(original);
    writePhase7Store(originalRefunds);
    writePhase4BStore(originalCourier);
  }
});

test('pending refund approval revalidates receipts without changing a rejected decision into payment', () => {
  const erpBefore = structuredClone(readErpState());
  const before = structuredClone(readPhase7Store());
  try {
    const erp = structuredClone(erpBefore);
    const order = erp.orders[0]!;
    Object.assign(order, { status: 'confirmed', paymentStatus: 'partial_verified',
      totalPayablePoisha: 10000, advancePaidPoisha: 5000, codCollectablePoisha: 5000 });
    writeErpState(erp);
    const store = structuredClone(before);
    store.customerRefunds = [];
    writePhase7Store(store);
    const pending = executeCustomerRefundWorkflow(getActorSecurityContext('usr-marketing-01')!, {
      orderNo: order.orderNo, refundChannel: 'bank_transfer', refundAmountPoisha: 1000,
      refundTrxId: 'PENDING-AUDIT-001', reasonBn: 'Fixture pending refund',
    });
    assert.equal(pending.refund?.status, 'pending_approval');
    const reduced = readErpState();
    reduced.orders[0]!.advancePaidPoisha = 500;
    writeErpState(reduced);
    const blocked = resolveCustomerRefundRequest(owner(), { refundId: pending.refund!.refundId, decision: 'approve' });
    assert.equal(blocked.success, false);
    assert.equal(readPhase7Store().customerRefunds[0]!.status, 'pending_approval');
    writeErpState(erp);
    assert.equal(resolveCustomerRefundRequest(owner(), { refundId: pending.refund!.refundId, decision: 'approve' }).success, true);
    assert.equal(readErpState().orders[0]!.paymentStatus, 'partial_verified');
    assert.equal(resolveCustomerRefundRequest(owner(), { refundId: pending.refund!.refundId, decision: 'approve' }).success, false);
  } finally { writeErpState(erpBefore); writePhase7Store(before); }
});

test('Site Settings vatOnMarginBps validates 0..2500 bp and drives executive VAT calculation', () => {
  const original = structuredClone(readErpState());
  try {
    const erp = structuredClone(original);
    erp.orders = [erp.orders[0]!];
    Object.assign(erp.orders[0]!, {
      status: 'delivered',
      subtotalPoisha: 20_000,
      snapTotalSupplierPayablePoisha: 10_000,
      discountPoisha: 0,
    });
    writeErpState(erp);

    assert.equal(updateSiteBrandingAndThresholds(owner(), { vatOnMarginBps: -1 }).success, false);
    assert.equal(updateSiteBrandingAndThresholds(owner(), { vatOnMarginBps: 2501 }).success, false);
    assert.equal(updateSiteBrandingAndThresholds(owner(), { vatOnMarginBps: 500.5 }).success, false);

    const updated = updateSiteBrandingAndThresholds(owner(), { vatOnMarginBps: 750 });
    assert.equal(updated.success, true);
    assert.equal(updated.siteSettings?.vatOnMarginBps, 750);

    const summary750 = computeExecutiveAccountingSummary(owner())!;
    assert.equal(summary750.vatOnMarginBps, 750);
    // 7.5% of 10,000 poisha margin = 750 poisha
    assert.equal(summary750.estimatedVatOnMarginPoisha, 750);

    const updatedZero = updateSiteBrandingAndThresholds(owner(), { vatOnMarginBps: 0 });
    assert.equal(updatedZero.success, true);
    const summaryZero = computeExecutiveAccountingSummary(owner())!;
    assert.equal(summaryZero.vatOnMarginBps, 0);
    assert.equal(summaryZero.estimatedVatOnMarginPoisha, 0);
  } finally {
    writeErpState(original);
  }
});

test('upsertPromoCodeRule validates YYYY-MM-DD/ISO expiry, clears on null, and rejects invalid dates', () => {
  const original = structuredClone(readErpState());
  try {
    const bad = upsertPromoCodeRule(owner(), {
      code: 'EXP-BAD',
      titleBn: 'Bad expiry',
      discountType: 'fixed_poisha',
      discountValue: 500,
      minOrderAmountPoisha: 1000,
      maxDiscountCapPoisha: null,
      vendorIdScope: null,
      isActive: true,
      expiresAt: '2026-02-30',
    });
    assert.equal(bad.success, false);

    const created = upsertPromoCodeRule(owner(), {
      code: 'EXP-DHAKA',
      titleBn: 'Valid expiry',
      discountType: 'fixed_poisha',
      discountValue: 500,
      minOrderAmountPoisha: 1000,
      maxDiscountCapPoisha: null,
      vendorIdScope: null,
      isActive: true,
      expiresAt: '2027-06-15',
    });
    assert.equal(created.success, true);
    assert.equal(created.promo?.expiresAt, '2027-06-15T17:59:59.999Z');

    // Toggle without passing expiresAt preserves it
    const toggled = upsertPromoCodeRule(owner(), {
      code: 'EXP-DHAKA',
      titleBn: 'Toggle',
      discountType: 'fixed_poisha',
      discountValue: 500,
      minOrderAmountPoisha: 1000,
      maxDiscountCapPoisha: null,
      vendorIdScope: null,
      isActive: false,
    });
    assert.equal(toggled.success, true);
    assert.equal(toggled.promo?.expiresAt, '2027-06-15T17:59:59.999Z');

    // Explicit null clears expiresAt
    const cleared = upsertPromoCodeRule(owner(), {
      code: 'EXP-DHAKA',
      titleBn: 'Cleared',
      discountType: 'fixed_poisha',
      discountValue: 500,
      minOrderAmountPoisha: 1000,
      maxDiscountCapPoisha: null,
      vendorIdScope: null,
      isActive: true,
      expiresAt: null,
    });
    assert.equal(cleared.success, true);
    assert.equal(cleared.promo?.expiresAt, null);
  } finally {
    writeErpState(original);
  }
});