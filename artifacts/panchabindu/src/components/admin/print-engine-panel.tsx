'use client';
import { localizedField } from '@/lib/i18n/ui-text';
import { LocalizedText } from '@/components/ui/localized-text';


// src/components/admin/print-engine-panel.tsx
// Module B & O: Streamlined Responsive A4 3-Part & 4x6 Thermal Print Engine
// Features:
//   1. Clean 3-Tab Layout: Print Queue (প্রিন্ট কিউ), Template Settings (টেম্পলেট সেটিংস), Print History (প্রিন্ট হিস্ট্রি)
//   2. Advanced Sorting: Order Date (Newest/Oldest), Highest COD, District, Courier
//   3. Direct Browser Native Print for A4 3-Part Slips & 4x6 Thermal Stickers
//   4. Responsive Mobile Cards & Desktop Grid Layouts
//   5. Strict Zero-Leak Security Rule A2 (Customer parts never leak vendor/cost details)

import * as React from 'react';
import { flushSync } from 'react-dom';
import { adminFetch as fetch } from '@/lib/admin/admin-fetch';
import { exportOrderPdfs, type ExportFailure } from '@/lib/admin/bulk-pdf-export';
import { QRCodeSVG } from 'qrcode.react';
import {
  Printer,
  Scissors,
  Sliders,
  AlertTriangle,
  CheckSquare,
  RefreshCw,
  Search,
  ArrowUpDown,
  History,
  ListFilter,
  Package,
  MapPin,
  FileText,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  OrderPrintSlipBundle,
  PrintTemplateConfig,
} from '@/lib/admin/phase4b-service';
import { formatPoishaToBdt } from '@/lib/money';
import { formatPrintAddress } from '@/lib/admin/print-address';
import type { PublicSafeSiteSettingsDTO } from '@/lib/db/repository';
import { safeStoreUrl } from '@/lib/storefront/storefront-config';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { Badge, Button, Card, FunctionInfoBadge, Input } from '../ui/primitives';

// Two-page PDF design settings (super admin). Mirrors OrderPrintConfig on the server.
type PdfLogoPosition = 'left' | 'center' | 'right' | 'hidden';
type CourierApiMode = 'none' | 'manual' | 'rest' | 'webhook';

const PDF_TOGGLEABLE_FIELDS: Array<{ key: string; labelBn: string; labelEn: string }> = [
  { key: 'customerAlternatePhone', labelBn: 'বিকল্প মোবাইল', labelEn: 'Alternate phone' },
  { key: 'customerEmail', labelBn: 'ইমেইল', labelEn: 'Email' },
  { key: 'customerCarrier', labelBn: 'মোবাইল অপারেটর', labelEn: 'Mobile carrier' },
  { key: 'customerType', labelBn: 'গ্রাহক ধরন', labelEn: 'Customer type' },
  { key: 'itemSku', labelBn: 'পণ্যের SKU', labelEn: 'Item SKU' },
  { key: 'itemVariant', labelBn: 'ভ্যারিয়েন্ট', labelEn: 'Item variant' },
  { key: 'itemThumbnail', labelBn: 'পণ্যের ছবি', labelEn: 'Item thumbnail' },
  { key: 'packagingChecklist', labelBn: 'প্যাকেজিং চেকলিস্ট', labelEn: 'Packaging checklist' },
];

const COURIER_PROVIDERS_UI: Array<{ value: string; labelBn: string }> = [
  { value: 'steadfast', labelBn: 'স্টেডফাস্ট' },
  { value: 'pathao', labelBn: 'পাঠাও' },
  { value: 'redx', labelBn: 'রেডএক্স' },
  { value: 'bd_post', labelBn: 'বাংলাদেশ পোস্ট' },
  { value: 'manual', labelBn: 'ম্যানুয়াল / কাস্টম' },
];

/** Stored shape from GET /api/admin/workspace (super admin only). */
export interface PdfDesignConfigDTO {
  layout?: {
    accentHex?: string;
    logoPosition?: string;
    showBusinessHeader?: boolean;
    showNotes?: boolean;
    showPackaging?: boolean;
  };
  typography?: { fontScale?: number; boldHeadings?: boolean };
  fields?: Record<string, { visible?: boolean }>;
  labels?: Record<string, string>;
  customFields?: Array<{
    key: string;
    label: string;
    value: string;
    showOnPage1?: boolean;
    showOnPage2?: boolean;
  }>;
  table?: { borderWidthPt?: number; borderHex?: string; rowPaddingPt?: number };
  spacing?: { sectionGapPt?: number };
  financial?: { vatOnMarginBps?: number; [key: string]: unknown };
}

const PDF_LABEL_FIELDS: Array<{ key: string; labelBn: string; labelEn: string }> = [
  { key: 'page1GrandTotal', labelBn: 'সর্বমোট প্রদেয়', labelEn: 'Grand total' },
  { key: 'page1PackagingTitle', labelBn: 'প্যাকেজিং চেকলিস্ট', labelEn: 'Packaging title' },
  { key: 'page1CustomFieldsTitle', labelBn: 'পৃষ্ঠা ১ কাস্টম শিরোনাম', labelEn: 'Page 1 custom heading' },
  { key: 'page2OrderInfo', labelBn: 'পৃষ্ঠা ২ · অর্ডার তথ্য', labelEn: 'Page 2 order info' },
  { key: 'page2Lines', labelBn: 'পৃষ্ঠা ২ · পণ্য লাইন', labelEn: 'Page 2 lines' },
  { key: 'page2Accounting', labelBn: 'পৃষ্ঠা ২ · হিসাব', labelEn: 'Page 2 accounting' },
  { key: 'page2Courier', labelBn: 'পৃষ্ঠা ২ · কুরিয়ার', labelEn: 'Page 2 courier' },
  { key: 'page2Transactions', labelBn: 'পৃষ্ঠা ২ · ট্রানজ্যাকশন', labelEn: 'Page 2 transactions' },
  { key: 'page2Checklist', labelBn: 'পৃষ্ঠা ২ · চেকলিস্ট', labelEn: 'Page 2 checklist' },
  { key: 'page2Activity', labelBn: 'পৃষ্ঠা ২ · অ্যাক্টিভিটি', labelEn: 'Page 2 activity' },
  { key: 'page2Signoffs', labelBn: 'পৃষ্ঠা ২ · স্বাক্ষর', labelEn: 'Page 2 sign-offs' },
  { key: 'page2CustomFieldsTitle', labelBn: 'পৃষ্ঠা ২ কাস্টম শিরোনাম', labelEn: 'Page 2 custom heading' },
];

const PDF_LABEL_DEFAULTS_UI: Record<string, string> = {
  page1GrandTotal: 'সর্বমোট প্রদেয়',
  page1PackagingTitle: 'প্যাকেজিং চেকলিস্ট',
  page1CustomFieldsTitle: 'অতিরিক্ত তথ্য',
  page2OrderInfo: 'A. অর্ডার ও গ্রাহক তথ্য',
  page2Lines: 'B. পণ্য ও সরবরাহকারী',
  page2Accounting: 'C. লেজার ও লাভ-ক্ষতি',
  page2Courier: 'D. কুরিয়ার ও সেটেলমেন্ট',
  page2Transactions: 'E. ট্রানজ্যাকশন, কুরিয়ার সেটেলমেন্ট ও নোট',
  page2Checklist: 'F. QC চেকলিস্ট',
  page2Activity: 'G. অর্ডার অ্যাক্টিভিটি',
  page2Signoffs: 'H. অনুমোদন ও স্বাক্ষর',
  page2CustomFieldsTitle: 'অতিরিক্ত তথ্য',
};

export interface PdfCustomFieldUI {
  key: string;
  label: string;
  value: string;
  showOnPage1: boolean;
  showOnPage2: boolean;
}

export interface PdfDesignConfigUI {
  accentHex: string;
  logoPosition: PdfLogoPosition;
  fontScale: number;
  boldHeadings: boolean;
  showBusinessHeader: boolean;
  showNotes: boolean;
  showPackaging: boolean;
  fields: Record<string, boolean>;
  labels: Record<string, string>;
  customFields: PdfCustomFieldUI[];
  tableBorderWidthPt: number;
  tableBorderHex: string;
  rowPaddingPt: number;
  sectionGapPt: number;
  vatOnMarginBps: number;
}

export interface PackagingRecordUI {
  orderNo: string;
  status: 'pending' | 'processing' | 'packed' | 'ready_for_dispatch' | 'shipped';
  productCollected: boolean;
  quantityVerified: boolean;
  variantVerified: boolean;
  qualityChecked: boolean;
  accessoriesIncluded: boolean;
  customerNotesChecked: boolean;
  invoiceIncluded: boolean;
  packagingCompleted: boolean;
  finalInspection: boolean;
  packingOfficerUsername?: string | null;
  qcReviewerUsername?: string | null;
  financialReviewerUsername?: string | null;
  noteBn?: string;
  updatedAt: string;
}

const PACKAGING_CHECKS: Array<{ key: keyof PackagingRecordUI; labelBn: string; labelEn: string }> = [
  { key: 'productCollected', labelBn: 'পণ্য সংগ্রহ', labelEn: 'Product collected' },
  { key: 'quantityVerified', labelBn: 'পরিমাণ যাচাই', labelEn: 'Quantity verified' },
  { key: 'variantVerified', labelBn: 'ভ্যারিয়েন্ট যাচাই', labelEn: 'Variant verified' },
  { key: 'qualityChecked', labelBn: 'কোয়ালিটি চেক', labelEn: 'Quality checked' },
  { key: 'accessoriesIncluded', labelBn: 'অ্যাকসেসরিজ', labelEn: 'Accessories included' },
  { key: 'customerNotesChecked', labelBn: 'গ্রাহক নোট যাচাই', labelEn: 'Customer notes checked' },
  { key: 'invoiceIncluded', labelBn: 'ইনভয়েস অন্তর্ভুক্ত', labelEn: 'Invoice included' },
  { key: 'packagingCompleted', labelBn: 'প্যাকেজিং সম্পন্ন', labelEn: 'Packaging completed' },
  { key: 'finalInspection', labelBn: 'চূড়ান্ত পরিদর্শন', labelEn: 'Final inspection' },
];

const PACKAGING_STATUS_OPTIONS: Array<{ value: PackagingRecordUI['status']; labelBn: string }> = [
  { value: 'pending', labelBn: 'অপেক্ষমাণ' },
  { value: 'processing', labelBn: 'প্রসেসিং' },
  { value: 'packed', labelBn: 'প্যাকড' },
  { value: 'ready_for_dispatch', labelBn: 'ডিসপ্যাচের জন্য প্রস্তুত' },
  { value: 'shipped', labelBn: 'শিপড' },
];

export interface CourierConfigUI {
  provider: string;
  labelBn: string;
  labelEn: string;
  trackingUrlTemplate?: string;
  apiMode: CourierApiMode;
  credentialKeyNames: string[];
  isActive: boolean;
}

const DESIGN_DEFAULTS: PdfDesignConfigUI = {
  accentHex: '#216bdb',
  logoPosition: 'left',
  fontScale: 1,
  boldHeadings: true,
  showBusinessHeader: true,
  showNotes: true,
  showPackaging: true,
  fields: Object.fromEntries(PDF_TOGGLEABLE_FIELDS.map((field) => [field.key, true])),
  labels: { ...PDF_LABEL_DEFAULTS_UI },
  customFields: [],
  tableBorderWidthPt: 0.6,
  tableBorderHex: '#c9d1d9',
  rowPaddingPt: 6,
  sectionGapPt: 16,
  vatOnMarginBps: 500,
};

function toDesignUI(config: PdfDesignConfigDTO | undefined): PdfDesignConfigUI {
  if (!config) return DESIGN_DEFAULTS;
  return {
    accentHex: config.layout?.accentHex ?? DESIGN_DEFAULTS.accentHex,
    logoPosition: (config.layout?.logoPosition as PdfLogoPosition) ?? DESIGN_DEFAULTS.logoPosition,
    fontScale: config.typography?.fontScale ?? DESIGN_DEFAULTS.fontScale,
    boldHeadings: config.typography?.boldHeadings ?? DESIGN_DEFAULTS.boldHeadings,
    showBusinessHeader: config.layout?.showBusinessHeader ?? true,
    showNotes: config.layout?.showNotes ?? true,
    showPackaging: config.layout?.showPackaging ?? true,
    fields: Object.fromEntries(
      PDF_TOGGLEABLE_FIELDS.map((field) => [field.key, config.fields?.[field.key]?.visible ?? true]),
    ),
    labels: { ...PDF_LABEL_DEFAULTS_UI, ...(config.labels ?? {}) },
    customFields: (config.customFields ?? []).map((field) => ({
      key: field.key,
      label: field.label,
      value: field.value,
      showOnPage1: field.showOnPage1 !== false,
      showOnPage2: field.showOnPage2 === true,
    })),
    tableBorderWidthPt: config.table?.borderWidthPt ?? DESIGN_DEFAULTS.tableBorderWidthPt,
    tableBorderHex: config.table?.borderHex ?? DESIGN_DEFAULTS.tableBorderHex,
    rowPaddingPt: config.table?.rowPaddingPt ?? DESIGN_DEFAULTS.rowPaddingPt,
    sectionGapPt: config.spacing?.sectionGapPt ?? DESIGN_DEFAULTS.sectionGapPt,
    vatOnMarginBps: config.financial?.vatOnMarginBps ?? DESIGN_DEFAULTS.vatOnMarginBps,
  };
}

// Code 128 set B: start, data, modulo-103 checksum, stop and quiet zones.
const CODE128_PATTERNS = [
  '212222','222122','222221','121223','121322','131222','122213','122312','132212','221213',
  '221312','231212','112232','122132','122231','113222','123122','123221','223211','221132',
  '221231','213212','223112','312131','311222','321122','321221','312212','322112','322211',
  '212123','212321','232121','111323','131123','131321','112313','132113','132311','211313',
  '231113','231311','112133','112331','132131','113123','113321','133121','313121','211331',
  '231131','213113','213311','213131','311123','311321','331121','312113','312311','332111',
  '314111','221411','431111','111224','111422','121124','121421','141122','141221','112214',
  '112412','122114','122411','142112','142211','241211','221114','413111','241112','134111',
  '111242','121142','121241','114212','124112','124211','411212','421112','421211','212141',
  '214121','412121','111143','111341','131141','114113','114311','411113','411311','113141',
  '114131','311141','411131','211412','211214','211232','2331112',
];

export function Code128BarcodeSvg({ value, height = 42 }: { value: string; height?: number }) {
  // Code 128 B represents ASCII 32–126. Never render a fake barcode for unsupported input.
  if (!value || !/^[\x20-\x7e]+$/.test(value)) return <span className="text-xs">{value || '—'}</span>;
  const codes = Array.from(value, char => char.charCodeAt(0) - 32);
  const checksum = (104 + codes.reduce((sum, code, index) => sum + code * (index + 1), 0)) % 103;
  const patterns = [104, ...codes, checksum, 106].map(code => CODE128_PATTERNS[code]!);
  const bars: Array<{ x: number; w: number }> = [];
  let cursor = 10;
  for (const pattern of patterns) {
    Array.from(pattern, Number).forEach((width, index) => {
      if (index % 2 === 0) bars.push({ x: cursor, w: width });
      cursor += width;
    });
  }
  cursor += 10;
  return <div className="inline-flex flex-col items-center">
    <svg viewBox={`0 0 ${cursor} ${height}`} className="w-full max-w-[220px] h-9 text-ink" role="img" aria-label={`Barcode ${value}`}>
      <rect width={cursor} height={height} fill="white" />
      {bars.map((bar, index) => <rect key={index} x={bar.x} y={0} width={bar.w} height={height} fill="black" />)}
    </svg>
    <span className="font-mono text-[10px] font-bold tracking-widest text-ink mt-0.5">{value}</span>
  </div>;
}

function resolveSafeQrUrl(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return null;
  }
  try {
    const base =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://panchabindu.local';
    const parsed = new URL(trimmed, base);
    if (
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
      parsed.username ||
      parsed.password
    ) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

function PrintBrandMark({ name, logoUrl, compact = false }: { name: string; logoUrl?: string; compact?: boolean }) {
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => setFailed(false), [logoUrl]);
  const usableUrl = logoUrl && safeStoreUrl(logoUrl) && !logoUrl.startsWith('#') ? logoUrl : '';
  return <span role="img" className={`print-brand-mark${compact ? ' print-brand-mark-compact' : ''}`} aria-label={name}>
    <span className="print-brand-fallback" aria-hidden="true">{Array.from(name.trim())[0] || 'P'}</span>
    {usableUrl && !failed && <img className="print-brand-logo" src={usableUrl} alt="" onError={() => setFailed(true)} referrerPolicy="no-referrer" />}
  </span>;
}

function PrintItemThumb({ src, alt }: { src?: string | null; alt: string }) {
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => setFailed(false), [src]);
  const usableUrl = src && safeStoreUrl(src) && !src.startsWith('#') ? src : '';
  if (!usableUrl || failed) return null;
  return (
    <div className="print-item-thumb-box relative w-5 h-5 border border-border rounded overflow-hidden shrink-0">
      <img
        src={usableUrl}
        alt={alt}
        referrerPolicy="no-referrer"
        className="print-item-thumb object-cover"
        loading="eager"
        decoding="async"
        onError={() => setFailed(true)}
        style={{ position: 'absolute', height: '100%', width: '100%', inset: 0, color: 'transparent' }}
      />
    </div>
  );
}

function formatPaymentStatusLabel(status: string | undefined, locale: 'bn' | 'en'): string {
  const bn = locale === 'bn';
  switch (status) {
    case 'paid':
      return bn ? 'পরিশোধিত' : 'Paid';
    case 'partial':
      return bn ? 'আংশিক পরিশোধিত' : 'Partial';
    case 'unpaid':
      return bn ? 'বকেয়া' : 'Unpaid';
    case 'refunded':
      return bn ? 'ফেরত' : 'Refunded';
    default:
      return status || '—';
  }
}

function formatCallStatusLabel(status: string | undefined, locale: 'bn' | 'en'): string {
  const bn = locale === 'bn';
  switch (status) {
    case 'confirmed_yes':
      return bn ? 'নিশ্চিত (হ্যাঁ)' : 'Confirmed';
    case 'unreachable':
      return bn ? 'ফোনে পাওয়া যায়নি' : 'Unreachable';
    case 'pending':
      return bn ? 'অপেক্ষমাণ' : 'Pending';
    case 'cancelled_by_customer':
      return bn ? 'গ্রাহক বাতিল করেছেন' : 'Cancelled by customer';
    default:
      return status || '—';
  }
}

function formatFraudRiskLabel(tierBn: string | undefined, locale: 'bn' | 'en'): string {
  if (!tierBn) return '—';
  if (locale === 'bn') return tierBn;
  if (tierBn.includes('Low Risk') || tierBn.includes('নিরাপদ')) return 'Low Risk';
  if (tierBn.includes('Medium') || tierBn.includes('মাঝারি')) return 'Medium Risk';
  if (tierBn.includes('উচ্চ')) return 'High Risk — Verify';
  return tierBn;
}

function sanitizePrintableClone(root: HTMLElement): void {
  root
    .querySelectorAll('script, iframe, object, embed, form, meta, base')
    .forEach((node) => node.remove());
  const allNodes = [root, ...Array.from(root.querySelectorAll<HTMLElement>('*'))];
  for (const el of allNodes) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim().toLowerCase();
      if (name.startsWith('on') || name === 'srcdoc' || name === 'formaction') {
        el.removeAttribute(attr.name);
        continue;
      }
      if (
        (name === 'href' || name === 'src' || name === 'xlink:href' || name === 'action') &&
        (val.startsWith('javascript:') ||
          val.startsWith('vbscript:') ||
          val.startsWith('data:'))
      ) {
        el.removeAttribute(attr.name);
      }
    }
  }
}

export async function executeNativeSlipPrint({
  printableEl,
  layoutMode,
  locale,
}: {
  printableEl: HTMLElement;
  layoutMode: 'a4_3part' | 'thermal_4x6';
  locale: 'bn' | 'en';
}): Promise<void> {
  let frame: HTMLIFrameElement | null = null;
  let cleanupTimer: ReturnType<typeof setTimeout> | null = null;
  const cleanup = () => {
    if (cleanupTimer !== null) {
      clearTimeout(cleanupTimer);
      cleanupTimer = null;
    }
    frame?.remove();
    frame = null;
  };
  try {
    frame = document.createElement('iframe');
    frame.setAttribute('title', 'Print preview');
    Object.assign(frame.style, {
      position: 'fixed',
      width: layoutMode === 'thermal_4x6' ? '101.6mm' : '210mm',
      height: '297mm',
      left: '-10000px',
      top: '0',
      opacity: '0',
      border: '0',
    });
    document.body.appendChild(frame);
    const doc = frame.contentDocument;
    const win = frame.contentWindow;
    if (!doc || !win) {
      cleanup();
      throw new Error(
        locale === 'bn'
          ? 'প্রিন্ট উইন্ডো তৈরি করা যায়নি।'
          : 'Could not open print window.'
      );
    }
    const safeBaseHref = resolveSafeQrUrl(document.baseURI);
    doc.open();
    doc.write(
      `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none';">${
        safeBaseHref
          ? `<base href="${safeBaseHref.replace(/"/g, '&quot;')}">`
          : ''
      }</head><body></body></html>`
    );
    doc.close();
    const styles = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'));
    const waits = styles.map((node) => {
      const clone = node.cloneNode(true) as HTMLElement;
      doc.head.appendChild(clone);
      if (clone.tagName !== 'LINK') return Promise.resolve();
      return new Promise<void>((resolve) => {
        clone.addEventListener('load', () => resolve(), { once: true });
        clone.addEventListener('error', () => resolve(), { once: true });
        setTimeout(resolve, 2500);
      });
    });
    const pageStyle = doc.createElement('style');
    const paperWidthMm = layoutMode === 'thermal_4x6' ? 101.6 : 210;
    const paperHeightMm = layoutMode === 'thermal_4x6' ? 152.4 : 297;
    const supportsZoom =
      typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('zoom', '1');
    // Apply the same physical layout in the hidden frame and at print time so
    // measurement is meaningful. Each order is a separate page; never clip data.
    const sheetScaleRule = supportsZoom
      ? `width: calc(${paperWidthMm}mm / var(--print-scale, 1)) !important; zoom: var(--print-scale, 1);`
      : `width: ${paperWidthMm}mm !important; transform: scale(var(--print-scale, 1)); transform-origin: top left;`;
    pageStyle.textContent = `@page { size: ${layoutMode === 'thermal_4x6' ? '101.6mm 152.4mm' : 'A4 portrait'}; margin: 0; }
      html, body { margin: 0 !important; padding: 0 !important; background: white !important; }
      .print-slips { margin: 0 !important; padding: 0 !important; }
      .print-a4-sheet, .print-thermal-sheet { box-sizing: border-box; ${sheetScaleRule} max-width: none !important; height: auto !important; min-height: 0 !important; margin: 0 !important; padding: 4mm !important; display: block !important; break-after: page; page-break-after: always; overflow: visible !important; }
      .print-a4-sheet:last-child, .print-thermal-sheet:last-child { break-after: auto; page-break-after: auto; }
      .print-slip-part { box-sizing: border-box; min-height: 0 !important; break-inside: avoid; }
      .print-slips .overflow-x-auto { overflow: visible !important; }
      .print-slips table { width: 100% !important; table-layout: fixed; overflow-wrap: anywhere; }
      .print-slips td, .print-slips th { overflow-wrap: anywhere; word-break: break-word; }
      .print-slips img { max-width: 100%; }
      @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`;
    doc.head.appendChild(pageStyle);
    const printContent = printableEl.cloneNode(true) as HTMLElement;
    sanitizePrintableClone(printContent);
    // Remove deselected parts from the printable document, not just visually hide them.
    printContent.querySelectorAll<HTMLElement>('.print-slip-part').forEach((part) => {
      if (part.style.display === 'none') part.remove();
    });
    doc.body.appendChild(printContent);
    for (const image of Array.from(doc.images)) image.loading = 'eager';
    await Promise.all(waits);
    if (doc.fonts) await doc.fonts.ready;
    await Promise.all(
      Array.from(doc.images).map((image) =>
        image.complete
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              image.onload = image.onerror = () => resolve();
              setTimeout(resolve, 750);
            })
      )
    );
    for (const image of Array.from(doc.querySelectorAll<HTMLImageElement>('.print-brand-logo, .print-item-thumb'))) {
      if (!image.complete || image.naturalWidth === 0) {
        const thumbBox = image.closest('.print-item-thumb-box');
        if (thumbBox) thumbBox.remove();
        else image.remove();
      }
    }
    const maxHeightPx = ((paperHeightMm - 2) * 96) / 25.4;
    const maxWidthPx = (paperWidthMm * 96) / 25.4;
    const sheets = Array.from(
      doc.querySelectorAll<HTMLElement>('.print-a4-sheet, .print-thermal-sheet')
    );
    for (const sheet of sheets) {
      let scale = 1;
      for (let attempt = 0; attempt < 6; attempt++) {
        sheet.style.setProperty('--print-scale', String(scale));
        const bounds = sheet.getBoundingClientRect();
        if (bounds.height <= maxHeightPx && bounds.width <= maxWidthPx + 1) break;
        scale *= Math.min(maxHeightPx / bounds.height, maxWidthPx / bounds.width) * 0.99;
      }
      const bounds = sheet.getBoundingClientRect();
      const protrudes = Array.from(sheet.querySelectorAll<HTMLElement>('*')).some((element) => {
        const rect = element.getBoundingClientRect();
        return (
          rect.width > 0 &&
          rect.height > 0 &&
          (rect.right > bounds.right + 2 ||
            rect.left < bounds.left - 2 ||
            rect.bottom > bounds.bottom + 2)
        );
      });
      if (
        scale < 0.65 ||
        bounds.height > maxHeightPx ||
        bounds.width > maxWidthPx + 1 ||
        protrudes
      ) {
        throw new Error(
          locale === 'bn'
            ? 'এক পৃষ্ঠায় স্পষ্টভাবে দেখানোর জন্য তথ্য বেশি। A4-এ কম অংশ বেছে নিন বা আলাদা কপি প্রিন্ট করুন; কোনো তথ্য কাটা হয়নি।'
            : 'Too much content to fit legibly on one page. Select fewer A4 parts or print separate copies; no information was clipped.'
        );
      }
    }
    win.onafterprint = cleanup;
    win.focus();
    win.print();
    cleanupTimer = setTimeout(cleanup, 120000);
  } catch (error) {
    cleanup();
    throw error;
  }
}

export interface PrintableSlipsDocumentProps {
  slips: OrderPrintSlipBundle[];
  layoutMode: 'a4_3part' | 'thermal_4x6';
  visibleParts: boolean[];
  printConfig: PrintTemplateConfig;
  siteSettings: PublicSafeSiteSettingsDTO;
  locale: 'bn' | 'en';
  isSuperAdmin: boolean;
  isVendor: boolean;
  containerRef: React.RefObject<HTMLDivElement | null>;
}

export function PrintableSlipsDocument({
  slips,
  layoutMode,
  visibleParts,
  printConfig,
  siteSettings,
  locale,
  isSuperAdmin,
  isVendor,
  containerRef,
}: PrintableSlipsDocumentProps) {
  const brandName =
    (locale === 'bn' ? siteSettings.brandNameBn : siteSettings.brandNameEn) ||
    siteSettings.brandNameBn ||
    siteSettings.brandNameEn;
  const logoUrl = siteSettings.storefront?.logoUrl;
  const safePart1H = Number.isFinite(printConfig.part1HeightMm) && printConfig.part1HeightMm >= 60 ? printConfig.part1HeightMm : 95;
  const safePart2H = Number.isFinite(printConfig.part2HeightMm) && printConfig.part2HeightMm >= 60 ? printConfig.part2HeightMm : 95;
  const safePart3H = Number.isFinite(printConfig.part3HeightMm) && printConfig.part3HeightMm >= 60 ? printConfig.part3HeightMm : 95;
  const heightScale = Math.min(1, 275 / Math.max(180, safePart1H + safePart2H + safePart3H));

  return (
    <div ref={containerRef} className="print-slips space-y-6 print:space-y-0">
      {slips.map((slip) => {
        const p12 = slip.customerAndCourierPart;
        const address = formatPrintAddress({
          ...p12,
          divisionNameBn: localizedField(p12, 'divisionNameBn', locale),
          districtNameBn: localizedField(p12, 'districtNameBn', locale),
          upazilaNameBn: localizedField(p12, 'upazilaNameBn', locale),
        });
        const p3 = isSuperAdmin ? slip.internalPart3 : null;
        const canShowPart3 = Boolean(isSuperAdmin && p3 && visibleParts[2]);

        if (layoutMode === 'thermal_4x6') {
          return (
            <div
              key={slip.orderNo}
              className="print-thermal-sheet max-w-[101.6mm] mx-auto border-2 border-ink bg-bg text-ink p-4 space-y-3 print:break-after-page"
            >
              <div className="flex items-center justify-between border-b border-border pb-2">
                <div className="flex items-center gap-2">
                  <PrintBrandMark name={brandName} logoUrl={logoUrl} />
                  <div>
                    <p className="text-[10px] font-mono uppercase text-muted">
                      <LocalizedText source={"4x6 THERMAL COURIER STICKER"} area="admin" />{" "}
                    </p>
                    <p className="text-xs font-bold text-ink">
                      <LocalizedText source={"প্রেরক:"} area="admin" />{" "}{brandName} ({siteSettings.supportPhone})
                    </p>
                  </div>
                </div>
                <Badge status="info">{p12.courierProvider.toUpperCase()}</Badge>
              </div>

              <div className="flex items-center justify-between gap-2 py-1">
                <div>
                  <Code128BarcodeSvg value={p12.trackingCode || p12.orderNo} height={40} />
                  {!p12.trackingCode && (
                    <p className="text-[9px]">
                      {locale === 'bn' ? 'অর্ডার বারকোড' : 'Order barcode'}
                    </p>
                  )}
                </div>
                {(() => {
                  const safeQrUrl = resolveSafeQrUrl(p12.trackingUrl);
                  return safeQrUrl ? (
                    <QRCodeSVG
                      value={safeQrUrl}
                      size={56}
                      title={`Tracking QR ${p12.orderNo}`}
                    />
                  ) : null;
                })()}
              </div>

              <div className="p-2 border border-border rounded-[var(--radius-sm)] space-y-1 text-xs">
                <p className="font-bold text-sm text-ink">
                  <LocalizedText source={"প্রাপক:"} area="admin" />{" "}{p12.customerName}
                </p>
                <p className="font-mono font-bold text-ink">
                  <LocalizedText source={"মোবাইল:"} area="admin" />{" "}{p12.customerPhone}
                </p>
                <p className="text-ink">
                  {address}
                </p>
                {p12.courierProvider === 'pathao' && (p12.recipientCity || p12.recipientZone) && (
                  <p className="font-mono text-[10.5px] text-ink">
                    Pathao: {p12.recipientCity || '—'} → {p12.recipientZone || '—'}
                    {p12.recipientArea ? ` → ${p12.recipientArea}` : ''}
                    {p12.totalWeightGrams ? ` · ${(p12.totalWeightGrams / 1000).toFixed(2)}kg` : ''}
                  </p>
                )}
                {p12.courierProvider !== 'pathao' && p12.totalWeightGrams ? (
                  <p className="font-mono text-[10.5px] text-ink">{(p12.totalWeightGrams / 1000).toFixed(2)}kg</p>
                ) : null}
                {p12.specialInstruction && (
                  <p className="text-ink whitespace-pre-wrap"><strong>{locale === 'bn' ? 'নির্দেশনা: ' : 'Instructions: '}</strong>{p12.specialInstruction}</p>
                )}
                {p12.landmark && (
                  <p className="text-muted text-[11px]">
                    <LocalizedText source={"ল্যান্ডমার্ক:"} area="admin" />{" "}{p12.landmark}
                  </p>
                )}
              </div>

              {/* Large COD Box */}
              <div className="p-2.5 border-2 border-ink bg-surface text-center">
                <p className="text-[10px] font-bold uppercase text-muted">
                  <LocalizedText source={"ডেলিভারির সময় প্রদেয় (COD COLLECTABLE)"} area="admin" />{" "}
                </p>
                <p className="text-2xl font-bold font-mono tabular-nums text-ink">
                  {formatPoishaToBdt(p12.codCollectablePoisha, locale)}
                </p>
              </div>

              <div className="text-[10px] font-mono text-muted flex justify-between pt-1 border-t border-border">
                <span><LocalizedText source={"Order:"} area="admin" />{" "}{p12.orderNo}</span>
                <span><LocalizedText source={"CNS:"} area="admin" />{" "}{p12.consignmentId || '—'}</span>
              </div>
            </div>
          );
        }

        // Default: Professional A4 3-Part Portrait Layout (210mm x 297mm)
        return (
          <div
            key={slip.orderNo}
            className="print-a4-sheet w-full max-w-[210mm] min-h-[290mm] mx-auto border border-border bg-bg text-ink p-3 sm:p-4 space-y-2.5 print:border-0 print:p-[5mm] print:space-y-1.5 print:break-after-page"
          >
            {/* PART 1: CUSTOMER INVOICE (গ্রাহক ইনভয়েস — ZERO COST LEAK) */}
            <div
              className="print-slip-part print-customer-part border border-ink/80 rounded-[var(--radius-sm)] p-2.5 space-y-1.5 bg-bg"
              style={{
                minHeight: `${safePart1H * heightScale}mm`,
                display: visibleParts[0] ? undefined : 'none',
              }}
            >
              <div className="flex items-start justify-between border-b border-border pb-1.5 gap-2">
                <div className="flex items-center gap-2">
                  <PrintBrandMark name={brandName} logoUrl={logoUrl} />
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.2 bg-surface border border-border rounded text-ink">
                        <LocalizedText source={"PART 1 ·"} area="admin" />{" "}{localizedField(printConfig, "part1TitleBn", locale)}
                      </span>
                      <span className="text-[9px] font-mono text-muted">
                        <LocalizedText source={"A4 Official Copy"} area="admin" />{" "}
                      </span>
                    </div>
                    <h2 className="text-xs sm:text-sm font-bold text-ink leading-tight mt-0.5">
                      {brandName}
                    </h2>
                    <p className="text-[9.5px] text-muted leading-tight">
                      <LocalizedText source={"হেল্পলাইন:"} area="admin" />{" "}{siteSettings.supportPhone}{" "}
                      <LocalizedText source={"· ইস্যু তারিখ:"} area="admin" />{' '}
                      {new Date(p12.createdAt).toLocaleDateString(locale === 'bn' ? 'bn-BD' : 'en-GB')}
                    </p>
                  </div>
                </div>

                <div className="text-right font-mono tabular-nums space-y-0.5">
                  <p className="text-xs font-bold text-ink bg-surface px-2 py-0.5 border border-border rounded">
                    <LocalizedText source={"ইনভয়েস:"} area="admin" />{" "}{p12.orderNo}
                  </p>
                  <p className="text-[9.5px] text-ink font-semibold">
                    <LocalizedText source={"পেমেন্ট:"} area="admin" />{" "}
                    {p12.paymentMethod.toUpperCase()} ({formatPaymentStatusLabel(p12.paymentStatus, locale)})
                  </p>
                  <p className="text-[9px] text-muted">
                    <LocalizedText source={"কুরিয়ার:"} area="admin" />{" "}
                    {p12.courierProvider.toUpperCase()}
                    {p12.trackingCode ? ` · ${p12.trackingCode}` : ''}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-[10.5px]">
                {/* Customer Address Box */}
                <div className="sm:col-span-4 border border-border rounded-[var(--radius-sm)] p-2 bg-surface/50 space-y-0.5">
                  <p className="text-[9px] font-mono uppercase text-muted font-bold">
                    <LocalizedText source={"গ্রাহকের বিবরণ (BILL & SHIP TO)"} area="admin" />{" "}
                  </p>
                  <p className="font-bold text-ink text-[11px]">{p12.customerName}</p>
                  <p className="font-mono font-bold text-ink text-[10.5px]">
                    <LocalizedText source={"মোবাইল:"} area="admin" />{" "}{p12.customerPhone}
                  </p>
                  <p className="text-ink text-[10px] leading-snug">
                    {address}
                  </p>
                  {(p12.recipientCity || p12.recipientZone) && (
                    <p className="font-mono text-[9px] text-muted">
                      Zone: {p12.recipientCity} → {p12.recipientZone}
                      {p12.totalWeightGrams ? ` · ${(p12.totalWeightGrams / 1000).toFixed(2)}kg` : ''}
                    </p>
                  )}
                  {p12.specialInstruction && (
                    <p className="text-ink whitespace-pre-wrap"><strong>{locale === 'bn' ? 'নির্দেশনা: ' : 'Instructions: '}</strong>{p12.specialInstruction}</p>
                  )}
                  {p12.landmark && (
                    <p className="text-muted text-[9.5px]">
                      <LocalizedText source={"ল্যান্ডমার্ক:"} area="admin" />{" "}{p12.landmark}
                    </p>
                  )}
                </div>

                {/* Customer Itemized Table */}
                <div className="sm:col-span-8 flex flex-col justify-between">
                  <table className="w-full text-left border-collapse text-[9.5px] tabular-nums">
                    <thead>
                      <tr className="border-b border-border bg-surface text-ink font-bold">
                        <th className="py-1 px-1.5">#</th>
                        <th className="py-1 px-1.5"><LocalizedText source={"পণ্যের বিবরণ ও ভ্যারিয়েন্ট (Public SKU)"} area="admin" /></th>
                        <th className="py-1 px-1.5 text-center"><LocalizedText source={"পরিমাণ"} area="admin" /></th>
                        <th className="py-1 px-1.5 text-right"><LocalizedText source={"একক মূল্য"} area="admin" /></th>
                        <th className="py-1 px-1.5 text-right"><LocalizedText source={"মোট মূল্য"} area="admin" /></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {p12.items.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-2 px-1.5 text-center text-muted">
                            {locale === 'bn'
                              ? 'এই অর্ডারে কোনো পণ্যের লাইন পাওয়া যায়নি।'
                              : 'No item lines recorded for this order.'}
                          </td>
                        </tr>
                      ) : (
                        p12.items.map((item, idx) => (
                          <tr key={idx}>
                            <td className="py-1 px-1.5 font-mono text-muted">{idx + 1}</td>
                            <td className="py-1 px-1.5">
                              <div className="flex items-center gap-1.5">
                                <PrintItemThumb
                                  src={item.imageUrl}
                                  alt={localizedField(item, 'productNameBn', locale)}
                                />
                                <div className="leading-tight">
                                  <span className="font-semibold text-ink">
                                    {localizedField(item, "productNameBn", locale)}
                                  </span>{' '}
                                  <span className="text-muted text-[9px]">
                                    ({localizedField(item, "variantTitleBn", locale)})
                                  </span>
                                  <div className="font-mono text-[8.5px] text-muted">
                                    <LocalizedText source={"SKU:"} area="admin" />{" "}{item.publicSku}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="py-1 px-1.5 text-center font-mono font-bold">
                              {formatLocaleNumber(item.quantity, locale)}
                            </td>
                            <td className="py-1 px-1.5 text-right font-mono">
                              {formatPoishaToBdt(item.unitSalePricePoisha, locale)}
                            </td>
                            <td className="py-1 px-1.5 text-right font-mono font-bold text-ink">
                              {formatPoishaToBdt(item.lineSubtotalPoisha, locale)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>

                  {/* Customer Bill Breakdown Strip */}
                  <div className="mt-1.5 pt-1 border-t border-border flex flex-wrap items-center justify-between gap-1 text-[9.5px]">
                    <span className="text-muted text-[9px] max-w-[52%] leading-tight">
                      * {localizedField(printConfig, "footerNoteBn", locale)}
                    </span>
                    <div className="font-mono tabular-nums flex flex-wrap items-center gap-2 bg-surface px-2 py-1 rounded border border-border">
                      <span>
                        <LocalizedText source={"সাবটোটাল:"} area="admin" />{' '}
                        <strong>{formatPoishaToBdt(p12.subtotalPoisha, locale)}</strong>
                      </span>
                      {p12.discountPoisha > 0 && (
                        <span>
                          <LocalizedText source={"ছাড়: -"} area="admin" />{" "}{formatPoishaToBdt(p12.discountPoisha, locale)}
                        </span>
                      )}
                      <span>
                        <LocalizedText source={"ডেলিভারি:"} area="admin" />{' '}
                        {formatPoishaToBdt(p12.deliveryChargePoisha, locale)}
                      </span>
                      <span>
                        {locale === 'bn' ? 'সর্বমোট:' : 'Total:'}{' '}
                        <strong>{formatPoishaToBdt(p12.totalPayablePoisha, locale)}</strong>
                      </span>
                      {p12.advancePaidPoisha > 0 && (
                        <span>
                          <LocalizedText source={"অগ্রিম: -"} area="admin" />{" "}{formatPoishaToBdt(p12.advancePaidPoisha, locale)}
                        </span>
                      )}
                      <span className="font-bold text-ink border-l border-border pl-2">
                        <LocalizedText source={"ডেলিভারিতে প্রদেয় (COD):"} area="admin" />{' '}
                        {formatPoishaToBdt(p12.codCollectablePoisha, locale)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* CUT LINE 1 */}
            <div
              style={{
                display: visibleParts[0] && visibleParts[1] ? undefined : 'none',
              }}
              className="flex items-center gap-2 text-[8.5px] font-mono text-muted py-0"
            >
              <Scissors className="w-3 h-3 shrink-0" aria-hidden="true" />
              <div className="flex-1 border-t border-dashed border-ink" />
              <span><LocalizedText source={"✂ CUT HERE (PART 1 CUSTOMER COPY / PART 2 COURIER BOX LABEL)"} area="admin" /></span>
              <div className="flex-1 border-t border-dashed border-ink" />
            </div>

            {/* PART 2: COURIER BOX STICKER (কুরিয়ার বক্স স্টিকার) */}
            <div
              className="print-slip-part print-courier-part border border-ink/80 rounded-[var(--radius-sm)] p-2.5 space-y-1.5 bg-bg"
              style={{
                minHeight: `${safePart2H * heightScale}mm`,
                display: visibleParts[1] ? undefined : 'none',
              }}
            >
              <div className="flex items-center justify-between border-b border-border pb-1">
                <div className="flex flex-wrap items-center gap-2">
                  <PrintBrandMark name={brandName} logoUrl={logoUrl} compact />
                  <span className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.2 bg-surface border border-border rounded text-ink">
                    <LocalizedText source={"PART 2 ·"} area="admin" />{" "}{localizedField(printConfig, "part2TitleBn", locale)}
                  </span>
                  <span className="text-[10px] font-bold text-ink">
                    <LocalizedText source={"প্রেরক:"} area="admin" />{" "}{brandName}{" "}
                    <LocalizedText source={"(হেল্পলাইন:"} area="admin" />{' '}{siteSettings.supportPhone})
                  </span>
                </div>
                <div className="text-right font-mono text-[10px] tabular-nums">
                  <span className="font-bold uppercase px-1.5 py-0.5 bg-ink text-bg rounded">
                    {p12.courierProvider}
                  </span>{' '}
                  · <span className="font-bold">{p12.consignmentId || '—'}</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                <div className="sm:col-span-5 text-[10.5px] space-y-0.5 border-r border-border pr-2">
                  <p className="text-[8.5px] font-mono uppercase text-muted font-bold">
                    <LocalizedText source={"ডেলিভারি ঠিকানা (DELIVER TO)"} area="admin" />{" "}
                  </p>
                  <p className="font-bold text-ink text-xs">
                    <LocalizedText source={"প্রাপক:"} area="admin" />{" "}{p12.customerName}
                  </p>
                  <p className="font-mono font-bold text-ink text-[11px]">
                    <LocalizedText source={"ফোন:"} area="admin" />{" "}{p12.customerPhone}
                  </p>
                  <p className="text-ink text-[10px] leading-snug font-medium">
                    {address}
                  </p>
                  {p12.courierProvider === 'pathao' && (p12.recipientCity || p12.recipientZone) && (
                    <p className="font-mono text-[9px] text-ink">
                      Pathao: {p12.recipientCity} → {p12.recipientZone}
                      {p12.totalWeightGrams ? ` · ${(p12.totalWeightGrams / 1000).toFixed(2)}kg` : ''}
                    </p>
                  )}
                  {p12.courierProvider !== 'pathao' && p12.totalWeightGrams ? (
                    <p className="font-mono text-[9px] text-ink">{(p12.totalWeightGrams / 1000).toFixed(2)}kg</p>
                  ) : null}
                  {p12.senderAddressBn && (
                    <p className="text-muted text-[8.5px]">
                      {locale === 'bn' ? 'প্রেরক ঠিকানা:' : 'Sender address:'} {p12.senderAddressBn}{' '}
                      {p12.senderPostCode ? `(${p12.senderPostCode})` : ''}
                    </p>
                  )}
                  {p12.specialInstruction && (
                    <p className="text-ink whitespace-pre-wrap"><strong>{locale === 'bn' ? 'নির্দেশনা: ' : 'Instructions: '}</strong>{p12.specialInstruction}</p>
                  )}
                  {p12.landmark && (
                    <p className="text-muted text-[9.5px]">
                      <LocalizedText source={"ল্যান্ডমার্ক:"} area="admin" />{" "}{p12.landmark}
                    </p>
                  )}
                </div>

                <div className="sm:col-span-4 flex items-center justify-center gap-2.5 py-0.5">
                  <div className="text-center">
                    <Code128BarcodeSvg value={p12.trackingCode || p12.orderNo} height={34} />
                    {!p12.trackingCode && (
                      <p className="text-[9px] text-muted">
                        {locale === 'bn' ? 'অর্ডার বারকোড' : 'Order barcode'}
                      </p>
                    )}
                  </div>
                  {(() => {
                    const safeQrUrl = resolveSafeQrUrl(p12.trackingUrl);
                    return safeQrUrl ? (
                      <QRCodeSVG
                        value={safeQrUrl}
                        size={46}
                        title={`Tracking QR ${p12.orderNo}`}
                      />
                    ) : null;
                  })()}
                </div>

                <div className="sm:col-span-3 border-2 border-ink bg-surface p-1.5 text-center rounded-[var(--radius-sm)]">
                  <p className="text-[8.5px] font-bold uppercase text-muted">
                    <LocalizedText source={"ডেলিভারির সময় প্রদেয় (COD)"} area="admin" />{" "}
                  </p>
                  <p className="text-base sm:text-lg font-bold font-mono tabular-nums text-ink leading-tight">
                    {formatPoishaToBdt(p12.codCollectablePoisha, locale)}
                  </p>
                  <p className="text-[8.5px] font-mono text-muted">
                    <LocalizedText source={"Order:"} area="admin" />{" "}{p12.orderNo}{" "}
                    <LocalizedText source={"· পিস:"} area="admin" />{' '}
                    {p12.items.reduce((acc, i) => acc + i.quantity, 0)}
                    <LocalizedText source={"টি"} area="admin" />{" "}
                  </p>
                </div>
              </div>
            </div>

            {/* CUT LINE 2 & PART 3: STRICTLY SUPER ADMIN ONLY */}
            {isSuperAdmin && p3 && (
              <>
            <div
              style={{
                display:
                  (visibleParts[0] || visibleParts[1]) && canShowPart3
                    ? undefined
                    : 'none',
              }}
              className="flex items-center gap-2 text-[8.5px] font-mono text-muted py-0"
            >
              <Scissors className="w-3 h-3 shrink-0" aria-hidden="true" />
              <div className="flex-1 border-t border-dashed border-ink" />
              <span>
                <LocalizedText source={"✂ CUT HERE — PART 3 ADMIN, ACCOUNTS & WAREHOUSE MASTER RECORD (অ্যাডমিন ও হিসাব সংরক্ষণ কপি)"} area="admin" />{" "}
              </span>
              <div className="flex-1 border-t border-dashed border-ink" />
            </div>

            {/* PART 3: ADMIN, ACCOUNTS & WAREHOUSE MASTER COPY */}
            <div
              className="print-slip-part print-internal-part border-2 border-ink rounded-[var(--radius-sm)] p-2.5 bg-surface/60 space-y-2"
              style={{
                minHeight: `${safePart3H * heightScale}mm`,
                display: visibleParts[2] ? undefined : 'none',
              }}
            >
              {/* Part 3 Header & Operational Telemetry Strip */}
              <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-border pb-1.5">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <PrintBrandMark name={brandName} logoUrl={logoUrl} compact />
                    <span className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.2 bg-ink text-bg rounded">
                      <LocalizedText source={"PART 3 ·"} area="admin" />{" "}{localizedField(printConfig, "part3TitleBn", locale)}
                    </span>
                    <span className="text-[9.5px] font-mono font-bold text-ink">
                      <LocalizedText source={"অর্ডার:"} area="admin" />{" "}{p3.orderNo}
                    </span>
                    <span className="text-[9px] font-mono text-muted">
                      <LocalizedText source={"· এসক্রো রুল:"} area="admin" />{" "}{localizedField(p3, "estimatedMaturityDaysLabelBn", locale)}
                    </span>
                  </div>
                  <p className="text-[9px] text-muted mt-0.5 font-mono">
                    <LocalizedText source={"গ্রাহক:"} area="admin" />{" "}{p3.customerName ?? p12.customerName} (
                    {p3.customerPhone ?? p12.customerPhone}<LocalizedText source={") · সোর্স:"} area="admin" />{' '}
                    {(p3.orderSource ?? 'storefront').toUpperCase()}{" "}
                    <LocalizedText source={"· কল স্ট্যাটাস:"} area="admin" />{' '}
                    {formatCallStatusLabel(p3.callStatus, locale)}{" "}
                    <LocalizedText source={"(চেষ্টা:"} area="admin" />{' '}
                    {p3.callAttempts == null ? '—' : formatLocaleNumber(p3.callAttempts, locale)}
                    <LocalizedText source={") · ঝুঁকি:"} area="admin" />{' '}
                    {formatFraudRiskLabel(p3.fraudRiskTierBn, locale)}{" "}
                    <LocalizedText source={"(স্কোর:"} area="admin" />{' '}
                    {p3.addressQualityScore == null ? '—' : formatLocaleNumber(p3.addressQualityScore, locale)}%)
                    {p3.postCode ? ` · ${locale === 'bn' ? 'পোস্টকোড' : 'Post code'}: ${p3.postCode}` : ''}
                    {p3.recipientCity ? ` · ${p3.recipientCity}→${p3.recipientZone}` : ''}
                    {p3.totalWeightGrams ? ` · ${(p3.totalWeightGrams / 1000).toFixed(2)}kg` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 font-mono text-[9px]">
                  <span className="px-1.5 py-0.5 rounded border border-border bg-bg text-ink font-bold">
                    <LocalizedText source={"প্রিন্ট:"} area="admin" />{" "}{formatLocaleNumber(p3.printCount, locale)}{" "}
                    <LocalizedText source={"বার"} area="admin" />{" "}
                  </span>
                  {p3.isReprintWarning && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-warning bg-bg text-warning font-bold">
                      <AlertTriangle className="w-2.5 h-2.5" aria-hidden="true" />
                      <span><LocalizedText source={"ডুপ্লিকেট প্রিন্ট সতর্কতা"} area="admin" /></span>
                    </span>
                  )}
                </div>
              </div>

              {/* Exhaustive Line-Item Product, Supplier & Financial Breakdown Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[8.5px] leading-tight tabular-nums">
                  <thead>
                    <tr className="border-b border-ink/40 bg-bg text-ink font-bold">
                      <th className="py-1 px-1">#</th>
                      <th className="py-1 px-1"><LocalizedText source={"সাপ্লায়ার ও লট (Supplier & Lot)"} area="admin" /></th>
                      <th className="py-1 px-1">
                        <LocalizedText source={"পণ্য, ভ্যারিয়েন্ট, Public ও Internal SKU (Bin)"} area="admin" />{" "}
                      </th>
                      <th className="py-1 px-1 text-center"><LocalizedText source={"পরিমাণ"} area="admin" /></th>
                      {(isSuperAdmin || isVendor) && (
                        <>
                          <th className="py-1 px-1 text-right"><LocalizedText source={"একক কেনা (Cost)"} area="admin" />{" "}</th>
                          <th className="py-1 px-1 text-right"><LocalizedText source={"সাপ্লায়ার লাভ (Profit)"} area="admin" />{" "}</th>
                          <th className="py-1 px-1 text-right"><LocalizedText source={"সাপ্লায়ার প্রদেয় (Payable)"} area="admin" />{" "}</th>
                        </>
                      )}
                      {isSuperAdmin && (
                        <>
                          <th className="py-1 px-1 text-right"><LocalizedText source={"কমিশন ও গ্রস মার্জিন"} area="admin" />{" "}</th>
                          <th className="py-1 px-1 text-right"><LocalizedText source={"প্রোমো ছাড় ও নিট মার্জিন"} area="admin" />{" "}</th>
                        </>
                      )}
                      <th className="py-1 px-1 text-right"><LocalizedText source={"খুচরা বিক্রয় (Sale)"} area="admin" /></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-bg/70">
                    {p3.lines.map((line, idx) => (
                      <tr key={idx}>
                        <td className="py-1 px-1 font-mono text-muted">{line.lineNo ?? idx + 1}</td>
                        <td className="py-1 px-1">
                          <div className="font-bold text-ink">
                            {line.vendorBusinessName} ({line.vendorCode})
                          </div>
                          <div className="font-mono text-[8px] text-muted">
                            {line.consignmentLotRef || '—'}
                            {line.vendorContactPhone ? ` · ${line.vendorContactPhone}` : ''}
                            {line.vendorPayoutMethodBn ? ` · ${line.vendorPayoutMethodBn}` : ''}
                          </div>
                        </td>
                        <td className="py-1 px-1">
                          <div className="font-semibold text-ink">
                            {localizedField(line, "productNameBn", locale)}{' '}
                            <span className="text-muted font-normal">
                              ({localizedField(line, "variantTitleBn", locale)})
                            </span>
                          </div>
                          <div className="font-mono text-[8px] text-muted">
                            <LocalizedText source={"Public:"} area="admin" />{" "}
                            <strong className="text-ink">{line.publicSku}</strong>{" "}
                            <LocalizedText source={"· Vendor SKU:"} area="admin" />{' '}
                            <strong className="text-ink">{line.internalVendorSku}</strong> ·{' '}
                            {line.warehouseBinCode || '—'} · {line.weightGrams ?? '—'}
                            <LocalizedText source={"g"} area="admin" />{" "}
                          </div>
                        </td>
                        <td className="py-1 px-1 text-center font-mono font-bold text-ink">
                          {formatLocaleNumber(line.quantity, locale)}<LocalizedText source={"টি"} area="admin" />{" "}
                        </td>
                        {(isSuperAdmin || isVendor) && (
                          <>
                            <td className="py-1 px-1 text-right font-mono">
                              <div>{formatPoishaToBdt(line.snapSupplierCostPoisha ?? 0, locale)}</div>
                              <div className="text-[7.5px] text-muted">
                                <LocalizedText source={"মোট:"} area="admin" />{' '}
                                {formatPoishaToBdt(
                                  line.lineSupplierCostTotalPoisha ??
                                    (line.snapSupplierCostPoisha ?? 0) * line.quantity,
                                  locale
                                )}
                              </div>
                            </td>
                            <td className="py-1 px-1 text-right font-mono">
                              <div>+{formatPoishaToBdt(line.snapSupplierProfitPoisha ?? 0, locale)}</div>
                              <div className="text-[7.5px] text-muted">
                                <LocalizedText source={"মোট:"} area="admin" />{' '}
                                {formatPoishaToBdt(line.lineSupplierProfitTotalPoisha ?? 0, locale)}
                              </div>
                            </td>
                            <td className="py-1 px-1 text-right font-mono font-bold text-ink">
                              <div>
                                {formatPoishaToBdt(
                                  line.lineSupplierPayableTotalPoisha ??
                                    (line.snapSupplierPayablePoisha ?? 0) * line.quantity,
                                  locale
                                )}
                              </div>
                              <div className="text-[7.5px] font-normal text-muted">
                                <LocalizedText source={"একক:"} area="admin" />{' '}
                                {formatPoishaToBdt(line.snapSupplierPayablePoisha ?? 0, locale)}
                              </div>
                            </td>
                          </>
                        )}
                        {isSuperAdmin && (
                          <>
                            <td className="py-1 px-1 text-right font-mono">
                              <div className="font-semibold text-ink">
                                {formatPoishaToBdt(
                                  line.linePlatformMarginTotalPoisha ??
                                    (line.snapPlatformMarginPoisha ?? 0) * line.quantity,
                                  locale
                                )}
                              </div>
                              <div className="text-[7.5px] text-muted">
                                {((line.commissionBp ?? 0) / 100).toFixed(1)}
                                <LocalizedText source={"% (একক:"} area="admin" />{' '}
                                {formatPoishaToBdt(line.snapPlatformMarginPoisha ?? 0, locale)})
                              </div>
                            </td>
                            <td className="py-1 px-1 text-right font-mono">
                              <div className="font-bold text-success">
                                {formatPoishaToBdt(
                                  line.lineNetPlatformMarginPoisha ??
                                    (line.snapPlatformMarginPoisha ?? 0) * line.quantity,
                                  locale
                                )}
                              </div>
                              <div className="text-[7.5px] text-muted">
                                <LocalizedText source={"ছাড়: -"} area="admin" />{" "}
                                {formatPoishaToBdt(line.allocatedPromoDiscountPoisha ?? 0, locale)}
                              </div>
                            </td>
                          </>
                        )}
                        <td className="py-1 px-1 text-right font-mono font-bold text-ink">
                          <div>{formatPoishaToBdt(line.lineSaleSubtotalPoisha ?? 0, locale)}</div>
                          <div className="text-[7.5px] font-normal text-muted">
                            <LocalizedText source={"একক:"} area="admin" />{' '}
                            {formatPoishaToBdt(line.unitSalePricePoisha ?? 0, locale)}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Super Admin Complete Financial & Supplier Reconciliation Matrix */}
              {isSuperAdmin && p3.accountingSummary && (
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1 text-[8.5px] font-mono tabular-nums">
                  {/* Left: Per-Vendor Escrow Payable Breakdown */}
                  <div className="sm:col-span-5 border border-border rounded-[var(--radius-sm)] p-1.5 bg-bg space-y-1">
                    <p className="font-bold text-ink uppercase text-[8px] border-b border-border pb-0.5">
                      <LocalizedText source={"সাপ্লায়ার-ভিত্তিক প্রদেয় ও পেআউট বিভাজন (SUPPLIER ESCROW SPLIT)"} area="admin" />{" "}
                    </p>
                    {p3.accountingSummary.vendorSplitBreakdown.map((vs) => (
                      <div
                        key={vs.vendorCode}
                        className="flex items-center justify-between gap-1 border-b border-border/60 last:border-0 pb-0.5"
                      >
                        <div className="leading-tight">
                          <span className="font-bold text-ink">
                            {vs.vendorCode} · {localizedField(vs, "vendorNameBn", locale)}
                          </span>
                          <div className="text-[7.5px] text-muted">
                            {localizedField(vs, "payoutMethodBn", locale)} ({vs.payoutAccountNo}) ·{' '}
                            {vs.totalUnits}{" "}<LocalizedText source={"পিস"} area="admin" />{" "}
                          </div>
                        </div>
                        <div className="text-right leading-tight">
                          <span className="font-bold text-ink">
                            <LocalizedText source={"প্রদেয়:"} area="admin" />{' '}
                            {formatPoishaToBdt(vs.supplierPayablePoisha, locale)}
                          </span>
                          <div className="text-[7.5px] text-muted">
                            <LocalizedText source={"কেনা:"} area="admin" />{' '}
                            {formatPoishaToBdt(vs.supplierCostPoisha, locale)}{' '}
                            <LocalizedText source={"| লাভ:"} area="admin" />{' '}
                            {formatPoishaToBdt(vs.supplierProfitPoisha, locale)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Right: Order-Level P&L, Delivery, bKash & Net Profit Ledger */}
                  <div className="sm:col-span-7 border border-border rounded-[var(--radius-sm)] p-1.5 bg-bg">
                    <p className="font-bold text-ink uppercase text-[8px] border-b border-border pb-0.5 mb-1">
                      <LocalizedText source={"পূর্ণাঙ্গ অর্ডার হিসাব-নিকাশ ও নিট প্ল্যাটফর্ম লাভ (ORDER P&L & LEDGER SUMMARY)"} area="admin" />{" "}
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-0.5 leading-snug">
                      <div className="flex justify-between">
                        <span className="text-muted"><LocalizedText source={"পণ্যের মোট বিক্রয়:"} area="admin" /></span>
                        <span className="font-bold text-ink">
                          {formatPoishaToBdt(p3.accountingSummary.grossMerchandiseSubtotalPoisha, locale)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted">
                          <LocalizedText source={"প্রোমো ছাড় ("} area="admin" />{p3.accountingSummary.promoCode ?? 'N/A'}):
                        </span>
                        <span className="text-danger">
                          -{formatPoishaToBdt(p3.accountingSummary.promoDiscountPoisha, locale)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted"><LocalizedText source={"ডেলিভারি (গ্রাহক/আনুমানিক):"} area="admin" /></span>
                        <span>
                          {formatPoishaToBdt(p3.accountingSummary.customerDeliveryChargePoisha, locale)} /{' '}
                          {formatPoishaToBdt(p3.accountingSummary.estimatedActualCourierCostPoisha, locale)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted"><LocalizedText source={"মোট সাপ্লায়ার কেনা দাম:"} area="admin" /></span>
                        <span>{formatPoishaToBdt(p3.accountingSummary.totalSupplierCostPoisha, locale)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted"><LocalizedText source={"মোট সাপ্লায়ার লাভ:"} area="admin" /></span>
                        <span>+{formatPoishaToBdt(p3.accountingSummary.totalSupplierProfitPoisha, locale)}</span>
                      </div>
                      <div className="flex justify-between font-bold text-ink">
                        <span><LocalizedText source={"সাপ্লায়ার প্রদেয় (Escrow):"} area="admin" /></span>
                        <span>{formatPoishaToBdt(p3.accountingSummary.totalSupplierPayableEscrowPoisha, locale)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted">
                          <LocalizedText source={"অগ্রিম ("} area="admin" />{p3.manualPaymentTrxId ?? 'COD'}):
                        </span>
                        <span>{formatPoishaToBdt(p3.accountingSummary.advancePaidPoisha, locale)}</span>
                      </div>
                      <div className="flex justify-between font-bold text-ink">
                        <span><LocalizedText source={"কুরিয়ার সিওডি প্রাপ্য:"} area="admin" /></span>
                        <span>{formatPoishaToBdt(p3.accountingSummary.codCollectablePoisha, locale)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted"><LocalizedText source={"প্যাকিং ও ভ্যাট (৫%):"} area="admin" /></span>
                        <span>
                          -{formatPoishaToBdt(
                            p3.accountingSummary.packagingMaterialCostPoisha +
                              p3.accountingSummary.estimatedVatOnMarginPoisha,
                            locale
                          )}
                        </span>
                      </div>
                    </div>
                    <div className="mt-1 pt-1 border-t border-border flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[8px] text-muted">
                        <LocalizedText source={"হিসাব সূত্র: গ্রস মার্জিন ("} area="admin" />{" "}
                        {formatPoishaToBdt(p3.accountingSummary.grossPlatformMarginPoisha, locale)}
                        <LocalizedText source={") - ছাড় - ডেলিভারি ভর্তুকি - প্যাকিং - ৫% ভ্যাট"} area="admin" />{" "}
                      </span>
                      <span className="text-[9.5px] font-bold text-success bg-surface px-2 py-0.5 rounded border border-border">
                        <LocalizedText source={"আনুমানিক নিট প্ল্যাটফর্ম লাভ (Estimated Net Profit):"} area="admin" />{' '}
                        {formatPoishaToBdt(p3.accountingSummary.netPlatformRetainedProfitPoisha, locale)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Warehouse QC Checklist, Staff Notes & 3-Role Signature Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1 border-t border-border text-[8.5px] items-end">
                <div className="sm:col-span-7 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                    {printConfig.checklistItemsBn.filter((chk) => chk.trim()).map((chk, idx) => (
                      <span key={idx} className="inline-flex items-center gap-1 text-ink font-medium">
                        <CheckSquare className="w-2.5 h-2.5 text-ink shrink-0" aria-hidden="true" />
                        <span>{chk}</span>
                      </span>
                    ))}
                  </div>
                  {p3.internalStaffNote && (
                    <p className="font-mono text-[8px] text-ink bg-bg px-1.5 py-0.5 rounded border border-border">
                      <LocalizedText source={"স্টাফ নোট:"} area="admin" />{" "}{p3.internalStaffNote}
                    </p>
                  )}
                </div>

                <div className="sm:col-span-5 grid grid-cols-3 gap-1.5 text-center font-mono text-[8px] pt-2">
                  <div className="border-t border-ink pt-0.5 text-muted">
                    <LocalizedText source={"প্যাকিং অফিসার"} area="admin" />{" "}
                  </div>
                  <div className="border-t border-ink pt-0.5 text-muted">
                    <LocalizedText source={"কিউসি যাচাইকারী"} area="admin" />{" "}
                  </div>
                  <div className="border-t border-ink pt-0.5 text-muted">
                    <LocalizedText source={"অ্যাডমিন / হিসাব রক্ষণ"} area="admin" />{" "}
                  </div>
                </div>
              </div>
            </div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

export interface PrintEnginePanelProps {
  locale: 'bn' | 'en';
  isSuperAdmin: boolean;
  isVendor: boolean;
  availableOrderNos: string[];
  initialSelectedOrderNos?: string[];
  initialPrintConfig: PrintTemplateConfig;
  initialPrintDesign?: PdfDesignConfigDTO;
  initialCourierConfigs?: CourierConfigUI[];
  initialPackagingRecords?: PackagingRecordUI[];
  siteSettings: PublicSafeSiteSettingsDTO;
  onRefreshWorkspace: () => Promise<void>;
  /** Starting tab; the app leaves this out and lands on the queue. */
  initialSubTab?: PrintSubTab;
}

export function getDhakaOrderDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export type PrintSubTab = 'queue' | 'templates' | 'history';
type PrintSortOption = 'newest' | 'oldest' | 'cod_desc' | 'district' | 'order_no';

function getSlipPrintCount(slip: OrderPrintSlipBundle): number {
  return slip.printCount ?? slip.internalPart3?.printCount ?? 0;
}

function getSlipReprintWarning(slip: OrderPrintSlipBundle): boolean {
  return slip.isReprintWarning ?? slip.internalPart3?.isReprintWarning ?? false;
}

function formatAuditTimestamp(iso: string | null | undefined, locale: 'bn' | 'en'): string {
  if (!iso) return locale === 'bn' ? 'সময় অজানা' : 'Time not recorded';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString(locale === 'bn' ? 'bn-BD' : 'en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatPrintEventLabel(actionCode: string, locale: 'bn' | 'en'): string {
  const bn = locale === 'bn';
  switch (actionCode) {
    case 'ORDER_SLIP_REPRINTED':
      return bn ? 'পুনরায় প্রিন্ট অনুরোধ' : 'Reprint requested';
    case 'ORDER_SLIP_PRINTED':
      return bn ? 'প্রিন্ট অনুরোধ' : 'Print requested';
    case 'PRINT_CUSTOMER':
      return bn ? 'গ্রাহক কপি' : 'Customer copy';
    case 'PRINT_PACKAGING':
      return bn ? 'প্যাকিং কপি' : 'Packaging copy';
    case 'PRINT_FINANCE':
      return bn ? 'আর্থিক কপি' : 'Finance copy';
    default:
      return actionCode;
  }
}

export function PrintEnginePanel({
  locale,
  isSuperAdmin,
  isVendor,
  availableOrderNos,
  initialSelectedOrderNos,
  initialPrintConfig,
  initialPrintDesign,
  initialCourierConfigs,
  initialPackagingRecords,
  siteSettings,
  onRefreshWorkspace,
  initialSubTab,
}: PrintEnginePanelProps) {
  const bn = locale === 'bn';
  const idPrefix = React.useId();

  // Navigation & Sub-Tabs
  const [activeSubTab, setActiveSubTab] = React.useState<PrintSubTab>(initialSubTab ?? 'queue');

  // Print Queue Controls
  const [selectedOrderNos, setSelectedOrderNos] =
    React.useState<string[]>(initialSelectedOrderNos?.length ? initialSelectedOrderNos : availableOrderNos);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [visibleParts, setVisibleParts] = React.useState<boolean[]>([
    true,
    true,
    isSuperAdmin,
  ]);
  const [orderDate, setOrderDate] = React.useState('');
  const [courierFilter, setCourierFilter] = React.useState<string>('ALL');
  const [sortOption, setSortOption] = React.useState<PrintSortOption>('newest');
  const [layoutMode, setLayoutMode] = React.useState<'a4_3part' | 'thermal_4x6'>(
    initialPrintConfig.defaultMode
  );

  // Print Slips & Config State
  const [printConfig, setPrintConfig] =
    React.useState<PrintTemplateConfig>(initialPrintConfig);
  const [heightDrafts, setHeightDrafts] = React.useState<{
    part1HeightMm: string;
    part2HeightMm: string;
    part3HeightMm: string;
  }>({
    part1HeightMm: String(initialPrintConfig.part1HeightMm),
    part2HeightMm: String(initialPrintConfig.part2HeightMm),
    part3HeightMm: String(initialPrintConfig.part3HeightMm),
  });
  const [savingConfig, setSavingConfig] = React.useState(false);
  // Two-page PDF design + courier configuration (super admin only).
  const [pdfDesign, setPdfDesign] = React.useState<PdfDesignConfigUI>(() =>
    toDesignUI(initialPrintDesign),
  );
  const [savingDesign, setSavingDesign] = React.useState(false);
  const [courierConfigs, setCourierConfigs] = React.useState<CourierConfigUI[]>(
    initialCourierConfigs ?? [],
  );
  const [courierProvider, setCourierProvider] = React.useState<string>('steadfast');
  const [savingCourier, setSavingCourier] = React.useState(false);
  const [reprintReason, setReprintReason] = React.useState('');
  const [downloadingPdf, setDownloadingPdf] = React.useState(false);
  const [historyOrder, setHistoryOrder] = React.useState('');
  const [historyEntries, setHistoryEntries] = React.useState<Array<{ snapshotId: string; version: number; copyType: string; fileName: string; createdAt: string; createdByUsername: string }>>([]);
  const [historyCursor, setHistoryCursor] = React.useState<{ before: string; beforeId: string } | null>(null);
  const [historyLoadedOrder, setHistoryLoadedOrder] = React.useState('');
  const [historyLoading, setHistoryLoading] = React.useState(false);
  const [historyError, setHistoryError] = React.useState('');
  const [historySearched, setHistorySearched] = React.useState(false);

  const [pdfFiles, setPdfFiles] = React.useState<Array<{ orderNo: string; name: string; url: string }>>([]);
  const pdfUrls = React.useRef<string[]>([]);
  React.useEffect(() => () => { pdfUrls.current.forEach((url) => URL.revokeObjectURL(url)); }, []);
  const [pdfFailures, setPdfFailures] = React.useState<ExportFailure[]>([]);
  const [pdfProgress, setPdfProgress] = React.useState<
    Array<{ orderNo: string; status: 'queued' | 'rendering' | 'done' | 'failed'; error?: string }>
  >([]);
  const [packagingDrafts, setPackagingDrafts] = React.useState<Record<string, PackagingRecordUI>>({});
  const [savingPackaging, setSavingPackaging] = React.useState(false);
  const [slips, setSlips] = React.useState<OrderPrintSlipBundle[]>([]);
  const [loadingSlips, setLoadingSlips] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const printableRef = React.useRef<HTMLDivElement>(null);
  const requestId = React.useRef(0);
  const orderKey = JSON.stringify(availableOrderNos);

  React.useEffect(() => {
    setPrintConfig(initialPrintConfig);
    setHeightDrafts({
      part1HeightMm: String(initialPrintConfig.part1HeightMm),
      part2HeightMm: String(initialPrintConfig.part2HeightMm),
      part3HeightMm: String(initialPrintConfig.part3HeightMm),
    });
  }, [initialPrintConfig]);

  React.useEffect(() => {
    if (!isSuperAdmin) {
      setVisibleParts((parts) => (parts[2] ? [parts[0], parts[1], false] : parts));
      setActiveSubTab((tab) => (tab === 'templates' ? 'queue' : tab));
    }
  }, [isSuperAdmin]);

  const bnRef = React.useRef(bn);
  React.useEffect(() => {
    bnRef.current = bn;
  }, [bn]);

  const fetchSlipBatches = async (orders: string[], isBn: boolean) => {
    const result: OrderPrintSlipBundle[] = [];
    for (let i = 0; i < orders.length; i += 100) {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operation: 'generate_print_slips', orderNos: orders.slice(i, i + 100) }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error((!isBn && data.errorEn) || data.errorBn || (isBn ? 'প্রিভিউ লোড করা যায়নি।' : 'Could not load preview.'));
      result.push(...(data.slips || []));
    }
    return result;
  };

  React.useEffect(() => {
    const orders = JSON.parse(orderKey) as string[];
    setSelectedOrderNos((previous) => {
      const available = new Set(orders);
      const kept = previous.filter((order) => available.has(order));
      return kept.length > 0 ? kept : orders;
    });
    if (!orders.length) {
      setSlips([]);
      setLoadingSlips(false);
      return;
    }
    const id = ++requestId.current;
    setLoadingSlips(true);
    fetchSlipBatches(orders, bnRef.current)
      .then((result) => { if (id === requestId.current) setSlips(result); })
      .catch((error) => {
        if (id === requestId.current) {
          const isBn = bnRef.current;
          setSlips([]);
          setFeedback({
            type: 'error',
            message:
              error instanceof Error
                ? error.message
                : isBn
                ? 'প্রিভিউ লোড করা যায়নি।'
                : 'Could not load preview.',
          });
        }
      })
      .finally(() => {
        if (id === requestId.current) setLoadingSlips(false);
      });
    return () => {
      requestId.current++;
    };
  }, [orderKey]);

  const loadSlips = async (keepFeedback = false) => {
    const orders = JSON.parse(orderKey) as string[];
    if (!orders.length) return;
    const id = ++requestId.current;
    setLoadingSlips(true);
    if (!keepFeedback) setFeedback(null);
    try {
      const result = await fetchSlipBatches(orders, bn);
      if (id === requestId.current) setSlips(result);
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof Error
            ? error.message
            : bn
            ? 'সংযোগ ব্যর্থ হয়েছে।'
            : 'Connection failed.',
      });
    } finally {
      if (id === requestId.current) setLoadingSlips(false);
    }
  };

  const clampHeightMm = (raw: string, fallback: number): number => {
    const parsed = Number.parseInt(raw.trim(), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(120, Math.max(60, Math.round(parsed)));
  };

  // Save Print Template Settings (Super Admin only)
  const handleSaveTemplateConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || savingConfig) return;
    setFeedback(null);
    const cleanedChecklist = printConfig.checklistItemsBn
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    if (cleanedChecklist.length > 20) {
      setFeedback({
        type: 'error',
        message: bn
          ? 'প্যাকিং চেকলিস্টে সর্বোচ্চ ২০টি আইটেম রাখা যাবে।'
          : 'Packing checklist supports at most 20 items.',
      });
      return;
    }
    const tooLongItem = cleanedChecklist.find((line) => line.length > 160);
    if (tooLongItem) {
      setFeedback({
        type: 'error',
        message: bn
          ? 'চেকলিস্টের প্রতিটি আইটেম সর্বোচ্চ ১৬০ অক্ষরের হতে হবে।'
          : 'Each checklist item must be at most 160 characters.',
      });
      return;
    }
    const h1 = clampHeightMm(heightDrafts.part1HeightMm, printConfig.part1HeightMm);
    const h2 = clampHeightMm(heightDrafts.part2HeightMm, printConfig.part2HeightMm);
    const h3 = clampHeightMm(heightDrafts.part3HeightMm, printConfig.part3HeightMm);
    const sanitizedPatch: PrintTemplateConfig = {
      ...printConfig,
      part1TitleBn: printConfig.part1TitleBn.trim(),
      part1TitleEn: printConfig.part1TitleEn.trim(),
      part2TitleBn: printConfig.part2TitleBn.trim(),
      part2TitleEn: printConfig.part2TitleEn.trim(),
      part3TitleBn: printConfig.part3TitleBn.trim(),
      part3TitleEn: printConfig.part3TitleEn.trim(),
      part1HeightMm: h1,
      part2HeightMm: h2,
      part3HeightMm: h3,
      footerNoteBn: printConfig.footerNoteBn.trim(),
      checklistItemsBn: cleanedChecklist,
    };

    setSavingConfig(true);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operation: 'update_print_config', patch: sanitizedPatch }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(
          (!bn && data.errorEn) ||
            data.errorBn ||
            (bn ? 'সেভ করা সম্ভব হয়নি।' : 'Could not save settings.')
        );
      }
      setPrintConfig(data.printConfig);
      setHeightDrafts({
        part1HeightMm: String(data.printConfig.part1HeightMm),
        part2HeightMm: String(data.printConfig.part2HeightMm),
        part3HeightMm: String(data.printConfig.part3HeightMm),
      });
      setLayoutMode(data.printConfig.defaultMode);
      setFeedback({
        type: 'success',
        message: bn ? 'প্রিন্ট সেটিংস সেভ হয়েছে।' : 'Print settings saved.',
      });
      await onRefreshWorkspace();
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof Error
            ? error.message
            : bn
            ? 'সংযোগ ব্যর্থ হয়েছে।'
            : 'Connection failed.',
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const courierDraft: CourierConfigUI =
    courierConfigs.find((config) => config.provider === courierProvider) ?? {
      provider: courierProvider,
      labelBn: '',
      labelEn: '',
      trackingUrlTemplate: '',
      apiMode: 'none',
      credentialKeyNames: [],
      isActive: true,
    };

  const patchCourierDraft = (patch: Partial<CourierConfigUI>) => {
    setCourierConfigs((list) => {
      const index = list.findIndex((config) => config.provider === courierProvider);
      const next = { ...courierDraft, ...patch, provider: courierProvider };
      if (index === -1) return [...list, next];
      const copy = [...list];
      copy[index] = next;
      return copy;
    });
  };

  // Save the two-page PDF design (super admin only)
  const handleSaveDesign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || savingDesign) return;
    setFeedback(null);
    setSavingDesign(true);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'update_print_design',
          patch: {
            accentHex: pdfDesign.accentHex.trim(),
            logoPosition: pdfDesign.logoPosition,
            fontScale: pdfDesign.fontScale,
            boldHeadings: pdfDesign.boldHeadings,
            showBusinessHeader: pdfDesign.showBusinessHeader,
            showNotes: pdfDesign.showNotes,
            showPackaging: pdfDesign.showPackaging,
            fields: pdfDesign.fields,
            labels: pdfDesign.labels,
            customFields: pdfDesign.customFields
              .filter((field) => field.label.trim() && field.value.trim())
              .map((field) => ({
                key: field.key,
                label: field.label.trim(),
                value: field.value.trim(),
                showOnPage1: field.showOnPage1,
                showOnPage2: field.showOnPage2,
              })),
            table: {
              borderWidthPt: pdfDesign.tableBorderWidthPt,
              borderHex: pdfDesign.tableBorderHex.trim(),
              rowPaddingPt: pdfDesign.rowPaddingPt,
            },
            sectionGapPt: pdfDesign.sectionGapPt,
            vatOnMarginBps: pdfDesign.vatOnMarginBps,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(
          data.errorBn || (bn ? 'ডিজাইন সেভ করা সম্ভব হয়নি।' : 'Could not save the design.'),
        );
      }
      setPdfDesign(toDesignUI(data.config));
      setFeedback({
        type: 'success',
        message: bn ? 'PDF ডিজাইন সেভ হয়েছে।' : 'PDF design saved.',
      });
      await onRefreshWorkspace();
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : bn ? 'সংযোগ ব্যর্থ হয়েছে।' : 'Connection failed.',
      });
    } finally {
      setSavingDesign(false);
    }
  };

  // Save one courier configuration (super admin only)
  const handleSaveCourier = async () => {
    if (!isSuperAdmin || savingCourier) return;
    setFeedback(null);
    setSavingCourier(true);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'upsert_courier_config',
          provider: courierProvider,
          patch: {
            labelBn: courierDraft.labelBn.trim(),
            labelEn: courierDraft.labelEn.trim() || courierDraft.labelBn.trim(),
            trackingUrlTemplate: (courierDraft.trackingUrlTemplate ?? '').trim(),
            apiMode: courierDraft.apiMode,
            credentialKeyNames: courierDraft.credentialKeyNames,
            isActive: courierDraft.isActive,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(
          data.errorBn || (bn ? 'কুরিয়ার সেভ করা সম্ভব হয়নি।' : 'Could not save the courier.'),
        );
      }
      setFeedback({
        type: 'success',
        message: bn ? 'কুরিয়ার কনফিগারেশন সেভ হয়েছে।' : 'Courier configuration saved.',
      });
      await onRefreshWorkspace();
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : bn ? 'সংযোগ ব্যর্থ হয়েছে।' : 'Connection failed.',
      });
    } finally {
      setSavingCourier(false);
    }
  };

  // The server commits a batch before responding; unknown outcomes require explicit retry.
  const handleBulkPdfDownload = async (retry = false) => {
    if (downloadingPdf || !isSuperAdmin) return;
    const orderNos = retry ? pdfFailures.map((failure) => failure.orderNo) : activeSlipsToPrint.map((slip) => slip.orderNo);
    if (!orderNos.length) return;
    if (!reprintReason.trim() && (retry && pdfFailures.some((failure) => failure.kind === 'uncertain') || activeSlipsToPrint.some((slip) => orderNos.includes(slip.orderNo) && (getSlipPrintCount(slip) > 0 || (slip.printEvents?.length ?? 0) > 0)))) {
      setFeedback({ type: 'error', message: bn ? 'আগে প্রিন্ট হওয়া বা অনিশ্চিত অর্ডারের জন্য পুনর্মুদ্রণের কারণ লিখুন।' : 'Enter a reprint reason for previously printed or uncertain orders.' });
      return;
    }
    setFeedback(null);
    if (!retry) {
      pdfUrls.current.forEach((url) => URL.revokeObjectURL(url));
      pdfUrls.current = [];
      setPdfFiles([]);
    }
    setPdfFailures([]);
    setPdfProgress(orderNos.map((orderNo) => ({ orderNo, status: 'queued' as const })));
    setDownloadingPdf(true);
    try {
      const result = await exportOrderPdfs({ orderNos, reprintReason, bn, request: fetch, onProgress: (entry) => setPdfProgress((rows) => rows.map((row) => row.orderNo === entry.orderNo ? entry : row)) });
      setPdfFailures(result.failures);
      const links = result.files.map((file) => {
        const url = URL.createObjectURL(file.blob);
        pdfUrls.current.push(url);
        return { orderNo: file.orderNo, name: file.name, url };
      });
      setPdfFiles((previous) => [...previous, ...links]);
      for (const file of links) {
        const anchor = document.createElement('a');
        anchor.href = file.url;
        anchor.download = file.name;
        try { document.body.appendChild(anchor); anchor.click(); } catch { /* The individual link remains available. */ }
        finally { anchor.remove(); }
      }
      setFeedback({ type: result.failures.length || !links.length ? 'error' : 'success', message: bn
        ? `${links.length}টি আলাদা PDF প্রস্তুত। ব্রাউজার ডাউনলোড আটকে দিলে নিচের লিংক ব্যবহার করুন।${result.failures.length ? ` ${result.failures.length}টি অর্ডারের অবস্থা নিচে দেখুন।` : ''}`
        : `${links.length} separate PDFs are ready. If your browser blocks downloads, use the links below.${result.failures.length ? ` See the status of ${result.failures.length} remaining orders below.` : ''}` });
      void loadSlips(true);
    } catch {
      // An unexpected client error may occur after a server commit.
      setPdfFailures(orderNos.map((orderNo) => ({ orderNo, kind: 'uncertain', error: bn ? 'ফলাফল নিশ্চিত নয়; পুনর্মুদ্রণের কারণ দিয়ে চেষ্টা করুন।' : 'Outcome unknown; retry with a reprint reason.' })));
      setFeedback({ type: 'error', message: bn ? 'এক্সপোর্টের ফলাফল নিশ্চিত নয়।' : 'Export outcome is unknown.' });
    } finally { setDownloadingPdf(false); }
  };

  // Packaging checklist for the first selected order (packaging staff use this too).
  const packagingTarget = selectedOrderNos[0] ?? '';
  const storedPackaging =
    packagingDrafts[packagingTarget] ??
    initialPackagingRecords?.find((record) => record.orderNo === packagingTarget);
  const packagingForm: PackagingRecordUI = storedPackaging ?? {
    orderNo: packagingTarget,
    status: 'pending',
    productCollected: false,
    quantityVerified: false,
    variantVerified: false,
    qualityChecked: false,
    accessoriesIncluded: false,
    customerNotesChecked: false,
    invoiceIncluded: false,
    packagingCompleted: false,
    finalInspection: false,
    updatedAt: '',
  };

  const patchPackaging = (patch: Partial<PackagingRecordUI>) => {
    if (!packagingTarget) return;
    setPackagingDrafts((drafts) => ({
      ...drafts,
      [packagingTarget]: { ...packagingForm, ...patch, orderNo: packagingTarget },
    }));
  };

  const handleSavePackaging = async () => {
    if (savingPackaging || !packagingTarget) return;
    setFeedback(null);
    setSavingPackaging(true);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'update_order_packaging',
          orderNo: packagingTarget,
          patch: {
            status: packagingForm.status,
            productCollected: packagingForm.productCollected,
            quantityVerified: packagingForm.quantityVerified,
            variantVerified: packagingForm.variantVerified,
            qualityChecked: packagingForm.qualityChecked,
            accessoriesIncluded: packagingForm.accessoriesIncluded,
            customerNotesChecked: packagingForm.customerNotesChecked,
            invoiceIncluded: packagingForm.invoiceIncluded,
            packagingCompleted: packagingForm.packagingCompleted,
            finalInspection: packagingForm.finalInspection,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(
          data.errorBn || (bn ? 'প্যাকেজিং সেভ করা সম্ভব হয়নি।' : 'Could not save the packaging state.'),
        );
      }
      setFeedback({
        type: 'success',
        message: bn ? 'প্যাকেজিং অবস্থা সেভ হয়েছে।' : 'Packaging state saved.',
      });
      await onRefreshWorkspace();
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : bn ? 'সংযোগ ব্যর্থ হয়েছে।' : 'Connection failed.',
      });
    } finally {
      setSavingPackaging(false);
    }
  };

  // Filtered & Sorted Slips for Display
  const filteredAndSortedSlips = React.useMemo(() => {
    let result = [...slips];

    // Search filter
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      result = result.filter((s) => {
        const p = s.customerAndCourierPart;
        return (
          (p.orderNo || '').toLowerCase().includes(q) ||
          (p.customerName || '').toLowerCase().includes(q) ||
          (p.customerPhone || '').includes(q) ||
          (p.districtNameBn || '').toLowerCase().includes(q) ||
          (p.upazilaNameBn || '').toLowerCase().includes(q) ||
          (p.trackingCode || '').toLowerCase().includes(q) ||
          (p.consignmentId || '').toLowerCase().includes(q)
        );
      });
    }

    if (orderDate) {
      result = result.filter((s) => getDhakaOrderDate(s.customerAndCourierPart.createdAt) === orderDate);
    }

    // Courier filter
    if (courierFilter !== 'ALL') {
      result = result.filter(
        (s) => s.customerAndCourierPart.courierProvider === courierFilter
      );
    }

    // Sort
    result.sort((a, b) => {
      const pA = a.customerAndCourierPart;
      const pB = b.customerAndCourierPart;
      if (sortOption === 'newest') {
        return new Date(pB.createdAt).getTime() - new Date(pA.createdAt).getTime();
      }
      if (sortOption === 'oldest') {
        return new Date(pA.createdAt).getTime() - new Date(pB.createdAt).getTime();
      }
      if (sortOption === 'cod_desc') {
        return pB.codCollectablePoisha - pA.codCollectablePoisha;
      }
      if (sortOption === 'district') {
        return pA.districtNameBn.localeCompare(pB.districtNameBn, 'bn');
      }
      return pA.orderNo.localeCompare(pB.orderNo);
    });

    return result;
  }, [slips, searchQuery, courierFilter, sortOption, orderDate]);

  const handleSelectAll = () => {
    const allFilteredNos = filteredAndSortedSlips.map((s) => s.orderNo);
    setSelectedOrderNos(allFilteredNos);
  };

  const loadArchivedHistory = async (more = false) => {
    if (historyLoading || !isSuperAdmin) return;
    const orderNo = more ? historyLoadedOrder : historyOrder.trim();
    if (!orderNo || (more && !historyCursor)) return;
    setHistoryLoading(true);
    setHistoryError('');
    if (!more) { setHistoryEntries([]); setHistoryCursor(null); setHistorySearched(false); }
    try {
      const params = new URLSearchParams({ orderNo });
      if (more && historyCursor) { params.set('before', historyCursor.before); params.set('beforeId', historyCursor.beforeId); }
      const res = await fetch(`/api/admin/print/history?${params}`);
      const data = await res.json();
      if (!res.ok || !data.success || !Array.isArray(data.entries)) throw new Error(bn ? 'ইতিহাস লোড করা যায়নি।' : 'Could not load history.');
      setHistoryEntries((previous) => more ? [...previous, ...data.entries] : data.entries);
      setHistoryCursor(data.next ?? null);
      setHistoryLoadedOrder(orderNo);
      setHistorySearched(true);
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : (bn ? 'ইতিহাস লোড করা যায়নি।' : 'Could not load history.'));
    } finally { setHistoryLoading(false); }
  };

  const handleDeselectAll = () => {
    setSelectedOrderNos([]);
  };

  const toggleOrderSelection = (orderNo: string) => {
    setSelectedOrderNos((prev) =>
      prev.includes(orderNo) ? prev.filter((x) => x !== orderNo) : [...prev, orderNo]
    );
  };

  const activeSlipsToPrint = React.useMemo(() => {
    return filteredAndSortedSlips.filter((s) =>
      selectedOrderNos.includes(s.orderNo)
    );
  }, [filteredAndSortedSlips, selectedOrderNos]);

  const printedHistorySlips = React.useMemo(() => {
    return slips
      .filter((s) => getSlipPrintCount(s) > 0 || (s.printEvents?.length ?? 0) > 0)
      .sort((a, b) => {
        const tA = a.lastPrintedAt ? new Date(a.lastPrintedAt).getTime() : 0;
        const tB = b.lastPrintedAt ? new Date(b.lastPrintedAt).getTime() : 0;
        if (tB !== tA) return tB - tA;
        return getSlipPrintCount(b) - getSlipPrintCount(a);
      });
  }, [slips]);

  const effectiveVisibleParts = React.useMemo(
    () => [visibleParts[0], visibleParts[1], isSuperAdmin ? visibleParts[2] : false],
    [visibleParts, isSuperAdmin]
  );

  const handlePrint = async () => {
    if (!activeSlipsToPrint.length || !printableRef.current) return;
    if (activeSlipsToPrint.length > 100) {
      setFeedback({ type: 'error', message: bn ? 'সরাসরি প্রিন্টে সর্বোচ্চ ১০০টি অর্ডার নির্বাচন করুন, অথবা PDF ডাউনলোড করুন।' : 'Select at most 100 orders for direct print, or download the PDF.' });
      return;
    }
    if (layoutMode === 'a4_3part' && !effectiveVisibleParts.some(Boolean)) {
      setFeedback({
        type: 'error',
        message: bn
          ? 'প্রিন্ট করার জন্য অন্তত একটি A4 অংশ নির্বাচন করুন।'
          : 'Select at least one A4 section to print.',
      });
      return;
    }
    setLoadingSlips(true);
    setFeedback(null);
    try {
      // Record a print request, not a claim that the printer actually succeeded.
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'generate_print_slips',
          orderNos: activeSlipsToPrint.map((s) => s.orderNo),
          recordPrint: true,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(
          (!bn && data.errorEn) ||
            data.errorBn ||
            (bn ? 'প্রিন্ট অনুরোধ ব্যর্থ।' : 'Print request failed.')
        );
      }
      const updates = new Map<string, OrderPrintSlipBundle>(
        data.slips.map((slip: OrderPrintSlipBundle) => [slip.orderNo, slip])
      );
      flushSync(() =>
        setSlips((previous) => previous.map((slip) => updates.get(slip.orderNo) || slip))
      );
      if (!printableRef.current) {
        throw new Error(
          bn ? 'প্রিন্ট উইন্ডো তৈরি করা যায়নি।' : 'Could not open print window.'
        );
      }
      await executeNativeSlipPrint({
        printableEl: printableRef.current,
        layoutMode,
        locale,
      });
      // Browsers do not report whether the dialog was cancelled or paper was printed.
      setFeedback({
        type: 'success',
        message: bn
          ? 'প্রিন্ট অনুরোধ নথিভুক্ত হয়েছে। প্রিন্ট ডায়ালগে কাগজের আকার ও স্কেল যাচাই করুন; বাতিল করলেও অনুরোধের সংখ্যা থাকবে।'
          : 'Print request recorded. Check paper size and scale in the print dialog; cancelled requests are also counted.',
      });
      void onRefreshWorkspace();
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof Error
            ? error.message
            : bn
            ? 'প্রিন্ট ব্যর্থ হয়েছে।'
            : 'Print failed.',
      });
    } finally {
      setLoadingSlips(false);
    }
  };

  const partOptions: Array<{ index: number; label: string }> = [
    { index: 0, label: bn ? 'গ্রাহক ইনভয়েস' : 'Customer' },
    { index: 1, label: bn ? 'কুরিয়ার লেবেল' : 'Courier' },
    ...(isSuperAdmin
      ? [{ index: 2, label: bn ? 'অভ্যন্তরীণ কপি' : 'Internal' }]
      : []),
  ];

  return (
    <section className="space-y-5">
      {/* Top Header & Sub-Tab Navigation Bar (Hidden during native print) */}
      <div className="print:hidden space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-ink flex items-center gap-2">
              <Printer className="w-5 h-5 text-ink shrink-0" aria-hidden="true" />
              <span>
                {bn
                  ? 'প্রিন্ট ইঞ্জিন ও ইনভয়েস স্টুডিও'
                  : 'Print Engine & Invoice Studio'}
              </span>
              <FunctionInfoBadge
                locale={locale}
                titleBn="A4 ৩-পার্ট ইনভয়েস ও ৪×৬ থার্মাল স্টিকার প্রিন্ট ইঞ্জিন"
                titleEn="A4 3-Part Invoice & 4×6 Thermal Label Print Engine"
                descriptionBn="অর্ডারের জন্য এক পাতায় ৩-অংশের A4 স্লিপ (১. গ্রাহক ইনভয়েস, ২. কুরিয়ার লেবেল, ৩. অভ্যন্তরীণ প্যাকিং ও হিসাব কপি) অথবা ৪×৬ থার্মাল কুরিয়ার বারকোড স্টিকার প্রিন্ট করার মডিউল।"
                descriptionEn="Prints 3-part A4 order slips (1. Customer Invoice, 2. Courier Label, 3. Internal Packing & Finance Copy) or 4×6 thermal courier barcode labels."
                whereItWorksBn="১. প্রিন্ট কিউ: অর্ডার বাছাই করে একসাথে বাল্ক প্রিন্ট বা সিঙ্গেল প্রিন্ট করা যায়। ২. টেম্পলেট সেটিংস: প্রতি অংশের উচ্চতা (mm) ও প্যাকিং চেকলিস্ট কাস্টমাইজ করা যায়। ৩. প্রিন্ট ইতিহাস: কোন অর্ডার কতবার প্রিন্ট হয়েছে (Reprint Warning সহ) তা দেখায়।"
                whereItWorksEn="1. Print Queue: filters, sorts, and prints single or bulk order slips. 2. Template Settings: customizes part heights (mm) and packing checklist items. 3. Print History: tracks print counts and reprint warnings."
                onOffBehaviorBn="• কাগজের ধরন 'A4 ইনভয়েস ও লেবেল' রাখলে নিচের চেকবক্স দিয়ে কোন কোন অংশ (গ্রাহক / কুরিয়ার / অভ্যন্তরীণ) প্রিন্ট হবে তা অন/অফ করা যায়। • '৪×৬ থার্মাল কুরিয়ার স্টিকার' বেছে নিলে শুধু বারকোড ও COD সহ কুরিয়ার স্টিকার প্রিন্ট হবে। • গ্রাহক ও কুরিয়ার কপিতে কখনোই ভেন্ডরের কেনা দাম বা প্ল্যাটফর্মের লাভ ছাপা হয় না (Zero-Leak Rule)।"
                onOffBehaviorEn="• In 'A4 invoice and labels' mode, checkboxes toggle which sections (Customer / Courier / Internal) print on the sheet. • Switching to '4×6 thermal courier label' prints only the barcode + COD sticker. • Customer and courier parts never expose vendor cost or platform margin."
                impactBn="ওয়্যারহাউস প্যাকিং, কুরিয়ার হ্যান্ডওভার এবং ডুপ্লিকেট প্রিন্ট প্রতিরোধে সরাসরি কাজ করে।"
                impactEn="Streamlines warehouse packing, courier handover, and duplicate-dispatch prevention."
              />
            </h1>
            <p className="text-xs text-muted">
              {bn
                ? 'অনুমতি অনুযায়ী প্রতিটি কপির জন্য A4 ইনভয়েস বা ৪×৬ কুরিয়ার লেবেল প্রিন্ট করুন।'
                : 'Print A4 documents or 4×6 courier labels with permission checks for each copy.'}
            </p>
          </div>

          {/* Sub-Tab Navigation Switcher */}
          <div
            role="tablist"
            aria-label={bn ? 'প্রিন্ট স্টুডিও সেকশন' : 'Print Studio sections'}
            className="flex flex-wrap max-w-full items-center gap-1 p-1 bg-surface border border-border rounded-[var(--radius-md)] self-start sm:self-auto"
          >
            <button
              type="button"
              role="tab"
              id={`${idPrefix}-tab-queue`}
              aria-selected={activeSubTab === 'queue'}
              aria-controls={`${idPrefix}-panel-queue`}
              onClick={() => setActiveSubTab('queue')}
              className={`min-h-[44px] lg:min-h-[38px] max-w-full px-3 py-1.5 rounded-[var(--radius-sm)] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                activeSubTab === 'queue'
                  ? 'bg-ink text-surface shadow-sm'
                  : 'text-muted hover:text-ink'
              }`}
            >
              <Package className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                {bn ? 'প্রিন্ট কিউ' : 'Print queue'} ({formatLocaleNumber(availableOrderNos.length, locale)})
              </span>
            </button>

            {isSuperAdmin && !isVendor && (
              <button
                type="button"
                role="tab"
                id={`${idPrefix}-tab-templates`}
                aria-selected={activeSubTab === 'templates'}
                aria-controls={`${idPrefix}-panel-templates`}
                onClick={() => setActiveSubTab('templates')}
                className={`min-h-[44px] lg:min-h-[38px] max-w-full px-3 py-1.5 rounded-[var(--radius-sm)] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  activeSubTab === 'templates'
                    ? 'bg-ink text-surface shadow-sm'
                    : 'text-muted hover:text-ink'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{bn ? 'টেম্পলেট সেটিংস' : 'Template settings'}</span>
              </button>
            )}

            <button
              type="button"
              role="tab"
              id={`${idPrefix}-tab-history`}
              aria-selected={activeSubTab === 'history'}
              aria-controls={`${idPrefix}-panel-history`}
              onClick={() => setActiveSubTab('history')}
              className={`min-h-[44px] lg:min-h-[38px] max-w-full px-3 py-1.5 rounded-[var(--radius-sm)] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                activeSubTab === 'history'
                  ? 'bg-ink text-surface shadow-sm'
                  : 'text-muted hover:text-ink'
              }`}
            >
              <History className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                {bn ? 'প্রিন্ট ইতিহাস' : 'Print history'}
                {printedHistorySlips.length > 0
                  ? ` (${formatLocaleNumber(printedHistorySlips.length, locale)})`
                  : ''}
              </span>
            </button>
          </div>
        </div>

        {feedback && (
          <div
            role={feedback.type === 'error' ? 'alert' : 'status'}
            aria-live={feedback.type === 'error' ? 'assertive' : 'polite'}
            className={`p-3 border text-xs font-semibold rounded-[var(--radius-md)] flex items-center justify-between gap-2 text-ink ${
              feedback.type === 'error'
                ? 'border-danger/50 bg-danger/10'
                : 'border-success/40 bg-success/10'
            }`}
          >
            <span>{feedback.message}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label={bn ? 'বার্তা বন্ধ করুন' : 'Dismiss message'}
              className="min-h-[44px] min-w-[44px] lg:min-h-[28px] lg:min-w-[28px] inline-flex items-center justify-center rounded text-ink/80 hover:text-ink text-xs font-bold cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}
      </div>

      {/* ====================================================================
          SUB-TAB 1: PRINT QUEUE (প্রিন্ট কিউ)
         ==================================================================== */}
      {activeSubTab === 'queue' && (
        <div
          role="tabpanel"
          id={`${idPrefix}-panel-queue`}
          aria-labelledby={`${idPrefix}-tab-queue`}
          className="space-y-4"
        >
          <div className="print:hidden rounded-xl border border-success/30 bg-surface p-4 text-ink">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-ink">
                  {bn ? 'কোন কপিতে কী থাকবে' : 'What goes on each copy'}
                </h2>
                <p className="mt-1 text-xs text-muted">
                  {bn
                    ? 'প্রতি অর্ডারে একটি A4 পাতায় নির্বাচিত অংশগুলো থাকে; কেটে আলাদা করুন।'
                    : 'Each order uses one A4 page with the selected sections; cut them apart.'}
                </p>
              </div>
              <span className="rounded-full border border-success/40 bg-success/10 px-2.5 py-1 text-xs font-semibold text-ink">
                {bn ? 'স্টোরের ব্র্যান্ডিং সিঙ্ক' : 'Store branding synced'}
              </span>
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-3 text-xs leading-relaxed">
              <div className="rounded-lg border border-success/30 bg-bg p-3">
                <strong className="text-ink">{bn ? '১ · গ্রাহক ইনভয়েস' : '1 · Customer invoice'}</strong>
                <p className="mt-1 text-muted">
                  {bn
                    ? 'ব্র্যান্ড, গ্রাহক ও ঠিকানা, পণ্য, বিক্রয়মূল্য, ছাড়, ডেলিভারি, পরিশোধ ও বকেয়া। অভ্যন্তরীণ খরচ বা ভেন্ডরের তথ্য নয়।'
                    : 'Brand, customer and address, items, sale prices, discounts, delivery, payment and balance. No internal costs or vendor details.'}
                </p>
              </div>
              <div className="rounded-lg border border-info/30 bg-bg p-3">
                <strong className="text-ink">{bn ? '২ · কুরিয়ার লেবেল' : '2 · Courier label'}</strong>
                <p className="mt-1 text-muted">
                  {bn
                    ? 'প্রেরক, প্রাপক, ফোন ও ঠিকানা, কুরিয়ার, অর্ডার/বারকোড এবং সংগ্রহযোগ্য টাকা।'
                    : 'Sender, recipient, phone and address, courier, order/barcode and amount to collect.'}
                </p>
              </div>
              <div className="rounded-lg border border-warning/30 bg-bg p-3">
                <strong className="text-ink">{bn ? '৩ · অভ্যন্তরীণ কপি' : '3 · Internal copy'}</strong>
                <p className="mt-1 text-muted">
                  {isSuperAdmin
                    ? bn
                      ? 'প্যাকিং ও যাচাই, স্টাফ নোট এবং সুপার অ্যাডমিনের জন্য ভেন্ডর ও হিসাবের তথ্য। গ্রাহক বা কুরিয়ারকে দেবেন না।'
                      : 'Packing and checks, staff notes, and Super Admin vendor and accounting details. Do not give this to customers or couriers.'
                    : bn
                    ? 'অভ্যন্তরীণ ভেন্ডর ও হিসাব কপি শুধু সুপার অ্যাডমিনের জন্য সীমাবদ্ধ; আপনার রোল গ্রাহক ও কুরিয়ার কপি প্রিন্ট করতে পারবে।'
                    : 'Internal vendor and accounting copy is restricted to Super Admin; your role prints Customer and Courier copies only.'}
                </p>
              </div>
            </div>
            <p className="mt-3 text-xs text-muted">
              {bn
                ? '৪×৬ থার্মাল: শুধু কুরিয়ার লেবেল। লোগো ও নাম স্টোর ডিজাইন সেটিংস থেকে আসে; পরিবর্তন সেভ করে রিলোড করুন। লোগো লোড না হলে নামের প্রথম অক্ষর দেখাবে। রঙ প্রিন্টার ও প্রিন্ট ডায়ালগের ওপর নির্ভর করে—থার্মাল সাধারণত সাদা-কালো।'
                : '4×6 thermal: courier label only. Logo and name come from store design settings; save changes and reload. If the logo cannot load, the first letter is used. Colors depend on your printer and print dialog; thermal is usually monochrome.'}
            </p>
          </div>

          <Card surface="bg" padding="md" className="space-y-3 print:hidden">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-2">
              <div>
                <h2 className="text-sm font-bold text-ink flex items-center gap-2">
                  <FileText className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                  {isSuperAdmin ? (bn ? 'ইনভয়েস ও অভ্যন্তরীণ রিপোর্ট PDF' : 'Invoice and internal report PDF') : (bn ? 'গ্রাহক ইনভয়েস PDF' : 'Customer invoice PDF')}
                </h2>
                <p className="mt-1 text-xs text-muted">
                  {isSuperAdmin
                    ? (bn ? 'ফিল্টারে দেখা নির্বাচিত প্রতিটি অর্ডারের ইনভয়েস ও অভ্যন্তরীণ রিপোর্ট আলাদা PDF হিসেবে ডাউনলোড হবে। ব্রাউজারে একাধিক ডাউনলোডের অনুমতি দিন।' : 'Each selected order matching the filters downloads as a separate invoice and internal report PDF. Allow multiple downloads in your browser.')
                    : (bn ? 'এই বাল্ক PDF সুবিধা শুধু সুপার অ্যাডমিনের জন্য।' : 'This bulk PDF feature is restricted to super admins.')}
                </p>
              </div>
              <Badge status="info">
                {formatLocaleNumber(activeSlipsToPrint.length, locale)}
              </Badge>
            </div>
            {!isSuperAdmin && <p className="text-xs text-muted">{bn ? 'বাল্ক PDF এক্সপোর্ট শুধু সুপার অ্যাডমিনের জন্য।' : 'Bulk PDF export is restricted to super admins.'}</p>}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="sm:col-span-2">
                <Input
                  label={bn ? 'পুনর্মুদ্রণের কারণ (আগে প্রিন্ট হলে বাধ্যতামূলক)' : 'Reprint reason (required after a first print)'}
                  maxLength={500}
                  value={reprintReason}
                  onChange={(e) => setReprintReason(e.target.value)}
                />
              </div>
              <div className="flex items-end">
                <Button
                  type="button"
                  variant="primary"
                  size="md"
                  onClick={() => void handleBulkPdfDownload()}
                  disabled={!isSuperAdmin || downloadingPdf || loadingSlips || activeSlipsToPrint.length === 0}
                  className="w-full min-h-[44px] lg:min-h-[38px]"
                >
                  {downloadingPdf
                    ? bn
                      ? 'PDF তৈরি হচ্ছে…'
                      : 'Building PDFs…'
                    : bn
                    ? 'আলাদা PDF ডাউনলোড করুন'
                    : 'Download separate PDFs'}
                </Button>
              </div>
            </div>
            {downloadingPdf && pdfProgress.length > 0 && (
              <div className="space-y-1" role="status" aria-live="polite">
                <p className="text-xs text-muted">
                  {bn ? 'সার্ভারে তৈরি ও ইতিহাস সংরক্ষণ শেষে অর্ডারভিত্তিক ফলাফল' : 'Per-order results after server generation and history commit'}:{' '}
                  {pdfProgress.filter((row) => row.status === 'done').length}/{pdfProgress.length}
                </p>
                <ul className="max-h-40 overflow-y-auto text-xs text-ink space-y-1">
                  {pdfProgress.map((row) => (
                    <li key={row.orderNo} className="flex items-center justify-between gap-2">
                      <span className="font-mono">{row.orderNo}</span>
                      <span
                        className={
                          row.status === 'failed'
                            ? 'text-danger'
                            : row.status === 'done'
                            ? 'text-success'
                            : 'text-muted'
                        }
                      >
                        {row.status === 'queued'
                          ? bn
                            ? 'অপেক্ষমাণ'
                            : 'Queued'
                          : row.status === 'rendering'
                          ? bn
                            ? 'তৈরি হচ্ছে'
                            : 'Rendering'
                          : row.status === 'done'
                          ? bn
                            ? 'সম্পন্ন'
                            : 'Done'
                          : bn
                          ? 'ব্যর্থ'
                          : 'Failed'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {pdfFiles.length > 0 && (
              <div className="space-y-1 text-xs">
                <p className="text-muted">{bn ? 'ব্রাউজার ডাউনলোড আটকে দিলে প্রতিটি ফাইল আলাদাভাবে ডাউনলোড করুন (এই পৃষ্ঠা খোলা থাকা পর্যন্ত)।' : 'If downloads are blocked, download each file below (available while this page remains open).'}</p>
                <ul className="max-h-40 overflow-y-auto space-y-1">
                  {pdfFiles.map((file) => <li key={file.url}><a className="underline" href={file.url} download={file.name}>{file.orderNo} — {file.name}</a></li>)}
                </ul>
              </div>
            )}
            {pdfFailures.length > 0 && (
              <div className="space-y-2">
              <ul className="text-xs text-danger space-y-1" role="alert">
                {pdfFailures.map((failure) => (
                  <li key={`${failure.orderNo}-${failure.error}`}>
                    <span className="font-mono">{failure.orderNo}</span>: {failure.kind === 'uncertain' ? (bn ? 'অনিশ্চিত' : 'Unknown') : failure.kind === 'not_attempted' ? (bn ? 'চেষ্টা হয়নি' : 'Not attempted') : (bn ? 'ব্যর্থ' : 'Failed')} — {failure.error}
                  </li>
                ))}
              </ul>
              <Button type="button" variant="secondary" disabled={downloadingPdf} onClick={() => void handleBulkPdfDownload(true)}>{bn ? 'শুধু তালিকাভুক্ত অর্ডার আবার চেষ্টা করুন' : 'Retry listed orders only'}</Button>
              </div>
            )}
          </Card>

          {packagingTarget && (
            <Card surface="bg" padding="md" className="space-y-3 print:hidden">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-2">
                <div>
                  <h2 className="text-sm font-bold text-ink flex items-center gap-2">
                    <CheckSquare className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                    {bn ? 'প্যাকেজিং ওয়ার্কফ্লো' : 'Packaging workflow'}
                  </h2>
                  <p className="mt-1 text-xs text-muted">
                    {bn ? 'নির্বাচিত প্রথম অর্ডার: ' : 'First selected order: '}
                    <span className="font-mono">{packagingTarget}</span>
                  </p>
                </div>
                <label className="text-sm font-medium text-ink">
                  {bn ? 'অবস্থা' : 'Status'}
                  <select
                    className="block w-full mt-1 min-h-[44px] lg:min-h-[38px] text-base lg:text-sm border border-border rounded-[var(--radius-sm)] p-2 bg-bg text-ink"
                    value={packagingForm.status}
                    onChange={(e) =>
                      patchPackaging({ status: e.target.value as PackagingRecordUI['status'] })
                    }
                  >
                    {PACKAGING_STATUS_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {bn ? option.labelBn : option.value}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2 text-sm text-ink">
                {PACKAGING_CHECKS.map((check) => (
                  <label key={String(check.key)} className="flex items-center gap-2 min-h-[44px]">
                    <input
                      type="checkbox"
                      className="h-5 w-5"
                      checked={Boolean(packagingForm[check.key])}
                      onChange={(e) => patchPackaging({ [check.key]: e.target.checked })}
                    />
                    {bn ? check.labelBn : check.labelEn}
                  </label>
                ))}
              </div>
              <div className="flex justify-end pt-2 border-t border-border">
                <Button
                  type="button"
                  variant="primary"
                  size="md"
                  onClick={handleSavePackaging}
                  disabled={savingPackaging}
                  className="min-h-[44px] lg:min-h-[38px]"
                >
                  {savingPackaging
                    ? bn
                      ? 'সেভ হচ্ছে…'
                      : 'Saving…'
                    : bn
                    ? 'প্যাকেজিং সেভ করুন'
                    : 'Save packaging'}
                </Button>
              </div>
            </Card>
          )}

          {/* Controls Bar: Search, Sort, Filter, Mode & Action Buttons */}
          <div className="print:hidden space-y-3">
            <Card surface="bg" padding="md" className="space-y-3">
              {/* Row 1: Search, Sort, Courier Filter & Mode Switcher */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
                {/* Search */}
                <div className="relative lg:col-span-4">
                  <label htmlFor={`${idPrefix}-queue-search`} className="sr-only">
                    {bn
                      ? 'অর্ডার, নাম, ফোন বা ট্র্যাকিং কোড খুঁজুন'
                      : 'Search orders by number, customer, phone, or tracking code'}
                  </label>
                  <Search
                    className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id={`${idPrefix}-queue-search`}
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={
                      bn
                        ? 'অর্ডার, নাম, ফোন বা ট্র্যাকিং কোড...'
                        : 'Order, name, phone or tracking...'
                    }
                    className="w-full min-h-[44px] lg:min-h-[36px] pl-8 pr-2.5 py-1.5 text-base lg:text-xs bg-surface border border-border rounded-[var(--radius-sm)] text-ink placeholder:text-muted"
                  />
                </div>

                <div className="lg:col-span-3">
                  <label htmlFor={`${idPrefix}-queue-date`} className="block text-xs font-semibold text-ink">{bn ? 'অর্ডারের তারিখ (বাংলাদেশ সময়)' : 'Order date (Bangladesh time)'}</label>
                  <p className="text-xs text-muted">{bn ? 'তারিখ বদলালে সব অর্ডার আবার নির্বাচন হবে; সার্চ ও কুরিয়ার ফিল্টারও কার্যকর থাকবে।' : 'Changing the date selects all orders again; search and courier filters still apply.'}</p>
                  <input id={`${idPrefix}-queue-date`} type="date" value={orderDate} onChange={(e) => { setOrderDate(e.target.value); setSelectedOrderNos(slips.map((s) => s.orderNo)); }} className="w-full min-h-[44px] bg-surface border border-border rounded-[var(--radius-sm)] p-2 text-ink" />
                </div>

                {/* Sort Option */}
                <div className="flex items-center gap-1.5 bg-surface border border-border rounded-[var(--radius-sm)] px-2 min-h-[44px] lg:min-h-[36px] lg:col-span-3">
                  <label htmlFor={`${idPrefix}-queue-sort`} className="sr-only">
                    {bn ? 'সর্ট অর্ডার' : 'Sort print queue'}
                  </label>
                  <ArrowUpDown className="w-3.5 h-3.5 text-muted shrink-0" aria-hidden="true" />
                  <select
                    id={`${idPrefix}-queue-sort`}
                    value={sortOption}
                    onChange={(e) => setSortOption(e.target.value as PrintSortOption)}
                    className="w-full min-h-[44px] lg:min-h-[36px] py-1.5 text-base lg:text-xs bg-transparent text-ink border-0 focus:ring-0 cursor-pointer font-medium"
                  >
                    <option value="newest">
                      {bn ? 'নতুন অর্ডার আগে' : 'Newest orders first'}
                    </option>
                    <option value="oldest">
                      {bn ? 'পুরাতন অর্ডার আগে' : 'Oldest orders first'}
                    </option>
                    <option value="cod_desc">
                      {bn ? 'সর্বোচ্চ সিওডি বিল আগে' : 'Highest COD first'}
                    </option>
                    <option value="district">
                      {bn ? 'জেলা অনুযায়ী (A–Z)' : 'By district (A–Z)'}
                    </option>
                    <option value="order_no">
                      {bn ? 'অর্ডার নম্বর অনুযায়ী' : 'By order number'}
                    </option>
                  </select>
                </div>

                {/* Courier Filter */}
                <div className="flex items-center gap-1.5 bg-surface border border-border rounded-[var(--radius-sm)] px-2 min-h-[44px] lg:min-h-[36px] lg:col-span-2">
                  <label htmlFor={`${idPrefix}-queue-courier`} className="sr-only">
                    {bn ? 'কুরিয়ার ফিল্টার' : 'Filter by courier'}
                  </label>
                  <ListFilter className="w-3.5 h-3.5 text-muted shrink-0" aria-hidden="true" />
                  <select
                    id={`${idPrefix}-queue-courier`}
                    value={courierFilter}
                    onChange={(e) => setCourierFilter(e.target.value)}
                    className="w-full min-h-[44px] lg:min-h-[36px] py-1.5 text-base lg:text-xs bg-transparent text-ink border-0 focus:ring-0 cursor-pointer font-medium"
                  >
                    <option value="ALL">{bn ? 'সব কুরিয়ার' : 'All couriers'}</option>
                    <option value="steadfast">Steadfast</option>
                    <option value="pathao">Pathao</option>
                    <option value="bd_post">{bn ? 'ডাক বিভাগ (BD Post)' : 'BD Post'}</option>
                    <option value="manual">{bn ? 'কাস্টম কুরিয়ার' : 'Custom Courier'}</option>
                  </select>
                </div>

                {/* Layout Mode Toggle */}
                <div className="flex items-center gap-1.5 bg-surface border border-border rounded-[var(--radius-sm)] px-2 min-h-[44px] lg:min-h-[36px] lg:col-span-3">
                  <label htmlFor={`${idPrefix}-queue-layout`} className="sr-only">
                    {bn ? 'কাগজের ধরন' : 'Paper layout mode'}
                  </label>
                  <FileText className="w-3.5 h-3.5 text-muted shrink-0" aria-hidden="true" />
                  <select
                    id={`${idPrefix}-queue-layout`}
                    value={layoutMode}
                    onChange={(e) =>
                      setLayoutMode(e.target.value as 'a4_3part' | 'thermal_4x6')
                    }
                    className="w-full min-h-[44px] lg:min-h-[36px] py-1.5 text-base lg:text-xs bg-transparent text-ink font-bold border-0 focus:ring-0 cursor-pointer"
                  >
                    <option value="a4_3part">
                      {bn ? 'A4 ইনভয়েস ও লেবেল' : 'A4 invoice and labels'}
                    </option>
                    <option value="thermal_4x6">
                      {bn ? '৪×৬ থার্মাল কুরিয়ার স্টিকার' : '4×6 thermal courier label'}
                    </option>
                  </select>
                </div>
              </div>

              {layoutMode === 'a4_3part' && (
                <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs border-t border-border pt-2">
                  <legend className="text-xs font-semibold text-ink mb-1">
                    {bn ? 'প্রিন্টের অংশ' : 'Parts to print'}
                  </legend>
                  {partOptions.map(({ index, label }) => (
                    <label
                      key={index}
                      className="inline-flex items-center gap-1.5 min-h-[44px] lg:min-h-0 cursor-pointer select-none"
                    >
                      <input
                        type="checkbox"
                        checked={effectiveVisibleParts[index]}
                        onChange={(e) =>
                          setVisibleParts((parts) =>
                            parts.map((value, i) =>
                              i === index ? e.target.checked : value
                            )
                          )
                        }
                        className="accent-ink"
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                  {!isSuperAdmin && (
                    <span className="text-[11px] text-muted">
                      {bn
                        ? '(অভ্যন্তরীণ কপি শুধু সুপার অ্যাডমিনের জন্য)'
                        : '(Internal copy restricted to Super Admin)'}
                    </span>
                  )}
                </fieldset>
              )}

              <p className="text-xs text-muted">
                {bn
                  ? 'প্রতি অর্ডার এক পৃষ্ঠায় ফিট করা হবে। অতি বেশি তথ্য থাকলে লেখা না কেটে পৃথক অংশ প্রিন্ট করতে বলা হবে। ডায়ালগে সঠিক কাগজের আকার ও ১০০% স্কেল বেছে নিন।'
                  : 'Each order is fitted to one page. If it cannot fit legibly, select fewer parts instead of clipping data. Choose the correct paper size and 100% scale in the print dialog.'}
              </p>

              {/* Row 2: Selection Counters & Direct Print Trigger Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={handleSelectAll}
                    className="min-h-[44px] lg:min-h-[34px] px-3 py-1 rounded bg-surface border border-border text-ink hover:bg-bg font-semibold cursor-pointer"
                  >
                    {bn
                      ? `সব সিলেক্ট (${formatLocaleNumber(filteredAndSortedSlips.length, locale)})`
                      : `Select all (${filteredAndSortedSlips.length})`}
                  </button>
                  <button
                    type="button"
                    onClick={handleDeselectAll}
                    className="min-h-[44px] lg:min-h-[34px] px-3 py-1 rounded bg-surface border border-border text-muted hover:text-ink font-semibold cursor-pointer"
                  >
                    {bn ? 'আনসেলেক্ট' : 'Deselect'}
                  </button>
                  <span className="font-mono text-ink font-bold bg-surface px-2.5 py-1 rounded border border-border">
                    {bn
                      ? `${formatLocaleNumber(activeSlipsToPrint.length, locale)}টি সিলেক্টেড`
                      : `${activeSlipsToPrint.length} selected`}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-[44px] lg:min-h-[36px]"
                    onClick={() => void Promise.all([loadSlips(), onRefreshWorkspace()])}
                    disabled={loadingSlips}
                    leftIcon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
                  >
                    {loadingSlips
                      ? bn
                        ? 'লোড হচ্ছে…'
                        : 'Loading…'
                      : bn
                      ? 'রিলোড'
                      : 'Reload'}
                  </Button>

                  <Button
                    variant="primary"
                    size="md"
                    className="min-h-[44px] lg:min-h-[38px]"
                    onClick={() => void handlePrint()}
                    disabled={
                      activeSlipsToPrint.length === 0 ||
                      loadingSlips ||
                      (layoutMode === 'a4_3part' && !effectiveVisibleParts.some(Boolean))
                    }
                    leftIcon={<Printer className="w-4 h-4" aria-hidden="true" />}
                  >
                    {layoutMode === 'a4_3part'
                      ? bn
                        ? `A4 ইনভয়েস প্রিন্ট (${formatLocaleNumber(activeSlipsToPrint.length, locale)})`
                        : `Print A4 Slips (${activeSlipsToPrint.length})`
                      : bn
                      ? `৪×৬ থার্মাল প্রিন্ট (${formatLocaleNumber(activeSlipsToPrint.length, locale)})`
                      : `Print 4×6 Thermal (${activeSlipsToPrint.length})`}
                  </Button>
                </div>
              </div>
            </Card>

            {/* Quick Overview Grid of Queued Orders */}
            {filteredAndSortedSlips.length === 0 ? (
              <Card surface="bg" padding="md" className="text-center py-8 space-y-2">
                <p className="text-sm font-semibold text-ink">
                  {bn
                    ? 'কোনো অর্ডার পাওয়া যায়নি'
                    : 'No matching orders in the print queue'}
                </p>
                <p className="text-xs text-muted">
                  {bn
                    ? 'সার্চ বা কুরিয়ার ফিল্টার পরিবর্তন করে আবার চেষ্টা করুন।'
                    : 'Adjust your search query or courier filter to view queued orders.'}
                </p>
                {(searchQuery || courierFilter !== 'ALL') && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setCourierFilter('ALL');
                      }}
                      className="min-h-[44px] lg:min-h-[34px] px-3 py-1 rounded border border-border bg-surface text-xs font-semibold text-ink hover:border-ink cursor-pointer"
                    >
                      {bn ? 'ফিল্টার রিসেট করুন' : 'Clear filters'}
                    </button>
                  </div>
                )}
              </Card>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {filteredAndSortedSlips.map((slip) => {
                  const p12 = slip.customerAndCourierPart;
                  const isSelected = selectedOrderNos.includes(slip.orderNo);
                  const checkboxId = `${idPrefix}-order-${slip.orderNo}`;

                  return (
                    <label
                      key={slip.orderNo}
                      htmlFor={checkboxId}
                      className={`block p-3 rounded-[var(--radius-md)] border cursor-pointer transition-colors space-y-2 ${
                        isSelected
                          ? 'bg-surface border-ink shadow-sm'
                          : 'bg-bg border-border hover:border-border/80 opacity-80'
                      }`}
                    >
                      <span className="sr-only">
                        {bn
                          ? `প্রিন্টের জন্য অর্ডার ${p12.orderNo}`
                          : `Select order ${p12.orderNo} for printing`}
                      </span>
                      <div className="flex items-center justify-between text-xs border-b border-border pb-1.5">
                        <div className="flex items-center gap-2 min-h-[28px]">
                          <input
                            id={checkboxId}
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleOrderSelection(slip.orderNo)}
                            aria-label={
                              bn
                                ? `প্রিন্টের জন্য অর্ডার ${p12.orderNo} নির্বাচন করুন`
                                : `Select order ${p12.orderNo} for printing`
                            }
                            className="accent-ink w-4 h-4 cursor-pointer"
                          />
                          <span className="font-mono font-bold text-ink">
                            {p12.orderNo}
                          </span>
                        </div>
                        <Badge status="info">{p12.courierProvider.toUpperCase()}</Badge>
                      </div>

                      <div className="space-y-1 text-xs">
                        <p className="font-bold text-ink truncate">
                          {p12.customerName} ({p12.customerPhone})
                        </p>
                        <p className="text-muted text-[11px] truncate">
                          <MapPin className="w-3 h-3 inline mr-1" aria-hidden="true" />
                          {localizedField(p12, 'districtNameBn', locale)} —{' '}
                          {localizedField(p12, 'upazilaNameBn', locale)}
                        </p>
                        <div className="flex items-center justify-between pt-1 font-mono text-[11px]">
                          <span className="text-muted">
                            {bn ? 'পণ্য:' : 'Items:'}{' '}
                            {formatLocaleNumber(p12.items.length, locale)}
                            {bn ? 'টি' : ''}
                          </span>
                          <span className="font-bold text-ink">
                            COD: {formatPoishaToBdt(p12.codCollectablePoisha, locale)}
                          </span>
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* ====================================================================
              PRINTABLE SLIPS CONTAINER (RENDERED NATIVELY ON BROWSER PRINT)
             ==================================================================== */}
          <PrintableSlipsDocument
            slips={activeSlipsToPrint}
            layoutMode={layoutMode}
            visibleParts={effectiveVisibleParts}
            printConfig={printConfig}
            siteSettings={siteSettings}
            locale={locale}
            isSuperAdmin={isSuperAdmin}
            isVendor={isVendor}
            containerRef={printableRef}
          />
        </div>
      )}

      {/* ====================================================================
          SUB-TAB 2: TEMPLATE SETTINGS (টেম্পলেট সেটিংস — SUPER ADMIN ONLY)
         ==================================================================== */}
      {activeSubTab === 'templates' && isSuperAdmin && !isVendor && (
        <div
          role="tabpanel"
          id={`${idPrefix}-panel-templates`}
          aria-labelledby={`${idPrefix}-tab-templates`}
        >
          <Card surface="bg" padding="md" className="space-y-3 print:hidden">
            <div className="border-b border-border pb-2">
              <h2 className="text-base font-bold text-ink flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                <span>{bn ? 'PDF ডিজাইন (দুই-পৃষ্ঠা)' : 'PDF design (two pages)'}</span>
              </h2>
              <p className="text-xs text-muted">
                {bn
                  ? 'ব্র্যান্ড রঙ, লোগোর অবস্থান, লেখার আকার এবং কোন তথ্য ছাপা হবে তা নির্ধারণ করুন। গ্রাহকের নাম, ফোন, ঠিকানা, অঙ্ক ও কুরিয়ার কোড বাধ্যতামূলক — লুকানো যাবে না। বাংলা লেখার জন্য একটি ফন্ট ব্যবহার হয়, তাই পরিবর্তন করা যায় শুধু আকার ও বোল্ড।'
                  : 'Set the brand colour, logo position, text size and which fields print. Customer name, phone, address, amounts and the courier code are mandatory and cannot be hidden. One Bangla font is used, so only size and bold can change.'}
              </p>
            </div>
            <form onSubmit={handleSaveDesign} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <label className="block text-sm font-medium text-ink">
                  {bn ? 'ব্র্যান্ড রঙ' : 'Brand colour'}
                  <span className="mt-1 flex items-center gap-2">
                    <input
                      type="color"
                      className="h-11 w-14 rounded border border-border bg-bg"
                      value={/^#[0-9a-fA-F]{6}$/.test(pdfDesign.accentHex) ? pdfDesign.accentHex : '#216bdb'}
                      onChange={(e) => setPdfDesign((d) => ({ ...d, accentHex: e.target.value }))}
                      aria-label={bn ? 'ব্র্যান্ড রঙ নির্বাচন' : 'Pick brand colour'}
                    />
                    <input
                      type="text"
                      className="min-h-[44px] lg:min-h-[38px] w-full text-base lg:text-sm font-mono border border-border rounded-[var(--radius-sm)] p-2 bg-bg text-ink"
                      value={pdfDesign.accentHex}
                      maxLength={7}
                      onChange={(e) => setPdfDesign((d) => ({ ...d, accentHex: e.target.value }))}
                      aria-label={bn ? 'রঙের হেক্স কোড' : 'Colour hex code'}
                    />
                  </span>
                </label>
                <label className="block text-sm font-medium text-ink">
                  {bn ? 'লোগোর অবস্থান' : 'Logo position'}
                  <select
                    className="block w-full mt-1 min-h-[44px] lg:min-h-[38px] text-base lg:text-sm border border-border rounded-[var(--radius-sm)] p-2 bg-bg text-ink"
                    value={pdfDesign.logoPosition}
                    onChange={(e) =>
                      setPdfDesign((d) => ({ ...d, logoPosition: e.target.value as PdfLogoPosition }))
                    }
                  >
                    <option value="left">{bn ? 'বাম' : 'Left'}</option>
                    <option value="center">{bn ? 'মাঝখানে' : 'Center'}</option>
                    <option value="right">{bn ? 'ডান' : 'Right'}</option>
                    <option value="hidden">{bn ? 'লুকানো' : 'Hidden'}</option>
                  </select>
                </label>
                <label className="block text-sm font-medium text-ink">
                  {bn ? 'লেখার আকার' : 'Text size'}
                  <span className="mt-1 flex items-center gap-2">
                    <input
                      type="range"
                      min={0.85}
                      max={1.15}
                      step={0.05}
                      value={pdfDesign.fontScale}
                      onChange={(e) =>
                        setPdfDesign((d) => ({ ...d, fontScale: Number(e.target.value) }))
                      }
                      className="w-full"
                      aria-label={bn ? 'লেখার আকার' : 'Text size'}
                    />
                    <span className="font-mono text-xs text-muted">{pdfDesign.fontScale.toFixed(2)}×</span>
                  </span>
                </label>
                <label className="flex items-center gap-2 text-sm font-medium text-ink min-h-[44px]">
                  <input
                    type="checkbox"
                    className="h-5 w-5"
                    checked={pdfDesign.boldHeadings}
                    onChange={(e) => setPdfDesign((d) => ({ ...d, boldHeadings: e.target.checked }))}
                  />
                  {bn ? 'শিরোনাম বোল্ড' : 'Bold headings'}
                </label>
              </div>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-ink">
                  {bn ? 'সেকশন ও ফিল্ডের নাম' : 'Section and field labels'}
                </legend>
                <p className="text-xs text-muted">
                  {bn
                    ? 'খালি রাখলে ডিফল্ট বাংলা লেখা ছাপা হবে। সর্বোচ্চ ৬০ অক্ষর।'
                    : 'Leave a box empty to keep the default Bangla text. Maximum 60 characters.'}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {PDF_LABEL_FIELDS.map((field) => (
                    <label key={field.key} className="block text-xs font-medium text-muted">
                      {bn ? field.labelBn : field.labelEn}
                      <input
                        type="text"
                        className="mt-1 min-h-[44px] lg:min-h-[38px] w-full text-base lg:text-sm border border-border rounded-[var(--radius-sm)] p-2 bg-bg text-ink"
                        maxLength={60}
                        value={pdfDesign.labels[field.key] ?? ''}
                        onChange={(e) =>
                          setPdfDesign((d) => ({
                            ...d,
                            labels: { ...d.labels, [field.key]: e.target.value },
                          }))
                        }
                      />
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-ink">
                  {bn ? 'টেবিল ও স্পেসিং' : 'Table and spacing'}
                </legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <label className="block text-sm font-medium text-ink">
                    {bn ? 'বর্ডার মোটা (pt)' : 'Border width (pt)'}
                    <input
                      type="number"
                      min={0}
                      max={1.5}
                      step={0.1}
                      className="mt-1 min-h-[44px] lg:min-h-[38px] w-full text-base lg:text-sm border border-border rounded-[var(--radius-sm)] p-2 bg-bg text-ink"
                      value={pdfDesign.tableBorderWidthPt}
                      onChange={(e) =>
                        setPdfDesign((d) => ({ ...d, tableBorderWidthPt: Number(e.target.value) }))
                      }
                    />
                  </label>
                  <label className="block text-sm font-medium text-ink">
                    {bn ? 'বর্ডার রঙ' : 'Border colour'}
                    <input
                      type="text"
                      className="mt-1 min-h-[44px] lg:min-h-[38px] w-full text-base lg:text-sm font-mono border border-border rounded-[var(--radius-sm)] p-2 bg-bg text-ink"
                      maxLength={7}
                      value={pdfDesign.tableBorderHex}
                      onChange={(e) => setPdfDesign((d) => ({ ...d, tableBorderHex: e.target.value }))}
                    />
                  </label>
                  <label className="block text-sm font-medium text-ink">
                    {bn ? 'সারির প্যাডিং (pt)' : 'Row padding (pt)'}
                    <input
                      type="number"
                      min={3}
                      max={10}
                      step={1}
                      className="mt-1 min-h-[44px] lg:min-h-[38px] w-full text-base lg:text-sm border border-border rounded-[var(--radius-sm)] p-2 bg-bg text-ink"
                      value={pdfDesign.rowPaddingPt}
                      onChange={(e) =>
                        setPdfDesign((d) => ({ ...d, rowPaddingPt: Number(e.target.value) }))
                      }
                    />
                  </label>
                  <label className="block text-sm font-medium text-ink">
                    {bn ? 'সেকশন গ্যাপ (pt)' : 'Section gap (pt)'}
                    <input
                      type="number"
                      min={8}
                      max={20}
                      step={1}
                      className="mt-1 min-h-[44px] lg:min-h-[38px] w-full text-base lg:text-sm border border-border rounded-[var(--radius-sm)] p-2 bg-bg text-ink"
                      value={pdfDesign.sectionGapPt}
                      onChange={(e) =>
                        setPdfDesign((d) => ({ ...d, sectionGapPt: Number(e.target.value) }))
                      }
                    />
                  </label>
                </div>
              </fieldset>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-ink">
                  {bn ? 'আর্থিক ফর্মুলা (প্রিন্ট প্রিভিউ)' : 'Financial formula (print preview)'}
                </legend>
                <p className="text-xs text-muted">
                  {bn
                    ? 'পৃষ্ঠা ২-এর ট্যাক্স প্রিভিউ এই হার দিয়ে হিসাব হয়। সেভ করা হিসাব বা লেজার বদলায় না।'
                    : 'Page 2 tax preview uses this rate. Saved accounting and the ledger do not change.'}
                </p>
                <label className="block text-sm font-medium text-ink max-w-xs">
                  {bn ? 'মার্জিনে VAT (%)' : 'VAT on margin (%)'}
                  <input
                    type="number"
                    min={0}
                    max={25}
                    step={0.5}
                    className="mt-1 min-h-[44px] lg:min-h-[38px] w-full text-base lg:text-sm border border-border rounded-[var(--radius-sm)] p-2 bg-bg text-ink"
                    value={pdfDesign.vatOnMarginBps / 100}
                    onChange={(e) =>
                      setPdfDesign((d) => ({
                        ...d,
                        vatOnMarginBps: Math.round(Number(e.target.value) * 100),
                      }))
                    }
                  />
                </label>
              </fieldset>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-ink">
                  {bn ? 'কাস্টম ফিল্ড (সর্বোচ্চ ৫)' : 'Custom fields (max 5)'}
                </legend>
                <div className="space-y-2">
                  {pdfDesign.customFields.map((field, index) => (
                    <div
                      key={field.key}
                      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 items-end border border-border rounded-[var(--radius-sm)] p-2"
                    >
                      <label className="block text-xs font-medium text-muted">
                        {bn ? 'লেবেল' : 'Label'}
                        <input
                          type="text"
                          maxLength={40}
                          className="mt-1 min-h-[44px] lg:min-h-[38px] w-full text-base lg:text-sm border border-border rounded-[var(--radius-sm)] p-2 bg-bg text-ink"
                          value={field.label}
                          onChange={(e) =>
                            setPdfDesign((d) => ({
                              ...d,
                              customFields: d.customFields.map((item, i) =>
                                i === index ? { ...item, label: e.target.value } : item,
                              ),
                            }))
                          }
                        />
                      </label>
                      <label className="block text-xs font-medium text-muted">
                        {bn ? 'মান' : 'Value'}
                        <input
                          type="text"
                          maxLength={120}
                          className="mt-1 min-h-[44px] lg:min-h-[38px] w-full text-base lg:text-sm border border-border rounded-[var(--radius-sm)] p-2 bg-bg text-ink"
                          value={field.value}
                          onChange={(e) =>
                            setPdfDesign((d) => ({
                              ...d,
                              customFields: d.customFields.map((item, i) =>
                                i === index ? { ...item, value: e.target.value } : item,
                              ),
                            }))
                          }
                        />
                      </label>
                      <div className="flex flex-wrap gap-3 text-sm text-ink">
                        <label className="flex items-center gap-2 min-h-[44px]">
                          <input
                            type="checkbox"
                            className="h-5 w-5"
                            checked={field.showOnPage1}
                            onChange={(e) =>
                              setPdfDesign((d) => ({
                                ...d,
                                customFields: d.customFields.map((item, i) =>
                                  i === index ? { ...item, showOnPage1: e.target.checked } : item,
                                ),
                              }))
                            }
                          />
                          {bn ? 'পৃষ্ঠা ১' : 'Page 1'}
                        </label>
                        <label className="flex items-center gap-2 min-h-[44px]">
                          <input
                            type="checkbox"
                            className="h-5 w-5"
                            checked={field.showOnPage2}
                            onChange={(e) =>
                              setPdfDesign((d) => ({
                                ...d,
                                customFields: d.customFields.map((item, i) =>
                                  i === index ? { ...item, showOnPage2: e.target.checked } : item,
                                ),
                              }))
                            }
                          />
                          {bn ? 'পৃষ্ঠা ২' : 'Page 2'}
                        </label>
                      </div>
                      <Button
                        type="button"
                        variant="secondary"
                        size="md"
                        onClick={() =>
                          setPdfDesign((d) => ({
                            ...d,
                            customFields: d.customFields.filter((_, i) => i !== index),
                          }))
                        }
                        className="min-h-[44px] lg:min-h-[38px]"
                      >
                        {bn ? 'মুছুন' : 'Remove'}
                      </Button>
                    </div>
                  ))}
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  disabled={pdfDesign.customFields.length >= 5}
                  onClick={() =>
                    setPdfDesign((d) => ({
                      ...d,
                      customFields: [
                        ...d.customFields,
                        {
                          key: `custom_${d.customFields.length + 1}_${Date.now().toString(36).slice(-4)}`,
                          label: '',
                          value: '',
                          showOnPage1: true,
                          showOnPage2: false,
                        },
                      ],
                    }))
                  }
                  className="min-h-[44px] lg:min-h-[38px]"
                >
                  {bn ? 'ফিল্ড যোগ করুন' : 'Add field'}
                </Button>
              </fieldset>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-ink">
                  {bn ? 'কোন অংশ ছাপা হবে' : 'Sections to print'}
                </legend>
                <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-ink">
                  {([
                    { key: 'showBusinessHeader', labelBn: 'ব্র্যান্ড হেডার', labelEn: 'Brand header' },
                    { key: 'showPackaging', labelBn: 'প্যাকেজিং চেকলিস্ট', labelEn: 'Packaging checklist' },
                  ] as const).map((item) => (
                    <label key={item.key} className="flex items-center gap-2 min-h-[44px]">
                      <input
                        type="checkbox"
                        className="h-5 w-5"
                        checked={pdfDesign[item.key]}
                        onChange={(e) =>
                          setPdfDesign((d) => ({ ...d, [item.key]: e.target.checked }))
                        }
                      />
                      {bn ? item.labelBn : item.labelEn}
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-ink">
                  {bn ? 'কোন ফিল্ড দেখাবে (পৃষ্ঠা ১)' : 'Fields to show (page 1)'}
                </legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2 text-sm text-ink">
                  {PDF_TOGGLEABLE_FIELDS.map((field) => (
                    <label key={field.key} className="flex items-center gap-2 min-h-[44px]">
                      <input
                        type="checkbox"
                        className="h-5 w-5"
                        checked={pdfDesign.fields[field.key] !== false}
                        onChange={(e) =>
                          setPdfDesign((d) => ({
                            ...d,
                            fields: { ...d.fields, [field.key]: e.target.checked },
                          }))
                        }
                      />
                      {bn ? field.labelBn : field.labelEn}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="flex justify-end pt-2 border-t border-border">
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  disabled={savingDesign}
                  className="min-h-[44px] lg:min-h-[38px]"
                >
                  {savingDesign
                    ? bn
                      ? 'সেভ হচ্ছে…'
                      : 'Saving…'
                    : bn
                    ? 'ডিজাইন সেভ করুন'
                    : 'Save design'}
                </Button>
              </div>
            </form>
          </Card>

          <Card surface="bg" padding="md" className="space-y-3 print:hidden">
            <div className="border-b border-border pb-2">
              <h2 className="text-base font-bold text-ink flex items-center gap-2">
                <Package className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                <span>{bn ? 'কুরিয়ার কনফিগারেশন' : 'Courier configuration'}</span>
              </h2>
              <p className="text-xs text-muted">
                {bn
                  ? 'কুরিয়ারের নাম, ট্র্যাকিং URL ও API মোড নির্ধারণ করুন। গোপন কী এখানে রাখবেন না — শুধু কী-এর নাম লিখুন। লেবেলে শুধু নির্বাচিত কুরিয়ারের তথ্য ছাপা হয়।'
                  : 'Set the courier label, tracking URL and API mode. Never paste a secret here — only the key name. The label prints only the selected courier.'}
              </p>
            </div>
            <label className="block text-sm font-medium text-ink">
              {bn ? 'কুরিয়ার' : 'Courier'}
              <select
                className="block w-full mt-1 min-h-[44px] lg:min-h-[38px] text-base lg:text-sm border border-border rounded-[var(--radius-sm)] p-2 bg-bg text-ink"
                value={courierProvider}
                onChange={(e) => setCourierProvider(e.target.value)}
              >
                {COURIER_PROVIDERS_UI.map((provider) => (
                  <option key={provider.value} value={provider.value}>
                    {bn ? provider.labelBn : provider.value}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <Input
                label={bn ? 'লেবেল (বাংলা)' : 'Label (Bangla)'}
                maxLength={60}
                value={courierDraft.labelBn}
                onChange={(e) => patchCourierDraft({ labelBn: e.target.value })}
              />
              <Input
                label={bn ? 'ট্র্যাকিং URL টেমপ্লেট' : 'Tracking URL template'}
                maxLength={300}
                placeholder="https://track.example.com/?id={tracking}"
                value={courierDraft.trackingUrlTemplate ?? ''}
                onChange={(e) => patchCourierDraft({ trackingUrlTemplate: e.target.value })}
              />
              <label className="block text-sm font-medium text-ink">
                {bn ? 'API মোড' : 'API mode'}
                <select
                  className="block w-full mt-1 min-h-[44px] lg:min-h-[38px] text-base lg:text-sm border border-border rounded-[var(--radius-sm)] p-2 bg-bg text-ink"
                  value={courierDraft.apiMode}
                  onChange={(e) =>
                    patchCourierDraft({ apiMode: e.target.value as CourierApiMode })
                  }
                >
                  <option value="none">none</option>
                  <option value="manual">manual</option>
                  <option value="rest">rest</option>
                  <option value="webhook">webhook</option>
                </select>
              </label>
              <Input
                label={bn ? 'কী-এর নাম (কমা দিয়ে)' : 'Key names (comma separated)'}
                value={courierDraft.credentialKeyNames.join(', ')}
                onChange={(e) =>
                  patchCourierDraft({
                    credentialKeyNames: e.target.value
                      .split(',')
                      .map((name) => name.trim())
                      .filter(Boolean)
                      .slice(0, 20),
                  })
                }
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border">
              <label className="flex items-center gap-2 text-sm font-medium text-ink min-h-[44px]">
                <input
                  type="checkbox"
                  className="h-5 w-5"
                  checked={courierDraft.isActive}
                  onChange={(e) => patchCourierDraft({ isActive: e.target.checked })}
                />
                {bn ? 'সক্রিয়' : 'Active'}
              </label>
              <Button
                type="button"
                variant="primary"
                size="md"
                onClick={handleSaveCourier}
                disabled={savingCourier}
                className="min-h-[44px] lg:min-h-[38px]"
              >
                {savingCourier
                  ? bn
                    ? 'সেভ হচ্ছে…'
                    : 'Saving…'
                  : bn
                  ? 'কুরিয়ার সেভ করুন'
                  : 'Save courier'}
              </Button>
            </div>
          </Card>

          <Card surface="bg" padding="md" className="space-y-4 print:hidden">
            <div className="border-b border-border pb-2">
              <h2 className="text-base font-bold text-ink flex items-center gap-2">
                <Sliders className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                <span>
                  {bn
                    ? 'প্রিন্ট টেমপ্লেট ও লেবেল কনফিগারেশন'
                    : 'Print template & label configuration'}
                </span>
              </h2>
              <p className="text-xs text-muted">
                {bn
                  ? 'ইনভয়েসের প্রতিটি অংশের শিরোনাম, পেপার সাইজ এবং গ্রাহক ফুটনোট নিয়ন্ত্রণ করুন।'
                  : 'Configure copy headings, default paper size, height targets, and customer footnotes.'}
              </p>
            </div>

            <form onSubmit={handleSaveTemplateConfig} className="space-y-4">
              <label
                htmlFor={`${idPrefix}-tpl-default-mode`}
                className="block text-sm font-medium text-ink"
              >
                {bn ? 'ডিফল্ট কাগজ' : 'Default paper'}
                <select
                  id={`${idPrefix}-tpl-default-mode`}
                  className="block w-full mt-1 min-h-[44px] lg:min-h-[38px] text-base lg:text-sm border border-border rounded-[var(--radius-sm)] p-2 bg-bg text-ink"
                  value={printConfig.defaultMode}
                  onChange={(e) =>
                    setPrintConfig((p) => ({
                      ...p,
                      defaultMode: e.target.value as PrintTemplateConfig['defaultMode'],
                    }))
                  }
                >
                  <option value="a4_3part">
                    {bn ? 'A4 — ৩ অংশ' : 'A4 — 3 parts'}
                  </option>
                  <option value="thermal_4x6">
                    {bn ? '৪ × ৬ ইঞ্চি — থার্মাল' : '4 × 6 inch — Thermal'}
                  </option>
                </select>
              </label>

              <p className="text-xs text-muted">
                {bn
                  ? 'অংশের উচ্চতা লক্ষ্য হিসেবে ব্যবহৃত হয় (৬০–১২০ মিমি)। তথ্য স্পষ্টভাবে এক পাতায় না ধরলে প্রিন্ট বন্ধ হবে—কম অংশ বেছে আলাদা কপি প্রিন্ট করুন।'
                  : 'Part heights are targets (60–120 mm). If the content cannot fit legibly on one page, printing stops; select fewer parts and print separate copies.'}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Input
                  label={
                    bn ? 'Part 1 শিরোনাম (গ্রাহক কপি — বাংলা)' : 'Part 1 Bangla title (Customer)'
                  }
                  required
                  minLength={2}
                  maxLength={100}
                  value={printConfig.part1TitleBn}
                  onChange={(e) =>
                    setPrintConfig((p) => ({
                      ...p,
                      part1TitleBn: e.target.value,
                    }))
                  }
                />
                <Input
                  label={
                    bn ? 'Part 2 শিরোনাম (কুরিয়ার স্টিকার — বাংলা)' : 'Part 2 Bangla title (Courier)'
                  }
                  required
                  minLength={2}
                  maxLength={100}
                  value={printConfig.part2TitleBn}
                  onChange={(e) =>
                    setPrintConfig((p) => ({
                      ...p,
                      part2TitleBn: e.target.value,
                    }))
                  }
                />
                <Input
                  label={
                    bn ? 'Part 3 শিরোনাম (ইন্টারনাল কপি — বাংলা)' : 'Part 3 Bangla title (Internal)'
                  }
                  required
                  minLength={2}
                  maxLength={100}
                  value={printConfig.part3TitleBn}
                  onChange={(e) =>
                    setPrintConfig((p) => ({
                      ...p,
                      part3TitleBn: e.target.value,
                    }))
                  }
                />

                {([1, 2, 3] as const).map((part) => {
                  const key = `part${part}TitleEn` as
                    | 'part1TitleEn'
                    | 'part2TitleEn'
                    | 'part3TitleEn';
                  return (
                    <Input
                      key={key}
                      label={
                        bn
                          ? `Part ${part} ইংরেজি শিরোনাম`
                          : `Part ${part} English title`
                      }
                      required
                      minLength={2}
                      maxLength={100}
                      value={printConfig[key]}
                      onChange={(e) =>
                        setPrintConfig((p) => ({ ...p, [key]: e.target.value }))
                      }
                    />
                  );
                })}

                <Input
                  label={bn ? 'Part 1 উচ্চতা (mm)' : 'Part 1 height (mm)'}
                  type="number"
                  min={60}
                  max={120}
                  required
                  value={heightDrafts.part1HeightMm}
                  onChange={(e) =>
                    setHeightDrafts((d) => ({ ...d, part1HeightMm: e.target.value }))
                  }
                  onBlur={() => {
                    const clamped = clampHeightMm(heightDrafts.part1HeightMm, 95);
                    setHeightDrafts((d) => ({ ...d, part1HeightMm: String(clamped) }));
                    setPrintConfig((p) => ({ ...p, part1HeightMm: clamped }));
                  }}
                />
                <Input
                  label={bn ? 'Part 2 উচ্চতা (mm)' : 'Part 2 height (mm)'}
                  type="number"
                  min={60}
                  max={120}
                  required
                  value={heightDrafts.part2HeightMm}
                  onChange={(e) =>
                    setHeightDrafts((d) => ({ ...d, part2HeightMm: e.target.value }))
                  }
                  onBlur={() => {
                    const clamped = clampHeightMm(heightDrafts.part2HeightMm, 95);
                    setHeightDrafts((d) => ({ ...d, part2HeightMm: String(clamped) }));
                    setPrintConfig((p) => ({ ...p, part2HeightMm: clamped }));
                  }}
                />
                <Input
                  label={bn ? 'Part 3 উচ্চতা (mm)' : 'Part 3 height (mm)'}
                  type="number"
                  min={60}
                  max={120}
                  required
                  value={heightDrafts.part3HeightMm}
                  onChange={(e) =>
                    setHeightDrafts((d) => ({ ...d, part3HeightMm: e.target.value }))
                  }
                  onBlur={() => {
                    const clamped = clampHeightMm(heightDrafts.part3HeightMm, 95);
                    setHeightDrafts((d) => ({ ...d, part3HeightMm: String(clamped) }));
                    setPrintConfig((p) => ({ ...p, part3HeightMm: clamped }));
                  }}
                />

                <div className="sm:col-span-3">
                  <Input
                    label={
                      bn ? 'গ্রাহক ফুটার টার্মস / নোট' : 'Customer invoice footer terms / note'
                    }
                    maxLength={300}
                    value={printConfig.footerNoteBn}
                    onChange={(e) =>
                      setPrintConfig((p) => ({
                        ...p,
                        footerNoteBn: e.target.value,
                      }))
                    }
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-sm font-medium text-ink">
                  <label htmlFor={`${idPrefix}-tpl-checklist`}>
                    {bn
                      ? 'প্যাকিং চেকলিস্ট (প্রতি লাইনে একটি, সর্বোচ্চ ২০টি)'
                      : 'Packing checklist (one item per line, max 20)'}
                  </label>
                  <span className="font-mono text-xs text-muted">
                    {formatLocaleNumber(
                      printConfig.checklistItemsBn.filter((l) => l.trim().length > 0).length,
                      locale
                    )}
                    /{formatLocaleNumber(20, locale)}
                  </span>
                </div>
                <textarea
                  id={`${idPrefix}-tpl-checklist`}
                  className="block w-full text-base lg:text-sm border border-border rounded-[var(--radius-sm)] p-2 bg-bg text-ink"
                  rows={5}
                  value={printConfig.checklistItemsBn.join('\n')}
                  onChange={(e) =>
                    setPrintConfig((p) => ({
                      ...p,
                      checklistItemsBn: e.target.value.split('\n'),
                    }))
                  }
                />
              </div>

              <div className="flex justify-end pt-2 border-t border-border">
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  disabled={savingConfig}
                  className="min-h-[44px] lg:min-h-[38px]"
                >
                  {savingConfig
                    ? bn
                      ? 'সেভ হচ্ছে…'
                      : 'Saving…'
                    : bn
                    ? 'সেটিংস সেভ করুন'
                    : 'Save settings'}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* ====================================================================
          SUB-TAB 3: PRINT HISTORY & AUDIT LOGS (প্রিন্ট ইতিহাস)
         ==================================================================== */}
      {activeSubTab === 'history' && (
        <div
          role="tabpanel"
          id={`${idPrefix}-panel-history`}
          aria-labelledby={`${idPrefix}-tab-history`}
        >
          {isSuperAdmin && <Card surface="bg" padding="md" className="space-y-3 print:hidden mb-4">
            <h2 className="font-bold text-ink">{bn ? 'অর্ডারভিত্তিক PDF সংস্করণ' : 'Order PDF versions'}</h2>
            <p className="text-xs text-muted">{bn ? 'অর্ডার নম্বর দিয়ে সংরক্ষিত PDF তৈরির ইতিহাস দেখুন। এটি PDF ফাইল পুনরুদ্ধার নয়।' : 'Find stored PDF generation history by order number. Original PDF files are not stored here.'}</p>
            <div className="flex flex-wrap items-end gap-2">
              <Input label={bn ? 'অর্ডার নম্বর' : 'Order number'} value={historyOrder} maxLength={64} onChange={(e) => setHistoryOrder(e.target.value)} />
              <Button type="button" disabled={historyLoading || !historyOrder.trim()} onClick={() => void loadArchivedHistory()}>{bn ? 'ইতিহাস খুঁজুন' : 'Find history'}</Button>
            </div>
            {historyError && <p role="alert" className="text-xs text-danger">{historyError}</p>}
            {historySearched && !historyEntries.length && <p className="text-xs text-muted">{bn ? 'এই অর্ডারের কোনো PDF সংস্করণ নেই।' : 'No PDF versions found for this order.'}</p>}
            {historyEntries.length > 0 && <ul className="space-y-2 text-xs">
              {historyEntries.map((entry) => <li key={entry.snapshotId} className="rounded border border-border p-2">
                <p className="font-semibold text-ink">{bn ? 'সংস্করণ' : 'Version'} {entry.version} · {entry.copyType}</p>
                <p className="break-all text-muted">{entry.fileName}</p>
                <p className="text-muted">{formatAuditTimestamp(entry.createdAt, locale)} · {entry.createdByUsername}</p>
              </li>)}
            </ul>}
            {historyCursor && <Button type="button" variant="outline" disabled={historyLoading} onClick={() => void loadArchivedHistory(true)}>{bn ? 'আরও দেখুন' : 'Load more'}</Button>}
          </Card>}
          <Card surface="bg" padding="md" className="space-y-4 print:hidden">
            <div className="border-b border-border pb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-ink flex items-center gap-2">
                  <History className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                  <span>
                    {bn
                      ? 'প্রিন্ট ইতিহাস ও অডিট লগ'
                      : 'Print history and audit log'}
                  </span>
                </h2>
                <p className="text-xs text-muted">
                  {bn
                    ? 'বর্তমান কিউর অর্ডারগুলোর প্রিন্ট অনুরোধ, সময় ও অপারেটর তথ্য; ডায়ালগ বাতিল করলেও অনুরোধ গণনা হয়।'
                    : 'Print requests, timestamps, and operators for orders in the current queue, including cancelled dialogs.'}
                </p>
              </div>
              <Badge status="neutral">
                {bn ? 'মোট রেকর্ড:' : 'Total records:'}{' '}
                {formatLocaleNumber(printedHistorySlips.length, locale)}
              </Badge>
            </div>

            {printedHistorySlips.length === 0 ? (
              <div className="py-10 px-4 text-center rounded-[var(--radius-md)] border border-dashed border-border bg-surface/40 space-y-2">
                <History className="w-6 h-6 text-muted mx-auto" aria-hidden="true" />
                <p className="text-sm font-semibold text-ink">
                  {bn
                    ? 'এখনো কোনো প্রিন্ট রেকর্ড নেই'
                    : 'No print requests recorded yet'}
                </p>
                <p className="text-xs text-muted max-w-md mx-auto">
                  {bn
                    ? 'প্রিন্ট কিউ থেকে যেকোনো অর্ডার প্রিন্ট করলে এখানে প্রিন্ট কাউন্ট, সময় এবং অপারেটরের নাম স্বয়ংক্রিয়ভাবে যুক্ত হবে।'
                    : 'Once an operator prints an order from the Print queue, the print count, timestamp, and operator audit trail will appear here.'}
                </p>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => setActiveSubTab('queue')}
                    className="min-h-[44px] lg:min-h-[36px] px-3.5 py-1.5 rounded-[var(--radius-sm)] bg-ink text-bg text-xs font-semibold hover:opacity-90 cursor-pointer"
                  >
                    {bn ? 'প্রিন্ট কিউতে যান' : 'Go to Print queue'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {printedHistorySlips.map((slip) => {
                  const p12 = slip.customerAndCourierPart;
                  const count = getSlipPrintCount(slip);
                  const isReprint = getSlipReprintWarning(slip);

                  return (
                    <div
                      key={slip.orderNo}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 font-mono font-bold text-ink">
                          <span>{p12.orderNo}</span>
                          <Badge status={isReprint ? 'warning' : 'neutral'}>
                            {formatLocaleNumber(count, locale)}{' '}
                            {bn ? 'টি প্রিন্ট অনুরোধ' : count === 1 ? 'print request' : 'print requests'}
                          </Badge>
                        </div>
                        <p className="text-muted">
                          {bn ? 'গ্রাহক:' : 'Customer:'} {p12.customerName} ({p12.customerPhone}) —{' '}
                          {localizedField(p12, 'districtNameBn', locale)}
                        </p>
                        {(slip.lastPrintedAt || slip.lastPrintedBy) && (
                          <p className="font-mono text-[11px] text-muted">
                            {bn ? 'সর্বশেষ প্রিন্ট:' : 'Last printed:'}{' '}
                            {formatAuditTimestamp(slip.lastPrintedAt, locale)}
                            {slip.lastPrintedBy
                              ? ` · @${slip.lastPrintedBy}${
                                  slip.lastPrintedRole ? ` (${slip.lastPrintedRole})` : ''
                                }`
                              : ''}
                          </p>
                        )}
                        {slip.printEvents && slip.printEvents.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {slip.printEvents.slice(0, 3).map((evt, idx) => (
                              <span
                                key={`${slip.orderNo}-evt-${idx}`}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-surface font-mono text-[10px] text-muted"
                              >
                                <span className="text-ink font-semibold">
                                  {formatPrintEventLabel(evt.actionCode, locale)}
                                </span>
                                <span>· @{evt.actorUsername}</span>
                                <span>· {formatAuditTimestamp(evt.createdAt, locale)}</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] self-start sm:self-auto shrink-0">
                        <span>
                          {bn ? 'কুরিয়ার:' : 'Courier:'} {p12.courierProvider.toUpperCase()}
                          {p12.trackingCode ? ` (${p12.trackingCode})` : ''}
                        </span>
                        <span className="font-bold text-ink">
                          COD: {formatPoishaToBdt(p12.codCollectablePoisha, locale)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            setCourierFilter('ALL');
                            setSelectedOrderNos([slip.orderNo]);
                            setActiveSubTab('queue');
                          }}
                          className="min-h-[44px] lg:min-h-[34px] px-3 py-1 rounded bg-surface border border-border text-ink hover:border-ink font-semibold cursor-pointer"
                        >
                          {bn ? 'পুনরায় প্রিন্ট করুন' : 'Reprint'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      )}
    </section>
  );
}
