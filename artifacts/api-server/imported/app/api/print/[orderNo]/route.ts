import { ApiRequest as NextRequest } from '@/src/lib/http';
import { z } from 'zod';
import { backendRoute } from '@/src/lib/db/backend-route';
import { readErpState } from '@/src/lib/db/repository';
import { checkRateLimit, extractAdminSessionTokenFromRequest, verifyAdminSessionToken, verifyOriginAndCsrf } from '@/src/lib/security/crypto-session';
import { getActorSecurityContext, appendImmutableAuditLog, readAdminStore, writeAdminStore } from '@/src/lib/admin/phase4a-service';
import { generateOrderPrintSlips, recordPrintSnapshot } from '@/src/lib/admin/phase4b-service';
import { PrintLayoutOverflowError, PrintPermissionError, buildSingleOrderPdf } from '@/src/lib/admin/print-v2-service';
import { hasModulePermission, isFirstLoginGateCleared } from '@/src/types/permissions';

const PRINT_HEADERS = { 'Cache-Control': 'private, no-store' } as const;

function hasAsciiControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

const printBodySchema = z
  .object({
    copy: z.enum(['customer', 'packaging', 'finance', 'pdf_full', 'pdf_customer']),
    reprintReason: z
      .string()
      .trim()
      .max(500)
      .refine((v) => !hasAsciiControlChars(v), 'Invalid control characters in reprintReason')
      .optional(),
  })
  .strict();

export const POST = backendRoute(async (request: NextRequest, context: { params: Promise<{ orderNo: string }> }) => {
  const session = verifyAdminSessionToken(extractAdminSessionTokenFromRequest(request));
  const actor = session && session.purpose !== 'enrollment' ? getActorSecurityContext(session.userId) : null;
  if (!actor || actor.roleSlug !== session?.roleSlug || !isFirstLoginGateCleared(actor)) {
    return Response.json({ success: false }, { status: 401, headers: PRINT_HEADERS });
  }
  if (!verifyOriginAndCsrf(request, session).ok) {
    return Response.json({ success: false }, { status: 403, headers: PRINT_HEADERS });
  }
  const limit = checkRateLimit(`order-print:${actor.userId}`, 30, 60_000);
  if (!limit.allowed) {
    return Response.json(
      { success: false, code: 'RATE_LIMITED' },
      { status: 429, headers: { ...PRINT_HEADERS, 'Retry-After': String(limit.retryAfterSeconds) } },
    );
  }
  const raw = await request.text();
  if (Buffer.byteLength(raw) > 4096) {
    return Response.json({ success: false }, { status: 413, headers: PRINT_HEADERS });
  }
  let input: z.infer<typeof printBodySchema>;
  try {
    input = printBodySchema.parse(JSON.parse(raw));
  } catch {
    return Response.json({ success: false, code: 'INVALID_PRINT_REQUEST' }, { status: 400, headers: PRINT_HEADERS });
  }
  const { orderNo: rawOrderNo } = await context.params;
  const orderNo = (rawOrderNo ?? '').trim();
  if (!orderNo || orderNo.length > 64 || hasAsciiControlChars(orderNo)) {
    return Response.json({ success: false, code: 'INVALID_ORDER_NO' }, { status: 400, headers: PRINT_HEADERS });
  }
  const state = readErpState();
  const order = state.orders.find((o) => o.orderNo === orderNo);
  if (!order) return Response.json({ success: false }, { status: 404, headers: PRINT_HEADERS });
  const ownLines = state.orderLines.filter(
    (line) => line.orderId === order.id && (actor.roleSlug !== 'vendor' || line.vendorId === actor.vendorId)
  );
  if (!ownLines.length) return Response.json({ success: false }, { status: 404, headers: PRINT_HEADERS });
  const audit = readAdminStore();
  const isPdfCopy = input.copy === 'pdf_full' || input.copy === 'pdf_customer';
  const hasPreviousPrint =
    input.copy === 'finance'
      ? (order.printCount ?? 0) > 0 ||
        audit.auditLogs.some((log) => log.targetId === orderNo && log.actionCode === 'PRINT_FINANCE')
      : isPdfCopy
      ? (order.printCount ?? 0) > 0 ||
        audit.auditLogs.some(
          (log) =>
            log.targetId === orderNo &&
            (log.actionCode.startsWith('PRINT_') || log.actionCode === 'ORDER_SLIP_PRINTED'),
        )
      : audit.auditLogs.some((log) => log.targetId === orderNo && log.actionCode === `PRINT_${input.copy.toUpperCase()}`);
  if (hasPreviousPrint && !input.reprintReason) {
    return Response.json({ success: false, code: 'REPRINT_REASON_REQUIRED' }, { status: 422, headers: PRINT_HEADERS });
  }
  if (isPdfCopy) {
    const copy = input.copy === 'pdf_full' ? 'full' : 'customer';
    if (copy === 'full' && actor.roleSlug !== 'super_admin') {
      return Response.json({ success: false }, { status: 403, headers: PRINT_HEADERS });
    }
    try {
      const pdfCount = audit.auditLogs.filter((log) => log.targetType === 'order' && log.targetId === orderNo && (log.actionCode === 'PRINT_FULL' || log.actionCode === 'PRINT_CUSTOMER') && typeof log.metadata?.fileName === 'string').length;
      const printCount = Math.max(order.printCount ?? 0, pdfCount);
      const built = await buildSingleOrderPdf(actor, orderNo, copy, {
        ...(printCount > 0 ? { reprintSeq: Math.min(printCount + 1, 999) } : {}),
      });
      const pdfAudit = readAdminStore();
      const log = appendImmutableAuditLog(pdfAudit, {
        actorUserId: actor.userId,
        actorUsername: actor.username,
        actorRole: actor.roleSlug,
        actionCode: copy === 'full' ? 'PRINT_FULL' : 'PRINT_CUSTOMER',
        targetType: 'order',
        targetId: orderNo,
        summaryBn:
          copy === 'full'
            ? 'দুই-পৃষ্ঠা সম্পূর্ণ অর্ডার PDF তৈরি হয়েছে।'
            : 'গ্রাহক কপি PDF তৈরি হয়েছে।',
        metadata: { copy, fileName: built.fileName, reprintReason: input.reprintReason ?? null },
      });
      writeAdminStore(pdfAudit);
      recordPrintSnapshot(actor, orderNo, copy, built.fileName, built.sha256, built.document, log.id);
      return new Response(built.bytes, {
        status: 200,
        headers: {
          ...PRINT_HEADERS,
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="${built.fileName}"`,
          'Content-Length': String(built.bytes.byteLength),
        },
      });
    } catch (error) {
      if (error instanceof PrintPermissionError) {
        return Response.json({ success: false }, { status: 403, headers: PRINT_HEADERS });
      }
      if (error instanceof PrintLayoutOverflowError) {
        return Response.json(
          { success: false, code: 'PRINT_LAYOUT_OVERFLOW', actualPageCount: error.actualPageCount, requiredPageCount: 2 },
          { status: 422, headers: PRINT_HEADERS },
        );
      }
      return Response.json({ success: false, code: 'PRINT_BUILD_FAILED' }, { status: 422, headers: PRINT_HEADERS });
    }
  }

  if (input.copy === 'finance') {
    if (actor.roleSlug !== 'super_admin') {
      return Response.json({ success: false }, { status: 403, headers: PRINT_HEADERS });
    }
    const result = generateOrderPrintSlips(actor, { orderNos: [orderNo] });
    if (!result.success) return Response.json({ success: false }, { status: 403, headers: PRINT_HEADERS });
    const financialAudit = readAdminStore();
    appendImmutableAuditLog(financialAudit, {
      actorUserId: actor.userId,
      actorUsername: actor.username,
      actorRole: actor.roleSlug,
      actionCode: 'PRINT_FINANCE',
      targetType: 'order',
      targetId: orderNo,
      summaryBn: 'সীমাবদ্ধ আর্থিক কপির প্রিন্ট তথ্য তৈরি হয়েছে।',
      metadata: { reprintReason: input.reprintReason ?? null },
    });
    writeAdminStore(financialAudit);
    return Response.json({ success: true, copy: 'finance', data: result.slips[0]?.internalPart3 }, { headers: PRINT_HEADERS });
  }
  if (actor.roleSlug === 'vendor' && input.copy !== 'packaging') {
    return Response.json({ success: false }, { status: 403, headers: PRINT_HEADERS });
  }
  if (actor.roleSlug !== 'vendor' && !hasModulePermission(actor, 'print_engine', 'read')) {
    return Response.json({ success: false }, { status: 403, headers: PRINT_HEADERS });
  }
  appendImmutableAuditLog(audit, {
    actorUserId: actor.userId,
    actorUsername: actor.username,
    actorRole: actor.roleSlug,
    actionCode: `PRINT_${input.copy.toUpperCase()}`,
    targetType: 'order',
    targetId: orderNo,
    summaryBn: 'অনুমোদিত অর্ডার কপির প্রিন্ট তথ্য তৈরি হয়েছে।',
    metadata: { copy: input.copy, reprintReason: input.reprintReason ?? null },
  });
  writeAdminStore(audit);
  const items = ownLines.map((line) => ({
    nameBn: line.productNameBn,
    variantBn: line.variantTitleBn,
    sku: line.publicSku,
    quantity: line.quantity,
    ...(input.copy === 'customer'
      ? { unitSalePricePoisha: line.snapUnitSalePricePoisha, lineTotalPoisha: line.lineSubtotalPoisha - line.lineDiscountPoisha }
      : {}),
  }));
  return Response.json(
    {
      success: true,
      copy: input.copy,
      data: {
        orderNo,
        items,
        ...(actor.roleSlug !== 'vendor'
          ? {
              customerName: order.customerName,
              phone: order.customerPhone,
              address: order.streetAddress,
              landmark: order.landmark,
              district: order.districtNameBn,
              upazila: order.upazilaNameBn,
            }
          : {}),
        ...(input.copy === 'customer'
          ? {
              subtotalPoisha: order.subtotalPoisha,
              discountPoisha: order.discountPoisha,
              deliveryChargePoisha: order.deliveryChargePoisha,
              totalPoisha: order.totalPayablePoisha,
              paymentMethod: order.paymentMethod,
            }
          : {}),
      },
    },
    { headers: PRINT_HEADERS }
  );
});
