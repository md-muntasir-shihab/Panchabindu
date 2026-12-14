import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { pdfBatchOrderNos, selectedVisibleOrders } from './print-queue';
import { CourierManifestDocument } from './courier-manifest';
import { PrintableSlipsDocument } from './print-engine-panel';
import { OrderOperationsSummary } from './order-operations-summary';
import type { OrderPrintSlipBundle } from '@/lib/admin/phase4b-service';
import { buildCourierBulkExportBundle } from '@/lib/courier/bulk-csv-exporter';

(globalThis as unknown as { React: typeof React }).React = React;

test('PDF selection equals the visible preview in its displayed sort order', () => {
  const visible = [{ orderNo: 'B' }, { orderNo: 'A' }];
  const selected = selectedVisibleOrders(visible, ['HIDDEN', 'A', 'B']);
  assert.deepEqual(pdfBatchOrderNos(selected), ['B', 'A']);
  assert.deepEqual(selectedVisibleOrders(visible, []), []);
});

test('PDF batch rejects 51 orders rather than silently dropping an order', () => {
  assert.equal(pdfBatchOrderNos(Array.from({ length: 50 }, (_, i) => ({ orderNo: `${i}` }))).length, 50);
  assert.throws(() => pdfBatchOrderNos(Array.from({ length: 51 }, (_, i) => ({ orderNo: `${i}` }))), RangeError);
});

const bundle = buildCourierBulkExportBundle({
  format: 'pathao',
  orderLines: [],
  orders: [{
    id: 'fixture-order', orderNo: 'ORD-FIXTURE', customerName: 'Fixture recipient',
    customerPhone: '01711000000', districtId: 47, upazilaId: 365,
    streetAddress: 'Fixture street, house 123', status: 'confirmed', courierProvider: 'pathao',
    codCollectablePoisha: 123400, createdAt: '2026-12-12T10:00:00Z',
    recipientCity: 'Dhaka', recipientZone: 'Uttara', specialInstruction: 'Call before delivery',
    items: [{ productId: 'P', variantId: 'V', quantity: 2 }],
  }],
  products: [{ productId: 'P', variants: [{ variantId: 'V', weightGrams: 750 }] }],
  siteSettings: { pathaoDefaultStoreName: 'Fixture merchant' }, forceExportFlagged: true,
});

test('courier weight uses SKU quantity and manifest prints only allowlisted courier fields', () => {
  assert.equal(bundle.previewRows[0]?.editSeed.totalWeightGrams, 1500);
  const rows = bundle.previewRows.map((row) => ({ ...row, internalStaffNote: 'PRIVATE-NOTE', supplierCostPoisha: 999999 }));
  const html = renderToStaticMarkup(React.createElement(CourierManifestDocument, {
    rows, locale: 'en', brandName: 'Fixture merchant', format: 'pathao',
  }));
  assert.match(html, /Courier handover manifest/);
  assert.match(html, /ORD-FIXTURE/);
  assert.match(html, /Call before delivery/);
  assert.doesNotMatch(html, /PRIVATE-NOTE|999999|supplierCost/);
});

test('manifest paginates explicitly and keeps every order exactly once', () => {
  const rows = Array.from({ length: 17 }, (_, i) => ({ ...bundle.previewRows[0]!, orderNo: `ORD-PAGE-${i}-END` }));
  const html = renderToStaticMarkup(React.createElement(CourierManifestDocument, {
    rows, locale: 'en', brandName: 'Fixture merchant', format: 'pathao',
  }));
  assert.equal((html.match(/class="print-a4-sheet/g) ?? []).length, 3);
  for (const row of rows) assert.equal(html.split(row.orderNo).length - 1, 1);
});

test('invoice and detachable sticker each carry the complete de-duplicated address', () => {
  const fullAddress = 'House 11, Dhakkamara, Panchagarh Sadar UPO, 5000';
  const slip = {
    orderNo: 'ORD-ADDRESS-1', printCount: 0, printEvents: [],
    customerAndCourierPart: {
      orderNo: 'ORD-ADDRESS-1', createdAt: '2026-12-12T10:00:00Z',
      customerName: 'Test recipient', customerPhone: '01711000000',
      streetAddress: fullAddress, recipientArea: 'Dhakkamara',
      upazilaNameBn: 'Panchagarh Sadar', districtNameBn: 'Panchagarh',
      divisionNameBn: 'Rangpur', postOffice: 'Panchagarh Sadar UPO', postCode: '5000',
      recipientCity: 'Panchagarh', recipientZone: 'Panchagarh Sadar', landmark: 'Station Road',
      courierProvider: 'pathao', consignmentId: 'PATHAO-123', trackingCode: 'PATHAO-123', trackingUrl: '',
      totalWeightGrams: 1650, senderBrandNameBn: 'বিশেষ প্রেরক', senderBrandNameEn: 'Special Sender', senderSupportPhone: '01719990000', senderAddressBn: 'Dhaka', senderPostCode: '1205',
      specialInstruction: 'Call before delivery', paymentMethod: 'cod', paymentStatus: 'pending',
      paymentReference: null, items: [], subtotalPoisha: 100000, discountPoisha: 0,
      deliveryChargePoisha: 0, totalPayablePoisha: 100000, advancePaidPoisha: 0,
      codCollectablePoisha: 100000,
    },
    internalPart3: null,
  } as unknown as OrderPrintSlipBundle;
  const html = renderToStaticMarkup(React.createElement(PrintableSlipsDocument, {
    slips: [slip], visibleParts: [true, true, false],
    printConfig: {
      defaultMode: 'a4_3part', part1TitleBn: 'গ্রাহক কপি', part1TitleEn: 'Customer Invoice',
      part2TitleBn: 'কুরিয়ার স্টিকার', part2TitleEn: 'Courier Box Sticker',
      part3TitleBn: 'অভ্যন্তরীণ কপি', part3TitleEn: 'Internal Copy',
      part1HeightMm: 98, part2HeightMm: 98, part3HeightMm: 98,
      checklistItemsBn: [], footerNoteBn: 'Thank you',
    },
    siteSettings: { brandNameBn: 'পঞ্চবিন্দু', brandNameEn: 'Panchabindu', supportPhone: '01713138570' } as never,
    locale: 'bn', isSuperAdmin: false, isVendor: false,
    containerRef: { current: null },
  }));

  assert.equal(html.split(fullAddress).length - 1, 2, 'each independently detachable copy needs the full address');
  assert.doesNotMatch(html, /পূর্ণ ঠিকানা পার্ট ২ স্টিকারে দেখুন/);
  assert.equal(html.split('Station Road').length - 1, 2, 'distinct landmark appears once on each copy');
  assert.doesNotMatch(html, /Pathao: Panchagarh → Panchagarh Sadar/, 'routing labels already in the full address must not print a second time');
  assert.match(html, /1\.65kg/, 'courier weight remains visible after redundant route text is removed');
  assert.match(html, /print-delivery-summary/);
  assert.match(html, /print-full-address/);
  assert.match(html, /বিশেষ প্রেরক/);
  assert.match(html, /01719990000/);
});

test('operations summary is admin-only and is outside customer/courier print content', () => {
  const slip = {
    orderNo: 'ORD-FIXTURE', printCount: 0, printEvents: [],
    customerAndCourierPart: { ...bundle.previewRows[0]!.editSeed, items: [],
      createdAt: '2026-12-12T10:00:00Z', subtotalPoisha: 123400, totalPayablePoisha: 123400,
      advancePaidPoisha: 0, codCollectablePoisha: 123400, courierProvider: 'pathao' },
    internalPart3: { internalStaffNote: 'PRIVATE-ADMIN-NOTE', lines: [], escrowHoldDays: 7 },
  } as unknown as OrderPrintSlipBundle;
  const render = (isSuperAdmin: boolean) => renderToStaticMarkup(React.createElement(OrderOperationsSummary, {
    slip, isSuperAdmin, locale: 'en',
  }));
  assert.match(render(true), /PRIVATE-ADMIN-NOTE/);
  assert.match(render(true), /A–Z order overview/);
  assert.doesNotMatch(render(false), /PRIVATE-ADMIN-NOTE|Internal finance|print-slips/);
});