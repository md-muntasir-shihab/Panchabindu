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

test('full PDF continues audit-heavy reports and customer PDF excludes internal audit data', async () => {
  const { readErpState } = await import('../db/repository');
  const { readAdminStore, writeAdminStore, appendImmutableAuditLog } = await import('./admin-store');
  const { buildSingleOrderPdf } = await import('./print-v2-service');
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
  const full = await buildSingleOrderPdf(ctx, orderNo, 'full');
  assert.ok(full.pageCount > 2, 'long reports continue rather than dropping private audit data');
  const activity = full.document.page2?.activityLog ?? [];
  assert.equal(activity.filter((entry) => entry.actionCode.startsWith('ACTIVITY_TEST_')).length, 55);
  assert.ok(!activity.some((entry) => entry.actionCode === 'OTHER_ORDER_PRIVATE_TEST'));
  const customer = await buildSingleOrderPdf(ctx, orderNo, 'customer');
  assert.equal(customer.document.page2, undefined);
  assert.equal(customer.includedPage2, false);
});

test('order PDF uses linked remittance records without mixing batch or parcel estimates', async () => {
  const { readErpState } = await import('../db/repository');
  const { recordManualCourierRemittance, readPhase4BStore, writePhase4BStore, orderLinkedRemittances, generateOrderPrintSlips } = await import('./phase4b-service');
  const { summarizePrintedCourierSettlement } = await import('./print-courier-settlement');
  const order = readErpState().orders[0]!;
  const orderNo = order.orderNo;
  const expectedCodPoisha = order.codCollectablePoisha;
  const before = generateOrderPrintSlips(ctx, { orderNos: [orderNo], recordPrint: false });
  assert.equal(before.slips[0]?.internalPart3?.accountingSummary?.actualCourierCostPoisha, null, 'expected COD or parcel status must not imply a recorded fee');
  const first = recordManualCourierRemittance(ctx, {
    isStandalone: false, orderNo, courierProvider: 'steadfast', settlementRef: 'TEST-PART-1',
    paymentChannelBn: 'bank', expectedCodPoisha, courierFeeDeductedPoisha: 13000,
    adjustmentPoisha: 0, remittedAmountPoisha: expectedCodPoisha - 13000 - 3000,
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

test('order amendment syncs customer, courier, supplier and totals into regenerated PDF inputs', async () => {
  const { createSmartAdminOrder, updateFullOrderDetails } = await import('./phase4a-service');
  const { withRuntimePersistence } = await import('../db/runtime-persistence');
  const { readErpState } = await import('../db/repository');
  const { buildSingleOrderPdf } = await import('./print-v2-service');
  const productId = '00000000-0000-4000-8000-000000000101';
  const variantId = '00000000-0000-4000-8000-000000000201';
  const created = await withRuntimePersistence(() => createSmartAdminOrder(ctx, {
    idempotencyKey: 'print-sync-integration-order', customerName: 'Sync Test Buyer', customerPhone: '01719998877',
    districtId: 47, upazilaId: 365, streetAddress: 'House 18, Road 9, Dhanmondi residential area',
    landmark: 'Near school', source: 'facebook', deliveryMethod: 'courier', paymentMethod: 'cod',
    advancePaidPoisha: 0, customerNote: '', internalStaffNote: '', duplicateOverrideReason: 'Isolated sync test',
    items: [{ productId, variantId, quantity: 1 }],
  }));
  assert.equal(created.success, true, JSON.stringify(created));
  const beforeState = readErpState();
  const order = beforeState.orders.find((o) => o.orderNo === created.orderNo)!;
  const line = beforeState.orderLines.find((l) => l.orderId === order.id)!;
  const before = await buildSingleOrderPdf(ctx, order.orderNo, 'full');
  const changed = await withRuntimePersistence(() => updateFullOrderDetails(ctx, {
    ...order, customerName: 'Sync Updated Buyer', streetAddress: 'House 42, Road 5, Dhanmondi',
    landmark: 'Near market', specialInstruction: 'Call before delivery', postCode: '1205',
    deliveryChargePoisha: 8000, discountPoisha: 0,
    items: [{ productId, variantId, quantity: 2, unitSalePricePoisha: line.snapUnitSalePricePoisha }],
  }));
  assert.equal(changed.success, true, JSON.stringify(changed));
  const afterState = readErpState();
  const saved = afterState.orders.find((o) => o.orderNo === order.orderNo)!;
  const savedLine = afterState.orderLines.find((l) => l.orderId === order.id)!;
  const slipResult = service.generateOrderPrintSlips(ctx, { orderNos: [order.orderNo], recordPrint: false });
  assert.equal(slipResult.success, true);
  const slip = slipResult.slips[0]!;
  const after = await buildSingleOrderPdf(ctx, order.orderNo, 'full');
  const customer = after.document.page1;
  const internal = after.document.page2!;
  assert.notEqual(before.document.page1.customer.name, customer.customer.name);
  assert.equal(customer.customer.name, saved.customerName);
  assert.equal(customer.address.streetAddress, saved.streetAddress);
  assert.equal(customer.address.landmark, saved.landmark);
  assert.equal(customer.notesBn, saved.specialInstruction);
  const { courierProviderLabelBn } = await import('../pdf/order-document-mapper');
  assert.equal(customer.courier.providerBn, courierProviderLabelBn(saved.courierProvider));
  assert.equal(customer.items[0]?.quantity, savedLine.quantity);
  assert.equal(customer.items[0]?.lineTotalPoisha, savedLine.lineSubtotalPoisha);
  assert.equal(customer.totals.subtotalPoisha, saved.subtotalPoisha);
  assert.equal(customer.totals.deliveryChargePoisha, saved.deliveryChargePoisha);
  assert.equal(customer.totals.codCollectablePoisha, saved.codCollectablePoisha);
  assert.equal(internal.lines[0]?.quantity, savedLine.quantity);
  assert.equal(internal.lines[0]?.lineSupplierPayableTotalPoisha, savedLine.snapSupplierPayablePoisha * savedLine.quantity);
  assert.equal(internal.accountingSummary?.totalSupplierPayableEscrowPoisha, slip.internalPart3?.accountingSummary?.totalSupplierPayableEscrowPoisha);
  assert.equal(internal.accountingSummary?.netPlatformRetainedProfitPoisha, slip.internalPart3?.accountingSummary?.netPlatformRetainedProfitPoisha);
  const template = service.updatePrintTemplateConfig(ctx, { checklistItemsBn: ['Sync-specific QC check'], footerNoteBn: 'Sync customer policy note' });
  assert.equal(template.success, true, JSON.stringify(template));
  const templatePdf = await buildSingleOrderPdf(ctx, order.orderNo, 'full');
  assert.deepEqual(templatePdf.document.page2?.checklistItemsBn, ['Sync-specific QC check']);
  assert.equal(templatePdf.document.page1.footerNoteBn, 'Sync customer policy note');
  const settings = service.updatePrintDesignSettings(ctx, { accentHex: '#13579b', fontScale: 1.05, vatOnMarginBps: 700, labels: { page2Accounting: 'Sync accounting label' } });
  assert.equal(settings.success, true, JSON.stringify(settings));
  const designed = await buildSingleOrderPdf(ctx, order.orderNo, 'full');
  assert.equal(designed.design.accentHex, '#13579b');
  assert.equal(designed.design.fontScale, 1.05);
  assert.equal(designed.design.financial.vatOnMarginBps, 700);
  assert.equal(designed.design.labels.page2Accounting, 'Sync accounting label');
  assert.equal(designed.document.page2?.accountingSummary?.netPlatformRetainedProfitPoisha, internal.accountingSummary?.netPlatformRetainedProfitPoisha, 'PDF preview settings must not mutate the accounting result');
  const safe = await buildSingleOrderPdf(ctx, order.orderNo, 'customer');
  assert.equal(safe.document.page2, undefined);
  assert.equal(safe.document.page1.customer.name, customer.customer.name);
  assert.equal(JSON.stringify(safe.document.page1).includes('snapSupplierCostPoisha'), false);
});

test('multi-supplier order slip and PDF agree on per-vendor amounts and customer COD', async () => {
  const { readErpState } = await import('../db/repository');
  const { buildSingleOrderPdf } = await import('./print-v2-service');
  const state = readErpState();
  const order = state.orders.find((item) => item.orderNo === 'ORD-261106-0002')!;
  const lines = state.orderLines.filter((line) => line.orderId === order.id);
  assert.ok(new Set(lines.map((line) => line.vendorId)).size > 1, 'fixture must cover multiple suppliers');
  const result = service.generateOrderPrintSlips(ctx, { orderNos: [order.orderNo], recordPrint: false });
  assert.equal(result.success, true);
  const slip = result.slips[0]!;
  const pdf = await buildSingleOrderPdf(ctx, order.orderNo, 'full');
  const summary = pdf.document.page2!.accountingSummary!;
  assert.equal(pdf.document.page1.totals.codCollectablePoisha, order.codCollectablePoisha);
  assert.equal(summary.codCollectablePoisha, order.codCollectablePoisha);
  assert.equal(summary.totalSupplierPayableEscrowPoisha, lines.reduce((sum, line) => sum + line.snapSupplierPayablePoisha * line.quantity, 0));
  assert.equal(summary.vendorSplitBreakdown.reduce((sum, vendor) => sum + vendor.supplierPayablePoisha, 0), summary.totalSupplierPayableEscrowPoisha);
  assert.equal(summary.vendorSplitBreakdown.length, new Set(lines.map((line) => line.vendorId)).size);
  assert.deepEqual(summary.vendorSplitBreakdown, slip.internalPart3?.accountingSummary?.vendorSplitBreakdown);
});


test('internal print address keeps details without repeating street, locality, landmark or postcode', () => {
  assert.equal(service.formatInternalPrintAddress(['House 1, ঢাকা, ১২০৫, ঢাকা', 'ধানমন্ডি', 'ঢাকা', '1205', 'House 1']), 'House 1, ঢাকা, ১২০৫, ধানমন্ডি');
  assert.equal(service.formatInternalPrintAddress(['Road 5, Road 50', 'Dhaka', 'Dhakkamara']), 'Road 5, Road 50, Dhaka, Dhakkamara');
});
