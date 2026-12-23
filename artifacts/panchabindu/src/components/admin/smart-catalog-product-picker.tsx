'use client';

import * as React from 'react';
import { Check, Minus, Package, Plus, Search, X } from 'lucide-react';
import { formatPoishaToBdt } from '@/lib/money';
import { productImageFallback } from '@/lib/storefront/product-image';
import { resolveProductVariantImage } from '@/lib/admin/smart-order-cart';
import type { CategoryRecord, InternalProductRecord } from '@/lib/db/repository';

export interface SmartCatalogPickerProduct {
  productId?: string;
  id?: string;
  categoryId?: string | null;
  status?: string;
  nameBn?: string;
  nameEn?: string;
  images?: string[] | null;
  variants?: Array<{
    variantId: string;
    titleBn?: string;
    titleEn?: string;
    publicSku?: string;
    salePricePoisha?: number;
    stockAvailable?: number;
    weightGrams?: number;
    imageUrl?: string | null;
  }>;
}

export interface SmartCatalogProductPickerProps {
  locale: 'bn' | 'en';
  products: Array<InternalProductRecord | SmartCatalogPickerProduct>;
  categories?: CategoryRecord[];
  /** Map of variantId -> currently selected quantity in cart/order */
  selectedQuantities: Record<string, number>;
  /** Called when adding 1 unit of a variant (or incrementing from catalog row) */
  onAddVariant: (productId: string, variantId: string, stockAvailable: number) => void;
  /** Optional inline decrement/remove when variant is already selected */
  onChangeQuantity?: (variantId: string, nextQuantity: number, stockAvailable: number) => void;
  onRemoveVariant?: (variantId: string) => void;
  /** Compact layout for Order Details drawer vs full catalog grid for Smart Order Entry */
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

  const flatRows = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeProducts.flatMap((product) => {
      const productId = product.productId ?? (product as SmartCatalogPickerProduct).id ?? '';
      if (!productId) return [];
      if (categoryFilter !== 'all' && product.categoryId !== categoryFilter) return [];

      return (product.variants ?? []).flatMap((variant) => {
        const stockAvailable = Math.max(0, Math.floor(variant.stockAvailable ?? 0));
        const inCartQty = selectedQuantities[variant.variantId] ?? 0;
        if (inStockOnly && stockAvailable <= 0 && inCartQty <= 0) return [];

        if (q) {
          const haystack = [
            product.nameBn ?? '',
            product.nameEn ?? '',
            variant.titleBn ?? '',
            variant.titleEn ?? '',
            variant.publicSku ?? '',
            product.categoryId ? (categoryNameMap.get(product.categoryId) ?? '') : '',
          ]
            .join(' ')
            .toLowerCase();
          if (!haystack.includes(q)) return [];
        }

        return [
          {
            productId,
            product,
            variant,
            stockAvailable,
            inCartQty,
            imageSrc: resolveProductVariantImage(product, variant),
          },
        ];
      });
    });
  }, [activeProducts, categoryFilter, inStockOnly, search, selectedQuantities, categoryNameMap]);

  const selectedCount = React.useMemo(
    () => Object.values(selectedQuantities).filter((qty) => qty > 0).length,
    [selectedQuantities],
  );

  return (
    <div className="space-y-3 rounded-xl border border-border bg-surface/40 p-3">
      {/* Search + Stock Toggle */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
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
          className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors cursor-pointer ${
            inStockOnly
              ? 'border-[#0c3527]/30 bg-emerald-50/80 text-[#0c3527] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300'
              : 'border-border bg-bg text-muted hover:text-ink'
          }`}
        >
          <Check
            className={`h-3.5 w-3.5 ${inStockOnly ? 'opacity-100' : 'opacity-30'}`}
            aria-hidden="true"
          />
          <span>{bn ? 'শুধু স্টকে আছে' : 'In stock only'}</span>
        </button>
      </div>

      {/* Category Filter Strip (only shown when multiple categories exist) */}
      {!compact && availableCategoryIds.length > 1 && (
        <div
          className="flex items-center gap-1.5 overflow-x-auto pb-1"
          role="group"
          aria-label={bn ? 'ক্যাটাগরি ফিল্টার' : 'Category filter'}
        >
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            aria-pressed={categoryFilter === 'all'}
            className={`shrink-0 min-h-[34px] rounded-lg px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
              categoryFilter === 'all'
                ? 'bg-[#0c3527] text-white dark:bg-emerald-700'
                : 'bg-bg border border-border text-muted hover:text-ink'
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
                className={`shrink-0 min-h-[34px] rounded-lg px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0c3527] text-white dark:bg-emerald-700'
                    : 'bg-bg border border-border text-muted hover:text-ink'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}

      {/* Visual Product & Variant List with Real Thumbnails */}
      {flatRows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-bg/70 py-6 px-4 text-center text-xs text-muted">
          <Package className="mx-auto mb-1.5 h-5 w-5 opacity-60" aria-hidden="true" />
          <p className="font-medium text-ink">
            {bn ? 'এই শর্তে কোনো পণ্য পাওয়া যায়নি।' : 'No matching catalog products found.'}
          </p>
        </div>
      ) : (
        <div
          className={`overflow-y-auto pr-1 ${
            compact
              ? 'max-h-[240px] space-y-1.5'
              : 'max-h-[340px] grid grid-cols-1 sm:grid-cols-2 gap-2'
          }`}
        >
          {flatRows.map(({ productId, product, variant, stockAvailable, inCartQty, imageSrc }) => {
            const name = bn ? (product.nameBn || product.nameEn || '') : (product.nameEn || product.nameBn || '');
            const varTitle = bn
              ? (variant.titleBn || variant.titleEn || '')
              : (variant.titleEn || variant.titleBn || '');
            const outOfStock = stockAvailable <= 0 && !allowOutOfStock;
            const isSelected = inCartQty > 0;
            const maxAddable = allowOutOfStock ? 100 : Math.min(100, stockAvailable);

            return (
              <div
                key={variant.variantId}
                className={`flex items-center gap-2.5 rounded-xl border p-2 transition-colors ${
                  isSelected
                    ? 'border-[#0c3527]/40 bg-emerald-50/60 dark:border-emerald-600/60 dark:bg-emerald-950/35'
                    : outOfStock
                      ? 'border-border/70 bg-bg/50 opacity-60'
                      : 'border-border bg-bg hover:border-[#0c3527]/35 dark:hover:border-emerald-700/60'
                }`}
              >
                <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-border bg-surface">
                  <img
                    src={imageSrc}
                    onError={productImageFallback}
                    alt={name}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                  {isSelected && (
                    <span
                      aria-hidden="true"
                      className="absolute right-0.5 top-0.5 grid h-4 w-4 place-items-center rounded-full bg-[#0c3527] text-white shadow-xs"
                    >
                      <Check className="h-2.5 w-2.5" />
                    </span>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold text-ink leading-tight">{name}</p>
                  <p className="truncate text-[11px] text-muted leading-tight mt-0.5">
                    {varTitle}
                    {variant.publicSku ? ` · ${variant.publicSku}` : ''}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] tabular-nums">
                    <span className="font-mono font-bold text-[#0c3527] dark:text-emerald-300">
                      {formatPoishaToBdt(variant.salePricePoisha ?? 0, locale)}
                    </span>
                    <span aria-hidden="true" className="text-muted/60">·</span>
                    <span
                      className={`font-semibold ${
                        stockAvailable > 5
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : stockAvailable > 0
                            ? 'text-amber-700 dark:text-amber-300'
                            : 'text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {stockAvailable > 0
                        ? (bn ? `স্টক ${stockAvailable}` : `Stock ${stockAvailable}`)
                        : (bn ? 'স্টক নেই' : 'Out of stock')}
                    </span>
                    {!compact && (
                      <>
                        <span aria-hidden="true" className="text-muted/60">·</span>
                        <span className="text-muted">
                          {formatWeightCompact(variant.weightGrams, locale)}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {/* Action: Add or Inline Stepper */}
                <div className="shrink-0">
                  {isSelected && onChangeQuantity ? (
                    <div className="inline-flex items-center rounded-lg border border-[#0c3527]/30 bg-bg p-0.5 dark:border-emerald-700/60">
                      <button
                        type="button"
                        aria-label={bn ? `${name} কমান` : `Decrease ${name}`}
                        onClick={() => {
                          if (inCartQty <= 1 && onRemoveVariant) {
                            onRemoveVariant(variant.variantId);
                          } else if (inCartQty > 1) {
                            onChangeQuantity(variant.variantId, inCartQty - 1, maxAddable);
                          }
                        }}
                        className="grid h-8 w-8 place-items-center rounded-md text-ink hover:bg-emerald-50 hover:text-[#0c3527] dark:hover:bg-emerald-950/60 cursor-pointer"
                      >
                        <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <span className="w-6 text-center font-mono text-xs font-bold text-[#0c3527] dark:text-emerald-300 tabular-nums">
                        {inCartQty}
                      </span>
                      <button
                        type="button"
                        aria-label={bn ? `${name} বাড়ান` : `Increase ${name}`}
                        disabled={inCartQty >= maxAddable}
                        onClick={() =>
                          onChangeQuantity(
                            variant.variantId,
                            Math.min(maxAddable, inCartQty + 1),
                            maxAddable,
                          )
                        }
                        className="grid h-8 w-8 place-items-center rounded-md text-ink hover:bg-emerald-50 hover:text-[#0c3527] dark:hover:bg-emerald-950/60 disabled:opacity-40 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={outOfStock}
                      onClick={() => onAddVariant(productId, variant.variantId, stockAvailable)}
                      className={`inline-flex min-h-[38px] items-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 ${
                        isSelected
                          ? 'border border-[#0c3527]/30 bg-bg text-[#0c3527] hover:bg-emerald-50 dark:border-emerald-600/60 dark:text-emerald-300'
                          : 'bg-[#0c3527] text-white hover:bg-[#144d39] dark:bg-emerald-700 dark:hover:bg-emerald-600'
                      }`}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {isSelected
                          ? (bn ? `আরো (${inCartQty})` : `Add (${inCartQty})`)
                          : (bn ? 'যোগ' : 'Add')}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Compact Footer Count */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] text-muted tabular-nums">
        <span>
          {bn
            ? `${flatRows.length}টি ভ্যারিয়েন্ট দেখানো হচ্ছে`
            : `Showing ${flatRows.length} variants`}
        </span>
        {selectedCount > 0 && (
          <span className="font-semibold text-[#0c3527] dark:text-emerald-300">
            {bn
              ? `${selectedCount}টি পণ্য অর্ডারে নির্বাচিত`
              : `${selectedCount} selected in order`}
          </span>
        )}
      </div>
    </div>
  );
}
