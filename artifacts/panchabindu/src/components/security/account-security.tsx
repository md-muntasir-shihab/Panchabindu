'use client';

import * as React from 'react';
import {
  TwoFactorSetup,
  extractTotpSecretFromUri,
  normalizeTotpCodeInput,
} from '@/components/security/two-factor-setup';
import { PasswordStrengthChecklist } from '@/components/security/password-strength-checklist';
import { PASSWORD_MIN_LENGTH, validateStrongPassword } from '@/lib/security/password-policy';
import {
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  UserCheck,
} from 'lucide-react';

type Action =
  | 'start_mfa'
  | 'enable_mfa'
  | 'disable_mfa'
  | 'change_password'
  | 'update_profile';

export interface AccountSecurityProps {
  locale: 'bn' | 'en';
  mode?: 'staff' | 'customer';
  csrfKey?: string;
  accountLabel?: string;
  initialDisplayNameBn?: string;
  initialDisplayNameEn?: string;
  initialEmail?: string;
  initialPhone?: string;
  initialTotpActive?: boolean;
  mandatory2fa?: boolean;
  isBypassSession?: boolean;
  embedded?: boolean;
  defaultOpen?: boolean;
  showProfileNameForm?: boolean;
  showPasswordChange?: boolean;
  onProfileUpdated?: () => void | Promise<void>;
  onSecurityChanged?: (info: { totpActive?: boolean; csrfToken?: string }) => void | Promise<void>;
}

/**
 * Shared self-service Profile, Password & Open-Source RFC 6238 TOTP 2FA module.
 * Works across Admin/Staff, Vendor, and Customer profiles using free open-source
 * TOTP authenticators (Aegis, Ente Auth, 2FAS, Google Authenticator) with zero
 * third-party paid SMS/email dependencies.
 */
export function AccountSecurity({
  locale,
  mode = 'staff',
  csrfKey = 'bg_admin_csrf_token',
  accountLabel,
  initialDisplayNameBn = '',
  initialDisplayNameEn = '',
  initialEmail = '',
  initialPhone = '',
  initialTotpActive = false,
  mandatory2fa = false,
  isBypassSession = false,
  embedded = false,
  defaultOpen = false,
  showProfileNameForm = true,
  showPasswordChange = true,
  onProfileUpdated,
  onSecurityChanged,
}: AccountSecurityProps) {
  const [displayNameBn, setDisplayNameBn] = React.useState(initialDisplayNameBn);
  const [displayNameEn, setDisplayNameEn] = React.useState(initialDisplayNameEn);
  const [email, setEmail] = React.useState(initialEmail);
  const [phone, setPhone] = React.useState(initialPhone);
  const [password, setPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [confirmNewPassword, setConfirmNewPassword] = React.useState('');
  const [showPasswords, setShowPasswords] = React.useState(false);

  const [totpActive, setTotpActive] = React.useState(initialTotpActive);
  const [code, setCode] = React.useState('');
  const [setupUri, setSetupUri] = React.useState('');
  const [manualSecret, setManualSecret] = React.useState('');
  const [copiedBackup, setCopiedBackup] = React.useState(false);
  const [disablePanelOpen, setDisablePanelOpen] = React.useState(false);

  const [recovery, setRecovery] = React.useState<string[]>([]);
  const [sessionEnded, setSessionEnded] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const currentPasswordRef = React.useRef<HTMLInputElement | null>(null);
  const totpInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    setDisplayNameBn(initialDisplayNameBn);
  }, [initialDisplayNameBn]);

  React.useEffect(() => {
    setDisplayNameEn(initialDisplayNameEn);
  }, [initialDisplayNameEn]);

  React.useEffect(() => {
    setEmail(initialEmail);
  }, [initialEmail]);

  React.useEffect(() => {
    setPhone(initialPhone);
  }, [initialPhone]);

  React.useEffect(() => {
    setTotpActive(initialTotpActive);
  }, [initialTotpActive]);

  const t = React.useCallback((bn: string, en: string) => (locale === 'bn' ? bn : en), [locale]);
  const endpoint = mode === 'customer' ? '/api/account/orders' : '/api/admin/auth';
  const needsPasswordForMfa = !isBypassSession;

  async function handleCopyBackup(text: string) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedBackup(true);
      window.setTimeout(() => setCopiedBackup(false), 1800);
    } catch {
      setFeedback({
        type: 'error',
        text: t('ক্লিপবোর্ডে কপি করা যায়নি; ম্যানুয়ালি সিলেক্ট করে কপি করুন।', 'Could not copy automatically; please select and copy manually.'),
      });
    }
  }

  function handleDownloadBackupCodes() {
    if (recovery.length === 0) return;
    const header = [
      'Panchabindu — 2FA Recovery Backup Codes',
      accountLabel ? `Account: ${accountLabel}` : null,
      `Generated: ${new Date().toISOString()}`,
      'Each code works only once. Keep this file offline in a safe place.',
      '----------------------------------------',
      ...recovery,
    ]
      .filter(Boolean)
      .join('\n');
    const blob = new Blob([header], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'panchabindu-2fa-backup-codes.txt';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function send(action: Action, options?: { rotate?: boolean }) {
    if (action === 'update_profile') {
      if (displayNameBn.trim().length < 2) {
        setFeedback({
          type: 'error',
          text: t('প্রদর্শিত নাম কমপক্ষে ২ অক্ষরের হতে হবে।', 'Display name must be at least 2 characters.'),
        });
        return;
      }
    }

    if (action === 'change_password') {
      if (!password) {
        setFeedback({
          type: 'error',
          text: t('বর্তমান পাসওয়ার্ড দিন।', 'Enter your current password.'),
        });
        currentPasswordRef.current?.focus();
        return;
      }
      if (mode === 'customer') {
        if (newPassword.trim().length < 10) {
          setFeedback({
            type: 'error',
            text: t('নতুন পাসওয়ার্ড কমপক্ষে ১০ অক্ষরের হতে হবে।', 'New password must be at least 10 characters.'),
          });
          return;
        }
      } else {
        const cleanLabel = accountLabel?.replace(/^@/, '') || undefined;
        const strength = validateStrongPassword(newPassword, {
          username: cleanLabel,
          email: email || undefined,
        });
        if (!strength.valid) {
          setFeedback({
            type: 'error',
            text: locale === 'bn' ? strength.errorBn : strength.errorEn,
          });
          return;
        }
      }
      if (newPassword !== confirmNewPassword) {
        setFeedback({
          type: 'error',
          text: t('নতুন পাসওয়ার্ড ও কনফার্ম পাসওয়ার্ড মিলছে না।', 'New passwords do not match.'),
        });
        return;
      }
    }

    if (action === 'disable_mfa' && mandatory2fa) {
      setFeedback({
        type: 'error',
        text: t(
          'এই অ্যাকাউন্টের জন্য Two-Factor Authentication বাধ্যতামূলক; বন্ধ করা যাবে না।',
          'Two-Factor Authentication is mandatory for this account and cannot be disabled.'
        ),
      });
      return;
    }

    if (
      (action === 'start_mfa' || action === 'enable_mfa' || action === 'disable_mfa') &&
      needsPasswordForMfa &&
      !password.trim()
    ) {
      setFeedback({
        type: 'error',
        text: t('নিরাপত্তা যাচাইয়ের জন্য আপনার বর্তমান পাসওয়ার্ড দিন।', 'Enter your current password to authorize this 2FA change.'),
      });
      currentPasswordRef.current?.focus();
      return;
    }

    if ((action === 'enable_mfa' || action === 'disable_mfa') && !normalizeTotpCodeInput(code)) {
      setFeedback({
        type: 'error',
        text: t('অথেনটিকেটর অ্যাপ থেকে ৬-ডিজিট কোড দিন।', 'Enter the 6-digit code from your authenticator app.'),
      });
      totpInputRef.current?.focus();
      return;
    }

    setBusy(true);
    setFeedback(null);
    try {
      let csrf = mode === 'staff' ? window.sessionStorage.getItem(csrfKey) || '' : '';
      if (mode === 'staff' && !csrf) {
        try {
          const authRes = await fetch('/api/admin/auth', {
            cache: 'no-store',
            credentials: 'include',
          });
          if (authRes.ok) {
            const authData = (await authRes.json()) as { csrfToken?: string };
            if (authData.csrfToken) {
              csrf = authData.csrfToken;
              window.sessionStorage.setItem(csrfKey, authData.csrfToken);
            }
          }
        } catch {
          // Proceed and let the primary request surface any auth/network error.
        }
      }
      const normalizedCode = normalizeTotpCodeInput(code);
      const payload =
        action === 'update_profile'
          ? {
              action,
              displayNameBn: displayNameBn.trim(),
              displayNameEn: displayNameEn.trim() || displayNameBn.trim(),
              ...(email.trim() ? { email: email.trim() } : {}),
              phone: phone.trim() || null,
            }
          : {
              action,
              ...(password ? { currentPassword: password } : {}),
              ...(action === 'change_password' ? { newPassword } : {}),
              ...(action === 'enable_mfa' || action === 'disable_mfa' || (action === 'change_password' && normalizedCode)
                ? { totpCode: normalizedCode }
                : {}),
              ...(action === 'start_mfa' && options?.rotate ? { rotate: true } : {}),
            };

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (csrf) headers['x-csrf-token'] = csrf;

      const response = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify(payload),
      });
      const data = (await response.json()) as {
        success?: boolean;
        errorBn?: string;
        errorEn?: string;
        setupUri?: string;
        manualSecret?: string;
        recoveryBackupCodes?: string[];
        sessionRevoked?: boolean;
        sessionRotated?: boolean;
        csrfToken?: string;
        twoFactorActive?: boolean;
        totpEnabled?: boolean;
      };

      if (!response.ok || !data.success) {
        setFeedback({
          type: 'error',
          text:
            (locale === 'bn' ? data.errorBn : data.errorEn || data.errorBn) ||
            t('কাজটি সম্পন্ন হয়নি।', 'The action failed.'),
        });
        return;
      }

      if (mode === 'staff' && data.csrfToken && typeof window !== 'undefined') {
        window.sessionStorage.setItem(csrfKey, data.csrfToken);
      }

      if (action === 'update_profile') {
        setFeedback({
          type: 'success',
          text: t('আপনার প্রোফাইল তথ্য ও রিকভারি ইমেইল সংরক্ষিত হয়েছে।', 'Your profile and recovery details have been updated.'),
        });
        await onProfileUpdated?.();
        return;
      }

      if (action === 'start_mfa' && data.setupUri) {
        const extracted = data.manualSecret || extractTotpSecretFromUri(data.setupUri);
        setSetupUri(data.setupUri);
        setManualSecret(extracted);
        setDisablePanelOpen(false);
        setCode('');
        setFeedback({
          type: 'success',
          text: t(
            'ফ্রি অথেনটিকেটর অ্যাপে QR স্ক্যান করুন অথবা ম্যানুয়াল কী কপি করে ৬-ডিজিট কোড দিন।',
            'Scan the QR code or copy the manual key into a free authenticator app, then enter the 6-digit code.',
          ),
        });
        return;
      }

      if (action === 'enable_mfa') {
        const codes = data.recoveryBackupCodes || [];
        setRecovery(codes);
        setTotpActive(true);
        setSetupUri('');
        setManualSecret('');
        setPassword('');
        setCode('');
        setDisablePanelOpen(false);
        const ended = Boolean(data.sessionRevoked && !data.sessionRotated && !isBypassSession && mode === 'staff');
        setSessionEnded(ended);
        setFeedback({
          type: 'success',
          text: t('Two-Factor Authentication (2FA) সফলভাবে চালু হয়েছে। নিচের ব্যাকআপ কোডগুলো সংরক্ষণ করুন।', 'Two-Factor Authentication (2FA) is now active. Save your backup codes below.'),
        });
        if (!ended) {
          await onSecurityChanged?.({ totpActive: true, csrfToken: data.csrfToken });
          await onProfileUpdated?.();
        }
        return;
      }

      if (action === 'disable_mfa') {
        setTotpActive(false);
        setRecovery([]);
        setSetupUri('');
        setManualSecret('');
        setPassword('');
        setCode('');
        setDisablePanelOpen(false);
        const ended = Boolean(data.sessionRevoked && !data.sessionRotated && !isBypassSession && mode === 'staff');
        setSessionEnded(ended);
        setFeedback({
          type: 'success',
          text: t('2FA বন্ধ করা হয়েছে। প্রয়োজনে যেকোনো সময় আবার চালু করতে পারবেন।', '2FA has been disabled. You can re-enable it anytime.'),
        });
        if (!ended) {
          await onSecurityChanged?.({ totpActive: false, csrfToken: data.csrfToken });
          await onProfileUpdated?.();
        }
        return;
      }

      if (action === 'change_password') {
        setPassword('');
        setNewPassword('');
        setConfirmNewPassword('');
        setCode('');
        setSessionEnded(true);
        setFeedback({
          type: 'success',
          text: t('পাসওয়ার্ড পরিবর্তিত হয়েছে।', 'Password updated.'),
        });
      }
    } catch {
      setFeedback({
        type: 'error',
        text: t('নেটওয়ার্ক সমস্যা হয়েছে। আবার চেষ্টা করুন।', 'Network error. Please try again.'),
      });
    } finally {
      setBusy(false);
    }
  }

  const inputClass =
    'w-full min-h-[44px] rounded-[var(--radius-sm)] border border-border bg-bg px-3 py-2 text-base md:text-sm text-ink focus:outline-none focus:border-ink';

  const bodyContent = (
    <div className="space-y-5">
      {/* Recovery codes banner after 2FA enrollment (or session-ended banner after password change) */}
      {(recovery.length > 0 || sessionEnded) && (
        <div className="space-y-3 rounded-[var(--radius-md)] border border-border bg-bg p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold text-sm text-ink flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              <span>
                {recovery.length > 0
                  ? t('2FA রিকভারি ব্যাকআপ কোড (একবার ব্যবহারযোগ্য)', '2FA Recovery Backup Codes (Single-Use)')
                  : t('নিরাপত্তা পরিবর্তনের জন্য সেশন আপডেট হয়েছে।', 'Session updated after security change.')}
              </span>
            </p>
            {recovery.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyBackup(recovery.join('\n'))}
                  className="min-h-[38px] px-3 py-1.5 rounded-[var(--radius-sm)] border border-border bg-surface text-xs font-medium text-ink hover:border-ink inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedBackup ? <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                  <span>{copiedBackup ? t('কপি হয়েছে', 'Copied') : t('সব কপি', 'Copy all')}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadBackupCodes}
                  className="min-h-[38px] px-3 py-1.5 rounded-[var(--radius-sm)] border border-border bg-surface text-xs font-medium text-ink hover:border-ink inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('ডাউনলোড (.txt)', 'Download .txt')}</span>
                </button>
              </div>
            )}
          </div>

          {recovery.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
                {t(
                  'ফোন হারিয়ে গেলে এই কোডগুলোর যেকোনো একটি দিয়ে লগইন করতে পারবেন। প্রতিটি কোড একবার ব্যবহার করা যায় এবং আর দেখানো হবে না।',
                  'Store these offline. If you lose your authenticator app, each code lets you sign in once. They will not be shown again.',
                )}
              </p>
              <ul className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs">
                {recovery.map((c) => (
                  <li
                    key={c}
                    className="px-2.5 py-2 rounded-[var(--radius-sm)] border border-border bg-surface text-ink text-center select-all"
                  >
                    {c}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {sessionEnded ? (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-xs text-muted">
                {t(
                  'সব ডিভাইসের পুরোনো সেশন বন্ধ হয়েছে। নতুন করে লগইন করুন।',
                  'Previous sessions were revoked for security. Please sign in again.',
                )}
              </p>
              <button
                className="min-h-[44px] px-4 py-2 rounded-[var(--radius-sm)] bg-ink text-bg font-semibold text-xs cursor-pointer hover:opacity-90"
                type="button"
                onClick={() => window.location.reload()}
              >
                {t('লগইন পেজে ফিরুন', 'Return to sign in')}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setRecovery([])}
              className="min-h-[44px] px-4 py-2 rounded-[var(--radius-sm)] bg-ink text-bg font-semibold text-xs cursor-pointer hover:opacity-90"
            >
              {t('ব্যাকআপ কোড সংরক্ষণ করেছি · সম্পন্ন', 'I saved these codes · Done')}
            </button>
          )}
        </div>
      )}

      {!sessionEnded && (
        <div className="space-y-5">
          {/* Self-service Profile, Recovery Email & Phone Section (Staff & Vendor) */}
          {showProfileNameForm && (
            <div className="rounded-[var(--radius-md)] border border-border bg-bg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-ink">
                  {t('নিজস্ব প্রোফাইল ও পাসওয়ার্ড রিকভারি তথ্য', 'Profile & Password Recovery Info')}
                </p>
                {accountLabel && (
                  <span className="font-mono text-[11px] text-muted">{accountLabel}</span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1.5">
                  <span className="block text-xs font-medium text-ink">
                    {t('বাংলা নাম *', 'Display Name (BN) *')}
                  </span>
                  <input
                    className={inputClass}
                    type="text"
                    value={displayNameBn}
                    onChange={(e) => setDisplayNameBn(e.target.value)}
                    placeholder={t('আপনার নাম লিখুন', 'Enter your name')}
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="block text-xs font-medium text-ink">
                    {t('ইংরেজি নাম', 'Display Name (EN)')}
                  </span>
                  <input
                    className={inputClass}
                    type="text"
                    value={displayNameEn}
                    onChange={(e) => setDisplayNameEn(e.target.value)}
                    placeholder="Your English Name"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="block text-xs font-medium text-ink">
                    {t('রিকভারি ইমেইল (পাসওয়ার্ড রিসেটের জন্য)', 'Recovery Email (for password reset)')}
                  </span>
                  <input
                    className={inputClass}
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="block text-xs font-medium text-ink">
                    {t('মোবাইল নম্বর (ঐচ্ছিক)', 'Mobile Number (optional)')}
                  </span>
                  <input
                    className={inputClass}
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="01711002233"
                  />
                </label>
              </div>
              {!email.trim() && (
                <p className="text-[11px] text-amber-700 dark:text-amber-400">
                  {t(
                    'পাসওয়ার্ড ভুলে গেলে নিজে রিসেট করার জন্য আপনার সচল ইমেইল যুক্ত করে সংরক্ষণ করুন।',
                    'Add a valid recovery email so you can self-reset your password if forgotten.',
                  )}
                </p>
              )}
              <button
                type="button"
                disabled={busy || displayNameBn.trim().length < 2}
                onClick={() => void send('update_profile')}
                className="min-h-[44px] px-3.5 py-2 rounded-[var(--radius-sm)] border border-border bg-surface text-ink hover:border-ink font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('প্রোফাইল সংরক্ষণ করুন', 'Save Profile')}</span>
              </button>
            </div>
          )}

          {/* Open-Source TOTP 2FA Panel */}
          <div className="rounded-[var(--radius-md)] border border-border bg-bg p-4 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Smartphone
                    className={`w-4 h-4 shrink-0 ${totpActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}
                    aria-hidden="true"
                  />
                  <h3 className="text-xs sm:text-sm font-bold text-ink">
                    {t('Two-Factor Authentication (TOTP 2FA)', 'Two-Factor Authentication (TOTP 2FA)')}
                  </h3>
                  {mandatory2fa && (
                    <span className="inline-flex items-center rounded-[var(--radius-sm)] border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                      {t('এই অ্যাকাউন্টের জন্য 2FA বাধ্যতামূলক', '2FA Mandatory for this account')}
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted">
                  <span className={totpActive ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'font-semibold text-amber-700 dark:text-amber-400'}>
                    {totpActive ? t('সক্রিয়', 'Active') : t('সেট করা নেই', 'Not Configured')}
                  </span>
                  <span aria-hidden="true"> · </span>
                  <span>
                    {t(
                      'ফ্রি ওপেন-সোর্স RFC 6238 (Aegis · Ente Auth · 2FAS · Google Authenticator)',
                      'Free open-source RFC 6238 (Aegis · Ente Auth · 2FAS · Google Authenticator)',
                    )}
                  </span>
                </p>
              </div>
            </div>

            {/* Current password input (shown when verifying identity or changing password) */}
            {(needsPasswordForMfa || showPasswordChange) && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block space-y-1.5">
                  <span className="block text-xs font-medium text-ink">
                    {isBypassSession
                      ? t('বর্তমান পাসওয়ার্ড (শুধু পাসওয়ার্ড বদলালে)', 'Current password (only for password change)')
                      : t('বর্তমান পাসওয়ার্ড *', 'Current password *')}
                  </span>
                  <div className="relative">
                    <input
                      ref={currentPasswordRef}
                      className={`${inputClass} pr-10`}
                      type={showPasswords ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={isBypassSession ? t('প্রিভিউ 2FA-তে খালি রাখুন', 'Optional for preview 2FA') : '••••••••'}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPasswords((v) => !v)}
                      aria-label={showPasswords ? t('লুকান', 'Hide') : t('দেখুন', 'Show')}
                      className="absolute right-0 top-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center text-muted hover:text-ink cursor-pointer"
                    >
                      {showPasswords ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </label>

                {showPasswordChange && (
                  <>
                    <label className="block space-y-1.5">
                      <span className="block text-xs font-medium text-ink">
                        {mode === 'customer'
                          ? t('নতুন পাসওয়ার্ড (১০+ অক্ষর)', 'New password (10+ chars)')
                          : t(`নতুন পাসওয়ার্ড (${PASSWORD_MIN_LENGTH}+ অক্ষর)`, `New password (${PASSWORD_MIN_LENGTH}+ chars)`)}
                      </span>
                      <input
                        className={inputClass}
                        type={showPasswords ? 'text' : 'password'}
                        autoComplete="new-password"
                        minLength={mode === 'customer' ? 10 : PASSWORD_MIN_LENGTH}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                      />
                    </label>

                    <label className="block space-y-1.5">
                      <span className="block text-xs font-medium text-ink">
                        {t('নতুন পাসওয়ার্ড নিশ্চিত করুন', 'Confirm new password')}
                      </span>
                      <input
                        className={inputClass}
                        type={showPasswords ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={confirmNewPassword}
                        onChange={(e) => setConfirmNewPassword(e.target.value)}
                      />
                    </label>
                  </>
                )}
              </div>
            )}

            {showPasswordChange && mode !== 'customer' && newPassword.length > 0 && (
              <PasswordStrengthChecklist
                password={newPassword}
                username={accountLabel?.replace(/^@/, '')}
                email={email || undefined}
                locale={locale}
              />
            )}

            {/* Setup / Rotation Step (strictly hidden until setupUri is populated via user action) */}
            <TwoFactorSetup
              open={Boolean(setupUri)}
              setupUri={setupUri}
              manualSecret={manualSecret}
              locale={locale}
              showVerificationForm
              code={code}
              onCodeChange={setCode}
              codeInputRef={totpInputRef}
              busy={busy}
              onVerify={() => void send('enable_mfa')}
              onCancel={() => {
                setSetupUri('');
                setManualSecret('');
                setCode('');
                setFeedback(null);
              }}
              onCopyError={(text) => setFeedback({ type: 'error', text })}
            />

            {/* Disable 2FA confirmation block */}
            {totpActive && !mandatory2fa && disablePanelOpen && !setupUri && (
              <div className="rounded-[var(--radius-md)] border border-danger/40 bg-surface p-3.5 space-y-3">
                <p className="text-xs font-semibold text-ink">
                  {t(
                    '2FA বন্ধ করতে আপনার অথেনটিকেটর অ্যাপ থেকে বর্তমান ৬-ডিজিট কোডটি দিন (ব্যাকআপ কোড গ্রহণযোগ্য নয়)।',
                    'Enter the current 6-digit code from your authenticator app to disable 2FA (recovery codes are not accepted).',
                  )}
                </p>
                <div className="flex flex-wrap items-end gap-2">
                  <label className="block space-y-1 flex-1 min-w-[180px] max-w-xs">
                    <span className="block text-[11px] font-medium text-muted">
                      {t('৬-ডিজিট TOTP কোড *', '6-digit TOTP code *')}
                    </span>
                    <input
                      ref={totpInputRef}
                      className={`${inputClass} font-mono tracking-widest`}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={8}
                      value={code}
                      onChange={(e) => setCode(normalizeTotpCodeInput(e.target.value))}
                      placeholder="123456"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void send('disable_mfa')}
                    className="min-h-[44px] px-4 py-2 rounded-[var(--radius-sm)] border border-danger bg-bg text-danger hover:bg-danger hover:text-bg font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <ShieldOff className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('নিশ্চিত করে 2FA বন্ধ করুন', 'Confirm Disable 2FA')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDisablePanelOpen(false);
                      setCode('');
                    }}
                    className="min-h-[44px] px-3 py-2 rounded-[var(--radius-sm)] border border-border bg-bg text-ink text-xs cursor-pointer"
                  >
                    {t('বাতিল', 'Cancel')}
                  </button>
                </div>
              </div>
            )}

            {/* Optional 2FA code input when changing password with active 2FA */}
            {showPasswordChange && totpActive && !setupUri && !disablePanelOpen && (
              <label className="block space-y-1.5 max-w-xs">
                <span className="block text-xs font-medium text-ink">
                  {t('পাসওয়ার্ড পরিবর্তনের TOTP বা ব্যাকআপ কোড (2FA চালু থাকায়)', 'TOTP or backup code (required for password change)')}
                </span>
                <input
                  className={`${inputClass} font-mono`}
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => setCode(normalizeTotpCodeInput(e.target.value))}
                  placeholder="123456"
                />
              </label>
            )}

            {feedback && (
              <p
                role="alert"
                className={`text-xs font-medium rounded-[var(--radius-sm)] px-3 py-2.5 border bg-surface ${
                  feedback.type === 'success'
                    ? 'text-emerald-700 dark:text-emerald-400 border-emerald-500/40'
                    : 'text-danger border-danger/40'
                }`}
              >
                {feedback.text}
              </p>
            )}

            {/* Primary action bar */}
            <div className="flex flex-wrap gap-2 pt-1">
              {!setupUri && !totpActive && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void send('start_mfa')}
                  className="min-h-[44px] px-4 py-2 rounded-[var(--radius-sm)] bg-ink text-bg hover:opacity-90 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('ফ্রি 2FA সেটআপ শুরু করুন', 'Set up Free 2FA')}</span>
                </button>
              )}

              {!setupUri && totpActive && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void send('start_mfa', { rotate: true })}
                    className="min-h-[44px] px-3.5 py-2 rounded-[var(--radius-sm)] border border-border bg-surface text-ink hover:border-ink font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('নতুন অ্যাপে ট্রান্সফার / কী রিসেট', 'Rotate Authenticator Key')}</span>
                  </button>
                  {!mandatory2fa && !disablePanelOpen && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setDisablePanelOpen(true);
                        setFeedback(null);
                      }}
                      className="min-h-[44px] px-3.5 py-2 rounded-[var(--radius-sm)] border border-border bg-surface text-danger hover:border-danger font-medium text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <ShieldOff className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('2FA বন্ধ করুন', 'Disable 2FA')}</span>
                    </button>
                  )}
                </>
              )}

              {showPasswordChange && (
                <button
                  type="button"
                  disabled={busy || !newPassword}
                  className="min-h-[44px] px-3.5 py-2 rounded-[var(--radius-sm)] border border-border bg-surface text-ink hover:border-ink font-medium text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  onClick={() => void send('change_password')}
                >
                  <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('পাসওয়ার্ড পরিবর্তন', 'Change password')}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );

  if (embedded) {
    return <div className="text-xs sm:text-sm">{bodyContent}</div>;
  }

  return (
    <details
      open={defaultOpen}
      className="border border-border rounded-[var(--radius-md)] bg-surface p-4 text-xs sm:text-sm"
    >
      <summary className="cursor-pointer min-h-[44px] flex flex-wrap items-center justify-between gap-2 font-bold text-ink">
        <span className="inline-flex items-center gap-2">
          <Lock className="w-4 h-4 text-muted shrink-0" aria-hidden="true" />
          <span>{t('নিজস্ব প্রোফাইল, পাসওয়ার্ড ও 2FA', 'My Profile, Password & 2FA')}</span>
        </span>
        <span className={`text-[11px] font-semibold ${totpActive ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
          {totpActive ? t('2FA সক্রিয় · TOTP', '2FA Active · TOTP') : t('2FA সেট করা নেই', '2FA Not Set')}
        </span>
      </summary>

      <div className="pt-4 mt-3 border-t border-border">{bodyContent}</div>
    </details>
  );
}
