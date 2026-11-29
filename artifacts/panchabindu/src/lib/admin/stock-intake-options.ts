/**
 * Stock receiving pickers — shared shaping helpers.
 *
 * The vendor stock-intake form and the QC receipt form both need the same tiny
 * list of variants. The server exposes it as `stockIntakeVariants` for every
 * non-vendor role; when an older snapshot only carries the super-admin Product 360
 * aggregate we fall back to that, so the picker never goes empty.
 *
 * Every helper here is pure, so the wording, ordering and Bangla digits are
 * covered by unit tests instead of being re-invented in each form.
 */

import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import type {
  Product360VariantDTO,
  StockIntakeVariantDTO,
} from '@/lib/admin/phase4c-service';

const STATUS_LABEL_BN: Record<string, string> = {
  draft: 'ড্রাফট',
  active: 'সক্রিয়',
  archived: 'আর্কাইভড',
};

const STATUS_LABEL_EN: Record<string, string> = {
  draft: 'Draft',
  active: 'Active',
  archived: 'Archived',
};

/** Adapt the Product 360 aggregate into the minimal picker row (fallback path). */
export function toStockIntakeOption(
  variant: Product360VariantDTO
): StockIntakeVariantDTO {
  return {
    variantId: variant.variantId,
    productId: variant.productId,
    productNameBn: variant.productNameBn,
    productNameEn: variant.productNameBn,
    variantTitleBn: variant.variantTitleBn,
    variantTitleEn: variant.variantTitleBn,
    publicSku: variant.publicSku,
    internalVendorSku: variant.internalVendorSku ?? '',
    vendorId: variant.vendorId ?? '',
    vendorNameBn: variant.vendorNameBn ?? '',
    // Product 360 carries no status; treat it as active so the badge is not misleading.
    productStatus: 'active',
    productCreatedAt: null,
    stockOnHand: variant.stockOnHand,
    stockAvailable: variant.stockAvailable,
    stockReserved: variant.stockReserved,
    supplierCostPoisha: variant.supplierCostPoisha ?? 0,
  };
}

/** Always return a non-empty-source list: server list first, Product 360 as fallback. */
export function resolveStockIntakeOptions(
  serverList: readonly StockIntakeVariantDTO[] | undefined,
  fallbackProduct360: readonly Product360VariantDTO[] | undefined
): StockIntakeVariantDTO[] {
  if (serverList && serverList.length > 0) return [...serverList];
  return (fallbackProduct360 ?? []).map(toStockIntakeOption);
}

/** `BG-DZC-701 — ড্রাফট শূন্য পণ্য (ফ্রি) · স্টক: ০ · ড্রাফট` */
export function formatStockIntakeOptionLabel(
  option: StockIntakeVariantDTO,
  locale: 'bn' | 'en'
): string {
  const productName =
    locale === 'bn' ? option.productNameBn : option.productNameEn || option.productNameBn;
  const variantTitle =
    locale === 'bn' ? option.variantTitleBn : option.variantTitleEn || option.variantTitleBn;
  const stockLabel = locale === 'bn' ? 'স্টক' : 'Stock';
  const statusLabel =
    locale === 'bn'
      ? STATUS_LABEL_BN[option.productStatus] ?? option.productStatus
      : STATUS_LABEL_EN[option.productStatus] ?? option.productStatus;
  return `${option.publicSku} — ${productName} (${variantTitle}) · ${stockLabel}: ${formatLocaleNumber(
    option.stockAvailable,
    locale
  )} · ${statusLabel}`;
}

/** True when the picker row was created recently — used to highlight "নতুন". */
export function isRecentlyAddedOption(
  option: StockIntakeVariantDTO,
  options: { now?: Date | string; withinDays?: number } = {}
): boolean {
  if (!option.productCreatedAt) return false;
  const created = Date.parse(option.productCreatedAt);
  if (Number.isNaN(created)) return false;
  const nowSource = options.now ? Date.parse(String(options.now)) : Date.now();
  const now = Number.isNaN(nowSource) ? Date.now() : nowSource;
  const days = (now - created) / 86_400_000;
  return days >= 0 && days <= (options.withinDays ?? 7);
}
