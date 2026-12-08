import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import { buildOrderPrintBulkZip } from './order-print-bulk';
import { baseInput } from './invoice-page1.test';

// Reuse a minimal page1 input by re-importing the test module's factory is not possible (not exported).
// Build a tiny input inline instead.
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

test('buildOrderPrintBulkZip creates a valid archive with named PDFs', async () => {
  const result = await buildOrderPrintBulkZip({
    batchDate: '20261208',
    batchNumber: 1,
    orders: [
      { orderNo: 'PB-1', document: { page1: tinyPage1 as any } },
      { orderNo: 'PB-2', document: { page1: { ...tinyPage1, orderNo: 'PB-2' } as any } },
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
