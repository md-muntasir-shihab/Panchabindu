// src/lib/vendor/vendor-commission-core.ts
// Pure, dependency-free builder for the per-product vendor commission ledger.
//
// WHY A PURE CORE:
//   The commission history is money-facing audit evidence. Keeping the maths in
//   a module that imports nothing (no db, no clock, no IO) means every rule below
//   is replayable in a unit test: given these snapshots, this is the exact figure
//   a vendor sees and the exact figure an accountant reconciles.
//
// SECURITY CONTRACT (Rule A1/A2, mirrors vendor-workspace-service.ts):
//   Commission = what the platform kept on a line (line sale value − vendor
//   payable), derived from the immutable order-line snapshot. Platform profit,
//   platform cost and every other vendor's data never enter this module.
//
// MONEY CONTRACT:
//   Every amount is an integer poisha. Nothing here divides by 100.

export type CommissionEscrowStage = 'pending' | 'locked' | 'available' | 'reversed';

export interface CommissionOrderSource {
  id: string;
  orderNo: string;
  status: string;
  paymentStatus: string;
  createdAt: string;
}

export interface CommissionOrderLineSource {
  orderId: string;
  productId: string;
  variantId: string;
  vendorId: string;
  productNameBn: string;
  productNameEn?: string;
  variantTitleBn: string;
  variantTitleEn?: string;
  publicSku: string;
  quantity: number;
  snapSupplierCostPoisha: number;
  snapSupplierPayablePoisha: number;
  snapPlatformMarginPoisha: number;
  snapUnitSalePricePoisha: number;
  lineSubtotalPoisha: number;
  lineDiscountPoisha?: number;
  lineNetPlatformMarginPoisha?: number;
}

export interface CommissionLedgerSource {
  id: string;
  vendorId: string;
  orderNo: string | null;
  entryType: string;
  escrowBucket: string;
  amountPoisha: number;
  createdAt: string;
  deliveredAt?: string | null;
  maturesAt?: string | null;
}

export interface CommissionPayoutSource {
  payoutId: string;
  vendorId: string;
  status: string;
  requestedAmountPoisha: number;
  requestedAt: string;
  resolvedAt: string | null;
  paymentTrxId?: string | null;
}

export interface CommissionReturnSource {
  returnId: string;
  vendorId: string;
  orderNo: string;
  faultType: string;
  quantity: number;
  vendorDebitPoisha: number;
  createdAt: string;
}

export interface CommissionHistorySource {
  orders: CommissionOrderSource[];
  orderLines: CommissionOrderLineSource[];
  ledgerEntries: CommissionLedgerSource[];
  payouts: CommissionPayoutSource[];
  returns: CommissionReturnSource[];
}

export interface VendorCommissionEntryDTO {
  /** Stable per-line key: orderNo + variantId. */
  entryId: string;
  vendorId?: string;
  orderNo: string;
  orderStatus: string;
  paymentStatus: string;
  /** When the customer placed the order — the date a vendor files the row under. */
  orderedAt: string;
  deliveredAt: string | null;
  productId: string;
  productNameBn: string;
  productNameEn: string;
  variantId: string;
  variantTitleBn: string;
  variantTitleEn: string;
  publicSku: string;
  quantity: number;
  /** Snapshot taken at checkout: historical prices are never re-priced. */
  unitSalePricePoisha: number;
  unitPlatformFeePoisha: number;
  lineSubtotalPoisha: number;
  lineDiscountPoisha: number;
  netSalePoisha: number;
  /** Commission charged on the line, rounded to basis points of the unit sale price. */
  commissionBp: number;
  /** Commission actually kept after any promo discount ate into the margin. */
  effectiveCommissionBp: number;
  commissionPoisha: number;
  /** What the platform owes the vendor for the line (after return debits). */
  payablePoisha: number;
  grossPayablePoisha: number;
  returnedQuantity: number;
  returnDebitPoisha: number;
  returnFaultBn: string | null;
  vendorCostPoisha: number;
  escrowStage: CommissionEscrowStage;
  escrowBucket: string | null;
  escrowLedgerEntryId: string | null;
  maturesAt: string | null;
  /** Paid payouts that consumed this order's matured escrow, oldest first. */
  payoutIds: string[];
  settledPoisha: number;
  settledAt: string | null;
}

export interface VendorCommissionTotalsDTO {
  entries: number;
  units: number;
  grossSalePoisha: number;
  discountPoisha: number;
  netSalePoisha: number;
  commissionPoisha: number;
  effectiveCommissionBp: number;
  payablePoisha: number;
  settledPoisha: number;
  unsettledPoisha: number;
  returnDebitPoisha: number;
  firstOrderAt: string | null;
  lastOrderAt: string | null;
}

export interface VendorCommissionMonthDTO {
  /** YYYY-MM bucket. */
  month: string;
  entries: number;
  units: number;
  netSalePoisha: number;
  commissionPoisha: number;
  payablePoisha: number;
  settledPoisha: number;
}

export interface VendorCommissionProductDTO {
  productId: string;
  productNameBn: string;
  productNameEn: string;
  publicSku: string;
  units: number;
  netSalePoisha: number;
  commissionPoisha: number;
  payablePoisha: number;
  lastOrderedAt: string;
}

export interface VendorCommissionHistoryDTO {
  generatedAt: string;
  entries: VendorCommissionEntryDTO[];
  totals: VendorCommissionTotalsDTO;
  months: VendorCommissionMonthDTO[];
  products: VendorCommissionProductDTO[];
  /** True when the row cap hid older lines; totals still cover every match. */
  truncated: boolean;
}

export interface CommissionHistoryFilters {
  from?: string | null;
  to?: string | null;
  productId?: string | null;
  orderNo?: string | null;
  stage?: CommissionEscrowStage[] | null;
  /** Free text over order no, product name, variant title and SKU. */
  search?: string | null;
  /** Row cap on the returned `entries`; totals always cover every match. */
  limit?: number;
}

export const DEFAULT_COMMISSION_LIMIT = 200;
export const MAX_COMMISSION_LIMIT = 2000;

const POSITIVE_EARNING_TYPES = new Set([
  'EARNING_PENDING',
  'EARNING_LOCKED',
  'EARNING_MATURED',
]);

/** Rounds a commission to basis points; keeps the integer-poisha contract. */
export function commissionBpOf(commissionPoisha: number, salePoisha: number): number {
  if (!Number.isFinite(commissionPoisha) || !Number.isFinite(salePoisha) || salePoisha <= 0) {
    return 0;
  }
  return Math.round((commissionPoisha * 10_000) / salePoisha);
}

/** Proportional integer split that always sums back to `total`. */
export function allocateProportionally(total: number, weights: number[]): number[] {
  if (weights.length === 0) return [];
  const weightSum = weights.reduce((sum, w) => sum + Math.max(0, w), 0);
  if (weightSum <= 0 || total === 0) return weights.map(() => 0);

  const sign = total < 0 ? -1 : 1;
  const magnitude = Math.abs(total);
  const raw = weights.map((w) => (magnitude * Math.max(0, w)) / weightSum);
  const floors = raw.map((value) => Math.floor(value));
  let remainder = magnitude - floors.reduce((sum, value) => sum + value, 0);

  // Hand the rounding crumbs to the largest fractional parts so nothing vanishes.
  const order = raw
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (let i = 0; i < order.length && remainder > 0; i += 1) {
    floors[order[i].index] += 1;
    remainder -= 1;
  }
  return floors.map((value) => sign * value);
}

const REVERSED_ORDER_STATUSES = new Set(['cancelled', 'canceled', 'returned', 'refunded']);

interface OrderEscrowState {
  stage: CommissionEscrowStage;
  bucket: string | null;
  ledgerEntryId: string | null;
  deliveredAt: string | null;
  maturesAt: string | null;
  /** Vendor payable that has actually matured into the withdrawable bucket. */
  availablePoisha: number;
  maturedAt: string | null;
}

/**
 * Resolves one order's escrow state from its ledger trail.
 *
 * The ledger is append-only and posts compensating offsets (pending −X when a
 * parcel is delivered, locked −Y on maturity), so only the *positive* EARNING_*
 * rows describe a stage. Maturity is taken from the latest positive row, which
 * carries both `deliveredAt` and `maturesAt`.
 */
export function resolveOrderEscrowState(
  order: CommissionOrderSource,
  ledgerEntries: CommissionLedgerSource[]
): OrderEscrowState {
  const earnings = ledgerEntries.filter(
    (entry) => POSITIVE_EARNING_TYPES.has(entry.entryType) && entry.amountPoisha > 0
  );
  const matured = earnings.filter((entry) => entry.entryType === 'EARNING_MATURED');
  const locked = earnings.filter((entry) => entry.entryType === 'EARNING_LOCKED');
  const pending = earnings.filter((entry) => entry.entryType === 'EARNING_PENDING');

  const latest = (rows: CommissionLedgerSource[]) =>
    [...rows].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1) ?? null;

  const maturedRow = latest(matured);
  const lockedRow = latest(locked);
  const pendingRow = latest(pending);

  // On a 'returned' order where the vendor is NOT at fault (e.g. WAREHOUSE_PACKAGING_FAULT
  // or COURIER_NEGLIGENCE), the vendor retains positive net earnings in the ledger and must
  // not be forced to stage='reversed' / payablePoisha=0 (REG-007).
  const netOrderLedgerEarnings = ledgerEntries
    .filter((entry) => !['PAYOUT_HOLD', 'PAYOUT_HOLD_RELEASE', 'PAYOUT_DISBURSED'].includes(entry.entryType))
    .reduce((sum, entry) => sum + entry.amountPoisha, 0);
  const isOrderReversed =
    order.status === 'cancelled' ||
    order.status === 'canceled' ||
    order.status === 'refunded' ||
    (order.status === 'returned' && netOrderLedgerEarnings <= 0);

  if (isOrderReversed) {
    const anchor = maturedRow ?? lockedRow ?? pendingRow;
    return {
      stage: 'reversed',
      bucket: 'reversed',
      ledgerEntryId: anchor?.id ?? null,
      deliveredAt: anchor?.deliveredAt ?? null,
      maturesAt: anchor?.maturesAt ?? null,
      availablePoisha: 0,
      maturedAt: null,
    };
  }

  if (maturedRow) {
    const availablePoisha = matured.reduce((sum, entry) => sum + entry.amountPoisha, 0);
    const totalLockedGross = locked.reduce((sum, entry) => sum + entry.amountPoisha, 0);
    const remainingLockedPoisha = ledgerEntries
      .filter((entry) => entry.escrowBucket === 'locked')
      .reduce((sum, entry) => sum + entry.amountPoisha, 0);
    const isPartiallyUnlocked =
      lockedRow !== null && remainingLockedPoisha > 0 && availablePoisha < totalLockedGross;

    if (isPartiallyUnlocked) {
      return {
        stage: 'locked',
        bucket: 'locked',
        ledgerEntryId: lockedRow.id,
        deliveredAt: lockedRow.deliveredAt ?? maturedRow.deliveredAt ?? null,
        maturesAt: lockedRow.maturesAt ?? maturedRow.maturesAt ?? null,
        availablePoisha,
        maturedAt: maturedRow.createdAt,
      };
    }

    return {
      stage: 'available',
      bucket: 'available',
      ledgerEntryId: maturedRow.id,
      deliveredAt: maturedRow.deliveredAt ?? lockedRow?.deliveredAt ?? null,
      maturesAt: maturedRow.maturesAt ?? lockedRow?.maturesAt ?? null,
      availablePoisha,
      maturedAt: maturedRow.createdAt,
    };
  }

  if (lockedRow) {
    return {
      stage: 'locked',
      bucket: 'locked',
      ledgerEntryId: lockedRow.id,
      deliveredAt: lockedRow.deliveredAt ?? null,
      maturesAt: lockedRow.maturesAt ?? null,
      availablePoisha: 0,
      maturedAt: null,
    };
  }

  if (pendingRow) {
    return {
      stage: 'pending',
      bucket: 'pending',
      ledgerEntryId: pendingRow.id,
      deliveredAt: null,
      maturesAt: null,
      availablePoisha: 0,
      maturedAt: null,
    };
  }

  // No ledger trail yet (older seed rows, or an order placed but never packed).
  // Fall back to the order's own life cycle rather than inventing a maturity date.
  return {
    stage: order.status === 'delivered' ? 'locked' : 'pending',
    bucket: null,
    ledgerEntryId: null,
    deliveredAt: null,
    maturesAt: null,
    availablePoisha: 0,
    maturedAt: null,
  };
}

interface SettlementState {
  settledPoisha: number;
  payoutIds: string[];
  settledAt: string | null;
}

/**
 * FIFO settlement attribution.
 *
 * The ledger never tags a payout against a specific order, so we replay it the
 * way an accountant reads a statement: matured earnings become withdrawable in
 * maturity order, and each *paid* payout consumes the oldest matured balance
 * first. The result is an honest "this line's money left in payout X" trail —
 * unmatured or unpaid money is never claimed as settled.
 */
export function attributePayoutsToOrders(
  maturedByOrder: Map<string, { availablePoisha: number; maturedAt: string | null }>,
  paidPayouts: Array<{ payoutId: string; requestedAmountPoisha: number; settledAt: string }>
): Map<string, SettlementState> {
  const queue = [...maturedByOrder.entries()]
    .filter(([, value]) => value.availablePoisha > 0)
    .map(([orderNo, value]) => ({
      orderNo,
      remaining: value.availablePoisha,
      maturedAt: value.maturedAt ?? '',
    }))
    .sort((a, b) => a.maturedAt.localeCompare(b.maturedAt));

  const settlements = new Map<string, SettlementState>();
  let cursor = 0;

  for (const payout of [...paidPayouts].sort((a, b) => a.settledAt.localeCompare(b.settledAt))) {
    let amount = Math.max(0, payout.requestedAmountPoisha);
    const settledAt = payout.settledAt;

    while (amount > 0 && cursor < queue.length) {
      const current = queue[cursor];
      if (current.maturedAt && current.maturedAt > settledAt) break;
      if (current.remaining <= 0) {
        cursor += 1;
        continue;
      }
      const take = Math.min(amount, current.remaining);
      current.remaining -= take;
      amount -= take;

      const existing = settlements.get(current.orderNo) ?? {
        settledPoisha: 0,
        payoutIds: [],
        settledAt: null,
      };
      existing.settledPoisha += take;
      if (!existing.payoutIds.includes(payout.payoutId)) {
        existing.payoutIds.push(payout.payoutId);
      }
      existing.settledAt = settledAt;
      settlements.set(current.orderNo, existing);

      if (current.remaining <= 0) cursor += 1;
    }
  }

  return settlements;
}

function normaliseLimit(limit: number | null | undefined): number {
  if (!Number.isFinite(limit ?? NaN)) return DEFAULT_COMMISSION_LIMIT;
  const value = Math.trunc(limit as number);
  if (value <= 0) return DEFAULT_COMMISSION_LIMIT;
  return Math.min(value, MAX_COMMISSION_LIMIT);
}

function matchesDateWindow(iso: string, from?: string | null, to?: string | null): boolean {
  if (!iso) return !from && !to;
  if (from && iso.slice(0, 10) < from.slice(0, 10)) return false;
  if (to && iso.slice(0, 10) > to.slice(0, 10)) return false;
  return true;
}

function searchBlob(entry: VendorCommissionEntryDTO): string {
  return [
    entry.orderNo,
    entry.productNameBn,
    entry.productNameEn,
    entry.variantTitleBn,
    entry.variantTitleEn,
    entry.publicSku,
  ]
    .join(' ')
    .toLowerCase();
}

/**
 * Builds the full commission history for ONE vendor (or every vendor when
 * `vendorId` is omitted, which the admin surface uses).
 */
export function buildCommissionHistory(
  source: CommissionHistorySource,
  options: {
    vendorId?: string | null;
    filters?: CommissionHistoryFilters;
    generatedAt: string;
    includeVendorId?: boolean;
  }
): VendorCommissionHistoryDTO {
  const filters = options.filters ?? {};
  const vendorFilter = options.vendorId ?? null;
  // Admin reads every vendor and therefore needs the tenant key; the vendor view
  // drops it on purpose (same rule as the rest of the vendor DTO surface).
  const includeVendorId = options.includeVendorId ?? !vendorFilter;

  const ordersById = new Map(source.orders.map((order) => [order.id, order]));
  const ordersByNo = new Map(
    source.orders.map((order) => [order.orderNo.trim().toUpperCase(), order])
  );
  const lines = source.orderLines.filter(
    (line) => !vendorFilter || line.vendorId === vendorFilter
  );

  const ledgerByVendorOrder = new Map<string, CommissionLedgerSource[]>();
  const ledgerKey = (vendorId: string, orderNo: string) => `${vendorId}\u0000${orderNo}`;
  for (const entry of source.ledgerEntries) {
    if (!entry.orderNo) continue;
    if (vendorFilter && entry.vendorId !== vendorFilter) continue;
    const key = ledgerKey(entry.vendorId, entry.orderNo.trim().toUpperCase());
    const bucket = ledgerByVendorOrder.get(key);
    if (bucket) bucket.push(entry);
    else ledgerByVendorOrder.set(key, [entry]);
  }

  const escrowByOrder = new Map<string, OrderEscrowState>();
  const maturedByOrder = new Map<string, { availablePoisha: number; maturedAt: string | null }>();
  for (const [key, entries] of ledgerByVendorOrder) {
    const [vendorId, orderNo] = key.split('\u0000');
    const order = ordersByNo.get(orderNo);
    const state = resolveOrderEscrowState(
      order ?? { id: '', orderNo, status: 'unknown', paymentStatus: '', createdAt: '' },
      entries
    );
    escrowByOrder.set(key, state);
    if (state.availablePoisha > 0) {
      maturedByOrder.set(`${vendorId}\u0000${orderNo}`, {
        availablePoisha: state.availablePoisha,
        maturedAt: state.maturedAt,
      });
    }
  }

  const paidPayouts = source.payouts
    .filter((payout) => (!vendorFilter || payout.vendorId === vendorFilter) && payout.status === 'paid')
    .map((payout) => ({
      payoutId: payout.payoutId,
      requestedAmountPoisha: payout.requestedAmountPoisha,
      settledAt: payout.resolvedAt ?? payout.requestedAt,
      vendorId: payout.vendorId,
    }));

  // Settlement is per vendor, so replay it once per vendor present in the data.
  const settlementsByVendor = new Map<string, Map<string, SettlementState>>();
  const vendorIds = [...new Set(lines.map((line) => line.vendorId))];
  for (const vendorId of vendorIds) {
    const vendorMatured = new Map<string, { availablePoisha: number; maturedAt: string | null }>();
    for (const [key, value] of maturedByOrder) {
      const [entryVendorId, orderNo] = key.split('\u0000');
      if (entryVendorId === vendorId) vendorMatured.set(orderNo, value);
    }
    settlementsByVendor.set(
      vendorId,
      attributePayoutsToOrders(
        vendorMatured,
        paidPayouts.filter((payout) => payout.vendorId === vendorId)
      )
    );
  }

  const returnsByVendorOrder = new Map<string, CommissionReturnSource[]>();
  for (const row of source.returns) {
    if (vendorFilter && row.vendorId !== vendorFilter) continue;
    const key = ledgerKey(row.vendorId, row.orderNo.trim().toUpperCase());
    const bucket = returnsByVendorOrder.get(key);
    if (bucket) bucket.push(row);
    else returnsByVendorOrder.set(key, [row]);
  }

  // Lines are grouped per order so order-level facts (settlement, return debit,
  // escrow state) split across that order's lines without double counting.
  const linesByVendorOrder = new Map<string, CommissionOrderLineSource[]>();
  for (const line of lines) {
    const order = ordersById.get(line.orderId);
    if (!order) continue;
    const key = ledgerKey(line.vendorId, order.orderNo.trim().toUpperCase());
    const bucket = linesByVendorOrder.get(key);
    if (bucket) bucket.push(line);
    else linesByVendorOrder.set(key, [line]);
  }

  const built: VendorCommissionEntryDTO[] = [];

  for (const [key, orderLines] of linesByVendorOrder) {
    const [vendorId, orderNoKey] = key.split('\u0000');
    const order = ordersByNo.get(orderNoKey);
    if (!order) continue;

    const escrow = escrowByOrder.get(key) ?? resolveOrderEscrowState(order, []);
    const settlement = settlementsByVendor.get(vendorId)?.get(orderNoKey) ?? null;
    const orderReturns = returnsByVendorOrder.get(key) ?? [];

    const payables = orderLines.map((line) => line.snapSupplierPayablePoisha * line.quantity);
    const settledShares = settlement
      ? allocateProportionally(settlement.settledPoisha, payables)
      : payables.map(() => 0);
    const debitShares = orderReturns.length
      ? allocateProportionally(
          orderReturns.reduce((sum, row) => sum + row.vendorDebitPoisha, 0),
          payables
        )
      : payables.map(() => 0);
    const returnedShares = orderReturns.length
      ? allocateProportionally(
          orderReturns.reduce((sum, row) => sum + row.quantity, 0),
          orderLines.map((line) => line.quantity)
        )
      : orderLines.map(() => 0);

    orderLines.forEach((line, index) => {
      const quantity = line.quantity;
      const isReversed = escrow.stage === 'reversed';
      const lineSubtotal = line.lineSubtotalPoisha;
      const lineDiscount = Math.max(0, line.lineDiscountPoisha ?? 0);
      const netSale = isReversed ? 0 : Math.max(0, lineSubtotal - lineDiscount);
      const rawCommission = Math.max(
        0,
        line.lineNetPlatformMarginPoisha ??
          Math.max(0, line.snapPlatformMarginPoisha * quantity - lineDiscount)
      );
      const commission = isReversed ? 0 : rawCommission;
      const grossPayable = payables[index];
      const returnDebit = Math.min(grossPayable, debitShares[index] ?? 0);
      const payable = isReversed ? 0 : Math.max(0, grossPayable - returnDebit);

      built.push({
        entryId: `${orderNoKey}:${line.variantId}`,
        ...(includeVendorId ? { vendorId } : {}),
        orderNo: order.orderNo,
        orderStatus: order.status,
        paymentStatus: order.paymentStatus,
        orderedAt: order.createdAt,
        deliveredAt: escrow.deliveredAt,
        productId: line.productId,
        productNameBn: line.productNameBn,
        productNameEn: line.productNameEn || line.productNameBn,
        variantId: line.variantId,
        variantTitleBn: line.variantTitleBn,
        variantTitleEn: line.variantTitleEn || line.variantTitleBn,
        publicSku: line.publicSku,
        quantity,
        unitSalePricePoisha: line.snapUnitSalePricePoisha,
        unitPlatformFeePoisha: line.snapPlatformMarginPoisha,
        lineSubtotalPoisha: lineSubtotal,
        lineDiscountPoisha: isReversed ? 0 : lineDiscount,
        netSalePoisha: netSale,
        commissionBp: commissionBpOf(line.snapPlatformMarginPoisha, line.snapUnitSalePricePoisha),
        effectiveCommissionBp: isReversed ? 0 : commissionBpOf(commission, netSale),
        commissionPoisha: commission,
        payablePoisha: payable,
        grossPayablePoisha: grossPayable,
        returnedQuantity: returnedShares[index] ?? 0,
        returnDebitPoisha: returnDebit,
        returnFaultBn: orderReturns.find((row) => row.vendorDebitPoisha > 0)?.faultType ?? null,
        vendorCostPoisha: line.snapSupplierCostPoisha * quantity,
        escrowStage: escrow.stage,
        escrowBucket: escrow.bucket,
        escrowLedgerEntryId: escrow.ledgerEntryId,
        maturesAt: escrow.maturesAt,
        payoutIds: settlement?.payoutIds ?? [],
        // A later return clawback can shrink the payable below what already left
        // in a payout; the row then reports the payable as settled and the
        // remainder lives in the escrow clawback balance, never as a negative.
        settledPoisha: Math.min(payable, settledShares[index] ?? 0),
        settledAt: isReversed ? null : (settlement?.settledAt ?? null),
      });
    });
  }

  const filtered = built
    .filter((entry) => matchesDateWindow(entry.orderedAt, filters.from, filters.to))
    .filter((entry) => (filters.productId ? entry.productId === filters.productId : true))
    .filter((entry) =>
      filters.orderNo
        ? entry.orderNo.toLowerCase().includes(filters.orderNo.trim().toLowerCase())
        : true
    )
    .filter((entry) =>
      filters.stage && filters.stage.length > 0 ? filters.stage.includes(entry.escrowStage) : true
    )
    .filter((entry) => {
      const needle = (filters.search ?? '').trim().toLowerCase();
      return needle ? searchBlob(entry).includes(needle) : true;
    })
    .sort(
      (a, b) =>
        b.orderedAt.localeCompare(a.orderedAt) ||
        a.orderNo.localeCompare(b.orderNo) ||
        a.publicSku.localeCompare(b.publicSku)
    );

  const totals: VendorCommissionTotalsDTO = {
    entries: filtered.length,
    units: filtered.reduce((sum, entry) => sum + entry.quantity, 0),
    grossSalePoisha: filtered.reduce((sum, entry) => sum + entry.lineSubtotalPoisha, 0),
    discountPoisha: filtered.reduce((sum, entry) => sum + entry.lineDiscountPoisha, 0),
    netSalePoisha: filtered.reduce((sum, entry) => sum + entry.netSalePoisha, 0),
    commissionPoisha: filtered.reduce((sum, entry) => sum + entry.commissionPoisha, 0),
    effectiveCommissionBp: 0,
    payablePoisha: filtered.reduce((sum, entry) => sum + entry.payablePoisha, 0),
    settledPoisha: filtered.reduce((sum, entry) => sum + entry.settledPoisha, 0),
    unsettledPoisha: 0,
    returnDebitPoisha: filtered.reduce((sum, entry) => sum + entry.returnDebitPoisha, 0),
    firstOrderAt: filtered.at(-1)?.orderedAt ?? null,
    lastOrderAt: filtered[0]?.orderedAt ?? null,
  };
  totals.effectiveCommissionBp = commissionBpOf(totals.commissionPoisha, totals.netSalePoisha);
  totals.unsettledPoisha = Math.max(0, totals.payablePoisha - totals.settledPoisha);

  const monthMap = new Map<string, VendorCommissionMonthDTO>();
  for (const entry of filtered) {
    const month = entry.orderedAt.slice(0, 7);
    const row =
      monthMap.get(month) ??
      ({
        month,
        entries: 0,
        units: 0,
        netSalePoisha: 0,
        commissionPoisha: 0,
        payablePoisha: 0,
        settledPoisha: 0,
      } satisfies VendorCommissionMonthDTO);
    row.entries += 1;
    row.units += entry.quantity;
    row.netSalePoisha += entry.netSalePoisha;
    row.commissionPoisha += entry.commissionPoisha;
    row.payablePoisha += entry.payablePoisha;
    row.settledPoisha += entry.settledPoisha;
    monthMap.set(month, row);
  }
  const months = [...monthMap.values()].sort((a, b) => b.month.localeCompare(a.month));

  const productMap = new Map<string, VendorCommissionProductDTO>();
  for (const entry of filtered) {
    const row =
      productMap.get(entry.productId) ??
      ({
        productId: entry.productId,
        productNameBn: entry.productNameBn,
        productNameEn: entry.productNameEn,
        publicSku: entry.publicSku,
        units: 0,
        netSalePoisha: 0,
        commissionPoisha: 0,
        payablePoisha: 0,
        lastOrderedAt: entry.orderedAt,
      } satisfies VendorCommissionProductDTO);
    row.units += entry.quantity;
    row.netSalePoisha += entry.netSalePoisha;
    row.commissionPoisha += entry.commissionPoisha;
    row.payablePoisha += entry.payablePoisha;
    if (entry.orderedAt > row.lastOrderedAt) row.lastOrderedAt = entry.orderedAt;
    productMap.set(entry.productId, row);
  }
  const products = [...productMap.values()].sort(
    (a, b) => b.payablePoisha - a.payablePoisha || a.productNameBn.localeCompare(b.productNameBn)
  );

  const limit = normaliseLimit(filters.limit);

  return {
    generatedAt: options.generatedAt,
    entries: filtered.slice(0, limit),
    totals,
    months,
    products,
    truncated: filtered.length > limit,
  };
}
