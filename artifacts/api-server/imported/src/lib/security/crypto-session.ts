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

export function hasValidMasterEncryptionKey(): boolean {
  const rawEnvKey = process.env.CREDENTIALS_ENCRYPTION_KEY?.trim();
  return Boolean(
    rawEnvKey &&
      rawEnvKey.length >= 32 &&
      !/^0+$/.test(rawEnvKey) &&
      !/placeholder|replace|your-/i.test(rawEnvKey)
  );
}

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
    if (process.env.NODE_ENV === 'production') {
      throw new Error('UNENCRYPTED_SECRET_FORBIDDEN_IN_PRODUCTION');
    }
    // Legacy migration support in non-production environments only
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

/**
 * Non-throwing wrapper around `decryptSecretAtRest`.
 * Returns `null` if the payload is empty, unencrypted in production, malformed, or encrypted with a different key.
 */
export function tryDecryptSecretAtRest(
  encryptedPayload: string | null | undefined
): string | null {
  if (!encryptedPayload || typeof encryptedPayload !== 'string') return null;
  try {
    const decrypted = decryptSecretAtRest(encryptedPayload);
    return decrypted || null;
  } catch {
    return null;
  }
}

/**
 * Safely decrypts an at-rest TOTP secret and verifies it is valid RFC 4648 Base32.
 * Returns normalized uppercase Base32 or `null` (never throws).
 */
export function tryDecryptTotpBase32Secret(
  encryptedPayload: string | null | undefined
): string | null {
  const plain = tryDecryptSecretAtRest(encryptedPayload);
  if (!plain || !isValidTotpBase32Secret(plain)) return null;
  return plain.trim().replace(/\s+/g, '').replace(/=+$/, '').toUpperCase();
}

function isTwoFactorRequiredByDefault(): boolean {
  const localSandboxDisabled =
    process.env.NODE_ENV !== 'production' &&
    process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH === '1' &&
    process.env.PANCHABINDU_SANDBOX_DISABLE_2FA === '1';
  if (localSandboxDisabled) return false;
  return (
    process.env.PANCHABINDU_REQUIRE_2FA_BY_DEFAULT === '1' ||
    process.env.PANCHAGARH_REQUIRE_2FA_BY_DEFAULT === '1'
  );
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
 * Checks whether a candidate string is a valid non-empty RFC 4648 Base32 TOTP secret.
 */
export function isValidTotpBase32Secret(secret: string | null | undefined): boolean {
  const clean = (secret ?? '').trim().replace(/\s+/g, '').replace(/=+$/, '').toUpperCase();
  if (clean.length < 16 || !/^[A-Z2-7]+$/.test(clean)) {
    return false;
  }
  try {
    const parsed = OTPAuth.Secret.fromBase32(clean);
    return parsed.bytes.byteLength >= 10;
  } catch {
    return false;
  }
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
 * Normalizes a TOTP or backup-code input string:
 * - Converts Bangla digits (০-৯) to ASCII digits (0-9)
 * - Strips whitespace
 * - If stripping hyphens yields 6 digits (e.g. "123-456" or "১২৩ ৪৫৬"), returns the 6 ASCII digits
 * - Otherwise preserves compact alphanumeric/hyphen format (e.g. 8-char backup codes "ABCD-1234")
 */
export function normalizeTotpInput(raw: string | null | undefined): string {
  const asciiDigits = String(raw ?? '').replace(/[\u09E6-\u09EF]/g, (ch) =>
    String(ch.charCodeAt(0) - 0x09e6)
  );
  const compact = asciiDigits.trim().replace(/\s+/g, '');
  if (!compact) return '';
  const withoutHyphens = compact.replace(/-/g, '');
  if (/^\d{6}$/.test(withoutHyphens)) {
    return withoutHyphens;
  }
  return compact;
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
  const compactToken = normalizeTotpInput(params.token);
  if (!compactToken) {
    return {
      valid: false,
      reasonBn: '৬ সংখ্যার Google Authenticator TOTP কোড আবশ্যক।',
    };
  }

  // Check if token is a recovery backup code (e.g. ABCD-1234 or 8 hex chars)
  const normalizedAlnum = compactToken.toUpperCase().replace(/[^A-Z0-9]/g, '');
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

  if (!/^\d{6}$/.test(compactToken)) {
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
      token: compactToken,
      timestamp: nowMs,
      window: 2,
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

function isHostedCloudOrNonLoopbackEnv(): boolean {
  if (
    process.env.VERCEL ||
    process.env.VERCEL_ENV ||
    process.env.K_SERVICE ||
    process.env.CLOUD_RUN_JOB ||
    process.env.RENDER ||
    process.env.RAILWAY_ENVIRONMENT ||
    process.env.FLY_APP_NAME ||
    process.env.AWS_LAMBDA_FUNCTION_NAME
  ) {
    return true;
  }
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl) {
    try {
      const host = new URL(appUrl).hostname.toLowerCase().replace(/^\[|\]$/g, '');
      if (host !== 'localhost' && host !== '127.0.0.1' && host !== '::1') {
        return true;
      }
    } catch {
      return true;
    }
  }
  return false;
}

export function isAuthBypassEnabled(): boolean {
  if (process.env.NODE_ENV === 'production' || process.env.NODE_ENV === 'test') {
    return false;
  }
  if (isHostedCloudOrNonLoopbackEnv()) {
    return false;
  }
  return (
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
  nextCustomerPublicId?: number;
  customerPrincipals: CustomerPrincipal[];
  adminSessions: AdminSessionRecord[];
  customerSessions: CustomerSessionRecord[];
  customerOtpChallenges: Record<string, CustomerOtpChallengeRecord>;
  unifiedOtpChallenges?: Record<string, UnifiedOtpChallengeRecord>;
}

const SESSION_STORE_PATH = path.join(
  process.cwd(),
  '.data',
  'erp-security-sessions.json'
);

function formatCustomerPublicId(seq: number): string {
  return `USER-${String(Math.max(1, Math.floor(seq))).padStart(6, '0')}`;
}

function parseCustomerPublicIdSeq(publicId: string | undefined | null): number {
  if (!publicId) return 0;
  const m = /^USER-(\d{6,})$/.exec(publicId.trim());
  return m ? Number(m[1]) : 0;
}

function allocateCustomerPublicId(store: PersistedSessionStore): string {
  let maxExisting = 0;
  for (const p of store.customerPrincipals) {
    const seq = parseCustomerPublicIdSeq(p.customerPublicId);
    if (seq > maxExisting) maxExisting = seq;
  }
  const next = Math.max(store.nextCustomerPublicId ?? 1, maxExisting + 1);
  store.nextCustomerPublicId = next + 1;
  return formatCustomerPublicId(next);
}

function readSessionStore(): PersistedSessionStore {
  try {
    const parsed = readLocalJsonStore<PersistedSessionStore>(SESSION_STORE_PATH, {
      arrays: ['customerPrincipals', 'adminSessions', 'customerSessions'],
      objects: ['customerOtpChallenges'],
    });
    if (parsed) {
      const store: PersistedSessionStore = {
        rateLimits: parsed.rateLimits ?? {},
        nextCustomerPublicId:
          typeof parsed.nextCustomerPublicId === 'number' && Number.isFinite(parsed.nextCustomerPublicId)
            ? parsed.nextCustomerPublicId
            : undefined,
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
        unifiedOtpChallenges:
          parsed.unifiedOtpChallenges && typeof parsed.unifiedOtpChallenges === 'object'
            ? parsed.unifiedOtpChallenges
            : {},
      };
      // Backfill permanent USER-xxxxxx IDs for any legacy customer principals on first read
      let migrated = false;
      const nowIso = new Date().toISOString();
      for (const p of store.customerPrincipals) {
        if (!p.customerPublicId || !/^USER-\d{6,}$/.test(p.customerPublicId)) {
          p.customerPublicId = allocateCustomerPublicId(store);
          migrated = true;
        }
        if (typeof p.fullName !== 'string') {
          p.fullName = '';
          migrated = true;
        }
        if (!p.accountStatus) {
          p.accountStatus = p.isActive ? 'active' : 'suspended';
          migrated = true;
        }
        if (!p.createdAt) {
          p.createdAt = nowIso;
          migrated = true;
        }
        if (!p.updatedAt) {
          p.updatedAt = nowIso;
          migrated = true;
        }
      }
      if (migrated) {
        writeSessionStore(store);
      }
      return store;
    }
  } catch {
    throw new Error('Security session store is unavailable.');
  }
  return {
    nextCustomerPublicId: 1,
    customerPrincipals: [],
    adminSessions: [],
    customerSessions: [],
    customerOtpChallenges: {},
    unifiedOtpChallenges: {},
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

export type UnifiedOtpPurpose =
  | 'claim_order'
  | 'password_reset'
  | '2fa_recovery'
  | 'admin_phone_edit'
  | 'email_change';

export interface UnifiedOtpChallengeRecord {
  purpose: UnifiedOtpPurpose;
  targetKey: string;
  customerId?: string;
  channel: 'sms' | 'email';
  deliveryStatus: 'SENT_LIVE_SMS' | 'SENT_LIVE_EMAIL' | 'SANDBOX_TEST_ONLY';
  otpHash: string;
  saltHex: string;
  createdAtMs: number;
  expiresAtMs: number;
  attempts: number;
  lockedUntilMs: number | null;
  metadata?: Record<string, string>;
}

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
  customerPublicId?: string;
  fullName?: string;
  phone: string;
  phoneConfirmationStatus: 'SANDBOX_TEST_ONLY' | 'VERIFIED' | 'UNVERIFIED';
  authMethod?: 'password';
  email?: string | null;
  passwordHash?: string;
  isActive: boolean;
  accountStatus?: 'active' | 'suspended' | 'blocked';
  mustChangePassword?: boolean;
  createdAt?: string;
  updatedAt?: string;
  lastPhoneChangedAt?: string | null;
  totpEnabled?: boolean;
  totpSecretEncrypted?: string;
  pendingTotpSecretEncrypted?: string | null;
  pendingTotpExpiresAt?: string | null;
  lastUsedTotpStep?: number | null;
  backupCodeHashes?: string[];
}

export interface SanitizedCustomerPrincipalDTO {
  customerId: string;
  customerPublicId: string;
  fullName: string;
  phone: string;
  email: string | null;
  accountStatus: 'active' | 'suspended' | 'blocked';
  mustChangePassword: boolean;
  totpEnabled: boolean;
  createdAt: string;
  updatedAt: string;
  lastPhoneChangedAt: string | null;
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
    const nowIso = new Date(nowMs).toISOString();
    principal = {
      customerId: crypto.randomUUID(),
      customerPublicId: allocateCustomerPublicId(store),
      fullName: '',
      phone: normalizedPhone,
      phoneConfirmationStatus: proof,
      isActive: true,
      accountStatus: 'active',
      mustChangePassword: false,
      createdAt: nowIso,
      updatedAt: nowIso,
      lastPhoneChangedAt: null,
    };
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
        (p) =>
          p.customerId === found.customerId &&
          p.isActive &&
          (p.accountStatus ?? 'active') === 'active'
      );
      if (
        principal &&
        !(
          process.env.NODE_ENV === 'production' &&
          principal.phoneConfirmationStatus !== 'VERIFIED' &&
          !(principal.authMethod === 'password' && principal.passwordHash)
        )
      ) {
        return { ...found, phone: principal.phone };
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
  return {
    sessionToken: signSessionId(session.sessionId, 'customer'),
    session,
    identifier: principal.phone || principal.email || principal.customerPublicId || principal.customerId,
    customerPublicId: principal.customerPublicId ?? '',
    fullName: principal.fullName ?? '',
    phone: principal.phone,
    email: principal.email ?? null,
    mustChangePassword: Boolean(principal.mustChangePassword),
  };
}

export function registerPasswordCustomer(input: {
  fullName?: string;
  phone?: string;
  email?: string | null;
  password: string;
}) {
  const cleanName = (input.fullName ?? '').trim().replace(/\s+/g, ' ');
  if (cleanName.length < 2 || cleanName.length > 120) {
    return {
      success: false as const,
      statusCode: 400 as const,
      errorBn: 'আপনার পূর্ণ নাম আবশ্যক (কমপক্ষে ২ অক্ষর)।',
    };
  }
  const phone = input.phone ? normalizePhone(input.phone) : null;
  if (!phone) {
    return {
      success: false as const,
      statusCode: 400 as const,
      errorBn: 'সঠিক ১১ সংখ্যার বাংলাদেশি মোবাইল নম্বর আবশ্যক (উদাহরণ: 01711002233)।',
    };
  }
  const rawEmail = typeof input.email === 'string' ? input.email.trim() : '';
  const email = rawEmail ? normalizeEmail(rawEmail) : null;
  if (rawEmail && !email) {
    return {
      success: false as const,
      statusCode: 400 as const,
      errorBn: 'ইমেইল ঠিকানাটি সঠিক নয়।',
    };
  }
  const store = readSessionStore();
  if (
    store.customerPrincipals.some((p) => p.phone === phone) ||
    (email && store.customerPrincipals.some((p) => p.email && normalizeEmail(p.email) === email))
  ) {
    return {
      success: false as const,
      statusCode: 409 as const,
      errorBn: 'এই মোবাইল নম্বর বা ইমেইল দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট রয়েছে। অনুগ্রহ করে লগইন করুন।',
    };
  }
  const nowIso = new Date().toISOString();
  const customerPublicId = allocateCustomerPublicId(store);
  const principal: CustomerPrincipal = {
    customerId: crypto.randomUUID(),
    customerPublicId,
    fullName: cleanName,
    phone,
    email,
    phoneConfirmationStatus: 'UNVERIFIED',
    authMethod: 'password',
    passwordHash: hashPassword(input.password),
    isActive: true,
    accountStatus: 'active',
    mustChangePassword: false,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastPhoneChangedAt: null,
  };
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
  if (!principal || !valid) {
    return { success: false as const, errorBn: 'নম্বর/ইমেইল বা পাসওয়ার্ড সঠিক নয়।' };
  }
  const status = principal.accountStatus ?? (principal.isActive ? 'active' : 'suspended');
  if (!principal.isActive || status !== 'active') {
    return {
      success: false as const,
      accountBlocked: true as const,
      accountStatus: status,
      errorBn:
        status === 'blocked'
          ? 'আপনার অ্যাকাউন্টটি ব্লক করা হয়েছে। অনুগ্রহ করে কাস্টমার সাপোর্টে যোগাযোগ করুন।'
          : 'আপনার অ্যাকাউন্টটি সাময়িকভাবে স্থগিত (Suspended) করা হয়েছে। অনুগ্রহ করে কাস্টমার সাপোর্টে যোগাযোগ করুন।',
    };
  }
  if (principal.totpEnabled && principal.totpSecretEncrypted) {
    const base32Secret = tryDecryptTotpBase32Secret(principal.totpSecretEncrypted);
    if (!base32Secret) {
      if (!isTwoFactorRequiredByDefault()) {
        principal.totpEnabled = false;
        principal.totpSecretEncrypted = undefined;
        principal.pendingTotpSecretEncrypted = null;
        principal.pendingTotpExpiresAt = null;
        principal.lastUsedTotpStep = null;
        principal.backupCodeHashes = [];
        principal.updatedAt = new Date().toISOString();
        return { success: true as const, ...issuePasswordSession(store, principal) };
      }
      return {
        success: false as const,
        errorBn: '2FA সিক্রেট যাচাই করা যায়নি। অনুগ্রহ করে সাপোর্টে যোগাযোগ করুন।',
      };
    }
    const cleanCode = normalizeTotpInput(totpCode);
    if (!cleanCode) {
      return {
        success: false as const,
        requiresTotp: true as const,
        mfaChallengeToken: createCustomerMfaChallenge(principal.customerId),
        errorBn: 'আপনার অথেনটিকেটর অ্যাপ থেকে ৬ সংখ্যার 2FA কোড অথবা ব্যাকআপ কোড দিন।',
      };
    }
    const check = verifyTotpWithReplayGuard({
      base32Secret,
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
  const base32Secret = tryDecryptTotpBase32Secret(principal.totpSecretEncrypted);
  if (!base32Secret) {
    if (!isTwoFactorRequiredByDefault()) {
      principal.totpEnabled = false;
      principal.totpSecretEncrypted = undefined;
      principal.pendingTotpSecretEncrypted = null;
      principal.pendingTotpExpiresAt = null;
      principal.lastUsedTotpStep = null;
      principal.backupCodeHashes = [];
      principal.updatedAt = new Date().toISOString();
      return { success: true as const, ...issuePasswordSession(store, principal) };
    }
    return {
      success: false as const,
      errorBn: '2FA সিক্রেট যাচাই করা যায়নি। আবার পাসওয়ার্ড দিয়ে লগইন করুন।',
    };
  }
  const check = verifyTotpWithReplayGuard({
    base32Secret,
    token: normalizeTotpInput(totpCode),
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
): {
  customerId: string;
  customerPublicId: string;
  fullName: string;
  identifier: string;
  email: string | null;
  phone: string;
  totpEnabled: boolean;
  mustChangePassword: boolean;
  accountStatus: 'active' | 'suspended' | 'blocked';
} | null {
  const principal = readSessionStore().customerPrincipals.find(
    (p) =>
      p.customerId === session.customerId &&
      p.isActive &&
      (p.accountStatus ?? 'active') === 'active',
  );
  if (principal) {
    return {
      customerId: principal.customerId,
      customerPublicId: principal.customerPublicId ?? '',
      fullName: principal.fullName ?? '',
      identifier: principal.phone || principal.email || principal.customerPublicId || principal.customerId,
      email: principal.email ?? null,
      phone: principal.phone,
      totpEnabled: Boolean(principal.totpEnabled && principal.totpSecretEncrypted),
      mustChangePassword: Boolean(principal.mustChangePassword),
      accountStatus: principal.accountStatus ?? 'active',
    };
  }
  if (isAuthBypassEnabled() && session.sessionId === 'bypass-customer-session') {
    return {
      customerId: session.customerId,
      customerPublicId: 'USER-000001',
      fullName: 'ডেমো গ্রাহক',
      identifier: session.phone,
      email: null,
      phone: session.phone,
      totpEnabled: false,
      mustChangePassword: false,
      accountStatus: 'active',
    };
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
    const base32Secret = tryDecryptTotpBase32Secret(principal.totpSecretEncrypted);
    if (!base32Secret) {
      if (!isTwoFactorRequiredByDefault()) {
        principal.totpEnabled = false;
        principal.totpSecretEncrypted = undefined;
        principal.pendingTotpSecretEncrypted = null;
        principal.pendingTotpExpiresAt = null;
        principal.lastUsedTotpStep = null;
        principal.backupCodeHashes = [];
      } else {
        return false;
      }
    } else {
      const normalizedCode = normalizeTotpInput(totpCode);
      if (!normalizedCode) return false;
      const check = verifyTotpWithReplayGuard({
        base32Secret,
        token: normalizedCode,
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
  }
  principal.passwordHash = hashPassword(newPassword);
  principal.mustChangePassword = false;
  principal.updatedAt = new Date().toISOString();
  for (const current of store.customerSessions) if (current.customerId === principal.customerId) current.revokedAt = new Date().toISOString();
  writeSessionStore(store);
  return true;
}

/** Self-service recovery: the active customer account that owns this mailbox (password or OTP accounts). */
export function findPasswordCustomerByEmail(email: string): { customerId: string; email: string; phone: string } | null {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail) return null;
  const principal = readSessionStore().customerPrincipals.find(
    p => p.isActive && (p.accountStatus ?? 'active') === 'active' && p.email && normalizeEmail(p.email) === cleanEmail
  );
  return principal ? { customerId: principal.customerId, email: cleanEmail, phone: principal.phone } : null;
}

export function findPasswordCustomerByPhoneOrEmail(
  identifier: string,
): SanitizedCustomerPrincipalDTO | null {
  const cleanEmail = normalizeEmail(identifier);
  const cleanPhone = normalizePhone(identifier);
  if (!cleanEmail && !cleanPhone) return null;
  const principal = readSessionStore().customerPrincipals.find(
    (p) =>
      p.authMethod === 'password' &&
      p.isActive &&
      (p.accountStatus ?? 'active') === 'active' &&
      ((cleanEmail !== null && p.email && normalizeEmail(p.email) === cleanEmail) ||
        (cleanPhone !== null && p.phone === cleanPhone)),
  );
  return principal ? sanitizeCustomerPrincipal(principal) : null;
}

/** Applies a recovered password after the emailed token was verified; upgrades OTP accounts and revokes live sessions. */
export function resetCustomerPasswordByEmail(email: string, newPassword: string): boolean {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail || typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) return false;
  const store = readSessionStore();
  const principal = store.customerPrincipals.find(
    p => p.isActive && (p.accountStatus ?? 'active') === 'active' && p.email && normalizeEmail(p.email) === cleanEmail
  );
  if (!principal) return false;
  principal.authMethod = 'password';
  principal.passwordHash = hashPassword(newPassword);
  principal.mustChangePassword = false;
  const nowIso = new Date().toISOString();
  principal.updatedAt = nowIso;
  for (const session of store.customerSessions) {
    if (session.customerId === principal.customerId && !session.revokedAt) session.revokedAt = nowIso;
  }
  writeSessionStore(store);
  return true;
}

export function resetCustomerPasswordById(customerId: string, newPassword: string): boolean {
  if (!customerId || typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) return false;
  const store = readSessionStore();
  const principal = store.customerPrincipals.find(
    (p) => p.customerId === customerId && p.isActive && (p.accountStatus ?? 'active') === 'active',
  );
  if (!principal) return false;
  principal.authMethod = 'password';
  principal.passwordHash = hashPassword(newPassword);
  principal.mustChangePassword = false;
  const nowIso = new Date().toISOString();
  principal.updatedAt = nowIso;
  for (const session of store.customerSessions) {
    if (session.customerId === principal.customerId && !session.revokedAt) session.revokedAt = nowIso;
  }
  writeSessionStore(store);
  return true;
}

export function updateCustomerEmailVerified(
  customerId: string,
  newEmail: string,
): { success: boolean; errorBn?: string; email?: string } {
  const cleanEmail = normalizeEmail(newEmail);
  if (!cleanEmail) {
    return { success: false, errorBn: 'সঠিক ইমেইল ঠিকানা দিন।' };
  }
  const store = readSessionStore();
  const duplicate = store.customerPrincipals.find(
    (p) => p.customerId !== customerId && p.email && normalizeEmail(p.email) === cleanEmail,
  );
  if (duplicate) {
    return { success: false, errorBn: 'এই ইমেইলটি ইতিমধ্যে অন্য একটি অ্যাকাউন্টে ব্যবহৃত হচ্ছে।' };
  }
  const target = store.customerPrincipals.find((p) => p.customerId === customerId && p.isActive);
  if (!target) {
    return { success: false, errorBn: 'অ্যাকাউন্ট খুঁজে পাওয়া যায়নি।' };
  }
  target.email = cleanEmail;
  target.updatedAt = new Date().toISOString();
  writeSessionStore(store);
  return { success: true, email: cleanEmail };
}

function sanitizeCustomerPrincipal(p: CustomerPrincipal): SanitizedCustomerPrincipalDTO {
  return {
    customerId: p.customerId,
    customerPublicId: p.customerPublicId ?? '',
    fullName: p.fullName ?? '',
    phone: p.phone,
    email: p.email ?? null,
    accountStatus: p.accountStatus ?? (p.isActive ? 'active' : 'suspended'),
    mustChangePassword: Boolean(p.mustChangePassword),
    totpEnabled: Boolean(p.totpEnabled && p.totpSecretEncrypted),
    createdAt: p.createdAt ?? new Date(0).toISOString(),
    updatedAt: p.updatedAt ?? new Date(0).toISOString(),
    lastPhoneChangedAt: p.lastPhoneChangedAt ?? null,
  };
}

export function listCustomerPrincipals(): SanitizedCustomerPrincipalDTO[] {
  return readSessionStore().customerPrincipals.map(sanitizeCustomerPrincipal);
}

export function getCustomerPrincipalById(idOrPublicId: string): SanitizedCustomerPrincipalDTO | null {
  const clean = (idOrPublicId ?? '').trim();
  if (!clean) return null;
  const found = readSessionStore().customerPrincipals.find(
    (p) => p.customerId === clean || p.customerPublicId === clean,
  );
  return found ? sanitizeCustomerPrincipal(found) : null;
}

export function adminUpdateCustomerIdentity(input: {
  customerId: string;
  fullName?: string;
  phone?: string;
  email?: string | null;
}): {
  success: boolean;
  code?: string;
  errorBn?: string;
  conflictingCustomerPublicId?: string;
  before?: { fullName: string; phone: string; email: string | null };
  after?: SanitizedCustomerPrincipalDTO;
} {
  const store = readSessionStore();
  const target = store.customerPrincipals.find(
    (p) => p.customerId === input.customerId || p.customerPublicId === input.customerId,
  );
  if (!target) {
    return { success: false, code: 'NOT_FOUND', errorBn: 'গ্রাহক অ্যাকাউন্ট খুঁজে পাওয়া যায়নি।' };
  }
  const before = {
    fullName: target.fullName ?? '',
    phone: target.phone,
    email: target.email ?? null,
  };

  let nextName = target.fullName ?? '';
  if (input.fullName !== undefined) {
    const cleanName = input.fullName.trim().replace(/\s+/g, ' ');
    if (cleanName.length < 2 || cleanName.length > 120) {
      return { success: false, code: 'INVALID_NAME', errorBn: 'সঠিক পূর্ণ নাম দিন (কমপক্ষে ২ অক্ষর)।' };
    }
    nextName = cleanName;
  }

  let nextPhone = target.phone;
  if (input.phone !== undefined) {
    const cleanPhone = normalizePhone(input.phone);
    if (!cleanPhone) {
      return { success: false, code: 'INVALID_PHONE', errorBn: 'সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।' };
    }
    const conflict = store.customerPrincipals.find(
      (p) => p.customerId !== target.customerId && p.phone === cleanPhone,
    );
    if (conflict) {
      return {
        success: false,
        code: 'PHONE_CONFLICT',
        conflictingCustomerPublicId: conflict.customerPublicId ?? conflict.customerId,
        errorBn: `এই মোবাইল নম্বরটি ইতিমধ্যে অন্য একটি অ্যাকাউন্টে (${conflict.customerPublicId}) নিবন্ধিত আছে।`,
      };
    }
    nextPhone = cleanPhone;
  }

  let nextEmail: string | null = target.email ?? null;
  if (input.email !== undefined) {
    const rawEmail = input.email === null ? '' : input.email.trim();
    if (!rawEmail) {
      nextEmail = null;
    } else {
      const cleanEmail = normalizeEmail(rawEmail);
      if (!cleanEmail) {
        return { success: false, code: 'INVALID_EMAIL', errorBn: 'সঠিক ইমেইল ঠিকানা দিন।' };
      }
      const emailConflict = store.customerPrincipals.find(
        (p) => p.customerId !== target.customerId && p.email && normalizeEmail(p.email) === cleanEmail,
      );
      if (emailConflict) {
        return {
          success: false,
          code: 'EMAIL_CONFLICT',
          conflictingCustomerPublicId: emailConflict.customerPublicId ?? emailConflict.customerId,
          errorBn: `এই ইমেইল ঠিকানাটি ইতিমধ্যে অন্য একটি অ্যাকাউন্টে (${emailConflict.customerPublicId}) নিবন্ধিত আছে।`,
        };
      }
      nextEmail = cleanEmail;
    }
  }

  const nowIso = new Date().toISOString();
  const phoneChanged = nextPhone !== target.phone;
  target.fullName = nextName;
  target.phone = nextPhone;
  target.email = nextEmail;
  if (phoneChanged) {
    target.lastPhoneChangedAt = nowIso;
    target.phoneConfirmationStatus = 'VERIFIED';
    for (const s of store.customerSessions) {
      if (s.customerId === target.customerId && !s.revokedAt) {
        s.phone = nextPhone;
      }
    }
  }
  target.updatedAt = nowIso;
  writeSessionStore(store);

  return {
    success: true,
    before,
    after: sanitizeCustomerPrincipal(target),
  };
}

export function adminCreateCustomerFromGuest(input: {
  fullName: string;
  phone: string;
  email?: string | null;
  temporaryPassword?: string;
}): {
  success: boolean;
  code?: string;
  errorBn?: string;
  conflictingCustomerPublicId?: string;
  customer?: SanitizedCustomerPrincipalDTO;
  oneTimeTemporaryPassword?: string;
} {
  const cleanName = (input.fullName ?? '').trim().replace(/\s+/g, ' ');
  if (cleanName.length < 2 || cleanName.length > 120) {
    return { success: false, code: 'INVALID_NAME', errorBn: 'সঠিক পূর্ণ নাম দিন (কমপক্ষে ২ অক্ষর)।' };
  }
  const cleanPhone = normalizePhone(input.phone);
  if (!cleanPhone) {
    return { success: false, code: 'INVALID_PHONE', errorBn: 'সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।' };
  }
  const rawEmail = input.email == null ? '' : String(input.email).trim();
  const cleanEmail = rawEmail ? normalizeEmail(rawEmail) : null;
  if (rawEmail && !cleanEmail) {
    return { success: false, code: 'INVALID_EMAIL', errorBn: 'সঠিক ইমেইল ঠিকানা দিন।' };
  }

  const store = readSessionStore();
  const phoneConflict = store.customerPrincipals.find((p) => p.phone === cleanPhone);
  if (phoneConflict) {
    return {
      success: false,
      code: 'PHONE_CONFLICT',
      conflictingCustomerPublicId: phoneConflict.customerPublicId ?? phoneConflict.customerId,
      errorBn: `এই মোবাইল নম্বরটি ইতিমধ্যে অন্য একটি অ্যাকাউন্টে (${phoneConflict.customerPublicId}) নিবন্ধিত আছে।`,
    };
  }
  if (cleanEmail) {
    const emailConflict = store.customerPrincipals.find(
      (p) => p.email && normalizeEmail(p.email) === cleanEmail,
    );
    if (emailConflict) {
      return {
        success: false,
        code: 'EMAIL_CONFLICT',
        conflictingCustomerPublicId: emailConflict.customerPublicId ?? emailConflict.customerId,
        errorBn: `এই ইমেইল ঠিকানাটি ইতিমধ্যে অন্য একটি অ্যাকাউন্টে (${emailConflict.customerPublicId}) নিবন্ধিত আছে।`,
      };
    }
  }

  const rawTempPass = input.temporaryPassword?.trim();
  if (rawTempPass && (rawTempPass.length < 8 || rawTempPass.length > 128)) {
    return {
      success: false,
      code: 'INVALID_PASSWORD',
      errorBn: 'অস্থায়ী পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।',
    };
  }
  const oneTimeTemporaryPassword =
    rawTempPass || `Pb#${crypto.randomBytes(6).toString('base64url')}`;
  const nowIso = new Date().toISOString();
  const customerId = `cust_${crypto.randomUUID()}`;
  const customerPublicId = allocateCustomerPublicId(store);

  const created: CustomerPrincipal = {
    customerId,
    customerPublicId,
    fullName: cleanName,
    phone: cleanPhone,
    email: cleanEmail,
    phoneConfirmationStatus: 'VERIFIED',
    authMethod: 'password',
    passwordHash: hashPassword(oneTimeTemporaryPassword),
    isActive: true,
    accountStatus: 'active',
    mustChangePassword: true,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastPhoneChangedAt: null,
  };
  store.customerPrincipals.push(created);
  writeSessionStore(store);

  return {
    success: true,
    customer: sanitizeCustomerPrincipal(created),
    oneTimeTemporaryPassword,
  };
}

export function adminResetCustomerPassword(input: {
  customerId: string;
  temporaryPassword: string;
}): {
  success: boolean;
  errorBn?: string;
  customer?: SanitizedCustomerPrincipalDTO;
} {
  if (
    typeof input.temporaryPassword !== 'string' ||
    input.temporaryPassword.length < 8 ||
    input.temporaryPassword.length > 128
  ) {
    return { success: false, errorBn: 'অস্থায়ী পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।' };
  }
  const store = readSessionStore();
  const target = store.customerPrincipals.find(
    (p) => p.customerId === input.customerId || p.customerPublicId === input.customerId,
  );
  if (!target) {
    return { success: false, errorBn: 'গ্রাহক অ্যাকাউন্ট খুঁজে পাওয়া যায়নি।' };
  }
  const nowIso = new Date().toISOString();
  target.authMethod = 'password';
  target.passwordHash = hashPassword(input.temporaryPassword);
  target.mustChangePassword = true;
  target.updatedAt = nowIso;
  for (const s of store.customerSessions) {
    if (s.customerId === target.customerId && !s.revokedAt) {
      s.revokedAt = nowIso;
    }
  }
  writeSessionStore(store);
  return { success: true, customer: sanitizeCustomerPrincipal(target) };
}

export function adminSetCustomerAccountStatus(input: {
  customerId: string;
  accountStatus: 'active' | 'suspended' | 'blocked';
}): {
  success: boolean;
  errorBn?: string;
  previousStatus?: 'active' | 'suspended' | 'blocked';
  customer?: SanitizedCustomerPrincipalDTO;
} {
  const store = readSessionStore();
  const target = store.customerPrincipals.find(
    (p) => p.customerId === input.customerId || p.customerPublicId === input.customerId,
  );
  if (!target) {
    return { success: false, errorBn: 'গ্রাহক অ্যাকাউন্ট খুঁজে পাওয়া যায়নি।' };
  }
  const previousStatus = target.accountStatus ?? (target.isActive ? 'active' : 'suspended');
  const nowIso = new Date().toISOString();
  target.accountStatus = input.accountStatus;
  target.isActive = input.accountStatus === 'active';
  target.updatedAt = nowIso;
  if (input.accountStatus !== 'active') {
    for (const s of store.customerSessions) {
      if (s.customerId === target.customerId && !s.revokedAt) {
        s.revokedAt = nowIso;
      }
    }
  }
  writeSessionStore(store);
  return { success: true, previousStatus, customer: sanitizeCustomerPrincipal(target) };
}

export function adminDisableCustomerMfa(input: {
  customerId: string;
}): {
  success: boolean;
  errorBn?: string;
  customer?: SanitizedCustomerPrincipalDTO;
} {
  const store = readSessionStore();
  const target = store.customerPrincipals.find(
    (p) => p.customerId === input.customerId || p.customerPublicId === input.customerId,
  );
  if (!target) {
    return { success: false, errorBn: 'গ্রাহক অ্যাকাউন্ট খুঁজে পাওয়া যায়নি।' };
  }
  target.totpEnabled = false;
  target.totpSecretEncrypted = undefined;
  target.pendingTotpSecretEncrypted = null;
  target.pendingTotpExpiresAt = null;
  target.lastUsedTotpStep = null;
  target.backupCodeHashes = [];
  target.updatedAt = new Date().toISOString();
  writeSessionStore(store);
  return { success: true, customer: sanitizeCustomerPrincipal(target) };
}

export function issueUnifiedOtpChallenge(params: {
  purpose: UnifiedOtpPurpose;
  targetKey: string;
  customerId?: string;
  channel: 'sms' | 'email';
  deliveryStatus: 'SENT_LIVE_SMS' | 'SENT_LIVE_EMAIL' | 'SANDBOX_TEST_ONLY';
  metadata?: Record<string, string>;
  nowMs?: number;
}): {
  success: boolean;
  errorBn?: string;
  otpCode?: string;
  expiresInSeconds?: number;
  retryAfterSeconds?: number;
} {
  const nowMs = params.nowMs ?? Date.now();
  const store = readSessionStore();
  if (!store.unifiedOtpChallenges) store.unifiedOtpChallenges = {};
  const compositeKey = `${params.purpose}:${params.targetKey}`;
  const existing = store.unifiedOtpChallenges[compositeKey];

  if (existing) {
    if (existing.lockedUntilMs && existing.lockedUntilMs > nowMs) {
      const waitSec = Math.ceil((existing.lockedUntilMs - nowMs) / 1000);
      return {
        success: false,
        retryAfterSeconds: waitSec,
        errorBn: `অতিরিক্ত ভুল ওটিপি চেষ্টার কারণে সাময়িকভাবে লক করা হয়েছে। ${waitSec} সেকেন্ড পর চেষ্টা করুন।`,
      };
    }
    const elapsedMs = nowMs - existing.createdAtMs;
    const cooldownMs = process.env.NODE_ENV === 'test' ? 1000 : CUSTOMER_OTP_RESEND_COOLDOWN_MS;
    if (elapsedMs < cooldownMs) {
      const retryAfterSeconds = Math.ceil((cooldownMs - elapsedMs) / 1000);
      return {
        success: false,
        retryAfterSeconds,
        errorBn: `নতুন ওটিপি কোডের জন্য অনুগ্রহ করে ${retryAfterSeconds} সেকেন্ড অপেক্ষা করুন।`,
      };
    }
  }

  let otpNumber = crypto.randomInt(100000, 999999);
  if (otpNumber === 123456) otpNumber = 654321;
  const otpCode = String(otpNumber);
  const saltHex = crypto.randomBytes(16).toString('hex');
  const otpHash = hashCustomerOtp(otpCode, saltHex);

  store.unifiedOtpChallenges[compositeKey] = {
    purpose: params.purpose,
    targetKey: params.targetKey,
    customerId: params.customerId,
    channel: params.channel,
    deliveryStatus: params.deliveryStatus,
    otpHash,
    saltHex,
    createdAtMs: nowMs,
    expiresAtMs: nowMs + CUSTOMER_OTP_TTL_MS,
    attempts: 0,
    lockedUntilMs: null,
    metadata: params.metadata,
  };
  writeSessionStore(store);

  return {
    success: true,
    otpCode,
    expiresInSeconds: Math.floor(CUSTOMER_OTP_TTL_MS / 1000),
  };
}

export function verifyUnifiedOtpChallenge(params: {
  purpose: UnifiedOtpPurpose;
  targetKey: string;
  submittedOtp: string;
  customerId?: string;
  nowMs?: number;
}): {
  valid: boolean;
  errorBn?: string;
  metadata?: Record<string, string>;
} {
  const cleanOtp = (params.submittedOtp ?? '').trim();
  if (!/^\d{6}$/.test(cleanOtp)) {
    return { valid: false, errorBn: 'সঠিক ৬ সংখ্যার ওটিপি কোড দিন।' };
  }
  const nowMs = params.nowMs ?? Date.now();
  const store = readSessionStore();
  const compositeKey = `${params.purpose}:${params.targetKey}`;
  const challenge = store.unifiedOtpChallenges?.[compositeKey];
  if (!challenge) {
    return { valid: false, errorBn: 'কোনো সক্রিয় ওটিপি পাওয়া যায়নি। আগে নতুন ওটিপি পাঠান।' };
  }
  if (params.customerId && challenge.customerId && challenge.customerId !== params.customerId) {
    return { valid: false, errorBn: 'ওটিপি যাচাই ব্যর্থ হয়েছে।' };
  }
  if (challenge.lockedUntilMs && challenge.lockedUntilMs > nowMs) {
    const waitSec = Math.ceil((challenge.lockedUntilMs - nowMs) / 1000);
    return {
      valid: false,
      errorBn: `অতিরিক্ত ভুল চেষ্টার কারণে ওটিপি যাচাই লক করা হয়েছে (${waitSec} সেকেন্ড পর চেষ্টা করুন)।`,
    };
  }
  if (nowMs > challenge.expiresAtMs) {
    delete store.unifiedOtpChallenges![compositeKey];
    writeSessionStore(store);
    return { valid: false, errorBn: 'ওটিপি কোডের মেয়াদ শেষ হয়ে গেছে। নতুন ওটিপি নিন।' };
  }
  const candidateHash = hashCustomerOtp(cleanOtp, challenge.saltHex);
  let matched: boolean;
  try {
    matched = crypto.timingSafeEqual(
      Buffer.from(challenge.otpHash, 'hex'),
      Buffer.from(candidateHash, 'hex'),
    );
  } catch {
    matched = false;
  }
  if (!matched) {
    challenge.attempts += 1;
    if (challenge.attempts >= CUSTOMER_OTP_MAX_ATTEMPTS) {
      challenge.lockedUntilMs = nowMs + 15 * 60 * 1000;
    }
    writeSessionStore(store);
    return {
      valid: false,
      errorBn: `ওটিপি কোড সঠিক নয় (${challenge.attempts}/${CUSTOMER_OTP_MAX_ATTEMPTS})।`,
    };
  }
  const metadata = challenge.metadata;
  delete store.unifiedOtpChallenges![compositeKey];
  writeSessionStore(store);
  return { valid: true, metadata };
}

export function resolveSessionCookieConfig(req?: Request): {
  secure: boolean;
  sameSite: 'none' | 'lax';
  partitioned: boolean;
} {
  const forwardedProto = req?.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  const origin = req?.headers.get('origin')?.trim().toLowerCase();
  const urlStr = req?.url?.trim().toLowerCase() ?? '';
  const isHttps =
    process.env.NODE_ENV === 'production' ||
    forwardedProto === 'https' ||
    (origin ? origin.startsWith('https://') : false) ||
    urlStr.startsWith('https://');
  const secFetchSite = req?.headers.get('sec-fetch-site')?.trim().toLowerCase();
  const secFetchDest = req?.headers.get('sec-fetch-dest')?.trim().toLowerCase();
  const allowIframeCookies =
    process.env.PANCHABINDU_ALLOW_IFRAME_COOKIES === '1' ||
    secFetchSite === 'cross-site' ||
    secFetchDest === 'iframe';
  if (!isHttps) {
    return { secure: false, sameSite: 'lax', partitioned: false };
  }
  return allowIframeCookies
    ? { secure: true, sameSite: 'none', partitioned: true }
    : { secure: true, sameSite: 'lax', partitioned: false };
}

export function buildSessionCookieHeader(
  name: string,
  value: string,
  maxAgeSeconds: number,
  req?: Request,
): string {
  const cfg = resolveSessionCookieConfig(req);
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
    'HttpOnly',
    `SameSite=${cfg.sameSite === 'none' ? 'None' : 'Lax'}`,
  ];
  if (cfg.secure) parts.push('Secure');
  if (cfg.partitioned) parts.push('Partitioned');
  return parts.join('; ');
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
  if (
    principal.totpEnabled &&
    principal.totpSecretEncrypted &&
    !options?.rotate &&
    tryDecryptTotpBase32Secret(principal.totpSecretEncrypted) !== null
  ) {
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
  const pendingBase32 = tryDecryptTotpBase32Secret(principal.pendingTotpSecretEncrypted);
  if (!pendingBase32) {
    return { success: false, errorBn: '2FA সেটআপের মেয়াদ শেষ হয়েছে বা সিক্রেট ত্রুটিপূর্ণ; আবার শুরু করুন।' };
  }
  const check = verifyTotpWithReplayGuard({
    base32Secret: pendingBase32,
    token: normalizeTotpInput(options.totpCode),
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
  const currentBase32 = tryDecryptTotpBase32Secret(principal.totpSecretEncrypted);
  if (!currentBase32) {
    if (isTwoFactorRequiredByDefault()) {
      return { success: false, errorBn: '2FA সিক্রেট যাচাই করা যায়নি। অনুগ্রহ করে সাপোর্টে যোগাযোগ করুন।' };
    }
  } else {
    const check = verifyTotpWithReplayGuard({
      base32Secret: currentBase32,
      token: normalizeTotpInput(options.totpCode),
      lastUsedStep: principal.lastUsedTotpStep,
      backupCodeHashes: [],
    });
    if (!check.valid) {
      return { success: false, errorBn: check.reasonBn ?? 'সঠিক ৬-ডিজিট অথেনটিকেটর কোড দিন।' };
    }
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
    const extraRaw = process.env.CORS_ALLOWED_ORIGINS?.trim() || '';
    const allowedOrigins = new Set<string>();
    const addStrictOrigin = (raw: string, requireRootPath: boolean) => {
      const value = raw.trim();
      if (!value || value === '*') return false;
      const parsed = new URL(value);
      if (
        !['http:', 'https:'].includes(parsed.protocol) ||
        parsed.username ||
        parsed.password ||
        (requireRootPath && (parsed.pathname !== '/' || parsed.search || parsed.hash))
      ) {
        return false;
      }
      allowedOrigins.add(parsed.origin);
      return true;
    };

    // Next/Express may reconstruct req.url using an internal host. Production must pin
    // allowed public origins in server configuration, never a forwarded request header.
    if (!configured && !extraRaw && process.env.NODE_ENV === 'production') {
      return { ok: false, errorBn: 'APP_URL কনফিগার করা প্রয়োজন।' };
    }
    if (configured) {
      if (!addStrictOrigin(configured, true)) {
        return { ok: false, errorBn: 'ক্রস-অরিজিন (CSRF) অনুরোধ প্রত্যাখ্যান করা হয়েছে।' };
      }
    }
    for (const item of extraRaw.split(',')) {
      const trimmed = item.trim();
      if (!trimmed) continue;
      try {
        addStrictOrigin(trimmed, true);
      } catch {
        // Ignore malformed optional allowlist entries rather than failing closed on valid APP_URL.
      }
    }
    if (!configured && allowedOrigins.size === 0) {
      if (!addStrictOrigin(req.url, false)) {
        return { ok: false, errorBn: 'ক্রস-অরিজিন (CSRF) অনুরোধ প্রত্যাখ্যান করা হয়েছে।' };
      }
    }
    if (
      allowedOrigins.size === 0 ||
      !origin ||
      origin === 'null' ||
      req.headers.get('sec-fetch-site') === 'cross-site' ||
      !allowedOrigins.has(new URL(origin).origin)
    ) {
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
