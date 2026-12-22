import { applyBasisPointsHalfUp, parseTakaStringToPoisha } from '@/lib/money';

const BANGLA_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

/**
 * Parses a fixed Taka (৳) platform commission input into exact integer poisha.
 * Accepts non-negative decimal strings/numbers (including Bangla digits) with up to 2 decimal places.
 */
export function parseFixedCommissionPoisha(takaValue: string | number): number {
  if (typeof takaValue === 'number') {
    if (!Number.isFinite(takaValue) || takaValue < 0) {
      throw new RangeError('Invalid fixed platform commission');
    }
    return parseTakaStringToPoisha(String(takaValue));
  }
  const normalized = takaValue
    .replace(/[০-৯]/g, (digit) => BANGLA_DIGITS[digit] ?? digit)
    .replace(/,/g, '')
    .trim();
  if (!normalized) return 0;
  const parts = normalized.split('.');
  if (
    parts.length > 2 ||
    !parts[0] ||
    !Array.from(parts[0]).every((digit) => digit >= '0' && digit <= '9') ||
    (parts[1] !== undefined &&
      (parts[1].length < 1 ||
        parts[1].length > 2 ||
        !Array.from(parts[1]).every((digit) => digit >= '0' && digit <= '9')))
  ) {
    throw new RangeError('Invalid fixed platform commission');
  }
  const poisha = parseTakaStringToPoisha(normalized);
  if (!Number.isSafeInteger(poisha) || poisha < 0) {
    throw new RangeError('Invalid fixed platform commission');
  }
  return poisha;
}

/** Legacy helper kept for pure-math compatibility; Product Studio uses fixed Taka commission only. */
export function productCommissionBp(value: string): number | null {
  if (!value.trim()) return null;
  const parts = value.trim().split('.');
  if (parts.length > 2 || !parts[0] || !Array.from(parts[0]).every((digit) => digit >= '0' && digit <= '9') ||
      (parts[1] !== undefined && (parts[1].length < 1 || parts[1].length > 2 ||
        !Array.from(parts[1]).every((digit) => digit >= '0' && digit <= '9')))) {
    throw new RangeError('Invalid product commission rate');
  }
  const bp = Number(parts[0]) * 100 + Number((parts[1] ?? '').padEnd(2, '0'));
  if (!Number.isSafeInteger(bp) || bp < 0 || bp > 10000) throw new RangeError('Invalid product commission rate');
  return bp;
}

export function productMarginPoisha(supplierCostBdt: number, supplierProfitBdt: number, bp: number): number {
  const payable = parseTakaStringToPoisha(String(supplierCostBdt)) +
    parseTakaStringToPoisha(String(supplierProfitBdt));
  return applyBasisPointsHalfUp(payable, bp);
}