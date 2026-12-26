// Unified SMS Primary -> Fallback Router (Phone-based Android SMS Gateway <-> Third-Party HTTP SMS Provider).
// Strictly enforces single-active-channel execution: ONLY Primary is attempted first.
// Fallback runs ONLY if Primary fails (API error, HTTP non-2xx, network/timeout, or disabled/unconfigured)
// AND Fallback is enabled & configured. Never sends duplicate SMS via both channels.

import { z } from 'zod';
import { readPhase4CStore, readIntegrationSecret, writePhase4CStore } from '../admin/phase4c-service';
import { appendImmutableAuditLog, readAdminStore, writeAdminStore } from '../admin/admin-store';
import { decryptSecretAtRest } from '../security/crypto-session';
import { cryptoRandomBase36 } from '../security/secure-id';
import {
  enqueueGatewaySms,
  isAndroidSmsGateMobilePath,
  isAndroidSmsGateUrl,
  type GatewayCredentials,
  type GatewayMessage,
  type GatewayResult,
  type GatewayServerMode,
} from './android-sms-gateway';
import {
  DEFAULT_HTTP_SMS_PROVIDER_CONFIG,
  sendHttpProviderSms,
  type HttpSmsProviderConfig,
} from './http-sms-provider';

export type SmsChannelId = 'android_gateway' | 'http_provider';

export const SMS_NOTIFICATION_EVENTS = [
  { eventKey: 'ORDER_CONFIRMED', labelBn: 'অর্ডার কনফার্মড', labelEn: 'Order confirmed' },
  { eventKey: 'ORDER_PACKED', labelBn: 'প্যাকিং সম্পন্ন', labelEn: 'Order packed' },
  { eventKey: 'ORDER_SHIPPED', labelBn: 'কুরিয়ারে হস্তান্তর (শিপিং)', labelEn: 'Order shipped' },
  { eventKey: 'OUT_FOR_DELIVERY', labelBn: 'ডেলিভারির পথে', labelEn: 'Out for delivery' },
  { eventKey: 'ORDER_DELIVERED', labelBn: 'ডেলিভারি সম্পন্ন', labelEn: 'Order delivered' },
  { eventKey: 'RETURN_INITIATED', labelBn: 'রিটার্ন শুরু / ফেরত', labelEn: 'Return initiated' },
  { eventKey: 'ORDER_CANCELLED', labelBn: 'অর্ডার বাতিল', labelEn: 'Order cancelled' },
  { eventKey: 'ABANDONED_CART', labelBn: 'কার্ট অ্যাবানডনমেন্ট', labelEn: 'Cart abandonment' },
] as const;

export type SmsNotificationEventKey = (typeof SMS_NOTIFICATION_EVENTS)[number]['eventKey'];

export interface SmsRoutingSettings {
  androidGatewayEnabled: boolean;
  httpProviderEnabled: boolean;
  primaryChannel: SmsChannelId;
  fallbackEnabled: boolean;
  events: Record<SmsNotificationEventKey, boolean>;
  httpProviderConfig: HttpSmsProviderConfig;
}

export interface SmsAttemptTrace {
  channel: SmsChannelId;
  role: 'primary' | 'fallback' | 'direct_test';
  attemptedAt: string;
  durationMs: number;
  ok: boolean;
  httpStatus?: number;
  providerMessageId?: string;
  errorEn?: string;
}

export interface SmsDeliveryLogRecord {
  id: string;
  outboxId?: string;
  orderNo: string;
  eventKey: string;
  recipientMasked: string;
  primaryChannel: SmsChannelId;
  channelUsed: SmsChannelId | null;
  fallbackUsed: boolean;
  primaryFailedReason: string | null;
  status: 'accepted' | 'sent' | 'failed' | 'unknown';
  providerMessageId: string | null;
  errorEn: string | null;
  attempts: SmsAttemptTrace[];
  createdAt: string;
}

export interface RoutedSmsResult {
  ok: boolean;
  primaryChannel: SmsChannelId;
  channelUsed: SmsChannelId | null;
  fallbackUsed: boolean;
  primaryFailedReason: string | null;
  status: 'accepted' | 'sent' | 'failed' | 'unknown';
  providerMessageId?: string;
  errorEn?: string;
  attempts: SmsAttemptTrace[];
  /** Present when Android SMS Gateway was attempted, for exact outbox state parity. */
  gatewayResult?: GatewayResult;
}

const SMS_LOG_LIMIT = 200;

export function defaultSmsEventToggles(): Record<SmsNotificationEventKey, boolean> {
  return SMS_NOTIFICATION_EVENTS.reduce(
    (acc, ev) => ({ ...acc, [ev.eventKey]: true }),
    {} as Record<SmsNotificationEventKey, boolean>
  );
}

export function resolveSmsEventToggles(saved?: Record<string, boolean>): Record<SmsNotificationEventKey, boolean> {
  const events = defaultSmsEventToggles();
  for (const ev of SMS_NOTIFICATION_EVENTS) {
    const val = saved?.[ev.eventKey];
    if (typeof val === 'boolean') events[ev.eventKey] = val;
  }
  return events;
}

export function otherSmsChannel(channel: SmsChannelId): SmsChannelId {
  return channel === 'android_gateway' ? 'http_provider' : 'android_gateway';
}

export function smsChannelLabel(channel: SmsChannelId): string {
  return channel === 'android_gateway' ? 'Phone SMS Gateway' : 'Third-Party SMS Provider';
}

export function maskPhoneForLog(phone: string): string {
  const clean = phone.trim();
  if (clean.length <= 6) return '***';
  return `${clean.slice(0, 6)}••••${clean.slice(-2)}`;
}

const gatewayCredentialsSchema = z
  .object({
    username: z.string().min(1).max(128).regex(/^[^:\r\n]+$/),
    password: z.string().min(1).max(512).regex(/^[^\r\n]+$/),
    serverMode: z.enum(['cloud', 'private']).optional(),
    serverUrl: z.string().trim().max(500).optional(),
    deviceId: z.string().trim().max(128).optional(),
    defaultSimNumber: z.number().int().min(1).max(3).optional(),
  })
  .strict();

export interface AndroidGatewayPublicMeta {
  serverMode: GatewayServerMode;
  serverUrl: string;
  deviceId: string;
  defaultSimNumber: number | null;
}

export function decodeAndroidGatewayCredentials(encrypted: string | undefined): GatewayCredentials | null {
  if (!encrypted?.startsWith('enc:v1:')) return null;
  try {
    const value: unknown = JSON.parse(decryptSecretAtRest(encrypted));
    return gatewayCredentialsSchema.parse(value);
  } catch {
    return null;
  }
}

/** Returns ONLY non-secret Android gateway metadata — never username or password. */
export function getAndroidGatewayPublicMeta(store = readPhase4CStore()): AndroidGatewayPublicMeta {
  const creds = decodeAndroidGatewayCredentials(store.smsGatewayCredentials?.encrypted);
  return {
    serverMode: creds?.serverMode === 'private' ? 'private' : 'cloud',
    serverUrl: creds?.serverUrl ?? '',
    deviceId: creds?.deviceId ?? '',
    defaultSimNumber: creds?.defaultSimNumber ?? null,
  };
}

export function isMisconfiguredThirdPartySmsUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  return isAndroidSmsGateUrl(trimmed) || isAndroidSmsGateMobilePath(trimmed);
}

/** Clears an accidentally saved api.sms-gate.app / /mobile/v1 URL from Third-Party SMS settings or Vault. */
export function clearMisconfiguredHttpSmsEndpointIfPresent(store = readPhase4CStore()): string | null {
  let cleared: string | null = null;
  let dirty = false;
  const savedUrl = store.smsRoutingSettings?.httpProviderConfig?.endpointUrl?.trim() ?? '';
  if (savedUrl && isMisconfiguredThirdPartySmsUrl(savedUrl)) {
    cleared = savedUrl;
    if (store.smsRoutingSettings) {
      store.smsRoutingSettings = {
        ...store.smsRoutingSettings,
        httpProviderEnabled: false,
        httpProviderConfig: {
          ...store.smsRoutingSettings.httpProviderConfig,
          endpointUrl: '',
        },
      };
      dirty = true;
    }
  }
  const vaultEntry = store.encryptedCredentialsVault?.HTTP_SMS_GATEWAY_URL;
  if (vaultEntry?.encryptedSecret) {
    try {
      const vaultUrl = decryptSecretAtRest(vaultEntry.encryptedSecret).trim();
      if (vaultUrl && isMisconfiguredThirdPartySmsUrl(vaultUrl)) {
        cleared ??= vaultUrl;
        delete store.encryptedCredentialsVault.HTTP_SMS_GATEWAY_URL;
        dirty = true;
      }
    } catch {
      // Ignore unreadable vault secret while clearing endpoint URL.
    }
  }
  if (dirty) {
    writePhase4CStore(store);
  }
  return cleared;
}

export function getSmsRoutingSettings(store = readPhase4CStore()): SmsRoutingSettings {
  const saved = store.smsRoutingSettings;
  const vaultEndpoint = readIntegrationSecret('HTTP_SMS_GATEWAY_URL') ?? '';
  const savedCfg = saved?.httpProviderConfig;
  const endpointUrl = (savedCfg?.endpointUrl?.trim() || vaultEndpoint.trim());

  return {
    androidGatewayEnabled: typeof saved?.androidGatewayEnabled === 'boolean' ? saved.androidGatewayEnabled : true,
    httpProviderEnabled: saved?.httpProviderEnabled === true,
    primaryChannel: saved?.primaryChannel === 'http_provider' ? 'http_provider' : 'android_gateway',
    fallbackEnabled: typeof saved?.fallbackEnabled === 'boolean' ? saved.fallbackEnabled : true,
    events: resolveSmsEventToggles(saved?.events),
    httpProviderConfig: {
      ...DEFAULT_HTTP_SMS_PROVIDER_CONFIG,
      ...(savedCfg ?? {}),
      endpointUrl,
    },
  };
}

export function hasAnyReadySmsChannel(store = readPhase4CStore()): boolean {
  const routing = getSmsRoutingSettings(store);
  const androidReady =
    routing.androidGatewayEnabled &&
    Boolean(decodeAndroidGatewayCredentials(store.smsGatewayCredentials?.encrypted));
  const httpUrl = routing.httpProviderConfig.endpointUrl.trim();
  const httpReady = routing.httpProviderEnabled && Boolean(httpUrl) && !isMisconfiguredThirdPartySmsUrl(httpUrl);
  return androidReady || httpReady;
}

export function getRecentSmsDeliveryLogs(limit = 100): SmsDeliveryLogRecord[] {
  const logs = readPhase4CStore().smsDeliveryLog ?? [];
  return logs.slice(0, Math.max(0, limit));
}

export function recordSmsDeliveryLog(
  entry: Omit<SmsDeliveryLogRecord, 'id' | 'createdAt'>,
  auditActor?: { userId: string; username: string; roleSlug: string }
): SmsDeliveryLogRecord {
  const store = readPhase4CStore();
  const list = store.smsDeliveryLog ?? [];
  const full: SmsDeliveryLogRecord = {
    ...entry,
    id: `smslog-${Date.now()}-${cryptoRandomBase36(4)}`,
    createdAt: new Date().toISOString(),
  };
  list.unshift(full);
  store.smsDeliveryLog = list.slice(0, SMS_LOG_LIMIT);
  writePhase4CStore(store);

  if (entry.fallbackUsed) {
    try {
      const adminStore = readAdminStore();
      appendImmutableAuditLog(adminStore, {
        actorUserId: auditActor?.userId ?? 'system:sms-router',
        actorUsername: auditActor?.username ?? 'system',
        actorRole: (auditActor?.roleSlug as 'super_admin') ?? 'super_admin',
        actionCode: 'SMS_FALLBACK_TRIGGERED',
        targetType: 'system',
        targetId: entry.orderNo || 'sms_router',
        summaryBn: `SMS ফলব্যাক (${smsChannelLabel(entry.primaryChannel)} -> ${entry.channelUsed ? smsChannelLabel(entry.channelUsed) : 'none'}): ${entry.status === 'sent' || entry.status === 'accepted' ? 'সফল' : 'ব্যর্থ'}। কারণ: ${entry.primaryFailedReason ?? 'unknown'}`,
        metadata: {
          orderNo: entry.orderNo,
          eventKey: entry.eventKey,
          primaryChannel: entry.primaryChannel,
          channelUsed: entry.channelUsed,
          primaryFailedReason: entry.primaryFailedReason,
          fallbackSucceeded: entry.status === 'sent' || entry.status === 'accepted',
        },
      });
      writeAdminStore(adminStore);
    } catch {
      // Never block delivery logging if audit append fails.
    }
  }

  return full;
}

function describeGatewayFailure(res: Extract<GatewayResult, { kind: 'rejected' | 'unknown' }>): string {
  const suffix = res.detail ? `: ${res.detail}` : '';
  const codeTag = res.httpStatus ? `HTTP ${res.httpStatus}` : '';
  if (res.kind === 'rejected') {
    if (res.reason === 'unauthorized') {
      return `Phone SMS Gateway rejected credentials (${codeTag || '401/403'})${suffix}`;
    }
    if (res.reason === 'invalid_request') {
      return `Phone SMS Gateway rejected request (${codeTag || '400/404/422'})${suffix}`;
    }
    if (res.reason === 'mobile_endpoint_not_supported') {
      return 'Invalid Phone SMS Gateway path (/mobile/v1 is for the Android app, not sending SMS).';
    }
    if (res.reason === 'invalid_server_url') {
      return 'Phone SMS Gateway private server URL is invalid or unreachable.';
    }
    return `Phone SMS Gateway input validation failed${suffix || '.'}`;
  }
  if (res.reason === 'network') return 'Phone SMS Gateway network error or request timed out.';
  if (res.reason === 'conflict') return `Phone SMS Gateway duplicate message ID conflict (${codeTag || '409'})${suffix}`;
  if (res.reason === 'invalid_response') return `Phone SMS Gateway returned an invalid response${suffix || '.'}`;
  return `Phone SMS Gateway server error (${codeTag || '5xx'})${suffix}`;
}

export async function sendRoutedSms(params: {
  message: GatewayMessage;
  routing: SmsRoutingSettings;
  androidCredentials: GatewayCredentials | null;
  httpApiKey: string | null;
  forceChannel?: SmsChannelId;
  transport?: typeof fetch;
}): Promise<RoutedSmsResult> {
  const { message, routing, androidCredentials, httpApiKey, forceChannel, transport } = params;
  const primary = forceChannel ?? routing.primaryChannel;
  const fallback = otherSmsChannel(primary);
  const attempts: SmsAttemptTrace[] = [];

  const runChannel = async (
    channel: SmsChannelId,
    role: SmsAttemptTrace['role']
  ): Promise<{
    ok: boolean;
    status: 'accepted' | 'sent' | 'failed' | 'unknown';
    allowFallback: boolean;
    providerMessageId?: string;
    errorEn?: string;
    gatewayResult?: GatewayResult;
  }> => {
    const startedAt = Date.now();
    const attemptedAt = new Date(startedAt).toISOString();

    if (channel === 'android_gateway') {
      if (!androidCredentials) {
        const errorEn = 'Phone SMS Gateway credentials are not configured.';
        attempts.push({ channel, role, attemptedAt, durationMs: 0, ok: false, errorEn });
        return { ok: false, status: 'failed', allowFallback: true, errorEn };
      }
      const res = await enqueueGatewaySms(androidCredentials, message, transport);
      const durationMs = Math.max(0, Date.now() - startedAt);
      if (res.kind === 'accepted') {
        attempts.push({ channel, role, attemptedAt, durationMs, ok: true, httpStatus: 202, providerMessageId: res.id });
        return {
          ok: true,
          status: res.state === 'Sent' || res.state === 'Delivered' ? 'sent' : 'accepted',
          allowFallback: false,
          providerMessageId: res.id,
          gatewayResult: res,
        };
      }
      const errorEn = describeGatewayFailure(res);
      attempts.push({
        channel,
        role,
        attemptedAt,
        durationMs,
        ok: false,
        ...(res.httpStatus !== undefined ? { httpStatus: res.httpStatus } : {}),
        errorEn,
      });
      // Never fallback on 409 duplicate-ID conflict — the gateway already has this ID.
      const allowFallback = !(res.kind === 'unknown' && res.reason === 'conflict');
      return {
        ok: false,
        status: res.kind === 'rejected' ? 'failed' : 'unknown',
        allowFallback,
        errorEn,
        gatewayResult: res,
      };
    }

    // Third-party HTTP SMS Provider
    const res = await sendHttpProviderSms(
      {
        config: routing.httpProviderConfig,
        apiKey: httpApiKey,
        phone: message.phone,
        text: message.text,
        idempotencyKey: `sms-${message.id}`,
      },
      transport
    );
    const durationMs = Math.max(0, Date.now() - startedAt);
    attempts.push({
      channel,
      role,
      attemptedAt,
      durationMs,
      ok: res.ok,
      httpStatus: res.httpStatus,
      providerMessageId: res.messageId,
      errorEn: res.errorEn,
    });
    if (res.ok) {
      return { ok: true, status: 'sent', allowFallback: false, providerMessageId: res.messageId };
    }
    return { ok: false, status: 'failed', allowFallback: true, errorEn: res.errorEn };
  };

  // Direct test of one specific channel (no fallback).
  if (forceChannel) {
    const direct = await runChannel(forceChannel, 'direct_test');
    return {
      ok: direct.ok,
      primaryChannel: forceChannel,
      channelUsed: forceChannel,
      fallbackUsed: false,
      primaryFailedReason: direct.ok ? null : direct.errorEn ?? `${smsChannelLabel(forceChannel)} failed.`,
      status: direct.status,
      providerMessageId: direct.providerMessageId,
      errorEn: direct.errorEn,
      attempts,
      gatewayResult: direct.gatewayResult,
    };
  }

  // Step 1: Attempt Primary channel ONLY.
  const isPrimaryEnabled =
    primary === 'android_gateway' ? routing.androidGatewayEnabled : routing.httpProviderEnabled;
  const isPrimaryConfigured =
    primary === 'android_gateway'
      ? Boolean(androidCredentials)
      : Boolean(routing.httpProviderConfig.endpointUrl.trim());

  let primaryFailedReason: string;
  let primaryStatus: 'failed' | 'unknown' = 'failed';
  let primaryAllowFallback = true;
  let primaryGatewayResult: GatewayResult | undefined;

  if (isPrimaryEnabled && isPrimaryConfigured) {
    const first = await runChannel(primary, 'primary');
    primaryGatewayResult = first.gatewayResult;
    if (first.ok) {
      // Primary succeeded — STOP immediately (zero duplicate SMS!).
      return {
        ok: true,
        primaryChannel: primary,
        channelUsed: primary,
        fallbackUsed: false,
        primaryFailedReason: null,
        status: first.status,
        providerMessageId: first.providerMessageId,
        attempts,
        gatewayResult: first.gatewayResult,
      };
    }
    primaryFailedReason = first.errorEn ?? `${smsChannelLabel(primary)} failed.`;
    primaryStatus = first.status === 'unknown' ? 'unknown' : 'failed';
    primaryAllowFallback = first.allowFallback;
  } else if (!isPrimaryEnabled) {
    primaryFailedReason = `${smsChannelLabel(primary)} (primary) is disabled in admin settings.`;
  } else {
    primaryFailedReason = `${smsChannelLabel(primary)} is not configured.`;
  }

  // Step 2: Attempt Fallback ONLY when allowed, enabled, and configured.
  const isFallbackEnabled =
    routing.fallbackEnabled &&
    primaryAllowFallback &&
    (fallback === 'android_gateway' ? routing.androidGatewayEnabled : routing.httpProviderEnabled);
  const isFallbackConfigured =
    fallback === 'android_gateway'
      ? Boolean(androidCredentials)
      : Boolean(routing.httpProviderConfig.endpointUrl.trim());

  if (isFallbackEnabled && isFallbackConfigured) {
    const second = await runChannel(fallback, 'fallback');
    if (second.ok) {
      return {
        ok: true,
        primaryChannel: primary,
        channelUsed: fallback,
        fallbackUsed: true,
        primaryFailedReason,
        status: second.status,
        providerMessageId: second.providerMessageId,
        attempts,
        gatewayResult: second.gatewayResult ?? primaryGatewayResult,
      };
    }
    return {
      ok: false,
      primaryChannel: primary,
      channelUsed: fallback,
      fallbackUsed: true,
      primaryFailedReason,
      status: second.status === 'unknown' ? 'unknown' : 'failed',
      errorEn: `Primary (${smsChannelLabel(primary)}): ${primaryFailedReason} | Fallback (${smsChannelLabel(fallback)}): ${second.errorEn ?? 'failed'}`,
      attempts,
      gatewayResult: second.gatewayResult ?? primaryGatewayResult,
    };
  }

  return {
    ok: false,
    primaryChannel: primary,
    channelUsed: isPrimaryEnabled && isPrimaryConfigured ? primary : null,
    fallbackUsed: false,
    primaryFailedReason,
    status: primaryStatus,
    errorEn: primaryFailedReason,
    attempts,
    gatewayResult: primaryGatewayResult,
  };
}
