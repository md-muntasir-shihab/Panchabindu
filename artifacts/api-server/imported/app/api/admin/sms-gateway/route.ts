import crypto from 'node:crypto';
import { z } from 'zod';
import { ApiRequest } from '@/src/lib/http';
import { backendRoute } from '@/src/lib/db/backend-route';
import { withRuntimePersistence } from '@/src/lib/db/runtime-persistence';
import { getActorSecurityContext } from '@/src/lib/admin/phase4a-service';
import {
  readIntegrationSecret,
  readPhase4CStore,
  saveOrRevokeEncryptedCredential,
  writePhase4CStore,
} from '@/src/lib/admin/phase4c-service';
import { readAdminStore, writeAdminStore, appendImmutableAuditLog } from '@/src/lib/admin/admin-store';
import { canAccessAdminWorkspace } from '@/src/types/permissions';
import { extractAdminSessionTokenFromRequest, verifyAdminSessionToken, verifyOriginAndCsrf, checkRateLimit, encryptSecretAtRest } from '@/src/lib/security/crypto-session';
import { queueManualSms, cancelQueuedSms, listSmsOutbox } from '@/src/lib/notifications/android-sms-outbox';
import { validateHttpSmsEndpointUrl } from '@/src/lib/notifications/http-sms-provider';
import {
  decodeAndroidGatewayCredentials,
  getRecentSmsDeliveryLogs,
  getSmsRoutingSettings,
  hasAnyReadySmsChannel,
  maskPhoneForLog,
  recordSmsDeliveryLog,
  resolveSmsEventToggles,
  sendRoutedSms,
  smsChannelLabel,
} from '@/src/lib/notifications/sms-router';

function authorized(req: ApiRequest) {
  const session = verifyAdminSessionToken(extractAdminSessionTokenFromRequest(req));
  const actor = session && session.purpose !== 'enrollment' ? getActorSecurityContext(session.userId) : null;
  return session && actor && actor.roleSlug === 'super_admin' && session.roleSlug === actor.roleSlug && canAccessAdminWorkspace(actor) ? { actor, session } : null;
}

const httpConfigSchema = z.object({
  providerName: z.string().trim().min(1).max(80),
  endpointUrl: z.string().trim().max(500),
  httpMethod: z.enum(['POST_JSON', 'POST_FORM', 'GET_QUERY']),
  authMode: z.enum(['bearer', 'header_x_api_key', 'body_param', 'query_param']),
  senderId: z.string().trim().max(40),
  apiKeyParam: z.string().trim().min(1).max(40),
  toParam: z.string().trim().min(1).max(40),
  messageParam: z.string().trim().min(1).max(40),
  senderParam: z.string().trim().min(1).max(40),
}).strict();

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save_credentials'), username: z.string().trim().min(1).max(128).regex(/^[^:\r\n]+$/), password: z.string().min(1).max(512).regex(/^[^\r\n]+$/) }).strict(),
  z.object({ action: z.literal('revoke_credentials') }).strict(),
  z.object({ action: z.literal('set_background'), enabled: z.boolean() }).strict(),
  z.object({ action: z.literal('set_status_auto'), enabled: z.boolean() }).strict(),
  z.object({
    action: z.literal('save_routing'),
    androidGatewayEnabled: z.boolean(),
    httpProviderEnabled: z.boolean(),
    primaryChannel: z.enum(['android_gateway', 'http_provider']),
    fallbackEnabled: z.boolean(),
    events: z.record(z.string(), z.boolean()).optional(),
    httpProviderConfig: httpConfigSchema.optional(),
    httpApiKey: z.string().max(512).optional(),
    revokeHttpApiKey: z.boolean().optional(),
  }).strict(),
  z.object({
    action: z.literal('test_sms'),
    phone: z.string().regex(/^\+8801[3-9]\d{8}$/),
    text: z.string().trim().min(1).max(400).optional(),
    channel: z.enum(['auto', 'android_gateway', 'http_provider']).optional(),
  }).strict(),
  z.object({ action: z.literal('queue'), idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,100}$/), phone: z.string().regex(/^\+8801[3-9]\d{8}$/), text: z.string().min(1).max(1200), simNumber: z.number().int().min(1).max(3).optional(), consentConfirmed: z.literal(true), consentEvidence: z.string().trim().min(5).max(300), orderNo: z.string().trim().min(1).max(64).optional(), eventKey: z.string().trim().min(1).max(48).optional() }).strict(),
  z.object({ action: z.literal('cancel'), id: z.string().uuid() }).strict(),
]);

const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

function state(actor: NonNullable<ReturnType<typeof authorized>>['actor']) {
  const store = readPhase4CStore();
  const routing = getSmsRoutingSettings(store);
  return {
    configured: !!store.smsGatewayCredentials?.encrypted,
    configuredAt: store.smsGatewayCredentials?.updatedAt ?? null,
    httpProviderConfigured: Boolean(routing.httpProviderConfig.endpointUrl.trim()),
    httpApiKeyConfigured: Boolean(readIntegrationSecret('HTTP_SMS_API_KEY')),
    anyChannelReady: hasAnyReadySmsChannel(store),
    routing,
    stopped: store.automationKillSwitchActive || store.emergencyStopActive === true,
    messages: listSmsOutbox(actor).slice(0, 100),
    deliveryLogs: getRecentSmsDeliveryLogs(100),
    workerEnabled: true,
    backgroundEnabled: store.smsBackgroundWorker?.enabled === true,
    automaticEnabled: store.smsStatusAutoSms?.enabled === true,
  };
}

export const GET = backendRoute(async (req: ApiRequest) => {
  const auth = authorized(req); if (!auth) return Response.json({ success: false }, { status: 403, headers });
  return Response.json({ success: true, ...state(auth.actor) }, { headers });
});

const mutate = backendRoute(async (req: ApiRequest, data: z.infer<typeof schema>) => {
  const auth = authorized(req);
  if (!auth || !verifyOriginAndCsrf(req, auth.session).ok) return Response.json({ success: false }, { status: 403, headers });
  if (!checkRateLimit(`android_sms_admin:${auth.actor.userId}`, 30, 60_000).allowed) return Response.json({ success: false }, { status: 429, headers });
  try {
    if (data.action === 'save_routing') {
      const store = readPhase4CStore();
      const prev = getSmsRoutingSettings(store);
      const nextCfg = data.httpProviderConfig ?? prev.httpProviderConfig;
      if (nextCfg.endpointUrl.trim()) {
        const urlCheck = validateHttpSmsEndpointUrl(nextCfg.endpointUrl);
        if (!urlCheck.ok) {
          return Response.json({ success: false, code: 'INVALID_ENDPOINT_URL', errorEn: urlCheck.errorEn }, { status: 400, headers });
        }
      }
      if (data.revokeHttpApiKey) {
        saveOrRevokeEncryptedCredential(auth.actor, { keyName: 'HTTP_SMS_API_KEY', revoke: true });
      } else if (data.httpApiKey && data.httpApiKey.trim().length > 0) {
        const savedKey = saveOrRevokeEncryptedCredential(auth.actor, {
          keyName: 'HTTP_SMS_API_KEY',
          rawSecretValue: data.httpApiKey.trim(),
        });
        if (!savedKey.success) {
          return Response.json({ success: false, code: 'KEY_SAVE_FAILED', errorBn: savedKey.errorBn }, { status: 400, headers });
        }
      }
      const freshStore = readPhase4CStore();
      const mergedEvents = resolveSmsEventToggles({ ...prev.events, ...(data.events ?? {}) });
      freshStore.smsRoutingSettings = {
        androidGatewayEnabled: data.androidGatewayEnabled,
        httpProviderEnabled: data.httpProviderEnabled,
        primaryChannel: data.primaryChannel,
        fallbackEnabled: data.fallbackEnabled,
        events: mergedEvents,
        httpProviderConfig: nextCfg,
      };
      writePhase4CStore(freshStore);
      const audit = readAdminStore();
      appendImmutableAuditLog(audit, {
        actorUserId: auth.actor.userId,
        actorUsername: auth.actor.username,
        actorRole: auth.actor.roleSlug,
        actionCode: 'SMS_ROUTING_SETTINGS_UPDATED',
        targetType: 'system',
        targetId: 'sms_router',
        summaryBn: `SMS রাউটিং আপডেট (${smsChannelLabel(data.primaryChannel)} প্রাইমারি, ফলব্যাক ${data.fallbackEnabled ? 'চালু' : 'বন্ধ'})।`,
        metadata: {
          androidGatewayEnabled: data.androidGatewayEnabled,
          httpProviderEnabled: data.httpProviderEnabled,
          primaryChannel: data.primaryChannel,
          fallbackEnabled: data.fallbackEnabled,
        },
      });
      writeAdminStore(audit);
      return Response.json({ success: true, ...state(auth.actor) }, { headers });
    }
    if (data.action === 'set_status_auto') {
      const store = readPhase4CStore();
      if (data.enabled && (!hasAnyReadySmsChannel(store) || store.automationKillSwitchActive || store.emergencyStopActive === true)) {
        return Response.json({ success: false, code: 'SMS_NOT_READY' }, { status: 409, headers });
      }
      store.smsStatusAutoSms = { enabled: data.enabled, ownerUserId: auth.actor.userId, updatedAt: new Date().toISOString() };
      writePhase4CStore(store);
      const audit = readAdminStore();
      appendImmutableAuditLog(audit, { actorUserId: auth.actor.userId, actorUsername: auth.actor.username, actorRole: auth.actor.roleSlug, actionCode: data.enabled ? 'SMS_STATUS_AUTOMATION_ENABLED' : 'SMS_STATUS_AUTOMATION_DISABLED', targetType: 'system', targetId: 'android_sms_gateway', summaryBn: `Order-status SMS automation ${data.enabled ? 'enabled' : 'disabled'}.`, metadata: { enabled: data.enabled, scope: 'order_status' } });
      writeAdminStore(audit);
      return Response.json({ success: true, ...state(auth.actor) }, { headers });
    }
    if (data.action === 'set_background') {
      const store = readPhase4CStore();
      if (data.enabled && (!hasAnyReadySmsChannel(store) || store.automationKillSwitchActive || store.emergencyStopActive)) {
        return Response.json({ success: false, code: 'SMS_NOT_READY' }, { status: 409, headers });
      }
      store.smsBackgroundWorker = { enabled: data.enabled, ownerUserId: auth.actor.userId, updatedAt: new Date().toISOString() };
      writePhase4CStore(store);
      const audit = readAdminStore();
      appendImmutableAuditLog(audit, { actorUserId: auth.actor.userId, actorUsername: auth.actor.username, actorRole: auth.actor.roleSlug, actionCode: data.enabled ? 'SMS_BACKGROUND_ENABLED' : 'SMS_BACKGROUND_DISABLED', targetType: 'system', targetId: 'android_sms_gateway', summaryBn: 'SMS background worker setting updated.', metadata: { enabled: data.enabled } });
      writeAdminStore(audit);
      return Response.json({ success: true, ...state(auth.actor) }, { headers });
    }
    if (data.action === 'save_credentials' || data.action === 'revoke_credentials') {
      const store = readPhase4CStore();
      if (data.action === 'save_credentials') {
        store.smsGatewayCredentials = { encrypted: encryptSecretAtRest(JSON.stringify({ username: data.username, password: data.password })), updatedAt: new Date().toISOString() };
      } else { delete store.smsGatewayCredentials; if (store.smsBackgroundWorker && !hasAnyReadySmsChannel(store)) store.smsBackgroundWorker.enabled = false; }
      writePhase4CStore(store);
      const audit = readAdminStore();
      appendImmutableAuditLog(audit, { actorUserId: auth.actor.userId, actorUsername: auth.actor.username, actorRole: auth.actor.roleSlug, actionCode: data.action === 'save_credentials' ? 'SMS_GATEWAY_CREDENTIALS_SAVED' : 'SMS_GATEWAY_CREDENTIALS_REVOKED', targetType: 'system', targetId: 'android_sms_gateway', summaryBn: 'SMS gateway credentials updated.', metadata: {} });
      writeAdminStore(audit);
      return Response.json({ success: true, ...state(auth.actor) }, { headers });
    }
    if (data.action === 'queue' || data.action === 'cancel') {
      const message = data.action === 'queue' ? queueManualSms(auth.actor, data) : cancelQueuedSms(auth.actor, data.id);
      return Response.json({ success: true, message, ...state(auth.actor) }, { headers });
    }
    return Response.json({ success: false, code: 'INVALID_REQUEST' }, { status: 400, headers });
  } catch (err) {
    const code = err instanceof Error ? err.message : '';
    const known = ['SMS_INVALID_REQUEST', 'SMS_STOPPED', 'SMS_IDEMPOTENCY_CONFLICT', 'SMS_OUTBOX_FULL', 'SMS_NOT_QUEUED'];
    return Response.json({ success: false, code: known.includes(code) ? code : 'SMS_UNAVAILABLE' }, { status: known.includes(code) ? 409 : 503, headers });
  }
});

export async function POST(req: ApiRequest): Promise<Response> {
  let raw: unknown;
  try { raw = await req.clone().json(); } catch { return Response.json({ success: false }, { status: 400, headers }); }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return Response.json({ success: false, code: 'INVALID_REQUEST' }, { status: 400, headers });
  const data = parsed.data;

  // Test SMS performs outbound network I/O outside runtime persistence transaction.
  if (data.action === 'test_sms') {
    const prep = await withRuntimePersistence(() => {
      const auth = authorized(req);
      if (!auth || !verifyOriginAndCsrf(req, auth.session).ok) return { error: 'FORBIDDEN' as const };
      if (!checkRateLimit(`sms_test:${auth.actor.userId}`, 10, 60_000).allowed) return { error: 'RATE_LIMITED' as const };
      const store = readPhase4CStore();
      if (store.automationKillSwitchActive || store.emergencyStopActive === true) return { error: 'SMS_STOPPED' as const };
      return {
        actor: auth.actor,
        routing: getSmsRoutingSettings(store),
        androidCredentials: decodeAndroidGatewayCredentials(store.smsGatewayCredentials?.encrypted),
        httpApiKey: readIntegrationSecret('HTTP_SMS_API_KEY'),
      };
    });
    if ('error' in prep) {
      const status = prep.error === 'FORBIDDEN' ? 403 : prep.error === 'RATE_LIMITED' ? 429 : 409;
      return Response.json({ success: false, code: prep.error }, { status, headers });
    }

    const forceChannel =
      data.channel === 'android_gateway' || data.channel === 'http_provider' ? data.channel : undefined;
    const testId = `test-${crypto.randomUUID().slice(0, 18)}`;
    const text =
      data.text?.trim() ||
      'টেস্ট SMS: অ্যাডমিন প্যানেলের SMS চ্যানেল ও ফলব্যাক কনফিগারেশন সঠিকভাবে কাজ করছে।';
    const result = await sendRoutedSms({
      message: { id: testId, phone: data.phone, text },
      routing: prep.routing,
      androidCredentials: prep.androidCredentials,
      httpApiKey: prep.httpApiKey,
      forceChannel,
    });

    const snapshot = await withRuntimePersistence(() => {
      const log = recordSmsDeliveryLog(
        {
          orderNo: forceChannel ? `TEST-${forceChannel.toUpperCase()}` : 'TEST-SMS',
          eventKey: 'TEST_SMS',
          recipientMasked: maskPhoneForLog(data.phone),
          primaryChannel: result.primaryChannel,
          channelUsed: result.channelUsed,
          fallbackUsed: result.fallbackUsed,
          primaryFailedReason: result.primaryFailedReason,
          status: result.status,
          providerMessageId: result.providerMessageId ?? null,
          errorEn: result.ok ? null : result.errorEn ?? 'Test SMS failed.',
          attempts: result.attempts,
        },
        prep.actor
      );
      return { log, ...state(prep.actor) };
    });

    return Response.json(
      {
        success: result.ok,
        testResult: {
          ok: result.ok,
          primaryChannel: result.primaryChannel,
          channelUsed: result.channelUsed,
          fallbackUsed: result.fallbackUsed,
          primaryFailedReason: result.primaryFailedReason,
          status: result.status,
          errorEn: result.errorEn ?? null,
          attempts: result.attempts,
        },
        ...snapshot,
      },
      { status: result.ok ? 200 : 400, headers }
    );
  }

  return mutate(req, data);
}
