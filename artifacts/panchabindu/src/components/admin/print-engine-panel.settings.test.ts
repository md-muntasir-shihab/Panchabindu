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
  assert.match(html, /মার্জিনে VAT/);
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

test('queue waits for role-safe loaded slips before exposing packaging actions', () => {
  const html = renderPanel('queue');
  assert.match(html, /প্যাকেজিং ওয়ার্কফ্লো/);
  assert.match(html, /ORD-TEST-0001/);
  assert.match(html, /প্যাকেজিং সেভ করুন/);
  assert.match(html, /পণ্য সংগ্রহ/);
  assert.match(html, /আলাদা PDF ডাউনলোড করুন/);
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
