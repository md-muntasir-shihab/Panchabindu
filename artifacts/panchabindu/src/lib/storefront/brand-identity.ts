import { getStorefrontConfig, safeStoreUrl, type StorefrontConfig } from './storefront-config';

export interface BrandIdentityInput {
  brandNameBn?: string;
  brandNameEn?: string;
  taglineBn?: string;
  taglineEn?: string;
  accentColorHex?: string;
  storefront?: StorefrontConfig;
}

export interface PublicBrandSummary {
  brandNameBn: string;
  brandNameEn: string;
  taglineBn: string;
  taglineEn: string;
  logoUrl: string;
  faviconUrl: string;
  primaryIconUrl: string;
  accentColor: string;
  version: string;
}

export type BrandIconSize = 16 | 32 | 180 | 192 | 512;

export const ALLOWED_BRAND_ICON_SIZES: readonly BrandIconSize[] = [16, 32, 180, 192, 512];

function cleanImageUrl(raw: string | undefined): string {
  const value = (raw ?? '').trim();
  if (!value || value.startsWith('#') || !safeStoreUrl(value)) return '';
  return value;
}

/**
 * Always prioritizes the Admin-configured Logo (`logoUrl`) over Favicon (`faviconUrl`)
 * across browser tabs, mobile app icons, portals, and documents.
 */
export function resolveBrandIconSource(settings: BrandIdentityInput): string {
  const config = getStorefrontConfig(settings);
  return cleanImageUrl(config.logoUrl) || cleanImageUrl(config.faviconUrl);
}

/** Browser tabs use the dedicated favicon when present; app icons keep their existing logo priority. */
export function resolveBrowserIconSource(settings: BrandIdentityInput): string {
  const config = getStorefrontConfig(settings);
  return cleanImageUrl(config.faviconUrl) || cleanImageUrl(config.logoUrl);
}

/** Deterministic FNV-1a cache-busting hash over all brand identity & icon fields. */
export function computeBrandAssetVersion(settings: BrandIdentityInput): string {
  const config = getStorefrontConfig(settings);
  const input = [
    'brand-icon-v2',
    settings.brandNameBn ?? '',
    settings.brandNameEn ?? '',
    settings.taglineBn ?? '',
    settings.taglineEn ?? '',
    config.logoUrl,
    config.faviconUrl,
    config.accentColor,
    config.seoTitleBn,
    config.seoTitleEn,
    config.seoDescriptionBn,
    config.seoDescriptionEn,
    config.socialImageUrl,
  ].join('|');
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36).padStart(7, '0');
}

export function buildBrandIconUrl(options: {
  size: BrandIconSize;
  maskable?: boolean;
  browser?: boolean;
  version?: string;
}): string {
  const params = new URLSearchParams({ size: String(options.size) });
  if (options.maskable) params.set('maskable', '1');
  if (options.browser) params.set('browser', '1');
  if (options.version) params.set('v', options.version);
  return `/api/brand-icon?${params.toString()}`;
}

export function buildBrandManifestUrl(settings: BrandIdentityInput): string {
  return `/manifest.webmanifest?v=${encodeURIComponent(computeBrandAssetVersion(settings))}`;
}

export function resolveBrandDisplayNames(settings: BrandIdentityInput): {
  bn: string;
  en: string;
  fullName: string;
  shortName: string;
} {
  const bn = (settings.brandNameBn ?? '').trim() || 'পঞ্চবিন্দু';
  const en = (settings.brandNameEn ?? '').trim() || 'Panchabindu';
  const fullName = bn && en && bn !== en ? `${bn} — ${en}` : bn || en;
  const preferredShort = en || bn;
  let shortName = preferredShort;
  if (shortName.length > 12) {
    const firstWord = preferredShort.split(/\s+/)[0] ?? '';
    shortName =
      firstWord.length > 0 && firstWord.length <= 12
        ? firstWord
        : preferredShort.slice(0, 12).trim();
  }
  return { bn, en, fullName, shortName: shortName || 'Store' };
}

export function buildPublicBrandSummary(settings: BrandIdentityInput): PublicBrandSummary {
  const config = getStorefrontConfig(settings);
  const logoUrl = cleanImageUrl(config.logoUrl);
  const faviconUrl = cleanImageUrl(config.faviconUrl);
  const primaryIconUrl = logoUrl || faviconUrl;
  return {
    brandNameBn: (settings.brandNameBn ?? '').trim() || 'পঞ্চবিন্দু',
    brandNameEn: (settings.brandNameEn ?? '').trim() || 'Panchabindu',
    taglineBn: (settings.taglineBn ?? '').trim(),
    taglineEn: (settings.taglineEn ?? '').trim(),
    logoUrl,
    faviconUrl,
    primaryIconUrl,
    accentColor: config.accentColor,
    version: computeBrandAssetVersion(settings),
  };
}
