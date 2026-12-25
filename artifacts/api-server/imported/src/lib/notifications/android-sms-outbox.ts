/**
 * Durable, encrypted manual SMS outbox primitives. No network calls are performed here.
 * Every operation MUST run inside withRuntimePersistence. A worker must commit a
 * claim before calling the transport, and must never automatically resend a claim
 * after a crash or an ambiguous outcome. Not yet exposed by any HTTP route.
 */
import crypto from 'node:crypto';
import { hasActiveRuntimeContext } from '../db/runtime-persistence';
import { readPhase4CStore, writePhase4CStore } from '../admin/phase4c-service';
import { decryptSecretAtRest, encryptSecretAtRest } from '../security/crypto-session';
import type { ActorSecurityContext } from '../../types/permissions';
import type { GatewayMessage, GatewayResult, GatewayState } from './android-sms-gateway';
import { hasAnyReadySmsChannel, type RoutedSmsResult, type SmsChannelId } from './sms-router';

export type SmsOutboxStatus = 'queued' | 'dispatching' | 'accepted' | 'sent' | 'delivered' | 'failed' | 'cancelled' | 'unknown';
export interface SmsOutboxEntry {
  id: string;
  idempotencyKey: string;
  actorUserId: string;
  encryptedPayload: string;
  status: SmsOutboxStatus;
  createdAt: string;
  updatedAt: string;
  orderNo?: string;
  eventKey?: string;
  primaryChannel?: SmsChannelId;
  channelUsed?: SmsChannelId | null;
  fallbackUsed?: boolean;
  primaryFailedReason?: string | null;
  providerMessageId?: string | null;
  history: Array<{ status: SmsOutboxStatus; at: string; reason: string }>;
}
interface SecretPayload extends GatewayMessage { consentEvidence: string }
export interface SmsOutboxMetadata {
  id: string; status: SmsOutboxStatus; createdAt: string; updatedAt: string;
  orderNo?: string;
  eventKey?: string;
  primaryChannel?: SmsChannelId;
  channelUsed?: SmsChannelId | null;
  fallbackUsed?: boolean;
  primaryFailedReason?: string | null;
  providerMessageId?: string | null;
  history: SmsOutboxEntry['history'];
}
const ID_KEY = /^[A-Za-z0-9_-]{16,100}$/;
const PHONE = /^\+8801[3-9]\d{8}$/;
const MAX_OUTBOX = 5000;

function requireTransactionAndAdmin(actor: ActorSecurityContext) {
  if (!hasActiveRuntimeContext()) throw new Error('SMS_TRANSACTION_REQUIRED');
  if (actor.roleSlug !== 'super_admin' || !actor.userId) throw new Error('SMS_FORBIDDEN');
}
function metadata(entry: SmsOutboxEntry): SmsOutboxMetadata {
  return {
    id: entry.id,
    status: entry.status,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    ...(entry.orderNo ? { orderNo: entry.orderNo } : {}),
    ...(entry.eventKey ? { eventKey: entry.eventKey } : {}),
    ...(entry.primaryChannel ? { primaryChannel: entry.primaryChannel } : {}),
    ...(entry.channelUsed !== undefined ? { channelUsed: entry.channelUsed } : {}),
    ...(entry.fallbackUsed !== undefined ? { fallbackUsed: entry.fallbackUsed } : {}),
    ...(entry.primaryFailedReason !== undefined ? { primaryFailedReason: entry.primaryFailedReason } : {}),
    ...(entry.providerMessageId !== undefined ? { providerMessageId: entry.providerMessageId } : {}),
    history: entry.history.map((value) => ({ ...value })),
  };
}
function decryptPayload(entry: SmsOutboxEntry): SecretPayload {
  if (!entry.encryptedPayload.startsWith('enc:v1:')) throw new Error('SMS_INVALID_PAYLOAD');
  const value: unknown = JSON.parse(decryptSecretAtRest(entry.encryptedPayload));
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('SMS_INVALID_PAYLOAD');
  const result = value as SecretPayload;
  if (result.id !== entry.id || !PHONE.test(result.phone) || typeof result.text !== 'string' || !result.text.trim() || result.text.length > 1200 || typeof result.consentEvidence !== 'string' || result.consentEvidence.length < 5 || (result.simNumber !== undefined && (!Number.isInteger(result.simNumber) || result.simNumber < 1 || result.simNumber > 3))) throw new Error('SMS_INVALID_PAYLOAD');
  return result;
}
function update(entry: SmsOutboxEntry, status: SmsOutboxStatus, reason: string) {
  const at = new Date().toISOString();
  entry.status = status; entry.updatedAt = at;
  entry.history.push({ status, at, reason });
}
function stopped(store: ReturnType<typeof readPhase4CStore>): boolean {
  return store.automationKillSwitchActive || store.emergencyStopActive === true;
}

/** Explicit operator-attested consent is recorded, not inferred from order/analytics data. */
export function queueManualSms(actor: ActorSecurityContext, input: { idempotencyKey: string; phone: string; text: string; simNumber?: number; consentConfirmed: boolean; consentEvidence: string; orderNo?: string; eventKey?: string }): SmsOutboxMetadata {
  requireTransactionAndAdmin(actor);
  if (!ID_KEY.test(input.idempotencyKey) || !PHONE.test(input.phone) || !input.text.trim() || input.text.length > 1200 || input.consentConfirmed !== true || input.consentEvidence.trim().length < 5 || input.consentEvidence.length > 300 || (input.simNumber !== undefined && (!Number.isInteger(input.simNumber) || input.simNumber < 1 || input.simNumber > 3))) throw new Error('SMS_INVALID_REQUEST');
  const orderNo = typeof input.orderNo === 'string' && input.orderNo.trim() ? input.orderNo.trim().slice(0, 64) : undefined;
  const eventKey = typeof input.eventKey === 'string' && input.eventKey.trim() ? input.eventKey.trim().slice(0, 48) : undefined;
  const store = readPhase4CStore();
  if (stopped(store)) throw new Error('SMS_STOPPED');
  const items = store.smsGatewayOutbox ?? [];
  const previous = items.find((item) => item.idempotencyKey === input.idempotencyKey && item.actorUserId === actor.userId);
  if (previous) {
    const old = decryptPayload(previous);
    if (old.phone !== input.phone || old.text !== input.text || old.simNumber !== input.simNumber || old.consentEvidence !== input.consentEvidence.trim()) throw new Error('SMS_IDEMPOTENCY_CONFLICT');
    return metadata(previous);
  }
  if (items.length >= MAX_OUTBOX) throw new Error('SMS_OUTBOX_FULL');
  const id = crypto.randomUUID();
  const payload: SecretPayload = { id, phone: input.phone, text: input.text, ...(input.simNumber === undefined ? {} : { simNumber: input.simNumber }), consentEvidence: input.consentEvidence.trim() };
  const encryptedPayload = encryptSecretAtRest(JSON.stringify(payload));
  const at = new Date().toISOString();
  const entry: SmsOutboxEntry = {
    id,
    actorUserId: actor.userId,
    idempotencyKey: input.idempotencyKey,
    encryptedPayload,
    status: 'queued',
    createdAt: at,
    updatedAt: at,
    ...(orderNo ? { orderNo } : {}),
    ...(eventKey ? { eventKey } : {}),
    history: [{ status: 'queued', at, reason: 'manual_consent_attested' }],
  };
  store.smsGatewayOutbox = [...items, entry];
  writePhase4CStore(store);
  return metadata(entry);
}

/**
 * Queue an operator-enabled transactional order-status SMS. Internal only: callers
 * must already be inside a runtime transaction. This does not infer customer consent;
 * the operator's explicit enabled setting authorizes this specific order event.
 */
export function enqueueOrderStatusSms(input: {
  eventId: string;
  orderNo: string;
  phone: string;
  text: string;
  nextStatus: string;
  eventKey?: string;
}): (SmsOutboxMetadata & { createdNew: boolean }) | null {
  if (!hasActiveRuntimeContext()) throw new Error('SMS_TRANSACTION_REQUIRED');
  const eventId = input.eventId.trim();
  const text = input.text.trim();
  if (!eventId || eventId.length > 180 || !input.orderNo.trim() || text.length > 1200 || !PHONE.test(input.phone)) throw new Error('SMS_INVALID_REQUEST');
  const store = readPhase4CStore();
  if (stopped(store)) return null;
  const config = store.smsStatusAutoSms;
  if (config?.enabled !== true || typeof config.ownerUserId !== 'string' || typeof config.updatedAt !== 'string') return null;
  if (!hasAnyReadySmsChannel(store)) return null;
  const idempotencyKey = `auto-${crypto.createHash('sha256').update(`order-status:${eventId}`).digest('base64url')}`;
  const items = store.smsGatewayOutbox ?? [];
  const previous = items.find((item) => item.idempotencyKey === idempotencyKey && item.actorUserId === 'system:order-status-sms');
  if (previous) {
    const old = decryptPayload(previous);
    if (old.phone !== input.phone || old.text !== text) throw new Error('SMS_IDEMPOTENCY_CONFLICT');
    return { ...metadata(previous), createdNew: false };
  }
  if (items.length >= MAX_OUTBOX) throw new Error('SMS_OUTBOX_FULL');
  const id = crypto.randomUUID();
  const payload: SecretPayload = {
    id,
    phone: input.phone,
    text,
    consentEvidence: `operator-enabled order-status SMS (${input.nextStatus.slice(0, 48)})`,
  };
  const at = new Date().toISOString();
  const entry: SmsOutboxEntry = {
    id,
    actorUserId: 'system:order-status-sms',
    idempotencyKey,
    encryptedPayload: encryptSecretAtRest(JSON.stringify(payload)),
    status: 'queued',
    createdAt: at,
    updatedAt: at,
    orderNo: input.orderNo.trim().slice(0, 64),
    eventKey: input.eventKey ?? input.nextStatus.slice(0, 48),
    history: [{ status: 'queued', at, reason: `automatic_order_status:${input.nextStatus.slice(0, 80)}` }],
  };
  store.smsGatewayOutbox = [...items, entry];
  writePhase4CStore(store);
  return { ...metadata(entry), createdNew: true };
}

/** Claim must be committed before attempting network delivery; no automatic retry of a claim. */
export function claimQueuedSms(actor: ActorSecurityContext, id: string): GatewayMessage {
  requireTransactionAndAdmin(actor);
  const store = readPhase4CStore();
  if (stopped(store)) throw new Error('SMS_STOPPED');
  const entry = store.smsGatewayOutbox?.find((item) => item.id === id);
  if (!entry || entry.status !== 'queued') throw new Error('SMS_NOT_QUEUED');
  const payload = decryptPayload(entry);
  update(entry, 'dispatching', 'claimed');
  writePhase4CStore(store);
  return { id: payload.id, phone: payload.phone, text: payload.text, ...(payload.simNumber === undefined ? {} : { simNumber: payload.simNumber }) };
}

/** A 409, timeout or 5xx is unknown, not a reason to create a new message. */
export function recordSmsAttempt(actor: ActorSecurityContext, id: string, result: GatewayResult): SmsOutboxMetadata {
  requireTransactionAndAdmin(actor);
  const store = readPhase4CStore();
  const entry = store.smsGatewayOutbox?.find((item) => item.id === id);
  if (!entry || entry.status !== 'dispatching') throw new Error('SMS_NOT_DISPATCHING');
  if (result.kind === 'accepted' && result.id !== id) throw new Error('SMS_INVALID_RESPONSE');
  const state = result.kind === 'accepted' ? mapGatewayState(result.state) : result.kind === 'rejected' ? 'failed' : 'unknown';
  update(entry, state, result.kind === 'accepted' ? `gateway_${result.state}` : `${result.kind}_${result.reason}`);
  writePhase4CStore(store);
  return metadata(entry);
}

/** Records a routed Primary->Fallback SMS attempt (Phone Gateway or Third-Party HTTP Provider). */
export function recordRoutedSmsAttempt(
  actor: ActorSecurityContext,
  id: string,
  result: RoutedSmsResult
): SmsOutboxMetadata {
  requireTransactionAndAdmin(actor);
  const store = readPhase4CStore();
  const entry = store.smsGatewayOutbox?.find((item) => item.id === id);
  if (!entry || entry.status !== 'dispatching') throw new Error('SMS_NOT_DISPATCHING');
  entry.primaryChannel = result.primaryChannel;
  entry.channelUsed = result.channelUsed;
  entry.fallbackUsed = result.fallbackUsed;
  entry.primaryFailedReason = result.primaryFailedReason;
  entry.providerMessageId = result.providerMessageId ?? null;

  let nextStatus: SmsOutboxStatus = result.status;
  let reason = `${result.channelUsed ?? result.primaryChannel}_${result.status}`;
  if (result.channelUsed === 'android_gateway' && result.gatewayResult) {
    const gr = result.gatewayResult;
    if (gr.kind === 'accepted' && gr.id !== id) throw new Error('SMS_INVALID_RESPONSE');
    nextStatus = gr.kind === 'accepted' ? mapGatewayState(gr.state) : gr.kind === 'rejected' ? 'failed' : 'unknown';
    reason = gr.kind === 'accepted'
      ? `${result.fallbackUsed ? 'fallback_' : ''}gateway_${gr.state}`
      : `${result.fallbackUsed ? 'fallback_' : ''}${gr.kind}_${gr.reason}`;
  } else if (result.fallbackUsed) {
    reason = `fallback_${result.channelUsed ?? 'none'}_${result.ok ? 'sent' : 'failed'}`;
  }
  update(entry, nextStatus, reason);
  writePhase4CStore(store);
  return metadata(entry);
}

function mapGatewayState(state: GatewayState): SmsOutboxStatus {
  switch (state) {
    case 'Sent': return 'sent'; case 'Delivered': return 'delivered'; case 'Failed': return 'failed';
    case 'Cancelled': return 'cancelled'; default: return 'accepted';
  }
}

/** The dispatcher may use this only before any outbound request was attempted. */
export function cancelClaimBeforeSend(actor: ActorSecurityContext, id: string): SmsOutboxMetadata {
  requireTransactionAndAdmin(actor);
  const store = readPhase4CStore();
  const entry = store.smsGatewayOutbox?.find((item) => item.id === id);
  if (!entry || entry.status !== 'dispatching') throw new Error('SMS_NOT_DISPATCHING');
  update(entry, 'cancelled', 'stopped_before_network');
  writePhase4CStore(store);
  return metadata(entry);
}

/** Mark an interrupted claim unknown; never requeue it. */
export function markInterruptedSmsUnknown(actor: ActorSecurityContext, id: string): SmsOutboxMetadata {
  requireTransactionAndAdmin(actor);
  const store = readPhase4CStore();
  const entry = store.smsGatewayOutbox?.find((item) => item.id === id);
  if (!entry || entry.status !== 'dispatching') throw new Error('SMS_NOT_DISPATCHING');
  const lastUpdate = Date.parse(entry.updatedAt);
  if (!Number.isFinite(lastUpdate) || Date.now() - lastUpdate < 60_000) throw new Error('SMS_CLAIM_STILL_ACTIVE');
  update(entry, 'unknown', 'interrupted_requires_reconciliation');
  writePhase4CStore(store);
  return metadata(entry);
}

/** Apply a same-ID provider lookup to an uncertain attempt; a conflict is never auto-reconciled. */
export function reconcileUnknownSms(actor: ActorSecurityContext, id: string, result: GatewayResult): SmsOutboxMetadata {
  requireTransactionAndAdmin(actor);
  const store = readPhase4CStore();
  const entry = store.smsGatewayOutbox?.find((item) => item.id === id);
  if (!entry || entry.status !== 'unknown') throw new Error('SMS_NOT_UNKNOWN');
  if (entry.history.at(-1)?.reason === 'unknown_conflict') throw new Error('SMS_CONFLICT_REQUIRES_MANUAL_REVIEW');
  if (result.kind !== 'accepted' || result.id !== id) throw new Error('SMS_RECONCILIATION_INCONCLUSIVE');
  update(entry, mapGatewayState(result.state), `reconciled_${result.state}`);
  writePhase4CStore(store);
  return metadata(entry);
}

/** Allow a consent withdrawal or operator cancellation only before a claim. */
export function cancelQueuedSms(actor: ActorSecurityContext, id: string): SmsOutboxMetadata {
  requireTransactionAndAdmin(actor);
  const store = readPhase4CStore();
  const entry = store.smsGatewayOutbox?.find((item) => item.id === id);
  if (!entry || entry.status !== 'queued') throw new Error('SMS_NOT_QUEUED');
  update(entry, 'cancelled', 'cancelled_before_dispatch');
  writePhase4CStore(store);
  return metadata(entry);
}

/** Never infer delivery or downgrade a sent record because an older poll says Pending. */
export function refreshSmsStatus(actor: ActorSecurityContext, id: string, result: GatewayResult): SmsOutboxMetadata {
  requireTransactionAndAdmin(actor);
  const store = readPhase4CStore();
  const entry = store.smsGatewayOutbox?.find((item) => item.id === id);
  if (!entry || !['accepted', 'sent'].includes(entry.status)) throw new Error('SMS_NOT_REFRESHABLE');
  if (result.kind !== 'accepted' || result.id !== id) throw new Error('SMS_RECONCILIATION_INCONCLUSIVE');
  const next = mapGatewayState(result.state);
  if (next === entry.status || (entry.status === 'sent' && next === 'accepted')) return metadata(entry);
  update(entry, next, `gateway_${result.state}`);
  writePhase4CStore(store);
  return metadata(entry);
}

export function listSmsOutbox(actor: ActorSecurityContext): SmsOutboxMetadata[] {
  requireTransactionAndAdmin(actor);
  return (readPhase4CStore().smsGatewayOutbox ?? []).slice().reverse().map(metadata);
}
