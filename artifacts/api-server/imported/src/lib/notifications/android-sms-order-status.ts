/**
 * Operator-enabled Android SIM SMS for actual order-status mutations. The order
 * transaction commits before the network request is attempted; failures never roll
 * back or block an order change.
 */
import crypto from 'node:crypto';
import { runOutsideRuntimePersistence, withRuntimePersistence } from '../db/runtime-persistence';
import { readErpState } from '../db/repository';
import { readPhase4CStore, renderOrderMessageText, type MessageEventKey } from '../admin/phase4c-service';
import { getActorSecurityContext } from '../admin/phase4a-service';
import { enqueueOrderStatusSms, claimQueuedSms, cancelClaimBeforeSend, cancelQueuedSms, recordSmsAttempt } from './android-sms-outbox';
import { enqueueGatewaySms, type GatewayResult } from './android-sms-gateway';
import { trackPostResponseTask } from './post-response-tasks';
import { canAccessAdminWorkspace } from '../../types/permissions';
import { decryptSecretAtRest } from '../security/crypto-session';
import { z } from 'zod';

const STATUS_TO_EVENT: Partial<Record<string, MessageEventKey>> = {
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

function credentials(encrypted: string | undefined): { username: string; password: string } | null {
  if (!encrypted?.startsWith('enc:v1:')) return null;
  try {
    const value: unknown = JSON.parse(decryptSecretAtRest(encrypted));
    return z.object({ username: z.string().min(1).max(128).regex(/^[^:\r\n]+$/), password: z.string().min(1).max(512).regex(/^[^\r\n]+$/) }).strict().parse(value);
  } catch {
    return null;
  }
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
    const state = readErpState();
    const order = state.orders.find((item) => item.orderNo === input.orderNo);
    if (!order) return null;
    const phone = plus880Phone(order.customerPhone);
    if (!phone) return null;
    const eventKey = STATUS_TO_EVENT[input.nextStatus];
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
    });
    if (queued?.createdNew) scheduleDispatch(queued.id);
    return queued ? { id: queued.id, status: queued.status } : null;
  } catch {
    // SMS failure must never block an order transition.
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
    const encryptedCredentials = store.smsGatewayCredentials?.encrypted;
    const decoded = credentials(encryptedCredentials);
    if (!decoded) return null;
    const message = claimQueuedSms(actor, id);
    return { actor, credentials: decoded, message, encryptedCredentials };
  }).catch(() => null);
}

/**
 * Dispatch a queued order-status SMS after commit. Never automatically retries an ambiguous outcome.
 * The committed outbox entry can lag the caller's commit by a few hundred ms, so visibility is
 * polled briefly before claiming; nothing here ever sends an SMS twice.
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
      // Lost a visibility race; check once more rather than assume terminal failure.
      continue;
    }
    if (status !== undefined && status !== null) return; // authoritative terminal/other state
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
      && store.smsGatewayCredentials?.encrypted === claim.encryptedCredentials;
    if (!allowed) cancelClaimBeforeSend(claim.actor, id);
    return allowed;
  }).catch(() => false);
  if (!ready) return;

  const result: GatewayResult = await enqueueGatewaySms(claim.credentials, claim.message);
  await withRuntimePersistence(() => recordSmsAttempt(claim.actor, id, result)).catch(() => undefined);
}

export function newOrderStatusEventId(prefix: string): string {
  return `${prefix}-${Date.now()}-${crypto.randomBytes(8).toString('base64url')}`;
}
