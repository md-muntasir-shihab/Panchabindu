// src/lib/admin/product-history-service.ts
// Server-Side Product 360 A-to-Z History, Financials, and Deep-Link Aggregator
// Enforces strict role isolation: cost, margin, payable, and internalVendorSku
// are strictly stripped for non-super_admin actors.

import type { Poisha } from '../../types/domain';
import {
  canAccessAdminWorkspace,
  hasModulePermission,
  type ActorSecurityContext,
} from '../../types/permissions';
import { readErpState } from '../db/repository';
import { readPhase3Store } from '../inventory/phase3-inventory-order-engine';
import { readAdminStore } from './admin-store';
import { readPhase4BStore } from './phase4b-service';
import { readPhase7Store } from './phase7-service';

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

export interface ProductHistoryTimelineEvent {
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
  primaryAmountPoisha?: Poisha | null;
  primaryAmountLabelBn?: string | null;
  primaryAmountLabelEn?: string | null;
  secondaryAmountPoisha?: Poisha | null;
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

export interface ProductHistoryVariantDTO {
  variantId: string;
  publicSku: string;
  internalVendorSku?: string;
  titleBn: string;
  titleEn: string;
  attributes: Record<string, string>;
  imageUrl: string | null;
  weightGrams: number;
  salePricePoisha: Poisha;
  compareAtPricePoisha: Poisha | null;
  supplierCostPoisha?: Poisha;
  supplierProfitPoisha?: Poisha;
  supplierPayablePoisha?: Poisha;
  platformMarginPoisha?: Poisha;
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
  deliveredRevenuePoisha: Poisha;
  deliveredSupplierPayablePoisha?: Poisha;
  deliveredNetMarginPoisha?: Poisha;
  stockValueCostPoisha?: Poisha;
  stockValueSalePoisha?: Poisha;
}

export interface ProductHistorySummaryDTO {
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
  grossOrderRevenuePoisha: Poisha;
  deliveredGrossRevenuePoisha: Poisha;
  deliveredDiscountPoisha: Poisha;
  deliveredNetRevenuePoisha: Poisha;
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

export interface ProductHistoryFinancialsDTO {
  deliveredGrossSalesPoisha: Poisha;
  deliveredDiscountPoisha: Poisha;
  deliveredNetSalesPoisha: Poisha;
  deliveredSupplierCostPoisha: Poisha;
  deliveredSupplierProfitPoisha: Poisha;
  deliveredSupplierPayablePoisha: Poisha;
  deliveredGrossPlatformMarginPoisha: Poisha;
  deliveredNetPlatformMarginPoisha: Poisha;
  averageMarginPercent: number;
  inTransitRevenuePoisha: Poisha;
  inTransitSupplierPayablePoisha: Poisha;
  inTransitEstimatedMarginPoisha: Poisha;
  returnVendorDebitPoisha: Poisha;
  returnPlatformLossPoisha: Poisha;
  returnCourierClaimPoisha: Poisha;
  customerRefundPoisha: Poisha;
  stockValuationAtCostPoisha: Poisha;
  stockValuationAtSalePoisha: Poisha;
  potentialGrossMarginInStockPoisha: Poisha;
  consignmentApprovedUnitsTotal: number;
  consignmentApprovedCostPoisha: Poisha;
  linkedOrdersEscrowPendingPoisha: Poisha;
  linkedOrdersEscrowLockedPoisha: Poisha;
  linkedOrdersEscrowAvailablePoisha: Poisha;
  linkedOrdersEscrowPaidPoisha: Poisha;
  linkedOrdersEscrowReversedPoisha: Poisha;
  linkedOrdersCountInEscrow: number;
  hasMultiProductEscrowOrders: boolean;
}

export interface ProductAdminHistoryDTO {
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

export interface GetProductAdminHistoryOptions {
  productId: string;
  category?: ProductHistoryCategory | 'all';
  variantId?: string;
  q?: string;
  limit?: number;
}

export type GetProductAdminHistoryResult =
  | { ok: true; data: ProductAdminHistoryDTO }
  | { ok: false; status: 400 | 403 | 404; errorBn: string; errorEn: string };

const SENSITIVE_AUDIT_KEYS = new Set([
  'supplierCostPoisha',
  'supplierProfitPoisha',
  'supplierPayablePoisha',
  'platformMarginPoisha',
  'netPlatformMarginPoisha',
  'internalVendorSku',
  'unitSupplierCostPoisha',
  'proposedSupplierCostPoisha',
  'currentSupplierCostPoisha',
  'vendorDebitPoisha',
  'platformLossPoisha',
]);

function safeProofUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function parseTimestampMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function formatOrderStatusLabels(status: string): { bn: string; en: string; tone: ProductHistoryTimelineEvent['tone'] } {
  switch (status) {
    case 'delivered':
    case 'completed':
      return { bn: 'ডেলিভার্ড', en: 'Delivered', tone: 'positive' };
    case 'shipped':
    case 'in_transit':
    case 'out_for_delivery':
    case 'handed_over':
      return { bn: 'শিপড / ইন-ট্রানজিট', en: 'In Transit', tone: 'accent' };
    case 'confirmed':
    case 'packed':
    case 'processing':
    case 'ready_to_ship':
      return { bn: 'কনফার্মড / প্যাকিং', en: 'Confirmed / Packing', tone: 'neutral' };
    case 'pending_confirmation':
    case 'pending':
    case 'pending_payment':
    case 'awaiting_advance':
      return { bn: 'পেন্ডিং', en: 'Pending', tone: 'warning' };
    case 'returned':
    case 'partially_returned':
    case 'return_in_transit':
    case 'damaged':
      return { bn: 'রিটার্ন / ড্যামেজ', en: 'Returned / Damaged', tone: 'danger' };
    case 'cancelled':
      return { bn: 'ক্যান্সেল্ড', en: 'Cancelled', tone: 'danger' };
    default:
      return { bn: status, en: status, tone: 'neutral' };
  }
}

function formatStockEventLabels(eventType: string): {
  titleBn: string;
  titleEn: string;
  statusBn: string;
  statusEn: string;
  tone: ProductHistoryTimelineEvent['tone'];
} {
  switch (eventType) {
    case 'CONSIGNMENT_QC_IN':
    case 'STOCK_IN':
    case 'RECEIPT':
      return {
        titleBn: 'কনসাইনমেন্ট স্টক ইন (QC গ্রহণ)',
        titleEn: 'Consignment Stock In (QC Accepted)',
        statusBn: 'স্টক যুক্ত',
        statusEn: 'Stock In',
        tone: 'positive',
      };
    case 'ORDER_RESERVED':
      return {
        titleBn: 'অর্ডারের জন্য স্টক রিজার্ভ',
        titleEn: 'Stock Reserved for Order',
        statusBn: 'রিজার্ভড',
        statusEn: 'Reserved',
        tone: 'accent',
      };
    case 'RESERVATION_RELEASED':
    case 'ORDER_CANCELLED_RELEASE':
      return {
        titleBn: 'রিজার্ভেশন রিলিজ (অর্ডার বাতিল/মেয়াদোত্তীর্ণ)',
        titleEn: 'Reservation Released',
        statusBn: 'রিলিজড',
        statusEn: 'Released',
        tone: 'warning',
      };
    case 'SHIPPED_TO_COURIER':
    case 'ORDER_SHIPPED':
      return {
        titleBn: 'কুরিয়ারে হ্যান্ডওভার (ইন-ট্রানজিট)',
        titleEn: 'Handed Over to Courier',
        statusBn: 'ইন-ট্রানজিট',
        statusEn: 'In Transit',
        tone: 'accent',
      };
    case 'DELIVERED_FINALIZED':
    case 'ORDER_DELIVERED':
      return {
        titleBn: 'ডেলিভারি সম্পন্ন (ইন-ট্রানজিট নিষ্পত্তি)',
        titleEn: 'Delivery Finalized',
        statusBn: 'ডেলিভার্ড',
        statusEn: 'Delivered',
        tone: 'positive',
      };
    case 'RETURN_RESTOCKED':
      return {
        titleBn: 'রিটার্ন QC পাস ও রিস্টক',
        titleEn: 'Return QC Passed & Restocked',
        statusBn: 'রিস্টকড',
        statusEn: 'Restocked',
        tone: 'positive',
      };
    case 'RETURN_DAMAGED_QUARANTINE':
    case 'DAMAGE_WRITEOFF':
      return {
        titleBn: 'ড্যামেজ কোয়ারেন্টাইন / লস',
        titleEn: 'Damaged / Quarantined',
        statusBn: 'ড্যামেজড',
        statusEn: 'Damaged',
        tone: 'danger',
      };
    case 'MANUAL_ADJUSTMENT':
    default:
      return {
        titleBn: `স্টক অ্যাডজাস্টমেন্ট (${eventType})`,
        titleEn: `Stock Adjustment (${eventType})`,
        statusBn: 'অ্যাডজাস্টেড',
        statusEn: 'Adjusted',
        tone: 'neutral',
      };
  }
}

function formatFaultLabels(faultType: string): { bn: string; en: string } {
  switch (faultType) {
    case 'vendor_defect':
      return { bn: 'ভেন্ডর ডিফেক্ট', en: 'Vendor Defect' };
    case 'courier_damage':
      return { bn: 'কুরিয়ার ড্যামেজ', en: 'Courier Damage' };
    case 'customer_rejection':
      return { bn: 'কাস্টমার রিজেকশন', en: 'Customer Rejection' };
    case 'platform_error':
      return { bn: 'প্ল্যাটফর্ম ত্রুটি', en: 'Platform Error' };
    default:
      return { bn: faultType, en: faultType };
  }
}

function isDeliveredStatus(status: string): boolean {
  return status === 'delivered' || status === 'completed';
}

function isCancelledStatus(status: string): boolean {
  return status === 'cancelled';
}

function isReturnedStatus(status: string): boolean {
  return (
    status === 'returned' ||
    status === 'partially_returned' ||
    status === 'return_in_transit' ||
    status === 'damaged'
  );
}

function isInTransitStatus(status: string): boolean {
  return (
    status === 'shipped' ||
    status === 'in_transit' ||
    status === 'out_for_delivery' ||
    status === 'handed_over'
  );
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export interface ProductHistoryStoreOverrides {
  erp?: ReturnType<typeof readErpState>;
  p3?: ReturnType<typeof readPhase3Store>;
  p4b?: ReturnType<typeof readPhase4BStore>;
  p7?: ReturnType<typeof readPhase7Store>;
  adminStore?: ReturnType<typeof readAdminStore>;
}

export function getProductAdminHistory(
  actor: ActorSecurityContext | null,
  options: GetProductAdminHistoryOptions,
  storesOverride?: ProductHistoryStoreOverrides
): GetProductAdminHistoryResult {
  if (!actor || actor.roleSlug === 'vendor' || !canAccessAdminWorkspace(actor)) {
    return {
      ok: false,
      status: 403,
      errorBn: 'প্রোডাক্ট হিস্ট্রি দেখার অনুমতি আপনার অ্যাকাউন্টে নেই।',
      errorEn: 'You do not have permission to view product history.',
    };
  }

  if (actor.roleSlug !== 'super_admin' && !hasModulePermission(actor, 'catalog', 'read')) {
    return {
      ok: false,
      status: 403,
      errorBn: 'ক্যাটালগ ও প্রোডাক্ট হিস্ট্রি দেখার অনুমতি নেই (catalog:read প্রয়োজন)।',
      errorEn: 'Missing catalog:read permission to inspect product history.',
    };
  }

  const productId = (options.productId || '').trim();
  if (!productId || productId.length > 120) {
    return {
      ok: false,
      status: 400,
      errorBn: 'সঠিক productId প্রদান করা হয়নি।',
      errorEn: 'A valid productId query parameter is required.',
    };
  }

  const erp = storesOverride?.erp ?? readErpState();
  const product = erp.products.find((p) => p.productId === productId);
  if (!product) {
    return {
      ok: false,
      status: 404,
      errorBn: `প্রোডাক্ট পাওয়া যায়নি (${productId})।`,
      errorEn: `Product not found (${productId}).`,
    };
  }

  const p3 = storesOverride?.p3 ?? readPhase3Store();
  const p4b = storesOverride?.p4b ?? readPhase4BStore();
  const p7 = storesOverride?.p7 ?? readPhase7Store();
  const adminStore = storesOverride?.adminStore ?? readAdminStore();

  const canViewFinancials = actor.roleSlug === 'super_admin';
  const nowMs = Date.now();
  const ms7d = 7 * 24 * 60 * 60 * 1000;
  const ms30d = 30 * 24 * 60 * 60 * 1000;

  const variantIds = new Set(product.variants.map((v) => v.variantId));
  const publicSkus = new Set(product.variants.map((v) => v.publicSku.toUpperCase()));

  const vendorRec = p4b.vendors.find((v) => v.vendorId === product.vendorId);
  const categoryRec = erp.categories.find((c) => c.id === product.categoryId);

  const ordersById = new Map(erp.orders.map((o) => [o.id, o]));

  // Match all order lines for this product
  const productOrderLines = erp.orderLines.filter(
    (line) => line.productId === product.productId || variantIds.has(line.variantId)
  );

  // Map orderNo -> count of total distinct products in that order (for escrow clarity)
  const orderProductCountByOrderNo = new Map<string, Set<string>>();
  for (const line of erp.orderLines) {
    const ord = ordersById.get(line.orderId);
    if (!ord) continue;
    let set = orderProductCountByOrderNo.get(ord.orderNo);
    if (!set) {
      set = new Set();
      orderProductCountByOrderNo.set(ord.orderNo, set);
    }
    set.add(line.productId);
  }

  // Per-variant accumulators
  const variantStats = new Map<
    string,
    {
      unitsOrdered: number;
      unitsDelivered: number;
      unitsReturned: number;
      soldLast7Days: number;
      soldLast30Days: number;
      deliveredRevenuePoisha: number;
      deliveredSupplierPayablePoisha: number;
      deliveredNetMarginPoisha: number;
    }
  >();

  for (const v of product.variants) {
    variantStats.set(v.variantId, {
      unitsOrdered: 0,
      unitsDelivered: 0,
      unitsReturned: 0,
      soldLast7Days: 0,
      soldLast30Days: 0,
      deliveredRevenuePoisha: 0,
      deliveredSupplierPayablePoisha: 0,
      deliveredNetMarginPoisha: 0,
    });
  }

  const matchedOrderNos = new Set<string>();
  const deliveredOrderNos = new Set<string>();
  const inTransitOrderNos = new Set<string>();
  const cancelledOrderNos = new Set<string>();
  const returnedOrderNos = new Set<string>();

  let totalUnitsOrdered = 0;
  let totalUnitsDelivered = 0;
  let totalUnitsInTransit = 0;
  let totalUnitsCancelled = 0;
  let totalUnitsReturned = 0;
  let soldLast7Days = 0;
  let soldLast30Days = 0;
  let grossOrderRevenuePoisha = 0;
  let deliveredGrossRevenuePoisha = 0;
  let deliveredDiscountPoisha = 0;
  let deliveredNetRevenuePoisha = 0;
  let deliveredSupplierCostPoisha = 0;
  let deliveredSupplierProfitPoisha = 0;
  let deliveredSupplierPayablePoisha = 0;
  let deliveredGrossPlatformMarginPoisha = 0;
  let deliveredNetPlatformMarginPoisha = 0;
  let inTransitRevenuePoisha = 0;
  let inTransitSupplierPayablePoisha = 0;
  let inTransitEstimatedMarginPoisha = 0;
  let lastOrderAt: string | null = null;

  const timeline: ProductHistoryTimelineEvent[] = [];

  // 1. ORDERS TIMELINE & SALES MATH
  for (let idx = 0; idx < productOrderLines.length; idx++) {
    const line = productOrderLines[idx];
    const order = ordersById.get(line.orderId);
    const orderNo = order?.orderNo || line.orderId;
    const effectiveStatus = line.itemStatus || order?.status || 'pending_confirmation';
    const orderCreatedAt = order?.createdAt || line.deliveredAt || '';
    const orderMs = parseTimestampMs(orderCreatedAt);
    if (orderCreatedAt && (!lastOrderAt || orderMs > parseTimestampMs(lastOrderAt))) {
      lastOrderAt = orderCreatedAt;
    }

    matchedOrderNos.add(orderNo);
    const vStat = variantStats.get(line.variantId);
    const qty = Math.max(0, Math.round(line.quantity || 0));
    const returnedQty = Math.max(0, Math.round(line.returnedQty || 0));
    const lineSubtotal = Math.round(line.lineSubtotalPoisha || 0);
    const lineDiscount = Math.round(line.lineDiscountPoisha || 0);
    const lineNetRevenue = lineSubtotal - lineDiscount;
    const lineCost = Math.round((line.snapSupplierCostPoisha || 0) * qty);
    const lineSupplierProfit = Math.round((line.snapSupplierProfitPoisha || 0) * qty);
    const lineSupplierPayable = Math.round((line.snapSupplierPayablePoisha || 0) * qty);
    const lineGrossMargin = Math.round((line.snapPlatformMarginPoisha || 0) * qty);
    const lineNetMargin = Math.round(
      Number.isFinite(line.lineNetPlatformMarginPoisha)
        ? line.lineNetPlatformMarginPoisha
        : lineGrossMargin - lineDiscount
    );

    if (isCancelledStatus(effectiveStatus)) {
      cancelledOrderNos.add(orderNo);
      totalUnitsCancelled += qty;
    } else {
      totalUnitsOrdered += qty;
      grossOrderRevenuePoisha += lineSubtotal;
      if (vStat) vStat.unitsOrdered += qty;

      if (orderMs > 0) {
        const ageMs = nowMs - orderMs;
        if (ageMs <= ms7d) {
          soldLast7Days += qty;
          if (vStat) vStat.soldLast7Days += qty;
        }
        if (ageMs <= ms30d) {
          soldLast30Days += qty;
          if (vStat) vStat.soldLast30Days += qty;
        }
      }

      if (isDeliveredStatus(effectiveStatus)) {
        deliveredOrderNos.add(orderNo);
        const netDeliveredQty = Math.max(0, qty - returnedQty);
        totalUnitsDelivered += netDeliveredQty;
        deliveredGrossRevenuePoisha += lineSubtotal;
        deliveredDiscountPoisha += lineDiscount;
        deliveredNetRevenuePoisha += lineNetRevenue;
        deliveredSupplierCostPoisha += lineCost;
        deliveredSupplierProfitPoisha += lineSupplierProfit;
        deliveredSupplierPayablePoisha += lineSupplierPayable;
        deliveredGrossPlatformMarginPoisha += lineGrossMargin;
        deliveredNetPlatformMarginPoisha += lineNetMargin;
        if (vStat) {
          vStat.unitsDelivered += netDeliveredQty;
          vStat.deliveredRevenuePoisha += lineNetRevenue;
          vStat.deliveredSupplierPayablePoisha += lineSupplierPayable;
          vStat.deliveredNetMarginPoisha += lineNetMargin;
        }
      } else if (isInTransitStatus(effectiveStatus)) {
        inTransitOrderNos.add(orderNo);
        totalUnitsInTransit += qty;
        inTransitRevenuePoisha += lineNetRevenue;
        inTransitSupplierPayablePoisha += lineSupplierPayable;
        inTransitEstimatedMarginPoisha += lineNetMargin;
      }

      if (isReturnedStatus(effectiveStatus) || returnedQty > 0) {
        returnedOrderNos.add(orderNo);
        const effRet = returnedQty > 0 ? returnedQty : qty;
        totalUnitsReturned += effRet;
        if (vStat) vStat.unitsReturned += effRet;
      }
    }

    const stLabel = formatOrderStatusLabels(effectiveStatus);
    const customerSummary = order
      ? `${order.customerName} (${order.districtNameBn})`
      : 'অর্ডার রেকর্ড';
    const customerSummaryEn = order
      ? `${order.customerName} (${order.districtNameEn || order.districtNameBn})`
      : 'Order record';

    timeline.push({
      id: `ord-${orderNo}-${line.variantId}-${idx}`,
      category: 'orders',
      eventCode: `ORDER_${effectiveStatus.toUpperCase()}`,
      timestamp: orderCreatedAt || new Date(0).toISOString(),
      titleBn: `অর্ডার ${orderNo} — ${line.variantTitleBn || line.publicSku}`,
      titleEn: `Order ${orderNo} — ${line.variantTitleEn || line.variantTitleBn || line.publicSku}`,
      subtitleBn: `${customerSummary} • ${qty} পিস • ${order?.paymentMethod ? order.paymentMethod.toUpperCase() : 'COD'}${order?.courierProvider ? ` • ${order.courierProvider}` : ''}`,
      subtitleEn: `${customerSummaryEn} • ${qty} pcs • ${order?.paymentMethod ? order.paymentMethod.toUpperCase() : 'COD'}${order?.courierProvider ? ` • ${order.courierProvider}` : ''}`,
      statusLabelBn: stLabel.bn,
      statusLabelEn: stLabel.en,
      tone: stLabel.tone,
      referenceCode: orderNo,
      variantId: line.variantId,
      publicSku: line.publicSku,
      quantityDelta: isCancelledStatus(effectiveStatus) ? 0 : -qty,
      quantityLabelBn: `${qty} পিস`,
      quantityLabelEn: `${qty} pcs`,
      primaryAmountPoisha: lineNetRevenue,
      primaryAmountLabelBn: 'নেট বিক্রয়',
      primaryAmountLabelEn: 'Net Sale',
      secondaryAmountPoisha: canViewFinancials ? lineNetMargin : null,
      secondaryAmountLabelBn: canViewFinancials ? 'নেট মার্জিন' : null,
      secondaryAmountLabelEn: canViewFinancials ? 'Net Margin' : null,
      actorLabel: order?.customerName || null,
      proofUrl: null,
      navigationTarget: { kind: 'order_record', orderNo, focusTab: 'top' },
      navigationLabelBn: 'অর্ডার খুলুন',
      navigationLabelEn: 'Open Order',
    });
  }

  // Consignment lot lookup for linking stock movements to lots
  const productLots = (p7.consignmentLots ?? []).filter(
    (lot) => lot.productId === product.productId || variantIds.has(lot.variantId)
  );
  const lotByCode = new Map(productLots.map((l) => [l.lotCode.toUpperCase(), l]));

  // 2. STOCK MOVEMENT LEDGER
  let lastStockMovementAt: string | null = null;
  const productStockMovements = (p3.stockMovements ?? []).filter(
    (m) => m.productId === product.productId || variantIds.has(m.variantId)
  );
  for (const mv of productStockMovements) {
    const mvMs = parseTimestampMs(mv.createdAt);
    if (mv.createdAt && (!lastStockMovementAt || mvMs > parseTimestampMs(lastStockMovementAt))) {
      lastStockMovementAt = mv.createdAt;
    }

    const lbl = formatStockEventLabels(mv.eventType);
    const deltaPartsBn: string[] = [];
    const deltaPartsEn: string[] = [];
    if (mv.onHandDelta !== 0) {
      const sign = mv.onHandDelta > 0 ? '+' : '';
      deltaPartsBn.push(`হাতে ${sign}${mv.onHandDelta}`);
      deltaPartsEn.push(`On-Hand ${sign}${mv.onHandDelta}`);
    }
    if (mv.reservedDelta !== 0) {
      const sign = mv.reservedDelta > 0 ? '+' : '';
      deltaPartsBn.push(`রিজার্ভ ${sign}${mv.reservedDelta}`);
      deltaPartsEn.push(`Reserved ${sign}${mv.reservedDelta}`);
    }
    if (mv.inTransitDelta !== 0) {
      const sign = mv.inTransitDelta > 0 ? '+' : '';
      deltaPartsBn.push(`ট্রানজিট ${sign}${mv.inTransitDelta}`);
      deltaPartsEn.push(`Transit ${sign}${mv.inTransitDelta}`);
    }
    if (mv.damagedDelta !== 0) {
      const sign = mv.damagedDelta > 0 ? '+' : '';
      deltaPartsBn.push(`ড্যামেজ ${sign}${mv.damagedDelta}`);
      deltaPartsEn.push(`Damaged ${sign}${mv.damagedDelta}`);
    }

    const matchedLot = mv.referenceLotOrReturnCode
      ? lotByCode.get(mv.referenceLotOrReturnCode.toUpperCase())
      : undefined;

    let navTarget: ProductHistoryNavigationTarget = {
      kind: 'studio_edit_product',
      productId: product.productId,
      variantId: mv.variantId,
    };
    let navBn = 'প্রোডাক্ট স্টক এডিট';
    let navEn = 'Edit Product Stock';

    if (mv.referenceOrderNo) {
      navTarget = { kind: 'order_record', orderNo: mv.referenceOrderNo, focusTab: 'top' };
      navBn = `অর্ডার ${mv.referenceOrderNo}`;
      navEn = `Order ${mv.referenceOrderNo}`;
    } else if (matchedLot) {
      navTarget = {
        kind: 'vendor_approvals',
        filter: 'lots',
        focusScope: 'lot',
        focusId: matchedLot.lotId,
      };
      navBn = `লট ${matchedLot.lotCode}`;
      navEn = `Lot ${matchedLot.lotCode}`;
    }

    const primaryDelta =
      mv.onHandDelta !== 0
        ? mv.onHandDelta
        : mv.reservedDelta !== 0
          ? mv.reservedDelta
          : mv.inTransitDelta !== 0
            ? mv.inTransitDelta
            : mv.damagedDelta;

    timeline.push({
      id: `stk-${mv.movementId}`,
      category: 'stock',
      eventCode: mv.eventType,
      timestamp: mv.createdAt,
      titleBn: `${lbl.titleBn} (${mv.publicSku})`,
      titleEn: `${lbl.titleEn} (${mv.publicSku})`,
      subtitleBn: `${mv.reasonBn || 'স্টক লেজার আপডেট'} • ওয়্যারহাউস: ${mv.warehouseCode}${mv.binLocationCode ? `/${mv.binLocationCode}` : ''} • শেষে এভেইলেবল: ${mv.balanceAvailableAfter}`,
      subtitleEn: `${mv.reasonBn || 'Stock ledger update'} • Warehouse: ${mv.warehouseCode}${mv.binLocationCode ? `/${mv.binLocationCode}` : ''} • Avail after: ${mv.balanceAvailableAfter}`,
      statusLabelBn: lbl.statusBn,
      statusLabelEn: lbl.statusEn,
      tone: lbl.tone,
      referenceCode: mv.referenceOrderNo || mv.referenceLotOrReturnCode || mv.movementId,
      variantId: mv.variantId,
      publicSku: mv.publicSku,
      quantityDelta: primaryDelta,
      quantityLabelBn: deltaPartsBn.join(', ') || '০ পরিবর্তন',
      quantityLabelEn: deltaPartsEn.join(', ') || '0 change',
      primaryAmountPoisha: null,
      primaryAmountLabelBn: null,
      primaryAmountLabelEn: null,
      secondaryAmountPoisha: null,
      secondaryAmountLabelBn: null,
      secondaryAmountLabelEn: null,
      actorLabel: mv.actorUsername || null,
      proofUrl: null,
      navigationTarget: navTarget,
      navigationLabelBn: navBn,
      navigationLabelEn: navEn,
    });
  }

  // 3. CONSIGNMENT INTAKE LOTS
  let pendingConsignmentLotsCount = 0;
  let consignmentApprovedUnitsTotal = 0;
  let consignmentApprovedCostPoisha = 0;

  for (const lot of productLots) {
    if (lot.status === 'pending_qc') pendingConsignmentLotsCount += 1;
    const acceptedQty = Math.max(0, Math.round(lot.qcAcceptedQty ?? 0));
    const lotTotalCost = Math.round(
      (lot.unitSupplierCostPoisha || 0) * (lot.status === 'approved_stocked' ? acceptedQty : lot.dispatchedQty)
    );
    if (lot.status === 'approved_stocked') {
      consignmentApprovedUnitsTotal += acceptedQty;
      consignmentApprovedCostPoisha += lotTotalCost;
    }

    const statusMeta =
      lot.status === 'approved_stocked'
        ? { bn: 'QC অনুমোদিত ও স্টকড', en: 'QC Approved & Stocked', tone: 'positive' as const }
        : lot.status === 'rejected'
          ? { bn: 'রিজেক্টেড', en: 'Rejected', tone: 'danger' as const }
          : { bn: 'QC অপেক্ষমাণ', en: 'Pending QC', tone: 'warning' as const };

    timeline.push({
      id: `lot-${lot.lotId}`,
      category: 'consignment',
      eventCode: `CONSIGNMENT_${lot.status.toUpperCase()}`,
      timestamp: lot.reviewedAt || lot.createdAt,
      titleBn: `কনসাইনমেন্ট লট ${lot.lotCode} — ${lot.variantTitleBn || lot.publicSku}`,
      titleEn: `Consignment Lot ${lot.lotCode} — ${lot.variantTitleBn || lot.publicSku}`,
      subtitleBn: `ভেন্ডর: ${lot.vendorNameBn} • চালান: ${lot.challanRef || 'N/A'} • পাঠানো ${lot.dispatchedQty}, গৃহীত ${lot.qcAcceptedQty ?? '—'}, বাদ ${lot.qcRejectedQty ?? '—'}${lot.noteBn ? ` • ${lot.noteBn}` : ''}`,
      subtitleEn: `Vendor: ${lot.vendorNameBn} • Challan: ${lot.challanRef || 'N/A'} • Sent ${lot.dispatchedQty}, Accepted ${lot.qcAcceptedQty ?? '—'}, Rejected ${lot.qcRejectedQty ?? '—'}`,
      statusLabelBn: statusMeta.bn,
      statusLabelEn: statusMeta.en,
      tone: statusMeta.tone,
      referenceCode: lot.lotCode,
      variantId: lot.variantId,
      publicSku: lot.publicSku,
      quantityDelta: lot.status === 'approved_stocked' ? acceptedQty : lot.dispatchedQty,
      quantityLabelBn:
        lot.status === 'approved_stocked'
          ? `+${acceptedQty} গৃহীত`
          : `${lot.dispatchedQty} পাঠানো`,
      quantityLabelEn:
        lot.status === 'approved_stocked'
          ? `+${acceptedQty} accepted`
          : `${lot.dispatchedQty} sent`,
      primaryAmountPoisha: canViewFinancials ? lotTotalCost : null,
      primaryAmountLabelBn: canViewFinancials ? 'লট সাপ্লায়ার খরচ' : null,
      primaryAmountLabelEn: canViewFinancials ? 'Lot Supplier Cost' : null,
      secondaryAmountPoisha: canViewFinancials ? lot.unitSupplierCostPoisha : null,
      secondaryAmountLabelBn: canViewFinancials ? 'প্রতি ইউনিট খরচ' : null,
      secondaryAmountLabelEn: canViewFinancials ? 'Unit Cost' : null,
      actorLabel: lot.reviewedByUsername || lot.vendorCode,
      proofUrl: safeProofUrl(lot.qcProofUrl),
      navigationTarget: {
        kind: 'vendor_approvals',
        filter: 'lots',
        focusScope: 'lot',
        focusId: lot.lotId,
      },
      navigationLabelBn: 'লট কিউতে যান',
      navigationLabelEn: 'Open Lot Queue',
      secondaryNavigationTarget: { kind: 'vendor_record', vendorId: lot.vendorId },
      secondaryNavigationLabelBn: 'ভেন্ডর প্রোফাইল',
      secondaryNavigationLabelEn: 'Vendor Profile',
    });
  }

  // 4. RETURNS, DAMAGE & COURIER CLAIMS
  let returnVendorDebitPoisha = 0;
  let returnPlatformLossPoisha = 0;
  let returnCourierClaimPoisha = 0;
  let customerRefundPoisha = 0;

  const inspectedOrderNos = new Set<string>();
  const productReturnInspections = (p3.returnInspections ?? []).filter((ri) =>
    variantIds.has(ri.variantId)
  );
  for (const ri of productReturnInspections) {
    inspectedOrderNos.add(ri.orderNo);
    returnVendorDebitPoisha += Math.round(ri.vendorDebitPoisha || 0);
    returnPlatformLossPoisha += Math.round(ri.platformLossPoisha || 0);
    returnCourierClaimPoisha += Math.round(ri.courierClaimPoisha || 0);
    customerRefundPoisha += Math.round(ri.customerRefundPoisha || 0);

    const fault = formatFaultLabels(ri.faultType);
    const decMeta =
      ri.inspectedDecision === 'RESTOCK_INTACT'
        ? { bn: 'অক্ষত রিস্টক', en: 'Restocked Intact', tone: 'positive' as const }
        : ri.inspectedDecision === 'QUARANTINE_DAMAGED'
          ? { bn: 'ড্যামেজ কোয়ারেন্টাইন', en: 'Quarantined Damaged', tone: 'danger' as const }
          : { bn: 'ক্লেইম রিজেক্টেড', en: 'Claim Rejected', tone: 'warning' as const };

    timeline.push({
      id: `ret-insp-${ri.inspectionId}`,
      category: 'returns',
      eventCode: ri.inspectedDecision,
      timestamp: ri.createdAt,
      titleBn: `রিটার্ন QC (${ri.returnCaseCode}) — অর্ডার ${ri.orderNo}`,
      titleEn: `Return QC (${ri.returnCaseCode}) — Order ${ri.orderNo}`,
      subtitleBn: `দায়: ${fault.bn} • রিস্টক ${ri.restockedQty}, ড্যামেজ ${ri.damagedQuarantinedQty}, বাতিল ${ri.rejectedQty}${ri.inspectionNoteBn ? ` • ${ri.inspectionNoteBn}` : ''}`,
      subtitleEn: `Fault: ${fault.en} • Restocked ${ri.restockedQty}, Damaged ${ri.damagedQuarantinedQty}, Rejected ${ri.rejectedQty}`,
      statusLabelBn: decMeta.bn,
      statusLabelEn: decMeta.en,
      tone: decMeta.tone,
      referenceCode: ri.returnCaseCode,
      variantId: ri.variantId,
      publicSku: ri.publicSku,
      quantityDelta: -Math.max(0, ri.requestedQty),
      quantityLabelBn: `${ri.requestedQty} পিস রিটার্ন`,
      quantityLabelEn: `${ri.requestedQty} pcs returned`,
      primaryAmountPoisha: ri.customerRefundPoisha > 0 ? ri.customerRefundPoisha : null,
      primaryAmountLabelBn: ri.customerRefundPoisha > 0 ? 'কাস্টমার রিফান্ড' : null,
      primaryAmountLabelEn: ri.customerRefundPoisha > 0 ? 'Customer Refund' : null,
      secondaryAmountPoisha:
        canViewFinancials && (ri.platformLossPoisha > 0 || ri.vendorDebitPoisha > 0)
          ? ri.platformLossPoisha + ri.vendorDebitPoisha
          : null,
      secondaryAmountLabelBn:
        canViewFinancials && (ri.platformLossPoisha > 0 || ri.vendorDebitPoisha > 0)
          ? 'লস / ডেবিট'
          : null,
      secondaryAmountLabelEn:
        canViewFinancials && (ri.platformLossPoisha > 0 || ri.vendorDebitPoisha > 0)
          ? 'Loss / Debit'
          : null,
      actorLabel: ri.inspectorUsername || null,
      proofUrl: null,
      navigationTarget:
        ri.courierClaimPoisha > 0
          ? { kind: 'courier_claim', orderNo: ri.orderNo }
          : { kind: 'order_record', orderNo: ri.orderNo, focusTab: 'courier' },
      navigationLabelBn: ri.courierClaimPoisha > 0 ? 'কুরিয়ার ক্লেইম' : 'অর্ডার রিটার্ন দেখুন',
      navigationLabelEn: ri.courierClaimPoisha > 0 ? 'Courier Claim' : 'Open Order Return',
      secondaryNavigationTarget: { kind: 'order_record', orderNo: ri.orderNo, focusTab: 'courier' },
      secondaryNavigationLabelBn: 'অর্ডার ডিটেইলস',
      secondaryNavigationLabelEn: 'Order Details',
    });
  }

  // Phase 4B return resolutions on matched orders (include those not already covered by phase3 inspections)
  const productReturnResolutions = (p4b.returnResolutions ?? []).filter(
    (rr) => matchedOrderNos.has(rr.orderNo) && rr.vendorId === product.vendorId
  );
  for (const rr of productReturnResolutions) {
    if (!inspectedOrderNos.has(rr.orderNo)) {
      returnVendorDebitPoisha += Math.round(rr.vendorDebitPoisha || 0);
      returnPlatformLossPoisha += Math.round(rr.platformLossPoisha || 0);
      returnCourierClaimPoisha += Math.round(rr.courierClaimPoisha || 0);
    }
    const fault = formatFaultLabels(rr.faultType);
    timeline.push({
      id: `ret-res-${rr.returnId}`,
      category: 'returns',
      eventCode: `RETURN_RESOLUTION_${rr.faultType.toUpperCase()}`,
      timestamp: rr.createdAt,
      titleBn: `রিটার্ন রেজোলিউশন (${rr.returnId}) — অর্ডার ${rr.orderNo}`,
      titleEn: `Return Resolution (${rr.returnId}) — Order ${rr.orderNo}`,
      subtitleBn: `দায়: ${fault.bn} • পরিমাণ ${rr.quantity}, রিস্টক ${rr.restockQuantity}${rr.noteBn ? ` • ${rr.noteBn}` : ''}`,
      subtitleEn: `Fault: ${fault.en} • Qty ${rr.quantity}, Restocked ${rr.restockQuantity}`,
      statusLabelBn: fault.bn,
      statusLabelEn: fault.en,
      tone: 'danger',
      referenceCode: rr.returnId,
      variantId: null,
      publicSku: null,
      quantityDelta: -Math.max(0, rr.quantity),
      quantityLabelBn: `${rr.quantity} পিস`,
      quantityLabelEn: `${rr.quantity} pcs`,
      primaryAmountPoisha: rr.courierClaimPoisha > 0 ? rr.courierClaimPoisha : null,
      primaryAmountLabelBn: rr.courierClaimPoisha > 0 ? 'কুরিয়ার ক্লেইম' : null,
      primaryAmountLabelEn: rr.courierClaimPoisha > 0 ? 'Courier Claim' : null,
      secondaryAmountPoisha:
        canViewFinancials && (rr.vendorDebitPoisha > 0 || rr.platformLossPoisha > 0)
          ? rr.vendorDebitPoisha + rr.platformLossPoisha
          : null,
      secondaryAmountLabelBn:
        canViewFinancials && (rr.vendorDebitPoisha > 0 || rr.platformLossPoisha > 0)
          ? 'ভেন্ডর/প্ল্যাটফর্ম লস'
          : null,
      secondaryAmountLabelEn:
        canViewFinancials && (rr.vendorDebitPoisha > 0 || rr.platformLossPoisha > 0)
          ? 'Vendor/Platform Loss'
          : null,
      actorLabel: null,
      proofUrl: safeProofUrl(rr.proofUrl),
      navigationTarget: { kind: 'order_record', orderNo: rr.orderNo, focusTab: 'courier' },
      navigationLabelBn: 'অর্ডারে যান',
      navigationLabelEn: 'Open Order',
    });
  }

  // Courier claims linked to matched orders
  const productCourierClaims = (p4b.courierClaims ?? []).filter((cc) =>
    matchedOrderNos.has(cc.orderNo)
  );
  for (const cc of productCourierClaims) {
    const claimTone: ProductHistoryTimelineEvent['tone'] =
      cc.status === 'settled'
        ? 'positive'
        : cc.status === 'rejected'
          ? 'danger'
          : 'warning';
    const claimStatusBn =
      cc.status === 'settled'
        ? 'সেটেল্ড'
        : cc.status === 'rejected'
          ? 'রিজেক্টেড'
          : cc.status === 'under_review'
            ? 'পর্যালোচনায়'
            : 'ওপেন ক্লেইম';
    timeline.push({
      id: `clm-${cc.claimId}`,
      category: 'returns',
      eventCode: `COURIER_CLAIM_${cc.status.toUpperCase()}`,
      timestamp: cc.createdAt,
      titleBn: `কুরিয়ার ক্লেইম (${cc.claimId}) — অর্ডার ${cc.orderNo}`,
      titleEn: `Courier Claim (${cc.claimId}) — Order ${cc.orderNo}`,
      subtitleBn: `${cc.courierProvider} • কনসাইনমেন্ট: ${cc.consignmentId || 'N/A'}${cc.reasonBn ? ` • ${cc.reasonBn}` : ''}`,
      subtitleEn: `${cc.courierProvider} • Consignment: ${cc.consignmentId || 'N/A'}${cc.reasonBn ? ` • ${cc.reasonBn}` : ''}`,
      statusLabelBn: claimStatusBn,
      statusLabelEn: cc.status,
      tone: claimTone,
      referenceCode: cc.claimId,
      variantId: null,
      publicSku: null,
      quantityDelta: null,
      quantityLabelBn: null,
      quantityLabelEn: null,
      primaryAmountPoisha: cc.claimAmountPoisha,
      primaryAmountLabelBn: 'ক্লেইম অ্যামাউন্ট',
      primaryAmountLabelEn: 'Claim Amount',
      secondaryAmountPoisha: null,
      secondaryAmountLabelBn: null,
      secondaryAmountLabelEn: null,
      actorLabel: cc.courierProvider,
      proofUrl: safeProofUrl(cc.proofUrl),
      navigationTarget: { kind: 'courier_claim', claimId: cc.claimId, orderNo: cc.orderNo },
      navigationLabelBn: 'ক্লেইম খুলুন',
      navigationLabelEn: 'Open Claim',
      secondaryNavigationTarget: { kind: 'order_record', orderNo: cc.orderNo, focusTab: 'courier' },
      secondaryNavigationLabelBn: 'অর্ডার দেখুন',
      secondaryNavigationLabelEn: 'View Order',
    });
  }

  // 5. PRICING, OFFERS & FLASH CAMPAIGNS
  let pendingPriceProposalsCount = 0;
  let activeFlashCampaignsCount = 0;
  let activeSupplierOffersCount = 0;

  const productProposals = (p7.priceProposals ?? []).filter(
    (pp) => pp.productId === product.productId || variantIds.has(pp.variantId)
  );
  for (const pp of productProposals) {
    if (pp.status === 'pending_review') pendingPriceProposalsCount += 1;
    const pMeta =
      pp.status === 'approved'
        ? { bn: 'অনুমোদিত', en: 'Approved', tone: 'positive' as const }
        : pp.status === 'rejected'
          ? { bn: 'প্রত্যাখ্যাত', en: 'Rejected', tone: 'danger' as const }
          : { bn: 'রিভিউ অপেক্ষমাণ', en: 'Pending Review', tone: 'warning' as const };

    timeline.push({
      id: `prq-${pp.proposalId}`,
      category: 'pricing',
      eventCode: `PRICE_PROPOSAL_${pp.status.toUpperCase()}`,
      timestamp: pp.reviewedAt || pp.createdAt,
      titleBn: `প্রাইস পরিবর্তনের প্রস্তাব (${pp.proposalId}) — ${pp.publicSku}`,
      titleEn: `Price Change Proposal (${pp.proposalId}) — ${pp.publicSku}`,
      subtitleBn: `ভেন্ডর: ${pp.vendorNameBn}${pp.reasonBn ? ` • কারণ: ${pp.reasonBn}` : ''}`,
      subtitleEn: `Vendor: ${pp.vendorNameBn}${pp.reasonBn ? ` • Reason: ${pp.reasonBn}` : ''}`,
      statusLabelBn: pMeta.bn,
      statusLabelEn: pMeta.en,
      tone: pMeta.tone,
      referenceCode: pp.proposalId,
      variantId: pp.variantId,
      publicSku: pp.publicSku,
      quantityDelta: null,
      quantityLabelBn: null,
      quantityLabelEn: null,
      primaryAmountPoisha: pp.proposedSalePricePoisha,
      primaryAmountLabelBn: 'প্রস্তাবিত বিক্রয়মূল্য',
      primaryAmountLabelEn: 'Proposed Sale Price',
      secondaryAmountPoisha: canViewFinancials ? pp.projectedPlatformMarginPoisha : null,
      secondaryAmountLabelBn: canViewFinancials ? 'সম্ভাব্য মার্জিন' : null,
      secondaryAmountLabelEn: canViewFinancials ? 'Projected Margin' : null,
      actorLabel: pp.reviewedByUsername || pp.vendorCode,
      proofUrl: null,
      navigationTarget: {
        kind: 'vendor_approvals',
        filter: 'proposals',
        focusScope: 'proposal',
        focusId: pp.proposalId,
      },
      navigationLabelBn: 'প্রপোজাল দেখুন',
      navigationLabelEn: 'Open Proposal',
    });
  }

  const productFlashCampaigns = (p7.flashCampaigns ?? []).filter(
    (fc) => fc.productId === product.productId || variantIds.has(fc.variantId)
  );
  for (const fc of productFlashCampaigns) {
    if (fc.isActive) activeFlashCampaignsCount += 1;
    timeline.push({
      id: `fls-${fc.campaignId}`,
      category: 'pricing',
      eventCode: fc.isActive ? 'FLASH_CAMPAIGN_ACTIVE' : 'FLASH_CAMPAIGN_ENDED',
      timestamp: fc.createdAt,
      titleBn: `ফ্ল্যাশ সেল: ${fc.titleBn} (${fc.campaignCode})`,
      titleEn: `Flash Sale: ${fc.titleBn} (${fc.campaignCode})`,
      subtitleBn: `কোটা: ${fc.soldUnitsCount}/${fc.maxUnitsQuota} বিক্রি • SKU: ${fc.publicSku}`,
      subtitleEn: `Quota: ${fc.soldUnitsCount}/${fc.maxUnitsQuota} sold • SKU: ${fc.publicSku}`,
      statusLabelBn: fc.isActive ? 'চলমান ফ্ল্যাশ' : 'সমাপ্ত',
      statusLabelEn: fc.isActive ? 'Active Flash' : 'Ended',
      tone: fc.isActive ? 'accent' : 'neutral',
      referenceCode: fc.campaignCode,
      variantId: fc.variantId,
      publicSku: fc.publicSku,
      quantityDelta: null,
      quantityLabelBn: `${fc.soldUnitsCount}/${fc.maxUnitsQuota} ইউনিট`,
      quantityLabelEn: `${fc.soldUnitsCount}/${fc.maxUnitsQuota} units`,
      primaryAmountPoisha: fc.flashSalePricePoisha,
      primaryAmountLabelBn: 'ফ্ল্যাশ মূল্য',
      primaryAmountLabelEn: 'Flash Price',
      secondaryAmountPoisha: canViewFinancials ? fc.remainingPlatformMarginPoisha : null,
      secondaryAmountLabelBn: canViewFinancials ? 'অবশিষ্ট মার্জিন' : null,
      secondaryAmountLabelEn: canViewFinancials ? 'Remaining Margin' : null,
      actorLabel: fc.createdByUsername || null,
      proofUrl: null,
      navigationTarget: canViewFinancials
        ? { kind: 'finance', view: 'pnl' }
        : { kind: 'studio_edit_product', productId: product.productId, variantId: fc.variantId },
      navigationLabelBn: canViewFinancials ? 'ফাইন্যান্স ও ক্যাম্পেইন' : 'প্রোডাক্ট এডিট',
      navigationLabelEn: canViewFinancials ? 'Open Finance' : 'Edit Product',
    });
  }

  const productOffers = (p7.supplierProductOffers ?? []).filter(
    (of) => of.productId === product.productId || variantIds.has(of.variantId)
  );
  for (const of of productOffers) {
    if (of.isActive) activeSupplierOffersCount += 1;
    timeline.push({
      id: `ofr-${of.offerId}`,
      category: 'pricing',
      eventCode: of.isActive ? 'SUPPLIER_OFFER_ACTIVE' : 'SUPPLIER_OFFER_INACTIVE',
      timestamp: of.updatedAt,
      titleBn: `সাপ্লায়ার অফার — ${of.vendorNameBn} (${of.publicSku})`,
      titleEn: `Supplier Offer — ${of.vendorNameBn} (${of.publicSku})`,
      subtitleBn: `প্রায়োরিটি #${of.priorityRank} • স্টক ${of.stockAvailable} • লিড টাইম ${of.leadTimeDays} দিন`,
      subtitleEn: `Priority #${of.priorityRank} • Stock ${of.stockAvailable} • Lead ${of.leadTimeDays}d`,
      statusLabelBn: of.isActive ? 'অ্যাক্টিভ অফার' : 'নিষ্ক্রিয়',
      statusLabelEn: of.isActive ? 'Active Offer' : 'Inactive',
      tone: of.isActive ? 'positive' : 'neutral',
      referenceCode: of.offerId,
      variantId: of.variantId,
      publicSku: of.publicSku,
      quantityDelta: null,
      quantityLabelBn: `${of.stockAvailable} স্টক`,
      quantityLabelEn: `${of.stockAvailable} stock`,
      primaryAmountPoisha: of.salePricePoisha,
      primaryAmountLabelBn: 'বিক্রয়মূল্য',
      primaryAmountLabelEn: 'Sale Price',
      secondaryAmountPoisha: canViewFinancials ? of.platformMarginPoisha : null,
      secondaryAmountLabelBn: canViewFinancials ? 'মার্জিন' : null,
      secondaryAmountLabelEn: canViewFinancials ? 'Margin' : null,
      actorLabel: of.vendorCode,
      proofUrl: null,
      navigationTarget: { kind: 'vendor_record', vendorId: of.vendorId },
      navigationLabelBn: 'ভেন্ডর প্রোফাইল',
      navigationLabelEn: 'Vendor Profile',
    });
  }

  // 6. CUSTOMER REVIEWS
  const productReviews = (erp.reviews ?? []).filter((r) => r.productId === product.productId);
  let approvedReviewCount = 0;
  let pendingReviewCount = 0;
  let verifiedReviewCount = 0;
  let ratingSum = 0;

  for (const rev of productReviews) {
    const modStatus = rev.moderationStatus || 'approved';
    if (modStatus === 'approved') approvedReviewCount += 1;
    if (modStatus === 'pending') pendingReviewCount += 1;
    if (rev.isVerifiedPurchase) verifiedReviewCount += 1;
    ratingSum += Number(rev.rating || 0);

    const revMeta =
      modStatus === 'approved'
        ? { bn: 'অনুমোদিত', en: 'Approved', tone: 'positive' as const }
        : modStatus === 'hidden'
          ? { bn: 'হাইড করা', en: 'Hidden', tone: 'danger' as const }
          : { bn: 'মডারেশন পেন্ডিং', en: 'Pending Moderation', tone: 'warning' as const };

    const commentSnippet =
      rev.comment && rev.comment.length > 140
        ? `${rev.comment.slice(0, 140)}…`
        : rev.comment || 'কোনো মন্তব্য নেই';

    timeline.push({
      id: `rev-${rev.id}`,
      category: 'reviews',
      eventCode: `REVIEW_${modStatus.toUpperCase()}`,
      timestamp: rev.updatedAt || rev.createdAt,
      titleBn: `${rev.rating}/5 রেটিং — ${rev.customerName}${rev.isVerifiedPurchase ? ' (ভেরিফায়েড)' : ''}`,
      titleEn: `${rev.rating}/5 Rating — ${rev.customerName}${rev.isVerifiedPurchase ? ' (Verified)' : ''}`,
      subtitleBn: commentSnippet,
      subtitleEn: commentSnippet,
      statusLabelBn: revMeta.bn,
      statusLabelEn: revMeta.en,
      tone: revMeta.tone,
      referenceCode: rev.purchaseOrderNo || rev.id,
      variantId: null,
      publicSku: rev.purchasePublicSku || null,
      quantityDelta: null,
      quantityLabelBn: `${rev.rating}.0 / 5`,
      quantityLabelEn: `${rev.rating}.0 / 5`,
      primaryAmountPoisha: null,
      primaryAmountLabelBn: null,
      primaryAmountLabelEn: null,
      secondaryAmountPoisha: null,
      secondaryAmountLabelBn: null,
      secondaryAmountLabelEn: null,
      actorLabel: rev.customerName,
      proofUrl: safeProofUrl(rev.evidenceImageUrls?.[0]),
      navigationTarget: {
        kind: 'studio_reviews',
        productId: product.productId,
        reviewId: rev.id,
      },
      navigationLabelBn: 'রিভিউ মডারেশন',
      navigationLabelEn: 'Review Moderation',
      secondaryNavigationTarget: rev.purchaseOrderNo
        ? { kind: 'order_record', orderNo: rev.purchaseOrderNo, focusTab: 'top' }
        : null,
      secondaryNavigationLabelBn: rev.purchaseOrderNo ? `অর্ডার ${rev.purchaseOrderNo}` : null,
      secondaryNavigationLabelEn: rev.purchaseOrderNo ? `Order ${rev.purchaseOrderNo}` : null,
    });
  }

  // 7. IMMUTABLE AUDIT LOGS & PRODUCT LIFECYCLE MILESTONES
  const auditLogs = adminStore.auditLogs ?? [];
  const productIdLower = product.productId.toLowerCase();
  const variantIdsLower = new Set(Array.from(variantIds).map((v) => v.toLowerCase()));

  for (const log of auditLogs) {
    const targetLower = (log.targetId || '').toLowerCase();
    const summaryUpper = (log.summaryBn || '').toUpperCase();
    let matches =
      targetLower === productIdLower ||
      variantIdsLower.has(targetLower) ||
      summaryUpper.includes(product.productId.toUpperCase());

    if (!matches) {
      for (const sku of publicSkus) {
        if (sku && (targetLower === sku.toLowerCase() || summaryUpper.includes(sku))) {
          matches = true;
          break;
        }
      }
    }

    if (!matches && log.metadata) {
      const metaProductId = typeof log.metadata.productId === 'string' ? log.metadata.productId : '';
      const metaVariantId = typeof log.metadata.variantId === 'string' ? log.metadata.variantId : '';
      const metaSku = typeof log.metadata.publicSku === 'string' ? log.metadata.publicSku.toUpperCase() : '';
      if (
        metaProductId === product.productId ||
        variantIds.has(metaVariantId) ||
        (metaSku && publicSkus.has(metaSku))
      ) {
        matches = true;
      }
    }

    if (!matches) continue;

    // Role-safe summary check: avoid leaking financial metadata for non-super_admin
    const safeMetadataPairs: string[] = [];
    if (log.metadata && typeof log.metadata === 'object') {
      for (const [k, v] of Object.entries(log.metadata)) {
        if (!canViewFinancials && SENSITIVE_AUDIT_KEYS.has(k)) continue;
        if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
          if (safeMetadataPairs.length < 3) {
            safeMetadataPairs.push(`${k}: ${String(v)}`);
          }
        }
      }
    }

    let auditNav: ProductHistoryNavigationTarget = {
      kind: 'studio_edit_product',
      productId: product.productId,
    };
    let auditNavBn = 'প্রোডাক্ট এডিট';
    let auditNavEn = 'Edit Product';

    if (log.targetType === 'order' && log.targetId) {
      auditNav = { kind: 'order_record', orderNo: log.targetId, focusTab: 'top' };
      auditNavBn = `অর্ডার ${log.targetId}`;
      auditNavEn = `Order ${log.targetId}`;
    } else if (log.targetType === 'review') {
      auditNav = { kind: 'studio_reviews', productId: product.productId, reviewId: log.targetId };
      auditNavBn = 'রিভিউ মডারেশন';
      auditNavEn = 'Review Moderation';
    } else if (log.actionCode.includes('VENDOR') && log.targetId === product.vendorId) {
      auditNav = { kind: 'vendor_record', vendorId: log.targetId };
      auditNavBn = 'ভেন্ডর প্রোফাইল';
      auditNavEn = 'Vendor Profile';
    } else if (log.actionCode.includes('CONSIGNMENT') || log.actionCode.includes('LOT')) {
      auditNav = {
        kind: 'vendor_approvals',
        filter: 'lots',
        focusScope: 'lot',
        focusId: log.targetId,
      };
      auditNavBn = 'লট অনুমোদন';
      auditNavEn = 'Lot Queue';
    } else if (log.actionCode.includes('PRICE_PROPOSAL')) {
      auditNav = {
        kind: 'vendor_approvals',
        filter: 'proposals',
        focusScope: 'proposal',
        focusId: log.targetId,
      };
      auditNavBn = 'প্রাইস প্রপোজাল';
      auditNavEn = 'Price Proposal';
    }

    timeline.push({
      id: `aud-${log.id}`,
      category: 'audit',
      eventCode: log.actionCode,
      timestamp: log.createdAt,
      titleBn: log.summaryBn || `অডিট অ্যাকশন: ${log.actionCode}`,
      titleEn: `${log.actionCode} (${log.targetId})`,
      subtitleBn: `অ্যাক্টর: ${log.actorUsername} (${log.actorRole})${safeMetadataPairs.length ? ` • ${safeMetadataPairs.join(' • ')}` : ''}`,
      subtitleEn: `Actor: ${log.actorUsername} (${log.actorRole})${safeMetadataPairs.length ? ` • ${safeMetadataPairs.join(' • ')}` : ''}`,
      statusLabelBn: log.actionCode,
      statusLabelEn: log.actionCode,
      tone: 'neutral',
      referenceCode: log.targetId || log.id,
      variantId:
        typeof log.metadata?.variantId === 'string' && variantIds.has(log.metadata.variantId)
          ? log.metadata.variantId
          : null,
      publicSku:
        typeof log.metadata?.publicSku === 'string' ? log.metadata.publicSku : null,
      quantityDelta: null,
      quantityLabelBn: null,
      quantityLabelEn: null,
      primaryAmountPoisha: null,
      primaryAmountLabelBn: null,
      primaryAmountLabelEn: null,
      secondaryAmountPoisha: null,
      secondaryAmountLabelBn: null,
      secondaryAmountLabelEn: null,
      actorLabel: log.actorUsername,
      proofUrl: null,
      navigationTarget: auditNav,
      navigationLabelBn: auditNavBn,
      navigationLabelEn: auditNavEn,
    });
  }

  // Add product catalog creation/update milestone if timestamps exist
  if (product.createdAt) {
    timeline.push({
      id: `prod-created-${product.productId}`,
      category: 'audit',
      eventCode: 'PRODUCT_CATALOG_CREATED',
      timestamp: product.createdAt,
      titleBn: 'ক্যাটালগে প্রোডাক্ট যুক্ত হয়েছে',
      titleEn: 'Product Added to Catalog',
      subtitleBn: `ভেন্ডর: ${vendorRec?.businessNameBn || product.vendorBusinessName} • ক্যাটাগরি: ${categoryRec?.nameBn || product.categoryId}`,
      subtitleEn: `Vendor: ${vendorRec?.businessNameEn || product.vendorBusinessName} • Category: ${categoryRec?.nameEn || product.categoryId}`,
      statusLabelBn: 'তৈরি হয়েছে',
      statusLabelEn: 'Created',
      tone: 'positive',
      referenceCode: product.productId,
      variantId: null,
      publicSku: product.variants[0]?.publicSku || null,
      quantityDelta: null,
      quantityLabelBn: `${product.variants.length} ভ্যারিয়েন্ট`,
      quantityLabelEn: `${product.variants.length} variants`,
      primaryAmountPoisha: null,
      primaryAmountLabelBn: null,
      primaryAmountLabelEn: null,
      secondaryAmountPoisha: null,
      secondaryAmountLabelBn: null,
      secondaryAmountLabelEn: null,
      actorLabel: product.vendorCode,
      proofUrl: null,
      navigationTarget: { kind: 'studio_edit_product', productId: product.productId },
      navigationLabelBn: 'প্রোডাক্ট এডিট',
      navigationLabelEn: 'Edit Product',
    });
  }

  // Compute Escrow ledger figures for orders containing this product (super_admin only)
  let linkedOrdersEscrowPendingPoisha = 0;
  let linkedOrdersEscrowLockedPoisha = 0;
  let linkedOrdersEscrowAvailablePoisha = 0;
  let linkedOrdersEscrowPaidPoisha = 0;
  let linkedOrdersEscrowReversedPoisha = 0;
  const escrowOrderNosSeen = new Set<string>();
  let hasMultiProductEscrowOrders = false;

  if (canViewFinancials) {
    for (const entry of p4b.vendorLedger ?? []) {
      if (!entry.orderNo || !matchedOrderNos.has(entry.orderNo)) continue;
      if (entry.vendorId !== product.vendorId) continue;
      escrowOrderNosSeen.add(entry.orderNo);
      const productsInOrd = orderProductCountByOrderNo.get(entry.orderNo);
      if (productsInOrd && productsInOrd.size > 1) {
        hasMultiProductEscrowOrders = true;
      }
      const amt = Math.round(entry.amountPoisha || 0);
      const bucket = entry.escrowBucket;
      if (bucket === 'pending') {
        linkedOrdersEscrowPendingPoisha += amt;
      } else if (bucket === 'locked') {
        linkedOrdersEscrowLockedPoisha += amt;
      } else if (bucket === 'available') {
        linkedOrdersEscrowAvailablePoisha += amt;
      } else if (entry.entryType === 'EARNING_PENDING') {
        linkedOrdersEscrowPendingPoisha += amt;
      } else if (entry.entryType === 'EARNING_LOCKED') {
        linkedOrdersEscrowLockedPoisha += amt;
      } else if (entry.entryType === 'EARNING_MATURED') {
        linkedOrdersEscrowAvailablePoisha += amt;
      }

      if (entry.entryType === 'PAYOUT_DISBURSED') {
        linkedOrdersEscrowPaidPoisha += Math.abs(amt);
      } else if (
        entry.entryType === 'HOLD_PERIOD_RETURN_REVERSAL' ||
        entry.entryType === 'POST_PAYOUT_CLAWBACK'
      ) {
        linkedOrdersEscrowReversedPoisha += Math.abs(amt);
      }
    }
    linkedOrdersEscrowPendingPoisha = Math.max(0, linkedOrdersEscrowPendingPoisha);
    linkedOrdersEscrowLockedPoisha = Math.max(0, linkedOrdersEscrowLockedPoisha);
    linkedOrdersEscrowAvailablePoisha = Math.max(0, linkedOrdersEscrowAvailablePoisha);
  }

  // Build Per-Variant DTOs & Stock totals
  let totalStockOnHand = 0;
  let totalStockReserved = 0;
  let totalStockInTransit = 0;
  let totalStockDamaged = 0;
  let totalStockAvailable = 0;
  let lowStockVariantsCount = 0;
  let outOfStockVariantsCount = 0;
  let stockValuationAtCostPoisha = 0;
  let stockValuationAtSalePoisha = 0;
  let potentialGrossMarginInStockPoisha = 0;

  const variantsDto: ProductHistoryVariantDTO[] = product.variants.map((v) => {
    const stat = variantStats.get(v.variantId)!;
    const avail = Math.max(0, Math.round(v.stockAvailable ?? v.stockOnHand - v.stockReserved));
    const isLow = avail <= (product.lowStockThreshold ?? 5);
    totalStockOnHand += Math.max(0, v.stockOnHand || 0);
    totalStockReserved += Math.max(0, v.stockReserved || 0);
    totalStockInTransit += Math.max(0, v.stockInTransit || 0);
    totalStockDamaged += Math.max(0, v.stockDamaged || 0);
    totalStockAvailable += avail;
    if (isLow) lowStockVariantsCount += 1;
    if (avail <= 0) outOfStockVariantsCount += 1;

    const stockValCost = Math.round(Math.max(0, v.stockOnHand || 0) * (v.supplierCostPoisha || 0));
    const stockValSale = Math.round(Math.max(0, v.stockOnHand || 0) * (v.salePricePoisha || 0));
    const stockValMargin = Math.round(Math.max(0, v.stockOnHand || 0) * (v.platformMarginPoisha || 0));
    stockValuationAtCostPoisha += stockValCost;
    stockValuationAtSalePoisha += stockValSale;
    potentialGrossMarginInStockPoisha += stockValMargin;

    const dailyVelocity = stat.soldLast30Days / 30;
    const daysOfCover = dailyVelocity > 0 ? Math.round(avail / dailyVelocity) : null;

    const baseVariant: ProductHistoryVariantDTO = {
      variantId: v.variantId,
      publicSku: v.publicSku,
      titleBn: v.titleBn,
      titleEn: v.titleEn,
      attributes: v.attributes || {},
      imageUrl: safeProofUrl(v.imageUrl),
      weightGrams: v.weightGrams || 0,
      salePricePoisha: v.salePricePoisha,
      compareAtPricePoisha: v.compareAtPricePoisha ?? null,
      stockOnHand: v.stockOnHand || 0,
      stockReserved: v.stockReserved || 0,
      stockInTransit: v.stockInTransit || 0,
      stockDamaged: v.stockDamaged || 0,
      stockAvailable: avail,
      isLowStock: isLow,
      unitsOrdered: stat.unitsOrdered,
      unitsDelivered: stat.unitsDelivered,
      unitsReturned: stat.unitsReturned,
      soldLast7Days: stat.soldLast7Days,
      soldLast30Days: stat.soldLast30Days,
      daysOfCover,
      deliveredRevenuePoisha: stat.deliveredRevenuePoisha,
    };

    if (canViewFinancials) {
      baseVariant.internalVendorSku = v.internalVendorSku;
      baseVariant.supplierCostPoisha = v.supplierCostPoisha;
      baseVariant.supplierProfitPoisha = v.supplierProfitPoisha;
      baseVariant.supplierPayablePoisha = v.supplierPayablePoisha;
      baseVariant.platformMarginPoisha = v.platformMarginPoisha;
      baseVariant.deliveredSupplierPayablePoisha = stat.deliveredSupplierPayablePoisha;
      baseVariant.deliveredNetMarginPoisha = stat.deliveredNetMarginPoisha;
      baseVariant.stockValueCostPoisha = stockValCost;
      baseVariant.stockValueSalePoisha = stockValSale;
    }

    return baseVariant;
  });

  // Sort full timeline newest first, deterministically by timestamp then id
  timeline.sort((a, b) => {
    const diff = parseTimestampMs(b.timestamp) - parseTimestampMs(a.timestamp);
    if (diff !== 0) return diff;
    return b.id.localeCompare(a.id);
  });

  // Compute category counts BEFORE category/search filtering so tabs always show true counts
  const countsByCategory: Record<ProductHistoryCategory | 'all', number> = {
    all: timeline.length,
    orders: 0,
    stock: 0,
    consignment: 0,
    returns: 0,
    pricing: 0,
    reviews: 0,
    audit: 0,
  };
  for (const ev of timeline) {
    countsByCategory[ev.category] += 1;
  }

  // Apply optional filters
  const catFilter = options.category && options.category !== 'all' ? options.category : null;
  const varFilter = (options.variantId || '').trim() || null;
  const qLower = (options.q || '').trim().toLowerCase();
  const limit = Math.min(Math.max(Number(options.limit) || 250, 1), 500);

  const filteredTimeline = timeline
    .filter((ev) => {
      if (catFilter && ev.category !== catFilter) return false;
      if (varFilter && ev.variantId && ev.variantId !== varFilter) return false;
      if (varFilter && !ev.variantId) return false;
      if (qLower) {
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
        if (!hay.includes(qLower)) return false;
      }
      return true;
    })
    .slice(0, limit);

  const totalVelocity30d = soldLast30Days / 30;
  const estimatedDaysOfCover =
    totalVelocity30d > 0 ? Math.round(totalStockAvailable / totalVelocity30d) : null;

  const returnDenominator = Math.max(totalUnitsDelivered + totalUnitsReturned, totalUnitsOrdered);
  const returnRatePercent =
    returnDenominator > 0 ? round1((totalUnitsReturned / returnDenominator) * 100) : 0;

  const ratingAvg =
    productReviews.length > 0
      ? round1(ratingSum / productReviews.length)
      : product.ratingAvgBp > 0
        ? round1(product.ratingAvgBp / 100)
        : 0;

  const averageMarginPercent =
    deliveredNetRevenuePoisha > 0
      ? round1((deliveredNetPlatformMarginPoisha / deliveredNetRevenuePoisha) * 100)
      : 0;

  const summary: ProductHistorySummaryDTO = {
    totalVariants: product.variants.length,
    totalStockOnHand,
    totalStockReserved,
    totalStockInTransit,
    totalStockDamaged,
    totalStockAvailable,
    lowStockVariantsCount,
    outOfStockVariantsCount,
    totalOrdersCount: matchedOrderNos.size,
    deliveredOrdersCount: deliveredOrderNos.size,
    inTransitOrdersCount: inTransitOrderNos.size,
    cancelledOrdersCount: cancelledOrderNos.size,
    returnedOrdersCount: returnedOrderNos.size,
    totalUnitsOrdered,
    totalUnitsDelivered,
    totalUnitsInTransit,
    totalUnitsCancelled,
    totalUnitsReturned,
    soldLast7Days,
    soldLast30Days,
    estimatedDaysOfCover,
    returnRatePercent,
    grossOrderRevenuePoisha,
    deliveredGrossRevenuePoisha,
    deliveredDiscountPoisha,
    deliveredNetRevenuePoisha,
    ratingAvg,
    reviewCount: productReviews.length,
    approvedReviewCount,
    pendingReviewCount,
    verifiedReviewCount,
    pendingConsignmentLotsCount,
    pendingPriceProposalsCount,
    activeFlashCampaignsCount,
    activeSupplierOffersCount,
    lastOrderAt,
    lastStockMovementAt,
  };

  const financials: ProductHistoryFinancialsDTO | null = canViewFinancials
    ? {
        deliveredGrossSalesPoisha: deliveredGrossRevenuePoisha,
        deliveredDiscountPoisha,
        deliveredNetSalesPoisha: deliveredNetRevenuePoisha,
        deliveredSupplierCostPoisha,
        deliveredSupplierProfitPoisha,
        deliveredSupplierPayablePoisha,
        deliveredGrossPlatformMarginPoisha,
        deliveredNetPlatformMarginPoisha,
        averageMarginPercent,
        inTransitRevenuePoisha,
        inTransitSupplierPayablePoisha,
        inTransitEstimatedMarginPoisha,
        returnVendorDebitPoisha,
        returnPlatformLossPoisha,
        returnCourierClaimPoisha,
        customerRefundPoisha,
        stockValuationAtCostPoisha,
        stockValuationAtSalePoisha,
        potentialGrossMarginInStockPoisha,
        consignmentApprovedUnitsTotal,
        consignmentApprovedCostPoisha,
        linkedOrdersEscrowPendingPoisha,
        linkedOrdersEscrowLockedPoisha,
        linkedOrdersEscrowAvailablePoisha,
        linkedOrdersEscrowPaidPoisha,
        linkedOrdersEscrowReversedPoisha,
        linkedOrdersCountInEscrow: escrowOrderNosSeen.size,
        hasMultiProductEscrowOrders,
      }
    : null;

  return {
    ok: true,
    data: {
      product: {
        productId: product.productId,
        slug: product.slug,
        nameBn: product.nameBn,
        nameEn: product.nameEn,
        status: product.status,
        isFeatured: Boolean(product.isFeatured),
        isFreeDelivery: Boolean(product.isFreeDelivery),
        requiresAdvanceCourierCharge: Boolean(product.requiresAdvanceCourierCharge),
        lowStockThreshold: product.lowStockThreshold ?? 5,
        leadTimeDays: product.leadTimeDays ?? 2,
        commissionOverrideBp: product.commissionOverrideBp ?? null,
        imageUrl: safeProofUrl(product.images?.[0]),
        createdAt: product.createdAt ?? null,
        updatedAt: product.updatedAt ?? null,
        vendor: {
          vendorId: product.vendorId,
          vendorCode: vendorRec?.vendorCode || product.vendorCode,
          businessNameBn: vendorRec?.businessNameBn || product.vendorBusinessName,
          businessNameEn: vendorRec?.businessNameEn || product.vendorBusinessName,
          status: vendorRec?.status || 'active',
          contactPhone: vendorRec?.contactPhone || '',
          navigationTarget: { kind: 'vendor_record', vendorId: product.vendorId },
        },
        category: {
          categoryId: product.categoryId,
          nameBn: categoryRec?.nameBn || product.categoryId,
          nameEn: categoryRec?.nameEn || product.categoryId,
          slug: categoryRec?.slug || product.categoryId,
          navigationTarget: { kind: 'studio_categories', categoryId: product.categoryId },
        },
      },
      canViewFinancials,
      summary,
      financials,
      variants: variantsDto,
      countsByCategory,
      timeline: filteredTimeline,
      totalTimelineCount: timeline.length,
      generatedAt: new Date().toISOString(),
    },
  };
}
