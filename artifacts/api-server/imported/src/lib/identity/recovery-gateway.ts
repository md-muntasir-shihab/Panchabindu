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
import { createClient } from '@supabase/supabase-js';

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
      try {
        const { error } = await admin.auth.admin.createUser({
          email,
          // Real sign-in never happens through GoTrue; the password exists only to satisfy the API.
          password: `recovery-${crypto.randomUUID()}${crypto.randomUUID()}`,
          email_confirm: true,
          user_metadata: { app: 'panchabindu', purpose: 'password-recovery' },
        });
        if (!error) return true;
        // Already registered is the normal case for every account after the first request.
        if (/already|exists|registered/i.test(error.message ?? '')) return true;
        console.error('[recovery-gateway] ensureMailbox rejected:', String(error.message ?? 'unknown').slice(0, 120));
        return false;
      } catch (err) {
        console.error('[recovery-gateway] ensureMailbox failed:', err instanceof Error ? err.name : 'error');
        return false;
      }
    },
    async sendRecoveryEmail(email: string, redirectTo: string) {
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
