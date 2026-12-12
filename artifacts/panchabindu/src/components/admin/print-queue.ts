/** Use the same visible, sorted selection for preview, packing and PDF export. */
export function selectedVisibleOrders<T extends { orderNo: string }>(
  visibleOrders: readonly T[],
  selectedOrderNos: readonly string[],
): T[] {
  const selected = new Set(selectedOrderNos);
  return visibleOrders.filter((order) => selected.has(order.orderNo));
}

export const MAX_PDF_BATCH_ORDERS = 50;

/** Never silently truncate a batch, or export a hidden order. */
export function pdfBatchOrderNos(orders: readonly { orderNo: string }[]): string[] {
  const orderNos = [...new Set(orders.map((order) => order.orderNo))];
  if (orderNos.length > MAX_PDF_BATCH_ORDERS) {
    throw new RangeError('Select at most 50 orders per PDF batch.');
  }
  return orderNos;
}