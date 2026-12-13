import React, { useState } from 'react';
import type { ModeratedReviewItemDTO } from '@/lib/admin/phase6-service';
import type { VendorProfileRecord } from '@/lib/admin/phase4b-service';
import type { CategoryRecord, InternalProductRecord } from '@/lib/db/repository';
import { formatLocaleDateTime, formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { productImageUrl, productImageFallback } from '@/lib/storefront/product-image';

type Decision = 'approved' | 'rejected';
type Status = ModeratedReviewItemDTO['moderationStatus'];

interface Props {
  idPrefix: string;
  locale: 'bn' | 'en';
  reviews: ModeratedReviewItemDTO[];
  products: InternalProductRecord[];
  categories: Map<string, CategoryRecord>;
  vendors: Map<string, VendorProfileRecord>;
  productId: string;
  setProductId: (id: string) => void;
  busyId: string | null;
  canModerate: boolean;
  onModerate: (id: string, decision: Decision) => Promise<void>;
  onInspect: (product: InternalProductRecord) => void;
}

export function StudioReviews({ idPrefix, locale, reviews, products, categories, vendors, productId, setProductId, busyId, canModerate, onModerate, onInspect }: Props) {
  const bn = locale === 'bn';
  const t = (bangla: string, english: string) => bn ? bangla : english;
  const [status, setStatus] = useState<Status | 'all'>(() => productId === 'all' ? 'pending' : 'all');
  const [search, setSearch] = useState('');
  const [purchase, setPurchase] = useState('all');
  const [limit, setLimit] = useState(24);
  const [decision, setDecision] = useState<{ id: string; value: Decision } | null>(null);
  const productMap = new Map(products.map((product) => [product.productId, product]));
  const options = new Map(reviews.map((review) => [review.productId, review.productNameBn]));
  const statusLabels = { all: t('সব', 'All'), pending: t('অপেক্ষমাণ', 'Pending'), approved: t('অনুমোদিত', 'Approved'), rejected: t('প্রত্যাখ্যাত', 'Rejected') };
  const query = search.trim().toLowerCase();
  const scoped = reviews.filter((review) => {
    const product = productMap.get(review.productId);
    return (productId === 'all' || review.productId === productId) &&
      (purchase === 'all' || review.isVerifiedPurchase === (purchase === 'verified')) &&
      (!query || [review.productNameBn, product?.nameEn, review.publicSku, review.purchaseOrderNo, review.customerName, review.comment].some((value) => value?.toLowerCase().includes(query)));
  });
  const filtered = scoped.filter((review) => status === 'all' || review.moderationStatus === status)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const control = 'min-h-11 w-full rounded-md border border-border bg-bg px-3 text-base text-ink lg:text-sm';
  const action = 'min-h-11 rounded-md border border-border px-3 text-xs font-semibold text-ink hover:border-ink disabled:opacity-50';
  return (
    <section id={`${idPrefix}-panel-reviews`} role="tabpanel" aria-labelledby={`${idPrefix}-tab-reviews`} className="space-y-4">
      <header className="space-y-4 rounded-lg border border-border bg-surface p-4 sm:p-5">
        <div>
          <h2 className="font-display text-xl font-bold text-ink">{t('পণ্যের রিভিউ', 'Product Reviews')}</h2>
          <p className="mt-1 text-sm text-muted">{t('পণ্য ও ক্রয়ের তথ্য দেখে সিদ্ধান্ত নিন। শুধু অনুমোদিত রিভিউ স্টোরফ্রন্টে প্রকাশ হয়।', 'Check product and purchase details before deciding. Only approved reviews appear on the storefront.')}</p>
        </div>
        <div className="flex flex-wrap gap-2" aria-label={t('রিভিউয়ের অবস্থা', 'Review status')}>
          {(Object.keys(statusLabels) as Array<Status | 'all'>).map((item) => (
            <button key={item} type="button" aria-pressed={status === item} onClick={() => { setStatus(item); setLimit(24); }} className={`${action} aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-bg`}>
              {statusLabels[item]} ({formatLocaleNumber(scoped.filter((review) => item === 'all' || review.moderationStatus === item).length, locale)})
            </button>
          ))}
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <label className="min-w-0 space-y-1 text-xs font-semibold text-ink"><span>{t('রিভিউ খুঁজুন', 'Search reviews')}</span>
            <input className={control} type="search" value={search} onChange={(event) => { setSearch(event.target.value); setLimit(24); }} placeholder={t('পণ্য, SKU, অর্ডার বা গ্রাহক', 'Product, SKU, order or customer')} />
          </label>
          <label className="min-w-0 space-y-1 text-xs font-semibold text-ink"><span>{t('পণ্য অনুযায়ী', 'Filter by product')}</span>
            <select className={control} value={productId} onChange={(event) => { setProductId(event.target.value); setStatus('all'); setLimit(24); }}>
              <option value="all">{t('সব পণ্য', 'All products')}</option>
              {productId !== 'all' && !options.has(productId) && <option value={productId}>{productMap.get(productId)?.[bn ? 'nameBn' : 'nameEn'] || productId}</option>}
              {Array.from(options, ([id, name]) => <option key={id} value={id}>{bn ? name : productMap.get(id)?.nameEn || name}</option>)}
            </select>
          </label>
          <label className="min-w-0 space-y-1 text-xs font-semibold text-ink"><span>{t('ক্রয় যাচাই', 'Purchase verification')}</span>
            <select className={control} value={purchase} onChange={(event) => { setPurchase(event.target.value); setLimit(24); }}>
              <option value="all">{t('সব রিভিউ', 'Any verification status')}</option>
              <option value="verified">{t('যাচাইকৃত ক্রয়', 'Verified purchase')}</option>
              <option value="unverified">{t('ক্রয় যাচাই হয়নি', 'Purchase not verified')}</option>
            </select>
          </label>
        </div>
      </header>
      <p role="status" className="text-xs text-muted">{formatLocaleNumber(filtered.length, locale)} {t('টি রিভিউ মিলেছে', 'matching reviews')}</p>
      {!filtered.length && <p className="rounded-lg border border-border bg-surface p-5 text-sm text-muted">{t('এই ফিল্টারে কোনো রিভিউ নেই।', 'No reviews match these filters.')}</p>}
      {filtered.slice(0, limit).map((review) => {
        const product = productMap.get(review.productId);
        const category = product && categories.get(product.categoryId);
        const vendor = product && vendors.get(product.vendorId);
        const title = bn ? review.productNameBn : product?.nameEn || review.productNameBn;
        const verifying = decision?.id === review.reviewId ? decision.value : null;
        return (
          <article key={review.reviewId} className="overflow-hidden rounded-lg border border-border bg-surface">
            <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_minmax(14rem,0.65fr)]">
              <div className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-ink">
                  <span className="rounded-md border border-border px-2 py-1 tabular-nums">★ {formatLocaleNumber(review.rating, locale)}/5</span>
                  <span className="rounded-md bg-bg px-2 py-1">{statusLabels[review.moderationStatus]}</span>
                  <span className={`rounded-md px-2 py-1 ${review.isVerifiedPurchase ? 'bg-success/10 text-success-ink' : 'bg-warning/10 text-warning-ink'}`}>
                    {review.isVerifiedPurchase ? t('যাচাইকৃত ক্রয়', 'Verified purchase') : t('ক্রয় যাচাই হয়নি', 'Purchase not verified')}
                  </span>
                </div>
                <blockquote className="whitespace-pre-wrap break-words text-sm text-ink">{review.comment}</blockquote>
                <p className="break-words text-xs text-muted">{review.customerName} · {formatLocaleDateTime(review.createdAt, locale)}</p>
                {review.moderatedAt && <p className="break-words text-xs text-muted">{t('শেষ সিদ্ধান্ত', 'Last moderated')}: {[review.moderatedBy, formatLocaleDateTime(review.moderatedAt, locale)].filter(Boolean).join(' · ')}</p>}
              </div>
              <div className="min-w-0 space-y-2 rounded-md border border-border bg-bg p-3 text-xs">
                <div className="flex items-center gap-2">
                  {product?.images[0] && <img src={productImageUrl(product.images[0])} onError={productImageFallback} alt="" className="h-10 w-10 shrink-0 rounded-md object-cover" />}
                  <div className="min-w-0">
                    <p className="text-muted">{t('সংযুক্ত পণ্য', 'Linked product')}</p>
                    <h3 className="break-words font-bold text-ink">{title}</h3>
                  </div>
                </div>
                <p className="break-words text-muted">{[category && (bn ? category.nameBn : category.nameEn), vendor && (bn ? vendor.businessNameBn : vendor.businessNameEn || vendor.businessNameBn), product && ({ active: t('লাইভ', 'Live'), draft: t('ড্রাফট', 'Draft'), archived: t('আর্কাইভড', 'Archived') }[product.status])].filter(Boolean).join(' · ') || t('বর্তমান তালিকায় পণ্য পাওয়া যায়নি', 'Product not available in this workspace')}</p>
                <p className="break-words text-muted">SKU: {review.publicSku || t('নির্দিষ্ট নয়', 'Not identified')} · {t('অর্ডার', 'Order')}: {review.purchaseOrderNo || t('রেকর্ড নেই', 'Not recorded')}</p>
                {product && <button type="button" onClick={() => onInspect(product)} className={action}>{t('পণ্যের তথ্য দেখুন', 'Inspect product')}</button>}
              </div>
            </div>
            {canModerate && <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-2">
              {verifying ? <>
                <p className="w-full text-xs text-muted">{verifying === 'approved' ? t('রিভিউটি স্টোরফ্রন্টে প্রকাশের অনুমোদন দিন।', 'Confirm that this review may appear on the storefront.') : t('রিভিউটি প্রকাশ হবে না, অথবা প্রকাশিত থাকলে সরানো হবে।', 'This review will be withheld or removed from the storefront.')}</p>
                <button type="button" disabled={!!busyId} onClick={async () => { await onModerate(review.reviewId, verifying); setDecision(null); }} className={action}>{t('সিদ্ধান্ত নিশ্চিত করুন', 'Confirm decision')}</button>
                <button type="button" onClick={() => setDecision(null)} className={action}>{t('বাতিল', 'Cancel')}</button>
              </> : <>
                <button type="button" disabled={!!busyId || !product || review.moderationStatus === 'approved'} onClick={() => setDecision({ id: review.reviewId, value: 'approved' })} className={action}>{t('অনুমোদন', 'Approve')}</button>
                <button type="button" disabled={!!busyId || review.moderationStatus === 'rejected'} onClick={() => setDecision({ id: review.reviewId, value: 'rejected' })} className={action}>{t('প্রত্যাখ্যান', 'Reject')}</button>
              </>}
            </div>}
          </article>
        );
      })}
      {limit < filtered.length && <button type="button" className={action} onClick={() => setLimit(limit + 24)}>{t('আরও রিভিউ দেখুন', 'Load more reviews')}</button>}
    </section>
  );
}