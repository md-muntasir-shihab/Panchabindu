'use client';

import * as React from 'react';
import {
  CheckCircle2,
  FileText,
  Monitor,
  MoreVertical,
  Share,
  ShieldCheck,
  Smartphone,
  Truck,
  X,
} from 'lucide-react';
import type { PublicSafeSiteSettingsDTO } from '@/lib/db/repository';
import { getStorefrontConfig } from '@/lib/storefront/storefront-config';
import {
  getInstallPlatform,
  isInstalledApp,
  subscribeInstallPrompt,
  type InstallPlatform,
} from '@/lib/pwa/install';

type GuideTab = 'android' | 'ios' | 'desktop';

function platformToGuideTab(platform: InstallPlatform): GuideTab {
  if (platform === 'ios') return 'ios';
  if (platform === 'android') return 'android';
  return 'desktop';
}

export function AppInstallPrompt({
  locale,
  siteSettings,
  afterOrder = false,
  orderNo,
  onClose,
}: {
  locale: 'bn' | 'en';
  siteSettings?: PublicSafeSiteSettingsDTO;
  afterOrder?: boolean;
  orderNo?: string;
  onClose?: () => void;
}) {
  const [mounted, setMounted] = React.useState(false);
  const [installed, setInstalled] = React.useState(false);
  const [dismissed, setDismissed] = React.useState(false);
  const [guideTab, setGuideTab] = React.useState<GuideTab>('android');
  const [logoFailed, setLogoFailed] = React.useState(false);

  const config = React.useMemo(
    () => (siteSettings ? getStorefrontConfig(siteSettings) : null),
    [siteSettings],
  );
  const logoSrc = ((config?.logoUrl || config?.faviconUrl || '').trim()) || '/favicon-192x192.png';

  React.useEffect(() => {
    setLogoFailed(false);
  }, [logoSrc]);

  React.useEffect(() => {
    setMounted(true);
    const sync = () => setInstalled(isInstalledApp());
    sync();
    const unsubscribe = subscribeInstallPrompt(sync);
    setGuideTab(platformToGuideTab(getInstallPlatform(navigator.userAgent, navigator.maxTouchPoints)));
    return unsubscribe;
  }, []);

  const visible = mounted && afterOrder && !installed && !dismissed;

  const dismiss = React.useCallback(() => {
    setDismissed(true);
    onClose?.();
  }, [onClose]);

  React.useEffect(() => {
    if (!visible) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismiss();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dismiss, visible]);

  if (!visible) return null;

  const bn = locale === 'bn';
  const brandName = siteSettings
    ? bn
      ? siteSettings.brandNameBn
      : siteSettings.brandNameEn
    : bn
      ? 'পঞ্চবিন্দু'
      : 'Panchabindu';

  const benefits = bn
    ? [
        {
          icon: Truck,
          title: 'এক ট্যাপে অর্ডার ও ডেলিভারি ট্র্যাকিং',
          desc: 'অর্ডারের বর্তমান অবস্থা ও কুরিয়ার আপডেট সাথে সাথে দেখতে পারবেন।',
        },
        {
          icon: FileText,
          title: 'সহজ ইনভয়েস ও দ্রুত রিঅর্ডার',
          desc: 'ব্রাউজারে বারবার লিংক খোঁজা ছাড়াই আগের অর্ডার ও ইনভয়েস হাতের নাগালে পাবেন।',
        },
        {
          icon: Smartphone,
          title: 'হোম স্ক্রিন থেকে সরাসরি ওপেন',
          desc: 'সাধারণ অ্যাপের মতো ফুল-স্ক্রিন এক্সপেরিয়েন্স ও দ্রুত পেজ লোডিং পাবেন।',
        },
        {
          icon: ShieldCheck,
          title: 'হালকা ও নিরাপদ ব্যবহার',
          desc: 'ফোনের মেমোরি নষ্ট করে না এবং অতিরিক্ত কোনো অ্যাপ স্টোর ডাউনলোড লাগে না।',
        },
      ]
    : [
        {
          icon: Truck,
          title: 'One-tap order & delivery tracking',
          desc: 'Check live order progress and courier updates without searching for links.',
        },
        {
          icon: FileText,
          title: 'Instant invoices & fast reordering',
          desc: 'Keep your order history, official customer invoice, and saved favorites ready.',
        },
        {
          icon: Smartphone,
          title: 'Direct home-screen launch',
          desc: 'Opens in clean full-screen view with faster page transitions.',
        },
        {
          icon: ShieldCheck,
          title: 'Lightweight & private',
          desc: 'Uses minimal storage and needs no separate app-store download.',
        },
      ];

  const stepsByTab: Record<GuideTab, string[]> = bn
    ? {
        android: [
          'উপরে ব্রাউজারের Install নোটিফিকেশন বারে ট্যাপ করুন অথবা স্ক্রিনের উপরে ডানদিকের ৩-ডট মেনু (⋮) খুলুন।',
          'তালিকা থেকে "Install app" অথবা "Add to Home screen" অপশনটি বেছে নিন।',
          '"Install" কনফার্ম করলেই ফোনের হোম স্ক্রিনে অ্যাপ আইকন যুক্ত হয়ে যাবে।',
        ],
        ios: [
          'Safari ব্রাউজারের নিচে (বা উপরে) থাকা Share আইকনটিতে ট্যাপ করুন।',
          'নিচে স্ক্রল করে "Add to Home Screen" অপশনটি নির্বাচন করুন।',
          'উপরে ডানদিকে থাকা "Add" বাটনে ট্যাপ করলেই হোম স্ক্রিনে অ্যাপ যুক্ত হবে।',
        ],
        desktop: [
          'Chrome বা Edge ব্রাউজারের ঠিকানা বারের ডানদিকের Install আইকন অথবা মেনু (⋮)-তে ক্লিক করুন।',
          `"Install ${brandName}" বা "Apps > Install this site as an app" সিলেক্ট করে কনফার্ম করুন।`,
        ],
      }
    : {
        android: [
          'Tap the top browser Install notification banner, or open the three-dot menu (⋮) in Chrome.',
          'Select "Install app" or "Add to Home screen" from the menu.',
          'Tap "Install" to place the app shortcut right on your home screen.',
        ],
        ios: [
          'In Safari, tap the Share button in the toolbar.',
          'Scroll down and select "Add to Home Screen".',
          'Tap "Add" in the top corner to save it to your home screen.',
        ],
        desktop: [
          'Click the Install icon in the address bar or open the browser menu (⋮) in Chrome or Edge.',
          `Choose "Install ${brandName}" and confirm to pin it as a desktop app.`,
        ],
      };

  const activeSteps = stepsByTab[guideTab];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={bn ? 'অ্যাপ ব্যবহারের সুবিধা ও সেটআপ গাইড' : 'App benefits and setup guide'}
      className="fixed inset-0 z-[80] flex items-center justify-center p-3.5 sm:p-4"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label={bn ? 'বন্ধ করুন' : 'Close'}
        onClick={dismiss}
        className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
      />

      <div className="relative z-10 w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl border border-[var(--store-border)] bg-white p-5 sm:p-6 text-ink shadow-2xl">
        <button
          type="button"
          onClick={dismiss}
          aria-label={bn ? 'বন্ধ করুন' : 'Close'}
          className="absolute right-3 top-3 inline-flex h-10 w-10 items-center justify-center rounded-xl text-muted hover:bg-black/5 hover:text-ink cursor-pointer transition-colors"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>

        {/* Order confirmation & Brand Header */}
        <div className="flex items-start gap-3.5 pr-10">
          <div className="flex h-12 w-12 sm:h-14 sm:w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--store-border)] bg-[var(--store-surface)] p-1.5">
            <img
              src={logoFailed ? '/favicon-192x192.png' : logoSrc}
              onError={() => setLogoFailed(true)}
              referrerPolicy="no-referrer"
              width={48}
              height={48}
              alt={brandName}
              className="h-full w-full object-contain"
            />
          </div>

          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
              <span>
                {bn
                  ? orderNo
                    ? `অর্ডার #${orderNo} সম্পন্ন হয়েছে`
                    : 'অর্ডার সম্পন্ন হয়েছে'
                  : orderNo
                    ? `Order #${orderNo} placed`
                    : 'Order placed'}
              </span>
            </div>

            <h2 className="font-display text-lg sm:text-xl font-bold leading-snug text-ink">
              {bn
                ? `${brandName} অ্যাপ ফোনে রাখলে যেসব সুবিধা পাবেন`
                : `Benefits of keeping the ${brandName} app`}
            </h2>

            <p className="text-xs sm:text-sm leading-relaxed text-muted">
              {bn
                ? 'অর্ডার ট্র্যাক করা ও পরবর্তীতে সহজে কেনাকাটার জন্য ব্রাউজার থেকেই এটি হোম স্ক্রিনে রাখতে পারেন।'
                : 'Keep the storefront on your home screen for effortless order tracking and faster future orders.'}
            </p>
          </div>
        </div>

        {/* Benefits List */}
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {benefits.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="flex items-start gap-2.5 rounded-xl border border-[var(--store-border)] bg-[var(--store-surface,#faf8f5)] p-3"
              >
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white border border-[var(--store-border)] text-[var(--store-accent)]">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold leading-snug text-ink">{item.title}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{item.desc}</p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Step-by-Step Installation Process (No Install Button) */}
        <div className="mt-4 rounded-xl border border-[var(--store-border)] bg-[var(--store-surface,#faf8f5)] p-3.5 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--store-border)]">
            <p className="text-xs font-bold uppercase tracking-wider text-ink">
              {bn ? 'কীভাবে অ্যাপ যুক্ত করবেন (প্রক্রিয়া)' : 'How to add the app (Steps)'}
            </p>
            <div className="inline-flex rounded-lg border border-[var(--store-border)] bg-white p-0.5 text-[11px] font-medium">
              <button
                type="button"
                onClick={() => setGuideTab('android')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 transition-colors cursor-pointer ${
                  guideTab === 'android'
                    ? 'bg-[var(--store-accent)] text-white'
                    : 'text-muted hover:text-ink'
                }`}
              >
                <MoreVertical className="h-3 w-3" aria-hidden="true" />
                <span>Android</span>
              </button>
              <button
                type="button"
                onClick={() => setGuideTab('ios')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 transition-colors cursor-pointer ${
                  guideTab === 'ios'
                    ? 'bg-[var(--store-accent)] text-white'
                    : 'text-muted hover:text-ink'
                }`}
              >
                <Share className="h-3 w-3" aria-hidden="true" />
                <span>iPhone</span>
              </button>
              <button
                type="button"
                onClick={() => setGuideTab('desktop')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 transition-colors cursor-pointer ${
                  guideTab === 'desktop'
                    ? 'bg-[var(--store-accent)] text-white'
                    : 'text-muted hover:text-ink'
                }`}
              >
                <Monitor className="h-3 w-3" aria-hidden="true" />
                <span>Desktop</span>
              </button>
            </div>
          </div>

          <ol className="mt-3 space-y-2">
            {activeSteps.map((step, index) => (
              <li key={step} className="flex items-start gap-2.5 text-xs leading-relaxed text-ink">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[var(--store-accent)]/12 font-mono text-[11px] font-bold text-[var(--store-accent)]">
                  {index + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </div>

        {/* Single Close Action — No Install Button */}
        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={dismiss}
            className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center rounded-xl bg-[var(--store-accent)] px-6 text-sm font-semibold text-white hover:opacity-95 cursor-pointer transition-opacity"
          >
            {bn ? 'বুঝতে পেরেছি, অর্ডার দেখুন' : 'Got it, view order'}
          </button>
        </div>
      </div>
    </div>
  );
}