'use client';

import * as React from 'react';
import { Link } from 'wouter';
import {
  CheckCircle2,
  ExternalLink,
  CircleAlert,
  Palette,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import type { SiteSettingsRecord } from '@/lib/db/repository';
import {
  getStorefrontConfig,
  storefrontContentSchema,
  type StorefrontContent,
} from '@/lib/storefront/storefront-config';
import { adminFetch } from '@/lib/admin/admin-fetch';
import { validateHeroDimensions } from '@/lib/media/product-image-precheck';
import { useLocaleStore } from '@/store/use-locale-store';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { Badge } from '../ui/primitives';

const labels: Record<string, [string, string]> = {
  brandNameBn: ['নাম (বাংলা)', 'Name (Bangla)'],
  brandNameEn: ['নাম (ইংরেজি)', 'Name (English)'],
  taglineBn: ['ট্যাগলাইন (বাংলা)', 'Tagline (Bangla)'],
  taglineEn: ['ট্যাগলাইন (ইংরেজি)', 'Tagline (English)'],
  supportPhone: ['সাপোর্ট ফোন', 'Support phone'],
  supportEmail: ['সাপোর্ট ইমেইল', 'Support email'],
  whatsappNumber: ['হোয়াটসঅ্যাপ (দেশের কোডসহ)', 'WhatsApp (country code + number)'],
  maintenanceMessageBn: ['মেইনটেন্যান্স বার্তা (বাংলা)', 'Maintenance message (Bangla)'],
  maintenanceMessageEn: ['মেইনটেন্যান্স বার্তা (ইংরেজি)', 'Maintenance message (English)'],
  delayBanner: ['ঘোষণা বার', 'Announcement bar'],
  promoCampaign: ['কুপন ব্যানার', 'Coupon banner'],
  trustBadges: ['সেবার তথ্য', 'Service highlights'],
  heroBanners: ['হোমপেজ ব্যানার', 'Hero banners'],
  homepageSections: ['হোমপেজ সেকশন ও ক্রম', 'Homepage sections & order'],
  legalPages: ['নীতিমালা পেজ', 'Policy pages'],
  storefront: ['লোগো, ডিজাইন, মেনু ও SEO', 'Logo, design, menus & SEO'],
  logoUrl: ['লোগোর URL', 'Logo URL'],
  faviconUrl: ['ব্রাউজার আইকনের URL', 'Favicon URL'],
  logoWidth: ['লোগোর প্রস্থ (px)', 'Logo width (px)'],
  showBrandName: ['নাম দেখান', 'Show store name'],
  showTagline: ['হেডারে ট্যাগলাইন দেখান', 'Show header tagline'],
  showSupportPhone: ['হেডারে ফোন দেখান', 'Show header phone'],
  showWhatsApp: ['হোয়াটসঅ্যাপ বাটন দেখান', 'Show WhatsApp button'],
  accentColor: ['বাটন ও হাইলাইটের রং', 'Button & accent colour'],
  navigation: ['প্রধান মেনু', 'Main menu'],
  footerLinks: ['ফুটারের লিংক', 'Footer links'],
  socialLinks: ['সামাজিক যোগাযোগের লিংক', 'Social links'],
  contactAlbum: ['যোগাযোগ পেজের অ্যালবাম', 'Contact page album'],
  enabled: ['চালু', 'Enabled'],
  href: ['লিংক', 'Link'],
  ctaHref: ['বাটনের লিংক', 'Button link'],
  imageHref: ['ছবিতে ক্লিক করলে যাবে', 'Image click goes to'],
  heroRotateSeconds: ['ব্যানার বদলের সময় (সেকেন্ড)', 'Banner rotation (seconds)'],
  imageUrl: ['ছবির URL', 'Image URL'],
  order: ['ক্রম (ছোটটি আগে)', 'Order (lowest first)'],
  type: ['সেকশনের ধরন', 'Section type'],
  id: ['পরিচিতি', 'ID'],
  code: ['সক্রিয় কুপনের কোড', 'Active coupon code'],
  metaPixelId: ['Meta Pixel ID (কনসেন্ট-ভিত্তিক)', 'Meta Pixel ID (consent-gated)'],
  ga4MeasurementId: ['GA4 Measurement ID (কনসেন্ট-ভিত্তিক, যেমন G-XXXXXXXXXX)', 'GA4 Measurement ID (consent-gated, e.g. G-XXXXXXXXXX)'],
};

const pairs: Record<string, string> = {
  label: 'লেবেল',
  title: 'শিরোনাম',
  subtitle: 'উপশিরোনাম',
  ctaLabel: 'বাটনের লেখা',
  badge: 'ব্যাজ',
  desc: 'বিবরণ',
  message: 'বার্তা',
  discountLabel: 'ছাড়ের লেখা',
  content: 'বিস্তারিত',
  footerText: 'ফুটারের বিবরণ',
  copyright: 'কপিরাইট ({year}, {brand})',
  footerNote: 'ফুটারের নিচের বার্তা',
  collectionTitle: 'পণ্যসম্ভারের শিরোনাম',
  collectionSubtitle: 'পণ্যসম্ভারের বিবরণ',
  seoTitle: 'SEO টাইটেল',
  seoDescription: 'SEO বিবরণ',
};

const sections = [
  'hero',
  'trust_strip',
  'categories',
  'featured_products',
  'promo_banner',
  'new_arrivals',
  'best_sellers',
];

const bilingual = (stems: string[]) =>
  Object.fromEntries(stems.flatMap((k) => [[`${k}Bn`, ''], [`${k}En`, '']]));

const makeItem = (key: string) => {
  const id = crypto.randomUUID();
  if (key === 'socialLinks') return { id, labelBn: 'নতুন লিংক', labelEn: 'New link', href: '', enabled: true };
  if (['navigation', 'footerLinks'].includes(key)) {
    return { id, labelBn: 'নতুন লিংক', labelEn: 'New link', href: '/shop', enabled: true };
  }
  if (key === 'contactAlbum') return { id, imageUrl: '', labelBn: '', labelEn: '', enabled: true };
  if (key === 'heroBanners') {
    return {
      id,
      ...bilingual(['title', 'subtitle', 'ctaLabel', 'badge']),
      ctaHref: '/shop',
      imageHref: '',
      imageUrl: '',
    };
  }
  if (key === 'trustBadges') return { id, ...bilingual(['label', 'desc']) };
  return { id, type: 'hero', enabled: false, order: 0, titleBn: '', titleEn: '' };
};

const socialPresets = [
  ['ফেসবুক', 'Facebook'], ['ইনস্টাগ্রাম', 'Instagram'], ['এক্স', 'X'],
  ['লিংকডইন', 'LinkedIn'], ['হোয়াটসঅ্যাপ চ্যানেল', 'WhatsApp Channel'],
  ['টেলিগ্রাম', 'Telegram'], ['থ্রেডস', 'Threads'],
] as const;

const hiddenTopKeys = new Set(['delayBanner']);
const hiddenNestedKeys = new Set(['showSupportPhone', 'badgeBn', 'badgeEn']);

function initialContent(settings: SiteSettingsRecord): StorefrontContent {
  return storefrontContentSchema.parse({
    ...settings,
    delayBanner: { ...settings.delayBanner, enabled: false },
    storefront: { ...getStorefrontConfig(settings), showSupportPhone: false },
    maintenanceMessageEn:
      settings.maintenanceMessageEn ?? 'We will be back shortly. Please try again later.',
  });
}

function ImagePreview({ src, label, bn }: { src: string; label: string; bn: boolean }) {
  const [failed, setFailed] = React.useState(false);
  return failed ? (
    <span role="alert" className="text-xs text-danger">
      {bn
        ? 'ছবি দেখা যাচ্ছে না—সরাসরি সর্বজনীন HTTPS ছবির লিংক দিন।'
        : 'Image unavailable—use a direct public HTTPS image URL.'}
    </span>
  ) : (
    <img
      src={src}
      alt={label}
      width={100}
      height={60}
      onError={() => setFailed(true)}
      className="h-14 w-24 object-contain rounded-[var(--radius-sm)] bg-white border border-border"
      loading="lazy"
      decoding="async"
    />
  );
}

export function StorefrontContentPanel({
  siteSettings,
  onRefresh,
}: {
  siteSettings: SiteSettingsRecord;
  onRefresh: () => Promise<void>;
}) {
  const locale = useLocaleStore((s) => s.adminLocale);
  const bn = locale === 'bn';
  const [draft, setDraft] = React.useState(() => initialContent(siteSettings));
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState('');
  const [newSlug, setNewSlug] = React.useState('');
  const [dirty, setDirty] = React.useState(false);
  const [heroUploadError, setHeroUploadError] = React.useState<{ path: string; message: string } | null>(null);

  const label = (key: string) => {
    if (labels[key]) return labels[key][bn ? 0 : 1];
    const stem = key.replace(/(Bn|En)$/, '');
    const lang = key.endsWith('Bn') ? 'বাংলা / Bangla' : 'English';
    return pairs[stem]
      ? `${bn ? pairs[stem] : stem.replace(/([A-Z])/g, ' $1')} (${lang})`
      : key.replace(/([A-Z])/g, ' $1');
  };

  const change = (path: string[], value: unknown) => {
    setDraft((current) => {
      const next = structuredClone(current);
      let cursor = next as unknown as Record<string, unknown>;
      for (const part of path.slice(0, -1)) cursor = cursor[part] as Record<string, unknown>;
      cursor[path.at(-1)!] = value;
      return next;
    });
    setDirty(true);
  };

  const upload = async (file: File, path: string[]) => {
    setBusy(true);
    setFeedback('');
    const isHero = path[0] === 'heroBanners' && path.at(-1) === 'imageUrl';
    setHeroUploadError(null);
    try {
      if (isHero) {
        const dimensions = await new Promise<{ width: number; height: number }>((resolve, reject) => {
          const url = URL.createObjectURL(file);
          const image = new Image();
          image.onload = () => { URL.revokeObjectURL(url); resolve({ width: image.naturalWidth, height: image.naturalHeight }); };
          image.onerror = () => { URL.revokeObjectURL(url); reject(new Error(bn ? 'বৈধ ছবি নির্বাচন করুন।' : 'Choose a valid image.')); };
          image.src = url;
        });
        const check = validateHeroDimensions(dimensions.width, dimensions.height);
        if (!check.ok) {
          if (check.reason === 'not_landscape') {
            throw new Error(
              bn
                ? `হিরো ছবিটি অবশ্যই আড়াআড়ি (width > height) হতে হবে। নির্বাচিত ছবি: ${dimensions.width} × ${dimensions.height}।`
                : `Hero image must be landscape (width > height). Selected: ${dimensions.width} × ${dimensions.height}.`
            );
          }
          if (check.reason === 'ratio_out_of_range') {
            throw new Error(
              bn
                ? `ছবির অনুপাত ১.২৫:১ থেকে ২.৭৫:১-এর মধ্যে হতে হবে (আদর্শ ১৬:৯ বা ১৬০০ × ৯০০)। নির্বাচিত ছবি: ${dimensions.width} × ${dimensions.height}।`
                : `Hero image aspect ratio must be between 1.25:1 and 2.75:1 (ideal 16:9 / 1600 × 900). Selected: ${dimensions.width} × ${dimensions.height}.`
            );
          }
          throw new Error(
            bn
              ? `হিরো ছবিটি কমপক্ষে ৮০০ × ৩০০ পিক্সেল হতে হবে (আদর্শ ১৬০০ × ৯০০)। নির্বাচিত ছবি: ${dimensions.width} × ${dimensions.height}।`
              : `Hero image must be at least 800 × 300 pixels (ideal 1600 × 900). Selected: ${dimensions.width} × ${dimensions.height}.`
          );
        }
      }
      const form = new FormData();
      if (isHero) form.set('purpose', 'hero');
      form.set('file', file);
      const response = await adminFetch('/api/admin/brand-media', {
        method: 'POST',
        body: form,
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error((bn ? result.errorBn : result.errorEn) || result.code || 'Upload failed');
      }
      change(path, result.url);
      if (isHero && result.preferredRatioMatch === false) {
        setFeedback(
          bn
            ? 'ছবিটি স্বয়ংক্রিয়ভাবে ১৬০০ × ৯০০ (১৬:৯) ফ্রেমে পুরোপুরি ফিট করে আপলোড হয়েছে। প্রকাশ করতে নিচের সেভ বাটন চাপুন।'
            : 'Image was automatically fitted to fill the 1600 × 900 (16:9) frame and uploaded. Save below to publish the change.'
        );
      } else {
        setFeedback(
          bn
            ? 'ছবি আপলোড হয়েছে। প্রকাশ করতে নিচের সেভ বাটন চাপুন।'
            : 'Image uploaded. Save below to publish the change.'
        );
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Upload failed';
      if (isHero) setHeroUploadError({ path: path.join('.'), message });
      else setFeedback(message);
    } finally {
      setBusy(false);
    }
  };

  const fieldClass =
    'w-full min-h-[44px] rounded-[var(--radius-sm)] border border-border bg-bg px-3 py-2 text-base md:text-xs text-ink focus:outline-none focus:border-ink';

  const renderField = (value: unknown, path: string[]): React.ReactNode => {
    const key = path.at(-1)!;
    if (hiddenNestedKeys.has(key)) return null;
    const inputId = `store-${path.join('-')}`;

    if (typeof value === 'boolean') {
      return (
        <label
          key={inputId}
          className="flex items-center gap-2.5 min-h-[44px] px-3 py-2 rounded-[var(--radius-sm)] border border-border bg-bg text-xs font-medium text-ink cursor-pointer"
        >
          <input
            type="checkbox"
            checked={value}
            onChange={(e) => change(path, e.target.checked)}
            className="w-4 h-4 cursor-pointer"
          />
          <span>{label(key)}</span>
        </label>
      );
    }

    if (Array.isArray(value)) {
      return (
        <fieldset
          key={inputId}
          className="sm:col-span-2 space-y-3 rounded-[var(--radius-md)] border border-border bg-bg/50 p-3.5"
        >
          <legend className="px-1.5 font-semibold text-xs text-ink flex items-center gap-1.5">
            <span>{label(key)}</span>
            <span className="font-mono text-[10px] text-muted">
              ({formatLocaleNumber(value.length, locale)})
            </span>
          </legend>
          {key === 'socialLinks' && <div className="space-y-2">
            <p className="text-xs leading-relaxed text-muted">{bn ? 'প্ল্যাটফর্মগুলো লিংক ছাড়াও দেখা যায়। লিংক দিতে বা কোনো প্ল্যাটফর্ম লুকাতে নিচে সেটি যোগ করুন, প্রয়োজনমতো লিংক দিন বা বন্ধ করুন, তারপর সেভ করুন। সর্বোচ্চ ৮টি লিংক।' : 'Platforms appear even without links. Add one below to set its link or turn it off, then save. Up to 8 links.'}</p>
            <div className="flex flex-wrap gap-2">{socialPresets.map(([labelBn, labelEn]) => <button key={labelEn} type="button" disabled={value.length >= 8 || value.some(item => item.labelEn === labelEn)} onClick={() => change(path, [...value, { id: crypto.randomUUID(), labelBn, labelEn, href: '', enabled: true }])} className="min-h-[40px] rounded-lg border border-border bg-surface px-3 text-xs font-semibold hover:border-ink disabled:opacity-40 disabled:cursor-not-allowed">+ {bn ? labelBn : labelEn}</button>)}</div>
          </div>}
          {key === 'contactAlbum' && (
            <p className="text-xs leading-relaxed text-muted">{bn ? 'সর্বোচ্চ ২০টি ছবি যোগ বা আপলোড করুন। সংরক্ষণের পর যোগাযোগ পেজে দেখাবে। কোনো আইটেম না থাকলে হোমপেজের ব্যানার দেখাবে; অ্যালবাম লুকাতে একটি আইটেম রেখে বন্ধ করুন।' : 'Add or upload up to 20 images and save to publish. With no items, homepage banners are shown; to hide the album, keep an item and turn it off.'}</p>
          )}
          {key === 'heroBanners' && (
            <p className="text-xs leading-relaxed text-muted">
              {bn
                ? 'এখানে যত ব্যানার যোগ করবেন, সেগুলো হোমপেজে পরপর নিজে থেকেই বদলাবে। কত সেকেন্ড পর বদলাবে তা নিচের “লোগো, ডিজাইন, মেনু ও SEO” অংশে সেট করা যায় (ডিফল্ট ৫ সেকেন্ড)। যে ক্রমে সাজানো, সেই ক্রমেই দেখাবে — প্রতিটিতে আলাদা ছবি, লেখা, বাটনের লিংক ও ছবিতে ক্লিকের লিংক দিতে পারবেন।'
                : 'Every banner you add here rotates automatically on the homepage, in this order. Set how many seconds each one stays in the “Logo, design, menus & SEO” section below (default 5 seconds). Each banner can have its own image, copy, button link and image-click link.'}
            </p>
          )}
          {value.map((item, index) => (
            <div
              key={item.id ?? index}
              className="space-y-3 rounded-[var(--radius-md)] border border-border bg-bg p-3.5"
            >
              <div className="flex items-center justify-between gap-3 text-xs border-b border-border pb-2">
                <span className="font-semibold text-ink">
                  #{formatLocaleNumber(index + 1, locale)}{' '}
                  {item.titleEn || item.labelEn || item.type || item.id}
                </span>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 min-h-[44px] text-rose-700 dark:text-rose-400 hover:underline font-medium cursor-pointer"
                  onClick={() =>
                    change(
                      path,
                      value.filter((_, i) => i !== index)
                    )
                  }
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{bn ? 'সরান' : 'Remove'}</span>
                </button>
              </div>
              {renderField(item, [...path, String(index)])}
            </div>
          ))}
          <button
            type="button"
            className="min-h-[44px] lg:min-h-[40px] inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-border bg-bg hover:border-ink px-3 py-1.5 text-xs font-semibold text-ink cursor-pointer transition-colors"
            disabled={(key === 'contactAlbum' && value.length >= 20) || (key === 'socialLinks' && value.length >= 8)}
            onClick={() => change(path, [...value, makeItem(key)])}
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{bn ? 'নতুন আইটেম যোগ করুন' : 'Add item'}</span>
          </button>
        </fieldset>
      );
    }

    if (key === 'legalPages' && value && typeof value === 'object') {
      return (
        <div className="space-y-4">
          {Object.entries(value).map(([slug, page]) => (
            <fieldset
              key={slug}
              className="border border-border rounded-[var(--radius-md)] bg-bg/50 p-3.5 space-y-3"
            >
              <legend className="text-xs font-mono font-bold text-ink px-2">/{slug}</legend>
              {renderField(page, [...path, slug])}
              <button
                type="button"
                className="inline-flex items-center gap-1 min-h-[44px] text-rose-700 dark:text-rose-400 hover:underline text-xs font-medium cursor-pointer"
                onClick={() =>
                  change(
                    path,
                    Object.fromEntries(Object.entries(value).filter(([k]) => k !== slug))
                  )
                }
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{bn ? 'পেজ সরান' : 'Remove page'}</span>
              </button>
            </fieldset>
          ))}
        </div>
      );
    }

    if (value && typeof value === 'object') {
      return (
        <div key={inputId} className="grid gap-3.5 sm:grid-cols-2">
          {Object.entries(value)
            .filter(([k]) => !hiddenNestedKeys.has(k))
            .map(([k, v]) => renderField(v, [...path, k]))}
        </div>
      );
    }

    const isImage = ['logoUrl', 'faviconUrl', 'socialImageUrl', 'imageUrl'].includes(key);
    const isHeroImage = path[0] === 'heroBanners' && key === 'imageUrl';
    return (
      <div
        key={inputId}
        className={
          /content|footerText|seoDescription|maintenanceMessage/.test(key)
            ? 'sm:col-span-2 space-y-1.5'
            : 'space-y-1.5'
        }
      >
        <label htmlFor={inputId} className="block text-xs font-medium text-ink">
          {label(key)}
        </label>
        {key === 'type' ? (
          <select
            id={inputId}
            className={fieldClass}
            value={String(value)}
            onChange={(e) => change(path, e.target.value)}
          >
            {sections.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        ) : /content|Paragraph|footerText/.test(key) ? (
          <textarea
            id={inputId}
            className={fieldClass}
            rows={4}
            value={String(value ?? '')}
            onChange={(e) => change(path, e.target.value)}
          />
        ) : (
          <input
            id={inputId}
            className={fieldClass}
            type={
              typeof value === 'number'
                ? 'number'
                : key === 'accentColor'
                  ? 'color'
                  : 'text'
            }
            {...(key === 'heroRotateSeconds' ? { min: 2, max: 15, step: 1 } : {})}
            readOnly={key === 'id'}
            value={String(value ?? '')}
            onChange={(e) =>
              change(
                path,
                typeof value === 'number' ? Number(e.target.value) : e.target.value
              )
            }
          />
        )}
        {isHeroImage && (
          <div className="flex items-start gap-1.5 text-xs text-muted leading-relaxed">
            <CircleAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{bn ? 'আড়াআড়ি (landscape) ছবি দিন — কমপক্ষে ৮০০ × ৩০০ পিক্সেল, অনুপাত ১.২৫:১ থেকে ২.৭৫:১ (আদর্শ ১৬০০ × ৯০০ বা ১৬:৯), JPG, PNG বা WebP এবং সর্বোচ্চ ৫ MB। আপলোডের সময় ছবিটি স্বয়ংক্রিয়ভাবে ১৬০০ × ৯০০ (১৬:৯) ফ্রেমে পূর্ণভাবে ফিট করা হয় যাতে কোনো খালি বর্ডার না থাকে। সরাসরি URL দিলে মাপ যাচাই করা হয় না।' : 'Choose a landscape image at least 800 × 300 pixels with aspect ratio 1.25:1 to 2.75:1 (1600 × 900 / 16:9 recommended), JPG, PNG or WebP, max 5 MB. Uploads are automatically fitted edge-to-edge into a 1600 × 900 (16:9) frame so no empty gaps appear. Direct URLs are not size-checked.'}</span>
          </div>
        )}
        {isHeroImage && heroUploadError?.path === path.join('.') && (
          <p role="alert" className="text-xs text-red-700">{heroUploadError.message}</p>
        )}
        {isImage && (
          <div className="flex flex-wrap items-center gap-3 pt-1">
            {typeof value === 'string' && value && (
              <ImagePreview key={value} src={value} label={label(key)} bn={bn} />
            )}
            <label className="min-h-[44px] lg:min-h-[36px] px-3 py-1.5 rounded-[var(--radius-sm)] border border-border bg-bg hover:border-ink text-xs font-medium text-ink inline-flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
              <span>{bn ? 'ছবি আপলোড করুন' : 'Upload image'}</span>
              <input
                className="sr-only"
                aria-label={bn ? 'ছবি নির্বাচন করুন' : 'Choose image'}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void upload(file, path);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        )}
      </div>
    );
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setFeedback('');
    const parsed = storefrontContentSchema.safeParse(draft);
    if (!parsed.success) {
      setFeedback(parsed.error.issues.map((v) => `${v.path.join('.')}: ${v.message}`).join('\n'));
      return;
    }
    setBusy(true);
    try {
      const response = await adminFetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'update_storefront_content',
          content: parsed.data,
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error((bn ? result.errorBn : result.errorEn) || 'Save failed');
      }
      setDraft(initialContent(result.siteSettings));
      setDirty(false);
      await onRefresh();
      window.dispatchEvent(new Event('pb-brand-refresh'));
      setFeedback(
        bn
          ? 'স্টোরের সেটিংস সেভ হয়েছে। স্টোর খুলে পরিবর্তন দেখুন।'
          : 'Store settings saved. Open the store to see your changes.'
      );
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const entries = Object.entries(draft).filter(([key]) => !hiddenTopKeys.has(key));
  const scalarEntries = entries.filter(([, v]) => typeof v !== 'object' || v === null);
  const objectEntries = entries.filter(([, v]) => typeof v === 'object' && v !== null);

  return (
    <section className="rounded-[var(--radius-md)] border border-border bg-surface p-4 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-[var(--radius-md)] border border-border bg-bg flex items-center justify-center shrink-0">
            <Palette className="w-4 h-4 text-ink" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-ink">
                {bn ? 'স্টোর ডিজাইন ও কনটেন্ট' : 'Store design & content'}
              </h2>
              {dirty && (
                <Badge status="warning">
                  {bn ? 'অসংরক্ষিত পরিবর্তন' : 'Unsaved changes'}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted mt-0.5">
              {bn
                ? 'লোগো, পরিচয়, মেনু, ব্যানার, সেকশন, নীতিমালা ও সার্চ প্রিভিউ।'
                : 'Logo, identity, menus, banners, sections, policies and search previews.'}
            </p>
          </div>
        </div>

        <Link
          href="/"
          target="_blank"
          rel="noopener"
          className="min-h-[44px] lg:min-h-[40px] px-3 py-1.5 rounded-[var(--radius-sm)] border border-border bg-bg hover:border-ink text-xs font-semibold text-ink inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <span>{bn ? 'স্টোর প্রিভিউ দেখুন' : 'Open storefront'}</span>
          <ExternalLink className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
        </Link>
      </div>

      <form onSubmit={save} className="space-y-4">
        {/* Brand Identity & Support Grid */}
        {scalarEntries.length > 0 && (
          <div className="rounded-[var(--radius-md)] border border-border bg-bg p-4 space-y-3">
            <h3 className="text-xs font-bold text-ink uppercase tracking-wide border-b border-border pb-2">
              {bn ? 'ব্র্যান্ড পরিচয় ও যোগাযোগের তথ্য' : 'Brand Identity & Support'}
            </h3>
            <div className="grid gap-3.5 sm:grid-cols-2">
              {scalarEntries.map(([key, value]) => (
                <React.Fragment key={key}>{renderField(value, [key])}</React.Fragment>
              ))}
            </div>
          </div>
        )}

        {/* Collapsible Section Editors */}
        <div className="space-y-3">
          {objectEntries.map(([key, value]) => {
            const count = Array.isArray(value)
              ? value.length
              : key === 'legalPages' && value && typeof value === 'object'
                ? Object.keys(value).length
                : null;
            return (
              <details
                key={key}
                className="rounded-[var(--radius-md)] border border-border bg-bg p-4"
              >
                <summary className="cursor-pointer min-h-[44px] lg:min-h-[36px] flex items-center justify-between gap-2 font-semibold text-sm text-ink">
                  <span>{label(key)}</span>
                  {count !== null && (
                    <span className="font-mono text-[11px] px-2 py-0.5 rounded-[var(--radius-sm)] border border-border bg-surface text-muted tabular-nums">
                      {formatLocaleNumber(count, locale)}
                    </span>
                  )}
                </summary>
                <div className="pt-4 mt-3 border-t border-border">
                  {renderField(value, [key])}
                  {key === 'legalPages' && (
                    <div className="mt-4 flex flex-col sm:flex-row gap-2">
                      <input
                        aria-label={bn ? 'নতুন পেজের পরিচিতি' : 'New page slug'}
                        className={fieldClass}
                        placeholder="delivery_policy"
                        value={newSlug}
                        onChange={(e) => setNewSlug(e.target.value)}
                      />
                      <button
                        type="button"
                        className="min-h-[44px] px-4 py-2 rounded-[var(--radius-sm)] border border-border bg-surface hover:border-ink text-xs font-semibold text-ink whitespace-nowrap cursor-pointer inline-flex items-center justify-center gap-1.5"
                        onClick={() => {
                          if (
                            /^[a-z0-9_-]{1,50}$/.test(newSlug) &&
                            !draft.legalPages[newSlug]
                          ) {
                            change(['legalPages'], {
                              ...draft.legalPages,
                              [newSlug]: bilingual(['title', 'content']),
                            });
                            setNewSlug('');
                          }
                        }}
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{bn ? 'নতুন পেজ যোগ করুন' : 'Add page'}</span>
                      </button>
                    </div>
                  )}
                </div>
              </details>
            );
          })}
        </div>

        <p className="text-xs text-muted leading-relaxed">
          {bn
            ? 'ব্যানার দেখাতে হোমপেজ সেকশনে Hero চালু রাখুন। ছবির লিংক অবশ্যই সরাসরি সর্বজনীন HTTPS ছবি হতে হবে; শেয়ার পেজের লিংক নয়। পরিবর্তন প্রকাশ করতে সেভ করুন।'
            : 'Enable the Hero homepage section to show banners. Use a direct public HTTPS image URL, not a sharing page. Save to publish changes.'}
        </p>

        {feedback && (
          <div
            role="status"
            className="whitespace-pre-wrap text-xs font-medium border border-border bg-bg text-ink p-3.5 rounded-[var(--radius-md)] flex items-start gap-2"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{feedback}</span>
          </div>
        )}

        {/* Sticky Publish Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 sticky bottom-16 md:bottom-3 bg-bg border border-border p-3.5 rounded-[var(--radius-md)]">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              disabled={busy || !dirty}
              className="min-h-[44px] px-5 py-2 rounded-[var(--radius-sm)] bg-ink text-bg text-xs font-semibold inline-flex items-center gap-2 cursor-pointer hover:opacity-90 disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {busy
                  ? bn
                    ? 'অপেক্ষা করুন…'
                    : 'Please wait…'
                  : bn
                    ? 'স্টোরের পরিবর্তন সেভ করুন'
                    : 'Save store changes'}
              </span>
            </button>

            <button
              type="button"
              disabled={busy || !dirty}
              onClick={() => {
                setDraft(initialContent(siteSettings));
                setDirty(false);
                setFeedback('');
              }}
              className="min-h-[44px] px-3.5 py-2 rounded-[var(--radius-sm)] border border-border bg-surface text-ink hover:border-ink text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{bn ? 'পরিবর্তন বাতিল' : 'Discard changes'}</span>
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
