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
  return (readEnv('SUPABASE_URL') || readEnv('NEXT_PUBLIC_SUPABASE_URL')).replace(/\/+$/, '');
}

function looksConfigured(value: string): boolean {
  return Boolean(value) && !/your-|placeholder|replace/i.test(value);
}

function supabasePublicKey(): string {
  return (
    readEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY') ||
    readEnv('SUPABASE_ANON_KEY') ||
    readEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY') ||
    readEnv('SUPABASE_PUBLISHABLE_KEY')
  );
}

export interface MailboxLookupUser {
  email?: string | null;
}

/**
 * Recognises GoTrue's "this mailbox already exists" outcomes from the admin
 * createUser API. Newer GoTrue versions return structured `code`/`status`
 * fields; older ones only have the human message — accept any of them so a
 * returning account is never mistaken for a creation failure (which would
 * silently suppress every subsequent recovery email for that account).
 */
export function isMailboxAlreadyExistsError(
  error: { message?: string; code?: string; status?: number } | null | undefined
): boolean {
  if (!error) return false;
  if (error.code === 'email_exists') return true;
  if (error.status === 422) return true;
  return /already|exists|registered|duplicate/i.test(error.message ?? '');
}

export function findMailboxUserByEmail(
  users: readonly MailboxLookupUser[],
  email: string
): MailboxLookupUser | null {
  const clean = email.trim().toLowerCase();
  if (!clean) return null;
  return users.find((u) => typeof u?.email === 'string' && u.email.trim().toLowerCase() === clean) ?? null;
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
  // flowType 'implicit' is load-bearing for recovery: resetPasswordForEmail must make GoTrue
  // redirect back with `#access_token=…&type=recovery`, which this server verifies cross-device
  // via getUser(). The supabase-js default (PKCE) would instead land on /reset-password with
  // `?code=…`, whose verifier lives only in the initiating client — a code exchanged on another
  // device (or by this stateless server client) can never be redeemed, so the reset page would
  // dead-end with "no valid link". Links carrying `?token_hash=…` (verifyOtp) still work too.
  const publicClient = configured
    ? createClient(url, anonKey, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
          detectSessionInUrl: false,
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
        if (isMailboxAlreadyExistsError(error)) return true;
        // Never fail silently: the operator must be able to see WHY no recovery
        // mail can be sent (bad service-role key, GoTrue outage, ...).
        console.warn('[password-recovery] mailbox creation failed', {
          error: error.message,
          code: (error as { code?: string }).code,
          status: (error as { status?: number }).status,
        });
        // Fallback: the mailbox may already exist even when creation failed for
        // an unrelated reason — verify by listing before giving up.
        try {
          for (let page = 1; page <= 3; page += 1) {
            const { data, error: listError } = await admin.auth.admin.listUsers({ page, perPage: 200 });
            if (listError || !data?.users?.length) break;
            if (findMailboxUserByEmail(data.users, email)) return true;
            if (data.users.length < 200) break;
          }
        } catch {
          // Fall through to false; the warning above already recorded the cause.
        }
        return false;
      } catch (caught) {
        console.warn('[password-recovery] mailbox creation threw', {
          error: caught instanceof Error ? caught.message : String(caught),
        });
        return false;
      }
    },
    async sendRecoveryEmail(email: string, redirectTo: string) {
      if (!publicClient) return { ok: false, error: 'RECOVERY_NOT_CONFIGURED' };
      try {
        const { error } = await publicClient.auth.resetPasswordForEmail(email, { redirectTo });
        if (error) {
          // Includes GoTrue's built-in-mailer rate limit ("Email rate limit
          // exceeded") — log it so operators can tell throttling apart from
          // a wrong address. The client reply stays enumeration-safe.
          console.warn('[password-recovery] recovery email send failed', { error: error.message });
        }
        return error ? { ok: false, error: error.message } : { ok: true };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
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
