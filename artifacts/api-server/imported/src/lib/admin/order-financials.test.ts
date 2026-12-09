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
