/**
 * Password recovery gateway backed by Supabase Auth (GoTrue).
 *
 * The shop keeps its own credential store (scrypt hashes + HMAC sessions); Supabase is used only
 * as the *mailbox and token authority* for self-service recovery:
 *   1. every account's email is mirrored into `auth.users` (email pre-confirmed, random password),
 *   2. `resetPasswordForEmail` sends Supabase's built-in recovery mail,
 *   3. the link returns to /reset-password with an access token, which we verify server-side
 *      before touching the shop's own password hash.
 *
 * Keeping the interface small makes the whole flow testable without network access.
 */
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { sendRoutedEmail, type EmailRoutingConfig } from '../notifications/email-router';
import { extractEmailAddress, isEmailAddress } from '../notifications/resend-client';

export interface RecoveryGateway {
  /** False when the deployment lacks Supabase URL / service-role key / anon key. */
  readonly configured: boolean;
  /** Idempotently make sure `auth.users` has this mailbox; returns false when it cannot be ensured. */
  ensureMailbox(email: string): Promise<boolean>;
  /** Ask Supabase to send its recovery email pointing at `redirectTo`. */
  sendRecoveryEmail(email: string, redirectTo: string): Promise<{ ok: boolean; error?: string }>;
  /** Exchange a recovery access token for the verified email (null when invalid/expired). */
  verifyRecoveryToken(accessToken: string): Promise<string | null>;
  /** Same, for links that carry `?token_hash=…` instead of a hash-fragment access token. */
  verifyRecoveryOtp(tokenHash: string): Promise<string | null>;
  /** Best-effort server-side revocation of a consumed recovery access token. */
  revokeRecoveryToken?(accessToken: string): Promise<void>;
}

function readEnv(key: string): string {
  return (process.env[key] ?? '').trim();
}

function supabaseUrl(): string {
  return (
    readEnv('SUPABASE_URL') ||
    readEnv('NEXT_PUBLIC_SUPABASE_URL') ||
    readEnv('VITE_SUPABASE_URL')
  ).replace(/\/+$/, '');
}

function looksConfigured(value: string): boolean {
  return Boolean(value) && !/your-|placeholder|replace/i.test(value);
}

function supabasePublicKey(): string {
  return (
    readEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY') ||
    readEnv('SUPABASE_ANON_KEY') ||
    readEnv('VITE_SUPABASE_ANON_KEY') ||
    readEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY') ||
    readEnv('SUPABASE_PUBLISHABLE_KEY') ||
    readEnv('VITE_SUPABASE_PUBLISHABLE_KEY')
  );
}

export function isRecoveryConfigured(): boolean {
  const url = supabaseUrl();
  const serviceKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = supabasePublicKey();
  return looksConfigured(url) && looksConfigured(serviceKey) && looksConfigured(anonKey);
}

export function isMailboxAlreadyExistsError(
  error: { code?: string; status?: number; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  const code = String(error.code ?? '').toLowerCase();
  if (code === 'email_exists' || code === 'user_already_exists') return true;
  const message = String(error.message ?? '');
  if (/already|exists|registered|duplicate/i.test(message)) return true;
  if (error.status === 422 && code !== 'validation_failed' && !/invalid/i.test(message)) {
    return true;
  }
  return false;
}

export function buildDirectRecoveryResetUrl(redirectTo: string, hashedToken: string): string {
  let origin = 'https://panchabindu.vercel.app';
  try {
    origin = new URL(redirectTo).origin;
  } catch {
    // Keep canonical default origin
  }
  return `${origin}/reset-password?token_hash=${encodeURIComponent(hashedToken)}&type=recovery`;
}

async function resolveTransactionalRecoveryEmailConfig(): Promise<{
  from: string;
  routing: EmailRoutingConfig;
  keys: { resend: string | null; brevo: string | null };
} | null> {
  let savedFrom = '';
  let savedResendKey: string | null = null;
  let savedBrevoKey: string | null = null;
  let savedRouting: Partial<EmailRoutingConfig> | null = null;

  try {
    const [{ getNotificationEmailSettings }, { readIntegrationSecret }] = await Promise.all([
      import('../notifications/admin-email'),
      import('../admin/phase4c-service'),
    ]);
    const settings = getNotificationEmailSettings();
    savedFrom = settings.fromEmail;
    savedRouting = {
      resendEnabled: settings.resendEnabled,
      brevoEnabled: settings.brevoEnabled,
      primaryProvider: settings.primaryProvider,
      fallbackEnabled: settings.fallbackEnabled,
    };
    savedResendKey = readIntegrationSecret('RESEND_API_KEY');
    savedBrevoKey = readIntegrationSecret('BREVO_API_KEY');
  } catch {
    // Fallback cleanly to environment variables if runtime store is unavailable.
  }

  const envResend = readEnv('RESEND_API_KEY');
  const envBrevo = readEnv('BREVO_API_KEY');
  const resendKey = looksConfigured(savedResendKey ?? '')
    ? savedResendKey!.trim()
    : looksConfigured(envResend)
      ? envResend
      : null;
  const brevoKey = looksConfigured(savedBrevoKey ?? '')
    ? savedBrevoKey!.trim()
    : looksConfigured(envBrevo)
      ? envBrevo
      : null;

  if (!resendKey && !brevoKey) return null;

  const candidateFrom =
    savedFrom ||
    readEnv('RESEND_FROM_EMAIL') ||
    readEnv('EMAIL_FROM') ||
    readEnv('BREVO_FROM_EMAIL');
  const extractedFrom = extractEmailAddress(candidateFrom);
  if (!candidateFrom || !isEmailAddress(extractedFrom)) return null;

  const routing: EmailRoutingConfig = {
    resendEnabled: Boolean(resendKey) && (savedRouting?.resendEnabled ?? true),
    brevoEnabled: Boolean(brevoKey) && (savedRouting?.brevoEnabled ?? true),
    primaryProvider: savedRouting?.primaryProvider ?? (resendKey ? 'resend' : 'brevo'),
    fallbackEnabled: savedRouting?.fallbackEnabled ?? true,
  };
  if (!routing.resendEnabled && !routing.brevoEnabled) {
    routing.resendEnabled = Boolean(resendKey);
    routing.brevoEnabled = Boolean(brevoKey);
  }

  return {
    from: candidateFrom,
    routing,
    keys: { resend: resendKey, brevo: brevoKey },
  };
}

export function createSupabaseRecoveryGateway(): RecoveryGateway {
  const url = supabaseUrl();
  const serviceKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = supabasePublicKey();
  const configured = isRecoveryConfigured();

  const admin = configured
    ? createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } })
    : null;
  const publicClient = configured
    ? createClient(url, anonKey, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
          detectSessionInUrl: false,
          // Server-initiated recovery emails must not emit PKCE ?code= links without a browser verifier.
          flowType: 'implicit',
        },
      })
    : null;

  return {
    configured,
    async ensureMailbox(email: string) {
      if (!admin) return false;
      const cleanEmail = email.trim().toLowerCase();
      try {
        const { error } = await admin.auth.admin.createUser({
          email: cleanEmail,
          // Real sign-in never happens through GoTrue; the password exists only to satisfy the API.
          password: `recovery-${crypto.randomUUID()}${crypto.randomUUID()}`,
          email_confirm: true,
          user_metadata: { app: 'panchabindu', purpose: 'password-recovery' },
        });
        if (!error) return true;
        // Already registered is the normal case for every account after the first request.
        if (isMailboxAlreadyExistsError(error)) return true;

        // Paginated fallback lookup in case GoTrue returned a non-standard error for an existing mailbox.
        const perPage = 200;
        for (let page = 1; page <= 25; page += 1) {
          const { data: listData, error: listError } = await admin.auth.admin.listUsers({
            page,
            perPage,
          });
          if (listError || !Array.isArray(listData?.users)) break;
          if (listData.users.some((u) => (u.email ?? '').trim().toLowerCase() === cleanEmail)) {
            return true;
          }
          if (listData.users.length < perPage) break;
        }

        console.error(
          '[recovery-gateway] ensureMailbox rejected:',
          String(error.code ?? error.status ?? 'unknown'),
          String(error.message ?? 'unknown').slice(0, 120)
        );
        return false;
      } catch (err) {
        console.error('[recovery-gateway] ensureMailbox failed:', err instanceof Error ? err.name : 'error');
        return false;
      }
    },
    async sendRecoveryEmail(email: string, redirectTo: string) {
      if (!publicClient && !admin) return { ok: false, error: 'RECOVERY_NOT_CONFIGURED' };

      // Prefer direct transactional delivery (Resend/Brevo failover) via admin.generateLink so
      // recovery emails are not throttled by Supabase's built-in 2/hr SMTP limit.
      if (admin) {
        try {
          const txConfig = await resolveTransactionalRecoveryEmailConfig();
          if (txConfig) {
            const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
              type: 'recovery',
              email,
              options: { redirectTo },
            });
            const hashedToken = linkData?.properties?.hashed_token?.trim();
            if (!linkError && hashedToken) {
              const resetUrl = buildDirectRecoveryResetUrl(redirectTo, hashedToken);
              const routed = await sendRoutedEmail({
                from: txConfig.from,
                to: email,
                subject: 'Panchabindu — পাসওয়ার্ড রিসেট লিংক (Password Reset)',
                text: [
                  'আসসালামু আলাইকুম,',
                  '',
                  'আপনার পঞ্চবিন্দু (Panchabindu) অ্যাকাউন্টের পাসওয়ার্ড রিসেট করার জন্য নিচের লিংকে ক্লিক করুন:',
                  resetUrl,
                  '',
                  'এই লিংকটি ১ ঘণ্টা বৈধ এবং একবার ব্যবহার করা যাবে। আপনি যদি এই অনুরোধ না করে থাকেন, তবে ইমেইলটি উপেক্ষা করুন।',
                  '',
                  '— Panchabindu Security',
                ].join('\n'),
                routing: txConfig.routing,
                keys: txConfig.keys,
              });
              if (routed.ok) {
                return { ok: true };
              }
              console.error(
                '[recovery-gateway] transactional recovery send failed, falling back to GoTrue:',
                String(routed.errorEn ?? 'unknown').slice(0, 120)
              );
            } else if (linkError) {
              console.error(
                '[recovery-gateway] generateLink failed, falling back to GoTrue:',
                String(linkError.message ?? 'unknown').slice(0, 120)
              );
            }
          }
        } catch (err) {
          console.error(
            '[recovery-gateway] transactional recovery error, falling back to GoTrue:',
            err instanceof Error ? err.name : 'error'
          );
        }
      }

      if (!publicClient) return { ok: false, error: 'RECOVERY_NOT_CONFIGURED' };
      try {
        const { error } = await publicClient.auth.resetPasswordForEmail(email, { redirectTo });
        if (error) {
          console.error('[recovery-gateway] sendRecoveryEmail rejected:', String(error.message ?? 'unknown').slice(0, 120));
          return { ok: false, error: error.message };
        }
        return { ok: true };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error('[recovery-gateway] sendRecoveryEmail failed:', error instanceof Error ? error.name : 'error');
        return { ok: false, error: message };
      }
    },
    async verifyRecoveryOtp(tokenHash: string) {
      if (!publicClient) return null;
      try {
        const { data, error } = await publicClient.auth.verifyOtp({ type: 'recovery', token_hash: tokenHash });
        if (error || !data?.user) return null;
        return data.user.email ? data.user.email.trim().toLowerCase() : null;
      } catch {
        return null;
      }
    },
    async verifyRecoveryToken(accessToken: string) {
      if (!admin && !publicClient) return null;
      if (admin) {
        try {
          const { data, error } = await admin.auth.getUser(accessToken);
          if (!error && data?.user?.email) {
            return data.user.email.trim().toLowerCase();
          }
        } catch {
          // Fall through to publicClient.auth.getUser
        }
      }
      if (!publicClient) return null;
      try {
        const { data, error } = await publicClient.auth.getUser(accessToken);
        if (error || !data?.user) return null;
        return data.user.email ? data.user.email.trim().toLowerCase() : null;
      } catch {
        return null;
      }
    },
    async revokeRecoveryToken(accessToken: string) {
      if (!admin || !accessToken) return;
      try {
        await admin.auth.admin.signOut(accessToken, 'global');
      } catch {
        // Best-effort GoTrue session invalidation; local single-use tracking enforces replay protection regardless.
      }
    },
  };
}
