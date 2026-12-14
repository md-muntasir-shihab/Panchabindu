import { useCallback, useEffect, useState } from 'react';
import { CarouselCounter, CarouselDots } from '@animate-ui/react/primitives/carousel';
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious, type CarouselApi } from '@/components/ui/carousel';
import { productImageFallback } from '@/lib/storefront/product-image';
import { safeStoreUrl, type StorefrontConfig } from '@/lib/storefront/storefront-config';

type AlbumItem = StorefrontConfig['contactAlbum'][number];
export function ContactAlbum({ items, locale }: { items: AlbumItem[]; locale: 'bn' | 'en' }) {
  const photos = items.filter(item => item.enabled && item.imageUrl && !item.imageUrl.startsWith('#') && safeStoreUrl(item.imageUrl));
  if (!photos.length) return null;
  return <AlbumCarousel photos={photos} locale={locale} />;
}

function AlbumCarousel({ photos, locale }: { photos: AlbumItem[]; locale: 'bn' | 'en' }) {
  const [api, setApi] = useState<CarouselApi>();
  const [current, setCurrent] = useState(0);
  const updateCurrent = useCallback((carousel: NonNullable<CarouselApi>) => setCurrent(carousel.selectedScrollSnap() % photos.length), [photos.length]);
  useEffect(() => {
    if (!api) return;
    updateCurrent(api);
    api.on('select', updateCurrent).on('reInit', updateCurrent);
    return () => { api.off('select', updateCurrent).off('reInit', updateCurrent); };
  }, [api, updateCurrent]);
  // Embla needs at least five slides for a three-visible loop. Repeat short
  // albums visually, while keeping the controls tied to the original images.
  const repeated = photos.length > 1 && photos.length < 5;
  const slides = repeated ? Array.from({ length: Math.ceil(5 / photos.length) }, () => photos).flat() : photos;
  const visible = photos.length > 1 ? 3 : 1;
  return <section className="mx-auto w-full max-w-5xl" aria-label={locale === 'bn' ? 'আমাদের ছবির অ্যালবাম' : 'Our photo album'}>
    <Carousel setApi={setApi} opts={{ loop: photos.length > 1, align: 'center', containScroll: false, scale: 0.8, visible }} aria-label={locale === 'bn' ? 'আমাদের ছবির অ্যালবাম' : 'Our photo album'}>
      <CarouselContent className="-ml-2">
        {slides.map((photo, index) => <CarouselItem key={`${photo.id}-${index}`}  className={`pl-2 ${visible === 3 ? 'basis-1/3' : 'basis-full'}`} aria-label={`${index % photos.length + 1} / ${photos.length}`}>
          <div className="aspect-square overflow-hidden rounded-xl bg-surface">
            <img src={photo.imageUrl} alt={(locale === 'bn' ? photo.labelBn || photo.labelEn : photo.labelEn || photo.labelBn) || (locale === 'bn' ? `অ্যালবামের ছবি ${index % photos.length + 1}` : `Album photo ${index % photos.length + 1}`)}
              referrerPolicy="no-referrer" onError={productImageFallback} className="h-full w-full object-cover" loading={index === 0 ? 'eager' : 'lazy'} decoding="async" />
          </div>
        </CarouselItem>)}
      </CarouselContent>
      {photos.length > 1 && <>
        <CarouselPrevious aria-label={locale === 'bn' ? 'আগের ছবি' : 'Previous image'} className="left-1 sm:left-3 h-11 w-11 bg-white/90 text-[#1b4332] shadow-md hover:bg-white" />
        <CarouselNext aria-label={locale === 'bn' ? 'পরের ছবি' : 'Next image'} className="right-1 sm:right-3 h-11 w-11 bg-white/90 text-[#1b4332] shadow-md hover:bg-white" />
        <div className="mt-3 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[#315b43]">
          {repeated ? <div className="flex items-center" role="group" aria-label={locale === 'bn' ? 'ছবি নির্বাচন' : 'Choose image'}>
            {photos.map((photo, index) => <button key={photo.id} type="button" className="grid h-10 w-8 place-items-center" aria-label={locale === 'bn' ? `ছবি ${index + 1} দেখুন` : `View image ${index + 1}`} aria-current={current === index ? 'true' : undefined}
              onClick={() => {
                if (!api) return;
                const position = api.selectedScrollSnap();
                const candidates = slides.map((_, i) => i).filter(i => i % photos.length === index);
                const target = candidates.reduce((best, i) => Math.min(Math.abs(i - position), slides.length - Math.abs(i - position)) < Math.min(Math.abs(best - position), slides.length - Math.abs(best - position)) ? i : best);
                api.scrollTo(target);
              }}><span className={`h-2 rounded-full bg-current transition-all ${current === index ? 'w-5' : 'w-2 opacity-30'}`} /></button>)}
          </div> : <CarouselDots className="max-w-full overflow-x-auto py-3" aria-label={locale === 'bn' ? 'ছবি নির্বাচন' : 'Choose image'} />}
          {repeated ? <span className="text-xs" aria-live="polite">{locale === 'bn' ? 'ছবি ' : 'Image '}{current + 1} / {photos.length}</span> : <CarouselCounter className="text-xs" format={(current, count) => <>{locale === 'bn' ? 'ছবি ' : 'Image '}{current} / {count}</>} />}
        </div>
      </>}
    </Carousel>
  </section>;
}
