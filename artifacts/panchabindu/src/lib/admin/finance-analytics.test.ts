import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCashflowPipeline,
  buildExpenseCategoryBreakdown,
  buildPnlWaterfall,
  rankChannelRoas,
  rankProductMargins,
  resolveDefaultFinanceTab,
  resolveVisibleFinanceTabs,
  simulatePromoVatImpact,
} from './finance-analytics';
import type {
  ExpenseLedgerRecord,
  MoneyMapAndPnlDTO,
  Product360VariantDTO,
} from './phase4c-service';

const sampleMoneyMap: MoneyMapAndPnlDTO = {
  courierInTransitCodPoisha: 120_000,
  courierDeliveredUnsettledCodPoisha: 280_000,
  totalCourierStuckCodPoisha: 400_000,
  vendorPendingPoisha: 90_000,
  vendorLockedPoisha: 150_000,
  vendorAvailablePoisha: 100_000,
  vendorPayoutHoldPoisha: 0,
  totalExpensesPoisha: 85_000,
  estimatedOwnLiquidCashPoisha: 320_000,
  deliveredGrossSalesPoisha: 1_000_000,
  totalSupplierPayablePoisha: 620_000,
  totalPromoDiscountPoisha: 40_000,
  totalAdSpendPoisha: 50_000,
  totalPackagingCostPoisha: 12_000,
  totalUnrecoveredCourierCostPoisha: 15_000,
  totalDamageLossPoisha: 3_000,
  totalOtherExpensesPoisha: 5_000,
  autoNetProfitPoisha: 255_000,
  isNetLoss: false,
  channelRoas: [
    {
      source: 'facebook',
      ordersCount: 14,
      revenuePoisha: 420_000,
      adSpendPoisha: 50_000,
      cpoPoisha: 3571,
      roasMultiple: '8.40x',
    },
    {
      source: 'instagram',
      ordersCount: 4,
      revenuePoisha: 90_000,
      adSpendPoisha: 75_000,
      cpoPoisha: 18_750,
      roasMultiple: '1.20x',
    },
  ],
};

test('resolveVisibleFinanceTabs matches the role-filtered workspace projection', () => {
  const superTabs = resolveVisibleFinanceTabs(true);
  assert.deepEqual(
    superTabs.map((t) => t.id),
    ['money_map', 'pnl', 'expenses', 'vat_escrow', 'promos'],
  );
  assert.equal(resolveDefaultFinanceTab(true), 'money_map');

  const marketingTabs = resolveVisibleFinanceTabs(false);
  assert.deepEqual(
    marketingTabs.map((t) => t.id),
    ['expenses'],
  );
  assert.equal(resolveDefaultFinanceTab(false), 'expenses');
  assert.deepEqual(resolveVisibleFinanceTabs(false, 'packaging_manager'), []);
  assert.deepEqual(resolveVisibleFinanceTabs(false, 'order_moderator'), []);
});

test('buildCashflowPipeline computes liquidity and escrow positions accurately', () => {
  const model = buildCashflowPipeline(sampleMoneyMap, null);
  assert.equal(model.totalCourierPipelinePoisha, 400_000);
  assert.equal(model.totalEscrowOwedPoisha, 250_000);
  assert.equal(model.ownLiquidCashPoisha, 320_000);
  assert.equal(model.withdrawableCoveragePercent, 200);
});

test('buildPnlWaterfall keeps exact floating step alignment to net profit and loss', () => {
  const profitResult = buildPnlWaterfall(sampleMoneyMap);
  assert.equal(profitResult.steps.length, 6);
  assert.equal(profitResult.steps[0].topPoisha, 1_000_000);
  assert.equal(profitResult.opsAndReturnTotalPoisha, 35_000);
  assert.equal(profitResult.netProfitPoisha, 255_000);
  assert.equal(profitResult.steps[5].kind, 'result_profit');
  assert.equal(profitResult.netMarginPercent, 25.5);

  const lossResult = buildPnlWaterfall({
    ...sampleMoneyMap,
    totalAdSpendPoisha: 400_000,
    autoNetProfitPoisha: -95_000,
    isNetLoss: true,
  });
  assert.equal(lossResult.netProfitPoisha, -95_000);
  assert.equal(lossResult.steps[5].kind, 'result_loss');
  assert.equal(lossResult.steps[5].basePoisha, -95_000);
  assert.equal(lossResult.steps[5].topPoisha, 0);
});

test('buildExpenseCategoryBreakdown aggregates all 5 categories and recurring spend', () => {
  const entries: ExpenseLedgerRecord[] = [
    {
      id: 'exp-1',
      category: 'ad_spend',
      sourceChannel: 'facebook',
      campaignName: 'FB-01',
      amountPoisha: 60_000,
      expenseDate: '2026-12-01',
      isRecurring: true,
      noteBn: 'ফেসবুক অ্যাড',
      recordedByUsername: 'admin',
      createdAt: '2026-12-01T10:00:00Z',
    },
    {
      id: 'exp-2',
      category: 'packaging',
      sourceChannel: 'general',
      campaignName: 'BOX',
      amountPoisha: 40_000,
      expenseDate: '2026-12-02',
      isRecurring: false,
      noteBn: 'কার্টুন বক্স',
      recordedByUsername: 'admin',
      createdAt: '2026-12-02T10:00:00Z',
    },
  ];
  const breakdown = buildExpenseCategoryBreakdown(entries);
  assert.equal(breakdown.totalPoisha, 100_000);
  assert.equal(breakdown.recurringPoisha, 60_000);
  assert.equal(breakdown.categories[0].category, 'ad_spend');
  assert.equal(breakdown.categories[0].sharePercent, 60);
  assert.equal(breakdown.categories[1].category, 'packaging');
  assert.equal(breakdown.categories[1].sharePercent, 40);
});

test('rankChannelRoas sorts highest ROAS first with health tiers', () => {
  const ranked = rankChannelRoas(sampleMoneyMap.channelRoas);
  assert.equal(ranked[0].source, 'facebook');
  assert.equal(ranked[0].healthTier, 'strong');
  assert.equal(ranked[1].source, 'instagram');
  assert.equal(ranked[1].healthTier, 'watch');
});

test('rankProductMargins separates top earners from thin or high-return SKUs', () => {
  const variants: Product360VariantDTO[] = [
    {
      productId: 'p1',
      productNameBn: 'নকশী কাঁথা',
      vendorId: 'v1',
      vendorNameBn: 'পঞ্চগড় কারুশিল্প',
      variantId: 'var1',
      variantTitleBn: 'লাল-সাদা',
      publicSku: 'SKU-NK-1',
      stockOnHand: 20,
      stockReserved: 2,
      stockInTransit: 1,
      stockAvailable: 18,
      lowStockThreshold: 5,
      isLowStock: false,
      soldLast7Days: 5,
      soldLast30Days: 18,
      daysOfCover: 30,
      returnRatePercent: 3,
      salePricePoisha: 250_000,
      supplierPayablePoisha: 160_000,
      platformMarginPoisha: 90_000,
    },
    {
      productId: 'p2',
      productNameBn: 'টক আচার',
      vendorId: 'v2',
      vendorNameBn: 'উত্তরবঙ্গ ফুডস',
      variantId: 'var2',
      variantTitleBn: '৫০০ গ্রাম',
      publicSku: 'SKU-AC-2',
      stockOnHand: 8,
      stockReserved: 1,
      stockInTransit: 0,
      stockAvailable: 7,
      lowStockThreshold: 10,
      isLowStock: true,
      soldLast7Days: 2,
      soldLast30Days: 9,
      daysOfCover: 12,
      returnRatePercent: 22,
      salePricePoisha: 100_000,
      supplierPayablePoisha: 94_000,
      platformMarginPoisha: 6_000,
    },
  ];
  const ranked = rankProductMargins(variants);
  assert.equal(ranked.topProfitable[0].publicSku, 'SKU-NK-1');
  assert.equal(ranked.thinOrLossRisk[0].publicSku, 'SKU-AC-2');
  assert.deepEqual(ranked.thinOrLossRisk[0].riskReasons, ['thin_margin', 'high_return']);
});

test('simulatePromoVatImpact computes exact Poisha discount, cap, 5% VAT, and safety gate', () => {
  // Subtotal 2000 BDT (200000), Payable 1400 BDT (140000) -> Gross Margin = 600 BDT (60000)
  // 15% discount = 300 BDT, capped at 200 BDT (20000) -> Net Margin = 400 BDT (40000)
  // 5% Margin VAT = 20 BDT (2000) -> Retained Profit = 380 BDT (38000)
  const safeRes = simulatePromoVatImpact({
    orderSubtotalPoisha: 200_000,
    supplierPayablePoisha: 140_000,
    discountType: 'percentage_bp',
    discountValue: 1500,
    maxDiscountPoisha: 20_000,
  });
  assert.equal(safeRes.appliedDiscountPoisha, 20_000);
  assert.equal(safeRes.netMarginBeforeVatPoisha, 40_000);
  assert.equal(safeRes.vatOnMarginPoisha, 2_000);
  assert.equal(safeRes.retainedPlatformProfitPoisha, 38_000);
  assert.equal(safeRes.safetyStatus, 'safe');

  // Erosion scenario: Fixed 700 BDT discount wipes out 600 BDT margin -> 0 VAT, negative retained
  const erosionRes = simulatePromoVatImpact({
    orderSubtotalPoisha: 200_000,
    supplierPayablePoisha: 140_000,
    discountType: 'fixed_poisha',
    discountValue: 70_000,
    maxDiscountPoisha: null,
  });
  assert.equal(erosionRes.netMarginBeforeVatPoisha, -10_000);
  assert.equal(erosionRes.vatOnMarginPoisha, 0);
  assert.equal(erosionRes.retainedPlatformProfitPoisha, -10_000);
  assert.equal(erosionRes.safetyStatus, 'erosion');
});

test('Finance panel renders five executive tabs, Marketing expenses only, and vendor isolation', async () => {
  const { createElement } = await import('react');
  const { renderToString } = await import('react-dom/server');
  const { FinanceProduct360AndExpensesPanel } = await import(
    '../../components/admin/finance-panel'
  );

  const superHtml = renderToString(
    createElement(FinanceProduct360AndExpensesPanel, {
      locale: 'bn',
      isSuperAdmin: true,
      isVendor: false,
      roleSlug: 'super_admin',
      moneyMapPnl: sampleMoneyMap,
      expenses: [],
      promoCodes: [],
      onRefreshWorkspace: async () => {},
    }),
  );
  assert.match(superHtml, /মানি ম্যাপ/);
  assert.match(superHtml, /লাভ-ক্ষতি \(P&amp;L\)/);
  assert.match(superHtml, /খরচ ও ROAS/);
  assert.match(superHtml, /ভ্যাট ও এসক্রো/);
  assert.match(superHtml, /প্রোমো/);

  const marketingHtml = renderToString(
    createElement(FinanceProduct360AndExpensesPanel, {
      locale: 'en',
      isSuperAdmin: false,
      isVendor: false,
      roleSlug: 'marketing_manager',
      moneyMapPnl: sampleMoneyMap,
      expenses: [],
      promoCodes: [],
      onRefreshWorkspace: async () => {},
    }),
  );
  assert.doesNotMatch(marketingHtml, /id="finance-tab-money_map"/);
  assert.match(marketingHtml, /id="finance-tab-expenses"/);
  assert.doesNotMatch(marketingHtml, /id="finance-tab-promos"/);

  const vendorHtml = renderToString(
    createElement(FinanceProduct360AndExpensesPanel, {
      locale: 'en',
      isSuperAdmin: false,
      isVendor: true,
      roleSlug: 'vendor',
      moneyMapPnl: null,
      expenses: [],
      promoCodes: [],
      onRefreshWorkspace: async () => {},
    }),
  );
  assert.match(vendorHtml, /Vendor Portal/);
});

test('simulatePromoVatImpact honors configurable Site Settings vatOnMarginBps and falls back safely', () => {
  const res750 = simulatePromoVatImpact({
    orderSubtotalPoisha: 200_000,
    supplierPayablePoisha: 140_000,
    discountType: 'fixed_poisha',
    discountValue: 10_000,
    vatOnMarginBps: 750,
  });
  assert.equal(res750.vatOnMarginBps, 750);
  // Net margin before VAT = 60,000 - 10,000 = 50,000; 7.5% = 3,750
  assert.equal(res750.vatOnMarginPoisha, 3_750);
  assert.equal(res750.retainedPlatformProfitPoisha, 46_250);

  const resZero = simulatePromoVatImpact({
    orderSubtotalPoisha: 200_000,
    supplierPayablePoisha: 140_000,
    discountType: 'fixed_poisha',
    discountValue: 10_000,
    vatOnMarginBps: 0,
  });
  assert.equal(resZero.vatOnMarginBps, 0);
  assert.equal(resZero.vatOnMarginPoisha, 0);
  assert.equal(resZero.retainedPlatformProfitPoisha, 50_000);

  const resInvalid = simulatePromoVatImpact({
    orderSubtotalPoisha: 200_000,
    supplierPayablePoisha: 140_000,
    discountType: 'fixed_poisha',
    discountValue: 10_000,
    vatOnMarginBps: 9999,
  });
  assert.equal(resInvalid.vatOnMarginBps, 500);
  assert.equal(resInvalid.vatOnMarginPoisha, 2_500);
});

test('Finance panel propagates Site Settings vatOnMarginBps into VAT & Escrow tab and header labels', async () => {
  const { createElement } = await import('react');
  const { renderToString } = await import('react-dom/server');
  const { FinanceProduct360AndExpensesPanel } = await import(
    '../../components/admin/finance-panel'
  );

  const html = renderToString(
    createElement(FinanceProduct360AndExpensesPanel, {
      locale: 'en',
      isSuperAdmin: true,
      isVendor: false,
      roleSlug: 'super_admin',
      initialTab: 'vat_escrow',
      vatOnMarginBps: 750,
      moneyMapPnl: sampleMoneyMap,
      expenses: [],
      promoCodes: [],
      executiveAccounting: {
        totalDeliveredGrossRevenuePoisha: 1_000_000,
        totalCashRemittedAndAdvancePoisha: 400_000,
        totalCourierUnsettledReceivablePoisha: 280_000,
        totalOperatingAndAdExpensesPoisha: 85_000,
        totalVendorPendingLiabilityPoisha: 90_000,
        totalVendorLockedLiabilityPoisha: 150_000,
        totalVendorAvailableLiabilityPoisha: 100_000,
        totalVendorPayoutHoldLiabilityPoisha: 0,
        totalVendorPaidDisbursedPoisha: 0,
        grossPlatformCommissionEarnedPoisha: 380_000,
        totalPromoAndFlashSubsidyPoisha: 40_000,
        vatOnMarginBps: 750,
        estimatedVatOnMarginPoisha: 25_500,
        netRetainedPlatformProfitPoisha: 229_500,
        payoutFeeSchedule: [],
        escrowMaturityBuckets: [],
      },
      onRefreshWorkspace: async () => {},
    }),
  );

  assert.match(html, /7\.5% Margin VAT Ledger/);
  assert.match(html, /Site VAT 7\.5%/);
  assert.match(html, /7\.5% VAT Provision \(Margin\)/);
});

