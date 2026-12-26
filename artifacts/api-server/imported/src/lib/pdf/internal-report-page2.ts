import bwipjs from 'bwip-js';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { formatPoishaToBdt } from '../money';
import { drawBanglaText, loadBanglaFont, wrapText } from './bangla-typesetter';
import {
  A4,
  INK,
  MUTED,
  RULE,
  sanitizeText,
  formatOrderDate,
  PageWriter,
  type DensityProfile,
  type PdfPalette,
} from './layout';
import {
  DEFAULT_PDF_DESIGN,
  hexToRgb01,
  prefersDarkTextOnAccent,
  type PdfDesignSettings,
} from './design';
import {
  formatCallStatusBn,
  formatCourierProviderBn,
  formatDiscountBearerLabel,
  formatOrderSourceBn,
  formatOrderStatusBn,
  formatPaymentMethodBn,
  formatPaymentStatusBn,
  isCallPending,
  normalizeBrandNameBn,
} from './labels';

/**
 * Page 2 of the two-page order document: the internal warehouse / supplier / financial
 * report. This page is super-admin only — the caller must never pass it to a customer or a
 * vendor role. All money figures are printed with their estimated/actual labels preserved.
 */

// Same A4 content margin as page 1 (invoice-page1.ts). A tighter value here pushed the
// internal-report text 2 pt outside the shared print margin contract.
const M = 36;
const CONTENT_WIDTH = A4.width - M * 2;

// Calm muted pastel section washes for the minimalist internal sheet.
const SECTION_TINTS = {
  sky: { accent: rgb(0.28, 0.56, 0.78), bg: rgb(0.94, 0.975, 0.995) },
  slate: { accent: rgb(0.45, 0.51, 0.58), bg: rgb(0.96, 0.968, 0.976) },
  amber: { accent: rgb(0.75, 0.56, 0.2), bg: rgb(0.992, 0.972, 0.925) },
  emerald: { accent: rgb(0.2, 0.58, 0.42), bg: rgb(0.935, 0.982, 0.958) },
} as const;

function buildPalette(accentHex: string): PdfPalette {
  const accent = hexToRgb01(accentHex);
  const brand = accent ? rgb(accent.r, accent.g, accent.b) : rgb(0.22, 0.42, 0.62);
  return {
    ink: rgb(0.11, 0.14, 0.18),
    muted: rgb(0.42, 0.46, 0.52),
    rule: rgb(0.85, 0.88, 0.91),
    white: rgb(1, 1, 1),
    brand,
    brandDark: accent ? rgb(accent.r * 0.62, accent.g * 0.62, accent.b * 0.62) : rgb(0.12, 0.26, 0.42),
    brandWash: accent
      ? rgb(0.955 + accent.r * 0.04, 0.96 + accent.g * 0.035, 0.965 + accent.b * 0.03)
      : rgb(0.95, 0.965, 0.985),
    onBrand: prefersDarkTextOnAccent(accentHex) ? rgb(0.11, 0.14, 0.18) : rgb(1, 1, 1),
  };
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

function toBn(value: string | number): string {
  return String(value).replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

function money(poisha: number): string {
  return formatPoishaToBdt(Math.round(poisha), 'bn');
}

type CompactField = readonly [label: string, value: string];

/** Two compact label/value cells per row. Values wrap intact; nothing is clipped. */
function drawCompactFields(
  writer: PageWriter,
  fields: readonly CompactField[],
  fontSize = 7.2,
): void {
  const columns = 2;
  const cellWidth = CONTENT_WIDTH / columns;
  const labelWidth = 68;
  const gap = 4;
  const valueWidth = cellWidth - labelWidth - gap - 5;
  const scaledSize = writer.size(fontSize);
  const lineHeight = scaledSize * 1.22 + 1.2;
  for (let offset = 0; offset < fields.length; offset += columns) {
    const row = fields.slice(offset, offset + columns);
    const wrapped = row.map(([label, value]) => ({
      label,
      value: sanitizeText(value) || '—',
      labels: wrapText(writer.font, sanitizeText(label), scaledSize, labelWidth),
      values: wrapText(writer.font, sanitizeText(value) || '—', scaledSize, valueWidth),
    }));
    const lineCount = Math.max(1, ...wrapped.map((cell) => Math.max(cell.labels.length, cell.values.length)));
    const rowHeight = lineCount * lineHeight + 2;
    const pageBudget = A4.height - 2 * M - 24;
    if (rowHeight > pageBudget) {
      for (const [label, value] of row) writer.keyValue(label, value);
      continue;
    }
    writer.ensure(rowHeight + 2);
    const top = writer.y;
    for (const [column, cell] of wrapped.entries()) {
      const x = M + column * cellWidth;
      for (let line = 0; line < lineCount; line += 1) {
        const y = top - line * lineHeight;
        const label = cell.labels[line];
        const value = cell.values[line];
        if (label) {
          drawBanglaText(writer.page, writer.font, label, { x, y, fontSize: scaledSize, color: MUTED });
          writer.recordLine('label', cell.label, label, x, y);
        }
        if (value) {
          const valueX = x + labelWidth + gap;
          drawBanglaText(writer.page, writer.font, value, { x: valueX, y, fontSize: scaledSize, color: INK });
          writer.recordLine('value', cell.label, value, valueX, y);
        }
      }
    }
    writer.y = top - rowHeight;
  }
}

export interface InternalReportLine {
  lineNo: number;
  vendorCode: string;
  vendorBusinessName: string;
  vendorId?: string;
  vendorContactPhone?: string;
  vendorPayoutMethodBn?: string;
  weightGrams?: number;
  warehouseBinCode?: string;
  consignmentLotRef?: string;
  internalVendorSku: string;
  publicSku: string;
  productNameBn: string;
  variantTitleBn: string;
  quantity: number;
  unitSalePricePoisha?: number;
  lineSaleSubtotalPoisha?: number;
  snapSupplierCostPoisha?: number;
  snapSupplierProfitPoisha?: number;
  snapSupplierPayablePoisha?: number;
  lineSupplierCostTotalPoisha?: number;
  lineSupplierProfitTotalPoisha?: number;
  lineSupplierPayableTotalPoisha?: number;
  snapPlatformMarginPoisha?: number;
  linePlatformMarginTotalPoisha?: number;
  commissionBp?: number;
  allocatedPromoDiscountPoisha?: number;
  lineNetPlatformMarginPoisha?: number;
}

export interface InternalReportAccounting {
  grossMerchandiseSubtotalPoisha: number;
  promoDiscountPoisha: number;
  productDiscountPoisha?: number;
  couponDiscountPoisha?: number;
  additionalChargePoisha?: number;
  netMerchandiseSalesPoisha?: number;
  customerDeliveryChargePoisha: number;
  estimatedActualCourierCostPoisha: number;
  actualCourierCostPoisha?: number | null;
  deliverySubsidyPoisha: number;
  packagingMaterialCostPoisha: number;
  totalCustomerPayablePoisha: number;
  advancePaidPoisha: number;
  codCollectablePoisha: number;
  totalSupplierCostPoisha: number;
  totalSupplierProfitPoisha: number;
  totalSupplierPayableEscrowPoisha: number;
  grossPlatformMarginPoisha: number;
  estimatedVatOnMarginPoisha: number;
  netPlatformRetainedProfitPoisha: number;
  actualNetProfitPoisha?: number | null;
  discountBorneBy?: 'company' | 'vendor';
  estimatedCodFeePoisha?: number;
  codFeeBp?: number;
  estimatedMfsFeePoisha?: number;
  mfsFeeBp?: number;
  totalEstimatedExpensesPoisha?: number;
  netCashReconciliationPoisha?: number;
  vendorSplitBreakdown?: Array<{
    vendorCode: string;
    vendorNameBn: string;
    vendorContactPhone?: string;
    payoutMethodBn?: string;
    payoutAccountNo?: string;
    productLotSummary?: string;
    itemsCount: number;
    totalUnits: number;
    supplierCostPoisha: number;
    supplierProfitPoisha: number;
    supplierPayablePoisha: number;
    platformMarginPoisha: number;
    payoutStatus?: 'Escrow' | 'Unpaid' | 'Paid';
    releaseDueDateIso?: string | null;
    releaseDueDateLabelBn?: string;
    escrowHoldDays?: number;
  }>;
}

export interface InternalReportPage2Input {
  orderNo: string;
  createdAtIso: string;
  orderStatus?: string;
  orderSource?: string;
  callStatus?: string;
  callAttempts?: number;
  addressQualityScore?: number;
  riskScore?: number;
  paymentVerifiedBy?: string | null;
  fraudRiskTierBn?: string;
  courierProvider?: string;
  consignmentId?: string;
  trackingCode?: string;
  paymentMethod?: string;
  paymentStatus?: string;
  manualPaymentTrxId?: string | null;
  paymentSubmissions?: Array<{ trxId: string; provider?: string; amountPoisha: number; status: string; reviewNote?: string | null; submittedAt?: string; reviewedAt?: string | null; reviewedByUsername?: string | null }>;
  customerName?: string;
  customerPhone?: string;
  customerPublicId?: string;
  accountHolderName?: string;
  accountHolderPhone?: string;
  customerFullAddressBn?: string;
  postCode?: string;
  recipientCity?: string;
  recipientZone?: string;
  totalWeightGrams?: number;
  courierReadinessReady?: boolean;
  courierMissingSummaryBn?: string;
  printCount: number;
  isReprintWarning: boolean;
  escrowHoldDays: number;
  estimatedMaturityDaysLabelBn: string;
  internalStaffNote?: string;
  packagingStatusBn?: string;
  holdingPolicyBn?: string;
  /** Order activity, newest first. Built from the immutable audit trail. */
  activityLog?: Array<{ actionCode: string; summaryBn: string; actorUsername: string; createdAt: string }>;
  /** Payment and refund facts that exist for this order. */
  transactionInfo?: {
    trxId?: string | null;
    gateway?: string | null;
    amountPoisha?: number;
    refundPoisha?: number;
    verifiedBy?: string | null;
    statusBn?: string;
  };
  /** Courier money facts for this order, when a remittance exists. */
  courierSettlement?: {
    expectedCodPoisha?: number;
    remittedPoisha?: number;
    shortPaymentPoisha?: number;
    feePoisha?: number;
    settledAt?: string | null;
  };
  courierSettlements?: Array<{
    reference: string; provider: string; expectedCodPoisha: number; remittedPoisha: number;
    feePoisha: number; shortPaymentPoisha: number; adjustmentPoisha?: number;
    settledAt: string; recordedBy: string; note?: string; consignmentId?: string; proofReference?: string | null;
  }>;
  refunds?: Array<{
    code: string; amountPoisha: number; status: string; channel: string;
    reference?: string | null; requestedBy: string; approvedBy?: string | null;
    createdAt: string; resolvedAt?: string | null; details?: string;
  }>;
  /** Who packed, checked and approved the money copy. */
  qcSignoffs?: {
    packingOfficer?: string | null;
    qcReviewer?: string | null;
    financialReviewer?: string | null;
    completedAt?: string | null;
  };
  printedAtIso?: string;
  qcConfirmation?: {
    warehouseStaff?: string | null;
    supplierConfirmed?: boolean;
    packingStaff?: string | null;
    qcCheckedBy?: string | null;
    verifiedAt?: string | null;
    internalRemarks?: string | null;
  };
  sectionVisibility?: {
    paymentSubmissions?: boolean;
    profitFormula?: boolean;
    qcChecklist?: boolean;
    confirmation?: boolean;
  };
  checklistItemsBn: string[];
  accountingSummary?: InternalReportAccounting;
  lines: InternalReportLine[];
  branding: { brandNameBn: string };
}

export interface InternalReportPage2Result {
  bytes: Uint8Array;
  pageCount: number;
}

/** Optional in-process layout diagnostics. Events contain private data and must not be logged. */
export interface InternalReportLayoutEvent {
  kind: 'label' | 'value' | 'paragraph' | 'identity';
  label?: string;
  text: string;
  page: number;
  x: number;
  y: number;
}

function drawHeader(writer: PageWriter, input: InternalReportPage2Input): void {
  const { page, font, palette } = writer;
  const orderLines = wrapText(font, sanitizeText(input.orderNo), 9, 145);
  const bandHeight = Math.max(50, 42 + orderLines.length * 10.5);
  // Minimalist light header with subtle top accent rule instead of heavy dark block.
  page.drawRectangle({
    x: M,
    y: A4.height - M - bandHeight + 24,
    width: CONTENT_WIDTH,
    height: bandHeight,
    color: SECTION_TINTS.slate.bg,
  });
  page.drawRectangle({
    x: M,
    y: A4.height - M + 22,
    width: CONTENT_WIDTH,
    height: 2.2,
    color: palette.brand,
  });
  const topY = A4.height - M + 7;
  drawBanglaText(page, font, 'Part 3 – অভ্যন্তরীণ ওয়্যারহাউস ও অ্যাকাউন্টস কপি', {
    x: M + 8,
    y: topY,
    fontSize: 11.4,
    color: INK,
  });
  drawBanglaText(page, font, 'INTERNAL WAREHOUSE & ACCOUNTS COPY — কেবল সুপার অ্যাডমিন', {
    x: M + 8,
    y: topY - 15,
    fontSize: 6.9,
    color: MUTED,
  });
  const rightX = A4.width - M - 148;
  drawBanglaText(page, font, sanitizeText(input.orderNo), {
    x: rightX, y: topY + 1, fontSize: 8.8, color: INK, maxWidth: 140,
    onLine: (line) => writer.recordIdentity('header-order', line, rightX, topY + 1),
  });
  drawBanglaText(page, font, formatOrderDate(input.createdAtIso), {
    x: rightX, y: topY - 10 - orderLines.length * 1, fontSize: 6.9, color: MUTED, maxWidth: 140,
    onLine: (line) => writer.recordIdentity('header-date', line, rightX, topY - 10 - orderLines.length * 1),
  });
  drawBanglaText(page, font, `প্রিন্ট #${toBn(input.printCount)}${input.isReprintWarning ? ' (পুনর্মুদ্রণ)' : ''}`, {
    x: rightX, y: topY - 21 - orderLines.length * 1, fontSize: 6.9, color: MUTED, maxWidth: 140,
  });
  writer.y = A4.height - M - bandHeight + 16;

  if (isCallPending(input.callStatus)) {
    const alertH = 14;
    const alertY = writer.y - alertH;
    page.drawRectangle({
      x: M,
      y: alertY,
      width: CONTENT_WIDTH,
      height: alertH,
      color: rgb(0.996, 0.918, 0.918),
      borderColor: rgb(0.78, 0.12, 0.12),
      borderWidth: 1,
    });
    // Crisp vector warning triangle (zero emoji reliance)
    const tx = M + 7;
    const ty = alertY + 3;
    page.drawLine({ start: { x: tx + 4, y: ty + 8 }, end: { x: tx, y: ty }, thickness: 1, color: rgb(0.72, 0.08, 0.08) });
    page.drawLine({ start: { x: tx + 4, y: ty + 8 }, end: { x: tx + 8, y: ty }, thickness: 1, color: rgb(0.72, 0.08, 0.08) });
    page.drawLine({ start: { x: tx, y: ty }, end: { x: tx + 8, y: ty }, thickness: 1, color: rgb(0.72, 0.08, 0.08) });
    page.drawText('!', { x: tx + 2.8, y: ty + 1.5, size: 5.5, font: writer.latinBold, color: rgb(0.72, 0.08, 0.08) });
    page.drawText('CALL NOT CONFIRMED', {
      x: M + 19,
      y: alertY + 4,
      size: 7,
      font: writer.latinBold,
      color: rgb(0.68, 0.06, 0.06),
    });
    drawBanglaText(page, font, '— কল নিশ্চিত হয়নি, ডিসপ্যাচের আগে গ্রাহককে কল করুন', {
      x: M + 112,
      y: alertY + 4,
      fontSize: 6.9,
      color: rgb(0.62, 0.06, 0.06),
      maxWidth: CONTENT_WIDTH - 120,
    });
    writer.recordLine('identity', 'call-warning', 'CALL NOT CONFIRMED', M + 19, alertY + 4);
    writer.y = alertY - 4;
  } else {
    writer.y -= 4;
  }
}

function drawOrderInfo(writer: PageWriter, input: InternalReportPage2Input, design: PdfDesignSettings): void {
  writer.sectionTitle(design.labels.page2OrderInfo, SECTION_TINTS.sky.accent, SECTION_TINTS.sky.bg);
  const callAttemptsDisplay =
    input.callAttempts == null ? '—' : toBn(input.callAttempts);
  const callStatusDisplay = isCallPending(input.callStatus)
    ? `${formatCallStatusBn(input.callStatus)} [CALL NOT CONFIRMED]`
    : formatCallStatusBn(input.callStatus);
  const hasTransactionsSection = input.sectionVisibility?.paymentSubmissions !== false;
  const orderInfoTrx = !hasTransactionsSection ? (input.manualPaymentTrxId ?? input.transactionInfo?.trxId) : undefined;
  drawCompactFields(writer, [
    ['স্ট্যাটাস', input.orderStatus ? formatOrderStatusBn(input.orderStatus) : '—'],
    ['সোর্স', input.orderSource ? formatOrderSourceBn(input.orderSource) : '—'],
    ['কল স্ট্যাটাস', callStatusDisplay],
    ['কল চেষ্টা', callAttemptsDisplay],
    ['ঝুঁকি', input.fraudRiskTierBn ?? '—'],
    ['ঠিকানা স্কোর', input.addressQualityScore == null ? '—' : toBn(input.addressQualityScore)],
    ['ঝুঁকি স্কোর', input.riskScore == null ? '—' : toBn(input.riskScore)],
    ...(orderInfoTrx ? [['TrxID / রেফারেন্স', orderInfoTrx] as const] : []),
    ['প্রাপক (ডেলিভারি)', input.customerName ?? '—'],
    ['প্রাপক ফোন', input.customerPhone ?? '—'],
    ...(input.customerPublicId ? [['গ্রাহক আইডি', input.customerPublicId] as const] : []),
    ...(input.accountHolderName || input.accountHolderPhone
      ? [[
          'মূল অ্যাকাউন্টধারী',
          [input.accountHolderName, input.accountHolderPhone].filter(Boolean).join(' · ') || '—',
        ] as const]
      : []),
    ['পূর্ণ ঠিকানা', input.customerFullAddressBn ?? '—'],
    ['পোস্ট কোড / শহর / জোন', `${input.postCode ?? '—'} · ${input.recipientCity ?? '—'}${input.recipientZone ? ` (${input.recipientZone})` : ''}`],
    ['ওজন', input.totalWeightGrams ? `${toBn((input.totalWeightGrams / 1000).toFixed(2))} কেজি` : '—'],
    ['কুরিয়ার স্ট্যাটাস', input.courierReadinessReady === true ? 'প্রস্তুত' : input.courierReadinessReady === false ? input.courierMissingSummaryBn || 'অসম্পূর্ণ' : '—'],
    ['প্যাকেজিং স্ট্যাটাস', input.packagingStatusBn ?? '—'],
    ['হোল্ড / ম্যাচিউরিটি', `${toBn(input.escrowHoldDays)} দিন · ${input.estimatedMaturityDaysLabelBn}`],
  ]);
}

function drawProductLines(writer: PageWriter, input: InternalReportPage2Input, design: PdfDesignSettings): void {
  writer.sectionTitle(design.labels.page2Lines, SECTION_TINTS.slate.accent, SECTION_TINTS.slate.bg);
  if (!input.lines.length) {
    writer.paragraph('কোনো লাইন নেই', { fontSize: 9, color: MUTED });
    return;
  }
  for (const line of input.lines) {
    writer.paragraph(`${toBn(line.lineNo)}. ${line.productNameBn} · ${line.variantTitleBn || '—'}`, { fontSize: 8.2, color: INK });
    const fields: CompactField[] = [
      ['পাবলিক SKU', line.publicSku || '—'],
      ['সরবরাহকারীর SKU', line.internalVendorSku || '—'],
      ['সরবরাহকারী', [line.vendorCode, line.vendorBusinessName].filter(Boolean).join(' · ') || '—'],
      ['সরবরাহকারীর ফোন', line.vendorContactPhone ?? '—'],
      ['পেমেন্ট পদ্ধতি', line.vendorPayoutMethodBn ?? '—'],
      ['গুদাম বিন', line.warehouseBinCode ?? '—'],
      ['কনসাইনমেন্ট লট', line.consignmentLotRef ?? '—'],
      ['পরিমাণ', toBn(line.quantity)],
      ['ওজন (গ্রাম)', line.weightGrams == null ? '—' : toBn(line.weightGrams)],
    ];
    const monetary: Array<[string, number | undefined]> = [
      ['একক সরবরাহ খরচ', line.snapSupplierCostPoisha],
      ['একক সরবরাহকারী লাভ', line.snapSupplierProfitPoisha],
      ['একক সরবরাহকারী প্রাপ্য', line.snapSupplierPayablePoisha],
      ['মোট সরবরাহ খরচ', line.lineSupplierCostTotalPoisha],
      ['মোট সরবরাহকারী লাভ', line.lineSupplierProfitTotalPoisha],
      ['মোট সরবরাহকারী প্রাপ্য', line.lineSupplierPayableTotalPoisha],
      ['একক প্ল্যাটফর্ম মার্জিন', line.snapPlatformMarginPoisha],
      ['মোট প্ল্যাটফর্ম মার্জিন', line.linePlatformMarginTotalPoisha],
      ['বরাদ্দ প্রোমো ডিসকাউন্ট', line.allocatedPromoDiscountPoisha],
      ['ডিসকাউন্ট পরবর্তী মার্জিন', line.lineNetPlatformMarginPoisha],
      ['বিক্রয় উপমোট', line.lineSaleSubtotalPoisha],
    ];
    for (const [label, value] of monetary) if (value != null) fields.push([label, money(value)]);
    if (line.unitSalePricePoisha != null) fields.push(['একক বিক্রয় মূল্য', money(line.unitSalePricePoisha)]);
    drawCompactFields(writer, fields, 6.9);
    writer.hr(writer.palette.rule, 0.4);
    writer.gap(3);
  }
}

function drawAccounting(writer: PageWriter, input: InternalReportPage2Input, design: PdfDesignSettings): void {
  const a = input.accountingSummary;
  if (!a) return;
  writer.sectionTitle(design.labels.page2Accounting, SECTION_TINTS.emerald.accent, SECTION_TINTS.emerald.bg);
  const codFee = a.estimatedCodFeePoisha ?? 0;
  const codFeePct = ((a.codFeeBp ?? design.financial.courierCodFeeBps ?? 100) / 100).toFixed(2).replace(/\.00$/, '');
  const mfsFee = a.estimatedMfsFeePoisha ?? 0;
  const mfsFeePct = ((a.mfsFeeBp ?? 0) / 100).toFixed(2).replace(/\.00$/, '');
  const discountBearerLabel = formatDiscountBearerLabel(a.discountBorneBy);

  // Render the existing accounting engine's values; a PDF must not calculate another profit or tax.
  const hasSplitDiscount = (a.productDiscountPoisha ?? 0) > 0 && (a.couponDiscountPoisha ?? 0) > 0;
  const rows: Array<{ label: string; value: number; strong?: boolean; negative?: boolean }> = [
    { label: 'মোট পণ্য বিক্রয়', value: a.grossMerchandiseSubtotalPoisha },
    ...(a.productDiscountPoisha && a.productDiscountPoisha > 0 ? [{ label: 'প্রোডাক্ট ডিসকাউন্ট', value: -a.productDiscountPoisha, negative: true }] : []),
    ...(a.couponDiscountPoisha && a.couponDiscountPoisha > 0 ? [{ label: 'কুপন ডিসকাউন্ট', value: -a.couponDiscountPoisha, negative: true }] : []),
    ...(!a.productDiscountPoisha && !a.couponDiscountPoisha || hasSplitDiscount
      ? [{ label: 'ডিসকাউন্ট (মোট)', value: -a.promoDiscountPoisha, negative: true }]
      : []),
    { label: 'গ্রাহক ডেলিভারি চার্জ', value: a.customerDeliveryChargePoisha },
    ...(a.additionalChargePoisha != null ? [{ label: 'অতিরিক্ত চার্জ', value: a.additionalChargePoisha }] : []),
    { label: 'সরবরাহকারী খরচ', value: -a.totalSupplierCostPoisha, negative: true },
    { label: 'সরবরাহকারী প্রাপ্য (এস্ক্রো)', value: a.totalSupplierPayableEscrowPoisha },
    { label: 'সরবরাহকারী লাভ', value: a.totalSupplierProfitPoisha },
    { label: 'প্ল্যাটফর্ম গ্রস মার্জিন', value: a.grossPlatformMarginPoisha },
    { label: 'কুরিয়ার সাবসিডি (আনুমানিক)', value: -a.deliverySubsidyPoisha, negative: true },
    ...(codFee > 0 && a.actualCourierCostPoisha == null
      ? [{ label: `কুরিয়ার COD চার্জ (${toBn(codFeePct)}%)`, value: -codFee, negative: true }]
      : []),
    ...(mfsFee > 0
      ? [{ label: `MFS গেটওয়ে/ক্যাশ-আউট ফি (${toBn(mfsFeePct)}%)`, value: -mfsFee, negative: true }]
      : []),
    { label: 'প্যাকেজিং খরচ', value: -a.packagingMaterialCostPoisha, negative: true },
    { label: 'নথিভুক্ত আনুমানিক ট্যাক্স প্রভিশন', value: -a.estimatedVatOnMarginPoisha, negative: true },
    ...(design.financial.vatOnMarginBps !== DEFAULT_PDF_DESIGN.financial.vatOnMarginBps
      ? [{ label: `ট্যাক্স প্রিভিউ (${toBn((design.financial.vatOnMarginBps / 100).toFixed(2))}%) · লাভে অন্তর্ভুক্ত নয়`, value: -Math.round(Math.max(0, (a.netMerchandiseSalesPoisha ?? Math.max(0, a.grossMerchandiseSubtotalPoisha - a.promoDiscountPoisha)) - a.totalSupplierPayableEscrowPoisha) * design.financial.vatOnMarginBps / 10000), negative: true }]
      : []),
    { label: 'আনুমানিক নেট লাভ (হিসাব অনুযায়ী)', value: a.netPlatformRetainedProfitPoisha, strong: true },
  ];
  if (a.actualCourierCostPoisha != null) {
    rows.splice(3, 0, { label: 'কুরিয়ার আনুমানিক খরচ', value: a.estimatedActualCourierCostPoisha });
    rows.splice(4, 0, { label: 'নথিভুক্ত কুরিয়ার ফি', value: a.actualCourierCostPoisha });
  } else {
    rows.splice(3, 0, { label: 'কুরিয়ার আনুমানিক খরচ', value: a.estimatedActualCourierCostPoisha });
  }
  if (a.actualNetProfitPoisha != null) {
    rows.push({ label: 'নথিভুক্ত ফি-ভিত্তিক আনুমানিক লাভ', value: a.actualNetProfitPoisha, strong: true });
  }

  const accountingFields: CompactField[] = rows
    .filter((row) => !(row.value === 0 && row.negative))
    .map((row) => [
      row.label,
      row.negative && row.value !== 0 ? `− ${money(Math.abs(row.value))}` : money(row.value),
    ]);
  accountingFields.push(['ডিসকাউন্ট বহনকারী', discountBearerLabel]);
  if (a.netMerchandiseSalesPoisha != null) accountingFields.push(['নেট পণ্য বিক্রয় (হিসাব অনুযায়ী)', money(a.netMerchandiseSalesPoisha)]);
  accountingFields.push(
    ['গ্রাহক প্রদেয়', money(a.totalCustomerPayablePoisha)],
    ['অগ্রিম', money(a.advancePaidPoisha)],
    ['COD আদায়যোগ্য', money(a.codCollectablePoisha)],
  );
  drawCompactFields(writer, accountingFields, 6.9);

  if (input.sectionVisibility?.profitFormula !== false) {
    const formulaParts = [
      `গ্রস মার্জিন (${money(a.grossPlatformMarginPoisha)})`,
      a.discountBorneBy === 'vendor'
        ? `ডিসকাউন্ট [ভেন্ডর বহন: ${money(a.promoDiscountPoisha)}]`
        : `− প্রোমো ডিসকাউন্ট (${money(a.promoDiscountPoisha)})`,
      `− ডেলিভারি সাবসিডি (${money(a.deliverySubsidyPoisha)})`,
      ...(codFee > 0 && a.actualCourierCostPoisha == null ? [`− COD চার্জ (${money(codFee)})`] : []),
      ...(mfsFee > 0 ? [`− MFS ফি (${money(mfsFee)})`] : []),
      `− প্যাকিং খরচ (${money(a.packagingMaterialCostPoisha)})`,
      `− অনুমোদিত ট্যাক্স প্রভিশন (${money(a.estimatedVatOnMarginPoisha)})`,
    ];
    writer.paragraph(
      `লাভের ফর্মুলা: ${formulaParts.join(' ')} = আনুমানিক নিট লাভ (${money(a.netPlatformRetainedProfitPoisha)})`,
      { fontSize: 6.8, color: INK },
    );
    writer.gap(1);
  }

  const activeTotalExpenses =
    a.totalEstimatedExpensesPoisha ??
    (a.actualCourierCostPoisha ?? a.estimatedActualCourierCostPoisha) +
      (a.actualCourierCostPoisha == null ? codFee : 0) +
      mfsFee +
      a.packagingMaterialCostPoisha +
      a.estimatedVatOnMarginPoisha;
  const netCashRecon =
    a.netCashReconciliationPoisha ??
    a.totalCustomerPayablePoisha - a.totalSupplierPayableEscrowPoisha - activeTotalExpenses;
  writer.paragraph(
    `নেট ক্যাশ সমন্বয় (Net Cash Reconciliation): মোট পাওনা (${money(a.totalCustomerPayablePoisha)}) − সাপ্লায়ার প্রাপ্য (${money(a.totalSupplierPayableEscrowPoisha)}) − মোট খরচ (${money(activeTotalExpenses)}) = ${money(netCashRecon)}`,
    { fontSize: 6.8, color: writer.palette.brandDark },
  );
  writer.gap(2);

  if (a.vendorSplitBreakdown?.length) {
    writer.sectionTitle('ভেন্ডর স্প্লিট (Supplier Payable Split)', SECTION_TINTS.amber.accent, SECTION_TINTS.amber.bg);
    const vendorFields: CompactField[] = [];
    for (const v of a.vendorSplitBreakdown) {
      const vendor = [v.vendorCode, v.vendorNameBn, v.vendorContactPhone, v.payoutMethodBn].filter(Boolean).join(' · ');
      const statusText = v.payoutStatus ?? 'Unpaid';
      const dueText = v.releaseDueDateLabelBn || (v.escrowHoldDays ? `ডেলিভারি + ${toBn(v.escrowHoldDays)} দিন` : 'ডেলিভারি + ৭ দিন');
      vendorFields.push(
        ['ভেন্ডর / যোগাযোগ / পেমেন্ট', vendor],
        ['আইটেম / ইউনিট', `${toBn(v.itemsCount)} / ${toBn(v.totalUnits)}${v.productLotSummary ? ` · ${v.productLotSummary}` : ''}`],
        ['সরবরাহকারী প্রাপ্য / প্ল্যাটফর্ম মার্জিন', `${money(v.supplierPayablePoisha)} / ${money(v.platformMarginPoisha)}`],
        ['পেআউট অবস্থা (Payout Status)', statusText],
        ['রিলিজ / প্রদেয় তারিখ', dueText],
      );
    }
    drawCompactFields(writer, vendorFields, 6.7);
    writer.paragraph('অর্ডারভিত্তিক পেআউট নিশ্চিত নয়; ভেন্ডর-ব্যাপী পেআউট এই অর্ডারের প্রাপ্তি নয়।', { fontSize: 6.5, color: MUTED });
  }
}

function drawCourier(writer: PageWriter, input: InternalReportPage2Input, design: PdfDesignSettings): void {
  writer.sectionTitle(design.labels.page2Courier, SECTION_TINTS.sky.accent, SECTION_TINTS.sky.bg);
  const fields: CompactField[] = [
    ['কুরিয়ার প্রোভাইডার', input.courierProvider ? formatCourierProviderBn(input.courierProvider) : '—'],
    ['কনসাইনমেন্ট / ট্র্যাকিং', `${input.consignmentId ?? '—'} / ${input.trackingCode ?? '—'}`],
  ];
  if (input.accountingSummary) {
    fields.push(['আনুমানিক কুরিয়ার খরচ', money(input.accountingSummary.estimatedActualCourierCostPoisha)]);
    if (input.accountingSummary.actualCourierCostPoisha != null) fields.push(['নথিভুক্ত ফি', money(input.accountingSummary.actualCourierCostPoisha)]);
    fields.push(['সাবসিডি', money(input.accountingSummary.deliverySubsidyPoisha)]);
  }
  drawCompactFields(writer, fields);
}

function drawTransactions(writer: PageWriter, input: InternalReportPage2Input, design: PdfDesignSettings): void {
  writer.sectionTitle(design.labels.page2Transactions, SECTION_TINTS.slate.accent, SECTION_TINTS.slate.bg);
  const submissions = input.paymentSubmissions ?? [];
  for (const [index, payment] of submissions.entries()) {
    writer.paragraph(`পেমেন্ট ${toBn(index + 1)}`, { fontSize: 7.5 });
    const fields: CompactField[] = [
      ['Transaction ID / TrxID', payment.trxId],
      ['পেমেন্ট পদ্ধতি / গেটওয়ে', payment.provider ?? '—'],
      ['জমা (যাচাই নয়)', money(payment.amountPoisha)],
      ['যাচাই স্ট্যাটাস', payment.status],
    ];
    if (payment.status === 'approved') fields.push(['যাচাইকৃত পরিমাণ', money(payment.amountPoisha)]);
    if (payment.submittedAt) fields.push(['জমার সময়', formatOrderDate(payment.submittedAt)]);
    if (payment.reviewedAt) fields.push(['যাচাইয়ের সময়', formatOrderDate(payment.reviewedAt)]);
    if (payment.reviewedByUsername) fields.push(['যাচাইকারী', payment.reviewedByUsername]);
    if (payment.reviewNote) fields.push(['যাচাই নোট (অভ্যন্তরীণ)', payment.reviewNote]);
    drawCompactFields(writer, fields, 6.8);
  }
  const fields: CompactField[] = [];
  if (input.paymentMethod) fields.push(['অর্ডারের পেমেন্ট পদ্ধতি', formatPaymentMethodBn(input.paymentMethod)]);
  if (input.paymentStatus) fields.push(['অর্ডারের পেমেন্ট স্ট্যাটাস', formatPaymentStatusBn(input.paymentStatus)]);
  if (input.manualPaymentTrxId && !submissions.some((payment) => payment.trxId === input.manualPaymentTrxId)) {
    fields.push(['অর্ডারে নথিভুক্ত TrxID', input.manualPaymentTrxId]);
  }
  if (input.paymentVerifiedBy) fields.push(['অর্ডারে নথিভুক্ত যাচাইকারী', input.paymentVerifiedBy]);
  if (submissions.length) {
    fields.push(
      ['যাচাইকৃত জমা (রেকর্ডসমূহ)', money(submissions.filter((p) => p.status === 'approved').reduce((sum, p) => sum + p.amountPoisha, 0))],
      ['যাচাই-অপেক্ষমাণ জমা (প্রাপ্তি নয়)', money(submissions.filter((p) => p.status === 'pending_verification' || p.status === 'under_review').reduce((sum, p) => sum + p.amountPoisha, 0))],
    );
  }
  if (fields.length) drawCompactFields(writer, fields, 6.8);
}

function drawCourierSettlements(writer: PageWriter, input: InternalReportPage2Input): void {
  writer.sectionTitle('কুরিয়ার আর্থিক সেটেলমেন্ট (অর্ডার-লিঙ্কড)', SECTION_TINTS.sky.accent, SECTION_TINTS.sky.bg);
  for (const record of input.courierSettlements ?? []) {
    writer.paragraph(`${record.reference} · ${record.provider}`, { fontSize: 7.2, color: SECTION_TINTS.sky.accent });
    const fields: CompactField[] = [
      ['কনসাইনমেন্ট', record.consignmentId ?? '—'],
      ['COD প্রত্যাশিত (প্রাপ্তি নয়)', money(record.expectedCodPoisha)],
      ['নথিভুক্ত নেট জমা', money(record.remittedPoisha)],
      ['কাটা ফি', money(record.feePoisha)],
      ['এই রেকর্ডের ঘাটতি', money(record.shortPaymentPoisha)],
      ['সমন্বয়', record.adjustmentPoisha == null ? '—' : money(record.adjustmentPoisha)],
      ['তারিখ / নথিভুক্তকারী', `${record.settledAt} · ${record.recordedBy}`],
    ];
    if (record.proofReference) fields.push(['প্রমাণ রেফারেন্স', record.proofReference]);
    if (record.note) fields.push(['কুরিয়ার মন্তব্য', record.note]);
    drawCompactFields(writer, fields, 6.8);
  }
}

function drawRefunds(writer: PageWriter, input: InternalReportPage2Input): void {
  if (!input.refunds?.length) return;
  writer.sectionTitle('রিফান্ড ও সমন্বয় ইতিহাস', SECTION_TINTS.amber.accent, SECTION_TINTS.amber.bg);
  for (const refund of input.refunds) {
    const fields: CompactField[] = [
      ['রিফান্ড / অবস্থা', `${refund.code} · ${refund.status}`],
      ['রিফান্ড পরিমাণ', money(refund.amountPoisha)],
      ['মাধ্যম / রেফারেন্স', `${refund.channel} · ${refund.reference || '—'}`],
      ['অনুরোধ / অনুমোদন', `${refund.requestedBy} · ${refund.approvedBy || '—'}`],
      ['তারিখ', `${refund.createdAt}${refund.resolvedAt ? ` · ${refund.resolvedAt}` : ''}`],
    ];
    if (refund.details) fields.push(['সমন্বয় বিবরণ', refund.details]);
    drawCompactFields(writer, fields, 6.8);
  }
}

function drawActivity(writer: PageWriter, input: InternalReportPage2Input, design: PdfDesignSettings): void {
  const activity = input.activityLog ?? [];
  writer.sectionTitle(design.labels.page2Activity, SECTION_TINTS.slate.accent, SECTION_TINTS.slate.bg);
  if (!activity.length) {
    writer.paragraph('কোনো অ্যাক্টিভিটি রেকর্ড নেই', { fontSize: 8, color: MUTED });
    return;
  }
  for (const event of activity) {
    writer.ensure(16);
    const when = (() => {
      const parsed = new Date(event.createdAt);
      return Number.isNaN(parsed.getTime())
        ? event.createdAt
        : new Intl.DateTimeFormat('bn-BD', {
            dateStyle: 'short',
            timeStyle: 'short',
            timeZone: 'Asia/Dhaka',
          }).format(parsed);
    })();
    writer.paragraph(`${when} · ${event.actionCode} · ${event.actorUsername}`, {
      fontSize: 7.5,
      color: MUTED,
    });
    writer.paragraph(event.summaryBn, { fontSize: 8, color: INK });
  }
}

function drawSignoffs(writer: PageWriter, input: InternalReportPage2Input, design: PdfDesignSettings): void {
  const q = input.qcSignoffs;
  const conf = input.qcConfirmation;
  writer.sectionTitle(design.labels.page2Signoffs, SECTION_TINTS.slate.accent, SECTION_TINTS.slate.bg);
  const recorded: CompactField[] = [];
  if (conf?.warehouseStaff) recorded.push(['ওয়্যারহাউস স্টাফ', conf.warehouseStaff]);
  if (conf?.supplierConfirmed != null) recorded.push(['সাপ্লায়ার কনফার্মেশন', conf.supplierConfirmed ? 'নিশ্চিত' : 'অপেক্ষমাণ']);
  if (q?.packingOfficer || conf?.packingStaff) recorded.push(['সিস্টেমে প্যাকিং অফিসার', q?.packingOfficer || conf?.packingStaff || '—']);
  if (q?.qcReviewer || conf?.qcCheckedBy) recorded.push(['সিস্টেমে QC রিভিউয়ার', q?.qcReviewer || conf?.qcCheckedBy || '—']);
  if (q?.financialReviewer) recorded.push(['সিস্টেমে অর্থ অনুমোদনকারী', q.financialReviewer]);
  if (q?.completedAt || conf?.verifiedAt) recorded.push(['সিস্টেমে প্যাকিং সম্পন্ন', q?.completedAt || conf?.verifiedAt || '—']);
  if (conf?.internalRemarks) recorded.push(['অভ্যন্তরীণ মন্তব্য', conf.internalRemarks]);
  drawCompactFields(writer, recorded, 6.8);

  const labels = ['Warehouse Staff', 'Supplier Confirmation', 'Packed By', 'Packing Date', 'QC Checked By', 'QC Date', 'Final Approval By', 'Admin Signature'];
  const cellWidth = CONTENT_WIDTH / 2;
  const lineHeight = writer.size(7) * 1.25 + 2;
  for (let index = 0; index < labels.length; index += 2) {
    writer.ensure(lineHeight + 4);
    const top = writer.y;
    for (let column = 0; column < 2 && index + column < labels.length; column += 1) {
      const x = M + column * cellWidth;
      drawBanglaText(writer.page, writer.font, labels[index + column]!, { x, y: top, fontSize: writer.size(7), color: MUTED });
      writer.recordLine('label', labels[index + column]!, labels[index + column]!, x, top);
      drawBanglaText(writer.page, writer.font, '________________________', { x: x + 78, y: top, fontSize: writer.size(7), color: INK, maxWidth: cellWidth - 82 });
      writer.recordLine('value', labels[index + column]!, '________________________', x + 78, top);
    }
    writer.y = top - lineHeight;
  }
  writer.paragraph('Additional Remarks / অতিরিক্ত মন্তব্য: __________________________________________', { fontSize: 7 });
}

const PHYSICAL_CHECKLIST: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['Order Verification / অর্ডার যাচাই', [
    'Order ID matches printed invoice', 'Customer and full delivery address verified', 'Phone number verified',
    'Product and SKU verified', 'Size, color and variant verified', 'Quantity matches physical products',
  ]],
  ['Product Quality & Security / পণ্যের মান ও নিরাপত্তা', [
    'Product physically inspected', 'No visible damage or defects', 'Authenticity verified where applicable',
    'Serial number / IMEI checked where applicable', 'All required accessories included',
    'Functionality tested where applicable', 'Product specifications verified',
  ]],
  ['Packaging Security / প্যাকেজিং নিরাপত্তা', [
    'Appropriate inner packaging completed', 'Protective cushioning installed', 'Fragile protection added if required',
    'Product securely placed inside box', 'No unnecessary empty space', 'Tamper-evident seal applied',
    'Outer carton properly sealed', 'Package exterior inspected', 'Correct shipping label attached',
    'Barcode / QR label readable', 'Package weight checked',
  ]],
  ['Payment & Dispatch / পেমেন্ট ও ডিসপ্যাচ', [
    'Payment status verified', 'Transaction ID checked where applicable', 'Advance payment matched',
    'Remaining payable amount verified', 'COD matches invoice', 'Courier provider verified',
    'Consignment / tracking information checked',
  ]],
  ['Final Approval / চূড়ান্ত অনুমোদন', [
    'Final package inspection completed', 'Required documents included', 'Package approved for dispatch',
  ]],
];

function drawChecklist(writer: PageWriter, input: InternalReportPage2Input, design: PdfDesignSettings): void {
  writer.sectionTitle(design.labels.page2Checklist, SECTION_TINTS.amber.accent, SECTION_TINTS.amber.bg);
  writer.paragraph('প্রিন্টের পর কলম দিয়ে প্রতিটি খালি বক্সে টিক দিন। এই বক্সগুলো অনলাইন রেকর্ড নয়।', { fontSize: 8 });
  writer.gap(2.5);
  for (const [heading, items] of PHYSICAL_CHECKLIST) {
    writer.ensure(34);
    writer.paragraph(heading, { fontSize: 8.2, color: SECTION_TINTS.amber.accent });
    writer.gap(1.5);
    const columnWidth = CONTENT_WIDTH / 3;
    for (let index = 0; index < items.length; index += 3) {
      const row = items.slice(index, index + 3);
      const lineCount = Math.max(...row.map((item) =>
        wrapText(writer.font, item, writer.size(7.4), columnWidth - 22).length));
      const height = lineCount * (writer.size(7.4) * 1.22 + 1.2) + 1.5;
      writer.ensure(height);
      const top = writer.y;
      for (const [column, item] of row.entries()) {
        writer.y = top;
        writer.paragraph(item, {
          x: M + column * columnWidth + 18,
          width: columnWidth - 22,
          fontSize: 7.4,
          checkbox: true,
        });
      }
      writer.y = top - height;
    }
    writer.gap(2.5);
  }
  if (input.checklistItemsBn.some((item) => item.trim())) {
    writer.paragraph('Additional template checks / অতিরিক্ত যাচাই', { fontSize: 8.5, color: SECTION_TINTS.amber.accent });
    for (const item of input.checklistItemsBn.filter((value) => value.trim())) {
      writer.paragraph(item, { x: M + 19, width: CONTENT_WIDTH - 21, fontSize: 8.5, checkbox: true });
      writer.gap(3);
    }
  }
  writer.ensure(60);
  writer.paragraph('Exceptions / ব্যতিক্রম: _________________________________________________________', { fontSize: 8 });
  writer.gap(14);
  writer.paragraph('Inspection remarks / পরিদর্শন মন্তব্য: _____________________________________________', { fontSize: 8 });
}

function drawCustomFields(
  writer: PageWriter,
  input: InternalReportPage2Input,
  design: PdfDesignSettings,
): void {
  const fields = design.customFields.filter((field) => field.showOnPage2);
  if (!fields.length) return;
  writer.gap(design.sectionGapPt / 2);
  writer.sectionTitle(design.labels.page2CustomFieldsTitle, writer.palette.brand, writer.palette.brandWash);
  for (const field of fields) writer.keyValue(field.label, field.value);
}

async function drawFooter(writer: PageWriter, input: InternalReportPage2Input): Promise<void> {
  const printedWhen = formatOrderDate(input.printedAtIso ?? new Date().toISOString());
  const text = `Internal Warehouse & Accounts Copy · অভ্যন্তরীণ ওয়্যারহাউস ও অ্যাকাউন্টস কপি · প্রিন্ট: ${printedWhen} · প্রিন্ট #${toBn(input.printCount)} · ব্র্যান্ড: ${normalizeBrandNameBn(input.branding.brandNameBn)} (অননুমোদিত শেয়ার নিষিদ্ধ)`;
  writer.ensure(34);
  writer.hr(RULE, 0.6);
  writer.gap(4);
  const topY = writer.y;
  let drewBarcode = false;
  const barcodeText = sanitizeText(input.orderNo).trim();
  if (/^[\x20-\x7e]{1,80}$/.test(barcodeText)) {
    try {
      const png = await bwipjs.toBuffer({
        bcid: 'code128',
        text: barcodeText,
        scale: 2,
        height: 6,
        includetext: false,
        backgroundcolor: 'FFFFFF',
      });
      const img = await writer.doc.embedPng(png);
      writer.page.drawImage(img, { x: M, y: topY - 14, width: 112, height: 13 });
      drewBarcode = true;
    } catch {
      // Non-fatal: omit barcode if generation fails.
    }
  }
  drawBanglaText(writer.page, writer.font, 'অনুমোদিত স্বাক্ষর / Authorized Signature: ______________________', {
    x: drewBarcode ? M + 124 : M,
    y: topY - 10,
    fontSize: 6.8,
    color: INK,
    maxWidth: CONTENT_WIDTH - (drewBarcode ? 124 : 0),
  });
  writer.y = topY - 19;
  writer.paragraph(text, { fontSize: 6.5, color: MUTED });
}

export interface InternalReportPage2Options {
  observeLine?: (event: InternalReportLayoutEvent) => void;
  design?: PdfDesignSettings;
  density?: DensityProfile;
}

export async function buildInternalReportPage2Pdf(
  input: InternalReportPage2Input,
  options?: InternalReportPage2Options
): Promise<InternalReportPage2Result> {
  const design = options?.design ?? DEFAULT_PDF_DESIGN;
  const font = await loadBanglaFont();
  const doc = await PDFDocument.create();
  const brandName = sanitizeText(normalizeBrandNameBn(input.branding.brandNameBn));
  doc.setTitle(sanitizeText(`${brandName} অভ্যন্তরীণ রিপোর্ট ${input.orderNo}`).slice(0, 120));
  doc.setSubject('Internal order report (super admin only)');
  doc.setCreator(`${brandName} print engine`);
  doc.setProducer(brandName);

  const latin = await doc.embedFont(StandardFonts.Helvetica);
  const latinBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const writer = new PageWriter(doc, font, latin, latinBold, input.orderNo, {
    margin: M,
    orderCreatedAt: input.createdAtIso,
    observeLine: options?.observeLine,
    palette: buildPalette(design.accentHex),
    fontScale: design.fontScale,
    density: options?.density,
  });
  writer.newPage();
  drawHeader(writer, input);
  if (input.sectionVisibility?.qcChecklist !== false) drawChecklist(writer, input, design);
  if (input.sectionVisibility?.confirmation !== false) drawSignoffs(writer, input, design);
  drawOrderInfo(writer, input, design);
  drawProductLines(writer, input, design);
  drawAccounting(writer, input, design);
  drawCourier(writer, input, design);
  if (input.sectionVisibility?.paymentSubmissions !== false) drawTransactions(writer, input, design);
  drawCourierSettlements(writer, input);
  drawRefunds(writer, input);
  drawActivity(writer, input, design);
  if (input.internalStaffNote) {
    writer.sectionTitle('অভ্যন্তরীণ স্টাফ নোট', writer.palette.brand, writer.palette.brandWash);
    writer.paragraph(input.internalStaffNote, { fontSize: 8.5 });
  }
  drawCustomFields(writer, input, design);
  await drawFooter(writer, input);

  // Running page markers live in the writer's reserved bottom band.
  for (const [index, page] of doc.getPages().entries()) {
    const identity = `CONFIDENTIAL · ${sanitizeText(input.orderNo)} · INTERNAL ${index + 1}/${doc.getPageCount()}`;
    const size = 7;
    const text = identity.slice(0, 110);
    page.drawText(text, { x: M, y: 57, size, font: latin, color: writer.palette.muted });
  }

  const bytes = await doc.save();
  return { bytes, pageCount: writer.pageCount };
}
