import sharp from 'sharp';
import { HERO_IMAGE_SPEC, PRODUCT_IMAGE_SPEC, precheckProductImage, validateHeroDimensions } from './product-image-precheck';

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

/** Hero uploads validate landscape size & ratio, then auto-fill the 1600 × 900 (16:9) frame edge-to-edge without empty bars. */
export async function processHeroImage(bytes: Uint8Array, name: string, mime: string) {
  const precheck = precheckProductImage({ filename: name, declaredMime: mime, sizeBytes: bytes.byteLength, header: bytes.subarray(0, 16) });
  if (!precheck.ok) throw new Error('INVALID_IMAGE');
  const image = sharp(bytes, { limitInputPixels: 16_000_000, failOn: 'error' });
  const metadata = await image.metadata();
  const swapped = (metadata.orientation ?? 1) >= 5 && (metadata.orientation ?? 1) <= 8;
  const width = swapped ? metadata.height : metadata.width;
  const height = swapped ? metadata.width : metadata.height;
  if (!width || !height || (metadata.pages ?? 1) !== 1) {
    throw new Error('INVALID_HERO_DIMENSIONS');
  }
  const validation = validateHeroDimensions(width, height);
  if (!validation.ok) {
    throw new Error('INVALID_HERO_DIMENSIONS');
  }
  const { data, info } = await image
    .rotate()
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
    preferredRatioMatch: validation.preferredRatioMatch,
    preferredSizeMatch: validation.preferredSizeMatch,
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
