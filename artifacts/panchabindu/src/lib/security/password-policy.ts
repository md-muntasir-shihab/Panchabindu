export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export interface PasswordStrengthChecks {
  minLength: boolean;
  maxLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasDigit: boolean;
  hasSymbol: boolean;
  notContainingIdentity: boolean;
}

export interface PasswordEvaluationResult {
  valid: boolean;
  checks: PasswordStrengthChecks;
  errorBn: string;
  errorEn: string;
}

export interface PasswordIdentityContext {
  username?: string | null;
  email?: string | null;
}

export function evaluatePasswordStrength(
  password: unknown,
  context?: PasswordIdentityContext
): PasswordEvaluationResult {
  const raw = typeof password === 'string' ? password : '';
  const trimmed = raw.trim();
  const minLength = trimmed.length >= PASSWORD_MIN_LENGTH && raw.length >= PASSWORD_MIN_LENGTH;
  const maxLength = raw.length <= PASSWORD_MAX_LENGTH;
  const hasUpper = /[A-Z]/.test(raw);
  const hasLower = /[a-z]/.test(raw);
  const hasDigit = /[0-9]/.test(raw);
  const hasSymbol = /[^A-Za-z0-9\s]/.test(raw);

  const lowerRaw = raw.toLowerCase();
  const identityTokens: string[] = [];
  const cleanUser = (context?.username ?? '').trim().toLowerCase();
  if (cleanUser.length >= 3) {
    identityTokens.push(cleanUser);
  }
  const cleanEmail = (context?.email ?? '').trim().toLowerCase();
  const emailLocal = cleanEmail.includes('@') ? cleanEmail.split('@')[0] : '';
  if (emailLocal.length >= 3) {
    identityTokens.push(emailLocal);
  }

  const notContainingIdentity =
    identityTokens.length === 0 || identityTokens.every((tok) => !lowerRaw.includes(tok));

  const valid =
    minLength &&
    maxLength &&
    hasUpper &&
    hasLower &&
    hasDigit &&
    hasSymbol &&
    notContainingIdentity;

  let errorBn = '';
  let errorEn = '';
  if (!minLength || !maxLength) {
    errorBn = `পাসওয়ার্ড কমপক্ষে ${PASSWORD_MIN_LENGTH} থেকে ${PASSWORD_MAX_LENGTH} অক্ষরের হতে হবে।`;
    errorEn = `Password must be between ${PASSWORD_MIN_LENGTH} and ${PASSWORD_MAX_LENGTH} characters.`;
  } else if (!hasUpper || !hasLower || !hasDigit || !hasSymbol) {
    errorBn = 'পাসওয়ার্ডে অন্তত ১টি বড় হাতের অক্ষর (A-Z), ১টি ছোট হাতের অক্ষর (a-z), ১টি সংখ্যা (0-9) এবং ১টি বিশেষ চিহ্ন (@#$%!) থাকতে হবে।';
    errorEn = 'Password must include uppercase, lowercase, a number, and a symbol (@#$%!).';
  } else if (!notContainingIdentity) {
    errorBn = 'পাসওয়ার্ডের মধ্যে ইউজারনেম বা ইমেইল ব্যবহার করা যাবে না।';
    errorEn = 'Password cannot contain your username or email.';
  }

  return {
    valid,
    checks: {
      minLength,
      maxLength,
      hasUpper,
      hasLower,
      hasDigit,
      hasSymbol,
      notContainingIdentity,
    },
    errorBn,
    errorEn,
  };
}

export function validateStrongPassword(
  password: unknown,
  context?: PasswordIdentityContext
): { valid: true } | { valid: false; errorBn: string; errorEn: string } {
  const res = evaluatePasswordStrength(password, context);
  if (res.valid) return { valid: true };
  return { valid: false, errorBn: res.errorBn, errorEn: res.errorEn };
}

function secureRandomIndex(maxExclusive: number): number {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj?.getRandomValues) {
    throw new Error('Cryptographic RNG unavailable');
  }
  const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
  const buf = new Uint32Array(1);
  let value = 0;
  do {
    cryptoObj.getRandomValues(buf);
    value = buf[0]!;
  } while (value >= limit);
  return value % maxExclusive;
}

export function suggestStrongPassword(length = 16): string {
  const targetLength = Math.max(PASSWORD_MIN_LENGTH, Math.min(32, Math.floor(length)));
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '@#$%&*!?';
  const all = upper + lower + digits + symbols;

  const chars: string[] = [
    upper[secureRandomIndex(upper.length)]!,
    upper[secureRandomIndex(upper.length)]!,
    lower[secureRandomIndex(lower.length)]!,
    lower[secureRandomIndex(lower.length)]!,
    digits[secureRandomIndex(digits.length)]!,
    digits[secureRandomIndex(digits.length)]!,
    symbols[secureRandomIndex(symbols.length)]!,
    symbols[secureRandomIndex(symbols.length)]!,
  ];

  while (chars.length < targetLength) {
    chars.push(all[secureRandomIndex(all.length)]!);
  }

  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = secureRandomIndex(i + 1);
    const tmp = chars[i]!;
    chars[i] = chars[j]!;
    chars[j] = tmp;
  }

  return chars.join('');
}
