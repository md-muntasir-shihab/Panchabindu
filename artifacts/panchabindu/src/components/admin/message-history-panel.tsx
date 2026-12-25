'use client';

import * as React from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Ban,
  Check,
  CheckCheck,
  Clock3,
  Copy,
  CornerDownLeft,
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
  orderNo?: string;
  eventKey?: string;
  primaryChannel?: 'android_gateway' | 'http_provider';
  channelUsed?: 'android_gateway' | 'http_provider' | null;
  fallbackUsed?: boolean;
  primaryFailedReason?: string | null;
  providerMessageId?: string | null;
  history: SmsHistoryEntry[];
}

interface SmsAttemptTrace {
  channel: 'android_gateway' | 'http_provider';
  role: 'primary' | 'fallback' | 'direct_test';
  attemptedAt: string;
  durationMs: number;
  ok: boolean;
  httpStatus?: number;
  providerMessageId?: string;
  errorEn?: string;
}

interface SmsDeliveryLogItem {
  id: string;
  outboxId?: string;
  orderNo: string;
  eventKey: string;
  recipientMasked: string;
  primaryChannel: 'android_gateway' | 'http_provider';
  channelUsed: 'android_gateway' | 'http_provider' | null;
  fallbackUsed: boolean;
  primaryFailedReason: string | null;
  status: 'accepted' | 'sent' | 'failed' | 'unknown';
  providerMessageId: string | null;
  errorEn: string | null;
  attempts: SmsAttemptTrace[];
  createdAt: string;
}

interface GatewayState {
  configured: boolean;
  httpProviderConfigured: boolean;
  anyChannelReady: boolean;
  stopped: boolean;
  automaticEnabled: boolean;
  primaryChannel: 'android_gateway' | 'http_provider';
}

type ChannelFilter = 'all' | 'sim' | 'delivery' | 'preview';
type StatusFilter = 'all' | 'served' | 'pending' | 'issues' | 'preview';
type Selection =
  | { kind: 'thread'; key: string }
  | { kind: 'sim'; id: string }
  | { kind: 'delivery'; id: string };

const SMS_STATUS_META: Record<SmsStatus, { bn: string; en: string; cls: string; badge: 'neutral' | 'success' | 'warning' | 'danger' | 'info'; icon: React.ComponentType<{ className?: string }> }> = {
  queued: { bn: 'অপেক্ষমাণ', en: 'Queued', cls: 'bg-surface text-muted border-border', badge: 'neutral', icon: Clock3 },
  dispatching: { bn: 'পাঠানো হচ্ছে', en: 'Dispatching', cls: 'bg-surface text-ink border-border', badge: 'info', icon: Loader2 },
  accepted: { bn: 'গেটওয়ে গ্রহণ', en: 'Accepted', cls: 'bg-success/10 text-success border-success/30', badge: 'info', icon: CheckCheck },
  sent: { bn: 'গেটওয়ে থেকে পাঠানো', en: 'Sent', cls: 'bg-success/10 text-success border-success/30', badge: 'success', icon: CheckCheck },
  delivered: { bn: 'ডেলিভারি সম্পন্ন', en: 'Delivered', cls: 'bg-success/15 text-success border-success/40', badge: 'success', icon: CheckCheck },
  failed: { bn: 'ব্যর্থ', en: 'Failed', cls: 'bg-danger/10 text-danger border-danger/30', badge: 'danger', icon: XCircle },
  cancelled: { bn: 'বাতিল', en: 'Cancelled', cls: 'bg-surface text-muted border-border', badge: 'neutral', icon: Ban },
  unknown: { bn: 'অনিশ্চিত', en: 'Unknown', cls: 'bg-warning/15 text-warning border-warning/40', badge: 'warning', icon: HelpCircle },
};

const PREVIEW_STATUS_META: Record<MessageDispatchLogRecord['status'], { bn: string; en: string; badge: 'neutral' | 'success' | 'warning' | 'danger' | 'info' }> = {
  ready_deep_link: { bn: 'প্রিভিউ (পাঠানো হয়নি)', en: 'Preview / Handoff', badge: 'info' },
  sent: { bn: 'পুরোনো রেকর্ড: পাঠানো', en: 'Sent (legacy/gw)', badge: 'success' },
  blocked_not_connected: { bn: 'সংযোগ নেই / ব্যর্থ', en: 'Blocked / Failed', badge: 'warning' },
};

const EVENT_LABEL_MAP: Record<string, { bn: string; en: string }> = {
  ORDER_CONFIRMED: { bn: 'অর্ডার কনফার্ম', en: 'Order confirmed' },
  ADVANCE_REMINDER: { bn: 'অ্যাডভান্স রিমাইন্ডার', en: 'Advance reminder' },
  ORDER_PACKED: { bn: 'প্যাকিং সম্পন্ন', en: 'Order packed' },
  ORDER_SHIPPED: { bn: 'কুরিয়ারে হস্তান্তর', en: 'Order shipped' },
  OUT_FOR_DELIVERY: { bn: 'ডেলিভারির পথে', en: 'Out for delivery' },
  ORDER_DELIVERED: { bn: 'ডেলিভারি সম্পন্ন', en: 'Order delivered' },
  DELIVERY_DELAYED: { bn: 'ডেলিভারি বিলম্ব', en: 'Delivery delayed' },
  RETURN_INITIATED: { bn: 'রিটার্ন শুরু', en: 'Return initiated' },
  PAYOUT_APPROVED_PAID: { bn: 'পেআউট সম্পন্ন', en: 'Payout paid' },
  TEST_SMS: { bn: 'টেস্ট SMS', en: 'Test SMS' },
  MANUAL_SMS: { bn: 'ম্যানুয়াল SMS', en: 'Manual SMS' },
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
  latestChannel: string;
  problemCount: number;
  gatewayCount: number;
  previewCount: number;
}

function estimateSmsSegments(text: string): { segments: number; encoding: 'GSM' | 'Unicode' } {
  if (!text) return { segments: 0, encoding: 'GSM' };
  const isUnicode = /[^\x20-\x7E\r\n]/.test(text);
  const singleLimit = isUnicode ? 70 : 160;
  const multiLimit = isUnicode ? 67 : 153;
  return {
    segments: text.length <= singleLimit ? 1 : Math.ceil(text.length / multiLimit),
    encoding: isUnicode ? 'Unicode' : 'GSM',
  };
}

function formatChannelName(ch: 'android_gateway' | 'http_provider' | null | undefined, bn: boolean): string {
  if (ch === 'android_gateway') return bn ? 'Android SIM' : 'Android SIM';
  if (ch === 'http_provider') return bn ? 'HTTP SMS' : 'HTTP SMS';
  return bn ? 'কোনোটি নয়' : 'None';
}

function resolveLogBadge(log: MessageDispatchLogRecord, bn: boolean): { label: string; status: 'neutral' | 'success' | 'warning' | 'danger' | 'info' } {
  if (log.gatewayStatus) {
    const gm = SMS_STATUS_META[log.gatewayStatus];
    if (gm) return { label: bn ? gm.bn : gm.en, status: gm.badge };
  }
  const pm = PREVIEW_STATUS_META[log.status];
  if (log.status === 'sent' && (log.channel === 'Android SIM Gateway' || log.channel === 'HTTP SMS')) {
    return { label: bn ? 'গেটওয়ে গ্রহণ' : 'Gateway sent', status: 'success' };
  }
  return { label: bn ? pm.bn : pm.en, status: pm.badge };
}

function matchesStatusFilter(log: MessageDispatchLogRecord, statusFilter: StatusFilter): boolean {
  if (statusFilter === 'all') return true;
  if (statusFilter === 'served') {
    return (
      log.gatewayStatus === 'accepted' ||
      log.gatewayStatus === 'sent' ||
      log.gatewayStatus === 'delivered' ||
      (log.status === 'sent' && !log.gatewayStatus)
    );
  }
  if (statusFilter === 'pending') {
    return log.gatewayStatus === 'queued' || log.gatewayStatus === 'dispatching';
  }
  if (statusFilter === 'issues') {
    return (
      log.status === 'blocked_not_connected' ||
      log.gatewayStatus === 'failed' ||
      log.gatewayStatus === 'unknown' ||
      log.gatewayStatus === 'cancelled'
    );
  }
  return log.status === 'ready_deep_link';
}

export function MessageHistoryPanel({
  locale,
  isSuperAdmin,
  messageLogs,
  inquiries,
  composeRequest = null,
  onRefreshWorkspace,
}: {
  locale: 'bn' | 'en';
  isSuperAdmin: boolean;
  messageLogs: MessageDispatchLogRecord[];
  inquiries: CustomerInquiryRecord[];
  composeRequest?: { phone: string; text: string } | null;
  onRefreshWorkspace?: () => Promise<void>;
}) {
  const bn = locale === 'bn';
  const t = React.useCallback((b: string, e: string) => (bn ? b : e), [bn]);

  const [gateway, setGateway] = React.useState<GatewayState | null>(null);
  const [outbox, setOutbox] = React.useState<SmsOutboxItem[]>([]);
  const [deliveryLogs, setDeliveryLogs] = React.useState<SmsDeliveryLogItem[]>([]);
  const [outboxLoading, setOutboxLoading] = React.useState(false);
  const [outboxError, setOutboxError] = React.useState('');

  const [filter, setFilter] = React.useState<ChannelFilter>('all');
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>('all');
  const [query, setQuery] = React.useState('');
  const [selection, setSelection] = React.useState<Selection | null>(null);

  const [composePhone, setComposePhone] = React.useState('');
  const [composeOrderNo, setComposeOrderNo] = React.useState('');
  const [draft, setDraft] = React.useState('');
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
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
        httpProviderConfigured?: boolean;
        anyChannelReady?: boolean;
        stopped?: boolean;
        automaticEnabled?: boolean;
        routing?: { primaryChannel?: 'android_gateway' | 'http_provider' };
        messages?: SmsOutboxItem[];
        deliveryLogs?: SmsDeliveryLogItem[];
      };
      if (!res.ok || !data.success) throw new Error('load failed');
      const configured = data.configured === true;
      const httpProviderConfigured = data.httpProviderConfigured === true;
      setGateway({
        configured,
        httpProviderConfigured,
        anyChannelReady: data.anyChannelReady === true || configured,
        stopped: data.stopped === true,
        automaticEnabled: data.automaticEnabled === true,
        primaryChannel: data.routing?.primaryChannel === 'http_provider' ? 'http_provider' : 'android_gateway',
      });
      setOutbox(Array.isArray(data.messages) ? data.messages : []);
      setDeliveryLogs(Array.isArray(data.deliveryLogs) ? data.deliveryLogs : []);
    } catch {
      setOutboxError(
        t(
          'গেটওয়ে আউটবক্স ও ডেলিভারি লগ লোড করা যায়নি। আবার চেষ্টা করুন।',
          'Could not load the gateway outbox and delivery logs. Please retry.'
        )
      );
    } finally {
      setOutboxLoading(false);
    }
  }, [isSuperAdmin, t]);

  React.useEffect(() => {
    void loadGateway();
  }, [loadGateway]);

  const handleRefreshAll = async () => {
    await Promise.all([
      loadGateway(),
      onRefreshWorkspace ? onRefreshWorkspace() : Promise.resolve(),
    ]);
  };

  React.useEffect(() => {
    if (!composeRequest || unknownRequestKey.current) return;
    setComposePhone(composeRequest.phone);
    setDraft(composeRequest.text);
    requestKey.current = null;
    setSendNotice(null);
    setConfirmSend(false);
    setCopiedId(null);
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
      if (!matchesStatusFilter(log, statusFilter)) continue;
      const { local, e164 } = normalizeBdPhone(log.recipientPhone);
      if (!local || !e164) continue;
      const existing = map.get(local);
      const entry: ThreadItem = { at: log.createdAt, log };
      const isProblem =
        log.status === 'blocked_not_connected' ||
        log.gatewayStatus === 'failed' ||
        log.gatewayStatus === 'unknown';
      const isGateway = log.channel === 'Android SIM Gateway' || log.channel === 'HTTP SMS';
      const isPreview = log.status === 'ready_deep_link';
      if (existing) {
        existing.items.push(entry);
        if (log.orderNo && !existing.orderNos.includes(log.orderNo)) existing.orderNos.push(log.orderNo);
        if (existing.latestAt <= log.createdAt) {
          existing.latestAt = log.createdAt;
          existing.latestChannel = log.channel;
        }
        existing.problemCount += isProblem ? 1 : 0;
        existing.gatewayCount += isGateway ? 1 : 0;
        existing.previewCount += isPreview ? 1 : 0;
      } else {
        map.set(local, {
          key: local,
          phoneLocal: local,
          phoneE164: e164,
          displayName: nameByPhone.get(local) ?? null,
          orderNos: log.orderNo ? [log.orderNo] : [],
          items: [entry],
          latestAt: log.createdAt,
          latestChannel: log.channel,
          problemCount: isProblem ? 1 : 0,
          gatewayCount: isGateway ? 1 : 0,
          previewCount: isPreview ? 1 : 0,
        });
      }
    }
    const out: Thread[] = [];
    for (const thread of map.values()) {
      thread.items.sort((a, b) => a.at.localeCompare(b.at));
      thread.orderNos = thread.orderNos.slice(0, 8);
      out.push(thread);
    }
    out.sort((a, b) => b.latestAt.localeCompare(a.latestAt));
    return out;
  }, [messageLogs, nameByPhone, statusFilter]);

  const filteredThreads = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter((thread) => {
      const haystack = [
        thread.phoneLocal,
        thread.phoneE164,
        thread.displayName ?? '',
        ...thread.orderNos,
        ...thread.items.map((item) => `${item.log.renderedMessage} ${item.log.channel} ${item.log.eventKey} ${item.log.providerMessageId ?? ''}`),
      ].join(' ').toLowerCase();
      return haystack.includes(q);
    });
  }, [threads, query]);

  const filteredSim = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...outbox].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return sorted.filter((item) => {
      if (statusFilter === 'served' && !['accepted', 'sent', 'delivered'].includes(item.status)) return false;
      if (statusFilter === 'pending' && !['queued', 'dispatching'].includes(item.status)) return false;
      if (statusFilter === 'issues' && !['failed', 'unknown', 'cancelled'].includes(item.status)) return false;
      if (statusFilter === 'preview') return false;
      if (!q) return true;
      return (
        item.id.toLowerCase().includes(q) ||
        item.status.includes(q) ||
        (item.orderNo ?? '').toLowerCase().includes(q) ||
        (item.eventKey ?? '').toLowerCase().includes(q) ||
        item.history.some((h) => h.reason.toLowerCase().includes(q))
      );
    });
  }, [outbox, query, statusFilter]);

  const filteredDelivery = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return deliveryLogs.filter((item) => {
      if (statusFilter === 'served' && !['accepted', 'sent'].includes(item.status)) return false;
      if (statusFilter === 'pending') return false;
      if (statusFilter === 'issues' && !['failed', 'unknown'].includes(item.status)) return false;
      if (statusFilter === 'preview') return false;
      if (!q) return true;
      return (
        item.orderNo.toLowerCase().includes(q) ||
        item.eventKey.toLowerCase().includes(q) ||
        item.recipientMasked.toLowerCase().includes(q) ||
        (item.providerMessageId ?? '').toLowerCase().includes(q) ||
        (item.errorEn ?? '').toLowerCase().includes(q)
      );
    });
  }, [deliveryLogs, query, statusFilter]);

  const visibleSelection =
    selection?.kind === 'thread'
      ? (filter === 'all' || filter === 'preview') && filteredThreads.some((thread) => thread.key === selection.key)
      : selection?.kind === 'sim'
        ? (filter === 'all' || filter === 'sim') && filteredSim.some((item) => item.id === selection.id)
        : selection?.kind === 'delivery'
          ? (filter === 'all' || filter === 'delivery') && filteredDelivery.some((item) => item.id === selection.id)
          : false;

  const activeSelection: Selection | null =
    (visibleSelection ? selection : null) ??
    ((filter === 'all' || filter === 'preview') && filteredThreads[0]
      ? { kind: 'thread', key: filteredThreads[0].key }
      : (filter === 'all' || filter === 'sim') && filteredSim[0]
        ? { kind: 'sim', id: filteredSim[0].id }
        : (filter === 'all' || filter === 'delivery') && filteredDelivery[0]
          ? { kind: 'delivery', id: filteredDelivery[0].id }
          : null);

  const activeThread =
    activeSelection?.kind === 'thread'
      ? threads.find((thread) => thread.key === activeSelection.key) ?? null
      : null;

  React.useEffect(() => {
    if (!composeRequest && !composePhone && activeThread) {
      setComposePhone(activeThread.phoneLocal);
      if (!composeOrderNo && activeThread.orderNos[0]) {
        setComposeOrderNo(activeThread.orderNos[0]);
      }
    }
  }, [activeThread, composeOrderNo, composePhone, composeRequest]);

  const activeSimItem =
    activeSelection?.kind === 'sim'
      ? outbox.find((item) => item.id === activeSelection.id) ?? null
      : null;

  const activeDeliveryItem =
    activeSelection?.kind === 'delivery'
      ? deliveryLogs.find((item) => item.id === activeSelection.id) ?? null
      : null;

  const stats = React.useMemo(() => {
    const uniquePhones = new Set<string>();
    let previewCount = 0;
    let gatewaySentLogs = 0;
    let issueLogs = 0;
    let fallbackCount = 0;
    for (const log of messageLogs) {
      const { local } = normalizeBdPhone(log.recipientPhone);
      if (local) uniquePhones.add(local);
      if (log.status === 'ready_deep_link') previewCount++;
      if (log.fallbackUsed) fallbackCount++;
      if (
        log.gatewayStatus === 'accepted' ||
        log.gatewayStatus === 'sent' ||
        log.gatewayStatus === 'delivered' ||
        (log.status === 'sent' && (log.channel === 'Android SIM Gateway' || log.channel === 'HTTP SMS'))
      ) {
        gatewaySentLogs++;
      }
      if (
        log.status === 'blocked_not_connected' ||
        log.gatewayStatus === 'failed' ||
        log.gatewayStatus === 'unknown'
      ) {
        issueLogs++;
      }
    }
    const simQueued = outbox.filter((i) => i.status === 'queued' || i.status === 'dispatching').length;
    const simServed = outbox.filter((i) => ['accepted', 'sent', 'delivered'].includes(i.status)).length;
    const simIssues = outbox.filter((i) => i.status === 'failed' || i.status === 'unknown').length;
    return {
      uniquePhones: uniquePhones.size,
      totalLogs: messageLogs.length,
      previewCount,
      gatewayServed: Math.max(gatewaySentLogs, simServed),
      pendingAndIssues: simQueued + Math.max(issueLogs, simIssues),
      simQueued,
      simIssues: Math.max(issueLogs, simIssues),
      fallbackCount,
      simTotal: outbox.length,
      deliveryTotal: deliveryLogs.length,
    };
  }, [messageLogs, outbox, deliveryLogs]);

  const composeTarget = normalizeBdPhone(composePhone);
  const appLinks = composeTarget.local ? messageAppLinks(composeTarget.local, draft, isIos) : null;
  const smsMeta = estimateSmsSegments(draft);
  const gatewayReady = Boolean(gateway?.anyChannelReady && !gateway.stopped);

  const changeDraft = (value: string) => {
    if (!outcomeUnknown) requestKey.current = null;
    setDraft(value);
    setSendNotice(null);
    setConfirmSend(false);
  };
  const changePhone = (value: string) => {
    if (!outcomeUnknown) requestKey.current = null;
    setComposePhone(value);
    setSendNotice(null);
    setConfirmSend(false);
  };

  const copyText = async (text: string, id: string, silentNotice = false) => {
    if (!text.trim()) {
      if (!silentNotice) setSendNotice({ tone: 'error', text: t('প্রথমে মেসেজ লিখুন।', 'Type a message first.') });
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2500);
      if (!silentNotice) {
        setSendNotice({ tone: 'success', text: t('কপি হয়েছে; পাঠানো হয়নি।', 'Copied; it has not been sent.') });
      }
    } catch {
      if (!silentNotice) {
        setSendNotice({ tone: 'error', text: t('কপি করা যায়নি; লেখা নির্বাচন করে কপি করুন।', 'Copy failed; select and copy manually.') });
      }
    }
  };

  const logComposerHandoff = (channel: 'wa_me' | 'sms_app' | 'copy_clipboard') => {
    const orderNo = composeOrderNo.trim();
    if (!orderNo || !composeTarget.e164 || !draft.trim()) return;
    void adminFetch('/api/admin/workspace', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        operation: 'record_dispatched_message',
        orderNo,
        eventKey: 'ORDER_CONFIRMED',
        channel,
        recipientPhone: composeTarget.e164,
        messageText: draft.trim(),
      }),
    })
      .then((res) => (res.ok && onRefreshWorkspace ? onRefreshWorkspace() : undefined))
      .catch(() => undefined);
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
      setSendNotice({ tone: 'error', text: t('SIM থেকে পাঠানোর আগে সম্মতির উৎস লিখুন (কমপক্ষে ৫ অক্ষর)।', 'Record recipient consent source before sending (at least 5 characters).') });
      return;
    }
    if (!confirmSend || outcomeUnknown || !gatewayReady) return;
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
          ...(composeOrderNo.trim() ? { orderNo: composeOrderNo.trim(), eventKey: 'MANUAL_SMS' } : {}),
        }),
      });
      const queueData = (await queueRes.json()) as { success?: boolean; code?: string; message?: { id?: string } };
      if (!queueRes.ok || !queueData.success || !queueData.message?.id) {
        setSendNotice({ tone: 'error', text: t(`Queue হয়নি (${queueData.code ?? queueRes.status})।`, `Could not queue (${queueData.code ?? queueRes.status}).`) });
        if (queueRes.status >= 500) {
          unknownRequestKey.current = requestKey.current;
          setOutcomeUnknown(true);
        }
        return;
      }
      const dispatchRes = await adminFetch('/api/admin/sms-gateway/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: queueData.message.id }),
      });
      const dispatchData = (await dispatchRes.json()) as {
        success?: boolean;
        code?: string;
        message?: { status?: SmsStatus };
        dispatchResult?: { status?: SmsStatus; channelUsed?: 'android_gateway' | 'http_provider' | null; fallbackUsed?: boolean };
      };
      if (!dispatchRes.ok || !dispatchData.success) {
        unknownRequestKey.current = requestKey.current;
        setOutcomeUnknown(true);
        setSendNotice({
          tone: 'error',
          text: t(
            `ফলাফল অনিশ্চিত (${dispatchData.code ?? dispatchRes.status}) — আউটবক্সে অবস্থা যাচাই করুন।`,
            `Outcome unclear (${dispatchData.code ?? dispatchRes.status}) — verify status in the outbox before retrying.`
          ),
        });
        await handleRefreshAll();
        return;
      }
      requestKey.current = null;
      setDraft('');
      setConsentEvidence('');
      const finalStatus = dispatchData.dispatchResult?.status ?? dispatchData.message?.status ?? 'accepted';
      const usedChannel = formatChannelName(dispatchData.dispatchResult?.channelUsed, bn);
      setSendNotice({
        tone: 'success',
        text: t(
          `গেটওয়ে অবস্থা: ${finalStatus} (${usedChannel}${dispatchData.dispatchResult?.fallbackUsed ? ' · ফলব্যাক' : ''}) — গ্রহণ মানে ডেলিভারি নয়।`,
          `Gateway status: ${finalStatus} (${usedChannel}${dispatchData.dispatchResult?.fallbackUsed ? ' · fallback' : ''}) — acceptance is not delivery.`
        ),
      });
      await handleRefreshAll();
    } catch {
      unknownRequestKey.current = requestKey.current;
      setOutcomeUnknown(true);
      setSendNotice({
        tone: 'error',
        text: t('ফলাফল অনিশ্চিত। আউটবক্সে অবস্থা যাচাই না করে আবার পাঠাবেন না।', 'Outcome unknown. Check the outbox before attempting another send.'),
      });
    } finally {
      setSendBusy(false);
    }
  };

  const selectThread = (thread: Thread) => {
    setSelection({ kind: 'thread', key: thread.key });
    changePhone(thread.phoneE164 ?? thread.phoneLocal);
    if (thread.orderNos[0]) setComposeOrderNo(thread.orderNos[0]);
  };

  const acknowledgeUnknown = () => {
    unknownRequestKey.current = null;
    requestKey.current = null;
    setOutcomeUnknown(false);
    setDraft('');
    setConsentEvidence('');
    setSendNotice(null);
  };

  const loadIntoComposer = (log: MessageDispatchLogRecord) => {
    const { local, e164 } = normalizeBdPhone(log.recipientPhone);
    changePhone(e164 || local || log.recipientPhone);
    setComposeOrderNo(log.orderNo || '');
    changeDraft(log.renderedMessage.replace(/\[tracking link redacted\]/g, '').trim());
    document.getElementById('history-composer')?.focus();
  };

  const renderThreadRow = (thread: Thread) => {
    const active = activeSelection?.kind === 'thread' && activeSelection.key === thread.key;
    const lastLog = thread.items[thread.items.length - 1]?.log;
    return (
      <button
        key={thread.key}
        type="button"
        onClick={() => selectThread(thread)}
        className={`w-full text-left px-3 py-3 flex items-start gap-2.5 transition-colors cursor-pointer ${
          active ? 'bg-bg border-l-2 border-l-ink' : 'hover:bg-bg/60 border-l-2 border-l-transparent'
        }`}
      >
        <MessageAvatar label={thread.displayName ?? thread.phoneLocal.slice(-3)} size="sm" />
        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="flex items-center justify-between gap-1.5">
            <span className="text-xs font-semibold text-ink truncate">
              {thread.displayName ?? <span className="font-mono">{thread.phoneLocal}</span>}
            </span>
            <span className="text-[10px] text-muted tabular-nums shrink-0">
              {formatLocaleDateTime(thread.latestAt, locale).split(',')[0]}
            </span>
          </span>
          {thread.displayName && (
            <span className="block text-[10px] font-mono text-muted tabular-nums">
              {thread.phoneLocal}
            </span>
          )}
          <span className="block text-[11px] text-ink/80 truncate">
            {lastLog?.renderedMessage || '—'}
          </span>
          <span className="flex flex-wrap items-center gap-1 pt-0.5">
            {thread.orderNos.slice(0, 2).map((ord) => (
              <span key={ord} className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[9px] text-muted">
                {ord}
              </span>
            ))}
            {thread.orderNos.length > 2 && (
              <span className="text-[9px] text-muted">+{thread.orderNos.length - 2}</span>
            )}
            <span className="ml-auto inline-flex items-center gap-1 text-[10px] text-muted tabular-nums">
              {formatLocaleNumber(thread.items.length, locale)} {t('মেসেজ', 'msgs')}
              {thread.problemCount > 0 && (
                <Badge status="warning">{thread.problemCount}</Badge>
              )}
            </span>
          </span>
        </span>
      </button>
    );
  };

  const renderSimRow = (item: SmsOutboxItem) => {
    const meta = SMS_STATUS_META[item.status] ?? SMS_STATUS_META.unknown;
    const Icon = meta.icon;
    const activeRow = activeSelection?.kind === 'sim' && activeSelection.id === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => setSelection({ kind: 'sim', id: item.id })}
        className={`w-full text-left px-3 py-2.5 flex items-center gap-2.5 transition-colors cursor-pointer ${
          activeRow ? 'bg-bg border-l-2 border-l-ink' : 'hover:bg-bg/60 border-l-2 border-l-transparent'
        }`}
      >
        <span className={`w-9 h-9 shrink-0 rounded-[var(--radius-md)] border flex items-center justify-center ${meta.cls}`}>
          <Icon className="w-4 h-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-semibold text-ink truncate">
            {item.orderNo ? <span className="font-mono">{item.orderNo}</span> : t('Android SIM', 'Android SIM')}
            <span className="text-muted font-normal font-mono"> · {item.id.slice(0, 6)}</span>
          </span>
          <span className="block text-[10px] text-muted tabular-nums truncate">
            {formatChannelName(item.channelUsed ?? item.primaryChannel, bn)}
            {item.fallbackUsed ? ` · ${t('ফলব্যাক', 'fallback')}` : ''} · {formatLocaleDateTime(item.createdAt, locale)}
          </span>
        </span>
        <Badge status={meta.badge}>{bn ? meta.bn : meta.en}</Badge>
      </button>
    );
  };

  const renderDeliveryRow = (item: SmsDeliveryLogItem) => {
    const activeRow = activeSelection?.kind === 'delivery' && activeSelection.id === item.id;
    const statusBadge: 'success' | 'danger' | 'warning' | 'info' =
      item.status === 'sent' ? 'success' : item.status === 'accepted' ? 'info' : item.status === 'unknown' ? 'warning' : 'danger';
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => setSelection({ kind: 'delivery', id: item.id })}
        className={`w-full text-left px-3 py-2.5 flex items-center gap-2.5 transition-colors cursor-pointer ${
          activeRow ? 'bg-bg border-l-2 border-l-ink' : 'hover:bg-bg/60 border-l-2 border-l-transparent'
        }`}
      >
        <span className="w-9 h-9 shrink-0 rounded-[var(--radius-md)] border border-border bg-bg text-ink flex items-center justify-center">
          <Activity className="w-4 h-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-semibold text-ink truncate">
            <span className="font-mono">{item.orderNo}</span> · <span className="font-mono font-normal text-muted">{item.recipientMasked}</span>
          </span>
          <span className="block text-[10px] text-muted tabular-nums truncate">
            {formatChannelName(item.channelUsed ?? item.primaryChannel, bn)}
            {item.fallbackUsed ? ` · ${t('ফলব্যাক', 'fallback')}` : ''} · {formatLocaleDateTime(item.createdAt, locale)}
          </span>
        </span>
        <Badge status={statusBadge}>{item.status}</Badge>
      </button>
    );
  };

  const composerStatus =
    gateway === null
      ? t('গেটওয়ে অবস্থা লোড হচ্ছে…', 'Checking gateway state…')
      : !gateway.anyChannelReady
        ? t('Messaging Hub → টেমপ্লেট/সেটিংস থেকে গেটওয়ে সংযুক্ত করুন।', 'Connect a SMS gateway in Messaging Hub settings first.')
        : gateway.stopped
          ? t('কিল সুইচ/ইমার্জেন্সি স্টপ চালু — পাঠানো বন্ধ।', 'Kill switch / emergency stop active — sending is blocked.')
          : t(
              `${formatChannelName(gateway.primaryChannel, bn)} থেকে পাঠানো হবে — গ্রহণ মানে ডেলিভারি নয়।`,
              `Sends via ${formatChannelName(gateway.primaryChannel, bn)} — acceptance is not delivery.`
            );

  const activeThreadLinks = activeThread ? messageAppLinks(activeThread.phoneLocal, '', isIos) : null;
  const quickConsentPresets = bn
    ? ['অর্ডার ফর্মে সম্মতি', 'ফোন কলে অর্ডার নিশ্চিত']
    : ['Order form consent', 'Confirmed on order call'];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-ink flex items-center gap-2">
            <MessageSquare className="w-4 h-4" aria-hidden="true" />
            {t('প্রতি নম্বরের মেসেজ হিস্টোরি', 'Message history by number')}
          </h2>
          <p className="text-xs text-muted mt-0.5">
            {t(
              'কোন নম্বরে, কোন অর্ডারের, কোন মাধ্যমে কী মেসেজ পাঠানো বা হ্যান্ডঅফ হয়েছে — সব এখানে সংরক্ষিত।',
              'Every customer message, direct gateway send, and app handoff grouped cleanly by phone number.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isSuperAdmin && gateway && (
            <span
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-[var(--radius-md)] border px-2.5 text-[11px] font-medium ${
                gateway.stopped
                  ? 'border-danger/30 bg-danger/10 text-danger'
                  : gateway.anyChannelReady
                    ? 'border-success/30 bg-success/10 text-success'
                    : 'border-warning/30 bg-warning/10 text-warning'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${gateway.stopped ? 'bg-danger' : gateway.anyChannelReady ? 'bg-success' : 'bg-warning'}`} />
              {gateway.stopped
                ? t('গেটওয়ে বন্ধ', 'Gateway stopped')
                : gateway.anyChannelReady
                  ? `${formatChannelName(gateway.primaryChannel, bn)} · ${t('সক্রিয়', 'Ready')}`
                  : t('গেটওয়ে সংযুক্ত নয়', 'Not connected')}
            </span>
          )}
          <button
            type="button"
            onClick={() => void handleRefreshAll()}
            disabled={outboxLoading}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[var(--radius-md)] border border-border bg-surface px-3 text-xs font-medium text-ink hover:bg-bg disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${outboxLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            {t('রিফ্রেশ', 'Refresh')}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="rounded-[var(--radius-md)] border border-border bg-surface p-3">
          <p className="text-[11px] text-muted">{t('মোট নম্বর / কথোপকথন', 'Numbers / Threads')}</p>
          <p className="mt-1 text-xl font-bold text-ink font-mono tabular-nums">
            {formatLocaleNumber(stats.uniquePhones, locale)}
          </p>
          <p className="mt-0.5 text-[10px] text-muted tabular-nums">
            {formatLocaleNumber(stats.totalLogs, locale)} {t('মোট রেকর্ড', 'total logs')}
          </p>
        </div>
        <div className="rounded-[var(--radius-md)] border border-border bg-surface p-3">
          <p className="text-[11px] text-muted">{t('গেটওয়ে প্রেরিত / গ্রহণ', 'Gateway Sent / Accepted')}</p>
          <p className="mt-1 text-xl font-bold text-success font-mono tabular-nums">
            {formatLocaleNumber(stats.gatewayServed, locale)}
          </p>
          <p className="mt-0.5 text-[10px] text-muted tabular-nums">
            {stats.fallbackCount > 0
              ? `${formatLocaleNumber(stats.fallbackCount, locale)} ${t('টি ফলব্যাক', 'fallback used')}`
              : t('গ্রহণ মানে ডেলিভারি নয়', 'Acceptance ≠ delivery')}
          </p>
        </div>
        <div className="rounded-[var(--radius-md)] border border-border bg-surface p-3">
          <p className="text-[11px] text-muted">{t('অপেক্ষমাণ ও সমস্যা', 'Pending & Issues')}</p>
          <p className={`mt-1 text-xl font-bold font-mono tabular-nums ${stats.simIssues > 0 ? 'text-danger' : 'text-ink'}`}>
            {formatLocaleNumber(stats.pendingAndIssues, locale)}
          </p>
          <p className="mt-0.5 text-[10px] text-muted tabular-nums">
            {t('অপেক্ষা', 'queued')} {formatLocaleNumber(stats.simQueued, locale)} · {t('সমস্যা', 'issues')} {formatLocaleNumber(stats.simIssues, locale)}
          </p>
        </div>
        <div className="rounded-[var(--radius-md)] border border-border bg-surface p-3">
          <p className="text-[11px] text-muted">{t('হ্যান্ডঅফ ও প্রিভিউ', 'Handoffs & Previews')}</p>
          <p className="mt-1 text-xl font-bold text-ink font-mono tabular-nums">
            {formatLocaleNumber(stats.previewCount, locale)}
          </p>
          <p className="mt-0.5 text-[10px] text-muted tabular-nums">
            {t('WhatsApp / SMS অ্যাপ / কপি', 'WhatsApp / SMS app / Copy')}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-4 flex flex-col border border-border rounded-[var(--radius-md)] bg-surface overflow-hidden min-h-[440px]">
          <div className="p-3 border-b border-border space-y-2.5 bg-bg/40">
            <div className="relative">
              <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('ফোন, নাম, অর্ডার বা মেসেজ খুঁজুন…', 'Search phone, name, order or message…')}
                className="w-full min-h-[44px] pl-9 pr-3 rounded-[var(--radius-md)] border border-border bg-bg text-base md:text-sm text-ink focus:outline-none focus:border-ink"
              />
            </div>

            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={t('লগ ধরন', 'Log type')}>
              {(
                [
                  ['all', t('সব', 'All')],
                  ['preview', t('নম্বর থ্রেড', 'Threads')],
                  ['sim', t('SIM আউটবক্স', 'SIM Outbox')],
                  ['delivery', t('ডেলিভারি লগ', 'Delivery Logs')],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={filter === k}
                  onClick={() => setFilter(k)}
                  className={`min-h-[36px] px-2.5 rounded-[var(--radius-md)] text-[11px] border transition-colors ${
                    filter === k ? 'bg-ink text-bg border-ink font-medium' : 'bg-surface text-muted border-border hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <label htmlFor="history-status-filter" className="text-[10px] font-medium text-muted shrink-0">
                {t('অবস্থা:', 'Status:')}
              </label>
              <select
                id="history-status-filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                className="min-h-[36px] flex-1 rounded-[var(--radius-md)] border border-border bg-bg px-2 text-base md:text-xs text-ink focus:outline-none focus:border-ink"
              >
                <option value="all">{t('সব অবস্থা', 'All statuses')}</option>
                <option value="served">{t('গেটওয়ে প্রেরিত / গ্রহণ', 'Gateway accepted / sent')}</option>
                <option value="pending">{t('অপেক্ষমাণ (Queued)', 'Pending / Queued')}</option>
                <option value="issues">{t('ব্যর্থ / অনিশ্চিত / ব্লকড', 'Failed / Unknown / Blocked')}</option>
                <option value="preview">{t('প্রিভিউ ও হ্যান্ডঅফ', 'Preview & Handoffs')}</option>
              </select>
            </div>

            {outboxError && <p role="alert" className="text-[11px] text-danger">{outboxError}</p>}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-border max-h-[580px]">
            {(filter === 'all' || filter === 'preview') && (
              filteredThreads.length > 0 ? (
                <>
                  <p className="px-3 py-2 text-[10px] uppercase tracking-wide text-muted font-semibold bg-bg/30">
                    {t('প্রিভিউ কথোপকথন', 'Conversations')} ({formatLocaleNumber(filteredThreads.length, locale)})
                  </p>
                  {filteredThreads.map(renderThreadRow)}
                </>
              ) : (
                filter === 'preview' && (
                  <EmptyState
                    title={t('কোনো কথোপকথন পাওয়া যায়নি', 'No matching conversations')}
                    description={t(
                      'অর্ডার থেকে মেসেজ পাঠালে বা ফিল্টার পরিবর্তন করলে এখানে দেখা যাবে।',
                      'Send a message from an order or adjust your filter to see threads here.'
                    )}
                  />
                )
              )
            )}

            {isSuperAdmin && (filter === 'all' || filter === 'sim') && (
              filteredSim.length > 0 ? (
                <>
                  <p className="px-3 py-2 text-[10px] uppercase tracking-wide text-muted font-semibold bg-bg/30 border-t border-border">
                    {t('Android SIM আউটবক্স', 'Gateway outbox')} ({formatLocaleNumber(filteredSim.length, locale)})
                  </p>
                  <p className="px-3 pb-2 pt-1 text-[10px] text-muted">
                    {t(
                      'আউটবক্সে পেলোড এনক্রিপ্টেড থাকে — শুধু মেটাডেটা, অবস্থা ও সময় দেখায়।',
                      'Outbox payloads stay encrypted — only status metadata and timestamps appear here.'
                    )}
                  </p>
                  {filteredSim.map(renderSimRow)}
                </>
              ) : (
                filter === 'sim' && !outboxLoading && (
                  <EmptyState
                    title={t('কোনো SIM মেসেজ নেই', 'No gateway outbox entries')}
                    description={t(
                      'সুপার অ্যাডমিন গেটওয়ে দিয়ে পাঠালে এখানে দেখা যাবে।',
                      'Messages dispatched through the SMS gateway will appear here.'
                    )}
                  />
                )
              )
            )}

            {isSuperAdmin && (filter === 'all' || filter === 'delivery') && (
              filteredDelivery.length > 0 ? (
                <>
                  <p className="px-3 py-2 text-[10px] uppercase tracking-wide text-muted font-semibold bg-bg/30 border-t border-border">
                    {t('গেটওয়ে ডেলিভারি লগ', 'Gateway delivery logs')} ({formatLocaleNumber(filteredDelivery.length, locale)})
                  </p>
                  {filteredDelivery.map(renderDeliveryRow)}
                </>
              ) : (
                filter === 'delivery' && !outboxLoading && (
                  <EmptyState
                    title={t('কোনো ডেলিভারি লগ নেই', 'No delivery logs yet')}
                    description={t(
                      'লাইভ SMS বা টেস্ট SMS পাঠানোর প্রতিটি অ্যাটেম্পট এখানে রেকর্ড হবে।',
                      'Every live or test SMS attempt with fallback traces is recorded here.'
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

            {filter === 'all' &&
              !outboxLoading &&
              filteredThreads.length === 0 &&
              filteredSim.length === 0 &&
              filteredDelivery.length === 0 && (
                <EmptyState
                  title={t('এখনও কোনো মেসেজ লগ নেই', 'No message logs yet')}
                  description={t(
                    'অর্ডার থেকে সরাসরি গেটওয়ে, WhatsApp বা SMS অ্যাপে পাঠালে এখানে সংরক্ষিত হবে।',
                    'Messages sent via gateway, WhatsApp, or SMS app will be logged here.'
                  )}
                />
              )}
          </div>
        </div>

        <div className="lg:col-span-8 flex flex-col border border-border rounded-[var(--radius-md)] overflow-hidden min-h-[440px] bg-surface">
          {activeThread ? (
            <>
              <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-border bg-bg/50">
                <MessageAvatar label={activeThread.displayName ?? activeThread.phoneLocal.slice(-3)} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-ink truncate">
                    {activeThread.displayName ?? activeThread.phoneLocal}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                    <span className="font-mono tabular-nums">{activeThread.phoneLocal}</span>
                    <span>·</span>
                    <span>{formatLocaleNumber(activeThread.items.length, locale)} {t('মেসেজ', 'messages')}</span>
                    {activeThread.orderNos.slice(0, 3).map((ord) => (
                      <span key={ord} className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] text-ink">
                        {ord}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void copyText(activeThread.phoneLocal, `phone-${activeThread.key}`, true)}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-[var(--radius-md)] border border-border bg-surface px-2.5 text-xs font-medium text-ink hover:bg-bg"
                    title={t('নম্বর কপি করুন', 'Copy number')}
                  >
                    {copiedId === `phone-${activeThread.key}` ? (
                      <Check className="w-3.5 h-3.5 text-success" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span className="hidden sm:inline">{t('নম্বর', 'Copy')}</span>
                  </button>
                  <a
                    href={`tel:${activeThread.phoneLocal}`}
                    className="inline-flex min-h-[38px] items-center gap-1.5 px-2.5 rounded-[var(--radius-md)] border border-border bg-surface text-xs font-medium text-ink hover:bg-bg"
                  >
                    <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('কল', 'Call')}</span>
                  </a>
                  {activeThreadLinks && (
                    <a
                      href={activeThreadLinks.whatsapp}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[38px] items-center gap-1.5 px-2.5 rounded-[var(--radius-md)] border border-border bg-surface text-xs font-medium text-ink hover:bg-bg"
                    >
                      <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                      <span className="hidden sm:inline">WhatsApp</span>
                    </a>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto px-3.5 sm:px-5 py-4 max-h-[420px]">
                <ol className="relative border-l border-border ml-1.5 space-y-3">
                  {activeThread.items.map((item) => {
                    const log = item.log;
                    const badge = resolveLogBadge(log, bn);
                    const evLabel = EVENT_LABEL_MAP[log.eventKey];
                    const isGateway = log.channel === 'Android SIM Gateway' || log.channel === 'HTTP SMS';
                    return (
                      <li key={log.id} className="relative pl-5">
                        <span
                          className={`absolute -left-[5px] top-3.5 w-2.5 h-2.5 rounded-full border border-surface ${
                            badge.status === 'success'
                              ? 'bg-success'
                              : badge.status === 'danger'
                                ? 'bg-danger'
                                : badge.status === 'warning'
                                  ? 'bg-warning'
                                  : 'bg-muted'
                          }`}
                          aria-hidden="true"
                        />
                        <div className="border border-border rounded-[var(--radius-md)] bg-bg p-3 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              <span className="inline-flex items-center gap-1 rounded border border-border bg-surface px-1.5 py-0.5 font-medium text-ink">
                                {isGateway ? (
                                  <Smartphone className="w-3 h-3" aria-hidden="true" />
                                ) : (
                                  <Eye className="w-3 h-3" aria-hidden="true" />
                                )}
                                {log.channel}
                              </span>
                              {log.orderNo && (
                                <span className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] text-ink">
                                  {log.orderNo}
                                </span>
                              )}
                              {evLabel && (
                                <span className="text-[10px] text-muted">{bn ? evLabel.bn : evLabel.en}</span>
                              )}
                              {log.fallbackUsed && (
                                <span className="rounded border border-warning/40 bg-warning/10 px-1.5 py-0.5 text-[10px] font-medium text-warning">
                                  {t('ফলব্যাক', 'Fallback')}
                                </span>
                              )}
                            </div>
                            <Badge status={badge.status}>{badge.label}</Badge>
                          </div>

                          <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-ink">
                            {log.renderedMessage}
                          </p>

                          {log.errorReason && (
                            <p className="flex items-start gap-1.5 rounded border border-danger/30 bg-danger/10 px-2.5 py-1.5 text-[11px] text-danger">
                              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                              <span>{log.errorReason}</span>
                            </p>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border/60">
                            <div className="flex flex-wrap items-center gap-2 text-[10px] text-muted font-mono tabular-nums">
                              <span>{formatLocaleDateTime(log.createdAt, locale)}</span>
                              {log.providerMessageId && (
                                <span className="truncate max-w-[180px]" title={log.providerMessageId}>
                                  ID: {log.providerMessageId}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void copyText(log.renderedMessage, `msg-${log.id}`, true)}
                                className="inline-flex min-h-[30px] items-center gap-1 rounded border border-border bg-surface px-2 text-[10px] font-medium text-ink hover:bg-bg"
                              >
                                {copiedId === `msg-${log.id}` ? (
                                  <Check className="w-3 h-3 text-success" aria-hidden="true" />
                                ) : (
                                  <Copy className="w-3 h-3" aria-hidden="true" />
                                )}
                                {t('কপি', 'Copy')}
                              </button>
                              <button
                                type="button"
                                onClick={() => loadIntoComposer(log)}
                                className="inline-flex min-h-[30px] items-center gap-1 rounded border border-border bg-surface px-2 text-[10px] font-medium text-ink hover:bg-bg"
                              >
                                <CornerDownLeft className="w-3 h-3" aria-hidden="true" />
                                {t('পুনরায় লিখুন', 'Use text')}
                              </button>
                            </div>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>
            </>
          ) : activeDeliveryItem ? (
            <>
              <div className="flex items-center gap-3 px-4 py-3 border-b border-border bg-bg/50">
                <span className="w-10 h-10 shrink-0 rounded-[var(--radius-md)] border border-border bg-surface text-ink flex items-center justify-center">
                  <Activity className="w-5 h-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-ink font-mono truncate">
                    {activeDeliveryItem.orderNo} · {activeDeliveryItem.recipientMasked}
                  </p>
                  <p className="text-[11px] text-muted">
                    {EVENT_LABEL_MAP[activeDeliveryItem.eventKey]?.[bn ? 'bn' : 'en'] ?? activeDeliveryItem.eventKey} · {formatLocaleDateTime(activeDeliveryItem.createdAt, locale)}
                  </p>
                </div>
                <Badge status={activeDeliveryItem.status === 'sent' ? 'success' : activeDeliveryItem.status === 'accepted' ? 'info' : activeDeliveryItem.status === 'unknown' ? 'warning' : 'danger'}>
                  {activeDeliveryItem.status}
                </Badge>
              </div>
              <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4 max-h-[420px]">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                  <div className="rounded-[var(--radius-md)] border border-border bg-bg p-2.5">
                    <p className="text-[10px] text-muted">{t('প্রাইমারি চ্যানেল', 'Primary')}</p>
                    <p className="font-semibold text-ink">{formatChannelName(activeDeliveryItem.primaryChannel, bn)}</p>
                  </div>
                  <div className="rounded-[var(--radius-md)] border border-border bg-bg p-2.5">
                    <p className="text-[10px] text-muted">{t('ব্যবহৃত চ্যানেল', 'Used')}</p>
                    <p className="font-semibold text-ink">{formatChannelName(activeDeliveryItem.channelUsed, bn)}</p>
                  </div>
                  <div className="rounded-[var(--radius-md)] border border-border bg-bg p-2.5">
                    <p className="text-[10px] text-muted">{t('ফলব্যাক', 'Fallback')}</p>
                    <p className="font-semibold text-ink">{activeDeliveryItem.fallbackUsed ? t('হ্যাঁ', 'Yes') : t('না', 'No')}</p>
                  </div>
                </div>

                {activeDeliveryItem.errorEn && (
                  <div role="alert" className="rounded-[var(--radius-md)] border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
                    {activeDeliveryItem.errorEn}
                  </div>
                )}

                <div>
                  <p className="text-[11px] font-semibold text-ink mb-2">{t('রাউটিং ও অ্যাটেম্পট ট্রেস', 'Routing & attempt trace')}</p>
                  <ol className="space-y-2">
                    {activeDeliveryItem.attempts.map((a, idx) => (
                      <li key={`${a.attemptedAt}-${idx}`} className="rounded-[var(--radius-md)] border border-border bg-bg p-3 text-xs space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-ink inline-flex items-center gap-1.5">
                            <ArrowRight className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
                            {formatChannelName(a.channel, bn)} ({a.role})
                          </span>
                          <Badge status={a.ok ? 'success' : 'danger'}>{a.ok ? 'OK' : 'Failed'}</Badge>
                        </div>
                        <p className="text-[10px] text-muted font-mono tabular-nums">
                          {formatLocaleDateTime(a.attemptedAt, locale)} · {a.durationMs}ms
                          {a.httpStatus ? ` · HTTP ${a.httpStatus}` : ''}
                          {a.providerMessageId ? ` · ID: ${a.providerMessageId}` : ''}
                        </p>
                        {a.errorEn && <p className="text-[11px] text-danger">{a.errorEn}</p>}
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            </>
          ) : activeSimItem ? (
            <>
              <div className="flex items-center gap-3 px-4 py-3 border-b border-border bg-bg/50">
                <span className="w-10 h-10 shrink-0 rounded-[var(--radius-md)] border border-border bg-surface text-ink flex items-center justify-center">
                  <Smartphone className="w-5 h-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-ink">
                    {activeSimItem.orderNo ? `${activeSimItem.orderNo} · ` : ''}Android SIM
                  </p>
                  <p className="text-[11px] text-muted font-mono truncate">{activeSimItem.id}</p>
                </div>
                <Badge status={SMS_STATUS_META[activeSimItem.status].badge}>
                  {bn ? SMS_STATUS_META[activeSimItem.status].bn : SMS_STATUS_META[activeSimItem.status].en}
                </Badge>
              </div>
              <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 max-h-[420px]">
                {activeSimItem.status === 'unknown' && (
                  <div role="alert" className="mb-3 rounded-[var(--radius-md)] border border-warning/40 bg-warning/10 text-ink text-[11px] px-3 py-2 flex items-start gap-2">
                    <HelpCircle className="w-4 h-4 mt-0.5 shrink-0 text-warning" aria-hidden="true" />
                    <span>
                      {t(
                        'ফলাফল অনিশ্চিত (timeout/409/5xx)। স্বয়ংক্রিয় পুনঃপ্রচেষ্টা নেই; Messaging Hub থেকে বাস্তব অবস্থা যাচাই করুন।',
                        'Outcome unknown (timeout/409/5xx). No automatic retry; verify the real state in Messaging Hub.'
                      )}
                    </span>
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
                        <p className="text-[10px] text-muted tabular-nums">
                          {formatLocaleDateTime(entry.at, locale)}{entry.reason ? ` · ${entry.reason}` : ''}
                        </p>
                      </li>
                    );
                  })}
                </ol>
                <p className="mt-4 text-[10px] text-muted">
                  {t(
                    'নিরাপত্তা নোট: আউটবক্স পেলোড এনক্রিপ্টেড থাকে; নম্বরভিত্তিক রেডাক্টেড হিস্টোরি বামের "প্রিভিউ কথোপকথন" থ্রেডে দেখা যায়।',
                    'Security note: raw outbox payloads stay encrypted at rest; redacted conversation history appears in the Threads list.'
                  )}
                </p>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <Inbox className="w-10 h-10 text-muted mb-3" aria-hidden="true" />
              <p className="text-sm font-semibold text-ink">{t('কথোপকথন বা লগ বেছে নিন', 'Pick a conversation or log')}</p>
              <p className="text-[11px] text-muted mt-1 max-w-xs">
                {t(
                  'বাম পাশের তালিকা থেকে নম্বর থ্রেড, আউটবক্স বা ডেলিভারি লগ সিলেক্ট করুন।',
                  'Select a phone thread, gateway outbox entry, or delivery trace from the list.'
                )}
              </p>
            </div>
          )}

          <div className="border-t border-border bg-bg/40 px-3.5 sm:px-4 py-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="history-compose-phone" className="text-[11px] font-semibold text-ink">
                {t('নতুন মেসেজ পাঠান', 'Compose & send message')}
              </label>
              <span className="text-[10px] text-muted font-mono tabular-nums">
                {formatLocaleNumber(draft.length, locale)}/1200 · {formatLocaleNumber(smsMeta.segments, locale)} {t('পর্ব', 'SMS')} ({smsMeta.encoding})
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-[155px_140px_1fr] gap-2">
              <input
                id="history-compose-phone"
                type="tel"
                inputMode="numeric"
                value={composePhone}
                onChange={(e) => changePhone(e.target.value)}
                placeholder="01XXXXXXXXX"
                className="min-h-[44px] px-3 rounded-[var(--radius-md)] border border-border bg-surface text-base md:text-sm text-ink font-mono tabular-nums focus:outline-none focus:border-ink"
              />
              <input
                id="history-compose-order"
                type="text"
                value={composeOrderNo}
                onChange={(e) => setComposeOrderNo(e.target.value)}
                maxLength={64}
                placeholder={t('অর্ডার নং (ঐচ্ছিক)', 'Order no (opt.)')}
                className="min-h-[44px] px-3 rounded-[var(--radius-md)] border border-border bg-surface text-base md:text-sm text-ink font-mono focus:outline-none focus:border-ink"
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

            {isSuperAdmin && (
              <div className="space-y-1.5">
                <label className="block text-[11px] font-medium text-ink" htmlFor="history-consent-evidence">
                  {t('SIM মেসেজের জন্য প্রাপকের সম্মতির উৎস', 'Recipient consent source for SIM sending')}
                  <input
                    id="history-consent-evidence"
                    type="text"
                    value={consentEvidence}
                    maxLength={300}
                    onChange={(event) => {
                      if (!outcomeUnknown) requestKey.current = null;
                      setConsentEvidence(event.target.value);
                      setConfirmSend(false);
                    }}
                    placeholder={t('যেমন: অর্ডার ফর্মে সম্মতি', 'For example: consent recorded on order form')}
                    className="mt-1 w-full min-h-[44px] px-3 rounded-[var(--radius-md)] border border-border bg-surface text-base md:text-sm text-ink focus:outline-none focus:border-ink"
                  />
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {quickConsentPresets.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        if (!outcomeUnknown) requestKey.current = null;
                        setConsentEvidence(preset);
                        setConfirmSend(false);
                      }}
                      className="min-h-[30px] rounded border border-border bg-surface px-2 text-[10px] text-muted hover:border-ink hover:text-ink"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[10px] text-muted max-w-md">{composerStatus}</p>
              <div className="flex flex-wrap items-center gap-1.5">
                <a
                  href={appLinks?.whatsapp}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-disabled={!appLinks}
                  onClick={(event) => {
                    if (!appLinks) { event.preventDefault(); return; }
                    logComposerHandoff('wa_me');
                  }}
                  className={`inline-flex min-h-[44px] items-center gap-2 px-3 rounded-[var(--radius-md)] border border-border bg-surface text-xs font-medium text-ink ${!appLinks ? 'opacity-50 cursor-not-allowed' : 'hover:bg-bg'}`}
                >
                  <MessageSquare className="w-4 h-4" aria-hidden="true" />
                  WhatsApp
                </a>
                <a
                  href={appLinks?.sms}
                  aria-disabled={!appLinks}
                  onClick={(event) => {
                    if (!appLinks) { event.preventDefault(); return; }
                    logComposerHandoff('sms_app');
                  }}
                  className={`inline-flex min-h-[44px] items-center gap-2 px-3 rounded-[var(--radius-md)] border border-border bg-surface text-xs font-medium text-ink ${!appLinks ? 'opacity-50 cursor-not-allowed' : 'hover:bg-bg'}`}
                >
                  <Smartphone className="w-4 h-4" aria-hidden="true" />
                  {t('SMS অ্যাপ', 'SMS app')}
                </a>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    void copyText(draft, 'draft-copy');
                    logComposerHandoff('copy_clipboard');
                  }}
                >
                  {copiedId === 'draft-copy' ? <Check className="w-4 h-4 text-success" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}
                  {copiedId === 'draft-copy' ? t('কপি হয়েছে', 'Copied') : t('কপি', 'Copy')}
                </Button>
                {outcomeUnknown && (
                  <Button type="button" size="sm" variant="outline" onClick={() => void handleRefreshAll()}>
                    {t('আউটবক্স যাচাই করুন', 'Check outbox')}
                  </Button>
                )}
                {outcomeUnknown && (
                  <Button type="button" size="sm" variant="outline" onClick={acknowledgeUnknown}>
                    {t('যাচাই শেষে নতুন বার্তা শুরু', 'Start new message after verification')}
                  </Button>
                )}
                {isSuperAdmin ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    onClick={() => setConfirmSend(true)}
                    isLoading={sendBusy}
                    disabled={sendBusy || outcomeUnknown || !appLinks || !gatewayReady || consentEvidence.trim().length < 5}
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

            {confirmSend && (
              <div role="group" aria-label={t('SIM পাঠানোর নিশ্চয়তা', 'Confirm SIM send')} className="rounded-[var(--radius-md)] border border-warning bg-surface p-3 space-y-2 text-xs text-ink">
                <p>{t(`এই বার্তাটি ${composeTarget.local} নম্বরে গেটওয়ে দিয়ে পাঠাবেন?`, `Send this message to ${composeTarget.local} via the gateway?`)}</p>
                <p className="whitespace-pre-wrap break-words max-h-24 overflow-y-auto rounded bg-bg p-2 border border-border">{draft.trim()}</p>
                <p className="text-muted">
                  {t('সম্মতির উৎস:', 'Consent source:')} <span className="text-ink">{consentEvidence.trim()}</span>
                  {composeOrderNo.trim() ? ` · ${t('অর্ডার:', 'Order:')} ${composeOrderNo.trim()}` : ''}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => setConfirmSend(false)}>
                    {t('বাতিল', 'Cancel')}
                  </Button>
                  <Button type="button" size="sm" variant="primary" disabled={sendBusy} onClick={() => void handleSend()}>
                    {t('পাঠানোর চেষ্টা নিশ্চিত করুন', 'Confirm send attempt')}
                  </Button>
                </div>
              </div>
            )}

            {isIos && (
              <p className="text-[11px] text-muted">
                {t(
                  'iPhone-এ SMS অ্যাপ লেখাটি স্বয়ংক্রিয়ভাবে নিতে পারে না। আগে কপি করুন, তারপর SMS অ্যাপে পেস্ট করে পাঠান।',
                  'On iPhone, the SMS app cannot prefill the message. Copy it first, then paste and send in Messages.'
                )}
              </p>
            )}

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
          {t('Android SIM আউটবক্স, ডেলিভারি লগ ও সরাসরি গেটওয়ে প্রেরণ শুধু Super Admin-এর জন্য।', 'Gateway outbox, delivery logs, and direct sending are Super Admin only.')}
        </p>
      )}
    </div>
  );
}
