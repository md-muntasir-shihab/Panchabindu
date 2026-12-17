'use client';

import * as React from 'react';
import { Link } from 'wouter';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Image as ImageIcon,
  Images,
  Link2,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Store,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import type { SiteSettingsRecord } from '@/lib/db/repository';
import {
  MAX_ABOUT_ALBUM_PHOTOS,
  MAX_ABOUT_STORY_SECTIONS,
  MAX_ABOUT_VENDORS,
  aboutPageCmsPayloadSchema,
  buildAboutPageDemoPreset,
  getStorefrontConfig,
  safeStoreUrl,
  type AboutPageCmsPayload,
} from '@/lib/storefront/storefront-config';
import { adminFetch } from '@/lib/admin/admin-fetch';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { Badge, SaveProgress } from '../ui/primitives';

type SupportedLocale = 'bn' | 'en';

export interface PlatformVendorImportOption {
  vendorId: string;
  businessNameBn: string;
  businessNameEn: string;
  ownerNameBn?: string;
  districtNameBn?: string;
  addressBn?: string;
}

export interface AboutPageCmsPanelProps {
  siteSettings: SiteSettingsRecord;
  platformVendors?: PlatformVendorImportOption[];
  onRefresh: () => Promise<void>;
  locale?: SupportedLocale;
}

type StudioTab = 'album' | 'story' | 'chapters' | 'vendors';

function buildInitialDraft(siteSettings: SiteSettingsRecord): AboutPageCmsPayload {
  const sf = getStorefrontConfig(siteSettings);
  const about = siteSettings.aboutContactPage;
  const fallback = buildAboutPageDemoPreset().aboutContactPage;
  return {
    aboutContactPage: {
      titleBn: about?.titleBn?.trim() || fallback.titleBn,
      titleEn: about?.titleEn?.trim() || fallback.titleEn,
      subtitleBn: about?.subtitleBn?.trim() || fallback.subtitleBn,
      subtitleEn: about?.subtitleEn?.trim() || fallback.subtitleEn,
      storyTitleBn: about?.storyTitleBn?.trim() || fallback.storyTitleBn,
      storyTitleEn: about?.storyTitleEn?.trim() || fallback.storyTitleEn,
      storyParagraph1Bn: about?.storyParagraph1Bn?.trim() || fallback.storyParagraph1Bn,
      storyParagraph1En: about?.storyParagraph1En?.trim() || fallback.storyParagraph1En,
      storyParagraph2Bn: about?.storyParagraph2Bn?.trim() || fallback.storyParagraph2Bn,
      storyParagraph2En: about?.storyParagraph2En?.trim() || fallback.storyParagraph2En,
      warehouseAddressBn: about?.warehouseAddressBn?.trim() || fallback.warehouseAddressBn,
      warehouseAddressEn: about?.warehouseAddressEn?.trim() || fallback.warehouseAddressEn,
      helplineHoursBn: about?.helplineHoursBn?.trim() || fallback.helplineHoursBn,
      helplineHoursEn: about?.helplineHoursEn?.trim() || fallback.helplineHoursEn,
    },
    contactAlbumEnabled: sf.contactAlbumEnabled !== false,
    contactAlbum: sf.contactAlbum.map((item) => ({ ...item })),
    aboutStorySections: sf.aboutStorySections.map((item) => ({ ...item })),
    contactVendors: sf.contactVendors.map((item) => ({ ...item })),
  };
}

function ImageThumb({
  src,
  alt,
  aspectClass = 'aspect-[4/3]',
  bn,
}: {
  src: string;
  alt: string;
  aspectClass?: string;
  bn: boolean;
}) {
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`${aspectClass} w-full rounded-[var(--radius-sm)] border border-dashed border-border bg-bg flex flex-col items-center justify-center gap-1.5 text-center px-3`}
      >
        <ImageIcon className="w-5 h-5 text-muted" aria-hidden="true" />
        <span className="text-[11px] text-muted leading-tight">
          {failed
            ? bn
              ? 'ছবি লোড হয়নি — নতুন ছবি আপলোড বা বৈধ লিংক দিন'
              : 'Image failed to load — upload or use a valid URL'
            : bn
              ? 'কোনো ছবি যুক্ত হয়নি'
              : 'No image selected'}
        </span>
      </div>
    );
  }

  return (
    <div
      className={`${aspectClass} w-full overflow-hidden rounded-[var(--radius-sm)] border border-border bg-surface`}
    >
      <img
        src={src}
        alt={alt}
        onError={() => setFailed(true)}
        className="w-full h-full object-cover"
        loading="lazy"
        decoding="async"
      />
    </div>
  );
}

export function AboutPageCmsPanel({
  siteSettings,
  platformVendors = [],
  onRefresh,
  locale = 'bn',
}: AboutPageCmsPanelProps) {
  const bn = locale === 'bn';
  const t = React.useCallback((b: string, e: string) => (bn ? b : e), [bn]);
  const n = React.useCallback((value: number) => formatLocaleNumber(value, locale), [locale]);

  const [activeTab, setActiveTab] = React.useState<StudioTab>('album');
  const [draft, setDraft] = React.useState<AboutPageCmsPayload>(() =>
    buildInitialDraft(siteSettings)
  );
  const [dirty, setDirty] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [uploadingLabel, setUploadingLabel] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [confirmDemoLoad, setConfirmDemoLoad] = React.useState(false);

  // Quick-add album URL state
  const [newPhotoUrl, setNewPhotoUrl] = React.useState('');
  const [newPhotoCaptionBn, setNewPhotoCaptionBn] = React.useState('');
  const [selectedImportVendorId, setSelectedImportVendorId] = React.useState('');

  // Keep draft synchronized with latest server settings when there are no unsaved edits
  const serverSignature = React.useMemo(
    () =>
      JSON.stringify({
        about: siteSettings.aboutContactPage,
        sf: siteSettings.storefront
          ? {
              contactAlbumEnabled: siteSettings.storefront.contactAlbumEnabled,
              contactAlbum: siteSettings.storefront.contactAlbum,
              aboutStorySections: siteSettings.storefront.aboutStorySections,
              contactVendors: siteSettings.storefront.contactVendors,
            }
          : null,
      }),
    [siteSettings]
  );

  React.useEffect(() => {
    if (!dirty) {
      setDraft(buildInitialDraft(siteSettings));
    }
  }, [serverSignature, dirty, siteSettings]);

  React.useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const mutateDraft = React.useCallback(
    (updater: (prev: AboutPageCmsPayload) => AboutPageCmsPayload) => {
      setDraft((prev) => updater(prev));
      setDirty(true);
      setFeedback(null);
    },
    []
  );

  const uploadSingleImage = async (
    file: File,
    purpose: 'album' | 'story' | 'vendor'
  ): Promise<string> => {
    if (file.size > 5 * 1024 * 1024) {
      throw new Error(
        t('প্রতিটি ছবির আকার সর্বোচ্চ ৫ এমবি হতে হবে।', 'Each image must be under 5 MB.')
      );
    }
    const form = new FormData();
    form.set('purpose', purpose);
    form.set('file', file);
    const res = await adminFetch('/api/admin/brand-media', {
      method: 'POST',
      body: form,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.success || typeof body.url !== 'string') {
      throw new Error(
        (bn ? body.errorBn : body.errorEn) ||
          body.code ||
          t('ছবি আপলোড করা যায়নি।', 'Could not upload image.')
      );
    }
    return body.url;
  };

  // Multi-file upload for Photo Album (respecting strict 20-photo cap)
  const handleAlbumMultiUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const remaining = MAX_ABOUT_ALBUM_PHOTOS - draft.contactAlbum.length;
    if (remaining <= 0) {
      setFeedback({
        type: 'error',
        text: t(
          `সর্বোচ্চ ${n(MAX_ABOUT_ALBUM_PHOTOS)}টি ছবি ইতিমধ্যেই যুক্ত আছে। নতুন ছবি যোগ করতে আগে একটি ছবি সরান।`,
          `Maximum ${MAX_ABOUT_ALBUM_PHOTOS} photos reached. Remove an existing photo before adding another.`
        ),
      });
      return;
    }

    const files = Array.from(fileList).slice(0, remaining);
    const skipped = fileList.length - files.length;
    setFeedback(null);

    const uploadedItems: AboutPageCmsPayload['contactAlbum'] = [];
    const failedNames: string[] = [];

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setUploadingLabel(
          t(
            `ছবি আপলোড হচ্ছে (${n(i + 1)}/${n(files.length)})…`,
            `Uploading photo ${i + 1}/${files.length}…`
          )
        );
        try {
          const url = await uploadSingleImage(file, 'album');
          const cleanCaption = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
          uploadedItems.push({
            id: `album-${crypto.randomUUID().slice(0, 8)}`,
            imageUrl: url,
            labelBn: cleanCaption.slice(0, 120),
            labelEn: cleanCaption.slice(0, 120),
            enabled: true,
          });
        } catch {
          failedNames.push(file.name);
        }
      }

      if (uploadedItems.length > 0) {
        mutateDraft((prev) => ({
          ...prev,
          contactAlbumEnabled: true,
          contactAlbum: [...prev.contactAlbum, ...uploadedItems].slice(0, MAX_ABOUT_ALBUM_PHOTOS),
        }));
      }

      if (failedNames.length > 0) {
        setFeedback({
          type: 'error',
          text: t(
            `${n(uploadedItems.length)}টি ছবি যুক্ত হয়েছে, কিন্তু ${n(failedNames.length)}টি আপলোড ব্যর্থ হয়েছে (${failedNames.join(', ')})। ৫ এমবির মধ্যে JPG/PNG/WebP ব্যবহার করুন।`,
            `Added ${uploadedItems.length} photo(s), but ${failedNames.length} failed (${failedNames.join(', ')}). Use JPG/PNG/WebP under 5 MB.`
          ),
        });
      } else {
        setFeedback({
          type: 'success',
          text:
            skipped > 0
              ? t(
                  `${n(uploadedItems.length)}টি ছবি অ্যালবামে যুক্ত হয়েছে (সর্বোচ্চ ২০টি সীমার কারণে ${n(skipped)}টি বাদ গেছে)। প্রকাশ করতে নিচের সেভ বাটনে ক্লিক করুন।`,
                  `Added ${uploadedItems.length} photo(s) (${skipped} skipped due to the 20-photo limit). Click Save below to publish.`
                )
              : t(
                  `${n(uploadedItems.length)}টি ছবি অ্যালবামে যুক্ত হয়েছে। প্রকাশ করতে নিচের সেভ বাটনে ক্লিক করুন।`,
                  `Added ${uploadedItems.length} photo(s) to the album. Click Save below to publish.`
                ),
        });
      }
    } finally {
      setUploadingLabel(null);
    }
  };

  const handleReplaceAlbumPhoto = async (index: number, file: File | undefined) => {
    if (!file) return;
    setUploadingLabel(t('ছবি পরিবর্তন হচ্ছে…', 'Replacing photo…'));
    setFeedback(null);
    try {
      const url = await uploadSingleImage(file, 'album');
      mutateDraft((prev) => ({
        ...prev,
        contactAlbum: prev.contactAlbum.map((item, i) =>
          i === index ? { ...item, imageUrl: url } : item
        ),
      }));
      setFeedback({
        type: 'success',
        text: t(
          'ছবিটি আপডেট হয়েছে। প্রকাশ করতে সেভ বাটনে ক্লিক করুন।',
          'Photo updated. Click Save below to publish.'
        ),
      });
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : t('ছবি আপলোড ব্যর্থ হয়েছে।', 'Upload failed.'),
      });
    } finally {
      setUploadingLabel(null);
    }
  };

  const handleAddAlbumPhotoByUrl = () => {
    const trimmed = newPhotoUrl.trim();
    if (!trimmed) return;
    if (draft.contactAlbum.length >= MAX_ABOUT_ALBUM_PHOTOS) {
      setFeedback({
        type: 'error',
        text: t(
          `সর্বোচ্চ ${n(MAX_ABOUT_ALBUM_PHOTOS)}টি ছবি যুক্ত করা যাবে।`,
          `You can add up to ${MAX_ABOUT_ALBUM_PHOTOS} photos.`
        ),
      });
      return;
    }
    if (!safeStoreUrl(trimmed) || trimmed.startsWith('#')) {
      setFeedback({
        type: 'error',
        text: t(
          'সঠিক HTTPS ছবির লিংক অথবা লোকাল /assets/... পাথ দিন।',
          'Provide a valid HTTPS image URL or relative /assets/... path.'
        ),
      });
      return;
    }
    const caption = newPhotoCaptionBn.trim();
    mutateDraft((prev) => ({
      ...prev,
      contactAlbumEnabled: true,
      contactAlbum: [
        ...prev.contactAlbum,
        {
          id: `album-${crypto.randomUUID().slice(0, 8)}`,
          imageUrl: trimmed,
          labelBn: caption,
          labelEn: caption,
          enabled: true,
        },
      ],
    }));
    setNewPhotoUrl('');
    setNewPhotoCaptionBn('');
  };

  const moveItem = <T,>(items: T[], from: number, to: number): T[] => {
    if (to < 0 || to >= items.length || from === to) return items;
    const next = [...items];
    const [picked] = next.splice(from, 1);
    next.splice(to, 0, picked);
    return next;
  };

  const handleStoryPhotoUpload = async (index: number, file: File | undefined) => {
    if (!file) return;
    setUploadingLabel(t('অধ্যায়ের ছবি আপলোড হচ্ছে…', 'Uploading chapter image…'));
    setFeedback(null);
    try {
      const url = await uploadSingleImage(file, 'story');
      mutateDraft((prev) => ({
        ...prev,
        aboutStorySections: prev.aboutStorySections.map((item, i) =>
          i === index ? { ...item, imageUrl: url } : item
        ),
      }));
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : t('ছবি আপলোড ব্যর্থ হয়েছে।', 'Upload failed.'),
      });
    } finally {
      setUploadingLabel(null);
    }
  };

  const handleVendorPhotoUpload = async (index: number, file: File | undefined) => {
    if (!file) return;
    setUploadingLabel(t('ভেন্ডরের ছবি আপলোড হচ্ছে…', 'Uploading vendor portrait…'));
    setFeedback(null);
    try {
      const url = await uploadSingleImage(file, 'vendor');
      mutateDraft((prev) => ({
        ...prev,
        contactVendors: prev.contactVendors.map((item, i) =>
          i === index ? { ...item, imageUrl: url } : item
        ),
      }));
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : t('ছবি আপলোড ব্যর্থ হয়েছে।', 'Upload failed.'),
      });
    } finally {
      setUploadingLabel(null);
    }
  };

  const handleImportPlatformVendor = () => {
    if (!selectedImportVendorId || draft.contactVendors.length >= MAX_ABOUT_VENDORS) return;
    const match = platformVendors.find((v) => v.vendorId === selectedImportVendorId);
    if (!match) return;
    mutateDraft((prev) => ({
      ...prev,
      contactVendors: [
        ...prev.contactVendors,
        {
          id: `vendor-${crypto.randomUUID().slice(0, 8)}`,
          nameBn: match.businessNameBn || match.businessNameEn,
          nameEn: match.businessNameEn || match.businessNameBn,
          titleBn: match.ownerNameBn ? `পরিচালনায়: ${match.ownerNameBn}` : 'নিবন্ধিত কারিগর ও সরবরাহকারী',
          titleEn: 'Verified Partner Artisan & Supplier',
          locationBn: match.districtNameBn || match.addressBn || '',
          locationEn: match.districtNameBn || '',
          specialtyBn: 'কিউসি-যাচাইকৃত কনসাইনমেন্ট পার্টনার',
          specialtyEn: 'QC-Verified Consignment Partner',
          descriptionBn: 'পঞ্চবিন্দুর নিবন্ধিত পার্টনার হিসেবে সরাসরি মানসম্মত ও খাঁটি পণ্য সরবরাহ করে থাকেন।',
          descriptionEn: 'Verified Panchabindu partner supplying authentic, quality-checked goods directly from source.',
          imageUrl: '',
          enabled: true,
        },
      ],
    }));
    setSelectedImportVendorId('');
  };

  const handleApplyDemoPreset = () => {
    const demo = buildAboutPageDemoPreset();
    setDraft(demo);
    setDirty(true);
    setConfirmDemoLoad(false);
    setFeedback({
      type: 'success',
      text: t(
        'ডেমো কনটেন্ট (৫টি অ্যালবাম ছবি, মূল পরিচিতি, ৩টি ইতিহাসের অধ্যায় ও ৩টি ভেন্ডর কার্ড) লোড হয়েছে। প্রয়োজনমতো এডিট করে নিচের সেভ বাটনে ক্লিক করুন।',
        'Demo content loaded (5 album photos, hero story, 3 history chapters, and 3 vendor profiles). Edit as needed and click Save to publish.'
      ),
    });
  };

  const handleSaveAll = async (event?: React.FormEvent) => {
    event?.preventDefault();
    setFeedback(null);

    const parsed = aboutPageCmsPayloadSchema.safeParse(draft);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      setFeedback({
        type: 'error',
        text: t(
          `দয়া করে সব বাধ্যতামূলক ঘর সঠিকভাবে পূরণ করুন (${firstIssue?.path.join(' › ') || 'ফর্ম'}: ${firstIssue?.message || 'অবৈধ মান'})।`,
          `Please review required fields (${firstIssue?.path.join(' › ') || 'form'}: ${firstIssue?.message || 'invalid value'}).`
        ),
      });
      return;
    }

    setSaving(true);
    try {
      const res = await adminFetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'update_about_page_cms',
          content: parsed.data,
        }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result.success) {
        throw new Error(
          (bn ? result.errorBn : result.errorEn) ||
            t('পরিচিতি পেজ সংরক্ষণ করা যায়নি।', 'Failed to save About page content.')
        );
      }

      if (result.siteSettings) {
        setDraft(buildInitialDraft(result.siteSettings));
      }
      setDirty(false);
      try {
        await onRefresh();
      } catch {
        // Server commit already succeeded.
      }
      window.dispatchEvent(new Event('pb-brand-refresh'));
      setFeedback({
        type: 'success',
        text: t(
          'আমাদের পরিচিতি পেজের সব ছবি, ইতিহাস, গল্প ও ভেন্ডর সফলভাবে সেভ ও প্রকাশিত হয়েছে।',
          'All About page photos, history chapters, story copy, and vendors have been saved and published.'
        ),
      });
    } catch (error) {
      setFeedback({
        type: 'error',
        text:
          error instanceof Error
            ? error.message
            : t('সংরক্ষণ করতে সমস্যা হয়েছে।', 'Could not save changes.'),
      });
    } finally {
      setSaving(false);
    }
  };

  const fieldClass =
    'w-full min-h-[42px] rounded-[var(--radius-sm)] border border-border bg-bg px-3 py-2 text-base md:text-xs text-ink focus:outline-none focus:border-ink transition-colors';
  const textareaClass =
    'w-full rounded-[var(--radius-sm)] border border-border bg-bg px-3 py-2 text-base md:text-xs text-ink focus:outline-none focus:border-ink transition-colors leading-relaxed';

  const remainingAlbumSlots = Math.max(0, MAX_ABOUT_ALBUM_PHOTOS - draft.contactAlbum.length);
  const albumUsagePercent = Math.min(
    100,
    Math.round((draft.contactAlbum.length / MAX_ABOUT_ALBUM_PHOTOS) * 100)
  );
  const busy = saving || Boolean(uploadingLabel);

  return (
    <section
      id="store-about-editor"
      className="scroll-mt-24 rounded-2xl border border-border bg-surface p-4 sm:p-6 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-border pb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-[var(--radius-md)] border border-border bg-bg flex items-center justify-center shrink-0">
            <BookOpen className="w-4.5 h-4.5 text-ink" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-ink">
                {t('আমাদের পরিচিতি, ছবি ও ভেন্ডর স্টুডিও', 'About Page, Gallery & Vendors Studio')}
              </h2>
              {dirty && (
                <Badge status="warning">{t('অসংরক্ষিত পরিবর্তন', 'Unsaved changes')}</Badge>
              )}
            </div>
            <p className="text-xs text-muted mt-0.5 leading-relaxed">
              {t(
                'পরিচিতি পেজের ছবির অ্যালবাম (সর্বোচ্চ ২০টি), ব্র্যান্ডের মূল গল্প, ইতিহাসের অধ্যায় এবং ভেন্ডর-কারিগর প্রোফাইল এক জায়গা থেকে ম্যানেজ ও প্রকাশ করুন।',
                'Manage the About page photo gallery (up to 20 photos), core brand story, history timeline chapters, and featured vendor profiles from one studio.'
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirmDemoLoad((prev) => !prev)}
            className="min-h-[40px] px-3.5 py-2 rounded-[var(--radius-sm)] border border-border bg-bg hover:border-ink text-xs font-semibold text-ink inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
            <span>{t('ডেমো সাজিয়ে নিন', 'Load Demo Content')}</span>
          </button>

          <Link
            href="/about"
            target="_blank"
            rel="noopener"
            className="min-h-[40px] px-3.5 py-2 rounded-[var(--radius-sm)] border border-border bg-bg hover:border-ink text-xs font-semibold text-ink inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <span>{t('লাইভ /about দেখুন', 'Preview /about')}</span>
            <ExternalLink className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
          </Link>
        </div>
      </div>

      {/* Inline Demo Confirmation Strip */}
      {confirmDemoLoad && (
        <div className="rounded-xl border border-border bg-bg p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-ink leading-relaxed">
            {t(
              'ডেমো কনটেন্ট লোড করলে বর্তমান ফর্মের অ্যালবাম (৫টি ছবি), মূল গল্প, ৩টি ইতিহাস অধ্যায় ও ৩টি ভেন্ডর প্রোফাইল ডেমো দিয়ে পূর্ণ হবে। সেভ না করা পর্যন্ত লাইভ পেজ বদলাবে না।',
              'Loading demo content fills the editor with 5 sample gallery photos, core story copy, 3 history chapters, and 3 vendor profiles. Live storefront stays unchanged until you save.'
            )}
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleApplyDemoPreset}
              className="min-h-[36px] px-3.5 py-1.5 rounded-[var(--radius-sm)] bg-ink text-bg text-xs font-semibold cursor-pointer hover:opacity-90"
            >
              {t('হ্যাঁ, ডেমো লোড করুন', 'Yes, load demo')}
            </button>
            <button
              type="button"
              onClick={() => setConfirmDemoLoad(false)}
              className="min-h-[36px] px-3 py-1.5 rounded-[var(--radius-sm)] border border-border bg-surface text-xs font-medium text-muted hover:text-ink cursor-pointer"
            >
              {t('বাতিল', 'Cancel')}
            </button>
          </div>
        </div>
      )}

      {/* 4 Clean Section Tabs */}
      <div
        role="tablist"
        aria-label={t('পরিচিতি স্টুডিও বিভাগ', 'About Studio sections')}
        className="flex items-center gap-2 overflow-x-auto pb-1 border-b border-border"
      >
        {(
          [
            {
              key: 'album' as const,
              icon: Images,
              labelBn: `১. ছবির অ্যালবাম (${n(draft.contactAlbum.length)}/${n(MAX_ABOUT_ALBUM_PHOTOS)})`,
              labelEn: `1. Photo Gallery (${draft.contactAlbum.length}/${MAX_ABOUT_ALBUM_PHOTOS})`,
            },
            {
              key: 'story' as const,
              icon: FileText,
              labelBn: '২. পরিচিতি ও মূল গল্প',
              labelEn: '2. Hero & Core Story',
            },
            {
              key: 'chapters' as const,
              icon: BookOpen,
              labelBn: `৩. ইতিহাস ও অধ্যায় (${n(draft.aboutStorySections.length)})`,
              labelEn: `3. History Chapters (${draft.aboutStorySections.length})`,
            },
            {
              key: 'vendors' as const,
              icon: Users,
              labelBn: `৪. ভেন্ডর ও কারিগর (${n(draft.contactVendors.length)})`,
              labelEn: `4. Featured Vendors (${draft.contactVendors.length})`,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.key)}
              className={`min-h-[42px] px-3.5 py-2 text-xs whitespace-nowrap shrink-0 rounded-t-lg border-b-2 transition-colors cursor-pointer inline-flex items-center gap-2 ${
                active
                  ? 'border-ink text-ink font-semibold bg-bg'
                  : 'border-transparent text-muted hover:text-ink font-medium'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{bn ? tab.labelBn : tab.labelEn}</span>
            </button>
          );
        })}
      </div>

      {/* Upload / Feedback Banner */}
      {uploadingLabel && (
        <div
          role="status"
          className="rounded-xl border border-border bg-bg px-4 py-3 text-xs font-medium text-ink flex items-center gap-2"
        >
          <Upload className="w-4 h-4 text-ink animate-pulse shrink-0" aria-hidden="true" />
          <span>{uploadingLabel}</span>
        </div>
      )}

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-start justify-between gap-3 ${
            feedback.type === 'error'
              ? 'border-danger/40 bg-danger/5 text-danger'
              : 'border-emerald-700/30 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
          }`}
        >
          <div className="flex items-start gap-2">
            {feedback.type === 'error' ? (
              <CircleAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <span className="leading-relaxed">{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline text-[11px] shrink-0 cursor-pointer"
          >
            {t('বন্ধ করুন', 'Dismiss')}
          </button>
        </div>
      )}

      <form onSubmit={handleSaveAll} className="space-y-5">
        <fieldset disabled={busy} className="space-y-5 min-w-0">
          {/* ==========================================================
              TAB 1: PHOTO ALBUM (MAX 20)
             ========================================================== */}
          {activeTab === 'album' && (
            <div className="space-y-4">
              {/* Top Controls & Capacity Meter */}
              <div className="rounded-xl border border-border bg-bg p-4 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2.5 text-xs font-semibold text-ink cursor-pointer">
                    <input
                      type="checkbox"
                      className="w-4 h-4 accent-ink"
                      checked={draft.contactAlbumEnabled}
                      onChange={(e) =>
                        mutateDraft((prev) => ({
                          ...prev,
                          contactAlbumEnabled: e.target.checked,
                        }))
                      }
                    />
                    <span>
                      {t(
                        'পরিচিতি পেজের উপরে ছবির অ্যালবাম দেখান',
                        'Show photo gallery on the About page'
                      )}
                    </span>
                  </label>

                  <div className="flex items-center gap-3 text-xs">
                    <span className="font-mono font-semibold text-ink tabular-nums">
                      {n(draft.contactAlbum.length)} / {n(MAX_ABOUT_ALBUM_PHOTOS)}{' '}
                      {t('ছবি', 'photos')}
                    </span>
                    <span className="text-muted">
                      {remainingAlbumSlots > 0
                        ? t(
                            `(আরও ${n(remainingAlbumSlots)}টি যোগ করা যাবে)`,
                            `(${remainingAlbumSlots} slots left)`
                          )
                        : t('(সর্বোচ্চ সীমা পূর্ণ)', '(Limit reached)')}
                    </span>
                  </div>
                </div>

                {/* Capacity Bar */}
                <div className="h-1.5 w-full rounded-full bg-surface overflow-hidden border border-border/60">
                  <div
                    className="h-full bg-ink transition-all duration-300"
                    style={{ width: `${albumUsagePercent}%` }}
                  />
                </div>

                {/* Upload & Add-by-URL Controls */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-1">
                  <div className="lg:col-span-5">
                    <label
                      className={`w-full min-h-[46px] px-4 py-2.5 rounded-[var(--radius-sm)] border border-dashed border-ink/40 bg-surface hover:border-ink text-xs font-semibold text-ink flex items-center justify-center gap-2 transition-colors ${
                        remainingAlbumSlots === 0 || busy
                          ? 'opacity-50 pointer-events-none'
                          : 'cursor-pointer'
                      }`}
                    >
                      <Upload className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                      <span>
                        {remainingAlbumSlots > 0
                          ? t(
                              'ডিভাইস থেকে ছবি আপলোড করুন (একসাথে একাধিক)',
                              'Upload photos from device (multi-select)'
                            )
                          : t('সর্বোচ্চ ২০টি ছবি পূর্ণ হয়েছে', 'Max 20 photos reached')}
                      </span>
                      <input
                        type="file"
                        multiple
                        accept="image/jpeg,image/png,image/webp"
                        disabled={remainingAlbumSlots === 0 || busy}
                        className="sr-only"
                        onChange={(e) => {
                          void handleAlbumMultiUpload(e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <p className="text-[11px] text-muted mt-1.5">
                      {t(
                        'JPG, PNG বা WebP · সর্বোচ্চ ৫ এমবি প্রতি ছবি · স্বয়ংক্রিয়ভাবে অপ্টিমাইজ হবে।',
                        'JPG, PNG or WebP · Max 5 MB per photo · Automatically optimized.'
                      )}
                    </p>
                  </div>

                  <div className="lg:col-span-7 flex flex-col sm:flex-row gap-2 items-stretch sm:items-start">
                    <div className="flex-1 space-y-2">
                      <div className="relative">
                        <input
                          type="text"
                          value={newPhotoUrl}
                          onChange={(e) => setNewPhotoUrl(e.target.value)}
                          placeholder={t(
                            'অথবা সরাসরি ছবির HTTPS লিংক বা /assets/... পেস্ট করুন',
                            'Or paste a direct HTTPS image URL or /assets/...'
                          )}
                          className={fieldClass}
                          disabled={remainingAlbumSlots === 0}
                        />
                      </div>
                      <input
                        type="text"
                        value={newPhotoCaptionBn}
                        onChange={(e) => setNewPhotoCaptionBn(e.target.value)}
                        placeholder={t(
                          'ছবির সংক্ষিপ্ত ক্যাপশন (ঐচ্ছিক)',
                          'Short photo caption (optional)'
                        )}
                        className={fieldClass}
                        disabled={remainingAlbumSlots === 0}
                      />
                    </div>
                    <button
                      type="button"
                      disabled={remainingAlbumSlots === 0 || !newPhotoUrl.trim()}
                      onClick={handleAddAlbumPhotoByUrl}
                      className="min-h-[42px] px-4 py-2 rounded-[var(--radius-sm)] border border-border bg-surface hover:border-ink text-xs font-semibold text-ink inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('লিংক যোগ করুন', 'Add URL')}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Photo Cards Grid */}
              {draft.contactAlbum.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-bg p-8 text-center space-y-3">
                  <Images className="w-8 h-8 text-muted mx-auto" aria-hidden="true" />
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-ink">
                      {t('অ্যালবামে এখনো কোনো ছবি নেই', 'No photos in the album yet')}
                    </p>
                    <p className="text-xs text-muted max-w-md mx-auto leading-relaxed">
                      {t(
                        'উপর থেকে সরাসরি ছবি আপলোড করুন (সর্বোচ্চ ২০টি), লিংক যোগ করুন অথবা "ডেমো সাজিয়ে নিন" বাটনে ক্লিক করে নমুনা অ্যালবাম দেখুন। খালি রাখলে /about পেজে অ্যালবাম লুকানো থাকবে।',
                        'Upload up to 20 photos above, add by URL, or load the demo gallery. When empty, the album stays cleanly hidden on /about.'
                      )}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                  {draft.contactAlbum.map((photo, index) => (
                    <div
                      key={photo.id}
                      className={`rounded-xl border p-3 space-y-3 transition-colors ${
                        photo.enabled
                          ? 'border-border bg-bg'
                          : 'border-border/60 bg-bg/50 opacity-75'
                      }`}
                    >
                      {/* Card Top Bar */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded bg-surface border border-border text-ink tabular-nums">
                            #{n(index + 1)}
                          </span>
                          <span className="text-[11px] font-medium text-muted">
                            {photo.enabled ? t('দৃশ্যমান', 'Visible') : t('লুকানো', 'Hidden')}
                          </span>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            title={t('বামে সরান', 'Move earlier')}
                            disabled={index === 0}
                            onClick={() =>
                              mutateDraft((prev) => ({
                                ...prev,
                                contactAlbum: moveItem(prev.contactAlbum, index, index - 1),
                              }))
                            }
                            className="w-8 h-8 rounded-[var(--radius-sm)] border border-border bg-surface hover:border-ink flex items-center justify-center text-ink disabled:opacity-35 cursor-pointer"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            title={t('ডানে সরান', 'Move later')}
                            disabled={index === draft.contactAlbum.length - 1}
                            onClick={() =>
                              mutateDraft((prev) => ({
                                ...prev,
                                contactAlbum: moveItem(prev.contactAlbum, index, index + 1),
                              }))
                            }
                            className="w-8 h-8 rounded-[var(--radius-sm)] border border-border bg-surface hover:border-ink flex items-center justify-center text-ink disabled:opacity-35 cursor-pointer"
                          >
                            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            title={photo.enabled ? t('লুকান', 'Hide') : t('দেখান', 'Show')}
                            onClick={() =>
                              mutateDraft((prev) => ({
                                ...prev,
                                contactAlbum: prev.contactAlbum.map((item, i) =>
                                  i === index ? { ...item, enabled: !item.enabled } : item
                                ),
                              }))
                            }
                            className="w-8 h-8 rounded-[var(--radius-sm)] border border-border bg-surface hover:border-ink flex items-center justify-center text-ink cursor-pointer"
                          >
                            {photo.enabled ? (
                              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : (
                              <EyeOff className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
                            )}
                          </button>
                          <button
                            type="button"
                            title={t('ছবি মুছুন', 'Remove photo')}
                            onClick={() =>
                              mutateDraft((prev) => ({
                                ...prev,
                                contactAlbum: prev.contactAlbum.filter((_, i) => i !== index),
                              }))
                            }
                            className="w-8 h-8 rounded-[var(--radius-sm)] border border-border bg-surface hover:border-danger hover:text-danger flex items-center justify-center text-muted cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      {/* Preview Image */}
                      <ImageThumb
                        src={photo.imageUrl}
                        alt={photo.labelBn || photo.labelEn || `Photo ${index + 1}`}
                        aspectClass="aspect-[4/3]"
                        bn={bn}
                      />

                      {/* Replace & Caption Fields */}
                      <div className="space-y-2">
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={photo.imageUrl}
                            onChange={(e) =>
                              mutateDraft((prev) => ({
                                ...prev,
                                contactAlbum: prev.contactAlbum.map((item, i) =>
                                  i === index ? { ...item, imageUrl: e.target.value } : item
                                ),
                              }))
                            }
                            placeholder={t('ছবির লিংক', 'Image URL')}
                            className={`${fieldClass} min-h-[36px] text-[11px]`}
                          />
                          <label className="min-h-[36px] px-2.5 rounded-[var(--radius-sm)] border border-border bg-surface hover:border-ink text-[11px] font-semibold text-ink inline-flex items-center gap-1 cursor-pointer shrink-0">
                            <Upload className="w-3 h-3" aria-hidden="true" />
                            <span>{t('বদলান', 'Replace')}</span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              className="sr-only"
                              onChange={(e) => {
                                void handleReplaceAlbumPhoto(index, e.target.files?.[0]);
                                e.target.value = '';
                              }}
                            />
                          </label>
                        </div>

                        <input
                          type="text"
                          value={photo.labelBn}
                          onChange={(e) =>
                            mutateDraft((prev) => ({
                              ...prev,
                              contactAlbum: prev.contactAlbum.map((item, i) =>
                                i === index ? { ...item, labelBn: e.target.value } : item
                              ),
                            }))
                          }
                          placeholder={t('ক্যাপশন (বাংলা)', 'Caption (Bangla)')}
                          className={`${fieldClass} min-h-[36px]`}
                        />
                        <input
                          type="text"
                          value={photo.labelEn}
                          onChange={(e) =>
                            mutateDraft((prev) => ({
                              ...prev,
                              contactAlbum: prev.contactAlbum.map((item, i) =>
                                i === index ? { ...item, labelEn: e.target.value } : item
                              ),
                            }))
                          }
                          placeholder="Caption (English)"
                          className={`${fieldClass} min-h-[36px]`}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ==========================================================
              TAB 2: HERO, CORE STORY & WAREHOUSE DETAILS
             ========================================================== */}
          {activeTab === 'story' && (
            <div className="rounded-xl border border-border bg-bg p-4 sm:p-5 space-y-4">
              <div className="border-b border-border pb-3">
                <h3 className="text-sm font-bold text-ink">
                  {t('পরিচিতি পেজের শিরোনাম ও মূল গল্প', 'About Page Header & Core Story')}
                </h3>
                <p className="text-xs text-muted mt-0.5">
                  {t(
                    'এই লেখাগুলো সরাসরি /about পেজের শীর্ষে ও মূল পরিচিতি কার্ডে প্রদর্শিত হয়। ঠিকানা ও হেল্পলাইন সময় যোগাযোগ পেজেও ব্যবহৃত হয়।',
                    'Displayed in the hero header and primary story block on /about. Warehouse address and helpline hours are also shown on /contact.'
                  )}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <label className="block space-y-1.5">
                  <span className="block text-xs font-semibold text-ink">
                    {t('পেজ টাইটেল (বাংলা) *', 'Page Title (Bangla) *')}
                  </span>
                  <input
                    type="text"
                    required
                    value={draft.aboutContactPage.titleBn}
                    onChange={(e) =>
                      mutateDraft((prev) => ({
                        ...prev,
                        aboutContactPage: { ...prev.aboutContactPage, titleBn: e.target.value },
                      }))
                    }
                    className={fieldClass}
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="block text-xs font-semibold text-ink">
                    Page Title (English) *
                  </span>
                  <input
                    type="text"
                    required
                    value={draft.aboutContactPage.titleEn}
                    onChange={(e) =>
                      mutateDraft((prev) => ({
                        ...prev,
                        aboutContactPage: { ...prev.aboutContactPage, titleEn: e.target.value },
                      }))
                    }
                    className={fieldClass}
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="block text-xs font-semibold text-ink">
                    {t('সাবটাইটেল / সংক্ষিপ্ত পরিচয় (বাংলা) *', 'Page Subtitle (Bangla) *')}
                  </span>
                  <textarea
                    rows={2}
                    required
                    value={draft.aboutContactPage.subtitleBn}
                    onChange={(e) =>
                      mutateDraft((prev) => ({
                        ...prev,
                        aboutContactPage: { ...prev.aboutContactPage, subtitleBn: e.target.value },
                      }))
                    }
                    className={textareaClass}
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="block text-xs font-semibold text-ink">
                    Page Subtitle (English) *
                  </span>
                  <textarea
                    rows={2}
                    required
                    value={draft.aboutContactPage.subtitleEn}
                    onChange={(e) =>
                      mutateDraft((prev) => ({
                        ...prev,
                        aboutContactPage: { ...prev.aboutContactPage, subtitleEn: e.target.value },
                      }))
                    }
                    className={textareaClass}
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="block text-xs font-semibold text-ink">
                    {t('গল্প ও দর্শনের শিরোনাম (বাংলা) *', 'Story Heading (Bangla) *')}
                  </span>
                  <input
                    type="text"
                    required
                    value={draft.aboutContactPage.storyTitleBn}
                    onChange={(e) =>
                      mutateDraft((prev) => ({
                        ...prev,
                        aboutContactPage: {
                          ...prev.aboutContactPage,
                          storyTitleBn: e.target.value,
                        },
                      }))
                    }
                    className={fieldClass}
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="block text-xs font-semibold text-ink">
                    Story Heading (English) *
                  </span>
                  <input
                    type="text"
                    required
                    value={draft.aboutContactPage.storyTitleEn}
                    onChange={(e) =>
                      mutateDraft((prev) => ({
                        ...prev,
                        aboutContactPage: {
                          ...prev.aboutContactPage,
                          storyTitleEn: e.target.value,
                        },
                      }))
                    }
                    className={fieldClass}
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="block text-xs font-semibold text-ink">
                    {t('মূল গল্প — প্যারাগ্রাফ ১ (বাংলা) *', 'Main Story Paragraph 1 (Bangla) *')}
                  </span>
                  <textarea
                    rows={4}
                    required
                    value={draft.aboutContactPage.storyParagraph1Bn}
                    onChange={(e) =>
                      mutateDraft((prev) => ({
                        ...prev,
                        aboutContactPage: {
                          ...prev.aboutContactPage,
                          storyParagraph1Bn: e.target.value,
                        },
                      }))
                    }
                    className={textareaClass}
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="block text-xs font-semibold text-ink">
                    Main Story Paragraph 1 (English) *
                  </span>
                  <textarea
                    rows={4}
                    required
                    value={draft.aboutContactPage.storyParagraph1En}
                    onChange={(e) =>
                      mutateDraft((prev) => ({
                        ...prev,
                        aboutContactPage: {
                          ...prev.aboutContactPage,
                          storyParagraph1En: e.target.value,
                        },
                      }))
                    }
                    className={textareaClass}
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="block text-xs font-semibold text-ink">
                    {t('মূল গল্প — প্যারাগ্রাফ ২ (বাংলা) *', 'Main Story Paragraph 2 (Bangla) *')}
                  </span>
                  <textarea
                    rows={4}
                    required
                    value={draft.aboutContactPage.storyParagraph2Bn}
                    onChange={(e) =>
                      mutateDraft((prev) => ({
                        ...prev,
                        aboutContactPage: {
                          ...prev.aboutContactPage,
                          storyParagraph2Bn: e.target.value,
                        },
                      }))
                    }
                    className={textareaClass}
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="block text-xs font-semibold text-ink">
                    Main Story Paragraph 2 (English) *
                  </span>
                  <textarea
                    rows={4}
                    required
                    value={draft.aboutContactPage.storyParagraph2En}
                    onChange={(e) =>
                      mutateDraft((prev) => ({
                        ...prev,
                        aboutContactPage: {
                          ...prev.aboutContactPage,
                          storyParagraph2En: e.target.value,
                        },
                      }))
                    }
                    className={textareaClass}
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="block text-xs font-semibold text-ink">
                    {t('সেন্ট্রাল ওয়্যারহাউস ঠিকানা (বাংলা) *', 'Central Warehouse Address (Bangla) *')}
                  </span>
                  <input
                    type="text"
                    required
                    value={draft.aboutContactPage.warehouseAddressBn}
                    onChange={(e) =>
                      mutateDraft((prev) => ({
                        ...prev,
                        aboutContactPage: {
                          ...prev.aboutContactPage,
                          warehouseAddressBn: e.target.value,
                        },
                      }))
                    }
                    className={fieldClass}
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="block text-xs font-semibold text-ink">
                    Central Warehouse Address (English) *
                  </span>
                  <input
                    type="text"
                    required
                    value={draft.aboutContactPage.warehouseAddressEn}
                    onChange={(e) =>
                      mutateDraft((prev) => ({
                        ...prev,
                        aboutContactPage: {
                          ...prev.aboutContactPage,
                          warehouseAddressEn: e.target.value,
                        },
                      }))
                    }
                    className={fieldClass}
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="block text-xs font-semibold text-ink">
                    {t('হেল্পলাইন সময় (বাংলা) *', 'Helpline Hours (Bangla) *')}
                  </span>
                  <input
                    type="text"
                    required
                    value={draft.aboutContactPage.helplineHoursBn}
                    onChange={(e) =>
                      mutateDraft((prev) => ({
                        ...prev,
                        aboutContactPage: {
                          ...prev.aboutContactPage,
                          helplineHoursBn: e.target.value,
                        },
                      }))
                    }
                    className={fieldClass}
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="block text-xs font-semibold text-ink">
                    Helpline Hours (English) *
                  </span>
                  <input
                    type="text"
                    required
                    value={draft.aboutContactPage.helplineHoursEn}
                    onChange={(e) =>
                      mutateDraft((prev) => ({
                        ...prev,
                        aboutContactPage: {
                          ...prev.aboutContactPage,
                          helplineHoursEn: e.target.value,
                        },
                      }))
                    }
                    className={fieldClass}
                  />
                </label>
              </div>
            </div>
          )}

          {/* ==========================================================
              TAB 3: HISTORY & STORY CHAPTERS (MAX 20)
             ========================================================== */}
          {activeTab === 'chapters' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-border bg-bg p-4">
                <div>
                  <h3 className="text-sm font-bold text-ink">
                    {t('ওয়েবসাইটের ইতিহাস ও গল্পের অধ্যায়', 'Brand History & Story Chapters')}
                  </h3>
                  <p className="text-xs text-muted mt-0.5">
                    {t(
                      `প্রতিষ্ঠার সাল, কাজের ধাপ, মান যাচাই প্রক্রিয়া বা বিশেষ মাইলফলক সাজিয়ে রাখুন (সর্বোচ্চ ${n(MAX_ABOUT_STORY_SECTIONS)}টি অধ্যায়)।`,
                      `Organize founding milestones, craft journey, QC workflow, and heritage chapters (up to ${MAX_ABOUT_STORY_SECTIONS} chapters).`
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={draft.aboutStorySections.length >= MAX_ABOUT_STORY_SECTIONS}
                  onClick={() =>
                    mutateDraft((prev) => ({
                      ...prev,
                      aboutStorySections: [
                        ...prev.aboutStorySections,
                        {
                          id: `story-${crypto.randomUUID().slice(0, 8)}`,
                          yearOrTagBn: '',
                          yearOrTagEn: '',
                          titleBn: '',
                          titleEn: '',
                          contentBn: '',
                          contentEn: '',
                          imageUrl: '',
                          enabled: true,
                        },
                      ],
                    }))
                  }
                  className="min-h-[40px] px-4 py-2 rounded-[var(--radius-sm)] bg-ink text-bg text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer hover:opacity-90 disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('নতুন অধ্যায় যোগ করুন', 'Add Chapter')}</span>
                </button>
              </div>

              {draft.aboutStorySections.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-bg p-8 text-center space-y-2">
                  <BookOpen className="w-7 h-7 text-muted mx-auto" aria-hidden="true" />
                  <p className="text-sm font-semibold text-ink">
                    {t('এখনো কোনো ইতিহাসের অধ্যায় যোগ করা হয়নি', 'No history chapters yet')}
                  </p>
                  <p className="text-xs text-muted">
                    {t(
                      'উপরের "নতুন অধ্যায় যোগ করুন" বা "ডেমো সাজিয়ে নিন" বাটনে ক্লিক করে শুরু করুন।',
                      'Click "Add Chapter" or "Load Demo Content" above to get started.'
                    )}
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {draft.aboutStorySections.map((chapter, index) => (
                    <div
                      key={chapter.id}
                      className={`rounded-xl border p-4 space-y-4 ${
                        chapter.enabled ? 'border-border bg-bg' : 'border-border/60 bg-bg/50 opacity-75'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-surface border border-border text-ink tabular-nums">
                            {t(`অধ্যায় ${n(index + 1)}`, `Chapter ${index + 1}`)}
                          </span>
                          <span className="text-xs font-semibold text-ink truncate max-w-[260px]">
                            {(bn ? chapter.titleBn : chapter.titleEn) ||
                              chapter.titleBn ||
                              chapter.titleEn ||
                              t('শিরোনামহীন অধ্যায়', 'Untitled chapter')}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={index === 0}
                            onClick={() =>
                              mutateDraft((prev) => ({
                                ...prev,
                                aboutStorySections: moveItem(
                                  prev.aboutStorySections,
                                  index,
                                  index - 1
                                ),
                              }))
                            }
                            className="w-8 h-8 rounded-[var(--radius-sm)] border border-border bg-surface hover:border-ink flex items-center justify-center text-ink disabled:opacity-35 cursor-pointer"
                            title={t('উপরে নিন', 'Move up')}
                          >
                            <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={index === draft.aboutStorySections.length - 1}
                            onClick={() =>
                              mutateDraft((prev) => ({
                                ...prev,
                                aboutStorySections: moveItem(
                                  prev.aboutStorySections,
                                  index,
                                  index + 1
                                ),
                              }))
                            }
                            className="w-8 h-8 rounded-[var(--radius-sm)] border border-border bg-surface hover:border-ink flex items-center justify-center text-ink disabled:opacity-35 cursor-pointer"
                            title={t('নিচে নিন', 'Move down')}
                          >
                            <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              mutateDraft((prev) => ({
                                ...prev,
                                aboutStorySections: prev.aboutStorySections.map((item, i) =>
                                  i === index ? { ...item, enabled: !item.enabled } : item
                                ),
                              }))
                            }
                            className="min-h-[32px] px-2.5 rounded-[var(--radius-sm)] border border-border bg-surface hover:border-ink text-[11px] font-medium text-ink inline-flex items-center gap-1 cursor-pointer"
                          >
                            {chapter.enabled ? (
                              <>
                                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{t('চালু', 'Visible')}</span>
                              </>
                            ) : (
                              <>
                                <EyeOff className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
                                <span>{t('লুকানো', 'Hidden')}</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              mutateDraft((prev) => ({
                                ...prev,
                                aboutStorySections: prev.aboutStorySections.filter(
                                  (_, i) => i !== index
                                ),
                              }))
                            }
                            className="w-8 h-8 rounded-[var(--radius-sm)] border border-border bg-surface hover:border-danger hover:text-danger flex items-center justify-center text-muted cursor-pointer"
                            title={t('অধ্যায় মুছুন', 'Delete chapter')}
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                        <div className="lg:col-span-8 space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <label className="block space-y-1">
                              <span className="block text-[11px] font-semibold text-muted">
                                {t('সাল বা ধাপ ট্যাগ (বাংলা)', 'Year / Milestone Tag (Bangla)')}
                              </span>
                              <input
                                type="text"
                                value={chapter.yearOrTagBn ?? ''}
                                onChange={(e) =>
                                  mutateDraft((prev) => ({
                                    ...prev,
                                    aboutStorySections: prev.aboutStorySections.map((item, i) =>
                                      i === index ? { ...item, yearOrTagBn: e.target.value } : item
                                    ),
                                  }))
                                }
                                placeholder="যেমন: ২০২১ — যাত্রার সূচনা"
                                className={fieldClass}
                              />
                            </label>
                            <label className="block space-y-1">
                              <span className="block text-[11px] font-semibold text-muted">
                                Year / Milestone Tag (English)
                              </span>
                              <input
                                type="text"
                                value={chapter.yearOrTagEn ?? ''}
                                onChange={(e) =>
                                  mutateDraft((prev) => ({
                                    ...prev,
                                    aboutStorySections: prev.aboutStorySections.map((item, i) =>
                                      i === index ? { ...item, yearOrTagEn: e.target.value } : item
                                    ),
                                  }))
                                }
                                placeholder="e.g. 2021 — The Beginning"
                                className={fieldClass}
                              />
                            </label>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <label className="block space-y-1">
                              <span className="block text-[11px] font-semibold text-ink">
                                {t('অধ্যায়ের শিরোনাম (বাংলা)', 'Chapter Title (Bangla)')}
                              </span>
                              <input
                                type="text"
                                value={chapter.titleBn}
                                onChange={(e) =>
                                  mutateDraft((prev) => ({
                                    ...prev,
                                    aboutStorySections: prev.aboutStorySections.map((item, i) =>
                                      i === index ? { ...item, titleBn: e.target.value } : item
                                    ),
                                  }))
                                }
                                className={fieldClass}
                              />
                            </label>
                            <label className="block space-y-1">
                              <span className="block text-[11px] font-semibold text-ink">
                                Chapter Title (English)
                              </span>
                              <input
                                type="text"
                                value={chapter.titleEn}
                                onChange={(e) =>
                                  mutateDraft((prev) => ({
                                    ...prev,
                                    aboutStorySections: prev.aboutStorySections.map((item, i) =>
                                      i === index ? { ...item, titleEn: e.target.value } : item
                                    ),
                                  }))
                                }
                                className={fieldClass}
                              />
                            </label>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <label className="block space-y-1">
                              <span className="block text-[11px] font-semibold text-ink">
                                {t('বিস্তারিত বিবরণ (বাংলা)', 'Story Content (Bangla)')}
                              </span>
                              <textarea
                                rows={4}
                                value={chapter.contentBn}
                                onChange={(e) =>
                                  mutateDraft((prev) => ({
                                    ...prev,
                                    aboutStorySections: prev.aboutStorySections.map((item, i) =>
                                      i === index ? { ...item, contentBn: e.target.value } : item
                                    ),
                                  }))
                                }
                                className={textareaClass}
                              />
                            </label>
                            <label className="block space-y-1">
                              <span className="block text-[11px] font-semibold text-ink">
                                Story Content (English)
                              </span>
                              <textarea
                                rows={4}
                                value={chapter.contentEn}
                                onChange={(e) =>
                                  mutateDraft((prev) => ({
                                    ...prev,
                                    aboutStorySections: prev.aboutStorySections.map((item, i) =>
                                      i === index ? { ...item, contentEn: e.target.value } : item
                                    ),
                                  }))
                                }
                                className={textareaClass}
                              />
                            </label>
                          </div>
                        </div>

                        {/* Optional Chapter Photo */}
                        <div className="lg:col-span-4 space-y-2.5">
                          <p className="block text-[11px] font-semibold text-muted">
                            {t('অধ্যায়ের ছবি (ঐচ্ছিক)', 'Chapter Photo (Optional)')}
                          </p>
                          <ImageThumb
                            src={chapter.imageUrl ?? ''}
                            alt={chapter.titleBn || chapter.titleEn || `Chapter ${index + 1}`}
                            aspectClass="aspect-[4/3]"
                            bn={bn}
                          />
                          <div className="flex items-center gap-2">
                            <label className="flex-1 min-h-[36px] px-3 rounded-[var(--radius-sm)] border border-border bg-surface hover:border-ink text-xs font-semibold text-ink inline-flex items-center justify-center gap-1.5 cursor-pointer">
                              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{t('ছবি আপলোড', 'Upload')}</span>
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                className="sr-only"
                                onChange={(e) => {
                                  void handleStoryPhotoUpload(index, e.target.files?.[0]);
                                  e.target.value = '';
                                }}
                              />
                            </label>
                            {chapter.imageUrl && (
                              <button
                                type="button"
                                onClick={() =>
                                  mutateDraft((prev) => ({
                                    ...prev,
                                    aboutStorySections: prev.aboutStorySections.map((item, i) =>
                                      i === index ? { ...item, imageUrl: '' } : item
                                    ),
                                  }))
                                }
                                className="min-h-[36px] px-2.5 rounded-[var(--radius-sm)] border border-border bg-surface hover:border-danger hover:text-danger text-xs text-muted cursor-pointer"
                              >
                                {t('সরান', 'Clear')}
                              </button>
                            )}
                          </div>
                          <input
                            type="text"
                            value={chapter.imageUrl ?? ''}
                            onChange={(e) =>
                              mutateDraft((prev) => ({
                                ...prev,
                                aboutStorySections: prev.aboutStorySections.map((item, i) =>
                                  i === index ? { ...item, imageUrl: e.target.value } : item
                                ),
                              }))
                            }
                            placeholder={t('অথবা ছবির লিংক পেস্ট করুন', 'Or paste image URL')}
                            className={`${fieldClass} min-h-[36px] text-[11px]`}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ==========================================================
              TAB 4: FEATURED VENDORS & ARTISANS (MAX 30)
             ========================================================== */}
          {activeTab === 'vendors' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-border bg-bg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-ink">
                    {t('ভেন্ডর, কারিগর ও পার্টনার পরিচিতি', 'Featured Vendors & Artisans')}
                  </h3>
                  <p className="text-xs text-muted mt-0.5">
                    {t(
                      `আপনার তাঁতি, চাষী, হস্তশিল্পী ও সরবরাহকারীদের গল্প, ছবি ও অঞ্চল সাজিয়ে রাখুন (সর্বোচ্চ ${n(MAX_ABOUT_VENDORS)}জন)।`,
                      `Showcase partner weavers, growers, and artisan collectives with portraits, locations, and specialties (up to ${MAX_ABOUT_VENDORS}).`
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {platformVendors.length > 0 && (
                    <div className="flex items-center gap-1.5">
                      <select
                        value={selectedImportVendorId}
                        onChange={(e) => setSelectedImportVendorId(e.target.value)}
                        aria-label={t('প্ল্যাটফর্ম ভেন্ডর নির্বাচন', 'Select platform vendor')}
                        className="min-h-[40px] max-w-[210px] rounded-[var(--radius-sm)] border border-border bg-surface px-2.5 text-xs text-ink"
                      >
                        <option value="">
                          {t('নিবন্ধিত ভেন্ডর বাছুন…', 'Import existing vendor…')}
                        </option>
                        {platformVendors.map((v) => (
                          <option key={v.vendorId} value={v.vendorId}>
                            {bn ? v.businessNameBn || v.businessNameEn : v.businessNameEn || v.businessNameBn}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={
                          !selectedImportVendorId ||
                          draft.contactVendors.length >= MAX_ABOUT_VENDORS
                        }
                        onClick={handleImportPlatformVendor}
                        className="min-h-[40px] px-3 rounded-[var(--radius-sm)] border border-border bg-surface hover:border-ink text-xs font-semibold text-ink inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Store className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t('ইমপোর্ট', 'Import')}</span>
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={draft.contactVendors.length >= MAX_ABOUT_VENDORS}
                    onClick={() =>
                      mutateDraft((prev) => ({
                        ...prev,
                        contactVendors: [
                          ...prev.contactVendors,
                          {
                            id: `vendor-${crypto.randomUUID().slice(0, 8)}`,
                            nameBn: '',
                            nameEn: '',
                            titleBn: '',
                            titleEn: '',
                            locationBn: '',
                            locationEn: '',
                            specialtyBn: '',
                            specialtyEn: '',
                            descriptionBn: '',
                            descriptionEn: '',
                            imageUrl: '',
                            enabled: true,
                          },
                        ],
                      }))
                    }
                    className="min-h-[40px] px-4 py-2 rounded-[var(--radius-sm)] bg-ink text-bg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90 disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('নতুন ভেন্ডর যোগ করুন', 'Add Vendor')}</span>
                  </button>
                </div>
              </div>

              {draft.contactVendors.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-bg p-8 text-center space-y-2">
                  <Users className="w-7 h-7 text-muted mx-auto" aria-hidden="true" />
                  <p className="text-sm font-semibold text-ink">
                    {t('এখনো কোনো ভেন্ডর প্রোফাইল যুক্ত হয়নি', 'No featured vendors yet')}
                  </p>
                  <p className="text-xs text-muted">
                    {t(
                      'উপরের বাটন থেকে নতুন কারিগর/ভেন্ডর যোগ করুন অথবা "ডেমো সাজিয়ে নিন" ব্যবহার করুন।',
                      'Add a vendor above, import a registered partner, or load the demo content.'
                    )}
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {draft.contactVendors.map((vendor, index) => (
                    <div
                      key={vendor.id}
                      className={`rounded-xl border p-4 space-y-4 ${
                        vendor.enabled ? 'border-border bg-bg' : 'border-border/60 bg-bg/50 opacity-75'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-surface border border-border text-ink tabular-nums">
                            #{n(index + 1)}
                          </span>
                          <span className="text-xs font-semibold text-ink">
                            {(bn ? vendor.nameBn : vendor.nameEn) ||
                              vendor.nameBn ||
                              vendor.nameEn ||
                              t('নতুন ভেন্ডর / কারিগর', 'New Vendor / Artisan')}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={index === 0}
                            onClick={() =>
                              mutateDraft((prev) => ({
                                ...prev,
                                contactVendors: moveItem(prev.contactVendors, index, index - 1),
                              }))
                            }
                            className="w-8 h-8 rounded-[var(--radius-sm)] border border-border bg-surface hover:border-ink flex items-center justify-center text-ink disabled:opacity-35 cursor-pointer"
                            title={t('উপরে নিন', 'Move up')}
                          >
                            <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={index === draft.contactVendors.length - 1}
                            onClick={() =>
                              mutateDraft((prev) => ({
                                ...prev,
                                contactVendors: moveItem(prev.contactVendors, index, index + 1),
                              }))
                            }
                            className="w-8 h-8 rounded-[var(--radius-sm)] border border-border bg-surface hover:border-ink flex items-center justify-center text-ink disabled:opacity-35 cursor-pointer"
                            title={t('নিচে নিন', 'Move down')}
                          >
                            <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              mutateDraft((prev) => ({
                                ...prev,
                                contactVendors: prev.contactVendors.map((item, i) =>
                                  i === index ? { ...item, enabled: !item.enabled } : item
                                ),
                              }))
                            }
                            className="min-h-[32px] px-2.5 rounded-[var(--radius-sm)] border border-border bg-surface hover:border-ink text-[11px] font-medium text-ink inline-flex items-center gap-1 cursor-pointer"
                          >
                            {vendor.enabled ? (
                              <>
                                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{t('চালু', 'Visible')}</span>
                              </>
                            ) : (
                              <>
                                <EyeOff className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
                                <span>{t('লুকানো', 'Hidden')}</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              mutateDraft((prev) => ({
                                ...prev,
                                contactVendors: prev.contactVendors.filter((_, i) => i !== index),
                              }))
                            }
                            className="w-8 h-8 rounded-[var(--radius-sm)] border border-border bg-surface hover:border-danger hover:text-danger flex items-center justify-center text-muted cursor-pointer"
                            title={t('ভেন্ডর মুছুন', 'Remove vendor')}
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                        {/* Portrait Column */}
                        <div className="lg:col-span-3 space-y-2.5">
                          <ImageThumb
                            src={vendor.imageUrl}
                            alt={vendor.nameBn || vendor.nameEn || `Vendor ${index + 1}`}
                            aspectClass="aspect-square"
                            bn={bn}
                          />
                          <div className="flex items-center gap-2">
                            <label className="flex-1 min-h-[36px] px-3 rounded-[var(--radius-sm)] border border-border bg-surface hover:border-ink text-xs font-semibold text-ink inline-flex items-center justify-center gap-1.5 cursor-pointer">
                              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{t('ছবি আপলোড', 'Upload')}</span>
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                className="sr-only"
                                onChange={(e) => {
                                  void handleVendorPhotoUpload(index, e.target.files?.[0]);
                                  e.target.value = '';
                                }}
                              />
                            </label>
                            {vendor.imageUrl && (
                              <button
                                type="button"
                                onClick={() =>
                                  mutateDraft((prev) => ({
                                    ...prev,
                                    contactVendors: prev.contactVendors.map((item, i) =>
                                      i === index ? { ...item, imageUrl: '' } : item
                                    ),
                                  }))
                                }
                                className="min-h-[36px] px-2.5 rounded-[var(--radius-sm)] border border-border bg-surface hover:border-danger hover:text-danger text-xs text-muted cursor-pointer"
                              >
                                {t('সরান', 'Clear')}
                              </button>
                            )}
                          </div>
                          <input
                            type="text"
                            value={vendor.imageUrl}
                            onChange={(e) =>
                              mutateDraft((prev) => ({
                                ...prev,
                                contactVendors: prev.contactVendors.map((item, i) =>
                                  i === index ? { ...item, imageUrl: e.target.value } : item
                                ),
                              }))
                            }
                            placeholder={t('ছবির লিংক', 'Photo URL')}
                            className={`${fieldClass} min-h-[36px] text-[11px]`}
                          />
                        </div>

                        {/* Details Column */}
                        <div className="lg:col-span-9 space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <label className="block space-y-1">
                              <span className="block text-[11px] font-semibold text-ink">
                                {t('ভেন্ডর / কারিগরের নাম (বাংলা)', 'Vendor Name (Bangla)')}
                              </span>
                              <input
                                type="text"
                                value={vendor.nameBn}
                                onChange={(e) =>
                                  mutateDraft((prev) => ({
                                    ...prev,
                                    contactVendors: prev.contactVendors.map((item, i) =>
                                      i === index ? { ...item, nameBn: e.target.value } : item
                                    ),
                                  }))
                                }
                                className={fieldClass}
                              />
                            </label>
                            <label className="block space-y-1">
                              <span className="block text-[11px] font-semibold text-ink">
                                Vendor Name (English)
                              </span>
                              <input
                                type="text"
                                value={vendor.nameEn}
                                onChange={(e) =>
                                  mutateDraft((prev) => ({
                                    ...prev,
                                    contactVendors: prev.contactVendors.map((item, i) =>
                                      i === index ? { ...item, nameEn: e.target.value } : item
                                    ),
                                  }))
                                }
                                className={fieldClass}
                              />
                            </label>

                            <label className="block space-y-1">
                              <span className="block text-[11px] font-semibold text-muted">
                                {t('পদবি / ভূমিকা (বাংলা)', 'Role / Title (Bangla)')}
                              </span>
                              <input
                                type="text"
                                value={vendor.titleBn}
                                onChange={(e) =>
                                  mutateDraft((prev) => ({
                                    ...prev,
                                    contactVendors: prev.contactVendors.map((item, i) =>
                                      i === index ? { ...item, titleBn: e.target.value } : item
                                    ),
                                  }))
                                }
                                placeholder="যেমন: মাস্টার জামদানি কারিগর"
                                className={fieldClass}
                              />
                            </label>
                            <label className="block space-y-1">
                              <span className="block text-[11px] font-semibold text-muted">
                                Role / Title (English)
                              </span>
                              <input
                                type="text"
                                value={vendor.titleEn}
                                onChange={(e) =>
                                  mutateDraft((prev) => ({
                                    ...prev,
                                    contactVendors: prev.contactVendors.map((item, i) =>
                                      i === index ? { ...item, titleEn: e.target.value } : item
                                    ),
                                  }))
                                }
                                placeholder="e.g. Master Jamdani Weaver"
                                className={fieldClass}
                              />
                            </label>

                            <label className="block space-y-1">
                              <span className="block text-[11px] font-semibold text-muted">
                                {t('অঞ্চল / জেলা (বাংলা)', 'Region / Location (Bangla)')}
                              </span>
                              <input
                                type="text"
                                value={vendor.locationBn ?? ''}
                                onChange={(e) =>
                                  mutateDraft((prev) => ({
                                    ...prev,
                                    contactVendors: prev.contactVendors.map((item, i) =>
                                      i === index ? { ...item, locationBn: e.target.value } : item
                                    ),
                                  }))
                                }
                                placeholder="যেমন: রূপগঞ্জ, নারায়ণগঞ্জ"
                                className={fieldClass}
                              />
                            </label>
                            <label className="block space-y-1">
                              <span className="block text-[11px] font-semibold text-muted">
                                Region / Location (English)
                              </span>
                              <input
                                type="text"
                                value={vendor.locationEn ?? ''}
                                onChange={(e) =>
                                  mutateDraft((prev) => ({
                                    ...prev,
                                    contactVendors: prev.contactVendors.map((item, i) =>
                                      i === index ? { ...item, locationEn: e.target.value } : item
                                    ),
                                  }))
                                }
                                placeholder="e.g. Rupganj, Narayanganj"
                                className={fieldClass}
                              />
                            </label>

                            <label className="block space-y-1">
                              <span className="block text-[11px] font-semibold text-muted">
                                {t('বিশেষত্ব / প্রধান পণ্য (বাংলা)', 'Specialty / Craft (Bangla)')}
                              </span>
                              <input
                                type="text"
                                value={vendor.specialtyBn ?? ''}
                                onChange={(e) =>
                                  mutateDraft((prev) => ({
                                    ...prev,
                                    contactVendors: prev.contactVendors.map((item, i) =>
                                      i === index ? { ...item, specialtyBn: e.target.value } : item
                                    ),
                                  }))
                                }
                                placeholder="যেমন: হাতে বোনা ঢাকাই জামদানি"
                                className={fieldClass}
                              />
                            </label>
                            <label className="block space-y-1">
                              <span className="block text-[11px] font-semibold text-muted">
                                Specialty / Craft (English)
                              </span>
                              <input
                                type="text"
                                value={vendor.specialtyEn ?? ''}
                                onChange={(e) =>
                                  mutateDraft((prev) => ({
                                    ...prev,
                                    contactVendors: prev.contactVendors.map((item, i) =>
                                      i === index ? { ...item, specialtyEn: e.target.value } : item
                                    ),
                                  }))
                                }
                                placeholder="e.g. Handwoven Dhakai Jamdani"
                                className={fieldClass}
                              />
                            </label>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <label className="block space-y-1">
                              <span className="block text-[11px] font-semibold text-ink">
                                {t('সংক্ষিপ্ত পরিচিতি ও গল্প (বাংলা)', 'Short Bio (Bangla)')}
                              </span>
                              <textarea
                                rows={3}
                                value={vendor.descriptionBn}
                                onChange={(e) =>
                                  mutateDraft((prev) => ({
                                    ...prev,
                                    contactVendors: prev.contactVendors.map((item, i) =>
                                      i === index
                                        ? { ...item, descriptionBn: e.target.value }
                                        : item
                                    ),
                                  }))
                                }
                                className={textareaClass}
                              />
                            </label>
                            <label className="block space-y-1">
                              <span className="block text-[11px] font-semibold text-ink">
                                Short Bio (English)
                              </span>
                              <textarea
                                rows={3}
                                value={vendor.descriptionEn}
                                onChange={(e) =>
                                  mutateDraft((prev) => ({
                                    ...prev,
                                    contactVendors: prev.contactVendors.map((item, i) =>
                                      i === index
                                        ? { ...item, descriptionEn: e.target.value }
                                        : item
                                    ),
                                  }))
                                }
                                className={textareaClass}
                              />
                            </label>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </fieldset>

        {/* Sticky Save & Publish Footer */}
        <div className="sticky bottom-16 md:bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-bg p-3.5 shadow-sm">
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
                {saving
                  ? t('সংরক্ষণ হচ্ছে…', 'Saving…')
                  : t('সব পরিবর্তন সেভ ও প্রকাশ করুন', 'Save & Publish About Page')}
              </span>
            </button>

            <button
              type="button"
              disabled={busy || !dirty}
              onClick={() => {
                setDraft(buildInitialDraft(siteSettings));
                setDirty(false);
                setFeedback(null);
              }}
              className="min-h-[44px] px-3.5 py-2 rounded-[var(--radius-sm)] border border-border bg-surface text-ink hover:border-ink text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('পরিবর্তন বাতিল', 'Discard')}</span>
            </button>
          </div>

          <div className="text-[11px] text-muted flex items-center gap-2">
            <span>
              {t(
                `ছবি: ${n(draft.contactAlbum.length)}/${n(MAX_ABOUT_ALBUM_PHOTOS)} · অধ্যায়: ${n(draft.aboutStorySections.length)} · ভেন্ডর: ${n(draft.contactVendors.length)}`,
                `Photos: ${draft.contactAlbum.length}/${MAX_ABOUT_ALBUM_PHOTOS} · Chapters: ${draft.aboutStorySections.length} · Vendors: ${draft.contactVendors.length}`
              )}
            </span>
          </div>
        </div>
      </form>
    </section>
  );
}
