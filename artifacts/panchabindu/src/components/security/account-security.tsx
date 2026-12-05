import * as React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck, ShieldOff, UserCheck } from 'lucide-react';

type Action =
  | 'start_mfa'
  | 'enable_mfa'
  | 'disable_mfa'
  | 'change_password'
  | 'update_profile';

/** The setup URI and recovery codes are displayed only to the signed-in user. */
export function AccountSecurity({
  locale,
  csrfKey,
  initialDisplayNameBn = '',
  initialDisplayNameEn = '',
  onProfileUpdated,
}: {
  locale: 'bn' | 'en';
  csrfKey: string;
  initialDisplayNameBn?: string;
  initialDisplayNameEn?: string;
  onProfileUpdated?: () => void | Promise<void>;
}) {
  const [displayNameBn, setDisplayNameBn] = React.useState(initialDisplayNameBn);
  const [displayNameEn, setDisplayNameEn] = React.useState(initialDisplayNameEn);
  const [password, setPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [confirmNewPassword, setConfirmNewPassword] = React.useState('');
  const [showPasswords, setShowPasswords] = React.useState(false);
  const [code, setCode] = React.useState('');
  const [setupUri, setSetupUri] = React.useState('');
  const [recovery, setRecovery] = React.useState<string[]>([]);
  const [revoked, setRevoked] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  React.useEffect(() => {
    if (initialDisplayNameBn) setDisplayNameBn(initialDisplayNameBn);
  }, [initialDisplayNameBn]);

  React.useEffect(() => {
    if (initialDisplayNameEn) setDisplayNameEn(initialDisplayNameEn);
  }, [initialDisplayNameEn]);

  const t = (bn: string, en: string) => (locale === 'bn' ? bn : en);

  async function send(action: Action) {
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
      if (newPassword.trim().length < 8) {
        setFeedback({
          type: 'error',
          text: t('নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।', 'New password must be at least 8 characters.'),
        });
        return;
      }
      if (newPassword !== confirmNewPassword) {
        setFeedback({
          type: 'error',
          text: t('নতুন পাসওয়ার্ড ও কনফার্ম পাসওয়ার্ড মিলছে না।', 'New passwords do not match.'),
        });
        return;
      }
    }

    setBusy(true);
    setFeedback(null);
    try {
      const csrf = window.sessionStorage.getItem(csrfKey) || '';
      const payload =
        action === 'update_profile'
          ? {
              action,
              displayNameBn: displayNameBn.trim(),
              displayNameEn: displayNameEn.trim() || displayNameBn.trim(),
            }
          : {
              action,
              currentPassword: password,
              newPassword,
              totpCode: code,
            };

      const response = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-csrf-token': csrf },
        body: JSON.stringify(payload),
      });
      const data = (await response.json()) as {
        success?: boolean;
        errorBn?: string;
        errorEn?: string;
        setupUri?: string;
        recoveryBackupCodes?: string[];
        sessionRevoked?: boolean;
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
      if (action === 'update_profile') {
        setFeedback({
          type: 'success',
          text: t('আপনার প্রোফাইল নাম আপডেট হয়েছে।', 'Your profile name has been updated.'),
        });
        await onProfileUpdated?.();
        return;
      }
      if (data.setupUri) {
        setSetupUri(data.setupUri);
        setCode('');
        setFeedback({
          type: 'success',
          text: t('QR কোড স্ক্যান করে ৬-ডিজিট কোড দিন।', 'Scan the QR code and enter the 6-digit code.'),
        });
      }
      if (data.sessionRevoked) {
        setRecovery(data.recoveryBackupCodes || []);
        setSetupUri('');
        setPassword('');
        setNewPassword('');
        setConfirmNewPassword('');
        setCode('');
        setRevoked(true);
      }
    } catch {
      setFeedback({
        type: 'error',
        text: t('নেটওয়ার্ক সমস্যা হয়েছে।', 'Network error.'),
      });
    } finally {
      setBusy(false);
    }
  }

  const inputClass =
    'w-full min-h-[44px] rounded-[var(--radius-sm)] border border-border bg-bg px-3 py-2 text-base md:text-sm text-ink focus:outline-none focus:border-ink';

  return (
    <details className="border border-border rounded-[var(--radius-md)] bg-surface p-4 text-xs sm:text-sm">
      <summary className="cursor-pointer min-h-[44px] flex items-center justify-between gap-2 font-bold text-ink">
        <span className="inline-flex items-center gap-2">
          <Lock className="w-4 h-4 text-muted shrink-0" aria-hidden="true" />
          <span>{t('নিজস্ব প্রোফাইল, পাসওয়ার্ড ও 2FA', 'My Profile, Password & 2FA')}</span>
        </span>
        <span className="text-[11px] font-normal text-muted">
          {t('নাম, পাসওয়ার্ড ও 2FA সেটিংস', 'Name, password & 2FA settings')}
        </span>
      </summary>

      <div className="pt-4 mt-3 border-t border-border space-y-5">
        {revoked ? (
          <div className="space-y-3 rounded-[var(--radius-md)] border border-border bg-bg p-4">
            <p className="font-semibold text-ink">
              {t(
                'নিরাপত্তা পরিবর্তনের জন্য সব সেশন বন্ধ হয়েছে। আবার লগইন করুন।',
                'All sessions were revoked after the security change. Sign in again.'
              )}
            </p>
            {recovery.length > 0 && (
              <div className="space-y-2">
                <p className="font-bold text-amber-700 dark:text-amber-400 text-xs">
                  {t(
                    'এই রিকভারি কোডগুলো এখনই নিরাপদ স্থানে রাখুন। প্রতিটি একবার ব্যবহার করা যাবে; আর দেখানো হবে না।',
                    'Save these recovery codes securely now. Each works once and will not be shown again.'
                  )}
                </p>
                <ul className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs">
                  {recovery.map((c) => (
                    <li
                      key={c}
                      className="px-2.5 py-1.5 rounded-[var(--radius-sm)] border border-border bg-surface text-ink text-center"
                    >
                      {c}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <button
              className="min-h-[44px] px-4 py-2 rounded-[var(--radius-sm)] bg-ink text-bg font-semibold text-xs cursor-pointer hover:opacity-90"
              type="button"
              onClick={() => window.location.reload()}
            >
              {t('লগইন পেজে ফিরুন', 'Return to sign in')}
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Self-service Display Name Section */}
            <div className="rounded-[var(--radius-md)] border border-border bg-bg p-4 space-y-3">
              <p className="text-xs font-bold text-ink">
                {t('নিজস্ব প্রোফাইল নাম পরিবর্তন', 'Update Your Display Name')}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1.5">
                  <span className="block text-xs font-medium text-ink">
                    {t('বাংলা নাম (Display Name BN) *', 'Display Name (BN) *')}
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
                    {t('ইংরেজি নাম (Display Name EN)', 'Display Name (EN)')}
                  </span>
                  <input
                    className={inputClass}
                    type="text"
                    value={displayNameEn}
                    onChange={(e) => setDisplayNameEn(e.target.value)}
                    placeholder="Your English Name"
                  />
                </label>
              </div>
              <button
                type="button"
                disabled={busy || displayNameBn.trim().length < 2}
                onClick={() => void send('update_profile')}
                className="min-h-[44px] px-3.5 py-2 rounded-[var(--radius-sm)] border border-border bg-surface text-ink hover:border-ink font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('নাম সংরক্ষণ করুন', 'Save Name')}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-7 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="block space-y-1.5">
                    <span className="block text-xs font-medium text-ink">
                      {t('বর্তমান পাসওয়ার্ড', 'Current password')}
                    </span>
                    <div className="relative">
                      <input
                        className={`${inputClass} pr-10`}
                        type={showPasswords ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPasswords((v) => !v)}
                        aria-label={showPasswords ? t('লুকান', 'Hide') : t('দেখুন', 'Show')}
                        className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-muted hover:text-ink cursor-pointer"
                      >
                        {showPasswords ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </label>

                  <label className="block space-y-1.5">
                    <span className="block text-xs font-medium text-ink">
                      {t('নতুন পাসওয়ার্ড (৮+ অক্ষর)', 'New password (8+ chars)')}
                    </span>
                    <input
                      className={inputClass}
                      type={showPasswords ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="block text-xs font-medium text-ink">
                      {t('পাসওয়ার্ড নিশ্চিত করুন', 'Confirm new password')}
                    </span>
                    <input
                      className={inputClass}
                      type={showPasswords ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                    />
                  </label>
                </div>

                <label className="block space-y-1.5 max-w-sm">
                  <span className="block text-xs font-medium text-ink">
                    {t('অথেনটিকেটর বা রিকভারি কোড (2FA চালু থাকলে)', 'Authenticator or recovery code (if 2FA active)')}
                  </span>
                  <input
                    className={`${inputClass} font-mono`}
                    autoComplete="one-time-code"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="123456"
                  />
                </label>

                {feedback && (
                  <p
                    role="alert"
                    className={`text-xs font-medium rounded-[var(--radius-sm)] px-3 py-2 border bg-bg ${
                      feedback.type === 'success'
                        ? 'text-emerald-700 dark:text-emerald-400 border-emerald-500/40'
                        : 'text-danger border-danger/40'
                    }`}
                  >
                    {feedback.text}
                  </p>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy || !password || !newPassword}
                    className="min-h-[44px] px-3.5 py-2 rounded-[var(--radius-sm)] border border-border bg-bg text-ink hover:border-ink font-medium text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    onClick={() => void send('change_password')}
                  >
                    <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('পাসওয়ার্ড পরিবর্তন', 'Change password')}</span>
                  </button>
                  {!setupUri ? (
                    <button
                      type="button"
                      disabled={busy || !password}
                      className="min-h-[44px] px-3.5 py-2 rounded-[var(--radius-sm)] bg-ink text-bg hover:opacity-90 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      onClick={() => void send('start_mfa')}
                    >
                      <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('2FA সেটআপ', 'Set up 2FA')}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy || !password || !code}
                      className="min-h-[44px] px-3.5 py-2 rounded-[var(--radius-sm)] bg-ink text-bg hover:opacity-90 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      onClick={() => void send('enable_mfa')}
                    >
                      <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('2FA চালু করুন', 'Enable 2FA')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy || !password || !code}
                    className="min-h-[44px] px-3.5 py-2 rounded-[var(--radius-sm)] border border-border bg-bg text-rose-700 dark:text-rose-400 hover:border-rose-500 font-medium text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    onClick={() => void send('disable_mfa')}
                  >
                    <ShieldOff className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('2FA বন্ধ করুন', 'Disable 2FA')}</span>
                  </button>
                </div>
              </div>

              {setupUri && (
                <div className="lg:col-span-5 p-4 rounded-[var(--radius-md)] border border-border bg-bg space-y-2.5">
                  <p className="text-xs font-medium text-ink leading-relaxed">
                    {t(
                      'অথেনটিকেটর অ্যাপে স্ক্যান করে নতুন কোড দিন। সেটআপ ১০ মিনিটের জন্য বৈধ।',
                      'Scan in your authenticator app and enter a fresh code. Setup expires in 10 minutes.'
                    )}
                  </p>
                  <div className="bg-white p-3 inline-block rounded-[var(--radius-sm)] border border-border">
                    <QRCodeSVG value={setupUri} size={168} />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </details>
  );
}
