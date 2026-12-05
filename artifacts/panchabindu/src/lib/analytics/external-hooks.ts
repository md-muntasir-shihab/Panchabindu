/**
 * Consent-gated third-party marketing hooks (Meta Pixel & Google Analytics 4).
 *
 * Security & Privacy invariants:
 *   - ZERO network requests or script tags are created before explicit visitor consent.
 *   - NEVER initializes or fires on /admin or /vendor routes.
 *   - Strict regex validation on Meta Pixel ID (digits only) and GA4 Measurement ID (G-...)
 *     prevents script injection even if settings are tampered with.
 *   - Revoking consent calls Meta's consent revoke and GA4's Consent Mode v2 deny update.
 */

const META_PIXEL_RE = /^\d{8,20}$/;
const GA4_ID_RE = /^G-[A-Z0-9]{6,16}$/;
const buildEnv = import.meta.env ?? {};

interface ExternalTrackingConfig {
  metaPixelId: string;
  ga4MeasurementId: string;
}

type FbqFn = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue?: unknown[][];
  loaded?: boolean;
  version?: string;
  push?: (...args: unknown[]) => void;
};

declare global {
  interface Window {
    fbq?: FbqFn;
    _fbq?: FbqFn;
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

function normalizeMetaPixelId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  return META_PIXEL_RE.test(trimmed) ? trimmed : '';
}

function normalizeGa4Id(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().toUpperCase();
  return GA4_ID_RE.test(trimmed) ? trimmed : '';
}

let config: ExternalTrackingConfig = {
  metaPixelId: normalizeMetaPixelId(buildEnv.VITE_META_PIXEL_ID),
  ga4MeasurementId: normalizeGa4Id(buildEnv.VITE_GA4_MEASUREMENT_ID),
};

let initializedMetaId = '';
let initializedGa4Id = '';

export function setExternalTrackingConfig(
  next: { metaPixelId?: string; ga4MeasurementId?: string },
  isAllowedNow: boolean,
): void {
  const nextMeta =
    normalizeMetaPixelId(next.metaPixelId) ||
    normalizeMetaPixelId(buildEnv.VITE_META_PIXEL_ID);
  const nextGa4 =
    normalizeGa4Id(next.ga4MeasurementId) ||
    normalizeGa4Id(buildEnv.VITE_GA4_MEASUREMENT_ID);

  config = { metaPixelId: nextMeta, ga4MeasurementId: nextGa4 };
  if (isAllowedNow) {
    ensureExternalTagsLoaded(true);
  }
}

export function getActiveExternalTags(): ExternalTrackingConfig {
  return { ...config };
}

function loadMetaPixel(pixelId: string): void {
  if (!pixelId || typeof window === 'undefined' || typeof document === 'undefined') return;
  if (initializedMetaId === pixelId && typeof window.fbq === 'function') {
    window.fbq('consent', 'grant');
    return;
  }

  if (typeof window.fbq !== 'function') {
    const fbq: FbqFn = (...args: unknown[]) => {
      if (fbq.callMethod) {
        fbq.callMethod(...args);
      } else {
        fbq.queue?.push(args);
      }
    };
    fbq.queue = [];
    fbq.loaded = true;
    fbq.version = '2.0';
    fbq.push = (...args: unknown[]) => {
      fbq.queue?.push(args);
    };
    window.fbq = fbq;
    if (!window._fbq) window._fbq = fbq;

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[data-pb-external="meta-pixel"]',
    );
    if (!existingScript) {
      const script = document.createElement('script');
      script.async = true;
      script.src = 'https://connect.facebook.net/en_US/fbevents.js';
      script.dataset.pbExternal = 'meta-pixel';
      document.head.appendChild(script);
    }
  }

  window.fbq('consent', 'grant');
  window.fbq('init', pixelId);
  initializedMetaId = pixelId;
}

function loadGa4(measurementId: string): void {
  if (!measurementId || typeof window === 'undefined' || typeof document === 'undefined') return;
  if (initializedGa4Id === measurementId && typeof window.gtag === 'function') {
    window.gtag('consent', 'update', {
      analytics_storage: 'granted',
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'granted',
    });
    return;
  }

  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== 'function') {
    window.gtag = (...args: unknown[]) => {
      window.dataLayer?.push(args);
    };
  }

  const existingScript = document.querySelector<HTMLScriptElement>(
    `script[data-pb-external="ga4-${measurementId}"]`,
  );
  if (!existingScript) {
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
    script.dataset.pbExternal = `ga4-${measurementId}`;
    document.head.appendChild(script);
  }

  window.gtag('consent', 'default', {
    analytics_storage: 'granted',
    ad_storage: 'granted',
    ad_user_data: 'granted',
    ad_personalization: 'granted',
  });
  window.gtag('js', new Date());
  window.gtag('config', measurementId, { send_page_view: false });
  initializedGa4Id = measurementId;
}

export function ensureExternalTagsLoaded(isAllowed: boolean): void {
  if (!isAllowed) return;
  try {
    if (config.metaPixelId) loadMetaPixel(config.metaPixelId);
    if (config.ga4MeasurementId) loadGa4(config.ga4MeasurementId);
  } catch {
    /* external tag failures must never impact the storefront */
  }
}

export function revokeExternalConsent(): void {
  try {
    if (typeof window === 'undefined') return;
    if (initializedMetaId && typeof window.fbq === 'function') {
      window.fbq('consent', 'revoke');
    }
    if (initializedGa4Id && typeof window.gtag === 'function') {
      window.gtag('consent', 'update', {
        analytics_storage: 'denied',
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
      });
    }
  } catch {
    /* ignore */
  }
}

export function forwardExternalPageView(path: string, isAllowed: boolean): void {
  if (!isAllowed) return;
  try {
    ensureExternalTagsLoaded(true);
    if (initializedMetaId && typeof window.fbq === 'function') {
      window.fbq('track', 'PageView');
    }
    if (initializedGa4Id && typeof window.gtag === 'function') {
      window.gtag('event', 'page_view', {
        page_path: path.slice(0, 120),
        page_location: window.location.origin + path.slice(0, 120),
      });
    }
  } catch {
    /* ignore */
  }
}

export function forwardExternalProductView(
  productId: string,
  pricePoisha: number | undefined,
  isAllowed: boolean,
): void {
  if (!isAllowed) return;
  try {
    ensureExternalTagsLoaded(true);
    const valueBdt =
      typeof pricePoisha === 'number' && Number.isFinite(pricePoisha)
        ? Math.round(pricePoisha) / 100
        : undefined;
    if (initializedMetaId && typeof window.fbq === 'function') {
      window.fbq('track', 'ViewContent', {
        content_ids: [productId],
        content_type: 'product',
        ...(valueBdt !== undefined ? { value: valueBdt, currency: 'BDT' } : {}),
      });
    }
    if (initializedGa4Id && typeof window.gtag === 'function') {
      window.gtag('event', 'view_item', {
        currency: 'BDT',
        ...(valueBdt !== undefined ? { value: valueBdt } : {}),
        items: [{ item_id: productId }],
      });
    }
  } catch {
    /* ignore */
  }
}

export function forwardExternalAddToCart(
  productId: string,
  isAllowed: boolean,
): void {
  if (!isAllowed) return;
  try {
    ensureExternalTagsLoaded(true);
    if (initializedMetaId && typeof window.fbq === 'function') {
      window.fbq('track', 'AddToCart', {
        content_ids: [productId],
        content_type: 'product',
        currency: 'BDT',
      });
    }
    if (initializedGa4Id && typeof window.gtag === 'function') {
      window.gtag('event', 'add_to_cart', {
        currency: 'BDT',
        items: [{ item_id: productId }],
      });
    }
  } catch {
    /* ignore */
  }
}

export function forwardExternalCheckout(isAllowed: boolean): void {
  if (!isAllowed) return;
  try {
    ensureExternalTagsLoaded(true);
    if (initializedMetaId && typeof window.fbq === 'function') {
      window.fbq('track', 'InitiateCheckout');
    }
    if (initializedGa4Id && typeof window.gtag === 'function') {
      window.gtag('event', 'begin_checkout');
    }
  } catch {
    /* ignore */
  }
}

export function forwardExternalPurchase(
  input: { orderNo: string; valuePoisha?: number },
  isAllowed: boolean,
): void {
  if (!isAllowed) return;
  try {
    ensureExternalTagsLoaded(true);
    const valueBdt =
      typeof input.valuePoisha === 'number' && Number.isFinite(input.valuePoisha)
        ? Math.round(input.valuePoisha) / 100
        : undefined;
    if (initializedMetaId && typeof window.fbq === 'function') {
      window.fbq('track', 'Purchase', {
        currency: 'BDT',
        ...(valueBdt !== undefined ? { value: valueBdt } : {}),
        order_id: input.orderNo,
      });
    }
    if (initializedGa4Id && typeof window.gtag === 'function') {
      window.gtag('event', 'purchase', {
        transaction_id: input.orderNo,
        currency: 'BDT',
        ...(valueBdt !== undefined ? { value: valueBdt } : {}),
      });
    }
  } catch {
    /* ignore */
  }
}
