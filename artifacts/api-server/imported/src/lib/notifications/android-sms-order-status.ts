/**
 * Operator-enabled transactional SMS (Order status + Cart abandonment) routed through
 * Primary -> Fallback SMS channels (Phone SMS Gateway <-> Third-Party HTTP SMS Provider).
 * The order/cart transaction commits before network I/O; failures never roll back mutations.
 */
import crypto from 'node:crypto';
import { runOutsideRuntimePersistence, withRuntimePersistence } from '../db/runtime-persistence';
import { readErpState } from '../db/repository';
import { readIntegrationSecret, readPhase4CStore, renderOrderMessageText, type MessageEventKey } from '../admin/phase4c-service';
import { getActorSecurityContext } from '../admin/phase4a-service';
import {
  enqueueOrderStatusSms,
  claimQueuedSms,
  cancelClaimBeforeSend,
  cancelQueuedSms,
  recordRoutedSmsAttempt,
} from './android-sms-outbox';
import {
  decodeAndroidGatewayCredentials,
  getSmsRoutingSettings,
  hasAnyReadySmsChannel,
  maskPhoneForLog,
  recordSmsDeliveryLog,
  sendRoutedSms,
  type SmsNotificationEventKey,
} from './sms-router';
import { trackPostResponseTask } from './post-response-tasks';
import { canAccessAdminWorkspace } from '../../types/permissions';

const STATUS_TO_EVENT: Partial<Record<string, MessageEventKey & SmsNotificationEventKey>> = {
  confirmed: 'ORDER_CONFIRMED',
  packed: 'ORDER_PACKED',
  shipped: 'ORDER_SHIPPED',
  out_for_delivery: 'OUT_FOR_DELIVERY',
  delivered: 'ORDER_DELIVERED',
  return_initiated: 'RETURN_INITIATED',
  returned: 'RETURN_INITIATED',
  cancelled: 'ORDER_CANCELLED',
};

function plus880Phone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  const clean = digits.startsWith('880') ? digits.slice(3) : digits.startsWith('0') ? digits.slice(1) : digits;
  return /^1[3-9]\d{8}$/.test(clean) ? `+880${clean}` : null;
}

function statusLabelBn(status: string): string {
  const labels: Record<string, string> = {
    pending_confirmation: 'অপেক্ষমাণ', confirmed: 'নিশ্চিত', packed: 'প্যাক হয়েছে', shipped: 'কুরিয়ারে পাঠানো হয়েছে',
    out_for_delivery: 'ডেলিভারির পথে', delivered: 'ডেলিভারি সম্পন্ন', return_initiated: 'রিটার্ন শুরু হয়েছে', returned: 'রিটার্ন সম্পন্ন', cancelled: 'বাতিল',
  };
  return labels[status] ?? status;
}

function scheduleDispatch(id: string): void {
  trackPostResponseTask((async () => {
    // Let the parent runtime transaction commit before this code performs I/O.
    await new Promise<void>((resolve) => setImmediate(resolve));
    await runOutsideRuntimePersistence(() => dispatchOrderStatusSms(id));
  })().catch(() => undefined));
}

/** Queue and schedule one SMS after a real status change. Safe to call inside a runtime transaction. */
export function queueOrderStatusSmsIfEnabled(input: {
  orderNo: string;
  previousStatus: string;
  nextStatus: string;
  eventId: string;
}): { id: string; status: string } | null {
  try {
    if (input.previousStatus === input.nextStatus) return null;
    const store = readPhase4CStore();
    const routing = getSmsRoutingSettings(store);
    const eventKey = STATUS_TO_EVENT[input.nextStatus];
    if (eventKey && routing.events[eventKey] === false) return null;

    const state = readErpState();
    const order = state.orders.find((item) => item.orderNo === input.orderNo);
    if (!order) return null;
    const phone = plus880Phone(order.customerPhone);
    if (!phone) return null;
    const rendered = eventKey
      ? renderOrderMessageText({ orderNo: order.orderNo, eventKey, locale: 'bn' })
      : { success: false as const };
    const text = rendered.success && rendered.renderedText
      ? rendered.renderedText
      : `প্রিয় ${order.customerName}, আপনার অর্ডার #${order.orderNo}-এর স্ট্যাটাস: ${statusLabelBn(input.nextStatus)}।`;
    if (!text.trim() || text.length > 1200) return null;
    const queued = enqueueOrderStatusSms({
      eventId: input.eventId,
      orderNo: order.orderNo,
      phone,
      text,
      nextStatus: input.nextStatus,
      eventKey: eventKey ?? input.nextStatus,
    });
    if (queued?.createdNew) scheduleDispatch(queued.id);
    return queued ? { id: queued.id, status: queued.status } : null;
  } catch {
    // SMS failure must never block an order transition.
    return null;
  }
}

/** Queue cart-abandonment SMS when both auto-SMS and ABANDONED_CART event toggle are enabled. */
export function queueAbandonedCartSmsIfEnabled(input: {
  customerPhone: string;
  customerName: string;
  subtotalPoisha: number;
  eventId: string;
}): { id: string; status: string } | null {
  try {
    const store = readPhase4CStore();
    const routing = getSmsRoutingSettings(store);
    if (routing.events.ABANDONED_CART === false) return null;
    const phone = plus880Phone(input.customerPhone);
    if (!phone) return null;
    const brand = readErpState().siteSettings.brandNameBn || 'পঞ্চবিন্দু';
    const taka = Math.round(input.subtotalPoisha / 100);
    const text = `প্রিয় ${input.customerName || 'গ্রাহক'}, ${brand}-তে আপনার কার্টে ৳${taka} মূল্যের পণ্য অপেক্ষা করছে। অর্ডারটি সম্পন্ন করতে আমাদের সাইটে ফিরে আসুন।`;
    const queued = enqueueOrderStatusSms({
      eventId: input.eventId,
      orderNo: 'CART-RECOVERY',
      phone,
      text,
      nextStatus: 'abandoned_cart',
      eventKey: 'ABANDONED_CART',
    });
    if (queued?.createdNew) scheduleDispatch(queued.id);
    return queued ? { id: queued.id, status: queued.status } : null;
  } catch {
    return null;
  }
}

function readQueuedEntryStatus(id: string): Promise<string | null | undefined> {
  return withRuntimePersistence(() => {
    const store = readPhase4CStore();
    return store.smsGatewayOutbox?.find((item) => item.id === id)?.status ?? null;
  }).catch(() => undefined);
}

function claimQueuedEntry(id: string) {
  return withRuntimePersistence(() => {
    const store = readPhase4CStore();
    const config = store.smsStatusAutoSms;
    if (store.automationKillSwitchActive || store.emergencyStopActive === true || config?.enabled !== true) {
      const actor = config ? getActorSecurityContext(config.ownerUserId) : null;
      if (actor?.roleSlug === 'super_admin' && canAccessAdminWorkspace(actor)) {
        try { cancelQueuedSms(actor, id); } catch { /* Leave queued/dispatching records for manual review. */ }
      }
      return null;
    }
    const actor = getActorSecurityContext(config.ownerUserId);
    if (!actor || actor.roleSlug !== 'super_admin' || !canAccessAdminWorkspace(actor)) return null;
    if (!hasAnyReadySmsChannel(store)) return null;
    const routing = getSmsRoutingSettings(store);
    const encryptedCredentials = store.smsGatewayCredentials?.encrypted;
    const androidCredentials = decodeAndroidGatewayCredentials(encryptedCredentials);
    const httpApiKey = readIntegrationSecret('HTTP_SMS_API_KEY');
    const outboxRow = store.smsGatewayOutbox?.find((item) => item.id === id);
    const message = claimQueuedSms(actor, id);
    return {
      actor,
      routing,
      androidCredentials,
      httpApiKey,
      message,
      encryptedCredentials,
      orderNo: outboxRow?.orderNo ?? 'ORDER',
      eventKey: outboxRow?.eventKey ?? 'ORDER_STATUS',
    };
  }).catch(() => null);
}

/**
 * Dispatch a queued transactional SMS after commit via Primary -> Fallback routing.
 */
export async function dispatchOrderStatusSms(id: string): Promise<void> {
  const pollDelaysMs = [0, 150, 300, 500, 800, 1200, 1800, 2500];
  let claimed = null as Awaited<ReturnType<typeof claimQueuedEntry>>;
  for (const delay of pollDelaysMs) {
    if (delay) await new Promise<void>((resolve) => setTimeout(resolve, delay));
    const status = await readQueuedEntryStatus(id);
    if (status === 'queued') {
      claimed = await claimQueuedEntry(id);
      if (claimed) break;
      continue;
    }
    if (status !== undefined && status !== null) return;
  }
  const claim = claimed;
  if (!claim) return;

  const ready = await withRuntimePersistence(() => {
    const store = readPhase4CStore();
    const config = store.smsStatusAutoSms;
    const actor = config ? getActorSecurityContext(config.ownerUserId) : null;
    const allowed = config?.enabled === true
      && !store.automationKillSwitchActive && store.emergencyStopActive !== true
      && actor?.userId === claim.actor.userId && actor.roleSlug === 'super_admin' && canAccessAdminWorkspace(actor)
      && hasAnyReadySmsChannel(store)
      && store.smsGatewayCredentials?.encrypted === claim.encryptedCredentials;
    if (!allowed) cancelClaimBeforeSend(claim.actor, id);
    return allowed;
  }).catch(() => false);
  if (!ready) return;

  const result = await sendRoutedSms({
    message: claim.message,
    routing: claim.routing,
    androidCredentials: claim.androidCredentials,
    httpApiKey: claim.httpApiKey,
  });

  await withRuntimePersistence(() => {
    recordRoutedSmsAttempt(claim.actor, id, result);
    recordSmsDeliveryLog(
      {
        outboxId: id,
        orderNo: claim.orderNo,
        eventKey: claim.eventKey,
        recipientMasked: maskPhoneForLog(claim.message.phone),
        primaryChannel: result.primaryChannel,
        channelUsed: result.channelUsed,
        fallbackUsed: result.fallbackUsed,
        primaryFailedReason: result.primaryFailedReason,
        status: result.status,
        providerMessageId: result.providerMessageId ?? null,
        errorEn: result.ok ? null : result.errorEn ?? 'SMS delivery failed.',
        attempts: result.attempts,
      },
      claim.actor
    );
  }).catch(() => undefined);
}

export function newOrderStatusEventId(prefix: string): string {
  return `${prefix}-${Date.now()}-${crypto.randomBytes(8).toString('base64url')}`;
}
