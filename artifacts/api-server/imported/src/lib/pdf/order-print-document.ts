import { PDFDocument } from 'pdf-lib';
import { buildInvoicePage1Pdf, type InvoicePage1Input } from './invoice-page1';
import { buildInternalReportPage2Pdf, type InternalReportPage2Input } from './internal-report-page2';
import type { PdfDesignSettings } from './design';
import type { PrintDocumentCopy } from './naming';

/**
 * Merge Page 1 (customer invoice + courier sticker) and Page 2 (internal report) into one file.
 *
 * `copy: 'customer'` never renders Page 2, even when the caller passes one: a customer copy is
 * defined by what it omits, not by what the caller remembered to remove.
 */

export interface OrderPrintDocumentInput {
  page1: InvoicePage1Input;
  page2?: InternalReportPage2Input;
}

export interface OrderPrintDocumentOptions {
  copy?: PrintDocumentCopy;
  design?: PdfDesignSettings;
  logoPng?: Uint8Array;
  courierLogoPng?: Uint8Array;
  /** Reject full documents that cannot honor the physical two-page contract. */
  requireExactlyTwoPages?: boolean;
}

export class PrintPageCountError extends Error {
  constructor(readonly actualPageCount: number) {
    super(`PRINT_LAYOUT_OVERFLOW: full order document needs ${actualPageCount} pages; exactly 2 A4 pages are allowed. Reduce optional content or review the order data before printing.`);
    this.name = 'PrintPageCountError';
  }
}

export interface OrderPrintDocumentResult {
  bytes: Uint8Array;
  pageCount: number;
  warnings: string[];
  includedPage2: boolean;
}

export async function buildOrderPrintDocumentPdf(
  input: OrderPrintDocumentInput,
  options?: OrderPrintDocumentOptions
): Promise<OrderPrintDocumentResult> {
  if (!input.page1.orderNo.trim() || (input.page2 && input.page1.orderNo !== input.page2.orderNo)) {
    throw new Error('Invoice and internal report must belong to the same order');
  }
  const page1Result = await buildInvoicePage1Pdf(input.page1, {
    design: options?.design,
    density: options?.requireExactlyTwoPages ? 'dense' : 'comfortable',
    logoPng: options?.logoPng,
    courierLogoPng: options?.courierLogoPng,
  });
  const merged = await PDFDocument.load(page1Result.bytes);

  const includePage2 = options?.copy !== 'customer' && Boolean(input.page2);
  if (includePage2 && input.page2) {
    const page2Result = await buildInternalReportPage2Pdf(input.page2, {
      design: options?.design,
      density: options?.requireExactlyTwoPages ? 'dense' : 'comfortable',
      autoFitSinglePage: true,
    });
    const second = await PDFDocument.load(page2Result.bytes);
    const copied = await merged.copyPages(second, second.getPageIndices());
    for (const page of copied) merged.addPage(page);
  }

  const pageCount = merged.getPageCount();
  if (options?.requireExactlyTwoPages && includePage2 && pageCount !== 2) {
    throw new PrintPageCountError(pageCount);
  }
  const bytes = await merged.save();
  return {
    bytes,
    pageCount,
    warnings: page1Result.warnings,
    includedPage2: includePage2,
  };
}
