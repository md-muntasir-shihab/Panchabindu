import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';

export type ResetScope = 'staff' | 'customer' | 'any';

interface ForgotPasswordFormProps {
  scope: ResetScope;
  hintRole?: 'staff' | 'vendor';
  locale?: 'bn' | 'en';
  className?: string;
}

/**
 * "পাসওয়ার্ড ভুলে গেছেন?" panel shared by the admin, vendor and storefront logins.
 * It only asks for the mailbox — the server decides whether that account exists (and never
 * reveals it), then Supabase sends the recovery link that lands on /reset-password.
 */
export function ForgotPasswordForm({
  scope,
  hintRole = 'staff',
  locale = 'bn',
  className,
}: ForgotPasswordFormProps) {
  const bn = locale === 'bn';
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recoveryConfigured, setRecoveryConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    if (!open || recoveryConfigured !== null) return;
    let active = true;
    void fetch('/api/auth/password-reset', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { recoveryConfigured?: boolean } | null) => {
        if (active && data && typeof data.recoveryConfigured === 'boolean') {
          setRecoveryConfigured(data.recoveryConfigured);
        }
      })
      .catch(() => {
        /* ignore network probe errors */
      });
    return () => {
      active = false;
    };
  }, [open, recoveryConfigured]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch('/api/auth/password-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'request', email: email.trim(), scope }),
      });
      const data = (await response.json()) as {
        success?: boolean;
        messageBn?: string;
        errorBn?: string;
        reason?: string;
        recoveryConfigured?: boolean;
      };
      if (typeof data.recoveryConfigured === 'boolean') {
        setRecoveryConfigured(data.recoveryConfigured);
      }
      if (data.success) {
        setMessage(
          data.messageBn ??
            (bn
              ? 'এই ইমেইল নিবন্ধিত থাকলে রিসেট লিংক পাঠানো হয়েছে।'
              : 'If this email is registered, a reset link has been sent.')
        );
        setEmail('');
      } else {
        setError(
          data.errorBn ??
            (bn ? 'রিসেট লিংক পাঠানো যায়নি।' : 'Could not send the reset link.')
        );
      }
    } catch {
      setError(bn ? 'নেটওয়ার্ক সমস্যা। আবার চেষ্টা করুন।' : 'Network error. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={className}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="text-xs font-semibold text-muted underline underline-offset-2 hover:text-ink cursor-pointer"
      >
        {bn ? 'পাসওয়ার্ড ভুলে গেছেন?' : 'Forgot your password?'}
      </button>

      {open && (
        <form onSubmit={submit} className="mt-3 space-y-2.5 rounded-[var(--radius-md)] border border-border bg-bg p-3">
          <p className="text-[11px] leading-relaxed text-muted">
            {bn
              ? 'আপনার অ্যাকাউন্টের নিবন্ধিত ইমেইল দিন — রিসেট লিংক ইমেইলে পাঠানো হবে এবং সেটি খুলে নতুন পাসওয়ার্ড সেট করতে পারবেন।'
              : 'Enter your registered account email — we will send a recovery link to set a new password.'}
          </p>
          {recoveryConfigured === false && (
            <p className="rounded-[var(--radius-sm)] border border-warning/50 bg-surface px-2.5 py-2 text-[11px] leading-relaxed text-ink">
              {scope === 'staff'
                ? hintRole === 'vendor'
                  ? bn
                    ? 'এই পরিবেশে ইমেইল রিসেট সার্ভিস এখনো সংযুক্ত নয়। সুপার অ্যাডমিন "ভেন্ডরস → প্রোফাইল" থেকে সরাসরি নতুন পাসওয়ার্ড বা ওয়ান-টাইম টেম্প পাসওয়ার্ড সেট করে দিতে পারবেন।'
                    : 'Email recovery is not configured in this environment yet. A Super Admin can set or reset your password directly from Vendors → Profile.'
                  : bn
                    ? 'এই পরিবেশে ইমেইল রিসেট সার্ভিস এখনো সংযুক্ত নয়। সুপার অ্যাডমিন "ইউজার ও রোল" পেজ থেকে সরাসরি নতুন পাসওয়ার্ড বা ওয়ান-টাইম টেম্প পাসওয়ার্ড সেট করে দিতে পারবেন।'
                    : 'Email recovery is not configured in this environment yet. A Super Admin can set or reset your password directly from Users & RBAC.'
                : bn
                  ? 'ইমেইল রিসেট সার্ভিস এখনো কনফিগার করা হয়নি। লগইন থাকা অবস্থায় প্রোফাইল থেকে পাসওয়ার্ড পরিবর্তন করুন অথবা সহায়তায় যোগাযোগ করুন।'
                  : 'Email password recovery is not configured yet. Please change your password from Profile while signed in or contact support.'}
            </p>
          )}
          <label className="block space-y-1">
            <span className="text-xs font-medium text-ink">{bn ? 'ইমেইল ঠিকানা *' : 'Email address *'}</span>
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              required
              className="w-full min-h-[44px] rounded-[var(--radius-md)] border border-border bg-card px-3 py-2 text-base md:text-sm text-ink"
            />
          </label>
          {message && <p role="status" className="text-[11px] font-medium text-success">{message}</p>}
          {error && <p role="alert" className="text-[11px] font-medium text-danger">{error}</p>}
          <Button type="submit" variant="secondary" size="sm" disabled={busy} className="w-full min-h-[44px]">
            {busy
              ? bn
                ? 'পাঠানো হচ্ছে…'
                : 'Sending…'
              : bn
                ? 'রিসেট লিংক পাঠান'
                : 'Send reset link'}
          </Button>
        </form>
      )}
    </div>
  );
}
