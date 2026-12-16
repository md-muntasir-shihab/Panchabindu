// Admin order-email notifications with Primary -> Fallback routing (Resend & Brevo).
// API keys live in the encrypted credential vault (RESEND_API_KEY, BREVO_API_KEY),
// routing/recipients/sender/events are controlled from the admin panel,
// and every delivery attempt and fallback event is logged (never raw keys or full PII dumps).

import type { ActorSecurityContext } from '../../types/permissions';
import { readErpState } from '../db/repository';
import { readIntegrationSecret, readPhase4CStore, writePhase4CStore } from '../admin/phase4c-service';
import { appendImmutableAuditLog, readAdminStore, writeAdminStore } from '../admin/admin-store';
import { extractEmailAddress, isEmailAddress } from './resend-client';
import {
  emailProviderLabel,
  sendRoutedEmail,
  type EmailAttemptTrace,
  type EmailProviderId,
} from './email-router';
import { cryptoRandomBase36 } from '../security/secure-id';

export const ORDER_EMAIL_EVENTS = [
  { eventKey: 'ORDER_CONFIRMED', labelBn: 'অর্ডার কনফার্মড', labelEn: 'Order confirmed' },
  { eventKey: 'ORDER_PACKED', labelBn: 'প্যাকিং সম্পন্ন', labelEn: 'Order packed' },
  { eventKey: 'ORDER_SHIPPED', labelBn: 'কুরিয়ারে হস্তান্তর', labelEn: 'Order shipped' },
  { eventKey: 'OUT_FOR_DELIVERY', labelBn: 'ডেলিভারির পথে', labelEn: 'Out for delivery' },
  { eventKey: 'ORDER_DELIVERED', labelBn: 'ডেলিভারি সম্পন্ন', labelEn: 'Order delivered' },
  { eventKey: 'RETURN_INITIATED', labelBn: 'রিটার্ন শুরু / ফেরত', labelEn: 'Return initiated' },
  { eventKey: 'ORDER_CANCELLED', labelBn: 'অর্ডার বাতিল', labelEn: 'Order cancelled' },
  { eventKey: 'ABANDONED_CART', labelBn: 'কার্ট অ্যাবানডনমেন্ট', labelEn: 'Cart abandonment' },
] as const;

export type OrderEmailEventKey = (typeof ORDER_EMAIL_EVENTS)[number]['eventKey'];

export interface NotificationEmailSettings {
  enabled: boolean;
  adminEmail: string;
  fromEmail: string;
  events: Record<OrderEmailEventKey, boolean>;
  resendEnabled: boolean;
  brevoEnabled: boolean;
  primaryProvider: EmailProviderId;
  fallbackEnabled: boolean;
  resendKeyConfigured: boolean;
  brevoKeyConfigured: boolean;
}

export interface NotificationEmailLogRecord {
  id: string;
  orderNo: string;
  eventKey: OrderEmailEventKey;
  recipientMasked: string;
  subject: string;
  status: 'sent' | 'failed';
  errorEn: string | null;
  primaryProvider: EmailProviderId;
  providerUsed: EmailProviderId | null;
  fallbackUsed: boolean;
  primaryFailedReason: string | null;
  messageId: string | null;
  attempts: EmailAttemptTrace[];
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

const EMAIL_LOG_LIMIT = 200;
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
    resendEnabled: typeof saved?.resendEnabled === 'boolean' ? saved.resendEnabled : true,
    brevoEnabled: saved?.brevoEnabled === true,
    primaryProvider: saved?.primaryProvider === 'brevo' ? 'brevo' : 'resend',
    fallbackEnabled: typeof saved?.fallbackEnabled === 'boolean' ? saved.fallbackEnabled : true,
    resendKeyConfigured: Boolean(readIntegrationSecret('RESEND_API_KEY')),
    brevoKeyConfigured: Boolean(readIntegrationSecret('BREVO_API_KEY')),
  };
}

export function getRecentNotificationEmailLogs(limit = 50): NotificationEmailLogRecord[] {
  const logs = readPhase4CStore().notificationEmailLog ?? [];
  return logs.slice(0, Math.max(0, limit)).map((entry) => ({
    ...entry,
    eventKey: (isOrderEmailEventKey(entry.eventKey) ? entry.eventKey : 'ORDER_CONFIRMED') as OrderEmailEventKey,
    status: entry.status === 'sent' ? 'sent' : 'failed',
    primaryProvider: entry.primaryProvider === 'brevo' ? 'brevo' : 'resend',
    providerUsed: entry.providerUsed === 'brevo' || entry.providerUsed === 'resend' ? entry.providerUsed : entry.status === 'sent' ? 'resend' : null,
    fallbackUsed: entry.fallbackUsed === true,
    primaryFailedReason: entry.primaryFailedReason ?? null,
    messageId: entry.messageId ?? null,
    attempts: Array.isArray(entry.attempts) ? entry.attempts : [],
  }));
}

function isOrderEmailEventKey(value: string): value is OrderEmailEventKey {
  return ORDER_EMAIL_EVENTS.some((event) => event.eventKey === value);
}

function recordEmailLog(
  entry: Omit<NotificationEmailLogRecord, 'id' | 'createdAt'>,
  actor?: { userId: string; username: string; roleSlug: string }
): void {
  const store = readPhase4CStore();
  const log = store.notificationEmailLog ?? [];
  log.unshift({
    ...entry,
    id: `nmail-${Date.now()}-${cryptoRandomBase36(4)}`,
    createdAt: new Date().toISOString(),
  });
  store.notificationEmailLog = log.slice(0, EMAIL_LOG_LIMIT);
  writePhase4CStore(store);

  if (entry.fallbackUsed) {
    try {
      const adminStore = readAdminStore();
      appendImmutableAuditLog(adminStore, {
        actorUserId: actor?.userId ?? 'system:email-router',
        actorUsername: actor?.username ?? 'system',
        actorRole: (actor?.roleSlug as 'super_admin') ?? 'super_admin',
        actionCode: 'EMAIL_FALLBACK_TRIGGERED',
        targetType: 'system',
        targetId: entry.orderNo || 'email_router',
        summaryBn: `ইমেইল ফলব্যাক (${emailProviderLabel(entry.primaryProvider)} -> ${entry.providerUsed ? emailProviderLabel(entry.providerUsed) : 'none'}): ${entry.status === 'sent' ? 'সফল' : 'ব্যর্থ'}। কারণ: ${entry.primaryFailedReason ?? 'unknown'}`,
        metadata: {
          orderNo: entry.orderNo,
          eventKey: entry.eventKey,
          primaryProvider: entry.primaryProvider,
          providerUsed: entry.providerUsed,
          primaryFailedReason: entry.primaryFailedReason,
          fallbackSucceeded: entry.status === 'sent',
        },
      });
      writeAdminStore(adminStore);
    } catch {
      // Never block email logging on audit write error.
    }
  }
}

export function updateNotificationEmailSettings(
  ctx: ActorSecurityContext,
  input: {
    enabled: boolean;
    adminEmail: string;
    fromEmail: string;
    events?: Partial<Record<OrderEmailEventKey, boolean>>;
    resendEnabled?: boolean;
    brevoEnabled?: boolean;
    primaryProvider?: EmailProviderId;
    fallbackEnabled?: boolean;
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
      errorBn: 'প্রেরক (From) ইমেইল ঠিকানাটি সঠিক নয়। ভেরিফাই করা প্রেরক ইমেইল ব্যবহার করুন।',
      settings: getNotificationEmailSettings(),
    };
  }
  if (fromEmail && !isEmailAddress(extractEmailAddress(fromEmail))) {
    return {
      success: false,
      errorBn: 'প্রেরক (From) ইমেইল ঠিকানাটি সঠিক নয়। ভেরিফাই করা প্রেরক ইমেইল ব্যবহার করুন।',
      settings: getNotificationEmailSettings(),
    };
  }

  const store = readPhase4CStore();
  const prev = store.notificationEmailSettings;
  const events = mergeEventToggles(prev?.events, input.events);
  const resendEnabled =
    typeof input.resendEnabled === 'boolean'
      ? input.resendEnabled
      : typeof prev?.resendEnabled === 'boolean'
      ? prev.resendEnabled
      : true;
  const brevoEnabled =
    typeof input.brevoEnabled === 'boolean'
      ? input.brevoEnabled
      : prev?.brevoEnabled === true;
  const primaryProvider: EmailProviderId =
    input.primaryProvider === 'brevo' || input.primaryProvider === 'resend'
      ? input.primaryProvider
      : prev?.primaryProvider === 'brevo'
      ? 'brevo'
      : 'resend';
  const fallbackEnabled =
    typeof input.fallbackEnabled === 'boolean'
      ? input.fallbackEnabled
      : typeof prev?.fallbackEnabled === 'boolean'
      ? prev.fallbackEnabled
      : true;

  store.notificationEmailSettings = {
    enabled: input.enabled,
    adminEmail,
    fromEmail,
    events,
    resendEnabled,
    brevoEnabled,
    primaryProvider,
    fallbackEnabled,
  };
  writePhase4CStore(store);

  const adminStore = readAdminStore();
  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'NOTIFICATION_EMAIL_SETTINGS_UPDATED',
    targetType: 'system',
    targetId: 'notification_email',
    summaryBn: `অ্যাডমিন ইমেইল নোটিফিকেশন ${input.enabled ? 'চালু' : 'বন্ধ'} (${emailProviderLabel(primaryProvider)} প্রাইমারি, ফলব্যাক ${fallbackEnabled ? 'চালু' : 'বন্ধ'})।`,
    metadata: { enabled: input.enabled, events, resendEnabled, brevoEnabled, primaryProvider, fallbackEnabled },
  });
  writeAdminStore(adminStore);

  return { success: true, settings: getNotificationEmailSettings() };
}

function formatTaka(poisha: number): string {
  return `৳${Math.round(poisha / 100).toLocaleString('en-US')}`;
}

export async function sendTestAdminEmail(
  ctx: ActorSecurityContext,
  options?: { provider?: 'auto' | EmailProviderId }
): Promise<{
  success: boolean;
  errorBn?: string;
  errorEn?: string;
  providerUsed?: EmailProviderId | null;
  fallbackUsed?: boolean;
  primaryFailedReason?: string | null;
  attempts?: EmailAttemptTrace[];
  settings: NotificationEmailSettings;
}> {
  const settings = getNotificationEmailSettings();
  if (ctx.roleSlug !== 'super_admin') {
    return { success: false, errorBn: 'শুধুমাত্র সুপার অ্যাডমিন টেস্ট ইমেইল পাঠাতে পারবেন।', settings };
  }
  const resendKey = readIntegrationSecret('RESEND_API_KEY');
  const brevoKey = readIntegrationSecret('BREVO_API_KEY');
  const forceProvider =
    options?.provider === 'resend' || options?.provider === 'brevo' ? options.provider : undefined;

  if (forceProvider === 'resend' && !resendKey) {
    return {
      success: false,
      errorBn: 'Resend API Key সংরক্ষিত নেই। প্রথমে re_... কী পেস্ট করে সংরক্ষণ করুন।',
      settings,
    };
  }
  if (forceProvider === 'brevo' && !brevoKey) {
    return {
      success: false,
      errorBn: 'Brevo API Key সংরক্ষিত নেই। প্রথমে xkeysib-... কী পেস্ট করে সংরক্ষণ করুন।',
      settings,
    };
  }
  if (!forceProvider && !resendKey && !brevoKey) {
    return {
      success: false,
      errorBn: 'কোনো ইমেইল প্রোভাইডার API Key সংরক্ষিত নেই। Resend বা Brevo কী সংরক্ষণ করুন।',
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
  const modeTag = forceProvider ? ` [${emailProviderLabel(forceProvider)} Test]` : '';
  const subject = `[${brand}] টেস্ট নোটিফিকেশন / Test notification${modeTag}`;
  const result = await sendRoutedEmail({
    from: settings.fromEmail,
    to: settings.adminEmail,
    subject,
    text: [
      'এটি একটি টেস্ট ইমেইল। অ্যাডমিন প্যানেলের ইমেইল নোটিফিকেশন ও প্রাইমারি/ফলব্যাক সিস্টেম সঠিকভাবে কাজ করছে।',
      'This is a test email from the admin panel verifying email delivery and failover configuration.',
    ].join('\n\n'),
    routing: {
      resendEnabled: settings.resendEnabled,
      brevoEnabled: settings.brevoEnabled,
      primaryProvider: settings.primaryProvider,
      fallbackEnabled: settings.fallbackEnabled,
    },
    keys: { resend: resendKey, brevo: brevoKey },
    forceProvider,
  });

  recordEmailLog(
    {
      orderNo: forceProvider ? `TEST-${forceProvider.toUpperCase()}` : 'TEST',
      eventKey: TEST_EMAIL_EVENT,
      recipientMasked: maskEmailForLog(extractEmailAddress(settings.adminEmail)),
      subject,
      status: result.ok ? 'sent' : 'failed',
      errorEn: result.ok ? null : result.errorEn ?? 'Unknown email provider error.',
      primaryProvider: result.primaryProvider,
      providerUsed: result.usedProvider,
      fallbackUsed: result.fallbackUsed,
      primaryFailedReason: result.primaryFailedReason,
      messageId: result.messageId ?? null,
      attempts: result.attempts,
    },
    ctx
  );

  return result.ok
    ? {
        success: true,
        providerUsed: result.usedProvider,
        fallbackUsed: result.fallbackUsed,
        primaryFailedReason: result.primaryFailedReason,
        attempts: result.attempts,
        settings: getNotificationEmailSettings(),
      }
    : {
        success: false,
        errorBn: 'টেস্ট ইমেইল পাঠানো যায়নি। নিচের কারণ দেখুন।',
        errorEn: result.errorEn,
        providerUsed: result.usedProvider,
        fallbackUsed: result.fallbackUsed,
        primaryFailedReason: result.primaryFailedReason,
        attempts: result.attempts,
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
 * Routes strictly Primary -> Fallback and records full attempt traces in notificationEmailLog.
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

    const resendKey = readIntegrationSecret('RESEND_API_KEY');
    const brevoKey = readIntegrationSecret('BREVO_API_KEY');
    const brand = erp.siteSettings.brandNameEn || 'Panchabindu';

    if (!resendKey && !brevoKey) {
      recordEmailLog({
        orderNo: order.orderNo,
        eventKey,
        recipientMasked: maskEmailForLog(adminEmail),
        subject: `[${brand}] ${order.orderNo}`,
        status: 'failed',
        errorEn: 'No email provider API key is configured (Resend/Brevo).',
        primaryProvider: settings.primaryProvider,
        providerUsed: null,
        fallbackUsed: false,
        primaryFailedReason: 'No email provider API key is configured.',
        messageId: null,
        attempts: [],
      });
      return;
    }

    const label =
      ORDER_EMAIL_EVENTS.find((event) => event.eventKey === eventKey)?.labelEn ?? order.status;
    const subject = `[${brand}] ${label}: ${order.orderNo}`;
    const itemCount = erp.orderLines.filter((line) => line.orderId === order.id).length;

    const result = await sendRoutedEmail({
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
      routing: {
        resendEnabled: settings.resendEnabled,
        brevoEnabled: settings.brevoEnabled,
        primaryProvider: settings.primaryProvider,
        fallbackEnabled: settings.fallbackEnabled,
      },
      keys: { resend: resendKey, brevo: brevoKey },
    });

    recordEmailLog({
      orderNo: order.orderNo,
      eventKey,
      recipientMasked: maskEmailForLog(adminEmail),
      subject,
      status: result.ok ? 'sent' : 'failed',
      errorEn: result.ok ? null : result.errorEn ?? 'Unknown email provider error.',
      primaryProvider: result.primaryProvider,
      providerUsed: result.usedProvider,
      fallbackUsed: result.fallbackUsed,
      primaryFailedReason: result.primaryFailedReason,
      messageId: result.messageId ?? null,
      attempts: result.attempts,
    });
  } catch {
    // Notifications must never break the order transaction.
  }
}
