import * as React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { KeyRound, Lock, ShieldCheck, ShieldOff } from 'lucide-react';

type Action = 'start_mfa' | 'enable_mfa' | 'disable_mfa' | 'change_password';

/** The setup URI and recovery codes are displayed only to the signed-in user. */
export function AccountSecurity({
  locale,
  csrfKey,
}: {
  locale: 'bn' | 'en';
  csrfKey: string;
}) {
  const [password, setPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [code, setCode] = React.useState('');
  const [setupUri, setSetupUri] = React.useState('');
  const [recovery, setRecovery] = React.useState<string[]>([]);
  const [revoked, setRevoked] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const t = (bn: string, en: string) => (locale === 'bn' ? bn : en);

  async function send(action: Action) {
    setBusy(true);
    setMessage('');
    try {
      const csrf = window.sessionStorage.getItem(csrfKey) || '';
      const response = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-csrf-token': csrf },
        body: JSON.stringify({
          action,
          currentPassword: password,
          newPassword,
          totpCode: code,
        }),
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
        setMessage(
          (locale === 'bn' ? data.errorBn : data.errorEn) ||
            t('কাজটি সম্পন্ন হয়নি।', 'The action failed.')
        );
        return;
      }
      if (data.setupUri) {
        setSetupUri(data.setupUri);
        setCode('');
      }
      if (data.sessionRevoked) {
        setRecovery(data.recoveryBackupCodes || []);
        setSetupUri('');
        setPassword('');
        setNewPassword('');
        setCode('');
        setRevoked(true);
      }
    } catch {
      setMessage(t('নেটওয়ার্ক সমস্যা হয়েছে।', 'Network error.'));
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
          <span>{t('অ্যাকাউন্ট নিরাপত্তা', 'Account security')}</span>
        </span>
        <span className="text-[11px] font-normal text-muted">
          {t('পাসওয়ার্ড ও 2FA সেটিংস', 'Password & 2FA settings')}
        </span>
      </summary>

      <div className="pt-4 mt-3 border-t border-border">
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
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1.5">
                  <span className="block text-xs font-medium text-ink">
                    {t('বর্তমান পাসওয়ার্ড', 'Current password')}
                  </span>
                  <input
                    className={inputClass}
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="block text-xs font-medium text-ink">
                    {t(
                      'নতুন পাসওয়ার্ড (পাসওয়ার্ড পরিবর্তনের জন্য)',
                      'New password (for password change)'
                    )}
                  </span>
                  <input
                    className={inputClass}
                    type="password"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                </label>
              </div>

              <label className="block space-y-1.5 max-w-sm">
                <span className="block text-xs font-medium text-ink">
                  {t('অথেনটিকেটর বা রিকভারি কোড', 'Authenticator or recovery code')}
                </span>
                <input
                  className={`${inputClass} font-mono`}
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="123456"
                />
              </label>

              {message && (
                <p
                  role="alert"
                  className="text-xs font-medium text-danger border border-danger/40 bg-bg rounded-[var(--radius-sm)] px-3 py-2"
                >
                  {message}
                </p>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy || !password}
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
        )}
      </div>
    </details>
  );
}
