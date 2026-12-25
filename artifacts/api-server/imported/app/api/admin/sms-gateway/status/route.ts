/** Authenticated, read-only provider lookup followed by a separate status commit. */
import { z } from 'zod';
import { ApiRequest } from '@/src/lib/http';
import { withRuntimePersistence } from '@/src/lib/db/runtime-persistence';
import { getActorSecurityContext } from '@/src/lib/admin/phase4a-service';
import { readPhase4CStore, writePhase4CStore } from '@/src/lib/admin/phase4c-service';
import { canAccessAdminWorkspace } from '@/src/types/permissions';
import { extractAdminSessionTokenFromRequest, verifyAdminSessionToken, verifyOriginAndCsrf, checkRateLimit, decryptSecretAtRest } from '@/src/lib/security/crypto-session';
import { listSmsOutbox, markInterruptedSmsUnknown, reconcileUnknownSms, refreshSmsStatus } from '@/src/lib/notifications/android-sms-outbox';
import { getGatewaySmsState } from '@/src/lib/notifications/android-sms-gateway';
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
function authorize(req: ApiRequest) {
  const session = verifyAdminSessionToken(extractAdminSessionTokenFromRequest(req));
  const actor = session && session.purpose !== 'enrollment' ? getActorSecurityContext(session.userId) : null;
  return session && actor && session.roleSlug === actor.roleSlug && actor.roleSlug === 'super_admin' && canAccessAdminWorkspace(actor) && verifyOriginAndCsrf(req, session).ok ? actor : null;
}
export async function POST(req: ApiRequest): Promise<Response> {
  try {
    const text = await req.text();
    if (Buffer.byteLength(text) > 4096) return Response.json({ success: false }, { status: 413, headers });
    let value: unknown; try { value = JSON.parse(text); } catch { return Response.json({ success: false }, { status: 400, headers }); }
    const body = z.object({ id: z.string().uuid() }).strict().safeParse(value);
    if (!body.success) return Response.json({ success: false }, { status: 400, headers });
    const id = body.data.id;
    const lookup = await withRuntimePersistence(() => {
      const actor = authorize(req); if (!actor) throw new Error('SMS_FORBIDDEN');
      if (!checkRateLimit(`sms_status:${actor.userId}`, 30, 60_000).allowed) throw new Error('SMS_RATE_LIMIT');
      const store = readPhase4CStore();
      if (store.emergencyStopActive) throw new Error('SMS_STOPPED');
      const encrypted = store.smsGatewayCredentials?.encrypted;
      if (!encrypted?.startsWith('enc:v1:')) throw new Error('SMS_NOT_CONFIGURED');
      const credentials = z.object({ username: z.string().min(1).max(128), password: z.string().min(1).max(512) }).strict().parse(JSON.parse(decryptSecretAtRest(encrypted)));
      let entry = listSmsOutbox(actor).find((item) => item.id === id);
      if (!entry) throw new Error('SMS_NOT_FOUND');
      if (entry.status === 'dispatching') entry = markInterruptedSmsUnknown(actor, id);
      if (!['accepted', 'sent', 'unknown'].includes(entry.status)) throw new Error('SMS_NOT_REFRESHABLE');
      return { actor, credentials, status: entry.status, encrypted };
    });
    const result = await getGatewaySmsState(lookup.credentials, id);
    const message = await withRuntimePersistence(() => {
      const actor = authorize(req); const store = readPhase4CStore();
      if (!actor || actor.userId !== lookup.actor.userId || store.emergencyStopActive || store.smsGatewayCredentials?.encrypted !== lookup.encrypted) throw new Error('SMS_FORBIDDEN');
      const updated = lookup.status === 'unknown' ? reconcileUnknownSms(actor, id, result) : refreshSmsStatus(actor, id, result);
      const freshStore = readPhase4CStore();
      const matchingLog = freshStore.messageLogs.find((item) => item.outboxId === id);
      if (matchingLog) {
        matchingLog.gatewayStatus = updated.status;
        if (updated.status === 'accepted' || updated.status === 'sent' || updated.status === 'delivered') {
          matchingLog.status = 'sent';
          matchingLog.errorReason = null;
        } else if (updated.status === 'failed' || updated.status === 'cancelled' || updated.status === 'unknown') {
          matchingLog.status = 'blocked_not_connected';
        }
        writePhase4CStore(freshStore);
      }
      return updated;
    });
    return Response.json({ success: true, message }, { headers });
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    const known = ['SMS_FORBIDDEN', 'SMS_RATE_LIMIT', 'SMS_STOPPED', 'SMS_NOT_CONFIGURED', 'SMS_NOT_FOUND', 'SMS_NOT_REFRESHABLE', 'SMS_CLAIM_STILL_ACTIVE', 'SMS_RECONCILIATION_INCONCLUSIVE', 'SMS_CONFLICT_REQUIRES_MANUAL_REVIEW'];
    return Response.json({ success: false, code: known.includes(code) ? code : 'SMS_UNAVAILABLE' }, { status: code === 'SMS_FORBIDDEN' ? 403 : code === 'SMS_RATE_LIMIT' ? 429 : known.includes(code) ? 409 : 503, headers });
  }
}
