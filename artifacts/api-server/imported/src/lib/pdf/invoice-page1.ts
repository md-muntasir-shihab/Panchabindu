import bwipjs from 'bwip-js';
import { PDFDocument, StandardFonts, rgb, type Color, type PDFImage } from 'pdf-lib';
import { formatPoishaToBdt } from '../money';
import {
  drawBanglaText,
  loadBanglaFont,
  measureLine,
  wrapText,
} from './bangla-typesetter';
import {
  A4,
  INK,
  MUTED,
  RULE,
  WHITE,
  sanitizeText,
  PageWriter,
  type PdfPalette,
} from './layout';
import {
  DEFAULT_PDF_DESIGN,
  hexToRgb01,
  type PdfDesignSettings,
} from './design';

/**
 * Page 1 of the two-page order document: the customer invoice, the cut-off courier sticker and
 * the packaging checklist.
 *
 * This module only accepts customer-safe data. Vendor identity, supplier cost, platform
 * margin and internal notes have no field here, so they cannot leak into the file even if a
 * caller passes a richer object (the extra keys are never read).
 *
 * Thumbnails are passed in as pre-fetched PNG bytes: fetching a remote URL is the caller's
 * job (and its responsibility to allow-list the host), not the renderer's.
 */

const M = 36;
const CONTENT_WIDTH = A4.width - M * 2;

const COD_WASH = rgb(1, 0.96, 0.9);
const DISCOUNT = rgb(0.66, 0.18, 0.18);
const LOGO_SIZE = 38;

/** Builds the drawing palette from the admin accent colour. */
function buildPalette(accentHex: string): PdfPalette {
  const accent = hexToRgb01(accentHex);
  const brand = accent ? rgb(accent.r, accent.g, accent.b) : rgb(0.13, 0.42, 0.85);
  const darken = (factor: number) =>
    accent
      ? rgb(accent.r * factor, accent.g * factor, accent.b * factor)
      : rgb(0.07, 0.24, 0.55);
  const wash = accent
    ? rgb(0.96 + accent.r * 0.04, 0.96 + accent.g * 0.04, 0.96 + accent.b * 0.04)
    : rgb(0.94, 0.96, 0.99);
  return {
    ink: rgb(0.09, 0.11, 0.15),
    muted: rgb(0.42, 0.45, 0.5),
    rule: rgb(0.82, 0.85, 0.89),
    white: rgb(1, 1, 1),
    brand,
    brandDark: darken(0.62),
    brandWash: wash,
    onBrand: accentLuminance(accentHex) > 0.6 ? rgb(0.09, 0.11, 0.15) : rgb(1, 1, 1),
  };
}

/** Relative luminance of the accent colour; > 0.6 means dark text is more readable. */
function accentLuminance(accentHex: string): number {
  const accent = hexToRgb01(accentHex);
  if (!accent) return 0;
  return 0.2126 * accent.r + 0.7152 * accent.g + 0.0722 * accent.b;
}

/** Chooses black or white text for legibility on the accent colour. */
function readableOn(accentHex: string): Color {
  return accentLuminance(accentHex) > 0.6 ? rgb(0.09, 0.11, 0.15) : rgb(1, 1, 1);
}

/** Wraps Bangla drawing so the admin text scale applies to every label and value. */
function draw(
  writer: PageWriter,
  text: string,
  options: { x: number; y: number; fontSize: number; color: Color; maxWidth?: number },
) {
  return drawBanglaText(writer.page, writer.font, text, {
    ...options,
    fontSize: writer.size(options.fontSize),
  });
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBanglaDigitString(value: string | number): string {
  return String(value).replace(/[0-9]/g, (digit) => BN_DIGITS[Number(digit)] ?? digit);
}

/** The sticker QR carries the public tracking path only — never a phone, address or order total. */
export function buildStickerQrPayload(trackingUrl: string, trustedOrigin: string): string {
  const trimmed = trackingUrl.trim();
  if (!trimmed || trimmed.length > 512) return '';
  try {
    const url = new URL(trimmed);
    const origin = new URL(trustedOrigin);
    // The caller must obtain this origin from trusted server configuration, not
    // from the request or from the order record. Fail closed if it is malformed.
    if (origin.protocol !== 'https:' || origin.username || origin.password ||
        origin.pathname !== '/' || origin.search || origin.hash || url.origin !== origin.origin) return '';
    // A standalone printable QR needs an absolute URL. Only the opaque tracking token
    // is allowed in the path; query strings and fragments can carry customer data.
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
        !/^\/order-tracking\/trk_[a-f0-9]{32}$/.test(url.pathname)) return '';
    return url.href;
  } catch {
    return '';
  }
}

export interface InvoicePage1Input {
  orderNo: string;
  createdAtIso: string;
  orderStatusBn?: string;
  branding: {
    brandNameBn: string;
    brandNameEn: string;
    supportPhone: string;
    senderAddressBn: string;
    senderPostCode: string;
  };
  customer: {
    name: string;
    phone: string;
    alternatePhone?: string;
    email?: string;
    mobileCarrier?: string;
    customerTypeBn?: string;
  };
  address: {
    divisionNameBn?: string;
    districtNameBn: string;
    upazilaNameBn: string;
    postOffice?: string;
    postCode?: string;
    streetAddress: string;
    landmark: string;
    recipientCity?: string;
    recipientZone?: string;
    recipientArea?: string;
  };
  notesBn?: string;
  totals: {
    subtotalPoisha: number;
    productDiscountPoisha: number;
    couponDiscountPoisha: number;
    deliveryChargePoisha: number;
    additionalChargePoisha: number;
    totalPayablePoisha: number;
    advancePaidPoisha: number;
    codCollectablePoisha: number;
    promoCode?: string | null;
  };
  payment: { methodBn: string; statusBn: string };
  items: Array<{
    nameBn: string;
    variantBn: string;
    publicSku: string;
    quantity: number;
    unitPricePoisha: number;
    lineTotalPoisha: number;
    /** Pre-fetched thumbnail; a corrupt buffer is skipped and reported in warnings. */
    imagePng?: Uint8Array;
  }>;
  courier: {
    providerBn: string;
    consignmentId: string;
    trackingCode: string;
    trackingUrl: string;
    /** Trusted server-configured public origin; never derive this from request headers or order data. */
    trustedTrackingOrigin?: string;
    totalWeightGrams: number;
    bdPostServiceType?: string;
    declaredValuePoisha?: number;
  };
  packagingChecklistBn: string[];
  footerNoteBn: string;
}

export interface InvoicePage1Result {
  bytes: Uint8Array;
  pageCount: number;
  warnings: string[];
}

export interface InvoicePage1Options {
  design?: PdfDesignSettings;
  /** Pre-fetched brand logo PNG bytes; the caller owns URL validation and the size limit. */
  logoPng?: Uint8Array;
}

function formatDateBn(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('bn-BD', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Dhaka',
  }).format(date);
}

function money(poisha: number): string {
  return formatPoishaToBdt(Math.round(poisha), 'bn');
}

function drawHeader(
  writer: PageWriter,
  input: InvoicePage1Input,
  design: PdfDesignSettings,
  logoImage: PDFImage | undefined,
): void {
  const { page, latin, latinBold, palette } = writer;
  const bandHeight = 74;
  const onBrand = palette.onBrand;
  const softOnBrand =
    accentLuminance(design.accentHex) > 0.6 ? rgb(0.2, 0.24, 0.3) : rgb(0.88, 0.93, 1);
  page.drawRectangle({
    x: 0,
    y: A4.height - bandHeight,
    width: A4.width,
    height: bandHeight,
    color: palette.brand,
  });

  // Logo is optional: a corrupt or missing image must never fail a print.
  let textX = M;
  if (logoImage && design.logoPosition !== 'hidden') {
    const logoX =
      design.logoPosition === 'left'
        ? M
        : design.logoPosition === 'center'
        ? (A4.width - LOGO_SIZE) / 2
        : A4.width - M - LOGO_SIZE;
    page.drawImage(logoImage, {
      x: logoX,
      y: A4.height - bandHeight + (bandHeight - LOGO_SIZE) / 2,
      width: LOGO_SIZE,
      height: LOGO_SIZE,
    });
    if (design.logoPosition === 'left') textX = M + LOGO_SIZE + 10;
  }

  draw(writer, sanitizeText(input.branding.brandNameBn), {
    x: textX,
    y: A4.height - 32,
    fontSize: 18,
    color: onBrand,
    maxWidth: A4.width - textX - 190,
  });
  page.drawText(sanitizeText(input.branding.brandNameEn).toUpperCase(), {
    x: textX,
    y: A4.height - 50,
    size: 8,
    font: latin,
    color: softOnBrand,
  });
  draw(writer, 'কাস্টমার ইনভয়েস ও কুরিয়ার স্টিকার', {
    x: textX,
    y: A4.height - 66,
    fontSize: 8.5,
    color: softOnBrand,
  });

  const rightX = A4.width - M - 150;
  page.drawText('INVOICE NO', {
    x: rightX,
    y: A4.height - 30,
    size: 7,
    font: latin,
    color: softOnBrand,
  });
  page.drawText(sanitizeText(input.orderNo), {
    x: rightX,
    y: A4.height - 44,
    size: 12,
    font: latinBold,
    color: onBrand,
  });
  draw(writer, formatDateBn(input.createdAtIso), {
    x: rightX,
    y: A4.height - 60,
    fontSize: 8,
    color: softOnBrand,
  });

  writer.y = A4.height - bandHeight - 22;
}

/** Minimal header used when the admin turns the branded band off. */
function drawPlainHeader(writer: PageWriter, input: InvoicePage1Input): void {
  const { page, palette } = writer;
  draw(writer, sanitizeText(input.branding.brandNameBn), {
    x: M,
    y: A4.height - M - 6,
    fontSize: 13,
    color: palette.ink,
    maxWidth: CONTENT_WIDTH - 190,
  });
  page.drawText(sanitizeText(input.orderNo), {
    x: A4.width - M - 130,
    y: A4.height - M - 6,
    size: 10,
    font: writer.latinBold,
    color: palette.ink,
  });
  writer.y = A4.height - M - 18;
  writer.hr(palette.rule, 0.8);
  writer.gap(12);
}

function drawCustomerBlock(
  writer: PageWriter,
  input: InvoicePage1Input,
  design: PdfDesignSettings,
): void {
  const { page, font } = writer;
  const top = writer.y;
  const boxHeight = 112;
  const showCustomer = design.showSection.customerInfo;
  const half = showCustomer ? CONTENT_WIDTH / 2 - 8 : CONTENT_WIDTH;

  if (showCustomer) {
    page.drawRectangle({
      x: M,
      y: top - boxHeight,
      width: half,
      height: boxHeight,
      color: writer.palette.brandWash,
      borderColor: RULE,
      borderWidth: 0.6,
    });
  }
  page.drawRectangle({
    x: showCustomer ? M + half + 16 : M,
    y: top - boxHeight,
    width: showCustomer ? half : CONTENT_WIDTH,
    height: boxHeight,
    color: rgb(0.98, 0.98, 0.99),
    borderColor: RULE,
    borderWidth: 0.6,
  });

  // Customer card
  let y = top - 18;
  if (showCustomer) {
    draw(writer, 'গ্রাহক', { x: M + 10, y, fontSize: 8, color: MUTED });
    y -= 18;
    draw(writer, sanitizeText(input.customer.name), {
      x: M + 10,
      y,
      fontSize: 12,
      color: INK,
      maxWidth: half - 20,
    });
    y -= 16;
    const alternate = design.showField.customerAlternatePhone ? input.customer.alternatePhone : undefined;
    const phoneLine = alternate
      ? `${input.customer.phone} · বিকল্প: ${alternate}`
      : input.customer.phone;
    draw(writer, phoneLine, {
      x: M + 10,
      y,
      fontSize: 9.5,
      color: INK,
      maxWidth: half - 20,
    });
    const extras = [
      design.showField.customerCarrier ? input.customer.mobileCarrier : undefined,
      design.showField.customerEmail ? input.customer.email : undefined,
    ]
      .filter(Boolean)
      .join(' · ');
    if (extras) {
      y -= 14;
      draw(writer, extras, {
        x: M + 10,
        y,
        fontSize: 8.5,
        color: MUTED,
        maxWidth: half - 20,
      });
    }
    if (input.customer.customerTypeBn && design.showField.customerType) {
      const badge = sanitizeText(input.customer.customerTypeBn);
      const badgeWidth = measureLine(font, badge, 7.5) + 12;
      page.drawRectangle({
        x: M + 10,
        y: top - boxHeight + 10,
        width: badgeWidth,
        height: 14,
        color: writer.palette.brand,
      });
      draw(writer, badge, {
        x: M + 16,
        y: top - boxHeight + 14,
        fontSize: 7.5,
        color: readableOn(design.accentHex),
      });
    }
  }

  // Address card
  const addrX = showCustomer ? M + half + 26 : M + 10;
  const addrWidth = CONTENT_WIDTH - (addrX - M) - 10;
  y = top - 18;
  drawBanglaText(page, font, 'ডেলিভারি ঠিকানা', { x: addrX, y, fontSize: 8, color: MUTED });
  y -= 17;
  const a = input.address;
  const region = [a.divisionNameBn, a.districtNameBn, a.upazilaNameBn].filter(Boolean).join(' › ');
  const regionDraw = drawBanglaText(page, font, region, {
    x: addrX,
    y,
    fontSize: 10,
    color: INK,
    maxWidth: addrWidth,
  });
  y = regionDraw.lastBaselineY;
  const postal = [a.postOffice, a.postCode ? `পোস্ট কোড ${toBanglaDigitString(a.postCode)}` : '']
    .filter(Boolean)
    .join(' · ');
  if (postal) {
    y -= 13;
    drawBanglaText(page, font, postal, {
      x: addrX,
      y,
      fontSize: 8.5,
      color: MUTED,
      maxWidth: addrWidth,
    });
  }
  if (a.streetAddress) {
    y -= 13;
    const drawn = drawBanglaText(page, font, a.streetAddress, {
      x: addrX,
      y,
      fontSize: 9,
      color: INK,
      maxWidth: addrWidth,
    });
    y = drawn.lastBaselineY;
  }
  const route = [a.recipientArea, a.recipientZone, a.recipientCity].filter(Boolean).join(' · ');
  if (route) {
    y -= 13;
    drawBanglaText(page, font, route, {
      x: addrX,
      y,
      fontSize: 8.5,
      color: MUTED,
      maxWidth: addrWidth,
    });
  }
  if (a.landmark) {
    y -= 13;
    drawBanglaText(page, font, a.landmark, {
      x: addrX,
      y,
      fontSize: 8.5,
      color: MUTED,
      maxWidth: addrWidth,
    });
  }

  writer.y = top - boxHeight - 18;
}

const COL = { index: 24, item: 248, qty: 34, unit: 78 } as const;
const ITEM_TEXT_WIDTH = COL.item - 14;
const TABLE_HEADER_HEIGHT = 16;

function drawItemTableHeader(writer: PageWriter): void {
  const { page, font } = writer;
  const top = writer.y;
  page.drawRectangle({
    x: M,
    y: top - TABLE_HEADER_HEIGHT,
    width: CONTENT_WIDTH,
    height: TABLE_HEADER_HEIGHT,
    color: writer.palette.brandDark,
  });
  const baseline = top - 11.5;
  const qtyX = M + COL.index + COL.item + 2;
  const unitX = qtyX + COL.qty + 2;
  drawBanglaText(page, font, '#', { x: M + 4, y: baseline, fontSize: 7.5, color: WHITE });
  drawBanglaText(page, font, 'পণ্য', {
    x: M + COL.index + 4,
    y: baseline,
    fontSize: 7.5,
    color: WHITE,
  });
  drawBanglaText(page, font, 'পরিমাণ', { x: qtyX, y: baseline, fontSize: 7.5, color: WHITE });
  drawBanglaText(page, font, 'একক দাম', { x: unitX, y: baseline, fontSize: 7.5, color: WHITE });
  drawBanglaText(page, font, 'মোট', {
    x: A4.width - M - 62,
    y: baseline,
    fontSize: 7.5,
    color: WHITE,
  });
  writer.y = top - TABLE_HEADER_HEIGHT;
}

async function drawItems(
  writer: PageWriter,
  input: InvoicePage1Input,
  warnings: string[],
  design: PdfDesignSettings,
): Promise<void> {
  const { font } = writer;
  drawItemTableHeader(writer);

  for (const [index, item] of input.items.entries()) {
    const name = sanitizeText(item.nameBn);
    const variant = design.showField.itemVariant ? sanitizeText(item.variantBn) : '';
    const sku = design.showField.itemSku ? sanitizeText(item.publicSku) : '';

    const nameLines = wrapText(font, name, 9, ITEM_TEXT_WIDTH);
    const variantLines = variant ? wrapText(font, variant, 8, ITEM_TEXT_WIDTH) : [];
    const rowHeight = Math.max(
      28,
      12 + nameLines.length * 11 + variantLines.length * 9 + (sku ? 9 : 0)
    );

    writer.ensure(rowHeight + 6, () => drawItemTableHeader(writer));
    const page = writer.page;

    const top = writer.y;
    let baseline = top - 12;

    drawBanglaText(page, font, toBanglaDigitString(index + 1), {
      x: M + 4,
      y: baseline,
      fontSize: 8,
      color: MUTED,
    });

    const itemX = M + COL.index + 4;
    let textX = itemX;

    if (item.imagePng && design.showField.itemThumbnail) {
      try {
        const image: PDFImage = await writer.doc.embedPng(item.imagePng);
        page.drawImage(image, { x: itemX, y: top - 26, width: 20, height: 20 });
        textX = itemX + 26;
      } catch {
        warnings.push(`আইটেম ${index + 1}: থাম্বনেইল এমবেড করা যায়নি`);
      }
    }

    for (const line of nameLines) {
      drawBanglaText(page, font, line, { x: textX, y: baseline, fontSize: 9, color: INK });
      baseline -= 11;
    }
    for (const line of variantLines) {
      drawBanglaText(page, font, line, { x: textX, y: baseline, fontSize: 8, color: MUTED });
      baseline -= 9;
    }
    if (sku) {
      page.drawText(sku, {
        x: textX,
        y: baseline,
        size: 7,
        font: writer.latin,
        color: MUTED,
      });
    }

    const qtyX = M + COL.index + COL.item + 2;
    const unitX = qtyX + COL.qty + 2;
    drawBanglaText(page, font, toBanglaDigitString(item.quantity), {
      x: qtyX,
      y: top - 12,
      fontSize: 8.5,
      color: INK,
    });
    drawBanglaText(page, font, money(item.unitPricePoisha), {
      x: unitX,
      y: top - 12,
      fontSize: 8.5,
      color: INK,
    });
    const total = money(item.lineTotalPoisha);
    const totalWidth = measureLine(font, total, 8.5);
    drawBanglaText(page, font, total, {
      x: A4.width - M - totalWidth - 6,
      y: top - 12,
      fontSize: 8.5,
      color: INK,
    });

    writer.y = top - rowHeight;
    writer.hr();
  }

  if (input.items.length === 0) {
    writer.y -= 16;
    drawBanglaText(writer.page, font, 'এই অর্ডারে কোনো পণ্য লাইন পাওয়া যায়নি', {
      x: M + 4,
      y: writer.y,
      fontSize: 9,
      color: MUTED,
    });
    writer.y -= 12;
    writer.hr();
  }
}

function drawTotals(
  writer: PageWriter,
  input: InvoicePage1Input,
  design: PdfDesignSettings,
): void {
  writer.ensure(196);
  const { page, font } = writer;
  writer.gap(16);

  const boxWidth = 250;
  const boxX = A4.width - M - boxWidth;

  const rows: Array<{ label: string; value: number; negative?: boolean }> = [
    { label: 'সাব-টোটাল', value: input.totals.subtotalPoisha },
    { label: 'প্রোডাক্ট ডিসকাউন্ট', value: -input.totals.productDiscountPoisha, negative: true },
    { label: 'কুপন ডিসকাউন্ট', value: -input.totals.couponDiscountPoisha, negative: true },
    { label: 'ডেলিভারি চার্জ', value: input.totals.deliveryChargePoisha },
    { label: 'অতিরিক্ত চার্জ', value: input.totals.additionalChargePoisha },
  ];

  let y = writer.y;
  for (const row of rows) {
    if (row.negative && row.value === 0) continue;
    drawBanglaText(page, font, row.label, { x: boxX, y, fontSize: 8.5, color: MUTED });
    const text = row.negative ? `− ${money(Math.abs(row.value))}` : money(row.value);
    const width = measureLine(font, text, 8.5);
    drawBanglaText(page, font, text, {
      x: boxX + boxWidth - width,
      y,
      fontSize: 8.5,
      color: row.negative ? DISCOUNT : INK,
    });
    y -= 14;
  }

  if (input.totals.promoCode) {
    drawBanglaText(page, font, `প্রোমো কোড: ${input.totals.promoCode}`, {
      x: boxX,
      y,
      fontSize: 8,
      color: MUTED,
    });
    y -= 13;
  }

  y -= 4;
  page.drawRectangle({
    x: boxX - 8,
    y: y - 20,
    width: boxWidth + 8,
    height: 22,
    color: writer.palette.brand,
  });
  drawBanglaText(page, font, 'সর্বমোট প্রদেয়', { x: boxX, y: y - 14, fontSize: 9.5, color: readableOn(design.accentHex) });
  const totalText = money(input.totals.totalPayablePoisha);
  const totalWidth = measureLine(font, totalText, 10.5);
  drawBanglaText(page, font, totalText, {
    x: boxX + boxWidth - totalWidth - 4,
    y: y - 14,
    fontSize: 10.5,
    color: readableOn(design.accentHex),
  });
  y -= 36;

  const smallRow = (label: string, value: string, strong = false) => {
    drawBanglaText(page, font, label, {
      x: boxX,
      y,
      fontSize: strong ? 9 : 8.5,
      color: strong ? INK : MUTED,
    });
    const width = measureLine(font, value, strong ? 9.5 : 8.5);
    drawBanglaText(page, font, value, {
      x: boxX + boxWidth - width,
      y,
      fontSize: strong ? 9.5 : 8.5,
      color: INK,
    });
    y -= 15;
  };
  smallRow('অগ্রিম পরিশোধিত', money(input.totals.advancePaidPoisha));
  smallRow('ক্যাশ অন ডেলিভারি (COD)', money(input.totals.codCollectablePoisha), true);

  // Left column: payment state + notes.
  let leftY = writer.y;
  const leftWidth = 230;
  drawBanglaText(page, font, 'পেমেন্ট পদ্ধতি', { x: M, y: leftY, fontSize: 8, color: MUTED });
  leftY -= 14;
  const methodDraw = drawBanglaText(page, font, input.payment.methodBn, {
    x: M,
    y: leftY,
    fontSize: 9.5,
    color: INK,
    maxWidth: leftWidth,
  });
  leftY = methodDraw.lastBaselineY - 14;
  const statusDraw = drawBanglaText(page, font, input.payment.statusBn, {
    x: M,
    y: leftY,
    fontSize: 8.5,
    color: MUTED,
    maxWidth: leftWidth,
  });
  leftY = statusDraw.lastBaselineY;
  if (input.orderStatusBn) {
    leftY -= 13;
    drawBanglaText(page, font, `অর্ডার স্ট্যাটাস: ${input.orderStatusBn}`, {
      x: M,
      y: leftY,
      fontSize: 8,
      color: MUTED,
      maxWidth: leftWidth,
    });
  }

  if (input.notesBn && design.showSection.notes && design.showField.customerNote) {
    leftY -= 22;
    drawBanglaText(page, font, 'বিশেষ নির্দেশনা', { x: M, y: leftY, fontSize: 8, color: MUTED });
    leftY -= 14;
    const noteDraw = drawBanglaText(page, font, input.notesBn, {
      x: M,
      y: leftY,
      fontSize: 9,
      color: INK,
      maxWidth: leftWidth,
    });
    leftY = noteDraw.lastBaselineY;
  }

  writer.y = Math.min(y, leftY) - 16;
}

interface StickerCodes {
  barcodePng: PDFImage | null;
  qrPng: PDFImage | null;
}

function drawSticker(writer: PageWriter, input: InvoicePage1Input, codes: StickerCodes): void {
  const stickerHeight = 300;
  writer.ensure(stickerHeight + 44);
  const { page, font } = writer;
  writer.gap(6);

  writer.hr(MUTED, 0.8, [4, 4]);
  writer.gap(14);
  drawBanglaText(page, font, 'কুরিয়ার স্টিকার — কেটে পার্সেলের উপরে লাগান', {
    x: M,
    y: writer.y,
    fontSize: 8.5,
    color: MUTED,
  });
  writer.gap(16);

  const top = writer.y;
  page.drawRectangle({
    x: M,
    y: top - stickerHeight,
    width: CONTENT_WIDTH,
    height: stickerHeight,
    borderColor: INK,
    borderWidth: 1.2,
    color: WHITE,
  });

  // Sender strip
  page.drawRectangle({
    x: M,
    y: top - 46,
    width: CONTENT_WIDTH,
    height: 46,
    color: writer.palette.brandWash,
  });
  drawBanglaText(page, font, 'প্রেরক', { x: M + 10, y: top - 15, fontSize: 7.5, color: MUTED });
  drawBanglaText(page, font, sanitizeText(input.branding.brandNameBn), {
    x: M + 10,
    y: top - 31,
    fontSize: 10.5,
    color: INK,
  });
  drawBanglaText(
    page,
    font,
    `${input.branding.senderAddressBn} · ${toBanglaDigitString(input.branding.supportPhone)}`,
    { x: M + 190, y: top - 31, fontSize: 8, color: MUTED, maxWidth: CONTENT_WIDTH - 210 }
  );

  // Recipient block
  let y = top - 64;
  drawBanglaText(page, font, 'প্রাপক', { x: M + 10, y, fontSize: 7.5, color: MUTED });
  y -= 20;
  drawBanglaText(page, font, sanitizeText(input.customer.name), {
    x: M + 10,
    y,
    fontSize: 14,
    color: INK,
    maxWidth: 250,
  });
  y -= 18;
  drawBanglaText(page, font, sanitizeText(input.customer.phone), {
    x: M + 10,
    y,
    fontSize: 12,
    color: INK,
  });
  y -= 16;
  const streetDraw = drawBanglaText(page, font, input.address.streetAddress, {
    x: M + 10,
    y,
    fontSize: 9,
    color: INK,
    maxWidth: 250,
  });
  y = streetDraw.lastBaselineY - 14;
  const region = [
    input.address.upazilaNameBn,
    input.address.districtNameBn,
    input.address.postCode ? toBanglaDigitString(input.address.postCode) : '',
  ]
    .filter(Boolean)
    .join(', ');
  drawBanglaText(page, font, region, {
    x: M + 10,
    y,
    fontSize: 9,
    color: INK,
    maxWidth: 250,
  });
  if (input.address.landmark) {
    y -= 13;
    drawBanglaText(page, font, input.address.landmark, {
      x: M + 10,
      y,
      fontSize: 8,
      color: MUTED,
      maxWidth: 250,
    });
  }

  // COD box
  const codX = M + 280;
  page.drawRectangle({
    x: codX,
    y: top - 136,
    width: CONTENT_WIDTH - 290,
    height: 62,
    color: COD_WASH,
    borderColor: INK,
    borderWidth: 0.8,
  });
  drawBanglaText(page, font, 'সিওডি (COD) আদায়যোগ্য', {
    x: codX + 8,
    y: top - 90,
    fontSize: 8,
    color: MUTED,
  });
  drawBanglaText(page, font, money(input.totals.codCollectablePoisha), {
    x: codX + 8,
    y: top - 116,
    fontSize: 17,
    color: INK,
  });

  // Meta rows
  let metaY = top - 152;
  const meta: Array<[string, string]> = [
    ['কুরিয়ার', input.courier.providerBn],
    ['ওজন', `${toBanglaDigitString((Math.max(1, input.courier.totalWeightGrams) / 1000).toFixed(1))} কেজি`],
    ['কনসাইনমেন্ট', input.courier.consignmentId || '—'],
    ['ট্র্যাকিং', input.courier.trackingCode || '—'],
  ];
  for (const [label, value] of meta) {
    drawBanglaText(page, font, label, { x: M + 10, y: metaY, fontSize: 7.5, color: MUTED });
    drawBanglaText(page, font, value, {
      x: M + 96,
      y: metaY,
      fontSize: 8,
      color: INK,
      maxWidth: CONTENT_WIDTH - 110,
    });
    metaY -= 13;
  }
  if (input.courier.bdPostServiceType) {
    drawBanglaText(page, font, `সেবা: ${input.courier.bdPostServiceType}`, {
      x: M + 10,
      y: metaY,
      fontSize: 7.5,
      color: MUTED,
      maxWidth: 240,
    });
  }

  // Barcode + QR
  const codesY = top - stickerHeight + 26;
  if (codes.barcodePng) {
    page.drawImage(codes.barcodePng, { x: M + 10, y: codesY, width: 200, height: 44 });
  } else {
    page.drawText(sanitizeText(input.orderNo), {
      x: M + 10,
      y: codesY + 18,
      size: 14,
      font: writer.latinBold,
      color: INK,
    });
  }
  if (codes.qrPng) {
    page.drawImage(codes.qrPng, {
      x: A4.width - M - 96,
      y: codesY - 4,
      width: 84,
      height: 84,
    });
    page.drawText('SCAN TO TRACK', {
      x: A4.width - M - 96,
      y: codesY - 14,
      size: 6.5,
      font: writer.latin,
      color: MUTED,
    });
  }

  writer.y = top - stickerHeight - 18;
}

function drawPackagingChecklist(
  writer: PageWriter,
  input: InvoicePage1Input,
  design: PdfDesignSettings,
): void {
  if (!design.showSection.packaging || !design.showField.packagingChecklist) return;
  const items = input.packagingChecklistBn.filter((item) => item.trim());
  if (!items.length) return;
  const columnWidth = CONTENT_WIDTH / 2;
  const drawTitle = () => {
    drawBanglaText(writer.page, writer.font, 'প্যাকেজিং চেকলিস্ট', {
      x: M, y: writer.y, fontSize: 9, color: INK,
    });
    writer.y -= 17;
  };
  writer.ensure(38);
  drawTitle();
  for (let index = 0; index < items.length; index += 2) {
    const columns = [items[index]!, items[index + 1] ?? ''].map((item) =>
      wrapText(writer.font, item, 8, columnWidth - 30));
    const count = Math.max(...columns.map((lines) => lines.length));
    for (let row = 0; row < count; row += 1) {
      writer.ensure(16, drawTitle);
      for (let column = 0; column < 2; column += 1) {
        const line = columns[column]?.[row];
        if (!line) continue;
        const x = M + column * columnWidth;
        if (row === 0) {
          writer.page.drawRectangle({ x, y: writer.y - 2, width: 9, height: 9,
            borderColor: INK, borderWidth: 0.7, color: WHITE });
        }
        drawBanglaText(writer.page, writer.font, line, {
          x: x + 14, y: writer.y, fontSize: 8, color: INK,
        });
      }
      writer.y -= 13;
    }
    writer.gap(3);
  }
  writer.gap(6);
}

function drawFooter(writer: PageWriter, input: InvoicePage1Input): void {
  const lines = wrapText(writer.font, input.footerNoteBn, 7.5, CONTENT_WIDTH);
  for (const line of lines) {
    writer.ensure(14);
    drawBanglaText(writer.page, writer.font, line, {
      x: M, y: writer.y, fontSize: 7.5, color: MUTED,
    });
    writer.gap(12);
  }
}

export async function buildInvoicePage1Pdf(
  input: InvoicePage1Input,
  options?: InvoicePage1Options,
): Promise<InvoicePage1Result> {
  const warnings: string[] = [];
  const design = options?.design ?? DEFAULT_PDF_DESIGN;
  // Embedding is async in pdf-lib; a broken logo falls back to the brand name only.
  let logoImage: PDFImage | undefined;
  const font = await loadBanglaFont();
  const doc = await PDFDocument.create();
  doc.setTitle(sanitizeText(`পঞ্চবিন্দু ইনভয়েস ${input.orderNo}`).slice(0, 120));
  doc.setSubject('Customer invoice and courier sticker');
  doc.setCreator('Panchabindu print engine');
  doc.setProducer('Panchabindu');
  doc.setCreationDate(new Date());

  const latin = await doc.embedFont(StandardFonts.Helvetica);
  const latinBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const writer = new PageWriter(doc, font, latin, latinBold, input.orderNo, {
    margin: M,
    palette: buildPalette(design.accentHex),
    fontScale: design.fontScale,
  });
  writer.newPage();
  if (options?.logoPng) {
    try {
      logoImage = await doc.embedPng(options.logoPng);
    } catch {
      warnings.push('ব্র্যান্ড লোগো এমবেড করা যায়নি: মনোগ্রাম ব্যবহার করা হয়েছে');
    }
  }
  if (design.showSection.businessHeader) {
    drawHeader(writer, input, design, logoImage);
  } else {
    drawPlainHeader(writer, input);
  }
  drawCustomerBlock(writer, input, design);
  if (design.showSection.items) await drawItems(writer, input, warnings, design);
  if (design.showSection.totals) drawTotals(writer, input, design);

  const codes: StickerCodes = { barcodePng: null, qrPng: null };
  if (input.orderNo.trim()) {
    try {
      const barcode = await bwipjs.toBuffer({
        bcid: 'code128',
        text: sanitizeText(input.orderNo),
        scale: 3,
        height: 10,
        includetext: false,
        backgroundcolor: 'FFFFFF',
      });
      codes.barcodePng = await doc.embedPng(barcode);
    } catch {
      warnings.push('বারকোড তৈরি করা যায়নি');
    }
  }

  const qrPayload = buildStickerQrPayload(input.courier.trackingUrl, input.courier.trustedTrackingOrigin ?? '');
  if (qrPayload) {
    try {
      const qr = await bwipjs.toBuffer({
        bcid: 'qrcode',
        text: qrPayload,
        scale: 4,
        backgroundcolor: 'FFFFFF',
      });
      codes.qrPng = await doc.embedPng(qr);
    } catch {
      warnings.push('QR কোড তৈরি করা যায়নি');
    }
  } else {
    warnings.push('সিকিউর ট্র্যাকিং লিংক নেই: স্টিকারে QR বাদ দেওয়া হয়েছে');
  }

  if (design.showSection.sticker) drawSticker(writer, input, codes);
  drawPackagingChecklist(writer, input, design);
  drawFooter(writer, input);

  const bytes = await doc.save();
  return { bytes, pageCount: writer.pageCount, warnings };
}
