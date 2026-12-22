import { backendRoute } from '@/src/lib/db/backend-route';
import { ApiRequest as NextRequest, ApiResponse as NextResponse } from '@/src/lib/http';
import {
  ADMIN_SESSION_COOKIE_NAME,
  extractAdminSessionTokenFromRequest,
  verifyAdminSessionToken,
} from '@/src/lib/security/crypto-session';
import { getActorSecurityContext } from '@/src/lib/admin/phase4a-service';
import { canAccessAdminWorkspace, type ActorSecurityContext } from '@/src/types/permissions';
import { getAdminVendorCommissionHistory } from '@/src/lib/vendor/vendor-commission-service';
import type { CommissionEscrowStage } from '@/src/lib/vendor/vendor-commission-core';

// ADMIN → VENDOR COMMISSION LEDGER
//   GET : every order line of every vendor — date, order, product, variant, SKU,
//         quantity, sale price, commission rate, commission amount, net payable,
//         escrow stage/maturity and the payouts that settled it.
//
// Read-only on purpose: commission is derived from the immutable order-line
// snapshot, so nothing here may be edited. Money movement stays in the payout
// register. Super admin only, same gate as the vendor control surface.

const VALID_STAGES: CommissionEscrowStage[] = ['pending', 'locked', 'available', 'reversed'];

function sessionActor(
  req: NextRequest
): { actor: ActorSecurityContext | null; status: number; errorBn?: string } {
  const rawToken =
    req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value ?? extractAdminSessionTokenFromRequest(req);
  const session = verifyAdminSessionToken(rawToken);
  if (!session || session.purpose === 'enrollment') {
    return {
      actor: null,
      status: 401,
      errorBn: 'অনুগ্রহ করে অ্যাডমিন প্যানেলে লগইন করুন (401 Unauthorized)।',
    };
  }
  const actor = getActorSecurityContext(session.userId);
  if (!actor) {
    return { actor: null, status: 401, errorBn: 'অ্যাকাউন্ট নিষ্ক্রিয় অথবা পাওয়া যায়নি।' };
  }
  if (session.roleSlug !== actor.roleSlug || !canAccessAdminWorkspace(actor) || actor.roleSlug !== 'super_admin') {
    return {
      actor: null,
      status: 403,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন ভেন্ডর কমিশন হিস্টোরি দেখতে পারবেন।',
    };
  }
  return { actor, status: 200 };
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function readDate(params: URLSearchParams, key: string): string | null {
  const value = (params.get(key) ?? '').trim();
  return ISO_DATE.test(value) ? value : null;
}

async function handleGET(req: NextRequest) {
  const auth = sessionActor(req);
  if (!auth.actor) {
    return NextResponse.json({ success: false, errorBn: auth.errorBn }, { status: auth.status });
  }

  const params = new URL(req.url).searchParams;
  const stages = (params.get('stage') ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter((value): value is CommissionEscrowStage =>
      VALID_STAGES.includes(value as CommissionEscrowStage)
    );
  const limitRaw = Number(params.get('limit'));

  const history = getAdminVendorCommissionHistory({
    vendorId: (params.get('vendorId') ?? '').trim() || null,
    from: readDate(params, 'from'),
    to: readDate(params, 'to'),
    productId: (params.get('productId') ?? '').trim() || null,
    orderNo: (params.get('orderNo') ?? '').trim() || null,
    search: (params.get('q') ?? '').trim() || null,
    stage: stages.length ? stages : null,
    limit: Number.isFinite(limitRaw) ? limitRaw : undefined,
  });

  return NextResponse.json(
    { success: true, ...history },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}

export const GET = backendRoute(handleGET);
