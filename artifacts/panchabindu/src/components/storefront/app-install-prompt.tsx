'use client';

import * as React from 'react';
import { Download, X } from 'lucide-react';
import type { PublicSafeSiteSettingsDTO } from '@/lib/db/repository';
import { getStorefrontConfig } from '@/lib/storefront/storefront-config';
import {
  getInstallPrompt,
  isInstalledApp,
  isMobileDevice,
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
  const [ready, setReady] = React.useState(false);
  const [showInstructions, setShowInstructions] = React.useState(false);
  const [dismissed, setDismissed] = React.useState(false);
  const [ios, setIos] = React.useState(false);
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
    const sync = () => setReady(Boolean(getInstallPrompt()) && !isInstalledApp());
    sync();
    const unsubscribe = subscribeInstallPrompt(sync);
    const userAgent = navigator.userAgent;
    setIos(/iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && navigator.maxTouchPoints > 1));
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

  const mobile = isMobileDevice();
  const hasPendingAfterOrder = (() => {
    if (!mounted || afterOrder) return false;
    try {
      return Boolean(window.sessionStorage.getItem(AFTER_ORDER_KEY));
    } catch {
      return false;
    }
  })();

  const canShowInstallUi = mounted && !isInstalledApp() && !dismissed && !hasPendingAfterOrder;
  const visible = canShowInstallUi && (afterOrder || ready || (mobile && ios));
  // Android browsers sometimes withhold beforeinstallprompt until their own engagement criteria pass.
  // Keep a small manual-install entry point available during that period.
  const showFallbackBanner = canShowInstallUi && mobile && !ready && !ios && !afterOrder;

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
      const accepted = await requestAppInstall();
      if (accepted) dismiss();
    } else {
      setShowInstructions(true);
    }
  };

  if (!visible && !showFallbackBanner) return null;

  if (showFallbackBanner) {
    return (
      <div role="region" aria-label={bn ? 'অ্যাপ ইনস্টল' : 'Install app'} className="border-b border-[var(--store-border)] bg-[var(--store-surface)] px-4 py-3">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3">
          <img src={logoFailed ? '/favicon-192x192.png' : logoSrc} onError={() => setLogoFailed(true)} width="40" height="40" alt="" className="h-10 w-10 rounded-xl object-contain" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-ink">{bn ? `ফোনে ${brandName} রাখুন` : `Take ${brandName} with you`}</p>
            <p className="text-xs text-muted">{bn ? 'দ্রুত খুলতে হোম স্ক্রিনে যোগ করুন।' : 'Add it to your home screen for quick access.'}</p>
            {showInstructions && <p role="status" className="mt-2 text-xs text-ink">{bn ? 'ব্রাউজারের মেনু (⋮) থেকে Install app বা Add to Home Screen বেছে নিন।' : 'Open your browser menu (⋮) and choose Install app or Add to Home Screen.'}</p>}
          </div>
          <button type="button" onClick={() => void install()} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--store-accent)] px-4 text-sm font-semibold text-white"><Download className="h-4 w-4" aria-hidden="true" />{bn ? 'অ্যাপ ইনস্টল করুন' : 'Install app'}</button>
          <button type="button" onClick={dismiss} aria-label={bn ? 'বন্ধ করুন' : 'Dismiss'} className="inline-flex h-11 w-11 items-center justify-center rounded-full text-muted hover:bg-black/5"><X className="h-5 w-5" aria-hidden="true" /></button>
        </div>
      </div>
    );
  }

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
                  ? `ফোনে ${brandName} রাখুন`
                  : `Take ${brandName} with you`}
            </h2>
            <p className="text-sm leading-relaxed text-muted">
              {afterOrder
                ? bn
                  ? `${orderNo ? `${orderNo} নম্বর ` : 'আপনার '}অর্ডার ট্র্যাক করতে ও দ্রুত কেনাকাটায় অ্যাপটি ইনস্টল করুন।`
                  : `Install the app to follow ${orderNo ?? 'your order'} and shop faster next time.`
                : bn
                  ? 'দ্রুত খুলতে ও সহজে অর্ডার ট্র্যাক করতে আপনার হোম স্ক্রিনে যোগ করুন।'
                  : 'Add to your home screen for quick access and easy order tracking.'}
            </p>
          </div>
        </div>

        {showInstructions && (
          <p
            role="status"
            className="mt-4 rounded-xl border border-[var(--store-border)] bg-[var(--store-surface)] px-3.5 py-2.5 text-xs leading-relaxed text-ink"
          >
            {ios
              ? bn
                ? 'Safari-তে নিচের Share আইকনে ট্যাপ করে Add to Home Screen বেছে নিন।'
                : 'In Safari, tap the Share button and choose Add to Home Screen.'
              : bn
                ? 'ব্রাউজারের মেনু (⋮) থেকে Install app বা Add to Home Screen বেছে নিন।'
                : 'Open your browser menu (⋮) and choose Install app or Add to Home Screen.'}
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