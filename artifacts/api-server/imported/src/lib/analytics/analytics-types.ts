/**
 * Shared shapes for the lean first-party analytics layer.
 *
 * These types used to live inside `analytics-repository.ts`, `analytics-maintenance.ts` and
 * `analytics-link.ts`. They were pulled out here so the three modules (and the phase6 store
 * document) can reference them without circular imports.
 */

/** The cookie records a positive choice only, so a decline can never reach the storage layer. */
export type AnalyticsConsentChoice = 'accept' | 'choose';

export interface AnalyticsEventRecord {
  /** epoch ms, server-normalized */
  ts: number;
  /** client-generated uuid for dedup; not a stable identity */
  euid: string;
  type: string;
  vid?: string;
  sid?: string;
  path?: string;
  product_id?: string;
  dwell_ms?: number;
  scroll?: number;
  device?: string;
  ref?: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  msg?: string;
  stack?: string;
  /** Core Web Vitals (rounded integers; cls_x1000 stores CLS * 1000). */
  lcp_ms?: number;
  inp_ms?: number;
  cls_x1000?: number;
  /** API failure diagnostics (status code and round-trip latency in ms). */
  http_status?: number;
  latency_ms?: number;
  /** Set only when a consented visitor is linked to a signed-in customer. */
  customer_id?: string;
  new_visitor?: boolean;
}

export interface AnalyticsDailyRow {
  /** YYYY-MM-DD in Asia/Dhaka */
  day: string;
  views: number;
  sessions: number;
  addToCarts: number;
  productViews: number;
  dwellMs: number;
  errors: number;
}

export interface AnalyticsVisitorLink {
  customerId: string;
  linkedAt: string;
}

export interface AnalyticsConsentRecord {
  choice: AnalyticsConsentChoice;
  version: number;
  recordedAt: string;
}
