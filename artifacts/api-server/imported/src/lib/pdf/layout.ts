import {
  type PDFDocument,
  type PDFFont,
  type PDFPage,
  type Color,
  rgb,
} from 'pdf-lib';
import {
  drawBanglaText,
  measureLine,
  wrapText,
  type BanglaFont,
} from './bangla-typesetter';

/**
 * Shared A4 layout kernel for the two-page order document.
 *
 * Page 1 (customer invoice + courier sticker) and Page 2 (internal report)
 * used to carry duplicated PageWriter classes with slightly different margins
 * and helpers. This module is the single source for both, plus a density
 * system that fits a normal order into exactly two A4 pages without dropping
 * fields: font sizes, line gaps, section spacing and thumbnail size scale
 * with the chosen profile, and when the content still overflows,
 * continuation pages are emitted instead of hidden content.
 */

/** Stable order date in Bangladesh time. Missing/invalid values remain unknown. */
export function formatOrderDate(iso: string | undefined): string {
  if (!iso) return '—';
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return '—';
  return new Intl.DateTimeFormat('bn-BD', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka' }).format(value);
}

export const A4 = { width: 595.28, height: 841.89 } as const;

export type DensityProfile = 'comfortable' | 'compact' | 'dense';

export interface DensityFactors {
  /** Multiplier applied to base font sizes. */
  readonly fontSizeFactor: number;
  /** Multiplier applied to line gaps / row heights. */
  readonly lineGapFactor: number;
  /** Product thumbnail edge, in points. */
  readonly thumbnailPx: number;
  /** Vertical space between sections. */
  readonly sectionGapPt: number;
  /** Vertical padding inside a table row. */
  readonly rowPaddingPt: number;
}

/** Colours a renderer draws with. Page 1 derives them from the admin accent colour. */
export interface PdfPalette {
  readonly ink: Color;
  readonly muted: Color;
  readonly rule: Color;
  readonly white: Color;
  readonly brand: Color;
  readonly brandDark: Color;
  readonly brandWash: Color;
  /** Text colour that stays readable on `brand`. */
  readonly onBrand: Color;
}

export const DEFAULT_PALETTE: PdfPalette = {
  ink: rgb(0.09, 0.11, 0.15),
  muted: rgb(0.42, 0.45, 0.5),
  rule: rgb(0.82, 0.85, 0.89),
  white: rgb(1, 1, 1),
  brand: rgb(0.13, 0.42, 0.85),
  brandDark: rgb(0.07, 0.24, 0.55),
  brandWash: rgb(0.94, 0.96, 0.99),
  onBrand: rgb(1, 1, 1),
};

export const DENSITY_PROFILES: Record<DensityProfile, DensityFactors> = {
  comfortable: { fontSizeFactor: 1.0, lineGapFactor: 1.0, thumbnailPx: 20, sectionGapPt: 16, rowPaddingPt: 6 },
  compact: { fontSizeFactor: 0.94, lineGapFactor: 0.95, thumbnailPx: 16, sectionGapPt: 12, rowPaddingPt: 4 },
  dense: { fontSizeFactor: 0.88, lineGapFactor: 0.9, thumbnailPx: 12, sectionGapPt: 9, rowPaddingPt: 3 },
};

/** Most readable first; `pickDensityProfile` walks this order. */
export const DENSITY_ORDER: readonly DensityProfile[] = ['comfortable', 'compact', 'dense'];

/**
 * Picks the densest profile whose estimated content height fits the page
 * budget. If none fits, returns the densest profile and the caller must let
 * the writer continue onto extra pages — data is never omitted.
 */
export function pickDensityProfile(
  measure: (profile: DensityProfile) => number,
  targetPageCount = 2,
  margin = 36,
): DensityProfile {
  const budget = targetPageCount * A4.height - targetPageCount * margin * 2;
  for (const profile of DENSITY_ORDER) {
    if (measure(profile) <= budget) return profile;
  }
  return DENSITY_ORDER[DENSITY_ORDER.length - 1]!;
}

/** Strips control characters (no glyphs, can corrupt a text run). Never length-truncates. */
export function sanitizeText(text: string | undefined | null): string {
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
  return cleaned;
}

export interface LayoutEvent {
  kind: 'label' | 'value' | 'paragraph' | 'identity';
  label?: string;
  text: string;
  page: number;
  x: number;
  y: number;
}

export interface PageWriterOptions {
  margin: number;
  observeLine?: (event: LayoutEvent) => void;
  /** Draw the running order-number header on continuation pages. */
  runningHeader?: boolean;
  /** Actual order creation time, not the time of PDF generation. */
  orderCreatedAt?: string;
  /** Admin-controlled palette. Defaults to the brand palette. */
  palette?: PdfPalette;
  /** Admin-controlled text scale (0.85–1.15). Applied to the writer's own text helpers. */
  fontScale?: number;
  /** Compact fit profile used only when a caller needs a fixed page budget. */
  density?: DensityProfile;
  /** Additional auto-compaction multiplier (0.55–1.0) when fitting content onto one page. */
  fitScale?: number;
  /** Additional vertical gap multiplier (0.55–1.0) for tight single-page layouts. */
  lineGapMultiplier?: number;
  /** Optional readable font floor in points (e.g., 6.0pt during single-page auto-compaction). */
  minFontPt?: number;
  /** Optional line-height multiplier override for body paragraphs. */
  paragraphLineHeight?: number;
  /** When true, computes exact pagination and cursor geometry without drawing PDF streams. */
  dryRun?: boolean;
  /** Optional hook invoked immediately after adding a page, before running header or content. */
  onPageCreated?: (page: PDFPage, pageNumber: number) => void;
}

/**
 * Cursor-based writer shared by the customer page and the internal page.
 * `ensure(height)` starts a continuation page when the next block does not
 * fit; blocks that must stay atomic (the courier sticker, section titles)
 * call `ensure` with their full height before drawing.
 */
export class PageWriter {
  page: PDFPage = null as unknown as PDFPage;
  y = 0;
  pageCount = 0;

  readonly doc: PDFDocument;
  readonly font: BanglaFont;
  readonly latin: PDFFont;
  readonly latinBold: PDFFont;
  readonly orderNo: string;
  readonly dryRun: boolean;
  private readonly margin: number;
  private readonly observeLine?: PageWriterOptions['observeLine'];
  private readonly runningHeader: boolean;
  private readonly orderCreatedAt: string;
  private readonly _palette: PdfPalette;
  private readonly _fontScale: number;
  private readonly _density: DensityFactors;
  private readonly _fitScale: number;
  private readonly _lineGapMultiplier: number;
  private readonly _minFontPt: number;
  private readonly _paragraphLineHeight: number;
  private readonly onPageCreated?: PageWriterOptions['onPageCreated'];

  constructor(
    doc: PDFDocument,
    font: BanglaFont,
    latin: PDFFont,
    latinBold: PDFFont,
    orderNo: string,
    options: PageWriterOptions,
  ) {
    this.doc = doc;
    this.font = font;
    this.latin = latin;
    this.latinBold = latinBold;
    this.orderNo = orderNo;
    this.margin = options.margin;
    this.observeLine = options.observeLine;
    this.runningHeader = options.runningHeader ?? true;
    this.orderCreatedAt = options.orderCreatedAt ?? '';
    this._palette = options.palette ?? DEFAULT_PALETTE;
    const scale = options.fontScale ?? 1;
    this._fontScale = Number.isFinite(scale) ? Math.min(1.15, Math.max(0.85, scale)) : 1;
    this._density = DENSITY_PROFILES[options.density ?? 'comfortable'];
    const fitScale = options.fitScale ?? 1;
    this._fitScale = Number.isFinite(fitScale) ? Math.min(1, Math.max(0.55, fitScale)) : 1;
    const gapMult = options.lineGapMultiplier ?? 1;
    this._lineGapMultiplier = Number.isFinite(gapMult) ? Math.min(1, Math.max(0.5, gapMult)) : 1;
    const minPt = options.minFontPt ?? 0;
    this._minFontPt = Number.isFinite(minPt) && minPt > 0 ? minPt : 0;
    const paraLh = options.paragraphLineHeight ?? 1.35;
    this._paragraphLineHeight = Number.isFinite(paraLh) ? Math.min(1.5, Math.max(1.05, paraLh)) : 1.35;
    this.dryRun = options.dryRun === true;
    this.onPageCreated = options.onPageCreated;
  }

  get palette(): PdfPalette {
    return this._palette;
  }

  get fontScale(): number {
    return this._fontScale;
  }

  get gapFactor(): number {
    return this._density.lineGapFactor * this._lineGapMultiplier;
  }

  /** Scales a font size while enforcing any configured minimum readable floor. */
  size(points: number): number {
    const scaled = points * this._fontScale * this._density.fontSizeFactor * this._fitScale;
    const bounded = this._minFontPt > 0 ? Math.max(this._minFontPt, scaled) : scaled;
    return Math.round(bounded * 100) / 100;
  }

  get contentWidth(): number {
    return A4.width - this.margin * 2;
  }

  newPage(withRunningHeader = false): void {
    if (!this.dryRun) {
      this.page = this.doc.addPage([A4.width, A4.height]);
      this.pageCount += 1;
      this.onPageCreated?.(this.page, this.pageCount);
    } else {
      this.pageCount += 1;
    }
    this.y = A4.height - this.margin;
    if (withRunningHeader || (this.runningHeader && this.pageCount > 1)) {
      this.drawRunningHeader();
    }
  }

  private drawRunningHeader(): void {
    const identity = `অর্ডার: ${sanitizeText(this.orderNo)}  ·  অর্ডারের তারিখ: ${formatOrderDate(this.orderCreatedAt)}`;
    const top = A4.height - this.margin - 8;
    let ruleY: number;
    if (this.dryRun) {
      const lines = wrapText(this.font, identity, 8, this.contentWidth);
      const lastBaselineY = top - Math.max(0, lines.length - 1) * (1.35 * 8);
      ruleY = lastBaselineY - 7;
    } else {
      const drawn = drawBanglaText(this.page, this.font, identity, {
        x: this.margin, y: top, fontSize: 8, color: this._palette.ink, maxWidth: this.contentWidth,
        onLine: (text) => this.observeLine?.({ kind: 'identity', label: 'running-identity', text, page: this.pageCount, x: this.margin, y: top }),
      });
      ruleY = drawn.lastBaselineY - 7;
      this.page.drawLine({
        start: { x: this.margin, y: ruleY },
        end: { x: A4.width - this.margin, y: ruleY },
        thickness: 0.6,
        color: this._palette.rule,
      });
    }
    this.y = ruleY - 14;
  }

  /** Reserves vertical space, starting a continuation page when it does not fit. */
  recordIdentity(label: string, text: string, x: number, y: number): void {
    if (!this.dryRun) {
      this.observeLine?.({ kind: 'identity', label, text, page: this.pageCount, x, y });
    }
  }

  ensure(height: number, onNewPage?: () => void): void {
    if (this.y - height >= this.margin + 24) return;
    this.newPage(true);
    onNewPage?.();
  }

  gap(height: number): void {
    this.y -= height * this.gapFactor;
  }

  /** Reports a rendered label/value line to in-process layout diagnostics only. */
  recordLine(kind: LayoutEvent['kind'], label: string | undefined, text: string, x: number, y: number): void {
    if (!this.dryRun) {
      this.observeLine?.({ kind, ...(label ? { label } : {}), text, page: this.pageCount, x, y });
    }
  }

  /** Draws a rectangle safely (no-op during dry-run layout measurement). */
  drawRect(options: {
    x: number;
    y: number;
    width: number;
    height: number;
    color?: Color;
    borderColor?: Color;
    borderWidth?: number;
  }): void {
    if (this.dryRun) return;
    this.page.drawRectangle(options);
  }

  /** Draws a line segment safely (no-op during dry-run layout measurement). */
  drawLineSeg(options: {
    start: { x: number; y: number };
    end: { x: number; y: number };
    thickness?: number;
    color?: Color;
    dashArray?: number[];
  }): void {
    if (this.dryRun) return;
    this.page.drawLine(options);
  }

  /** Draws Bangla text at explicit coordinates safely (skips glyph curves in dry-run). */
  drawBanglaAt(
    text: string,
    options: {
      x: number;
      y: number;
      fontSize: number;
      color?: Color;
      maxWidth?: number;
      lineHeight?: number;
      rawFontSize?: boolean;
      onLine?: (line: string, baselineY: number) => void;
    },
  ): { lineCount: number; lastBaselineY: number } {
    const safe = sanitizeText(text);
    const fontSize = options.rawFontSize ? options.fontSize : this.size(options.fontSize);
    const lhMult = options.lineHeight ?? this._paragraphLineHeight;
    if (this.dryRun) {
      const lines = options.maxWidth
        ? wrapText(this.font, safe, fontSize, options.maxWidth)
        : [safe.replace(/\s+/g, ' ').trim()].filter(Boolean);
      const count = lines.length;
      const lastBaselineY = options.y - Math.max(0, count - 1) * (lhMult * fontSize);
      return { lineCount: count, lastBaselineY };
    }
    const drawn = drawBanglaText(this.page, this.font, safe, {
      x: options.x,
      y: options.y,
      fontSize,
      color: options.color ?? this._palette.ink,
      maxWidth: options.maxWidth,
      lineHeight: lhMult,
      onLine: options.onLine,
    });
    return { lineCount: drawn.lines.length, lastBaselineY: drawn.lastBaselineY };
  }

  /** Draws wrapped Bangla text at the cursor; returns the widest line (points). */
  bangla(
    text: string,
    options: { x?: number; fontSize: number; color?: Color; maxWidth?: number; lineHeight?: number },
  ): number {
    const safe = sanitizeText(text);
    if (!safe) return 0;
    const fontSize = this.size(options.fontSize);
    const lhMult = options.lineHeight ?? 1.35;
    if (this.dryRun) {
      const lines = options.maxWidth
        ? wrapText(this.font, safe, fontSize, options.maxWidth)
        : [safe.replace(/\s+/g, ' ').trim()].filter(Boolean);
      this.y -= Math.max(0, lines.length - 1) * (lhMult * fontSize);
      return 0;
    }
    const drawn = drawBanglaText(this.page, this.font, safe, {
      x: options.x ?? this.margin,
      y: this.y,
      fontSize,
      color: options.color ?? this._palette.ink,
      maxWidth: options.maxWidth,
      lineHeight: lhMult,
    });
    this.y = drawn.lastBaselineY;
    return drawn.width;
  }

  /** Right-aligned single-line Bangla at the cursor. */
  banglaRight(text: string, options: { xRight: number; fontSize: number; color?: Color }): void {
    const safe = sanitizeText(text).slice(0, 60);
    if (!safe || this.dryRun) return;
    const scaled = this.size(options.fontSize);
    const width = measureLine(this.font, safe, scaled);
    drawBanglaText(this.page, this.font, safe, {
      x: options.xRight - width,
      y: this.y,
      fontSize: scaled,
      color: options.color,
    });
  }

  /** ASCII/Latin text (order numbers, SKUs, barcodes) at an explicit coordinate. */
  latinText(text: string, options: { x: number; y?: number; size: number; color?: Color; bold?: boolean; rawSize?: boolean }): void {
    if (this.dryRun) return;
    this.page.drawText(sanitizeText(text).slice(0, 120), {
      x: options.x,
      y: options.y ?? this.y,
      size: options.rawSize ? options.size : this.size(options.size),
      color: options.color ?? this._palette.ink,
      ...(options.bold ? { font: this.latinBold } : { font: this.latin }),
    });
  }

  hr(color: Color = this._palette.rule, thickness = 0.7, dashArray?: number[]): void {
    if (this.dryRun) return;
    this.page.drawLine({
      start: { x: this.margin, y: this.y },
      end: { x: A4.width - this.margin, y: this.y },
      thickness,
      color,
      ...(dashArray ? { dashArray } : {}),
    });
  }

  sectionTitle(text: string, color: Color, bandColor: Color): void {
    const rowScale = this.gapFactor;
    const bandHeight = 16 * rowScale;
    this.ensure(24 * rowScale + 12);
    const titleY = this.y - 11.5 * rowScale;
    if (!this.dryRun) {
      this.page.drawRectangle({
        x: this.margin,
        y: this.y - bandHeight,
        width: this.contentWidth,
        height: bandHeight,
        color: bandColor,
      });
    }
    const title = sanitizeText(text).slice(0, 120);
    if (!this.dryRun) {
      drawBanglaText(this.page, this.font, title, {
        x: this.margin + 8,
        y: titleY,
        fontSize: this.size(8.5),
        color,
      });
      this.observeLine?.({ kind: 'label', label: title, text: title, page: this.pageCount, x: this.margin + 8, y: titleY });
    }
    this.y -= 20 * rowScale;
  }

  keyValue(label: string, value: string, valueColor: Color = INK): void {
    const labelSize = this.size(8);
    const valueSize = this.size(8.5);
    const labels = wrapText(this.font, sanitizeText(label).slice(0, 80), labelSize, 150);
    const values = wrapText(this.font, sanitizeText(value) || '—', valueSize, this.contentWidth - 160);
    const count = Math.max(labels.length, values.length);
    const lineStep = Math.max(labelSize, valueSize) * 1.25 * this._lineGapMultiplier + 2 * this._density.lineGapFactor;
    for (let i = 0; i < count; i += 1) {
      this.ensure(lineStep + 2);
      if (!this.dryRun) {
        if (labels[i]) {
          drawBanglaText(this.page, this.font, labels[i]!, { x: this.margin, y: this.y, fontSize: labelSize, color: this._palette.muted });
          this.observeLine?.({ kind: 'label', label, text: labels[i]!, page: this.pageCount, x: this.margin, y: this.y });
        }
        if (values[i]) {
          drawBanglaText(this.page, this.font, values[i]!, { x: this.margin + 156, y: this.y, fontSize: valueSize, color: valueColor });
          this.observeLine?.({ kind: 'value', label, text: values[i]!, page: this.pageCount, x: this.margin + 156, y: this.y });
        }
      }
      this.y -= lineStep;
    }
  }

  paragraph(
    text: string,
    options: {
      fontSize: number;
      x?: number;
      width?: number;
      color?: Color;
      checkbox?: boolean;
      checkboxSize?: number;
      lineHeight?: number;
    },
  ): void {
    const safe = sanitizeText(text);
    if (!safe) return;
    const x = options.x ?? this.margin;
    const width = options.width ?? this.contentWidth;
    const fontSize = this.size(options.fontSize);
    const lhMult = options.lineHeight ?? this._paragraphLineHeight;
    const boxSize = options.checkboxSize ?? 12;
    const lines = wrapText(this.font, safe, fontSize, width);
    const step = (fontSize * lhMult + 2 * this._lineGapMultiplier) * this._density.lineGapFactor;
    for (const [index, line] of lines.entries()) {
      this.ensure(Math.max(step, fontSize * 1.45) + 2);
      if (!this.dryRun) {
        if (index === 0 && options.checkbox) {
          this.page.drawRectangle({
            x: x - (boxSize + 2),
            y: this.y - 2,
            width: boxSize,
            height: boxSize,
            borderColor: this._palette.ink,
            borderWidth: 1,
            color: this._palette.white,
          });
        }
        drawBanglaText(this.page, this.font, line, {
          x,
          y: this.y,
          fontSize,
          color: options.color,
        });
        this.observeLine?.({ kind: 'paragraph', text: line, page: this.pageCount, x, y: this.y });
      }
      this.y -= step;
    }
  }
}

export const INK = rgb(0.09, 0.11, 0.15);
export const MUTED = rgb(0.42, 0.45, 0.5);
export const RULE = rgb(0.82, 0.85, 0.89);
export const WHITE = rgb(1, 1, 1);
