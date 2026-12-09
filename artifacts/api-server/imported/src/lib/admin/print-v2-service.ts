import crypto from 'node:crypto';
import { readErpState } from '../db/repository';
import { hasModulePermission, type ActorSecurityContext } from '../../types/permissions';
import { readAdminStore } from './phase4a-service';
import {
  generateOrderPrintSlips,
  readOrderPackaging,
  readPhase4BStore,
  readPrintDesignSettings,
  type CustomerSafeSlipPartDTO,
  type InternalSlipPart3DTO,
  type OrderPrintConfig,
  type OrderPrintSlipBundle,
} from './phase4b-service';
import { resolvePdfDesign, type PdfDesignSettings } from '../pdf/design';
import {
  buildPbDocumentName,
  dhakaBatchDate,
  type PrintDocumentCopy,
} from '../pdf/naming';
import { mapSlipToPage1Input, mapSlipToPage2Input } from '../pdf/order-document-mapper';
import { buildOrderPrintDocumentPdf, type OrderPrintDocumentInput } from '../pdf/order-print-document';
import { buildOrderPrintBulkPdf } from '../pdf/order-print-bulk';

/**
 * Orchestration for the server-rendered PDF: read config, map role-safe DTOs, render, name.
 *
 * This module never writes: the route owns the audit entry and the print snapshot, so a failed
 * render cannot leave a snapshot that claims a file exists.
 */

const LOGO_TIMEOUT_MS = 2000;
const IMAGE_TIMEOUT_MS = 1200;
const MAX_LOGO_BYTES = 512 * 1024;
const MAX_IMAGE_BYTES = 150 * 1024;
const MAX_IMAGES_PER_ORDER = 8;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function isPng(bytes: Uint8Array): boolean {
  if (bytes.length < PNG_SIGNATURE.length) return false;
  return PNG_SIGNATURE.every((value, index) => bytes[index] === value);
}

function isFetchableHttpsUrl(raw: string | undefined | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

/** Product images may be stored as a relative media path; resolve it against the public origin. */
function resolveMediaUrl(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const base = (process.env.PDF_PUBLIC_BASE_URL ?? '').trim().replace(/\/$/, '');
  const candidate = raw.startsWith('/') && base ? `${base}${raw}` : raw;
  return isFetchableHttpsUrl(candidate);
}

async function fetchPng(url: string, maxBytes: number, timeoutMs: number): Promise<Uint8Array | null> {
  try {
    const response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: 'image/png,image/*;q=0.8' },
    });
    if (!response.ok) return null;
    const length = Number(response.headers.get('content-length') ?? '0');
    if (length > maxBytes) return null;
    const buffer = new Uint8Array(await response.arrayBuffer());
    if (buffer.byteLength > maxBytes || !isPng(buffer)) return null;
    return buffer;
  } catch {
    return null;
  }
}

/** Brand logo from the storefront settings. A relative URL or a failure simply means "no logo". */
export async function loadBrandLogoPng(): Promise<Uint8Array | null> {
  const url = isFetchableHttpsUrl(readErpState().siteSettings.storefront?.logoUrl);
  if (!url) return null;
  return fetchPng(url, MAX_LOGO_BYTES, LOGO_TIMEOUT_MS);
}

/** Courier logo from the admin config (PNG data URL). Invalid data is ignored. */
function loadCourierLogoPng(config: OrderPrintConfig, provider: string): Uint8Array | undefined {
  const dataUrl = config.courier?.[provider]?.logoDataUrl;
  if (!dataUrl || !dataUrl.startsWith('data:image/png;base64,')) return undefined;
  try {
    const bytes = new Uint8Array(Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64'));
    return isPng(bytes) ? bytes : undefined;
  } catch {
    return undefined;
  }
}

async function loadItemImages(slip: CustomerSafeSlipPartDTO): Promise<Array<Uint8Array | undefined>> {
  const slots = slip.items.map((item) => resolveMediaUrl(item.imageUrl));
  const budget = slots.slice(0, MAX_IMAGES_PER_ORDER);
  const fetched = await Promise.all(
    budget.map((url) => (url ? fetchPng(url, MAX_IMAGE_BYTES, IMAGE_TIMEOUT_MS) : Promise.resolve(null))),
  );
  return fetched.map((image) => image ?? undefined);
}

export class PrintPermissionError extends Error {
  constructor(message = 'Not allowed to generate this document') {
    super(message);
    this.name = 'PrintPermissionError';
  }
}

export class PrintBuildError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PrintBuildError';
  }
}

function assertCopyPermission(ctx: ActorSecurityContext, copy: PrintDocumentCopy): void {
  if (ctx.roleSlug === 'vendor') throw new PrintPermissionError();
  if (copy === 'full' && ctx.roleSlug !== 'super_admin') throw new PrintPermissionError();
  if (!hasModulePermission(ctx, 'print_engine', 'read') && ctx.roleSlug !== 'super_admin') {
    throw new PrintPermissionError();
  }
}

export interface SinglePdfResult {
  orderNo: string;
  fileName: string;
  bytes: Uint8Array;
  pageCount: number;
  warnings: string[];
  includedPage2: boolean;
  sha256: string;
  design: PdfDesignSettings;
  /** Mapped inputs, stored by the caller as the immutable print snapshot. */
  document: OrderPrintDocumentInput;
  printCount: number;
  isReprintWarning: boolean;
}

export interface SinglePdfOptions {
  reprintSeq?: number;
  batchDate?: string;
}

/**
 * Actor used only by `buildCustomerInvoicePdf`. The slip builder gates on an admin permission,
 * so a server-side stand-in is used; the customer route proves ownership before the call and
 * this path maps Page 1 only, so no internal or cost data is ever built into the document.
 */
const CUSTOMER_SELF_ACTOR: ActorSecurityContext = {
  userId: 'customer-self-download',
  username: 'customer',
  roleSlug: 'super_admin',
  vendorId: null,
  mustChangePassword: false,
  totpEnrolled: true,
  require2fa: false,
  maxDiscountBp: 0,
  maskCustomerPiiForVendor: false,
};

const PACKAGING_STATUS_LABELS_BN: Record<string, string> = {
  pending: 'অপেক্ষমাণ',
  processing: 'প্রসেসিং',
  packed: 'প্যাকড',
  ready_for_dispatch: 'ডিসপ্যাচের জন্য প্রস্তুত',
  shipped: 'শিপড',
};

/** Facts that live outside the print DTO: audit trail, packaging record, courier remittance. */
function buildPage2Extras(orderNo: string, slip: InternalSlipPart3DTO) {
  const activityLog = readAdminStore()
    .auditLogs.filter((log) => log.targetType === 'order' && log.targetId === orderNo)
    .slice(0, 40)
    .map((log) => ({
      actionCode: log.actionCode,
      summaryBn: log.summaryBn,
      actorUsername: log.actorUsername,
      createdAt: log.createdAt,
    }));
  const packaging = readOrderPackaging(orderNo);
  const remittance = readPhase4BStore().courierRemittanceLedger.find(
    (record) => record.orderNo === orderNo,
  );
  return {
    ...(packaging
      ? {
          packagingStatusBn: PACKAGING_STATUS_LABELS_BN[packaging.status] ?? packaging.status,
          qcSignoffs: {
            packingOfficer: packaging.packingOfficerUsername ?? null,
            qcReviewer: packaging.qcReviewerUsername ?? null,
            financialReviewer: packaging.financialReviewerUsername ?? null,
            completedAt: packaging.completedAt ?? null,
          },
        }
      : {}),
    holdingPolicyBn: `${slip.escrowHoldDays} দিনের রিটার্ন-যাচাই হোল্ড`,
    activityLog,
    transactionInfo: {
      trxId: slip.manualPaymentTrxId ?? null,
      gateway: slip.paymentMethod ?? null,
      verifiedBy: slip.paymentVerifiedBy ?? null,
    },
    ...(remittance
      ? {
          courierSettlement: {
            expectedCodPoisha: remittance.expectedCodPoisha,
            remittedPoisha: remittance.remittedAmountPoisha,
            shortPaymentPoisha: remittance.shortPaymentPoisha,
            feePoisha: remittance.courierFeeDeductedPoisha,
            settledAt: remittance.createdAt,
          },
        }
      : {}),
  };
}

function buildPageInputs(
  ctx: ActorSecurityContext,
  bundle: OrderPrintSlipBundle,
  copy: PrintDocumentCopy,
  design: PdfDesignSettings,
  config: OrderPrintConfig,
  itemImages: Array<Uint8Array | undefined>,
): OrderPrintDocumentInput {
  const page1 = mapSlipToPage1Input(bundle.customerAndCourierPart, {
    design,
    packagingChecklistBn: config.packaging.checklistItemsBn,
    footerNoteBn: readPhase4BStore().printConfig.footerNoteBn,
    trustedTrackingOrigin: (process.env.PDF_TRUSTED_TRACKING_ORIGIN ?? '').trim(),
    itemImages,
    courierConfig: config,
  });
  if (copy === 'customer') return { page1 };
  const page2 = mapSlipToPage2Input(bundle.internalPart3, {
    roleSlug: ctx.roleSlug,
    checklistItemsBn: config.packaging.checklistItemsBn,
    ...(bundle.internalPart3 ? buildPage2Extras(bundle.customerAndCourierPart.orderNo, bundle.internalPart3) : {}),
  });
  return { page1, page2 };
}

async function fetchBundle(ctx: ActorSecurityContext, orderNo: string): Promise<OrderPrintSlipBundle> {
  const result = generateOrderPrintSlips(ctx, { orderNos: [orderNo], recordPrint: false });
  if (!result.success) throw new PrintBuildError(result.errorBn ?? 'Print data is not available');
  const bundle = result.slips.find((slip) => slip.orderNo === orderNo);
  if (!bundle) throw new PrintBuildError('Order not found');
  return bundle;
}

/** Builds one order's PDF. Permission failures and missing orders throw typed errors. */
export async function buildSingleOrderPdf(
  ctx: ActorSecurityContext,
  orderNo: string,
  copy: PrintDocumentCopy,
  options: SinglePdfOptions = {},
): Promise<SinglePdfResult> {
  assertCopyPermission(ctx, copy);
  const config = readPrintDesignSettings();
  const design = resolvePdfDesign(config);
  const bundle = await fetchBundle(ctx, orderNo);
  const itemImages = await loadItemImages(bundle.customerAndCourierPart);
  const document = buildPageInputs(ctx, bundle, copy, design, config, itemImages);
  const logoPng = (await loadBrandLogoPng()) ?? undefined;
  const courierLogoPng = loadCourierLogoPng(config, bundle.customerAndCourierPart.courierProvider);
  const rendered = await buildOrderPrintDocumentPdf(document, {
    copy,
    design,
    logoPng,
    courierLogoPng,
  });
  const batchDate = options.batchDate ?? dhakaBatchDate();
  const fileName = buildPbDocumentName(orderNo, batchDate, copy, options.reprintSeq);
  return {
    orderNo,
    fileName,
    bytes: rendered.bytes,
    pageCount: rendered.pageCount,
    warnings: rendered.warnings,
    includedPage2: rendered.includedPage2,
    sha256: crypto.createHash('sha256').update(rendered.bytes).digest('hex'),
    design,
    document,
    printCount: bundle.printCount,
    isReprintWarning: bundle.isReprintWarning,
  };
}

export interface BulkPdfInput {
  orderNos: string[];
  copy: PrintDocumentCopy;
  batchDate?: string;
  batchNumber?: number;
  reprintSeqByOrderNo?: Record<string, number>;
  /** Per-order progress, forwarded to the caller as each order starts and finishes. */
  onProgress?: (event: BulkPdfProgressEvent) => void;
}

export interface BulkPdfProgressEvent {
  orderNo: string;
  index: number;
  total: number;
  status: 'queued' | 'rendering' | 'done' | 'failed';
  error?: string;
}

export interface BulkPdfResult {
  pdfBytes: Uint8Array;
  pdfFileName: string;
  pdfFileNames: string[];
  failures: Array<{ orderNo: string; error: string }>;
  /** One entry per generated file, for the snapshot writer. */
  generated: Array<{ orderNo: string; fileName: string; sha256: string; document: OrderPrintDocumentInput }>;
  includedPage2: boolean;
}

/**
 * Builds one PDF with every selected order, in selection order. One order failing is collected in
 * `failures`; the file still contains every other order.
 */
export async function buildBulkOrderPdf(
  ctx: ActorSecurityContext,
  input: BulkPdfInput,
): Promise<BulkPdfResult> {
  assertCopyPermission(ctx, input.copy);
  const orderNos = Array.from(new Set(input.orderNos.map((value) => value.trim()).filter(Boolean)));
  if (!orderNos.length) throw new PrintBuildError('No orders selected');
  if (orderNos.length > 50) throw new PrintBuildError('A batch may contain at most 50 orders');

  const config = readPrintDesignSettings();
  const design = resolvePdfDesign(config);
  const logoPng = (await loadBrandLogoPng()) ?? undefined;
  const batchDate = input.batchDate ?? dhakaBatchDate();

  orderNos.forEach((orderNo, index) =>
    input.onProgress?.({ orderNo, index: index + 1, total: orderNos.length, status: 'queued' }),
  );

  const orders: Array<{ orderNo: string; document: OrderPrintDocumentInput }> = [];
  const failures: Array<{ orderNo: string; error: string }> = [];
  const prepared: Array<{
    orderNo: string;
    document: OrderPrintDocumentInput;
    courierLogoPng?: Uint8Array;
  }> = [];

  for (const orderNo of orderNos) {
    try {
      const bundle = (await fetchBundle(ctx, orderNo));
      const itemImages = await loadItemImages(bundle.customerAndCourierPart);
      prepared.push({
        orderNo,
        document: buildPageInputs(ctx, bundle, input.copy, design, config, itemImages),
        courierLogoPng: loadCourierLogoPng(config, bundle.customerAndCourierPart.courierProvider),
      });
    } catch (error) {
      failures.push({ orderNo, error: (error as Error).message });
    }
  }
  orders.push(...prepared);

  const pdf = await buildOrderPrintBulkPdf({
    batchDate,
    batchNumber: input.batchNumber ?? 1,
    copy: input.copy,
    reprintSeqByOrderNo: input.reprintSeqByOrderNo,
    design,
    logoPng,
    onOrderProgress: (event) => input.onProgress?.(event),
    // One badge is enough: the archive carries several couriers, so each page uses its own logo.
    orders,
  });

  // Hash the bytes that were rendered, not a second render.
  const documentByOrderNo = new Map(orders.map((order) => [order.orderNo, order.document]));
  const generated: BulkPdfResult['generated'] = [];
  for (const entry of pdf.generated) {
    const document = documentByOrderNo.get(entry.orderNo);
    if (!document) continue;
    generated.push({
      orderNo: entry.orderNo,
      fileName: entry.fileName,
      sha256: crypto.createHash('sha256').update(entry.bytes).digest('hex'),
      document,
    });
  }

  return {
    pdfBytes: pdf.pdfBytes,
    pdfFileName: pdf.pdfFileName,
    pdfFileNames: pdf.pdfFileNames,
    failures: [...failures, ...pdf.failures],
    generated,
    includedPage2: pdf.includedPage2,
  };
}

/**
 * Customer copy for the signed-in buyer. The caller proves ownership first. Only Page 1 is
 * mapped and rendered: the internal page is never built on this path.
 */
export async function buildCustomerInvoicePdf(
  orderNo: string,
): Promise<{ bytes: Uint8Array; fileName: string; sha256: string }> {
  const config = readPrintDesignSettings();
  const design = resolvePdfDesign(config);
  const bundle = await fetchBundle(CUSTOMER_SELF_ACTOR, orderNo);
  const document = buildPageInputs(
    CUSTOMER_SELF_ACTOR,
    bundle,
    'customer',
    design,
    config,
    [],
  );
  const rendered = await buildOrderPrintDocumentPdf(document, {
    copy: 'customer',
    design,
    logoPng: (await loadBrandLogoPng()) ?? undefined,
  });
  return {
    bytes: rendered.bytes,
    fileName: buildPbDocumentName(orderNo, dhakaBatchDate(), 'customer'),
    sha256: crypto.createHash('sha256').update(rendered.bytes).digest('hex'),
  };
}

