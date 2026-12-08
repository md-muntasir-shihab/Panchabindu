import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import { buildOrderPrintBulkZip } from './order-print-bulk';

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

test('buildOrderPrintBulkZip creates a valid archive with named PDFs', async () => {
  const result = await buildOrderPrintBulkZip({
    batchDate: '20261208',
    batchNumber: 1,
    orders: [
      { orderNo: 'PB-1', document: { page1: tinyPage1, page2: page2('PB-1') } },
      { orderNo: 'PB-2', document: { page1: { ...tinyPage1, orderNo: 'PB-2' }, page2: page2('PB-2') } },
    ],
  });
  assert.equal(result.zipFileName, 'PB_ORDERS_20261208_BATCH-001.zip');
  assert.deepEqual(result.pdfFileNames, [
    'PB_20261208_ORDER-PB-1_FULL.pdf',
    'PB_20261208_ORDER-PB-2_FULL.pdf',
  ]);
  const zip = await JSZip.loadAsync(result.zipBytes);
  const files = Object.keys(zip.files);
  assert.equal(files.length, 2);
  const first = await zip.file('PB_20261208_ORDER-PB-1_FULL.pdf')!.async('uint8array');
  assert.ok(first.length > 1000);
});


test('bulk refuses mismatched, duplicate, incomplete and unsafe entries without losing valid PDFs', async () => {
  const result = await buildOrderPrintBulkZip({
    batchDate: '20261208',
    orders: [
      { orderNo: 'PB-1', document: { page1: tinyPage1, page2: page2('PB-1') } },
      { orderNo: 'pb-1', document: { page1: { ...tinyPage1, orderNo: 'pb-1' }, page2: page2('pb-1') } },
      { orderNo: 'PB-2', document: { page1: tinyPage1, page2: page2('PB-2') } },
      { orderNo: 'PB-3', document: { page1: { ...tinyPage1, orderNo: 'PB-3' } } },
      { orderNo: '../escape', document: { page1: tinyPage1, page2: page2('../escape') } },
    ],
  });
  assert.equal(result.pdfFileNames.length, 1);
  assert.equal(result.failures.length, 4);
  const zip = await JSZip.loadAsync(result.zipBytes);
  assert.deepEqual(Object.keys(zip.files), ['PB_20261208_ORDER-PB-1_FULL.pdf']);
});

test('bulk rejects invalid date, batch and oversized requests', async () => {
  await assert.rejects(buildOrderPrintBulkZip({ batchDate: '20260230', orders: [] }));
  await assert.rejects(buildOrderPrintBulkZip({ batchDate: '20261208', batchNumber: 0, orders: [] }));
  await assert.rejects(buildOrderPrintBulkZip({ batchDate: '20261208', orders: Array(51).fill({}) }));
});
