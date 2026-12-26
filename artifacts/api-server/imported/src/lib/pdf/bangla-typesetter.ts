import { Blob as HbBlob, Buffer as HbBuffer, Face, Font, shape } from 'harfbuzzjs';
import { loadBanglaFontBytes } from './asset-resolver';
import {
  PDFPage,
  appendBezierCurve,
  appendQuadraticCurve,
  closePath,
  endPath,
  fill,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  scale,
  setFillingRgbColor,
  translate,
  type Color,
} from 'pdf-lib';

/**
 * Bangla (and mixed Bangla/Latin) typesetting for the server-side PDF engine.
 *
 * pdf-lib cannot shape complex scripts: it maps code points to glyphs one by one, so
 * conjuncts (ক্ষ, ঞ্জ) and reordered vowel signs (ি) come out broken. HarfBuzz does the
 * shaping; the shaped glyphs are emitted as vector outlines, which keeps the PDF crisp at
 * any print resolution without embedding (or subsetting) a font.
 */

export interface BanglaFont {
  readonly face: Face;
  readonly font: Font;
  /** Design units per em (Noto Sans Bengali: 1000). */
  readonly upem: number;
}

export interface ShapedGlyph {
  /** SVG path in font units, y-up (HarfBuzz draws on a font baseline). */
  readonly path: string;
  readonly xAdvance: number;
  readonly xOffset: number;
  readonly yOffset: number;
}

export interface ShapedRun {
  readonly glyphs: ShapedGlyph[];
  /** Total advance width in font units. */
  readonly width: number;
}

let fontPromise: Promise<BanglaFont> | null = null;

export function loadBanglaFont(): Promise<BanglaFont> {
  if (!fontPromise) {
    // The font is a shipped project asset resolved by asset-resolver.ts (never user
    // input); it works in both the tsx source layout and the esbuild dist layout.
    fontPromise = loadBanglaFontBytes().then(({ fontBytes }) => {
      const face = new Face(new HbBlob(fontBytes));
      return { face, font: new Font(face), upem: face.upem };
    });
    fontPromise.catch(() => {
      fontPromise = null;
    });
  }
  return fontPromise;
}

const advanceWidthCache = new WeakMap<BanglaFont, Map<string, number>>();
const MAX_ADVANCE_CACHE_ENTRIES = 4000;

function measureAdvanceUnits(font: BanglaFont, text: string): number {
  let cache = advanceWidthCache.get(font);
  if (!cache) {
    cache = new Map();
    advanceWidthCache.set(font, cache);
  }
  const cached = cache.get(text);
  if (cached !== undefined) return cached;

  const buffer = new HbBuffer();
  buffer.addText(text);
  buffer.guessSegmentProperties();
  shape(font.font, buffer);
  const positions = buffer.getGlyphPositions();
  let width = 0;
  for (let i = 0; i < positions.length; i += 1) {
    width += positions[i]?.xAdvance ?? 0;
  }
  if (cache.size >= MAX_ADVANCE_CACHE_ENTRIES) {
    cache.clear();
  }
  cache.set(text, width);
  return width;
}

export function shapeLine(font: BanglaFont, text: string): ShapedRun {
  const buffer = new HbBuffer();
  buffer.addText(text);
  buffer.guessSegmentProperties();
  shape(font.font, buffer);
  const infos = buffer.getGlyphInfos();
  const positions = buffer.getGlyphPositions();
  const glyphs: ShapedGlyph[] = infos.map((info, index) => {
    const position = positions[index] ?? { xAdvance: 0, xOffset: 0, yOffset: 0 };
    return {
      path: font.font.glyphToPath(info.codepoint),
      xAdvance: position.xAdvance,
      xOffset: position.xOffset,
      yOffset: position.yOffset,
    };
  });
  const width = glyphs.reduce((sum, glyph) => sum + glyph.xAdvance, 0);
  return { glyphs, width };
}

/** Advance width of a single line, in points. */
export function measureLine(font: BanglaFont, text: string, fontSize: number): number {
  if (!text) return 0;
  return (measureAdvanceUnits(font, text) * fontSize) / font.upem;
}

/** Wrap to the measured width, splitting long words only at grapheme boundaries. */
export function wrapText(
  font: BanglaFont,
  text: string,
  fontSize: number,
  maxWidth: number
): string[] {
  if (!Number.isFinite(maxWidth) || maxWidth <= 0 || !Number.isFinite(fontSize) || fontSize <= 0) {
    throw new RangeError('Invalid text layout dimensions');
  }
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  const segmenter = new Intl.Segmenter('bn', { granularity: 'grapheme' });
  const lines: string[] = [];
  let current = '';
  for (const word of normalized.split(' ')) {
    const candidate = current ? `${current} ${word}` : word;
    if (measureLine(font, candidate, fontSize) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) { lines.push(current); current = ''; }
    if (measureLine(font, word, fontSize) <= maxWidth) {
      current = word;
      continue;
    }
    // Long IDs and URLs do not contain spaces. Never split a combining sequence
    // or conjunct merely to make it fit; reject a single unrenderable cluster.
    for (const { segment } of segmenter.segment(word)) {
      const next = current + segment;
      if (measureLine(font, next, fontSize) > maxWidth) {
        if (!current || measureLine(font, segment, fontSize) > maxWidth) {
          throw new RangeError('A grapheme is wider than the available text column');
        }
        lines.push(current);
        current = segment;
      } else {
        current = next;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

interface PathCommand {
  readonly kind: 'M' | 'L' | 'Q' | 'C' | 'Z';
  readonly values: number[];
}

const COMMAND_ARITY: Record<Exclude<PathCommand['kind'], 'Z'>, number> = {
  M: 2,
  L: 2,
  Q: 4,
  C: 6,
};

/** Reads one SVG number (sign, digits, decimals, exponent) without a backtracking regex. */
function readNumber(source: string, from: number): { value: number; next: number } | null {
  let i = from;
  while (i < source.length && (source[i] === ' ' || source[i] === ',')) i += 1;
  const begin = i;
  if (source[i] === '-' || source[i] === '+') i += 1;
  let digits = 0;
  while (i < source.length && source[i]! >= '0' && source[i]! <= '9') {
    i += 1;
    digits += 1;
  }
  if (source[i] === '.') {
    i += 1;
    while (i < source.length && source[i]! >= '0' && source[i]! <= '9') {
      i += 1;
      digits += 1;
    }
  }
  if (digits === 0) return null;
  if (source[i] === 'e' || source[i] === 'E') {
    i += 1;
    if (source[i] === '-' || source[i] === '+') i += 1;
    let exponentDigits = 0;
    while (i < source.length && source[i]! >= '0' && source[i]! <= '9') {
      i += 1;
      exponentDigits += 1;
    }
    if (exponentDigits === 0) i -= 1;
  }
  return { value: Number(source.slice(begin, i)), next: i };
}

function parseGlyphPath(path: string): PathCommand[] {
  const commands: PathCommand[] = [];
  let index = 0;
  while (index < path.length) {
    const letter = path[index];
    if (!letter || !/[MLQCZ]/i.test(letter)) {
      index += 1;
      continue;
    }
    const kind = letter.toUpperCase() as PathCommand['kind'];
    index += 1;
    if (kind === 'Z') {
      commands.push({ kind, values: [] });
      continue;
    }
    const arity = COMMAND_ARITY[kind];
    const values: number[] = [];
    while (values.length < arity) {
      const parsed = readNumber(path, index);
      if (!parsed) break;
      values.push(parsed.value);
      index = parsed.next;
    }
    commands.push({ kind, values });
  }
  return commands;
}

export interface DrawTextOptions {
  x: number;
  /** Baseline y in PDF points (origin bottom-left). */
  y: number;
  fontSize: number;
  color?: Color;
  maxWidth?: number;
  /** Line height multiplier, defaults to 1.35. */
  lineHeight?: number;
  onLine?: (line: string, baselineY: number) => void;
}

export interface DrawnText {
  lines: string[];
  /** Baseline of the last drawn line. */
  lastBaselineY: number;
  /** Widest drawn line, in points. */
  width: number;
}

export function drawBanglaText(
  page: PDFPage,
  font: BanglaFont,
  text: string,
  options: DrawTextOptions
): DrawnText {
  const color = options.color ?? rgb(0, 0, 0);
  const lineHeight = (options.lineHeight ?? 1.35) * options.fontSize;
  const lines = options.maxWidth
    ? wrapText(font, text, options.fontSize, options.maxWidth)
    : [text.replace(/\s+/g, ' ').trim()].filter(Boolean);

  const glyphScale = options.fontSize / font.upem;
  const [r, g, b] = colorToRgb(color);
  let baselineY = options.y;
  let width = 0;

  for (const line of lines) {
    const run = shapeLine(font, line);
    page.pushOperators(
      pushGraphicsState(),
      translate(options.x, baselineY),
      scale(glyphScale, glyphScale),
      setFillingRgbColor(r, g, b)
    );
    let penX = 0;
    for (const glyph of run.glyphs) {
      if (glyph.path) {
        page.pushOperators(pushGraphicsState(), translate(penX + glyph.xOffset, glyph.yOffset));
        for (const command of parseGlyphPath(glyph.path)) {
          page.pushOperators(...pathOperators(command));
        }
        page.pushOperators(fill(), endPath(), popGraphicsState());
      }
      penX += glyph.xAdvance;
    }
    page.pushOperators(popGraphicsState());
    width = Math.max(width, run.width * glyphScale);
    options.onLine?.(line, baselineY);
    baselineY -= lineHeight;
  }

  return { lines, lastBaselineY: baselineY + lineHeight, width };
}

function colorToRgb(color: Color): [number, number, number] {
  const c = color as unknown as { red?: number; green?: number; blue?: number; type?: string };
  if (typeof c.red === 'number' && typeof c.green === 'number' && typeof c.blue === 'number') {
    return [c.red, c.green, c.blue];
  }
  throw new Error('drawBanglaText requires an RGB color');
}

function pathOperators(command: PathCommand) {
  const v = command.values;
  switch (command.kind) {
    case 'M':
      return [moveTo(v[0] ?? 0, v[1] ?? 0)];
    case 'L':
      return [lineTo(v[0] ?? 0, v[1] ?? 0)];
    case 'Q':
      return [appendQuadraticCurve(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0, v[3] ?? 0)];
    case 'C':
      return [
        appendBezierCurve(
          v[0] ?? 0,
          v[1] ?? 0,
          v[2] ?? 0,
          v[3] ?? 0,
          v[4] ?? 0,
          v[5] ?? 0
        ),
      ];
    case 'Z':
    default:
      return [closePath()];
  }
}
