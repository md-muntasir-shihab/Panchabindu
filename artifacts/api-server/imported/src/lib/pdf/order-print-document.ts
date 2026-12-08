import { PDFDocument } from 'pdf-lib';
import { buildInvoicePage1Pdf, type InvoicePage1Input } from './invoice-page1';
import { buildInternalReportPage2Pdf, type InternalReportPage2Input } from './internal-report-page2';

/**
 * Builds the full two-page order document: Page 1 (customer invoice + sticker + packaging) is
 * always present; Page 2 (internal report) is appended only when the caller supplies internal
 * data (super-admin only). The two rendered documents are merged into a single PDF so the
 * caller gets one file per order.
 */

export interface OrderPrintDocumentInput {
  page1: InvoicePage1Input;
  page2?: InternalReportPage2Input;
}

export interface OrderPrintDocumentResult {
  bytes: Uint8Array;
  pageCount: number;
  warnings: string[];
}

export async function buildOrderPrintDocumentPdf(
  input: OrderPrintDocumentInput
): Promise<OrderPrintDocumentResult> {
  const page1Result = await buildInvoicePage1Pdf(input.page1);
  const merged = await PDFDocument.load(page1Result.bytes);

  if (input.page2) {
    const page2Result = await buildInternalReportPage2Pdf(input.page2);
    const second = await PDFDocument.load(page2Result.bytes);
    const copied = await merged.copyPages(second, second.getPageIndices());
    for (const page of copied) merged.addPage(page);
  }

  const bytes = await merged.save();
  return {
    bytes,
    pageCount: merged.getPageCount(),
    warnings: page1Result.warnings,
  };
}
