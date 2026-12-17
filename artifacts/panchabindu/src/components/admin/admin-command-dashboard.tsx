'use client';

import * as React from 'react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ClipboardList,
  Clock,
  RefreshCw,
} from 'lucide-react';
import { FunctionInfoBadge } from '@/components/ui/primitives';
import type { OrderQueueFilter } from '@/lib/admin/order-management';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { formatPoishaToBdt } from '@/lib/money';
import { DASHBOARD_HELP_CONTENT, type DashboardHelpKey } from './dashboard-help-content';
import { DASHBOARD_TIME_ZONE, dashboardDayKey, shiftDashboardDay } from './dashboard-summary';

type Locale = 'bn' | 'en';
type Queue = Exclude<OrderQueueFilter, 'ALL' | 'MISSING_COURIER' | 'HIGH_RISK' | 'COMPLETED'>;

export type DashboardDestination =
  | { kind: 'orders'; date?: string; period?: { start: string; end: string } }
  | { kind: 'order_record'; orderNo: string; focusTab?: 'top' | 'payment' | 'courier' }
  | { kind: 'product_record'; productId: string; variantId?: string }
  | { kind: 'vendor_record'; vendorId: string }
  | { kind: 'executive_module'; module: 'analytics' | 'courier' | 'vendor' | 'customers' | 'notifications' | 'security' }
  | { kind: 'queue'; queue: Queue | 'MISSING_COURIER' }
  | { kind: 'catalog'; view: 'stock' | 'low_stock' | 'out_of_stock' | 'reviews' | 'drafts'; productId?: string; variantId?: string }
  | { kind: 'inbox'; inquiryId?: string; supportTicketId?: string; channel?: 'customer' | 'vendor' }
  | { kind: 'cart_recovery' }
  | {
      kind: 'vendor_approvals';
      filter?: 'all' | 'lots' | 'proposals' | 'profile_kyc';
      focusScope?: 'lot' | 'proposal' | 'kyc' | 'vendor_request';
      focusId?: string;
    }
  | {
      kind: 'vendor_payouts';
      status: 'requested' | 'approved' | 'paid';
      vendorId?: string;
      payoutId?: string;
      reversalId?: string;
      subTab?: 'register' | 'ledger';
    }
  | { kind: 'courier_claim'; claimId?: string; orderNo?: string }
  | { kind: 'system_alert'; tab?: 'control_center' | 'phase5_readiness'; section?: 'operations' | 'email_logs' | 'emergency_stop' | 'email_settings'; emailLogId?: string }
  | { kind: 'finance'; view: 'pnl' | 'money_map' | 'expenses' };

export interface DashboardSnapshot {
  orders?: ReadonlyArray<{ createdAt?: string; nextBestAction?: string }>;
  inquiries?: ReadonlyArray<{ status?: string }>;
  phase6Overview?: { abandonedCarts?: ReadonlyArray<{ isRecovered?: boolean }> } | null;
  phase7Overview?: {
    consignmentLots?: ReadonlyArray<{ status?: string }>;
    priceProposals?: ReadonlyArray<{ status?: string }>;
  } | null;
  pendingVendorRequests?: ReadonlyArray<unknown>;
  pendingVendorKycDocs?: ReadonlyArray<unknown>;
  vendorEscrow?: { payoutRequests?: ReadonlyArray<{ status?: string }> } | null;
  moneyMapPnl?: { autoNetProfitPoisha?: number; isNetLoss?: boolean } | null;
}

export interface AdminCommandDashboardProps {
  locale: Locale;
  snapshot: DashboardSnapshot;
  loadedAt: Date | null;
  isSuperAdmin: boolean;
  canOpenFinance: boolean;
  roleLabel?: string;
  embedded?: boolean;
  brandName?: string;
  refreshError?: string | null;
  stockAlertCount?: number;
  stockAlertCounts?: { low: number; out: number };
  pendingReviewCount?: number;
  onRefresh: () => Promise<unknown>;
  onOpen: (target: DashboardDestination) => void;
}

const QUEUES = [
  ['SHIP_OVERDUE', 'পাঠাতে দেরি হচ্ছে', 'Overdue shipments', true],
  ['FIX_ADDRESS', 'ঠিকানা সংশোধন', 'Address corrections', true],
  ['VERIFY_BKASH_TRX', 'পেমেন্ট যাচাই', 'Payment verification', true],
  ['COLLECT_MANDATORY_ADVANCE', 'অগ্রিম আদায়', 'Mandatory advance collection', true],
  ['PROCESS_PENDING_RETURN', 'রিটার্ন যাচাই', 'Return review', true],
  ['CALL_TO_CONFIRM', 'নিশ্চিতকরণ কল', 'Confirmation calls', false],
  ['READY_TO_PACK', 'প্যাকিং বাকি', 'Ready to pack', false],
  ['READY_TO_BOOK_COURIER', 'কুরিয়ার বুকিং', 'Book courier', false],
  ['HANDOVER_TO_COURIER', 'কুরিয়ারে হস্তান্তর', 'Courier handover', false],
  ['AWAITING_COD_REMITTANCE', 'সিওডি জমা বাকি', 'COD remittance', false],
] as const satisfies ReadonlyArray<readonly [Queue, string, string, boolean]>;

const focusRing =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-ink';
const panel = 'min-w-0 rounded-xl border border-border bg-bg';

interface WorkItem {
  id: string;
  label: string;
  count: number;
  context?: string;
  priority?: boolean;
  helpKey: DashboardHelpKey;
  target: DashboardDestination;
}

interface FollowUpGroup {
  id: 'customer' | 'product' | 'vendor';
  title: string;
  helpKey: DashboardHelpKey;
  rows: WorkItem[];
}

function DashboardHelpBadge({
  helpKey,
  locale,
  tone = 'default',
  className,
}: {
  helpKey: DashboardHelpKey;
  locale: Locale;
  tone?: 'default' | 'inverted';
  className?: string;
}) {
  const entry = DASHBOARD_HELP_CONTENT[helpKey];
  return (
    <FunctionInfoBadge
      locale={locale}
      tone={tone}
      className={className}
      categoryBn={entry.categoryBn}
      categoryEn={entry.categoryEn}
      titleBn={entry.titleBn}
      titleEn={entry.titleEn}
      termEn={entry.titleEn}
      explanationBn={entry.explanationBn}
      explanationEn={entry.explanationEn}
      purposeBn={entry.purposeBn}
      purposeEn={entry.purposeEn}
      workflowBn={entry.workflowBn}
      workflowEn={entry.workflowEn}
      dataSourceBn={entry.dataSourceBn}
      dataSourceEn={entry.dataSourceEn}
      formulaBn={entry.formulaBn}
      formulaEn={entry.formulaEn}
      usageBn={entry.usageBn}
      usageEn={entry.usageEn}
      destinationBn={entry.destinationBn}
      destinationEn={entry.destinationEn}
      permissionsBn={entry.permissionsBn}
      permissionsEn={entry.permissionsEn}
      impactBn={entry.impactBn}
      impactEn={entry.impactEn}
      warningsBn={entry.warningsBn}
      warningsEn={entry.warningsEn}
    />
  );
}

function WorkList({
  rows,
  locale,
  onOpen,
}: {
  rows: WorkItem[];
  locale: Locale;
  onOpen: (target: DashboardDestination) => void;
}) {
  const bn = locale === 'bn';
  return (
    <ul className="divide-y divide-border">
      {rows.map(({ id, label, count, context, priority, helpKey, target }) => (
        <li key={id} className="flex items-center gap-1 pr-2.5 transition-colors hover:bg-surface sm:pr-3.5">
          <button
            type="button"
            onClick={() => onOpen(target)}
            className={`group flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-3 py-2.5 pl-4 pr-2 text-left sm:pl-5 ${focusRing}`}
          >
            {priority !== undefined && (
              <span
                className={`size-2 shrink-0 rounded-full ${priority ? 'bg-danger' : 'bg-border'}`}
                aria-hidden="true"
              />
            )}
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="text-sm font-semibold text-ink">{label}</span>
                {priority && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-ink">
                    <AlertCircle className="size-3 shrink-0" aria-hidden="true" />
                    <span>{bn ? 'জরুরি' : 'Urgent'}</span>
                  </span>
                )}
              </span>
              {context && (
                <span className="mt-0.5 block text-xs leading-relaxed font-normal text-muted">
                  {context}
                </span>
              )}
            </span>
            <span
              className={`shrink-0 rounded-md px-2 py-1 font-mono text-sm font-semibold tabular-nums ${
                priority ? 'bg-danger/10 text-danger' : 'bg-surface text-ink'
              }`}
            >
              {formatLocaleNumber(count, locale)}
            </span>
            <ArrowUpRight className="size-4 shrink-0 text-muted group-hover:text-ink" aria-hidden="true" />
          </button>
          <DashboardHelpBadge helpKey={helpKey} locale={locale} />
        </li>
      ))}
    </ul>
  );
}

function OrderActivity({
  orders,
  today,
  locale,
  onOpen,
}: {
  orders: NonNullable<DashboardSnapshot['orders']>;
  today: string;
  locale: Locale;
  onOpen: (target: DashboardDestination) => void;
}) {
  const bn = locale === 'bn';
  const days = Array.from({ length: 7 }, (_, index) => shiftDashboardDay(today, index - 6));
  const counts = new Map(days.map((day) => [day, 0]));
  for (const order of orders) {
    if (!order.createdAt) continue;
    const day = dashboardDayKey(order.createdAt);
    const count = counts.get(day);
    if (count !== undefined) counts.set(day, count + 1);
  }

  const values = [...counts.values()];
  const totalSevenDays = values.reduce((sum, val) => sum + val, 0);
  const max = Math.max(1, ...values);
  const [activeDay, setActiveDay] = React.useState<string>(today);

  React.useEffect(() => {
    setActiveDay((prev) => (counts.has(prev) ? prev : today));
  }, [today]);

  const formatDay = new Intl.DateTimeFormat(bn ? 'bn-BD' : 'en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
  });
  const formatFullDay = new Intl.DateTimeFormat(bn ? 'bn-BD' : 'en-GB', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

  const inspectedCount = counts.get(activeDay) ?? 0;
  const inspectedFullLabel = formatFullDay.format(new Date(`${activeDay}T00:00:00Z`));
  const inspectedIsToday = activeDay === today;

  return (
    <section className={panel} aria-labelledby="dashboard-activity-title">
      <div className="flex items-start justify-between gap-2 px-4 pt-4 sm:px-5 sm:pt-5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h3 id="dashboard-activity-title" className="text-base font-bold text-ink">
              {bn ? 'নতুন অর্ডার' : 'New orders'}
            </h3>
            <DashboardHelpBadge helpKey="new_orders_chart" locale={locale} />
          </div>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            {bn
              ? 'তৈরি হওয়া অর্ডার সংখ্যা (বিক্রি/আয় নয়) · গত ৭ দিন · ঢাকার সময়'
              : 'Orders created (not revenue) · Last 7 days · Dhaka time'}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <span className="block font-mono text-xs font-semibold text-ink tabular-nums">
            {formatLocaleNumber(totalSevenDays, locale)}{' '}
            <span className="font-sans font-normal text-muted">
              {bn ? 'টি / ৭ দিন' : totalSevenDays === 1 ? 'order / 7d' : 'orders / 7d'}
            </span>
          </span>
        </div>
      </div>

      <div
        aria-live="polite"
        className="mx-4 mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-md bg-surface px-3 py-1.5 text-xs sm:mx-5"
      >
        <span className="text-muted">
          {inspectedIsToday
            ? bn
              ? `আজ (${inspectedFullLabel})`
              : `Today (${inspectedFullLabel})`
            : inspectedFullLabel}
        </span>
        <span className="font-mono font-semibold text-ink tabular-nums">
          {formatLocaleNumber(inspectedCount, locale)}{' '}
          <span className="font-sans font-normal text-muted">
            {bn ? 'টি অর্ডার তৈরি' : inspectedCount === 1 ? 'order created' : 'orders created'}
          </span>
        </span>
      </div>

      {totalSevenDays === 0 && (
        <p className="mx-4 mt-2.5 text-xs text-muted sm:mx-5">
          {bn
            ? 'গত ৭ পঞ্জিকা দিনে ঢাকার সময় অনুযায়ী কোনো নতুন অর্ডার তৈরি হয়নি।'
            : 'No new orders created in the last 7 Dhaka calendar days.'}
        </p>
      )}

      <ol className="grid grid-cols-7 gap-1 px-3 py-3 sm:px-4">
        {days.map((date) => {
          const count = counts.get(date) ?? 0;
          const displayCount = formatLocaleNumber(count, locale);
          const active = date === today;
          const inspected = date === activeDay;
          const dayLabel = formatDay.format(new Date(`${date}T00:00:00Z`));
          const label = active ? (bn ? 'আজ' : 'Today') : dayLabel;
          const barPct = count > 0 ? Math.max(8, (count / max) * 100) : 0;
          return (
            <li key={date} className="min-w-0">
              <button
                type="button"
                aria-current={active ? 'date' : undefined}
                onMouseEnter={() => setActiveDay(date)}
                onFocus={() => setActiveDay(date)}
                onClick={() => onOpen({ kind: 'orders', date })}
                className={`flex w-full cursor-pointer flex-col items-center gap-1.5 rounded-md px-0.5 py-2 transition-colors hover:bg-surface ${
                  inspected ? 'bg-surface/70' : ''
                } ${focusRing}`}
              >
                <span
                  className={`order-last text-center text-[0.6875rem] leading-tight ${
                    active ? 'font-bold text-ink' : 'text-muted'
                  }`}
                >
                  {label}
                </span>
                <span className="max-w-full break-all font-mono text-xs font-semibold text-ink tabular-nums">
                  {displayCount}
                  <span className="sr-only">
                    {' '}
                    {bn ? 'টি অর্ডার' : count === 1 ? 'order' : 'orders'}
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className="flex h-14 w-full max-w-10 items-end overflow-hidden rounded-sm bg-surface"
                >
                  <span
                    className={`w-full rounded-sm transition-transform duration-150 ${
                      active
                        ? 'bg-[#197457] dark:bg-[#79d0ac]'
                        : 'bg-[#7da393] dark:bg-[#507a69]'
                    }`}
                    style={{ height: `${barPct}%` }}
                  />
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function AdminCommandDashboard({
  locale,
  snapshot,
  loadedAt,
  isSuperAdmin,
  canOpenFinance,
  roleLabel,
  embedded = false,
  brandName,
  refreshError,
  stockAlertCount,
  stockAlertCounts,
  pendingReviewCount,
  onRefresh,
  onOpen,
}: AdminCommandDashboardProps) {
  const bn = locale === 'bn';
  const t = (b: string, e: string) => (bn ? b : e);
  const [now, setNow] = React.useState(() => new Date());
  const [refreshing, setRefreshing] = React.useState(false);

  React.useEffect(() => {
    const update = () => setNow(new Date());
    const timer = window.setInterval(update, 30_000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);

  const today = dashboardDayKey(now);
  const orders = snapshot.orders ?? [];
  const counts = new Map<string, number>();
  for (const { nextBestAction } of orders) {
    if (nextBestAction) counts.set(nextBestAction, (counts.get(nextBestAction) ?? 0) + 1);
  }
  const queues: WorkItem[] = QUEUES.flatMap(([queue, b, e, priority]) => {
    const count = counts.get(queue) ?? 0;
    return count > 0
      ? [
          {
            id: `queue-${queue}`,
            label: t(b, e),
            count,
            priority,
            helpKey: `queue_${queue}` as DashboardHelpKey,
            target: { kind: 'queue', queue },
          },
        ]
      : [];
  });
  const totalActionableOrders = queues.reduce((sum, item) => sum + item.count, 0);

  // Customer Operations follow-ups
  const customerRows: WorkItem[] = [];
  const unreadInquiries = snapshot.inquiries?.filter((item) => item.status === 'unread').length;
  if (typeof unreadInquiries === 'number' && unreadInquiries > 0) {
    customerRows.push({
      id: 'follow-unread-inquiries',
      label: t('অপঠিত গ্রাহক বার্তা', 'Unread customer inquiries'),
      count: unreadInquiries,
      context: t('গ্রাহক ইনবক্স · অপঠিত', 'Customer Inbox · Unread'),
      helpKey: 'unread_inquiries',
      target: { kind: 'inbox' },
    });
  }
  const unrecoveredCarts = snapshot.phase6Overview?.abandonedCarts?.filter(
    (cart) => !cart.isRecovered
  ).length;
  if (typeof unrecoveredCarts === 'number' && unrecoveredCarts > 0) {
    customerRows.push({
      id: 'follow-unrecovered-carts',
      label: t('ফেরানো হয়নি এমন কার্ট', 'Unrecovered abandoned carts'),
      count: unrecoveredCarts,
      context: t('সিআরএম · কার্ট রিকভারি', 'CRM · Cart Recovery'),
      helpKey: 'unrecovered_carts',
      target: { kind: 'cart_recovery' },
    });
  }

  // Product Operations follow-ups (split Low Stock and Out of Stock when breakdown is provided)
  const productRows: WorkItem[] = [];
  if (stockAlertCounts) {
    if (stockAlertCounts.out > 0) {
      productRows.push({
        id: 'follow-out-of-stock',
        label: t('স্টক শেষ', 'Out of stock'),
        count: stockAlertCounts.out,
        context: t('প্রোডাক্ট স্টুডিও · স্টক অ্যালার্ট', 'Product Studio · Stock alert'),
        priority: true,
        helpKey: 'out_of_stock',
        target: { kind: 'catalog', view: 'out_of_stock' },
      });
    }
    if (stockAlertCounts.low > 0) {
      productRows.push({
        id: 'follow-low-stock',
        label: t('কম স্টক', 'Low stock'),
        count: stockAlertCounts.low,
        context: t('প্রোডাক্ট স্টুডিও · স্টক অ্যালার্ট', 'Product Studio · Stock alert'),
        helpKey: 'low_stock',
        target: { kind: 'catalog', view: 'low_stock' },
      });
    }
  } else if (typeof stockAlertCount === 'number' && stockAlertCount > 0) {
    productRows.push({
      id: 'follow-stock-alerts',
      label: t('কম স্টক বা স্টক নেই', 'Low or out of stock'),
      count: stockAlertCount,
      context: t('প্রোডাক্ট স্টুডিও · ভ্যারিয়েন্ট', 'Product Studio · variants'),
      helpKey: 'low_stock',
      target: { kind: 'catalog', view: 'stock' },
    });
  }
  if (typeof pendingReviewCount === 'number' && pendingReviewCount > 0) {
    productRows.push({
      id: 'follow-pending-reviews',
      label: t('অপেক্ষমাণ পণ্যের রিভিউ', 'Pending product reviews'),
      count: pendingReviewCount,
      context: t('প্রোডাক্ট স্টুডিও · রিভিউ', 'Product Studio · Reviews'),
      helpKey: 'pending_reviews',
      target: { kind: 'catalog', view: 'reviews' },
    });
  }

  // Vendor Operations follow-ups (Super Admin only, all 6 items broken out individually)
  const vendorRows: WorkItem[] = [];
  if (isSuperAdmin) {
    const onboardingCount = snapshot.pendingVendorRequests?.length ?? 0;
    if (onboardingCount > 0) {
      vendorRows.push({
        id: 'follow-vendor-onboarding',
        label: t('ভেন্ডর অনবোর্ডিং অনুরোধ', 'Vendor onboarding requests'),
        count: onboardingCount,
        context: t('ভেন্ডরস · অনুমোদন ও KYC', 'Vendors · Approvals & QC'),
        priority: true,
        helpKey: 'vendor_onboarding',
        target: { kind: 'vendor_approvals', filter: 'profile_kyc' },
      });
    }
    const kycCount = snapshot.pendingVendorKycDocs?.length ?? 0;
    if (kycCount > 0) {
      vendorRows.push({
        id: 'follow-vendor-kyc',
        label: t('অপেক্ষমাণ KYC যাচাই', 'Pending KYC verification'),
        count: kycCount,
        context: t('ভেন্ডরস · অনুমোদন ও KYC', 'Vendors · Approvals & QC'),
        priority: true,
        helpKey: 'vendor_kyc',
        target: { kind: 'vendor_approvals', filter: 'profile_kyc' },
      });
    }
    const consignmentQcCount =
      snapshot.phase7Overview?.consignmentLots?.filter((lot) => lot.status === 'pending_qc')
        .length ?? 0;
    if (consignmentQcCount > 0) {
      vendorRows.push({
        id: 'follow-consignment-qc',
        label: t('কনসাইনমেন্ট স্টক QC', 'Consignment QC'),
        count: consignmentQcCount,
        context: t('ভেন্ডরস · অনুমোদন ও QC', 'Vendors · Approvals & QC'),
        priority: true,
        helpKey: 'consignment_qc',
        target: { kind: 'vendor_approvals', filter: 'lots' },
      });
    }
    const priceProposalCount =
      snapshot.phase7Overview?.priceProposals?.filter(
        (proposal) => proposal.status === 'pending_review'
      ).length ?? 0;
    if (priceProposalCount > 0) {
      vendorRows.push({
        id: 'follow-price-proposals',
        label: t('ভেন্ডর মূল্য প্রস্তাব', 'Vendor price proposals awaiting review'),
        count: priceProposalCount,
        context: t('ভেন্ডরস · অনুমোদন ও QC', 'Vendors · Approvals & QC'),
        helpKey: 'vendor_price_proposals',
        target: { kind: 'vendor_approvals', filter: 'proposals' },
      });
    }
    const payouts = snapshot.vendorEscrow?.payoutRequests;
    const requestedPayouts = payouts?.filter((payout) => payout.status === 'requested').length ?? 0;
    if (requestedPayouts > 0) {
      vendorRows.push({
        id: 'follow-requested-payouts',
        label: t('অনুরোধকৃত পেআউট', 'Payouts awaiting approval'),
        count: requestedPayouts,
        context: t('ভেন্ডরস · পেআউট ও এসক্রো', 'Vendors · Payouts & Escrow'),
        priority: true,
        helpKey: 'requested_payouts',
        target: { kind: 'vendor_payouts', status: 'requested' },
      });
    }
    const approvedPayouts = payouts?.filter((payout) => payout.status === 'approved').length ?? 0;
    if (approvedPayouts > 0) {
      vendorRows.push({
        id: 'follow-approved-payouts',
        label: t('পরিশোধের অপেক্ষায় পেআউট', 'Approved payouts awaiting settlement'),
        count: approvedPayouts,
        context: t('ভেন্ডরস · পেআউট ও এসক্রো', 'Vendors · Payouts & Escrow'),
        helpKey: 'approved_payouts',
        target: { kind: 'vendor_payouts', status: 'approved' },
      });
    }
  }

  const rawFollowUpGroups: FollowUpGroup[] = [
    {
      id: 'customer',
      title: t('গ্রাহক কার্যক্রম', 'Customer operations'),
      helpKey: 'customer_operations',
      rows: customerRows,
    },
    {
      id: 'product',
      title: t('পণ্য কার্যক্রম', 'Product operations'),
      helpKey: 'product_operations',
      rows: productRows,
    },
    {
      id: 'vendor',
      title: t('ভেন্ডর কার্যক্রম', 'Vendor operations'),
      helpKey: 'vendor_operations',
      rows: vendorRows,
    },
  ];
  const followUpGroups = rawFollowUpGroups.filter((group) => group.rows.length > 0);

  const net = snapshot.moneyMapPnl?.autoNetProfitPoisha;
  const showPnl = isSuperAdmin && typeof net === 'number' && Number.isFinite(net);
  const loss = (net ?? 0) < 0 || Boolean(snapshot.moneyMapPnl?.isNetLoss);

  const dateLocale = bn ? 'bn-BD' : 'en-GB';
  const refreshedLabel =
    loadedAt &&
    new Intl.DateTimeFormat(dateLocale, {
      timeZone: DASHBOARD_TIME_ZONE,
      hour: 'numeric',
      minute: '2-digit',
    }).format(loadedAt);
  const dhakaDateLabel = new Intl.DateTimeFormat(dateLocale, {
    timeZone: DASHBOARD_TIME_ZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(now);
  const dhakaTimeLabel = new Intl.DateTimeFormat(dateLocale, {
    timeZone: DASHBOARD_TIME_ZONE,
    hour: 'numeric',
    minute: '2-digit',
  }).format(now);

  const displayBrand = brandName?.trim() || (bn ? 'পঞ্চবিন্দু' : 'Panchabindu');
  const resolvedRole =
    roleLabel?.trim() ||
    (isSuperAdmin ? t('সুপার অ্যাডমিন', 'Super Admin') : t('অ্যাডমিন স্টাফ', 'Admin Staff'));

  const connectionText = refreshing
    ? t('তথ্য আপডেট হচ্ছে…', 'Refreshing snapshot…')
    : refreshError
    ? t('আপডেট ব্যর্থ — পূর্বের স্ন্যাপশট', 'Refresh failed — showing last snapshot')
    : loadedAt
    ? t('ওয়ার্কস্পেস স্ন্যাপশট প্রস্তুত', 'Snapshot ready')
    : t('স্ন্যাপশট পাওয়া যায়নি', 'Snapshot unavailable');

  return (
    <section aria-label={embedded ? t('করণীয় কার্যক্রম', 'Operations desk') : t('ড্যাশবোর্ড', 'Dashboard')} className="space-y-5 text-ink">
      {/* A. Refined Compact Forest-Green Header */}
      {!embedded && <header className="relative overflow-hidden rounded-xl border border-[#1d4639] bg-[#102f27] p-4 text-[#f4fbf5] sm:p-5">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-2/3 opacity-25 [background:repeating-linear-gradient(135deg,transparent_0px,transparent_19px,#6cae90_20px,transparent_21px)] [mask-image:linear-gradient(to_left,black,transparent)]"
        />
        <div className="relative space-y-3">
          {/* Clean unboxed top metadata line */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-[#b0dcbe]">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-semibold text-[#f4fbf5]">{displayBrand}</span>
              <span aria-hidden="true">·</span>
              <span>{resolvedRole}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                <Clock className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{dhakaDateLabel}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {dhakaTimeLabel} ({t('ঢাকা', 'Dhaka')})
                </span>
              </span>
            </div>
            <p role="status" className="text-xs text-[#c7e6d4]">
              {connectionText}
              {!refreshing && refreshedLabel && (
                <>
                  {' '}
                  <span aria-hidden="true">·</span> {t('শেষ আপডেট', 'Updated')}{' '}
                  <time dateTime={loadedAt?.toISOString()} className="font-mono tabular-nums">
                    {refreshedLabel}
                  </time>
                </>
              )}
            </p>
          </div>

          {/* Primary title + single Refresh control */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-[1.75rem] leading-tight font-bold text-balance sm:text-[2.25rem]">
                  {t('কার্যক্রমের সারাংশ', 'Operations overview')}
                </h2>
                <DashboardHelpBadge
                  helpKey="dashboard_overview"
                  locale={locale}
                  tone="inverted"
                />
              </div>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#c7e6d4]">
                {t(
                  'অগ্রাধিকারভিত্তিক অর্ডার সারি, ৭ দিনের অর্ডার ধারা এবং অপেক্ষমাণ ফলো-আপ দেখুন।',
                  'Triage priority order queues, track 7-day order intake, and open owning workspaces.'
                )}
              </p>
            </div>

            <button
              type="button"
              disabled={refreshing}
              onClick={async () => {
                setRefreshing(true);
                try {
                  await onRefresh();
                } finally {
                  setRefreshing(false);
                }
              }}
              className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-md border border-[#7caf96] bg-[#163d33] px-3.5 text-xs font-semibold text-[#f4fbf5] transition-colors hover:bg-[#254d40] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-60"
            >
              <RefreshCw
                aria-hidden="true"
                className={`size-4 ${refreshing ? 'motion-safe:animate-spin' : ''}`}
              />
              <span>{t('রিফ্রেশ', 'Refresh')}</span>
            </button>
          </div>
        </div>
      </header>}

      {/* B. Priority Operations Center + C. Order Activity & D. Follow-ups */}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <section className={panel} aria-labelledby="dashboard-queues-title">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border px-4 py-3 sm:px-5">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 id="dashboard-queues-title" className="text-base font-bold text-ink">
                  {t('করণীয় অর্ডার', 'Priority operations')}
                </h3>
                <DashboardHelpBadge helpKey="priority_operations" locale={locale} />
              </div>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                {queues.length > 0
                  ? t(
                      `${formatLocaleNumber(queues.length, locale)}টি সারিতে মোট ${formatLocaleNumber(totalActionableOrders, locale)}টি অর্ডার অপেক্ষমাণ`,
                      `${formatLocaleNumber(totalActionableOrders, locale)} orders across ${formatLocaleNumber(queues.length, locale)} active queues`
                    )
                  : t('শুধু কাজ বাকি আছে এমন সারি', 'Only queues with work waiting')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpen({ kind: 'orders' })}
              className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-xs font-semibold text-ink hover:bg-surface ${focusRing}`}
            >
              <span>{t('সব অর্ডার', 'All orders')}</span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </button>
          </div>
          {queues.length > 0 ? (
            <WorkList rows={queues} locale={locale} onOpen={onOpen} />
          ) : (
            <p className="flex items-center gap-2.5 px-4 py-5 text-sm text-muted sm:px-5">
              {snapshot.orders ? (
                <CheckCircle2 className="size-5 shrink-0 text-success" aria-hidden="true" />
              ) : (
                <AlertCircle className="size-5 shrink-0 text-warning" aria-hidden="true" />
              )}
              <span>
                {snapshot.orders
                  ? t(
                      'দৃশ্যমান অর্ডারে কোনো কাজ অপেক্ষমাণ নেই।',
                      'No visible orders need action right now.'
                    )
                  : t('অর্ডারের তথ্য পাওয়া যায়নি।', 'Order information is unavailable.')}
              </span>
            </p>
          )}
        </section>

        <div className="grid min-w-0 gap-5">
          {snapshot.orders && (
            <OrderActivity orders={orders} today={today} locale={locale} onOpen={onOpen} />
          )}

          {followUpGroups.length > 0 && (
            <section className={panel} aria-labelledby="dashboard-followups-title">
              <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-5">
                <div className="flex items-center gap-2 min-w-0">
                  <ClipboardList className="size-4 shrink-0 text-muted" aria-hidden="true" />
                  <h3 id="dashboard-followups-title" className="text-base font-bold text-ink">
                    {t('অপেক্ষমাণ কার্যক্রম ও ফলো-আপ', 'Pending activities & follow-ups')}
                  </h3>
                  <DashboardHelpBadge helpKey="follow_ups_overview" locale={locale} />
                </div>
              </div>
              <div className="divide-y divide-border">
                {followUpGroups.map((group) => (
                  <div key={group.id} className="min-w-0">
                    <div className="flex items-center justify-between gap-2 bg-surface/60 px-4 py-2 sm:px-5">
                      <h4 className="text-xs font-bold tracking-wide text-muted">
                        {group.title}
                      </h4>
                      <DashboardHelpBadge helpKey={group.helpKey} locale={locale} />
                    </div>
                    <WorkList rows={group.rows} locale={locale} onOpen={onOpen} />
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>

      {/* E. Financial Overview & Business Insights (Role-Gated) */}
      {canOpenFinance && (
        <section
          className={`${panel} flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5`}
          aria-labelledby="dashboard-finance-title"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h3 id="dashboard-finance-title" className="text-sm font-bold text-ink">
                {t('ফাইন্যান্স ও বিশ্লেষণ', 'Finance')}
              </h3>
              <DashboardHelpBadge helpKey="finance_overview" locale={locale} />
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              {isSuperAdmin
                ? t(
                    'ডেলিভারি হওয়া অর্ডারের লাভ-ক্ষতি, মানি ম্যাপ ও হিসাবের শর্টকাট',
                    'Delivered-order P&L and cash flow shortcuts (estimates, not verified bank balances)'
                  )
                : t(
                    'অনুমোদিত বিজ্ঞাপন খরচ ও ক্যাম্পেইন পারফরম্যান্স (ROAS)',
                    'Authorized ad spend and campaign performance (ROAS)'
                  )}
            </p>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            {showPnl && (
              <div className="inline-flex min-w-0 items-center gap-1 rounded-md border border-border bg-surface pr-1.5">
                <button
                  type="button"
                  onClick={() => onOpen({ kind: 'finance', view: 'pnl' })}
                  className={`flex min-h-11 min-w-0 cursor-pointer items-center gap-2 rounded-l-md px-3 text-left text-xs font-semibold text-ink hover:bg-border/35 ${focusRing}`}
                >
                  <span>
                    {loss ? t('নিট লোকসান', 'Net loss') : t('নিট লাভ', 'Net profit')}{' '}
                    <b className="ml-1 font-mono tabular-nums">
                      {formatPoishaToBdt(Math.abs(net), locale)}
                    </b>
                  </span>
                  <ArrowUpRight className="size-4 shrink-0 text-muted" aria-hidden="true" />
                </button>
                <DashboardHelpBadge helpKey="net_profit_loss" locale={locale} />
              </div>
            )}

            {isSuperAdmin ? (
              <div className="inline-flex items-center gap-1 rounded-md border border-border bg-bg pr-1.5">
                <button
                  type="button"
                  onClick={() => onOpen({ kind: 'finance', view: 'money_map' })}
                  className={`flex min-h-11 cursor-pointer items-center gap-2 whitespace-nowrap rounded-l-md px-3 text-xs font-semibold text-ink hover:bg-surface ${focusRing}`}
                >
                  <span>{t('মানি ম্যাপ', 'Money Map')}</span>
                  <ArrowUpRight className="size-4 shrink-0 text-muted" aria-hidden="true" />
                </button>
                <DashboardHelpBadge helpKey="money_map" locale={locale} />
              </div>
            ) : (
              <div className="inline-flex items-center gap-1 rounded-md border border-border bg-bg pr-1.5">
                <button
                  type="button"
                  onClick={() => onOpen({ kind: 'finance', view: 'expenses' })}
                  className={`flex min-h-11 cursor-pointer items-center gap-2 whitespace-nowrap rounded-l-md px-3 text-xs font-semibold text-ink hover:bg-surface ${focusRing}`}
                >
                  <span>{t('খরচ ও ROAS', 'Expenses & ROAS')}</span>
                  <ArrowUpRight className="size-4 shrink-0 text-muted" aria-hidden="true" />
                </button>
                <DashboardHelpBadge helpKey="expenses_roas" locale={locale} />
              </div>
            )}
          </div>
        </section>
      )}
    </section>
  );
}