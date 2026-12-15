// HTTP-contract suite for /api/admin/vendors — the super-admin vendor control surface
// behind the Vendors hub (bulk import/export + directory).
//
// Regression context (AD-01): the panel's bulk-import tab sent its payload under
// `rawPayload` while the strict server schema requires `content`, so every import died
// with a 400 while the UI only showed a generic failure. The contract is pinned here
// at the HTTP boundary with real authentication (bypass stays off).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { REPO_ROOT, adminRequest, createStaffSession, loginAdmin, readWorkspace, useServer } from './admin-test-helpers.mjs';

const server = useServer({ label: 'admin-vendors-api' });
const VENDORS = '/api/admin/vendors';

const PROFILE_HEADER = 'businessNameBn,ownerNameBn,contactPhone,payoutMethodBn,payoutAccountNo';
const profileRow = (name, owner, phone) => `${name},${owner},${phone},bkash,${phone}`;

const importProfiles = (session, content, overrides = {}) =>
  adminRequest(server.baseUrl, session, 'POST', VENDORS, {
    operation: 'bulk_import',
    dataset: 'profiles',
    format: 'csv',
    content,
    dryRun: true,
    ...overrides,
  });

const readDirectory = async (session) => {
  const res = await adminRequest(server.baseUrl, session, 'GET', VENDORS);
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.success, true);
  assert.ok(Array.isArray(res.json.vendors), 'snapshot must expose the vendor directory');
  return res.json;
};

test('overview reconciles control balances, open requests and gross channel totals', async () => {
  const { vendors, overviewTotals: totals } = await readDirectory(await loginAdmin(server.baseUrl));
  assert.equal(totals.totalVendors, vendors.length);
  for (const field of ['totalPaidPoisha', 'totalOwedPoisha', 'totalEarnedPoisha']) {
    assert.equal(totals[field], vendors.reduce((sum, row) => sum + row[field], 0));
  }
  for (const field of ['pendingPoisha', 'lockedPoisha', 'withdrawablePoisha', 'payoutHoldPoisha']) {
    assert.equal(totals[field], vendors.reduce((sum, row) => sum + row.balance[field], 0));
  }
  assert.equal(totals.requestedPoisha + totals.approvedPoisha, totals.outstandingPayoutRequestsPoisha);
  assert.equal(totals.totalPaidPoisha, totals.payoutChannelBreakdown.reduce((sum, row) => sum + row.paidPoisha, 0));
  assert.ok(totals.vendorInventory.units <= totals.totalStoreStockUnits);
  assert.ok(Number.isSafeInteger(totals.orphanedHoldPoisha));
});

test('unauthenticated callers get 401 on GET and POST', async () => {
  const get = await adminRequest(server.baseUrl, null, 'GET', VENDORS);
  assert.equal(get.status, 401);
  const post = await importProfiles(null, [PROFILE_HEADER, profileRow('X', 'Y', '01710987601')].join('\n'));
  assert.equal(post.status, 401);
});

test('vendor history is restricted, scoped and projects only display fields', async () => {
  const endpoint = `${VENDORS}?history=1`;
  assert.equal((await adminRequest(server.baseUrl, null, 'GET', endpoint)).status, 401);
  const admin = await loginAdmin(server.baseUrl);
  const staff = await createStaffSession(server.baseUrl, admin);
  assert.equal((await adminRequest(server.baseUrl, staff, 'GET', endpoint)).status, 403);
  const ledger = await adminRequest(server.baseUrl, admin, 'GET', `${endpoint}&category=ledger`);
  assert.equal(ledger.status, 200, ledger.text);
  assert.ok(ledger.json.entries.length > 0);
  assert.ok(ledger.json.entries.length <= 25);
  assert.ok(ledger.json.entries.every(row => row.source === 'ledger' && Number.isSafeInteger(row.amountPoisha)));
  assert.ok(ledger.json.entries.every((row, index, rows) => !index || Date.parse(rows[index - 1].at) >= Date.parse(row.at)));
  const { id } = ledger.json.entries[0].vendors[0];
  const scoped = await adminRequest(server.baseUrl, admin, 'GET', `${endpoint}&vendorId=${encodeURIComponent(id)}`);
  assert.equal(scoped.status, 200, scoped.text);
  assert.ok(scoped.json.entries.length > 0);
  for (const row of scoped.json.entries) {
    assert.ok(row.vendors.some(vendor => vendor.id === id));
    assert.equal('metadata' in row, false);
    assert.equal('proofUrl' in row, false);
  }
  const empty = await adminRequest(server.baseUrl, admin, 'GET', `${endpoint}&q=unmatched-vendor-history-reference`);
  assert.equal(empty.status, 200, empty.text);
  assert.equal(empty.json.total, 0);
  assert.equal((await adminRequest(server.baseUrl, admin, 'GET', `${endpoint}&from=2026-02-30`)).status, 400);
});

test('bulk import: the panel payload (`content`) dry-runs and reports valid / duplicate / error rows', async () => {
  const session = await loginAdmin(server.baseUrl);
  const csv = [
    PROFILE_HEADER,
    profileRow('Audit Traders One', 'Owner One', '01710987601'),
    profileRow('Audit Traders Two', 'Owner Two', '01710987602'),
    // Same phone as row 1 -> duplicate inside the same file.
    profileRow('Duplicate Trader', 'Owner Three', '01710987601'),
    // Not a BD mobile number -> error row.
    profileRow('Bad Phone Trader', 'Owner Four', '12345'),
  ].join('\n');
  const before = await readDirectory(session);

  const res = await importProfiles(session, csv);
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.success, true);
  assert.equal(res.json.dryRun, true);
  assert.equal(res.json.dataset, 'profiles');
  assert.equal(res.json.format, 'csv');
  assert.equal(res.json.totalRows, 4);
  assert.equal(res.json.validCount, 2);
  assert.equal(res.json.duplicateSkippedCount, 1);
  assert.equal(res.json.errorCount, 1);
  assert.equal(res.json.committedCount, 0, 'a dry-run must never report commits');
  assert.deepEqual(
    res.json.rows.map((row) => row.status),
    ['valid', 'valid', 'duplicate_skipped', 'error']
  );
  assert.ok(res.json.rows.every((row) => typeof row.summaryEn === 'string' && row.summaryEn.length > 0));

  const after = await readDirectory(session);
  assert.equal(after.vendors.length, before.vendors.length, 'a dry-run must not persist anything');
});

test('bulk import: the legacy `rawPayload` key is rejected, and the panel sends `content` (AD-01)', async () => {
  const session = await loginAdmin(server.baseUrl);
  const csv = [PROFILE_HEADER, profileRow('Legacy Trader', 'Owner', '01710987603')].join('\n');
  const legacy = await adminRequest(server.baseUrl, session, 'POST', VENDORS, {
    operation: 'bulk_import',
    dataset: 'profiles',
    format: 'csv',
    rawPayload: csv,
    dryRun: true,
  });
  assert.equal(legacy.status, 400, 'the strict schema must refuse unknown keys');
  assert.equal(legacy.json.success, false);

  // The panel must not regress to the old key.
  const panel = fs.readFileSync(
    path.join(REPO_ROOT, 'artifacts/panchabindu/src/components/admin/vendors-bulk-sla-tab.tsx'),
    'utf8'
  );
  assert.match(
    panel,
    /operation: 'bulk_import',\s*dataset,\s*format,\s*content: rawPayload,\s*dryRun,/,
    'vendors-bulk-sla-tab must send the import text as `content`'
  );
  assert.doesNotMatch(panel, /^\s*rawPayload,\s*$/m, 'no request body may send a bare `rawPayload` key');
});

test('bulk import: commit is all-or-nothing, persists valid rows, and a re-import sees duplicates', async () => {
  const session = await loginAdmin(server.baseUrl);
  const clean = [
    PROFILE_HEADER,
    profileRow('Commit Traders One', 'Owner One', '01710987611'),
    profileRow('Commit Traders Two', 'Owner Two', '01710987612'),
  ].join('\n');

  // A single error row must block the whole commit.
  const withError = `${clean}\n${profileRow('Bad Phone Trader', 'Owner Four', '12345')}`;
  const refused = await importProfiles(session, withError, { dryRun: false });
  assert.equal(refused.status, 400, refused.text);
  assert.equal(refused.json.success, false);
  assert.equal(refused.json.errorCount, 1);
  assert.equal(refused.json.committedCount, 0, 'nothing may be written when any row fails');
  assert.ok(refused.json.errorBn);
  const before = await readDirectory(session);
  assert.ok(!before.vendors.some((vendor) => vendor.contactPhone === '01710987611'));

  const committed = await importProfiles(session, clean, { dryRun: false });
  assert.equal(committed.status, 200, committed.text);
  assert.equal(committed.json.success, true);
  assert.equal(committed.json.dryRun, false);
  assert.equal(committed.json.validCount, 2);
  assert.equal(committed.json.committedCount, 2);

  const after = await readDirectory(session);
  assert.equal(after.vendors.length, before.vendors.length + 2);
  const imported = after.vendors.filter((vendor) =>
    ['01710987611', '01710987612'].includes(vendor.contactPhone)
  );
  assert.equal(imported.length, 2);
  assert.ok(imported.every((vendor) => vendor.status === 'pending_onboarding'));
  assert.ok(imported.every((vendor) => vendor.vendorCode && vendor.vendorId));

  const again = await importProfiles(session, clean);
  assert.equal(again.json.success, true);
  assert.equal(again.json.validCount, 0);
  assert.equal(again.json.duplicateSkippedCount, 2);
});

test('bulk import: JSON records work and malformed input fails cleanly', async () => {
  const session = await loginAdmin(server.baseUrl);
  const records = [
    {
      businessNameBn: 'Json Trader',
      ownerNameBn: 'Json Owner',
      contactPhone: '01710987613',
      payoutMethodBn: 'nagad',
      payoutAccountNo: '01710987613',
    },
  ];
  const ok = await importProfiles(session, JSON.stringify(records), { format: 'json' });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.validCount, 1);

  for (const [label, overrides] of [
    ['broken JSON', { format: 'json', content: '{not json' }],
    ['empty content', { content: '' }],
    ['unknown dataset', { dataset: 'everything' }],
  ]) {
    const res = await importProfiles(session, PROFILE_HEADER, overrides);
    assert.equal(res.status, 400, `${label} -> ${res.status} ${res.text.slice(0, 120)}`);
    assert.equal(res.json.success, false, label);
  }
  // Above the 512 KiB content limit: refused before any parsing (400 by the schema,
  // 413 by the request-size guard — either is a clean refusal).
  const oversized = await importProfiles(session, PROFILE_HEADER, { content: 'x'.repeat(512 * 1024 + 1) });
  assert.ok([400, 413].includes(oversized.status), `oversized -> ${oversized.status}`);
  assert.equal(oversized.json.success, false);
});

test('bulk payouts dry-run and commit refuse a fee larger than the payout without writing a settlement', async () => {
  const session = await loginAdmin(server.baseUrl);
  const before = await readDirectory(session);
  const vendorCode = before.vendors[0]?.vendorCode;
  assert.ok(vendorCode);
  const content = JSON.stringify([{
    vendorCode, requestedAmountPoisha: 50000, feePoisha: 50001,
    paymentTrxId: 'TRX-BULK-EXCESS-FEE-1', creditAndSettleIfInsufficient: true,
  }]);
  const body = { operation: 'bulk_import', dataset: 'payouts', format: 'json', content };
  const dryRun = await adminRequest(server.baseUrl, session, 'POST', VENDORS, { ...body, dryRun: true });
  assert.equal(dryRun.status, 200, dryRun.text);
  assert.equal(dryRun.json.errorCount, 1);
  assert.equal(dryRun.json.validCount, 0);
  const commit = await adminRequest(server.baseUrl, session, 'POST', VENDORS, { ...body, dryRun: false });
  assert.equal(commit.status, 400, commit.text);
  assert.equal(commit.json.committedCount, 0);
  assert.equal((await readDirectory(session)).overviewTotals.totalPaidPoisha, before.overviewTotals.totalPaidPoisha);
});

test('bulk payout import cannot partially settle two individually affordable rows exceeding combined balance', async () => {
  const session = await loginAdmin(server.baseUrl);
  const vendor = (await readDirectory(session)).vendors[0];
  assert.ok(vendor?.vendorId);
  const balance = vendor.balance.withdrawablePoisha;
  const amount = Math.max(50000, Math.floor(balance / 2) + 1);
  // Ensure each row separately fits the initial balance, but the pair does not.
  if (balance < amount) {
    const credit = await adminRequest(server.baseUrl, session, 'POST', '/api/admin/workspace', {
      operation: 'record_manual_vendor_ledger', vendorId: vendor.vendorId, escrowBucket: 'available',
      direction: 'credit', amountPoisha: 100000, descriptionBn: 'Fixture bulk payout funding',
    });
    assert.equal(credit.status, 201, credit.text);
  }
  const funded = (await readDirectory(session)).vendors.find((v) => v.vendorId === vendor.vendorId);
  const fundedBalance = funded.balance.withdrawablePoisha;
  const rowAmount = Math.floor(fundedBalance / 2) + 1;
  assert.ok(rowAmount >= 100 && rowAmount <= fundedBalance);
  const content = JSON.stringify([1, 2].map((n) => ({
    vendorCode: vendor.vendorCode, requestedAmountPoisha: rowAmount, feePoisha: 0,
    paymentTrxId: `TRX-BULK-OVERDRAW-${n}`,
  })));
  const before = await readDirectory(session);
  const res = await adminRequest(server.baseUrl, session, 'POST', VENDORS, {
    operation: 'bulk_import', dataset: 'payouts', format: 'json', content, dryRun: false,
  });
  assert.equal(res.status, 400, res.text);
  assert.equal(res.json.committedCount, 0, 'the entire import must roll back');
  const after = await readDirectory(session);
  assert.equal(after.overviewTotals.totalPaidPoisha, before.overviewTotals.totalPaidPoisha);
  assert.equal(after.vendors.find((v) => v.vendorId === vendor.vendorId).balance.withdrawablePoisha, fundedBalance);
});

test('bulk payout import still settles two funded rows and a repeat skips their references', async () => {
  const session = await loginAdmin(server.baseUrl);
  const vendor = (await readDirectory(session)).vendors[0];
  const credit = await adminRequest(server.baseUrl, session, 'POST', '/api/admin/workspace', {
    operation: 'record_manual_vendor_ledger', vendorId: vendor.vendorId,
    escrowBucket: 'available', direction: 'credit', amountPoisha: 120000,
    descriptionBn: 'Fixture funded bulk settlement',
  });
  assert.equal(credit.status, 201, credit.text);
  const before = await readDirectory(session);
  const content = JSON.stringify([1, 2].map((n) => ({
    vendorCode: vendor.vendorCode, requestedAmountPoisha: 50000, feePoisha: 925,
    paymentTrxId: `TRX-BULK-FUNDED-${n}`,
  })));
  const body = { operation: 'bulk_import', dataset: 'payouts', format: 'json', content };
  const committed = await adminRequest(server.baseUrl, session, 'POST', VENDORS, { ...body, dryRun: false });
  assert.equal(committed.status, 200, committed.text);
  assert.equal(committed.json.committedCount, 2);
  const after = await readDirectory(session);
  assert.equal(after.overviewTotals.totalPaidPoisha, before.overviewTotals.totalPaidPoisha + 100000);
  assert.equal(after.vendors.find((v) => v.vendorId === vendor.vendorId).balance.withdrawablePoisha,
    before.vendors.find((v) => v.vendorId === vendor.vendorId).balance.withdrawablePoisha - 100000);
  const repeated = await adminRequest(server.baseUrl, session, 'POST', VENDORS, { ...body, dryRun: false });
  assert.equal(repeated.status, 200, repeated.text);
  assert.equal(repeated.json.duplicateSkippedCount, 2);
  assert.equal(repeated.json.committedCount, 0);
});

test('bulk export: csv/json for every dataset downloads with safe headers; bad params are rejected', async () => {
  const session = await loginAdmin(server.baseUrl);
  for (const dataset of ['profiles', 'payouts', 'ledger']) {
    for (const format of ['csv', 'json']) {
      const res = await adminRequest(
        server.baseUrl,
        session,
        'GET',
        `${VENDORS}?export=${format}&dataset=${dataset}`
      );
      assert.equal(res.status, 200, `${dataset}.${format} -> ${res.text.slice(0, 120)}`);
      assert.ok(res.text.length > 0, `${dataset}.${format} must not be empty`);
      assert.match(res.headers.get('content-disposition') || '', /^attachment; filename="[^"]+"/);
      assert.equal(res.headers.get('cache-control'), 'private, no-store');
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
      if (format === 'json') JSON.parse(res.text);
    }
  }
  for (const query of [
    '?export=xml&dataset=profiles',
    '?export=csv&dataset=all',
    '?export=csv',
    '?dataset=profiles',
  ]) {
    const res = await adminRequest(server.baseUrl, session, 'GET', `${VENDORS}${query}`);
    assert.equal(res.status, 400, `${query} -> ${res.status}`);
    assert.equal(res.json.success, false);
  }
});

test('writes require the CSRF token and a trusted Origin', async () => {
  const session = await loginAdmin(server.baseUrl);
  const body = {
    operation: 'bulk_import',
    dataset: 'profiles',
    format: 'csv',
    content: [PROFILE_HEADER, profileRow('X', 'Y', '01710987601')].join('\n'),
    dryRun: true,
  };
  const noToken = await adminRequest(server.baseUrl, session, 'POST', VENDORS, body, { csrf: false });
  assert.equal(noToken.status, 403);
  const foreign = await adminRequest(server.baseUrl, session, 'POST', VENDORS, body, {
    origin: 'https://evil-attacker.example',
  });
  assert.equal(foreign.status, 403);
  assert.notEqual(foreign.headers.get('access-control-allow-origin'), 'https://evil-attacker.example');
  assert.notEqual(foreign.headers.get('access-control-allow-origin'), '*');
});

test('the vendor control surface is super-admin only: staff sessions get 403', async () => {
  const admin = await loginAdmin(server.baseUrl);
  const staff = await createStaffSession(server.baseUrl, admin);
  // Staff may use the workspace itself, but never the vendor control surface.
  const workspace = await readWorkspace(server.baseUrl, staff);
  assert.notEqual(workspace.currentUser.roleSlug, 'super_admin');
  assert.equal((await adminRequest(server.baseUrl, staff, 'GET', VENDORS)).status, 403);
  assert.equal(
    (await adminRequest(server.baseUrl, staff, 'GET', `${VENDORS}?export=csv&dataset=profiles`)).status,
    403
  );
  assert.equal(
    (await importProfiles(staff, [PROFILE_HEADER, profileRow('X', 'Y', '01710987601')].join('\n'))).status,
    403
  );
});

