import { useState } from 'react';
import { Button } from '@/components/ui/button';

export type ResetScope = 'staff' | 'customer' | 'any';

interface ForgotPasswordFormProps {
  scope: ResetScope;
  locale?: 'bn' | 'en';
  className?: string;
}

/**
 * "পাসওয়ার্ড ভুলে গেছেন?" panel shared by the admin, vendor and storefront logins.
 * It only asks for the mailbox — the server decides whether that account exists (and never
 * reveals it), then Supabase sends the recovery link that lands on /reset-password.
 */
export function ForgotPasswordForm({ scope, locale = 'bn', className }: ForgotPasswordFormProps) {
  const bn = locale === 'bn';
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch('/api/auth/password-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'request', email, scope }),
      });
      const data = (await response.json()) as { success?: boolean; messageBn?: string; errorBn?: string };
      if (data.success) {
        setMessage(
          data.messageBn ??
            (bn
              ? 'এই ইমেইল নিবন্ধিত থাকলে রিসেট লিংক পাঠানো হয়েছে।'
              : 'If this email is registered, a reset link has been sent.')
        );
        setEmail('');
      } else {
        setError(data.errorBn ?? (bn ? 'রিসেট লিংক পাঠানো যায়নি।' : 'Could not send the reset link.'));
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
        className="text-xs font-semibold text-muted underline underline-offset-2 hover:text-ink"
      >
        {bn ? 'পাসওয়ার্ড ভুলে গেছেন?' : 'Forgot your password?'}
      </button>

      {open && (
        <form onSubmit={submit} className="mt-3 space-y-2.5 rounded-[var(--radius-md)] border border-border bg-bg p-3">
          <p className="text-[11px] leading-relaxed text-muted">
            {bn
              ? 'আপনার অ্যাকাউন্টের ইমেইল দিন — Supabase পাঠানো লিংক থেকে নতুন পাসওয়ার্ড সেট করতে পারবেন।'
              : 'Enter your account email — the link from Supabase lets you set a new password.'}
          </p>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-ink">{bn ? 'ইমেইল ঠিকানা *' : 'Email address *'}</span>
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              required
              className="w-full rounded-[var(--radius-md)] border border-border bg-card px-3 py-2 text-sm text-ink"
            />
          </label>
          {message && <p className="text-[11px] font-medium text-success">{message}</p>}
          {error && <p className="text-[11px] font-medium text-danger">{error}</p>}
          <Button type="submit" variant="secondary" size="sm" disabled={busy} className="w-full">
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
