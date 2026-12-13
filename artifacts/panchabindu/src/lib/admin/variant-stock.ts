/**
 * Variant-level stock truth for the admin catalog.
 *
 * Reported bug: "এখানে কোন ভারিয়েন্টের কত পিস আছে কত পিস স্টক আর স্টক আউট কিনা
 * এসব ভাল ভাবে দেখা যাচ্ছে না" — the catalog table aggregated every variant into
 * one number, so a product with 23 reserved and 3 sellable pieces looked healthy.
 *
 * These helpers are pure so the table, the summary strip and the tests all agree on
 * one definition of "available" and one colour/label per state:
 *
 *   available = onHand - reserved   (what a customer can actually buy right now)
 *
 * Reserved pieces are already promised to unpaid/packed orders, so counting them as
 * sellable is how a product oversells.
 */

export type VariantStockState = 'out' | 'low' | 'ok';

export interface VariantStockInput {
  stockOnHand?: number | null;
  stockReserved?: number | null;
  stockInTransit?: number | null;
  stockDamaged?: number | null;
  /** Server-provided availability; trusted when present, recomputed otherwise. */
  stockAvailable?: number | null;
}

export interface VariantStockSummary {
  onHand: number;
  reserved: number;
  inTransit: number;
  damaged: number;
  /** onHand - reserved, never negative. */
  available: number;
  state: VariantStockState;
}

const num = (value: unknown): number => {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
};

/**
 * Summarise one variant.
 *
 * `lowStockThreshold` is per product in the data model, so callers pass it down; a
 * variant at or below it (but not out) is `low`.
 */
export function summarizeVariantStock(
  variant: VariantStockInput,
  lowStockThreshold = 5
): VariantStockSummary {
  const onHand = num(variant.stockOnHand);
  const reserved = num(variant.stockReserved);
  const inTransit = num(variant.stockInTransit);
  const damaged = num(variant.stockDamaged);

  // Prefer the server's number when it exists: it already accounts for any rule we
  // do not mirror here. Fall back to the plain subtraction so the UI never shows
  // "available" for a variant the API did not describe.
  const serverAvailable =
    typeof variant.stockAvailable === 'number' && Number.isFinite(variant.stockAvailable)
      ? Math.trunc(variant.stockAvailable)
      : null;
  const available = Math.max(0, serverAvailable ?? onHand - reserved);

  const threshold = Math.max(0, num(lowStockThreshold));
  const state: VariantStockState =
    available <= 0 ? 'out' : available <= threshold ? 'low' : 'ok';

  return { onHand, reserved, inTransit, damaged, available, state };
}

/** Match the dashboard alert and the catalog's low-stock filter. */
export function summarizeStockAlertCounts(productList: ReadonlyArray<{
  status?: string;
  lowStockThreshold?: number;
  variants?: ReadonlyArray<VariantStockInput>;
}>): { total: number; low: number; out: number } {
  let low = 0;
  let out = 0;
  for (const product of productList) {
    if (product.status === 'archived') continue;
    for (const variant of product.variants ?? []) {
      const { state } = summarizeVariantStock(variant, product.lowStockThreshold ?? 5);
      if (state === 'low') low += 1;
      else if (state === 'out') out += 1;
    }
  }
  return { total: low + out, low, out };
}

export function countStockAlerts(productList: ReadonlyArray<{
  status?: string;
  lowStockThreshold?: number;
  variants?: ReadonlyArray<VariantStockInput>;
}>): number {
  return summarizeStockAlertCounts(productList).total;
}

/** Roll every variant up into one product-level stock figure. */
export function summarizeProductStock(
  variants: ReadonlyArray<VariantStockInput & { variantId?: string }>,
  lowStockThreshold = 5
): VariantStockSummary & { variantCount: number; outOfStockVariants: number } {
  const totals = variants.reduce(
    (acc, variant) => {
      const one = summarizeVariantStock(variant, lowStockThreshold);
      acc.onHand += one.onHand;
      acc.reserved += one.reserved;
      acc.inTransit += one.inTransit;
      acc.damaged += one.damaged;
      acc.available += one.available;
      if (one.state === 'out') acc.outOfStockVariants += 1;
      return acc;
    },
    { onHand: 0, reserved: 0, inTransit: 0, damaged: 0, available: 0, outOfStockVariants: 0 }
  );

  const state: VariantStockState =
    totals.available <= 0 ? 'out' : totals.available <= lowStockThreshold ? 'low' : 'ok';

  return { ...totals, state, variantCount: variants.length };
}

/** Localised label for the pill next to a stock number. */
export function variantStockLabel(state: VariantStockState, isBn: boolean): string {
  if (state === 'out') return isBn ? 'স্টক আউট' : 'Out of stock';
  if (state === 'low') return isBn ? 'কম স্টক' : 'Low stock';
  return isBn ? 'স্টকে আছে' : 'In stock';
}

/** Short axis label for a variant row: "সাইজ M · রং লাল" style summary. */
export function describeVariantAxes(
  attributes: Record<string, string> | null | undefined,
  fallback = ''
): string {
  const entries = Object.entries(attributes ?? {})
    .filter(([, value]) => typeof value === 'string' && value.trim().length > 0)
    .slice(0, 3);
  if (entries.length === 0) return fallback;
  return entries.map(([key, value]) => `${key}: ${value}`).join(' · ');
}
