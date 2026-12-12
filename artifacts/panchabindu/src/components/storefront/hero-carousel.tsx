'use client';

// A fixed-ratio, full-width hero: slide media never determines the layout height.

import * as React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Link } from 'wouter';
import { ArrowRight } from 'lucide-react';
import { productImageUrl, productImageFallback } from '@/lib/storefront/product-image';
import { safeStoreUrl } from '@/lib/storefront/storefront-config';
import type { HeroBannerSlide } from '@/lib/db/repository';

const DEFAULT_ROTATE_MS = 5000;

export interface HeroCarouselProps {
  banners: HeroBannerSlide[];
  locale: 'bn' | 'en';
  /** Fallback CTA label when a slide has no `ctaLabel`. */
  ctaFallback: { bn: string; en: string };
  /** Section label for screen readers. */
  ariaLabel: string;
  /** Editorial kicker fallback shown above the headline. */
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
  const prefersReducedMotion = useReducedMotion();
  const slides = React.useMemo(
    () =>
      banners.filter(
        (banner) => Boolean(banner) && (banner.titleBn || banner.titleEn || banner.imageUrl),
      ),
    [banners],
  );
  const total = slides.length;
  const [[index], setSlideState] = React.useState<[number, number]>([0, 1]);
  const [paused, setPaused] = React.useState(false);
  const [focused, setFocused] = React.useState(false);
  const [pageHidden, setPageHidden] = React.useState(false);
  const carouselRef = React.useRef<HTMLElement>(null);
  const touchStartX = React.useRef<number | null>(null);
  const swipeDelta = React.useRef(0);

  React.useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibility = () => setPageHidden(document.hidden);
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Keep the index valid if the admin removes a banner while the page is open.
  React.useEffect(() => {
    setSlideState(([current, dir]) => (current >= total ? [0, dir] : [current, dir]));
  }, [total]);

  const step = React.useCallback(
    (delta: number) => {
      if (total <= 1) return;
      setSlideState(([current]) => [((current + delta) % total + total) % total, delta >= 0 ? 1 : -1]);
    },
    [total],
  );

  const goNext = React.useCallback(() => step(1), [step]);
  const goPrev = React.useCallback(() => step(-1), [step]);

  const autoplay =
    total > 1 && !prefersReducedMotion && !paused && !focused && !pageHidden;

  React.useEffect(() => {
    if (!autoplay) return;
    const timer = window.setTimeout(() => step(1), ROTATE_MS);
    return () => window.clearTimeout(timer);
  }, [autoplay, step, index, ROTATE_MS]);

  // Preload the next slide image so transitions never flash blank frames.
  React.useEffect(() => {
    if (total <= 1 || typeof window === 'undefined') return;
    const next = slides[(index + 1) % total];
    if (!next?.imageUrl) return;
    const img = new window.Image();
    img.src = productImageUrl(next.imageUrl);
  }, [index, slides, total]);

  React.useEffect(() => {
    if (total <= 1 || typeof window === 'undefined') return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!carouselRef.current?.contains(document.activeElement)) return;
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        goNext();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goPrev();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [goNext, goPrev, total]);

  if (total === 0) return null;

  const activeIndex = Math.min(index, total - 1);
  const active = slides[activeIndex];
  const slideTitle = locale === 'bn' ? active.titleBn : active.titleEn;
  const slideSubtitle = locale === 'bn' ? active.subtitleBn : active.subtitleEn;
  const fallbackCta = locale === 'bn' ? ctaFallback.bn : ctaFallback.en;
  const ctaLabel = (locale === 'bn' ? active.ctaLabelBn : active.ctaLabelEn) || fallbackCta;
  const kickerText = badgeFallback
    ? locale === 'bn'
      ? badgeFallback.bn
      : badgeFallback.en
    : locale === 'bn'
    ? 'হাতে বোনা ঐতিহ্য'
    : 'Handwoven heritage';

  // The focusable carousel pauses autoplay and supports left/right arrow keys.
  /* eslint-disable jsx-a11y/no-noninteractive-tabindex */
  return (
    <section
      ref={carouselRef}
      tabIndex={0}
      aria-roledescription="carousel"
      aria-label={ariaLabel}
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
        if (Math.abs(delta) > 40) {
          if (delta < 0) goNext();
          else goPrev();
        }
        setPaused(false);
      }}
      onTouchCancel={() => {
        touchStartX.current = null;
        swipeDelta.current = 0;
        setPaused(false);
      }}
      className="hero-carousel group/carousel relative overflow-hidden rounded-[18px] sm:rounded-[24px] border border-white/20 bg-[#a00016] text-white shadow-[var(--store-shadow-card)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
    >
      <div className="hero-carousel-body relative w-full">
        <div className="hero-carousel-copy absolute inset-y-0 start-0 z-[1] flex min-w-0 flex-col">
          <div className="hero-copy-text min-h-0">
            <div className="hero-kicker inline-flex items-center gap-2 font-mono uppercase tracking-[0.12em] font-semibold text-white/90">
              <span aria-hidden="true" className="h-px w-4 sm:w-7 bg-white/70 shrink-0" />
              <span className="truncate">{kickerText}</span>
            </div>
            <AnimatePresence initial={false} mode="wait">
              <motion.div
                key={`copy-${active.id}-${locale}`}
                initial={prefersReducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.25 }}
              >
                <h1 className="hero-title font-display font-bold tracking-tight text-white">{slideTitle}</h1>
                {slideSubtitle && <p className="hero-subtitle text-white/90">{slideSubtitle}</p>}
              </motion.div>
            </AnimatePresence>
          </div>
          {active.ctaHref && safeStoreUrl(active.ctaHref) && (
            <Link
              href={active.ctaHref}
              className="hero-cta group/cta inline-flex min-h-[44px] w-fit max-w-full items-center justify-center gap-2 rounded-xl bg-[#55c6ba] px-4 sm:px-7 py-2 font-semibold text-xs sm:text-sm text-[#092f30] shadow-[var(--store-shadow-card)] hover:bg-[#82ddd3] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <span className="truncate">{ctaLabel}</span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </Link>
          )}
          <span className="sr-only" aria-live={autoplay ? 'off' : 'polite'}>{slideTitle}</span>
        </div>

        {/* Photos fill the fixed canvas on desktop; compact layouts preserve the full artwork. */}
        <div className="hero-carousel-media absolute inset-y-0 end-0 w-5/12 sm:w-1/2 overflow-hidden bg-[#ad001a]">
          <AnimatePresence initial={false} mode="sync">
            <motion.div
              key={active.id}
              initial={prefersReducedMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.5 }}
              className="hero-slide-frame absolute inset-0 overflow-hidden will-change-transform"
            >
              {active.imageUrl ? (
                <HeroSlideImage
                  slide={active}
                  label={slideTitle}
                  alt={slideTitle}
                  eager={activeIndex === 0}
                />
              ) : (
                <div className="hero-carousel-text-fallback w-full bg-[var(--store-accent-soft)] p-3 text-center">
                  <span className="font-display text-base sm:text-3xl text-ink/55">
                    {slideTitle}
                  </span>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}
/* eslint-enable jsx-a11y/no-noninteractive-tabindex */

/** The photo is a link when the banner has its own image link (admin setting). */
function HeroSlideImage({
  slide,
  label,
  alt,
  eager,
}: {
  slide: HeroBannerSlide;
  label: string;
  alt: string;
  eager: boolean;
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
      width={1600}
      height={900}
      // `absolute inset-0` is what makes the aspect-ratio box authoritative: a photo that
      // arrives late is painted into an already-correct frame instead of resizing the banner.
      className="absolute inset-0 h-full w-full object-contain"
      // Intrinsic ratio is intentionally overridden by the fixed frame above.
      style={{ height: '100%', width: '100%' }}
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
