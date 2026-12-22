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
import { useLocaleStore } from '@/store/use-locale-store';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { Badge, SaveProgress } from '../ui/primitives';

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
  contactAlbum: ['পরিচিতি পেজের অ্যালবাম', 'About page album'],
  aboutStorySections: ['পরিচিতির অতিরিক্ত গল্প ও অধ্যায়', 'Additional about story sections'],
  contactVendors: ['পরিচিতি পেজের ভেন্ডর পরিচিতি', 'About page vendor profiles'],
  nameBn: ['ভেন্ডরের নাম (বাংলা)', 'Vendor name (Bangla)'],
  nameEn: ['ভেন্ডরের নাম (ইংরেজি)', 'Vendor name (English)'],
  descriptionBn: ['পরিচিতি (বাংলা)', 'Introduction (Bangla)'],
  descriptionEn: ['পরিচিতি (ইংরেজি)', 'Introduction (English)'],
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
  if (key === 'aboutStorySections') return { id, titleBn: '', titleEn: '', contentBn: '', contentEn: '', enabled: true };
  if (key === 'contactVendors') return { id, nameBn: '', nameEn: '', titleBn: '', titleEn: '', descriptionBn: '', descriptionEn: '', imageUrl: '', enabled: true };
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

function matchesSocialPreset(item: { labelEn?: string; href?: string }, preset: string): boolean {
  if ((item.labelEn ?? '').trim().toLowerCase() === preset.toLowerCase()) return true;
  try {
    const url = new URL(item.href ?? '');
    const host = url.hostname.toLowerCase();
    const domains: Record<string, string[]> = { Facebook: ['facebook.com', 'fb.com', 'fb.me'], Instagram: ['instagram.com'], X: ['x.com', 'twitter.com'], LinkedIn: ['linkedin.com'], Telegram: ['t.me', 'telegram.me', 'telegram.org'], Threads: ['threads.net', 'threads.com'] };
    if (preset === 'WhatsApp Channel') return (host === 'whatsapp.com' || host.endsWith('.whatsapp.com') || host === 'wa.me') && /^\/channel(?:\/|$)/i.test(url.pathname);
    return (domains[preset] ?? []).some(domain => host === domain || host.endsWith(`.${domain}`));
  } catch { return false; }
}

// A saved link can have a label and URL from different platforms. Give each
// record to at most one preset, preferring its explicit label over its URL.
function socialPresetIndexes(items: Array<{ labelEn?: string; href?: string }>): number[] {
  const used = new Set<number>();
  const result = socialPresets.map(([, preset]) => {
    const index = items.findIndex((item, i) => !used.has(i) && (item.labelEn ?? '').trim().toLowerCase() === preset.toLowerCase());
    if (index >= 0) used.add(index);
    return index;
  });
  socialPresets.forEach(([, preset], presetIndex) => {
    if (result[presetIndex] >= 0) return;
    const index = items.findIndex((item, i) => !used.has(i) && matchesSocialPreset(item, preset));
    if (index >= 0) { result[presetIndex] = index; used.add(index); }
  });
  return result;
}

const hiddenTopKeys = new Set(['delayBanner']);
const hiddenNestedKeys = new Set([
  'showSupportPhone',
  'badgeBn',
  'badgeEn',
  'contactAlbum',
  'contactAlbumEnabled',
  'contactAlbumConfigured',
  'aboutStorySections',
  'contactVendors',
]);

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
  onOpenAboutStudio,
}: {
  siteSettings: SiteSettingsRecord;
  onRefresh: () => Promise<void>;
  onOpenAboutStudio?: () => void;
}) {
  const locale = useLocaleStore((s) => s.adminLocale);
  const bn = locale === 'bn';
  const [draft, setDraft] = React.useState(() => initialContent(siteSettings));
  const [busy, setBusy] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [feedback, setFeedback] = React.useState('');
  const [feedbackError, setFeedbackError] = React.useState(false);
  const [newSlug, setNewSlug] = React.useState('');
  const [dirty, setDirty] = React.useState(false);
  const [heroUploadError, setHeroUploadError] = React.useState<{ path: string; message: string } | null>(null);

  const serverSnapshotKey = React.useMemo(() => JSON.stringify(siteSettings), [siteSettings]);
  React.useEffect(() => {
    if (!dirty) setDraft(initialContent(siteSettings));
  }, [serverSnapshotKey, dirty, siteSettings]);

  React.useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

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
    setFeedbackError(false);
    const isHero = path[0] === 'heroBanners' && path.at(-1) === 'imageUrl';
    setHeroUploadError(null);
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error(bn ? 'ছবির আকার সর্বোচ্চ ৫ MB হতে হবে।' : 'Image must be no larger than 5 MB.');
      if (isHero) {
        const dimensions = await new Promise<{ width: number; height: number }>((resolve, reject) => {
          const url = URL.createObjectURL(file);
          const image = new Image();
          image.onload = () => { URL.revokeObjectURL(url); resolve({ width: image.naturalWidth, height: image.naturalHeight }); };
          image.onerror = () => { URL.revokeObjectURL(url); reject(new Error(bn ? 'বৈধ ছবি নির্বাচন করুন।' : 'Choose a valid image.')); };
          image.src = url;
        });
        if (dimensions.width < 32 || dimensions.height < 32) {
          throw new Error(bn ? 'ছবি কমপক্ষে ৩২ × ৩২ পিক্সেল হতে হবে।' : 'Image must be at least 32 × 32 pixels.');
        }
      }
      const form = new FormData();
      if (isHero) form.set('purpose', 'hero');
      else if (path.at(-1) === 'logoUrl') form.set('purpose', 'logo');
      else if (path.at(-1) === 'faviconUrl') form.set('purpose', 'favicon');
      else if (path.includes('contactAlbum')) form.set('purpose', 'album');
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
      else { setFeedbackError(true); setFeedback(message); }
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
      const presetIndexes = key === 'socialLinks' ? socialPresetIndexes(value) : [];
      return (
        <fieldset
          key={inputId}
          id={key === 'contactAlbum' ? 'store-album' : key === 'socialLinks' ? 'store-socials' : undefined}
          className="scroll-mt-24 sm:col-span-2 space-y-3 rounded-[var(--radius-md)] border border-border bg-bg/50 p-3.5"
        >
          <legend className="px-1.5 font-semibold text-xs text-ink flex items-center gap-1.5">
            <span>{label(key)}</span>
            <span className="font-mono text-[10px] text-muted">
              ({formatLocaleNumber(value.length, locale)})
            </span>
          </legend>
          {key === 'homepageSections' && <p className="text-xs leading-relaxed text-muted">{bn ? 'ক্যাটাগরি সেকশনের শিরোনাম, দৃশ্যমানতা ও অবস্থান এখানে নিয়ন্ত্রণ করুন। ক্যাটাগরির নাম, ছবি, ক্রম ও সক্রিয় অবস্থা প্রোডাক্ট স্টুডিওর ক্যাটাগরি ম্যানেজমেন্টে পরিবর্তন করুন।' : 'Control the category section title, visibility and position here. Edit category names, images, order and active state in Product Studio’s Category Management.'}</p>}
          {key === 'socialLinks' && <div className="space-y-3">
            <p className="text-xs leading-relaxed text-muted">{bn ? 'প্রতিটি প্ল্যাটফর্মের ঘরে সরাসরি লিংক দিন। ফাঁকা ঘর ডেমো হিসেবে থাকে, কোনো ভুয়া লিংক প্রকাশ হবে না। সেভ করলে পরিবর্তন প্রকাশ হবে। সর্বোচ্চ ৮টি সংরক্ষিত লিংক।' : 'Enter links directly for each platform. Empty rows are examples only; no fake links are published. Save to publish changes. Up to 8 saved links.'}</p>
            <div className="grid gap-2 md:grid-cols-2">{socialPresets.map(([labelBn, labelEn], presetIndex) => {
              const index = presetIndexes[presetIndex];
              const item = index < 0 ? null : value[index];
              const full = !item && value.length >= 8;
              const update = (patch: Record<string, unknown>) => {
                if (item) change(path, value.map((entry, i) => i === index ? { ...entry, ...patch } : entry));
                else if (!full) change(path, [...value, { id: crypto.randomUUID(), labelBn, labelEn, href: '', enabled: true, ...patch }]);
              };
              return <div key={labelEn} className="rounded-xl border border-border bg-surface p-3 space-y-2">
                <div className="flex items-center justify-between gap-2"><label htmlFor={`social-preset-${labelEn}`} className="font-semibold text-xs text-ink">{bn ? labelBn : labelEn}</label><label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" checked={item?.enabled ?? true} disabled={full} onChange={e => update({ enabled: e.target.checked })} />{bn ? 'দেখান' : 'Show'}</label></div>
                <input id={`social-preset-${labelEn}`} className={fieldClass} type="text" inputMode="url" placeholder="https://…" value={item?.href ?? ''} disabled={full} onChange={e => update({ href: e.target.value })} />
                {item && <button type="button" className="min-h-9 text-xs text-danger underline" onClick={() => change(path, value.filter((_, i) => i !== index))}>{bn ? 'লিংক মুছুন' : 'Remove saved link'}</button>}
                {full && <p className="text-xs text-muted">{bn ? 'সীমা পূর্ণ; আগে অন্য লিংক সরান।' : 'Limit reached; remove another link first.'}</p>}
              </div>;
            })}</div>
          </div>}
          {key === 'aboutStorySections' && <p className="text-xs leading-relaxed text-muted">{bn ? 'আপনাদের নিজস্ব গল্প, উদ্দেশ্য ও যাত্রার কথা এখানে অধ্যায় হিসেবে লিখুন। সর্বোচ্চ ২০টি অধ্যায়; ক্রম বদলানো, চালু/বন্ধ ও সরানো যায়। সেভ করলে পরিচিতি পেজে দেখাবে।' : 'Write your own story, mission and journey as sections. Add up to 20; reorder, enable, disable or remove, then save to publish on the About page.'}</p>}
          {key === 'contactVendors' && <p className="text-xs leading-relaxed text-muted">{bn ? 'ভেন্ডরের অনুমতি নিয়ে নাম, কাজের পরিচয়, বিবরণ ও ছবি যোগ করুন। সর্বোচ্চ ৩০টি; ক্রম পরিবর্তন, চালু/বন্ধ বা সরানো যায়। নিচে সেভ করলে পরিচিতি পেজে দেখাবে। এটি ভেন্ডর অ্যাকাউন্ট থেকে স্বয়ংক্রিয়ভাবে তথ্য নেয় না।' : 'With the vendor’s permission, add a name, role, introduction and image. Up to 30; reorder, enable, disable or remove items and save to publish. These profiles do not sync automatically from vendor accounts.'}</p>}
          {key === 'contactAlbum' && (
            <p className="text-xs leading-relaxed text-muted">{bn ? '‘নতুন আইটেম যোগ করুন’ চাপুন, তারপর ছবির ঘরে ‘ছবি আপলোড করুন’ চাপুন। JPG, PNG বা WebP, সর্বোচ্চ ৫ MB; ১২০০ × ১২০০ px বর্গাকার ছবি ভালো। সর্বোচ্চ ২০টি ছবি, সেভ করলে পরিচিতি পেজে দেখাবে। কোনো আইটেম না থাকলে হোমপেজের ব্যানার দেখাবে; অ্যালবাম লুকাতে একটি আইটেম রেখে বন্ধ করুন।' : 'Choose “Add item”, then “Upload image”. JPG, PNG or WebP up to 5 MB; 1200 × 1200 px square is recommended. Add up to 20 images and save to publish on the About page. With no items, homepage banners are shown; to hide the album, keep an item and turn it off.'}</p>
          )}
          {key === 'heroBanners' && (
            <p className="text-xs leading-relaxed text-muted">
              {bn
                ? 'এখানে যত ব্যানার যোগ করবেন, সেগুলো হোমপেজে পরপর নিজে থেকেই বদলাবে। কত সেকেন্ড পর বদলাবে তা নিচের “লোগো, ডিজাইন, মেনু ও SEO” অংশে সেট করা যায় (ডিফল্ট ৫ সেকেন্ড)। যে ক্রমে সাজানো, সেই ক্রমেই দেখাবে — প্রতিটিতে আলাদা ছবি, লেখা, বাটনের লিংক ও ছবিতে ক্লিকের লিংক দিতে পারবেন।'
                : 'Every banner you add here rotates automatically on the homepage, in this order. Set how many seconds each one stays in the “Logo, design, menus & SEO” section below (default 5 seconds). Each banner can have its own image, copy, button link and image-click link.'}
            </p>
          )}
          {value.map((item, index) => key === 'socialLinks' && presetIndexes.includes(index) ? null : (
            <div
              key={item.id ?? index}
              className="space-y-3 rounded-[var(--radius-md)] border border-border bg-bg p-3.5"
            >
              <div className="flex items-center justify-between gap-3 text-xs border-b border-border pb-2">
                <span className="font-semibold text-ink">
                  #{formatLocaleNumber(index + 1, locale)}{' '}
                  {item.nameEn || item.nameBn || item.titleEn || item.labelEn || item.type || item.id}
                </span>
                <div className="flex items-center gap-2">
                {(key === 'contactVendors' || key === 'aboutStorySections' || key === 'contactAlbum') && <>
                  <button type="button" disabled={index === 0} aria-label={bn ? 'আগে সরান' : 'Move up'} className="min-h-11 px-2 rounded border border-border disabled:opacity-30" onClick={() => { const items = [...value]; [items[index - 1], items[index]] = [items[index], items[index - 1]]; change(path, items); }}>↑</button>
                  <button type="button" disabled={index === value.length - 1} aria-label={bn ? 'পরে সরান' : 'Move down'} className="min-h-11 px-2 rounded border border-border disabled:opacity-30" onClick={() => { const items = [...value]; [items[index + 1], items[index]] = [items[index], items[index + 1]]; change(path, items); }}>↓</button>
                </>}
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
              </div>
              {renderField(item, [...path, String(index)])}
            </div>
          ))}
          <button
            type="button"
            className="min-h-[44px] lg:min-h-[40px] inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-border bg-bg hover:border-ink px-3 py-1.5 text-xs font-semibold text-ink cursor-pointer transition-colors"
            disabled={value.length >= ({ contactVendors: 30, contactAlbum: 20, aboutStorySections: 20, socialLinks: 8, navigation: 12, footerLinks: 12, heroBanners: 8, trustBadges: 8, homepageSections: 7 }[key] ?? 100)}
            onClick={() => {
              const item = makeItem(key);
              if (key === 'homepageSections' && 'type' in item) {
                item.type = sections.find((type) => !value.some((entry) => entry.type === type)) ?? item.type;
                item.order = Math.min(100, Math.max(-1, ...value.map((entry) => Number(entry.order) || 0)) + 1);
              }
              change(path, [...value, item]);
            }}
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
          <p className="text-xs leading-relaxed text-muted">{bn ? 'প্রতিটি নীতিমালার শিরোনাম ও পূর্ণ লেখা বাংলা ও ইংরেজিতে সম্পাদনা করে সেভ করুন। ফুটারে পেজগুলো স্বয়ংক্রিয় দেখাবে। প্রকাশের আগে ব্যবসার প্রকৃত নিয়ম এবং প্রযোজ্য আইন অনুযায়ী লেখা যাচাই করুন। “আমাদের সম্পর্কে” লিংক পরিচিতি পেজে যায়; তার মূল গল্প কন্ট্রোল সেন্টারের পরিচিতি সম্পাদনায় পরিচালিত হয়।' : 'Edit and save each policy title and full text in Bangla and English. Pages appear automatically in the footer. Review the content against your actual practices and applicable law before publishing. The About link opens the About page; its main story is managed in the Control Center.'}</p>
          {Object.entries(value).map(([slug, page]) => (
            <fieldset
              key={slug}
              className="border border-border rounded-[var(--radius-md)] bg-bg/50 p-3.5 space-y-3"
            >
              <legend className="text-xs font-mono font-bold text-ink px-2">/{slug}</legend>
              <a href={slug === 'about' ? '/about' : `/legal/${encodeURIComponent(slug)}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-accent underline underline-offset-2">{bn ? 'পাবলিক পেজ দেখুন' : 'View public page'} <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /></a>
              {slug === 'about' ? <>
                <p className="text-xs leading-relaxed text-muted">{bn ? 'এখানে শুধু ফুটারের পরিচিতি লিংকের নাম বদলাবে। পেজের মূল লেখা এক জায়গায় সম্পাদনা করুন। পুরোনো পেজের লেখা নিরাপদে সংরক্ষিত আছে।' : 'Only the footer link label is edited here. Edit the page content in one place. The old page text remains preserved.'}</p>
                <a href="#store-about-editor" className="inline-flex min-h-11 items-center text-xs font-semibold text-accent underline underline-offset-2">{bn ? 'পরিচিতির মূল লেখা সম্পাদনা করুন' : 'Edit About page content'}</a>
                <div className="grid gap-3.5 sm:grid-cols-2">{renderField((page as Record<string, unknown>).titleBn, [...path, slug, 'titleBn'])}{renderField((page as Record<string, unknown>).titleEn, [...path, slug, 'titleEn'])}</div>
                <details className="rounded-lg border border-border bg-surface p-3 text-xs text-muted"><summary className="cursor-pointer min-h-[44px] inline-flex items-center font-semibold">{bn ? 'সংরক্ষিত পুরোনো পেজের লেখা দেখুন' : 'View archived legacy page text'}</summary><p className="mt-2 whitespace-pre-wrap">{String((page as Record<string, unknown>).contentBn ?? '')}</p><p className="mt-2 whitespace-pre-wrap">{String((page as Record<string, unknown>).contentEn ?? '')}</p><a href="/legal/about" target="_blank" rel="noopener noreferrer" className="mt-2 inline-block underline">{bn ? 'পুরোনো পেজ দেখুন' : 'View legacy page'}</a></details>
              </> : renderField(page, [...path, slug])}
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
          /content|description|footerText|seoDescription|maintenanceMessage/i.test(key)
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
        ) : /content|description|Paragraph|footerText/i.test(key) ? (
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
            {...(key === 'heroRotateSeconds' ? { min: 2, max: 15, step: 1 } : key === 'logoWidth' ? { min: 32, max: 200, step: 1 } : {})}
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
        {key === 'imageUrl' && path.includes('contactAlbum') && <p className="text-xs text-muted">{bn ? 'JPG, PNG, WebP · সর্বোচ্চ ৫ MB · প্রস্তাবিত ১২০০ × ১২০০ px। অ্যালবামের বর্গাকার ফ্রেমে বাড়তি অংশ কাটা হতে পারে।' : 'JPG, PNG, WebP · max 5 MB · 1200 × 1200 px recommended. The square album frame may crop the edges.'}</p>}
        {(key === 'logoUrl' || key === 'faviconUrl') && (
          <div id={`${inputId}-guide`} className="rounded-lg border border-border bg-surface p-3 space-y-2 text-xs leading-relaxed">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-ink">{key === 'logoUrl' ? (bn ? 'লোগোর প্রস্তাবিত মাপ' : 'Recommended logo size') : (bn ? 'ফেভিকনের প্রস্তাবিত মাপ' : 'Recommended favicon size')}</span>
              <strong className="rounded-md border border-border bg-bg px-2 py-1 text-ink">{key === 'logoUrl' ? '800 × 300 px' : '512 × 512 px'}</strong>
              <span className="text-muted">{key === 'logoUrl' ? (bn ? 'আড়াআড়ি' : 'Landscape') : (bn ? 'বর্গাকার · 1:1' : 'Square · 1:1')}</span>
            </div>
            <p className="text-muted">{bn ? 'স্বচ্ছ PNG বা WebP সবচেয়ে ভালো; JPG-ও গ্রহণযোগ্য। সর্বোচ্চ ৫ MB, ন্যূনতম ৩২ × ৩২ px।' : 'Transparent PNG or WebP is recommended; JPG is also accepted. Max 5 MB; minimum 32 × 32 px.'}</p>
            <p className="text-muted">{key === 'logoUrl'
              ? (bn ? 'অন্য অনুপাতও দেওয়া যায়। লোগো না কেটে অনুপাত ও স্বচ্ছতা রেখে WebP হিসেবে সংরক্ষণ হবে। আগে কাটা হয়ে থাকলে মূল ছবিটি আবার আপলোড করুন।' : 'Other aspect ratios are accepted. The logo is saved as WebP without cropping, preserving proportions and transparency. Re-upload the original if an earlier upload was cropped.')
              : (bn ? 'ব্রাউজার ট্যাবের ছোট আকারে স্পষ্ট দেখা যায় এমন সহজ চিহ্ন ব্যবহার করুন। অন্য মাপও নেওয়া হয়; ছবি না কেটে ৫১২ × ৫১২ ফ্রেমে বসানো হয়। ইনস্টল করা অ্যাপের আইকনে আগের মতো লোগো ব্যবহৃত হয়।' : 'Use a simple mark that remains clear in a small browser tab. Other sizes are accepted and fitted without cropping into a 512 × 512 frame. Installed app icons continue to use the logo.')}</p>
          </div>
        )}
        {key === 'logoWidth' && <p className="text-xs leading-relaxed text-muted">{bn ? 'হেডারে লোগোর সর্বোচ্চ প্রস্থ ৩২–২০০ px। মোবাইল ও হেডারের উচ্চতা অনুযায়ী এটি ছোট হতে পারে; ছবির অনুপাত অক্ষুণ্ণ থাকে।' : 'Header logo width: 32–200 px. It may appear smaller on mobile or to fit the header height; proportions are preserved.'}</p>}
        {isHeroImage && (
          <div className="flex items-start gap-1.5 text-xs text-muted leading-relaxed">
            <CircleAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{bn ? 'আদর্শ ১৬০০ × ৯০০ (১৬:৯); JPG, PNG বা WebP, সর্বোচ্চ ৫ MB এবং ন্যূনতম ৩২ × ৩২ px। অন্য অনুপাতের ছবিও স্বয়ংক্রিয়ভাবে ১৬০০ × ৯০০ (১৬:৯) ফ্রেমে পূর্ণভাবে ফিট করা হয়; প্রান্তের কিছু অংশ কাটা যেতে পারে। স্পষ্ট কালো উপর-নিচের সমান বার শনাক্ত হলে সরানো হয়। পুরোনো বা সরাসরি URL-এর ছবি প্রসেস হয় না—প্রয়োজনে মূল ছবি আবার আপলোড করুন।' : 'Recommended 1600 × 900 (16:9); JPG, PNG or WebP, max 5 MB, minimum 32 × 32 px. Any aspect ratio is fitted edge-to-edge into the frame; some edges may be cropped. Obvious symmetric black bars are removed. Direct URLs and previously saved images are not reprocessed; re-upload the original if needed.'}</span>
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
                aria-label={key === 'logoUrl' ? (bn ? 'লোগোর ছবি নির্বাচন করুন' : 'Choose logo image') : key === 'faviconUrl' ? (bn ? 'ফেভিকনের ছবি নির্বাচন করুন' : 'Choose favicon image') : (bn ? 'ছবি নির্বাচন করুন' : 'Choose image')}
                aria-describedby={key === 'logoUrl' || key === 'faviconUrl' ? `${inputId}-guide` : undefined}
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
    setFeedbackError(false);
    const latestAboutSf = getStorefrontConfig(siteSettings);
    const mergedDraft: StorefrontContent = {
      ...draft,
      storefront: {
        ...draft.storefront,
        contactAlbumEnabled: latestAboutSf.contactAlbumEnabled,
        contactAlbumConfigured: latestAboutSf.contactAlbumConfigured,
        contactAlbum: latestAboutSf.contactAlbum,
        aboutStorySections: latestAboutSf.aboutStorySections,
        contactVendors: latestAboutSf.contactVendors,
      },
    };
    const parsed = storefrontContentSchema.safeParse(mergedDraft);
    if (!parsed.success) {
      setFeedbackError(true);
      setFeedback(parsed.error.issues.map((v) => `${v.path.map((part) => typeof part === 'string' ? label(part) : Number(part) + 1).join(' › ')}: ${v.message}`).join('\n'));
      return;
    }
    setBusy(true);
    setSaving(true);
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
      try { await onRefresh(); } catch { /* The server already confirmed the save. */ }
      window.dispatchEvent(new Event('pb-brand-refresh'));
      setFeedback(
        bn
          ? 'স্টোরের সেটিংস সেভ হয়েছে। স্টোর খুলে পরিবর্তন দেখুন।'
          : 'Store settings saved. Open the store to see your changes.'
      );
    } catch (error) {
      setFeedbackError(true);
      setFeedback(error instanceof Error ? error.message : 'Save failed');
    } finally {
      setSaving(false);
      setBusy(false);
    }
  };

  const entries = Object.entries(draft).filter(([key]) => !hiddenTopKeys.has(key));
  const scalarEntries = entries.filter(([, v]) => typeof v !== 'object' || v === null);
  const sectionOrder = ['heroBanners', 'homepageSections', 'promoCampaign', 'trustBadges', 'aboutStorySections', 'contactVendors', 'contactAlbum', 'storefront', 'legalPages'];
  const objectEntries = entries.filter(([, v]) => typeof v === 'object' && v !== null)
    .sort(([a], [b]) => (sectionOrder.indexOf(a) < 0 ? 99 : sectionOrder.indexOf(a)) - (sectionOrder.indexOf(b) < 0 ? 99 : sectionOrder.indexOf(b)));

  return (
    <section className="control-center__editor rounded-2xl border border-border bg-surface p-4 sm:p-6 space-y-5">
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

      <div className="control-center__shortcuts rounded-xl border border-border bg-bg p-4 space-y-3">
        <div><h3 className="text-sm font-bold text-ink">{bn ? 'কী পরিবর্তন করতে চান?' : 'What would you like to edit?'}</h3><p className="text-xs text-muted mt-1">{bn ? 'বিভাগ নির্বাচন করে সম্পাদনা করুন। সব পরিবর্তন একসাথে নিচের সেভ বাটনে প্রকাশ হবে।' : 'Choose a section to edit. Publish all changes together with the save button below.'}</p></div>
        <div className="flex flex-wrap gap-2">
          {objectEntries.map(([key]) => <a key={key} href={`#store-section-${key}`} onClick={() => { const node = document.getElementById(`store-section-${key}`); if (node instanceof HTMLDetailsElement) node.open = true; }} className="inline-flex min-h-10 items-center rounded-lg border border-border bg-surface px-3 text-xs font-semibold text-ink hover:border-ink">{label(key)}</a>)}
          <a href="#store-socials" onClick={() => { const node = document.getElementById('store-section-storefront'); if (node instanceof HTMLDetailsElement) node.open = true; }} className="inline-flex min-h-10 items-center rounded-lg border border-border bg-surface px-3 text-xs font-semibold text-ink hover:border-ink">{bn ? 'সামাজিক লিংক ↗' : 'Social links ↗'}</a>
          {onOpenAboutStudio ? (
            <button type="button" onClick={onOpenAboutStudio} className="inline-flex min-h-10 items-center rounded-lg border border-ink/30 bg-surface px-3 text-xs font-semibold text-ink hover:border-ink cursor-pointer">
              {bn ? 'আমাদের পরিচিতি, ছবি (২০টি), ইতিহাস ও ভেন্ডর স্টুডিও →' : 'About Us, Gallery (20), Story & Vendors Studio →'}
            </button>
          ) : (
            <a href="#store-about-editor" className="inline-flex min-h-10 items-center rounded-lg border border-border bg-surface px-3 text-xs font-semibold text-ink hover:border-ink">{bn ? 'আমাদের পরিচিতি, ছবি ও ভেন্ডর ↗' : 'About page studio ↗'}</a>
          )}
        </div>
        <p className="text-xs text-muted">{bn ? 'ক্যাটাগরির নাম ও ছবি পরিবর্তন করতে প্রোডাক্ট স্টুডিওর ক্যাটাগরি ম্যানেজমেন্ট ব্যবহার করুন। আমাদের পরিচিতি পেজের ছবি, ইতিহাস ও ভেন্ডর সাজাতে উপরের পরিচিতি স্টুডিও ট্যাব ব্যবহার করুন।' : 'Edit category names and images in Product Studio → Category Management. Use the dedicated About Page Studio tab for gallery photos, history chapters, and vendors.'}</p>
      </div>
      <form onSubmit={save} className="space-y-4">
        <fieldset disabled={busy} className="space-y-4 min-w-0">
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
                id={`store-section-${key}`}
                className="scroll-mt-24 rounded-[var(--radius-md)] border border-border bg-bg p-4 open:border-ink/40"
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
                        className="min-h-[44px] px-4 py-2 rounded-[var(--radius-sm)] border border-border bg-surface hover:border-ink text-xs font-semibold text-ink whitespace-nowrap cursor-pointer inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                        disabled={Object.keys(draft.legalPages).length >= 12 || !/^[a-z0-9_-]{1,50}$/.test(newSlug) || Boolean(draft.legalPages[newSlug])}
                        onClick={() => {
                          if (
                            /^[a-z0-9_-]{1,50}$/.test(newSlug) &&
                            !draft.legalPages[newSlug] && Object.keys(draft.legalPages).length < 12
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
            role={feedbackError ? "alert" : "status"}
            className="whitespace-pre-wrap text-xs font-medium border border-border bg-bg text-ink p-3.5 rounded-[var(--radius-md)] flex items-start gap-2"
          >
            {feedbackError ? <CircleAlert className="w-4 h-4 text-danger shrink-0 mt-0.5" aria-hidden="true" /> : <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />}
            <span>{feedback}</span>
          </div>
        )}

        </fieldset>

        {/* Sticky Publish Bar */}
        <div className="control-center__savebar flex flex-wrap items-center justify-between gap-3 sticky bottom-16 md:bottom-3 bg-bg border border-border p-3.5 rounded-xl">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              disabled={busy || !dirty}
              aria-busy={saving || undefined}
              className="relative overflow-hidden min-h-[44px] px-5 py-2 rounded-[var(--radius-sm)] bg-ink text-bg text-xs font-semibold inline-flex items-center gap-2 cursor-pointer hover:opacity-90 disabled:opacity-50"
            >
              <SaveProgress active={saving} />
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
