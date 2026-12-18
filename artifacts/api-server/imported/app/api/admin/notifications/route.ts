import { z } from 'zod';
import type { OwnerEvent, OwnerNotificationSettings, OwnerNotificationView } from '../../../../../../../lib/owner-notification-contract.mjs';
import { getActorSecurityContext } from '@/src/lib/admin/phase4a-service';
import { appendImmutableAuditLog, readAdminStore, verifyAdminActorTotp, writeAdminStore } from '@/src/lib/admin/admin-store';
import { readPhase4CStore, writePhase4CStore, readIntegrationSecret } from '@/src/lib/admin/phase4c-service';
import { getNotificationEmailSettings } from '@/src/lib/notifications/admin-email';
import { defaultOwnerNotificationSettings, digest, emptyOwnerNotifications, enqueueOwnerSignal, eventNames } from '@/src/lib/notifications/owner-notification-state';
import { ownerVapid, parsePushSubscription } from '@/src/lib/notifications/owner-web-push';
import { channelAllowed, runOwnerWorker } from '@/src/lib/notifications/owner-notification-worker';
import { extractEmailAddress, isEmailAddress } from '@/src/lib/notifications/resend-client';
import { backendRoute } from '@/src/lib/db/backend-route';
import type { ApiRequest } from '@/src/lib/http';
import { assertJsonBodySize, checkRateLimit, encryptSecretAtRest, extractAdminSessionTokenFromRequest, verifyAdminSessionToken, verifyOriginAndCsrf } from '@/src/lib/security/crypto-session';
import { canAccessAdminWorkspace } from '@/src/types/permissions';

const key = z.string().regex(/^[a-zA-Z0-9_-]{20,64}$/);
const mail = z.string().trim().max(254).refine(s => s === '' || (!/[\r\n]/.test(s) && isEmailAddress(s)));
const actions = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), enabled: z.boolean(), channels: z.object({ inApp: z.boolean(), push: z.boolean(), email: z.boolean() }).strict(),
    events: z.record(z.string(), z.boolean()), ownerEmail: mail, fromEmail: z.string().trim().max(254).refine(s => s === '' || (!/[\r\n]/.test(s) && isEmailAddress(extractEmailAddress(s)))), recipients: z.array(mail).max(5),
    reportTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/), totp: z.string().regex(/^\d{6}$/).optional() }).strict(),
  z.object({ action: z.literal('subscribe'), label: z.string().trim().min(1).max(40).refine(s => Array.from(s).every(c => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127)), endpoint: z.string().max(2048), p256dh: z.string().max(90), auth: z.string().max(24) }).strict(),
  z.object({ action: z.literal('unsubscribe'), id: key }).strict(),
  z.object({ action: z.literal('test_email'), provider: z.enum(['auto', 'resend', 'brevo']).optional() }).strict(),
  z.object({ action: z.literal('process') }).strict(),
  z.object({ action: z.literal('test_push'), id: key }).strict(),
  z.object({ action: z.literal('retry'), id: key }).strict(),
  z.object({ action: z.literal('read'), id: key.optional(), read: z.boolean() }).strict(),
]);
function auth(req: ApiRequest) {
  const session = verifyAdminSessionToken(extractAdminSessionTokenFromRequest(req));
  const actor = session && session.purpose !== 'enrollment' ? getActorSecurityContext(session.userId) : null;
  return session?.roleSlug === 'super_admin' && actor?.roleSlug === 'super_admin' && canAccessAdminWorkspace(actor) ? { session, actor } : null;
}
const fail = (status: number, code: string) => Response.json({ success: false, code }, { status });
const masked = (target: string) => target.replace(/^([^@]).*(@.*)$/, '$1•••$2');

export const GET = backendRoute(async (req: ApiRequest) => {
  const access = auth(req);
  if (!access) return fail(403, 'FORBIDDEN');
  const phase4c = readPhase4CStore();
  const store = phase4c.ownerNotifications;
  const inbox = store?.settings.enabled && store.settings.channels.inApp ? store.signals.filter(s => s.event !== 'test' && s.inbox).slice(0, 100)
    .map(({ id, event, at, ref, detail }) => ({ id, event: event as OwnerEvent, at, ref, detail, read: store.reads[access.actor.userId]?.[id] === true })) : [];
  if (new URL(req.url).searchParams.get('view') === 'inbox') return Response.json({ inbox });
  const pending = store?.deliveries.filter(d => d.status === 'queued' || d.status === 'sending') ?? [];
  const issues: string[] = [];
  if (!store) issues.push('SAVE_SETTINGS_FIRST');
  if (store && !store.settings.enabled) issues.push('ALERTS_DISABLED');
  if (store?.settings.enabled && (process.env.CRON_SECRET?.trim().length ?? 0) < 24) issues.push('CRON_AUTH_MISSING');
  const emailPrimary = phase4c.notificationEmailSettings?.primaryProvider === 'brevo' ? 'brevo' : 'resend';
  const emailFallbackEnabled =
    typeof phase4c.notificationEmailSettings?.fallbackEnabled === 'boolean'
      ? phase4c.notificationEmailSettings.fallbackEnabled
      : true;
  const hasResend = !!readIntegrationSecret('RESEND_API_KEY');
  const hasBrevo = !!readIntegrationSecret('BREVO_API_KEY');
  const hasAnyEmailKey = hasResend || hasBrevo;
  if (store?.settings.channels.email && !hasAnyEmailKey) issues.push('RESEND_KEY_MISSING');
  if (store?.settings.channels.email && (!store.settings.ownerEmail || !store.settings.fromEmail)) issues.push('EMAIL_SETTINGS_REQUIRED');
  if (store?.settings.channels.email && hasResend && !process.env.RESEND_WEBHOOK_SECRET?.trim()) issues.push('WEBHOOK_MISSING');
  if (store?.settings.channels.push && !ownerVapid()) issues.push('VAPID_KEYS_MISSING');
  if (store?.settings.channels.push && !store.devices.length) issues.push('NO_PUSH_DEVICES');
  if (store && !store.lastRunAt) issues.push('WORKER_NEVER_RUN');
  else if (store?.lastRunAt && Date.now() - Date.parse(store.lastRunAt) > 15 * 60_000) issues.push('WORKER_STALE');
  const signalById = new Map((store?.signals ?? []).map((s) => [s.id, s]));
  const response: OwnerNotificationView = {
    configured: !!store, inbox, settings: store?.settings ?? defaultOwnerNotificationSettings(getNotificationEmailSettings()),
    ready: {
      pushPublicKey: ownerVapid()?.publicKey ?? null,
      resend: hasResend,
      brevo: hasBrevo,
      emailPrimary,
      emailFallbackEnabled,
      webhook: !!process.env.RESEND_WEBHOOK_SECRET?.trim(),
      cronAuth: (process.env.CRON_SECRET?.trim().length ?? 0) >= 24,
    },
    queue: { pending: pending.length, failed: store?.deliveries.filter(d => ['failed', 'unknown', 'bounced', 'complained'].includes(d.status)).length ?? 0, oldestQueuedAt: pending.map(d => d.at).sort()[0] ?? null, issues },
    devices: store?.devices.filter(d => d.userId === access.actor.userId).map(({ id, label, createdAt }) => ({ id, label, createdAt })) ?? [],
    history: store?.deliveries.slice(0, 100).map(d => {
      const sig = signalById.get(d.signalId);
      return {
        id: d.id, event: d.event, channel: d.channel, at: d.at, status: d.status, attempts: d.attempts,
        retryable: d.status === 'queued' && d.retryable === true && d.nextAt > Date.now(),
        target: d.channel === 'email' ? masked(d.target) : 'Device',
        code: d.code,
        providerUsed: d.providerUsed,
        primaryProvider: d.primaryProvider,
        fallbackUsed: d.fallbackUsed,
        primaryFailedReason: d.primaryFailedReason,
        providerId: d.providerId,
        ref: sig?.ref,
        detail: sig?.detail,
        attemptTraces: d.attemptTraces,
      };
    }) ?? [],
    lastRunAt: store?.lastRunAt ?? null,
  };
  return Response.json(response);
});

const mutate = backendRoute(async (req: ApiRequest) => {
  const access = auth(req);
  if (!access || !verifyOriginAndCsrf(req, access.session).ok) return fail(403, 'FORBIDDEN');
  if (!checkRateLimit(`admin-notifications:${access.actor.userId}`, 60, 60_000).allowed) return fail(429, 'RATE_LIMITED');
  const rawBody = await req.text();
  if (!assertJsonBodySize(rawBody, 32 * 1024).ok) return fail(413, 'PAYLOAD_TOO_LARGE');
  let rawJson: unknown;
  try { rawJson = JSON.parse(rawBody); } catch { return fail(400, 'INVALID_REQUEST'); }
  const parsed = actions.safeParse(rawJson);
  if (!parsed.success) return fail(400, 'INVALID_REQUEST');
  const input = parsed.data, { actor } = access;
  const doc = readPhase4CStore();
  const store = doc.ownerNotifications ?? emptyOwnerNotifications(defaultOwnerNotificationSettings(getNotificationEmailSettings()));
  const now = Date.now();
  let targetId = 'settings';
  if (input.action === 'save') {
    const { enabled, channels, ownerEmail, fromEmail, recipients, reportTime, events } = input;
    if (Object.keys(events).length !== eventNames.length || !eventNames.every(n => Object.hasOwn(events, n))) return fail(400, 'INVALID_EVENTS');
    if (channels.email && (!ownerEmail || !fromEmail)) return fail(422, 'EMAIL_SETTINGS_REQUIRED');
    const normalized = [...new Set(recipients.filter(Boolean).map(s => s.toLowerCase()))].filter(s => s !== ownerEmail.toLowerCase());
    if ((actor.require2fa || actor.totpEnrolled) && !verifyAdminActorTotp(actor.userId, input.totp ?? '', { enforceReplayGuard: true }).valid) return fail(403, 'FRESH_TOTP_REQUIRED');
    store.settings = { enabled, channels, ownerEmail: ownerEmail.toLowerCase(), fromEmail, recipients: normalized, reportTime, events: events as OwnerNotificationSettings['events'] };
  } else if (!doc.ownerNotifications) return fail(409, 'SAVE_SETTINGS_FIRST');
  else if (input.action === 'process') {
    if (now - (store.lastManualRunAt ?? 0) < 15_000) return fail(429, 'PROCESS_RATE_LIMITED');
    store.lastManualRunAt = now;
  } else if (input.action === 'subscribe') {
    const vapid = ownerVapid(), subscription = parsePushSubscription({ endpoint: input.endpoint, auth: input.auth, p256dh: input.p256dh });
    if (!vapid || !subscription) return fail(422, 'PUSH_SUBSCRIPTION_UNAVAILABLE');
    targetId = digest(subscription.endpoint);
    const previous = store.devices.find(d => d.id === targetId);
    if (previous && previous.userId !== actor.userId) return fail(409, 'DEVICE_LINKED_TO_ANOTHER_ADMIN');
    if (!previous && store.devices.length >= 20) return fail(409, 'DEVICE_LIMIT');
    store.devices = store.devices.filter(d => d.id !== targetId);
    store.devices.unshift({ id: targetId, userId: actor.userId, label: input.label, secret: encryptSecretAtRest(JSON.stringify(subscription)), keyId: vapid.publicKey, createdAt: previous?.createdAt ?? new Date(now).toISOString() });
  } else if (input.action === 'unsubscribe') {
    if (!store.devices.some(d => d.id === input.id && d.userId === actor.userId)) return fail(404, 'NOT_FOUND');
    targetId = input.id; store.devices = store.devices.filter(d => d.id !== targetId);
  } else if (input.action === 'test_email' || input.action === 'test_push') {
    const channel = input.action === 'test_email' ? 'email' : 'push';
    const target = input.action === 'test_email' ? store.settings.ownerEmail : store.devices.find(d => d.id === input.id && d.userId === actor.userId)?.id;
    const providerChoice = input.action === 'test_email' ? input.provider ?? 'auto' : undefined;
    const emailReady =
      providerChoice === 'resend'
        ? !!readIntegrationSecret('RESEND_API_KEY')
        : providerChoice === 'brevo'
        ? !!readIntegrationSecret('BREVO_API_KEY')
        : Boolean(readIntegrationSecret('RESEND_API_KEY') || readIntegrationSecret('BREVO_API_KEY'));
    if (!target || (channel === 'email' ? !store.settings.fromEmail || !emailReady : !ownerVapid())) return fail(422, 'CHANNEL_NOT_CONFIGURED');
    if (store.deliveries.some(d => d.event === 'test' && d.channel === channel && d.target === target && now - Date.parse(d.at) < 60_000)) return fail(429, 'TEST_RATE_LIMITED');
    enqueueOwnerSignal(store, { event: 'test', test: { channel, target, provider: providerChoice } }, now);
    targetId = store.deliveries[0]!.id;
  } else if (input.action === 'retry') {
    const item = store.deliveries.find(d => d.id === input.id);
    if (!item || item.status !== 'queued' || !item.retryable || item.nextAt <= now || !channelAllowed(store, item)) return fail(409, 'NOT_ELIGIBLE_FOR_RETRY');
    item.nextAt = now; targetId = input.id;
  } else if (input.action === 'read') {
    const items = store.signals.filter(s => s.inbox && (!input.id || s.id === input.id)).slice(0, 100);
    const reads = store.reads[actor.userId] ??= {};
    for (const item of items) { if (input.read) reads[item.id] = true; else delete reads[item.id]; }
  }
  doc.ownerNotifications = store;
  writePhase4CStore(doc);
  if (input.action !== 'read') {
    const audit = readAdminStore();
    appendImmutableAuditLog(audit, { actorUserId: actor.userId, actorUsername: actor.username, actorRole: actor.roleSlug, targetType: 'system', targetId,
      actionCode: `OWNER_NOTIFICATION_${input.action.toUpperCase()}`, metadata: {}, summaryBn: 'অ্যাডমিন নোটিফিকেশন সেটিংস বা ডেলিভারির কার্যক্রম।' });
    writeAdminStore(audit);
  }
  return Response.json({ success: true, ...(input.action.startsWith('test_') || input.action === 'retry' ? { deliveryId: targetId } : {}), process: input.action === 'process' });
});

// Never call providers inside the business transaction. The authorized mutation
// must have committed before a claim is acquired, and serverless must await it.
export async function POST(req: ApiRequest): Promise<Response> {
  const response = await mutate(req);
  if (!response.ok) return response;
  const result = await response.clone().json() as { deliveryId?: string; process?: boolean };
  if (!result.deliveryId && !result.process) return response;
  let processed = 0;
  try {
    if (result.deliveryId) processed = Number(await runOwnerWorker(result.deliveryId));
    else for (let i = 0; i < 4; i++) { if (!await runOwnerWorker()) break; processed++; }
    return Response.json({ success: true, processed, status: 'processed', deliveryId: result.deliveryId }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    // The durable queue is intact. Do not claim that a provider accepted delivery.
    return Response.json({ success: true, processed, status: 'queued', code: 'WORKER_UNAVAILABLE' }, { headers: { 'Cache-Control': 'private, no-store' } });
  }
}