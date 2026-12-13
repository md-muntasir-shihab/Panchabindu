// src/lib/admin/manual-bkash-verification.test.ts
// Regression tests for the manual bKash verification path used by the admin ERP.
//   - A solo super admin who entered a TrxID must be able to verify it only by
//     recording an audited reason (maker-checker must never deadlock the shop).
//   - A successful verification moves the order's advance/COD by exactly the
//     claimed amount.
//   - Re-verifying an already approved TrxID must fail loudly instead of
//     reporting success with zero state change.

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The repository resolves its JSON store from the working directory and the
// admin store needs local keys even in tests, so keep this run hermetic.
process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), 'pb-bkash-test-')));
// `test` is what makes the seeded admin a ready fixture (no pending first-login
// password change); `development` would seed a first-login account that the
// financial-posting gate then refuses.
process.env.NODE_ENV = 'test';
process.env.PANCHABINDU_PERSISTENCE = 'json';
process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH = '1';
process.env.CREDENTIALS_ENCRYPTION_KEY ??= crypto.randomBytes(32).toString('hex');
process.env.SESSION_SECRET ??= crypto.randomBytes(32).toString('hex');

const {
  createStorefrontOrder,
  readErpState,
  submitManualBkashPayment,
  writeErpState,
} = await import('../db/repository');
const { reviewManualBkashSubmission } = await import('../finance/manual-bkash-review');
const { getActorSecurityContext, verifyAdvancePayment } = await import(
  './phase4a-service'
);

const OVERRIDE_REASON = 'একক অপারেটর শিফটে বিকাশ স্টেটমেন্ট মিলিয়ে যাচাই করা হয়েছে';

test('Manual bKash verification: maker-checker, exact amount and no false success', () => {
  const ctx = getActorSecurityContext('usr-super-admin')!;
  assert.ok(ctx);

  const order = readErpState().orders.find(
    (o) => o.codCollectablePoisha >= 20000 && o.manualPaymentSubmissionsOpen !== false
  );
  assert.ok(order, 'fixture needs an order with an outstanding COD balance');

  const before = {
    advance: order!.advancePaidPoisha,
    cod: order!.codCollectablePoisha,
    total: order!.totalPayablePoisha,
  };
  const claimedPoisha = 15000;
  const trxId = `T${Date.now().toString().slice(-9)}`;

  // The operator (maker) records the TrxID exactly like the grid's "+ অগ্রিম জমা দিন".
  const created = submitManualBkashPayment({
    orderNo: order!.orderNo,
    senderPhone: '01711002233',
    trxId,
    submittedAmountPoisha: claimedPoisha,
    idempotencyKey: `test:${trxId}`,
    submittedByRole: 'super_admin',
    submittedByUsername: ctx.username,
  });
  assert.equal(created.success, true, created.errorBn);

  // 1. Without a reason the same person is refused (two-person rule intact).
  const blocked = reviewManualBkashSubmission(ctx, {
    orderNo: order!.orderNo,
    trxId,
    decision: 'approved',
    reviewNoteBn: 'বিকাশ অ্যাপে যাচাই',
  });
  assert.equal(blocked.success, false);
  assert.match(blocked.errorBn ?? '', /মেকার-চেকার/);
  assert.equal(
    readErpState().orders.find((o) => o.orderNo === order!.orderNo)!
      .advancePaidPoisha,
    before.advance,
    'a refused verification must not touch the order'
  );

  // 2. With a documented override it succeeds and moves money by exactly the claim.
  const approved = reviewManualBkashSubmission(ctx, {
    orderNo: order!.orderNo,
    trxId,
    decision: 'approved',
    reviewNoteBn: 'বিকাশ স্টেটমেন্টে লেনদেন মিলেছে',
    selfApprovalOverride: true,
    selfApprovalOverrideReasonBn: OVERRIDE_REASON,
  });
  assert.equal(approved.success, true, approved.errorBn);

  const after = readErpState().orders.find((o) => o.orderNo === order!.orderNo)!;
  assert.equal(after.advancePaidPoisha, before.advance + claimedPoisha);
  assert.equal(after.codCollectablePoisha, before.total - after.advancePaidPoisha);
  assert.equal(
    after.paymentStatus,
    after.codCollectablePoisha === 0 ? 'paid_verified' : 'partial_verified'
  );

  // 3. Re-verifying the same TrxID is refused with an explicit message rather
  //    than reporting a success that changed nothing.
  const repeated = reviewManualBkashSubmission(ctx, {
    orderNo: order!.orderNo,
    trxId,
    decision: 'approved',
    reviewNoteBn: 'আবার যাচাই',
    selfApprovalOverride: true,
    selfApprovalOverrideReasonBn: OVERRIDE_REASON,
  });
  assert.equal(repeated.success, false);
  assert.match(repeated.errorBn ?? '', /ইতিমধ্যেই/);
  assert.equal(
    readErpState().orders.find((o) => o.orderNo === order!.orderNo)!
      .advancePaidPoisha,
    after.advancePaidPoisha
  );
});

test('One-step advance verification: create + verify, idempotent, bounded by the due', () => {
  const ctx = getActorSecurityContext('usr-super-admin')!;
  const order = readErpState().orders.find((o) => o.codCollectablePoisha >= 30000);
  assert.ok(order, 'fixture needs an order with an outstanding balance');
  const orderNo = order!.orderNo;
  const before = readErpState().orders.find((o) => o.orderNo === orderNo)!;

  // 1. A brand new TrxID is recorded and verified in the same call.
  const trxId = `V${Date.now().toString().slice(-9)}`;
  const first = verifyAdvancePayment(ctx, {
    orderNo,
    trxId,
    amountPoisha: 20000,
    reasonBn: OVERRIDE_REASON,
  });
  assert.equal(first.success, true, first.errorBn);
  assert.equal(first.alreadyVerified, undefined);
  const afterFirst = readErpState().orders.find((o) => o.orderNo === orderNo)!;
  assert.equal(afterFirst.advancePaidPoisha, before.advancePaidPoisha + 20000);
  assert.equal(
    afterFirst.codCollectablePoisha,
    before.totalPayablePoisha - afterFirst.advancePaidPoisha
  );
  const claim = readErpState().manualBkashSubmissions.find(
    (sub) => sub.orderNo === orderNo && sub.trxId === trxId
  );
  assert.equal(claim?.status, 'approved');
  assert.equal(claim?.submittedAmountPoisha, 20000);

  // 2. The same TrxID never credits twice — it reports "already verified".
  const again = verifyAdvancePayment(ctx, {
    orderNo,
    trxId,
    amountPoisha: 20000,
    reasonBn: OVERRIDE_REASON,
  });
  assert.equal(again.success, true);
  assert.equal(again.alreadyVerified, true);
  assert.equal(
    readErpState().orders.find((o) => o.orderNo === orderNo)!.advancePaidPoisha,
    afterFirst.advancePaidPoisha
  );

  // 3. A new TrxID without a reason is refused under maker-checker...
  const refusedTrxId = `${trxId}X`;
  const blocked = verifyAdvancePayment(ctx, {
    orderNo,
    trxId: refusedTrxId,
    amountPoisha: 5000,
  });
  assert.equal(blocked.success, false);
  assert.equal(blocked.code, 'MAKER_CHECKER');
  // ...nothing was credited AND no orphan pending_verification row was left behind.
  assert.equal(
    readErpState().orders.find((o) => o.orderNo === orderNo)!.advancePaidPoisha,
    afterFirst.advancePaidPoisha
  );
  assert.equal(
    readErpState().manualBkashSubmissions.find(
      (sub) => sub.orderNo === orderNo && sub.trxId === refusedTrxId
    ),
    undefined,
    'a maker-checker refusal on a new TrxID must not leave an orphan pending row'
  );

  // 4. Bangla digits and spaces in TrxID / sender phone normalize cleanly.
  const asciiSuffix = Date.now().toString().slice(-6);
  const bnSuffix = asciiSuffix.replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);
  const bnTrx = `BK ${bnSuffix} 99`;
  const bnNormalized = `BK${asciiSuffix}99`;
  const bnVerified = verifyAdvancePayment(ctx, {
    orderNo,
    trxId: bnTrx,
    amountPoisha: 5000,
    senderPhone: '০১৭১১-০০২২৩৩',
    reasonBn: OVERRIDE_REASON,
  });
  assert.equal(bnVerified.success, true, bnVerified.errorBn);
  const bnClaim = readErpState().manualBkashSubmissions.find(
    (sub) => sub.orderNo === orderNo && sub.trxId === bnNormalized
  );
  assert.ok(bnClaim, 'Bangla digits and spaces in TrxID must normalize to ASCII');
  assert.equal(bnClaim?.status, 'approved');

  // 5. More than the outstanding balance is rejected up front.
  const tooMuch = verifyAdvancePayment(ctx, {
    orderNo,
    trxId: `Y${Date.now().toString().slice(-9)}`,
    amountPoisha: afterFirst.totalPayablePoisha,
    reasonBn: OVERRIDE_REASON,
  });
  assert.equal(tooMuch.success, false);
  assert.equal(tooMuch.code, 'AMOUNT_EXCEEDS_DUE');
});

test('Verifying a pending claim uses the amount the operator read from the statement', () => {
  const ctx = getActorSecurityContext('usr-super-admin')!;
  const order = readErpState().orders.find(
    (o) => o.codCollectablePoisha >= 30000 && o.manualPaymentSubmissionsOpen !== false
  );
  assert.ok(order, 'fixture needs an order with an outstanding balance');
  const orderNo = order!.orderNo;
  const before = readErpState().orders.find((o) => o.orderNo === orderNo)!;
  const trxId = `S${Date.now().toString().slice(-9)}`;

  // The customer typed ৳150 at checkout; the statement shows ৳275.
  const created = submitManualBkashPayment({
    orderNo,
    senderPhone: '01711002233',
    trxId,
    submittedAmountPoisha: 15000,
    idempotencyKey: `claim:${trxId}`,
    submittedByRole: 'customer',
    submittedByUsername: 'customer',
  });
  assert.equal(created.success, true, created.errorBn);

  const verified = verifyAdvancePayment(ctx, {
    orderNo,
    trxId,
    amountPoisha: 27500,
    reasonBn: OVERRIDE_REASON,
  });
  assert.equal(verified.success, true, verified.errorBn);
  assert.equal(verified.advancePaidPoisha, before.advancePaidPoisha + 27500);

  const claim = readErpState().manualBkashSubmissions.find(
    (sub) => sub.orderNo === orderNo && sub.trxId === trxId
  );
  assert.equal(claim?.status, 'approved');
  assert.equal(
    claim?.submittedAmountPoisha,
    27500,
    'the credited claim must hold the corrected amount'
  );
});

test('A bKash order with no advance due still leaves a claim the shop can verify', () => {
  const seeded = readErpState();
  const previousFreeDelivery = seeded.siteSettings.globalFreeDelivery;
  seeded.siteSettings.globalFreeDelivery = true;
  writeErpState(seeded);

  try {
    const trxId = `F${Date.now().toString().slice(-8)}`;
    const created = createStorefrontOrder({
      customerName: 'শাহানা আক্তার',
      customerPhone: '01911223344',
      districtId: 47,
      upazilaId: 365,
      streetAddress: 'বাড়ি ১২, রোড ৫, ধানমন্ডি',
      landmark: 'মসজিদের পাশে',
      source: 'storefront',
      deliveryMethod: 'courier',
      paymentMethod: 'bkash_manual',
      manualPaymentTrxId: trxId,
      // A free-delivery cart computes a zero advance; the claim must not vanish.
      advancePaidPoisha: 0,
      customerNote: '',
      internalStaffNote: '',
      idempotencyKey: `free-delivery-${trxId}`,
      items: [
        {
          // This product carries no advance-deposit rule, so the only thing that
          // can make the claim non-zero is the new full-amount fallback.
          productId: '00000000-0000-4000-8000-000000000102',
          variantId: '00000000-0000-4000-8000-000000000203',
          quantity: 1,
        },
      ],
    });
    assert.equal(created.success, true, created.errorBn);
    const order = created.order!;
    assert.equal(order.deliveryChargePoisha, 0, 'free delivery keeps the charge at zero');

    const claim = readErpState().manualBkashSubmissions.find(
      (sub) => sub.orderNo === order.orderNo
    );
    assert.ok(claim, 'a bKash order must never be created without a verifiable claim');
    assert.equal(claim!.submittedAmountPoisha, order.totalPayablePoisha);

    const ctx = getActorSecurityContext('usr-super-admin')!;
    const verified = verifyAdvancePayment(ctx, {
      orderNo: order.orderNo,
      trxId: claim!.trxId,
      amountPoisha: order.totalPayablePoisha,
      reasonBn: OVERRIDE_REASON,
    });
    assert.equal(verified.success, true, verified.errorBn);
    assert.equal(verified.paymentStatus, 'paid_verified');
    assert.equal(verified.codCollectablePoisha, 0);
  } finally {
    const restore = readErpState();
    restore.siteSettings.globalFreeDelivery = previousFreeDelivery;
    writeErpState(restore);
  }
});

test('Duplicate bKash TrxID and duplicate Courier Tracking/Consignment IDs are blocked globally', async () => {
  const { executeOrderGridAction } = await import('./phase4a-service');
  const { upsertManualCourierParcel } = await import('./phase4b-service');
  const ctx = getActorSecurityContext('usr-super-admin')!;

  let activeOrders = readErpState().orders.filter(
    (o) =>
      o.status !== 'cancelled' &&
      o.status !== 'returned' &&
      o.codCollectablePoisha >= 10000
  );
  while (activeOrders.length < 2) {
    const seeded = createStorefrontOrder({
      customerName: `টেস্ট গ্রাহক ${activeOrders.length + 1}`,
      customerPhone: `0171122334${activeOrders.length + 1}`,
      districtId: 47,
      upazilaId: 365,
      streetAddress: 'বাড়ি ১০, রোড ৪, মিরপুর',
      landmark: 'স্কুলের সামনে',
      source: 'storefront',
      deliveryMethod: 'courier',
      paymentMethod: 'cod',
      advancePaidPoisha: 0,
      customerNote: '',
      internalStaffNote: '',
      idempotencyKey: `dup-guard-order-${Date.now()}-${activeOrders.length}`,
      items: [
        {
          productId: '00000000-0000-4000-8000-000000000102',
          variantId: '00000000-0000-4000-8000-000000000203',
          quantity: 1,
        },
      ],
    });
    assert.equal(seeded.success, true, seeded.errorBn);
    activeOrders = readErpState().orders.filter(
      (o) =>
        o.status !== 'cancelled' &&
        o.status !== 'returned' &&
        o.codCollectablePoisha >= 10000
    );
  }
  const [orderA, orderB] = activeOrders;

  // 1. bKash TrxID used on orderA cannot be reused on orderB (even with Bangla digits, spaces, or lowercase)
  const uniqueTrx = `DUPTRX${Date.now().toString().slice(-6)}`;
  const firstVerify = verifyAdvancePayment(ctx, {
    orderNo: orderA.orderNo,
    trxId: uniqueTrx,
    amountPoisha: 10000,
    reasonBn: OVERRIDE_REASON,
  });
  assert.equal(firstVerify.success, true, firstVerify.errorBn);

  const bnDupTrx = uniqueTrx
    .toLowerCase()
    .replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)])
    .replace(/^(.{3})/, '$1 ');
  const blockedVerify = verifyAdvancePayment(ctx, {
    orderNo: orderB.orderNo,
    trxId: bnDupTrx,
    amountPoisha: 10000,
    reasonBn: OVERRIDE_REASON,
  });
  assert.equal(blockedVerify.success, false);
  assert.equal(blockedVerify.code, 'DUPLICATE_TRX_ID');
  assert.match(blockedVerify.errorBn ?? '', new RegExp(orderA.orderNo));

  const blockedSub = submitManualBkashPayment({
    orderNo: orderB.orderNo,
    senderPhone: '01711002233',
    trxId: bnDupTrx,
    submittedAmountPoisha: 10000,
    idempotencyKey: `dup-sub-${uniqueTrx}`,
  });
  assert.equal(blockedSub.success, false);
  assert.equal(blockedSub.code, 'DUPLICATE_TRX_ID');

  // 2. Courier Tracking Code & Consignment ID used on orderA cannot be reused on orderB — even under a different courier provider!
  const trkCode = `SF-${Date.now().toString().slice(-6)}`;
  const cnsId = `CNS-${Date.now().toString().slice(-6)}`;
  const attachA = executeOrderGridAction(ctx, {
    orderNos: [orderA.orderNo],
    actionType: 'attach_tracking',
    courierProvider: 'steadfast',
    trackingCode: trkCode,
    consignmentId: cnsId,
  });
  assert.equal(attachA.success, true, attachA.results?.[0]?.messageBn);

  // Same tracking code under a DIFFERENT courier provider (pathao) with Bangla digits -> blocked!
  const bnTrk = trkCode
    .toLowerCase()
    .replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);
  const dupTrackingOtherProvider = executeOrderGridAction(ctx, {
    orderNos: [orderB.orderNo],
    actionType: 'attach_tracking',
    courierProvider: 'pathao',
    trackingCode: bnTrk,
  });
  assert.equal(dupTrackingOtherProvider.success, false);
  assert.match(dupTrackingOtherProvider.results?.[0]?.messageBn ?? '', new RegExp(orderA.orderNo));

  // Duplicate consignment ID on orderB -> blocked!
  const dupCns = executeOrderGridAction(ctx, {
    orderNos: [orderB.orderNo],
    actionType: 'attach_tracking',
    courierProvider: 'pathao',
    trackingCode: `PT-${Date.now().toString().slice(-6)}`,
    consignmentId: cnsId.toLowerCase(),
  });
  assert.equal(dupCns.success, false);
  assert.match(dupCns.results?.[0]?.messageBn ?? '', new RegExp(orderA.orderNo));

  // Manual courier parcel reusing orderA's tracking code on orderB -> blocked!
  const dupParcel = upsertManualCourierParcel(ctx, {
    isStandalone: false,
    orderNo: orderB.orderNo,
    courierProvider: 'pathao',
    deliveryMethodBn: 'হোম ডেলিভারি (COD)',
    trackingCode: bnTrk,
    collectableCodPoisha: 0,
    courierChargePoisha: 12000,
    status: 'dispatched',
  });
  assert.equal(dupParcel.success, false);
  assert.match(dupParcel.errorBn ?? '', new RegExp(orderA.orderNo));

  // Updating orderA's own tracking metadata with the same code still succeeds (no self-conflict).
  const selfUpdate = executeOrderGridAction(ctx, {
    orderNos: [orderA.orderNo],
    actionType: 'attach_tracking',
    courierProvider: 'steadfast',
    trackingCode: trkCode,
    consignmentId: cnsId,
  });
  assert.equal(selfUpdate.success, true, selfUpdate.results?.[0]?.messageBn);
});
