'use client';

import * as React from 'react';
import { Download, X } from 'lucide-react';
import { getInstallPrompt, isInstalledApp, isMobileDevice, requestAppInstall, subscribeInstallPrompt } from '@/lib/pwa/install';

export function AppInstallPrompt({ locale, afterOrder = false, orderNo, onClose }: {
  locale: 'bn' | 'en';
  afterOrder?: boolean;
  orderNo?: string;
  onClose?: () => void;
}) {
  const [ready, setReady] = React.useState(false);
  const [showInstructions, setShowInstructions] = React.useState(false);
  const [dismissed, setDismissed] = React.useState(false);
  const [ios, setIos] = React.useState(false);
  React.useEffect(() => {
    const sync = () => setReady(Boolean(getInstallPrompt()) && !isInstalledApp());
    sync();
    const unsubscribe = subscribeInstallPrompt(sync);
    setIos(/iPhone|iPad|iPod/i.test(navigator.userAgent));
    return unsubscribe;
  }, []);
  const mobile = isMobileDevice();
  // Avoid a persistent install banner in browsers that cannot install this PWA.
  // iOS has no beforeinstallprompt event; provide its manual home-screen flow.
  if (!mobile || isInstalledApp() || dismissed || (!ready && !ios && !afterOrder)) return null;
  const bn = locale === 'bn';
  const dismiss = () => { setDismissed(true); onClose?.(); };
  const install = async () => {
    if (ready) {
      const accepted = await requestAppInstall();
      if (accepted && afterOrder) dismiss();
    } else setShowInstructions(true);
  };
  return (
    <div role={afterOrder ? 'dialog' : 'region'} aria-modal={afterOrder ? 'true' : undefined} aria-label={bn ? 'অ্যাপ ইনস্টল' : 'Install app'} className={afterOrder ? 'fixed inset-0 z-[80] flex items-center justify-center bg-black/55 p-4' : 'border-b border-border bg-[var(--store-surface)] px-4 py-3'}>
      <div className={`relative flex flex-wrap items-center gap-3 ${afterOrder ? 'w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl' : 'mx-auto max-w-7xl'}`}>
        <img src="/favicon-192x192.png" width="40" height="40" alt="" className="h-10 w-10 rounded-xl" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-ink">{afterOrder ? (bn ? 'অর্ডার সম্পন্ন হয়েছে!' : 'Order placed!') : (bn ? 'ফোনে পঞ্চবিন্দু রাখুন' : 'Take Panchabindu with you')}</p>
          <p className="text-xs text-muted">{afterOrder ? (bn ? `${orderNo ?? 'আপনার অর্ডার'} ট্র্যাক করতে অ্যাপটি ইনস্টল করুন।` : `Install the app to follow ${orderNo ?? 'your order'}.`) : (bn ? 'দ্রুত খুলতে হোম স্ক্রিনে যোগ করুন।' : 'Add to your home screen for quick access.')}</p>
          {showInstructions && <p role="status" className="mt-2 text-xs text-ink">{ios ? (bn ? 'Safari-তে Share → Add to Home Screen বেছে নিন।' : 'In Safari, tap Share → Add to Home Screen.') : (bn ? 'ব্রাউজারের মেনু ⋮ → Install app / Add to Home Screen বেছে নিন।' : 'Open the browser menu ⋮ → Install app / Add to Home Screen.')}</p>}
        </div>
        <button type="button" onClick={() => void install()} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--store-accent)] px-4 text-sm font-semibold text-white"><Download className="h-4 w-4" aria-hidden="true" />{bn ? 'অ্যাপ ইনস্টল' : 'Install app'}</button>
        <button type="button" onClick={dismiss} aria-label={bn ? 'বন্ধ করুন' : 'Dismiss'} className="inline-flex h-11 w-11 items-center justify-center rounded-full text-muted hover:bg-black/5"><X className="h-5 w-5" /></button>
      </div>
    </div>
  );
}