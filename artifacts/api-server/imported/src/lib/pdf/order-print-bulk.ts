import { PDFDocument } from 'pdf-lib';
import { buildOrderPrintDocumentPdf, type OrderPrintDocumentInput } from './order-print-document';
import type { PdfDesignSettings } from './design';
import { buildPbBatchName, buildPbDocumentName, type PrintDocumentCopy } from './naming';

/**
 * Bulk export: every selected order in one PDF file, in the order the admin selected them.
 *
 * Each order starts on its own page: page 1 is the customer invoice and courier sticker, page 2 is
 * the internal report (full copy only). Naming comes from `naming.ts`; the single file is
 * PB_ORDERS_YYYYMMDD_BATCH-001.pdf and the per-order names are kept for audit and snapshots.
 * Errors for individual orders are collected rather than aborting the whole batch, so one bad
 * order does not lose the other 49.
 */

export interface BulkOrderPrintInput {
  separateOnly?: boolean;
  batchDate: string; // YYYYMMDD
  batchNumber?: number;
  copy?: PrintDocumentCopy;
  /** Enforce exactly two A4 pages for each full document. */
  requireExactlyTwoPages?: boolean;
  /** Optional reprint sequence per order number (2 = _REPRINT-02). */
  reprintSeqByOrderNo?: Record<string, number>;
  design?: PdfDesignSettings;
  logoPng?: Uint8Array;
  courierLogoPng?: Uint8Array;
  /** Called as each order starts and finishes rendering. */
  onOrderProgress?: (event: BulkOrderProgressEvent) => void;
  orders: Array<{
    orderNo: string;
    document: OrderPrintDocumentInput;
    /** Per-order courier logo: the batch can mix providers. */
    courierLogoPng?: Uint8Array;
  }>;
}

export interface BulkOrderProgressEvent {
  orderNo: string;
  index: number;
  total: number;
  status: 'rendering' | 'done' | 'failed';
  error?: string;
}

export interface BulkOrderPrintResult {
  /** All orders merged into one PDF. Empty when no order rendered. */
  pdfBytes: Uint8Array;
  pdfFileName: string;
  /** Per-order document names, in the same order as the pages in `pdfBytes`. */
  pdfFileNames: string[];
  generated: Array<{ orderNo: string; fileName: string; bytes: Uint8Array }>;
  failures: Array<{ orderNo: string; error: string }>;
  copy: PrintDocumentCopy;
  includedPage2: boolean;
}

export async function buildOrderPrintBulkPdf(
  input: BulkOrderPrintInput,
): Promise<BulkOrderPrintResult> {
  const copy: PrintDocumentCopy = input.copy ?? 'full';
  // Throws before any work starts when the date or batch number is invalid.
  const pdfFileName = buildPbBatchName(input.batchDate, input.batchNumber ?? 1);
  if (input.orders.length > 50) throw new Error('A batch may contain at most 50 orders');

  const merged = await PDFDocument.create();
  const pdfFileNames: string[] = [];
  const generated: BulkOrderPrintResult['generated'] = [];
  const failures: Array<{ orderNo: string; error: string }> = [];
  let includedPage2 = false;

  const seen = new Set<string>();
  const total = input.orders.length;
  for (const [orderIndex, order] of input.orders.entries()) {
    input.onOrderProgress?.({
      orderNo: order.orderNo,
      index: orderIndex + 1,
      total,
      status: 'rendering',
    });
    try {
      const key = order.orderNo.toUpperCase();
      if (seen.has(key)) throw new Error('Duplicate order number');
      seen.add(key);
      if (order.document.page1.orderNo !== order.orderNo) {
        throw new Error('Order document does not match the order number');
      }
      if (order.document.page2 && order.document.page2.orderNo !== order.orderNo) {
        throw new Error('Order document does not match full export');
      }
      if (copy === 'full' && !order.document.page2) {
        throw new Error('Order document does not match full export');
      }
      const reprintSeq = input.reprintSeqByOrderNo?.[order.orderNo];
      const fileName = buildPbDocumentName(order.orderNo, input.batchDate, copy, reprintSeq);
      const result = await buildOrderPrintDocumentPdf(order.document, {
        copy,
        design: input.design,
        logoPng: input.logoPng,
        courierLogoPng: order.courierLogoPng ?? input.courierLogoPng,
        requireExactlyTwoPages: input.requireExactlyTwoPages === true && copy === 'full',
      });
      if (result.includedPage2) includedPage2 = true;
      if (!input.separateOnly) {
        const source = await PDFDocument.load(result.bytes);
        const pages = await merged.copyPages(source, source.getPageIndices());
        for (const page of pages) merged.addPage(page);
      }
      pdfFileNames.push(fileName);
      generated.push({ orderNo: order.orderNo, fileName, bytes: result.bytes });
      input.onOrderProgress?.({
        orderNo: order.orderNo,
        index: orderIndex + 1,
        total,
        status: 'done',
      });
    } catch (error) {
      failures.push({ orderNo: order.orderNo, error: (error as Error).message });
      input.onOrderProgress?.({
        orderNo: order.orderNo,
        index: orderIndex + 1,
        total,
        status: 'failed',
        error: (error as Error).message,
      });
    }
  }

  const pdfBytes = generated.length && !input.separateOnly ? await merged.save() : new Uint8Array(0);
  return { pdfBytes, pdfFileName, pdfFileNames, generated, failures, copy, includedPage2 };
}
