'use client';
import { nativePrintName } from '@/lib/admin/native-print-name';
import { localizedField } from '@/lib/i18n/ui-text';
import { LocalizedText } from '@/components/ui/localized-text';


// src/components/admin/print-engine-panel.tsx
// Module B & O: A4 order print engine
// Features:
//   1. Clean 3-Tab Layout: Print Queue (প্রিন্ট কিউ), Template Settings (টেম্পলেট সেটিংস), Print History (প্রিন্ট হিস্ট্রি)
//   2. Advanced Sorting: Order Date (Newest/Oldest), Highest COD, District, Courier
//   3. Direct browser print for A4 order documents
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
  RefreshCw,
  Search,
  ArrowUpDown,
  History,
  ListFilter,
  Package,
  MapPin,
  FileText,
  SlidersHorizontal,
  Wheat,
  Leaf,
  Sprout,
} from 'lucide-react';
import type {
  OrderPrintSlipBundle,
  PrintTemplateConfig,
} from '@/lib/admin/phase4b-service';
import type { OrderPackagingRecord } from '@/types/domain';
export type PackagingRecordUI = OrderPackagingRecord;
import { formatPoishaToBdt } from '@/lib/money';
import {
  formatPrintAddressRouteHint,
  formatPrintAddressStructured,
} from '@/lib/admin/print-address';
import type { PublicSafeSiteSettingsDTO } from '@/lib/db/repository';
import { safeStoreUrl } from '@/lib/storefront/storefront-config';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { Badge, Button, Card, FunctionInfoBadge, Input } from '../ui/primitives';
import { MAX_PDF_BATCH_ORDERS, pdfBatchOrderNos, selectedVisibleOrders } from './print-queue';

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

function humanizeEnumFallback(value: string | undefined): string {
  if (!value || !value.trim()) return '—';
  const cleaned = value.trim();
  if (/^[A-Za-z0-9_]+$/.test(cleaned)) {
    return cleaned
      .split('_')
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
      .join(' ');
  }
  return cleaned;
}

function formatPaymentStatusLabel(status: string | undefined, locale: 'bn' | 'en'): string {
  const bn = locale === 'bn';
  switch ((status ?? '').trim().toLowerCase()) {
    case 'paid':
    case 'paid_verified':
      return bn ? 'পরিশোধিত' : 'Paid';
    case 'partial':
    case 'partial_verified':
      return bn ? 'আংশিক পরিশোধিত' : 'Partial Paid';
    case 'unpaid':
      return bn ? 'বকেয়া' : 'Unpaid';
    case 'pending':
    case 'pending_verification':
      return bn ? 'অপেক্ষমাণ' : 'Pending Verification';
    case 'under_review':
      return bn ? 'পর্যালোচনাধীন' : 'Under Review';
    case 'refunded':
      return bn ? 'ফেরত' : 'Refunded';
    case 'failed':
      return bn ? 'ব্যর্থ' : 'Failed';
    case 'cancelled':
      return bn ? 'বাতিল' : 'Cancelled';
    default:
      return humanizeEnumFallback(status);
  }
}

function formatCourierProviderLabel(provider: string | undefined, locale: 'bn' | 'en'): string {
  const bn = locale === 'bn';
  switch ((provider ?? '').trim().toLowerCase()) {
    case 'bd_post':
      return bn ? 'বাংলাদেশ পোস্ট' : 'Bangladesh Post';
    case 'pathao':
      return bn ? 'পাঠাও' : 'Pathao';
    case 'steadfast':
      return bn ? 'স্টেডফাস্ট' : 'Steadfast';
    case 'redx':
      return bn ? 'রেডএক্স' : 'RedX';
    case 'carrybee':
      return bn ? 'ক্যারিবি' : 'CarryBee';
    case 'paperfly':
      return bn ? 'পেপারফ্লাই' : 'Paperfly';
    case 'ecourier':
      return bn ? 'ই-কুরিয়ার' : 'eCourier';
    case 'sundarban':
      return bn ? 'সুন্দরবন কুরিয়ার' : 'Sundarban Courier';
    case 'sa_paribahan':
      return bn ? 'এস এ পরিবহন' : 'SA Paribahan';
    case 'manual':
      return bn ? 'ম্যানুয়াল কুরিয়ার' : 'Manual Courier';
    default:
      return humanizeEnumFallback(provider);
  }
}

function formatBdPostServiceLabelUi(value: string | undefined): string {
  switch ((value ?? '').trim().toUpperCase()) {
    case 'VPP_PARCEL':
      return 'VPP Parcel';
    case 'REGISTERED_PARCEL':
      return 'Registered Parcel';
    case 'GEP':
      return 'GEP Parcel';
    case 'EMS_DAK':
      return 'EMS Dak';
    default:
      return humanizeEnumFallback(value);
  }
}

function formatOrderSourceLabel(source: string | undefined, locale: 'bn' | 'en'): string {
  const bn = locale === 'bn';
  switch ((source ?? '').trim().toLowerCase()) {
    case 'phone_call':
    case 'phone':
      return bn ? 'ফোন অর্ডার' : 'Phone Order';
    case 'storefront':
    case 'web':
      return bn ? 'ওয়েবসাইট অর্ডার' : 'Website Order';
    case 'facebook':
      return bn ? 'ফেসবুক অর্ডার' : 'Facebook Order';
    case 'messenger':
      return bn ? 'মেসেঞ্জার অর্ডার' : 'Messenger Order';
    case 'whatsapp':
      return bn ? 'হোয়াটসঅ্যাপ অর্ডার' : 'WhatsApp Order';
    case 'admin_manual':
    case 'manual':
      return bn ? 'ম্যানুয়াল অর্ডার' : 'Manual Order';
    case 'pos':
      return bn ? 'পিওএস অর্ডার' : 'POS Order';
    default:
      return humanizeEnumFallback(source);
  }
}

function isCallStatusPending(status: string | undefined): boolean {
  const key = (status ?? '').trim().toLowerCase();
  return !key || key === 'pending' || key === 'not_called' || key === 'unconfirmed';
}

const FRAGILE_LIQUID_UI_PATTERN =
  /\b(honey|glass|jar|oil|ghee|liquid|fragile|bottle|ceramic|syrup|vinegar|molasses|perfume|attar|serum)\b|মধু|কাঁচ|কাচ|বয়াম|বয়াম|তেল|ঘি|তরল|ভঙ্গুর|বোতল|সিরামিক|গুড়|গুড়|ভিনেগার|আতর|গোলাপজল/iu;

function isFragileOrLiquidUi(
  items: ReadonlyArray<{ productNameBn?: string; variantTitleBn?: string }>,
): boolean {
  return items.some((item) =>
    FRAGILE_LIQUID_UI_PATTERN.test([item.productNameBn, item.variantTitleBn].filter(Boolean).join(' ')),
  );
}

function normalizeBrandUi(raw: string): string {
  return raw.replace(/पंचবিন্দু/g, 'পঞ্চবিন্দু');
}

function formatCallStatusLabel(status: string | undefined, locale: 'bn' | 'en'): string {
  const bn = locale === 'bn';
  switch ((status ?? '').trim().toLowerCase()) {
    case 'confirmed_yes':
      return bn ? 'নিশ্চিত (হ্যাঁ)' : 'Confirmed';
    case 'unreachable':
      return bn ? 'ফোনে পাওয়া যায়নি' : 'Unreachable';
    case 'pending':
      return bn ? 'অপেক্ষমাণ' : 'Pending';
    case 'cancelled_by_customer':
      return bn ? 'গ্রাহক বাতিল করেছেন' : 'Cancelled by customer';
    default:
      return humanizeEnumFallback(status);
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

/**
 * Numeric input that keeps an empty box empty while the operator is typing.
 * `Number('')` is 0, so binding a number state straight to `value` snaps a cleared
 * field back to "0" before a new number can be typed. The draft string is committed
 * on every keystroke; blur restores the committed value if the box was left empty.
 */
function DraftNumberInput({
  value,
  onCommit,
  className,
  ...rest
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  value: number;
  onCommit: (next: number) => void;
}) {
  const [draft, setDraft] = React.useState(String(value));
  React.useEffect(() => {
    // Follow external changes (load, reset) without fighting the operator's typing.
    setDraft((current) => (current.trim() === '' || Number(current) === value ? current : String(value)));
  }, [value]);
  const commit = (raw: string) => {
    const parsed = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(parsed)) onCommit(parsed);
  };
  return (
    <input
      {...rest}
      type="number"
      className={className}
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value);
        commit(e.target.value);
      }}
      onBlur={() => {
        if (draft.trim() === '' || !Number.isFinite(Number(draft))) setDraft(String(value));
      }}
    />
  );
}

export async function executeNativeSlipPrint({
  printableEl,
  locale,
  orderNos = [],
  includeInternal = false,
}: {
  printableEl: HTMLElement;
  locale: 'bn' | 'en';
  orderNos?: string[];
  includeInternal?: boolean;
}): Promise<void> {
  const printTitle = nativePrintName(orderNos, includeInternal);
  const originalTitle = document.title;
  let titleChanged = false;
  let frame: HTMLIFrameElement | null = null;
  let cleanupTimer: ReturnType<typeof setTimeout> | null = null;
  const cleanup = () => {
    if (cleanupTimer !== null) {
      clearTimeout(cleanupTimer);
      cleanupTimer = null;
    }
    if (titleChanged && document.title === printTitle) document.title = originalTitle;
    titleChanged = false;
    frame?.remove();
    frame = null;
  };
  try {
    frame = document.createElement('iframe');
    frame.setAttribute('title', 'Print preview');
    Object.assign(frame.style, {
      position: 'fixed',
      width: '210mm',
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
    doc.title = printTitle;
    // Production uses linked, cacheable CSS; development injects <style> tags.
    // Never print a partially styled document if a production stylesheet is slow
    // or fails. External font CSS is unnecessary: the print faces are local below.
    const styles = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'));
    const waits = styles.map((node) => {
      const clone = node.cloneNode(true) as HTMLElement;
      if (clone instanceof HTMLLinkElement) {
        const source = node as HTMLLinkElement;
        if (new URL(source.href, document.baseURI).origin !== location.origin || source.disabled) return Promise.resolve();
        clone.href = source.href;
        return new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('Print stylesheet timed out')), 15000);
          clone.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
          clone.addEventListener('error', () => { clearTimeout(timer); reject(new Error('Print stylesheet failed')); }, { once: true });
          doc.head.appendChild(clone);
        });
      }
      doc.head.appendChild(clone);
      return Promise.resolve();
    });
    const pageStyle = doc.createElement('style');
    const paperWidthMm = 210;
    const paperHeightMm = 297;
    const supportsZoom =
      typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('zoom', '1');
    // Apply the same physical layout in the hidden frame and at print time so
    // measurement is meaningful. Each sheet is measured separately; never clip data.
    const sheetScaleRule = supportsZoom
      ? `width: ${paperWidthMm}mm !important; zoom: var(--print-scale, 1);`
      : `width: ${paperWidthMm}mm !important; transform: scale(var(--print-scale, 1)); transform-origin: top left;`;
    pageStyle.textContent = `@page { size: A4 portrait; margin: 0; }
      @font-face { font-family: PBPrintLatin; src: url('${new URL(`${import.meta.env.BASE_URL}fonts/print/noto-sans-latin.woff2`, document.baseURI).href}') format('woff2'); font-weight: 400; }
      @font-face { font-family: PBPrintBengali; src: url('${new URL(`${import.meta.env.BASE_URL}fonts/print/noto-sans-bengali.woff2`, document.baseURI).href}') format('woff2'); font-weight: 400; }
      html, body { margin: 0 !important; padding: 0 !important; background: white !important; font-size: 16px !important; -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
      .print-slips { margin: 0 !important; padding: 0 !important; }
      .print-slips, .print-slips * { font-family: PBPrintLatin, PBPrintBengali, sans-serif !important; }
      .print-slips > * { margin-block: 0 !important; }
      .print-customer-sheet > * { margin-block: 0 !important; }
      .print-customer-sheet > :not(:first-child) { margin-block-start: 6px !important; }
      .print-layout-12 { display: grid !important; grid-template-columns: repeat(12, minmax(0, 1fr)) !important; }
      .print-col-3 { grid-column: span 3 / span 3 !important; }
      .print-col-4 { grid-column: span 4 / span 4 !important; }
      .print-col-5 { grid-column: span 5 / span 5 !important; }
      .print-col-7 { grid-column: span 7 / span 7 !important; }
      .print-col-8 { grid-column: span 8 / span 8 !important; }
      .print-col-12 { grid-column: span 12 / span 12 !important; }
      .print-summary-grid { grid-template-columns: repeat(3, minmax(0, 1fr)) !important; }
      .print-brand-title { font-size: 14px !important; }
      .print-cod-amount { font-size: 18px !important; }
      .print-a4-sheet { box-sizing: border-box; ${sheetScaleRule} max-width: none !important; height: auto !important; min-height: 0 !important; margin: 0 !important; padding: 4mm !important; border: 0 !important; display: block !important; break-after: page; page-break-after: always; overflow: visible !important; }
      .print-a4-sheet:last-child { break-after: auto; page-break-after: auto; }
      .print-slip-part { box-sizing: border-box; min-height: 0 !important; }
      .print-customer-part { background: #fafaf5 !important; border: 1.5px solid #14532d !important; box-shadow: inset 0 0 0 2px #fafaf5, inset 0 0 0 3px rgba(139, 94, 60, 0.45) !important; }
      .print-customer-part thead tr, .print-bamboo-thead { background-color: #e6d3b3 !important; background-image: repeating-linear-gradient(45deg, rgba(139, 94, 60, 0.14) 0 1px, transparent 1px 6px), repeating-linear-gradient(-45deg, rgba(194, 156, 107, 0.18) 0 1px, transparent 1px 6px) !important; color: #14261c !important; }
      .print-customer-part, .print-courier-part { break-inside: avoid; }
      .print-internal-section { break-inside: avoid; page-break-inside: avoid; }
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
    try {
      await Promise.all(waits);
    } catch {
      throw new Error(locale === 'bn'
        ? 'প্রিন্টের স্টাইল লোড হয়নি। ইন্টারনেট সংযোগ যাচাই করে আবার চেষ্টা করুন।'
        : 'Print styles could not be loaded. Check your connection and try again.');
    }
    if (doc.fonts) {
      try {
        const loaded = await Promise.all([
          doc.fonts.load('12px PBPrintLatin', 'Order 123'),
          doc.fonts.load('12px PBPrintBengali', 'বাংলা'),
        ]);
        if (loaded.some((faces) => faces.length === 0)) throw new Error('Print fonts unavailable');
        await doc.fonts.ready;
      } catch {
        throw new Error(locale === 'bn'
          ? 'প্রিন্টের ফন্ট লোড হয়নি। ইন্টারনেট সংযোগ যাচাই করে আবার চেষ্টা করুন।'
          : 'Print fonts could not be loaded. Check your connection and try again.');
      }
    }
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
      doc.querySelectorAll<HTMLElement>('.print-a4-sheet')
    );
    for (const sheet of sheets) {
      const isInternalAutoFlow = sheet.classList.contains('print-internal-sheet');
      if (isInternalAutoFlow) {
        // Part 3 fits compactly on Page 2 by default and auto-flows cleanly across continuation pages if many items/suppliers exist.
        sheet.style.setProperty('--print-scale', '1');
        continue;
      }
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
            ? 'এই পাতায় তথ্য বেশি। কোনো তথ্য না কেটে অতিরিক্ত পাতায় পেতে PDF ডাউনলোড করুন।'
            : 'This page has too much content to fit legibly. Download the PDF for continuation pages; no information was clipped.'
        );
      }
    }
    win.onafterprint = cleanup;
    document.title = printTitle;
    titleChanged = true;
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
  visibleParts: boolean[];
  printConfig: PrintTemplateConfig;
  printDesign?: PdfDesignConfigDTO;
  siteSettings: PublicSafeSiteSettingsDTO;
  locale: 'bn' | 'en';
  isSuperAdmin: boolean;
  isVendor: boolean;
  containerRef: React.RefObject<HTMLDivElement | null>;
}

/** Each detachable section identifies the actual order and its Bangladesh-time date. */
function PrintOrderIdentity({ orderNo, createdAt, locale }: { orderNo: string; createdAt: string; locale: 'bn' | 'en' }) {
  const date = new Date(createdAt);
  const formatted = Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat(locale === 'bn' ? 'bn-BD' : 'en-GB', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka',
  }).format(date);
  return <div className="print-order-identity flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[10px] text-slate-900">
    <span className="font-mono font-bold break-all">{locale === 'bn' ? 'অর্ডার:' : 'Order:'} {orderNo}</span>
    <span className="font-mono text-slate-600">{locale === 'bn' ? 'অর্ডারের তারিখ:' : 'Order date:'} <time>{formatted}</time></span>
  </div>;
}

function formatPaymentMethodLabel(method: string | undefined, locale: 'bn' | 'en'): string {
  const bn = locale === 'bn';
  switch ((method ?? '').toLowerCase()) {
    case 'cod':
      return bn ? 'ক্যাশ অন ডেলিভারি (COD)' : 'COD';
    case 'bkash_manual':
    case 'bkash':
      return bn ? 'বিকাশ (bKash)' : 'bKash';
    case 'nagad_manual':
    case 'nagak_manual':
    case 'nagad':
      return bn ? 'নগদ (Nagad)' : 'Nagad';
    case 'rocket_manual':
    case 'rocket':
      return bn ? 'রকেট (Rocket)' : 'Rocket';
    case 'bank':
      return bn ? 'ব্যাংক ট্রান্সফার' : 'Bank Transfer';
    case 'card':
      return bn ? 'কার্ড' : 'Card';
    default:
      return method ? method.toUpperCase() : '—';
  }
}

function formatSubmissionStatusLabel(status: string | undefined, locale: 'bn' | 'en'): string {
  const bn = locale === 'bn';
  switch ((status ?? '').toLowerCase()) {
    case 'approved':
      return bn ? 'অনুমোদিত (Approved)' : 'Approved';
    case 'rejected':
      return bn ? 'বাতিল (Rejected)' : 'Rejected';
    case 'pending_verification':
    case 'under_review':
    case 'pending':
      return bn ? 'অপেক্ষমাণ (Pending)' : 'Pending';
    default:
      return status || '—';
  }
}

function formatDhakaDateTime(iso: string | null | undefined, locale: 'bn' | 'en'): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(locale === 'bn' ? 'bn-BD' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Dhaka',
  }).format(d);
}

const DEFAULT_QC_ITEMS_BN = [
  'পণ্যের রং, সাইজ ও কোয়ালিটি যাচাই',
  'বাবল র‍্যাপ ও ওয়াটারপ্রুফ পলি সংযুক্ত',
  'পণ্যের পরিমাণ যাচাই',
  'পণ্য সঠিকভাবে প্যাকিং',
  'পণ্য ও অর্ডারের তথ্য মিলিয়ে দেখা',
];

export function PrintableSlipsDocument({
  slips,
  visibleParts,
  printConfig,
  printDesign,
  siteSettings,
  locale,
  isSuperAdmin,
  isVendor,
  containerRef,
}: PrintableSlipsDocumentProps) {
  const bn = locale === 'bn';
  const designUi = toDesignUI(printDesign);
  const autoSync = printConfig.autoSyncSiteSettings !== false;
  const fallbackBrand =
    (bn ? siteSettings.brandNameBn : siteSettings.brandNameEn) ||
    siteSettings.brandNameBn ||
    siteSettings.brandNameEn ||
    'Panchabindu';
  const logoUrl = siteSettings.storefront?.logoUrl;
  const safePart1H = Number.isFinite(printConfig.part1HeightMm) && printConfig.part1HeightMm >= 60 ? printConfig.part1HeightMm : 98;
  const safePart2H = Number.isFinite(printConfig.part2HeightMm) && printConfig.part2HeightMm >= 60 ? printConfig.part2HeightMm : 98;
  const safePart3H = Number.isFinite(printConfig.part3HeightMm) && printConfig.part3HeightMm >= 60 ? printConfig.part3HeightMm : 98;
  const heightScale = Math.min(1, 275 / Math.max(120, safePart1H + safePart2H));

  const showItemThumb = designUi.fields.itemThumbnail !== false;
  const showItemVariant = designUi.fields.itemVariant !== false;
  const showItemSku = designUi.fields.itemSku !== false;
  const showPart1PaymentRef = printConfig.showPart1PaymentRef !== false;
  const showPart1Policies = printConfig.showPart1Policies !== false;
  const showCourierDeliveryCharge = printConfig.showCourierDeliveryCharge !== false;
  const showPart2ParcelType = printConfig.showPart2ParcelType !== false;
  const showPart3PaymentSubmissions = printConfig.showPart3PaymentSubmissions !== false;
  const showPart3ProfitFormula = printConfig.showPart3ProfitFormula !== false;
  const showPart3QcChecklist = printConfig.showPart3QcChecklist !== false && designUi.showPackaging;
  const showPart3Confirmation = printConfig.showPart3Confirmation !== false;

  const activeChecklist = (printConfig.checklistItemsBn ?? []).filter((item) => item.trim().length > 0);
  const qcChecklistItems = activeChecklist.length > 0 ? activeChecklist : DEFAULT_QC_ITEMS_BN;

  return (
    <div ref={containerRef} className="print-slips space-y-6 print:space-y-0">
      {slips.map((slip) => {
        const p12 = slip.customerAndCourierPart;
        const addressFields = {
          ...p12,
          divisionNameBn: localizedField(p12, 'divisionNameBn', locale),
          districtNameBn: localizedField(p12, 'districtNameBn', locale),
          upazilaNameBn: localizedField(p12, 'upazilaNameBn', locale),
        };
        const structuredAddress = formatPrintAddressStructured(addressFields);
        const address = structuredAddress.fullAddress;
        const invoiceAddress = address;
        const uniqueLandmark = structuredAddress.landmark;
        const uniquePathaoRoute = formatPrintAddressRouteHint(address, [p12.recipientCity, p12.recipientZone]);
        const validTrackingBarcode = /^[\x20-\x7e]{1,80}$/.test((p12.trackingCode || '').trim());
        const barcodeValue = validTrackingBarcode ? p12.trackingCode.trim() : p12.orderNo;
        const totalWeightGrams = p12.totalWeightGrams ?? 0;
        const totalItemsCount = p12.items.reduce((acc, i) => acc + i.quantity, 0);
        const p3 = isSuperAdmin ? slip.internalPart3 : null;

        // Unified synced brand, support phone, and sender address across Part 1 & Part 2
        const syncedBrandName = normalizeBrandUi(
          !autoSync && printConfig.overrideSenderNameBn?.trim()
            ? printConfig.overrideSenderNameBn.trim()
            : (bn ? p12.senderBrandNameBn : p12.senderBrandNameEn) || fallbackBrand,
        );
        const syncedSupportPhone = !autoSync && printConfig.overrideSupportPhone?.trim()
          ? printConfig.overrideSupportPhone.trim()
          : p12.senderSupportPhone || siteSettings.supportPhone || '—';
        const syncedSenderAddress = !autoSync && printConfig.overrideSenderAddressBn?.trim()
          ? printConfig.overrideSenderAddressBn.trim()
          : p12.senderAddressBn || '';
        const returnPolicyText =
          printConfig.returnPolicyBn?.trim() ||
          p12.returnPolicyBn?.trim() ||
          (bn
            ? 'পণ্য গ্রহণের ৭ দিনের মধ্যে আনবক্সিং ভিডিওসহ রিটার্ন বা এক্সচেঞ্জের আবেদন করা যাবে।'
            : 'Return or exchange requests are accepted within 7 days of delivery with an unboxing video.');
        const supportInfoText =
          printConfig.supportInfoBn?.trim() ||
          p12.supportInfoBn?.trim() ||
          (bn
            ? `হেল্পলাইন: ${syncedSupportPhone} (সকাল ১০টা – রাত ১০টা)`
            : `Support helpline: ${syncedSupportPhone} (10 AM – 10 PM)`);
        const rawParcelType =
          p12.parcelTypeBn?.trim() ||
          printConfig.defaultParcelTypeBn?.trim() ||
          'Standard Parcel';
        const parcelTypeLabel = formatBdPostServiceLabelUi(rawParcelType);
        const rawCourierService =
          p12.courierServiceTypeBn?.trim() ||
          p12.bdPostServiceType?.trim() ||
          '';
        const courierServiceLabel = rawCourierService
          ? formatBdPostServiceLabelUi(rawCourierService)
          : formatCourierProviderLabel(p12.courierProvider, locale);
        const courierProviderDisplay = formatCourierProviderLabel(p12.courierProvider, locale);
        const isFragile = p12.isFragileOrLiquid ?? isFragileOrLiquidUi(p12.items);
        const stickerAltPhone =
          p12.customerAlternatePhone?.trim() && p12.customerAlternatePhone.trim() !== p12.customerPhone.trim()
            ? p12.customerAlternatePhone.trim()
            : p12.recipientPhone?.trim() && p12.recipientPhone.trim() !== p12.customerPhone.trim()
              ? p12.recipientPhone.trim()
              : '';
        const safeQrUrl = resolveSafeQrUrl(p12.trackingUrl);

        // A4 Sheet 1: Part 1 (Customer Invoice) + Cut Line + Part 2 (Courier Box Sticker)
        return (
          <React.Fragment key={slip.orderNo}>
          <div
            className="print-a4-sheet print-customer-sheet w-full max-w-[210mm] min-h-[290mm] mx-auto border border-slate-300 bg-white text-slate-900 p-3 sm:p-4 space-y-2.5 print:border-0 print:p-[5mm] print:space-y-1.5 print:break-after-page shadow-xs print:shadow-none"
          >
            {/* ==============================================================
                PART 1: CUSTOMER INVOICE (BOTANICAL HERITAGE OFFICIAL COPY)
               ============================================================== */}
            <div
              className="print-slip-part print-customer-part border-[1.5px] border-[#14532d] rounded-md overflow-hidden bg-[#fafaf5]"
              style={{
                minHeight: `${safePart1H * heightScale}mm`,
                display: visibleParts[0] ? undefined : 'none',
              }}
            >
              {/* 1. Botanical Canopy Invoice Header Band */}
              <div className="bg-[#f5f3ec] border-b-2 border-[#14532d] px-3 py-2 flex items-start justify-between gap-2 relative">
                <div className="flex items-center gap-2.5 min-w-0">
                  {designUi.logoPosition !== 'hidden' && (
                    <div className="relative shrink-0">
                      <PrintBrandMark name={syncedBrandName} logoUrl={logoUrl} />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[8.5px] font-mono text-[#14532d]">
                      <Wheat className="w-3 h-3 text-[#bd821c] shrink-0" aria-hidden="true" />
                      <span className="font-bold uppercase tracking-wide">
                        <LocalizedText source={"PART 1 ·"} area="admin" />{" "}{localizedField(printConfig, "part1TitleBn", locale)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#8b5e3c] font-semibold">
                        <LocalizedText source={"Official Customer Invoice"} area="admin" />
                      </span>
                    </div>
                    <h2 className="print-brand-title text-sm font-bold text-[#14261c] leading-tight mt-0.5 flex items-center gap-1.5">
                      <span>{syncedBrandName}</span>
                      <Leaf className="w-3 h-3 text-[#337a40] shrink-0" aria-hidden="true" />
                    </h2>
                    <p className="text-[9px] font-mono text-[#3d4d44] leading-tight">
                      <LocalizedText source={"হেল্পলাইন:"} area="admin" />{" "}
                      <strong className="text-[#14261c]">{syncedSupportPhone}</strong>
                      {siteSettings.supportEmail ? ` · ${siteSettings.supportEmail}` : ''}
                    </p>
                  </div>
                </div>

                <div className="text-right font-mono tabular-nums space-y-0.5 shrink-0">
                  <div className="flex items-center justify-end gap-1.5">
                    <span className="text-[11px] font-extrabold tracking-wider text-[#14532d] uppercase">
                      INVOICE
                    </span>
                    <Wheat className="w-3 h-3 text-[#bd821c]" aria-hidden="true" />
                  </div>
                  <PrintOrderIdentity orderNo={p12.orderNo} createdAt={p12.createdAt} locale={locale} />
                  {p12.invoiceNo && p12.invoiceNo !== p12.orderNo && (
                    <p className="text-[8.5px] font-semibold text-[#14532d]">
                      {bn ? 'ইনভয়েস নং:' : 'Invoice No:'} {p12.invoiceNo}
                    </p>
                  )}
                  <p className="text-[8.5px] text-[#52635c]">
                    {bn ? 'কুরিয়ার:' : 'Courier:'}{' '}
                    <strong className="text-[#14261c]">{courierProviderDisplay}</strong>
                    {p12.trackingCode ? ` · ${p12.trackingCode}` : ''}
                  </p>
                </div>
              </div>

              {/* 2. Heritage Bamboo & Payment Strip */}
              <div className="bg-[#f4efe4] border-b border-[#d6c8b0] px-3 py-1.5 grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 text-[9px] font-mono tabular-nums">
                <div>
                  <span className="text-[#6d5943] block text-[7.5px] uppercase">{bn ? 'পেমেন্ট মাধ্যম' : 'Payment Method'}</span>
                  <span className="font-bold text-[#14261c]">{formatPaymentMethodLabel(p12.paymentMethod, locale)}</span>
                </div>
                <div>
                  <span className="text-[#6d5943] block text-[7.5px] uppercase">{bn ? 'পেমেন্ট অবস্থা' : 'Payment Status'}</span>
                  <span
                    className={`inline-block font-bold px-1.5 py-0 rounded text-[8.5px] ${
                      p12.paymentStatus === 'paid' || p12.paymentStatus === 'paid_verified' || p12.codCollectablePoisha <= 0
                        ? 'bg-[#e8f7ec] text-[#14532d] border border-[#14532d]/30'
                        : 'bg-[#fef6e4] text-[#8a4d0a] border border-[#bd821c]/40'
                    }`}
                  >
                    {formatPaymentStatusLabel(p12.paymentStatus, locale)}
                  </span>
                </div>
                {showPart1PaymentRef && (
                  <div className="min-w-0">
                    <span className="text-[#6d5943] block text-[7.5px] uppercase">{bn ? 'ট্রানজ্যাকশন আইডি / রেফারেন্স' : 'Payment Reference'}</span>
                    <span className="font-semibold text-[#14261c] break-all">{p12.paymentReference || '—'}</span>
                  </div>
                )}
                <div>
                  <span className="text-[#6d5943] block text-[7.5px] uppercase">{bn ? 'কুরিয়ার সার্ভিস' : 'Courier Service'}</span>
                  <span className="font-bold text-[#14261c]">{courierServiceLabel}</span>
                </div>
              </div>

              {/* 3. Customer Information + 4. Product Details + 5. Order Calculation */}
              <div className="p-2.5 space-y-2">
                <div className="print-layout-12 grid grid-cols-1 sm:grid-cols-12 gap-2.5 text-[10px]">
                  {/* Customer Info Column (Leaf-Topped Cream Card) */}
                  <div className="print-col-4 sm:col-span-4 border border-[#cfc4b0] border-t-2 border-t-[#14532d] rounded p-2 bg-[#f5f3ec] space-y-1">
                    <p className="text-[8.5px] font-mono uppercase tracking-wide text-[#14532d] font-bold border-b border-[#d6c8b0] pb-0.5 flex items-center gap-1">
                      <Leaf className="w-2.5 h-2.5 text-[#337a40] shrink-0" aria-hidden="true" />
                      <LocalizedText source={"প্রাপক ও ঠিকানা (BILL & SHIP TO)"} area="admin" />
                    </p>
                    <p className="font-bold text-[#14261c] text-[11px] leading-snug">{p12.customerName}</p>
                    {p12.customerPublicId && (
                      <p className="font-mono text-[8.5px] font-semibold text-[#14532d]">
                        {bn ? 'গ্রাহক আইডি:' : 'Customer ID:'} {p12.customerPublicId}
                      </p>
                    )}
                    <p className="font-mono font-bold text-[#14261c] text-[9.5px]">
                      <LocalizedText source={"মোবাইল:"} area="admin" />{" "}{p12.customerPhone}
                    </p>
                    {p12.recipientPhone && p12.recipientPhone.trim() !== p12.customerPhone.trim() && (
                      <p className="font-mono font-semibold text-[#14532d] text-[9px]">
                        {bn ? 'প্রাপকের ফোন:' : 'Recipient Phone:'} {p12.recipientPhone}
                      </p>
                    )}
                    <div className="print-delivery-summary rounded border border-[#14532d]/30 bg-white px-2 py-1">
                      <p className="text-[#14261c] text-[9.5px] leading-snug font-medium">{invoiceAddress}</p>
                    </div>
                    <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[8.5px] text-[#52635c] pt-0.5">
                      {structuredAddress.adminRegion && (
                        <div className="col-span-2">
                          <span className="text-[#6d5943]">{bn ? 'বিভাগ/জেলা/উপজেলা:' : 'Region:'}</span>{' '}
                          <span className="text-[#14261c] font-medium">{structuredAddress.adminRegion}</span>
                        </div>
                      )}
                      {structuredAddress.postCode && (
                        <div className="font-mono">
                          <span className="text-[#6d5943]">{bn ? 'পোস্ট কোড:' : 'Post Code:'}</span>{' '}
                          <span className="text-[#14261c] font-semibold">{structuredAddress.postCode}</span>
                        </div>
                      )}
                      {totalWeightGrams > 0 && (
                        <div className="font-mono">
                          <span className="text-[#6d5943]">{bn ? 'ওজন:' : 'Weight:'}</span>{' '}
                          <span className="text-[#14261c] font-semibold">{(totalWeightGrams / 1000).toFixed(2)}kg</span>
                        </div>
                      )}
                    </div>
                    {uniqueLandmark && (
                      <p className="text-[#3d4d44] text-[9px]">
                        <span className="text-[#6d5943]"><LocalizedText source={"ল্যান্ডমার্ক:"} area="admin" /></span>{" "}{uniqueLandmark}
                      </p>
                    )}
                    {p12.specialInstruction && (
                      <p className="text-[#14261c] text-[9px] whitespace-pre-wrap border-t border-[#d6c8b0] pt-1">
                        <strong className="text-[#14532d]">{bn ? 'নির্দেশনা: ' : 'Instructions: '}</strong>{p12.specialInstruction}
                      </p>
                    )}
                  </div>

                  {/* Product Details Table + Order Calculation */}
                  <div className="print-col-8 sm:col-span-8 flex flex-col justify-between space-y-2">
                    <table className="w-full text-left border-collapse text-[9px] tabular-nums border border-[#8b5e3c]/50">
                      <thead>
                        <tr className="print-bamboo-thead text-[#14261c] font-bold">
                          <th className="py-1 px-1.5 w-[20px]">#</th>
                          <th className="py-1 px-1.5">{bn ? 'পণ্য ও বিবরণ' : 'Product'}</th>
                          {showItemVariant && <th className="py-1 px-1.5 w-[72px] tracking-normal font-sans">{bn ? 'রং / সাইজ' : 'Variant'}</th>}
                          {showItemSku && <th className="py-1 px-1.5 w-[64px]">{bn ? 'Public SKU' : 'Public SKU'}</th>}
                          <th className="py-1 px-1 text-center w-[34px]">{bn ? 'পরিমাণ' : 'Qty'}</th>
                          <th className="py-1 px-1.5 text-right w-[56px]">{bn ? 'একক মূল্য' : 'Unit'}</th>
                          <th className="py-1 px-1.5 text-right w-[62px]">{bn ? 'মোট মূল্য' : 'Total'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#dfd5c3]">
                        {p12.items.length === 0 ? (
                          <tr>
                            <td colSpan={5 + (showItemVariant ? 1 : 0) + (showItemSku ? 1 : 0)} className="py-2 px-1.5 text-center text-[#52635c] bg-white">
                              {bn ? 'এই অর্ডারে কোনো পণ্যের লাইন পাওয়া যায়নি।' : 'No item lines recorded for this order.'}
                            </td>
                          </tr>
                        ) : (
                          p12.items.map((item, idx) => (
                            <tr key={idx} className={idx % 2 === 1 ? 'bg-[#f8f6ef]' : 'bg-white'}>
                              <td className="py-1 px-1.5 font-mono text-[#6d5943]">{idx + 1}</td>
                              <td className="py-1 px-1.5">
                                <div className="flex items-center gap-1.5">
                                  {showItemThumb && (
                                    <PrintItemThumb
                                      src={item.imageUrl}
                                      alt={localizedField(item, 'productNameBn', locale)}
                                    />
                                  )}
                                  <span className="font-semibold text-[#14261c] leading-tight">
                                    {localizedField(item, "productNameBn", locale)}
                                  </span>
                                </div>
                              </td>
                              {showItemVariant && (
                                <td className="py-1 px-1.5 text-[#3d4d44] leading-tight">
                                  {localizedField(item, "variantTitleBn", locale) || '—'}
                                </td>
                              )}
                              {showItemSku && (
                                <td className="py-1 px-1.5 font-mono text-[8px] text-[#6d5943]">
                                  {item.publicSku}
                                </td>
                              )}
                              <td className="py-1 px-1 text-center font-mono font-bold text-[#14261c]">
                                {formatLocaleNumber(item.quantity, locale)}
                              </td>
                              <td className="py-1 px-1.5 text-right font-mono text-[#14261c]">
                                {formatPoishaToBdt(item.unitSalePricePoisha, locale)}
                              </td>
                              <td className="py-1 px-1.5 text-right font-mono font-bold text-[#14261c]">
                                {formatPoishaToBdt(item.lineSubtotalPoisha, locale)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>

                    {/* 5. Order Calculation Ledger & Heritage Policies */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                      <div className="sm:col-span-6 text-[8.5px] text-[#52635c] space-y-0.5 leading-snug">
                        {showPart1Policies && (
                          <>
                            <p><strong className="text-[#14532d]">{bn ? 'পণ্য গ্রহণের নির্দেশনা:' : 'Receiving Note:'}</strong> {localizedField(printConfig, "footerNoteBn", locale)}</p>
                            <p><strong className="text-[#14532d]">{bn ? 'রিটার্ন / এক্সচেঞ্জ:' : 'Return / Exchange:'}</strong> {returnPolicyText}</p>
                            <p><strong className="text-[#14532d]">{bn ? 'সহায়তা:' : 'Support:'}</strong> {supportInfoText}</p>
                          </>
                        )}
                        <p className="text-[#14532d] font-medium pt-0.5 flex items-center gap-1">
                          <Sprout className="w-2.5 h-2.5 text-[#337a40] shrink-0" aria-hidden="true" />
                          <span>
                            {bn
                              ? `ধন্যবাদ! ${syncedBrandName}-এর সাথে বাংলার ঐতিহ্যকে ভালোবাসার জন্য।`
                              : `Thank you for choosing ${syncedBrandName} heritage goods.`}
                          </span>
                        </p>
                      </div>
                      <div className="sm:col-span-6 border border-[#8b5e3c]/60 rounded overflow-hidden font-mono tabular-nums text-[9px]">
                        <div className="bg-[#e6d3b3] border-b border-[#8b5e3c]/60 px-2 py-0.5 text-[8px] font-bold text-[#14261c] uppercase">
                          {bn ? 'বিল ও পেমেন্ট হিসাব' : 'Billing Summary'}
                        </div>
                        <div className="divide-y divide-[#e8dfd0] bg-white">
                          <div className="flex justify-between px-2 py-0.5">
                            <span className="text-[#52635c]">{bn ? 'সাবটোটাল' : 'Subtotal'}</span>
                            <span className="font-semibold text-[#14261c]">{formatPoishaToBdt(p12.subtotalPoisha, locale)}</span>
                          </div>
                          {p12.discountPoisha > 0 && (
                            <div className="flex justify-between px-2 py-0.5">
                              <span className="text-[#52635c]">{bn ? 'ডিসকাউন্ট' : 'Discount'}</span>
                              <span className="text-[#b91c1c] font-semibold">-{formatPoishaToBdt(p12.discountPoisha, locale)}</span>
                            </div>
                          )}
                          <div className="flex justify-between px-2 py-0.5">
                            <span className="text-[#52635c]">{bn ? 'ডেলিভারি চার্জ' : 'Delivery Charge'}</span>
                            <span className="text-[#14261c]">{formatPoishaToBdt(p12.deliveryChargePoisha, locale)}</span>
                          </div>
                          {typeof p12.additionalChargePoisha === 'number' && p12.additionalChargePoisha > 0 && (
                            <div className="flex justify-between px-2 py-0.5">
                              <span className="text-[#52635c]">{bn ? 'অতিরিক্ত চার্জ' : 'Additional Charge'}</span>
                              <span className="text-[#14261c]">{formatPoishaToBdt(p12.additionalChargePoisha, locale)}</span>
                            </div>
                          )}
                          <div className="flex justify-between px-2 py-0.5 bg-[#14532d] font-bold text-white">
                            <span>{bn ? 'সর্বমোট প্রদেয়' : 'Total Payable'}</span>
                            <span>{formatPoishaToBdt(p12.totalPayablePoisha, locale)}</span>
                          </div>
                          <div className="flex justify-between px-2 py-0.5">
                            <span className="text-[#52635c]">{bn ? 'অগ্রিম পেমেন্ট' : 'Advance Paid'}</span>
                            <span className="text-[#14261c]">{formatPoishaToBdt(p12.advancePaidPoisha, locale)}</span>
                          </div>
                          {typeof p12.refundAmountPoisha === 'number' && p12.refundAmountPoisha > 0 && (
                            <div className="flex justify-between px-2 py-0.5">
                              <span className="text-[#52635c]">{bn ? 'রিফান্ড সমন্বয়' : 'Refund'}</span>
                              <span className="text-[#b91c1c] font-semibold">-{formatPoishaToBdt(p12.refundAmountPoisha, locale)}</span>
                            </div>
                          )}
                          {p12.codCollectablePoisha <= 0 || p12.paymentStatus === 'paid' || p12.paymentStatus === 'paid_verified' ? (
                            <div className="flex justify-between px-2 py-1 bg-[#e8f7ec] text-[#14532d] font-bold text-[9.5px]">
                              <span>{bn ? 'পরিশোধ অবস্থা (PAID)' : 'Payment Status'}</span>
                              <span>{bn ? 'সম্পূর্ণ পরিশোধিত' : 'PAID IN FULL'}</span>
                            </div>
                          ) : (
                            <div className="flex justify-between px-2 py-1 bg-[#fef6e4] text-[#8a4d0a] font-bold text-[9.5px]">
                              <span>{bn ? 'ডেলিভারিতে প্রদেয় (COD)' : 'COD to Collect'}</span>
                              <span>{formatPoishaToBdt(p12.codCollectablePoisha, locale)}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Grounded Rural Bamboo Strip inside Part 1 */}
              <div className="border-t border-[#8b5e3c]/40 bg-[#f5f3ec]/90 px-3 py-1 flex items-center justify-between text-[7.5px] font-mono text-[#6d5943]">
                <span className="flex items-center gap-1">
                  <Wheat className="w-2.5 h-2.5 text-[#bd821c]" aria-hidden="true" />
                  <span>{syncedBrandName}{syncedSenderAddress ? ` · ${syncedSenderAddress}` : ''}</span>
                </span>
                <span className="flex items-center gap-1">
                  <span>{bn ? 'ক্রেতার অফিসিয়াল কপি' : 'Official Customer Copy'}</span>
                  <Leaf className="w-2.5 h-2.5 text-[#337a40]" aria-hidden="true" />
                </span>
              </div>
            </div>

            {/* CUT LINE 1 */}
            <div
              style={{
                display: visibleParts[0] && visibleParts[1] ? undefined : 'none',
              }}
              className="flex items-center gap-2 text-[8.5px] font-mono text-slate-500 py-0"
            >
              <Scissors className="w-3 h-3 shrink-0" aria-hidden="true" />
              <div className="flex-1 border-t border-dashed border-slate-500" />
              <span><LocalizedText source={"✂ CUT HERE (PART 1 CUSTOMER COPY / PART 2 COURIER BOX LABEL)"} area="admin" /></span>
              <div className="flex-1 border-t border-dashed border-slate-500" />
            </div>

            {/* ==============================================================
                PART 2: COURIER BOX STICKER (COURIER COPY — ZERO COST LEAK)
               ============================================================== */}
            <div
              className="print-slip-part print-courier-part border-2 border-slate-900 rounded-md overflow-hidden bg-white"
              style={{
                minHeight: `${safePart2H * heightScale}mm`,
                display: visibleParts[1] ? undefined : 'none',
              }}
            >
              {/* 1. Sender Information Band (Soft Logistics Blue-Slate Wash) */}
              <div className="bg-blue-50/80 border-b border-slate-300 px-3 py-1.5 flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  {designUi.logoPosition !== 'hidden' && (
                    <PrintBrandMark name={syncedBrandName} logoUrl={logoUrl} compact />
                  )}
                  <div className="leading-tight">
                    <div className="flex flex-wrap items-center gap-x-1.5 text-[8.5px] font-mono text-blue-950">
                      <span className="font-bold uppercase">
                        <LocalizedText source={"PART 2 ·"} area="admin" />{" "}{localizedField(printConfig, "part2TitleBn", locale)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-600">{bn ? 'কুরিয়ার কপি' : 'Courier Copy'}</span>
                    </div>
                    <p className="text-[10px] font-bold text-slate-950">
                      <LocalizedText source={"প্রেরক:"} area="admin" />{" "}{syncedBrandName}{' '}
                      <span className="font-mono font-semibold text-slate-700">
                        ({bn ? 'হেল্পলাইন:' : 'Support:'} {syncedSupportPhone})
                      </span>
                    </p>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-0.5 font-mono text-[9.5px] tabular-nums shrink-0">
                  <div className="flex items-center gap-1.5">
                    {isFragile && (
                      <span className="inline-flex items-center gap-1 font-bold uppercase px-1.5 py-0.5 bg-red-50 text-red-800 border border-red-600 rounded text-[8px]">
                        <AlertTriangle className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                        <span>FRAGILE / LIQUID</span>
                      </span>
                    )}
                    <span className="font-bold px-2 py-0.5 bg-slate-900 text-white rounded">
                      {courierProviderDisplay}
                    </span>
                  </div>
                  <div className="text-[8.5px] text-slate-700 font-semibold">
                    {courierServiceLabel}
                  </div>
                </div>
              </div>

              {/* 2. Order Information Strip */}
              <div className="bg-slate-50 border-b border-slate-200 px-3 py-1 flex flex-wrap items-center justify-between gap-2 font-mono text-[9.5px] tabular-nums">
                <PrintOrderIdentity orderNo={p12.orderNo} createdAt={p12.createdAt} locale={locale} />
                <div className="text-slate-700">
                  <span className="text-slate-500">{bn ? 'ট্র্যাকিং / কনসাইনমেন্ট:' : 'Tracking / Consignment:'}</span>{' '}
                  <strong className="text-slate-950">
                    {p12.trackingCode || p12.consignmentId || '—'}
                    {p12.trackingCode && p12.consignmentId && p12.trackingCode !== p12.consignmentId ? ` · ${p12.consignmentId}` : ''}
                  </strong>
                </div>
              </div>

              {/* 3. Delivery Info + 4. Parcel Info + 5. Barcode/QR + 6. COD Box */}
              <div className="px-2.5 pt-2.5 pb-3.5 print-layout-12 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-stretch">
                {/* Left: Delivery Information */}
                <div className="print-col-5 sm:col-span-5 text-[10px] space-y-1 border-r border-slate-200 pr-2.5">
                  <p className="text-[8px] font-mono uppercase tracking-wide text-slate-500 font-bold">
                    <LocalizedText source={"ডেলিভারি ঠিকানা (DELIVER TO)"} area="admin" />
                  </p>
                  <p className="font-bold text-slate-950 text-[11.5px] leading-tight">
                    <LocalizedText source={"প্রাপক:"} area="admin" />{" "}{p12.customerName}
                  </p>
                  <p className="font-mono font-bold text-slate-950 text-[11px]">
                    <LocalizedText source={"ফোন:"} area="admin" />{" "}{p12.customerPhone}
                  </p>
                  {stickerAltPhone && (
                    <p className="font-mono font-semibold text-slate-800 text-[9.5px]">
                      {bn ? 'বিকল্প ফোন:' : 'Alt Phone:'} {stickerAltPhone}
                    </p>
                  )}
                  <p className="print-full-address rounded border border-slate-300 bg-slate-50 px-2 py-1 text-slate-950 text-[9.5px] leading-snug font-semibold">
                    {address}
                  </p>
                  <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[8.5px] text-slate-600">
                    {structuredAddress.adminRegion && (
                      <span><strong>{bn ? 'অঞ্চল:' : 'Region:'}</strong> {structuredAddress.adminRegion}</span>
                    )}
                    {structuredAddress.postCode && (
                      <span className="font-mono"><strong>{bn ? 'পোস্ট:' : 'Post:'}</strong> {structuredAddress.postCode}</span>
                    )}
                  </div>
                  {p12.courierProvider === 'pathao' && uniquePathaoRoute && (
                    <p className="font-mono text-[8.5px] text-slate-800">
                      Pathao: {uniquePathaoRoute}
                    </p>
                  )}
                  {uniqueLandmark && (
                    <p className="text-slate-700 text-[9px]">
                      <LocalizedText source={"ল্যান্ডমার্ক:"} area="admin" />{" "}{uniqueLandmark}
                    </p>
                  )}
                  {p12.specialInstruction && (
                    <p className="text-slate-900 text-[9px] whitespace-pre-wrap">
                      <strong>{bn ? 'নির্দেশনা: ' : 'Instructions: '}</strong>{p12.specialInstruction}
                    </p>
                  )}
                  {syncedSenderAddress && (
                    <p className="text-slate-500 text-[8px] border-t border-slate-200 pt-0.5">
                      {bn ? 'প্রেরক ঠিকানা:' : 'Sender:'} {syncedSenderAddress}
                      {p12.senderPostCode ? ` (${p12.senderPostCode})` : ''}
                    </p>
                  )}
                </div>

                {/* Middle: Parcel Info + Barcode & QR Code */}
                <div className="print-col-4 sm:col-span-4 flex flex-col justify-between items-center gap-2 py-1 pb-2">
                  {/* 4. Parcel Info Bar */}
                  <div className="w-full grid grid-cols-3 gap-1 bg-slate-50 border border-slate-200 rounded px-1.5 py-1 text-center font-mono text-[8.5px] tabular-nums">
                    <div>
                      <span className="block text-[7.5px] text-slate-500">{bn ? 'ওজন' : 'Weight'}</span>
                      <strong className="text-slate-900">{totalWeightGrams > 0 ? `${(totalWeightGrams / 1000).toFixed(2)}kg` : '—'}</strong>
                    </div>
                    <div className="border-x border-slate-200">
                      <span className="block text-[7.5px] text-slate-500">{bn ? 'মোট আইটেম' : 'Items'}</span>
                      <strong className="text-slate-900">{formatLocaleNumber(totalItemsCount, locale)} {bn ? 'পিস' : 'pcs'}</strong>
                    </div>
                    <div>
                      <span className="block text-[7.5px] text-slate-500">{bn ? 'ধরন' : 'Type'}</span>
                      <strong className="text-slate-900 truncate block">{showPart2ParcelType ? parcelTypeLabel : '—'}</strong>
                    </div>
                  </div>

                  {/* 5. Barcode & QR Code with safe quiet zone */}
                  <div className="flex items-center justify-center gap-2.5 px-2 pt-1 pb-2">
                    <div className="text-center">
                      <Code128BarcodeSvg value={barcodeValue} height={34} />
                      <p className="text-[7.5px] font-mono text-slate-500 mt-1">
                        {validTrackingBarcode
                          ? (bn ? 'ট্র্যাকিং বারকোড' : 'Tracking barcode')
                          : (bn ? 'অর্ডার বারকোড' : 'Order barcode')}
                      </p>
                    </div>
                    {safeQrUrl ? (
                      <div className="text-center shrink-0">
                        <QRCodeSVG
                          value={safeQrUrl}
                          size={46}
                          title={`Tracking QR ${p12.orderNo}`}
                        />
                        <span className="block text-[7px] font-mono text-slate-500 mt-0.5">SCAN TO TRACK</span>
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* Right: 6. Emphasized COD TO COLLECT Box (Zero raw internal status leak) */}
                <div
                  className={`print-col-3 sm:col-span-3 border-2 p-2 rounded flex flex-col justify-between text-center font-mono tabular-nums ${
                    p12.codCollectablePoisha > 0
                      ? 'border-amber-700 bg-amber-50'
                      : 'border-emerald-700 bg-emerald-50'
                  }`}
                >
                  <div>
                    <p
                      className={`text-[8.5px] font-extrabold uppercase tracking-wide ${
                        p12.codCollectablePoisha > 0 ? 'text-amber-950' : 'text-emerald-950'
                      }`}
                    >
                      {p12.codCollectablePoisha > 0
                        ? 'COD TO COLLECT'
                        : bn ? 'সম্পূর্ণ পরিশোধিত' : 'PAID IN FULL'}
                    </p>
                    <p
                      className={`print-cod-amount font-extrabold leading-tight my-1.5 ${
                        p12.codCollectablePoisha > 0
                          ? 'text-xl text-slate-950'
                          : 'text-sm text-emerald-900'
                      }`}
                    >
                      {p12.codCollectablePoisha > 0
                        ? formatPoishaToBdt(p12.codCollectablePoisha, locale)
                        : bn ? 'পরিশোধিত (PAID)' : '৳ 0 (PAID)'}
                    </p>
                  </div>
                  {(p12.advancePaidPoisha > 0 || showCourierDeliveryCharge) && (
                    <div className="border-t border-amber-300/80 pt-1 space-y-0.5 text-[8px] text-slate-800 text-left">
                      {p12.advancePaidPoisha > 0 && (
                        <div className="flex justify-between">
                          <span>{bn ? 'অগ্রিম:' : 'Advance:'}</span>
                          <strong className="text-slate-950">{formatPoishaToBdt(p12.advancePaidPoisha, locale)}</strong>
                        </div>
                      )}
                      {showCourierDeliveryCharge && (
                        <div className="flex justify-between">
                          <span>{bn ? 'ডেলিভারি:' : 'Delivery:'}</span>
                          <strong className="text-slate-950">{formatPoishaToBdt(p12.deliveryChargePoisha, locale)}</strong>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

          </div>

          {/* ==============================================================
              PAGE 2+: PART 3 — INTERNAL WAREHOUSE & ACCOUNTS COPY (SUPER ADMIN ONLY)
             ============================================================== */}
          {isSuperAdmin && p3 && visibleParts[2] && (
          <div className="print-a4-sheet print-internal-sheet w-full max-w-[210mm] min-h-[290mm] mx-auto border border-slate-300 bg-white text-slate-900 p-3 sm:p-4 print:border-0 print:p-[5mm] print:break-after-page shadow-xs print:shadow-none">
            <div
              className="print-slip-part print-internal-part border border-slate-300 rounded-md overflow-hidden bg-white space-y-2 pb-2"
              style={{
                minHeight: `${safePart3H}mm`,
                display: visibleParts[2] ? undefined : 'none',
              }}
            >
              {/* 01. Order Header Information */}
              <div className="print-internal-section bg-slate-100 border-b border-slate-300 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {designUi.logoPosition !== 'hidden' && (
                    <PrintBrandMark name={syncedBrandName} logoUrl={logoUrl} compact />
                  )}
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9px] font-mono">
                      <span className="font-bold uppercase px-1.5 py-0.5 bg-slate-900 text-white rounded">
                        01. PART 3 · {bn ? 'অভ্যন্তরীণ গুদাম ও অ্যাকাউন্টস কপি' : 'Internal Warehouse & Accounts Copy'}
                      </span>
                      <PrintOrderIdentity orderNo={p3.orderNo} createdAt={p12.createdAt} locale={locale} />
                    </div>
                    <p className="text-[8.5px] font-mono text-slate-700">
                      <LocalizedText source={"এসক্রো হোল্ডিং রুল:"} area="admin" />{" "}
                      <strong className="text-slate-950">{localizedField(p3, "estimatedMaturityDaysLabelBn", locale)}</strong>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 font-mono text-[9px] shrink-0">
                  <span className="px-2 py-0.5 rounded border border-slate-300 bg-white text-slate-950 font-bold">
                    <LocalizedText source={"প্রিন্ট:"} area="admin" />{" "}{formatLocaleNumber(p3.printCount, locale)}{" "}
                    <LocalizedText source={"বার"} area="admin" />
                  </span>
                  {p3.isReprintWarning && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-amber-400 bg-amber-50 text-amber-900 font-bold">
                      <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                      <span><LocalizedText source={"ডুপ্লিকেট প্রিন্ট সতর্কতা"} area="admin" /></span>
                    </span>
                  )}
                </div>
              </div>

              {isCallStatusPending(p3.callStatus) && (
                <div className="mx-2.5 flex items-center gap-2 rounded border-2 border-red-600 bg-red-50 px-2.5 py-1.5 text-[9px] font-bold text-red-900">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-red-700" aria-hidden="true" />
                  <span>
                    CALL NOT CONFIRMED
                    {' — '}
                    {bn
                      ? 'কল এখনো নিশ্চিত হয়নি, ডিসপ্যাচের আগে গ্রাহককে কল করুন।'
                      : 'Call confirmation is still pending — call customer before dispatch.'}
                  </span>
                </div>
              )}

              <div className="px-2.5 space-y-2">
                {/* 02. Customer & Order Information */}
                <div className="print-internal-section border border-slate-200 rounded overflow-hidden">
                  <div className="bg-indigo-50/75 border-b border-indigo-200/70 px-2 py-1 text-[8.5px] font-bold text-indigo-950">
                    {bn ? '০২. গ্রাহক ও অর্ডার তথ্য' : '02. Customer & Order Information'}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-x-2.5 gap-y-1 p-2 text-[8.5px] font-mono tabular-nums bg-white">
                    <div>
                      <span className="text-slate-500 block text-[7.5px]">{bn ? 'গ্রাহকের নাম' : 'Customer Name'}</span>
                      <strong className="text-slate-950 font-sans">{p3.customerName ?? p12.customerName}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[7.5px]">{bn ? 'মোবাইল নম্বর' : 'Phone'}</span>
                      <strong className="text-slate-950">{p3.customerPhone ?? p12.customerPhone}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[7.5px]">{bn ? 'অর্ডার সোর্স' : 'Order Source'}</span>
                      <strong className="text-slate-900">{formatOrderSourceLabel(p3.orderSource, locale)}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[7.5px]">{bn ? 'কল স্ট্যাটাস ও চেষ্টা' : 'Call Status'}</span>
                      <strong className={isCallStatusPending(p3.callStatus) ? 'text-red-700' : 'text-slate-900'}>
                        {formatCallStatusLabel(p3.callStatus, locale)} ({p3.callAttempts == null ? '—' : formatLocaleNumber(p3.callAttempts, locale)})
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[7.5px]">{bn ? 'ঝুঁকি ও স্কোর' : 'Risk & Score'}</span>
                      <strong className="text-slate-900">
                        {formatFraudRiskLabel(p3.fraudRiskTierBn, locale)}
                        {p3.riskScore != null ? ` · Risk ${formatLocaleNumber(p3.riskScore, locale)}` : ''}
                        {' · '}{p3.addressQualityScore == null ? '—' : `${formatLocaleNumber(p3.addressQualityScore, locale)}%`}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[7.5px]">{bn ? 'TrxID / রেফারেন্স' : 'Transaction ID'}</span>
                      <strong className="text-slate-900 break-all">{p3.manualPaymentTrxId || p12.paymentReference || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[7.5px]">{bn ? 'পোস্ট কোড' : 'Post Code'}</span>
                      <strong className="text-slate-900">{p3.postCode || structuredAddress.postCode || '—'}</strong>
                    </div>
                    <div className="col-span-2">
                      <span className="text-slate-500 block text-[7.5px]">{bn ? 'ডেলিভারি এলাকা / লোকেশন' : 'Delivery Area / Location'}</span>
                      <span className="text-slate-900 font-sans font-medium">
                        {p3.customerFullAddressBn || address}
                        {p3.recipientCity ? ` (${p3.recipientCity}${p3.recipientZone ? ` → ${p3.recipientZone}` : ''})` : ''}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[7.5px]">{bn ? 'মোট পণ্যের ওজন' : 'Total Weight'}</span>
                      <strong className="text-slate-950">
                        {p3.totalWeightGrams ? `${(p3.totalWeightGrams / 1000).toFixed(2)}kg` : totalWeightGrams > 0 ? `${(totalWeightGrams / 1000).toFixed(2)}kg` : '—'}
                      </strong>
                    </div>
                  </div>
                </div>

                {/* 03. Supplier & Product Details */}
                <div className="print-internal-section border border-slate-200 rounded overflow-hidden">
                  <div className="bg-slate-100 border-b border-slate-300 px-2 py-1 text-[8.5px] font-bold text-slate-900">
                    {bn ? '০৩. সাপ্লায়ার ও পণ্যের বিস্তারিত বিবরণ (Supplier & Product Details)' : '03. Supplier & Product Details'}
                  </div>
                  <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={bn ? 'অভ্যন্তরীণ পণ্যের হিসাব' : 'Internal item accounting'}>
                    <table className="w-full text-left border-collapse text-[8px] leading-tight tabular-nums">
                      <thead>
                        <tr className="border-b border-slate-300 bg-slate-50 text-slate-800 font-bold">
                          <th className="py-1 px-1 w-[16px]">#</th>
                          <th className="py-1 px-1">{bn ? '১. সাপ্লায়ার ও লট' : '1. Supplier & Lot'}</th>
                          <th className="py-1 px-1">{bn ? '২. পণ্য, ভ্যারিয়েন্ট ও SKU' : '2. Product, Variant & SKUs'}</th>
                          <th className="py-1 px-1 text-center w-[28px]">{bn ? '৩. পরিমাণ' : '3. Qty'}</th>
                          <th className="py-1 px-1 text-right">{bn ? '৪. সাপ্লায়ার খরচ' : '4. Supplier Cost'}</th>
                          <th className="py-1 px-1 text-right">{bn ? '৫. সাপ্লায়ার লাভ' : '5. Supplier Profit'}</th>
                          <th className="py-1 px-1 text-right">{bn ? '৬. সাপ্লায়ার প্রদেয়' : '6. Payable'}</th>
                          <th className="py-1 px-1 text-right">{bn ? '৭. কমিশন ও গ্রস মার্জিন' : '7. Gross Margin'}</th>
                          <th className="py-1 px-1 text-right">{bn ? '৮. প্রোমো ছাড় ও নিট মার্জিন' : '8. Net Margin'}</th>
                          <th className="py-1 px-1 text-right">{bn ? '৯. বিক্রয়মূল্য' : '9. Sale Price'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 bg-white">
                        {p3.lines.map((line, idx) => (
                          <tr key={idx} className={idx % 2 === 1 ? 'bg-slate-50/40' : 'bg-white'}>
                            <td className="py-1 px-1 font-mono text-slate-500">{line.lineNo ?? idx + 1}</td>
                            <td className="py-1 px-1">
                              <div className="font-bold text-slate-950">
                                {line.vendorBusinessName} ({line.vendorCode})
                              </div>
                              <div className="font-mono text-[7.5px] text-slate-600">
                                {line.vendorContactPhone || '—'}
                                {line.consignmentLotRef ? ` · Lot: ${line.consignmentLotRef}` : ''}
                                {line.vendorPayoutMethodBn ? ` · ${line.vendorPayoutMethodBn}` : ''}
                              </div>
                            </td>
                            <td className="py-1 px-1">
                              <div className="font-semibold text-slate-950">
                                {localizedField(line, "productNameBn", locale)}{' '}
                                <span className="text-slate-600 font-normal">
                                  ({localizedField(line, "variantTitleBn", locale)})
                                </span>
                              </div>
                              <div className="font-mono text-[7.5px] text-slate-600">
                                Public: <strong className="text-slate-900">{line.publicSku}</strong> · Vendor: <strong className="text-slate-900">{line.internalVendorSku}</strong>
                                {line.warehouseBinCode ? ` · Bin: ${line.warehouseBinCode}` : ''}
                                {line.weightGrams ? ` · ${line.weightGrams}g` : ''}
                              </div>
                            </td>
                            <td className="py-1 px-1 text-center font-mono font-bold text-slate-950">
                              {formatLocaleNumber(line.quantity, locale)}
                            </td>
                            <td className="py-1 px-1 text-right font-mono">
                              <div className="text-slate-900">{formatPoishaToBdt(line.snapSupplierCostPoisha ?? 0, locale)}</div>
                              <div className="text-[7px] text-slate-500">
                                {bn ? 'মোট:' : 'Tot:'} {formatPoishaToBdt(line.lineSupplierCostTotalPoisha ?? (line.snapSupplierCostPoisha ?? 0) * line.quantity, locale)}
                              </div>
                            </td>
                            <td className="py-1 px-1 text-right font-mono">
                              <div className="text-slate-900">+{formatPoishaToBdt(line.snapSupplierProfitPoisha ?? 0, locale)}</div>
                              <div className="text-[7px] text-slate-500">
                                {bn ? 'মোট:' : 'Tot:'} {formatPoishaToBdt(line.lineSupplierProfitTotalPoisha ?? 0, locale)}
                              </div>
                            </td>
                            <td className="py-1 px-1 text-right font-mono font-bold text-slate-950">
                              <div>{formatPoishaToBdt(line.lineSupplierPayableTotalPoisha ?? (line.snapSupplierPayablePoisha ?? 0) * line.quantity, locale)}</div>
                              <div className="text-[7px] font-normal text-slate-500">
                                {bn ? 'একক:' : 'Unit:'} {formatPoishaToBdt(line.snapSupplierPayablePoisha ?? 0, locale)}
                              </div>
                            </td>
                            <td className="py-1 px-1 text-right font-mono">
                              <div className="font-semibold text-slate-900">
                                {formatPoishaToBdt(line.linePlatformMarginTotalPoisha ?? (line.snapPlatformMarginPoisha ?? 0) * line.quantity, locale)}
                              </div>
                              <div className="text-[7px] text-slate-500">
                                {formatPoishaToBdt(line.snapPlatformMarginPoisha ?? 0, locale)}
                              </div>
                            </td>
                            <td className="py-1 px-1 text-right font-mono">
                              <div className="font-bold text-emerald-800">
                                {formatPoishaToBdt(line.lineNetPlatformMarginPoisha ?? (line.snapPlatformMarginPoisha ?? 0) * line.quantity, locale)}
                              </div>
                              <div className="text-[7px] text-rose-700">
                                -{formatPoishaToBdt(line.allocatedPromoDiscountPoisha ?? 0, locale)}
                              </div>
                            </td>
                            <td className="py-1 px-1 text-right font-mono font-bold text-slate-950">
                              <div>{formatPoishaToBdt(line.lineSaleSubtotalPoisha ?? 0, locale)}</div>
                              <div className="text-[7px] font-normal text-slate-500">
                                {bn ? 'একক:' : 'Unit:'} {formatPoishaToBdt(line.unitSalePricePoisha ?? 0, locale)}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* 04. Supplier Payable Split & 05. Order Profit + Ledger Summary */}
                {isSuperAdmin && p3.accountingSummary && (() => {
                  const acct = p3.accountingSummary;
                  const codFee = acct.estimatedCodFeePoisha ?? 0;
                  const codFeePct = ((acct.codFeeBp ?? 100) / 100).toFixed(2).replace(/\.00$/, '');
                  const mfsFee = acct.estimatedMfsFeePoisha ?? 0;
                  const mfsFeePct = ((acct.mfsFeeBp ?? 0) / 100).toFixed(2).replace(/\.00$/, '');
                  const discountBearer = acct.discountBorneBy === 'vendor'
                    ? (bn ? 'ভেন্ডর (Vendor)' : 'Vendor')
                    : (bn ? 'কোম্পানি (Company)' : 'Company');
                  const totalExp =
                    acct.totalEstimatedExpensesPoisha ??
                    (acct.actualCourierCostPoisha ?? acct.estimatedActualCourierCostPoisha ?? 0) +
                      (acct.actualCourierCostPoisha == null ? codFee : 0) +
                      mfsFee +
                      (acct.packagingMaterialCostPoisha ?? 0) +
                      (acct.estimatedVatOnMarginPoisha ?? 0);
                  const netCashRecon =
                    acct.netCashReconciliationPoisha ??
                    (acct.totalCustomerPayablePoisha ?? 0) - (acct.totalSupplierPayableEscrowPoisha ?? 0) - totalExp;
                  return (
                  <div className="print-internal-section print-layout-12 grid grid-cols-1 sm:grid-cols-12 gap-2 font-mono tabular-nums text-[8px]">
                    {/* 04. Supplier Payable Split */}
                    <div className="print-col-5 sm:col-span-5 border border-slate-200 rounded overflow-hidden bg-white">
                      <div className="bg-blue-50/80 border-b border-blue-200/70 px-2 py-1 text-[8.5px] font-sans font-bold text-blue-950">
                        {bn ? '০৪. সাপ্লায়ার প্রদেয় বিভাজন (Supplier Payable Split)' : '04. Supplier Payable Split'}
                      </div>
                      <div className="p-1.5 divide-y divide-slate-200">
                        {acct.vendorSplitBreakdown.map((vs) => {
                          const payoutStatus = vs.payoutStatus ?? 'Unpaid';
                          const statusClass =
                            payoutStatus === 'Paid'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                              : payoutStatus === 'Escrow'
                                ? 'bg-amber-50 text-amber-800 border-amber-300'
                                : 'bg-slate-100 text-slate-700 border-slate-300';
                          const dueLabel =
                            vs.releaseDueDateLabelBn ||
                            (vs.escrowHoldDays ? `ডেলিভারি + ${vs.escrowHoldDays} দিন` : 'ডেলিভারি + ৭ দিন');
                          return (
                          <div key={vs.vendorCode} className="py-1 first:pt-0 last:pb-0 space-y-0.5">
                            <div className="flex items-start justify-between gap-1">
                              <div className="leading-tight font-sans">
                                <span className="font-bold text-slate-950">
                                  {vs.vendorCode} · {localizedField(vs, "vendorNameBn", locale)}
                                </span>
                                <div className="font-mono text-[7.5px] text-slate-600">
                                  {vs.vendorContactPhone || vs.payoutAccountNo || '—'}
                                  {vs.payoutMethodBn ? ` · ${localizedField(vs, "payoutMethodBn", locale)}` : ''}
                                </div>
                                {vs.productLotSummary && (
                                  <div className="text-[7.5px] text-slate-500">{vs.productLotSummary}</div>
                                )}
                              </div>
                              <div className="text-right shrink-0">
                                <div className="font-bold text-slate-950">
                                  {formatPoishaToBdt(vs.supplierPayablePoisha, locale)}
                                </div>
                                <div className="text-[7px] text-slate-500">
                                  {formatLocaleNumber(vs.totalUnits, locale)} {bn ? 'পিস' : 'units'}
                                </div>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-1 text-[7.5px] text-slate-600 bg-slate-50 px-1.5 py-0.5 rounded">
                              <span>{bn ? 'ক্রয়:' : 'Cost:'} {formatPoishaToBdt(vs.supplierCostPoisha, locale)}</span>
                              <span>{bn ? 'লাভ:' : 'Profit:'} +{formatPoishaToBdt(vs.supplierProfitPoisha, locale)}</span>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-1 text-[7.2px] pt-0.5">
                              <span className={`inline-block rounded border px-1 py-0 font-bold ${statusClass}`}>
                                {bn ? 'পেআউট:' : 'Payout:'} {payoutStatus}
                              </span>
                              <span className="text-slate-600">
                                {bn ? 'রিলিজ:' : 'Due:'} <strong className="text-slate-900">{dueLabel}</strong>
                              </span>
                            </div>
                          </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* 05. Order Profit & Ledger Summary */}
                    <div className="print-col-7 sm:col-span-7 border border-slate-200 rounded overflow-hidden bg-white">
                      <div className="bg-emerald-50/80 border-b border-emerald-200/70 px-2 py-1 text-[8.5px] font-sans font-bold text-emerald-950">
                        {bn ? '০৫. অর্ডার লাভ ও লেজার সারাংশ (Order Profit & Ledger Summary)' : '05. Order Profit & Ledger Summary'}
                      </div>
                      <div className="p-1.5 space-y-1.5">
                        <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 leading-snug">
                          <div className="flex justify-between">
                            <span className="text-slate-600">{bn ? 'মোট পণ্য বিক্রয়:' : 'Total Product Sales:'}</span>
                            <strong className="text-slate-950">{formatPoishaToBdt(acct.grossMerchandiseSubtotalPoisha, locale)}</strong>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-slate-600">{bn ? 'মোট ক্রয়মূল্য (Supplier):' : 'Total Supplier Cost:'}</span>
                            <span>{formatPoishaToBdt(acct.totalSupplierCostPoisha, locale)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-slate-600">{bn ? 'অগ্রিম পেমেন্ট:' : 'Advance Payment:'}</span>
                            <span>{formatPoishaToBdt(acct.advancePaidPoisha, locale)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-slate-600">{bn ? 'প্রোমো ছাড়:' : 'Promo Discount:'}</span>
                            <span className="text-rose-700">-{formatPoishaToBdt(acct.promoDiscountPoisha, locale)}</span>
                          </div>
                          <div className="flex justify-between col-span-2 bg-slate-50 px-1.5 py-0.5 rounded">
                            <span className="text-slate-600">{bn ? 'ডিসকাউন্ট বহনকারী (Discount Borne By):' : 'Discount Borne By:'}</span>
                            <strong className="text-slate-950">{discountBearer}</strong>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-slate-600">{bn ? 'সাপ্লায়ার মোট লাভ:' : 'Total Supplier Profit:'}</span>
                            <span>+{formatPoishaToBdt(acct.totalSupplierProfitPoisha, locale)}</span>
                          </div>
                          <div className="flex justify-between font-bold text-slate-950">
                            <span>{bn ? 'কুরিয়ার COD পাওনা:' : 'Courier COD Receivable:'}</span>
                            <span>{formatPoishaToBdt(acct.codCollectablePoisha, locale)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-slate-600">{bn ? 'ডেলিভারি (গ্রাহক/আনুমানিক):' : 'Delivery (Cust/Est):'}</span>
                            <span>
                              {formatPoishaToBdt(acct.customerDeliveryChargePoisha, locale)} / {formatPoishaToBdt(acct.estimatedActualCourierCostPoisha, locale)}
                            </span>
                          </div>
                          <div className="flex justify-between font-bold text-slate-950">
                            <span>{bn ? 'সাপ্লায়ার প্রদেয়:' : 'Supplier Payable:'}</span>
                            <span>{formatPoishaToBdt(acct.totalSupplierPayableEscrowPoisha, locale)}</span>
                          </div>
                          {codFee > 0 && acct.actualCourierCostPoisha == null && (
                            <div className="flex justify-between">
                              <span className="text-slate-600">{bn ? `কুরিয়ার COD চার্জ (${codFeePct}%):` : `Courier COD Charge (${codFeePct}%):`}</span>
                              <span className="text-rose-700">-{formatPoishaToBdt(codFee, locale)}</span>
                            </div>
                          )}
                          {mfsFee > 0 && (
                            <div className="flex justify-between">
                              <span className="text-slate-600">{bn ? `MFS ফি (${mfsFeePct}%):` : `MFS Fee (${mfsFeePct}%):`}</span>
                              <span className="text-rose-700">-{formatPoishaToBdt(mfsFee, locale)}</span>
                            </div>
                          )}
                          <div className="flex justify-between col-span-2 border-t border-slate-100 pt-0.5">
                            <span className="text-slate-600">{bn ? 'প্যাকিং ও ট্যাক্স প্রভিশন:' : 'Packing & Tax Provision:'}</span>
                            <span>
                              -{formatPoishaToBdt(acct.packagingMaterialCostPoisha + acct.estimatedVatOnMarginPoisha, locale)}{' '}
                              <span className="text-slate-500">
                                ({bn ? 'প্যাকিং' : 'Pack'} {formatPoishaToBdt(acct.packagingMaterialCostPoisha, locale)} + {bn ? 'ট্যাক্স' : 'Tax'} {formatPoishaToBdt(acct.estimatedVatOnMarginPoisha, locale)})
                              </span>
                            </span>
                          </div>
                        </div>

                        {showPart3ProfitFormula && (
                          <div className="bg-slate-50 border border-slate-200 rounded px-2 py-1 text-[7.5px] text-slate-700 leading-snug">
                            <strong className="text-slate-900 font-sans block mb-0.5">
                              {bn ? 'নিট লাভ হিসাবের ফর্মুলা (Profit Calculation Formula)' : 'Profit Calculation Formula'}
                            </strong>
                            <span>
                              {bn ? 'গ্রস মার্জিন' : 'Gross Margin'} ({formatPoishaToBdt(acct.grossPlatformMarginPoisha ?? 0, locale)})
                              {acct.discountBorneBy === 'vendor'
                                ? ` · ${bn ? 'ডিসকাউন্ট (ভেন্ডর বহন:' : 'Discount (Vendor-borne:'} ${formatPoishaToBdt(acct.promoDiscountPoisha ?? 0, locale)})`
                                : ` − ${bn ? 'প্রোমো ছাড়' : 'Promo Discount'} (${formatPoishaToBdt(acct.promoDiscountPoisha ?? 0, locale)})`}
                              {' − '}{bn ? 'ডেলিভারি সাবসিডি' : 'Delivery Subsidy'} ({formatPoishaToBdt(acct.deliverySubsidyPoisha ?? 0, locale)})
                              {codFee > 0 && acct.actualCourierCostPoisha == null
                                ? ` − ${bn ? 'COD চার্জ' : 'COD Fee'} (${formatPoishaToBdt(codFee, locale)})`
                                : ''}
                              {mfsFee > 0
                                ? ` − ${bn ? 'MFS ফি' : 'MFS Fee'} (${formatPoishaToBdt(mfsFee, locale)})`
                                : ''}
                              {' − '}{bn ? 'প্যাকিং খরচ' : 'Packing'} ({formatPoishaToBdt(acct.packagingMaterialCostPoisha ?? 0, locale)})
                              {' − '}{bn ? 'ট্যাক্স প্রভিশন' : 'Tax Provision'} ({formatPoishaToBdt(acct.estimatedVatOnMarginPoisha ?? 0, locale)})
                              {(acct.additionalChargePoisha ?? 0) > 0
                                ? ` + ${bn ? 'অতিরিক্ত চার্জ' : 'Extra'} (${formatPoishaToBdt(acct.additionalChargePoisha ?? 0, locale)})`
                                : ''}
                            </span>
                          </div>
                        )}

                        <div className="bg-blue-50/70 border border-blue-200 rounded px-2 py-1 text-[7.5px] text-blue-950 leading-snug">
                          <strong>{bn ? 'নেট ক্যাশ সমন্বয়:' : 'Net Cash Reconciliation:'}</strong>{' '}
                          {bn ? 'মোট পাওনা' : 'Total Receivable'} ({formatPoishaToBdt(acct.totalCustomerPayablePoisha ?? 0, locale)})
                          {' − '}{bn ? 'সাপ্লায়ার প্রাপ্য' : 'Supplier Payable'} ({formatPoishaToBdt(acct.totalSupplierPayableEscrowPoisha ?? 0, locale)})
                          {' − '}{bn ? 'মোট খরচ' : 'Total Expenses'} ({formatPoishaToBdt(totalExp, locale)})
                          {' = '}<strong>{formatPoishaToBdt(netCashRecon, locale)}</strong>
                        </div>

                        <div className="bg-emerald-50 border border-emerald-300 rounded px-2 py-1 flex items-center justify-between text-[9.5px] font-bold text-emerald-950">
                          <span className="font-sans">
                            {bn ? 'আনুমানিক নিট লাভ (Estimated Net Profit)' : 'Estimated Net Profit'}
                          </span>
                          <span>{formatPoishaToBdt(acct.netPlatformRetainedProfitPoisha, locale)}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                  );
                })()}

                {/* 06. Payment Submissions and Review (Internal) */}
                {showPart3PaymentSubmissions && (
                  <div className="print-internal-section border border-slate-200 rounded overflow-hidden bg-white">
                    <div className="bg-slate-100 border-b border-slate-300 px-2 py-1 text-[8.5px] font-bold text-slate-900">
                      {bn ? '০৬. পেমেন্ট জমা ও যাচাই (Payment Submissions & Review — Internal)' : '06. Payment Submissions and Review (Internal)'}
                    </div>
                    {(p3.paymentSubmissions ?? []).length > 0 ? (
                      <table className="w-full text-left border-collapse text-[8px] font-mono tabular-nums">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                            <th className="py-1 px-1.5">{bn ? 'ট্রানজ্যাকশন আইডি' : 'Transaction ID'}</th>
                            <th className="py-1 px-1.5">{bn ? 'মাধ্যম' : 'Method'}</th>
                            <th className="py-1 px-1.5 text-right">{bn ? 'পরিমাণ' : 'Amount'}</th>
                            <th className="py-1 px-1.5">{bn ? 'অবস্থা' : 'Status'}</th>
                            <th className="py-1 px-1.5">{bn ? 'অনুমোদন তথ্য' : 'Approval Info'}</th>
                            <th className="py-1 px-1.5">{bn ? 'অভ্যন্তরীণ নোট ও রেফারেন্স' : 'Internal Review Notes / Ref'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {p3.paymentSubmissions?.map((payment, index) => (
                            <tr key={`${payment.trxId}-${index}`}>
                              <td className="py-1 px-1.5 font-bold text-slate-950 break-all">{payment.trxId}</td>
                              <td className="py-1 px-1.5">{formatPaymentMethodLabel(payment.provider, locale)}</td>
                              <td className="py-1 px-1.5 text-right font-bold">{formatPoishaToBdt(payment.amountPoisha, locale)}</td>
                              <td className="py-1 px-1.5">{formatSubmissionStatusLabel(payment.status, locale)}</td>
                              <td className="py-1 px-1.5">
                                {payment.reviewedByUsername || '—'}
                                {payment.reviewedAt ? ` · ${formatAuditTimestamp(payment.reviewedAt, locale)}` : ''}
                              </td>
                              <td className="py-1 px-1.5 font-sans break-words">
                                {payment.reviewNote || '—'}
                                {p3.manualPaymentTrxId ? ` · Ref: ${p3.manualPaymentTrxId}` : ''}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <p className="px-2 py-1.5 text-[8px] font-mono text-slate-600">
                        {bn
                          ? `কোনো ম্যানুয়াল পেমেন্ট জমা নেই · পদ্ধতি: ${formatPaymentMethodLabel(p3.paymentMethod ?? p12.paymentMethod, locale)} · অবস্থা: ${formatPaymentStatusLabel(p3.paymentStatus ?? p12.paymentStatus, locale)}${p3.manualPaymentTrxId ? ` · রেফারেন্স: ${p3.manualPaymentTrxId}` : ''}`
                          : `No manual payment submissions · Method: ${formatPaymentMethodLabel(p3.paymentMethod ?? p12.paymentMethod, locale)} · Status: ${formatPaymentStatusLabel(p3.paymentStatus ?? p12.paymentStatus, locale)}${p3.manualPaymentTrxId ? ` · Ref: ${p3.manualPaymentTrxId}` : ''}`}
                      </p>
                    )}
                  </div>
                )}

                {/* 07. Warehouse Quality Control (QC) + 08. Warehouse & Supplier Confirmation */}
                {(showPart3QcChecklist || showPart3Confirmation) && (
                  <div className="print-internal-section print-layout-12 grid grid-cols-1 sm:grid-cols-12 gap-2">
                    {showPart3QcChecklist && (
                      <div className={`${showPart3Confirmation ? 'print-col-5 sm:col-span-5' : 'print-col-12 sm:col-span-12'} border border-slate-200 rounded overflow-hidden bg-white`}>
                        <div className="bg-amber-50/80 border-b border-amber-200/80 px-2 py-1 text-[8.5px] font-bold text-amber-950">
                          {bn ? '০৭. গুদাম কোয়ালিটি কন্ট্রোল (Warehouse QC)' : '07. Warehouse Quality Control (QC)'}
                        </div>
                        <div className="p-2 grid grid-cols-1 gap-1 text-[8.5px]">
                          {qcChecklistItems.map((chk, idx) => (
                            <div key={idx} className="flex items-start gap-1.5 text-slate-900">
                              <span className="inline-block size-3 mt-0.5 shrink-0 border border-slate-800 rounded-[2px]" aria-hidden="true" />
                              <span className="leading-snug">{chk}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {showPart3Confirmation && (
                      <div className={`${showPart3QcChecklist ? 'print-col-7 sm:col-span-7' : 'print-col-12 sm:col-span-12'} border border-slate-200 rounded overflow-hidden bg-white`}>
                        <div className="bg-slate-100 border-b border-slate-300 px-2 py-1 text-[8.5px] font-bold text-slate-900">
                          {bn ? '০৮. গুদাম ও সাপ্লায়ার কনফার্মেশন (Warehouse & Supplier Confirmation)' : '08. Warehouse & Supplier Confirmation'}
                        </div>
                        <div className="p-2 grid grid-cols-2 sm:grid-cols-3 gap-x-2.5 gap-y-2 text-[8px]">
                          <div>
                            <span className="text-slate-500 block">{bn ? 'গুদাম কর্মীর নাম' : 'Warehouse Staff'}</span>
                            <span className="font-semibold text-slate-900 block border-b border-dotted border-slate-400 pb-0.5">
                              {p3.qcConfirmation?.warehouseStaff || '\u00A0'}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">{bn ? 'সাপ্লায়ার কনফার্মেশন' : 'Supplier Confirmation'}</span>
                            <span className="font-semibold text-slate-900 block border-b border-dotted border-slate-400 pb-0.5">
                              {p3.qcConfirmation?.supplierConfirmed ? (bn ? 'নিশ্চিত' : 'Confirmed') : '\u00A0'}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">{bn ? 'প্যাকিং স্টাফ' : 'Packing Staff'}</span>
                            <span className="font-semibold text-slate-900 block border-b border-dotted border-slate-400 pb-0.5">
                              {p3.qcConfirmation?.packingOfficer || '\u00A0'}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">{bn ? 'QC যাচাইকারী' : 'QC Checked By'}</span>
                            <span className="font-semibold text-slate-900 block border-b border-dotted border-slate-400 pb-0.5">
                              {p3.qcConfirmation?.qcReviewer || '\u00A0'}
                            </span>
                          </div>
                          <div className="col-span-2">
                            <span className="text-slate-500 block">{bn ? 'যাচাইয়ের তারিখ ও সময়' : 'Verification Date & Time'}</span>
                            <span className="font-mono font-semibold text-slate-900 block border-b border-dotted border-slate-400 pb-0.5">
                              {p3.qcConfirmation?.verifiedAt ? formatDhakaDateTime(p3.qcConfirmation.verifiedAt, locale) : '\u00A0'}
                            </span>
                          </div>
                          <div className="col-span-2 sm:col-span-3">
                            <span className="text-slate-500 block">{bn ? 'অভ্যন্তরীণ মন্তব্য (Internal Remarks)' : 'Internal Remarks'}</span>
                            <span className="text-slate-900 block border-b border-dotted border-slate-400 pb-0.5">
                              {p3.internalStaffNote || p3.qcConfirmation?.remarks || '\u00A0'}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* 09. Final Print & Verification Strip */}
                <div className="print-internal-section border border-slate-300 rounded bg-slate-50 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[8px] font-mono tabular-nums">
                  <div className="space-y-0.5">
                    <div className="font-bold text-slate-950 uppercase">
                      {bn ? '০৯. অভ্যন্তরীণ গুদাম ও অ্যাকাউন্টস কপি' : '09. Internal Warehouse & Accounts Copy'}
                    </div>
                    <div className="text-slate-700">
                      {bn ? 'অর্ডার আইডি:' : 'Order ID:'} <strong className="text-slate-950">{p3.orderNo}</strong>
                      {' · '}{bn ? 'প্রিন্ট সময়:' : 'Print Date & Time:'} <strong>{formatDhakaDateTime(p3.printedAtIso ?? new Date().toISOString(), locale)}</strong>
                      {' · '}{bn ? 'মোট প্রিন্ট:' : 'Printed Times:'} <strong>{formatLocaleNumber(p3.printCount, locale)}</strong>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <Code128BarcodeSvg value={p3.orderNo} height={24} />
                    {safeQrUrl && (
                      <QRCodeSVG value={safeQrUrl} size={34} title={`Internal QR ${p3.orderNo}`} />
                    )}
                    <div className="text-center min-w-[96px] pt-4 border-t border-slate-700 text-slate-700 font-sans">
                      {bn ? 'অনুমোদিত স্বাক্ষর' : 'Authorized Signature'}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          )}
          </React.Fragment>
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
  siteSettings: PublicSafeSiteSettingsDTO;
  onRefreshWorkspace: () => Promise<void>;
  onOpenOrder?: (orderNo: string) => void;
  /** Starting tab; the app leaves this out and lands on the queue. */
  initialSubTab?: PrintSubTab;
}

/** Never replace an unavailable explicit selection with every available order. */
export function retainAvailablePrintSelection(selected: string[], available: string[]): string[] {
  const allowed = new Set(available);
  return selected.filter((orderNo) => allowed.has(orderNo));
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
  siteSettings,
  onRefreshWorkspace,
  onOpenOrder,
  initialSubTab,
}: PrintEnginePanelProps) {
  const bn = locale === 'bn';
  const idPrefix = React.useId();

  // Navigation & Sub-Tabs
  const [activeSubTab, setActiveSubTab] = React.useState<PrintSubTab>(initialSubTab ?? 'queue');

  // Print Queue Controls — start with zero selected unless opened for explicit order(s)
  const [selectedOrderNos, setSelectedOrderNos] =
    React.useState<string[]>(initialSelectedOrderNos?.length ? initialSelectedOrderNos : []);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [orderDate, setOrderDate] = React.useState('');
  const [courierFilter, setCourierFilter] = React.useState<string>('ALL');
  const [sortOption, setSortOption] = React.useState<PrintSortOption>('newest');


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
    setSelectedOrderNos((previous) => retainAvailablePrintSelection(previous, orders));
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
      defaultMode: 'a4_3part',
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
      autoSyncSiteSettings: printConfig.autoSyncSiteSettings !== false,
      overrideSupportPhone: (printConfig.overrideSupportPhone ?? '').trim(),
      overrideSenderNameBn: (printConfig.overrideSenderNameBn ?? '').trim(),
      overrideSenderAddressBn: (printConfig.overrideSenderAddressBn ?? '').trim(),
      returnPolicyBn: (printConfig.returnPolicyBn ?? '').trim(),
      supportInfoBn: (printConfig.supportInfoBn ?? '').trim(),
      defaultParcelTypeBn: (printConfig.defaultParcelTypeBn ?? '').trim(),
      showCourierDeliveryCharge: printConfig.showCourierDeliveryCharge !== false,
      showPart1PaymentRef: printConfig.showPart1PaymentRef !== false,
      showPart1Policies: printConfig.showPart1Policies !== false,
      showPart2ParcelType: printConfig.showPart2ParcelType !== false,
      showPart3PaymentSubmissions: printConfig.showPart3PaymentSubmissions !== false,
      showPart3ProfitFormula: printConfig.showPart3ProfitFormula !== false,
      showPart3QcChecklist: printConfig.showPart3QcChecklist !== false,
      showPart3Confirmation: printConfig.showPart3Confirmation !== false,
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

  // Search, courier filter, order date and sort decide which slips exist for this admin.
  const filteredAndSortedSlips = React.useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return slips.filter((slip) => {
      const p = slip.customerAndCourierPart;
      return (courierFilter === 'ALL' || p.courierProvider === courierFilter) &&
        (!orderDate || getDhakaOrderDate(p.createdAt) === orderDate) &&
        (!query || [p.orderNo, p.customerName, p.customerPhone, p.districtNameBn,
          p.upazilaNameBn, p.trackingCode, p.consignmentId].some((value) => value?.toLowerCase().includes(query)));
    }).sort((a, b) => {
      const pA = a.customerAndCourierPart;
      const pB = b.customerAndCourierPart;
      if (sortOption === 'newest') return Date.parse(pB.createdAt) - Date.parse(pA.createdAt);
      if (sortOption === 'oldest') return Date.parse(pA.createdAt) - Date.parse(pB.createdAt);
      if (sortOption === 'cod_desc') return pB.codCollectablePoisha - pA.codCollectablePoisha;
      if (sortOption === 'district') return pA.districtNameBn.localeCompare(pB.districtNameBn, 'bn');
      return pA.orderNo.localeCompare(pB.orderNo);
    });
  }, [slips, searchQuery, courierFilter, orderDate, sortOption]);

  // Selection is always taken from what the admin can see, never from hidden rows.
  const activeSlipsToPrint = React.useMemo(
    () => selectedVisibleOrders(filteredAndSortedSlips, selectedOrderNos),
    [filteredAndSortedSlips, selectedOrderNos],
  );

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

  const effectiveVisibleParts = [true, true, isSuperAdmin];

  const handlePrint = async () => {
    if (!activeSlipsToPrint.length || !printableRef.current) return;
    if (activeSlipsToPrint.length > 100) {
      setFeedback({ type: 'error', message: bn ? 'সরাসরি প্রিন্টে সর্বোচ্চ ১০০টি অর্ডার নির্বাচন করুন, অথবা PDF ডাউনলোড করুন।' : 'Select at most 100 orders for direct print, or download the PDF.' });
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
        locale,
        orderNos: activeSlipsToPrint.map((slip) => slip.orderNo),
        includeInternal: isSuperAdmin,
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

  return (
    <section className="space-y-5">
      {/* Top Header & Sub-Tab Navigation Bar (Hidden during native print) */}
      <div className="print:hidden space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-ink flex items-center gap-2 [&_button]:min-h-[44px] [&_button]:min-w-[44px]">
              <Printer className="w-5 h-5 text-ink shrink-0" aria-hidden="true" />
              <span>
                {bn
                  ? 'প্রিন্ট ইঞ্জিন ও ইনভয়েস স্টুডিও'
                  : 'Print Engine & Invoice Studio'}
              </span>
              <FunctionInfoBadge
                locale={locale}
                titleBn="দুই পাতার A4 অর্ডার প্রিন্ট"
                titleEn="Two-page A4 Order Print"
                descriptionBn="প্রথম পাতায় গ্রাহক ইনভয়েস ও কুরিয়ার স্টিকার; দ্বিতীয় পাতায় সুপার অ্যাডমিনের অভ্যন্তরীণ কপি।"
                descriptionEn="First page: customer invoice and courier label. Second page: Super Admin internal report."
                whereItWorksBn="১. প্রিন্ট কিউ: অর্ডার বাছাই করে একসাথে বাল্ক প্রিন্ট বা সিঙ্গেল প্রিন্ট করা যায়। ২. টেম্পলেট সেটিংস: প্রতি অংশের উচ্চতা (mm) ও প্যাকিং চেকলিস্ট কাস্টমাইজ করা যায়। ৩. প্রিন্ট ইতিহাস: কোন অর্ডার কতবার প্রিন্ট হয়েছে (Reprint Warning সহ) তা দেখায়।"
                whereItWorksEn="1. Print Queue: filters, sorts, and prints single or bulk order slips. 2. Template Settings: customizes part heights (mm) and packing checklist items. 3. Print History: tracks print counts and reprint warnings."
                onOffBehaviorBn="প্রথম পাতায় গ্রাহক ও কুরিয়ার কপি, দ্বিতীয় পাতায় শুধু সুপার অ্যাডমিনের অভ্যন্তরীণ কপি।"
                onOffBehaviorEn="The first page contains customer and courier copies; the second is restricted to Super Admin."
                impactBn="ওয়্যারহাউস প্যাকিং, কুরিয়ার হ্যান্ডওভার এবং ডুপ্লিকেট প্রিন্ট প্রতিরোধে সরাসরি কাজ করে।"
                impactEn="Streamlines warehouse packing, courier handover, and duplicate-dispatch prevention."
              />
            </h1>
            <p className="text-xs text-muted">
              {bn
                ? 'A4-এ ইনভয়েস ও কুরিয়ার স্টিকার প্রিন্ট করুন; সুপার অ্যাডমিন অভ্যন্তরীণ কপিও পাবেন।'
                : 'Print the A4 invoice and courier label; Super Admin also receives the internal copy.'}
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
          <Card surface="bg" padding="md" className="space-y-3 print:hidden">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-2">
              <div>
                <h2 className="text-sm font-bold text-ink flex items-center gap-2">
                  <FileText className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                  {bn ? 'PDF ডাউনলোড' : 'Download PDFs'}
                </h2>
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
                  disabled={downloadingPdf || loadingSlips || activeSlipsToPrint.length === 0 || activeSlipsToPrint.length > MAX_PDF_BATCH_ORDERS}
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
                  <p className="text-xs text-muted">{bn ? 'তারিখ অনুযায়ী অর্ডার ফিল্টার করুন; সার্চ ও কুরিয়ার ফিল্টারও কার্যকর থাকবে।' : 'Filter orders by date; search and courier filters still apply.'}</p>
                  <input id={`${idPrefix}-queue-date`} type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} className="w-full min-h-[44px] bg-surface border border-border rounded-[var(--radius-sm)] p-2 text-ink" />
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

              </div>
              <p className="text-xs text-muted">{isSuperAdmin ? (bn ? 'পৃষ্ঠা ১: ইনভয়েস ও স্টিকার · পৃষ্ঠা ২: অভ্যন্তরীণ সারাংশ। লেনদেন ও কার্যক্রমসহ পূর্ণ রিপোর্টের জন্য PDF ডাউনলোড করুন।' : 'Page 1: invoice and sticker · Page 2: internal summary. Download the PDF for the full report, including transactions and activity.') : (bn ? 'পৃষ্ঠা ১: ইনভয়েস ও স্টিকার' : 'Page 1: invoice and sticker')}. {bn ? 'তথ্য বেশি হলে ধারাবাহিক পাতার জন্য PDF ডাউনলোড করুন।' : 'For lengthy orders, download the PDF for continuation pages.'}</p>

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
                      activeSlipsToPrint.length === 0 || loadingSlips
                    }
                    leftIcon={<Printer className="w-4 h-4" aria-hidden="true" />}
                  >
                    {bn ? `A4 প্রিন্ট (${formatLocaleNumber(activeSlipsToPrint.length, locale)})` : `Print A4 (${activeSlipsToPrint.length})`}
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
          {activeSlipsToPrint.length === 0 ? (
            <Card surface="bg" padding="md" className="text-center py-8 space-y-2 print:hidden">
              <p className="text-sm font-semibold text-ink">
                {bn
                  ? 'প্রিভিউ বা প্রিন্ট করার জন্য কোনো অর্ডার নির্বাচন করা হয়নি'
                  : 'No orders selected for preview or printing'}
              </p>
              <p className="text-xs text-muted">
                {bn
                  ? 'উপরের তালিকা থেকে এক বা একাধিক অর্ডার নির্বাচন করুন অথবা "সব সিলেক্ট" বাটনে ক্লিক করুন।'
                  : 'Select one or more orders from the queue above, or click "Select all" to preview and print.'}
              </p>
            </Card>
          ) : (
            <PrintableSlipsDocument
              slips={activeSlipsToPrint}
              visibleParts={effectiveVisibleParts}
              printConfig={printConfig}
              printDesign={initialPrintDesign}
              siteSettings={siteSettings}
              locale={locale}
              isSuperAdmin={isSuperAdmin}
              isVendor={isVendor}
              containerRef={printableRef}
            />
          )}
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
                <span>{bn ? 'PDF ডিজাইন (প্রয়োজনে অতিরিক্ত পৃষ্ঠা)' : 'PDF design (continuation pages as needed)'}</span>
              </h2>
              <p className="text-xs text-muted">
                {bn
                  ? 'এই ডিজাইন সেটিংস ডাউনলোড করা PDF-এ প্রযোজ্য; ব্রাউজারের সরাসরি প্রিন্টে নয়। গ্রাহকের নাম, ফোন, ঠিকানা ও অঙ্ক বাধ্যতামূলক। বাংলা ফন্টের আকার ও বোল্ড পরিবর্তন করা যায়।'
                  : 'These design settings apply to downloaded PDFs, not direct browser printing. Customer name, phone, address and amounts are mandatory. Bangla font size and bold can be changed.'}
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
                    <DraftNumberInput
                      min={0}
                      max={1.5}
                      step={0.1}
                      className="mt-1 min-h-[44px] lg:min-h-[38px] w-full text-base lg:text-sm border border-border rounded-[var(--radius-sm)] p-2 bg-bg text-ink"
                      value={pdfDesign.tableBorderWidthPt}
                      onCommit={(next) => setPdfDesign((d) => ({ ...d, tableBorderWidthPt: next }))}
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
                    <DraftNumberInput
                      min={3}
                      max={10}
                      step={1}
                      className="mt-1 min-h-[44px] lg:min-h-[38px] w-full text-base lg:text-sm border border-border rounded-[var(--radius-sm)] p-2 bg-bg text-ink"
                      value={pdfDesign.rowPaddingPt}
                      onCommit={(next) => setPdfDesign((d) => ({ ...d, rowPaddingPt: next }))}
                    />
                  </label>
                  <label className="block text-sm font-medium text-ink">
                    {bn ? 'সেকশন গ্যাপ (pt)' : 'Section gap (pt)'}
                    <DraftNumberInput
                      min={8}
                      max={20}
                      step={1}
                      className="mt-1 min-h-[44px] lg:min-h-[38px] w-full text-base lg:text-sm border border-border rounded-[var(--radius-sm)] p-2 bg-bg text-ink"
                      value={pdfDesign.sectionGapPt}
                      onCommit={(next) => setPdfDesign((d) => ({ ...d, sectionGapPt: next }))}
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
                  {bn ? 'ট্যাক্স প্রিভিউ হার (%; প্রকৃত হিসাবে পরিবর্তন আনে না)' : 'Tax preview rate (%; does not change accounting)'}
                  <DraftNumberInput
                    min={0}
                    max={25}
                    step={0.5}
                    className="mt-1 min-h-[44px] lg:min-h-[38px] w-full text-base lg:text-sm border border-border rounded-[var(--radius-sm)] p-2 bg-bg text-ink"
                    value={pdfDesign.vatOnMarginBps / 100}
                    onCommit={(next) =>
                      setPdfDesign((d) => ({ ...d, vatOnMarginBps: Math.round(next * 100) }))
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
                  disabled={savingDesign} isLoading={savingDesign}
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
                disabled={savingCourier} isLoading={savingCourier}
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
                  ? 'ইনভয়েসের অংশের শিরোনাম ও গ্রাহক ফুটনোট নিয়ন্ত্রণ করুন।'
                  : 'Configure copy headings, height targets, and customer footnotes.'}
              </p>
            </div>

            <form onSubmit={handleSaveTemplateConfig} className="space-y-4">
              <p className="text-xs text-muted">{bn ? 'A4: প্রথম পাতায় ইনভয়েস ও স্টিকার; দ্বিতীয় পাতায় অভ্যন্তরীণ কপি।' : 'A4: invoice and sticker on page 1; internal copy on page 2.'}</p>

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

                <div className="sm:col-span-3 space-y-3 border border-border rounded-[var(--radius-sm)] p-3 bg-surface/50">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-sm font-semibold text-ink min-h-[44px] cursor-pointer">
                      <input
                        type="checkbox"
                        className="h-5 w-5"
                        checked={printConfig.autoSyncSiteSettings !== false}
                        onChange={(e) =>
                          setPrintConfig((p) => ({
                            ...p,
                            autoSyncSiteSettings: e.target.checked,
                          }))
                        }
                      />
                      <span>
                        {bn
                          ? 'সাইট সেটিংস থেকে ব্র্যান্ড নাম, হেল্পলাইন ও প্রেরক ঠিকানা অটো-সিংক করুন'
                          : 'Auto-sync brand name, helpline & sender address from Site Settings'}
                      </span>
                    </label>
                    <span className="font-mono text-xs text-muted">
                      {bn ? 'বর্তমান সিংক:' : 'Synced:'}{' '}
                      {(bn ? siteSettings.brandNameBn : siteSettings.brandNameEn) || 'Panchabindu'} ·{' '}
                      {siteSettings.supportPhone || '—'}
                    </span>
                  </div>

                  {printConfig.autoSyncSiteSettings === false && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                      <Input
                        label={bn ? 'কাস্টম হেল্পলাইন (Part 1 ও Part 2)' : 'Override Support Phone (Part 1 & 2)'}
                        maxLength={40}
                        value={printConfig.overrideSupportPhone ?? ''}
                        onChange={(e) =>
                          setPrintConfig((p) => ({ ...p, overrideSupportPhone: e.target.value }))
                        }
                      />
                      <Input
                        label={bn ? 'কাস্টম প্রেরকের নাম' : 'Override Sender Name'}
                        maxLength={100}
                        value={printConfig.overrideSenderNameBn ?? ''}
                        onChange={(e) =>
                          setPrintConfig((p) => ({ ...p, overrideSenderNameBn: e.target.value }))
                        }
                      />
                      <Input
                        label={bn ? 'কাস্টম প্রেরক ঠিকানা' : 'Override Sender Address'}
                        maxLength={240}
                        value={printConfig.overrideSenderAddressBn ?? ''}
                        onChange={(e) =>
                          setPrintConfig((p) => ({ ...p, overrideSenderAddressBn: e.target.value }))
                        }
                      />
                    </div>
                  )}
                </div>

                <div className="sm:col-span-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label={bn ? 'পণ্য গ্রহণের নির্দেশনা (Part 1)' : 'Receiving / Unboxing Instructions (Part 1)'}
                    maxLength={300}
                    value={printConfig.footerNoteBn}
                    onChange={(e) =>
                      setPrintConfig((p) => ({
                        ...p,
                        footerNoteBn: e.target.value,
                      }))
                    }
                  />
                  <Input
                    label={bn ? 'রিটার্ন ও এক্সচেঞ্জ নীতিমালা (Part 1)' : 'Return & Exchange Policy (Part 1)'}
                    maxLength={400}
                    value={printConfig.returnPolicyBn ?? ''}
                    onChange={(e) =>
                      setPrintConfig((p) => ({
                        ...p,
                        returnPolicyBn: e.target.value,
                      }))
                    }
                  />
                  <Input
                    label={bn ? 'প্রয়োজনীয় সাপোর্ট তথ্য (Part 1)' : 'Support Information (Part 1)'}
                    maxLength={300}
                    value={printConfig.supportInfoBn ?? ''}
                    onChange={(e) =>
                      setPrintConfig((p) => ({
                        ...p,
                        supportInfoBn: e.target.value,
                      }))
                    }
                  />
                  <Input
                    label={bn ? 'ডিফল্ট পার্সেল ধরন (Part 2)' : 'Default Parcel Type (Part 2)'}
                    maxLength={80}
                    value={printConfig.defaultParcelTypeBn ?? ''}
                    onChange={(e) =>
                      setPrintConfig((p) => ({
                        ...p,
                        defaultParcelTypeBn: e.target.value,
                      }))
                    }
                  />
                </div>

                <fieldset className="sm:col-span-3 space-y-2 border border-border rounded-[var(--radius-sm)] p-3">
                  <legend className="text-xs font-bold text-ink px-1">
                    {bn ? '৩-অংশের সেকশন দৃশ্যমানতা (ব্রাউজার প্রিন্ট ও PDF উভয়েই প্রযোজ্য)' : '3-Part Section Visibility (applies to both Browser Print & PDF)'}
                  </legend>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs text-ink">
                    {([
                      { key: 'showPart1PaymentRef', bn: 'Part 1: পেমেন্ট রেফারেন্স', en: 'Part 1: Payment Ref' },
                      { key: 'showPart1Policies', bn: 'Part 1: নির্দেশনা ও নীতিমালা', en: 'Part 1: Policies & Support' },
                      { key: 'showCourierDeliveryCharge', bn: 'Part 2: ডেলিভারি চার্জ', en: 'Part 2: Delivery Charge' },
                      { key: 'showPart2ParcelType', bn: 'Part 2: পার্সেল ধরন', en: 'Part 2: Parcel Type' },
                      { key: 'showPart3PaymentSubmissions', bn: 'Part 3: পেমেন্ট রিভিউ', en: 'Part 3: Payment Review' },
                      { key: 'showPart3ProfitFormula', bn: 'Part 3: লাভের ফর্মুলা', en: 'Part 3: Profit Formula' },
                      { key: 'showPart3QcChecklist', bn: 'Part 3: গুদাম QC চেকলিস্ট', en: 'Part 3: QC Checklist' },
                      { key: 'showPart3Confirmation', bn: 'Part 3: স্টাফ কনফার্মেশন', en: 'Part 3: Confirmation' },
                    ] as const).map((toggle) => (
                      <label key={toggle.key} className="flex items-center gap-2 min-h-[40px] cursor-pointer">
                        <input
                          type="checkbox"
                          className="h-4 w-4"
                          checked={printConfig[toggle.key] !== false}
                          onChange={(e) =>
                            setPrintConfig((p) => ({ ...p, [toggle.key]: e.target.checked }))
                          }
                        />
                        <span>{bn ? toggle.bn : toggle.en}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              </div>

              <div className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium text-ink">
                  <label htmlFor={`${idPrefix}-tpl-checklist`}>
                    {bn
                      ? 'গুদাম QC চেকলিস্ট (প্রতি লাইনে একটি, সর্বোচ্চ ২০টি)'
                      : 'Warehouse QC checklist (one item per line, max 20)'}
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setPrintConfig((p) => ({ ...p, checklistItemsBn: [...DEFAULT_QC_ITEMS_BN] }))
                      }
                      className="text-xs underline text-muted hover:text-ink cursor-pointer"
                    >
                      {bn ? 'ডিফল্ট ৫টি QC রিস্টোর' : 'Restore 5 default QC checks'}
                    </button>
                    <span className="font-mono text-xs text-muted">
                      {formatLocaleNumber(
                        printConfig.checklistItemsBn.filter((l) => l.trim().length > 0).length,
                        locale
                      )}
                      /{formatLocaleNumber(20, locale)}
                    </span>
                  </div>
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
                  disabled={savingConfig} isLoading={savingConfig}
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
