import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const originalCwd = process.cwd();
const fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-be-audit-reg-'));
process.chdir(fixtureDir);
process.env.NODE_ENV = 'test';
process.env.APP_URL = 'http://localhost';
process.env.PANCHABINDU_PERSISTENCE = 'json';
process.env.CREDENTIALS_ENCRYPTION_KEY = 'isolated-be-audit-regressions-key-for-testing-2026';

const { ApiRequest } = await import('../../artifacts/api-server/imported/src/lib/http');
const { readErpState, writeErpState, submitManualBkashPayment } = await import(
  '../../artifacts/api-server/imported/src/lib/db/repository'
);
const { RUNTIME_DOCUMENTS } = await import(
  '../../artifacts/api-server/imported/src/lib/db/runtime-persistence'
);
const {
  readAdminStore,
  updateFullOrderDetails,
  updateOrderCourierMeta,
  getActorSecurityContext,
} = await import('../../artifacts/api-server/imported/src/lib/admin/phase4a-service');
const { readPhase4BStore, writePhase4BStore } = await import(
  '../../artifacts/api-server/imported/src/lib/admin/phase4b-service'
);
const { generateSystemBackupSnapshot, getPhase6WorkspaceOverview } = await import(
  '../../artifacts/api-server/imported/src/lib/admin/phase6-service'
);
const { vendorUpsertProduct } = await import(
  '../../artifacts/api-server/imported/src/lib/vendor/vendor-workspace-service'
);
const { setVendorCapabilities } = await import(
  '../../artifacts/api-server/imported/src/lib/vendor/vendor-control'
);
const { completePasswordReset } = await import(
  '../../artifacts/api-server/imported/src/lib/identity/password-reset'
);
const { updateNotificationEmailSettings } = await import(
  '../../artifacts/api-server/imported/src/lib/notifications/admin-email'
);
const {
  ADMIN_SESSION_COOKIE_NAME,
  extractAdminSessionTokenFromRequest,
  verifyOriginAndCsrf,
  createAdminSession,
} = await import('../../artifacts/api-server/imported/src/lib/security/crypto-session');
const { GET: trackOrderGET } = await import(
  '../../artifacts/api-server/imported/app/api/orders/track/[secureToken]/route'
);
const { POST: workspacePOST } = await import(
  '../../artifacts/api-server/imported/app/api/admin/workspace/route'
);
const { getUpazilasByDistrict } = await import(
  '../../artifacts/api-server/imported/src/lib/geo/bd-geocode'
);

function getSuperAdminActor() {
  const adminStore = readAdminStore();
  const user = adminStore.users.find((u) => u.roleSlug === 'super_admin')!;
  return getActorSecurityContext(user.userId)!;
}

function getPackagingActor() {
  const adminStore = readAdminStore();
  const user = adminStore.users.find((u) => u.roleSlug === 'packaging_manager')!;
  return getActorSecurityContext(user.userId)!;
}

test('REG-037: updateFullOrderDetails blocks financial/item mutations on shipped & delivered orders', () => {
  const actor = getSuperAdminActor();
  const state = readErpState();
  const ord = state.orders[0]!;
  ord.status = 'delivered';
  writeErpState(state);

  const lines = readErpState().orderLines.filter((l) => l.orderId === ord.id);
  assert.ok(lines.length > 0);

  const mutated = updateFullOrderDetails(actor, {
    orderNo: ord.orderNo,
    customerName: ord.customerName,
    customerPhone: ord.customerPhone,
    districtId: ord.districtId,
    upazilaId: ord.upazilaId,
    streetAddress: ord.streetAddress,
    landmark: ord.landmark ?? '',
    discountPoisha: ord.discountPoisha + 1000,
    deliveryChargePoisha: ord.deliveryChargePoisha,
    advancePaidPoisha: ord.advancePaidPoisha,
    paymentMethod: ord.paymentMethod,
    paymentStatus: ord.paymentStatus,
    courierProvider: ord.courierProvider,
    status: ord.status,
    source: ord.source,
    items: lines.map((l) => ({
      variantId: l.variantId,
      quantity: l.quantity,
      unitSalePricePoisha: l.snapUnitSalePricePoisha,
    })),
  });
  assert.equal(mutated.success, false);

  const nonAdminCourierEdit = updateOrderCourierMeta(getPackagingActor(), {
    orderNo: ord.orderNo,
    streetAddress: 'Unauthorized post-delivery edit',
  });
  assert.equal(nonAdminCourierEdit.success, false);
});

test('REG-041: vendorUpsertProduct preserves supplierProfitPoisha and blocks SKU-matched price-freeze bypass', () => {
  const erp = readErpState();
  const p4b = readPhase4BStore();
  const vendor = p4b.vendors[0]!;
  vendor.status = 'active';
  writePhase4BStore(p4b);
  setVendorCapabilities(
    vendor.vendorId,
    {
      canCreateProduct: true,
      canEditProduct: true,
      maxActiveProducts: 50,
    },
    getSuperAdminActor().username
  );

  const product = erp.products.find((p) => p.vendorId === vendor.vendorId) ?? erp.products[0]!;
  product.vendorId = vendor.vendorId;
  const v0 = product.variants[0]!;
  v0.supplierCostPoisha = 40000;
  v0.supplierProfitPoisha = 15000;
  v0.supplierPayablePoisha = 55000;
  v0.salePricePoisha = 80000;
  v0.platformMarginPoisha = 25000;
  writeErpState(erp);

  const vendorActor = {
    userId: `usr-vendor-${vendor.vendorId}`,
    username: 'vendor_test',
    displayNameBn: vendor.businessNameBn,
    roleSlug: 'vendor' as const,
    vendorId: vendor.vendorId,
    isActive: true,
    mustChangePassword: false,
    totpEnrolled: true,
    require2fa: false,
    maxDiscountBp: 0,
    maskCustomerPiiForVendor: true,
    permissions: [],
  };

  // 1. Omitting variantId while changing price on existing SKU must be blocked
  const bypassAttempt = vendorUpsertProduct(vendorActor, {
    productId: product.productId,
    categoryId: product.categoryId,
    nameBn: product.nameBn,
    nameEn: product.nameEn,
    descriptionBn: product.descriptionBn,
    descriptionEn: product.descriptionEn,
    images: product.images,
    variants: [
      {
        publicSku: v0.publicSku,
        titleBn: v0.titleBn,
        titleEn: v0.titleEn,
        attributes: v0.attributes,
        supplierCostPoisha: 40000,
        salePricePoisha: 95000,
        weightGrams: v0.weightGrams,
      },
    ],
  });
  assert.equal(bypassAttempt.success, false);

  // 2. Legitimate description edit must preserve admin-set supplierProfitPoisha (15000, not 0)
  const validEdit = vendorUpsertProduct(vendorActor, {
    productId: product.productId,
    categoryId: product.categoryId,
    nameBn: product.nameBn,
    nameEn: product.nameEn,
    descriptionBn: `${product.descriptionBn} আপডেট`,
    descriptionEn: product.descriptionEn,
    images: product.images,
    variants: product.variants.map((v) => ({
      variantId: v.variantId,
      publicSku: v.publicSku,
      titleBn: v.titleBn,
      titleEn: v.titleEn,
      attributes: v.attributes,
      supplierCostPoisha: v.supplierCostPoisha,
      salePricePoisha: v.salePricePoisha,
      weightGrams: v.weightGrams,
    })),
  });
  assert.equal(validEdit.success, true, validEdit.errorBn);
  const after = readErpState()
    .products.find((p) => p.productId === product.productId)!
    .variants.find((v) => v.variantId === v0.variantId)!;
  assert.equal(after.supplierProfitPoisha, 15000);
  assert.equal(after.supplierPayablePoisha, 55000);
  assert.equal(after.platformMarginPoisha, 25000);
});

test('REG-042: completePasswordReset enforces single-use accessToken and invokes revokeRecoveryToken', async () => {
  let revokedToken = '';
  const mockGateway = {
    configured: true,
    async ensureMailbox() {
      return true;
    },
    async sendRecoveryEmail() {
      return { ok: true };
    },
    async verifyRecoveryToken(token: string) {
      return token === 'valid-recovery-jwt-once' ? 'user@example.test' : null;
    },
    async verifyRecoveryOtp() {
      return null;
    },
    async revokeRecoveryToken(token: string) {
      revokedToken = token;
    },
  };

  const first = await completePasswordReset(
    { accessToken: 'valid-recovery-jwt-once', newPassword: 'Strong#Password2026!' },
    {
      gateway: mockGateway,
      rateLimit: () => ({ allowed: true }),
      setStaffPassword: () => ({ success: false, errorBn: 'অ্যাকাউন্ট পাওয়া যায়নি' }),
      setCustomerPassword: () => true,
    }
  );
  assert.equal(first.success, true);
  assert.equal(revokedToken, 'valid-recovery-jwt-once');

  const replay = await completePasswordReset(
    { accessToken: 'valid-recovery-jwt-once', newPassword: 'Another#Password2026!' },
    {
      gateway: mockGateway,
      rateLimit: () => ({ allowed: true }),
      setStaffPassword: () => ({ success: false, errorBn: 'অ্যাকাউন্ট পাওয়া যায়নি' }),
      setCustomerPassword: () => true,
    }
  );
  assert.equal(replay.success, false);
  assert.equal(replay.reason, 'invalid_token');
});

test('REG-024 & REG-027: backup snapshot hashes all 10 runtime docs and abandoned carts resolve real upazilaId', () => {
  const actor = getSuperAdminActor();
  const snapRes = generateSystemBackupSnapshot(actor);
  assert.equal(snapRes.success, true);
  assert.equal(snapRes.snapshot?.documentsCovered, RUNTIME_DOCUMENTS.length);
  assert.equal(Object.keys(snapRes.snapshot?.documentChecksums ?? {}).length, RUNTIME_DOCUMENTS.length);
  assert.ok(snapRes.snapshot?.backupArtifactPath);
  assert.ok(fs.existsSync(path.join(fixtureDir, snapRes.snapshot!.backupArtifactPath!)));

  const erp = readErpState();
  const targetDistrictId = 1; // Dhaka or valid district
  const validUpazilas = getUpazilasByDistrict(targetDistrictId).map((u) => u.id);
  erp.abandonedCarts.push({
    customerPhone: '01799887766',
    customerName: 'Geo Test',
    districtId: targetDistrictId,
    subtotalPoisha: 50000,
    items: [
      {
        productId: erp.products[0]!.productId,
        variantId: erp.products[0]!.variants[0]!.variantId,
        productNameBn: erp.products[0]!.nameBn,
        variantTitleBn: erp.products[0]!.variants[0]!.titleBn,
        quantity: 1,
        unitSalePricePoisha: 50000,
      },
    ],
    updatedAt: new Date().toISOString(),
  });
  writeErpState(erp);

  const overview = getPhase6WorkspaceOverview(actor);
  const synced = overview.abandonedCarts.find((c) => c.customerPhone === '01799887766');
  assert.ok(synced);
  assert.ok(validUpazilas.includes(synced.upazilaId), `Expected real upazila for district ${targetDistrictId}, got ${synced.upazilaId}`);
});

test('REG-046: updateNotificationEmailSettings persists audit log to adminStore', () => {
  const actor = getSuperAdminActor();
  const beforeCount = readAdminStore().auditLogs.length;
  const res = updateNotificationEmailSettings(actor, {
    enabled: false,
    adminEmail: 'owner@example.test',
    fromEmail: 'noreply@example.test',
  });
  assert.equal(res.success, true);
  const afterLogs = readAdminStore().auditLogs;
  assert.equal(afterLogs.length, beforeCount + 1);
  assert.equal(afterLogs[0]?.actionCode, 'NOTIFICATION_EMAIL_SETTINGS_UPDATED');
});

test('REG-049 & REG-050: safe decodeURIComponent & constant-time CSRF check', async () => {
  const badCookieReq = new Request('http://localhost/api/admin/auth', {
    headers: { cookie: `${ADMIN_SESSION_COOKIE_NAME}=%E0%A4%A` },
  });
  assert.equal(extractAdminSessionTokenFromRequest(badCookieReq), undefined);

  const trackRes = await trackOrderGET(
    new ApiRequest('http://localhost/api/orders/track/%E0%A4%A'),
    { params: Promise.resolve({ secureToken: '%E0%A4%A' }) }
  );
  assert.equal(trackRes.status, 400);

  const actor = getSuperAdminActor();
  const session = createAdminSession({
    userId: actor.userId,
    username: actor.username,
    roleSlug: actor.roleSlug,
  });
  const goodReq = new Request('http://localhost/api/admin/workspace', {
    method: 'POST',
    headers: { origin: 'http://localhost', 'x-csrf-token': session.csrfToken },
  });
  assert.equal(verifyOriginAndCsrf(goodReq, session.session).ok, true);

  const badReq = new Request('http://localhost/api/admin/workspace', {
    method: 'POST',
    headers: { origin: 'http://localhost', 'x-csrf-token': 'short' },
  });
  assert.equal(verifyOriginAndCsrf(badReq, session.session).ok, false);
});

test('REG-035 & REG-040: workspace blocks rejected->approved bKash resurrection and hides courierAccountsSummary from packaging_manager', async () => {
  const adminStore = readAdminStore();
  const superAdmin = adminStore.users.find((u) => u.roleSlug === 'super_admin')!;
  const packager = adminStore.users.find((u) => u.roleSlug === 'packaging_manager')!;
  const superSession = createAdminSession({
    userId: superAdmin.userId,
    username: superAdmin.username,
    roleSlug: superAdmin.roleSlug,
  });
  const packagerSession = createAdminSession({
    userId: packager.userId,
    username: packager.username,
    roleSlug: packager.roleSlug,
  });

  // REG-035: seed a rejected manual bKash submission and attempt to move it to under_review / approved
  const erpBefore = readErpState();
  const ord = erpBefore.orders[0]!;
  const subCreate = submitManualBkashPayment({
    orderNo: ord.orderNo,
    senderPhone: '01711112222',
    trxId: 'REG035TRX1',
    submittedAmountPoisha: Math.min(15000, Math.max(100, ord.totalPayablePoisha - ord.advancePaidPoisha)),
    idempotencyKey: 'idem-20260035',
  });
  assert.equal(subCreate.success, true, subCreate.errorBn);
  const erp = readErpState();
  const seededSub = (erp.manualBkashSubmissions ?? []).find((s) => s.trxId === 'REG035TRX1')!;
  assert.ok(seededSub);
  seededSub.status = 'rejected';
  writeErpState(erp);

  const resurrectRes = await workspacePOST(
    new ApiRequest('http://localhost/api/admin/workspace', {
      method: 'POST',
      headers: {
        origin: 'http://localhost',
        cookie: `${ADMIN_SESSION_COOKIE_NAME}=${superSession.token}`,
        'x-csrf-token': superSession.csrfToken,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        operation: 'review_manual_bkash',
        orderNo: ord.orderNo,
        trxId: 'REG035TRX1',
        decision: 'under_review',
      }),
    })
  );
  assert.equal(resurrectRes.status, 400);

  // REG-040: packaging_manager calling upsert_manual_courier_parcel must NOT receive courierAccountsSummary
  const parcelRes = await workspacePOST(
    new ApiRequest('http://localhost/api/admin/workspace', {
      method: 'POST',
      headers: {
        origin: 'http://localhost',
        cookie: `${ADMIN_SESSION_COOKIE_NAME}=${packagerSession.token}`,
        'x-csrf-token': packagerSession.csrfToken,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        operation: 'upsert_manual_courier_parcel',
        orderNo: ord.orderNo,
        courierProvider: 'manual',
        customCourierName: 'Sundarban',
        trackingCode: 'TRK-REG040-1',
        codExpectedPoisha: 50000,
      }),
    })
  );
  const parcelJson = (await parcelRes.json()) as { success?: boolean; courierAccountsSummary?: unknown };
  assert.equal(parcelJson.courierAccountsSummary, undefined);
});

test('REG-043: authenticateAdminUser returns uniform error across unknown user, wrong password, and lockout', async () => {
  const { authenticateAdminUser } = await import(
    '../../artifacts/api-server/imported/src/lib/admin/phase4a-service'
  );
  const unknownRes = authenticateAdminUser({ username: 'nonexistent_ghost_user', password: 'WrongPassword123!' });
  assert.equal(unknownRes.success, false);

  const superAdmin = readAdminStore().users.find((u) => u.roleSlug === 'super_admin')!;
  const wrongPwRes = authenticateAdminUser({ username: superAdmin.username, password: 'WrongPassword123!' });
  assert.equal(wrongPwRes.success, false);
  assert.equal(wrongPwRes.errorBn, unknownRes.errorBn);
  assert.doesNotMatch(wrongPwRes.errorBn ?? '', /\d+\/৫|ব্যর্থ চেষ্টা/);

  // Trigger lockout and verify lockout response does not disclose remaining minutes or username existence
  for (let i = 0; i < 5; i++) {
    authenticateAdminUser({ username: superAdmin.username, password: 'WrongPassword123!' });
  }
  const lockedRes = authenticateAdminUser({ username: superAdmin.username, password: 'WrongPassword123!' });
  assert.equal(lockedRes.success, false);
  assert.equal(lockedRes.errorBn, unknownRes.errorBn);
});

test('REG-047: customer change_password requires TOTP when 2FA enabled and verify_mfa_login locks out after 5 bad attempts', async () => {
  const {
    registerPasswordCustomer,
    startCustomerMfaSetup,
    enableCustomerMfa,
    loginPasswordCustomer,
    changeCustomerPassword,
    completeCustomerMfaLogin,
    generateTotpCode,
  } = await import('../../artifacts/api-server/imported/src/lib/security/crypto-session');

  const reg = registerPasswordCustomer({
    fullName: 'Reg047 Customer',
    email: 'reg047@example.test',
    phone: '01755556666',
    password: 'CustomerPass123',
  });
  assert.equal(reg.success, true);
  if (!reg.success) return;

  const started = startCustomerMfaSetup(reg.session, { currentPassword: 'CustomerPass123' });
  assert.equal(started.success, true);
  if (!started.success || !started.manualSecret) return;
  const code = generateTotpCode(started.manualSecret);
  const enabled = enableCustomerMfa(reg.session, { currentPassword: 'CustomerPass123', totpCode: code });
  assert.equal(enabled.success, true);

  // Without totpCode, changeCustomerPassword must fail when 2FA is enabled
  const noTotp = changeCustomerPassword(reg.session, 'CustomerPass123', 'NewCustomerPass456');
  assert.equal(noTotp, false);

  // Per-challenge lockout on completeCustomerMfaLogin after 5 invalid attempts
  const loginRes = loginPasswordCustomer('reg047@example.test', 'CustomerPass123');
  assert.equal('requiresTotp' in loginRes && loginRes.requiresTotp, true);
  if (!('mfaChallengeToken' in loginRes) || !loginRes.mfaChallengeToken) return;
  const challengeToken = loginRes.mfaChallengeToken;
  for (let i = 0; i < 5; i++) {
    const attempt = completeCustomerMfaLogin(challengeToken, '000000');
    assert.equal(attempt.success, false);
  }
  const sixth = completeCustomerMfaLogin(challengeToken, '000000');
  assert.equal(sixth.success, false);
  assert.match(sixth.errorBn ?? '', /অনেকবার ভুল 2FA/);
});

test('REG-048: customer return request persists reason/details and cancellation decrements totalSoldCount', async () => {
  const { submitCustomerReturnRequest } = await import(
    '../../artifacts/api-server/imported/src/lib/storefront/phase6-storefront-engine'
  );
  const { requestOrderCancellation } = await import(
    '../../artifacts/api-server/imported/src/lib/db/repository'
  );

  const erp = readErpState();
  const deliveredOrder = erp.orders[0]!;
  deliveredOrder.status = 'delivered';
  writeErpState(erp);

  const retRes = submitCustomerReturnRequest({
    orderNo: deliveredOrder.orderNo,
    secureTrackingToken: deliveredOrder.secureTrackingToken,
    reasonCode: 'damaged_in_transit',
    detailsBn: 'প্যাকেট ছেঁড়া অবস্থায় এসেছে',
  });
  assert.equal(retRes.success, true);
  const updatedDelivered = readErpState().orders.find((o) => o.orderNo === deliveredOrder.orderNo) as
    | (typeof deliveredOrder & { customerReturnRequest?: { reasonCode: string; detailsBn: string } })
    | undefined;
  assert.equal(updatedDelivered?.customerReturnRequest?.reasonCode, 'damaged_in_transit');
  assert.equal(updatedDelivered?.customerReturnRequest?.detailsBn, 'প্যাকেট ছেঁড়া অবস্থায় এসেছে');

  // Cancellation decrements totalSoldCount
  const erp2 = readErpState();
  const cancelOrd = erp2.orders.find((o) => o.orderNo !== deliveredOrder.orderNo) ?? erp2.orders[0]!;
  cancelOrd.status = 'pending_confirmation';
  const line = erp2.orderLines.find((l) => l.orderId === cancelOrd.id)!;
  const prod = erp2.products.find((p) => p.variants.some((v) => v.variantId === line.variantId))!;
  const variant = prod.variants.find((v) => v.variantId === line.variantId)!;
  variant.stockReserved = Math.max(variant.stockReserved, line.quantity);
  prod.totalSoldCount = 10;
  writeErpState(erp2);

  const cancelRes = requestOrderCancellation({
    orderNo: cancelOrd.orderNo,
    customerPhone: cancelOrd.customerPhone,
    reasonBn: 'মতামত পরিবর্তন',
  });
  assert.equal(cancelRes.success, true, cancelRes.errorBn);
  const prodAfter = readErpState().products.find((p) => p.productId === prod.productId)!;
  assert.equal(prodAfter.totalSoldCount, 10 - line.quantity);
});

test('REG-051 & REG-018: system-health reports real managed bucket names and remittance CSV rejects malformed amounts', async () => {
  const { GET: systemHealthGET } = await import(
    '../../artifacts/api-server/imported/app/api/admin/system-health/route'
  );
  const { parseAndReconcileCourierRemittanceCsv } = await import(
    '../../artifacts/api-server/imported/src/lib/admin/phase6-service'
  );

  const prevUrl = process.env.SUPABASE_URL;
  const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'isolated-health-key-2026';
  try {
    const adminStore = readAdminStore();
    const superAdmin = adminStore.users.find((u) => u.roleSlug === 'super_admin')!;
    const sess = createAdminSession({
      userId: superAdmin.userId,
      username: superAdmin.username,
      roleSlug: superAdmin.roleSlug,
    });
    const res = await systemHealthGET(
      new ApiRequest('http://localhost/api/admin/system-health', {
        headers: { cookie: `${ADMIN_SESSION_COOKIE_NAME}=${sess.token}` },
      })
    );
    assert.equal(res.status, 200);
    const json = (await res.json()) as { checks?: Array<{ key: string; detailEn?: string }> };
    const mediaCheck = json.checks?.find((c) => c.key === 'media_storage');
    assert.match(mediaCheck?.detailEn ?? '', /public-catalog-media/);
    assert.match(mediaCheck?.detailEn ?? '', /product-staging/);
    assert.match(mediaCheck?.detailEn ?? '', /private-ops-evidence/);
  } finally {
    if (prevUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
  }

  // REG-018: malformed CSV amount must fail closed instead of silently coercing to 0
  const actor = getSuperAdminActor();
  const badCsv = parseAndReconcileCourierRemittanceCsv(actor, {
    provider: 'pathao',
    settlementBatchRef: 'BATCH-REG018-BAD',
    csvText: 'order_no,consignment_id,remitted_bdt,courier_fee_bdt\nORD-1,CN-1,not-a-number,70',
  });
  assert.equal(badCsv.success, false);
});

test('ADMIN-SEC-01: authenticateAdminUser dummy hash uses real scrypt$16384$8$1 format (no instant timing short-circuit)', async () => {
  const { authenticateAdminUser } = await import(
    '../../artifacts/api-server/imported/src/lib/admin/phase4a-service'
  );
  const { hashPassword, verifyPassword } = await import(
    '../../artifacts/api-server/imported/src/lib/security/crypto-session'
  );

  // Verify the source dummy hash matches the scrypt$N$r$p$<salt>$<derived> format required by verifyPassword
  const phase4aSrc = fs.readFileSync(
    path.join(originalCwd, 'artifacts/api-server/imported/src/lib/admin/phase4a-service.ts'),
    'utf8'
  );
  assert.doesNotMatch(phase4aSrc, /DUMMY_PASSWORD_HASH\s*=\s*['"]scrypt:/);
  assert.match(phase4aSrc, /scrypt\$16384\$8\$1\$00112233445566778899aabbccddeeff\$/);

  // Measure real scrypt baseline vs unknown-user auth to ensure scryptSync executes on unknown users
  const realHash = hashPassword('BaselineMeasurePass#2026!');
  const tReal0 = performance.now();
  verifyPassword('WrongPassword123!', realHash);
  const realElapsedMs = performance.now() - tReal0;

  const tUnknown0 = performance.now();
  const res = authenticateAdminUser({
    username: 'definitely_nonexistent_timing_probe_user',
    password: 'WrongPassword123!',
  });
  const unknownElapsedMs = performance.now() - tUnknown0;
  assert.equal(res.success, false);
  // Real scryptSync(16384,8,1) takes several milliseconds; instant format-reject returns in < 0.2ms.
  assert.ok(
    unknownElapsedMs >= Math.min(2, realElapsedMs * 0.25),
    `Expected unknown-user auth (${unknownElapsedMs.toFixed(2)}ms) to run real scryptSync (baseline ${realElapsedMs.toFixed(2)}ms)`
  );
});

test('ADMIN-SEC-02: createSmartAdminOrder preserves exact multi-line discount/margin invariants and rejects duplicate bKash TrxID', async () => {
  const { createSmartAdminOrder } = await import(
    '../../artifacts/api-server/imported/src/lib/admin/phase4a-service'
  );
  const actor = getSuperAdminActor();
  const state = readErpState();
  const activeProducts = state.products.filter((p) => p.status === 'active' && p.variants.length > 0);
  assert.ok(activeProducts.length >= 2, 'Fixture must have at least 2 active products');
  const v1 = activeProducts[0]!.variants[0]!;
  const v2 = activeProducts[1]!.variants[0]!;
  v1.stockAvailable = Math.max(v1.stockAvailable, 20);
  v2.stockAvailable = Math.max(v2.stockAvailable, 20);
  writeErpState(state);

  const line1Margin = Math.max(0, v1.platformMarginPoisha * 2);
  const line2Margin = Math.max(0, v2.platformMarginPoisha * 1);
  // Choose a custom discount that spans across BOTH lines so allocation crosses the line1 margin boundary
  const customDiscountPoisha = line1Margin + Math.min(1000, Math.floor(line2Margin / 2));
  assert.ok(customDiscountPoisha > line1Margin && customDiscountPoisha <= line1Margin + line2Margin);

  const upazilas = getUpazilasByDistrict(47);
  const upazilaId = upazilas[0]!.id;
  const uniqueTrx = 'BKSMART2026SEC02';

  const created = createSmartAdminOrder(actor, {
    customerName: 'Smart Discount Test',
    customerPhone: '01788112233',
    districtId: 47,
    upazilaId,
    streetAddress: 'House 12, Road 4, Dhanmondi, Dhaka',
    landmark: 'Near Park',
    deliveryMethod: 'courier',
    paymentMethod: 'bkash_manual',
    manualPaymentTrxId: uniqueTrx,
    advancePaidPoisha: 0,
    source: 'phone_call',
    customerNote: '',
    internalStaffNote: '',
    idempotencyKey: 'smart-sec02-multi-line-01',
    duplicateOverrideReason: 'Audit verification test',
    customDiscountPoisha,
    items: [
      { productId: activeProducts[0]!.productId, variantId: v1.variantId, quantity: 2 },
      { productId: activeProducts[1]!.productId, variantId: v2.variantId, quantity: 1 },
    ],
  });
  assert.equal(created.success, true, created.errorBn);
  assert.ok(created.orderNo);

  const after = readErpState();
  const ord = after.orders.find((o) => o.orderNo === created.orderNo)!;
  const lines = after.orderLines.filter((l) => l.orderId === ord.id);
  assert.equal(lines.length, 2);
  assert.equal(ord.discountPoisha, customDiscountPoisha);

  const sumLineDiscount = lines.reduce((sum, l) => sum + l.lineDiscountPoisha, 0);
  assert.equal(sumLineDiscount, ord.discountPoisha, 'sum(line.lineDiscountPoisha) must equal ord.discountPoisha');
  for (const l of lines) {
    const grossMargin = Math.max(0, l.snapPlatformMarginPoisha * l.quantity);
    assert.ok(l.lineDiscountPoisha >= 0 && l.lineDiscountPoisha <= grossMargin);
    assert.equal(l.lineNetPlatformMarginPoisha, grossMargin - l.lineDiscountPoisha);
  }
  const sub = (after.manualBkashSubmissions ?? []).find((s) => s.orderNo === ord.orderNo);
  assert.ok(sub, 'Expected pending manual bKash submission record');
  assert.equal(sub.expectedPayablePoisha, ord.totalPayablePoisha);
  assert.ok(sub.submittedAmountPoisha <= ord.totalPayablePoisha);

  // Duplicate manual bKash TrxID on a second Smart Order must be rejected (case/whitespace insensitive)
  const dupAttempt = createSmartAdminOrder(actor, {
    customerName: 'Smart Dup Trx Test',
    customerPhone: '01788112244',
    districtId: 47,
    upazilaId,
    streetAddress: 'House 99, Road 7, Uttara, Dhaka',
    landmark: 'Near Sector 7',
    deliveryMethod: 'courier',
    paymentMethod: 'bkash_manual',
    manualPaymentTrxId: `  ${uniqueTrx.toLowerCase()}  `,
    advancePaidPoisha: 0,
    source: 'whatsapp',
    customerNote: '',
    internalStaffNote: '',
    idempotencyKey: 'smart-sec02-dup-trx-02',
    items: [{ productId: activeProducts[0]!.productId, variantId: v1.variantId, quantity: 1 }],
  });
  assert.equal(dupAttempt.success, false);
  assert.match(dupAttempt.errorBn ?? '', /ডুপ্লিকেট|ব্যবহৃত/);
});

test('ADMIN-SEC-03: /api/admin/workspace blocks nagad_manual on create_smart_order and rejects stale-role sessions', async () => {
  const { GET: workspaceGET } = await import(
    '../../artifacts/api-server/imported/app/api/admin/workspace/route'
  );
  const { GET: commissionsGET } = await import(
    '../../artifacts/api-server/imported/app/api/admin/vendor-commissions/route'
  );

  const adminStore = readAdminStore();
  const superAdmin = adminStore.users.find((u) => u.roleSlug === 'super_admin')!;
  const packaging = adminStore.users.find((u) => u.roleSlug === 'packaging_manager')!;

  // 1. Stale role session (session claims super_admin, stored actor is packaging_manager) must fail closed 403
  const staleSess = createAdminSession({
    userId: packaging.userId,
    username: packaging.username,
    roleSlug: 'super_admin',
  });
  const staleWsRes = await workspaceGET(
    new ApiRequest('http://localhost/api/admin/workspace', {
      headers: { cookie: `${ADMIN_SESSION_COOKIE_NAME}=${staleSess.token}` },
    })
  );
  assert.equal(staleWsRes.status, 403);

  const staleCommRes = await commissionsGET(
    new ApiRequest('http://localhost/api/admin/vendor-commissions', {
      headers: { cookie: `${ADMIN_SESSION_COOKIE_NAME}=${staleSess.token}` },
    })
  );
  assert.equal(staleCommRes.status, 403);

  // 2. create_smart_order with excluded paymentMethod nagad_manual must fail closed 403
  const validSess = createAdminSession({
    userId: superAdmin.userId,
    username: superAdmin.username,
    roleSlug: superAdmin.roleSlug,
  });
  const state = readErpState();
  const activeProduct = state.products.find((p) => p.status === 'active')!;
  const variant = activeProduct.variants[0]!;
  const upazilaId = getUpazilasByDistrict(47)[0]!.id;

  const nagadRes = await workspacePOST(
    new ApiRequest('http://localhost/api/admin/workspace', {
      method: 'POST',
      headers: {
        origin: 'http://localhost',
        cookie: `${ADMIN_SESSION_COOKIE_NAME}=${validSess.token}`,
        'x-csrf-token': validSess.csrfToken,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        operation: 'create_smart_order',
        orderInput: {
          customerName: 'Nagad Blocked Customer',
          customerPhone: '01788112299',
          districtId: 47,
          upazilaId,
          streetAddress: 'House 5, Road 2, Mirpur, Dhaka',
          landmark: 'Near Metro',
          deliveryMethod: 'courier',
          paymentMethod: 'nagad_manual',
          manualPaymentTrxId: 'NGDBLOCKED99',
          advancePaidPoisha: 10000,
          source: 'phone_call',
          idempotencyKey: 'smart-sec03-nagad-blocked-01',
          items: [{ productId: activeProduct.productId, variantId: variant.variantId, quantity: 1 }],
        },
      }),
    })
  );
  assert.equal(nagadRes.status, 403);
});

test.after(() => {
  process.chdir(originalCwd);
  try {
    fs.rmSync(fixtureDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  } catch {
    // Ignore transient Windows handle lock on OS temp dir cleanup
  }
});
