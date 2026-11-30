'use client';
/**
 * consent-banner.tsx
 * Analytics consent — a small floating card with two plain choices.
 *
 * Design rules:
 *   - one sentence, one privacy link, two buttons: সম্মতি দিচ্ছি / না
 *   - never covers the footer: it floats above the chrome as a compact card
 *     (mobile: above the bottom tab bar; desktop: bottom-right corner)
 *   - no dark pattern: declining is as easy as accepting, and the copy says
 *     exactly what happens (anonymous visit counts only)
 *   - the choice is remembered in localStorage; the footer's "কুকি সেটিংস"
 *     link reopens this card via `openConsentSettings()`
 */
import { useEffect, useState } from 'react';
import { Cookie } from 'lucide-react';
import { Link, useLocation } from 'wouter';
import { getConsent, setConsent } from '@/lib/analytics/tracker';
import { useLocaleStore } from '@/store/use-locale-store';

/** Dispatched by any "cookie settings" control in the app. */
export const CONSENT_OPEN_EVENT = 'panchabindu:open-consent';

export function openConsentSettings(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(CONSENT_OPEN_EVENT));
}

export function ConsentBanner() {
  const [location] = useLocation();
  const isInternalPortal =
    location === '/admin' ||
    location.startsWith('/admin/') ||
    location === '/vendor' ||
    location.startsWith('/vendor/');
  const locale = useLocaleStore((state) => state.locale);
  const bn = locale !== 'en';
  const [visible, setVisible] = useState(false);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (isInternalPortal) {
      setVisible(false);
      return undefined;
    }
    setVisible(getConsent() === null);
    const reopen = () => {
      setClosing(false);
      setVisible(true);
    };
    window.addEventListener(CONSENT_OPEN_EVENT, reopen);
    return () => window.removeEventListener(CONSENT_OPEN_EVENT, reopen);
  }, [isInternalPortal]);

  // While the card is on screen, the footer and the floating contact button make
  // room for it instead of being covered by it.
  useEffect(() => {
    document.body.classList.toggle('consent-visible', !isInternalPortal && visible);
    return () => document.body.classList.remove('consent-visible');
  }, [isInternalPortal, visible]);

  const decide = (choice: 'accept' | 'decline') => {
    setConsent(choice);
    setClosing(true);
    window.setTimeout(() => {
      setVisible(false);
      setClosing(false);
    }, 180);
  };

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      // Escape equals "no": nothing is stored, tracking stays off.
      if (event.key === 'Escape') decide('decline');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible]);

  if (isInternalPortal || !visible) return null;

  return (
    <section
      role="dialog"
      aria-labelledby="consent-title"
      aria-describedby="consent-body"
      className={`consent-card fixed inset-x-3 bottom-[calc(4.75rem+var(--safe-bottom))] z-[60] rounded-2xl border border-border bg-bg p-4 shadow-[0_18px_40px_rgba(18,38,29,0.16)] transition-all duration-200 sm:inset-x-auto sm:bottom-6 sm:left-6 sm:w-[23.5rem] ${
        closing ? 'translate-y-2 opacity-0' : 'consent-card-in'
      }`}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--store-accent-soft,#EEF2ED)] text-[var(--store-accent,#1B4332)]"
        >
          <Cookie className="h-4.5 w-4.5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="consent-title" className="text-sm font-semibold leading-snug text-ink">
            {bn ? 'কুকিজ ও পরিসংখ্যান' : 'Cookies & stats'}
          </h2>
          <p id="consent-body" className="mt-1 text-xs leading-[1.7] text-ink/70">
            {bn
              ? 'শুধু বেনামি ভিজিট সংখ্যা রাখা হবে — কোনো ব্যক্তিগত তথ্য নয়।'
              : 'Only anonymous visit counts — never personal data.'}{' '}
            <Link
              href="/legal/privacy"
              className="whitespace-nowrap font-medium text-ink underline decoration-ink/30 underline-offset-2 hover:decoration-ink"
            >
              {bn ? 'গোপনীয়তা নীতি' : 'Privacy policy'}
            </Link>
          </p>
        </div>
      </div>

      <div className="mt-3.5 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => decide('accept')}
          className="inline-flex min-h-[40px] flex-1 items-center justify-center rounded-full bg-[var(--store-accent,#1B4332)] px-4 text-xs font-semibold text-white transition-colors hover:bg-[var(--store-accent-hover,#143325)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          {bn ? 'সম্মতি দিচ্ছি' : 'I agree'}
        </button>
        <button
          type="button"
          onClick={() => decide('decline')}
          className="inline-flex min-h-[40px] flex-1 items-center justify-center rounded-full border border-border px-4 text-xs font-semibold text-ink/80 transition-colors hover:border-ink/40 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          {bn ? 'না, দরকার নেই' : 'No, thanks'}
        </button>
      </div>
    </section>
  );
}
