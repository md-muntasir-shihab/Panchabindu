'use client';
import { productImageUrl, productImageFallback } from '@/lib/storefront/product-image';
import { displayVariant } from '@/lib/storefront/display-variant';

// src/components/storefront/product-card.tsx
// Botanical Heritage Calm — Editorial 4:5 Portrait Product Card
// Features:
//   - 4:5 portrait image canvas (surface tone) with hover 2nd product photo swap
//   - Soft token-driven card elevation (see .store-product-media in index.css)
//   - Floating Quick-Add CTA on hover (desktop) + accessible touch bar (mobile, >=44px)
//   - Clean unboxed metadata, discount savings readout, & tabular-nums Poisha price
//   - Wishlist heart toggle & image with referrerPolicy="no-referrer"

import * as React from 'react';
import { Link } from 'wouter';
import { Heart, ShoppingBag, Star, Check } from 'lucide-react';
import type { StorefrontProductDTO } from '@/types/domain';
import { formatPoishaToBdt } from '@/lib/money';
import { salesUnitDisplay } from '@/lib/catalog/sales-unit-display';
import { formatLocaleNumber, toBanglaDigits } from '@/lib/i18n/dictionaries';
import { useLocaleStore } from '@/store/use-locale-store';
import { useCartStore, useCartStoreBase } from '@/store/use-cart-store';
import { prepareFlyToControl } from '@/lib/storefront/fly-to-control';
import { useWishlistStore } from '@/store/use-wishlist-store';

export interface ProductCardProps {
  product: StorefrontProductDTO;
}

export function ProductCard({ product }: ProductCardProps) {
  const locale = useLocaleStore((s) => s.locale);
  const dict = useLocaleStore((s) => s.t());
  const addItem = useCartStore((s) => s.addItem);
  const isWishlisted = useWishlistStore((s) => s.productIds.includes(product.productId));
  const toggleWishlist = useWishlistStore((s) => s.toggleWishlist);

  const [isHovered, setIsHovered] = React.useState(false);
  const [justAdded, setJustAdded] = React.useState(false);
  const addedTimerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (addedTimerRef.current !== null) {
        window.clearTimeout(addedTimerRef.current);
      }
    };
  }, []);

  const primaryVariant = displayVariant(product.variants);
  if (!primaryVariant) return null;

  const totalStock = product.variants.reduce((sum, v) => sum + v.stockAvailable, 0);
  const isOutOfStock = totalStock <= 0;
  const isLowStock = !isOutOfStock && totalStock <= product.lowStockThreshold;

  const hasDiscount = Boolean(
    primaryVariant.compareAtPricePoisha &&
      primaryVariant.compareAtPricePoisha > primaryVariant.salePricePoisha
  );
  const discountPercent = hasDiscount && primaryVariant.compareAtPricePoisha
    ? Math.max(
        1,
        Math.round(
          ((primaryVariant.compareAtPricePoisha - primaryVariant.salePricePoisha) /
            primaryVariant.compareAtPricePoisha) *
            100
        )
      )
    : 0;

  const primaryImage = productImageUrl(product.images[0]);
  const secondaryImage = product.images[1] ? productImageUrl(product.images[1]) : primaryImage;
  const activeImage = isHovered ? secondaryImage : primaryImage;

  const displayName = locale === 'bn' ? product.nameBn : product.nameEn;
  const ratingValue = (product.ratingAvgBp / 100).toFixed(1);

  const handleQuickAdd = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (isOutOfStock) return;

    const targetVariant = primaryVariant;

    const fly = prepareFlyToControl(e.currentTarget, 'cart', primaryImage);
    const before = useCartStoreBase.getState().items.find(item => item.variantId === targetVariant.variantId)?.quantity ?? 0;
    addItem(
      {
        productId: product.productId,
        variantId: targetVariant.variantId,
        slug: product.slug,
        nameBn: product.nameBn,
        nameEn: product.nameEn,
        variantTitleBn: targetVariant.titleBn,
        variantTitleEn: targetVariant.titleEn,
        publicSku: targetVariant.publicSku,
        imageUrl: productImageUrl(targetVariant.imageUrl ?? primaryImage),
        unitSalePricePoisha: targetVariant.salePricePoisha,
        compareAtPricePoisha: targetVariant.compareAtPricePoisha,
        weightGrams: targetVariant.weightGrams,
        maxStockAvailable: targetVariant.stockAvailable,
        isFreeDeliveryProduct: product.isFreeDelivery,
        requiresAdvanceCourierCharge: product.requiresAdvanceCourierCharge,
        customAdvanceDepositPoisha: product.customAdvanceDepositPoisha,
      },
      1
    );

    const after = useCartStoreBase.getState().items.find(item => item.variantId === targetVariant.variantId)?.quantity ?? 0;
    if (after <= before) return;
    fly();
    setJustAdded(true);
    if (addedTimerRef.current !== null) {
      window.clearTimeout(addedTimerRef.current);
    }
    addedTimerRef.current = window.setTimeout(() => {
      setJustAdded(false);
      addedTimerRef.current = null;
    }, 1500);
  };

  return (
    <article
      className="store-product-card group flex flex-col justify-between bg-transparent min-w-0"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <div className="min-w-0">
        {/* 4:5 Editorial Portrait Image Canvas */}
        <div className="relative aspect-[4/5] w-full overflow-hidden rounded-2xl bg-surface store-product-media">
          <Link
            href={`/product/${product.slug}`}
            className="block w-full h-full relative"
            aria-label={displayName}
          >
            <img
              src={activeImage}
              alt={displayName}
              referrerPolicy="no-referrer"
              onError={productImageFallback}
              className="object-cover transition-transform duration-500 ease-out group-hover:scale-105"
              loading="lazy"
              decoding="async"
              style={{ position: 'absolute', height: '100%', width: '100%', inset: 0, color: 'transparent' }}
            />
          </Link>

          {/* Subtle Top-Left Editorial Status Tag (bounded to avoid colliding with wishlist button on 360px 2-col) */}
          <div className="absolute top-2.5 left-2.5 sm:top-3 sm:left-3 max-w-[calc(100%-3.5rem)] sm:max-w-[calc(100%-4rem)] flex flex-col gap-1 z-10 pointer-events-none">
            {isOutOfStock ? (
              <span className="px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md sm:rounded-lg font-mono text-[9px] sm:text-[10px] font-semibold uppercase tracking-[0.06em] bg-bg/95 text-danger border border-border truncate shadow-[var(--store-shadow-chrome)]">
                {dict.common.outOfStock}
              </span>
            ) : isLowStock ? (
              <span className="px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md sm:rounded-lg font-mono text-[9px] sm:text-[10px] font-semibold uppercase tracking-[0.06em] bg-bg/95 text-[var(--store-terracotta)] border border-border truncate shadow-[var(--store-shadow-chrome)]">
                {dict.common.lowStockRemaining(totalStock)}
              </span>
            ) : product.isFreeDelivery ? (
              <span className="px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md sm:rounded-lg font-mono text-[9px] sm:text-[10px] font-semibold uppercase tracking-[0.06em] bg-bg/95 text-accent border border-border truncate shadow-[var(--store-shadow-chrome)]">
                {dict.common.freeDelivery}
              </span>
            ) : product.requiresAdvanceCourierCharge ? (
              <span className="px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md sm:rounded-lg font-mono text-[9px] sm:text-[10px] font-semibold uppercase tracking-[0.06em] bg-bg/95 text-[var(--store-terracotta)] border border-border truncate shadow-[var(--store-shadow-chrome)]">
                {locale === 'bn' ? 'অগ্রিম চার্জ' : 'Advance'}
              </span>
            ) : null}
          </div>

          {/* Floating Wishlist Button */}
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const fly = prepareFlyToControl(e.currentTarget, 'wishlist', primaryImage);
              if (toggleWishlist(product.productId)) fly();
            }}
            aria-label={
              isWishlisted
                ? `Remove ${displayName} from wishlist`
                : `Add ${displayName} to wishlist`
            }
            aria-pressed={isWishlisted}
            className="absolute top-2 right-2 sm:top-3 sm:right-3 w-11 h-11 flex items-center justify-center rounded-full bg-bg/95 text-ink border border-border shadow-[var(--store-shadow-chrome)] hover:bg-white hover:border-accent cursor-pointer z-10 transition-all active:scale-95"
          >
            <Heart
              className={`w-4 h-4 transition-colors ${
                isWishlisted ? 'fill-[var(--store-terracotta)] text-[var(--store-terracotta)]' : 'text-ink'
              }`}
              aria-hidden="true"
            />
          </button>

          {/* Desktop Hover Quick-Add Overlay CTA */}
          <div className="hidden sm:block absolute inset-x-3 bottom-3 z-10 opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 focus-within:opacity-100 focus-within:translate-y-0 transition-all duration-200">
            <button
              type="button"
              disabled={isOutOfStock}
              onClick={handleQuickAdd}
              className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl font-mono text-[11px] font-semibold uppercase tracking-[0.12em] flex items-center justify-center gap-2 transition-all cursor-pointer shadow-[var(--store-shadow-card)] ${
                isOutOfStock
                  ? 'bg-bg/95 text-ink/75 border border-border cursor-not-allowed'
                  : 'bg-[var(--store-accent)] text-white hover:bg-[var(--store-accent-hover)] hover:shadow-[var(--store-shadow-card-hover)] active:scale-[0.98]'
              }`}
            >
              {justAdded ? (
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ShoppingBag className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>
                {isOutOfStock
                  ? dict.common.outOfStock
                  : justAdded
                  ? locale === 'bn'
                    ? 'যুক্ত হয়েছে'
                    : 'Added'
                  : dict.common.addToCart}
              </span>
            </button>
          </div>
        </div>

        {/* Frameless Editorial Typography Below Image */}
        <div className="pt-3 sm:pt-4 space-y-1.5 min-w-0">
          {/* Unboxed Metadata Line */}
          <div className="flex items-center justify-between gap-1.5 text-[10px] sm:text-[11px] text-ink/80 min-w-0 overflow-hidden">
            <div className="flex items-center gap-1 sm:gap-1.5 min-w-0 overflow-hidden">
              <span className="inline-flex items-center gap-0.5 sm:gap-1 font-medium text-ink shrink-0">
                <Star className="w-2.5 h-2.5 sm:w-3 sm:h-3 fill-[var(--store-terracotta)] text-[var(--store-terracotta)]" aria-hidden="true" />
                <span className="font-mono tabular-nums">
                  {locale === 'bn' ? toBanglaDigits(ratingValue) : ratingValue}
                </span>
                <span className="text-ink/75 font-normal">
                  ({formatLocaleNumber(product.reviewCount, locale)})
                </span>
              </span>
              {!isOutOfStock && (
                <>
                  <span aria-hidden="true" className="shrink-0">·</span>
                  <span className="font-mono text-[9px] sm:text-[10px] uppercase tracking-[0.05em] text-success font-medium truncate">
                    {dict.common.inStock}
                  </span>
                </>
              )}
            </div>

            {product.variants.length > 1 && (
              <span className="hidden sm:inline font-mono text-[10px] text-ink/70 shrink-0 tabular-nums">
                {formatLocaleNumber(product.variants.length, locale)}{' '}
                {locale === 'bn' ? 'ভ্যারিয়েন্ট' : 'options'}
              </span>
            )}
          </div>

          {/* Product Name */}
          <Link
            href={`/product/${product.slug}`}
            className="block font-display text-[15px] sm:text-[1.15rem] font-semibold text-ink group-hover:text-[var(--store-terracotta)] hover:underline decoration-[var(--store-terracotta)] decoration-1 underline-offset-4 line-clamp-2 leading-snug transition-colors"
          >
            {displayName}
          </Link>

          {/* Price Row */}
          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 pt-0.5 tabular-nums">
            <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
              <span className="text-[15px] sm:text-lg font-bold text-ink tracking-tight">
                {formatPoishaToBdt(primaryVariant.salePricePoisha, locale)}
                {product.salesUnit && <span className="text-xs font-medium text-muted"> / {salesUnitDisplay(product, locale)}</span>}
              </span>
              {hasDiscount && primaryVariant.compareAtPricePoisha && (
                <span className="text-[11px] sm:text-xs text-muted line-through">
                  {formatPoishaToBdt(primaryVariant.compareAtPricePoisha, locale)}
                </span>
              )}
            </div>

            {discountPercent > 0 && (
              <span className="font-mono text-[10px] sm:text-[11px] font-semibold text-[var(--store-terracotta)]">
                -{formatLocaleNumber(discountPercent, locale)}%
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Mobile Touch-Accessible Quick-Add Button */}
      <div className="sm:hidden pt-2.5">
        <button
          type="button"
          disabled={isOutOfStock}
          onClick={handleQuickAdd}
          className={`w-full min-h-[44px] px-3 py-2 rounded-xl font-mono text-[10px] font-semibold uppercase tracking-[0.06em] flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shadow-[var(--store-shadow-chrome)] ${
            isOutOfStock
              ? 'bg-surface text-ink/75 border border-border cursor-not-allowed'
              : 'bg-[var(--store-accent)] text-white active:scale-[0.98]'
          }`}
        >
          {justAdded ? (
            <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <ShoppingBag className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          )}
          <span className="truncate">
            {isOutOfStock
              ? dict.common.outOfStock
              : justAdded
              ? locale === 'bn'
                ? 'যুক্ত হয়েছে'
                : 'Added'
              : locale === 'bn'
              ? 'কার্টে যোগ'
              : 'Add to Cart'}
          </span>
        </button>
      </div>
    </article>
  );
}
