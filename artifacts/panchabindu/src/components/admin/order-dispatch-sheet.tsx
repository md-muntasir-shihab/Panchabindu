'use client';

import * as React from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Link2,
  RefreshCw,
  Send,
  Truck,
  Zap,
} from 'lucide-react';
import { ResponsiveSheet } from '@/components/ui/responsive-sheet';
import { FunctionInfoBadge } from '@/components/ui/primitives';
import { formatPoishaToBdt } from '@/lib/money';
import type {
  CourierProviderPublicDTO,
  OrderGridRowDTO,
} from '@/types/domain';
import {
  CUSTOM_COURIER_PRESETS,
  computeOrderPaymentSummary,
  findClientDuplicateTracking,
  getSuggestedTrackingUrl,
  isSafeHttpUrl,
  resolveDefaultCourierProviderRecord,
  resolveOrderDefaultActiveCourier,
  validateDispatchInput,
  type ActiveCourierProvider,
} from '@/lib/admin/order-management';

export type DispatchSheetMode = 'ship' | 'out_for_delivery' | 'edit';

export interface DispatchSubmitPayload {
  orderNo: string;
  courierProvider: ActiveCourierProvider;
  customCourierName: string | null;
  trackingCode: string;
  consignmentId: string | null;
  customTrackingUrl: string | null;
  advanceToStatus?: 'shipped' | 'out_for_delivery';
}

export interface OrderDispatchSheetProps {
  order: Partial<OrderGridRowDTO> | null;
  allOrders?: ReadonlyArray<Partial<OrderGridRowDTO>>;
  courierHubProviders?: ReadonlyArray<CourierProviderPublicDTO>;
  csrfToken?: string;
  mode: DispatchSheetMode;
  locale: 'bn' | 'en';
  isSubmitting: boolean;
  serverError?: string | null;
  onClose: () => void;
  onSubmit: (payload: DispatchSubmitPayload) => Promise<boolean>;
  onAutoBookSuccess?: () => Promise<void> | void;
}

const COURIER_OPTIONS: ReadonlyArray<{
  key: ActiveCourierProvider;
  labelBn: string;
  labelEn: string;
}> = [
  { key: 'steadfast', labelBn: 'Steadfast', labelEn: 'Steadfast' },
  { key: 'pathao', labelBn: 'Pathao', labelEn: 'Pathao' },
  { key: 'bd_post', labelBn: 'ডাক বিভাগ', labelEn: 'BD Post' },
  { key: 'manual', labelBn: 'কাস্টম / ব্রাঞ্চ', labelEn: 'Manual / Branch' },
];

export function OrderDispatchSheet({
  order,
  allOrders,
  courierHubProviders,
  csrfToken,
  mode,
  locale,
  isSubmitting,
  serverError,
  onClose,
  onSubmit,
  onAutoBookSuccess,
}: OrderDispatchSheetProps) {
  const bn = locale === 'bn';

  const [provider, setProvider] = React.useState<ActiveCourierProvider>('steadfast');
  const [customCourierName, setCustomCourierName] = React.useState('');
  const [trackingCode, setTrackingCode] = React.useState('');
  const [consignmentId, setConsignmentId] = React.useState('');
  const [trackingUrl, setTrackingUrl] = React.useState('');
  const [selectedTemplate, setSelectedTemplate] = React.useState<string | null>(null);
  const [urlManuallyEdited, setUrlManuallyEdited] = React.useState(false);
  const [validationError, setValidationError] = React.useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = React.useState(false);
  const [selectedApiSlug, setSelectedApiSlug] = React.useState<string>('');
  const [isAutoBooking, setIsAutoBooking] = React.useState(false);
  const [isSyncingSingle, setIsSyncingSingle] = React.useState(false);
  const [autoBookError, setAutoBookError] = React.useState<string | null>(null);
  const [autoBookNotice, setAutoBookNotice] = React.useState<string | null>(null);
  const copyTimerRef = React.useRef<number | null>(null);

  const activeApiProviders = React.useMemo(
    () => (courierHubProviders ?? []).filter((p) => p.mode === 'api' && p.isActive),
    [courierHubProviders]
  );

  const activeManualProviders = React.useMemo(
    () => (courierHubProviders ?? []).filter((p) => p.mode === 'manual' && p.isActive),
    [courierHubProviders]
  );

  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  React.useEffect(() => {
    if (!order) return;
    const nextProvider: ActiveCourierProvider = resolveOrderDefaultActiveCourier(
      order,
      courierHubProviders
    );
    const defaultHubRecord = resolveDefaultCourierProviderRecord(courierHubProviders);
    const nextCode = (order.trackingCode ?? '').trim();
    const nextConsignment = (order.consignmentId ?? '').trim();
    const savedCustomUrl = (order.customTrackingUrl ?? '').trim();

    setProvider(nextProvider);
    setCustomCourierName(
      (order.customCourierName ?? '').trim() ||
        (!order.courierProvider && nextProvider === 'manual' ? defaultHubRecord?.name ?? '' : '')
    );
    setTrackingCode(nextCode);
    setConsignmentId(nextConsignment);
    setSelectedTemplate(null);

    if (savedCustomUrl) {
      setTrackingUrl(savedCustomUrl);
      setUrlManuallyEdited(true);
    } else {
      const suggested = getSuggestedTrackingUrl(
        nextProvider,
        nextCode,
        nextConsignment
      );
      setTrackingUrl(suggested ?? '');
      setUrlManuallyEdited(false);
    }

    const matchingApi = activeApiProviders.find(
      (p) =>
        p.slug === order.courierSlug ||
        p.slug === order.courierProvider ||
        p.adapterType === order.courierProvider ||
        p.slug === nextProvider
    );
    const defaultApi =
      activeApiProviders.find((p) => p.isDefault) ?? activeApiProviders[0];
    const hasExplicitNonApi =
      nextProvider === 'bd_post' ||
      (nextProvider === 'manual' && !matchingApi);
    setSelectedApiSlug(
      matchingApi?.slug ?? (hasExplicitNonApi ? '' : defaultApi?.slug ?? '')
    );
    setAutoBookError(order.courierBookingError ?? null);
    setAutoBookNotice(null);
    setValidationError(null);
    setCopiedUrl(false);
  }, [order, mode, activeApiProviders, courierHubProviders]);

  // Keep auto-suggested URL in sync for official couriers or selected manual Hub template.
  React.useEffect(() => {
    if (urlManuallyEdited) return;
    if (provider === 'manual') {
      if (selectedTemplate && (trackingCode.trim() || consignmentId.trim())) {
        const interpolated = selectedTemplate
          .replace(/\{tracking_code\}/gi, encodeURIComponent(trackingCode.trim()))
          .replace(/\{consignment_id\}/gi, encodeURIComponent(consignmentId.trim()));
        setTrackingUrl(isSafeHttpUrl(interpolated) ? interpolated : '');
      } else {
        setTrackingUrl('');
      }
      return;
    }
    const suggested = getSuggestedTrackingUrl(provider, trackingCode, consignmentId);
    setTrackingUrl(suggested ?? '');
  }, [provider, trackingCode, consignmentId, urlManuallyEdited, selectedTemplate]);

  const payment = React.useMemo(
    () => (order ? computeOrderPaymentSummary(order) : null),
    [order]
  );

  const hasExistingBooking = Boolean(
    order?.consignmentId?.trim() || order?.trackingCode?.trim()
  );

  const handleAutoBookViaHub = async () => {
    if (!order?.orderNo || !selectedApiSlug || isAutoBooking) return;
    setIsAutoBooking(true);
    setAutoBookError(null);
    setAutoBookNotice(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
      const res = await fetch('/api/admin/couriers', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'book_order',
          orderNo: order.orderNo,
          courierSlug: selectedApiSlug,
          advanceToOutForDelivery: mode === 'out_for_delivery',
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        alreadyBooked?: boolean;
        consignmentId?: string | null;
        trackingCode?: string | null;
        messageBn?: string;
        messageEn?: string;
        errorBn?: string;
        errorEn?: string;
      };
      if (!res.ok || !data.success) {
        setAutoBookError(
          (bn ? data.errorBn || data.errorEn : data.errorEn || data.errorBn) ||
            (bn
              ? 'কুরিয়ার API বুকিং ব্যর্থ হয়েছে। নিচ থেকে পুনরায় চেষ্টা করুন অথবা ম্যানুয়াল ট্র্যাকিং দিন।'
              : 'Courier API booking failed. Retry or use Manual Tracking Override below.')
        );
        await onAutoBookSuccess?.();
        return;
      }
      if (data.trackingCode) setTrackingCode(data.trackingCode);
      if (data.consignmentId) setConsignmentId(data.consignmentId);
      setAutoBookNotice(
        (bn ? data.messageBn : data.messageEn) ||
          (data.alreadyBooked
            ? bn
              ? `ইতোমধ্যে বুক করা আছে (${data.consignmentId ?? data.trackingCode ?? ''}) — ডুপ্লিকেট বুকিং ব্লক করা হয়েছে।`
              : `Already booked (${data.consignmentId ?? data.trackingCode ?? ''}) — duplicate API booking prevented.`
            : bn
              ? `কুরিয়ার API বুকিং সফল! কনসাইনমেন্ট: ${data.consignmentId ?? '—'}`
              : `Courier API booking succeeded! Consignment: ${data.consignmentId ?? '—'}`)
      );
      await onAutoBookSuccess?.();
      if (mode === 'out_for_delivery' && !data.alreadyBooked) {
        onClose();
      }
    } catch {
      setAutoBookError(
        bn
          ? 'কুরিয়ার সার্ভারে সংযোগ ব্যর্থ হয়েছে। অর্ডার স্ট্যাটাস অপরিবর্তিত আছে।'
          : 'Network error reaching courier server. Order status was not changed.'
      );
    } finally {
      setIsAutoBooking(false);
    }
  };

  const handleSyncSingleOrderStatus = async () => {
    if (!order?.orderNo || isSyncingSingle) return;
    setIsSyncingSingle(true);
    setAutoBookError(null);
    setAutoBookNotice(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
      const res = await fetch('/api/admin/couriers', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'sync_status',
          orderNos: [order.orderNo],
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        checkedCount?: number;
        updatedCount?: number;
        messageBn?: string;
        messageEn?: string;
        errorBn?: string;
        errorEn?: string;
        syncedOrders?: Array<{ courierStatus?: string | null; error?: string }>;
      };
      if (!res.ok || !data.success) {
        setAutoBookError(
          (bn ? data.errorBn || data.errorEn : data.errorEn || data.errorBn) ||
            (bn ? 'স্ট্যাটাস সিঙ্ক ব্যর্থ হয়েছে।' : 'Status sync failed.')
        );
        return;
      }
      const first = data.syncedOrders?.[0];
      if (first?.error) {
        setAutoBookError(first.error);
      } else {
        setAutoBookNotice(
          bn
            ? `লাইভ স্ট্যাটাস সিঙ্ক হয়েছে${first?.courierStatus ? `: ${first.courierStatus}` : ''}।`
            : `Live status synced${first?.courierStatus ? `: ${first.courierStatus}` : ''}.`
        );
      }
      await onAutoBookSuccess?.();
    } catch {
      setAutoBookError(bn ? 'সিঙ্ক করতে নেটওয়ার্ক ত্রুটি হয়েছে।' : 'Network error syncing status.');
    } finally {
      setIsSyncingSingle(false);
    }
  };

  const suggestedOfficialUrl =
    provider !== 'manual'
      ? getSuggestedTrackingUrl(provider, trackingCode, consignmentId)
      : null;

  const trimmedUrl = trackingUrl.trim();
  const isCustomUrlOverride =
    Boolean(trimmedUrl) &&
    (provider === 'manual' || trimmedUrl !== (suggestedOfficialUrl ?? ''));
  const resolvedPreviewUrl = isSafeHttpUrl(trimmedUrl)
    ? trimmedUrl
    : suggestedOfficialUrl;

  const title = React.useMemo(() => {
    if (mode === 'out_for_delivery') {
      return bn
        ? 'আউট ফর ডেলিভারি — কুরিয়ার বুকিং ও ট্র্যাকিং'
        : 'Out for Delivery — Courier Booking & Tracking';
    }
    if (mode === 'ship') {
      return bn
        ? 'কুরিয়ার নির্বাচন ও শিপমেন্ট'
        : 'Select Courier & Ship Order';
    }
    return bn
      ? 'কুরিয়ার ও ট্র্যাকিং লিংক সম্পাদনা'
      : 'Edit Courier & Tracking Link';
  }, [mode, bn]);

  const handleCopyUrl = async () => {
    if (!resolvedPreviewUrl) return;
    try {
      await navigator.clipboard.writeText(resolvedPreviewUrl);
      setCopiedUrl(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedUrl(false);
        copyTimerRef.current = null;
      }, 2000);
    } catch {
      // Clipboard may be restricted in non-HTTPS contexts; ignore silently.
    }
  };

  const duplicateConflict = React.useMemo(
    () =>
      findClientDuplicateTracking(allOrders ?? [], {
        trackingCode,
        consignmentId,
        excludeOrderNo: order?.orderNo,
      }),
    [allOrders, trackingCode, consignmentId, order?.orderNo]
  );

  const duplicateConflictMessage = duplicateConflict
    ? duplicateConflict.field === 'consignmentId'
      ? bn
        ? `ডুপ্লিকেট কনসাইনমেন্ট আইডি: "${duplicateConflict.value}" ইতোমধ্যে অর্ডার ${duplicateConflict.conflictOrderNo}-এ ব্যবহৃত হয়েছে।`
        : `Duplicate Consignment ID: "${duplicateConflict.value}" is already used on order ${duplicateConflict.conflictOrderNo}.`
      : bn
      ? `ডুপ্লিকেট ট্র্যাকিং কোড: "${duplicateConflict.value}" ইতোমধ্যে অর্ডার ${duplicateConflict.conflictOrderNo}-এ ব্যবহৃত হয়েছে।`
      : `Duplicate Tracking Code: "${duplicateConflict.value}" is already used on order ${duplicateConflict.conflictOrderNo}.`
    : null;

  const handleConfirm = async (advanceStatus: boolean) => {
    if (!order?.orderNo) return;
    setValidationError(null);

    if (duplicateConflictMessage) {
      setValidationError(duplicateConflictMessage);
      return;
    }

    const customUrlToPersist = isCustomUrlOverride ? trimmedUrl : '';
    const check = validateDispatchInput({
      courierProvider: provider,
      customCourierName,
      trackingCode,
      consignmentId,
      customTrackingUrl: customUrlToPersist,
      requireTracking: true,
    });

    if (!check.valid || !check.normalized) {
      setValidationError(bn ? (check.errorBn ?? 'তথ্য সঠিক নয়।') : (check.errorEn ?? 'Invalid input.'));
      return;
    }

    const advanceToStatus: 'shipped' | 'out_for_delivery' | undefined =
      advanceStatus && mode === 'ship'
        ? 'shipped'
        : advanceStatus && mode === 'out_for_delivery'
        ? 'out_for_delivery'
        : undefined;

    const ok = await onSubmit({
      orderNo: order.orderNo,
      courierProvider: check.normalized.courierProvider,
      customCourierName: check.normalized.customCourierName,
      trackingCode: check.normalized.trackingCode,
      consignmentId: check.normalized.consignmentId,
      customTrackingUrl: check.normalized.customTrackingUrl,
      advanceToStatus,
    });

    if (ok) {
      onClose();
    }
  };

  const primaryButtonLabel =
    mode === 'out_for_delivery'
      ? bn
        ? 'আউট ফর ডেলিভারি নিশ্চিত করুন'
        : 'Confirm Out for Delivery'
      : mode === 'ship'
      ? bn
        ? 'সংরক্ষণ ও শিপ করুন'
        : 'Save & Mark Shipped'
      : bn
      ? 'সংরক্ষণ করুন'
      : 'Save Changes';

  return (
    <ResponsiveSheet
      open={Boolean(order)}
      onOpenChange={(open) => {
        if (!open && !isSubmitting) onClose();
      }}
      title={title}
    >
      {order && payment && (
        <div className="space-y-5 text-xs">
          {/* Minimalist Order & Payment Summary Strip */}
          <div className="p-3.5 border border-border rounded-[var(--radius-md)] bg-surface space-y-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="min-w-0">
                <p className="font-mono font-bold text-ink text-sm">
                  {order.orderNo}
                </p>
                <p className="text-muted truncate">
                  {order.customerName} ·{' '}
                  <span className="font-mono text-ink">{order.customerPhone}</span>
                </p>
              </div>
              <div className="text-right tabular-nums">
                <span className="text-[11px] text-muted block">
                  {bn ? 'কুরিয়ার আদায় (COD)' : 'Collectable COD'}
                </span>
                <span className="font-bold text-ink text-sm">
                  {payment.isFullyPaid
                    ? bn
                      ? 'পরিশোধিত (৳০)'
                      : 'Paid (৳0)'
                    : formatPoishaToBdt(payment.duePoisha, locale)}
                </span>
              </div>
            </div>
            <div className="pt-2 border-t border-border/70 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted tabular-nums">
              <span>
                {bn ? 'মোট' : 'Total'}:{' '}
                <strong className="text-ink">
                  {formatPoishaToBdt(payment.totalPoisha, locale)}
                </strong>
              </span>
              <span>
                {bn ? 'পরিশোধিত' : 'Paid'}:{' '}
                <strong className="text-ink">
                  {formatPoishaToBdt(payment.verifiedPaidPoisha, locale)}
                </strong>
              </span>
              <span className="truncate max-w-[200px]">
                {order.districtNameBn}
                {order.upazilaNameBn ? `, ${order.upazilaNameBn}` : ''}
              </span>
            </div>
          </div>

          {/* Multi-Courier Hub API Auto-Booking, Retry & Live Sync */}
          {(activeApiProviders.length > 0 ||
            hasExistingBooking ||
            order.courierBookingStatus === 'failed' ||
            autoBookError ||
            autoBookNotice) && (
            <div className="p-3.5 border border-border rounded-[var(--radius-md)] bg-surface/60 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 font-semibold text-ink">
                  <Zap className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                  <span>
                    {bn ? 'মাল্টি-কুরিয়ার API বুকিং ও লাইভ সিঙ্ক' : 'Multi-Courier API Booking & Sync'}
                  </span>
                </div>
                {order.courierBookingStatus === 'booked' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold">
                    <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                    <span>
                      {order.courierStatus
                        ? order.courierStatus.replace(/_/g, ' ')
                        : bn
                          ? 'বুকড'
                          : 'Booked'}
                    </span>
                  </span>
                )}
                {order.courierBookingStatus === 'failed' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/15 text-rose-700 dark:text-rose-300 text-[11px] font-semibold">
                    <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                    <span>{bn ? 'বুকিং ব্যর্থ' : 'Booking Failed'}</span>
                  </span>
                )}
              </div>

              {autoBookError && (
                <div
                  role="alert"
                  className="p-2.5 rounded-[var(--radius-sm)] border border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 text-[11px] space-y-1"
                >
                  <p className="font-semibold">
                    {bn ? 'API বুকিং ব্যর্থ — অর্ডার স্ট্যাটাস পরিবর্তন হয়নি:' : 'API booking failed — order status unchanged:'}
                  </p>
                  <p className="break-words">{autoBookError}</p>
                </div>
              )}

              {autoBookNotice && (
                <div
                  role="status"
                  className="p-2.5 rounded-[var(--radius-sm)] border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium"
                >
                  {autoBookNotice}
                </div>
              )}

              {hasExistingBooking ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
                  <div className="space-y-0.5">
                    <p className="text-ink font-medium">
                      {bn
                        ? 'ইতোমধ্যে কনসাইনমেন্ট/ট্র্যাকিং যুক্ত আছে — ডুপ্লিকেট API বুকিং স্বয়ংক্রিয়ভাবে ব্লকড।'
                        : 'Consignment/tracking already saved — duplicate API booking is blocked.'}
                    </p>
                    {order.courierLastSyncedAt && (
                      <p>
                        {bn ? 'সর্বশেষ সিঙ্ক:' : 'Last synced:'}{' '}
                        {new Date(order.courierLastSyncedAt).toLocaleString()}
                      </p>
                    )}
                  </div>
                  {order.consignmentId && (
                    <button
                      type="button"
                      disabled={isSyncingSingle || isSubmitting}
                      onClick={() => void handleSyncSingleOrderStatus()}
                      className="min-h-[40px] sm:min-h-[34px] px-3 py-1.5 rounded-[var(--radius-sm)] border border-border bg-bg text-ink hover:border-ink font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${isSyncingSingle ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>{bn ? 'লাইভ স্ট্যাটাস সিঙ্ক' : 'Sync Live Status'}</span>
                    </button>
                  )}
                </div>
              ) : activeApiProviders.length > 0 ? (
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <select
                    aria-label={bn ? 'API কুরিয়ার বেছে নিন' : 'Select API Courier'}
                    value={selectedApiSlug}
                    onChange={(e) => {
                      setSelectedApiSlug(e.target.value);
                      setAutoBookError(null);
                    }}
                    className="flex-1 min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 rounded-[var(--radius-sm)] border border-border bg-bg text-ink text-xs"
                  >
                    {!selectedApiSlug && (
                      <option value="">
                        {bn ? 'API কুরিয়ার ওভাররাইড নির্বাচন করুন…' : 'Select API courier to override…'}
                      </option>
                    )}
                    {activeApiProviders.map((p) => (
                      <option key={p.slug} value={p.slug}>
                        {bn ? p.nameBn || p.name : p.name}
                        {p.isDefault ? (bn ? ' · ডিফল্ট' : ' · Default') : ''} ({p.environment}
                        {p.hasCredentials ? '' : bn ? ' · কী নেই' : ' · no keys'})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={isAutoBooking || isSubmitting || !selectedApiSlug}
                    onClick={() => void handleAutoBookViaHub()}
                    className="min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-[var(--radius-sm)] bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    {isAutoBooking ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Send className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {order.courierBookingStatus === 'failed' || autoBookError
                        ? bn
                          ? 'পুনরায় API বুকিং চেষ্টা করুন'
                          : 'Retry API Booking'
                        : mode === 'out_for_delivery'
                          ? bn
                            ? 'API বুক ও আউট ফর ডেলিভারি'
                            : 'Auto-Book & Out for Delivery'
                          : bn
                            ? 'কুরিয়ার API-তে বুক করুন'
                            : 'Auto-Book via API'}
                    </span>
                  </button>
                </div>
              ) : null}
            </div>
          )}

          {mode === 'out_for_delivery' && (
            <p className="text-xs text-muted leading-relaxed">
              {bn
                ? 'অথবা ম্যানুয়াল/ব্রাঞ্চ কুরিয়ার (সুন্দরবন, এস.এ পরিবহন, ডাক বিভাগ) বা ম্যানুয়াল ওভাররাইডের জন্য নিচে ট্র্যাকিং কোড ও লিংক যাচাই করে নিশ্চিত করুন।'
                : 'Or use Manual Tracking Override / Branch Couriers (Sundarban, SA Paribahan, BD Post) below before marking Out for Delivery.'}
            </p>
          )}

          {/* Courier Provider Selector */}
          <div className="space-y-2">
            <p
              id="dispatch-courier-selector-label"
              className="flex items-center gap-1.5 text-xs font-semibold text-ink"
            >
              <span>{bn ? 'ম্যানুয়াল / ওভাররাইড কুরিয়ার নির্বাচন' : 'Manual / Override Courier'}</span>
              <FunctionInfoBadge
                locale={locale}
                titleBn="কুরিয়ার ও শিপমেন্ট নির্দেশনা"
                termEn="Dispatch Guide"
                explanationBn="১) Steadfast, Pathao, ডাক বিভাগ বা কাস্টম কুরিয়ার বেছে নিন। ২) কুরিয়ারের দেওয়া ট্র্যাকিং কোড ও কনসাইনমেন্ট আইডি দিন — প্রতিটি আইডি সব অর্ডার জুড়ে ডুপ্লিকেট কিনা স্বয়ংক্রিয়ভাবে যাচাই হয়। ৩) 'সংরক্ষণ ও শিপ করুন' চাপলে অর্ডার শিপড হয়ে যাবে এবং গ্রাহকের ট্র্যাকিং পেজে লিংক দেখাবে।"
                explanationEn="1) Pick Steadfast, Pathao, BD Post, or Custom Courier. 2) Enter the tracking code & consignment ID — duplicates across all orders and couriers are automatically blocked. 3) Click Save & Mark Shipped to update status and publish tracking to the customer."
              />
            </p>
            <div
              role="group"
              aria-labelledby="dispatch-courier-selector-label"
              className="grid grid-cols-2 sm:grid-cols-4 gap-2"
            >
              {COURIER_OPTIONS.map((opt) => {
                const active = provider === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setProvider(opt.key);
                      setSelectedTemplate(null);
                      setUrlManuallyEdited(false);
                      setValidationError(null);
                      const matching = activeApiProviders.find(
                        (p) => p.slug === opt.key || p.adapterType === opt.key
                      );
                      setSelectedApiSlug(matching?.slug ?? '');
                    }}
                    className={`min-h-[44px] sm:min-h-[38px] px-2.5 py-2 rounded-[var(--radius-sm)] border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-ink text-bg border-ink'
                        : 'bg-bg text-ink border-border hover:border-ink'
                    }`}
                  >
                    {bn ? opt.labelBn : opt.labelEn}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Courier Name Input (shown when Custom Courier selected) */}
          {provider === 'manual' && (
            <div className="space-y-2">
              <label
                htmlFor="dispatch-custom-courier-name"
                className="block text-xs font-semibold text-ink"
              >
                {bn ? 'কাস্টম / ব্রাঞ্চ কুরিয়ারের নাম *' : 'Manual / Branch Courier Name *'}
              </label>
              <input
                id="dispatch-custom-courier-name"
                type="text"
                value={customCourierName}
                onChange={(e) => {
                  setCustomCourierName(e.target.value);
                  setValidationError(null);
                }}
                placeholder={
                  bn
                    ? 'যেমন: সুন্দরবন কুরিয়ার, এস.এ পরিবহন বা লোকাল রাইডার'
                    : 'e.g., Sundarban Courier, SA Paribahan, Local Rider'
                }
                className="w-full min-h-[38px] px-3 py-2 border border-border rounded-[var(--radius-sm)] bg-bg text-ink text-xs focus:outline-none focus:border-ink"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                {activeManualProviders.map((hubManual) => {
                  const label = bn ? hubManual.nameBn || hubManual.name : hubManual.name;
                  const selected = customCourierName.trim() === label;
                  return (
                    <button
                      key={`hub-${hubManual.slug}`}
                      type="button"
                      onClick={() => {
                        setCustomCourierName(label);
                        setSelectedTemplate(hubManual.trackingUrlTemplate ?? null);
                        setUrlManuallyEdited(false);
                        setValidationError(null);
                      }}
                      className={`px-2 py-1 rounded-[var(--radius-sm)] border text-[11px] transition-colors cursor-pointer ${
                        selected
                          ? 'bg-ink text-bg border-ink font-semibold'
                          : 'bg-surface text-ink border-border hover:border-ink'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
                {CUSTOM_COURIER_PRESETS.filter(
                  (preset) =>
                    !activeManualProviders.some(
                      (m) =>
                        m.name.toLowerCase() === preset.en.toLowerCase() ||
                        m.nameBn === preset.bn
                    )
                ).map((preset) => {
                  const label = bn ? preset.bn : preset.en;
                  const selected = customCourierName.trim() === label;
                  return (
                    <button
                      key={preset.en}
                      type="button"
                      onClick={() => {
                        setCustomCourierName(label);
                        setSelectedTemplate(null);
                        setValidationError(null);
                      }}
                      className={`px-2 py-1 rounded-[var(--radius-sm)] border text-[11px] transition-colors cursor-pointer ${
                        selected
                          ? 'bg-ink text-bg border-ink font-semibold'
                          : 'bg-surface text-muted border-border hover:text-ink hover:border-ink'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Tracking Code & Optional Consignment ID */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="dispatch-tracking-code"
                className="block text-xs font-semibold text-ink"
              >
                {bn ? 'ট্র্যাকিং কোড / রসিদ নম্বর *' : 'Tracking Code *'}
              </label>
              <input
                id="dispatch-tracking-code"
                type="text"
                value={trackingCode}
                onChange={(e) => {
                  setTrackingCode(e.target.value.toUpperCase());
                  setValidationError(null);
                }}
                placeholder={
                  provider === 'steadfast'
                    ? 'SF-123456'
                    : provider === 'pathao'
                    ? 'PT-987654'
                    : bn
                    ? 'যেমন: SB-2026-001'
                    : 'e.g., SB-2026-001'
                }
                className="w-full min-h-[38px] px-3 py-2 border border-border rounded-[var(--radius-sm)] bg-bg text-ink font-mono text-xs focus:outline-none focus:border-ink"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="dispatch-consignment-id"
                className="block text-xs font-semibold text-ink"
              >
                {bn ? 'কনসাইনমেন্ট আইডি (ঐচ্ছিক)' : 'Consignment ID (Optional)'}
              </label>
              <input
                id="dispatch-consignment-id"
                type="text"
                value={consignmentId}
                onChange={(e) => {
                  setConsignmentId(e.target.value);
                  setValidationError(null);
                }}
                placeholder={bn ? 'কুরিয়ার কনসাইনমেন্ট আইডি' : 'Courier consignment ID'}
                className="w-full min-h-[38px] px-3 py-2 border border-border rounded-[var(--radius-sm)] bg-bg text-ink font-mono text-xs focus:outline-none focus:border-ink"
              />
            </div>
          </div>

          {duplicateConflictMessage && (
            <p
              role="alert"
              className="p-2.5 border border-rose-500/40 rounded-[var(--radius-sm)] bg-rose-500/10 text-rose-700 dark:text-rose-300 text-xs font-medium"
            >
              {duplicateConflictMessage}
            </p>
          )}

          {/* Editable Tracking Link */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="dispatch-tracking-url"
                className="text-xs font-semibold text-ink inline-flex items-center gap-1.5"
              >
                <Link2 className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
                <span>
                  {bn ? 'ট্র্যাকিং লিংক (এডিটযোগ্য)' : 'Tracking Link (Editable)'}
                </span>
              </label>
              {suggestedOfficialUrl && trackingUrl !== suggestedOfficialUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setTrackingUrl(suggestedOfficialUrl);
                    setUrlManuallyEdited(false);
                    setValidationError(null);
                  }}
                  className="text-[11px] text-ink underline hover:opacity-80 cursor-pointer"
                >
                  {bn ? 'অটো লিংক বসান' : 'Use auto link'}
                </button>
              )}
            </div>
            <input
              id="dispatch-tracking-url"
              type="url"
              value={trackingUrl}
              onChange={(e) => {
                setTrackingUrl(e.target.value);
                setUrlManuallyEdited(true);
                setValidationError(null);
              }}
              placeholder={
                provider === 'manual'
                  ? 'https://courier-site.com/track/...'
                  : suggestedOfficialUrl ?? 'https://...'
              }
              className="w-full min-h-[38px] px-3 py-2 border border-border rounded-[var(--radius-sm)] bg-bg text-ink font-mono text-xs focus:outline-none focus:border-ink"
            />
            {resolvedPreviewUrl ? (
              <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-muted">
                <a
                  href={resolvedPreviewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-ink hover:underline truncate max-w-[78%]"
                >
                  <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span className="truncate font-mono">{resolvedPreviewUrl}</span>
                </a>
                <button
                  type="button"
                  onClick={() => void handleCopyUrl()}
                  className="inline-flex items-center gap-1 text-ink hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedUrl ? (
                    <>
                      <Check className="w-3 h-3" aria-hidden="true" />
                      <span>{bn ? 'কপি হয়েছে' : 'Copied'}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" aria-hidden="true" />
                      <span>{bn ? 'কপি' : 'Copy'}</span>
                    </>
                  )}
                </button>
              </div>
            ) : (
              <p className="text-[11px] text-muted">
                {provider === 'manual'
                  ? bn
                    ? 'কাস্টম কুরিয়ারের ওয়েবসাইট বা ট্র্যাকিং পেজের লিংক থাকলে এখানে দিন (ঐচ্ছিক)।'
                    : 'Optionally paste a live tracking URL for this custom courier.'
                  : bn
                  ? 'ট্র্যাকিং কোড লিখলে অফিসিয়াল ট্র্যাকিং লিংক স্বয়ংক্রিয়ভাবে তৈরি হবে, চাইলে পরিবর্তনও করতে পারবেন।'
                  : 'An official tracking link will be generated automatically once a tracking code is entered.'}
              </p>
            )}
          </div>

          {(validationError || serverError) && (
            <p role="alert" className="text-xs font-medium text-danger">
              {validationError || serverError}
            </p>
          )}

          {/* Action Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-[var(--radius-sm)] border border-border bg-bg text-ink hover:bg-surface font-medium text-xs cursor-pointer disabled:opacity-50"
            >
              {bn ? 'বাতিল' : 'Cancel'}
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {mode !== 'edit' && (
                <button
                  type="button"
                  disabled={isSubmitting || Boolean(duplicateConflict)}
                  onClick={() => void handleConfirm(false)}
                  className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-[var(--radius-sm)] border border-border bg-surface text-ink hover:border-ink font-semibold text-xs cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {bn ? 'শুধু তথ্য সেভ' : 'Save Only'}
                </button>
              )}

              <button
                type="button"
                disabled={isSubmitting || Boolean(duplicateConflict)}
                onClick={() => void handleConfirm(mode !== 'edit')}
                className="min-h-[44px] sm:min-h-[36px] px-4 py-1.5 rounded-[var(--radius-sm)] bg-ink text-bg hover:opacity-90 font-semibold text-xs cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                {isSubmitting ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Truck className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{primaryButtonLabel}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </ResponsiveSheet>
  );
}
