'use client';

import * as React from 'react';
import { Download, X } from 'lucide-react';
import type { PublicSafeSiteSettingsDTO } from '@/lib/db/repository';
import { getStorefrontConfig } from '@/lib/storefront/storefront-config';
import {
  getInstallPrompt,
  isInstalledApp,
  getInstallPlatform,
  type InstallPlatform,
  requestAppInstall,
  subscribeInstallPrompt,
} from '@/lib/pwa/install';

const SESSION_DISMISSED_KEY = 'pb_install_prompt_dismissed';
const AFTER_ORDER_KEY = 'pb_install_after_order';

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
  const [installState, setInstallState] = React.useState({ ready: false, installed: false });
  const { ready, installed } = installState;
  const [showInstructions, setShowInstructions] = React.useState(false);
  const [dismissed, setDismissed] = React.useState(false);
  const [platform, setPlatform] = React.useState<InstallPlatform>('desktop');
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
    const sync = () => {
      const installed = isInstalledApp();
      setInstallState({ ready: Boolean(getInstallPrompt()) && !installed, installed });
    };
    sync();
    const unsubscribe = subscribeInstallPrompt(sync);
    setPlatform(getInstallPlatform(navigator.userAgent, navigator.maxTouchPoints));
    if (!afterOrder) {
      try {
        if (window.sessionStorage.getItem(SESSION_DISMISSED_KEY) === '1') {
          setDismissed(true);
        }
      } catch {
        // Ignore storage restriction
      }
    }
    return unsubscribe;
  }, [afterOrder]);

  const hasPendingAfterOrder = (() => {
    if (!mounted || afterOrder) return false;
    try {
      return Boolean(window.sessionStorage.getItem(AFTER_ORDER_KEY));
    } catch {
      return false;
    }
  })();

  const canShowInstallUi = mounted && !installed && !dismissed && !hasPendingAfterOrder;
  // Show one consistent dialog even on browsers that need manual installation.
  const visible = canShowInstallUi;

  const dismiss = React.useCallback(() => {
    try {
      window.sessionStorage.setItem(SESSION_DISMISSED_KEY, '1');
    } catch {
      // Ignore storage restriction
    }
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

  const bn = locale === 'bn';
  const brandName = siteSettings
    ? bn
      ? siteSettings.brandNameBn
      : siteSettings.brandNameEn
    : bn
      ? 'পঞ্চবিন্দু'
      : 'Panchabindu';

  const install = async () => {
    if (ready) {
      try {
        const accepted = await requestAppInstall();
        if (accepted) dismiss();
      } catch {
        // The browser may withdraw its install prompt or reject the request.
        setShowInstructions(true);
      }
    } else {
      setShowInstructions(true);
    }
  };

  if (!visible) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={bn ? 'অ্যাপ ইনস্টল' : 'Install app'}
      className="fixed inset-0 z-[80] flex items-center justify-center p-4"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label={bn ? 'বন্ধ করুন' : 'Dismiss'}
        onClick={dismiss}
        className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
      />
      <div className="relative z-10 w-full max-w-md rounded-2xl border border-[var(--store-border)] bg-white p-6 text-ink shadow-2xl">
        <button
          type="button"
          onClick={dismiss}
          aria-label={bn ? 'বন্ধ করুন' : 'Dismiss'}
          className="absolute right-3 top-3 inline-flex h-11 w-11 items-center justify-center rounded-xl text-muted hover:bg-black/5 hover:text-ink cursor-pointer transition-colors"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>

        <div className="flex items-start gap-4 pr-10">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--store-border)] bg-[var(--store-surface)] p-1.5">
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

          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--store-terracotta,#9a4a2b)]">
              {brandName}
            </p>
            <h2 className="font-display text-xl font-bold leading-snug text-ink">
              {afterOrder
                ? bn
                  ? 'অর্ডার সম্পন্ন হয়েছে!'
                  : 'Order placed!'
                : bn
                  ? `আপনার ডিভাইসে ${brandName} রাখুন`
                  : `Take ${brandName} with you`}
            </h2>
            <p className="text-sm leading-relaxed text-muted">
              {afterOrder
                ? bn
                  ? `${orderNo ? `${orderNo} নম্বর ` : 'আপনার '}অর্ডার ট্র্যাক করতে ও দ্রুত কেনাকাটায় অ্যাপটি ইনস্টল করুন।`
                  : `Install the app to follow ${orderNo ?? 'your order'} and shop faster next time.`
                : bn
                  ? 'দ্রুত খুলতে ও সহজে অর্ডার ট্র্যাক করতে অ্যাপটি যোগ করুন।'
                  : 'Install the app for quick access and easy order tracking.'}
            </p>
          </div>
        </div>

        {showInstructions && (
          <p
            role="status"
            className="mt-4 rounded-xl border border-[var(--store-border)] bg-[var(--store-surface)] px-3.5 py-2.5 text-xs leading-relaxed text-ink"
          >
            {platform === 'ios'
              ? bn
                ? 'Share বাটনে ট্যাপ করে Add to Home Screen বেছে নিন। অপশনটি না থাকলে Safari-তে খুলে চেষ্টা করুন।'
                : 'Tap Share and choose Add to Home Screen. If unavailable, open this page in Safari.'
              : platform === 'android'
              ? bn
                ? 'ব্রাউজারের মেনু (⋮) থেকে Install app বা Add to Home Screen বেছে নিন। অপশন না থাকলে Chrome-এ চেষ্টা করুন।'
                : 'Open the browser menu (⋮) and choose Install app or Add to Home Screen. If unavailable, try Chrome.'
              : platform === 'mac-safari'
              ? bn
                ? 'Safari-র File মেনু থেকে Add to Dock বেছে নিন (macOS Sonoma বা নতুন সংস্করণে)। অপশন না থাকলে Chrome বা Edge ব্যবহার করুন।'
                : 'In Safari, choose File, then Add to Dock (macOS Sonoma or later). If unavailable, use Chrome or Edge.'
              : platform === 'desktop-firefox'
              ? bn
                ? 'Firefox ডেস্কটপে ওয়েব অ্যাপ ইনস্টল সমর্থিত নয়। Chrome বা Edge-এ সাইটটি খুলে Install app বেছে নিন, অথবা বুকমার্ক করুন।'
                : 'Firefox desktop does not support installing web apps. Open the site in Chrome or Edge and choose Install app, or bookmark it.'
              : bn
                ? 'Chrome বা Edge-এর ঠিকানা বারে ইনস্টল আইকন বা ব্রাউজার মেনু থেকে Install app বেছে নিন। অপশনটি ব্রাউজার ও ডিভাইসভেদে ভিন্ন হতে পারে।'
                : 'In Chrome or Edge, use the install icon in the address bar or choose Install app from the browser menu. Availability depends on your device and browser.'}
          </p>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={dismiss}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[var(--store-border)] px-4 text-sm font-medium text-muted hover:text-ink cursor-pointer transition-colors"
          >
            {bn ? 'পরে দেখব' : 'Not now'}
          </button>
          <button
            type="button"
            onClick={() => void install()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[var(--store-accent)] px-5 text-sm font-semibold text-white hover:opacity-95 cursor-pointer transition-opacity"
          >
            <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{bn ? 'অ্যাপ ইনস্টল করুন' : 'Install app'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}