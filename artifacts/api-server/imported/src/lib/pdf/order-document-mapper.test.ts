import assert from 'node:assert/strict';
import test from 'node:test';
import type { CustomerSafeSlipPartDTO, InternalSlipPart3DTO } from '../admin/phase4b-service';
import { DEFAULT_PDF_DESIGN } from './design';
import { buildCourierTrackingQr } from './invoice-page1';
import {
  Page2RequiresSuperAdminError,
  courierProviderLabelBn,
  mapSlipToPage1Input,
  mapSlipToPage2Input,
} from './order-document-mapper';

const slip = (): CustomerSafeSlipPartDTO => ({
  orderNo: 'ORD-261208-0014',
  createdAt: '2026-12-08T10:15:00.000Z',
  senderBrandNameBn: 'পঞ্চবিন্দু',
  senderBrandNameEn: 'Panchabindu',
  senderSupportPhone: '01711002233',
  senderAddressBn: 'ধানমন্ডি, ঢাকা',
  senderPostCode: '1205',
  customerName: 'মোঃ রফিকুল ইসলাম',
  customerPhone: '01712345678',
  customerAlternatePhone: '01812345678',
  customerEmail: 'rafiq@example.com',
  customerMobileCarrier: 'Grameenphone',
  customerTypeBn: 'রিপিট',
  divisionNameBn: 'ঢাকা',
  districtNameBn: 'ঢাকা',
  upazilaNameBn: 'ধানমন্ডি',
  streetAddress: 'বাড়ি ১২, রোড ৫',
  landmark: 'মসজিদের পাশে',
  postCode: '1205',
  postOffice: 'ধানমন্ডি টিএসও',
  recipientCity: 'ঢাকা',
  recipientZone: 'ধানমন্ডি',
  recipientArea: 'লেক সার্কাস',
  totalWeightGrams: 1500,
  specialInstruction: 'কল করে ডেলিভারি দিন',
  courierProvider: 'steadfast',
  consignmentId: 'CNS-1',
  trackingCode: 'TRK-1',
  trackingUrl: '/order-tracking/trk_0123456789abcdef0123456789abcdef',
  paymentMethod: 'cod',
  paymentStatus: 'unpaid',
  subtotalPoisha: 200000,
  discountPoisha: 15000,
  productDiscountPoisha: 10000,
  couponDiscountPoisha: 5000,
  deliveryChargePoisha: 8000,
  additionalChargePoisha: 2000,
  totalPayablePoisha: 195000,
  advancePaidPoisha: 50000,
  codCollectablePoisha: 145000,
  promoCode: 'EID10',
  items: [
    {
      productNameBn: 'খাঁটি মধু',
      variantTitleBn: '৫০০ গ্রাম',
      publicSku: 'PB-HONEY-500',
      imageUrl: '',
      quantity: 2,
      unitSalePricePoisha: 65000,
      lineSubtotalPoisha: 130000,
    },
  ],
});

const internal = (): InternalSlipPart3DTO => ({
  orderNo: 'ORD-261208-0014',
  createdAt: '2026-12-08T10:15:00.000Z',
  orderStatus: 'processing',
  courierProvider: 'steadfast',
  printCount: 1,
  isReprintWarning: false,
  escrowHoldDays: 7,
  estimatedMaturityDaysLabelBn: 'ডেলিভারির ৭ দিন পর উত্তোলনযোগ্য',
  internalStaffNote: '',
  checklistItemsBn: ['কোয়ালিটি চেক'],
  lines: [
    {
      vendorCode: 'VND-01',
      vendorBusinessName: 'রূপগঞ্জ উইভার্স',
      vendorId: 'ven-1',
      internalVendorSku: 'RGW-1',
      publicSku: 'PB-HONEY-500',
      productNameBn: 'খাঁটি মধু',
      variantTitleBn: '৫০০ গ্রাম',
      quantity: 2,
      snapSupplierCostPoisha: 40000,
      snapSupplierPayablePoisha: 50000,
      lineSupplierCostTotalPoisha: 80000,
      linePlatformMarginTotalPoisha: 30000,
    },
  ],
  accountingSummary: {
    grossMerchandiseSubtotalPoisha: 200000,
    promoDiscountPoisha: 15000,
    customerDeliveryChargePoisha: 8000,
    estimatedActualCourierCostPoisha: 11000,
    deliverySubsidyPoisha: 3000,
    packagingMaterialCostPoisha: 1500,
    totalCustomerPayablePoisha: 195000,
    advancePaidPoisha: 50000,
    codCollectablePoisha: 145000,
    totalSupplierCostPoisha: 80000,
    totalSupplierProfitPoisha: 20000,
    totalSupplierPayableEscrowPoisha: 100000,
    grossPlatformMarginPoisha: 85000,
    estimatedVatOnMarginPoisha: 4250,
    netPlatformRetainedProfitPoisha: 59250,
    actualNetProfitPoisha: null,
    vendorSplitBreakdown: [],
  },
});

const page1Options = {
  design: DEFAULT_PDF_DESIGN,
  packagingChecklistBn: ['ইনভয়েস অন্তর্ভুক্ত'],
  footerNoteBn: 'ধন্যবাদ',
  trustedTrackingOrigin: 'https://panchabindu.com',
};

test('page 1 keeps every address part and the full payment breakdown', () => {
  const input = mapSlipToPage1Input(slip(), page1Options);
  assert.equal(input.address.divisionNameBn, 'ঢাকা');
  assert.equal(input.address.postOffice, 'ধানমন্ডি টিএসও');
  assert.equal(input.address.postCode, '1205');
  assert.equal(input.address.landmark, 'মসজিদের পাশে');
  assert.equal(input.totals.productDiscountPoisha, 10000);
  assert.equal(input.totals.couponDiscountPoisha, 5000);
  assert.equal(input.totals.additionalChargePoisha, 2000);
  assert.equal(input.payment.methodBn, 'ক্যাশ অন ডেলিভারি');
  assert.equal(input.payment.statusBn, 'বাকি');
});

test('page 1 never carries supplier cost or internal SKU keys', () => {
  const input = mapSlipToPage1Input(slip(), page1Options);
  const serialized = JSON.stringify(input);
  assert.equal(serialized.includes('snapSupplierCostPoisha'), false);
  assert.equal(serialized.includes('internalVendorSku'), false);
  assert.equal(serialized.includes('RGW-1'), false);
  assert.equal(serialized.includes('vendorCode'), false);
});

test('page 1 honours hidden optional fields but never drops the phone', () => {
  const design = {
    ...DEFAULT_PDF_DESIGN,
    showField: {
      ...DEFAULT_PDF_DESIGN.showField,
      customerAlternatePhone: false,
      customerEmail: false,
      itemSku: false,
    },
    showSection: { ...DEFAULT_PDF_DESIGN.showSection, notes: false },
  };
  const input = mapSlipToPage1Input(slip(), { ...page1Options, design });
  assert.equal(input.customer.alternatePhone, undefined);
  assert.equal(input.customer.email, undefined);
  assert.equal(input.customer.phone, '01712345678');
  assert.equal(input.notesBn, 'কল করে ডেলিভারি দিন');
  assert.equal(input.items[0]?.publicSku, 'PB-HONEY-500');
});

test('the courier label follows the selected provider, never another one', () => {
  assert.equal(courierProviderLabelBn('steadfast'), 'স্টেডফাস্ট');
  assert.equal(courierProviderLabelBn('pathao'), 'পাঠাও');
  assert.equal(
    courierProviderLabelBn('steadfast', {
      layout: {
        defaultPageSize: 'A4',
        theme: 'x',
        accentHex: '#216bdb',
        logoPosition: 'left',
        showItemThumbnails: true,
        showBusinessHeader: true,
        showCustomerInfo: true,
        showAddress: true,
        showItems: true,
        showTotals: true,
        showNotes: true,
        showPackaging: true,
        showSticker: true,
      },
      typography: { fontScale: 1, boldHeadings: true },
      fields: {},
      packaging: { checklistItemsBn: [], statusTransitionsBn: {} },
      courier: {
        steadfast: {
          provider: 'steadfast',
          labelBn: 'স্টেডফাস্ট এক্সপ্রেস',
          labelEn: 'Steadfast',
          serviceTypesBn: [],
          requiredFieldsBn: [],
          optionalFieldsBn: [],
          apiMode: 'none',
          credentialKeyNames: [],
          isActive: true,
          updatedAt: '',
          updatedByUsername: '',
        },
      },
      financial: {
        commissionBpDefault: 0,
        vatProvisionBp: 0,
        packagingCostPoishaDefault: 0,
        taxFormulaVersion: 'v1',
        netProfitFormulaVersion: 'v1',
        formulaLocked: true,
      },
      export: {
        singlePdf: true,
        bulkZip: true,
        customerCopy: true,
        adminFullCopy: true,
        reprint: true,
        fileNaming: 'pb_YYYYMMDD',
        expiryHours: 24,
      },
    }),
    'স্টেডফাস্ট এক্সপ্রেস',
  );
});

test('page 2 refuses every role except super admin', () => {
  for (const roleSlug of ['vendor', 'marketing_manager', 'packaging_manager']) {
    assert.throws(
      () => mapSlipToPage2Input(internal(), { roleSlug, checklistItemsBn: [] }),
      Page2RequiresSuperAdminError,
    );
  }
  assert.throws(
    () => mapSlipToPage2Input(null, { roleSlug: 'super_admin', checklistItemsBn: [] }),
    Page2RequiresSuperAdminError,
  );
});

test('page 2 maps supplier lines and keeps estimated and actual profit apart', () => {
  const input = mapSlipToPage2Input(internal(), {
    roleSlug: 'super_admin',
    checklistItemsBn: ['কোয়ালিটি চেক'],
  });
  assert.equal(input.lines.length, 1);
  assert.equal(input.lines[0]?.vendorCode, 'VND-01');
  assert.equal(input.lines[0]?.lineSupplierCostTotalPoisha, 80000);
  assert.equal(input.accountingSummary?.netPlatformRetainedProfitPoisha, 59250);
  assert.equal(input.accountingSummary?.actualNetProfitPoisha, null);
  assert.equal(input.accountingSummary?.estimatedActualCourierCostPoisha, 11000);
});

test('page 2 carries activity, transaction, settlement and sign-off facts', () => {
  const input = mapSlipToPage2Input(internal(), {
    roleSlug: 'super_admin',
    checklistItemsBn: [],
    packagingStatusBn: 'প্যাকড',
    holdingPolicyBn: '৭ দিনের রিটার্ন-যাচাই হোল্ড',
    activityLog: [
      {
        actionCode: 'ORDER_SLIP_PRINTED',
        summaryBn: 'প্রিন্ট অনুরোধ',
        actorUsername: 'admin',
        createdAt: '2026-12-08T10:20:00.000Z',
      },
    ],
    transactionInfo: { trxId: 'TRX-1', gateway: 'bkash_manual', verifiedBy: 'admin' },
    courierSettlement: { expectedCodPoisha: 145000, remittedPoisha: 136000, shortPaymentPoisha: 0 },
    qcSignoffs: { packingOfficer: 'packer1', qcReviewer: 'qc1', financialReviewer: 'fin1' },
  });
  assert.equal(input.packagingStatusBn, 'প্যাকড');
  assert.equal(input.activityLog?.length, 1);
  assert.equal(input.transactionInfo?.trxId, 'TRX-1');
  assert.equal(input.courierSettlement?.remittedPoisha, 136000);
  assert.equal(input.qcSignoffs?.financialReviewer, 'fin1');
  assert.equal(input.holdingPolicyBn, '৭ দিনের রিটার্ন-যাচাই হোল্ড');
});

test('courier tracking QR uses the admin template and rejects unsafe input', () => {
  assert.equal(
    buildCourierTrackingQr('https://track.example.com/?id={tracking}', 'TRK-123'),
    'https://track.example.com/?id=TRK-123',
  );
  assert.equal(buildCourierTrackingQr('http://track.example.com/?id={tracking}', 'TRK-123'), null);
  assert.equal(buildCourierTrackingQr('https://track.example.com/?id={tracking}', 'bad code'), null);
  assert.equal(buildCourierTrackingQr('https://track.example.com/no-placeholder', 'TRK-1'), null);
  assert.equal(buildCourierTrackingQr(undefined, 'TRK-1'), null);
});

test('customer instructions remain on the invoice even when optional notes are hidden', () => {
  const design = { ...DEFAULT_PDF_DESIGN, showSection: { ...DEFAULT_PDF_DESIGN.showSection, notes: false } };
  const mapped = mapSlipToPage1Input(slip(), { design, packagingChecklistBn: [], footerNoteBn: '', trustedTrackingOrigin: '' });
  assert.equal(mapped.notesBn, 'কল করে ডেলিভারি দিন');
});

test('internal order date uses the customer order timestamp, never the print time, when missing', () => {
  const missing = { ...internal(), createdAt: undefined };
  const mapped = mapSlipToPage2Input(missing, { roleSlug: 'super_admin', checklistItemsBn: [], orderCreatedAt: '2026-12-08T20:30:00Z' });
  assert.equal(mapped.createdAtIso, '2026-12-08T20:30:00Z');
  assert.equal(mapSlipToPage2Input(missing, { roleSlug: 'super_admin', checklistItemsBn: [] }).createdAtIso, '');
});


test('payment reference is customer-visible while review notes stay on internal page', () => {
  const customer = { ...slip(), paymentReference: 'SYNTHETIC-REFERENCE' };
  const page1 = mapSlipToPage1Input(customer, { design: DEFAULT_PDF_DESIGN, packagingChecklistBn: [], footerNoteBn: '', trustedTrackingOrigin: 'https://example.test' });
  assert.equal(page1.payment.reference, 'SYNTHETIC-REFERENCE');
  assert.doesNotMatch(JSON.stringify(page1), /PRIVATE-REVIEW-NOTE/);
  const page2 = mapSlipToPage2Input({ ...internal(), paymentSubmissions: [{ trxId: 'SYNTHETIC-REFERENCE', amountPoisha: 1000, status: 'pending_verification', reviewNote: 'PRIVATE-REVIEW-NOTE' }] }, { roleSlug: 'super_admin', checklistItemsBn: [] });
  assert.equal(page2.paymentSubmissions?.[0]?.reviewNote, 'PRIVATE-REVIEW-NOTE');
  assert.throws(() => mapSlipToPage2Input(internal(), { roleSlug: 'packaging_manager', checklistItemsBn: [] }), Page2RequiresSuperAdminError);
});

test('mapper formats raw enums into clean labels, detects fragile honey/glass items, and forwards new accounting fields', () => {
  const base = slip();
  const page1 = mapSlipToPage1Input(
    {
      ...base,
      paymentStatus: 'partial_verified',
      courierProvider: 'bd_post',
      bdPostServiceType: 'VPP_PARCEL',
      orderSource: 'PHONE_CALL',
    },
    page1Options,
  );
  assert.equal(page1.payment.statusBn, 'আংশিক পরিশোধিত');
  assert.equal(page1.courier.providerBn, 'বাংলাদেশ পোস্ট');
  assert.equal(page1.courier.bdPostServiceType, 'VPP Parcel');
  assert.equal(page1.isFragileOrLiquid, true);

  const page2 = mapSlipToPage2Input(
    {
      ...internal(),
      accountingSummary: {
        ...internal().accountingSummary,
        discountBorneBy: 'vendor',
        estimatedCodFeePoisha: 1450,
        estimatedMfsFeePoisha: 925,
        netCashReconciliationPoisha: 56875,
      },
    },
    { roleSlug: 'super_admin', checklistItemsBn: [] },
  );
  assert.equal(page2.accountingSummary?.discountBorneBy, 'vendor');
  assert.equal(page2.accountingSummary?.estimatedCodFeePoisha, 1450);
  assert.equal(page2.accountingSummary?.estimatedMfsFeePoisha, 925);
  assert.equal(page2.accountingSummary?.netCashReconciliationPoisha, 56875);
});

