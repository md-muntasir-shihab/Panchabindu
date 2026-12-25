/**
 * Design settings shared by the Page 1 and Page 2 renderers.
 *
 * The admin stores a richer `OrderPrintConfig` in the runtime store; this module accepts that
 * shape structurally (no import from the admin layer, so the PDF layer stays a leaf) and turns it
 * into the small, validated object the renderers read. Invalid values never reach a PDF: every
 * field falls back to a documented default instead of throwing while a print is running.
 */

export type PdfLogoPosition = 'left' | 'center' | 'right' | 'hidden';

/** Fields an admin may toggle on Page 1. Everything else is mandatory by design. */
export const PDF_TOGGLEABLE_FIELDS = [
  'customerAlternatePhone',
  'customerEmail',
  'customerCarrier',
  'customerType',
  'itemSku',
  'itemVariant',
  'itemThumbnail',
  'customerNote',
  'packagingChecklist',
] as const;

export type PdfToggleableField = (typeof PDF_TOGGLEABLE_FIELDS)[number];

/**
 * These carry legally or operationally required content (who, where, what, how much, the
 * courier tracking code). The server refuses to hide them even if a request asks.
 */
export const PDF_LOCKED_FIELDS: readonly string[] = [
  'customerName',
  'customerPhone',
  'fullAddress',
  'items',
  'paymentBreakdown',
  'advancePaid',
  'courierSticker',
];

export interface PdfDesignSectionFlags {
  businessHeader: boolean;
  customerInfo: boolean;
  address: boolean;
  items: boolean;
  totals: boolean;
  notes: boolean;
  packaging: boolean;
  sticker: boolean;
}

/** Every label an admin may rename. Anything not listed keeps its built-in text. */
export const PDF_LABEL_DEFAULTS = {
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
} as const;

export type PdfLabelKey = keyof typeof PDF_LABEL_DEFAULTS;
export const PDF_LABEL_KEYS = Object.keys(PDF_LABEL_DEFAULTS) as PdfLabelKey[];
export const MAX_LABEL_LENGTH = 60;

/** Admin-defined static lines printed on Page 1 and/or Page 2. */
export interface PdfCustomField {
  key: string;
  label: string;
  value: string;
  showOnPage1: boolean;
  showOnPage2: boolean;
}

export const MAX_CUSTOM_FIELDS = 5;

export interface PdfTableSettings {
  /** Rule thickness in points; 0 hides the item row separators. */
  borderWidthPt: number;
  borderHex: string;
  /** Extra vertical padding inside an item row, in points. */
  rowPaddingPt: number;
}

export interface PdfFinancialSettings {
  /** VAT preview applied to the printed platform margin. Stored accounting is not changed. */
  vatOnMarginBps: number;
  /** Default courier COD fee estimate in basis points (100 = 1%). Overridden per courier when set. */
  courierCodFeeBps?: number;
  /** Configurable MFS cash-out / gateway fee estimates in basis points (default 185 = 1.85%). */
  mfsFeeBps?: {
    bkash: number;
    nagad: number;
    rocket: number;
  };
}

export interface PdfDesignSettings {
  accentHex: string;
  logoPosition: PdfLogoPosition;
  fontScale: number;
  boldHeadings: boolean;
  showSection: PdfDesignSectionFlags;
  showField: Record<PdfToggleableField, boolean>;
  labels: Record<PdfLabelKey, string>;
  customFields: PdfCustomField[];
  table: PdfTableSettings;
  sectionGapPt: number;
  financial: PdfFinancialSettings;
}

export const DEFAULT_PDF_DESIGN: PdfDesignSettings = {
  accentHex: '#216bdb',
  logoPosition: 'left',
  fontScale: 1,
  boldHeadings: true,
  showSection: {
    businessHeader: true,
    customerInfo: true,
    address: true,
    items: true,
    totals: true,
    notes: true,
    packaging: true,
    sticker: true,
  },
  showField: {
    customerAlternatePhone: true,
    customerEmail: true,
    customerCarrier: true,
    customerType: true,
    itemSku: true,
    itemVariant: true,
    itemThumbnail: true,
    customerNote: true,
    packagingChecklist: true,
  },
  labels: { ...PDF_LABEL_DEFAULTS },
  customFields: [],
  table: { borderWidthPt: 0.6, borderHex: '#c9d1d9', rowPaddingPt: 6 },
  sectionGapPt: 16,
  financial: {
    vatOnMarginBps: 500,
    courierCodFeeBps: 100,
    mfsFeeBps: { bkash: 185, nagad: 185, rocket: 185 },
  },
};

export const MIN_ROW_PADDING_PT = 3;
export const MAX_ROW_PADDING_PT = 10;
export const MAX_TABLE_BORDER_PT = 1.5;
export const MIN_SECTION_GAP_PT = 8;
export const MAX_SECTION_GAP_PT = 20;
export const MAX_VAT_BPS = 2500;

export const MIN_FONT_SCALE = 0.85;
export const MAX_FONT_SCALE = 1.15;

const HEX_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

/** Returns a normalised `#rrggbb` string, or null when the input is not a usable colour. */
export function normalizeHexColor(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!HEX_PATTERN.test(trimmed)) return null;
  let hex = trimmed.slice(1).toLowerCase();
  if (hex.length === 3) hex = hex.replace(/(.)/g, '$1$1');
  return `#${hex.slice(0, 6)}`;
}

export function hexToRgb01(hex: string): { r: number; g: number; b: number } | null {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return null;
  return {
    r: parseInt(normalized.slice(1, 3), 16) / 255,
    g: parseInt(normalized.slice(3, 5), 16) / 255,
    b: parseInt(normalized.slice(5, 7), 16) / 255,
  };
}

/** True when white text would be hard to read on the given accent colour. */
export function prefersDarkTextOnAccent(accentHex: string): boolean {
  const rgb = hexToRgb01(accentHex);
  if (!rgb) return false;
  return 0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b > 0.6;
}

/** Clamps a font scale to the supported range and rounds it to the 0.05 step the UI offers. */
export function clampFontScale(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return DEFAULT_PDF_DESIGN.fontScale;
  const clamped = Math.min(MAX_FONT_SCALE, Math.max(MIN_FONT_SCALE, numeric));
  // Round to the 0.05 step without binary floating point noise (0.85, not 0.8500000000000001).
  return Math.round(clamped * 20) / 20;
}

/** Minimal structural shape of the stored config. Kept loose so an older stored value still loads. */
export interface PdfDesignConfigInput {
  layout?: {
    accentHex?: unknown;
    logoPosition?: unknown;
    showBusinessHeader?: unknown;
    showCustomerInfo?: unknown;
    showAddress?: unknown;
    showItems?: unknown;
    showTotals?: unknown;
    showNotes?: unknown;
    showPackaging?: unknown;
    showSticker?: unknown;
  };
  typography?: { fontScale?: unknown; boldHeadings?: unknown };
  fields?: Record<string, { visible?: unknown } | undefined>;
  labels?: Record<string, unknown>;
  customFields?: unknown;
  table?: { borderWidthPt?: unknown; borderHex?: unknown; rowPaddingPt?: unknown };
  spacing?: { sectionGapPt?: unknown };
  financial?: {
    vatOnMarginBps?: unknown;
    courierCodFeeBps?: unknown;
    mfsFeeBps?: {
      bkash?: unknown;
      nagad?: unknown;
      rocket?: unknown;
    };
  } | Record<string, unknown>;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(max, Math.max(min, Math.round(numeric * 10) / 10));
}

/** Empty or over-long label text is rejected: the built-in label is better than a blank band. */
export function normalizeLabelOverrides(input: unknown): Partial<Record<PdfLabelKey, string>> {
  if (!input || typeof input !== 'object') return {};
  const out: Partial<Record<PdfLabelKey, string>> = {};
  for (const key of PDF_LABEL_KEYS) {
    const raw = (input as Record<string, unknown>)[key];
    if (typeof raw !== 'string') continue;
    // Drop control characters (no glyphs, can corrupt a printed band) without a regex.
    let clean = '';
    for (const char of raw) {
      const code = char.charCodeAt(0);
      clean += code < 0x20 || code === 0x7f ? ' ' : char;
    }
    clean = clean.trim();
    if (!clean) continue;
    out[key] = clean.slice(0, MAX_LABEL_LENGTH);
  }
  return out;
}

export function normalizeCustomFields(input: unknown): PdfCustomField[] {
  if (!Array.isArray(input)) return [];
  const out: PdfCustomField[] = [];
  const seen = new Set<string>();
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    const key = typeof entry.key === 'string' ? entry.key.trim().toLowerCase() : '';
    const label = typeof entry.label === 'string' ? entry.label.trim() : '';
    const value = typeof entry.value === 'string' ? entry.value.trim() : '';
    if (!/^[a-z0-9_]{1,24}$/.test(key) || !label || !value || seen.has(key)) continue;
    seen.add(key);
    out.push({
      key,
      label: label.slice(0, 40),
      value: value.slice(0, 120),
      showOnPage1: entry.showOnPage1 !== false,
      showOnPage2: entry.showOnPage2 === true,
    });
    if (out.length >= MAX_CUSTOM_FIELDS) break;
  }
  return out;
}

const LOGO_POSITIONS: readonly PdfLogoPosition[] = ['left', 'center', 'right', 'hidden'];

function pickFlag(value: unknown, fallback: boolean, locked = false): boolean {
  if (locked) return true;
  return typeof value === 'boolean' ? value : fallback;
}

/**
 * Turns a stored config into renderer settings. Locked sections stay on, unknown field keys are
 * dropped, and every invalid value keeps the default.
 */
export function resolvePdfDesign(config?: PdfDesignConfigInput): PdfDesignSettings {
  const layout = config?.layout;
  const typography = config?.typography;
  const accent = normalizeHexColor(layout?.accentHex) ?? DEFAULT_PDF_DESIGN.accentHex;
  const logoPosition = LOGO_POSITIONS.includes(layout?.logoPosition as PdfLogoPosition)
    ? (layout?.logoPosition as PdfLogoPosition)
    : DEFAULT_PDF_DESIGN.logoPosition;

  const showField = { ...DEFAULT_PDF_DESIGN.showField };
  for (const field of PDF_TOGGLEABLE_FIELDS) {
    const stored = config?.fields?.[field]?.visible;
    if (typeof stored === 'boolean') showField[field] = stored;
  }

  const rawFin = (config?.financial ?? {}) as {
    vatOnMarginBps?: unknown;
    courierCodFeeBps?: unknown;
    mfsFeeBps?: { bkash?: unknown; nagad?: unknown; rocket?: unknown };
  };
  const defaultMfs = DEFAULT_PDF_DESIGN.financial.mfsFeeBps!;

  return {
    accentHex: accent,
    logoPosition,
    fontScale: clampFontScale(typography?.fontScale ?? DEFAULT_PDF_DESIGN.fontScale),
    boldHeadings:
      typeof typography?.boldHeadings === 'boolean'
        ? typography.boldHeadings
        : DEFAULT_PDF_DESIGN.boldHeadings,
    showSection: {
      businessHeader: pickFlag(layout?.showBusinessHeader, true),
      customerInfo: pickFlag(layout?.showCustomerInfo, true, true),
      address: pickFlag(layout?.showAddress, true),
      items: pickFlag(layout?.showItems, true, true),
      totals: pickFlag(layout?.showTotals, true, true),
      notes: pickFlag(layout?.showNotes, true),
      packaging: pickFlag(layout?.showPackaging, true),
      sticker: pickFlag(layout?.showSticker, true, true),
    },
    showField,
    labels: { ...PDF_LABEL_DEFAULTS, ...normalizeLabelOverrides(config?.labels) },
    customFields: normalizeCustomFields(config?.customFields),
    table: {
      borderWidthPt: clampNumber(
        config?.table?.borderWidthPt,
        0,
        MAX_TABLE_BORDER_PT,
        DEFAULT_PDF_DESIGN.table.borderWidthPt,
      ),
      borderHex: normalizeHexColor(config?.table?.borderHex) ?? DEFAULT_PDF_DESIGN.table.borderHex,
      rowPaddingPt: clampNumber(
        config?.table?.rowPaddingPt,
        MIN_ROW_PADDING_PT,
        MAX_ROW_PADDING_PT,
        DEFAULT_PDF_DESIGN.table.rowPaddingPt,
      ),
    },
    sectionGapPt: clampNumber(
      config?.spacing?.sectionGapPt,
      MIN_SECTION_GAP_PT,
      MAX_SECTION_GAP_PT,
      DEFAULT_PDF_DESIGN.sectionGapPt,
    ),
    financial: {
      vatOnMarginBps: clampNumber(
        rawFin.vatOnMarginBps,
        0,
        MAX_VAT_BPS,
        DEFAULT_PDF_DESIGN.financial.vatOnMarginBps,
      ),
      courierCodFeeBps: clampNumber(
        rawFin.courierCodFeeBps,
        0,
        1500,
        DEFAULT_PDF_DESIGN.financial.courierCodFeeBps ?? 100,
      ),
      mfsFeeBps: {
        bkash: clampNumber(rawFin.mfsFeeBps?.bkash, 0, 1500, defaultMfs.bkash),
        nagad: clampNumber(rawFin.mfsFeeBps?.nagad, 0, 1500, defaultMfs.nagad),
        rocket: clampNumber(rawFin.mfsFeeBps?.rocket, 0, 1500, defaultMfs.rocket),
      },
    },
  };
}
