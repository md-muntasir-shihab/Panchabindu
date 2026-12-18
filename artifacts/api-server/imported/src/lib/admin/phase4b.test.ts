// src/lib/admin/phase4b.test.ts
// Automated Unit Tests for Phase 4B:
//   - Case 1: A4 3-Part Print Slip DTO Customer-Safety (Zero vendor/cost leak on Part 1 & Part 2, reprint counter warning, and Part 3 cost hiding for Packaging Manager)
//   - Case 2: Pickup Batch Creation, Handover Manifest & 1-Click Shipped Transition
//   - Case 3: Courier 360 Remittance Settlement, Short-Payment Detector, Aging Buckets & Automatic Pending -> Locked Escrow Promotion
//   - Case 4: Four-Way Return Engine (Warehouse Fault, Supplier Defect Clawback, Customer Intact Restock, Courier Negligence Claim)
//   - Case 5: Payout Request Hold Protection, Approval/Rejection/Mark-Paid Flow, 15-Question Onboarding & Contract Closure Audit Guard

import test from 'node:test';
import assert from 'node:assert/strict';
import { getActorSecurityContext } from './phase4a-service';
import { readErpState, writeErpState } from '../db/repository';
import {
  auditAndCloseVendorContract,
  autoRecordOrderDeliveredOrReturned,
  buildLockedUnlockSchedule,
  computeCourier360Summary,
  confirmBatchHandoverShipped,
  createPickupBatchAndManifest,
  generateOrderPrintSlips,
  getVendorEscrowOverviewForActor,
  processFourWayOrderReturn,
  readPhase4BStore,
  recordCourierRemittanceSettlement,
  requestVendorPayout,
  resolveVendorPayoutRequest,
  submitVendorOnboarding15Q,
  syncAllCourierTrackingStatuses,
  VENDOR_ONBOARDING_15_QUESTIONS,
  writePhase4BStore,
} from './phase4b-service';

test('print slip uses configured sender and only the selected postal service', () => {
  const original = readErpState();
  const state = structuredClone(original);
  const order = state.orders.find((item) => item.orderNo === 'ORD-261106-0001')!;
  state.siteSettings.courierSenderAddressBn = '';
  state.siteSettings.courierSenderPostCode = '';
  if (state.siteSettings.aboutContactPage) state.siteSettings.aboutContactPage.warehouseAddressBn = '';
  order.courierProvider = 'steadfast';
  order.bdPostServiceType = 'VPP_PARCEL';
  order.specialInstruction = 'আগে ফোন করুন';
  order.customerNote = 'উপহার হিসেবে প্যাক করুন';
  try {
    writeErpState(state);
    const actor = getActorSecurityContext('usr-super-admin')!;
    const slip = generateOrderPrintSlips(actor, { orderNos: [order.orderNo] }).slips[0]!.customerAndCourierPart;
    assert.equal(slip.senderAddressBn, '');
    assert.equal(slip.senderPostCode, '');
    assert.equal(slip.bdPostServiceType, undefined);
    assert.equal(slip.specialInstruction, 'আগে ফোন করুন\nউপহার হিসেবে প্যাক করুন');
    assert.equal(slip.divisionNameBn, 'ঢাকা');
    assert.equal(slip.bdPostDeclaredValuePoisha, undefined);
    order.courierProvider = 'bd_post';
    writeErpState(state);
    const postal = generateOrderPrintSlips(actor, { orderNos: [order.orderNo] }).slips[0]!.customerAndCourierPart;
    assert.equal(postal.bdPostServiceType, 'VPP_PARCEL');
  } finally {
    writeErpState(original);
  }
});

test('Phase 4B Case 1: A4 3-Part Print Slip DTO Customer-Safety & Role Cost Hiding', () => {
  const adminCtx = getActorSecurityContext('usr-super-admin')!;
  const pkgCtx = getActorSecurityContext('usr-packaging-01')!;

  // Loading and refreshing previews must not change the print counter.
  const preview1 = generateOrderPrintSlips(adminCtx, { orderNos: ['ORD-261106-0001'] });
  const preview2 = generateOrderPrintSlips(adminCtx, { orderNos: ['ORD-261106-0001'] });
  assert.equal(preview2.slips[0]!.printCount, preview1.slips[0]!.printCount);

  // 1. First print request by Super Admin
  const firstPrint = generateOrderPrintSlips(adminCtx, {
    orderNos: ['ORD-261106-0001'],
    sortBy: 'order_no',
    recordPrint: true,
  });
  assert.equal(firstPrint.success, true);
  assert.equal(firstPrint.slips.length, 1);
  assert.equal(firstPrint.slips[0]!.printCount, preview1.slips[0]!.printCount + 1);
  assert.ok(firstPrint.slips[0]!.lastPrintedAt);
  assert.equal(firstPrint.slips[0]!.lastPrintedBy, adminCtx.username);

  const slip = firstPrint.slips[0]!;
  // Verify Part 1 & Part 2 (customerAndCourierPart) have ZERO vendor identity, vendor SKU, buying cost, or staff notes
  const customerJson = JSON.stringify(slip.customerAndCourierPart);
  assert.equal(customerJson.includes('VND-001'), false);
  assert.equal(customerJson.includes('রূপগঞ্জ উইভার্স'), false);
  assert.equal(customerJson.includes('internalVendorSku'), false);
  assert.equal(customerJson.includes('snapSupplierCostPoisha'), false);
  assert.equal(customerJson.includes('internalStaffNote'), false);
  assert.ok(slip.customerAndCourierPart.senderBrandNameBn.length > 0);

  // Super Admin sees buying cost, supplier profit, supplier payable, platform margin, and full accountingSummary on Internal Part 3
  assert.ok(slip.internalPart3);
  assert.equal(
    typeof slip.internalPart3.lines[0]?.snapSupplierCostPoisha,
    'number'
  );
  assert.equal(
    typeof slip.internalPart3.lines[0]?.snapSupplierProfitPoisha,
    'number'
  );
  assert.equal(
    typeof slip.internalPart3.lines[0]?.snapSupplierPayablePoisha,
    'number'
  );
  assert.ok(slip.internalPart3.accountingSummary);
  assert.ok(
    slip.internalPart3.accountingSummary.vendorSplitBreakdown.length >= 1
  );
  assert.equal(
    slip.internalPart3.accountingSummary.totalSupplierCostPoisha +
      slip.internalPart3.accountingSummary.totalSupplierProfitPoisha,
    slip.internalPart3.accountingSummary.totalSupplierPayableEscrowPoisha
  );

  // 2. Second print by Packaging Manager -> allowed for Parts 1 & 2, triggers Reprint Warning, and strictly omits Part 3 (null)
  const staffPrint = generateOrderPrintSlips(pkgCtx, {
    orderNos: ['ORD-261106-0001'],
    sortBy: 'vendor',
    recordPrint: true,
  });
  assert.equal(staffPrint.success, true);
  assert.equal(staffPrint.slips.length, 1);
  const pkgSlip = staffPrint.slips[0]!;
  assert.equal(pkgSlip.isReprintWarning, true);
  assert.equal(pkgSlip.internalPart3, null);
  assert.equal(pkgSlip.lastPrintedBy, pkgCtx.username);
  const staffJson = JSON.stringify(pkgSlip);
  assert.equal(staffJson.includes('VND-001'), false);
  assert.equal(staffJson.includes('snapSupplierCostPoisha'), false);
  assert.equal(staffJson.includes('accountingSummary'), false);
  assert.equal(staffJson.includes('internalStaffNote'), false);

  // 3. Marketing Manager (no print_engine:create) & Vendor remain denied
  const mktCtx = getActorSecurityContext('usr-marketing-01')!;
  const mktPrint = generateOrderPrintSlips(mktCtx, { orderNos: ['ORD-261106-0001'] });
  assert.equal(mktPrint.success, false);
  assert.deepEqual(mktPrint.slips, []);

  const vendorCtx = getActorSecurityContext('usr-vendor-001')!;
  const vendorPrint = generateOrderPrintSlips(vendorCtx, {
    orderNos: ['ORD-261106-0001'],
  });
  assert.equal(vendorPrint.success, false);
  assert.deepEqual(vendorPrint.slips, []);
});

test('Print Slip DTO sanitizes unsafe product imageUrl schemes cleanly', () => {
  const adminCtx = getActorSecurityContext('usr-super-admin')!;
  const originalState = readErpState();
  const mutatedState = structuredClone(originalState);
  const order = mutatedState.orders.find((o) => o.orderNo === 'ORD-261106-0001')!;
  const line = mutatedState.orderLines.find((l) => l.orderId === order.id)!;
  const prod = mutatedState.products.find((p) => p.productId === line.productId)!;
  const variant = prod.variants.find((v) => v.variantId === line.variantId);
  try {
    if (variant) variant.imageUrl = 'javascript:alert(1)';
    prod.images[0] = 'https://user:pass@evil.example/logo.png';
    writeErpState(mutatedState);
    const res = generateOrderPrintSlips(adminCtx, { orderNos: ['ORD-261106-0001'] });
    assert.equal(res.success, true);
    assert.equal(res.slips[0]!.customerAndCourierPart.items[0]!.imageUrl, '');
  } finally {
    writeErpState(originalState);
  }
});

test('legacy courier and return operations fail closed without mutating orders or ledgers', () => {
  const admin = getActorSecurityContext('usr-super-admin')!;
  const orders = structuredClone(readErpState());
  const store = structuredClone(readPhase4BStore());
  for (let i = 0; i < 2; i++) {
    assert.equal(createPickupBatchAndManifest(admin, { courierProvider: 'steadfast', orderNos: ['ORD-261106-0001'] }).success, false);
    assert.equal(confirmBatchHandoverShipped(admin, { batchId: 'unknown', riderName: 'Rider', riderPhone: '01700000000' }).success, false);
    for (const amount of [0, 234000, 999999]) {
      assert.equal(recordCourierRemittanceSettlement(admin, { settlementRef: 'same-ref', courierProvider: 'steadfast', items: [{ orderNo: 'ORD-261106-0001', courierFeeDeductedPoisha: 6000, remittedAmountPoisha: amount }] }).success, false);
    }
    for (const faultType of ['SUPPLIER_DEFECT', 'COURIER_NEGLIGENCE', 'CUSTOMER_INTACT', 'WAREHOUSE_FAULT'] as const) {
      assert.equal(processFourWayOrderReturn(admin, { orderNo: 'ORD-261106-0002', faultType, proofUrl: 'https://example.com/proof', noteBn: 'test' }).success, false);
    }
    assert.equal(autoRecordOrderDeliveredOrReturned(admin, 'ORD-261106-0002', 'delivered').success, false);
    assert.equal(autoRecordOrderDeliveredOrReturned(admin, 'ORD-261106-0002', 'returned').success, false);
  }
  assert.deepEqual(readErpState(), orders);
  assert.deepEqual(readPhase4BStore(), store);
});

test('Phase 4B Case 5: Payout Hold Protection, Approval/Paid Flow, 15Q Onboarding & Contract Closure Guard', () => {
  const adminCtx = getActorSecurityContext('usr-super-admin')!;
  const vendorCtx = getActorSecurityContext('usr-vendor-001')!;

  // Ensure VND-001 has at least 100,000 poisha available across repeated test runs
  const p4b = readPhase4BStore();
  p4b.vendorLedger.unshift({
    id: `vled-test-mat-${Date.now()}`,
    vendorId: '00000000-0000-4000-8000-000000000901',
    vendorCode: 'VND-001',
    orderItemId: 'test-item-mat',
    orderNo: 'ORD-261106-0001',
    entryType: 'EARNING_MATURED',
    escrowBucket: 'available',
    amountPoisha: 150000,
    deliveredAt: '2026-10-20T10:00:00.000Z',
    maturesAt: '2026-10-27T10:00:00.000Z',
    descriptionBn: 'টেস্ট ম্যাচুরিটি ক্রেডিট',
    recordedByUsername: 'admin',
    createdAt: new Date().toISOString(),
  });
  writePhase4BStore(p4b);

  // 1. Vendor checks available balance and requests a 1,000 BDT (100000 poisha) payout
  const beforeEscrow = getVendorEscrowOverviewForActor(vendorCtx);
  const beforeAvail = beforeEscrow.vendors[0]!.balance.withdrawablePoisha;
  assert.ok(beforeAvail >= 100000);

  const reqRes = requestVendorPayout(vendorCtx, {
    vendorId: '00000000-0000-4000-8000-000000000901',
    requestedAmountPoisha: 100000,
  });
  assert.equal(reqRes.success, true);
  assert.ok(reqRes.payout);

  // Immediately after request, withdrawable balance is reduced by 100000 poisha (PAYOUT_HOLD protection)
  const afterHoldEscrow = getVendorEscrowOverviewForActor(vendorCtx);
  const afterHoldAvail = afterHoldEscrow.vendors[0]!.balance.withdrawablePoisha;
  assert.equal(afterHoldAvail, beforeAvail - 100000);

  // 2. Super Admin first approves, then marks the payout paid with TrxID.
  const approvedRes = resolveVendorPayoutRequest(adminCtx, {
    payoutId: reqRes.payout.payoutId,
    decision: 'approve',
  });
  assert.equal(approvedRes.success, true);
  const paidRes = resolveVendorPayoutRequest(adminCtx, {
    payoutId: reqRes.payout.payoutId,
    decision: 'mark_paid',
    paymentTrxId: 'BKASH-PAID-998877',
  });
  assert.equal(paidRes.success, true);
  assert.equal(paidRes.payout?.status, 'paid');

  // 3. Contract Closure Audit Guard blocks closing VND-001 because active stock & balance > 0
  const closureAudit = auditAndCloseVendorContract(
    adminCtx,
    '00000000-0000-4000-8000-000000000901'
  );
  assert.equal(closureAudit.canClose, false);
  assert.equal(closureAudit.closed, false);

  // 4. 15-Question Onboarding creates a new vendor with 0 balance & 0 stock, which CAN pass closure audit
  const answers15 = Object.fromEntries(
    VENDOR_ONBOARDING_15_QUESTIONS.map((q) => [q.key, q.placeholderBn])
  );
  const onboarded = submitVendorOnboarding15Q(adminCtx, {
    businessNameBn: 'সিলেট কেইন ক্রাফটস',
    ownerNameBn: 'তাহমিদ চৌধুরী',
    contactPhone: '01799001122',
    escrowHoldDaysOverride: 7,
    payoutMethodBn: 'বিকাশ মার্চেন্ট',
    payoutAccountNo: '01799001122',
    answers15,
  });
  assert.equal(onboarded.success, true);
  assert.ok(onboarded.vendor);

  const cleanClosure = auditAndCloseVendorContract(
    adminCtx,
    onboarded.vendor.vendorId
  );
  assert.equal(cleanClosure.canClose, true);
  assert.equal(cleanClosure.closed, true);
});

test('tracking sync fails closed; manual delivery recording remains separately tested', () => {
  const adminCtx = getActorSecurityContext('usr-super-admin')!;

  // No provider adapter is active; even direct callers cannot simulate tracking.
  const before = structuredClone(readPhase4BStore().courierRemittanceLedger);
  const ordersBefore = structuredClone(readErpState().orders);
  const syncRes = syncAllCourierTrackingStatuses(adminCtx);
  assert.deepEqual(readPhase4BStore().courierRemittanceLedger, before);
  assert.deepEqual(readErpState().orders, ordersBefore);
  assert.equal(syncRes.success, false);
  assert.equal(syncRes.syncedCount, 0);
  assert.equal(syncRes.updatedCount, 0);

  const autoRes = autoRecordOrderDeliveredOrReturned(adminCtx, 'ORD-261106-0002', 'delivered');
  assert.equal(autoRes.success, false);
  assert.deepEqual(readPhase4BStore().courierRemittanceLedger, before);
  assert.deepEqual(readErpState().orders, ordersBefore);
});



test('courier credential presence does not claim a live connection', () => {
  const old = process.env.STEADFAST_API_KEY;
  try {
    process.env.STEADFAST_API_KEY = 'fixture-not-a-credential';
    const row = computeCourier360Summary().find(item => item.provider === 'steadfast')!;
    assert.equal(row.apiConnected, false);
    assert.match(row.connectionStatusBadgeBn, /Not integrated/);
  } finally { if (old === undefined) delete process.env.STEADFAST_API_KEY; else process.env.STEADFAST_API_KEY = old; }
});

test('locked unlock schedule groups by maturity date, nets adjustments, and skips promoted sources', () => {
  const nowIso = '2026-12-18T00:00:00.000Z';
  const entry = (over: Record<string, unknown>) => ({
    vendorId: '00000000-0000-4000-8000-000000000901',
    vendorCode: 'VND-001',
    orderItemId: null,
    deliveredAt: '2026-12-01T10:00:00.000Z',
    descriptionBn: 'schedule test',
    recordedByUsername: 'admin',
    createdAt: nowIso,
    ...over,
  }) as never;

  const summary = buildLockedUnlockSchedule([
    // Past maturity -> matured (unlockable now), 0 days left.
    entry({ id: 'e1', orderNo: 'ORD-A', entryType: 'EARNING_LOCKED', escrowBucket: 'locked', amountPoisha: 50000, maturesAt: '2026-12-10T10:00:00.000Z' }),
    // Future maturity (7d10h away -> 8 days remaining), netted by a locked adjustment.
    entry({ id: 'e2', orderNo: 'ORD-B', entryType: 'EARNING_LOCKED', escrowBucket: 'locked', amountPoisha: 80000, maturesAt: '2026-12-25T10:00:00.000Z' }),
    entry({ id: 'e2-adj', orderNo: 'ORD-B', entryType: 'MANUAL_ADJUSTMENT', escrowBucket: 'locked', amountPoisha: -30000, maturesAt: null }),
    // Same maturity timestamp as ORD-B -> grouped into one schedule row.
    entry({ id: 'e3', orderNo: 'ORD-C', entryType: 'EARNING_LOCKED', escrowBucket: 'locked', amountPoisha: 40000, maturesAt: '2026-12-25T10:00:00.000Z' }),
    // Already promoted (vle-mat pair exists) -> excluded even though its date passed.
    entry({ id: 'e4', orderNo: 'ORD-D', entryType: 'EARNING_LOCKED', escrowBucket: 'locked', amountPoisha: 60000, maturesAt: '2026-12-01T10:00:00.000Z' }),
    entry({ id: 'vle-mat-e4', orderNo: 'ORD-D', entryType: 'EARNING_MATURED', escrowBucket: 'available', amountPoisha: 60000, maturesAt: '2026-12-08T10:00:00.000Z' }),
    entry({ id: 'vle-mat-offset-e4', orderNo: 'ORD-D', entryType: 'MANUAL_ADJUSTMENT', escrowBucket: 'locked', amountPoisha: -60000, maturesAt: '2026-12-08T10:00:00.000Z' }),
    // Pending bucket never appears in the locked schedule.
    entry({ id: 'e5', orderNo: 'ORD-E', entryType: 'EARNING_LOCKED', escrowBucket: 'pending', amountPoisha: 99999, maturesAt: null }),
  ], nowIso);

  assert.equal(summary.schedule.length, 2);
  assert.equal(summary.schedule[0]!.maturesAt, '2026-12-10T10:00:00.000Z');
  assert.equal(summary.schedule[0]!.amountPoisha, 50000);
  assert.equal(summary.schedule[0]!.isMatured, true);
  assert.equal(summary.schedule[0]!.unlockInDays, 0);
  assert.equal(summary.schedule[1]!.maturesAt, '2026-12-25T10:00:00.000Z');
  assert.equal(summary.schedule[1]!.amountPoisha, 90000);
  assert.equal(summary.schedule[1]!.isMatured, false);
  assert.equal(summary.schedule[1]!.unlockInDays, 8);
  assert.deepEqual(summary.schedule[1]!.orderNos, ['ORD-B', 'ORD-C']);
  assert.equal(summary.maturedLockedPoisha, 50000);
  assert.equal(summary.nextUnlockAt, '2026-12-25T10:00:00.000Z');

  // The actor overview carries the same summary per vendor (seeded VND-001 has a locked lot).
  const vendorCtx = getActorSecurityContext('usr-vendor-001')!;
  const overview = getVendorEscrowOverviewForActor(vendorCtx);
  assert.ok(overview.vendors[0]!.lockedUnlock);
  assert.ok(Array.isArray(overview.vendors[0]!.lockedUnlock.schedule));
});
