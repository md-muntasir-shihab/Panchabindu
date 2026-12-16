import { ApiRequest, ApiResponse } from '../../imported/src/lib/http';
import { backendRoute } from '../../imported/src/lib/db/backend-route';
import {
  getPublicStorefrontData, getPublicProductBySlug, getAuthenticatedCustomerOrders,
  getPublicOrderTrackingByToken,
  getPublicCheckoutData,
} from '../../imported/src/lib/db/repository';
import { z } from 'zod';
import { getStoreMetadata } from '../../imported/src/lib/storefront/store-metadata';
import { buildVerifiedProductJsonLd, buildStorefrontSitemapEntries } from '../../imported/src/lib/storefront/phase6-storefront-engine';
import { getStorefrontConfig } from '../../imported/src/lib/storefront/storefront-config';
import {
  buildBrandIconUrl,
  buildPublicBrandSummary,
  computeBrandAssetVersion,
  resolveBrandDisplayNames,
} from '../../imported/src/lib/storefront/brand-identity';
import { CUSTOMER_SESSION_COOKIE_NAME, verifyCustomerSessionToken } from '../../imported/src/lib/security/crypto-session';

// The existing page-data `q` parameter carries page-specific checkout quote input.
const checkoutQuerySchema = z.object({
  districtId: z.number().int().positive(),
  items: z.array(z.object({
    productId: z.union([z.string().uuid(), z.string().regex(/^prod-\d{13}-\d{3}$/)]), variantId: z.union([z.string().uuid(), z.string().regex(/^var-\d{13}-\d{3}$/)]),
    quantity: z.number().int().min(1).max(100),
  })).min(1).max(100),
  promoCode: z.string().trim().max(64).optional(),
});

/** Replaces server-rendered page loaders without sending private repository state to the browser. */
export const pageData = backendRoute(async (request: ApiRequest) => {
  const url = new URL(request.url);
  const rawPath = url.searchParams.get('pagePath') || url.searchParams.get('path') || '/';
  if (rawPath.length > 512) {
    return ApiResponse.json(
      { success: false, code: 'INVALID_PATH', errorBn: 'অনুরোধের ঠিকানা সঠিক নয়।', errorEn: 'Invalid page path.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  const pathname = rawPath.replace(/\/$/, '') || '/';
  let parts: string[];
  try {
    parts = pathname.split('/').filter(Boolean).map((segment) => decodeURIComponent(segment));
  } catch {
    return ApiResponse.json(
      { success: false, code: 'INVALID_PATH', errorBn: 'অনুরোধের ঠিকানা সঠিক নয়।', errorEn: 'Invalid page path.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  const { siteSettings, categories, products } = getPublicStorefrontData();
  const common = { siteSettings, categories };
  let page = parts[0] || 'home';
  let props: Record<string, unknown> = { ...common, products };
  let jsonLd: unknown;
  const titles: Record<string, string> = {
    account: 'অ্যাকাউন্ট ও অর্ডার', categories: 'ক্যাটাগরি', checkout: 'চেকআউট',
    'reset-password': 'পাসওয়ার্ড রিসেট',
    about: 'আমাদের পরিচিতি', contact: 'যোগাযোগ', search: 'পণ্য অনুসন্ধান', shop: 'সকল পণ্য',
    tracking: 'অর্ডার ট্র্যাকিং',
  };
  if (['product', 'category', 'legal'].includes(page) && parts.length !== 2) page = 'not-found';
  else if (page === 'order-tracking' && parts.length > 2) page = 'not-found';
  else if (parts.length > 1 && !['product', 'category', 'legal', 'order-tracking'].includes(page)) page = 'not-found';
  switch (page) {
    case 'home': case 'account': break;
    case 'reset-password': props = {}; break;
    case 'checkout': {
      let input: z.infer<typeof checkoutQuerySchema> | undefined;
      const query = url.searchParams.get('q');
      if (query !== null) {
        try {
          if (query.length > 30000) throw new Error('Query too long');
          input = checkoutQuerySchema.parse(JSON.parse(query));
        } catch {
          return ApiResponse.json({ success: false, errorBn: 'চেকআউটের তথ্য সঠিক নয়।' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
        }
      }
      try {
        props = { ...common, checkout: getPublicCheckoutData(input) };
      } catch {
        return ApiResponse.json({ success: false, errorBn: 'কার্টের পণ্য, স্টক বা জেলা যাচাই করা যায়নি। কার্ট ও ঠিকানা দেখে আবার চেষ্টা করুন।' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
      }
      break;
    }
    case 'about': props = { ...common, mode: 'about' }; break;
    case 'contact': props = { ...common, mode: 'contact' }; break;
    case 'admin': props = common; break;
    case 'vendor': props = { brand: buildPublicBrandSummary(siteSettings) }; break;
    case 'shop': case 'search':
      props = { ...props, mode: page, initialQuery: url.searchParams.get('q') || '', initialCategorySlug: url.searchParams.get('category') || null };
      break;
    case 'category': {
      const currentCategory = categories.find(c => c.slug === parts[1]);
      if (!currentCategory) { page = 'not-found'; props = {}; break; }
      props = { ...props, currentCategory };
      break;
    }
    case 'legal': {
      const legalPage = siteSettings.legalPages[parts[1]];
      if (!legalPage) { page = 'not-found'; props = {}; break; }
      props = { ...common, page: legalPage };
      break;
    }
    case 'product': {
      const detail = getPublicProductBySlug(parts[1]);
      if (!detail.product) { page = 'not-found'; props = {}; break; }
      props = { ...common, ...detail };
      const category = categories.find(c => c.id === detail.product!.categoryId);
      jsonLd = buildVerifiedProductJsonLd({ product: detail.product, categoryNameEn: category?.nameEn, brandNameEn: siteSettings.brandNameEn });
      break;
    }
    case 'order-tracking': {
      page = 'tracking';
      const reference = (parts[1] || '').trim();
      const sessionToken = request.cookies.get(CUSTOMER_SESSION_COOKIE_NAME)?.value;
      const signedIn = Boolean(verifyCustomerSessionToken(sessionToken));
      let order = null;
      let trackingErrorBn: string | null = null;
      if (reference) {
        const result = getPublicOrderTrackingByToken(reference);
        order = result.allowed ? result.order ?? null : null;
        if (result.code === 'SEQUENTIAL_ORDER_NO_FORBIDDEN') {
          if (signedIn) order = getAuthenticatedCustomerOrders(sessionToken).find(o => o.orderNo.toUpperCase() === reference.toUpperCase()) || null;
        } else if (!order) trackingErrorBn = result.errorBn || null;
      }
      props = { ...common, initialOrderNo: reference, order, trackingErrorBn, signedIn };

      break;
    }
    default: page = 'not-found'; props = {};
  }
  const metadata = await getStoreMetadata(titles[page], ['admin', 'vendor', 'account', 'checkout', 'tracking', 'search', 'reset-password'].includes(page));
  if (page === 'product') {
    const product = props.product as NonNullable<ReturnType<typeof getPublicProductBySlug>['product']>;
    Object.assign(metadata, {
      title: `${product.nameBn} | ${siteSettings.brandNameBn}`,
      description: product.descriptionBn,
      alternates: { canonical: `/product/${product.slug}` },
      openGraph: { title: `${product.nameBn} | ${siteSettings.brandNameEn}`, description: product.descriptionBn, images: product.images[0] ? [product.images[0]] : [] },
    });
  }
  return ApiResponse.json({ success: true, data: { page, props, metadata, jsonLd } }, { status: page === 'not-found' ? 404 : 200, headers: { 'Cache-Control': 'private, no-store' } });
});

export const manifest = backendRoute(async () => {
  const { siteSettings } = getPublicStorefrontData();
  const config = getStorefrontConfig(siteSettings);
  const names = resolveBrandDisplayNames(siteSettings);
  const version = computeBrandAssetVersion(siteSettings);
  const description = (siteSettings.taglineBn ?? '').trim() || config.seoDescriptionBn || names.fullName;
  return ApiResponse.json({
    id: '/',
    name: names.fullName,
    short_name: names.shortName,
    description,
    lang: 'bn-BD',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    display_override: ['standalone', 'minimal-ui'],
    orientation: 'any',
    prefer_related_applications: false,
    background_color: '#FDFCF8',
    theme_color: config.accentColor,
    icons: [
      {
        src: buildBrandIconUrl({ size: 192, version }),
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: buildBrandIconUrl({ size: 512, version }),
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: buildBrandIconUrl({ size: 512, maskable: true, version }),
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  }, { headers: { 'content-type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'no-store' } });
});

export const sitemap = backendRoute(async (request: ApiRequest) => {
  const base = process.env.APP_URL?.trim() || new URL(request.url).origin;
  const escape = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const entries = buildStorefrontSitemapEntries(base);
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.map(e => `<url><loc>${escape(e.url)}</loc></url>`).join('')}</urlset>`, { headers: { 'content-type': 'application/xml; charset=utf-8' } });
});

export async function robots(request: ApiRequest) {
  const base = process.env.APP_URL?.trim() || new URL(request.url).origin;
  return new Response(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /vendor\nDisallow: /api/\nDisallow: /account\nDisallow: /checkout\nDisallow: /order-tracking/\nSitemap: ${base}/sitemap.xml\n`, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
}
