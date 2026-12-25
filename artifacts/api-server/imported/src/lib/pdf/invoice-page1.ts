import bwipjs from 'bwip-js';
import { PDFDocument, StandardFonts, rgb, type Color, type PDFImage } from 'pdf-lib';
import { formatPoishaToBdt } from '../money';
import {
  drawBanglaText,
  loadBanglaFont,
  measureLine,
  wrapText,
  type BanglaFont,
} from './bangla-typesetter';
import {
  A4,
  INK,
  MUTED,
  RULE,
  WHITE,
  sanitizeText,
  formatOrderDate,
  PageWriter,
  type DensityProfile,
  type LayoutEvent,
  type PdfPalette,
} from './layout';
import {
  DEFAULT_PDF_DESIGN,
  hexToRgb01,
  type PdfDesignSettings,
} from './design';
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
import { formatPaymentStatusBn, isFragileOrLiquidItems, normalizeBrandNameBn } from './labels';

/**
 * Page 1 of the two-part order document: customer invoice and detachable courier sticker.
 * Physical inspection checkboxes belong only on the confidential internal report.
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
const EMERALD_BG = rgb(0.91, 0.968, 0.928);
const EMERALD_INK = rgb(0.078, 0.36, 0.19);
const AMBER_BG = rgb(0.996, 0.962, 0.885);
const AMBER_INK = rgb(0.54, 0.30, 0.04);
const ROW_STRIPE = rgb(0.974, 0.968, 0.950);
const DISCOUNT = rgb(0.66, 0.18, 0.18);

/** Builds the drawing palette from the admin accent colour, defaulting `#216bdb` to Botanical Heritage green. */
function buildPalette(accentHex: string): PdfPalette {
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

/** Relative luminance of the accent colour; > 0.6 means dark text is more readable. */
function accentLuminance(accentHex: string): number {
  const accent = hexToRgb01(accentHex);
  if (!accent) return 0;
  return 0.2126 * accent.r + 0.7152 * accent.g + 0.0722 * accent.b;
}

/** Chooses black or white text for legibility on the accent colour. */
function readableOn(accentHex: string): Color {
  const isDefaultBlue = accentHex.trim().toLowerCase() === DEFAULT_PDF_DESIGN.accentHex.toLowerCase();
  if (isDefaultBlue) return WHITE;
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
    const origin = new URL(trustedOrigin);
    const url = new URL(trimmed, origin);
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
  invoiceNo?: string;
  createdAtIso: string;
  orderStatusBn?: string;
  branding: {
    brandNameBn: string;
    brandNameEn: string;
    supportPhone: string;
    supportEmail?: string;
    senderAddressBn: string;
    senderPostCode: string;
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
  payment: { methodBn: string; statusBn: string; statusCode?: string; reference?: string | null };
  items: Array<{
    nameBn: string;
    variantBn: string;
    publicSku: string;
    quantity: number;
    unitPricePoisha: number;
    lineTotalPoisha: number;
    /** Pre-fetched thumbnail; a corrupt buffer is skipped and reported in warnings. */
    /** PNG or JPEG product image bytes; name retained for compatibility. */
    imagePng?: Uint8Array;
  }>;
  courier: {
    providerBn: string;
    consignmentId: string;
    trackingCode: string;
    trackingUrl: string;
    /** Admin-configured HTTPS template with a `{tracking}` placeholder. */
    trackingUrlTemplate?: string;
    /** Trusted server-configured public origin; never derive this from request headers or order data. */
    trustedTrackingOrigin?: string;
    totalWeightGrams: number;
    bdPostServiceType?: string;
    serviceTypeBn?: string;
    parcelTypeBn?: string;
    declaredValuePoisha?: number;
  };
  policies?: {
    returnPolicyBn?: string;
    supportInfoBn?: string;
    showPart1Policies?: boolean;
    showPart1PaymentRef?: boolean;
    showCourierDeliveryCharge?: boolean;
    showPart2ParcelType?: boolean;
  };
  /** Optional auto-detected or explicit fragile/liquid flag for the sticker badge. */
  isFragileOrLiquid?: boolean;
   /** Legacy input retained for compatibility; never rendered on a customer/courier copy. */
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
  /** Optional courier logo; drawn on the sticker only. */
  courierLogoPng?: Uint8Array;
  /** Test hook: every drawn text line is reported here. */
  observeLine?: (event: LayoutEvent) => void;
  /** Fixed-page print can request a denser layout while preserving all text. */
  density?: DensityProfile;
  /** Private test diagnostics; callers must not log sticker data. */
  observeStickerLine?: (field: string, text: string) => void;
}

/**
 * Builds the courier tracking QR from the admin template. The tracking code is the only value
 * interpolated, and it must be a short opaque token: no customer data can reach the QR.
 */
export function buildCourierTrackingQr(
  template: string | undefined,
  trackingCode: string,
): string | null {
  const cleanTemplate = (template ?? '').trim();
  const code = (trackingCode ?? '').trim();
  if (!cleanTemplate || !/^[A-Za-z0-9._-]{1,64}$/.test(code)) return null;
  if (!cleanTemplate.includes('{tracking}')) return null;
  let url: URL;
  try {
    url = new URL(cleanTemplate.replaceAll('{tracking}', encodeURIComponent(code)));
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  if (url.href.length > 512) return null;
  return url.href;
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
  const { page, latinBold, palette } = writer;
  const orderText = sanitizeText(input.orderNo);
  const invoiceNoText = sanitizeText(input.invoiceNo);
  const dateText = formatOrderDate(input.createdAtIso);
  const sideInset = 18; // Clears left & right golden paddy sheaves
  const rightBoxWidth = 165;
  const rightBoxX = A4.width - M - sideInset - rightBoxWidth;
  const orderLines = wrapText(writer.font, orderText, writer.size(8.8), rightBoxWidth);
  const extraInvoiceLine = invoiceNoText && invoiceNoText !== orderText ? 9.5 : 0;
  const bandHeight = Math.max(54, 42 + orderLines.length * 10 + extraInvoiceLine);
  const bandTop = A4.height - 14;
  const bandBottom = bandTop - bandHeight;

  drawTopBotanicalCanopy(page, bandBottom, 'compact', palette.brand);

  // Logo or stylized botanical crest
  const logoSize = 30;
  const logoY = bandBottom + Math.max(10, (bandHeight - logoSize) / 2 - 2);
  let textX = M + sideInset;
  if (design.logoPosition !== 'hidden') {
    const logoX =
      design.logoPosition === 'left'
        ? M + sideInset
        : design.logoPosition === 'center'
        ? (rightBoxX + M + sideInset - logoSize) / 2
        : rightBoxX - logoSize - 8;
    if (logoImage) {
      page.drawRectangle({
        x: logoX,
        y: logoY,
        width: logoSize,
        height: logoSize,
        color: WHITE,
        borderColor: HERITAGE_BAMBOO_DARK,
        borderWidth: 0.65,
      });
      page.drawImage(logoImage, {
        x: logoX + 2.5,
        y: logoY + 2.5,
        width: logoSize - 5,
        height: logoSize - 5,
      });
    } else {
      const cx = logoX + logoSize / 2;
      const cy = logoY + logoSize / 2;
      page.drawCircle({
        x: cx,
        y: cy,
        size: logoSize / 2 - 1,
        color: HERITAGE_BAMBOO_LIGHT,
        borderColor: palette.brand,
        borderWidth: 1,
      });
      page.drawCircle({
        x: cx,
        y: cy,
        size: logoSize / 2 - 3.8,
        borderColor: HERITAGE_GOLD,
        borderWidth: 0.55,
      });
      page.drawEllipse({ x: cx, y: cy + 2, xScale: 2.8, yScale: 6, color: palette.brand, opacity: 0.85 });
      page.drawEllipse({ x: cx - 4, y: cy - 1, xScale: 2.4, yScale: 4.5, color: HERITAGE_GOLD, opacity: 0.85 });
      page.drawEllipse({ x: cx + 4, y: cy - 1, xScale: 2.4, yScale: 4.5, color: HERITAGE_GOLD, opacity: 0.85 });
    }
    if (design.logoPosition === 'left') textX = M + sideInset + logoSize + 9;
  }

  const leftMaxW = Math.max(130, rightBoxX - textX - 8);
  draw(writer, sanitizeText(normalizeBrandNameBn(input.branding.brandNameBn)), {
    x: textX,
    y: bandTop - 21,
    fontSize: 13.5,
    color: palette.brandDark,
    maxWidth: leftMaxW,
  });
  page.drawText(`${sanitizeText(input.branding.brandNameEn).toUpperCase()} · PART 1 — CUSTOMER INVOICE`, {
    x: textX,
    y: bandTop - 32.5,
    size: 6.2,
    font: latinBold,
    color: HERITAGE_BAMBOO_DARK,
  });
  const supportParts = [
    input.branding.supportPhone
      ? `হেল্পলাইন: ${toBanglaDigitString(sanitizeText(input.branding.supportPhone))}`
      : '',
    input.branding.supportEmail ? sanitizeText(input.branding.supportEmail) : '',
  ].filter(Boolean);
  const supportLine = supportParts.length
    ? supportParts.join(' · ')
    : 'কাস্টমার ইনভয়েস ও কুরিয়ার স্টিকার';
  draw(writer, supportLine, {
    x: textX,
    y: bandTop - 44,
    fontSize: 7.3,
    color: MUTED,
    maxWidth: leftMaxW,
  });

  const rightX = rightBoxX;
  page.drawText('INVOICE · ORDER ID', {
    x: rightX,
    y: bandTop - 19,
    size: 6.2,
    font: latinBold,
    color: palette.brandDark,
  });
  drawBanglaText(page, writer.font, orderText, {
    x: rightX,
    y: bandTop - 30,
    fontSize: writer.size(8.8),
    color: HERITAGE_INK,
    maxWidth: rightBoxWidth,
    onLine: (line) => writer.recordIdentity('header-order', line, rightX, bandTop - 30),
  });
  let dateY = bandTop - 31 - orderLines.length * 10;
  if (extraInvoiceLine > 0) {
    drawBanglaText(page, writer.font, `ইনভয়েস: ${invoiceNoText}`, {
      x: rightX,
      y: dateY,
      fontSize: writer.size(7.1),
      color: palette.brandDark,
      maxWidth: rightBoxWidth,
      onLine: (line) => writer.recordIdentity('header-invoice', line, rightX, dateY),
    });
    dateY -= extraInvoiceLine;
  }
  draw(writer, dateText, {
    x: rightX,
    y: dateY,
    fontSize: 7.2,
    color: MUTED,
  });

  writer.recordIdentity('header-date', dateText, rightX, dateY);
  writer.y = bandBottom - 7;
}

/** Minimal header used when the admin turns the branded band off. */
function drawPlainHeader(writer: PageWriter, input: InvoicePage1Input): void {
  const { page, palette } = writer;
  draw(writer, sanitizeText(normalizeBrandNameBn(input.branding.brandNameBn)), {
    x: M,
    y: A4.height - M - 4,
    fontSize: 12,
    color: palette.ink,
    maxWidth: CONTENT_WIDTH - 190,
  });
  const identity = drawBanglaText(page, writer.font, `অর্ডার: ${sanitizeText(input.orderNo)} · ${formatOrderDate(input.createdAtIso)}`, {
    x: M, y: A4.height - M - 20, fontSize: 8, color: palette.ink, maxWidth: CONTENT_WIDTH,
    onLine: (line) => writer.recordIdentity('plain-header', line, M, A4.height - M - 20),
  });
  writer.y = identity.lastBaselineY - 5;
  writer.hr(palette.rule, 0.8);
  writer.gap(8);
}

const ZERO_WIDTH_RE = /[\u200B-\u200D\uFEFF]/g;
const ADDRESS_FRAGMENT_SPLIT_RE = /[,،，;|\r\n]+/u;

function normalizeAddressFragment(value: string): string {
  const cleaned = value.replace(ZERO_WIDTH_RE, '');
  const latinDigits = cleaned.replace(/[০-৯]/gu, (digit) => String('০১২৩৪৫৬৭৮৯'.indexOf(digit)));
  return latinDigits.normalize('NFKC').toLocaleLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

function compactAddressKey(value: string): string {
  return normalizeAddressFragment(value).replace(/\s+/g, '');
}

function addressContainsFragment(address: string, fragment: string): boolean {
  const whole = normalizeAddressFragment(address);
  const part = normalizeAddressFragment(fragment);
  if (!whole || !part) return false;
  if (` ${whole} `.includes(` ${part} `)) return true;
  const compactPart = part.replace(/\s+/g, '');
  if (compactPart.length < 4) return false;
  if (whole.replace(/\s+/g, '') === compactPart) return true;
  return address
    .split(ADDRESS_FRAGMENT_SPLIT_RE)
    .some((seg) => compactAddressKey(seg) === compactPart);
}

function uniqueAddressParts(parts: Array<string | undefined>, alreadyPresent = ''): string[] {
  const seen = [alreadyPresent];
  const seenKeys = new Set<string>();
  const seenCompactKeys = new Set<string>();
  for (const seg of alreadyPresent.split(ADDRESS_FRAGMENT_SPLIT_RE)) {
    const key = normalizeAddressFragment(seg);
    if (key) seenKeys.add(key);
    const ck = compactAddressKey(seg);
    if (ck.length >= 4) seenCompactKeys.add(ck);
  }
  const result: string[] = [];
  for (const raw of parts) {
    for (const fragment of (raw ?? '').split(ADDRESS_FRAGMENT_SPLIT_RE)) {
      const part = fragment.replace(ZERO_WIDTH_RE, '').trim();
      const key = normalizeAddressFragment(part);
      const ck = key.replace(/\s+/g, '');
      if (
        !part ||
        !key ||
        seenKeys.has(key) ||
        (ck.length >= 4 && seenCompactKeys.has(ck)) ||
        seen.some((existing) => addressContainsFragment(existing, part))
      ) {
        continue;
      }
      result.push(part);
      seen.push(part);
      seenKeys.add(key);
      if (ck.length >= 4) seenCompactKeys.add(ck);
    }
  }
  return result;
}

/** Remove repeated comma/semicolon-separated fragments without altering the saved order. */
function deduplicateStreetAddress(value: string): string {
  const seen = new Set<string>();
  const seenCompact = new Set<string>();
  return value.split(ADDRESS_FRAGMENT_SPLIT_RE).map((part) => part.replace(ZERO_WIDTH_RE, '').trim()).filter((part) => {
    const key = normalizeAddressFragment(part);
    const ck = key.replace(/\s+/g, '');
    if (!key || seen.has(key) || (ck.length >= 4 && seenCompact.has(ck))) return false;
    seen.add(key);
    if (ck.length >= 4) seenCompact.add(ck);
    return true;
  }).join(', ');
}

/** Full customer address, without repeating stored locality or landmark fields. */
export function formatInvoiceAddress(a: InvoicePage1Input['address']): { address: string; landmark: string } {
  const address = uniqueAddressParts([
    deduplicateStreetAddress(a.streetAddress), a.recipientArea, a.upazilaNameBn, a.districtNameBn,
    a.divisionNameBn, a.postOffice, a.postCode ? toBanglaDigitString(a.postCode) : '',
  ]).join(', ');
  return { address, landmark: a.landmark && !addressContainsFragment(address, a.landmark) ? a.landmark : '' };
}

function drawCustomerBlock(
  writer: PageWriter,
  input: InvoicePage1Input,
  design: PdfDesignSettings,
): void {
  const { font } = writer;
  const showCustomer = design.showSection.customerInfo;
  const half = showCustomer ? CONTENT_WIDTH / 2 - 8 : CONTENT_WIDTH;
  const cardWidth = showCustomer ? half - 20 : CONTENT_WIDTH - 20;

  // Measured first, so a long name or address grows the box instead of spilling out of it.
  const formattedAddress = formatInvoiceAddress(input.address);
  const region = formattedAddress.address;
  const weightTag =
    input.courier.totalWeightGrams > 0
      ? `মোট পার্সেল ওজন: ${toBanglaDigitString((input.courier.totalWeightGrams / 1000).toFixed(2))} কেজি`
      : '';
  const addressNoteParts = [
    formattedAddress.landmark ? `ল্যান্ডমার্ক: ${formattedAddress.landmark}` : '',
    weightTag,
  ].filter(Boolean);
  const addressNote = addressNoteParts.join(' · ');
  const lines = (text: string, size: number) =>
    text ? wrapText(font, sanitizeText(text), size, cardWidth).length : 0;
  const addressHeight =
    13 +
    lines(region, 9) * 10 +
    lines(addressNote, 7) * 8.5;

  const customerPublicId = sanitizeText(input.customer.customerPublicId);
  const recipientPhone =
    input.customer.recipientPhone &&
    input.customer.recipientPhone.trim() !== input.customer.phone.trim()
      ? sanitizeText(input.customer.recipientPhone)
      : '';
  const alternate = design.showField.customerAlternatePhone ? input.customer.alternatePhone : undefined;
  const phoneLine = alternate
    ? `${input.customer.phone} · বিকল্প: ${alternate}`
    : input.customer.phone;
  const recipientPhoneLine = recipientPhone ? `প্রাপকের ফোন: ${recipientPhone}` : '';
  const extras = [
    design.showField.customerCarrier ? input.customer.mobileCarrier : undefined,
    design.showField.customerEmail ? input.customer.email : undefined,
  ]
    .filter(Boolean)
    .join(' · ');
  const badge = input.customer.customerTypeBn && design.showField.customerType
    ? sanitizeText(input.customer.customerTypeBn)
    : '';
  const customerHeight = showCustomer
    ? 13 +
      13 +
      lines(input.customer.name, writer.size(10.2)) * writer.size(11.5) +
      (customerPublicId ? 10.5 : 0) +
      lines(phoneLine, writer.size(8.8)) * writer.size(10) +
      (recipientPhoneLine ? 10 : 0) +
      (extras ? lines(extras, writer.size(7.8)) * writer.size(9.5) : 0) +
      (badge ? 15 : 0)
    : 0;
  const boxHeight = Math.max(70, addressHeight, customerHeight) + 7;
  // An atomic card cannot fit on a page if text is exceptionally long. Render fields
  // sequentially with the paginating writer instead of clipping them below the margin.
  if (boxHeight + 10 > A4.height - 2 * M - 54) {
    if (showCustomer) {
      writer.keyValue('গ্রাহক', input.customer.name);
      if (customerPublicId) writer.keyValue('গ্রাহক আইডি', customerPublicId);
      writer.keyValue('ফোন', phoneLine);
      if (recipientPhoneLine) writer.keyValue('প্রাপকের ফোন', recipientPhone);
      if (extras) writer.keyValue('যোগাযোগ', extras);
      if (badge) writer.keyValue('গ্রাহকের ধরন', badge);
    }
    writer.keyValue('এলাকা', region);
    if (addressNote) writer.keyValue('বিস্তারিত', addressNote);
    writer.gap(9);
    return;
  }
  writer.ensure(boxHeight + 9);
  const page = writer.page;
  const top = writer.y;

  drawBotanicalLeafSprig(page, M - 6, top, top - boxHeight, 'left');
  drawBotanicalLeafSprig(page, A4.width - M + 6, top, top - boxHeight, 'right');

  if (showCustomer) {
    page.drawRectangle({
      x: M,
      y: top - boxHeight,
      width: half,
      height: boxHeight,
      color: writer.palette.brandWash,
      borderColor: HERITAGE_RULE,
      borderWidth: 0.65,
    });
    page.drawRectangle({
      x: M,
      y: top - 2,
      width: half,
      height: 2,
      color: writer.palette.brand,
    });
  }
  const addrX = showCustomer ? M + half + 16 : M;
  const addrBoxW = showCustomer ? half : CONTENT_WIDTH;
  page.drawRectangle({
    x: addrX,
    y: top - boxHeight,
    width: addrBoxW,
    height: boxHeight,
    color: WHITE,
    borderColor: HERITAGE_RULE,
    borderWidth: 0.65,
  });
  page.drawRectangle({
    x: addrX,
    y: top - 2,
    width: addrBoxW,
    height: 2,
    color: HERITAGE_BAMBOO_DARK,
  });

  // Customer card
  let y = top - 12.5;
  if (showCustomer) {
    draw(writer, 'গ্রাহক ও পরিচয় (BILL TO)', { x: M + 10, y, fontSize: 7.3, color: writer.palette.brandDark });
    y -= 13;
    const nameDraw = draw(writer, sanitizeText(input.customer.name), {
      x: M + 10,
      y,
      fontSize: 10.2,
      color: HERITAGE_INK,
      maxWidth: half - 20,
    });
    y = Math.min(y, nameDraw.lastBaselineY) - 11;
    if (customerPublicId) {
      const idDraw = draw(writer, `আইডি: ${customerPublicId}`, {
        x: M + 10,
        y,
        fontSize: 7.6,
        color: writer.palette.brandDark,
        maxWidth: half - 20,
      });
      y = idDraw.lastBaselineY - 10.5;
    }
    const phoneDraw = draw(writer, phoneLine, {
      x: M + 10,
      y,
      fontSize: 8.8,
      color: HERITAGE_INK,
      maxWidth: half - 20,
    });
    y = phoneDraw.lastBaselineY;
    if (recipientPhoneLine) {
      y -= 10;
      const recDraw = draw(writer, recipientPhoneLine, {
        x: M + 10,
        y,
        fontSize: 7.8,
        color: writer.palette.brandDark,
        maxWidth: half - 20,
      });
      y = recDraw.lastBaselineY;
    }
    if (extras) {
      y -= 9.5;
      draw(writer, extras, {
        x: M + 10,
        y,
        fontSize: 7.8,
        color: MUTED,
        maxWidth: half - 20,
      });
    }
    if (badge) {
      const badgeWidth = measureLine(font, badge, 6.8) + 10;
      page.drawRectangle({
        x: M + 10,
        y: top - boxHeight + 6,
        width: badgeWidth,
        height: 11.5,
        color: writer.palette.brand,
      });
      draw(writer, badge, {
        x: M + 15,
        y: top - boxHeight + 9.2,
        fontSize: 6.8,
        color: readableOn(design.accentHex),
      });
    }
  }

  // Address card
  const innerX = addrX + 10;
  const addrWidth = showCustomer ? half - 20 : CONTENT_WIDTH - 20;
  y = top - 12.5;
  drawBanglaText(page, font, 'ডেলিভারি ঠিকানা (SHIP TO)', { x: innerX, y, fontSize: 7.3, color: HERITAGE_BAMBOO_DARK });
  y -= 13;
  const regionDraw = drawBanglaText(page, font, region, {
    x: innerX,
    y,
    fontSize: 8.8,
    color: HERITAGE_INK,
    maxWidth: addrWidth,
  });
  y = regionDraw.lastBaselineY;
  if (addressNote) {
    y -= 9.5;
    drawBanglaText(page, font, addressNote, {
      x: innerX,
      y,
      fontSize: 7,
      color: MUTED,
      maxWidth: addrWidth,
    });
  }

  writer.y = top - boxHeight - 9;
}

function tableBorderColor(design: PdfDesignSettings): Color {
  const c = hexToRgb01(design.table.borderHex);
  return c ? rgb(c.r, c.g, c.b) : HERITAGE_RULE;
}

const COL = { index: 24, item: 248, qty: 34, unit: 78 } as const;
const ITEM_TEXT_WIDTH = COL.item - 14;
const TABLE_HEADER_HEIGHT = 15;
const ITEM_MIN_ROW_HEIGHT = 21;

function drawItemTableHeader(writer: PageWriter): void {
  const { page, font } = writer;
  const top = writer.y;
  drawWovenBambooHeaderBar(page, M, top - TABLE_HEADER_HEIGHT, CONTENT_WIDTH, TABLE_HEADER_HEIGHT);
  const baseline = top - 10.2;
  const qtyX = M + COL.index + COL.item + 2;
  const unitX = qtyX + COL.qty + 2;
  drawBanglaText(page, font, '#', { x: M + 4, y: baseline, fontSize: 7.2, color: HERITAGE_INK });
  drawBanglaText(page, font, 'পণ্য ও বিবরণ', {
    x: M + COL.index + 4,
    y: baseline,
    fontSize: 7.2,
    color: HERITAGE_INK,
  });
  drawBanglaText(page, font, 'পরিমাণ', { x: qtyX, y: baseline, fontSize: 7.2, color: HERITAGE_INK });
  drawBanglaText(page, font, 'একক দাম', { x: unitX, y: baseline, fontSize: 7.2, color: HERITAGE_INK });
  drawBanglaText(page, font, 'মোট', {
    x: A4.width - M - 62,
    y: baseline,
    fontSize: 7.2,
    color: HERITAGE_INK,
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

    const hasThumbnail = Boolean(item.imagePng && design.showField.itemThumbnail);
    const textWidth = ITEM_TEXT_WIDTH - (hasThumbnail ? 24 : 0);
    const nameSize = writer.size(8.2);
    const variantSize = writer.size(7.2);
    const skuSize = writer.size(6.2);
    const nameLineHeight = nameSize * 1.16;
    const variantLineHeight = variantSize * 1.12;
    const nameLines = wrapText(font, name, nameSize, textWidth);
    const variantLines = variant ? wrapText(font, variant, variantSize, textWidth) : [];
    // Admin row padding adds equally above and below the baseline block.
    const paddingExtra = Math.max(0, (design.table.rowPaddingPt - DEFAULT_PDF_DESIGN.table.rowPaddingPt) * 2);
    // A short SKU shares the last text line. A long one gets its own line, so the two never overlap.
    const lastLine = variantLines.length ? variantLines[variantLines.length - 1]! : nameLines[nameLines.length - 1];
    const lastLineSize = variantLines.length ? variantSize : nameSize;
    const skuFits = !sku || (/^[\x20-\x7e]+$/.test(sku) && writer.latin.widthOfTextAtSize(sku, skuSize) <= textWidth);
    const skuInline = Boolean(
      sku &&
        skuFits &&
        lastLine &&
        measureLine(font, lastLine, lastLineSize) + 8 + writer.latin.widthOfTextAtSize(sku, skuSize) <= ITEM_TEXT_WIDTH,
    );
    const rowHeight = Math.max(
      writer.size(ITEM_MIN_ROW_HEIGHT) + paddingExtra,
      5 + paddingExtra + nameLines.length * nameLineHeight + variantLines.length * variantLineHeight + (sku && !skuInline ? skuSize * 1.25 : 0),
    );
    if (rowHeight + TABLE_HEADER_HEIGHT + 4 > A4.height - 2 * M - 54 || !skuFits) {
      // Break an exceptionally long item into field rows across pages; never truncate.
      if (hasThumbnail && item.imagePng) {
        try {
          const image = await (item.imagePng[0] === 0xff && item.imagePng[1] === 0xd8 ? writer.doc.embedJpg(Uint8Array.from(item.imagePng)) : writer.doc.embedPng(item.imagePng));
          writer.ensure(28);
          writer.page.drawImage(image, { x: M, y: writer.y - 20, width: 20, height: 20 });
          writer.gap(26);
        } catch { warnings.push(`আইটেম ${index + 1}: থাম্বনেইল এমবেড করা যায়নি`); }
      }
      writer.keyValue('পণ্য', name);
      if (variant) writer.keyValue('ভ্যারিয়েন্ট', variant);
      if (sku) writer.keyValue('SKU', sku);
      writer.keyValue('পরিমাণ', toBanglaDigitString(item.quantity));
      writer.keyValue('একক দাম', money(item.unitPricePoisha));
      writer.keyValue('মোট', money(item.lineTotalPoisha));
      writer.hr(tableBorderColor(design), design.table.borderWidthPt);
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
    page.drawLine({
      start: { x: M, y: top },
      end: { x: M, y: top - rowHeight },
      thickness: 0.55,
      color: HERITAGE_BAMBOO_DARK,
      opacity: 0.45,
    });
    page.drawLine({
      start: { x: A4.width - M, y: top },
      end: { x: A4.width - M, y: top - rowHeight },
      thickness: 0.55,
      color: HERITAGE_BAMBOO_DARK,
      opacity: 0.45,
    });
    let baseline = top - writer.size(8.5);

    drawBanglaText(page, font, toBanglaDigitString(index + 1), {
      x: M + 4,
      y: baseline,
      fontSize: writer.size(7.5),
      color: MUTED,
    });

    const itemX = M + COL.index + 4;
    let textX = itemX;

    if (item.imagePng && design.showField.itemThumbnail) {
      try {
        const image: PDFImage = await (item.imagePng[0] === 0xff && item.imagePng[1] === 0xd8 ? writer.doc.embedJpg(Uint8Array.from(item.imagePng)) : writer.doc.embedPng(item.imagePng));
        const thumb = Math.min(18, rowHeight - 6);
        page.drawImage(image, { x: itemX, y: top - 6 - thumb, width: thumb, height: thumb });
        textX = itemX + thumb + 6;
      } catch {
        warnings.push(`আইটেম ${index + 1}: থাম্বনেইল এমবেড করা যায়নি`);
      }
    }

    let lastBaseline = baseline;
    let lastLineWidth = 0;
    for (const line of nameLines) {
      lastBaseline = baseline;
      lastLineWidth = measureLine(font, line, nameSize);
      drawBanglaText(page, font, line, { x: textX, y: baseline, fontSize: nameSize, color: INK });
      baseline -= nameLineHeight;
    }
    for (const line of variantLines) {
      lastBaseline = baseline;
      lastLineWidth = measureLine(font, line, variantSize);
      drawBanglaText(page, font, line, { x: textX, y: baseline, fontSize: variantSize, color: MUTED });
      baseline -= variantLineHeight;
    }
    if (sku) {
      page.drawText(sku, {
        x: skuInline ? textX + lastLineWidth + 8 : textX,
        y: skuInline ? lastBaseline : baseline - 0.5,
        size: skuSize,
        font: writer.latin,
        color: MUTED,
      });
    }

    const qtyX = M + COL.index + COL.item + 2;
    const unitX = qtyX + COL.qty + 2;
    drawBanglaText(page, font, toBanglaDigitString(item.quantity), {
      x: qtyX,
      y: top - writer.size(8.5),
      fontSize: writer.size(8),
      color: INK,
    });
    drawBanglaText(page, font, money(item.unitPricePoisha), {
      x: unitX,
      y: top - writer.size(8.5),
      fontSize: writer.size(8),
      color: INK,
    });
    const total = money(item.lineTotalPoisha);
    const totalSize = writer.size(8);
    const totalWidth = measureLine(font, total, totalSize);
    drawBanglaText(page, font, total, {
      x: A4.width - M - totalWidth - 6,
      y: top - totalSize - 1,
      fontSize: totalSize,
      color: INK,
    });

    writer.y = top - rowHeight;
    if (design.table.borderWidthPt > 0) {
      writer.hr(tableBorderColor(design), design.table.borderWidthPt);
    }
  }

  if (input.items.length === 0) {
    writer.y -= 16;
    drawBanglaText(writer.page, font, 'এই অর্ডারে কোনো পণ্য লাইন পাওয়া যায়নি', {
      x: M + 4,
      y: writer.y,
      fontSize: 8.5,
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
  const { font } = writer;
  const boxWidth = 250;
  const boxX = A4.width - M - boxWidth;
  const leftWidth = 230;
  const noteLines = input.notesBn
    ? wrapText(font, sanitizeText(input.notesBn), 8.5, leftWidth)
    : [];
  const rows: Array<{ label: string; value: number; negative?: boolean }> = [
    { label: 'সাব-টোটাল', value: input.totals.subtotalPoisha },
    { label: 'প্রোডাক্ট ডিসকাউন্ট', value: -input.totals.productDiscountPoisha, negative: true },
    { label: 'কুপন ডিসকাউন্ট', value: -input.totals.couponDiscountPoisha, negative: true },
    { label: 'ডেলিভারি চার্জ', value: input.totals.deliveryChargePoisha },
    { label: 'অতিরিক্ত চার্জ', value: input.totals.additionalChargePoisha },
  ].filter((row) => !(row.negative && row.value === 0));

  const showPaymentRef = input.policies?.showPart1PaymentRef !== false;
  const paymentRefText = showPaymentRef && input.payment.reference ? `পেমেন্ট রেফারেন্স: ${input.payment.reference}` : '';
  const paymentStatusLine = input.courier.providerBn
    ? `${input.payment.statusBn} · কুরিয়ার: ${input.courier.providerBn}`
    : input.payment.statusBn;
  const rightHeight = rows.length * 11 + (input.totals.promoCode ? 10 : 0) + 27 + 33 + 6;
  const leftHeight = 13 + Math.max(1, wrapText(font, sanitizeText(input.payment.methodBn), 8.5, leftWidth).length) * 12 +
    Math.max(1, wrapText(font, sanitizeText(paymentStatusLine), 8, leftWidth).length) * 11 +
    (paymentRefText ? Math.max(1, wrapText(font, sanitizeText(paymentRefText), 8, leftWidth).length) * 11 : 0) +
    (input.orderStatusBn ? Math.max(1, wrapText(font, `অর্ডার স্ট্যাটাস: ${sanitizeText(input.orderStatusBn)}`, 7.5, leftWidth).length) * 11 : 0) +
    (noteLines.length ? 18 + noteLines.length * 10 : 0);
  const blockHeight = Math.max(rightHeight, leftHeight) + 8;
  if (blockHeight > A4.height - 2 * M - 54) {
    for (const row of rows) writer.keyValue(row.label, row.negative ? `− ${money(Math.abs(row.value))}` : money(row.value));
    if (input.totals.promoCode) writer.keyValue('প্রোমো কোড', input.totals.promoCode);
    writer.keyValue(design.labels.page1GrandTotal, money(input.totals.totalPayablePoisha));
    writer.keyValue('অগ্রিম পরিশোধিত', money(input.totals.advancePaidPoisha));
    writer.keyValue('অবশিষ্ট প্রদেয়', money(input.totals.codCollectablePoisha));
    writer.keyValue('ক্যাশ অন ডেলিভারি (COD)', money(input.totals.codCollectablePoisha));
    writer.keyValue('পেমেন্ট পদ্ধতি', input.payment.methodBn);
    writer.keyValue('পেমেন্ট স্ট্যাটাস', paymentStatusLine);
    if (paymentRefText && input.payment.reference) writer.keyValue('পেমেন্ট রেফারেন্স', input.payment.reference);
    if (input.orderStatusBn) writer.keyValue('অর্ডার স্ট্যাটাস', input.orderStatusBn);
    if (input.notesBn) { writer.sectionTitle('বিশেষ নির্দেশনা', writer.palette.brand, writer.palette.brandWash); writer.paragraph(input.notesBn, { fontSize: 8.5 }); }
    writer.gap(10);
    return;
  }
  writer.ensure(blockHeight + 8);
  const page = writer.page;
  writer.gap(6);

  // Flank right-side financial ledger with delicate botanical leaf sprig
  drawBotanicalLeafSprig(page, A4.width - M + 6, writer.y, writer.y - rightHeight + 12, 'right');

  let y = writer.y;
  for (const row of rows) {
    drawBanglaText(page, font, row.label, { x: boxX, y, fontSize: 8, color: MUTED });
    const text = row.negative ? `− ${money(Math.abs(row.value))}` : money(row.value);
    const width = measureLine(font, text, 8);
    drawBanglaText(page, font, text, {
      x: boxX + boxWidth - width,
      y,
      fontSize: 8,
      color: row.negative ? DISCOUNT : HERITAGE_INK,
    });
    y -= 11;
  }

  if (input.totals.promoCode) {
    drawBanglaText(page, font, `প্রোমো কোড: ${input.totals.promoCode}`, {
      x: boxX,
      y,
      fontSize: 7.5,
      color: MUTED,
    });
    y -= 10;
  }

  y -= 3;
  page.drawRectangle({
    x: boxX - 8,
    y: y - 17,
    width: boxWidth + 8,
    height: 19,
    color: writer.palette.brand,
  });
  drawBanglaText(page, font, design.labels.page1GrandTotal, {
    x: boxX,
    y: y - 12,
    fontSize: 9,
    color: readableOn(design.accentHex),
  });
  const totalText = money(input.totals.totalPayablePoisha);
  const totalWidth = measureLine(font, totalText, 10);
  drawBanglaText(page, font, totalText, {
    x: boxX + boxWidth - totalWidth - 4,
    y: y - 12,
    fontSize: 10,
    color: readableOn(design.accentHex),
  });
  y -= 28;

  const isPaidOrder =
    input.payment.statusCode === 'paid' ||
    input.payment.statusCode === 'paid_verified' ||
    input.payment.statusBn === 'পরিশোধিত' ||
    input.totals.codCollectablePoisha <= 0;

  const smallRow = (label: string, value: string, highlight?: 'paid' | 'due') => {
    if (highlight) {
      page.drawRectangle({
        x: boxX - 8,
        y: y - 3,
        width: boxWidth + 8,
        height: 12.5,
        color: highlight === 'paid' ? EMERALD_BG : AMBER_BG,
      });
    }
    drawBanglaText(page, font, label, {
      x: boxX,
      y,
      fontSize: highlight ? 8.3 : 8,
      color: highlight === 'paid' ? EMERALD_INK : highlight === 'due' ? AMBER_INK : MUTED,
    });
    const width = measureLine(font, value, highlight ? 8.8 : 8);
    drawBanglaText(page, font, value, {
      x: boxX + boxWidth - width - (highlight ? 4 : 0),
      y,
      fontSize: highlight ? 8.8 : 8,
      color: highlight === 'paid' ? EMERALD_INK : highlight === 'due' ? AMBER_INK : HERITAGE_INK,
    });
    y -= 11;
  };
  smallRow('অগ্রিম পরিশোধিত', money(input.totals.advancePaidPoisha));
  smallRow('অবশিষ্ট প্রদেয়', money(input.totals.codCollectablePoisha));
  smallRow(
    isPaidOrder ? 'পরিশোধের অবস্থা (PAID)' : 'ক্যাশ অন ডেলিভারি (COD)',
    isPaidOrder ? 'সম্পূর্ণ পরিশোধিত' : money(input.totals.codCollectablePoisha),
    isPaidOrder ? 'paid' : 'due',
  );

  // Left column: payment state + notes.
  let leftY = writer.y;
  drawBanglaText(page, font, 'পেমেন্ট পদ্ধতি', { x: M, y: leftY, fontSize: 7.5, color: MUTED });
  leftY -= 13;
  const methodDraw = drawBanglaText(page, font, input.payment.methodBn, {
    x: M,
    y: leftY,
    fontSize: 8.5,
    color: INK,
    maxWidth: leftWidth,
  });
  leftY = Math.min(leftY, methodDraw.lastBaselineY) - 11;
  const statusDraw = drawBanglaText(page, font, paymentStatusLine, {
    x: M,
    y: leftY,
    fontSize: 8,
    color: MUTED,
    maxWidth: leftWidth,
  });
  leftY = statusDraw.lastBaselineY;
  if (paymentRefText) {
    leftY -= 11;
    const referenceDraw = drawBanglaText(page, font, paymentRefText, { x: M, y: leftY, fontSize: 8, color: INK, maxWidth: leftWidth });
    leftY = referenceDraw.lastBaselineY;
  }
  if (input.orderStatusBn) {
    leftY -= 11;
    drawBanglaText(page, font, `অর্ডার স্ট্যাটাস: ${input.orderStatusBn}`, {
      x: M,
      y: leftY,
      fontSize: 7.5,
      color: MUTED,
      maxWidth: leftWidth,
    });
  }

  if (noteLines.length) {
    leftY -= 18;
    drawBanglaText(page, font, 'বিশেষ নির্দেশনা', { x: M, y: leftY, fontSize: 7.5, color: MUTED });
    for (const line of noteLines) {
      leftY -= 10;
      drawBanglaText(page, font, line, { x: M, y: leftY, fontSize: 8.5, color: INK });
    }
  }

  writer.y = Math.min(y, leftY) - 10;
}

/** Lowers the font size until the text fits `maxLines`. The text is never truncated. */
function fitBanglaSize(
  font: BanglaFont,
  text: string,
  width: number,
  size: number,
  maxLines: number,
  minSize: number,
): { size: number; lines: string[] } {
  let current = size;
  let lines = wrapText(font, text, current, width);
  while (lines.length > maxLines && current > minSize) {
    current = Math.max(minSize, Math.round((current - 0.3) * 10) / 10);
    lines = wrapText(font, text, current, width);
  }
  return { size: current, lines };
}

/** Only a printable courier tracking ID is eligible; fallback is explicitly an order barcode. */
export function stickerBarcodeValue(orderNo: string, trackingCode: string): { value: string; kind: 'tracking' | 'order' } {
  const tracking = trackingCode.trim();
  return /^[\x20-\x7e]{1,80}$/.test(tracking)
    ? { value: tracking, kind: 'tracking' }
    : { value: orderNo.trim(), kind: 'order' };
}

interface StickerCodes {
  barcodePng: PDFImage | null;
  qrPng: PDFImage | null;
}

function drawSticker(
  writer: PageWriter,
  input: InvoicePage1Input,
  codes: StickerCodes,
  courierLogo?: PDFImage,
  observe?: (field: string, text: string) => void,
): void {
  const font = writer.font;
  const brandBn = normalizeBrandNameBn(input.branding.brandNameBn);
  const name = fitBanglaSize(font, sanitizeText(input.customer.name), 210, 10.5, 2, 10.5);
  const streetAddress = deduplicateStreetAddress(input.address.streetAddress);
  const street = fitBanglaSize(font, sanitizeText(streetAddress), 210, 8, 2, 8);
  const altPhone = (input.customer.alternatePhone ?? '').trim();
  const recipientPhone =
    input.customer.recipientPhone && input.customer.recipientPhone.trim() !== input.customer.phone.trim()
      ? input.customer.recipientPhone.trim()
      : '';
  const altPhoneLine = altPhone && altPhone !== input.customer.phone.trim()
    ? `বিকল্প ফোন: ${altPhone}`
    : recipientPhone
      ? `বিকল্প ফোন: ${recipientPhone}`
      : '';
  const phoneLines = wrapText(font, sanitizeText(input.customer.phone), 9.5, 210);
  const altPhoneLines = altPhoneLine ? wrapText(font, sanitizeText(altPhoneLine), 8, 210) : [];
  const regionText = uniqueAddressParts([
    input.address.recipientArea,
    input.address.upazilaNameBn,
    input.address.districtNameBn,
    input.address.divisionNameBn,
    input.address.postOffice,
    input.address.postCode ? toBanglaDigitString(input.address.postCode) : '',
  ], streetAddress).join(', ');
  const regionLines = wrapText(font, regionText, 8, 210);
  const uniqueLandmark = input.address.landmark && !addressContainsFragment(
    [streetAddress, regionText].join(' '), input.address.landmark,
  ) ? input.address.landmark : '';
  const landmark = fitBanglaSize(font, sanitizeText(uniqueLandmark), 210, 7, 2, 7);
  const recipientDepth = 49 + Math.max(0, name.lines.length - 1) * name.size * 1.35 + 22 +
    Math.max(0, phoneLines.length - 1) * 9.5 * 1.35 +
    (altPhoneLines.length ? altPhoneLines.length * 9.5 + 1 : 0) +
    Math.max(0, street.lines.length - 1) * street.size * 1.35 + 9 + Math.max(0, regionLines.length - 1) * 8 * 1.35 +
    (uniqueLandmark ? 8.5 + Math.max(0, landmark.lines.length - 1) * landmark.size * 1.35 : 0);
  const isFragile = input.isFragileOrLiquid ?? isFragileOrLiquidItems(input.items);
  const serviceTypeLabel = input.courier.serviceTypeBn || input.courier.bdPostServiceType || '';
  const meta: Array<[string, string]> = [
    ['কুরিয়ার', input.courier.providerBn],
    ...(serviceTypeLabel ? [['সার্ভিস', serviceTypeLabel] as [string, string]] : []),
    ['ওজন', input.courier.totalWeightGrams > 0 ? `${toBanglaDigitString((input.courier.totalWeightGrams / 1000).toFixed(2))} কেজি` : '—'],
    ['কনসাইনমেন্ট', input.courier.consignmentId || '—'],
    ['ট্র্যাকিং', input.courier.trackingCode || '—'],
    ['পিস', toBanglaDigitString(String(input.items.reduce((sum, item) => sum + item.quantity, 0)))],
    ...(input.policies?.showPart2ParcelType !== false && input.courier.parcelTypeBn
      ? [['পার্সেল ধরন', input.courier.parcelTypeBn] as [string, string]]
      : []),
    ...(input.totals.advancePaidPoisha > 0
      ? [['অগ্রিম', money(input.totals.advancePaidPoisha)] as [string, string]]
      : []),
    ...(input.policies?.showCourierDeliveryCharge
      ? [['ডেলিভারি চার্জ', money(input.totals.deliveryChargePoisha)] as [string, string]]
      : []),
  ];
  const sender = `${input.branding.senderAddressBn} · ${toBanglaDigitString(input.branding.supportPhone)}`;
  const senderWidth = CONTENT_WIDTH - 160 - (courierLogo ? 28 : 0);
  const senderLines = wrapText(font, sanitizeText(sender), 6.5, senderWidth);
  const brandLines = wrapText(font, sanitizeText(brandBn), 8, 120);
  const senderHeight = Math.max(22, 22 + Math.max(0, senderLines.length - 1) * 6.5 * 1.35,
    22 + Math.max(0, brandLines.length - 1) * 8 * 1.35);
  const identityOrderLines = wrapText(font, `অর্ডার: ${sanitizeText(input.orderNo)}`, 8, 250);
  const identityDateLines = wrapText(font, `তারিখ: ${formatOrderDate(input.createdAtIso)}`, 7.5, CONTENT_WIDTH - 360);
  const identityHeight = Math.max(22, Math.max(identityOrderLines.length * 10.8, identityDateLines.length * 10.125) + 8);
  const offset = senderHeight - 22 + identityHeight;
  const metaHeights = meta.map(([, value]) => Math.max(10.5, wrapText(font, sanitizeText(value), 7, 88).length * 7 * 1.35 + 2));
  const metaDepth = 38 + metaHeights.reduce((sum, value) => sum + value, 0);
  // Reserve a generous bottom barcode strip (46pt) so the Code128 bars + caption never clip at the edge.
  const barcodeBandReserve = 46;
  const stickerHeight = Math.ceil(Math.max(166 + offset, recipientDepth + offset + barcodeBandReserve, metaDepth + offset + barcodeBandReserve));
  // Keep the entire detachable label on one physical sheet. Very large fields are
  // rejected rather than clipped or printed over the barcode.
  const maxStickerHeight = A4.height - 2 * M - 30 - 24 - 37;
  if (stickerHeight > maxStickerHeight) {
    throw new Error('Courier sticker fields are too long to fit legibly; review the address or courier details.');
  }
  writer.ensure(stickerHeight + 37);
  const { page } = writer;
  writer.gap(4);

  writer.hr(MUTED, 0.8, [4, 4]);
  writer.gap(11);
  drawBanglaText(page, font, 'কুরিয়ার স্টিকার — কেটে পার্সেলের উপরে লাগান', {
    x: M,
    y: writer.y,
    fontSize: 7.5,
    color: MUTED,
  });
  writer.gap(12);

  const top = writer.y;
  const bottom = top - stickerHeight;
  page.drawRectangle({
    x: M,
    y: bottom,
    width: CONTENT_WIDTH,
    height: stickerHeight,
    borderColor: INK,
    borderWidth: 1.2,
    color: WHITE,
  });

  // Sender strip (soft blue-slate logistics wash for Part 2 Courier Copy)
  page.drawRectangle({
    x: M,
    y: top - senderHeight,
    width: CONTENT_WIDTH,
    height: senderHeight,
    color: rgb(0.92, 0.96, 0.99),
  });
  drawBanglaText(page, font, sanitizeText(brandBn), {
    x: M + 8,
    y: top - 15,
    fontSize: 8,
    color: INK,
    maxWidth: 120,
    onLine: (line) => observe?.('senderBrand', line),
  });
  drawBanglaText(
    page,
    font,
    sender,
    { x: M + 138, y: top - 15, fontSize: 6.5, color: MUTED, maxWidth: senderWidth, onLine: (line) => observe?.('sender', line) },
  );

  // Identity stays inside the detachable label, even when it moves to another page.
  const identityY = top - senderHeight;
  page.drawRectangle({ x: M, y: identityY - identityHeight, width: CONTENT_WIDTH, height: identityHeight, color: rgb(0.97, 0.98, 0.99) });
  drawBanglaText(page, font, `অর্ডার: ${sanitizeText(input.orderNo)}`, {
    x: M + 8, y: identityY - 12, fontSize: 8, color: INK, maxWidth: 245,
    onLine: (line) => observe?.('order', line),
  });
  drawBanglaText(page, font, `তারিখ: ${formatOrderDate(input.createdAtIso)}`, {
    x: M + 258, y: identityY - 12, fontSize: 7.5, color: INK, maxWidth: isFragile ? CONTENT_WIDTH - 368 : CONTENT_WIDTH - 266,
    onLine: (line) => observe?.('date', line),
  });
  if (isFragile) {
    const badgeW = 94;
    const badgeH = 14;
    const badgeX = A4.width - M - badgeW - 8;
    const badgeY = identityY - identityHeight + (identityHeight - badgeH) / 2;
    page.drawRectangle({
      x: badgeX,
      y: badgeY,
      width: badgeW,
      height: badgeH,
      color: rgb(0.996, 0.925, 0.925),
      borderColor: rgb(0.75, 0.14, 0.14),
      borderWidth: 1,
    });
    page.drawText('FRAGILE / LIQUID', {
      x: badgeX + 9,
      y: badgeY + 4,
      size: 6.8,
      font: writer.latinBold,
      color: rgb(0.68, 0.08, 0.08),
    });
    observe?.('fragile', 'FRAGILE / LIQUID');
  }

  // Recipient block (left column)
  const leftX = M + 8;
  const leftWidth = 210;
  let y = top - 36 - offset;
  drawBanglaText(page, font, 'প্রাপক', { x: leftX, y, fontSize: 6.8, color: MUTED });
  y -= 13;
  const nameFit = fitBanglaSize(font, sanitizeText(input.customer.name), leftWidth, 10.5, 2, 10.5);
  const nameDraw = drawBanglaText(page, font, sanitizeText(input.customer.name), {
    x: leftX,
    y,
    fontSize: nameFit.size,
    color: INK,
    maxWidth: leftWidth,
    onLine: (line) => observe?.('recipient', line),
  });
  y = Math.min(y, nameDraw.lastBaselineY) - 11;
  const phoneDraw = drawBanglaText(page, font, sanitizeText(input.customer.phone), {
    x: leftX,
    y,
    fontSize: 9.5,
    color: INK,
    maxWidth: leftWidth,
    onLine: (line) => observe?.('phone', line),
  });
  y = phoneDraw.lastBaselineY;
  if (altPhoneLine) {
    y -= 10;
    const altDraw = drawBanglaText(page, font, sanitizeText(altPhoneLine), {
      x: leftX,
      y,
      fontSize: 8,
      color: INK,
      maxWidth: leftWidth,
      onLine: (line) => observe?.('alternatePhone', line),
    });
    y = altDraw.lastBaselineY;
  }
  y -= 11;
  const streetFit = fitBanglaSize(font, sanitizeText(streetAddress), leftWidth, 8, 2, 8);
  const streetDraw = drawBanglaText(page, font, sanitizeText(streetAddress), {
    x: leftX,
    y,
    fontSize: streetFit.size,
    color: INK,
    maxWidth: leftWidth,
    onLine: (line) => observe?.('street', line),
  });
  y = streetDraw.lastBaselineY - 9;
  const region = regionText;
  const regionDraw = drawBanglaText(page, font, region, {
    x: leftX,
    y,
    fontSize: 8,
    color: INK,
    maxWidth: leftWidth,
    onLine: (line) => observe?.('region', line),
  });
  y = regionDraw.lastBaselineY;
  if (uniqueLandmark) {
    y -= 8.5;
    drawBanglaText(page, font, sanitizeText(uniqueLandmark), {
      x: leftX,
      y,
      fontSize: landmark.size,
      color: MUTED,
      maxWidth: leftWidth,
      onLine: (line) => observe?.('landmark', line),
    });
  }

  // Meta rows (middle column) — zero raw internal status strings on courier sticker
  const metaX = M + 226;
  const metaWidth = 150;
  let metaY = top - 38 - offset;
  for (const [index, [label, value]] of meta.entries()) {
    drawBanglaText(page, font, label, { x: metaX, y: metaY, fontSize: 6.5, color: MUTED });
    drawBanglaText(page, font, value, {
      x: metaX + 62, y: metaY, fontSize: 7, color: INK, maxWidth: metaWidth - 62,
      onLine: (line) => observe?.(label, line),
    });
    metaY -= metaHeights[index]!;
  }

  // Emphasized COD TO COLLECT box + public tracking QR (right column)
  const rightX = M + 384;
  const rightWidth = CONTENT_WIDTH - 392;
  const hasCod = input.totals.codCollectablePoisha > 0;
  const codBoxH = 52;
  const codBoxY = top - 26 - offset - codBoxH;
  page.drawRectangle({
    x: rightX,
    y: codBoxY,
    width: rightWidth,
    height: codBoxH,
    color: hasCod ? COD_WASH : EMERALD_BG,
    borderColor: hasCod ? rgb(0.76, 0.38, 0.02) : EMERALD_INK,
    borderWidth: 1.5,
  });
  page.drawText('COD TO COLLECT', {
    x: rightX + 6,
    y: codBoxY + codBoxH - 11,
    size: 6.5,
    font: writer.latinBold,
    color: hasCod ? AMBER_INK : EMERALD_INK,
  });
  drawBanglaText(page, font, hasCod ? 'আদায়যোগ্য নগদ (ক্যাশ)' : formatPaymentStatusBn('paid'), {
    x: rightX + 6,
    y: codBoxY + codBoxH - 21,
    fontSize: 6.4,
    color: hasCod ? AMBER_INK : EMERALD_INK,
  });
  const codAmountLabel = hasCod ? money(input.totals.codCollectablePoisha) : 'পরিশোধিত (PAID)';
  drawBanglaText(page, font, codAmountLabel, {
    x: rightX + 6,
    y: codBoxY + 9,
    fontSize: hasCod ? 14.5 : 10,
    color: hasCod ? INK : EMERALD_INK,
    maxWidth: rightWidth - 12,
    onLine: (line) => observe?.('cod', line),
  });
  if (codes.qrPng) {
    const qrTopY = codBoxY - 8;
    page.drawImage(codes.qrPng, {
      x: rightX + 4,
      y: qrTopY - 40,
      width: 40,
      height: 40,
    });
    page.drawText('SCAN TO TRACK', {
      x: rightX + 48,
      y: qrTopY - 12,
      size: 5.5,
      font: writer.latinBold,
      color: MUTED,
    });
  }

  // Bottom band: Code128 barcode with safe vertical clearance & quiet zone
  const barcodeY = bottom + 15;
  if (codes.barcodePng) {
    page.drawImage(codes.barcodePng, { x: M + 12, y: barcodeY, width: 170, height: 24 });
    page.drawText(
      stickerBarcodeValue(input.orderNo, input.courier.trackingCode).kind === 'tracking'
        ? 'TRACKING BARCODE'
        : 'ORDER BARCODE',
      {
        x: M + 12,
        y: bottom + 6,
        size: 5.2,
        font: writer.latin,
        color: MUTED,
      },
    );
  } else {
    page.drawText(sanitizeText(input.orderNo), {
      x: M + 12,
      y: bottom + 18,
      size: 12,
      font: writer.latinBold,
      color: INK,
    });
  }

  if (courierLogo) {
    const size = 20;
    page.drawImage(courierLogo, {
      x: A4.width - M - size - 8,
      y: top - size - 8,
      width: size,
      height: size,
    });
  }

  writer.y = bottom - 10;
}

/** Admin-defined static lines on the customer copy (no internal values). */
function drawCustomFields(writer: PageWriter, design: PdfDesignSettings): void {
  const fields = design.customFields.filter((field) => field.showOnPage1);
  if (!fields.length) return;
  writer.gap(design.sectionGapPt / 2);
  writer.ensure(20 + fields.length * 14);
  drawBanglaText(writer.page, writer.font, design.labels.page1CustomFieldsTitle, {
    x: M,
    y: writer.y,
    fontSize: 9,
    color: INK,
  });
  writer.y -= 17;
  for (const field of fields) writer.keyValue(field.label, field.value);
}

function drawFooter(writer: PageWriter, input: InvoicePage1Input): void {
  const showPolicies = input.policies?.showPart1Policies !== false;
  const parts: string[] = [];
  if (input.footerNoteBn?.trim()) parts.push(input.footerNoteBn.trim());
  if (showPolicies && input.policies?.returnPolicyBn?.trim()) {
    parts.push(`রিটার্ন/এক্সচেঞ্জ: ${input.policies.returnPolicyBn.trim()}`);
  }
  if (showPolicies && input.policies?.supportInfoBn?.trim()) {
    parts.push(`সহায়তা: ${input.policies.supportInfoBn.trim()}`);
  }
  const combined = parts.join(' | ');
  if (!combined) return;
  const lines = wrapText(writer.font, sanitizeText(combined), 6.8, CONTENT_WIDTH);
  for (const line of lines) {
    writer.ensure(9.5);
    drawBanglaText(writer.page, writer.font, line, {
      x: M, y: writer.y, fontSize: 6.8, color: MUTED,
    });
    writer.gap(8.5);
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
  const safeTitle = sanitizeText(`${normalizeBrandNameBn(input.branding.brandNameBn)} ইনভয়েস ${input.orderNo}`).slice(0, 120);
  doc.setTitle(safeTitle);
  doc.setSubject('Customer invoice and courier sticker');
  doc.setCreator(`${sanitizeText(input.branding.brandNameEn)} print engine`);
  doc.setProducer(sanitizeText(input.branding.brandNameEn));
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
      drawBotanicalGroundedFooterStrip(page, { baseY: 15, compact: true });
    },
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
  const barcodeValue = stickerBarcodeValue(input.orderNo, input.courier.trackingCode);
  if (barcodeValue.value) {
    try {
      const barcode = await bwipjs.toBuffer({
        bcid: 'code128',
        text: barcodeValue.value,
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

  const qrPayload =
    buildStickerQrPayload(input.courier.trackingUrl, input.courier.trustedTrackingOrigin ?? '');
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

  let courierLogo: PDFImage | undefined;
  if (options?.courierLogoPng) {
    try {
      courierLogo = await doc.embedPng(options.courierLogoPng);
    } catch {
      warnings.push('কুরিয়ার লোগো এমবেড করা যায়নি');
    }
  }
  if (design.showSection.sticker) drawSticker(writer, input, codes, courierLogo, options?.observeStickerLine);
  drawCustomFields(writer, design);
  drawFooter(writer, input);

  const bytes = await doc.save();
  return { bytes, pageCount: writer.pageCount, warnings };
}
