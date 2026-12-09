import crypto from 'node:crypto';
import { readErpState } from '../db/repository';
import { hasModulePermission, type ActorSecurityContext } from '../../types/permissions';
import {
  generateOrderPrintSlips,
  readPhase4BStore,
  readPrintDesignSettings,
  type CustomerSafeSlipPartDTO,
  type OrderPrintConfig,
  type OrderPrintSlipBundle,
} from './phase4b-service';
import { resolvePdfDesign, type PdfDesignSettings } from '../pdf/design';
import {
  buildPbDocumentName,
  buildPbZipName,
  dhakaBatchDate,
  type PrintDocumentCopy,
} from '../pdf/naming';
import { mapSlipToPage1Input, mapSlipToPage2Input } from '../pdf/order-document-mapper';
import { buildOrderPrintDocumentPdf, type OrderPrintDocumentInput } from '../pdf/order-print-document';
import { buildOrderPrintBulkZip } from '../pdf/order-print-bulk';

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

async function loadItemImages(slip: CustomerSafeSlipPartDTO): Promise<Array<Uint8Array | undefined>> {
  const slots = slip.items.map((item) => isFetchableHttpsUrl(item.imageUrl));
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
  const rendered = await buildOrderPrintDocumentPdf(document, { copy, design, logoPng });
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
}

export interface BulkPdfResult {
  zipBytes: Uint8Array;
  zipFileName: string;
  pdfFileNames: string[];
  failures: Array<{ orderNo: string; error: string }>;
  /** One entry per generated file, for the snapshot writer. */
  generated: Array<{ orderNo: string; fileName: string; sha256: string; document: OrderPrintDocumentInput }>;
  includedPage2: boolean;
}

/**
 * Builds a ZIP of per-order PDFs. One order failing is collected in `failures`; the archive still
 * contains every other order.
 */
export async function buildBulkOrderPdfZip(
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

  const orders: Array<{ orderNo: string; document: OrderPrintDocumentInput }> = [];
  const failures: Array<{ orderNo: string; error: string }> = [];
  const prepared: Array<{ orderNo: string; document: OrderPrintDocumentInput }> = [];

  for (const orderNo of orderNos) {
    try {
      const bundle = (await fetchBundle(ctx, orderNo));
      const itemImages = await loadItemImages(bundle.customerAndCourierPart);
      prepared.push({
        orderNo,
        document: buildPageInputs(ctx, bundle, input.copy, design, config, itemImages),
      });
    } catch (error) {
      failures.push({ orderNo, error: (error as Error).message });
    }
  }
  orders.push(...prepared);

  const archive = await buildOrderPrintBulkZip({
    batchDate,
    batchNumber: input.batchNumber ?? 1,
    copy: input.copy,
    reprintSeqByOrderNo: input.reprintSeqByOrderNo,
    design,
    logoPng,
    orders,
  });

  // Hash the bytes that are actually in the archive, not a second render.
  const JSZip = (await import('jszip')).default;
  const loadedZip = await JSZip.loadAsync(archive.zipBytes);
  const byFileName = new Map(orders.map((order) => [order.orderNo, order.document]));
  const generated: BulkPdfResult['generated'] = [];
  for (const fileName of archive.pdfFileNames) {
    const entry = loadedZip.file(fileName);
    if (!entry) continue;
    const orderNo = orders.find(
      (order) =>
        buildPbDocumentName(order.orderNo, batchDate, input.copy, input.reprintSeqByOrderNo?.[order.orderNo]) ===
        fileName,
    )?.orderNo;
    if (!orderNo) continue;
    const document = byFileName.get(orderNo);
    if (!document) continue;
    const bytes = await entry.async('uint8array');
    generated.push({
      orderNo,
      fileName,
      sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
      document,
    });
  }

  return {
    zipBytes: archive.zipBytes,
    zipFileName: archive.zipFileName,
    pdfFileNames: archive.pdfFileNames,
    failures: [...failures, ...archive.failures],
    generated,
    includedPage2: archive.includedPage2,
  };
}

export function bulkZipFileName(batchDate?: string, batchNumber?: number): string {
  return buildPbZipName(batchDate ?? dhakaBatchDate(), batchNumber ?? 1);
}
