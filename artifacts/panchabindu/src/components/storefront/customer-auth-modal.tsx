'use client';

import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Eye, EyeOff, Loader2, LogIn, ShieldCheck, UserPlus } from 'lucide-react';
import { ForgotPasswordForm } from '@/components/auth/forgot-password';
import { normalizeTotpCodeInput } from '@/components/security/two-factor-setup';
import { ResponsiveSheet } from '@/components/ui/responsive-sheet';
import { analyticsEnabled, getAnalyticsVisitorId, getConsent } from '@/lib/analytics/tracker';
import { fetchWithTimeout } from '@/lib/http/fetch-with-timeout';
import { useCustomerAuthModal } from '@/store/use-customer-auth-modal';
import { useLocaleStore } from '@/store/use-locale-store';

export function CustomerAuthModal() {
  const locale = useLocaleStore((s) => s.locale);
  const bn = locale === 'bn';
  const queryClient = useQueryClient();

  const isOpen = useCustomerAuthModal((s) => s.isOpen);
  const mode = useCustomerAuthModal((s) => s.mode);
  const onSuccess = useCustomerAuthModal((s) => s.onSuccess);
  const closeAuthModal = useCustomerAuthModal((s) => s.closeAuthModal);
  const setMode = useCustomerAuthModal((s) => s.setMode);
  const notifySessionChanged = useCustomerAuthModal((s) => s.notifySessionChanged);

  const [identifier, setIdentifier] = React.useState('');
  const [fullName, setFullName] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);

  const [mfaChallengeToken, setMfaChallengeToken] = React.useState<string | null>(null);
  const [totpCode, setTotpCode] = React.useState('');

  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!isOpen) {
      setError(null);
      setNotice(null);
      setMfaChallengeToken(null);
      setTotpCode('');
      setPassword('');
      setShowPassword(false);
    }
  }, [isOpen]);

  const switchMode = (nextMode: 'login' | 'register') => {
    setMode(nextMode);
    setError(null);
    setNotice(null);
    setMfaChallengeToken(null);
    setTotpCode('');
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);

    const analyticsVid = analyticsEnabled() ? getAnalyticsVisitorId() : null;
    const analyticsFields = analyticsVid
      ? {
          vid: analyticsVid,
          consentChoice:
            getConsent()?.choice === 'choose' ? ('choose' as const) : ('accept' as const),
        }
      : {};

    if (!mfaChallengeToken && mode === 'register') {
      if (fullName.trim().length < 2) {
        setError(
          bn
            ? 'পূর্ণ নাম কমপক্ষে ২ অক্ষরের হতে হবে।'
            : 'Full name must be at least 2 characters.',
        );
        return;
      }
      if (phone.trim().length < 10) {
        setError(
          bn ? 'সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।' : 'Enter a valid 11-digit mobile number.',
        );
        return;
      }
      if (password.length < 10) {
        setError(
          bn
            ? 'পাসওয়ার্ড কমপক্ষে ১০ অক্ষরের হতে হবে।'
            : 'Password must be at least 10 characters.',
        );
        return;
      }
    }

    if (!mfaChallengeToken && mode === 'login') {
      if (!identifier.trim() || !password) {
        setError(
          bn
            ? 'মোবাইল নম্বর বা ইমেইল এবং পাসওয়ার্ড দিন।'
            : 'Enter your mobile number or email and password.',
        );
        return;
      }
    }

    setBusy(true);
    try {
      const payload = mfaChallengeToken
        ? {
            action: 'verify_mfa_login',
            mfaChallengeToken,
            totpCode: normalizeTotpCodeInput(totpCode),
            ...analyticsFields,
          }
        : mode === 'register'
          ? {
              action: 'register',
              fullName: fullName.trim(),
              phone: phone.trim(),
              email: email.trim() || undefined,
              password,
              ...analyticsFields,
            }
          : {
              action: 'login',
              identifier: identifier.trim(),
              password,
              ...analyticsFields,
            };

      const res = await fetchWithTimeout('/api/account/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = (await res.json()) as {
        success?: boolean;
        requiresTotp?: boolean;
        mfaChallengeToken?: string;
        errorBn?: string;
        errorEn?: string;
      };

      if (data.requiresTotp && data.mfaChallengeToken) {
        setMfaChallengeToken(data.mfaChallengeToken);
        setTotpCode('');
        setNotice(
          data.errorBn ||
            (bn
              ? 'আপনার অথেনটিকেটর অ্যাপ থেকে ৬ সংখ্যার 2FA কোড দিন।'
              : 'Enter the 6-digit 2FA code from your authenticator app.'),
        );
        return;
      }

      if (!res.ok || !data.success) {
        setError(
          (bn ? data.errorBn : data.errorEn) ??
            data.errorBn ??
            (bn
              ? mode === 'register'
                ? 'অ্যাকাউন্ট তৈরি করা যায়নি। তথ্য যাচাই করুন।'
                : 'লগইন করা যায়নি। তথ্য যাচাই করুন।'
              : mode === 'register'
                ? 'Could not create account. Please check your details.'
                : 'Unable to sign in. Please check your credentials.'),
        );
        return;
      }

      queryClient.removeQueries({
        predicate: (query) =>
          query.queryKey[0] === 'page-data' && String(query.queryKey[1]).startsWith('/order-tracking'),
      });
      const successCallback = onSuccess;
      notifySessionChanged();
      closeAuthModal();
      successCallback?.();
    } catch {
      setError(bn ? 'নেটওয়ার্ক ত্রুটি। আবার চেষ্টা করুন।' : 'Network error. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ResponsiveSheet
      locale={locale}
      manageFocus
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) closeAuthModal();
      }}
      title={
        mfaChallengeToken
          ? bn
            ? 'টু-ফ্যাক্টর যাচাইকরণ (2FA)'
            : 'Two-factor verification'
          : mode === 'register'
            ? bn
              ? 'নতুন অ্যাকাউন্ট তৈরি করুন'
              : 'Create customer account'
            : bn
              ? 'আপনার অ্যাকাউন্টে সাইন ইন করুন'
              : 'Sign in to your account'
      }
      description={
        mfaChallengeToken
          ? bn
            ? 'নিরাপত্তার জন্য অথেনটিকেটর অ্যাপের কোডটি লিখুন।'
            : 'Enter the verification code from your authenticator app.'
          : bn
            ? 'অর্ডার ইতিহাস, সংরক্ষিত ঠিকানা, ইনভয়েস ডাউনলোড ও দ্রুত চেকআউট পেতে লগইন করুন।'
            : 'Access order history, saved addresses, invoice downloads, and faster checkout.'
      }
    >
      <div className="space-y-5">
        {!mfaChallengeToken && (
          <div
            role="tablist"
            aria-label={bn ? 'সাইন ইন বা সাইন আপ মোড' : 'Authentication mode'}
            className="grid grid-cols-2 gap-1.5 rounded-xl border border-border bg-surface p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => switchMode('login')}
              className={`min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-[var(--store-accent)] text-white shadow-sm'
                  : 'text-ink/75 hover:text-ink'
              }`}
            >
              <LogIn className="w-4 h-4" aria-hidden="true" />
              <span>{bn ? 'সাইন ইন' : 'Sign in'}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              onClick={() => switchMode('register')}
              className={`min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'bg-[var(--store-accent)] text-white shadow-sm'
                  : 'text-ink/75 hover:text-ink'
              }`}
            >
              <UserPlus className="w-4 h-4" aria-hidden="true" />
              <span>{bn ? 'সাইন আপ' : 'Create account'}</span>
            </button>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-danger/40 bg-danger/10 p-3 text-xs leading-relaxed text-danger"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-xl border border-[var(--store-accent)]/35 bg-surface p-3 text-xs leading-relaxed text-ink"
          >
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-[var(--store-accent)]" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mfaChallengeToken ? (
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-ink">
                {bn ? '৬ সংখ্যার 2FA কোড *' : '6-digit 2FA code *'}
              </span>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={totpCode}
                onChange={(e) => setTotpCode(normalizeTotpCodeInput(e.target.value))}
                placeholder="123456"
                required
                className="w-full min-h-[44px] rounded-xl border border-border bg-surface px-3.5 py-2 text-base md:text-sm font-mono tracking-widest text-ink focus:border-[var(--store-accent)] focus:bg-bg focus:outline-none"
              />
            </label>
          ) : mode === 'register' ? (
            <>
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-ink">
                  {bn ? 'আপনার পূর্ণ নাম *' : 'Full name *'}
                </span>
                <input
                  type="text"
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={bn ? 'যেমন: করিম আহমেদ' : 'e.g. Karim Ahmed'}
                  required
                  className="w-full min-h-[44px] rounded-xl border border-border bg-surface px-3.5 py-2 text-base md:text-sm text-ink focus:border-[var(--store-accent)] focus:bg-bg focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-ink">
                  {bn ? 'মোবাইল নম্বর (১১ ডিজিট) *' : 'Mobile number (11 digits) *'}
                </span>
                <input
                  type="tel"
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="017XXXXXXXX"
                  required
                  className="w-full min-h-[44px] rounded-xl border border-border bg-surface px-3.5 py-2 text-base md:text-sm text-ink focus:border-[var(--store-accent)] focus:bg-bg focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-ink">
                  {bn ? 'ইমেইল ঠিকানা (ঐচ্ছিক)' : 'Email address (optional)'}
                </span>
                <input
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full min-h-[44px] rounded-xl border border-border bg-surface px-3.5 py-2 text-base md:text-sm text-ink focus:border-[var(--store-accent)] focus:bg-bg focus:outline-none"
                />
              </label>
            </>
          ) : (
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-ink">
                {bn ? 'মোবাইল নম্বর বা ইমেইল *' : 'Mobile number or email *'}
              </span>
              <input
                type="text"
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="017XXXXXXXX / you@example.com"
                required
                className="w-full min-h-[44px] rounded-xl border border-border bg-surface px-3.5 py-2 text-base md:text-sm text-ink focus:border-[var(--store-accent)] focus:bg-bg focus:outline-none"
              />
            </label>
          )}

          {!mfaChallengeToken && (
            <div className="space-y-1.5">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-ink">
                  {bn ? 'পাসওয়ার্ড *' : 'Password *'}
                </span>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={
                      mode === 'register'
                        ? bn
                          ? 'কমপক্ষে ১০ অক্ষর (অক্ষর + সংখ্যা)'
                          : 'At least 10 chars (letters + numbers)'
                        : '••••••••••'
                    }
                    required
                    className="w-full min-h-[44px] rounded-xl border border-border bg-surface pl-3.5 pr-12 py-2 text-base md:text-sm text-ink focus:border-[var(--store-accent)] focus:bg-bg focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={
                      showPassword
                        ? bn
                          ? 'পাসওয়ার্ড লুকান'
                          : 'Hide password'
                        : bn
                          ? 'পাসওয়ার্ড দেখুন'
                          : 'Show password'
                    }
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 inline-flex items-center justify-center rounded-lg text-ink/70 hover:text-ink cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </label>
              {mode === 'register' && (
                <p className="text-[11px] leading-relaxed text-muted">
                  {bn
                    ? 'নিরাপত্তার জন্য কমপক্ষে ১০ অক্ষরে অক্ষর ও সংখ্যা ব্যবহার করুন (অথবা ১২+ অক্ষর)।'
                    : 'Use at least 10 characters with letters and numbers (or 12+ characters).'}
                </p>
              )}
            </div>
          )}

          <div className="flex flex-col gap-2 pt-1">
            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--store-accent)] px-4 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60 cursor-pointer"
            >
              {busy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>{bn ? 'যাচাই হচ্ছে…' : 'Please wait…'}</span>
                </>
              ) : mfaChallengeToken ? (
                <span>{bn ? 'কোড যাচাই করে প্রবেশ করুন' : 'Verify & sign in'}</span>
              ) : mode === 'register' ? (
                <span>{bn ? 'অ্যাকাউন্ট তৈরি করুন' : 'Create account'}</span>
              ) : (
                <span>{bn ? 'সাইন ইন করুন' : 'Sign in'}</span>
              )}
            </button>

            {mfaChallengeToken && (
              <button
                type="button"
                onClick={() => {
                  setMfaChallengeToken(null);
                  setTotpCode('');
                  setNotice(null);
                }}
                className="w-full min-h-[44px] rounded-xl border border-border bg-surface text-xs font-semibold text-ink hover:bg-bg cursor-pointer"
              >
                {bn ? 'পেছনে যান' : 'Back to sign in'}
              </button>
            )}
          </div>
        </form>

        {!mfaChallengeToken && mode === 'login' && (
          <div className="border-t border-border pt-3">
            <ForgotPasswordForm scope="customer" locale={locale} />
          </div>
        )}
      </div>
    </ResponsiveSheet>
  );
}
