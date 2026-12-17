import { rgb, type Color, type PDFPage } from 'pdf-lib';
import { A4 } from './layout';

/**
 * Botanical Heritage vector artwork helpers shared between:
 *  - Official Customer Invoice Download PDF (`customer-invoice-pdf.ts`)
 *  - Order Print Page 1 PDF (`invoice-page1.ts`)
 *
 * Strictly botanical & traditional Rural Bangla craft motifs (golden paddy sheaves,
 * betel/banana leaves, trailing vines, woven bamboo mat, terracotta clay pots, Shapla
 * water lilies). ZERO human figures and ZERO animal figures.
 *
 * Geometric invariant: uses only unrotated `pdf-lib` primitives (zero `<1` scaled
 * nested `q...Q` transforms), keeping every coordinate safely inside the A4 page box.
 */

export const HERITAGE_IVORY = rgb(0.980, 0.978, 0.962); // #FAFAF5 warm parchment canvas
export const HERITAGE_CREAM = rgb(0.962, 0.953, 0.924); // #F5F3EC soft botanical panel
export const HERITAGE_GREEN = rgb(0.078, 0.325, 0.176); // #14532D deep Bengal forest green
export const HERITAGE_INK = rgb(0.078, 0.149, 0.110); // #14261C crisp deep ink
export const HERITAGE_LEAF = rgb(0.20, 0.48, 0.25); // #337A40 fresh leaf green
export const HERITAGE_SAGE = rgb(0.45, 0.64, 0.47); // #73A378 muted sage accent
export const HERITAGE_BAMBOO_LIGHT = rgb(0.902, 0.827, 0.702); // #E6D3B3 woven bamboo base
export const HERITAGE_BAMBOO_MID = rgb(0.76, 0.61, 0.42); // #C29C6B bamboo reed weave
export const HERITAGE_BAMBOO_DARK = rgb(0.545, 0.369, 0.235); // #8B5E3C bamboo earth rail
export const HERITAGE_GOLD = rgb(0.74, 0.51, 0.11); // #BD821C harvest paddy gold
export const HERITAGE_TERRACOTTA = rgb(0.69, 0.35, 0.20); // #B05933 terracotta clay pot
export const HERITAGE_CLAY_DARK = rgb(0.51, 0.24, 0.13); // #823D21 clay pot rim
export const HERITAGE_RULE = rgb(0.81, 0.77, 0.69); // #CFC4B0 warm parchment rule
export const RIVER_TEAL = rgb(0.16, 0.45, 0.48);

function clampX(x: number): number {
  return Math.max(4, Math.min(A4.width - 4, x));
}

function clampY(y: number): number {
  return Math.max(4, Math.min(A4.height - 4, y));
}

/**
 * Draws the warm ivory paper canvas, subtle 5% Shapla & paddy heritage watermark,
 * and delicate double botanical page border.
 */
export function drawHeritageParchmentBackdrop(
  page: PDFPage,
  options?: { watermark?: boolean; frameBottomGap?: number },
): void {
  page.drawRectangle({
    x: 0,
    y: 0,
    width: A4.width,
    height: A4.height,
    color: HERITAGE_IVORY,
  });

  // Outer Bengal forest green & inner bamboo earth hairline page frame
  const outer = 10;
  const inner = 14;
  page.drawRectangle({
    x: outer,
    y: outer,
    width: A4.width - outer * 2,
    height: A4.height - outer * 2,
    borderColor: HERITAGE_GREEN,
    borderWidth: 1.0,
    borderOpacity: 0.48,
  });
  page.drawRectangle({
    x: inner,
    y: inner,
    width: A4.width - inner * 2,
    height: A4.height - inner * 2,
    borderColor: HERITAGE_BAMBOO_DARK,
    borderWidth: 0.55,
    borderOpacity: 0.4,
  });

  // Nakshi Kantha stitched corner ticks along side margins
  const bottomLimit = options?.frameBottomGap ?? 36;
  for (let y = bottomLimit + 18; y < A4.height - 96; y += 16) {
    page.drawLine({
      start: { x: (outer + inner) / 2, y },
      end: { x: (outer + inner) / 2, y: y + 6 },
      thickness: 0.6,
      color: HERITAGE_GOLD,
      opacity: 0.35,
    });
    page.drawLine({
      start: { x: A4.width - (outer + inner) / 2, y },
      end: { x: A4.width - (outer + inner) / 2, y: y + 6 },
      thickness: 0.6,
      color: HERITAGE_GOLD,
      opacity: 0.35,
    });
  }

  if (options?.watermark === false) return;

  // Subtle heritage watermark centered on the parchment
  const cx = A4.width / 2;
  const cy = A4.height * 0.48;
  page.drawCircle({
    x: cx,
    y: cy,
    size: 104,
    borderColor: HERITAGE_GREEN,
    borderWidth: 1.1,
    borderOpacity: 0.045,
  });
  page.drawCircle({
    x: cx,
    y: cy,
    size: 95,
    borderColor: HERITAGE_GOLD,
    borderWidth: 0.7,
    borderOpacity: 0.045,
  });

  const petals: Array<{ dx: number; dy: number; rx: number; ry: number }> = [
    { dx: 0, dy: 24, rx: 12, ry: 30 },
    { dx: -19, dy: 17, rx: 11, ry: 24 },
    { dx: 19, dy: 17, rx: 11, ry: 24 },
    { dx: -35, dy: 5, rx: 10, ry: 19 },
    { dx: 35, dy: 5, rx: 10, ry: 19 },
  ];
  for (const p of petals) {
    page.drawEllipse({
      x: cx + p.dx,
      y: cy + p.dy,
      xScale: p.rx,
      yScale: p.ry,
      color: HERITAGE_GREEN,
      opacity: 0.032,
      borderColor: HERITAGE_GREEN,
      borderWidth: 0.7,
      borderOpacity: 0.055,
    });
  }

  for (let row = 0; row < 3; row += 1) {
    const wy = cy - 24 - row * 11;
    const span = 68 - row * 13;
    page.drawLine({
      start: { x: cx - span, y: wy },
      end: { x: cx + span, y: wy },
      thickness: 1.0,
      color: RIVER_TEAL,
      opacity: 0.05,
    });
  }

  for (const dir of [-1, 1] as const) {
    for (let g = 0; g < 7; g += 1) {
      const gx = cx + dir * (58 + g * 4.8);
      const gy = cy - 16 + g * 10;
      page.drawEllipse({
        x: gx,
        y: gy,
        xScale: 5.0,
        yScale: 2.3,
        color: HERITAGE_GOLD,
        opacity: 0.048,
      });
    }
  }
}

function drawPaddySheafArch(
  page: PDFPage,
  originX: number,
  originY: number,
  dir: 1 | -1,
  scale: number,
): void {
  // Flowing curved stalk made of smooth connected segments
  const steps = 10;
  let prevX = originX;
  let prevY = originY;
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const nx = clampX(originX + dir * (22 * Math.sin(t * 1.45) + 12 * t * t) * scale);
    const ny = clampY(originY - t * 62 * scale);
    page.drawLine({
      start: { x: prevX, y: prevY },
      end: { x: nx, y: ny },
      thickness: 1.15 * scale,
      color: HERITAGE_GOLD,
      opacity: 0.88,
    });
    if (i >= 2) {
      // Paired rice grains flanking the arching stalk
      page.drawEllipse({
        x: clampX(nx - dir * 3.4 * scale),
        y: clampY(ny + 1.2 * scale),
        xScale: 3.1 * scale,
        yScale: 1.45 * scale,
        color: HERITAGE_GOLD,
        opacity: 0.82,
        borderColor: HERITAGE_BAMBOO_DARK,
        borderWidth: 0.35,
        borderOpacity: 0.45,
      });
      page.drawEllipse({
        x: clampX(nx + dir * 3.1 * scale),
        y: clampY(ny - 1.5 * scale),
        xScale: 2.8 * scale,
        yScale: 1.35 * scale,
        color: rgb(0.84, 0.64, 0.19),
        opacity: 0.8,
        borderColor: HERITAGE_BAMBOO_DARK,
        borderWidth: 0.35,
        borderOpacity: 0.4,
      });
    }
    prevX = nx;
    prevY = ny;
  }

  // Secondary inner grass blade
  page.drawLine({
    start: { x: clampX(originX + dir * 5 * scale), y: originY },
    end: { x: clampX(originX + dir * 42 * scale), y: clampY(originY - 20 * scale) },
    thickness: 0.8 * scale,
    color: HERITAGE_LEAF,
    opacity: 0.55,
  });
}

function drawLeafCluster(
  page: PDFPage,
  cx: number,
  cy: number,
  scale: number,
  accent: Color,
): void {
  const leafSpecs: Array<{ dx: number; dy: number; rx: number; ry: number; tone: Color; op: number }> = [
    { dx: -16, dy: -2, rx: 10, ry: 4.0, tone: HERITAGE_LEAF, op: 0.72 },
    { dx: 16, dy: -2, rx: 10, ry: 4.0, tone: HERITAGE_LEAF, op: 0.72 },
    { dx: -7, dy: -7, rx: 8.5, ry: 3.4, tone: accent, op: 0.82 },
    { dx: 7, dy: -7, rx: 8.5, ry: 3.4, tone: accent, op: 0.82 },
    { dx: 0, dy: -11, rx: 6.5, ry: 2.9, tone: HERITAGE_SAGE, op: 0.85 },
  ];
  for (const lf of leafSpecs) {
    page.drawEllipse({
      x: clampX(cx + lf.dx * scale),
      y: clampY(cy + lf.dy * scale),
      xScale: lf.rx * scale,
      yScale: lf.ry * scale,
      color: lf.tone,
      opacity: lf.op,
    });
  }
  // Tiny golden blossom core
  page.drawCircle({
    x: clampX(cx),
    y: clampY(cy - 6 * scale),
    size: 2.3 * scale,
    color: HERITAGE_GOLD,
    opacity: 0.9,
  });
}

/**
 * Draws the Botanical Heritage top canopy across the header band:
 * curved golden paddy sheaves framing left & right corners, banana/betel leaf arch
 * crowning top-center, coiled green vine tendrils, and warm parchment & green divider.
 */
export function drawTopBotanicalCanopy(
  page: PDFPage,
  bandBottom: number,
  mode: 'full' | 'compact',
  accentColor: Color = HERITAGE_GREEN,
): void {
  const bandTop = A4.height - 14;
  const bandHeight = Math.max(44, bandTop - bandBottom);
  const scale = mode === 'full' ? 1.0 : 0.76;

  // Soft warm cream header wash inside frame (keeps text sharp & airy like mockup)
  page.drawRectangle({
    x: 15,
    y: bandBottom,
    width: A4.width - 30,
    height: bandHeight,
    color: HERITAGE_CREAM,
    opacity: 0.88,
  });

  // Left and right flowing golden paddy sheaves
  drawPaddySheafArch(page, 21, bandTop - 4, 1, scale);
  drawPaddySheafArch(page, A4.width - 21, bandTop - 4, -1, scale);

  // Subtle trailing vine lines along the top canopy edge
  const vineY = bandTop - 4 * scale;
  page.drawLine({
    start: { x: 52, y: vineY },
    end: { x: A4.width - 52, y: vineY },
    thickness: 0.85,
    color: HERITAGE_LEAF,
    opacity: 0.55,
  });

  // Top-center lush leaf crown & symmetrical vine tendrils (kept near top so center text stays untouched)
  drawLeafCluster(page, A4.width / 2, bandTop - 3, scale * 0.92, accentColor);
  for (const offset of [-92, 92]) {
    page.drawEllipse({
      x: A4.width / 2 + offset,
      y: vineY - 3 * scale,
      xScale: 6.5 * scale,
      yScale: 2.3 * scale,
      color: HERITAGE_SAGE,
      opacity: 0.65,
    });
    page.drawCircle({
      x: A4.width / 2 + offset + (offset < 0 ? -11 : 11),
      y: vineY - 4 * scale,
      size: 1.4 * scale,
      color: HERITAGE_GOLD,
      opacity: 0.7,
    });
  }

  // Double heritage divider below header: Bengal green + warm bamboo gold
  page.drawLine({
    start: { x: 24, y: bandBottom },
    end: { x: A4.width - 24, y: bandBottom },
    thickness: 1.25,
    color: accentColor,
    opacity: 0.82,
  });
  page.drawLine({
    start: { x: 24, y: bandBottom - 2.3 },
    end: { x: A4.width - 24, y: bandBottom - 2.3 },
    thickness: 0.6,
    color: HERITAGE_GOLD,
    opacity: 0.75,
  });
}

/**
 * Draws small vertical botanical leaf sprigs flanking cards or table outer borders.
 */
export function drawBotanicalLeafSprig(
  page: PDFPage,
  x: number,
  topY: number,
  bottomY: number,
  side: 'left' | 'right',
): void {
  const dir = side === 'left' ? -1 : 1;
  const span = topY - bottomY;
  if (span < 16) return;

  page.drawLine({
    start: { x: clampX(x), y: clampY(topY - 4) },
    end: { x: clampX(x), y: clampY(bottomY + 4) },
    thickness: 0.7,
    color: HERITAGE_LEAF,
    opacity: 0.55,
  });

  const step = Math.max(14, span / Math.max(2, Math.floor(span / 16)));
  for (let y = bottomY + 10; y <= topY - 8; y += step) {
    page.drawEllipse({
      x: clampX(x + dir * 2.6),
      y: clampY(y),
      xScale: 2.3,
      yScale: 1.2,
      color: HERITAGE_LEAF,
      opacity: 0.68,
    });
    page.drawCircle({
      x: clampX(x - dir * 1.4),
      y: clampY(y + 3),
      size: 1.0,
      color: HERITAGE_GOLD,
      opacity: 0.6,
    });
  }
}

/**
 * Draws the Woven Bamboo Mat (`বেত / বাঁশের চাটাই`) header bar for item tables.
 * Uses crisp diagonal interlaced reed lines over warm bamboo tan, bordered with
 * dark bamboo earth rails so dark forest-ink headers remain super readable.
 */
export function drawWovenBambooHeaderBar(
  page: PDFPage,
  x: number,
  yBottom: number,
  width: number,
  height: number,
): void {
  // Base warm bamboo tan fill
  page.drawRectangle({
    x,
    y: yBottom,
    width,
    height,
    color: HERITAGE_BAMBOO_LIGHT,
  });

  // Subtle woven diamond crosshatch inside the bar bounds
  const step = 8;
  const innerTop = yBottom + height - 1.5;
  const innerBottom = yBottom + 1.5;
  const dy = innerTop - innerBottom;
  for (let cx = x + 3; cx < x + width - step - 2; cx += step) {
    page.drawLine({
      start: { x: cx, y: innerBottom },
      end: { x: cx + step, y: innerTop },
      thickness: 0.6,
      color: HERITAGE_BAMBOO_MID,
      opacity: 0.42,
    });
    page.drawLine({
      start: { x: cx + step, y: innerBottom },
      end: { x: cx, y: innerTop },
      thickness: 0.6,
      color: HERITAGE_BAMBOO_DARK,
      opacity: 0.22,
    });
  }
  if (dy > 10) {
    page.drawLine({
      start: { x: x + 2, y: yBottom + height * 0.5 },
      end: { x: x + width - 2, y: yBottom + height * 0.5 },
      thickness: 0.4,
      color: HERITAGE_BAMBOO_MID,
      opacity: 0.25,
    });
  }

  // Dark bamboo top & bottom rails
  page.drawLine({
    start: { x, y: yBottom + height },
    end: { x: x + width, y: yBottom + height },
    thickness: 1.15,
    color: HERITAGE_BAMBOO_DARK,
    opacity: 0.9,
  });
  page.drawLine({
    start: { x, y: yBottom },
    end: { x: x + width, y: yBottom },
    thickness: 1.15,
    color: HERITAGE_BAMBOO_DARK,
    opacity: 0.9,
  });
}

function drawTerracottaPot(page: PDFPage, cx: number, baseY: number, scale: number): void {
  // Belly
  page.drawEllipse({
    x: clampX(cx),
    y: clampY(baseY + 6.5 * scale),
    xScale: 7.2 * scale,
    yScale: 5.8 * scale,
    color: HERITAGE_TERRACOTTA,
    borderColor: HERITAGE_CLAY_DARK,
    borderWidth: 0.7,
  });
  // Neck & flared rim
  page.drawRectangle({
    x: clampX(cx - 3.6 * scale),
    y: clampY(baseY + 11.2 * scale),
    width: 7.2 * scale,
    height: 2.8 * scale,
    color: HERITAGE_TERRACOTTA,
  });
  page.drawEllipse({
    x: clampX(cx),
    y: clampY(baseY + 14.3 * scale),
    xScale: 4.8 * scale,
    yScale: 1.35 * scale,
    color: HERITAGE_CLAY_DARK,
  });
  // Decorative folk floral dot etching on pot belly
  for (const dx of [-2.8, 0, 2.8]) {
    page.drawCircle({
      x: clampX(cx + dx * scale),
      y: clampY(baseY + 6.8 * scale),
      size: 0.95 * scale,
      color: HERITAGE_IVORY,
      opacity: 0.85,
    });
  }
}

/**
 * Draws the Rural Bangla bottom botanical ground strip:
 * horizontal bamboo pole rail, woven bamboo fence panel on bottom-left, stylized
 * terracotta clay pots (`মাটির হাঁড়ি`), paddy sheaves, and trailing green vines.
 *
 * Strictly occupies y = 14..32 (inside the 14pt inner frame and below M = 36pt text margin),
 * so text glyphs and baselines at y >= 36 never overlap this strip.
 */
export function drawBotanicalGroundedFooterStrip(
  page: PDFPage,
  options?: { baseY?: number; compact?: boolean },
): void {
  const baseY = options?.baseY ?? 15;
  const scale = options?.compact ? 0.82 : 0.95;

  // Horizontal bamboo rail across bottom
  const railY = baseY + 14.5 * scale;
  page.drawLine({
    start: { x: 18, y: railY },
    end: { x: A4.width - 18, y: railY },
    thickness: 1.9,
    color: HERITAGE_BAMBOO_DARK,
    opacity: 0.82,
  });
  page.drawLine({
    start: { x: 18, y: railY + 1.2 },
    end: { x: A4.width - 18, y: railY + 1.2 },
    thickness: 0.6,
    color: HERITAGE_BAMBOO_LIGHT,
    opacity: 0.75,
  });
  // Bamboo joint nodes along rail
  for (let nx = 68; nx < A4.width - 40; nx += 76) {
    page.drawLine({
      start: { x: nx, y: railY - 1.5 },
      end: { x: nx, y: railY + 2.2 },
      thickness: 1.1,
      color: HERITAGE_CLAY_DARK,
      opacity: 0.75,
    });
  }

  // Bottom-left woven bamboo mat fence panel
  const matX = 20;
  const matW = 68;
  const matH = 12 * scale;
  page.drawRectangle({
    x: matX,
    y: baseY,
    width: matW,
    height: matH,
    color: HERITAGE_BAMBOO_LIGHT,
    borderColor: HERITAGE_BAMBOO_DARK,
    borderWidth: 0.7,
    opacity: 0.9,
  });
  for (let wx = matX + 4; wx < matX + matW - 6; wx += 6) {
    page.drawLine({
      start: { x: wx, y: baseY + 1 },
      end: { x: wx + 5, y: baseY + matH - 1 },
      thickness: 0.55,
      color: HERITAGE_BAMBOO_DARK,
      opacity: 0.55,
    });
    page.drawLine({
      start: { x: wx + 5, y: baseY + 1 },
      end: { x: wx, y: baseY + matH - 1 },
      thickness: 0.55,
      color: HERITAGE_BAMBOO_MID,
      opacity: 0.55,
    });
  }

  // Stylized terracotta clay pots (left & right balance)
  drawTerracottaPot(page, 106, baseY, scale * 0.88);
  drawTerracottaPot(page, 123, baseY, scale * 0.72);
  drawTerracottaPot(page, A4.width - 42, baseY, scale * 0.84);

  // Trailing green botanical vines & golden paddy grains along bottom center-right
  for (let vx = 148; vx < A4.width - 66; vx += 28) {
    page.drawEllipse({
      x: clampX(vx),
      y: clampY(baseY + 6 * scale),
      xScale: 4.5 * scale,
      yScale: 1.9 * scale,
      color: HERITAGE_LEAF,
      opacity: 0.58,
    });
    page.drawEllipse({
      x: clampX(vx + 11),
      y: clampY(baseY + 9 * scale),
      xScale: 3.6 * scale,
      yScale: 1.5 * scale,
      color: HERITAGE_GOLD,
      opacity: 0.55,
    });
  }
}
