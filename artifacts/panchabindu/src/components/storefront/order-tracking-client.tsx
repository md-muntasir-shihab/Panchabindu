'use client';
import { localizedField } from '@/lib/i18n/ui-text';

import * as React from 'react';
import { AppInstallPrompt } from './app-install-prompt';
import { Link, useLocation } from 'wouter';
import {
  CheckCircle2,
  Clock,
  Package,
  Truck,
  ShieldCheck,
  Search,
  MapPin,
  FileText,
  ArrowLeft,
  AlertTriangle,
  Copy,
  Check,
  XCircle,
} from 'lucide-react';
import type {
  CategoryRecord,
  PublicOrderTrackingDTO,
  PublicSafeSiteSettingsDTO,
} from '@/lib/db/repository';
import type { OrderStatus } from '@/types/database.types';
import { formatPoishaToBdt } from '@/lib/money';
import {
  formatLocaleDateTime,
  formatLocaleNumber,
} from '@/lib/i18n/dictionaries';
import { useLocaleStore } from '@/store/use-locale-store';
import { useCustomerAuthModal } from '@/store/use-customer-auth-modal';
import { usePageDataRefresh } from '@/lib/page-data/context';
import { StorefrontShell } from './storefront-shell';

export interface OrderTrackingClientProps {
  siteSettings: PublicSafeSiteSettingsDTO;
  categories: CategoryRecord[];
  initialOrderNo: string;
  order: PublicOrderTrackingDTO | null;
  trackingErrorBn?: string | null;
  signedIn?: boolean;
}

const TRACKING_STEPS: Array<{
  key: string;
  labelBn: string;
  labelEn: string;
  icon: typeof Clock;
}> = [
  {
    key: 'pending_confirmation',
    labelBn: 'অর্ডার গৃহীত',
    labelEn: 'Order Placed',
    icon: Clock,
  },
  {
    key: 'confirmed',
    labelBn: 'কনফার্মড',
    labelEn: 'Confirmed',
    icon: CheckCircle2,
  },
  {
    key: 'packed',
    labelBn: 'প্যাকিং সম্পন্ন',
    labelEn: 'Packed at Warehouse',
    icon: Package,
  },
  {
    key: 'in_transit',
    labelBn: 'কুরিয়ারে পাঠানো হয়েছে',
    labelEn: 'Handed to Courier',
    icon: Truck,
  },
  {
    key: 'delivered',
    labelBn: 'ডেলিভারি সম্পন্ন',
    labelEn: 'Delivered',
    icon: ShieldCheck,
  },
];

function getStepIndexForStatus(status: OrderStatus): number {
  switch (status) {
    case 'pending_confirmation':
      return 0;
    case 'confirmed':
      return 1;
    case 'packed':
      return 2;
    case 'shipped':
    case 'out_for_delivery':
      return 3;
    case 'delivered':
      return 4;
    default:
      return -1;
  }
}

function getTrackingStatusMeta(
  status: OrderStatus,
  locale: 'bn' | 'en'
): {
  label: string;
  toneClass: string;
  Icon: typeof Clock;
} {
  const bnMap: Record<string, string> = {
    pending_confirmation: 'নিশ্চিতকরণ বাকি',
    confirmed: 'নিশ্চিত',
    packed: 'প্যাকিং সম্পন্ন',
    shipped: 'প্রেরিত',
    out_for_delivery: 'ডেলিভারির পথে',
    delivered: 'ডেলিভারি সম্পন্ন',
    cancelled: 'বাতিল',
    return_initiated: 'রিটার্ন প্রক্রিয়াধীন',
    returned: 'ফেরত',
  };
  const enMap: Record<string, string> = {
    pending_confirmation: 'Pending confirmation',
    confirmed: 'Confirmed',
    packed: 'Packed',
    shipped: 'Dispatched',
    out_for_delivery: 'Out for delivery',
    delivered: 'Delivered',
    cancelled: 'Cancelled',
    return_initiated: 'Return in progress',
    returned: 'Returned',
  };

  const label = (locale === 'bn' ? bnMap[status] : enMap[status]) ?? status;

  if (status === 'delivered' || status === 'confirmed') {
    return { label, toneClass: 'text-[#15803D]', Icon: CheckCircle2 };
  }
  if (status === 'cancelled' || status === 'return_initiated' || status === 'returned') {
    return { label, toneClass: 'text-[#B91C1C]', Icon: XCircle };
  }
  if (status === 'shipped' || status === 'out_for_delivery') {
    return { label, toneClass: 'text-[var(--atelier-bronze)]', Icon: Truck };
  }
  if (status === 'packed') {
    return { label, toneClass: 'text-[var(--atelier-ink)]', Icon: Package };
  }
  return { label, toneClass: 'text-[#B45309]', Icon: Clock };
}

export function OrderTrackingClient({
  siteSettings,
  categories,
  initialOrderNo,
  order,
  trackingErrorBn,
  signedIn = false,
}: OrderTrackingClientProps) {
  const [, navigate] = useLocation();
  const locale = useLocaleStore((s) => s.locale);
  const dict = useLocaleStore((s) => s.t());
  const openAuthModal = useCustomerAuthModal((s) => s.openAuthModal);
  const refreshPageData = usePageDataRefresh();

  const [lookupInput, setLookupInput] = React.useState(initialOrderNo);
  const [copiedTracking, setCopiedTracking] = React.useState(false);
  const [guestLink, setGuestLink] = React.useState('');
  const [guestCopyStatus, setGuestCopyStatus] = React.useState<'idle' | 'copied' | 'failed'>('idle');
  React.useEffect(() => {
    setGuestLink(!signedIn && order && initialOrderNo.startsWith('trk_') && new URLSearchParams(window.location.search).get('guest') === '1'
      ? `${window.location.origin}/order-tracking/${encodeURIComponent(initialOrderNo)}` : '');
    setGuestCopyStatus('idle');
  }, [initialOrderNo, order, signedIn]);
  const [justOrdered, setJustOrdered] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!order) return;
    try {
      const raw = window.sessionStorage.getItem('pb_install_after_order');
      if (!raw) return;
      const record = JSON.parse(raw) as { trackingRef?: string; orderNo?: string };
      if (record.trackingRef !== initialOrderNo || record.orderNo !== order.orderNo) return;
      window.sessionStorage.removeItem('pb_install_after_order');
      setJustOrdered(record.orderNo);
    } catch { /* Continue showing the order if session storage is unavailable. */ }
  }, [initialOrderNo, order]);

  const handleLookupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = lookupInput.trim();
    if (clean) {
      navigate(`/order-tracking/${encodeURIComponent(clean)}`);
    }
  };

  const handleCopyTrackingCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedTracking(true);
      window.setTimeout(() => setCopiedTracking(false), 1500);
    } catch {
      // Ignore clipboard permission failure
    }
  };

  const activeStepIdx = order ? getStepIndexForStatus(order.status) : -1;
  const isCancelledOrReturned =
    order && ['cancelled', 'return_initiated', 'returned'].includes(order.status);

  const statusMeta = order ? getTrackingStatusMeta(order.status, locale) : null;

  return (
    <StorefrontShell siteSettings={siteSettings} categories={categories}>
      {justOrdered && (
        <AppInstallPrompt
          locale={locale}
          siteSettings={siteSettings}
          afterOrder
          orderNo={justOrdered}
          onClose={() => setJustOrdered(null)}
        />
      )}
      <div className="atelier-workspace min-h-[calc(100dvh-5rem)]">
        <div className="max-w-[1160px] mx-auto px-4 sm:px-8 pt-6 sm:pt-10 pb-12 sm:pb-16 space-y-6 sm:space-y-8">
          {/* 1. Top Atelier Header & Lookup Bar */}
          <header className="bg-[var(--atelier-surface)] border border-[var(--atelier-border)] rounded-xl p-5 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--atelier-muted)]">
                <Link
                  href="/"
                  className="inline-flex items-center gap-1.5 font-medium hover:text-[var(--atelier-ink)] transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{dict.common.continueShopping}</span>
                </Link>
                <span aria-hidden="true" className="text-[var(--atelier-border)]">
                  /
                </span>
                <Link
                  href="/account?tab=orders"
                  className="font-medium hover:text-[var(--atelier-bronze)] transition-colors"
                >
                  {locale === 'bn' ? 'আমার অর্ডার' : 'My orders'}
                </Link>
              </div>

              <h1 className="atelier-display text-2xl sm:text-[2rem] font-semibold text-[var(--atelier-ink)] leading-tight">
                {locale === 'bn' ? 'অর্ডারের বিস্তারিত' : 'Order Details & Tracking'}
              </h1>

              {order && <Link href="/account?tab=orders" className="inline-flex min-h-[44px] items-center text-sm underline">
                {locale === 'bn' ? 'ইনভয়েস ডাউনলোড ও ডেলিভারির পর রিভিউ দিতে আমার অর্ডারে যান' : 'Go to My orders to download your invoice and review delivered products'}
              </Link>}

              <p className="text-xs sm:text-sm text-[var(--atelier-muted)] max-w-2xl">
                {locale === 'bn'
                  ? 'এখানে সাইটে নথিভুক্ত অবস্থা দেখানো হয়; লাইভ কুরিয়ার ট্র্যাকিং সংযুক্ত নয়।'
                  : 'This shows the status recorded by the store; live courier tracking is not connected.'}
              </p>
            </div>

            <form
              onSubmit={handleLookupSubmit}
              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full lg:w-auto shrink-0"
            >
              <div className="relative min-w-0 flex-1 sm:w-64">
                <Search
                  className="w-4 h-4 text-[var(--atelier-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={lookupInput}
                  onChange={(e) => setLookupInput(e.target.value)}
                  placeholder={locale === 'bn' ? 'অর্ডার আইডি অথবা trk_...' : 'Order ID or trk_...'}
                  aria-label={
                    locale === 'bn'
                      ? 'অর্ডার আইডি বা ট্র্যাকিং টোকেন'
                      : 'Order ID or tracking token'
                  }
                  className="w-full min-h-[44px] rounded-lg border border-[var(--atelier-border)] bg-[var(--atelier-bg)] pl-10 pr-3.5 py-2 text-base sm:text-xs atelier-mono text-[var(--atelier-ink)] placeholder:text-[var(--atelier-muted)]/60 focus:border-[var(--atelier-bronze)] focus:bg-[var(--atelier-surface)] focus:outline-none transition-colors"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-lg bg-[var(--atelier-bronze)] hover:bg-[var(--atelier-bronze-hover)] text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              >
                <span>{locale === 'bn' ? 'ট্র্যাক করুন' : 'Track'}</span>
              </button>
            </form>
          </header>

          {!order ? (
            <section className="bg-[var(--atelier-surface)] border border-[var(--atelier-border)] rounded-xl p-6 sm:p-10 space-y-4">
              <span className="text-xs font-medium text-[var(--atelier-bronze)] block">
                {locale === 'bn' ? 'অর্ডার অনুসন্ধান' : 'Order Lookup'}
              </span>
              <h2 className="atelier-display text-2xl font-semibold text-[var(--atelier-ink)]">
                {!initialOrderNo
                  ? locale === 'bn'
                    ? 'অর্ডার ট্র্যাক করুন'
                    : 'Track an order'
                  : locale === 'bn'
                  ? 'অর্ডার পাওয়া যায়নি'
                  : 'Order unavailable'}
              </h2>
              <p className="text-sm text-[var(--atelier-muted)] max-w-2xl leading-relaxed">
                {trackingErrorBn ||
                  (locale === 'bn'
                    ? 'অর্ডার আইডি দিয়ে দেখতে অর্ডার করার সময় ব্যবহৃত অ্যাকাউন্টে লগইন করুন। অতিথি অর্ডারের জন্য সিকিউর ট্র্যাকিং লিংক বা টোকেন ব্যবহার করুন।'
                    : 'To track by order ID, sign in to the account used to place the order. For guest orders, use the secure tracking link or token.')}
              </p>
              {!signedIn && (
                <div className="pt-2 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      openAuthModal({
                        mode: 'login',
                        onSuccess: () => {
                          refreshPageData();
                        },
                      })
                    }
                    className="inline-flex min-h-[44px] items-center px-5 rounded-lg bg-[var(--atelier-ink)] hover:bg-[var(--atelier-bronze)] text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                  >
                    {locale === 'bn' ? 'লগইন করুন' : 'Sign in'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openAuthModal({
                        mode: 'register',
                        onSuccess: () => {
                          refreshPageData();
                        },
                      })
                    }
                    className="inline-flex min-h-[44px] items-center px-5 rounded-lg border border-[var(--atelier-border)] bg-[var(--atelier-bg)] hover:border-[var(--atelier-bronze)] text-[var(--atelier-ink)] text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                  >
                    {locale === 'bn' ? 'অ্যাকাউন্ট তৈরি করুন' : 'Create account'}
                  </button>
                </div>
              )}
            </section>
          ) : (
            <div className="space-y-6">
              {guestLink && (
                <section aria-labelledby="guest-tracking-heading" className="rounded-xl border border-[#bdd9c2] bg-[#f0f8ef] p-5 sm:p-6 space-y-3">
                  <h2 id="guest-tracking-heading" className="text-base font-bold text-[#173524]">
                    {locale === 'bn' ? 'ট্র্যাকিং লিংকটি সংরক্ষণ করুন' : 'Save your tracking link'}
                  </h2>
                  <p className="text-sm leading-relaxed text-[#405b48]">
                    {locale === 'bn' ? 'আপনি অতিথি হিসেবে অর্ডার করেছেন। পরে অর্ডারের অবস্থা দেখতে এই লিংকটি কপি করে নিরাপদে সংরক্ষণ করুন। লিংকটি ব্যক্তিগত—অন্যের সঙ্গে শেয়ার করবেন না।' : 'You placed this order as a guest. Copy and save this link securely to check your order later. Keep it private and do not share it.'}
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input aria-label={locale === 'bn' ? 'আপনার ট্র্যাকিং লিংক' : 'Your tracking link'} readOnly value={guestLink} onFocus={e => e.currentTarget.select()} className="min-w-0 w-full min-h-[44px] px-3 rounded-lg border border-[#bdd9c2] bg-white text-sm text-[#173524]" />
                    <button type="button" onClick={async () => {
                      try { await navigator.clipboard.writeText(guestLink); setGuestCopyStatus('copied'); }
                      catch { setGuestCopyStatus('failed'); }
                    }} className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#245c39] px-4 text-sm font-semibold text-white hover:bg-[#17452a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#245c39]">
                      {guestCopyStatus === 'copied' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
                      {guestCopyStatus === 'copied' ? (locale === 'bn' ? 'কপি হয়েছে' : 'Copied') : (locale === 'bn' ? 'লিংক কপি করুন' : 'Copy link')}
                    </button>
                  </div>
                  <p role="status" className="text-xs text-[#405b48]">{guestCopyStatus === 'failed' ? (locale === 'bn' ? 'স্বয়ংক্রিয়ভাবে কপি করা যায়নি। উপরের লিংকটি নির্বাচন করে কপি করুন।' : 'Could not copy automatically. Select and copy the link above.') : guestCopyStatus === 'copied' ? (locale === 'bn' ? 'লিংক কপি হয়েছে। নিরাপদ জায়গায় সংরক্ষণ করুন।' : 'Link copied. Save it somewhere safe.') : ''}</p>
                  <div className="pt-2 border-t border-[#bdd9c2] flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-[#2b4d37]">
                      {locale === 'bn'
                        ? 'ইনভয়েস ডাউনলোড, ২৪ ঘণ্টার রিটার্ন সুবিধা ও স্থায়ী অর্ডার হিস্ট্রির জন্য অ্যাকাউন্ট তৈরি করে এই অর্ডারটি যুক্ত করুন।'
                        : 'Create an account to save this order permanently for invoice downloads, 24h returns, and order history.'}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        openAuthModal({
                          mode: 'register',
                          onSuccess: () => {
                            navigate(`/account?tab=orders&claimOrder=${encodeURIComponent(order.orderNo)}`);
                          },
                        })
                      }
                      className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#245c39] bg-white px-4 text-xs font-semibold text-[#173524] hover:bg-[#245c39] hover:text-white transition-colors cursor-pointer"
                    >
                      {locale === 'bn' ? 'অ্যাকাউন্ট তৈরি করে অর্ডার সংরক্ষণ করুন' : 'Create account & save this order'}
                    </button>
                  </div>
                </section>
              )}
              {/* 2. Order Masthead & 5-Step Architectural Timeline */}
              <section className="bg-[var(--atelier-surface)] border border-[var(--atelier-border)] rounded-xl overflow-hidden">
                <div className="p-5 sm:p-8 border-b border-[var(--atelier-border)] flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <span className="text-xs font-medium text-[var(--atelier-muted)] block">
                      {locale === 'bn' ? 'অর্ডার রেফারেন্স' : 'Order Reference'}
                    </span>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      <span className="atelier-mono text-lg sm:text-xl font-bold text-[var(--atelier-ink)] break-all">
                        {order.orderNo}
                      </span>
                      {statusMeta && (
                        <>
                          <span aria-hidden="true" className="text-[var(--atelier-border)]">
                            ·
                          </span>
                          <span
                            className={`inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold ${statusMeta.toneClass}`}
                          >
                            <statusMeta.Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>{statusMeta.label}</span>
                          </span>
                        </>
                      )}
                    </div>

                    <p className="text-xs text-[var(--atelier-muted)]">
                      {locale === 'bn' ? 'অর্ডারের সময়:' : 'Placed on:'}{' '}
                      {formatLocaleDateTime(order.createdAt, locale)}
                    </p>
                  </div>

                  {order.trackingCode && (
                    <div className="flex items-center gap-3 px-4 py-2.5 border border-[var(--atelier-border)] rounded-lg bg-[var(--atelier-bg)] text-xs max-w-full">
                      <div className="min-w-0">
                        <span className="block text-[11px] text-[var(--atelier-muted)]">
                          {locale === 'bn' ? 'কুরিয়ার ট্র্যাকিং কোড' : 'Courier Tracking Code'}
                        </span>
                        <span className="atelier-mono font-bold text-[var(--atelier-ink)] break-all">
                          {order.trackingCode}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyTrackingCode(order.trackingCode!)}
                        aria-label={
                          locale === 'bn'
                            ? 'ট্র্যাকিং কোড কপি করুন'
                            : 'Copy courier tracking code'
                        }
                        className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md text-[var(--atelier-muted)] hover:text-[var(--atelier-ink)] hover:bg-[var(--atelier-surface)] transition-colors cursor-pointer shrink-0"
                      >
                        {copiedTracking ? (
                          <Check className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
                        ) : (
                          <Copy className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  )}
                </div>

                {/* 5-Step Progress Timeline */}
                <div className="p-5 sm:p-8">
                  {isCancelledOrReturned ? (
                    <div className="p-4 border border-[#B91C1C]/30 rounded-lg bg-[#FEF2F2] flex items-center gap-3 text-[#B91C1C] text-sm font-medium">
                      <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />
                      <span>
                        {locale === 'bn'
                          ? 'এই অর্ডারটি বাতিল অথবা রিটার্ন প্রক্রিয়ায় রয়েছে।'
                          : 'This order has been cancelled or returned.'}
                      </span>
                    </div>
                  ) : (
                    <ol className="grid grid-cols-1 sm:grid-cols-5 gap-4 sm:gap-3">
                      {TRACKING_STEPS.map((step, idx) => {
                        const IconComp = step.icon;
                        const isCompleted = idx <= activeStepIdx;
                        const isCurrent = idx === activeStepIdx;
                        const hasNext = idx < TRACKING_STEPS.length - 1;
                        const lineActive = idx < activeStepIdx;

                        return (
                          <li
                            key={step.key}
                            className="relative flex sm:flex-col items-start gap-3.5 sm:gap-3"
                          >
                            {/* Desktop horizontal connector rail */}
                            {hasNext && (
                              <span
                                aria-hidden="true"
                                className={`hidden sm:block absolute top-5 left-[2.75rem] right-0 h-[2px] ${
                                  lineActive
                                    ? 'bg-[var(--atelier-ink)]'
                                    : 'bg-[var(--atelier-border)]'
                                }`}
                              />
                            )}
                            {/* Mobile vertical connector rail */}
                            {hasNext && (
                              <span
                                aria-hidden="true"
                                className={`sm:hidden absolute left-5 top-10 -bottom-4 w-[2px] ${
                                  lineActive
                                    ? 'bg-[var(--atelier-ink)]'
                                    : 'bg-[var(--atelier-border)]'
                                }`}
                              />
                            )}

                            <div
                              className={`relative z-10 w-10 h-10 rounded-lg flex items-center justify-center border shrink-0 transition-colors ${
                                isCurrent
                                  ? 'bg-[var(--atelier-bronze)] text-white border-[var(--atelier-bronze)] ring-4 ring-[var(--atelier-bronze-soft)]'
                                  : isCompleted
                                  ? 'bg-[var(--atelier-ink)] text-white border-[var(--atelier-ink)]'
                                  : 'bg-[var(--atelier-bg)] text-[var(--atelier-muted)] border-[var(--atelier-border)]'
                              }`}
                            >
                              <IconComp className="w-4 h-4" aria-hidden="true" />
                            </div>

                            <div className="pt-0.5 sm:pt-0 min-w-0">
                              <p
                                className={`text-xs sm:text-sm font-semibold ${
                                  isCurrent || isCompleted
                                    ? 'text-[var(--atelier-ink)]'
                                    : 'text-[var(--atelier-muted)]'
                                }`}
                              >
                                {locale === 'bn' ? step.labelBn : step.labelEn}
                              </p>
                              <p
                                className={`text-xs mt-0.5 ${
                                  isCurrent
                                    ? 'font-semibold text-[var(--atelier-bronze)]'
                                    : isCompleted
                                    ? 'text-[#15803D]'
                                    : 'text-[var(--atelier-muted)]'
                                }`}
                              >
                                {isCurrent
                                  ? locale === 'bn'
                                    ? 'বর্তমান ধাপ'
                                    : 'Current stage'
                                  : isCompleted
                                  ? locale === 'bn'
                                    ? 'সম্পন্ন'
                                    : 'Completed'
                                  : locale === 'bn'
                                  ? 'অপেক্ষমান'
                                  : 'Pending'}
                              </p>
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </div>
              </section>

              {/* 3. Customer Details & Financial Summary Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <section className="bg-[var(--atelier-surface)] border border-[var(--atelier-border)] rounded-xl p-6 sm:p-7 space-y-4">
                  <div className="flex items-center gap-2.5 pb-3 border-b border-[var(--atelier-border)]">
                    <MapPin
                      className="w-4 h-4 text-[var(--atelier-bronze)] shrink-0"
                      aria-hidden="true"
                    />
                    <h2 className="atelier-display text-lg font-semibold text-[var(--atelier-ink)]">
                      {locale === 'bn'
                        ? 'ডেলিভারি ঠিকানা ও প্রাপক'
                        : 'Delivery Recipient & Address'}
                    </h2>
                  </div>

                  <div className="space-y-2 text-sm">
                    <p className="font-semibold text-[var(--atelier-ink)]">
                      {order.customerName}
                    </p>
                    <p className="atelier-mono text-xs text-[var(--atelier-muted)]">
                      {order.customerPhoneMasked}
                    </p>
                    <p className="text-[var(--atelier-ink)]/85">
                      {localizedField(order, 'upazilaNameBn', locale)},{' '}
                      {localizedField(order, 'districtNameBn', locale)}
                    </p>
                    <p className="text-xs text-[var(--atelier-muted)] pt-2 border-t border-[var(--atelier-border)]">
                      {locale === 'bn'
                        ? 'গ্রাহকের গোপনীয়তা রক্ষায় সম্পূর্ণ বাসার ঠিকানা পাবলিক পেজে লুকানো রয়েছে।'
                        : 'Full street address is hidden on public tracking for privacy.'}
                    </p>
                  </div>
                </section>

                <section className="bg-[var(--atelier-surface)] border border-[var(--atelier-border)] rounded-xl p-6 sm:p-7 space-y-4">
                  <div className="flex items-center gap-2.5 pb-3 border-b border-[var(--atelier-border)]">
                    <FileText
                      className="w-4 h-4 text-[var(--atelier-bronze)] shrink-0"
                      aria-hidden="true"
                    />
                    <h2 className="atelier-display text-lg font-semibold text-[var(--atelier-ink)]">
                      {locale === 'bn'
                        ? 'পেমেন্ট ও হিসাব বিবরণী'
                        : 'Payment & Bill Summary'}
                    </h2>
                  </div>

                  <div className="space-y-2.5 text-sm">
                    <div className="flex justify-between gap-3">
                      <span className="text-[var(--atelier-muted)]">{dict.common.subtotal}</span>
                      <span className="font-semibold text-[var(--atelier-ink)] tabular-nums">
                        {formatPoishaToBdt(order.subtotalPoisha, locale)}
                      </span>
                    </div>

                    {order.discountPoisha > 0 && (
                      <div className="flex justify-between gap-3 text-[#15803D]">
                        <span>{dict.common.discount}</span>
                        <span className="font-semibold tabular-nums">
                          -{formatPoishaToBdt(order.discountPoisha, locale)}
                        </span>
                      </div>
                    )}

                    <div className="flex justify-between gap-3">
                      <span className="text-[var(--atelier-muted)]">
                        {dict.common.deliveryCharge}
                      </span>
                      <span className="font-semibold text-[var(--atelier-ink)] tabular-nums">
                        {order.deliveryChargePoisha === 0
                          ? dict.common.freeDelivery
                          : formatPoishaToBdt(order.deliveryChargePoisha, locale)}
                      </span>
                    </div>

                    <div className="flex justify-between gap-3 border-t border-[var(--atelier-border)] pt-3 font-semibold text-[var(--atelier-ink)]">
                      <span>{dict.common.total}</span>
                      <span className="atelier-display text-lg tabular-nums">
                        {formatPoishaToBdt(order.totalPayablePoisha, locale)}
                      </span>
                    </div>

                    {order.advancePaidPoisha > 0 && (
                      <div className="flex justify-between gap-3 text-xs pt-1">
                        <span className="text-[var(--atelier-muted)]">
                          {locale === 'bn' ? 'যাচাইকৃত অগ্রিম' : 'Verified advance'}
                        </span>
                        <span className="font-semibold text-[#15803D] tabular-nums">
                          {formatPoishaToBdt(order.advancePaidPoisha, locale)}
                        </span>
                      </div>
                    )}

                    <div className="flex justify-between items-center gap-3 text-xs px-3.5 py-2.5 rounded-lg bg-[var(--atelier-bronze-soft)] border border-[var(--atelier-bronze)]/25">
                      <span className="font-medium text-[var(--atelier-ink)]">
                        {locale === 'bn'
                          ? 'ডেলিভারির সময় পরিশোধযোগ্য (COD)'
                          : 'Cash Collectable on Delivery'}
                      </span>
                      <span className="atelier-mono font-bold text-sm text-[var(--atelier-bronze)] tabular-nums">
                        {formatPoishaToBdt(order.codCollectablePoisha, locale)}
                      </span>
                    </div>
                  </div>
                </section>
              </div>

              {/* 4. Ordered Items Ledger */}
              <section className="bg-[var(--atelier-surface)] border border-[var(--atelier-border)] rounded-xl overflow-hidden">
                <div className="px-6 sm:px-7 py-4 border-b border-[var(--atelier-border)] flex items-baseline justify-between gap-3">
                  <h2 className="atelier-display text-lg font-semibold text-[var(--atelier-ink)]">
                    {locale === 'bn' ? 'অর্ডারকৃত পণ্যসমূহ' : 'Ordered Items'}
                  </h2>
                  <span className="text-xs text-[var(--atelier-muted)] tabular-nums">
                    {locale === 'bn'
                      ? `${formatLocaleNumber(order.items.length, locale)}টি আইটেম`
                      : `${order.items.length} items`}
                  </span>
                </div>

                <div className="divide-y divide-[var(--atelier-border)]">
                  {order.items.map((item, idx) => (
                    <div
                      key={idx}
                      className="px-6 sm:px-7 py-4 flex flex-wrap items-start justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <p className="text-sm font-semibold text-[var(--atelier-ink)]">
                          {localizedField(item, 'productNameBn', locale)}
                        </p>
                        <p className="text-xs text-[var(--atelier-muted)]">
                          {localizedField(item, 'variantTitleBn', locale)} ·{' '}
                          <span className="atelier-mono">SKU: {item.publicSku}</span> ·{' '}
                          {locale === 'bn' ? 'পরিমাণ:' : 'Qty:'}{' '}
                          <span className="tabular-nums">
                            {formatLocaleNumber(item.quantity, locale)}
                          </span>
                        </p>
                      </div>
                      <span className="atelier-display text-base font-semibold text-[var(--atelier-ink)] tabular-nums shrink-0">
                        {formatPoishaToBdt(item.lineSubtotalPoisha, locale)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </StorefrontShell>
  );
}
