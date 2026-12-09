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

export interface PdfDesignSettings {
  accentHex: string;
  logoPosition: PdfLogoPosition;
  fontScale: number;
  boldHeadings: boolean;
  showSection: PdfDesignSectionFlags;
  showField: Record<PdfToggleableField, boolean>;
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
};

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
  };
}
