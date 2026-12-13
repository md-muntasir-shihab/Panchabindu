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
  type PdfPalette,
} from './layout';
import {
  DEFAULT_PDF_DESIGN,
  hexToRgb01,
  prefersDarkTextOnAccent,
  type PdfDesignSettings,
} from './design';

/**
 * Page 2 of the two-page order document: the internal warehouse / supplier / financial
 * report. This page is super-admin only — the caller must never pass it to a customer or a
 * vendor role. All money figures are printed with their estimated/actual labels preserved.
 */

const M = 34;
const CONTENT_WIDTH = A4.width - M * 2;

const WARN = rgb(0.78, 0.3, 0.08);

function buildPalette(accentHex: string): PdfPalette {
  const accent = hexToRgb01(accentHex);
  const brand = accent ? rgb(accent.r, accent.g, accent.b) : rgb(0.13, 0.42, 0.85);
  return {
    ink: rgb(0.09, 0.11, 0.15),
    muted: rgb(0.42, 0.45, 0.5),
    rule: rgb(0.82, 0.85, 0.89),
    white: rgb(1, 1, 1),
    brand,
    brandDark: accent ? rgb(accent.r * 0.62, accent.g * 0.62, accent.b * 0.62) : rgb(0.07, 0.24, 0.55),
    brandWash: accent
      ? rgb(0.96 + accent.r * 0.04, 0.96 + accent.g * 0.04, 0.96 + accent.b * 0.04)
      : rgb(0.93, 0.95, 0.99),
    onBrand: prefersDarkTextOnAccent(accentHex) ? rgb(0.09, 0.11, 0.15) : rgb(1, 1, 1),
  };
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

function toBn(value: string | number): string {
  return String(value).replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

function money(poisha: number): string {
  return formatPoishaToBdt(Math.round(poisha), 'bn');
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
  vendorSplitBreakdown?: Array<{
    vendorCode: string;
    vendorNameBn: string;
    vendorContactPhone?: string;
    payoutMethodBn?: string;
    payoutAccountNo?: string;
    itemsCount: number;
    totalUnits: number;
    supplierCostPoisha: number;
    supplierProfitPoisha: number;
    supplierPayablePoisha: number;
    platformMarginPoisha: number;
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
  paymentSubmissions?: Array<{ trxId: string; provider?: string; amountPoisha: number; status: string; reviewNote?: string | null }>;
  customerName?: string;
  customerPhone?: string;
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
    settledAt: string; recordedBy: string; note?: string;
  }>;
  refunds?: Array<{
    code: string; amountPoisha: number; status: string; channel: string;
    reference?: string | null; requestedBy: string; approvedBy?: string | null;
    createdAt: string; resolvedAt?: string | null;
  }>;
  /** Who packed, checked and approved the money copy. */
  qcSignoffs?: {
    packingOfficer?: string | null;
    qcReviewer?: string | null;
    financialReviewer?: string | null;
    completedAt?: string | null;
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
  const bandHeight = Math.max(64, 55 + orderLines.length * 11);
  page.drawRectangle({
    x: 0,
    y: A4.height - bandHeight,
    width: A4.width,
    height: bandHeight,
    color: palette.brand,
  });
  // RGB objects are distinct references; comparing against WHITE selected dark
  // subtitle text even on a dark accent. Use the same contrast decision as the palette.
  const softOnBrand = palette.onBrand;
  drawBanglaText(page, font, 'অভ্যন্তরীণ রিপোর্ট — পেজ ২', {
    x: M,
    y: A4.height - 26,
    fontSize: 15,
    color: palette.onBrand,
  });
  drawBanglaText(page, font, 'কেবল সুপার অ্যাডমিন — বিক্রয়, সরবরাহকারী, কুরিয়ার, লাভ', {
    x: M,
    y: A4.height - 44,
    fontSize: 8,
    color: softOnBrand,
  });
  drawBanglaText(page, font, sanitizeText(input.orderNo), {
    x: A4.width - M - 150, y: A4.height - 23, fontSize: 9, color: palette.onBrand, maxWidth: 145,
    onLine: (line) => writer.recordIdentity('header-order', line, A4.width - M - 150, A4.height - 23),
  });
  drawBanglaText(page, font, formatOrderDate(input.createdAtIso), {
    x: A4.width - M - 150, y: A4.height - 24 - orderLines.length * 11, fontSize: 7.2, color: softOnBrand, maxWidth: 145,
    onLine: (line) => writer.recordIdentity('header-date', line, A4.width - M - 150, A4.height - 24 - orderLines.length * 11),
  });
  drawBanglaText(page, font, `প্রিন্ট #${toBn(input.printCount)}${input.isReprintWarning ? ' (পুনর্মুদ্রণ)' : ''}`, {
    x: A4.width - M - 150, y: A4.height - 39 - orderLines.length * 11, fontSize: 7.5, color: softOnBrand, maxWidth: 145,
  });
  writer.y = A4.height - bandHeight - 16;
}

function drawOrderInfo(writer: PageWriter, input: InternalReportPage2Input, design: PdfDesignSettings): void {
  writer.sectionTitle(design.labels.page2OrderInfo, writer.palette.brand, writer.palette.brandWash);
  writer.keyValue('স্ট্যাটাস', input.orderStatus ?? '—');
  writer.keyValue('সোর্স', input.orderSource ?? '—');
  writer.keyValue('কল স্ট্যাটাস', `${input.callStatus ?? '—'} (চেষ্টা ${input.callAttempts == null ? '—' : toBn(input.callAttempts)})`);
  writer.keyValue('ঝুঁকি', input.fraudRiskTierBn ?? '—', input.fraudRiskTierBn?.includes('উচ্চ') ? WARN : INK);
  writer.keyValue('ঠিকানা স্কোর', input.addressQualityScore == null ? '—' : toBn(input.addressQualityScore));
  if (input.riskScore != null) writer.keyValue('ঝুঁকি স্কোর', toBn(input.riskScore));
  writer.keyValue('গ্রাহক', input.customerName ?? '—');
  writer.keyValue('ফোন', input.customerPhone ?? '—');
  writer.keyValue('পূর্ণ ঠিকানা', input.customerFullAddressBn ?? '—');
  writer.keyValue('পোস্ট কোড / শহর', `${input.postCode ?? '—'} · ${input.recipientCity ?? '—'}${input.recipientZone ? ` (${input.recipientZone})` : ''}`);
  writer.keyValue('ওজন', input.totalWeightGrams ? `${toBn((input.totalWeightGrams / 1000).toFixed(2))} কেজি` : '—');
  writer.keyValue('কুরিয়ার স্ট্যাটাস', input.courierReadinessReady === true ? 'প্রস্তুত' : input.courierReadinessReady === false ? input.courierMissingSummaryBn || 'অসম্পূর্ণ' : '—');
  writer.keyValue('প্যাকেজিং স্ট্যাটাস', input.packagingStatusBn ?? '—');
  writer.keyValue('হোল্ড পলিসি', input.holdingPolicyBn ?? `${toBn(input.escrowHoldDays)} দিন`);
  writer.keyValue('হোল্ড / ম্যাচিউরিটি', `${toBn(input.escrowHoldDays)} দিন · ${input.estimatedMaturityDaysLabelBn}`);
}

function drawProductLines(writer: PageWriter, input: InternalReportPage2Input, design: PdfDesignSettings): void {
  writer.sectionTitle(design.labels.page2Lines, writer.palette.brand, writer.palette.brandWash);
  if (!input.lines.length) {
    writer.paragraph('কোনো লাইন নেই', { fontSize: 9, color: MUTED });
    return;
  }
  for (const line of input.lines) {
    writer.ensure(30);
    writer.paragraph(`${toBn(line.lineNo)}. ${line.productNameBn}`, { fontSize: 9, color: INK });
    writer.keyValue('ভ্যারিয়েন্ট', line.variantTitleBn || '—');
    writer.keyValue('পাবলিক SKU', line.publicSku || '—');
    writer.keyValue('সরবরাহকারীর SKU', line.internalVendorSku || '—');
    writer.keyValue('সরবরাহকারী', [line.vendorCode, line.vendorBusinessName].filter(Boolean).join(' · ') || '—');
    if (line.vendorId) writer.keyValue('সরবরাহকারী আইডি', line.vendorId);
    if (line.vendorContactPhone) writer.keyValue('সরবরাহকারীর ফোন', line.vendorContactPhone);
    if (line.vendorPayoutMethodBn) writer.keyValue('পেমেন্ট পদ্ধতি', line.vendorPayoutMethodBn);
    if (line.warehouseBinCode) writer.keyValue('গুদাম বিন', line.warehouseBinCode);
    if (line.consignmentLotRef) writer.keyValue('কনসাইনমেন্ট লট', line.consignmentLotRef);
    if (line.weightGrams != null) writer.keyValue('ওজন (গ্রাম)', toBn(line.weightGrams));
    writer.keyValue('পরিমাণ', toBn(line.quantity));
    const monetary: Array<[string, number | undefined]> = [
      ['একক বিক্রয় মূল্য', line.unitSalePricePoisha], ['বিক্রয় উপমোট', line.lineSaleSubtotalPoisha],
      ['একক সরবরাহ খরচ', line.snapSupplierCostPoisha], ['একক সরবরাহকারী লাভ', line.snapSupplierProfitPoisha],
      ['একক সরবরাহকারী প্রাপ্য', line.snapSupplierPayablePoisha], ['মোট সরবরাহ খরচ', line.lineSupplierCostTotalPoisha],
      ['মোট সরবরাহকারী লাভ', line.lineSupplierProfitTotalPoisha], ['মোট সরবরাহকারী প্রাপ্য', line.lineSupplierPayableTotalPoisha],
      ['একক প্ল্যাটফর্ম মার্জিন', line.snapPlatformMarginPoisha], ['মোট প্ল্যাটফর্ম মার্জিন', line.linePlatformMarginTotalPoisha],
      ['বরাদ্দ প্রোমো ডিসকাউন্ট', line.allocatedPromoDiscountPoisha], ['ডিসকাউন্ট পরবর্তী মার্জিন', line.lineNetPlatformMarginPoisha],
    ];
    for (const [label, value] of monetary) if (value != null) writer.keyValue(label, money(value));
    if (line.commissionBp != null) writer.keyValue('কমিশন (bp)', toBn(line.commissionBp));
    writer.gap(5);
  }
}

function drawAccounting(writer: PageWriter, input: InternalReportPage2Input, design: PdfDesignSettings): void {
  const a = input.accountingSummary;
  if (!a) return;
  writer.sectionTitle(design.labels.page2Accounting, writer.palette.brand, writer.palette.brandWash);
  // Printed VAT preview uses the admin formula; stored accounting figures are not modified.
  const vatBps = design.financial.vatOnMarginBps;
  const taxableMargin = Math.max(0, a.grossMerchandiseSubtotalPoisha - a.promoDiscountPoisha - a.totalSupplierPayableEscrowPoisha);
  const vatPreview = Math.round((taxableMargin * vatBps) / 10000);
  const vatLabel = `ট্যাক্স প্রিভিউ (${toBn((vatBps / 100).toFixed(2))}%)`;
  const netPreview =
    a.netPlatformRetainedProfitPoisha - (vatPreview - a.estimatedVatOnMarginPoisha);
  const rows: Array<{ label: string; value: number; strong?: boolean; negative?: boolean }> = [
    { label: 'মোট পণ্য বিক্রয়', value: a.grossMerchandiseSubtotalPoisha },
    { label: 'ডিসকাউন্ট (প্রোমো)', value: -a.promoDiscountPoisha, negative: true },
    { label: 'নেট পণ্য বিক্রয়', value: a.grossMerchandiseSubtotalPoisha - a.promoDiscountPoisha, strong: true },
    { label: 'গ্রাহক ডেলিভারি চার্জ', value: a.customerDeliveryChargePoisha },
    { label: 'সরবরাহকারী খরচ', value: -a.totalSupplierCostPoisha, negative: true },
    { label: 'সরবরাহকারী প্রাপ্য (এস্ক্রো)', value: a.totalSupplierPayableEscrowPoisha },
    { label: 'সরবরাহকারী লাভ', value: a.totalSupplierProfitPoisha },
    { label: 'প্ল্যাটফর্ম গ্রস মার্জিন', value: a.grossPlatformMarginPoisha },
    { label: 'কুরিয়ার সাবসিডি (আনুমানিক)', value: -a.deliverySubsidyPoisha, negative: true },
    { label: 'প্যাকেজিং খরচ', value: -a.packagingMaterialCostPoisha, negative: true },
    { label: vatLabel, value: -vatPreview, negative: true },
    { label: 'আনুমানিক নেট লাভ', value: netPreview, strong: true },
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

  for (const row of rows) {
    if (row.value === 0 && row.negative) continue;
    const text = row.negative && row.value !== 0 ? `− ${money(Math.abs(row.value))}` : money(row.value);
    writer.keyValue(row.label, text, row.strong ? writer.palette.brand : INK);
  }

  if (a.vendorSplitBreakdown?.length) {
    writer.sectionTitle('ভেন্ডর স্প্লিট', writer.palette.brand, writer.palette.brandWash);
    for (const v of a.vendorSplitBreakdown) {
      writer.keyValue('ভেন্ডর', [v.vendorCode, v.vendorNameBn].filter(Boolean).join(' · '));
      if (v.vendorContactPhone) writer.keyValue('যোগাযোগ', v.vendorContactPhone);
      if (v.payoutMethodBn) writer.keyValue('পেমেন্ট পদ্ধতি', v.payoutMethodBn);
      if (v.payoutAccountNo) writer.keyValue('পেমেন্ট অ্যাকাউন্ট', v.payoutAccountNo);
      writer.keyValue('আইটেম / ইউনিট', `${toBn(v.itemsCount)} / ${toBn(v.totalUnits)}`);
      writer.keyValue('সরবরাহ খরচ', money(v.supplierCostPoisha));
      writer.keyValue('সরবরাহকারী লাভ', money(v.supplierProfitPoisha));
      writer.keyValue('সরবরাহকারী প্রাপ্য', money(v.supplierPayablePoisha));
      writer.keyValue('প্ল্যাটফর্ম মার্জিন', money(v.platformMarginPoisha));
      writer.gap(4);
    }
  }

  writer.gap(6);
  writer.keyValue('গ্রাহক প্রদেয়', money(a.totalCustomerPayablePoisha));
  writer.keyValue('অগ্রিম', money(a.advancePaidPoisha));
  writer.keyValue('COD আদায়যোগ্য', money(a.codCollectablePoisha));
}

function drawCourier(writer: PageWriter, input: InternalReportPage2Input, design: PdfDesignSettings): void {
  writer.sectionTitle(design.labels.page2Courier, writer.palette.brand, writer.palette.brandWash);
  writer.keyValue('কুরিয়ার প্রোভাইডার', input.courierProvider ?? '—');
  writer.keyValue('কনসাইনমেন্ট', input.consignmentId ?? '—');
  writer.keyValue('ট্র্যাকিং', input.trackingCode ?? '—');
  writer.keyValue('পেমেন্ট পদ্ধতি', input.paymentMethod ?? '—');
  writer.keyValue('পেমেন্ট স্ট্যাটাস', input.paymentStatus ?? '—');
  if (input.manualPaymentTrxId) writer.keyValue('ম্যানুয়াল Trx ID', input.manualPaymentTrxId);
  if (input.paymentVerifiedBy) writer.keyValue('পেমেন্ট যাচাইকারী', input.paymentVerifiedBy);
  if (input.accountingSummary) {
    writer.keyValue('আনুমানিক খরচ', money(input.accountingSummary.estimatedActualCourierCostPoisha));
    if (input.accountingSummary.actualCourierCostPoisha != null) {
      writer.keyValue('নথিভুক্ত ফি', money(input.accountingSummary.actualCourierCostPoisha));
    }
    writer.keyValue('সাবসিডি', money(input.accountingSummary.deliverySubsidyPoisha));
  }
}

function drawTransactions(writer: PageWriter, input: InternalReportPage2Input, design: PdfDesignSettings): void {
  writer.sectionTitle(design.labels.page2Transactions, writer.palette.brand, writer.palette.brandWash);
  for (const payment of input.paymentSubmissions ?? []) {
    writer.keyValue('পেমেন্ট রেফারেন্স', payment.trxId);
    writer.keyValue('পদ্ধতি / যাচাই', `${payment.provider ?? '—'} / ${payment.status}`);
    writer.keyValue('জমা দেওয়া পরিমাণ', money(payment.amountPoisha));
    if (payment.reviewNote) writer.keyValue('যাচাই নোট (অভ্যন্তরীণ)', payment.reviewNote);
  }
  const t = input.transactionInfo;
  if (t) {
    if (t.trxId) writer.keyValue('ট্রানজ্যাকশন আইডি', t.trxId);
    if (t.gateway) writer.keyValue('পেমেন্ট গেটওয়ে', t.gateway);
    if (t.amountPoisha != null) writer.keyValue('পেমেন্ট অ্যামাউন্ট', money(t.amountPoisha));
    if (t.statusBn) writer.keyValue('যাচাই স্ট্যাটাস', t.statusBn);
    if (t.verifiedBy) writer.keyValue('যাচাইকারী', t.verifiedBy);
    if (t.refundPoisha != null) writer.keyValue('রিফান্ড', money(t.refundPoisha));
  }
  const s = input.courierSettlement;
  if (s) {
    if (s.expectedCodPoisha != null) writer.keyValue('কুরিয়ার COD প্রত্যাশিত', money(s.expectedCodPoisha));
    if (s.remittedPoisha != null) writer.keyValue('কুরিয়ার COD প্রাপ্ত', money(s.remittedPoisha));
    if (s.feePoisha != null) writer.keyValue('কুরিয়ার ফি কাটা', money(s.feePoisha));
    if (s.shortPaymentPoisha != null) {
      writer.keyValue('কুরিয়ার বাকি (short)', money(s.shortPaymentPoisha), s.shortPaymentPoisha > 0 ? WARN : INK);
    }
    if (s.settledAt) writer.keyValue('সেটেলমেন্ট তারিখ', s.settledAt);
  }
  for (const record of input.courierSettlements ?? []) {
    writer.keyValue('সেটেলমেন্ট রেফারেন্স / কুরিয়ার', `${record.reference} · ${record.provider}`);
    writer.keyValue('COD প্রত্যাশিত', money(record.expectedCodPoisha));
    writer.keyValue('নথিভুক্ত নেট জমা', money(record.remittedPoisha));
    writer.keyValue('কাটা ফি', money(record.feePoisha));
    if (record.adjustmentPoisha != null) writer.keyValue('সমন্বয়', money(record.adjustmentPoisha));
    writer.keyValue('এই রেকর্ডের ঘাটতি', money(record.shortPaymentPoisha));
    writer.keyValue('তারিখ / নথিভুক্তকারী', `${record.settledAt} · ${record.recordedBy}`);
    if (record.note) writer.keyValue('কুরিয়ার মন্তব্য', record.note);
  }
  for (const refund of input.refunds ?? []) {
    writer.keyValue('রিফান্ড / অবস্থা', `${refund.code} · ${refund.status}`);
    writer.keyValue('রিফান্ড পরিমাণ', money(refund.amountPoisha));
    writer.keyValue('মাধ্যম / রেফারেন্স', `${refund.channel} · ${refund.reference || '—'}`);
    writer.keyValue('অনুরোধ / অনুমোদন', `${refund.requestedBy} · ${refund.approvedBy || '—'}`);
    writer.keyValue('তারিখ', `${refund.createdAt}${refund.resolvedAt ? ` · ${refund.resolvedAt}` : ''}`);
  }
  if (input.internalStaffNote) {
    writer.paragraph(input.internalStaffNote, { fontSize: 8.5 });
  } else {
    writer.paragraph('কোনো স্টাফ নোট নেই', { fontSize: 8, color: MUTED });
  }
}

function drawActivity(writer: PageWriter, input: InternalReportPage2Input, design: PdfDesignSettings): void {
  const activity = input.activityLog ?? [];
  writer.sectionTitle(design.labels.page2Activity, writer.palette.brand, writer.palette.brandWash);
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
  writer.sectionTitle(design.labels.page2Signoffs, writer.palette.brand, writer.palette.brandWash);
  writer.keyValue('প্যাকিং অফিসার', q?.packingOfficer || '—');
  writer.keyValue('QC রিভিউয়ার', q?.qcReviewer || '—');
  writer.keyValue('অর্থ অনুমোদনকারী', q?.financialReviewer || '—');
  if (q?.completedAt) writer.keyValue('প্যাকিং সম্পন্ন', q.completedAt);
}

function drawChecklist(writer: PageWriter, input: InternalReportPage2Input, design: PdfDesignSettings): void {
  if (input.checklistItemsBn.length === 0) return;
  writer.sectionTitle(design.labels.page2Checklist, writer.palette.brand, writer.palette.brandWash);
  for (const item of input.checklistItemsBn) {
    writer.paragraph(item, { x: M + 14, width: CONTENT_WIDTH - 18, fontSize: 8, checkbox: true });
  }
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

function drawFooter(writer: PageWriter, input: InternalReportPage2Input): void {
  const text = `এই পেজটি অভ্যন্তরীণ — গ্রাহক বা ভেন্ডরের সাথে শেয়ার করা নিষিদ্ধ। ব্র্যান্ড: ${input.branding.brandNameBn}`;
  writer.ensure(30);
  writer.hr(RULE, 0.6);
  writer.gap(10);
  writer.paragraph(text, { fontSize: 7, color: MUTED });
}

export interface InternalReportPage2Options {
  observeLine?: (event: InternalReportLayoutEvent) => void;
  design?: PdfDesignSettings;
}

export async function buildInternalReportPage2Pdf(
  input: InternalReportPage2Input,
  options?: InternalReportPage2Options
): Promise<InternalReportPage2Result> {
  const design = options?.design ?? DEFAULT_PDF_DESIGN;
  const font = await loadBanglaFont();
  const doc = await PDFDocument.create();
  const brandName = sanitizeText(input.branding.brandNameBn || 'पंचবিন্দু');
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
  });
  writer.newPage();
  drawHeader(writer, input);
  drawOrderInfo(writer, input, design);
  drawProductLines(writer, input, design);
  drawAccounting(writer, input, design);
  drawCourier(writer, input, design);
  drawTransactions(writer, input, design);
  drawChecklist(writer, input, design);
  drawActivity(writer, input, design);
  drawSignoffs(writer, input, design);
  drawCustomFields(writer, input, design);
  drawFooter(writer, input);

  const bytes = await doc.save();
  return { bytes, pageCount: writer.pageCount };
}
