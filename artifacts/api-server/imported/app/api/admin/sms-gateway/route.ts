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
import {
  listGatewayDevices,
  normalizeBdPhoneToE164,
  resolveGatewayEndpoints,
  type GatewayCredentials,
} from '@/src/lib/notifications/android-sms-gateway';
import { validateHttpSmsEndpointUrl } from '@/src/lib/notifications/http-sms-provider';
import {
  clearMisconfiguredHttpSmsEndpointIfPresent,
  decodeAndroidGatewayCredentials,
  getAndroidGatewayPublicMeta,
  getRecentSmsDeliveryLogs,
  getSmsRoutingSettings,
  hasAnyReadySmsChannel,
  isMisconfiguredThirdPartySmsUrl,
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
  z.object({
    action: z.literal('save_credentials'),
    username: z.string().trim().max(128).regex(/^[^:\r\n]*$/).optional(),
    password: z.string().max(512).regex(/^[^\r\n]*$/).optional(),
    serverMode: z.enum(['cloud', 'private']).optional(),
    serverUrl: z.string().trim().max(500).optional(),
    deviceId: z.string().trim().max(128).regex(/^[A-Za-z0-9_.:-]*$/).optional(),
    defaultSimNumber: z.number().int().min(1).max(3).nullable().optional(),
  }).strict(),
  z.object({ action: z.literal('revoke_credentials') }).strict(),
  z.object({ action: z.literal('clear_http_endpoint') }).strict(),
  z.object({ action: z.literal('resume_kill_switch') }).strict(),
  z.object({
    action: z.literal('test_connection'),
    username: z.string().trim().max(128).regex(/^[^:\r\n]*$/).optional(),
    password: z.string().max(512).regex(/^[^\r\n]*$/).optional(),
    serverMode: z.enum(['cloud', 'private']).optional(),
    serverUrl: z.string().trim().max(500).optional(),
  }).strict(),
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
    phone: z.string().trim().min(1).max(32),
    text: z.string().trim().min(1).max(400).optional(),
    channel: z.enum(['auto', 'android_gateway', 'http_provider']).optional(),
    simNumber: z.number().int().min(1).max(3).optional(),
  }).strict(),
  z.object({
    action: z.literal('queue'),
    idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),
    phone: z.string().trim().min(1).max(32),
    text: z.string().min(1).max(1200),
    simNumber: z.number().int().min(1).max(3).optional(),
    consentConfirmed: z.literal(true),
    consentEvidence: z.string().trim().min(5).max(300),
    orderNo: z.string().trim().min(1).max(64).optional(),
    eventKey: z.string().trim().min(1).max(48).optional(),
  }).strict(),
  z.object({ action: z.literal('cancel'), id: z.string().uuid() }).strict(),
]);

const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

function state(actor: NonNullable<ReturnType<typeof authorized>>['actor'], clearedMisconfiguredHttpUrl: string | null = null) {
  const store = readPhase4CStore();
  const routing = getSmsRoutingSettings(store);
  const httpUrl = routing.httpProviderConfig.endpointUrl.trim();
  const httpMisconfigured = isMisconfiguredThirdPartySmsUrl(httpUrl);
  const hasEncryptedGatewayCreds = Boolean(store.smsGatewayCredentials?.encrypted);
  const decodedGatewayCreds = hasEncryptedGatewayCreds
    ? decodeAndroidGatewayCredentials(store.smsGatewayCredentials?.encrypted)
    : null;
  const androidConfigured = Boolean(decodedGatewayCreds);
  return {
    configured: androidConfigured,
    credentialsKeyMismatch: hasEncryptedGatewayCreds && !androidConfigured,
    configuredAt: store.smsGatewayCredentials?.updatedAt ?? null,
    gatewayMeta: getAndroidGatewayPublicMeta(store),
    httpProviderConfigured: Boolean(httpUrl) && !httpMisconfigured,
    httpProviderMisconfigured: httpMisconfigured,
    clearedMisconfiguredHttpUrl,
    httpApiKeyConfigured: Boolean(readIntegrationSecret('HTTP_SMS_API_KEY')),
    anyChannelReady: hasAnyReadySmsChannel(store),
    routing,
    stopped: store.automationKillSwitchActive || store.emergencyStopActive === true,
    killSwitchActive: store.automationKillSwitchActive === true,
    emergencyStopActive: store.emergencyStopActive === true,
    messages: listSmsOutbox(actor).slice(0, 100),
    deliveryLogs: getRecentSmsDeliveryLogs(100),
    workerEnabled: true,
    backgroundEnabled: store.smsBackgroundWorker?.enabled === true,
    automaticEnabled: store.smsStatusAutoSms?.enabled === true,
  };
}

export const GET = backendRoute(async (req: ApiRequest) => {
  const auth = authorized(req);
  if (!auth) return Response.json({ success: false }, { status: 403, headers });
  const clearedUrl = clearMisconfiguredHttpSmsEndpointIfPresent(readPhase4CStore());
  return Response.json({ success: true, ...state(auth.actor, clearedUrl) }, { headers });
});

const mutate = backendRoute(async (req: ApiRequest, data: z.infer<typeof schema>) => {
  const auth = authorized(req);
  if (!auth || !verifyOriginAndCsrf(req, auth.session).ok) return Response.json({ success: false }, { status: 403, headers });
  if (!checkRateLimit(`android_sms_admin:${auth.actor.userId}`, 30, 60_000).allowed) return Response.json({ success: false }, { status: 429, headers });
  try {
    if (data.action === 'clear_http_endpoint') {
      const store = readPhase4CStore();
      if (store.smsRoutingSettings) {
        store.smsRoutingSettings = {
          ...store.smsRoutingSettings,
          httpProviderEnabled: false,
          httpProviderConfig: {
            ...store.smsRoutingSettings.httpProviderConfig,
            endpointUrl: '',
          },
        };
      }
      if (store.encryptedCredentialsVault?.HTTP_SMS_GATEWAY_URL) {
        delete store.encryptedCredentialsVault.HTTP_SMS_GATEWAY_URL;
      }
      writePhase4CStore(store);
      return Response.json({ success: true, ...state(auth.actor) }, { headers });
    }
    if (data.action === 'resume_kill_switch') {
      const store = readPhase4CStore();
      if (store.emergencyStopActive === true) {
        return Response.json(
          {
            success: false,
            code: 'EMERGENCY_STOP_ACTIVE',
            errorEn: 'Global Emergency Stop is active in Security. Disable Emergency Stop there first.',
            errorBn: 'Security প্যানেলে Global Emergency Stop চালু আছে। আগে সেটি বন্ধ করুন।',
          },
          { status: 409, headers }
        );
      }
      store.automationKillSwitchActive = false;
      writePhase4CStore(store);
      const audit = readAdminStore();
      appendImmutableAuditLog(audit, {
        actorUserId: auth.actor.userId,
        actorUsername: auth.actor.username,
        actorRole: auth.actor.roleSlug,
        actionCode: 'AUTOMATION_KILL_SWITCH_RESUMED',
        targetType: 'system',
        targetId: 'android_sms_gateway',
        summaryBn: 'SMS ও অটোমেশন কিল-সুইচ পুনরায় সচল করা হয়েছে।',
        metadata: { scope: 'sms_gateway' },
      });
      writeAdminStore(audit);
      return Response.json({ success: true, ...state(auth.actor) }, { headers });
    }
    if (data.action === 'save_routing') {
      const store = readPhase4CStore();
      const prev = getSmsRoutingSettings(store);
      const nextCfg = data.httpProviderConfig ?? prev.httpProviderConfig;
      if (nextCfg.endpointUrl.trim()) {
        if (isMisconfiguredThirdPartySmsUrl(nextCfg.endpointUrl)) {
          return Response.json(
            {
              success: false,
              code: 'ANDROID_GATEWAY_URL_IN_THIRD_PARTY',
              errorEn:
                'api.sms-gate.app belongs in Phone SMS Gateway (Basic Auth), not Third-Party HTTP SMS Provider. Do not use /mobile/v1.',
              errorBn:
                'api.sms-gate.app হলো Phone SMS Gateway (Basic Auth) URL — এটা Third-Party API ঘরে দেবেন না। /mobile/v1 ব্যবহার করবেন না।',
            },
            { status: 400, headers }
          );
        }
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
        const stopped = store.automationKillSwitchActive || store.emergencyStopActive === true;
        return Response.json(
          {
            success: false,
            code: stopped ? 'SMS_STOPPED' : 'SMS_NOT_READY',
            errorEn: stopped
              ? 'SMS Kill-Switch or Emergency Stop is active. Resume sending before enabling Auto-SMS.'
              : 'Configure and enable at least one SMS channel before enabling Auto-SMS.',
            errorBn: stopped
              ? 'SMS কিল-সুইচ বা Emergency Stop চালু থাকায় Auto-SMS চালু করা যাচ্ছে না।'
              : 'Auto-SMS চালু করার আগে অন্তত একটি SMS চ্যানেল কনফিগার ও সক্রিয় করুন।',
          },
          { status: 409, headers }
        );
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
        const stopped = store.automationKillSwitchActive || store.emergencyStopActive === true;
        return Response.json(
          {
            success: false,
            code: stopped ? 'SMS_STOPPED' : 'SMS_NOT_READY',
            errorEn: stopped
              ? 'SMS Kill-Switch or Emergency Stop is active. Resume sending first.'
              : 'Configure and enable at least one SMS channel before enabling the background worker.',
            errorBn: stopped
              ? 'SMS কিল-সুইচ বা Emergency Stop চালু থাকায় Background Worker চালু করা যাচ্ছে না।'
              : 'Background Worker চালু করার আগে অন্তত একটি SMS চ্যানেল কনফিগার করুন।',
          },
          { status: 409, headers }
        );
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
        const existing = decodeAndroidGatewayCredentials(store.smsGatewayCredentials?.encrypted);
        const username = data.username?.trim() || existing?.username || '';
        const password = data.password || existing?.password || '';
        if (!username || !password) {
          return Response.json(
            {
              success: false,
              code: 'CREDENTIALS_REQUIRED',
              errorEn: 'Username and password are required.',
              errorBn: 'Username ও password উভয়ই দিন।',
            },
            { status: 400, headers }
          );
        }
        const serverMode = data.serverMode ?? existing?.serverMode ?? 'cloud';
        const rawServerUrl = data.serverUrl !== undefined ? data.serverUrl.trim() : (existing?.serverUrl ?? '');
        const resolved = resolveGatewayEndpoints({ serverMode, serverUrl: serverMode === 'private' ? rawServerUrl : undefined });
        if (!resolved.ok) {
          return Response.json(
            {
              success: false,
              code: resolved.reason.toUpperCase(),
              errorEn: resolved.errorEn,
              errorBn: resolved.errorBn,
            },
            { status: 400, headers }
          );
        }
        const deviceId = data.deviceId !== undefined ? data.deviceId.trim() : (existing?.deviceId ?? '');
        const defaultSimNumber =
          data.defaultSimNumber === null
            ? undefined
            : data.defaultSimNumber !== undefined
            ? data.defaultSimNumber
            : existing?.defaultSimNumber;

        const payload: GatewayCredentials = {
          username,
          password,
          ...(serverMode === 'private' ? { serverMode: 'private' as const, serverUrl: rawServerUrl } : {}),
          ...(deviceId ? { deviceId } : {}),
          ...(defaultSimNumber ? { defaultSimNumber } : {}),
        };
        store.smsGatewayCredentials = {
          encrypted: encryptSecretAtRest(JSON.stringify(payload)),
          updatedAt: new Date().toISOString(),
        };
      } else {
        delete store.smsGatewayCredentials;
        if (store.smsBackgroundWorker && !hasAnyReadySmsChannel(store)) store.smsBackgroundWorker.enabled = false;
      }
      writePhase4CStore(store);
      const audit = readAdminStore();
      appendImmutableAuditLog(audit, {
        actorUserId: auth.actor.userId,
        actorUsername: auth.actor.username,
        actorRole: auth.actor.roleSlug,
        actionCode: data.action === 'save_credentials' ? 'SMS_GATEWAY_CREDENTIALS_SAVED' : 'SMS_GATEWAY_CREDENTIALS_REVOKED',
        targetType: 'system',
        targetId: 'android_sms_gateway',
        summaryBn: data.action === 'save_credentials' ? 'SMS gateway credentials updated.' : 'SMS gateway credentials revoked.',
        metadata: {},
      });
      writeAdminStore(audit);
      return Response.json({ success: true, ...state(auth.actor) }, { headers });
    }
    if (data.action === 'queue' || data.action === 'cancel') {
      if (data.action === 'queue') {
        const normalizedPhone = normalizeBdPhoneToE164(data.phone);
        if (!normalizedPhone) {
          return Response.json(
            {
              success: false,
              code: 'INVALID_PHONE',
              errorEn: 'Enter a valid Bangladesh phone number (01XXXXXXXXX or +8801XXXXXXXXX).',
              errorBn: 'সঠিক বাংলাদেশি মোবাইল নম্বর দিন (01XXXXXXXXX বা +8801XXXXXXXXX)।',
            },
            { status: 400, headers }
          );
        }
        const message = queueManualSms(auth.actor, { ...data, phone: normalizedPhone });
        return Response.json({ success: true, message, ...state(auth.actor) }, { headers });
      }
      const message = cancelQueuedSms(auth.actor, data.id);
      return Response.json({ success: true, message, ...state(auth.actor) }, { headers });
    }
    return Response.json({ success: false, code: 'INVALID_REQUEST' }, { status: 400, headers });
  } catch (err) {
    const code = err instanceof Error ? err.message : '';
    const known = ['SMS_INVALID_REQUEST', 'SMS_STOPPED', 'SMS_IDEMPOTENCY_CONFLICT', 'SMS_OUTBOX_FULL', 'SMS_NOT_QUEUED'];
    const msgMap: Record<string, { en: string; bn: string }> = {
      SMS_STOPPED: {
        en: 'SMS sending is currently paused by Kill-Switch or Emergency Stop.',
        bn: 'কিল-সুইচ বা Emergency Stop চালু থাকায় SMS পাঠানো বন্ধ আছে।',
      },
      SMS_INVALID_REQUEST: {
        en: 'Invalid SMS queue request (check BD phone, consent note, or message length).',
        bn: 'SMS কিউ তথ্য সঠিক নয় (মোবাইল নম্বর, সম্মতি নোট বা টেক্সট যাচাই করুন)।',
      },
      SMS_IDEMPOTENCY_CONFLICT: {
        en: 'Duplicate request key conflict. Refresh and queue again.',
        bn: 'একই request key আগে ব্যবহৃত হয়েছে। রিফ্রেশ করে আবার চেষ্টা করুন।',
      },
      SMS_OUTBOX_FULL: {
        en: 'SMS outbox limit reached.',
        bn: 'SMS আউটবক্সের সীমা পূর্ণ হয়েছে।',
      },
      SMS_NOT_QUEUED: {
        en: 'This SMS is no longer in queued state.',
        bn: 'এই SMS-টি আর queued অবস্থায় নেই।',
      },
    };
    const resolvedCode = known.includes(code) ? code : 'SMS_UNAVAILABLE';
    const detail = msgMap[resolvedCode];
    return Response.json(
      {
        success: false,
        code: resolvedCode,
        ...(detail ? { errorEn: detail.en, errorBn: detail.bn } : {}),
      },
      { status: known.includes(code) ? 409 : 503, headers }
    );
  }
});

export async function POST(req: ApiRequest): Promise<Response> {
  let raw: unknown;
  try { raw = await req.clone().json(); } catch { return Response.json({ success: false }, { status: 400, headers }); }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return Response.json({ success: false, code: 'INVALID_REQUEST' }, { status: 400, headers });
  const data = parsed.data;

  // Read-only device & credentials check runs outside runtime persistence transaction.
  if (data.action === 'test_connection') {
    const prep = await withRuntimePersistence(() => {
      const auth = authorized(req);
      if (!auth || !verifyOriginAndCsrf(req, auth.session).ok) return { error: 'FORBIDDEN' as const };
      if (!checkRateLimit(`sms_conn_test:${auth.actor.userId}`, 15, 60_000).allowed) return { error: 'RATE_LIMITED' as const };
      const store = readPhase4CStore();
      const saved = decodeAndroidGatewayCredentials(store.smsGatewayCredentials?.encrypted);
      const username = data.username?.trim() || saved?.username || '';
      const password = data.password || saved?.password || '';
      const serverMode = data.serverMode ?? saved?.serverMode ?? 'cloud';
      const serverUrl = data.serverUrl !== undefined ? data.serverUrl.trim() : (saved?.serverUrl ?? '');
      return { username, password, serverMode, serverUrl };
    });
    if ('error' in prep) {
      return Response.json({ success: false, code: prep.error }, { status: prep.error === 'FORBIDDEN' ? 403 : 429, headers });
    }
    if (!prep.username || !prep.password) {
      return Response.json(
        {
          success: false,
          code: 'CREDENTIALS_REQUIRED',
          errorEn: 'Enter username and password first (or save credentials).',
          errorBn: 'আগে username ও password দিন অথবা ক্রেডেনশিয়াল সংরক্ষণ করুন।',
        },
        { status: 400, headers }
      );
    }
    const endpoint = resolveGatewayEndpoints({
      serverMode: prep.serverMode,
      serverUrl: prep.serverMode === 'private' ? prep.serverUrl : undefined,
    });
    if (!endpoint.ok) {
      return Response.json(
        {
          success: false,
          code: endpoint.reason.toUpperCase(),
          errorEn: endpoint.errorEn,
          errorBn: endpoint.errorBn,
        },
        { status: 400, headers }
      );
    }
    const check = await listGatewayDevices({
      username: prep.username,
      password: prep.password,
      serverMode: prep.serverMode,
      serverUrl: prep.serverMode === 'private' ? prep.serverUrl : undefined,
    });
    if (check.kind === 'ok') {
      return Response.json(
        {
          success: true,
          devices: check.devices,
          endpointUrl: check.endpointUrl,
        },
        { headers }
      );
    }
    const statusLabel = check.httpStatus ? ` (HTTP ${check.httpStatus})` : '';
    const detailSuffix = check.detail ? `: ${check.detail}` : '';
    const msg =
      check.kind === 'rejected'
        ? check.reason === 'unauthorized'
          ? {
              en: `Rejected username or password${statusLabel || ' (401/403)'}${detailSuffix || '. Check credentials in the Android app.'}`,
              bn: `Username বা password ভুল${statusLabel || ' (401/403)'}। Android অ্যাপের Cloud/Server সেটিংস মিলিয়ে নিন।`,
            }
          : check.reason === 'mobile_endpoint_not_supported'
          ? {
              en: 'Do not use /mobile/v1. Enter only your server root URL.',
              bn: '/mobile/v1 দেবেন না। শুধু সার্ভারের মূল URL দিন।',
            }
          : {
              en: `Invalid or unreachable server URL${statusLabel}${detailSuffix}`,
              bn: `সার্ভার URL সঠিক নয় বা পৌঁছানো যায়নি${statusLabel}।`,
            }
        : check.httpStatus === 404
        ? {
            en: `Gateway returned 404 Not Found at /3rdparty/v1/devices${detailSuffix}. Verify Private Server URL base path.`,
            bn: `গেটওয়ে /3rdparty/v1/devices পাথে 404 পাওয়া গেছে। Private সার্ভার URL যাচাই করুন।`,
          }
        : {
            en: `Could not reach gateway (${check.reason}${statusLabel})${detailSuffix}`,
            bn: `গেটওয়েতে সংযোগ করা যায়নি (${check.reason}${statusLabel})${detailSuffix}`,
          };
    return Response.json(
      { success: false, code: check.reason.toUpperCase(), httpStatus: check.httpStatus ?? null, errorEn: msg.en, errorBn: msg.bn },
      { status: 400, headers }
    );
  }

  // Test SMS performs outbound network I/O outside runtime persistence transaction.
  if (data.action === 'test_sms') {
    const normalizedPhone = normalizeBdPhoneToE164(data.phone);
    if (!normalizedPhone) {
      return Response.json(
        {
          success: false,
          code: 'INVALID_PHONE',
          errorEn: 'Enter a valid Bangladesh phone number (01XXXXXXXXX or +8801XXXXXXXXX).',
          errorBn: 'সঠিক বাংলাদেশি মোবাইল নম্বর দিন (01XXXXXXXXX বা +8801XXXXXXXXX)।',
        },
        { status: 400, headers }
      );
    }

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
      return Response.json(
        {
          success: false,
          code: prep.error,
          ...(prep.error === 'SMS_STOPPED'
            ? {
                errorEn: 'SMS sending is currently paused by Kill-Switch or Emergency Stop.',
                errorBn: 'কিল-সুইচ বা Emergency Stop চালু থাকায় টেস্ট SMS পাঠানো যায়নি।',
              }
            : {}),
        },
        { status, headers }
      );
    }

    const forceChannel =
      data.channel === 'android_gateway' || data.channel === 'http_provider' ? data.channel : undefined;
    const testId = `test-${crypto.randomUUID().slice(0, 18)}`;
    const text =
      data.text?.trim() ||
      'টেস্ট SMS: অ্যাডমিন প্যানেলের SMS চ্যানেল ও ফলব্যাক কনফিগারেশন সঠিকভাবে কাজ করছে।';
    const result = await sendRoutedSms({
      message: { id: testId, phone: normalizedPhone, text, ...(data.simNumber ? { simNumber: data.simNumber } : {}) },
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
          recipientMasked: maskPhoneForLog(normalizedPhone),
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
