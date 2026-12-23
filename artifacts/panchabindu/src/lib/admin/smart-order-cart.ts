import { productImageUrl } from '@/lib/storefront/product-image';

export interface SmartOrderCartItem {
  productId: string;
  variantId: string;
  quantity: number;
}

/** Resolve the best display image for a product/variant pair (variant override -> product cover -> placeholder). */
export function resolveProductVariantImage(
  product?: { images?: string[] | null } | null,
  variant?: { imageUrl?: string | null } | null,
): string {
  return productImageUrl(variant?.imageUrl || product?.images?.[0] || null);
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

  return items.map((item) =>
    item === existing
      ? { ...item, quantity: Math.min(stock, item.quantity + requested) }
      : item,
  );
}

/** Set an exact quantity for a cart line, clamped to [1, min(100, stockAvailable)]. */
export function setSmartOrderCartItemQuantity(
  items: SmartOrderCartItem[],
  variantId: string,
  nextQuantity: number,
  stockAvailable: number,
): SmartOrderCartItem[] {
  const maxQty = Math.min(100, Math.max(1, Math.floor(stockAvailable)));
  const clamped = Math.min(maxQty, Math.max(1, Math.floor(Number.isFinite(nextQuantity) ? nextQuantity : 1)));
  return items.map((item) =>
    item.variantId === variantId ? { ...item, quantity: clamped } : item,
  );
}

/** Switch a cart line to another variant of the same product, merging quantities cleanly if already selected. */
export function switchSmartOrderCartVariant(
  items: SmartOrderCartItem[],
  fromVariantId: string,
  toVariantId: string,
  productId: string,
  targetStockAvailable: number,
): SmartOrderCartItem[] {
  if (fromVariantId === toVariantId) return items;
  const maxStock = Math.min(100, Math.max(0, Math.floor(targetStockAvailable)));
  if (maxStock === 0) return items;

  const source = items.find((item) => item.variantId === fromVariantId);
  if (!source) return items;

  const alreadyExists = items.some((item) => item.variantId === toVariantId);
  if (alreadyExists) {
    return items
      .filter((item) => item.variantId !== fromVariantId)
      .map((item) =>
        item.variantId === toVariantId
          ? { ...item, quantity: Math.min(maxStock, item.quantity + source.quantity) }
          : item,
      );
  }

  return items.map((item) =>
    item.variantId === fromVariantId
      ? { productId, variantId: toVariantId, quantity: Math.min(maxStock, source.quantity) }
      : item,
  );
}
