import { createHash, randomUUID } from 'node:crypto';
import { ownerEvents, type OwnerEvent, type OwnerNotificationSettings, type DeliveryState } from '../../../../../../lib/owner-notification-contract.mjs';

export const notificationDocument = 'erp-phase4c-store.json';
const dayMs = 86_400_000;
const retention = 30 * dayMs;
const canPrune = (s: DeliveryState) => s !== 'queued' && s !== 'sending';
export interface OwnerSignal { id: string; event: OwnerEvent | 'test'; at: string; ref?: string; detail?: string; inbox: boolean; }
export interface OwnerDevice { id: string; label: string; userId: string; secret: string; keyId: string; createdAt: string; }
export interface OwnerDelivery {
  id: string; signalId: string; event: OwnerEvent | 'test'; channel: 'push' | 'email'; target: string; from?: string;
  at: string; status: DeliveryState; attempts: number; nextAt: number; claim?: string; providerId?: string; firstAttemptAt?: number;
  code?: string; retryable?: boolean; providerAt?: number; providerEventIds?: string[];
  primaryProvider?: 'resend' | 'brevo';
  providerUsed?: 'resend' | 'brevo' | null;
  fallbackUsed?: boolean;
  primaryFailedReason?: string | null;
  attemptTraces?: import('./email-router').EmailAttemptTrace[];
  testProvider?: 'auto' | 'resend' | 'brevo';
}
export interface OwnerNotificationStore {
  version: 1;
  settings: OwnerNotificationSettings;
  devices: OwnerDevice[];
  signals: OwnerSignal[];
  deliveries: OwnerDelivery[];
  reads: Record<string, Record<string, boolean>>;
  lastRunAt?: string;
  lastManualRunAt?: number;
  reportKeys?: Partial<Record<'daily_report' | 'weekly_report', string>>;
  incidents?: Record<string, boolean>;
  financialCheckedAt?: number;
}
export const eventNames = Object.keys(ownerEvents) as OwnerEvent[];
export const digest = (s: string) => createHash('sha256').update(s).digest('base64url');
export function defaultOwnerNotificationSettings(legacy: { enabled: boolean; adminEmail: string; fromEmail: string }): OwnerNotificationSettings {
  return { enabled: true, channels: { inApp: true, push: false, email: legacy.enabled },
    events: Object.fromEntries(eventNames.map(event => [event, true])) as OwnerNotificationSettings['events'],
    ownerEmail: legacy.adminEmail, recipients: [], fromEmail: legacy.fromEmail, reportTime: '08:00' };
}
export function emptyOwnerNotifications(settings: OwnerNotificationSettings): OwnerNotificationStore {
  return { version: 1, settings, devices: [], signals: [], deliveries: [], reads: {} };
}
export const getOwnerState = (doc: object | null | undefined): OwnerNotificationStore | undefined => {
  const value = (doc as { ownerNotifications?: OwnerNotificationStore } | undefined)?.ownerNotifications;
  return value?.version === 1 ? value : undefined;
};
export function pruneOwnerHistory(store: OwnerNotificationStore, now: number): void {
  for (const row of store.deliveries) {
    if (row.status === 'queued' && now - Date.parse(row.at) > dayMs) { row.status = 'cancelled'; row.code = 'expired'; }
  }
  const needed = new Set(store.deliveries.filter(r => !canPrune(r.status)).map(r => r.signalId));
  let recent = 0;
  store.signals = store.signals.filter(row => needed.has(row.id) || (Date.parse(row.at) >= now - retention && recent++ < 750));
  const kept = new Set(store.signals.map(r => r.id));
  store.deliveries = store.deliveries.filter(row => kept.has(row.signalId));
  for (const [user, reads] of Object.entries(store.reads)) {
    for (const id of Object.keys(reads)) if (!kept.has(id)) delete reads[id];
    if (!Object.keys(reads).length) delete store.reads[user];
  }
}
export function enqueueOwnerSignal(store: OwnerNotificationStore, input: { event: OwnerSignal['event']; key?: string; ref?: string; detail?: string; test?: { channel: 'email' | 'push'; target: string; provider?: 'auto' | 'resend' | 'brevo' } }, now = Date.now()): boolean {
  const { settings } = store;
  if (!input.test && (!settings.enabled || input.event === 'test' || !settings.events[input.event])) return false;
  const id = input.key ? digest(`${input.event}:${input.key}`) : randomUUID();
  if (input.key && store.signals.some(row => row.id === id)) return false;
  const sends: Array<{ channel: 'email' | 'push'; target: string; testProvider?: 'auto' | 'resend' | 'brevo' }> = [];
  if (input.test) sends.push({ channel: input.test.channel, target: input.test.target, testProvider: input.test.provider });
  else {
    if (settings.channels.email && settings.fromEmail) for (const target of new Set([settings.ownerEmail, ...settings.recipients].filter(Boolean))) sends.push({ channel: 'email', target });
    if (settings.channels.push) for (const { id: target } of store.devices) sends.push({ channel: 'push', target });
  }
  const inbox = !input.test && settings.channels.inApp;
  if (!inbox && !sends.length) return false;
  const at = new Date(now).toISOString();
  store.signals.unshift({ id, event: input.event, at, ref: input.ref, detail: input.detail, inbox });
  store.deliveries.unshift(...sends.map(send => ({ id: randomUUID(), signalId: id, event: input.event, at, status: 'queued' as const, attempts: 0, nextAt: now, ...send, from: send.channel === 'email' ? settings.fromEmail : undefined })));
  return true;
}

type Row = Record<string, unknown>;
type Docs = Record<string, object | undefined>;
const row = (obj: unknown): Row => obj && typeof obj === 'object' ? obj as Row : {};
const rows = (obj: unknown): Row[] => Array.isArray(obj) ? obj.map(row) : Object.values(row(obj)).map(row);
const str = (r: Row, k: string): string => typeof r[k] === 'string' ? r[k] : '';
const num = (r: Row, k: string): number => typeof r[k] === 'number' ? r[k] : NaN;
const orderRef = (r: Row) => /^ORD-[A-Z0-9-]{3,48}$/i.test(str(r, 'orderNo')) ? str(r, 'orderNo') : undefined;
const erp = 'erp-store.json', phase4b = 'erp-phase4b-store.json', phase5 = 'erp-phase5-courier-notif-store.json', admin = 'erp-admin-store.json';

/** Called only for successful runtime commits; provider calls and validation are never part of this path. */
export function captureOwnerChanges(before: Docs, after: Docs, dirty: ReadonlySet<string>, now = Date.now()): object | undefined {
  const config = after[notificationDocument];
  const original = getOwnerState(config);
  if (!original?.settings.enabled || ![erp, phase4b, phase5, admin, notificationDocument].some(name => dirty.has(name))) return;
  // Seeded documents are not live changes; require a previous persisted domain snapshot.
  const state = structuredClone(original);
  let changed = false;
  const emit = (event: OwnerEvent, key?: string, ref?: string, detail?: string) => { changed = enqueueOwnerSignal(state, { event, key, ref, detail }, now) || changed; };
  const diff = (doc: string, list: string, id: string, visit: (value: Row, previous: Row | undefined) => void) => {
    if (!dirty.has(doc) || !before[doc] || !after[doc]) return;
    if (row(before[doc])[list] === row(after[doc])[list]) return;
    const prior = new Map(rows(row(before[doc])[list]).map(prev => [str(prev, id), prev]));
    for (const value of rows(row(after[doc])[list])) { const key = str(value, id); if (key) visit(value, prior.get(key)); }
  };
  const priorApprovals = new Map(rows(row(before[erp]).manualBkashSubmissions).map(p => [str(p, 'submissionId'), str(p, 'status')]));
  const newlyApproved = new Set(rows(row(after[erp]).manualBkashSubmissions).filter(p => str(p, 'status') === 'approved' && priorApprovals.get(str(p, 'submissionId')) !== 'approved').map(p => str(p, 'orderNo')));
  diff(erp, 'orders', 'id', (o, prev) => {
    const id = str(o, 'id'), ref = orderRef(o), status = str(o, 'status'), pay = str(o, 'paymentStatus');
    if (!prev) emit('new_order', id, ref);
    if (prev && status !== str(prev, 'status')) {
      const event = status === 'cancelled' ? 'order_cancelled' : status === 'return_initiated' ? 'return_requested' : 'order_status';
      const label = ['confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivered', 'returned', 'pending_confirmation'].includes(status) ? status : undefined;
      emit(event, undefined, ref, event === 'order_status' ? label : undefined);
    }
    if ((!prev || pay !== str(prev, 'paymentStatus')) && ['partial_verified', 'paid_verified', 'remitted'].includes(pay)) {
      // Manual review creates its own record in the same transaction. Only use the order fallback when absent.
      const reference = str(o, 'orderNo');
      const review = newlyApproved.has(reference);
      if (pay === 'remitted') emit('payment_received', undefined, ref, 'COD remittance recorded');
      else if (!review) emit('payment_verified', undefined, ref);
    }
  });
  diff(erp, 'manualBkashSubmissions', 'submissionId', (p, prev) => {
    const id = str(p, 'submissionId'), status = str(p, 'status');
    if (!prev) emit('payment_received', id, orderRef(p), 'Payment evidence submitted; not verified');
    if (status !== str(prev ?? {}, 'status')) {
      if (status === 'approved') emit('payment_verified', undefined, orderRef(p));
      if (status === 'rejected') emit('payment_rejected', undefined, orderRef(p));
    }
  });
  diff(erp, 'inquiries', 'id', (i, prev) => { if (str(i, 'priority') === 'high' && str(prev ?? {}, 'priority') !== 'high') emit('important_inquiry'); });
  diff(erp, 'abandonedCarts', 'updatedAt', (c, prev) => {
    if (!prev) {
      const itemsCount = Array.isArray(c.items) ? c.items.length : 0;
      const subtotal = num(c, 'subtotalPoisha');
      const totalLabel = Number.isFinite(subtotal) ? `BDT ${(subtotal / 100).toFixed(0)}` : 'unknown';
      emit('abandoned_cart', digest(`${str(c, 'updatedAt')}:${itemsCount}:${totalLabel}`), undefined, `${itemsCount} item(s) · ${totalLabel}`);
    }
  });
  diff(erp, 'products', 'productId', (p, prev) => {
    if (str(p, 'status') !== 'active') return;
    const classify = (v: Row, product: Row) => num(v, 'stockAvailable') <= 0 ? 'out_of_stock' : num(v, 'stockAvailable') <= num(product, 'lowStockThreshold') ? 'low_stock' : null;
    const variants = new Map(rows(prev?.variants).map(v => [str(v, 'variantId'), v]));
    for (const v of rows(p.variants)) {
      const severity = classify(v, p), previous = variants.get(str(v, 'variantId'));
      const sku = str(v, 'publicSku');
      if (severity && (!previous || str(prev!, 'status') !== 'active' || severity !== classify(previous, prev!))) emit(severity, undefined, /^[A-Z0-9_-]{3,40}$/i.test(sku) ? sku : undefined);
    }
  });
  diff(phase4b, 'vendors', 'vendorId', (v, prev) => { if (str(v, 'status') === 'pending_onboarding' && str(prev ?? {}, 'status') !== 'pending_onboarding') emit('vendor_application'); });
  diff(phase4b, 'vendorRequests', 'requestId', (v, prev) => { if (!prev && str(v, 'kind') === 'onboarding_update') emit('vendor_application'); });
  diff(phase4b, 'payoutRequests', 'payoutId', (p, prev) => {
    const status = str(p, 'status'), id = str(p, 'payoutId');
    if (!prev && status === 'requested') emit('payout_request', id);
    if (status === 'paid' && str(prev ?? {}, 'status') !== 'paid') emit('payout_payment', id);
  });
  diff(phase4b, 'courierRemittanceLedger', 'id', (r, prev) => { if (!prev && r.isShortPaymentFlagged === true && !r.isStandalone) emit('courier_problem', str(r, 'id'), orderRef(r), 'COD shortfall recorded'); });
  diff(phase5, 'shipmentBookings', 'idempotencyKey', (b, prev) => { if (!prev && b.success === false && str(b, 'mode') !== 'SANDBOX_SIMULATION') emit('courier_problem', str(b, 'idempotencyKey'), orderRef(b), 'Courier booking failed'); });
  if (dirty.has(notificationDocument) && row(config).emergencyStopActive === true && row(before[notificationDocument]).emergencyStopActive !== true) emit('security_alert', undefined, undefined, 'Emergency stop activated');
  diff(admin, 'users', 'userId', (u, prev) => { if (prev && str(u, 'lockedUntilIso') !== str(prev, 'lockedUntilIso') && Date.parse(str(u, 'lockedUntilIso')) > now) emit('security_alert'); });
  if (!changed) return;
  pruneOwnerHistory(state, now);
  return { ...config, ownerNotifications: state };
}