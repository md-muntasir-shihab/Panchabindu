/**
 * Analytics ingestion endpoint — POST /api/analytics/ingest
 *
 * One receiving gate for all first-party events. Analytics must never break or slow the
 * shop, so the handler always answers 204 and swallows every internal failure.
 *
 * Persistence: `appendAnalyticsEvents()` writes into the erp-phase6 runtime document and
 * therefore needs an active runtime transaction. The handler is wrapped in `backendRoute`
 * for exactly that reason — calling it outside a transaction throws
 * DATABASE_TRANSACTION_REQUIRED and the event is lost.
 *
 * Server-side rules (mirrored in docs/lean/tracking-plan.md §6):
 *   - JSON only, ≤ 32 KB body, ≤ 20 events per batch, ≤ 10 batches/min/IP
 *   - per-event allowlist; unknown properties are dropped, strings capped
 *   - no prices or amounts are accepted from the browser (money comes from orders)
 *   - staff routes (/admin, /vendor) are rejected as defense in depth
 *   - an explicit Accept is required: the client mirrors the consent choice into a
 *     first-party cookie, and the server refuses events without it. A choice cannot be
 *     bypassed by posting directly to this endpoint.
 */
import { backendRoute } from '@/src/lib/db/backend-route';
import { ApiRequest } from '@/src/lib/http';
import {
  appendAnalyticsEvents,
  type AnalyticsEventRecord,
} from '@/src/lib/analytics/analytics-repository';
import { hasAnalyticsConsent, linkedCustomerIdForVisitor } from '@/src/lib/analytics/analytics-link';
import { getClientIpFromRequest } from '@/src/lib/security/crypto-session';

const MAX_BODY_BYTES = 32_768;
const MAX_BATCH_EVENTS = 20;
const MAX_CLOCK_SKEW_MS = 10 * 60_000;
const MAX_BATCHES_PER_MINUTE = 10;
const MAX_DWELL_MS = 3_600_000;

const ID_RE = /^[0-9a-fA-F-]{8,64}$/;
const EVENT_TYPE_RE = /^[a-z0-9_]{2,40}$/;

/** Kill switch — false means the endpoint accepts nothing (still 204). */
function analyticsEnabledServer(): boolean {
  return process.env.ANALYTICS_ENABLED_SERVER !== 'false';
}

// In-memory per-instance bucket: bounded, and a serverless cold start only resets it.
const rateBuckets = new Map<string, { count: number; windowStart: number }>();

function rateLimitExceeded(ip: string): boolean {
  const now = Date.now();
  const entry = rateBuckets.get(ip);
  if (!entry || now - entry.windowStart > 60_000) {
    if (rateBuckets.size > 500) rateBuckets.clear();
    rateBuckets.set(ip, { count: 1, windowStart: now });
    return false;
  }
  entry.count += 1;
  return entry.count > MAX_BATCHES_PER_MINUTE;
}

function cap(raw: unknown, max: number): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const value = raw.trim().slice(0, max);
  return value.length > 0 ? value : undefined;
}

function boundedInt(raw: unknown, min: number, max: number): number | undefined {
  const value = Number(raw);
  if (!Number.isFinite(value)) return undefined;
  return Math.min(Math.max(Math.round(value), min), max);
}

function sanitizePath(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const withoutQuery = raw.trim().split(/[?#]/, 1)[0] ?? '';
  const value = withoutQuery.slice(0, 120);
  return value.length > 0 ? value : undefined;
}

/**
 * Maps one client event onto the canonical stored record. Property names are translated
 * here exactly once: the browser sends `event_uuid` / `active_dwell_ms` / `scroll_pct` /
 * `message` / `stack_top`, the document stores `euid` / `dwell_ms` / `scroll` / `msg` / `stack`.
 */
function sanitizeEvent(
  raw: unknown,
  envelope: { vid: string; sid: string },
  now: number,
  customerId: string | null,
): AnalyticsEventRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const event = raw as Record<string, unknown>;

  const type = cap(event.type, 40);
  if (!type || !EVENT_TYPE_RE.test(type)) return null;

  const ts = Number(event.ts);
  if (!Number.isFinite(ts) || Math.abs(ts - now) > MAX_CLOCK_SKEW_MS) return null;

  const euid = cap(event.event_uuid, 64);
  if (!euid || !ID_RE.test(euid)) return null;

  const clsRaw =
    typeof event.cls_x1000 === 'number'
      ? event.cls_x1000
      : typeof event.cls === 'number' && Number.isFinite(event.cls)
      ? Math.round(event.cls * 1000)
      : undefined;

  return {
    ts: Math.round(ts),
    euid,
    type,
    vid: envelope.vid,
    sid: envelope.sid,
    path: sanitizePath(event.path),
    product_id: cap(event.product_id, 60),
    dwell_ms: boundedInt(event.active_dwell_ms, 0, MAX_DWELL_MS),
    scroll: boundedInt(event.scroll_pct, 0, 100),
    device: cap(event.device, 20),
    ref: cap(event.ref, 60),
    utm_source: cap(event.utm_source, 60),
    utm_medium: cap(event.utm_medium, 40),
    utm_campaign: cap(event.utm_campaign, 60),
    msg: cap(event.message, 200),
    stack: cap(event.stack_top, 200),
    lcp_ms: boundedInt(event.lcp_ms ?? event.lcp, 0, 60_000),
    inp_ms: boundedInt(event.inp_ms ?? event.inp, 0, 60_000),
    cls_x1000: boundedInt(clsRaw, 0, 10_000),
    http_status: boundedInt(event.http_status ?? event.status, 100, 599),
    latency_ms: boundedInt(event.latency_ms ?? event.ms, 0, 120_000),
    new_visitor: typeof event.new_visitor === 'boolean' ? event.new_visitor : undefined,
    customer_id: customerId ?? undefined,
  };
}

async function ingest(request: ApiRequest): Promise<void> {
  if (!analyticsEnabledServer()) return;
  // Privacy gate: no Accept, no storage. Also covered by the kill switch above.
  if (!hasAnalyticsConsent(request)) return;

  const referer = request.headers.get('referer') ?? '';
  if (referer.includes('/admin') || referer.includes('/vendor')) return;

  const ip = getClientIpFromRequest(request);
  if (rateLimitExceeded(ip)) return;

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return;
  }
  if (!rawBody || rawBody.length > MAX_BODY_BYTES) return;

  let body: { v?: unknown; vid?: unknown; sid?: unknown; events?: unknown };
  try {
    body = JSON.parse(rawBody) as typeof body;
  } catch {
    return;
  }
  if (!body || body.v !== 1 || !Array.isArray(body.events)) return;
  if (body.events.length === 0 || body.events.length > MAX_BATCH_EVENTS) return;

  const vid = cap(body.vid, 64);
  const sid = cap(body.sid, 64);
  if (!vid || !sid || !ID_RE.test(vid) || !ID_RE.test(sid)) return;

  // Consent was verified above, so a visitor linked at sign-in may be attributed now.
  const linkedCustomerId = linkedCustomerIdForVisitor(vid);
  const now = Date.now();
  const seen = new Set<string>();
  const events: AnalyticsEventRecord[] = [];
  for (const raw of body.events) {
    const event = sanitizeEvent(raw, { vid, sid }, now, linkedCustomerId);
    if (!event || seen.has(event.euid)) continue;
    seen.add(event.euid);
    events.push(event);
  }
  if (events.length === 0) return;
  // Stored inside the request's runtime transaction; a failure is swallowed above.
  appendAnalyticsEvents(events);
}

export const POST = backendRoute(async (request: ApiRequest) => {
  try {
    await ingest(request);
  } catch {
    /* analytics must never surface an error to the shop */
  }
  return new Response(null, { status: 204 });
});
