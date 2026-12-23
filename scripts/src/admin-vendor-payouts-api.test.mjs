// HTTP-contract suite for /api/admin/vendor-payouts — the vendor payout register:
// direct settlement plus the maker-checker lifecycle (request -> approve -> mark paid),
// with the money invariants an accountant reconciles against. Real authentication.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { adminRequest, createStaffSession, loginAdmin, readWorkspace, startDisposableServer } from './admin-test-helpers.mjs';

const FIXTURE_VENDOR_PASSWORD = 'VendorAudit#2026!Secret99';
const FIXTURE_CRON_SECRET = 'EscrowMaturityCron#TestSecret2026';
let server;
test.before(async () => {
  server = await startDisposableServer({
    label: 'admin-payouts-api',
    vendorPassword: FIXTURE_VENDOR_PASSWORD,
    cronSecret: FIXTURE_CRON_SECRET,
  });
});
test.after(async () => { await server?.stop(); });
const PAYOUTS = '/api/admin/vendor-payouts';
const WORKSPACE = '/api/admin/workspace';

const post = (session, body) => adminRequest(server.baseUrl, session, 'POST', PAYOUTS, body);

const readRegister = async (session) => {
  const res = await adminRequest(server.baseUrl, session, 'GET', PAYOUTS);
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.success, true);
  return res;
};

const pickVendor = (register) => {
  const vendor = register.vendorRollups[0];
  assert.ok(vendor?.vendorId, 'the fixture must seed at least one vendor');
  return vendor;
};

const rollupOf = (register, vendorId) =>
  register.vendorRollups.find((vendor) => vendor.vendorId === vendorId);

test('scoped early release requires collection and preserves cash until externally paid', async () => {
  const session = await loginAdmin(server.baseUrl);
  const staff = await createStaffSession(server.baseUrl, session);
  const workspace = (body, actor = session, options) => adminRequest(server.baseUrl, actor, 'POST', WORKSPACE, body, options);
  const vendorSession = await loginAdmin(server.baseUrl, { username: 'rupganj_vendor', password: FIXTURE_VENDOR_PASSWORD });
  const vendorWorkspace = async () => {
    const result = await adminRequest(server.baseUrl, vendorSession, 'GET', '/api/vendor/workspace');
    assert.equal(result.status, 200, result.text);
    return result.json.workspace;
  };
  const orderNo = 'ORD-261106-0001';
  const vendorId = '00000000-0000-4000-8000-000000000901';
  const before = (await readRegister(session)).json;
  const remit = {
    operation: 'record_manual_courier_remittance', isStandalone: false, orderNo,
    courierProvider: 'steadfast', settlementRef: 'VENDOR-ESCROW-TEST-1', paymentChannelBn: 'Bank',
    expectedCodPoisha: 245000, courierFeeDeductedPoisha: 7000, remittedAmountPoisha: 230000,
  };
  const partial = await workspace(remit);
  assert.ok([200, 201].includes(partial.status), partial.text);
  const pending = (await readWorkspace(server.baseUrl, session)).vendorEscrow;
  const earning = pending.ledgerEntries.find((row) => row.vendorId === vendorId && row.orderNo === orderNo && row.entryType === 'EARNING_LOCKED');
  assert.ok(earning);
  const release = {
    operation: 'release_order_escrow_early', earlyRelease: { vendorId, orderNo,
      expectedAmountPoisha: earning.amountPoisha, reasonBn: 'Verified vendor request from support' },
  };
  assert.equal((await workspace(release, staff)).status, 403);
  assert.equal((await workspace({ operation: 'promote_matured_escrow', forcePromoteAllLocked: true }, staff)).status, 403);
  assert.equal((await workspace({ operation: 'promote_matured_escrow', forcePromoteAllLocked: true })).status, 400);
  assert.equal((await workspace(release, session, { csrf: false })).status, 403);
  assert.equal((await workspace(release)).status, 400, 'partial remittance is not enough');
  const remainder = await workspace({ ...remit, settlementRef: 'VENDOR-ESCROW-TEST-2', expectedCodPoisha: 0, courierFeeDeductedPoisha: 0, remittedAmountPoisha: 8000 });
  assert.ok([200, 201].includes(remainder.status), remainder.text);
  const locked = (await readRegister(session)).json;
  const vendorLocked = await vendorWorkspace();
  assert.equal((await workspace({ ...release, earlyRelease: { ...release.earlyRelease, expectedAmountPoisha: earning.amountPoisha + 1 } })).status, 400);
  assert.equal((await workspace({ ...release, earlyRelease: { ...release.earlyRelease, vendorId: '00000000-0000-4000-8000-000000000902' } })).status, 400);
  const emergency = (active) => adminRequest(server.baseUrl, session, 'POST', '/api/admin/emergency', { active, reason: 'Escrow release fixture check' });
  assert.equal((await emergency(true)).status, 200);
  try {
    const stopped = await workspace(release);
    assert.equal(stopped.status, 503, stopped.text);
    assert.equal(stopped.json.code, 'EMERGENCY_STOP');
  } finally {
    assert.equal((await emergency(false)).status, 200);
  }
  const [one, two] = await Promise.all([workspace(release), workspace(release)]);
  assert.deepEqual([one.status, two.status].sort(), [200, 400], `${one.text}\n${two.text}`);
  const released = (await readRegister(session)).json;
  assert.equal(released.totals.totalDisbursedPoisha, before.totals.totalDisbursedPoisha);
  assert.equal(rollupOf(released, vendorId).balance.withdrawablePoisha, rollupOf(locked, vendorId).balance.withdrawablePoisha + earning.amountPoisha);
  assert.equal(rollupOf(released, vendorId).balance.lockedPoisha, rollupOf(locked, vendorId).balance.lockedPoisha - earning.amountPoisha);
  assert.equal(released.rows.length, locked.rows.length);
  const vendorReleased = await vendorWorkspace();
  for (const key of ['pendingPoisha', 'lockedPoisha', 'withdrawablePoisha', 'payoutHoldPoisha']) {
    assert.equal(vendorReleased.escrow[key], rollupOf(released, vendorId).balance[key], key);
  }
  assert.equal(vendorReleased.escrow.totalOwedPoisha, vendorLocked.escrow.totalOwedPoisha);
  assert.equal(vendorReleased.escrow.totalPaidPoisha, vendorLocked.escrow.totalPaidPoisha);
  const actualAudit = JSON.parse(await readFile(path.join(server.fixture, '.data', 'erp-admin-store.json'), 'utf8')).auditLogs
    .filter((row) => row.actionCode === 'VENDOR_ESCROW_EARLY_RELEASE');
  assert.equal(actualAudit.length, 1);
  assert.equal(actualAudit[0].actorUsername, session.username);
  assert.equal(actualAudit[0].metadata.reasonBn, release.earlyRelease.reasonBn);
  assert.equal(actualAudit[0].metadata.vendorId, vendorId);
  assert.equal(actualAudit[0].metadata.orderNo, orderNo);
  assert.equal(actualAudit[0].metadata.totalPromotedPoisha, earning.amountPoisha);
  const paid = await post(session, {
    operation: 'direct_payout', vendorId, requestedAmountPoisha: earning.amountPoisha,
    payoutMethodBn: 'Bank transfer', payoutAccountNo: '0123456789', paymentTrxId: 'VENDOR-ESCROW-TRANSFER',
  });
  assert.equal(paid.status, 201, paid.text);
  assert.equal(paid.json.payout.netPaidPoisha, earning.amountPoisha);
  assert.equal((await readRegister(session)).json.totals.totalDisbursedPoisha, before.totals.totalDisbursedPoisha + earning.amountPoisha);
  const vendorPaid = await vendorWorkspace();
  const vendorReceipt = vendorPaid.payouts.find((row) => row.payoutId === paid.json.payout.payoutId);
  assert.equal(vendorReceipt?.requestedAmountPoisha, earning.amountPoisha);
  assert.equal(vendorReceipt?.feePoisha, 0);
  assert.equal(vendorReceipt?.netPaidPoisha, earning.amountPoisha);
});

/** Credits a vendor's withdrawable balance through the manual ledger. */
async function fundVendor(session, vendorId, amountPoisha) {
  const credit = await adminRequest(server.baseUrl, session, 'POST', WORKSPACE, {
    operation: 'record_manual_vendor_ledger',
    vendorId,
    escrowBucket: 'available',
    direction: 'credit',
    amountPoisha,
    descriptionBn: 'Automated payout-contract test credit',
  });
  assert.ok([200, 201].includes(credit.status), `manual ledger credit -> ${credit.status} ${credit.text.slice(0, 200)}`);
  assert.equal(credit.json.success, true, credit.text);
}

test('unauthenticated callers get 401; staff sessions get 403 on reads and writes', async () => {
  assert.equal((await adminRequest(server.baseUrl, null, 'GET', PAYOUTS)).status, 401);
  assert.equal(
    (await post(null, { operation: 'create_payout', vendorId: 'vnd-x', requestedAmountPoisha: 50000 })).status,
    401
  );
  const admin = await loginAdmin(server.baseUrl);
  const staff = await createStaffSession(server.baseUrl, admin);
  assert.equal((await adminRequest(server.baseUrl, staff, 'GET', PAYOUTS)).status, 403);
  const denied = await post(staff, {
    operation: 'direct_payout',
    vendorId: pickVendor((await readRegister(admin)).json).vendorId,
    requestedAmountPoisha: 50000,
    payoutMethodBn: 'bkash',
    payoutAccountNo: '01700000000',
    paymentTrxId: 'TRX-STAFF-1',
  });
  assert.equal(denied.status, 403);
  assert.equal(denied.json.success, false);
});

test('the register is a consistent accounting snapshot', async () => {
  const session = await loginAdmin(server.baseUrl);
  const { json: register } = await readRegister(session);
  assert.ok(Array.isArray(register.rows));
  assert.ok(Array.isArray(register.vendorRollups));
  assert.ok(Array.isArray(register.methodTotals));
  assert.equal(typeof register.minPayoutRequestPoisha, 'number');

  for (const key of [
    'requestedCount',
    'requestedPoisha',
    'approvedCount',
    'approvedPoisha',
    'paidCount',
    'paidPoisha',
    'rejectedCount',
    'rejectedPoisha',
    'totalDisbursedPoisha',
    'totalOutstandingPoisha',
    'estimatedFeePoisha',
    'escrowHeldPoisha',
  ]) {
    assert.ok(Number.isSafeInteger(register.totals[key]), `totals.${key} must be an integer poisha amount`);
  }

  const sum = (rows) => rows.reduce((total, row) => total + row.requestedAmountPoisha, 0);
  const by = (status) => register.rows.filter((row) => row.status === status);
  assert.equal(register.totals.requestedCount, by('requested').length);
  assert.equal(register.totals.paidCount, by('paid').length);
  assert.equal(register.totals.rejectedCount, by('rejected').length);
  assert.equal(register.totals.paidPoisha, sum(by('paid')));
  assert.equal(register.totals.totalDisbursedPoisha, sum(by('paid')));
  assert.equal(register.totals.totalOutstandingPoisha, sum(by('requested')) + sum(by('approved')));

  for (const row of register.rows) {
    assert.ok(Number.isSafeInteger(row.requestedAmountPoisha), 'money is integer poisha');
    assert.equal(row.netPayablePoisha, Math.max(0, row.requestedAmountPoisha - row.feePoisha));
    assert.ok(Array.isArray(row.timeline));
  }
});

test('direct payout settles immediately with TrxID + fee and moves every total', async () => {
  const session = await loginAdmin(server.baseUrl);
  const { json: before } = await readRegister(session);
  const vendor = pickVendor(before);
  const amount = 50000;
  const fee = 925;

  const res = await post(session, {
    operation: 'direct_payout',
    vendorId: vendor.vendorId,
    requestedAmountPoisha: amount,
    feePoisha: fee,
    payoutMethodBn: 'bkash',
    payoutAccountNo: '01700000000',
    senderAccountNo: '01600000000',
    paymentTrxId: 'TRX-AUDIT-DIRECT-1',
    proofUrl: 'https://example.com/proof/direct-1',
    noteBn: 'Contract-test settlement',
  });
  assert.equal(res.status, 201, res.text);
  assert.equal(res.json.success, true);
  assert.equal(res.json.payout.status, 'paid');
  assert.equal(res.json.payout.paymentTrxId, 'TRX-AUDIT-DIRECT-1');

  const afterResponse = await readRegister(session);
  const after = afterResponse.json;
  const row = after.rows.find((item) => item.payoutId === res.json.payout.payoutId);
  assert.ok(row, 'the new payout must appear in the register');
  assert.equal(row.status, 'paid');
  assert.equal(row.entryType, 'direct_settlement');
  assert.equal(row.feePoisha, fee);
  assert.equal(row.netPayablePoisha, amount - fee);
  assert.equal(row.paymentTrxId, 'TRX-AUDIT-DIRECT-1');
  assert.equal(row.proofUrl, 'https://example.com/proof/direct-1');
  assert.equal(row.paidByUsername, session.username);
  assert.ok(!afterResponse.text.includes('01700000000'), 'the register must never serialize a full account number');

  assert.equal(after.totals.paidCount, before.totals.paidCount + 1);
  assert.equal(after.totals.paidPoisha, before.totals.paidPoisha + amount);
  assert.equal(after.totals.totalDisbursedPoisha, before.totals.totalDisbursedPoisha + amount);
  const beforeRollup = rollupOf(before, vendor.vendorId);
  const afterRollup = rollupOf(after, vendor.vendorId);
  assert.equal(afterRollup.paidCount, beforeRollup.paidCount + 1);
  assert.equal(afterRollup.paidPoisha, beforeRollup.paidPoisha + amount);
  assert.ok(after.methodTotals.some((entry) => entry.payoutMethodBn === 'bkash' && entry.paidPoisha >= amount));

  // Ledger: an immutable PAYOUT_DISBURSED entry carries the amount and the TrxID.
  const workspace = await readWorkspace(server.baseUrl, session);
  const disbursed = workspace.vendorEscrow.ledgerEntries.find(
    (entry) => entry.entryType === 'PAYOUT_DISBURSED' && entry.referenceNo === 'TRX-AUDIT-DIRECT-1'
  );
  assert.ok(disbursed, 'the ledger must record the disbursement');
  assert.equal(disbursed.vendorId, vendor.vendorId);
  assert.equal(disbursed.amountPoisha, -amount);
  assert.equal(disbursed.proofUrl, 'https://example.com/proof/direct-1');
});

test('direct payout refuses malformed and unsafe input', async () => {
  const session = await loginAdmin(server.baseUrl);
  const vendor = pickVendor((await readRegister(session)).json);
  const base = {
    operation: 'direct_payout',
    vendorId: vendor.vendorId,
    requestedAmountPoisha: 50000,
    payoutMethodBn: 'bkash',
    payoutAccountNo: '01700000000',
    paymentTrxId: 'TRX-AUDIT-BAD',
  };
  for (const [label, patch] of [
    ['amount below the 1 taka minimum', { requestedAmountPoisha: 50 }],
    ['fractional poisha', { requestedAmountPoisha: 500.5 }],
    ['empty TrxID', { paymentTrxId: '' }],
    ['javascript: proof link', { proofUrl: 'javascript:alert(1)' }],
    ['unknown vendor', { vendorId: 'vnd-does-not-exist' }],
  ]) {
    const res = await post(session, { ...base, ...patch });
    assert.equal(res.status, 400, `${label} -> ${res.status} ${res.text.slice(0, 160)}`);
    assert.equal(res.json.success, false, label);
  }
  assert.equal((await post(session, { operation: 'settle_everything' })).status, 400);
  // A settlement above the withdrawable balance needs the explicit auto-credit opt-in.
  const unfunded = await post(session, { ...base, requestedAmountPoisha: 100_000_000 });
  assert.equal(unfunded.status, 400, unfunded.text);
  assert.equal(unfunded.json.success, false);
});

test('request -> approve -> mark paid honours maker-checker and the state machine', async () => {
  const session = await loginAdmin(server.baseUrl);
  const vendor = pickVendor((await readRegister(session)).json);
  await fundVendor(session, vendor.vendorId, 300000);
  const withdrawableBefore = rollupOf((await readRegister(session)).json, vendor.vendorId).balance
    .withdrawablePoisha;

  const requested = await post(session, {
    operation: 'create_payout',
    vendorId: vendor.vendorId,
    requestedAmountPoisha: 100000,
    payoutMethodBn: 'nagad',
    payoutAccountNo: '01800000000',
  });
  assert.equal(requested.status, 201, requested.text);
  const payoutId = requested.json.payout.payoutId;
  assert.equal(requested.json.payout.status, 'requested');

  let register = (await readRegister(session)).json;
  let row = register.rows.find((item) => item.payoutId === payoutId);
  assert.equal(row.status, 'requested');
  assert.equal(row.requestedByUsername, session.username);
  assert.equal(row.blocksCurrentUser, true, 'the register must flag a payout its own maker cannot approve');
  // Funds are held the moment the request is raised.
  assert.equal(rollupOf(register, vendor.vendorId).balance.withdrawablePoisha, withdrawableBefore - 100000);
  const held = (await readWorkspace(server.baseUrl, session)).vendorEscrow.ledgerEntries.find(
    (entry) =>
      entry.entryType === 'PAYOUT_HOLD' &&
      entry.vendorId === vendor.vendorId &&
      entry.amountPoisha === -100000
  );
  assert.ok(held, 'the ledger must record the payout hold');

  // State machine: "paid" requires an approval first.
  const premature = await post(session, {
    operation: 'resolve_payout',
    payoutId,
    decision: 'mark_paid',
    paymentTrxId: 'TRX-EARLY',
  });
  assert.equal(premature.status, 400);
  assert.equal(premature.json.success, false);
  // Maker-checker: the admin who raised the payout may not approve it silently...
  const selfApprove = await post(session, { operation: 'resolve_payout', payoutId, decision: 'approve' });
  assert.equal(selfApprove.status, 400, selfApprove.text);
  assert.equal(selfApprove.json.success, false);
  // ...but may with an explicit, audited override reason.
  const override = await post(session, {
    operation: 'resolve_payout',
    payoutId,
    decision: 'approve',
    selfApprovalOverrideReasonBn: 'Single operator in an automated contract test',
  });
  assert.equal(override.status, 200, override.text);
  assert.equal(override.json.payout.status, 'approved');

  // Marking paid needs a TrxID — and, for the maker, the audited override as well
  // (maker-checker guards both approve and mark_paid; only rejection is exempt).
  const noTrx = await post(session, {
    operation: 'resolve_payout',
    payoutId,
    decision: 'mark_paid',
    selfApprovalOverrideReasonBn: 'Single operator in an automated contract test',
  });
  assert.equal(noTrx.status, 400);
  assert.equal(noTrx.json.success, false);
  const selfPay = await post(session, {
    operation: 'resolve_payout',
    payoutId,
    decision: 'mark_paid',
    paymentTrxId: 'TRX-AUDIT-LIFE-1',
  });
  assert.equal(selfPay.status, 400, selfPay.text);
  assert.equal(selfPay.json.success, false, 'the maker may not mark their own payout paid without an override');
  const paid = await post(session, {
    operation: 'resolve_payout',
    payoutId,
    decision: 'mark_paid',
    paymentTrxId: 'TRX-AUDIT-LIFE-1',
    proofUrl: 'https://example.com/proof/life-1',
    selfApprovalOverrideReasonBn: 'Single operator in an automated contract test',
  });
  assert.equal(paid.status, 200, paid.text);
  assert.equal(paid.json.payout.status, 'paid');
  assert.equal(paid.json.payout.feePoisha, 0);
  assert.equal(paid.json.payout.netPaidPoisha, 100000);

  register = (await readRegister(session)).json;
  row = register.rows.find((item) => item.payoutId === payoutId);
  assert.equal(row.status, 'paid');
  assert.equal(row.paymentTrxId, 'TRX-AUDIT-LIFE-1');
  assert.equal(row.paidByUsername, session.username);
  assert.equal(row.approvedByUsername, session.username);
  assert.deepEqual(
    [...row.timeline.map((event) => event.eventEn)].sort(),
    ['Approved by super admin', 'Marked as paid', 'Payout requested, funds held']
  );
  // A settled payout cannot be approved again.
  const again = await post(session, {
    operation: 'resolve_payout',
    payoutId,
    decision: 'approve',
    selfApprovalOverrideReasonBn: 'Trying twice in a row',
  });
  assert.equal(again.status, 400);
  assert.equal(again.json.success, false);
});

test('settling one request and a direct transfer preserve a second hold for the same vendor', async () => {
  const session = await loginAdmin(server.baseUrl);
  const { vendorId } = pickVendor((await readRegister(session)).json);
  await fundVendor(session, vendorId, 200000);
  const balance = async () => rollupOf((await readRegister(session)).json, vendorId).balance;
  const before = await balance();
  const hold = async () => {
    const result = await post(session, { operation: 'create_payout', vendorId, requestedAmountPoisha: 50000 });
    assert.equal(result.status, 201, result.text);
    return result.json.payout.payoutId;
  };
  const first = await hold();
  const second = await hold();
  assert.equal((await balance()).payoutHoldPoisha, before.payoutHoldPoisha + 100000);
  const resolve = (payoutId, decision, extra = {}) => post(session, {
    operation: 'resolve_payout', payoutId, decision, ...extra,
    selfApprovalOverrideReasonBn: 'Isolated payout hold accounting test',
  });
  const approved = await resolve(first, 'approve');
  assert.equal(approved.status, 200, approved.text);
  const settled = await resolve(first, 'mark_paid', { paymentTrxId: 'HOLD-ISOLATION-REQUEST', feePoisha: 250 });
  assert.equal(settled.status, 200, settled.text);
  assert.equal(settled.json.payout.netPaidPoisha, 49750);
  assert.equal((await balance()).payoutHoldPoisha, before.payoutHoldPoisha + 50000);
  const direct = await post(session, { operation: 'direct_payout', vendorId, requestedAmountPoisha: 50000,
    paymentTrxId: 'HOLD-ISOLATION-DIRECT', payoutMethodBn: 'Bank transfer', payoutAccountNo: '0123456789' });
  assert.equal(direct.status, 201, direct.text);
  assert.equal((await balance()).payoutHoldPoisha, before.payoutHoldPoisha + 50000);
  const workspace = await readWorkspace(server.baseUrl, session);
  assert.deepEqual(workspace.vendorEscrow.vendors.find((row) => row.profile.vendorId === vendorId).balance, await balance());
  const rejected = await resolve(second, 'reject', { rejectionReasonBn: 'Fixture: release only this reservation' });
  assert.equal(rejected.status, 200, rejected.text);
  const after = await balance();
  assert.equal(after.payoutHoldPoisha, before.payoutHoldPoisha);
  assert.equal(after.withdrawablePoisha, before.withdrawablePoisha - 100000);
});

test('rejecting a payout needs a reason and releases the hold', async () => {
  const session = await loginAdmin(server.baseUrl);
  const vendor = pickVendor((await readRegister(session)).json);
  await fundVendor(session, vendor.vendorId, 200000);
  const withdrawableBefore = rollupOf((await readRegister(session)).json, vendor.vendorId).balance
    .withdrawablePoisha;

  const created = await post(session, {
    operation: 'create_payout',
    vendorId: vendor.vendorId,
    requestedAmountPoisha: 50000,
    payoutMethodBn: 'bkash',
    payoutAccountNo: '01700000001',
  });
  assert.equal(created.status, 201, created.text);
  const payoutId = created.json.payout.payoutId;
  assert.equal(
    rollupOf((await readRegister(session)).json, vendor.vendorId).balance.withdrawablePoisha,
    withdrawableBefore - 50000
  );

  const tooShort = await post(session, {
    operation: 'resolve_payout',
    payoutId,
    decision: 'reject',
    rejectionReasonBn: 'no',
  });
  assert.equal(tooShort.status, 400);
  assert.equal(tooShort.json.success, false);
  // Rejecting your own request is not a conflict of interest: no override is needed.
  const rejected = await post(session, {
    operation: 'resolve_payout',
    payoutId,
    decision: 'reject',
    rejectionReasonBn: 'Out of stock for this batch',
  });
  assert.equal(rejected.status, 200, rejected.text);
  assert.equal(rejected.json.payout.status, 'rejected');

  const register = (await readRegister(session)).json;
  const row = register.rows.find((item) => item.payoutId === payoutId);
  assert.equal(row.status, 'rejected');
  assert.equal(row.rejectionReasonBn, 'Out of stock for this batch');
  assert.equal(
    rollupOf(register, vendor.vendorId).balance.withdrawablePoisha,
    withdrawableBefore,
    'a rejection must release the hold'
  );
});

test('payout requests outside the allowed range are refused', async () => {
  const session = await loginAdmin(server.baseUrl);
  const { json: register } = await readRegister(session);
  const vendor = pickVendor(register);
  const base = {
    operation: 'create_payout',
    vendorId: vendor.vendorId,
    payoutMethodBn: 'bkash',
    payoutAccountNo: '01700000002',
  };
  // Far above any seeded balance.
  const above = await post(session, { ...base, requestedAmountPoisha: 99_000_000 });
  assert.equal(above.status, 400, above.text);
  assert.equal(above.json.success, false);
  // Below the schema floor, and below the configured minimum when that is higher.
  assert.equal((await post(session, { ...base, requestedAmountPoisha: 99 })).status, 400);
  if (register.minPayoutRequestPoisha > 100) {
    const below = await post(session, {
      ...base,
      requestedAmountPoisha: register.minPayoutRequestPoisha - 1,
    });
    assert.equal(below.status, 400, below.text);
    assert.equal(below.json.success, false);
  }
});

test('direct settlement refuses an excessive fee and a reused vendor transaction reference without moving money', async () => {
  const session = await loginAdmin(server.baseUrl);
  const vendor = pickVendor((await readRegister(session)).json);
  await fundVendor(session, vendor.vendorId, 200000);
  const base = {
    operation: 'direct_payout', vendorId: vendor.vendorId, requestedAmountPoisha: 50000,
    feePoisha: 50001, payoutMethodBn: 'bkash', payoutAccountNo: '01700000000',
    paymentTrxId: 'TRX-FEE-GUARD-1',
  };
  const before = (await readRegister(session)).json;
  const excessive = await post(session, base);
  assert.equal(excessive.status, 400, excessive.text);
  assert.equal((await readRegister(session)).json.rows.length, before.rows.length);

  const first = await post(session, { ...base, feePoisha: 925 });
  assert.equal(first.status, 201, first.text);
  const balanceAfter = rollupOf((await readRegister(session)).json, vendor.vendorId).balance.withdrawablePoisha;
  const duplicate = await post(session, { ...base, feePoisha: 925, paymentTrxId: ' trx-fee-guard-1 ' });
  assert.equal(duplicate.status, 400, duplicate.text);
  const after = (await readRegister(session)).json;
  assert.equal(after.rows.filter((row) => row.paymentTrxId?.toUpperCase() === 'TRX-FEE-GUARD-1').length, 1);
  assert.equal(rollupOf(after, vendor.vendorId).balance.withdrawablePoisha, balanceAfter);
});

test('approved payout cannot reuse a settled TrxID or charge more than the amount held', async () => {
  const session = await loginAdmin(server.baseUrl);
  const vendor = pickVendor((await readRegister(session)).json);
  await fundVendor(session, vendor.vendorId, 200000);
  const first = await post(session, {
    operation: 'direct_payout', vendorId: vendor.vendorId, requestedAmountPoisha: 50000,
    payoutMethodBn: 'bkash', payoutAccountNo: '01700000000', paymentTrxId: 'TRX-LIFE-GUARD-1',
  });
  assert.equal(first.status, 201, first.text);
  const created = await post(session, {
    operation: 'create_payout', vendorId: vendor.vendorId, requestedAmountPoisha: 50000,
    payoutMethodBn: 'bkash', payoutAccountNo: '01700000000',
  });
  assert.equal(created.status, 201, created.text);
  const payoutId = created.json.payout.payoutId;
  const approved = await post(session, {
    operation: 'resolve_payout', payoutId, decision: 'approve',
    selfApprovalOverrideReasonBn: 'Fixture maker checker override',
  });
  assert.equal(approved.status, 200, approved.text);
  const before = (await readRegister(session)).json;
  const body = {
    operation: 'resolve_payout', payoutId, decision: 'mark_paid',
    selfApprovalOverrideReasonBn: 'Fixture maker checker override',
    paymentTrxId: 'TRX-LIFE-GUARD-1', feePoisha: 925,
  };
  assert.equal((await post(session, body)).status, 400);
  assert.equal((await post(session, { ...body, paymentTrxId: 'TRX-LIFE-NEW-1', feePoisha: 50001 })).status, 400);
  const after = (await readRegister(session)).json;
  assert.equal(after.rows.find((row) => row.payoutId === payoutId).status, 'approved');
  assert.deepEqual(after.totals, before.totals);
});

test('legacy workspace payout endpoint cannot approve or settle an already rejected request', async () => {
  const session = await loginAdmin(server.baseUrl);
  const vendor = pickVendor((await readRegister(session)).json);
  await fundVendor(session, vendor.vendorId, 100000);
  const created = await post(session, {
    operation: 'create_payout', vendorId: vendor.vendorId, requestedAmountPoisha: 50000,
  });
  assert.equal(created.status, 201, created.text);
  const payoutId = created.json.payout.payoutId;
  const rejected = await post(session, {
    operation: 'resolve_payout', payoutId, decision: 'reject', rejectionReasonBn: 'Fixture cancellation',
  });
  assert.equal(rejected.status, 200, rejected.text);
  const before = (await readRegister(session)).json;
  for (const action of [
    { decision: 'approve' },
    { decision: 'mark_paid', paymentTrxId: 'TRX-LEGACY-REJECTED-1' },
    { decision: 'reject', rejectionReasonBn: 'Again cancelled' },
  ]) {
    const res = await adminRequest(server.baseUrl, session, 'POST', WORKSPACE, {
      operation: 'resolve_vendor_payout', payoutId, ...action,
    });
    assert.equal(res.status, 400, `${action.decision} -> ${res.status} ${res.text}`);
  }
  const after = (await readRegister(session)).json;
  assert.equal(after.rows.find((row) => row.payoutId === payoutId).status, 'rejected');
  assert.deepEqual(after.totals, before.totals);
  assert.equal(rollupOf(after, vendor.vendorId).balance.withdrawablePoisha,
    rollupOf(before, vendor.vendorId).balance.withdrawablePoisha);
});

test('concurrent requests cannot reserve the same funds twice', async () => {
  const session = await loginAdmin(server.baseUrl);
  const vendor = pickVendor((await readRegister(session)).json);
  await fundVendor(session, vendor.vendorId, 100000);
  const before = rollupOf((await readRegister(session)).json, vendor.vendorId).balance.withdrawablePoisha;
  const amount = Math.floor(before / 2) + 1;
  const body = { operation: 'create_payout', vendorId: vendor.vendorId, requestedAmountPoisha: amount };
  const [a, b] = await Promise.all([post(session, body), post(session, body)]);
  assert.deepEqual([a.status, b.status].sort(), [201, 400]);
  const accepted = a.status === 201 ? a.json.payout : b.json.payout;
  const after = (await readRegister(session)).json;
  assert.equal(rollupOf(after, vendor.vendorId).balance.withdrawablePoisha, before - amount);
  assert.equal(after.rows.filter((row) => row.payoutId === accepted.payoutId).length, 1);
});

test('escrow maturity cron route enforces CRON_SECRET and workspace promote_matured_escrow + enriched history work end-to-end', async () => {
  const anonRes = await fetch(`${server.baseUrl}/api/cron/escrow-maturity`);
  assert.equal(anonRes.status, 401);

  const wrongRes = await fetch(`${server.baseUrl}/api/cron/escrow-maturity`, {
    headers: { Authorization: 'Bearer wrong-secret-value' },
  });
  assert.equal(wrongRes.status, 401);

  const okRes = await fetch(`${server.baseUrl}/api/cron/escrow-maturity`, {
    headers: { Authorization: `Bearer ${FIXTURE_CRON_SECRET}` },
  });
  assert.equal(okRes.status, 200);
  const okBody = await okRes.json();
  assert.equal(okBody.success, true);
  assert.equal(typeof okBody.promotedCount, 'number');
  assert.equal(typeof okBody.totalPromotedPoisha, 'number');

  const session = await loginAdmin(server.baseUrl);
  const staff = await createStaffSession(server.baseUrl, session);
  const vendorId = '00000000-0000-4000-8000-000000000901';

  // Non-super-admin cannot trigger promote_matured_escrow
  const staffPromote = await adminRequest(server.baseUrl, staff, 'POST', WORKSPACE, {
    operation: 'promote_matured_escrow',
    vendorId,
  });
  assert.equal(staffPromote.status, 403);

  // Super admin can trigger vendor-scoped promote_matured_escrow
  const adminPromote = await adminRequest(server.baseUrl, session, 'POST', WORKSPACE, {
    operation: 'promote_matured_escrow',
    vendorId,
  });
  assert.equal(adminPromote.status, 200, adminPromote.text);
  assert.equal(adminPromote.json.success, true);

  // Workspace exposes lockedEscrowDiagnostics summary
  const ws = await readWorkspace(server.baseUrl, session);
  assert.ok(ws.vendorEscrow.lockedEscrowDiagnostics);
  assert.equal(typeof ws.vendorEscrow.lockedEscrowDiagnostics.totalLockedOrders, 'number');

  // Enriched A-to-Z history includes remittance category, orderNo, orderContext, financialContext, and no PII leakage
  const remitHistory = await adminRequest(
    server.baseUrl,
    session,
    'GET',
    '/api/admin/vendors?history=1&category=remittance'
  );
  assert.equal(remitHistory.status, 200, remitHistory.text);
  assert.equal(remitHistory.json.success, true);
  assert.ok(remitHistory.json.entries.length >= 1, 'remittance events should appear in history');
  const remitRow = remitHistory.json.entries[0];
  assert.equal(remitRow.orderNo, 'ORD-261106-0001');
  assert.ok(remitRow.orderContext, 'orderContext should be attached for clickable order history');
  assert.equal('customerPhone' in remitRow.orderContext, false);
  assert.equal('streetAddress' in remitRow.orderContext, false);

  const escrowHistory = await adminRequest(
    server.baseUrl,
    session,
    'GET',
    `/api/admin/vendors?history=1&category=escrow&vendorId=${encodeURIComponent(vendorId)}`
  );
  assert.equal(escrowHistory.status, 200, escrowHistory.text);
  assert.ok(
    escrowHistory.json.entries.some((entry) => entry.action === 'VENDOR_ESCROW_EARLY_RELEASE' && entry.orderNo === 'ORD-261106-0001'),
    'escrow unlock audit must carry clickable orderNo in history'
  );
});

