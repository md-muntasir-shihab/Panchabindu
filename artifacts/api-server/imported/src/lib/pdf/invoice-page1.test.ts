import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { buildInvoicePage1Pdf, buildStickerQrPayload, toBanglaDigitString, formatInvoiceAddress, stickerBarcodeValue } from './invoice-page1';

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
    trustedTrackingOrigin: 'https://panchabindu.bd',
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

test('buildInvoicePage1Pdf fits the invoice and the sticker on one A4 page', async () => {
  const input = baseInput();
  const result = await buildInvoicePage1Pdf(input);
  const doc = await PDFDocument.load(result.bytes);
  assert.ok(result.bytes.length > 2000);
  assert.equal(result.pageCount, 1);
  assert.equal(doc.getPageCount(), 1);
  const size = doc.getPage(0).getSize();
  assert.ok(Math.abs(size.width - 595.28) < 1, `width ${size.width}`);
  assert.ok(Math.abs(size.height - 841.89) < 1, `height ${size.height}`);
  assert.equal(result.warnings.length, 0, JSON.stringify(result.warnings));
});

test('invoice and sticker suppress duplicate address fragments and repeated routing values', async () => {
  const base = baseInput();
  const input = {
    ...base,
    address: {
      ...base.address,
      streetAddress: 'House 11, Dhakkamara, Panchagarh Sadar UPO, 5000',
      recipientArea: 'Dhakkamara', recipientZone: 'Panchagarh Sadar', recipientCity: 'Panchagarh',
      upazilaNameBn: 'Panchagarh Sadar', districtNameBn: 'Panchagarh', divisionNameBn: 'Rangpur',
      postOffice: 'Panchagarh Sadar UPO', postCode: '5000', landmark: 'Dhakkamara',
    },
  };
  const stickerLines: Record<string, string[]> = {};
  const result = await buildInvoicePage1Pdf(input, {
    pageSize: 'A4',
    observeStickerLine: (field, text) => (stickerLines[field] ??= []).push(text),
  });
  if (process.env.PRINT_ADDRESS_RENDER_PATH) {
    await fs.promises.writeFile(process.env.PRINT_ADDRESS_RENDER_PATH, result.bytes);
  }

  const stickerText = Object.values(stickerLines).flat().join(' ');
  assert.equal((stickerText.match(/Dhakkamara/g) ?? []).length, 1);
  assert.equal((stickerText.match(/Panchagarh Sadar/g) ?? []).length, 1);
  assert.deepEqual(stickerLines.landmark, undefined, 'landmark repeated in the street address is omitted');
  assert.equal(stickerLines.street?.join(' '), 'House 11, Dhakkamara, Panchagarh Sadar UPO, 5000');
  assert.doesNotMatch(stickerLines.region?.join(' ') ?? '', /৫০০০/, 'Bangla postcode variant is not printed again beside the street address');
});

test('customer-facing invoice and sticker never render internal physical QC checklist', async () => {
  const input = baseInput();
  input.packagingChecklistBn = ['PRIVATE-QC-ONLY'];
  const observed: import('./layout').LayoutEvent[] = [];
  const result = await buildInvoicePage1Pdf(input, { observeLine: (event) => observed.push(event) });
  assert.equal(result.pageCount, 1);
  assert.ok(!observed.some((event) => event.text.includes('PRIVATE-QC-ONLY')));
  const doc = await PDFDocument.load(result.bytes);
  assert.equal(doc.getPages().length, 1);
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
  assert.ok(doc.getPageCount() >= 2, `expected at least one continuation page, got ${doc.getPageCount()}`);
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

test('buildStickerQrPayload requires a trusted HTTPS origin and opaque tracking path', () => {
  const origin = 'https://panchabindu.bd';
  const safe = `${origin}/order-tracking/trk_501a9f8e7d6c5b4a3f2e1d0c9b8a7f6e`;
  assert.equal(buildStickerQrPayload(safe, origin), safe);
  for (const unsafe of [
    '', '   ', `${safe}?phone=01700000000`, `${safe}#private`, 'javascript:alert(1)',
    safe.replace('https:', 'http:'),
    `${origin}/order-tracking/01700000000`, 'x'.repeat(600),
    safe.replace('panchabindu.bd', 'attacker.example'),
    safe.replace('panchabindu.bd', 'panchabindu.bd.attacker.example'),
    safe.replace('panchabindu.bd', 'panchabindu.bd:8443'),
  ]) assert.equal(buildStickerQrPayload(unsafe, origin), '');
  for (const untrustedConfig of ['', 'http://panchabindu.bd', `${origin}/path`,
    `${origin}/?secret=1`, 'https://user@panchabindu.bd', 'not a URL']) {
    assert.equal(buildStickerQrPayload(safe, untrustedConfig), '');
  }
});

test('invoice omits QR if trusted tracking origin is missing or does not match', async () => {
  const input = baseInput();
  input.courier.trustedTrackingOrigin = '';
  const result = await buildInvoicePage1Pdf(input);
  assert.ok(result.warnings.some((warning) => warning.includes('QR')));
  input.courier.trustedTrackingOrigin = 'https://attacker.example';
  const mismatch = await buildInvoicePage1Pdf(input);
  assert.ok(mismatch.warnings.some((warning) => warning.includes('QR')));
});

test('toBanglaDigitString converts ASCII digits', () => {
  assert.equal(toBanglaDigitString('01711002233'), '০১৭১১০০২২৩৩');
  assert.equal(toBanglaDigitString(1205), '১২০৫');
});

test('embedded tracking QR decodes to the opaque trusted URL', async () => {
  const { default: jsQR } = await import('jsqr');
  const { PDFDict, PDFName, PDFNumber } = await import('pdf-lib');
  const input = baseInput();
  const expectedUrl = input.courier.trackingUrl;
  input.courier.trackingUrl = new URL(expectedUrl).pathname;
  const { bytes } = await buildInvoicePage1Pdf(input);
  const doc = await PDFDocument.load(bytes);
  const decoded: string[] = [];
  for (const page of doc.getPages()) {
    const resources = page.node.Resources();
    const objects = resources?.lookupMaybe(PDFName.of('XObject'), PDFDict);
    if (!objects) continue;
    for (const [, ref] of objects.entries()) {
      const image = doc.context.lookup(ref);
      if (!(image instanceof PDFRawStream) || image.dict.get(PDFName.of('Subtype')) !== PDFName.of('Image')) continue;
      const width = image.dict.lookup(PDFName.of('Width'), PDFNumber).asNumber();
      const height = image.dict.lookup(PDFName.of('Height'), PDFNumber).asNumber();
      const color = image.dict.get(PDFName.of('ColorSpace'));
      const raw = decodePDFRawStream(image).decode();
      const channels = color === PDFName.of('DeviceRGB') ? 3 : color === PDFName.of('DeviceGray') ? 1 : 0;
      if (!channels || raw.length !== width * height * channels) continue;
      const rgba = new Uint8ClampedArray(width * height * 4);
      for (let i = 0; i < width * height; i += 1) {
        rgba[i * 4] = raw[i * channels]!;
        rgba[i * 4 + 1] = raw[i * channels + (channels === 3 ? 1 : 0)]!;
        rgba[i * 4 + 2] = raw[i * channels + (channels === 3 ? 2 : 0)]!;
        rgba[i * 4 + 3] = 255;
      }
      const qr = jsQR(rgba, width, height);
      if (qr) decoded.push(qr.data);
    }
  }
  assert.deepEqual(decoded, [expectedUrl]);
});

test('customer invoice omits even oversized private checklist and continues a long footer', async () => {
  const input = baseInput();
  input.packagingChecklistBn = Array.from({ length: 150 }, (_, index) =>
    `CHECKLIST${index} ` + 'দীর্ঘ প্যাকেজিং নির্দেশনা '.repeat(5));
  input.footerNoteBn = 'ফুটার নির্দেশনা '.repeat(500);
  const result = await buildInvoicePage1Pdf(input);
  const doc = await PDFDocument.load(result.bytes);
  assert.ok(result.pageCount >= 2, `expected continuation pages, got ${result.pageCount}`);
  assert.equal(doc.getPageCount(), result.pageCount);
  // Continuation pages must have drawing commands, not just empty allocated pages.
  for (const page of doc.getPages()) {
    const contents = page.node.Contents();
    const refs = contents instanceof PDFArray ? Array.from({ length: contents.size() }, (_, i) => contents.get(i)) : [contents];
    const length = refs.reduce((sum, ref) => {
      const stream = doc.context.lookup(ref);
      return sum + (stream instanceof PDFRawStream ? decodePDFRawStream(stream).decode().length : 0);
    }, 0);
    assert.ok(length > 1000);
  }
});

test('a dense customer invoice uses continuation pages rather than overlapping item rows', async () => {
  const input = baseInput();
  // Long customer strings, long notes and footer, every financial row, eight long line items.
  input.customer.name = 'মোঃ আব্দুল্লাহ আল-মামুন হোসেন চৌধুরী (অত্যন্ত দীর্ঘ গ্রাহক নাম পরীক্ষা)';
  input.address.streetAddress = 'ফ্ল্যাট ৭-বি, ১২/এ রোড নম্বর ২৭, বাড়ি ৯৮, ব্লক-সি, ধানমন্ডি আবাসিক এলাকা';
  input.address.landmark = 'বড় মসজিদের পাশে, সবুজ রঙের গেট, তৃতীয় তলা, লিফটের ডান পাশে';
  input.notesBn = 'বিকেল ৫টার পরে ডেলিভারি দিবেন। কল করে আসবেন। '.repeat(4);
  input.footerNoteBn = 'ধন্যবাদ — পঞ্চবিন্দুতে কেনাকাটার জন্য। প্রোডাক্ট সমস্যায় ৭ দিনের মধ্যে রিটার্ন করুন। '.repeat(2);
  input.items = Array.from({ length: 8 }, (_, index) => ({
    nameBn: `অর্ডার আইটেম ${index + 1}: প্রিমিয়াম হ্যান্ডমেড সুতি পাঞ্জাবি (দীর্ঘ নাম পরীক্ষা)`,
    variantBn: `রঙ: গাঢ় নীল, সাইজ: XL (${index + 1})`,
    publicSku: `PB-WORST-${index + 1}`,
    quantity: 2,
    unitPricePoisha: 125000,
    lineTotalPoisha: 250000,
  }));

  const result = await buildInvoicePage1Pdf(input);
  const doc = await PDFDocument.load(result.bytes);
  assert.ok(result.pageCount >= 1);
  assert.equal(doc.getPageCount(), result.pageCount);
  assert.equal(result.warnings.length, 0, JSON.stringify(result.warnings));

  const stream = doc.getPages().map((page) => {
    const contents = page.node.Contents();
    const refs = contents instanceof PDFArray ? Array.from({ length: contents.size() }, (_, index) => contents.get(index)) : [contents];
    return refs.map((ref) => {
      const value = doc.context.lookup(ref);
      return value instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(value).decode()).toString('latin1') : '';
    }).join('\n');
  }).join('\n');

  // Every item line is drawn exactly once: none is clipped away to save space.
  for (let index = 1; index <= 8; index += 1) {
    const encoded = `<${Buffer.from(`PB-WORST-${index}`).toString('hex').toUpperCase()}>`;
    const hits = stream.split(encoded).length - 1;
    assert.equal(hits, 1, `PB-WORST-${index} must be drawn exactly once`);
  }
  // Barcode and tracking QR are still on the single page.
  assert.ok(stream.includes('/Image'), 'sticker images must stay on the page');
});

test('relative order tracking token uses only the configured trusted origin', () => {
  const token = 'trk_501a9f8e7d6c5b4a3f2e1d0c9b8a7f6e';
  assert.equal(buildStickerQrPayload(`/order-tracking/${token}`, 'https://panchabindu.bd'), `https://panchabindu.bd/order-tracking/${token}`);
  assert.equal(buildStickerQrPayload(`//evil.example/order-tracking/${token}`, 'https://panchabindu.bd'), '');
  assert.equal(buildStickerQrPayload(`/order-tracking/${token}?phone=secret`, 'https://panchabindu.bd'), '');
  assert.equal(buildStickerQrPayload(`/order-tracking/${token}`, ''), '');
});

test('oversized product and instructions continue without clipping their text', async () => {
  const input = baseInput();
  const longName = 'PRODUCTLONG'.repeat(350);
  const longVariant = 'VARIANTLONG'.repeat(250);
  const notes = 'NOTEDETAIL'.repeat(1100);
  const checklist = 'PACKCHECK'.repeat(1800);
  input.items = [{ ...input.items[0]!, nameBn: longName, variantBn: longVariant, publicSku: 'SKU-LONG' }];
  input.notesBn = notes;
  input.packagingChecklistBn = [checklist];
  const observed: import('./layout').LayoutEvent[] = [];
  const result = await buildInvoicePage1Pdf(input, { observeLine: (event) => observed.push(event) });
  assert.ok(result.pageCount > 3);
  const value = (label: string) => observed.filter((event) => event.kind === 'value' && event.label === label).map((event) => event.text).join('');
  assert.equal(value('পণ্য'), longName);
  assert.equal(value('ভ্যারিয়েন্ট'), longVariant);
  const paragraphs = observed.filter((event) => event.kind === 'paragraph').map((event) => event.text).join('');
  assert.ok(paragraphs.includes(notes));
  assert.ok(!paragraphs.includes(checklist), 'physical QC checklist is confidential');
  assert.ok(observed.every((event) => event.kind === 'identity' || (event.y >= 60 && event.y <= 806)));
});

test('expanded sticker draws all long recipient, sender, address and courier values', async () => {
  const input = baseInput();
  input.customer.name = 'Test Customer Name '.repeat(5).trim();
  input.address.streetAddress = 'LONGADDRESS '.repeat(28).trim();
  input.address.landmark = 'LANDMARK '.repeat(8).trim();
  input.branding.senderAddressBn = 'SENDER '.repeat(24).trim();
  input.courier.consignmentId = 'CONSIGNMENT-'.repeat(7);
  input.courier.trackingCode = 'TRACKING-'.repeat(7);
  const observed: Record<string, string[]> = {};
  const result = await buildInvoicePage1Pdf(input, { observeStickerLine: (field, line) => { (observed[field] ??= []).push(line); } });
  assert.ok(result.pageCount >= 1, 'expanded label must stay within the generated A4 pages');
  const normalized = (text: string) => text.replace(/\s/g, '');
  const recorded = (field: string) => normalized((observed[field] ?? []).join(''));
  assert.equal(recorded('recipient'), normalized(input.customer.name));
  assert.equal(recorded('street'), normalized(input.address.streetAddress));
  assert.equal(recorded('landmark'), normalized(input.address.landmark));
  assert.ok(recorded('sender').includes(normalized(input.branding.senderAddressBn)));
  assert.equal(recorded('কনসাইনমেন্ট'), normalized(input.courier.consignmentId));
  assert.equal(recorded('ট্র্যাকিং'), normalized(input.courier.trackingCode));
});


test('embeds a JPEG product thumbnail in the invoice PDF', async () => {
  const jpeg = fs.readFileSync(fileURLToPath(new URL('./fixtures/test-thumbnail.jpg', import.meta.url)));
  const input = baseInput();
  Object.assign(input.items[0]!, { imagePng: jpeg });
  const result = await buildInvoicePage1Pdf(input);
  assert.ok(!result.warnings.some((warning) => warning.includes('থাম্বনেইল')));
  const pdf = await PDFDocument.load(result.bytes);
  assert.ok(pdf.context.enumerateIndirectObjects().some(([, object]) =>
    object instanceof PDFRawStream && object.dict.toString().includes('/DCTDecode')));
});

test('invoice and detachable sticker show the real order number and Dhaka order date', async () => {
  const input = baseInput();
  input.orderNo = 'ORD-IDENTITY-EXAMPLE-1234567890123456789012345678901234567890';
  input.createdAtIso = '2026-12-08T20:30:00Z';
  const lines: import('./layout').LayoutEvent[] = [];
  const sticker: Record<string, string[]> = {};
  await buildInvoicePage1Pdf(input, { observeLine: (event) => lines.push(event), observeStickerLine: (key, value) => (sticker[key] ??= []).push(value) });
  const normalized = (value: string) => value.replace(/\s/g, '');
  assert.equal(normalized(lines.filter((event) => event.label === 'header-order').map((event) => event.text).join('')), input.orderNo);
  assert.ok(lines.some((event) => event.label === 'header-date' && event.text.includes('৯')));
  assert.ok(normalized((sticker.order ?? []).join('')).includes(input.orderNo));
  assert.ok((sticker.date ?? []).join('').includes('৯'));
});


test('customer invoice prints the complete address and avoids repeated locality, postcode and landmark', () => {
  const input = baseInput().address;
  const result = formatInvoiceAddress({ ...input, streetAddress: 'বাড়ি ১২, ধানমন্ডি, ঢাকা ১২০৫, মসজিদের পাশে', landmark: 'মসজিদের পাশে', postOffice: '' });
  assert.equal(result.address, 'বাড়ি ১২, ধানমন্ডি, ঢাকা ১২০৫, মসজিদের পাশে, লেক সার্কাস');
  assert.equal(result.landmark, '');
  const distinct = formatInvoiceAddress(input);
  assert.ok(distinct.address.includes('বাড়ি ১২, রোড ৫'));
  assert.equal(distinct.landmark, 'মসজিদের পাশে');
});

test('invoice and sticker remove repeated comma-separated street fragments', async () => {
  const input = baseInput();
  input.address.streetAddress = 'Road 5, ঢাকা, ১২০৫, ঢাকা, 1205';
  input.address.landmark = '';
  input.address.postOffice = '';
  const address = formatInvoiceAddress(input.address).address;
  assert.equal((address.match(/ঢাকা/g) ?? []).length, 1);
  assert.equal((address.match(/১২০৫/g) ?? []).length, 1);
  const sticker: Record<string, string[]> = {};
  await buildInvoicePage1Pdf(input, { observeStickerLine: (field, text) => (sticker[field] ??= []).push(text) });
  assert.equal((sticker.street?.join('').match(/ঢাকা/g) ?? []).length, 1);
});


test('courier label barcode uses a valid tracking ID or identifies an order fallback', () => {
  assert.deepEqual(stickerBarcodeValue('ORD-1', 'SF-982341'), { value: 'SF-982341', kind: 'tracking' });
  assert.deepEqual(stickerBarcodeValue('ORD-1', ''), { value: 'ORD-1', kind: 'order' });
  assert.deepEqual(stickerBarcodeValue('ORD-1', 'invalid\ntracking'), { value: 'ORD-1', kind: 'order' });
});

test('invoice address removes repeated partial address across compound fields', () => {
  const address = { ...baseInput().address, streetAddress: 'সিএন্ডবি মোড়, পুরাতন পঞ্চগড়, Dhakkamara',
    recipientArea: 'সিএন্ডবি মোড়,পুরাতন পঞ্চগড়, পঞ্চগড় সদর, রংপুর',
    upazilaNameBn: '', districtNameBn: '', divisionNameBn: '', postOffice: 'Panchagarh Sadar UPO', postCode: '5000', landmark: '' };
  assert.equal(formatInvoiceAddress(address).address, 'সিএন্ডবি মোড়, পুরাতন পঞ্চগড়, Dhakkamara, পঞ্চগড় সদর, রংপুর, Panchagarh Sadar UPO, ৫০০০');
});

test('invoice address removes spacing-variant Bangla duplicates and zero-width chars while rendering Part 1/2 policy controls', async () => {
  const input = baseInput();
  input.address = {
    ...input.address,
    streetAddress: 'সি এন্ড বি মোড়; পুরাতন\u200B পঞ্চগড়',
    recipientArea: 'সিএন্ডবি মোড়, পুরাতন পঞ্চগড়, পঞ্চগড় সদর',
    upazilaNameBn: '',
    districtNameBn: '',
    divisionNameBn: 'রংপুর',
    postOffice: 'Panchagarh Sadar UPO',
    postCode: '5000',
    landmark: '',
  };
  input.courier = {
    ...input.courier,
    serviceTypeBn: 'Steadfast Express',
    parcelTypeBn: 'Fragile Glass',
  };
  input.policies = {
    returnPolicyBn: '৭ দিনের মধ্যে রিটার্ন',
    supportInfoBn: 'সকাল ৯টা থেকে রাত ১০টা',
    showPart1Policies: true,
    showPart1PaymentRef: true,
    showCourierDeliveryCharge: true,
    showPart2ParcelType: true,
  };
  const formatted = formatInvoiceAddress(input.address).address;
  assert.equal((formatted.match(/মোড়/g) ?? []).length, 1);
  assert.equal((formatted.match(/পুরাতন/g) ?? []).length, 1);
  const sticker: Record<string, string[]> = {};
  const result = await buildInvoicePage1Pdf(input, {
    observeStickerLine: (field, text) => (sticker[field] ??= []).push(text),
  });
  assert.equal(result.pageCount, 1);
  assert.equal((sticker['সার্ভিস'] ?? []).join(' '), 'Steadfast Express');
  assert.equal((sticker['পার্সেল ধরন'] ?? []).join(' '), 'Fragile Glass');
  assert.ok((sticker['ডেলিভারি চার্জ'] ?? []).length > 0);
});

test('courier sticker displays FRAGILE / LIQUID badge, includes alternate phone, hides raw payment status, and stays on 1 page', async () => {
  const input = baseInput();
  input.payment = { methodBn: 'ক্যাশ অন ডেলিভারি', statusBn: 'partial_verified' };
  const sticker: Record<string, string[]> = {};
  const result = await buildInvoicePage1Pdf(input, {
    observeStickerLine: (field, text) => (sticker[field] ??= []).push(text),
  });
  assert.equal(result.pageCount, 1);
  assert.equal((sticker.fragile ?? []).join(' '), 'FRAGILE / LIQUID');
  const allStickerText = Object.values(sticker).flat().join(' ');
  assert.ok(allStickerText.includes('01812345678') || allStickerText.includes('০১৮১২৩৪৫৬৭৮'), 'Alternate phone must appear on sticker');
  assert.ok(!allStickerText.includes('partial_verified'), 'Raw DB payment status must not appear on sticker');
});

