import * as React from 'react';
import { ExternalLink, FileCheck2, Package, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/primitives';
import { adminFetch } from '@/lib/admin/admin-fetch';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { formatPoishaToBdt } from '@/lib/money';
import { isSafeProofHref } from '@/lib/security/safe-url';

type Vendor = { id: string; code: string; nameBn: string; nameEn: string | null };

type OrderContext = {
  createdAt: string | null;
  deliveredAt: string | null;
  status: string | null;
  paymentStatus: string | null;
  districtNameBn: string | null;
  upazilaNameBn: string | null;
  courierProvider: string | null;
  trackingCode: string | null;
  unitCount: number;
  productNamesBn: string[];
};

type FinancialContext = {
  unlockedAmountPoisha: number | null;
  remainingLockedPoisha: number | null;
  releaseType: 'full' | 'partial' | null;
  paymentMethodBn: string | null;
  paymentTrxId: string | null;
  feePoisha: number | null;
  netPaidPoisha: number | null;
  proofUrl: string | null;
  triggerSource: string | null;
};

type OperationContext = {
  challanRef: string | null;
  qcAcceptedQty: number | null;
  qcRejectedQty: number | null;
  faultType: string | null;
  restockQuantity: number | null;
  noteBn: string | null;
};

type Entry = {
  id: string;
  at: string;
  actor: string;
  action: string;
  category: keyof typeof categories;
  source: 'audit' | 'ledger';
  vendors: Vendor[];
  reference: string | null;
  orderNo: string | null;
  amountPoisha: number | null;
  reason: string | null;
  summaryBn: string | null;
  bucket: string | null;
  orderContext: OrderContext | null;
  financialContext: FinancialContext | null;
  operationContext: OperationContext | null;
};

const categories = {
  escrow: ['এসক্রো ছাড় ও ম্যাচুরিটি', 'Escrow releases & maturity'],
  payout: ['পেআউট', 'Payouts'],
  remittance: ['কুরিয়ার রেমিট্যান্স', 'Courier remittance'],
  ledger: ['লেজার', 'Ledger'],
  stock: ['স্টক ও মূল্য', 'Stock & pricing'],
  profile: ['প্রোফাইল ও অনুমতি', 'Profile & permissions'],
  kyc: ['KYC', 'KYC'],
  orders: ['অর্ডার ও রিটার্ন', 'Orders & returns'],
  support: ['সহায়তা', 'Support'],
} as const;

const actionNames: Record<string, [string, string]> = {
  VENDOR_ESCROW_EARLY_RELEASE: ['লকড টাকা আনলক (ম্যানুয়াল)', 'Locked money unlocked (manual)'],
  ESCROW_MATURITY_BATCH_EXECUTED: ['মেয়াদ শেষে এসক্রো ছাড়', 'Escrow maturity batch'],
  EARNING_MATURED: ['উত্তোলনযোগ্য ব্যালেন্সে জমা', 'Credit to withdrawable balance'],
  EARNING_LOCKED: ['আয় লক করা হয়েছে', 'Earnings locked'],
  EARNING_PENDING: ['অপেক্ষমাণ আয়', 'Pending earnings'],
  MANUAL_ADJUSTMENT: ['হিসাব সমন্বয়', 'Ledger adjustment'],
  HOLD_PERIOD_RETURN_REVERSAL: ['রিটার্ন রিভার্সাল (হোল্ড)', 'Return reversal (hold)'],
  POST_PAYOUT_CLAWBACK_DEBT: ['পেআউট-পরবর্তী ক্লব্যাক', 'Post-payout clawback'],
  MANUAL_COURIER_REMITTANCE_RECORDED: ['কুরিয়ার রেমিট্যান্স রেকর্ড', 'Courier remittance recorded'],
  MANUAL_COURIER_PARCEL_RECORDED: ['কুরিয়ার পার্সেল রেকর্ড', 'Courier parcel recorded'],
  MANUAL_COURIER_PARCEL_UPDATED: ['কুরিয়ার পার্সেল হালনাগাদ', 'Courier parcel updated'],
  ORDER_STATUS_CHANGED: ['অর্ডার স্ট্যাটাস পরিবর্তন', 'Order status changed'],
  ORDER_FULL_DETAILS_EDITED: ['অর্ডার ডিটেইলস এডিট', 'Order details edited'],
  VENDOR_PAYOUT_REQUESTED: ['পেআউট অনুরোধ', 'Payout requested'],
  VENDOR_PAYOUT_APPROVE: ['পেআউট অনুমোদিত', 'Payout approved'],
  VENDOR_PAYOUT_MARK_PAID: ['পেআউট পরিশোধিত হিসেবে রেকর্ড', 'Payout recorded as paid'],
  VENDOR_PAYOUT_REJECT: ['পেআউট বাতিল', 'Payout rejected'],
  VENDOR_DIRECT_PAYOUT_SETTLED: ['সরাসরি পেআউট পরিশোধ', 'Direct payout settled'],
  VENDOR_ONBOARDED_15Q: ['ভেন্ডর তৈরি', 'Vendor created'],
  VENDOR_PROFILE_UPDATED_BY_ADMIN: ['প্রোফাইল হালনাগাদ', 'Profile updated'],
  VENDOR_CAPABILITIES_UPDATED: ['কাজের অনুমতি হালনাগাদ', 'Capabilities updated'],
  VENDOR_VISIBILITY_UPDATED: ['দেখার অনুমতি হালনাগাদ', 'Visibility updated'],
  VENDOR_PROFILE_CHANGE_REQUESTED: ['প্রোফাইল পরিবর্তনের অনুরোধ', 'Profile change requested'],
  VENDOR_REQUEST_APPROVED: ['ভেন্ডর অনুরোধ অনুমোদিত', 'Vendor request approved'],
  VENDOR_REQUEST_REJECTED: ['ভেন্ডর অনুরোধ বাতিল', 'Vendor request rejected'],
  CONSIGNMENT_LOT_SUBMITTED: ['চালান জমা', 'Consignment submitted'],
  CONSIGNMENT_LOT_APPROVED: ['চালান QC অনুমোদিত', 'Consignment QC approved'],
  CONSIGNMENT_LOT_REJECTED: ['চালান বাতিল', 'Consignment rejected'],
  CONSIGNMENT_INTAKE_RECORDED: ['স্টক গ্রহণ রেকর্ড', 'Stock intake recorded'],
  VENDOR_PRICE_PROPOSAL_SUBMITTED: ['মূল্য প্রস্তাব জমা', 'Price proposal submitted'],
  VENDOR_PRICE_PROPOSAL_APPROVED: ['মূল্য প্রস্তাব অনুমোদিত', 'Price proposal approved'],
  VENDOR_PRICE_PROPOSAL_REJECTED: ['মূল্য প্রস্তাব বাতিল', 'Price proposal rejected'],
  VENDOR_KYC_SUBMITTED: ['KYC জমা', 'KYC submitted'],
  VENDOR_KYC_APPROVED: ['KYC অনুমোদিত', 'KYC approved'],
  VENDOR_KYC_REJECTED: ['KYC বাতিল', 'KYC rejected'],
  VENDOR_SUPPORT_CREATED: ['সহায়তা টিকিট তৈরি', 'Support ticket opened'],
  VENDOR_SUPPORT_REPLIED: ['সহায়তা টিকিটে উত্তর', 'Support ticket replied to'],
  VENDOR_SUPPORT_CLOSED: ['সহায়তা টিকিট বন্ধ', 'Support ticket closed'],
};

const bucketNames: Record<string, [string, string]> = {
  pending: ['অপেক্ষমাণ', 'Pending'],
  locked: ['লকড', 'Locked'],
  available: ['উত্তোলনযোগ্য', 'Withdrawable'],
  payout_hold: ['পেআউট হোল্ড', 'Payout hold'],
};

const triggerLabels: Record<string, [string, string]> = {
  system_auto: ['অটো-রিলিজ (ইভেন্ট)', 'Auto-release (event)'],
  cron: ['অটো-রিলিজ (শিডিউলড)', 'Auto-release (scheduled)'],
  vendor_payout: ['পেআউট অনুরোধের সময় অটো-রিলিজ', 'Auto-release (payout request)'],
  vendor_workspace: ['পোর্টাল খোলার সময় অটো-রিলিজ', 'Auto-release (portal refresh)'],
  admin_manual: ['অ্যাডমিন ম্যানুয়াল', 'Admin manual'],
};

const field =
  'block w-full min-h-11 min-w-0 rounded-[var(--radius-sm)] border border-border bg-bg px-2 text-base text-ink focus-visible:outline-2 focus-visible:outline-ink sm:text-sm';

export function VendorHistoryPanel({
  locale,
  initialVendorId,
  refreshKey,
  onProfile,
  canOpenProfile,
  onOpenOrderDetails,
}: {
  locale: 'bn' | 'en';
  initialVendorId: string;
  refreshKey: number;
  onProfile: (id: string) => void;
  canOpenProfile: (id: string) => boolean;
  onOpenOrderDetails?: (orderNo: string) => void;
}) {
  const t = (bn: string, en: string) => (locale === 'bn' ? bn : en);
  const idx = locale === 'bn' ? 0 : 1;
  const [draft, setDraft] = React.useState({ vendorId: initialVendorId, category: '', from: '', to: '', q: '' });
  const [filters, setFilters] = React.useState(draft);
  const [page, setPage] = React.useState(1);
  const [retry, setRetry] = React.useState(0);
  const [directory, setDirectory] = React.useState<Vendor[]>([]);
  const [result, setResult] = React.useState<{ entries: Entry[]; total: number; pageSize: number } | null>(null);
  const [status, setStatus] = React.useState<'loading' | 'error' | 'ready'>('loading');

  React.useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ history: '1', page: String(page) });
    for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
    setStatus('loading');
    void (async () => {
      try {
        const response = await adminFetch(`/api/admin/vendors?${params}`, {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (!response.ok) throw new Error('history');
        const data = await response.json();
        if (controller.signal.aborted) return;
        setDirectory(data.vendors);
        setResult(data);
        setStatus('ready');
      } catch {
        if (!controller.signal.aborted) setStatus('error');
      }
    })();
    return () => controller.abort();
  }, [filters, page, refreshKey, retry]);

  const dateTimeFmt = new Intl.DateTimeFormat(locale === 'bn' ? 'bn-BD' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Dhaka',
  });
  const dateOnlyFmt = new Intl.DateTimeFormat(locale === 'bn' ? 'bn-BD' : 'en-GB', {
    dateStyle: 'medium',
    timeZone: 'Asia/Dhaka',
  });
  const vendorName = (vendor: Vendor) => (locale === 'en' ? vendor.nameEn || vendor.nameBn : vendor.nameBn) || vendor.code;
  const lastPage = Math.max(1, Math.ceil((result?.total ?? 0) / (result?.pageSize ?? 25)));

  return (
    <section aria-labelledby="vendor-history-heading" className="min-w-0 space-y-4">
      <header>
        <h2 id="vendor-history-heading" className="font-bold text-ink">
          {t('ভেন্ডর হিস্টোরি (A-to-Z অডিট ট্রেইল)', 'Vendor history (A-to-Z audit trail)')}
        </h2>
        <p className="mt-1 text-sm text-muted">
          {t(
            'অর্ডার, আনলক (সম্পূর্ণ/আংশিক), অটো-ম্যাচুরিটি, রেমিট্যান্স, পেআউট, স্টক চালান, রিটার্ন ও প্রোফাইল পরিবর্তনের পূর্ণ ইতিহাস। যেকোনো অর্ডার নম্বরে ক্লিক করে সরাসরি পুরো অর্ডার ডিটেইলস দেখুন।',
            'Complete log of orders, full/partial unlocks, auto-maturity, remittances, payouts, stock lots, returns, and profile edits. Click any order number to open full Order Details.'
          )}
        </p>
      </header>

      <form
        className="grid gap-3 rounded-[var(--radius-md)] border border-border bg-surface p-3 sm:grid-cols-2 xl:grid-cols-3"
        onSubmit={(event) => {
          event.preventDefault();
          setPage(1);
          setFilters({ ...draft });
        }}
      >
        <label className="min-w-0 space-y-1 text-sm">
          <span>{t('ভেন্ডর', 'Vendor')}</span>
          <select className={field} value={draft.vendorId} onChange={(e) => setDraft({ ...draft, vendorId: e.target.value })}>
            <option value="">{t('সব ভেন্ডর', 'All vendors')}</option>
            {draft.vendorId && !directory.some((v) => v.id === draft.vendorId) && (
              <option value={draft.vendorId}>{draft.vendorId}</option>
            )}
            {directory.map((v) => (
              <option key={v.id} value={v.id}>
                {v.code} · {vendorName(v)}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 space-y-1 text-sm">
          <span>{t('কাজের ধরন', 'Activity type')}</span>
          <select className={field} value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })}>
            <option value="">{t('সব কাজ', 'All activity')}</option>
            {Object.entries(categories).map(([value, label]) => (
              <option key={value} value={value}>
                {label[idx]}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 space-y-1 text-sm">
          <span>{t('খুঁজুন (অর্ডার, পণ্য, TrxID, চালান, কারণ)', 'Search (order, product, TrxID, challan, reason)')}</span>
          <input
            className={field}
            type="search"
            maxLength={120}
            placeholder={t('ORD-…, TrxID, ভেন্ডর বা পণ্যের নাম…', 'ORD-…, TrxID, vendor or product…')}
            value={draft.q}
            onChange={(e) => setDraft({ ...draft, q: e.target.value })}
          />
        </label>
        <label className="min-w-0 space-y-1 text-sm">
          <span>{t('শুরুর তারিখ', 'From date')}</span>
          <input
            className={field}
            type="date"
            max={draft.to || undefined}
            value={draft.from}
            onChange={(e) => setDraft({ ...draft, from: e.target.value })}
          />
        </label>
        <label className="min-w-0 space-y-1 text-sm">
          <span>{t('শেষ তারিখ', 'To date')}</span>
          <input
            className={field}
            type="date"
            min={draft.from || undefined}
            value={draft.to}
            onChange={(e) => setDraft({ ...draft, to: e.target.value })}
          />
        </label>
        <div className="flex flex-wrap items-end gap-2">
          <Button type="submit">{t('ফিল্টার প্রয়োগ করুন', 'Apply filters')}</Button>
          {(draft.vendorId || draft.category || draft.from || draft.to || draft.q ||
            filters.vendorId || filters.category || filters.from || filters.to || filters.q) && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                const empty = { vendorId: '', category: '', from: '', to: '', q: '' };
                setDraft(empty);
                setFilters(empty);
                setPage(1);
              }}
            >
              {t('রিসেট', 'Reset')}
            </Button>
          )}
        </div>
      </form>

      {status === 'loading' && <p role="status" className="text-sm text-muted">{t('হিস্টোরি লোড হচ্ছে…', 'Loading history…')}</p>}
      {status === 'error' && (
        <div className="space-y-2 rounded-[var(--radius-md)] border border-danger/40 bg-danger/10 p-3">
          <p role="alert" className="text-sm font-semibold text-danger">{t('হিস্টোরি পাওয়া যায়নি।', 'History is unavailable.')}</p>
          <Button variant="secondary" onClick={() => setRetry((n) => n + 1)}>
            {t('আবার চেষ্টা করুন', 'Retry')}
          </Button>
        </div>
      )}

      {status === 'ready' && result && (
        <>
          <p role="status" className="text-sm text-muted">
            {result.total
              ? t(`${formatLocaleNumber(result.total, locale)}টি রেকর্ড`, `${formatLocaleNumber(result.total, locale)} records`)
              : t('এই ফিল্টারে কোনো রেকর্ড নেই।', 'No records match these filters.')}
          </p>
          <ol className="space-y-2.5">
            {result.entries.map((row) => {
              const title = actionNames[row.action]?.[idx] ?? categories[row.category]?.[idx] ?? row.action;
              const orderNo = row.orderNo ?? (row.reference && row.reference.startsWith('ORD-') ? row.reference : null);
              const safeProof = row.financialContext?.proofUrl && isSafeProofHref(row.financialContext.proofUrl)
                ? row.financialContext.proofUrl
                : null;
              const triggerLabel = row.financialContext?.triggerSource
                ? triggerLabels[row.financialContext.triggerSource]?.[idx]
                : null;
              return (
                <li
                  key={`${row.source}:${row.id}`}
                  className="space-y-2 break-words rounded-[var(--radius-md)] border border-border bg-surface p-3.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-semibold text-ink">{title}</h3>
                        <span className="rounded-sm border border-border bg-bg px-1.5 py-0.5 text-[11px] font-medium text-muted">
                          {categories[row.category]?.[idx] ?? row.category}
                        </span>
                        {row.financialContext?.releaseType && (
                          <span
                            className={`rounded-sm border px-1.5 py-0.5 text-[11px] font-semibold ${
                              row.financialContext.releaseType === 'partial'
                                ? 'border-warning/40 bg-warning/10 text-warning-ink'
                                : 'border-success/40 bg-success/10 text-success-ink'
                            }`}
                          >
                            {row.financialContext.releaseType === 'partial'
                              ? t('আংশিক আনলক', 'Partial unlock')
                              : t('সম্পূর্ণ আনলক', 'Full unlock')}
                          </span>
                        )}
                        {triggerLabel && (
                          <span className="rounded-sm border border-border bg-bg px-1.5 py-0.5 text-[11px] text-muted">
                            {triggerLabel}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted">
                        {row.source === 'ledger' ? t('হিসাব এন্ট্রি', 'Accounting entry') : t('অডিট', 'Audit')} ·{' '}
                        {row.actor ? `@${row.actor}` : '—'}
                        {row.reference && row.reference !== orderNo && <> · {row.reference}</>}
                      </p>
                    </div>
                    <time dateTime={row.at} className="shrink-0 text-xs text-muted">
                      {dateTimeFmt.format(new Date(row.at))}
                    </time>
                  </div>

                  {row.summaryBn && <p className="text-sm text-ink">{row.summaryBn}</p>}

                  {/* Direct Clickable Order Number + Vendor Link Row */}
                  <div className="flex flex-wrap items-center gap-2">
                    {orderNo && (
                      onOpenOrderDetails ? (
                        <button
                          type="button"
                          onClick={() => onOpenOrderDetails(orderNo)}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-[var(--radius-sm)] border border-ink/25 bg-bg px-2.5 py-1 font-mono text-xs font-bold text-ink transition-colors hover:bg-ink hover:text-surface focus-visible:outline-2 focus-visible:outline-ink"
                        >
                          <Package className="h-3.5 w-3.5" aria-hidden="true" />
                          {orderNo}
                          <span className="font-sans font-semibold">{t('· অর্ডার ডিটেইলস দেখুন', '· View Details')}</span>
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-border bg-bg px-2 py-1 font-mono text-xs font-semibold text-ink">
                          {orderNo}
                        </span>
                      )
                    )}

                    {row.vendors.length > 0 ? (
                      <ul className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        {row.vendors.map((v) => (
                          <li key={v.id} className="min-w-0">
                            {canOpenProfile(v.id) ? (
                              <button
                                type="button"
                                className="min-h-9 text-left text-xs font-semibold text-ink underline focus-visible:outline-2"
                                onClick={() => onProfile(v.id)}
                              >
                                {v.code} · {vendorName(v)}
                              </button>
                            ) : (
                              <span className="text-xs text-muted">
                                {v.code} · {vendorName(v)}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <span className="text-xs text-muted">{t('স্টোর-ব্যাপী ইভেন্ট', 'Store-wide event')}</span>
                    )}
                  </div>

                  {/* Order Context Strip */}
                  {row.orderContext && (
                    <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-[var(--radius-sm)] border border-border bg-bg px-3 py-2 text-xs text-muted">
                      {row.orderContext.productNamesBn.length > 0 && (
                        <span>
                          {t('পণ্য:', 'Items:')}{' '}
                          <strong className="text-ink">
                            {row.orderContext.productNamesBn.join(', ')}
                            {row.orderContext.unitCount > 0 ? ` (${formatLocaleNumber(row.orderContext.unitCount, locale)})` : ''}
                          </strong>
                        </span>
                      )}
                      {row.orderContext.districtNameBn && (
                        <span>
                          {t('ঠিকানা:', 'Area:')}{' '}
                          <strong className="text-ink">
                            {row.orderContext.upazilaNameBn
                              ? `${row.orderContext.upazilaNameBn}, ${row.orderContext.districtNameBn}`
                              : row.orderContext.districtNameBn}
                          </strong>
                        </span>
                      )}
                      {row.orderContext.courierProvider && (
                        <span>
                          {t('কুরিয়ার:', 'Courier:')}{' '}
                          <strong className="text-ink">
                            {row.orderContext.courierProvider}
                            {row.orderContext.trackingCode ? ` · ${row.orderContext.trackingCode}` : ''}
                          </strong>
                        </span>
                      )}
                      {row.orderContext.status && (
                        <span>
                          {t('অর্ডার স্ট্যাটাস:', 'Status:')}{' '}
                          <strong className="text-ink">{row.orderContext.status}</strong>
                        </span>
                      )}
                      {row.orderContext.deliveredAt && (
                        <span>
                          {t('ডেলিভারি:', 'Delivered:')}{' '}
                          <strong className="text-ink">{dateOnlyFmt.format(new Date(row.orderContext.deliveredAt))}</strong>
                        </span>
                      )}
                    </div>
                  )}

                  {/* Financial / Unlock / Payout Strip */}
                  {(row.amountPoisha !== null || row.financialContext?.paymentTrxId || safeProof) && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-[var(--radius-sm)] border border-border bg-bg px-3 py-2 text-xs">
                      {row.amountPoisha !== null && (
                        <span className="inline-flex items-center gap-1 font-mono font-bold tabular-nums text-ink">
                          <Wallet className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                          {formatPoishaToBdt(row.amountPoisha, locale)}
                          {row.bucket && (
                            <span className="font-sans font-normal text-muted">
                              · {bucketNames[row.bucket]?.[idx] ?? row.bucket}
                            </span>
                          )}
                        </span>
                      )}
                      {row.financialContext?.remainingLockedPoisha !== null &&
                        row.financialContext?.remainingLockedPoisha !== undefined &&
                        row.category === 'escrow' && (
                          <span className="text-muted">
                            {t('অবশিষ্ট লকড:', 'Remaining locked:')}{' '}
                            <strong className="font-mono tabular-nums text-ink">
                              {formatPoishaToBdt(row.financialContext.remainingLockedPoisha, locale)}
                            </strong>
                          </span>
                        )}
                      {row.financialContext?.paymentMethodBn && (
                        <span className="text-muted">
                          {t('মাধ্যম:', 'Method:')} <strong className="text-ink">{row.financialContext.paymentMethodBn}</strong>
                        </span>
                      )}
                      {row.financialContext?.paymentTrxId && (
                        <span className="font-mono text-muted">
                          Trx/Ref: <strong className="text-ink">{row.financialContext.paymentTrxId}</strong>
                        </span>
                      )}
                      {row.financialContext?.feePoisha !== null &&
                        row.financialContext?.feePoisha !== undefined &&
                        row.financialContext.feePoisha > 0 && (
                          <span className="text-muted">
                            {t('ফি:', 'Fee:')}{' '}
                            <strong className="font-mono tabular-nums text-ink">
                              {formatPoishaToBdt(row.financialContext.feePoisha, locale)}
                            </strong>
                          </span>
                        )}
                      {row.financialContext?.netPaidPoisha !== null &&
                        row.financialContext?.netPaidPoisha !== undefined &&
                        row.financialContext.netPaidPoisha > 0 && (
                          <span className="text-muted">
                            {t('নিট পরিশোধ:', 'Net paid:')}{' '}
                            <strong className="font-mono tabular-nums text-success">
                              {formatPoishaToBdt(row.financialContext.netPaidPoisha, locale)}
                            </strong>
                          </span>
                        )}
                      {safeProof && (
                        <a
                          href={safeProof}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-ink underline hover:opacity-80"
                        >
                          <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
                          {t('প্রমাণপত্র দেখুন', 'View Proof')}
                        </a>
                      )}
                    </div>
                  )}

                  {/* Operation / Stock / Return Context */}
                  {row.operationContext &&
                    (row.operationContext.challanRef ||
                      row.operationContext.qcAcceptedQty !== null ||
                      row.operationContext.faultType ||
                      row.operationContext.noteBn) && (
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                        {row.operationContext.challanRef && (
                          <span>
                            {t('চালান:', 'Challan:')} <strong className="font-mono text-ink">{row.operationContext.challanRef}</strong>
                          </span>
                        )}
                        {row.operationContext.qcAcceptedQty !== null && (
                          <span>
                            {t('QC গৃহীত/বাতিল:', 'QC Acc/Rej:')}{' '}
                            <strong className="text-ink">
                              {formatLocaleNumber(row.operationContext.qcAcceptedQty, locale)} /{' '}
                              {formatLocaleNumber(row.operationContext.qcRejectedQty ?? 0, locale)}
                            </strong>
                          </span>
                        )}
                        {row.operationContext.faultType && (
                          <span>
                            {t('রিটার্ন ধরন:', 'Fault:')} <strong className="text-ink">{row.operationContext.faultType}</strong>
                          </span>
                        )}
                        {row.operationContext.restockQuantity !== null && (
                          <span>
                            {t('রিস্টক:', 'Restock:')}{' '}
                            <strong className="text-ink">{formatLocaleNumber(row.operationContext.restockQuantity, locale)}</strong>
                          </span>
                        )}
                        {row.operationContext.noteBn && (
                          <span>
                            {t('নোট:', 'Note:')} <span className="text-ink">{row.operationContext.noteBn}</span>
                          </span>
                        )}
                      </div>
                    )}

                  {row.reason && (
                    <p className="text-sm text-ink">
                      <span className="font-semibold text-muted">{t('কারণ:', 'Reason:')}</span> {row.reason}
                    </p>
                  )}
                  {row.action === 'VENDOR_ESCROW_EARLY_RELEASE' && (
                    <p className="text-xs text-muted">
                      {t('লকড থেকে উত্তোলনযোগ্য ব্যালেন্সে স্থানান্তরিত। বাইরে টাকা পাঠানো হয়নি।', 'Moved from locked to withdrawable balance. No money sent externally.')}
                    </p>
                  )}
                  {!actionNames[row.action] && <code className="text-xs text-muted">{row.action}</code>}
                </li>
              );
            })}
          </ol>

          {(lastPage > 1 || page > 1) && (
            <nav className="flex flex-wrap items-center gap-3" aria-label={t('হিস্টোরির পৃষ্ঠা', 'History pages')}>
              <Button variant="secondary" disabled={page === 1} onClick={() => setPage((n) => n - 1)}>
                {t('আগের পৃষ্ঠা', 'Previous')}
              </Button>
              <span className="text-sm">
                {formatLocaleNumber(page, locale)} / {formatLocaleNumber(lastPage, locale)}
              </span>
              <Button variant="secondary" disabled={page >= lastPage} onClick={() => setPage((n) => n + 1)}>
                {t('পরের পৃষ্ঠা', 'Next')}
              </Button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
