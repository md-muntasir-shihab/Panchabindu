export const SALES_UNITS = [
  'pcs', 'unit', 'pair', 'set', 'pack', 'dozen', 'box', 'bundle',
  'kg', 'g', 'mg', 'lb', 'oz', 'l', 'ml', 'm', 'cm', 'ft', 'inch', 'sq ft',
] as const;

export type SalesUnit = (typeof SALES_UNITS)[number];

export function isSalesUnit(value: unknown): value is SalesUnit {
  return SALES_UNITS.some((unit) => unit === value);
}