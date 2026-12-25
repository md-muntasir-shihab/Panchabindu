import crypto from 'node:crypto';

if ('window' in globalThis) {
  throw new Error('SECURITY_VIOLATION: courier-crypto.ts is server-only and must never run in the browser.');
}

const ENCRYPTED_PREFIX = 'enc:v1:';
const SENSITIVE_HEADER_KEYS = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'x-webhook-signature',
  'x-pathao-signature',
  'x-redx-signature',
  'x-cb-signature',
  'x-carrybee-signature',
  'x-paperfly-secret',
  'x-ecourier-secret',
  'api-key',
  'secret-key',
  'api-secret',
  'api-access-token',
  'client-secret',
  'paperflykey',
]);

function getRawCourierMasterKey(): string | null {
  const key = (process.env.COURIER_ENCRYPTION_KEY || process.env.CREDENTIALS_ENCRYPTION_KEY || '').trim();
  if (!key || key.length < 32 || /^0+$/.test(key) || /placeholder|replace|your-/i.test(key)) {
    return null;
  }
  return key;
}

export function hasValidCourierEncryptionKey(): boolean {
  return getRawCourierMasterKey() !== null;
}

function deriveAesKey(purpose: string): Buffer {
  const rawKey = getRawCourierMasterKey();
  if (!rawKey) {
    throw new Error(
      'COURIER_ENCRYPTION_KEY (or CREDENTIALS_ENCRYPTION_KEY, min 32 chars) must be set on the server.'
    );
  }
  return crypto
    .createHmac('sha256', rawKey)
    .update(`panchabindu-courier-vault-v1:${purpose}`)
    .digest();
}

export function encryptCourierSecret(plaintext: string): string {
  const clean = plaintext ?? '';
  if (!clean) return '';
  if (clean.startsWith(ENCRYPTED_PREFIX)) return clean;
  const key = deriveAesKey('aes-256-gcm');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${ENCRYPTED_PREFIX}${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptCourierSecret(ciphertext: string | null | undefined): string {
  if (!ciphertext) return '';
  if (!ciphertext.startsWith(ENCRYPTED_PREFIX)) {
    throw new Error('INVALID_COURIER_ENCRYPTED_PAYLOAD');
  }
  const parts = ciphertext.split(':');
  if (parts.length !== 5) {
    throw new Error('INVALID_COURIER_ENCRYPTED_PAYLOAD');
  }
  const [, , ivHex, authTagHex, dataHex] = parts;
  const key = deriveAesKey('aes-256-gcm');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex!, 'hex'));
  decipher.setAuthTag(Buffer.from(authTagHex!, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex!, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function encryptCourierJson<T extends Record<string, unknown>>(payload: T): string {
  return encryptCourierSecret(JSON.stringify(payload));
}

export function decryptCourierJson<T extends Record<string, unknown>>(
  ciphertext: string | null | undefined
): T | null {
  if (!ciphertext) return null;
  const raw = decryptCourierSecret(ciphertext);
  if (!raw) return null;
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  return parsed as T;
}

export function maskSecretPreview(raw: string | null | undefined): string {
  const clean = (raw ?? '').trim();
  if (!clean) return '';
  if (clean.length <= 4) return '••••';
  return `••••${clean.slice(-4)}`;
}

export function buildMaskedCredentialsPreview(
  credentials: Record<string, string | number | boolean | null | undefined>
): Record<string, string> {
  const preview: Record<string, string> = {};
  for (const [key, value] of Object.entries(credentials)) {
    if (value === null || value === undefined) continue;
    const str = String(value).trim();
    if (!str) continue;
    // Non-secret identifiers like store_id or client_context can still be lightly masked if long,
    // while secret fields always show only last 4 chars.
    const isNonSecretMeta = key === 'store_id' || key === 'pickup_store_id' || key === 'package_code';
    preview[key] = isNonSecretMeta ? str : maskSecretPreview(str);
  }
  return preview;
}

export function generateCourierWebhookSecret(): string {
  return `whsec_${crypto.randomBytes(24).toString('hex')}`;
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function computeHmacSha256Hex(secret: string, payload: string): string {
  return crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
}

export function computeHmacSha256Base64(secret: string, payload: string): string {
  return crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('base64');
}

export function verifyHmacSignature(secret: string, rawBody: string, headerValue: string): boolean {
  const clean = headerValue.trim().replace(/^sha256=/i, '');
  if (!clean || !secret) return false;
  const expectedHex = computeHmacSha256Hex(secret, rawBody);
  if (timingSafeEqualStrings(clean.toLowerCase(), expectedHex.toLowerCase())) {
    return true;
  }
  const expectedB64 = computeHmacSha256Base64(secret, rawBody);
  return timingSafeEqualStrings(clean, expectedB64);
}

export function sanitizeWebhookHeaders(headers: Record<string, string>): Record<string, string> {
  const safe: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (SENSITIVE_HEADER_KEYS.has(lower) || lower.includes('secret') || lower.includes('token') || lower.includes('key')) {
      safe[lower] = value ? `[REDACTED:${maskSecretPreview(value)}]` : '';
    } else {
      safe[lower] = value.slice(0, 200);
    }
  }
  return safe;
}

export function sanitizeProviderError(message: string, secretsToScrub: string[] = []): string {
  let clean = (message || 'Courier API request failed').replace(/\s+/g, ' ').trim();
  for (const secret of secretsToScrub) {
    const trimmed = secret.trim();
    if (trimmed.length >= 6) {
      clean = clean.split(trimmed).join('[REDACTED]');
    }
  }
  clean = clean.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
  return clean.slice(0, 320);
}
