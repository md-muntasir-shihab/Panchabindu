/**
 * Self-service "forgot password" for every identity in the shop:
 *   • staff roles (super_admin, marketing_manager, packaging_manager)
 *   • vendor logins (role `vendor` — the same admin identity store)
 *   • storefront customers (password accounts)
 *
 * Security rules baked in here:
 *   • the request endpoint is enumeration-safe: the same reply whether or not the email exists
 *   • per-email and per-IP rate limits before any email is sent
 *   • the new password is only written after Supabase verified the recovery token, and that
 *     verification is bound to the token's email — the client can never name the target account
 *   • applying a recovered password revokes every live session for that account
 */
import crypto from 'node:crypto';
import { normalizeEmail } from './contact';
import {
  findAdminUserByEmail,
  readAdminStore,
  setAdminPasswordByEmail,
  writeAdminStore,
} from '../admin/phase4a-service';
import {
  checkRateLimit,
  findPasswordCustomerByEmail,
  resetCustomerPasswordByEmail,
} from '../security/crypto-session';
import { createSupabaseRecoveryGateway, type RecoveryGateway } from './recovery-gateway';
import { validateStrongPassword } from '../security/password-policy';

export type ResetFailureReason =
  | 'invalid_email'
  | 'rate_limited'
  | 'not_configured'
  | 'invalid_token'
  | 'weak_password'
  | 'no_account';

export type ResetScope = 'staff' | 'customer' | 'any';

export interface PasswordResetDeps {
  gateway?: RecoveryGateway;
  lookupStaff?: (email: string) => unknown | null;
  lookupCustomer?: (email: string) => unknown | null;
  setStaffPassword?: (email: string, password: string) => { success: boolean; errorBn?: string };
  setCustomerPassword?: (email: string, password: string) => boolean;
  rateLimit?: (key: string, limit: number, windowMs: number) => { allowed: boolean };
  appUrl?: string;
}

export const PASSWORD_RESET_PATH = '/reset-password';

export const RESET_REQUEST_MESSAGE_BN =
  'এই ইমেইল নিবন্ধিত থাকলে রিসেট লিংক পাঠানো হয়েছে। ইনবক্স ও স্প্যাম ফোল্ডার দেখুন — লিংকটি এক ঘণ্টা বৈধ।';

const RATE_LIMITED_BN = 'অনেকবার চেষ্টা করা হয়েছে। ১৫ মিনিট পর আবার চেষ্টা করুন।';
const NOT_CONFIGURED_BN =
  'পাসওয়ার্ড রিসেট ইমেইল সেবা এখনো কনফিগার করা হয়নি। অনুগ্রহ করে সহায়তা নম্বরে যোগাযোগ করুন।';
const INVALID_TOKEN_BN = 'লিংকটির মেয়াদ শেষ হয়েছে বা এটি বৈধ নয়। আবার রিসেট লিংক চেয়ে নিন।';
const WEAK_PASSWORD_BN =
  'নতুন পাসওয়ার্ড কমপক্ষে ১২ অক্ষরের হতে হবে এবং বড়/ছোট হাতের অক্ষর, সংখ্যা ও বিশেষ চিহ্ন থাকতে হবে।';

export function resolveAppUrl(override?: string): string {
  const candidate = (override || process.env.APP_URL || '').trim().replace(/\/+$/, '');
  return candidate || 'https://panchabindu.vercel.app';
}

export function buildRecoveryRedirect(scope: ResetScope, appUrl?: string): string {
  return `${resolveAppUrl(appUrl)}${PASSWORD_RESET_PATH}?scope=${scope}`;
}

function logResetDeliveryFailure(kind: 'mailbox_not_ready' | 'send_failed', email: string, detail?: string): void {
  // Operator-visible only (never returned to the client, which stays
  // enumeration-safe). The digest keeps full addresses out of routine logs.
  const emailDigest = crypto.createHash('sha256').update(email).digest('hex').slice(0, 12);
  console.warn('[password-reset] delivery failed', { kind, emailDigest, detail });
}

export async function requestPasswordReset(
  input: { email: string; scope?: ResetScope; ip?: string },
  deps: PasswordResetDeps = {}
): Promise<{
  success: boolean;
  errorBn?: string;
  messageBn?: string;
  delivered?: boolean;
  reason?: ResetFailureReason;
}> {
  const email = normalizeEmail(input.email);
  if (!email) return { success: false, errorBn: 'সঠিক ইমেইল ঠিকানা লিখুন।', reason: 'invalid_email' };

  const scope: ResetScope = input.scope ?? 'any';
  const rateLimit = deps.rateLimit ?? checkRateLimit;

  if (!rateLimit(`password-reset:email:${email}`, 3, 15 * 60_000).allowed) {
    return { success: false, errorBn: RATE_LIMITED_BN, reason: 'rate_limited' };
  }
  if (input.ip && !rateLimit(`password-reset:ip:${input.ip}`, 10, 15 * 60_000).allowed) {
    return { success: false, errorBn: RATE_LIMITED_BN, reason: 'rate_limited' };
  }

  const gateway = deps.gateway ?? createSupabaseRecoveryGateway();
  if (!gateway.configured) return { success: false, errorBn: NOT_CONFIGURED_BN, reason: 'not_configured' };

  const lookupStaff = deps.lookupStaff ?? findAdminUserByEmail;
  const lookupCustomer = deps.lookupCustomer ?? findPasswordCustomerByEmail;

  const staffMatch = scope === 'customer' ? null : lookupStaff(email);
  const customerMatch = staffMatch == null && scope !== 'staff' ? lookupCustomer(email) : null;
  const target = staffMatch ?? customerMatch;

  // Enumeration-safe: unknown addresses get the exact same answer, and no mail is sent.
  if (!target) return { success: true, messageBn: RESET_REQUEST_MESSAGE_BN, delivered: false };

  const mailboxReady = await gateway.ensureMailbox(email);
  if (!mailboxReady) {
    logResetDeliveryFailure('mailbox_not_ready', email);
    return { success: true, messageBn: RESET_REQUEST_MESSAGE_BN, delivered: false };
  }

  const sent = await gateway.sendRecoveryEmail(email, buildRecoveryRedirect(scope, deps.appUrl));
  if (!sent.ok) logResetDeliveryFailure('send_failed', email, sent.error);
  return { success: true, messageBn: RESET_REQUEST_MESSAGE_BN, delivered: sent.ok };
}

const RECOVERY_TOKEN_REPLAY_TTL_MS = 2 * 60 * 60_000;
const consumedRecoveryTokensInMem = new Map<string, number>();

function hashRecoveryToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function isRecoveryTokenConsumed(tokenHashHex: string, nowMs: number): boolean {
  for (const [k, exp] of consumedRecoveryTokensInMem.entries()) {
    if (exp <= nowMs) consumedRecoveryTokensInMem.delete(k);
  }
  const memExp = consumedRecoveryTokensInMem.get(tokenHashHex);
  if (memExp && memExp > nowMs) return true;
  try {
    const store = readAdminStore() as { consumedRecoveryTokens?: Record<string, number> };
    const persistedExp = store.consumedRecoveryTokens?.[tokenHashHex];
    if (typeof persistedExp === 'number' && persistedExp > nowMs) {
      consumedRecoveryTokensInMem.set(tokenHashHex, persistedExp);
      return true;
    }
  } catch {
    // Unit tests without a runtime store rely on the in-memory replay map.
  }
  return false;
}

function markRecoveryTokenConsumed(tokenHashHex: string, nowMs: number): void {
  const expiresAt = nowMs + RECOVERY_TOKEN_REPLAY_TTL_MS;
  consumedRecoveryTokensInMem.set(tokenHashHex, expiresAt);
  try {
    const store = readAdminStore() as ReturnType<typeof readAdminStore> & {
      consumedRecoveryTokens?: Record<string, number>;
    };
    const nextMap: Record<string, number> = {};
    for (const [k, exp] of Object.entries(store.consumedRecoveryTokens ?? {})) {
      if (typeof exp === 'number' && exp > nowMs) nextMap[k] = exp;
    }
    nextMap[tokenHashHex] = expiresAt;
    store.consumedRecoveryTokens = nextMap;
    writeAdminStore(store);
  } catch {
    // In-memory replay guard already recorded.
  }
}

export async function completePasswordReset(
  input: { accessToken?: string; tokenHash?: string; newPassword: string; ip?: string },
  deps: PasswordResetDeps = {}
): Promise<{
  success: boolean;
  errorBn?: string;
  accountKind?: 'staff' | 'customer';
  email?: string;
  reason?: ResetFailureReason;
}> {
  const accessToken = (input.accessToken || '').trim();
  const tokenHash = (input.tokenHash || '').trim();
  const newPassword = input.newPassword || '';
  const strength = validateStrongPassword(newPassword);
  if (!strength.valid) {
    return { success: false, errorBn: strength.errorBn || WEAK_PASSWORD_BN, reason: 'weak_password' };
  }
  if (!accessToken && !tokenHash) return { success: false, errorBn: INVALID_TOKEN_BN, reason: 'invalid_token' };

  const rateLimit = deps.rateLimit ?? checkRateLimit;
  if (!rateLimit('password-reset:complete', 20, 15 * 60_000).allowed) {
    return { success: false, errorBn: RATE_LIMITED_BN, reason: 'rate_limited' };
  }
  if (input.ip && !rateLimit(`password-reset:complete:ip:${input.ip}`, 8, 15 * 60_000).allowed) {
    return { success: false, errorBn: RATE_LIMITED_BN, reason: 'rate_limited' };
  }

  const gateway = deps.gateway ?? createSupabaseRecoveryGateway();
  if (!gateway.configured) return { success: false, errorBn: NOT_CONFIGURED_BN, reason: 'not_configured' };

  const nowMs = Date.now();
  const accessTokenDigest = accessToken ? hashRecoveryToken(accessToken) : null;
  if (accessTokenDigest && isRecoveryTokenConsumed(accessTokenDigest, nowMs)) {
    return { success: false, errorBn: INVALID_TOKEN_BN, reason: 'invalid_token' };
  }

  const email = accessToken
    ? await gateway.verifyRecoveryToken(accessToken)
    : await gateway.verifyRecoveryOtp(tokenHash);
  if (!email) return { success: false, errorBn: INVALID_TOKEN_BN, reason: 'invalid_token' };

  const setStaffPassword = deps.setStaffPassword ?? setAdminPasswordByEmail;
  const setCustomerPassword = deps.setCustomerPassword ?? resetCustomerPasswordByEmail;

  const staffResult = setStaffPassword(email, newPassword);
  if (staffResult?.success) {
    if (accessTokenDigest) {
      markRecoveryTokenConsumed(accessTokenDigest, nowMs);
      await gateway.revokeRecoveryToken?.(accessToken);
    }
    return { success: true, accountKind: 'staff', email };
  }
  if (
    staffResult?.errorBn &&
    !staffResult.errorBn.includes('পাওয়া যায়নি') &&
    !staffResult.errorBn.includes('পাওয়া যায়নি')
  ) {
    return { success: false, errorBn: staffResult.errorBn, reason: 'weak_password' };
  }

  if (setCustomerPassword(email, newPassword)) {
    if (accessTokenDigest) {
      markRecoveryTokenConsumed(accessTokenDigest, nowMs);
      await gateway.revokeRecoveryToken?.(accessToken);
    }
    return { success: true, accountKind: 'customer', email };
  }

  return {
    success: false,
    errorBn: 'এই ইমেইলের সাথে যুক্ত কোনো সক্রিয় অ্যাকাউন্ট পাওয়া যায়নি।',
    reason: 'no_account',
  };
}
