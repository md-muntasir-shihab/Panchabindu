'use client';

// src/components/storefront/hero-carousel.tsx
// Auto-rotating editorial hero banner.
//
// Every banner uploaded in the admin "হোমপেজ ব্যানার" panel becomes a slide and
// rotates on its own: cross-fade + slow push-in on the photo, copy that lifts in,
// a progress rail that shows how long the current slide still has, arrows,
// dots, keyboard arrows and touch swipe. It pauses while hovered, focused or
// when the tab is hidden, and stops entirely for `prefers-reduced-motion`.

import * as React from 'react';
import { Link } from 'wouter';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { productImageUrl, productImageFallback } from '@/lib/storefront/product-image';
import { safeStoreUrl } from '@/lib/storefront/storefront-config';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import type { HeroBannerSlide } from '@/lib/db/repository';

const DEFAULT_ROTATE_MS = 3000;

/** `7` → `০৭` in Bangla, `07` in English — keeps the counter aligned. */
function twoDigits(value: number, locale: 'bn' | 'en'): string {
  const digits = formatLocaleNumber(value, locale);
  return digits.length >= 2 ? digits : `${locale === 'bn' ? '০' : '0'}${digits}`;
}

export interface HeroCarouselProps {
  banners: HeroBannerSlide[];
  locale: 'bn' | 'en';
  /** Fallback CTA label when a slide has no `ctaLabel`. */
  ctaFallback: { bn: string; en: string };
  /** Section label for screen readers. */
  ariaLabel: string;
  badgeFallback?: { bn: string; en: string };
  /** How long each banner stays before the next fades in (admin setting). */
  rotateMs?: number;
}

export function HeroCarousel({
  banners,
  locale,
  ctaFallback,
  ariaLabel,
  badgeFallback,
  rotateMs = DEFAULT_ROTATE_MS,
}: HeroCarouselProps) {
  const ROTATE_MS = Math.min(15_000, Math.max(1_000, rotateMs));
  const slides = React.useMemo(
    () => banners.filter((banner) => Boolean(banner) && (banner.titleBn || banner.titleEn || banner.imageUrl)),
    [banners]
  );
  const total = slides.length;
  const [index, setIndex] = React.useState(0);
  const [paused, setPaused] = React.useState(false);
  const [hovered, setHovered] = React.useState(false);
  const [focused, setFocused] = React.useState(false);
  const [reducedMotion, setReducedMotion] = React.useState(false);
  const [pageHidden, setPageHidden] = React.useState(false);
  const touchStartX = React.useRef<number | null>(null);
  const swipeDelta = React.useRef(0);

  // Respect the OS "reduce motion" preference: no auto-rotation, no animation.
  React.useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(query.matches);
    sync();
    query.addEventListener?.('change', sync);
    return () => query.removeEventListener?.('change', sync);
  }, []);

  React.useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibility = () => setPageHidden(document.hidden);
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Keep the index valid if the admin removes a banner while the page is open.
  React.useEffect(() => {
    setIndex((current) => (current >= total ? 0 : current));
  }, [total]);

  const go = React.useCallback(
    (next: number) => {
      if (total <= 1) return;
      setIndex(((next % total) + total) % total);
    },
    [total]
  );
  const goNext = React.useCallback(() => go(index + 1), [go, index]);
  const goPrev = React.useCallback(() => go(index - 1), [go, index]);

  const autoplay = total > 1 && !reducedMotion && !paused && !hovered && !focused && !pageHidden;

  React.useEffect(() => {
    if (!autoplay) return;
    const timer = window.setTimeout(() => go(index + 1), ROTATE_MS);
    return () => window.clearTimeout(timer);
  }, [autoplay, go, index]);

  // Warm the next photo so the cross-fade never shows a blank frame.
  React.useEffect(() => {
    if (total <= 1 || typeof window === 'undefined') return;
    const next = slides[(index + 1) % total];
    if (!next?.imageUrl) return;
    const img = new window.Image();
    img.src = productImageUrl(next.imageUrl);
  }, [index, slides, total]);

  if (total === 0) return null;

  const active = slides[Math.min(index, total - 1)];
  const slideTitle = locale === 'bn' ? active.titleBn : active.titleEn;
  const slideSubtitle = locale === 'bn' ? active.subtitleBn : active.subtitleEn;
  const slideBadge =
    (locale === 'bn' ? active.badgeBn : active.badgeEn) ||
    (badgeFallback ? (locale === 'bn' ? badgeFallback.bn : badgeFallback.en) : '');
  const ctas = locale === 'bn' ? ctaFallback.bn : ctaFallback.en;

  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      goNext();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      goPrev();
    }
  };

  return (
    <section
      aria-roledescription="carousel"
      aria-label={ariaLabel}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      }}
      onTouchStart={(event) => {
        touchStartX.current = event.touches[0]?.clientX ?? null;
        swipeDelta.current = 0;
        setPaused(true);
      }}
      onTouchMove={(event) => {
        if (touchStartX.current === null) return;
        swipeDelta.current = (event.touches[0]?.clientX ?? 0) - touchStartX.current;
      }}
      onTouchEnd={() => {
        const delta = swipeDelta.current;
        touchStartX.current = null;
        swipeDelta.current = 0;
        if (Math.abs(delta) > 45) {
          if (delta < 0) goNext();
          else goPrev();
        }
        setPaused(false);
      }}
      className="hero-carousel group/carousel relative overflow-hidden rounded-[18px] border border-border bg-surface shadow-[var(--store-shadow-card)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--store-accent)]"
    >
      <div className="grid grid-cols-1 items-stretch lg:grid-cols-12">
        {/* Copy column — swaps with a short lift so each banner feels authored. */}
        <div className="order-2 lg:order-1 lg:col-span-6 p-5 pb-6 sm:p-10 lg:p-14 flex flex-col justify-center gap-4 sm:gap-6">
          <div key={`copy-${active.id}-${locale}`} className="hero-copy space-y-4 sm:space-y-5">
            {slideBadge && (
              <p className="flex items-center gap-2.5 font-mono text-[10px] sm:text-[11px] uppercase tracking-[0.16em] text-[var(--store-terracotta)]">
                <span aria-hidden="true" className="h-px w-8 shrink-0 bg-[var(--store-terracotta)]" />
                {slideBadge}
              </p>
            )}

            <h1 className="font-display text-[2rem] leading-[1.14] tracking-tight text-ink [text-wrap:balance] sm:text-5xl lg:text-[3.4rem]">
              {slideTitle}
            </h1>

            {slideSubtitle && (
              <p className="max-w-xl text-sm leading-[1.75] text-ink/75 sm:text-base">{slideSubtitle}</p>
            )}

            {active.ctaHref && safeStoreUrl(active.ctaHref) && (
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  href={active.ctaHref}
                  className="inline-flex min-h-[46px] w-full items-center justify-center gap-2.5 rounded-full bg-[var(--store-accent)] px-7 py-3 font-mono text-[11px] uppercase tracking-[0.14em] text-white transition-all hover:bg-[var(--store-accent-hover)] hover:shadow-[var(--store-shadow-card-hover)] active:scale-[0.985] sm:w-fit"
                >
                  {locale === 'bn' ? active.ctaLabelBn : active.ctaLabelEn || ctas}
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </Link>
                {total > 1 && (
                  <p className="font-mono text-[11px] tabular-nums text-ink/55" aria-hidden="true">
                    {twoDigits(index + 1, locale)}
                    <span className="mx-1 text-ink/30">/</span>
                    {twoDigits(total, locale)}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Progress rail — one segment per uploaded banner. */}
          {total > 1 && (
            <div className="flex items-center gap-3 pt-1">
              <div className="flex flex-1 items-center gap-1.5">
                {slides.map((slide, slideIndex) => {
                  const isActive = slideIndex === index;
                  return (
                    <button
                      key={slide.id}
                      type="button"
                      aria-pressed={isActive}
                      aria-label={locale === 'bn' ? `ব্যানার ${slideIndex + 1}` : `Banner ${slideIndex + 1}`}
                      onClick={() => go(slideIndex)}
                      className="hero-progress group/segment relative h-6 flex-1 cursor-pointer"
                    >
                      <span
                        className={`absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 overflow-hidden rounded-full transition-colors ${
                          isActive ? 'bg-ink/15' : 'bg-ink/10 group-hover/segment:bg-ink/20'
                        }`}
                      >
                        {isActive && (
                          <span
                            className="hero-progress-fill block h-full w-full origin-left rounded-full bg-[var(--store-accent)]"
                            style={{
                              animationDuration: `${ROTATE_MS}ms`,
                              animationPlayState: autoplay ? 'running' : 'paused',
                            }}
                          />
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
              <span className="sr-only" aria-live={autoplay ? 'off' : 'polite'}>
                {slideTitle}
              </span>
            </div>
          )}
        </div>

        {/* Photo column — stacked slides cross-fade into each other. */}
        <div className="relative order-1 w-full border-b border-border bg-bg lg:order-2 lg:col-span-6 lg:border-b-0 lg:border-l">
          <div className="relative aspect-[16/11] w-full sm:aspect-[5/4] lg:aspect-auto lg:h-full lg:min-h-[480px]">
            {slides.map((slide, slideIndex) => {
              const isActive = slideIndex === index;
              const label = locale === 'bn' ? slide.titleBn : slide.titleEn;
              return (
                <div
                  key={slide.id}
                  aria-hidden={!isActive}
                  className={`hero-slide absolute inset-0 transition-opacity duration-700 ease-out ${
                    isActive ? 'opacity-100' : 'pointer-events-none opacity-0'
                  }`}
                >
                  {slide.imageUrl ? (
                    <HeroSlideImage
                      slide={slide}
                      label={label}
                      alt={isActive ? label : ''}
                      eager={slideIndex === 0}
                      zoom={isActive}
                      rotateMs={ROTATE_MS}
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-[var(--store-accent-soft)]">
                      <span className="font-display text-3xl text-ink/35">{label}</span>
                    </div>
                  )}
                </div>
              );
            })}

            {total > 1 && (
              <>
                <button
                  type="button"
                  onClick={goPrev}
                  aria-label={locale === 'bn' ? 'আগের ব্যানার' : 'Previous banner'}
                  className="absolute left-3 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/60 bg-white/85 text-ink opacity-100 shadow-[var(--store-shadow-card)] transition-opacity duration-200 hover:bg-white focus-visible:opacity-100 sm:flex lg:opacity-0 lg:group-hover/carousel:opacity-100 lg:focus-visible:opacity-100"
                >
                  <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  aria-label={locale === 'bn' ? 'পরের ব্যানার' : 'Next banner'}
                  className="absolute right-3 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/60 bg-white/85 text-ink opacity-100 shadow-[var(--store-shadow-card)] transition-opacity duration-200 hover:bg-white focus-visible:opacity-100 sm:flex lg:opacity-0 lg:group-hover/carousel:opacity-100 lg:focus-visible:opacity-100"
                >
                  <ChevronRight className="h-5 w-5" aria-hidden="true" />
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/** The photo is a link when the banner has its own image link (admin setting). */
function HeroSlideImage({
  slide,
  label,
  alt,
  eager,
  zoom,
  rotateMs,
}: {
  slide: HeroBannerSlide;
  label: string;
  /** Empty for the slides that are not on screen, so they stay out of the a11y tree. */
  alt: string;
  eager: boolean;
  zoom: boolean;
  /** Keeps the slow push-in in step with the admin rotation time. */
  rotateMs: number;
}) {
  const href = (slide.imageHref ?? '').trim();
  const clickable = Boolean(href) && safeStoreUrl(href);
  const image = (
    <img
      src={productImageUrl(slide.imageUrl)}
      onError={productImageFallback}
      alt={alt}
      referrerPolicy="no-referrer"
      loading={eager ? 'eager' : 'lazy'}
      fetchPriority={eager ? 'high' : 'auto'}
      decoding="async"
      className={`h-full w-full object-cover ${zoom ? 'hero-slide-zoom' : ''}`}
      style={zoom ? { animationDuration: `${rotateMs}ms` } : undefined}
    />
  );
  if (!clickable) return image;
  return (
    <Link
      href={href}
      aria-label={label}
      className="block h-full w-full cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-white"
    >
      {image}
    </Link>
  );
}
