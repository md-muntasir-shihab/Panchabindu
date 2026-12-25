'use client';

import * as React from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  BarChart3,
  Box,
  Boxes,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  FolderOpen,
  History,
  Layers,
  PackageCheck,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingBag,
  Star,
  Store,
  Tag,
  TrendingUp,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import { adminFetch } from '@/lib/admin/admin-fetch';
import { formatPoishaToBdt } from '@/lib/money';

export type ProductHistoryCategory =
  | 'orders'
  | 'stock'
  | 'consignment'
  | 'returns'
  | 'pricing'
  | 'reviews'
  | 'audit';

export type ProductHistoryNavigationTarget =
  | { kind: 'order_record'; orderNo: string; focusTab?: 'top' | 'payment' | 'courier' }
  | { kind: 'vendor_record'; vendorId: string }
  | {
      kind: 'vendor_approvals';
      filter: 'all' | 'lots' | 'proposals' | 'profile_kyc';
      focusScope?: 'lot' | 'proposal' | 'kyc' | 'vendor_request';
      focusId?: string;
    }
  | {
      kind: 'vendor_payouts';
      status: 'requested' | 'approved' | 'paid';
      vendorId?: string;
      payoutId?: string;
      subTab?: 'register' | 'ledger';
    }
  | { kind: 'courier_claim'; claimId?: string; orderNo?: string }
  | { kind: 'finance'; view: 'pnl' | 'money_map' | 'expenses' }
  | { kind: 'studio_edit_product'; productId: string; variantId?: string }
  | { kind: 'studio_reviews'; productId: string; reviewId?: string }
  | { kind: 'studio_categories'; categoryId: string };

interface ProductHistoryTimelineEvent {
  id: string;
  category: ProductHistoryCategory;
  eventCode: string;
  timestamp: string;
  titleBn: string;
  titleEn: string;
  subtitleBn: string;
  subtitleEn: string;
  statusLabelBn: string;
  statusLabelEn: string;
  tone: 'neutral' | 'positive' | 'warning' | 'danger' | 'accent';
  referenceCode: string;
  variantId?: string | null;
  publicSku?: string | null;
  quantityDelta?: number | null;
  quantityLabelBn?: string | null;
  quantityLabelEn?: string | null;
  primaryAmountPoisha?: number | null;
  primaryAmountLabelBn?: string | null;
  primaryAmountLabelEn?: string | null;
  secondaryAmountPoisha?: number | null;
  secondaryAmountLabelBn?: string | null;
  secondaryAmountLabelEn?: string | null;
  actorLabel?: string | null;
  proofUrl?: string | null;
  navigationTarget: ProductHistoryNavigationTarget;
  navigationLabelBn: string;
  navigationLabelEn: string;
  secondaryNavigationTarget?: ProductHistoryNavigationTarget | null;
  secondaryNavigationLabelBn?: string | null;
  secondaryNavigationLabelEn?: string | null;
}

interface ProductHistoryVariantDTO {
  variantId: string;
  publicSku: string;
  internalVendorSku?: string;
  titleBn: string;
  titleEn: string;
  attributes: Record<string, string>;
  imageUrl: string | null;
  weightGrams: number;
  salePricePoisha: number;
  compareAtPricePoisha: number | null;
  supplierCostPoisha?: number;
  supplierProfitPoisha?: number;
  supplierPayablePoisha?: number;
  platformMarginPoisha?: number;
  stockOnHand: number;
  stockReserved: number;
  stockInTransit: number;
  stockDamaged: number;
  stockAvailable: number;
  isLowStock: boolean;
  unitsOrdered: number;
  unitsDelivered: number;
  unitsReturned: number;
  soldLast7Days: number;
  soldLast30Days: number;
  daysOfCover: number | null;
  deliveredRevenuePoisha: number;
  deliveredSupplierPayablePoisha?: number;
  deliveredNetMarginPoisha?: number;
  stockValueCostPoisha?: number;
  stockValueSalePoisha?: number;
}

interface ProductHistorySummaryDTO {
  totalVariants: number;
  totalStockOnHand: number;
  totalStockReserved: number;
  totalStockInTransit: number;
  totalStockDamaged: number;
  totalStockAvailable: number;
  lowStockVariantsCount: number;
  outOfStockVariantsCount: number;
  totalOrdersCount: number;
  deliveredOrdersCount: number;
  inTransitOrdersCount: number;
  cancelledOrdersCount: number;
  returnedOrdersCount: number;
  totalUnitsOrdered: number;
  totalUnitsDelivered: number;
  totalUnitsInTransit: number;
  totalUnitsCancelled: number;
  totalUnitsReturned: number;
  soldLast7Days: number;
  soldLast30Days: number;
  estimatedDaysOfCover: number | null;
  returnRatePercent: number;
  grossOrderRevenuePoisha: number;
  deliveredGrossRevenuePoisha: number;
  deliveredDiscountPoisha: number;
  deliveredNetRevenuePoisha: number;
  ratingAvg: number;
  reviewCount: number;
  approvedReviewCount: number;
  pendingReviewCount: number;
  verifiedReviewCount: number;
  pendingConsignmentLotsCount: number;
  pendingPriceProposalsCount: number;
  activeFlashCampaignsCount: number;
  activeSupplierOffersCount: number;
  lastOrderAt: string | null;
  lastStockMovementAt: string | null;
}

interface ProductHistoryFinancialsDTO {
  deliveredGrossSalesPoisha: number;
  deliveredDiscountPoisha: number;
  deliveredNetSalesPoisha: number;
  deliveredSupplierCostPoisha: number;
  deliveredSupplierProfitPoisha: number;
  deliveredSupplierPayablePoisha: number;
  deliveredGrossPlatformMarginPoisha: number;
  deliveredNetPlatformMarginPoisha: number;
  averageMarginPercent: number;
  inTransitRevenuePoisha: number;
  inTransitSupplierPayablePoisha: number;
  inTransitEstimatedMarginPoisha: number;
  returnVendorDebitPoisha: number;
  returnPlatformLossPoisha: number;
  returnCourierClaimPoisha: number;
  customerRefundPoisha: number;
  stockValuationAtCostPoisha: number;
  stockValuationAtSalePoisha: number;
  potentialGrossMarginInStockPoisha: number;
  consignmentApprovedUnitsTotal: number;
  consignmentApprovedCostPoisha: number;
  linkedOrdersEscrowPendingPoisha: number;
  linkedOrdersEscrowLockedPoisha: number;
  linkedOrdersEscrowAvailablePoisha: number;
  linkedOrdersEscrowPaidPoisha: number;
  linkedOrdersEscrowReversedPoisha: number;
  linkedOrdersCountInEscrow: number;
  hasMultiProductEscrowOrders: boolean;
}

interface ProductAdminHistoryDTO {
  product: {
    productId: string;
    slug: string;
    nameBn: string;
    nameEn: string;
    status: 'draft' | 'active' | 'archived';
    isFeatured: boolean;
    isFreeDelivery: boolean;
    requiresAdvanceCourierCharge: boolean;
    lowStockThreshold: number;
    leadTimeDays: number;
    commissionOverrideBp: number | null;
    imageUrl: string | null;
    createdAt: string | null;
    updatedAt: string | null;
    vendor: {
      vendorId: string;
      vendorCode: string;
      businessNameBn: string;
      businessNameEn: string;
      status: string;
      contactPhone: string;
      navigationTarget: ProductHistoryNavigationTarget;
    };
    category: {
      categoryId: string;
      nameBn: string;
      nameEn: string;
      slug: string;
      navigationTarget: ProductHistoryNavigationTarget;
    };
  };
  canViewFinancials: boolean;
  summary: ProductHistorySummaryDTO;
  financials: ProductHistoryFinancialsDTO | null;
  variants: ProductHistoryVariantDTO[];
  countsByCategory: Record<ProductHistoryCategory | 'all', number>;
  timeline: ProductHistoryTimelineEvent[];
  totalTimelineCount: number;
  generatedAt: string;
}

export interface ProductHistoryModalProps {
  productId: string;
  initialProductNameBn?: string;
  initialProductNameEn?: string;
  locale?: 'bn' | 'en';
  onClose: () => void;
  onNavigate: (target: ProductHistoryNavigationTarget) => void;
}

type ModalMainTab = 'timeline' | 'variants' | 'financials';

const CATEGORY_TABS: Array<{
  key: ProductHistoryCategory | 'all';
  labelBn: string;
  labelEn: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'all', labelBn: 'সব হিস্ট্রি', labelEn: 'All History', icon: History },
  { key: 'orders', labelBn: 'অর্ডার', labelEn: 'Orders', icon: ShoppingBag },
  { key: 'stock', labelBn: 'স্টক লেজার', labelEn: 'Stock Ledger', icon: Boxes },
  { key: 'consignment', labelBn: 'কনসাইনমেন্ট লট', labelEn: 'Consignment', icon: PackageCheck },
  { key: 'returns', labelBn: 'রিটার্ন ও ক্লেইম', labelEn: 'Returns & Claims', icon: RotateCcw },
  { key: 'pricing', labelBn: 'দাম ও ক্যাম্পেইন', labelEn: 'Pricing & Deals', icon: Tag },
  { key: 'reviews', labelBn: 'রিভিউ', labelEn: 'Reviews', icon: Star },
  { key: 'audit', labelBn: 'অডিট লগ', labelEn: 'Audit Trail', icon: FileText },
];

function formatDateTime(iso: string | null | undefined, locale: 'bn' | 'en'): string {
  if (!iso) return locale === 'bn' ? 'তারিখ নেই' : 'No date';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime()) || d.getTime() <= 0) {
    return locale === 'bn' ? 'তারিখ নেই' : 'No date';
  }
  try {
    return new Intl.DateTimeFormat(locale === 'bn' ? 'bn-BD' : 'en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Dhaka',
    }).format(d);
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

function formatCount(n: number, locale: 'bn' | 'en'): string {
  try {
    return new Intl.NumberFormat(locale === 'bn' ? 'bn-BD' : 'en-US').format(n);
  } catch {
    return String(n);
  }
}

function getToneClasses(tone: ProductHistoryTimelineEvent['tone']): {
  dot: string;
  text: string;
  border: string;
} {
  switch (tone) {
    case 'positive':
      return {
        dot: 'bg-emerald-600',
        text: 'text-emerald-700 dark:text-emerald-400',
        border: 'border-emerald-600/25',
      };
    case 'warning':
      return {
        dot: 'bg-amber-600',
        text: 'text-amber-700 dark:text-amber-400',
        border: 'border-amber-600/25',
      };
    case 'danger':
      return {
        dot: 'bg-red-600',
        text: 'text-red-700 dark:text-red-400',
        border: 'border-red-600/25',
      };
    case 'accent':
      return {
        dot: 'bg-accent',
        text: 'text-accent',
        border: 'border-accent/25',
      };
    default:
      return {
        dot: 'bg-muted',
        text: 'text-muted',
        border: 'border-border',
      };
  }
}

function getCategoryIcon(category: ProductHistoryCategory): React.ComponentType<{ className?: string }> {
  switch (category) {
    case 'orders':
      return ShoppingBag;
    case 'stock':
      return Boxes;
    case 'consignment':
      return PackageCheck;
    case 'returns':
      return RotateCcw;
    case 'pricing':
      return Tag;
    case 'reviews':
      return Star;
    case 'audit':
    default:
      return FileText;
  }
}

export function ProductHistoryModal({
  productId,
  initialProductNameBn,
  initialProductNameEn,
  locale = 'bn',
  onClose,
  onNavigate,
}: ProductHistoryModalProps) {
  const isBn = locale === 'bn';
  const [data, setData] = React.useState<ProductAdminHistoryDTO | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [refreshTick, setRefreshTick] = React.useState(0);

  const [mainTab, setMainTab] = React.useState<ModalMainTab>('timeline');
  const [activeCategory, setActiveCategory] = React.useState<ProductHistoryCategory | 'all'>('all');
  const [selectedVariantId, setSelectedVariantId] = React.useState<string>('all');
  const [searchQuery, setSearchQuery] = React.useState('');

  // ESC key closes modal
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  // Fetch complete product A-to-Z history once per product/refresh; filter locally for instant responsiveness
  React.useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    adminFetch(
      `/api/admin/product-history?productId=${encodeURIComponent(productId)}&limit=500`,
      {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
      }
    )
      .then(async (res) => {
        const json = (await res.json().catch(() => null)) as
          | { success?: boolean; history?: ProductAdminHistoryDTO; errorBn?: string; errorEn?: string }
          | null;
        if (!res.ok || !json?.success || !json.history) {
          const msg = isBn
            ? json?.errorBn || `ডেটা লোড ব্যর্থ হয়েছে (HTTP ${res.status})`
            : json?.errorEn || `Failed to load product history (HTTP ${res.status})`;
          throw new Error(msg);
        }
        setData(json.history);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(
          err instanceof Error
            ? err.message
            : isBn
              ? 'নেটওয়ার্ক ত্রুটি — আবার চেষ্টা করুন।'
              : 'Network error — please try again.'
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [productId, refreshTick, isBn]);

  const filteredTimeline = React.useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    return data.timeline.filter((ev) => {
      if (activeCategory !== 'all' && ev.category !== activeCategory) return false;
      if (selectedVariantId !== 'all' && ev.variantId !== selectedVariantId) return false;
      if (q) {
        const hay = [
          ev.titleBn,
          ev.titleEn,
          ev.subtitleBn,
          ev.subtitleEn,
          ev.referenceCode,
          ev.publicSku || '',
          ev.statusLabelBn,
          ev.statusLabelEn,
          ev.actorLabel || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, activeCategory, selectedVariantId, searchQuery]);

  const handleJump = React.useCallback(
    (target: ProductHistoryNavigationTarget) => {
      onClose();
      onNavigate(target);
    },
    [onClose, onNavigate]
  );

  const productTitle = data
    ? isBn
      ? data.product.nameBn
      : data.product.nameEn || data.product.nameBn
    : isBn
      ? initialProductNameBn || productId
      : initialProductNameEn || initialProductNameBn || productId;

  const statusMeta = React.useMemo(() => {
    const st = data?.product.status;
    if (st === 'active') return { bn: 'অ্যাক্টিভ', en: 'Active', dot: 'bg-emerald-600' };
    if (st === 'draft') return { bn: 'ড্রাফট', en: 'Draft', dot: 'bg-amber-600' };
    if (st === 'archived') return { bn: 'আর্কাইভড', en: 'Archived', dot: 'bg-muted' };
    return null;
  }, [data?.product.status]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4">
      <button
        type="button"
        aria-label={isBn ? 'হিস্ট্রি পপআপ বন্ধ করুন' : 'Close product history modal'}
        onClick={onClose}
        className="fixed inset-0 bg-black/60 backdrop-blur-xs cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="product-history-modal-title"
        className="relative z-10 flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl"
      >
        {/* STICKY TOP HEADER */}
        <div className="border-b border-border bg-bg/70 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              {data?.product.imageUrl ? (
                <img
                  src={data.product.imageUrl}
                  alt={productTitle}
                  className="h-12 w-12 shrink-0 rounded-xl border border-border object-cover bg-surface"
                />
              ) : (
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-accent">
                  <TrendingUp className="h-5 w-5" />
                </div>
              )}

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <h2
                    id="product-history-modal-title"
                    className="truncate text-base font-bold text-ink sm:text-lg"
                  >
                    {productTitle}
                  </h2>
                  {statusMeta && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
                      <span className={`h-2 w-2 rounded-full ${statusMeta.dot}`} />
                      {isBn ? statusMeta.bn : statusMeta.en}
                    </span>
                  )}
                </div>

                {/* Clickable Linkage Breadcrumb (Vendor & Category & Product ID) */}
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                  <span className="font-mono text-[11px]">{productId}</span>

                  {data && (
                    <>
                      <span aria-hidden="true" className="text-border">•</span>
                      <button
                        type="button"
                        onClick={() => handleJump(data.product.vendor.navigationTarget)}
                        className="inline-flex items-center gap-1 font-medium text-ink underline-offset-2 hover:text-accent hover:underline focus:outline-none focus:ring-2 focus:ring-accent/40 rounded"
                        title={isBn ? 'ভেন্ডর প্রোফাইল খুলুন' : 'Open Vendor Profile'}
                      >
                        <Store className="h-3.5 w-3.5 text-muted" />
                        <span>
                          {isBn
                            ? data.product.vendor.businessNameBn
                            : data.product.vendor.businessNameEn}
                        </span>
                        <span className="font-mono text-[11px] text-muted">
                          ({data.product.vendor.vendorCode})
                        </span>
                        <ArrowUpRight className="h-3 w-3 text-accent" />
                      </button>

                      <span aria-hidden="true" className="text-border">•</span>
                      <button
                        type="button"
                        onClick={() => handleJump(data.product.category.navigationTarget)}
                        className="inline-flex items-center gap-1 font-medium text-ink underline-offset-2 hover:text-accent hover:underline focus:outline-none focus:ring-2 focus:ring-accent/40 rounded"
                        title={isBn ? 'ক্যাটাগরি ম্যানেজারে যান' : 'Open Category Manager'}
                      >
                        <FolderOpen className="h-3.5 w-3.5 text-muted" />
                        <span>
                          {isBn ? data.product.category.nameBn : data.product.category.nameEn}
                        </span>
                        <ArrowUpRight className="h-3 w-3 text-accent" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setRefreshTick((t) => t + 1)}
                disabled={loading}
                className="inline-flex min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 items-center justify-center rounded-lg border border-border bg-surface text-muted hover:border-accent/40 hover:text-ink disabled:opacity-50"
                title={isBn ? 'রিফ্রেশ করুন' : 'Refresh'}
                aria-label={isBn ? 'রিফ্রেশ করুন' : 'Refresh'}
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() =>
                  handleJump({ kind: 'studio_edit_product', productId })
                }
                className="hidden sm:inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-semibold text-ink hover:border-accent/40 hover:text-accent"
              >
                <Pencil className="h-3.5 w-3.5" />
                {isBn ? 'প্রোডাক্ট এডিট' : 'Edit Product'}
              </button>

              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 items-center justify-center rounded-lg border border-border bg-surface text-muted hover:border-red-500/40 hover:text-red-600"
                aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* MAIN VIEW SWITCHER TABS */}
          <div className="mt-3.5 flex items-center gap-1 overflow-x-auto border-t border-border/70 pt-3">
            <button
              type="button"
              onClick={() => setMainTab('timeline')}
              className={`inline-flex min-h-11 sm:min-h-9 shrink-0 items-center gap-2 rounded-lg px-3.5 text-xs font-semibold transition-colors ${
                mainTab === 'timeline'
                  ? 'bg-accent text-white'
                  : 'text-muted hover:bg-surface hover:text-ink'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              <span>{isBn ? 'A-to-Z হিস্ট্রি টাইমলাইন' : 'A-to-Z Timeline'}</span>
              {data && (
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    mainTab === 'timeline' ? 'text-white/90' : 'text-muted'
                  }`}
                >
                  ({formatCount(data.totalTimelineCount, locale)})
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setMainTab('variants')}
              className={`inline-flex min-h-11 sm:min-h-9 shrink-0 items-center gap-2 rounded-lg px-3.5 text-xs font-semibold transition-colors ${
                mainTab === 'variants'
                  ? 'bg-accent text-white'
                  : 'text-muted hover:bg-surface hover:text-ink'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>{isBn ? 'ভ্যারিয়েন্ট ও স্টক' : 'Variants & Stock'}</span>
              {data && (
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    mainTab === 'variants' ? 'text-white/90' : 'text-muted'
                  }`}
                >
                  ({formatCount(data.variants.length, locale)})
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setMainTab('financials')}
              className={`inline-flex min-h-11 sm:min-h-9 shrink-0 items-center gap-2 rounded-lg px-3.5 text-xs font-semibold transition-colors ${
                mainTab === 'financials'
                  ? 'bg-accent text-white'
                  : 'text-muted hover:bg-surface hover:text-ink'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              <span>
                {data?.canViewFinancials
                  ? isBn
                    ? 'হিসাব-নিকাশ ও ফাইন্যান্স'
                    : 'Financials & Escrow'
                  : isBn
                    ? 'সেলস ও অপারেশন সামারি'
                    : 'Sales & Ops Summary'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleJump({ kind: 'studio_edit_product', productId })}
              className="sm:hidden inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-semibold text-ink"
            >
              <Pencil className="h-3.5 w-3.5" />
              {isBn ? 'এডিট' : 'Edit'}
            </button>
          </div>
        </div>

        {/* SCROLLABLE BODY */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          {loading && !data ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {[0, 1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className="h-24 animate-pulse rounded-xl border border-border bg-bg/70 p-4"
                  />
                ))}
              </div>
              <div className="space-y-2.5">
                {[0, 1, 2, 3, 4].map((idx) => (
                  <div
                    key={idx}
                    className="h-16 animate-pulse rounded-xl border border-border bg-bg/60"
                  />
                ))}
              </div>
            </div>
          ) : error && !data ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-red-500/30 bg-red-500/5 px-6 py-12 text-center">
              <AlertCircle className="h-8 w-8 text-red-600" />
              <p className="mt-3 text-sm font-semibold text-ink">{error}</p>
              <button
                type="button"
                onClick={() => setRefreshTick((t) => t + 1)}
                className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-lg bg-accent px-4 text-xs font-semibold text-white hover:opacity-90"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {isBn ? 'আবার চেষ্টা করুন' : 'Retry'}
              </button>
            </div>
          ) : data ? (
            <div className="space-y-5">
              {/* TOP 4-KPI EXECUTIVE STRIP */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {/* KPI 1: Sales & Orders */}
                <div className="rounded-xl border border-border bg-bg/60 p-3.5">
                  <div className="flex items-center justify-between text-[11px] font-medium text-muted">
                    <span>{isBn ? 'ডেলিভার্ড বিক্রি' : 'Delivered Sales'}</span>
                    <ShoppingBag className="h-3.5 w-3.5 text-muted" />
                  </div>
                  <p className="mt-1.5 font-mono text-lg font-bold tabular-nums text-ink">
                    {formatPoishaToBdt(data.summary.deliveredNetRevenuePoisha, locale)}
                  </p>
                  <p className="mt-1 text-[11px] text-muted tabular-nums">
                    {isBn
                      ? `${formatCount(data.summary.totalUnitsDelivered, locale)} পিস ডেলিভার্ড • মোট ${formatCount(data.summary.totalOrdersCount, locale)} অর্ডার`
                      : `${formatCount(data.summary.totalUnitsDelivered, locale)} pcs delivered • ${formatCount(data.summary.totalOrdersCount, locale)} orders`}
                  </p>
                </div>

                {/* KPI 2: Live Stock Position */}
                <div className="rounded-xl border border-border bg-bg/60 p-3.5">
                  <div className="flex items-center justify-between text-[11px] font-medium text-muted">
                    <span>{isBn ? 'বর্তমান স্টক' : 'Live Inventory'}</span>
                    <Box className="h-3.5 w-3.5 text-muted" />
                  </div>
                  <p className="mt-1.5 font-mono text-lg font-bold tabular-nums text-ink">
                    {formatCount(data.summary.totalStockAvailable, locale)}{' '}
                    <span className="text-xs font-medium text-muted">
                      {isBn ? 'এভেইলেবল' : 'avail'}
                    </span>
                  </p>
                  <p className="mt-1 text-[11px] text-muted tabular-nums">
                    {isBn
                      ? `হাতে ${formatCount(data.summary.totalStockOnHand, locale)} • রিজার্ভ ${formatCount(data.summary.totalStockReserved, locale)} • ট্রানজিট ${formatCount(data.summary.totalStockInTransit, locale)}`
                      : `On hand ${formatCount(data.summary.totalStockOnHand, locale)} • Res ${formatCount(data.summary.totalStockReserved, locale)} • Transit ${formatCount(data.summary.totalStockInTransit, locale)}`}
                  </p>
                </div>

                {/* KPI 3: Profit Margin (Super Admin) OR Velocity & Return Rate (Staff) */}
                {data.canViewFinancials && data.financials ? (
                  <div className="rounded-xl border border-border bg-bg/60 p-3.5">
                    <div className="flex items-center justify-between text-[11px] font-medium text-muted">
                      <span>{isBn ? 'নেট প্ল্যাটফর্ম মার্জিন' : 'Net Platform Margin'}</span>
                      <TrendingUp className="h-3.5 w-3.5 text-emerald-600" />
                    </div>
                    <p
                      className={`mt-1.5 font-mono text-lg font-bold tabular-nums ${
                        data.financials.deliveredNetPlatformMarginPoisha >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {formatPoishaToBdt(data.financials.deliveredNetPlatformMarginPoisha, locale)}
                    </p>
                    <p className="mt-1 text-[11px] text-muted tabular-nums">
                      {isBn
                        ? `গড় মার্জিন ${data.financials.averageMarginPercent}% • ভেন্ডর প্রাপ্য ${formatPoishaToBdt(data.financials.deliveredSupplierPayablePoisha, locale)}`
                        : `Avg ${data.financials.averageMarginPercent}% • Vendor payable ${formatPoishaToBdt(data.financials.deliveredSupplierPayablePoisha, locale)}`}
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl border border-border bg-bg/60 p-3.5">
                    <div className="flex items-center justify-between text-[11px] font-medium text-muted">
                      <span>{isBn ? 'বিক্রয়ের গতি ও রিটার্ন' : 'Velocity & Returns'}</span>
                      <Truck className="h-3.5 w-3.5 text-muted" />
                    </div>
                    <p className="mt-1.5 font-mono text-lg font-bold tabular-nums text-ink">
                      {formatCount(data.summary.soldLast30Days, locale)}{' '}
                      <span className="text-xs font-medium text-muted">
                        {isBn ? 'পিস (৩০ দিন)' : 'pcs (30d)'}
                      </span>
                    </p>
                    <p className="mt-1 text-[11px] text-muted tabular-nums">
                      {isBn
                        ? `রিটার্ন রেট ${data.summary.returnRatePercent}% • ৭ দিনে ${formatCount(data.summary.soldLast7Days, locale)} পিস`
                        : `Return rate ${data.summary.returnRatePercent}% • ${formatCount(data.summary.soldLast7Days, locale)} pcs (7d)`}
                    </p>
                  </div>
                )}

                {/* KPI 4: Stock Valuation (Super Admin) OR Reviews & Pending Queues */}
                {data.canViewFinancials && data.financials ? (
                  <div className="rounded-xl border border-border bg-bg/60 p-3.5">
                    <div className="flex items-center justify-between text-[11px] font-medium text-muted">
                      <span>{isBn ? 'স্টকের মূল্যায়ন (কস্ট)' : 'Stock Value (Cost)'}</span>
                      <Wallet className="h-3.5 w-3.5 text-muted" />
                    </div>
                    <p className="mt-1.5 font-mono text-lg font-bold tabular-nums text-ink">
                      {formatPoishaToBdt(data.financials.stockValuationAtCostPoisha, locale)}
                    </p>
                    <p className="mt-1 text-[11px] text-muted tabular-nums">
                      {isBn
                        ? `বিক্রয়মূল্য ${formatPoishaToBdt(data.financials.stockValuationAtSalePoisha, locale)} • রিটার্ন ${data.summary.returnRatePercent}%`
                        : `Retail ${formatPoishaToBdt(data.financials.stockValuationAtSalePoisha, locale)} • Return ${data.summary.returnRatePercent}%`}
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl border border-border bg-bg/60 p-3.5">
                    <div className="flex items-center justify-between text-[11px] font-medium text-muted">
                      <span>{isBn ? 'রিভিউ ও পেন্ডিং কিউ' : 'Reviews & Pending'}</span>
                      <Star className="h-3.5 w-3.5 text-amber-600" />
                    </div>
                    <p className="mt-1.5 font-mono text-lg font-bold tabular-nums text-ink">
                      {data.summary.ratingAvg > 0 ? `${data.summary.ratingAvg} / 5` : '—'}
                    </p>
                    <p className="mt-1 text-[11px] text-muted tabular-nums">
                      {isBn
                        ? `${formatCount(data.summary.reviewCount, locale)} রিভিউ • পেন্ডিং লট ${formatCount(data.summary.pendingConsignmentLotsCount, locale)}`
                        : `${formatCount(data.summary.reviewCount, locale)} reviews • ${formatCount(data.summary.pendingConsignmentLotsCount, locale)} pending lots`}
                    </p>
                  </div>
                )}
              </div>

              {/* TAB 1: A-TO-Z TIMELINE */}
              {mainTab === 'timeline' && (
                <div className="space-y-3.5">
                  {/* Category Filter Strip */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {CATEGORY_TABS.map((cat) => {
                      const Icon = cat.icon;
                      const count = data.countsByCategory[cat.key] ?? 0;
                      const isActive = activeCategory === cat.key;
                      return (
                        <button
                          key={cat.key}
                          type="button"
                          onClick={() => setActiveCategory(cat.key)}
                          className={`inline-flex min-h-10 sm:min-h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                            isActive
                              ? 'border-accent bg-accent/10 text-accent font-semibold'
                              : 'border-border bg-bg/40 text-muted hover:border-border hover:bg-bg hover:text-ink'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                          <span>{isBn ? cat.labelBn : cat.labelEn}</span>
                          <span className="font-mono text-[11px] tabular-nums opacity-80">
                            {formatCount(count, locale)}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Variant + Search Controls */}
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder={
                          isBn
                            ? 'অর্ডার নং, SKU, লট কোড, কাস্টমার বা অ্যাক্টর দিয়ে খুঁজুন...'
                            : 'Search order no, SKU, lot code, customer, or actor...'
                        }
                        className="min-h-11 sm:min-h-9 w-full rounded-lg border border-border bg-bg pl-9 pr-3 text-base sm:text-xs text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                      />
                    </div>

                    {data.variants.length > 1 && (
                      <select
                        value={selectedVariantId}
                        onChange={(e) => setSelectedVariantId(e.target.value)}
                        aria-label={isBn ? 'ভ্যারিয়েন্ট ফিল্টার' : 'Filter by variant'}
                        className="min-h-11 sm:min-h-9 rounded-lg border border-border bg-bg px-3 text-base sm:text-xs text-ink focus:border-accent focus:outline-none sm:w-64"
                      >
                        <option value="all">
                          {isBn
                            ? `সব ভ্যারিয়েন্ট (${data.variants.length})`
                            : `All Variants (${data.variants.length})`}
                        </option>
                        {data.variants.map((v) => (
                          <option key={v.variantId} value={v.variantId}>
                            {v.publicSku} — {isBn ? v.titleBn : v.titleEn || v.titleBn}
                          </option>
                        ))}
                      </select>
                    )}

                    {(activeCategory !== 'all' ||
                      selectedVariantId !== 'all' ||
                      searchQuery.trim() !== '') && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveCategory('all');
                          setSelectedVariantId('all');
                          setSearchQuery('');
                        }}
                        className="inline-flex min-h-11 sm:min-h-9 shrink-0 items-center justify-center rounded-lg border border-border px-3 text-xs font-medium text-muted hover:text-ink"
                      >
                        {isBn ? 'রিসেট' : 'Reset'}
                      </button>
                    )}
                  </div>

                  {/* Helper Tip */}
                  <p className="text-[11px] text-muted">
                    {isBn
                      ? 'যেকোনো হিস্ট্রি আইটেমে ক্লিক করলে সরাসরি সেই অর্ডার, লট, প্রপোজাল, রিভিউ বা ভেন্ডর পেজে নিয়ে যাবে।'
                      : 'Click any history item to jump directly to that exact order, lot, proposal, review, or vendor record.'}
                  </p>

                  {/* Timeline List */}
                  {filteredTimeline.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-border bg-bg/40 px-6 py-10 text-center">
                      <History className="mx-auto h-7 w-7 text-muted/70" />
                      <p className="mt-2.5 text-sm font-semibold text-ink">
                        {isBn
                          ? 'এই ফিল্টারে কোনো হিস্ট্রি রেকর্ড পাওয়া যায়নি'
                          : 'No history records match these filters'}
                      </p>
                      <p className="mt-1 text-xs text-muted">
                        {isBn
                          ? 'ফিল্টার পরিবর্তন করে অথবা "সব হিস্ট্রি" ট্যাবে গিয়ে দেখুন।'
                          : 'Try switching categories or clearing your search query.'}
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-bg/30">
                      {filteredTimeline.map((ev) => {
                        const CatIcon = getCategoryIcon(ev.category);
                        const tone = getToneClasses(ev.tone);
                        return (
                          <div
                            key={ev.id}
                            className="group flex flex-col gap-3 p-3.5 transition-colors hover:bg-surface sm:flex-row sm:items-center sm:justify-between"
                          >
                            {/* Clickable Primary Content Area */}
                            <button
                              type="button"
                              onClick={() => handleJump(ev.navigationTarget)}
                              className="flex min-w-0 flex-1 items-start gap-3 text-left focus:outline-none focus:ring-2 focus:ring-accent/40 rounded-lg"
                            >
                              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-muted group-hover:border-accent/40 group-hover:text-accent">
                                <CatIcon className="h-4 w-4" />
                              </div>

                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                  <span className="text-xs font-semibold text-ink group-hover:text-accent sm:text-sm">
                                    {isBn ? ev.titleBn : ev.titleEn}
                                  </span>
                                  <span
                                    className={`inline-flex items-center gap-1 text-[11px] font-semibold ${tone.text}`}
                                  >
                                    <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />
                                    {isBn ? ev.statusLabelBn : ev.statusLabelEn}
                                  </span>
                                </div>

                                <p className="mt-0.5 text-xs text-muted leading-relaxed">
                                  {isBn ? ev.subtitleBn : ev.subtitleEn}
                                </p>

                                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="h-3 w-3" />
                                    {formatDateTime(ev.timestamp, locale)}
                                  </span>
                                  {ev.referenceCode && (
                                    <span className="font-mono text-ink/80">
                                      {ev.referenceCode}
                                    </span>
                                  )}
                                  {ev.publicSku && (
                                    <span className="font-mono">SKU: {ev.publicSku}</span>
                                  )}
                                  {ev.actorLabel && (
                                    <span>
                                      {isBn ? 'অ্যাক্টর:' : 'By:'} {ev.actorLabel}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </button>

                            {/* Right Side: Numeric Metric + Direct Deep-Link Action Buttons */}
                            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-2.5 sm:justify-end sm:border-t-0 sm:pt-0">
                              <div className="flex items-center gap-4 text-right font-mono tabular-nums">
                                {(ev.quantityLabelBn || ev.quantityLabelEn) && (
                                  <div>
                                    <p
                                      className={`text-xs font-bold ${
                                        ev.quantityDelta && ev.quantityDelta > 0
                                          ? 'text-emerald-700 dark:text-emerald-400'
                                          : ev.quantityDelta && ev.quantityDelta < 0
                                            ? 'text-amber-700 dark:text-amber-400'
                                            : 'text-ink'
                                      }`}
                                    >
                                      {isBn ? ev.quantityLabelBn : ev.quantityLabelEn}
                                    </p>
                                  </div>
                                )}

                                {typeof ev.primaryAmountPoisha === 'number' && (
                                  <div>
                                    <p className="text-[10px] font-sans text-muted">
                                      {isBn ? ev.primaryAmountLabelBn : ev.primaryAmountLabelEn}
                                    </p>
                                    <p className="text-xs font-bold text-ink">
                                      {formatPoishaToBdt(ev.primaryAmountPoisha, locale)}
                                    </p>
                                  </div>
                                )}

                                {typeof ev.secondaryAmountPoisha === 'number' && (
                                  <div>
                                    <p className="text-[10px] font-sans text-muted">
                                      {isBn
                                        ? ev.secondaryAmountLabelBn
                                        : ev.secondaryAmountLabelEn}
                                    </p>
                                    <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                                      {formatPoishaToBdt(ev.secondaryAmountPoisha, locale)}
                                    </p>
                                  </div>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5">
                                {ev.proofUrl && (
                                  <a
                                    href={ev.proofUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex min-h-10 sm:min-h-8 items-center gap-1 rounded-lg border border-border bg-surface px-2.5 text-[11px] font-medium text-muted hover:border-accent/40 hover:text-ink"
                                    title={isBn ? 'প্রুফ / ছবি দেখুন' : 'View proof'}
                                  >
                                    <ExternalLink className="h-3 w-3" />
                                    <span>{isBn ? 'প্রুফ' : 'Proof'}</span>
                                  </a>
                                )}

                                {ev.secondaryNavigationTarget && (
                                  <button
                                    type="button"
                                    onClick={() => handleJump(ev.secondaryNavigationTarget!)}
                                    className="inline-flex min-h-10 sm:min-h-8 items-center gap-1 rounded-lg border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:border-accent/40 hover:text-accent"
                                  >
                                    <span>
                                      {isBn
                                        ? ev.secondaryNavigationLabelBn
                                        : ev.secondaryNavigationLabelEn}
                                    </span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => handleJump(ev.navigationTarget)}
                                  className="inline-flex min-h-10 sm:min-h-8 items-center gap-1 rounded-lg border border-accent/30 bg-accent/10 px-2.5 text-[11px] font-semibold text-accent hover:bg-accent hover:text-white transition-colors"
                                >
                                  <span>
                                    {isBn ? ev.navigationLabelBn : ev.navigationLabelEn}
                                  </span>
                                  <ArrowUpRight className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: VARIANTS & UNIT ECONOMICS */}
              {mainTab === 'variants' && (
                <div className="space-y-3">
                  <div className="overflow-x-auto rounded-xl border border-border">
                    <table className="w-full min-w-[760px] text-left text-xs">
                      <thead className="border-b border-border bg-bg/70 text-[11px] font-semibold text-muted">
                        <tr>
                          <th className="px-3.5 py-2.5">
                            {isBn ? 'ভ্যারিয়েন্ট ও SKU' : 'Variant & SKU'}
                          </th>
                          <th className="px-3 py-2.5 text-right">
                            {isBn ? 'বিক্রয়মূল্য' : 'Sale Price'}
                          </th>
                          {data.canViewFinancials && (
                            <th className="px-3 py-2.5 text-right">
                              {isBn ? 'ভেন্ডর প্রাপ্য / মার্জিন' : 'Payable / Margin'}
                            </th>
                          )}
                          <th className="px-3 py-2.5 text-right">
                            {isBn ? 'স্টক (এভেইল / হাতে / রিজার্ভ)' : 'Stock (Avail / Hand / Res)'}
                          </th>
                          <th className="px-3 py-2.5 text-right">
                            {isBn ? 'বিক্রি (ডেলি / রিটার্ন / ৩০দিন)' : 'Sales (Del / Ret / 30d)'}
                          </th>
                          <th className="px-3 py-2.5 text-right">
                            {isBn ? 'ডেলিভার্ড রেভিনিউ' : 'Delivered Revenue'}
                          </th>
                          <th className="px-3.5 py-2.5 text-right">
                            {isBn ? 'অ্যাকশন' : 'Actions'}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border bg-surface">
                        {data.variants.map((v) => (
                          <tr key={v.variantId} className="hover:bg-bg/40">
                            <td className="px-3.5 py-3">
                              <p className="font-semibold text-ink">
                                {isBn ? v.titleBn : v.titleEn || v.titleBn}
                              </p>
                              <p className="mt-0.5 font-mono text-[11px] text-muted">
                                {v.publicSku}
                                {data.canViewFinancials && v.internalVendorSku
                                  ? ` • Vendor: ${v.internalVendorSku}`
                                  : ''}
                                {` • ${v.weightGrams}g`}
                              </p>
                            </td>

                            <td className="px-3 py-3 text-right font-mono tabular-nums">
                              <p className="font-semibold text-ink">
                                {formatPoishaToBdt(v.salePricePoisha, locale)}
                              </p>
                              {v.compareAtPricePoisha ? (
                                <p className="text-[11px] text-muted line-through">
                                  {formatPoishaToBdt(v.compareAtPricePoisha, locale)}
                                </p>
                              ) : null}
                            </td>

                            {data.canViewFinancials && (
                              <td className="px-3 py-3 text-right font-mono tabular-nums">
                                <p className="text-ink">
                                  {formatPoishaToBdt(v.supplierPayablePoisha ?? 0, locale)}
                                </p>
                                <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                                  +{formatPoishaToBdt(v.platformMarginPoisha ?? 0, locale)}
                                </p>
                              </td>
                            )}

                            <td className="px-3 py-3 text-right font-mono tabular-nums">
                              <p
                                className={`font-bold ${
                                  v.stockAvailable <= 0
                                    ? 'text-red-700 dark:text-red-400'
                                    : v.isLowStock
                                      ? 'text-amber-700 dark:text-amber-400'
                                      : 'text-ink'
                                }`}
                              >
                                {formatCount(v.stockAvailable, locale)}
                              </p>
                              <p className="text-[11px] text-muted">
                                {formatCount(v.stockOnHand, locale)} /{' '}
                                {formatCount(v.stockReserved, locale)}
                                {v.stockDamaged > 0
                                  ? ` (${isBn ? 'ড্যামেজ' : 'dmg'} ${formatCount(v.stockDamaged, locale)})`
                                  : ''}
                              </p>
                            </td>

                            <td className="px-3 py-3 text-right font-mono tabular-nums">
                              <p className="text-ink">
                                {formatCount(v.unitsDelivered, locale)} /{' '}
                                <span
                                  className={
                                    v.unitsReturned > 0
                                      ? 'text-red-600 font-semibold'
                                      : 'text-muted'
                                  }
                                >
                                  {formatCount(v.unitsReturned, locale)}
                                </span>{' '}
                                / {formatCount(v.soldLast30Days, locale)}
                              </p>
                              <p className="text-[11px] text-muted">
                                {v.daysOfCover !== null
                                  ? isBn
                                    ? `কভার ~${formatCount(v.daysOfCover, locale)} দিন`
                                    : `Cover ~${formatCount(v.daysOfCover, locale)}d`
                                  : isBn
                                    ? 'স্থির চাহিদা নেই'
                                    : 'No recent velocity'}
                              </p>
                            </td>

                            <td className="px-3 py-3 text-right font-mono tabular-nums">
                              <p className="font-semibold text-ink">
                                {formatPoishaToBdt(v.deliveredRevenuePoisha, locale)}
                              </p>
                              {data.canViewFinancials &&
                                typeof v.deliveredNetMarginPoisha === 'number' && (
                                  <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                                    {isBn ? 'লাভ:' : 'Net:'}{' '}
                                    {formatPoishaToBdt(v.deliveredNetMarginPoisha, locale)}
                                  </p>
                                )}
                            </td>

                            <td className="px-3.5 py-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedVariantId(v.variantId);
                                    setActiveCategory('all');
                                    setMainTab('timeline');
                                  }}
                                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-bg px-2.5 text-[11px] font-medium text-ink hover:border-accent/40 hover:text-accent"
                                >
                                  <History className="h-3 w-3" />
                                  {isBn ? 'হিস্ট্রি' : 'History'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleJump({
                                      kind: 'studio_edit_product',
                                      productId: data.product.productId,
                                      variantId: v.variantId,
                                    })
                                  }
                                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-bg px-2.5 text-[11px] font-medium text-muted hover:border-accent/40 hover:text-ink"
                                >
                                  <Pencil className="h-3 w-3" />
                                  {isBn ? 'এডিট' : 'Edit'}
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* TAB 3: ACCOUNTING & FINANCIALS (or OPS SUMMARY FOR STAFF) */}
              {mainTab === 'financials' && (
                <div className="space-y-4">
                  {data.canViewFinancials && data.financials ? (
                    <>
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        {/* Box 1: Delivered Sales & Margin Waterfall */}
                        <div className="rounded-xl border border-border bg-bg/50 p-4">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-muted">
                            {isBn
                              ? 'ডেলিভার্ড বিক্রয় ও লাভের হিসাব'
                              : 'Delivered Sales & Margin Breakdown'}
                          </h3>
                          <dl className="mt-3 divide-y divide-border/70 text-xs">
                            <div className="flex items-center justify-between py-2">
                              <dt className="text-muted">
                                {isBn ? 'গ্রস ডেলিভার্ড বিক্রয়' : 'Gross Delivered Sales'}
                              </dt>
                              <dd className="font-mono font-semibold tabular-nums text-ink">
                                {formatPoishaToBdt(
                                  data.financials.deliveredGrossSalesPoisha,
                                  locale
                                )}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between py-2">
                              <dt className="text-muted">
                                {isBn ? 'ডিসকাউন্ট / প্রোমো ছাড়' : 'Promo / Discounts'}
                              </dt>
                              <dd className="font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                                -{formatPoishaToBdt(data.financials.deliveredDiscountPoisha, locale)}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between py-2">
                              <dt className="font-medium text-ink">
                                {isBn ? 'নেট ডেলিভার্ড বিক্রয়' : 'Net Delivered Sales'}
                              </dt>
                              <dd className="font-mono font-bold tabular-nums text-ink">
                                {formatPoishaToBdt(data.financials.deliveredNetSalesPoisha, locale)}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between py-2">
                              <dt className="text-muted">
                                {isBn
                                  ? 'ভেন্ডর সাপ্লায়ার খরচ + লাভ (মোট প্রাপ্য)'
                                  : 'Total Supplier Payable (Cost + Profit)'}
                              </dt>
                              <dd className="font-mono font-semibold tabular-nums text-ink">
                                {formatPoishaToBdt(
                                  data.financials.deliveredSupplierPayablePoisha,
                                  locale
                                )}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between py-2">
                              <dt className="font-semibold text-ink">
                                {isBn ? 'নেট প্ল্যাটফর্ম মার্জিন' : 'Net Platform Margin'}
                              </dt>
                              <dd className="font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                                {formatPoishaToBdt(
                                  data.financials.deliveredNetPlatformMarginPoisha,
                                  locale
                                )}{' '}
                                <span className="text-[11px] font-medium">
                                  ({data.financials.averageMarginPercent}%)
                                </span>
                              </dd>
                            </div>
                          </dl>
                        </div>

                        {/* Box 2: Inventory Valuation & Pipeline */}
                        <div className="rounded-xl border border-border bg-bg/50 p-4">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-muted">
                            {isBn
                              ? 'স্টক মূল্যায়ন ও ইন-ট্রানজিট পাইপলাইন'
                              : 'Inventory Valuation & In-Transit'}
                          </h3>
                          <dl className="mt-3 divide-y divide-border/70 text-xs">
                            <div className="flex items-center justify-between py-2">
                              <dt className="text-muted">
                                {isBn ? 'বর্তমান স্টক ভ্যালু (সাপ্লায়ার কস্ট)' : 'On-Hand Value (Cost)'}
                              </dt>
                              <dd className="font-mono font-semibold tabular-nums text-ink">
                                {formatPoishaToBdt(
                                  data.financials.stockValuationAtCostPoisha,
                                  locale
                                )}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between py-2">
                              <dt className="text-muted">
                                {isBn ? 'বর্তমান স্টক ভ্যালু (বিক্রয়মূল্য)' : 'On-Hand Value (Retail)'}
                              </dt>
                              <dd className="font-mono font-semibold tabular-nums text-ink">
                                {formatPoishaToBdt(
                                  data.financials.stockValuationAtSalePoisha,
                                  locale
                                )}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between py-2">
                              <dt className="text-muted">
                                {isBn ? 'স্টকে সম্ভাব্য গ্রস মার্জিন' : 'Potential Gross Margin in Stock'}
                              </dt>
                              <dd className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                                {formatPoishaToBdt(
                                  data.financials.potentialGrossMarginInStockPoisha,
                                  locale
                                )}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between py-2">
                              <dt className="text-muted">
                                {isBn ? 'ইন-ট্রানজিট অর্ডার রেভিনিউ' : 'In-Transit Order Revenue'}
                              </dt>
                              <dd className="font-mono font-semibold tabular-nums text-accent">
                                {formatPoishaToBdt(data.financials.inTransitRevenuePoisha, locale)}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between py-2">
                              <dt className="text-muted">
                                {isBn
                                  ? `মোট অনুমোদিত কনসাইনমেন্ট (${formatCount(data.financials.consignmentApprovedUnitsTotal, locale)} পিস)`
                                  : `Approved Consignment (${formatCount(data.financials.consignmentApprovedUnitsTotal, locale)} pcs)`}
                              </dt>
                              <dd className="font-mono font-semibold tabular-nums text-ink">
                                {formatPoishaToBdt(
                                  data.financials.consignmentApprovedCostPoisha,
                                  locale
                                )}
                              </dd>
                            </div>
                          </dl>
                        </div>

                        {/* Box 3: Returns & Loss Breakdown */}
                        <div className="rounded-xl border border-border bg-bg/50 p-4">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-muted">
                            {isBn
                              ? 'রিটার্ন, ড্যামেজ ও ক্লেইমের প্রভাব'
                              : 'Returns, Damage & Claims Impact'}
                          </h3>
                          <dl className="mt-3 divide-y divide-border/70 text-xs">
                            <div className="flex items-center justify-between py-2">
                              <dt className="text-muted">
                                {isBn ? 'কাস্টমার রিফান্ড' : 'Customer Refund'}
                              </dt>
                              <dd className="font-mono font-semibold tabular-nums text-ink">
                                {formatPoishaToBdt(data.financials.customerRefundPoisha, locale)}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between py-2">
                              <dt className="text-muted">
                                {isBn ? 'ভেন্ডর ডেবিট (ডিফেক্ট)' : 'Vendor Debit'}
                              </dt>
                              <dd className="font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                                {formatPoishaToBdt(data.financials.returnVendorDebitPoisha, locale)}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between py-2">
                              <dt className="text-muted">
                                {isBn ? 'প্ল্যাটফর্ম লস' : 'Platform Loss'}
                              </dt>
                              <dd className="font-mono font-semibold tabular-nums text-red-700 dark:text-red-400">
                                {formatPoishaToBdt(data.financials.returnPlatformLossPoisha, locale)}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between py-2">
                              <dt className="text-muted">
                                {isBn ? 'কুরিয়ার ক্লেইম' : 'Courier Claim'}
                              </dt>
                              <dd className="font-mono font-semibold tabular-nums text-accent">
                                {formatPoishaToBdt(data.financials.returnCourierClaimPoisha, locale)}
                              </dd>
                            </div>
                          </dl>
                        </div>

                        {/* Box 4: Linked Orders Vendor Escrow Snapshot */}
                        <div className="rounded-xl border border-border bg-bg/50 p-4">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-muted">
                            {isBn
                              ? 'সংশ্লিষ্ট অর্ডারের ভেন্ডর এসক্রো লেজার'
                              : 'Linked Orders Vendor Escrow Ledger'}
                          </h3>
                          <dl className="mt-3 divide-y divide-border/70 text-xs">
                            <div className="flex items-center justify-between py-2">
                              <dt className="text-muted">
                                {isBn ? 'পেন্ডিং এসক্রো' : 'Pending Escrow'}
                              </dt>
                              <dd className="font-mono font-semibold tabular-nums text-ink">
                                {formatPoishaToBdt(
                                  data.financials.linkedOrdersEscrowPendingPoisha,
                                  locale
                                )}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between py-2">
                              <dt className="text-muted">
                                {isBn ? 'লকড এসক্রো' : 'Locked Escrow'}
                              </dt>
                              <dd className="font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                                {formatPoishaToBdt(
                                  data.financials.linkedOrdersEscrowLockedPoisha,
                                  locale
                                )}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between py-2">
                              <dt className="text-muted">
                                {isBn ? 'ম্যাচিউরড / এভেইলেবল' : 'Matured / Available'}
                              </dt>
                              <dd className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                                {formatPoishaToBdt(
                                  data.financials.linkedOrdersEscrowAvailablePoisha,
                                  locale
                                )}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between py-2">
                              <dt className="text-muted">
                                {isBn ? 'রিভার্সড / ডেবিট' : 'Reversed / Debited'}
                              </dt>
                              <dd className="font-mono font-semibold tabular-nums text-red-700 dark:text-red-400">
                                {formatPoishaToBdt(
                                  data.financials.linkedOrdersEscrowReversedPoisha,
                                  locale
                                )}
                              </dd>
                            </div>
                          </dl>
                          {data.financials.hasMultiProductEscrowOrders && (
                            <p className="mt-2 text-[11px] text-muted">
                              {isBn
                                ? '* কিছু অর্ডারে একাধিক প্রোডাক্ট থাকায় এসক্রো এন্ট্রি পুরো অর্ডার ভিত্তিক দেখানো হয়েছে।'
                                : '* Some orders include multiple products; escrow figures reflect full order-level entries.'}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Deep-link Action Strip for Financials */}
                      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3.5">
                        <button
                          type="button"
                          onClick={() => handleJump({ kind: 'finance', view: 'pnl' })}
                          className="inline-flex min-h-11 sm:min-h-9 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-semibold text-white hover:opacity-90"
                        >
                          <BarChart3 className="h-3.5 w-3.5" />
                          {isBn ? 'ফাইন্যান্স ও লাভ-ক্ষতি (P&L)' : 'Open Finance & P&L'}
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            handleJump({
                              kind: 'vendor_payouts',
                              status: 'requested',
                              vendorId: data.product.vendor.vendorId,
                              subTab: 'ledger',
                            })
                          }
                          className="inline-flex min-h-11 sm:min-h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 text-xs font-semibold text-ink hover:border-accent/40 hover:text-accent"
                        >
                          <Wallet className="h-3.5 w-3.5" />
                          {isBn ? 'ভেন্ডর পেআউট ও লেজার' : 'Vendor Payouts & Ledger'}
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleJump(data.product.vendor.navigationTarget)}
                          className="inline-flex min-h-11 sm:min-h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 text-xs font-semibold text-ink hover:border-accent/40 hover:text-accent"
                        >
                          <Store className="h-3.5 w-3.5" />
                          {isBn ? 'ভেন্ডর ৩৬০° প্রোফাইল' : 'Vendor 360 Profile'}
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </>
                  ) : (
                    /* Staff-Safe Operational Summary (Zero Cost/Margin Exposure) */
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div className="rounded-xl border border-border bg-bg/50 p-4">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-muted">
                            {isBn ? 'অর্ডার ও ডেলিভারি সামারি' : 'Orders & Delivery Summary'}
                          </h3>
                          <dl className="mt-3 divide-y divide-border/70 text-xs">
                            <div className="flex items-center justify-between py-2">
                              <dt className="text-muted">
                                {isBn ? 'মোট অর্ডার' : 'Total Orders'}
                              </dt>
                              <dd className="font-mono font-semibold tabular-nums text-ink">
                                {formatCount(data.summary.totalOrdersCount, locale)}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between py-2">
                              <dt className="text-muted">
                                {isBn ? 'ডেলিভার্ড অর্ডার' : 'Delivered Orders'}
                              </dt>
                              <dd className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                                {formatCount(data.summary.deliveredOrdersCount, locale)}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between py-2">
                              <dt className="text-muted">
                                {isBn ? 'ইন-ট্রানজিট অর্ডার' : 'In-Transit Orders'}
                              </dt>
                              <dd className="font-mono font-semibold tabular-nums text-accent">
                                {formatCount(data.summary.inTransitOrdersCount, locale)}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between py-2">
                              <dt className="text-muted">
                                {isBn ? 'রিটার্ন / ক্যান্সেল্ড' : 'Returned / Cancelled'}
                              </dt>
                              <dd className="font-mono font-semibold tabular-nums text-red-700 dark:text-red-400">
                                {formatCount(data.summary.returnedOrdersCount, locale)} /{' '}
                                {formatCount(data.summary.cancelledOrdersCount, locale)}
                              </dd>
                            </div>
                          </dl>
                        </div>

                        <div className="rounded-xl border border-border bg-bg/50 p-4">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-muted">
                            {isBn ? 'কিউ ও রিভিউ স্ট্যাটাস' : 'Queues & Reviews Status'}
                          </h3>
                          <dl className="mt-3 divide-y divide-border/70 text-xs">
                            <div className="flex items-center justify-between py-2">
                              <dt className="text-muted">
                                {isBn ? 'পেন্ডিং কনসাইনমেন্ট লট' : 'Pending Consignment Lots'}
                              </dt>
                              <dd className="font-mono font-semibold tabular-nums text-ink">
                                {formatCount(data.summary.pendingConsignmentLotsCount, locale)}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between py-2">
                              <dt className="text-muted">
                                {isBn ? 'পেন্ডিং প্রাইস প্রপোজাল' : 'Pending Price Proposals'}
                              </dt>
                              <dd className="font-mono font-semibold tabular-nums text-ink">
                                {formatCount(data.summary.pendingPriceProposalsCount, locale)}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between py-2">
                              <dt className="text-muted">
                                {isBn ? 'গড় রেটিং ও রিভিউ' : 'Avg Rating & Reviews'}
                              </dt>
                              <dd className="font-mono font-semibold tabular-nums text-ink">
                                {data.summary.ratingAvg > 0
                                  ? `${data.summary.ratingAvg}/5 (${formatCount(data.summary.reviewCount, locale)})`
                                  : '—'}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between py-2">
                              <dt className="text-muted">
                                {isBn ? 'লো-স্টক / আউট-অফ-স্টক ভ্যারিয়েন্ট' : 'Low / Out of Stock Variants'}
                              </dt>
                              <dd className="font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                                {formatCount(data.summary.lowStockVariantsCount, locale)} /{' '}
                                {formatCount(data.summary.outOfStockVariantsCount, locale)}
                              </dd>
                            </div>
                          </dl>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3.5">
                        <button
                          type="button"
                          onClick={() =>
                            handleJump({ kind: 'studio_reviews', productId: data.product.productId })
                          }
                          className="inline-flex min-h-11 sm:min-h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 text-xs font-semibold text-ink hover:border-accent/40 hover:text-accent"
                        >
                          <Star className="h-3.5 w-3.5" />
                          {isBn ? 'রিভিউ মডারেশন' : 'Review Moderation'}
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleJump(data.product.vendor.navigationTarget)}
                          className="inline-flex min-h-11 sm:min-h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 text-xs font-semibold text-ink hover:border-accent/40 hover:text-accent"
                        >
                          <Store className="h-3.5 w-3.5" />
                          {isBn ? 'ভেন্ডর প্রোফাইল' : 'Vendor Profile'}
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : null}
        </div>

        {/* COMPACT FOOTER */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-bg/60 px-4 py-2.5 text-[11px] text-muted sm:px-6">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            <span>
              {data
                ? isBn
                  ? `সর্বশেষ আপডেট: ${formatDateTime(data.generatedAt, locale)}`
                  : `Updated: ${formatDateTime(data.generatedAt, locale)}`
                : isBn
                  ? 'লোড হচ্ছে...'
                  : 'Loading...'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-9 items-center rounded-lg border border-border bg-surface px-3 text-xs font-semibold text-ink hover:border-accent/40"
          >
            {isBn ? 'বন্ধ করুন' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
}
