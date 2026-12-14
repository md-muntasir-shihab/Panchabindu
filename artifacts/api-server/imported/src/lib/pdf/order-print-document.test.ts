import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { buildOrderPrintDocumentPdf } from './order-print-document';

const invoice = () => ({
  orderNo: 'PB-1', createdAtIso: '2026-12-08T10:15:00+06:00',
  branding: { brandNameBn: 'পঞ্চবিন্দু', brandNameEn: 'Panchabindu', supportPhone: '', senderAddressBn: '', senderPostCode: '' },
  customer: { name: 'ক্রেতা', phone: '01700000000' },
  address: { districtNameBn: 'ঢাকা', upazilaNameBn: 'ধানমন্ডি', streetAddress: 'রোড ১', landmark: '' },
  totals: { subtotalPoisha: 10000, productDiscountPoisha: 0, couponDiscountPoisha: 0, deliveryChargePoisha: 0,
    additionalChargePoisha: 0, totalPayablePoisha: 10000, advancePaidPoisha: 0, codCollectablePoisha: 10000 },
  payment: { methodBn: 'COD', statusBn: 'অপেক্ষমান' },
  items: [{ nameBn: 'পণ্য', variantBn: '', publicSku: 'SKU', quantity: 1, unitPricePoisha: 10000, lineTotalPoisha: 10000 }],
  courier: { providerBn: 'স্টেডফাস্ট', consignmentId: '', trackingCode: '', trackingUrl: '', totalWeightGrams: 500 },
  packagingChecklistBn: [], footerNoteBn: '',
});
const internal = (orderNo: string) => ({
  orderNo, createdAtIso: '2026-12-08T10:15:00+06:00', printCount: 0, isReprintWarning: false,
  escrowHoldDays: 0, estimatedMaturityDaysLabelBn: '', checklistItemsBn: [], lines: [], branding: { brandNameBn: 'PB' },
});

test('single-order document refuses to combine data for different orders', async () => {
  await assert.rejects(buildOrderPrintDocumentPdf({ page1: invoice(), page2: internal('PB-2') }), /same order/);
  await assert.rejects(buildOrderPrintDocumentPdf({ page1: { ...invoice(), orderNo: ' ' } }), /same order/);
});

test('customer-only and matching internal documents are valid and distinct', async () => {
  const customer = await buildOrderPrintDocumentPdf({ page1: invoice() });
  const full = await buildOrderPrintDocumentPdf({ page1: invoice(), page2: internal('PB-1') });
  assert.equal((await PDFDocument.load(customer.bytes)).getPageCount(), customer.pageCount);
  assert.equal((await PDFDocument.load(full.bytes)).getPageCount(), full.pageCount);
  assert.equal(customer.pageCount, 1, 'a simple customer invoice fits one page');
  assert.ok(full.pageCount >= 2, 'a full invoice starts its confidential report on the next page');
  assert.equal(full.includedPage2, true);
});

test('customer-only rendering never reads extra internal or financial properties', async () => {
  const page1 = invoice();
  const denyRead = () => { throw new Error('internal data read during customer rendering'); };
  Object.defineProperty(page1, 'internalPart3', { get: denyRead });
  Object.defineProperty(page1.items[0]!, 'supplierCostPoisha', { get: denyRead });
  Object.defineProperty(page1.customer, 'internalStaffNote', { get: denyRead });
  const result = await buildOrderPrintDocumentPdf({ page1 });
  assert.ok(result.bytes.length > 1000);
});

test('dense invoices can continue before the internal report', async () => {
  const page1 = invoice();
  page1.customer.name = 'মোঃ আব্দুল্লাহ আল-মামুন হোসেন চৌধুরী (অত্যন্ত দীর্ঘ গ্রাহক নাম পরীক্ষা)';
  page1.address = {
    districtNameBn: 'ঢাকা',
    upazilaNameBn: 'ধানমন্ডি',
    streetAddress: 'ফ্ল্যাট ৭-বি, ১২/এ রোড নম্বর ২৭, বাড়ি ৯৮, ব্লক-সি, ধানমন্ডি আবাসিক এলাকা',
    landmark: 'বড় মসজিদের পাশে, সবুজ রঙের গেট, তৃতীয় তলা, লিফটের ডান পাশে',
  };
  page1.notesBn = 'বিকেল ৫টার পরে ডেলিভারি দিবেন। কল করে আসবেন। '.repeat(4);
  page1.footerNoteBn = 'ধন্যবাদ — পঞ্চবিন্দুতে কেনাকাটার জন্য। প্রোডাক্ট সমস্যায় ৭ দিনের মধ্যে রিটার্ন করুন। '.repeat(2);
  page1.totals = {
    subtotalPoisha: 2000000,
    productDiscountPoisha: 100000,
    couponDiscountPoisha: 50000,
    deliveryChargePoisha: 80000,
    additionalChargePoisha: 20000,
    totalPayablePoisha: 1950000,
    advancePaidPoisha: 500000,
    codCollectablePoisha: 1450000,
    promoCode: 'EID10',
  };
  page1.items = Array.from({ length: 8 }, (_, index) => ({
    nameBn: `অর্ডার আইটেম ${index + 1}: প্রিমিয়াম হ্যান্ডমেড সুতি পাঞ্জাবি (দীর্ঘ নাম পরীক্ষা)`,
    variantBn: `রঙ: গাঢ় নীল, সাইজ: XL (${index + 1})`,
    publicSku: `PB-WORST-${index + 1}`,
    quantity: 2,
    unitPricePoisha: 250000,
    lineTotalPoisha: 500000,
  }));

  // Reprint after a previous print, so the internal page carries the reprint warning.
  const reprintInternal = { ...internal('PB-1'), printCount: 3, isReprintWarning: true };

  const customer = await buildOrderPrintDocumentPdf({ page1, copy: 'customer' });
  assert.ok(customer.pageCount >= 1);
  assert.equal(customer.includedPage2, false);

  const full = await buildOrderPrintDocumentPdf({ page1, page2: reprintInternal, copy: 'full' });
  assert.ok(full.pageCount > customer.pageCount, 'the internal report follows all customer continuation pages');
  assert.equal(full.includedPage2, true);
  assert.equal((await PDFDocument.load(full.bytes)).getPageCount(), full.pageCount);
  const strict = await buildOrderPrintDocumentPdf(
    { page1, page2: reprintInternal, copy: 'full' },
    { requireExactlyTwoPages: true },
  );
  assert.equal(strict.pageCount, 2, 'dense but readable layout fits exactly two pages without dropping data');
  assert.equal((await PDFDocument.load(strict.bytes)).getPageCount(), 2);
});
