'use client';

import * as React from 'react';
import {
  Ban,
  CheckCheck,
  ChevronDown,
  Clock3,
  Eye,
  History,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  Smartphone,
  Zap,
} from 'lucide-react';
import { adminFetch } from '@/lib/admin/admin-fetch';
import type { CustomerInquiryRecord } from '@/lib/db/repository';
import type {
  AutomationExecutionLogRecord,
  MessageDispatchLogRecord,
} from '@/lib/admin/phase4c-service';
import { formatLocaleDateTime, formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { Badge, Button, Card, EmptyState, type BadgeStatus } from '../ui/primitives';
import { normalizeBdPhone } from './messaging-phone';

type DispatchStatus = MessageDispatchLogRecord['status'];
type DispatchFilter = 'all' | DispatchStatus;

const DISPATCH_STATUS_META: Record<
  DispatchStatus,
  { bn: string; en: string; badge: BadgeStatus }
> = {
  ready_deep_link: { bn: 'প্রিভিউ (পাঠানো হয়নি)', en: 'Preview only', badge: 'info' },
  sent: { bn: 'পুরোনো রেকর্ড: পাঠানো', en: 'Legacy record: sent', badge: 'success' },
  blocked_not_connected: { bn: 'সংযোগ নেই', en: 'Not connected', badge: 'warning' },
};

const SIM_STATUS_LABELS: Record<string, { bn: string; en: string; badge: BadgeStatus }> = {
  queued: { bn: 'অপেক্ষমাণ', en: 'Queued', badge: 'neutral' },
  dispatching: { bn: 'পাঠানো হচ্ছে', en: 'Dispatching', badge: 'info' },
  accepted: { bn: 'গেটওয়ে গ্রহণ', en: 'Accepted', badge: 'success' },
  sent: { bn: 'পাঠানো রেকর্ড', en: 'Sent', badge: 'success' },
  delivered: { bn: 'ডেলিভারি সম্পন্ন', en: 'Delivered', badge: 'success' },
  failed: { bn: 'ব্যর্থ', en: 'Failed', badge: 'danger' },
  cancelled: { bn: 'বাতিল', en: 'Cancelled', badge: 'neutral' },
  unknown: { bn: 'অনিশ্চিত', en: 'Unknown', badge: 'warning' },
};

interface SimOutboxLogEntry {
  id: string;
  status: string;
  channelUsed?: 'android_gateway' | 'http_provider' | null;
  fallbackUsed?: boolean;
  primaryFailedReason?: string | null;
  createdAt: string;
  updatedAt: string;
  history: Array<{ status: string; at: string; reason: string }>;
}

interface GatewayLogState {
  configured: boolean;
  anyChannelReady?: boolean;
  stopped: boolean;
  messages: SimOutboxLogEntry[];
}

const PAGE_SIZE = 40;

/**
 * Messaging Hub → লগস (Logs).
 *
 * The audit counterpart of the message history tab: one row per dispatch record
 * (who/when/what/status) plus the automation runs and the Android SIM dispatch
 * lifecycle. Nothing here can send a message — the composer lives in History.
 */
export function MessageLogsPanel({
  locale,
  isSuperAdmin,
  messageLogs,
  inquiries,
  automationLogs,
  onRefreshWorkspace,
}: {
  locale: 'bn' | 'en';
  isSuperAdmin: boolean;
  messageLogs: MessageDispatchLogRecord[];
  inquiries: CustomerInquiryRecord[];
  automationLogs: AutomationExecutionLogRecord[];
  /** Pull the latest workspace snapshot (and gateway metadata) into the log view. */
  onRefreshWorkspace?: () => Promise<void>;
}) {
  const bn = locale === 'bn';
  const t = React.useCallback((b: string, e: string) => (bn ? b : e), [bn]);

  const [query, setQuery] = React.useState('');
  const [filter, setFilter] = React.useState<DispatchFilter>('all');
  const [visibleCount, setVisibleCount] = React.useState(PAGE_SIZE);
  const [expandedId, setExpandedId] = React.useState<string | null>(null);

  const [gateway, setGateway] = React.useState<GatewayLogState | null>(null);
  const [gatewayBusy, setGatewayBusy] = React.useState(false);
  const [gatewayError, setGatewayError] = React.useState('');
  const [openSimId, setOpenSimId] = React.useState<string | null>(null);
  const [refreshing, setRefreshing] = React.useState(false);

  const loadGateway = React.useCallback(async () => {
    if (!isSuperAdmin) return;
    setGatewayBusy(true);
    setGatewayError('');
    try {
      const res = await adminFetch('/api/admin/sms-gateway', { cache: 'no-store' });
      const data = (await res.json()) as {
        success?: boolean;
        configured?: boolean;
        anyChannelReady?: boolean;
        stopped?: boolean;
        messages?: SimOutboxLogEntry[];
      };
      if (!res.ok || !data.success) throw new Error('load failed');
      setGateway({
        configured: data.configured === true,
        anyChannelReady: data.anyChannelReady === true,
        stopped: data.stopped === true,
        messages: Array.isArray(data.messages) ? data.messages : [],
      });
    } catch {
      setGatewayError(
        t('SMS গেটওয়ে লগ লোড করা যায়নি। আবার চেষ্টা করুন।', 'Could not load the SMS gateway log. Please retry.')
      );
    } finally {
      setGatewayBusy(false);
    }
  }, [isSuperAdmin, t]);

  React.useEffect(() => {
    void loadGateway();
  }, [loadGateway]);

  const refreshAll = async () => {
    setRefreshing(true);
    try {
      await onRefreshWorkspace?.();
      await loadGateway();
    } finally {
      setRefreshing(false);
    }
  };

  const nameByPhone = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const inquiry of inquiries) {
      const { local } = normalizeBdPhone(inquiry.phone);
      if (local && !map.has(local)) map.set(local, inquiry.name);
    }
    return map;
  }, [inquiries]);

  const counts = React.useMemo(() => {
    let preview = 0;
    let legacySent = 0;
    let blocked = 0;
    for (const log of messageLogs) {
      if (log.status === 'ready_deep_link') preview += 1;
      else if (log.status === 'sent') legacySent += 1;
      else if (log.status === 'blocked_not_connected') blocked += 1;
    }
    return { total: messageLogs.length, preview, legacySent, blocked };
  }, [messageLogs]);

  const filteredLogs = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = messageLogs
      .filter((log) => filter === 'all' || log.status === filter)
      .slice()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (!q) return rows;
    return rows.filter((log) => {
      const { local } = normalizeBdPhone(log.recipientPhone);
      const name = local ? nameByPhone.get(local) ?? '' : '';
      return [
        log.orderNo,
        log.recipientPhone,
        local ?? '',
        name,
        log.channel,
        log.eventKey,
        log.renderedMessage,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [filter, messageLogs, nameByPhone, query]);

  React.useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [filter, query]);

  const visibleLogs = filteredLogs.slice(0, visibleCount);

  const sortedAutomationLogs = React.useMemo(
    () => automationLogs.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [automationLogs]
  );

  const simMessages = React.useMemo(
    () =>
      (gateway?.messages ?? [])
        .slice()
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [gateway]
  );

  const filterChips: Array<[DispatchFilter, string, number]> = [
    ['all', t('সব', 'All'), counts.total],
    ['ready_deep_link', t('প্রিভিউ', 'Previews'), counts.preview],
    ['sent', t('পাঠানো', 'Sent'), counts.legacySent],
    ['blocked_not_connected', t('সংযোগ নেই', 'Blocked'), counts.blocked],
  ];

  const summaryChips: Array<{ icon: React.ReactNode; label: string; value: number; tone?: string }> = [
    {
      icon: <History className="w-3.5 h-3.5" aria-hidden="true" />,
      label: t('মোট ডিসপ্যাচ লগ', 'Total dispatch logs'),
      value: counts.total,
    },
    {
      icon: <Eye className="w-3.5 h-3.5" aria-hidden="true" />,
      label: t('প্রিভিউ লগ', 'Preview logs'),
      value: counts.preview,
    },
    {
      icon: <Zap className="w-3.5 h-3.5" aria-hidden="true" />,
      label: t('অটোমেশন রান', 'Automation runs'),
      value: sortedAutomationLogs.length,
    },
    {
      icon: <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />,
      label: t('Android SIM', 'Android SIM'),
      value: simMessages.length,
    },
  ];

  return (
    <div className="space-y-4">
      {/* Summary strip */}
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        {summaryChips.map((chip) => (
          <span
            key={chip.label}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-md)] border border-border bg-surface px-3 py-1.5 text-ink"
          >
            {chip.icon}
            <span className="text-muted">{chip.label}:</span>
            <b className="tabular-nums">{formatLocaleNumber(chip.value, locale)}</b>
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-md)] border border-border bg-surface px-3 py-1.5 text-muted">
          <span className="w-2 h-2 rounded-full bg-success inline-block" aria-hidden="true" />
          {t('গ্রহণ মানে ডেলিভারি নয়', 'Acceptance is not delivery')}
        </span>
      </div>

      {/* Dispatch log table */}
      <Card surface="bg" padding="md" className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-ink flex items-center gap-1.5">
              <History className="w-4 h-4" aria-hidden="true" />
              {t('মেসেজ ডিসপ্যাচ লগ', 'Message dispatch log')}
            </h2>
            <p className="text-xs text-muted mt-0.5">
              {t(
                'কোন নম্বরে, কী মেসেজ, কোন চ্যানেলে ও কখন তৈরি হয়েছে — প্রিভিউ লগ পাঠানোর প্রমাণ নয়।',
                'Which number, what message, which channel and when — a preview log is not proof of delivery.'
              )}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[11px] text-muted tabular-nums">
              {formatLocaleNumber(filteredLogs.length, locale)} / {formatLocaleNumber(counts.total, locale)}
            </span>
            {onRefreshWorkspace && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void refreshAll()}
                disabled={refreshing}
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 mr-1.5 ${refreshing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                {t('রিফ্রেশ', 'Refresh')}
              </Button>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-md">
            <Search
              className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('নম্বর, অর্ডার বা মেসেজ খুঁজুন…', 'Search number, order or message…')}
              aria-label={t('লগ খুঁজুন', 'Search logs')}
              className="w-full min-h-[44px] pl-9 pr-3 rounded-[var(--radius-md)] border border-border bg-surface text-base md:text-sm text-ink focus:outline-none focus:border-ink"
            />
          </div>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={t('লগ ধরন', 'Log type')}>
            {filterChips.map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                onClick={() => setFilter(key)}
                className={`min-h-[36px] px-3 rounded-[var(--radius-md)] text-[11px] border transition-colors ${
                  filter === key
                    ? 'bg-ink text-bg border-ink font-medium'
                    : 'bg-surface text-muted border-border hover:text-ink'
                }`}
              >
                {label} <span className="tabular-nums">({formatLocaleNumber(count, locale)})</span>
              </button>
            ))}
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <EmptyState
            icon={<History className="w-6 h-6" aria-hidden="true" />}
            title={
              counts.total === 0
                ? t('এখনও কোনো ডিসপ্যাচ লগ নেই', 'No dispatch logs yet')
                : t('এই ফিল্টারে কোনো লগ নেই', 'No logs match this filter')
            }
            description={
              counts.total === 0
                ? t(
                    'টেমপ্লেট ট্যাব থেকে প্রিভিউ তৈরি করলে বা মেসেজ পাঠালে লগ এখানে জমা হবে।',
                    'Preview a message from the templates tab or send one and the log will appear here.'
                  )
                : t('সার্চ বা ফিল্টার বদলে আবার দেখুন।', 'Change the search or filter to see more.')
            }
          />
        ) : (
          <>
            <div tabIndex={0} role="region" aria-label={t('মেসেজ ডিসপ্যাচ লগ টেবিল', 'Message dispatch log table')} className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted">
                    <th scope="col" className="p-2 font-medium">{t('সময়', 'Time')}</th>
                    <th scope="col" className="p-2 font-medium">{t('প্রাপক নম্বর', 'Recipient')}</th>
                    <th scope="col" className="p-2 font-medium">{t('অর্ডার ও ইভেন্ট', 'Order & event')}</th>
                    <th scope="col" className="p-2 font-medium">{t('চ্যানেল', 'Channel')}</th>
                    <th scope="col" className="p-2 font-medium">{t('কী মেসেজ', 'Message')}</th>
                    <th scope="col" className="p-2 font-medium text-right">{t('অবস্থা', 'Status')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border align-top">
                  {visibleLogs.map((log) => {
                    const meta = DISPATCH_STATUS_META[log.status];
                    const { local } = normalizeBdPhone(log.recipientPhone);
                    const recipientName = local ? nameByPhone.get(local) ?? null : null;
                    const expanded = expandedId === log.id;
                    return (
                      <tr key={log.id} className="hover:bg-bg/60">
                        <td className="p-2 whitespace-nowrap text-muted tabular-nums">
                          {formatLocaleDateTime(log.createdAt, locale)}
                        </td>
                        <td className="p-2">
                          <span className="block font-mono tabular-nums text-ink">
                            {local ?? log.recipientPhone}
                          </span>
                          {recipientName && <span className="block text-[11px] text-muted">{recipientName}</span>}
                        </td>
                        <td className="p-2">
                          <span className="block font-mono text-ink">{log.orderNo}</span>
                          <span className="block text-[11px] text-muted">{log.eventKey}</span>
                        </td>
                        <td className="p-2">
                          <span className="inline-flex items-center gap-1.5 text-ink">
                            <MessageSquare className="w-3 h-3 text-muted" aria-hidden="true" />
                            {log.channel}
                          </span>
                        </td>
                        <td className="p-2 max-w-[340px]">
                          <p className={expanded ? 'whitespace-pre-wrap break-words text-ink' : 'text-ink line-clamp-2'}>
                            {log.renderedMessage}
                          </p>
                          {log.renderedMessage.length > 80 && (
                            <button
                              type="button"
                              aria-expanded={expanded}
                              onClick={() => setExpandedId(expanded ? null : log.id)}
                              className="mt-1 inline-flex items-center gap-1 min-h-[32px] text-[11px] text-muted hover:text-ink"
                            >
                              <ChevronDown
                                className={`w-3 h-3 transition-transform ${expanded ? 'rotate-180' : ''}`}
                                aria-hidden="true"
                              />
                              {expanded ? t('কম দেখান', 'Show less') : t('পুরো মেসেজ', 'Full message')}
                            </button>
                          )}
                        </td>
                        <td className="p-2 text-right">
                          <Badge status={meta.badge}>{bn ? meta.bn : meta.en}</Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {filteredLogs.length > visibleLogs.length && (
              <div className="flex justify-center pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                >
                  {t('আরও লগ দেখুন', 'Show more logs')} (
                  {formatLocaleNumber(filteredLogs.length - visibleLogs.length, locale)})
                </Button>
              </div>
            )}
          </>
        )}
      </Card>

      {/* Android SIM dispatch audit */}
      {isSuperAdmin && (
        <Card surface="bg" padding="md" className="space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-ink flex items-center gap-1.5">
                <Smartphone className="w-4 h-4" aria-hidden="true" />
                {t('Android SIM ডিসপ্যাচ অডিট', 'Android SIM dispatch audit')}
              </h2>
              <p className="text-xs text-muted mt-0.5">
                {t(
                  'প্রতিটি SIM মেসেজের অবস্থা ও সময়। গোপনীয়তার জন্য নম্বর ও মেসেজের লেখা সার্ভারে সংরক্ষণ করা হয় না।',
                  'Status and timestamps for each SIM message. The number and message text are never stored on the server, by design.'
                )}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void loadGateway()}
              disabled={gatewayBusy}
            >
              <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${gatewayBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
              {t('রিফ্রেশ', 'Refresh')}
            </Button>
          </div>

          {gatewayError && (
            <p role="alert" className="text-[11px] text-danger">{gatewayError}</p>
          )}
          {!gateway?.configured && !gatewayBusy && (
            <p className="text-[11px] text-muted">
              {t(
                'SMS গেটওয়ে কনফিগার করা নেই — Messaging Hub-এ Cloud credentials সংরক্ষণ করুন।',
                'The SMS gateway is not configured — save Cloud credentials in the Messaging Hub first.'
              )}
            </p>
          )}

          {gatewayBusy && simMessages.length === 0 ? (
            <p className="text-xs text-muted inline-flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              {t('লোড হচ্ছে…', 'Loading…')}
            </p>
          ) : simMessages.length === 0 ? (
            <p className="text-xs text-muted">
              {t(
                'এখনও কোনো SIM মেসেজ পাঠানো হয়নি।',
                'No SIM message has been dispatched yet.'
              )}
            </p>
          ) : (
            <ul className="divide-y divide-border border border-border rounded-[var(--radius-md)] bg-surface overflow-hidden">
              {simMessages.slice(0, 50).map((item) => {
                const meta = SIM_STATUS_LABELS[item.status] ?? SIM_STATUS_LABELS.unknown;
                const open = openSimId === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => setOpenSimId(open ? null : item.id)}
                      aria-expanded={open}
                      className="w-full text-left px-3 py-2.5 min-h-[44px] flex items-center justify-between gap-3 hover:bg-bg/60"
                    >
                      <span className="min-w-0 flex items-center gap-1.5">
                        <ChevronDown
                          className={`w-3.5 h-3.5 shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`}
                          aria-hidden="true"
                        />
                        <span className="min-w-0">
                          <span className="block text-xs font-semibold text-ink font-mono truncate">
                            {item.channelUsed === 'http_provider'
                              ? t('SMS প্রোভাইডার (API)', 'SMS Provider (API)')
                              : t('ফোন SMS গেটওয়ে', 'Phone SMS Gateway')}{' '}
                            · {item.id.slice(0, 8)}
                          </span>
                          <span className="block text-[10px] text-muted tabular-nums">
                            {formatLocaleDateTime(item.createdAt, locale)}
                            {item.fallbackUsed && item.primaryFailedReason
                              ? ` · ${t('ফলব্যাক কারণ:', 'Fallback:')} ${item.primaryFailedReason}`
                              : ''}
                          </span>
                        </span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {item.fallbackUsed && (
                          <Badge status="warning">{t('ফলব্যাক', 'Fallback')}</Badge>
                        )}
                        <Badge status={meta.badge}>{bn ? meta.bn : meta.en}</Badge>
                      </span>
                    </button>
                    {open && (
                      <ol className="px-3 pb-3 pl-8 space-y-1.5 text-[11px]">
                        {[...item.history].reverse().map((entry, index) => {
                          const stepMeta = SIM_STATUS_LABELS[entry.status] ?? SIM_STATUS_LABELS.unknown;
                          return (
                            <li key={`${entry.at}-${index}`} className="flex flex-wrap items-baseline gap-x-2">
                              <span className="inline-flex items-center gap-1 font-medium text-ink">
                                {entry.status === 'failed' ? (
                                  <Ban className="w-3 h-3" aria-hidden="true" />
                                ) : entry.status === 'unknown' ? (
                                  <Clock3 className="w-3 h-3" aria-hidden="true" />
                                ) : (
                                  <CheckCheck className="w-3 h-3" aria-hidden="true" />
                                )}
                                {bn ? stepMeta.bn : stepMeta.en}
                              </span>
                              <span className="text-muted tabular-nums">{formatLocaleDateTime(entry.at, locale)}</span>
                              {entry.reason && <span className="text-muted font-mono">· {entry.reason}</span>}
                            </li>
                          );
                        })}
                      </ol>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}

      {/* Automation runs */}
      <Card surface="bg" padding="md" className="space-y-3">
        <div className="border-b border-border pb-3">
          <h2 className="text-sm font-bold text-ink flex items-center gap-1.5">
            <Zap className="w-4 h-4" aria-hidden="true" />
            {t('অটোমেশন রান লগ', 'Automation run log')}
          </h2>
          <p className="text-xs text-muted mt-0.5">
            {t(
              'ড্রাই-রান ও লাইভ রুল এক্সিকিউশনের রেকর্ড — কোনো আসল SMS পাঠানো হয়নি।',
              'Dry-run and live rule executions — no real SMS is sent by these runs.'
            )}
          </p>
        </div>
        {sortedAutomationLogs.length === 0 ? (
          <p className="text-xs text-muted">
            {t('এখনও কোনো অটোমেশন রান হয়নি।', 'No automation run has been recorded yet.')}
          </p>
        ) : (
          <ul className="divide-y divide-border border border-border rounded-[var(--radius-md)] bg-surface max-h-80 overflow-y-auto text-xs">
            {sortedAutomationLogs.slice(0, 40).map((log) => (
              <li key={log.id} className="p-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-semibold text-ink">{log.ruleNameBn}</span>
                  <span className="text-muted"> · {log.sampleOrderNo} · {log.outcomeSummaryBn}</span>
                </div>
                <span className="flex items-center gap-2 shrink-0">
                  <Badge status={log.mode === 'LIVE' ? 'warning' : 'neutral'}>
                    {log.mode === 'LIVE' ? t('লাইভ', 'Live') : t('ড্রাই-রান', 'Dry-run')}
                  </Badge>
                  <span className="text-[10px] text-muted tabular-nums">
                    {formatLocaleDateTime(log.createdAt, locale)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
