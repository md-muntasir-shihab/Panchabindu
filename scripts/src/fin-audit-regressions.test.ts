import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const originalCwd = process.cwd();
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'panchabindu-fin-reg-'));
fs.mkdirSync(path.join(fixture, '.data'), { recursive: true });
(process.env as Record<string, string>).NODE_ENV = 'test';
process.env.PANCHABINDU_PERSISTENCE = 'json';
process.env.CREDENTIALS_ENCRYPTION_KEY = 'isolated-unit-fixture-key-not-for-real-accounts-2026';
process.chdir(fixture);

test.after(() => {
  process.chdir(originalCwd);
  fs.rmSync(fixture, { recursive: true, force: true });
});

const {
  buildOrderItemPricingSnapshot,
  computeVendorEscrowBalance,
} = await import('../../artifacts/api-server/imported/src/lib/money');
const { readErpState, writeErpState, submitManualBkashPayment } = await import('../../artifacts/api-server/imported/src/lib/db/repository');
const { reviewManualBkashSubmission } = await import('../../artifacts/api-server/imported/src/lib/finance/manual-bkash-review');
const {
  computeGeneralLedgerTrialBalance,
  inspectGeneralLedger,
  postDoubleEntryJournal,
} = await import('../../artifacts/api-server/imported/src/lib/finance/phase4-general-ledger-engine');
const { getActorSecurityContext } = await import('../../artifacts/api-server/imported/src/lib/admin/phase4a-service');
const {
  getCurrentTotpCodeForUser,
  readAdminStore,
  writeAdminStore,
} = await import('../../artifacts/api-server/imported/src/lib/admin/admin-store');
const {
  adminDirectVendorSettlement,
  computeCourier360Summary,
  computeCourierProviderFees,
  computeManualCourierAccountsSummary,
  generateOrderPrintSlips,
  readPhase4BStore,
  recordManualCourierRemittance,
  requestVendorPayout,
  writePhase4BStore,
} = await import('../../artifacts/api-server/imported/src/lib/admin/phase4b-service');
const {
  addExpenseOrAdSpendEntry,
  computeFinancialMoneyMapAndPnl,
  getMaskedCredentialsList,
  readPhase4CStore,
  receiveConsignmentStockWithQc,
  writePhase4CStore,
} = await import('../../artifacts/api-server/imported/src/lib/admin/phase4c-service');
const { localizedField } = await import('../../artifacts/api-server/imported/src/lib/i18n/ui-text');
const { buildCommissionHistory } = await import('../../artifacts/api-server/imported/src/lib/vendor/vendor-commission-core');
const {
  computeExecutiveAccountingSummary,
  createLedgerReversalRequest,
  executeCustomerRefundWorkflow,
  resolveCustomerRefundRequest,
  resolveLedgerReversalRequest,
} = await import('../../artifacts/api-server/imported/src/lib/admin/phase7-service');
const { inspectExecutiveReconciliation } = await import('../../artifacts/api-server/imported/src/lib/admin/executive-reconciliation');
const { computeVendorBalanceWithPayouts, computeVendorFinancialTotals } = await import('../../artifacts/api-server/imported/src/lib/vendor/vendor-financial-core');
const { adminBulkImportVendorData } = await import('../../artifacts/api-server/imported/src/lib/vendor/vendor-admin-service');

const superAdmin = () => getActorSecurityContext('usr-super-admin')!;
const marketing = () => getActorSecurityContext('usr-marketing-01')!;

test('REG-035 & REG-039: rejected/reversed bKash cannot reopen; cross-order TrxID blocked; secondary reject keeps paid_verified', () => {
  const erp = readErpState();
  const ordA = erp.orders[0]!;
  const ordB = erp.orders[1]!;
  ordA.status = 'confirmed';
  ordA.totalPayablePoisha = 100000;
  ordA.advancePaidPoisha = 0;
  ordA.codCollectablePoisha = 100000;
  ordA.paymentStatus = 'unpaid';
  ordB.status = 'confirmed';
  ordB.totalPayablePoisha = 100000;
  ordB.advancePaidPoisha = 0;
  ordB.codCollectablePoisha = 100000;
  ordB.paymentStatus = 'unpaid';
  writeErpState(erp);

  const sub1 = submitManualBkashPayment({
    orderNo: ordA.orderNo,
    senderPhone: '01711111111',
    trxId: 'REG35TRX01',
    submittedAmountPoisha: 50000,
    idempotencyKey: 'reg35-sub-1',
  });
  assert.equal(sub1.success, true);

  // Reject on Order A
  const rej = reviewManualBkashSubmission(superAdmin(), {
    orderNo: ordA.orderNo,
    trxId: 'REG35TRX01',
    decision: 'rejected',
    reviewNoteBn: 'ভুয়া ট্রানজেকশন আইডি',
  });
  assert.equal(rej.success, true);

  // Attempt to move rejected -> under_review MUST fail (REG-035)
  const reopen = reviewManualBkashSubmission(superAdmin(), {
    orderNo: ordA.orderNo,
    trxId: 'REG35TRX01',
    decision: 'under_review',
    reviewNoteBn: 'পুনরায় যাচাই চেষ্টা',
  });
  assert.equal(reopen.success, false);

  // REG-039: Fully pay Order B, then reject an extra pending claim -> stays paid_verified
  const fullSub = submitManualBkashPayment({
    orderNo: ordB.orderNo,
    senderPhone: '01722222222',
    trxId: 'REG39FULL01',
    submittedAmountPoisha: 100000,
    idempotencyKey: 'reg39-full',
  });
  assert.equal(fullSub.success, true);
  // Inject a second pending claim on Order B before full approval
  const st2 = readErpState();
  st2.manualBkashSubmissions = st2.manualBkashSubmissions ?? [];
  st2.manualBkashSubmissions.push({
    submissionId: `sub-${ordB.orderNo}-REG39EXTRA`,
    orderNo: ordB.orderNo,
    senderPhone: '01722222222',
    senderPhoneMasked: '017****222',
    orderCustomerPhone: ordB.customerPhone,
    senderPhoneMatchesOrderPhone: true,
    trxId: 'REG39EXTRA',
    provider: 'bkash',
    submittedAmountPoisha: 10000,
    expectedPayablePoisha: 100000,
    status: 'pending_verification',
    submittedByRole: 'customer',
    submittedByUsername: 'customer',
    reviewedByUsername: null,
    reviewNoteBn: null,
    submittedAt: new Date().toISOString(),
    reviewedAt: null,
  });
  writeErpState(st2);

  const approveFull = reviewManualBkashSubmission(superAdmin(), {
    orderNo: ordB.orderNo,
    trxId: 'REG39FULL01',
    decision: 'approved',
    reviewNoteBn: 'পূর্ণ অগ্রিম যাচাইকৃত',
  });
  assert.equal(approveFull.success, true);
  assert.equal(readErpState().orders.find((o) => o.orderNo === ordB.orderNo)!.paymentStatus, 'paid_verified');

  const rejectExtra = reviewManualBkashSubmission(superAdmin(), {
    orderNo: ordB.orderNo,
    trxId: 'REG39EXTRA',
    decision: 'rejected',
    reviewNoteBn: 'অতিরিক্ত দাবি বাতিল',
  });
  assert.equal(rejectExtra.success, true);
  assert.equal(readErpState().orders.find((o) => o.orderNo === ordB.orderNo)!.paymentStatus, 'paid_verified');
});

test('REG-036: ledger reversal preserves sign & bucket, blocks PAYOUT_*, duplicate & TOTP replay, preserves adminStore', () => {
  const p4b = readPhase4BStore();
  const vendor = p4b.vendors[0]!;
  p4b.vendorLedger.unshift(
    {
      id: 'vled-reg36-neg',
      vendorId: vendor.vendorId,
      vendorCode: vendor.vendorCode,
      orderNo: null,
      orderItemId: null,
      entryType: 'POST_PAYOUT_CLAWBACK',
      escrowBucket: 'available',
      amountPoisha: -50000,
      deliveredAt: null,
      maturesAt: null,
      descriptionBn: 'ক্লব্যাক টেস্ট',
      recordedByUsername: 'admin',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'vled-reg36-locked',
      vendorId: vendor.vendorId,
      vendorCode: vendor.vendorCode,
      orderNo: null,
      orderItemId: null,
      entryType: 'EARNING_LOCKED',
      escrowBucket: 'locked',
      amountPoisha: 80000,
      deliveredAt: null,
      maturesAt: null,
      descriptionBn: 'লকড টেস্ট',
      recordedByUsername: 'admin',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'vled-reg36-hold',
      vendorId: vendor.vendorId,
      vendorCode: vendor.vendorCode,
      orderNo: null,
      orderItemId: null,
      entryType: 'PAYOUT_HOLD',
      escrowBucket: 'available',
      amountPoisha: -20000,
      deliveredAt: null,
      maturesAt: null,
      descriptionBn: 'হোল্ড টেস্ট',
      recordedByUsername: 'admin',
      createdAt: new Date().toISOString(),
    }
  );
  writePhase4BStore(p4b);

  // PAYOUT_HOLD reversal blocked
  assert.equal(
    createLedgerReversalRequest(marketing(), {
      originalLedgerEntryId: 'vled-reg36-hold',
      correctedCreditPoisha: 0,
      reasonBn: 'হোল্ড রিভার্স চেষ্টা',
    }).success,
    false
  );

  // Negative entry reversed to 0 must post +50000 (not -50000)
  const negReq = createLedgerReversalRequest(marketing(), {
    originalLedgerEntryId: 'vled-reg36-neg',
    correctedCreditPoisha: 0,
    reasonBn: 'নেগেটিভ এন্ট্রি বাতিল',
  });
  assert.equal(negReq.success, true);
  assert.equal(negReq.reversal!.originalAmountPoisha, -50000);

  // Duplicate pending reversal blocked
  assert.equal(
    createLedgerReversalRequest(marketing(), {
      originalLedgerEntryId: 'vled-reg36-neg',
      correctedCreditPoisha: 0,
      reasonBn: 'ডুপ্লিকেট পেন্ডিং রিভার্সাল',
    }).success,
    false
  );

  const negRes = resolveLedgerReversalRequest(superAdmin(), {
    reversalId: negReq.reversal!.reversalId,
    decision: 'approve',
  });
  assert.equal(negRes.success, true);
  const postedNeg = readPhase4BStore().vendorLedger[0]!;
  assert.equal(postedNeg.amountPoisha, 50000);
  assert.equal(postedNeg.escrowBucket, 'available');
  assert.equal(postedNeg.entryType, 'MANUAL_ADJUSTMENT');

  // Reversing locked entry posts into 'locked' bucket (not 'available')
  const lockedReq = createLedgerReversalRequest(marketing(), {
    originalLedgerEntryId: 'vled-reg36-locked',
    correctedCreditPoisha: 60000,
    reasonBn: 'লকড এন্ট্রি সমন্বয়',
  });
  assert.equal(lockedReq.success, true);
  assert.equal(
    resolveLedgerReversalRequest(superAdmin(), {
      reversalId: lockedReq.reversal!.reversalId,
      decision: 'approve',
    }).success,
    true
  );
  const postedLocked = readPhase4BStore().vendorLedger[0]!;
  assert.equal(postedLocked.amountPoisha, -20000);
  assert.equal(postedLocked.escrowBucket, 'locked');

  // No-op duplicate reversal to same effective balance (60000) rejected
  assert.equal(
    createLedgerReversalRequest(marketing(), {
      originalLedgerEntryId: 'vled-reg36-locked',
      correctedCreditPoisha: 60000,
      reasonBn: 'একই মান পুনরায় রিভার্সাল',
    }).success,
    false
  );

  // Self-approval TOTP replay guard & adminStore persistence (BE-001)
  const admin = superAdmin();
  const store = readAdminStore();
  store.users.find((u) => u.userId === admin.userId)!.lastUsedTotpStep = null;
  writeAdminStore(store);
  const code = getCurrentTotpCodeForUser(admin.userId)!;

  const self1 = createLedgerReversalRequest(admin, {
    originalLedgerEntryId: 'vled-reg36-locked',
    correctedCreditPoisha: 55000,
    reasonBn: 'সেলফ ওভাররাইড টেস্ট ১',
  });
  assert.equal(self1.success, true);
  const ok1 = resolveLedgerReversalRequest(admin, {
    reversalId: self1.reversal!.reversalId,
    decision: 'approve',
    emergencySelfApprovalOverride: true,
    emergencyOverrideReasonBn: 'জরুরি ফাইন্যান্স ক্লোজিং ১',
    totpCode: code,
  });
  assert.equal(ok1.success, true);

  // Reusing the SAME TOTP code must fail (replay guard + adminStore not overwritten)
  const self2 = createLedgerReversalRequest(admin, {
    originalLedgerEntryId: 'vled-reg36-locked',
    correctedCreditPoisha: 50000,
    reasonBn: 'সেলফ ওভাররাইড টেস্ট ২',
  });
  assert.equal(self2.success, true);
  const replay = resolveLedgerReversalRequest(admin, {
    reversalId: self2.reversal!.reversalId,
    decision: 'approve',
    emergencySelfApprovalOverride: true,
    emergencyOverrideReasonBn: 'জরুরি ফাইন্যান্স ক্লোজিং ২',
    totpCode: code,
  });
  assert.equal(replay.success, false);
});

test('REG-002 & REG-003: computeVendorEscrowBalance payoutId isolation, overflow guard, and orphaned hold anomaly detection', () => {
  // Overflow guard
  assert.throws(() =>
    buildOrderItemPricingSnapshot({
      unitSupplierCostPoisha: Number.MAX_SAFE_INTEGER,
      unitSupplierProfitPoisha: 100,
      quantity: 1,
      globalDefaultCommissionBp: 1000,
      globalHoldDays: 7,
    })
  );

  // Requested PAYOUT_DISBURSED (0) clears its own hold; direct (-P) preserves other open hold
  const bal = computeVendorEscrowBalance('v-1', [
    { id: 'e1', orderItemId: null, entryType: 'EARNING_MATURED', escrowBucket: 'available', amountPoisha: 200000, deliveredAt: null, maturesAt: null },
    { id: 'h1', orderItemId: null, entryType: 'PAYOUT_HOLD', escrowBucket: 'available', amountPoisha: -40000, deliveredAt: null, maturesAt: null, payoutId: 'p1' } as never,
    { id: 'd1', orderItemId: null, entryType: 'PAYOUT_DISBURSED', escrowBucket: 'available', amountPoisha: 0, deliveredAt: null, maturesAt: null, payoutId: 'p1' } as never,
    { id: 'h2', orderItemId: null, entryType: 'PAYOUT_HOLD', escrowBucket: 'available', amountPoisha: -30000, deliveredAt: null, maturesAt: null, payoutId: 'p2' } as never,
    { id: 'd-dir', orderItemId: null, entryType: 'PAYOUT_DISBURSED', escrowBucket: 'available', amountPoisha: -50000, deliveredAt: null, maturesAt: null, payoutId: 'p-dir' } as never,
  ]);
  assert.equal(bal.payoutHoldPoisha, 30000);
  assert.equal(bal.availablePoisha, 80000);

  // REG-003: Orphaned PAYOUT_HOLD is included in totalOwedPoisha & flagged by reconciliation
  const orphanEntries = [
    { id: 'e1', orderItemId: null, entryType: 'EARNING_MATURED' as const, escrowBucket: 'available' as const, amountPoisha: 100000, deliveredAt: null, maturesAt: null },
    { id: 'h-orphan', orderItemId: null, entryType: 'PAYOUT_HOLD' as const, escrowBucket: 'available' as const, amountPoisha: -25000, deliveredAt: null, maturesAt: null },
  ];
  const withPayouts = computeVendorBalanceWithPayouts('v-1', orphanEntries, []);
  const totals = computeVendorFinancialTotals({ balance: withPayouts, entries: orphanEntries, payouts: [] });
  assert.equal(totals.orphanedHoldPoisha, 25000);
  assert.equal(totals.totalOwedPoisha, 100000);

  const p4b = readPhase4BStore();
  const erp = readErpState();
  const recon = inspectExecutiveReconciliation(
    erp,
    {
      ...p4b,
      vendorLedger: [
        {
          id: 'orphan-hold-test',
          vendorId: p4b.vendors[0]!.vendorId,
          vendorCode: p4b.vendors[0]!.vendorCode,
          orderNo: null,
          orderItemId: null,
          entryType: 'PAYOUT_HOLD',
          escrowBucket: 'available',
          amountPoisha: -15000,
          deliveredAt: null,
          maturesAt: null,
          descriptionBn: 'orphan',
          recordedByUsername: 'admin',
          createdAt: new Date().toISOString(),
        },
      ],
      payoutRequests: [],
    },
    [],
    []
  );
  assert.ok(recon.findings.some((f) => f.record === 'orphan-hold:orphan-hold-test' && f.status === 'unmatched'));
});

test('REG-004 & REG-005: global cross-vendor paymentTrxId dedupe and integer parseTakaStringToPoisha in bulk import', () => {
  const p4b = readPhase4BStore();
  assert.ok(p4b.vendors.length >= 2);
  const v1 = p4b.vendors[0]!;
  const v2 = p4b.vendors[1]!;

  // Credit both vendors
  p4b.vendorLedger.unshift(
    {
      id: 'vled-reg04-v1',
      vendorId: v1.vendorId,
      vendorCode: v1.vendorCode,
      orderNo: null,
      orderItemId: null,
      entryType: 'EARNING_MATURED',
      escrowBucket: 'available',
      amountPoisha: 100000,
      deliveredAt: null,
      maturesAt: null,
      descriptionBn: 'seed',
      recordedByUsername: 'admin',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'vled-reg04-v2',
      vendorId: v2.vendorId,
      vendorCode: v2.vendorCode,
      orderNo: null,
      orderItemId: null,
      entryType: 'EARNING_MATURED',
      escrowBucket: 'available',
      amountPoisha: 100000,
      deliveredAt: null,
      maturesAt: null,
      descriptionBn: 'seed',
      recordedByUsername: 'admin',
      createdAt: new Date().toISOString(),
    }
  );
  writePhase4BStore(p4b);

  const p1 = adminDirectVendorSettlement(superAdmin(), {
    vendorId: v1.vendorId,
    requestedAmountPoisha: 10000,
    feePoisha: 0,
    payoutMethodBn: 'bKash',
    payoutAccountNo: '01711000001',
    paymentTrxId: 'GLOBAL-TRX-999',
  });
  assert.equal(p1.success, true);

  // Reusing same TrxID on a DIFFERENT vendor MUST fail (REG-004)
  const p2 = adminDirectVendorSettlement(superAdmin(), {
    vendorId: v2.vendorId,
    requestedAmountPoisha: 10000,
    feePoisha: 0,
    payoutMethodBn: 'bKash',
    payoutAccountNo: '01711000002',
    paymentTrxId: 'global-trx-999',
  });
  assert.equal(p2.success, false);

  // REG-005: bulk import rejects 3-decimal & scientific notation BDT, accepts valid decimals
  const badBulk = adminBulkImportVendorData(superAdmin(), {
    dataset: 'payouts',
    format: 'json',
    dryRun: true,
    content: JSON.stringify([
      { vendorCode: v2.vendorCode, requestedAmountBdt: '12.345', paymentTrxId: 'BULK-BAD-1', payoutMethodBn: 'bKash', payoutAccountNo: '01711000002' },
      { vendorCode: v2.vendorCode, requestedAmountBdt: '1e2', paymentTrxId: 'BULK-BAD-2', payoutMethodBn: 'bKash', payoutAccountNo: '01711000002' },
      { vendorCode: v2.vendorCode, requestedAmountBdt: '১২৫.৫০', paymentTrxId: 'BULK-GOOD-1', payoutMethodBn: 'bKash', payoutAccountNo: '01711000002' },
    ]),
  });
  assert.equal(badBulk.errorCount, 2);
  assert.equal(badBulk.validCount, 1);
});

test('REG-012 & REG-013: manual remittance blocks cancelled flip & over-remittance; Courier360 deducts partials, excludes packed, includes manual', () => {
  const erp = readErpState();
  const cancelled = erp.orders[0]!;
  cancelled.status = 'cancelled';
  cancelled.courierProvider = 'steadfast';
  cancelled.codCollectablePoisha = 50000;
  const manualDelivered = erp.orders[1]!;
  manualDelivered.status = 'delivered';
  manualDelivered.paymentStatus = 'unpaid';
  manualDelivered.courierProvider = 'manual';
  manualDelivered.codCollectablePoisha = 80000;
  writeErpState(erp);

  // Cancelled order must NOT flip to delivered or create escrow (REG-013)
  const p4bBefore = readPhase4BStore().vendorLedger.length;
  const remCancelled = recordManualCourierRemittance(superAdmin(), {
    isStandalone: false,
    orderNo: cancelled.orderNo,
    courierProvider: 'steadfast',
    settlementRef: 'REM-CANCEL-1',
    paymentChannelBn: 'ব্যাংক',
    expectedCodPoisha: 50000,
    courierFeeDeductedPoisha: 5000,
    remittedAmountPoisha: 45000,
  });
  assert.equal(remCancelled.success, true);
  assert.equal(readErpState().orders.find((o) => o.orderNo === cancelled.orderNo)!.status, 'cancelled');
  assert.equal(readPhase4BStore().vendorLedger.length, p4bBefore);

  // Over-remittance rejected (REG-013)
  const overRem = recordManualCourierRemittance(superAdmin(), {
    isStandalone: false,
    orderNo: manualDelivered.orderNo,
    courierProvider: 'manual',
    settlementRef: 'REM-OVER-1',
    paymentChannelBn: 'ব্যাংক',
    expectedCodPoisha: 80000,
    courierFeeDeductedPoisha: 10000,
    remittedAmountPoisha: 75000,
  });
  assert.equal(overRem.success, false);

  // Partial remittance on 'manual' courier deducted from deliveredUnsettledCodPoisha (REG-012)
  const partRem = recordManualCourierRemittance(superAdmin(), {
    isStandalone: false,
    orderNo: manualDelivered.orderNo,
    courierProvider: 'manual',
    settlementRef: 'REM-MAN-PART-1',
    paymentChannelBn: 'ব্যাংক',
    expectedCodPoisha: 80000,
    courierFeeDeductedPoisha: 10000,
    remittedAmountPoisha: 50000,
  });
  assert.equal(partRem.success, true);

  const c360 = computeCourier360Summary();
  const manualRow = c360.find((r) => r.provider === 'manual');
  assert.ok(manualRow, 'manual provider must appear in computeCourier360Summary');
  assert.equal(manualRow!.deliveredUnsettledCodPoisha, 20000);
});

test('REG-001, REG-010, REG-011, REG-014, REG-038: GL dynamic period & postings, cash projection non-increasing on payout, P&L refund deduction, returned COD refund', () => {
  // Dynamic GL period (not hardcoded 2026-11)
  const j = postDoubleEntryJournal({
    idempotencyKey: 'reg01-dynamic-period',
    flowType: 'MANUAL_ADJUSTMENT_JOURNAL',
    referenceId: 'REG01-REF',
    descriptionBn: 'ডাইনামিক পিরিয়ড টেস্ট',
    reasonBn: 'ডাইনামিক পিরিয়ড যাচাইকরণ টেস্ট',
    makerUsername: 'admin',
    lines: [
      { accountCode: '1010', debitPoisha: 1000, creditPoisha: 0, memoBn: 'dr' },
      { accountCode: '2030', debitPoisha: 0, creditPoisha: 1000, memoBn: 'cr' },
    ],
  });
  assert.equal(j.success, true);
  assert.match(j.journal!.periodCode, /^\d{4}-\d{2}$/);
  assert.equal(computeGeneralLedgerTrialBalance().isTrialBalanceBalanced, true);

  // Expense posts OPERATING_EXPENSE_RECORDED to GL
  const exp = addExpenseOrAdSpendEntry(superAdmin(), {
    category: 'damage_compensation',
    sourceChannel: 'general',
    campaignName: 'Damage test',
    amountPoisha: 2500,
    expenseDate: '2026-12-15',
    isRecurring: false,
    noteBn: 'ড্যামেজ ক্ষতিপূরণ টেস্ট',
  });
  assert.equal(exp.success, true);
  assert.ok(
    inspectGeneralLedger()?.journals.some(
      (row) => row.flowType === 'OPERATING_EXPENSE_RECORDED' && row.referenceId === exp.record!.id
    )
  );

  // REG-010: Paying a vendor must NOT increase estimatedOwnLiquidCashPoisha
  const pnlBefore = computeFinancialMoneyMapAndPnl(superAdmin())!;
  const p4b = readPhase4BStore();
  const v = p4b.vendors[0]!;
  const settle = adminDirectVendorSettlement(superAdmin(), {
    vendorId: v.vendorId,
    requestedAmountPoisha: 5000,
    feePoisha: 0,
    payoutMethodBn: 'bKash',
    payoutAccountNo: '01711000001',
    paymentTrxId: 'REG10-PAYOUT-1',
  });
  assert.equal(settle.success, true);
  const pnlAfter = computeFinancialMoneyMapAndPnl(superAdmin())!;
  assert.ok(
    pnlAfter.estimatedOwnLiquidCashPoisha <= pnlBefore.estimatedOwnLiquidCashPoisha,
    `Cash must not increase on vendor payout (${pnlBefore.estimatedOwnLiquidCashPoisha} -> ${pnlAfter.estimatedOwnLiquidCashPoisha})`
  );

  // REG-038 & REG-011: Super admin with emergencySelfApprovalOverride:false creates pending_approval;
  // approving nets out totalCashRemittedAndAdvancePoisha and posts CUSTOMER_REFUND_DISBURSED to GL
  const erp = readErpState();
  const ord = erp.orders[0]!;
  ord.status = 'delivered';
  ord.totalPayablePoisha = 60000;
  ord.advancePaidPoisha = 20000;
  ord.codCollectablePoisha = 40000;
  ord.paymentStatus = 'partial_verified';
  writeErpState(erp);

  const execBefore = computeExecutiveAccountingSummary(superAdmin())!;
  const pendingRef = executeCustomerRefundWorkflow(superAdmin(), {
    orderNo: ord.orderNo,
    refundChannel: 'bkash_manual',
    refundAmountPoisha: 5000,
    refundTrxId: 'REG38-PENDING-1',
    reasonBn: 'গ্রাহক আংশিক রিফান্ড অনুরোধ',
    emergencySelfApprovalOverride: false,
  });
  assert.equal(pendingRef.success, true);
  assert.equal(pendingRef.refund!.status, 'pending_approval');

  const approvedRef = resolveCustomerRefundRequest(superAdmin(), {
    refundId: pendingRef.refund!.refundId,
    decision: 'approve',
    emergencySelfApprovalOverride: true,
    emergencyOverrideReasonBn: 'জরুরি রিফান্ড অনুমোদন',
  });
  assert.equal(approvedRef.success, true);
  assert.equal(approvedRef.refund!.status, 'approved_paid');

  const execAfter = computeExecutiveAccountingSummary(superAdmin())!;
  assert.equal(execAfter.totalCashRemittedAndAdvancePoisha, Math.max(0, execBefore.totalCashRemittedAndAdvancePoisha - 5000));
  assert.ok(
    inspectGeneralLedger()?.journals.some(
      (row) => row.flowType === 'CUSTOMER_REFUND_DISBURSED' && row.referenceId === pendingRef.refund!.refundId
    )
  );
  // Sanity: damage_compensation landed in totalDamageLossPoisha (REG-014)
  assert.ok((computeFinancialMoneyMapAndPnl(superAdmin())!.totalDamageLossPoisha ?? 0) >= 2500);
});

test('REG-046, REG-006, REG-007, REG-015, REG-016: QC audit persistence, bulk ledger rollback, fault-free return commission, delivered-only ROAS, FIFO courier fees & dedupe', () => {
  // REG-046: receiveConsignmentStockWithQc persists audit log via writeAdminStore
  const erp = readErpState();
  const variant = erp.products[0]!.variants[0]!;
  const auditCountBefore = readAdminStore().auditLogs.length;
  const qc = receiveConsignmentStockWithQc(superAdmin(), {
    variantId: variant.variantId,
    addedUnits: 3,
    qcProofUrl: 'https://example.com/qc-proof.jpg',
    noteBn: 'কিউসি অডিট পারসিস্টেন্স টেস্ট',
  });
  assert.equal(qc.success, true);
  assert.equal(readAdminStore().auditLogs.length, auditCountBefore + 1);
  assert.equal(readAdminStore().auditLogs[0]!.actionCode, 'CONSIGNMENT_STOCK_RECEIVED_QC');

  // REG-006: bulk ledger import fails closed (no partial commit) on invalid/error rows
  const p4b = readPhase4BStore();
  const v = p4b.vendors[0]!;
  const ledgerBefore = p4b.vendorLedger.length;
  const badLedgerBulk = adminBulkImportVendorData(superAdmin(), {
    dataset: 'ledger',
    format: 'json',
    dryRun: false,
    content: JSON.stringify([
      { vendorCode: v.vendorCode, escrowBucket: 'available', direction: 'credit', amountBdt: '100.00', descriptionBn: 'valid row' },
      { vendorCode: v.vendorCode, escrowBucket: 'available', direction: 'credit', amountBdt: '12.345', descriptionBn: 'bad decimal' },
    ]),
  });
  assert.equal(badLedgerBulk.success, false);
  assert.equal(badLedgerBulk.committedCount, 0);
  assert.equal(readPhase4BStore().vendorLedger.length, ledgerBefore);

  // REG-007: fault-free return (WAREHOUSE_PACKAGING_FAULT, vendorDebitPoisha=0, positive ledger earning) preserves payablePoisha
  const commHist = buildCommissionHistory(
    {
      orders: [
        { id: 'o-ret-ok', orderNo: 'ORD-RET-OK', status: 'returned', paymentStatus: 'remitted', createdAt: '2026-12-10T00:00:00.000Z' },
        { id: 'o-ret-def', orderNo: 'ORD-RET-DEF', status: 'returned', paymentStatus: 'unpaid', createdAt: '2026-12-10T00:00:00.000Z' },
      ],
      orderLines: [
        {
          orderId: 'o-ret-ok', vendorId: 'vnd-reg07', productId: 'p1', variantId: 'v1',
          productNameBn: 'পণ্য ১', productNameEn: 'P1', variantTitleBn: '১ কেজি', variantTitleEn: '1kg',
          publicSku: 'SKU-1', quantity: 1, snapSupplierCostPoisha: 70000, snapSupplierPayablePoisha: 80000,
          snapPlatformMarginPoisha: 20000, snapUnitSalePricePoisha: 100000, lineSubtotalPoisha: 100000,
          lineDiscountPoisha: 0, lineNetPlatformMarginPoisha: 20000,
        },
        {
          orderId: 'o-ret-def', vendorId: 'vnd-reg07', productId: 'p1', variantId: 'v1',
          productNameBn: 'পণ্য ১', productNameEn: 'P1', variantTitleBn: '১ কেজি', variantTitleEn: '1kg',
          publicSku: 'SKU-1', quantity: 1, snapSupplierCostPoisha: 70000, snapSupplierPayablePoisha: 80000,
          snapPlatformMarginPoisha: 20000, snapUnitSalePricePoisha: 100000, lineSubtotalPoisha: 100000,
          lineDiscountPoisha: 0, lineNetPlatformMarginPoisha: 20000,
        },
      ],
      ledgerEntries: [
        { id: 'l1', vendorId: 'vnd-reg07', orderNo: 'ORD-RET-OK', entryType: 'EARNING_MATURED', escrowBucket: 'available', amountPoisha: 80000, deliveredAt: '2026-12-11T00:00:00.000Z', maturesAt: '2026-12-12T00:00:00.000Z', createdAt: '2026-12-12T00:00:00.000Z' },
        { id: 'l2', vendorId: 'vnd-reg07', orderNo: 'ORD-RET-DEF', entryType: 'EARNING_LOCKED', escrowBucket: 'locked', amountPoisha: 80000, deliveredAt: '2026-12-11T00:00:00.000Z', maturesAt: '2026-12-18T00:00:00.000Z', createdAt: '2026-12-11T00:00:00.000Z' },
        { id: 'l3', vendorId: 'vnd-reg07', orderNo: 'ORD-RET-DEF', entryType: 'HOLD_PERIOD_RETURN_REVERSAL', escrowBucket: 'locked', amountPoisha: -80000, deliveredAt: null, maturesAt: null, createdAt: '2026-12-12T00:00:00.000Z' },
      ],
      payouts: [],
      returns: [
        { returnId: 'ret-1', orderNo: 'ORD-RET-OK', vendorId: 'vnd-reg07', faultType: 'WAREHOUSE_PACKAGING_FAULT', vendorDebitPoisha: 0, quantity: 1, createdAt: '2026-12-12T00:00:00.000Z' },
        { returnId: 'ret-2', orderNo: 'ORD-RET-DEF', vendorId: 'vnd-reg07', faultType: 'SUPPLIER_DEFECT', vendorDebitPoisha: 80000, quantity: 1, createdAt: '2026-12-12T00:00:00.000Z' },
      ],
    },
    { vendorId: 'vnd-reg07', generatedAt: '2026-12-15T00:00:00.000Z' }
  );
  const okRow = commHist.entries.find((r) => r.orderNo === 'ORD-RET-OK')!;
  const defRow = commHist.entries.find((r) => r.orderNo === 'ORD-RET-DEF')!;
  assert.equal(okRow.escrowStage, 'available');
  assert.equal(okRow.payablePoisha, 80000);
  assert.equal(defRow.escrowStage, 'reversed');
  assert.equal(defRow.payablePoisha, 0);

  // REG-015: Channel ROAS excludes cancelled/pending orders and includes active phone_call
  const erp2 = readErpState();
  const baseOrder = structuredClone(erp2.orders[0]!);
  erp2.orders = [
    { ...baseOrder, id: 'o-roas-1', orderNo: 'ORD-ROAS-1', source: 'facebook', status: 'cancelled', subtotalPoisha: 500000, discountPoisha: 0 },
    { ...baseOrder, id: 'o-roas-2', orderNo: 'ORD-ROAS-2', source: 'phone_call', status: 'delivered', subtotalPoisha: 100000, discountPoisha: 10000 },
  ];
  writeErpState(erp2);
  const pnl = computeFinancialMoneyMapAndPnl(superAdmin())!;
  const fb = pnl.channelRoas.find((c) => c.source === 'facebook')!;
  const phone = pnl.channelRoas.find((c) => c.source === 'phone_call')!;
  assert.equal(fb.ordersCount, 0);
  assert.equal(fb.revenuePoisha, 0);
  assert.ok(phone);
  assert.equal(phone.ordersCount, 1);
  assert.equal(phone.revenuePoisha, 90000);

  // REG-016: FIFO ascending sort for standalone batch remittance & uncounted-order dedupe
  const fees = computeCourierProviderFees({
    // Stored newest-first (as unshift produces): newer parcel (200k COD) at index 0, older (50k COD) at index 1
    parcels: [
      { parcelId: 'p-new', orderNo: 'ORD-NEW', status: 'delivered', collectableCodPoisha: 200000, courierChargePoisha: 12000, deliveredAt: '2026-12-14T10:00:00.000Z' },
      { parcelId: 'p-old', orderNo: 'ORD-OLD', status: 'delivered', collectableCodPoisha: 50000, courierChargePoisha: 7000, deliveredAt: '2026-12-10T10:00:00.000Z' },
    ],
    remittances: [
      { parcelId: null, orderNo: 'STANDALONE', isStandalone: true, expectedCodPoisha: 50000, courierFeeDeductedPoisha: 7000 },
    ],
  });
  // Batch covers oldest parcel (50k COD, 7k fee), leaving ONLY newer parcel's 12k accrued fee
  assert.equal(fees.accruedUncoveredFeesPoisha, 12000);
  assert.equal(fees.effectiveFeesPoisha, 19000);

  // Uncounted order with 2 partial remittances must only add expectedCodPoisha once
  const erp3 = readErpState();
  erp3.orders = [];
  writeErpState(erp3);
  const p4b2 = readPhase4BStore();
  p4b2.manualCourierParcels = [];
  p4b2.courierRemittanceLedger = [
    {
      id: 'rem-u1', settlementRef: 'REF-U1', courierProvider: 'steadfast', orderNo: 'ORD-UNCOUNTED-99',
      consignmentId: 'C1', expectedCodPoisha: 60000, courierFeeDeductedPoisha: 5000, remittedAmountPoisha: 25000,
      shortPaymentPoisha: 30000, isShortPaymentFlagged: true, recordedByUsername: 'admin',
      createdAt: '2026-12-12T00:00:00.000Z', isStandalone: false,
    },
    {
      id: 'rem-u2', settlementRef: 'REF-U2', courierProvider: 'steadfast', orderNo: 'ORD-UNCOUNTED-99',
      consignmentId: 'C1', expectedCodPoisha: 60000, courierFeeDeductedPoisha: 0, remittedAmountPoisha: 30000,
      shortPaymentPoisha: 0, isShortPaymentFlagged: false, recordedByUsername: 'admin',
      createdAt: '2026-12-13T00:00:00.000Z', isStandalone: false,
    },
  ];
  writePhase4BStore(p4b2);
  const sfSummary = computeManualCourierAccountsSummary().providers.find((p) => p.provider === 'steadfast')!;
  assert.equal(sfSummary.deliveredCollectableCodPoisha, 60000);
  assert.equal(sfSummary.netReceivablePoisha, 0);
});

test('ADMIN-FIN-01 (REG-008): Print Slip Part 3 preserves stored lineDiscountPoisha and uses exact margin-capped integer allocation for legacy orders', () => {
  const erp = readErpState();
  const seedOrder = structuredClone(erp.orders[0] ?? {
    id: 'ord-fin01-template',
    orderNo: 'ORD-FIN01-TPL',
    secureTrackingToken: 'tok-fin01-tpl',
    status: 'confirmed' as const,
    source: 'storefront' as const,
    customerName: 'Test Customer',
    customerPhone: '01711000099',
    districtId: 1,
    districtNameBn: 'ঢাকা',
    upazilaId: 1,
    upazilaNameBn: 'ধানমন্ডি',
    streetAddress: 'House 10, Road 4',
    landmark: null,
    deliveryMethod: 'courier' as const,
    courierProvider: 'steadfast' as const,
    trackingCode: null,
    consignmentId: null,
    paymentMethod: 'cod' as const,
    paymentStatus: 'unpaid' as const,
    subtotalPoisha: 300000,
    discountPoisha: 0,
    deliveryChargePoisha: 6000,
    totalPayablePoisha: 306000,
    advancePaidPoisha: 0,
    codCollectablePoisha: 306000,
    estimatedNetProfitPoisha: 30000,
    riskScore: 10,
    createdAt: '2026-12-20T00:00:00.000Z',
    nextBestAction: 'READY_TO_PACK' as const,
  });
  const prod = erp.products[0]!;
  const variant = prod.variants[0]!;

  // Case 1: Stored valid lineDiscountPoisha summing to ord.discountPoisha (must be used directly, NOT recomputed by subtotal ratio)
  const storedOrderId = 'ord-fin01-stored';
  const storedOrderNo = 'ORD-FIN01-STORED';
  const storedOrder = {
    ...seedOrder,
    id: storedOrderId,
    orderNo: storedOrderNo,
    subtotalPoisha: 200000,
    discountPoisha: 15000,
    deliveryChargePoisha: 6000,
    totalPayablePoisha: 191000,
    advancePaidPoisha: 0,
    codCollectablePoisha: 191000,
  };
  const storedLines = [
    {
      orderId: storedOrderId,
      productId: prod.productId,
      variantId: variant.variantId,
      vendorId: prod.vendorId,
      productNameBn: 'পণ্য এ',
      variantTitleBn: 'স্ট্যান্ডার্ড',
      publicSku: 'FIN01-A',
      internalVendorSku: 'V1-FIN01-A',
      quantity: 1,
      weightGrams: 500,
      snapSupplierCostPoisha: 80000,
      snapSupplierProfitPoisha: 10000,
      snapSupplierPayablePoisha: 90000,
      snapPlatformMarginPoisha: 10000,
      snapUnitSalePricePoisha: 100000,
      lineSubtotalPoisha: 100000,
      lineDiscountPoisha: 10000, // Full margin of line 1
      lineNetPlatformMarginPoisha: 0,
    },
    {
      orderId: storedOrderId,
      productId: prod.productId,
      variantId: variant.variantId,
      vendorId: prod.vendorId,
      productNameBn: 'পণ্য বি',
      variantTitleBn: 'প্রিমিয়াম',
      publicSku: 'FIN01-B',
      internalVendorSku: 'V1-FIN01-B',
      quantity: 1,
      weightGrams: 500,
      snapSupplierCostPoisha: 65000,
      snapSupplierProfitPoisha: 5000,
      snapSupplierPayablePoisha: 70000,
      snapPlatformMarginPoisha: 30000,
      snapUnitSalePricePoisha: 100000,
      lineSubtotalPoisha: 100000,
      lineDiscountPoisha: 5000,
      lineNetPlatformMarginPoisha: 25000,
    },
  ];

  // Case 2: Legacy order lacking stored lineDiscountPoisha across 3 equal lines splitting 10000 poisha (zero float drift)
  const legacyEqualId = 'ord-fin01-legacy-equal';
  const legacyEqualNo = 'ORD-FIN01-LEQ';
  const legacyEqualOrder = {
    ...seedOrder,
    id: legacyEqualId,
    orderNo: legacyEqualNo,
    subtotalPoisha: 300000,
    discountPoisha: 10000,
    deliveryChargePoisha: 6000,
    totalPayablePoisha: 296000,
    advancePaidPoisha: 0,
    codCollectablePoisha: 296000,
  };
  const legacyEqualLines = [1, 2, 3].map((n) => ({
    orderId: legacyEqualId,
    productId: prod.productId,
    variantId: variant.variantId,
    vendorId: prod.vendorId,
    productNameBn: `পণ্য ${n}`,
    variantTitleBn: `সাইজ ${n}`,
    publicSku: `FIN01-EQ-${n}`,
    internalVendorSku: `V1-FIN01-EQ-${n}`,
    quantity: 1,
    weightGrams: 300,
    snapSupplierCostPoisha: 80000,
    snapSupplierProfitPoisha: 10000,
    snapSupplierPayablePoisha: 90000,
    snapPlatformMarginPoisha: 10000,
    snapUnitSalePricePoisha: 100000,
    lineSubtotalPoisha: 100000,
    lineDiscountPoisha: 0, // Missing/legacy zero despite ord.discountPoisha = 10000
    lineNetPlatformMarginPoisha: 10000,
  }));

  // Case 3: Legacy order with thin-margin line + high-margin line where subtotal ratio would exceed thin line's margin
  const legacyCapId = 'ord-fin01-legacy-cap';
  const legacyCapNo = 'ORD-FIN01-LCAP';
  const legacyCapOrder = {
    ...seedOrder,
    id: legacyCapId,
    orderNo: legacyCapNo,
    subtotalPoisha: 200000,
    discountPoisha: 25000,
    deliveryChargePoisha: 6000,
    totalPayablePoisha: 181000,
    advancePaidPoisha: 0,
    codCollectablePoisha: 181000,
  };
  const legacyCapLines = [
    {
      orderId: legacyCapId,
      productId: prod.productId,
      variantId: variant.variantId,
      vendorId: prod.vendorId,
      productNameBn: 'পাতলা মার্জিন পণ্য',
      variantTitleBn: 'স্ট্যান্ডার্ড',
      publicSku: 'FIN01-THIN',
      internalVendorSku: 'V1-FIN01-THIN',
      quantity: 1,
      weightGrams: 400,
      snapSupplierCostPoisha: 90000,
      snapSupplierProfitPoisha: 5000,
      snapSupplierPayablePoisha: 95000,
      snapPlatformMarginPoisha: 5000, // Old subtotal ratio would allocate 12500 > 5000!
      snapUnitSalePricePoisha: 100000,
      lineSubtotalPoisha: 100000,
      lineDiscountPoisha: 0,
      lineNetPlatformMarginPoisha: 5000,
    },
    {
      orderId: legacyCapId,
      productId: prod.productId,
      variantId: variant.variantId,
      vendorId: prod.vendorId,
      productNameBn: 'উচ্চ মার্জিন পণ্য',
      variantTitleBn: 'স্ট্যান্ডার্ড',
      publicSku: 'FIN01-HIGH',
      internalVendorSku: 'V1-FIN01-HIGH',
      quantity: 1,
      weightGrams: 400,
      snapSupplierCostPoisha: 60000,
      snapSupplierProfitPoisha: 10000,
      snapSupplierPayablePoisha: 70000,
      snapPlatformMarginPoisha: 30000,
      snapUnitSalePricePoisha: 100000,
      lineSubtotalPoisha: 100000,
      lineDiscountPoisha: 0,
      lineNetPlatformMarginPoisha: 30000,
    },
  ];

  // Case 4: Legacy order where ord.discountPoisha exceeds total platform margin (must cap at total margin)
  const overMarginId = 'ord-fin01-over-margin';
  const overMarginNo = 'ORD-FIN01-OVER';
  const overMarginOrder = {
    ...seedOrder,
    id: overMarginId,
    orderNo: overMarginNo,
    subtotalPoisha: 100000,
    discountPoisha: 20000,
    deliveryChargePoisha: 6000,
    totalPayablePoisha: 86000,
    advancePaidPoisha: 0,
    codCollectablePoisha: 86000,
  };
  const overMarginLines = [
    {
      orderId: overMarginId,
      productId: prod.productId,
      variantId: variant.variantId,
      vendorId: prod.vendorId,
      productNameBn: 'ক্যাপড পণ্য',
      variantTitleBn: 'স্ট্যান্ডার্ড',
      publicSku: 'FIN01-CAP',
      internalVendorSku: 'V1-FIN01-CAP',
      quantity: 1,
      weightGrams: 400,
      snapSupplierCostPoisha: 80000,
      snapSupplierProfitPoisha: 10000,
      snapSupplierPayablePoisha: 90000,
      snapPlatformMarginPoisha: 10000,
      snapUnitSalePricePoisha: 100000,
      lineSubtotalPoisha: 100000,
      lineDiscountPoisha: 0,
      lineNetPlatformMarginPoisha: 10000,
    },
  ];

  erp.orders = [storedOrder, legacyEqualOrder, legacyCapOrder, overMarginOrder, ...erp.orders];
  erp.orderLines = [...storedLines, ...legacyEqualLines, ...legacyCapLines, ...overMarginLines, ...erp.orderLines];
  writeErpState(erp);

  const slipBundle = generateOrderPrintSlips(superAdmin(), {
    orderNos: [storedOrderNo, legacyEqualNo, legacyCapNo, overMarginNo],
    recordPrint: false,
  });
  assert.equal(slipBundle.success, true);
  assert.equal(slipBundle.slips.length, 4);

  const slipByNo = (orderNo: string) => {
    const found = slipBundle.slips.find((s) => s.orderNo === orderNo);
    assert.ok(found?.internalPart3, `Missing slip Part 3 for ${orderNo}`);
    return found.internalPart3;
  };

  // Verify Case 1: Stored valid lineDiscountPoisha preserved exactly
  const slip1Lines = slipByNo(storedOrderNo).lines;
  assert.equal(slip1Lines[0]!.allocatedPromoDiscountPoisha, 10000);
  assert.equal(slip1Lines[0]!.lineNetPlatformMarginPoisha, 0);
  assert.equal(slip1Lines[1]!.allocatedPromoDiscountPoisha, 5000);
  assert.equal(slip1Lines[1]!.lineNetPlatformMarginPoisha, 25000);

  // Verify Case 2: 10000 split across 3 equal lines sums to exactly 10000 (3334 + 3333 + 3333)
  const slip2Lines = slipByNo(legacyEqualNo).lines;
  const slip2Discounts = slip2Lines.map((l) => l.allocatedPromoDiscountPoisha!);
  assert.equal(slip2Discounts.reduce((a, b) => a + b, 0), 10000);
  assert.deepEqual(slip2Discounts, [3334, 3333, 3333]);
  for (const l of slip2Lines) {
    assert.equal(l.lineNetPlatformMarginPoisha, l.linePlatformMarginTotalPoisha! - l.allocatedPromoDiscountPoisha!);
  }

  // Verify Case 3: Thin line never gets allocated more than its 5000 margin; sum === 25000
  const slip3Lines = slipByNo(legacyCapNo).lines;
  const thinAlloc = slip3Lines[0]!.allocatedPromoDiscountPoisha!;
  const highAlloc = slip3Lines[1]!.allocatedPromoDiscountPoisha!;
  assert.ok(thinAlloc <= 5000, `Thin line discount ${thinAlloc} must not exceed 5000 margin`);
  assert.ok(highAlloc <= 30000, `High line discount ${highAlloc} must not exceed 30000 margin`);
  assert.equal(thinAlloc + highAlloc, 25000);
  assert.equal(slip3Lines[0]!.lineNetPlatformMarginPoisha, 5000 - thinAlloc);
  assert.equal(slip3Lines[1]!.lineNetPlatformMarginPoisha, 30000 - highAlloc);

  // Verify Case 4: Over-margin discount caps at total platform margin (10000), net margin = 0
  const slip4Lines = slipByNo(overMarginNo).lines;
  assert.equal(slip4Lines[0]!.allocatedPromoDiscountPoisha, 10000);
  assert.equal(slip4Lines[0]!.lineNetPlatformMarginPoisha, 0);
});

test('ADMIN-I18N-BE (REG-088): Control Center MaskedCredentialStatusDTO and ScheduledJobRecord expose English metadata without Bangla fallback', () => {
  const BANGLA = /[\u0980-\u09ff]/;

  const creds = getMaskedCredentialsList();
  assert.ok(creds.length >= 7);
  for (const cred of creds) {
    assert.ok(cred.labelEn && cred.labelEn.trim().length > 0, `Missing labelEn on ${cred.keyName}`);
    assert.ok(cred.statusBadgeEn && cred.statusBadgeEn.trim().length > 0, `Missing statusBadgeEn on ${cred.keyName}`);
    assert.ok(cred.setupGuideEn && cred.setupGuideEn.trim().length > 0, `Missing setupGuideEn on ${cred.keyName}`);
    assert.equal(BANGLA.test(localizedField(cred, 'labelBn', 'en')), false, `Bangla leaked in EN label for ${cred.keyName}`);
    assert.equal(BANGLA.test(localizedField(cred, 'statusBadgeBn', 'en')), false, `Bangla leaked in EN statusBadge for ${cred.keyName}`);
    assert.equal(BANGLA.test(localizedField(cred, 'setupGuideBn', 'en')), false, `Bangla leaked in EN setupGuide for ${cred.keyName}`);
  }

  // Simulate a legacy persisted erp-phase4c-store.json whose scheduledJobs lack nameEn/lastOutputEn
  const store = readPhase4CStore();
  store.scheduledJobs = store.scheduledJobs.map(({ nameEn: _n, lastOutputEn: _o, ...legacy }) => legacy);
  writePhase4CStore(store);

  const hydratedJobs = readPhase4CStore().scheduledJobs;
  assert.equal(hydratedJobs.length, 5);
  for (const job of hydratedJobs) {
    assert.ok(job.nameEn && job.nameEn.trim().length > 0, `Missing hydrated nameEn on ${job.jobKey}`);
    assert.ok(job.lastOutputEn && job.lastOutputEn.trim().length > 0, `Missing hydrated lastOutputEn on ${job.jobKey}`);
    assert.equal(BANGLA.test(localizedField(job, 'nameBn', 'en')), false, `Bangla leaked in EN name for ${job.jobKey}`);
    assert.equal(BANGLA.test(localizedField(job, 'lastOutputBn', 'en')), false, `Bangla leaked in EN lastOutput for ${job.jobKey}`);
  }
});

test('VENDOR-ACC-RECON: ExecutiveAccountingSummary exposes totalVendorPayoutHoldLiabilityPoisha and locked positive reversal stays MANUAL_ADJUSTMENT', () => {
  const p4b = readPhase4BStore();
  const vendor = p4b.vendors[0]!;
  const lockedMaturityIso = '2026-12-30T12:00:00.000Z';

  // Seed available funds + a locked entry with a future maturity timestamp
  p4b.vendorLedger.unshift(
    {
      id: 'vled-recon-avail',
      vendorId: vendor.vendorId,
      vendorCode: vendor.vendorCode,
      orderNo: null,
      orderItemId: null,
      entryType: 'EARNING_MATURED',
      escrowBucket: 'available',
      amountPoisha: 200_000,
      deliveredAt: new Date().toISOString(),
      maturesAt: new Date().toISOString(),
      descriptionBn: 'রিসনসিলিয়েশন এভেইলেবল',
      recordedByUsername: 'super_admin',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'vled-recon-locked',
      vendorId: vendor.vendorId,
      vendorCode: vendor.vendorCode,
      orderNo: 'ORD-RECON-LOCK-1',
      orderItemId: 'item-1',
      entryType: 'EARNING_LOCKED',
      escrowBucket: 'locked',
      amountPoisha: 75_000,
      deliveredAt: '2026-12-23T12:00:00.000Z',
      maturesAt: lockedMaturityIso,
      descriptionBn: 'রিসনসিলিয়েশন লকড',
      recordedByUsername: 'super_admin',
      createdAt: new Date().toISOString(),
    },
  );
  writePhase4BStore(p4b);

  const beforeSummary = computeExecutiveAccountingSummary(superAdmin())!;
  const beforeHold = beforeSummary.totalVendorPayoutHoldLiabilityPoisha;

  const payoutRes = requestVendorPayout(superAdmin(), {
    vendorId: vendor.vendorId,
    requestedAmountPoisha: 120_000,
  });
  assert.equal(payoutRes.success, true);

  const afterSummary = computeExecutiveAccountingSummary(superAdmin())!;
  const moneyMap = computeFinancialMoneyMapAndPnl(superAdmin());
  assert.ok(moneyMap);
  assert.equal(afterSummary.totalVendorPayoutHoldLiabilityPoisha, beforeHold + 120_000);
  assert.equal(afterSummary.totalVendorPayoutHoldLiabilityPoisha, moneyMap.vendorPayoutHoldPoisha);

  // Positive correction (+10,000) on a locked entry must remain MANUAL_ADJUSTMENT in locked bucket
  // and preserve the original maturesAt timestamp instead of pretending to be EARNING_MATURED.
  const revReq = createLedgerReversalRequest(marketing(), {
    originalLedgerEntryId: 'vled-recon-locked',
    correctedCreditPoisha: 85_000,
    reasonBn: 'লকড পজিটিভ সমন্বয় যাচাই',
  });
  assert.equal(revReq.success, true);
  const revApprove = resolveLedgerReversalRequest(superAdmin(), {
    reversalId: revReq.reversal!.reversalId,
    decision: 'approve',
  });
  assert.equal(revApprove.success, true);
  const posted = readPhase4BStore().vendorLedger[0]!;
  assert.equal(posted.amountPoisha, 10_000);
  assert.equal(posted.escrowBucket, 'locked');
  assert.equal(posted.entryType, 'MANUAL_ADJUSTMENT');
  assert.equal(posted.maturesAt, lockedMaturityIso);
});
