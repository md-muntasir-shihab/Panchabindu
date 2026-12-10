'use client';

// src/components/admin/vendor-commission-panel.tsx
// Admin → Vendor Commission History.
//
// Answers the operator's question line by line: on which date, which vendor sold
// which product/variant, at what rate, how much commission the platform kept,
// what the vendor is owed, where that money sits in escrow and which payout
// already settled it. Read-only: commission comes from the immutable order-line
// snapshot, so corrections belong in the payout/ledger registers, never here.

import * as React from 'react';
import { Coins, Download, RefreshCw, Search, Wallet } from 'lucide-react';
import { adminFetch as fetch } from '@/lib/admin/admin-fetch';
import { formatPoishaToBdt } from '@/lib/money';
import { Badge, Button, Card, EmptyState, Skeleton } from '@/components/ui/primitives';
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
  type CommissionQuickFilters,
} from '@/lib/vendor/commission-history';
import type {
  AdminVendorCommissionHistoryDTO,
  CommissionEscrowStage,
} from '@/lib/vendor/vendor-types';

export interface VendorCommissionPanelProps {
  locale: 'bn' | 'en';
  /** When set, the panel is scoped to one vendor (used inside the 360° drawer). */
  vendorId?: string;
  /** Cross-vendor mode only: jump into a vendor's 360° profile. */
  onOpenVendor?: (vendorId: string) => void;
}

export function VendorCommissionPanel({ locale, vendorId, onOpenVendor }: VendorCommissionPanelProps) {
  const bn = locale === 'bn';
  const t = React.useCallback((b: string, e: string) => (bn ? b : e), [bn]);
  const money = React.useCallback((p: number) => formatPoishaToBdt(p, locale), [locale]);

  const [data, setData] = React.useState<AdminVendorCommissionHistoryDTO | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [filters, setFilters] = React.useState<CommissionQuickFilters>(EMPTY_COMMISSION_FILTERS);
  const [vendorFilter, setVendorFilter] = React.useState<string>('all');

  const load = React.useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ limit: '500' });
      if (vendorId) params.set('vendorId', vendorId);
      const res = await fetch(`/api/admin/vendor-commissions?${params.toString()}`, {
        cache: 'no-store',
      });
      const payload = (await res.json()) as AdminVendorCommissionHistoryDTO & {
        success?: boolean;
        errorBn?: string;
      };
      if (!res.ok || payload.success === false) {
        setError(payload.errorBn ?? t('কমিশন হিস্টোরি লোড করা যায়নি।', 'Could not load commission history.'));
        setData(null);
        return;
      }
      setData(payload);
    } catch {
      setError(t('নেটওয়ার্ক সমস্যা — আবার চেষ্টা করুন।', 'Network problem — please retry.'));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [vendorId, t]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const entries = React.useMemo(() => data?.entries ?? [], [data]);

  const visible = React.useMemo(() => {
    const scoped = vendorFilter === 'all' ? entries : entries.filter((e) => e.vendorId === vendorFilter);
    return filterCommissionEntries(scoped, filters);
  }, [entries, filters, vendorFilter]);

  const totals = React.useMemo(() => summarizeCommission(visible), [visible]);

  const months = React.useMemo(() => {
    const set = new Set(entries.map((entry) => entry.orderedAt.slice(0, 7)));
    return [...set].sort((a, b) => b.localeCompare(a));
  }, [entries]);

  const vendorNames = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const row of data?.vendors ?? []) map.set(row.vendorId, row.businessNameBn);
    return map;
  }, [data]);

  const filtered = JSON.stringify(filters) !== JSON.stringify(EMPTY_COMMISSION_FILTERS) || vendorFilter !== 'all';

  const kpis = [
    {
      label: t('মোট কমিশন', 'Total commission'),
      value: money(totals.commissionPoisha),
      hint: t('প্ল্যাটফর্মের আয় (কমিশন)', 'Platform earnings (commission)'),
      icon: <Coins className="h-4 w-4 text-ink" aria-hidden="true" />,
    },
    {
      label: t('নিট বিক্রয়', 'Net sale'),
      value: money(totals.netSalePoisha),
      hint: `${totals.units} ${t('ইউনিট', 'units')}`,
      icon: <Wallet className="h-4 w-4 text-ink" aria-hidden="true" />,
    },
    {
      label: t('ভেন্ডর প্রাপ্য', 'Vendor payable'),
      value: money(totals.payablePoisha),
      hint: t('ফেরত ডেবিট', 'Return debits') + `: ${money(totals.returnDebitPoisha)}`,
      icon: <Wallet className="h-4 w-4 text-ink" aria-hidden="true" />,
    },
    {
      label: t('পরিশোধ বাকি', 'Unsettled'),
      value: money(totals.unsettledPoisha),
      hint: t('পরিশোধিত', 'Settled') + `: ${money(totals.settledPoisha)}`,
      icon: <Coins className="h-4 w-4 text-ink" aria-hidden="true" />,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-ink">
            {vendorId
              ? t('ভেন্ডরের কমিশন হিস্টোরি', 'Vendor Commission History')
              : t('সব ভেন্ডরের কমিশন হিস্টোরি', 'All Vendors — Commission History')}
          </h3>
          <p className="mt-1 max-w-3xl text-xs text-muted">
            {t(
              'প্রতিটি অর্ডার লাইনের তারিখ, পণ্য, ভ্যারিয়েন্ট, কমিশন হার ও পরিমাণ, ভেন্ডর প্রাপ্য, এসক্রো ধাপ এবং কোন পেআউটে টাকা গেছে — সব একসাথে।',
              'Every order line with its date, product, variant, commission rate and amount, vendor payable, escrow stage and the payout that settled it.'
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()} isLoading={loading}>
            <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />
            {t('রিফ্রেশ', 'Refresh')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={visible.length === 0}
            onClick={() =>
              downloadCommissionCsv(
                visible,
                `vendor-commission-${vendorId ? 'vendor' : 'all'}-${new Date().toISOString().slice(0, 10)}.csv`,
                bn ? 'bn' : 'en'
              )
            }
          >
            <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />
            {t('CSV', 'CSV')}
          </Button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-[var(--radius-md)] border border-danger/50 bg-danger/5 px-3.5 py-2.5 text-xs text-danger">
          {error}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {kpis.map((kpi) => (
          <Card key={kpi.label} surface="surface" padding="sm" className="space-y-1">
            <p className="flex items-center gap-1.5 text-[11px] text-muted">
              {kpi.icon}
              {kpi.label}
            </p>
            {loading ? (
              <Skeleton className="h-4 w-24" />
            ) : (
              <p className="font-bold tabular-nums text-ink">{kpi.value}</p>
            )}
            <p className="text-[11px] text-muted">{kpi.hint}</p>
          </Card>
        ))}
      </div>

      {/* Vendor roll-up (cross-vendor mode only) */}
      {!vendorId && (data?.vendors?.length ?? 0) > 0 && (
        <Card surface="surface" padding="none">
          <div className="border-b border-border px-3 py-2">
            <h4 className="text-xs font-bold text-ink">{t('ভেন্ডর অনুযায়ী রোল-আপ', 'Per-vendor roll-up')}</h4>
          </div>
          <div tabIndex={0} role="region" className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead className="text-muted">
                <tr>
                  <th className="p-2.5 font-semibold">{t('ভেন্ডর', 'Vendor')}</th>
                  <th className="p-2.5 text-right font-semibold">{t('বর্তমান হার', 'Rate')}</th>
                  <th className="p-2.5 text-right font-semibold">{t('লাইন', 'Lines')}</th>
                  <th className="p-2.5 text-right font-semibold">{t('নিট বিক্রয়', 'Net sale')}</th>
                  <th className="p-2.5 text-right font-semibold">{t('কমিশন', 'Commission')}</th>
                  <th className="p-2.5 text-right font-semibold">{t('কার্যকর হার', 'Effective')}</th>
                  <th className="p-2.5 text-right font-semibold">{t('প্রাপ্য', 'Payable')}</th>
                  <th className="p-2.5 text-right font-semibold">{t('বাকি', 'Unsettled')}</th>
                  <th className="p-2.5 font-semibold">{t('সর্বশেষ', 'Last')}</th>
                </tr>
              </thead>
              <tbody>
                {(data?.vendors ?? []).map((row) => (
                  <tr
                    key={row.vendorId}
                    className={cn(
                      'border-t border-border',
                      vendorFilter === row.vendorId && 'bg-surface'
                    )}
                  >
                    <td className="p-2.5">
                      <button
                        type="button"
                        onClick={() => setVendorFilter(row.vendorId)}
                        className="text-left font-semibold text-ink underline decoration-border underline-offset-2 hover:decoration-ink"
                      >
                        {row.businessNameBn}
                      </button>
                      <span className="ml-1 font-mono text-[11px] text-muted">{row.vendorCode}</span>
                    </td>
                    <td className="p-2.5 text-right tabular-nums">{formatBp(row.commissionBp, bn ? 'bn' : 'en')}</td>
                    <td className="p-2.5 text-right tabular-nums">{row.entries}</td>
                    <td className="p-2.5 text-right tabular-nums">{money(row.netSalePoisha)}</td>
                    <td className="p-2.5 text-right font-semibold tabular-nums">{money(row.commissionPoisha)}</td>
                    <td className="p-2.5 text-right tabular-nums">{formatBp(row.effectiveCommissionBp, bn ? 'bn' : 'en')}</td>
                    <td className="p-2.5 text-right tabular-nums">{money(row.payablePoisha)}</td>
                    <td className="p-2.5 text-right tabular-nums">{money(row.unsettledPoisha)}</td>
                    <td className="p-2.5 whitespace-nowrap text-[11px] text-muted tabular-nums">
                      {formatCommissionDate(row.lastOrderAt, bn ? 'bn' : 'en')}
                      {onOpenVendor && (
                        <button
                          type="button"
                          onClick={() => onOpenVendor(row.vendorId)}
                          className="ml-2 underline text-ink"
                        >
                          {t('প্রোফাইল', 'Profile')}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Filters */}
      <Card surface="surface" padding="sm" className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              value={filters.search}
              onChange={(event) => setFilters((current) => ({ ...current, search: event.target.value }))}
              placeholder={t(
                'অর্ডার, পণ্য, ভ্যারিয়েন্ট বা SKU...',
                'Order, product, variant or SKU...'
              )}
              className="w-full min-h-[44px] rounded-[var(--radius-md)] border border-border bg-bg py-2 pl-9 pr-3 text-base md:text-xs text-ink focus:outline-2 focus:outline-offset-0 focus:outline-ink"
            />
          </div>

          {!vendorId && (
            <select
              value={vendorFilter}
              onChange={(event) => setVendorFilter(event.target.value)}
              aria-label={t('ভেন্ডর', 'Vendor')}
              className="min-h-[44px] rounded-[var(--radius-md)] border border-border bg-bg px-2.5 text-base md:text-xs text-ink"
            >
              <option value="all">{t('সব ভেন্ডর', 'All vendors')}</option>
              {(data?.vendors ?? []).map((row) => (
                <option key={row.vendorId} value={row.vendorId}>
                  {row.businessNameBn} ({row.vendorCode})
                </option>
              ))}
            </select>
          )}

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
            value={filters.stage}
            onChange={(event) =>
              setFilters((current) => ({
                ...current,
                stage: event.target.value as CommissionEscrowStage | 'all',
              }))
            }
            aria-label={t('এসক্রো ধাপ', 'Escrow stage')}
            className="min-h-[44px] rounded-[var(--radius-md)] border border-border bg-bg px-2.5 text-base md:text-xs text-ink"
          >
            <option value="all">{t('সব ধাপ', 'All stages')}</option>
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
              onClick={() => {
                setFilters(EMPTY_COMMISSION_FILTERS);
                setVendorFilter('all');
              }}
            >
              {t('রিসেট', 'Reset')}
            </Button>
          )}
        </div>
        <p className="text-[11px] text-muted tabular-nums">
          {t(
            `${visible.length}টি লাইন · ${totals.units} ইউনিট · কার্যকর কমিশন ${formatBp(totals.effectiveCommissionBp, 'bn')}`,
            `${visible.length} lines · ${totals.units} units · effective commission ${formatBp(totals.effectiveCommissionBp, 'en')}`
          )}
          {data?.truncated ? ` ${t('(সর্বশেষ ৫০০ লাইন)', '(latest 500 lines)')}` : ''}
        </p>
      </Card>

      {/* Detail rows */}
      <Card surface="bg" padding="none">
        {loading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3].map((row) => (
              <Skeleton key={row} className="h-6 w-full" />
            ))}
          </div>
        ) : visible.length === 0 ? (
          <EmptyState
            title={t('কোনো কমিশন লাইন নেই', 'No commission lines')}
            description={
              filtered
                ? t('ফিল্টার বদলে আবার দেখুন।', 'Try a different filter.')
                : t(
                    'ভেন্ডর পণ্য বিক্রি করলে প্রতিটি লাইনের কমিশন এখানে দেখা যাবে।',
                    'Once a vendor product sells, every line with its commission appears here.'
                  )
            }
          />
        ) : (
          <div tabIndex={0} role="region" className="overflow-x-auto">
            <table className="w-full min-w-[1180px] text-left text-xs">
              <thead className="bg-surface text-muted">
                <tr>
                  <th className="p-2.5 font-semibold">{t('তারিখ ও অর্ডার', 'Date & Order')}</th>
                  {!vendorId && <th className="p-2.5 font-semibold">{t('ভেন্ডর', 'Vendor')}</th>}
                  <th className="p-2.5 font-semibold">{t('পণ্য ও ভ্যারিয়েন্ট', 'Product & Variant')}</th>
                  <th className="p-2.5 text-right font-semibold">{t('পরিমাণ', 'Qty')}</th>
                  <th className="p-2.5 text-right font-semibold">{t('একক মূল্য', 'Unit')}</th>
                  <th className="p-2.5 text-right font-semibold">{t('নিট বিক্রয়', 'Net sale')}</th>
                  <th className="p-2.5 text-right font-semibold">{t('কমিশন হার', 'Rate')}</th>
                  <th className="p-2.5 text-right font-semibold">{t('কমিশন', 'Commission')}</th>
                  <th className="p-2.5 text-right font-semibold">{t('ভেন্ডর প্রাপ্য', 'Payable')}</th>
                  <th className="p-2.5 font-semibold">{t('এসক্রো ও পেআউট', 'Escrow & Payout')}</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((entry) => {
                  const stage = COMMISSION_STAGE_META[entry.escrowStage];
                  return (
                    <tr key={`${entry.vendorId ?? ''}-${entry.entryId}`} className="border-t border-border align-top">
                      <td className="p-2.5 whitespace-nowrap">
                        <span className="block tabular-nums text-ink">
                          {formatCommissionDate(entry.orderedAt, bn ? 'bn' : 'en')}
                        </span>
                        <span className="block font-mono text-[11px] text-muted">{entry.orderNo}</span>
                        <span className="block text-[11px] text-muted">{entry.orderStatus}</span>
                      </td>
                      {!vendorId && (
                        <td className="p-2.5 text-[11px]">
                          {entry.vendorId ? (
                            onOpenVendor ? (
                              <button
                                type="button"
                                onClick={() => onOpenVendor(entry.vendorId as string)}
                                className="text-left font-semibold text-ink underline decoration-border underline-offset-2 hover:decoration-ink"
                              >
                                {vendorNames.get(entry.vendorId) ?? entry.vendorId.slice(0, 8)}
                              </button>
                            ) : (
                              <span className="font-semibold text-ink">
                                {vendorNames.get(entry.vendorId) ?? '—'}
                              </span>
                            )
                          ) : (
                            '—'
                          )}
                        </td>
                      )}
                      <td className="p-2.5">
                        <span className="block font-semibold text-ink">
                          {bn ? entry.productNameBn : entry.productNameEn}
                        </span>
                        <span className="block text-[11px] text-muted">
                          {bn ? entry.variantTitleBn : entry.variantTitleEn} ·{' '}
                          <span className="font-mono">{entry.publicSku}</span>
                        </span>
                        {entry.returnedQuantity > 0 && (
                          <span className="block text-[11px] text-danger">
                            {t(
                              `ফেরত ${entry.returnedQuantity} · ডেবিট ${money(entry.returnDebitPoisha)}`,
                              `Returned ${entry.returnedQuantity} · debit ${money(entry.returnDebitPoisha)}`
                            )}
                            {entry.returnFaultBn
                              ? ` · ${returnFaultLabel(entry.returnFaultBn, bn ? 'bn' : 'en')}`
                              : ''}
                          </span>
                        )}
                      </td>
                      <td className="p-2.5 text-right tabular-nums">{entry.quantity}</td>
                      <td className="p-2.5 text-right tabular-nums">{money(entry.unitSalePricePoisha)}</td>
                      <td className="p-2.5 text-right tabular-nums">
                        {money(entry.netSalePoisha)}
                        {entry.lineDiscountPoisha > 0 && (
                          <span className="block text-[11px] text-muted">−{money(entry.lineDiscountPoisha)}</span>
                        )}
                      </td>
                      <td className="p-2.5 text-right tabular-nums">
                        {formatBp(entry.commissionBp, bn ? 'bn' : 'en')}
                        {entry.effectiveCommissionBp !== entry.commissionBp && (
                          <span className="block text-[11px] text-muted">
                            {t('কার্যকর', 'eff.')} {formatBp(entry.effectiveCommissionBp, bn ? 'bn' : 'en')}
                          </span>
                        )}
                      </td>
                      <td className="p-2.5 text-right font-semibold tabular-nums text-ink">
                        {money(entry.commissionPoisha)}
                        <span className="block text-[11px] font-normal text-muted">
                          {t('খরচ', 'cost')} {money(entry.vendorCostPoisha)}
                        </span>
                      </td>
                      <td className="p-2.5 text-right font-semibold tabular-nums text-ink">
                        {money(entry.payablePoisha)}
                        {entry.settledPoisha > 0 && (
                          <span className="block text-[11px] font-normal text-success">
                            {t('পরিশোধিত', 'settled')} {money(entry.settledPoisha)}
                          </span>
                        )}
                      </td>
                      <td className="p-2.5">
                        <Badge status={stage.tone}>{bn ? stage.bn : stage.en}</Badge>
                        {entry.maturesAt && (
                          <span className="mt-1 block text-[11px] text-muted tabular-nums">
                            {t('উত্তোলন', 'Unlock')}: {formatCommissionDate(entry.maturesAt, bn ? 'bn' : 'en')}
                          </span>
                        )}
                        {entry.payoutIds.length > 0 && (
                          <span className="mt-1 block font-mono text-[11px] text-muted">
                            {entry.payoutIds.join(', ')}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
