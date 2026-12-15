// Admin order-email notifications (Resend).
// Every order status change can reach the owner's inbox; the API key lives in the
// encrypted credential vault, the recipient/sender/events are configured in the admin panel,
// and every attempt is logged (never the key, never a full customer payload dump).

import type { ActorSecurityContext } from '../../types/permissions';
import { readErpState } from '../db/repository';
import { readIntegrationSecret, readPhase4CStore, writePhase4CStore } from '../admin/phase4c-service';
import { appendImmutableAuditLog, readAdminStore, writeAdminStore } from '../admin/admin-store';
import { extractEmailAddress, isEmailAddress, sendResendEmail } from './resend-client';
import { cryptoRandomBase36 } from '../security/secure-id';

export const ORDER_EMAIL_EVENTS = [
  { eventKey: 'ORDER_CONFIRMED', labelBn: 'অর্ডার কনফার্মড', labelEn: 'Order confirmed' },
  { eventKey: 'ORDER_PACKED', labelBn: 'প্যাকিং সম্পন্ন', labelEn: 'Order packed' },
  { eventKey: 'ORDER_SHIPPED', labelBn: 'কুরিয়ারে হস্তান্তর', labelEn: 'Order shipped' },
  { eventKey: 'OUT_FOR_DELIVERY', labelBn: 'ডেলিভারির পথে', labelEn: 'Out for delivery' },
  { eventKey: 'ORDER_DELIVERED', labelBn: 'ডেলিভারি সম্পন্ন', labelEn: 'Order delivered' },
  { eventKey: 'RETURN_INITIATED', labelBn: 'রিটার্ন শুরু / ফেরত', labelEn: 'Return initiated' },
  { eventKey: 'ORDER_CANCELLED', labelBn: 'অর্ডার বাতিল', labelEn: 'Order cancelled' },
] as const;

export type OrderEmailEventKey = (typeof ORDER_EMAIL_EVENTS)[number]['eventKey'];

export interface NotificationEmailSettings {
  enabled: boolean;
  adminEmail: string;
  fromEmail: string;
  events: Record<OrderEmailEventKey, boolean>;
  resendKeyConfigured: boolean;
}

export interface NotificationEmailLogRecord {
  id: string;
  orderNo: string;
  eventKey: OrderEmailEventKey;
  recipientMasked: string;
  subject: string;
  status: 'sent' | 'failed';
  errorEn: string | null;
  createdAt: string;
}

const EVENT_STATUS_MAP: Record<string, OrderEmailEventKey> = {
  confirmed: 'ORDER_CONFIRMED',
  packed: 'ORDER_PACKED',
  shipped: 'ORDER_SHIPPED',
  out_for_delivery: 'OUT_FOR_DELIVERY',
  delivered: 'ORDER_DELIVERED',
  return_initiated: 'RETURN_INITIATED',
  returned: 'RETURN_INITIATED',
  cancelled: 'ORDER_CANCELLED',
};

const EMAIL_LOG_LIMIT = 100;
const TEST_EMAIL_EVENT: OrderEmailEventKey = 'ORDER_CONFIRMED';

export function defaultEventToggles(): Record<OrderEmailEventKey, boolean> {
  return ORDER_EMAIL_EVENTS.reduce(
    (acc, event) => ({ ...acc, [event.eventKey]: true }),
    {} as Record<OrderEmailEventKey, boolean>
  );
}

function maskEmailForLog(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  return `${local.slice(0, 2)}***@${domain}`;
}

function resolveEventToggles(saved?: Record<string, boolean>): Record<OrderEmailEventKey, boolean> {
  const events = defaultEventToggles();
  for (const event of ORDER_EMAIL_EVENTS) {
    const value = saved?.[event.eventKey];
    if (typeof value === 'boolean') events[event.eventKey] = value;
  }
  return events;
}

/**
 * Applies a partial toggle patch on top of the stored toggles.
 * Keys the caller omits keep their stored value (the defaults when nothing is stored
 * yet), so a save that only changes the sender cannot re-enable muted events.
 */
function mergeEventToggles(
  stored: Record<string, boolean> | undefined,
  patch: Partial<Record<OrderEmailEventKey, boolean>> | undefined
): Record<OrderEmailEventKey, boolean> {
  const events = resolveEventToggles(stored);
  for (const event of ORDER_EMAIL_EVENTS) {
    const value = patch?.[event.eventKey];
    if (typeof value === 'boolean') events[event.eventKey] = value;
  }
  return events;
}

export function getNotificationEmailSettings(): NotificationEmailSettings {
  const saved = readPhase4CStore().notificationEmailSettings;
  const siteSettings = readErpState().siteSettings;
  return {
    enabled: saved?.enabled === true,
    adminEmail: (saved?.adminEmail ?? siteSettings.supportEmail ?? '').trim(),
    fromEmail: (saved?.fromEmail ?? '').trim(),
    events: resolveEventToggles(saved?.events),
    resendKeyConfigured: Boolean(readIntegrationSecret('RESEND_API_KEY')),
  };
}

export function getRecentNotificationEmailLogs(limit = 8): NotificationEmailLogRecord[] {
  const logs = readPhase4CStore().notificationEmailLog ?? [];
  return logs.slice(0, Math.max(0, limit)).map((entry) => ({
    ...entry,
    eventKey: (isOrderEmailEventKey(entry.eventKey) ? entry.eventKey : 'ORDER_CONFIRMED') as OrderEmailEventKey,
    status: entry.status === 'sent' ? 'sent' : 'failed',
  }));
}

function isOrderEmailEventKey(value: string): value is OrderEmailEventKey {
  return ORDER_EMAIL_EVENTS.some((event) => event.eventKey === value);
}

function recordEmailLog(entry: Omit<NotificationEmailLogRecord, 'id' | 'createdAt'>): void {
  const store = readPhase4CStore();
  const log = store.notificationEmailLog ?? [];
  log.unshift({
    ...entry,
    id: `nmail-${Date.now()}-${cryptoRandomBase36(4)}`,
    createdAt: new Date().toISOString(),
  });
  store.notificationEmailLog = log.slice(0, EMAIL_LOG_LIMIT);
  writePhase4CStore(store);
}

export function updateNotificationEmailSettings(
  ctx: ActorSecurityContext,
  input: {
    enabled: boolean;
    adminEmail: string;
    fromEmail: string;
    events?: Partial<Record<OrderEmailEventKey, boolean>>;
  }
): { success: boolean; errorBn?: string; settings: NotificationEmailSettings } {
  if (ctx.roleSlug !== 'super_admin') {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন ইমেইল নোটিফিকেশন সেটিংস পরিবর্তন করতে পারবেন।',
      settings: getNotificationEmailSettings(),
    };
  }

  const adminEmail = input.adminEmail.trim();
  const fromEmail = input.fromEmail.trim();
  if (input.enabled && !isEmailAddress(extractEmailAddress(adminEmail))) {
    return { success: false, errorBn: 'অ্যাডমিন ইমেইল ঠিকানাটি সঠিক নয়।', settings: getNotificationEmailSettings() };
  }
  if (adminEmail && !isEmailAddress(extractEmailAddress(adminEmail))) {
    return { success: false, errorBn: 'অ্যাডমিন ইমেইল ঠিকানাটি সঠিক নয়।', settings: getNotificationEmailSettings() };
  }
  if (input.enabled && !isEmailAddress(extractEmailAddress(fromEmail))) {
    return {
      success: false,
      errorBn: 'প্রেরক (From) ইমেইল ঠিকানাটি সঠিক নয়। Resend-এ ভেরিফাই করা ডোমেইন ব্যবহার করুন।',
      settings: getNotificationEmailSettings(),
    };
  }
  if (fromEmail && !isEmailAddress(extractEmailAddress(fromEmail))) {
    return {
      success: false,
      errorBn: 'প্রেরক (From) ইমেইল ঠিকানাটি সঠিক নয়। Resend-এ ভেরিফাই করা ডোমেইন ব্যবহার করুন।',
      settings: getNotificationEmailSettings(),
    };
  }

  // `events` is optional on the API (`update_notification_email_settings`): treat it
  // as a partial patch instead of resetting every omitted toggle to its default.
  const store = readPhase4CStore();
  const events = mergeEventToggles(store.notificationEmailSettings?.events, input.events);
  store.notificationEmailSettings = { enabled: input.enabled, adminEmail, fromEmail, events };
  writePhase4CStore(store);

  const adminStore = readAdminStore();
  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'NOTIFICATION_EMAIL_SETTINGS_UPDATED',
    targetType: 'system',
    targetId: 'notification_email',
    summaryBn: `অ্যাডমিন ইমেইল নোটিফিকেশন ${input.enabled ? 'চালু' : 'বন্ধ'} করা হয়েছে (${adminEmail || 'ঠিকানা নেই'})।`,
    metadata: { enabled: input.enabled, events },
  });
  writeAdminStore(adminStore);

  return { success: true, settings: getNotificationEmailSettings() };
}

function formatTaka(poisha: number): string {
  return `৳${Math.round(poisha / 100).toLocaleString('en-US')}`;
}

export async function sendTestAdminEmail(ctx: ActorSecurityContext): Promise<{
  success: boolean;
  errorBn?: string;
  errorEn?: string;
  settings: NotificationEmailSettings;
}> {
  const settings = getNotificationEmailSettings();
  if (ctx.roleSlug !== 'super_admin') {
    return { success: false, errorBn: 'শুধুমাত্র সুপার অ্যাডমিন টেস্ট ইমেইল পাঠাতে পারবেন।', settings };
  }
  const apiKey = readIntegrationSecret('RESEND_API_KEY');
  if (!apiKey) {
    return {
      success: false,
      errorBn: 'Resend API Key সংরক্ষিত নেই। প্রথমে re_... কী পেস্ট করে সংরক্ষণ করুন।',
      settings,
    };
  }
  if (!isEmailAddress(extractEmailAddress(settings.adminEmail))) {
    return { success: false, errorBn: 'আগে অ্যাডমিন ইমেইল ঠিকানা সংরক্ষণ করুন।', settings };
  }
  if (!isEmailAddress(extractEmailAddress(settings.fromEmail))) {
    return { success: false, errorBn: 'আগে প্রেরক (From) ইমেইল ঠিকানা সংরক্ষণ করুন।', settings };
  }

  const brand = readErpState().siteSettings.brandNameEn || 'Panchabindu';
  const subject = `[${brand}] টেস্ট নোটিফিকেশন / Test notification`;
  const result = await sendResendEmail({
    apiKey,
    from: settings.fromEmail,
    to: settings.adminEmail,
    subject,
    text: [
      'এটি একটি টেস্ট ইমেইল। অ্যাডমিন প্যানেলের অর্ডার আপডেট ইমেইল সঠিকভাবে কনফিগার হয়েছে।',
      'This is a test email from the admin panel. Order status alerts will arrive at this address.',
    ].join('\n\n'),
  });

  recordEmailLog({
    orderNo: 'TEST',
    eventKey: TEST_EMAIL_EVENT,
    recipientMasked: maskEmailForLog(extractEmailAddress(settings.adminEmail)),
    subject,
    status: result.ok ? 'sent' : 'failed',
    errorEn: result.ok ? null : result.errorEn ?? 'Unknown Resend error.',
  });

  return result.ok
    ? { success: true, settings: getNotificationEmailSettings() }
    : {
        success: false,
        errorBn: 'টেস্ট ইমেইল পাঠানো যায়নি। নিচের কারণ দেখুন।',
        errorEn: result.errorEn,
        settings: getNotificationEmailSettings(),
      };
}

function buildOrderEmailBody(params: {
  orderNo: string;
  previousStatus: string;
  status: string;
  customerName: string;
  customerPhone: string;
  totalPayablePoisha: number;
  codCollectablePoisha: number;
  paymentStatus: string;
  courierProvider: string | null;
  trackingCode: string | null;
  consignmentId: string | null;
  itemCount: number;
  actorUsername: string;
  noteBn: string;
  brand: string;
  adminUrl: string;
}): string {
  const tracking = params.trackingCode || params.consignmentId || '—';
  return [
    `${params.brand} — ${params.orderNo}`,
    '',
    `Status: ${params.status} (was ${params.previousStatus})`,
    `Customer: ${params.customerName} · ${params.customerPhone}`,
    `Payable: ${formatTaka(params.totalPayablePoisha)} · COD: ${formatTaka(params.codCollectablePoisha)} · Payment: ${params.paymentStatus}`,
    `Courier: ${params.courierProvider || '—'} · Tracking: ${tracking}`,
    `Items: ${params.itemCount}`,
    `Updated by: ${params.actorUsername} · ${new Date().toISOString()}`,
    ...(params.noteBn ? [`Note: ${params.noteBn}`] : []),
    '',
    `Open in admin: ${params.adminUrl}`,
  ].join('\n');
}

/**
 * Fire-and-forget: an order status change must never fail because email failed.
 * Records the attempt in notificationEmailLog so the admin panel can show delivery state.
 */
export async function sendOrderStatusEmail(params: {
  orderNo: string;
  previousStatus: string;
  actorUsername: string;
  noteBn?: string;
}): Promise<void> {
  try {
    const settings = getNotificationEmailSettings();
    if (!settings.enabled) return;
    const adminEmail = extractEmailAddress(settings.adminEmail);
    const fromEmail = settings.fromEmail;
    if (!isEmailAddress(adminEmail) || !isEmailAddress(extractEmailAddress(fromEmail))) return;

    const erp = readErpState();
    const order = erp.orders.find((o) => o.orderNo === params.orderNo);
    if (!order) return;
    const eventKey = EVENT_STATUS_MAP[order.status];
    if (!eventKey || settings.events[eventKey] === false) return;

    const apiKey = readIntegrationSecret('RESEND_API_KEY');
    if (!apiKey) {
      recordEmailLog({
        orderNo: order.orderNo,
        eventKey,
        recipientMasked: maskEmailForLog(adminEmail),
        subject: `[${erp.siteSettings.brandNameEn || 'Panchabindu'}] ${order.orderNo}`,
        status: 'failed',
        errorEn: 'The Resend API key is not configured.',
      });
      return;
    }

    const label =
      ORDER_EMAIL_EVENTS.find((event) => event.eventKey === eventKey)?.labelEn ?? order.status;
    const brand = erp.siteSettings.brandNameEn || 'Panchabindu';
    const subject = `[${brand}] ${label}: ${order.orderNo}`;
    const itemCount = erp.orderLines.filter((line) => line.orderId === order.id).length;

    const result = await sendResendEmail({
      apiKey,
      from: fromEmail,
      to: adminEmail,
      subject,
      text: buildOrderEmailBody({
        orderNo: order.orderNo,
        previousStatus: params.previousStatus,
        status: order.status,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        totalPayablePoisha: order.totalPayablePoisha,
        codCollectablePoisha: order.codCollectablePoisha,
        paymentStatus: order.paymentStatus,
        courierProvider: order.courierProvider ?? null,
        trackingCode: order.trackingCode ?? null,
        consignmentId: order.consignmentId ?? null,
        itemCount,
        actorUsername: params.actorUsername,
        noteBn: (params.noteBn ?? '').trim().slice(0, 300),
        brand,
        adminUrl: `${(process.env.APP_URL || '').replace(/\/+$/, '')}/admin`,
      }),
    });

    recordEmailLog({
      orderNo: order.orderNo,
      eventKey,
      recipientMasked: maskEmailForLog(adminEmail),
      subject,
      status: result.ok ? 'sent' : 'failed',
      errorEn: result.ok ? null : result.errorEn ?? 'Unknown Resend error.',
    });
  } catch {
    // Notifications must never break the order transaction.
  }
}
