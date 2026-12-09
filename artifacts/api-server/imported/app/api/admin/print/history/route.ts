import { ApiRequest as NextRequest } from '@/src/lib/http';
import { backendRoute } from '@/src/lib/db/backend-route';
import { hasDurableRuntimeContext, readPrintSnapshotArchive } from '@/src/lib/db/runtime-persistence';
import { listPrintSnapshots } from '@/src/lib/admin/phase4b-service';
import { getActorSecurityContext } from '@/src/lib/admin/phase4a-service';
import { extractAdminSessionTokenFromRequest, verifyAdminSessionToken } from '@/src/lib/security/crypto-session';
import { isFirstLoginGateCleared } from '@/src/types/permissions';

const HEADERS = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
export const GET = backendRoute(async (request: NextRequest) => {
  const session = verifyAdminSessionToken(extractAdminSessionTokenFromRequest(request));
  const actor = session && session.purpose !== 'enrollment' ? getActorSecurityContext(session.userId) : null;
  if (!actor || actor.roleSlug !== session?.roleSlug || !isFirstLoginGateCleared(actor)) return Response.json({ success: false }, { status: 401, headers: HEADERS });
  if (actor.roleSlug !== 'super_admin') return Response.json({ success: false }, { status: 403, headers: HEADERS });
  const query = new URL(request.url).searchParams;
  const orderNo = query.get('orderNo')?.trim() ?? '';
  const before = query.get('before');
  const beforeId = query.get('beforeId');
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(orderNo) || Boolean(before) !== Boolean(beforeId) || (before && (Number.isNaN(Date.parse(before)) || !/^snap-[0-9a-f]{16}$/.test(beforeId ?? '')))) {
    return Response.json({ success: false, code: 'INVALID_HISTORY_REQUEST' }, { status: 400, headers: HEADERS });
  }
  const rows = hasDurableRuntimeContext()
    ? await readPrintSnapshotArchive(orderNo, before, beforeId, 51)
    : listPrintSnapshots(orderNo).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.snapshotId.localeCompare(a.snapshotId)).filter((row) => !before || row.createdAt < before || (row.createdAt === before && row.snapshotId < (beforeId ?? ''))).slice(0, 51);
  // Return history metadata only. Full document snapshots contain private customer and financial data.
  const entries = rows.slice(0, 50).map((value) => {
    const row = value as { snapshotId: string; orderNo: string; version: number; copyType: string; fileName: string; sha256: string; createdAt: string; createdByUsername: string; auditLogId?: string };
    return { snapshotId: row.snapshotId, orderNo: row.orderNo, version: row.version, copyType: row.copyType, fileName: row.fileName, sha256: row.sha256, createdAt: row.createdAt, createdByUsername: row.createdByUsername, auditLogId: row.auditLogId };
  });
  const last = entries.at(-1);
  return Response.json({ success: true, entries, next: rows.length > 50 && last ? { before: last.createdAt, beforeId: last.snapshotId } : null }, { headers: HEADERS });
});
