'use client';

import * as React from 'react';
import {
  ArrowUpRight,
  Copy,
  Package,
  Pencil,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { InternalProductRecord } from '@/lib/db/repository';
import type { MinimalOrderRow } from './orders-grid-minimal';
import type { SmartCatalogPickerProduct } from './smart-catalog-product-picker';
import { formatPoishaToBdt } from '@/lib/money';
import { productImageFallback } from '@/lib/storefront/product-image';
import { resolveProductVariantImage } from '@/lib/admin/smart-order-cart';
import { localizedField } from '@/lib/i18n/ui-text';

export interface SmartRecentOrdersPanelProps<TOrder extends MinimalOrderRow = MinimalOrderRow> {
  locale: 'bn' | 'en';
  isSuperAdmin: boolean;
  orders: TOrder[];
  products: Array<Partial<InternalProductRecord> | SmartCatalogPickerProduct>;
  pendingOrderNos: string[];
  onEditOrder: (order: TOrder) => void;
  onDuplicateOrder: (order: TOrder) => void;
  onPrintOrder: (orderNo: string) => void;
  onCancelOrder: (orderNo: string) => Promise<void>;
  onOpenOrdersTable?: (orderNo?: string) => void;
}

const STATUS_META: Record<
  string,
  { bn: string; en: string; tone: string }
> = {
  pending_confirmation: {
    bn: 'পেন্ডিং',
    en: 'Pending',
    tone: 'text-amber-800 dark:text-amber-300',
  },
  confirmed: {
    bn: 'কনফার্মড',
    en: 'Confirmed',
    tone: 'text-blue-800 dark:text-blue-300',
  },
  packed: {
    bn: 'প্যাকড',
    en: 'Packed',
    tone: 'text-violet-800 dark:text-violet-300',
  },
  shipped: {
    bn: 'শিপড',
    en: 'Shipped',
    tone: 'text-teal-800 dark:text-teal-300',
  },
  out_for_delivery: {
    bn: 'ডেলিভারিতে',
    en: 'Out for Delivery',
    tone: 'text-teal-800 dark:text-teal-300',
  },
  delivered: {
    bn: 'ডেলিভারড',
    en: 'Delivered',
    tone: 'text-emerald-800 dark:text-emerald-300',
  },
  return_initiated: {
    bn: 'রিটার্ন প্রক্রিয়ায়',
    en: 'Return Initiated',
    tone: 'text-rose-800 dark:text-rose-300',
  },
  returned: {
    bn: 'রিটার্নড',
    en: 'Returned',
    tone: 'text-rose-800 dark:text-rose-300',
  },
  cancelled: {
    bn: 'বাতিল',
    en: 'Cancelled',
    tone: 'text-muted',
  },
};

const SOURCE_LABELS: Record<string, { bn: string; en: string }> = {
  storefront: { bn: 'ওয়েবসাইট', en: 'Storefront' },
  facebook: { bn: 'ফেসবুক', en: 'Facebook' },
  whatsapp: { bn: 'হোয়াটসঅ্যাপ', en: 'WhatsApp' },
  instagram: { bn: 'ইনস্টাগ্রাম', en: 'Instagram' },
  phone_call: { bn: 'ফোন কল', en: 'Phone Call' },
  other: { bn: 'অন্যান্য', en: 'Other' },
};

const NON_CANCELLABLE_STATUSES = new Set(['delivered', 'returned', 'cancelled']);

export function SmartRecentOrdersPanel<TOrder extends MinimalOrderRow = MinimalOrderRow>({
  locale,
  isSuperAdmin,
  orders,
  products,
  pendingOrderNos,
  onEditOrder,
  onDuplicateOrder,
  onPrintOrder,
  onCancelOrder,
  onOpenOrdersTable,
}: SmartRecentOrdersPanelProps<TOrder>) {
  const bn = locale === 'bn';
  const [search, setSearch] = React.useState('');
  const [filterMode, setFilterMode] = React.useState<'all' | 'editable' | 'closed'>('all');
  const [confirmCancelOrderNo, setConfirmCancelOrderNo] = React.useState<string | null>(null);

  const variantImageMap = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      for (const v of p.variants ?? []) {
        map.set(v.variantId, resolveProductVariantImage(p, v));
      }
      if (p.productId) {
        map.set(`prod:${p.productId}`, resolveProductVariantImage(p, null));
      }
    }
    return map;
  }, [products]);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders
      .filter((ord) => {
        const status = ord.status ?? 'pending_confirmation';
        if (filterMode === 'editable') {
          if (['delivered', 'returned', 'cancelled'].includes(status)) return false;
        } else if (filterMode === 'closed') {
          if (!['delivered', 'returned', 'cancelled'].includes(status)) return false;
        }
        if (!q) return true;
        const itemText = (ord.items ?? [])
          .map((i) => `${i.productNameBn} ${i.variantTitleBn} ${i.publicSku}`)
          .join(' ');
        const hay = `${ord.orderNo ?? ''} ${ord.customerName ?? ''} ${ord.customerPhone ?? ''} ${ord.source ?? ''} ${itemText}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 20);
  }, [orders, search, filterMode]);

  return (
    <div className="rounded-2xl border border-emerald-900/15 dark:border-border bg-bg p-4 sm:p-5 shadow-[var(--shadow-xs)] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border/80">
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-bold text-ink">
            {bn
              ? 'সাম্প্রতিক অর্ডার তালিকা — এডিট, কপি ও বাতিল'
              : 'Recent Orders — Edit, Duplicate & Cancel'}
          </h2>
          <p className="text-xs text-muted mt-0.5">
            {bn
              ? 'যেকোনো অর্ডারের কাস্টমার তথ্য, ঠিকানা, পণ্য, মূল্য, ডিসকাউন্ট বা ডেলিভারি চার্জ এডিট করুন; অথবা কপি করে দ্রুত নতুন অর্ডার বানান।'
              : 'Edit customer details, address, items, pricing, discount or delivery charge on any order, duplicate into a new draft, or cancel safely.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-xl border border-border bg-surface/60 p-0.5 text-xs"
            role="group"
            aria-label={bn ? 'অর্ডার ফিল্টার' : 'Filter orders'}
          >
            {(
              [
                ['all', bn ? 'সব' : 'All'],
                ['editable', bn ? 'চলমান' : 'Active'],
                ['closed', bn ? 'সম্পন্ন/বাতিল' : 'Closed'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilterMode(key)}
                aria-pressed={filterMode === key}
                className={`min-h-[34px] rounded-lg px-3 font-semibold transition-colors cursor-pointer ${
                  filterMode === key
                    ? 'bg-[#0c3527] text-white dark:bg-emerald-700'
                    : 'text-muted hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {onOpenOrdersTable && (
            <button
              type="button"
              onClick={() => onOpenOrdersTable()}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-[#0c3527]/25 bg-bg px-3 text-xs font-semibold text-[#0c3527] hover:bg-emerald-50 dark:border-emerald-700/60 dark:text-emerald-300 dark:hover:bg-emerald-950/40 transition-colors cursor-pointer"
            >
              <span>{bn ? 'অর্ডার টেবিল' : 'Orders Table'}</span>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Search */}
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
          aria-hidden="true"
        />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={
            bn
              ? 'অর্ডার নম্বর, গ্রাহকের নাম, ফোন বা পণ্যের নাম দিয়ে খুঁজুন...'
              : 'Search by order no, customer name, phone, or product...'
          }
          aria-label={bn ? 'সাম্প্রতিক অর্ডার খুঁজুন' : 'Search recent orders'}
          className="w-full min-h-[44px] rounded-xl border border-border bg-surface/40 pl-9 pr-9 py-2 text-base md:text-sm text-ink placeholder:text-muted/80 focus:border-[#0c3527] focus:bg-bg focus:outline-none dark:focus:border-emerald-500"
        />
        {search && (
          <button
            type="button"
            onClick={() => setSearch('')}
            aria-label={bn ? 'খোঁজা মুছুন' : 'Clear search'}
            className="absolute right-1.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-muted hover:bg-surface hover:text-ink cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Order Rows */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-surface/30 py-8 px-4 text-center text-xs text-muted">
          <Package className="mx-auto mb-1.5 h-5 w-5 opacity-60" aria-hidden="true" />
          <p className="font-medium text-ink">
            {bn ? 'কোনো অর্ডার পাওয়া যায়নি।' : 'No matching orders found.'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-border/80 rounded-xl border border-border overflow-hidden">
          {filtered.map((ord) => {
            const orderNo = ord.orderNo ?? '';
            const status = ord.status ?? 'pending_confirmation';
            const statusInfo = STATUS_META[status] ?? {
              bn: status,
              en: status,
              tone: 'text-ink',
            };
            const sourceInfo = SOURCE_LABELS[ord.source ?? 'storefront'] ?? {
              bn: ord.source ?? 'ওয়েবসাইট',
              en: ord.source ?? 'Storefront',
            };
            const orderItems = ord.items ?? [];
            const firstItem = orderItems[0];
            const firstThumb = firstItem
              ? (variantImageMap.get(firstItem.variantId) ??
                  (firstItem.productId
                    ? variantImageMap.get(`prod:${firstItem.productId}`)
                    : undefined) ??
                  '/assets/product-placeholder.svg')
              : '/assets/product-placeholder.svg';
            const totalUnits = orderItems.reduce((sum, i) => sum + (i.quantity || 0), 0);
            const isPending = Boolean(orderNo) && pendingOrderNos.includes(orderNo);
            const canCancel = isSuperAdmin && Boolean(orderNo) && !NON_CANCELLABLE_STATUSES.has(status);
            const confirmingCancel = canCancel && confirmCancelOrderNo === orderNo;
            const totalPayablePoisha = ord.totalPayablePoisha ?? 0;
            const codCollectablePoisha = ord.codCollectablePoisha ?? 0;

            return (
              <div
                key={orderNo || `${ord.customerPhone ?? 'ord'}-${totalPayablePoisha}`}
                className="bg-bg hover:bg-surface/40 transition-colors p-3 sm:p-3.5 space-y-2.5"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  {/* Left: Thumbnail + Order & Customer */}
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-border bg-surface">
                      <img
                        src={firstThumb}
                        onError={productImageFallback}
                        alt=""
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                      {orderItems.length > 1 && (
                        <span className="absolute bottom-0.5 right-0.5 rounded bg-[#0c3527]/90 px-1 text-[10px] font-mono font-bold text-white leading-tight">
                          +{orderItems.length - 1}
                        </span>
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        {onOpenOrdersTable && orderNo ? (
                          <button
                            type="button"
                            onClick={() => onOpenOrdersTable(orderNo)}
                            title={bn ? 'অর্ডার টেবিলে দেখুন' : 'Open in Orders Table'}
                            className="font-mono font-bold text-[#0c3527] hover:underline dark:text-emerald-300 cursor-pointer"
                          >
                            {orderNo}
                          </button>
                        ) : (
                          <span className="font-mono font-bold text-ink">{orderNo}</span>
                        )}
                        <span aria-hidden="true" className="text-muted/60">·</span>
                        <span className={`font-semibold ${statusInfo.tone}`}>
                          {bn ? statusInfo.bn : statusInfo.en}
                        </span>
                        <span aria-hidden="true" className="text-muted/60">·</span>
                        <span className="text-muted">
                          {bn ? sourceInfo.bn : sourceInfo.en}
                        </span>
                      </div>

                      <p className="truncate text-xs font-semibold text-ink">
                        {ord.customerName}{' '}
                        <span className="font-mono font-normal text-muted">
                          ({ord.customerPhone})
                        </span>
                      </p>

                      <p className="truncate text-[11px] text-muted">
                        {firstItem
                          ? `${localizedField(firstItem, 'productNameBn', locale)}${
                              orderItems.length > 1
                                ? bn
                                  ? ` + আরো ${orderItems.length - 1}টি পণ্য`
                                  : ` + ${orderItems.length - 1} more`
                                : ''
                            } (${totalUnits} ${bn ? 'টি' : 'units'})`
                          : bn
                            ? 'পণ্য বিবরণ নেই'
                            : 'No items'}
                      </p>
                    </div>
                  </div>

                  {/* Right: Total + Action Buttons */}
                  <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end shrink-0">
                    <div className="text-left sm:text-right tabular-nums mr-1">
                      <p className="font-mono text-sm font-bold text-[#0c3527] dark:text-emerald-300">
                        {formatPoishaToBdt(totalPayablePoisha, locale)}
                      </p>
                      <p className="text-[11px] text-muted">
                        {codCollectablePoisha > 0
                          ? `${bn ? 'বাকি' : 'Due'} ${formatPoishaToBdt(codCollectablePoisha, locale)}`
                          : bn
                            ? 'পরিশোধিত'
                            : 'Paid'}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onEditOrder(ord)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#0c3527]/25 bg-emerald-50/70 px-2.5 text-xs font-semibold text-[#0c3527] hover:bg-[#0c3527] hover:text-white dark:border-emerald-700/60 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-700 dark:hover:text-white transition-colors cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {isSuperAdmin
                            ? (bn ? 'এডিট' : 'Edit')
                            : (bn ? 'বিস্তারিত' : 'Details')}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onDuplicateOrder(ord)}
                        title={
                          bn
                            ? 'তথ্য ফর্মে কপি করে নতুন অর্ডার বানান'
                            : 'Copy details into Smart Order form'
                        }
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-border bg-bg px-2.5 text-xs font-semibold text-ink hover:border-teal-600/40 hover:bg-teal-50/60 hover:text-teal-900 dark:hover:bg-teal-950/40 dark:hover:text-teal-200 transition-colors cursor-pointer"
                      >
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span className="hidden sm:inline">{bn ? 'কপি' : 'Copy'}</span>
                      </button>

                      {orderNo && (
                        <button
                          type="button"
                          onClick={() => onPrintOrder(orderNo)}
                          aria-label={bn ? `${orderNo} প্রিন্ট` : `Print ${orderNo}`}
                          className="grid min-h-[38px] min-w-[38px] place-items-center rounded-lg border border-border bg-bg text-muted hover:border-violet-600/40 hover:bg-violet-50/60 hover:text-violet-800 dark:hover:bg-violet-950/40 dark:hover:text-violet-300 transition-colors cursor-pointer"
                        >
                          <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}

                      {canCancel && (
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() =>
                            setConfirmCancelOrderNo(
                              confirmingCancel ? null : orderNo,
                            )
                          }
                          aria-label={
                            bn ? `${orderNo} বাতিল করুন` : `Cancel ${orderNo}`
                          }
                          className="grid min-h-[38px] min-w-[38px] place-items-center rounded-lg border border-border bg-bg text-muted hover:border-rose-600/40 hover:bg-rose-50/70 hover:text-rose-700 dark:hover:bg-rose-950/40 dark:hover:text-rose-300 disabled:opacity-40 transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Inline Cancel Confirmation Bar (preserves inventory/audit trail — zero window.confirm) */}
                {confirmingCancel && orderNo && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-300/80 dark:border-rose-800/70 bg-rose-50/75 dark:bg-rose-950/35 px-3 py-2 text-xs">
                    <p className="font-medium text-rose-900 dark:text-rose-200">
                      {bn
                        ? `অর্ডার ${orderNo} বাতিল করবেন? রিজার্ভড স্টক স্বয়ংক্রিয়ভাবে ফিরে আসবে ও অডিট লগে সংরক্ষিত হবে।`
                        : `Cancel order ${orderNo}? Reserved stock will be released and recorded in the audit log.`}
                    </p>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={async () => {
                          await onCancelOrder(orderNo);
                          setConfirmCancelOrderNo(null);
                        }}
                        className="min-h-[34px] rounded-lg bg-rose-700 px-3 font-semibold text-white hover:bg-rose-800 disabled:opacity-50 cursor-pointer"
                      >
                        {isPending
                          ? (bn ? 'বাতিল হচ্ছে...' : 'Cancelling...')
                          : (bn ? 'হ্যাঁ, বাতিল করুন' : 'Confirm Cancel')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmCancelOrderNo(null)}
                        className="min-h-[34px] rounded-lg border border-border bg-bg px-3 font-semibold text-ink hover:bg-surface cursor-pointer"
                      >
                        {bn ? 'না' : 'Keep'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
