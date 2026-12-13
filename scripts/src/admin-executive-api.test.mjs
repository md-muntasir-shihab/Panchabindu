import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { adminRequest, createStaffSession, loginAdmin, readWorkspace, startDisposableServer } from './admin-test-helpers.mjs';

const endpoint = '/api/admin/executive';
const vendorPassword = 'FixtureExecutiveVendor!99';
let server, owner;
test.before(async () => {
  server = await startDisposableServer({ label: 'executive-api', vendorPassword });
  owner = await loginAdmin(server.baseUrl);
});
test.after(async () => server?.stop());
const request = (method, query = '', body, options) => adminRequest(server.baseUrl, owner, method, `${endpoint}${query}`, body, options);
const dhakaToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

test('denies signed-out, vendor and staff executive reads and writes', async () => {
  const market = await createStaffSession(server.baseUrl, owner);
  const packaging = await createStaffSession(server.baseUrl, owner, { roleSlug: 'packaging_manager' });
  const vendor = await loginAdmin(server.baseUrl, { username: 'rupganj_vendor', password: vendorPassword });
  for (const role of [null, market, packaging, vendor]) for (const method of ['GET', 'POST']) {
    const denied = await adminRequest(server.baseUrl, role, method, endpoint, method === 'POST' ? { action: 'capture' } : undefined);
    assert.equal(denied.status, 403, denied.text);
    assert.match(denied.headers.get('cache-control'), /private, no-store/);
    assert.doesNotMatch(denied.text, /reconciliation|grossSalesPoisha/);
  }
});

test('owner report uses Dhaka windows; input is validated, record projections are private', async () => {
  const response = await request('GET', '?range=today');
  assert.equal(response.status, 200, response.text);
  const report = response.json;
  assert.match(response.headers.get('cache-control'), /private, no-store/);
  assert.deepEqual(report.period.dates, { start: dhakaToday(), end: dhakaToday() });
  assert.deepEqual(report.period, report.today);
  assert.deepEqual(report.previous, report.yesterday);
  assert.equal(report.period.visitors, null);
  assert.equal(report.activeSessions, null);
  assert.equal(report.orderStatuses.reduce((sum, row) => sum + row.count, 0), report.period.orders);
  assert.equal(report.series.reduce((sum, row) => sum + row.orders, 0), report.period.orders);
  assert.ok(report.series.every(row => row.visitors === null));
  assert.ok(report.funnel.every(row => row.count === null), 'missing analytics must never turn into fabricated zero conversions');
  assert.ok(report.recentOrders.length <= 5);
  assert.equal(report.inventory.lowStock, report.balances.stockLow);
  assert.equal(report.inventory.outOfStock, report.balances.stockOut);
  assert.equal(report.reconciliation.trialBalance.debitPoisha, null);
  assert.doesNotMatch(response.text, /senderPhone|customerPhone|payoutAccountNo|secureTrackingToken|analyticsEvents/);
  const invalid = ['?range=2', '?range=custom&start=2026-02-30&end=2026-03-02', '?range=custom&start=2001-01-01&end=2001-06-01', '?range=custom&start=2090-01-01&end=2090-01-01', '?page=1.5', '?status=settled'];
  for (const query of invalid) assert.equal((await request('GET', query)).status, 400, query);
  const page = await request('GET', '?status=unverified&page=1');
  assert.ok(page.json.reconciliation.total > 0, 'fixture has recorded activity without external settlement evidence');
  assert.ok(page.json.reconciliation.findings.every(f => f.status === 'unverified' && f.layer === 'external'));
});

test('recorded courier loss is counted once and no lifetime payout request is treated as a period disbursement', async () => {
  const before = (await request('GET', '?range=today')).json;
  const expense = await adminRequest(server.baseUrl, owner, 'POST', '/api/admin/workspace', {
    operation: 'add_expense_or_ad', category: 'courier_return_loss', sourceChannel: 'general', campaignName: 'Executive fixture', amountPoisha: 12345, expenseDate: dhakaToday(), noteBn: 'Disposable executive test',
  });
  assert.equal(expense.status, 201, expense.text);
  const after = (await request('GET', '?range=today')).json;
  assert.equal(after.period.expensesPoisha - before.period.expensesPoisha, 12345);
  assert.equal(before.period.profitEstimatePoisha - after.period.profitEstimatePoisha, 12345);
  assert.equal(after.balances.recordedPayoutPoisha, 0);
});

test('capture and alert reviews are CSRF protected, deduplicated, audited and leave financial stores unchanged', async () => {
  await readWorkspace(server.baseUrl, owner);
  const files = ['erp-store.json', 'erp-phase4b-store.json', 'erp-phase4c-store.json', 'erp-phase4-gl-store.json'];
  const read = file => {
    try {
      // The directory is created by the disposable launcher; file names come only from the fixed list above.
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      return readFileSync(path.join(server.fixture, '.data', file), 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  };
  const before = files.map(read);
  assert.equal((await request('POST', '', { action: 'capture' }, { csrf: false })).status, 403);
  const capture = await request('POST', '', { action: 'capture' });
  assert.equal(capture.status, 200, capture.text);
  assert.equal((await request('POST', '', { action: 'capture' })).status, 429);
  const report = (await request('GET')).json;
  assert.ok(report.history.some(e => e.action === 'capture' && e.counts));
  assert.ok(report.alerts.length);
  const code = report.alerts[0].code;
  assert.equal((await request('POST', '', { action: 'assign', code, assignee: 'unrecognized' })).status, 422);
  assert.equal((await request('POST', '', { action: 'assign', code, assignee: report.alertOwners[0].id })).status, 200);
  assert.equal((await request('POST', '', { action: 'acknowledge', code })).status, 200);
  assert.equal((await request('POST', '', { action: 'acknowledge', code })).status, 409);
  assert.equal((await request('POST', '', { action: 'resolve', code, evidenceRef: 'DUMMY-REF', note: 'This should not close the active alert' })).status, 409);
  const final = (await request('GET')).json;
  assert.ok(final.openReviews.some(e => e.target === code && e.action === 'acknowledge' && e.assignee));
  assert.deepEqual(files.map(read), before);
});

test('a review can close only after recomputation clears the condition, with a recorded evidence reference', async () => {
  const shift = days => new Date(Date.parse(`${dhakaToday()}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
  const addExpense = async (days, amountPoisha) => {
    const result = await adminRequest(server.baseUrl, owner, 'POST', '/api/admin/workspace', {
      operation: 'add_expense_or_ad', category: 'office_ops', sourceChannel: 'general', campaignName: 'Alert fixture', amountPoisha, expenseDate: shift(days), noteBn: 'Disposable evidence',
    });
    assert.equal(result.status, 201, result.text);
  };
  await addExpense(-9, 50000);
  await addExpense(-2, 900000);
  const before = (await request('GET')).json;
  assert.ok(before.alerts.some(a => a.code === 'expense_spike'));
  assert.ok(before.reconciliation.counts.missing_ledger > 0);
  assert.equal((await request('POST', '', { action: 'acknowledge', code: 'expense_spike' })).status, 200);
  await addExpense(-8, 2000000);
  const evidence = { action: 'resolve', code: 'expense_spike', evidenceRef: 'FIXTURE-EXP-09', note: 'Checked current and prior fixture periods.' };
  assert.equal((await request('POST', '', { ...evidence, evidenceRef: '' })).status, 400);
  const close = await request('POST', '', evidence);
  assert.equal(close.status, 200, close.text);
  assert.equal((await request('POST', '', evidence)).status, 409);
  const after = (await request('GET')).json;
  assert.ok(after.history.some(e => e.target === 'expense_spike' && e.action === 'resolve' && e.evidenceRef === evidence.evidenceRef));
  assert.ok(!after.openReviews.some(e => e.target === 'expense_spike'));
  assert.ok(after.reconciliation.counts.missing_ledger >= before.reconciliation.counts.missing_ledger);
});
