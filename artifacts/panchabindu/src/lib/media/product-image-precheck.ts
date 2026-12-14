/**
 * Cheap, bounded precheck only. A matching header is NOT proof that a file is a
 * valid or safe image. A trusted server must still decode, enforce dimensions,
 * re-encode, strip metadata and authorize the upload before storing anything.
 */
export const MAX_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024;

/** Recommended 4:5 portrait product frame (also suitable for Facebook posts). */
export const PRODUCT_IMAGE_SPEC = { width: 1080, height: 1350 } as const;

export const CATEGORY_IMAGE_SPEC = { width: 1200, height: 900 } as const;

export const HERO_IMAGE_SPEC = {
  preferredWidth: 1600,
  preferredHeight: 900,
  preferredRatio: 16 / 9,
  minWidth: 800,
  minHeight: 300,
  minRatio: 1.25,
  maxRatio: 2.75,
} as const;

export type HeroDimensionValidation =
  | {
      ok: true;
      width: number;
      height: number;
      ratio: number;
      preferredRatioMatch: boolean;
      preferredSizeMatch: boolean;
    }
  | {
      ok: false;
      reason: 'invalid_size' | 'not_landscape' | 'ratio_out_of_range';
    };

export function validateHeroDimensions(width: number, height: number): HeroDimensionValidation {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { ok: false, reason: 'invalid_size' };
  }
  if (width <= height) {
    return { ok: false, reason: 'not_landscape' };
  }
  if (width < HERO_IMAGE_SPEC.minWidth || height < HERO_IMAGE_SPEC.minHeight) {
    return { ok: false, reason: 'invalid_size' };
  }
  const ratio = width / height;
  if (ratio < HERO_IMAGE_SPEC.minRatio || ratio > HERO_IMAGE_SPEC.maxRatio) {
    return { ok: false, reason: 'ratio_out_of_range' };
  }
  const preferredRatioMatch = Math.abs(ratio - HERO_IMAGE_SPEC.preferredRatio) <= 0.08;
  const preferredSizeMatch =
    width >= HERO_IMAGE_SPEC.preferredWidth && height >= HERO_IMAGE_SPEC.preferredHeight;
  return {
    ok: true,
    width,
    height,
    ratio,
    preferredRatioMatch,
    preferredSizeMatch,
  };
}

export type ProductImageMime = 'image/jpeg' | 'image/png' | 'image/webp';
export type ProductImagePrecheckResult =
  | { ok: true; mime: ProductImageMime }
  | { ok: false; reason: 'invalid_size' | 'unsupported_type' | 'type_mismatch' };

/** Inspect only the first 12 bytes, plus the declared size, filename and MIME. */
export function precheckProductImage(input: {
  filename: string;
  declaredMime: string;
  sizeBytes: number;
  header: Uint8Array;
}): ProductImagePrecheckResult {
  if (!Number.isSafeInteger(input.sizeBytes) || input.sizeBytes <= 0 || input.sizeBytes > MAX_PRODUCT_IMAGE_BYTES || input.header.length > input.sizeBytes) {
    return { ok: false, reason: 'invalid_size' };
  }

  const extension = input.filename.includes('.') ? input.filename.split('.').pop()?.toLowerCase() : undefined;
  const mimeByExtension: Record<string, ProductImageMime> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
  };
  if (!extension || !Object.hasOwn(mimeByExtension, extension)) {
    return { ok: false, reason: 'unsupported_type' };
  }
  const expected = mimeByExtension[extension];

  const h = input.header;
  const jpeg = h.length >= 3 && h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff;
  const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const png = h.length >= 8 && pngSignature.every((byte, index) => h[index] === byte);
  const webp = h.length >= 12 &&
    h[0] === 0x52 && h[1] === 0x49 && h[2] === 0x46 && h[3] === 0x46 &&
    h[8] === 0x57 && h[9] === 0x45 && h[10] === 0x42 && h[11] === 0x50;
  const detected: ProductImageMime | undefined = jpeg ? 'image/jpeg' : png ? 'image/png' : webp ? 'image/webp' : undefined;

  const rawDeclared = input.declaredMime.toLowerCase();
  const normalizedDeclared =
    rawDeclared === 'image/jpg' || rawDeclared === 'image/pjpeg' ? 'image/jpeg' : rawDeclared;

  if (normalizedDeclared !== expected || detected !== expected) {
    return { ok: false, reason: 'type_mismatch' };
  }
  return { ok: true, mime: expected };
}