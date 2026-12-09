'use client';

import * as React from 'react';
import {
  BadgeCheck,
  Ban,
  CheckCheck,
  Clock3,
  Eye,
  HelpCircle,
  Inbox,
  Loader2,
  MessageSquare,
  Phone,
  RefreshCw,
  Search,
  Send,
  Smartphone,
  XCircle,
} from 'lucide-react';
import { adminFetch } from '@/lib/admin/admin-fetch';
import type { CustomerInquiryRecord } from '@/lib/db/repository';
import type { MessageDispatchLogRecord } from '@/lib/admin/phase4c-service';
import { formatLocaleDateTime, formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { Badge, Button, Card, EmptyState } from '../ui/primitives';

type SmsStatus =
  | 'queued' | 'dispatching' | 'accepted' | 'sent' | 'delivered' | 'failed' | 'cancelled' | 'unknown';

interface SmsHistoryEntry { status: SmsStatus; at: string; reason: string }
interface SmsOutboxItem {
  id: string;
  status: SmsStatus;
  createdAt: string;
  updatedAt: string;
  history: SmsHistoryEntry[];
}

interface GatewayState {
  configured: boolean;
  stopped: boolean;
  automaticEnabled: boolean;
}

type Filter = 'all' | 'sim' | 'preview';
type Selection = { kind: 'thread'; key: string } | { kind: 'sim'; id: string };

const SMS_STATUS_META: Record<SmsStatus, { bn: string; en: string; cls: string; icon: React.ComponentType<{ className?: string }> }> = {
  queued: { bn: 'অপেক্ষমাণ', en: 'Queued', cls: 'bg-slate-100 text-slate-700 border-slate-200', icon: Clock3 },
  dispatching: { bn: 'পাঠানো হচ্ছে', en: 'Dispatching', cls: 'bg-sky-100 text-sky-800 border-sky-200', icon: Loader2 },
  accepted: { bn: 'গেটওয়ে গ্রহণ', en: 'Accepted', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200', icon: CheckCheck },
  sent: { bn: 'পাঠানো রেকর্ড', en: 'Sent', cls: 'bg-emerald-100 text-emerald-900 border-emerald-200', icon: CheckCheck },
  delivered: { bn: 'ডেলিভারি সম্পন্ন', en: 'Delivered', cls: 'bg-emerald-600 text-white border-emerald-600', icon: BadgeCheck },
  failed: { bn: 'ব্যর্থ', en: 'Failed', cls: 'bg-red-100 text-red-800 border-red-200', icon: XCircle },
  cancelled: { bn: 'বাতিল', en: 'Cancelled', cls: 'bg-slate-100 text-slate-600 border-slate-200', icon: Ban },
  unknown: { bn: 'অনিশ্চিত', en: 'Unknown', cls: 'bg-amber-100 text-amber-900 border-amber-300', icon: HelpCircle },
};

const PREVIEW_STATUS_LABEL: Record<MessageDispatchLogRecord['status'], [string, string]> = {
  ready_deep_link: ['প্রিভিউ (পাঠানো হয়নি)', 'Preview only'],
  sent: ['পুরোনো রেকর্ড: পাঠানো', 'Legacy: sent'],
  blocked_not_connected: ['সংযোগ নেই', 'Not connected'],
};

function normalizeBdPhone(raw: string): { local: string | null; e164: string | null } {
  const banglaDigits = '০১২৩৪৫৬৭৮৯';
  const ascii = raw.replace(/[০-৯]/g, (d) => String(banglaDigits.indexOf(d)));
  const digits = ascii.replace(/\D/g, '');
  let local = digits;
  if (digits.startsWith('880') && digits.length === 13) local = `0${digits.slice(3)}`;
  else if (digits.startsWith('880')) local = digits; // unexpected, keep digits
  else if (!digits.startsWith('0')) local = `0${digits}`;
  if (!/^01[3-9]\d{8}$/.test(local)) return { local: null, e164: null };
  return { local, e164: `+88${local}` };
}

function initialsOf(name: string | null | undefined): string {
  const clean = (name ?? '').trim();
  if (!clean) return '?';
  const parts = clean.split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '?';
  const last = parts.length > 1 ? parts[parts.length - 1]?.[0] ?? '' : '';
  return `${first}${last}`.toUpperCase();
}

interface ThreadItemPreview {
  kind: 'preview';
  at: string;
  log: MessageDispatchLogRecord;
}
type ThreadItem = ThreadItemPreview;
interface Thread {
  key: string;
  phoneLocal: string;
  phoneE164: string;
  displayName: string | null;
  orderNos: string[];
  items: ThreadItem[];
  latestAt: string;
  failedCount: number;
}

export function MessageHistoryPanel({
  locale,
  isSuperAdmin,
  messageLogs,
  inquiries,
}: {
  locale: 'bn' | 'en';
  isSuperAdmin: boolean;
  messageLogs: MessageDispatchLogRecord[];
  inquiries: CustomerInquiryRecord[];
}) {
  const bn = locale === 'bn';
  const t = React.useCallback((b: string, e: string) => (bn ? b : e), [bn]);

  const [gateway, setGateway] = React.useState<GatewayState | null>(null);
  const [outbox, setOutbox] = React.useState<SmsOutboxItem[]>([]);
  const [outboxLoading, setOutboxLoading] = React.useState(false);
  const [outboxError, setOutboxError] = React.useState('');
  const [filter, setFilter] = React.useState<Filter>('all');
  const [query, setQuery] = React.useState('');
  const [selection, setSelection] = React.useState<Selection | null>(null);
  const [draft, setDraft] = React.useState('');
  const [sendBusy, setSendBusy] = React.useState(false);
  const [sendNotice, setSendNotice] = React.useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const requestKey = React.useRef<string | null>(null);

  const loadGateway = React.useCallback(async () => {
    if (!isSuperAdmin) return;
    setOutboxLoading(true);
    setOutboxError('');
    try {
      const res = await adminFetch('/api/admin/sms-gateway', { cache: 'no-store' });
      const data = (await res.json()) as {
        success?: boolean;
        configured?: boolean;
        stopped?: boolean;
        automaticEnabled?: boolean;
        messages?: SmsOutboxItem[];
      };
      if (!res.ok || !data.success) throw new Error('load failed');
      setGateway({
        configured: data.configured === true,
        stopped: data.stopped === true,
        automaticEnabled: data.automaticEnabled === true,
      });
      setOutbox(Array.isArray(data.messages) ? data.messages : []);
    } catch {
      setOutboxError(
        t(
          'Android SIM আউটবক্স লোড করা যায়নি। আবার চেষ্টা করুন।',
          'Could not load the Android SIM outbox. Please retry.'
        )
      );
    } finally {
      setOutboxLoading(false);
    }
  }, [isSuperAdmin, t]);

  React.useEffect(() => {
    void loadGateway();
  }, [loadGateway]);

  const nameByPhone = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const inq of inquiries) {
      const { local } = normalizeBdPhone(inq.phone);
      if (local && !map.has(local)) map.set(local, inq.name);
    }
    return map;
  }, [inquiries]);

  const threads = React.useMemo<Thread[]>(() => {
    const map = new Map<string, Thread>();
    for (const log of messageLogs) {
      const { local, e164 } = normalizeBdPhone(log.recipientPhone);
      if (!local || !e164) continue;
      const existing = map.get(local);
      const entry: ThreadItem = { kind: 'preview', at: log.createdAt, log };
      if (existing) {
        existing.items.push(entry);
        if (!existing.orderNos.includes(log.orderNo)) existing.orderNos.push(log.orderNo);
        existing.latestAt = existing.latestAt < log.createdAt ? log.createdAt : existing.latestAt;
        existing.failedCount += log.status === 'blocked_not_connected' ? 1 : 0;
      } else {
        map.set(local, {
          key: local,
          phoneLocal: local,
          phoneE164: e164,
          displayName: nameByPhone.get(local) ?? null,
          orderNos: [log.orderNo],
          items: [entry],
          latestAt: log.createdAt,
          failedCount: log.status === 'blocked_not_connected' ? 1 : 0,
        });
      }
    }
    const out: Thread[] = [];
    for (const thread of map.values()) {
      thread.items.sort((a, b) => a.at.localeCompare(b.at));
      thread.orderNos = thread.orderNos.slice(0, 6);
      out.push(thread);
    }
    out.sort((a, b) => b.latestAt.localeCompare(a.latestAt));
    return out;
  }, [messageLogs, nameByPhone]);

  const filteredThreads = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter((thread) => {
      const haystack = [
        thread.phoneLocal,
        thread.phoneE164,
        thread.displayName ?? '',
        ...thread.orderNos,
        ...thread.items.map((item) => (item.kind === 'preview' ? item.log.renderedMessage : '')),
      ].join(' ').toLowerCase();
      return haystack.includes(q);
    });
  }, [threads, query]);

  const filteredSim = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...outbox].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (!q) return sorted;
    return sorted.filter((item) =>
      item.id.toLowerCase().includes(q) ||
      item.status.includes(q) ||
      item.history.some((h) => h.reason.toLowerCase().includes(q))
    );
  }, [outbox, query]);

  const activeSelection: Selection | null = selection ?? (filteredThreads[0]
    ? { kind: 'thread', key: filteredThreads[0].key }
    : filteredSim[0]
      ? { kind: 'sim', id: filteredSim[0].id }
      : null);

  const activeThread = activeSelection?.kind === 'thread'
    ? filteredThreads.find((thread) => thread.key === activeSelection.key) ?? threads.find((thread) => thread.key === activeSelection.key) ?? null
    : null;

  const activeSimItem = activeSelection?.kind === 'sim'
    ? filteredSim.find((item) => item.id === activeSelection.id) ?? outbox.find((item) => item.id === activeSelection.id) ?? null
    : null;

  const stats = React.useMemo(() => {
    const byStatus = new Map<SmsStatus, number>();
    for (const item of outbox) byStatus.set(item.status, (byStatus.get(item.status) ?? 0) + 1);
    return {
      preview: messageLogs.length,
      simQueued: (byStatus.get('queued') ?? 0) + (byStatus.get('dispatching') ?? 0),
      simDelivered: (byStatus.get('delivered') ?? 0) + (byStatus.get('sent') ?? 0) + (byStatus.get('accepted') ?? 0),
      simProblem: (byStatus.get('failed') ?? 0) + (byStatus.get('unknown') ?? 0),
      simTotal: outbox.length,
    };
  }, [messageLogs, outbox]);

  const handleSend = async () => {
    if (!isSuperAdmin || !activeThread) return;
    const text = draft.trim();
    if (!text) {
      setSendNotice({ tone: 'error', text: t('মেসেজ লিখে নিন।', 'Type a message first.') });
      return;
    }
    if (text.length > 1200) {
      setSendNotice({ tone: 'error', text: t('মেসেজ ১২০০ অক্ষরের বেশি হতে পারবে না।', 'Message must be at most 1200 characters.') });
      return;
    }
    if (!window.confirm(t(
      `এই মেসেজটি ${activeThread.phoneLocal} নম্বরে Android SIM থেকে পাঠাবেন?`,
      `Send this message to ${activeThread.phoneLocal} from the connected Android SIM?`
    ))) return;
    setSendBusy(true);
    setSendNotice(null);
    if (!requestKey.current) requestKey.current = crypto.randomUUID();
    try {
      const queueRes = await adminFetch('/api/admin/sms-gateway', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'queue',
          idempotencyKey: requestKey.current,
          phone: activeThread.phoneE164,
          text,
          consentConfirmed: true,
          consentEvidence: 'Messaging Hub-এর মেসেজ হিস্টোরি প্যানেল থেকে Super Admin-এর সরাসরি নির্দেশ (অপারেটর কর্তৃক অনুমোদিত)',
        }),
      });
      const queueData = (await queueRes.json()) as { success?: boolean; code?: string; message?: { id?: string } };
      if (!queueRes.ok || !queueData.success || !queueData.message?.id) {
        setSendNotice({ tone: 'error', text: t(`Queue হয়নি (${queueData.code ?? queueRes.status})।`, `Could not queue (${queueData.code ?? queueRes.status}).`) });
        return;
      }
      const dispatchRes = await adminFetch('/api/admin/sms-gateway/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: queueData.message.id }),
      });
      const dispatchData = (await dispatchRes.json()) as { success?: boolean; code?: string; message?: { status?: SmsStatus } };
      if (!dispatchRes.ok || !dispatchData.success) {
        setSendNotice({
          tone: 'error',
          text: t(
            `ফলাফল অনিশ্চিত (${dispatchData.code ?? dispatchRes.status}) — Messaging Hub-এ অবস্থা যাচাই করুন।`,
            `Outcome unclear (${dispatchData.code ?? dispatchRes.status}) — verify status in Messaging Hub before retrying.`
          ),
        });
        await loadGateway();
        return;
      }
      requestKey.current = null;
      setDraft('');
      setSendNotice({
        tone: 'success',
        text: t(
          `গেটওয়ে অবস্থা: ${dispatchData.message?.status ?? 'accepted'} — গ্রহণ মানে ডেলিভারি নয়।`,
          `Gateway status: ${dispatchData.message?.status ?? 'accepted'} — acceptance is not delivery.`
        ),
      });
      await loadGateway();
    } catch {
      setSendNotice({ tone: 'error', text: t('নেটওয়ার্ক ত্রুটি। আবার চেষ্টা করুন।', 'Network error. Please retry.') });
    } finally {
      setSendBusy(false);
    }
  };

  const renderSimRow = (item: SmsOutboxItem) => {
    const meta = SMS_STATUS_META[item.status];
    const Icon = meta.icon;
    const activeRow = activeSelection?.kind === 'sim' && activeSelection.id === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => setSelection({ kind: 'sim', id: item.id })}
        className={`w-full text-left px-3 py-2.5 flex items-center gap-3 transition-colors cursor-pointer ${
          activeRow ? 'bg-bg ring-1 ring-inset ring-ink/30' : 'hover:bg-bg/60'
        }`}
      >
        <span className={`w-9 h-9 shrink-0 rounded-full border flex items-center justify-center ${meta.cls}`}>
          <Icon className="w-4 h-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-semibold text-ink truncate">
            {t('Android SIM', 'Android SIM')} · <span className="font-mono">{item.id.slice(0, 8)}</span>
          </span>
          <span className="block text-[10px] text-muted tabular-nums">
            {formatLocaleDateTime(item.createdAt, locale)}
          </span>
        </span>
        <Badge status={item.status === 'delivered' || item.status === 'sent' ? 'success' : item.status === 'failed' ? 'danger' : item.status === 'unknown' ? 'warning' : 'neutral'}>
          {bn ? meta.bn : meta.en}
        </Badge>
      </button>
    );
  };

  const renderThreadRow = (thread: Thread) => {
    const active = activeSelection?.kind === 'thread' && activeSelection.key === thread.key;
    return (
      <button
        key={thread.key}
        type="button"
        onClick={() => setSelection({ kind: 'thread', key: thread.key })}
        className={`w-full text-left px-3 py-2.5 flex items-center gap-3 transition-colors cursor-pointer ${
          active ? 'bg-bg ring-1 ring-inset ring-ink/30' : 'hover:bg-bg/60'
        }`}
      >
        <span className="w-10 h-10 shrink-0 rounded-full bg-emerald-900/90 text-emerald-50 text-sm font-bold flex items-center justify-center">
          {initialsOf(thread.displayName ?? thread.phoneLocal.slice(-3))}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-semibold text-ink truncate">
            {thread.displayName ?? <span className="font-mono">{thread.phoneLocal}</span>}
            {thread.displayName && <span className="text-muted font-normal"> · <span className="font-mono">{thread.phoneLocal}</span></span>}
          </span>
          <span className="block text-[10px] text-muted truncate">
            {t('অর্ডার', 'Orders')} {thread.orderNos.slice(0, 2).join(', ')}{thread.orderNos.length > 2 ? '…' : ''} · {formatLocaleNumber(thread.items.length, locale)} {t('মেসেজ', 'msgs')}
          </span>
        </span>
        <span className="flex flex-col items-end gap-1 shrink-0">
          <span className="text-[10px] text-muted tabular-nums">{formatLocaleDateTime(thread.latestAt, locale).split(',')[0]}</span>
          {thread.failedCount > 0 && <Badge status="warning">{thread.failedCount}</Badge>}
        </span>
      </button>
    );
  };

  return (
    <div className="space-y-4">
      {/* Stats strip */}
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-ink">
          <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
          {t('Android SIM', 'Android SIM')}: <b className="tabular-nums">{formatLocaleNumber(stats.simTotal, locale)}</b>
          <span className="text-muted">({t('অপেক্ষা', 'pending')} {stats.simQueued} · {t('সম্পন্ন', 'served')} {stats.simDelivered}{stats.simProblem > 0 ? ` · ${t('সমস্যা', 'issues')} ${stats.simProblem}` : ''})</span>
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-ink">
          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
          {t('প্রিভিউ লগ', 'Preview logs')}: <b className="tabular-nums">{formatLocaleNumber(stats.preview, locale)}</b>
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-muted">
          <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
          {t('গ্রহণ মানে ডেলিভারি নয়', 'Acceptance is not delivery')}
        </span>
        {isSuperAdmin && (
          <button
            type="button"
            onClick={() => void loadGateway()}
            disabled={outboxLoading}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-bg px-3 py-1.5 text-ink hover:bg-surface disabled:opacity-60 min-h-[36px]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${outboxLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            {t('রিফ্রেশ', 'Refresh')}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Left rail: search + filter + thread list */}
        <div className="lg:col-span-4 flex flex-col border border-border rounded-[var(--radius-md)] bg-surface overflow-hidden min-h-[420px]">
          <div className="p-3 border-b border-border space-y-2.5 bg-bg/40">
            <div className="relative">
              <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('ফোন, অর্ডার বা বার্তা খুঁজুন…', 'Search phone, order or message…')}
                className="w-full min-h-[44px] pl-9 pr-3 rounded-[var(--radius-md)] border border-border bg-bg text-base md:text-sm text-ink focus:outline-none focus:border-ink"
              />
            </div>
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={t('লগ ধরন', 'Log type')}>
              {(
                [
                  ['all', t('সব', 'All')],
                  ['sim', t('Android SIM', 'Android SIM')],
                  ['preview', t('প্রিভিউ', 'Previews')],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={filter === k}
                  onClick={() => setFilter(k)}
                  className={`min-h-[36px] px-3 rounded-full text-[11px] border transition-colors ${
                    filter === k ? 'bg-ink text-bg border-ink font-medium' : 'bg-surface text-muted border-border hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {outboxError && <p role="alert" className="text-[11px] text-danger">{outboxError}</p>}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-border max-h-[560px]">
            {filter !== 'sim' && (
              filteredThreads.length > 0 ? (
                <>
                  <p className="px-3 pt-2.5 text-[10px] uppercase tracking-wide text-muted font-semibold">
                    {t('প্রিভিউ কথোপকথন', 'Preview conversations')} ({formatLocaleNumber(filteredThreads.length, locale)})
                  </p>
                  {filteredThreads.map(renderThreadRow)}
                </>
              ) : (
                filter === 'preview' && (
                  <EmptyState
                    title={t('কোনো প্রিভিউ লগ নেই', 'No preview logs yet')}
                    description={t(
                      'মেসেজ প্রিভিউ তৈরি হলে লগ এখানে দেখা যাবে।',
                      'Preview a message from the templates tab and it will appear here.'
                    )}
                  />
                )
              )
            )}
            {filter !== 'preview' && (
              filteredSim.length > 0 ? (
                <>
                  <p className="px-3 pt-2.5 text-[10px] uppercase tracking-wide text-muted font-semibold border-t border-border">
                    {t('Android SIM আউটবক্স', 'Android SIM outbox')} ({formatLocaleNumber(filteredSim.length, locale)})
                  </p>
                  {filteredSim.map(renderSimRow)}
                </>
              ) : (
                filter === 'sim' && !outboxLoading && (
                  <EmptyState
                    title={t('কোনো SIM মেসেজ নেই', 'No SIM messages yet')}
                    description={t(
                      'সুপার অ্যাডমিন Android SIM দিয়ে পাঠালে এখানে দেখা যাবে।',
                      'Messages sent via Android SIM will appear here.'
                    )}
                  />
                )
              )
            )}
            {outboxLoading && filter !== 'preview' && (
              <p className="p-4 text-xs text-muted inline-flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                {t('লোড হচ্ছে…', 'Loading…')}
              </p>
            )}
            {filter === 'all' && !outboxLoading && filteredThreads.length === 0 && filteredSim.length === 0 && (
              <EmptyState
                title={t('এখনও কোনো মেসেজ লগ নেই', 'No message logs yet')}
                description={t(
                  'মেসেজ প্রিভিউ বা Android SIM থেকে পাঠানো হলে এখানে দেখা যাবে।',
                  'Messages previewed or sent via Android SIM will appear here.'
                )}
              />
            )}
          </div>
        </div>

        {/* Right pane: chat / detail view */}
        <div className="lg:col-span-8 flex flex-col border border-border rounded-[var(--radius-md)] overflow-hidden min-h-[420px] bg-[#efe7d8] dark:bg-[#0b141a]">
          {activeThread ? (
            <>
              {/* Chat header */}
              <div className="flex items-center gap-3 px-4 py-3 bg-[#f0f2f5] dark:bg-[#1f2c34] border-b border-black/10 dark:border-white/5">
                <span className="w-10 h-10 rounded-full bg-emerald-900/90 text-emerald-50 text-sm font-bold flex items-center justify-center shrink-0">
                  {initialsOf(activeThread.displayName ?? activeThread.phoneLocal.slice(-3))}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                    {activeThread.displayName ?? activeThread.phoneLocal}
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 font-mono tabular-nums truncate">
                    {activeThread.phoneLocal} · {t('অর্ডার', 'Orders')} {activeThread.orderNos.join(', ')}
                  </p>
                </div>
                <a
                  href={`tel:${activeThread.phoneLocal}`}
                  className="min-h-[40px] min-w-[40px] rounded-full p-2.5 text-slate-700 dark:text-slate-200 hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                  aria-label={t('কল করুন', 'Call')}
                >
                  <Phone className="w-5 h-5" aria-hidden="true" />
                </a>
              </div>

              {/* Bubbles */}
              <div className="flex-1 overflow-y-auto px-4 py-4 space-y-2.5 max-h-[440px]">
                {activeThread.items.map((item) => {
                  if (item.kind !== 'preview') return null;
                  const log = item.log;
                  const [statusBn, statusEn] = PREVIEW_STATUS_LABEL[log.status];
                  const isBlocked = log.status === 'blocked_not_connected';
                  const isSent = log.status === 'sent';
                  const bubble = isBlocked
                    ? 'bg-amber-100 dark:bg-amber-950/60 border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-100'
                    : isSent
                      ? 'bg-emerald-100 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-800 text-emerald-950 dark:text-emerald-100'
                      : 'bg-white dark:bg-[#202c33] border-black/10 dark:border-white/10 text-slate-900 dark:text-slate-100';
                  return (
                    <div key={log.id} className="flex justify-end">
                      <div className={`max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-tr-md border px-3.5 py-2 shadow-sm ${bubble}`}>
                        <p className="text-[10px] font-semibold uppercase tracking-wide opacity-70 flex items-center gap-1.5">
                          <MessageSquare className="w-3 h-3" aria-hidden="true" />
                          {log.channel} · {log.orderNo}
                        </p>
                        <p className="whitespace-pre-wrap break-words text-[13px] leading-snug mt-1">{log.renderedMessage}</p>
                        <p className="mt-1.5 flex items-center justify-end gap-1.5 text-[10px] opacity-75 tabular-nums">
                          <span>{isBlocked ? (bn ? statusBn : statusEn) : isSent ? (bn ? statusBn : statusEn) : (bn ? statusBn : statusEn)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatLocaleDateTime(log.createdAt, locale)}</span>
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Composer */}
              {isSuperAdmin ? (
                <div className="border-t border-black/10 dark:border-white/10 bg-[#f0f2f5] dark:bg-[#1f2c34] px-3 py-2.5 space-y-1.5">
                  <div className="flex items-end gap-2">
                    <label className="sr-only" htmlFor="history-composer">{t('মেসেজ লিখুন', 'Type a message')}</label>
                    <textarea
                      id="history-composer"
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      rows={1}
                      maxLength={1200}
                      placeholder={t('মেসেজ লিখুন…', 'Type a message…')}
                      className="flex-1 resize-none min-h-[44px] max-h-32 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#2a3942] px-4 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void handleSend();
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => void handleSend()}
                      disabled={sendBusy || !draft.trim() || (gateway !== null && (!gateway.configured || gateway.stopped))}
                      aria-label={t('Android SIM দিয়ে পাঠান', 'Send via Android SIM')}
                      className="w-11 h-11 shrink-0 rounded-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white flex items-center justify-center transition-colors"
                    >
                      {sendBusy
                        ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                        : <Send className="w-5 h-5" aria-hidden="true" />}
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2 px-1">
                    <p className="text-[10px] text-slate-600 dark:text-slate-400">
                      {gateway === null && t('গেটওয়ে অবস্থা লোড হচ্ছে…', 'Checking gateway state…')}
                      {gateway && !gateway.configured && t('Messaging Hub-এ Cloud credentials আগে সংরক্ষণ করুন।', 'Save Cloud credentials in Messaging Hub first.')}
                      {gateway?.stopped && t('কিল সুইচ/ইমার্জেন্সি স্টপ চালু — পাঠানো বন্ধ।', 'Kill switch/emergency stop active — sending is blocked.')}
                      {gateway?.configured && !gateway.stopped && t('Android SIM থেকে পাঠানো হবে — গ্রহণ মানে ডেলিভারি নয়।', 'Sent from the Android SIM — acceptance is not delivery.')}
                    </p>
                    <span className="text-[10px] text-slate-500 dark:text-slate-500 tabular-nums">{formatLocaleNumber(draft.length, locale)}/1200</span>
                  </div>
                  {sendNotice && (
                    <p role="status" className={`px-1 text-[11px] font-medium ${sendNotice.tone === 'success' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}>
                      {sendNotice.text}
                    </p>
                  )}
                </div>
              ) : (
                <p className="border-t border-black/10 dark:border-white/10 bg-[#f0f2f5] dark:bg-[#1f2c34] px-4 py-3 text-[11px] text-slate-600 dark:text-slate-400">
                  {t('মেসেজ পাঠানো শুধু Super Admin করতে পারেন।', 'Only a Super Admin can send messages.')}
                </p>
              )}
            </>
          ) : activeSimItem ? (
            <>
              {/* SIM outbox detail view */}
              <div className="flex items-center gap-3 px-4 py-3 bg-[#f0f2f5] dark:bg-[#1f2c34] border-b border-black/10 dark:border-white/10">
                <span className="w-10 h-10 rounded-full bg-sky-900/80 text-sky-50 flex items-center justify-center shrink-0">
                  <Smartphone className="w-5 h-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100">Android SIM</p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 font-mono truncate">{activeSimItem.id}</p>
                </div>
                <Badge status={activeSimItem.status === 'delivered' || activeSimItem.status === 'sent' ? 'success' : activeSimItem.status === 'failed' ? 'danger' : activeSimItem.status === 'unknown' ? 'warning' : 'neutral'}>
                  {bn ? SMS_STATUS_META[activeSimItem.status].bn : SMS_STATUS_META[activeSimItem.status].en}
                </Badge>
              </div>
              <div className="flex-1 overflow-y-auto px-5 py-4 max-h-[480px]">
                {activeSimItem.status === 'unknown' && (
                  <div role="alert" className="mb-3 rounded-[var(--radius-md)] border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-[11px] px-3 py-2 flex items-start gap-2">
                    <HelpCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                    <span>{t('ফলাফল অনিশ্চিত (timeout/409/5xx)। স্বয়ংক্রিয় পুনঃপ্রচেষ্টা নেই; Messaging Hub থেকে বাস্তব অবস্থা যাচাই করুন।', 'Outcome unknown (timeout/409/5xx). There is no automatic retry; verify the real state in Messaging Hub.')}</span>
                  </div>
                )}
                <ol className="relative border-l-2 border-slate-300 dark:border-slate-600 pl-5 space-y-4">
                  {activeSimItem.history.map((entry, idx) => {
                    const meta = SMS_STATUS_META[entry.status] ?? SMS_STATUS_META.unknown;
                    const Icon = meta.icon;
                    return (
                      <li key={`${entry.at}-${idx}`} className="relative">
                        <span className="absolute -left-[27px] top-0.5 w-5 h-5 rounded-full bg-white dark:bg-[#1f2c34] border border-slate-400 dark:border-slate-500 flex items-center justify-center">
                          <Icon className="w-3 h-3 text-slate-700 dark:text-slate-200" aria-hidden="true" />
                        </span>
                        <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">{bn ? meta.bn : meta.en}</p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">{formatLocaleDateTime(entry.at, locale)}{entry.reason ? ` · ${entry.reason}` : ''}</p>
                      </li>
                    );
                  })}
                </ol>
                <p className="mt-4 text-[10px] text-slate-500 dark:text-slate-500">
                  {t('গোপনীয়তা: ফোন নম্বর ও মেসেজের লেখা কখনো সংরক্ষিত হয় না — শুধু অবস্থা ও সময় লগ থাকে।', 'Privacy: phone number and message text are never persisted — only status and timestamps are logged.')}
                </p>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <Inbox className="w-10 h-10 text-slate-400 dark:text-slate-600 mb-3" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">{t('কথোপকথন বেছে নিন', 'Pick a conversation')}</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 max-w-xs">{t('বাম পাশের তালিকা থেকে প্রিভিউ বা Android SIM এন্ট্রি সিলেক্ট করুন।', 'Select a preview conversation or Android SIM entry from the left list.')}</p>
            </div>
          )}
        </div>
      </div>
      {!isSuperAdmin && (
        <p className="text-[10px] text-muted">
          {t('Android SIM আউটবক্স ও পাঠানো শুধু Super Admin দেখতে/করতে পারেন।', 'The Android SIM outbox and sending are Super Admin only.')}
        </p>
      )}
    </div>
  );
}
