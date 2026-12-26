import assert from 'node:assert/strict';
import test from 'node:test';
import { adminRequest, createStaffSession, loginAdmin, readWorkspace, startDisposableServer } from './admin-test-helpers.mjs';

let server;
let owner;
let marketing;
const WORKSPACE = '/api/admin/workspace';
const post = (session, body, options) => adminRequest(server.baseUrl, session, 'POST', WORKSPACE, body, options);
test.before(async () => {
  server = await startDisposableServer({ label: 'finance-api' });
  owner = await loginAdmin(server.baseUrl);
  marketing = await createStaffSession(server.baseUrl, owner);
});
test.after(() => server?.stop());

test('Finance HTTP snapshot reconciles executive sales, liabilities, VAT and pre-tax P&L', async () => {
  const response = await adminRequest(server.baseUrl, owner, 'GET', WORKSPACE);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /private.*no-store/);
  const { moneyMapPnl: pnl, phase7Overview: { executiveAccounting: accounting } } = response.json;
  assert.equal(accounting.totalDeliveredGrossRevenuePoisha, pnl.deliveredGrossSalesPoisha);
  assert.equal(accounting.grossPlatformCommissionEarnedPoisha, pnl.deliveredGrossSalesPoisha - pnl.totalSupplierPayablePoisha);
  assert.equal(accounting.totalPromoAndFlashSubsidyPoisha, pnl.totalPromoDiscountPoisha);
  assert.equal(accounting.totalCourierUnsettledReceivablePoisha, pnl.courierDeliveredUnsettledCodPoisha);
  assert.equal(accounting.totalVendorPendingLiabilityPoisha, pnl.vendorPendingPoisha);
  assert.equal(accounting.totalVendorLockedLiabilityPoisha, pnl.vendorLockedPoisha);
  assert.equal(accounting.totalVendorAvailableLiabilityPoisha, pnl.vendorAvailablePoisha);
  assert.equal(accounting.estimatedVatOnMarginPoisha,
    Math.round(Math.max(0, accounting.grossPlatformCommissionEarnedPoisha - pnl.totalPromoDiscountPoisha) * 0.05));
  assert.equal(accounting.netRetainedPlatformProfitPoisha, pnl.autoNetProfitPoisha - accounting.estimatedVatOnMarginPoisha);
});

test('Marketing may record only ads, no finance/promo writes; Packaging gets no Finance snapshot', async () => {
  const body = { operation: 'add_expense_or_ad', category: 'ad_spend', sourceChannel: 'facebook',
    campaignName: 'Finance audit ad', amountPoisha: 12345, expenseDate: '2026-12-13', noteBn: 'Fixture only' };
  assert.equal((await post(marketing, body)).status, 201);
  assert.equal((await post(marketing, { ...body, category: 'office_ops' })).json.success, false);
  const snapshot = await readWorkspace(server.baseUrl, marketing);
  assert.ok(snapshot.expenses.every((expense) => expense.category === 'ad_spend'));
  assert.equal(snapshot.phase7Overview, null);
  assert.deepEqual(snapshot.promoCodes, []);
  for (const body of [
    { operation: 'execute_customer_refund', orderNo: 'ORD-261106-0002', refundChannel: 'bkash_manual',
      refundAmountPoisha: 1000, refundTrxId: 'DENIED-REF-01', reasonBn: 'Fixture refund' },
    { operation: 'upsert_promo_code', code: 'DENIED', discountType: 'fixed_poisha', value: 1000,
      minOrderSubtotalPoisha: 0, isActive: true },
    { operation: 'create_flash_campaign', campaignCode: 'DENIED', titleBn: 'Fixture', variantId: 'fixture',
      flashDiscountPoisha: 100, maxUnitsQuota: 1 },
  ]) {
    const result = await post(marketing, body);
    assert.ok(result.status === 400 || result.status === 403, result.text);
    assert.equal(result.json.success, false);
  }
  const packaging = await createStaffSession(server.baseUrl, owner, { roleSlug: 'packaging_manager' });
  const packagingSnapshot = await readWorkspace(server.baseUrl, packaging);
  assert.equal(packagingSnapshot.moneyMapPnl, null);
  assert.deepEqual(packagingSnapshot.expenses, []);
});

test('expense rejects invalid money/calendar/CSRF without ledger or P&L mutation; audit log persists on success', async () => {
  const body = { operation: 'add_expense_or_ad', category: 'office_ops', sourceChannel: 'general',
    campaignName: 'Finance audit valid', amountPoisha: 123, expenseDate: '2026-12-13', noteBn: 'Fixture only' };
  const before = await readWorkspace(server.baseUrl, owner);
  for (const patch of [{ expenseDate: '2026-02-30' }, { expenseDate: 'yesterday' }, { amountPoisha: 100.5 },
    { amountPoisha: -100 }, { amountPoisha: Number.MAX_SAFE_INTEGER + 1 }, { campaignName: ' ' },
    { unexpectedField: true }]) {
    const result = await post(owner, { ...body, ...patch });
    assert.equal(result.status, 400, JSON.stringify(patch));
    assert.equal(result.json.success, false);
  }
  assert.equal((await post(owner, body, { csrf: false })).status, 403);
  const unchanged = await readWorkspace(server.baseUrl, owner);
  assert.deepEqual(unchanged.expenses, before.expenses);
  assert.deepEqual(unchanged.moneyMapPnl, before.moneyMapPnl);
  const saved = await post(owner, body);
  assert.equal(saved.status, 201, saved.text);
  const after = await readWorkspace(server.baseUrl, owner);
  assert.equal(after.moneyMapPnl.autoNetProfitPoisha, before.moneyMapPnl.autoNetProfitPoisha - 123);
  assert.equal(after.phase7Overview.executiveAccounting.netRetainedPlatformProfitPoisha,
    before.phase7Overview.executiveAccounting.netRetainedPlatformProfitPoisha - 123);
  assert.ok(after.auditLogs.some((entry) => entry.actionCode === 'EXPENSE_OR_AD_SPEND_RECORDED' && entry.targetId === saved.json.record.id));
});

test('promo create/pause/resume round-trips without changing expiry/eligibility; invalid caps rejected', async () => {
  const body = { operation: 'upsert_promo_code', code: 'FINANCE123', discountType: 'percentage_bp', value: 1250,
    minOrderSubtotalPoisha: 10000, maxDiscountCapPoisha: 12345, isActive: true };
  assert.equal((await post(owner, body)).status, 200);
  const original = (await readWorkspace(server.baseUrl, owner)).promoCodes.find((promo) => promo.code === body.code);
  assert.equal(original.expiresAt, null);
  for (const isActive of [false, true]) {
    const result = await post(owner, { ...body, isActive });
    assert.equal(result.status, 200, result.text);
    assert.deepEqual((await readWorkspace(server.baseUrl, owner)).promoCodes.find((promo) => promo.code === body.code),
      { ...original, isActive });
  }
  for (const patch of [{ value: 10001 }, { maxDiscountCapPoisha: -1 }, { maxDiscountCapPoisha: 0 }]) {
    const result = await post(owner, { ...body, ...patch });
    assert.equal(result.status, 400);
    assert.equal(result.json.success, false);
  }
});

test('refund HTTP rejects unreconciled historical overpayment, duplicate proof and unposted clawback without mutation', async () => {
  // Seed has 15,000 refunded against 13,000 received. Do not rewrite history or
  // weaken receipt approval's 2FA gate merely to make an HTTP test succeed.
  const before = await readWorkspace(server.baseUrl, owner);
  const body = { operation: 'execute_customer_refund', orderNo: 'ORD-261106-0002',
    refundChannel: 'bkash_manual', refundAmountPoisha: 1000, refundTrxId: 'FINANCE-REFUND-01', reasonBn: 'Fixture refund' };
  for (const patch of [{ refundAmountPoisha: 99999999 }, { vendorClawbackPoisha: 500 },
    {}, { refundTrxId: ' bkrfd99812 ' }]) {
    const denied = await post(owner, { ...body, ...patch });
    assert.equal(denied.status, 400, denied.text);
  }
  const after = await readWorkspace(server.baseUrl, owner);
  assert.deepEqual(after.phase7Overview.customerRefunds, before.phase7Overview.customerRefunds);
  assert.equal(after.orders.find((order) => order.orderNo === body.orderNo).paymentStatus,
    before.orders.find((order) => order.orderNo === body.orderNo).paymentStatus);
  assert.deepEqual(after.vendorEscrow.ledgerEntries, before.vendorEscrow.ledgerEntries);
});

test('Site Settings vatOnMarginBps updates executive VAT calculation cleanly and hides from non-super-admin', async () => {
  const before = await readWorkspace(server.baseUrl, owner);
  const originalVatBps = before.siteSettings?.vatOnMarginBps ?? 500;
  try {
    // Validation rejects out-of-range and fractional basis points
    for (const badBps of [-1, 2501, 500.5]) {
      const res = await post(owner, {
        operation: 'update_branding_thresholds',
        patch: { vatOnMarginBps: badBps },
      });
      assert.equal(res.status, 400, `Expected 400 for vatOnMarginBps=${badBps}`);
      assert.equal(res.json.success, false);
    }

    // Non-super-admin cannot change Site Settings VAT or read vatOnMarginBps from siteSettings
    const staffDenied = await post(marketing, {
      operation: 'update_branding_thresholds',
      patch: { vatOnMarginBps: 750 },
    });
    assert.ok(staffDenied.status === 400 || staffDenied.status === 403, staffDenied.text);
    const staffSnapshot = await readWorkspace(server.baseUrl, marketing);
    assert.equal(staffSnapshot.siteSettings?.vatOnMarginBps, undefined);

    // Super admin updates VAT to 10% (1000 bp) and executiveAccounting updates consistently
    const updated = await post(owner, {
      operation: 'update_branding_thresholds',
      patch: { vatOnMarginBps: 1000 },
    });
    assert.equal(updated.status, 200, updated.text);
    assert.equal(updated.json.success, true);

    const after = await readWorkspace(server.baseUrl, owner);
    assert.equal(after.siteSettings.vatOnMarginBps, 1000);
    assert.equal(after.phase7Overview.executiveAccounting.vatOnMarginBps, 1000);
    const acc = after.phase7Overview.executiveAccounting;
    const netComm = Math.max(0, acc.grossPlatformCommissionEarnedPoisha - acc.totalPromoAndFlashSubsidyPoisha);
    assert.equal(acc.estimatedVatOnMarginPoisha, Math.floor((netComm * 1000 + 5000) / 10000));
    assert.equal(
      acc.netRetainedPlatformProfitPoisha,
      after.moneyMapPnl.autoNetProfitPoisha - acc.estimatedVatOnMarginPoisha,
    );
  } finally {
    await post(owner, {
      operation: 'update_branding_thresholds',
      patch: { vatOnMarginBps: originalVatBps },
    });
  }
});

test('promo HTTP API supports expiresAt create/preserve/clear and rejects invalid dates or extra fields', async () => {
  const basePromo = {
    operation: 'upsert_promo_code',
    code: 'EXPIRYAPI1',
    discountType: 'fixed_poisha',
    value: 5000,
    minOrderSubtotalPoisha: 20000,
    maxDiscountCapPoisha: null,
    isActive: true,
  };

  // Invalid calendar date and unexpected strict keys rejected
  assert.equal((await post(owner, { ...basePromo, expiresAt: '2026-02-30' })).status, 400);
  assert.equal((await post(owner, { ...basePromo, unknownExtraKey: 1 })).status, 400);

  // Create with YYYY-MM-DD expiry
  const created = await post(owner, { ...basePromo, expiresAt: '2027-06-15' });
  assert.equal(created.status, 200, created.text);
  let saved = (await readWorkspace(server.baseUrl, owner)).promoCodes.find((p) => p.code === 'EXPIRYAPI1');
  assert.equal(saved.expiresAt, '2027-06-15T17:59:59.999Z');

  // Toggle without expiresAt preserves it
  const paused = await post(owner, { ...basePromo, isActive: false });
  assert.equal(paused.status, 200, paused.text);
  saved = (await readWorkspace(server.baseUrl, owner)).promoCodes.find((p) => p.code === 'EXPIRYAPI1');
  assert.equal(saved.isActive, false);
  assert.equal(saved.expiresAt, '2027-06-15T17:59:59.999Z');

  // Clear with expiresAt: null
  const cleared = await post(owner, { ...basePromo, isActive: true, expiresAt: null });
  assert.equal(cleared.status, 200, cleared.text);
  saved = (await readWorkspace(server.baseUrl, owner)).promoCodes.find((p) => p.code === 'EXPIRYAPI1');
  assert.equal(saved.expiresAt, null);
});