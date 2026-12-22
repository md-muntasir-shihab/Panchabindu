import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  RefreshCw,
  Scale,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  DashboardCommandOverview,
  type LowStockQuickItem,
} from './dashboard-command-overview';
import type {
  ExecutiveAlert,
  ExecutiveAlertCode,
  ExecutiveAuditEvent,
  ExecutiveFindingStatus,
  ExecutiveModule,
  ExecutiveRange,
  ExecutiveResponse,
} from '../../../../../lib/executive-contract';
import { adminFetch } from '@/lib/admin/admin-fetch';
import { formatPoishaToBdt } from '@/lib/money';
import type { DashboardDestination, DashboardSnapshot } from './admin-command-dashboard';
import { alertCopy, checks, layers, ranges, states, type Copy } from './executive-copy';

const severity = {
  critical: ['জরুরি', 'Critical'],
  high: ['উচ্চ', 'High'],
  medium: ['মাঝারি', 'Medium'],
  low: ['কম', 'Low'],
} as const;

const actions = {
  capture: ['হিসাবের স্ন্যাপশট', 'Captured reconciliation'],
  acknowledge: ['স্বীকার করা হয়েছে', 'Acknowledged'],
  assign: ['দায়িত্ব দেওয়া হয়েছে', 'Assigned'],
  resolve: ['পর্যালোচনা বন্ধ হয়েছে', 'Review closed'],
} as const;

const panel = 'min-w-0 rounded-2xl border border-border bg-surface p-4 shadow-[var(--shadow-xs)] sm:p-5';
const control =
  'inline-flex min-h-10 min-w-0 max-w-full items-center gap-2 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:bg-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer';
const small = 'text-xs leading-relaxed text-muted';

const severityTone = {
  critical:
    'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200',
  high: 'border-orange-300 bg-orange-50 text-orange-800 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-200',
  medium:
    'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200',
  low: 'border-border bg-bg text-muted',
} as const;

const findingTone: Record<ExecutiveFindingStatus, string> = {
  matched:
    'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200',
  unmatched:
    'border-orange-300 bg-orange-50 text-orange-800 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-200',
  missing_ledger:
    'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200',
  duplicate:
    'border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-900 dark:bg-violet-950/40 dark:text-violet-200',
  amount_mismatch:
    'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200',
  unsettled:
    'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200',
  unverified: 'border-border bg-bg text-muted',
  unbalanced:
    'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200',
};

export interface ExecutiveDashboardProps {
  locale: 'bn' | 'en';
  userId: string;
  requiresTotp: boolean;
  onOpen: (target: DashboardDestination) => void;
  onRefreshWorkspace?: () => Promise<unknown>;
  opsSnapshot?: DashboardSnapshot;
  pendingReviewCount?: number;
  draftProductCount?: number;
  lowStockItems?: LowStockQuickItem[];
  initialExpandSection?: 'reconciliation' | 'alerts' | null;
  children?: React.ReactNode;
}

export default function ExecutiveDashboard({
  locale,
  userId,
  requiresTotp,
  onOpen,
  onRefreshWorkspace,
  opsSnapshot,
  pendingReviewCount,
  draftProductCount,
  lowStockItems,
  initialExpandSection = null,
}: ExecutiveDashboardProps) {
  const t = (bn: string, en: string) => (locale === 'bn' ? bn : en);
  const label = (copy: Copy) => t(...copy);
  const lang = locale === 'bn' ? 'bn-BD' : 'en-BD';
  const unavailable = t('তথ্য নেই', 'Unavailable');
  const number = (v: number | null) => (v === null ? unavailable : v.toLocaleString(lang));
  const bdt = (v: number | null) => (v === null ? unavailable : formatPoishaToBdt(v, locale));
  const timestamp = (v: string) =>
    new Date(v).toLocaleString(lang, {
      timeZone: 'Asia/Dhaka',
      dateStyle: 'medium',
      timeStyle: 'short',
    });

  const [range, setRange] = React.useState<ExecutiveRange>('7');
  const [start, setStart] = React.useState('');
  const [end, setEnd] = React.useState('');
  const [custom, setCustom] = React.useState<{ start: string; end: string }>();
  const [filter, setFilter] = React.useState<ExecutiveFindingStatus | ''>('');
  const [page, setPage] = React.useState(1);
  const [posting, setPosting] = React.useState(false);
  const [feedback, setFeedback] = React.useState<
    'saved' | 'conflict' | 'failed' | 'denied' | 'limited'
  >();

  // Inline expandable detail drawers (no separate sub-tabs!)
  const [reconciliationOpen, setReconciliationOpen] = React.useState(
    initialExpandSection === 'reconciliation'
  );
  const [alertsOpen, setAlertsOpen] = React.useState(initialExpandSection === 'alerts');
  const [focusedAlertCode, setFocusedAlertCode] = React.useState<ExecutiveAlertCode | null>(null);

  const reconciliationRef = React.useRef<HTMLElement | null>(null);
  const alertsRef = React.useRef<HTMLElement | null>(null);

  React.useEffect(() => {
    if (initialExpandSection === 'reconciliation') setReconciliationOpen(true);
    if (initialExpandSection === 'alerts') setAlertsOpen(true);
  }, [initialExpandSection]);

  const scrollToElement = (el: HTMLElement | null) => {
    if (!el) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth', block: 'nearest' });
  };

  React.useEffect(() => {
    if (!alertsOpen || !focusedAlertCode) return;
    const timer = window.setTimeout(() => {
      const target = document.querySelector<HTMLElement>(
        `[data-dashboard-alert="${focusedAlertCode}"]`
      );
      if (target) {
        scrollToElement(target);
        target.classList.remove('admin-entity-highlight');
        void target.offsetWidth;
        target.classList.add('admin-entity-highlight');
        window.setTimeout(() => {
          target.classList.remove('admin-entity-highlight');
        }, 1850);
      } else {
        scrollToElement(alertsRef.current);
      }
      setFocusedAlertCode(null);
    }, 60);
    return () => window.clearTimeout(timer);
  }, [alertsOpen, focusedAlertCode]);

  const queryClient = useQueryClient();
  const baseKey = ['executive-intelligence', userId];
  const query = useQuery({
    queryKey: [...baseKey, range, range === 'custom' ? custom : null, filter, page],
    enabled: range !== 'custom' || !!custom,
    staleTime: 60_000,
    gcTime: 0,
    refetchInterval: 120_000,
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: async ({ signal }): Promise<ExecutiveResponse> => {
      const args = new URLSearchParams({ range, page: String(page) });
      if (filter) args.set('status', filter);
      if (range === 'custom' && custom) {
        args.set('start', custom.start);
        args.set('end', custom.end);
      }
      const response = await adminFetch(`/api/admin/executive?${args}`, {
        signal,
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(String(response.status));
      return response.json();
    },
  });

  const data = query.error?.message === '403' ? undefined : query.data;
  const period = data?.period;
  const previous = data?.previous;

  const updateRange = (value: ExecutiveRange) => {
    setRange(value);
    setCustom(undefined);
    setPage(1);
  };

  const openReconciliationInline = (nextFilter?: ExecutiveFindingStatus) => {
    if (nextFilter) {
      setFilter(nextFilter);
      setPage(1);
    }
    setReconciliationOpen(true);
    window.setTimeout(() => scrollToElement(reconciliationRef.current), 60);
  };

  const openAlertInline = (code: ExecutiveAlertCode) => {
    setAlertsOpen(true);
    setFocusedAlertCode(code);
  };

  const openModule = (key: ExecutiveModule, date?: string) => {
    if (key === 'reconciliation') {
      openReconciliationInline();
      return;
    }
    if (key === 'orders') onOpen({ kind: 'orders', date, period: !date ? period?.dates : undefined });
    else if (key === 'finance') onOpen({ kind: 'finance', view: 'pnl' });
    else if (key === 'stock') onOpen({ kind: 'catalog', view: 'stock' });
    else if (key === 'payouts') onOpen({ kind: 'vendor_payouts', status: 'requested' });
    else if (key === 'payments') onOpen({ kind: 'queue', queue: 'VERIFY_BKASH_TRX' });
    else onOpen({ kind: 'executive_module', module: key });
  };

  const openAlertModule = (alert: ExecutiveAlert) => {
    if (alert.code === 'stock_out' || alert.code === 'stock_low') {
      // If there's a single exact low/out-of-stock variant matching this alert, jump straight to it!
      const matchingItems = (lowStockItems ?? []).filter((item) =>
        alert.code === 'stock_out' ? item.stockAvailable <= 0 : item.stockAvailable > 0
      );
      if (matchingItems.length === 1) {
        onOpen({
          kind: 'product_record',
          productId: matchingItems[0].productId,
          variantId: matchingItems[0].variantId,
        });
        return;
      }
      onOpen({ kind: 'catalog', view: alert.code === 'stock_out' ? 'out_of_stock' : 'low_stock' });
      return;
    }
    if (alert.code === 'reconciliation_gap') {
      openReconciliationInline();
      return;
    }
    if (alert.code === 'payout_backlog') {
      onOpen({ kind: 'vendor_payouts', status: 'requested' });
      return;
    }
    if (alert.code === 'payment_pending') {
      onOpen({ kind: 'queue', queue: 'VERIFY_BKASH_TRX' });
      return;
    }
    openModule(alert.module);
  };

  const link = (text: string, navigate: () => void) => (
    <button className={control} type="button" onClick={navigate}>
      {text}
      <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
    </button>
  );

  const post = async (body: Record<string, string>) => {
    setPosting(true);
    setFeedback(undefined);
    try {
      const response = await adminFetch('/api/admin/executive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      setFeedback(
        response.ok
          ? 'saved'
          : response.status === 409
          ? 'conflict'
          : response.status === 403
          ? 'denied'
          : response.status === 429
          ? 'limited'
          : 'failed'
      );
      if (response.ok || response.status === 409) {
        await queryClient.invalidateQueries({ queryKey: baseKey });
      }
      return response.ok;
    } catch {
      setFeedback('failed');
      return false;
    } finally {
      setPosting(false);
    }
  };

  const evidence = (v: number | null, unit: ExecutiveAlert['unit']) =>
    unit === 'poisha'
      ? bdt(v)
      : unit === 'bp' && v !== null
      ? (v / 10_000).toLocaleString(lang, { style: 'percent', maximumFractionDigits: 2 })
      : number(v);

  const renderAuditHistory = (events: ExecutiveAuditEvent[]) =>
    events.length ? (
      <ol className="mt-2 divide-y divide-border">
        {events.map((e) => (
          <li key={e.id} className="space-y-1 py-2.5 text-xs [overflow-wrap:anywhere]">
            <p className="font-semibold text-ink">
              {label(actions[e.action])}
              {e.target in alertCopy
                ? ` · ${label(alertCopy[e.target as keyof typeof alertCopy].title)}`
                : ''}
            </p>
            <p className="text-muted">
              {e.actor} · <time dateTime={e.at}>{timestamp(e.at)}</time>
              {e.assignee && ` · ${e.assignee}`}
            </p>
            {e.note && <p className="text-ink">{e.note}</p>}
            {e.evidenceRef && (
              <p className="text-muted">
                {t('প্রমাণের রেফারেন্স', 'Evidence reference')}: {e.evidenceRef}
              </p>
            )}
            {e.counts && (
              <p className="text-muted">
                {Object.entries(e.counts)
                  .map(([status, count]) => `${label(states[status as ExecutiveFindingStatus])}: ${number(count)}`)
                  .join(' · ')}
              </p>
            )}
          </li>
        ))}
      </ol>
    ) : (
      <p className={`${small} mt-2`}>{t('এখনও কোনো ইতিহাস নেই।', 'No audit events yet.')}</p>
    );

  // Inline Expandable Reconciliation Detail Panel (matches dc-panel design)
  const reconciliationDetailSlot = data ? (
    <section
      ref={reconciliationRef}
      aria-label={t('আর্থিক হিসাব মিল বিস্তারিত', 'Financial reconciliation details')}
      className="dc-panel dc-expand-panel space-y-4"
    >
      <div className="dc-panel-heading">
        <h3>
          <Scale size={16} aria-hidden />
          {t('আর্থিক হিসাব মিল — রেকর্ডভিত্তিক পরীক্ষা ও অডিট', 'Financial reconciliation — record checks & audit')}
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <button
            className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0c3527] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-900 disabled:opacity-50"
            type="button"
            disabled={posting}
            onClick={() => void post({ action: 'capture' })}
          >
            <ClipboardList className="size-3.5" aria-hidden="true" />
            {t('স্ন্যাপশট সংরক্ষণ', 'Capture snapshot')}
          </button>
          <button
            type="button"
            className="dc-link"
            onClick={() => setReconciliationOpen(false)}
            aria-label={t('বিস্তারিত বন্ধ করুন', 'Collapse reconciliation details')}
          >
            <X size={14} aria-hidden />
            {t('বন্ধ', 'Close')}
          </button>
        </div>
      </div>
      <p className={small}>
        {t(
          'অভ্যন্তরীণ রেকর্ডের তুলনা। এটি ব্যাংক বা এমএফএস সেটেলমেন্টের প্রমাণ নয় এবং কোনো রেকর্ড স্বয়ংক্রিয়ভাবে সংশোধন করে না।',
          'Compares internal records. This is not bank or MFS settlement proof and never repairs records automatically.'
        )}
      </p>

      {/* Filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-y border-border py-3">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            aria-pressed={filter === ''}
            onClick={() => {
              setFilter('');
              setPage(1);
            }}
            className={`inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
              filter === ''
                ? 'border-[#0c3527] bg-[#0c3527] text-white'
                : 'border-border bg-surface text-muted hover:text-ink'
            }`}
          >
            {t('সব অবস্থা', 'All statuses')}
            <span className="font-mono tabular-nums">{number(data.reconciliation.total)}</span>
          </button>
          {Object.entries(data.reconciliation.counts).map(([key, count]) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => {
                setFilter(key as ExecutiveFindingStatus);
                setPage(1);
              }}
              className={`inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                filter === key
                  ? findingTone[key as ExecutiveFindingStatus]
                  : 'border-border bg-surface text-muted hover:text-ink'
              }`}
            >
              {label(states[key as ExecutiveFindingStatus])}
              <span className="font-mono tabular-nums">{number(count)}</span>
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-xs font-semibold text-muted">
          <span className="shrink-0">{t('ফিল্টার', 'Status')}</span>
          <select
            className={control}
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value as typeof filter);
              setPage(1);
            }}
          >
            <option value="">{t('সব অবস্থা', 'All statuses')}</option>
            {Object.entries(states).map(([key, value]) => (
              <option key={key} value={key}>
                {label(value)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Findings List */}
      {!data.reconciliation.findings.length ? (
        <div className="rounded-xl border border-dashed border-border bg-surface p-5 text-center">
          <CheckCircle2 className="mx-auto size-5 text-emerald-700" aria-hidden="true" />
          <p className="mt-2 text-xs font-semibold text-ink">
            {t('এই ফিল্টারে কোনো রেকর্ড নেই।', 'No findings on this page for the selected filter.')}
          </p>
          <p className={small}>
            {t('অন্য অবস্থা বেছে দেখুন অথবা বর্তমান সময়সীমা বদলান।', 'Try another status or change the reporting period.')}
          </p>
        </div>
      ) : (
        <ul className="grid gap-2">
          {data.reconciliation.findings.map((f) => (
            <li
              key={f.id}
              className="grid min-w-0 gap-3 rounded-xl border border-border bg-surface p-3 sm:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]"
            >
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-xs font-bold text-ink">{label(checks[f.check])}</h4>
                  <span
                    className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${findingTone[f.status]}`}
                  >
                    {label(states[f.status])}
                  </span>
                </div>
                <p className="mt-1 font-mono text-[11px] text-muted">
                  {f.record} · {label(layers[f.layer])}
                </p>
              </div>
              <div className="min-w-0 rounded-lg border border-border bg-bg p-2.5 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <p className="text-muted">
                    {t('প্রত্যাশিত', 'Expected')}
                    <strong className="mt-0.5 block break-words font-mono tabular-nums text-ink">
                      {bdt(f.expectedPoisha)}
                    </strong>
                  </p>
                  <p className="text-muted">
                    {t('নথিভুক্ত', 'Observed')}
                    <strong className="mt-0.5 block break-words font-mono tabular-nums text-ink">
                      {bdt(f.observedPoisha)}
                    </strong>
                  </p>
                </div>
                {f.expectedPoisha !== null &&
                  f.observedPoisha !== null &&
                  Number.isSafeInteger(f.observedPoisha - f.expectedPoisha) && (
                    <p className="mt-2 border-t border-border pt-1.5 font-mono font-semibold tabular-nums">
                      {t('পার্থক্য', 'Difference')}: {bdt(f.observedPoisha - f.expectedPoisha)}
                    </p>
                  )}
                <div className="mt-2 flex flex-wrap gap-2">
                  {f.orderNo
                    ? link(t('অর্ডার দেখুন', 'Open order'), () =>
                        onOpen({
                          kind: 'order_record',
                          orderNo: f.orderNo!,
                          focusTab:
                            f.check === 'payment' || f.check === 'payment_journal'
                              ? 'payment'
                              : f.check === 'cod' || f.check === 'remittance_journal'
                              ? 'courier'
                              : 'top',
                        })
                      )
                    : f.check === 'payout' || f.check === 'payout_journal'
                    ? link(t('পেআউট দেখুন', 'Open payouts'), () =>
                        onOpen({ kind: 'vendor_payouts', status: 'requested' })
                      )
                    : null}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Pagination */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <p className={small}>
          {t('পৃষ্ঠা', 'Page')} {number(page)} · {t('প্রতি পৃষ্ঠায় ২৫টি', '25 findings per page')} ·{' '}
          {t('মোট', 'Total')}: <strong className="font-mono tabular-nums text-ink">{number(data.reconciliation.total)}</strong>
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            className={control}
            disabled={page === 1}
            onClick={() => setPage((p) => p - 1)}
            type="button"
          >
            {t('আগের পৃষ্ঠা', 'Previous')}
          </button>
          <button
            className={control}
            disabled={page * 25 >= data.reconciliation.total}
            onClick={() => setPage((p) => p + 1)}
            type="button"
          >
            {t('পরের পৃষ্ঠা', 'Next')}
          </button>
        </div>
      </div>

      {/* Collapsible Trial Balance & Snapshot Audit History */}
      <div className="grid gap-2 md:grid-cols-2">
        {data.reconciliation.accounts.length > 0 && (
          <details className="rounded-xl border border-border bg-surface p-3">
            <summary className="cursor-pointer text-xs font-semibold text-ink">
              {t('অ্যাকাউন্টভিত্তিক ট্রায়াল ব্যালেন্স', 'Trial balance by account')} (
              {number(data.reconciliation.accounts.length)})
            </summary>
            <ul className="mt-2 divide-y divide-border">
              {data.reconciliation.accounts.map((a) => (
                <li
                  key={a.code}
                  className="flex flex-wrap justify-between gap-2 py-2 text-xs tabular-nums"
                >
                  <span>
                    <strong className="font-mono">{a.code}</strong> · {t(a.nameBn, a.nameEn)}
                  </span>
                  <span className="font-mono text-muted">
                    {t('ডেবিট', 'Dr')}: {bdt(a.debitPoisha)} · {t('ক্রেডিট', 'Cr')}:{' '}
                    {bdt(a.creditPoisha)} · {t('স্থিতি', 'Bal')}: {bdt(a.balancePoisha)}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
        <details className="rounded-xl border border-border bg-surface p-3">
          <summary className="cursor-pointer text-xs font-semibold text-ink">
            {t('হিসাব মিলের স্ন্যাপশট ইতিহাস', 'Reconciliation snapshot history')}
          </summary>
          {renderAuditHistory(data.history.filter((e) => e.action === 'capture'))}
        </details>
      </div>
    </section>
  ) : null;

  // Inline Expandable Alerts Detail Panel (matches dc-panel design)
  const alertsDetailSlot = data ? (
    <section
      ref={alertsRef}
      aria-label={t('প্রমাণভিত্তিক সতর্কতা পর্যালোচনা', 'Evidence-based alert review')}
      className="dc-panel dc-expand-panel space-y-4"
    >
      <div className="dc-panel-heading">
        <h3>
          <ShieldAlert size={16} aria-hidden />
          {t('সতর্কতা পর্যালোচনা ও দায়িত্ব বণ্টন', 'Alert review, ownership & audit')}
        </h3>
        <button
          type="button"
          className="dc-link"
          onClick={() => setAlertsOpen(false)}
          aria-label={t('সতর্কতা বিস্তারিত বন্ধ করুন', 'Collapse alert review')}
        >
          <X size={14} aria-hidden />
          {t('বন্ধ', 'Close')}
        </button>
      </div>

      <p className={small}>
        {t(
          'সতর্কতাগুলো পর্যালোচনার জন্য। এগুলো স্বয়ংক্রিয়ভাবে পেমেন্ট বা ব্যবসায়িক রেকর্ড বদলায় না।',
          'Alerts are for review only. They do not initiate payments or change business records.'
        )}
      </p>

      {data.alertCoverageGaps.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
          <p className="font-semibold">
            {t('কিছু সতর্কতার জন্য পর্যাপ্ত তথ্য নেই', 'Some checks have insufficient evidence')}
          </p>
          <p className="mt-1 leading-relaxed">
            {data.alertCoverageGaps.map((code) => label(alertCopy[code].title)).join(' · ')} ·{' '}
            {t(
              'এগুলোকে নিরাপদ বা সমাধান হয়েছে ধরে নেওয়া যাবে না।',
              'Do not treat these checks as clear or resolved.'
            )}
          </p>
        </div>
      )}

      {!data.alerts.length ? (
        <div className="rounded-xl border border-dashed border-border bg-surface p-5 text-center">
          <CheckCircle2 className="mx-auto size-5 text-emerald-700" aria-hidden="true" />
          <p className="mt-2 text-xs font-semibold text-ink">
            {t('সক্রিয় সতর্কতা নেই।', 'No active alerts.')}
          </p>
          <p className={small}>
            {t(
              'পর্যাপ্ত প্রমাণ পাওয়া চেকগুলোতে এখন কোনো সতর্কতা নেই।',
              'No alerts were triggered among checks with enough evidence.'
            )}
          </p>
        </div>
      ) : (
        <div className="grid gap-3 xl:grid-cols-2">
          {data.alerts.map((a) => {
            const review = data.openReviews.find((e) => e.target === a.code);
            return (
              <article
                key={a.code}
                data-dashboard-alert={a.code}
                className={`min-w-0 space-y-2.5 rounded-xl border border-l-4 bg-surface p-3.5 ${severityTone[a.severity]}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <span className="font-mono text-[10px] font-bold uppercase tracking-[.12em]">
                      {label(severity[a.severity])}
                    </span>
                    <h4 className="mt-0.5 text-sm font-semibold text-ink">
                      {label(alertCopy[a.code].title)}
                    </h4>
                  </div>
                  <time className="font-mono text-[10px] text-muted" dateTime={data.generatedAt}>
                    {timestamp(data.generatedAt)}
                  </time>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {[
                    [t('পর্যবেক্ষণ', 'Observed'), evidence(a.actual, a.unit)],
                    ...(a.baseline !== null
                      ? [[t('বেসলাইন / সীমা', 'Baseline / threshold'), evidence(a.baseline, a.unit)]]
                      : []),
                  ].map(([title, value]) => (
                    <div key={title} className="rounded-lg border border-border bg-bg p-2">
                      <p className="text-[10px] text-muted">{title}</p>
                      <p className="mt-0.5 break-words font-mono text-xs font-bold tabular-nums text-ink">
                        {value}
                      </p>
                    </div>
                  ))}
                </div>

                <p className="text-xs leading-relaxed text-muted">{label(alertCopy[a.code].next)}</p>

                {review && (
                  <p className="rounded-lg border border-border bg-bg px-2.5 py-1.5 text-[11px] text-muted">
                    {label(actions[review.action])}
                    {review.assignee && ` · ${review.assignee}`}
                  </p>
                )}

                <div className="flex flex-wrap gap-2">
                  {link(t('সরাসরি খুলুন', 'Open exact target'), () => openAlertModule(a))}
                  <button
                    className={`${control} bg-bg`}
                    disabled={posting || review?.action === 'acknowledge'}
                    type="button"
                    onClick={() => void post({ action: 'acknowledge', code: a.code })}
                  >
                    {review?.action === 'acknowledge'
                      ? t('স্বীকৃত', 'Acknowledged')
                      : t('স্বীকার করুন', 'Acknowledge')}
                  </button>
                </div>

                <form
                  className="flex flex-wrap items-end gap-2 border-t border-border pt-2.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const owner = new FormData(e.currentTarget).get('assignee');
                    if (typeof owner === 'string') {
                      void post({ action: 'assign', code: a.code, assignee: owner });
                    }
                  }}
                >
                  <label className="grid min-w-0 flex-1 gap-1 text-[11px] font-semibold text-ink">
                    {t('দায়িত্বপ্রাপ্ত', 'Assign to')}
                    <select name="assignee" className={`${control} w-full bg-bg`} required defaultValue="">
                      <option value="">{t('অ্যাডমিন নির্বাচন করুন', 'Select an admin')}</option>
                      {data.alertOwners.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button className={`${control} bg-bg`} disabled={posting} type="submit">
                    {t('দায়িত্ব দিন', 'Assign')}
                  </button>
                </form>
              </article>
            );
          })}
        </div>
      )}

      {/* Close with Evidence forms for cleared open reviews */}
      {data.openReviews
        .filter(
          (e) =>
            !data.alerts.some((a) => a.code === e.target) &&
            !data.alertCoverageGaps.some((code) => code === e.target) &&
            e.target in alertCopy
        )
        .map((e) => (
          <form
            key={e.id}
            className="space-y-3 rounded-xl border border-border bg-surface p-3.5"
            onSubmit={async (event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const values = new FormData(form);
              if (
                await post({
                  action: 'resolve',
                  code: e.target,
                  note: String(values.get('note')),
                  evidenceRef: String(values.get('evidence')),
                  ...(requiresTotp ? { totpCode: String(values.get('totp')) } : {}),
                })
              ) {
                form.reset();
              }
            }}
          >
            <div className="flex items-start gap-2.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sky-700/10 text-sky-800 dark:text-sky-300">
                <CheckCircle2 className="size-4" aria-hidden="true" />
              </span>
              <div>
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[.14em] text-muted">
                  {t('প্রমাণসহ বন্ধ করুন', 'Close with evidence')}
                </p>
                <h4 className="text-sm font-semibold text-ink">
                  {label(alertCopy[e.target as keyof typeof alertCopy].title)}
                </h4>
              </div>
            </div>
            <p className={small}>
              {t(
                'বর্তমান গণনায় শর্তটি আর সক্রিয় নেই। যাচাই করা প্রমাণের রেফারেন্স দিন।',
                'The condition is no longer detected. Enter the reference to the evidence you verified.'
              )}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid min-w-0 gap-1 text-xs font-semibold">
                {t('প্রমাণের রেফারেন্স', 'Evidence reference')}
                <input
                  className={`${control} w-full bg-bg`}
                  name="evidence"
                  required
                  minLength={3}
                  maxLength={80}
                />
              </label>
              <label className="grid min-w-0 gap-1 text-xs font-semibold">
                {t('পর্যালোচনার কারণ', 'Review note')}
                <textarea
                  className={`${control} min-h-20 w-full bg-bg`}
                  name="note"
                  required
                  minLength={12}
                  maxLength={240}
                />
              </label>
            </div>
            {requiresTotp && (
              <label className="grid max-w-xs gap-1 text-xs font-semibold">
                {t('অথেন্টিকেটর কোড', 'Authenticator code')}
                <input
                  className={`${control} w-full bg-bg`}
                  name="totp"
                  required
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                />
              </label>
            )}
            <button
              className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-[#0c3527] px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-900 disabled:opacity-50"
              disabled={posting}
              type="submit"
            >
              {t('পর্যালোচনা বন্ধ করুন', 'Close review')}
            </button>
          </form>
        ))}

      <details className="rounded-xl border border-border bg-surface p-3">
        <summary className="cursor-pointer text-xs font-semibold text-ink">
          {t('সতর্কতা পর্যালোচনার ইতিহাস', 'Alert review history')}
        </summary>
        {renderAuditHistory(data.history.filter((e) => e.action !== 'capture'))}
      </details>
    </section>
  ) : null;

  return (
    <section
      aria-label={t('ড্যাশবোর্ড', 'Dashboard')}
      className="unified-dashboard max-md:[&_button]:min-h-11 max-md:[&_summary]:min-h-11 min-w-0 space-y-4 text-ink"
    >
      {/* Unified Single Dashboard Header */}
      <header className="relative overflow-hidden rounded-2xl border border-emerald-800 bg-[#0c3527] p-5 text-[#f1fff5] sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-[.22em] text-[#b0e2c5]">
              Panchabindu · {t('এশিয়া/ঢাকা', 'Asia/Dhaka')}
            </p>
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              {t('ড্যাশবোর্ড', 'Dashboard')}
            </h2>
            <p className="mt-1 text-sm text-[#bfe4ce]">
              {t(
                'ব্যবসা, দৈনিক ব্রিফিং, হিসাব মিল, সতর্কতা ও করণীয় কার্যক্রম — এক প্যানেলেই।',
                'Business KPIs, daily briefing, reconciliation, alerts, and operations — unified in one command center.'
              )}
            </p>
          </div>
          <button
            type="button"
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-[#5d9776] bg-[#216841] px-4 py-2 text-sm font-semibold text-white hover:bg-[#2a7b4f] disabled:opacity-50"
            disabled={query.isFetching || (range === 'custom' && !custom)}
            onClick={() => {
              void query.refetch();
              void onRefreshWorkspace?.();
            }}
          >
            <RefreshCw
              aria-hidden="true"
              className={`size-4 ${query.isFetching ? 'motion-safe:animate-spin' : ''}`}
            />
            {t('রিফ্রেশ', 'Refresh')}
          </button>
        </div>
        <p className="mt-3 text-[11px] text-[#bfe4ce]" role="status">
          {data ? (
            <>
              {t('শেষ সফল আপডেট', 'Last successful refresh')}:{' '}
              <time dateTime={data.generatedAt}>{timestamp(data.generatedAt)}</time>
            </>
          ) : query.isFetching ? (
            t('প্রতিবেদন লোড হচ্ছে…', 'Loading report…')
          ) : null}
        </p>
      </header>

      {/* Reporting Window Controls */}
      <section
        aria-label={t('ড্যাশবোর্ড রিপোর্ট নিয়ন্ত্রণ', 'Dashboard reporting controls')}
        className={`${panel} flex flex-wrap items-center justify-between gap-4`}
      >
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700/10 text-success-ink">
            <CalendarDays className="size-5" aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm font-semibold text-ink">{t('সময়সীমা ও তুলনা', 'Reporting window')}</p>
            <p className="mt-0.5 text-xs text-muted">
              {period && previous ? (
                <>
                  <bdi>
                    {period.dates.start} → {period.dates.end}
                  </bdi>{' '}
                  · {t('আগের সময়', 'Previous')}:{' '}
                  <bdi>
                    {previous.dates.start} → {previous.dates.end}
                  </bdi>
                </>
              ) : (
                t('রিপোর্টের সময়সীমা নির্বাচন করুন।', 'Choose a reporting window.')
              )}
            </p>
          </div>
        </div>
        <div className="flex min-w-0 flex-wrap items-end gap-3">
          <div
            role="group"
            aria-label={t('দ্রুত সময়সীমা', 'Quick date ranges')}
            className="flex flex-wrap gap-1 rounded-xl border border-border bg-bg p-1"
          >
            {(['today', '7', '30'] as const).map((key) => (
              <button
                key={key}
                type="button"
                className={`min-h-[44px] cursor-pointer rounded-lg px-3 text-sm font-semibold transition-colors ${
                  range === key
                    ? 'bg-[#0c3527] text-white shadow-sm'
                    : 'text-muted hover:bg-surface hover:text-ink'
                }`}
                aria-pressed={range === key}
                onClick={() => updateRange(key)}
              >
                {label(ranges[key])}
              </button>
            ))}
          </div>
          <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
            {t('আরও সময়সীমা', 'More ranges')}
            <select
              aria-label={t('প্রতিবেদনের সময়সীমা', 'Report period')}
              className={control}
              value={range}
              onChange={(e) => updateRange(e.target.value as ExecutiveRange)}
            >
              {(['today', 'yesterday', '7', '30', '90', 'custom'] as const).map((key) => (
                <option key={key} value={key}>
                  {label(ranges[key])}
                </option>
              ))}
            </select>
          </label>
          {range === 'custom' && (
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                setCustom({ start, end });
                setPage(1);
              }}
            >
              <label className="grid gap-1 text-xs font-semibold">
                {t('শুরু', 'From')}
                <input
                  required
                  className={control}
                  type="date"
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                />
              </label>
              <label className="grid gap-1 text-xs font-semibold">
                {t('শেষ', 'To')}
                <input
                  required
                  className={control}
                  type="date"
                  min={start || undefined}
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                />
              </label>
              <button
                className={`${control} bg-[#0c3527] text-white hover:bg-emerald-900`}
                type="submit"
              >
                {t('প্রয়োগ করুন', 'Apply range')}
              </button>
            </form>
          )}
          {period && period.dates.end === data?.today.dates.end && (
            <p className="max-w-48 text-xs leading-relaxed text-muted">
              {t('আজকের দিন এখনও সম্পূর্ণ হয়নি।', 'Today is partial.')}
            </p>
          )}
        </div>
      </section>

      {query.isError && (
        <div
          role="alert"
          className={`${panel} flex flex-wrap items-center justify-between gap-3 border-rose-300 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/30`}
        >
          <div>
            <p className="font-semibold text-rose-900 dark:text-rose-100">
              {t('রিপোর্ট হালনাগাদ করা যায়নি', 'Report could not be refreshed')}
            </p>
            <p className="mt-1 text-sm text-rose-800 dark:text-rose-200">
              {query.error.message === '400'
                ? t(
                    'সর্বোচ্চ ৯০ দিনের বৈধ অতীত বা বর্তমান সময়সীমা নির্বাচন করুন।',
                    'Choose a valid date range of up to 90 days ending today or earlier.'
                  )
                : t('সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।', 'Check the connection and try again.')}
            </p>
          </div>
          <button
            type="button"
            className={control}
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            <RefreshCw
              className={`size-4 ${query.isFetching ? 'motion-safe:animate-spin' : ''}`}
              aria-hidden="true"
            />
            {t('আবার চেষ্টা করুন', 'Retry')}
          </button>
        </div>
      )}

      {feedback && (
        <p role="status" className={panel}>
          {feedback === 'saved'
            ? t('অডিট লগে নথিভুক্ত হয়েছে।', 'Recorded in the audit log.')
            : feedback === 'conflict'
            ? t('প্রমাণ বা পর্যালোচনার অবস্থা বদলেছে।', 'Current evidence or review status changed.')
            : feedback === 'limited'
            ? t(
                'আরেকটি স্ন্যাপশটের আগে এক মিনিট অপেক্ষা করুন।',
                'Wait one minute before capturing another snapshot.'
              )
            : feedback === 'denied'
            ? t('অনুমতি বা যাচাই ব্যর্থ হয়েছে।', 'Authorization or verification failed.')
            : t('পরিবর্তন সংরক্ষণ করা যায়নি।', 'Could not save the review action.')}
        </p>
      )}

      {!data && query.isFetching && (
        <div role="status" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <div
              key={i}
              className="h-28 rounded-xl border border-border bg-surface motion-safe:animate-pulse"
            />
          ))}
          <span className="sr-only">{t('ড্যাশবোর্ড লোড হচ্ছে', 'Loading dashboard')}</span>
        </div>
      )}

      {data && (
        <DashboardCommandOverview
          data={data}
          locale={locale}
          open={openModule}
          onDestination={onOpen}
          order={(orderNo) => onOpen({ kind: 'order_record', orderNo })}
          reconciliationExpanded={reconciliationOpen}
          reconciliationFilter={filter}
          onToggleReconciliation={() => setReconciliationOpen((prev) => !prev)}
          onSelectReconciliationStatus={(status) => openReconciliationInline(status)}
          reconciliationDetailSlot={reconciliationDetailSlot}
          alertsExpanded={alertsOpen}
          onToggleAlerts={() => setAlertsOpen((prev) => !prev)}
          onInspectAlert={(code) => openAlertInline(code)}
          alertsDetailSlot={alertsDetailSlot}
          opsSnapshot={opsSnapshot}
          pendingReviewCount={pendingReviewCount}
          draftProductCount={draftProductCount}
          lowStockItems={lowStockItems}
        />
      )}
    </section>
  );
}