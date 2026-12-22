'use client';

// src/components/vendor/vendor-client.tsx
// Minimalist 7-tab consignment vendor workspace governed by Admin permissions.
// Server contract: /api/vendor/* returns whitelisted DTOs only — no platform
// margin, no net profit, no customer PII, no unapproved reviews, no other vendor data.

import { ForgotPasswordForm } from '@/components/auth/forgot-password';
import { SupportPanel } from '@/components/vendor/support-panel';
import { KycPanel } from '@/components/vendor/kyc-panel';
import { AccountSecurity } from '@/components/security/account-security';
import { TwoFactorSetup, normalizeTotpCodeInput } from '@/components/security/two-factor-setup';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { PasswordStrengthChecklist } from '@/components/security/password-strength-checklist';
import { PASSWORD_MIN_LENGTH, validateStrongPassword } from '@/lib/security/password-policy';
import {
  AlertTriangle,
  Coins,
  Eye,
  EyeOff,
  LayoutDashboard,
  MessageSquare,
  Package,
  RefreshCw,
  ShieldCheck,
  Store,
  Wallet,
} from 'lucide-react';
import { useLocaleStore } from '@/store/use-locale-store';
import { localizedFetch } from '@/lib/i18n/localized-fetch';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { formatPoishaToBdt } from '@/lib/money';
import { Badge, Button, Card, Input, Skeleton } from '@/components/ui/primitives';
import { ResponsiveSheet } from '@/components/ui/responsive-sheet';
import { cn } from '@/lib/utils';
import {
  DashboardTab,
  EarningsTab,
  ProductsTab,
  ProfileTab,
  parseTaka,
} from '@/components/vendor/vendor-tabs';
import type {
  VendorWorkspaceDTO,
  VendorWorkspaceResponse,
} from '@/lib/vendor/vendor-types';

const vendorFetch = (input: RequestInfo | URL, init?: RequestInit) =>
  localizedFetch(input, init, 'admin');

const CSRF_KEY = 'bg_vendor_csrf_token';

export type VendorTabKey =
  | 'overview'
  | 'products'
  | 'earnings'
  | 'support'
  | 'profile';

interface TabDef {
  key: VendorTabKey;
  labelBn: string;
  labelEn: string;
  icon: React.ReactNode;
}

const TABS: TabDef[] = [
  { key: 'overview', labelBn: 'ড্যাশবোর্ড', labelEn: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4 shrink-0" aria-hidden="true" /> },
  { key: 'products', labelBn: 'পণ্য ও ইতিহাস', labelEn: 'Products & History', icon: <Package className="h-4 w-4 shrink-0" aria-hidden="true" /> },
  { key: 'earnings', labelBn: 'আর্নিং', labelEn: 'Earnings', icon: <Coins className="h-4 w-4 shrink-0" aria-hidden="true" /> },
  { key: 'support', labelBn: 'সহায়তা', labelEn: 'Support', icon: <MessageSquare className="h-4 w-4 shrink-0" aria-hidden="true" /> },
  { key: 'profile', labelBn: 'প্রোফাইল', labelEn: 'Profile', icon: <Store className="h-4 w-4 shrink-0" aria-hidden="true" /> },
];

export function VendorClient({ brand }: { brand?: { brandNameBn?: string; brandNameEn?: string; logoUrl?: string; faviconUrl?: string } }) {
  const locale = useLocaleStore((state) => state.adminLocale);
  const toggleLocale = useLocaleStore((state) => state.toggleAdminLocale);
  const bn = locale === 'bn';
  const t = useCallback((b: string, e: string) => (bn ? b : e), [bn]);
  const money = useCallback((p: number) => formatPoishaToBdt(p, locale), [locale]);
  const num = useCallback((v: number) => formatLocaleNumber(v, locale), [locale]);

  const marketName = brand ? (bn ? brand.brandNameBn || 'পঞ্চবিন্দু' : brand.brandNameEn || 'Panchabindu') : (bn ? 'পঞ্চবিন্দু' : 'Panchabindu');
  const marketLogo = brand ? (brand.logoUrl || brand.faviconUrl || '').trim() : '';

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const [workspace, setWorkspace] = useState<VendorWorkspaceDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<VendorTabKey>('overview');
  const [toast, setToast] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const [error, setError] = useState('');

  // Payout Drawer state
  const [payoutOpen, setPayoutOpen] = useState(false);
  const [payoutAmount, setPayoutAmount] = useState('');

  // Login form state
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [totp, setTotp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [totpLoginEnabled, setTotpLoginEnabled] = useState(false);
  const [authMeta, setAuthMeta] = useState<{
    twoFactorActive: boolean;
    require2fa: boolean;
    roleRequire2fa?: boolean;
    isBypassSession: boolean;
    username: string;
    displayNameBn: string;
    displayNameEn: string;
    email: string;
    phone: string;
  }>({
    twoFactorActive: false,
    require2fa: false,
    isBypassSession: false,
    username: '',
    displayNameBn: '',
    displayNameEn: '',
    email: '',
    phone: '',
  });
  const [enrollment, setEnrollment] = useState<{
    userId: string;
    uri: string;
    manualSecret: string;
    csrf: string;
    require2fa: boolean;
    mustChangePassword: boolean;
  } | null>(null);

  const csrfRef = useRef<string>('');
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const notify = useCallback((tone: 'success' | 'error', message: string) => {
    setToast({ tone, message });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast(null);
    }, 6000);
  }, []);

  const clearSessionState = useCallback(() => {
    try {
      window.sessionStorage.removeItem(CSRF_KEY);
    } catch {
      // ignore storage errors in restricted contexts
    }
    csrfRef.current = '';
    setWorkspace(null);
    setAuthMeta({
      twoFactorActive: false,
      require2fa: false,
      isBypassSession: false,
      username: '',
      displayNameBn: '',
      displayNameEn: '',
      email: '',
      phone: '',
    });
    setPayoutAmount('');
    setPayoutOpen(false);
    setTab('overview');
    setUsername('');
    setPassword('');
    setTotp('');
    setNewPassword('');
    setEnrollment(null);
    setToast(null);
  }, []);

  const refresh = useCallback(async () => {
    const response = await vendorFetch('/api/vendor/workspace', { cache: 'no-store' });
    if (response.status === 401 || response.status === 403) {
      clearSessionState();
      return null;
    }
    const data = (await response.json()) as VendorWorkspaceResponse;
    if (!response.ok || !data.success || !data.workspace) {
      clearSessionState();
      return null;
    }
    if (data.csrfToken) {
      csrfRef.current = data.csrfToken;
      try {
        window.sessionStorage.setItem(CSRF_KEY, data.csrfToken);
      } catch {
        // ignore storage errors
      }
    }
    setWorkspace(data.workspace);
    return data.workspace;
  }, [clearSessionState]);

  const syncAuthMeta = useCallback(async () => {
    try {
      const response = await vendorFetch('/api/admin/auth', { cache: 'no-store' });
      if (response.ok) {
        const data = (await response.json()) as {
          twoFactorLoginEnabled?: boolean;
          csrfToken?: string;
          isBypassSession?: boolean;
          user?: {
            username?: string;
            displayNameBn?: string;
            displayNameEn?: string;
            email?: string | null;
            phone?: string | null;
            require2fa?: boolean;
            roleRequire2fa?: boolean;
            twoFactorActive?: boolean;
          } | null;
        };
        if (data.csrfToken) {
          csrfRef.current = data.csrfToken;
          window.sessionStorage.setItem(CSRF_KEY, data.csrfToken);
        }
        setTotpLoginEnabled(data.twoFactorLoginEnabled === true);
        setAuthMeta({
          twoFactorActive: Boolean(data.user?.twoFactorActive),
          require2fa: Boolean(data.user?.require2fa),
          roleRequire2fa: typeof data.user?.roleRequire2fa === 'boolean' ? data.user.roleRequire2fa : undefined,
          isBypassSession: Boolean(data.isBypassSession),
          username: data.user?.username ?? '',
          displayNameBn: data.user?.displayNameBn ?? '',
          displayNameEn: data.user?.displayNameEn ?? '',
          email: data.user?.email ?? '',
          phone: data.user?.phone ?? '',
        });
      }
    } catch {
      setTotpLoginEnabled(true);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      await syncAuthMeta();
      try {
        const stored = window.sessionStorage.getItem(CSRF_KEY);
        if (stored) csrfRef.current = stored;
        await refresh();
        if (active) setError('');
      } catch {
        if (active) setError(t('নেটওয়ার্ক সমস্যা হয়েছে।', 'Network error.'));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [refresh, syncAuthMeta, t]);

  const send = useCallback(
    async (
      path: string,
      body: Record<string, unknown>,
      successMessage: { bn: string; en: string }
    ): Promise<boolean> => {
      setBusy(true);
      try {
        const csrf = csrfRef.current || window.sessionStorage.getItem(CSRF_KEY) || '';
        const response = await vendorFetch(path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(csrf ? { 'x-csrf-token': csrf } : {}) },
          body: JSON.stringify(body),
        });
        const data = (await response.json()) as { success?: boolean; errorBn?: string; errorEn?: string };
        if (!response.ok || !data.success) {
          notify('error', (bn ? data.errorBn : data.errorEn || data.errorBn) || t('কাজটি সম্পন্ন হয়নি।', 'The action failed.'));
          return false;
        }
        notify('success', bn ? successMessage.bn : successMessage.en);
        await refresh();
        return true;
      } catch {
        notify('error', t('নেটওয়ার্ক সমস্যা হয়েছে।', 'Network error.'));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [bn, notify, refresh, t]
  );

  async function handleLogin(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (enrollment && (enrollment.mustChangePassword || newPassword.length > 0)) {
      const strength = validateStrongPassword(newPassword, { username });
      if (!strength.valid) {
        setError(bn ? strength.errorBn : strength.errorEn);
        return;
      }
    }
    setBusy(true);
    try {
      const response = await vendorFetch('/api/admin/auth', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(enrollment ? { 'x-csrf-token': enrollment.csrf } : {}),
        },
        body: JSON.stringify(
          enrollment
            ? {
                action: 'complete_first_login',
                userId: enrollment.userId,
                currentPassword: password,
                ...(enrollment.mustChangePassword || newPassword.length > 0 ? { newPassword } : {}),
                totpCode: normalizeTotpCodeInput(totp),
              }
            : { action: 'login', username, password, totpCode: normalizeTotpCodeInput(totp) }
        ),
      });
      const data = (await response.json()) as {
        success?: boolean;
        errorBn?: string;
        requiresFirstLoginGate?: boolean;
        user?: { userId: string; roleSlug: string; require2fa?: boolean; mustChangePassword?: boolean };
        totpSetupUri?: string;
        totpManualSecret?: string;
        csrfToken?: string;
      };

      if (!response.ok || !data.success || data.user?.roleSlug !== 'vendor') {
        if (data.success && data.user?.roleSlug !== 'vendor') {
          await vendorFetch('/api/admin/auth', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(data.csrfToken ? { 'x-csrf-token': data.csrfToken } : {}),
            },
            body: JSON.stringify({ action: 'logout' }),
          });
          setError(t('এই লগইন অ্যাডমিন অ্যাকাউন্টের। ভেন্ডর অ্যাকাউন্ট দিয়ে প্রবেশ করুন।', 'This account is a staff account. Log in with a vendor account.'));
        } else {
          setError(data.errorBn || t('লগইন ব্যর্থ হয়েছে।', 'Vendor login failed.'));
        }
      } else if (data.requiresFirstLoginGate && data.user && data.csrfToken) {
        let extractedSecret = data.totpManualSecret || '';
        if (!extractedSecret && data.totpSetupUri) {
          try {
            extractedSecret = new URL(data.totpSetupUri).searchParams.get('secret') ?? '';
          } catch {
            extractedSecret = '';
          }
        }
        setEnrollment({
          userId: data.user.userId,
          uri: data.totpSetupUri || '',
          manualSecret: extractedSecret,
          csrf: data.csrfToken,
          require2fa: data.user.require2fa !== false,
          mustChangePassword: data.user.mustChangePassword !== false,
        });
        setTotp('');
        setError('');
      } else {
        if (data.csrfToken) {
          csrfRef.current = data.csrfToken;
          window.sessionStorage.setItem(CSRF_KEY, data.csrfToken);
        }
        setEnrollment(null);
        setPassword('');
        setTotp('');
        setNewPassword('');
        await syncAuthMeta();
        await refresh();
      }
    } catch {
      setError(t('নেটওয়ার্ক সমস্যা হয়েছে।', 'Network error.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    setBusy(true);
    try {
      const csrf = csrfRef.current || window.sessionStorage.getItem(CSRF_KEY) || '';
      const response = await vendorFetch('/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(csrf ? { 'x-csrf-token': csrf } : {}) },
        body: JSON.stringify({ action: 'logout' }),
      });
      if (response.ok) {
        clearSessionState();
      } else {
        notify('error', t('লগআউট ব্যর্থ হয়েছে।', 'Logout failed.'));
      }
    } catch {
      notify('error', t('নেটওয়ার্ক সমস্যা হয়েছে।', 'Network error.'));
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <main className="min-h-[100dvh] bg-bg px-4 py-10">
        <div className="mx-auto max-w-md space-y-3">
          <Skeleton className="h-10 w-2/3" />
          <Skeleton className="h-44 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      </main>
    );
  }

  if (!workspace) {
    return (
      <main lang={bn ? 'bn' : 'en'} className="auth-portal flex min-h-[100dvh] items-center px-4 py-12 sm:px-6">
        <div className="auth-tint auth-tint-a" aria-hidden="true" />
        <div className="auth-tint auth-tint-b" aria-hidden="true" />
        <div className="mx-auto w-full max-w-md space-y-6">
          <div data-auth-rise="1" className="flex items-start justify-between gap-3 border-b border-border pb-5">
            <div className="flex items-start gap-3">
              {marketLogo ? (
                <img
                  src={marketLogo}
                  alt={marketName}
                  width={40}
                  height={40}
                  referrerPolicy="no-referrer"
                  className="h-10 w-10 shrink-0 rounded-xl object-contain bg-white border border-border"
                />
              ) : (
                <div className="h-10 w-10 shrink-0 rounded-xl bg-ink text-bg flex items-center justify-center font-bold text-base">
                  প
                </div>
              )}
              <div>
                <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">{marketName} / VENDOR</p>
                <h1 className="auth-display text-2xl font-bold">{t('ভেন্ডর পোর্টাল', 'Vendor Portal')}</h1>
                <p className="mt-1 text-xs text-muted">{t('আপনার কনসাইনমেন্ট অ্যাকাউন্টে নিরাপদে প্রবেশ করুন', 'Secure access to your consignment workspace')}</p>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={toggleLocale}>
              {bn ? 'English' : 'বাংলা'}
            </Button>
          </div>

          <div data-auth-rise="2">
            <Card surface="surface" padding="md" className="auth-card space-y-5">
            <h2 className="flex items-center gap-2 text-sm font-bold">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              {enrollment
                ? t('প্রথম লগইন: পাসওয়ার্ড পরিবর্তন ও 2FA', 'First login: password change & 2FA')
                : t('ভেন্ডর লগইন', 'Vendor login')}
            </h2>

            <form onSubmit={handleLogin} className="space-y-3">
              {!enrollment && (
                <Input
                  label={t('ইউজারনেম', 'Username')}
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              )}
              <div className="relative">
                <Input
                  type={showLoginPassword ? 'text' : 'password'}
                  label={enrollment ? t('বর্তমান পাসওয়ার্ড', 'Current password') : t('পাসওয়ার্ড', 'Password')}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button type="button" onClick={() => setShowLoginPassword((value) => !value)}
                  aria-label={showLoginPassword ? t('পাসওয়ার্ড লুকান', 'Hide password') : t('পাসওয়ার্ড দেখুন', 'Show password')}
                  className="absolute bottom-0 right-1 flex h-11 w-11 items-center justify-center rounded-md text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">
                  {showLoginPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                </button>
              </div>
              <TwoFactorSetup
                open={Boolean(enrollment && enrollment.require2fa && enrollment.uri)}
                setupUri={enrollment?.uri ?? ''}
                manualSecret={enrollment?.manualSecret}
                locale={locale}
                qrSize={136}
                showVerificationForm={false}
              />
              {enrollment && enrollment.mustChangePassword && (
                <div className="space-y-2">
                  <div className="relative">
                    <Input
                      type={showNewPassword ? 'text' : 'password'}
                      label={t('নতুন পাসওয়ার্ড (১২+ অক্ষর)', 'New password (12+ chars)')}
                      autoComplete="new-password"
                      minLength={PASSWORD_MIN_LENGTH}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((v) => !v)}
                      aria-label={showNewPassword ? t('লুকান', 'Hide') : t('দেখুন', 'Show')}
                      className="absolute right-1 bottom-0.5 w-11 h-11 flex items-center justify-center text-muted hover:text-ink cursor-pointer"
                    >
                      {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <PasswordStrengthChecklist
                    password={newPassword}
                    username={username}
                    locale={locale}
                  />
                </div>
              )}
              {totpLoginEnabled && (!enrollment || enrollment.require2fa) && (
                <Input
                  label={t('অথেনটিকেটর বা রিকভারি কোড (2FA চালু থাকলে)', 'Authenticator or recovery code (if 2FA enabled)')}
                  autoComplete="one-time-code"
                  value={totp}
                  onChange={(e) => setTotp(normalizeTotpCodeInput(e.target.value))}
                  required={Boolean(enrollment?.require2fa)}
                />
              )}
              {error && (
                <p role="alert" className="text-xs font-medium text-danger">
                  {error}
                </p>
              )}
              <Button type="submit" variant="primary" size="lg" isLoading={busy} className="w-full">
                {enrollment
                  ? enrollment.mustChangePassword
                    ? t('পাসওয়ার্ড সংরক্ষণ করুন', 'Save password')
                    : t('2FA সক্রিয় করে প্রবেশ করুন', 'Enable 2FA & Sign In')
                  : t('লগইন', 'Log in')}
              </Button>
            </form>
            {!enrollment && (
              <ForgotPasswordForm scope="staff" hintRole="vendor" locale={bn ? 'bn' : 'en'} />
            )}
            <p className="border-t border-border pt-4 text-[11px] leading-relaxed text-muted">
              {t(
                'ভেন্ডর অ্যাকাউন্ট শুধুমাত্র এই প্যানেলে প্রবেশ করতে পারে; অ্যাডমিন ওয়ার্কস্পেস নয়।',
                'Vendor accounts can only reach this panel, never the admin workspace.'
              )}
            </p>
            </Card>
          </div>
        </div>
      </main>
    );
  }

  const { profile, capabilities, escrow, counters, rules } = workspace;
  const holdDays = profile.escrowHoldDaysOverride ?? rules.globalEscrowHoldDays;

  const payoutPoisha = parseTaka(payoutAmount);
  const payoutBelowMin = payoutPoisha !== null && payoutPoisha < rules.minPayoutRequestPoisha;
  const payoutOverBalance = payoutPoisha !== null && payoutPoisha > escrow.withdrawablePoisha;

  const openPayoutDrawer = () => {
    if (escrow.withdrawablePoisha >= rules.minPayoutRequestPoisha && !payoutAmount) {
      setPayoutAmount(String(Math.floor(escrow.withdrawablePoisha / 100)));
    }
    setPayoutOpen(true);
  };

  return (
    <div lang={bn ? 'bn' : 'en'} className="min-h-[100dvh] bg-bg text-ink">
      <header className="sticky top-0 z-30 border-b border-border bg-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-3 py-3 sm:px-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-sm font-bold tracking-tight">
                {bn ? profile.businessNameBn : profile.businessNameEn}
              </p>
              <Badge status={profile.status === 'active' ? 'success' : profile.status === 'suspended' ? 'danger' : 'warning'}>
                {profile.status === 'active'
                  ? t('সক্রিয়', 'Active')
                  : profile.status === 'suspended'
                  ? t('স্থগিত', 'Suspended')
                  : profile.status}
              </Badge>
            </div>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted tabular-nums">
              <span className="font-mono">{profile.vendorCode}</span>
              <span aria-hidden="true">·</span>
              <span>
                {t('হোল্ড পিরিয়ড', 'Escrow hold')}: {num(holdDays)} {t('দিন', 'days')}
              </span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {capabilities.canRequestPayout && (
              <Button
                variant="primary"
                size="sm"
                className="whitespace-nowrap shrink-0"
                leftIcon={<Wallet className="h-4 w-4" aria-hidden="true" />}
                onClick={openPayoutDrawer}
              >
                {t('পেআউট অনুরোধ', 'Request Payout')}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => setTab('profile')}
              className="whitespace-nowrap shrink-0"
              leftIcon={
                <ShieldCheck
                  className={cn('h-4 w-4', authMeta.twoFactorActive ? 'text-success' : 'text-warning')}
                  aria-hidden="true"
                />
              }
            >
              {authMeta.twoFactorActive ? t('2FA সক্রিয় · প্রোফাইল', '2FA Active · Profile') : t('2FA সেটআপ', 'Set up 2FA')}
            </Button>
            <Button
              variant="outline"
              size="icon"
              onClick={() => void refresh()}
              aria-label={t('রিফ্রেশ', 'Refresh')}
              className="shrink-0"
            >
              <RefreshCw className={cn('h-4 w-4', busy && 'animate-spin')} aria-hidden="true" />
            </Button>
            <Button variant="outline" size="sm" onClick={toggleLocale} className="whitespace-nowrap shrink-0">
              {bn ? 'English' : 'বাংলা'}
            </Button>
            {csrfRef.current !== 'bypass-vendor-csrf-token' && (
              <Button variant="outline" size="sm" onClick={() => void handleLogout()} isLoading={busy} className="whitespace-nowrap shrink-0">
                {t('লগআউট', 'Log out')}
              </Button>
            )}
          </div>
        </div>

        <nav aria-label={t('ভেন্ডর প্যানেল মেনু', 'Vendor panel navigation')} className="mx-auto max-w-6xl overflow-x-auto px-3 sm:px-4">
          <ul className="flex min-w-max gap-1.5 pb-2.5">
            {TABS.map((item) => {
              const active = item.key === tab;
              const badge =
                item.key === 'products'
                  ? counters.lowStockVariants
                  : item.key === 'earnings'
                  ? counters.pendingPayouts + counters.openOrders
                  : item.key === 'support'
                  ? counters.openSupportTickets
                  : 0;
              return (
                <li key={item.key}>
                  <button
                    type="button"
                    onClick={() => setTab(item.key)}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-md)] border px-3 text-xs font-semibold transition-colors cursor-pointer',
                      active ? 'border-ink bg-ink text-bg' : 'border-border bg-bg text-ink hover:bg-surface'
                    )}
                  >
                    {item.icon}
                    {bn ? item.labelBn : item.labelEn}
                    {badge > 0 && (
                      <span
                        className={cn(
                          'ml-0.5 inline-flex min-w-[18px] justify-center rounded-full border px-1 text-[10px] font-bold tabular-nums',
                          active ? 'border-bg text-bg' : 'border-warning text-warning'
                        )}
                      >
                        {num(badge)}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-3 py-4 sm:px-4 sm:py-6">
        {profile.restrictionNoteBn && (
          <div role="status" className="flex items-start gap-2 rounded-[var(--radius-md)] border border-warning bg-surface p-3 text-xs">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <p className="text-ink">
              <span className="font-semibold">{t('অ্যাডমিন নোট', 'Admin note')}: </span>
              {profile.restrictionNoteBn}
            </p>
          </div>
        )}

        {tab === 'overview' && (
          <DashboardTab
            workspace={workspace}
            onNavigate={setTab}
            onOpenPayout={openPayoutDrawer}
            t={t}
            num={num}
            money={money}
            bn={bn}
          />
        )}
        {tab === 'products' && (
          <ProductsTab workspace={workspace} send={send} busy={busy} t={t} num={num} money={money} bn={bn} />
        )}
        {tab === 'earnings' && (
          <EarningsTab workspace={workspace} onOpenPayout={openPayoutDrawer} t={t} num={num} money={money} bn={bn} />
        )}
        {tab === 'support' && <SupportPanel locale={locale} mode="vendor" />}
        {tab === 'profile' && (
          <div className="space-y-6">
            <ProfileTab
              workspace={workspace}
              send={send}
              busy={busy}
              t={t}
              num={num}
              money={money}
              bn={bn}
            />
            <KycPanel locale={locale} mode="vendor" />
            <AccountSecurity
              locale={locale}
              mode="staff"
              csrfKey={CSRF_KEY}
              defaultOpen
              accountLabel={authMeta.username ? `@${authMeta.username}` : profile.vendorCode}
              initialDisplayNameBn={authMeta.displayNameBn || profile.ownerNameBn}
              initialDisplayNameEn={authMeta.displayNameEn || profile.ownerNameBn}
              initialEmail={authMeta.email}
              initialPhone={authMeta.phone}
              initialTotpActive={authMeta.twoFactorActive}
              mandatory2fa={Boolean(authMeta.roleRequire2fa ?? (authMeta.require2fa && !authMeta.twoFactorActive))}
              isBypassSession={authMeta.isBypassSession}
              onProfileUpdated={async () => {
                await syncAuthMeta();
                await refresh();
              }}
              onSecurityChanged={async ({ csrfToken }) => {
                if (csrfToken) {
                  csrfRef.current = csrfToken;
                  try {
                    window.sessionStorage.setItem(CSRF_KEY, csrfToken);
                  } catch {
                    // ignore storage errors
                  }
                }
                await syncAuthMeta();
                await refresh();
              }}
            />
          </div>
        )}

        <footer className="border-t border-border pt-3 text-[11px] text-muted">
          {t(
            'ক্যাটালগ মূল্য, স্টক গ্রহণ ও কাস্টমার তথ্য অ্যাডমিন দ্বারা পরিচালিত ও সুরক্ষিত। আপনার নিজের ক্রয়মূল্য, স্টক ও ৭ দিনের এসক্রো পেআউট বিবরণ এখানে স্বচ্ছভাবে প্রদর্শিত হয়।',
            'Catalog pricing, stock receiving, and customer privacy are governed by Admin. Your supplier prices, receiving history, and 7-day escrow settlements remain transparent here.'
          )}
        </footer>
      </main>

      <ResponsiveSheet
        open={payoutOpen}
        onOpenChange={setPayoutOpen}
        title={t('পেআউট অনুরোধ করুন', 'Request Payout')}
        description={t(
          'উত্তোলনযোগ্য (Available) ব্যালেন্স থেকে টাকা তোলার অনুরোধ পাঠান। অ্যাডমিন অনুমোদনের পর পেমেন্ট সম্পন্ন হবে।',
          'Submit a payout request from your Available balance. Funds are disbursed after admin approval.'
        )}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="rounded-[var(--radius-md)] border border-border bg-surface p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                {t('উত্তোলনযোগ্য ব্যালেন্স', 'Withdrawable balance')}
              </p>
              <p className="mt-1 text-lg font-bold tabular-nums text-success">
                {money(escrow.withdrawablePoisha)}
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-border bg-surface p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                {t('পেআউট অ্যাকাউন্ট', 'Payout account')}
              </p>
              <p className="mt-1 text-sm font-bold text-ink">{profile.payoutMethodBn}</p>
              <p className="font-mono text-xs text-muted">{profile.payoutAccountMasked}</p>
            </div>
          </div>

          <p className="text-xs text-muted tabular-nums">
            {t('সর্বনিম্ন অনুরোধ সীমা', 'Minimum payout request')}:{' '}
            <span className="font-semibold text-ink">{money(rules.minPayoutRequestPoisha)}</span>
            {' · '}
            {t('হোল্ডে থাকা', 'Locked in 7-day hold')}:{' '}
            <span className="font-semibold text-ink">{money(escrow.lockedPoisha)}</span>
          </p>

          {!capabilities.canRequestPayout ? (
            <div role="status" className="flex items-start gap-2 rounded-[var(--radius-md)] border border-warning bg-surface p-3 text-xs">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
              <p className="text-ink">
                {t(
                  'পেআউট অনুরোধের সুবিধা বর্তমানে অ্যাডমিন কর্তৃক সীমাবদ্ধ রয়েছে। প্রয়োজনে সাপোর্টে বার্তা পাঠান।',
                  'Payout requests are currently restricted by Admin. Contact Support if needed.'
                )}
              </p>
            </div>
          ) : (
            <form
              className="space-y-3"
              onSubmit={async (event) => {
                event.preventDefault();
                if (payoutPoisha === null || payoutBelowMin || payoutOverBalance) return;
                const ok = await send(
                  '/api/vendor/payouts',
                  { requestedAmountPoisha: payoutPoisha },
                  {
                    bn: 'পেআউট অনুরোধ জমা হয়েছে; অ্যাডমিন অনুমোদনের অপেক্ষায়।',
                    en: 'Payout request submitted and awaiting admin approval.',
                  }
                );
                if (ok) {
                  setPayoutAmount('');
                  setPayoutOpen(false);
                }
              }}
            >
              <label className="block space-y-1 text-xs font-medium">
                <span>{t('টাকার পরিমাণ (৳)', 'Amount (৳)')}</span>
                <input
                  className="w-full min-h-[44px] rounded-[var(--radius-md)] border border-border bg-bg px-3 py-2 text-base md:text-sm tabular-nums text-ink focus:outline-2 focus:outline-offset-0 focus:outline-ink"
                  inputMode="decimal"
                  value={payoutAmount}
                  onChange={(e) => setPayoutAmount(e.target.value)}
                  placeholder={String(rules.minPayoutRequestPoisha / 100)}
                  required
                />
              </label>

              {payoutBelowMin && (
                <p role="alert" className="text-xs text-danger">
                  {t(
                    `সর্বনিম্ন ${money(rules.minPayoutRequestPoisha)} অনুরোধ করা যাবে।`,
                    `Minimum request is ${money(rules.minPayoutRequestPoisha)}.`
                  )}
                </p>
              )}
              {payoutOverBalance && (
                <p role="alert" className="text-xs text-danger">
                  {t(
                    'উত্তোলনযোগ্য ব্যালেন্সের বেশি অনুরোধ করা যাবে না।',
                    'Cannot exceed your withdrawable balance.'
                  )}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-2">
                <Button
                  type="submit"
                  variant="primary"
                  isLoading={busy}
                  disabled={payoutPoisha === null || payoutBelowMin || payoutOverBalance}
                  className="min-h-[44px]"
                >
                  {t('পেআউট অনুরোধ পাঠান', 'Submit Payout Request')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setPayoutOpen(false);
                    setTab('earnings');
                  }}
                  className="min-h-[44px]"
                >
                  {t('পূর্ণ পেআউট ইতিহাস দেখুন', 'View Payout History')}
                </Button>
              </div>
            </form>
          )}
        </div>
      </ResponsiveSheet>

      {toast && (
        <div
          role="alert"
          className={cn(
            'fixed inset-x-3 bottom-3 z-40 mx-auto flex max-w-lg items-start gap-3 rounded-[var(--radius-md)] border bg-surface p-3',
            toast.tone === 'success' ? 'border-success' : 'border-danger'
          )}
        >
          <p className="flex-1 text-xs text-ink">{toast.message}</p>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label={t('বন্ধ করুন', 'Dismiss')}
            className="min-h-[44px] min-w-[44px] rounded-[var(--radius-sm)] border border-border text-xs text-muted cursor-pointer"
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
