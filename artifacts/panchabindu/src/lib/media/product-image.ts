import sharp from 'sharp';
import { CATEGORY_IMAGE_SPEC, HERO_IMAGE_SPEC, PRODUCT_IMAGE_SPEC, precheckProductImage } from './product-image-precheck';

export async function processProductImage(bytes: Uint8Array, name: string, mime: string) {
  const precheck = precheckProductImage({ filename: name, declaredMime: mime, sizeBytes: bytes.byteLength, header: bytes.subarray(0, 16) });
  if (!precheck.ok) throw new Error('INVALID_IMAGE');
  const image = sharp(bytes, { limitInputPixels: 16_000_000, failOn: 'error' });
  const metadata = await image.metadata();
  if (!metadata.width || !metadata.height || metadata.width < 32 || metadata.height < 32 || (metadata.pages ?? 1) !== 1) {
    throw new Error('INVALID_IMAGE_DIMENSIONS');
  }
  const { width, height } = PRODUCT_IMAGE_SPEC;
  // Preserve proportions and fill the 4:5 frame. Non-matching images are
  // centre-cropped; the source is re-encoded and EXIF metadata is stripped.
  const { data, info } = await image.rotate()
    .flatten({ background: '#ffffff' })
    .resize(width, height, { fit: 'cover', position: 'centre' })
    .webp({ quality: 85 }).toBuffer({ resolveWithObject: true });
  return { bytes: data, width: info.width, height: info.height, mime: 'image/webp' as const };
}

/** Brand marks must never be product-cropped or flattened: keep the full artwork and alpha. */
export async function processBrandImage(bytes: Uint8Array, name: string, mime: string, purpose: 'logo' | 'favicon') {
  const precheck = precheckProductImage({ filename: name, declaredMime: mime, sizeBytes: bytes.byteLength, header: bytes.subarray(0, 16) });
  if (!precheck.ok) throw new Error('INVALID_IMAGE');
  const image = sharp(bytes, { limitInputPixels: 16_000_000, failOn: 'error' });
  const metadata = await image.metadata();
  if (!metadata.width || !metadata.height || metadata.width < 32 || metadata.height < 32 || (metadata.pages ?? 1) !== 1) throw new Error('INVALID_IMAGE_DIMENSIONS');
  const rotated = image.rotate();
  const output = purpose === 'favicon'
    ? rotated.resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    : rotated.resize(1200, 1200, { fit: 'inside', withoutEnlargement: true });
  const { data, info } = await output.webp({ quality: 95, alphaQuality: 100 }).toBuffer({ resolveWithObject: true });
  return { bytes: data, width: info.width, height: info.height, mime: 'image/webp' as const };
}

/** Category covers fill a 4:3 frame, with centered crop and no blurred padding. */
export async function processCategoryImage(bytes: Uint8Array, name: string, mime: string) {
  const precheck = precheckProductImage({ filename: name, declaredMime: mime, sizeBytes: bytes.byteLength, header: bytes.subarray(0, 16) });
  if (!precheck.ok) throw new Error('INVALID_IMAGE');
  const image = sharp(bytes, { limitInputPixels: 16_000_000, failOn: 'error' });
  const metadata = await image.metadata();
  if (!metadata.width || !metadata.height || metadata.width < 32 || metadata.height < 32 || (metadata.pages ?? 1) !== 1) throw new Error('INVALID_IMAGE_DIMENSIONS');
  const { data, info } = await image.rotate().flatten({ background: '#ffffff' })
    .resize(CATEGORY_IMAGE_SPEC.width, CATEGORY_IMAGE_SPEC.height, { fit: 'cover', position: 'centre' })
    .webp({ quality: 85 }).toBuffer({ resolveWithObject: true });
  return { bytes: data, width: info.width, height: info.height, mime: 'image/webp' as const };
}

/** Editorial gallery, story chapter, and artisan portraits preserve natural framing up to 1600×1200 WebP. */
export async function processGalleryImage(bytes: Uint8Array, name: string, mime: string) {
  const precheck = precheckProductImage({ filename: name, declaredMime: mime, sizeBytes: bytes.byteLength, header: bytes.subarray(0, 16) });
  if (!precheck.ok) throw new Error('INVALID_IMAGE');
  const image = sharp(bytes, { limitInputPixels: 16_000_000, failOn: 'error' });
  const metadata = await image.metadata();
  if (!metadata.width || !metadata.height || metadata.width < 32 || metadata.height < 32 || (metadata.pages ?? 1) !== 1) throw new Error('INVALID_IMAGE_DIMENSIONS');
  const { data, info } = await image.rotate()
    .flatten({ background: '#f6f4ee' })
    .resize(1600, 1200, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 86 })
    .toBuffer({ resolveWithObject: true });
  return { bytes: data, width: info.width, height: info.height, mime: 'image/webp' as const };
}

/** Remove symmetric near-black letterbox bars only when both edges have clear bands.
 * The deliberately conservative check avoids treating normal dark photos as bars. */
async function heroLetterboxCrop(oriented: ReturnType<typeof sharp>, width: number, height: number) {
  const sampleWidth = 200, sampleHeight = 200;
  const sample = await oriented.clone().resize(sampleWidth, sampleHeight, { fit: 'fill' })
    .flatten({ background: '#ffffff' }).toColourspace('srgb').removeAlpha().raw().toBuffer();
  const darkRow = (y: number) => {
    let dark = 0;
    for (let x = 0; x < sampleWidth; x++) {
      const i = (y * sampleWidth + x) * 3;
      if (sample[i] <= 18 && sample[i + 1] <= 18 && sample[i + 2] <= 18) dark++;
    }
    return dark >= sampleWidth * 0.99;
  };
  let top = 0, bottom = 0;
  while (top < sampleHeight / 5 && darkRow(top)) top++;
  while (bottom < sampleHeight / 5 && darkRow(sampleHeight - 1 - bottom)) bottom++;
  // Require noticeable, similarly sized bars on both edges and non-black content.
  if (top < 3 || bottom < 3 || Math.abs(top - bottom) > Math.max(2, Math.min(top, bottom) * 0.25) || darkRow(Math.floor(sampleHeight / 2))) return null;
  const cutTop = Math.floor(top * height / sampleHeight);
  const cutBottom = Math.floor(bottom * height / sampleHeight);
  return { left: 0, top: cutTop, width, height: height - cutTop - cutBottom };
}

/** Valid photos of any orientation fill the 1600 × 900 frame; excess edges may be cropped. */
export async function processHeroImage(bytes: Uint8Array, name: string, mime: string) {
  const precheck = precheckProductImage({ filename: name, declaredMime: mime, sizeBytes: bytes.byteLength, header: bytes.subarray(0, 16) });
  if (!precheck.ok) throw new Error('INVALID_IMAGE');
  const image = sharp(bytes, { limitInputPixels: 16_000_000, failOn: 'error' });
  const metadata = await image.metadata();
  const swapped = (metadata.orientation ?? 1) >= 5 && (metadata.orientation ?? 1) <= 8;
  const width = swapped ? metadata.height : metadata.width;
  const height = swapped ? metadata.width : metadata.height;
  if (!width || !height || width < 32 || height < 32 || (metadata.pages ?? 1) !== 1) {
    throw new Error('INVALID_HERO_DIMENSIONS');
  }
  const preferredRatioMatch = Math.abs(width / height - HERO_IMAGE_SPEC.preferredRatio) <= 0.08;
  const preferredSizeMatch = width >= HERO_IMAGE_SPEC.preferredWidth && height >= HERO_IMAGE_SPEC.preferredHeight;
  const oriented = image.rotate();
  const crop = await heroLetterboxCrop(oriented, width, height);
  const { data, info } = await (crop ? oriented.extract(crop) : oriented)
    .flatten({ background: '#172b22' })
    .resize({
      width: HERO_IMAGE_SPEC.preferredWidth,
      height: HERO_IMAGE_SPEC.preferredHeight,
      fit: 'cover',
      position: 'centre',
    })
    .webp({ quality: 88 })
    .toBuffer({ resolveWithObject: true });
  return {
    bytes: data,
    width: info.width,
    height: info.height,
    sourceWidth: width,
    sourceHeight: height,
    preferredRatioMatch,
    preferredSizeMatch,
    mime: 'image/webp' as const,
  };
}

export async function boundedFormData(request: Request, limit = 6 * 1024 * 1024): Promise<FormData> {
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > limit) throw new Error('UPLOAD_TOO_LARGE');
  const reader = request.body?.getReader();
  if (!reader) throw new Error('EMPTY_UPLOAD');
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new Error('UPLOAD_TOO_LARGE');
    }
    chunks.push(chunk.value);
  }
  const buffer = Buffer.concat(chunks);
  return new Response(buffer, { headers: { 'content-type': request.headers.get('content-type') ?? '' } }).formData();
}
