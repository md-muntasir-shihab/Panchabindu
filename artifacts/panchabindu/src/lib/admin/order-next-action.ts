// src/lib/admin/order-next-action.ts
// Next-best-action derivation for an order row (extracted from phase4a-service.ts).
import { readErpState } from '../db/repository';
import type { NextBestActionCode, OrderGridRowDTO } from '../../types/domain';

export function deriveNextBestAction(
  order: OrderGridRowDTO,
  manualBkashSubmissions?: Array<{ orderNo: string; status: string }>
): NextBestActionCode {
  if (order.status === 'cancelled' || order.status === 'returned') {
    return 'COMPLETED';
  }
  if (order.status === 'return_initiated') {
    return 'PROCESS_PENDING_RETURN';
  }
  if (order.addressQualityScore < 70) {
    return 'FIX_ADDRESS';
  }
  const submissions =
    manualBkashSubmissions ?? readErpState().manualBkashSubmissions ?? [];
  const orderNoUpper = (order.orderNo ?? '').trim().toUpperCase();
  const orderSubs = orderNoUpper
    ? submissions.filter((s) => s.orderNo.trim().toUpperCase() === orderNoUpper)
    : [];
  const hasPendingBkashClaim =
    orderSubs.some(
      (s) => s.status === 'pending_verification' || s.status === 'under_review'
    ) ||
    (orderSubs.length === 0 &&
      order.paymentMethod === 'bkash_manual' &&
      Boolean(order.manualPaymentTrxId) &&
      order.paymentStatus === 'unpaid');
  if (hasPendingBkashClaim) {
    return 'VERIFY_BKASH_TRX';
  }
  if (order.isAdvanceMandatory && order.advancePaidPoisha <= 0) {
    return 'COLLECT_MANDATORY_ADVANCE';
  }
  if (order.status === 'pending_confirmation') {
    return 'CALL_TO_CONFIRM';
  }
  if (order.status === 'confirmed') {
    return 'READY_TO_PACK';
  }
  if (order.status === 'packed') {
    return order.trackingCode ? 'HANDOVER_TO_COURIER' : 'READY_TO_BOOK_COURIER';
  }
  if (order.status === 'shipped' || order.status === 'out_for_delivery') {
    return 'AWAITING_COD_REMITTANCE';
  }
  if (
    order.status === 'delivered' &&
    order.paymentStatus !== 'paid_verified' &&
    order.paymentStatus !== 'remitted'
  ) {
    return 'AWAITING_COD_REMITTANCE';
  }
  return 'COMPLETED';
}
