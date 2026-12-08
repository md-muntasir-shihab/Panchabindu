'use client';

import * as React from 'react';
import { CheckCircle2, Circle } from 'lucide-react';
import { evaluatePasswordStrength } from '@/lib/security/password-policy';

export interface PasswordStrengthChecklistProps {
  password: string;
  username?: string | null;
  email?: string | null;
  locale?: 'bn' | 'en';
  className?: string;
}

export function PasswordStrengthChecklist({
  password,
  username,
  email,
  locale = 'bn',
  className = '',
}: PasswordStrengthChecklistProps) {
  const bn = locale === 'bn';
  const evalResult = React.useMemo(
    () => evaluatePasswordStrength(password, { username, email }),
    [password, username, email]
  );

  const items: Array<{ ok: boolean; label: string }> = [
    {
      ok: evalResult.checks.minLength && evalResult.checks.maxLength,
      label: bn ? 'কমপক্ষে ১২ অক্ষর' : '12+ characters',
    },
    {
      ok: evalResult.checks.hasUpper && evalResult.checks.hasLower,
      label: bn ? 'বড় ও ছোট অক্ষর (A-Z, a-z)' : 'Uppercase & lowercase',
    },
    {
      ok: evalResult.checks.hasDigit,
      label: bn ? 'অন্তত ১টি সংখ্যা (0-9)' : 'At least 1 digit (0-9)',
    },
    {
      ok: evalResult.checks.hasSymbol,
      label: bn ? 'বিশেষ চিহ্ন (@#$%!)' : 'Symbol (@#$%!)',
    },
  ];

  const showIdentityWarning = password.length > 0 && !evalResult.checks.notContainingIdentity;

  return (
    <div className={`space-y-1.5 text-[11px] ${className}`}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        {items.map((item) => (
          <div
            key={item.label}
            className={`flex items-center gap-1.5 ${
              item.ok ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-muted'
            }`}
          >
            {item.ok ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Circle className="w-3.5 h-3.5 shrink-0 opacity-60" aria-hidden="true" />
            )}
            <span>{item.label}</span>
          </div>
        ))}
      </div>
      {showIdentityWarning && (
        <p className="text-danger font-medium">
          {bn
            ? 'পাসওয়ার্ডে ইউজারনেম বা ইমেইল ব্যবহার করা যাবে না।'
            : 'Password cannot include username or email.'}
        </p>
      )}
    </div>
  );
}
