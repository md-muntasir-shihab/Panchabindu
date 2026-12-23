'use client';

import * as React from 'react';
import { Check, Minus, Package, Plus, Search, X } from 'lucide-react';
import { formatPoishaToBdt } from '@/lib/money';
import { productImageFallback } from '@/lib/storefront/product-image';
import { resolveProductVariantImage } from '@/lib/admin/smart-order-cart';
import type { CategoryRecord, InternalProductRecord } from '@/lib/db/repository';

export interface SmartCatalogPickerVariant {
  variantId: string;
  titleBn?: string;
  titleEn?: string;
  publicSku?: string;
  salePricePoisha?: number;
  stockAvailable?: number;
  weightGrams?: number;
  imageUrl?: string | null;
}

export interface SmartCatalogPickerProduct {
  productId?: string;
  id?: string;
  categoryId?: string | null;
  status?: string;
  nameBn?: string;
  nameEn?: string;
  images?: string[] | null;
  variants?: SmartCatalogPickerVariant[];
}

export interface SmartCatalogProductPickerProps {
  locale: 'bn' | 'en';
  products: Array<InternalProductRecord | SmartCatalogPickerProduct>;
  categories?: CategoryRecord[];
  /** Map of variantId -> currently selected quantity in cart/order */
  selectedQuantities: Record<string, number>;
  /** Called when adding 1 unit of a variant */
  onAddVariant: (productId: string, variantId: string, stockAvailable: number) => void;
  /** Optional inline quantity update when active variant is already selected */
  onChangeQuantity?: (variantId: string, nextQuantity: number, stockAvailable: number) => void;
  onRemoveVariant?: (variantId: string) => void;
  /** Compact layout for Order Details drawer vs full catalog list for Smart Order Entry */
  compact?: boolean;
  /** Allow selecting out-of-stock variants (disabled by default for stock safety) */
  allowOutOfStock?: boolean;
  idPrefix?: string;
}

function formatWeightCompact(grams: number | undefined, locale: 'bn' | 'en'): string {
  const g = Number.isFinite(grams) && (grams ?? 0) > 0 ? Math.round(grams!) : 500;
  if (g >= 1000) {
    const kg = (g / 1000).toFixed(g % 1000 === 0 ? 0 : 2);
    return locale === 'bn' ? `${kg} কেজি` : `${kg} kg`;
  }
  return locale === 'bn' ? `${g} গ্রাম` : `${g} g`;
}

function getEffectiveStock(v: SmartCatalogPickerVariant): number {
  return typeof v.stockAvailable === 'number' ? Math.max(0, v.stockAvailable) : 99;
}

/**
 * Minimalist grouped-by-product visual catalog picker.
 * Renders ONE card per product with clickable inline variant chips directly under the
 * product name so selecting a variant immediately live-updates the photo, SKU, price,
 * weight, stock, and +/- add controls without duplicating product cards.
 */
export function SmartCatalogProductPicker({
  locale,
  products,
  categories = [],
  selectedQuantities,
  onAddVariant,
  onChangeQuantity,
  onRemoveVariant,
  compact = false,
  allowOutOfStock = false,
  idPrefix = 'smart-catalog-picker',
}: SmartCatalogProductPickerProps) {
  const bn = locale === 'bn';
  const [search, setSearch] = React.useState('');
  const [categoryFilter, setCategoryFilter] = React.useState<string>('all');
  const [inStockOnly, setInStockOnly] = React.useState<boolean>(!allowOutOfStock);
  /** Per-product active variant selection: productKey -> variantId */
  const [activeVariantByProduct, setActiveVariantByProduct] = React.useState<Record<string, string>>({});

  const categoryNameMap = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const cat of categories) {
      map.set(cat.id, bn ? cat.nameBn : cat.nameEn);
    }
    return map;
  }, [categories, bn]);

  const activeProducts = React.useMemo(
    () => products.filter((p) => p.status !== 'archived' && p.status !== 'draft'),
    [products],
  );

  const availableCategoryIds = React.useMemo(() => {
    const set = new Set<string>();
    for (const p of activeProducts) {
      if (p.categoryId) set.add(p.categoryId);
    }
    return Array.from(set);
  }, [activeProducts]);

  interface GroupedProductRow {
    productKey: string;
    productId: string;
    product: InternalProductRecord | SmartCatalogPickerProduct;
    productName: string;
    categoryName: string;
    variants: SmartCatalogPickerVariant[];
    matchedVariantId?: string;
    totalStock: number;
  }

  const groupedProducts = React.useMemo<GroupedProductRow[]>(() => {
    const q = search.trim().toLowerCase();
    const out: GroupedProductRow[] = [];

    for (const prod of activeProducts) {
      const productId =
        ('productId' in prod && prod.productId) ||
        ('id' in prod && typeof prod.id === 'string' ? prod.id : '') ||
        '';
      if (!productId) continue;
      if (categoryFilter !== 'all' && prod.categoryId !== categoryFilter) continue;

      const allVariants = (prod.variants ?? []).filter((v) => Boolean(v.variantId));
      if (allVariants.length === 0) continue;

      const totalStock = allVariants.reduce((sum, v) => sum + getEffectiveStock(v), 0);
      if (inStockOnly && totalStock <= 0) continue;

      const categoryName = prod.categoryId ? (categoryNameMap.get(prod.categoryId) ?? '') : '';
      const productName = (bn ? prod.nameBn : prod.nameEn) || prod.nameBn || prod.nameEn || 'পণ্য';

      let matchedVariantId: string | undefined;
      if (q) {
        const productHaystack = `${prod.nameBn ?? ''} ${prod.nameEn ?? ''} ${categoryName}`.toLowerCase();
        const directProductMatch = productHaystack.includes(q);
        const variantMatch = allVariants.find((v) =>
          `${v.titleBn ?? ''} ${v.titleEn ?? ''} ${v.publicSku ?? ''}`
            .toLowerCase()
            .includes(q),
        );
        if (!directProductMatch && !variantMatch) continue;
        if (variantMatch && !directProductMatch) {
          matchedVariantId = variantMatch.variantId;
        }
      }

      out.push({
        productKey: productId,
        productId,
        product: prod,
        productName,
        categoryName,
        variants: allVariants,
        matchedVariantId,
        totalStock,
      });
    }

    return out;
  }, [activeProducts, categoryFilter, inStockOnly, search, categoryNameMap, bn]);

  const totalSelectedUnits = React.useMemo(
    () => Object.values(selectedQuantities).reduce((sum, n) => sum + (n > 0 ? n : 0), 0),
    [selectedQuantities],
  );

  return (
    <div className="space-y-3">
      {/* Search + In-Stock Filter Row */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1 min-w-0">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <input
            id={`${idPrefix}-search`}
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              bn
                ? 'পণ্যের নাম, ভ্যারিয়েন্ট বা SKU দিয়ে খুঁজুন...'
                : 'Search by product name, variant, or SKU...'
            }
            aria-label={bn ? 'ক্যাটালগ পণ্য খুঁজুন' : 'Search catalog products'}
            className="w-full min-h-[44px] rounded-xl border border-border bg-bg pl-9 pr-9 py-2 text-base md:text-sm text-ink placeholder:text-muted/80 focus:border-[#0c3527] focus:outline-none dark:focus:border-emerald-500"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label={bn ? 'খোঁজা মুছুন' : 'Clear search'}
              className="absolute right-1.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-muted hover:bg-surface hover:text-ink cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setInStockOnly((v) => !v)}
          aria-pressed={inStockOnly}
          className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
            inStockOnly
              ? 'border-[#0c3527]/30 bg-emerald-50 text-[#0c3527] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300'
              : 'border-border bg-bg text-muted hover:text-ink'
          }`}
        >
          {inStockOnly && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
          <span>{bn ? 'শুধু স্টকে আছে' : 'In stock only'}</span>
        </button>
      </div>

      {/* Category Filter Bar (Interactive Buttons) */}
      {availableCategoryIds.length > 1 && (
        <div
          className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
          role="group"
          aria-label={bn ? 'ক্যাটাগরি ফিল্টার' : 'Filter by category'}
        >
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            aria-pressed={categoryFilter === 'all'}
            className={`min-h-[34px] shrink-0 whitespace-nowrap rounded-lg border px-3 text-xs font-medium transition-colors cursor-pointer ${
              categoryFilter === 'all'
                ? 'border-[#0c3527] bg-[#0c3527] text-white dark:border-emerald-600 dark:bg-emerald-700'
                : 'border-border bg-bg text-muted hover:border-ink/30 hover:text-ink'
            }`}
          >
            {bn ? 'সব পণ্য' : 'All'}
          </button>
          {availableCategoryIds.map((catId) => {
            const label = categoryNameMap.get(catId);
            if (!label) return null;
            const active = categoryFilter === catId;
            return (
              <button
                key={catId}
                type="button"
                onClick={() => setCategoryFilter(catId)}
                aria-pressed={active}
                className={`min-h-[34px] shrink-0 whitespace-nowrap rounded-lg border px-3 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'border-[#0c3527] bg-[#0c3527] text-white dark:border-emerald-600 dark:bg-emerald-700'
                    : 'border-border bg-bg text-muted hover:border-ink/30 hover:text-ink'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}

      {/* Unboxed Result Summary Line */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted tabular-nums">
        <span>
          {bn
            ? `${groupedProducts.length}টি পণ্য · নামের নিচে ভ্যারিয়েন্ট বেছে ১ ক্লিকে যোগ করুন`
            : `${groupedProducts.length} products · pick a variant below each name to add`}
        </span>
        {totalSelectedUnits > 0 && (
          <span className="font-mono font-semibold text-[#0c3527] dark:text-emerald-300">
            {bn ? `নির্বাচিত: ${totalSelectedUnits} টি` : `Selected: ${totalSelectedUnits} units`}
          </span>
        )}
      </div>

      {/* Grouped Product List (1 card per product with inline clickable variant chips) */}
      {groupedProducts.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-surface/40 px-4 py-8 text-center text-xs text-muted">
          <Package className="mx-auto mb-1.5 h-5 w-5 opacity-60" aria-hidden="true" />
          <p className="font-medium text-ink">
            {bn ? 'এই খোঁজায় কোনো পণ্য পাওয়া যায়নি।' : 'No matching catalog products found.'}
          </p>
          {(search || categoryFilter !== 'all' || inStockOnly) && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setCategoryFilter('all');
                setInStockOnly(false);
              }}
              className="mt-2 inline-flex min-h-[36px] items-center rounded-lg border border-border bg-bg px-3 text-xs font-semibold text-ink hover:bg-surface cursor-pointer"
            >
              {bn ? 'সব ফিল্টার রিসেট করুন' : 'Reset filters'}
            </button>
          )}
        </div>
      ) : (
        <div
          className={`space-y-2.5 overflow-y-auto pr-1 ${
            compact ? 'max-h-[300px]' : 'max-h-[420px]'
          }`}
        >
          {groupedProducts.map((group) => {
            const explicitVarId = activeVariantByProduct[group.productKey];
            const fallbackVar =
              group.variants.find((v) => v.variantId === group.matchedVariantId) ??
              group.variants.find((v) => (selectedQuantities[v.variantId] ?? 0) > 0) ??
              group.variants.find((v) => getEffectiveStock(v) > 0) ??
              group.variants[0];
            const activeVariant =
              group.variants.find((v) => v.variantId === explicitVarId) ?? fallbackVar;

            const activeStock = getEffectiveStock(activeVariant);
            const activeOutOfStock = !allowOutOfStock && activeStock <= 0;
            const activeSelectedQty = selectedQuantities[activeVariant.variantId] ?? 0;
            const productTotalSelectedQty = group.variants.reduce(
              (sum, v) => sum + (selectedQuantities[v.variantId] ?? 0),
              0,
            );
            const maxQty = Math.min(100, Math.max(1, activeStock));
            const activeThumb = resolveProductVariantImage(group.product, activeVariant);
            const activePricePoisha = activeVariant.salePricePoisha ?? 0;
            const activeVariantLabel =
              (bn ? activeVariant.titleBn : activeVariant.titleEn) ||
              activeVariant.titleBn ||
              activeVariant.titleEn ||
              'Default';

            return (
              <div
                key={group.productKey}
                className={`rounded-xl border transition-colors ${
                  productTotalSelectedQty > 0
                    ? 'border-[#0c3527]/40 bg-emerald-50/35 dark:border-emerald-500/45 dark:bg-emerald-950/20'
                    : 'border-border bg-bg hover:border-emerald-800/30 hover:bg-surface/40'
                } ${compact ? 'p-2.5' : 'p-3'}`}
              >
                <div className="flex items-start gap-3">
                  {/* Live Variant/Product Photo */}
                  <div
                    className={`relative shrink-0 overflow-hidden rounded-lg border border-border/80 bg-surface ${
                      compact ? 'h-12 w-12' : 'h-14 w-14'
                    }`}
                  >
                    <img
                      src={activeThumb}
                      alt={`${group.productName} — ${activeVariantLabel}`}
                      onError={productImageFallback}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                    {productTotalSelectedQty > 0 && (
                      <span className="absolute right-0.5 top-0.5 flex h-5 min-w-[20px] items-center justify-center rounded-md bg-[#0c3527] px-1 font-mono text-[10px] font-bold text-white shadow-sm">
                        {productTotalSelectedQty}
                      </span>
                    )}
                  </div>

                  {/* Product Title + Inline Clickable Variant Chips + Live Metadata */}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs sm:text-sm font-bold text-ink leading-snug">
                          {group.productName}
                        </p>
                        {/* Clean Unboxed Metadata Row (Zero-Pill) */}
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted tabular-nums">
                          {group.categoryName && (
                            <>
                              <span>{group.categoryName}</span>
                              <span aria-hidden="true">·</span>
                            </>
                          )}
                          <span className="font-mono font-bold text-[#0c3527] dark:text-emerald-300">
                            {formatPoishaToBdt(activePricePoisha, locale)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              activeOutOfStock
                                ? 'font-semibold text-rose-700 dark:text-rose-400'
                                : activeStock <= 5
                                  ? 'font-semibold text-amber-700 dark:text-amber-400'
                                  : ''
                            }
                          >
                            {activeOutOfStock
                              ? (bn ? 'স্টক নেই' : 'Out of stock')
                              : `${bn ? 'স্টক' : 'Stock'} ${activeStock}`}
                          </span>
                          {!compact && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{formatWeightCompact(activeVariant.weightGrams, locale)}</span>
                            </>
                          )}
                          {activeVariant.publicSku && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono">{activeVariant.publicSku}</span>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Right Action: + Add or Inline Stepper for Active Variant */}
                      <div className="shrink-0">
                        {activeSelectedQty > 0 && onChangeQuantity ? (
                          <div className="inline-flex items-center gap-0.5 rounded-lg border border-[#0c3527]/30 bg-bg p-0.5 dark:border-emerald-700/60">
                            <button
                              type="button"
                              aria-label={
                                bn
                                  ? `${group.productName} (${activeVariantLabel}) কমান`
                                  : `Decrease ${group.productName} (${activeVariantLabel})`
                              }
                              onClick={() => {
                                if (activeSelectedQty <= 1 && onRemoveVariant) {
                                  onRemoveVariant(activeVariant.variantId);
                                } else {
                                  onChangeQuantity(
                                    activeVariant.variantId,
                                    Math.max(1, activeSelectedQty - 1),
                                    activeStock,
                                  );
                                }
                              }}
                              className="grid min-h-[36px] min-w-[36px] place-items-center rounded-md text-ink hover:bg-emerald-50 hover:text-[#0c3527] dark:hover:bg-emerald-950/60 cursor-pointer"
                            >
                              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <span className="min-w-[24px] text-center font-mono text-xs font-bold text-[#0c3527] dark:text-emerald-300 tabular-nums">
                              {activeSelectedQty}
                            </span>
                            <button
                              type="button"
                              disabled={!allowOutOfStock && activeSelectedQty >= maxQty}
                              aria-label={
                                bn
                                  ? `${group.productName} (${activeVariantLabel}) বাড়ান`
                                  : `Increase ${group.productName} (${activeVariantLabel})`
                              }
                              onClick={() =>
                                onAddVariant(group.productId, activeVariant.variantId, activeStock)
                              }
                              className="grid min-h-[36px] min-w-[36px] place-items-center rounded-md text-ink hover:bg-emerald-50 hover:text-[#0c3527] dark:hover:bg-emerald-950/60 disabled:opacity-40 cursor-pointer"
                            >
                              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={activeOutOfStock}
                            onClick={() =>
                              onAddVariant(group.productId, activeVariant.variantId, activeStock)
                            }
                            aria-label={
                              bn
                                ? `${group.productName} (${activeVariantLabel}) যোগ করুন`
                                : `Add ${group.productName} (${activeVariantLabel})`
                            }
                            className={`inline-flex min-h-[38px] items-center gap-1 rounded-lg px-3 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 ${
                              activeSelectedQty > 0
                                ? 'bg-[#0c3527] text-white hover:bg-[#124835] dark:bg-emerald-700 dark:hover:bg-emerald-600'
                                : 'border border-[#0c3527]/30 bg-bg text-[#0c3527] hover:bg-[#0c3527] hover:text-white dark:border-emerald-700/60 dark:text-emerald-300 dark:hover:bg-emerald-700 dark:hover:text-white'
                            }`}
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {activeSelectedQty > 0
                                ? (bn ? `আরো (+${activeSelectedQty})` : `Add (${activeSelectedQty})`)
                                : (bn ? 'যোগ করুন' : 'Add')}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Inline Clickable Variant Chips Directly Below Product Name */}
                    {group.variants.length > 1 ? (
                      <div
                        className="flex flex-wrap items-center gap-1.5 pt-0.5"
                        role="group"
                        aria-label={
                          bn
                            ? `${group.productName} ভ্যারিয়েন্ট নির্বাচন`
                            : `Select ${group.productName} variant`
                        }
                      >
                        {group.variants.map((v) => {
                          const vStock = getEffectiveStock(v);
                          const vOutOfStock = !allowOutOfStock && vStock <= 0;
                          const isActive = v.variantId === activeVariant.variantId;
                          const vQty = selectedQuantities[v.variantId] ?? 0;
                          const vLabel =
                            (bn ? v.titleBn : v.titleEn) || v.titleBn || v.titleEn || 'Default';
                          return (
                            <button
                              key={v.variantId}
                              type="button"
                              onClick={() =>
                                setActiveVariantByProduct((prev) => ({
                                  ...prev,
                                  [group.productKey]: v.variantId,
                                }))
                              }
                              aria-pressed={isActive}
                              className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                                isActive
                                  ? 'border-[#0c3527] bg-[#0c3527] text-white dark:border-emerald-500 dark:bg-emerald-700'
                                  : vOutOfStock
                                    ? 'border-dashed border-border/80 bg-surface/40 text-muted/70 line-through hover:text-muted'
                                    : vQty > 0
                                      ? 'border-emerald-700/40 bg-emerald-50/80 text-[#0c3527] dark:border-emerald-500/40 dark:bg-emerald-950/40 dark:text-emerald-200'
                                      : 'border-border bg-surface/50 text-ink hover:border-[#0c3527]/40 hover:bg-bg'
                              }`}
                            >
                              <span>{vLabel}</span>
                              {vQty > 0 && (
                                <span
                                  className={`font-mono text-[10px] font-bold ${
                                    isActive ? 'text-emerald-200' : 'text-[#0c3527] dark:text-emerald-300'
                                  }`}
                                >
                                  ×{vQty}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-[11px] text-muted">{activeVariantLabel}</p>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
