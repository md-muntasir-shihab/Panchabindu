import fs from 'node:fs/promises';
import path from 'node:path';

const SAFE_WEBP_FILENAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/i;
const SAFE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveMediaDir(): string {
  const configured = process.env.PANCHABINDU_MEDIA_DIR?.trim();
  return path.resolve(configured || path.join(process.cwd(), '.data', 'brand-media'));
}

function resolveConfinedPath(filename: string): string | null {
  if (!SAFE_WEBP_FILENAME.test(filename)) return null;
  const baseDir = resolveMediaDir();
  const target = path.resolve(baseDir, filename);
  if (!target.startsWith(baseDir + path.sep)) return null;
  return target;
}

export function isValidLocalBrandMediaFilename(filename: string): boolean {
  return SAFE_WEBP_FILENAME.test(filename);
}

export async function saveLocalBrandMedia(assetId: string, bytes: Uint8Array): Promise<string> {
  if (!SAFE_UUID.test(assetId)) throw new Error('INVALID_ASSET_ID');
  const filename = `${assetId}.webp`;
  const target = resolveConfinedPath(filename);
  if (!target) throw new Error('INVALID_MEDIA_PATH');
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, bytes, { mode: 0o644 });
  return `/api/brand-media/${filename}`;
}

export async function removeLocalBrandMedia(assetId: string): Promise<void> {
  if (!SAFE_UUID.test(assetId)) return;
  const target = resolveConfinedPath(`${assetId}.webp`);
  if (!target) return;
  await fs.unlink(target).catch(() => undefined);
}

export async function readLocalBrandMedia(filename: string): Promise<Buffer | null> {
  const target = resolveConfinedPath(filename);
  if (!target) return null;
  try {
    return await fs.readFile(target);
  } catch {
    return null;
  }
}
