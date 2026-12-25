import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateProportionally,
  attributePayoutsToOrders,
  buildCommissionHistory,
  commissionBpOf,
  resolveOrderEscrowState,
  type CommissionHistorySource,
} from './vendor-commission-core';

// Fixture: one vendor (v1) with two products, one foreign vendor (v2), a promo
// discount that ate into the platform margin, a delivered+locked order, a
// matured order consumed by a paid payout, and a cancelled order.

const orders = [
  {
    id: 'o1',
    orderNo: 'ORD-261101-0001',
    status: 'confirmed',
    paymentStatus: 'unpaid',
    createdAt: '2026-11-01T09:00:00.000Z',
  },
  {
    id: 'o2',
    orderNo: 'ORD-261105-0002',
    status: 'delivered',
    paymentStatus: 'remitted',
    createdAt: '2026-11-05T09:00:00.000Z',
  },
  {
    id: 'o3',
    orderNo: 'ORD-261010-0003',
    status: 'delivered',
    paymentStatus: 'remitted',
    createdAt: '2026-10-10T09:00:00.000Z',
  },
  {
    id: 'o4',
    orderNo: 'ORD-261108-0004',
    status: 'cancelled',
    paymentStatus: 'unpaid',
    createdAt: '2026-11-08T09:00:00.000Z',
  },
];

const baseLine = {
  vendorId: 'v1',
  productNameBn: 'ঢাকাই জামদানি শাড়ি',
  productNameEn: 'Dhakai Jamdani Saree',
  variantTitleBn: 'লাল',
  variantTitleEn: 'Red',
};

const orderLines = [
  // Unit sale 2450, payable 2000, margin 450 → 18.37% list commission.
  {
    ...baseLine,
    orderId: 'o1',
    productId: 'p1',
    variantId: 'var1',
    publicSku: 'BG-JAM-201',
    quantity: 2,
    snapSupplierCostPoisha: 160_000,
    snapSupplierPayablePoisha: 200_000,
    snapPlatformMarginPoisha: 45_000,
    snapUnitSalePricePoisha: 245_000,
    lineSubtotalPoisha: 490_000,
    lineDiscountPoisha: 30_000,
    lineNetPlatformMarginPoisha: 60_000,
  },
  // Second line on the same order: wallet, unit sale 1200, payable 900.
  {
    vendorId: 'v1',
    productNameBn: 'চামড়ার ওয়ালেট',
    productNameEn: 'Leather Wallet',
    variantTitleBn: 'কালো',
    variantTitleEn: 'Black',
    orderId: 'o1',
    productId: 'p2',
    variantId: 'var2',
    publicSku: 'BG-WAL-101',
    quantity: 1,
    snapSupplierCostPoisha: 70_000,
    snapSupplierPayablePoisha: 90_000,
    snapPlatformMarginPoisha: 30_000,
    snapUnitSalePricePoisha: 120_000,
    lineSubtotalPoisha: 120_000,
    lineDiscountPoisha: 0,
    lineNetPlatformMarginPoisha: 30_000,
  },
  // Foreign vendor line — must never appear in v1's history.
  {
    ...baseLine,
    vendorId: 'v2',
    orderId: 'o2',
    productId: 'p9',
    variantId: 'var9',
    publicSku: 'BG-OTH-900',
    quantity: 1,
    snapSupplierCostPoisha: 100_000,
    snapSupplierPayablePoisha: 112_000,
    snapPlatformMarginPoisha: 28_000,
    snapUnitSalePricePoisha: 140_000,
    lineSubtotalPoisha: 140_000,
    lineDiscountPoisha: 0,
    lineNetPlatformMarginPoisha: 28_000,
  },
  // Canonical seed line: cost 1600, profit 400, payable 2000, margin 400.
  {
    ...baseLine,
    orderId: 'o2',
    productId: 'p1',
    variantId: 'var1',
    publicSku: 'BG-JAM-201',
    quantity: 1,
    snapSupplierCostPoisha: 160_000,
    snapSupplierPayablePoisha: 200_000,
    snapPlatformMarginPoisha: 40_000,
    snapUnitSalePricePoisha: 240_000,
    lineSubtotalPoisha: 240_000,
    lineDiscountPoisha: 0,
    lineNetPlatformMarginPoisha: 40_000,
  },
  {
    vendorId: 'v1',
    productNameBn: 'চামড়ার ওয়ালেট',
    productNameEn: 'Leather Wallet',
    variantTitleBn: 'কালো',
    variantTitleEn: 'Black',
    orderId: 'o3',
    productId: 'p2',
    variantId: 'var2',
    publicSku: 'BG-WAL-101',
    quantity: 3,
    snapSupplierCostPoisha: 70_000,
    snapSupplierPayablePoisha: 90_000,
    snapPlatformMarginPoisha: 30_000,
    snapUnitSalePricePoisha: 120_000,
    lineSubtotalPoisha: 360_000,
    lineDiscountPoisha: 0,
    lineNetPlatformMarginPoisha: 90_000,
  },
  {
    ...baseLine,
    orderId: 'o4',
    productId: 'p1',
    variantId: 'var1',
    publicSku: 'BG-JAM-201',
    quantity: 1,
    snapSupplierCostPoisha: 160_000,
    snapSupplierPayablePoisha: 200_000,
    snapPlatformMarginPoisha: 40_000,
    snapUnitSalePricePoisha: 240_000,
    lineSubtotalPoisha: 240_000,
    lineDiscountPoisha: 0,
    lineNetPlatformMarginPoisha: 40_000,
  },
];

const ledgerEntries = [
  // o1: dispatched → pending escalation.
  {
    id: 'l1',
    vendorId: 'v1',
    orderNo: 'ORD-261101-0001',
    entryType: 'EARNING_PENDING',
    escrowBucket: 'pending',
    amountPoisha: 490_000,
    createdAt: '2026-11-02T09:00:00.000Z',
    maturesAt: null,
  },
  // o2: delivered → locked for 7 days, then promoted to available.
  {
    id: 'l2',
    vendorId: 'v1',
    orderNo: 'ORD-261105-0002',
    entryType: 'EARNING_LOCKED',
    escrowBucket: 'locked',
    amountPoisha: 200_000,
    createdAt: '2026-11-06T09:00:00.000Z',
    deliveredAt: '2026-11-06T09:00:00.000Z',
    maturesAt: '2026-11-13T09:00:00.000Z',
  },
  {
    id: 'l3',
    vendorId: 'v1',
    orderNo: 'ORD-261105-0002',
    entryType: 'EARNING_MATURED',
    escrowBucket: 'available',
    amountPoisha: 200_000,
    createdAt: '2026-11-13T09:05:00.000Z',
    deliveredAt: '2026-11-06T09:00:00.000Z',
    maturesAt: '2026-11-13T09:00:00.000Z',
  },
  // Compensating offsets the ledger is expected to carry.
  {
    id: 'l4',
    vendorId: 'v1',
    orderNo: 'ORD-261105-0002',
    entryType: 'MANUAL_ADJUSTMENT',
    escrowBucket: 'locked',
    amountPoisha: -200_000,
    createdAt: '2026-11-13T09:05:00.000Z',
  },
  // o3: matured earlier, then consumed by a 2700৳ paid payout.
  {
    id: 'l5',
    vendorId: 'v1',
    orderNo: 'ORD-261010-0003',
    entryType: 'EARNING_MATURED',
    escrowBucket: 'available',
    amountPoisha: 270_000,
    createdAt: '2026-10-20T09:00:00.000Z',
    deliveredAt: '2026-10-13T09:00:00.000Z',
    maturesAt: '2026-10-20T09:00:00.000Z',
  },
];

const payouts = [
  {
    payoutId: 'PAY-1',
    vendorId: 'v1',
    status: 'paid',
    requestedAmountPoisha: 200_000,
    requestedAt: '2026-10-21T09:00:00.000Z',
    resolvedAt: '2026-10-22T09:00:00.000Z',
  },
  {
    payoutId: 'PAY-2',
    vendorId: 'v1',
    status: 'requested',
    requestedAmountPoisha: 100_000,
    requestedAt: '2026-11-15T09:00:00.000Z',
    resolvedAt: null,
  },
  {
    payoutId: 'PAY-OTHER',
    vendorId: 'v2',
    status: 'paid',
    requestedAmountPoisha: 999_000,
    requestedAt: '2026-10-22T09:00:00.000Z',
    resolvedAt: '2026-10-23T09:00:00.000Z',
  },
];

const returns = [
  {
    returnId: 'ret1',
    vendorId: 'v1',
    orderNo: 'ORD-261010-0003',
    faultType: 'damaged_in_transit',
    quantity: 1,
    vendorDebitPoisha: 90_000,
    createdAt: '2026-10-25T09:00:00.000Z',
  },
];

const source: CommissionHistorySource = {
  orders,
  orderLines,
  ledgerEntries,
  payouts,
  returns,
};

const NOW = '2026-11-19T06:00:00.000Z';

const build = (filters = {}, options: { vendorId?: string | null; includeVendorId?: boolean } = {}) =>
  buildCommissionHistory(source, {
    vendorId: options.vendorId === undefined ? 'v1' : options.vendorId,
    filters,
    generatedAt: NOW,
    includeVendorId: options.includeVendorId,
  });

test('commission rate is basis points of the unit sale price', () => {
  assert.equal(commissionBpOf(45_000, 245_000), 1837);
  assert.equal(commissionBpOf(0, 245_000), 0);
  assert.equal(commissionBpOf(40_000, 0), 0);
});

test('a historical payout cannot consume a later escrow release', () => {
  const paid = attributePayoutsToOrders(new Map([
    ['old', { availablePoisha: 100, maturedAt: '2026-10-01T00:00:00Z' }],
    ['new', { availablePoisha: 100, maturedAt: '2026-10-20T00:00:00Z' }],
  ]), [
    { payoutId: 'after', requestedAmountPoisha: 50, settledAt: '2026-10-31T00:00:00Z' },
    { payoutId: 'before', requestedAmountPoisha: 150, settledAt: '2026-10-10T00:00:00Z' },
  ]);
  assert.deepEqual(paid.get('old')?.payoutIds, ['before']);
  assert.deepEqual(paid.get('new')?.payoutIds, ['after']);
  assert.equal(paid.get('new')?.settledPoisha, 50);
});

test('proportional split always sums back to the total', () => {
  assert.deepEqual(allocateProportionally(100, [1, 1, 1]), [34, 33, 33]);
  assert.equal(
    allocateProportionally(90_000, [200_000, 100_000]).reduce((a, b) => a + b, 0),
    90_000
  );
  assert.deepEqual(allocateProportionally(0, [5, 5]), [0, 0]);
});

test('escrow stage follows the positive earning rows, not the offsets', () => {
  const locked = resolveOrderEscrowState(orders[1], ledgerEntries.filter((e) => e.orderNo === 'ORD-261105-0002').filter((e) => e.id !== 'l3'));
  assert.equal(locked.stage, 'locked');
  assert.equal(locked.maturesAt, '2026-11-13T09:00:00.000Z');

  const matured = resolveOrderEscrowState(
    orders[1],
    ledgerEntries.filter((e) => e.orderNo === 'ORD-261105-0002')
  );
  assert.equal(matured.stage, 'available');
  assert.equal(matured.availablePoisha, 200_000);

  const pending = resolveOrderEscrowState(orders[0], ledgerEntries.filter((e) => e.orderNo === 'ORD-261101-0001'));
  assert.equal(pending.stage, 'pending');

  const reversed = resolveOrderEscrowState(orders[3], []);
  assert.equal(reversed.stage, 'reversed');
});

test('only paid payouts consume matured escrow, oldest first', () => {
  const settled = attributePayoutsToOrders(
    new Map([
      ['ORD-A', { availablePoisha: 100, maturedAt: '2026-10-01T00:00:00.000Z' }],
      ['ORD-B', { availablePoisha: 100, maturedAt: '2026-10-05T00:00:00.000Z' }],
    ]),
    [{ payoutId: 'PAY-1', requestedAmountPoisha: 150, settledAt: '2026-10-10T00:00:00.000Z' }]
  );
  assert.equal(settled.get('ORD-A')?.settledPoisha, 100);
  assert.equal(settled.get('ORD-B')?.settledPoisha, 50);
  assert.deepEqual(settled.get('ORD-A')?.payoutIds, ['PAY-1']);
});

test('one vendor sees every line of theirs and no other vendor', () => {
  const history = build();
  assert.equal(history.entries.length, 5);
  assert.ok(history.entries.every((entry) => entry.vendorId === undefined));
  assert.ok(history.entries.every((entry) => entry.publicSku !== 'BG-OTH-900'));
});

test('commission is sale minus payable; a promo discount only cuts commission', () => {
  const history = build();
  const jamdani = history.entries.find((entry) => entry.orderNo === 'ORD-261101-0001' && entry.publicSku === 'BG-JAM-201');
  assert.ok(jamdani);
  assert.equal(jamdani.quantity, 2);
  assert.equal(jamdani.lineSubtotalPoisha, 490_000);
  assert.equal(jamdani.lineDiscountPoisha, 30_000);
  assert.equal(jamdani.netSalePoisha, 460_000);
  assert.equal(jamdani.commissionBp, 1837);
  assert.equal(jamdani.unitPlatformFeePoisha, 45_000);
  assert.equal(jamdani.commissionPoisha, 60_000);
  assert.equal(jamdani.grossPayablePoisha, 400_000);
  assert.equal(jamdani.payablePoisha, 400_000);
  assert.equal(jamdani.effectiveCommissionBp, commissionBpOf(60_000, 460_000));
  assert.equal(jamdani.vendorCostPoisha, 320_000);
});

test('escrow stage, maturity and settling payout reach the row', () => {
  const history = build();
  const pending = history.entries.find((entry) => entry.orderNo === 'ORD-261101-0001');
  assert.equal(pending?.escrowStage, 'pending');
  assert.equal(pending?.maturesAt, null);

  const settled = history.entries.find((entry) => entry.orderNo === 'ORD-261010-0003');
  assert.equal(settled?.escrowStage, 'available');
  assert.equal(settled?.maturesAt, '2026-10-20T09:00:00.000Z');
  assert.deepEqual(settled?.payoutIds, ['PAY-1']);
  // 2700৳ matured, 900৳ returned as vendor debit → 1800৳ payable, 1800৳ settled.
  assert.equal(settled?.grossPayablePoisha, 270_000);
  assert.equal(settled?.returnDebitPoisha, 90_000);
  assert.equal(settled?.payablePoisha, 180_000);
  assert.equal(settled?.settledPoisha, 180_000);
  assert.equal(settled?.returnFaultBn, 'damaged_in_transit');
  assert.equal(settled?.returnedQuantity, 1);

  const cancelled = history.entries.find((entry) => entry.orderNo === 'ORD-261108-0004');
  assert.equal(cancelled?.escrowStage, 'reversed');
  assert.equal(cancelled?.netSalePoisha, 0);
  assert.equal(cancelled?.commissionPoisha, 0);
  assert.equal(cancelled?.effectiveCommissionBp, 0);
  assert.equal(cancelled?.payablePoisha, 0);
  assert.equal(cancelled?.settledPoisha, 0);
});

test('totals, monthly buckets and product roll-up agree with the rows', () => {
  const history = build();
  assert.equal(history.totals.entries, 5);
  assert.equal(history.totals.units, 8);
  assert.equal(
    history.totals.commissionPoisha,
    history.entries.reduce((sum, entry) => sum + entry.commissionPoisha, 0)
  );
  assert.equal(
    history.totals.netSalePoisha,
    history.entries.reduce((sum, entry) => sum + entry.netSalePoisha, 0)
  );
  assert.equal(history.totals.effectiveCommissionBp, commissionBpOf(history.totals.commissionPoisha, history.totals.netSalePoisha));
  assert.equal(history.totals.unsettledPoisha, history.totals.payablePoisha - history.totals.settledPoisha);
  assert.equal(history.months.reduce((sum, month) => sum + month.payablePoisha, 0), history.totals.payablePoisha);
  assert.deepEqual(history.months.map((month) => month.month), ['2026-11', '2026-10']);
  assert.equal(history.products.find((row) => row.productId === 'p1')?.units, 4);
  assert.equal(
    history.products.reduce((sum, row) => sum + row.commissionPoisha, 0),
    history.totals.commissionPoisha
  );
});

test('filters narrow rows and totals together', () => {
  const byDate = build({ from: '2026-11-01', to: '2026-11-30' });
  assert.ok(byDate.entries.every((entry) => entry.orderedAt.startsWith('2026-11')));
  assert.equal(byDate.totals.entries, byDate.entries.length);

  const byProduct = build({ productId: 'p2' });
  assert.ok(byProduct.entries.every((entry) => entry.productId === 'p2'));

  const byOrder = build({ orderNo: '0003' });
  assert.equal(byOrder.entries.length, 1);

  const bySearch = build({ search: 'ওয়ালেট' });
  assert.equal(bySearch.entries.length, 2);

  const byStage = build({ stage: ['available'] });
  assert.deepEqual(
    byStage.entries.map((entry) => entry.orderNo).sort(),
    ['ORD-261010-0003', 'ORD-261105-0002']
  );
});

test('the row cap truncates rows but never the totals', () => {
  const history = build({ limit: 2 });
  assert.equal(history.entries.length, 2);
  assert.equal(history.truncated, true);
  assert.equal(history.totals.entries, 5);
  assert.ok(history.entries[0].orderedAt >= history.entries[1].orderedAt);
});

test('admin view keeps the tenant key and rolls up per vendor', () => {
  const admin = buildCommissionHistory(source, { filters: {}, generatedAt: NOW, includeVendorId: true });
  assert.equal(admin.entries.length, 6);
  assert.ok(admin.entries.every((entry) => typeof entry.vendorId === 'string'));
  const vendors = new Set(admin.entries.map((entry) => entry.vendorId));
  assert.deepEqual([...vendors].sort(), ['v1', 'v2']);
});

test('partial escrow unlock keeps stage locked until fully unlocked while exposing partial availablePoisha', () => {
  const partialRows = [
    {
      id: 'vled-lock-p',
      vendorId: 'v1',
      orderNo: 'ORD-261105-0002',
      entryType: 'EARNING_LOCKED',
      escrowBucket: 'locked',
      amountPoisha: 200_000,
      createdAt: '2026-11-06T09:00:00.000Z',
      deliveredAt: '2026-11-06T09:00:00.000Z',
      maturesAt: '2026-11-13T09:00:00.000Z',
    },
    {
      id: 'vle-mat-part-offset-vled-lock-p-1',
      vendorId: 'v1',
      orderNo: 'ORD-261105-0002',
      entryType: 'MANUAL_ADJUSTMENT',
      escrowBucket: 'locked',
      amountPoisha: -50_000,
      createdAt: '2026-11-08T09:00:00.000Z',
    },
    {
      id: 'vle-mat-part-vled-lock-p-1',
      vendorId: 'v1',
      orderNo: 'ORD-261105-0002',
      entryType: 'EARNING_MATURED',
      escrowBucket: 'available',
      amountPoisha: 50_000,
      createdAt: '2026-11-08T09:00:00.000Z',
      deliveredAt: '2026-11-06T09:00:00.000Z',
      maturesAt: '2026-11-08T09:00:00.000Z',
    },
  ];
  const mid = resolveOrderEscrowState(orders[1], partialRows);
  assert.equal(mid.stage, 'locked');
  assert.equal(mid.bucket, 'locked');
  assert.equal(mid.availablePoisha, 50_000);
  assert.equal(mid.maturesAt, '2026-11-13T09:00:00.000Z');
  assert.equal(mid.maturedAt, '2026-11-08T09:00:00.000Z');

  const fullRows = [
    ...partialRows,
    {
      id: 'vle-mat-offset-vled-lock-p',
      vendorId: 'v1',
      orderNo: 'ORD-261105-0002',
      entryType: 'MANUAL_ADJUSTMENT',
      escrowBucket: 'locked',
      amountPoisha: -150_000,
      createdAt: '2026-11-13T09:05:00.000Z',
    },
    {
      id: 'vle-mat-vled-lock-p',
      vendorId: 'v1',
      orderNo: 'ORD-261105-0002',
      entryType: 'EARNING_MATURED',
      escrowBucket: 'available',
      amountPoisha: 150_000,
      createdAt: '2026-11-13T09:05:00.000Z',
      deliveredAt: '2026-11-06T09:00:00.000Z',
      maturesAt: '2026-11-13T09:05:00.000Z',
    },
  ];
  const done = resolveOrderEscrowState(orders[1], fullRows);
  assert.equal(done.stage, 'available');
  assert.equal(done.bucket, 'available');
  assert.equal(done.availablePoisha, 200_000);
});

