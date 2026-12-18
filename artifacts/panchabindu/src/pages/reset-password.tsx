import { useEffect, useMemo, useState } from 'react';
import { Link } from 'wouter';
import { Eye, EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ForgotPasswordForm } from '@/components/auth/forgot-password';
import { PasswordStrengthChecklist } from '@/components/security/password-strength-checklist';
import { PASSWORD_MIN_LENGTH, validateStrongPassword } from '@/lib/security/password-policy';

/**
 * Landing page for the Supabase recovery email.
 *
 * Supabase redirects here with either
 *   #access_token=…&type=recovery        (implicit flow, default template)
 *   ?token_hash=…&type=recovery          (token-hash templates)
 *   ?error=…&error_description=…         (expired / already used)
 * The token is never trusted client-side: it is posted to /api/auth/password-reset and the
 * server asks Supabase who owns it before the shop's own password hash is replaced.
 */
export default function ResetPasswordPage() {
  const initial = useMemo(() => {
    if (typeof window === 'undefined') return { accessToken: '', tokenHash: '', code: '', linkError: '' };
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const query = new URLSearchParams(window.location.search);
    return {
      accessToken: hash.get('access_token') || query.get('access_token') || '',
      tokenHash: query.get('token_hash') || hash.get('token_hash') || '',
      // PKCE `?code=…` landings cannot be redeemed by this server-verified flow (the verifier
      // never reaches the browser); the API now requests implicit-flow links, so a code landing
      // means an older/other template produced it — surface a clear message instead of a dead end.
      code: query.get('code') || hash.get('code') || '',
      linkError: query.get('error_description') || hash.get('error_description') || '',
    };
  }, []);

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(
    initial.linkError
      ? 'লিংকটির মেয়াদ শেষ হয়েছে বা এটি আগেই ব্যবহার করা হয়েছে।'
      : initial.code && !initial.accessToken && !initial.tokenHash
        ? 'লিংকটি অসমর্থিত ফরম্যাটে এসেছে। নিচে ইমেইল দিয়ে নতুন রিসেট লিংক চেয়ে নিন — নতুন লিংকটি সঠিকভাবে কাজ করবে।'
        : null
  );
  const [done, setDone] = useState<false | 'staff' | 'customer'>(false);
  const [showReRequest, setShowReRequest] = useState(false);

  const hasToken = Boolean(initial.accessToken || initial.tokenHash);

  // Drop recovery tokens and error params from both fragment and query string once read.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    let dirty = Boolean(window.location.hash);
    for (const key of ['access_token', 'token_hash', 'code', 'error', 'error_description']) {
      if (params.has(key)) {
        params.delete(key);
        dirty = true;
      }
    }
    if (dirty) {
      const nextSearch = params.toString();
      window.history.replaceState(null, '', window.location.pathname + (nextSearch ? `?${nextSearch}` : ''));
    }
  }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (password !== confirm) {
      setError('দুটি পাসওয়ার্ড এক নয়।');
      return;
    }
    const strength = validateStrongPassword(password);
    if (!strength.valid) {
      setError(strength.errorBn);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/auth/password-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'complete',
          accessToken: initial.accessToken || undefined,
          tokenHash: initial.tokenHash || undefined,
          newPassword: password,
        }),
      });
      const data = (await response.json()) as { success?: boolean; errorBn?: string; accountKind?: 'staff' | 'customer'; reason?: string };
      if (data.success) {
        setDone(data.accountKind === 'customer' ? 'customer' : 'staff');
        setPassword('');
        setConfirm('');
      } else {
        setError(data.errorBn ?? 'পাসওয়ার্ড পরিবর্তন করা যায়নি।');
        if (data.reason === 'invalid_token') setShowReRequest(true);
      }
    } catch {
      setError('নেটওয়ার্ক সমস্যা। আবার চেষ্টা করুন।');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-[70vh] w-full max-w-md flex-col justify-center px-4 py-12">
      <div className="rounded-[var(--radius-lg)] border border-border bg-card p-6 shadow-sm">
        <h1 className="text-lg font-bold text-ink">পাসওয়ার্ড রিসেট</h1>
        <p className="mt-1 text-xs leading-relaxed text-muted">
          স্টাফ, ভেন্ডর ও গ্রাহক — সব অ্যাকাউন্টের জন্য একই রিসেট পেজ।
        </p>

        {done ? (
          <div className="mt-4 space-y-3">
            <p className="rounded-[var(--radius-md)] border border-success bg-bg p-3 text-xs font-medium text-success">
              পাসওয়ার্ড পরিবর্তন হয়েছে। এখন নতুন পাসওয়ার্ড দিয়ে লগইন করুন।
            </p>
            <div className="flex flex-wrap gap-2">
              <Link href={done === 'customer' ? '/account' : '/admin'} className="text-xs font-semibold text-ink underline">
                {done === 'customer' ? 'গ্রাহক লগইনে যান' : 'অ্যাডমিন লগইনে যান'}
              </Link>
              <Link href="/vendor" className="text-xs font-semibold text-ink underline">
                ভেন্ডর লগইন
              </Link>
            </div>
          </div>
        ) : hasToken ? (
          <>
          <form onSubmit={submit} className="mt-4 space-y-3">
            <div className="space-y-2">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-ink">নতুন পাসওয়ার্ড (১২+ অক্ষর) *</span>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    minLength={PASSWORD_MIN_LENGTH}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="কমপক্ষে ১২ অক্ষর (বড়/ছোট অক্ষর, সংখ্যা, চিহ্ন)"
                    required
                    className="w-full min-h-[44px] rounded-[var(--radius-md)] border border-border bg-card px-3 py-2 pr-10 text-base md:text-sm text-ink"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                    className="absolute right-0 top-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center text-muted hover:text-ink cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </label>
              <PasswordStrengthChecklist password={password} locale="bn" />
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-ink">নতুন পাসওয়ার্ড আবার লিখুন *</span>
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                placeholder="একই পাসওয়ার্ড"
                required
                className="w-full min-h-[44px] rounded-[var(--radius-md)] border border-border bg-card px-3 py-2 text-base md:text-sm text-ink"
              />
            </label>
            {error && <p className="text-xs font-medium text-danger">{error}</p>}
            <Button type="submit" variant="default" size="lg" disabled={busy} className="w-full">
              {busy ? 'সংরক্ষণ হচ্ছে…' : 'নতুন পাসওয়ার্ড সংরক্ষণ করুন'}
            </Button>
            <p className="text-[11px] leading-relaxed text-muted">
              সংরক্ষণ করলে এই অ্যাকাউন্টের সব চলমান লগইন সেশন বাতিল হয়ে যাবে।
            </p>
          </form>
          {showReRequest && (
            <div className="mt-4 space-y-2">
              <p className="text-xs leading-relaxed text-muted">লিংকটি আর কাজ করবে না। নতুন রিসেট লিংক চান:</p>
              <ForgotPasswordForm scope="any" />
            </div>
          )}
          </>
        ) : (
          <div className="mt-4 space-y-3">
            {error && (
              <p className="rounded-[var(--radius-md)] border border-danger bg-bg p-3 text-xs font-medium text-danger">
                {error}
              </p>
            )}
            <p className="text-xs leading-relaxed text-muted">
              বৈধ রিসেট লিংক পাওয়া যায়নি। নিচে আপনার অ্যাকাউন্টের ইমেইল দিন — নতুন লিংক পাঠানো হবে।
            </p>
            <ForgotPasswordForm scope="any" />
          </div>
        )}
      </div>
    </main>
  );
}
