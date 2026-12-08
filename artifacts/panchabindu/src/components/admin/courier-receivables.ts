import type { OrderGridRowDTO } from '@/types/domain';

export type CourierOrder = Partial<OrderGridRowDTO> & {
  items?: Array<{ productNameBn?: string; productNameEn?: string; variantTitleBn?: string; variantTitleEn?: string; quantity?: number; publicSku?: string }>;
};
export type CourierStage = 'delivered' | 'transit' | 'excluded';
export function courierStage(status?: string): CourierStage {
  if (status === 'delivered') return 'delivered';
  if (status === 'shipped' || status === 'out_for_delivery') return 'transit';
  return 'excluded';
}
export function validPoisha(amount: unknown): amount is number {
  return typeof amount === 'number' && Number.isSafeInteger(amount) && amount >= 0;
}
export type ManualParcelStatusLike = 'dispatched' | 'in_transit' | 'delivered' | 'returned' | 'settled';
/**
 * Only delivered/settled parcels carry a delivery timestamp. The server feeds this
 * value into the vendor escrow event time, so reverting a delivered parcel must
 * clear the stale date instead of keeping it.
 */
export function nextParcelDeliveredAt(
  currentDeliveredAt: string | null | undefined,
  nextStatus: ManualParcelStatusLike
): string | null {
  if (nextStatus !== 'delivered' && nextStatus !== 'settled') return null;
  return currentDeliveredAt || new Date().toISOString();
}
/** Manual entry may never declare a parcel settled — only a recorded remittance can. */
export function canSelectParcelStatus(
  option: ManualParcelStatusLike,
  current: ManualParcelStatusLike
): boolean {
  return option !== 'settled' || current === 'settled';
}
/** Parses a taka input into integer poisha; blank, negative or non-finite input is rejected (null). */
export function parseRateTakaToPoisha(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const taka = Number(trimmed);
  if (!Number.isFinite(taka) || taka < 0) return null;
  const poisha = Math.round(taka * 100);
  return Number.isSafeInteger(poisha) ? poisha : null;
}
/** A gross order COD projection, never a verified courier balance. Refuse unsafe totals. */
export function summarizeCourierOrders(orders: CourierOrder[], allOrders: CourierOrder[] = orders) {
  const duplicateNos = new Set<string>();
  const seen = new Set<string>();
  for (const order of allOrders) {
    const id = order.orderNo?.trim().toUpperCase();
    if (id && seen.has(id)) duplicateNos.add(id);
    if (id) seen.add(id);
  }
  const sum = (stage: CourierStage): number | null => {
    let result = 0;
    for (const order of orders.filter(o => courierStage(o.status) === stage)) {
      if (!order.orderNo?.trim() || duplicateNos.has(order.orderNo.trim().toUpperCase()) || !validPoisha(order.codCollectablePoisha)) return null;
      result += order.codCollectablePoisha;
      if (!Number.isSafeInteger(result)) return null;
    }
    return result;
  };
  return { delivered: sum('delivered'), transit: sum('transit'), deliveredCount: orders.filter(o => courierStage(o.status) === 'delivered').length, transitCount: orders.filter(o => courierStage(o.status) === 'transit').length };
}
