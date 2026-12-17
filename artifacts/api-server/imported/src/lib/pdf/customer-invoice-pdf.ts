import { PDFDocument, StandardFonts, rgb, type Color, type PDFImage, type PDFPage } from 'pdf-lib';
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
  PageWriter,
  formatOrderDate,
  sanitizeText,
  type DensityProfile,
  type LayoutEvent,
  type PdfPalette,
} from './layout';
import { DEFAULT_PDF_DESIGN, hexToRgb01, type PdfDesignSettings } from './design';
import { formatInvoiceAddress, toBanglaDigitString } from './invoice-page1';

/**
 * Dedicated Official Customer Invoice PDF Renderer.
 *
 * Strictly customer-facing:
 * - NO Courier Box Sticker, NO cut lines, NO tracking barcode / consignment box, NO courier provider labels.
 * - NO internal admin, warehouse, QC checklist, fraud/risk, supplier/vendor, cost, or margin fields.
 *
 * Extra keys passed dynamically on an object are never read.
 */

const M = 36;
const CONTENT_WIDTH = A4.width - M * 2; // 523.28 pt

const CARD_BG = rgb(0.985, 0.99, 0.996);
const ROW_STRIPE = rgb(0.976, 0.983, 0.992);
const EMERALD_BG = rgb(0.91, 0.975, 0.935);
const EMERALD_BORDER = rgb(0.14, 0.58, 0.34);
const EMERALD_INK = rgb(0.08, 0.44, 0.24);
const AMBER_BG = rgb(1, 0.965, 0.89);
const AMBER_BORDER = rgb(0.84, 0.52, 0.05);
const AMBER_INK = rgb(0.58, 0.32, 0.02);
const DISCOUNT_INK = rgb(0.68, 0.16, 0.16);

const IVORY_BG = rgb(0.980, 0.980, 0.969);       // #FAFAF7 warm paper
const HERITAGE_GREEN = rgb(0.078, 0.325, 0.176);  // #14532D deep Bengal green
const BAMBOO_EARTH = rgb(0.545, 0.369, 0.235);    // #8B5E3C bamboo/terracotta
const HARVEST_GOLD = rgb(0.706, 0.325, 0.035);    // #B45309 golden paddy
const RIVER_TEAL = rgb(0.16, 0.45, 0.48);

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
  const accent = hexToRgb01(accentHex);
  const brand = accent ? rgb(accent.r, accent.g, accent.b) : rgb(0.11, 0.36, 0.72);
  const darken = (factor: number) =>
    accent
      ? rgb(accent.r * factor, accent.g * factor, accent.b * factor)
      : rgb(0.06, 0.21, 0.48);
  const wash = accent
    ? rgb(0.955 + accent.r * 0.04, 0.96 + accent.g * 0.036, 0.968 + accent.b * 0.03)
    : rgb(0.94, 0.965, 0.995);
  return {
    ink: INK,
    muted: MUTED,
    rule: RULE,
    white: WHITE,
    brand,
    brandDark: darken(0.58),
    brandWash: wash,
    onBrand: accentLuminance(accentHex) > 0.6 ? INK : WHITE,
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

/**
 * Draws the warm ivory paper canvas and subtle 5.5% Rural Bangla heritage watermark
 * (blooming Shapla water lily, river ripples, curved paddy sheaves, Pitha floral medallion).
 * Strictly nature, flora, crops & craft geometry — ZERO human or animal figures.
 */
function drawRuralBanglaBackdrop(page: PDFPage): void {
  // Warm ivory paper wash
  page.drawRectangle({
    x: 0,
    y: 0,
    width: A4.width,
    height: A4.height,
    color: IVORY_BG,
  });

  // Subtle centered heritage medallion watermark (5.5% opacity, never impairs legibility)
  const cx = A4.width / 2;
  const cy = A4.height * 0.45;
  page.drawCircle({
    x: cx,
    y: cy,
    size: 112,
    borderColor: HERITAGE_GREEN,
    borderWidth: 1.2,
    borderOpacity: 0.06,
  });
  page.drawCircle({
    x: cx,
    y: cy,
    size: 102,
    borderColor: HARVEST_GOLD,
    borderWidth: 0.7,
    borderOpacity: 0.055,
  });

  // Stylized blooming Shapla (water lily) petals at center of watermark
  const petals: Array<{ dx: number; dy: number; rx: number; ry: number }> = [
    { dx: 0, dy: 28, rx: 14, ry: 34 },
    { dx: -22, dy: 20, rx: 13, ry: 28 },
    { dx: 22, dy: 20, rx: 13, ry: 28 },
    { dx: -40, dy: 6, rx: 12, ry: 22 },
    { dx: 40, dy: 6, rx: 12, ry: 22 },
  ];
  for (const p of petals) {
    page.drawEllipse({
      x: cx + p.dx,
      y: cy + p.dy,
      xScale: p.rx,
      yScale: p.ry,
      color: HERITAGE_GREEN,
      opacity: 0.045,
      borderColor: HERITAGE_GREEN,
      borderWidth: 0.8,
      borderOpacity: 0.075,
    });
  }

  // Gentle river wave ripples beneath the Shapla
  for (let row = 0; row < 3; row += 1) {
    const wy = cy - 28 - row * 12;
    const span = 78 - row * 14;
    page.drawLine({
      start: { x: cx - span, y: wy },
      end: { x: cx + span, y: wy },
      thickness: 1.1,
      color: RIVER_TEAL,
      opacity: 0.07,
    });
  }

  // Symmetrical golden paddy sheaves (ধানের শীষ) flanking the Shapla
  for (const dir of [-1, 1] as const) {
    for (let g = 0; g < 7; g += 1) {
      const gx = cx + dir * (64 + g * 5.2);
      const gy = cy - 18 + g * 11;
      page.drawEllipse({
        x: gx,
        y: gy,
        xScale: 5.5,
        yScale: 2.6,
        color: HARVEST_GOLD,
        opacity: 0.065,
      });
    }
  }
}

/**
 * Draws the subtle Rural Bangla landscape frieze along the bottom of the header banner:
 * curved dochala village cottages, flowing river waves, traditional wooden boat (নৌকা),
 * blooming water lilies (শাপলা), and golden paddy grains. ZERO humans, ZERO animals.
 */
function drawHeaderRuralLandscapeFrieze(
  page: PDFPage,
  bandBottom: number,
  strokeColor: Color,
): void {
  const baseY = bandBottom + 3;

  // Flowing river wave lines across bottom of banner
  for (let i = 0; i < 6; i += 1) {
    const startX = M + i * 56;
    page.drawLine({
      start: { x: startX, y: baseY + 2 },
      end: { x: startX + 36, y: baseY + 2 },
      thickness: 0.6,
      color: strokeColor,
      opacity: 0.22,
    });
  }

  // Stylized rural thatched cottage (কুঁড়েঘর / বাংলা ঘর) — left bank
  const hx = M + 210;
  page.drawRectangle({
    x: hx,
    y: baseY + 3,
    width: 22,
    height: 11,
    borderColor: strokeColor,
    borderWidth: 0.7,
    borderOpacity: 0.28,
  });
  page.drawLine({
    start: { x: hx - 4, y: baseY + 14 },
    end: { x: hx + 11, y: baseY + 23 },
    thickness: 0.9,
    color: strokeColor,
    opacity: 0.3,
  });
  page.drawLine({
    start: { x: hx + 11, y: baseY + 23 },
    end: { x: hx + 26, y: baseY + 14 },
    thickness: 0.9,
    color: strokeColor,
    opacity: 0.3,
  });
  // Secondary smaller cottage beside it
  const h2x = hx + 28;
  page.drawRectangle({
    x: h2x,
    y: baseY + 3,
    width: 15,
    height: 8,
    borderColor: strokeColor,
    borderWidth: 0.6,
    borderOpacity: 0.22,
  });
  page.drawLine({
    start: { x: h2x - 3, y: baseY + 11 },
    end: { x: h2x + 7.5, y: baseY + 18 },
    thickness: 0.8,
    color: strokeColor,
    opacity: 0.25,
  });
  page.drawLine({
    start: { x: h2x + 7.5, y: baseY + 18 },
    end: { x: h2x + 18, y: baseY + 11 },
    thickness: 0.8,
    color: strokeColor,
    opacity: 0.25,
  });

  // Traditional Bangla wooden boat (নৌকা) with curved bamboo chhoi canopy on river
  const bx = hx + 64;
  page.drawLine({
    start: { x: bx, y: baseY + 7 },
    end: { x: bx + 8, y: baseY + 3 },
    thickness: 0.9,
    color: strokeColor,
    opacity: 0.32,
  });
  page.drawLine({
    start: { x: bx + 8, y: baseY + 3 },
    end: { x: bx + 32, y: baseY + 3 },
    thickness: 0.9,
    color: strokeColor,
    opacity: 0.32,
  });
  page.drawLine({
    start: { x: bx + 32, y: baseY + 3 },
    end: { x: bx + 40, y: baseY + 8 },
    thickness: 0.9,
    color: strokeColor,
    opacity: 0.32,
  });
  page.drawLine({
    start: { x: bx + 2, y: baseY + 7 },
    end: { x: bx + 38, y: baseY + 7 },
    thickness: 0.65,
    color: strokeColor,
    opacity: 0.26,
  });
  // Boat canopy (ছই)
  page.drawEllipse({
    x: bx + 20,
    y: baseY + 9,
    xScale: 9,
    yScale: 4.5,
    borderColor: strokeColor,
    borderWidth: 0.7,
    borderOpacity: 0.28,
  });

  // Small blooming Shapla lotus accent next to the river
  const sx = bx + 54;
  page.drawEllipse({ x: sx, y: baseY + 8, xScale: 2.6, yScale: 5.5, color: strokeColor, opacity: 0.24 });
  page.drawEllipse({ x: sx - 4, y: baseY + 6.5, xScale: 2.3, yScale: 4.2, color: strokeColor, opacity: 0.2 });
  page.drawEllipse({ x: sx + 4, y: baseY + 6.5, xScale: 2.3, yScale: 4.2, color: strokeColor, opacity: 0.2 });
}

/**
 * Draws the full-page Rural Bangla double heritage border:
 * - Outer deep forest-green border & inner earthy terracotta/bamboo border
 * - Traditional Nakshi Kantha running-stitch & diamond accents along edges
 * - Stylized bamboo-joint corner ornaments
 * - Subtle traditional Pitha floral seal motif centered above the footer
 */
function drawRuralBanglaPageFrame(page: PDFPage): void {
  const outer = 12;
  const inner = 16.5;

  // Outer deep Bengal green border
  page.drawRectangle({
    x: outer,
    y: outer,
    width: A4.width - outer * 2,
    height: A4.height - outer * 2,
    borderColor: HERITAGE_GREEN,
    borderWidth: 1.1,
    borderOpacity: 0.55,
  });

  // Inner bamboo-terracotta hairline border
  page.drawRectangle({
    x: inner,
    y: inner,
    width: A4.width - inner * 2,
    height: A4.height - inner * 2,
    borderColor: BAMBOO_EARTH,
    borderWidth: 0.6,
    borderOpacity: 0.45,
  });

  // Nakshi Kantha stitched dash motif along left, right, and bottom margins
  const stitchGap = 14;
  for (let x = inner + 22; x < A4.width - inner - 22; x += stitchGap) {
    page.drawLine({
      start: { x, y: (outer + inner) / 2 },
      end: { x: x + 6, y: (outer + inner) / 2 },
      thickness: 0.65,
      color: HARVEST_GOLD,
      opacity: 0.45,
    });
  }
  for (let y = inner + 24; y < A4.height - 110; y += stitchGap) {
    page.drawLine({
      start: { x: (outer + inner) / 2, y },
      end: { x: (outer + inner) / 2, y: y + 6 },
      thickness: 0.65,
      color: HARVEST_GOLD,
      opacity: 0.4,
    });
    page.drawLine({
      start: { x: A4.width - (outer + inner) / 2, y },
      end: { x: A4.width - (outer + inner) / 2, y: y + 6 },
      thickness: 0.65,
      color: HARVEST_GOLD,
      opacity: 0.4,
    });
  }

  // Stylized bamboo-joint corner flourishes (bottom-left and bottom-right)
  const corners = [
    { x: inner + 3, y: inner + 3, dx: 1, dy: 1 },
    { x: A4.width - inner - 3, y: inner + 3, dx: -1, dy: 1 },
  ];
  for (const c of corners) {
    // Horizontal & vertical bamboo stalks
    page.drawLine({
      start: { x: c.x, y: c.y },
      end: { x: c.x + c.dx * 18, y: c.y },
      thickness: 1.2,
      color: HERITAGE_GREEN,
      opacity: 0.55,
    });
    page.drawLine({
      start: { x: c.x, y: c.y },
      end: { x: c.x, y: c.y + c.dy * 18 },
      thickness: 1.2,
      color: HERITAGE_GREEN,
      opacity: 0.55,
    });
    // Bamboo joint node dots
    page.drawCircle({
      x: c.x + c.dx * 9,
      y: c.y,
      size: 1.4,
      color: HARVEST_GOLD,
      opacity: 0.7,
    });
    page.drawCircle({
      x: c.x,
      y: c.y + c.dy * 9,
      size: 1.4,
      color: HARVEST_GOLD,
      opacity: 0.7,
    });
  }

  // Subtle traditional Nakshi Pitha floral seal centered on the footer divider rule
  const fx = A4.width / 2;
  const fy = M + 8;
  page.drawCircle({
    x: fx,
    y: fy,
    size: 4.2,
    color: IVORY_BG,
    borderColor: HARVEST_GOLD,
    borderWidth: 0.7,
    borderOpacity: 0.65,
  });
  page.drawCircle({
    x: fx,
    y: fy,
    size: 1.6,
    color: HERITAGE_GREEN,
    opacity: 0.65,
  });
  for (const dir of [-1, 1] as const) {
    page.drawEllipse({
      x: fx + dir * 9,
      y: fy,
      xScale: 3.2,
      yScale: 1.4,
      color: HARVEST_GOLD,
      opacity: 0.55,
    });
  }
}

function drawHeader(
  writer: PageWriter,
  input: CustomerInvoiceOnlyInput,
  design: PdfDesignSettings,
  logoImage: PDFImage | undefined,
): void {
  const { page, latinBold, palette } = writer;
  const isLightAccent = accentLuminance(design.accentHex) > 0.6;
  const softOnBrand = isLightAccent ? rgb(0.2, 0.24, 0.3) : rgb(0.89, 0.94, 1);

  const badgeWidth = 186;
  const badgeX = A4.width - M - badgeWidth;
  const orderText = sanitizeText(input.orderNo);
  const invoiceNoText = sanitizeText(input.invoiceNo);
  const dateText = formatOrderDate(input.createdAtIso);
  const statusText = sanitizeText(input.orderStatusBn);
  const orderLines = wrapText(writer.font, orderText, writer.size(9.5), badgeWidth - 20);
  const bandHeight = Math.max(
    86,
    62 + orderLines.length * 12 + (invoiceNoText ? 11 : 0) + (statusText ? 13 : 0),
  );

  // Top dark accent trim + branded banner
  page.drawRectangle({
    x: 0,
    y: A4.height - 4,
    width: A4.width,
    height: 4,
    color: palette.brandDark,
  });
  page.drawRectangle({
    x: 0,
    y: A4.height - 4 - bandHeight,
    width: A4.width,
    height: bandHeight,
    color: palette.brand,
  });
  page.drawLine({
    start: { x: 0, y: A4.height - 4 - bandHeight },
    end: { x: A4.width, y: A4.height - 4 - bandHeight },
    thickness: 1.4,
    color: palette.brandDark,
  });

  const bandTop = A4.height - 4;
  const bandBottom = bandTop - bandHeight;
  drawHeaderRuralLandscapeFrieze(page, bandBottom, palette.onBrand);

  // Brand logo plate (optional)
  const logoBox = 40;
  let titleX = M;
  if (logoImage && design.logoPosition !== 'hidden') {
    const logoX =
      design.logoPosition === 'left'
        ? M
        : design.logoPosition === 'center'
          ? (badgeX + M - logoBox) / 2
          : badgeX - logoBox - 12;
    const logoY = bandBottom + (bandHeight - logoBox) / 2;
    page.drawRectangle({
      x: logoX,
      y: logoY,
      width: logoBox,
      height: logoBox,
      color: WHITE,
      borderColor: palette.brandDark,
      borderWidth: 0.7,
    });
    const pad = 4;
    page.drawImage(logoImage, {
      x: logoX + pad,
      y: logoY + pad,
      width: logoBox - pad * 2,
      height: logoBox - pad * 2,
    });
    if (design.logoPosition === 'left') {
      titleX = M + logoBox + 12;
    }
  }

  const leftMaxWidth = Math.max(150, badgeX - titleX - 14);
  const brandBn = sanitizeText(input.branding.brandNameBn) || 'পঞ্চবিন্দু';
  const brandEn = sanitizeText(input.branding.brandNameEn || 'Panchabindu').toUpperCase();

  const brandDraw = draw(writer, brandBn, {
    x: titleX,
    y: bandTop - 22,
    fontSize: 16.5,
    color: palette.onBrand,
    maxWidth: leftMaxWidth,
    kind: 'identity',
    label: 'header-brand',
  });

  const subY = Math.min(bandTop - 37, brandDraw.lastBaselineY - 12);
  page.drawText(`${brandEn}  ·  OFFICIAL CUSTOMER INVOICE`, {
    x: titleX,
    y: subY,
    size: writer.size(6.6),
    font: latinBold,
    color: softOnBrand,
  });

  const supportParts = [
    input.branding.supportPhone
      ? `হেল্পলাইন: ${toBanglaDigitString(sanitizeText(input.branding.supportPhone))}`
      : '',
    input.branding.supportEmail ? sanitizeText(input.branding.supportEmail) : '',
  ].filter(Boolean);
  const tagline = supportParts.length
    ? `ক্রেতার অফিসিয়াল কপি  ·  ${supportParts.join('  ·  ')}`
    : 'ক্রেতার অফিসিয়াল ইনভয়েস কপি';

  draw(writer, tagline, {
    x: titleX,
    y: subY - 14,
    fontSize: 7.8,
    color: softOnBrand,
    maxWidth: leftMaxWidth,
    kind: 'identity',
    label: 'header-support',
  });

  // Right-side frosted Invoice Card inside the header banner
  const cardPadY = 9;
  const cardY = bandBottom + cardPadY;
  const cardH = bandHeight - cardPadY * 2;
  page.drawRectangle({
    x: badgeX,
    y: cardY,
    width: badgeWidth,
    height: cardH,
    color: WHITE,
    borderColor: palette.brandDark,
    borderWidth: 0.7,
  });
  page.drawRectangle({
    x: badgeX,
    y: cardY,
    width: 3.5,
    height: cardH,
    color: palette.brandDark,
  });

  const infoX = badgeX + 11;
  const infoMaxW = badgeWidth - 18;
  page.drawText('INVOICE / ORDER NO', {
    x: infoX,
    y: cardY + cardH - 13,
    size: 5.8,
    font: latinBold,
    color: MUTED,
  });

  const ordDraw = drawBanglaText(page, writer.font, orderText, {
    x: infoX,
    y: cardY + cardH - 24.5,
    fontSize: writer.size(9.5),
    color: INK,
    maxWidth: infoMaxW,
    onLine: (line) => writer.recordIdentity('header-order', line, infoX, cardY + cardH - 24.5),
  });

  let infoY = Math.min(cardY + cardH - 36, ordDraw.lastBaselineY - 10.5);
  if (invoiceNoText && invoiceNoText !== orderText) {
    const invDraw = drawBanglaText(page, writer.font, `ইনভয়েস: ${invoiceNoText}`, {
      x: infoX,
      y: infoY,
      fontSize: writer.size(7.2),
      color: palette.brandDark,
      maxWidth: infoMaxW,
      onLine: (line) => writer.recordIdentity('header-invoice', line, infoX, infoY),
    });
    infoY = invDraw.lastBaselineY - 10.5;
  }

  drawBanglaText(page, writer.font, `তারিখ: ${dateText}`, {
    x: infoX,
    y: infoY,
    fontSize: writer.size(7.2),
    color: MUTED,
    maxWidth: infoMaxW,
    onLine: (line) => writer.recordIdentity('header-date', line, infoX, infoY),
  });

  if (statusText) {
    drawBanglaText(page, writer.font, `অবস্থা: ${statusText}`, {
      x: infoX,
      y: infoY - 10.5,
      fontSize: writer.size(7.3),
      color: palette.brandDark,
      maxWidth: infoMaxW,
      onLine: (line) => writer.recordLine('value', 'অবস্থা', line, infoX, infoY - 10.5),
    });
  }

  writer.y = bandBottom - 16;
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
    26 + // top strip + title
    Math.max(1, lineCount(input.customer.name, 10.5, leftInnerW)) * 13 +
    (customerPublicId ? 12 : 0) +
    Math.max(1, lineCount(phoneDisplay, 9, leftInnerW)) * 11.5 +
    (recipientPhoneLine ? 11.5 : 0) +
    (extras ? lineCount(extras, 7.8, leftInnerW) * 10.5 : 0) +
    (customerTypeBadge ? 17 : 0) +
    12 + // divider
    Math.max(1, lineCount(fullAddress, 8.6, leftInnerW)) * 11.5 +
    (landmarkLine ? lineCount(landmarkLine, 7.6, leftInnerW) * 10 + 2 : 0) +
    (weightLine ? 12 : 0) +
    10;

  const showPaymentRef = input.policies?.showPart1PaymentRef !== false;
  const paymentRefValue = showPaymentRef && input.payment.reference ? sanitizeText(input.payment.reference) : '';
  const totalUnits = input.items.reduce((sum, item) => sum + item.quantity, 0);
  const rightRows: Array<{ label: string; value: string; isBadge?: boolean }> = [
    { label: 'পেমেন্ট পদ্ধতি', value: sanitizeText(input.payment.methodBn) || '—' },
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
    const lines = Math.max(1, lineCount(row.value, 8.4, rightValW));
    return acc + lines * 12 + (row.isBadge ? 5 : 2);
  }, 0);
  const rightHeight = 28 + rightRowsHeight + 10;

  const cardHeight = Math.max(114, leftHeight, rightHeight);

  // Fallback for extraordinarily long content that exceeds a single page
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
    writer.sectionTitle('পেমেন্ট ও অর্ডার বিবরণ', palette.brandDark, palette.brandWash);
    for (const row of rightRows) writer.keyValue(row.label, row.value);
    writer.gap(12);
    return;
  }

  writer.ensure(cardHeight + 14);
  const page = writer.page;
  const top = writer.y;

  // Left card: Customer & Delivery Details
  page.drawRectangle({
    x: leftX,
    y: top - cardHeight,
    width: leftW,
    height: cardHeight,
    color: palette.brandWash,
    borderColor: palette.rule,
    borderWidth: 0.7,
  });
  page.drawRectangle({
    x: leftX,
    y: top - 3,
    width: leftW,
    height: 3,
    color: palette.brand,
  });

  // Right card: Payment & Order Summary
  page.drawRectangle({
    x: rightX,
    y: top - cardHeight,
    width: rightW,
    height: cardHeight,
    color: CARD_BG,
    borderColor: palette.rule,
    borderWidth: 0.7,
  });
  page.drawRectangle({
    x: rightX,
    y: top - 3,
    width: rightW,
    height: 3,
    color: palette.brandDark,
  });

  // Draw Left Card Contents
  let ly = top - 16;
  const lx = leftX + 12;
  draw(writer, 'গ্রাহক ও ডেলিভারি ঠিকানা', {
    x: lx,
    y: ly,
    fontSize: 7.8,
    color: palette.brandDark,
    kind: 'label',
    label: 'section-customer',
  });
  ly -= 15;
  const nameDraw = draw(writer, sanitizeText(input.customer.name), {
    x: lx,
    y: ly,
    fontSize: 10.5,
    color: INK,
    maxWidth: leftInnerW,
    kind: 'value',
    label: 'গ্রাহকের নাম',
  });
  ly = Math.min(ly, nameDraw.lastBaselineY) - 11.5;
  if (customerPublicId) {
    const idDraw = draw(writer, `গ্রাহক আইডি: ${customerPublicId}`, {
      x: lx,
      y: ly,
      fontSize: 8.1,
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
    color: INK,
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
    color: palette.rule,
  });
  ly -= 12;

  const addrDraw = draw(writer, fullAddress, {
    x: lx,
    y: ly,
    fontSize: 8.6,
    color: INK,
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

  // Draw Right Card Contents
  let ry = top - 16;
  const rx = rightX + 12;
  draw(writer, 'পেমেন্ট ও অর্ডার সারসংক্ষেপ', {
    x: rx,
    y: ry,
    fontSize: 7.8,
    color: palette.brandDark,
    kind: 'label',
    label: 'section-payment',
  });
  ry -= 16;

  const isPaid =
    input.payment.statusCode === 'paid' ||
    input.payment.statusBn === 'পরিশোধিত' ||
    input.totals.codCollectablePoisha <= 0;

  for (const row of rightRows) {
    draw(writer, row.label, {
      x: rx,
      y: ry,
      fontSize: 7.8,
      color: MUTED,
      kind: 'label',
      label: row.label,
    });
    if (row.isBadge) {
      const valText = row.value;
      const badgeW = Math.min(rightValW, measureLine(font, valText, writer.size(7.6)) + 12);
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
        fontSize: 7.6,
        color: isPaid ? EMERALD_INK : AMBER_INK,
        kind: 'value',
        label: row.label,
      });
      ry -= 16;
    } else {
      const vDraw = draw(writer, row.value, {
        x: rx + 86,
        y: ry,
        fontSize: 8.3,
        color: INK,
        maxWidth: rightValW,
        kind: 'value',
        label: row.label,
      });
      ry = vDraw.lastBaselineY - 12.5;
    }
  }

  writer.y = top - cardHeight - Math.max(12, design.sectionGapPt * 0.85);
}

const COL = { index: 28, item: 266, qty: 46, unit: 88 } as const;
const HEADER_HEIGHT = 20;

function drawItemTableHeader(writer: PageWriter): void {
  const { page, font, palette } = writer;
  const top = writer.y;
  page.drawRectangle({
    x: M,
    y: top - HEADER_HEIGHT,
    width: CONTENT_WIDTH,
    height: HEADER_HEIGHT,
    color: palette.brandDark,
  });
  const baseline = top - 13.5;
  const qtyX = M + COL.index + COL.item + 4;
  const unitRight = qtyX + COL.qty + COL.unit - 8;
  const totalRight = A4.width - M - 8;

  drawBanglaText(page, font, 'ক্রম', { x: M + 8, y: baseline, fontSize: 7.5, color: WHITE });
  drawBanglaText(page, font, 'পণ্য ও বিবরণ', { x: M + COL.index + 6, y: baseline, fontSize: 7.5, color: WHITE });
  drawBanglaText(page, font, 'পরিমাণ', { x: qtyX, y: baseline, fontSize: 7.5, color: WHITE });
  const unitW = measureLine(font, 'একক মূল্য', 7.5);
  drawBanglaText(page, font, 'একক মূল্য', { x: unitRight - unitW, y: baseline, fontSize: 7.5, color: WHITE });
  const totalW = measureLine(font, 'মোট মূল্য', 7.5);
  drawBanglaText(page, font, 'মোট মূল্য', { x: totalRight - totalW, y: baseline, fontSize: 7.5, color: WHITE });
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

  // Subtle section title bar above the items table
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

  drawItemTableHeader(writer);

  const borderColor = hexToRgb01(design.table.borderHex);
  const rowRule = borderColor ? rgb(borderColor.r, borderColor.g, borderColor.b) : palette.rule;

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

    // Alternating row tint
    page.drawRectangle({
      x: M,
      y: top - rowHeight,
      width: CONTENT_WIDTH,
      height: rowHeight,
      color: index % 2 === 1 ? ROW_STRIPE : WHITE,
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
          borderColor: palette.rule,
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
        color: INK,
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
      color: INK,
    });
    drawRightBangla(writer, money(item.unitPricePoisha), {
      xRight: unitRight,
      y: firstBaseline,
      fontSize: 8.4,
      color: INK,
    });
    drawRightBangla(writer, money(item.lineTotalPoisha), {
      xRight: totalRight,
      y: firstBaseline,
      fontSize: 8.8,
      color: INK,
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

  const customFields = design.customFields.filter((f) => f.showOnPage1);

  const noteCardH = noteLines.length ? 24 + noteLines.length * 11 + 8 : 0;
  const returnCardH = returnLines.length ? 24 + returnLines.length * 10.5 + 8 : 0;
  const supportCardH = supportLines.length ? 24 + supportLines.length * 10.5 + 8 : 0;
  const leftTotalH =
    (noteCardH ? noteCardH + 8 : 0) +
    (returnCardH ? returnCardH + 8 : 0) +
    (supportCardH ? supportCardH + 4 : 0);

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

  // Fallback for extraordinarily tall policy/notes text so nothing ever gets clipped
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

    // 1. Left Column: Instructions, Return Policy, Support Card
    let ly = top;
    if (noteCardH > 0) {
      page.drawRectangle({
        x: leftX,
        y: ly - noteCardH,
        width: leftW,
        height: noteCardH,
        color: palette.brandWash,
        borderColor: palette.rule,
        borderWidth: 0.6,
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
          color: INK,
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
        color: CARD_BG,
        borderColor: palette.rule,
        borderWidth: 0.6,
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
        color: CARD_BG,
        borderColor: palette.rule,
        borderWidth: 0.6,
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

    // 2. Right Column: Financial Summary Ledger Card
    page.drawRectangle({
      x: rightX,
      y: top - rightCardH,
      width: rightW,
      height: rightCardH,
      color: WHITE,
      borderColor: palette.rule,
      borderWidth: 0.8,
    });
    // Header strip of financial card
    page.drawRectangle({
      x: rightX,
      y: top - finHeaderH,
      width: rightW,
      height: finHeaderH,
      color: palette.brandWash,
    });
    page.drawLine({
      start: { x: rightX, y: top - finHeaderH },
      end: { x: rightX + rightW, y: top - finHeaderH },
      thickness: 0.6,
      color: palette.rule,
    });
    draw(writer, 'বিল ও পেমেন্ট হিসাব', {
      x: rightX + 12,
      y: top - 14,
      fontSize: 8.2,
      color: palette.brandDark,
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
        color: r.negative ? DISCOUNT_INK : INK,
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
      color: input.totals.advancePaidPoisha > 0 ? EMERALD_INK : INK,
      kind: 'value',
      label: 'অগ্রিম পরিশোধিত',
    });

    // Refund, Courier Deduction & Net Paid rows (only when refund/adjustment recorded)
    let afterAdvY = advY;
    if (refundRows.length > 0) {
      afterAdvY -= 6;
      page.drawLine({
        start: { x: rxLeft, y: afterAdvY },
        end: { x: rxRight, y: afterAdvY },
        thickness: 0.5,
        color: palette.rule,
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
          color: rr.negative ? DISCOUNT_INK : rr.accent ? EMERALD_INK : INK,
          kind: 'value',
          label: rr.label,
        });
        afterAdvY -= 14.5;
      }
      afterAdvY += 10;
    }

    // Settlement Status Box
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
        color: INK,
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
    drawRuralBanglaPageFrame(page);
    const ruleY = M + 8;
    const textY = M - 6;
    page.drawLine({
      start: { x: M, y: ruleY },
      end: { x: A4.width - M, y: ruleY },
      thickness: 0.6,
      color: writer.palette.rule,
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
  });
  writer.newPage();
  drawRuralBanglaBackdrop(writer.page);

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
