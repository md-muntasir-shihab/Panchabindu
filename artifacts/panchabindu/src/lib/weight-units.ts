/**
 * Weight-unit helpers for product entry forms.
 *
 * Storage stays canonical integer grams (`weightGrams`) so courier math,
 * validators and existing records keep working; the unit picker in the UI is a
 * view-level converter around that canonical value.
 */

export type WeightUnit = 'g' | 'kg' | 'lb' | 'oz';

export const WEIGHT_UNIT_OPTIONS: ReadonlyArray<{
  unit: WeightUnit;
  bn: string;
  en: string;
}> = [
  { unit: 'g', bn: 'গ্রাম', en: 'g' },
  { unit: 'kg', bn: 'কেজি', en: 'kg' },
  { unit: 'lb', bn: 'পাউন্ড', en: 'lb' },
  { unit: 'oz', bn: 'আউন্স', en: 'oz' },
];

const GRAMS_PER_UNIT: Record<WeightUnit, number> = {
  g: 1,
  kg: 1000,
  lb: 453.59237,
  oz: 28.349523125,
};

export function gramsPerUnit(unit: WeightUnit): number {
  return GRAMS_PER_UNIT[unit];
}

/** Human-friendly amount for the input field (display only, never stored). */
export function formatGramsInUnit(grams: number, unit: WeightUnit): string {
  if (unit === 'g') return String(Math.round(grams));
  const decimals = unit === 'kg' ? 3 : 2;
  return String(Number((grams / GRAMS_PER_UNIT[unit]).toFixed(decimals)));
}

/**
 * min/max/step for the number input, expressed in the selected unit.
 * Gram limits are rounded inward (min up, max down) so the visible bounds
 * never admit a value below/above the gram limits they represent.
 */
export function weightUnitBounds(
  unit: WeightUnit,
  minGrams?: number,
  maxGrams?: number,
): { min?: number; max?: number; step: number | 'any' } {
  if (unit === 'g') {
    return { min: minGrams, max: maxGrams, step: 1 };
  }
  const factor = GRAMS_PER_UNIT[unit];
  return {
    min:
      minGrams != null ? Math.ceil((minGrams / factor) * 100) / 100 : undefined,
    max:
      maxGrams != null ? Math.floor((maxGrams / factor) * 100) / 100 : undefined,
    // Decimals differ per unit, so only whole grams get an exact step.
    step: 'any',
  };
}
