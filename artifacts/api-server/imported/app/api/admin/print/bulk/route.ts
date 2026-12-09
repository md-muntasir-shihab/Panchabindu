import { ApiRequest as NextRequest } from '@/src/lib/http';
import { z } from 'zod';
import { backendRoute } from '@/src/lib/db/backend-route';
import { readErpState } from '@/src/lib/db/repository';
import {
  extractAdminSessionTokenFromRequest,
  verifyAdminSessionToken,
  verifyOriginAndCsrf,
} from '@/src/lib/security/crypto-session';
import {
  appendImmutableAuditLog,
  getActorSecurityContext,
  readAdminStore,
  writeAdminStore,
} from '@/src/lib/admin/phase4a-service';
import { recordPrintSnapshots } from '@/src/lib/admin/phase4b-service';
import {
  PrintBuildError,
  PrintPermissionError,
  buildBulkOrderPdfZip,
} from '@/src/lib/admin/print-v2-service';
import { isFirstLoginGateCleared } from '@/src/types/permissions';

// Bulk order PDF export: one PDF per order inside one ZIP. The internal Page 2 is only rendered
// for a super admin (enforced in the mapper and the service, not by hiding a button).

const ZIP_HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
} as const;

const MAX_BODY_BYTES = 8 * 1024;
const MAX_ORDERS = 50;

function hasAsciiControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

const bulkBodySchema = z
  .object({
    orderNos: z.array(z.string().trim().min(1).max(64)).min(1).max(MAX_ORDERS),
    copy: z.enum(['full', 'customer']),
    reprintReason: z
      .string()
      .trim()
      .max(500)
      .refine((v) => !hasAsciiControlChars(v), 'Invalid control characters in reprintReason')
      .optional(),
  })
  .strict();

export const POST = backendRoute(async (request: NextRequest) => {
  const session = verifyAdminSessionToken(extractAdminSessionTokenFromRequest(request));
  const actor = session && session.purpose !== 'enrollment' ? getActorSecurityContext(session.userId) : null;
  if (!actor || actor.roleSlug !== session?.roleSlug || !isFirstLoginGateCleared(actor)) {
    return Response.json({ success: false }, { status: 401, headers: ZIP_HEADERS });
  }
  if (!verifyOriginAndCsrf(request, session).ok) {
    return Response.json({ success: false }, { status: 403, headers: ZIP_HEADERS });
  }
  const raw = await request.text();
  if (Buffer.byteLength(raw) > MAX_BODY_BYTES) {
    return Response.json({ success: false }, { status: 413, headers: ZIP_HEADERS });
  }
  let input: z.infer<typeof bulkBodySchema>;
  try {
    input = bulkBodySchema.parse(JSON.parse(raw));
  } catch {
    return Response.json(
      { success: false, code: 'INVALID_BULK_PRINT_REQUEST' },
      { status: 400, headers: ZIP_HEADERS },
    );
  }

  const orderNos = Array.from(new Set(input.orderNos));
  const state = readErpState();
  const knownOrderNos = new Set(state.orders.map((order) => order.orderNo));
  if (orderNos.some((orderNo) => !knownOrderNos.has(orderNo))) {
    return Response.json({ success: false, code: 'ORDER_NOT_FOUND' }, { status: 404, headers: ZIP_HEADERS });
  }

  const auditBefore = readAdminStore();
  const hasPreviousPrint = orderNos.some(
    (orderNo) =>
      (state.orders.find((order) => order.orderNo === orderNo)?.printCount ?? 0) > 0 ||
      auditBefore.auditLogs.some(
        (log) =>
          log.targetId === orderNo &&
          (log.actionCode.startsWith('PRINT_') || log.actionCode === 'ORDER_SLIP_PRINTED'),
      ),
  );
  if (hasPreviousPrint && !input.reprintReason) {
    return Response.json({ success: false, code: 'REPRINT_REASON_REQUIRED' }, { status: 422, headers: ZIP_HEADERS });
  }

  let built;
  try {
    built = await buildBulkOrderPdfZip(actor, { orderNos, copy: input.copy });
  } catch (error) {
    if (error instanceof PrintPermissionError) {
      return Response.json({ success: false }, { status: 403, headers: ZIP_HEADERS });
    }
    if (error instanceof PrintBuildError) {
      return Response.json({ success: false, code: 'PRINT_BUILD_FAILED' }, { status: 422, headers: ZIP_HEADERS });
    }
    throw error;
  }

  if (!built.generated.length) {
    return Response.json(
      {
        success: false,
        code: 'NO_DOCUMENT_GENERATED',
        failures: built.failures,
      },
      { status: 422, headers: ZIP_HEADERS },
    );
  }

  // One immutable audit entry per generated file; its id is stored on the snapshot.
  const audit = readAdminStore();
  const auditIdByOrderNo = new Map<string, string>();
  for (const entry of built.generated) {
    const record = appendImmutableAuditLog(audit, {
      actorUserId: actor.userId,
      actorUsername: actor.username,
      actorRole: actor.roleSlug,
      actionCode: input.copy === 'full' ? 'PRINT_FULL' : 'PRINT_CUSTOMER',
      targetType: 'order',
      targetId: entry.orderNo,
      summaryBn:
        input.copy === 'full'
          ? 'দুই-পৃষ্ঠা সম্পূর্ণ অর্ডার PDF তৈরি হয়েছে (বাল্ক)।'
          : 'গ্রাহক কপি PDF তৈরি হয়েছে (বাল্ক)।',
      metadata: {
        batchFile: built.zipFileName,
        fileName: entry.fileName,
        copy: input.copy,
        reprintReason: input.reprintReason ?? null,
      },
    });
    auditIdByOrderNo.set(entry.orderNo, record.id);
  }
  writeAdminStore(audit);

  recordPrintSnapshots(
    actor,
    built.generated.map((entry) => ({
      orderNo: entry.orderNo,
      copyType: input.copy,
      fileName: entry.fileName,
      sha256: entry.sha256,
      snapshot: entry.document,
      auditLogId: auditIdByOrderNo.get(entry.orderNo),
    })),
  );

  return new Response(built.zipBytes, {
    status: 200,
    headers: {
      ...ZIP_HEADERS,
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${built.zipFileName}"`,
      'Content-Length': String(built.zipBytes.byteLength),
      'X-PB-Generated': String(built.generated.length),
      'X-PB-Failures': String(built.failures.length),
      'X-PB-Included-Page2': built.includedPage2 ? '1' : '0',
    },
  });
});
