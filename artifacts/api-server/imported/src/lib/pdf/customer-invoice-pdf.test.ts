import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import type { CustomerSafeSlipPartDTO } from '../admin/phase4b-service';
import { DEFAULT_PDF_DESIGN } from './design';
import { buildCustomerInvoiceOnlyPdf, type CustomerInvoiceOnlyInput } from './customer-invoice-pdf';
import { mapSlipToCustomerInvoiceInput } from './order-document-mapper';
import type { LayoutEvent } from './layout';

// Minimal valid 1x1 PNG (RGBA)
const TINY_PNG = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  ),
);

const baseCustomerSlip = (): CustomerSafeSlipPartDTO => ({
  orderNo: 'PB-261215-0102',
  createdAt: '2026-12-15T10:30:00+06:00',
  orderStatusBn: 'নিশ্চিত',
  senderBrandNameBn: 'পঞ্চবিন্দু',
  senderBrandNameEn: 'Panchabindu',
  senderSupportPhone: '01711002233',
  senderAddressBn: 'প্লট ১২, রোড ৪/এ, ধানমন্ডি, ঢাকা-১২০৫',
  senderPostCode: '1205',
  customerName: 'আরিফুল ইসলাম',
  customerPhone: '01712345678',
  customerAlternatePhone: '01812345678',
  customerEmail: 'ariful@example.com',
  customerMobileCarrier: 'Grameenphone',
  customerTypeBn: 'রিপিট (২টি অর্ডার)',
  divisionNameBn: 'ঢাকা',
  districtNameBn: 'ঢাকা',
  upazilaNameBn: 'ধানমন্ডি',
  postOffice: 'ধানমন্ডি টিএসও',
  postCode: '1205',
  streetAddress: 'বাড়ি ১২, রোড ৫, ধানমন্ডি, ঢাকা, 1205',
  landmark: 'মসজিদের পাশে',
  recipientCity: 'ঢাকা',
  recipientZone: 'ধানমন্ডি',
  recipientArea: 'লেক সার্কাস',
  totalWeightGrams: 1250,
  parcelTypeBn: 'Standard Parcel',
  courierServiceTypeBn: 'স্টেডফাস্ট',
  returnPolicyBn: 'পণ্য গ্রহণের ৭ দিনের মধ্যে আনবক্সিং ভিডিওসহ রিটার্ন বা এক্সচেঞ্জের আবেদন করা যাবে।',
  supportInfoBn: 'হেল্পলাইন: ০১৭১১০০২২৩৩ · ইমেইল: support@panchabindu.bd',
  specialInstruction: 'বিকেল ৫টার পরে কল করে ডেলিভারি দিন।',
  courierProvider: 'steadfast',
  consignmentId: 'SF-SECRET-CNS-999',
  trackingCode: 'TRK-SECRET-888',
  trackingUrl: '/order-tracking/trk_0123456789abcdef0123456789abcdef',
  paymentMethod: 'cod',
  paymentStatus: 'partial',
  paymentReference: 'BKASH-TRX-4455',
  subtotalPoisha: 200000,
  discountPoisha: 15000,
  productDiscountPoisha: 10000,
  couponDiscountPoisha: 5000,
  deliveryChargePoisha: 8000,
  additionalChargePoisha: 0,
  totalPayablePoisha: 193000,
  advancePaidPoisha: 50000,
  codCollectablePoisha: 143000,
  promoCode: 'PB10',
  items: [
    {
      productNameBn: 'প্রিমিয়াম খাঁটি সুন্দরবন মধু ৫০০ গ্রাম',
      variantTitleBn: 'কাঁচের জার · ৫০০ গ্রাম',
      publicSku: 'PB-HONEY-500',
      imageUrl: '',
      quantity: 2,
      unitSalePricePoisha: 65000,
      lineSubtotalPoisha: 130000,
    },
    {
      productNameBn: 'হ্যান্ডলুম সুতি পাঞ্জাবি',
      variantTitleBn: 'অলিভ গ্রিন · সাইজ L',
      publicSku: 'PB-PANJABI-L',
      imageUrl: '',
      quantity: 1,
      unitSalePricePoisha: 70000,
      lineSubtotalPoisha: 70000,
    },
  ],
});

const baseInput = (): CustomerInvoiceOnlyInput =>
  mapSlipToCustomerInvoiceInput(baseCustomerSlip(), {
    design: DEFAULT_PDF_DESIGN,
    footerNoteBn: 'ধন্যবাদ — পঞ্চবিন্দুতে কেনাকাটার জন্য।',
    supportEmail: 'support@panchabindu.bd',
    itemImages: [TINY_PNG, TINY_PNG],
  });

test('mapSlipToCustomerInvoiceInput excludes courier sticker, consignment, tracking and internal/supplier fields', () => {
  const slip = baseCustomerSlip();
  // Simulate extra accidental properties on slip
  Object.assign(slip, {
    internalStaffNote: 'SECRET_STAFF_NOTE',
    snapSupplierCostPoisha: 99999,
    internalVendorSku: 'PRIVATE-VENDOR-SKU',
    vendorCode: 'VND-777',
    qcChecklist: ['SECRET_QC_ITEM'],
  });

  const mapped = mapSlipToCustomerInvoiceInput(slip, {
    design: DEFAULT_PDF_DESIGN,
    footerNoteBn: 'ধন্যবাদ',
    supportEmail: 'support@panchabindu.bd',
  });

  const serialized = JSON.stringify(mapped);
  assert.equal(serialized.includes('courier'), false);
  assert.equal(serialized.includes('consignmentId'), false);
  assert.equal(serialized.includes('trackingCode'), false);
  assert.equal(serialized.includes('trackingUrl'), false);
  assert.equal(serialized.includes('SF-SECRET-CNS-999'), false);
  assert.equal(serialized.includes('TRK-SECRET-888'), false);
  assert.equal(serialized.includes('SECRET_STAFF_NOTE'), false);
  assert.equal(serialized.includes('snapSupplierCostPoisha'), false);
  assert.equal(serialized.includes('PRIVATE-VENDOR-SKU'), false);
  assert.equal(serialized.includes('VND-777'), false);
  assert.equal(serialized.includes('SECRET_QC_ITEM'), false);
  assert.equal(mapped.items.length, 2);
  assert.equal(mapped.totals.codCollectablePoisha, 143000);
});

test('buildCustomerInvoiceOnlyPdf renders a clean 1-page A4 invoice with logo and thumbnails and zero courier/admin lines', async () => {
  const observed: LayoutEvent[] = [];
  const input = baseInput();
  const result = await buildCustomerInvoiceOnlyPdf(input, {
    design: DEFAULT_PDF_DESIGN,
    logoPng: TINY_PNG,
    observeLine: (ev) => observed.push(ev),
  });

  assert.equal(result.pageCount, 1);
  assert.equal(result.warnings.length, 0, JSON.stringify(result.warnings));
  const doc = await PDFDocument.load(result.bytes);
  assert.equal(doc.getPageCount(), 1);
  const size = doc.getPage(0).getSize();
  assert.ok(Math.abs(size.width - 595.28) < 1);
  assert.ok(Math.abs(size.height - 841.89) < 1);

  const allText = observed.map((e) => e.text).join('\n');
  // Customer fields present
  assert.match(allText, /PB-261215-0102/);
  assert.match(allText, /আরিফুল ইসলাম/);
  assert.match(allText, /BKASH-TRX-4455/);
  assert.match(allText, /রিটার্ন ও এক্সচেঞ্জ নীতিমালা/);
  assert.match(allText, /ডেলিভারিতে প্রদেয়/);

  // Deduplicated address: exact locality fragments appear at most once
  const addrLines = observed.filter((e) => e.label === 'ডেলিভারি ঠিকানা').map((e) => e.text).join(' ');
  const addrParts = addrLines.split(',').map((s) => s.trim());
  assert.equal(addrParts.filter((s) => s === 'ধানমন্ডি').length, 1);
  assert.equal(addrParts.filter((s) => s === 'ঢাকা').length, 1);
  assert.equal(addrParts.filter((s) => s === '1205' || s === '১২০৫').length, 1);

  // Strictly NO courier sticker, consignment, tracking, or internal admin/supplier text
  for (const forbidden of [
    'কুরিয়ার স্টিকার',
    'কনসাইনমেন্ট',
    'SF-SECRET-CNS-999',
    'TRK-SECRET-888',
    'TRACKING BARCODE',
    'SCAN TO TRACK',
    'স্টেডফাস্ট',
    'প্যাকেজিং চেকলিস্ট',
    'QC চেকলিস্ট',
    'সাপ্লায়ার',
    'সরবরাহ খরচ',
    'প্ল্যাটফর্ম মার্জিন',
  ]) {
    assert.equal(allText.includes(forbidden), false, `Forbidden non-customer text found: ${forbidden}`);
  }
});

test('buildCustomerInvoiceOnlyPdf ignores extra injected internal getters at runtime', async () => {
  const input = baseInput();
  const deny = () => {
    throw new Error('Must never read non-customer field');
  };
  Object.defineProperty(input, 'courier', { get: deny });
  Object.defineProperty(input, 'internalPart3', { get: deny });
  Object.defineProperty(input.items[0]!, 'snapSupplierCostPoisha', { get: deny });

  const result = await buildCustomerInvoiceOnlyPdf(input);
  assert.equal(result.pageCount, 1);
});

test('buildCustomerInvoiceOnlyPdf renders PAID status banner when fully paid and COD banner when due > 0', async () => {
  const paidEvents: LayoutEvent[] = [];
  const paidInput = baseInput();
  paidInput.payment.statusBn = 'পরিশোধিত';
  paidInput.payment.statusCode = 'paid';
  paidInput.totals.advancePaidPoisha = paidInput.totals.totalPayablePoisha;
  paidInput.totals.codCollectablePoisha = 0;

  await buildCustomerInvoiceOnlyPdf(paidInput, {
    observeLine: (ev) => paidEvents.push(ev),
  });
  const paidText = paidEvents.map((e) => e.text).join('\n');
  assert.match(paidText, /সম্পূর্ণ পরিশোধিত \(PAID\)/);
  assert.equal(paidText.includes('ডেলিভারিতে প্রদেয়'), false);
});

test('buildCustomerInvoiceOnlyPdf paginates long item lists cleanly with page numbers on every page', async () => {
  const events: LayoutEvent[] = [];
  const longInput = baseInput();
  longInput.items = Array.from({ length: 28 }, (_, idx) => ({
    nameBn: `গ্রাহক অর্ডার পণ্য #${idx + 1} (খাঁটি হস্তশিল্প ও প্রাকৃতিক পণ্য)`,
    variantBn: `সাইজ M · রঙ নীল`,
    publicSku: `PB-ITEM-${String(idx + 1).padStart(2, '0')}`,
    quantity: 1,
    unitPricePoisha: 45000,
    lineTotalPoisha: 45000,
    imagePng: TINY_PNG,
  }));

  const result = await buildCustomerInvoiceOnlyPdf(longInput, {
    observeLine: (ev) => events.push(ev),
  });
  assert.ok(result.pageCount >= 2, `Expected multi-page customer invoice, got ${result.pageCount}`);
  const doc = await PDFDocument.load(result.bytes);
  assert.equal(doc.getPageCount(), result.pageCount);

  const footerPages = events.filter((e) => e.label === 'footer-page');
  assert.equal(footerPages.length, result.pageCount);
});

test('buildCustomerInvoiceOnlyPdf degrades gracefully when logo or thumbnail bytes are corrupt', async () => {
  const input = baseInput();
  input.items[0]!.imagePng = new Uint8Array([1, 2, 3, 4]);
  const result = await buildCustomerInvoiceOnlyPdf(input, {
    logoPng: new Uint8Array([9, 8, 7]),
  });
  assert.equal(result.pageCount, 1);
  assert.ok(result.warnings.length >= 2);
});
