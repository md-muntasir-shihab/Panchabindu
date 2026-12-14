import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

/**
 * Print snapshots and design settings live in the runtime JSON store, whose path is resolved from
 * the process working directory at module load. This file switches to a temporary directory first,
 * then imports the service, so the test never touches the real `.data` folder.
 */

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'panchabindu-print-'));
process.chdir(tempDir);
// The admin store refuses to read a local identity unless sandbox auth is enabled.
process.env.NODE_ENV = 'test';
process.env.PANCHABINDU_PERSISTENCE = 'json';
process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH = '1';
process.env.CREDENTIALS_ENCRYPTION_KEY = 'test-credentials-encryption-key-32-chars-min';

const service = await import('./phase4b-service');

const ctx = {
  userId: 'usr-test-super',
  username: 'test-admin',
  roleSlug: 'super_admin',
  vendorId: null,
  maskCustomerPiiForVendor: false,
} as unknown as Parameters<typeof service.recordPrintSnapshots>[0];

function readStore(): {
  printSnapshots?: Array<{ orderNo: string; version: number; copyType: string; auditLogId?: string; fileName: string }>;
  printConfigV2?: { layout: { accentHex: string; logoPosition: string }; typography: { fontScale: number } };
} {
  const file = path.join(tempDir, '.data', 'erp-phase4b-store.json');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

test('recordPrintSnapshot stores copy type, file name and audit link, and bumps the version', () => {
  service.recordPrintSnapshot(ctx, 'ORD-1', 'full', 'PB_20261208_ORDER-ORD-1_FULL.pdf', 'hash-1', { a: 1 }, 'aud-1');
  service.recordPrintSnapshot(ctx, 'ORD-1', 'customer', 'PB_20261208_ORDER-ORD-1_CUSTOMER.pdf', 'hash-2', { a: 2 }, 'aud-2');

  const rows = readStore().printSnapshots ?? [];
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.version, 1);
  assert.equal(rows[1]?.version, 2);
  assert.equal(rows[1]?.copyType, 'customer');
  assert.equal(rows[1]?.auditLogId, 'aud-2');
  assert.equal(rows[1]?.fileName, 'PB_20261208_ORDER-ORD-1_CUSTOMER.pdf');
});

test('recordPrintSnapshots writes a whole batch in one go', () => {
  service.recordPrintSnapshots(ctx, [
    { orderNo: 'ORD-2', copyType: 'full', fileName: 'a.pdf', sha256: 'h1', snapshot: {} },
    { orderNo: 'ORD-3', copyType: 'full', fileName: 'b.pdf', sha256: 'h2', snapshot: {} },
  ]);
  const rows = readStore().printSnapshots ?? [];
  assert.equal(rows.filter((row) => row.orderNo === 'ORD-2').length, 1);
  assert.equal(rows.filter((row) => row.orderNo === 'ORD-3').length, 1);
});

test('local snapshot history retains more than 500 records and monotonic versions', () => {
  service.recordPrintSnapshots(ctx, Array.from({ length: 505 }, (_, index) => ({
    orderNo: 'ORD-MANY', copyType: 'full' as const, fileName: `file-${index}.pdf`, sha256: 'test', snapshot: {},
  })));
  const rows = service.listPrintSnapshots('ORD-MANY');
  assert.equal(rows.length, 505);
  assert.equal(rows[0]?.version, 1);
  assert.equal(rows.at(-1)?.version, 505);
  service.recordPrintSnapshot(ctx, 'ORD-MANY', 'full', 'next.pdf', 'test', {});
  assert.equal(service.listPrintSnapshots('ORD-MANY').at(-1)?.version, 506);
});

test('design updates are validated and audited; locked fields cannot be hidden', () => {
  const ok = service.updatePrintDesignSettings(ctx, {
    accentHex: '#0f6bff',
    logoPosition: 'right',
    fontScale: 1.1,
    showNotes: false,
    fields: { customerEmail: false },
  });
  assert.equal(ok.success, true);
  const stored = readStore().printConfigV2;
  assert.equal(stored?.layout.accentHex, '#0f6bff');
  assert.equal(stored?.layout.logoPosition, 'right');
  assert.equal(stored?.typography.fontScale, 1.1);

  const locked = service.updatePrintDesignSettings(ctx, { fields: { customerPhone: false } });
  assert.equal(locked.success, false);

  const badColour = service.updatePrintDesignSettings(ctx, { accentHex: 'blue' });
  assert.equal(badColour.success, false);

  const badScale = service.updatePrintDesignSettings(ctx, { fontScale: 3 });
  assert.equal(badScale.success, false);

  const vendor = service.updatePrintDesignSettings(
    { ...ctx, roleSlug: 'vendor' } as typeof ctx,
    { accentHex: '#000000' },
  );
  assert.equal(vendor.success, false);
});

test('courier config rejects secrets-shaped input and bad tracking templates', () => {
  assert.equal(
    service.upsertCourierConfig(ctx, 'steadfast', { trackingUrlTemplate: 'http://x.test/?id={tracking}' }).success,
    false,
  );
  assert.equal(
    service.upsertCourierConfig(ctx, 'steadfast', { trackingUrlTemplate: 'https://x.test/?id={tracking}' }).success,
    true,
  );
  assert.equal(
    service.upsertCourierConfig(ctx, 'steadfast', { logoDataUrl: 'data:image/jpeg;base64,AAAA' }).success,
    false,
  );
  assert.equal(
    service.upsertCourierConfig({ ...ctx, roleSlug: 'packaging_manager' } as typeof ctx, 'pathao', { isActive: false })
      .success,
    false,
  );
});

test('packaging updates reject unknown statuses and non-boolean checks', () => {
  const ok = service.updateOrderPackaging(ctx, 'ORD-9', {
    status: 'packed',
    qualityChecked: true,
  });
  assert.equal(ok.success, true);
  assert.equal(service.updateOrderPackaging(ctx, 'ORD-9', { status: 'lost' as never }).success, false);
  assert.equal(
    service.updateOrderPackaging(ctx, 'ORD-9', { qualityChecked: 'yes' as never }).success,
    false,
  );
  assert.equal(
    service.updateOrderPackaging({ ...ctx, roleSlug: 'vendor' } as typeof ctx, 'ORD-9', { status: 'packed' })
      .success,
    false,
  );
  const packagingManager = { ...ctx, roleSlug: 'packaging_manager' } as typeof ctx;
  assert.equal(service.updateOrderPackaging(packagingManager, 'ORD-9', { status: 'processing' }).success, true);
  const marketingManager = { ...ctx, roleSlug: 'marketing_manager' } as typeof ctx;
  assert.equal(service.updateOrderPackaging(marketingManager, 'ORD-9', { status: 'processing' }).success, false);
});

test('full PDF rejects audit-heavy overflow and customer PDF excludes internal audit data', async () => {
  const { readErpState } = await import('../db/repository');
  const { readAdminStore, writeAdminStore, appendImmutableAuditLog } = await import('./admin-store');
  const { buildSingleOrderPdf, PrintLayoutOverflowError } = await import('./print-v2-service');
  const orderNo = readErpState().orders[0]!.orderNo;
  const admin = readAdminStore();
  for (let index = 0; index < 55; index++) {
    appendImmutableAuditLog(admin, {
      actorUserId: 'test-user', actorUsername: 'test-actor', actorRole: 'super_admin',
      actionCode: `ACTIVITY_TEST_${index}`, targetType: 'order', targetId: orderNo,
      summaryBn: `Test event ${index}`,
    });
  }
  appendImmutableAuditLog(admin, {
    actorUserId: 'test-user', actorUsername: 'test-actor', actorRole: 'super_admin',
    actionCode: 'OTHER_ORDER_PRIVATE_TEST', targetType: 'order', targetId: 'OTHER-ORDER', summaryBn: 'Other order',
  });
  writeAdminStore(admin);
  await assert.rejects(
    buildSingleOrderPdf(ctx, orderNo, 'full'),
    (error: unknown) => error instanceof PrintLayoutOverflowError && error.actualPageCount > 2 && /PRINT_LAYOUT_OVERFLOW/.test(error.message),
  );
  const customer = await buildSingleOrderPdf(ctx, orderNo, 'customer');
  assert.equal(customer.document.page2, undefined);
  assert.equal(customer.includedPage2, false);
});

test('order PDF uses linked remittance records without mixing batch or parcel estimates', async () => {
  const { readErpState } = await import('../db/repository');
  const { recordManualCourierRemittance, readPhase4BStore, writePhase4BStore, orderLinkedRemittances, generateOrderPrintSlips } = await import('./phase4b-service');
  const { summarizePrintedCourierSettlement } = await import('./print-courier-settlement');
  const orderNo = readErpState().orders[0]!.orderNo;
  const before = generateOrderPrintSlips(ctx, { orderNos: [orderNo], recordPrint: false });
  assert.equal(before.slips[0]?.internalPart3?.accountingSummary?.actualCourierCostPoisha, null, 'expected COD or parcel status must not imply a recorded fee');
  const first = recordManualCourierRemittance(ctx, {
    isStandalone: false, orderNo, courierProvider: 'steadfast', settlementRef: 'TEST-PART-1',
    paymentChannelBn: 'bank', expectedCodPoisha: 81000, courierFeeDeductedPoisha: 13000,
    adjustmentPoisha: 0, remittedAmountPoisha: 65000,
  });
  assert.equal(first.success, true, first.errorBn);
  assert.equal(first.record?.shortPaymentPoisha, 3000);
  const second = recordManualCourierRemittance(ctx, {
    isStandalone: false, orderNo, courierProvider: 'steadfast', settlementRef: 'TEST-PART-2',
    paymentChannelBn: 'bank', expectedCodPoisha: 0, courierFeeDeductedPoisha: 0,
    adjustmentPoisha: 0, remittedAmountPoisha: 3000,
  });
  assert.equal(second.success, true, second.errorBn);
  // A legacy batch record can carry an order number without representing that order alone.
  const store = readPhase4BStore();
  store.courierRemittanceLedger.unshift({ ...first.record!, id: 'batch-test', settlementRef: 'BATCH-TEST', isStandalone: true, courierFeeDeductedPoisha: 99999, remittedAmountPoisha: 99999 });
  writePhase4BStore(store);
  const after = generateOrderPrintSlips(ctx, { orderNos: [orderNo], recordPrint: false });
  const internal = after.slips[0]?.internalPart3;
  assert.equal(internal?.accountingSummary?.actualCourierCostPoisha, 13000);
  const settlements = orderLinkedRemittances(orderNo, readPhase4BStore().courierRemittanceLedger);
  assert.ok(settlements.some((row) => row.settlementRef === 'TEST-PART-1' && row.shortPaymentPoisha === 3000));
  assert.ok(settlements.some((row) => row.settlementRef === 'TEST-PART-2' && row.remittedAmountPoisha === 3000));
  assert.ok(!settlements.some((row) => row.settlementRef === 'BATCH-TEST'));
  assert.equal(summarizePrintedCourierSettlement(orderNo, readPhase4BStore().courierRemittanceLedger).feePoisha, 13000);
  const { buildSingleOrderPdf } = await import('./print-v2-service');
  const customer = await buildSingleOrderPdf(ctx, orderNo, 'customer');
  assert.equal(customer.document.page2, undefined);
});

test('only super admin may build full PDFs, even with print and finance overrides', async () => {
  const { readErpState } = await import('../db/repository');
  const { buildSingleOrderPdf, buildBulkOrderPdf, PrintPermissionError } = await import('./print-v2-service');
  const orderNo = readErpState().orders[0]!.orderNo;
  for (const roleSlug of ['packaging_manager', 'marketing_manager', 'vendor'] as const) {
    const staff = {
      ...ctx, roleSlug,
      customOverrides: { print_engine: { canRead: true }, finance: { canRead: true } },
    };
    await assert.rejects(buildSingleOrderPdf(staff, orderNo, 'full'), PrintPermissionError);
    await assert.rejects(buildBulkOrderPdf(staff, { orderNos: [orderNo], copy: 'full', format: 'zip' }), PrintPermissionError);
  }
});
