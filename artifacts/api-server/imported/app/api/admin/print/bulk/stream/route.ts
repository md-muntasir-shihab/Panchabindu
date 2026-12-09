import { ApiRequest as NextRequest } from '@/src/lib/http';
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
  MAX_BULK_BODY_BYTES,
  bulkBodySchema,
  type BulkBodyInput,
} from '@/src/lib/admin/bulk-print-request';
import {
  PrintBuildError,
  PrintPermissionError,
  buildBulkOrderPdf,
} from '@/src/lib/admin/print-v2-service';
import { isFirstLoginGateCleared } from '@/src/types/permissions';

/**
 * Single-PDF batch export, same checks as `/api/admin/print/bulk`, but the response is NDJSON so the UI can show
 * per-order progress while the PDF is built. Events:
 *   {"type":"start","total":n,"copy":"full"}
 *   {"type":"progress","orderNo":"...","index":1,"total":n,"status":"queued|rendering|done|failed"}
 *   {"type":"done", ...headers-equivalent fields, "pdfBase64":"..."}
 *   {"type":"error","code":"...","failures":[...]}
 */

const NDJSON_HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Content-Type': 'application/x-ndjson; charset=utf-8',
} as const;

export const POST = backendRoute(async (request: NextRequest) => {
  const session = verifyAdminSessionToken(extractAdminSessionTokenFromRequest(request));
  const actor = session && session.purpose !== 'enrollment' ? getActorSecurityContext(session.userId) : null;
  if (!actor || actor.roleSlug !== session?.roleSlug || !isFirstLoginGateCleared(actor)) {
    return Response.json({ success: false }, { status: 401, headers: NDJSON_HEADERS });
  }
  if (!verifyOriginAndCsrf(request, session).ok) {
    return Response.json({ success: false }, { status: 403, headers: NDJSON_HEADERS });
  }
  const limit = checkRateLimit(`bulk-print:${actor.userId}`, 10, 5 * 60_000);
  if (!limit.allowed) {
    return Response.json(
      { success: false, code: 'RATE_LIMITED' },
      { status: 429, headers: { ...NDJSON_HEADERS, 'Retry-After': String(limit.retryAfterSeconds) } },
    );
  }

  const raw = await request.text();
  if (Buffer.byteLength(raw) > MAX_BULK_BODY_BYTES) {
    return Response.json({ success: false }, { status: 413, headers: NDJSON_HEADERS });
  }
  let input: BulkBodyInput;
  try {
    input = bulkBodySchema.parse(JSON.parse(raw));
  } catch {
    return Response.json(
      { success: false, code: 'INVALID_BULK_PRINT_REQUEST' },
      { status: 400, headers: NDJSON_HEADERS },
    );
  }

  const orderNos = Array.from(new Set(input.orderNos));
  const state = readErpState();
  const knownOrderNos = new Set(state.orders.map((order) => order.orderNo));
  if (orderNos.some((orderNo) => !knownOrderNos.has(orderNo))) {
    return Response.json({ success: false, code: 'ORDER_NOT_FOUND' }, { status: 404, headers: NDJSON_HEADERS });
  }

  const hasPreviousPrint = orderNos.some(
    (orderNo) =>
      (state.orders.find((order) => order.orderNo === orderNo)?.printCount ?? 0) > 0 ||
      readAdminStore().auditLogs.some(
        (log) =>
          log.targetId === orderNo &&
          (log.actionCode.startsWith('PRINT_') || log.actionCode === 'ORDER_SLIP_PRINTED'),
      ),
  );
  if (hasPreviousPrint && !input.reprintReason) {
    return Response.json(
      { success: false, code: 'REPRINT_REASON_REQUIRED' },
      { status: 422, headers: NDJSON_HEADERS },
    );
  }

  const reprintSeqByOrderNo: Record<string, number> = {};
  for (const orderNo of orderNos) {
    const printCount = state.orders.find((order) => order.orderNo === orderNo)?.printCount ?? 0;
    if (printCount > 0) reprintSeqByOrderNo[orderNo] = printCount + 1;
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: unknown) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      send({ type: 'start', total: orderNos.length, copy: input.copy });
      try {
        const built = await buildBulkOrderPdf(actor, {
          orderNos,
          copy: input.copy,
          ...(Object.keys(reprintSeqByOrderNo).length ? { reprintSeqByOrderNo } : {}),
          onProgress: (event) => send({ type: 'progress', ...event }),
        });

        if (!built.generated.length) {
          send({ type: 'error', code: 'NO_DOCUMENT_GENERATED', failures: built.failures });
          controller.close();
          return;
        }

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
                ? 'দুই-পৃষ্ঠা সম্পূর্ণ অর্ডার PDF তৈরি হয়েছে (বাল্ক, প্রগ্রেস স্ট্রিম)।'
                : 'গ্রাহক কপি PDF তৈরি হয়েছে (বাল্ক, প্রগ্রেস স্ট্রিম)।',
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

        send({
          type: 'done',
          pdfFileName: built.pdfFileName,
          pdfBase64: Buffer.from(built.pdfBytes).toString('base64'),
          generated: built.generated.map((entry) => entry.orderNo),
          failures: built.failures,
          includedPage2: built.includedPage2,
        });
      } catch (error) {
        if (error instanceof PrintPermissionError) {
          send({ type: 'error', code: 'FORBIDDEN' });
        } else if (error instanceof PrintBuildError) {
          send({ type: 'error', code: 'PRINT_BUILD_FAILED' });
        } else {
          send({ type: 'error', code: 'INTERNAL_ERROR' });
        }
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, { status: 200, headers: NDJSON_HEADERS });
});
