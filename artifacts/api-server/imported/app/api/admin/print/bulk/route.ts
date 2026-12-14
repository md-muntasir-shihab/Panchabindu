import { ApiRequest as NextRequest } from '@/src/lib/http';
import type { z } from 'zod';
import {
  MAX_BULK_BODY_BYTES,
  bulkBodySchema,
} from '@/src/lib/admin/bulk-print-request';
import { backendRoute } from '@/src/lib/db/backend-route';
import { readErpState } from '@/src/lib/db/repository';
import {
  checkRateLimit,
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
  buildBulkOrderPdf,
} from '@/src/lib/admin/print-v2-service';
import { isFirstLoginGateCleared } from '@/src/types/permissions';

// Legacy PDF response is limited to a single order; multi-order combined PDFs are prohibited.

const PDF_HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
} as const;


export const POST = backendRoute(async (request: NextRequest) => {
  const session = verifyAdminSessionToken(extractAdminSessionTokenFromRequest(request));
  const actor = session && session.purpose !== 'enrollment' ? getActorSecurityContext(session.userId) : null;
  if (!actor || actor.roleSlug !== session?.roleSlug || !isFirstLoginGateCleared(actor)) {
    return Response.json({ success: false }, { status: 401, headers: PDF_HEADERS });
  }
  if (!verifyOriginAndCsrf(request, session).ok) {
    return Response.json({ success: false }, { status: 403, headers: PDF_HEADERS });
  }
  // Each call renders up to 50 PDFs, so cap how often one account can ask for it.
  const limit = checkRateLimit(`bulk-print:${actor.userId}`, 10, 5 * 60_000);
  if (!limit.allowed) {
    return Response.json(
      { success: false, code: 'RATE_LIMITED' },
      { status: 429, headers: { ...PDF_HEADERS, 'Retry-After': String(limit.retryAfterSeconds) } },
    );
  }
  const raw = await request.text();
  if (Buffer.byteLength(raw) > MAX_BULK_BODY_BYTES) {
    return Response.json({ success: false }, { status: 413, headers: PDF_HEADERS });
  }
  let input: z.infer<typeof bulkBodySchema>;
  try {
    input = bulkBodySchema.parse(JSON.parse(raw));
  } catch {
    return Response.json(
      { success: false, code: 'INVALID_BULK_PRINT_REQUEST' },
      { status: 400, headers: PDF_HEADERS },
    );
  }

  const orderNos = Array.from(new Set(input.orderNos));
  if (orderNos.length > 1 || input.format === 'zip') {
    return Response.json({ success: false, code: 'COMBINED_PDF_DISABLED' }, { status: 400, headers: PDF_HEADERS });
  }
  const state = readErpState();
  const knownOrderNos = new Set(state.orders.map((order) => order.orderNo));
  if (orderNos.some((orderNo) => !knownOrderNos.has(orderNo))) {
    return Response.json({ success: false, code: 'ORDER_NOT_FOUND' }, { status: 404, headers: PDF_HEADERS });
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
    return Response.json({ success: false, code: 'REPRINT_REASON_REQUIRED' }, { status: 422, headers: PDF_HEADERS });
  }

  // A second print of the same order is numbered _REPRINT-02, _REPRINT-03, ...
  const reprintSeqByOrderNo: Record<string, number> = {};
  for (const orderNo of orderNos) {
    const printCount = state.orders.find((order) => order.orderNo === orderNo)?.printCount ?? 0;
    if (printCount > 0) reprintSeqByOrderNo[orderNo] = printCount + 1;
  }

  let built;
  try {
    built = await buildBulkOrderPdf(actor, {
      orderNos,
      copy: input.copy,
      ...(Object.keys(reprintSeqByOrderNo).length ? { reprintSeqByOrderNo } : {}),
    });
  } catch (error) {
    if (error instanceof PrintPermissionError) {
      return Response.json({ success: false }, { status: 403, headers: PDF_HEADERS });
    }
    if (error instanceof PrintBuildError) {
      return Response.json({ success: false, code: 'PRINT_BUILD_FAILED' }, { status: 422, headers: PDF_HEADERS });
    }
    throw error;
  }

  if (!built.generated.length) {
    return Response.json(
      {
        success: false,
        code: built.failures.some((failure) => failure.error.startsWith('PRINT_LAYOUT_OVERFLOW:'))
          ? 'PRINT_LAYOUT_OVERFLOW'
          : 'NO_DOCUMENT_GENERATED',
        failures: built.failures,
      },
      { status: 422, headers: PDF_HEADERS },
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
        batchFile: built.pdfFileName,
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

  return new Response(built.pdfBytes, {
    status: 200,
    headers: {
      ...PDF_HEADERS,
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${built.pdfFileName}"`,
      'Content-Length': String(built.pdfBytes.byteLength),
      'X-PB-Generated': String(built.generated.length),
      'X-PB-Failures': String(built.failures.length),
      // Bounded list so the UI can name the failed orders without a second request.
      'X-PB-Failed-Orders': built.failures
        .slice(0, 20)
        .map((failure) => failure.orderNo)
        .join(','),
      'X-PB-Included-Page2': built.includedPage2 ? '1' : '0',
    },
  });
});
