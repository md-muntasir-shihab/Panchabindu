import { timingSafeEqual } from 'node:crypto';
import { backendRoute } from '@/src/lib/db/backend-route';
import { ApiRequest as NextRequest, ApiResponse as NextResponse } from '@/src/lib/http';
import { syncCourierOrdersStatus } from '@/src/lib/courier/courier-registry-service';
import type { ActorSecurityContext } from '@/src/types/permissions';

export const dynamic = 'force-dynamic';

function isAuthorizedCron(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  const header = req.headers.get('authorization')?.trim() ?? '';
  if (!secret || !header.startsWith('Bearer ')) return false;
  const given = Buffer.from(header.slice(7));
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const CRON_SYSTEM_ACTOR: ActorSecurityContext = {
  userId: 'system-cron-courier-sync',
  username: 'cron_courier_status',
  roleSlug: 'super_admin',
  vendorId: null,
  mustChangePassword: false,
  require2fa: false,
  totpEnrolled: true,
  maxDiscountBp: 0,
  maskCustomerPiiForVendor: false,
};

async function handleGET(request: NextRequest) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ success: false, code: 'UNAUTHORIZED' }, { status: 401 });
  }

  const result = await syncCourierOrdersStatus(CRON_SYSTEM_ACTOR);
  return NextResponse.json(result, { status: result.success ? 200 : 500 });
}

export const GET = backendRoute(handleGET);
