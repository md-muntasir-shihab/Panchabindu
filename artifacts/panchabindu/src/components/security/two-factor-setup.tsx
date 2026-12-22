'use client';

import * as React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, ShieldCheck } from 'lucide-react';

const BANGLA_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

/** Converts Bangla numerals (০-৯) to ASCII (0-9) and strips whitespace for TOTP/backup codes. */
export function normalizeTotpCodeInput(raw: string): string {
  const ascii = raw
    .replace(/[০-৯]/g, (digit) => BANGLA_DIGITS[digit] ?? digit)
    .replace(/\s+/g, '')
    .trim();
  if (/^[0-9-]+$/.test(ascii) && ascii.replace(/-/g, '').length === 6) {
    return ascii.replace(/-/g, '');
  }
  return ascii;
}

export function extractTotpSecretFromUri(uri: string): string {
  try {
    return new URL(uri).searchParams.get('secret') ?? '';
  } catch {
    return '';
  }
}

export interface TwoFactorSetupProps {
  /** Strictly controls visibility — component stays hidden until true and setupUri is provided. */
  open: boolean;
  setupUri: string;
  manualSecret?: string;
  locale: 'bn' | 'en';
  qrSize?: number;
  showVerificationForm?: boolean;
  code?: string;
  onCodeChange?: (value: string) => void;
  codeInputRef?: React.RefObject<HTMLInputElement | null>;
  busy?: boolean;
  onVerify?: () => void;
  onCancel?: () => void;
  onCopyError?: (message: string) => void;
  className?: string;
}

/**
 * Reusable RFC 6238 TOTP Two-Factor Authentication setup panel.
 * Generates a scannable QR code via `qrcode.react` and displays the manual
 * Base32 secret key with clipboard copy support. Stays unmounted/hidden
 * until the parent explicitly opens 2FA setup.
 */
export function TwoFactorSetup({
  open,
  setupUri,
  manualSecret,
  locale,
  qrSize = 160,
  showVerificationForm = false,
  code = '',
  onCodeChange,
  codeInputRef,
  busy = false,
  onVerify,
  onCancel,
  onCopyError,
  className = '',
}: TwoFactorSetupProps) {
  const [copiedSecret, setCopiedSecret] = React.useState(false);

  const resolvedSecret = React.useMemo(
    () => (manualSecret || extractTotpSecretFromUri(setupUri)).replace(/\s+/g, '').trim(),
    [manualSecret, setupUri],
  );

  React.useEffect(() => {
    setCopiedSecret(false);
  }, [setupUri, resolvedSecret]);

  if (!open || !setupUri) {
    return null;
  }

  const t = (bn: string, en: string) => (locale === 'bn' ? bn : en);

  async function handleCopySecret() {
    if (!resolvedSecret) return;
    try {
      await navigator.clipboard.writeText(resolvedSecret);
      setCopiedSecret(true);
      window.setTimeout(() => setCopiedSecret(false), 1800);
    } catch {
      onCopyError?.(
        t(
          'ক্লিপবোর্ডে কপি করা যায়নি; ম্যানুয়ালি সিলেক্ট করে কপি করুন।',
          'Could not copy automatically; please select and copy manually.',
        ),
      );
    }
  }

  return (
    <div
      data-testid="two-factor-setup"
      className={`grid grid-cols-1 md:grid-cols-[auto_1fr] gap-4 rounded-[var(--radius-md)] border border-border bg-surface p-4 items-start ${className}`.trim()}
    >
      <div className="bg-white p-3 rounded-[var(--radius-sm)] border border-border inline-block mx-auto md:mx-0 shrink-0">
        <QRCodeSVG
          value={setupUri}
          size={qrSize}
          bgColor="#ffffff"
          fgColor="#111827"
          level="M"
        />
      </div>

      <div className="space-y-3 min-w-0">
        <div className="space-y-1">
          <p className="text-xs font-bold text-ink">
            {t(
              'ধাপ ১: অথেনটিকেটর অ্যাপে অ্যাকাউন্ট যোগ করুন',
              'Step 1: Add account to your authenticator app',
            )}
          </p>
          <p className="text-xs text-muted leading-relaxed">
            {t(
              'QR কোড স্ক্যান করুন অথবা নিচের ম্যানুয়াল Base32 কী কপি করে ফ্রি অ্যাপে (Aegis · Ente Auth · 2FAS · Google Authenticator) পেস্ট করুন।',
              'Scan the QR code or copy the manual Base32 key into a free TOTP app (Aegis · Ente Auth · 2FAS · Google Authenticator).',
            )}
          </p>
        </div>

        {resolvedSecret && (
          <div className="space-y-1">
            <span className="block text-[11px] font-semibold text-muted">
              {t('ম্যানুয়াল সেটআপ কী (Base32)', 'Manual setup key (Base32)')}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <code
                data-testid="totp-manual-secret"
                className="flex-1 min-w-0 break-all rounded-[var(--radius-sm)] border border-border bg-bg px-3 py-2 font-mono tabular-nums text-xs text-ink select-all"
              >
                {resolvedSecret}
              </code>
              <button
                type="button"
                onClick={() => void handleCopySecret()}
                className="min-h-[44px] px-3.5 py-2 rounded-[var(--radius-sm)] border border-border bg-bg text-xs font-medium text-ink hover:border-ink inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
              >
                {copiedSecret ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{copiedSecret ? t('কপি হয়েছে', 'Copied') : t('কী কপি করুন', 'Copy key')}</span>
              </button>
            </div>
          </div>
        )}

        {showVerificationForm && (
          <div className="space-y-2 pt-1">
            <label className="block space-y-1.5 max-w-xs">
              <span className="block text-xs font-bold text-ink">
                {t('ধাপ ২: ৬ সংখ্যার যাচাই কোড দিন *', 'Step 2: Enter 6-digit verification code *')}
              </span>
              <input
                ref={codeInputRef}
                className="w-full min-h-[44px] rounded-[var(--radius-sm)] border border-border bg-bg px-3 py-2 text-base md:text-sm text-ink font-mono tabular-nums tracking-widest focus:outline-none focus:border-ink"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={16}
                value={code}
                onChange={(e) => onCodeChange?.(normalizeTotpCodeInput(e.target.value))}
                placeholder="123456"
              />
            </label>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={onVerify}
                className="min-h-[44px] px-4 py-2 rounded-[var(--radius-sm)] bg-ink text-bg hover:opacity-90 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('যাচাই করে 2FA চালু করুন', 'Verify & Enable 2FA')}</span>
              </button>
              {onCancel && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onCancel}
                  className="min-h-[44px] px-4 py-2 rounded-[var(--radius-sm)] border border-border bg-bg text-ink hover:border-ink font-medium text-xs cursor-pointer whitespace-nowrap shrink-0"
                >
                  {t('বাতিল', 'Cancel')}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
