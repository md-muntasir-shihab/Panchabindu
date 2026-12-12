import { z } from 'zod';
import { ApiRequest } from '@/src/lib/http';
import { backendRoute } from '@/src/lib/db/backend-route';
import { getActorSecurityContext } from '@/src/lib/admin/phase4a-service';
import { readPhase4CStore, writePhase4CStore } from '@/src/lib/admin/phase4c-service';
import { readAdminStore, writeAdminStore, appendImmutableAuditLog } from '@/src/lib/admin/admin-store';
import { canAccessAdminWorkspace } from '@/src/types/permissions';
import { extractAdminSessionTokenFromRequest, verifyAdminSessionToken, verifyOriginAndCsrf, checkRateLimit, encryptSecretAtRest } from '@/src/lib/security/crypto-session';
import { queueManualSms, cancelQueuedSms, listSmsOutbox } from '@/src/lib/notifications/android-sms-outbox';

function authorized(req: ApiRequest) {
  const session = verifyAdminSessionToken(extractAdminSessionTokenFromRequest(req));
  const actor = session && session.purpose !== 'enrollment' ? getActorSecurityContext(session.userId) : null;
  return session && actor && actor.roleSlug === 'super_admin' && session.roleSlug === actor.roleSlug && canAccessAdminWorkspace(actor) ? { actor, session } : null;
}
const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save_credentials'), username: z.string().trim().min(1).max(128).regex(/^[^:\r\n]+$/), password: z.string().min(1).max(512).regex(/^[^\r\n]+$/) }).strict(),
  z.object({ action: z.literal('revoke_credentials') }).strict(),
  z.object({ action: z.literal('set_background'), enabled: z.boolean() }).strict(),
  z.object({ action: z.literal('set_status_auto'), enabled: z.boolean() }).strict(),
  z.object({ action: z.literal('queue'), idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,100}$/), phone: z.string().regex(/^\+8801[3-9]\d{8}$/), text: z.string().min(1).max(1200), simNumber: z.number().int().min(1).max(3).optional(), consentConfirmed: z.literal(true), consentEvidence: z.string().trim().min(5).max(300) }).strict(),
  z.object({ action: z.literal('cancel'), id: z.string().uuid() }).strict(),
]);
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
function state(actor: NonNullable<ReturnType<typeof authorized>>['actor']) {
  const store = readPhase4CStore();
  return { configured: !!store.smsGatewayCredentials?.encrypted, configuredAt: store.smsGatewayCredentials?.updatedAt ?? null, stopped: store.automationKillSwitchActive || store.emergencyStopActive === true, messages: listSmsOutbox(actor).slice(0, 100), workerEnabled: true, backgroundEnabled: store.smsBackgroundWorker?.enabled === true, automaticEnabled: store.smsStatusAutoSms?.enabled === true };
}
export const GET = backendRoute(async (req: ApiRequest) => {
  const auth = authorized(req); if (!auth) return Response.json({ success: false }, { status: 403, headers });
  return Response.json({ success: true, ...state(auth.actor) }, { headers });
});
export const POST = backendRoute(async (req: ApiRequest) => {
  const auth = authorized(req);
  if (!auth || !verifyOriginAndCsrf(req, auth.session).ok) return Response.json({ success: false }, { status: 403, headers });
  if (!checkRateLimit(`android_sms_admin:${auth.actor.userId}`, 30, 60_000).allowed) return Response.json({ success: false }, { status: 429, headers });
  let raw: unknown; try { raw = await req.json(); } catch { return Response.json({ success: false }, { status: 400, headers }); }
  const parsed = schema.safeParse(raw); if (!parsed.success) return Response.json({ success: false, code: 'INVALID_REQUEST' }, { status: 400, headers });
  const data = parsed.data;
  try {
    if (data.action === 'set_status_auto') {
      const store = readPhase4CStore();
      if (data.enabled && (!store.smsGatewayCredentials?.encrypted?.startsWith('enc:v1:') || store.automationKillSwitchActive || store.emergencyStopActive === true)) return Response.json({ success: false, code: 'SMS_NOT_READY' }, { status: 409, headers });
      store.smsStatusAutoSms = { enabled: data.enabled, ownerUserId: auth.actor.userId, updatedAt: new Date().toISOString() };
      writePhase4CStore(store);
      const audit = readAdminStore();
      appendImmutableAuditLog(audit, { actorUserId: auth.actor.userId, actorUsername: auth.actor.username, actorRole: auth.actor.roleSlug, actionCode: data.enabled ? 'SMS_STATUS_AUTOMATION_ENABLED' : 'SMS_STATUS_AUTOMATION_DISABLED', targetType: 'system', targetId: 'android_sms_gateway', summaryBn: `Order-status SMS automation ${data.enabled ? 'enabled' : 'disabled'}.`, metadata: { enabled: data.enabled, scope: 'order_status' } });
      writeAdminStore(audit);
      return Response.json({ success: true, ...state(auth.actor) }, { headers });
    }
    if (data.action === 'set_background') {
      const store = readPhase4CStore();
      if (data.enabled && (!store.smsGatewayCredentials?.encrypted || store.automationKillSwitchActive || store.emergencyStopActive)) return Response.json({ success: false, code: 'SMS_NOT_READY' }, { status: 409, headers });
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
      } else { delete store.smsGatewayCredentials; if (store.smsBackgroundWorker) store.smsBackgroundWorker.enabled = false; }
      writePhase4CStore(store);
      const audit = readAdminStore();
      appendImmutableAuditLog(audit, { actorUserId: auth.actor.userId, actorUsername: auth.actor.username, actorRole: auth.actor.roleSlug, actionCode: data.action === 'save_credentials' ? 'SMS_GATEWAY_CREDENTIALS_SAVED' : 'SMS_GATEWAY_CREDENTIALS_REVOKED', targetType: 'system', targetId: 'android_sms_gateway', summaryBn: 'SMS gateway credentials updated.', metadata: {} });
      writeAdminStore(audit);
      return Response.json({ success: true, ...state(auth.actor) }, { headers });
    }
    const message = data.action === 'queue' ? queueManualSms(auth.actor, data) : cancelQueuedSms(auth.actor, data.id);
    return Response.json({ success: true, message, ...state(auth.actor) }, { headers });
  } catch (err) {
    const code = err instanceof Error ? err.message : '';
    const known = ['SMS_INVALID_REQUEST', 'SMS_STOPPED', 'SMS_IDEMPOTENCY_CONFLICT', 'SMS_OUTBOX_FULL', 'SMS_NOT_QUEUED'];
    return Response.json({ success: false, code: known.includes(code) ? code : 'SMS_UNAVAILABLE' }, { status: known.includes(code) ? 409 : 503, headers });
  }
});
