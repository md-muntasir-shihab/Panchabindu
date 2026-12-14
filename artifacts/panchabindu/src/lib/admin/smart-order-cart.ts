export interface SmartOrderCartItem {
  productId: string;
  variantId: string;
  quantity: number;
}

/** Add a variant to a manual order, merging repeat selections without exceeding stock. */
export function addSmartOrderCartItem(
  items: SmartOrderCartItem[],
  next: SmartOrderCartItem,
  stockAvailable: number,
): SmartOrderCartItem[] {
  const stock = Math.min(100, Math.max(0, Math.floor(stockAvailable)));
  const requested = Math.max(1, Math.floor(next.quantity));
  if (!next.productId || !next.variantId || stock === 0) return items;

  const existing = items.find(
    (item) => item.productId === next.productId && item.variantId === next.variantId,
  );
  if (!existing) return [...items, { ...next, quantity: Math.min(requested, stock) }];

  return items.map((item) => item === existing
    ? { ...item, quantity: Math.min(stock, item.quantity + requested) }
    : item);
}
