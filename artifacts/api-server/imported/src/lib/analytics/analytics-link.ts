/**
 * Consented visitor → customer linkage for first-party analytics.
 *
 * Why this exists: a visitor browses anonymously under a random `vid`, then signs in. The
 * events already stored under that `vid` belong to that person, but only if they accepted
 * analytics. Linking must therefore be:
 *   - consent-gated: no `pb_analytics_consent=1` cookie on the request → no link is written
 *     and no stored event is touched (the caller checks `hasAnalyticsConsent` first),
 *   - idempotent: running it twice changes nothing the second time,
 *   - non-stealing: a `vid` already linked to a different customer is never re-linked.
 *
 * Storage stays inside the erp-phase6 runtime document as additive optional keys
 * (`analyticsVisitorLinks`, `analyticsConsentRecords`). The document validator only checks
 * the keys it knows about, so older stores keep loading.
 */
import { readPhase6Store, writePhase6Store } from '../admin/phase6-service';
import { readErpState } from '../db/repository';
import { findCustomerIdsByPhone } from '../security/crypto-session';
import type { AnalyticsEventRecord } from './analytics-repository';
import { normalizeBdPhone } from '../validators';

/** Must match CONSENT_COOKIE in artifacts/panchabindu/src/lib/analytics/tracker.ts. */
export const CONSENT_COOKIE = 'pb_analytics_consent';
const CONSENT_VERSION = 1;
const VID_RE = /^[0-9a-fA-F-]{8,64}$/;

/** The cookie records a positive choice only, so a decline can never reach the storage layer. */
export type AnalyticsConsentChoice = 'accept' | 'choose';

export interface AnalyticsVisitorLink {
  customerId: string;
  linkedAt: string;
}

export interface AnalyticsConsentRecord {
  choice: AnalyticsConsentChoice;
  version: number;
  recordedAt: string;
}

/** True only for an explicit positive choice mirrored into the first-party cookie. */
export function hasAnalyticsConsent(request: { headers: { get(name: string): string | null } }): boolean {
  const cookie = request.headers.get('cookie');
  if (!cookie) return false;
  for (const part of cookie.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === CONSENT_COOKIE) {
      return decodeURIComponent(part.slice(index + 1).trim()) === '1';
    }
  }
  return false;
}

/** Accepts only a well-formed visitor id; anything else is treated as "no visitor". */
function parseVisitorId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  return value.length <= 64 && VID_RE.test(value) ? value : null;
}

export function linkedCustomerIdForVisitor(vid: string | null | undefined): string | null {
  if (!vid) return null;
  const links = readPhase6Store().analyticsVisitorLinks ?? {};
  return links[vid]?.customerId ?? null;
}

/**
 * Attributes every stored event of this visitor to the customer and remembers the link so
 * later events are attributed on ingestion. Returns how many events were (re)attributed;
 * a second call on unchanged data returns 0.
 */
export function linkVisitorToCustomer(input: {
  customerId: string;
  vid: string;
  choice: AnalyticsConsentChoice;
}): { linked: boolean; reason?: 'VID_LINKED_TO_ANOTHER_CUSTOMER'; attributed: number; alreadyLinked: boolean } {
  const vid = parseVisitorId(input.vid);
  if (!vid) return { linked: false, attributed: 0, alreadyLinked: false };

  const store = readPhase6Store();
  const links: Record<string, AnalyticsVisitorLink> = { ...(store.analyticsVisitorLinks ?? {}) };
  const existing = links[vid];
  if (existing && existing.customerId !== input.customerId) {
    return { linked: false, reason: 'VID_LINKED_TO_ANOTHER_CUSTOMER', attributed: 0, alreadyLinked: true };
  }

  const nowIso = new Date().toISOString();
  if (!existing) links[vid] = { customerId: input.customerId, linkedAt: nowIso };

  let attributed = 0;
  const events: AnalyticsEventRecord[] = (store.analyticsEvents ?? []).map((event) => {
    if (event.vid !== vid || event.customer_id === input.customerId) return event;
    attributed += 1;
    return { ...event, customer_id: input.customerId };
  });

  const consentRecords: Record<string, AnalyticsConsentRecord> = {
    ...(store.analyticsConsentRecords ?? {}),
  };
  const unchangedConsent = consentRecords[input.customerId]?.choice === input.choice;
  consentRecords[input.customerId] = {
    choice: input.choice,
    version: CONSENT_VERSION,
    recordedAt: consentRecords[input.customerId]?.recordedAt ?? nowIso,
  };

  // Nothing new to learn: skip the write so a repeated sign-in never dirties the document.
  if (existing && attributed === 0 && unchangedConsent) {
    return { linked: true, attributed: 0, alreadyLinked: true };
  }

  writePhase6Store({
    ...store,
    analyticsVisitorLinks: links,
    analyticsEvents: events,
    analyticsConsentRecords: consentRecords,
  });
  return { linked: true, attributed, alreadyLinked: Boolean(existing) };
}

/**
 * Sign-in entry point. The consent cookie decides whether anything is recorded at all; the
 * browser's own choice only *labels* the record, because the cookie carries one value for both
 * positive options. A declined visitor has no cookie (the tracker deletes it), and any other
 * value is treated as no consent — so decline and garbage can never be recorded as accepted.
 */
export function linkVisitorOnSignIn(
  request: { headers: { get(name: string): string | null } },
  input: { customerId: string; vid: unknown; choice?: AnalyticsConsentChoice }
): { linked: boolean; attributed: number } {
  if (!hasAnalyticsConsent(request)) return { linked: false, attributed: 0 };
  const vid = parseVisitorId(input.vid);
  if (!vid) return { linked: false, attributed: 0 };
  const result = linkVisitorToCustomer({
    customerId: input.customerId,
    vid,
    choice: input.choice ?? 'accept',
  });
  return { linked: result.linked, attributed: result.attributed };
}

/** Every customer id we can prove belongs to this CRM phone key. */
export function customerIdsForPhoneKey(phoneKey: string): string[] {
  const state = readErpState();
  const ids = new Set<string>();
  for (const order of state.orders) {
    if (!order.customerId) continue;
    if ((normalizeBdPhone(order.customerPhone) ?? order.customerPhone) === phoneKey) {
      ids.add(order.customerId);
    }
  }
  for (const [customerId, profile] of Object.entries(state.customerProfiles ?? {})) {
    if (normalizeBdPhone(profile.phone) === phoneKey) ids.add(customerId);
  }
  // Signed-in accounts created before their first order carry no order.customerId.
  for (const customerId of findCustomerIdsByPhone(phoneKey)) ids.add(customerId);
  return [...ids];
}

export interface CustomerActivityEntry {
  ts: number;
  type: string;
  path: string | null;
  productId: string | null;
  dwellSeconds: number | null;
  scrollPct: number | null;
}

/** Linked activity for the given customers, newest first. No PII is stored in these events. */
export function activityForCustomerIds(
  customerIds: string[],
  options: { sinceMs?: number; limit?: number } = {}
): CustomerActivityEntry[] {
  if (customerIds.length === 0) return [];
  const wanted = new Set(customerIds);
  const since = options.sinceMs ?? 0;
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  return (readPhase6Store().analyticsEvents ?? [])
    .filter((event) => event.customer_id && wanted.has(event.customer_id) && event.ts >= since)
    .sort((a, b) => b.ts - a.ts)
    .slice(0, limit)
    .map((event) => ({
      ts: event.ts,
      type: event.type,
      path: event.path ?? null,
      productId: event.product_id ?? null,
      dwellSeconds: typeof event.dwell_ms === 'number' ? Math.round(event.dwell_ms / 1000) : null,
      scrollPct: typeof event.scroll === 'number' ? event.scroll : null,
    }));
}

export function consentRecordForCustomer(customerId: string): AnalyticsConsentRecord | null {
  return readPhase6Store().analyticsConsentRecords?.[customerId] ?? null;
}

/**
 * Erasure support: unlink every event of these customers and drop their visitor links and
 * consent record. Aggregate counts survive (no PII lives in the event records anyway).
 */
export function scrubAnalyticsForCustomerIds(customerIds: string[]): {
  eventsUnlinked: number;
  linksRemoved: number;
  consentRecordsRemoved: number;
} {
  if (customerIds.length === 0) return { eventsUnlinked: 0, linksRemoved: 0, consentRecordsRemoved: 0 };
  const store = readPhase6Store();
  const wanted = new Set(customerIds);

  let eventsUnlinked = 0;
  const events: AnalyticsEventRecord[] = (store.analyticsEvents ?? []).map((event) => {
    if (!event.customer_id || !wanted.has(event.customer_id)) return event;
    eventsUnlinked += 1;
    const { customer_id: _customerId, ...rest } = event;
    return rest;
  });

  const links: Record<string, AnalyticsVisitorLink> = {};
  let linksRemoved = 0;
  for (const [vid, link] of Object.entries(store.analyticsVisitorLinks ?? {})) {
    if (wanted.has(link.customerId)) linksRemoved += 1;
    else links[vid] = link;
  }

  const consentRecords: Record<string, AnalyticsConsentRecord> = {};
  let consentRecordsRemoved = 0;
  for (const [customerId, record] of Object.entries(store.analyticsConsentRecords ?? {})) {
    if (wanted.has(customerId)) consentRecordsRemoved += 1;
    else consentRecords[customerId] = record;
  }

  if (eventsUnlinked === 0 && linksRemoved === 0 && consentRecordsRemoved === 0) {
    return { eventsUnlinked: 0, linksRemoved: 0, consentRecordsRemoved: 0 };
  }

  writePhase6Store({
    ...store,
    analyticsEvents: events,
    analyticsVisitorLinks: links,
    analyticsConsentRecords: consentRecords,
  });
  return { eventsUnlinked, linksRemoved, consentRecordsRemoved };
}
