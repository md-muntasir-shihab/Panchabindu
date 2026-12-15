'use client';

// Tab 1 of the unified 'ভেন্ডরস' dashboard: strictly read-only store-to-vendor
// accounting overview (inventory stock valuation, escrow buckets, gross earned,
// disbursements, commissions, return debits, channel breakdown, and per-vendor balances).
import * as React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Layers, ArrowUpRight } from 'lucide-react';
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
  approvals?: {
    lots: number;
    proposals: number;
    profile?: number;
    kyc?: number;
    reversals?: number;
  };
  onQueue?: (
    queue: 'requested' | 'approved' | 'ledger' | 'lots' | 'proposals' | 'profile_kyc' | 'onboarding'
  ) => void;
  onProfile?: (id: string) => void;
  onPayouts?: (id: string) => void;
}

const STATUS_BADGE: Record<
  string,
  { bn: string; en: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  active: { bn: 'সক্রিয়', en: 'Active', tone: 'success' },
  pending_onboarding: {
    bn: 'অনবোর্ডিং বাকি',
    en: 'Pending Onboarding',
    tone: 'warning',
  },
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
  approvals,
  onQueue,
  onProfile,
  onPayouts,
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
      (e) => e.entryType === 'HOLD_PERIOD_RETURN_REVERSAL' || e.entryType === 'POST_PAYOUT_CLAWBACK'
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
      (s, p) => s + p.stockAvailable * (p.supplierCostPoisha ?? 0),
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
      pendingOnboardingVendors: vendors.filter((v) => v.profile.status === 'pending_onboarding')
        .length,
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
    totalsFromServer ||
    (product360.length > 0 && product360.every((p) => typeof p.supplierCostPoisha === 'number'));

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
      label: t('লকড (চুক্তির মেয়াদ)', 'Locked (contract hold)'),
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

  const [query, setQuery] = React.useState('');
  const [status, setStatus] = React.useState('all');
  const [sort, setSort] = React.useState('owed');
  const [page, setPage] = React.useState(0);
  const table = React.useRef<HTMLDivElement>(null);
  const missing = vendors.filter((v) => v.unresolvedSupplyQty > 0);
  const sortedVendors = vendors
    .filter(
      ({ profile, unresolvedSupplyQty }) =>
        (status === 'all' ||
          status === profile.status ||
          (status === 'missing' && unresolvedSupplyQty > 0)) &&
        [
          profile.businessNameBn,
          profile.businessNameEn,
          profile.vendorCode,
          profile.ownerNameBn,
          profile.contactPhone,
        ].some((value) => value?.toLowerCase().includes(query.trim().toLowerCase()))
    )
    .sort((a, b) =>
      sort === 'name'
        ? localizedField(a.profile, 'businessNameBn', locale).localeCompare(
            localizedField(b.profile, 'businessNameBn', locale),
            locale
          )
        : sort === 'stock'
          ? b.unresolvedSupplyQty - a.unresolvedSupplyQty
          : sort === 'available'
            ? b.balance.withdrawablePoisha - a.balance.withdrawablePoisha
            : b.totalOwedPoisha - a.totalOwedPoisha
    );
  const pages = Math.max(1, Math.ceil(sortedVendors.length / 20));
  const current = Math.min(page, pages - 1);
  const inventory = summary.vendorInventory;
  const tasks: {
    label: string;
    count: number;
    value?: number;
    open: () => void;
  }[] = [];
  function queue(
    key: Parameters<NonNullable<typeof onQueue>>[0],
    label: string,
    count?: number,
    value?: number
  ) {
    if (onQueue && count) tasks.push({ label, count, value, open: () => onQueue(key) });
  }
  if (onPayouts) {
    queue(
      'requested',
      t('পেআউট অনুমোদন', 'Review payouts'),
      payoutRequests.filter((p) => p.status === 'requested').length,
      summary.requestedPoisha
    );
    queue(
      'approved',
      t('পরিশোধ বাকি', 'Ready to settle'),
      payoutRequests.filter((p) => p.status === 'approved').length,
      summary.approvedPoisha
    );
  }
  queue('lots', t('স্টক পরীক্ষা', 'Stock QC'), approvals?.lots, summary.pendingStockValuePoisha);
  queue('proposals', t('দাম প্রস্তাব', 'Price proposals'), approvals?.proposals);
  queue('profile_kyc', t('প্রোফাইল আবেদন', 'Profile requests'), approvals?.profile);
  queue('profile_kyc', t('পরিচয় যাচাই', 'KYC review'), approvals?.kyc);
  queue('ledger', t('রিভার্সাল অনুমোদন', 'Check reversals'), approvals?.reversals);
  queue('onboarding', t('অনবোর্ডিং বাকি', 'Onboarding'), summary.pendingOnboardingVendors);
  if (missing.length)
    tasks.push({
      label: t('অমীমাংসিত সরবরাহ', 'Unresolved supply'),
      count: missing.length,
      open: () => {
        setQuery('');
        setStatus('missing');
        setSort('stock');
        setPage(0);
        table.current?.focus();
      },
    });
  const field =
    'min-h-11 min-w-0 max-w-full rounded-[var(--radius-md)] border border-border bg-bg px-3 text-base md:text-sm text-ink';
  const balances = t('ভেন্ডরভিত্তিক ব্যালেন্স শিট', 'Vendor balances');

  return (
    <motion.div
      initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-5"
    >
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

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          [
            t('মোট ভেন্ডর', 'Total Vendors'),
            num(summary.totalVendors),
            `${num(summary.activeVendors)} ${t('সক্রিয়', 'active')}`,
          ],
          [
            t('মোট পাওনা', 'Total Vendor Owed'),
            money(summary.totalOwedPoisha),
            t('হোল্ডসহ নিট দায়', 'Net liability including holds'),
          ],
          [
            t('উত্তোলনযোগ্য', 'Withdrawable Balance'),
            money(summary.withdrawablePoisha),
            t('সংরক্ষিত টাকা বাদে', 'Excludes reservations'),
          ],
          [
            t('পেআউট বাকি', 'Pending Payouts'),
            money(summary.outstandingPayoutRequestsPoisha),
            t('আবেদিত ও অনুমোদিত', 'Requested and approved'),
          ],
        ].map(([label, value, hint]) => (
          <div
            key={label}
            className="min-w-0 rounded-[var(--radius-lg)] border border-border bg-bg p-4"
          >
            <p className="text-sm font-medium text-ink">{label}</p>
            <p className="my-1 text-2xl font-bold tabular-nums text-ink">{value}</p>
            <p className="text-xs text-muted">{hint}</p>
          </div>
        ))}
      </div>
      <section className="rounded-[var(--radius-md)] bg-surface p-4">
        <h3 className="mb-2 text-sm font-semibold text-ink">{t('করণীয়', 'Needs attention')}</h3>
        <div className="flex flex-wrap gap-2">
          {tasks.map((task) => (
            <button
              type="button"
              key={task.label}
              onClick={task.open}
              className="flex min-h-11 max-w-full flex-wrap items-center gap-2 rounded-[var(--radius-md)] border border-border bg-bg px-3 py-2 text-sm text-ink hover:underline"
            >
              <strong>{num(task.count)}</strong>
              {task.label}
              {task.value != null && <span className="tabular-nums">{money(task.value)}</span>}
              <ArrowUpRight aria-hidden className="size-4" />
            </button>
          ))}
          {!tasks.length && (
            <p className="text-sm text-muted">
              {t('দৃশ্যমান তালিকায় কাজ বাকি নেই।', 'No pending work in visible queues.')}
            </p>
          )}
        </div>
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
        {[
          {
            title: t('আয় ও নিষ্পত্তি', 'Earnings & settlement'),
            rows: [
              [
                t('মোট অর্জিত (লেজার)', 'Total Vendor Earned · ledger'),
                money(summary.totalEarnedPoisha),
              ],
              [t('মোট পরিশোধ (ফিসহ)', 'Total Paid · gross'), money(summary.totalPaidPoisha)],
              [
                t('নিট বিক্রয়:', 'Net Sales:'),
                totalsFromServer ? money(summary.totalNetSalesPoisha) : '—',
              ],
              [
                t('নিট প্ল্যাটফর্ম ফি', 'Net Platform Amount'),
                totalsFromServer ? money(summary.totalCommissionPoisha) : '—',
              ],
              [
                t('ফেরত ও ক্লব্যাক', 'Returns & Clawback'),
                `${money(summary.totalReturnDebitPoisha)} (${num(summary.totalReturnCount)})`,
              ],
            ],
          },
          {
            title: t('স্টক ও সরবরাহ', 'Inventory & supply'),
            rows: [
              [
                t('সক্রিয় SKU / মোট ইউনিট', 'Active SKUs / total units'),
                `${inventory ? num(inventory.activeSkus) : '—'} / ${num(inventory?.units ?? summary.totalStoreStockUnits)}`,
              ],
              [
                t('ভেন্ডর স্টকের মূল্য', 'Vendor stock at cost'),
                inventory
                  ? inventory.costPoisha == null
                    ? '—'
                    : money(inventory.costPoisha)
                  : costDataVisible
                    ? money(summary.totalStoreStockCostPoisha)
                    : '—',
              ],
              [
                t('QC বাকি · চালান / ইউনিট', 'Pending QC · lots / units'),
                `${num(summary.pendingStockLots)} / ${num(summary.pendingStockUnits)}`,
              ],
              [
                t('QC বাকি · মূল্য', 'Pending QC value'),
                approvals || totalsFromServer ? money(summary.pendingStockValuePoisha) : '—',
              ],
              [
                t(
                  'বাকি ইউনিট (QC সহ) / আনুমানিক মূল্য',
                  'Unresolved units (incl. QC) / estimated value'
                ),
                approvals
                  ? `${num(missing.reduce((sum, v) => sum + v.unresolvedSupplyQty, 0))} / ${money(vendors.reduce((sum, v) => sum + v.pendingSupplyValuePoisha, 0))}`
                  : '—',
              ],
            ],
          },
        ].map(({ title, rows }) => (
          <section
            key={title}
            className="min-w-0 rounded-[var(--radius-md)] border border-border bg-bg p-4"
          >
            <h3 className="mb-2 text-sm font-semibold text-ink">{title}</h3>
            {rows.map(([label, value]) => (
              <div key={label} className="flex flex-wrap justify-between gap-2 py-1.5 text-sm">
                <span className="text-muted">{label}</span>
                <p className="font-semibold tabular-nums text-ink">{value}</p>
              </div>
            ))}
          </section>
        ))}
      </div>
      {!costDataVisible && (
        <p className="text-xs text-muted">
          {t('ক্রয়মূল্য আপনার রোলে দেখা যায় না', 'Purchase costs unavailable for this role.')}
        </p>
      )}
      {!!summary.orphanedHoldPoisha && (
        <p role="status" className="text-sm text-ink">
          {t(
            'অমিল হোল্ড · পাওনায় অন্তর্ভুক্ত, যাচাই প্রয়োজন',
            'Unmatched holds · included in owed, needs reconciliation'
          )}
          : {money(summary.orphanedHoldPoisha)}
        </p>
      )}

      {/* Escrow Bucket Waterfall & Payout Channel Breakdown */}
      <div className="grid items-start gap-4 lg:grid-cols-5">
        <div className="rounded-[var(--radius-md)] border border-border bg-bg p-4 space-y-3.5 lg:col-span-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-ink" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-ink">
                {t('এসক্রো বিভাজন', 'Escrow breakdown')}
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
                  {t('ক্লব্যাক ঋণ', 'Clawback debt')}: {money(summary.clawbackDebtPoisha)} ·{' '}
                  {t('ক্লব্যাক বাদে নিট পাওনা', 'Net after clawback')}:{' '}
                  {money(summary.totalOwedPoisha)}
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
              const share = ((seg.amountPoisha / escrowTotalPoisha) * 100).toLocaleString(locale, {
                maximumFractionDigits: 2,
              });
              return (
                <div
                  key={seg.key}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-border bg-surface/40 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={cn('h-2.5 w-2.5 shrink-0 rounded-full', seg.barClass)}
                      aria-hidden="true"
                    />
                    <span className="text-ink">{seg.label}</span>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <p className={cn('font-semibold', seg.textClass)}>{money(seg.amountPoisha)}</p>
                    <p className="text-xs text-muted">{share}%</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-[var(--radius-md)] border border-border bg-bg p-4 space-y-3 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-ink">
              {t('পেমেন্ট মাধ্যম অনুযায়ী হিসাব', 'Payout Channel Breakdown')}
            </h3>
            <span className="font-mono text-[11px] text-muted">
              {num(summary.payoutChannelBreakdown.length)} {t('মাধ্যম', 'channels')}
            </span>
          </div>

          {summary.payoutChannelBreakdown.length === 0 ? (
            <p className="py-1 text-xs text-muted">
              {t('এখনো কোনো পরিশোধিত পেআউট রেকর্ড হয়নি।', 'No paid payouts recorded yet.')}
            </p>
          ) : (
            <div className="divide-y divide-border rounded-[var(--radius-sm)] border border-border">
              {summary.payoutChannelBreakdown.map((ch) => (
                <div
                  key={ch.methodBn}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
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

        <div className="flex flex-wrap gap-2">
          <input
            className={field + ' flex-1 basis-52'}
            type="search"
            aria-label={t('ভেন্ডর খুঁজুন', 'Search vendors')}
            placeholder={t('নাম, কোড বা ফোন', 'Name, code or phone')}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
          />
          <select
            className={field}
            aria-label={t('অবস্থা', 'Vendor status')}
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(0);
            }}
          >
            <option value="all">{t('সব অবস্থা', 'All statuses')}</option>
            {Object.entries(STATUS_BADGE).map(([key, label]) => (
              <option key={key} value={key}>
                {label[locale]}
              </option>
            ))}
            <option value="missing">{t('অমীমাংসিত সরবরাহ', 'Unresolved supply')}</option>
          </select>
          <select
            className={field}
            aria-label={t('সাজান', 'Sort balances')}
            value={sort}
            onChange={(e) => {
              setSort(e.target.value);
              setPage(0);
            }}
          >
            <option value="owed">{t('সর্বোচ্চ পাওনা', 'Highest owed')}</option>
            <option value="name">{t('নাম', 'Name')}</option>
            <option value="available">{t('সর্বোচ্চ উত্তোলনযোগ্য', 'Most withdrawable')}</option>
            <option value="stock">{t('সর্বাধিক মাল বাকি', 'Most missing units')}</option>
          </select>
        </div>
        {!sortedVendors.length && (
          <p role="status">{t('কোনো ভেন্ডর পাওয়া যায়নি।', 'No matching vendors.')}</p>
        )}
        <div
          ref={table}
          aria-label={balances}
          tabIndex={0}
          role="region"
          className="overflow-x-auto rounded-[var(--radius-md)] border border-border bg-bg"
        >
          <table className="w-full min-w-[920px] border-collapse text-left text-xs">
            <caption className="sr-only">{balances}</caption>
            <thead>
              <tr className="border-b border-border bg-surface/70 text-[11px] font-semibold text-muted">
                <th scope="col" className="py-2.5 px-3.5">
                  {t('ভেন্ডর ও কোড', 'Vendor & Code')}
                </th>
                <th scope="col" className="py-2.5 px-3">
                  {t('স্ট্যাটাস', 'Status')}
                </th>
                <th scope="col" className="py-2.5 px-3 text-right">
                  {t('পণ্য ও স্টক', 'SKUs & Stock')}
                </th>
                <th scope="col" className="py-2.5 px-3 text-right">
                  {t('মোট অর্জিত', 'Total Earned')}
                </th>
                <th scope="col" className="py-2.5 px-3 text-right">
                  {t('পরিশোধিত', 'Paid')}
                </th>
                <th scope="col" className="py-2.5 px-3 text-right">
                  {t('পেন্ডিং / লকড', 'Pending / Locked')}
                </th>
                <th scope="col" className="py-2.5 px-3 text-right">
                  {t('উত্তোলনযোগ্য', 'Withdrawable')}
                </th>
                <th scope="col" className="py-2.5 px-3 text-right">
                  {t('মোট পাওনা', 'Total Owed')}
                </th>
                <th scope="col" className="py-2.5 px-3 text-right">
                  {t('মাল বাকি', 'Missing Stock')}
                </th>
                <th scope="col" className="py-2.5 px-3.5 text-right">
                  SLA
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sortedVendors.slice(current * 20, current * 20 + 20).map((v) => {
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
                      <div className="flex gap-3 whitespace-nowrap text-sm font-semibold underline">
                        {onProfile && (
                          <button type="button" onClick={() => onProfile(v.profile.vendorId)}>
                            360° {t('প্রোফাইল', 'Profile')}
                          </button>
                        )}
                        {onPayouts && (
                          <button type="button" onClick={() => onPayouts(v.profile.vendorId)}>
                            {t('পেআউট', 'Payouts')}
                          </button>
                        )}
                      </div>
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
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink whitespace-nowrap">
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
        {pages > 1 && (
          <div className="flex items-center justify-end gap-3">
            <button className={field} disabled={!current} onClick={() => setPage(current - 1)}>
              {t('আগের', 'Previous')}
            </button>
            <span role="status">
              {num(current + 1)} / {num(pages)}
            </span>
            <button
              className={field}
              disabled={current + 1 >= pages}
              onClick={() => setPage(current + 1)}
            >
              {t('পরের', 'Next')}
            </button>
          </div>
        )}
      </div>
    </motion.div>
  );
}
