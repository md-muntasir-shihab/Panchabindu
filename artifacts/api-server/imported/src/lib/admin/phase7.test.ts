// src/lib/admin/phase7.test.ts
// Automated Unit Tests for Phase 7 (Module T):
//   - Case 1: Self-Service Consignment Stock Dispatch Lot Submission & Warehouse QC Approval (Stock Increment)
//   - Case 2: Vendor Cost/Retail Price Proposal & 3-Tier Consignment Split Recalculation
//   - Case 3: Margin-Safe Flash Campaign Guard (Supplier Payable Untouched) & Escrow Maturity Promoter
//   - Case 4: Executive BDT Double-Entry Accounting, 5% VAT on Margin & Strict Role Isolation

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getActorSecurityContext,
  getCurrentTotpCodeForUser,
  readAdminStore,
  writeAdminStore,
  verifyAdvancePayment,
} from './phase4a-service';
import {
  allocateSupplierOfferForVariant,
  autoPromoteEligibleEscrowSafe,
  computeExecutiveAccountingSummary,
  createLedgerReversalRequest,
  createMarginSafeFlashCampaign,
  executeCustomerRefundWorkflow,
  getLockedEscrowDiagnostics,
  getPhase7WorkspaceOverview,
  promoteMaturedEscrowEntriesBatch,
  readPhase7Store,
  resolveLedgerReversalRequest,
  resolveVendorPriceProposal,
  reviewConsignmentDispatchLot,
  splitOrderIntoVendorFulfillmentGroups,
  submitConsignmentDispatchLot,
  submitVendorPriceProposal,
  upsertSupplierProductOffer,
  writePhase7Store,
} from './phase7-service';
import { readPhase4BStore, recordManualCourierRemittance, syncLinkedOrderVendorEscrow, writePhase4BStore } from './phase4b-service';
import { readErpState, writeErpState } from '../db/repository';
import {
  placeDisputeHoldOnVendorOrder,
  readPhase4GLStore,
  writePhase4GLStore,
} from '../finance/phase4-general-ledger-engine';
import { getVendorAdminHistory } from '../vendor/vendor-admin-history';
import { getVendorWorkspace } from '../vendor/vendor-workspace-service';

test('Phase 7 Case 1: Self-Service Consignment Stock Dispatch Lot & Warehouse QC Approval', () => {
  const vendorCtx = getActorSecurityContext('usr-vendor-001')!;
  const adminCtx = getActorSecurityContext('usr-super-admin')!;

  const beforeErp = readErpState();
  const targetVar = beforeErp.products[0]!.variants[0]!;
  const beforeAvail = targetVar.stockAvailable;

  // 1. Vendor submits a new consignment lot of 10 units
  const subRes = submitConsignmentDispatchLot(vendorCtx, {
    variantId: targetVar.variantId,
    dispatchedQty: 10,
    challanRef: 'CH-TEST-701',
    noteBn: '১০ পিস নতুন জামদানি চালান',
  });
  assert.equal(subRes.success, true);
  assert.ok(subRes.lot);
  assert.equal(subRes.lot.status, 'pending_qc');

  // 2. Vendor cannot approve their own QC
  const vendorApproveBlocked = reviewConsignmentDispatchLot(vendorCtx, {
    lotId: subRes.lot.lotId,
    decision: 'approve',
  });
  assert.equal(vendorApproveBlocked.success, false);

  // 3. Super Admin approves QC with 1 rejected unit (9 accepted)
  const qcRes = reviewConsignmentDispatchLot(adminCtx, {
    lotId: subRes.lot.lotId,
    decision: 'approve',
    qcRejectedQty: 1,
    noteBn: '৯ পিস উত্তীর্ণ, ১ পিস রিজেক্টেড',
  });
  assert.equal(qcRes.success, true);
  assert.equal(qcRes.lot?.status, 'approved_stocked');
  assert.equal(qcRes.lot?.qcAcceptedQty, 9);
  assert.equal(qcRes.updatedStockAvailable, beforeAvail + 9);
});

test('Phase 7 Case 2: Vendor Cost/Retail Price Proposal & 3-Tier Consignment Split Update', () => {
  const vendorCtx = getActorSecurityContext('usr-vendor-001')!;
  const adminCtx = getActorSecurityContext('usr-super-admin')!;

  const erpBefore = readErpState();
  const targetProduct =
    erpBefore.products.find(
      (p) => p.productId === '00000000-0000-4000-8000-000000000101'
    ) ?? erpBefore.products[0]!;
  const targetVar = targetProduct.variants[0]!;

  // 1. Submit valid price proposal (cost 165,000 + profit 40,000 = 205,000 payable; sale 255,000 -> 50,000 margin)
  const propRes = submitVendorPriceProposal(vendorCtx, {
    variantId: targetVar.variantId,
    proposedSupplierCostPoisha: 165000,
    proposedSalePricePoisha: 255000,
    reasonBn: 'সুতার দাম বৃদ্ধি',
  });
  assert.equal(propRes.success, true);
  assert.ok(propRes.proposal);
  assert.equal(propRes.proposal.projectedPlatformMarginPoisha, 50000);

  // 2. Super Admin approves -> variant updates to 255,000 sale, 165,000 cost, 205,000 payable, 50,000 margin
  const approveRes = resolveVendorPriceProposal(adminCtx, {
    proposalId: propRes.proposal.proposalId,
    decision: 'approved',
  });
  assert.equal(approveRes.success, true);

  const erpAfter = readErpState();
  const updatedProduct =
    erpAfter.products.find(
      (p) => p.productId === '00000000-0000-4000-8000-000000000101'
    ) ?? erpAfter.products[0]!;
  const updatedVar = updatedProduct.variants[0]!;
  assert.equal(updatedVar.salePricePoisha, 255000);
  assert.equal(updatedVar.supplierCostPoisha, 165000);
  assert.equal(updatedVar.supplierPayablePoisha, 205000);
  assert.equal(updatedVar.platformMarginPoisha, 50000);

  // Restore exact seed price (cost 160,000 + profit 40,000 = 200,000 payable; sale 245,000 -> 45,000 margin)
  const restoreProp = submitVendorPriceProposal(vendorCtx, {
    variantId: targetVar.variantId,
    proposedSupplierCostPoisha: 160000,
    proposedSalePricePoisha: 245000,
    reasonBn: 'রিস্টোর অরিজিনাল প্রাইস',
  });
  if (restoreProp.proposal) {
    resolveVendorPriceProposal(adminCtx, {
      proposalId: restoreProp.proposal.proposalId,
      decision: 'approved',
    });
  }
});

test('Phase 7 Case 3: Margin-Safe Flash Campaign Guard & Automated Escrow Maturity Promoter', () => {
  const adminCtx = getActorSecurityContext('usr-super-admin')!;
  const erp = readErpState();
  const targetVar = erp.products[0]!.variants[0]!;

  // 1. Discount exceeding platform margin (45,000 poisha) must be blocked!
  const blockedFlash = createMarginSafeFlashCampaign(adminCtx, {
    campaignCode: 'BAD-FLASH-999',
    titleBn: 'অতিরিক্ত ছাড় টেস্ট',
    variantId: targetVar.variantId,
    flashDiscountPoisha: targetVar.platformMarginPoisha + 5000,
    maxUnitsQuota: 10,
  });
  assert.equal(blockedFlash.success, false);

  // 2. Even a margin-safe discount is quarantined by default (D-08).
  const validFlash = createMarginSafeFlashCampaign(adminCtx, {
    campaignCode: 'FLASH-JAM-150',
    titleBn: 'জামদানি ১৫০ টাকা ফ্ল্যাশ ছাড়',
    variantId: targetVar.variantId,
    flashDiscountPoisha: 15000,
    maxUnitsQuota: 20,
  });
  assert.equal(validFlash.success, false);
  assert.equal(validFlash.campaign, undefined);

  // 3. Automated Escrow Maturity Batch execution
  const matRes = promoteMaturedEscrowEntriesBatch(adminCtx, false);
  assert.equal(matRes.success, true);
  assert.ok(matRes.batch);
  assert.ok(Number.isInteger(matRes.batch.totalPromotedPoisha));
});

test('early release refuses refunds and requires a fresh authenticator code when enrolled', () => {
  const ctx = getActorSecurityContext('usr-super-admin')!;
  const orderNo = 'ORD-261106-0001';
  const remittance = recordManualCourierRemittance(ctx, {
    isStandalone: false, orderNo, courierProvider: 'steadfast', settlementRef: 'PHASE7-RELEASE-COLLECTION',
    paymentChannelBn: 'Bank', expectedCodPoisha: 245000, courierFeeDeductedPoisha: 7000, remittedAmountPoisha: 238000,
  });
  assert.equal(remittance.success, true, remittance.errorBn);
  const before = readPhase4BStore();
  const locked = before.vendorLedger.find((row) => row.orderNo === orderNo && row.entryType === 'EARNING_LOCKED')!;
  assert.ok(locked);
  const input = { orderNo, vendorId: locked.vendorId, expectedAmountPoisha: locked.amountPoisha, reasonBn: 'Fixture receipt checked against statement' };
  const snapshot = readPhase7Store();
  const refund = {
    refundId: 'refund-release-fixture', refundCode: 'REF-RELEASE-FIXTURE', orderNo, customerName: 'Fixture', customerPhone: '',
    refundChannel: 'bank_transfer', refundAmountPoisha: 1000, vendorClawbackPoisha: 0, platformSubsidyPoisha: 1000,
    refundTrxId: null, reasonBn: 'Fixture pending refund', status: 'pending_approval', requestedByUsername: ctx.username,
    approvedByUsername: null, createdAt: new Date().toISOString(), resolvedAt: null,
  } as const;
  const adminSnapshot = readAdminStore();
  try {
    writePhase7Store({ ...snapshot, customerRefunds: [refund, ...(snapshot.customerRefunds ?? [])] });
    assert.equal(promoteMaturedEscrowEntriesBatch(ctx, false, input).success, false);
    writePhase7Store(snapshot);

    const journalBefore = readPhase4GLStore();
    try {
      assert.equal(placeDisputeHoldOnVendorOrder({
        vendorId: locked.vendorId, orderNo, holdAmountPoisha: locked.amountPoisha,
        reasonBn: 'Fixture active dispute', actorUsername: ctx.username,
      }).success, true);
      const blocked = promoteMaturedEscrowEntriesBatch({ ...ctx, require2fa: false, totpEnrolled: false }, false, input);
      assert.match(blocked.errorBn ?? '', /DISPUTE_HOLD_ACTIVE_RELEASE_BLOCKED/);
      assert.deepEqual(readPhase4BStore().vendorLedger, before.vendorLedger);
      assert.deepEqual(readPhase7Store().maturityBatches, snapshot.maturityBatches);
    } finally {
      writePhase4GLStore(journalBefore);
    }

    const enrolled = { ...ctx, totpEnrolled: true };
    assert.match(promoteMaturedEscrowEntriesBatch(enrolled, false, input).errorBn ?? '', /অথেন্টিকেটর/);
    const now = Date.now();
    const code = getCurrentTotpCodeForUser(ctx.userId, now);
    const currentStep = Math.floor(now / 30000);
    const withLastUsedStep = (lastUsedTotpStep: number | null) => ({ ...adminSnapshot,
      users: adminSnapshot.users.map((user) => user.userId === ctx.userId ? { ...user, lastUsedTotpStep } : user) });
    writeAdminStore(withLastUsedStep(currentStep));
    assert.match(promoteMaturedEscrowEntriesBatch(enrolled, false, { ...input, totpCode: code }).errorBn ?? '', /অথেন্টিকেটর/);
    assert.deepEqual(readPhase4BStore().vendorLedger, before.vendorLedger);
    writeAdminStore(withLastUsedStep(null));
    const released = promoteMaturedEscrowEntriesBatch(enrolled, false, { ...input, totpCode: code });
    assert.equal(released.success, true, released.errorBn);
    assert.equal(released.batch?.totalPromotedPoisha, locked.amountPoisha);
    const journal = readPhase4GLStore().journals.find(row => row.idempotencyKey === `gl-escrow-mat-${locked.id}`);
    assert.deepEqual(journal?.lines.map(({ accountCode, debitPoisha, creditPoisha }) =>
      [accountCode, debitPoisha, creditPoisha]), [
      ['2015', locked.amountPoisha, 0], ['2020', 0, locked.amountPoisha],
    ]);
    assert.equal(journal?.reasonBn, input.reasonBn);
    assert.equal(readAdminStore().users.find((user) => user.userId === ctx.userId)?.lastUsedTotpStep, currentStep);
    assert.deepEqual(readPhase4BStore().payoutRequests, before.payoutRequests);
  } finally {
    writeAdminStore(adminSnapshot);
  }
});

test('Phase 7 Case 4: Executive BDT Double-Entry Accounting & Strict Role Isolation', () => {
  const adminCtx = getActorSecurityContext('usr-super-admin')!;
  const vendorCtx = getActorSecurityContext('usr-vendor-001')!;

  const acct = computeExecutiveAccountingSummary(adminCtx);
  assert.ok(acct);
  assert.ok(Number.isInteger(acct.totalDeliveredGrossRevenuePoisha));
  assert.ok(Number.isInteger(acct.estimatedVatOnMarginPoisha));
  assert.ok(Number.isInteger(acct.netRetainedPlatformProfitPoisha));
  assert.equal(acct.payoutFeeSchedule.length, 2);

  // Vendor must NEVER see executive accounting or other vendors' lots
  const vendorAcct = computeExecutiveAccountingSummary(vendorCtx);
  assert.equal(vendorAcct, null);

  const vendorOverview = getPhase7WorkspaceOverview(vendorCtx);
  assert.equal(vendorOverview.executiveAccounting, null);
  assert.equal(vendorOverview.flashCampaigns.length, 0);
  assert.ok(
    vendorOverview.consignmentLots.every(
      (l) => l.vendorId === vendorCtx.vendorId
    )
  );
});

test('Phase 7 Case 5: Multi-Supplier Product Offers & Multi-Vendor Fulfillment Group Split Engine', () => {
  const adminCtx = getActorSecurityContext('usr-super-admin')!;
  const erp = readErpState();
  const targetProd =
    erp.products.find(
      (p) => p.productId === '00000000-0000-4000-8000-000000000101'
    ) ?? erp.products[0]!;
  const targetVar = targetProd.variants[0]!;

  // 1. Upsert a competing supplier offer for targetVar
  const offerRes = upsertSupplierProductOffer(adminCtx, {
    variantId: targetVar.variantId,
    vendorId: '00000000-0000-4000-8000-000000000902',
    internalVendorSku: 'VND002-JAM-COMP',
    supplierCostPoisha: 155000,
    supplierProfitPoisha: 25000,
    priorityRank: 2,
    leadTimeDays: 2,
    stockAvailable: 18,
  });
  assert.equal(offerRes.success, true);
  assert.ok(offerRes.offer);
  assert.equal(
    offerRes.offer.supplierCostPoisha + offerRes.offer.supplierProfitPoisha,
    offerRes.offer.supplierPayablePoisha
  );

  // 2. Deterministic allocation by priority_rank vs lowest_payable_highest_margin
  const bestMarginOffer = allocateSupplierOfferForVariant(
    targetVar.variantId,
    1,
    'lowest_payable_highest_margin'
  );
  assert.ok(bestMarginOffer);

  // 3. Split order ORD-261106-0001 into vendor fulfillment groups
  const splitRes = splitOrderIntoVendorFulfillmentGroups(adminCtx, {
    orderNo: 'ORD-261106-0001',
    allocationPolicy: 'priority_rank',
  });
  assert.equal(splitRes.success, true);
  assert.ok((splitRes.groups?.length ?? 0) >= 1);
  assert.ok(splitRes.groups?.[0]?.groupCode.startsWith('VFG-'));
});

test('Phase 7 Case 6: Maker-Checker Ledger Reversal Guard & Customer Refund Execution', () => {
  const adminCtx = getActorSecurityContext('usr-super-admin')!;
  const mktCtx = getActorSecurityContext('usr-marketing-01')!;

  // Seed two distinct non-pending vendor ledger entries so REG-036 duplicate-reversal
  // protection remains strictly enforced while testing both maker-checker and 2FA override.
  const p4b = readPhase4BStore();
  const baseLedger = p4b.vendorLedger.find((l) => l.id === 'vled-seed-2') ?? p4b.vendorLedger[0]!;
  p4b.vendorLedger.push(
    { ...baseLedger, id: 'vled-case6-maker-1' },
    { ...baseLedger, id: 'vled-case6-self-2' }
  );
  writePhase4BStore(p4b);

  // 1. Marketing Manager (Maker) submits a ledger reversal request
  const makerReq = createLedgerReversalRequest(mktCtx, {
    originalLedgerEntryId: 'vled-case6-maker-1',
    correctedCreditPoisha: 185000,
    reasonBn: 'টেস্ট মেকার-চেকার রিভার্সাল ও কারেকশন এন্ট্রি',
  });
  assert.equal(makerReq.success, true, makerReq.errorBn);
  assert.ok(makerReq.reversal);
  assert.equal(makerReq.reversal.status, 'pending_checker_approval');

  // 2. Super Admin (Checker !== Maker) approves and posts balanced reversal without needing emergency override
  const checkerApprove = resolveLedgerReversalRequest(adminCtx, {
    reversalId: makerReq.reversal.reversalId,
    decision: 'approve',
  });
  assert.equal(checkerApprove.success, true);
  assert.equal(checkerApprove.reversal?.status, 'approved_posted');

  // 3. Super Admin creates a reversal as Maker on a separate entry, then attempts self-approval WITHOUT 2FA -> blocked!
  const selfMaker = createLedgerReversalRequest(adminCtx, {
    originalLedgerEntryId: 'vled-case6-self-2',
    correctedCreditPoisha: 175000,
    reasonBn: 'সেলফ মেকার টেস্ট রিভার্সাল জার্নাল',
  });
  assert.equal(selfMaker.success, true);
  const selfBlocked = resolveLedgerReversalRequest(adminCtx, {
    reversalId: selfMaker.reversal!.reversalId,
    decision: 'approve',
  });
  assert.equal(selfBlocked.success, false);

  // 4. Super Admin provides real 6-digit RFC 6238 2FA emergency override -> succeeds and records audit trail
  const store = readAdminStore();
  const adminRec = store.users.find((u) => u.userId === 'usr-super-admin')!;
  adminRec.lastUsedTotpStep = null;
  writeAdminStore(store);
  const realAdminTotp = getCurrentTotpCodeForUser('usr-super-admin')!;

  const selfOverride = resolveLedgerReversalRequest(adminCtx, {
    reversalId: selfMaker.reversal!.reversalId,
    decision: 'approve',
    emergencySelfApprovalOverride: true,
    emergencyOverrideReasonBn: 'জরুরি ফাইন্যান্স ক্লোজিং ওভাররাইড অনুমোদন',
    totpCode: realAdminTotp,
  });
  assert.equal(selfOverride.success, true);
  assert.equal(selfOverride.reversal?.usedEmergencyOverride, true);

  // 5. Execute customer refund workflow
  const receipt = verifyAdvancePayment(adminCtx, {
    orderNo: 'ORD-261106-0002', trxId: 'PHASE7-REFUND-RECEIPT', amountPoisha: 10000,
    reasonBn: 'Isolated refund regression receipt; historical seed balance remains unchanged',
  });
  assert.equal(receipt.success, true);
  const refundRes = executeCustomerRefundWorkflow(adminCtx, {
    orderNo: 'ORD-261106-0002',
    refundAmountPoisha: 1000,
    refundChannel: 'bkash_manual',
    refundTrxId: 'BK-REF-TEST-77',
    reasonBn: 'গ্রাহক রিফান্ড টেস্ট',
  });
  assert.equal(refundRes.success, true);
  assert.ok(refundRes.refund?.refundCode.startsWith('REF-'));
});

test('Vendor Escrow Audit: partial unlock + auto-release on overdue remittance + hold-days snapshot + A-to-Z history + sanitized vendor portal', () => {
  const adminCtx = getActorSecurityContext('usr-super-admin')!;
  const vendorCtx = getActorSecurityContext('usr-vendor-001')!;
  const erpSnapshot = readErpState();
  const p4bSnapshot = readPhase4BStore();
  const p7Snapshot = readPhase7Store();
  const glSnapshot = readPhase4GLStore();
  const adminSnapshot = readAdminStore();

  try {
    const baseOrder = erpSnapshot.orders.find((o) => o.orderNo === 'ORD-261106-0001')!;
    const baseLines = erpSnapshot.orderLines.filter((l) => l.orderId === baseOrder.id);
    const vendorLine = baseLines.find((l) => l.vendorId === 'vnd-rupganj-001') ?? baseLines[0]!;
    const vendorId = vendorLine.vendorId;
    const totalVendorPayable = baseLines
      .filter((l) => l.vendorId === vendorId)
      .reduce((s, l) => s + l.snapSupplierPayablePoisha * l.quantity, 0);

    const testOrderNo = 'ORD-ESCROW-AUDIT-99';
    const testOrderId = 'ord-escrow-audit-99';
    const tenDaysAgo = new Date(Date.now() - 10 * 86_400_000).toISOString();

    const clonedErp = structuredClone(erpSnapshot);
    clonedErp.orders.unshift({
      ...baseOrder,
      id: testOrderId,
      orderNo: testOrderNo,
      status: 'delivered',
      paymentStatus: 'cod_pending',
      advancePaidPoisha: 0,
      codCollectablePoisha: totalVendorPayable,
      totalPayablePoisha: totalVendorPayable,
      courierProvider: 'steadfast',
      deliveredAt: tenDaysAgo,
      createdAt: tenDaysAgo,
    });
    for (const l of baseLines.filter((line) => line.vendorId === vendorId)) {
      clonedErp.orderLines.push({
        ...l,
        orderId: testOrderId,
        deliveredAt: tenDaysAgo,
      });
    }
    writeErpState(clonedErp);

    // Sync locked escrow entry using original deliveredAt (10 days ago, 7-day hold => matured 3 days ago)
    const clonedP4b = structuredClone(p4bSnapshot);
    syncLinkedOrderVendorEscrow({
      ctx: adminCtx,
      erpState: clonedErp,
      p4bStore: clonedP4b,
      orderNo: testOrderNo,
      targetStage: 'delivered',
      eventIso: tenDaysAgo,
      courierProvider: 'steadfast',
      trackingCode: 'TRK-AUDIT-99',
    });
    const createdLock = clonedP4b.vendorLedger.find(
      (e) => e.orderNo === testOrderNo && e.entryType === 'EARNING_LOCKED'
    )!;
    assert.ok(createdLock);
    const originalMaturesAt = createdLock.maturesAt!;
    assert.ok(Date.parse(originalMaturesAt) < Date.now(), '10-day-old delivered order should already be past 7-day hold');

    // Change vendor hold days override AFTER lock -> existing locked order MUST keep original maturesAt
    const targetVendor = clonedP4b.vendors.find((v) => v.vendorId === vendorId)!;
    targetVendor.escrowHoldDaysOverride = 30;
    writePhase4BStore(clonedP4b);
    assert.equal(
      readPhase4BStore().vendorLedger.find((e) => e.id === createdLock.id)?.maturesAt,
      originalMaturesAt
    );

    // Before remittance: flagged as overdue awaiting_remittance & cannot be released
    const diagBefore = getLockedEscrowDiagnostics({ vendorId });
    const itemBefore = diagBefore.items.find((i) => i.orderNo === testOrderNo)!;
    assert.equal(itemBefore.status, 'awaiting_remittance');
    assert.equal(itemBefore.isPastMaturity, true);

    // Vendor portal shows order.deliveredAt and sanitized diagnostics (no vendorId / sourceLedgerEntryId)
    const vwBefore = getVendorWorkspace(vendorCtx);
    const vwOrder = vwBefore.orders.find((o) => o.orderNo === testOrderNo);
    if (vwOrder) assert.equal(vwOrder.deliveredAt, tenDaysAgo);
    if (vwBefore.lockedEscrowDiagnostics) {
      for (const item of vwBefore.lockedEscrowDiagnostics.items) {
        assert.equal('vendorId' in item, false);
        assert.equal('sourceLedgerEntryId' in item, false);
      }
    }

    // Record full courier remittance today -> MUST preserve order.deliveredAt (10 days ago), NOT reset hold clock!
    const remRes = recordManualCourierRemittance(adminCtx, {
      isStandalone: false,
      orderNo: testOrderNo,
      courierProvider: 'steadfast',
      settlementRef: 'REM-AUDIT-99',
      paymentChannelBn: 'Bank',
      expectedCodPoisha: totalVendorPayable,
      courierFeeDeductedPoisha: 0,
      remittedAmountPoisha: totalVendorPayable,
    });
    assert.equal(remRes.success, true, remRes.errorBn);
    assert.equal(
      readPhase4BStore().vendorLedger.find((e) => e.id === createdLock.id)?.maturesAt,
      originalMaturesAt
    );

    // Perform TWO partial manual unlocks first (totaling less than remainingLocked)
    const part1 = Math.floor(totalVendorPayable / 3);
    const part2 = Math.floor(totalVendorPayable / 4);
    const unlockedCtx = { ...adminCtx, require2fa: false, totpEnrolled: false };
    const r1 = promoteMaturedEscrowEntriesBatch(unlockedCtx, false, {
      vendorId,
      orderNo: testOrderNo,
      expectedAmountPoisha: totalVendorPayable,
      releaseAmountPoisha: part1,
      reasonBn: 'First partial unlock test for vendor audit',
    });
    assert.equal(r1.success, true, r1.errorBn);

    const afterP1 = getLockedEscrowDiagnostics({ vendorId }).items.find((i) => i.orderNo === testOrderNo)!;
    assert.equal(afterP1.remainingLockedPoisha, totalVendorPayable - part1);
    assert.equal(afterP1.alreadyUnlockedPoisha, part1);
    assert.equal(afterP1.status, 'ready_to_release');

    const r2 = promoteMaturedEscrowEntriesBatch(unlockedCtx, false, {
      vendorId,
      orderNo: testOrderNo,
      expectedAmountPoisha: totalVendorPayable - part1,
      releaseAmountPoisha: part2,
      reasonBn: 'Second partial unlock test for vendor audit',
    });
    assert.equal(r2.success, true, r2.errorBn);

    // Reject over-release
    const over = promoteMaturedEscrowEntriesBatch(unlockedCtx, false, {
      vendorId,
      orderNo: testOrderNo,
      expectedAmountPoisha: totalVendorPayable - part1 - part2,
      releaseAmountPoisha: totalVendorPayable,
      reasonBn: 'Should reject amount exceeding remaining locked',
    });
    assert.equal(over.success, false);

    // Final remaining amount auto-promotes cleanly via autoPromoteEligibleEscrowSafe
    const remainingFinal = totalVendorPayable - part1 - part2;
    const autoRes = autoPromoteEligibleEscrowSafe({ trigger: 'cron', vendorId, orderNo: testOrderNo });
    assert.equal(autoRes.promotedCount, 1);
    assert.equal(autoRes.totalPromotedPoisha, remainingFinal);

    // GL total 2015->2020 matches exact principal; final entry uses deterministic key gl-escrow-mat-<id>
    const orderJournals = readPhase4GLStore().journals.filter((j) => j.orderNo === testOrderNo && j.flowType === 'ESCROW_HOLD_MATURED');
    assert.equal(orderJournals.length, 3);
    assert.ok(orderJournals.some((j) => j.idempotencyKey === `gl-escrow-mat-${createdLock.id}`));
    const glTotal = orderJournals.reduce(
      (s, j) => s + j.lines.filter((l) => l.accountCode === '2020').reduce((a, b) => a + b.creditPoisha, 0),
      0
    );
    assert.equal(glTotal, totalVendorPayable);

    // No remaining locked entry for this order
    assert.equal(
      getLockedEscrowDiagnostics({ vendorId }).items.some((i) => i.orderNo === testOrderNo),
      false
    );

    // A-to-Z Vendor History contains enriched partial unlock + remittance + direct orderNo
    const hist = getVendorAdminHistory({ vendorId, q: testOrderNo, page: 1 });
    assert.ok(hist.entries.length >= 4);
    const partialHist = hist.entries.find(
      (e) => e.action === 'VENDOR_ESCROW_EARLY_RELEASE' && e.financialContext?.releaseType === 'partial'
    );
    assert.ok(partialHist, 'History must record partial unlock entry');
    assert.equal(partialHist.orderNo, testOrderNo);
    assert.ok(partialHist.orderContext?.productNamesBn.length);

    // Negative partial-unlock ledger offsets (MANUAL_ADJUSTMENT) must NOT be tagged as releaseType: 'partial'
    const ledgerHist = getVendorAdminHistory({ vendorId, category: 'ledger', q: testOrderNo, page: 1 });
    const partialOffsetRows = ledgerHist.entries.filter((e) => e.id.startsWith('vle-mat-part-offset-'));
    assert.ok(partialOffsetRows.length >= 2, 'Expected partial offset ledger rows');
    for (const offsetRow of partialOffsetRows) {
      assert.equal(offsetRow.financialContext?.releaseType, null);
    }
    const partialMaturedRows = ledgerHist.entries.filter(
      (e) => e.action === 'EARNING_MATURED' && e.id.startsWith('vle-mat-part-')
    );
    assert.ok(partialMaturedRows.length >= 2, 'Expected partial matured ledger rows');
    for (const matRow of partialMaturedRows) {
      assert.equal(matRow.financialContext?.releaseType, 'partial');
    }

    const remHist = getVendorAdminHistory({ vendorId, category: 'remittance', q: testOrderNo, page: 1 });
    assert.equal(remHist.entries.length, 1);
    assert.equal(remHist.entries[0]?.orderNo, testOrderNo);
    assert.equal(remHist.entries[0]?.financialContext?.paymentTrxId, 'REM-AUDIT-99');
  } finally {
    writeErpState(erpSnapshot);
    writePhase4BStore(p4bSnapshot);
    writePhase7Store(p7Snapshot);
    writePhase4GLStore(glSnapshot);
    writeAdminStore(adminSnapshot);
  }
});

test('Phase 7 Case 9: alreadyUnlockedPoisha ignores non-maturity adjustments and duplicate locked rows surface as blocked', () => {
  const p4bSnapshot = readPhase4BStore();
  try {
    const p4b = readPhase4BStore();
    const vendor = p4b.vendors[0]!;
    const nowIso = new Date().toISOString();

    // Case A: Non-maturity deduction (-20,000) + maturity partial offset (-30,000) on 100,000 lock
    p4b.vendorLedger.unshift(
      {
        id: 'vled-adj-nonmat-1',
        vendorId: vendor.vendorId,
        vendorCode: vendor.vendorCode,
        orderNo: 'ORD-NONMAT-TEST',
        orderItemId: null,
        entryType: 'MANUAL_ADJUSTMENT',
        escrowBucket: 'locked',
        amountPoisha: -20000,
        deliveredAt: null,
        maturesAt: null,
        descriptionBn: 'Manual adjustment test',
        recordedByUsername: 'admin',
        createdAt: nowIso,
      },
      {
        id: 'vle-mat-part-offset-vled-src-nonmat-1',
        vendorId: vendor.vendorId,
        vendorCode: vendor.vendorCode,
        orderNo: 'ORD-NONMAT-TEST',
        orderItemId: null,
        entryType: 'MANUAL_ADJUSTMENT',
        escrowBucket: 'locked',
        amountPoisha: -30000,
        deliveredAt: null,
        maturesAt: null,
        descriptionBn: 'Partial maturity offset test',
        recordedByUsername: 'admin',
        createdAt: nowIso,
      },
      {
        id: 'vled-src-nonmat',
        vendorId: vendor.vendorId,
        vendorCode: vendor.vendorCode,
        orderNo: 'ORD-NONMAT-TEST',
        orderItemId: null,
        entryType: 'EARNING_LOCKED',
        escrowBucket: 'locked',
        amountPoisha: 100000,
        deliveredAt: nowIso,
        maturesAt: nowIso,
        descriptionBn: 'Locked earning test',
        recordedByUsername: 'admin',
        createdAt: nowIso,
      },
      // Case B: Duplicate EARNING_LOCKED rows for same vendor + orderNo -> must surface as blocked
      {
        id: 'vled-dup-1',
        vendorId: vendor.vendorId,
        vendorCode: vendor.vendorCode,
        orderNo: 'ORD-DUPLOCK-TEST',
        orderItemId: null,
        entryType: 'EARNING_LOCKED',
        escrowBucket: 'locked',
        amountPoisha: 40000,
        deliveredAt: nowIso,
        maturesAt: nowIso,
        descriptionBn: 'Duplicate lock 1',
        recordedByUsername: 'admin',
        createdAt: nowIso,
      },
      {
        id: 'vled-dup-2',
        vendorId: vendor.vendorId,
        vendorCode: vendor.vendorCode,
        orderNo: 'ORD-DUPLOCK-TEST',
        orderItemId: null,
        entryType: 'EARNING_LOCKED',
        escrowBucket: 'locked',
        amountPoisha: 60000,
        deliveredAt: nowIso,
        maturesAt: nowIso,
        descriptionBn: 'Duplicate lock 2',
        recordedByUsername: 'admin',
        createdAt: nowIso,
      }
    );
    writePhase4BStore(p4b);

    const diag = getLockedEscrowDiagnostics({ vendorId: vendor.vendorId });
    const nonMat = diag.items.find((i) => i.orderNo === 'ORD-NONMAT-TEST');
    assert.ok(nonMat, 'ORD-NONMAT-TEST must appear in diagnostics');
    assert.equal(nonMat.remainingLockedPoisha, 50000);
    assert.equal(nonMat.alreadyUnlockedPoisha, 30000);

    const dup = diag.items.find((i) => i.orderNo === 'ORD-DUPLOCK-TEST');
    assert.ok(dup, 'Duplicate locked entries must surface instead of being silently dropped');
    assert.equal(dup.status, 'blocked');
    assert.equal(dup.blockerCode, 'MULTIPLE_LOCKED_ENTRIES');
    assert.equal(dup.remainingLockedPoisha, 100000);
  } finally {
    writePhase4BStore(p4bSnapshot);
  }
});



