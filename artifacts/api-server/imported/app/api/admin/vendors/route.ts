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
  adminBulkImportVendorData,
  adminCreateVendor,
  adminCreateVendorLogin,
  adminDecideVendorRequest,
  adminExportVendorBulk,
  adminResetVendorCapabilities,
  adminSetOrResetVendorSecurity,
  adminSetVendorCapabilities,
  adminSetVendorVisibility,
  adminUpdateVendorLoginProfile,
  adminUpdateVendorOnboardingAnswers,
  adminUpdateVendorProfile,
  getAdminVendorControlSnapshot,
} from '@/src/lib/vendor/vendor-admin-service';
import { getVendorAdminHistory } from '@/src/lib/vendor/vendor-admin-history';
import { getVendorCapabilities, getVendorVisibility } from '@/src/lib/vendor/vendor-control';

// Admin → Vendor unified control surface.
//   GET  : full vendor directory + visibility + store-wide accounting overview,
//          OR ?export=csv|json&dataset=profiles|payouts|ledger bulk download
//   POST : create/edit vendors, capabilities & visibility switches, onboarding,
//          self-service approvals, and dry-run/commit CSV+JSON bulk imports.
// Only the super admin may call this; vendor accounts are rejected outright.

function sessionActor(req: NextRequest): { actor: ActorSecurityContext | null; status: number; errorBn?: string } {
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
  if (actor.roleSlug === 'vendor') {
    return { actor: null, status: 403, errorBn: 'ভেন্ডর এই নিয়ন্ত্রণ প্যানেলে প্রবেশ করতে পারবেন না।' };
  }
  if (actor.roleSlug !== 'super_admin') {
    return { actor: null, status: 403, errorBn: 'শুধুমাত্র সুপার অ্যাডমিন ভেন্ডর নিয়ন্ত্রণ করতে পারবেন।' };
  }
  return { actor, status: 200 };
}

const historyQuery = z.object({
  vendorId: z.string().min(1).max(80).optional(),
  category: z.enum(['escrow', 'payout', 'ledger', 'remittance', 'stock', 'profile', 'kyc', 'orders', 'support']).optional(),
  q: z.string().max(120).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
}).refine(query => !query.from || !query.to || query.from <= query.to);

async function handleGET(req: NextRequest) {
  const auth = sessionActor(req);
  if (!auth.actor) return NextResponse.json({ success: false, errorBn: auth.errorBn }, { status: auth.status });

  const params = new URL(req.url).searchParams;
  if (params.get('history') === '1') {
    const parsed = historyQuery.safeParse(Object.fromEntries(params));
    if (!parsed.success) return NextResponse.json({ success: false }, { status: 400 });
    const { from, to, ...query } = parsed.data;
    // Calendar filters use the same Bangladesh time zone shown in the history UI.
    const after = from ? Date.parse(`${from}T00:00:00+06:00`) : undefined;
    const before = to ? Date.parse(`${to}T00:00:00+06:00`) + 86_400_000 : undefined;
    return NextResponse.json({ success: true, ...getVendorAdminHistory({ ...query, after, before }) },
      { headers: { 'Cache-Control': 'private, no-store' } });
  }
  const exportFormat = params.get('export');
  const exportDataset = params.get('dataset');
  if (exportFormat || exportDataset) {
    if (
      (exportFormat !== 'csv' && exportFormat !== 'json') ||
      (exportDataset !== 'profiles' && exportDataset !== 'payouts' && exportDataset !== 'ledger')
    ) {
      return NextResponse.json(
        { success: false, errorBn: 'বাল্ক এক্সপোর্টের dataset বা format সঠিক নয়।' },
        { status: 400 }
      );
    }
    const exported = adminExportVendorBulk(auth.actor, {
      dataset: exportDataset,
      format: exportFormat,
    });
    if (!exported.success || !exported.body) {
      return NextResponse.json({ success: false, errorBn: exported.errorBn }, { status: 400 });
    }
    return new Response(exported.body, {
      status: 200,
      headers: {
        'Content-Type': exported.contentType ?? 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${exported.filename ?? 'vendor-export.txt'}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const snapshot = getAdminVendorControlSnapshot();
  return NextResponse.json(
    { success: true, ...snapshot },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}

const capabilityPatchSchema = z
  .object({
    canCreateProduct: z.boolean().optional(),
    canEditProduct: z.boolean().optional(),
    canChangeProductStatus: z.boolean().optional(),
    canSubmitConsignmentLot: z.boolean().optional(),
    canSubmitPriceProposal: z.boolean().optional(),
    canRequestPayout: z.boolean().optional(),
    canEditProfile: z.boolean().optional(),
    canEditPayoutProfile: z.boolean().optional(),
    canSubmitOnboardingAnswers: z.boolean().optional(),
    maxActiveProducts: z.number().int().min(0).max(10_000).optional(),
  })
  .strict();

const visibilityPatchSchema = z
  .object({
    canViewOrders: z.boolean().optional(),
    canViewReturns: z.boolean().optional(),
    canViewEarningsLedger: z.boolean().optional(),
    canViewCommissionDetails: z.boolean().optional(),
    canViewPayoutHistory: z.boolean().optional(),
    canViewStockHistory: z.boolean().optional(),
    canViewApprovedReviews: z.boolean().optional(),
    canViewPerformanceScorecard: z.boolean().optional(),
  })
  .strict();

const bodySchema = z.discriminatedUnion('operation', [
  z
    .object({
      operation: z.literal('create_vendor'),
      businessNameBn: z.string().trim().min(2).max(160),
      businessNameEn: z.string().trim().max(160).optional(),
      ownerNameBn: z.string().trim().min(2).max(120),
      contactPhone: z.string().trim().min(11).max(20),
      escrowHoldDaysOverride: z.number().int().min(1).max(30),
      payoutMethodBn: z.string().trim().min(2).max(80),
      payoutAccountNo: z.string().trim().min(4).max(40),
      status: z.enum(['pending_onboarding', 'active', 'suspended', 'closing_audit', 'closed']).optional(),
      answers15: z.record(z.string().max(64), z.string().trim().max(1000)),
    })
    .strict(),
  z
    .object({
      operation: z.literal('update_vendor'),
      vendorId: z.string().min(1).max(64),
      activationReason: z.string().trim().min(5).max(400).optional(),
      businessNameBn: z.string().trim().min(2).max(160).optional(),
      businessNameEn: z.string().trim().min(2).max(160).optional(),
      ownerNameBn: z.string().trim().min(2).max(120).optional(),
      contactPhone: z.string().trim().min(11).max(20).optional(),
      payoutMethodBn: z.string().trim().min(2).max(80).optional(),
      payoutAccountNo: z.string().trim().min(4).max(40).optional(),
      escrowHoldDaysOverride: z.number().int().min(1).max(30).nullable().optional(),
      status: z.enum(['pending_onboarding', 'active', 'suspended', 'closing_audit', 'closed']).optional(),
    })
    .strict(),
  z
    .object({
      operation: z.literal('set_capabilities'),
      vendorId: z.string().min(1).max(64),
      capabilities: capabilityPatchSchema,
      restrictionNoteBn: z.string().trim().max(400).optional(),
    })
    .strict(),
  z
    .object({
      operation: z.literal('set_visibility'),
      vendorId: z.string().min(1).max(64),
      visibility: visibilityPatchSchema,
    })
    .strict(),
  z
    .object({
      operation: z.literal('decide_vendor_request'),
      requestId: z.string().min(1).max(80),
      decision: z.enum(['approve', 'reject']),
      reviewNoteBn: z.string().trim().max(400).optional(),
    })
    .strict(),
  z
    .object({
      operation: z.literal('reset_capabilities'),
      vendorId: z.string().min(1).max(64),
    })
    .strict(),
  z
    .object({
      operation: z.literal('update_onboarding_answers'),
      vendorId: z.string().min(1).max(64),
      answers15: z.record(z.string().max(64), z.string().max(1000)),
      replace: z.boolean().optional(),
      noteBn: z.string().trim().max(400).optional(),
    })
    .strict(),
  z
    .object({
      operation: z.literal('bulk_import'),
      dataset: z.enum(['profiles', 'payouts', 'ledger']),
      format: z.enum(['csv', 'json']),
      content: z.string().min(1).max(512 * 1024),
      dryRun: z.boolean().default(true),
    })
    .strict(),
  z
    .object({
      operation: z.literal('create_vendor_login'),
      vendorId: z.string().min(1).max(64),
      username: z.string().trim().min(3).max(40),
      email: z.string().trim().email().max(120),
      phone: z.string().trim().max(24).nullable().optional(),
      displayNameBn: z.string().trim().min(2).max(120),
      displayNameEn: z.string().trim().max(120).optional(),
      initialPassword: z.string().max(128).optional(),
      maxDiscountBp: z.number().int().min(0).max(5000).optional(),
    })
    .strict(),
  z
    .object({
      operation: z.literal('update_vendor_login'),
      vendorId: z.string().min(1).max(64),
      targetUserId: z.string().min(1).max(64),
      email: z.string().trim().email().max(120).optional(),
      phone: z.string().trim().max(24).nullable().optional(),
      displayNameBn: z.string().trim().min(2).max(120).optional(),
      displayNameEn: z.string().trim().max(120).optional(),
      isActive: z.boolean().optional(),
      unlockAccount: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      operation: z.literal('reset_vendor_security'),
      vendorId: z.string().min(1).max(64),
      targetUserId: z.string().min(1).max(64),
      action: z.enum(['set_password', 'reset_password', 'reset_2fa', 'unlock_account']),
      newPassword: z.string().max(128).optional(),
      adminTotpCode: z.string().trim().max(16).optional(),
    })
    .strict(),
]);

async function handlePOST(req: NextRequest) {
  const auth = sessionActor(req);
  if (!auth.actor) return NextResponse.json({ success: false, errorBn: auth.errorBn }, { status: auth.status });

  const session = verifyAdminSessionToken(
    req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value ?? extractAdminSessionTokenFromRequest(req)
  );
  const csrfCheck = verifyOriginAndCsrf(req, session);
  if (!csrfCheck.ok) {
    return NextResponse.json({ success: false, errorBn: csrfCheck.errorBn }, { status: 403 });
  }
  if (!checkRateLimit(`admin-vendors:${auth.actor.userId}`, 60, 60_000).allowed) {
    return NextResponse.json({ success: false, errorBn: 'অতিরিক্ত অনুরোধ। কিছুক্ষণ পর চেষ্টা করুন।' }, { status: 429 });
  }

  const rawBody = await req.text();
  const maxAllowedCheck = assertJsonBodySize(rawBody, 560 * 1024);
  if (!maxAllowedCheck.ok) return NextResponse.json({ success: false, errorBn: maxAllowedCheck.errorBn }, { status: 413 });

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ success: false, errorBn: 'অনুরোধের তথ্য সঠিক JSON নয়।' }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, errorBn: parsed.error.issues[0]?.message ?? 'তথ্য সঠিক নয়।' },
      { status: 400 }
    );
  }

  const payload = parsed.data;
  if (payload.operation !== 'bulk_import') {
    const tightCheck = assertJsonBodySize(rawBody, 32 * 1024);
    if (!tightCheck.ok) return NextResponse.json({ success: false, errorBn: tightCheck.errorBn }, { status: 413 });
  }

  const actor = auth.actor;

  if (payload.operation === 'create_vendor') {
    const result = adminCreateVendor(actor, payload);
    return NextResponse.json(result, { status: result.success ? 201 : 400 });
  }

  if (payload.operation === 'update_vendor') {
    const { operation: _operation, ...input } = payload;
    const result = adminUpdateVendorProfile(actor, input);
    return NextResponse.json(result, { status: result.success ? 200 : 400 });
  }

  if (payload.operation === 'set_capabilities') {
    const result = adminSetVendorCapabilities(actor, {
      vendorId: payload.vendorId,
      patch: payload.capabilities,
      restrictionNoteBn: payload.restrictionNoteBn,
    });
    return NextResponse.json(result, { status: result.success ? 200 : 400 });
  }

  if (payload.operation === 'set_visibility') {
    const result = adminSetVendorVisibility(actor, {
      vendorId: payload.vendorId,
      patch: payload.visibility,
    });
    return NextResponse.json(result, { status: result.success ? 200 : 400 });
  }

  if (payload.operation === 'reset_capabilities') {
    const result = adminResetVendorCapabilities(actor, { vendorId: payload.vendorId });
    return NextResponse.json(
      {
        ...result,
        capabilities: getVendorCapabilities(payload.vendorId),
        visibility: getVendorVisibility(payload.vendorId),
      },
      { status: result.success ? 200 : 400 }
    );
  }

  if (payload.operation === 'update_onboarding_answers') {
    const result = adminUpdateVendorOnboardingAnswers(actor, {
      vendorId: payload.vendorId,
      answers15: payload.answers15,
      replace: payload.replace,
      noteBn: payload.noteBn,
    });
    return NextResponse.json(result, { status: result.success ? 200 : 400 });
  }

  if (payload.operation === 'bulk_import') {
    const result = adminBulkImportVendorData(actor, {
      dataset: payload.dataset,
      format: payload.format,
      content: payload.content,
      dryRun: payload.dryRun,
    });
    return NextResponse.json(result, { status: result.success ? 200 : 400 });
  }

  if (payload.operation === 'create_vendor_login') {
    const result = adminCreateVendorLogin(actor, {
      vendorId: payload.vendorId,
      username: payload.username,
      email: payload.email,
      phone: payload.phone,
      displayNameBn: payload.displayNameBn,
      displayNameEn: payload.displayNameEn,
      initialPassword: payload.initialPassword,
      maxDiscountBp: payload.maxDiscountBp,
    });
    return NextResponse.json(result, { status: result.success ? 201 : 400 });
  }

  if (payload.operation === 'update_vendor_login') {
    const result = adminUpdateVendorLoginProfile(actor, {
      vendorId: payload.vendorId,
      targetUserId: payload.targetUserId,
      email: payload.email,
      phone: payload.phone,
      displayNameBn: payload.displayNameBn,
      displayNameEn: payload.displayNameEn,
      isActive: payload.isActive,
      unlockAccount: payload.unlockAccount,
    });
    return NextResponse.json(result, { status: result.success ? 200 : 400 });
  }

  if (payload.operation === 'reset_vendor_security') {
    const result = adminSetOrResetVendorSecurity(actor, {
      vendorId: payload.vendorId,
      targetUserId: payload.targetUserId,
      action: payload.action,
      newPassword: payload.newPassword,
      adminTotpCode: payload.adminTotpCode,
    });
    return NextResponse.json(result, { status: result.success ? 200 : 400 });
  }

  const result = adminDecideVendorRequest(actor, {
    requestId: payload.requestId,
    decision: payload.decision,
    reviewNoteBn: payload.reviewNoteBn,
  });
  return NextResponse.json(result, { status: result.success ? 200 : 400 });
}

export const GET = backendRoute(handleGET);
export const POST = backendRoute(handlePOST);
