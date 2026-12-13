import assert from 'node:assert/strict';
import test from 'node:test';
import { adminRequest, createStaffSession, loginAdmin, readWorkspace, startDisposableServer } from './admin-test-helpers.mjs';

const WORKSPACE = '/api/admin/workspace';
let server;
let owner;
test.before(async () => {
  server = await startDisposableServer({ label: 'dashboard-api', vendorPassword: 'FixtureVendor#2026!Pass99' });
  owner = await loginAdmin(server.baseUrl);
});
test.after(async () => server?.stop());

test('unauthenticated and vendor sessions cannot read the Admin Dashboard snapshot', async () => {
  const unauthenticated = await adminRequest(server.baseUrl, null, 'GET', WORKSPACE);
  assert.equal(unauthenticated.status, 401);
  const vendor = await loginAdmin(server.baseUrl, {
    username: 'rupganj_vendor', password: 'FixtureVendor#2026!Pass99',
  });
  const denied = await adminRequest(server.baseUrl, vendor, 'GET', WORKSPACE);
  assert.equal(denied.status, 403);
  for (const response of [unauthenticated, denied]) {
    assert.equal(response.json.authorized, false);
    assert.ok(!Object.hasOwn(response.json, 'orders'));
    assert.ok(!Object.hasOwn(response.json, 'moneyMapPnl'));
    assert.match(response.headers.get('cache-control') ?? '', /\bno-store\b/);
  }
});

test('executive financial data stays private while Marketing can read only ad spend and ROAS', async () => {
  const full = await adminRequest(server.baseUrl, owner, 'GET', WORKSPACE);
  assert.equal(full.status, 200);
  assert.match(full.headers.get('cache-control') ?? '', /\bprivate\b.*\bno-store\b/);
  assert.equal(typeof full.json.moneyMapPnl.autoNetProfitPoisha, 'number');
  assert.ok(full.json.expenses.some((expense) => expense.category !== 'ad_spend'));
  assert.ok(full.json.vendorEscrow.vendors.length > 0);
  for (const roleSlug of ['marketing_manager', 'packaging_manager']) {
    const staff = await createStaffSession(server.baseUrl, owner, { roleSlug });
    const snapshot = await readWorkspace(server.baseUrl, staff);
    assert.equal(snapshot.currentUser.roleSlug, roleSlug);
    assert.equal(typeof snapshot.todayQueues.callToConfirmCount, 'number');
    assert.deepEqual(snapshot.vendorEscrow.vendors, []);
    assert.deepEqual(snapshot.remittanceLedger, []);
    assert.equal(snapshot.phase7Overview, null);
    if (roleSlug === 'marketing_manager') {
      assert.ok(snapshot.expenses.length > 0);
      assert.ok(snapshot.expenses.every((expense) => expense.category === 'ad_spend'));
      assert.ok(snapshot.moneyMapPnl.channelRoas.length > 0);
      for (const field of ['autoNetProfitPoisha', 'totalSupplierPayablePoisha', 'deliveredGrossSalesPoisha']) {
        assert.ok(!Object.hasOwn(snapshot.moneyMapPnl, field), field);
      }
    } else {
      assert.deepEqual(snapshot.expenses, []);
      assert.equal(snapshot.moneyMapPnl, null);
    }
  }
});

test('a logged courier return loss reduces the Dashboard net profit exactly once', async () => {
  const before = (await readWorkspace(server.baseUrl, owner)).moneyMapPnl;
  const amountPoisha = 12_345;
  const result = await adminRequest(server.baseUrl, owner, 'POST', WORKSPACE, {
    operation: 'add_expense_or_ad', category: 'courier_return_loss', sourceChannel: 'general',
    campaignName: 'Dashboard audit fixture', amountPoisha, expenseDate: '2026-12-13', noteBn: 'Fixture only',
  });
  assert.equal(result.status, 201, result.text);
  assert.equal(result.json.success, true);
  const after = (await readWorkspace(server.baseUrl, owner)).moneyMapPnl;
  assert.equal(after.totalUnrecoveredCourierCostPoisha - before.totalUnrecoveredCourierCostPoisha, amountPoisha);
  assert.equal(after.totalOtherExpensesPoisha, before.totalOtherExpensesPoisha);
  assert.equal(after.totalExpensesPoisha - before.totalExpensesPoisha, amountPoisha);
  assert.equal(before.autoNetProfitPoisha - after.autoNetProfitPoisha, amountPoisha);
});