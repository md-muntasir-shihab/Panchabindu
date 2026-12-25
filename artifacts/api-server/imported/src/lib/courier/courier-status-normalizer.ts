import type { OrderStatus } from '../../types/database.types';
import type { CanonicalCourierStatus } from '../../types/domain';

const NORMALIZED_STATUS_MAP: Record<string, CanonicalCourierStatus> = {
  // Booked / Created
  booked: 'booked',
  pending: 'booked',
  order_created: 'booked',
  'order.created': 'booked',
  created: 'booked',
  in_review: 'booked',
  approval_pending: 'booked',
  pickup_requested: 'booked',
  'order.pickup-requested': 'booked',
  assigned_for_pickup: 'booked',
  'order.assigned-for-pickup': 'booked',
  received: 'booked',

  // Picked Up
  picked_up: 'picked_up',
  picked: 'picked_up',
  'order.picked': 'picked_up',
  pickup_completed: 'picked_up',
  pickup_done: 'picked_up',
  collected: 'picked_up',

  // In Transit / Hub / Hold
  in_transit: 'in_transit',
  'order.in-transit': 'in_transit',
  at_sorting_hub: 'in_transit',
  'order.at-sorting-hub': 'in_transit',
  received_at_last_mile_hub: 'in_transit',
  'order.received-at-last-mile-hub': 'in_transit',
  dispatched: 'in_transit',
  shipped: 'in_transit',
  hold: 'in_transit',
  on_hold: 'in_transit',
  'order.on-hold': 'in_transit',
  delivery_failed: 'in_transit',
  'order.delivery-failed': 'in_transit',
  unknown_approval_pending: 'in_transit',

  // Out for Delivery
  out_for_delivery: 'out_for_delivery',
  assigned_for_delivery: 'out_for_delivery',
  'order.assigned-for-delivery': 'out_for_delivery',
  out_for_delivery_approval_pending: 'out_for_delivery',
  on_the_way: 'out_for_delivery',

  // Delivered
  delivered: 'delivered',
  'order.delivered': 'delivered',
  delivered_approval_pending: 'delivered',
  delivery_completed: 'delivered',
  completed: 'delivered',

  // Partial Delivered
  partial_delivered: 'partial_delivered',
  partial_delivery: 'partial_delivered',
  'order.partial-delivery': 'partial_delivered',
  partial_delivered_approval_pending: 'partial_delivered',
  partially_delivered: 'partial_delivered',

  // Returned
  returned: 'returned',
  'order.returned': 'returned',
  return: 'returned',
  return_in_transit: 'returned',
  'order.return': 'returned',
  returned_to_merchant: 'returned',
  paid_return: 'returned',
  'order.paid-return': 'returned',
  exchange: 'returned',
  'order.exchange': 'returned',

  // Cancelled
  cancelled: 'cancelled',
  canceled: 'cancelled',
  'order.cancelled': 'cancelled',
  'order.pickup-cancelled': 'cancelled',
  pickup_cancelled: 'cancelled',
  cancelled_approval_pending: 'cancelled',
  rejected: 'cancelled',
};

export function normalizeCourierStatus(rawStatus: string | null | undefined): CanonicalCourierStatus | null {
  if (!rawStatus) return null;
  const trimmed = rawStatus.trim().toLowerCase();
  if (!trimmed) return null;

  if (NORMALIZED_STATUS_MAP[trimmed]) {
    return NORMALIZED_STATUS_MAP[trimmed]!;
  }

  const normalizedKey = trimmed.replace(/[\s-]+/g, '_');
  if (NORMALIZED_STATUS_MAP[normalizedKey]) {
    return NORMALIZED_STATUS_MAP[normalizedKey]!;
  }

  // Fuzzy fallback for provider-specific phrasing (e.g. "Parcel Delivered", "Assigned for Delivery")
  if (normalizedKey.includes('partial') && normalizedKey.includes('deliver')) return 'partial_delivered';
  if (normalizedKey.includes('cancel') || normalizedKey.includes('reject')) return 'cancelled';
  if (normalizedKey.includes('return') || normalizedKey.includes('rto')) return 'returned';
  if (normalizedKey.includes('out_for_delivery') || normalizedKey.includes('assigned_for_delivery')) {
    return 'out_for_delivery';
  }
  if (normalizedKey.includes('deliver') && !normalizedKey.includes('fail') && !normalizedKey.includes('pending')) {
    return 'delivered';
  }
  if (normalizedKey.includes('pick')) return 'picked_up';
  if (normalizedKey.includes('transit') || normalizedKey.includes('hub') || normalizedKey.includes('hold')) {
    return 'in_transit';
  }
  if (normalizedKey.includes('book') || normalizedKey.includes('creat') || normalizedKey.includes('review')) {
    return 'booked';
  }
  return null;
}

export function mapCanonicalCourierStatusToOrderStatus(
  canonical: CanonicalCourierStatus
): OrderStatus {
  switch (canonical) {
    case 'booked':
    case 'picked_up':
    case 'in_transit':
      return 'shipped';
    case 'out_for_delivery':
      return 'out_for_delivery';
    case 'delivered':
      return 'delivered';
    case 'partial_delivered':
      return 'partial_delivered';
    case 'returned':
      return 'returned';
    case 'cancelled':
      return 'cancelled';
  }
}

const ORDER_STATUS_PROGRESS_RANK: Partial<Record<OrderStatus, number>> = {
  pending_confirmation: 1,
  confirmed: 2,
  packed: 3,
  shipped: 4,
  out_for_delivery: 5,
  partial_delivered: 6,
  delivered: 7,
  return_initiated: 6,
  returned: 7,
  cancelled: 7,
};

const TERMINAL_ORDER_STATUSES = new Set<OrderStatus>(['delivered', 'returned', 'cancelled']);

/**
 * Prevents late or out-of-order courier callbacks from regressing terminal or more-advanced orders.
 */
export function shouldApplyCourierOrderStatusTransition(
  currentStatus: OrderStatus,
  targetStatus: OrderStatus
): { apply: boolean; reason?: string } {
  if (currentStatus === targetStatus) {
    return { apply: false, reason: 'ALREADY_IN_TARGET_STATUS' };
  }
  if (TERMINAL_ORDER_STATUSES.has(currentStatus)) {
    return { apply: false, reason: `TERMINAL_STATE_LOCKED:${currentStatus}` };
  }
  // Allow partial_delivered to finalize to delivered or returned
  if (currentStatus === 'partial_delivered' && (targetStatus === 'delivered' || targetStatus === 'returned')) {
    return { apply: true };
  }
  // Cancellation or return can happen from any non-terminal state
  if (targetStatus === 'returned' || targetStatus === 'cancelled') {
    return { apply: true };
  }
  const currentRank = ORDER_STATUS_PROGRESS_RANK[currentStatus] ?? 0;
  const targetRank = ORDER_STATUS_PROGRESS_RANK[targetStatus] ?? 0;
  if (targetRank < currentRank) {
    return { apply: false, reason: `REGRESSION_BLOCKED:${currentStatus}->${targetStatus}` };
  }
  return { apply: true };
}
