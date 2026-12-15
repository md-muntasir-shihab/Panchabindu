// src/lib/security/crypto-session.ts
// Phase 1 Security Hardening:
//   - Password Hashing & Verification (node:crypto scrypt + timingSafeEqual)
//   - AES-256-GCM Secret Encryption at Rest (TOTP secrets & API credentials)
//   - Real RFC 6238 TOTP Verification (otpauth) with Replay Guard & Hashed Backup Codes
//   - Server-Verified Cryptographic Admin Sessions (HMAC-SHA256 + Session Registry + Rotation/Revocation)
//   - Customer Phone OTP Challenge (Hashed OTP, 5-min TTL, 5-attempt lockout, 60s cooldown) & Customer Sessions
//   - Sliding-Window Rate Limiter, CSRF/Origin Guard & Payload Size Validator

import crypto from 'node:crypto';
import path from 'node:path';
import { readLocalJsonStore, writeLocalJsonStore } from '../db/local-json-store';
import {
  hasActiveRuntimeContext,
  hasDurableRuntimeContext,
  recordRuntimeRateLimits,
} from '../db/runtime-persistence';
import * as OTPAuth from 'otpauth';
import { normalizeEmail, normalizePhone } from '../identity/contact';
import type { SystemRoleSlug } from '../../types/permissions';

// ============================================================================
// 1. KEY MANAGEMENT & AES-256-GCM ENCRYPTION AT REST
// ============================================================================

function getMasterSecretBytes(purpose: string): Buffer {
  const rawEnvKey = process.env.CREDENTIALS_ENCRYPTION_KEY?.trim();
  if (!rawEnvKey || rawEnvKey.length < 32 || /^0+$/.test(rawEnvKey) || /placeholder|replace|your-/i.test(rawEnvKey)) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'CRITICAL SECURITY ERROR: CREDENTIALS_ENCRYPTION_KEY environment variable is required in production.'
      );
    }
    throw new Error('CREDENTIALS_ENCRYPTION_KEY is required for local identity too.');
  }
  return crypto
    .createHmac('sha256', rawEnvKey)
    .update(`panchagarh-kdf-v1:${purpose}`)
    .digest();
}

/**
 * Encrypts sensitive secret strings (e.g. Base32 TOTP secret) using AES-256-GCM.
 * Output format: `enc:v1:<ivHex>:<authTagHex>:<ciphertextHex>`
 */
export function encryptSecretAtRest(plaintext: string): string {
  if (!plaintext) return '';
  if (plaintext.startsWith('enc:v1:')) return plaintext;
  const key = getMasterSecretBytes('aes-256-gcm-at-rest');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypts an `enc:v1:...` payload encrypted by `encryptSecretAtRest`.
 */
export function decryptSecretAtRest(encryptedPayload: string): string {
  if (!encryptedPayload) return '';
  if (!encryptedPayload.startsWith('enc:v1:')) {
    // Legacy migration support if called before store migration finishes
    return encryptedPayload;
  }
  const parts = encryptedPayload.split(':');
  if (parts.length !== 5) {
    throw new Error('Invalid encrypted secret format.');
  }
  const [, , ivHex, authTagHex, cipherHex] = parts;
  const key = getMasterSecretBytes('aes-256-gcm-at-rest');
  const iv = Buffer.from(ivHex!, 'hex');
  const authTag = Buffer.from(authTagHex!, 'hex');
  const ciphertext = Buffer.from(cipherHex!, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

// ============================================================================
// 2. PASSWORD HASHING & VERIFICATION (node:crypto scrypt + timingSafeEqual)
// ============================================================================

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

/**
 * Hashes a plaintext password using salted node:crypto scrypt.
 * Format: `scrypt$16384$8$1$<saltHex>$<derivedHex>`
 */
export function hashPassword(plainPassword: string): string {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(plainPassword, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

/**
 * Verifies a plaintext password against a stored `scrypt$...` hash in constant time.
 */
export function verifyPassword(
  plainPassword: string,
  storedHash: string | undefined | null
): boolean {
  if (!plainPassword || !storedHash || !storedHash.startsWith('scrypt$')) {
    return false;
  }
  const parts = storedHash.split('$');
  if (parts.length !== 6) return false;
  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const saltHex = parts[4];
  const expectedHex = parts[5];
  if (!saltHex || !expectedHex || !Number.isFinite(n) || !Number.isFinite(r) || !Number.isFinite(p)) {
    return false;
  }
  try {
    const salt = Buffer.from(saltHex, 'hex');
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const actualBuf = crypto.scryptSync(plainPassword, salt, expectedBuf.length, {
      N: n,
      r,
      p,
    });
    if (actualBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(actualBuf, expectedBuf);
  } catch {
    return false;
  }
}

// ============================================================================
// 3. RFC 6238 TOTP (otpauth) WITH REPLAY PROTECTION & BACKUP CODES
// ============================================================================

const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;

/**
 * Generates a unique cryptographically random 160-bit Base32 TOTP secret.
 */
export function generateUniqueTotpSecret(): string {
  const secret = new OTPAuth.Secret({ size: 20 });
  return secret.base32;
}

/**
 * Generates a deterministic but unique Base32 secret per seeded user ID so each
 * seeded account has its own distinct TOTP secret (never shared across users).
 */
export function deriveSeededUserTotpSecret(userId: string): string {
  const digest = crypto
    .createHmac('sha256', 'panchagarh-totp-seed-v1')
    .update(userId)
    .digest()
    .subarray(0, 20);
  const secret = new OTPAuth.Secret({ buffer: digest.buffer.slice(digest.byteOffset, digest.byteOffset + digest.byteLength) });
  return secret.base32;
}

export function buildTotpSetupUri(
  username: string,
  base32Secret: string,
  issuer = 'PanchabinduERP'
): string {
  const totp = new OTPAuth.TOTP({
    issuer,
    label: username,
    algorithm: 'SHA1',
    digits: TOTP_DIGITS,
    period: TOTP_PERIOD_SECONDS,
    secret: OTPAuth.Secret.fromBase32(base32Secret),
  });
  return totp.toString();
}

/**
 * Generates the current valid 6-digit RFC 6238 TOTP code for a Base32 secret.
 */
export function generateTotpCode(
  base32Secret: string,
  timestampMs: number = Date.now()
): string {
  const totp = new OTPAuth.TOTP({
    issuer: 'PanchabinduERP',
    algorithm: 'SHA1',
    digits: TOTP_DIGITS,
    period: TOTP_PERIOD_SECONDS,
    secret: OTPAuth.Secret.fromBase32(base32Secret),
  });
  return totp.generate({ timestamp: timestampMs });
}

export function hashBackupCode(rawCode: string): string {
  const normalized = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return crypto
    .createHmac('sha256', getMasterSecretBytes('backup-code-hash'))
    .update(normalized)
    .digest('hex');
}

export function generateRecoveryBackupCodes(count = 6): {
  plainCodes: string[];
  codeHashes: string[];
} {
  const plainCodes: string[] = [];
  const codeHashes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const raw = crypto.randomBytes(4).toString('hex').toUpperCase();
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
    plainCodes.push(formatted);
    codeHashes.push(hashBackupCode(formatted));
  }
  return { plainCodes, codeHashes };
}

/**
 * Verifies a 6-digit RFC 6238 TOTP code or an 8-char recovery backup code.
 * Enforces strict replay protection via `lastUsedStep`.
 */
export function verifyTotpWithReplayGuard(params: {
  base32Secret: string;
  token: string;
  lastUsedStep?: number | null;
  backupCodeHashes?: string[];
  timestampMs?: number;
}): {
  valid: boolean;
  matchedStep?: number;
  usedBackupCodeHash?: string;
  reasonBn?: string;
} {
  const rawToken = (params.token ?? '').trim();
  if (!rawToken) {
    return {
      valid: false,
      reasonBn: '৬ সংখ্যার Google Authenticator TOTP কোড আবশ্যক।',
    };
  }

  // Check if token is a recovery backup code (e.g. ABCD-1234 or 8 hex chars)
  const normalizedAlnum = rawToken.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (
    normalizedAlnum.length === 8 &&
    params.backupCodeHashes &&
    params.backupCodeHashes.length > 0
  ) {
    const candidateHash = hashBackupCode(normalizedAlnum);
    const matched = params.backupCodeHashes.find((h) => {
      try {
        return crypto.timingSafeEqual(
          Buffer.from(h, 'hex'),
          Buffer.from(candidateHash, 'hex')
        );
      } catch {
        return false;
      }
    });
    if (matched) {
      return {
        valid: true,
        usedBackupCodeHash: matched,
      };
    }
  }

  if (!/^\d{6}$/.test(rawToken)) {
    return {
      valid: false,
      reasonBn: 'সঠিক ৬ সংখ্যার সংখ্যাসূচক TOTP কোড দিন।',
    };
  }

  const nowMs = params.timestampMs ?? Date.now();
  try {
    const totp = new OTPAuth.TOTP({
      issuer: 'PanchabinduERP',
      algorithm: 'SHA1',
      digits: TOTP_DIGITS,
      period: TOTP_PERIOD_SECONDS,
      secret: OTPAuth.Secret.fromBase32(params.base32Secret),
    });

    const delta = totp.validate({
      token: rawToken,
      timestamp: nowMs,
      window: 1,
    });

    if (delta === null) {
      return {
        valid: false,
        reasonBn: 'Google Authenticator TOTP ৬ সংখ্যার কোডটি সঠিক নয় বা মেয়াদোত্তীর্ণ।',
      };
    }

    const currentStep = Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS) + delta;
    if (
      params.lastUsedStep !== undefined &&
      params.lastUsedStep !== null &&
      currentStep <= params.lastUsedStep
    ) {
      return {
        valid: false,
        reasonBn:
          'এই TOTP কোডটি ইতিমধ্যে ব্যবহৃত হয়েছে (Replay Blocked)। অনুগ্রহ করে পরবর্তী ৩০ সেকেন্ডের নতুন কোড দিন।',
      };
    }

    return {
      valid: true,
      matchedStep: currentStep,
    };
  } catch {
    return {
      valid: false,
      reasonBn: 'TOTP যাচাইকরণে ত্রুটি ঘটেছে।',
    };
  }
}

// ============================================================================
// 4. SERVER-VERIFIED CRYPTOGRAPHIC ADMIN SESSION REGISTRY
// ============================================================================

export const ADMIN_SESSION_COOKIE_NAME = 'bg_admin_session';
export const ADMIN_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export function isAuthBypassEnabled(): boolean {
  return (
    process.env.NODE_ENV !== 'production' &&
    process.env.NODE_ENV !== 'test' &&
    process.env.PANCHABINDU_ISOLATED_PREVIEW === '1' &&
    process.env.PANCHABINDU_BYPASS_AUTH === '1'
  );
}

export interface AdminSessionRecord {
  purpose?: 'workspace' | 'enrollment';
  sessionId: string;
  userId: string;
  username: string;
  roleSlug: SystemRoleSlug;
  csrfToken: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  ip?: string;
  userAgent?: string;
}

interface PersistedSessionStore {
  rateLimits?: Record<string, { timestamps: number[] }>;
  customerPrincipals: CustomerPrincipal[];
  adminSessions: AdminSessionRecord[];
  customerSessions: CustomerSessionRecord[];
  customerOtpChallenges: Record<string, CustomerOtpChallengeRecord>;
}

const SESSION_STORE_PATH = path.join(
  process.cwd(),
  '.data',
  'erp-security-sessions.json'
);

function readSessionStore(): PersistedSessionStore {
  try {
    const parsed = readLocalJsonStore<PersistedSessionStore>(SESSION_STORE_PATH, {
      arrays: ['customerPrincipals', 'adminSessions', 'customerSessions'],
      objects: ['customerOtpChallenges'],
    });
    if (parsed) {
      return {
        rateLimits: parsed.rateLimits ?? {},
        customerPrincipals: Array.isArray(parsed.customerPrincipals) ? parsed.customerPrincipals : [],
        adminSessions: Array.isArray(parsed.adminSessions)
          ? parsed.adminSessions
          : [],
        customerSessions: Array.isArray(parsed.customerSessions)
          ? parsed.customerSessions
          : [],
        customerOtpChallenges:
          parsed.customerOtpChallenges &&
          typeof parsed.customerOtpChallenges === 'object'
            ? parsed.customerOtpChallenges
            : {},
      };
    }
  } catch {
    throw new Error('Security session store is unavailable.');
  }
  return {
    customerPrincipals: [],
    adminSessions: [],
    customerSessions: [],
    customerOtpChallenges: {},
  };
}

function writeSessionStore(store: PersistedSessionStore): void {
  try {
    const nowIso = new Date().toISOString();
    // Prune expired sessions older than 24h to keep file small
    store.adminSessions = store.adminSessions
      .filter((s) => s.expiresAt > nowIso && !s.revokedAt)
      .slice(0, 500);
    store.customerSessions = store.customerSessions
      .filter((s) => s.expiresAt > nowIso && !s.revokedAt)
      .slice(0, 1000);
    writeLocalJsonStore(SESSION_STORE_PATH, store);
  } catch {
    throw new Error('Security session persistence failed.');
  }
}

function signSessionId(sessionId: string, domain: 'admin' | 'customer'): string {
  const mac = crypto
    .createHmac('sha256', getMasterSecretBytes(`session-hmac:${domain}`))
    .update(sessionId)
    .digest('hex');
  return `${sessionId}.${mac}`;
}

function verifySignedSessionId(
  token: string | undefined | null,
  domain: 'admin' | 'customer'
): string | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [sessionId, signatureHex] = parts;
  if (
    !sessionId ||
    !signatureHex ||
    !/^[a-f0-9]{48,64}$/i.test(sessionId) ||
    !/^[a-f0-9]{64}$/i.test(signatureHex)
  ) {
    return null;
  }
  const expectedToken = signSessionId(sessionId, domain);
  const expectedSigHex = expectedToken.split('.')[1]!;
  try {
    const a = Buffer.from(signatureHex, 'hex');
    const b = Buffer.from(expectedSigHex, 'hex');
    if (a.length !== b.length) return null;
    if (!crypto.timingSafeEqual(a, b)) return null;
    return sessionId;
  } catch {
    return null;
  }
}

/**
 * Creates a new cryptographically signed & server-registered Admin session.
 * Rotates/revokes any previous session token if provided.
 */
export function createAdminSession(params: {
  purpose?: 'workspace' | 'enrollment';
  userId: string;
  username: string;
  roleSlug: SystemRoleSlug;
  previousToken?: string | null;
  ip?: string;
  userAgent?: string;
}): {
  token: string;
  csrfToken: string;
  session: AdminSessionRecord;
} {
  const store = readSessionStore();
  if (params.previousToken) {
    const prevId = verifySignedSessionId(params.previousToken, 'admin');
    if (prevId) {
      for (const s of store.adminSessions) {
        if (s.sessionId === prevId) {
          s.revokedAt = new Date().toISOString();
        }
      }
    }
  }

  const sessionId = crypto.randomBytes(24).toString('hex');
  const csrfToken = crypto.randomBytes(24).toString('hex');
  const now = Date.now();
  const session: AdminSessionRecord = {
    purpose: params.purpose ?? 'workspace',
    sessionId,
    userId: params.userId,
    username: params.username,
    roleSlug: params.roleSlug,
    csrfToken,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + (params.purpose === 'enrollment' ? 10 * 60 * 1000 : ADMIN_SESSION_TTL_MS)).toISOString(),
    revokedAt: null,
    ip: params.ip,
    userAgent: params.userAgent,
  };

  store.adminSessions.unshift(session);
  writeSessionStore(store);

  return {
    token: signSessionId(sessionId, 'admin'),
    csrfToken,
    session,
  };
}

/**
 * Verifies an Admin session cookie token against HMAC signature, server session registry,
 * expiration timestamp, and revocation status. Never falls back to any default user.
 */
export function verifyAdminSessionToken(
  token: string | undefined | null
): AdminSessionRecord | null {
  if (process.env.NODE_ENV === 'production' && !hasDurableRuntimeContext()) return null;
  const sessionId = verifySignedSessionId(token, 'admin');
  if (sessionId) {
    const store = readSessionStore();
    const nowIso = new Date().toISOString();
    const found = store.adminSessions.find((s) => s.sessionId === sessionId);
    if (
      found &&
      !found.revokedAt &&
      Number.isFinite(Date.parse(found.expiresAt)) &&
      found.expiresAt > nowIso
    ) {
      return found;
    }
  }

  if (isAuthBypassEnabled()) {
    return {
      purpose: 'workspace',
      sessionId: 'bypass-admin-session',
      userId: 'usr-super-admin',
      username:
        process.env.PANCHABINDU_SANDBOX_ADMIN_USERNAME?.trim().toLowerCase() ||
        'admin',
      roleSlug: 'super_admin',
      csrfToken: 'bypass-csrf-token',
      createdAt: new Date(0).toISOString(),
      expiresAt: new Date(Date.now() + ADMIN_SESSION_TTL_MS).toISOString(),
      revokedAt: null,
    };
  }

  return null;
}

export function revokeAdminSession(tokenOrSessionId: string | undefined | null): void {
  if (!tokenOrSessionId) return;
  const sessionId =
    verifySignedSessionId(tokenOrSessionId, 'admin') ?? tokenOrSessionId;
  const store = readSessionStore();
  let changed = false;
  const nowIso = new Date().toISOString();
  for (const s of store.adminSessions) {
    if (s.sessionId === sessionId && !s.revokedAt) {
      s.revokedAt = nowIso;
      changed = true;
    }
  }
  if (changed) {
    writeSessionStore(store);
  }
}

export function revokeAllUserSessions(userId: string): void {
  if (!userId) return;
  const store = readSessionStore();
  let changed = false;
  const nowIso = new Date().toISOString();
  for (const s of store.adminSessions) {
    if (s.userId === userId && !s.revokedAt) {
      s.revokedAt = nowIso;
      changed = true;
    }
  }
  if (changed) {
    writeSessionStore(store);
  }
}

// ============================================================================
// 5. CUSTOMER PHONE OTP CHALLENGE & CUSTOMER SESSION MANAGEMENT
// ============================================================================

export const CUSTOMER_SESSION_COOKIE_NAME = 'bg_customer_session';
export const CUSTOMER_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const CUSTOMER_OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const CUSTOMER_OTP_MAX_ATTEMPTS = 5;
export const CUSTOMER_OTP_RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds

export interface CustomerOtpChallengeRecord {
  deliveryStatus?: 'SANDBOX_TEST_ONLY' | 'SENT_LIVE_SMS';
  phone: string;
  otpHash: string;
  saltHex: string;
  createdAtMs: number;
  expiresAtMs: number;
  attempts: number;
  lockedUntilMs: number | null;
}

export interface CustomerPrincipal {
  customerId: string;
  phone: string;
  phoneConfirmationStatus: 'SANDBOX_TEST_ONLY' | 'VERIFIED' | 'UNVERIFIED';
  authMethod?: 'password';
  email?: string | null;
  passwordHash?: string;
  isActive: boolean;
  totpEnabled?: boolean;
  totpSecretEncrypted?: string;
  pendingTotpSecretEncrypted?: string | null;
  pendingTotpExpiresAt?: string | null;
  lastUsedTotpStep?: number | null;
  backupCodeHashes?: string[];
}

export interface CustomerSessionRecord {
  sessionId: string;
  customerId: string;
  phone: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
}

export function isSmsOtpProviderConfigured(): boolean {
  // A key alone is not an implemented SMS delivery adapter.
  return false;
}

function hashCustomerOtp(otpCode: string, saltHex: string): string {
  return crypto
    .createHmac('sha256', getMasterSecretBytes('customer-otp'))
    .update(`${saltHex}:${otpCode.trim()}`)
    .digest('hex');
}

export function requestCustomerPhoneOtp(
  normalizedPhone: string,
  options?: { allowSandboxInNonProd?: boolean; nowMs?: number }
): {
  success: boolean;
  errorBn?: string;
  deliveryStatus: 'SENT_LIVE_SMS' | 'SANDBOX_TEST_ONLY' | 'NOT_INTEGRATED';
  sandboxOtpCode?: string;
  expiresInSeconds?: number;
  retryAfterSeconds?: number;
} {
  if (process.env.NODE_ENV === 'production' && !isSmsOtpProviderConfigured()) return {
    success: false, deliveryStatus: 'NOT_INTEGRATED', expiresInSeconds: 0, retryAfterSeconds: 0,
    errorBn: 'ফোন নিশ্চিতকরণ সার্ভিস উপলব্ধ নয় (NOT_INTEGRATED)।',
  };
  const nowMs = options?.allowSandboxInNonProd !== undefined && options.nowMs
    ? options.nowMs
    : Date.now();
  const store = readSessionStore();
  const existing = store.customerOtpChallenges[normalizedPhone];

  if (existing) {
    if (existing.lockedUntilMs && existing.lockedUntilMs > nowMs) {
      const waitSec = Math.ceil((existing.lockedUntilMs - nowMs) / 1000);
      return {
        success: false,
        deliveryStatus: isSmsOtpProviderConfigured()
          ? 'SENT_LIVE_SMS'
          : 'NOT_INTEGRATED',
        retryAfterSeconds: waitSec,
        errorBn: `অতিরিক্ত ভুল ওটিপি চেষ্টার কারণে এই নম্বরটি সাময়িকভাবে লক করা হয়েছে। ${waitSec} সেকেন্ড পর আবার চেষ্টা করুন।`,
      };
    }

    const elapsedMs = nowMs - existing.createdAtMs;
    if (elapsedMs < CUSTOMER_OTP_RESEND_COOLDOWN_MS) {
      const retryAfterSeconds = Math.ceil(
        (CUSTOMER_OTP_RESEND_COOLDOWN_MS - elapsedMs) / 1000
      );
      return {
        success: false,
        deliveryStatus: isSmsOtpProviderConfigured()
          ? 'SENT_LIVE_SMS'
          : 'NOT_INTEGRATED',
        retryAfterSeconds,
        errorBn: `নতুন ওটিপি কোডের জন্য অনুগ্রহ করে ${retryAfterSeconds} সেকেন্ড অপেক্ষা করুন।`,
      };
    }
  }

  const providerConfigured = isSmsOtpProviderConfigured();
  const allowSandbox =
    process.env.NODE_ENV !== 'production' &&
    (process.env.NODE_ENV === 'test' || process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH === '1') &&
    (options?.allowSandboxInNonProd ?? true);

  if (!providerConfigured && !allowSandbox) {
    return {
      success: false,
      deliveryStatus: 'NOT_INTEGRATED',
      errorBn:
        'এসএমএস ওটিপি সার্ভিস এই মুহূর্তে কনফিগার করা নেই (NOT_INTEGRATED)। অর্ডার ট্র্যাক করতে আপনার সিকিউর ট্র্যাকিং লিংক ব্যবহার করুন।',
    };
  }

  // Generate a cryptographically random 6-digit OTP (avoid '123456' to ensure static demo code never matches)
  let otpNumber = crypto.randomInt(100000, 999999);
  if (otpNumber === 123456) {
    otpNumber = 654321;
  }
  const otpCode = String(otpNumber);
  const saltHex = crypto.randomBytes(16).toString('hex');
  const otpHash = hashCustomerOtp(otpCode, saltHex);

  store.customerOtpChallenges[normalizedPhone] = {
    deliveryStatus: providerConfigured ? 'SENT_LIVE_SMS' : 'SANDBOX_TEST_ONLY',
    phone: normalizedPhone,
    otpHash,
    saltHex,
    createdAtMs: nowMs,
    expiresAtMs: nowMs + CUSTOMER_OTP_TTL_MS,
    attempts: 0,
    lockedUntilMs: null,
  };
  writeSessionStore(store);

  return {
    success: true,
    deliveryStatus: providerConfigured ? 'SENT_LIVE_SMS' : 'SANDBOX_TEST_ONLY',
    sandboxOtpCode: providerConfigured ? undefined : otpCode,
    expiresInSeconds: Math.floor(CUSTOMER_OTP_TTL_MS / 1000),
  };
}

export function verifyCustomerPhoneOtp(
  normalizedPhone: string,
  submittedOtp: string,
  nowMs: number = Date.now()
): {
  success: boolean;
  errorBn?: string;
  sessionToken?: string;
  session?: CustomerSessionRecord;
} {
  if (process.env.NODE_ENV === 'production' && !hasDurableRuntimeContext()) return {
    success: false, errorBn: 'ফোন নিশ্চিতকরণ সার্ভিস উপলব্ধ নয় (NOT_INTEGRATED)।',
  };
  const cleanOtp = (submittedOtp ?? '').trim();
  if (!/^\d{6}$/.test(cleanOtp)) {
    return {
      success: false,
      errorBn: 'সঠিক ৬ সংখ্যার ওটিপি (OTP) কোড দিন।',
    };
  }

  const store = readSessionStore();
  const challenge = store.customerOtpChallenges[normalizedPhone];

  if (process.env.NODE_ENV === 'production' && challenge?.deliveryStatus !== 'SENT_LIVE_SMS') {
    return { success: false, errorBn: 'ফোন নিশ্চিতকরণ সার্ভিস উপলব্ধ নয় (NOT_INTEGRATED)।' };
  }

  if (!challenge) {
    return {
      success: false,
      errorBn:
        'কোনো সক্রিয় ওটিপি অনুরোধ পাওয়া যায়নি। আগে "ওটিপি পাঠান" বাটনে ক্লিক করে নতুন কোড নিন।',
    };
  }

  if (challenge.lockedUntilMs && challenge.lockedUntilMs > nowMs) {
    const waitSec = Math.ceil((challenge.lockedUntilMs - nowMs) / 1000);
    return {
      success: false,
      errorBn: `অতিরিক্ত ভুল চেষ্টার কারণে ওটিপি যাচাই লক করা হয়েছে (${waitSec} সেকেন্ড পর চেষ্টা করুন)।`,
    };
  }

  if (nowMs > challenge.expiresAtMs) {
    delete store.customerOtpChallenges[normalizedPhone];
    writeSessionStore(store);
    return {
      success: false,
      errorBn: 'ওটিপি কোডের মেয়াদ (৫ মিনিট) শেষ হয়ে গেছে। অনুগ্রহ করে নতুন ওটিপি নিন।',
    };
  }

  const candidateHash = hashCustomerOtp(cleanOtp, challenge.saltHex);
  let matched: boolean;
  try {
    matched = crypto.timingSafeEqual(
      Buffer.from(challenge.otpHash, 'hex'),
      Buffer.from(candidateHash, 'hex')
    );
  } catch {
    matched = false;
  }

  if (!matched) {
    challenge.attempts += 1;
    if (challenge.attempts >= CUSTOMER_OTP_MAX_ATTEMPTS) {
      challenge.lockedUntilMs = nowMs + 15 * 60 * 1000; // 15 min lockout
      writeSessionStore(store);
      return {
        success: false,
        errorBn:
          '৫ বার ভুল ওটিপি দেওয়ার কারণে নিরাপত্তা লক চালু হয়েছে। ১৫ মিনিট পর আবার চেষ্টা করুন।',
      };
    }
    writeSessionStore(store);
    return {
      success: false,
      errorBn: `ওটিপি কোড সঠিক নয় (${challenge.attempts}/${CUSTOMER_OTP_MAX_ATTEMPTS} চেষ্টা)।`,
    };
  }

  // OTP verified! Consume challenge so it cannot be replayed
  delete store.customerOtpChallenges[normalizedPhone];

  const proof = challenge.deliveryStatus === 'SENT_LIVE_SMS' ? 'VERIFIED' : 'SANDBOX_TEST_ONLY';
  let principal = store.customerPrincipals.find((p) => p.phone === normalizedPhone && p.phoneConfirmationStatus === proof);
  if (principal && !principal.isActive) return { success: false, errorBn: 'অ্যাকাউন্ট নিষ্ক্রিয়।' };
  if (!principal) {
    principal = { customerId: crypto.randomUUID(), phone: normalizedPhone, phoneConfirmationStatus: proof, isActive: true };
    store.customerPrincipals.push(principal);
  }
  // Rotate previous sessions for this principal when a fresh OTP is consumed.
  for (const previous of store.customerSessions) {
    if (previous.customerId === principal.customerId) previous.revokedAt = new Date(nowMs).toISOString();
  }
  const sessionId = crypto.randomBytes(24).toString('hex');
  const session: CustomerSessionRecord = {
    sessionId,
    customerId: principal.customerId,
    phone: normalizedPhone,
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(nowMs + CUSTOMER_SESSION_TTL_MS).toISOString(),
    revokedAt: null,
  };

  store.customerSessions.unshift(session);
  writeSessionStore(store);

  return {
    success: true,
    sessionToken: signSessionId(sessionId, 'customer'),
    session,
  };
}

export function verifyCustomerSessionToken(
  token: string | undefined | null
): CustomerSessionRecord | null {
  if (process.env.NODE_ENV === 'production' && !hasDurableRuntimeContext()) return null;
  const sessionId = verifySignedSessionId(token, 'customer');
  if (sessionId) {
    const store = readSessionStore();
    const nowIso = new Date().toISOString();
    const found = store.customerSessions.find((s) => s.sessionId === sessionId);
    if (
      found &&
      !found.revokedAt &&
      Number.isFinite(Date.parse(found.expiresAt)) &&
      found.expiresAt > nowIso
    ) {
      const principal = store.customerPrincipals.find(
        (p) => p.customerId === found.customerId && p.phone === found.phone && p.isActive
      );
      if (
        principal &&
        !(
          process.env.NODE_ENV === 'production' &&
          principal.phoneConfirmationStatus !== 'VERIFIED' &&
          !(principal.authMethod === 'password' && principal.passwordHash)
        )
      ) {
        return found;
      }
    }
  }

  if (isAuthBypassEnabled()) {
    return {
      sessionId: 'bypass-customer-session',
      customerId: 'cust-bypass-default',
      phone: '01712345678',
      createdAt: new Date(0).toISOString(),
      expiresAt: new Date(Date.now() + CUSTOMER_SESSION_TTL_MS).toISOString(),
      revokedAt: null,
    };
  }

  return null;
}

/** Password accounts have their own immutable principal. Unverified identifiers
 * must never claim an existing OTP principal or historical orders by phone. */
const CUSTOMER_DUMMY_PASSWORD_HASH = hashPassword(crypto.randomBytes(24).toString('hex'));
function issuePasswordSession(store: PersistedSessionStore, principal: CustomerPrincipal) {
  const now = Date.now();
  const session: CustomerSessionRecord = { sessionId: crypto.randomBytes(24).toString('hex'), customerId: principal.customerId,
    phone: principal.phone, createdAt: new Date(now).toISOString(), expiresAt: new Date(now + CUSTOMER_SESSION_TTL_MS).toISOString(), revokedAt: null };
  store.customerSessions.unshift(session);
  writeSessionStore(store);
  return { sessionToken: signSessionId(session.sessionId, 'customer'), session, identifier: principal.email || principal.phone };
}

export function registerPasswordCustomer(input: { phone?: string; email: string; password: string }) {
  const email = normalizeEmail(input.email);
  if (!email) {
    return { success: false as const, errorBn: 'সঠিক ইমেইল ঠিকানা আবশ্যক — পাসওয়ার্ড রিসেট লিংক এই ঠিকানাতেই যাবে।' };
  }
  const phone = input.phone ? normalizePhone(input.phone) : null;
  if (input.phone && !phone) {
    return { success: false as const, errorBn: 'মোবাইল নম্বরটি সঠিক নয় (উদাহরণ: 01711002233)।' };
  }
  const store = readSessionStore();
  if ((phone && store.customerPrincipals.some(p => p.phone === phone)) ||
      store.customerPrincipals.some(p => p.email && normalizeEmail(p.email) === email)) {
    return { success: false as const, errorBn: 'এই নম্বর বা ইমেইল দিয়ে অ্যাকাউন্ট ইতিমধ্যে রয়েছে। লগইন করুন অথবা সহায়তা নিন।' };
  }
  const principal: CustomerPrincipal = { customerId: crypto.randomUUID(), phone: phone || '', email,
    phoneConfirmationStatus: 'UNVERIFIED', authMethod: 'password', passwordHash: hashPassword(input.password), isActive: true };
  store.customerPrincipals.push(principal);
  return { success: true as const, ...issuePasswordSession(store, principal) };
}

const CUSTOMER_MFA_CHALLENGE_TTL_MS = 5 * 60 * 1000;

function ensureBypassCustomerPrincipal(
  store: PersistedSessionStore,
  session: CustomerSessionRecord,
): CustomerPrincipal | null {
  let principal = store.customerPrincipals.find(
    (p) => p.customerId === session.customerId && p.isActive,
  );
  if (
    !principal &&
    isAuthBypassEnabled() &&
    session.sessionId === 'bypass-customer-session'
  ) {
    principal = {
      customerId: session.customerId,
      phone: session.phone,
      phoneConfirmationStatus: 'SANDBOX_TEST_ONLY',
      isActive: true,
    };
    store.customerPrincipals.push(principal);
  }
  return principal ?? null;
}

function createCustomerMfaChallenge(customerId: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      cid: customerId,
      exp: Date.now() + CUSTOMER_MFA_CHALLENGE_TTL_MS,
      purpose: 'customer-mfa-login',
    }),
    'utf8',
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getMasterSecretBytes('customer-mfa-challenge'))
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyCustomerMfaChallenge(token: string): string | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getMasterSecretBytes('customer-mfa-challenge'))
    .update(payload)
    .digest('base64url');
  try {
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      cid?: string;
      exp?: number;
      purpose?: string;
    };
    if (
      parsed.purpose !== 'customer-mfa-login' ||
      typeof parsed.cid !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    return parsed.cid;
  } catch {
    return null;
  }
}

export function loginPasswordCustomer(
  identifier: string,
  password: string,
  totpCode?: string,
) {
  const store = readSessionStore();
  const emailKey = normalizeEmail(identifier);
  const phoneKey = normalizePhone(identifier);
  const principal = store.customerPrincipals.find(
    (p) =>
      p.authMethod === 'password' &&
      ((emailKey !== null && p.email && normalizeEmail(p.email) === emailKey) ||
        (phoneKey !== null && p.phone === phoneKey)),
  );
  const valid = verifyPassword(password, principal?.passwordHash ?? CUSTOMER_DUMMY_PASSWORD_HASH);
  if (!principal || !principal.isActive || !valid) {
    return { success: false as const, errorBn: 'নম্বর/ইমেইল বা পাসওয়ার্ড সঠিক নয়।' };
  }
  if (principal.totpEnabled && principal.totpSecretEncrypted) {
    const cleanCode = totpCode?.trim();
    if (!cleanCode) {
      return {
        success: false as const,
        requiresTotp: true as const,
        mfaChallengeToken: createCustomerMfaChallenge(principal.customerId),
        errorBn: 'আপনার অথেনটিকেটর অ্যাপ থেকে ৬ সংখ্যার 2FA কোড অথবা ব্যাকআপ কোড দিন।',
      };
    }
    const check = verifyTotpWithReplayGuard({
      base32Secret: decryptSecretAtRest(principal.totpSecretEncrypted),
      token: cleanCode,
      lastUsedStep: principal.lastUsedTotpStep,
      backupCodeHashes: principal.backupCodeHashes,
    });
    if (!check.valid) {
      return {
        success: false as const,
        requiresTotp: true as const,
        errorBn: check.reasonBn ?? 'সঠিক ৬-ডিজিট TOTP বা ব্যাকআপ কোড দিন।',
      };
    }
    if (check.usedBackupCodeHash) {
      principal.backupCodeHashes = (principal.backupCodeHashes ?? []).filter(
        (h) => h !== check.usedBackupCodeHash,
      );
    } else if (check.matchedStep !== undefined) {
      principal.lastUsedTotpStep = check.matchedStep;
    }
  }
  return { success: true as const, ...issuePasswordSession(store, principal) };
}

export function completeCustomerMfaLogin(challengeToken: string, totpCode: string) {
  const challengeHash = crypto.createHash('sha256').update(challengeToken).digest('hex').slice(0, 24);
  if (!checkRateLimit(`customer-mfa-challenge:${challengeHash}`, 5, 15 * 60_000).allowed) {
    return {
      success: false as const,
      errorBn: 'অনেকবার ভুল 2FA কোড দেওয়া হয়েছে। আবার পাসওয়ার্ড দিয়ে লগইন করুন।',
    };
  }
  const customerId = verifyCustomerMfaChallenge(challengeToken);
  if (!customerId) {
    return {
      success: false as const,
      errorBn: '2FA চ্যালেঞ্জের মেয়াদ শেষ বা অবৈধ। আবার পাসওয়ার্ড দিয়ে লগইন করুন।',
    };
  }
  if (!checkRateLimit(`customer-mfa-customer:${customerId}`, 10, 15 * 60_000).allowed) {
    return {
      success: false as const,
      errorBn: 'অনেকবার ভুল 2FA চেষ্টা হয়েছে। ১৫ মিনিট পর আবার চেষ্টা করুন।',
    };
  }
  const store = readSessionStore();
  const principal = store.customerPrincipals.find(
    (p) => p.customerId === customerId && p.isActive && p.totpEnabled && p.totpSecretEncrypted,
  );
  if (!principal || !principal.totpSecretEncrypted) {
    return { success: false as const, errorBn: 'অ্যাকাউন্ট পাওয়া যায়নি।' };
  }
  const check = verifyTotpWithReplayGuard({
    base32Secret: decryptSecretAtRest(principal.totpSecretEncrypted),
    token: totpCode,
    lastUsedStep: principal.lastUsedTotpStep,
    backupCodeHashes: principal.backupCodeHashes,
  });
  if (!check.valid) {
    return {
      success: false as const,
      errorBn: check.reasonBn ?? 'সঠিক ৬-ডিজিট TOTP বা ব্যাকআপ কোড দিন।',
    };
  }
  if (check.usedBackupCodeHash) {
    principal.backupCodeHashes = (principal.backupCodeHashes ?? []).filter(
      (h) => h !== check.usedBackupCodeHash,
    );
  } else if (check.matchedStep !== undefined) {
    principal.lastUsedTotpStep = check.matchedStep;
  }
  return { success: true as const, ...issuePasswordSession(store, principal) };
}

export function getCustomerSessionProfile(
  session: CustomerSessionRecord,
): { identifier: string; email: string | null; phone: string; totpEnabled: boolean } | null {
  const principal = readSessionStore().customerPrincipals.find(
    (p) => p.customerId === session.customerId && p.isActive,
  );
  if (principal) {
    return {
      identifier: principal.email || principal.phone,
      email: principal.email ?? null,
      phone: principal.phone,
      totpEnabled: Boolean(principal.totpEnabled && principal.totpSecretEncrypted),
    };
  }
  if (isAuthBypassEnabled() && session.sessionId === 'bypass-customer-session') {
    return { identifier: session.phone, email: null, phone: session.phone, totpEnabled: false };
  }
  return null;
}

/** CRM phone key → every customer account that owns it (active or not). */
export function findCustomerIdsByPhone(phone: string): string[] {
  return readSessionStore()
    .customerPrincipals.filter((p) => p.phone === phone)
    .map((p) => p.customerId);
}

/**
 * Erasure support: strip the identifier from the account, disable sign-in and revoke its
 * live sessions. Orders and money are untouched — this only owns identity.
 */
export function anonymizeCustomerPrincipals(phone: string, placeholderPhone: string): number {
  const store = readSessionStore();
  const targets = store.customerPrincipals.filter((p) => p.phone === phone);
  if (targets.length === 0) return 0;

  const targetIds = new Set(targets.map((p) => p.customerId));
  for (const principal of targets) {
    principal.phone = placeholderPhone;
    principal.email = null;
    principal.isActive = false;
    principal.authMethod = undefined;
    principal.passwordHash = hashPassword(crypto.randomBytes(24).toString('hex'));
    principal.totpEnabled = false;
    principal.totpSecretEncrypted = undefined;
    principal.pendingTotpSecretEncrypted = null;
    principal.pendingTotpExpiresAt = null;
    principal.lastUsedTotpStep = null;
    principal.backupCodeHashes = [];
  }
  const nowIso = new Date().toISOString();
  for (const session of store.customerSessions) {
    if (targetIds.has(session.customerId) && !session.revokedAt) session.revokedAt = nowIso;
  }
  writeSessionStore(store);
  return targets.length;
}

export function changeCustomerPassword(
  session: CustomerSessionRecord,
  currentPassword: string,
  newPassword: string,
  totpCode?: string
): boolean {
  const store = readSessionStore();
  const principal = store.customerPrincipals.find(p => p.customerId === session.customerId && p.authMethod === 'password' && p.isActive);
  if (!principal || !verifyPassword(currentPassword, principal.passwordHash)) return false;
  if (principal.totpEnabled && principal.totpSecretEncrypted) {
    if (!totpCode?.trim()) return false;
    const check = verifyTotpWithReplayGuard({
      base32Secret: decryptSecretAtRest(principal.totpSecretEncrypted),
      token: totpCode.trim(),
      lastUsedStep: principal.lastUsedTotpStep,
      backupCodeHashes: principal.backupCodeHashes,
    });
    if (!check.valid) return false;
    if (check.usedBackupCodeHash) {
      principal.backupCodeHashes = (principal.backupCodeHashes ?? []).filter(
        (h) => h !== check.usedBackupCodeHash
      );
    } else if (check.matchedStep !== undefined) {
      principal.lastUsedTotpStep = check.matchedStep;
    }
  }
  principal.passwordHash = hashPassword(newPassword);
  for (const current of store.customerSessions) if (current.customerId === principal.customerId) current.revokedAt = new Date().toISOString();
  writeSessionStore(store);
  return true;
}

/** Self-service recovery: the account that owns this mailbox (active password accounts only). */
export function findPasswordCustomerByEmail(email: string): { customerId: string; email: string; phone: string } | null {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail) return null;
  const principal = readSessionStore().customerPrincipals.find(
    p => p.authMethod === 'password' && p.isActive && p.email && normalizeEmail(p.email) === cleanEmail
  );
  return principal ? { customerId: principal.customerId, email: cleanEmail, phone: principal.phone } : null;
}

/** Applies a recovered password after the emailed token was verified; revokes live sessions. */
export function resetCustomerPasswordByEmail(email: string, newPassword: string): boolean {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail || typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) return false;
  const store = readSessionStore();
  const principal = store.customerPrincipals.find(
    p => p.authMethod === 'password' && p.isActive && p.email && normalizeEmail(p.email) === cleanEmail
  );
  if (!principal) return false;
  principal.passwordHash = hashPassword(newPassword);
  const nowIso = new Date().toISOString();
  for (const session of store.customerSessions) {
    if (session.customerId === principal.customerId && !session.revokedAt) session.revokedAt = nowIso;
  }
  writeSessionStore(store);
  return true;
}

export function startCustomerMfaSetup(
  session: CustomerSessionRecord,
  options?: { currentPassword?: string; rotate?: boolean; skipPasswordCheckForBypass?: boolean },
): { success: boolean; errorBn?: string; setupUri?: string; manualSecret?: string } {
  const store = readSessionStore();
  const principal = ensureBypassCustomerPrincipal(store, session);
  if (!principal) {
    return { success: false, errorBn: 'গ্রাহক অ্যাকাউন্ট খুঁজে পাওয়া যায়নি।' };
  }
  const bypassAllowed =
    Boolean(options?.skipPasswordCheckForBypass) &&
    isAuthBypassEnabled() &&
    session.sessionId === 'bypass-customer-session';
  if (!bypassAllowed && principal.authMethod === 'password') {
    if (!verifyPassword(options?.currentPassword ?? '', principal.passwordHash)) {
      return { success: false, errorBn: 'বর্তমান পাসওয়ার্ড সঠিক নয়।' };
    }
  }
  if (principal.totpEnabled && principal.totpSecretEncrypted && !options?.rotate) {
    return { success: false, errorBn: '2FA ইতিমধ্যে চালু আছে।' };
  }
  const secret = generateUniqueTotpSecret();
  principal.pendingTotpSecretEncrypted = encryptSecretAtRest(secret);
  principal.pendingTotpExpiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  writeSessionStore(store);
  const label = principal.email || principal.phone || principal.customerId;
  return {
    success: true,
    setupUri: buildTotpSetupUri(label, secret, 'Panchabindu'),
    manualSecret: secret,
  };
}

export function enableCustomerMfa(
  session: CustomerSessionRecord,
  options: { currentPassword?: string; totpCode: string; skipPasswordCheckForBypass?: boolean },
): {
  success: boolean;
  errorBn?: string;
  recoveryBackupCodes?: string[];
  refreshedSessionToken?: string;
} {
  const store = readSessionStore();
  const principal = ensureBypassCustomerPrincipal(store, session);
  if (!principal) {
    return { success: false, errorBn: 'গ্রাহক অ্যাকাউন্ট খুঁজে পাওয়া যায়নি।' };
  }
  const bypassAllowed =
    Boolean(options.skipPasswordCheckForBypass) &&
    isAuthBypassEnabled() &&
    session.sessionId === 'bypass-customer-session';
  if (!bypassAllowed && principal.authMethod === 'password') {
    if (!verifyPassword(options.currentPassword ?? '', principal.passwordHash)) {
      return { success: false, errorBn: 'বর্তমান পাসওয়ার্ড সঠিক নয়।' };
    }
  }
  if (
    !principal.pendingTotpSecretEncrypted ||
    !principal.pendingTotpExpiresAt ||
    Date.parse(principal.pendingTotpExpiresAt) <= Date.now()
  ) {
    return { success: false, errorBn: '2FA সেটআপের মেয়াদ শেষ হয়েছে; আবার শুরু করুন।' };
  }
  const check = verifyTotpWithReplayGuard({
    base32Secret: decryptSecretAtRest(principal.pendingTotpSecretEncrypted),
    token: options.totpCode,
  });
  if (!check.valid || check.matchedStep === undefined) {
    return { success: false, errorBn: check.reasonBn ?? 'সঠিক ৬-ডিজিট অথেনটিকেটর কোড দিন।' };
  }
  const recovery = generateRecoveryBackupCodes(8);
  principal.totpSecretEncrypted = principal.pendingTotpSecretEncrypted;
  principal.pendingTotpSecretEncrypted = null;
  principal.pendingTotpExpiresAt = null;
  principal.totpEnabled = true;
  principal.lastUsedTotpStep = check.matchedStep;
  principal.backupCodeHashes = recovery.codeHashes;

  const nowIso = new Date().toISOString();
  for (const s of store.customerSessions) {
    if (s.customerId === principal.customerId && !s.revokedAt) {
      s.revokedAt = nowIso;
    }
  }

  let refreshedSessionToken: string | undefined;
  if (session.sessionId !== 'bypass-customer-session') {
    const fresh = issuePasswordSession(store, principal);
    refreshedSessionToken = fresh.sessionToken;
  } else {
    writeSessionStore(store);
  }
  return {
    success: true,
    recoveryBackupCodes: recovery.plainCodes,
    refreshedSessionToken,
  };
}

export function disableCustomerMfa(
  session: CustomerSessionRecord,
  options: { currentPassword?: string; totpCode: string; skipPasswordCheckForBypass?: boolean },
): { success: boolean; errorBn?: string; refreshedSessionToken?: string } {
  const store = readSessionStore();
  const principal = ensureBypassCustomerPrincipal(store, session);
  if (!principal || !principal.totpEnabled || !principal.totpSecretEncrypted) {
    return { success: false, errorBn: '2FA বর্তমানে চালু নেই।' };
  }
  const bypassAllowed =
    Boolean(options.skipPasswordCheckForBypass) &&
    isAuthBypassEnabled() &&
    session.sessionId === 'bypass-customer-session';
  if (!bypassAllowed && principal.authMethod === 'password') {
    if (!verifyPassword(options.currentPassword ?? '', principal.passwordHash)) {
      return { success: false, errorBn: 'বর্তমান পাসওয়ার্ড সঠিক নয়।' };
    }
  }
  const check = verifyTotpWithReplayGuard({
    base32Secret: decryptSecretAtRest(principal.totpSecretEncrypted),
    token: options.totpCode,
    lastUsedStep: principal.lastUsedTotpStep,
    backupCodeHashes: [],
  });
  if (!check.valid) {
    return { success: false, errorBn: check.reasonBn ?? 'সঠিক ৬-ডিজিট অথেনটিকেটর কোড দিন।' };
  }
  principal.totpEnabled = false;
  principal.totpSecretEncrypted = undefined;
  principal.pendingTotpSecretEncrypted = null;
  principal.pendingTotpExpiresAt = null;
  principal.lastUsedTotpStep = null;
  principal.backupCodeHashes = [];

  const nowIso = new Date().toISOString();
  for (const s of store.customerSessions) {
    if (s.customerId === principal.customerId && !s.revokedAt) {
      s.revokedAt = nowIso;
    }
  }

  let refreshedSessionToken: string | undefined;
  if (session.sessionId !== 'bypass-customer-session') {
    const fresh = issuePasswordSession(store, principal);
    refreshedSessionToken = fresh.sessionToken;
  } else {
    writeSessionStore(store);
  }
  return { success: true, refreshedSessionToken };
}


export function revokeCustomerSession(token: string | undefined | null): void {
  const sessionId = verifySignedSessionId(token, 'customer');
  if (!sessionId) return;
  const store = readSessionStore();
  const nowIso = new Date().toISOString();
  for (const s of store.customerSessions) {
    if (s.sessionId === sessionId && !s.revokedAt) {
      s.revokedAt = nowIso;
    }
  }
  writeSessionStore(store);
}

// ============================================================================
// 6. RATE LIMITING, ORIGIN/CSRF PROTECTION & REQUEST PAYLOAD GUARDS
// ============================================================================

interface RateLimitBucket {
  timestamps: number[];
}

const rateLimitBuckets = new Map<string, RateLimitBucket>();

export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
  nowMs: number = Date.now()
): {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
} {
  const cutoff = nowMs - windowMs;
  const persistent = hasActiveRuntimeContext() ? readSessionStore() : null;
  const rateKey = crypto.createHash('sha256').update(key).digest('hex');
  const bucket = persistent?.rateLimits?.[rateKey] ?? rateLimitBuckets.get(key) ?? { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

  const persistBucket = (): void => {
    if (!persistent) return;
    const pruned = Object.fromEntries(
      Object.entries(persistent.rateLimits ?? {}).filter(([, value]) =>
        value.timestamps.some((timestamp) => timestamp > nowMs - 86_400_000)
      )
    );
    pruned[rateKey] = bucket;
    persistent.rateLimits = pruned;
    writeSessionStore(persistent);
    recordRuntimeRateLimits(pruned);
  };

  if (bucket.timestamps.length >= maxRequests) {
    const oldest = bucket.timestamps[0] ?? nowMs;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + windowMs - nowMs) / 1000)
    );
    rateLimitBuckets.set(key, bucket);
    persistBucket();
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  bucket.timestamps.push(nowMs);
  rateLimitBuckets.set(key, bucket);
  persistBucket();
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - bucket.timestamps.length),
    retryAfterSeconds: 0,
  };
}

export function resetRateLimitsForTest(): void {
  rateLimitBuckets.clear();
  if (process.env.NODE_ENV === 'test') {
    try {
      const store = readSessionStore();
      if (store.rateLimits && Object.keys(store.rateLimits).length > 0) {
        store.rateLimits = {};
        writeSessionStore(store);
      }
    } catch {
      // Ignore if test has not initialized a local .data directory yet.
    }
  }
}

export function shouldTrustProxyHeaders(): boolean {
  const explicit = process.env.PANCHABINDU_TRUST_PROXY_HEADERS?.trim();
  if (explicit === '0') return false;
  if (explicit === '1') return true;
  return process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
}

/**
 * Salted digest of a request IP for analytics correlation.
 *
 * Never the address itself: one rotating salt (default: 6-hour buckets) is mixed with the
 * IP and hashed, so the value lets an admin spot "the same network" or join a support ticket
 * inside a working day, but cannot be reversed and cannot follow a visitor for weeks.
 * `CREDENTIALS_ENCRYPTION_KEY` seeds the salt, so the digest changes if that key rotates.
 */
export function hashIpForAnalytics(
  ip: string,
  atMs: number = Date.now(),
  bucketMs: number = 6 * 3_600_000,
): string | undefined {
  const value = (ip ?? '').trim();
  if (!value || value === 'untrusted-proxy' || value === '127.0.0.1' || value === '::1') {
    return undefined;
  }
  const secret =
    process.env.ANALYTICS_IP_PEPPER?.trim() ||
    process.env.CREDENTIALS_ENCRYPTION_KEY?.trim() ||
    'panchabindu-analytics-ip';
  const bucket = Math.floor(atMs / bucketMs);
  return crypto
    .createHash('sha256')
    .update(`${secret}|${bucket}|${value}`)
    .digest('hex')
    .slice(0, 32);
}

export function getClientIpFromRequest(req: Request): string {
  if (!shouldTrustProxyHeaders()) return 'untrusted-proxy';
  const isVercel = process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
  if (isVercel) {
    const vercelForwarded = req.headers.get('x-vercel-forwarded-for');
    if (vercelForwarded) {
      const first = vercelForwarded.split(',')[0]?.trim();
      if (first) return first;
    }
  }
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0]?.trim() || '127.0.0.1';
  }
  return req.headers.get('x-real-ip')?.trim() || '127.0.0.1';
}

/**
 * Extracts the signed Admin session token from either X-Admin-Session-Token header,
 * Authorization Bearer header, or bg_admin_session cookie (supports cross-origin iframes).
 */
export function extractAdminSessionTokenFromRequest(
  req: Request
): string | undefined {
  const headerToken = req.headers.get('x-admin-session-token')?.trim();
  if (headerToken) return headerToken;

  const authHeader = req.headers.get('authorization')?.trim();
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (bearer) return bearer;
  }

  const cookieHeader = req.headers.get('cookie');
  if (cookieHeader) {
    const parts = cookieHeader.split(';');
    for (const part of parts) {
      const [rawName, ...rest] = part.trim().split('=');
      if (rawName === ADMIN_SESSION_COOKIE_NAME) {
        const val = rest.join('=').trim();
        if (val) {
          try {
            return decodeURIComponent(val);
          } catch {
            return undefined;
          }
        }
      }
    }
  }
  return undefined;
}

/**
 * Verifies same-origin / CSRF safety for state-changing requests.
 * Require the exact request origin. Never trust client-supplied forwarded hosts or preview suffixes.
 */
export function verifyOriginAndCsrf(
  req: Request,
  session?: AdminSessionRecord | null
): { ok: boolean; errorBn?: string } {
  if (isAuthBypassEnabled()) {
    return { ok: true };
  }
  const origin = req.headers.get('origin');
  try {
    const configured = process.env.APP_URL?.trim();
    // Next may reconstruct req.url using an internal host. Production must pin the
    // public target origin in server configuration, never a forwarded request header.
    if (!configured && process.env.NODE_ENV === 'production') return { ok: false, errorBn: 'APP_URL কনফিগার করা প্রয়োজন।' };
    const target = new URL(configured || req.url);
    if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password ||
        (configured && (target.pathname !== '/' || target.search || target.hash)) ||
        !origin || origin === 'null' || new URL(origin).origin !== target.origin || req.headers.get('sec-fetch-site') === 'cross-site') {
      return { ok: false, errorBn: 'ক্রস-অরিজিন (CSRF) অনুরোধ প্রত্যাখ্যান করা হয়েছে।' };
    }
  } catch {
    return { ok: false, errorBn: 'অবৈধ Origin হেডার (CSRF Guard)।' };
  }

  const csrfHeader = req.headers.get('x-csrf-token');
  const csrfMatches = (() => {
    if (!session) return true;
    if (!csrfHeader || !session.csrfToken) return false;
    const a = Buffer.from(csrfHeader, 'utf8');
    const b = Buffer.from(session.csrfToken, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  })();
  if (session && !csrfMatches) {
    return {
      ok: false,
      errorBn: 'অবৈধ CSRF টোকেন। অনুগ্রহ করে পেজটি রিফ্রেশ করে আবার চেষ্টা করুন।',
    };
  }

  return { ok: true };
}

/**
 * Enforces a maximum payload size on incoming JSON bodies to prevent DoS.
 */
export function assertJsonBodySize(
  rawBody: string,
  maxBytes = 256 * 1024
): { ok: boolean; errorBn?: string } {
  if (Buffer.byteLength(rawBody, 'utf8') > maxBytes) {
    return {
      ok: false,
      errorBn: 'অনুরোধের পেলোড সাইজ অনুমোদিত সীমার (256KB) চেয়ে বড়।',
    };
  }
  return { ok: true };
}
