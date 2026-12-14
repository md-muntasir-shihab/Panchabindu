type Metadata = Record<string, unknown>;
import { getPublicStorefrontData } from '../db/repository';
import { withRuntimePersistence } from '../db/runtime-persistence';
import { getStorefrontConfig } from './storefront-config';
import {
  buildBrandIconUrl,
  buildBrandManifestUrl,
  computeBrandAssetVersion,
  resolveBrandDisplayNames,
  resolveBrowserIconSource,
} from './brand-identity';

export async function getStoreMetadata(pageTitle?: string, privatePage = false): Promise<Metadata> {
  const { siteSettings } = await withRuntimePersistence(() => getPublicStorefrontData());
  const config = getStorefrontConfig(siteSettings);
  const names = resolveBrandDisplayNames(siteSettings);
  const title = pageTitle ? `${pageTitle} | ${names.bn}` : config.seoTitleBn || names.fullName;
  const description = config.seoDescriptionBn || siteSettings.taglineBn;
  const customIcon = resolveBrowserIconSource(siteSettings);
  const version = computeBrandAssetVersion(siteSettings);

  return {
    title,
    description,
    manifest: buildBrandManifestUrl(siteSettings),
    themeColor: config.accentColor,
    appleTitle: names.shortName,
    icons: customIcon
      ? {
          icon: [
            { url: buildBrandIconUrl({ size: 32, version, browser: true }), sizes: '32x32', type: 'image/png' },
            { url: buildBrandIconUrl({ size: 16, version, browser: true }), sizes: '16x16', type: 'image/png' },
            { url: buildBrandIconUrl({ size: 192, version, browser: true }), sizes: '192x192', type: 'image/png' },
          ],
          shortcut: { url: buildBrandIconUrl({ size: 32, version, browser: true }), type: 'image/png' },
          apple: [{ url: buildBrandIconUrl({ size: 180, version }), sizes: '180x180', type: 'image/png' }],
        }
      : {
          icon: [
            { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
            { url: '/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
            { url: '/favicon-192x192.png', sizes: '192x192', type: 'image/png' },
            { url: '/favicon.svg', type: 'image/svg+xml' },
          ],
          shortcut: '/favicon.ico',
          apple: [{ url: buildBrandIconUrl({ size: 180, version }), sizes: '180x180', type: 'image/png' }],
        },
    openGraph: { title, description, type: 'website', images: config.socialImageUrl ? [config.socialImageUrl] : [] },
    twitter: { card: config.socialImageUrl ? 'summary_large_image' : 'summary', title, description, images: config.socialImageUrl ? [config.socialImageUrl] : [] },
    ...(privatePage ? { robots: { index: false, follow: false } } : {}),
  };
}
