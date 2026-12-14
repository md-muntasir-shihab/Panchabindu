import * as React from 'react';
import { ArrowLeft, ArrowRight, Pause, Play, UsersRound } from 'lucide-react';
import { Carousel, CarouselContent, CarouselItem, type CarouselApi } from '@/components/ui/carousel';
import { safeStoreUrl, type StorefrontConfig } from '@/lib/storefront/storefront-config';

type Vendor = StorefrontConfig['contactVendors'][number];
function VendorAvatar({ src, name }: { src: string; name: string }) {
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => setFailed(false), [src]);
  return <div className="vendor-showcase__avatar">{src && !failed ? <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} /> : <span aria-hidden="true">{Array.from(name)[0]}</span>}</div>;
}
function VendorCard({ vendor, locale }: { vendor: Vendor; locale: 'bn' | 'en' }) {
  const name = (locale === 'bn' ? vendor.nameBn || vendor.nameEn : vendor.nameEn || vendor.nameBn).trim();
  const title = locale === 'bn' ? vendor.titleBn || vendor.titleEn : vendor.titleEn || vendor.titleBn;
  const description = locale === 'bn' ? vendor.descriptionBn || vendor.descriptionEn : vendor.descriptionEn || vendor.descriptionBn;
  const src = vendor.imageUrl && !vendor.imageUrl.startsWith('#') && safeStoreUrl(vendor.imageUrl) ? vendor.imageUrl : '';
  return <article className="vendor-showcase__card"><VendorAvatar src={src} name={name} /><div className="min-w-0"><h3 className="vendor-showcase__name">{name}</h3>{title && <p className="vendor-showcase__role">{title}</p>}</div>{description && <p className="vendor-showcase__description">{description}</p>}</article>;
}
export function ContactVendors({ items, locale }: { items: Vendor[]; locale: 'bn' | 'en' }) {
  const vendors = React.useMemo(() => items.filter(item => item.enabled && (item.nameBn.trim() || item.nameEn.trim())), [items]);
  if (!vendors.length) return null;
  return <VendorCarousel vendors={vendors} locale={locale} />;
}
function VendorCarousel({ vendors, locale }: { vendors: Vendor[]; locale: 'bn' | 'en' }) {
  // Duplicate only short lists so Embla can loop with two cards visible. These
  // are visual repetitions, not extra profiles; controls use the real count.
  const slides = React.useMemo(() => vendors.length > 1 && vendors.length < 5 ? Array.from({ length: Math.ceil(5 / vendors.length) }, () => vendors).flat() : vendors, [vendors]);
  const [api, setApi] = React.useState<CarouselApi>();
  const [index, setIndex] = React.useState(0);
  const [paused, setPaused] = React.useState(false);
  const [interacting, setInteracting] = React.useState(false);
  const [reducedMotion, setReducedMotion] = React.useState(true);
  React.useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(media.matches);
    update(); media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  React.useEffect(() => {
    if (!api) return;
    const update = () => setIndex(api.selectedScrollSnap() % vendors.length);
    const visibility = () => {
      const visible = new Set(api.slidesInView());
      api.slideNodes().forEach((node, i) => { node.inert = !visible.has(i); node.setAttribute('aria-hidden', visible.has(i) ? 'false' : 'true'); });
    };
    update(); visibility();
    api.on('select', update).on('reInit', update).on('slidesInView', visibility).on('reInit', visibility);
    return () => { api.off('select', update).off('reInit', update).off('slidesInView', visibility).off('reInit', visibility); api.slideNodes().forEach(node => { node.inert = false; node.removeAttribute('aria-hidden'); }); };
  }, [api, vendors.length]);
  React.useEffect(() => {
    if (!api || vendors.length < 2 || paused || interacting || reducedMotion) return;
    const timer = window.setInterval(() => { if (!document.hidden) api.scrollNext(); }, 5000);
    return () => window.clearInterval(timer);
  }, [api, vendors.length, paused, interacting, reducedMotion]);
  return <section className="vendor-showcase" aria-label={locale === 'bn' ? 'আমাদের ভেন্ডর পরিচিতি' : 'Meet our vendors'} onMouseEnter={() => setInteracting(true)} onMouseLeave={() => setInteracting(false)} onFocus={() => setInteracting(true)} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setInteracting(false); }}>
    <div className="vendor-showcase__top"><div><span className="vendor-showcase__eyebrow"><UsersRound size={14} aria-hidden="true" />{locale === 'bn' ? 'পরিচিত হোন' : 'Meet the makers'}</span><h2 className="vendor-showcase__heading">{locale === 'bn' ? 'আমাদের সঙ্গে যারা আছেন' : 'The people behind our products'}</h2></div><span className="vendor-showcase__count">{index + 1} / {vendors.length}</span></div>
    <Carousel setApi={setApi} opts={{ loop: vendors.length > 1, align: 'start', containScroll: false, duration: reducedMotion ? 0 : 25 }} aria-label={locale === 'bn' ? 'ভেন্ডর পরিচিতি ক্যারোসেল' : 'Vendor profiles carousel'}>
      <CarouselContent className="-ml-3 items-stretch">
        {slides.map((vendor, i) => <CarouselItem key={`${vendor.id}-${i}`} className={`vendor-showcase__slide pl-3 ${vendors.length === 1 ? 'vendor-showcase__slide--single' : ''}`} aria-label={`${i % vendors.length + 1} / ${vendors.length}`}><VendorCard vendor={vendor} locale={locale} /></CarouselItem>)}
      </CarouselContent>
      {vendors.length > 1 && <div className="vendor-showcase__bottom">
        <div className="vendor-showcase__dots" role="group" aria-label={locale === 'bn' ? 'ভেন্ডর নির্বাচন' : 'Choose vendor'}>{vendors.map((vendor, i) => <button key={vendor.id} type="button" aria-label={locale === 'bn' ? `ভেন্ডর ${i + 1} দেখুন` : `View vendor ${i + 1}`} aria-pressed={i === index} onClick={() => {
          if (!api) return;
          const current = api.selectedScrollSnap();
          const candidates = slides.map((_, slideIndex) => slideIndex).filter(slideIndex => slideIndex % vendors.length === i);
          const distance = (candidate: number) => Math.min(Math.abs(candidate - current), slides.length - Math.abs(candidate - current));
          api.scrollTo(candidates.reduce((best, candidate) => distance(candidate) < distance(best) ? candidate : best));
        }}><span /></button>)}</div>
        <div className="vendor-showcase__actions">
          {!reducedMotion && <button type="button" aria-label={paused ? (locale === 'bn' ? 'স্বয়ংক্রিয় পরিবর্তন চালু করুন' : 'Resume automatic rotation') : (locale === 'bn' ? 'স্বয়ংক্রিয় পরিবর্তন থামান' : 'Pause automatic rotation')} onClick={() => setPaused(v => !v)}>{paused ? <Play size={16} /> : <Pause size={16} />}</button>}
          <button type="button" aria-label={locale === 'bn' ? 'আগের ভেন্ডর' : 'Previous vendor'} onClick={() => api?.scrollPrev()}><ArrowLeft size={17} /></button>
          <button type="button" aria-label={locale === 'bn' ? 'পরের ভেন্ডর' : 'Next vendor'} onClick={() => api?.scrollNext()}><ArrowRight size={17} /></button>
        </div>
      </div>}
    </Carousel>
  </section>;
}
