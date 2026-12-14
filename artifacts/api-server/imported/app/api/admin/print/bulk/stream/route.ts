import JSZip from 'jszip';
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
 * per-order results after the PDF and history have been committed. Events:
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

  if (input.format === 'zip' && actor.roleSlug !== 'super_admin') {
    return Response.json({ success: false, code: 'FORBIDDEN' }, { status: 403, headers: NDJSON_HEADERS });
  }

  const requestedOrderNos = Array.from(new Set(input.orderNos));
  if (requestedOrderNos.length > 1 && input.format !== 'zip') {
    return Response.json({ success: false, code: 'COMBINED_PDF_DISABLED' }, { status: 400, headers: NDJSON_HEADERS });
  }
  const state = readErpState();
  const knownOrderNos = new Set(state.orders.map((order) => order.orderNo));
  const missing = requestedOrderNos.filter((orderNo) => !knownOrderNos.has(orderNo));
  if (missing.length && input.format !== 'zip') {
    return Response.json({ success: false, code: 'ORDER_NOT_FOUND' }, { status: 404, headers: NDJSON_HEADERS });
  }
  const orderNos = requestedOrderNos.filter((orderNo) => knownOrderNos.has(orderNo));
  const missingFailures = missing.map((orderNo) => ({ orderNo, error: 'ORDER_NOT_FOUND' }));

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
    const pdfCount = readAdminStore().auditLogs.filter((log) => log.targetType === 'order' && log.targetId === orderNo && (log.actionCode === 'PRINT_FULL' || log.actionCode === 'PRINT_CUSTOMER') && typeof log.metadata?.fileName === 'string').length;
    const previousCount = Math.max(printCount, pdfCount);
    if (previousCount > 0) reprintSeqByOrderNo[orderNo] = Math.min(previousCount + 1, 999);
  }

  // Finish rendering and snapshot writes inside the runtime transaction. Returning a live
  // stream before this work completes would commit early and lose the audit/history.
  const events: unknown[] = [];
  const send = (event: unknown) => events.push(event);
  const render = async (): Promise<Response | null> => {
      send({ type: 'start', total: requestedOrderNos.length, copy: input.copy });
      if (!orderNos.length) {
        send({ type: 'error', code: 'NO_DOCUMENT_GENERATED', failures: missingFailures });
        return null;
      }
      try {
        const built = await buildBulkOrderPdf(actor, {
          orderNos,
          copy: input.copy,
          separateOnly: input.format === 'zip',
          ...(Object.keys(reprintSeqByOrderNo).length ? { reprintSeqByOrderNo } : {}),
          onProgress: (event) => send({ type: 'progress', ...event }),
        });

        if (!built.generated.length) {
          const failures = [...missingFailures, ...built.failures];
          send({
            type: 'error',
            code: built.failures.some((failure) => failure.error.startsWith('PRINT_LAYOUT_OVERFLOW:'))
              ? 'PRINT_LAYOUT_OVERFLOW'
              : 'NO_DOCUMENT_GENERATED',
            failures,
          });
          return null;
        }

        const zip = input.format === 'zip' ? new JSZip() : null;
        if (zip) for (const entry of built.generated) zip.file(entry.fileName, entry.bytes);
        const zipBytes = zip ? await zip.generateAsync({ type: 'nodebuffer', compression: 'STORE' }) : null;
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
              batchFile: zipBytes ? built.pdfFileName.replace(/\.pdf$/, '.zip') : built.pdfFileName,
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
          ...(zipBytes ? { zipFileName: built.pdfFileName.replace(/\.pdf$/, '.zip'), zipBase64: zipBytes.toString('base64') } : { pdfFileName: built.pdfFileName, pdfBase64: Buffer.from(built.pdfBytes).toString('base64') }),
          generated: built.generated.map((entry) => entry.orderNo),
          failures: [...missingFailures, ...built.failures],
          includedPage2: built.includedPage2,
        });
      } catch (error) {
        if (error instanceof PrintPermissionError) return Response.json({ success: false, code: 'FORBIDDEN' }, { status: 403, headers: NDJSON_HEADERS });
        if (error instanceof PrintBuildError) return Response.json({ success: false, code: 'PRINT_BUILD_FAILED' }, { status: 422, headers: NDJSON_HEADERS });
        throw error; // Roll back audit, snapshot and other runtime mutations together.
      }
      return null;
  };
  const errorResponse = await render();
  if (errorResponse) return errorResponse;
  return new Response(events.map((event) => `${JSON.stringify(event)}\n`).join(''), { status: 200, headers: NDJSON_HEADERS });
});
