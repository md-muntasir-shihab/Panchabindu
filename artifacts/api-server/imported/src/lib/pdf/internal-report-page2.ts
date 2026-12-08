import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { formatPoishaToBdt } from '../money';
import {
  drawBanglaText,
  loadBanglaFont,
  wrapText,
  type BanglaFont,
} from './bangla-typesetter';

/**
 * Page 2 of the two-page order document: the internal warehouse / supplier / financial
 * report. This page is super-admin only — the caller must never pass it to a customer or a
 * vendor role. All money figures are printed with their estimated/actual labels preserved.
 */

export const A4 = { width: 595.28, height: 841.89 } as const;

const M = 34;
const CONTENT_WIDTH = A4.width - M * 2;

const INK = rgb(0.09, 0.11, 0.15);
const MUTED = rgb(0.42, 0.45, 0.5);
const RULE = rgb(0.82, 0.85, 0.89);
const BRAND = rgb(0.13, 0.42, 0.85);
const BAND = rgb(0.93, 0.95, 0.99);
const WHITE = rgb(1, 1, 1);
const WARN = rgb(0.78, 0.3, 0.08);

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

function toBn(value: string | number): string {
  return String(value).replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

function money(poisha: number): string {
  return formatPoishaToBdt(Math.round(poisha), 'bn');
}

function clamp(text: string | undefined | null, max: number): string {
  if (!text) return '';
  let cleaned = '';
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x00 && code <= 0x08) ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0x7f
    ) {
      continue;
    }
    cleaned += text[i];
  }
  return cleaned.slice(0, max);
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
  kind: 'label' | 'value' | 'paragraph';
  label?: string;
  text: string;
  page: number;
  x: number;
  y: number;
}

class PageWriter {
  page: PDFPage = null as unknown as PDFPage;
  y = 0;
  pageCount = 0;

  constructor(
    readonly doc: PDFDocument,
    readonly font: BanglaFont,
    readonly latin: PDFFont,
    readonly latinBold: PDFFont,
    readonly orderNo: string,
    readonly observeLine?: (event: InternalReportLayoutEvent) => void
  ) {}

  newPage(runningHeader = false): void {
    this.page = this.doc.addPage([A4.width, A4.height]);
    this.pageCount += 1;
    this.y = A4.height - M;
    if (runningHeader) this.runningHeader();
  }

  private runningHeader(): void {
    this.page.drawText(clamp(this.orderNo, 40), {
      x: A4.width - M - 120,
      y: A4.height - M - 10,
      size: 8,
      font: this.latin,
      color: MUTED,
    });
    this.page.drawLine({
      start: { x: M, y: A4.height - M - 16 },
      end: { x: A4.width - M, y: A4.height - M - 16 },
      thickness: 0.6,
      color: RULE,
    });
    this.y = A4.height - M - 30;
  }

  ensure(height: number): void {
    if (this.y - height >= M + 20) return;
    this.newPage(true);
  }

  gap(height: number): void {
    this.y -= height;
  }

  bangla(text: string, options: { x?: number; fontSize: number; color?: typeof INK; maxWidth?: number }): void {
    if (!text) return;
    const drawn = drawBanglaText(this.page, this.font, clamp(text, 600), {
      x: options.x ?? M,
      y: this.y,
      fontSize: options.fontSize,
      color: options.color ?? INK,
      maxWidth: options.maxWidth,
    });
    this.y = drawn.lastBaselineY;
  }

  hr(color = RULE, thickness = 0.7, dashArray?: number[]): void {
    this.page.drawLine({
      start: { x: M, y: this.y },
      end: { x: A4.width - M, y: this.y },
      thickness,
      color,
      ...(dashArray ? { dashArray } : {}),
    });
  }

  sectionTitle(text: string): void {
    this.ensure(38);
    this.page.drawRectangle({
      x: M,
      y: this.y - 16,
      width: CONTENT_WIDTH,
      height: 16,
      color: BAND,
    });
    drawBanglaText(this.page, this.font, text, {
      x: M + 8,
      y: this.y - 11.5,
      fontSize: 8.5,
      color: BRAND,
    });
    this.y -= 20;
  }

  /** Every line is reserved separately, so arbitrarily long fields continue safely. */
  keyValue(label: string, value: string, valueColor = INK): void {
    const labels = wrapText(this.font, label, 8, 150);
    const values = wrapText(this.font, value || '—', 8.5, CONTENT_WIDTH - 160);
    const count = Math.max(labels.length, values.length);
    for (let i = 0; i < count; i += 1) {
      this.ensure(15);
      if (labels[i]) {
        drawBanglaText(this.page, this.font, labels[i]!, { x: M, y: this.y, fontSize: 8, color: MUTED });
        this.observeLine?.({ kind: 'label', label, text: labels[i]!, page: this.pageCount, x: M, y: this.y });
      }
      if (values[i]) {
        drawBanglaText(this.page, this.font, values[i]!, { x: M + 156, y: this.y, fontSize: 8.5, color: valueColor });
        this.observeLine?.({ kind: 'value', label, text: values[i]!, page: this.pageCount, x: M + 156, y: this.y });
      }
      this.y -= 13;
    }
  }

  paragraph(text: string, options: { fontSize: number; x?: number; width?: number; color?: typeof INK; checkbox?: boolean }): void {
    const x = options.x ?? M;
    const width = options.width ?? CONTENT_WIDTH;
    const lines = wrapText(this.font, text, options.fontSize, width);
    for (const [index, line] of lines.entries()) {
      this.ensure(options.fontSize * 1.5 + 2);
      if (index === 0 && options.checkbox) {
        this.page.drawRectangle({ x: x - 14, y: this.y - 2, width: 9, height: 9,
          borderColor: INK, borderWidth: 0.6, color: WHITE });
      }
      drawBanglaText(this.page, this.font, line, {
        x, y: this.y, fontSize: options.fontSize, color: options.color ?? INK,
      });
      this.observeLine?.({ kind: 'paragraph', text: line, page: this.pageCount, x, y: this.y });
      this.y -= options.fontSize * 1.35 + 2;
    }
  }

}

function drawHeader(writer: PageWriter, input: InternalReportPage2Input): void {
  const { page, font, latinBold } = writer;
  page.drawRectangle({
    x: 0,
    y: A4.height - 56,
    width: A4.width,
    height: 56,
    color: BRAND,
  });
  drawBanglaText(page, font, 'অভ্যন্তরীণ রিপোর্ট — পেজ ২', {
    x: M,
    y: A4.height - 26,
    fontSize: 15,
    color: WHITE,
  });
  drawBanglaText(page, font, 'কেবল সুপার অ্যাডমিন — বিক্রয়, সরবরাহকারী, কুরিয়ার, লাভ', {
    x: M,
    y: A4.height - 44,
    fontSize: 8,
    color: rgb(0.88, 0.93, 1),
  });
  page.drawText(clamp(input.orderNo, 40), {
    x: A4.width - M - 150,
    y: A4.height - 30,
    size: 11,
    font: latinBold,
    color: WHITE,
  });
  drawBanglaText(page, font, `প্রিন্ট #${toBn(input.printCount)}${input.isReprintWarning ? ' (পুনর্মুদ্রণ)' : ''}`, {
    x: A4.width - M - 150,
    y: A4.height - 44,
    fontSize: 7.5,
    color: rgb(0.88, 0.93, 1),
  });
  writer.y = A4.height - 56 - 20;
}

function drawOrderInfo(writer: PageWriter, input: InternalReportPage2Input): void {
  writer.sectionTitle('A. অর্ডার ও গ্রাহক তথ্য');
  writer.keyValue('অর্ডার নম্বর', input.orderNo);
  writer.keyValue('তারিখ', new Intl.DateTimeFormat('bn-BD', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka' }).format(new Date(input.createdAtIso)));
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
  writer.keyValue('হোল্ড / ম্যাচিউরিটি', `${toBn(input.escrowHoldDays)} দিন · ${input.estimatedMaturityDaysLabelBn}`);
}

function drawProductLines(writer: PageWriter, input: InternalReportPage2Input): void {
  writer.sectionTitle('B. পণ্য ও সরবরাহকারী');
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

function drawAccounting(writer: PageWriter, input: InternalReportPage2Input): void {
  const a = input.accountingSummary;
  if (!a) return;
  writer.sectionTitle('C. লেজার ও লাভ-ক্ষতি');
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
    { label: 'ট্যাক্স প্রভিশন (আনু.)', value: -a.estimatedVatOnMarginPoisha, negative: true },
    { label: 'আনুমানিক নেট লাভ', value: a.netPlatformRetainedProfitPoisha, strong: true },
  ];
  if (a.actualCourierCostPoisha != null) {
    rows.splice(3, 0, { label: 'কুরিয়ার আনুমানিক খরচ', value: a.estimatedActualCourierCostPoisha });
    rows.splice(4, 0, { label: 'কুরিয়ার প্রকৃত খরচ', value: a.actualCourierCostPoisha });
  } else {
    rows.splice(3, 0, { label: 'কুরিয়ার আনুমানিক খরচ', value: a.estimatedActualCourierCostPoisha });
  }
  if (a.actualNetProfitPoisha != null) {
    rows.push({ label: 'প্রকৃত নেট লাভ', value: a.actualNetProfitPoisha, strong: true });
  }

  for (const row of rows) {
    if (row.value === 0 && row.negative) continue;
    const text = row.negative && row.value !== 0 ? `− ${money(Math.abs(row.value))}` : money(row.value);
    writer.keyValue(row.label, text, row.strong ? BRAND : INK);
  }

  if (a.vendorSplitBreakdown?.length) {
    writer.sectionTitle('ভেন্ডর স্প্লিট');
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

function drawCourier(writer: PageWriter, input: InternalReportPage2Input): void {
  writer.sectionTitle('D. কুরিয়ার ও সেটেলমেন্ট');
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
      writer.keyValue('প্রকৃত খরচ', money(input.accountingSummary.actualCourierCostPoisha));
    }
    writer.keyValue('সাবসিডি', money(input.accountingSummary.deliverySubsidyPoisha));
  }
}

function drawTransactions(writer: PageWriter, input: InternalReportPage2Input): void {
  writer.sectionTitle('E. ট্রানজ্যাকশন ও নোট');
  if (input.internalStaffNote) {
    writer.paragraph(input.internalStaffNote, { fontSize: 8.5 });
  } else {
    writer.paragraph('কোনো স্টাফ নোট নেই', { fontSize: 8, color: MUTED });
  }
}

function drawChecklist(writer: PageWriter, input: InternalReportPage2Input): void {
  if (input.checklistItemsBn.length === 0) return;
  writer.sectionTitle('F. QC চেকলিস্ট');
  for (const item of input.checklistItemsBn) {
    writer.paragraph(item, { x: M + 14, width: CONTENT_WIDTH - 18, fontSize: 8, checkbox: true });
  }
}

function drawFooter(writer: PageWriter, input: InternalReportPage2Input): void {
  const text = `এই পেজটি অভ্যন্তরীণ — গ্রাহক বা ভেন্ডরের সাথে শেয়ার করা নিষিদ্ধ। ব্র্যান্ড: ${input.branding.brandNameBn}`;
  writer.ensure(30);
  writer.hr(RULE, 0.6);
  writer.gap(10);
  writer.paragraph(text, { fontSize: 7, color: MUTED });
}

export async function buildInternalReportPage2Pdf(
  input: InternalReportPage2Input,
  options?: { observeLine?: (event: InternalReportLayoutEvent) => void }
): Promise<InternalReportPage2Result> {
  const font = await loadBanglaFont();
  const doc = await PDFDocument.create();
  doc.setTitle(clamp(`পঞ্চবিন্দু অভ্যন্তরীণ রিপোর্ট ${input.orderNo}`, 120));
  doc.setSubject('Internal order report (super admin only)');
  doc.setCreator('Panchabindu print engine');
  doc.setProducer('Panchabindu');

  const latin = await doc.embedFont(StandardFonts.Helvetica);
  const latinBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const writer = new PageWriter(doc, font, latin, latinBold, input.orderNo, options?.observeLine);
  writer.newPage();
  drawHeader(writer, input);
  drawOrderInfo(writer, input);
  drawProductLines(writer, input);
  drawAccounting(writer, input);
  drawCourier(writer, input);
  drawTransactions(writer, input);
  drawChecklist(writer, input);
  drawFooter(writer, input);

  const bytes = await doc.save();
  return { bytes, pageCount: writer.pageCount };
}
