import { lookup as dnsLookup } from 'node:dns/promises';
import https from 'node:https';
import { isIP } from 'node:net';
import type { Readable } from 'node:stream';
import ipaddr from 'ipaddr.js';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
type Address = { address: string; family: number };

/** Only operator-configured HTTPS origins are trusted. Never infer trust from an order URL. */
export function mediaOrigins(publicBase: string, extraOrigins: string): Set<string> {
  const result = new Set<string>();
  for (const value of [publicBase, ...extraOrigins.split(',')]) {
    try {
      const url = new URL(value.trim());
      if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash || (url.port && url.port !== '443')) continue;
      result.add(url.origin);
    } catch { /* invalid/empty configuration is ignored */ }
  }
  return result;
}

export function approvedMediaUrl(raw: string | undefined | null, publicBase: string, extraOrigins: string): URL | null {
  if (!raw || raw.length > 2048 || [...raw].some((char) => { const code = char.charCodeAt(0); return code < 32 || code === 127; })) return null;
  try {
    // Relative media paths may only resolve against the explicitly configured base.
    const base = mediaOrigins(publicBase, '').values().next().value as string | undefined;
    const url = raw.startsWith('/') && !raw.startsWith('//') && base ? new URL(raw, base) : new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.hash || (url.port && url.port !== '443')) return null;
    if (isIP(url.hostname.replace(/^\[|\]$/g, ''))) return null;
    if (!mediaOrigins(publicBase, extraOrigins).has(url.origin)) return null;
    return url;
  } catch { return null; }
}

/** Reject all special ranges, IPv4-mapped private IPs, and non-global IPv6 prefixes. */
export function isPublicAddress(address: string): boolean {
  try {
    const ip = ipaddr.process(address);
    if (ip.range() !== 'unicast') return false;
    if (ip.kind() === 'ipv6') return ip.match(ipaddr.parseCIDR('2000::/3'));
    return true;
  } catch { return false; }
}

/** Reject mixed public/private DNS answers, so an attacker cannot steer any fallback connection. */
export async function resolvePublicAddress(hostname: string, resolve = dnsLookup): Promise<Address | null> {
  try {
    const answers = await resolve(hostname, { all: true, verbatim: true });
    if (!answers.length || answers.some((entry) => !isPublicAddress(entry.address))) return null;
    return answers[0] ?? null;
  } catch { return null; }
}

/** Reject decompression bombs before handing an image to the PDF decoder. */
export function isSafePng(bytes: Uint8Array): boolean {
  if (bytes.length < 33 || !PNG_SIGNATURE.every((value, i) => bytes[i] === value)) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(8) !== 13 || String.fromCharCode(...bytes.slice(12, 16)) !== 'IHDR') return false;
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  return width > 0 && height > 0 && width <= 2048 && height <= 2048 && width * height <= 1_000_000;
}

/** Validate JPEG frame dimensions before embedding untrusted bytes. Only JPEGs
 * supported by PDF readers (baseline, extended sequential and progressive) are accepted. */
export function isSafeJpeg(bytes: Uint8Array): boolean {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
  let offset = 2;
  while (offset < bytes.length) {
    if (bytes[offset++] !== 0xff) return false;
    while (bytes[offset] === 0xff) offset++;
    if (offset >= bytes.length) return false;
    const marker = bytes[offset++]!;
    if (marker === 0xd9 || marker === 0xda || marker === 0x00) return false;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > bytes.length) return false;
    const size = (bytes[offset]! << 8) | bytes[offset + 1]!;
    if (size < 2 || offset + size > bytes.length) return false;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (size < 11 || bytes[offset + 2] !== 8) return false;
      const height = (bytes[offset + 3]! << 8) | bytes[offset + 4]!;
      const width = (bytes[offset + 5]! << 8) | bytes[offset + 6]!;
      const components = bytes[offset + 7]!;
      return size === 8 + 3 * components && [1, 3, 4].includes(components) &&
        width > 0 && height > 0 && width <= 2048 && height <= 2048 && width * height <= 1_000_000;
    }
    // Reject unsupported SOF modes rather than searching through entropy-coded data.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return false;
    offset += size;
  }
  return false;
}

/** Enforce the limit while reading, including responses without Content-Length. */
async function readBoundedImage(stream: Readable, maxBytes: number, allowJpeg: boolean): Promise<Uint8Array | null> {
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for await (const chunk of stream) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += bytes.length;
      if (total > maxBytes) { stream.destroy(); return null; }
      chunks.push(bytes);
    }
    const bytes = Buffer.concat(chunks, total);
    if (!isSafePng(bytes) && !(allowJpeg && isSafeJpeg(bytes))) return null;
    return bytes;
  } catch { return null; }
}

export function readBoundedPng(stream: Readable, maxBytes: number): Promise<Uint8Array | null> {
  return readBoundedImage(stream, maxBytes, false);
}

/**
 * The checked DNS address is pinned on the actual TLS connection. HTTPS certificate verification
 * and SNI still use the original hostname; no redirects, proxy, automatic decompression or pooled
 * socket can bypass the check. The deadline covers DNS, connection and body consumption.
 */
async function fetchApprovedImage(raw: string | undefined | null, maxBytes: number, timeoutMs: number, allowJpeg: boolean, resolveAddress = resolvePublicAddress): Promise<Uint8Array | null> {
  const url = approvedMediaUrl(raw, process.env.PDF_PUBLIC_BASE_URL ?? '', process.env.PDF_MEDIA_ALLOWED_ORIGINS ?? '');
  if (!url || maxBytes <= 0 || timeoutMs <= 0) return null;
  const started = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const resolved = await Promise.race([
      resolveAddress(url.hostname),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); }),
    ]);
    if (timer) clearTimeout(timer);
    if (!resolved) return null;
    const remaining = timeoutMs - (Date.now() - started);
    if (remaining <= 0) return null;
    return await new Promise<Uint8Array | null>((resolve) => {
      let settled = false;
      const finish = (value: Uint8Array | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(deadline);
        resolve(value);
      };
      const req = https.request(url, {
        method: 'GET', agent: false, family: resolved.family,
        headers: { accept: allowJpeg ? 'image/png,image/jpeg' : 'image/png', 'accept-encoding': 'identity' },
        lookup: (_host, _options, callback) => callback(null, resolved.address, resolved.family),
      }, (res) => {
        const length = res.headers['content-length'];
        if (res.statusCode !== 200 || (length !== undefined && (!/^\d+$/.test(length) || Number(length) > maxBytes))) {
          res.destroy(); finish(null); return;
        }
        void readBoundedImage(res, maxBytes, allowJpeg).then(finish);
      });
      const deadline = setTimeout(() => { req.destroy(); finish(null); }, remaining);
      req.on('error', () => finish(null));
      req.end();
    });
  } catch {
    if (timer) clearTimeout(timer);
    return null;
  }
}

export function fetchApprovedPng(raw: string | undefined | null, maxBytes: number, timeoutMs: number, resolveAddress = resolvePublicAddress): Promise<Uint8Array | null> {
  return fetchApprovedImage(raw, maxBytes, timeoutMs, false, resolveAddress);
}

export function fetchApprovedProductImage(raw: string | undefined | null, maxBytes: number, timeoutMs: number, resolveAddress = resolvePublicAddress): Promise<Uint8Array | null> {
  return fetchApprovedImage(raw, maxBytes, timeoutMs, true, resolveAddress);
}

/** Budget distinct nonempty URLs, reusing fetched bytes for repeated product images. */
export async function fetchApprovedBrandLogoPng(
  raw: string | undefined | null,
  maxBytes: number,
  timeoutMs: number,
  extraOrigins = '',
  resolveAddress = resolvePublicAddress,
): Promise<Uint8Array | null> {
  const url = approvedMediaUrl(raw, process.env.PDF_PUBLIC_BASE_URL ?? '', `${extraOrigins},${process.env.SUPABASE_URL || ''},${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}`);
  if (!url || maxBytes <= 0 || timeoutMs <= 0) return null;
  const started = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const resolved = await Promise.race([
      resolveAddress(url.hostname),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); }),
    ]);
    if (timer) clearTimeout(timer);
    if (!resolved) return null;
    const remaining = timeoutMs - (Date.now() - started);
    if (remaining <= 0) return null;
    const rawBytes = await new Promise<Uint8Array | null>((resolve) => {
      let settled = false;
      const finish = (value: Uint8Array | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(deadline);
        resolve(value);
      };
      const req = https.request(url, {
        method: 'GET', agent: false, family: resolved.family,
        headers: { accept: 'image/png,image/jpeg,image/webp,*/*', 'accept-encoding': 'identity' },
        lookup: (_host, _options, callback) => callback(null, resolved.address, resolved.family),
      }, (res) => {
        const length = res.headers['content-length'];
        if (res.statusCode !== 200 || (length !== undefined && (!/^\d+$/.test(length) || Number(length) > maxBytes))) {
          res.destroy(); finish(null); return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        res.on('data', (chunk) => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          total += buf.length;
          if (total > maxBytes) { res.destroy(); finish(null); return; }
          chunks.push(buf);
        });
        res.on('end', () => finish(new Uint8Array(Buffer.concat(chunks, total))));
        res.on('error', () => finish(null));
      });
      const deadline = setTimeout(() => { req.destroy(); finish(null); }, remaining);
      req.on('error', () => finish(null));
      req.end();
    });
    if (!rawBytes || rawBytes.byteLength === 0) return null;
    const sharp = (await import('sharp')).default;
    const converted = await sharp(rawBytes, { limitInputPixels: 8_000_000, failOn: 'error' })
      .rotate()
      .resize(128, 128, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 0 } })
      .png({ compressionLevel: 9 })
      .toBuffer();
    return new Uint8Array(converted);
  } catch {
    if (timer) clearTimeout(timer);
    return null;
  }
}

export async function loadProductImages(
  urls: Array<string | null | undefined>, maxImages: number,
  fetchImage: (url: string) => Promise<Uint8Array | null>,
): Promise<Array<Uint8Array | undefined>> {
  const unique = [...new Set(urls.filter((url): url is string => Boolean(url)))].slice(0, Math.max(0, maxImages));
  const results = await Promise.all(unique.map(async (url) => [url, await fetchImage(url)] as const));
  const images = new Map(results);
  return urls.map((url) => url ? images.get(url) ?? undefined : undefined);
}

