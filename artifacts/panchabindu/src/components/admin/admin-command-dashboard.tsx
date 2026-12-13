'use client';

import * as React from 'react';
import { ArrowRight, ArrowUpRight, CheckCircle2, ClipboardList, RefreshCw } from 'lucide-react';
import type { OrderQueueFilter } from '@/lib/admin/order-management';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { formatPoishaToBdt } from '@/lib/money';
import { DASHBOARD_TIME_ZONE, dashboardDayKey, shiftDashboardDay } from './dashboard-summary';

type Locale = 'bn' | 'en';
type Queue = Exclude<OrderQueueFilter, 'ALL' | 'MISSING_COURIER' | 'HIGH_RISK' | 'COMPLETED'>;

export type DashboardDestination =
  | { kind: 'orders'; date?: string }
  | { kind: 'queue'; queue: Queue }
  | { kind: 'catalog'; view: 'stock' | 'reviews' }
  | { kind: 'inbox' }
  | { kind: 'cart_recovery' }
  | { kind: 'vendor_approvals' }
  | { kind: 'vendor_payouts'; status: 'requested' | 'approved' }
  | { kind: 'finance'; view: 'pnl' | 'money_map' | 'expenses' };

interface DashboardSnapshot {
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
  stockAlertCount?: number;
  pendingReviewCount?: number;
  onRefresh: () => Promise<unknown>;
  onOpen: (target: DashboardDestination) => void;
}

const QUEUES = [
  ['SHIP_OVERDUE', 'পাঠাতে দেরি হচ্ছে', 'Overdue shipments', true],
  ['FIX_ADDRESS', 'ঠিকানা সংশোধন', 'Address corrections', true],
  ['VERIFY_BKASH_TRX', 'পেমেন্ট যাচাই', 'Payment verification', true],
  ['COLLECT_MANDATORY_ADVANCE', 'অগ্রিম আদায়', 'Advance required', true],
  ['PROCESS_PENDING_RETURN', 'রিটার্ন যাচাই', 'Return review', true],
  ['CALL_TO_CONFIRM', 'নিশ্চিতকরণ কল', 'Confirmation calls', false],
  ['READY_TO_PACK', 'প্যাকিং বাকি', 'Ready to pack', false],
  ['READY_TO_BOOK_COURIER', 'কুরিয়ার বুকিং', 'Book courier', false],
  ['HANDOVER_TO_COURIER', 'কুরিয়ারে হস্তান্তর', 'Courier handover', false],
  ['AWAITING_COD_REMITTANCE', 'সিওডি জমা বাকি', 'COD settlement', false],
] as const satisfies ReadonlyArray<readonly [Queue, string, string, boolean]>;

const focus = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-accent';
const panel = 'min-w-0 rounded-xl border border-border bg-bg';

interface WorkItem {
  label: string;
  count: number;
  context?: string;
  priority?: boolean;
  target: DashboardDestination;
}

function WorkList({ rows, locale, onOpen }: {
  rows: WorkItem[]; locale: Locale; onOpen: (target: DashboardDestination) => void;
}) {
  return (
    <ul className="divide-y divide-border">
      {rows.map(({ label, count, context, priority, target }) => (
        <li key={label}>
          <button type="button" onClick={() => onOpen(target)} className={`group flex min-h-12 w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left hover:bg-surface sm:px-5 ${focus}`}>
            {priority !== undefined && <span className={`size-2 shrink-0 rounded-full ${priority ? 'bg-danger' : 'bg-border'}`} aria-hidden="true" />}
            <span className="min-w-0 flex-1 text-sm font-semibold text-ink">
              {label}
              {priority && <span className="sr-only">{locale === 'bn' ? ' · অগ্রাধিকার' : ' · Priority'}</span>}
              {context && <span className="block text-xs leading-relaxed font-normal text-muted">{context}</span>}
            </span>
            <span className={`shrink-0 rounded-md px-2 py-1 font-mono text-sm font-semibold tabular-nums ${priority ? 'bg-danger/10 text-ink' : 'bg-surface text-ink'}`}>
              {formatLocaleNumber(count, locale)}
            </span>
            <ArrowUpRight className="size-4 shrink-0 text-muted group-hover:text-ink" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function OrderActivity({ orders, today, locale, onOpen }: {
  orders: NonNullable<DashboardSnapshot['orders']>; today: string; locale: Locale; onOpen: (target: DashboardDestination) => void;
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
  const max = Math.max(1, ...counts.values());
  const formatDay = new Intl.DateTimeFormat(bn ? 'bn-BD' : 'en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' });
  return (
    <section className={panel} aria-labelledby="dashboard-activity-title">
      <div className="px-4 pt-4 sm:px-5 sm:pt-5">
        <h3 id="dashboard-activity-title" className="text-base font-bold">{bn ? 'নতুন অর্ডার' : 'New orders'}</h3>
        <p className="mt-1 text-xs leading-relaxed text-muted">{bn ? 'গত ৭ দিন · ঢাকার সময়' : 'Last 7 days · Dhaka time'}</p>
      </div>
      <ol className="grid grid-cols-7 gap-1 px-3 py-3 sm:px-4">
        {days.map((date) => {
          const count = counts.get(date) ?? 0;
          const displayCount = formatLocaleNumber(count, locale);
          const active = date === today;
          const dayLabel = formatDay.format(new Date(`${date}T00:00:00Z`));
          const label = active ? (bn ? 'আজ' : 'Today') : dayLabel;
          return (
            <li key={date} className="min-w-0">
              <button type="button" aria-current={active ? 'date' : undefined} onClick={() => onOpen({ kind: 'orders', date })}
                className={`flex w-full cursor-pointer flex-col items-center gap-1.5 rounded-md px-0.5 py-2 hover:bg-surface ${focus}`}>
                <span className={`order-last text-center text-[0.6875rem] leading-tight ${active ? 'font-bold text-ink' : 'text-muted'}`}>{label}</span>
                <span className="max-w-full break-all font-mono text-xs font-semibold text-ink tabular-nums">
                  {displayCount}<span className="sr-only"> {bn ? 'টি অর্ডার' : count === 1 ? 'order' : 'orders'}</span>
                </span>
                <span aria-hidden="true" className="flex h-14 w-full max-w-10 items-end overflow-hidden rounded-sm bg-surface">
                  <span className={`w-full rounded-sm ${active ? 'bg-[#197457] dark:bg-[#79d0ac]' : 'bg-[#7da393] dark:bg-[#507a69]'}`} style={{ height: `${count / max * 100}%` }} />
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function AdminCommandDashboard({ locale, snapshot, loadedAt, isSuperAdmin, canOpenFinance, stockAlertCount, pendingReviewCount, onRefresh, onOpen }: AdminCommandDashboardProps) {
  const t = (bn: string, en: string) => locale === 'bn' ? bn : en;
  const [today, setToday] = React.useState(() => dashboardDayKey(new Date()));
  const [refreshing, setRefreshing] = React.useState(false);
  React.useEffect(() => {
    const update = () => setToday(dashboardDayKey(new Date()));
    const timer = window.setInterval(update, 30_000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);

  const orders = snapshot.orders ?? [];
  const counts = new Map<string, number>();
  for (const { nextBestAction } of orders) {
    if (nextBestAction) counts.set(nextBestAction, (counts.get(nextBestAction) ?? 0) + 1);
  }
  const queues: WorkItem[] = QUEUES.flatMap(([queue, bn, en, priority]) => {
    const count = counts.get(queue) ?? 0;
    return count > 0 ? [{ label: t(bn, en), count, priority, target: { kind: 'queue', queue } }] : [];
  });

  const followUps: WorkItem[] = [];
  const add = (count: number | undefined, label: string, context: string, target: DashboardDestination) => {
    if (typeof count === 'number' && count > 0) followUps.push({ count, label, context, target });
  };
  add(stockAlertCount, t('কম স্টক বা স্টক নেই', 'Low or out of stock'), t('প্রোডাক্ট স্টুডিও · ভ্যারিয়েন্ট', 'Product Studio · variants'), { kind: 'catalog', view: 'stock' });
  add(pendingReviewCount, t('অপেক্ষমাণ রিভিউ', 'Pending reviews'), t('প্রোডাক্ট স্টুডিও', 'Product Studio'), { kind: 'catalog', view: 'reviews' });
  add(snapshot.inquiries?.filter((item) => item.status === 'unread').length, t('অপঠিত গ্রাহক বার্তা', 'Unread customer inquiries'), t('গ্রাহক ইনবক্স', 'Customer Inbox'), { kind: 'inbox' });
  add(snapshot.phase6Overview?.abandonedCarts?.filter((cart) => !cart.isRecovered).length, t('ফেরানো হয়নি এমন কার্ট', 'Unrecovered carts'), t('সিআরএম · কার্ট রিকভারি', 'CRM · Cart Recovery'), { kind: 'cart_recovery' });
  if (isSuperAdmin) {
    const vendorApprovals = (snapshot.pendingVendorRequests?.length ?? 0) + (snapshot.pendingVendorKycDocs?.length ?? 0)
      + (snapshot.phase7Overview?.consignmentLots?.filter((lot) => lot.status === 'pending_qc').length ?? 0)
      + (snapshot.phase7Overview?.priceProposals?.filter((proposal) => proposal.status === 'pending_review').length ?? 0);
    add(vendorApprovals, t('ভেন্ডর অনুমোদন ও যাচাই', 'Vendor approvals and QC'), t('ভেন্ডরস · অনুমোদন', 'Vendors · Approvals'), { kind: 'vendor_approvals' });
    const payouts = snapshot.vendorEscrow?.payoutRequests;
    add(payouts?.filter((payout) => payout.status === 'requested').length, t('পেআউট অনুমোদন বাকি', 'Payouts awaiting approval'), t('ভেন্ডরস · পেআউট', 'Vendors · Payouts'), { kind: 'vendor_payouts', status: 'requested' });
    add(payouts?.filter((payout) => payout.status === 'approved').length, t('অনুমোদিত পেআউট বাকি', 'Approved payouts to settle'), t('ভেন্ডরস · পেআউট', 'Vendors · Payouts'), { kind: 'vendor_payouts', status: 'approved' });
  }

  const net = snapshot.moneyMapPnl?.autoNetProfitPoisha;
  const showPnl = isSuperAdmin && typeof net === 'number' && Number.isFinite(net);
  const loss = (net ?? 0) < 0 || Boolean(snapshot.moneyMapPnl?.isNetLoss);
  const dateLocale = locale === 'bn' ? 'bn-BD' : 'en-GB';
  const refreshedLabel = loadedAt && new Intl.DateTimeFormat(dateLocale, {
    timeZone: DASHBOARD_TIME_ZONE, hour: 'numeric', minute: '2-digit',
  }).format(loadedAt);
  const dateLabel = new Intl.DateTimeFormat(dateLocale, {
    timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).format(new Date(`${today}T00:00:00Z`));

  return (
    <section aria-label={t('ড্যাশবোর্ড', 'Dashboard')} className="space-y-5 text-ink">
      <div className="relative overflow-hidden rounded-xl border border-[#1d4639] bg-[#102f27] p-4 text-[#f4fbf5] sm:p-6">
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-2/3 opacity-30 [background:repeating-linear-gradient(135deg,transparent_0px,transparent_19px,#6cae90_20px,transparent_21px)] [mask-image:linear-gradient(to_left,black,transparent)]" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold leading-relaxed text-[#b0dcbe]">{dateLabel} <span className="whitespace-nowrap">· {t('ঢাকা', 'Dhaka')}</span></p>
            <h2 className="mt-1 font-display text-[2rem] leading-tight font-bold sm:text-[2.65rem]">{t('কার্যক্রমের সারাংশ', 'Operations desk')}</h2>
            <p className="mt-1 text-sm leading-relaxed text-[#c7e6d4]">{t('অপেক্ষমাণ কাজ দেখুন, তারপর সংশ্লিষ্ট মডিউলে এগিয়ে যান।', 'See what needs attention and jump straight to the right workspace.')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p role="status" className="text-xs leading-relaxed text-[#c7e6d4]">
              {refreshing ? t('আপডেট হচ্ছে…', 'Refreshing…') : refreshedLabel && <>{t('শেষ আপডেট', 'Updated')} <time dateTime={loadedAt?.toISOString()}>{refreshedLabel}</time></>}
            </p>
            <button type="button" disabled={refreshing} onClick={async () => {
              setRefreshing(true);
              try { await onRefresh(); } finally { setRefreshing(false); }
            }} className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-[#7caf96] px-3 text-xs font-semibold hover:bg-[#254d40] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-60">
              <RefreshCw aria-hidden="true" className={`size-4 ${refreshing ? 'motion-safe:animate-spin' : ''}`} />{t('রিফ্রেশ', 'Refresh')}
            </button>
          </div>
        </div>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className={panel} aria-labelledby="dashboard-queues-title">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-border px-4 py-3 sm:px-5">
            <div>
              <h3 id="dashboard-queues-title" className="text-base font-bold">{t('করণীয় অর্ডার', 'Orders needing attention')}</h3>
              <p className="mt-1 text-xs leading-relaxed text-muted">{t('শুধু কাজ বাকি আছে এমন সারি', 'Only queues with work waiting')}</p>
            </div>
            <button type="button" onClick={() => onOpen({ kind: 'orders' })} className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs font-semibold hover:bg-surface ${focus}`}>
              {t('সব অর্ডার', 'All orders')} <ArrowRight className="size-4" aria-hidden="true" />
            </button>
          </div>
          {queues.length ? <WorkList rows={queues} locale={locale} onOpen={onOpen} /> : (
            <p className="flex items-center gap-2 px-4 py-5 text-sm text-muted sm:px-5">
              {snapshot.orders && <CheckCircle2 className="size-5 shrink-0 text-success" aria-hidden="true" />}
              {snapshot.orders ? t('দৃশ্যমান অর্ডারে কোনো কাজ অপেক্ষমাণ নেই।', 'No visible orders need action right now.') : t('অর্ডারের তথ্য পাওয়া যায়নি।', 'Order information is unavailable.')}
            </p>
          )}
        </section>

        <div className="grid min-w-0 gap-5">
          {snapshot.orders && <OrderActivity orders={orders} today={today} locale={locale} onOpen={onOpen} />}
          {followUps.length > 0 && (
            <section className={panel} aria-labelledby="dashboard-followups-title">
              <div className="border-b border-border px-4 py-3 sm:px-5">
                <h3 id="dashboard-followups-title" className="flex items-center gap-2 text-base font-bold">
                  <ClipboardList className="size-4 shrink-0 text-muted" aria-hidden="true" />{t('অন্য অপেক্ষমাণ কাজ', 'Other work waiting')}
                </h3>
              </div>
              <WorkList rows={followUps} locale={locale} onOpen={onOpen} />
            </section>
          )}
        </div>
      </div>

      {canOpenFinance && (
        <section className={`${panel} flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5`} aria-labelledby="dashboard-finance-title">
          <div className="min-w-0">
            <h3 id="dashboard-finance-title" className="text-sm font-bold">{t('ফাইন্যান্স', 'Finance')}</h3>
            <p className="mt-1 text-xs leading-relaxed text-muted">{isSuperAdmin ? t('লাভ-ক্ষতি, নগদ ও হিসাবের বিস্তারিত', 'Profit and loss, cash and account details') : t('বিজ্ঞাপন খরচ ও তার ফলাফল', 'Ad spend and campaign performance')}</p>
          </div>
          <div className="flex min-w-0 flex-wrap gap-2">
            {showPnl && (
              <button type="button" onClick={() => onOpen({ kind: 'finance', view: 'pnl' })} className={`flex min-h-11 min-w-0 cursor-pointer items-center gap-2 rounded-md bg-surface px-3 text-left text-xs font-semibold hover:bg-border/40 ${focus}`}>
                <span>{loss ? t('নিট লোকসান', 'Net loss') : t('নিট লাভ', 'Net profit')} <b className="ml-1 font-mono tabular-nums">{formatPoishaToBdt(Math.abs(net), locale)}</b></span>
                <ArrowUpRight className="size-4 shrink-0" aria-hidden="true" />
              </button>
            )}
            <button type="button" onClick={() => onOpen({ kind: 'finance', view: isSuperAdmin ? 'money_map' : 'expenses' })} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-border px-3 text-xs font-semibold hover:bg-surface ${focus}`}>
              {isSuperAdmin ? t('মানি ম্যাপ', 'Money Map') : t('খরচ ও ROAS', 'Expenses & ROAS')} <ArrowUpRight className="size-4 shrink-0" aria-hidden="true" />
            </button>
          </div>
        </section>
      )}
    </section>
  );
}