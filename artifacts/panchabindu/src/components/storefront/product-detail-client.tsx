'use client';
import { productImageUrl, productImageFallback } from '@/lib/storefront/product-image';
import { displayVariant } from '@/lib/storefront/display-variant';
import { localizedFetch as fetch } from '@/lib/i18n/localized-fetch';
import { uiText } from '@/lib/i18n/ui-text';

import { LocalizedText } from '@/components/ui/localized-text';


// src/components/storefront/product-detail-client.tsx
// Botanical Heritage Calm — Product Detail Page (PDP)
// Features:
//   - Frameless 4:5 portrait gallery (surface tone) with soft token elevation & thumbnail switcher
//   - Dynamic Variant Selector with live Poisha price, compare-at price, Public SKU, & stock status
//   - Interactive 64-District Delivery Rate & Lead-Time Estimator (Courier vs BD Post)
//   - Specifications Table, Verified Purchase Reviews, & Related Products Grid (4:5 Portrait Cards)
//   - Zero vendor/cost leakage — design tokens only (PDP-01): no arbitrary hex, no blurs

import * as React from 'react';
import { Link } from 'wouter';
import { useLocation } from 'wouter';
import {
  ShoppingBag,
  Heart,
  Star,
  ShieldCheck,
  Check,
  Minus,
  Plus,
  MapPin,
  ChevronRight,
  CheckCircle2,
  Share2,
  MessageSquarePlus,
} from 'lucide-react';
import type {
  CategoryRecord,
  ProductReviewRecord,
  PublicSafeSiteSettingsDTO,
} from '@/lib/db/repository';
import type { StorefrontProductDTO } from '@/types/domain';
import {
  BD_DISTRICTS,
  getDistrictById,
  getDistrictDeliveryRates,
} from '@/lib/geo/bd-geocode';
import { calculateDeliveryCharge, formatPoishaToBdt } from '@/lib/money';
import { salesUnitDisplay } from '@/lib/catalog/sales-unit-display';
import { formatLocaleNumber, toBanglaDigits } from '@/lib/i18n/dictionaries';
import { useLocaleStore } from '@/store/use-locale-store';
import { useCartStore, useCartStoreBase } from '@/store/use-cart-store';
import { prepareFlyToControl } from '@/lib/storefront/fly-to-control';
import { useWishlistStore } from '@/store/use-wishlist-store';
import { Button, Input } from '../ui/primitives';
import { ResponsiveSheet } from '../ui/responsive-sheet';
import { ProductCard } from './product-card';
import { StorefrontShell } from './storefront-shell';
import DepthCarousel from './vendor/react-bits/DepthCarousel';
import { trackProductView } from '@/lib/analytics/tracker';

export interface ProductDetailClientProps {
  siteSettings: PublicSafeSiteSettingsDTO;
  categories: CategoryRecord[];
  product: StorefrontProductDTO;
  leadTimeDays: number;
  reviews: ProductReviewRecord[];
  relatedProducts: StorefrontProductDTO[];
}

export function ProductDetailClient({
  siteSettings,
  categories,
  product,
  leadTimeDays,
  reviews,
  relatedProducts,
}: ProductDetailClientProps) {
  const [, navigate] = useLocation();
  const locale = useLocaleStore((s) => s.locale);
  const dict = useLocaleStore((s) => s.t());

  const addItem = useCartStore((s) => s.addItem);
  const setDrawerOpen = useCartStore((s) => s.setDrawerOpen);
  const isWishlisted = useWishlistStore((s) =>
    s.productIds.includes(product.productId)
  );
  const toggleWishlist = useWishlistStore((s) => s.toggleWishlist);

  const [selectedVariantId, setSelectedVariantId] = React.useState<string>(
    displayVariant(product.variants)?.variantId ?? ''
  );
  const [selectedImageIdx, setSelectedImageIdx] = React.useState(0);
  React.useEffect(() => setSelectedImageIdx(0), [product.productId]);
  const allImages = React.useMemo(
    () => product.images.length ? product.images.map(productImageUrl) : ['/assets/product-placeholder.svg'],
    [product.images]
  );
  const galleryItems = React.useMemo(
    () => allImages.map((image, index) => ({ image, alt: `${locale === 'bn' ? product.nameBn : product.nameEn} — ${index + 1}` })),
    [allImages, locale, product.nameBn, product.nameEn]
  );
  const [quantity, setQuantity] = React.useState(1);
  const [estimatorDistrictId, setEstimatorDistrictId] = React.useState<number>(47); // Default Dhaka (47)
  const [justAdded, setJustAdded] = React.useState(false);
  const [copiedLink, setCopiedLink] = React.useState(false);
  const [shareCopyFailed, setShareCopyFailed] = React.useState(false);


  // Review Submission Sheet State
  const reviewList = reviews;
  const [reviewSubmitted, setReviewSubmitted] = React.useState(false);
  const [isReviewSheetOpen, setIsReviewSheetOpen] = React.useState(false);
  const [revName, setRevName] = React.useState('');
  const [revPhone, setRevPhone] = React.useState('');
  const [revRating, setRevRating] = React.useState<number>(5);
  const [revComment, setRevComment] = React.useState('');
  const [revSubmitting, setRevSubmitting] = React.useState(false);
  const [revError, setRevError] = React.useState<string | null>(null);

  const selectedVariant =
    product.variants.find((v) => v.variantId === selectedVariantId) ??
    displayVariant(product.variants);

  const initialPricePoishaRef = React.useRef<number | undefined>(
    selectedVariant?.salePricePoisha
  );
  initialPricePoishaRef.current = selectedVariant?.salePricePoisha;
  React.useEffect(() => {
    trackProductView(product.productId, initialPricePoishaRef.current);
  }, [product.productId]);

  if (!selectedVariant) return null;

  const isOutOfStock = selectedVariant.stockAvailable <= 0;
  const isLowStock =
    !isOutOfStock && selectedVariant.stockAvailable <= product.lowStockThreshold;

  const category = categories.find((c) => c.id === product.categoryId);
  const displayName = locale === 'bn' ? product.nameBn : product.nameEn;
  const displayDesc =
    locale === 'bn' ? product.descriptionBn : product.descriptionEn;
  const ratingValue = (product.ratingAvgBp / 100).toFixed(1);

  // Calculate live delivery rate estimate for selected district and quantity
  const selectedDistrict =
    getDistrictById(estimatorDistrictId) ?? getDistrictById(47)!;
  const fallbackDistrictRates = getDistrictDeliveryRates(
    selectedDistrict.id,
    siteSettings.bdPostDefaultPerKgPoisha
  );
  const districtOverride =
    siteSettings.districtRateOverrides?.[selectedDistrict.id];
  const districtRates = districtOverride
    ? {
        base1KgPoisha: districtOverride.base1KgPoisha,
        extraPerKgPoisha: districtOverride.extraPerKgPoisha,
        bdPostPerKgPoisha: districtOverride.bdPostPerKgPoisha,
      }
    : fallbackDistrictRates;
  const isDistrictFreeDelivery = Boolean(
    districtOverride?.isFreeDeliveryDistrict
  );
  const lineWeightGrams = selectedVariant.weightGrams * quantity;
  const lineSubtotalPoisha = selectedVariant.salePricePoisha * quantity;

  const courierEstimate = calculateDeliveryCharge({
    method: 'courier',
    totalWeightGrams: lineWeightGrams,
    orderSubtotalPoisha: lineSubtotalPoisha,
    freeDeliveryThresholdPoisha: siteSettings.freeDeliveryThresholdPoisha,
    isGlobalFreeDelivery:
      siteSettings.globalFreeDelivery || isDistrictFreeDelivery,
    isAllItemsFreeDelivery: product.isFreeDelivery,
    courierBaseRate1KgPoisha: districtRates.base1KgPoisha,
    courierExtraPerKgPoisha: districtRates.extraPerKgPoisha,
    bdPostPerKgPoisha: districtRates.bdPostPerKgPoisha,
  });

  const bdPostEstimate = calculateDeliveryCharge({
    method: 'post_office',
    totalWeightGrams: lineWeightGrams,
    orderSubtotalPoisha: lineSubtotalPoisha,
    freeDeliveryThresholdPoisha: siteSettings.freeDeliveryThresholdPoisha,
    isGlobalFreeDelivery:
      siteSettings.globalFreeDelivery || isDistrictFreeDelivery,
    isAllItemsFreeDelivery: product.isFreeDelivery,
    courierBaseRate1KgPoisha: districtRates.base1KgPoisha,
    courierExtraPerKgPoisha: districtRates.extraPerKgPoisha,
    bdPostPerKgPoisha: districtRates.bdPostPerKgPoisha,
  });

  // The district picker only earns its place when rates can differ by
  // district. Product-level, site-wide and threshold-based free delivery
  // are all district-agnostic, so the selector removes itself for them.
  const isFreeDeliveryAcrossDistricts =
    product.isFreeDelivery ||
    siteSettings.globalFreeDelivery ||
    (siteSettings.freeDeliveryThresholdPoisha > 0 &&
      lineSubtotalPoisha >= siteSettings.freeDeliveryThresholdPoisha);

  const handleAddToCart = (openCheckout: boolean, source: HTMLButtonElement) => {
    if (isOutOfStock) return;
    const fly = openCheckout ? () => {} : prepareFlyToControl(source, 'cart', productImageUrl(selectedVariant.imageUrl ?? allImages[0]));
    const before = useCartStoreBase.getState().items.find(item => item.variantId === selectedVariant.variantId)?.quantity ?? 0;
    addItem(
      {
        productId: product.productId,
        variantId: selectedVariant.variantId,
        slug: product.slug,
        nameBn: product.nameBn,
        nameEn: product.nameEn,
        variantTitleBn: selectedVariant.titleBn,
        variantTitleEn: selectedVariant.titleEn,
        publicSku: selectedVariant.publicSku,
        imageUrl: selectedVariant.imageUrl ?? allImages[0],
        unitSalePricePoisha: selectedVariant.salePricePoisha,
        compareAtPricePoisha: selectedVariant.compareAtPricePoisha,
        weightGrams: selectedVariant.weightGrams,
        maxStockAvailable: selectedVariant.stockAvailable,
        isFreeDeliveryProduct: product.isFreeDelivery,
        requiresAdvanceCourierCharge: product.requiresAdvanceCourierCharge,
        customAdvanceDepositPoisha: product.customAdvanceDepositPoisha,
      },
      quantity
    );

    const after = useCartStoreBase.getState().items.find(item => item.variantId === selectedVariant.variantId)?.quantity ?? 0;
    if (after > before) fly();
    if (openCheckout) {
      setDrawerOpen(false);
      navigate('/checkout');
    } else {
      setJustAdded(true);
      window.setTimeout(() => setJustAdded(false), 1000);
    }
  };

  return (
    <StorefrontShell
      siteSettings={siteSettings}
      categories={categories}
      products={[product, ...relatedProducts]}
    >
      <div className="max-w-7xl mx-auto px-3.5 sm:px-4 py-5 sm:py-10 space-y-9 sm:space-y-14">
        {/* Breadcrumb */}
        <nav
          aria-label={uiText("Breadcrumb", locale)}
          className="flex flex-wrap items-center gap-1.5 text-xs text-muted"
        >
          <Link href="/" className="hover:text-accent hover:underline">
            {dict.common.home}
          </Link>
          <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          {category && (
            <>
              <Link
                href={`/category/${category.slug}`}
                className="text-muted hover:text-accent hover:underline"
              >
                {locale === 'bn' ? category.nameBn : category.nameEn}
              </Link>
              <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </>
          )}
          <span className="text-ink font-medium truncate max-w-[200px] sm:max-w-xs">
            {displayName}
          </span>
        </nav>

        {/* Main PDP 2-Column Editorial Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-10 lg:gap-12 items-start">
          {/* Left: 4:5 Portrait Product Image Gallery */}
          <div className="lg:col-span-6 min-w-0 space-y-3">
            <div className="relative aspect-[4/5] w-full rounded-2xl bg-surface/40">
              <DepthCarousel
                key={product.productId}
                items={galleryItems}
                activeIndex={selectedImageIdx}
                onChange={setSelectedImageIdx}
                labels={locale === 'bn'
                  ? { gallery: 'পণ্যের ছবির গ্যালারি', previous: 'আগের ছবি', next: 'পরের ছবি', slides: 'ছবি নির্বাচন', image: 'ছবি' }
                  : { gallery: 'Product image gallery', previous: 'Previous image', next: 'Next image', slides: 'Choose image', image: 'Image' }}
                cardWidth={500} cardHeight={625} radius={20}
                depth={360} spread={90} tilt={22} tiltDirection="right"
                perspective={1400} visibleCards={4} falloff={0.24} blur={5}
                autoplay autoplayDelay={5000} loop duration={500} ease="power2.inOut"
              />
              <div className="absolute z-[3001] top-3.5 left-3.5 flex flex-col gap-1.5 pointer-events-none">
                {isOutOfStock ? (
                  <span className="px-3 py-1 text-xs font-semibold bg-bg/95 text-danger rounded-md border border-border">
                    {dict.common.outOfStock}
                  </span>
                ) : isLowStock ? (
                  <span className="px-3 py-1 text-xs font-semibold bg-bg/95 text-warning rounded-md border border-border">
                    {dict.common.lowStockRemaining(
                      selectedVariant.stockAvailable
                    )}
                  </span>
                ) : product.isFreeDelivery ? (
                  <span className="px-3 py-1 text-xs font-semibold bg-bg/95 text-accent rounded-md border border-border">
                    {dict.common.freeDelivery}
                  </span>
                ) : null}
              </div>
            </div>

            {allImages.length > 1 && (
              <div className="flex items-center gap-2.5 sm:gap-3 overflow-x-auto scrollbar-none pb-1">
                {allImages.map((imgUrl, idx) => (
                  <button
                    key={`${imgUrl}-${idx}`}
                    type="button"
                    onClick={() => setSelectedImageIdx(idx)}
                    aria-label={locale === 'bn' ? `ছবি ${idx + 1} দেখুন` : `View image ${idx + 1}`}
                    aria-pressed={selectedImageIdx === idx}
                    className={`relative w-16 h-20 sm:w-20 sm:h-24 rounded-xl border overflow-hidden shrink-0 cursor-pointer transition-all ${
                      selectedImageIdx === idx
                        ? 'border-accent ring-2 ring-[var(--store-accent)]/20'
                        : 'border-border opacity-75 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={imgUrl}
                      alt={`${displayName} thumbnail ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      onError={productImageFallback}
                      className="object-cover" loading="lazy" decoding="async" style={{ position: 'absolute', height: '100%', width: '100%', inset: 0, color: 'transparent' }} />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right: Editorial Details, Variant Selector, Pricing & Estimator */}
          <div className="lg:col-span-6 min-w-0 space-y-5 sm:space-y-7">
            <div className="space-y-2.5 sm:space-y-3 border-b border-border pb-4 sm:pb-5">
              {/* Unboxed Metadata Row */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 font-semibold text-ink">
                    <Star
                      className="w-4 h-4 fill-accent text-accent"
                      aria-hidden="true"
                    />
                    <span className="tabular-nums">
                      {locale === 'bn' ? toBanglaDigits(ratingValue) : ratingValue}
                    </span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {formatLocaleNumber(product.reviewCount, locale)}{' '}
                    {locale === 'bn' ? 'টি রিভিউ' : 'Reviews'}
                  </span>
                  {!isOutOfStock && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-semibold ${
                          isLowStock ? 'text-warning' : 'text-success'
                        }`}
                      >
                        {isLowStock
                          ? dict.common.lowStockRemaining(
                              selectedVariant.stockAvailable
                            )
                          : dict.common.inStock}
                      </span>
                    </>
                  )}
                </div>

                <span className="font-mono text-muted">
                  <LocalizedText source={"SKU:"} area="storefront" />{" "}{selectedVariant.publicSku}
                </span>
              </div>

              <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink leading-snug tracking-tight">
                {displayName}
              </h1>

              <div className="flex items-baseline gap-3 pt-1 tabular-nums">
                <span className="text-2xl sm:text-3xl font-bold text-ink tracking-tight">
                  {formatPoishaToBdt(selectedVariant.salePricePoisha, locale)}
                  {product.salesUnit && <span className="text-sm font-medium text-muted"> / {salesUnitDisplay(product, locale)}</span>}
                </span>
                {selectedVariant.compareAtPricePoisha &&
                  selectedVariant.compareAtPricePoisha >
                    selectedVariant.salePricePoisha && (
                    <span className="text-sm text-muted line-through">
                      {formatPoishaToBdt(
                        selectedVariant.compareAtPricePoisha,
                        locale
                      )}
                    </span>
                  )}
              </div>
            </div>

            <p className="text-sm sm:text-[15px] text-muted leading-relaxed">
              {displayDesc}
            </p>

            {/* Dynamic Variant Selector */}
            {product.variants.length > 1 && <div className="space-y-2.5">
              <p className="block text-xs font-semibold uppercase tracking-wider text-muted">
                {locale === 'bn' ? 'ভ্যারিয়েন্ট নির্বাচন করুন' : 'Select Variant'}
              </p>
              <div className="flex flex-wrap gap-2.5">
                {product.variants.map((v) => {
                  const isSelected = v.variantId === selectedVariant.variantId;
                  const vOut = v.stockAvailable <= 0;
                  const title = locale === 'bn' ? v.titleBn : v.titleEn || v.titleBn;
                  const details = Object.values(v.attributes).filter((value) => value.trim() && !title.toLowerCase().includes(value.toLowerCase()));
                  return (
                    <button
                      key={v.variantId}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => {
                        setSelectedVariantId(v.variantId);
                        setQuantity(1);
                      }}
                      className={`min-h-[44px] px-4 py-2 text-xs sm:text-sm font-medium rounded-xl border transition-all cursor-pointer flex items-center gap-2 ${
                        isSelected
                          ? 'bg-[var(--store-accent)] text-white border-[var(--store-accent)] font-semibold'
                          : vOut
                          ? 'bg-surface text-muted border-border line-through'
                          : 'bg-bg text-ink border-border hover:border-accent'
                      }`}
                    >
                      <span>{[title, ...details].join(' · ')}</span>
                      <span
                        className={`text-xs tabular-nums ${
                          isSelected ? 'text-white/90' : 'text-muted'
                        }`}
                      >
                        ({formatPoishaToBdt(v.salePricePoisha, locale)})
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>}
            {product.variants.length === 1 && Object.keys(selectedVariant.attributes).length > 0 && (
              <p className="text-xs text-muted">{Object.entries(selectedVariant.attributes).filter(([, value]) => value.trim()).map(([key, value]) => `${key}: ${value}`).join(' · ')}</p>
            )}

            {/* Quantity & Primary Actions */}
            <div className="space-y-3.5 pt-1">
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex items-center border border-border rounded-xl bg-bg min-h-[44px]">
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    disabled={isOutOfStock || quantity <= 1}
                    aria-label={uiText("Decrease quantity", locale)}
                    className="px-3.5 py-2.5 text-ink hover:bg-surface rounded-l-xl disabled:opacity-40 cursor-pointer"
                  >
                    <Minus className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <span className="px-4 text-sm font-bold tabular-nums">
                    {formatLocaleNumber(quantity, locale)}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setQuantity((q) =>
                        Math.min(selectedVariant.stockAvailable, 100, q + 1)
                      )
                    }
                    disabled={
                      isOutOfStock || quantity >= Math.min(100, selectedVariant.stockAvailable)
                    }
                    aria-label={uiText("Increase quantity", locale)}
                    className="px-3.5 py-2.5 text-ink hover:bg-surface rounded-r-xl disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={(event) => { const fly = prepareFlyToControl(event.currentTarget, 'wishlist', productImageUrl(selectedVariant.imageUrl ?? allImages[0])); if (toggleWishlist(product.productId)) fly(); }}
                  aria-pressed={isWishlisted}
                  className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-xs sm:text-sm font-medium rounded-xl border border-border bg-bg text-ink hover:border-accent transition-colors cursor-pointer"
                >
                  <Heart
                    className={`w-4 h-4 ${
                      isWishlisted ? 'fill-[var(--store-terracotta)] text-[var(--store-terracotta)]' : 'text-ink'
                    }`}
                    aria-hidden="true"
                  />
                  <span>{dict.common.wishlist}</span>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    setCopiedLink(false);
                    setShareCopyFailed(false);
                    try {
                      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
                      await navigator.clipboard.writeText(window.location.href);
                      setCopiedLink(true);
                      window.setTimeout(() => setCopiedLink(false), 1500);
                    } catch { setShareCopyFailed(true); }
                  }}
                  className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-xs sm:text-sm font-medium rounded-xl border border-border bg-bg text-ink hover:border-accent transition-colors cursor-pointer"
                >
                  {copiedLink ? (
                    <Check className="w-4 h-4 text-success" aria-hidden="true" />
                  ) : (
                    <Share2 className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>
                    {copiedLink
                      ? locale === 'bn'
                        ? 'লিংক কপি হয়েছে'
                        : 'Link Copied'
                      : locale === 'bn'
                      ? 'শেয়ার'
                      : 'Share'}
                  </span>
                </button>
              </div>
              {shareCopyFailed && <div role="status" className="mt-2 space-y-1.5 text-xs text-ink/80">
                <p>{locale === 'bn' ? 'লিংক কপি করা যায়নি। নিচের লিংকটি নির্বাচন করে কপি করুন।' : 'Could not copy the link. Select and copy it below.'}</p>
                <input aria-label={locale === 'bn' ? 'শেয়ার করার লিংক' : 'Link to share'} readOnly value={typeof window !== 'undefined' ? window.location.href : ''} onFocus={event => event.currentTarget.select()} className="w-full min-h-11 rounded-lg border border-border bg-bg px-3 text-sm text-ink" />
              </div>}

<div className="product-purchase-actions grid grid-cols-2 gap-2.5 sm:gap-3">
                  <button
                    type="button"
                    disabled={isOutOfStock}
                    onClick={(event) => handleAddToCart(false, event.currentTarget)}
                    className="min-h-[48px] px-3 sm:px-5 py-3 rounded-xl border border-accent bg-bg text-accent hover:bg-accent-soft text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 sm:gap-2 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {justAdded ? (
                      <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <ShoppingBag className="w-4 h-4 shrink-0" aria-hidden="true" />
                    )}
                    <span className="truncate">
                      {justAdded
                        ? locale === 'bn'
                          ? 'যুক্ত হয়েছে'
                          : 'Added'
                        : dict.common.addToCart}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={isOutOfStock}
                    onClick={(event) => handleAddToCart(true, event.currentTarget)}
                    className="min-h-[48px] px-3 sm:px-5 py-3 rounded-xl bg-[var(--store-accent)] text-white hover:bg-[var(--store-accent-hover)] hover:shadow-[var(--store-shadow-card)] active:scale-[0.98] text-xs sm:text-sm font-semibold flex items-center justify-center transition-all cursor-pointer whitespace-nowrap"
                  >
                    {dict.common.buyNow}
                  </button>
                </div>
            </div>

            {/* Interactive 64-District Delivery Charge & Lead-Time Estimator */}
            <div className="p-4 sm:p-5 rounded-2xl border border-border bg-surface shadow-[var(--store-shadow-card)] space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <MapPin className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                  <span>
                    {locale === 'bn'
                      ? 'জেলাভিত্তিক ডেলিভারি চার্জ ও সময় হিসাব'
                      : 'District Delivery Rate & Time Estimator'}
                  </span>
                </div>

                {!isFreeDeliveryAcrossDistricts && (
                <select
                  aria-label={uiText("Select delivery district", locale)}
                  value={estimatorDistrictId}
                  onChange={(e) =>
                    setEstimatorDistrictId(Number(e.target.value))
                  }
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] px-3 py-1.5 text-xs font-medium border border-border rounded-lg bg-bg text-ink"
                >
                  {BD_DISTRICTS.map((d) => (
                    <option key={d.id} value={d.id}>
                      {locale === 'bn' ? d.name_bn : d.name_en}
                    </option>
                  ))}
                </select>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 border border-border rounded-xl bg-bg flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-ink">
                      {locale === 'bn'
                        ? 'কুরিয়ার হোম ডেলিভারি'
                        : 'Courier Home Delivery'}
                    </p>
                    <p className="text-muted mt-0.5">
                      {locale === 'bn' ? `আনুমানিক ${toBanglaDigits(leadTimeDays)}-${toBanglaDigits(leadTimeDays + 1)} কার্যদিবস` : `Est. ${leadTimeDays}-${leadTimeDays + 1} business days`}
                    </p>
                  </div>
                  <span className="text-sm font-bold text-ink tabular-nums">
                    {courierEstimate.isFreeDeliveryApplied
                      ? dict.common.freeDelivery
                      : formatPoishaToBdt(
                          courierEstimate.finalChargePoisha,
                          locale
                        )}
                  </span>
                </div>

                <div className="p-3.5 border border-border rounded-xl bg-bg flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-ink">
                      {locale === 'bn'
                        ? 'বাংলাদেশ ডাক বিভাগ (BD Post)'
                        : 'Bangladesh Post Office'}
                    </p>
                    <p className="text-muted mt-0.5">
                      {locale === 'bn'
                        ? 'সরকারি ডাক বিভাগ (জিপিও)'
                        : 'Government Post Office'}
                    </p>
                  </div>
                  <span className="text-sm font-bold text-ink tabular-nums">
                    {bdPostEstimate.isFreeDeliveryApplied
                      ? dict.common.freeDelivery
                      : formatPoishaToBdt(
                          bdPostEstimate.finalChargePoisha,
                          locale
                        )}
                  </span>
                </div>
              </div>

              {product.requiresAdvanceCourierCharge && (
                <div className="p-3 rounded-xl border border-warning/30 bg-bg text-xs text-warning flex items-start gap-2.5">
                  <span className="font-bold text-sm">ⓘ</span>
                  <div>
                    <span className="font-bold block">
                      {locale === 'bn'
                        ? 'অগ্রিম কুরিয়ার চার্জ প্রযোজ্য'
                        : 'Advance Courier Charge Required'}
                    </span>
                    <p className="mt-0.5 text-[11px] leading-relaxed">
                      {locale === 'bn'
                        ? 'এই পণ্যটির অর্ডার নিশ্চিত করতে কুরিয়ার ডেলিভারি চার্জ অগ্রিম ম্যানুয়াল বিকাশে পরিশোধ করতে হবে। অবশিষ্ট পণ্যের মূল্য ডেলিভারির সময় ক্যাশ অন ডেলিভারি (COD)-তে প্রদেয়।'
                        : 'To confirm the order for this artisan product, courier delivery charge must be paid in advance via manual bKash. Product price will be paid upon delivery (COD).'}
                    </p>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-muted">{siteSettings.trustBadges.map(badge => <span key={badge.id} className="inline-flex items-center gap-1.5"><ShieldCheck className="w-3.5 h-3.5 text-accent" />{locale === 'bn' ? badge.labelBn : badge.labelEn}</span>)}</div>
            </div>

            {/* Product Specifications */}
            {product.specs.length > 0 && (
              <div className="space-y-2.5">
                <h2 className="text-sm font-semibold text-ink">
                  {locale === 'bn' ? 'পণ্যের বিবরণী' : 'Product Specifications'}
                </h2>
                <div className="border border-border rounded-xl divide-y divide-border overflow-hidden text-xs">
                  {product.specs.map((spec, i) => (
                    <div
                      key={i}
                      className="grid grid-cols-3 gap-2 p-3 bg-bg items-center [&>*]:min-w-0 [&>*]:break-words"
                    >
                      <span className="text-muted font-medium">
                        {locale === 'bn' ? spec.labelBn : spec.labelEn}
                      </span>
                      <span className="col-span-2 text-ink font-semibold">
                        {locale === 'bn' ? spec.valueBn : spec.valueEn}
                      </span>
                    </div>
                  ))}
                  <div className="grid grid-cols-3 gap-2 p-3 bg-bg items-center [&>*]:min-w-0 [&>*]:break-words">
                    <span className="text-muted font-medium">
                      {locale === 'bn' ? 'কুরিয়ার প্যাকেটের ওজন' : 'Packed shipping weight'}
                    </span>
                    <span className="col-span-2 text-ink font-semibold tabular-nums">
                      {formatLocaleNumber(selectedVariant.weightGrams, locale)}{' '}
                      {locale === 'bn' ? 'গ্রাম' : 'g'}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Verified Customer Reviews */}
        <section id="reviews" className="space-y-5 border-t border-border pt-10">
          {reviewSubmitted && <p role="status" className="rounded-md border border-border bg-surface p-3 text-sm text-ink">
            {locale === 'bn' ? 'রিভিউ জমা হয়েছে। অনুমোদনের পর প্রকাশিত হবে।' : 'Review submitted. It will appear after approval.'}
          </p>}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-xl sm:text-2xl font-bold text-ink">
              {locale === 'bn'
                ? `গ্রাহক রিভিউ (${toBanglaDigits(reviewList.length)})`
                : `Customer Reviews (${reviewList.length})`}
            </h2>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsReviewSheetOpen(true)}
              leftIcon={
                <MessageSquarePlus className="w-4 h-4" aria-hidden="true" />
              }
            >
              {locale === 'bn' ? 'রিভিউ লিখুন' : 'Write a Review'}
            </Button>
          </div>

          {reviewList.length === 0 ? (
            <p className="text-sm text-muted">
              {locale === 'bn'
                ? 'এই পণ্যে এখনো কোনো রিভিউ যোগ হয়নি।'
                : 'No reviews yet for this product.'}
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
              {reviewList.map((rev) => (
                <div
                  key={rev.id}
                  className="p-4 sm:p-5 rounded-2xl border border-border bg-surface space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="text-sm font-bold text-ink">
                        {rev.customerName}
                      </span>
                      {rev.isVerifiedPurchase && (
                        <>
                          <span aria-hidden="true" className="text-muted">·</span>
                          <span className="inline-flex items-center gap-1 text-success font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{locale === 'bn' ? 'ভেরিফাইড ক্রেতা' : 'Verified Buyer'}</span>
                          </span>
                        </>
                      )}
                    </div>
                    <div className="flex items-center gap-0.5 text-accent shrink-0">
                      {Array.from({ length: rev.rating }).map((_, idx) => (
                        <Star
                          key={idx}
                          className="w-3.5 h-3.5 fill-[var(--store-terracotta)] text-[var(--store-terracotta)]"
                          aria-hidden="true"
                        />
                      ))}
                    </div>
                  </div>
                  <p className="text-xs sm:text-sm text-ink leading-relaxed">
                    {rev.comment}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Related Products (Frameless 4:5 Portrait Grid) */}
        {relatedProducts.length > 0 && (
          <section className="space-y-5 sm:space-y-6 border-t border-border pt-8 sm:pt-10">
            <h2 className="font-display text-xl sm:text-2xl font-bold text-ink">
              {locale === 'bn' ? 'সম্পর্কিত অন্যান্য পণ্য' : 'Related Products'}
            </h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-x-3 sm:gap-x-5 gap-y-6 sm:gap-y-10">
              {relatedProducts.map((rel) => (
                <ProductCard key={rel.productId} product={rel} />
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Responsive Review Submission Sheet */}
      <ResponsiveSheet
        open={isReviewSheetOpen}
        onOpenChange={setIsReviewSheetOpen}
        title={
          locale === 'bn'
            ? 'পণ্যটির জন্য আপনার রিভিউ লিখুন'
            : 'Write a Customer Review'
        }
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setRevError(null);
            setRevSubmitting(true);
            try {
              const res = await fetch('/api/reviews', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  productId: product.productId,
                  customerName: revName,
                  customerPhone: revPhone,
                  rating: revRating,
                  comment: revComment,
                }),
              });
              const data = (await res.json()) as {
                success: boolean;
                errorBn?: string;
                review?: ProductReviewRecord;
              };
              if (!res.ok || !data.success || !data.review) {
                setRevError(data.errorBn ?? 'রিভিউ জমা দিতে সমস্যা হয়েছে।');
              } else {
                 setReviewSubmitted(true);
                setRevName('');
                setRevPhone('');
                setRevComment('');
                setIsReviewSheetOpen(false);
              }
            } catch {
              setRevError('নেটওয়ার্ক ত্রুটি। আবার চেষ্টা করুন।');
            } finally {
              setRevSubmitting(false);
            }
          }}
          className="space-y-4"
        >
          <Input
            label={locale === 'bn' ? 'আপনার নাম *' : 'Your Name *'}
            value={revName}
            onChange={(e) => setRevName(e.target.value)}
            placeholder={locale === 'bn' ? 'যেমন: তানভীর আহমেদ' : 'Tanvir Ahmed'}
            required
          />
          <Input
            label={
              locale === 'bn'
                ? 'মোবাইল নম্বর * (ভেরিফায়েড ব্যাজ লগইন করা অ্যাকাউন্টের ডেলিভারিকৃত অর্ডার থেকে নির্ধারিত হয়)'
                : 'Mobile number * (verified badge requires a delivered order in your signed-in account)'
            }
            value={revPhone}
            onChange={(e) => setRevPhone(e.target.value)}
            placeholder="01712345678"
            required
          />
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-ink">
              {locale === 'bn' ? 'রেটিং নির্বাচন করুন *' : 'Select Rating *'}
            </label>
            <div className="flex items-center gap-2">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRevRating(star)}
                  className={`min-h-[40px] px-3 py-1.5 border rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer ${
                    revRating >= star
                      ? 'bg-[var(--store-accent)] text-white border-[var(--store-accent)]'
                      : 'bg-bg text-ink border-border'
                  }`}
                >
                  <Star className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  <span>{star}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-ink">
              {locale === 'bn' ? 'আপনার মতামত *' : 'Your Review *'}
            </label>
            <textarea
              rows={3}
              value={revComment}
              onChange={(e) => setRevComment(e.target.value)}
              placeholder={
                locale === 'bn'
                  ? 'পণ্যের মান ও ডেলিভারি সম্পর্কে আপনার অভিজ্ঞতা লিখুন...'
                  : 'Share your experience with the product quality...'
              }
              required
              className="w-full p-3 text-sm bg-bg text-ink border border-border rounded-xl"
            />
          </div>
          {revError && (
            <p className="text-xs font-medium text-danger">{revError}</p>
          )}
          <Button
            type="submit"
            variant="primary"
            size="lg"
            disabled={revSubmitting}
            className="w-full"
          >
            {revSubmitting
              ? locale === 'bn'
                ? 'জমা হচ্ছে...'
                : 'Submitting...'
              : locale === 'bn'
              ? 'রিভিউ জমা দিন'
              : 'Submit Review'}
          </Button>
        </form>
      </ResponsiveSheet>
    </StorefrontShell>
  );
}
