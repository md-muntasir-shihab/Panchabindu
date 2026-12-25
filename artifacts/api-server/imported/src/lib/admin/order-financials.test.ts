import assert from 'node:assert/strict';
import test from 'node:test';
import { computeOrderFinancials, type OrderFinancialInput } from './order-financials';

const baseInput = (): OrderFinancialInput => ({
  order: {
    subtotalPoisha: 200000,
    productDiscountPoisha: 10000,
    couponDiscountPoisha: 5000,
    deliveryChargePoisha: 8000,
    additionalChargePoisha: 2000,
    totalPayablePoisha: 195000,
    advancePaidPoisha: 50000,
    codCollectablePoisha: 145000,
  },
  lines: [
    {
      quantity: 2,
      supplierCostPoisha: 50000,
      supplierPayablePoisha: 60000,
      platformMarginPoisha: 30000,
      unitSalePricePoisha: 100000,
      lineSubtotalPoisha: 200000,
      promoDiscountPoisha: 15000,
    },
  ],
  courier: {
    customerChargePoisha: 8000,
    estimatedCostPoisha: 11000,
    actualFeePoisha: null,
    returnChargePoisha: 0,
    additionalChargePoisha: 0,
    codReceivedPoisha: 0,
    codSettledPoisha: 0,
  },
  packagingCostPoisha: 1500,
  taxProvisionBp: 500,
  platformExpensePoisha: 0,
});

test('discounts are counted once and net sales never go negative', () => {
  const summary = computeOrderFinancials(baseInput());
  assert.equal(summary.sales.totalDiscountPoisha, 15000);
  assert.equal(summary.sales.netProductSalesPoisha, 185000);
  assert.equal(summary.expenses.taxProvisionPoisha, Math.round(((185000 - 120000) * 500) / 10000));
});

test('prompt discount is not subtracted a second time from profit', () => {
  const input = baseInput();
  const withoutPromo = computeOrderFinancials({
    ...input,
    order: { ...input.order, productDiscountPoisha: 0, couponDiscountPoisha: 0 },
    lines: [{ ...input.lines[0]!, promoDiscountPoisha: 0 }],
  });
  const withPromo = computeOrderFinancials(input);
  assert.equal(
    withoutPromo.profit.estimatedNetProfitPoisha - withPromo.profit.estimatedNetProfitPoisha,
    14250,
    'a ৳150 promo reduces profit by ৳142.50 (tax provision follows the margin), never by ৳300'
  );
});

test('estimated profit is used until a remittance exists, actual afterwards', () => {
  const estimated = computeOrderFinancials(baseInput());
  assert.equal(estimated.courier.actualCostPoisha, null);
  assert.equal(estimated.profit.actualNetProfitPoisha, null);
  assert.equal(estimated.courier.totalEstimatedExpensePoisha, 11000);
  // 185000 + 8000 + 2000 - 120000 - 11000 - (1500 + 3250 + 0)
  assert.equal(estimated.profit.estimatedNetProfitPoisha, 59250);

  const input = baseInput();
  input.courier.actualFeePoisha = 9000;
  const actual = computeOrderFinancials(input);
  assert.equal(actual.courier.totalActualExpensePoisha, 9000);
  assert.equal(actual.courier.totalEstimatedExpensePoisha, 11000);
  assert.equal(actual.profit.actualNetProfitPoisha, 61250);
  assert.equal(actual.profit.estimatedNetProfitPoisha, 59250, 'estimate must stay untouched');
});

test('return charge and additional courier charge land in the expense exactly once', () => {
  const input = baseInput();
  input.courier.actualFeePoisha = 9000;
  input.courier.returnChargePoisha = 4000;
  input.courier.additionalChargePoisha = 1000;
  const summary = computeOrderFinancials(input);
  assert.equal(summary.courier.totalActualExpensePoisha, 14000);
  assert.equal(summary.courier.totalEstimatedExpensePoisha, 16000);
});

test('COD receipt reduces the outstanding amount and stops at zero', () => {
  const input = baseInput();
  input.courier.codReceivedPoisha = 145000;
  assert.equal(computeOrderFinancials(input).customer.outstandingPoisha, 0);

  input.courier.codReceivedPoisha = 100000;
  assert.equal(computeOrderFinancials(input).customer.outstandingPoisha, 45000);
});

test('a loss-making courier cost produces a negative profit, not a clamped zero', () => {
  const input = baseInput();
  input.courier.actualFeePoisha = 90000;
  const summary = computeOrderFinancials(input);
  assert.ok(summary.profit.actualNetProfitPoisha! < 0);
  assert.ok(summary.profit.actualMarginBp! < 0);
});

test('tax provision is zero when supplier payable exceeds net sales', () => {
  const input = baseInput();
  input.lines[0]!.supplierPayablePoisha = 100000;
  input.order.subtotalPoisha = 100000;
  input.order.productDiscountPoisha = 20000;
  input.order.couponDiscountPoisha = 0;
  const summary = computeOrderFinancials(input);
  assert.equal(summary.expenses.taxProvisionPoisha, 0);
});

test('empty order (no lines) still produces a coherent, zero-safe summary', () => {
  const input = baseInput();
  input.lines = [];
  input.order.subtotalPoisha = 0;
  input.order.productDiscountPoisha = 0;
  input.order.couponDiscountPoisha = 0;
  input.order.totalPayablePoisha = 0;
  input.order.advancePaidPoisha = 0;
  input.order.codCollectablePoisha = 0;
  input.order.deliveryChargePoisha = 0;
  input.order.additionalChargePoisha = 0;
  const summary = computeOrderFinancials(input);
  assert.equal(summary.sales.netProductSalesPoisha, 0);
  assert.equal(summary.profit.estimatedNetProfitPoisha, -1500 - 11000);
  assert.equal(summary.profit.estimatedMarginBp, 0);
});

test('reference-style order retains the supplier split and estimated profit', () => {
  const result = computeOrderFinancials({
    order: { subtotalPoisha: 68000, productDiscountPoisha: 0, couponDiscountPoisha: 0, deliveryChargePoisha: 13000, additionalChargePoisha: 0, totalPayablePoisha: 81000, advancePaidPoisha: 0, codCollectablePoisha: 81000 },
    lines: [{ quantity: 1, supplierCostPoisha: 45000, supplierPayablePoisha: 55000, platformMarginPoisha: 13000, unitSalePricePoisha: 68000, lineSubtotalPoisha: 68000, promoDiscountPoisha: 0 }],
    courier: { customerChargePoisha: 13000, estimatedCostPoisha: 13000, actualFeePoisha: null, returnChargePoisha: 0, additionalChargePoisha: 0, codReceivedPoisha: 0, codSettledPoisha: 0 },
    packagingCostPoisha: 1500, taxProvisionBp: 500, platformExpensePoisha: 0,
  });
  assert.equal(result.supplier.totalSupplierProfitPoisha, 10000);
  assert.equal(result.supplier.totalSupplierPayablePoisha, 55000);
  assert.equal(result.profit.estimatedNetProfitPoisha, 10850);
  assert.equal(result.profit.actualNetProfitPoisha, null);
});

test('net remittance is not evidence of gross COD collected or customer outstanding', () => {
  const input = baseInput();
  input.courier.codReceivedPoisha = null;
  input.courier.codSettledPoisha = 132000;
  input.courier.actualFeePoisha = 13000;
  const summary = computeOrderFinancials(input);
  assert.equal(summary.courier.codSettledPoisha, 132000);
  assert.equal(summary.customer.codReceivedPoisha, null);
  assert.equal(summary.customer.outstandingPoisha, null);
  assert.equal(summary.profit.actualNetProfitPoisha, 57250, 'fee deducted exactly once from revenue, not from net remittance again');
});

test('COD fee and MFS fee are included in estimated profit and net cash reconciliation without double-counting actual remittance', () => {
  const input = baseInput();
  input.courierCodFeeBp = 100; // 1% of 145000 = 1450
  input.mfsFeeBp = 185; // 1.85% of 50000 = 925
  input.mfsAdvancePoisha = 50000;
  const est = computeOrderFinancials(input);

  assert.equal(est.courier.estimatedCodFeePoisha, 1450);
  assert.equal(est.courier.codFeeBp, 100);
  assert.equal(est.expenses.mfsFeePoisha, 925);
  assert.equal(est.expenses.mfsFeeBp, 185);
  // Base est profit was 59250; subtract 1450 COD fee and 925 MFS fee => 56875
  assert.equal(est.profit.estimatedNetProfitPoisha, 56875);
  assert.equal(est.profit.netCashReconciliationPoisha, 56875);

  // When actual courier remittance fee exists, estimatedCodFeePoisha must NOT be double-counted.
  const actualInput = baseInput();
  actualInput.courierCodFeeBp = 100;
  actualInput.mfsFeeBp = 185;
  actualInput.mfsAdvancePoisha = 50000;
  actualInput.courier.actualFeePoisha = 12500;
  const actual = computeOrderFinancials(actualInput);
  // Base revenue 195000 - payable 120000 - actualCourier 12500 - (pack 1500 + tax 3250 + plat 0 + mfs 925) = 56825
  assert.equal(actual.profit.actualNetProfitPoisha, 56825);
  assert.equal(actual.profit.netCashReconciliationPoisha, 56825);
});

test('vendor-funded discount shifts promo discount out of company margin and adjusts supplier payable', () => {
  const input = baseInput();
  input.discountBorneBy = 'vendor';
  const summary = computeOrderFinancials(input);
  assert.equal(summary.sales.discountBorneBy, 'vendor');
  // effectiveSupplierPayable = 120000 - 15000 = 105000
  // tax = round((185000 - 105000) * 500 / 10000) = 4000
  // profit = 195000 - 105000 - 11000 - 1500 - 4000 = 73500
  assert.equal(summary.expenses.taxProvisionPoisha, 4000);
  assert.equal(summary.profit.estimatedNetProfitPoisha, 73500);
  assert.equal(summary.profit.netCashReconciliationPoisha, 73500);
});

