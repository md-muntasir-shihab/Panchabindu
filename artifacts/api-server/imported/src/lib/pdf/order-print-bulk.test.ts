import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { buildOrderPrintBulkPdf } from './order-print-bulk';

const tinyPage1 = {
  orderNo: 'PB-1',
  createdAtIso: '2026-12-08T10:15:00+06:00',
  branding: {
    brandNameBn: 'পঞ্চবিন্দু',
    brandNameEn: 'Panchabindu',
    supportPhone: '01711002233',
    senderAddressBn: 'ঢাকা',
    senderPostCode: '1205',
  },
  customer: { name: 'ক্রেতা', phone: '01700000000' },
  address: { districtNameBn: 'ঢাকা', upazilaNameBn: 'ধানমন্ডি', streetAddress: 'রোড ১', landmark: '' },
  totals: {
    subtotalPoisha: 10000,
    productDiscountPoisha: 0,
    couponDiscountPoisha: 0,
    deliveryChargePoisha: 0,
    additionalChargePoisha: 0,
    totalPayablePoisha: 10000,
    advancePaidPoisha: 0,
    codCollectablePoisha: 10000,
  },
  payment: { methodBn: 'COD', statusBn: 'অপেক্ষমান' },
  items: [{ nameBn: 'পণ্য', variantBn: '', publicSku: 'SKU', quantity: 1, unitPricePoisha: 10000, lineTotalPoisha: 10000 }],
  courier: { providerBn: 'স্টেডফাস্ট', consignmentId: 'C1', trackingCode: 'C1', trackingUrl: '', totalWeightGrams: 500 },
  packagingChecklistBn: [],
  footerNoteBn: 'ধন্যবাদ',
};

const page2 = (orderNo: string) => ({
  orderNo, createdAtIso: '2026-12-08T10:15:00+06:00', printCount: 0,
  isReprintWarning: false, escrowHoldDays: 0, estimatedMaturityDaysLabelBn: '',
  checklistItemsBn: [], lines: [], branding: { brandNameBn: 'পঞ্চবিন্দু' },
});

test('buildOrderPrintBulkPdf merges every order into one named PDF', async () => {
  const result = await buildOrderPrintBulkPdf({
    batchDate: '20261208',
    batchNumber: 1,
    orders: [
      { orderNo: 'PB-1', document: { page1: tinyPage1, page2: page2('PB-1') } },
      { orderNo: 'PB-2', document: { page1: { ...tinyPage1, orderNo: 'PB-2' }, page2: page2('PB-2') } },
    ],
  });
  assert.equal(result.pdfFileName, 'PB_ORDERS_20261208_BATCH-001.pdf');
  assert.deepEqual(result.pdfFileNames, [
    'PB_20261208_ORDER-PB-1_FULL.pdf',
    'PB_20261208_ORDER-PB-2_FULL.pdf',
  ]);
  assert.equal(String.fromCharCode(...result.pdfBytes.subarray(0, 4)), '%PDF');
  assert.ok(result.pdfBytes.length > 1000);
  // Every rendered order keeps all of its pages in the single file.
  const merged = await PDFDocument.load(result.pdfBytes);
  let expectedPages = 0;
  for (const entry of result.generated) {
    const single = await PDFDocument.load(entry.bytes);
    assert.ok(single.getPageCount() >= 1);
    expectedPages += single.getPageCount();
  }
  assert.equal(merged.getPageCount(), expectedPages);
  assert.equal(result.generated.length, 2);
  assert.match(result.generated[0].fileName, /^PB_\d{8}_ORDER-PB-1_FULL\.pdf$/);
});

test('a customer-copy batch keeps one page per order and no internal page', async () => {
  const result = await buildOrderPrintBulkPdf({
    batchDate: '20261208',
    copy: 'customer',
    orders: [
      { orderNo: 'PB-1', document: { page1: tinyPage1, page2: page2('PB-1') } },
      { orderNo: 'PB-2', document: { page1: { ...tinyPage1, orderNo: 'PB-2' }, page2: page2('PB-2') } },
    ],
  });
  const merged = await PDFDocument.load(result.pdfBytes);
  let expectedPages = 0;
  for (const entry of result.generated) {
    expectedPages += (await PDFDocument.load(entry.bytes)).getPageCount();
  }
  assert.equal(merged.getPageCount(), expectedPages);
  assert.equal(result.includedPage2, false);
});

test('bulk refuses mismatched, duplicate, incomplete and unsafe entries without losing valid PDFs', async () => {
  const result = await buildOrderPrintBulkPdf({
    batchDate: '20261208',
    orders: [
      { orderNo: 'PB-1', document: { page1: tinyPage1, page2: page2('PB-1') } },
      { orderNo: 'pb-1', document: { page1: { ...tinyPage1, orderNo: 'pb-1' }, page2: page2('pb-1') } },
      { orderNo: 'PB-2', document: { page1: tinyPage1, page2: page2('PB-2') } },
      { orderNo: 'PB-3', document: { page1: { ...tinyPage1, orderNo: 'PB-3' } } },
      { orderNo: '../escape', document: { page1: tinyPage1, page2: page2('../escape') } },
    ],
  });
  assert.deepEqual(result.pdfFileNames, ['PB_20261208_ORDER-PB-1_FULL.pdf']);
  assert.equal(result.failures.length, 4);
  const merged = await PDFDocument.load(result.pdfBytes);
  const single = await PDFDocument.load(result.generated[0].bytes);
  assert.equal(merged.getPageCount(), single.getPageCount());
});

test('bulk rejects invalid date, batch and oversized requests', async () => {
  await assert.rejects(buildOrderPrintBulkPdf({ batchDate: '20260230', orders: [] }));
  await assert.rejects(buildOrderPrintBulkPdf({ batchDate: '20261208', batchNumber: 0, orders: [] }));
  await assert.rejects(buildOrderPrintBulkPdf({ batchDate: '20261208', orders: Array(51).fill({}) }));
});

test('strict full batch reports rather than emits an order that exceeds two pages', async () => {
  const result = await buildOrderPrintBulkPdf({
    batchDate: '20261208', separateOnly: true, requireExactlyTwoPages: true,
    orders: [{
      orderNo: 'PB-1',
      document: {
        page1: tinyPage1,
        page2: { ...page2('PB-1'), checklistItemsBn: Array.from({ length: 180 }, (_, index) => `QC ${index} ` + 'দীর্ঘ যাচাই নির্দেশনা '.repeat(5)) },
      },
    }],
  });
  assert.equal(result.generated.length, 0);
  assert.equal(result.failures.length, 1);
  assert.match(result.failures[0]!.error, /PRINT_LAYOUT_OVERFLOW.*exactly 2 A4 pages/i);
});

test('an oversized sticker fails only that order rather than printing overlapping data', async () => {
  const result = await buildOrderPrintBulkPdf({
    batchDate: '20261208', separateOnly: true,
    orders: [
      { orderNo: 'PB-1', document: { page1: { ...tinyPage1, address: { ...tinyPage1.address, streetAddress: 'LONGADDRESS'.repeat(300) } }, page2: page2('PB-1') } },
      { orderNo: 'PB-2', document: { page1: { ...tinyPage1, orderNo: 'PB-2' }, page2: page2('PB-2') } },
    ],
  });
  assert.deepEqual(result.generated.map((entry) => entry.orderNo), ['PB-2']);
  assert.equal(result.failures.length, 1);
  assert.equal(result.failures[0]?.orderNo, 'PB-1');
  assert.match(result.failures[0]!.error, /sticker fields are too long/i);
  assert.equal(result.pdfBytes.length, 0);
});
