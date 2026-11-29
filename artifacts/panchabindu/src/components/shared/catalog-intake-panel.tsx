'use client';

/**
 * Catalog intake panel — "নতুন কতগুলো পণ্য যোগ হলো" for the vendor and admin panels.
 *
 * One shared, read-only component so the vendor dashboard, the vendor products tab and
 * the admin product studio all answer the same question the same way:
 *   • how many products were added today / in the last 7 days / this month / last month,
 *   • a per-day strip for the trailing 30 days,
 *   • a per-month list for the trailing 6 months,
 *   • the newest additions with their exact add-date (and vendor, in the admin view).
 *
 * Design lock: solid tokens only (`bg-surface`, `bg-bg`, `border-border`, `text-ink`,
 * `text-muted`, `bg-ink` for filled marks) — no gradients, blurs or shadows — and every
 * interactive element is at least 44px tall.
 */

import * as React from 'react';
import { CalendarDays, PackagePlus } from 'lucide-react';
import { Card } from '@/components/ui/primitives';
import {
  formatIntakeDate,
  formatIntakeMonth,
  formatIntakeRelative,
  monthOverMonthDelta,
  summarizeProductIntake,
  toBnDigits,
  type ProductIntakeSource,
} from '@/lib/catalog/product-intake';

export interface CatalogIntakePanelProps {
  products: ReadonlyArray<ProductIntakeSource>;
  isBn: boolean;
  /** `full` adds the per-vendor roll-up table; `compact` fits inside a dashboard card. */
  variant?: 'compact' | 'full';
  /** Optional footer action, e.g. "সব পণ্য দেখুন" on the vendor dashboard. */
  action?: { labelBn: string; labelEn: string; onClick: () => void };
  /** Reference clock; injectable so render tests stay deterministic. */
  now?: Date | string;
  className?: string;
}

function localNumber(value: number, isBn: boolean): string {
  return isBn ? toBnDigits(value) : String(value);
}

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-[var(--radius-sm)] border border-border bg-bg px-3 py-2.5">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1 text-lg font-bold tabular-nums text-ink">
        {value}
      </p>
      {hint ? <p className="mt-0.5 text-[11px] text-muted tabular-nums">{hint}</p> : null}
    </div>
  );
}

export function CatalogIntakePanel({
  products,
  isBn,
  variant = 'compact',
  action,
  className,
  now,
}: CatalogIntakePanelProps) {
  const summary = React.useMemo(
    () =>
      summarizeProductIntake(products, {
        now,
        dayWindow: 30,
        monthWindow: 6,
        recentLimit: variant === 'full' ? 6 : 4,
      }),
    [products, variant, now]
  );

  const maxDay = summary.days.reduce((max, day) => Math.max(max, day.count), 0);
  const maxMonth = summary.months.reduce((max, month) => Math.max(max, month.count), 0);
  const delta = monthOverMonthDelta(summary);
  const monthsShown = variant === 'full' ? summary.months : summary.months.slice(0, 4);

  const t = (bn: string, en: string) => (isBn ? bn : en);

  return (
    <Card
      surface="surface"
      padding="md"
      className={['space-y-4', className].filter(Boolean).join(' ')}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-bold text-ink">
            <PackagePlus className="h-4 w-4 text-ink" aria-hidden="true" />
            {t('নতুন পণ্য যোগ হয়েছে', 'Products added')}
          </h2>
          <p className="mt-1 text-[11px] leading-relaxed text-muted">
            {t(
              'প্রতিটি পণ্য প্রথম ক্যাটালগে যুক্ত হওয়ার দিন ধরে গোনা হয়। দিন ও মাস অনুযায়ী হিসাব নিচে।',
              'Every product is counted on the day it first entered the catalog. Daily and monthly breakdown below.'
            )}
          </p>
        </div>
        <span className="inline-flex min-h-[28px] shrink-0 items-center rounded-full border border-border bg-bg px-3 text-[11px] font-bold tabular-nums text-ink">
          {t('এই মাসে', 'This month')} {localNumber(summary.thisMonth, isBn)}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Kpi
          label={t('আজ', 'Today')}
          value={localNumber(summary.today, isBn)}
          hint={t(`${localNumber(summary.total, isBn)} টি পণ্য মোট`, `${summary.total} products total`)}
        />
        <Kpi
          label={t('গত ৭ দিন', 'Last 7 days')}
          value={localNumber(summary.last7Days, isBn)}
          hint={t('সাপ্তাহিক গতি', 'Weekly pace')}
        />
        <Kpi
          label={t('এই মাসে', 'This month')}
          value={localNumber(summary.thisMonth, isBn)}
          hint={
            delta === null
              ? t('গত মাসে তুলনা নেই', 'No last-month baseline')
              : t(
                  `গত মাসের তুলনায় ${localNumber(Math.abs(delta), isBn)}% ${delta >= 0 ? 'বেশি' : 'কম'}`,
                  `${Math.abs(delta)}% ${delta >= 0 ? 'more' : 'fewer'} than last month`
                )
          }
        />
        <Kpi
          label={t('গত মাসে', 'Last month')}
          value={localNumber(summary.lastMonth, isBn)}
          hint={summary.months[1] ? formatIntakeMonth(summary.months[1].key, isBn) : undefined}
        />
      </div>

      {/* Trailing 30 days */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-ink">
            <CalendarDays className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
            {t('শেষ ৩০ দিন — প্রতিটি দাগ এক দিন', 'Last 30 days — one mark per day')}
          </p>
          <p className="text-[11px] text-muted tabular-nums">
            {summary.peakDay
              ? t(
                  `সর্বোচ্চ দিন: ${formatIntakeDate(summary.peakDay.key, true)} (${localNumber(summary.peakDay.count, isBn)} টি)`,
                  `Busiest day: ${formatIntakeDate(summary.peakDay.key, false)} (${summary.peakDay.count})`
                )
              : t('এই সময়ে নতুন পণ্য নেই', 'No additions in this window')}
          </p>
        </div>
        <div className="flex h-14 items-end gap-[2px]" role="img" aria-label={t('দৈনিক নতুন পণ্যের দাগচিত্র', 'Daily new-product strip')}>
          {summary.days.map((day) => {
            const heightPct = maxDay > 0 ? Math.round((day.count / maxDay) * 100) : 0;
            return (
              <div
                key={day.key}
                title={`${isBn ? formatIntakeDate(day.key, true) : formatIntakeDate(day.key, false)} — ${localNumber(day.count, isBn)}`}
                className={[
                  'flex-1 rounded-[2px]',
                  day.count > 0 ? 'bg-ink' : 'bg-border',
                ].join(' ')}
                style={{ height: day.count > 0 ? `${Math.max(12, heightPct)}%` : '6px' }}
              />
            );
          })}
        </div>
        <div className="flex items-center justify-between text-[10px] text-muted tabular-nums">
          <span>{summary.days[0] ? formatIntakeDate(summary.days[0].key, isBn) : '—'}</span>
          <span>{t('আজ', 'Today')}</span>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {/* Monthly buckets */}
        <div className="space-y-2">
          <p className="text-[11px] font-semibold text-ink">{t('মাসভিত্তিক হিসাব', 'Monthly breakdown')}</p>
          <ul className="space-y-1.5">
            {monthsShown.map((month, index) => (
              <li key={month.key} className="space-y-1">
                <div className="flex items-baseline justify-between gap-2 text-[11px]">
                  <span className="text-ink">
                    {formatIntakeMonth(month.key, isBn)}
                    {index === 0 ? (
                      <span className="ml-1 text-muted">{t('(চলতি)', '(current)')}</span>
                    ) : null}
                  </span>
                  <span className="shrink-0 font-bold tabular-nums text-ink">
                    {localNumber(month.count, isBn)} {t('টি', 'added')}
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-bg">
                  <div
                    className="h-full rounded-full bg-ink"
                    style={{ width: `${maxMonth > 0 ? Math.max(month.count > 0 ? 6 : 0, Math.round((month.count / maxMonth) * 100)) : 0}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>

        {/* Newest additions with dates */}
        <div className="space-y-2">
          <p className="text-[11px] font-semibold text-ink">
            {t('সাম্প্রতিক যোগ হওয়া পণ্য', 'Newest products')}
          </p>
          {summary.recent.length === 0 ? (
            <p className="rounded-[var(--radius-sm)] border border-border bg-bg px-2.5 py-3 text-[11px] text-muted">
              {t(
                'এখনো কোনো পণ্যের যোগদানের তারিখ নেই। নতুন পণ্য যোগ হলে তারিখসহ এখানে দেখা যাবে।',
                'No saved add-dates yet. Newly added products appear here with their add-date.'
              )}
            </p>
          ) : (
            <ul className="space-y-1.5">
              {summary.recent.map((row) => (
                <li
                  key={row.productId}
                  className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 rounded-[var(--radius-sm)] border border-border bg-bg px-2.5 py-2"
                >
                  <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-ink">
                    {row.nameBn}
                    {variant === 'full' && row.vendorNameBn ? (
                      <span className="ml-1 font-normal text-muted">· {row.vendorNameBn}</span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-[11px] tabular-nums text-muted">
                    {formatIntakeDate(row.createdAt, isBn)} · {formatIntakeRelative(row.createdAt, { bn: isBn })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Per-vendor roll-up (admin view only) */}
      {variant === 'full' && summary.byVendor.length > 0 ? (
        <div className="space-y-2">
          <p className="text-[11px] font-semibold text-ink">
            {t('ভেন্ডর অনুযায়ী নতুন পণ্য', 'New products by vendor')}
          </p>
          <div className="overflow-x-auto rounded-[var(--radius-sm)] border border-border">
            <table className="w-full border-collapse text-left text-[11px]">
              <thead>
                <tr className="bg-bg text-muted">
                  <th className="px-2.5 py-2 font-semibold">{t('ভেন্ডর', 'Vendor')}</th>
                  <th className="px-2.5 py-2 text-right font-semibold">{t('এই মাসে', 'This month')}</th>
                  <th className="px-2.5 py-2 text-right font-semibold">{t('সর্বমোট', 'Lifetime')}</th>
                  <th className="px-2.5 py-2 text-right font-semibold">{t('সর্বশেষ যোগ', 'Last added')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {summary.byVendor.slice(0, 8).map((row) => (
                  <tr key={row.vendorId}>
                    <td className="px-2.5 py-2 text-ink">{row.vendorNameBn}</td>
                    <td className="px-2.5 py-2 text-right font-bold tabular-nums text-ink">
                      {localNumber(row.thisMonth, isBn)}
                    </td>
                    <td className="px-2.5 py-2 text-right tabular-nums text-ink">
                      {localNumber(row.total, isBn)}
                    </td>
                    <td className="px-2.5 py-2 text-right tabular-nums text-muted">
                      {formatIntakeDate(row.lastAddedAt, isBn)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[10px] leading-relaxed text-muted">
          {summary.total === 0
            ? t('এখনো কোনো পণ্য যোগ হয়নি।', 'No products added yet.')
            : summary.undated > 0
            ? t(
                `${localNumber(summary.undated, isBn)} টি পুরনো পণ্যের যোগদানের তারিখ সংরক্ষিত নেই, তাই সেগুলো কোনো দিন/মাসে গোনা হয়নি।`,
                `${summary.undated} older products have no saved add-date, so they are not counted in any day or month.`
              )
            : t(
                'সব পণ্যের যোগদানের তারিখ সংরক্ষিত আছে।',
                'Every product has a saved add-date.'
              )}
        </p>
        {action ? (
          <button
            type="button"
            onClick={action.onClick}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-border bg-bg px-4 text-xs font-bold text-ink hover:border-ink cursor-pointer"
          >
            {isBn ? action.labelBn : action.labelEn}
          </button>
        ) : null}
      </div>
    </Card>
  );
}
