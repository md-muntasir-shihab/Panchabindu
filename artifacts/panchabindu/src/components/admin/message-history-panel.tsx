'use client';

import * as React from 'react';
import {
  Ban,
  Check,
  CheckCheck,
  Clock3,
  Copy,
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
import { Badge, Button, EmptyState } from '../ui/primitives';
import { MessageAvatar } from './message-avatar';
import { messageAppLinks } from './message-app-links';
import { normalizeBdPhone } from './messaging-phone';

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
  delivered: { bn: 'ডেলিভারি সম্পন্ন', en: 'Delivered', cls: 'bg-emerald-600 text-white border-emerald-600', icon: CheckCheck },
  failed: { bn: 'ব্যর্থ', en: 'Failed', cls: 'bg-red-100 text-red-800 border-red-200', icon: XCircle },
  cancelled: { bn: 'বাতিল', en: 'Cancelled', cls: 'bg-slate-100 text-slate-600 border-slate-200', icon: Ban },
  unknown: { bn: 'অনিশ্চিত', en: 'Unknown', cls: 'bg-amber-100 text-amber-900 border-amber-300', icon: HelpCircle },
};

const PREVIEW_STATUS_META: Record<MessageDispatchLogRecord['status'], { bn: string; en: string; badge: 'neutral' | 'success' | 'warning' | 'danger' | 'info' }> = {
  ready_deep_link: { bn: 'প্রিভিউ (পাঠানো হয়নি)', en: 'Preview only', badge: 'info' },
  sent: { bn: 'পুরোনো রেকর্ড: পাঠানো', en: 'Legacy: sent', badge: 'success' },
  blocked_not_connected: { bn: 'সংযোগ নেই', en: 'Not connected', badge: 'warning' },
};

interface ThreadItem { at: string; log: MessageDispatchLogRecord }
interface Thread {
  key: string;
  phoneLocal: string;
  phoneE164: string;
  displayName: string | null;
  orderNos: string[];
  items: ThreadItem[];
  latestAt: string;
  problemCount: number;
}

export function MessageHistoryPanel({
  locale,
  isSuperAdmin,
  messageLogs,
  inquiries,
  composeRequest = null,
}: {
  locale: 'bn' | 'en';
  isSuperAdmin: boolean;
  messageLogs: MessageDispatchLogRecord[];
  inquiries: CustomerInquiryRecord[];
  /** Pre-filled composer requested from elsewhere (e.g. the order message button). */
  composeRequest?: { phone: string; text: string } | null;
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
  const [composePhone, setComposePhone] = React.useState('');
  const [draft, setDraft] = React.useState('');
  const [copied, setCopied] = React.useState(false);
  const [sendBusy, setSendBusy] = React.useState(false);
  const [confirmSend, setConfirmSend] = React.useState(false);
  const [outcomeUnknown, setOutcomeUnknown] = React.useState(false);
  const unknownRequestKey = React.useRef<string | null>(null);
  const [consentEvidence, setConsentEvidence] = React.useState('');
  const [sendNotice, setSendNotice] = React.useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const requestKey = React.useRef<string | null>(null);
  const [isIos, setIsIos] = React.useState(false);
  React.useEffect(() => {
    setIsIos(/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
  }, []);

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

  // A compose request from the order screens pre-fills the composer.
  React.useEffect(() => {
    if (!composeRequest || unknownRequestKey.current) return;
    setComposePhone(composeRequest.phone);
    setDraft(composeRequest.text);
    requestKey.current = null;
    setSendNotice(null);
    setConfirmSend(false);
    setCopied(false);
  }, [composeRequest]);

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
      const entry: ThreadItem = { at: log.createdAt, log };
      if (existing) {
        existing.items.push(entry);
        if (!existing.orderNos.includes(log.orderNo)) existing.orderNos.push(log.orderNo);
        existing.latestAt = existing.latestAt < log.createdAt ? log.createdAt : existing.latestAt;
        existing.problemCount += log.status === 'blocked_not_connected' ? 1 : 0;
      } else {
        map.set(local, {
          key: local,
          phoneLocal: local,
          phoneE164: e164,
          displayName: nameByPhone.get(local) ?? null,
          orderNos: [log.orderNo],
          items: [entry],
          latestAt: log.createdAt,
          problemCount: log.status === 'blocked_not_connected' ? 1 : 0,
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
        ...thread.items.map((item) => item.log.renderedMessage),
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

  const visibleSelection = selection?.kind === 'thread'
    ? filter !== 'sim' && filteredThreads.some((thread) => thread.key === selection.key)
    : selection?.kind === 'sim' && filter !== 'preview' && filteredSim.some((item) => item.id === selection.id);
  const activeSelection: Selection | null = (visibleSelection ? selection : null) ?? (filter !== 'sim' && filteredThreads[0]
    ? { kind: 'thread', key: filteredThreads[0].key }
    : filter !== 'preview' && filteredSim[0]
      ? { kind: 'sim', id: filteredSim[0].id }
      : null);

  const activeThread = activeSelection?.kind === 'thread'
    ? threads.find((thread) => thread.key === activeSelection.key) ?? null
    : null;
  React.useEffect(() => {
    if (!composeRequest && !composePhone && activeThread) setComposePhone(activeThread.phoneLocal);
  }, [activeThread, composePhone, composeRequest]);

  const activeSimItem = activeSelection?.kind === 'sim'
    ? outbox.find((item) => item.id === activeSelection.id) ?? null
    : null;

  const stats = React.useMemo(() => {
    const byStatus = new Map<SmsStatus, number>();
    for (const item of outbox) byStatus.set(item.status, (byStatus.get(item.status) ?? 0) + 1);
    return {
      preview: messageLogs.length,
      simQueued: (byStatus.get('queued') ?? 0) + (byStatus.get('dispatching') ?? 0),
      simServed: (byStatus.get('delivered') ?? 0) + (byStatus.get('sent') ?? 0) + (byStatus.get('accepted') ?? 0),
      simProblem: (byStatus.get('failed') ?? 0) + (byStatus.get('unknown') ?? 0),
      simTotal: outbox.length,
    };
  }, [messageLogs, outbox]);

  const composeTarget = normalizeBdPhone(composePhone);
  const appLinks = composeTarget.local ? messageAppLinks(composeTarget.local, draft, isIos) : null;
  const changeDraft = (value: string) => { if (!outcomeUnknown) requestKey.current = null; setDraft(value); setSendNotice(null); setConfirmSend(false); };
  const changePhone = (value: string) => { if (!outcomeUnknown) requestKey.current = null; setComposePhone(value); setSendNotice(null); setConfirmSend(false); };

  const copyDraft = async () => {
    const text = draft.trim();
    if (!text) {
      setSendNotice({ tone: 'error', text: t('প্রথমে মেসেজ লিখুন।', 'Type a message first.') });
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
      setSendNotice({ tone: 'success', text: t('মেসেজ কপি হয়েছে; পাঠানো হয়নি।', 'Message copied; it has not been sent.') });
    } catch {
      setSendNotice({ tone: 'error', text: t('কপি করা যায়নি; লেখা নির্বাচন করে কপি করুন।', 'Copy failed; select and copy the text manually.') });
    }
  };

  const handleSend = async () => {
    if (!isSuperAdmin) return;
    const text = draft.trim();
    if (!text) {
      setSendNotice({ tone: 'error', text: t('মেসেজ লিখে নিন।', 'Type a message first.') });
      return;
    }
    if (text.length > 1200) {
      setSendNotice({ tone: 'error', text: t('মেসেজ ১২০০ অক্ষরের বেশি হতে পারবে না।', 'Message must be at most 1200 characters.') });
      return;
    }
    if (!composeTarget.e164) {
      setSendNotice({ tone: 'error', text: t('সঠিক বাংলাদেশি নম্বর দিন (01XXXXXXXXX)।', 'Enter a valid Bangladeshi number (01XXXXXXXXX).') });
      return;
    }
    if (consentEvidence.trim().length < 5) {
      setSendNotice({ tone: 'error', text: t('SIM থেকে পাঠানোর আগে সম্মতির উৎস লিখুন (কমপক্ষে ৫ অক্ষর)।', 'Record the source of recipient consent before sending via SIM (at least 5 characters).') });
      return;
    }
    if (!confirmSend || outcomeUnknown || !gateway?.configured || gateway.stopped) return;
    setConfirmSend(false);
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
          phone: composeTarget.e164,
          text,
          consentConfirmed: true,
          consentEvidence: consentEvidence.trim(),
        }),
      });
      const queueData = (await queueRes.json()) as { success?: boolean; code?: string; message?: { id?: string } };
      if (!queueRes.ok || !queueData.success || !queueData.message?.id) {
        setSendNotice({ tone: 'error', text: t(`Queue হয়নি (${queueData.code ?? queueRes.status})।`, `Could not queue (${queueData.code ?? queueRes.status}).`) });
        if (queueRes.status >= 500) { unknownRequestKey.current = requestKey.current; setOutcomeUnknown(true); }
        return;
      }
      const dispatchRes = await adminFetch('/api/admin/sms-gateway/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: queueData.message.id }),
      });
      const dispatchData = (await dispatchRes.json()) as { success?: boolean; code?: string; message?: { status?: SmsStatus } };
      if (!dispatchRes.ok || !dispatchData.success) {
        unknownRequestKey.current = requestKey.current;
        setOutcomeUnknown(true);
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
      setConsentEvidence('');
      setSendNotice({
        tone: 'success',
        text: t(
          `গেটওয়ে অবস্থা: ${dispatchData.message?.status ?? 'accepted'} — গ্রহণ মানে ডেলিভারি নয়।`,
          `Gateway status: ${dispatchData.message?.status ?? 'accepted'} — acceptance is not delivery.`
        ),
      });
      await loadGateway();
    } catch {
      unknownRequestKey.current = requestKey.current;
      setOutcomeUnknown(true);
      setSendNotice({ tone: 'error', text: t('ফলাফল অনিশ্চিত। আউটবক্সে অবস্থা যাচাই না করে আবার পাঠাবেন না।', 'Outcome unknown. Check the outbox before attempting another send.') });
    } finally {
      setSendBusy(false);
    }
  };

  const selectThread = (thread: Thread) => {
    setSelection({ kind: 'thread', key: thread.key });
    changePhone(thread.phoneE164 ?? thread.phoneLocal);
  };

  const acknowledgeUnknown = () => {
    unknownRequestKey.current = null;
    requestKey.current = null;
    setOutcomeUnknown(false);
    setDraft('');
    setConsentEvidence('');
    setSendNotice(null);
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
        <span className={`w-9 h-9 shrink-0 rounded-[var(--radius-md)] border flex items-center justify-center ${meta.cls}`}>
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
        onClick={() => selectThread(thread)}
        className={`w-full text-left px-3 py-2.5 flex items-center gap-3 transition-colors cursor-pointer ${
          active ? 'bg-bg ring-1 ring-inset ring-ink/30' : 'hover:bg-bg/60'
        }`}
      >
        <MessageAvatar label={thread.displayName ?? thread.phoneLocal.slice(-3)} size="sm" />
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-semibold text-ink truncate">
            {thread.displayName ?? <span className="font-mono">{thread.phoneLocal}</span>}
            {thread.displayName && <span className="text-muted font-normal"> · <span className="font-mono">{thread.phoneLocal}</span></span>}
          </span>
          <span className="block text-[11px] text-ink/80 truncate">
            {thread.items[thread.items.length - 1]?.log.renderedMessage || '—'}
          </span>
          <span className="block text-[10px] text-muted truncate">
            {t('অর্ডার', 'Orders')} {thread.orderNos.slice(0, 2).join(', ')}{thread.orderNos.length > 2 ? '…' : ''} · {formatLocaleNumber(thread.items.length, locale)} {t('মেসেজ', 'msgs')}
          </span>
        </span>
        <span className="flex flex-col items-end gap-1 shrink-0">
          <span className="text-[10px] text-muted tabular-nums">{formatLocaleDateTime(thread.latestAt, locale).split(',')[0]}</span>
          {thread.problemCount > 0 && <Badge status="warning">{thread.problemCount}</Badge>}
        </span>
      </button>
    );
  };

  const composerStatus = gateway === null
    ? t('গেটওয়ে অবস্থা লোড হচ্ছে…', 'Checking gateway state…')
    : !gateway.configured
      ? t('Messaging Hub-এ Cloud credentials আগে সংরক্ষণ করুন।', 'Save Cloud credentials in Messaging Hub first.')
      : gateway.stopped
        ? t('কিল সুইচ/ইমার্জেন্সি স্টপ চালু — পাঠানো বন্ধ।', 'Kill switch/emergency stop active — sending is blocked.')
        : t('Android SIM থেকে পাঠানো হবে — গ্রহণ মানে ডেলিভারি নয়।', 'Sent from the Android SIM — acceptance is not delivery.');

  return (
    <div className="space-y-4">
      {/* Section header — History answers "which number, what message, when". */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-ink flex items-center gap-1.5">
            <MessageSquare className="w-4 h-4" aria-hidden="true" />
            {t('প্রতি নম্বরের মেসেজ হিস্টোরি', 'Message history by number')}
          </h2>
          <p className="text-xs text-muted mt-0.5">
            {t(
              'কোন নম্বরে, কী মেসেজ, কখন তৈরি হয়েছে — কথোপকথন বেছে নিয়ে বিস্তারিত দেখুন ও নতুন মেসেজ লিখুন।',
              'Which number, what message, when — pick a conversation for the full thread, or write a new message.'
            )}
          </p>
        </div>
      </div>

      {/* Stats strip */}
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-md)] border border-border bg-surface px-3 py-1.5 text-ink">
          <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
          {t('Android SIM', 'Android SIM')}: <b className="tabular-nums">{formatLocaleNumber(stats.simTotal, locale)}</b>
          <span className="text-muted">({t('অপেক্ষা', 'pending')} {stats.simQueued} · {t('সম্পন্ন', 'served')} {stats.simServed}{stats.simProblem > 0 ? ` · ${t('সমস্যা', 'issues')} ${stats.simProblem}` : ''})</span>
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-md)] border border-border bg-surface px-3 py-1.5 text-ink">
          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
          {t('প্রিভিউ লগ', 'Preview logs')}: <b className="tabular-nums">{formatLocaleNumber(stats.preview, locale)}</b>
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-md)] border border-border bg-surface px-3 py-1.5 text-muted">
          <span className="w-2 h-2 rounded-full bg-success inline-block" />
          {t('গ্রহণ মানে ডেলিভারি নয়', 'Acceptance is not delivery')}
        </span>
        {isSuperAdmin && (
          <button
            type="button"
            onClick={() => void loadGateway()}
            disabled={outboxLoading}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-md)] border border-border bg-bg px-3 py-1.5 text-ink hover:bg-surface disabled:opacity-60 min-h-[36px]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${outboxLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            {t('রিফ্রেশ', 'Refresh')}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Left rail: search + filter + history list */}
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
                  className={`min-h-[36px] px-3 rounded-[var(--radius-md)] text-[11px] border transition-colors ${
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
                  <p className="px-3 pb-2 text-[10px] text-muted">
                    {t(
                      'গোপনীয়তার জন্য নম্বর ও মেসেজের লেখা সংরক্ষিত হয় না — শুধু অবস্থা ও সময় থাকে।',
                      'For privacy, the number and message text are never stored — only status and time.'
                    )}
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

        {/* Right pane: detail + composer */}
        <div className="lg:col-span-8 flex flex-col border border-border rounded-[var(--radius-md)] overflow-hidden min-h-[420px] bg-surface">
          {activeThread ? (
            <>
              {/* Detail header */}
              <div className="flex items-center gap-3 px-4 py-3 border-b border-border bg-bg/50">
                <MessageAvatar label={activeThread.displayName ?? activeThread.phoneLocal.slice(-3)} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-ink truncate">
                    {activeThread.displayName ?? activeThread.phoneLocal}
                  </p>
                  <p className="text-[11px] text-muted font-mono tabular-nums truncate">
                    {activeThread.phoneLocal} · {t('অর্ডার', 'Orders')} {activeThread.orderNos.join(', ')}
                  </p>
                </div>
                <a
                  href={`tel:${activeThread.phoneLocal}`}
                  className="inline-flex min-h-[40px] items-center gap-1.5 px-3 rounded-[var(--radius-md)] border border-border bg-surface text-xs font-medium text-ink hover:bg-bg"
                >
                  <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('কল করুন', 'Call')}
                </a>
              </div>

              {/* Message timeline */}
              <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 max-h-[400px]">
                <ol className="relative border-l border-border ml-1.5 space-y-3">
                  {activeThread.items.map((item) => {
                    const log = item.log;
                    const meta = PREVIEW_STATUS_META[log.status];
                    return (
                      <li key={log.id} className="relative pl-5">
                        <span className="absolute -left-[5px] top-3.5 w-2.5 h-2.5 rounded-full bg-muted" aria-hidden="true" />
                        <div className="border border-border rounded-[var(--radius-md)] bg-bg p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-[11px] text-muted">
                              <MessageSquare className="w-3 h-3" aria-hidden="true" />
                              <span>{log.channel}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono">{log.orderNo}</span>
                            </span>
                            <Badge status={meta.badge}>{bn ? meta.bn : meta.en}</Badge>
                          </div>
                          <p className="mt-2 whitespace-pre-wrap break-words text-[13px] leading-snug text-ink">{log.renderedMessage}</p>
                          <p className="mt-1.5 text-[10px] text-muted tabular-nums text-right">{formatLocaleDateTime(log.createdAt, locale)}</p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>
            </>
          ) : activeSimItem ? (
            <>
              {/* Android SIM outbox detail */}
              <div className="flex items-center gap-3 px-4 py-3 border-b border-border bg-bg/50">
                <span className="w-10 h-10 shrink-0 rounded-[var(--radius-md)] border border-border bg-surface text-ink flex items-center justify-center">
                  <Smartphone className="w-5 h-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-ink">Android SIM</p>
                  <p className="text-[11px] text-muted font-mono truncate">{activeSimItem.id}</p>
                </div>
                <Badge status={activeSimItem.status === 'delivered' || activeSimItem.status === 'sent' ? 'success' : activeSimItem.status === 'failed' ? 'danger' : activeSimItem.status === 'unknown' ? 'warning' : 'neutral'}>
                  {bn ? SMS_STATUS_META[activeSimItem.status].bn : SMS_STATUS_META[activeSimItem.status].en}
                </Badge>
              </div>
              <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 max-h-[400px]">
                {activeSimItem.status === 'unknown' && (
                  <div role="alert" className="mb-3 rounded-[var(--radius-md)] border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-[11px] px-3 py-2 flex items-start gap-2">
                    <HelpCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                    <span>{t('ফলাফল অনিশ্চিত (timeout/409/5xx)। স্বয়ংক্রিয় পুনঃপ্রচেষ্টা নেই; Messaging Hub থেকে বাস্তব অবস্থা যাচাই করুন।', 'Outcome unknown (timeout/409/5xx). There is no automatic retry; verify the real state in Messaging Hub.')}</span>
                  </div>
                )}
                <ol className="relative border-l border-border ml-1.5 pl-5 space-y-4">
                  {activeSimItem.history.map((entry, idx) => {
                    const meta = SMS_STATUS_META[entry.status] ?? SMS_STATUS_META.unknown;
                    const Icon = meta.icon;
                    return (
                      <li key={`${entry.at}-${idx}`} className="relative">
                        <span className="absolute -left-[27px] top-0.5 w-5 h-5 rounded-full bg-surface border border-border flex items-center justify-center">
                          <Icon className="w-3 h-3 text-ink" aria-hidden="true" />
                        </span>
                        <p className="text-xs font-semibold text-ink">{bn ? meta.bn : meta.en}</p>
                        <p className="text-[10px] text-muted tabular-nums">{formatLocaleDateTime(entry.at, locale)}{entry.reason ? ` · ${entry.reason}` : ''}</p>
                      </li>
                    );
                  })}
                </ol>
                <p className="mt-4 text-[10px] text-muted">
                  {t('গোপনীয়তা: ফোন নম্বর ও মেসেজের লেখা কখনো সংরক্ষিত হয় না — শুধু অবস্থা ও সময় লগ থাকে।', 'Privacy: phone number and message text are never persisted — only status and timestamps are logged.')}
                </p>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <Inbox className="w-10 h-10 text-muted mb-3" aria-hidden="true" />
              <p className="text-sm font-semibold text-ink">{t('কথোপকথন বেছে নিন', 'Pick a conversation')}</p>
              <p className="text-[11px] text-muted mt-1 max-w-xs">{t('বাম পাশের তালিকা থেকে প্রিভিউ বা Android SIM এন্ট্রি সিলেক্ট করুন।', 'Select a preview conversation or Android SIM entry from the left list.')}</p>
            </div>
          )}

          {/* Composer — the one place to compose and send a custom message */}
          <div className="border-t border-border bg-bg/40 px-4 py-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="history-compose-phone" className="text-[11px] font-semibold text-ink">
                {t('যে নম্বরে পাঠাবেন', 'Send to number')}
              </label>
              <span className="text-[10px] text-muted tabular-nums">{formatLocaleNumber(draft.length, locale)}/1200</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-2">
              <input
                id="history-compose-phone"
                type="tel"
                inputMode="numeric"
                value={composePhone}
                onChange={(e) => changePhone(e.target.value)}
                placeholder="01XXXXXXXXX"
                className="min-h-[44px] px-3 rounded-[var(--radius-md)] border border-border bg-surface text-base md:text-sm text-ink font-mono tabular-nums focus:outline-none focus:border-ink"
              />
              <label className="sr-only" htmlFor="history-composer">{t('মেসেজ লিখুন', 'Type a message')}</label>
              <textarea
                id="history-composer"
                value={draft}
                onChange={(e) => changeDraft(e.target.value)}
                rows={2}
                maxLength={1200}
                placeholder={t('মেসেজ লিখুন…', 'Type a message…')}
                className="min-h-[44px] px-3 py-2.5 rounded-[var(--radius-md)] border border-border bg-surface text-base md:text-sm text-ink focus:outline-none focus:border-ink resize-y"
              />
            </div>
            {isSuperAdmin && <label className="block text-xs text-ink" htmlFor="history-consent-evidence">
              {t('SIM মেসেজের জন্য প্রাপকের সম্মতির উৎস', 'Recipient consent source for SIM sending')}
              <input id="history-consent-evidence" type="text" value={consentEvidence} maxLength={300}
                onChange={(event) => { if (!outcomeUnknown) requestKey.current = null; setConsentEvidence(event.target.value); setConfirmSend(false); }}
                placeholder={t('যেমন: অর্ডার ফর্মে সম্মতি', 'For example: consent recorded on order form')}
                className="w-full min-h-[44px] px-3 rounded-[var(--radius-md)] border border-border bg-surface text-base md:text-sm text-ink" />
            </label>}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[10px] text-muted max-w-md">{composerStatus}</p>
              <div className="flex flex-wrap items-center gap-1.5">
                <a href={appLinks?.whatsapp} target="_blank" rel="noopener noreferrer" aria-disabled={!appLinks}
                  onClick={(event) => { if (!appLinks) event.preventDefault(); }}
                  className={`inline-flex min-h-[44px] items-center gap-2 px-3 rounded-[var(--radius-md)] border border-border bg-surface text-xs font-medium text-ink ${!appLinks ? 'opacity-50 cursor-not-allowed' : 'hover:bg-bg'}`}>
                  <MessageSquare className="w-4 h-4" aria-hidden="true" />
                  WhatsApp
                </a>
                <a href={appLinks?.sms} aria-disabled={!appLinks}
                  onClick={(event) => { if (!appLinks) event.preventDefault(); }}
                  className={`inline-flex min-h-[44px] items-center gap-2 px-3 rounded-[var(--radius-md)] border border-border bg-surface text-xs font-medium text-ink ${!appLinks ? 'opacity-50 cursor-not-allowed' : 'hover:bg-bg'}`}>
                  <Smartphone className="w-4 h-4" aria-hidden="true" />
                  {t('SMS অ্যাপ', 'SMS app')}
                </a>
                <Button type="button" size="sm" variant="outline" onClick={() => void copyDraft()}>
                  {copied ? <Check className="w-4 h-4 text-success" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}
                  {copied ? t('কপি হয়েছে', 'Copied') : t('কপি', 'Copy')}
                </Button>
                {outcomeUnknown && <Button type="button" size="sm" variant="outline" onClick={() => void loadGateway()}>
                  {t('আউটবক্স যাচাই করুন', 'Check outbox')}
                </Button>}
                {outcomeUnknown && <Button type="button" size="sm" variant="outline" onClick={acknowledgeUnknown}>
                  {t('যাচাই শেষে নতুন বার্তা শুরু', 'Start new message after verification')}
                </Button>}
                {isSuperAdmin ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    onClick={() => setConfirmSend(true)}
                    isLoading={sendBusy}
                    disabled={sendBusy || outcomeUnknown || !appLinks || !gateway?.configured || gateway.stopped || consentEvidence.trim().length < 5}
                    aria-label={t('SIM দিয়ে পাঠান (Android)', 'Send via SIM (Android)')}
                  >
                    {!sendBusy && <Send className="w-4 h-4" aria-hidden="true" />}
                    {t('SIM দিয়ে পাঠান', 'Send via SIM')}
                  </Button>
                ) : (
                  <span className="text-[10px] text-muted">{t('মেসেজ পাঠানো শুধু Super Admin করতে পারেন।', 'Sending is Super Admin only.')}</span>
                )}
              </div>
            </div>
            {confirmSend && <div role="group" aria-label={t('SIM পাঠানোর নিশ্চয়তা', 'Confirm SIM send')} className="rounded-[var(--radius-md)] border border-warning bg-surface p-3 space-y-2 text-xs text-ink">
              <p>{t(`এই বার্তাটি ${composeTarget.local} নম্বরে SIM দিয়ে পাঠানোর চেষ্টা করবেন?`, `Attempt to send this message to ${composeTarget.local} via SIM?`)}</p>
              <p className="whitespace-pre-wrap break-words max-h-24 overflow-y-auto">{draft.trim()}</p>
              <p>{t('সম্মতির উৎস:', 'Consent source:')} {consentEvidence.trim()}</p>
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setConfirmSend(false)}>{t('বাতিল', 'Cancel')}</Button>
                <Button type="button" size="sm" variant="primary" disabled={sendBusy} onClick={() => void handleSend()}>{t('পাঠানোর চেষ্টা নিশ্চিত করুন', 'Confirm send attempt')}</Button>
              </div>
            </div>}
            {isIos && <p className="text-[11px] text-muted">{t('iPhone-এ SMS অ্যাপ লেখাটি স্বয়ংক্রিয়ভাবে নিতে পারে না। আগে কপি করুন, তারপর SMS অ্যাপে পেস্ট করে পাঠান।', 'On iPhone, the SMS app cannot prefill the message. Copy it first, then paste and send in Messages.')}</p>}
            {sendNotice && (
              <p role="status" className={`text-[11px] font-medium ${sendNotice.tone === 'success' ? 'text-success' : 'text-danger'}`}>
                {sendNotice.text}
              </p>
            )}
          </div>
        </div>
      </div>
      {!isSuperAdmin && (
        <p className="text-[10px] text-muted">
          {t('Android SIM আউটবক্স দেখা ও SIM দিয়ে পাঠানো শুধু Super Admin-এর জন্য।', 'The Android SIM outbox and SIM sending are Super Admin only.')}
        </p>
      )}
    </div>
  );
}
