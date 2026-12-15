import { parseTakaStringToPoisha } from '@/lib/money';

/**
 * Formats an integer poisha value as an exact decimal Taka string for form inputs
 * without floating-point division (e.g. 1550 -> "15.50", 12000 -> "120", 0 -> "0").
 */
export function poishaToExactTakaString(poisha: number): string {
  const safe = Number.isFinite(poisha) ? Math.trunc(poisha) : 0;
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  if (frac === 0) return `${sign}${whole}`;
  return `${sign}${whole}.${String(frac).padStart(2, '0')}`;
}

/**
 * Exact integer-poisha parser for Taka form inputs (supports Bangla digits ০-৯ and commas).
 * Returns null when the input is invalid or negative.
 */
export function tryParseNonNegativeTakaToPoisha(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  try {
    const poisha = parseTakaStringToPoisha(trimmed);
    return poisha >= 0 ? poisha : null;
  } catch {
    return null;
  }
}
