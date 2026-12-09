/** One queued message per authenticated scheduler invocation; disabled by default. */
import crypto from 'node:crypto';
import { z } from 'zod';
import { ApiRequest } from '@/src/lib/http';
import { withRuntimePersistence } from '@/src/lib/db/runtime-persistence';
import { getActorSecurityContext } from '@/src/lib/admin/phase4a-service';
import { readPhase4CStore } from '@/src/lib/admin/phase4c-service';
import { canAccessAdminWorkspace } from '@/src/types/permissions';
import { decryptSecretAtRest } from '@/src/lib/security/crypto-session';
import { claimQueuedSms, listSmsOutbox, recordSmsAttempt, cancelClaimBeforeSend } from '@/src/lib/notifications/android-sms-outbox';
import { enqueueGatewaySms } from '@/src/lib/notifications/android-sms-gateway';
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
function isAuthorized(req: ApiRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || secret.length < 24) return false;
  const expected = Buffer.from(`Bearer ${secret}`); const supplied = Buffer.from(req.headers.get('authorization') ?? '');
  return expected.length === supplied.length && crypto.timingSafeEqual(expected, supplied);
}
/** The cron route must not be wrapped in backendRoute: the network call occurs between commits. */
export async function GET(req: ApiRequest): Promise<Response> {
  if (!isAuthorized(req)) return Response.json({ success: false }, { status: 401, headers });
  try {
    const claim = await withRuntimePersistence(() => {
      const store = readPhase4CStore(); const config = store.smsBackgroundWorker;
      if (config?.enabled !== true || typeof config.ownerUserId !== 'string' || typeof config.updatedAt !== 'string' || store.automationKillSwitchActive !== false || store.emergencyStopActive === true) return null;
      const actor = getActorSecurityContext(config.ownerUserId);
      if (!actor || actor.roleSlug !== 'super_admin' || !canAccessAdminWorkspace(actor)) return null;
      const encrypted = store.smsGatewayCredentials?.encrypted;
      if (!encrypted?.startsWith('enc:v1:')) return null;
      const credentials = z.object({ username: z.string().min(1).max(128).regex(/^[^:\r\n]+$/), password: z.string().min(1).max(512).regex(/^[^\r\n]+$/) }).strict().parse(JSON.parse(decryptSecretAtRest(encrypted)));
      const next = listSmsOutbox(actor).reverse().find((item) => item.status === 'queued');
      if (!next) return null;
      const message = claimQueuedSms(actor, next.id);
      return { actor, encrypted, credentials, message, configuredAt: config.updatedAt };
    });
    if (!claim) return Response.json({ success: true, processed: 0 }, { headers });
    const ready = await withRuntimePersistence(() => {
      const store = readPhase4CStore(); const config = store.smsBackgroundWorker;
      const actor = config && getActorSecurityContext(config.ownerUserId);
      const allowed = config?.enabled === true && config.updatedAt === claim.configuredAt && actor?.userId === claim.actor.userId && actor.roleSlug === 'super_admin' && canAccessAdminWorkspace(actor) && !store.automationKillSwitchActive && !store.emergencyStopActive && store.smsGatewayCredentials?.encrypted === claim.encrypted;
      if (!allowed) cancelClaimBeforeSend(claim.actor, claim.message.id);
      return allowed;
    });
    if (!ready) return Response.json({ success: true, processed: 0 }, { headers });
    const result = await enqueueGatewaySms(claim.credentials, claim.message);
    try {
      await withRuntimePersistence(() => recordSmsAttempt(claim.actor, claim.message.id, result));
      return Response.json({ success: true, processed: 1 }, { headers });
    } catch { return Response.json({ success: false, code: 'SMS_RESULT_NOT_RECORDED' }, { status: 503, headers }); }
  } catch { return Response.json({ success: false, code: 'SMS_UNAVAILABLE' }, { status: 503, headers }); }
}
