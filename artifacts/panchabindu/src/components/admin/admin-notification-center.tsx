'use client';

// src/components/admin/admin-notification-center.tsx
// Executive Admin Notification Center:
//   - Persistent read-state in localStorage (with legacy sessionStorage migration & pruning)
//   - Server-synced owner inbox alerts when enabled
//   - Full-row click deep-links directly to the exact target record/section with scroll + highlight
//   - Clean single-elevation hairline list, zero-pill metadata, tabular numerals, botanical semantic color cues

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
      if (Array.isArray(parsed)) {
        return parsed.filter((v): v is string => typeof v === 'string');
      }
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

function categoryTextTone(
  type: AdminNotificationItem['type'],
  isRead: boolean
): string {
  switch (type) {
    case 'order_alert':
    case 'address_alert':
      return isRead
        ? 'text-blue-700/80 dark:text-blue-400/80'
        : 'text-blue-700 dark:text-blue-300';
    case 'vendor_approval':
      return isRead
        ? 'text-violet-700/80 dark:text-violet-400/80'
        : 'text-violet-700 dark:text-violet-300';
    case 'stock_alert':
      return isRead
        ? 'text-amber-800/85 dark:text-amber-400/80'
        : 'text-amber-800 dark:text-amber-300';
    case 'crm_inbox':
      return isRead
        ? 'text-teal-700/80 dark:text-teal-400/80'
        : 'text-teal-700 dark:text-teal-300';
    case 'system_alert':
      return isRead
        ? 'text-rose-700/80 dark:text-rose-400/80'
        : 'text-rose-700 dark:text-rose-300';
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

  let toneClass: string;
  if (!isRead && severity === 'danger') {
    toneClass =
      'border-rose-300 bg-rose-100 text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300';
  } else if (!isRead && severity === 'warning') {
    toneClass =
      'border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
  } else {
    switch (type) {
      case 'order_alert':
      case 'address_alert':
        toneClass = isRead
          ? 'border-blue-200/80 bg-blue-50/70 text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/35 dark:text-blue-300'
          : 'border-blue-300 bg-blue-100 text-blue-800 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-200';
        break;
      case 'vendor_approval':
        toneClass = isRead
          ? 'border-violet-200/80 bg-violet-50/70 text-violet-700 dark:border-violet-900/60 dark:bg-violet-950/35 dark:text-violet-300'
          : 'border-violet-300 bg-violet-100 text-violet-800 dark:border-violet-800 dark:bg-violet-950/60 dark:text-violet-200';
        break;
      case 'stock_alert':
        toneClass = isRead
          ? 'border-amber-200/80 bg-amber-50/70 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/35 dark:text-amber-300'
          : 'border-amber-300 bg-amber-100 text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200';
        break;
      case 'crm_inbox':
        toneClass = isRead
          ? 'border-teal-200/80 bg-teal-50/70 text-teal-700 dark:border-teal-900/60 dark:bg-teal-950/35 dark:text-teal-300'
          : 'border-teal-300 bg-teal-100 text-teal-800 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200';
        break;
      default:
        toneClass = isRead
          ? 'border-rose-200/80 bg-rose-50/70 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/35 dark:text-rose-300'
          : 'border-rose-300 bg-rose-100 text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200';
        break;
    }
  }

  return (
    <span
      aria-hidden="true"
      className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors ${toneClass}`}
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
        const response = await adminFetch('/api/admin/notifications?view=inbox', {
          signal,
        });
        if (response.ok) {
          setOwnerInbox(
            ((await response.json()) as { inbox: OwnerInboxItem[] }).inbox
          );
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
      if (document.visibilityState === 'visible') {
        void loadOwnerInbox(controller.signal);
      }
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
      const isStockEvent =
        item.event === 'low_stock' || item.event === 'out_of_stock';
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
      } else if (
        item.event === 'payout_request' ||
        item.event === 'payout_payment'
      ) {
        deepLink = {
          kind: 'vendor_payouts',
          status: item.event === 'payout_payment' ? 'paid' : 'requested',
        };
      } else if (item.event === 'important_inquiry') {
        deepLink = {
          kind: 'inbox',
          channel: 'customer',
          inquiryId: item.ref || undefined,
        };
      } else if (item.event === 'security_alert') {
        deepLink = { kind: 'executive_module', module: 'security' };
      } else if (item.event === 'system_failure') {
        deepLink = {
          kind: 'system_alert',
          tab: 'control_center',
          section: 'operations',
        };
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
        severity: [
          'security_alert',
          'financial_mismatch',
          'system_failure',
        ].includes(item.event)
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
      if (
        typeof document === 'undefined' ||
        document.visibilityState === 'visible'
      ) {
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
          ? ownerInbox
              .filter((item) => item.read)
              .map((item) => `owner:${item.id}`)
          : []),
      ]),
    [readIds, ownerInbox, ownerInboxEnabled]
  );

  const unreadCount = React.useMemo(
    () => notifications.filter((n) => !readSet.has(n.id)).length,
    [notifications, readSet]
  );

  const hasUnreadDanger = React.useMemo(
    () =>
      notifications.some((n) => n.severity === 'danger' && !readSet.has(n.id)),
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
      base = base.filter(
        (n) => n.type === 'order_alert' || n.type === 'address_alert'
      );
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
      order_alert: unreadBy(
        (n) => n.type === 'order_alert' || n.type === 'address_alert'
      ),
      vendor_approval: unreadBy((n) => n.type === 'vendor_approval'),
      stock_alert: unreadBy((n) => n.type === 'stock_alert'),
      crm_inbox: unreadBy((n) => n.type === 'crm_inbox'),
      system_alert: unreadBy((n) => n.type === 'system_alert'),
    } as Record<NotificationFilterKey, number>;
  }, [notifications, readSet]);

  const categoryTotals = React.useMemo(() => {
    const totalBy = (predicate: (n: AdminNotificationItem) => boolean) =>
      notifications.filter(predicate).length;
    return {
      all: notifications.length,
      order_alert: totalBy(
        (n) => n.type === 'order_alert' || n.type === 'address_alert'
      ),
      vendor_approval: totalBy((n) => n.type === 'vendor_approval'),
      stock_alert: totalBy((n) => n.type === 'stock_alert'),
      crm_inbox: totalBy((n) => n.type === 'crm_inbox'),
      system_alert: totalBy((n) => n.type === 'system_alert'),
    } as Record<NotificationFilterKey, number>;
  }, [notifications]);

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
      : setReadIds((prev) =>
          prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
        );

  const markAllRead = () => {
    setReadIds(legacyNotifications.map((n) => n.id));
    if (ownerInboxEnabled && ownerInbox.some((item) => !item.read)) {
      void setOwnerRead(true);
    }
  };

  const handleOpen = (n: AdminNotificationItem) => {
    markRead(n.id);
    setIsOpen(false);
    onOpenNotification(n);
  };

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        loadOwnerInbox(),
        onRefresh ? onRefresh() : Promise.resolve(),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  const filterTabs: Array<{
    key: NotificationFilterKey;
    bn: string;
    en: string;
    icon: React.ComponentType<{ className?: string }>;
    activeClass: string;
    hoverClass: string;
  }> = [
    {
      key: 'all',
      bn: 'সব',
      en: 'All',
      icon: Bell,
      activeClass:
        'bg-[#0c3527] text-white border-[#0c3527] shadow-xs dark:bg-emerald-700 dark:border-emerald-600',
      hoverClass:
        'hover:bg-emerald-50/80 hover:text-[#0c3527] dark:hover:bg-emerald-950/40 dark:hover:text-emerald-200',
    },
    {
      key: 'order_alert',
      bn: 'অর্ডার',
      en: 'Orders',
      icon: ShoppingBag,
      activeClass:
        'bg-blue-700 text-white border-blue-700 shadow-xs dark:bg-blue-600 dark:border-blue-500',
      hoverClass:
        'hover:bg-blue-50/80 hover:text-blue-900 dark:hover:bg-blue-950/40 dark:hover:text-blue-200',
    },
    {
      key: 'vendor_approval',
      bn: 'ভেন্ডর',
      en: 'Vendors',
      icon: Store,
      activeClass:
        'bg-violet-700 text-white border-violet-700 shadow-xs dark:bg-violet-600 dark:border-violet-500',
      hoverClass:
        'hover:bg-violet-50/80 hover:text-violet-900 dark:hover:bg-violet-950/40 dark:hover:text-violet-200',
    },
    {
      key: 'stock_alert',
      bn: 'স্টক',
      en: 'Catalog',
      icon: Package,
      activeClass:
        'bg-amber-700 text-white border-amber-700 shadow-xs dark:bg-amber-600 dark:border-amber-500',
      hoverClass:
        'hover:bg-amber-50/80 hover:text-amber-900 dark:hover:bg-amber-950/40 dark:hover:text-amber-200',
    },
    {
      key: 'crm_inbox',
      bn: 'ইনবক্স',
      en: 'Inbox',
      icon: MessageSquare,
      activeClass:
        'bg-teal-700 text-white border-teal-700 shadow-xs dark:bg-teal-600 dark:border-teal-500',
      hoverClass:
        'hover:bg-teal-50/80 hover:text-teal-900 dark:hover:bg-teal-950/40 dark:hover:text-teal-200',
    },
    {
      key: 'system_alert',
      bn: 'সিস্টেম',
      en: 'System',
      icon: ShieldAlert,
      activeClass:
        'bg-rose-700 text-white border-rose-700 shadow-xs dark:bg-rose-600 dark:border-rose-500',
      hoverClass:
        'hover:bg-rose-50/80 hover:text-rose-900 dark:hover:bg-rose-950/40 dark:hover:text-rose-200',
    },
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
        aria-description={
          unreadCount > 0 ? `${unreadCount} ${t('টি অপঠিত', 'unread')}` : undefined
        }
        className={`relative min-w-11 min-h-11 flex items-center justify-center rounded-[var(--radius-md)] border transition-colors cursor-pointer ${
          hasUnreadDanger
            ? 'border-rose-300 bg-rose-50/70 text-rose-800 hover:bg-rose-100/80 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200'
            : unreadCount > 0
              ? 'border-emerald-700/35 bg-emerald-50/60 text-[#0c3527] hover:bg-emerald-100/70 dark:border-emerald-700/50 dark:bg-emerald-950/40 dark:text-emerald-200'
              : 'border-border bg-surface text-ink hover:border-emerald-700/35 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/30'
        }`}
        title={t('নোটিফিকেশন সেন্টার', 'Notification Center')}
      >
        <span className="sr-only">
          {t('নোটিফিকেশন সেন্টার', 'Notification Center')}{' '}
        </span>
        <Bell className="w-4 h-4" aria-hidden="true" />
        {unreadCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold tabular-nums flex items-center justify-center leading-none ring-2 ring-bg shadow-xs"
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
          {/* Top Botanical Utility Band: Read Scope Toggle + Quick Actions */}
          <div className="relative overflow-hidden rounded-2xl border border-emerald-900/15 dark:border-emerald-700/35 bg-gradient-to-r from-[#0c3527]/[0.07] via-surface/70 to-teal-500/[0.05] dark:from-emerald-950/50 dark:via-surface dark:to-teal-950/30 p-3 space-y-3">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-[#0c3527] via-[#16834a] to-teal-500"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                className="inline-flex items-center rounded-xl border border-emerald-900/15 dark:border-emerald-800/50 bg-bg p-1 shadow-[var(--shadow-xs)]"
                role="group"
                aria-label={t('পঠন অবস্থা ফিল্টার', 'Read status filter')}
              >
                <button
                  type="button"
                  onClick={() => setUnreadOnly(false)}
                  aria-pressed={!unreadOnly}
                  className={`min-h-9 px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    !unreadOnly
                      ? 'bg-[#0c3527] text-white dark:bg-emerald-700'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  {t('সব', 'All')}
                  <span
                    className={`ml-1.5 font-mono text-[11px] tabular-nums ${
                      !unreadOnly ? 'text-emerald-100' : 'opacity-75'
                    }`}
                  >
                    {notifications.length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setUnreadOnly(true)}
                  aria-pressed={unreadOnly}
                  className={`min-h-9 px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    unreadOnly
                      ? 'bg-[#0c3527] text-white dark:bg-emerald-700'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  {t('অপঠিত', 'Unread')}
                  <span
                    className={`ml-1.5 font-mono text-[11px] tabular-nums ${
                      unreadOnly
                        ? 'text-emerald-100'
                        : unreadCount > 0
                          ? 'text-rose-700 dark:text-rose-400 font-bold'
                          : 'opacity-75'
                    }`}
                  >
                    {unreadCount}
                  </span>
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllRead}
                    className="inline-flex items-center gap-1.5 min-h-10 px-3 rounded-xl text-xs font-semibold text-emerald-900 dark:text-emerald-200 bg-emerald-50/90 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-700/25 dark:border-emerald-700/50 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <CheckCheck
                      className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400"
                      aria-hidden="true"
                    />
                    <span>{t('সব পড়া চিহ্নিত করুন', 'Mark all read')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleManualRefresh()}
                  disabled={refreshing}
                  aria-label={t('রিফ্রেশ করুন', 'Refresh notifications')}
                  title={t('রিফ্রেশ করুন', 'Refresh')}
                  className="min-w-10 min-h-10 flex items-center justify-center rounded-xl border border-emerald-900/15 dark:border-emerald-800/50 bg-bg text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors cursor-pointer disabled:opacity-50 shadow-[var(--shadow-xs)]"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                </button>
              </div>
            </div>

            {/* Clean inline breakdown bar */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] tabular-nums text-muted pt-1 border-t border-emerald-900/10 dark:border-emerald-800/35">
              <span className="font-semibold text-emerald-800 dark:text-emerald-300">
                {unreadCount > 0
                  ? t(`${unreadCount}টি মনোযোগ প্রয়োজন`, `${unreadCount} awaiting review`)
                  : t('সব বিজ্ঞপ্তি হালনাগাদ আছে', 'Inbox clear & up to date')}
              </span>
              {categoryTotals.order_alert > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-blue-700 dark:text-blue-300 font-medium">
                    {t('অর্ডার', 'Orders')} {categoryTotals.order_alert}
                  </span>
                </>
              )}
              {categoryTotals.stock_alert > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-800 dark:text-amber-300 font-medium">
                    {t('স্টক', 'Catalog')} {categoryTotals.stock_alert}
                  </span>
                </>
              )}
              {categoryTotals.vendor_approval > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-violet-700 dark:text-violet-300 font-medium">
                    {t('ভেন্ডর', 'Vendors')} {categoryTotals.vendor_approval}
                  </span>
                </>
              )}
            </div>
          </div>

          {ownerInboxEnabled && ownerFeedError && (
            <div className="flex items-center justify-between gap-2 text-xs text-rose-800 dark:text-rose-200 border border-rose-300/80 dark:border-rose-800 bg-rose-50/80 dark:bg-rose-950/40 rounded-xl px-3.5 py-2.5">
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

          {/* Category Filter Bar — Color-Coded Single-Line Segmented Tabs */}
          <div
            className="flex items-center gap-1.5 overflow-x-auto pb-1 -mx-1 px-1"
            role="tablist"
            aria-label={t('ক্যাটাগরি ফিল্টার', 'Category filter')}
          >
            {filterTabs.map((tab) => {
              const active = filter === tab.key;
              const unreadForTab = filterCounts[tab.key];
              const TabIcon = tab.icon;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab.key)}
                  className={`min-h-10 px-3 rounded-xl text-xs whitespace-nowrap shrink-0 transition-all cursor-pointer border flex items-center gap-1.5 ${
                    active
                      ? `${tab.activeClass} font-semibold`
                      : `bg-surface/70 border-border/80 text-muted font-medium ${tab.hoverClass}`
                  }`}
                >
                  <TabIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{t(tab.bn, tab.en)}</span>
                  {unreadForTab > 0 && (
                    <span
                      className={`font-mono text-[11px] font-bold tabular-nums ${
                        active ? 'text-white/90' : 'text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {unreadForTab > 99 ? '99+' : unreadForTab}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Notification Feed — Single Elevation, Hairline Dividers, Zero-Pill Metadata */}
          {filteredNotifications.length === 0 ? (
            <div className="py-14 px-4 text-center rounded-2xl border border-emerald-900/15 dark:border-border bg-gradient-to-b from-emerald-50/40 to-bg dark:from-emerald-950/20 dark:to-surface">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-700/20 bg-emerald-50 text-[#0c3527] dark:border-emerald-800/60 dark:bg-emerald-950/60 dark:text-emerald-300">
                <Bell className="w-5 h-5" aria-hidden="true" />
              </div>
              <p className="text-sm font-semibold text-ink">
                {unreadOnly
                  ? t('কোনো অপঠিত নোটিফিকেশন নেই', 'No unread notifications')
                  : t(
                      'কোনো নোটিফিকেশন পাওয়া যায়নি',
                      'No notifications in this view'
                    )}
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
                  className="mt-4 min-h-10 px-4 rounded-xl border border-emerald-800/25 bg-emerald-50/80 dark:bg-emerald-950/50 text-xs font-semibold text-[#0c3527] dark:text-emerald-200 hover:bg-[#0c3527] hover:text-white transition-colors cursor-pointer"
                >
                  {t('সব নোটিফিকেশন দেখুন', 'Show all notifications')}
                </button>
              )}
            </div>
          ) : (
            <div className="rounded-2xl border border-border bg-bg divide-y divide-border/80 overflow-hidden shadow-[var(--shadow-xs)]">
              {filteredNotifications.map((n) => {
                const isRead = readSet.has(n.id);
                const severityText =
                  n.severity === 'danger'
                    ? t('জরুরি', 'Critical')
                    : n.severity === 'warning'
                      ? t('সতর্কতা', 'Action needed')
                      : null;

                const rowSurfaceClass = isRead
                  ? 'bg-bg hover:bg-surface/75'
                  : n.severity === 'danger'
                    ? 'bg-rose-50/45 hover:bg-rose-50/75 dark:bg-rose-950/25 dark:hover:bg-rose-950/40'
                    : n.severity === 'warning'
                      ? 'bg-amber-50/45 hover:bg-amber-50/75 dark:bg-amber-950/25 dark:hover:bg-amber-950/40'
                      : 'bg-emerald-50/35 hover:bg-emerald-50/65 dark:bg-emerald-950/20 dark:hover:bg-emerald-950/35';

                return (
                  <div
                    key={n.id}
                    className={`group flex items-start gap-3 px-3.5 py-3.5 transition-colors duration-150 ${rowSurfaceClass}`}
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
                        {/* Unboxed metadata row with semantic colors & typographic separators */}
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted tabular-nums">
                          <span
                            className={`font-semibold ${categoryTextTone(
                              n.type,
                              isRead
                            )}`}
                          >
                            {categoryLabel(n.type, locale)}
                          </span>
                          {severityText && !isRead && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  n.severity === 'danger'
                                    ? 'font-semibold text-rose-700 dark:text-rose-400'
                                    : 'font-semibold text-amber-800 dark:text-amber-300'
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
                              <span className="font-semibold text-emerald-800 dark:text-emerald-300">
                                {t('নতুন', 'New')}
                              </span>
                            </>
                          )}
                        </div>

                        <h4
                          className={`text-[13px] leading-snug break-words ${
                            isRead
                              ? 'font-medium text-ink/80'
                              : 'font-semibold text-ink'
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
                        className="mt-1 h-4 w-4 shrink-0 text-muted/70 transition-transform duration-150 group-hover:text-emerald-700 dark:group-hover:text-emerald-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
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
                      className={`min-w-10 min-h-10 flex items-center justify-center rounded-xl transition-colors shrink-0 cursor-pointer ${
                        isRead
                          ? 'text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                          : 'text-muted/60 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:text-emerald-300 dark:hover:bg-emerald-950/40'
                      }`}
                    >
                      <CheckCheck className="w-4 h-4" aria-hidden="true" />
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
