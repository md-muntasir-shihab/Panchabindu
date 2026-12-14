import fs from 'node:fs/promises';
import https from 'node:https';
import { lookup as dnsLookup } from 'node:dns/promises';
import { fileURLToPath } from 'node:url';
import { isIP } from 'node:net';
import path from 'node:path';
import sharp from 'sharp';
import { isPublicAddress } from '../../imported/src/lib/pdf/safe-media';
import type { BrandIconSize } from '../../imported/src/lib/storefront/brand-identity';

const MAX_ICON_FETCH_BYTES = 5 * 1024 * 1024;
const ICON_FETCH_TIMEOUT_MS = 3500;
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 64;
const BRAND_BG_RGBA = { r: 253, g: 252, b: 248, alpha: 1 } as const;
const TRANSPARENT_RGBA = { r: 0, g: 0, b: 0, alpha: 0 } as const;

const iconCache = new Map<string, { bytes: Uint8Array; expiresAt: number }>();

function safeAccentHex(hex: string | undefined): string {
  return hex && /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#1B4332';
}

export function buildDefaultEmblemSvg(accentColor?: string): Buffer {
  const accent = safeAccentHex(accentColor);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <rect width="512" height="512" rx="112" fill="${accent}"/>
  <rect x="160" y="160" width="192" height="192" rx="20" transform="rotate(45 256 256)" fill="none" stroke="#FDFCF8" stroke-opacity="0.34" stroke-width="14"/>
  <circle cx="256" cy="120" r="30" fill="#FDFCF8"/>
  <circle cx="392" cy="256" r="30" fill="#FDFCF8"/>
  <circle cx="256" cy="392" r="30" fill="#FDFCF8"/>
  <circle cx="120" cy="256" r="30" fill="#FDFCF8"/>
  <circle cx="256" cy="256" r="44" fill="#E8A98A"/>
</svg>`;
  return Buffer.from(svg, 'utf8');
}

function isSafeSvgBuffer(bytes: Uint8Array): boolean {
  // Allow the standard SVG namespace, but no XML entities, external resources,
  // scripting, CSS, animation or references. Never pass active SVG to Sharp.
  const svg = Buffer.from(bytes).toString('utf8');
  if (!/<svg[\s>]/i.test(svg)) return false;
  const withoutNamespace = svg.replace(/\s+xmlns=(['"])http:\/\/www\.w3\.org\/2000\/svg\1/gi, '');
  return !/<(?:script|foreignObject|image|use|style|animate|set)\b|<!|<\?|\bon[a-z]+\s*=|\b(?:href|src)\s*=|url\s*\(|@import|[&\\]|(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(withoutNamespace);
}

// Prefer IPv4 when available: some serverless environments resolve IPv6 but
// cannot reach it. Reject every mixed public/private DNS answer before pinning.
export async function resolveBrandAddress(hostname: string, resolve = dnsLookup) {
  try {
    const answers = await resolve(hostname, { all: true, verbatim: true });
    if (!answers.length || answers.some(answer => !isPublicAddress(answer.address))) return null;
    return answers.find(answer => answer.family === 4) ?? answers[0] ?? null;
  } catch { return null; }
}

function hasSupportedImageSignature(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false;
  // PNG
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return true;
  // JPEG
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return true;
  // GIF87a / GIF89a
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return true;
  // RIFF....WEBP
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return true;
  }
  // ISO BMFF / AVIF
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) return true;
  return isSafeSvgBuffer(bytes);
}

/**
 * Generates a PNG icon at the requested size from source image bytes.
 * - `maskable`: centers the logo within the inner 72% safe circle on a solid `#FDFCF8` canvas.
 * - `size === 180` (Apple Touch Icon): adds clean margin over `#FDFCF8` so iOS does not black-fill alpha.
 * - Other sizes (`16`, `32`, `192`, `512`): fits with aspect ratio preserved on transparent background.
 */
export async function renderPngIconFromBytes(
  sourceBytes: Uint8Array,
  size: BrandIconSize,
  maskable: boolean,
): Promise<Uint8Array> {
  const input = sharp(sourceBytes, { limitInputPixels: 16_000_000, page: 0, failOn: 'error' });
  const metadata = await input.metadata();
  if (!metadata.width || !metadata.height || metadata.width < 1 || metadata.height < 1) {
    throw new Error('INVALID_SOURCE_IMAGE');
  }

  if (maskable || size === 180) {
    const ratio = maskable ? 0.72 : 0.84;
    const innerSize = Math.max(12, Math.round(size * ratio));
    const inner = await sharp(sourceBytes, { limitInputPixels: 16_000_000, page: 0, failOn: 'error' })
      .rotate()
      .resize(innerSize, innerSize, { fit: 'contain', background: TRANSPARENT_RGBA })
      .png()
      .toBuffer();

    const offset = Math.floor((size - innerSize) / 2);
    const data = await sharp({
      create: {
        width: size,
        height: size,
        channels: 4,
        background: BRAND_BG_RGBA,
      },
    })
      .composite([{ input: inner, left: offset, top: offset }])
      .png({ compressionLevel: 9 })
      .toBuffer();
    return new Uint8Array(data);
  }

  const data = await input
    .rotate()
    .resize(size, size, { fit: 'contain', background: TRANSPARENT_RGBA })
    .png({ compressionLevel: 9 })
    .toBuffer();
  return new Uint8Array(data);
}

async function readLocalPublicAsset(rawPath: string): Promise<Uint8Array | null> {
  const cleanRel = rawPath.split(/[?#]/)[0]?.replace(/^\/+/, '') ?? '';
  if (!cleanRel || cleanRel.includes('..') || cleanRel.includes('\\') || [...cleanRel].some(ch => ch.charCodeAt(0) < 32)) {
    return null;
  }
  const candidateRoots = [
    path.resolve(process.cwd(), 'artifacts/panchabindu/public'),
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../panchabindu/public'),
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../panchabindu/public'),
    path.resolve(process.cwd(), 'dist'),
    path.resolve(process.cwd(), 'artifacts/panchabindu/dist/public'),
  ];
  for (const rootDir of candidateRoots) {
    const candidate = path.resolve(rootDir, cleanRel);
    if (!candidate.startsWith(rootDir + path.sep)) continue;
    try {
      const stat = await fs.stat(candidate);
      if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_ICON_FETCH_BYTES) continue;
      const bytes = new Uint8Array(await fs.readFile(candidate));
      if (hasSupportedImageSignature(bytes)) return bytes;
    } catch {
      // Try next static root
    }
  }
  return null;
}

async function fetchRemoteIconBytes(
  rawUrl: string,
  resolveAddress = resolveBrandAddress,
): Promise<Uint8Array | null> {
  if (!rawUrl || rawUrl.length > 2048 || [...rawUrl].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127)) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || (url.port && url.port !== '443')) {
    return null;
  }
  if (isIP(url.hostname.replace(/^\[|\]$/g, ''))) {
    return null;
  }

  const started = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const resolved = await Promise.race([
      resolveAddress(url.hostname),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ICON_FETCH_TIMEOUT_MS);
      }),
    ]);
    if (timer) clearTimeout(timer);
    if (!resolved) return null;
    const remaining = ICON_FETCH_TIMEOUT_MS - (Date.now() - started);
    if (remaining <= 0) return null;

    return await new Promise<Uint8Array | null>((resolve) => {
      let settled = false;
      const finish = (value: Uint8Array | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(deadline);
        resolve(value);
      };
      const req = https.request(
        url,
        {
          method: 'GET',
          agent: false,
          family: resolved.family,
          headers: {
            accept: 'image/png,image/jpeg,image/webp,image/gif,image/avif,image/*',
            'accept-encoding': 'identity',
          },
          lookup: (_host, _options, callback) => callback(null, resolved.address, resolved.family),
        },
        (res) => {
          const length = res.headers['content-length'];
          if (
            res.statusCode !== 200 ||
            (length !== undefined && (!/^\d+$/.test(length) || Number(length) > MAX_ICON_FETCH_BYTES))
          ) {
            res.destroy();
            finish(null);
            return;
          }
          const chunks: Buffer[] = [];
          let total = 0;
          res.on('data', (chunk: Buffer | string) => {
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            total += buf.length;
            if (total > MAX_ICON_FETCH_BYTES) {
              res.destroy();
              finish(null);
              return;
            }
            chunks.push(buf);
          });
          res.on('end', () => {
            const merged = new Uint8Array(Buffer.concat(chunks, total));
            finish(hasSupportedImageSignature(merged) ? merged : null);
          });
          res.on('error', () => finish(null));
        },
      );
      const deadline = setTimeout(() => {
        req.destroy();
        finish(null);
      }, remaining);
      req.on('error', () => finish(null));
      req.end();
    });
  } catch {
    if (timer) clearTimeout(timer);
    return null;
  }
}

async function loadSourceBytes(iconUrl: string, accentColor?: string): Promise<{ bytes: Uint8Array; isFallback: boolean }> {
  const clean = iconUrl.trim();
  if (clean) {
    const fetched = clean.startsWith('/') && !clean.startsWith('//')
      ? await readLocalPublicAsset(clean)
      : await fetchRemoteIconBytes(clean);
    if (fetched) return { bytes: fetched, isFallback: false };
  }
  return { bytes: buildDefaultEmblemSvg(accentColor), isFallback: true };
}

export async function generateBrandIconPng(options: {
  iconUrl: string;
  accentColor?: string;
  size: BrandIconSize;
  maskable: boolean;
}): Promise<{ bytes: Uint8Array; isFallback: boolean }> {
  const accent = safeAccentHex(options.accentColor);
  const cacheKey = `${options.iconUrl || '__default__'}|${accent}|${options.size}|${options.maskable ? 1 : 0}`;
  const now = Date.now();
  const cached = iconCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return { bytes: cached.bytes, isFallback: !options.iconUrl };
  }

  const source = await loadSourceBytes(options.iconUrl, accent);
  let output: Uint8Array;
  let usedFallback = source.isFallback;
  try {
    output = await renderPngIconFromBytes(source.bytes, options.size, options.maskable);
  } catch {
    usedFallback = true;
    output = await renderPngIconFromBytes(buildDefaultEmblemSvg(accent), options.size, options.maskable);
  }

  if (!usedFallback || !options.iconUrl) {
    if (iconCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = iconCache.keys().next().value;
      if (oldestKey !== undefined) iconCache.delete(oldestKey);
    }
    iconCache.set(cacheKey, { bytes: output, expiresAt: now + CACHE_TTL_MS });
  }
  return { bytes: output, isFallback: usedFallback };
}
