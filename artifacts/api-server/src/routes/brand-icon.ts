import { ApiRequest, ApiResponse } from '../../imported/src/lib/http';
import { getPublicStorefrontData } from '../../imported/src/lib/db/repository';
import { withRuntimePersistence } from '../../imported/src/lib/db/runtime-persistence';
import {
  ALLOWED_BRAND_ICON_SIZES,
  computeBrandAssetVersion,
  resolveBrandIconSource,
  resolveBrowserIconSource,
  type BrandIconSize,
  type BrandIdentityInput,
} from '../../imported/src/lib/storefront/brand-identity';
import { getStorefrontConfig } from '../../imported/src/lib/storefront/storefront-config';
import { generateBrandIconPng } from '../lib/brand-icon-generator';

function parseIconSize(raw: string | null): BrandIconSize | null {
  if (!raw) return 192;
  if (!/^\d+$/.test(raw)) return null;
  const num = Number(raw);
  return ALLOWED_BRAND_ICON_SIZES.includes(num as BrandIconSize) ? (num as BrandIconSize) : null;
}

export const GET = async (request: ApiRequest): Promise<Response> => {
  const url = new URL(request.url);
  const size = parseIconSize(url.searchParams.get('size'));
  if (!size) {
    return ApiResponse.json(
      { success: false, code: 'INVALID_ICON_SIZE', errorEn: 'Icon size must be 16, 32, 180, 192, or 512.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  const maskableParam = url.searchParams.get('maskable');
  const maskable = maskableParam === '1' || maskableParam === 'true';

  let siteSettings: BrandIdentityInput;
  try {
    const publicData = await withRuntimePersistence(() => getPublicStorefrontData());
    siteSettings = publicData.siteSettings;
  } catch {
    // Unknown settings must not silently become a permanently installed default logo.
    return ApiResponse.json({ success: false, code: 'BRAND_SETTINGS_UNAVAILABLE' }, {
      status: 503, headers: { 'Cache-Control': 'no-store, max-age=0' },
    });
  }

  const config = getStorefrontConfig(siteSettings);
  const iconUrl = url.searchParams.get('browser') === '1' ? resolveBrowserIconSource(siteSettings) : resolveBrandIconSource(siteSettings);
  const currentVersion = computeBrandAssetVersion(siteSettings);
  const requestedVersion = url.searchParams.get('v')?.trim() ?? '';

  const { bytes, isFallback } = await generateBrandIconPng({
    iconUrl,
    accentColor: config.accentColor,
    size,
    maskable,
  });

  // Never serve a different logo as if it were the configured one. A transient
  // storage failure should be retried, not cached as the installed app icon.
  if (iconUrl && isFallback) {
    return ApiResponse.json({ success: false, code: 'BRAND_ICON_SOURCE_UNAVAILABLE' }, {
      status: 503, headers: { 'Cache-Control': 'no-store, max-age=0' },
    });
  }

  const canCacheImmutable = Boolean(requestedVersion && requestedVersion === currentVersion && !isFallback);
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      'Content-Type': 'image/png',
      'Content-Length': String(bytes.byteLength),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': canCacheImmutable
        ? 'public, max-age=86400, stale-while-revalidate=604800'
        : 'no-store, max-age=0',
    },
  });
};
