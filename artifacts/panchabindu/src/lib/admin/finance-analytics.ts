import type { Poisha, PromoRuleInput } from '@/types/domain';
import { applyBasisPointsHalfUp } from '@/lib/money';
import type {
  ExpenseCategoryKey,
  ExpenseLedgerRecord,
  MoneyMapAndPnlDTO,
  Product360VariantDTO,
} from './phase4c-service';
import type { ExecutiveAccountingSummaryDTO } from './phase7-service';

export type FinanceTabId =
  | 'money_map'
  | 'pnl'
  | 'expenses'
  | 'vat_escrow'
  | 'promos';

export interface FinanceTabMeta {
  id: FinanceTabId;
  labelBn: string;
  labelEn: string;
}

const ALL_FINANCE_TABS: readonly FinanceTabMeta[] = [
  { id: 'money_map', labelBn: 'মানি ম্যাপ', labelEn: 'Money Map' },
  { id: 'pnl', labelBn: 'লাভ-ক্ষতি (P&L)', labelEn: 'P&L' },
  { id: 'expenses', labelBn: 'খরচ ও ROAS', labelEn: 'Expenses' },
  { id: 'vat_escrow', labelBn: 'ভ্যাট ও এসক্রো', labelEn: 'VAT & Escrow' },
  { id: 'promos', labelBn: 'প্রোমো', labelEn: 'Promos' },
];

export function resolveVisibleFinanceTabs(isSuperAdmin: boolean, roleSlug = 'marketing_manager'): FinanceTabMeta[] {
  if (isSuperAdmin) {
    return [...ALL_FINANCE_TABS];
  }
  // The workspace exposes promo rules and flash/executive data to Super Admin
  // only. Do not render an empty directory as if it were an authorized snapshot.
  return roleSlug === 'marketing_manager'
    ? ALL_FINANCE_TABS.filter((tab) => tab.id === 'expenses') : [];
}

export function resolveDefaultFinanceTab(isSuperAdmin: boolean): FinanceTabId {
  return isSuperAdmin ? 'money_map' : 'expenses';
}

export interface CashflowPipelineModel {
  inTransitCodPoisha: Poisha;
  deliveredUnsettledCodPoisha: Poisha;
  totalCourierPipelinePoisha: Poisha;
  cashCollectedAndRemittedPoisha: Poisha;
  vendorPendingPoisha: Poisha;
  vendorLockedPoisha: Poisha;
  vendorAvailablePoisha: Poisha;
  vendorPayoutHoldPoisha: Poisha;
  totalEscrowOwedPoisha: Poisha;
  vendorDisbursedPoisha: Poisha;
  ownLiquidCashPoisha: Poisha;
  liquidityCoveragePercent: number;
  withdrawableCoveragePercent: number;
}

export function buildCashflowPipeline(
  moneyMapPnl: MoneyMapAndPnlDTO | null,
  executiveAccounting?: ExecutiveAccountingSummaryDTO | null,
): CashflowPipelineModel {
  const inTransitCodPoisha = moneyMapPnl?.courierInTransitCodPoisha ?? 0;
  const deliveredUnsettledCodPoisha =
    moneyMapPnl?.courierDeliveredUnsettledCodPoisha ??
    executiveAccounting?.totalCourierUnsettledReceivablePoisha ??
    0;
  const vendorPendingPoisha =
    moneyMapPnl?.vendorPendingPoisha ??
    executiveAccounting?.totalVendorPendingLiabilityPoisha ??
    0;
  const vendorLockedPoisha =
    moneyMapPnl?.vendorLockedPoisha ??
    executiveAccounting?.totalVendorLockedLiabilityPoisha ??
    0;
  const vendorAvailablePoisha =
    moneyMapPnl?.vendorAvailablePoisha ??
    executiveAccounting?.totalVendorAvailableLiabilityPoisha ??
    0;
  const vendorPayoutHoldPoisha =
    moneyMapPnl?.vendorPayoutHoldPoisha ??
    executiveAccounting?.totalVendorPayoutHoldLiabilityPoisha ??
    0;
  const vendorDisbursedPoisha =
    executiveAccounting?.totalVendorPaidDisbursedPoisha ?? 0;
  const cashCollectedAndRemittedPoisha =
    executiveAccounting?.totalCashRemittedAndAdvancePoisha ??
    Math.max(
      0,
      (moneyMapPnl?.estimatedOwnLiquidCashPoisha ?? 0) +
        vendorLockedPoisha +
        vendorAvailablePoisha +
        vendorPayoutHoldPoisha,
    );
  const ownLiquidCashPoisha = moneyMapPnl?.estimatedOwnLiquidCashPoisha ?? 0;
  const totalEscrowOwedPoisha =
    vendorLockedPoisha + vendorAvailablePoisha + vendorPayoutHoldPoisha;
  const totalCourierPipelinePoisha =
    inTransitCodPoisha + deliveredUnsettledCodPoisha;

  const liquidityCoveragePercent =
    totalEscrowOwedPoisha > 0
      ? Math.max(
          0,
          Math.min(
            200,
            Math.round((cashCollectedAndRemittedPoisha / totalEscrowOwedPoisha) * 100),
          ),
        )
      : ownLiquidCashPoisha > 0
        ? 100
        : 0;

  const withdrawableCoveragePercent =
    vendorAvailablePoisha > 0
      ? Math.max(
          0,
          Math.min(
            200,
            Math.round((Math.max(0, ownLiquidCashPoisha) / vendorAvailablePoisha) * 100),
          ),
        )
      : 100;

  return {
    inTransitCodPoisha,
    deliveredUnsettledCodPoisha,
    totalCourierPipelinePoisha,
    cashCollectedAndRemittedPoisha,
    vendorPendingPoisha,
    vendorLockedPoisha,
    vendorAvailablePoisha,
    vendorPayoutHoldPoisha,
    totalEscrowOwedPoisha,
    vendorDisbursedPoisha,
    ownLiquidCashPoisha,
    liquidityCoveragePercent,
    withdrawableCoveragePercent,
  };
}

export interface WaterfallStep {
  key:
    | 'gross_sales'
    | 'supplier_payable'
    | 'promo_subsidy'
    | 'ad_spend'
    | 'ops_return_loss'
    | 'net_profit';
  labelBn: string;
  labelEn: string;
  deltaPoisha: Poisha;
  basePoisha: Poisha;
  topPoisha: Poisha;
  runningPoisha: Poisha;
  kind: 'inflow' | 'deduction' | 'result_profit' | 'result_loss';
}

export interface PnlWaterfallResult {
  steps: WaterfallStep[];
  grossSalesPoisha: Poisha;
  opsAndReturnTotalPoisha: Poisha;
  netProfitPoisha: Poisha;
  netMarginPercent: number;
  returnDragPercent: number;
}

export function buildPnlWaterfall(
  moneyMapPnl: MoneyMapAndPnlDTO | null,
): PnlWaterfallResult {
  const grossSalesPoisha = moneyMapPnl?.deliveredGrossSalesPoisha ?? 0;
  const supplierPayable = moneyMapPnl?.totalSupplierPayablePoisha ?? 0;
  const promoSubsidy = moneyMapPnl?.totalPromoDiscountPoisha ?? 0;
  const adSpend = moneyMapPnl?.totalAdSpendPoisha ?? 0;
  const returnLoss = moneyMapPnl?.totalUnrecoveredCourierCostPoisha ?? 0;
  const opsAndReturnTotalPoisha =
    (moneyMapPnl?.totalPackagingCostPoisha ?? 0) +
    returnLoss +
    (moneyMapPnl?.totalDamageLossPoisha ?? 0) +
    (moneyMapPnl?.totalOtherExpensesPoisha ?? 0);

  const netProfitPoisha =
    moneyMapPnl?.autoNetProfitPoisha ??
    grossSalesPoisha -
      supplierPayable -
      promoSubsidy -
      adSpend -
      opsAndReturnTotalPoisha;

  let running = grossSalesPoisha;
  const steps: WaterfallStep[] = [
    {
      key: 'gross_sales',
      labelBn: 'ডেলিভারড বিক্রি',
      labelEn: 'Delivered Sales',
      deltaPoisha: grossSalesPoisha,
      basePoisha: 0,
      topPoisha: grossSalesPoisha,
      runningPoisha: grossSalesPoisha,
      kind: 'inflow',
    },
  ];

  const deductions: Array<{
    key: WaterfallStep['key'];
    labelBn: string;
    labelEn: string;
    amount: Poisha;
  }> = [
    {
      key: 'supplier_payable',
      labelBn: 'সাপ্লায়ার প্রদেয়',
      labelEn: 'Supplier Payable',
      amount: supplierPayable,
    },
    {
      key: 'promo_subsidy',
      labelBn: 'প্রোমো ভর্তুকি',
      labelEn: 'Promo Subsidy',
      amount: promoSubsidy,
    },
    {
      key: 'ad_spend',
      labelBn: 'অ্যাড স্পেন্ড',
      labelEn: 'Ad Spend',
      amount: adSpend,
    },
    {
      key: 'ops_return_loss',
      labelBn: 'প্যাকিং ও রিটার্ন',
      labelEn: 'Ops & Return Loss',
      amount: opsAndReturnTotalPoisha,
    },
  ];

  for (const ded of deductions) {
    const prev = running;
    const next = prev - ded.amount;
    steps.push({
      key: ded.key,
      labelBn: ded.labelBn,
      labelEn: ded.labelEn,
      deltaPoisha: -ded.amount,
      basePoisha: Math.min(prev, next),
      topPoisha: Math.max(prev, next),
      runningPoisha: next,
      kind: 'deduction',
    });
    running = next;
  }

  steps.push({
    key: 'net_profit',
    labelBn: netProfitPoisha < 0 ? 'নিট ক্ষতি' : 'নিট লাভ',
    labelEn: netProfitPoisha < 0 ? 'Net Loss' : 'Net Profit',
    deltaPoisha: netProfitPoisha,
    basePoisha: Math.min(0, netProfitPoisha),
    topPoisha: Math.max(0, netProfitPoisha),
    runningPoisha: netProfitPoisha,
    kind: netProfitPoisha < 0 ? 'result_loss' : 'result_profit',
  });

  const netMarginPercent =
    grossSalesPoisha > 0
      ? Number(((netProfitPoisha / grossSalesPoisha) * 100).toFixed(1))
      : 0;
  const returnDragPercent =
    grossSalesPoisha > 0
      ? Number(((returnLoss / grossSalesPoisha) * 100).toFixed(1))
      : 0;

  return {
    steps,
    grossSalesPoisha,
    opsAndReturnTotalPoisha,
    netProfitPoisha,
    netMarginPercent,
    returnDragPercent,
  };
}

export interface ExpenseCategorySummary {
  category: ExpenseCategoryKey;
  totalPoisha: Poisha;
  entriesCount: number;
  recurringCount: number;
  sharePercent: number;
}

const EXPENSE_CATEGORIES: readonly ExpenseCategoryKey[] = [
  'ad_spend',
  'packaging',
  'courier_return_loss',
  'damage_compensation',
  'office_ops',
];

export function buildExpenseCategoryBreakdown(
  expenses: ExpenseLedgerRecord[],
): {
  categories: ExpenseCategorySummary[];
  totalPoisha: Poisha;
  recurringPoisha: Poisha;
} {
  const buckets = new Map<
    ExpenseCategoryKey,
    { totalPoisha: Poisha; entriesCount: number; recurringCount: number }
  >();
  for (const cat of EXPENSE_CATEGORIES) {
    buckets.set(cat, { totalPoisha: 0, entriesCount: 0, recurringCount: 0 });
  }

  let totalPoisha = 0;
  let recurringPoisha = 0;

  for (const item of expenses) {
    totalPoisha += item.amountPoisha;
    if (item.isRecurring) recurringPoisha += item.amountPoisha;
    const existing = buckets.get(item.category) ?? {
      totalPoisha: 0,
      entriesCount: 0,
      recurringCount: 0,
    };
    existing.totalPoisha += item.amountPoisha;
    existing.entriesCount += 1;
    if (item.isRecurring) existing.recurringCount += 1;
    buckets.set(item.category, existing);
  }

  const categories: ExpenseCategorySummary[] = [...buckets.entries()]
    .map(([category, stats]) => ({
      category,
      totalPoisha: stats.totalPoisha,
      entriesCount: stats.entriesCount,
      recurringCount: stats.recurringCount,
      sharePercent:
        totalPoisha > 0
          ? Number(((stats.totalPoisha / totalPoisha) * 100).toFixed(1))
          : 0,
    }))
    .sort((a, b) => b.totalPoisha - a.totalPoisha);

  return { categories, totalPoisha, recurringPoisha };
}

export interface RankedChannelRoasItem {
  source: string;
  ordersCount: number;
  revenuePoisha: Poisha;
  adSpendPoisha: Poisha;
  cpoPoisha: Poisha;
  roasMultiple: string;
  roasNumeric: number;
  revenueSharePercent: number;
  healthTier: 'strong' | 'moderate' | 'watch';
}

export function parseRoasMultiple(roasMultiple: string): number {
  const cleaned = roasMultiple.replace(/[^0-9.-]/g, '');
  const parsed = Number.parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function rankChannelRoas(
  channelRoas: MoneyMapAndPnlDTO['channelRoas'],
): RankedChannelRoasItem[] {
  const totalRevenue = channelRoas.reduce((sum, ch) => sum + ch.revenuePoisha, 0);

  return [...channelRoas]
    .map((ch) => {
      const roasNumeric =
        ch.adSpendPoisha > 0
          ? Number((ch.revenuePoisha / ch.adSpendPoisha).toFixed(2))
          : parseRoasMultiple(ch.roasMultiple);

      const healthTier: RankedChannelRoasItem['healthTier'] =
        ch.adSpendPoisha === 0 && ch.revenuePoisha > 0
          ? 'strong'
          : roasNumeric >= 3
            ? 'strong'
            : roasNumeric >= 1.5
              ? 'moderate'
              : 'watch';

      return {
        ...ch,
        roasNumeric,
        revenueSharePercent:
          totalRevenue > 0
            ? Number(((ch.revenuePoisha / totalRevenue) * 100).toFixed(1))
            : 0,
        healthTier,
      };
    })
    .sort((a, b) => {
      if (b.roasNumeric !== a.roasNumeric) return b.roasNumeric - a.roasNumeric;
      return b.revenuePoisha - a.revenuePoisha;
    });
}

export interface ProductMarginRankingItem {
  variantId: string;
  productNameBn: string;
  variantTitleBn: string;
  publicSku: string;
  vendorNameBn: string;
  salePricePoisha: Poisha;
  supplierPayablePoisha: Poisha;
  platformMarginPoisha: Poisha;
  marginPercent: number;
  soldLast30Days: number;
  returnRatePercent: number;
  estimated30dMarginContributionPoisha: Poisha;
  stockAvailable: number;
  isLowStock: boolean;
  riskReasons: Array<'negative_margin' | 'thin_margin' | 'high_return'>;
}

export function rankProductMargins(product360: Product360VariantDTO[]): {
  topProfitable: ProductMarginRankingItem[];
  thinOrLossRisk: ProductMarginRankingItem[];
  averageMarginPercent: number;
} {
  const normalized: ProductMarginRankingItem[] = product360
    .filter((p) => p.salePricePoisha > 0)
    .map((p) => {
      const supplierPayablePoisha =
        p.supplierPayablePoisha ?? p.supplierCostPoisha ?? 0;
      const platformMarginPoisha =
        p.platformMarginPoisha ?? p.salePricePoisha - supplierPayablePoisha;
      const marginPercent = Number(
        ((platformMarginPoisha / p.salePricePoisha) * 100).toFixed(1),
      );
      const riskReasons: ProductMarginRankingItem['riskReasons'] = [];
      if (platformMarginPoisha <= 0) {
        riskReasons.push('negative_margin');
      } else if (marginPercent < 12) {
        riskReasons.push('thin_margin');
      }
      if (p.returnRatePercent >= 15) {
        riskReasons.push('high_return');
      }

      return {
        variantId: p.variantId,
        productNameBn: p.productNameBn,
        variantTitleBn: p.variantTitleBn,
        publicSku: p.publicSku,
        vendorNameBn: p.vendorNameBn,
        salePricePoisha: p.salePricePoisha,
        supplierPayablePoisha,
        platformMarginPoisha,
        marginPercent,
        soldLast30Days: p.soldLast30Days,
        returnRatePercent: p.returnRatePercent,
        estimated30dMarginContributionPoisha:
          platformMarginPoisha * Math.max(0, p.soldLast30Days),
        stockAvailable: p.stockAvailable,
        isLowStock: p.isLowStock,
        riskReasons,
      };
    });

  const topProfitable = [...normalized]
    .filter((item) => item.platformMarginPoisha > 0)
    .sort((a, b) => {
      if (b.estimated30dMarginContributionPoisha !== a.estimated30dMarginContributionPoisha) {
        return (
          b.estimated30dMarginContributionPoisha -
          a.estimated30dMarginContributionPoisha
        );
      }
      return b.platformMarginPoisha - a.platformMarginPoisha;
    })
    .slice(0, 6);

  const riskyOnly = normalized.filter((item) => item.riskReasons.length > 0);
  const thinOrLossRisk = (
    riskyOnly.length > 0
      ? [...riskyOnly]
      : [...normalized].sort((a, b) => a.marginPercent - b.marginPercent).slice(0, 4)
  )
    .sort((a, b) => a.marginPercent - b.marginPercent)
    .slice(0, 6);

  const averageMarginPercent =
    normalized.length > 0
      ? Number(
          (
            normalized.reduce((sum, item) => sum + item.marginPercent, 0) /
            normalized.length
          ).toFixed(1),
        )
      : 0;

  return { topProfitable, thinOrLossRisk, averageMarginPercent };
}

export interface PromoVatSimulationInput {
  orderSubtotalPoisha: Poisha;
  supplierPayablePoisha: Poisha;
  discountType: PromoRuleInput['discountType'];
  /** For `percentage_bp`, basis points (e.g. 1000 = 10%). For `fixed_poisha`, exact Poisha. */
  discountValue: number;
  maxDiscountPoisha?: Poisha | null;
  /** Optional Site Settings VAT rate in basis points (0..2500, defaults to 500 = 5%). */
  vatOnMarginBps?: number;
}

export interface PromoVatSimulationResult {
  orderSubtotalPoisha: Poisha;
  supplierPayablePoisha: Poisha;
  grossPlatformMarginPoisha: Poisha;
  customerPayablePoisha: Poisha;
  appliedDiscountPoisha: Poisha;
  netMarginBeforeVatPoisha: Poisha;
  vatOnMarginBps: number;
  vatOnMarginPoisha: Poisha;
  retainedPlatformProfitPoisha: Poisha;
  marginRetainedPercent: number;
  safetyStatus: 'safe' | 'thin' | 'erosion';
  maxSafeDiscountPoisha: Poisha;
}

export function simulatePromoVatImpact(
  input: PromoVatSimulationInput,
): PromoVatSimulationResult {
  const subtotal = Math.max(0, Math.round(input.orderSubtotalPoisha));
  const payable = Math.max(0, Math.round(input.supplierPayablePoisha));
  const grossPlatformMarginPoisha = Math.max(0, subtotal - payable);

  let rawDiscount: number;
  if (input.discountType === 'percentage_bp') {
    const safeBp = Math.max(0, Math.min(10000, Math.round(input.discountValue)));
    rawDiscount = applyBasisPointsHalfUp(subtotal, safeBp);
  } else {
    rawDiscount = Math.max(0, Math.round(input.discountValue));
  }

  if (
    input.maxDiscountPoisha !== null &&
    input.maxDiscountPoisha !== undefined &&
    input.maxDiscountPoisha > 0
  ) {
    rawDiscount = Math.min(rawDiscount, Math.round(input.maxDiscountPoisha));
  }

  const appliedDiscountPoisha = Math.min(subtotal, rawDiscount);
  const customerPayablePoisha = Math.max(0, subtotal - appliedDiscountPoisha);
  const netMarginBeforeVatPoisha =
    grossPlatformMarginPoisha - appliedDiscountPoisha;

  const rawVatBps = input.vatOnMarginBps;
  const vatOnMarginBps =
    typeof rawVatBps === 'number' &&
    Number.isSafeInteger(rawVatBps) &&
    rawVatBps >= 0 &&
    rawVatBps <= 2500
      ? rawVatBps
      : 500;

  const vatOnMarginPoisha =
    netMarginBeforeVatPoisha > 0
      ? applyBasisPointsHalfUp(netMarginBeforeVatPoisha, vatOnMarginBps)
      : 0;
  const retainedPlatformProfitPoisha =
    netMarginBeforeVatPoisha - vatOnMarginPoisha;

  const marginRetainedPercent =
    grossPlatformMarginPoisha > 0
      ? Number(
          (
            (retainedPlatformProfitPoisha / grossPlatformMarginPoisha) *
            100
          ).toFixed(1),
        )
      : 0;

  const safetyStatus: PromoVatSimulationResult['safetyStatus'] =
    retainedPlatformProfitPoisha <= 0
      ? 'erosion'
      : marginRetainedPercent < 30
        ? 'thin'
        : 'safe';

  return {
    orderSubtotalPoisha: subtotal,
    supplierPayablePoisha: payable,
    grossPlatformMarginPoisha,
    customerPayablePoisha,
    appliedDiscountPoisha,
    netMarginBeforeVatPoisha,
    vatOnMarginBps,
    vatOnMarginPoisha,
    retainedPlatformProfitPoisha,
    marginRetainedPercent,
    safetyStatus,
    maxSafeDiscountPoisha: grossPlatformMarginPoisha,
  };
}
