/** Advertise the SKU quick-add will use. Sold-out products still show a price. */
export function displayVariant<T extends { stockAvailable: number }>(variants: readonly T[]): T | undefined {
  return variants.find(variant => variant.stockAvailable > 0) ?? variants[0];
}