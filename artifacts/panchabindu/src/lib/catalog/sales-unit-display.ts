import type { SalesUnit } from '@/lib/storefront/sales-unit';

export const UNIT_GROUPS = [
  { en: 'Count & packaging', bn: 'সংখ্যা ও প্যাকেজিং', units: ['pcs', 'unit', 'pair', 'set', 'pack', 'dozen', 'box', 'bundle'] },
  { en: 'Weight', bn: 'ওজন', units: ['kg', 'g', 'mg', 'lb', 'oz'] },
  { en: 'Volume', bn: 'আয়তন', units: ['l', 'ml'] },
  { en: 'Length & area', bn: 'দৈর্ঘ্য ও ক্ষেত্রফল', units: ['m', 'cm', 'ft', 'inch', 'sq ft'] },
] as const;

const LABELS: Record<SalesUnit, [string, string, string]> = {
  pcs: ['Piece', 'pc', 'পিস'], unit: ['Unit', 'unit', 'ইউনিট'], pair: ['Pair', 'pair', 'জোড়া'],
  set: ['Set', 'set', 'সেট'], pack: ['Pack', 'pack', 'প্যাক'], dozen: ['Dozen', 'dozen', 'ডজন'],
  box: ['Box', 'box', 'বক্স'], bundle: ['Bundle', 'bundle', 'বান্ডেল'],
  kg: ['Kilogram', 'kg', 'কেজি'], g: ['Gram', 'g', 'গ্রাম'], mg: ['Milligram', 'mg', 'মি.গ্রা.'],
  lb: ['Pound', 'lb', 'পাউন্ড'], oz: ['Ounce', 'oz', 'আউন্স'],
  l: ['Liter', 'L', 'লিটার'], ml: ['Milliliter', 'mL', 'মি.লি.'],
  m: ['Meter', 'm', 'মিটার'], cm: ['Centimeter', 'cm', 'সে.মি.'], ft: ['Feet', 'ft', 'ফুট'],
  inch: ['Inch', 'in', 'ইঞ্চি'], 'sq ft': ['Square feet', 'sq ft', 'বর্গফুট'],
};

export function salesUnitOption(unit: SalesUnit, isBn: boolean): string {
  const [name, symbol, bangla] = LABELS[unit];
  return `${isBn ? bangla : name} (${symbol})`;
}

export function salesUnitDisplay(
  product: { salesUnit?: SalesUnit; salesUnitLabel?: string },
  locale: 'bn' | 'en',
): string {
  const label = product.salesUnit && LABELS[product.salesUnit];
  return label ? product.salesUnitLabel || label[locale === 'bn' ? 2 : 1] : '';
}