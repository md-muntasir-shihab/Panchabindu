import JSZip from 'jszip';
import { buildOrderPrintDocumentPdf, type OrderPrintDocumentInput } from './order-print-document';

/**
 * Bulk export: one PDF per order inside a single ZIP archive.
 *
 * Naming convention (from the approved plan):
 *   PDF file:  PB_YYYYMMDD_ORDER-{orderNo}_FULL.pdf
 *   ZIP file:  PB_ORDERS_YYYYMMDD_BATCH-001.zip
 *
 * The caller supplies the order list and the date (UTC day) used in both names. Errors for
 * individual orders are collected rather than aborting the whole batch, so one bad order does
 * not lose the other 49.
 */

export interface BulkOrderPrintInput {
  batchDate: string; // YYYYMMDD
  batchNumber?: number;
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
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

export async function buildOrderPrintBulkZip(input: BulkOrderPrintInput): Promise<BulkOrderPrintResult> {
  const zip = new JSZip();
  const batchNo = pad(input.batchNumber ?? 1, 3);
  const zipFileName = `PB_ORDERS_${input.batchDate}_BATCH-${batchNo}.zip`;
  const pdfFileNames: string[] = [];
  const failures: Array<{ orderNo: string; error: string }> = [];

  for (const order of input.orders) {
    const fileName = `PB_${input.batchDate}_ORDER-${order.orderNo}_FULL.pdf`;
    try {
      const result = await buildOrderPrintDocumentPdf(order.document);
      zip.file(fileName, result.bytes);
      pdfFileNames.push(fileName);
    } catch (error) {
      failures.push({ orderNo: order.orderNo, error: (error as Error).message });
    }
  }

  const zipBytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  return { zipBytes, zipFileName, pdfFileNames, failures };
}
