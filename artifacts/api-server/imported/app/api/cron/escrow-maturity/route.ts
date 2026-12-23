import crypto from 'node:crypto';
import { backendRoute } from '@/src/lib/db/backend-route';
import { ApiRequest as NextRequest, ApiResponse as NextResponse } from '@/src/lib/http';
import { autoPromoteEligibleEscrowSafe } from '@/src/lib/admin/phase7-service';

async function handleGET(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  const provided = req.headers.get('authorization')?.trim() ?? '';
  const expected = secret ? `Bearer ${secret}` : '';
  const authorized =
    Boolean(secret) &&
    Buffer.byteLength(provided, 'utf8') === Buffer.byteLength(expected, 'utf8') &&
    crypto.timingSafeEqual(Buffer.from(provided, 'utf8'), Buffer.from(expected, 'utf8'));

  if (!authorized) {
    return NextResponse.json({ success: false, errorBn: 'অনুমোদিত নয়।' }, { status: 401 });
  }

  const result = autoPromoteEligibleEscrowSafe({ trigger: 'cron' });
  return NextResponse.json({
    success: true,
    promotedCount: result.promotedCount,
    totalPromotedPoisha: result.totalPromotedPoisha,
    batchId: result.batchId ?? null,
    skippedReason: result.skippedReason ?? null,
    executedAt: new Date().toISOString(),
  });
}

export const GET = backendRoute(handleGET);
