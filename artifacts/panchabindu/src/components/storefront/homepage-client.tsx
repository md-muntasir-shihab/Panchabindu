'use client';
import { getStorefrontConfig, safeStoreUrl } from '@/lib/storefront/storefront-config';
import './homepage-categories.css';
import { uiText } from '@/lib/i18n/ui-text';
import { productImageUrl, productImageFallback } from '@/lib/storefront/product-image';

import { LocalizedText } from '@/components/ui/localized-text';

// src/components/storefront/homepage-client.tsx
// Botanical Heritage Calm — Modern Minimalist Storefront Homepage
// Features:
//   - Spacious Split Editorial Hero on Soft Linen with accent CTA & slide progress rail
//   - Architectural 4-Pillar Trust Strip (COD, 64-District Courier, 7-Day Returns, Artisan Provenance)
//   - Interactive Promo Campaign Voucher Bar with 1-Click Copy
//   - Unified Interactive Collection Showcase with Frameless 4:5 Portrait Product Grid (Zero Duplication)
//   - Curated Category Editorial Showcase with item counts
// Design tokens only (tokens.css): no arbitrary hex in UI (HOME-01).

import * as React from 'react';
import { Link } from 'wouter';
import {
  ArrowRight,
  ShieldCheck,
  Truck,
  RotateCcw,
  CheckCircle2,
  Tag,
  SlidersHorizontal,
  Copy,
  Check,
} from 'lucide-react';
import type {
  CategoryRecord,
  PublicSafeSiteSettingsDTO,
} from '@/lib/db/repository';
import type { StorefrontProductDTO } from '@/types/domain';
import { useLocaleStore } from '@/store/use-locale-store';
import { Button, EmptyState } from '../ui/primitives';
import { ResponsiveSheet } from '../ui/responsive-sheet';
import { ProductCard } from './product-card';
import { StorefrontShell } from './storefront-shell';
import { HeroCarousel } from './hero-carousel';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';

export interface HomepageClientProps {
  siteSettings: PublicSafeSiteSettingsDTO;
  categories: CategoryRecord[];
  products: StorefrontProductDTO[];
  initialCategorySlug?: string | null;
}

type CollectionTab = 'all' | 'featured' | 'best_sellers' | 'new_arrivals';

export function HomepageClient({
  siteSettings,
  categories,
  products,
  initialCategorySlug = null,
}: HomepageClientProps) {
  const locale = useLocaleStore((s) => s.locale);
  const dict = useLocaleStore((s) => s.t());
  const config = getStorefrontConfig(siteSettings);
  const text = (bn: string, en: string) => (locale === 'bn' ? bn : en);
  const section = (type: string) => siteSettings.homepageSections.find((v) => v.type === type);
  const visible = (type: string) => section(type)?.enabled ?? false;
  const position = (type: string) => ({ order: section(type)?.order ?? 100 });
  const budgetLimit = Math.max(
    1,
    Math.ceil(
      Math.max(0, ...products.flatMap((p) => p.variants.map((v) => v.salePricePoisha))) / 100
    )
  );

  const [searchQuery, setSearchQuery] = React.useState('');
  const [activeCategorySlug, setActiveCategorySlug] = React.useState<string | null>(
    initialCategorySlug
  );
  const [activeCollection, setActiveCollection] = React.useState<CollectionTab>('all');
  const [sortBy, setSortBy] = React.useState<'popular' | 'price_asc' | 'price_desc' | 'rating'>(
    'popular'
  );
  const [inStockOnly, setInStockOnly] = React.useState(false);
  const [maxPriceBdt, setMaxPriceBdt] = React.useState<number>(budgetLimit);
  const [isFilterOpen, setIsFilterOpen] = React.useState(false);
  const [copiedPromo, setCopiedPromo] = React.useState(false);
  const [promoCopyFailed, setPromoCopyFailed] = React.useState(false);
  const maxBudgetInputId = React.useId();
  const prevBudgetLimitRef = React.useRef(budgetLimit);

  React.useEffect(() => {
    setMaxPriceBdt((current) =>
      current >= prevBudgetLimitRef.current || current > budgetLimit ? budgetLimit : current
    );
    prevBudgetLimitRef.current = budgetLimit;
  }, [budgetLimit]);

  // Active Category Object
  const activeCategory = React.useMemo(
    () => categories.find((c) => c.slug === activeCategorySlug) ?? null,
    [categories, activeCategorySlug]
  );

  // Unified Product Filtering & Sorting (NO DUPLICATES)
  const displayedProducts = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const maxPoisha = maxPriceBdt * 100;

    let list = products.filter((p) => {
      if (activeCategory && p.categoryId !== activeCategory.id) {
        return false;
      }

      if (activeCollection === 'featured' && !p.isFeatured) {
        return false;
      }

      if (p.variants.length > 0 && !p.variants.some((v) => v.salePricePoisha <= maxPoisha)) {
        return false;
      }

      if (inStockOnly) {
        const totalAvail = p.variants.reduce((sum, v) => sum + v.stockAvailable, 0);
        if (totalAvail <= 0) return false;
      }

      if (!q) return true;
      return (
        p.nameBn.toLowerCase().includes(q) ||
        p.nameEn.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        p.variants.some((v) => v.publicSku.toLowerCase().includes(q))
      );
    });

    if (activeCollection === 'best_sellers') {
      list = [...list].sort((a, b) => b.totalSoldCount - a.totalSoldCount);
    } else if (activeCollection === 'new_arrivals') {
      list = [...list].reverse();
    }

    return [...list].sort((a, b) => {
      const priceA =
        a.variants.length > 0
          ? Math.min(...a.variants.map((v) => v.salePricePoisha))
          : 0;
      const priceB =
        b.variants.length > 0
          ? Math.min(...b.variants.map((v) => v.salePricePoisha))
          : 0;
      if (sortBy === 'price_asc') return priceA - priceB;
      if (sortBy === 'price_desc') return priceB - priceA;
      if (sortBy === 'rating') return b.ratingAvgBp - a.ratingAvgBp;
      if (activeCollection === 'all') {
        return b.totalSoldCount - a.totalSoldCount;
      }
      return 0;
    });
  }, [products, activeCategory, activeCollection, searchQuery, sortBy, inStockOnly, maxPriceBdt]);

  const isFiltering = Boolean(
    searchQuery.trim() ||
      activeCategorySlug ||
      activeCollection !== 'all' ||
      inStockOnly ||
      maxPriceBdt < budgetLimit
  );

  const resetAllFilters = () => {
    setSearchQuery('');
    setActiveCategorySlug(null);
    setActiveCollection('all');
    setInStockOnly(false);
    setMaxPriceBdt(budgetLimit);
    setSortBy('popular');
  };

  const handleCopyPromoCode = async () => {
    const code = siteSettings.promoCampaign?.code;
    if (!code) return;
    setCopiedPromo(false);
    setPromoCopyFailed(false);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(code);
      setCopiedPromo(true);
      window.setTimeout(() => setCopiedPromo(false), 1800);
    } catch {
      setPromoCopyFailed(true);
    }
  };

  const browsing = !searchQuery.trim() && !activeCategorySlug;

  return (
    <StorefrontShell
      siteSettings={siteSettings}
      categories={categories}
      products={products}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      activeCategorySlug={activeCategorySlug}
      onSelectCategory={setActiveCategorySlug}
    >
      <div className="storefront-home-content max-w-[1600px] mx-auto px-3.5 sm:px-8 lg:px-10 py-4 sm:py-10 pb-8 sm:pb-16 flex flex-col gap-8 sm:gap-16">
        {/* 1. BOTANICAL EDITORIAL HERO (Variation 2) */}
        {browsing && visible('hero') && siteSettings.heroBanners.length > 0 && (
          <div style={position('hero')}>
            <HeroCarousel
              banners={siteSettings.heroBanners}
              locale={locale}
              ariaLabel={text('হোমপেজ ব্যানার', 'Homepage banners')}
              ctaFallback={{ bn: 'কালেকশন দেখুন', en: 'Explore Collection' }}
              badgeFallback={{ bn: 'হাতে বোনা ঐতিহ্য', en: 'Handwoven heritage' }}
              rotateMs={(config.heroRotateSeconds ?? 5) * 1000}
            />
          </div>
        )}

        {/* 2. ARCHITECTURAL 4-PILLAR TRUST STRIP */}
        {browsing && visible('trust_strip') && siteSettings.trustBadges.length > 0 && (
          <section
            style={position('trust_strip')}
            aria-label={uiText('Trust guarantees', locale)}
            className="storefront-trust rounded-2xl border border-border bg-surface shadow-[var(--store-shadow-card)] overflow-hidden grid grid-cols-2 lg:grid-cols-4 divide-x divide-y lg:divide-y-0 divide-border"
          >
            {siteSettings.trustBadges.map((badge, idx) => {
              const icons = [Truck, RotateCcw, ShieldCheck, CheckCircle2];
              const IconComp = icons[idx % icons.length] ?? ShieldCheck;
              return (
                <div
                  key={badge.id}
                  className="p-3.5 sm:p-6 flex items-start gap-2.5 sm:gap-4 min-w-0 transition-colors hover:bg-bg/60"
                >
                  <div className="w-8 h-8 sm:w-11 sm:h-11 shrink-0 rounded-xl border border-border bg-bg text-[var(--store-accent)] shadow-[var(--store-shadow-chrome)] flex items-center justify-center">
                    <IconComp className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 space-y-0.5 sm:space-y-1">
                    <h2 className="text-xs sm:text-[15px] font-semibold text-ink leading-snug">
                      {locale === 'bn' ? badge.labelBn : badge.labelEn}
                    </h2>
                    <p className="text-[11px] sm:text-xs text-ink/75 leading-relaxed line-clamp-2">
                      {locale === 'bn' ? badge.descBn : badge.descEn}
                    </p>
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {/* 3. EDITORIAL PROMO VOUCHER BANNER (If Active) */}
        {browsing && visible('promo_banner') && siteSettings.promoCampaign.enabled && (
          <section
            style={position('promo_banner')}
            className="p-4 sm:p-6 lg:px-8 rounded-2xl border border-border bg-surface shadow-[var(--store-shadow-card)] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="flex items-start sm:items-center gap-3.5 sm:gap-4 min-w-0">
              <div className="w-11 h-11 rounded-xl border border-border bg-bg text-[var(--store-terracotta)] shadow-[var(--store-shadow-chrome)] flex items-center justify-center shrink-0">
                <Tag className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="inline-flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="h-[1.5px] w-4 bg-[var(--store-terracotta)] shrink-0"
                  />
                  <p className="font-mono text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--store-terracotta)]">
                    {locale === 'bn'
                      ? siteSettings.promoCampaign.discountLabelBn
                      : siteSettings.promoCampaign.discountLabelEn}
                  </p>
                </div>
                <h2 className="font-display text-lg sm:text-2xl font-bold text-ink mt-0.5 [text-wrap:balance]">
                  {locale === 'bn'
                    ? siteSettings.promoCampaign.titleBn
                    : siteSettings.promoCampaign.titleEn}
                </h2>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-ink/80">
                {locale === 'bn' ? 'কুপন কোড:' : 'Code:'}
              </span>
              <button
                type="button"
                onClick={handleCopyPromoCode}
                aria-label={
                  locale === 'bn'
                    ? `কুপন কোড ${siteSettings.promoCampaign.code} কপি করুন`
                    : `Copy promo code ${siteSettings.promoCampaign.code}`
                }
                className="inline-flex min-h-[44px] items-center gap-2 px-4 py-2 rounded-xl text-xs font-mono font-bold border border-accent bg-bg text-ink hover:bg-accent hover:text-white transition-colors cursor-pointer shadow-[var(--store-shadow-chrome)]"
              >
                <span>{siteSettings.promoCampaign.code}</span>
                {copiedPromo ? (
                  <Check className="w-3.5 h-3.5 text-success" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5 opacity-75" aria-hidden="true" />
                )}
              </button>
              {promoCopyFailed && <div role="status" className="w-full text-xs text-ink/80 space-y-1.5">
                <p>{locale === 'bn' ? 'স্বয়ংক্রিয়ভাবে কপি করা যায়নি। নিচের কোডটি নির্বাচন করে কপি করুন।' : 'Could not copy automatically. Select and copy the code below.'}</p>
                <input aria-label={locale === 'bn' ? 'কপি করার কুপন কোড' : 'Coupon code to copy'} readOnly value={siteSettings.promoCampaign.code} onFocus={event => event.currentTarget.select()} className="w-full max-w-64 min-h-11 rounded-lg border border-border bg-bg px-3 text-sm text-ink" />
              </div>}
            </div>
          </section>
        )}

        {/* 4. UNIFIED INTERACTIVE CATALOG SHOWCASE */}
        {(visible('featured_products') || !browsing) && (
          <section
            id="unified-catalog"
            style={position('featured_products')}
            className="storefront-collection space-y-6 sm:space-y-8 scroll-mt-24"
          >
            {/* Editorial Section Header & Filter Trigger */}
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-border pb-5">
              <div className="min-w-0 space-y-1.5">
                {browsing && (
                  <div className="inline-flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="h-[1.5px] w-5 bg-[var(--store-terracotta)] shrink-0"
                    />
                    <p className="font-mono text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--store-terracotta)]">
                      {text(
                        section('featured_products')?.titleBn ?? '',
                        section('featured_products')?.titleEn ?? ''
                      )}
                    </p>
                  </div>
                )}
                <div className="flex flex-wrap items-baseline gap-2.5">
                  <h2 className="font-display text-2xl sm:text-4xl font-bold text-ink tracking-tight [text-wrap:balance]">
                    {activeCategory
                      ? locale === 'bn'
                        ? activeCategory.nameBn
                        : activeCategory.nameEn
                      : searchQuery.trim()
                      ? locale === 'bn'
                        ? `"${searchQuery}" এর সার্চ ফলাফল`
                        : `Search results for "${searchQuery}"`
                      : locale === 'bn'
                      ? config.collectionTitleBn
                      : config.collectionTitleEn}
                  </h2>
                  <span aria-hidden="true" className="text-ink/60">
                    ·
                  </span>
                  <span className="font-mono text-xs text-ink/80 tabular-nums">
                    {formatLocaleNumber(displayedProducts.length, locale)}
                    {locale === 'bn' ? 'টি পণ্য' : ' items'}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-ink/80 max-w-2xl leading-relaxed">
                  {activeCategory
                    ? locale === 'bn'
                      ? activeCategory.descriptionBn
                      : activeCategory.descriptionEn
                    : locale === 'bn'
                    ? config.collectionSubtitleBn
                    : config.collectionSubtitleEn}
                </p>
              </div>

              {/* Filter Drawer Trigger & Reset Button */}
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsFilterOpen(true)}
                  className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl font-mono text-[11px] font-semibold uppercase tracking-[0.1em] border border-accent bg-surface text-ink hover:bg-accent hover:text-white transition-colors cursor-pointer shadow-[var(--store-shadow-chrome)]"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{locale === 'bn' ? 'ফিল্টার ও বাজেট' : 'Filter & Budget'}</span>
                </button>
                {isFiltering && (
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="inline-flex items-center min-h-[44px] px-3.5 py-2 rounded-xl font-mono text-[11px] font-semibold uppercase tracking-[0.1em] border border-border bg-bg text-ink hover:border-accent transition-colors cursor-pointer"
                  >
                    {locale === 'bn' ? 'রিসেট' : 'Reset'}
                  </button>
                )}
              </div>
            </div>

            {/* Interactive Collection Switcher Bar & Sort Selector */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-2 sm:px-4 sm:py-2.5 shadow-[var(--store-shadow-chrome)]">
              {/* Segmented Collection Tabs */}
              <div className="inline-flex items-center gap-1.5 overflow-x-auto scrollbar-none max-w-full">
                <button
                  type="button"
                  onClick={() => setActiveCollection('all')}
                  aria-pressed={activeCollection === 'all'}
                  className={`min-h-[44px] px-3.5 py-2 rounded-xl font-mono text-xs uppercase tracking-[0.08em] transition-all cursor-pointer whitespace-nowrap ${
                    activeCollection === 'all'
                      ? 'bg-[var(--store-accent)] text-white font-bold shadow-[var(--store-shadow-chrome)]'
                      : 'bg-transparent text-ink/80 hover:bg-bg hover:text-ink'
                  }`}
                >
                  {locale === 'bn' ? 'সব পণ্য' : 'All Products'}
                </button>

                {visible('featured_products') && (
                  <button
                    type="button"
                    onClick={() => setActiveCollection('featured')}
                    aria-pressed={activeCollection === 'featured'}
                    className={`min-h-[44px] px-3.5 py-2 rounded-xl font-mono text-xs uppercase tracking-[0.08em] transition-all cursor-pointer whitespace-nowrap ${
                      activeCollection === 'featured'
                        ? 'bg-[var(--store-accent)] text-white font-bold shadow-[var(--store-shadow-chrome)]'
                        : 'bg-transparent text-ink/80 hover:bg-bg hover:text-ink'
                    }`}
                  >
                    {locale === 'bn' ? 'নির্বাচিত' : 'Featured'}
                  </button>
                )}

                {visible('best_sellers') && (
                  <button
                    type="button"
                    onClick={() => setActiveCollection('best_sellers')}
                    aria-pressed={activeCollection === 'best_sellers'}
                    className={`min-h-[44px] px-3.5 py-2 rounded-xl font-mono text-xs uppercase tracking-[0.08em] transition-all cursor-pointer whitespace-nowrap ${
                      activeCollection === 'best_sellers'
                        ? 'bg-[var(--store-accent)] text-white font-bold shadow-[var(--store-shadow-chrome)]'
                        : 'bg-transparent text-ink/80 hover:bg-bg hover:text-ink'
                    }`}
                  >
                    {locale === 'bn' ? 'বেস্ট সেলার' : 'Best Sellers'}
                  </button>
                )}

                {visible('new_arrivals') && (
                  <button
                    type="button"
                    onClick={() => setActiveCollection('new_arrivals')}
                    aria-pressed={activeCollection === 'new_arrivals'}
                    className={`min-h-[44px] px-3.5 py-2 rounded-xl font-mono text-xs uppercase tracking-[0.08em] transition-all cursor-pointer whitespace-nowrap ${
                      activeCollection === 'new_arrivals'
                        ? 'bg-[var(--store-accent)] text-white font-bold shadow-[var(--store-shadow-chrome)]'
                        : 'bg-transparent text-ink/80 hover:bg-bg hover:text-ink'
                    }`}
                  >
                    {locale === 'bn' ? 'নতুন আগমন' : 'New Arrivals'}
                  </button>
                )}
              </div>

              {/* Sort Selector */}
              <div className="flex items-center gap-2 text-xs ml-auto">
                <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-ink/80 hidden sm:inline">
                  {locale === 'bn' ? 'সাজান:' : 'Sort:'}
                </span>
                <select
                  aria-label={uiText('Sort products', locale)}
                  value={sortBy}
                  onChange={(e) =>
                    setSortBy(
                      e.target.value as 'popular' | 'price_asc' | 'price_desc' | 'rating'
                    )
                  }
                  className="min-h-[44px] px-3 py-2 rounded-xl text-base lg:text-xs font-semibold bg-bg border border-border text-ink focus:outline-none focus:border-accent cursor-pointer"
                >
                  <option value="popular">
                    {locale === 'bn' ? 'জনপ্রিয়তা অনুযায়ী' : 'Most Popular'}
                  </option>
                  <option value="price_asc">
                    {locale === 'bn' ? 'দাম: কম থেকে বেশি' : 'Price: Low to High'}
                  </option>
                  <option value="price_desc">
                    {locale === 'bn' ? 'দাম: বেশি থেকে কম' : 'Price: High to Low'}
                  </option>
                  <option value="rating">
                    {locale === 'bn' ? 'টপ রেটেড' : 'Top Rated'}
                  </option>
                </select>
              </div>
            </div>

            {/* Frameless 4:5 Portrait Product Grid */}
            {displayedProducts.length === 0 ? (
              <EmptyState
                title={dict.common.noResults}
                description={
                  locale === 'bn'
                    ? 'আপনার নির্বাচিত ফিল্টারে কোনো পণ্য পাওয়া যায়নি। ফিল্টার রিসেট করে আবার চেষ্টা করুন।'
                    : 'No products matched your active filters. Try resetting the filter.'
                }
                actionLabel={locale === 'bn' ? 'সব পণ্য দেখান' : 'Reset All Filters'}
                onAction={resetAllFilters}
              />
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3.5 sm:gap-x-6 gap-y-7 sm:gap-y-11">
                {displayedProducts.map((product) => (
                  <ProductCard key={product.productId} product={product} />
                ))}
              </div>
            )}
          </section>
        )}

        {/* 5. EDITORIAL CATEGORY SHOWCASE */}
        {browsing && visible('categories') && categories.some(category => !category.parentId) && (
          <section style={position('categories')} className="home-categories space-y-5 sm:space-y-7">
            <div className="flex items-end justify-between gap-4 border-b border-border pb-4">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="h-[1.5px] w-5 bg-[var(--store-terracotta)] shrink-0"
                  />
                  <span className="font-mono text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--store-terracotta)]">
                    {text('ক্যাটাগরি সংগ্রহ', 'Curated Collections')}
                  </span>
                </div>
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink">
                  {text(
                    section('categories')?.titleBn ?? 'ক্যাটাগরি অনুযায়ী কেনাকাটা',
                    section('categories')?.titleEn ?? 'Shop by Category'
                  )}
                </h2>
              </div>
              <Link
                href="/shop"
                className="min-h-[44px] inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-ink hover:text-[var(--store-terracotta)] underline underline-offset-4 shrink-0"
              >
                <span>{text('সব দেখুন', 'View all')}</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>

            <div className={`home-categories__grid ${categories.filter(category => !category.parentId).length <= 2 ? `home-categories__grid--${categories.filter(category => !category.parentId).length}` : ''}`}>
              {categories
                .filter((c) => !c.parentId)
                .map((category) => {
                  const categoryProducts = products.filter((p) => p.categoryId === category.id);
                  const image = category.imageUrl && !category.imageUrl.startsWith('#') && safeStoreUrl(category.imageUrl) ? category.imageUrl : categoryProducts[0]?.images[0];
                  const catName = text(category.nameBn, category.nameEn);
                  return (
                    <Link
                      key={category.id}
                      href={`/category/${category.slug}`}
                      className="home-categories__card group min-w-0"
                    >
                      <div className="home-categories__media">
                        {image ? (
                          <img
                            src={productImageUrl(image)}
                            onError={productImageFallback}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="object-cover transition-transform duration-500 group-hover:scale-105"
                            loading="lazy"
                            decoding="async"
                            style={{
                              position: 'absolute',
                              height: '100%',
                              width: '100%',
                              inset: 0,
                              color: 'transparent',
                            }}
                          />
                        ) : (
                          <span className="home-categories__placeholder">
                            {Array.from(catName)[0]}
                          </span>
                        )}
                      </div>

                      <div className="home-categories__details">
                        <div className="min-w-0">
                          <p className="home-categories__name">
                            {catName}
                          </p>
                          <p className="home-categories__count">
                            {formatLocaleNumber(categoryProducts.length, locale)}{' '}
                            {locale === 'bn' ? 'টি পণ্য' : 'items'}
                          </p>
                        </div>
                        <span className="home-categories__arrow">
                          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </span>
                      </div>
                    </Link>
                  );
                })}
            </div>
          </section>
        )}

        {/* 6. FALLBACK SECTIONS WHEN FEATURED PRODUCTS SECTION IS DISABLED */}
        {browsing &&
          !visible('featured_products') &&
          (['new_arrivals', 'best_sellers'] as const)
            .filter(visible)
            .map((type) => {
              const list =
                type === 'best_sellers'
                  ? [...products]
                      .filter((p) => p.totalSoldCount > 0)
                      .sort((a, b) => b.totalSoldCount - a.totalSoldCount)
                  : [...products].reverse();
              return (
                list.length > 0 && (
                  <section key={type} style={position(type)} className="space-y-5 sm:space-y-6">
                    <div className="flex items-end justify-between gap-4 border-b border-border pb-3">
                      <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink">
                        {text(section(type)?.titleBn ?? '', section(type)?.titleEn ?? '')}
                      </h2>
                      <Link
                        href="/shop"
                        className="min-h-[44px] inline-flex items-center font-mono text-[11px] uppercase tracking-[0.1em] text-ink/85 hover:text-ink underline underline-offset-4 shrink-0"
                      >
                        {text('সব পণ্য', 'Shop all')}
                      </Link>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3.5 sm:gap-x-6 gap-y-7 sm:gap-y-9">
                      {list.slice(0, 4).map((product) => (
                        <ProductCard key={product.productId} product={product} />
                      ))}
                    </div>
                  </section>
                )
              );
            })}
      </div>

      {/* FILTER DRAWER / SHEET */}
      <ResponsiveSheet
        open={isFilterOpen}
        onOpenChange={setIsFilterOpen}
        title={locale === 'bn' ? 'পণ্য ফিল্টার ও বাজেট' : 'Filter & Budget'}
      >
        <div className="p-4 space-y-6 text-xs">
          {/* Category Selector */}
          <fieldset className="space-y-2">
            <legend className="font-mono font-semibold uppercase text-[11px] tracking-[0.1em] text-ink/80">
              {locale === 'bn' ? 'ক্যাটাগরি' : 'Category'}
            </legend>
            <div className="space-y-1">
              <label className="flex items-center gap-2.5 min-h-[44px] cursor-pointer px-2 py-2 rounded-lg hover:bg-surface">
                <input
                  type="radio"
                  name="catFilter"
                  checked={!activeCategorySlug}
                  onChange={() => setActiveCategorySlug(null)}
                  className="w-4 h-4 accent-[var(--store-accent)]"
                />
                <span className="text-ink font-medium">
                  {locale === 'bn' ? 'সকল ক্যাটাগরি' : 'All Categories'}
                </span>
              </label>
              {categories.map((c) => (
                <label
                  key={c.id}
                  className="flex items-center gap-2.5 min-h-[44px] cursor-pointer px-2 py-2 rounded-lg hover:bg-surface"
                >
                  <input
                    type="radio"
                    name="catFilter"
                    checked={activeCategorySlug === c.slug}
                    onChange={() => setActiveCategorySlug(c.slug)}
                    className="w-4 h-4 accent-[var(--store-accent)]"
                  />
                  <span className="text-ink font-medium">
                    {locale === 'bn' ? c.nameBn : c.nameEn}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          {/* Budget Range Slider */}
          <div className="space-y-2 pt-3 border-t border-border">
            <div className="flex items-center justify-between">
              <label
                htmlFor={maxBudgetInputId}
                className="font-mono font-semibold uppercase text-[11px] tracking-[0.1em] text-ink/80"
              >
                {locale === 'bn' ? 'সর্বোচ্চ বাজেট' : 'Max Budget'}
              </label>
              <span className="font-mono font-bold text-[var(--store-accent)]">
                <LocalizedText source="৳" area="storefront" />
                {formatLocaleNumber(maxPriceBdt, locale)}
              </span>
            </div>
            <input
              id={maxBudgetInputId}
              type="range"
              min={0}
              max={budgetLimit}
              step={1}
              value={maxPriceBdt}
              onChange={(e) => setMaxPriceBdt(Number(e.target.value))}
              className="w-full h-11 accent-[var(--store-accent)] cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-ink/80 font-mono">
              <span>৳{formatLocaleNumber(0, locale)}</span>
              <span>৳{formatLocaleNumber(budgetLimit, locale)}</span>
            </div>
          </div>

          {/* In Stock Only Checkbox */}
          <div className="pt-3 border-t border-border">
            <label className="flex items-center gap-2.5 min-h-[44px] cursor-pointer">
              <input
                type="checkbox"
                checked={inStockOnly}
                onChange={(e) => setInStockOnly(e.target.checked)}
                className="w-4 h-4 accent-[var(--store-accent)]"
              />
              <span className="font-semibold text-ink">
                {locale === 'bn' ? 'শুধুমাত্র স্টকে থাকা পণ্য' : 'In-Stock Only'}
              </span>
            </label>
          </div>

          {/* Apply / Reset Buttons */}
          <div className="pt-4 border-t border-border flex items-center justify-end gap-2">
            <Button variant="outline" size="sm" onClick={resetAllFilters}>
              {locale === 'bn' ? 'রিসেট' : 'Reset'}
            </Button>
            <Button variant="primary" size="sm" onClick={() => setIsFilterOpen(false)}>
              {locale === 'bn' ? 'প্রয়োগ করুন' : 'Apply'}
            </Button>
          </div>
        </div>
      </ResponsiveSheet>
    </StorefrontShell>
  );
}
