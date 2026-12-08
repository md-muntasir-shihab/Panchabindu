/**
 * P0 spike: can we generate a real, print-quality two-page A4 order document with correct
 * Bangla shaping on the Node runtime (no Chromium), and can 50 of them be zipped inside the
 * serverless budget?
 *
 * Run: pnpm --filter @workspace/api-server exec tsx scripts/pdf-engine-spike.ts
 * Output: .cloud-attachments/pdf-spike/ (preview.png, sample.pdf, batch.zip) + timings.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import bwipjs from 'bwip-js';
import jsQR from 'jsqr';
import JSZip from 'jszip';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import sharp from 'sharp';
import {
  drawBanglaText,
  loadBanglaFont,
  shapeLine,
} from '../imported/src/lib/pdf/bangla-typesetter.js';

const OUT_DIR = path.resolve(process.cwd(), '../../.cloud-attachments/pdf-spike');

const A4 = { width: 595.28, height: 841.89 };
const BRAND = rgb(0.13, 0.42, 0.85);
const INK = rgb(0.09, 0.11, 0.15);
const MUTED = rgb(0.42, 0.45, 0.5);

const ORDER_NO = 'ORD-261106-0014';
const CUSTOMER = 'মোঃ রফিকুল ইসলাম';
const ADDRESS = 'বাড়ি ১২, রোড ৫, ধানমন্ডি, ঢাকা-১২০৫ — মসজিদের পাশে';
const ITEMS = [
  'প্রিমিয়াম খাঁটি মধু ৫০০ গ্রাম — ভারিয়েন্ট: সুন্দরবন',
  'হ্যান্ডমেড কাঠের ওয়াল ক্লক — ভারিয়েন্ট: গাঢ় বাদামি',
  'সিল্কের কুশন কভার (জোড়া) — ভারিয়েন্ট: লাল-সোনালি',
];

async function decodeQr(png: Buffer) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const decoded = jsQR(new Uint8ClampedArray(data), info.width, info.height);
  return decoded?.data ?? null;
}

async function buildInvoicePdf(orderNo: string) {
  const font = await loadBanglaFont();
  const doc = await PDFDocument.create();
  doc.setTitle(`Panchabindu invoice ${orderNo}`);
  doc.setProducer('Panchabindu');
  const page = doc.addPage([A4.width, A4.height]);
  const latin = await doc.embedFont(StandardFonts.Helvetica);

  page.drawRectangle({ x: 0, y: A4.height - 96, width: A4.width, height: 96, color: BRAND });
  page.drawText('PANCHABINDU', { x: 40, y: A4.height - 44, size: 22, font: latin, color: rgb(1, 1, 1) });
  page.drawText('INVOICE / COURIER LABEL', {
    x: 40,
    y: A4.height - 64,
    size: 9,
    font: latin,
    color: rgb(0.88, 0.93, 1),
  });
  page.drawText(orderNo, { x: 400, y: A4.height - 46, size: 12, font: latin, color: rgb(1, 1, 1) });

  drawBanglaText(page, font, 'কাস্টমার ইনভয়েস', {
    x: 40,
    y: A4.height - 130,
    fontSize: 20,
    color: INK,
  });
  drawBanglaText(page, font, 'পঞ্চবিন্দু — বাংলাদেশের প্রিমিয়াম মাল্টি-ভেন্ডর কনসাইনমেন্ট স্টোর', {
    x: 40,
    y: A4.height - 152,
    fontSize: 9.5,
    color: MUTED,
  });

  drawBanglaText(page, font, CUSTOMER, { x: 40, y: A4.height - 196, fontSize: 12, color: INK });
  drawBanglaText(page, font, ADDRESS, {
    x: 40,
    y: A4.height - 214,
    fontSize: 10,
    color: MUTED,
    maxWidth: 320,
  });
  drawBanglaText(page, font, '০১৭১১০০২২৩৩ · সমগ্র বাংলাদেশে ডেলিভারি', {
    x: 40,
    y: A4.height - 248,
    fontSize: 10,
    color: INK,
  });
  drawBanglaText(page, font, 'মোট পরিশোধযোগ্য: ৳১,৮৫০.০০ (ক্যাশ অন ডেলিভারি)', {
    x: 40,
    y: A4.height - 272,
    fontSize: 12,
    color: BRAND,
  });

  // Item table rows: shaping must keep conjuncts intact at small sizes too.
  let rowY = A4.height - 310;
  page.drawLine({
    start: { x: 40, y: rowY + 12 },
    end: { x: A4.width - 40, y: rowY + 12 },
    thickness: 0.7,
    color: MUTED,
  });
  for (const [index, item] of ITEMS.entries()) {
    drawBanglaText(page, font, `${index + 1}. ${item}`, {
      x: 44,
      y: rowY,
      fontSize: 9.5,
      color: INK,
      maxWidth: 380,
    });
    page.drawText('1 x 650.00', { x: 470, y: rowY, size: 9, font: latin, color: INK });
    rowY -= 30;
  }

  // Scannable codes: Code128 for the order number, QR for the public tracking URL only.
  const barcode = await bwipjs.toBuffer({
    bcid: 'code128',
    text: orderNo,
    scale: 3,
    height: 10,
    includetext: false,
    backgroundcolor: 'FFFFFF',
  });
  const barcodeImage = await doc.embedPng(barcode);
  page.drawImage(barcodeImage, { x: 40, y: 190, width: 210, height: 48 });

  const qrPayload = `https://panchabindu.bd/t/${orderNo.toLowerCase()}`;
  const qr = await bwipjs.toBuffer({
    bcid: 'qrcode',
    text: qrPayload,
    scale: 4,
    backgroundcolor: 'FFFFFF',
  });
  const scannedQr = await decodeQr(qr);
  const qrImage = await doc.embedPng(qr);
  page.drawImage(qrImage, { x: A4.width - 150, y: 150, width: 110, height: 110 });

  page.drawText('SCAN TO TRACK', {
    x: A4.width - 150,
    y: 136,
    size: 7,
    font: latin,
    color: MUTED,
  });

  // Dashed cut line between the customer copy and the courier sticker.
  page.drawLine({
    start: { x: 24, y: 120 },
    end: { x: A4.width - 24, y: 120 },
    thickness: 0.8,
    color: MUTED,
    dashArray: [4, 4],
  });
  drawBanglaText(page, font, 'কুরিয়ার স্টিকার — কেটে পার্সেলের উপর লাগান', {
    x: 40,
    y: 100,
    fontSize: 10,
    color: MUTED,
  });

  return { bytes: await doc.save(), qrPayload, scannedQr };
}

/** Renders the shaped glyph outlines to PNG so the shaping can be eyeballed. */
async function renderShapingPreview() {
  const font = await loadBanglaFont();
  const size = 64;
  const text = 'ক্ষ ঞ্জ স্ত্র জ্ঞ — পঞ্চবিন্দু ইনভয়েস ১২৩';
  const run = shapeLine(font, text);
  let penX = 0;
  const paths: string[] = [];
  for (const glyph of run.glyphs) {
    const x = penX + glyph.xOffset;
    paths.push(`<path d="${glyph.path}" transform="translate(${x},${glyph.yOffset})"/>`);
    penX += glyph.xAdvance;
  }
  const scale = size / font.upem;
  const width = Math.ceil(run.width * scale) + 80;
  const height = Math.ceil(size * 2);
  const baseline = size * 1.45;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="100%" height="100%" fill="white"/>
    <g transform="translate(20,${baseline}) scale(${scale},${-scale})" fill="black">${paths.join('')}</g>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

const now = () => Number(process.hrtime.bigint() / 1000000n);

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  let started = now();
  const preview = await renderShapingPreview();
  await writeFile(path.join(OUT_DIR, 'preview.png'), preview);
  const previewMs = now() - started;

  started = now();
  const single = await buildInvoicePdf(ORDER_NO);
  const singleMs = now() - started;
  await writeFile(path.join(OUT_DIR, 'sample.pdf'), single.bytes);

  const reopened = await PDFDocument.load(single.bytes);
  const [firstPage] = reopened.getPages();
  const pageSize = firstPage!.getSize();
  const pdfChecks = {
    pages: reopened.getPageCount(),
    isA4:
      Math.abs(pageSize.width - A4.width) < 0.5 && Math.abs(pageSize.height - A4.height) < 0.5,
    qrRoundTrip: single.scannedQr === single.qrPayload,
    drawnOperatorsInFirstPage: firstPage!.node.Contents()?.size() ?? 0,
  };

  started = now();
  const zip = new JSZip();
  const failures: string[] = [];
  for (let i = 0; i < 50; i += 1) {
    const orderNo = `ORD-261106-${String(1000 + i).padStart(4, '0')}`;
    try {
      zip.file(`PB_20261208_ORDER-${orderNo}_FULL.pdf`, (await buildInvoicePdf(orderNo)).bytes);
    } catch (error) {
      failures.push(`${orderNo}: ${(error as Error).message}`);
    }
  }
  const archive = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  const batchMs = now() - started;
  await writeFile(path.join(OUT_DIR, 'batch.zip'), archive);

  const font = await loadBanglaFont();
  const memory = process.memoryUsage();
  console.log(
    JSON.stringify(
      {
        upem: font.upem,
        previewPngMs: previewMs,
        singlePdfMs: singleMs,
        singlePdfBytes: single.bytes.length,
        pdfChecks,
        batch50Ms: batchMs,
        batchZipBytes: archive.length,
        failures,
        peakRssMb: Math.round(memory.rss / 1024 / 1024),
        heapUsedMb: Math.round(memory.heapUsed / 1024 / 1024),
        outDir: OUT_DIR,
      },
      null,
      2
    )
  );
  await readFile(path.join(OUT_DIR, 'sample.pdf'));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
