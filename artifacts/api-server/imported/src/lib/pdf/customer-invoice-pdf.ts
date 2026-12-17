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
  WHITE,
  PageWriter,
  formatOrderDate,
  sanitizeText,
  type DensityProfile,
  type LayoutEvent,
  type PdfPalette,
} from './layout';
import { DEFAULT_PDF_DESIGN, hexToRgb01, type PdfDesignSettings } from './design';
import { formatInvoiceAddress, toBanglaDigitString } from './invoice-page1';
import {
  HERITAGE_BAMBOO_DARK,
  HERITAGE_BAMBOO_LIGHT,
  HERITAGE_CREAM,
  HERITAGE_GOLD,
  HERITAGE_GREEN,
  HERITAGE_INK,
  HERITAGE_RULE,
  drawBotanicalGroundedFooterStrip,
  drawBotanicalLeafSprig,
  drawHeritageParchmentBackdrop,
  drawTopBotanicalCanopy,
  drawWovenBambooHeaderBar,
} from './botanical-heritage-art';

/**
 * Dedicated Official Customer Invoice PDF Renderer (Botanical Heritage Design).
 *
 * Strictly customer-facing:
 * - NO Courier Box Sticker, NO cut lines, NO tracking barcode / consignment box, NO courier provider labels.
 * - NO internal admin, warehouse, QC checklist, fraud/risk, supplier/vendor, cost, or margin fields.
 *
 * Extra keys passed dynamically on an object are never read.
 */

const M = 36;
const CONTENT_WIDTH = A4.width - M * 2; // 523.28 pt

const ROW_STRIPE = rgb(0.968, 0.962, 0.942);
const EMERALD_BG = rgb(0.91, 0.968, 0.928);
const EMERALD_BORDER = rgb(0.14, 0.52, 0.28);
const EMERALD_INK = rgb(0.078, 0.36, 0.19);
const AMBER_BG = rgb(0.996, 0.962, 0.885);
const AMBER_BORDER = rgb(0.76, 0.49, 0.10);
const AMBER_INK = rgb(0.54, 0.30, 0.04);
const DISCOUNT_INK = rgb(0.68, 0.16, 0.16);

export interface CustomerInvoiceOnlyInput {
  orderNo: string;
  invoiceNo?: string;
  createdAtIso: string;
  orderStatusBn?: string;
  branding: {
    brandNameBn: string;
    brandNameEn: string;
    supportPhone: string;
    supportEmail?: string;
    senderAddressBn: string;
    websiteUrl?: string;
  };
  customer: {
    customerPublicId?: string;
    name: string;
    phone: string;
    recipientPhone?: string;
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
  totalWeightGrams?: number;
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
    refundAmountPoisha?: number;
    courierDeductionPoisha?: number;
    netPaidPoisha?: number;
    promoCode?: string | null;
  };
  payment: {
    methodBn: string;
    statusBn: string;
    statusCode?: string;
    reference?: string | null;
  };
  items: Array<{
    nameBn: string;
    variantBn: string;
    publicSku: string;
    quantity: number;
    unitPricePoisha: number;
    lineTotalPoisha: number;
    imagePng?: Uint8Array;
  }>;
  policies?: {
    returnPolicyBn?: string;
    supportInfoBn?: string;
    showPart1Policies?: boolean;
    showPart1PaymentRef?: boolean;
  };
  footerNoteBn: string;
}

export interface CustomerInvoiceOnlyOptions {
  design?: PdfDesignSettings;
  logoPng?: Uint8Array;
  observeLine?: (event: LayoutEvent) => void;
  density?: DensityProfile;
}

export interface CustomerInvoiceOnlyResult {
  bytes: Uint8Array;
  pageCount: number;
  warnings: string[];
}

function accentLuminance(accentHex: string): number {
  const accent = hexToRgb01(accentHex);
  if (!accent) return 0;
  return 0.2126 * accent.r + 0.7152 * accent.g + 0.0722 * accent.b;
}

function buildPalette(accentHex: string): PdfPalette {
  // Default UI color `#216bdb` maps cleanly into the Botanical Heritage green palette;
  // explicit admin color overrides still work naturally on headings & totals highlights.
  const isDefaultBlue = accentHex.trim().toLowerCase() === DEFAULT_PDF_DESIGN.accentHex.toLowerCase();
  const accent = isDefaultBlue ? null : hexToRgb01(accentHex);
  const brand = accent ? rgb(accent.r, accent.g, accent.b) : HERITAGE_GREEN;
  const darken = (factor: number) =>
    accent ? rgb(accent.r * factor, accent.g * factor, accent.b * factor) : HERITAGE_GREEN;
  const wash = accent
    ? rgb(0.955 + accent.r * 0.035, 0.96 + accent.g * 0.03, 0.95 + accent.b * 0.03)
    : HERITAGE_CREAM;
  return {
    ink: HERITAGE_INK,
    muted: MUTED,
    rule: HERITAGE_RULE,
    white: WHITE,
    brand,
    brandDark: darken(0.66),
    brandWash: wash,
    onBrand: !isDefaultBlue && accentLuminance(accentHex) > 0.6 ? INK : WHITE,
  };
}

function money(poisha: number): string {
  return formatPoishaToBdt(Math.round(poisha), 'bn');
}

function draw(
  writer: PageWriter,
  text: string,
  options: { x: number; y: number; fontSize: number; color: Color; maxWidth?: number; label?: string; kind?: LayoutEvent['kind'] },
) {
  const scaled = writer.size(options.fontSize);
  return drawBanglaText(writer.page, writer.font, text, {
    x: options.x,
    y: options.y,
    fontSize: scaled,
    color: options.color,
    maxWidth: options.maxWidth,
    onLine: options.kind
      ? (line) => writer.recordLine(options.kind!, options.label, line, options.x, options.y)
      : undefined,
  });
}

function drawRightBangla(
  writer: PageWriter,
  text: string,
  options: { xRight: number; y: number; fontSize: number; color: Color; label?: string; kind?: LayoutEvent['kind'] },
): number {
  const safe = sanitizeText(text);
  if (!safe) return 0;
  const scaled = writer.size(options.fontSize);
  const width = measureLine(writer.font, safe, scaled);
  const drawX = options.xRight - width;
  drawBanglaText(writer.page, writer.font, safe, {
    x: drawX,
    y: options.y,
    fontSize: scaled,
    color: options.color,
    onLine: options.kind
      ? (line) => writer.recordLine(options.kind!, options.label, line, drawX, options.y)
      : undefined,
  });
  return width;
}

function drawHeader(
  writer: PageWriter,
  input: CustomerInvoiceOnlyInput,
  design: PdfDesignSettings,
  logoImage: PDFImage | undefined,
): void {
  const { page, latinBold, palette } = writer;

  const badgeWidth = 178;
  const sideInset = 22; // Clear of left & right curving golden paddy sheaves
  const rightBoxX = A4.width - M - sideInset - badgeWidth;
  const orderText = sanitizeText(input.orderNo);
  const invoiceNoText = sanitizeText(input.invoiceNo);
  const dateText = formatOrderDate(input.createdAtIso);
  const statusText = sanitizeText(input.orderStatusBn);
  const orderLines = wrapText(writer.font, orderText, writer.size(9), badgeWidth - 8);
  const bandHeight = Math.max(
    88,
    66 + orderLines.length * 11 + (invoiceNoText ? 11 : 0) + (statusText ? 12 : 0),
  );

  const bandTop = A4.height - 14;
  const bandBottom = bandTop - bandHeight;
  drawTopBotanicalCanopy(page, bandBottom, 'full', palette.brand);

  // Left side: Brand Logo / Monogram + Brand Name + Tagline
  const logoBox = 38;
  let titleX = M + sideInset;
  const logoY = bandBottom + Math.max(18, (bandHeight - logoBox) / 2 - 4);
  if (design.logoPosition !== 'hidden') {
    const logoX =
      design.logoPosition === 'left'
        ? M + sideInset
        : design.logoPosition === 'center'
          ? (rightBoxX + M + sideInset - logoBox) / 2
          : rightBoxX - logoBox - 10;

    if (logoImage) {
      page.drawRectangle({
        x: logoX,
        y: logoY,
        width: logoBox,
        height: logoBox,
        color: WHITE,
        borderColor: HERITAGE_BAMBOO_DARK,
        borderWidth: 0.7,
      });
      const pad = 3.5;
      page.drawImage(logoImage, {
        x: logoX + pad,
        y: logoY + pad,
        width: logoBox - pad * 2,
        height: logoBox - pad * 2,
      });
    } else {
      // Stylized circular golden botanical seal when no PNG logo is supplied
      const cx = logoX + logoBox / 2;
      const cy = logoY + logoBox / 2;
      page.drawCircle({
        x: cx,
        y: cy,
        size: logoBox / 2 - 1,
        color: HERITAGE_BAMBOO_LIGHT,
        borderColor: palette.brand,
        borderWidth: 1.1,
      });
      page.drawCircle({
        x: cx,
        y: cy,
        size: logoBox / 2 - 4.5,
        borderColor: HERITAGE_GOLD,
        borderWidth: 0.6,
      });
      page.drawEllipse({ x: cx, y: cy + 3, xScale: 3.5, yScale: 7.5, color: palette.brand, opacity: 0.85 });
      page.drawEllipse({ x: cx - 5, y: cy - 1, xScale: 3.2, yScale: 6, color: HERITAGE_GOLD, opacity: 0.85 });
      page.drawEllipse({ x: cx + 5, y: cy - 1, xScale: 3.2, yScale: 6, color: HERITAGE_GOLD, opacity: 0.85 });
    }
    if (design.logoPosition === 'left') {
      titleX = M + sideInset + logoBox + 10;
    }
  }

  const leftMaxWidth = Math.max(135, rightBoxX - titleX - 10);
  const brandBn = sanitizeText(input.branding.brandNameBn) || 'পঞ্চবিন্দু';
  const brandEn = sanitizeText(input.branding.brandNameEn || 'Panchabindu').toUpperCase();

  const brandDraw = draw(writer, brandBn, {
    x: titleX,
    y: bandTop - 27,
    fontSize: 16,
    color: palette.brandDark,
    maxWidth: leftMaxWidth,
    kind: 'identity',
    label: 'header-brand',
  });

  const subY = Math.min(bandTop - 42, brandDraw.lastBaselineY - 12);
  page.drawText(`${brandEn}  ·  CUSTOMER INVOICE`, {
    x: titleX,
    y: subY,
    size: writer.size(6.6),
    font: latinBold,
    color: HERITAGE_BAMBOO_DARK,
  });

  const supportParts = [
    input.branding.supportPhone
      ? `হেল্পলাইন: ${toBanglaDigitString(sanitizeText(input.branding.supportPhone))}`
      : '',
    input.branding.supportEmail ? sanitizeText(input.branding.supportEmail) : '',
  ].filter(Boolean);
  const tagline = supportParts.length
    ? `বাংলার ঐতিহ্যবাহী পণ্য  ·  ${supportParts.join(' · ')}`
    : 'ক্রেতার অফিসিয়াল ইনভয়েস কপি';

  draw(writer, tagline, {
    x: titleX,
    y: subY - 13,
    fontSize: 7.5,
    color: MUTED,
    maxWidth: leftMaxWidth,
    kind: 'identity',
    label: 'header-support',
  });

  // Right side: Bold INVOICE / ইনভয়েস title + metadata
  const rightEdge = A4.width - M - sideInset;
  const invTitle = 'INVOICE';
  const invTitleSize = writer.size(16);
  const invTitleW = latinBold.widthOfTextAtSize(invTitle, invTitleSize);
  page.drawText(invTitle, {
    x: rightEdge - invTitleW,
    y: bandTop - 29,
    size: invTitleSize,
    font: latinBold,
    color: palette.brandDark,
  });
  drawRightBangla(writer, 'অফিসিয়াল ক্রেতা ইনভয়েস', {
    xRight: rightEdge,
    y: bandTop - 41,
    fontSize: 7.4,
    color: HERITAGE_BAMBOO_DARK,
  });

  const ordDraw = drawRightBangla(writer, `অর্ডার: ${orderText}`, {
    xRight: rightEdge,
    y: bandTop - 54,
    fontSize: 8.6,
    color: HERITAGE_INK,
    kind: 'identity',
    label: 'header-order',
  });

  let infoY = bandTop - 54 - (ordDraw > 0 ? 12 : 12);
  if (invoiceNoText && invoiceNoText !== orderText) {
    drawRightBangla(writer, `ইনভয়েস নং: ${invoiceNoText}`, {
      xRight: rightEdge,
      y: infoY,
      fontSize: 7.4,
      color: palette.brandDark,
      kind: 'identity',
      label: 'header-invoice',
    });
    infoY -= 11;
  }

  drawRightBangla(writer, `তারিখ: ${dateText}`, {
    xRight: rightEdge,
    y: infoY,
    fontSize: 7.2,
    color: MUTED,
    kind: 'identity',
    label: 'header-date',
  });

  if (statusText) {
    drawRightBangla(writer, `অবস্থা: ${statusText}`, {
      xRight: rightEdge,
      y: infoY - 10.5,
      fontSize: 7.3,
      color: palette.brandDark,
      kind: 'value',
      label: 'অবস্থা',
    });
  }

  writer.y = bandBottom - 14;
}

function drawPlainHeader(writer: PageWriter, input: CustomerInvoiceOnlyInput): void {
  const { page, palette } = writer;
  draw(writer, sanitizeText(input.branding.brandNameBn) || 'পঞ্চবিন্দু', {
    x: M,
    y: A4.height - M - 4,
    fontSize: 13.5,
    color: INK,
    maxWidth: CONTENT_WIDTH - 190,
    kind: 'identity',
    label: 'plain-brand',
  });
  const identity = drawBanglaText(
    page,
    writer.font,
    `কাস্টমার ইনভয়েস · অর্ডার: ${sanitizeText(input.orderNo)} · ${formatOrderDate(input.createdAtIso)}`,
    {
      x: M,
      y: A4.height - M - 22,
      fontSize: writer.size(8.2),
      color: palette.muted,
      maxWidth: CONTENT_WIDTH,
      onLine: (line) => writer.recordIdentity('plain-header', line, M, A4.height - M - 22),
    },
  );
  writer.y = identity.lastBaselineY - 8;
  writer.hr(palette.rule, 0.8);
  writer.gap(12);
}

function drawCustomerAndPaymentCards(
  writer: PageWriter,
  input: CustomerInvoiceOnlyInput,
  design: PdfDesignSettings,
): void {
  const { font, palette } = writer;
  const gap = 14;
  const leftW = 264;
  const rightW = CONTENT_WIDTH - leftW - gap; // 245.28 pt
  const leftX = M;
  const rightX = M + leftW + gap;
  const leftInnerW = leftW - 24;
  const rightInnerW = rightW - 24;

  const formattedAddress = formatInvoiceAddress(input.address);
  const fullAddress = formattedAddress.address;
  const customerPublicId = sanitizeText(input.customer.customerPublicId);
  const recipientPhone =
    input.customer.recipientPhone &&
    input.customer.recipientPhone.trim() !== input.customer.phone.trim()
      ? sanitizeText(input.customer.recipientPhone)
      : '';
  const alternate = design.showField.customerAlternatePhone ? input.customer.alternatePhone : undefined;
  const phoneDisplay = alternate
    ? `${toBanglaDigitString(input.customer.phone)} · বিকল্প: ${toBanglaDigitString(alternate)}`
    : toBanglaDigitString(input.customer.phone);
  const recipientPhoneLine = recipientPhone
    ? `প্রাপকের মোবাইল: ${toBanglaDigitString(recipientPhone)}`
    : '';
  const extras = [
    design.showField.customerCarrier ? input.customer.mobileCarrier : undefined,
    design.showField.customerEmail ? input.customer.email : undefined,
  ]
    .filter(Boolean)
    .join(' · ');
  const customerTypeBadge =
    input.customer.customerTypeBn && design.showField.customerType
      ? sanitizeText(input.customer.customerTypeBn)
      : '';
  const weightLine =
    input.totalWeightGrams && input.totalWeightGrams > 0
      ? `মোট পার্সেল ওজন: ${toBanglaDigitString((input.totalWeightGrams / 1000).toFixed(2))} কেজি`
      : '';
  const landmarkLine = formattedAddress.landmark ? `ল্যান্ডমার্ক: ${formattedAddress.landmark}` : '';

  const lineCount = (text: string, size: number, w: number) =>
    text ? wrapText(font, sanitizeText(text), writer.size(size), w).length : 0;

  const leftHeight =
    26 +
    Math.max(1, lineCount(input.customer.name, 10.5, leftInnerW)) * 13 +
    (customerPublicId ? 12 : 0) +
    Math.max(1, lineCount(phoneDisplay, 9, leftInnerW)) * 11.5 +
    (recipientPhoneLine ? 11.5 : 0) +
    (extras ? lineCount(extras, 7.8, leftInnerW) * 10.5 : 0) +
    (customerTypeBadge ? 17 : 0) +
    12 +
    Math.max(1, lineCount(fullAddress, 8.6, leftInnerW)) * 11.5 +
    (landmarkLine ? lineCount(landmarkLine, 7.6, leftInnerW) * 10 + 2 : 0) +
    (weightLine ? 12 : 0) +
    10;

  const showPaymentRef = input.policies?.showPart1PaymentRef !== false;
  const paymentRefValue = showPaymentRef && input.payment.reference ? sanitizeText(input.payment.reference) : '';
  const totalUnits = input.items.reduce((sum, item) => sum + item.quantity, 0);
  const senderAddress = sanitizeText(input.branding.senderAddressBn);
  const rightRows: Array<{ label: string; value: string; isBadge?: boolean }> = [
    ...(senderAddress ? [{ label: 'প্রেরক (FROM)', value: `${sanitizeText(input.branding.brandNameBn) || 'পঞ্চবিন্দু'}, ${senderAddress}` }] : []),
    { label: 'পেমেন্ট মাধ্যম', value: sanitizeText(input.payment.methodBn) || '—' },
    { label: 'পেমেন্ট অবস্থা', value: sanitizeText(input.payment.statusBn) || '—', isBadge: true },
    ...(paymentRefValue ? [{ label: 'ট্রানজ্যাকশন নং', value: paymentRefValue }] : []),
    ...(input.totals.promoCode ? [{ label: 'প্রোমো কোড', value: sanitizeText(input.totals.promoCode) }] : []),
    ...(input.orderStatusBn ? [{ label: 'অর্ডার অবস্থা', value: sanitizeText(input.orderStatusBn) }] : []),
    {
      label: 'অর্ডার আইটেম',
      value: `${toBanglaDigitString(totalUnits)} টি (${toBanglaDigitString(input.items.length)} ধরন)`,
    },
  ];
  const rightValW = rightInnerW - 86;
  const rightRowsHeight = rightRows.reduce((acc, row) => {
    const lines = Math.max(1, lineCount(row.value, 8.2, rightValW));
    return acc + lines * 11.5 + (row.isBadge ? 5 : 2);
  }, 0);
  const rightHeight = 28 + rightRowsHeight + 10;

  const cardHeight = Math.max(114, leftHeight, rightHeight);

  if (cardHeight + 16 > A4.height - 2 * M - 60) {
    writer.sectionTitle('গ্রাহক ও ডেলিভারি ঠিকানা', palette.brandDark, palette.brandWash);
    writer.keyValue('গ্রাহকের নাম', input.customer.name);
    if (customerPublicId) writer.keyValue('গ্রাহক আইডি', customerPublicId);
    writer.keyValue('মোবাইল নম্বর', phoneDisplay);
    if (recipientPhoneLine) writer.keyValue('প্রাপকের মোবাইল', toBanglaDigitString(recipientPhone));
    if (extras) writer.keyValue('যোগাযোগ', extras);
    writer.keyValue('সম্পূর্ণ ঠিকানা', fullAddress);
    if (landmarkLine) writer.keyValue('ল্যান্ডমার্ক', formattedAddress.landmark);
    if (weightLine) writer.keyValue('পার্সেল ওজন', weightLine.replace('মোট পার্সেল ওজন: ', ''));
    writer.gap(8);
    writer.sectionTitle('বিক্রেতা ও পেমেন্ট বিবরণ', palette.brandDark, palette.brandWash);
    for (const row of rightRows) writer.keyValue(row.label, row.value);
    writer.gap(12);
    return;
  }

  writer.ensure(cardHeight + 14);
  const page = writer.page;
  const top = writer.y;

  // Botanical leaf sprigs flanking the Bill To & From cards
  drawBotanicalLeafSprig(page, M - 6, top, top - cardHeight, 'left');
  drawBotanicalLeafSprig(page, A4.width - M + 6, top, top - cardHeight, 'right');

  // Left Card: BILL TO (Customer & Delivery Address)
  page.drawRectangle({
    x: leftX,
    y: top - cardHeight,
    width: leftW,
    height: cardHeight,
    color: palette.brandWash,
    borderColor: HERITAGE_RULE,
    borderWidth: 0.75,
  });
  page.drawRectangle({
    x: leftX,
    y: top - 2.5,
    width: leftW,
    height: 2.5,
    color: palette.brand,
  });

  // Right Card: FROM & PAYMENT
  page.drawRectangle({
    x: rightX,
    y: top - cardHeight,
    width: rightW,
    height: cardHeight,
    color: WHITE,
    borderColor: HERITAGE_RULE,
    borderWidth: 0.75,
  });
  page.drawRectangle({
    x: rightX,
    y: top - 2.5,
    width: rightW,
    height: 2.5,
    color: HERITAGE_BAMBOO_DARK,
  });

  // Left Card Content
  let ly = top - 15.5;
  const lx = leftX + 12;
  draw(writer, 'প্রাপক ও ঠিকানা (BILL TO)', {
    x: lx,
    y: ly,
    fontSize: 7.6,
    color: palette.brandDark,
    kind: 'label',
    label: 'section-customer',
  });
  ly -= 14.5;
  const nameDraw = draw(writer, sanitizeText(input.customer.name), {
    x: lx,
    y: ly,
    fontSize: 10.5,
    color: HERITAGE_INK,
    maxWidth: leftInnerW,
    kind: 'value',
    label: 'গ্রাহকের নাম',
  });
  ly = Math.min(ly, nameDraw.lastBaselineY) - 11.5;
  if (customerPublicId) {
    const idDraw = draw(writer, `গ্রাহক আইডি: ${customerPublicId}`, {
      x: lx,
      y: ly,
      fontSize: 8,
      color: palette.brandDark,
      maxWidth: leftInnerW,
      kind: 'identity',
      label: 'customer-public-id',
    });
    ly = idDraw.lastBaselineY - 11.5;
  }
  const phoneDraw = draw(writer, `মোবাইল: ${phoneDisplay}`, {
    x: lx,
    y: ly,
    fontSize: 8.8,
    color: HERITAGE_INK,
    maxWidth: leftInnerW,
    kind: 'value',
    label: 'মোবাইল',
  });
  ly = phoneDraw.lastBaselineY;

  if (recipientPhoneLine) {
    ly -= 11;
    const recDraw = draw(writer, recipientPhoneLine, {
      x: lx,
      y: ly,
      fontSize: 8.2,
      color: palette.brandDark,
      maxWidth: leftInnerW,
      kind: 'value',
      label: 'প্রাপকের মোবাইল',
    });
    ly = recDraw.lastBaselineY;
  }

  if (extras) {
    ly -= 11;
    const extDraw = draw(writer, extras, {
      x: lx,
      y: ly,
      fontSize: 7.8,
      color: MUTED,
      maxWidth: leftInnerW,
      kind: 'value',
      label: 'যোগাযোগ',
    });
    ly = extDraw.lastBaselineY;
  }

  if (customerTypeBadge) {
    ly -= 15;
    const bw = Math.min(leftInnerW, measureLine(font, customerTypeBadge, writer.size(7)) + 12);
    page.drawRectangle({
      x: lx,
      y: ly - 3,
      width: bw,
      height: 13,
      color: palette.brand,
    });
    draw(writer, customerTypeBadge, {
      x: lx + 6,
      y: ly,
      fontSize: 7,
      color: palette.onBrand,
      kind: 'value',
      label: 'গ্রাহকের ধরন',
    });
    ly -= 4;
  }

  ly -= 8;
  page.drawLine({
    start: { x: lx, y: ly },
    end: { x: leftX + leftW - 12, y: ly },
    thickness: 0.5,
    color: HERITAGE_RULE,
  });
  ly -= 12;

  const addrDraw = draw(writer, fullAddress, {
    x: lx,
    y: ly,
    fontSize: 8.6,
    color: HERITAGE_INK,
    maxWidth: leftInnerW,
    kind: 'value',
    label: 'ডেলিভারি ঠিকানা',
  });
  ly = addrDraw.lastBaselineY;

  if (landmarkLine) {
    ly -= 10.5;
    const lmDraw = draw(writer, landmarkLine, {
      x: lx,
      y: ly,
      fontSize: 7.6,
      color: MUTED,
      maxWidth: leftInnerW,
      kind: 'value',
      label: 'ল্যান্ডমার্ক',
    });
    ly = lmDraw.lastBaselineY;
  }

  if (weightLine) {
    ly -= 11;
    draw(writer, weightLine, {
      x: lx,
      y: ly,
      fontSize: 7.6,
      color: MUTED,
      maxWidth: leftInnerW,
      kind: 'value',
      label: 'পার্সেল ওজন',
    });
  }

  // Right Card Content
  let ry = top - 15.5;
  const rx = rightX + 12;
  draw(writer, 'বিক্রেতা ও পেমেন্ট তথ্য (FROM & PAYMENT)', {
    x: rx,
    y: ry,
    fontSize: 7.6,
    color: HERITAGE_BAMBOO_DARK,
    kind: 'label',
    label: 'section-payment',
  });
  ry -= 15.5;

  const isPaid =
    input.payment.statusCode === 'paid' ||
    input.payment.statusBn === 'পরিশোধিত' ||
    input.totals.codCollectablePoisha <= 0;

  for (const row of rightRows) {
    draw(writer, row.label, {
      x: rx,
      y: ry,
      fontSize: 7.7,
      color: MUTED,
      kind: 'label',
      label: row.label,
    });
    if (row.isBadge) {
      const valText = row.value;
      const badgeW = Math.min(rightValW, measureLine(font, valText, writer.size(7.5)) + 12);
      page.drawRectangle({
        x: rx + 86,
        y: ry - 3.5,
        width: badgeW,
        height: 13.5,
        color: isPaid ? EMERALD_BG : AMBER_BG,
        borderColor: isPaid ? EMERALD_BORDER : AMBER_BORDER,
        borderWidth: 0.6,
      });
      draw(writer, valText, {
        x: rx + 92,
        y: ry,
        fontSize: 7.5,
        color: isPaid ? EMERALD_INK : AMBER_INK,
        kind: 'value',
        label: row.label,
      });
      ry -= 15.5;
    } else {
      const vDraw = draw(writer, row.value, {
        x: rx + 86,
        y: ry,
        fontSize: 8.1,
        color: HERITAGE_INK,
        maxWidth: rightValW,
        kind: 'value',
        label: row.label,
      });
      ry = vDraw.lastBaselineY - 12;
    }
  }

  writer.y = top - cardHeight - Math.max(12, design.sectionGapPt * 0.85);
}

const COL = { index: 28, item: 266, qty: 46, unit: 88 } as const;
const HEADER_HEIGHT = 22;

function drawItemTableHeader(writer: PageWriter): void {
  const { page, font } = writer;
  const top = writer.y;
  drawWovenBambooHeaderBar(page, M, top - HEADER_HEIGHT, CONTENT_WIDTH, HEADER_HEIGHT);
  const baseline = top - 14.2;
  const qtyX = M + COL.index + COL.item + 4;
  const unitRight = qtyX + COL.qty + COL.unit - 8;
  const totalRight = A4.width - M - 8;

  drawBanglaText(page, font, 'ক্রম', { x: M + 8, y: baseline, fontSize: 7.6, color: HERITAGE_INK });
  drawBanglaText(page, font, 'পণ্য ও বিবরণ', { x: M + COL.index + 6, y: baseline, fontSize: 7.6, color: HERITAGE_INK });
  drawBanglaText(page, font, 'পরিমাণ', { x: qtyX, y: baseline, fontSize: 7.6, color: HERITAGE_INK });
  const unitW = measureLine(font, 'একক মূল্য', 7.6);
  drawBanglaText(page, font, 'একক মূল্য', { x: unitRight - unitW, y: baseline, fontSize: 7.6, color: HERITAGE_INK });
  const totalW = measureLine(font, 'মোট মূল্য', 7.6);
  drawBanglaText(page, font, 'মোট মূল্য', { x: totalRight - totalW, y: baseline, fontSize: 7.6, color: HERITAGE_INK });
  writer.y = top - HEADER_HEIGHT;
}

async function drawItemsTable(
  writer: PageWriter,
  input: CustomerInvoiceOnlyInput,
  warnings: string[],
  design: PdfDesignSettings,
): Promise<void> {
  const { font, palette } = writer;
  writer.ensure(HEADER_HEIGHT + 44);

  draw(writer, 'অর্ডারকৃত পণ্যের তালিকা', {
    x: M,
    y: writer.y,
    fontSize: 9.5,
    color: palette.brandDark,
    kind: 'label',
    label: 'section-items',
  });
  drawRightBangla(writer, 'মূল্য: বাংলাদেশি টাকা (BDT)', {
    xRight: A4.width - M,
    y: writer.y,
    fontSize: 7.3,
    color: MUTED,
  });
  writer.y -= 10;

  const tableSectionTop = writer.y;
  drawItemTableHeader(writer);

  const borderColor = hexToRgb01(design.table.borderHex);
  const rowRule = borderColor ? rgb(borderColor.r, borderColor.g, borderColor.b) : HERITAGE_RULE;

  for (const [index, item] of input.items.entries()) {
    const name = sanitizeText(item.nameBn) || 'পণ্য';
    const variant = design.showField.itemVariant ? sanitizeText(item.variantBn) : '';
    const sku = design.showField.itemSku ? sanitizeText(item.publicSku) : '';
    const hasThumb = Boolean(item.imagePng && design.showField.itemThumbnail);

    const thumbBox = 28;
    const textColWidth = COL.item - 14 - (hasThumb ? thumbBox + 8 : 0);
    const nameSize = writer.size(8.8);
    const variantSize = writer.size(7.6);
    const skuSize = writer.size(6.8);
    const nameLH = nameSize * 1.24;
    const variantLH = variantSize * 1.18;

    const nameLines = wrapText(font, name, nameSize, textColWidth);
    const variantLines = variant ? wrapText(font, variant, variantSize, textColWidth) : [];
    const paddingExtra = Math.max(0, (design.table.rowPaddingPt - DEFAULT_PDF_DESIGN.table.rowPaddingPt) * 1.8);
    const skuFits = !sku || (/^[\x20-\x7e]+$/.test(sku) && writer.latin.widthOfTextAtSize(sku, skuSize) <= textColWidth);

    const textBlockH =
      nameLines.length * nameLH +
      (variantLines.length ? variantLines.length * variantLH + 2 : 0) +
      (sku ? skuSize * 1.35 + 2 : 0);
    const rowHeight = Math.max(
      hasThumb ? thumbBox + 12 + paddingExtra : 26 + paddingExtra,
      textBlockH + 14 + paddingExtra,
    );

    if (rowHeight + HEADER_HEIGHT + 8 > A4.height - 2 * M - 60 || !skuFits) {
      if (hasThumb && item.imagePng) {
        try {
          const isJpeg = item.imagePng[0] === 0xff && item.imagePng[1] === 0xd8;
          const image = await (isJpeg
            ? writer.doc.embedJpg(Uint8Array.from(item.imagePng))
            : writer.doc.embedPng(item.imagePng));
          writer.ensure(34);
          writer.page.drawImage(image, { x: M, y: writer.y - 26, width: 26, height: 26 });
          writer.gap(30);
        } catch {
          warnings.push(`আইটেম ${index + 1}: পণ্যের ছবি যোগ করা যায়নি`);
        }
      }
      writer.keyValue(`পণ্য ${toBanglaDigitString(index + 1)}`, name);
      if (variant) writer.keyValue('রং / সাইজ', variant);
      if (sku) writer.keyValue('SKU', sku);
      writer.keyValue('পরিমাণ', toBanglaDigitString(item.quantity));
      writer.keyValue('একক মূল্য', money(item.unitPricePoisha));
      writer.keyValue('মোট মূল্য', money(item.lineTotalPoisha));
      writer.hr(rowRule, Math.max(0.4, design.table.borderWidthPt));
      continue;
    }

    writer.ensure(rowHeight + 4, () => drawItemTableHeader(writer));
    const page = writer.page;
    const top = writer.y;

    page.drawRectangle({
      x: M,
      y: top - rowHeight,
      width: CONTENT_WIDTH,
      height: rowHeight,
      color: index % 2 === 1 ? ROW_STRIPE : WHITE,
    });
    // Crisp side framing lines for the table body
    page.drawLine({
      start: { x: M, y: top },
      end: { x: M, y: top - rowHeight },
      thickness: 0.65,
      color: HERITAGE_BAMBOO_DARK,
      opacity: 0.45,
    });
    page.drawLine({
      start: { x: A4.width - M, y: top },
      end: { x: A4.width - M, y: top - rowHeight },
      thickness: 0.65,
      color: HERITAGE_BAMBOO_DARK,
      opacity: 0.45,
    });

    const firstBaseline = top - 13 - paddingExtra * 0.4;
    drawBanglaText(page, font, toBanglaDigitString(index + 1), {
      x: M + 10,
      y: firstBaseline,
      fontSize: writer.size(8),
      color: MUTED,
    });

    const itemX = M + COL.index + 6;
    let textX = itemX;

    if (hasThumb && item.imagePng) {
      try {
        const isJpeg = item.imagePng[0] === 0xff && item.imagePng[1] === 0xd8;
        const image: PDFImage = await (isJpeg
          ? writer.doc.embedJpg(Uint8Array.from(item.imagePng))
          : writer.doc.embedPng(item.imagePng));
        const frameY = top - 6 - thumbBox - paddingExtra * 0.3;
        page.drawRectangle({
          x: itemX,
          y: frameY,
          width: thumbBox,
          height: thumbBox,
          color: WHITE,
          borderColor: HERITAGE_RULE,
          borderWidth: 0.6,
        });
        page.drawImage(image, {
          x: itemX + 2,
          y: frameY + 2,
          width: thumbBox - 4,
          height: thumbBox - 4,
        });
        textX = itemX + thumbBox + 8;
      } catch {
        warnings.push(`আইটেম ${index + 1}: পণ্যের ছবি যোগ করা যায়নি`);
      }
    }

    let cursorY = firstBaseline;
    for (const line of nameLines) {
      drawBanglaText(page, font, line, {
        x: textX,
        y: cursorY,
        fontSize: nameSize,
        color: HERITAGE_INK,
        onLine: (drawn) => writer.recordLine('value', `আইটেম-${index + 1}`, drawn, textX, cursorY),
      });
      cursorY -= nameLH;
    }
    if (variantLines.length) {
      cursorY -= 1;
      for (const line of variantLines) {
        drawBanglaText(page, font, line, {
          x: textX,
          y: cursorY,
          fontSize: variantSize,
          color: MUTED,
        });
        cursorY -= variantLH;
      }
    }
    if (sku) {
      page.drawText(`SKU: ${sku}`, {
        x: textX,
        y: cursorY - 1,
        size: skuSize,
        font: writer.latin,
        color: MUTED,
      });
    }

    const qtyX = M + COL.index + COL.item + 12;
    const unitRight = M + COL.index + COL.item + COL.qty + COL.unit - 8;
    const totalRight = A4.width - M - 8;

    drawBanglaText(page, font, `${toBanglaDigitString(item.quantity)} টি`, {
      x: qtyX,
      y: firstBaseline,
      fontSize: writer.size(8.4),
      color: HERITAGE_INK,
    });
    drawRightBangla(writer, money(item.unitPricePoisha), {
      xRight: unitRight,
      y: firstBaseline,
      fontSize: 8.4,
      color: HERITAGE_INK,
    });
    drawRightBangla(writer, money(item.lineTotalPoisha), {
      xRight: totalRight,
      y: firstBaseline,
      fontSize: 8.8,
      color: HERITAGE_INK,
    });

    writer.y = top - rowHeight;
    if (design.table.borderWidthPt > 0) {
      writer.hr(rowRule, design.table.borderWidthPt);
    }
  }

  if (input.items.length === 0) {
    writer.y -= 20;
    drawBanglaText(writer.page, font, 'এই অর্ডারে কোনো পণ্য লাইন পাওয়া যায়নি।', {
      x: M + 8,
      y: writer.y,
      fontSize: 8.5,
      color: MUTED,
    });
    writer.y -= 14;
    writer.hr(rowRule, 0.6);
  }

  // Leaf trim flanking the outer table edges on the finishing page
  if (tableSectionTop > writer.y + 18) {
    drawBotanicalLeafSprig(writer.page, M - 6, tableSectionTop, writer.y, 'left');
    drawBotanicalLeafSprig(writer.page, A4.width - M + 6, tableSectionTop, writer.y, 'right');
  }

  writer.gap(Math.max(12, design.sectionGapPt * 0.9));
}

function drawBottomSummaryAndPolicies(
  writer: PageWriter,
  input: CustomerInvoiceOnlyInput,
  design: PdfDesignSettings,
): void {
  const { font, palette } = writer;
  const gap = 14;
  const leftW = 264;
  const rightW = CONTENT_WIDTH - leftW - gap; // 245.28 pt
  const leftX = M;
  const rightX = M + leftW + gap;
  const leftInnerW = leftW - 22;

  const showNote = design.showField.customerNote !== false && Boolean(input.notesBn?.trim());
  const noteText = showNote ? sanitizeText(input.notesBn) : '';
  const noteLines = noteText ? wrapText(font, noteText, writer.size(8.2), leftInnerW) : [];

  const showPolicies = input.policies?.showPart1Policies !== false;
  const returnPolicy = showPolicies
    ? sanitizeText(
        input.policies?.returnPolicyBn?.trim() ||
          'পণ্য গ্রহণের ৭ দিনের মধ্যে আনবক্সিং ভিডিওসহ রিটার্ন বা এক্সচেঞ্জের আবেদন করা যাবে।',
      )
    : '';
  const returnLines = returnPolicy ? wrapText(font, returnPolicy, writer.size(7.8), leftInnerW) : [];

  const supportInfo = showPolicies
    ? sanitizeText(
        input.policies?.supportInfoBn?.trim() ||
          (input.branding.supportPhone
            ? `হেল্পলাইন: ${toBanglaDigitString(input.branding.supportPhone)}${
                input.branding.supportEmail ? ` · ইমেইল: ${input.branding.supportEmail}` : ''
              }`
            : ''),
      )
    : '';
  const senderLine = showPolicies && input.branding.senderAddressBn
    ? sanitizeText(`${input.branding.brandNameBn} — ${input.branding.senderAddressBn}`)
    : '';
  const supportCombined = [supportInfo, senderLine].filter(Boolean).join('\n');
  const supportLines = supportCombined
    ? supportCombined
        .split('\n')
        .flatMap((part) => wrapText(font, part, writer.size(7.8), leftInnerW))
    : [];

  const thankYouLine = `ধন্যবাদ! ${sanitizeText(input.branding.brandNameBn) || 'পঞ্চবিন্দু'}র সাথে বাংলার ঐতিহ্যকে ভালোবাসার জন্য।`;
  const thankYouLines = wrapText(font, thankYouLine, writer.size(7.8), leftInnerW);

  const customFields = design.customFields.filter((f) => f.showOnPage1);

  const noteCardH = noteLines.length ? 24 + noteLines.length * 11 + 8 : 0;
  const returnCardH = returnLines.length ? 24 + returnLines.length * 10.5 + 8 : 0;
  const supportCardH = supportLines.length ? 24 + supportLines.length * 10.5 + 8 : 0;
  const thankCardH = 14 + thankYouLines.length * 10.5;
  const leftTotalH =
    (noteCardH ? noteCardH + 8 : 0) +
    (returnCardH ? returnCardH + 8 : 0) +
    (supportCardH ? supportCardH + 8 : 0) +
    thankCardH;

  // Financial card calculations
  const finRows: Array<{ label: string; value: number; negative?: boolean }> = [
    { label: 'সাব-টোটাল (Subtotal)', value: input.totals.subtotalPoisha },
    ...(input.totals.productDiscountPoisha > 0
      ? [{ label: 'পণ্য ছাড়', value: -input.totals.productDiscountPoisha, negative: true }]
      : []),
    ...(input.totals.couponDiscountPoisha > 0
      ? [
          {
            label: input.totals.promoCode ? `কুপন ছাড় (${sanitizeText(input.totals.promoCode)})` : 'কুপন ছাড়',
            value: -input.totals.couponDiscountPoisha,
            negative: true,
          },
        ]
      : []),
    { label: 'ডেলিভারি চার্জ', value: input.totals.deliveryChargePoisha },
    ...(input.totals.additionalChargePoisha > 0
      ? [{ label: 'অতিরিক্ত চার্জ', value: input.totals.additionalChargePoisha }]
      : []),
  ];

  const refundAmount = Math.max(0, Math.round(input.totals.refundAmountPoisha ?? 0));
  const courierDeduction = Math.max(0, Math.round(input.totals.courierDeductionPoisha ?? 0));
  const hasRefundSummary =
    refundAmount > 0 ||
    courierDeduction > 0 ||
    typeof input.totals.netPaidPoisha === 'number';
  const netPaid =
    typeof input.totals.netPaidPoisha === 'number'
      ? Math.max(0, Math.round(input.totals.netPaidPoisha))
      : Math.max(0, input.totals.totalPayablePoisha - refundAmount);

  const refundRows: Array<{ label: string; value: number; negative?: boolean; accent?: boolean }> = [];
  if (refundAmount > 0) {
    refundRows.push({ label: 'রিফান্ড সমন্বয়', value: -refundAmount, negative: true });
  }
  if (courierDeduction > 0) {
    refundRows.push({ label: 'কুরিয়ার চার্জ কর্তন', value: courierDeduction });
  }
  if (hasRefundSummary) {
    refundRows.push({ label: 'নিট পরিশোধিত', value: netPaid, accent: true });
  }

  const finHeaderH = 21;
  const finBodyH = finRows.length * 15.5 + 8;
  const grandBarH = 24;
  const advRowH = 19;
  const refundBlockH = refundRows.length > 0 ? refundRows.length * 14.5 + 8 : 0;
  const settlementH = 38;
  const rightCardH = finHeaderH + finBodyH + grandBarH + advRowH + refundBlockH + settlementH + 14;

  const blockHeight = Math.max(leftTotalH, rightCardH);

  if (blockHeight + 12 > A4.height - 2 * M - 60) {
    writer.sectionTitle('বিল ও পেমেন্ট হিসাব', palette.brandDark, palette.brandWash);
    for (const r of finRows) {
      writer.keyValue(r.label, r.negative ? `− ${money(Math.abs(r.value))}` : money(r.value));
    }
    writer.keyValue(design.labels.page1GrandTotal, money(input.totals.totalPayablePoisha));
    writer.keyValue('অগ্রিম পরিশোধিত', money(input.totals.advancePaidPoisha));
    for (const r of refundRows) {
      writer.keyValue(r.label, r.negative ? `− ${money(Math.abs(r.value))}` : money(r.value));
    }
    writer.keyValue(
      input.totals.codCollectablePoisha > 0 ? 'ডেলিভারিতে প্রদেয় (COD)' : 'অবশিষ্ট প্রদেয়',
      money(Math.max(0, input.totals.codCollectablePoisha)),
    );
    if (noteText) {
      writer.gap(8);
      writer.sectionTitle('পণ্য গ্রহণের নির্দেশনা', palette.brandDark, palette.brandWash);
      writer.paragraph(noteText, { fontSize: 8.4 });
    }
    if (returnPolicy) {
      writer.gap(8);
      writer.sectionTitle('রিটার্ন ও এক্সচেঞ্জ নীতিমালা', palette.brandDark, palette.brandWash);
      writer.paragraph(returnPolicy, { fontSize: 8 });
    }
    if (supportCombined) {
      writer.gap(8);
      writer.sectionTitle('গ্রাহক সহায়তা', palette.brandDark, palette.brandWash);
      writer.paragraph(supportCombined, { fontSize: 8 });
    }
  } else {
    writer.ensure(blockHeight + 10);
    const page = writer.page;
    const top = writer.y;

    // 1. Left Column: Instructions, Return Policy, Support Card, Thank You Heritage Strip
    let ly = top;
    if (noteCardH > 0) {
      page.drawRectangle({
        x: leftX,
        y: ly - noteCardH,
        width: leftW,
        height: noteCardH,
        color: palette.brandWash,
        borderColor: HERITAGE_RULE,
        borderWidth: 0.65,
      });
      page.drawRectangle({
        x: leftX,
        y: ly - noteCardH,
        width: 3,
        height: noteCardH,
        color: palette.brand,
      });
      draw(writer, 'পণ্য গ্রহণের বিশেষ নির্দেশনা', {
        x: leftX + 10,
        y: ly - 14,
        fontSize: 7.8,
        color: palette.brandDark,
        kind: 'label',
        label: 'পণ্য গ্রহণের নির্দেশনা',
      });
      let ny = ly - 26;
      for (const line of noteLines) {
        draw(writer, line, {
          x: leftX + 10,
          y: ny,
          fontSize: 8.1,
          color: HERITAGE_INK,
          kind: 'paragraph',
        });
        ny -= 11;
      }
      ly -= noteCardH + 8;
    }

    if (returnCardH > 0) {
      page.drawRectangle({
        x: leftX,
        y: ly - returnCardH,
        width: leftW,
        height: returnCardH,
        color: WHITE,
        borderColor: HERITAGE_RULE,
        borderWidth: 0.65,
      });
      draw(writer, 'রিটার্ন ও এক্সচেঞ্জ নীতিমালা', {
        x: leftX + 10,
        y: ly - 14,
        fontSize: 7.8,
        color: palette.brandDark,
        kind: 'label',
        label: 'রিটার্ন ও এক্সচেঞ্জ নীতিমালা',
      });
      let py = ly - 26;
      for (const line of returnLines) {
        draw(writer, line, {
          x: leftX + 10,
          y: py,
          fontSize: 7.7,
          color: MUTED,
          kind: 'paragraph',
        });
        py -= 10.5;
      }
      ly -= returnCardH + 8;
    }

    if (supportCardH > 0) {
      page.drawRectangle({
        x: leftX,
        y: ly - supportCardH,
        width: leftW,
        height: supportCardH,
        color: WHITE,
        borderColor: HERITAGE_RULE,
        borderWidth: 0.65,
      });
      draw(writer, 'গ্রাহক সহায়তা ও বিক্রেতা তথ্য', {
        x: leftX + 10,
        y: ly - 14,
        fontSize: 7.8,
        color: palette.brandDark,
        kind: 'label',
        label: 'গ্রাহক সহায়তা',
      });
      let sy = ly - 26;
      for (const line of supportLines) {
        draw(writer, line, {
          x: leftX + 10,
          y: sy,
          fontSize: 7.7,
          color: MUTED,
          kind: 'paragraph',
        });
        sy -= 10.5;
      }
      ly -= supportCardH + 8;
    }

    // Thank-you botanical closing line
    let ty = ly - 10;
    for (const line of thankYouLines) {
      draw(writer, line, {
        x: leftX + 2,
        y: ty,
        fontSize: 7.8,
        color: palette.brandDark,
        kind: 'paragraph',
      });
      ty -= 10.5;
    }
    ly = ty - 2;

    // 2. Right Column: Botanical Leaf-Trimmed Financial Summary Ledger Card
    drawBotanicalLeafSprig(page, A4.width - M + 6, top, top - rightCardH, 'right');

    page.drawRectangle({
      x: rightX,
      y: top - rightCardH,
      width: rightW,
      height: rightCardH,
      color: WHITE,
      borderColor: HERITAGE_BAMBOO_DARK,
      borderWidth: 0.85,
    });
    // Bamboo/parchment header strip of financial card
    page.drawRectangle({
      x: rightX,
      y: top - finHeaderH,
      width: rightW,
      height: finHeaderH,
      color: HERITAGE_BAMBOO_LIGHT,
    });
    page.drawLine({
      start: { x: rightX, y: top - finHeaderH },
      end: { x: rightX + rightW, y: top - finHeaderH },
      thickness: 0.75,
      color: HERITAGE_BAMBOO_DARK,
    });
    draw(writer, 'বিল ও পেমেন্ট হিসাব', {
      x: rightX + 12,
      y: top - 14,
      fontSize: 8.2,
      color: HERITAGE_INK,
      kind: 'label',
      label: 'বিল ও পেমেন্ট হিসাব',
    });

    let fy = top - finHeaderH - 15;
    const rxLeft = rightX + 12;
    const rxRight = rightX + rightW - 12;

    for (const r of finRows) {
      draw(writer, r.label, {
        x: rxLeft,
        y: fy,
        fontSize: 8.2,
        color: MUTED,
        kind: 'label',
        label: r.label,
      });
      const valText = r.negative ? `− ${money(Math.abs(r.value))}` : money(r.value);
      drawRightBangla(writer, valText, {
        xRight: rxRight,
        y: fy,
        fontSize: 8.4,
        color: r.negative ? DISCOUNT_INK : HERITAGE_INK,
        kind: 'value',
        label: r.label,
      });
      fy -= 15.5;
    }

    // Grand Total Bar
    fy -= 2;
    const barTop = fy + 10;
    page.drawRectangle({
      x: rightX + 6,
      y: barTop - grandBarH,
      width: rightW - 12,
      height: grandBarH,
      color: palette.brand,
    });
    draw(writer, design.labels.page1GrandTotal, {
      x: rxLeft,
      y: barTop - 15.5,
      fontSize: 9.2,
      color: palette.onBrand,
      kind: 'label',
      label: design.labels.page1GrandTotal,
    });
    drawRightBangla(writer, money(input.totals.totalPayablePoisha), {
      xRight: rxRight,
      y: barTop - 15.5,
      fontSize: 10.2,
      color: palette.onBrand,
      kind: 'value',
      label: design.labels.page1GrandTotal,
    });

    // Advance Paid Row
    const advY = barTop - grandBarH - 14;
    draw(writer, 'অগ্রিম পরিশোধিত', {
      x: rxLeft,
      y: advY,
      fontSize: 8.2,
      color: MUTED,
      kind: 'label',
      label: 'অগ্রিম পরিশোধিত',
    });
    drawRightBangla(writer, money(input.totals.advancePaidPoisha), {
      xRight: rxRight,
      y: advY,
      fontSize: 8.6,
      color: input.totals.advancePaidPoisha > 0 ? EMERALD_INK : HERITAGE_INK,
      kind: 'value',
      label: 'অগ্রিম পরিশোধিত',
    });

    let afterAdvY = advY;
    if (refundRows.length > 0) {
      afterAdvY -= 6;
      page.drawLine({
        start: { x: rxLeft, y: afterAdvY },
        end: { x: rxRight, y: afterAdvY },
        thickness: 0.5,
        color: HERITAGE_RULE,
      });
      afterAdvY -= 12;
      for (const rr of refundRows) {
        draw(writer, rr.label, {
          x: rxLeft,
          y: afterAdvY,
          fontSize: rr.accent ? 8.4 : 8,
          color: rr.accent ? palette.brandDark : MUTED,
          kind: 'label',
          label: rr.label,
        });
        const valText = rr.negative ? `− ${money(Math.abs(rr.value))}` : money(rr.value);
        drawRightBangla(writer, valText, {
          xRight: rxRight,
          y: afterAdvY,
          fontSize: rr.accent ? 8.8 : 8.2,
          color: rr.negative ? DISCOUNT_INK : rr.accent ? EMERALD_INK : HERITAGE_INK,
          kind: 'value',
          label: rr.label,
        });
        afterAdvY -= 14.5;
      }
      afterAdvY += 10;
    }

    // Settlement Status Box (PAID vs COD)
    const codDue = Math.max(0, input.totals.codCollectablePoisha);
    const isFullyPaid = codDue <= 0;
    const boxTop = afterAdvY - 9;
    page.drawRectangle({
      x: rightX + 8,
      y: boxTop - settlementH,
      width: rightW - 16,
      height: settlementH,
      color: isFullyPaid ? EMERALD_BG : AMBER_BG,
      borderColor: isFullyPaid ? EMERALD_BORDER : AMBER_BORDER,
      borderWidth: 0.9,
    });
    if (isFullyPaid) {
      draw(writer, 'পেমেন্ট অবস্থা: সম্পূর্ণ পরিশোধিত (PAID)', {
        x: rxLeft + 4,
        y: boxTop - 14,
        fontSize: 8,
        color: EMERALD_INK,
        kind: 'label',
        label: 'পেমেন্ট স্ট্যাটাস',
      });
      draw(writer, 'অবশিষ্ট প্রদেয়', {
        x: rxLeft + 4,
        y: boxTop - 28,
        fontSize: 8,
        color: EMERALD_INK,
      });
      drawRightBangla(writer, money(0), {
        xRight: rxRight - 4,
        y: boxTop - 28,
        fontSize: 10,
        color: EMERALD_INK,
        kind: 'value',
        label: 'অবশিষ্ট প্রদেয়',
      });
    } else {
      draw(writer, 'ডেলিভারিতে প্রদেয় (Cash on Delivery)', {
        x: rxLeft + 4,
        y: boxTop - 13.5,
        fontSize: 7.7,
        color: AMBER_INK,
        kind: 'label',
        label: 'ডেলিভারিতে প্রদেয়',
      });
      drawRightBangla(writer, money(codDue), {
        xRight: rxRight - 4,
        y: boxTop - 29.5,
        fontSize: 11.5,
        color: HERITAGE_INK,
        kind: 'value',
        label: 'COD প্রদেয়',
      });
    }

    writer.y = Math.min(ly, top - rightCardH) - 10;
  }

  // Optional Admin Custom Fields marked Customer-Visible (Page 1)
  if (customFields.length > 0) {
    writer.gap(6);
    writer.ensure(24 + customFields.length * 14);
    writer.sectionTitle(design.labels.page1CustomFieldsTitle, palette.brandDark, palette.brandWash);
    for (const field of customFields) {
      writer.keyValue(field.label, field.value);
    }
  }
}

function drawPageFooters(
  writer: PageWriter,
  input: CustomerInvoiceOnlyInput,
  observeLine?: (event: LayoutEvent) => void,
): void {
  const pages = writer.doc.getPages();
  const totalPages = pages.length;
  const footerNote = sanitizeText(
    input.footerNoteBn?.trim() ||
      'ধন্যবাদ — আমাদের সাথে কেনাকাটার জন্য। এটি সিস্টেম-জেনারেটেড অফিসিয়াল কাস্টমার ইনভয়েস।',
  );

  for (let i = 0; i < totalPages; i += 1) {
    const page = pages[i]!;
    // Grounded Rural Bangla botanical strip along y = 15..30 (beneath the 36pt text margin)
    drawBotanicalGroundedFooterStrip(page, { baseY: 15 });

    const ruleY = M + 12;
    const textY = M + 2; // >= 38pt, cleanly above the bamboo ground rail
    page.drawLine({
      start: { x: M, y: ruleY },
      end: { x: A4.width - M, y: ruleY },
      thickness: 0.6,
      color: HERITAGE_RULE,
    });

    const pageTag = `পৃষ্ঠা ${toBanglaDigitString(i + 1)} / ${toBanglaDigitString(totalPages)}`;
    const tagSize = writer.size(7.2);
    const tagWidth = measureLine(writer.font, pageTag, tagSize);
    drawBanglaText(page, writer.font, pageTag, {
      x: A4.width - M - tagWidth,
      y: textY,
      fontSize: tagSize,
      color: MUTED,
      onLine: (line) =>
        observeLine?.({ kind: 'identity', label: 'footer-page', text: line, page: i + 1, x: A4.width - M - tagWidth, y: textY }),
    });

    const noteMaxW = CONTENT_WIDTH - tagWidth - 16;
    const noteLines = wrapText(writer.font, footerNote, writer.size(7), noteMaxW);
    if (noteLines[0]) {
      drawBanglaText(page, writer.font, noteLines[0], {
        x: M,
        y: textY,
        fontSize: writer.size(7),
        color: MUTED,
        onLine: (line) =>
          observeLine?.({ kind: 'paragraph', label: 'footer-note', text: line, page: i + 1, x: M, y: textY }),
      });
    }
  }
}

export async function buildCustomerInvoiceOnlyPdf(
  input: CustomerInvoiceOnlyInput,
  options?: CustomerInvoiceOnlyOptions,
): Promise<CustomerInvoiceOnlyResult> {
  const warnings: string[] = [];
  const design = options?.design ?? DEFAULT_PDF_DESIGN;
  const font = await loadBanglaFont();
  const doc = await PDFDocument.create();

  const brandBn = sanitizeText(input.branding.brandNameBn) || 'পঞ্চবিন্দু';
  const brandEn = sanitizeText(input.branding.brandNameEn || 'Panchabindu');
  doc.setTitle(sanitizeText(`${brandBn} কাস্টমার ইনভয়েস ${input.orderNo}`).slice(0, 120));
  doc.setSubject('Official Customer Invoice');
  doc.setCreator(`${brandEn} Customer Portal`);
  doc.setProducer(brandEn);
  doc.setCreationDate(new Date());

  const latin = await doc.embedFont(StandardFonts.Helvetica);
  const latinBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const writer = new PageWriter(doc, font, latin, latinBold, input.orderNo, {
    margin: M,
    orderCreatedAt: input.createdAtIso,
    palette: buildPalette(design.accentHex),
    fontScale: design.fontScale,
    density: options?.density,
    observeLine: options?.observeLine,
    onPageCreated: (page) => {
      drawHeritageParchmentBackdrop(page, { watermark: true, frameBottomGap: 36 });
    },
  });
  writer.newPage();

  let logoImage: PDFImage | undefined;
  if (options?.logoPng) {
    try {
      logoImage = await doc.embedPng(options.logoPng);
    } catch {
      warnings.push('ব্র্যান্ড লোগো এমবেড করা যায়নি');
    }
  }

  if (design.showSection.businessHeader) {
    drawHeader(writer, input, design, logoImage);
  } else {
    drawPlainHeader(writer, input);
  }

  drawCustomerAndPaymentCards(writer, input, design);
  await drawItemsTable(writer, input, warnings, design);
  drawBottomSummaryAndPolicies(writer, input, design);
  drawPageFooters(writer, input, options?.observeLine);

  const bytes = await doc.save();
  return { bytes, pageCount: writer.pageCount, warnings };
}
