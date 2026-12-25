import type { CourierProvider } from '@/src/types/database.types';

/**
 * Client-safe Live Courier Tracking URL Generator.
 * Rule A2 #4: Valid official tracking URLs only for Bangladeshi couriers.
 */
export function getLiveCourierTrackingUrl(
  provider: CourierProvider | string,
  trackingCode?: string | null,
  consignmentId?: string | null,
  orderNo?: string,
  trackingUrlTemplate?: string | null
): string {
  const code = (trackingCode ?? '').trim();
  const cns = (consignmentId ?? '').trim();
  const effectiveCode = code || cns;

  if (trackingUrlTemplate && effectiveCode) {
    const rendered = trackingUrlTemplate
      .replace(/\{tracking_code\}/g, encodeURIComponent(effectiveCode))
      .replace(/\{tracking\}/g, encodeURIComponent(effectiveCode))
      .replace(/\{consignment_id\}/g, encodeURIComponent(cns || effectiveCode));
    try {
      const parsed = new URL(rendered);
      if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && !parsed.username && !parsed.password) {
        return parsed.toString();
      }
    } catch {
      // fall through to built-in URLs
    }
  }

  if (provider === 'steadfast' && code) {
    return `https://steadfast.com.bd/t/${encodeURIComponent(code)}`;
  }
  if (provider === 'pathao' && (cns || code)) {
    return `https://pathao.com/courier/tracking/?consignment_id=${encodeURIComponent(cns || code)}`;
  }
  if (provider === 'redx' && effectiveCode) {
    return `https://redx.com.bd/track?trackingId=${encodeURIComponent(effectiveCode)}`;
  }
  if (provider === 'carrybee' && effectiveCode) {
    return `https://carrybee.com/track/${encodeURIComponent(effectiveCode)}`;
  }
  if (provider === 'paperfly' && effectiveCode) {
    return `https://go.paperfly.com.bd/track/order/${encodeURIComponent(effectiveCode)}`;
  }
  if (provider === 'ecourier' && effectiveCode) {
    return `https://ecourier.com.bd/tracking/?tracking_no=${encodeURIComponent(effectiveCode)}`;
  }
  if (provider === 'bd_post' && code) {
    return `https://bdpost.gov.bd/tracking/${encodeURIComponent(code)}`;
  }
  if (provider === 'sundarban' && effectiveCode) {
    return `https://tracking.sundarbancourierltd.com/?cn=${encodeURIComponent(effectiveCode)}`;
  }
  return orderNo
    ? `https://bongoconsign.bd/order-tracking/${encodeURIComponent(orderNo)}`
    : 'https://bongoconsign.bd/order-tracking';
}
