import { getPublicStorefrontData } from '../../imported/src/lib/db/repository';
import { withRuntimePersistence } from '../../imported/src/lib/db/runtime-persistence';
import {
  buildBrandIconUrl,
  buildBrandManifestUrl,
  computeBrandAssetVersion,
  resolveBrandDisplayNames,
  resolveBrowserIconSource,
  type BrandIdentityInput,
} from '../../imported/src/lib/storefront/brand-identity';
import { getStorefrontConfig, safeStoreUrl } from '../../imported/src/lib/storefront/storefront-config';

export const HEAD_META_START = '<!--pb-head-meta:start-->';
export const HEAD_META_END = '<!--pb-head-meta:end-->';

const PRIVATE_PAGES = new Set([
  'admin',
  'vendor',
  'account',
  'checkout',
  'order-tracking',
  'search',
  'reset-password',
]);

const ROUTE_TITLES_BN: Record<string, string> = {
  account: 'অ্যাকাউন্ট ও অর্ডার',
  admin: 'অ্যাডমিন প্যানেল',
  vendor: 'ভেন্ডর পোর্টাল',
  checkout: 'চেকআউট',
  about: 'আমাদের পরিচিতি',
  contact: 'যোগাযোগ',
  search: 'পণ্য অনুসন্ধান',
  shop: 'সকল পণ্য',
  'order-tracking': 'অর্ডার ট্র্যাকিং',
  'reset-password': 'পাসওয়ার্ড রিসেট',
};

export function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function firstSegmentForPath(pathname: string): string {
  const clean = pathname.split(/[?#]/)[0]?.replace(/\/$/, '') || '/';
  const first = clean.split('/').filter(Boolean)[0];
  return first || 'home';
}

export function buildHeadMetaMarkup(siteSettings: BrandIdentityInput, pathname: string): string {
  const config = getStorefrontConfig(siteSettings);
  const names = resolveBrandDisplayNames(siteSettings);
  const segment = firstSegmentForPath(pathname);
  const isPrivate = PRIVATE_PAGES.has(segment);

  const routeLabel = ROUTE_TITLES_BN[segment];
  const title =
    segment === 'home'
      ? (config.seoTitleBn || names.fullName)
      : routeLabel
        ? `${routeLabel} | ${names.bn}`
        : names.fullName;

  const description =
    config.seoDescriptionBn ||
    (siteSettings.taglineBn ?? '').trim() ||
    'বাংলাদেশের কারিগরদের হাতে তৈরি হস্তশিল্প ও লাইফস্টাইল পণ্য।';

  const customIcon = resolveBrowserIconSource(siteSettings);
  const version = computeBrandAssetVersion(siteSettings);
  const manifestHref = buildBrandManifestUrl(siteSettings);
  const themeColor = /^#[0-9a-fA-F]{6}$/.test(config.accentColor) ? config.accentColor : '#1B4332';

  const socialImage =
    config.socialImageUrl && safeStoreUrl(config.socialImageUrl) && !config.socialImageUrl.startsWith('#')
      ? config.socialImageUrl
      : '';

  const iconTags = customIcon
    ? [
        `<link rel="icon" type="image/png" sizes="32x32" href="${escapeHtmlAttr(buildBrandIconUrl({ size: 32, version, browser: true }))}" />`,
        `<link rel="icon" type="image/png" sizes="16x16" href="${escapeHtmlAttr(buildBrandIconUrl({ size: 16, version, browser: true }))}" />`,
        `<link rel="icon" type="image/png" sizes="192x192" href="${escapeHtmlAttr(buildBrandIconUrl({ size: 192, version, browser: true }))}" />`,
        `<link rel="shortcut icon" type="image/png" href="${escapeHtmlAttr(buildBrandIconUrl({ size: 32, version, browser: true }))}" />`,
        `<link rel="apple-touch-icon" sizes="180x180" href="${escapeHtmlAttr(buildBrandIconUrl({ size: 180, version }))}" />`,
      ]
    : [
        '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />',
        '<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />',
        '<link rel="icon" type="image/png" sizes="192x192" href="/favicon-192x192.png" />',
        '<link rel="icon" type="image/svg+xml" href="/favicon.svg" />',
        '<link rel="shortcut icon" href="/favicon.ico" />',
        `<link rel="apple-touch-icon" sizes="180x180" href="${escapeHtmlAttr(buildBrandIconUrl({ size: 180, version }))}" />`,
      ];

  const lines = [
    `<title>${escapeHtmlText(title)}</title>`,
    `<meta data-page-meta="" name="description" content="${escapeHtmlAttr(description)}" />`,
    ...(isPrivate ? ['<meta data-page-meta="" name="robots" content="noindex, nofollow" />'] : []),
    `<meta data-page-meta="" property="og:title" content="${escapeHtmlAttr(title)}" />`,
    `<meta data-page-meta="" property="og:description" content="${escapeHtmlAttr(description)}" />`,
    '<meta data-page-meta="" property="og:type" content="website" />',
    ...(socialImage
      ? [
          `<meta data-page-meta="" property="og:image" content="${escapeHtmlAttr(socialImage)}" />`,
          `<meta data-page-meta="" name="twitter:image" content="${escapeHtmlAttr(socialImage)}" />`,
        ]
      : []),
    `<meta data-page-meta="" name="twitter:card" content="${socialImage ? 'summary_large_image' : 'summary'}" />`,
    `<meta data-page-meta="" name="twitter:title" content="${escapeHtmlAttr(title)}" />`,
    `<meta data-page-meta="" name="twitter:description" content="${escapeHtmlAttr(description)}" />`,
    ...iconTags,
    `<link rel="manifest" href="${escapeHtmlAttr(manifestHref)}" />`,
    `<meta name="theme-color" content="${escapeHtmlAttr(themeColor)}" />`,
    '<meta name="mobile-web-app-capable" content="yes" />',
    '<meta name="apple-mobile-web-app-capable" content="yes" />',
    `<meta name="apple-mobile-web-app-title" content="${escapeHtmlAttr(names.shortName)}" />`,
    '<meta name="apple-mobile-web-app-status-bar-style" content="default" />',
  ];

  return `${HEAD_META_START}\n    ${lines.join('\n    ')}\n    ${HEAD_META_END}`;
}

export function injectBrandHeadHtml(
  templateHtml: string,
  siteSettings: BrandIdentityInput,
  pathname: string,
): string {
  const markup = buildHeadMetaMarkup(siteSettings, pathname);
  const startIdx = templateHtml.indexOf(HEAD_META_START);
  const endIdx = templateHtml.indexOf(HEAD_META_END);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    return (
      templateHtml.slice(0, startIdx) +
      markup +
      templateHtml.slice(endIdx + HEAD_META_END.length)
    );
  }
  const headCloseIdx = templateHtml.indexOf('</head>');
  if (headCloseIdx !== -1) {
    return (
      templateHtml.slice(0, headCloseIdx) +
      `\n    ${markup}\n  ` +
      templateHtml.slice(headCloseIdx)
    );
  }
  return templateHtml;
}

export async function renderBrandedHtmlFromTemplate(
  templateHtml: string,
  pathname: string,
): Promise<string> {
  let siteSettings: BrandIdentityInput;
  try {
    const publicData = await withRuntimePersistence(() => getPublicStorefrontData());
    siteSettings = publicData.siteSettings;
  } catch {
    // Graceful fallback if DB is unconfigured or unreachable on cold start.
    siteSettings = {};
  }
  return injectBrandHeadHtml(templateHtml, siteSettings, pathname);
}
