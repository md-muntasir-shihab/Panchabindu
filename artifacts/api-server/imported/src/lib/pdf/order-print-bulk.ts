import JSZip from 'jszip';
import { buildOrderPrintDocumentPdf, type OrderPrintDocumentInput } from './order-print-document';
import type { PdfDesignSettings } from './design';
import { buildPbDocumentName, buildPbZipName, type PrintDocumentCopy } from './naming';

/**
 * Bulk export: one PDF per order inside a single ZIP archive.
 *
 * Naming comes from `naming.ts` (PB_YYYYMMDD_ORDER-{orderNo}_FULL.pdf / _CUSTOMER.pdf /
 * _REPRINT-02.pdf, archive PB_ORDERS_YYYYMMDD_BATCH-001.zip). Errors for individual orders are
 * collected rather than aborting the whole batch, so one bad order does not lose the other 49.
 */

export interface BulkOrderPrintInput {
  batchDate: string; // YYYYMMDD
  batchNumber?: number;
  copy?: PrintDocumentCopy;
  /** Optional reprint sequence per order number (2 = _REPRINT-02.pdf). */
  reprintSeqByOrderNo?: Record<string, number>;
  design?: PdfDesignSettings;
  logoPng?: Uint8Array;
  orders: Array<{
    orderNo: string;
    document: OrderPrintDocumentInput;
  }>;
}

export interface BulkOrderPrintResult {
  zipBytes: Uint8Array;
  zipFileName: string;
  pdfFileNames: string[];
  failures: Array<{ orderNo: string; error: string }>;
  copy: PrintDocumentCopy;
  includedPage2: boolean;
}

export async function buildOrderPrintBulkZip(input: BulkOrderPrintInput): Promise<BulkOrderPrintResult> {
  const copy: PrintDocumentCopy = input.copy ?? 'full';
  // Throws before any work starts when the date or batch number is invalid.
  const zipFileName = buildPbZipName(input.batchDate, input.batchNumber ?? 1);
  if (input.orders.length > 50) throw new Error('A batch may contain at most 50 orders');
  const zip = new JSZip();
  const pdfFileNames: string[] = [];
  const failures: Array<{ orderNo: string; error: string }> = [];
  let includedPage2 = false;

  const seen = new Set<string>();
  for (const order of input.orders) {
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
      });
      if (result.includedPage2) includedPage2 = true;
      zip.file(fileName, result.bytes);
      pdfFileNames.push(fileName);
    } catch (error) {
      failures.push({ orderNo: order.orderNo, error: (error as Error).message });
    }
  }

  const zipBytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  return { zipBytes, zipFileName, pdfFileNames, failures, copy, includedPage2 };
}
