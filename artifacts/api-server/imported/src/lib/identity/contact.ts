/**
 * Shared contact validation for every identity in the shop: staff roles, vendor logins and
 * storefront customers.
 *
 * Storage rules (keep them identical everywhere so lookups never miss):
 *   email  → trimmed, lower-cased, at most 254 chars, single "@", no consecutive dots
 *   phone  → Bangladeshi mobile in local form 01XXXXXXXXX (11 digits), whatever was typed
 *            (+8801…, 8801…, 01…, 1XXXXXXXXX are all normalised to the same value)
 */

export const MAX_EMAIL_LENGTH = 254;

const EMAIL_PATTERN = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;

export function normalizeEmail(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const value = input.trim().toLowerCase();
  if (!value || value.length > MAX_EMAIL_LENGTH) return null;
  if (value.includes('..')) return null;
  if (!EMAIL_PATTERN.test(value)) return null;
  return value;
}

export function isValidEmail(input: unknown): boolean {
  return normalizeEmail(input) !== null;
}

export function normalizePhone(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  let digits = input.replace(/\D/g, '');
  if (digits.startsWith('00880')) digits = digits.slice(2);
  if (digits.startsWith('880') && digits.length === 13) digits = `0${digits.slice(3)}`;
  else if (digits.length === 10 && digits.startsWith('1')) digits = `0${digits}`;
  if (!/^01[3-9]\d{8}$/.test(digits)) return null;
  return digits;
}

export function isValidBdPhone(input: unknown): boolean {
  return normalizePhone(input) !== null;
}

/** `muntasir@example.com` → `mu******@example.com` (safe for logs, audit trails and UI lists). */
export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const [local, domain] = email.split('@');
  if (!domain) return email;
  const head = local.slice(0, 2);
  return `${head}${'*'.repeat(Math.max(local.length - 2, 2))}@${domain}`;
}

/** `01711002233` → `017****2233` */
export function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  if (phone.length < 7) return phone;
  return `${phone.slice(0, 3)}${'*'.repeat(phone.length - 7)}${phone.slice(-4)}`;
}
