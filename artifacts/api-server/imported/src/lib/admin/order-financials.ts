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
}

export interface OrderFinancialSummary {
  sales: {
    totalProductSalesPoisha: Poisha;
    productDiscountPoisha: Poisha;
    couponDiscountPoisha: Poisha;
    totalDiscountPoisha: Poisha;
    netProductSalesPoisha: Poisha;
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
  };
  profit: {
    grossMarginPoisha: Poisha;
    grossProfitPoisha: Poisha;
    estimatedNetProfitPoisha: Poisha;
    actualNetProfitPoisha: Poisha | null;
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

export function computeOrderFinancials(input: OrderFinancialInput): OrderFinancialSummary {
  const { order, lines, courier } = input;

  const lineSums = {
    units: sum(lines.map((l) => l.quantity)),
    cost: sum(lines.map((l) => l.supplierCostPoisha * l.quantity)),
    payable: sum(lines.map((l) => l.supplierPayablePoisha * l.quantity)),
    margin: sum(lines.map((l) => l.platformMarginPoisha * l.quantity)),
    promo: sum(lines.map((l) => l.promoDiscountPoisha)),
  };

  const totalDiscountPoisha = order.productDiscountPoisha + order.couponDiscountPoisha;
  const netProductSalesPoisha = Math.max(0, order.subtotalPoisha - totalDiscountPoisha);
  const totalPayablePoisha = order.totalPayablePoisha;
  const paidPoisha = Math.min(order.advancePaidPoisha, totalPayablePoisha);

  const estimatedCourierExpense =
    courier.estimatedCostPoisha + courier.returnChargePoisha + courier.additionalChargePoisha;
  const actualCourierExpense =
    courier.actualFeePoisha === null
      ? null
      : courier.actualFeePoisha + courier.returnChargePoisha + courier.additionalChargePoisha;

  const tax = taxProvisionPoisha(netProductSalesPoisha, lineSums.payable, input.taxProvisionBp);

  // Delivery charge and additional charge are revenue the platform collected; the courier
  // expense is subtracted exactly once (estimate or actual), never both at the same time.
  const revenue = netProductSalesPoisha + order.deliveryChargePoisha + order.additionalChargePoisha;
  const fixedExpenses = input.packagingCostPoisha + tax + input.platformExpensePoisha;

  const estimatedNetProfitPoisha = Math.round(
    revenue - lineSums.payable - (estimatedCourierExpense ?? 0) - fixedExpenses
  );
  const actualNetProfitPoisha =
    actualCourierExpense === null
      ? null
      : Math.round(revenue - lineSums.payable - actualCourierExpense - fixedExpenses);

  const marginBp = (profit: number) =>
    revenue > 0 ? Math.round((profit * 10000) / revenue) : 0;

  return {
    sales: {
      totalProductSalesPoisha: order.subtotalPoisha,
      productDiscountPoisha: order.productDiscountPoisha,
      couponDiscountPoisha: order.couponDiscountPoisha,
      totalDiscountPoisha,
      netProductSalesPoisha,
    },
    supplier: {
      totalSupplierUnits: lineSums.units,
      totalSupplierCostPoisha: lineSums.cost,
      totalSupplierPayablePoisha: lineSums.payable,
      totalSupplierProfitPoisha: Math.max(0, lineSums.payable - lineSums.cost),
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
    },
    profit: {
      grossMarginPoisha: lineSums.margin,
      grossProfitPoisha: netProductSalesPoisha - lineSums.payable,
      estimatedNetProfitPoisha,
      actualNetProfitPoisha,
      estimatedMarginBp: marginBp(estimatedNetProfitPoisha),
      actualMarginBp: actualNetProfitPoisha === null ? null : marginBp(actualNetProfitPoisha),
    },
  };
}
