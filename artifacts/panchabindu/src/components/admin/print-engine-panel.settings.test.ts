import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  PrintEnginePanel,
  PrintableSlipsDocument,
  getDhakaOrderDate,
  retainAvailablePrintSelection,
  type PackagingRecordUI,
  type PdfDesignConfigDTO,
} from './print-engine-panel';

// Some child panels rely on the classic JSX runtime during SSR; expose React globally.
(globalThis as unknown as { React: typeof React }).React = React;

/**
 * Rendered-markup checks for the two admin surfaces added in this round: the PDF design
 * settings form (labels, custom fields, table/spacing, financial formula) and the packaging
 * workflow card. A real browser is not used here; the assertions pin the server-rendered DOM.
 */

const packaging: PackagingRecordUI = {
  orderNo: 'ORD-TEST-0001',
  status: 'processing',
  productCollected: true,
  quantityVerified: false,
  variantVerified: false,
  qualityChecked: false,
  accessoriesIncluded: false,
  customerNotesChecked: false,
  invoiceIncluded: false,
  packagingCompleted: false,
  finalInspection: false,
  updatedAt: '2026-12-09T10:00:00.000Z',
};

const printConfig = {
  layout: {},
  fields: {},
  checklistItemsBn: [],
  footerNoteBn: '',
  packaging: { checklistItemsBn: [], statusTransitionsBn: {} },
  courier: {},
  financial: {},
  export: {},
} as unknown as Parameters<typeof PrintEnginePanel>[0]['initialPrintConfig'];

const siteSettings = {} as Parameters<typeof PrintEnginePanel>[0]['siteSettings'];

function renderPanel(
  subTab: 'queue' | 'templates' | 'history',
  design?: PdfDesignConfigDTO,
): string {
  return renderToStaticMarkup(
    React.createElement(PrintEnginePanel, {
      locale: 'bn',
      isSuperAdmin: true,
      isVendor: false,
      availableOrderNos: ['ORD-TEST-0001'],
      initialPrintConfig: printConfig,
      initialPrintDesign: design,
      initialCourierConfigs: [],
      initialPackagingRecords: [packaging],
      siteSettings,
      onRefreshWorkspace: async () => {},
      initialSubTab: subTab,
    }),
  );
}

test('print queue omits explanatory copy cards and the A–Z overview without removing PDF actions', () => {
  const html = renderPanel('queue');
  assert.doesNotMatch(html, /What goes on each copy|Invoice and internal report PDF|A–Z order overview/);
  assert.match(html, /Download PDFs|PDF ডাউনলোড/);
  assert.match(html, /Download separate PDFs|আলাদা PDF ডাউনলোড করুন/);
  assert.match(html, /Print history|প্রিন্ট ইতিহাস/);
});

test('design tab renders label, table, spacing, VAT and custom-field controls', () => {
  const html = renderPanel('templates');
  assert.match(html, /PDF ডিজাইন/);
  assert.match(html, /সেকশন ও ফিল্ডের নাম/);
  assert.match(html, /টেবিল ও স্পেসিং/);
  assert.match(html, /ট্যাক্স প্রিভিউ হার/);
  assert.match(html, /কাস্টম ফিল্ড/);
  // Default label values are shown as editable input values.
  assert.match(html, /value="A\. অর্ডার ও গ্রাহক তথ্য"/);
  assert.match(html, /value="সর্বমোট প্রদেয়"/);
});

test('stored label overrides, table values and custom fields reach the rendered form', () => {
  const html = renderPanel('templates', {
    labels: { page2Accounting: 'কাস্টম হিসাব শিরোনাম' },
    customFields: [
      { key: 'gift', label: 'উপহার', value: 'হ্যাঁ', showOnPage1: true, showOnPage2: false },
    ],
    table: { borderWidthPt: 1.2, borderHex: '#334455', rowPaddingPt: 9 },
    spacing: { sectionGapPt: 11 },
    financial: { vatOnMarginBps: 750 },
  });
  assert.match(html, /value="কাস্টম হিসাব শিরোনাম"/);
  assert.match(html, /value="উপহার"/);
  assert.match(html, /value="হ্যাঁ"/);
  assert.match(html, /value="#334455"/);
  assert.match(html, /value="1\.2"/);
  assert.match(html, /value="9"/);
  assert.match(html, /value="7\.5"/);
});

test('print queue waits for loaded orders and omits the removed warehouse workflow', () => {
  const html = renderPanel('queue');
  assert.match(html, /আলাদা PDF ডাউনলোড করুন/);
  assert.doesNotMatch(html, /ORD-TEST-0001/);
  assert.doesNotMatch(html, /Warehouse Packing & Quality Checks|প্যাকেজিং ওয়ার্কফ্লো|প্যাকেজিং সেভ করুন/);
  // Progress rows only exist while a download runs; the aria-live region is conditional.
  assert.doesNotMatch(html, /অর্ডারভিত্তিক অগ্রগতি/);
});


test('order date uses Bangladesh time across midnight and rejects invalid dates', () => {
  assert.equal(getDhakaOrderDate('2026-12-08T17:59:59Z'), '2026-12-08');
  assert.equal(getDhakaOrderDate('2026-12-08T18:00:00Z'), '2026-12-09');
  assert.equal(getDhakaOrderDate('not a date'), '');
});

test('print queue exposes the Bangladesh order date filter', () => {
  const html = renderPanel('queue');
  assert.match(html, /type="date"/);
  assert.match(html, /বাংলাদেশ সময়/);
});


test('super admin history offers order-based archived PDF version search', () => {
  const html = renderPanel('history');
  assert.match(html, /অর্ডারভিত্তিক PDF সংস্করণ/);
  assert.match(html, /ইতিহাস খুঁজুন/);
});


test('two-page A4 markup shows Dhaka dates and restricts the internal page', () => {
  type Props = React.ComponentProps<typeof PrintableSlipsDocument>;
  const orderNo = 'ORD-SYNTHETIC-9988';
  const customer = { orderNo, createdAt: '2026-12-08T20:30:00Z', customerName: 'Example', customerPhone: '000', paymentReference: 'SYNTHETIC-REFERENCE', courierProvider: 'test', items: [], paymentMethod: 'cod', paymentStatus: 'unpaid', subtotalPoisha: 0, discountPoisha: 0, deliveryChargePoisha: 0, additionalChargePoisha: 0, advancePaidPoisha: 0, totalPayablePoisha: 0, codCollectablePoisha: 0 };
  const internal = { orderNo, lines: [], checklistItemsBn: [], printCount: 1, accountingSummary: { vendorSplitBreakdown: [], grossMerchandiseSubtotalPoisha: 0, promoDiscountPoisha: 0, customerDeliveryChargePoisha: 0, estimatedActualCourierCostPoisha: 0, packagingMaterialCostPoisha: 0, totalSupplierCostPoisha: 0, totalSupplierProfitPoisha: 0, totalSupplierPayableEscrowPoisha: 0, grossPlatformMarginPoisha: 0, estimatedVatOnMarginPoisha: 0, netPlatformRetainedProfitPoisha: 0, advancePaidPoisha: 0, codCollectablePoisha: 0 }, internalStaffNote: 'PRIVATE-SYNTHETIC-ONLY', paymentSubmissions: [{ trxId: 'SYNTHETIC-REFERENCE', amountPoisha: 1000, status: 'pending_verification', reviewNote: 'PRIVATE-REVIEW-NOTE' }] };
  const props = { slips: [{ orderNo, customerAndCourierPart: customer, internalPart3: internal }], visibleParts: [true, true, true], printConfig, siteSettings: { brandNameEn: 'Example Brand', supportPhone: '000' }, locale: 'en', isSuperAdmin: true, isVendor: false, containerRef: React.createRef<HTMLDivElement>() } as unknown as Props;
  const html = renderToStaticMarkup(React.createElement(PrintableSlipsDocument, props));
  assert.equal((html.match(/class="print-order-identity /g) ?? []).length, 3);
  assert.equal((html.match(/9 Dec 2026/g) ?? []).length, 3);
  assert.match(html, /PRIVATE-SYNTHETIC-ONLY/);
  const customerHtml = renderToStaticMarkup(React.createElement(PrintableSlipsDocument, { ...props, isSuperAdmin: false }));
  assert.equal((customerHtml.match(/class="print-order-identity /g) ?? []).length, 2);
  assert.doesNotMatch(customerHtml, /PRIVATE-SYNTHETIC-ONLY/);
  assert.equal((html.match(/class="print-a4-sheet /g) ?? []).length, 2);
  assert.ok(html.indexOf('print-customer-sheet') < html.indexOf('print-internal-sheet'));
  const [firstPage, secondPage] = html.split('print-internal-sheet');
  assert.match(firstPage!, /SYNTHETIC-REFERENCE/);
  assert.doesNotMatch(firstPage!, /PRIVATE-REVIEW-NOTE/);
  assert.match(secondPage!, /PRIVATE-REVIEW-NOTE/);
  assert.doesNotMatch(customerHtml, /PRIVATE-REVIEW-NOTE/);
  assert.match(firstPage!, /print-customer-part/);
  assert.match(firstPage!, /print-courier-part/);
  assert.doesNotMatch(firstPage!, /PRIVATE-SYNTHETIC-ONLY/);
  assert.match(secondPage!, /PRIVATE-SYNTHETIC-ONLY/);
  assert.equal((customerHtml.match(/class="print-a4-sheet /g) ?? []).length, 1);
  assert.doesNotMatch(html, /thermal|থার্মাল/i);
  const second = { ...props.slips[0]!, orderNo: 'ORD-SECOND', customerAndCourierPart: { ...props.slips[0]!.customerAndCourierPart, orderNo: 'ORD-SECOND' }, internalPart3: { ...props.slips[0]!.internalPart3!, orderNo: 'ORD-SECOND' } };
  const multi = renderToStaticMarkup(React.createElement(PrintableSlipsDocument, { ...props, slips: [props.slips[0]!, second] }));
  assert.deepEqual([...multi.matchAll(/print-(customer|internal)-sheet/g)].map((match) => match[1]), ['customer', 'internal', 'customer', 'internal']);
});


test('queue and settings do not offer thermal printing even with legacy stored mode', () => {
  const legacyConfig = { ...printConfig, defaultMode: 'thermal_4x6' } as typeof printConfig;
  for (const initialSubTab of ['queue', 'templates'] as const) {
    const html = renderToStaticMarkup(React.createElement(PrintEnginePanel, {
      locale: 'en', isSuperAdmin: true, isVendor: false, availableOrderNos: [], initialPrintConfig: legacyConfig,
      siteSettings, onRefreshWorkspace: async () => {}, initialSubTab,
    }));
    assert.doesNotMatch(html, /thermal|থার্মাল/i);
  }
});


test('print selection never silently expands to all orders when selected orders disappear', () => {
  assert.deepEqual(retainAvailablePrintSelection(['TEST-A'], ['TEST-B', 'TEST-C']), []);
  assert.deepEqual(retainAvailablePrintSelection(['TEST-A', 'TEST-B'], ['TEST-B', 'TEST-C']), ['TEST-B']);
  assert.deepEqual(retainAvailablePrintSelection([], ['TEST-B']), []);
});

test('print queue starts with zero orders selected by default (auto-select-all is OFF)', () => {
  const html = renderToStaticMarkup(
    React.createElement(PrintEnginePanel, {
      locale: 'bn',
      isSuperAdmin: true,
      isVendor: false,
      availableOrderNos: ['ORD-A', 'ORD-B', 'ORD-C'],
      initialPrintConfig: printConfig,
      siteSettings,
      onRefreshWorkspace: async () => {},
      initialSubTab: 'queue',
    }),
  );
  // Queue selection counter must show 0 selected, never 3 selected.
  assert.match(html, /০টি সিলেক্টেড/);
  assert.doesNotMatch(html, /৩টি সিলেক্টেড/);
});

test('template settings exposes site settings auto-sync, policies, parcel type, and section visibility toggles', () => {
  const html = renderPanel('templates');
  assert.match(html, /সাইট সেটিংস থেকে ব্র্যান্ড নাম, হেল্পলাইন ও প্রেরক ঠিকানা অটো-সিংক করুন/);
  assert.match(html, /রিটার্ন ও এক্সচেঞ্জ নীতিমালা/);
  assert.match(html, /ডিফল্ট পার্সেল ধরন/);
  assert.match(html, /৩-অংশের সেকশন দৃশ্যমানতা/);
});

test('redesigned 3-part document syncs support phone across Part 1 & Part 2 and renders all 10 Part 3 sections safely', () => {
  type Props = React.ComponentProps<typeof PrintableSlipsDocument>;
  const orderNo = 'PB-3PART-001';
  const customer = {
    orderNo,
    createdAt: '2026-12-15T10:00:00Z',
    customerName: 'আরিফুল ইসলাম',
    customerPhone: '01700001122',
    streetAddress: 'সিএন্ডবি মোড়, পুরাতন পঞ্চগড়',
    recipientArea: 'সি এন্ড বি মোড়, পুরাতন পঞ্চগড়, ধাক্কামারা',
    districtNameBn: 'পঞ্চগড়',
    divisionNameBn: 'রংপুর',
    postCode: '5000',
    paymentReference: 'TRX-SYNC-99',
    courierProvider: 'steadfast',
    courierServiceTypeBn: 'Steadfast Home Delivery',
    parcelTypeBn: 'Fragile Parcel',
    senderBrandNameBn: 'পঞ্চবিন্দু',
    senderSupportPhone: '01317138570',
    returnPolicyBn: '৭ দিনের মধ্যে রিটার্ন',
    supportInfoBn: 'সকাল ৯টা–রাত ১০টা সাপোর্ট',
    items: [
      {
        productNameBn: 'খাঁটি সরিষার তেল',
        variantTitleBn: '১ লিটার',
        publicSku: 'PB-OIL-1L',
        quantity: 2,
        unitSalePricePoisha: 40000,
        lineSubtotalPoisha: 80000,
      },
    ],
    paymentMethod: 'cod',
    paymentStatus: 'unpaid',
    subtotalPoisha: 80000,
    discountPoisha: 5000,
    deliveryChargePoisha: 12000,
    additionalChargePoisha: 0,
    advancePaidPoisha: 10000,
    totalPayablePoisha: 87000,
    codCollectablePoisha: 77000,
  };
  const internal = {
    orderNo,
    createdAt: '2026-12-15T10:00:00Z',
    printedAtIso: '2026-12-15T11:00:00Z',
    customerName: 'আরিফুল ইসলাম',
    customerPhone: '01700001122',
    orderSource: 'Website',
    callStatus: 'confirmed',
    callAttempts: 1,
    fraudRiskTierBn: 'নিরাপদ',
    addressQualityScore: 95,
    postCode: '5000',
    totalWeightGrams: 1200,
    printCount: 2,
    isReprintWarning: true,
    escrowHoldDays: 7,
    estimatedMaturityDaysLabelBn: 'ডেলিভারির ৭ দিন পর উত্তোলনযোগ্য',
    checklistItemsBn: [
      'পণ্যের রং, সাইজ ও কোয়ালিটি যাচাই',
      'বাবল র‍্যাপ ও ওয়াটারপ্রুফ পলি সংযুক্ত',
      'পণ্যের পরিমাণ যাচাই',
      'পণ্য সঠিকভাবে প্যাকিং',
      'পণ্য ও অর্ডারের তথ্য মিলিয়ে দেখা',
    ],
    qcConfirmation: {
      warehouseStaff: 'রহিম',
      supplierConfirmed: true,
      packingStaff: 'করিম',
      qcCheckedBy: 'জামাল',
      internalRemarks: 'QC PASSED',
    },
    lines: [
      {
        lineNo: 1,
        vendorCode: 'VND-A1',
        vendorBusinessName: 'নর্থ বেঙ্গল এগ্রো',
        vendorContactPhone: '01800009988',
        internalVendorSku: 'SUP-OIL-01',
        publicSku: 'PB-OIL-1L',
        productNameBn: 'খাঁটি সরিষার তেল',
        variantTitleBn: '১ লিটার',
        quantity: 2,
        weightGrams: 1200,
        unitSalePricePoisha: 40000,
        lineSaleSubtotalPoisha: 80000,
        snapSupplierCostPoisha: 25000,
        lineSupplierCostTotalPoisha: 50000,
        snapSupplierProfitPoisha: 5000,
        lineSupplierProfitTotalPoisha: 10000,
        snapSupplierPayablePoisha: 30000,
        lineSupplierPayableTotalPoisha: 60000,
        commissionBp: 2500,
        linePlatformMarginTotalPoisha: 20000,
        allocatedPromoDiscountPoisha: 5000,
        lineNetPlatformMarginPoisha: 15000,
      },
    ],
    accountingSummary: {
      grossMerchandiseSubtotalPoisha: 80000,
      promoDiscountPoisha: 5000,
      customerDeliveryChargePoisha: 12000,
      estimatedActualCourierCostPoisha: 14000,
      deliverySubsidyPoisha: 2000,
      packagingMaterialCostPoisha: 1500,
      totalCustomerPayablePoisha: 87000,
      advancePaidPoisha: 10000,
      codCollectablePoisha: 77000,
      totalSupplierCostPoisha: 50000,
      totalSupplierProfitPoisha: 10000,
      totalSupplierPayableEscrowPoisha: 60000,
      grossPlatformMarginPoisha: 20000,
      estimatedVatOnMarginPoisha: 1000,
      netPlatformRetainedProfitPoisha: 10500,
      vendorSplitBreakdown: [
        {
          vendorCode: 'VND-A1',
          vendorNameBn: 'নর্থ বেঙ্গল এগ্রো',
          vendorContactPhone: '01800009988',
          productLotSummary: 'খাঁটি সরিষার তেল ×২',
          itemsCount: 1,
          totalUnits: 2,
          supplierCostPoisha: 50000,
          supplierProfitPoisha: 10000,
          supplierPayablePoisha: 60000,
          platformMarginPoisha: 20000,
        },
        {
          vendorCode: 'VND-B2',
          vendorNameBn: 'সুন্দরবন ফার্মস',
          vendorContactPhone: '01900007766',
          productLotSummary: 'মধু ×১',
          itemsCount: 1,
          totalUnits: 1,
          supplierCostPoisha: 20000,
          supplierProfitPoisha: 4000,
          supplierPayablePoisha: 24000,
          platformMarginPoisha: 8000,
        },
      ],
    },
    paymentSubmissions: [
      {
        trxId: 'TRX-SYNC-99',
        provider: 'bkash',
        amountPoisha: 10000,
        status: 'approved',
        reviewedByUsername: 'superadmin',
        reviewNote: 'VERIFIED-INTERNAL-ONLY',
      },
    ],
  };

  const fullConfig = {
    ...printConfig,
    showCourierDeliveryCharge: true,
    showPart1Policies: true,
    showPart2ParcelType: true,
    showPart3PaymentSubmissions: true,
    showPart3ProfitFormula: true,
    showPart3QcChecklist: true,
    showPart3Confirmation: true,
  };

  const props = {
    slips: [{ orderNo, customerAndCourierPart: customer, internalPart3: internal }],
    visibleParts: [true, true, true],
    printConfig: fullConfig,
    siteSettings: { brandNameBn: 'পঞ্চবিন্দু', brandNameEn: 'Panchabindu', supportPhone: '01317138570' },
    locale: 'bn',
    isSuperAdmin: true,
    isVendor: false,
    containerRef: React.createRef<HTMLDivElement>(),
  } as unknown as Props;

  const html = renderToStaticMarkup(React.createElement(PrintableSlipsDocument, props));
  const [page1, page2] = html.split('print-internal-sheet');

  // Support phone synced identically on Part 1 & Part 2, and zero vendor/cost leak on Page 1.
  assert.ok((page1!.match(/01317138570/g) ?? []).length >= 2, 'Part 1 and Part 2 must both display the synced support phone');
  assert.match(page1!, /৭ দিনের মধ্যে রিটার্ন/);
  assert.match(page1!, /Fragile Parcel/);
  assert.doesNotMatch(page1!, /VND-A1|SUP-OIL-01|নর্থ বেঙ্গল এগ্রো|VERIFIED-INTERNAL-ONLY/);

  // Part 3 includes multi-supplier split, profit formula, 5 QC checks, confirmation, and minimal footer strip.
  assert.match(page2!, /VND-A1/);
  assert.match(page2!, /VND-B2/);
  assert.match(page2!, /ডিসকাউন্ট বহনকারী/);
  assert.match(page2!, /নেট ক্যাশ সমন্বয়:/);
  assert.match(page2!, /পেআউট:/);
  assert.match(page2!, /রিলিজ:/);
  assert.match(page2!, /০১\. গ্রাহক ও অর্ডার রাউটিং/);
  assert.match(page2!, /০২\. সাপ্লায়ার ও পণ্যের হিসাব/);
  assert.match(page2!, /০৩\. সাপ্লায়ার প্রদেয় বিভাজন/);
  assert.match(page2!, /০৪\. অর্ডার লাভ ও লেজার সারাংশ/);
  assert.match(page2!, /০৫\. পেমেন্ট জমা ও যাচাই/);
  assert.match(page2!, /০৬\. গুদাম কোয়ালিটি কন্ট্রোল/);
  assert.match(page2!, /বাবল র‍্যাপ ও ওয়াটারপ্রুফ পলি সংযুক্ত/);
  assert.match(page2!, /০৬\. গুদাম ও সাপ্লায়ার কনফার্মেশন/);
  assert.match(page2!, /অভ্যন্তরীণ গুদাম ও অ্যাকাউন্টস কপি/);
  assert.match(page2!, /VERIFIED-INTERNAL-ONLY/);
  // Review notes must not redundantly append "· Ref: ..." when TrxID is already in column 1.
  assert.doesNotMatch(page2!, /VERIFIED-INTERNAL-ONLY\s*·\s*Ref:/);
  // Part 3 internal preview must display fixed Taka commission only, never percentage bp.
  assert.doesNotMatch(page2!, /25\.0%/);
});
