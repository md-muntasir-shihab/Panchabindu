/**
 * Single source of truth for the per-order ledger printed on Page 2.
 *
 * Every figure here is computed once from the order snapshot, so the PDF, the workspace
 * response and any future export cannot disagree. Estimated and actual amounts are separate
 * fields: an estimate is never presented as an actual transaction.
 */

import { applyBasisPointsHalfUp } from '../money';

export type Poisha = number;

export interface OrderFinancialLineInput {
  quantity: number;
  /** Supplier cost per unit (immutable order-line snapshot). */
  supplierCostPoisha: Poisha;
  /** What the platform pays the vendor per unit (cost + vendor profit). */
  supplierPayablePoisha: Poisha;
  /** Platform margin per unit before promo allocation. */
  platformMarginPoisha: Poisha;
  /** Sale price per unit before line discount. */
  unitSalePricePoisha: Poisha;
  /** Line subtotal (unit price x quantity). */
  lineSubtotalPoisha: Poisha;
  /** This line's share of the order promo/coupon discount. */
  promoDiscountPoisha: Poisha;
}

export interface OrderFinancialInput {
  order: {
    subtotalPoisha: Poisha;
    productDiscountPoisha: Poisha;
    couponDiscountPoisha: Poisha;
    deliveryChargePoisha: Poisha;
    additionalChargePoisha: Poisha;
    totalPayablePoisha: Poisha;
    advancePaidPoisha: Poisha;
    codCollectablePoisha: Poisha;
  };
  lines: OrderFinancialLineInput[];
  courier: {
    /** What the customer is charged for delivery (= order.deliveryChargePoisha). */
    customerChargePoisha: Poisha;
    /** District-rate estimate for this parcel's actual weight. */
    estimatedCostPoisha: Poisha;
    /** Fee the courier actually deducted, only when a remittance exists. */
    actualFeePoisha: Poisha | null;
    returnChargePoisha: Poisha;
    additionalChargePoisha: Poisha;
    /** Verified gross COD collected from the customer, or null when not known. */
    codReceivedPoisha: Poisha | null;
    /** Net cash remitted by the courier; not gross customer collection. */
    codSettledPoisha: Poisha;
  };
  packagingCostPoisha: Poisha;
  /** VAT provision on retained margin, in basis points (500 = 5%). */
  taxProvisionBp: number;
  platformExpensePoisha: Poisha;
  /** Estimated courier COD fee in basis points (100 = 1%). Applied only to COD amount when no actual remittance exists. */
  courierCodFeeBp?: number;
  /** Estimated MFS cash-out / gateway fee in basis points (185 = 1.85%). Applied to MFS advance payments only. */
  mfsFeeBp?: number;
  /** Advance amount paid via MFS (bKash/Nagad/Rocket). Defaults to 0 when omitted. */
  mfsAdvancePoisha?: Poisha;
  /** Who bears promo/coupon discounts on this order. Defaults to 'company'. */
  discountBorneBy?: 'company' | 'vendor';
}

export interface OrderFinancialSummary {
  sales: {
    totalProductSalesPoisha: Poisha;
    productDiscountPoisha: Poisha;
    couponDiscountPoisha: Poisha;
    totalDiscountPoisha: Poisha;
    netProductSalesPoisha: Poisha;
    discountBorneBy: 'company' | 'vendor';
  };
  supplier: {
    totalSupplierUnits: number;
    totalSupplierCostPoisha: Poisha;
    totalSupplierPayablePoisha: Poisha;
    totalSupplierProfitPoisha: Poisha;
    totalPlatformMarginPoisha: Poisha;
    totalPromoDiscountPoisha: Poisha;
  };
  customer: {
    totalPayablePoisha: Poisha;
    advancePaidPoisha: Poisha;
    paidPoisha: Poisha;
    codCollectablePoisha: Poisha;
    codReceivedPoisha: Poisha | null;
    outstandingPoisha: Poisha | null;
  };
  courier: {
    customerChargePoisha: Poisha;
    estimatedCostPoisha: Poisha;
    actualCostPoisha: Poisha | null;
    deliverySubsidyPoisha: Poisha;
    returnChargePoisha: Poisha;
    additionalChargePoisha: Poisha;
    estimatedCodFeePoisha: Poisha;
    codFeeBp: number;
    totalEstimatedExpensePoisha: Poisha;
    totalActualExpensePoisha: Poisha | null;
    codReceivablePoisha: Poisha;
    codReceivedPoisha: Poisha | null;
    codSettledPoisha: Poisha;
  };
  expenses: {
    packagingCostPoisha: Poisha;
    taxProvisionPoisha: Poisha;
    platformExpensePoisha: Poisha;
    mfsFeePoisha: Poisha;
    mfsFeeBp: number;
    codFeePoisha: Poisha;
    totalEstimatedExpensesPoisha: Poisha;
  };
  profit: {
    grossMarginPoisha: Poisha;
    grossProfitPoisha: Poisha;
    estimatedNetProfitPoisha: Poisha;
    actualNetProfitPoisha: Poisha | null;
    netCashReconciliationPoisha: Poisha;
    estimatedMarginBp: number;
    actualMarginBp: number | null;
  };
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/**
 * Tax is charged on the retained margin (net product sales minus supplier payable), never on
 * the promo discount the platform already gave away, and it is floored at zero.
 */
function taxProvisionPoisha(netProductSales: Poisha, supplierPayable: Poisha, bp: number): number {
  const taxable = Math.max(0, netProductSales - supplierPayable);
  return applyBasisPointsHalfUp(taxable, bp);
}

function clampFeeBp(bp: number | undefined): number {
  if (bp == null || !Number.isFinite(bp)) return 0;
  return Math.max(0, Math.min(1500, Math.round(bp)));
}

export function computeOrderFinancials(input: OrderFinancialInput): OrderFinancialSummary {
  const { order, lines, courier } = input;

  const lineSums = {
    units: sum(lines.map((l) => l.quantity)),
    cost: sum(lines.map((l) => l.supplierCostPoisha * l.quantity)),
    payable: sum(lines.map((l) => l.supplierPayablePoisha * l.quantity)),
    margin: sum(lines.map((l) => l.platformMarginPoisha * l.quantity)),
    promo: sum(lines.map((l) => l.promoDiscountPoisha)),
  };

  const discountBorneBy: 'company' | 'vendor' =
    input.discountBorneBy === 'vendor' ? 'vendor' : 'company';
  const totalDiscountPoisha = order.productDiscountPoisha + order.couponDiscountPoisha;
  const netProductSalesPoisha = Math.max(0, order.subtotalPoisha - totalDiscountPoisha);
  const totalPayablePoisha = order.totalPayablePoisha;
  const paidPoisha = Math.min(order.advancePaidPoisha, totalPayablePoisha);

  const effectiveSupplierPayable =
    discountBorneBy === 'vendor'
      ? Math.max(0, lineSums.payable - totalDiscountPoisha)
      : lineSums.payable;

  const codFeeBp = clampFeeBp(input.courierCodFeeBp);
  const mfsFeeBp = clampFeeBp(input.mfsFeeBp);
  const estimatedCodFeePoisha =
    order.codCollectablePoisha > 0 && codFeeBp > 0
      ? applyBasisPointsHalfUp(order.codCollectablePoisha, codFeeBp)
      : 0;
  const mfsAdvanceBase = Math.max(0, input.mfsAdvancePoisha ?? 0);
  const mfsFeePoisha =
    mfsAdvanceBase > 0 && mfsFeeBp > 0
      ? applyBasisPointsHalfUp(mfsAdvanceBase, mfsFeeBp)
      : 0;

  const estimatedCourierExpense =
    courier.estimatedCostPoisha + courier.returnChargePoisha + courier.additionalChargePoisha;
  // When an actual remittance fee exists, it already includes courier delivery + COD fees,
  // so estimatedCodFeePoisha is NEVER added on top of actualCourierExpense.
  const actualCourierExpense =
    courier.actualFeePoisha === null
      ? null
      : courier.actualFeePoisha + courier.returnChargePoisha + courier.additionalChargePoisha;

  const tax = taxProvisionPoisha(netProductSalesPoisha, effectiveSupplierPayable, input.taxProvisionBp);

  // Delivery charge and additional charge are revenue the platform collected; the courier
  // expense is subtracted exactly once (estimate or actual), never both at the same time.
  const revenue = netProductSalesPoisha + order.deliveryChargePoisha + order.additionalChargePoisha;
  const fixedExpenses = input.packagingCostPoisha + tax + input.platformExpensePoisha + mfsFeePoisha;
  const totalEstimatedExpensesPoisha = estimatedCourierExpense + estimatedCodFeePoisha + fixedExpenses;

  const estimatedNetProfitPoisha = Math.round(
    revenue - effectiveSupplierPayable - totalEstimatedExpensesPoisha
  );
  const actualNetProfitPoisha =
    actualCourierExpense === null
      ? null
      : Math.round(revenue - effectiveSupplierPayable - actualCourierExpense - fixedExpenses);

  // Net Cash Reconciliation = Total Receivable - Supplier Payable - Total Expenses
  const activeExpensesForRecon =
    actualCourierExpense === null
      ? totalEstimatedExpensesPoisha
      : actualCourierExpense + fixedExpenses;
  const netCashReconciliationPoisha = Math.round(
    totalPayablePoisha - effectiveSupplierPayable - activeExpensesForRecon
  );

  const marginBp = (profit: number) =>
    revenue > 0 ? Math.round((profit * 10000) / revenue) : 0;

  return {
    sales: {
      totalProductSalesPoisha: order.subtotalPoisha,
      productDiscountPoisha: order.productDiscountPoisha,
      couponDiscountPoisha: order.couponDiscountPoisha,
      totalDiscountPoisha,
      netProductSalesPoisha,
      discountBorneBy,
    },
    supplier: {
      totalSupplierUnits: lineSums.units,
      totalSupplierCostPoisha: lineSums.cost,
      totalSupplierPayablePoisha: effectiveSupplierPayable,
      totalSupplierProfitPoisha: Math.max(0, effectiveSupplierPayable - lineSums.cost),
      totalPlatformMarginPoisha: lineSums.margin,
      totalPromoDiscountPoisha: lineSums.promo,
    },
    customer: {
      totalPayablePoisha,
      advancePaidPoisha: order.advancePaidPoisha,
      paidPoisha,
      codCollectablePoisha: order.codCollectablePoisha,
      codReceivedPoisha: courier.codReceivedPoisha,
      outstandingPoisha: courier.codReceivedPoisha === null ? null : Math.max(0, totalPayablePoisha - paidPoisha - courier.codReceivedPoisha),
    },
    courier: {
      customerChargePoisha: courier.customerChargePoisha,
      estimatedCostPoisha: courier.estimatedCostPoisha,
      actualCostPoisha: courier.actualFeePoisha,
      deliverySubsidyPoisha: Math.max(0, estimatedCourierExpense - courier.customerChargePoisha),
      returnChargePoisha: courier.returnChargePoisha,
      additionalChargePoisha: courier.additionalChargePoisha,
      estimatedCodFeePoisha,
      codFeeBp,
      totalEstimatedExpensePoisha: estimatedCourierExpense,
      totalActualExpensePoisha: actualCourierExpense,
      codReceivablePoisha: order.codCollectablePoisha,
      codReceivedPoisha: courier.codReceivedPoisha,
      codSettledPoisha: courier.codSettledPoisha,
    },
    expenses: {
      packagingCostPoisha: input.packagingCostPoisha,
      taxProvisionPoisha: tax,
      platformExpensePoisha: input.platformExpensePoisha,
      mfsFeePoisha,
      mfsFeeBp,
      codFeePoisha: estimatedCodFeePoisha,
      totalEstimatedExpensesPoisha,
    },
    profit: {
      grossMarginPoisha: lineSums.margin,
      grossProfitPoisha: netProductSalesPoisha - effectiveSupplierPayable,
      estimatedNetProfitPoisha,
      actualNetProfitPoisha,
      netCashReconciliationPoisha,
      estimatedMarginBp: marginBp(estimatedNetProfitPoisha),
      actualMarginBp: actualNetProfitPoisha === null ? null : marginBp(actualNetProfitPoisha),
    },
  };
}
