// src/lib/admin/phase4a.test.ts
// Automated Unit Tests for Phase 4A:
//   - Case 1: Strict Authentication, First-Login Password + 2FA Gate, and User Creation
//   - Case 2: Role-Based Field Stripping (Marketing, Packaging, Vendor) & Cross-Vendor 404 Isolation
//   - Case 3: Smart Order Entry with Customer Phone History & 24-Hour Duplicate Order Guard
//   - Case 4: Orders Grid One-Click Actions (Address Quality Guard, Courier Booking, Status Update, & Immutable Audit Log)

import test from 'node:test';
import assert from 'node:assert/strict';
import { readErpState, writeErpState, submitManualBkashPayment } from '../db/repository';
import {
  adminResetUserSecurity,
  authenticateAdminUser,
  completeFirstLoginGate,
  createAdminUserBySuperAdmin,
  createSmartAdminOrder,
  executeOrderGridAction,
  getActorSecurityContext,
  getAdminWorkspaceSnapshot,
  getCurrentTotpCodeForUser,
  getSingleOrderForActorOr404,
  updateAdminUserBySuperAdmin,
  updateOwnSecurity,
  upsertCustomRolePermissionMatrix,
  verifyAdvancePayment,
} from './phase4a-service';
import { hasModulePermission } from '../../types/permissions';
import { readAdminStore, writeAdminStore } from './admin-store';

test('unlocking a staff account preserves temporary password expiration', () => {
  const before = structuredClone(readAdminStore());
  try {
    const store = structuredClone(before);
    const target = store.users.find((user) => user.roleSlug === 'marketing_manager')!;
    const actor = store.users.find((user) => user.roleSlug === 'super_admin')!;
    // Use a disposable unenrolled admin to isolate unlock semantics; existing
    // enrolled-admin reauthentication is tested separately in this suite.
    actor.require2fa = false;
    actor.totpEnrolled = false;
    const expiry = new Date(Date.now() - 60_000).toISOString();
    target.temporaryPasswordExpiresAt = expiry;
    target.mustChangePassword = true;
    target.failedLoginAttempts = 5;
    target.lockedUntilIso = new Date(Date.now() + 60_000).toISOString();
    const targetUserId = target.userId;
    writeAdminStore(store);
    const ctx = getActorSecurityContext(actor.userId)!;
    for (const unlock of [
      () => updateAdminUserBySuperAdmin(ctx, { targetUserId, unlockAccount: true }),
      () => adminResetUserSecurity(ctx, { targetUserId, action: 'unlock_account' }),
    ]) {
      writeAdminStore(structuredClone(store));
      assert.equal(unlock().success, true);
      const saved = readAdminStore().users.find((user) => user.userId === targetUserId)!;
      assert.equal(saved.failedLoginAttempts, 0);
      assert.equal(saved.lockedUntilIso, null);
      assert.equal(saved.temporaryPasswordExpiresAt, expiry);
      assert.equal(saved.mustChangePassword, true);
    }
  } finally {
    writeAdminStore(before);
  }
});

test('a vendor role display-name edit preserves existing account privacy settings', () => {
  const before = structuredClone(readAdminStore());
  try {
    const store = structuredClone(before);
    const role = store.roles.find(({ roleSlug }) => roleSlug === 'vendor')!;
    const vendor = store.users.find(({ roleSlug }) => roleSlug === 'vendor')!;
    // Existing account-level privacy policy may differ from the role default.
    role.maskCustomerPiiForVendor = false;
    vendor.maskCustomerPiiForVendor = true;
    writeAdminStore(store);
    const actor = store.users.find(({ roleSlug }) => roleSlug === 'super_admin')!;
    const saved = upsertCustomRolePermissionMatrix(getActorSecurityContext(actor.userId)!, {
      ...role,
      nameEn: 'Supplier Fixture',
      moduleUpdates: [],
    });
    assert.equal(saved.success, true);
    assert.deepEqual(saved.role, { ...role, nameEn: 'Supplier Fixture' });
    assert.equal(readAdminStore().users.find(({ userId }) => userId === vendor.userId)?.maskCustomerPiiForVendor, true);
  } finally {
    writeAdminStore(before);
  }
});

test('Phase 4A Case 1: Strict Login, First-Login Gate, and Super Admin User Creation', () => {
  // 1. Super Admin login with valid password + real RFC 6238 TOTP
  const adminTotp = getCurrentTotpCodeForUser('admin')!;
  const adminLogin = authenticateAdminUser({
    username: 'admin',
    password: 'Admin#2026',
    totpCode: adminTotp,
  });
  assert.equal(adminLogin.success, true);
  assert.equal(adminLogin.requiresFirstLoginGate, false);
  assert.equal(adminLogin.user?.roleSlug, 'super_admin');

  // 2. Super Admin creates a new staff user -> mustChangePassword = true & totpEnrolled = false
  const adminCtx = getActorSecurityContext('usr-super-admin')!;
  const newUsername = `staff_${Date.now().toString().slice(-5)}`;
  const created = createAdminUserBySuperAdmin(adminCtx, {
    username: newUsername,
    email: `${newUsername}@panchabindu.test`,
    displayNameBn: 'টেস্ট স্টাফ',
    displayNameEn: 'Test Staff',
    roleSlug: 'marketing_manager',
    maxDiscountBp: 1000,
  });
  assert.equal(created.success, true);
  assert.ok(created.oneTimeTempPassword);
  assert.ok(created.user);

  // 3. New user attempts workspace access BEFORE clearing First-Login Gate -> blocked!
  const blockedSnap = getAdminWorkspaceSnapshot(created.user.userId);
  assert.equal(blockedSnap.authorized, false);
  assert.equal(blockedSnap.requiresFirstLoginGate, true);

  // 4. Complete First-Login Gate (rotate password + enroll 2FA with real RFC 6238 TOTP code)
  const newStaffTotp = getCurrentTotpCodeForUser(created.user.userId)!;
  const gateCleared = completeFirstLoginGate({
    userId: created.user.userId,
    currentPassword: created.oneTimeTempPassword,
    newPassword: 'NewSecure#2026',
    totpCode: newStaffTotp,
  });
  assert.equal(gateCleared.success, true);
  assert.equal(gateCleared.user?.mustChangePassword, false);
  assert.equal(gateCleared.user?.totpEnrolled, true);
  const rotatedLogin = authenticateAdminUser({
    username: newUsername,
    password: 'NewSecure#2026',
    // Enrollment consumed the current step; use the next permitted TOTP step.
    totpCode: getCurrentTotpCodeForUser(created.user.userId, Date.now() + 30_000),
  });
  assert.equal(rotatedLogin.success, true);

  // 5. Workspace access now succeeds
  const allowedSnap = getAdminWorkspaceSnapshot(created.user.userId);
  assert.equal(allowedSnap.authorized, true);

  // 6. Strict 4-Role Lock: Attempting to create an unapproved 5th role is rejected
  const blockedFifthRole = upsertCustomRolePermissionMatrix(adminCtx, {
    roleSlug: 'call_center_agent',
    nameBn: 'কল সেন্টার',
    nameEn: 'Call Center',
    maxDiscountBp: 500,
    maskCustomerPiiForVendor: false,
  });
  assert.equal(blockedFifthRole.success, false);
});

test('Phase 4A Case 2: Role-Based Field Stripping & Cross-Vendor 404 Isolation', () => {
  // 1. Marketing Manager never sees supplierCostPoisha or estimatedNetProfitPoisha
  const mktSnap = getAdminWorkspaceSnapshot('usr-marketing-01');
  assert.equal(mktSnap.authorized, true);
  const mktJson = JSON.stringify({
    orders: mktSnap.orders,
    products: mktSnap.products,
  });
  assert.equal(mktJson.includes('"supplierCostPoisha"'), false);
  assert.equal(mktJson.includes('"estimatedNetProfitPoisha"'), false);

  // 2. Vendor sees only their own orders, customer phone is masked, and cross-vendor order throws 404
  const vendorSnap = getAdminWorkspaceSnapshot('usr-vendor-001');
  assert.equal(vendorSnap.authorized, true);
  const vendorOrdersJson = JSON.stringify(vendorSnap.orders);
  assert.equal(vendorOrdersJson.includes('"estimatedNetProfitPoisha"'), false);
  assert.equal(vendorOrdersJson.includes('****'), true); // Masked customer phone

  const vendorCtx = getActorSecurityContext('usr-vendor-001')!;
  const erpForIso = readErpState();
  erpForIso.orderLines = erpForIso.orderLines.filter(
    (l: { orderId: string; vendorId: string }) =>
      !(
        l.orderId === '00000000-0000-4000-8000-000000000502' &&
        l.vendorId === '00000000-0000-4000-8000-000000000901'
      )
  );
  const ord1 = erpForIso.orders.find(
    (o: { orderNo: string }) => o.orderNo === 'ORD-261106-0001'
  );
  if (ord1) {
    ord1.createdAt = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  }
  writeErpState(erpForIso);

  // ORD-261106-0001 belongs to vendor 00000000-0000-4000-8000-000000000901 -> allowed
  const ownOrder = getSingleOrderForActorOr404(vendorCtx, 'ORD-261106-0001');
  assert.equal(ownOrder.orderNo, 'ORD-261106-0001');

  // ORD-261106-0002 has no lines for vendor 901 -> must throw 404 Not Found (never 403)
  assert.throws(
    () => {
      getSingleOrderForActorOr404(vendorCtx, 'ORD-261106-0002');
    },
    (err: Error & { statusCode?: number }) => err.statusCode === 404
  );
});

test('Phase 4A Case 3: Smart Order Entry 24h Duplicate Guard & Override Reason', () => {
  const adminCtx = getActorSecurityContext('usr-super-admin')!;
  executeOrderGridAction(adminCtx, {
    orderNos: ['ORD-261106-0001'],
    actionType: 'update_status',
    newStatus: 'pending_confirmation',
  });

  // 01712345678 has an active order (ORD-261106-0001) -> without override reason, duplicate guard blocks it
  const blockedDup = createSmartAdminOrder(adminCtx, {
    idempotencyKey: `dup-block-${Date.now()}`,
    customerName: 'তানভীর আহমেদ',
    customerPhone: '01712345678',
    districtId: 47,
    upazilaId: 365,
    streetAddress: 'বাড়ি ২৪, রোড ৭/এ, ধানমন্ডি আবাসিক এলাকা',
    landmark: 'সাত মসজিদ রোড ওভারব্রিজের পাশে',
    source: 'facebook',
    deliveryMethod: 'courier',
    paymentMethod: 'cod',
    advancePaidPoisha: 0,
    customerNote: '',
    internalStaffNote: '',
    items: [
      {
        productId: '00000000-0000-4000-8000-000000000101',
        variantId: '00000000-0000-4000-8000-000000000201',
        quantity: 1,
      },
    ],
  });
  assert.equal(blockedDup.success, false);

  // With explicit duplicateOverrideReason, order succeeds and logs to immutable audit log
  const allowedDup = createSmartAdminOrder(adminCtx, {
    idempotencyKey: `dup-allow-${Date.now()}`,
    customerName: 'তানভীর আহমেদ',
    customerPhone: '01712345678',
    districtId: 47,
    upazilaId: 365,
    streetAddress: 'বাড়ি ২৪, রোড ৭/এ, ধানমন্ডি আবাসিক এলাকা',
    landmark: 'সাত মসজিদ রোড ওভারব্রিজের পাশে',
    source: 'whatsapp',
    deliveryMethod: 'courier',
    paymentMethod: 'cod',
    advancePaidPoisha: 0,
    customerNote: '',
    internalStaffNote: 'গ্রাহক হোয়াটসঅ্যাপে দ্বিতীয় অর্ডার নিশ্চিত করেছেন।',
    duplicateOverrideReason: 'গ্রাহক ফোনে আলাদা পার্সেল চেয়েছেন',
    items: [
      {
        productId: '00000000-0000-4000-8000-000000000101',
        variantId: '00000000-0000-4000-8000-000000000201',
        quantity: 1,
      },
    ],
  });
  assert.equal(allowedDup.success, true);
  assert.ok(allowedDup.orderNo);
});

test('smart order entry saves multiple selected catalog variants into the order and order snapshot', async () => {
  const actor = getActorSecurityContext('usr-super-admin')!;
  const created = createSmartAdminOrder(actor, {
    idempotencyKey: `multi-item-${Date.now()}`,
    customerName: 'Multiple item buyer', customerPhone: '01715550123',
    districtId: 47, upazilaId: 365,
    streetAddress: 'House 27, Road 4, Dhanmondi residential area',
    source: 'instagram', deliveryMethod: 'courier', paymentMethod: 'cod',
    advancePaidPoisha: 0, customerNote: '', internalStaffNote: '',
    items: [
      { productId: '00000000-0000-4000-8000-000000000101', variantId: '00000000-0000-4000-8000-000000000201', quantity: 1 },
      { productId: '00000000-0000-4000-8000-000000000102', variantId: '00000000-0000-4000-8000-000000000203', quantity: 2 },
    ],
  });
  assert.equal(created.success, true, created.errorBn);
  const order = readErpState().orders.find((entry) => entry.orderNo === created.orderNo);
  assert.ok(order);
  const storedLines = readErpState().orderLines.filter((line) => line.orderId === order.id);
  assert.equal(storedLines.length, 2);
  assert.deepEqual(
    storedLines.map((line) => [line.productId, line.variantId, line.quantity]),
    [
      ['00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000201', 1],
      ['00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-000000000203', 2],
    ],
  );
  const snapshotOrder = getAdminWorkspaceSnapshot('usr-super-admin').orders?.find((entry) => entry.orderNo === created.orderNo);
  assert.equal(snapshotOrder?.items?.length, 2, 'Orders receives both item rows for downstream details and print');
  const { generateOrderPrintSlips } = await import('./phase4b-service');
  const printBundle = generateOrderPrintSlips(actor, { orderNos: [created.orderNo!], customerCopyOnly: true });
  assert.equal(printBundle.success, true);
  const printableItems = printBundle.slips[0]?.customerAndCourierPart.items ?? [];
  assert.equal(printableItems.length, 2, 'both saved catalog lines automatically reach the invoice/label data');
  assert.ok(printableItems.every((item) => item.imageUrl.startsWith('https://')), 'catalog product images automatically reach printable order lines');
});

test('Phase 4A Case 4: Orders Grid One-Click Actions, Today Queue Sync & Immutable Audit Log Recording', () => {
  const adminCtx = getActorSecurityContext('usr-super-admin')!;
  const beforeSnap = getAdminWorkspaceSnapshot('usr-super-admin');
  const beforeAuditCount = beforeSnap.auditLogs?.length ?? 0;

  // Before any new pending submission, ORD-261106-0002's seeded bKash claim is already approved,
  // so verifyBkashCount must match pending manualBkashSubmissions (0).
  const initialPendingClaims = (readErpState().manualBkashSubmissions ?? []).filter(
    (s) => s.status === 'pending_verification' || s.status === 'under_review'
  ).length;
  assert.equal(initialPendingClaims, 0);
  assert.equal(beforeSnap.todayQueues?.verifyBkashCount, initialPendingClaims);

  const order = readErpState().orders.find(order => order.orderNo === 'ORD-261106-0002')!;
  const submission = submitManualBkashPayment({ orderNo: order.orderNo, senderPhone: order.customerPhone,
    trxId: `SYNTHETIC-${Date.now()}`, submittedAmountPoisha: 1000, idempotencyKey: `review-${Date.now()}`,
  });
  assert.equal(submission.success, true);

  // While submission is pending_verification, both counters must increment to 1
  const pendingSnap = getAdminWorkspaceSnapshot('usr-super-admin');
  const pendingClaimsCount = (readErpState().manualBkashSubmissions ?? []).filter(
    (s) => s.status === 'pending_verification' || s.status === 'under_review'
  ).length;
  assert.equal(pendingClaimsCount, 1);
  assert.equal(pendingSnap.todayQueues?.verifyBkashCount, 1);

  const actionRes = executeOrderGridAction(adminCtx, {
    orderNos: ['ORD-261106-0002'], actionType: 'verify_bkash',
    staffNote: 'Synthetic merchant statement and payment amount verified.',
  });
  assert.equal(actionRes.success, true);

  const afterSnap = getAdminWorkspaceSnapshot('usr-super-admin');
  const afterPendingClaimsCount = (readErpState().manualBkashSubmissions ?? []).filter(
    (s) => s.status === 'pending_verification' || s.status === 'under_review'
  ).length;
  assert.equal(afterPendingClaimsCount, 0);
  assert.equal(afterSnap.todayQueues?.verifyBkashCount, 0);

  const afterAuditCount = afterSnap.auditLogs?.length ?? 0;
  assert.ok(
    afterAuditCount > beforeAuditCount ||
      afterSnap.auditLogs?.[0]?.actionCode === 'MANUAL_BKASH_VERIFIED'
  );
  assert.equal(afterSnap.auditLogs?.[0]?.actionCode, 'MANUAL_BKASH_VERIFIED');
});

test('full order amendments cannot bypass payment, tracking or lifecycle workflows', async () => {
  const { updateFullOrderDetails } = await import('./phase4a-service');
  const { withRuntimePersistence } = await import('../db/runtime-persistence');
  const actor = getActorSecurityContext('usr-super-admin')!;
  const result = createSmartAdminOrder(actor, {
    idempotencyKey: `amend-${Date.now()}`, customerName: 'Synthetic buyer', customerPhone: '01719998877',
    districtId: 47, upazilaId: 365, streetAddress: 'House 18, Road 9, Dhanmondi residential area',
    landmark: 'Near the school', source: 'storefront', deliveryMethod: 'courier', paymentMethod: 'cod',
    advancePaidPoisha: 0, customerNote: '', internalStaffNote: '', duplicateOverrideReason: 'Synthetic amendment test',
    items: [{ productId: '00000000-0000-4000-8000-000000000101', variantId: '00000000-0000-4000-8000-000000000201', quantity: 1 }],
  });
  assert.equal(result.success, true);
  const before = readErpState();
  const order = before.orders.find(order => order.orderNo === result.orderNo)!;
  const line = before.orderLines.find(line => line.orderId === order.id)!;
  const variant = before.products.flatMap(product => product.variants).find(variant => variant.variantId === line.variantId)!;
  const payload = { ...order, discountPoisha: 30000, deliveryChargePoisha: 6000,
    items: [{ variantId: line.variantId, quantity: 2, unitSalePricePoisha: line.snapUnitSalePricePoisha }],
  };
  for (const unsafe of [
    { status: 'delivered' as const }, { paymentStatus: 'remitted' as const }, { advancePaidPoisha: 50000 },
    { trackingCode: 'UNVERIFIED' }, { discountPoisha: 490000 },
    { items: [...payload.items, ...payload.items] }, { discountPoisha: 0.5 },
  ]) {
    const rejected = updateFullOrderDetails(actor, { ...payload, ...unsafe });
    assert.equal(rejected.success, false);
    assert.deepEqual(readErpState(), before);
  }
  const amended = await withRuntimePersistence(() => updateFullOrderDetails(actor, payload));
  assert.equal(amended.success, true);
  const after = readErpState();
  const updatedVariant = after.products.flatMap(product => product.variants).find(item => item.variantId === line.variantId)!;
  assert.equal(updatedVariant.stockReserved, variant.stockReserved + 1);
  assert.equal(updatedVariant.stockAvailable, variant.stockAvailable - 1);
  const amendedLine = after.orderLines.find(item => item.orderId === order.id)!;
  assert.equal(amendedLine.snapSupplierPayablePoisha, line.snapSupplierPayablePoisha);
  assert.equal(amendedLine.lineDiscountPoisha, 30000);
  assert.equal(amended.order?.status, order.status);
  assert.equal(amended.order?.paymentStatus, 'unpaid');
});

test('attach_tracking supports custom courier, editable tracking URL, and atomic ship/out_for_delivery transitions', () => {
  const actor = getActorSecurityContext('usr-super-admin')!;
  const created = createSmartAdminOrder(actor, {
    idempotencyKey: `dispatch-test-${Date.now()}`,
    customerName: 'কাস্টম কুরিয়ার টেস্ট',
    customerPhone: '01718887766',
    districtId: 47,
    upazilaId: 365,
    streetAddress: 'বাড়ি ১২, রোড ৪, মিরপুর ১০',
    landmark: 'গোলচত্বরের পাশে',
    source: 'phone_call',
    deliveryMethod: 'courier',
    paymentMethod: 'cod',
    advancePaidPoisha: 0,
    customerNote: '',
    internalStaffNote: '',
    duplicateOverrideReason: 'Dispatch test',
    items: [
      {
        productId: '00000000-0000-4000-8000-000000000101',
        variantId: '00000000-0000-4000-8000-000000000201',
        quantity: 1,
      },
    ],
  });
  assert.equal(created.success, true);
  const orderNo = created.orderNo!;

  // Mark synthetic order as not requiring mandatory advance so confirmed -> packed can run
  const stateForPack = readErpState();
  const createdOrd = stateForPack.orders.find((o) => o.orderNo === orderNo)!;
  createdOrd.isAdvanceMandatory = false;
  writeErpState(stateForPack);

  // Move to confirmed -> packed
  assert.equal(
    executeOrderGridAction(actor, {
      orderNos: [orderNo],
      actionType: 'update_status',
      newStatus: 'confirmed',
    }).results[0].ok,
    true
  );
  assert.equal(
    executeOrderGridAction(actor, {
      orderNos: [orderNo],
      actionType: 'update_status',
      newStatus: 'packed',
    }).results[0].ok,
    true
  );

  // Reject unsafe URL
  const unsafeUrlRes = executeOrderGridAction(actor, {
    orderNos: [orderNo],
    actionType: 'attach_tracking',
    courierProvider: 'manual',
    customCourierName: 'সুন্দরবন কুরিয়ার',
    trackingCode: 'SB-1001',
    customTrackingUrl: 'javascript:alert(1)',
    advanceToStatus: 'shipped',
  });
  assert.equal(unsafeUrlRes.results[0].ok, false);

  // Reject custom courier without name
  const missingNameRes = executeOrderGridAction(actor, {
    orderNos: [orderNo],
    actionType: 'attach_tracking',
    courierProvider: 'manual',
    customCourierName: ' ',
    trackingCode: 'SB-1001',
    advanceToStatus: 'shipped',
  });
  assert.equal(missingNameRes.results[0].ok, false);

  // Save custom courier + custom tracking link and atomically advance packed -> shipped
  const shippedRes = executeOrderGridAction(actor, {
    orderNos: [orderNo],
    actionType: 'attach_tracking',
    courierProvider: 'manual',
    customCourierName: 'সুন্দরবন কুরিয়ার',
    trackingCode: 'SB-778899',
    customTrackingUrl: 'https://sundarban.example.com/track/SB-778899',
    advanceToStatus: 'shipped',
  });
  assert.equal(shippedRes.results[0].ok, true);
  let saved = readErpState().orders.find((o) => o.orderNo === orderNo)!;
  assert.equal(saved.status, 'shipped');
  assert.equal(saved.courierProvider, 'manual');
  assert.equal(saved.customCourierName, 'সুন্দরবন কুরিয়ার');
  assert.equal(saved.trackingCode, 'SB-778899');
  assert.equal(saved.customTrackingUrl, 'https://sundarban.example.com/track/SB-778899');

  // Edit tracking link right before Out for Delivery and advance shipped -> out_for_delivery
  const ofdRes = executeOrderGridAction(actor, {
    orderNos: [orderNo],
    actionType: 'attach_tracking',
    courierProvider: 'manual',
    customCourierName: 'এস.এ পরিবহন',
    trackingCode: 'SA-990011',
    customTrackingUrl: 'https://saparibahan.example.com/track/SA-990011',
    advanceToStatus: 'out_for_delivery',
  });
  assert.equal(ofdRes.results[0].ok, true);
  saved = readErpState().orders.find((o) => o.orderNo === orderNo)!;
  assert.equal(saved.status, 'out_for_delivery');
  assert.equal(saved.customCourierName, 'এস.এ পরিবহন');
  assert.equal(saved.trackingCode, 'SA-990011');
  assert.equal(saved.customTrackingUrl, 'https://saparibahan.example.com/track/SA-990011');
});

test('all-stage order editing works on packed, shipped, and advance-paid orders with stage-aware stock reconciliation', async () => {
  const { updateFullOrderDetails } = await import('./phase4a-service');
  const actor = getActorSecurityContext('usr-super-admin')!;
  const created = createSmartAdminOrder(actor, {
    idempotencyKey: `allstage-${Date.now()}`,
    customerName: 'অল-স্টেজ টেস্ট গ্রাহক',
    customerPhone: '01715554433',
    districtId: 47,
    upazilaId: 365,
    streetAddress: 'বাড়ি ৫, রোড ২, ধানমন্ডি',
    landmark: 'রবীন্দ্র সরোবরের পাশে',
    source: 'facebook',
    deliveryMethod: 'courier',
    paymentMethod: 'bkash_manual',
    advancePaidPoisha: 0,
    customerNote: '',
    internalStaffNote: '',
    duplicateOverrideReason: 'All-stage edit test',
    items: [
      {
        productId: '00000000-0000-4000-8000-000000000101',
        variantId: '00000000-0000-4000-8000-000000000201',
        quantity: 1,
      },
    ],
  });
  assert.equal(created.success, true);
  const orderNo = created.orderNo!;

  // 1) Attach tracking even while order is still pending_confirmation
  const pendingTrack = executeOrderGridAction(actor, {
    orderNos: [orderNo],
    actionType: 'attach_tracking',
    courierProvider: 'steadfast',
    trackingCode: 'SF-PRE-101',
  });
  assert.equal(pendingTrack.results[0].ok, true);

  // 2) Simulate verified advance paid and advance to packed -> shipped
  const state = readErpState();
  const ord = state.orders.find((o) => o.orderNo === orderNo)!;
  const line = state.orderLines.find((l) => l.orderId === ord.id)!;
  ord.isAdvanceMandatory = false;
  ord.advancePaidPoisha = 50000; // ৳500 verified advance
  ord.paymentStatus = 'partial_verified';
  ord.codCollectablePoisha = Math.max(0, ord.totalPayablePoisha - 50000);
  writeErpState(state);

  assert.equal(
    executeOrderGridAction(actor, {
      orderNos: [orderNo],
      actionType: 'update_status',
      newStatus: 'confirmed',
    }).results[0].ok,
    true
  );
  assert.equal(
    executeOrderGridAction(actor, {
      orderNos: [orderNo],
      actionType: 'update_status',
      newStatus: 'packed',
    }).results[0].ok,
    true
  );

  // 3) Edit customer, delivery, custom courier metadata while packed + advance paid
  const packedOrder = readErpState().orders.find((o) => o.orderNo === orderNo)!;
  const packedEdit = updateFullOrderDetails(actor, {
    ...packedOrder,
    customerName: 'আপডেটেড প্যাকড গ্রাহক',
    deliveryChargePoisha: 12000,
    courierProvider: 'manual',
    customCourierName: 'সুন্দরবন কুরিয়ার',
    customTrackingUrl: 'https://sundarban.example.com/t/SF-PRE-101',
    items: [
      {
        variantId: line.variantId,
        quantity: 1,
        unitSalePricePoisha: line.snapUnitSalePricePoisha,
      },
    ],
  });
  assert.equal(packedEdit.success, true);
  assert.equal(packedEdit.order?.customerName, 'আপডেটেড প্যাকড গ্রাহক');
  assert.equal(packedEdit.order?.customCourierName, 'সুন্দরবন কুরিয়ার');
  assert.equal(
    packedEdit.order?.codCollectablePoisha,
    packedEdit.order!.totalPayablePoisha - 50000
  );

  // 4) REG-037: Once shipped, post-ship item/quantity/financial edits must be rejected so
  // stock, escrow, GL, and courier remittances cannot diverge.
  assert.equal(
    executeOrderGridAction(actor, {
      orderNos: [orderNo],
      actionType: 'update_status',
      newStatus: 'shipped',
    }).results[0].ok,
    true
  );
  const beforeShipEdit = readErpState();
  const variantBefore = beforeShipEdit.products
    .flatMap((p) => p.variants)
    .find((v) => v.variantId === line.variantId)!;
  const shippedOrder = beforeShipEdit.orders.find((o) => o.orderNo === orderNo)!;
  const shippedEdit = updateFullOrderDetails(actor, {
    ...shippedOrder,
    items: [
      {
        variantId: line.variantId,
        quantity: 2,
        unitSalePricePoisha: line.snapUnitSalePricePoisha,
      },
    ],
  });
  assert.equal(shippedEdit.success, false);
  const variantAfter = readErpState().products
    .flatMap((p) => p.variants)
    .find((v) => v.variantId === line.variantId)!;
  assert.equal(variantAfter.stockOnHand, variantBefore.stockOnHand);
  assert.equal(variantAfter.stockAvailable, variantBefore.stockAvailable);
  assert.equal(variantAfter.stockReserved, variantBefore.stockReserved);

  // 5) Deliver order and verify tracking can still be corrected post-delivery
  assert.equal(
    executeOrderGridAction(actor, {
      orderNos: [orderNo],
      actionType: 'update_status',
      newStatus: 'delivered',
    }).results[0].ok,
    true
  );
  const deliveredTrack = executeOrderGridAction(actor, {
    orderNos: [orderNo],
    actionType: 'attach_tracking',
    courierProvider: 'manual',
    customCourierName: 'সুন্দরবন কুরিয়ার',
    trackingCode: 'SB-FINAL-999',
  });
  assert.equal(deliveredTrack.results[0].ok, true);

  // 6) OG-01 / OG-02: reject placeholder tracking codes and duplicate active tracking codes
  const placeholderTrack = executeOrderGridAction(actor, {
    orderNos: [orderNo],
    actionType: 'attach_tracking',
    courierProvider: 'steadfast',
    trackingCode: 'N/A',
  });
  assert.equal(placeholderTrack.results[0].ok, false);

  const otherOrder = beforeShipEdit.orders.find(
    (o) => o.orderNo !== orderNo && o.status !== 'cancelled' && o.status !== 'returned'
  );
  if (otherOrder) {
    assert.equal(
      executeOrderGridAction(actor, {
        orderNos: [otherOrder.orderNo],
        actionType: 'attach_tracking',
        courierProvider: 'steadfast',
        trackingCode: 'STEADFAST-UNIQUE-01',
      }).results[0].ok,
      true
    );
    const duplicateTrack = executeOrderGridAction(actor, {
      orderNos: [orderNo],
      actionType: 'attach_tracking',
      courierProvider: 'steadfast',
      trackingCode: 'steadfast-unique-01',
    });
    assert.equal(duplicateTrack.results[0].ok, false);
  }

  // 7) Security/Integrity regressions: reject URL/query-fragment tracking codes, retired redx,
  //    and advance verification/submission on cancelled or returned orders.
  for (const corruptedCode of [
    'NG/?CONSIGNMENT_ID=NONE',
    'NG/?CONSIGNMENT_ID=NONEASAAS',
    'https://evil.test/track',
    'javascript:alert(1)',
  ]) {
    const rejectedTrack = executeOrderGridAction(actor, {
      orderNos: [orderNo],
      actionType: 'attach_tracking',
      courierProvider: 'pathao',
      trackingCode: corruptedCode,
    });
    assert.equal(
      rejectedTrack.results[0].ok,
      false,
      `Expected corrupted tracking "${corruptedCode}" to be rejected`
    );
  }

  const redxTrack = executeOrderGridAction(actor, {
    orderNos: [orderNo],
    actionType: 'attach_tracking',
    courierProvider: 'redx',
    trackingCode: 'RX-999111',
  });
  assert.equal(redxTrack.results[0].ok, false);

  const pendingOrderForCancel = beforeShipEdit.orders.find(
    (o) => o.status === 'pending_confirmation' && o.orderNo !== orderNo
  );
  if (pendingOrderForCancel) {
    const cancelRes = executeOrderGridAction(actor, {
      orderNos: [pendingOrderForCancel.orderNo],
      actionType: 'update_status',
      newStatus: 'cancelled',
    });
    assert.equal(cancelRes.results[0].ok, true);
    const verifyClosed = verifyAdvancePayment(actor, {
      orderNo: pendingOrderForCancel.orderNo,
      trxId: 'CAN998877',
      amountPoisha: 10000,
      reasonBn: 'বাতিল অর্ডার যাচাই পরীক্ষা',
    });
    assert.equal(verifyClosed.success, false);
    assert.equal(verifyClosed.code, 'ORDER_CLOSED');
  }
});

test('Smart Order Entry: rejects archived products and incorporates repeat-return history in risk score', () => {
  const actor = getActorSecurityContext('usr-super-admin')!;
  const snapshotBefore = readErpState();
  const sampleProduct = snapshotBefore.products.find((p) => p.variants.some((v) => v.stockAvailable > 0))!;
  const sampleVariant = sampleProduct.variants.find((v) => v.stockAvailable > 0)!;

  // Archived product must be rejected
  const origStatus = sampleProduct.status;
  sampleProduct.status = 'archived';
  writeErpState(snapshotBefore);
  try {
    const archivedTry = createSmartAdminOrder(actor, {
      idempotencyKey: `smart-arch-${Date.now()}`,
      customerName: 'Archived Guard',
      customerPhone: '01755001122',
      districtId: 47,
      upazilaId: 365,
      streetAddress: 'House 2, Road 3, Savar',
      landmark: '',
      source: 'facebook',
      deliveryMethod: 'courier',
      paymentMethod: 'cod',
      advancePaidPoisha: 0,
      customerNote: '',
      internalStaffNote: '',
      items: [{ productId: sampleProduct.productId, variantId: sampleVariant.variantId, quantity: 1 }],
    });
    assert.equal(archivedTry.success, false);
  } finally {
    const restore = readErpState();
    const p = restore.products.find((x) => x.productId === sampleProduct.productId)!;
    p.status = origStatus;
    writeErpState(restore);
  }

  // Repeat-return customer must reflect returned history in risk score instead of hardcoded (0, 0)
  const repeatPhone = '01755009988';
  const freshState = readErpState();
  freshState.orders.push({
    ...freshState.orders[0],
    id: `ord-ret-test-${Date.now()}`,
    orderNo: `ORD-RET-${Date.now().toString().slice(-4)}`,
    customerPhone: repeatPhone,
    status: 'returned',
  });
  writeErpState(freshState);

  const repeatOrder = createSmartAdminOrder(actor, {
    idempotencyKey: `smart-repeat-${Date.now()}`,
    customerName: 'Repeat Returner',
    customerPhone: repeatPhone,
    districtId: 47,
    upazilaId: 365,
    streetAddress: 'House 2, Road 3, Savar',
    landmark: '',
    source: 'facebook',
    deliveryMethod: 'courier',
    paymentMethod: 'cod',
    advancePaidPoisha: 0,
    customerNote: '',
    internalStaffNote: '',
    duplicateOverrideReason: 'কাস্টমার ফোনে পুনরায় কনফার্ম করেছেন',
    items: [{ productId: sampleProduct.productId, variantId: sampleVariant.variantId, quantity: 1 }],
  });
  assert.equal(repeatOrder.success, true, repeatOrder.errorBn);
  const createdRec = readErpState().orders.find((o) => o.orderNo === repeatOrder.orderNo)!;
  assert.ok(createdRec.riskScore > 0, `Expected non-zero risk score for repeat returner, got ${createdRec.riskScore}`);
});

test('Phase 4A Case 5: Custom Passwords, User Profile/Permission Editing, 18-Module RBAC Enforcement & Self-Service Updates', () => {
  const superAdminCtx = getActorSecurityContext('usr-super-admin')!;
  const suffix = `${Date.now().toString().slice(-6)}_b`;
  const customUsername = `staff_custom_${suffix}`;

  // 1a. Vendor login creation always forces require2fa = true and mustChangePassword = true
  const vendorEnforced = createAdminUserBySuperAdmin(superAdminCtx, {
    username: `vnd_enf_${suffix}`,
    email: `vnd_enf_${suffix}@panchabindu.test`,
    displayNameBn: 'বাধ্যতামূলক ভেন্ডর',
    displayNameEn: 'Enforced Vendor',
    roleSlug: 'vendor',
    vendorId: '00000000-0000-4000-8000-000000000901',
    initialPassword: 'VendorEnf#2026',
    mustChangePassword: false,
    require2fa: false,
  });
  assert.equal(vendorEnforced.success, true, vendorEnforced.errorBn);
  assert.equal(vendorEnforced.user?.mustChangePassword, true);
  assert.equal(vendorEnforced.user?.require2fa, true);

  // 1b. Non-vendor staff can still use custom 12+ char password & optional flags
  const createdStaffUser = createAdminUserBySuperAdmin(superAdminCtx, {
    username: customUsername,
    email: `${customUsername}@panchabindu.test`,
    displayNameBn: 'স্টাফ ম্যানেজার',
    displayNameEn: 'Staff Manager',
    roleSlug: 'marketing_manager',
    maxDiscountBp: 500,
    initialPassword: 'StaffPass#1234',
    mustChangePassword: false,
    require2fa: false,
  });
  assert.equal(createdStaffUser.success, true, createdStaffUser.errorBn);
  assert.equal(createdStaffUser.passwordSet, true);
  assert.equal(createdStaffUser.oneTimeTempPassword, undefined);
  assert.equal(createdStaffUser.user?.mustChangePassword, false);
  assert.equal(createdStaffUser.user?.require2fa, false);

  const staffUserId = createdStaffUser.user!.userId;
  const directLogin = authenticateAdminUser({
    username: customUsername,
    password: 'StaffPass#1234',
  });
  assert.equal(directLogin.success, true, directLogin.errorBn);
  assert.equal(directLogin.requiresFirstLoginGate, false);

  // 2. Super Admin edits name, role, maxDiscountBp, and tests self/last-super-admin protection
  const editedUser = updateAdminUserBySuperAdmin(superAdminCtx, {
    targetUserId: staffUserId,
    displayNameBn: 'আপডেটেড স্টাফ নাম',
    displayNameEn: 'Updated Staff Name',
    roleSlug: 'marketing_manager',
    maxDiscountBp: 1500,
  });
  assert.equal(editedUser.success, true, editedUser.errorBn);
  assert.equal(editedUser.user?.displayNameBn, 'আপডেটেড স্টাফ নাম');
  assert.equal(editedUser.user?.displayNameEn, 'Updated Staff Name');
  assert.equal(editedUser.user?.roleSlug, 'marketing_manager');
  assert.equal(editedUser.user?.maxDiscountBp, 1500);

  const blockedSelfDemote = updateAdminUserBySuperAdmin(superAdminCtx, {
    targetUserId: 'usr-super-admin',
    roleSlug: 'marketing_manager',
  });
  assert.equal(blockedSelfDemote.success, false);

  // 3. Self-service display name update & 12+ char complex password change
  const selfNameUpdate = updateOwnSecurity(staffUserId, {
    action: 'update_profile',
    displayNameBn: 'সেলফ নাম পরিবর্তন',
    displayNameEn: 'Self Renamed User',
  });
  assert.equal(selfNameUpdate.success, true, selfNameUpdate.errorBn);
  assert.equal(selfNameUpdate.user?.displayNameBn, 'সেলফ নাম পরিবর্তন');

  const shortPassBlocked = updateOwnSecurity(staffUserId, {
    action: 'change_password',
    currentPassword: 'StaffPass#1234',
    newPassword: 'Short12',
  });
  assert.equal(shortPassBlocked.success, false);

  const weakPassBlocked = updateOwnSecurity(staffUserId, {
    action: 'change_password',
    currentPassword: 'StaffPass#1234',
    newPassword: 'alllowercase12',
  });
  assert.equal(weakPassBlocked.success, false);

  const reusePassBlocked = updateOwnSecurity(staffUserId, {
    action: 'change_password',
    currentPassword: 'StaffPass#1234',
    newPassword: 'StaffPass#1234',
  });
  assert.equal(reusePassBlocked.success, false);

  const selfPassChanged = updateOwnSecurity(staffUserId, {
    action: 'change_password',
    currentPassword: 'StaffPass#1234',
    newPassword: 'StrongSelf#2026',
  });
  assert.equal(selfPassChanged.success, true, selfPassChanged.errorBn);

  const loginWithStrong = authenticateAdminUser({
    username: customUsername,
    password: 'StrongSelf#2026',
  });
  assert.equal(loginWithStrong.success, true, loginWithStrong.errorBn);

  // 4. Super Admin set_password (with TOTP when active) + unlock_account after failed attempts
  const adminTotp1 = getCurrentTotpCodeForUser('usr-super-admin', Date.now() + 90_000);
  const setPassRes = adminResetUserSecurity(superAdminCtx, {
    targetUserId: staffUserId,
    action: 'set_password',
    newPassword: 'AdminSet#9988',
    mustChangePassword: false,
    adminTotpCode: adminTotp1,
    timestampMs: Date.now() + 90_000,
  });
  assert.equal(setPassRes.success, true, setPassRes.errorBn);
  assert.equal(setPassRes.passwordSet, true);

  // Trigger 5 failed logins to lock the account, then unlock it
  for (let i = 0; i < 5; i += 1) {
    authenticateAdminUser({ username: customUsername, password: 'WrongPassword!' });
  }
  const lockedAttempt = authenticateAdminUser({
    username: customUsername,
    password: 'AdminSet#9988',
  });
  assert.equal(lockedAttempt.success, false);

  const adminTotp2 = getCurrentTotpCodeForUser('usr-super-admin', Date.now() + 120_000);
  const unlockRes = adminResetUserSecurity(superAdminCtx, {
    targetUserId: staffUserId,
    action: 'unlock_account',
    adminTotpCode: adminTotp2,
    timestampMs: Date.now() + 120_000,
  });
  assert.equal(unlockRes.success, true, unlockRes.errorBn);

  const unlockedLogin = authenticateAdminUser({
    username: customUsername,
    password: 'AdminSet#9988',
  });
  assert.equal(unlockedLogin.success, true, unlockedLogin.errorBn);

  // 5. Non-2FA Super Admin can set_password without TOTP deadlock & reset_2fa preserves require2fa
  const non2faAdminRes = createAdminUserBySuperAdmin(superAdminCtx, {
    username: `sa_no2fa_${suffix}`,
    email: `sa_no2fa_${suffix}@panchabindu.test`,
    displayNameBn: 'নন-২এফএ অ্যাডমিন',
    displayNameEn: 'Non 2FA Admin',
    roleSlug: 'super_admin',
    initialPassword: 'SuperPass#1234',
    mustChangePassword: false,
    require2fa: false,
  });
  assert.equal(non2faAdminRes.success, true, non2faAdminRes.errorBn);
  const non2faAdminCtx = getActorSecurityContext(non2faAdminRes.user!.userId)!;

  const setPassNoTotp = adminResetUserSecurity(non2faAdminCtx, {
    targetUserId: staffUserId,
    action: 'set_password',
    newPassword: 'NoTotpReset#12',
    mustChangePassword: false,
  });
  assert.equal(setPassNoTotp.success, true, setPassNoTotp.errorBn);

  // Create a 2FA-required staff user, ensure reset_2fa preserves require2fa while resetting totpEnrolled
  const staff2fa = createAdminUserBySuperAdmin(non2faAdminCtx, {
    username: `stf_2fa_${suffix}`,
    email: `stf_2fa_${suffix}@panchabindu.test`,
    displayNameBn: '২এফএ স্টাফ',
    displayNameEn: '2FA Staff',
    roleSlug: 'packaging_manager',
    initialPassword: 'StaffPass#1234',
    mustChangePassword: false,
    require2fa: true,
  });
  assert.equal(staff2fa.success, true);
  const reset2faRes = adminResetUserSecurity(non2faAdminCtx, {
    targetUserId: staff2fa.user!.userId,
    action: 'reset_2fa',
  });
  assert.equal(reset2faRes.success, true, reset2faRes.errorBn);
  const staffCtxAfterReset = getActorSecurityContext(staff2fa.user!.userId);
  assert.equal(staffCtxAfterReset?.require2fa, true);
  assert.equal(staffCtxAfterReset?.totpEnrolled, false);

  const vendorUserId = staffUserId;

  // 6. Dynamic Role 18-module permission matrix updates + immutable delete enforcement
  const mktCtxBefore = getActorSecurityContext(vendorUserId)!;
  assert.equal(hasModulePermission(mktCtxBefore, 'finance', 'read'), false);

  const matrixUpd = upsertCustomRolePermissionMatrix(superAdminCtx, {
    roleSlug: 'marketing_manager',
    nameBn: 'মার্কেটিং ম্যানেজার',
    nameEn: 'Marketing Manager',
    maxDiscountBp: 1500,
    maskCustomerPiiForVendor: true,
    require2fa: false,
    moduleUpdates: [
      {
        moduleKey: 'finance',
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
      {
        moduleKey: 'audit_logs',
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: true, // Must still be locked to false
      },
    ],
  });
  assert.equal(matrixUpd.success, true, matrixUpd.errorBn);

  const mktCtxAfter = getActorSecurityContext(vendorUserId)!;
  assert.equal(hasModulePermission(mktCtxAfter, 'finance', 'read'), true);
  assert.equal(hasModulePermission(mktCtxAfter, 'audit_logs', 'delete'), false);

  // Restore marketing_manager finance permission to default false
  upsertCustomRolePermissionMatrix(superAdminCtx, {
    roleSlug: 'marketing_manager',
    nameBn: 'মার্কেটিং ম্যানেজার',
    nameEn: 'Marketing Manager',
    maxDiscountBp: 1500,
    maskCustomerPiiForVendor: true,
    moduleUpdates: [
      {
        moduleKey: 'finance',
        canRead: false,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    ],
  });
});

test('createSmartAdminOrder and updateFullOrderDetails enforce actor maxDiscountBp and separate duplicateOverrideReason from addressOverrideReason', async () => {
  const { updateFullOrderDetails } = await import('./phase4a-service');
  const superAdminCtx = getActorSecurityContext('usr-super-admin')!;
  const cappedStaffCtx = { ...superAdminCtx, maxDiscountBp: 500 }; // 5% ceiling

  const erpBefore = readErpState();
  const product = erpBefore.products.find(
    (p) => p.productId === '00000000-0000-4000-8000-000000000101'
  )!;
  const variant = product.variants[0]!;
  variant.stockOnHand = Math.max(variant.stockOnHand, 20);
  variant.stockAvailable = Math.max(variant.stockAvailable, 20);
  writeErpState(erpBefore);

  const subtotal = variant.salePricePoisha;
  const maxFivePercent = Math.floor((subtotal * 500) / 10000);
  const overCapDiscount = maxFivePercent + 100;
  const validDiscount = Math.min(maxFivePercent, variant.platformMarginPoisha);

  const baseInput = {
    customerName: 'ডিসকাউন্ট টেস্ট গ্রাহক',
    customerPhone: '01755556666',
    districtId: 47,
    upazilaId: 365,
    streetAddress: 'বাড়ি ১০, রোড ৪, বনানী আবাসিক এলাকা',
    landmark: 'কামাল আতাতুর্ক এভিনিউ মোড়',
    source: 'facebook' as const,
    deliveryMethod: 'courier' as const,
    paymentMethod: 'cod' as const,
    advancePaidPoisha: 0,
    customerNote: '',
    internalStaffNote: 'Discount cap test',
    duplicateOverrideReason: 'গ্রাহক আলাদা গিফট অর্ডার নিশ্চিত করেছেন',
    items: [{ productId: product.productId, variantId: variant.variantId, quantity: 1 }],
  };

  // Exceeding actor maxDiscountBp must be rejected before creating an order
  const rejectedCreate = createSmartAdminOrder(cappedStaffCtx, {
    ...baseInput,
    idempotencyKey: `disc-cap-reject-${Date.now()}`,
    customDiscountPoisha: overCapDiscount,
  });
  assert.equal(rejectedCreate.success, false);
  assert.match(rejectedCreate.errorBn ?? '', /ডিসকাউন্ট সীমা অতিক্রম করেছে/);

  // Within maxDiscountBp succeeds, applies discount, and records duplicateOverrideReason separately from addressOverrideReason
  const acceptedCreate = createSmartAdminOrder(cappedStaffCtx, {
    ...baseInput,
    idempotencyKey: `disc-cap-ok-${Date.now()}`,
    customDiscountPoisha: validDiscount,
  });
  assert.equal(acceptedCreate.success, true, acceptedCreate.errorBn);
  const orderNo = acceptedCreate.orderNo!;

  const afterCreate = readErpState();
  const createdOrder = afterCreate.orders.find((o) => o.orderNo === orderNo)!;
  assert.equal(createdOrder.discountPoisha, validDiscount);
  assert.equal(
    createdOrder.totalPayablePoisha,
    createdOrder.subtotalPoisha - validDiscount + createdOrder.deliveryChargePoisha
  );

  const snap = getAdminWorkspaceSnapshot('usr-super-admin');
  const orderRow = snap.orders.find((o) => o.orderNo === orderNo) as
    | (Record<string, unknown> & { orderNo: string })
    | undefined;
  assert.ok(orderRow);
  assert.equal(
    orderRow.duplicateOverrideReason,
    'গ্রাহক আলাদা গিফট অর্ডার নিশ্চিত করেছেন'
  );
  assert.equal(orderRow.addressOverrideReason, null);

  // updateFullOrderDetails must also reject discounts above actor maxDiscountBp
  const line = afterCreate.orderLines.find((l) => l.orderId === createdOrder.id)!;
  const rejectedEdit = updateFullOrderDetails(cappedStaffCtx, {
    ...createdOrder,
    discountPoisha: overCapDiscount,
    items: [
      {
        variantId: line.variantId,
        quantity: line.quantity,
        unitSalePricePoisha: line.snapUnitSalePricePoisha,
      },
    ],
  });
  assert.equal(rejectedEdit.success, false);
  assert.match(rejectedEdit.errorBn ?? '', /ডিসকাউন্ট সীমা অতিক্রম করেছে/);
});

test('bootstrap break-glass recovery unlocks locked admin/vendor, syncs passwordHash, logs audit, and rejects placeholders', async () => {
  const { readAdminStore, writeAdminStore, authenticateAdminUser } = await import('./phase4a-service');
  const prevAdminEnv = process.env.PANCHABINDU_BOOTSTRAP_ADMIN_PASSWORD;
  const prevVendorEnv = process.env.PANCHAGARH_BOOTSTRAP_VENDOR_PASSWORD;
  const storeBefore = readAdminStore();
  const adminBefore = structuredClone(storeBefore.users.find((u) => u.userId === 'usr-super-admin')!);
  const vendorBefore = structuredClone(storeBefore.users.find((u) => u.userId === 'usr-vendor-001')!);

  try {
    // 1. Lock admin and scramble passwordHash
    const lockedStore = readAdminStore();
    const admin = lockedStore.users.find((u) => u.userId === 'usr-super-admin')!;
    admin.failedLoginAttempts = 5;
    admin.lockedUntilIso = new Date(Date.now() + 25 * 60_000).toISOString();
    admin.require2fa = false;
    admin.mustChangePassword = false;
    writeAdminStore(lockedStore);

    // Placeholder break-glass env must NEVER succeed
    process.env.PANCHABINDU_BOOTSTRAP_ADMIN_PASSWORD = 'placeholder-secret-value-123456';
    const placeholderAttempt = authenticateAdminUser({
      username: admin.username,
      password: 'placeholder-secret-value-123456',
    });
    assert.equal(placeholderAttempt.success, false);

    // Valid >= 16 char break-glass env unlocks + syncs hash + logs audit
    const breakGlassAdmin = 'BreakGlassAdmin#2026!Secure';
    process.env.PANCHABINDU_BOOTSTRAP_ADMIN_PASSWORD = breakGlassAdmin;
    const recoveredAdmin = authenticateAdminUser({
      username: admin.username,
      password: breakGlassAdmin,
    });
    assert.equal(recoveredAdmin.success, true, recoveredAdmin.errorBn);
    assert.equal(recoveredAdmin.user?.failedLoginAttempts, 0);
    assert.equal(recoveredAdmin.user?.lockedUntilIso, null);
    const afterAdminStore = readAdminStore();
    assert.ok(
      afterAdminStore.auditLogs.some(
        (log) =>
          log.actionCode === 'BOOTSTRAP_CREDENTIAL_RECOVERY_LOGIN' &&
          log.targetId === 'usr-super-admin'
      )
    );

    // 2. Vendor break-glass via PANCHAGARH_BOOTSTRAP_VENDOR_PASSWORD on password mismatch
    const vStore = readAdminStore();
    const vendor = vStore.users.find((u) => u.userId === 'usr-vendor-001')!;
    vendor.require2fa = false;
    vendor.mustChangePassword = false;
    vendor.lockedUntilIso = null;
    vendor.failedLoginAttempts = 0;
    writeAdminStore(vStore);

    const breakGlassVendor = 'BreakGlassVendor#2026!Secure';
    process.env.PANCHAGARH_BOOTSTRAP_VENDOR_PASSWORD = breakGlassVendor;
    const recoveredVendor = authenticateAdminUser({
      username: vendor.username,
      password: breakGlassVendor,
    });
    assert.equal(recoveredVendor.success, true, recoveredVendor.errorBn);
  } finally {
    if (prevAdminEnv === undefined) delete process.env.PANCHABINDU_BOOTSTRAP_ADMIN_PASSWORD;
    else process.env.PANCHABINDU_BOOTSTRAP_ADMIN_PASSWORD = prevAdminEnv;
    if (prevVendorEnv === undefined) delete process.env.PANCHAGARH_BOOTSTRAP_VENDOR_PASSWORD;
    else process.env.PANCHAGARH_BOOTSTRAP_VENDOR_PASSWORD = prevVendorEnv;

    const restore = readAdminStore();
    const aIdx = restore.users.findIndex((u) => u.userId === 'usr-super-admin');
    if (aIdx >= 0) restore.users[aIdx] = adminBefore;
    const vIdx = restore.users.findIndex((u) => u.userId === 'usr-vendor-001');
    if (vIdx >= 0) restore.users[vIdx] = vendorBefore;
    writeAdminStore(restore);
  }
});

test('readAdminStore auto-heals corrupt TOTP secrets, applies one-time default-off V3 migration, and preserves consumedRecoveryTokens & voluntary opt-in', async () => {
  const { readAdminStore, writeAdminStore } = await import('./phase4a-service');
  const { tryDecryptTotpBase32Secret } = await import('../security/crypto-session');
  const prevPb2fa = process.env.PANCHABINDU_REQUIRE_2FA_BY_DEFAULT;
  const prevPg2fa = process.env.PANCHAGARH_REQUIRE_2FA_BY_DEFAULT;
  delete process.env.PANCHABINDU_REQUIRE_2FA_BY_DEFAULT;
  delete process.env.PANCHAGARH_REQUIRE_2FA_BY_DEFAULT;
  const snapshot = structuredClone(readAdminStore());

  try {
    // Write a legacy store with corrupt TOTP secret, missing twoFactorDefaultOffRepairV3At,
    // require2fa = true, and an existing consumedRecoveryTokens map.
    const dirty = structuredClone(snapshot);
    dirty.twoFactorDefaultOffRepairV3At = undefined;
    dirty.consumedRecoveryTokens = { 'test-digest-abc': Date.now() + 60_000 };
    const mkt = dirty.users.find((u) => u.roleSlug === 'marketing_manager')!;
    mkt.totpSecretEncrypted = 'enc:v1:0000:deadbeef:cafebabe';
    mkt.totpEnrolled = true;
    mkt.require2fa = true;
    dirty.roles.find((r) => r.roleSlug === 'vendor')!.require2fa = true;
    writeAdminStore(dirty);

    const healed = readAdminStore();
    const healedMkt = healed.users.find((u) => u.userId === mkt.userId)!;
    assert.ok(
      tryDecryptTotpBase32Secret(healedMkt.totpSecretEncrypted),
      'corrupt TOTP secret must be auto-healed to a valid encrypted Base32 secret'
    );
    assert.equal(healedMkt.totpEnrolled, false);
    assert.equal(healedMkt.lastUsedTotpStep, null);
    assert.equal(healedMkt.require2fa, false, 'legacy store must undergo one-time default-off flip');
    assert.equal(healed.roles.find((r) => r.roleSlug === 'vendor')!.require2fa, false);
    assert.ok(healed.twoFactorDefaultOffRepairV3At, 'V3 repair timestamp must be stamped');
    assert.equal(healed.consumedRecoveryTokens?.['test-digest-abc'], dirty.consumedRecoveryTokens['test-digest-abc']);

    // Subsequent voluntary opt-in must NOT be overwritten by a second readAdminStore().
    healedMkt.require2fa = true;
    healedMkt.totpEnrolled = true;
    writeAdminStore(healed);
    const reread = readAdminStore();
    assert.equal(reread.users.find((u) => u.userId === mkt.userId)!.require2fa, true);
  } finally {
    if (prevPb2fa === undefined) delete process.env.PANCHABINDU_REQUIRE_2FA_BY_DEFAULT;
    else process.env.PANCHABINDU_REQUIRE_2FA_BY_DEFAULT = prevPb2fa;
    if (prevPg2fa === undefined) delete process.env.PANCHAGARH_REQUIRE_2FA_BY_DEFAULT;
    else process.env.PANCHAGARH_REQUIRE_2FA_BY_DEFAULT = prevPg2fa;
    writeAdminStore(snapshot);
  }
});

test('authenticateAdminUser self-heals corrupt enrolled TOTP into first-login gate and TOTP supports Bangla digits + +-60s window with replay protection', async () => {
  const { readAdminStore, writeAdminStore, authenticateAdminUser } = await import('./phase4a-service');
  const {
    generateUniqueTotpSecret,
    generateTotpCode,
    normalizeTotpInput,
    verifyTotpWithReplayGuard,
    hashPassword,
  } = await import('../security/crypto-session');

  // 1. normalizeTotpInput & window=2 (+-60s) + replay rejection
  assert.equal(normalizeTotpInput(' ১২৩-৪৫৬ '), '123456');
  assert.equal(normalizeTotpInput('ABCD-1234'), 'ABCD-1234');

  const secret = generateUniqueTotpSecret();
  const baseMs = 1_760_000_000_000;
  const minus60Code = generateTotpCode(secret, baseMs - 60_000);
  const minus90Code = generateTotpCode(secret, baseMs - 90_000);
  const banglaMinus60 = minus60Code.replace(/\d/g, (d) => String.fromCharCode(0x09e6 + Number(d)));

  const okDrift = verifyTotpWithReplayGuard({
    base32Secret: secret,
    token: banglaMinus60,
    timestampMs: baseMs,
  });
  assert.equal(okDrift.valid, true, '+-60s drift (window=2) with Bangla digits must succeed');

  const replayBlocked = verifyTotpWithReplayGuard({
    base32Secret: secret,
    token: banglaMinus60,
    lastUsedStep: okDrift.matchedStep,
    timestampMs: baseMs,
  });
  assert.equal(replayBlocked.valid, false, 'replaying the same step must remain blocked');

  const tooOldDrift = verifyTotpWithReplayGuard({
    base32Secret: secret,
    token: minus90Code,
    timestampMs: baseMs,
  });
  assert.equal(tooOldDrift.valid, false, '-90s drift outside window=2 must be rejected');

  // 2. Corrupt enrolled TOTP secret self-heals into first-login gate with fresh QR URI
  const snapshot = structuredClone(readAdminStore());
  try {
    const store = readAdminStore();
    const user = store.users.find((u) => u.roleSlug === 'packaging_manager')!;
    user.passwordHash = hashPassword('CorruptTotp#2026!');
    user.mustChangePassword = false;
    user.require2fa = true;
    user.totpEnrolled = true;
    user.totpSecretEncrypted = 'enc:v1:badiv:badtag:badcipher';
    user.failedLoginAttempts = 0;
    user.lockedUntilIso = null;
    writeAdminStore(store);

    const login = authenticateAdminUser({
      username: user.username,
      password: 'CorruptTotp#2026!',
    });
    assert.equal(login.success, true, login.errorBn);
    assert.equal(login.requiresFirstLoginGate, true);
    assert.ok(login.totpSetupUri?.startsWith('otpauth://totp/'));
  } finally {
    writeAdminStore(snapshot);
  }
});

test('customer loginPasswordCustomer self-heals corrupt TOTP secret when default 2FA is off without crashing 500', async () => {
  const {
    registerPasswordCustomer,
    loginPasswordCustomer,
    startCustomerMfaSetup,
    enableCustomerMfa,
    generateTotpCode,
  } = await import('../security/crypto-session');
  const fs = await import('node:fs');
  const path = await import('node:path');
  const prevPb2fa = process.env.PANCHABINDU_REQUIRE_2FA_BY_DEFAULT;
  const prevPg2fa = process.env.PANCHAGARH_REQUIRE_2FA_BY_DEFAULT;
  delete process.env.PANCHABINDU_REQUIRE_2FA_BY_DEFAULT;
  delete process.env.PANCHAGARH_REQUIRE_2FA_BY_DEFAULT;

  try {
    const uniquePhone = `017${String(Math.floor(10_000_000 + Math.random() * 89_999_999))}`;
    const reg = registerPasswordCustomer({
      fullName: 'Corrupt Customer MFA',
      phone: uniquePhone,
      email: `corrupt-mfa-${uniquePhone}@panchabindu.test`,
      password: 'CustomerPass#2026!',
    });
    assert.equal(reg.success, true);

    const started = startCustomerMfaSetup(reg.session, { currentPassword: 'CustomerPass#2026!' });
    assert.equal(started.success, true);
    const enabled = enableCustomerMfa(reg.session, {
      currentPassword: 'CustomerPass#2026!',
      totpCode: generateTotpCode(started.manualSecret!),
    });
    assert.equal(enabled.success, true);

    // Corrupt the persisted customer TOTP ciphertext directly in the session store
    const sessionStorePath = path.join(process.cwd(), '.data', 'erp-security-sessions.json');
    const raw = JSON.parse(fs.readFileSync(sessionStorePath, 'utf8')) as {
      customerPrincipals: Array<{ phone: string; totpSecretEncrypted?: string }>;
    };
    const target = raw.customerPrincipals.find((p) => p.phone === uniquePhone)!;
    target.totpSecretEncrypted = 'enc:v1:dead:beef:corrupted';
    fs.writeFileSync(sessionStorePath, JSON.stringify(raw, null, 2));

    const login = loginPasswordCustomer(uniquePhone, 'CustomerPass#2026!');
    assert.equal(login.success, true, 'corrupt customer TOTP must self-heal when default 2FA is off');
  } finally {
    if (prevPb2fa === undefined) delete process.env.PANCHABINDU_REQUIRE_2FA_BY_DEFAULT;
    else process.env.PANCHABINDU_REQUIRE_2FA_BY_DEFAULT = prevPb2fa;
    if (prevPg2fa === undefined) delete process.env.PANCHAGARH_REQUIRE_2FA_BY_DEFAULT;
    else process.env.PANCHAGARH_REQUIRE_2FA_BY_DEFAULT = prevPg2fa;
  }
});

test('createSmartAdminOrder blocks combined promo + manual discount exceeding role cap without creating an orphan order, and preserves exact profit parity on valid manual discount', async () => {
  const { applyBasisPointsHalfUp, calculateAutoNetProfit, calculateDeliveryCharge } = await import('../money');
  const { getEffectiveDistrictDeliveryRates } = await import('../db/repository');
  const superActor = getActorSecurityContext('usr-super-admin')!;
  const limitedActor = {
    ...superActor,
    maxDiscountBp: 500, // 5% hard role limit
  };

  const stateBefore = readErpState();
  const orderCountBefore = stateBefore.orders.length;

  // Attempt a 10% manual discount (> 5% role cap) -> MUST be rejected BEFORE creating any order
  const rejected = createSmartAdminOrder(limitedActor, {
    idempotencyKey: `smart-cap-reject-${Date.now()}`,
    customerName: 'ক্যাপ রিজেক্ট টেস্ট',
    customerPhone: '01718889901',
    districtId: 47,
    upazilaId: 365,
    streetAddress: 'বাড়ি ১০, রোড ৪, ধানমন্ডি',
    landmark: '',
    source: 'facebook',
    deliveryMethod: 'courier',
    paymentMethod: 'cod',
    advancePaidPoisha: 0,
    customerNote: '',
    internalStaffNote: '',
    duplicateOverrideReason: 'Role cap rejection test',
    customDiscountPoisha: 50000, // ৳500 (> 5% of single item)
    items: [
      {
        productId: '00000000-0000-4000-8000-000000000101',
        variantId: '00000000-0000-4000-8000-000000000201',
        quantity: 1,
      },
    ],
  });
  assert.equal(rejected.success, false, 'Expected discount above role cap to be rejected');
  assert.equal(
    readErpState().orders.length,
    orderCountBefore,
    'Rejected discount must not leave an orphan order in ERP state',
  );

  // Now submit a valid manual discount (৳20 = 2000 poisha) and verify exact profit parity
  const validRes = createSmartAdminOrder(superActor, {
    idempotencyKey: `smart-profit-parity-${Date.now()}`,
    customerName: 'প্রফিট প্যারিটি টেস্ট',
    customerPhone: '01718889902',
    districtId: 47,
    upazilaId: 365,
    streetAddress: 'বাড়ি ১২, রোড ৫, ধানমন্ডি',
    landmark: '',
    source: 'whatsapp',
    deliveryMethod: 'courier',
    paymentMethod: 'cod',
    advancePaidPoisha: 0,
    customerNote: 'কল দিয়ে আসবেন',
    internalStaffNote: '',
    duplicateOverrideReason: 'Profit parity test',
    customDiscountPoisha: 2000,
    items: [
      {
        productId: '00000000-0000-4000-8000-000000000101',
        variantId: '00000000-0000-4000-8000-000000000201',
        quantity: 1,
      },
    ],
  });
  assert.equal(validRes.success, true, validRes.errorBn);
  const afterState = readErpState();
  const created = afterState.orders.find((o) => o.orderNo === validRes.orderNo)!;
  assert.ok(created, 'Expected valid smart order to be persisted');
  assert.equal(created.discountPoisha, 2000);

  const rates = getEffectiveDistrictDeliveryRates(
    created.districtId,
    afterState.siteSettings.bdPostDefaultPerKgPoisha,
  );
  const deliveryEval = calculateDeliveryCharge({
    method: created.deliveryMethod,
    totalWeightGrams: Math.max(100, created.totalWeightGrams || 500),
    orderSubtotalPoisha: created.subtotalPoisha,
    freeDeliveryThresholdPoisha: afterState.siteSettings.freeDeliveryThresholdPoisha,
    isGlobalFreeDelivery:
      afterState.siteSettings.globalFreeDelivery || rates.isFreeDeliveryDistrict,
    isAllItemsFreeDelivery: created.deliveryMethod === 'free',
    courierBaseRate1KgPoisha: rates.base1KgPoisha,
    courierExtraPerKgPoisha: rates.extraPerKgPoisha,
    bdPostPerKgPoisha: rates.bdPostPerKgPoisha,
  });
  const expectedCodFee = applyBasisPointsHalfUp(created.codCollectablePoisha, 100);
  const expectedDeliverySubsidy = Math.max(
    0,
    deliveryEval.actualCourierCostPoisha - created.deliveryChargePoisha,
  );
  const expectedProfit = calculateAutoNetProfit({
    grossDeliveredSalesPoisha: created.subtotalPoisha,
    supplierPayablePoisha: created.snapTotalSupplierPayablePoisha ?? 0,
    promoDiscountPoisha: created.discountPoisha,
    adSpendPoisha: 0,
    packagingCostPoisha: afterState.siteSettings.defaultPackagingCostPoisha ?? 0,
    unrecoveredCourierChargePoisha: expectedDeliverySubsidy,
    returnLossPoisha: 0,
    damageLossPoisha: 0,
    otherExpensePoisha: expectedCodFee,
  }).netProfitPoisha;

  assert.equal(
    created.estimatedNetProfitPoisha,
    expectedProfit,
    'Saved estimatedNetProfitPoisha must match exact calculateAutoNetProfit (packaging + subsidy + 1% COD)',
  );
});

test('Smart Order Entry end-to-end connectivity: bKash senderPhone, duplicate TrxID guard, BD Post service type, Orders Table snapshot sync, edit & cancel stock release', async () => {
  const { updateFullOrderDetails, getAdminWorkspaceSnapshot } = await import('./phase4a-service');
  const superActor = getActorSecurityContext('usr-super-admin')!;
  const variantId = '00000000-0000-4000-8000-000000000201';
  const productId = '00000000-0000-4000-8000-000000000101';

  const getVariantStock = () =>
    readErpState()
      .products.flatMap((p) => p.variants)
      .find((v) => v.variantId === variantId)!;

  const reservedBefore = getVariantStock().stockReserved;

  // 1) bKash manual order with a distinct sender phone
  const trxId = `BKSND${Date.now().toString().slice(-6)}`;
  const bkashRes = createSmartAdminOrder(superActor, {
    idempotencyKey: `smart-bkash-sender-${Date.now()}`,
    customerName: 'বিকাশ সেন্ডার টেস্ট',
    customerPhone: '01718889911',
    districtId: 47,
    upazilaId: 365,
    streetAddress: 'বাড়ি ১৮, রোড ২, ধানমন্ডি',
    landmark: '',
    source: 'facebook',
    deliveryMethod: 'courier',
    paymentMethod: 'bkash_manual',
    manualPaymentTrxId: trxId,
    manualPaymentSenderPhone: '01811223344',
    advancePaidPoisha: 10000,
    customerNote: 'আগে কল দিন',
    internalStaffNote: 'প্যাকিং নোট',
    duplicateOverrideReason: 'bKash sender phone connectivity test',
    items: [{ productId, variantId, quantity: 1 }],
  });
  assert.equal(bkashRes.success, true, bkashRes.errorBn);
  assert.equal(getVariantStock().stockReserved, reservedBefore + 1);

  const sub = (readErpState().manualBkashSubmissions ?? []).find(
    (s) => s.orderNo === bkashRes.orderNo && s.trxId === trxId,
  );
  assert.ok(sub, 'Expected manualBkashSubmissions entry for bKash smart order');
  assert.equal(sub.senderPhone, '01811223344', 'Must persist operator-provided manualPaymentSenderPhone');
  assert.equal(sub.senderPhoneMatchesOrderPhone, false, 'Must flag mismatch when sender phone != customer phone');

  // 2) Duplicate bKash TrxID on another order MUST be blocked without leaking reserved stock
  const dupTrxRes = createSmartAdminOrder(superActor, {
    idempotencyKey: `smart-bkash-dup-${Date.now()}`,
    customerName: 'ডুপ্লিকেট TrxID টেস্ট',
    customerPhone: '01718889912',
    districtId: 47,
    upazilaId: 365,
    streetAddress: 'বাড়ি ১৯, রোড ২, ধানমন্ডি',
    landmark: '',
    source: 'whatsapp',
    deliveryMethod: 'courier',
    paymentMethod: 'bkash_manual',
    manualPaymentTrxId: trxId,
    advancePaidPoisha: 10000,
    customerNote: '',
    internalStaffNote: '',
    duplicateOverrideReason: 'Duplicate trx guard check',
    items: [{ productId, variantId, quantity: 1 }],
  });
  assert.equal(dupTrxRes.success, false, 'Duplicate bKash TrxID must be blocked server-side');
  assert.equal(getVariantStock().stockReserved, reservedBefore + 1, 'Rejected duplicate TrxID must not leak stock');

  // 3) BD Post order with GEP service type -> verify sync to Orders Table snapshot -> Edit -> Cancel -> Stock released
  const bdPostRes = createSmartAdminOrder(superActor, {
    idempotencyKey: `smart-bdpost-gep-${Date.now()}`,
    customerName: 'বিডি পোস্ট টেস্ট',
    customerPhone: '01718889913',
    districtId: 47,
    upazilaId: 365,
    streetAddress: 'ডাকঘর সংলগ্ন, সাভার',
    landmark: '',
    source: 'phone_call',
    deliveryMethod: 'post_office',
    bdPostServiceType: 'GEP',
    paymentMethod: 'cod',
    advancePaidPoisha: 0,
    customerNote: '',
    internalStaffNote: '',
    duplicateOverrideReason: 'BD Post GEP test',
    items: [{ productId, variantId, quantity: 2 }],
  });
  assert.equal(bdPostRes.success, true, bdPostRes.errorBn);
  assert.equal(getVariantStock().stockReserved, reservedBefore + 3);

  const snapshot = getAdminWorkspaceSnapshot('usr-super-admin');
  const gridRow = (snapshot.orders ?? []).find((o) => o.orderNo === bdPostRes.orderNo);
  assert.ok(gridRow, 'Smart order must immediately appear in Admin Orders Table snapshot');
  assert.equal(gridRow.courierProvider, 'bd_post');
  assert.equal(gridRow.bdPostServiceType, 'GEP');

  // Edit courier specialInstruction & bdPostServiceType via Order Details API
  const persistedOrd = readErpState().orders.find((o) => o.orderNo === bdPostRes.orderNo)!;
  const persistedLine = readErpState().orderLines.find((l) => l.orderId === persistedOrd.id)!;
  const editRes = updateFullOrderDetails(superActor, {
    ...persistedOrd,
    bdPostServiceType: 'EMS_DAK',
    specialInstruction: 'আপডেটেড নির্দেশনা',
    items: [
      {
        variantId: persistedLine.variantId,
        quantity: persistedLine.quantity,
        unitSalePricePoisha: persistedLine.snapUnitSalePricePoisha,
      },
    ],
  });
  assert.equal(editRes.success, true, editRes.errorBn);
  assert.equal(editRes.order?.bdPostServiceType, 'EMS_DAK');
  assert.equal(editRes.order?.specialInstruction, 'আপডেটেড নির্দেশনা');

  // Cancel both created orders and confirm reserved stock returns cleanly
  const cancelRes = executeOrderGridAction(superActor, {
    orderNos: [bkashRes.orderNo!, bdPostRes.orderNo!],
    actionType: 'update_status',
    newStatus: 'cancelled',
  });
  assert.equal(cancelRes.results.every((r) => r.ok), true, 'Cancel action must succeed');
  const stockAfterCancel = getVariantStock();
  assert.equal(stockAfterCancel.stockReserved, reservedBefore, 'Cancelling smart orders must restore reserved stock cleanly');
  assert.equal(
    stockAfterCancel.stockAvailable,
    stockAfterCancel.stockOnHand - stockAfterCancel.stockReserved,
    'stockAvailable must preserve onHand - reserved invariant after cancel',
  );
});



