'use client';

// Tab 1 of the unified 'ভেন্ডরস' dashboard: strictly read-only store-to-vendor
// accounting overview (inventory stock valuation, escrow buckets, gross earned,
// disbursements, commissions, return debits, channel breakdown, and per-vendor balances).
// Zero edit controls, toggles, forms, or action buttons live here.

import * as React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Banknote,
  Boxes,
  Eye,
  Layers,
  ReceiptText,
  RotateCcw,
  ShieldCheck,
  Store,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { Badge } from '@/components/ui/primitives';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { localizedField } from '@/lib/i18n/ui-text';
import { formatPoishaToBdt } from '@/lib/money';
import { cn } from '@/lib/utils';
import type { VendorEscrowBalance } from '@/types/domain';
import type {
  ImmutableVendorLedgerRecord,
  VendorPayoutRequestRecord,
  VendorProfileRecord,
} from '@/lib/admin/phase4b-service';
import type { Product360VariantDTO } from '@/lib/admin/phase4c-service';
import type { VendorScorecardRowDTO } from '@/lib/admin/phase6-service';
import type { ConsignmentDispatchLotRecord } from '@/lib/admin/phase7-service';
import type { AdminVendorOverviewTotalsDTO } from '@/lib/vendor/vendor-types';

export interface VendorsOverviewVendorSummary {
  profile: VendorProfileRecord;
  balance: VendorEscrowBalance;
  scorecard: VendorScorecardRowDTO | null;
  productsCount: number;
  totalUnits: number;
  paidPoisha: number;
  totalOwedPoisha: number;
  totalEarnedPoisha: number;
  unresolvedSupplyQty: number;
  pendingSupplyValuePoisha: number;
}

export interface VendorsOverviewTabProps {
  locale: 'bn' | 'en';
  overviewTotals?: AdminVendorOverviewTotalsDTO | null;
  vendors: VendorsOverviewVendorSummary[];
  payoutRequests: VendorPayoutRequestRecord[];
  ledgerEntries: ImmutableVendorLedgerRecord[];
  product360: Product360VariantDTO[];
  lots: ConsignmentDispatchLotRecord[];
}

const STATUS_BADGE: Record<
  string,
  { bn: string; en: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  active: { bn: 'সক্রিয়', en: 'Active', tone: 'success' },
  pending_onboarding: { bn: 'অনবোর্ডিং বাকি', en: 'Pending Onboarding', tone: 'warning' },
  suspended: { bn: 'স্থগিত', en: 'Suspended', tone: 'danger' },
  closing_audit: { bn: 'ক্লোজিং অডিট', en: 'Closing Audit', tone: 'warning' },
  closed: { bn: 'বন্ধ', en: 'Closed', tone: 'neutral' },
};

export function VendorsOverviewTab({
  locale,
  overviewTotals,
  vendors,
  payoutRequests,
  ledgerEntries,
  product360,
  lots,
}: VendorsOverviewTabProps) {
  const bn = locale === 'bn';
  const t = (b: string, e: string) => (bn ? b : e);
  const money = (p: number) => formatPoishaToBdt(p, locale);
  const num = (n: number) => formatLocaleNumber(n, locale);
  const prefersReducedMotion = useReducedMotion();

  // Prefer server-computed totals; fall back cleanly from workspace snapshot if role is Finance/Ops.
  const summary = React.useMemo<AdminVendorOverviewTotalsDTO>(() => {
    if (overviewTotals) return overviewTotals;

    const pendingPoisha = vendors.reduce((s, v) => s + v.balance.pendingPoisha, 0);
    const lockedPoisha = vendors.reduce((s, v) => s + v.balance.lockedPoisha, 0);
    const availablePoisha = vendors.reduce((s, v) => s + v.balance.availablePoisha, 0);
    const payoutHoldPoisha = vendors.reduce((s, v) => s + v.balance.payoutHoldPoisha, 0);
    const clawbackDebtPoisha = vendors.reduce((s, v) => s + v.balance.clawbackDebtPoisha, 0);
    const withdrawablePoisha = vendors.reduce((s, v) => s + v.balance.withdrawablePoisha, 0);

    const paidPayouts = payoutRequests.filter((p) => p.status === 'paid');
    const totalPaidPoisha = paidPayouts.reduce((s, p) => s + p.requestedAmountPoisha, 0);
    const totalOwedPoisha = vendors.reduce((s, v) => s + v.totalOwedPoisha, 0);
    const totalEarnedPoisha = vendors.reduce((s, v) => s + v.totalEarnedPoisha, 0);
    const outstandingPayoutRequestsPoisha = payoutRequests
      .filter((p) => p.status === 'requested' || p.status === 'approved')
      .reduce((s, p) => s + p.requestedAmountPoisha, 0);

    const returnDebits = ledgerEntries.filter(
      (e) =>
        e.entryType === 'HOLD_PERIOD_RETURN_REVERSAL' ||
        e.entryType === 'POST_PAYOUT_CLAWBACK'
    );
    const totalReturnDebitPoisha = returnDebits.reduce(
      (s, e) => s + (e.amountPoisha < 0 ? Math.abs(e.amountPoisha) : 0),
      0
    );

    const totalCommissionPoisha = vendors.reduce(
      (s, v) => s + (v.scorecard?.platformMarginGeneratedPoisha ?? 0),
      0
    );
    const totalNetSalesPoisha = vendors.reduce(
      (s, v) => s + (v.scorecard?.grossSalesPoisha ?? 0),
      0
    );

    const pendingLots = lots.filter((l) => l.status === 'pending_qc');
    const pendingStockUnits = pendingLots.reduce((s, l) => s + l.dispatchedQty, 0);
    const pendingStockValuePoisha = pendingLots.reduce(
      (s, l) => s + l.dispatchedQty * l.unitSupplierCostPoisha,
      0
    );

    const vendorProducts = product360.filter((p) => Boolean(p.vendorId));
    const totalStoreStockUnits = vendorProducts.reduce((s, p) => s + p.stockAvailable, 0);
    const totalStoreStockCostPoisha = vendorProducts.reduce(
      (s, p) => s + p.stockAvailable * (p.supplierPayablePoisha ?? 0),
      0
    );

    const channelMap = new Map<
      string,
      { methodBn: string; count: number; paidPoisha: number; feePoisha: number }
    >();
    for (const p of paidPayouts) {
      const key = p.payoutMethodBn || 'অন্যান্য';
      const cur = channelMap.get(key) ?? {
        methodBn: key,
        count: 0,
        paidPoisha: 0,
        feePoisha: 0,
      };
      cur.count += 1;
      cur.paidPoisha += p.requestedAmountPoisha;
      cur.feePoisha += p.feePoisha ?? 0;
      channelMap.set(key, cur);
    }

    return {
      totalVendors: vendors.length,
      activeVendors: vendors.filter((v) => v.profile.status === 'active').length,
      pendingOnboardingVendors: vendors.filter(
        (v) => v.profile.status === 'pending_onboarding'
      ).length,
      suspendedVendors: vendors.filter(
        (v) =>
          v.profile.status === 'suspended' ||
          v.profile.status === 'closing_audit' ||
          v.profile.status === 'closed'
      ).length,
      pendingPoisha,
      lockedPoisha,
      availablePoisha,
      payoutHoldPoisha,
      clawbackDebtPoisha,
      withdrawablePoisha,
      totalEarnedPoisha,
      totalPaidPoisha,
      totalOwedPoisha,
      outstandingPayoutRequestsPoisha,
      totalCommissionPoisha,
      totalNetSalesPoisha,
      totalReturnDebitPoisha,
      totalReturnCount: returnDebits.length,
      totalConsignmentLots: lots.length,
      pendingStockLots: pendingLots.length,
      pendingStockUnits,
      pendingStockValuePoisha,
      totalActiveProducts: vendorProducts.length,
      totalStoreStockUnits,
      totalStoreStockCostPoisha,
      payoutChannelBreakdown: Array.from(channelMap.values()).sort(
        (a, b) => b.paidPoisha - a.paidPoisha
      ),
    };
  }, [ledgerEntries, lots, overviewTotals, payoutRequests, product360, vendors]);

  // The KPI row is authoritative only when the server summary is present. Without it the
  // workspace snapshot is used, and purchase cost is redacted for non-super-admin roles —
  // so the stock valuation must read "unknown" instead of a fabricated ৳0.
  const totalsFromServer = Boolean(overviewTotals);
  const costDataVisible =
    totalsFromServer || product360.some((p) => typeof p.supplierCostPoisha === 'number');

  const escrowTotalPoisha = Math.max(
    1,
    summary.pendingPoisha +
      summary.lockedPoisha +
      summary.withdrawablePoisha +
      summary.payoutHoldPoisha
  );

  const escrowSegments = [
    {
      key: 'pending',
      label: t('পেন্ডিং (ডেলিভারি বাকি)', 'Pending Delivery'),
      amountPoisha: summary.pendingPoisha,
      barClass: 'bg-amber-500',
      textClass: 'text-amber-700 dark:text-amber-300',
    },
    {
      key: 'locked',
      label: t('লকড (৭-দিন হোল্ড)', 'Locked (7-Day Hold)'),
      amountPoisha: summary.lockedPoisha,
      barClass: 'bg-sky-500',
      textClass: 'text-sky-700 dark:text-sky-300',
    },
    {
      key: 'withdrawable',
      label: t('উত্তোলনযোগ্য ব্যালেন্স', 'Withdrawable'),
      amountPoisha: summary.withdrawablePoisha,
      barClass: 'bg-emerald-500',
      textClass: 'text-emerald-700 dark:text-emerald-300',
    },
    {
      key: 'payoutHold',
      label: t('পেআউট হোল্ড (অনুমোদন/চেকার)', 'Payout Hold'),
      amountPoisha: summary.payoutHoldPoisha,
      barClass: 'bg-violet-500',
      textClass: 'text-violet-700 dark:text-violet-300',
    },
  ];

  const sortedVendors = React.useMemo(
    () => [...vendors].sort((a, b) => b.totalOwedPoisha - a.totalOwedPoisha),
    [vendors]
  );

  return (
    <motion.div
      initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-5"
    >
      {/* Read-Only Notice Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-sky-500/30 bg-sky-500/8 px-3.5 py-2.5 text-xs">
        <div className="flex items-center gap-2 text-ink">
          <Eye className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          <span className="font-semibold">
            {t(
              'স্টোর-টু-ভেন্ডর সার্বিক হিসাব (শুধুমাত্র দেখার জন্য)',
              'Store-to-Vendor Complete Accounting Overview (Read-Only)'
            )}
          </span>
        </div>
        <span className="text-[11px] text-muted">
          {t(
            'এই ট্যাবে কোনো তথ্য এডিট বা পরিবর্তন করা যাবে না · সংশোধনের জন্য ভেন্ডর কার্ড বা পেআউট ট্যাব ব্যবহার করুন',
            'View-only ledger & inventory audit · Use Vendor Cards or Payouts tabs for edits'
          )}
        </span>
      </div>

      {!totalsFromServer && (
        <p
          role="status"
          className="rounded-[var(--radius-md)] border border-warning/40 bg-warning/10 px-3.5 py-2 text-[11px] leading-relaxed text-ink"
        >
          {t(
            'সার্ভার সারাংশ পাওয়া যায়নি — নিচের কয়েকটি সংখ্যা ওয়ার্কস্পেস স্ন্যাপশট থেকে আনুমানিক।',
            'Server totals are unavailable — some figures below are estimated from the workspace snapshot.'
          )}
        </p>
      )}

      {/* Top Store-to-Vendor Accounting KPIs (8 crisp single-elevation cards) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-[var(--radius-md)] border border-border bg-bg p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-muted">
              {t('মোট ভেন্ডর পার্টনার', 'Partner Vendors')}
            </span>
            <Store className="h-4 w-4 text-cyan-600 dark:text-cyan-400" aria-hidden="true" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-ink">
            {num(summary.activeVendors)}
            <span className="ml-1 text-xs font-normal text-muted">
              / {num(summary.totalVendors)}
            </span>
          </p>
          <p className="mt-0.5 text-[11px] text-muted">
            {num(summary.pendingOnboardingVendors)} {t('অপেক্ষমাণ', 'pending')} ·{' '}
            {num(summary.suspendedVendors)} {t('স্থগিত', 'suspended')}
          </p>
        </div>

        <div className="rounded-[var(--radius-md)] border border-border bg-bg p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-muted">
              {t('স্টোর কনসাইনমেন্ট স্টক মূল্য', 'Store Consignment Stock Value')}
            </span>
            <Boxes className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-ink">
            {costDataVisible ? money(summary.totalStoreStockCostPoisha) : '—'}
          </p>
          <p className="mt-0.5 font-mono text-[11px] tabular-nums text-muted">
            {num(summary.totalActiveProducts)} {t('পণ্য', 'SKUs')} ·{' '}
            {num(summary.totalStoreStockUnits)} {t('পিস মজুদ', 'pcs in stock')}
            {!costDataVisible &&
              ` · ${t('ক্রয়মূল্য আপনার রোলে দেখা যায় না', 'cost hidden for your role')}`}
          </p>
        </div>

        <div className="rounded-[var(--radius-md)] border border-border bg-bg p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-muted">
              {t('ভেন্ডরদের মোট অর্জিত', 'Total Vendor Earned')}
            </span>
            <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-ink">
            {money(summary.totalEarnedPoisha)}
          </p>
          <p className="mt-0.5 font-mono text-[11px] tabular-nums text-muted">
            {t('নিট বিক্রয়:', 'Net Sales:')} {money(summary.totalNetSalesPoisha)}
          </p>
        </div>

        <div className="rounded-[var(--radius-md)] border border-border bg-bg p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-muted">
              {t('মোট নিষ্পত্তি (চার্জসহ)', 'Gross settled payouts')}
            </span>
            <Banknote className="h-4 w-4 text-success" aria-hidden="true" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-success">
            {money(summary.totalPaidPoisha)}
          </p>
          <p className="mt-0.5 font-mono text-[11px] tabular-nums text-muted">
            {t('প্রক্রিয়াধীন অনুরোধ:', 'Queued Req:')} {money(summary.outstandingPayoutRequestsPoisha)}
          </p>
        </div>

        <div className="rounded-[var(--radius-md)] border border-border bg-bg p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-muted">
              {t('ভেন্ডরদের মোট বকেয়া (Owed)', 'Total Vendor Owed')}
            </span>
            <Wallet className="h-4 w-4 text-warning" aria-hidden="true" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-warning">
            {money(summary.totalOwedPoisha)}
          </p>
          <p className="mt-0.5 font-mono text-[11px] tabular-nums text-muted">
            {t('উত্তোলনযোগ্য:', 'Withdrawable:')} {money(summary.withdrawablePoisha)}
          </p>
        </div>

        <div className="rounded-[var(--radius-md)] border border-border bg-bg p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-muted">
              {t('নিট প্ল্যাটফর্ম আয়', 'Net platform amount')}
            </span>
            <ReceiptText className="h-4 w-4 text-violet-600 dark:text-violet-400" aria-hidden="true" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-violet-700 dark:text-violet-300">
            {money(summary.totalCommissionPoisha)}
          </p>
          <p className="mt-0.5 text-[11px] text-muted">
            {t('অর্ডারের নির্ধারিত ফি থেকে ছাড় বাদে', 'Fixed fees saved on orders, less discounts')}
          </p>
        </div>

        <div className="rounded-[var(--radius-md)] border border-border bg-bg p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-muted">
              {t('রিটার্ন ও ক্লব্যাক ডেবিট', 'Returns & Clawback')}
            </span>
            <RotateCcw className="h-4 w-4 text-danger" aria-hidden="true" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-danger">
            {money(summary.totalReturnDebitPoisha)}
          </p>
          <p className="mt-0.5 font-mono text-[11px] tabular-nums text-muted">
            {num(summary.totalReturnCount)} {t('টি সমন্বয়', 'adjustments')} ·{' '}
            {t('দেনা:', 'Debt:')} {money(summary.clawbackDebtPoisha)}
          </p>
        </div>

        <div className="rounded-[var(--radius-md)] border border-border bg-bg p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-muted">
              {t('অপেক্ষমাণ চালান ও মাল ঘাটতি', 'Pending Lots & Supply')}
            </span>
            <ShieldCheck className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-ink">
            {money(summary.pendingStockValuePoisha)}
          </p>
          <p className="mt-0.5 font-mono text-[11px] tabular-nums text-muted">
            {num(summary.pendingStockLots)} {t('চালান QC বাকি', 'lots QC')} ·{' '}
            {num(summary.pendingStockUnits)} {t('পিস', 'pcs')}
          </p>
        </div>
      </div>

      {/* Escrow Bucket Waterfall & Payout Channel Breakdown */}
      <div className="grid gap-4 lg:grid-cols-5">
        <div className="rounded-[var(--radius-md)] border border-border bg-bg p-4 space-y-3.5 lg:col-span-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-ink" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-ink">
                {t('এসক্রো ফান্ড ওয়াটারফল বিভাজন', 'Escrow Fund Waterfall')}
              </h3>
            </div>
            <div className="text-right">
              <span className="font-mono text-xs font-semibold tabular-nums text-muted">
                {money(
                  summary.pendingPoisha +
                    summary.lockedPoisha +
                    summary.withdrawablePoisha +
                    summary.payoutHoldPoisha
                )}
              </span>
              {summary.clawbackDebtPoisha > 0 && (
                <p className="font-mono text-[10px] tabular-nums text-danger">
                  {t('ক্লব্যাক বাদে নেট', 'Net after clawback')} ({t('মোট দায়', 'Gross owed')}: {money(summary.totalOwedPoisha)}, -{money(summary.clawbackDebtPoisha)})
                </p>
              )}
            </div>
          </div>

          {/* Widths stay strictly proportional: a minimum width per bucket pushed the row past
              100% and the clipped track silently hid the last segment. */}
          <div className="flex h-3 w-full overflow-hidden rounded-[var(--radius-sm)] bg-surface">
            {escrowSegments.map((seg) => {
              const pct = (seg.amountPoisha / escrowTotalPoisha) * 100;
              if (pct <= 0) return null;
              return (
                <div
                  key={seg.key}
                  style={{ width: `${pct}%` }}
                  className={cn('h-full transition-all', seg.barClass)}
                  title={`${seg.label}: ${money(seg.amountPoisha)}`}
                />
              );
            })}
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            {escrowSegments.map((seg) => {
              const share = ((seg.amountPoisha / escrowTotalPoisha) * 100).toFixed(1);
              return (
                <div
                  key={seg.key}
                  className="flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-border bg-surface/40 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', seg.barClass)} aria-hidden="true" />
                    <span className="truncate text-ink">{seg.label}</span>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <p className={cn('font-semibold', seg.textClass)}>{money(seg.amountPoisha)}</p>
                    <p className="text-[10px] text-muted">{share}%</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-[var(--radius-md)] border border-border bg-bg p-4 space-y-3 lg:col-span-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-ink">
              {t('পেমেন্ট মাধ্যম অনুযায়ী হিসাব', 'Payout Channel Breakdown')}
            </h3>
            <span className="font-mono text-[11px] text-muted">
              {num(summary.payoutChannelBreakdown.length)} {t('মাধ্যম', 'channels')}
            </span>
          </div>

          {summary.payoutChannelBreakdown.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted">
              {t('এখনো কোনো পরিশোধিত পেআউট রেকর্ড হয়নি।', 'No paid payouts recorded yet.')}
            </p>
          ) : (
            <div className="divide-y divide-border rounded-[var(--radius-sm)] border border-border">
              {summary.payoutChannelBreakdown.map((ch) => (
                <div
                  key={ch.methodBn}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink">{ch.methodBn}</p>
                    <p className="font-mono text-[11px] text-muted tabular-nums">
                      {num(ch.count)} {t('টি পেআউট', 'payouts')} · {t('ফি:', 'Fee:')}{' '}
                      {money(ch.feePoisha)}
                    </p>
                  </div>
                  <span className="font-mono font-bold tabular-nums text-success shrink-0">
                    {money(ch.paidPoisha)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Read-Only Per-Vendor Balance Sheet Table */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-ink">
            {t('ভেন্ডরভিত্তিক ব্যালেন্স শিট (অপরিবর্তনযোগ্য)', 'Per-Vendor Balance Sheet (Read-Only)')}
          </h3>
          <span className="font-mono text-xs text-muted tabular-nums">
            {num(sortedVendors.length)} {t('জন ভেন্ডর', 'vendors')}
          </span>
        </div>

        <div tabIndex={0} role="region" className="overflow-x-auto rounded-[var(--radius-md)] border border-border bg-bg">
          <table className="w-full min-w-[920px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border bg-surface/70 text-[11px] font-semibold text-muted">
                <th className="py-2.5 px-3.5">{t('ভেন্ডর ও কোড', 'Vendor & Code')}</th>
                <th className="py-2.5 px-3">{t('স্ট্যাটাস', 'Status')}</th>
                <th className="py-2.5 px-3 text-right">{t('পণ্য ও স্টক', 'SKUs & Stock')}</th>
                <th className="py-2.5 px-3 text-right">{t('মোট অর্জিত', 'Total Earned')}</th>
                <th className="py-2.5 px-3 text-right">{t('পরিশোধিত', 'Paid')}</th>
                <th className="py-2.5 px-3 text-right">{t('পেন্ডিং / লকড', 'Pending / Locked')}</th>
                <th className="py-2.5 px-3 text-right">{t('উত্তোলনযোগ্য', 'Withdrawable')}</th>
                <th className="py-2.5 px-3 text-right">{t('মোট পাওনা', 'Total Owed')}</th>
                <th className="py-2.5 px-3 text-right">{t('মাল বাকি', 'Missing Stock')}</th>
                <th className="py-2.5 px-3.5 text-right">SLA</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sortedVendors.map((v) => {
                const badge = STATUS_BADGE[v.profile.status] ?? {
                  bn: v.profile.status,
                  en: v.profile.status,
                  tone: 'neutral' as const,
                };
                return (
                  <tr key={v.profile.vendorId} className="hover:bg-surface/40">
                    <td className="py-2.5 px-3.5">
                      <p className="font-semibold text-ink">
                        {localizedField(v.profile, 'businessNameBn', locale)}
                      </p>
                      <p className="font-mono text-[11px] text-muted">
                        {v.profile.vendorCode} · {v.profile.ownerNameBn}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <Badge status={badge.tone}>{t(badge.bn, badge.en)}</Badge>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink whitespace-nowrap">
                      {num(v.productsCount)} ({num(v.totalUnits)})
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink whitespace-nowrap">
                      {money(v.totalEarnedPoisha)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-success whitespace-nowrap">
                      {money(v.paidPoisha)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-muted whitespace-nowrap">
                      {money(v.balance.pendingPoisha + v.balance.lockedPoisha)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                      {money(v.balance.withdrawablePoisha)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-ink whitespace-nowrap">
                      {money(v.totalOwedPoisha)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {v.unresolvedSupplyQty > 0 ? (
                        <span className="font-semibold text-danger">
                          {num(v.unresolvedSupplyQty)} {t('পিস', 'pcs')} ·{' '}
                          {money(v.pendingSupplyValuePoisha)}
                        </span>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                      {v.scorecard ? (
                        <span
                          className={cn(
                            v.scorecard.slaGrade === 'A+' || v.scorecard.slaGrade === 'A'
                              ? 'text-success'
                              : v.scorecard.slaGrade === 'B'
                                ? 'text-warning'
                                : 'text-danger'
                          )}
                        >
                          {v.scorecard.slaGrade}
                        </span>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </motion.div>
  );
}
