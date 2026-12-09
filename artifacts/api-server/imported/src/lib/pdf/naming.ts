/**
 * Single source for every generated document name.
 *
 *   Full admin PDF:  PB_YYYYMMDD_ORDER-{orderNo}_FULL.pdf
 *   Customer copy:   PB_YYYYMMDD_ORDER-{orderNo}_CUSTOMER.pdf
 *   Reprint:         PB_YYYYMMDD_ORDER-{orderNo}_REPRINT-02.pdf
 *   Batch PDF:       PB_ORDERS_YYYYMMDD_BATCH-001.pdf
 *
 * A customer name, phone number or e-mail never appears in a file name.
 */

export type PrintDocumentCopy = 'full' | 'customer';

const ORDER_NO_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** Throws on an order number that could escape a file name or a header value. */
export function assertSafeOrderNo(orderNo: string): string {
  const trimmed = orderNo.trim();
  if (!ORDER_NO_PATTERN.test(trimmed)) throw new Error('Invalid order number');
  return trimmed;
}

/** `YYYYMMDD`, validated against the real calendar (20260230 is rejected). */
export function assertBatchDate(batchDate: string): string {
  if (!/^\d{8}$/.test(batchDate)) throw new Error('Invalid batch date');
  const date = new Date(
    `${batchDate.slice(0, 4)}-${batchDate.slice(4, 6)}-${batchDate.slice(6, 8)}T00:00:00Z`,
  );
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10).replace(/-/g, '') !== batchDate
  ) {
    throw new Error('Invalid batch date');
  }
  return batchDate;
}

export function buildPbDocumentName(
  orderNo: string,
  batchDate: string,
  copy: PrintDocumentCopy,
  reprintSeq?: number,
): string {
  const safeOrderNo = assertSafeOrderNo(orderNo);
  const date = assertBatchDate(batchDate);
  if (copy !== 'full' && copy !== 'customer') throw new Error('Invalid copy type');
  if (reprintSeq !== undefined) {
    if (!Number.isSafeInteger(reprintSeq) || reprintSeq < 2 || reprintSeq > 999) {
      throw new Error('Invalid reprint number');
    }
    return `PB_${date}_ORDER-${safeOrderNo}_REPRINT-${String(reprintSeq).padStart(2, '0')}.pdf`;
  }
  return `PB_${date}_ORDER-${safeOrderNo}_${copy === 'full' ? 'FULL' : 'CUSTOMER'}.pdf`;
}

/** Name of the single file that holds every order of one batch. */
export function buildPbBatchName(batchDate: string, batchNumber = 1): string {
  const date = assertBatchDate(batchDate);
  if (!Number.isSafeInteger(batchNumber) || batchNumber < 1 || batchNumber > 999) {
    throw new Error('Invalid batch number');
  }
  return `PB_ORDERS_${date}_BATCH-${String(batchNumber).padStart(3, '0')}.pdf`;
}

/** `YYYYMMDD` for the Bangladesh business day, independent of the server time zone. */
export function dhakaBatchDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  return parts.replace(/-/g, '');
}
