import * as React from 'react';
import { cn } from '@/lib/utils';
import {
  WEIGHT_UNIT_OPTIONS,
  formatGramsInUnit,
  gramsPerUnit,
  weightUnitBounds,
  type WeightUnit,
} from '@/lib/weight-units';

const DEFAULT_INPUT_CLASS =
  'min-h-[44px] flex-1 min-w-0 rounded-[var(--radius-md)] border border-border bg-bg px-3 py-2 text-base text-ink focus:outline-2 focus:outline-offset-0 focus:outline-ink';
const DEFAULT_SELECT_CLASS =
  'min-h-[44px] shrink-0 cursor-pointer rounded-[var(--radius-md)] border border-border bg-bg px-2 py-2 text-base text-ink focus:outline-2 focus:outline-offset-0 focus:outline-ink';

export interface WeightUnitInputProps {
  /** Canonical stored weight in grams — the unit picker is a view-only converter. */
  grams: number;
  onGramsChange: (grams: number) => void;
  locale: 'bn' | 'en';
  id?: string;
  required?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  /** Optional gram-space bounds (enforced in the selected unit via min/max). */
  minGrams?: number;
  maxGrams?: number;
  className?: string;
  inputClassName?: string;
  selectClassName?: string;
}

/**
 * Weight field with a gram / kg / pound / ounce unit picker.
 *
 * The stored value stays integer grams; switching the unit only re-formats what
 * the field shows, and typed values are converted back to grams immediately.
 * Draft text is kept while focused so decimal entry ("0.5") works with the
 * controlled number input.
 */
export function WeightUnitInput({
  grams,
  onGramsChange,
  locale,
  id,
  required,
  placeholder,
  ariaLabel,
  minGrams,
  maxGrams,
  className,
  inputClassName,
  selectClassName,
}: WeightUnitInputProps) {
  const [unit, setUnit] = React.useState<WeightUnit>('g');
  const [draft, setDraft] = React.useState<string | null>(null);
  const bounds = weightUnitBounds(unit, minGrams, maxGrams);
  const shown = draft ?? (grams > 0 ? formatGramsInUnit(grams, unit) : '');

  return (
    <div className={cn('flex items-center gap-1.5', className)}>
      <input
        id={id}
        type="number"
        inputMode={unit === 'g' ? 'numeric' : 'decimal'}
        value={shown}
        min={bounds.min}
        max={bounds.max}
        step={bounds.step}
        required={required}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onChange={(e) => {
          setDraft(e.target.value);
          const raw = e.target.value.trim();
          if (raw === '' || raw === '-') return;
          const value = Number(raw);
          if (!Number.isFinite(value) || value < 0) return;
          onGramsChange(Math.round(value * gramsPerUnit(unit)));
        }}
        onBlur={() => setDraft(null)}
        className={cn(DEFAULT_INPUT_CLASS, inputClassName)}
      />
      <select
        aria-label={locale === 'bn' ? 'ওজনের একক' : 'Weight unit'}
        value={unit}
        onChange={(e) => {
          setUnit(e.target.value as WeightUnit);
          setDraft(null);
        }}
        className={cn(DEFAULT_SELECT_CLASS, selectClassName)}
      >
        {WEIGHT_UNIT_OPTIONS.map((option) => (
          <option key={option.unit} value={option.unit}>
            {locale === 'bn' ? option.bn : option.en}
          </option>
        ))}
      </select>
    </div>
  );
}
