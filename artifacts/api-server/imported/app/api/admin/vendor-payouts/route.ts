import { backendRoute } from '@/src/lib/db/backend-route';
import { ApiRequest as NextRequest, ApiResponse as NextResponse } from '@/src/lib/http';
import { z } from 'zod';
import {
  ADMIN_SESSION_COOKIE_NAME,
  assertJsonBodySize,
  checkRateLimit,
  extractAdminSessionTokenFromRequest,
  verifyAdminSessionToken,
  verifyOriginAndCsrf,
} from '@/src/lib/security/crypto-session';
import { getActorSecurityContext } from '@/src/lib/admin/phase4a-service';
import { canAccessAdminWorkspace, type ActorSecurityContext } from '@/src/types/permissions';
import {
  adminCreateVendorPayout,
  adminDirectPayout,
  adminResolveVendorPayout,
  getAdminVendorPayoutRegister,
} from '@/src/lib/vendor/vendor-payout-register';

// ADMIN → VENDOR PAYOUT REGISTER
//   GET  : every payout ever raised, with per-vendor roll-ups, life-cycle trail,
//          maker-checker state and the totals an accountant reconciles against.
//   POST : create a payout, direct settle immediately with proof, approve, reject, or mark paid.
// Super admin only. Money movement never happens in the browser.

function sessionActor(
  req: NextRequest
): { actor: ActorSecurityContext | null; status: number; errorBn?: string } {
  const rawToken =
    req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value ?? extractAdminSessionTokenFromRequest(req);
  const session = verifyAdminSessionToken(rawToken);
  if (!session || session.purpose === 'enrollment') {
    return { actor: null, status: 401, errorBn: 'অনুগ্রহ করে অ্যাডমিন প্যানেলে লগইন করুন (401 Unauthorized)।' };
  }
  const actor = getActorSecurityContext(session.userId);
  if (!actor) return { actor: null, status: 401, errorBn: 'অ্যাকাউন্ট নিষ্ক্রিয় অথবা পাওয়া যায়নি।' };
  if (session.roleSlug !== actor.roleSlug || !canAccessAdminWorkspace(actor)) {
    return { actor: null, status: 403, errorBn: 'অ্যাডমিন ওয়ার্কস্পেসে প্রবেশাধিকার নেই।' };
  }
  if (actor.roleSlug !== 'super_admin') {
    return { actor: null, status: 403, errorBn: 'শুধুমাত্র সুপার অ্যাডমিন ভেন্ডর পেআউট পরিচালনা করতে পারবেন।' };
  }
  return { actor, status: 200 };
}

async function handleGET(req: NextRequest) {
  const auth = sessionActor(req);
  if (!auth.actor) {
    return NextResponse.json({ success: false, errorBn: auth.errorBn }, { status: auth.status });
  }

  const register = getAdminVendorPayoutRegister(auth.actor);
  return NextResponse.json(
    { success: true, ...register },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}

const safeProofUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (v) =>
      !v ||
      v.startsWith('https://') ||
      (v.startsWith('/') && !v.startsWith('//') && !v.includes('\\') && !v.includes('..')),
    'প্রুফ লিংক অবশ্যই নিরাপদ https:// অথবা অভ্যন্তরীণ পাথ (/) হতে হবে।'
  )
  .optional();

const payoutActions = z.discriminatedUnion('operation', [
  z
    .object({
      operation: z.literal('create_payout'),
      vendorId: z.string().min(1).max(64),
      requestedAmountPoisha: z.number().int().min(100).max(100_000_000),
      payoutMethodBn: z.string().trim().min(2).max(80).optional(),
      payoutAccountNo: z.string().trim().min(4).max(40).optional(),
    })
    .strict(),
  z
    .object({
      operation: z.literal('direct_payout'),
      vendorId: z.string().min(1).max(64),
      requestedAmountPoisha: z.number().int().min(100).max(100_000_000),
      feePoisha: z.number().int().min(0).max(10_000_000).optional(),
      payoutMethodBn: z.string().trim().min(2).max(80),
      payoutAccountNo: z.string().trim().min(2).max(60),
      senderAccountNo: z.string().trim().max(60).optional(),
      paymentTrxId: z.string().trim().min(3).max(80),
      proofUrl: safeProofUrlSchema,
      noteBn: z.string().trim().max(500).optional(),
      paidAt: z.string().trim().max(64).optional(),
      creditAndSettleIfInsufficient: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      operation: z.literal('resolve_payout'),
      payoutId: z.string().min(1).max(80),
      decision: z.enum(['approve', 'reject', 'mark_paid']),
      rejectionReasonBn: z.string().trim().max(400).optional(),
      paymentTrxId: z.string().trim().max(80).optional(),
      proofUrl: safeProofUrlSchema,
      feePoisha: z.number().int().min(0).max(10_000_000).optional(),
      senderAccountNo: z.string().trim().max(60).optional(),
      noteBn: z.string().trim().max(500).optional(),
      paidAt: z.string().trim().max(64).optional(),
      selfApprovalOverrideReasonBn: z.string().trim().max(240).optional(),
    })
    .strict(),
]);

async function handlePOST(req: NextRequest) {
  const auth = sessionActor(req);
  if (!auth.actor) {
    return NextResponse.json({ success: false, errorBn: auth.errorBn }, { status: auth.status });
  }

  const session = verifyAdminSessionToken(
    req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value ?? extractAdminSessionTokenFromRequest(req)
  );
  const csrfCheck = verifyOriginAndCsrf(req, session);
  if (!csrfCheck.ok) {
    return NextResponse.json({ success: false, errorBn: csrfCheck.errorBn }, { status: 403 });
  }
  if (!checkRateLimit(`admin-vendor-payouts:${auth.actor.userId}`, 60, 60_000).allowed) {
    return NextResponse.json({ success: false, errorBn: 'অতিরিক্ত অনুরোধ। কিছুক্ষণ পর চেষ্টা করুন।' }, { status: 429 });
  }

  const rawBody = await req.text();
  const sizeCheck = assertJsonBodySize(rawBody, 16 * 1024);
  if (!sizeCheck.ok) {
    return NextResponse.json({ success: false, errorBn: sizeCheck.errorBn }, { status: 413 });
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ success: false, errorBn: 'অনুরোধের তথ্য সঠিক JSON নয়।' }, { status: 400 });
  }

  const parsed = payoutActions.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, errorBn: parsed.error.issues[0]?.message ?? 'পেআউট অনুরোধের তথ্য সঠিক নয়।' },
      { status: 400 }
    );
  }

  const payload = parsed.data;
  if (payload.operation === 'create_payout') {
    const result = adminCreateVendorPayout(auth.actor, payload);
    return NextResponse.json(result, { status: result.success ? 201 : 400 });
  }

  if (payload.operation === 'direct_payout') {
    const result = adminDirectPayout(auth.actor, payload);
    return NextResponse.json(result, { status: result.success ? 201 : 400 });
  }

  const result = adminResolveVendorPayout(auth.actor, payload);
  return NextResponse.json(result, { status: result.success ? 200 : 400 });
}

export const GET = backendRoute(handleGET);
export const POST = backendRoute(handlePOST);
