'use client';

import { useLocaleStoreBase } from '@/store/use-locale-store';
import { trackApiFailure } from '@/lib/analytics/tracker';
import { localizeMessages } from './ui-text';

function extractMonitoredApiPath(input: RequestInfo | URL): string {
  try {
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
        ? input.href
        : input.url;
    const parsed = new URL(rawUrl, window.location.origin);
    if (parsed.origin !== window.location.origin) return '';
    const pathname = parsed.pathname;
    if (
      pathname.startsWith('/api/') &&
      !pathname.startsWith('/api/analytics/') &&
      !pathname.startsWith('/api/admin/')
    ) {
      return pathname;
    }
    return '';
  } catch {
    return '';
  }
}

export async function localizedFetch(input: RequestInfo | URL, init?: RequestInit, area: 'admin' | 'storefront' = 'storefront'): Promise<Response> {
  const locale = area === 'admin' ? useLocaleStoreBase.getState().adminLocale : useLocaleStoreBase.getState().locale;
  const headers = new Headers(input instanceof Request ? input.headers : undefined);
  new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
  headers.set('Accept-Language', locale === 'bn' ? 'bn-BD' : 'en-BD');

  const apiPath = area === 'storefront' ? extractMonitoredApiPath(input) : '';
  const startedAt = apiPath ? Date.now() : 0;

  let response: Response;
  try {
    response = await globalThis.fetch(input, { ...init, headers });
  } catch (err) {
    if (apiPath && !(err instanceof DOMException && err.name === 'AbortError')) {
      const msg = err instanceof Error ? err.message : 'Network request failed';
      trackApiFailure(apiPath, 0, Date.now() - startedAt, msg);
    }
    throw err;
  }

  if (apiPath && response.status >= 500) {
    trackApiFailure(apiPath, response.status, Date.now() - startedAt, `HTTP ${response.status} ${apiPath}`);
  }

  const originalJson = response.json.bind(response);
  response.json = async () => localizeMessages(await originalJson(), locale);
  return response;
}
