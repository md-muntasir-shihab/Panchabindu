import { applyBasisPointsHalfUp, parseTakaStringToPoisha } from '@/lib/money';

/** Product-only pricing: the displayed rate applies to supplier payable, in exact poisha. */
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