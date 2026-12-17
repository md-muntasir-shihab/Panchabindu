'use client';

// src/components/admin/admin-notification-center.tsx
// Executive Admin Notification Center:
//   - Persistent read-state in localStorage (with legacy sessionStorage migration & pruning)
//   - Server-synced owner inbox alerts when enabled
//   - Full-row click deep-links directly to the exact target record/section with scroll + highlight
//   - Clean single-elevation hairline list, zero-pill metadata, tabular numerals

import * as React from 'react';
import {
  ArrowUpRight,
  Bell,
  CheckCheck,
  MessageSquare,
  Package,
  RefreshCw,
  ShieldAlert,
  ShoppingBag,
  Store,
} from 'lucide-react';
import { ResponsiveSheet } from '../ui/responsive-sheet';
import { adminFetch } from '@/lib/admin/admin-fetch';
import {
  ownerEvents,
  type OwnerEvent,
  type OwnerInboxItem,
} from '../../../../../lib/owner-notification-contract.mjs';
import type { DashboardDestination } from './admin-command-dashboard';

export interface AdminNotificationItem {
  id: string;
  type:
    | 'vendor_approval'
    | 'stock_alert'
    | 'order_alert'
    | 'address_alert'
    | 'crm_inbox'
    | 'system_alert';
  titleBn: string;
  titleEn: string;
  descBn: string;
  descEn: string;
  timestampBn: string;
  timestampEn: string;
  targetTab: string;
  targetQueue?: string;
  deepLink?: DashboardDestination;
  entityRef?: string;
  ownerEvent?: OwnerEvent;
  severity: 'info' | 'warning' | 'danger';
}

export type AdminNotificationLocale = 'bn' | 'en';

type NotificationFilterKey =
  | 'all'
  | 'order_alert'
  | 'vendor_approval'
  | 'stock_alert'
  | 'crm_inbox'
  | 'system_alert';

export interface AdminNotificationCenterProps {
  locale: AdminNotificationLocale;
  /** Live notification list — the parent's existing allNotifications memo. */
  notifications: AdminNotificationItem[];
  /** Deep-link handler: the parent's existing queue/tab navigation switch. */
  onOpenNotification: (n: AdminNotificationItem) => void;
  /** Optional workspace refetch used by auto-refresh polling. */
  onRefresh?: () => void | Promise<void>;
  /** Auto-refresh interval in ms. 0 disables polling. Defaults to 60000. */
  pollIntervalMs?: number;
  ownerInboxEnabled?: boolean;
}

const STORAGE_KEY = 'bg_admin_read_notifications_v2';
const LEGACY_STORAGE_KEY = 'bg_admin_read_notifications';

function isNotificationItem(value: unknown): value is AdminNotificationItem {
  return Boolean(
    value &&
      typeof value === 'object' &&
      typeof (value as AdminNotificationItem).id === 'string' &&
      typeof (value as AdminNotificationItem).severity === 'string'
  );
}

function loadInitialReadIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.filter((v): v is string => typeof v === 'string');
    }
    const legacy = window.sessionStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacy) {
      const parsed = JSON.parse(legacy);
      if (Array.isArray(parsed)) {
        return parsed.filter((v): v is string => typeof v === 'string');
      }
    }
  } catch {
    // Ignore storage errors
  }
  return [];
}

const severityRank: Record<AdminNotificationItem['severity'], number> = {
  danger: 0,
  warning: 1,
  info: 2,
};

function categoryLabel(
  type: AdminNotificationItem['type'],
  locale: AdminNotificationLocale
): string {
  switch (type) {
    case 'order_alert':
    case 'address_alert':
      return locale === 'bn' ? 'অর্ডার' : 'Orders';
    case 'vendor_approval':
      return locale === 'bn' ? 'ভেন্ডর' : 'Vendors';
    case 'stock_alert':
      return locale === 'bn' ? 'স্টক ও পণ্য' : 'Catalog';
    case 'crm_inbox':
      return locale === 'bn' ? 'ইনবক্স' : 'Inbox';
    case 'system_alert':
      return locale === 'bn' ? 'সিস্টেম' : 'System';
  }
}

function NotificationCategoryIcon({
  type,
  severity,
  isRead,
}: {
  type: AdminNotificationItem['type'];
  severity: AdminNotificationItem['severity'];
  isRead: boolean;
}) {
  const Icon =
    type === 'order_alert' || type === 'address_alert'
      ? ShoppingBag
      : type === 'vendor_approval'
      ? Store
      : type === 'stock_alert'
      ? Package
      : type === 'crm_inbox'
      ? MessageSquare
      : ShieldAlert;

  const toneClass = isRead
    ? 'border-border bg-bg text-muted'
    : severity === 'danger'
    ? 'border-danger/25 bg-danger/10 text-danger'
    : severity === 'warning'
    ? 'border-warning/30 bg-warning/10 text-warning-ink'
    : 'border-border bg-bg text-ink';

  return (
    <span
      aria-hidden="true"
      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border transition-colors ${toneClass}`}
    >
      <Icon className="h-4 w-4" />
    </span>
  );
}

export function AdminNotificationCenter({
  locale,
  notifications: legacyNotifications,
  onOpenNotification,
  onRefresh,
  pollIntervalMs = 60_000,
  ownerInboxEnabled = false,
}: AdminNotificationCenterProps) {
  const t = (bn: string, en: string) => (locale === 'bn' ? bn : en);

  const [isOpen, setIsOpen] = React.useState(false);
  const [filter, setFilter] = React.useState<NotificationFilterKey>('all');
  const [unreadOnly, setUnreadOnly] = React.useState(false);
  const [readIds, setReadIds] = React.useState<string[]>(loadInitialReadIds);
  const [ownerInbox, setOwnerInbox] = React.useState<OwnerInboxItem[]>([]);
  const [ownerFeedError, setOwnerFeedError] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);

  const loadOwnerInbox = React.useCallback(
    async (signal?: AbortSignal) => {
      if (!ownerInboxEnabled) return;
      try {
        const response = await adminFetch('/api/admin/notifications?view=inbox', { signal });
        if (response.ok) {
          setOwnerInbox(((await response.json()) as { inbox: OwnerInboxItem[] }).inbox);
          setOwnerFeedError(false);
        } else if (response.status === 403) {
          setOwnerInbox([]);
        } else {
          setOwnerFeedError(true);
        }
      } catch {
        if (!signal?.aborted) setOwnerFeedError(true);
      }
    },
    [ownerInboxEnabled]
  );

  React.useEffect(() => {
    const controller = new AbortController();
    const poll = () => {
      if (document.visibilityState === 'visible') void loadOwnerInbox(controller.signal);
    };
    poll();
    const timer = window.setInterval(poll, 15_000);
    document.addEventListener('visibilitychange', poll);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', poll);
    };
  }, [loadOwnerInbox]);

  const notifications = React.useMemo(() => {
    if (!ownerInboxEnabled || !ownerInbox.length) return legacyNotifications;
    const events: AdminNotificationItem[] = ownerInbox.map((item) => {
      const isOrderEvent = [
        'new_order',
        'payment_received',
        'payment_verified',
        'payment_rejected',
        'order_status',
        'order_cancelled',
        'return_requested',
      ].includes(item.event);
      const isStockEvent = item.event === 'low_stock' || item.event === 'out_of_stock';
      const isVendorEvent = [
        'vendor_application',
        'payout_request',
        'payout_payment',
      ].includes(item.event);

      let deepLink: DashboardDestination | undefined;
      if (isOrderEvent) {
        deepLink = item.ref
          ? {
              kind: 'order_record',
              orderNo: item.ref,
              focusTab: item.event.startsWith('payment_') ? 'payment' : 'top',
            }
          : { kind: 'orders' };
      } else if (item.event === 'courier_problem') {
        deepLink = item.ref
          ? { kind: 'order_record', orderNo: item.ref, focusTab: 'courier' }
          : { kind: 'executive_module', module: 'courier' };
      } else if (isStockEvent) {
        deepLink = {
          kind: 'catalog',
          view: item.event === 'out_of_stock' ? 'out_of_stock' : 'low_stock',
        };
      } else if (item.event === 'vendor_application') {
        deepLink = { kind: 'vendor_approvals', filter: 'profile_kyc' };
      } else if (item.event === 'payout_request' || item.event === 'payout_payment') {
        deepLink = {
          kind: 'vendor_payouts',
          status: item.event === 'payout_payment' ? 'paid' : 'requested',
        };
      } else if (item.event === 'important_inquiry') {
        deepLink = { kind: 'inbox', channel: 'customer', inquiryId: item.ref || undefined };
      } else if (item.event === 'security_alert') {
        deepLink = { kind: 'executive_module', module: 'security' };
      } else if (item.event === 'system_failure') {
        deepLink = { kind: 'system_alert', tab: 'control_center', section: 'operations' };
      }

      return {
        id: `owner:${item.id}`,
        type:
          isOrderEvent || item.event === 'courier_problem'
            ? 'order_alert'
            : isStockEvent
            ? 'stock_alert'
            : isVendorEvent
            ? 'vendor_approval'
            : item.event === 'important_inquiry'
            ? 'crm_inbox'
            : 'system_alert',
        titleBn: ownerEvents[item.event][1],
        titleEn: ownerEvents[item.event][0],
        descBn: [item.ref, item.detail].filter(Boolean).join(' · '),
        descEn: [item.ref, item.detail].filter(Boolean).join(' · '),
        timestampBn: new Date(item.at).toLocaleString('bn-BD', {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }),
        timestampEn: new Date(item.at).toLocaleString('en-GB', {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }),
        targetTab: isOrderEvent
          ? 'orders_grid'
          : item.event === 'courier_problem'
          ? 'courier_360'
          : isStockEvent
          ? 'product_studio'
          : isVendorEvent
          ? 'vendors'
          : item.event === 'important_inquiry'
          ? 'messaging_hub'
          : item.event === 'financial_mismatch'
          ? 'dashboard'
          : 'control_center',
        deepLink,
        entityRef: item.ref,
        ownerEvent: item.event,
        severity: ['security_alert', 'financial_mismatch', 'system_failure'].includes(item.event)
          ? 'danger'
          : 'info',
      };
    });
    return [...events, ...legacyNotifications];
  }, [legacyNotifications, ownerInbox, ownerInboxEnabled]);

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const liveIds = new Set(legacyNotifications.map((n) => n.id));
    setReadIds((prev) => {
      const pruned = prev.filter((id) => liveIds.has(id));
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(pruned));
      } catch {
        // Ignore storage quota errors
      }
      return pruned.length !== prev.length ? pruned : prev;
    });
  }, [legacyNotifications]);

  React.useEffect(() => {
    if (!onRefresh || pollIntervalMs === 0) return;
    const tick = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void onRefresh();
      }
    };
    const intervalId = window.setInterval(tick, pollIntervalMs);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [onRefresh, pollIntervalMs]);

  const readSet = React.useMemo(
    () =>
      new Set([
        ...readIds,
        ...(ownerInboxEnabled
          ? ownerInbox.filter((item) => item.read).map((item) => `owner:${item.id}`)
          : []),
      ]),
    [readIds, ownerInbox, ownerInboxEnabled]
  );

  const unreadCount = React.useMemo(
    () => notifications.filter((n) => !readSet.has(n.id)).length,
    [notifications, readSet]
  );

  const hasUnreadDanger = React.useMemo(
    () => notifications.some((n) => n.severity === 'danger' && !readSet.has(n.id)),
    [notifications, readSet]
  );

  const sortedNotifications = React.useMemo(() => {
    return [...notifications].sort((a, b) => {
      const aRead = readSet.has(a.id);
      const bRead = readSet.has(b.id);
      if (aRead !== bRead) return aRead ? 1 : -1;
      return severityRank[a.severity] - severityRank[b.severity];
    });
  }, [notifications, readSet]);

  const filteredNotifications = React.useMemo(() => {
    let base = sortedNotifications;
    if (filter === 'order_alert') {
      base = base.filter((n) => n.type === 'order_alert' || n.type === 'address_alert');
    } else if (filter !== 'all') {
      base = base.filter((n) => n.type === filter);
    }
    if (unreadOnly) {
      base = base.filter((n) => !readSet.has(n.id));
    }
    return base;
  }, [sortedNotifications, filter, unreadOnly, readSet]);

  const filterCounts = React.useMemo(() => {
    const unreadBy = (predicate: (n: AdminNotificationItem) => boolean) =>
      notifications.filter((n) => predicate(n) && !readSet.has(n.id)).length;
    return {
      all: notifications.filter((n) => !readSet.has(n.id)).length,
      order_alert: unreadBy((n) => n.type === 'order_alert' || n.type === 'address_alert'),
      vendor_approval: unreadBy((n) => n.type === 'vendor_approval'),
      stock_alert: unreadBy((n) => n.type === 'stock_alert'),
      crm_inbox: unreadBy((n) => n.type === 'crm_inbox'),
      system_alert: unreadBy((n) => n.type === 'system_alert'),
    } as Record<NotificationFilterKey, number>;
  }, [notifications, readSet]);

  const setOwnerRead = async (read: boolean, id?: string) => {
    try {
      const response = await adminFetch('/api/admin/notifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'read', read, id }),
      });
      if (response.ok) await loadOwnerInbox();
    } catch {
      // Keep current read state
    }
  };

  const markRead = (id: string) =>
    id.startsWith('owner:')
      ? void setOwnerRead(true, id.slice(6))
      : setReadIds((prev) => (prev.includes(id) ? prev : [...prev, id]));

  const toggleRead = (id: string) =>
    id.startsWith('owner:')
      ? void setOwnerRead(!readSet.has(id), id.slice(6))
      : setReadIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]));

  const markAllRead = () => {
    setReadIds(legacyNotifications.map((n) => n.id));
    if (ownerInboxEnabled && ownerInbox.some((item) => !item.read)) void setOwnerRead(true);
  };

  const handleOpen = (n: AdminNotificationItem) => {
    markRead(n.id);
    setIsOpen(false);
    onOpenNotification(n);
  };

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([loadOwnerInbox(), onRefresh ? onRefresh() : Promise.resolve()]);
    } finally {
      setRefreshing(false);
    }
  };

  const filterTabs: Array<{ key: NotificationFilterKey; bn: string; en: string }> = [
    { key: 'all', bn: 'সব', en: 'All' },
    { key: 'order_alert', bn: 'অর্ডার', en: 'Orders' },
    { key: 'vendor_approval', bn: 'ভেন্ডর', en: 'Vendors' },
    { key: 'stock_alert', bn: 'স্টক', en: 'Catalog' },
    { key: 'crm_inbox', bn: 'ইনবক্স', en: 'Inbox' },
    { key: 'system_alert', bn: 'সিস্টেম', en: 'System' },
  ];

  return (
    <>
      {/* Bell trigger */}
      <button
        type="button"
        onClick={() => {
          setIsOpen(true);
          void loadOwnerInbox();
        }}
        aria-label={`${t('নোটিফিকেশন সেন্টার', 'Notification Center')}${
          unreadCount > 0 ? ` ${unreadCount > 99 ? '99+' : unreadCount}` : ''
        }`}
        aria-description={unreadCount > 0 ? `${unreadCount} ${t('টি অপঠিত', 'unread')}` : undefined}
        className={`relative min-w-11 min-h-11 flex items-center justify-center rounded-[var(--radius-sm)] border bg-surface text-ink hover:bg-bg transition-colors cursor-pointer ${
          hasUnreadDanger ? 'border-danger/45' : 'border-border'
        }`}
        title={t('নোটিফিকেশন সেন্টার', 'Notification Center')}
      >
        <span className="sr-only">{t('নোটিফিকেশন সেন্টার', 'Notification Center')} </span>
        <Bell className="w-4 h-4" aria-hidden="true" />
        {unreadCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute -top-1 -right-1 min-w-[18px] h-4 px-1 rounded-full bg-danger text-white text-[10px] font-bold tabular-nums flex items-center justify-center leading-none"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {/* Executive Notification Drawer */}
      <ResponsiveSheet
        open={isOpen}
        onOpenChange={setIsOpen}
        title={t('নোটিফিকেশন', 'Notifications')}
        description={
          unreadCount > 0
            ? t(
                `${unreadCount}টি অপঠিত · মোট ${notifications.length}টি বিজ্ঞপ্তি`,
                `${unreadCount} unread · ${notifications.length} total`
              )
            : t(
                `সব বিজ্ঞপ্তি পড়া হয়েছে · মোট ${notifications.length}টি`,
                `All caught up · ${notifications.length} total`
              )
        }
      >
        <div className="space-y-4">
          {/* Top Utility Toolbar: Read Scope Segmented Control + Mark All Read */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
            <div
              className="inline-flex items-center rounded-[var(--radius-sm)] border border-border bg-surface p-0.5"
              role="group"
              aria-label={t('পঠন অবস্থা ফিল্টার', 'Read status filter')}
            >
              <button
                type="button"
                onClick={() => setUnreadOnly(false)}
                aria-pressed={!unreadOnly}
                className={`min-h-8 px-3 rounded-[calc(var(--radius-sm)-2px)] text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  !unreadOnly ? 'bg-ink text-surface' : 'text-muted hover:text-ink'
                }`}
              >
                {t('সব', 'All')}
                <span className="ml-1.5 font-mono text-[11px] tabular-nums opacity-75">
                  {notifications.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setUnreadOnly(true)}
                aria-pressed={unreadOnly}
                className={`min-h-8 px-3 rounded-[calc(var(--radius-sm)-2px)] text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  unreadOnly ? 'bg-ink text-surface' : 'text-muted hover:text-ink'
                }`}
              >
                {t('অপঠিত', 'Unread')}
                <span className="ml-1.5 font-mono text-[11px] tabular-nums opacity-75">
                  {unreadCount}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={markAllRead}
                  className="inline-flex items-center gap-1.5 min-h-9 px-2.5 rounded-[var(--radius-sm)] text-xs font-medium text-ink hover:bg-surface border border-transparent hover:border-border transition-colors whitespace-nowrap cursor-pointer"
                >
                  <CheckCheck className="w-3.5 h-3.5 text-success" aria-hidden="true" />
                  <span>{t('সব পড়া চিহ্নিত করুন', 'Mark all read')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleManualRefresh()}
                disabled={refreshing}
                aria-label={t('রিফ্রেশ করুন', 'Refresh notifications')}
                title={t('রিফ্রেশ করুন', 'Refresh')}
                className="min-w-9 min-h-9 flex items-center justify-center rounded-[var(--radius-sm)] border border-border bg-surface text-muted hover:text-ink transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>

          {ownerInboxEnabled && ownerFeedError && (
            <div className="flex items-center justify-between gap-2 text-xs text-danger border border-danger/25 bg-danger/5 rounded-[var(--radius-sm)] px-3 py-2">
              <span>
                {t(
                  'সার্ভার ইনবক্স হালনাগাদ করা যায়নি।',
                  'Could not refresh server notifications.'
                )}
              </span>
              <button
                type="button"
                onClick={() => void handleManualRefresh()}
                className="font-semibold underline underline-offset-2 whitespace-nowrap cursor-pointer"
              >
                {t('আবার চেষ্টা করুন', 'Retry')}
              </button>
            </div>
          )}

          {/* Category Filter Bar — Clean Single-Line Segmented Tabs */}
          <div
            className="flex items-center gap-1 overflow-x-auto pb-1 -mx-1 px-1"
            role="tablist"
            aria-label={t('ক্যাটাগরি ফিল্টার', 'Category filter')}
          >
            {filterTabs.map((tab) => {
              const active = filter === tab.key;
              const count = filterCounts[tab.key];
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab.key)}
                  className={`min-h-9 px-3 rounded-[var(--radius-sm)] text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer border flex items-center gap-1.5 ${
                    active
                      ? 'bg-surface border-ink text-ink font-semibold'
                      : 'bg-transparent border-transparent text-muted hover:text-ink hover:bg-surface/70'
                  }`}
                >
                  <span>{t(tab.bn, tab.en)}</span>
                  {count > 0 && (
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        active ? 'text-ink' : 'text-danger'
                      }`}
                    >
                      {count > 99 ? '99+' : count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Notification Feed — Single Elevation, Hairline Dividers, Zero-Pill Metadata */}
          {filteredNotifications.length === 0 ? (
            <div className="py-14 px-4 text-center rounded-[var(--radius-md)] border border-border bg-surface">
              <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-[var(--radius-sm)] border border-border bg-bg text-muted">
                <Bell className="w-4 h-4" aria-hidden="true" />
              </div>
              <p className="text-sm font-semibold text-ink">
                {unreadOnly
                  ? t('কোনো অপঠিত নোটিফিকেশন নেই', 'No unread notifications')
                  : t('কোনো নোটিফিকেশন পাওয়া যায়নি', 'No notifications in this view')}
              </p>
              <p className="mt-1 text-xs text-muted">
                {t(
                  'নতুন অর্ডার, স্টক সতর্কতা বা ভেন্ডর অনুরোধ এলে এখানে দেখাবে।',
                  'New orders, stock alerts, and vendor updates will appear here.'
                )}
              </p>
              {(filter !== 'all' || unreadOnly) && (
                <button
                  type="button"
                  onClick={() => {
                    setFilter('all');
                    setUnreadOnly(false);
                  }}
                  className="mt-3 min-h-9 px-3 rounded-[var(--radius-sm)] border border-border bg-bg text-xs font-medium text-ink hover:border-ink transition-colors cursor-pointer"
                >
                  {t('সব নোটিফিকেশন দেখুন', 'Show all notifications')}
                </button>
              )}
            </div>
          ) : (
            <div className="rounded-[var(--radius-md)] border border-border bg-surface divide-y divide-border overflow-hidden">
              {filteredNotifications.map((n) => {
                const isRead = readSet.has(n.id);
                const severityText =
                  n.severity === 'danger'
                    ? t('জরুরি', 'Critical')
                    : n.severity === 'warning'
                    ? t('সতর্কতা', 'Action needed')
                    : null;

                return (
                  <div
                    key={n.id}
                    className={`group flex items-start gap-3 px-3.5 py-3 transition-colors duration-150 ${
                      isRead
                        ? 'bg-bg/40 hover:bg-surface'
                        : 'bg-surface hover:bg-bg/60'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleOpen(n)}
                      className="flex flex-1 items-start gap-3 min-w-0 text-left cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink rounded-[var(--radius-sm)]"
                    >
                      <NotificationCategoryIcon
                        type={n.type}
                        severity={n.severity}
                        isRead={isRead}
                      />

                      <div className="min-w-0 flex-1 space-y-1">
                        {/* Unboxed metadata row with typographic separators */}
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted tabular-nums">
                          <span className="font-medium text-muted">
                            {categoryLabel(n.type, locale)}
                          </span>
                          {severityText && !isRead && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  n.severity === 'danger'
                                    ? 'font-semibold text-danger'
                                    : 'font-semibold text-warning-ink'
                                }
                              >
                                {severityText}
                              </span>
                            </>
                          )}
                          {(n.timestampBn || n.timestampEn) && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{t(n.timestampBn, n.timestampEn)}</span>
                            </>
                          )}
                          {!isRead && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-ink">
                                {t('নতুন', 'New')}
                              </span>
                            </>
                          )}
                        </div>

                        <h4
                          className={`text-[13px] leading-snug break-words ${
                            isRead ? 'font-medium text-muted' : 'font-semibold text-ink'
                          }`}
                        >
                          {t(n.titleBn, n.titleEn)}
                        </h4>

                        {(n.descBn || n.descEn) && (
                          <p className="text-xs text-muted leading-relaxed line-clamp-2 break-words">
                            {t(n.descBn, n.descEn)}
                          </p>
                        )}
                      </div>

                      <ArrowUpRight
                        className="mt-1 h-4 w-4 shrink-0 text-muted/70 transition-transform duration-150 group-hover:text-ink group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                        aria-hidden="true"
                      />
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleRead(n.id);
                      }}
                      aria-label={
                        isRead
                          ? t('অপঠিত হিসেবে চিহ্নিত করুন', 'Mark as unread')
                          : t('পঠিত হিসেবে চিহ্নিত করুন', 'Mark as read')
                      }
                      title={
                        isRead
                          ? t('অপঠিত হিসেবে চিহ্নিত করুন', 'Mark as unread')
                          : t('পঠিত হিসেবে চিহ্নিত করুন', 'Mark as read')
                      }
                      className="min-w-9 min-h-9 flex items-center justify-center rounded-[var(--radius-sm)] text-muted hover:text-ink hover:bg-bg transition-colors shrink-0 cursor-pointer"
                    >
                      <CheckCheck
                        className={`w-4 h-4 ${isRead ? 'text-success' : 'text-muted/40'}`}
                        aria-hidden="true"
                      />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </ResponsiveSheet>
    </>
  );
}

export { isNotificationItem };
