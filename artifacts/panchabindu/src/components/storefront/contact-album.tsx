'use client';

import * as React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { StorefrontConfig } from '@/lib/storefront/storefront-config';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';

export type AlbumItem = StorefrontConfig['contactAlbum'][number];

export function ContactAlbum({ items, locale }: { items: AlbumItem[]; locale: 'bn' | 'en' }) {
  const photos = React.useMemo(
    () => items.filter((item) => item.enabled && item.imageUrl.trim()).slice(0, 20),
    [items]
  );
  const [active, setActive] = React.useState(0);
  const [paused, setPaused] = React.useState(false);

  const containerRef = React.useRef<HTMLElement | null>(null);

  React.useEffect(() => {
    setActive((current) => (photos.length === 0 ? 0 : Math.min(current, photos.length - 1)));
  }, [photos.length]);

  React.useEffect(() => {
    if (photos.length < 2 || paused) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(
      () => setActive((current) => (current + 1) % photos.length),
      5000
    );
    return () => window.clearInterval(timer);
  }, [photos.length, paused]);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onEnter = () => setPaused(true);
    const onLeave = () => setPaused(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (photos.length < 2) return;
      if (e.key === 'ArrowLeft') {
        setActive((current) => (current - 1 + photos.length) % photos.length);
      } else if (e.key === 'ArrowRight') {
        setActive((current) => (current + 1) % photos.length);
      }
    };
    el.addEventListener('mouseenter', onEnter);
    el.addEventListener('mouseleave', onLeave);
    el.addEventListener('focusin', onEnter);
    el.addEventListener('focusout', onLeave);
    el.addEventListener('keydown', onKeyDown);
    return () => {
      el.removeEventListener('mouseenter', onEnter);
      el.removeEventListener('mouseleave', onLeave);
      el.removeEventListener('focusin', onEnter);
      el.removeEventListener('focusout', onLeave);
      el.removeEventListener('keydown', onKeyDown);
    };
  }, [photos.length]);

  if (!photos.length) return null;

  const safeActive = active % photos.length;
  const current = photos[safeActive];
  const prevIndex = (safeActive - 1 + photos.length) % photos.length;
  const nextIndex = (safeActive + 1) % photos.length;
  const caption = (
    locale === 'bn'
      ? current.labelBn || current.labelEn
      : current.labelEn || current.labelBn
  ).trim();

  const labelFor = (item: AlbumItem, index: number) =>
    (locale === 'bn' ? item.labelBn || item.labelEn : item.labelEn || item.labelBn).trim() ||
    `${locale === 'bn' ? 'অ্যালবামের ছবি' : 'Gallery photo'} ${index + 1}`;

  const goPrev = () => setActive(prevIndex);
  const goNext = () => setActive(nextIndex);

  return (
    <section
      ref={containerRef}
      aria-label={locale === 'bn' ? 'আমাদের পরিচিতির ছবির অ্যালবাম' : 'Our story photo gallery'}
      className="space-y-4"
    >
      <div className="relative flex items-center justify-center gap-3 sm:gap-5">
        {/* Left Peek Card (Desktop / Multi-photo) */}
        {photos.length > 1 && (
          <button
            type="button"
            onClick={goPrev}
            aria-label={locale === 'bn' ? 'আগের ছবি দেখুন' : 'Previous photo'}
            className="hidden md:block relative aspect-[4/3] w-[24%] max-w-[270px] overflow-hidden rounded-2xl border border-[#dce6da] bg-[#f4f2ec] opacity-70 hover:opacity-95 transition-all duration-300 cursor-pointer shrink-0"
          >
            <img
              src={photos[prevIndex].imageUrl}
              alt={labelFor(photos[prevIndex], prevIndex)}
              className="h-full w-full object-cover"
              loading="lazy"
              decoding="async"
            />
          </button>
        )}

        {/* Active Hero Frame */}
        <div className="relative w-full md:w-[54%] max-w-[680px] shrink-0">
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-3xl border border-[#d6e2d4] bg-[#f4f2ec] shadow-[0_20px_50px_rgba(22,33,25,0.10)]">
            <img
              key={current.id}
              src={current.imageUrl}
              alt={labelFor(current, safeActive)}
              className="h-full w-full object-cover transition-opacity duration-300"
              decoding="async"
            />

            {photos.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={goPrev}
                  aria-label={locale === 'bn' ? 'আগের ছবি' : 'Previous photo'}
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/90 hover:bg-white text-[#162119] border border-[#dce6da] shadow-sm flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  aria-label={locale === 'bn' ? 'পরের ছবি' : 'Next photo'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/90 hover:bg-white text-[#162119] border border-[#dce6da] shadow-sm flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ChevronRight className="w-5 h-5" aria-hidden="true" />
                </button>
              </>
            )}
          </div>

          {caption && (
            <p className="mt-3 text-center text-xs sm:text-sm font-medium text-[#3b473e] px-2 leading-relaxed">
              {caption}
            </p>
          )}
        </div>

        {/* Right Peek Card (Desktop / Multi-photo) */}
        {photos.length > 1 && (
          <button
            type="button"
            onClick={goNext}
            aria-label={locale === 'bn' ? 'পরের ছবি দেখুন' : 'Next photo'}
            className="hidden md:block relative aspect-[4/3] w-[24%] max-w-[270px] overflow-hidden rounded-2xl border border-[#dce6da] bg-[#f4f2ec] opacity-70 hover:opacity-95 transition-all duration-300 cursor-pointer shrink-0"
          >
            <img
              src={photos[nextIndex].imageUrl}
              alt={labelFor(photos[nextIndex], nextIndex)}
              className="h-full w-full object-cover"
              loading="lazy"
              decoding="async"
            />
          </button>
        )}
      </div>

      {/* Pagination Controls */}
      {photos.length > 1 && (
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <div className="flex flex-wrap items-center justify-center gap-1.5 max-w-md">
            {photos.map((photo, index) => (
              <button
                key={photo.id}
                type="button"
                onClick={() => setActive(index)}
                aria-label={`${locale === 'bn' ? 'ছবি' : 'Photo'} ${index + 1}`}
                aria-current={index === safeActive ? 'true' : undefined}
                className={`h-2 rounded-full transition-all cursor-pointer ${
                  index === safeActive
                    ? 'w-7 bg-[var(--store-accent)]'
                    : 'w-2 bg-[#c8d4c7] hover:bg-[#9bb09a]'
                }`}
              />
            ))}
          </div>
          <span className="ml-2 text-xs font-medium text-[#5A655D] tabular-nums">
            {locale === 'bn' ? 'ছবি' : 'Photo'}{' '}
            {formatLocaleNumber(safeActive + 1, locale)} /{' '}
            {formatLocaleNumber(photos.length, locale)}
          </span>
        </div>
      )}
    </section>
  );
}
