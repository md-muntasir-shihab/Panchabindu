'use client';

// src/components/vendor/commission-history-tab.tsx
// Vendor → "কমিশন হিস্টোরি": one row per sold line, straight from the immutable
// checkout snapshot — date, order, product, variant, SKU, quantity, sale price,
// commission rate, commission amount, net payable, escrow stage and maturity,
// plus the payouts that already settled it.
//
// Read-only by design: commission is computed by the platform (see
// vendor-commission-core.ts) and can never be edited from the vendor panel.

import * as React from 'react';
import { Coins, Download, PackageSearch, RotateCcw, Search, Wallet } from 'lucide-react';
import { Badge, Button, Card, EmptyState } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';
import {
  COMMISSION_STAGE_META,
  EMPTY_COMMISSION_FILTERS,
  downloadCommissionCsv,
  filterCommissionEntries,
  formatBp,
  formatCommissionDate,
  returnFaultLabel,
  summarizeCommission,
  summarizeCommissionByProduct,
  type CommissionQuickFilters,
} from '@/lib/vendor/commission-history';
import type { CommissionEscrowStage } from '@/lib/vendor/vendor-types';
import type { TabProps } from '@/components/vendor/vendor-tabs';

export function CommissionHistoryTab({
  workspace,
  t,
  money,
  num,
  bn,
}: TabProps & { bn: boolean }) {
  const [filters, setFilters] = React.useState<CommissionQuickFilters>(EMPTY_COMMISSION_FILTERS);
  const history = workspace.commissionHistory;
  const allEntries = history?.entries ?? [];

  const visible = React.useMemo(
    () => filterCommissionEntries(allEntries, filters),
    [allEntries, filters]
  );
  const totals = React.useMemo(() => summarizeCommission(visible), [visible]);
  const productRows = React.useMemo(() => summarizeCommissionByProduct(visible), [visible]);

  const months = history?.months?.map((row) => row.month) ?? [];
  const productOptions = history?.products ?? [];
  const filtered = JSON.stringify(filters) !== JSON.stringify(EMPTY_COMMISSION_FILTERS);

  const kpis: Array<{ label: string; value: string; hint: string; icon: React.ReactNode }> = [
    {
      label: t('মোট কমিশন', 'Total commission'),
      value: money(totals.commissionPoisha),
      hint: t('প্ল্যাটফর্ম যা রেখেছে', 'Platform commission kept'),
      icon: <Coins className="h-4 w-4 text-ink" aria-hidden="true" />,
    },
    {
      label: t('নিট বিক্রয়', 'Net sale'),
      value: money(totals.netSalePoisha),
      hint: `${num(totals.units)} ${t('ইউনিট', 'units')}`,
      icon: <PackageSearch className="h-4 w-4 text-ink" aria-hidden="true" />,
    },
    {
      label: t('গড় কমিশন হার', 'Effective rate'),
      value: formatBp(totals.effectiveCommissionBp, bn ? 'bn' : 'en'),
      hint: t('নিট বিক্রয়ের উপর', 'On net sale value'),
      icon: <Wallet className="h-4 w-4 text-ink" aria-hidden="true" />,
    },
    {
      label: t('পরিশোধ বাকি', 'Still to be paid'),
      value: money(totals.unsettledPoisha),
      hint: t('পরিশোধিত', 'Settled') + `: ${money(totals.settledPoisha)}`,
      icon: <Coins className="h-4 w-4 text-ink" aria-hidden="true" />,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-ink">{t('কমিশন হিস্টোরি', 'Commission History')}</h2>
          <p className="mt-1 max-w-2xl text-xs text-muted">
            {t(
              'কোন অর্ডারে কোন পণ্য, কত তারিখে, কী হারে কমিশন কাটা হয়েছে এবং আপনার কত টাকা প্রদেয় — প্রতিটি লাইন আলাদাভাবে।',
              'Which product, on which date, at what rate — every line with its commission, net payable, escrow stage and payout reference.'
            )}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="min-h-[44px] whitespace-nowrap shrink-0"
          onClick={() =>
            downloadCommissionCsv(
              visible,
              `commission-history-${new Date().toISOString().slice(0, 10)}.csv`,
              bn ? 'bn' : 'en'
            )
          }
          disabled={visible.length === 0}
        >
          <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />
          {t('CSV ডাউনলোড', 'Download CSV')}
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {kpis.map((kpi) => (
          <Card key={kpi.label} surface="surface" padding="sm" className="space-y-1">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold text-muted">
              {kpi.icon}
              {kpi.label}
            </p>
            <p className="font-mono text-base font-bold tabular-nums text-ink">{kpi.value}</p>
            <p className="text-[11px] text-muted tabular-nums">{kpi.hint}</p>
          </Card>
        ))}
      </div>

      <Card surface="surface" padding="sm" className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              value={filters.search}
              onChange={(event) =>
                setFilters((current) => ({ ...current, search: event.target.value }))
              }
              placeholder={t(
                'অর্ডার, পণ্য, ভ্যারিয়েন্ট বা SKU খুঁজুন...',
                'Search order, product, variant or SKU...'
              )}
              className="w-full min-h-[44px] rounded-[var(--radius-md)] border border-border bg-bg py-2 pl-9 pr-3 text-base md:text-xs text-ink focus:outline-2 focus:outline-offset-0 focus:outline-ink"
            />
          </div>

          <select
            value={filters.month}
            onChange={(event) => setFilters((current) => ({ ...current, month: event.target.value }))}
            aria-label={t('মাস', 'Month')}
            className="min-h-[44px] rounded-[var(--radius-md)] border border-border bg-bg px-2.5 text-base md:text-xs text-ink"
          >
            <option value="all">{t('সব মাস', 'All months')}</option>
            {months.map((month) => (
              <option key={month} value={month}>
                {month}
              </option>
            ))}
          </select>

          <select
            value={filters.productId}
            onChange={(event) =>
              setFilters((current) => ({ ...current, productId: event.target.value }))
            }
            aria-label={t('পণ্য', 'Product')}
            className="min-h-[44px] max-w-[220px] rounded-[var(--radius-md)] border border-border bg-bg px-2.5 text-base md:text-xs text-ink"
          >
            <option value="all">{t('সব পণ্য', 'All products')}</option>
            {productOptions.map((product) => (
              <option key={product.productId} value={product.productId}>
                {bn ? product.productNameBn : product.productNameEn}
              </option>
            ))}
          </select>

          <select
            value={filters.stage}
            onChange={(event) =>
              setFilters((current) => ({
                ...current,
                stage: event.target.value as CommissionEscrowStage | 'all',
              }))
            }
            aria-label={t('এসক্রো অবস্থা', 'Escrow stage')}
            className="min-h-[44px] rounded-[var(--radius-md)] border border-border bg-bg px-2.5 text-base md:text-xs text-ink"
          >
            <option value="all">{t('সব অবস্থা', 'All stages')}</option>
            {(Object.keys(COMMISSION_STAGE_META) as CommissionEscrowStage[]).map((stage) => (
              <option key={stage} value={stage}>
                {bn ? COMMISSION_STAGE_META[stage].bn : COMMISSION_STAGE_META[stage].en}
              </option>
            ))}
          </select>

          {filtered && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setFilters(EMPTY_COMMISSION_FILTERS)}
            >
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              {t('রিসেট', 'Reset')}
            </Button>
          )}
        </div>

        <p className="text-[11px] text-muted tabular-nums">
          {t(
            `${num(visible.length)}টি লাইন · ${num(totals.units)} ইউনিট`,
            `${num(visible.length)} lines · ${num(totals.units)} units`
          )}
          {history?.truncated
            ? ` ${t('(সর্বশেষ ২০০ লাইন দেখানো হচ্ছে)', '(latest 200 lines shown)')}`
            : ''}
        </p>
      </Card>

      <Card surface="bg" padding="none">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1080px] text-left text-xs">
            <thead className="bg-surface text-muted">
              <tr>
                <th className="p-2.5 font-semibold">{t('তারিখ ও অর্ডার', 'Date & Order')}</th>
                <th className="p-2.5 font-semibold">{t('পণ্য ও ভ্যারিয়েন্ট', 'Product & Variant')}</th>
                <th className="p-2.5 text-right font-semibold">{t('পরিমাণ', 'Qty')}</th>
                <th className="p-2.5 text-right font-semibold">{t('একক মূল্য', 'Unit price')}</th>
                <th className="p-2.5 text-right font-semibold">{t('নিট বিক্রয়', 'Net sale')}</th>
                <th className="p-2.5 text-right font-semibold">{t('কমিশন হার', 'Rate')}</th>
                <th className="p-2.5 text-right font-semibold">{t('কমিশন', 'Commission')}</th>
                <th className="p-2.5 text-right font-semibold">{t('আপনার প্রাপ্য', 'Your payable')}</th>
                <th className="p-2.5 font-semibold">{t('এসক্রো ও পেআউট', 'Escrow & Payout')}</th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 && (
                <tr>
                  <td colSpan={9} className="p-0">
                    <EmptyState
                      title={t('কোনো কমিশন লাইন পাওয়া যায়নি', 'No commission lines found')}
                      description={
                        filtered
                          ? t('ফিল্টার বদলে আবার দেখুন।', 'Try a different filter.')
                          : t(
                              'আপনার পণ্য বিক্রি হলে এখানে তারিখ, কমিশন ও প্রাপ্যের হিসাব দেখা যাবে।',
                              'Once your products sell, every line with its date, commission and payable appears here.'
                            )
                      }
                    />
                  </td>
                </tr>
              )}
              {visible.map((entry) => {
                const stage = COMMISSION_STAGE_META[entry.escrowStage];
                return (
                  <tr key={entry.entryId} className="border-t border-border align-top">
                    <td className="p-2.5 whitespace-nowrap">
                      <span className="block tabular-nums text-ink">
                        {formatCommissionDate(entry.orderedAt, bn ? 'bn' : 'en')}
                      </span>
                      <span className="block font-mono text-[11px] text-muted">{entry.orderNo}</span>
                    </td>
                    <td className="p-2.5">
                      <span className="block font-semibold text-ink">
                        {bn ? entry.productNameBn : entry.productNameEn}
                      </span>
                      <span className="block text-[11px] text-muted">
                        {bn ? entry.variantTitleBn : entry.variantTitleEn} ·{' '}
                        <span className="font-mono">{entry.publicSku}</span>
                      </span>
                      {entry.returnedQuantity > 0 && (
                        <span className="mt-0.5 block text-[11px] text-danger">
                          {t(
                            `ফেরত ${num(entry.returnedQuantity)} · ডেবিট ${money(entry.returnDebitPoisha)}`,
                            `Returned ${num(entry.returnedQuantity)} · debit ${money(entry.returnDebitPoisha)}`
                          )}
                          {entry.returnFaultBn
                            ? ` · ${returnFaultLabel(entry.returnFaultBn, bn ? 'bn' : 'en')}`
                            : ''}
                        </span>
                      )}
                    </td>
                    <td className="p-2.5 whitespace-nowrap text-right tabular-nums">{num(entry.quantity)}</td>
                    <td className="p-2.5 whitespace-nowrap text-right tabular-nums">{money(entry.unitSalePricePoisha)}</td>
                    <td className="p-2.5 whitespace-nowrap text-right tabular-nums">
                      {entry.escrowStage === 'reversed' ? (
                        <span className="line-through text-muted">{money(entry.lineSubtotalPoisha)}</span>
                      ) : (
                        <>
                          {money(entry.netSalePoisha)}
                          {entry.lineDiscountPoisha > 0 && (
                            <span className="block whitespace-nowrap text-[11px] text-muted">
                              −{money(entry.lineDiscountPoisha)}
                            </span>
                          )}
                        </>
                      )}
                    </td>
                    <td className="p-2.5 whitespace-nowrap text-right tabular-nums">
                      {formatBp(entry.commissionBp, bn ? 'bn' : 'en')}
                      {entry.effectiveCommissionBp !== entry.commissionBp && entry.escrowStage !== 'reversed' && (
                        <span className="block whitespace-nowrap text-[11px] text-muted">
                          {t('কার্যকর', 'effective')} {formatBp(entry.effectiveCommissionBp, bn ? 'bn' : 'en')}
                        </span>
                      )}
                    </td>
                    <td className="p-2.5 whitespace-nowrap text-right font-semibold tabular-nums text-ink">
                      {money(entry.commissionPoisha)}
                    </td>
                    <td className="p-2.5 whitespace-nowrap text-right font-semibold tabular-nums text-ink">
                      {money(entry.payablePoisha)}
                      {entry.settledPoisha > 0 && (
                        <span className="block whitespace-nowrap text-[11px] font-normal text-success">
                          {t('পরিশোধিত', 'settled')} {money(entry.settledPoisha)}
                        </span>
                      )}
                    </td>
                    <td className="p-2.5 whitespace-nowrap">
                      <Badge status={stage.tone}>{bn ? stage.bn : stage.en}</Badge>
                      {entry.maturesAt && entry.escrowStage !== 'reversed' && (
                        <span className="mt-1 block whitespace-nowrap text-[11px] text-muted tabular-nums">
                          {t('উত্তোলনযোগ্য', 'Withdrawable')}:{' '}
                          {formatCommissionDate(entry.maturesAt, bn ? 'bn' : 'en')}
                        </span>
                      )}
                      {entry.payoutIds.length > 0 && (
                        <span className="mt-1 block font-mono text-[11px] text-muted">
                          {t('পেআউট', 'Payout')}: {entry.payoutIds.join(', ')}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {productRows.length > 0 && (
        <Card surface="surface" padding="sm" className="space-y-2">
          <h3 className="text-xs font-bold text-ink">
            {t('পণ্য অনুযায়ী সারসংক্ষেপ', 'Summary by product')}
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-xs">
              <thead className="text-muted">
                <tr>
                  <th className="py-1.5 pr-2 font-semibold">{t('পণ্য', 'Product')}</th>
                  <th className="py-1.5 px-2 text-right font-semibold">{t('ইউনিট', 'Units')}</th>
                  <th className="py-1.5 px-2 text-right font-semibold">{t('নিট বিক্রয়', 'Net sale')}</th>
                  <th className="py-1.5 px-2 text-right font-semibold">{t('কমিশন', 'Commission')}</th>
                  <th className="py-1.5 pl-2 text-right font-semibold">{t('প্রাপ্য', 'Payable')}</th>
                </tr>
              </thead>
              <tbody>
                {productRows.map((row) => (
                  <tr key={row.productId} className="border-t border-border">
                    <td className={cn('py-1.5 pr-2 text-ink')}>
                      {bn ? row.productNameBn : row.productNameEn}
                      <span className="ml-1 font-mono text-[11px] text-muted">{row.publicSku}</span>
                    </td>
                    <td className="py-1.5 px-2 text-right tabular-nums">{num(row.units)}</td>
                    <td className="py-1.5 px-2 text-right tabular-nums">{money(row.netSalePoisha)}</td>
                    <td className="py-1.5 px-2 text-right tabular-nums">{money(row.commissionPoisha)}</td>
                    <td className="py-1.5 pl-2 text-right font-semibold tabular-nums">{money(row.payablePoisha)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
