'use client';

import * as React from 'react';
import { CheckSquare, ClipboardCheck, PackageCheck, Search } from 'lucide-react';
import { adminFetch as fetch } from '@/lib/admin/admin-fetch';
import { formatLocaleDateTime, formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { Button, EmptyState } from '../ui/primitives';
import type { OrderPackagingRecord } from '@/types/domain';

export interface PackagingOrderOption {
  orderNo: string;
  customerName: string;
  createdAt: string;
  status: string;
  districtNameBn?: string;
  upazilaNameBn?: string;
  customerNote?: string;
  items: Array<{
    productNameBn: string;
    variantTitleBn: string;
    publicSku: string;
    quantity: number;
  }>;
}

const CHECKS: Array<{ key: keyof OrderPackagingRecord; bn: string; en: string }> = [
  { key: 'productCollected', bn: 'সঠিক পণ্য সংগ্রহ', en: 'Correct product picked' },
  { key: 'quantityVerified', bn: 'পরিমাণ যাচাই', en: 'Quantity verified' },
  { key: 'variantVerified', bn: 'সাইজ / রং / ভ্যারিয়েন্ট যাচাই', en: 'Size / color / variant verified' },
  { key: 'qualityChecked', bn: 'পণ্যের গুণগত মান পরীক্ষা', en: 'Product quality checked' },
  { key: 'accessoriesIncluded', bn: 'সব অ্যাকসেসরিজ অন্তর্ভুক্ত', en: 'Accessories included' },
  { key: 'customerNotesChecked', bn: 'গ্রাহকের নির্দেশনা দেখা হয়েছে', en: 'Customer instructions checked' },
  { key: 'invoiceIncluded', bn: 'ইনভয়েস অন্তর্ভুক্ত', en: 'Invoice included' },
  { key: 'packagingCompleted', bn: 'প্যাকেজিং সম্পন্ন', en: 'Packaging completed' },
  { key: 'finalInspection', bn: 'চূড়ান্ত QC সম্পন্ন', en: 'Final inspection complete' },
];

const STATUS_OPTIONS: Array<{ value: OrderPackagingRecord['status']; bn: string; en: string }> = [
  { value: 'pending', bn: 'অপেক্ষমাণ', en: 'Pending' },
  { value: 'processing', bn: 'প্রসেসিং', en: 'In progress' },
  { value: 'packed', bn: 'প্যাকড', en: 'Packed' },
  { value: 'ready_for_dispatch', bn: 'ডিসপ্যাচের জন্য প্রস্তুত', en: 'Ready for dispatch' },
  { value: 'shipped', bn: 'শিপড', en: 'Shipped' },
];

function emptyRecord(orderNo: string): OrderPackagingRecord {
  return {
    orderNo,
    status: 'pending',
    productCollected: false,
    quantityVerified: false,
    variantVerified: false,
    qualityChecked: false,
    accessoriesIncluded: false,
    customerNotesChecked: false,
    invoiceIncluded: false,
    packagingCompleted: false,
    finalInspection: false,
    updatedAt: '',
  };
}

export function PackagingWorkflowPanel({
  locale,
  orders,
  initialPackagingRecords,
  canUpdate,
  onRefreshWorkspace,
}: {
  locale: 'bn' | 'en';
  orders: PackagingOrderOption[];
  initialPackagingRecords: OrderPackagingRecord[];
  canUpdate: boolean;
  onRefreshWorkspace: () => Promise<void>;
}) {
  const bn = locale === 'bn';
  const [query, setQuery] = React.useState('');
  const [selectedOrderNo, setSelectedOrderNo] = React.useState('');
  const [drafts, setDrafts] = React.useState<Record<string, OrderPackagingRecord>>({});
  const [saving, setSaving] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const activeOrders = React.useMemo(
    () => orders.filter((order) => !['cancelled', 'returned', 'delivered'].includes(order.status)),
    [orders],
  );
  const filteredOrders = React.useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    if (!needle) return activeOrders;
    return activeOrders.filter((order) =>
      [order.orderNo, order.customerName, order.districtNameBn, order.upazilaNameBn]
        .some((value) => (value ?? '').toLocaleLowerCase().includes(needle)),
    );
  }, [activeOrders, query]);
  const chosenOrderNo = selectedOrderNo && activeOrders.some((order) => order.orderNo === selectedOrderNo)
    ? selectedOrderNo
    : filteredOrders[0]?.orderNo ?? activeOrders[0]?.orderNo ?? '';
  const selectedOrder = activeOrders.find((order) => order.orderNo === chosenOrderNo) ?? null;
  const savedRecord = initialPackagingRecords.find((record) => record.orderNo === chosenOrderNo);
  const record = chosenOrderNo
    ? drafts[chosenOrderNo] ?? savedRecord ?? emptyRecord(chosenOrderNo)
    : null;

  const updateDraft = (patch: Partial<OrderPackagingRecord>) => {
    if (!record || !chosenOrderNo) return;
    setDrafts((previous) => ({
      ...previous,
      [chosenOrderNo]: { ...record, ...patch, orderNo: chosenOrderNo },
    }));
  };

  const save = async () => {
    if (!record || saving || !chosenOrderNo || !canUpdate) return;
    setSaving(true);
    setFeedback(null);
    try {
      const response = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'update_order_packaging',
          orderNo: chosenOrderNo,
          patch: Object.fromEntries([
            'status', 'productCollected', 'quantityVerified', 'variantVerified', 'qualityChecked',
            'accessoriesIncluded', 'customerNotesChecked', 'invoiceIncluded', 'packagingCompleted', 'finalInspection',
          ].map((key) => [key, record[key as keyof OrderPackagingRecord]])),
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.errorBn || (bn ? 'প্যাকেজিং অবস্থা সেভ হয়নি।' : 'Packaging progress could not be saved.'));
      }
      setFeedback({ type: 'success', text: bn ? 'প্যাকেজিং অগ্রগতি সেভ হয়েছে।' : 'Packaging progress saved.' });
      await onRefreshWorkspace();
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : bn ? 'সংযোগ ব্যর্থ হয়েছে।' : 'Connection failed.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="space-y-5" aria-label={bn ? 'প্যাকেজিং ও QC' : 'Packaging & QC'}>
      <header className="rounded-2xl border border-border bg-surface p-5 shadow-[var(--shadow-xs)] sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#0c3527] text-white"><PackageCheck className="size-5" aria-hidden="true" /></span>
            <div>
              <p className="font-mono text-[10px] font-bold uppercase tracking-[.16em] text-muted">{bn ? 'ওয়্যারহাউস · অর্ডার QC' : 'Warehouse · Order QC'}</p>
              <h1 className="mt-1 text-xl font-bold tracking-tight text-ink sm:text-2xl">{bn ? 'প্যাকেজিং ও QC ওয়ার্কফ্লো' : 'Packaging & QC Workflow'}</h1>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted">{bn ? 'অর্ডার ও পণ্য যাচাই, প্যাকিংয়ের চেকলিস্ট এবং ডিসপ্যাচের প্রস্তুতি এখানে পরিচালনা করুন। এই workflow প্রিন্ট কিউ বা প্রিন্টের ফলাফলের উপর নির্ভরশীল নয়।' : 'Verify the order and its items, record packing checks, and prepare for dispatch here. This workflow is independent of the print queue and print actions.'}</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full border border-border bg-bg px-3 py-1.5 text-xs font-semibold text-muted"><ClipboardCheck className="size-4" aria-hidden="true" />{formatLocaleNumber(activeOrders.length, locale)} {bn ? 'সক্রিয় অর্ডার' : 'active orders'}</span>
        </div>
      </header>

      {!canUpdate && <p className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100">{bn ? 'আপনার রোলে প্যাকেজিং তথ্য দেখার অনুমতি আছে, তবে আপডেট করার অনুমতি নেই।' : 'Your role can view packaging information but cannot update it.'}</p>}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(16rem,.85fr)_minmax(0,1.5fr)]">
        <aside className="overflow-hidden rounded-2xl border border-border bg-surface shadow-[var(--shadow-xs)]">
          <div className="space-y-3 border-b border-border p-4">
            <h2 className="text-sm font-bold text-ink">{bn ? 'প্যাকিং কিউ' : 'Packing queue'}</h2>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
              <input value={query} onChange={(event) => setQuery(event.target.value)} type="search" aria-label={bn ? 'অর্ডার খুঁজুন' : 'Search orders'} placeholder={bn ? 'অর্ডার / গ্রাহক খুঁজুন' : 'Search order / customer'} className="min-h-11 w-full rounded-xl border border-border bg-bg pl-9 pr-3 text-sm text-ink outline-none focus:border-ink" />
            </div>
          </div>
          {filteredOrders.length ? (
            <ul className="max-h-[32rem] divide-y divide-border overflow-y-auto">
              {filteredOrders.map((order) => {
                const isSelected = order.orderNo === chosenOrderNo;
                const saved = drafts[order.orderNo] ?? initialPackagingRecords.find((item) => item.orderNo === order.orderNo) ?? emptyRecord(order.orderNo);
                const completedCount = CHECKS.filter((check) => Boolean(saved[check.key])).length;
                return (
                  <li key={order.orderNo}>
                    <button type="button" aria-pressed={isSelected} onClick={() => { setSelectedOrderNo(order.orderNo); setFeedback(null); }} className={`w-full space-y-1.5 p-4 text-left transition-colors ${isSelected ? 'bg-emerald-700/10' : 'hover:bg-bg'}`}>
                      <div className="flex items-center justify-between gap-2"><span className="font-mono text-xs font-bold text-ink">{order.orderNo}</span><span className="rounded-full bg-bg px-2 py-0.5 text-[10px] text-muted">{formatLocaleNumber(completedCount, locale)}/{CHECKS.length}</span></div>
                      <p className="truncate text-xs font-semibold text-ink">{order.customerName}</p>
                      <p className="text-[11px] text-muted">{order.districtNameBn || '—'} · {bn ? order.status : order.status.replaceAll('_', ' ')}</p>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : <div className="p-4"><EmptyState title={bn ? 'কোনো সক্রিয় অর্ডার নেই' : 'No active orders'} description={bn ? 'অনুসন্ধান বদলে আবার চেষ্টা করুন।' : 'Adjust your search and try again.'} /></div>}
        </aside>

        {selectedOrder && record ? (
          <article className="space-y-4 rounded-2xl border border-border bg-surface p-4 shadow-[var(--shadow-xs)] sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
              <div className="min-w-0">
                <p className="font-mono text-[11px] font-semibold uppercase tracking-wide text-muted">{formatLocaleDateTime(selectedOrder.createdAt, locale)} · {selectedOrder.districtNameBn || '—'}{selectedOrder.upazilaNameBn ? `, ${selectedOrder.upazilaNameBn}` : ''}</p>
                <h2 className="mt-1 break-all text-lg font-bold text-ink">{selectedOrder.orderNo}</h2>
                <p className="text-sm text-muted">{selectedOrder.customerName}</p>
              </div>
              <label className="text-xs font-semibold text-muted">{bn ? 'প্যাকেজিং অবস্থা' : 'Packing status'}
                <select value={record.status} disabled={!canUpdate} onChange={(event) => updateDraft({ status: event.target.value as OrderPackagingRecord['status'] })} className="mt-1 block min-h-11 w-full rounded-xl border border-border bg-bg px-3 text-sm text-ink disabled:cursor-not-allowed disabled:opacity-60">
                  {STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{bn ? option.bn : option.en}</option>)}
                </select>
              </label>
            </div>

            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-bold text-ink">{bn ? 'অর্ডারের পণ্য' : 'Order items'}</h3><span className="text-xs tabular-nums text-muted">{formatLocaleNumber(selectedOrder.items.length, locale)} {bn ? 'টি পণ্য' : 'items'}</span></div>
              {selectedOrder.items.length ? <ul className="divide-y divide-border rounded-xl border border-border">
                {selectedOrder.items.map((item, index) => <li key={`${item.publicSku}-${index}`} className="flex flex-wrap items-center justify-between gap-3 p-3">
                  <div className="min-w-0"><p className="text-sm font-semibold text-ink">{item.productNameBn}</p><p className="text-xs text-muted">{item.variantTitleBn} · <span className="font-mono">SKU {item.publicSku}</span></p></div>
                  <span className="rounded-lg border border-border bg-bg px-3 py-1.5 text-xs font-semibold tabular-nums text-ink">× {formatLocaleNumber(item.quantity, locale)}</span>
                </li>)}
              </ul> : <p className="rounded-xl border border-dashed border-border p-3 text-xs text-muted">{bn ? 'অর্ডারের পণ্য পাওয়া যায়নি।' : 'No order items available.'}</p>}
              {selectedOrder.customerNote?.trim() && <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100"><p className="font-bold">{bn ? 'গ্রাহকের নির্দেশনা' : 'Customer instruction'}</p><p className="mt-1 whitespace-pre-wrap">{selectedOrder.customerNote}</p></div>}
            </section>

            <section className="space-y-3 border-t border-border pt-4">
              <h3 className="text-sm font-bold text-ink">{bn ? 'পেপার চেকলিস্ট' : 'Packing checks'}</h3>
              <div className="grid gap-2 sm:grid-cols-2">
                {CHECKS.map((check) => <label key={String(check.key)} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-border bg-bg/60 px-3 py-2 text-sm text-ink hover:bg-bg">
                  <input type="checkbox" disabled={!canUpdate} checked={Boolean(record[check.key])} onChange={(event) => updateDraft({ [check.key]: event.target.checked })} className="size-5 accent-emerald-700 disabled:cursor-not-allowed" />
                  <span>{bn ? check.bn : check.en}</span>
                </label>)}
              </div>
              <p className="text-[11px] leading-relaxed text-muted">{bn ? 'এই রেকর্ড ডিজিটাল QC অগ্রগতি। প্রিন্ট ও ইনভয়েস অংশ থেকে কাগজের খালি চেকলিস্ট আলাদাভাবে প্রিন্ট করা যায়—এখান থেকে কোনো প্রিন্ট শুরু হয় না।' : 'This records digital QC progress. Print a blank paper checklist separately from Print & Invoice; saving this workflow never starts a print.'}</p>
            </section>

            {feedback && <p role={feedback.type === 'error' ? 'alert' : 'status'} className={`rounded-xl border p-3 text-xs font-medium ${feedback.type === 'error' ? 'border-danger/30 bg-danger/5 text-danger' : 'border-success/30 bg-success/5 text-success'}`}>{feedback.text}</p>}
            {canUpdate && <div className="flex justify-end border-t border-border pt-4"><Button type="button" variant="primary" onClick={() => void save()} disabled={saving} className="min-h-11">{saving ? (bn ? 'সেভ হচ্ছে…' : 'Saving…') : (bn ? 'QC অগ্রগতি সেভ করুন' : 'Save QC progress')}</Button></div>}
          </article>
        ) : <EmptyState title={bn ? 'প্যাকিং কিউ খালি' : 'Packing queue is empty'} description={bn ? 'নতুন সক্রিয় অর্ডার আসলে এখানে দেখাবে।' : 'New active orders will appear here.'} />}
      </div>
    </section>
  );
}
