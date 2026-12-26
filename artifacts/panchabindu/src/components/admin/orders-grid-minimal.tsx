'use client';

import * as React from 'react';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  PhoneCall,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Truck,
  UserRound,
  Wallet,
} from 'lucide-react';
import { formatPoishaToBdt } from '@/lib/money';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { FunctionInfoBadge } from '@/components/ui/primitives';
import { focusTargetAttr } from './admin-deep-link';
import type { OrderStatus } from '@/types/database.types';
import type { CourierProviderPublicDTO, OrderGridRowDTO } from '@/types/domain';
import {
  ORDER_STATUS_META,
  computeOrderPaymentSummary,
  getAllowedSecondaryStatuses,
  resolveDefaultActiveCourier,
  resolveOrderRiskSummary,
  resolveOrderTrackingDisplay,
  summarizeOrderStages,
  type OrderQueueFilter,
  type OrderRiskSummary,
  type OrderStageTab,
  type PendingMfsSubmissionLike,
} from '@/lib/admin/order-management';
import type { DispatchSheetMode } from './order-dispatch-sheet';

export type MinimalOrderRow = Partial<OrderGridRowDTO> & {
  callAttempts: number;
  callStatus?:
    | 'pending'
    | 'confirmed_yes'
    | 'not_answered_busy'
    | 'cancelled_no'
    | 'call_back_requested';
  callStatusNote?: string;
  internalStaffNote?: string;
  paymentTransactions?: Array<{
    trxId: string;
    provider: 'bkash' | 'nagad' | 'rocket';
    amountPoisha: number;
    status: string;
    submittedAt: string;
  }>;
  items?: Array<{
    productId: string;
    variantId: string;
    productNameBn: string;
    variantTitleBn: string;
    publicSku: string;
    quantity: number;
    unitSalePricePoisha: number;
    lineSubtotalPoisha: number;
  }>;
};

export interface OrdersGridMinimalProps {
  orders: MinimalOrderRow[];
  filteredOrders: MinimalOrderRow[];
  manualPaymentSubmissions: PendingMfsSubmissionLike[];
  courierHubProviders?: ReadonlyArray<CourierProviderPublicDTO>;
  locale: 'bn' | 'en';
  isVendor: boolean;
  isSuperAdmin: boolean;
  stageFilter: OrderStageTab;
  onStageFilterChange: (stage: OrderStageTab) => void;
  queueFilter: OrderQueueFilter;
  onQueueFilterChange: (queue: OrderQueueFilter) => void;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  selectedOrderNos: string[];
  onSelectedOrderNosChange: React.Dispatch<React.SetStateAction<string[]>>;
  pendingActionOrderNos: string[];
  trackingSyncAvailable: boolean;
  isSyncingTracking: boolean;
  onSyncTracking: () => void;
  onExportOrders: () => void;
  onOpenBulkCsv: () => void;
  onNewOrder: () => void;
  onUpdateStatus: (orderNos: string[], newStatus: OrderStatus) => void;
  onLogCall: (orderNo: string) => void;
  onOpenDispatch: (ord: MinimalOrderRow, mode: DispatchSheetMode) => void;
  onOpenMfs: (ord: MinimalOrderRow) => void;
  onOpenMessage: (ord: MinimalOrderRow) => void;
  onOpenPrint: (orderNo: string) => void;
  onOpenDetails: (ord: MinimalOrderRow) => void;
  onOpenCustomerProfile: (ord: MinimalOrderRow) => void;
  orderDate: string;
  orderPeriod?: { start: string; end: string };
  onOrderDateChange: (date: string) => void;
  onPrintSelected: () => void;
}

const STAGE_TABS: ReadonlyArray<{
  key: OrderStageTab;
  labelBn: string;
  labelEn: string;
  activeClass: string;
  inactiveCountClass: string;
  hoverClass: string;
}> = [
  {
    key: 'all',
    labelBn: 'সব',
    labelEn: 'All',
    activeClass:
      'bg-[#0c3527] text-white border-[#0c3527] shadow-sm dark:bg-emerald-700 dark:border-emerald-600',
    inactiveCountClass:
      'bg-emerald-900/10 text-[#0c3527] dark:bg-emerald-900/40 dark:text-emerald-200',
    hoverClass: 'hover:bg-emerald-50/80 hover:text-[#0c3527] dark:hover:bg-emerald-950/40 dark:hover:text-emerald-200',
  },
  {
    key: 'pending_confirmation',
    labelBn: 'কল বাকি',
    labelEn: 'Pending',
    activeClass:
      'bg-amber-700 text-white border-amber-700 shadow-sm dark:bg-amber-600 dark:border-amber-500',
    inactiveCountClass:
      'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
    hoverClass: 'hover:bg-amber-50/80 hover:text-amber-900 dark:hover:bg-amber-950/40 dark:hover:text-amber-200',
  },
  {
    key: 'confirmed',
    labelBn: 'কনফার্মড',
    labelEn: 'Confirmed',
    activeClass:
      'bg-blue-700 text-white border-blue-700 shadow-sm dark:bg-blue-600 dark:border-blue-500',
    inactiveCountClass:
      'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300',
    hoverClass: 'hover:bg-blue-50/80 hover:text-blue-900 dark:hover:bg-blue-950/40 dark:hover:text-blue-200',
  },
  {
    key: 'packed',
    labelBn: 'প্যাকড',
    labelEn: 'Packed',
    activeClass:
      'bg-violet-700 text-white border-violet-700 shadow-sm dark:bg-violet-600 dark:border-violet-500',
    inactiveCountClass:
      'bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-300',
    hoverClass: 'hover:bg-violet-50/80 hover:text-violet-900 dark:hover:bg-violet-950/40 dark:hover:text-violet-200',
  },
  {
    key: 'in_transit',
    labelBn: 'শিপড / পথে',
    labelEn: 'In Transit',
    activeClass:
      'bg-teal-700 text-white border-teal-700 shadow-sm dark:bg-teal-600 dark:border-teal-500',
    inactiveCountClass:
      'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300',
    hoverClass: 'hover:bg-teal-50/80 hover:text-teal-900 dark:hover:bg-teal-950/40 dark:hover:text-teal-200',
  },
  {
    key: 'delivered',
    labelBn: 'ডেলিভার্ড',
    labelEn: 'Delivered',
    activeClass:
      'bg-emerald-700 text-white border-emerald-700 shadow-sm dark:bg-emerald-600 dark:border-emerald-500',
    inactiveCountClass:
      'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
    hoverClass: 'hover:bg-emerald-50/80 hover:text-emerald-900 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-200',
  },
  {
    key: 'closed',
    labelBn: 'বাতিল / রিটার্ন',
    labelEn: 'Closed',
    activeClass:
      'bg-rose-700 text-white border-rose-700 shadow-sm dark:bg-rose-600 dark:border-rose-500',
    inactiveCountClass:
      'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
    hoverClass: 'hover:bg-rose-50/80 hover:text-rose-900 dark:hover:bg-rose-950/40 dark:hover:text-rose-200',
  },
];

function getStatusToneClass(status: OrderStatus | undefined): string {
  if (status === 'packed') {
    return 'text-violet-800 dark:text-violet-300';
  }
  const tone = status ? ORDER_STATUS_META[status]?.tone : 'muted';
  switch (tone) {
    case 'emerald':
      return 'text-emerald-800 dark:text-emerald-300';
    case 'amber':
      return 'text-amber-800 dark:text-amber-300';
    case 'rose':
      return 'text-rose-800 dark:text-rose-300';
    case 'sky':
      return 'text-blue-800 dark:text-sky-300';
    default:
      return 'text-muted';
  }
}

function getStatusSelectSurfaceClass(status: OrderStatus | undefined): string {
  if (status === 'packed') {
    return 'border-violet-300/80 bg-violet-50/75 text-violet-900 hover:border-violet-500 dark:border-violet-800/70 dark:bg-violet-950/35 dark:text-violet-200';
  }
  if (status === 'shipped' || status === 'out_for_delivery') {
    return 'border-teal-300/80 bg-teal-50/75 text-teal-900 hover:border-teal-500 dark:border-teal-800/70 dark:bg-teal-950/35 dark:text-teal-200';
  }
  const tone = status ? ORDER_STATUS_META[status]?.tone : 'muted';
  switch (tone) {
    case 'emerald':
      return 'border-emerald-300/80 bg-emerald-50/75 text-emerald-900 hover:border-emerald-500 dark:border-emerald-800/70 dark:bg-emerald-950/35 dark:text-emerald-200';
    case 'amber':
      return 'border-amber-300/80 bg-amber-50/75 text-amber-900 hover:border-amber-500 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-200';
    case 'rose':
      return 'border-rose-300/80 bg-rose-50/75 text-rose-900 hover:border-rose-500 dark:border-rose-800/70 dark:bg-rose-950/35 dark:text-rose-200';
    case 'sky':
      return 'border-blue-300/80 bg-blue-50/75 text-blue-900 hover:border-blue-500 dark:border-blue-800/70 dark:bg-blue-950/35 dark:text-blue-200';
    default:
      return 'border-border bg-surface text-ink hover:border-ink';
  }
}

function getCourierAccentClass(courierLabel: string): string {
  const lower = courierLabel.toLowerCase();
  if (lower.includes('pathao')) {
    return 'text-rose-700 dark:text-rose-300';
  }
  if (lower.includes('steadfast')) {
    return 'text-teal-700 dark:text-teal-300';
  }
  if (lower.includes('post') || lower.includes('ডাক')) {
    return 'text-amber-700 dark:text-amber-300';
  }
  return 'text-ink';
}

function getRiskToneClasses(tone: OrderRiskSummary['tone']): string {
  switch (tone) {
    case 'rose':
      return 'border-rose-300/90 dark:border-rose-800 text-rose-800 dark:text-rose-300 bg-rose-50/90 dark:bg-rose-950/40';
    case 'amber':
      return 'border-amber-300/90 dark:border-amber-800 text-amber-800 dark:text-amber-300 bg-amber-50/90 dark:bg-amber-950/40';
    default:
      return 'border-emerald-300/90 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 bg-emerald-50/90 dark:bg-emerald-950/40';
  }
}

function formatShortOrderDate(iso: string | undefined, locale: 'bn' | 'en'): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(locale === 'bn' ? 'bn-BD' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Dhaka',
  });
}

export function OrdersGridMinimal({
  orders,
  filteredOrders,
  manualPaymentSubmissions,
  courierHubProviders,
  locale,
  isVendor,
  isSuperAdmin,
  stageFilter,
  onStageFilterChange,
  queueFilter,
  onQueueFilterChange,
  searchQuery,
  onSearchQueryChange,
  selectedOrderNos,
  onSelectedOrderNosChange,
  pendingActionOrderNos,
  trackingSyncAvailable,
  isSyncingTracking,
  onSyncTracking,
  onExportOrders,
  onOpenBulkCsv,
  onNewOrder,
  onUpdateStatus,
  onLogCall,
  onOpenDispatch,
  onOpenMfs,
  onOpenMessage,
  onOpenPrint,
  onOpenDetails,
  onOpenCustomerProfile,
  orderDate,
  orderPeriod,
  onOrderDateChange,
  onPrintSelected,
}: OrdersGridMinimalProps) {
  const bn = locale === 'bn';
  const defaultCourierProvider = React.useMemo(
    () => resolveDefaultActiveCourier(courierHubProviders),
    [courierHubProviders]
  );
  const [openMenuOrderNo, setOpenMenuOrderNo] = React.useState<string | null>(null);
  const [dayOpen, setDayOpen] = React.useState<Record<string, boolean>>({});
  const dayKey = (iso?: string) => {
    const date = new Date(iso ?? '');
    return Number.isNaN(date.getTime())
      ? ''
      : new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Dhaka',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(date);
  };
  const days = React.useMemo(() => {
    const groups = new Map<string, MinimalOrderRow[]>();
    for (const order of filteredOrders) {
      const date = dayKey(order.createdAt);
      groups.set(date, [...(groups.get(date) ?? []), order]);
    }
    return [...groups.entries()].sort(([a], [b]) => b.localeCompare(a));
  }, [filteredOrders]);
  const groupedRows = days.flatMap(([date, rows], index) =>
    rows.map((ord, rowIndex) => ({
      ord,
      date,
      index,
      first: rowIndex === 0,
      count: rows.length,
      rows,
    }))
  );
  const selectDay = (rows: MinimalOrderRow[]) => {
    const numbers = rows
      .map((r) => r.orderNo)
      .filter((n): n is string => Boolean(n));
    onSelectedOrderNosChange((selected) =>
      numbers.every((n) => selected.includes(n))
        ? selected.filter((n) => !numbers.includes(n))
        : [...new Set([...selected, ...numbers])]
    );
  };
  const dayControls = (
    date: string,
    index: number,
    count: number,
    rows: MinimalOrderRow[]
  ) => {
    const expanded = dayOpen[date] ?? index === 0;
    const allDaySelected =
      rows.length > 0 &&
      rows.every((r) => Boolean(r.orderNo && selectedOrderNos.includes(r.orderNo)));
    return (
      <div
        className={`flex items-center gap-3 px-3.5 py-2 text-xs font-semibold border-y transition-colors ${
          expanded
            ? 'bg-emerald-950/[0.04] border-emerald-900/12 dark:bg-emerald-950/30 dark:border-emerald-800/40'
            : 'bg-surface/80 border-border/80 hover:bg-emerald-950/[0.03] dark:hover:bg-emerald-950/20'
        }`}
      >
        {!isVendor && (
          <input
            type="checkbox"
            aria-label={
              bn
                ? `${date || 'তারিখ নেই'} দিনের সব অর্ডার নির্বাচন`
                : `Select orders for ${date || 'unknown date'}`
            }
            checked={allDaySelected}
            onChange={() => selectDay(rows)}
            className="cursor-pointer"
          />
        )}
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() =>
            setDayOpen((previous) => ({ ...previous, [date]: !expanded }))
          }
          className="flex flex-1 items-center gap-2 text-left min-h-[44px] lg:min-h-[34px] cursor-pointer"
        >
          <span
            aria-hidden="true"
            className={`inline-flex h-5 w-5 items-center justify-center rounded-md transition-colors ${
              expanded
                ? 'bg-[#0c3527] text-white dark:bg-emerald-700'
                : 'bg-bg border border-border text-muted'
            }`}
          >
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
          </span>
          <Calendar
            className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400 shrink-0"
            aria-hidden="true"
          />
          <span className="font-mono font-bold text-[#0c3527] dark:text-emerald-200 tabular-nums">
            {date || (bn ? 'তারিখ নেই' : 'Unknown date')}
          </span>
          <span aria-hidden="true" className="text-muted">
            ·
          </span>
          <span className="font-medium text-muted tabular-nums">
            {formatLocaleNumber(count, locale)} {bn ? 'টি অর্ডার' : 'orders'}
          </span>
        </button>
      </div>
    );
  };

  React.useEffect(() => {
    if (!openMenuOrderNo) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-order-row-menu="true"]')) return;
      setOpenMenuOrderNo(null);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuOrderNo(null);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [openMenuOrderNo]);

  const stageCounts = React.useMemo(() => summarizeOrderStages(orders), [orders]);

  const missingCourierCount = React.useMemo(
    () =>
      orders.filter((o) => o.courierReadiness && !o.courierReadiness.isReady)
        .length,
    [orders]
  );

  const highRiskCount = React.useMemo(
    () => orders.filter((o) => resolveOrderRiskSummary(o).tier === 'high').length,
    [orders]
  );

  const pendingSubmissionByOrderNo = React.useMemo(() => {
    const map = new Map<string, PendingMfsSubmissionLike>();
    for (const sub of manualPaymentSubmissions) {
      if (
        sub.status === 'pending_verification' ||
        sub.status === 'submitted' ||
        sub.status === 'under_review'
      ) {
        map.set(sub.orderNo, sub);
      }
    }
    return map;
  }, [manualPaymentSubmissions]);

  const approvedSubmissionByOrderNo = React.useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const submission of manualPaymentSubmissions) {
      if (submission.status !== 'approved') continue;
      const ids = map.get(submission.orderNo) ?? new Set<string>();
      ids.add(submission.trxId.trim().toUpperCase());
      map.set(submission.orderNo, ids);
    }
    return map;
  }, [manualPaymentSubmissions]);
  const paymentForOrder = (order: MinimalOrderRow) => {
    const pending = order.orderNo
      ? pendingSubmissionByOrderNo.get(order.orderNo)
      : undefined;
    const approved = order.orderNo
      ? approvedSubmissionByOrderNo.get(order.orderNo)
      : undefined;
    const sameTrx = Boolean(
      order.manualPaymentTrxId &&
        approved?.has(order.manualPaymentTrxId.trim().toUpperCase())
    );
    return computeOrderPaymentSummary(
      sameTrx && !pending ? { ...order, manualPaymentTrxId: undefined } : order,
      pending
    );
  };

  const allVisibleSelected =
    filteredOrders.length > 0 &&
    filteredOrders.every(
      (o) => o.orderNo && selectedOrderNos.includes(o.orderNo)
    );

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      onSelectedOrderNosChange([]);
    } else {
      onSelectedOrderNosChange(
        filteredOrders.map((o) => o.orderNo ?? '').filter(Boolean)
      );
    }
  };

  const toggleSelectOrder = (orderNo: string) => {
    onSelectedOrderNosChange((prev) =>
      prev.includes(orderNo)
        ? prev.filter((id) => id !== orderNo)
        : [...prev, orderNo]
    );
  };

  const bulkShipEligible = React.useMemo(
    () =>
      orders
        .filter(
          (ord) =>
            ord.orderNo &&
            selectedOrderNos.includes(ord.orderNo) &&
            ord.status === 'packed' &&
            Boolean(ord.trackingCode?.trim() || ord.consignmentId?.trim())
        )
        .map((ord) => ord.orderNo!),
    [orders, selectedOrderNos]
  );

  const hasActiveFilters = Boolean(
    stageFilter !== 'all' ||
      queueFilter !== 'ALL' ||
      orderDate ||
      orderPeriod ||
      searchQuery.trim()
  );

  const renderPrimaryAction = (
    ord: MinimalOrderRow,
    isBusy: boolean,
    tracking: ReturnType<typeof resolveOrderTrackingDisplay>
  ) => {
    const status = ord.status;
    if (isVendor || !ord.orderNo) return null;

    if (status === 'pending_confirmation') {
      return (
        <button
          type="button"
          disabled={isBusy}
          onClick={() => onUpdateStatus([ord.orderNo!], 'confirmed')}
          className="min-h-[44px] md:min-h-[34px] w-full justify-center px-3 py-1.5 rounded-[var(--radius-sm)] bg-blue-700 text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5 shadow-xs transition-colors"
        >
          {isBusy ? (
            <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>{bn ? 'কনফার্ম করুন' : 'Confirm'}</span>
        </button>
      );
    }

    if (status === 'confirmed') {
      return (
        <button
          type="button"
          disabled={isBusy}
          onClick={() => onUpdateStatus([ord.orderNo!], 'packed')}
          className="min-h-[44px] md:min-h-[34px] w-full justify-center px-3 py-1.5 rounded-[var(--radius-sm)] bg-violet-700 text-white hover:bg-violet-800 dark:bg-violet-600 dark:hover:bg-violet-500 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5 shadow-xs transition-colors"
        >
          {isBusy && (
            <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          )}
          <span>{bn ? 'প্যাকড করুন' : 'Mark Packed'}</span>
        </button>
      );
    }

    if (status === 'packed') {
      return (
        <button
          type="button"
          disabled={isBusy}
          onClick={() => onOpenDispatch(ord, 'ship')}
          className="min-h-[44px] md:min-h-[34px] w-full justify-center px-3 py-1.5 rounded-[var(--radius-sm)] bg-gradient-to-r from-[#0c3527] to-[#16834a] text-white hover:from-[#124835] hover:to-[#15803d] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5 shadow-xs transition-all"
        >
          <Truck className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{bn ? 'কুরিয়ার ও শিপ' : 'Courier & Ship'}</span>
        </button>
      );
    }

    if (status === 'shipped') {
      return (
        <div className="space-y-1.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onOpenDispatch(ord, 'out_for_delivery')}
            className="min-h-[44px] md:min-h-[34px] w-full justify-center px-3 py-1.5 rounded-[var(--radius-sm)] bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5 shadow-xs transition-colors"
          >
            <Truck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{bn ? 'আউট ফর ডেলিভারি' : 'Out for Delivery'}</span>
          </button>
          <div className="flex items-center gap-1.5 text-[11px] text-muted">
            <span className="truncate max-w-[140px]">
              {tracking.courierLabel}
            </span>
            {tracking.trackingUrl && (
              <>
                <span aria-hidden="true">·</span>
                <a
                  href={tracking.trackingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-teal-700 dark:text-teal-300 font-medium hover:underline inline-flex items-center gap-0.5 whitespace-nowrap"
                >
                  <span>{bn ? 'লিংক' : 'Link'}</span>
                  <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
                </a>
              </>
            )}
          </div>
        </div>
      );
    }

    if (status === 'out_for_delivery') {
      return (
        <button
          type="button"
          disabled={isBusy}
          onClick={() => onUpdateStatus([ord.orderNo!], 'delivered')}
          className="min-h-[44px] md:min-h-[34px] w-full justify-center px-3 py-1.5 rounded-[var(--radius-sm)] border border-emerald-600 bg-emerald-50 text-emerald-900 hover:bg-emerald-700 hover:text-white dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-200 dark:hover:bg-emerald-600 dark:hover:text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5 transition-colors"
        >
          {isBusy ? (
            <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>{bn ? 'ডেলিভার্ড করুন' : 'Mark Delivered'}</span>
        </button>
      );
    }

    if (status === 'return_initiated') {
      return (
        <button
          type="button"
          disabled={isBusy}
          onClick={() => onUpdateStatus([ord.orderNo!], 'returned')}
          className="min-h-[44px] md:min-h-[34px] w-full justify-center px-3 py-1.5 rounded-[var(--radius-sm)] border border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-700 hover:text-white dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200 dark:hover:bg-rose-600 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 transition-colors"
        >
          {bn ? 'রিটার্ন সম্পন্ন' : 'Mark Returned'}
        </button>
      );
    }

    return null;
  };

  const editableStatuses = (status: OrderStatus | undefined): OrderStatus[] => {
    if (!status) return [];
    const options = new Set<OrderStatus>([
      status,
      ...getAllowedSecondaryStatuses(status),
    ]);
    const primaryNext: Partial<Record<OrderStatus, OrderStatus>> = {
      pending_confirmation: 'confirmed',
      confirmed: 'packed',
      packed: 'shipped',
      shipped: 'out_for_delivery',
      out_for_delivery: 'delivered',
    };
    const next = primaryNext[status];
    if (next) options.add(next);
    if (status === 'return_initiated') options.add('returned');
    return [...options];
  };

  const updateOrderStatusFromSelect = (
    ord: MinimalOrderRow,
    nextStatus: OrderStatus
  ) => {
    if (!ord.orderNo || !ord.status || nextStatus === ord.status) return;
    // Keep courier booking/handover steps in their existing guided sheets.
    if (ord.status === 'packed' && nextStatus === 'shipped') {
      onOpenDispatch(ord, 'ship');
      return;
    }
    if (ord.status === 'shipped' && nextStatus === 'out_for_delivery') {
      onOpenDispatch(ord, 'out_for_delivery');
      return;
    }
    onUpdateStatus([ord.orderNo], nextStatus);
  };

  const renderStatusDropdown = (ord: MinimalOrderRow, isBusy: boolean) => {
    const statusMeta = ord.status ? ORDER_STATUS_META[ord.status] : null;
    if (isVendor || !ord.status || !ord.orderNo) {
      return (
        <p className={`text-[11px] font-semibold ${getStatusToneClass(ord.status)}`}>
          {statusMeta ? (bn ? statusMeta.bn : statusMeta.en) : ord.status ?? '—'}
        </p>
      );
    }
    return (
      <label className="relative block min-w-0 space-y-1">
        <span className="sr-only">
          {bn
            ? `অর্ডার ${ord.orderNo}-এর অবস্থা`
            : `Status for order ${ord.orderNo}`}
        </span>
        <span className="relative block">
          <select
            value={ord.status}
            disabled={isBusy}
            aria-label={
              bn
                ? `অর্ডার ${ord.orderNo}-এর অবস্থা`
                : `Status for order ${ord.orderNo}`
            }
            onChange={(event) =>
              updateOrderStatusFromSelect(ord, event.target.value as OrderStatus)
            }
            className={`min-h-[44px] md:min-h-[36px] w-full appearance-none rounded-lg border py-1.5 pl-3 pr-9 text-base md:text-xs font-semibold shadow-[var(--shadow-xs)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-wait disabled:opacity-60 cursor-pointer ${getStatusSelectSurfaceClass(
              ord.status
            )}`}
          >
            {editableStatuses(ord.status).map((status) => {
              const meta = ORDER_STATUS_META[status];
              return (
                <option key={status} value={status}>
                  {bn ? meta.bn : meta.en}
                </option>
              );
            })}
          </select>
          <ChevronDown
            className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-current opacity-70"
            aria-hidden="true"
          />
        </span>
      </label>
    );
  };

  const renderRiskStatus = (ord: MinimalOrderRow, layout: 'card' | 'table') => {
    const risk = resolveOrderRiskSummary(ord);
    const RiskIcon =
      risk.tier === 'high'
        ? ShieldAlert
        : risk.tier === 'medium'
          ? Shield
          : ShieldCheck;

    const badge = (
      <span
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--radius-sm)] border text-[11px] font-semibold whitespace-nowrap tabular-nums ${getRiskToneClasses(
          risk.tone
        )}`}
      >
        <RiskIcon className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>{bn ? risk.labelBn : risk.labelEn}</span>
        {/* No reduced opacity: 85% drops emerald-700 to ~4.3:1 (axe color-contrast). */}
        <span className="font-mono text-[10px] text-ink">
          ({formatLocaleNumber(risk.score, locale)})
        </span>
      </span>
    );

    if (layout === 'card') {
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          {badge}
          {risk.isAdvanceMandatory && (
            <span className="text-[10px] font-semibold text-amber-800 dark:text-amber-300 whitespace-nowrap">
              · {bn ? 'অগ্রিম আবশ্যক' : 'Advance req.'}
            </span>
          )}
          {risk.isDuplicateFlagged && (
            <span className="text-[10px] font-semibold text-rose-700 dark:text-rose-300 whitespace-nowrap">
              · {bn ? 'সম্ভাব্য ডুপ্লিকেট' : 'Duplicate'}
            </span>
          )}
        </div>
      );
    }

    return (
      <div className="space-y-1">
        {badge}
        {risk.isAdvanceMandatory && (
          <p className="text-[10px] font-semibold text-amber-800 dark:text-amber-300">
            {bn ? 'অগ্রিম আবশ্যক' : 'Advance required'}
          </p>
        )}
        {risk.isDuplicateFlagged && (
          <p className="text-[10px] font-semibold text-rose-700 dark:text-rose-300">
            {bn ? 'সম্ভাব্য ডুপ্লিকেট' : 'Possible duplicate'}
          </p>
        )}
      </div>
    );
  };

  return (
    <section className="space-y-4 min-w-0">
      {/* 1. Botanical Emerald Orders Command Header */}
      <div className="relative overflow-hidden rounded-2xl border border-emerald-900/15 dark:border-emerald-500/20 bg-gradient-to-r from-[#0c3527]/[0.07] via-bg to-teal-500/[0.05] dark:from-emerald-950/55 dark:via-surface dark:to-teal-950/30 p-4 sm:p-5 shadow-[var(--shadow-xs)]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-[#0c3527] via-[#16834a] to-teal-500"
        />
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0c3527] to-[#16834a] text-white shadow-sm">
              <ShoppingBag className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg sm:text-xl font-bold text-[#0c3527] dark:text-emerald-100 tracking-tight">
                  {bn ? 'অর্ডার ম্যানেজমেন্ট' : 'Orders'}
                </h1>
                <FunctionInfoBadge
                  locale={locale}
                  titleBn="অর্ডার ম্যানেজমেন্ট কাজের ধাপ"
                  termEn="Order Workflow"
                  explanationBn="প্রতিটি অর্ডার ৫ ধাপে পরিচালিত হয়: ১) কল করে ঠিকানা ও অর্ডার কনফার্ম করুন, ২) বিকাশ/অগ্রিম থাকলে যাচাই করুন, ৩) প্যাকড করে প্রিন্ট স্লিপ নিন, ৪) কুরিয়ার ও ট্র্যাকিং যুক্ত করে শিপড করুন, ৫) ডেলিভারড বা রিটার্ন নিশ্চিত করুন।"
                  explanationEn="Every order follows 5 steps: 1) Confirm address by call, 2) Verify any bKash/advance payment, 3) Mark packed & print slip, 4) Assign courier/tracking & ship, 5) Complete Delivered or Return."
                  impactBn="প্রতি ধাপের পরিবর্তন স্টক, কুরিয়ার COD ও ভেন্ডর এসক্রো ব্যালেন্সে স্বয়ংক্রিয়ভাবে হিসাব হয়।"
                  impactEn="Each transition automatically updates inventory reservation, courier COD, and vendor escrow balances."
                />
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted tabular-nums">
                <span className="font-mono font-semibold text-emerald-800 dark:text-emerald-300">
                  {formatLocaleNumber(filteredOrders.length, locale)}
                  {filteredOrders.length !== orders.length
                    ? ` / ${formatLocaleNumber(orders.length, locale)}`
                    : ''}{' '}
                  {bn ? 'টি অর্ডার' : 'orders'}
                </span>
                {highRiskCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => onQueueFilterChange('HIGH_RISK')}
                      className="font-semibold text-rose-700 dark:text-rose-300 hover:underline cursor-pointer"
                    >
                      {formatLocaleNumber(highRiskCount, locale)}{' '}
                      {bn ? 'উচ্চ ঝুঁকি' : 'high risk'}
                    </button>
                  </>
                )}
                {!isVendor && missingCourierCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => onQueueFilterChange('MISSING_COURIER')}
                      className="font-semibold text-amber-800 dark:text-amber-300 hover:underline cursor-pointer"
                    >
                      {formatLocaleNumber(missingCourierCount, locale)}{' '}
                      {bn ? 'কুরিয়ার অসম্পূর্ণ' : 'incomplete courier'}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <FunctionInfoBadge
              locale={locale}
              titleBn="অর্ডার টুলবার বাটনসমূহ"
              termEn="Toolbar Actions"
              explanationBn="• সিঙ্ক: কুরিয়ারের লাইভ ট্র্যাকিং আপডেট আনে। • অর্ডার CSV: ব্যাকআপের জন্য অর্ডার ডাউনলোড করে। • পাঠাও CSV এক্সপোর্ট: নির্বাচিত অর্ডার থাকলে সেগুলো, নইলে দৃশ্যমান অর্ডারগুলো Pathao ফরম্যাটে খোলে; চাইলে প্যানেলে Steadfast/BD Post বেছে নিতে পারবেন। • নতুন অর্ডার: Facebook/WhatsApp/ফোন অর্ডার ম্যানুয়ালি এন্ট্রি করে।"
              explanationEn="• Sync: refreshes courier tracking. • Order backup CSV: downloads orders for backup. • Pathao CSV Export: opens selected orders (or visible orders when none are selected) in the Pathao format; Steadfast and BD Post remain available in the panel. • New Order: creates manual Facebook/WhatsApp/phone orders."
            />
            {trackingSyncAvailable && (
              <button
                type="button"
                disabled={isSyncingTracking}
                onClick={onSyncTracking}
                className="min-h-[44px] md:min-h-[38px] px-3 py-1.5 border border-sky-300/80 dark:border-sky-800/70 bg-sky-50/75 dark:bg-sky-950/35 hover:bg-sky-100/80 dark:hover:bg-sky-900/45 text-sky-900 dark:text-sky-200 font-semibold rounded-[var(--radius-md)] inline-flex items-center gap-1.5 text-xs transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isSyncingTracking ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{bn ? 'সিঙ্ক' : 'Sync'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onExportOrders}
              data-testid="export-orders-csv-btn"
              title={
                bn
                  ? 'সাপ্তাহিক ব্যাকআপের জন্য সব অর্ডার CSV ফাইলে ডাউনলোড করুন (Export Orders to CSV)'
                  : 'Download weekly backup of orders as CSV'
              }
              className="min-h-[44px] md:min-h-[38px] px-3 py-1.5 border border-emerald-900/20 dark:border-emerald-700/50 bg-bg hover:bg-emerald-50/70 dark:hover:bg-emerald-950/35 text-ink font-semibold rounded-[var(--radius-md)] inline-flex items-center gap-1.5 text-xs transition-colors cursor-pointer whitespace-nowrap shadow-[var(--shadow-xs)]"
            >
              <Download
                className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400"
                aria-hidden="true"
              />
              <span>{bn ? 'অর্ডার ব্যাকআপ CSV' : 'Order backup CSV'}</span>
            </button>

            {!isVendor && (
              <>
                <button
                  type="button"
                  onClick={onOpenBulkCsv}
                  className="min-h-[44px] md:min-h-[38px] px-3 py-1.5 border border-teal-700/25 dark:border-teal-700/60 bg-teal-50/80 dark:bg-teal-950/40 hover:bg-teal-100/80 dark:hover:bg-teal-900/50 text-teal-900 dark:text-teal-200 font-semibold rounded-[var(--radius-md)] inline-flex items-center gap-1.5 text-xs transition-colors cursor-pointer whitespace-nowrap shadow-[var(--shadow-xs)]"
                >
                  <Truck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{bn ? 'পাঠাও CSV এক্সপোর্ট' : 'Pathao CSV Export'}</span>
                </button>

                <button
                  type="button"
                  onClick={onNewOrder}
                  className="min-h-[44px] md:min-h-[38px] px-4 py-1.5 rounded-[var(--radius-md)] bg-gradient-to-r from-[#0c3527] to-[#16834a] text-white hover:from-[#124835] hover:to-[#15803d] font-semibold inline-flex items-center gap-1.5 text-xs transition-all cursor-pointer whitespace-nowrap shadow-sm"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>{bn ? 'নতুন অর্ডার' : 'New Order'}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* 2. Color-Coded Stage Pipeline + Unified Filter & Date Operations Card */}
      <div className="rounded-2xl border border-border bg-bg shadow-[var(--shadow-xs)] divide-y divide-border/80 overflow-hidden">
        {/* Stage Tabs */}
        <div className="p-2 bg-surface/60">
          <div
            role="tablist"
            aria-label={bn ? 'অর্ডার ধাপ' : 'Order stages'}
            className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
          >
            {STAGE_TABS.map((tab) => {
              const active = stageFilter === tab.key;
              const count = stageCounts[tab.key];
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onStageFilterChange(tab.key)}
                  className={`min-h-[44px] md:min-h-[38px] px-3.5 rounded-xl border text-xs whitespace-nowrap shrink-0 transition-all cursor-pointer inline-flex items-center gap-2 ${
                    active
                      ? `${tab.activeClass} font-semibold`
                      : `border-transparent bg-transparent text-muted font-medium ${tab.hoverClass}`
                  }`}
                >
                  <span>{bn ? tab.labelBn : tab.labelEn}</span>
                  <span
                    className={`rounded-md px-1.5 py-0.5 font-mono font-bold tabular-nums text-[10px] leading-none ${
                      active ? 'bg-white/20 text-white' : tab.inactiveCountClass
                    }`}
                  >
                    {formatLocaleNumber(count, locale)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Search, Queue Filter & Date/Print Controls */}
        <div className="p-3 sm:p-3.5 space-y-3 bg-bg">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search
                className="w-4 h-4 text-emerald-700/70 dark:text-emerald-400/80 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchQueryChange(e.target.value)}
                placeholder={
                  bn
                    ? 'অর্ডার নম্বর, গ্রাহকের নাম, ফোন, কুরিয়ার বা ট্র্যাকিং কোড খুঁজুন...'
                    : 'Search order no, customer, phone, courier, or tracking...'
                }
                className="w-full min-h-[44px] md:min-h-[38px] pl-9 pr-3 py-1.5 text-base md:text-xs bg-surface/50 text-ink border border-border rounded-[var(--radius-md)] focus:bg-bg focus:outline-none focus:border-emerald-700"
              />
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 min-w-0">
              <select
                aria-label={bn ? 'করণীয় ফিল্টার' : 'Filter by queue'}
                value={queueFilter}
                onChange={(e) =>
                  onQueueFilterChange(e.target.value as OrderQueueFilter)
                }
                className={`min-h-[44px] md:min-h-[38px] min-w-0 max-w-full px-3 py-1.5 text-base md:text-xs border rounded-[var(--radius-md)] focus:outline-none focus:border-emerald-700 cursor-pointer font-medium ${
                  queueFilter !== 'ALL'
                    ? 'border-amber-400 bg-amber-50/70 text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200'
                    : 'bg-surface/50 text-ink border-border'
                }`}
              >
                <option value="ALL">{bn ? 'সব করণীয়' : 'All Queues'}</option>
                {!isVendor && (
                  <option value="MISSING_COURIER">
                    {bn
                      ? `কুরিয়ার তথ্য অসম্পূর্ণ (${formatLocaleNumber(missingCourierCount, locale)})`
                      : `Incomplete Courier Info (${missingCourierCount})`}
                  </option>
                )}
                <option value="HIGH_RISK">
                  {bn
                    ? `উচ্চ ঝুঁকি (${formatLocaleNumber(highRiskCount, locale)})`
                    : `High Risk (${highRiskCount})`}
                </option>
                <option value="CALL_TO_CONFIRM">
                  {bn ? 'কল বাকি' : 'Pending Call'}
                </option>
                <option value="VERIFY_BKASH_TRX">
                  {bn ? 'পেমেন্ট যাচাই বাকি' : 'Verify payment'}
                </option>
                <option value="COLLECT_MANDATORY_ADVANCE">
                  {bn ? 'অগ্রিম বাকি' : 'Advance Due'}
                </option>
                <option value="FIX_ADDRESS">
                  {bn ? 'ঠিকানা সংশোধন' : 'Fix Address'}
                </option>
                <option value="READY_TO_PACK">
                  {bn ? 'প্যাকিং বাকি' : 'Ready to Pack'}
                </option>
                <option value="READY_TO_BOOK_COURIER">
                  {bn ? 'কুরিয়ার যুক্ত করা বাকি' : 'Needs Courier'}
                </option>
                <option value="HANDOVER_TO_COURIER">
                  {bn ? 'কুরিয়ারে হস্তান্তর' : 'Courier handover'}
                </option>
                <option value="SHIP_OVERDUE">
                  {bn ? 'পাঠাতে দেরি হচ্ছে' : 'Overdue shipments'}
                </option>
                <option value="AWAITING_COD_REMITTANCE">
                  {bn ? 'সিওডি জমা বাকি' : 'COD settlement'}
                </option>
                <option value="PROCESS_PENDING_RETURN">
                  {bn ? 'রিটার্ন প্রক্রিয়াধীন' : 'Pending Return'}
                </option>
              </select>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    onStageFilterChange('all');
                    onQueueFilterChange('ALL');
                    onSearchQueryChange('');
                    onOrderDateChange('');
                  }}
                  className="min-h-[44px] md:min-h-[38px] px-2.5 rounded-[var(--radius-md)] border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/35 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100/80 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{bn ? 'রিসেট' : 'Reset'}</span>
                </button>
              )}
              <FunctionInfoBadge
                locale={locale}
                titleBn="করণীয় ও সার্চ ফিল্টার"
                termEn="Queue Filters"
                explanationBn="অর্ডার নম্বর, মোবাইল, নাম বা ট্র্যাকিং কোড দিয়ে খুঁজুন। পাশের ড্রপডাউন থেকে 'বিকাশ যাচাই বাকি', 'কল বাকি', 'উচ্চ ঝুঁকি' বা 'কুরিয়ার তথ্য অসম্পূর্ণ' বেছে জরুরি কাজগুলো আলাদা করে নিন।"
                explanationEn="Search by order no, phone, customer name, or tracking code. Use the queue dropdown to isolate pending bKash verifications, confirmation calls, high-risk orders, or incomplete courier details."
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5 items-end justify-between pt-2.5 border-t border-border/70">
            <div className="flex flex-wrap items-end gap-2.5">
              <label className="text-[11px] font-semibold text-muted">
                <span className="inline-flex items-center gap-1.5 text-ink">
                  <Calendar
                    className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400"
                    aria-hidden="true"
                  />
                  <span>
                    {bn
                      ? 'অর্ডারের তারিখ (বাংলাদেশ সময়)'
                      : 'Order date (Bangladesh time)'}
                  </span>
                </span>
                <input
                  type="date"
                  value={orderDate}
                  onChange={(event) => onOrderDateChange(event.target.value)}
                  className="block mt-1 min-h-[44px] md:min-h-[36px] text-base md:text-xs border border-border rounded-[var(--radius-md)] px-2.5 bg-surface/50 text-ink focus:bg-bg"
                />
              </label>
              {orderPeriod && (
                <p className="text-xs text-muted pb-1.5 font-mono tabular-nums">
                  {bn ? 'অর্ডারের সময়সীমা' : 'Order placement range'}:{' '}
                  <bdi className="text-ink font-semibold">
                    {orderPeriod.start} → {orderPeriod.end}
                  </bdi>
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={toggleSelectAll}
                className={`min-h-[44px] md:min-h-[36px] px-3 rounded-[var(--radius-md)] border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  allVisibleSelected
                    ? 'border-emerald-700/40 bg-emerald-50 text-emerald-900 dark:border-emerald-600/60 dark:bg-emerald-950/40 dark:text-emerald-200'
                    : 'border-border bg-surface/60 text-ink hover:border-emerald-700/40 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/25'
                }`}
              >
                {allVisibleSelected
                  ? bn
                    ? 'দৃশ্যমান নির্বাচন বাতিল'
                    : 'Deselect visible'
                  : bn
                    ? 'দিনের অর্ডার নির্বাচন'
                    : 'Select visible orders'}
              </button>
              <button
                type="button"
                disabled={isVendor || !selectedOrderNos.length}
                onClick={onPrintSelected}
                className={`min-h-[44px] md:min-h-[36px] px-3 rounded-[var(--radius-md)] border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  !isVendor && selectedOrderNos.length > 0
                    ? 'border-violet-700/40 bg-violet-50 text-violet-900 hover:bg-violet-700 hover:text-white dark:border-violet-600/60 dark:bg-violet-950/40 dark:text-violet-200 dark:hover:bg-violet-600 cursor-pointer'
                    : 'border-border bg-surface/40 text-muted disabled:opacity-50'
                }`}
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{bn ? 'নির্বাচিত প্রিন্ট' : 'Print selected'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Contextual Bulk Action Bar */}
      {selectedOrderNos.length > 0 && !isVendor && (
        <div className="px-4 py-3 border border-emerald-700/35 dark:border-emerald-600/40 rounded-2xl bg-gradient-to-r from-emerald-50/90 via-bg to-teal-50/70 dark:from-emerald-950/55 dark:via-surface dark:to-teal-950/35 flex flex-wrap items-center justify-between gap-3 text-xs shadow-xs">
          <span className="font-bold text-[#0c3527] dark:text-emerald-200 tabular-nums inline-flex items-center gap-2">
            <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-[#0c3527] text-white px-1.5 font-mono text-[11px] dark:bg-emerald-600">
              {formatLocaleNumber(selectedOrderNos.length, locale)}
            </span>
            <span>
              {bn
                ? `${formatLocaleNumber(selectedOrderNos.length, locale)} টি অর্ডার নির্বাচিত`
                : `${selectedOrderNos.length} orders selected`}
            </span>
            <FunctionInfoBadge
              locale={locale}
              titleBn="বাল্ক স্ট্যাটাস পরিবর্তন"
              termEn="Bulk Actions"
              explanationBn="চেকবক্সে নির্বাচিত একাধিক অর্ডার একসাথে কনফার্ম, প্যাকড বা শিপড করা যায়। শুধুমাত্র ট্র্যাকিং কোড যুক্ত অর্ডারগুলোই একসাথে 'শিপড' করা যাবে।"
              explanationEn="Update multiple checked orders at once to Confirmed, Packed, or Shipped. Only orders that already have a courier tracking code are eligible for bulk Ship."
            />
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onUpdateStatus(selectedOrderNos, 'confirmed')}
              className="min-h-[36px] px-3 py-1 rounded-[var(--radius-sm)] border border-blue-300 bg-blue-50 text-blue-900 hover:bg-blue-700 hover:text-white dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200 dark:hover:bg-blue-600 font-semibold cursor-pointer transition-colors"
            >
              {bn ? 'কনফার্ম' : 'Confirm'}
            </button>
            <button
              type="button"
              onClick={() => onUpdateStatus(selectedOrderNos, 'packed')}
              className="min-h-[36px] px-3 py-1 rounded-[var(--radius-sm)] border border-violet-300 bg-violet-50 text-violet-900 hover:bg-violet-700 hover:text-white dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-200 dark:hover:bg-violet-600 font-semibold cursor-pointer transition-colors"
            >
              {bn ? 'প্যাকড' : 'Mark Packed'}
            </button>
            {bulkShipEligible.length > 0 && (
              <button
                type="button"
                onClick={() => onUpdateStatus(bulkShipEligible, 'shipped')}
                className="min-h-[36px] px-3 py-1 rounded-[var(--radius-sm)] bg-gradient-to-r from-[#0c3527] to-[#16834a] text-white hover:from-[#124835] hover:to-[#15803d] font-semibold cursor-pointer shadow-xs transition-all"
              >
                {bn
                  ? `শিপড (${formatLocaleNumber(bulkShipEligible.length, locale)})`
                  : `Ship (${bulkShipEligible.length})`}
              </button>
            )}
            <button
              type="button"
              onClick={() => onSelectedOrderNosChange([])}
              className="min-h-[36px] px-2.5 text-muted hover:text-rose-700 dark:hover:text-rose-300 font-medium cursor-pointer transition-colors"
            >
              {bn ? 'বাতিল' : 'Clear'}
            </button>
          </div>
        </div>
      )}

      {/* 4. Empty State OR Orders List / Table */}
      <div data-focus-target={focusTargetAttr('section', 'orders-queue')}>
        {filteredOrders.length === 0 ? (
          <div className="py-14 px-4 text-center border border-emerald-900/15 dark:border-border rounded-2xl bg-gradient-to-b from-surface/70 to-bg">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-900/10 text-[#0c3527] dark:bg-emerald-950/60 dark:text-emerald-300">
              <ShoppingBag className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="text-sm font-semibold text-ink">
              {bn ? 'কোনো অর্ডার পাওয়া যায়নি' : 'No matching orders found'}
            </p>
            <p className="text-xs text-muted mt-1">
              {bn
                ? 'ফিল্টার পরিবর্তন করুন অথবা নতুন অর্ডার যুক্ত করুন।'
                : 'Adjust your filters or create a new order.'}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  onStageFilterChange('all');
                  onQueueFilterChange('ALL');
                  onSearchQueryChange('');
                  onOrderDateChange('');
                }}
                className="mt-4 min-h-[40px] px-4 rounded-[var(--radius-md)] border border-emerald-700/30 bg-emerald-50/70 dark:bg-emerald-950/40 text-xs font-semibold text-[#0c3527] dark:text-emerald-200 hover:bg-[#0c3527] hover:text-white transition-colors cursor-pointer"
              >
                {bn ? 'সব অর্ডার দেখুন' : 'Show all orders'}
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="lg:hidden space-y-2.5">
              {groupedRows.map(
                ({ ord, date, index, first, count, rows }, idx) => {
                  const orderNo = ord.orderNo ?? `row-${idx}`;
                  const isBusy = Boolean(
                    ord.orderNo && pendingActionOrderNos.includes(ord.orderNo)
                  );
                  const payment = paymentForOrder(ord);
                  const tracking = resolveOrderTrackingDisplay(
                    ord,
                    locale,
                    defaultCourierProvider
                  );
                  const canEditCourier =
                    !isVendor &&
                    Boolean(ord.status) &&
                    ['confirmed', 'packed', 'shipped', 'out_for_delivery'].includes(
                      ord.status!
                    );

                  return (
                    <React.Fragment key={ord.id ?? orderNo}>
                      {first && (
                        <div className="overflow-hidden rounded-xl border border-border">
                          {dayControls(date, index, count, rows)}
                        </div>
                      )}
                      {(dayOpen[date] ?? index === 0) && (
                        <article
                          data-focus-target={
                            ord.orderNo
                              ? focusTargetAttr('order', ord.orderNo)
                              : undefined
                          }
                          className="rounded-2xl border border-border bg-bg p-4 shadow-[var(--shadow-xs)] space-y-3 text-xs transition-shadow hover:shadow-[var(--shadow-sm)]"
                        >
                          {/* Card Top: Order No + Status */}
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-bold text-[#0c3527] dark:text-emerald-300 text-sm">
                                  {ord.orderNo}
                                </span>
                                <span className="text-[11px] text-muted">
                                  {formatShortOrderDate(ord.createdAt, locale)}
                                </span>
                              </div>
                              <p className="font-semibold text-ink truncate mt-0.5">
                                {ord.customerName}
                              </p>
                              <p className="text-muted text-[11px]">
                                <span className="font-mono text-ink">
                                  {ord.customerPhone}
                                </span>
                                {ord.districtNameBn
                                  ? ` · ${ord.districtNameBn}`
                                  : ''}
                              </p>
                            </div>
                            <div className="w-40 max-w-[46%] shrink-0">
                              {renderStatusDropdown(ord, isBusy)}
                            </div>
                          </div>

                          {/* Risk Status Badge */}
                          {renderRiskStatus(ord, 'card')}

                          {/* 3-Column Payment Breakdown */}
                          <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xl border border-border/80 bg-surface/60 tabular-nums">
                            <div>
                              <span className="block text-[10px] text-muted">
                                {bn ? 'মোট' : 'Total'}
                              </span>
                              <span className="font-semibold text-ink">
                                {formatPoishaToBdt(payment.totalPoisha, locale)}
                              </span>
                            </div>
                            <div>
                              <span className="block text-[10px] text-muted">
                                {bn ? 'অগ্রিম / জমা' : 'Paid'}
                              </span>
                              <span
                                className={
                                  payment.verifiedPaidPoisha > 0
                                    ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                    : 'font-medium text-ink'
                                }
                              >
                                {formatPoishaToBdt(
                                  payment.verifiedPaidPoisha,
                                  locale
                                )}
                              </span>
                              {payment.hasPendingVerification && (
                                <span className="block text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                                  {bn ? 'যাচাই বাকি' : 'Pending verify'}
                                </span>
                              )}
                            </div>
                            <div className="text-right">
                              <span className="block text-[10px] text-muted">
                                {bn ? 'বাকি (COD)' : 'Due (COD)'}
                              </span>
                              <span
                                className={`font-bold ${
                                  payment.isFullyPaid
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-ink'
                                }`}
                              >
                                {payment.isFullyPaid
                                  ? bn
                                    ? 'পরিশোধিত'
                                    : 'Paid'
                                  : formatPoishaToBdt(
                                      payment.duePoisha,
                                      locale
                                    )}
                              </span>
                            </div>
                          </div>
                          {!isVendor &&
                            (payment.hasPendingVerification ||
                              (!payment.isFullyPaid &&
                                payment.verifiedPaidPoisha === 0 &&
                                !approvedSubmissionByOrderNo.has(
                                  ord.orderNo ?? ''
                                ))) &&
                            ord.status !== 'cancelled' &&
                            ord.status !== 'returned' && (
                              <button
                                type="button"
                                onClick={() => onOpenMfs(ord)}
                                className={`inline-flex min-h-[44px] items-center rounded-lg border px-3 text-[11px] font-semibold transition-colors cursor-pointer text-left ${
                                  payment.hasPendingVerification
                                    ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
                                    : 'border-emerald-800/20 bg-emerald-50/60 text-[#0c3527] hover:bg-emerald-100/70 dark:border-emerald-800/60 dark:bg-emerald-950/35 dark:text-emerald-200'
                                }`}
                              >
                                {payment.hasPendingVerification
                                  ? bn
                                    ? `বিকাশ যাচাই বাকি (${payment.trxId ?? 'TrxID'})`
                                    : `Verify bKash (${payment.trxId ?? 'TrxID'})`
                                  : bn
                                    ? '+ বিকাশ / অগ্রিম যাচাই করুন'
                                    : '+ Verify bKash / Advance'}
                              </button>
                            )}

                          {/* Courier & Tracking Line */}
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              <span
                                className={`font-semibold ${getCourierAccentClass(
                                  tracking.courierLabel
                                )}`}
                              >
                                {tracking.courierLabel}
                              </span>
                              {tracking.trackingCode && (
                                <>
                                  <span className="text-muted">·</span>
                                  <span className="font-mono text-muted">
                                    {tracking.trackingCode}
                                  </span>
                                  {tracking.hasInvalidTrackingCode && (
                                    <span className="text-[10px] font-semibold text-rose-700 dark:text-rose-400">
                                      ({bn ? 'অবৈধ কোড' : 'Invalid code'})
                                    </span>
                                  )}
                                </>
                              )}
                              {tracking.trackingUrl && (
                                <a
                                  href={tracking.trackingUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 px-1.5 md:px-0 text-teal-700 dark:text-teal-300 font-medium underline inline-flex items-center justify-center gap-0.5 ml-1"
                                >
                                  <span>{bn ? 'ট্র্যাকিং' : 'Track'}</span>
                                  <ExternalLink
                                    className="w-2.5 h-2.5"
                                    aria-hidden="true"
                                  />
                                </a>
                              )}
                              {ord.courierBookingStatus === 'failed' && (
                                <button
                                  type="button"
                                  onClick={() => onOpenDispatch(ord, 'out_for_delivery')}
                                  className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-700 dark:text-rose-300 text-[10px] font-semibold hover:underline cursor-pointer"
                                  title={ord.courierBookingError ?? undefined}
                                >
                                  {bn ? 'বুকিং ব্যর্থ · রিট্রাই' : 'Booking Failed · Retry'}
                                </button>
                              )}
                              {ord.courierBookingStatus === 'booked' && ord.courierStatus && (
                                <span className="px-1.5 py-0.5 rounded bg-teal-500/10 text-teal-700 dark:text-teal-300 text-[10px] font-medium">
                                  {ord.courierStatus.replace(/_/g, ' ')}
                                </span>
                              )}
                            </div>

                            {canEditCourier && (
                              <button
                                type="button"
                                onClick={() => onOpenDispatch(ord, 'edit')}
                                className="min-h-[44px] inline-flex items-center text-teal-700 dark:text-teal-300 font-medium hover:underline cursor-pointer whitespace-nowrap"
                              >
                                {bn ? 'কুরিয়ার এডিট' : 'Edit courier'}
                              </button>
                            )}
                          </div>

                          {/* Card Footer: Primary CTA + Call, Message, Print, Details */}
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/70">
                            <div>{renderPrimaryAction(ord, isBusy, tracking)}</div>
                            <div className="flex items-center gap-1.5">
                              {!isVendor && ord.customerPhone && (
                                <a
                                  href={`tel:${ord.customerPhone.replace(/[^\d+]/g, '')}`}
                                  onClick={() => {
                                    if (ord.orderNo) onLogCall(ord.orderNo);
                                  }}
                                  title={bn ? 'কল করুন' : 'Call'}
                                  aria-label={bn ? 'কল করুন' : 'Call'}
                                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center border border-emerald-200 dark:border-emerald-900 rounded-[var(--radius-sm)] bg-emerald-50/70 dark:bg-emerald-950/35 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100"
                                >
                                  <PhoneCall
                                    className="w-3.5 h-3.5"
                                    aria-hidden="true"
                                  />
                                </a>
                              )}
                              {!isVendor && (
                                <button
                                  type="button"
                                  onClick={() => onOpenMessage(ord)}
                                  title={bn ? 'মেসেজ পাঠান' : 'Message'}
                                  aria-label={bn ? 'মেসেজ পাঠান' : 'Message'}
                                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center border border-sky-200 dark:border-sky-900 rounded-[var(--radius-sm)] bg-sky-50/70 dark:bg-sky-950/35 text-sky-800 dark:text-sky-300 hover:bg-sky-100 cursor-pointer"
                                >
                                  <MessageSquare
                                    className="w-3.5 h-3.5"
                                    aria-hidden="true"
                                  />
                                </button>
                              )}
                              {ord.orderNo && (
                                <button
                                  type="button"
                                  onClick={() => onOpenPrint(ord.orderNo!)}
                                  title={bn ? 'প্রিন্ট প্রিভিউ' : 'Print preview'}
                                  aria-label={
                                    bn ? 'প্রিন্ট প্রিভিউ' : 'Print preview'
                                  }
                                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center border border-violet-200 dark:border-violet-900 rounded-[var(--radius-sm)] bg-violet-50/70 dark:bg-violet-950/35 text-violet-800 dark:text-violet-300 hover:bg-violet-100 cursor-pointer"
                                >
                                  <Printer
                                    className="w-3.5 h-3.5"
                                    aria-hidden="true"
                                  />
                                </button>
                              )}
                              {!isVendor && ord.orderNo && (
                                <button
                                  type="button"
                                  onClick={() => onOpenCustomerProfile(ord)}
                                  title={
                                    bn
                                      ? 'CRM গ্রাহক প্রোফাইল'
                                      : 'CRM customer profile'
                                  }
                                  aria-label={
                                    bn
                                      ? 'CRM গ্রাহক প্রোফাইল'
                                      : 'CRM customer profile'
                                  }
                                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center border border-amber-200 dark:border-amber-900 rounded-[var(--radius-sm)] bg-amber-50/70 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300 hover:bg-amber-100 cursor-pointer"
                                >
                                  <UserRound
                                    className="w-4 h-4"
                                    aria-hidden="true"
                                  />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onOpenDetails(ord)}
                                className="min-h-[44px] px-3 py-1.5 border border-emerald-800/25 dark:border-emerald-700/60 rounded-[var(--radius-sm)] bg-emerald-50/60 dark:bg-emerald-950/35 text-[#0c3527] dark:text-emerald-200 hover:bg-[#0c3527] hover:text-white font-semibold cursor-pointer whitespace-nowrap transition-colors"
                              >
                                {bn ? 'বিস্তারিত' : 'Details'}
                              </button>
                            </div>
                          </div>
                        </article>
                      )}
                    </React.Fragment>
                  );
                }
              )}
            </div>

            {/* Desktop Streamlined 6-Column Table */}
            <div className="hidden lg:block overflow-hidden rounded-2xl border border-emerald-900/15 dark:border-border bg-bg shadow-[var(--shadow-xs)]">
              <div
                tabIndex={0}
                role="region"
                aria-label={
                  locale === 'bn' ? 'অর্ডার তালিকা টেবিল' : 'Orders list table'
                }
                className="relative overflow-x-auto"
              >
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-emerald-900/15 dark:border-border bg-gradient-to-r from-[#0c3527]/[0.05] via-surface to-teal-500/[0.04] dark:from-emerald-950/45 dark:via-surface dark:to-teal-950/25 text-[11px] font-semibold text-muted">
                      {!isVendor && (
                        <th className="py-3 pl-3.5 pr-1 w-8">
                          <input
                            type="checkbox"
                            aria-label={
                              bn
                                ? 'সব অর্ডার নির্বাচন করুন'
                                : 'Select all orders'
                            }
                            checked={allVisibleSelected}
                            onChange={toggleSelectAll}
                            className="cursor-pointer"
                          />
                        </th>
                      )}
                      <th className="py-3 px-3 font-semibold">
                        <span className="inline-flex items-center gap-1">
                          <span>
                            {bn ? 'অর্ডার ও গ্রাহক' : 'Order & Customer'}
                          </span>
                          <FunctionInfoBadge
                            locale={locale}
                            titleBn="অর্ডার ও গ্রাহক তথ্য (Order & Customer)"
                            termEn="Order & Customer"
                            explanationBn="এখানে অর্ডারের ইউনিক নম্বর, অর্ডারের তারিখ, গ্রাহকের নাম, মোবাইল নম্বর এবং জেলা ও উপজেলার নাম দেখা যায়। কোনো অর্ডারের ঠিকানা বা কুরিয়ার তথ্য অসম্পূর্ণ থাকলে নিচে লাল রঙের সতর্কবার্তা দেখায়।"
                            explanationEn="Displays the unique order number, order date, customer name, mobile number, and district/upazila location. Incomplete address or courier routing fields are flagged in red."
                            whereItWorksBn="অর্ডার মাস্টার গ্রিডের প্রথম কলামে কাজ করে এবং অর্ডার ডিটেইলস শিট ও সিআরএম কাস্টমার প্রোফাইলের সাথে যুক্ত।"
                            onOffBehaviorBn="অর্ডার নম্বরের ওপর ক্লিক করলে ডান পাশ থেকে পূর্ণ 'অর্ডার ডিটেইলস ও এডিট প্যানেল' পপ-আপ শিট হিসেবে খুলবে, যেখানে নাম, ফোন, ঠিকানা, পণ্য ও পেমেন্ট সব পরিবর্তন ও সেভ করা যায়।"
                            impactBn="অপারেটররা এক নজরে গ্রাহকের পরিচয় ও ঠিকানা দেখে নিতে পারেন এবং ১ ক্লিকেই পুরো অর্ডার এডিট করতে পারেন।"
                          />
                        </span>
                      </th>
                      <th className="py-3 px-3 font-semibold">
                        <span className="inline-flex items-center gap-1">
                          <span>
                            {bn ? 'কুরিয়ার ও ট্র্যাকিং' : 'Courier & Tracking'}
                          </span>
                          <FunctionInfoBadge
                            locale={locale}
                            titleBn="কুরিয়ার ও ট্র্যাকিং কোড (Courier & Tracking)"
                            termEn="Courier & Tracking"
                            explanationBn="অর্ডারটি কোন কুরিয়ারে (Steadfast, Pathao, ডাক বিভাগ বা কাস্টম কুরিয়ার) পাঠানো হচ্ছে, তার ট্র্যাকিং কোড এবং অফিসিয়াল লাইভ ট্র্যাকিং লিংক এখানে দেখায়।"
                            explanationEn="Shows assigned courier provider, tracking code, and clickable live tracking link. Flags incomplete courier geo fields and allows editing dispatch info."
                            whereItWorksBn="অর্ডার গ্রিড, কুরিয়ার ডিসপ্যাচ শিট, কুরিয়ার বাল্ক CSV এবং গ্রাহকের অর্ডার ট্র্যাকিং পেজের সাথে সরাসরি যুক্ত।"
                            onOffBehaviorBn="'কুরিয়ার যোগ / পরিবর্তনের' লিংকে ক্লিক করলে কুরিয়ার ডিসপ্যাচ শিট খোলে। ট্র্যাকিং কোড বসিয়ে সেভ করলে সাথে সাথে অফিসিয়াল ট্র্যাকিং লিংক চালু (On) হয়ে যায়।"
                            impactBn="ডুপ্লিকেট ট্র্যাকিং কোড স্বয়ংক্রিয়ভাবে ব্লক করে এবং গ্রাহক নিজের অর্ডার ট্র্যাকিং পেজে লাইভ অবস্থান দেখতে পান।"
                          />
                        </span>
                      </th>
                      <th className="py-3 px-3 font-semibold w-[215px]">
                        <span className="inline-flex items-center gap-1">
                          <span>{bn ? 'হিসাব' : 'Payment'}</span>
                          <FunctionInfoBadge
                            locale={locale}
                            titleBn="পেমেন্ট, বিকাশ যাচাই ও COD হিসাব"
                            termEn="Payment & bKash"
                            explanationBn="অর্ডারের মোট বিল, গ্রাহকের জমা দেওয়া যাচাইকৃত অগ্রিম (Verified Advance) এবং ডেলিভারির সময় কুরিয়ার কত টাকা আদায় করবে (বাকি COD) তা পয়সা-নিখুঁতভাবে দেখায়।"
                            explanationEn="Shows Total Payable, Verified Advance, and remaining COD to collect. Click the bKash verify link to open the Payment Hub and verify TrxIDs."
                            whereItWorksBn="অর্ডার গ্রিড, অর্ডার ডিটেইলস পেমেন্ট হাব, প্রিন্ট ইনভয়েস এবং কুরিয়ার বাল্ক CSV-র AmountToCollect কলামের সাথে যুক্ত।"
                            onOffBehaviorBn="'বিকাশ যাচাই বাকি' বা '+ বিকাশ / অগ্রিম যাচাই করুন' বাটনে ক্লিক করলে পেমেন্ট যাচাই প্যানেল খোলে। TrxID যাচাই (Verify) করলেই বাকি COD কমে যায়; যাচাই না হওয়া পর্যন্ত (Pending) টাকা COD থেকে কাটা হয় না।"
                            formula="Due COD = Total Payable − Verified Advance"
                            impactBn="ভুয়া বা অযাচাইকৃত বিকাশ TrxID দিয়ে কম COD আদায় হওয়ার ঝুঁকি শতভাগ বন্ধ করে।"
                          />
                        </span>
                      </th>
                      <th className="py-3 px-3 font-semibold w-[154px]">
                        <span className="inline-flex items-center gap-1">
                          <span>{bn ? 'রিস্ক স্ট্যাটাস' : 'Risk Status'}</span>
                          <FunctionInfoBadge
                            locale={locale}
                            titleBn="অর্ডার ঝুঁকি ও ফ্রড যাচাই (Risk Status)"
                            termEn="Risk & Fraud Score"
                            explanationBn="গ্রাহকের মোবাইল নম্বরের আগের ডেলিভারি ও রিটার্ন ইতিহাস, ব্ল্যাকলিস্ট রেকর্ড, অর্ডারের টাকার পরিমাণ এবং গত ২৪ ঘণ্টায় ডুপ্লিকেট অর্ডার আছে কিনা তা বিশ্লেষণ করে ঝুঁকির মাত্রা (স্বাভাবিক / মাঝারি / উচ্চ ঝুঁকি) দেখায়।"
                            explanationEn="Evaluates prior return history, blacklist status, order value, and 24-hour duplicate orders to classify order risk."
                            whereItWorksBn="অর্ডার গ্রিড, স্মার্ট অর্ডার এন্ট্রি এবং সিআরএম ফ্রড ব্ল্যাকলিস্ট মডিউলের সাথে একত্রে কাজ করে।"
                            onOffBehaviorBn="উচ্চ ঝুঁকি বা ব্ল্যাকলিস্ট হলে লাল ব্যাজ দেখায়। সিআরএম ব্ল্যাকলিস্টে কোনো নম্বর অন (যুক্ত) করলে তার সব অর্ডারে সাথে সাথে সতর্কতা চালু হয়।"
                            formula="High Risk = Score >= 60/100 | Duplicate Guard = Same phone within 24h"
                            impactBn="ঝুঁকিপূর্ণ অর্ডারে পার্সেল পাঠানোর আগেই ফোন কনফার্মেশন ও অগ্রিম ডেলিভারি চার্জ নিয়ে কুরিয়ার রিটার্ন লস কমানো যায়।"
                          />
                        </span>
                      </th>
                      <th className="py-3 px-3 font-semibold w-[204px]">
                        <span className="inline-flex items-center gap-1">
                          <span>
                            {bn ? 'অবস্থা ও পরবর্তী ধাপ' : 'Status & Next Step'}
                          </span>
                          <FunctionInfoBadge
                            locale={locale}
                            titleBn="অর্ডারের বর্তমান অবস্থা ও পরবর্তী ধাপ"
                            termEn="Status & Next Step CTA"
                            explanationBn="বর্তমান অবস্থা ড্রপডাউন থেকে অনুমোদিত পরবর্তী স্ট্যাটাস বেছে নেওয়া যায়। নিচের Next Step বাটনটি আগের মতোই গাইডেড কনফার্ম, প্যাকিং, কুরিয়ার ও ডেলিভারি কাজ চালায়।"
                            explanationEn="Choose an allowed next status from the dropdown, or use the Next Step button for the existing guided confirm, packing, courier, and delivery workflow."
                            whereItWorksBn="স্ট্যাটাস ড্রপডাউন, অর্ডার গ্রিড, স্টক রিজার্ভেশন, পেমেন্ট হিসাব এবং ভেন্ডর এসক্রো লেজার একসাথে সংযুক্ত।"
                            onOffBehaviorBn="ড্রপডাউনে শুধু বর্তমান অবস্থা থেকে অনুমোদিত ধাপগুলো থাকে। কুরিয়ার বুকিং বা হস্তান্তরের ধাপ বেছে নিলে আগের কুরিয়ার শিট খোলে; অন্য পরিবর্তনগুলো আগের সার্ভার-ভ্যালিডেটেড আপডেট ব্যবহার করে।"
                            impactBn="ভুল ধাপে অর্ডার চলে যাওয়া রোধ করে এবং প্রতিটি স্ট্যাটাস পরিবর্তনের সাথে স্টক ও হিসাব স্বয়ংক্রিয়ভাবে মিলিয়ে নেয়।"
                          />
                        </span>
                      </th>
                      <th className="py-3 px-3 font-semibold text-right w-[196px]">
                        <span className="inline-flex items-center justify-end gap-1">
                          <span>{bn ? 'টুলস' : 'Actions'}</span>
                          <FunctionInfoBadge
                            locale={locale}
                            titleBn="দ্রুত অপারেশন টুলস (Quick Actions)"
                            termEn="Quick Tools"
                            explanationBn="প্রতিটি অর্ডারের ডান পাশে ৪টি দ্রুত টুল বাটন থাকে: ১) ফোন কল ও কল সংখ্যা লগ, ২) গ্রাহককে WhatsApp/SMS মেসেজ পাঠানোর টেমপ্লেট স্টুডিও, ৩) A4 ইনভয়েস ও কুরিয়ার স্টিকার প্রিন্ট প্রিভিউ, ৪) বিস্তারিত এডিট ও অতিরিক্ত স্ট্যাটাস (হোল্ড/বাতিল/রিটার্ন) মেনু।"
                            explanationEn="Provides 1-click buttons for call logging, WhatsApp/SMS message studio, invoice/label print preview, full order editor, and secondary status menu (cancel/return)."
                            whereItWorksBn="অর্ডার গ্রিডের প্রতিটি সারির ডান পাশে কাজ করে এবং মেসেজিং হাব ও প্রিন্ট ইঞ্জিনের সাথে যুক্ত।"
                            onOffBehaviorBn="যেকোনো টুল আইকনে ক্লিক করলে সংশ্লিষ্ট পপ-আপ শিট খোলে; '...' মেনুতে ক্লিক করলে অর্ডার বাতিল বা রিটার্ন করার অপশন পাওয়া যায়।"
                            impactBn="পেজ পরিবর্তন না করেই এক জায়গা থেকে কল, মেসেজ, প্রিন্ট ও অর্ডার ব্যবস্থাপনার সব কাজ দ্রুত সম্পন্ন করা যায়।"
                          />
                        </span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {groupedRows.map(
                      ({ ord, date, index, first, count, rows }, idx) => {
                        const orderNo = ord.orderNo ?? `row-${idx}`;
                        const isBusy = Boolean(
                          ord.orderNo &&
                            pendingActionOrderNos.includes(ord.orderNo)
                        );
                        const payment = paymentForOrder(ord);
                        const tracking = resolveOrderTrackingDisplay(
                          ord,
                          locale,
                          defaultCourierProvider
                        );
                        const canEditCourier =
                          !isVendor &&
                          Boolean(ord.status) &&
                          [
                            'confirmed',
                            'packed',
                            'shipped',
                            'out_for_delivery',
                          ].includes(ord.status!);
                        const secondaryStatuses = getAllowedSecondaryStatuses(
                          ord.status
                        );
                        const isMenuOpen = openMenuOrderNo === orderNo;
                        const hasIncompleteCourierInfo =
                          !isVendor &&
                          Boolean(
                            ord.courierReadiness && !ord.courierReadiness.isReady
                          ) &&
                          ['pending_confirmation', 'confirmed', 'packed'].includes(
                            ord.status ?? ''
                          );
                        const isRowSelected = Boolean(
                          ord.orderNo && selectedOrderNos.includes(ord.orderNo)
                        );

                        return (
                          <React.Fragment key={ord.id ?? orderNo}>
                            {first && (
                              <tr>
                                <td colSpan={isVendor ? 6 : 7} className="p-0">
                                  {dayControls(date, index, count, rows)}
                                </td>
                              </tr>
                            )}
                            {(dayOpen[date] ?? index === 0) && (
                              <tr
                                data-focus-target={
                                  ord.orderNo
                                    ? focusTargetAttr('order', ord.orderNo)
                                    : undefined
                                }
                                className={`transition-colors align-top ${
                                  isRowSelected
                                    ? 'bg-emerald-50/50 dark:bg-emerald-950/25'
                                    : 'hover:bg-emerald-950/[0.025] dark:hover:bg-emerald-950/15'
                                }`}
                              >
                                {!isVendor && (
                                  <td className="py-3.5 pl-3.5 pr-1">
                                    <input
                                      type="checkbox"
                                      aria-label={orderNo}
                                      checked={isRowSelected}
                                      onChange={() => {
                                        if (ord.orderNo)
                                          toggleSelectOrder(ord.orderNo);
                                      }}
                                      className="mt-0.5 cursor-pointer"
                                    />
                                  </td>
                                )}

                                {/* Column 1: Order & Customer */}
                                <td className="py-3.5 px-3 min-w-[230px]">
                                  <div className="space-y-1">
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => onOpenDetails(ord)}
                                        className="font-mono font-bold text-[#0c3527] dark:text-emerald-300 hover:underline cursor-pointer"
                                      >
                                        {ord.orderNo}
                                      </button>
                                      <span className="text-[11px] text-muted">
                                        {formatShortOrderDate(
                                          ord.createdAt,
                                          locale
                                        )}
                                      </span>
                                    </div>
                                    <p className="font-semibold text-ink">
                                      {ord.customerName}
                                    </p>
                                    <p className="text-[11px] text-muted">
                                      <span className="font-mono text-ink/90">
                                        {ord.customerPhone}
                                      </span>
                                      {ord.districtNameBn
                                        ? ` · ${ord.districtNameBn}`
                                        : ''}
                                      {ord.upazilaNameBn
                                        ? `, ${ord.upazilaNameBn}`
                                        : ''}
                                    </p>
                                    {hasIncompleteCourierInfo && (
                                      <p className="text-[11px] font-medium text-rose-700 dark:text-rose-400 pt-0.5">
                                        {bn
                                          ? 'ঠিকানা / কুরিয়ার তথ্য অসম্পূর্ণ'
                                          : 'Incomplete address/courier info'}
                                      </p>
                                    )}
                                  </div>
                                </td>

                                {/* Column 2: Courier & Tracking */}
                                <td className="py-3.5 px-3 min-w-[200px]">
                                  <div className="space-y-1">
                                    <div className="flex items-center gap-1.5">
                                      <span
                                        className={`font-semibold ${getCourierAccentClass(
                                          tracking.courierLabel
                                        )}`}
                                      >
                                        {tracking.courierLabel}
                                      </span>
                                      {tracking.isCustomCourier && (
                                        <span className="text-[10px] text-muted">
                                          ({bn ? 'কাস্টম' : 'Custom'})
                                        </span>
                                      )}
                                      {canEditCourier && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onOpenDispatch(ord, 'edit')
                                          }
                                          title={
                                            bn
                                              ? 'কুরিয়ার ও ট্র্যাকিং লিংক এডিট করুন'
                                              : 'Edit courier and tracking link'
                                          }
                                          className="p-1 rounded-md text-muted hover:text-teal-700 hover:bg-teal-50 dark:hover:text-teal-300 dark:hover:bg-teal-950/40 cursor-pointer transition-colors"
                                        >
                                          <Pencil
                                            className="w-3 h-3"
                                            aria-hidden="true"
                                          />
                                        </button>
                                      )}
                                    </div>

                                    {tracking.trackingCode ? (
                                      <div className="space-y-0.5">
                                        <p className="font-mono text-[11px] text-ink/80">
                                          {tracking.trackingCode}
                                        </p>
                                        {tracking.hasInvalidTrackingCode && (
                                          <p className="text-[10px] font-semibold text-rose-700 dark:text-rose-400">
                                            {bn
                                              ? 'অবৈধ ট্র্যাকিং কোড — এডিট করুন'
                                              : 'Invalid tracking code — edit to fix'}
                                          </p>
                                        )}
                                      </div>
                                    ) : (
                                      <p className="text-[11px] text-muted">
                                        {bn
                                          ? 'ট্র্যাকিং যুক্ত হয়নি'
                                          : 'No tracking yet'}
                                      </p>
                                    )}

                                    {ord.courierBookingStatus === 'failed' && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onOpenDispatch(ord, 'out_for_delivery')
                                        }
                                        title={ord.courierBookingError ?? undefined}
                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-700 dark:text-rose-300 text-[10px] font-semibold hover:underline cursor-pointer"
                                      >
                                        {bn
                                          ? 'বুকিং ব্যর্থ · রিট্রাই / ম্যানুয়াল'
                                          : 'Booking Failed · Retry'}
                                      </button>
                                    )}
                                    {ord.courierBookingStatus === 'booked' &&
                                      ord.courierStatus && (
                                        <span className="inline-block px-1.5 py-0.5 rounded bg-teal-500/10 text-teal-700 dark:text-teal-300 text-[10px] font-medium">
                                          {bn ? 'কুরিয়ার:' : 'Courier:'}{' '}
                                          {ord.courierStatus.replace(/_/g, ' ')}
                                        </span>
                                      )}

                                    {tracking.trackingUrl && (
                                      <a
                                        href={tracking.trackingUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 dark:text-teal-300 hover:underline"
                                      >
                                        <span>
                                          {bn
                                            ? 'ট্র্যাকিং লিংক'
                                            : 'Tracking link'}
                                        </span>
                                        <ExternalLink
                                          className="w-3 h-3"
                                          aria-hidden="true"
                                        />
                                      </a>
                                    )}
                                  </div>
                                </td>

                                {/* Column 3: Payment Breakdown */}
                                <td className="py-3.5 px-3">
                                  <div
                                    className={`max-w-[225px] space-y-1.5 rounded-xl border p-2.5 tabular-nums transition-colors ${
                                      payment.hasPendingVerification
                                        ? 'border-amber-300/80 bg-amber-50/40 dark:border-amber-800/70 dark:bg-amber-950/20'
                                        : payment.isFullyPaid
                                          ? 'border-emerald-300/70 bg-emerald-50/35 dark:border-emerald-800/60 dark:bg-emerald-950/20'
                                          : 'border-border bg-surface/55'
                                    }`}
                                  >
                                    <div className="flex items-baseline justify-between gap-3">
                                      <span className="text-[11px] text-muted">
                                        {bn ? 'মোট' : 'Total'}
                                      </span>
                                      <span className="font-semibold text-ink">
                                        {formatPoishaToBdt(
                                          payment.totalPoisha,
                                          locale
                                        )}
                                      </span>
                                    </div>

                                    <div className="flex items-baseline justify-between gap-3">
                                      <span className="text-[11px] text-muted">
                                        {bn ? 'অগ্রিম' : 'Paid'}
                                      </span>
                                      <span
                                        className={
                                          payment.verifiedPaidPoisha > 0
                                            ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                            : 'text-muted'
                                        }
                                      >
                                        {formatPoishaToBdt(
                                          payment.verifiedPaidPoisha,
                                          locale
                                        )}
                                      </span>
                                    </div>

                                    <div className="flex items-baseline justify-between gap-3 pt-1 border-t border-border/70">
                                      <span className="text-[11px] font-semibold text-muted">
                                        {bn ? 'বাকি' : 'Due'}
                                      </span>
                                      <span
                                        className={`font-bold ${
                                          payment.isFullyPaid
                                            ? 'text-emerald-700 dark:text-emerald-400'
                                            : 'text-ink'
                                        }`}
                                      >
                                        {payment.isFullyPaid
                                          ? bn
                                            ? 'পরিশোধিত'
                                            : 'Paid'
                                          : formatPoishaToBdt(
                                              payment.duePoisha,
                                              locale
                                            )}
                                      </span>
                                    </div>

                                    {payment.hasPendingVerification &&
                                      !isVendor && (
                                        <button
                                          type="button"
                                          onClick={() => onOpenMfs(ord)}
                                          className="w-full justify-center inline-flex min-h-9 items-center rounded-lg border border-amber-400/80 bg-amber-100/80 px-2.5 text-[11px] font-semibold text-amber-900 transition-colors hover:bg-amber-200/80 cursor-pointer text-left dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200"
                                        >
                                          {bn
                                            ? `বিকাশ যাচাই বাকি (${payment.trxId ?? 'TrxID'})`
                                            : `Verify bKash (${payment.trxId ?? 'TrxID'})`}
                                        </button>
                                      )}

                                    {!payment.hasPendingVerification &&
                                      !payment.isFullyPaid &&
                                      payment.verifiedPaidPoisha === 0 &&
                                      !approvedSubmissionByOrderNo.has(
                                        ord.orderNo ?? ''
                                      ) &&
                                      ord.status !== 'cancelled' &&
                                      ord.status !== 'returned' &&
                                      !isVendor && (
                                        <button
                                          type="button"
                                          onClick={() => onOpenMfs(ord)}
                                          className="w-full justify-center inline-flex min-h-9 items-center rounded-lg border border-emerald-800/20 bg-bg px-2.5 text-[11px] font-semibold text-[#0c3527] transition-colors hover:border-[#0c3527] hover:bg-emerald-50/70 cursor-pointer text-left dark:border-emerald-800/60 dark:text-emerald-200 dark:hover:bg-emerald-950/40"
                                        >
                                          {bn
                                            ? '+ বিকাশ / অগ্রিম যাচাই'
                                            : '+ Verify bKash / advance'}
                                        </button>
                                      )}

                                    {isSuperAdmin &&
                                      payment.netProfitPoisha !== null && (
                                        <div className="flex items-baseline justify-between gap-3 text-[10px] pt-1 border-t border-border/50">
                                          <span className="text-muted">
                                            {bn ? 'আনুমানিক লাভ' : 'Est. profit'}
                                          </span>
                                          <span
                                            className={`font-mono font-semibold ${
                                              payment.netProfitPoisha < 0
                                                ? 'text-rose-700 dark:text-rose-400'
                                                : 'text-emerald-700 dark:text-emerald-400'
                                            }`}
                                          >
                                            {formatPoishaToBdt(
                                              payment.netProfitPoisha,
                                              locale
                                            )}
                                          </span>
                                        </div>
                                      )}
                                  </div>
                                </td>

                                {/* Column 4: Risk Status */}
                                <td className="py-3.5 px-3">
                                  {renderRiskStatus(ord, 'table')}
                                </td>

                                {/* Column 5: Status & Next Step */}
                                <td className="py-3.5 px-3">
                                  <div className="min-w-[164px] space-y-2 rounded-xl border border-border/90 bg-surface/45 p-2.5">
                                    {renderStatusDropdown(ord, isBusy)}
                                    <div className="min-h-8">
                                      {renderPrimaryAction(ord, isBusy, tracking)}
                                    </div>
                                  </div>
                                </td>

                                {/* Column 6: Quick Utility Tools */}
                                <td className="py-3.5 px-3 text-right">
                                  <div className="inline-flex items-center justify-end gap-1">
                                    {!isVendor && ord.customerPhone && (
                                      <a
                                        href={`tel:${ord.customerPhone.replace(/[^\d+]/g, '')}`}
                                        onClick={() => {
                                          if (ord.orderNo)
                                            onLogCall(ord.orderNo);
                                        }}
                                        title={bn ? 'কল করুন' : 'Call customer'}
                                        aria-label={
                                          bn ? 'কল করুন' : 'Call customer'
                                        }
                                        className="p-2 rounded-lg text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors"
                                      >
                                        <PhoneCall
                                          className="w-3.5 h-3.5"
                                          aria-hidden="true"
                                        />
                                      </a>
                                    )}

                                    {!isVendor && (
                                      <button
                                        type="button"
                                        onClick={() => onOpenMessage(ord)}
                                        title={
                                          bn
                                            ? 'মেসেজ পাঠান'
                                            : 'Message customer'
                                        }
                                        aria-label={
                                          bn
                                            ? 'মেসেজ পাঠান'
                                            : 'Message customer'
                                        }
                                        className="p-2 rounded-lg text-sky-700 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/50 transition-colors cursor-pointer"
                                      >
                                        <MessageSquare
                                          className="w-3.5 h-3.5"
                                          aria-hidden="true"
                                        />
                                      </button>
                                    )}

                                    {ord.orderNo && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onOpenPrint(ord.orderNo!)
                                        }
                                        title={
                                          bn
                                            ? 'সরাসরি প্রিন্ট প্রিভিউ'
                                            : 'Direct print preview'
                                        }
                                        aria-label={
                                          bn
                                            ? 'সরাসরি প্রিন্ট প্রিভিউ'
                                            : 'Direct print preview'
                                        }
                                        className="p-2 rounded-lg text-violet-700 dark:text-violet-400 hover:bg-violet-50 dark:hover:bg-violet-950/50 transition-colors cursor-pointer"
                                      >
                                        <Printer
                                          className="w-3.5 h-3.5"
                                          aria-hidden="true"
                                        />
                                      </button>
                                    )}

                                    {!isVendor && ord.orderNo && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onOpenCustomerProfile(ord)
                                        }
                                        title={
                                          bn
                                            ? 'CRM গ্রাহক প্রোফাইল'
                                            : 'CRM customer profile'
                                        }
                                        aria-label={
                                          bn
                                            ? 'CRM গ্রাহক প্রোফাইল'
                                            : 'CRM customer profile'
                                        }
                                        className="p-2 rounded-lg text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/50 transition-colors cursor-pointer"
                                      >
                                        <UserRound
                                          className="w-4 h-4"
                                          aria-hidden="true"
                                        />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => onOpenDetails(ord)}
                                      className="px-2.5 py-1.5 rounded-lg border border-emerald-800/20 dark:border-emerald-700/50 bg-emerald-50/55 dark:bg-emerald-950/35 hover:bg-[#0c3527] hover:text-white dark:hover:bg-emerald-700 text-[#0c3527] dark:text-emerald-200 text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                                    >
                                      {bn ? 'বিস্তারিত' : 'Details'}
                                    </button>

                                    <div
                                      className="relative"
                                      data-order-row-menu="true"
                                    >
                                      <button
                                        type="button"
                                        aria-label={
                                          bn ? 'আরও অপশন' : 'More actions'
                                        }
                                        aria-expanded={isMenuOpen}
                                        onClick={() =>
                                          setOpenMenuOrderNo((curr) =>
                                            curr === orderNo ? null : orderNo
                                          )
                                        }
                                        className="p-1.5 rounded-lg text-muted hover:text-ink hover:bg-surface transition-colors cursor-pointer"
                                      >
                                        <MoreHorizontal
                                          className="w-4 h-4"
                                          aria-hidden="true"
                                        />
                                      </button>

                                      {isMenuOpen && (
                                        <div className="absolute right-0 mt-1 w-52 py-1.5 rounded-xl border border-border bg-bg shadow-lg z-30 text-left text-xs">
                                          {canEditCourier && (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setOpenMenuOrderNo(null);
                                                onOpenDispatch(ord, 'edit');
                                              }}
                                              className="w-full px-3 py-2 text-left text-ink hover:bg-teal-50/70 dark:hover:bg-teal-950/40 flex items-center gap-2 cursor-pointer"
                                            >
                                              <Truck className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                                              <span>
                                                {bn
                                                  ? 'কুরিয়ার ও ট্র্যাকিং এডিট'
                                                  : 'Edit Courier & Tracking'}
                                              </span>
                                            </button>
                                          )}

                                          {!isVendor && (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setOpenMenuOrderNo(null);
                                                onOpenMfs(ord);
                                              }}
                                              className="w-full px-3 py-2 text-left text-ink hover:bg-emerald-50/70 dark:hover:bg-emerald-950/40 flex items-center gap-2 cursor-pointer"
                                            >
                                              <Wallet className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                                              <span>
                                                {bn
                                                  ? 'বিকাশ / অগ্রিম পেমেন্ট'
                                                  : 'Payment / Advance'}
                                              </span>
                                            </button>
                                          )}

                                          {ord.orderNo && (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setOpenMenuOrderNo(null);
                                                onOpenPrint(ord.orderNo!);
                                              }}
                                              className="w-full px-3 py-2 text-left text-ink hover:bg-violet-50/70 dark:hover:bg-violet-950/40 flex items-center gap-2 cursor-pointer"
                                            >
                                              <Printer
                                                className="w-3.5 h-3.5 text-violet-700 dark:text-violet-400"
                                                aria-hidden="true"
                                              />
                                              <span>
                                                {bn
                                                  ? 'স্লিপ প্রিন্ট'
                                                  : 'Print Slip'}
                                              </span>
                                            </button>
                                          )}

                                          {!isVendor &&
                                            secondaryStatuses.length > 0 && (
                                              <div className="my-1 border-t border-border pt-1">
                                                {secondaryStatuses.map((st) => {
                                                  const meta =
                                                    ORDER_STATUS_META[st];
                                                  const isDestructive =
                                                    st === 'cancelled' ||
                                                    st === 'return_initiated';
                                                  return (
                                                    <button
                                                      key={st}
                                                      type="button"
                                                      disabled={isBusy}
                                                      onClick={() => {
                                                        setOpenMenuOrderNo(null);
                                                        if (ord.orderNo) {
                                                          onUpdateStatus(
                                                            [ord.orderNo],
                                                            st
                                                          );
                                                        }
                                                      }}
                                                      className={`w-full px-3 py-1.5 text-left hover:bg-surface cursor-pointer disabled:opacity-50 font-medium ${
                                                        isDestructive
                                                          ? 'text-rose-700 dark:text-rose-400 hover:bg-rose-50/70 dark:hover:bg-rose-950/35'
                                                          : 'text-ink'
                                                      }`}
                                                    >
                                                      {bn
                                                        ? `→ ${meta?.bn ?? st}`
                                                        : `→ ${meta?.en ?? st}`}
                                                    </button>
                                                  );
                                                })}
                                              </div>
                                            )}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      }
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
