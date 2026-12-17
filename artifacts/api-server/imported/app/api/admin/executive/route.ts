import { z } from 'zod';
import type { ExecutiveRange } from '../../../../../../../lib/executive-contract';
import { getActorSecurityContext } from '@/src/lib/admin/phase4a-service';
import { appendImmutableAuditLog, readAdminStore, verifyAdminActorTotp, writeAdminStore } from '@/src/lib/admin/admin-store';
import { buildExecutiveIntelligence, readExecutiveReviews } from '@/src/lib/admin/executive-intelligence';
import { resolveExecutiveWindows } from '@/src/lib/admin/executive-period';
import { findingStatuses } from '@/src/lib/admin/executive-reconciliation';
import { dayKeyDhaka } from '@/src/lib/analytics/analytics-maintenance';
import { backendRoute } from '@/src/lib/db/backend-route';
import type { ApiRequest } from '@/src/lib/http';
import { assertJsonBodySize, checkRateLimit, extractAdminSessionTokenFromRequest, verifyAdminSessionToken, verifyOriginAndCsrf } from '@/src/lib/security/crypto-session';
import { canAccessAdminWorkspace } from '@/src/types/permissions';

const ranges: ExecutiveRange[] = ['today', 'yesterday', '7', '30', '90', 'custom'];
const action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('capture') }).strict(),
  z.object({ action: z.literal('acknowledge'), code: z.string().regex(/^[a-z_]{3,40}$/) }).strict(),
  z.object({ action: z.literal('assign'), code: z.string().regex(/^[a-z_]{3,40}$/), assignee: z.string().min(1).max(100) }).strict(),
  z.object({ action: z.literal('resolve'), code: z.string().regex(/^[a-z_]{3,40}$/), note: z.string().trim().min(12).max(240), evidenceRef: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._:/-]{2,79}$/), totpCode: z.string().regex(/^\d{6}$/).optional() }).strict(),
]);

function authenticate(req: ApiRequest) {
  const session = verifyAdminSessionToken(extractAdminSessionTokenFromRequest(req));
  const actor = session?.purpose !== 'enrollment' && session ? getActorSecurityContext(session.userId) : null;
  return session && session.roleSlug === 'super_admin' && actor?.roleSlug === 'super_admin' && canAccessAdminWorkspace(actor) ? { session, actor } : null;
}
const fail = (status: number) => Response.json({ success: false }, { status });

export const GET = backendRoute(async (req: ApiRequest) => {
  const auth = authenticate(req);
  if (!auth) return fail(403);
  const params = new URL(req.url).searchParams;
  const range = (params.get('range') ?? '7') as ExecutiveRange;
  const page = Number(params.get('page') ?? 1);
  const rawStatus = params.get('status');
  const status = findingStatuses.find(s => s === rawStatus);
  if (!ranges.includes(range) || !Number.isSafeInteger(page) || page < 1 || page > 100_000 || (rawStatus && !status)) return fail(400);
  const now = Date.now();
  const windows = resolveExecutiveWindows(range, dayKeyDhaka(now), params.get('start'), params.get('end'));
  if (!windows) return fail(400);
  return Response.json(buildExecutiveIntelligence(auth.actor, windows.current, windows.previous, page, status, now));
});

export const POST = backendRoute(async (req: ApiRequest) => {
  const auth = authenticate(req);
  if (!auth || !verifyOriginAndCsrf(req, auth.session).ok) return fail(403);
  if (!checkRateLimit(`admin-executive:${auth.actor.userId}`, 30, 60_000).allowed) return fail(429);
  const rawBody = await req.text();
  if (!assertJsonBodySize(rawBody, 16 * 1024).ok) return fail(413);
  let rawJson: unknown;
  try { rawJson = JSON.parse(rawBody); } catch { return fail(400); }
  const parsed = action.safeParse(rawJson);
  if (!parsed.success) return fail(400);
  const input = parsed.data;
  const { actor } = auth;
  const store = readAdminStore();
  const reviews = readExecutiveReviews(store);
  const now = Date.now();
  if (input.action === 'capture' && reviews.lastCapture && now - Date.parse(reviews.lastCapture.at) < 60_000) return fail(429);
  const windows = resolveExecutiveWindows('7', dayKeyDhaka(now), null, null)!;
  const report = buildExecutiveIntelligence(actor, windows.current, windows.previous, 1, undefined, now);
  let targetId: string;
  let metadata: Record<string, unknown>;
  if (input.action === 'capture') {
    targetId = 'reconciliation';
    metadata = { counts: report.reconciliation.counts, trialBalance: report.reconciliation.trialBalance };
  } else {
    targetId = input.code;
    const previous = reviews.current.get(targetId);
    const observed = report.alerts.find(a => a.code === input.code);
    if (input.action === 'resolve') {
      // Resolve only the alert review, never a financial finding or external settlement.
      if (!previous || previous.action === 'resolve' || observed || report.alertCoverageGaps.some(code => code === input.code)) return fail(409);
      if ((actor.require2fa || actor.totpEnrolled) && !verifyAdminActorTotp(actor.userId, input.totpCode ?? '', { enforceReplayGuard: true }).valid) return fail(403);
      metadata = { note: input.note, evidenceRef: input.evidenceRef, assignee: previous.assignee };
    } else {
      if (!observed) return fail(409);
      let assignee = previous?.action !== 'resolve' ? previous?.assignee : undefined;
      if (input.action === 'assign') {
        const owner = report.alertOwners.find(u => u.id === input.assignee);
        if (!owner) return fail(422);
        if (previous?.action !== 'resolve' && assignee === owner.name) return fail(409);
        assignee = owner.name;
      } else if (previous?.action === 'acknowledge') return fail(409);
      metadata = { ...observed, assignee, detectedAt: report.generatedAt };
    }
  }
  // Re-read after reauthentication so the replay counter update is preserved.
  const latestStore = readAdminStore();
  appendImmutableAuditLog(latestStore, { actorUserId: actor.userId, actorUsername: actor.username, actorRole: actor.roleSlug,
    actionCode: `EXECUTIVE_BI_${input.action.toUpperCase()}`, targetType: 'system', targetId,
    summaryBn: input.action === 'capture' ? 'ব্যবসায়িক হিসাব মিলের সারাংশ সংরক্ষণ করা হয়েছে।' : 'ব্যবসায়িক সতর্কতার পর্যালোচনা নথিভুক্ত করা হয়েছে।', metadata });
  writeAdminStore(latestStore);
  return Response.json({ success: true });
});