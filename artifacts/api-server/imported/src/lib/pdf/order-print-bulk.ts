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
  if (!/^\d{8}$/.test(input.batchDate)) throw new Error('Invalid batch date');
  const date = new Date(`${input.batchDate.slice(0, 4)}-${input.batchDate.slice(4, 6)}-${input.batchDate.slice(6, 8)}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10).replace(/-/g, '') !== input.batchDate) {
    throw new Error('Invalid batch date');
  }
  if (!Number.isSafeInteger(input.batchNumber ?? 1) || (input.batchNumber ?? 1) < 1 || (input.batchNumber ?? 1) > 999) {
    throw new Error('Invalid batch number');
  }
  if (input.orders.length > 50) throw new Error('A batch may contain at most 50 orders');
  const zip = new JSZip();
  const batchNo = pad(input.batchNumber ?? 1, 3);
  const zipFileName = `PB_ORDERS_${input.batchDate}_BATCH-${batchNo}.zip`;
  const pdfFileNames: string[] = [];
  const failures: Array<{ orderNo: string; error: string }> = [];

  const seen = new Set<string>();
  for (const order of input.orders) {
    try {
      // Never turn user-controlled order identifiers into ZIP paths or allow entries
      // to overwrite one another. An archive named FULL must include the report.
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(order.orderNo)) throw new Error('Invalid order number');
      const key = order.orderNo.toUpperCase();
      if (seen.has(key)) throw new Error('Duplicate order number');
      seen.add(key);
      if (order.document.page1.orderNo !== order.orderNo || !order.document.page2 ||
          order.document.page2.orderNo !== order.orderNo) throw new Error('Order document does not match full export');
      const fileName = `PB_${input.batchDate}_ORDER-${order.orderNo}_FULL.pdf`;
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
