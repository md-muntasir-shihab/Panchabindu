'use client';

// src/components/storefront/hero-carousel.tsx
// Clean, side-by-side auto-rotating editorial hero banner across every device.
//
// Keeps copy on the left and imagery on the right from 360px mobile to wide desktop
// (never stacking vertically), with Framer Motion cross-fade, subtle Ken Burns
// scale settle, editorial eyebrow kicker, slide counter, and accessible 44x44
// slide selector controls. Respects `prefers-reduced-motion`.
//
// HEIGHT INVARIANT (never regress): the banner box owns its height. Every slide is mounted
// absolutely inside a box whose height is set by `aspect-ratio` + a container query, and the
// photo always fills it with `object-cover`. Admin-uploaded photos have wildly different
// proportions (1376x768, 1312x816, 800x1200 ...), so if the box sized itself from the <img>
// the text column — and the whole page below it — jumped and flickered on every autoplay tick.
// The container query keys off the CAROUSEL WIDTH (not the viewport), so the same banner keeps
// one identical height inside the narrow homepage column and on a wide screen.

import * as React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Link } from 'wouter';
import { ArrowRight, ChevronLeft, ChevronRight, Sparkles, ShieldCheck, Truck } from 'lucide-react';
import { productImageUrl, productImageFallback } from '@/lib/storefront/product-image';
import { safeStoreUrl } from '@/lib/storefront/storefront-config';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import type { HeroBannerSlide } from '@/lib/db/repository';

const DEFAULT_ROTATE_MS = 3000;
const HERO_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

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
  const [[index, direction], setSlideState] = React.useState<[number, number]>([0, 1]);
  const [paused, setPaused] = React.useState(false);
  const [hovered, setHovered] = React.useState(false);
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

  const goToSlide = React.useCallback(
    (targetIdx: number) => {
      if (total <= 1 || targetIdx < 0 || targetIdx >= total) return;
      setSlideState(([current]) => [targetIdx, targetIdx >= current ? 1 : -1]);
    },
    [total],
  );

  const goNext = React.useCallback(() => step(1), [step]);
  const goPrev = React.useCallback(() => step(-1), [step]);

  const autoplay =
    total > 1 && !prefersReducedMotion && !paused && !hovered && !focused && !pageHidden;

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

  const formatSlideNumber = (num: number) => {
    const raw = formatLocaleNumber(num, locale);
    const padChar = locale === 'bn' ? '০' : '0';
    return raw.length < 2 ? `${padChar}${raw}` : raw;
  };

  return (
    <section
      ref={carouselRef}
      aria-roledescription="carousel"
      aria-label={ariaLabel}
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
        if (Math.abs(delta) > 40) {
          if (delta < 0) goNext();
          else goPrev();
        }
        setPaused(false);
      }}
      className="hero-carousel group/carousel relative overflow-hidden rounded-[18px] sm:rounded-[24px] border border-white/20 bg-[#a00016] text-white shadow-[var(--store-shadow-card)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
    >
      {/* Permanent side-by-side 2-column split on ALL screen sizes (360px mobile to desktop).
          The BODY owns the height (width-derived only); both columns are absolutely placed
          inside it, so neither a taller photo nor a longer headline can resize the banner. */}
      <div className="hero-carousel-body relative w-full">
        {/* Left: Editorial Copy Column */}
        <div className="hero-carousel-copy absolute inset-y-0 start-0 z-[1] w-7/12 sm:w-1/2 min-w-0 overflow-hidden p-3.5 sm:p-8 md:p-11 lg:p-14 flex flex-col justify-between gap-3 sm:gap-6">
          {/* Top Editorial Eyebrow & Slide Counter */}
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="inline-flex items-center gap-2 min-w-0">
              <span
                aria-hidden="true"
                className="h-[1.5px] w-4 sm:w-7 bg-white/70 shrink-0"
              />
              <span className="font-mono text-[9px] sm:text-[11px] uppercase tracking-[0.12em] sm:tracking-[0.16em] text-white/90 font-semibold truncate">
                {kickerText}
              </span>
            </div>
            {total > 1 && (
              <span className="hidden sm:inline-flex items-center gap-1 font-mono text-[11px] text-white/75 tabular-nums shrink-0">
                <span className="font-bold text-white">{formatSlideNumber(activeIndex + 1)}</span>
                <span aria-hidden="true">/</span>
                <span>{formatSlideNumber(total)}</span>
              </span>
            )}
          </div>

          {/* Center Animated Copy & Primary Action */}
          <div className="my-auto py-0.5 sm:py-2">
            <AnimatePresence initial={false} mode="wait">
              <motion.div
                key={`copy-${active.id}-${locale}`}
                initial={
                  prefersReducedMotion
                    ? false
                    : { opacity: 0, y: 12, x: direction * 8 }
                }
                animate={{ opacity: 1, y: 0, x: 0 }}
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, y: -8, x: direction * -8 }
                }
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { duration: 0.36, ease: HERO_EASE }
                }
                className="space-y-2 sm:space-y-4 lg:space-y-5"
              >
                <motion.h1
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={
                    prefersReducedMotion
                      ? { duration: 0 }
                      : { duration: 0.48, delay: 0.03, ease: HERO_EASE }
                  }
                  className="font-display font-bold text-[1.1rem] leading-[1.22] tracking-tight text-white [text-wrap:balance] line-clamp-3 sm:line-clamp-none sm:text-3xl md:text-4xl lg:text-[3.35rem] lg:leading-[1.1]"
                >
                  {slideTitle}
                </motion.h1>

                {slideSubtitle && (
                  <motion.p
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { duration: 0.48, delay: 0.09, ease: HERO_EASE }
                    }
                    className="max-w-xl text-[11px] leading-[1.52] text-white/90 line-clamp-2 sm:line-clamp-3 sm:text-sm md:text-base sm:leading-[1.7]"
                  >
                    {slideSubtitle}
                  </motion.p>
                )}

                {active.ctaHref && safeStoreUrl(active.ctaHref) && (
                  <motion.div
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { duration: 0.46, delay: 0.15, ease: HERO_EASE }
                    }
                    className="pt-1 sm:pt-2.5"
                  >
                    <Link
                      href={active.ctaHref}
                      className="group/cta inline-flex min-h-[44px] sm:min-h-[48px] w-fit max-w-full items-center justify-center gap-1.5 sm:gap-2.5 rounded-xl bg-[#55c6ba] px-4 sm:px-7 py-2 sm:py-3 font-semibold text-[11px] sm:text-sm text-[#092f30] whitespace-nowrap shadow-[var(--store-shadow-card)] transition-[background-color,box-shadow,transform] duration-200 hover:bg-[#82ddd3] hover:shadow-[var(--store-shadow-card-hover)] active:scale-[0.98]"
                    >
                      <span className="truncate">{ctaLabel}</span>
                      <ArrowRight
                        className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0 transition-transform duration-200 ease-out group-hover/cta:translate-x-0.5"
                        aria-hidden="true"
                      />
                    </Link>
                  </motion.div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>

          <div className="hero-assurances hidden items-center gap-4 text-[10px] font-medium text-white/90 lg:flex">
            <span className="inline-flex items-center gap-1"><ShieldCheck className="h-3.5 w-3.5" />{locale === 'bn' ? 'যাচাইকৃত পণ্য' : 'Genuine craft'}</span>
            <span className="inline-flex items-center gap-1"><Truck className="h-3.5 w-3.5" />{locale === 'bn' ? 'সারাদেশে ডেলিভারি' : 'Nationwide delivery'}</span>
            <span className="inline-flex items-center gap-1"><Sparkles className="h-3.5 w-3.5" />{locale === 'bn' ? 'দেশীয় কারিগর' : 'Local artisans'}</span>
          </div>

          {/* Bottom Slide Progress & Direct Selector Rail (44x44 touch targets) */}
          {total > 1 ? (
            <div
              role="group"
              aria-label={locale === 'bn' ? 'ব্যানার স্লাইড নির্বাচন' : 'Choose banner slide'}
              className="flex items-center gap-1 pt-1 border-t border-white/30 -ml-2"
            >
              {slides.map((slide, idx) => {
                const isCurrent = idx === activeIndex;
                const slideName = (locale === 'bn' ? slide.titleBn : slide.titleEn) || `${idx + 1}`;
                return (
                  <button
                    key={slide.id}
                    type="button"
                    onClick={() => goToSlide(idx)}
                    aria-label={
                      locale === 'bn'
                        ? `স্লাইড ${formatLocaleNumber(idx + 1, 'bn')}: ${slideName}`
                        : `Slide ${idx + 1}: ${slideName}`
                    }
                    aria-current={isCurrent ? 'true' : undefined}
                    className="group/dot inline-flex min-w-[44px] min-h-[44px] items-center justify-center px-1.5 cursor-pointer"
                  >
                    <span
                      className={`block h-1.5 rounded-full transition-all duration-300 ${
                        isCurrent
                          ? 'w-7 sm:w-9 bg-[#55c6ba]'
                          : 'w-2.5 sm:w-3.5 bg-white/50 group-hover/dot:bg-white'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          ) : (
            <div aria-hidden="true" className="hidden sm:block h-px w-full bg-border/70" />
          )}

          <span className="sr-only" aria-live={autoplay ? 'off' : 'polite'}>
            {slideTitle}
          </span>
        </div>

        {/* Right: framed editorial photo. Fixed-ratio box, so the banner height can never
            depend on which image the admin uploaded (see HEIGHT INVARIANT above). */}
        <div className="hero-carousel-media absolute inset-y-0 end-0 w-5/12 sm:w-1/2 overflow-hidden bg-[#ad001a]">
          <AnimatePresence initial={false} mode="sync">
            <motion.div
              key={active.id}
              initial={
                prefersReducedMotion
                  ? false
                  : { opacity: 0, x: direction * 20, scale: 1.07 }
              }
              animate={
                prefersReducedMotion
                  ? { opacity: 1, x: 0, scale: 1 }
                  : { opacity: 1, x: 0, scale: 1 }
              }
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, x: direction * -14, scale: 1.02 }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : {
                      opacity: { duration: 0.65, ease: HERO_EASE },
                      x: { duration: 0.72, ease: HERO_EASE },
                      scale: { duration: Math.max(ROTATE_MS / 1000, 3.2), ease: [0.16, 1, 0.3, 1] },
                    }
              }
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

          {total > 1 && (
            <>
              <button
                type="button"
                onClick={goPrev}
                aria-label={locale === 'bn' ? 'আগের ব্যানার' : 'Previous banner'}
                className="absolute left-2.5 sm:left-3.5 top-1/2 z-10 hidden min-h-[44px] min-w-[44px] h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-bg/95 text-ink opacity-100 shadow-[var(--store-shadow-card)] transition-[opacity,transform,background-color] duration-200 hover:bg-white hover:scale-105 active:scale-95 focus-visible:opacity-100 cursor-pointer sm:flex lg:opacity-0 lg:group-hover/carousel:opacity-100 lg:focus-visible:opacity-100"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={goNext}
                aria-label={locale === 'bn' ? 'পরের ব্যানার' : 'Next banner'}
                className="absolute right-2.5 sm:right-3.5 top-1/2 z-10 hidden min-h-[44px] min-w-[44px] h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-bg/95 text-ink opacity-100 shadow-[var(--store-shadow-card)] transition-[opacity,transform,background-color] duration-200 hover:bg-white hover:scale-105 active:scale-95 focus-visible:opacity-100 cursor-pointer sm:flex lg:opacity-0 lg:group-hover/carousel:opacity-100 lg:focus-visible:opacity-100"
              >
                <ChevronRight className="h-5 w-5" aria-hidden="true" />
              </button>
            </>
          )}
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
      height={1000}
      // `absolute inset-0` is what makes the aspect-ratio box authoritative: a photo that
      // arrives late is painted into an already-correct frame instead of resizing the banner.
      className="absolute inset-0 h-full w-full object-cover"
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
