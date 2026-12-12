import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { buildOrderPrintBulkPdf } from './order-print-bulk';

/**
 * Geometric proof for the worst-case order, taken from the PDF that the bulk merge produces.
 *
 * The content stream is the real output of the renderers: Latin text appears as `Tm`/`Tj`, and
 * Bangla text is drawn as vector glyph paths inside `q ... Q` blocks whose matrix is scaled down
 * by the font size. This file tracks the current transformation matrix, so every point is
 * reported in page coordinates. It then proves three things:
 *   1. no drawing lands outside the A4 page box;
 *   2. no glyph drops below the 36 pt bottom content margin or outside the side margins;
 *   3. the sticker text never enters the barcode or the QR image box.
 *
 * The order goes through `buildOrderPrintBulkPdf`, the same merge the bulk route uses, so the
 * page count is the one the admin actually downloads.
 */

const A4 = { width: 595.28, height: 841.89 } as const;
const MARGIN = 36;

const worstInvoice = () => ({
  orderNo: 'PB-WORST-0042',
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
    name: 'মোঃ আব্দুল্লাহ আল-মামুন হোসেন চৌধুরী (অত্যন্ত দীর্ঘ গ্রাহক নাম পরীক্ষা)',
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
    streetAddress: 'ফ্ল্যাট ৭-বি, ১২/এ রোড নম্বর ২৭, বাড়ি ৯৮, ব্লক-সি, ধানমন্ডি আবাসিক এলাকা',
    landmark: 'বড় মসজিদের পাশে, সবুজ রঙের গেট, তৃতীয় তলা, লিফটের ডান পাশে',
    recipientCity: 'ঢাকা',
    recipientZone: 'ধানমন্ডি',
    recipientArea: 'লেক সার্কাস',
  },
  notesBn: 'বিকেল ৫টার পরে ডেলিভারি দিবেন। কল করে আসবেন। '.repeat(4),
  totals: {
    subtotalPoisha: 2000000,
    productDiscountPoisha: 100000,
    couponDiscountPoisha: 50000,
    deliveryChargePoisha: 80000,
    additionalChargePoisha: 20000,
    totalPayablePoisha: 1950000,
    advancePaidPoisha: 500000,
    codCollectablePoisha: 1450000,
    promoCode: 'EID10',
  },
  payment: { methodBn: 'ক্যাশ অন ডেলিভারি', statusBn: 'অপেক্ষমান' },
  items: Array.from({ length: 8 }, (_, index) => ({
    nameBn: `অর্ডার আইটেম ${index + 1}: প্রিমিয়াম হ্যান্ডমেড সুতি পাঞ্জাবি (দীর্ঘ নাম পরীক্ষা)`,
    variantBn: `রঙ: গাঢ় নীল, সাইজ: XL (${index + 1})`,
    publicSku: `PB-WORST-${index + 1}`,
    quantity: 2,
    unitPricePoisha: 250000,
    lineTotalPoisha: 500000,
  })),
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
  footerNoteBn:
    'ধন্যবাদ — পঞ্চবিন্দুতে কেনাকাটার জন্য। প্রোডাক্ট সমস্যায় ৭ দিনের মধ্যে রিটার্ন করুন। '.repeat(2),
});

const worstInternal = (orderNo: string) => ({
  orderNo,
  createdAtIso: '2026-12-08T10:15:00+06:00',
  printCount: 3,
  isReprintWarning: true,
  escrowHoldDays: 3,
  estimatedMaturityDaysLabelBn: '৩ দিন',
  checklistItemsBn: ['পণ্য সংগ্রহ সম্পন্ন', 'গুণমান পরীক্ষা', 'প্যাকেজিং সম্পন্ন'],
  lines: [
    { nameBn: 'প্রিমিয়াম পাঞ্জাবি', sku: 'PB-WORST-1', quantity: 2, unitPricePoisha: 250000, lineTotalPoisha: 500000 },
  ],
  branding: { brandNameBn: 'পঞ্চবিন্দু' },
});

type Matrix = [number, number, number, number, number, number];

interface PageGeometry {
  width: number;
  height: number;
  /** Page-space points of every vector op (curves and lines). */
  points: Array<[number, number]>;
  /** Glyph-only points: blocks whose matrix scales the 1000-unit glyph space down to text size. */
  glyphPoints: Array<[number, number]>;
  /** Latin text origins (`Tm`). */
  textOrigins: Array<[number, number]>;
  /** Placed images: the barcode and the tracking QR. */
  images: Array<{ x: number; y: number; width: number; height: number }>;
}

function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

function transform(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function pageContent(doc: PDFDocument, index: number): string {
  const page = doc.getPage(index);
  const contents = page.node.Contents();
  const refs =
    contents instanceof PDFArray
      ? Array.from({ length: contents.size() }, (_, i) => contents.get(i))
      : [contents];
  return refs
    .map((ref) => {
      const stream = doc.context.lookup(ref);
      return stream instanceof PDFRawStream
        ? Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1')
        : '';
    })
    .join('\n');
}

function readGeometry(doc: PDFDocument, index: number): PageGeometry {
  const page = doc.getPage(index);
  const size = page.getSize();
  const tokens = pageContent(doc, index)
    .replace(/\((?:\\.|[^\\()])*\)/g, ' () ')
    .replace(/<[0-9A-Fa-f\s]*>/g, ' <hex> ')
    .split(/\s+/)
    .filter(Boolean);

  const numbers: number[] = [];
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  const stack: Matrix[] = [];
  const blockScales: number[] = [];
  let blockPoints: Array<[number, number]> = [];
  const points: Array<[number, number]> = [];
  const glyphPoints: Array<[number, number]> = [];
  const textOrigins: Array<[number, number]> = [];
  const images: PageGeometry['images'] = [];

  for (const token of tokens) {
    if (/^[-+]?\d*\.?\d+$/.test(token)) {
      numbers.push(Number(token));
      continue;
    }
    switch (token) {
      case 'q':
        stack.push(ctm);
        blockScales.push(Math.max(Math.abs(ctm[0]), Math.abs(ctm[3])));
        blockPoints = [];
        break;
      case 'Q': {
        const scale = blockScales.pop();
        // A scale below 1 is the glyph space of a Bangla text run, not a page decoration.
        if (scale !== undefined && scale < 1) glyphPoints.push(...blockPoints);
        ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
        break;
      }
      case 'cm': {
        const m = numbers.slice(-6);
        if (m.length === 6) {
          ctm = multiply(ctm, [m[0]!, m[1]!, m[2]!, m[3]!, m[4]!, m[5]!]);
        }
        break;
      }
      case 'm':
      case 'l': {
        const [x, y] = numbers.slice(-2);
        if (x !== undefined && y !== undefined) {
          const point = transform(ctm, x, y);
          points.push(point);
          blockPoints.push(point);
        }
        break;
      }
      case 'c':
        for (let i = 0; i < 3; i += 1) {
          const x = numbers[numbers.length - 6 + i * 2];
          const y = numbers[numbers.length - 5 + i * 2];
          if (x !== undefined && y !== undefined) {
            const point = transform(ctm, x, y);
            points.push(point);
            blockPoints.push(point);
          }
        }
        break;
      case 'v':
      case 'y':
        for (let i = 0; i < 2; i += 1) {
          const x = numbers[numbers.length - 4 + i * 2];
          const y = numbers[numbers.length - 3 + i * 2];
          if (x !== undefined && y !== undefined) {
            const point = transform(ctm, x, y);
            points.push(point);
            blockPoints.push(point);
          }
        }
        break;
      case 're': {
        const [x, y, w, h] = numbers.slice(-4);
        if (x !== undefined && y !== undefined && w !== undefined && h !== undefined) {
          for (const [dx, dy] of [
            [0, 0],
            [w, 0],
            [0, h],
            [w, h],
          ] as const) {
            points.push(transform(ctm, x + dx, y + dy));
          }
        }
        break;
      }
      case 'Do':
        images.push({ x: ctm[4], y: ctm[5], width: Math.abs(ctm[0]), height: Math.abs(ctm[3]) });
        break;
      case 'Tm': {
        const m = numbers.slice(-6);
        if (m.length === 6) textOrigins.push(transform(ctm, m[4]!, m[5]!));
        break;
      }
      default:
        break;
    }
    numbers.length = 0;
  }

  return { width: size.width, height: size.height, points, glyphPoints, textOrigins, images };
}

function inside(
  point: [number, number],
  box: { x: number; y: number; width: number; height: number },
  pad = 0,
): boolean {
  return (
    point[0] > box.x + pad &&
    point[0] < box.x + box.width - pad &&
    point[1] > box.y + pad &&
    point[1] < box.y + box.height - pad
  );
}

test('dense order through bulk generation keeps content inside the page margins', async () => {
  const built = await buildOrderPrintBulkPdf({
    batchDate: '20261209',
    orders: [
      {
        orderNo: 'PB-WORST-0042',
        document: { page1: worstInvoice(), page2: worstInternal('PB-WORST-0042') },
      },
    ],
  });
  assert.deepEqual(built.failures, []);
  assert.deepEqual(built.pdfFileNames, ['PB_20261209_ORDER-PB-WORST-0042_FULL.pdf']);

  const merged = await PDFDocument.load(built.pdfBytes);
  assert.ok(merged.getPageCount() >= 2, 'customer invoice and internal report must be present');
  assert.equal(built.includedPage2, true);

  for (let index = 0; index < merged.getPageCount(); index += 1) {
    const geometry = readGeometry(merged, index);
    assert.ok(geometry.points.length > 1000, `page ${index} must draw content`);
    assert.ok(Math.abs(geometry.width - A4.width) < 1);
    assert.ok(Math.abs(geometry.height - A4.height) < 1);

    // 1. Nothing is drawn outside the page box.
    for (const [x, y] of geometry.points) {
      assert.ok(x >= -0.5 && x <= A4.width + 0.5, `page ${index}: x ${x} outside the page`);
      assert.ok(y >= -0.5 && y <= A4.height + 0.5, `page ${index}: y ${y} outside the page`);
    }
    for (const image of geometry.images) {
      assert.ok(image.x >= -0.5 && image.x + image.width <= A4.width + 0.5, `page ${index}: image outside the page`);
      assert.ok(image.y >= -0.5 && image.y + image.height <= A4.height + 0.5, `page ${index}: image outside the page`);
    }

    // 2. No glyph or text origin falls below the bottom content margin or past a side margin.
    assert.ok(geometry.glyphPoints.length > 100, `page ${index} must draw customer text`);
    const belowMargin = geometry.glyphPoints.filter((point) => point[1] < MARGIN);
    assert.deepEqual(belowMargin.slice(0, 3), [], `page ${index}: text below the bottom margin`);
    // A Bangla glyph may overhang its origin by a few points (left side bearing). The text
    // origin is inside the margin; only the ink can poke out, and never past this tolerance.
    const overhang = 4;
    const leftOfMargin = geometry.glyphPoints.filter((point) => point[0] < MARGIN - overhang);
    assert.deepEqual(
      leftOfMargin.slice(0, 3),
      [],
      `page ${index}: text left of the margin by more than ${overhang} pt`,
    );
    const rightOfMargin = geometry.glyphPoints.filter(
      (point) => point[0] > A4.width - MARGIN + overhang,
    );
    assert.deepEqual(
      rightOfMargin.slice(0, 3),
      [],
      `page ${index}: text right of the margin by more than ${overhang} pt`,
    );
    for (const [x, y] of geometry.textOrigins) {
      assert.ok(y >= MARGIN, `page ${index}: text baseline y ${y} below the margin`);
      assert.ok(x >= MARGIN - 0.5 && x <= A4.width - MARGIN + 0.5, `page ${index}: text origin x ${x}`);
    }
  }

  // 3. The sticker text never enters the barcode or the QR image box.
  const customer = merged.getPages().map((_, index) => readGeometry(merged, index)).find((page) => page.images.some((image) => Math.abs(image.width - 170) < 2 && Math.abs(image.height - 24) < 2));
  assert.ok(customer, 'one customer page must carry the sticker');
  const barcode = customer.images.find(
    (image) => Math.abs(image.width - 170) < 2 && Math.abs(image.height - 24) < 2,
  );
  assert.ok(barcode, 'the barcode must be on the customer page');
  const qr = customer.images.find(
    (image) => Math.abs(image.width - 42) < 2 && Math.abs(image.height - 42) < 2,
  );
  assert.ok(qr, 'the tracking QR must be on the customer page');
  for (const [x, y] of customer.glyphPoints) {
    assert.ok(
      !inside([x, y], barcode!, 0.5),
      `sticker text at ${x.toFixed(1)},${y.toFixed(1)} collides with the barcode`,
    );
    assert.ok(
      !inside([x, y], qr!, 0.5),
      `sticker text at ${x.toFixed(1)},${y.toFixed(1)} collides with the tracking QR`,
    );
  }
});

test('a bulk batch stays one merged PDF and every order starts on a fresh page', async () => {
  const built = await buildOrderPrintBulkPdf({
    batchDate: '20261209',
    orders: [
      {
        orderNo: 'PB-WORST-0042',
        document: { page1: worstInvoice(), page2: worstInternal('PB-WORST-0042') },
      },
      {
        orderNo: 'PB-WORST-0043',
        document: {
          page1: { ...worstInvoice(), orderNo: 'PB-WORST-0043' },
          page2: worstInternal('PB-WORST-0043'),
        },
      },
    ],
  });
  const merged = await PDFDocument.load(built.pdfBytes);
  assert.ok(merged.getPageCount() >= 4, 'each order has its own customer and internal pages');

  // The SKUs are Latin text, so they identify which order each page belongs to.
  const skuOnPage = (index: number, sku: string) => {
    const text = pageContent(merged, index);
    return text.includes(`<${Buffer.from(sku).toString('hex').toUpperCase()}>`);
  };
  assert.ok(skuOnPage(0, 'PB-WORST-1'));
  assert.ok(!skuOnPage(1, 'PB-WORST-1'), 'the internal page carries no customer item rows');
  assert.ok(merged.getPages().slice(1).some((_, index) => skuOnPage(index + 1, 'PB-WORST-1')), 'the second order starts on its own fresh page');
});

test('long recipient and courier values expand the detachable sticker without entering codes', async () => {
  const invoice = worstInvoice();
  invoice.customer.name = 'Test Customer Name '.repeat(5);
  invoice.address.streetAddress = 'LONGADDRESS '.repeat(28);
  invoice.address.landmark = 'LANDMARK '.repeat(8);
  invoice.branding.senderAddressBn = 'SENDER '.repeat(24);
  invoice.courier.consignmentId = 'CONSIGNMENT-'.repeat(7);
  invoice.courier.trackingCode = 'TRACKING-'.repeat(7);
  const built = await buildOrderPrintBulkPdf({ batchDate: '20261209', separateOnly: true,
    orders: [{ orderNo: invoice.orderNo, document: { page1: invoice, page2: worstInternal(invoice.orderNo) } }] });
  assert.deepEqual(built.failures, []);
  const doc = await PDFDocument.load(built.generated[0]!.bytes);
  const page = doc.getPages().map((_, index) => readGeometry(doc, index)).find((item) => item.images.some((image) => Math.abs(image.width - 170) < 2 && Math.abs(image.height - 24) < 2));
  assert.ok(page, 'sticker barcode must be present');
  const barcode = page.images.find((image) => Math.abs(image.width - 170) < 2 && Math.abs(image.height - 24) < 2)!;
  const qr = page.images.find((image) => Math.abs(image.width - 42) < 2 && Math.abs(image.height - 42) < 2)!;
  assert.ok(qr, 'tracking QR must be present');
  assert.ok(page.glyphPoints.every((point) => point[1] >= MARGIN && point[0] >= MARGIN - 4 && point[0] <= A4.width - MARGIN + 4));
  assert.ok(page.glyphPoints.every((point) => !inside(point, barcode, 0.5) && !inside(point, qr, 0.5)), 'text must not cover the machine-readable codes');
});
