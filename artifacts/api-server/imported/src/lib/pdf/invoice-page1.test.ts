import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { buildInvoicePage1Pdf, buildStickerQrPayload, toBanglaDigitString } from './invoice-page1';

const baseInput = () => ({
  orderNo: 'PB-261208-0014',
  createdAtIso: '2026-12-08T10:15:00+06:00',
  orderStatusBn: 'প্রসেসিং',
  branding: {
    brandNameBn: 'পঞ্চবিন্দু (Panchabindu)',
    brandNameEn: 'Panchabindu',
    supportPhone: '01711002233',
    senderAddressBn: 'প্লট ১২, রোড ৪/এ, ধানমন্ডি আ/এ, ঢাকা-১২০৫',
    senderPostCode: '1205',
  },
  customer: {
    name: 'মোঃ রফিকুল ইসলাম',
    phone: '01712345678',
    alternatePhone: '01812345678',
    email: 'rafiq@example.com',
    mobileCarrier: 'Grameenphone',
    customerTypeBn: 'রিপিট (২টি অর্ডার)',
  },
  address: {
    divisionNameBn: 'ঢাকা',
    districtNameBn: 'ঢাকা',
    upazilaNameBn: 'ধানমন্ডি',
    postOffice: 'ধানমন্ডি টিএসও',
    postCode: '1205',
    streetAddress: 'বাড়ি ১২, রোড ৫',
    landmark: 'মসজিদের পাশে',
    recipientCity: 'ঢাকা',
    recipientZone: 'ধানমন্ডি',
    recipientArea: 'লেক সার্কাস',
  },
  notesBn: 'কল করে ডেলিভারি দিন। পার্সেল খুব সাবধানে রাখুন।',
  totals: {
    subtotalPoisha: 200000,
    productDiscountPoisha: 10000,
    couponDiscountPoisha: 5000,
    deliveryChargePoisha: 8000,
    additionalChargePoisha: 2000,
    totalPayablePoisha: 195000,
    advancePaidPoisha: 50000,
    codCollectablePoisha: 145000,
    promoCode: 'EID10',
  },
  payment: { methodBn: 'ক্যাশ অন ডেলিভারি', statusBn: 'অপেক্ষমান' },
  items: [
    {
      nameBn: 'প্রিমিয়াম খাঁটি মধু ৫০০ গ্রাম',
      variantBn: 'সুন্দরবন',
      publicSku: 'PB-HONEY-500',
      quantity: 2,
      unitPricePoisha: 65000,
      lineTotalPoisha: 130000,
    },
    {
      nameBn: 'হ্যান্ডমেড কাঠের ওয়াল ক্লক',
      variantBn: 'গাঢ় বাদামি',
      publicSku: 'PB-CLOCK-01',
      quantity: 1,
      unitPricePoisha: 70000,
      lineTotalPoisha: 70000,
    },
  ],
  courier: {
    providerBn: 'স্টেডফাস্ট',
    consignmentId: 'SF-998877',
    trackingCode: 'SF-998877',
    trackingUrl: 'https://panchabindu.bd/order-tracking/trk_501a9f8e7d6c5b4a3f2e1d0c9b8a7f6e',
    totalWeightGrams: 1250,
    bdPostServiceType: 'VPP_PARCEL',
  },
  packagingChecklistBn: [
    'পণ্য সংগ্রহ সম্পন্ন',
    'পরিমাণ যাচাই',
    'ভ্যারিয়েন্ট যাচাই',
    'গুণমান পরীক্ষা',
    'আনুষঙ্গিক সরঞ্জাম',
    'গ্রাহক নোট পরীক্ষা',
    'ইনভয়েস সংযুক্ত',
    'প্যাকেজিং সম্পন্ন',
    'চূড়ান্ত পরিদর্শন',
  ],
  footerNoteBn: 'ধন্যবাদ — পঞ্চবিন্দুতে কেনাকাটার জন্য। প্রোডাক্ট সমস্যায় ৭ দিনের মধ্যে রিটার্ন করুন।',
});

test('buildInvoicePage1Pdf produces a valid multi-page A4 PDF', async () => {
  const input = baseInput();
  const result = await buildInvoicePage1Pdf(input);
  const doc = await PDFDocument.load(result.bytes);
  assert.ok(result.bytes.length > 2000);
  assert.ok(doc.getPageCount() >= 2, `expected at least 2 pages, got ${doc.getPageCount()}`);
  for (let i = 0; i < doc.getPageCount(); i += 1) {
    const page = doc.getPage(i);
    const size = page.getSize();
    assert.ok(Math.abs(size.width - 595.28) < 1, `width ${size.width}`);
    assert.ok(Math.abs(size.height - 841.89) < 1, `height ${size.height}`);
  }
  assert.equal(result.warnings.length, 0, JSON.stringify(result.warnings));
});

test('buildInvoicePage1Pdf paginates a very long item list without dropping data', async () => {
  const input = baseInput();
  input.items = Array.from({ length: 40 }, (_, i) => ({
    nameBn: `অর্ডার আইটেম নম্বর ${i + 1} বিশেষ বর্ণনা`,
    variantBn: 'ডিফল্ট ভ্যারিয়েন্ট',
    publicSku: `SKU-${i + 1}`,
    quantity: 1,
    unitPricePoisha: 10000,
    lineTotalPoisha: 10000,
  }));
  const result = await buildInvoicePage1Pdf(input);
  const doc = await PDFDocument.load(result.bytes);
  assert.ok(doc.getPageCount() >= 3, `expected >=3 pages, got ${doc.getPageCount()}`);
  // Inspect each content stream: page count alone does not prove that continuation
  // rows were drawn on the new page rather than accidentally on the first page.
  const streams = doc.getPages().map((page) => {
    const contents = page.node.Contents();
    const refs = contents instanceof PDFArray ? Array.from({ length: contents.size() }, (_, i) => contents.get(i)) : [contents];
    return refs.map((ref) => {
      const stream = doc.context.lookup(ref);
      return stream instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1') : '';
    }).join('\n');
  });
  for (let i = 1; i <= 40; i += 1) {
    const encoded = `<${Buffer.from(`SKU-${i}`).toString('hex').toUpperCase()}>`;
    const matchingPages = streams.flatMap((stream, page) => stream.includes(encoded) ? [page] : []);
    assert.equal(matchingPages.length, 1, `SKU-${i} must be drawn exactly once`);
    if (i === 40) assert.ok(matchingPages[0]! > 0, 'last SKU belongs on a continuation page');
  }
});

test('buildStickerQrPayload only carries a bounded tracking path', () => {
  assert.equal(buildStickerQrPayload(''), '');
  assert.equal(buildStickerQrPayload('   '), '');
  const safe = 'https://panchabindu.bd/order-tracking/trk_501a9f8e7d6c5b4a3f2e1d0c9b8a7f6e';
  assert.equal(buildStickerQrPayload(safe), safe);
  assert.equal(buildStickerQrPayload(`${safe}?phone=01700000000`), '');
  assert.equal(buildStickerQrPayload(`${safe}#private`), '');
  assert.equal(buildStickerQrPayload('javascript:alert(1)'), '');
  assert.equal(buildStickerQrPayload(safe.replace('https:', 'http:')), '');
  assert.equal(buildStickerQrPayload('/order-tracking/trk_501a9f8e7d6c5b4a3f2e1d0c9b8a7f6e'), '');
  assert.equal(buildStickerQrPayload('https://panchabindu.bd/order-tracking/01700000000'), '');
  assert.equal(buildStickerQrPayload('x'.repeat(600)), '');
});

test('toBanglaDigitString converts ASCII digits', () => {
  assert.equal(toBanglaDigitString('01711002233'), '০১৭১১০০২২৩৩');
  assert.equal(toBanglaDigitString(1205), '১২০৫');
});
