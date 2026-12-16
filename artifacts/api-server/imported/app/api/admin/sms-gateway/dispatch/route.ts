/** Manual worker. Separate committed transactions surround the external side effect. */
import { z } from 'zod';
import { ApiRequest } from '@/src/lib/http';
import { withRuntimePersistence } from '@/src/lib/db/runtime-persistence';
import { getActorSecurityContext } from '@/src/lib/admin/phase4a-service';
import { readIntegrationSecret, readPhase4CStore } from '@/src/lib/admin/phase4c-service';
import { canAccessAdminWorkspace } from '@/src/types/permissions';
import { extractAdminSessionTokenFromRequest, verifyAdminSessionToken, verifyOriginAndCsrf, checkRateLimit } from '@/src/lib/security/crypto-session';
import { claimQueuedSms, recordRoutedSmsAttempt, cancelClaimBeforeSend } from '@/src/lib/notifications/android-sms-outbox';
import {
  decodeAndroidGatewayCredentials,
  getSmsRoutingSettings,
  hasAnyReadySmsChannel,
  maskPhoneForLog,
  recordSmsDeliveryLog,
  sendRoutedSms,
} from '@/src/lib/notifications/sms-router';

const schema = z.object({ id: z.string().uuid() }).strict();
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
function authorized(req: ApiRequest) {
  const session = verifyAdminSessionToken(extractAdminSessionTokenFromRequest(req));
  const actor = session && session.purpose !== 'enrollment' ? getActorSecurityContext(session.userId) : null;
  return session && actor && session.roleSlug === actor.roleSlug && actor.roleSlug === 'super_admin' && canAccessAdminWorkspace(actor) && verifyOriginAndCsrf(req, session).ok ? actor : null;
}

export async function POST(req: ApiRequest): Promise<Response> {
  try {
    const raw = await req.text();
    if (Buffer.byteLength(raw) > 4096) return Response.json({ success: false }, { status: 413, headers });
    let value: unknown; try { value = JSON.parse(raw); } catch { return Response.json({ success: false }, { status: 400, headers }); }
    const body = schema.safeParse(value); if (!body.success) return Response.json({ success: false }, { status: 400, headers });
    const id = body.data.id;
    // Do not send until this transaction (including claim and rate limit) has committed.
    const claim = await withRuntimePersistence(() => {
      const actor = authorized(req);
      if (!actor) throw new Error('SMS_FORBIDDEN');
      if (!checkRateLimit(`sms_dispatch:${actor.userId}`, 10, 60_000).allowed) throw new Error('SMS_RATE_LIMIT');
      const store = readPhase4CStore();
      if (!hasAnyReadySmsChannel(store)) throw new Error('SMS_NOT_CONFIGURED');
      const encrypted = store.smsGatewayCredentials?.encrypted;
      const androidCredentials = decodeAndroidGatewayCredentials(encrypted);
      const routing = getSmsRoutingSettings(store);
      const httpApiKey = readIntegrationSecret('HTTP_SMS_API_KEY');
      const outboxRow = store.smsGatewayOutbox?.find((item) => item.id === id);
      const message = claimQueuedSms(actor, id);
      return {
        actor,
        routing,
        androidCredentials,
        httpApiKey,
        message,
        encrypted,
        orderNo: outboxRow?.orderNo ?? 'MANUAL',
        eventKey: outboxRow?.eventKey ?? 'MANUAL_SMS',
      };
    });
    // A second committed check catches revocation/kill-switch changes before sending.
    const ready = await withRuntimePersistence(() => {
      const store = readPhase4CStore();
      const actor = authorized(req);
      const permitted = !!actor && actor.userId === claim.actor.userId && !store.automationKillSwitchActive && store.emergencyStopActive !== true && store.smsGatewayCredentials?.encrypted === claim.encrypted;
      if (!permitted) cancelClaimBeforeSend(claim.actor, id);
      return permitted;
    });
    if (!ready) return Response.json({ success: false, code: 'SMS_STOPPED_BEFORE_SEND' }, { status: 409, headers });
    const result = await sendRoutedSms({
      message: claim.message,
      routing: claim.routing,
      androidCredentials: claim.androidCredentials,
      httpApiKey: claim.httpApiKey,
    });
    try {
      const message = await withRuntimePersistence(() => {
        const meta = recordRoutedSmsAttempt(claim.actor, id, result);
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
            errorEn: result.ok ? null : result.errorEn ?? 'SMS dispatch failed.',
            attempts: result.attempts,
          },
          claim.actor
        );
        return meta;
      });
      return Response.json({ success: true, message }, { headers });
    } catch {
      // The external request may have succeeded: NEVER retry automatically.
      return Response.json({ success: false, code: 'SMS_RESULT_NOT_RECORDED' }, { status: 503, headers });
    }
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    const status = code === 'SMS_FORBIDDEN' ? 403 : code === 'SMS_RATE_LIMIT' ? 429 : ['SMS_NOT_CONFIGURED', 'SMS_NOT_QUEUED', 'SMS_STOPPED'].includes(code) ? 409 : 503;
    return Response.json({ success: false, code: status === 503 ? 'SMS_UNAVAILABLE' : code }, { status, headers });
  }
}
