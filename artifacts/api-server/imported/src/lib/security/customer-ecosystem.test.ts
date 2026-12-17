import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { ApiRequest } from '../http';
import { GET as accountGET, POST as accountPOST } from '../../../app/api/account/orders/route';
import { POST as checkoutPOST } from '../../../app/api/orders/route';
import { POST as returnPOST } from '../../../app/api/orders/return-request/route';
import { readErpState, writeErpState, approvedReviewsByProduct } from '../db/repository';
import {
  adminModerateCustomerReview,
  adminRequestCustomerPhoneEditOtp,
  adminResetCustomerPasswordWithAudit,
  adminSetCustomerStatusWithAudit,
  adminSetOrderReturnWindowOverride,
  adminSettleOrderReturnRefund,
  adminUpdateCustomerIdentityWithOtp,
  adminUpdateReturnWindowHours,
} from '../admin/customer-admin-service';
import { buildCustomerInvoiceOnlyPdf } from '../pdf/customer-invoice-pdf';
import { getActorSecurityContext } from '../admin/phase4a-service';
import type { ActorSecurityContext } from '../../types/permissions';
import { canExecuteWorkspaceAction } from './workspace-policy';

const postAccount = (body: object, cookie?: string) =>
  accountPOST(
    new ApiRequest('http://localhost/api/account/orders', {
      method: 'POST',
      headers: {
        origin: 'http://localhost',
        host: 'localhost',
        'content-type': 'application/json',
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    }),
  );

const getAccount = (cookie?: string) =>
  accountGET(
    new ApiRequest('http://localhost/api/account/orders', {
      headers: cookie ? { cookie } : {},
    }),
  );

const postCheckout = (body: object, cookie?: string) =>
  checkoutPOST(
    new ApiRequest('http://localhost/api/orders', {
      method: 'POST',
      headers: {
        origin: 'http://localhost',
        host: 'localhost',
        'content-type': 'application/json',
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    }),
  );

const postReturn = (body: object, cookie: string) =>
  returnPOST(
    new ApiRequest('http://localhost/api/orders/return-request', {
      method: 'POST',
      headers: {
        origin: 'http://localhost',
        host: 'localhost',
        'content-type': 'application/json',
        cookie,
      },
      body: JSON.stringify(body),
    }),
  );

const cookieOf = (res: Response) => res.headers.get('set-cookie')!.split(';')[0];

function ensureActiveProduct() {
  const state = readErpState();
  const product = state.products.find((p) => p.status === 'active' && p.variants.length > 0)!;
  product.variants[0].stockOnHand = 50;
  product.variants[0].stockAvailable = 50;
  writeErpState(state);
  return product;
}

function makeActor(roleSlug: ActorSecurityContext['roleSlug']): ActorSecurityContext {
  return {
    userId: `test-${roleSlug}`,
    username: `test_${roleSlug}`,
    roleSlug,
    vendorId: null,
    mustChangePassword: false,
    totpEnrolled: true,
    require2fa: false,
    maxDiscountBp: roleSlug === 'super_admin' ? 5000 : 500,
    maskCustomerPiiForVendor: roleSlug === 'vendor',
  };
}

test('Permanent USER-xxxxxx ID, customer self-edit lock (403), admin OTP phone change & 409 conflict guard', async () => {
  process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH = '1';
  const r1 = await postAccount({
    action: 'register',
    fullName: 'রহিম উদ্দিন',
    phone: '01791000001',
    password: 'StrongPassword#1',
  });
  assert.equal(r1.status, 200, await r1.clone().text());
  const c1 = cookieOf(r1);
  const p1 = await (await getAccount(c1)).json();
  assert.match(p1.customerPublicId, /^USER-\d{6}$/);
  assert.equal(p1.fullName, 'রহিম উদ্দিন');
  assert.equal(p1.phone, '01791000001');

  const r2 = await postAccount({
    action: 'register',
    fullName: 'করিম মিয়া',
    phone: '01791000002',
    password: 'StrongPassword#2',
  });
  assert.equal(r2.status, 200, await r2.clone().text());
  const c2 = cookieOf(r2);
  const p2 = await (await getAccount(c2)).json();
  assert.match(p2.customerPublicId, /^USER-\d{6}$/);
  assert.notEqual(p1.customerPublicId, p2.customerPublicId);

  // Customer MUST NOT edit own registered Name or Primary Phone
  const selfEdit = await postAccount(
    { action: 'update_personal_profile', fullName: 'Hacked Name', customerPhone: '01791000099' },
    c1,
  );
  assert.equal(selfEdit.status, 403);
  assert.equal((await selfEdit.json()).code, 'CUSTOMER_IDENTITY_LOCKED');

  // Admin duplicate phone conflict MUST return 409 and never auto-merge
  const superAdmin = getActorSecurityContext('usr-super-admin') ?? makeActor('super_admin');
  const conflictOtp = await adminRequestCustomerPhoneEditOtp(superAdmin, {
    customerId: p1.customerPublicId,
    newPhone: '01791000002',
  });
  assert.equal(conflictOtp.success, false);
  assert.equal(conflictOtp.statusCode, 409);
  assert.equal(conflictOtp.code, 'PHONE_CONFLICT');
  assert.equal(conflictOtp.conflictingCustomerPublicId, p2.customerPublicId);

  // Admin OTP-verified phone & name update preserves permanent USER-xxxxxx ID
  const otpRes = await adminRequestCustomerPhoneEditOtp(superAdmin, {
    customerId: p1.customerPublicId,
    newPhone: '01791000011',
  });
  assert.equal(otpRes.success, true, otpRes.errorBn);
  assert.ok(otpRes.sandboxOtpCode);

  const updRes = await adminUpdateCustomerIdentityWithOtp(superAdmin, {
    customerId: p1.customerPublicId,
    fullName: 'রহিম উদ্দিন চৌধুরী',
    phone: '01791000011',
    otpCode: otpRes.sandboxOtpCode,
    reasonBn: 'গ্রাহকের যাচাইকৃত সাপোর্ট অনুরোধে নম্বর পরিবর্তন',
  });
  assert.equal(updRes.success, true, updRes.errorBn);
  assert.equal(updRes.customer?.customerPublicId, p1.customerPublicId);
  assert.equal(updRes.customer?.phone, '01791000011');
  assert.equal(updRes.customer?.fullName, 'রহিম উদ্দিন চৌধুরী');

  // Existing customer session stays valid after phone change (verified by immutable customerId)
  const p1After = await (await getAccount(c1)).json();
  assert.equal(p1After.authenticated, true);
  assert.equal(p1After.customerPublicId, p1.customerPublicId);
  assert.equal(p1After.phone, '01791000011');

  // Admin password reset sets mustChangePassword & revokes active sessions
  const resetRes = await adminResetCustomerPasswordWithAudit(superAdmin, {
    customerId: p1.customerPublicId,
    temporaryPassword: 'TempPassword#99',
    reasonBn: 'পাসওয়ার্ড ভুলে যাওয়ায় সাপোর্ট রিসেট',
  });
  assert.equal(resetRes.success, true);
  assert.equal((await (await getAccount(c1)).json()).authenticated, false);

  // Admin suspend blocks login cleanly
  const susp = await adminSetCustomerStatusWithAudit(superAdmin, {
    customerId: p1.customerPublicId,
    accountStatus: 'suspended',
    reasonBn: 'সন্দেহজনক কার্যকলাপ যাচাই',
  });
  assert.equal(susp.success, true);
  const blockedLogin = await postAccount({
    action: 'login',
    identifier: '01791000011',
    password: 'TempPassword#99',
  });
  assert.equal(blockedLogin.status, 403);
});

test('Guest Order Status lookup, OTP guest order claiming, multi-address & alternate recipient isolation', async () => {
  process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH = '1';
  const product = ensureActiveProduct();
  const guestPhone = '01792000001';

  // Scenario 1 & 3: Guest places two orders (isolated until OTP-claimed)
  const g1Res = await postCheckout({
    idempotencyKey: crypto.randomUUID(),
    customerName: 'Guest Buyer One',
    customerPhone: guestPhone,
    districtId: 47,
    upazilaId: 365,
    streetAddress: 'House 10, Dhanmondi Road 5',
    landmark: 'Near Park',
    deliveryMethod: 'courier',
    paymentMethod: 'cod',
    items: [{ productId: product.productId, variantId: product.variants[0].variantId, quantity: 2 }],
  });
  assert.equal(g1Res.status, 200, await g1Res.clone().text());
  const g1Order = (await g1Res.json()).order;

  // Guest can look up order status by Order No + Phone without login
  const statusLookup = await postAccount({
    action: 'guest_order_status',
    orderNo: g1Order.orderNo,
    phone: guestPhone,
  });
  assert.equal(statusLookup.status, 200, await statusLookup.clone().text());
  const statusData = await statusLookup.json();
  assert.equal(statusData.order.orderNo, g1Order.orderNo);
  assert.equal(statusData.order.status, 'pending_confirmation');
  // Must NOT leak raw full street address in public guest status
  assert.equal(statusData.order.streetAddress, undefined);

  // Wrong phone fails closed
  const wrongPhone = await postAccount({
    action: 'guest_order_status',
    orderNo: g1Order.orderNo,
    phone: '01792000099',
  });
  assert.equal(wrongPhone.status, 404);

  // Guest registers new account -> guest order is NOT auto-linked without OTP verification
  const regRes = await postAccount({
    action: 'register',
    fullName: 'Registered Guest',
    phone: guestPhone,
    password: 'GuestPassword#1',
  });
  assert.equal(regRes.status, 200);
  const cookie = cookieOf(regRes);
  const beforeClaim = await (await getAccount(cookie)).json();
  assert.equal(beforeClaim.orders.length, 0);

  // OTP-verified claim links the guest order to the permanent Customer ID
  const reqClaimOtp = await postAccount(
    { action: 'request_claim_guest_orders_otp', phone: guestPhone, orderNo: g1Order.orderNo },
    cookie,
  );
  assert.equal(reqClaimOtp.status, 200, await reqClaimOtp.clone().text());
  const otpPayload = await reqClaimOtp.json();
  assert.ok(otpPayload.sandboxOtpCode);

  const claimRes = await postAccount(
    {
      action: 'claim_guest_orders',
      phone: guestPhone,
      orderNo: g1Order.orderNo,
      otpCode: otpPayload.sandboxOtpCode,
    },
    cookie,
  );
  assert.equal(claimRes.status, 200, await claimRes.clone().text());
  const afterClaim = await (await getAccount(cookie)).json();
  assert.equal(afterClaim.orders.some((o: { orderNo: string }) => o.orderNo === g1Order.orderNo), true);

  // Multi-Address CRUD under same permanent Customer ID (with Office + recipientPhone)
  const addAddr = await postAccount(
    {
      action: 'upsert_address',
      address: {
        addressType: 'office',
        label: 'Banani Office',
        recipientName: 'Office Reception',
        deliveryPhone: '01811223344',
        districtId: 47,
        upazilaId: 365,
        streetAddress: 'Road 11, Block F, Banani',
        landmark: 'Opposite Bank',
        isDefault: true,
      },
    },
    cookie,
  );
  assert.equal(addAddr.status, 200, await addAddr.clone().text());
  const withAddr = await (await getAccount(cookie)).json();
  assert.equal(withAddr.savedAddresses.length, 1);
  assert.equal(withAddr.savedAddresses[0].addressType, 'office');
  assert.equal(withAddr.savedAddresses[0].deliveryPhone, '01811223344');
});

test('24h return cutoff, admin return override, partial return, refund settlement & verified reviews moderation', async () => {
  const product = ensureActiveProduct();
  const regRes = await postAccount({
    action: 'register',
    fullName: 'Return Test Buyer',
    phone: '01793000001',
    password: 'ReturnPassword#1',
  });
  assert.equal(regRes.status, 200);
  const cookie = cookieOf(regRes);

  const ordRes = await postCheckout(
    {
      idempotencyKey: crypto.randomUUID(),
      customerName: 'Return Test Buyer',
      customerPhone: '01793000001',
      districtId: 47,
      upazilaId: 365,
      streetAddress: 'House 20, Uttara Sector 7',
      landmark: 'Lake Road',
      deliveryMethod: 'courier',
      paymentMethod: 'cod',
      items: [{ productId: product.productId, variantId: product.variants[0].variantId, quantity: 2 }],
    },
    cookie,
  );
  assert.equal(ordRes.status, 200);
  const order = (await ordRes.json()).order;

  // Mark order delivered 30 hours ago (past default 24h return window)
  const state = readErpState();
  const savedOrder = state.orders.find((o) => o.orderNo === order.orderNo)!;
  savedOrder.status = 'delivered';
  savedOrder.deliveredAt = new Date(Date.now() - 30 * 3600 * 1000).toISOString();
  writeErpState(state);

  // Return request MUST be blocked after 24h cutoff
  const expiredReturn = await postReturn(
    {
      orderNo: order.orderNo,
      reasonCode: 'quality_defect',
      detailsBn: 'প্যাকেট খোলার পর সমস্যা পাওয়া গেছে',
    },
    cookie,
  );
  assert.equal(expiredReturn.status, 400);
  assert.equal((await expiredReturn.json()).code, 'RETURN_WINDOW_EXPIRED');

  // Admin grants Return Window Override -> return now succeeds with partial item selection
  const superAdmin = getActorSecurityContext('usr-super-admin') ?? makeActor('super_admin');
  const override = adminSetOrderReturnWindowOverride(superAdmin, {
    orderNo: order.orderNo,
    reasonBn: 'গ্রাহকের বিশেষ অনুরোধে যাচাইকৃত ওভাররাইড',
  });
  assert.equal(override.success, true);

  const partialReturn = await postReturn(
    {
      orderNo: order.orderNo,
      reasonCode: 'quality_defect',
      detailsBn: '২টির মধ্যে ১টি পণ্যে ত্রুটি আছে',
      selectedItems: [{ variantId: product.variants[0].variantId, quantity: 1 }],
      evidenceImageUrls: ['https://example.com/evidence-1.jpg'],
    },
    cookie,
  );
  assert.equal(partialReturn.status, 200, await partialReturn.clone().text());

  // Finance settles partial refund + courier deduction while preserving original order total
  const financeManager = makeActor('finance_manager');
  const refundRes = adminSettleOrderReturnRefund(financeManager, {
    orderNo: order.orderNo,
    refundAmountPoisha: 50000,
    courierDeductionPoisha: 12000,
    reasonBn: 'আংশিক রিটার্ন রিফান্ড ও কুরিয়ার চার্জ সমন্বয়',
  });
  assert.equal(refundRes.success, true, refundRes.errorBn);
  assert.equal(refundRes.summary?.refundAmountPoisha, 50000);
  assert.equal(refundRes.summary?.courierDeductionPoisha, 12000);
  assert.equal(
    refundRes.summary?.netPaidPoisha,
    Math.max(0, savedOrder.totalPayablePoisha - 50000),
  );

  // Admin updates global return window hours cleanly
  const winUpd = adminUpdateReturnWindowHours(superAdmin, { returnWindowHours: 48 });
  assert.equal(winUpd.success, true);
  assert.equal(winUpd.returnWindowHours, 48);
  // Restore 24h default
  adminUpdateReturnWindowHours(superAdmin, { returnWindowHours: 24 });

  // Verified Review submission, duplicate update, and hidden moderation filtering
  const rev1 = await postAccount(
    {
      action: 'submit_review',
      orderNo: order.orderNo,
      productId: product.productId,
      rating: 5,
      comment: 'খুবই ভালো মানের পণ্য ও দ্রুত ডেলিভারি।',
      evidenceImageUrls: ['https://example.com/review-pic.jpg'],
    },
    cookie,
  );
  assert.equal(rev1.status, 200, await rev1.clone().text());
  const rev1Data = await rev1.json();
  assert.ok(rev1Data.review?.reviewId);

  const visibleBefore = approvedReviewsByProduct(readErpState()).get(product.productId) ?? [];
  assert.equal(visibleBefore.some((r) => r.id === rev1Data.review.reviewId), true);

  // Admin hides review -> no longer returned in approvedReviewsByProduct
  const hidden = adminModerateCustomerReview(superAdmin, {
    reviewId: rev1Data.review.reviewId,
    moderationStatus: 'hidden',
    noteBn: 'মডারেশন টেস্ট',
  });
  assert.equal(hidden.success, true);
  const visibleAfter = approvedReviewsByProduct(readErpState()).get(product.productId) ?? [];
  assert.equal(visibleAfter.some((r) => r.id === rev1Data.review.reviewId), false);
});

test('Rural Bangla Cultural Customer Invoice PDF renders valid 1-page PDF with USER-xxxxxx, INV-no & refund summary', async () => {
  const observed: string[] = [];
  const result = await buildCustomerInvoiceOnlyPdf(
    {
      orderNo: 'PB-261216-0501',
      invoiceNo: 'INV-261216-0501',
      createdAtIso: '2026-12-16T08:00:00.000Z',
      orderStatusBn: 'ডেলিভারড',
      branding: {
        brandNameBn: 'পঞ্চবিন্দু',
        brandNameEn: 'Panchabindu',
        supportPhone: '01700000000',
        supportEmail: 'support@panchabindu.com',
        senderAddressBn: 'পঞ্চগড়, বাংলাদেশ',
      },
      customer: {
        customerPublicId: 'USER-000042',
        name: 'তানভীর আহমেদ',
        phone: '01712345678',
        recipientPhone: '01812345678',
      },
      address: {
        divisionNameBn: 'ঢাকা',
        districtNameBn: 'ঢাকা',
        upazilaNameBn: 'ধানমন্ডি',
        streetAddress: 'বাড়ি ১২, রোড ৪',
        landmark: 'মসজিদের পাশে',
      },
      totals: {
        subtotalPoisha: 150000,
        productDiscountPoisha: 0,
        couponDiscountPoisha: 0,
        deliveryChargePoisha: 12000,
        additionalChargePoisha: 0,
        totalPayablePoisha: 162000,
        advancePaidPoisha: 162000,
        codCollectablePoisha: 0,
        refundAmountPoisha: 30000,
        courierDeductionPoisha: 6000,
        netPaidPoisha: 132000,
      },
      payment: {
        methodBn: 'বিকাশ (ম্যানুয়াল)',
        statusBn: 'পরিশোধিত',
        reference: 'BKASH-998877',
      },
      items: [
        {
          nameBn: 'পঞ্চগড়ের অর্গানিক চা পাতা',
          variantBn: '৫০০ গ্রাম প্যাক',
          publicSku: 'PB-TEA-500',
          quantity: 2,
          unitPricePoisha: 75000,
          lineTotalPoisha: 150000,
        },
      ],
      footerNoteBn: 'ধন্যবাদ — পঞ্চবিন্দুর সাথে থাকার জন্য।',
    },
    { observeLine: (ev) => observed.push(ev.text) },
  );

  assert.equal(result.pageCount, 1);
  assert.equal(result.warnings.length, 0);
  assert.equal(Buffer.from(result.bytes.slice(0, 5)).toString('ascii'), '%PDF-');
  const joined = observed.join('\n');
  assert.match(joined, /USER-000042/);
  assert.match(joined, /PB-261216-0501/);
  assert.match(joined, /রিফান্ড সমন্বয়/);
  assert.match(joined, /কুরিয়ার চার্জ কর্তন/);
  assert.match(joined, /নিট পরিশোধিত/);
  assert.doesNotMatch(joined, /সাপ্লায়ার|কনসাইনমেন্ট|QC চেকলিস্ট/);
});

test('Expanded RBAC policy enforces least privilege across customer governance actions', () => {
  const vendor = makeActor('vendor');
  const support = makeActor('customer_support');
  const finance = makeActor('finance_manager');
  const superAdmin = makeActor('super_admin');

  assert.equal(canExecuteWorkspaceAction(vendor, 'admin_update_customer_identity'), false);
  assert.equal(canExecuteWorkspaceAction(support, 'admin_update_customer_identity'), true);
  assert.equal(canExecuteWorkspaceAction(finance, 'admin_settle_return_refund'), true);
  assert.equal(canExecuteWorkspaceAction(superAdmin, 'admin_update_return_window_hours'), true);
});
