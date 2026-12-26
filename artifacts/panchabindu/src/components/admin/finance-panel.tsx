'use client';

import * as React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Flame,
  Percent,
  Receipt,
  RotateCcw,
  Search,
  ShieldCheck,
  Tag,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { adminFetch as fetch } from '@/lib/admin/admin-fetch';
import { downloadCsv } from '@/lib/analytics/csv';
import { localizedField } from '@/lib/i18n/ui-text';
import { formatLocaleDateTime, formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { formatPoishaToBdt, parseTakaStringToPoisha } from '@/lib/money';
import type { OrderSource } from '@/types/database.types';
import type { PromoRuleInput } from '@/types/domain';
import {
  buildCashflowPipeline,
  buildExpenseCategoryBreakdown,
  buildPnlWaterfall,
  rankChannelRoas,
  rankProductMargins,
  resolveDefaultFinanceTab,
  resolveVisibleFinanceTabs,
  type FinanceTabId,
} from '@/lib/admin/finance-analytics';
import type {
  ExpenseCategoryKey,
  ExpenseLedgerRecord,
  MoneyMapAndPnlDTO,
  Product360VariantDTO,
  StockIntakeVariantDTO,
} from '@/lib/admin/phase4c-service';
import type {
  CustomerRefundExecutionRecord,
  ExecutiveAccountingSummaryDTO,
  FlashSaleCampaignRecord,
} from '@/lib/admin/phase7-service';
import { resolveStockIntakeOptions } from '@/lib/admin/stock-intake-options';
import { dashboardDayKey } from './dashboard-summary';
import { Badge, Button, Card, FunctionInfoBadge, Input } from '../ui/primitives';
import {
  AnimatedPercentCounter,
  AnimatedPoishaCounter,
  CourierEscrowCashflowMap,
  EscrowMaturityPipelineCard,
  ExpenseCategoryBreakdownChart,
  FinanceRadialGauge,
  PnlWaterfallChart,
  ProductMarginRankingCard,
  PromoVatSimulatorCard,
} from './finance-visuals';

type SupportedLocale = 'bn' | 'en';

const EXPENSE_CATEGORY_LABELS: Record<string, { bn: string; en: string }> = {
  ad_spend: { bn: 'অ্যাড স্পেন্ড (বুস্টিং)', en: 'Ad Spend' },
  packaging: { bn: 'প্যাকেজিং', en: 'Packaging' },
  courier_return_loss: { bn: 'কুরিয়ার রিটার্ন ক্ষতি', en: 'Courier Return Loss' },
  damage_compensation: { bn: 'ড্যামেজ / ক্ষতিপূরণ', en: 'Damage Loss' },
  office_ops: { bn: 'অফিস পরিচালনা খরচ', en: 'Office Operations' },
};

const ORDER_CHANNEL_LABELS: Record<string, { bn: string; en: string }> = {
  storefront: { bn: 'স্টোরফ্রন্ট', en: 'Storefront' },
  facebook: { bn: 'ফেসবুক', en: 'Facebook' },
  whatsapp: { bn: 'হোয়াটসঅ্যাপ', en: 'WhatsApp' },
  instagram: { bn: 'ইনস্টাগ্রাম', en: 'Instagram' },
  phone_call: { bn: 'ফোন কল', en: 'Phone Call' },
  general: { bn: 'সাধারণ', en: 'General' },
  other: { bn: 'অন্যান্য', en: 'Other' },
};

const TAB_ICONS: Record<FinanceTabId, React.ComponentType<React.SVGProps<SVGSVGElement>>> = {
  money_map: Wallet,
  pnl: BarChart3,
  expenses: TrendingUp,
  vat_escrow: FileSpreadsheet,
  promos: Tag,
};

function tryParsePoishaInput(raw: string): number | null {
  if (!raw || raw.trim() === '') return null;
  try {
    return parseTakaStringToPoisha(raw);
  } catch {
    return null;
  }
}

function isValidCalendarDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const parsed = new Date(`${dateStr}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === dateStr;
}

function formatDhakaDateEndIso(dateStr: string): string {
  return new Date(`${dateStr}T23:59:59.999+06:00`).toISOString();
}

export interface FinanceProduct360AndExpensesPanelProps {
  locale: SupportedLocale;
  isSuperAdmin: boolean;
  isVendor: boolean;
  roleSlug: string;
  initialTab?: FinanceTabId;
  product360?: Product360VariantDTO[];
  /** Optional variant list used only as picker options for Flash Campaigns. */
  stockVariantOptions?: StockIntakeVariantDTO[];
  moneyMapPnl: MoneyMapAndPnlDTO | null;
  expenses: ExpenseLedgerRecord[];
  promoCodes: PromoRuleInput[];
  flashCampaigns?: FlashSaleCampaignRecord[];
  flashCampaignsEnabled?: boolean;
  executiveAccounting?: ExecutiveAccountingSummaryDTO | null;
  customerRefunds?: CustomerRefundExecutionRecord[];
  availableOrderNos?: string[];
  vatOnMarginBps?: number;
  onRefreshWorkspace: () => Promise<void>;
}

export function FinanceProduct360AndExpensesPanel({
  locale,
  isSuperAdmin,
  isVendor,
  roleSlug,
  initialTab,
  product360 = [],
  stockVariantOptions,
  moneyMapPnl,
  expenses,
  promoCodes,
  flashCampaigns = [],
  executiveAccounting,
  customerRefunds = [],
  availableOrderNos = [],
  vatOnMarginBps,
  onRefreshWorkspace,
}: FinanceProduct360AndExpensesPanelProps) {
  const prefersReduced = useReducedMotion();
  const isBn = locale === 'bn';
  const t = React.useCallback((bnText: string, enText: string) => (isBn ? bnText : enText), [isBn]);

  const rawVatBps = executiveAccounting?.vatOnMarginBps ?? vatOnMarginBps;
  const effectiveVatBps =
    typeof rawVatBps === 'number' &&
    Number.isSafeInteger(rawVatBps) &&
    rawVatBps >= 0 &&
    rawVatBps <= 2500
      ? rawVatBps
      : 500;
  const vatPctEn = `${new Intl.NumberFormat('en-BD', { maximumFractionDigits: 2 }).format(effectiveVatBps / 100)}%`;
  const vatPctBn = `${new Intl.NumberFormat('bn-BD', { maximumFractionDigits: 2 }).format(effectiveVatBps / 100)}%`;

  const variantOptions = React.useMemo(
    () => resolveStockIntakeOptions(stockVariantOptions, product360),
    [stockVariantOptions, product360],
  );

  const visibleTabs = React.useMemo(
    () => resolveVisibleFinanceTabs(isSuperAdmin, roleSlug),
    [isSuperAdmin, roleSlug],
  );

  const [financeTab, setFinanceTab] = React.useState<FinanceTabId>(() =>
    initialTab && visibleTabs.some((tab) => tab.id === initialTab) ? initialTab : resolveDefaultFinanceTab(isSuperAdmin),
  );

  React.useEffect(() => {
    if (!visibleTabs.some((tab) => tab.id === financeTab)) {
      setFinanceTab(resolveDefaultFinanceTab(isSuperAdmin));
    }
  }, [visibleTabs, financeTab, isSuperAdmin]);

  const [feedback, setFeedback] = React.useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Expense filters
  const [expCategoryFilter, setExpCategoryFilter] = React.useState<string>('all');
  const [expChannelFilter, setExpChannelFilter] = React.useState<string>('all');
  const [showAllExpenses, setShowAllExpenses] = React.useState<boolean>(false);

  // Expense / Ad Spend Form State
  const todayIso = dashboardDayKey(new Date());
  const [expCategory, setExpCategory] = React.useState<ExpenseCategoryKey>('ad_spend');
  const [expChannel, setExpChannel] = React.useState<OrderSource | 'general'>('facebook');
  const [expCampaign, setExpCampaign] = React.useState<string>('FB-Boost-Winter');
  const [expAmountTaka, setExpAmountTaka] = React.useState<string>('1500');
  const [expDate, setExpDate] = React.useState<string>(todayIso);
  const [expRecurring, setExpRecurring] = React.useState<boolean>(false);
  const [expNoteBn, setExpNoteBn] = React.useState<string>(
    'ফেসবুক বুস্টিং ও রিলস অ্যাড স্পেন্ড',
  );
  const [submittingExp, setSubmittingExp] = React.useState(false);

  // Customer Refund Form State
  const [refundOrderNo, setRefundOrderNo] = React.useState<string>(
    availableOrderNos[0] ?? '',
  );
  const [refundAmountBdt, setRefundAmountBdt] = React.useState<string>('500');
  const [refundChannel, setRefundChannel] = React.useState<'bkash_manual' | 'bank_transfer'>(
    'bkash_manual',
  );
  const [refundTrxRef, setRefundTrxRef] = React.useState<string>('');
  const [refundReasonBn, setRefundReasonBn] = React.useState<string>(
    'অর্ডার বাতিল বা রিটার্নের কারণে গ্রাহক রিফান্ড।',
  );
  const [submittingRefund, setSubmittingRefund] = React.useState(false);
  const [resolvingRefundId, setResolvingRefundId] = React.useState<string | null>(null);
  React.useEffect(() => {
    // Do not overwrite an operator's partially typed order number.
    if (!refundOrderNo && availableOrderNos.length > 0) setRefundOrderNo(availableOrderNos[0]);
  }, [availableOrderNos, refundOrderNo]);
  // workspace-policy quarantines creation regardless of the storefront flag.
  const canCreateFlashCampaign = false;

  // Promo Code Directory Filters + Form State
  const [promoSearch, setPromoSearch] = React.useState<string>('');
  const [promoStatusFilter, setPromoStatusFilter] = React.useState<'all' | 'active' | 'paused'>('all');
  const [promoCodeStr, setPromoCodeStr] = React.useState<string>('WINTER150');
  const [promoType, setPromoType] = React.useState<'percentage_bp' | 'fixed_poisha'>(
    'fixed_poisha',
  );
  const [promoValueInput, setPromoValueInput] = React.useState<string>('150');
  const [promoMinOrderTaka, setPromoMinOrderTaka] = React.useState<string>('1500');
  const [promoMaxCapTaka, setPromoMaxCapTaka] = React.useState<string>('');
  const [promoExpiresDate, setPromoExpiresDate] = React.useState<string>('');
  const [promoIsActive, setPromoIsActive] = React.useState<boolean>(true);
  const [editingPromoCode, setEditingPromoCode] = React.useState<string | null>(null);
  const [submittingPromo, setSubmittingPromo] = React.useState(false);
  const [togglingPromoCode, setTogglingPromoCode] = React.useState<string | null>(null);

  const resetPromoForm = React.useCallback(() => {
    setEditingPromoCode(null);
    setPromoCodeStr('');
    setPromoType('fixed_poisha');
    setPromoValueInput('');
    setPromoMinOrderTaka('0');
    setPromoMaxCapTaka('');
    setPromoExpiresDate('');
    setPromoIsActive(true);
  }, []);

  // Flash Campaign Builder State
  const [flashCode, setFlashCode] = React.useState<string>('FLASH-150');
  const [flashTitleBn, setFlashTitleBn] = React.useState<string>('তাঁত ও জামদানি ফ্ল্যাশ ছাড়');
  const [flashVariantId, setFlashVariantId] = React.useState<string>(
    variantOptions[0]?.variantId ?? '',
  );
  React.useEffect(() => {
    if (!flashVariantId && variantOptions[0]) {
      setFlashVariantId(variantOptions[0].variantId);
    }
  }, [flashVariantId, variantOptions]);
  const [flashDiscountTaka, setFlashDiscountTaka] = React.useState<string>('150');
  const [flashQuota, setFlashQuota] = React.useState<string>('25');
  const [submittingFlash, setSubmittingFlash] = React.useState(false);

  const selectedFlashProductMeta = React.useMemo(() => {
    return product360.find((p) => p.variantId === flashVariantId) ?? null;
  }, [product360, flashVariantId]);

  // Derived Analytics View Models
  const cashflowPipeline = React.useMemo(
    () => buildCashflowPipeline(moneyMapPnl, executiveAccounting),
    [moneyMapPnl, executiveAccounting],
  );

  const pnlWaterfall = React.useMemo(
    () => buildPnlWaterfall(moneyMapPnl),
    [moneyMapPnl],
  );

  const expenseBreakdown = React.useMemo(
    () => buildExpenseCategoryBreakdown(expenses),
    [expenses],
  );

  const rankedRoas = React.useMemo(
    () => rankChannelRoas(moneyMapPnl?.channelRoas ?? []),
    [moneyMapPnl],
  );

  const productMargins = React.useMemo(
    () => rankProductMargins(product360),
    [product360],
  );

  const filteredExpenses = React.useMemo(() => {
    return expenses.filter((exp) => {
      if (expCategoryFilter !== 'all' && exp.category !== expCategoryFilter) return false;
      if (expChannelFilter !== 'all' && exp.sourceChannel !== expChannelFilter) return false;
      return true;
    });
  }, [expenses, expCategoryFilter, expChannelFilter]);

  const filteredExpenseTotalPoisha = React.useMemo(
    () => filteredExpenses.reduce((sum, e) => sum + e.amountPoisha, 0),
    [filteredExpenses],
  );

  const filteredPromoCodes = React.useMemo(() => {
    const q = promoSearch.trim().toUpperCase();
    return promoCodes.filter((p) => {
      if (promoStatusFilter === 'active' && !p.isActive) return false;
      if (promoStatusFilter === 'paused' && p.isActive) return false;
      if (q && !p.code.toUpperCase().includes(q)) return false;
      return true;
    });
  }, [promoCodes, promoSearch, promoStatusFilter]);

  const pendingRefundCount = React.useMemo(
    () => customerRefunds.filter((r) => r.status === 'pending_approval').length,
    [customerRefunds],
  );

  const activePromoCount = React.useMemo(
    () => promoCodes.filter((p) => p.isActive).length,
    [promoCodes],
  );

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentIdx: number) => {
    if (visibleTabs.length === 0) return;
    const selectTab = (index: number) => {
      const next = visibleTabs[index];
      setFinanceTab(next.id);
      document.getElementById(`finance-tab-${next.id}`)?.focus();
    };
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      selectTab((currentIdx + 1) % visibleTabs.length);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      selectTab((currentIdx - 1 + visibleTabs.length) % visibleTabs.length);
    } else if (e.key === 'Home') {
      e.preventDefault();
      selectTab(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      selectTab(visibleTabs.length - 1);
    }
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountPoisha = tryParsePoishaInput(expAmountTaka);
    const campaignName = expCampaign.trim();
    const expenseDate = (expDate || todayIso).trim();
    const noteBn = expNoteBn.trim();

    if (amountPoisha === null || amountPoisha < 100) {
      setFeedback({
        type: 'error',
        text: t(
          'সঠিক খরচের পরিমাণ (কমপক্ষে ১ টাকা / ২ দশমিক ঘর পর্যন্ত) লিখুন।',
          'Enter a valid expense amount (at least 1 BDT with up to 2 decimal places).',
        ),
      });
      return;
    }
    if (!campaignName || campaignName.length > 160) {
      setFeedback({
        type: 'error',
        text: t(
          'ক্যাম্পেইন বা খাতের নাম ১ থেকে ১৬০ অক্ষরের মধ্যে দিন।',
          'Campaign name must be between 1 and 160 characters.',
        ),
      });
      return;
    }
    if (!isValidCalendarDate(expenseDate)) {
      setFeedback({
        type: 'error',
        text: t(
          'খরচের তারিখটি একটি বৈধ YYYY-MM-DD তারিখ হতে হবে।',
          'Expense date must be a valid YYYY-MM-DD calendar date.',
        ),
      });
      return;
    }
    if (noteBn.length < 2 || noteBn.length > 1000) {
      setFeedback({
        type: 'error',
        text: t(
          'বিবরণ / নোট কমপক্ষে ২ অক্ষরের হতে হবে।',
          'Description / note must be at least 2 characters.',
        ),
      });
      return;
    }

    setSubmittingExp(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'add_expense_or_ad',
          category: expCategory,
          sourceChannel: expChannel,
          campaignName,
          amountPoisha,
          expenseDate,
          isRecurring: expRecurring,
          noteBn,
        }),
      });
      const data = (await res.json()) as { success: boolean; errorBn?: string };
      if (res.ok && data.success) {
        setFeedback({
          type: 'success',
          text: t(
            'খরচ / অ্যাড স্পেন্ড লেজারে সংরক্ষিত হয়েছে।',
            'Expense entry saved to ledger.',
          ),
        });
        setExpAmountTaka('');
        setExpCampaign('');
        setExpNoteBn('');
        await onRefreshWorkspace();
      } else {
        setFeedback({
          type: 'error',
          text: data.errorBn ?? t('খরচ সংরক্ষণ ব্যর্থ হয়েছে।', 'Failed to save expense.'),
        });
      }
    } catch {
      setFeedback({ type: 'error', text: t('নেটওয়ার্ক ত্রুটি।', 'Network error.') });
    } finally {
      setSubmittingExp(false);
    }
  };

  const handleUpsertPromo = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = promoCodeStr.trim().toUpperCase();
    if (code.length < 3 || code.length > 32) {
      setFeedback({
        type: 'error',
        text: t(
          'প্রোমো কোড ৩ থেকে ৩২ অক্ষরের মধ্যে হতে হবে।',
          'Promo code must be between 3 and 32 characters.',
        ),
      });
      return;
    }

    // Both BDT and percentage input use two exact decimal places:
    // 12.34 BDT -> 1234 poisha; 12.34% -> 1234 basis points.
    const value = tryParsePoishaInput(promoValueInput);
    if (value === null || value <= 0) {
      setFeedback({
        type: 'error',
        text: t(
          'সঠিক ডিসকাউন্ট মান লিখুন (০-এর বেশি এবং সর্বোচ্চ ২ দশমিক ঘর)।',
          'Discount value must be greater than 0 with up to 2 decimal places.',
        ),
      });
      return;
    }
    if (promoType === 'percentage_bp' && value > 10000) {
      setFeedback({
        type: 'error',
        text: t(
          'শতকরা ডিসকাউন্ট ০.০১% থেকে ১০০%-এর মধ্যে হতে হবে।',
          'Percentage discount must be between 0.01% and 100%.',
        ),
      });
      return;
    }

    const minOrderSubtotalPoisha = tryParsePoishaInput(promoMinOrderTaka);
    if (minOrderSubtotalPoisha === null || minOrderSubtotalPoisha < 0) {
      setFeedback({
        type: 'error',
        text: t(
          'সর্বনিম্ন অর্ডার অ্যামাউন্ট ০ বা তার বেশি হতে হবে।',
          'Minimum order amount must be 0 or greater.',
        ),
      });
      return;
    }

    let maxDiscountCapPoisha: number | null = null;
    if (promoMaxCapTaka.trim() !== '') {
      const parsedCap = tryParsePoishaInput(promoMaxCapTaka);
      if (parsedCap === null || parsedCap <= 0) {
        setFeedback({
          type: 'error',
          text: t(
            'সর্বোচ্চ ছাড় সীমা ০ টাকার বেশি হতে হবে অথবা ফাঁকা রাখুন।',
            'Max discount cap must be greater than 0 or left blank.',
          ),
        });
        return;
      }
      maxDiscountCapPoisha = parsedCap;
    }

    let expiresAt: string | null = null;
    const trimmedExpiry = promoExpiresDate.trim();
    if (trimmedExpiry !== '') {
      if (!isValidCalendarDate(trimmedExpiry)) {
        setFeedback({
          type: 'error',
          text: t(
            'মেয়াদ শেষের তারিখটি একটি বৈধ YYYY-MM-DD তারিখ হতে হবে।',
            'Expiry date must be a valid YYYY-MM-DD calendar date.',
          ),
        });
        return;
      }
      expiresAt = formatDhakaDateEndIso(trimmedExpiry);
    }

    setSubmittingPromo(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'upsert_promo_code',
          code,
          discountType: promoType,
          value,
          minOrderSubtotalPoisha,
          maxDiscountCapPoisha,
          isActive: promoIsActive,
          expiresAt,
        }),
      });
      const data = (await res.json()) as { success: boolean; errorBn?: string };
      if (res.ok && data.success) {
        setFeedback({
          type: 'success',
          text: t(
            `প্রোমো কোড ${code} সংরক্ষিত হয়েছে (মার্জিন থেকে সমন্বয়যোগ্য)।`,
            `Promo code ${code} saved (deducted from platform margin only).`,
          ),
        });
        resetPromoForm();
        await onRefreshWorkspace();
      } else {
        setFeedback({
          type: 'error',
          text: data.errorBn ?? t('প্রোমো কোড সংরক্ষণ করা যায়নি।', 'Could not save promo code.'),
        });
      }
    } catch {
      setFeedback({ type: 'error', text: t('নেটওয়ার্ক ত্রুটি।', 'Network error.') });
    } finally {
      setSubmittingPromo(false);
    }
  };

  const handleTogglePromoActive = async (promo: PromoRuleInput) => {
    setTogglingPromoCode(promo.code);
    setFeedback(null);
    try {
      const nextActive = !promo.isActive;
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'upsert_promo_code',
          code: promo.code,
          discountType: promo.discountType,
          value: promo.discountValue,
          minOrderSubtotalPoisha: promo.minOrderSubtotalPoisha,
          maxDiscountCapPoisha: promo.maxDiscountPoisha ?? null,
          isActive: nextActive,
        }),
      });
      const data = (await res.json()) as { success: boolean; errorBn?: string };
      if (res.ok && data.success) {
        setFeedback({
          type: 'success',
          text: t(
            `প্রোমো ${promo.code} এখন ${nextActive ? 'সক্রিয়' : 'বিরত'} করা হয়েছে।`,
            `Promo ${promo.code} is now ${nextActive ? 'Active' : 'Paused'}.`,
          ),
        });
        await onRefreshWorkspace();
      } else {
        setFeedback({
          type: 'error',
          text: data.errorBn ?? t('স্ট্যাটাস পরিবর্তন করা যায়নি।', 'Failed to toggle promo.'),
        });
      }
    } catch {
      setFeedback({ type: 'error', text: t('নেটওয়ার্ক ত্রুটি।', 'Network error.') });
    } finally {
      setTogglingPromoCode(null);
    }
  };

  const handleCreateFlashCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!flashVariantId) {
      setFeedback({
        type: 'error',
        text: t('একটি পণ্য ভ্যারিয়েন্ট নির্বাচন করুন।', 'Select a SKU variant first.'),
      });
      return;
    }
    setSubmittingFlash(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'create_flash_campaign',
          campaignCode: flashCode.trim().toUpperCase(),
          titleBn: flashTitleBn.trim(),
          variantId: flashVariantId,
          flashDiscountPoisha: parseTakaStringToPoisha(flashDiscountTaka),
          maxUnitsQuota: Math.max(1, Number(flashQuota) || 1),
        }),
      });
      const data = (await res.json()) as { success: boolean; errorBn?: string };
      if (res.ok && data.success) {
        setFeedback({
          type: 'success',
          text: t(
            `মার্জিন-সেফ ফ্ল্যাশ ক্যাম্পেইন ${flashCode.trim().toUpperCase()} চালু হয়েছে।`,
            `Margin-safe flash campaign ${flashCode.trim().toUpperCase()} created.`,
          ),
        });
        await onRefreshWorkspace();
      } else {
        setFeedback({
          type: 'error',
          text: data.errorBn ?? t('ফ্ল্যাশ ক্যাম্পেইন চালু করা যায়নি।', 'Failed to create flash campaign.'),
        });
      }
    } catch {
      setFeedback({ type: 'error', text: t('নেটওয়ার্ক ত্রুটি।', 'Network error.') });
    } finally {
      setSubmittingFlash(false);
    }
  };

  const handleExecuteCustomerRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    const orderNo = refundOrderNo.trim();
    const amountPoisha = tryParsePoishaInput(refundAmountBdt);
    const refundTrxId = refundTrxRef.trim();
    const reasonBn = refundReasonBn.trim();

    if (orderNo.length < 3) {
      setFeedback({
        type: 'error',
        text: t('সঠিক অর্ডার নম্বর লিখুন।', 'Enter a valid order number.'),
      });
      return;
    }
    if (amountPoisha === null || amountPoisha < 100) {
      setFeedback({
        type: 'error',
        text: t(
          'সঠিক রিফান্ড পরিমাণ (কমপক্ষে ১ টাকা) লিখুন।',
          'Enter a valid refund amount (at least 1 BDT).',
        ),
      });
      return;
    }
    if (refundTrxId.length < 4) {
      setFeedback({
        type: 'error',
        text: t(
          'TrxID / ভাউচার রেফারেন্স কমপক্ষে ৪ অক্ষরের হতে হবে।',
          'TrxID / reference must be at least 4 characters.',
        ),
      });
      return;
    }
    if (reasonBn.length < 5) {
      setFeedback({
        type: 'error',
        text: t(
          'রিফান্ডের কারণ কমপক্ষে ৫ অক্ষরের হতে হবে।',
          'Refund reason must be at least 5 characters.',
        ),
      });
      return;
    }

    setSubmittingRefund(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'execute_customer_refund',
          orderNo,
          refundAmountPoisha: amountPoisha,
          refundChannel,
          refundTrxId,
          reasonBn,
        }),
      });
      const data = (await res.json()) as {
        success: boolean;
        errorBn?: string;
        refund?: { refundCode: string };
      };
      if (res.ok && data.success) {
        setFeedback({
          type: 'success',
          text: t(
            `ম্যানুয়াল গ্রাহক রিফান্ড (${data.refund?.refundCode ?? ''}) রেকর্ড হয়েছে।`,
            `Manual customer refund (${data.refund?.refundCode ?? ''}) recorded.`,
          ),
        });
        setRefundTrxRef('');
        setRefundAmountBdt('');
        await onRefreshWorkspace();
      } else {
        setFeedback({
          type: 'error',
          text: data.errorBn ?? t('রিফান্ড সম্পন্ন করা যায়নি।', 'Failed to execute refund.'),
        });
      }
    } catch {
      setFeedback({ type: 'error', text: t('নেটওয়ার্ক ত্রুটি।', 'Network error.') });
    } finally {
      setSubmittingRefund(false);
    }
  };

  const handleResolveCustomerRefund = async (
    refundId: string,
    decision: 'approve' | 'reject',
  ) => {
    setResolvingRefundId(refundId);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'resolve_customer_refund',
          refundId,
          decision,
        }),
      });
      const data = (await res.json()) as { success: boolean; errorBn?: string };
      if (res.ok && data.success) {
        setFeedback({
          type: 'success',
          text: t(
            decision === 'approve'
              ? 'রিফান্ড অনুরোধ অনুমোদন ও পরিশোধিত চিহ্নিত হয়েছে।'
              : 'রিফান্ড অনুরোধ প্রত্যাখ্যান করা হয়েছে।',
            decision === 'approve'
              ? 'Customer refund approved and marked paid.'
              : 'Customer refund request rejected.',
          ),
        });
        await onRefreshWorkspace();
      } else {
        setFeedback({
          type: 'error',
          text: data.errorBn ?? t('রিফান্ড সিদ্ধান্ত সংরক্ষণ করা যায়নি।', 'Failed to resolve refund.'),
        });
      }
    } catch {
      setFeedback({ type: 'error', text: t('নেটওয়ার্ক ত্রুটি।', 'Network error.') });
    } finally {
      setResolvingRefundId(null);
    }
  };

  if (!isVendor && visibleTabs.length === 0) {
    return <Card surface="surface" padding="md"><p role="status">{t('এই ভূমিকায় ফাইন্যান্স ডেটা দেখার অনুমতি নেই।', 'Finance data is not available for this role.')}</p></Card>;
  }

  if (isVendor) {
    return (
      <section className="space-y-4">
        <Card surface="surface" padding="md" className="space-y-2">
          <div className="flex items-center gap-2">
            <h1 className="text-base font-bold text-ink">
              {t('ফাইন্যান্স ও এসক্রো পোর্টাল', 'Finance & Escrow Access')}
            </h1>
            <FunctionInfoBadge
              locale={locale}
              titleBn="ভেন্ডর আর্থিক পৃথকীকরণ"
              termEn="Role Isolation"
              explanationBn="ভেন্ডর অ্যাকাউন্ট থেকে নিজস্ব অর্ডার, কমিশন ও উত্তোলনযোগ্য ব্যালেন্স ভেন্ডর পোর্টালে দেখা যায়; প্ল্যাটফর্মের সামগ্রিক P&L ও প্রোমো ইঞ্জিন শুধুমাত্র অ্যাডমিন টিমের জন্য।"
              explanationEn="Vendor accounts view per-vendor escrow, orders, and payouts inside Vendor Portal. Platform-wide P&L, VAT, and promo rules remain isolated to Admin roles."
              impactBn="প্রত্যেক ভেন্ডরের নিজস্ব হিসাব ও কস্ট প্রাইস অন্যদের থেকে সম্পূর্ণ গোপন থাকে।"
              impactEn="Guarantees strict confidentiality between individual vendors and platform margin."
            />
          </div>
          <p className="text-xs text-muted">
            {t(
              'আপনার নিজস্ব আয়, ৭-দিনের এসক্রো লকড ব্যালেন্স এবং পেআউট অনুরোধ দেখতে বাম পাশের মেনু থেকে ভেন্ডর পোর্টাল ব্যবহার করুন।',
              'Use Vendor Portal from the sidebar to review your earnings, 7-day escrow hold, commission ledger, and payout requests.',
            )}
          </p>
        </Card>
      </section>
    );
  }

  return (
    <section className="space-y-5 pb-10 scroll-mt-24">
      {/* ====================================================================
          TOP EXECUTIVE HEADER + KPI PULSE + DEDICATED 5-TAB BAR
         ==================================================================== */}
      <div className="rounded-[var(--radius-lg)] border border-border bg-surface p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="admin-eyebrow">
              {t('পঞ্চবিন্দু ফাইন্যান্স ককপিট', 'Panchabindu Finance Cockpit')}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold text-ink tracking-tight">
                {t('ফাইন্যান্স, মানি ম্যাপ, ভ্যাট ও প্রোমো', 'Finance, Money Map, VAT & Promos')}
              </h1>
              <FunctionInfoBadge
                locale={locale}
                titleBn="সমন্বিত ফাইন্যান্স মডিউল"
                termEn="Poisha Accounting"
                explanationBn={`সমস্ত আর্থিক হিসাব পূর্ণসংখ্যা পয়সায় (১ টাকা = ১০০ পয়সা) সংরক্ষিত থাকে। কুরিয়ার ক্যাশ, ভেন্ডর এসক্রো দায়, ${vatPctBn} মার্জিন ভ্যাট (সাইট সেটিংস), খরচ/ROAS এবং মার্জিন-সেফ প্রোমো এখান থেকে নিয়ন্ত্রিত হয়।`}
                explanationEn={`All financial balances are persisted as exact integer Poisha (1 BDT = 100 Poisha) across Money Map, Auto P&L, ${vatPctEn} Margin VAT (from Site Settings), Expenses/ROAS, and Margin-Safe Promos.`}
                formula={`Net Retained Profit = Gross Commission - Promo Subsidy - ${vatPctEn} Margin VAT - Operating Expenses`}
                impactBn="রিয়েল-টাইম তরল ক্যাশ ও নিট লাভ-ক্ষতি সরাসরি নির্ধারণ করে; কোনো ভেন্ডর প্রদেয় পরিবর্তন করে না।"
                impactEn="Maintains audit-grade cashflow visibility while strictly isolating vendor principal payables."
              />
            </div>
            <p className="text-xs text-muted">
              {isSuperAdmin
                ? t(
                    `মানি ম্যাপ পাইপলাইন, P&L ওয়াটারফল, ডেলিভারড চ্যানেল ROAS, ${vatPctBn} মার্জিন ভ্যাট, ৭-দিন এসক্রো ও প্রোমো মার্জিন সিমুলেটর`,
                    `Cashflow pipeline, P&L waterfall, delivered-order ROAS, ${vatPctEn} margin VAT, 7-day escrow maturity & promo simulator`,
                  )
                : t(
                    'ডেলিভারড চ্যানেল ROAS/CPO ও অনুমোদিত অ্যাড স্পেন্ড লেজার',
                    'Delivered-order channel ROAS/CPO and the authorized ad spend ledger',
                  )}
            </p>
          </div>

          {/* Executive Quick Pulse Counters */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 lg:min-w-[480px]">
            {isSuperAdmin ? (
              <>
                <div className="p-2.5 rounded-[var(--radius-md)] border border-border bg-bg">
                  <span className="text-[11px] text-muted block truncate">
                    {t('ক্যাশ অনুমান', 'Cash Estimate')}
                  </span>
                  <AnimatedPoishaCounter
                    valuePoisha={cashflowPipeline.ownLiquidCashPoisha}
                    locale={locale}
                    className={`mt-0.5 block text-sm sm:text-base font-bold ${
                      cashflowPipeline.ownLiquidCashPoisha < 0 ? 'text-danger' : 'text-success'
                    }`}
                  />
                </div>
                <div className="p-2.5 rounded-[var(--radius-md)] border border-border bg-bg">
                  <span className="text-[11px] text-muted block truncate">
                    {t('ভ্যাট-পূর্ব P&L', 'P&L before VAT')}
                  </span>
                  <AnimatedPoishaCounter
                    valuePoisha={pnlWaterfall.netProfitPoisha}
                    locale={locale}
                    className={`mt-0.5 block text-sm sm:text-base font-bold ${
                      pnlWaterfall.netProfitPoisha < 0 ? 'text-danger' : 'text-ink'
                    }`}
                  />
                </div>
                <div className="p-2.5 rounded-[var(--radius-md)] border border-border bg-bg">
                  <span className="text-[11px] text-muted block truncate">
                    {t('ভেন্ডর এসক্রো দায়', 'Escrow Owed')}
                  </span>
                  <AnimatedPoishaCounter
                    valuePoisha={cashflowPipeline.totalEscrowOwedPoisha}
                    locale={locale}
                    className="mt-0.5 block text-sm sm:text-base font-bold text-warning"
                  />
                </div>
                <div className="p-2.5 rounded-[var(--radius-md)] border border-border bg-bg">
                  <span className="text-[11px] text-muted block truncate">
                    {t('নিট মার্জিন %', 'Net Margin %')}
                  </span>
                  <AnimatedPercentCounter
                    value={pnlWaterfall.netMarginPercent}
                    locale={locale}
                    className={`mt-0.5 block text-sm sm:text-base font-bold ${
                      pnlWaterfall.netMarginPercent < 0 ? 'text-danger' : 'text-success'
                    }`}
                  />
                </div>
              </>
            ) : (
              <>
                <div className="p-2.5 rounded-[var(--radius-md)] border border-border bg-bg">
                  <span className="text-[11px] text-muted block truncate">
                    {t('মোট অ্যাড ও খরচ', 'Tracked Spend')}
                  </span>
                  <AnimatedPoishaCounter
                    valuePoisha={expenseBreakdown.totalPoisha}
                    locale={locale}
                    className="mt-0.5 block text-sm sm:text-base font-bold text-ink"
                  />
                </div>
                <div className="p-2.5 rounded-[var(--radius-md)] border border-border bg-bg">
                  <span className="text-[11px] text-muted block truncate">
                    {t('অ্যাড খরচের চ্যানেল', 'Paid Ad Channels')}
                  </span>
                  <span className="mt-0.5 block font-mono text-sm sm:text-base font-bold tabular-nums text-success">
                    {formatLocaleNumber(rankedRoas.filter((channel) => channel.adSpendPoisha > 0).length, locale)}
                  </span>
                </div>
                <div className="p-2.5 rounded-[var(--radius-md)] border border-border bg-bg">
                  <span className="text-[11px] text-muted block truncate">
                    {t('ডেলিভারড চ্যানেল অর্ডার', 'Delivered Channel Orders')}
                  </span>
                  <span className="mt-0.5 block font-mono text-sm sm:text-base font-bold tabular-nums text-ink">
                    {formatLocaleNumber(rankedRoas.reduce((sum, channel) => sum + channel.ordersCount, 0), locale)}
                  </span>
                </div>
                <div className="p-2.5 rounded-[var(--radius-md)] border border-border bg-bg">
                  <span className="text-[11px] text-muted block truncate">
                    {t('শীর্ষ ডেলিভারড ROAS', 'Top Delivered-Order ROAS')}
                  </span>
                  <span className="mt-0.5 block font-mono text-sm sm:text-base font-bold text-ink truncate">
                    {rankedRoas[0]?.roasMultiple ?? '—'}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Dedicated Animated 5-Tab Bar */}
        <nav aria-label={t('ফাইন্যান্স ট্যাবসমূহ', 'Finance workspace tabs')} className="pt-1 border-t border-border">
          <div
            role="tablist"
            aria-label={t('ফাইন্যান্স বিভাগসমূহ', 'Finance sections')}
            className="flex items-center gap-1.5 overflow-x-auto scrollbar-none rounded-[var(--radius-md)] border border-border bg-bg p-1"
          >
            {visibleTabs.map((tab, idx) => {
              const Icon = TAB_ICONS[tab.id];
              const isActive = financeTab === tab.id;
              const badgeCount =
                tab.id === 'vat_escrow' && pendingRefundCount > 0
                  ? pendingRefundCount
                  : tab.id === 'promos'
                    ? activePromoCount
                    : null;

              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={`finance-tab-${tab.id}`}
                  aria-selected={isActive}
                  tabIndex={isActive ? 0 : -1}
                  aria-controls={`finance-panel-${tab.id}`}
                  onClick={() => setFinanceTab(tab.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  className={`relative min-h-[44px] px-3.5 sm:px-4 rounded-[var(--radius-sm)] whitespace-nowrap shrink-0 text-xs font-medium transition-colors cursor-pointer inline-flex items-center gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
                    isActive ? 'text-bg font-semibold' : 'text-muted hover:text-ink'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="finance-active-tab-pill"
                      transition={
                        prefersReduced
                          ? { duration: 0 }
                          : { type: 'spring', stiffness: 460, damping: 34 }
                      }
                      className="absolute inset-0 rounded-[var(--radius-sm)] bg-ink z-0"
                      aria-hidden="true"
                    />
                  )}
                  <Icon className="w-3.5 h-3.5 relative z-10 shrink-0" aria-hidden="true" />
                  <span className="relative z-10">{isBn ? tab.labelBn : tab.labelEn}</span>
                  {badgeCount !== null && (
                    <span
                      className={`relative z-10 px-1.5 py-0.5 rounded-[var(--radius-sm)] border text-[10px] font-mono tabular-nums ${
                        isActive
                          ? 'border-bg/30 text-bg'
                          : tab.id === 'vat_escrow' && pendingRefundCount > 0
                            ? 'border-warning text-warning'
                            : 'border-border text-muted'
                      }`}
                    >
                      {formatLocaleNumber(badgeCount, locale)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>
      </div>

      {isSuperAdmin && (
        <p role="note" className="rounded-[var(--radius-md)] border border-warning bg-bg p-3 text-xs text-muted">
          {t(
            `এগুলো লেজারভিত্তিক অনুমান, যাচাইকৃত ব্যাংক ব্যালেন্স নয়। ক্যাশ অনুমান = যাচাইকৃত অগ্রিম + কুরিয়ার রেমিট্যান্স − প্রদত্ত পেআউট − অনুমোদিত রিফান্ড − নথিভুক্ত খরচ − মোট ভেন্ডর এসক্রো (লকড + উত্তোলনযোগ্য + পেআউট হোল্ড); ঘাটতি ঋণাত্মক দেখাতে পারে। P&L ভ্যাট-পূর্ব; ভ্যাট বিভাগে সাইট সেটিংস অনুযায়ী ${vatPctBn} মার্জিন-ভিত্তিক অনুমান দেখানো হয়। রিফান্ড রেকর্ড করলে নিজে থেকে ব্যাংক ট্রান্সফার হয় না।`,
            `Ledger-based estimates, not reconciled bank balances. Cash estimate = verified advances + courier remittances − paid payouts − approved refunds − logged expenses − all vendor escrow (locked + available + payout hold); deficits may appear negative. P&L is before VAT; the VAT section uses the configured ${vatPctEn} Site Settings margin assumption, not certified tax compliance. Recording a refund does not transfer funds externally.`,
          )}
        </p>
      )}

      {feedback && (
        <div
          role="status"
          className={`p-3 border rounded-[var(--radius-md)] bg-surface flex items-center justify-between gap-2 text-xs font-medium ${
            feedback.type === 'success'
              ? 'border-success text-success'
              : 'border-danger text-danger'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline cursor-pointer text-ink min-h-[36px] px-2 shrink-0"
          >
            {t('বন্ধ করুন', 'Dismiss')}
          </button>
        </div>
      )}

      <AnimatePresence mode="wait">
        <motion.div
          key={financeTab}
          role="tabpanel"
          id={`finance-panel-${financeTab}`}
          aria-labelledby={`finance-tab-${financeTab}`}
          initial={prefersReduced ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReduced ? undefined : { opacity: 0, y: -4 }}
          transition={{ duration: prefersReduced ? 0 : 0.18 }}
          className="space-y-6"
        >
          {/* ==================================================================
              TAB 1: MONEY MAP (CASHFLOW PIPELINE, GAUGES & COD/ESCROW POSITIONS)
             ================================================================== */}
          {financeTab === 'money_map' && isSuperAdmin && (
            <>
              <CourierEscrowCashflowMap locale={locale} pipeline={cashflowPipeline} />

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Detailed Cash & Escrow Positions Grid */}
                <Card surface="surface" padding="md" className="lg:col-span-7 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                    <div className="flex items-center gap-1.5">
                      <Wallet className="w-4 h-4 text-ink" aria-hidden="true" />
                      <h2 className="text-sm font-bold text-ink">
                        {t('মানি ম্যাপ: কোথায় কত টাকা আটকে আছে', 'Money Map: Cash & Escrow Positions')}
                      </h2>
                      <FunctionInfoBadge
                        locale={locale}
                        titleBn="মানি ম্যাপ (Money Map)"
                        termEn="Cash Liquidity Position"
                        explanationBn="কুরিয়ার COD, মোট ভেন্ডর এসক্রো দায় এবং ক্যাশ প্রজেকশন; এটি ব্যাংক ব্যালেন্স বা পেআউট অনুমোদনের নিশ্চয়তা নয়।"
                        explanationEn="Courier COD, all vendor escrow obligations and formula-based cash estimate; not a reconciled bank balance."
                        formula="Cash Estimate = Verified Advances + Courier Remittances - Paid Payouts - Approved Refunds - Logged Expenses - All Vendor Escrow (Locked + Available + Payout Hold)"
                        impactBn="পেআউটের আগে ব্যাংক স্টেটমেন্ট ও অডিট লেজার মিলিয়ে নিশ্চিত করুন।"
                        impactEn="Reconcile bank statements and voucher ledgers before authorizing disbursements."
                      />
                    </div>
                    <Badge status="info">{t('সুপার অ্যাডমিন', 'Super Admin')}</Badge>
                  </div>

                  {!moneyMapPnl ? (
                    <p className="text-xs text-muted py-6 text-center">
                      {t('মানি ম্যাপ ডেটা লোড হয়নি।', 'Money Map metrics are not available yet.')}
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="p-3 border border-border rounded-[var(--radius-md)] bg-bg space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-muted">
                            {t('কুরিয়ার ইন-ট্রানজিট COD', 'Courier In-Transit COD')}
                          </span>
                          <FunctionInfoBadge
                            locale={locale}
                            titleBn="ইন-ট্রানজিট COD"
                            termEn="In-Transit COD"
                            explanationBn="রাইডারের হাতে থাকা চলমান ডেলিভারি পার্সেলের মোট COD মূল্য, যা এখনো গ্রাহকের কাছ থেকে সংগৃহীত বা নিষ্পত্তি হয়নি।"
                            explanationEn="Total COD value of parcels currently shipped / out-for-delivery with couriers and not yet marked delivered."
                            formula="Sum(Collectable COD of Shipped / In-Transit Parcels)"
                            impactBn="পার্সেল ডেলিভারড হলে এই অঙ্ক কুরিয়ার রিসিভেবল ও ভেন্ডর লকড এসক্রোতে স্থানান্তরিত হয়।"
                            impactEn="Converts into Courier Unsettled Receivable once the courier marks the parcel delivered."
                          />
                        </div>
                        <p className="text-base font-bold text-ink">
                          <AnimatedPoishaCounter
                            valuePoisha={moneyMapPnl.courierInTransitCodPoisha}
                            locale={locale}
                          />
                        </p>
                      </div>

                      <div className="p-3 border border-border rounded-[var(--radius-md)] bg-bg space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-muted">
                            {t('ডেলিভারড কিন্তু কুরিয়ারে বকেয়া', 'Delivered Unsettled COD')}
                          </span>
                          <FunctionInfoBadge
                            locale={locale}
                            titleBn="ডেলিভারড আনসেটেলড COD"
                            termEn="Courier Receivable"
                            explanationBn="গ্রাহক পণ্য বুঝে পেয়ে টাকা পরিশোধ করেছেন, কিন্তু কুরিয়ার কোম্পানি এখনো ব্যাংকের মাধ্যমে প্ল্যাটফর্ম অ্যাকাউন্টে টাকা জমা (Remit) দেয়নি।"
                            explanationEn="Cash already collected from customers upon delivery by Pathao/Steadfast/BD Post but pending remittance into company bank."
                            formula="Delivered COD Total - Remitted Courier Statements"
                            impactBn="কুরিয়ার পেআউট মডিউলে রেমিট্যান্স রেকর্ড করা হলে এই বকেয়া কমে যায় এবং নিজস্ব ক্যাশ বাড়ে।"
                            impactEn="Recording courier bank remittance statements settles this receivable into platform cash."
                          />
                        </div>
                        <p className="text-base font-bold text-warning">
                          <AnimatedPoishaCounter
                            valuePoisha={moneyMapPnl.courierDeliveredUnsettledCodPoisha}
                            locale={locale}
                          />
                        </p>
                      </div>

                      <div className="p-3 border border-border rounded-[var(--radius-md)] bg-bg space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-muted">
                            {t('মোট ভেন্ডর এসক্রো দায়', 'Vendor Escrow Owed')}
                          </span>
                          <FunctionInfoBadge
                            locale={locale}
                            titleBn="ভেন্ডর এসক্রো বকেয়া"
                            termEn="Vendor Liability"
                            explanationBn="৭-দিনের রিটার্ন-সেফটি লক, উত্তোলনযোগ্য (Available) এবং পেআউট হোল্ড অবস্থায় ভেন্ডরদের প্রাপ্য মোট পাওনা — এটি কোম্পানির নিজস্ব লাভ নয়।"
                            explanationEn="Combined 7-day maturity-hold, immediately withdrawable, and payout-hold balances owed to consignors — not company profit."
                            formula="Vendor Locked (7d Hold) + Vendor Available + Vendor Payout Hold"
                            impactBn="পেআউট পরিশোধ হলে হোল্ড থেকে কমে পরিশোধিত (Disbursed) হিসেবে যুক্ত হয়।"
                            impactEn="Must stay backed by cash inflows to fulfill vendor withdrawal requests on schedule."
                          />
                        </div>
                        <p className="text-base font-bold text-ink">
                          <AnimatedPoishaCounter
                            valuePoisha={
                              moneyMapPnl.vendorLockedPoisha +
                              moneyMapPnl.vendorAvailablePoisha +
                              (moneyMapPnl.vendorPayoutHoldPoisha ?? 0)
                            }
                            locale={locale}
                          />
                        </p>
                      </div>

                      <div className="p-3 border border-ink rounded-[var(--radius-md)] bg-surface space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-muted font-semibold">
                            {t('আনুমানিক নিজস্ব তরল ক্যাশ', 'Estimated Own Liquid Cash')}
                          </span>
                          <FunctionInfoBadge
                            locale={locale}
                            titleBn="বর্তমান ক্যাশ অনুমান"
                            termEn="Unreconciled Cash Estimate"
                            explanationBn="যাচাইকৃত অগ্রিম ও কুরিয়ার রেমিট্যান্স থেকে পরিশোধিত পেআউট, অনুমোদিত রিফান্ড, নথিভুক্ত খরচ এবং মোট ভেন্ডর এসক্রো দায় বাদ দিলে অবশিষ্ট নিজস্ব ক্যাশ।"
                            explanationEn="Subtracts paid payouts, approved refunds, logged expenses, and all vendor escrow (locked + available + payout hold) from verified advances + courier remittances."
                            formula="Verified Advances + Courier Remittances - Paid Payouts - Approved Refunds - Logged Expenses - All Vendor Escrow"
                            impactBn="ঘাটতি থাকলে মান ঋণাত্মক হতে পারে; অর্থ ছাড়ের আগে ব্যাংক স্টেটমেন্ট মিলিয়ে নিন।"
                            impactEn="Deficits display negative; reconcile bank statements before authorizing payouts."
                          />
                        </div>
                        <p
                          className={`text-base font-bold ${
                            moneyMapPnl.estimatedOwnLiquidCashPoisha < 0
                              ? 'text-danger'
                              : 'text-success'
                          }`}
                        >
                          <AnimatedPoishaCounter
                            valuePoisha={moneyMapPnl.estimatedOwnLiquidCashPoisha}
                            locale={locale}
                          />
                        </p>
                      </div>
                    </div>
                  )}
                </Card>

                {/* Liquidity Coverage & Payout Safety Gauges */}
                <Card surface="surface" padding="md" className="lg:col-span-5 space-y-4">
                  <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
                    <h2 className="text-sm font-bold text-ink">
                      {t('তারল্য কভারেজ গেজ (Liquidity Gauges)', 'Liquidity Coverage Gauges')}
                    </h2>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setFinanceTab('vat_escrow')}
                    >
                      {t('এসক্রো ও ভ্যাট', 'Open Escrow')}
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <FinanceRadialGauge
                      label={t('এসক্রো ক্যাশ কভারেজ', 'Escrow Cash Coverage')}
                      valuePercent={Math.min(100, cashflowPipeline.liquidityCoveragePercent)}
                      displayText={`${cashflowPipeline.liquidityCoveragePercent}%`}
                      subtitle={t(
                        'সংগৃহীত ক্যাশ বনাম ভেন্ডর দায়',
                        'Collected cash vs vendor escrow',
                      )}
                      tone={
                        cashflowPipeline.liquidityCoveragePercent >= 100
                          ? 'success'
                          : cashflowPipeline.liquidityCoveragePercent >= 70
                            ? 'warning'
                            : 'danger'
                      }
                    />
                    <FinanceRadialGauge
                      label={t('উত্তোলনযোগ্য কভারেজ', 'Withdrawable Buffer')}
                      valuePercent={Math.min(100, cashflowPipeline.withdrawableCoveragePercent)}
                      displayText={`${cashflowPipeline.withdrawableCoveragePercent}%`}
                      subtitle={t(
                        `উত্তোলনযোগ্য: ${formatPoishaToBdt(cashflowPipeline.vendorAvailablePoisha, locale)}`,
                        `Available: ${formatPoishaToBdt(cashflowPipeline.vendorAvailablePoisha, locale)}`,
                      )}
                      tone={
                        cashflowPipeline.withdrawableCoveragePercent >= 100
                          ? 'success'
                          : cashflowPipeline.withdrawableCoveragePercent >= 60
                            ? 'warning'
                            : 'danger'
                      }
                    />
                  </div>
                </Card>
              </div>
            </>
          )}

          {/* ==================================================================
              TAB 2: P&L WATERFALL, MARGIN GAUGES & PRODUCT360 PROFIT VS LOSS
             ================================================================== */}
          {financeTab === 'pnl' && isSuperAdmin && (
            <>
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-8">
                  <PnlWaterfallChart locale={locale} waterfall={pnlWaterfall} />
                </div>

                <Card surface="surface" padding="md" className="lg:col-span-4 space-y-4">
                  <div className="border-b border-border pb-2.5 flex items-center justify-between">
                    <h2 className="text-sm font-bold text-ink">
                      {t('মার্জিন ও ক্ষতি গেজ', 'Margin & Loss Gauges')}
                    </h2>
                    <Badge status={pnlWaterfall.netProfitPoisha < 0 ? 'danger' : 'success'}>
                      {pnlWaterfall.netProfitPoisha < 0 ? t('ক্ষতি', 'Loss') : t('লাভ', 'Profit')}
                    </Badge>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
                    <FinanceRadialGauge
                      label={t('নিট অপারেটিং মার্জিন %', 'Net Operating Margin %')}
                      valuePercent={Math.max(0, Math.min(100, pnlWaterfall.netMarginPercent))}
                      displayText={`${pnlWaterfall.netMarginPercent}%`}
                      subtitle={t(
                        `নিট P&L: ${formatPoishaToBdt(pnlWaterfall.netProfitPoisha, locale)}`,
                        `Net P&L: ${formatPoishaToBdt(pnlWaterfall.netProfitPoisha, locale)}`,
                      )}
                      tone={
                        pnlWaterfall.netMarginPercent <= 0
                          ? 'danger'
                          : pnlWaterfall.netMarginPercent >= 12
                            ? 'success'
                            : 'warning'
                      }
                    />
                    <FinanceRadialGauge
                      label={t('কুরিয়ার রিটার্ন ড্র্যাগ %', 'Courier Return Drag %')}
                      valuePercent={Math.min(100, pnlWaterfall.returnDragPercent)}
                      displayText={`${pnlWaterfall.returnDragPercent}%`}
                      subtitle={t(
                        'মোট ডেলিভারড বিক্রয়ের অনুপাতে',
                        'Share of delivered gross sales',
                      )}
                      tone={
                        pnlWaterfall.returnDragPercent >= 5
                          ? 'danger'
                          : pnlWaterfall.returnDragPercent >= 2
                            ? 'warning'
                            : 'success'
                      }
                    />
                  </div>
                </Card>
              </div>

              {/* Exact Auto Net Profit Statement */}
              {moneyMapPnl && (
                <Card surface="surface" padding="md" className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                    <div className="flex items-center gap-1.5">
                      <Receipt className="w-4 h-4 text-ink" aria-hidden="true" />
                      <h2 className="text-sm font-bold text-ink">
                        {t('অটো নেট প্রফিট ব্রেকডাউন (P&L)', 'Auto Net Profit Breakdown (P&L)')}
                      </h2>
                      <FunctionInfoBadge
                        locale={locale}
                        titleBn="অটো নেট প্রফিট ফর্মুলা"
                        termEn="Auto P&L"
                        explanationBn="কেবল ডেলিভারিকৃত অর্ডারের বিক্রি থেকে সাপ্লায়ার প্রদেয়, প্রোমো ভর্তুকি, মার্কেটিং অ্যাড স্পেন্ড, প্যাকিং, রিটার্ন ক্ষতি এবং অফিস পরিচালনা খরচ বাদ দিয়ে প্রকৃত নিট মুনাফা বা ক্ষতি হিসাব করে।"
                        explanationEn="Computes real operating profit or loss from delivered orders only, deducting supplier payables, promo subsidies, ad spend, packaging, courier return loss, damages, and office ops."
                        formula="Gross Delivered - Supplier Payable - Promos - Ad Spend - Ops/Return Expenses"
                        impactBn="বাতিল বা রিটার্ন হওয়া অর্ডারের বিক্রি এখানে যোগ হয় না; নতুন খরচ লেজারে যোগ করলেই তাৎক্ষণিক আপডেট হয়।"
                        impactEn="Excludes cancelled/returned revenue; every saved expense entry updates this statement immediately."
                      />
                    </div>
                    <Badge status={moneyMapPnl.isNetLoss ? 'danger' : 'success'}>
                      {moneyMapPnl.isNetLoss
                        ? t('নেট ক্ষতি (LOSS)', 'NET LOSS')
                        : t('নেট মুনাফা (PROFIT)', 'NET PROFIT')}
                    </Badge>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2.5 text-xs font-mono">
                    <div className="flex justify-between gap-2 py-1 border-b border-border/60">
                      <span className="text-muted font-sans">
                        {t('(+) ডেলিভারড গ্রস সেলস:', '(+) Delivered Gross Sales:')}
                      </span>
                      <span className="font-bold text-ink tabular-nums">
                        {formatPoishaToBdt(moneyMapPnl.deliveredGrossSalesPoisha ?? 0, locale)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2 py-1 border-b border-border/60">
                      <span className="text-muted font-sans">
                        {t('(-) সাপ্লায়ার প্রদেয় (Payable):', '(-) Supplier Payable:')}
                      </span>
                      <span className="tabular-nums text-ink">
                        -{formatPoishaToBdt(moneyMapPnl.totalSupplierPayablePoisha ?? 0, locale)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2 py-1 border-b border-border/60">
                      <span className="text-muted font-sans">
                        {t('(-) প্রোমো ডিসকাউন্ট ভর্তুকি:', '(-) Promo Subsidy:')}
                      </span>
                      <span className="tabular-nums text-warning">
                        -{formatPoishaToBdt(moneyMapPnl.totalPromoDiscountPoisha ?? 0, locale)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2 py-1 border-b border-border/60">
                      <span className="text-muted font-sans">
                        {t('(-) মার্কেটিং ও অ্যাড স্পেন্ড:', '(-) Marketing & Ad Spend:')}
                      </span>
                      <span className="tabular-nums text-danger">
                        -{formatPoishaToBdt(moneyMapPnl.totalAdSpendPoisha, locale)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2 py-1 border-b border-border/60">
                      <span className="text-muted font-sans">
                        {t(
                          '(-) প্যাকেজিং, রিটার্ন লস, ড্যামেজ ও অফিস:',
                          '(-) Packaging, Return Loss, Damage & Ops:',
                        )}
                      </span>
                      <span className="tabular-nums text-danger">
                        -{formatPoishaToBdt(pnlWaterfall.opsAndReturnTotalPoisha, locale)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2 py-1 text-sm font-bold">
                      <span className="text-ink font-sans">
                        {t('(=) চূড়ান্ত অটো নেট প্রফিট:', '(=) Auto Net Profit / Loss:')}
                      </span>
                      <span
                        className={`tabular-nums ${
                          moneyMapPnl.isNetLoss ? 'text-danger' : 'text-success'
                        }`}
                      >
                        {formatPoishaToBdt(moneyMapPnl.autoNetProfitPoisha ?? 0, locale)}
                      </span>
                    </div>
                  </div>
                </Card>
              )}

              {/* Top Profitable vs Thin/Loss-Risk Product Margins */}
              <ProductMarginRankingCard
                locale={locale}
                topProfitable={productMargins.topProfitable}
                thinOrLossRisk={productMargins.thinOrLossRisk}
                averageMarginPercent={productMargins.averageMarginPercent}
              />
            </>
          )}

          {/* ==================================================================
              TAB 3: CHANNEL ROAS LEADERBOARD, EXPENSE BREAKDOWN & LEDGER
             ================================================================== */}
          {financeTab === 'expenses' && (
            <>
              {moneyMapPnl && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  {/* Left: Channel ROAS Ranking */}
                  <Card surface="surface" padding="md" className="lg:col-span-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                      <div className="flex items-center gap-1.5">
                        <h2 className="text-sm font-bold text-ink">
                          {t(
                            'চ্যানেল ROAS র‍্যাংকিং ও CPO',
                            'Channel ROAS Ranking & CPO',
                          )}
                        </h2>
                        <FunctionInfoBadge
                          locale={locale}
                          titleBn="চ্যানেল ROAS ও CPO বিশ্লেষণ"
                          termEn="Delivered ROAS / CPO"
                          explanationBn="প্রতিটি সেলস চ্যানেল (স্টোরফ্রন্ট, ফেসবুক, ইনস্টাগ্রাম, হোয়াটসঅ্যাপ) থেকে ডেলিভারিকৃত অর্ডারের নিট মূল্য বনাম বিজ্ঞাপন ব্যয়ের অনুপাত।"
                          explanationEn="Ranks acquisition channels using delivered orders only: Return on Ad Spend (ROAS) and Cost Per Delivered Order (CPO)."
                          formula="Delivered-Order ROAS = Delivered Net Order Value (Subtotal - Discount) ÷ Ad Spend | CPO = Ad Spend ÷ Delivered Orders"
                          impactBn="কোন চ্যানেলে প্রকৃত ডেলিভারড রিটার্ন ভালো আসছে তা নির্ধারণ করে।"
                          impactEn="Reveals profitable acquisition channels after filtering out cancelled and in-transit orders."
                        />
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          downloadCsv('channel-roas.csv', [
                            ['channel', 'deliveredOrdersCount', 'deliveredNetValueBdt', 'adSpendBdt', 'cpoBdt', 'deliveredOrderRoas'],
                            ...rankedRoas.map((ch) => [
                              ch.source,
                              ch.ordersCount,
                              (ch.revenuePoisha / 100).toFixed(2),
                              (ch.adSpendPoisha / 100).toFixed(2),
                              ch.ordersCount > 0 ? (ch.cpoPoisha / 100).toFixed(2) : '',
                              ch.roasMultiple,
                            ]),
                          ])
                        }
                        leftIcon={<Download className="w-3.5 h-3.5" aria-hidden="true" />}
                      >
                        {t('ROAS CSV', 'ROAS CSV')}
                      </Button>
                    </div>

                    <p className="text-xs text-muted">
                      {t(
                        'এটি শুধুমাত্র ডেলিভারড অর্ডারের নিট মূল্যের (সাবটোটাল − প্রোমো ছাড়) ওপর ভিত্তি করে গণনা করা ROAS ও CPO; বাতিল বা চলমান অর্ডার এতে অন্তর্ভুক্ত নয়।',
                        'Delivered-order ROAS uses delivered orders only (subtotal minus promo discount), excluding cancelled, returned, and in-transit orders.',
                      )}
                    </p>
                    {rankedRoas.length === 0 ? (
                      <p className="text-xs text-muted py-8 text-center border border-dashed border-border rounded-[var(--radius-md)]">
                        {t('চ্যানেল ROAS ডেটা এখনো নেই।', 'No channel ROAS records yet.')}
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {rankedRoas.map((ch, idx) => (
                          <div
                            key={ch.source}
                            className="p-3 rounded-[var(--radius-md)] border border-border bg-bg space-y-2 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="font-mono text-[11px] text-muted">
                                  #{idx + 1}
                                </span>
                                <span className="font-bold text-ink">
                                  {ORDER_CHANNEL_LABELS[ch.source]?.[locale] ?? ch.source}
                                </span>
                                <span className="font-mono text-[11px] text-muted tabular-nums">
                                  ({ch.revenueSharePercent}% {t('শেয়ার', 'share')})
                                </span>
                              </div>
                              <Badge
                                status={
                                  ch.healthTier === 'strong'
                                    ? 'success'
                                    : ch.healthTier === 'moderate'
                                      ? 'warning'
                                      : 'danger'
                                }
                              >
                                {ch.roasMultiple} ROAS
                              </Badge>
                            </div>

                            <div className="h-1.5 w-full rounded-[var(--radius-sm)] bg-surface overflow-hidden">
                              <motion.div
                                className={`h-full ${
                                  ch.healthTier === 'strong'
                                    ? 'bg-success'
                                    : ch.healthTier === 'moderate'
                                      ? 'bg-warning'
                                      : 'bg-danger'
                                }`}
                                initial={
                                  prefersReduced
                                    ? { width: `${ch.revenueSharePercent}%` }
                                    : { width: '0%' }
                                }
                                animate={{ width: `${ch.revenueSharePercent}%` }}
                                transition={{ duration: 0.45, delay: idx * 0.05 }}
                              />
                            </div>

                            <div className="grid grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
                              <div>
                                <span className="text-muted block font-sans">
                                  {t('অর্ডার', 'Orders')}
                                </span>
                                <strong className="text-ink">
                                  {formatLocaleNumber(ch.ordersCount, locale)}
                                </strong>
                              </div>
                              <div>
                                <span className="text-muted block font-sans">
                                  {t('ডেলিভারড মূল্য / অ্যাড', 'Delivered net / Ad')}
                                </span>
                                <span className="text-ink">
                                  {formatPoishaToBdt(ch.revenuePoisha, locale)} /{' '}
                                  {formatPoishaToBdt(ch.adSpendPoisha, locale)}
                                </span>
                              </div>
                              <div className="text-right">
                                <span className="text-muted block font-sans">CPO</span>
                                <strong className="text-ink">
                                  {ch.ordersCount > 0 ? formatPoishaToBdt(ch.cpoPoisha, locale) : '—'}
                                </strong>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>

                  {/* Right: Expense Category Breakdown Visual */}
                  <div className="lg:col-span-6">
                    <ExpenseCategoryBreakdownChart
                      locale={locale}
                      categories={expenseBreakdown.categories}
                      totalPoisha={expenseBreakdown.totalPoisha}
                      recurringPoisha={expenseBreakdown.recurringPoisha}
                    />
                  </div>
                </div>
              )}

              {/* Bottom Row: Filterable Expense Ledger + Add Expense Form */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <Card surface="surface" padding="md" className="lg:col-span-7 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                    <div className="flex items-center gap-1.5">
                      <h3 className="text-sm font-bold text-ink">
                        {t(
                          `খরচ ও অ্যাড স্পেন্ড লেজার (${formatLocaleNumber(filteredExpenses.length, locale)})`,
                          `Expense & Ad Spend Ledger (${filteredExpenses.length})`,
                        )}
                      </h3>
                      <FunctionInfoBadge
                        locale={locale}
                        titleBn="অপরিবর্তনীয় খরচ লেজার"
                        termEn="Expense Ledger"
                        explanationBn="সমস্ত বিজ্ঞাপন ব্যয়, প্যাকিং, কুরিয়ার রিটার্ন লস ও অফিস অপারেশন খরচের অডিট-লগড তালিকা। ক্যাটাগরি ও চ্যানেল অনুযায়ী ফিল্টার ও CSV এক্সপোর্ট করা যায়।"
                        explanationEn="Audit-logged list of ad spend, packaging, courier return losses, damage, and office operations. Filter by category/channel or export CSV."
                        formula="Filtered Total = Sum(Matching Expense Entries)"
                        impactBn="প্রতিটি খরচ সরাসরি Auto Net Profit ও চ্যানেল ROAS গণনায় যুক্ত হয়।"
                        impactEn="Every ledger record feeds directly into Auto Net P&L and channel ROAS metrics."
                      />
                    </div>
                    <span className="font-mono text-xs font-bold text-ink tabular-nums">
                      {t('মোট:', 'Total:')} {formatPoishaToBdt(filteredExpenseTotalPoisha, locale)}
                    </span>
                  </div>

                  {/* Filters + CSV */}
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <select
                      aria-label={t('খরচের ক্যাটাগরি ফিল্টার', 'Filter expense category')}
                      value={expCategoryFilter}
                      onChange={(e) => setExpCategoryFilter(e.target.value)}
                      className="min-h-[44px] px-2.5 rounded-[var(--radius-md)] border border-border bg-bg text-ink text-base md:text-xs"
                    >
                      <option value="all">{t('সব ক্যাটাগরি', 'All Categories')}</option>
                      {Object.entries(EXPENSE_CATEGORY_LABELS).map(([k, lbl]) => (
                        <option key={k} value={k}>
                          {lbl[locale]}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label={t('চ্যানেল ফিল্টার', 'Filter expense channel')}
                      value={expChannelFilter}
                      onChange={(e) => setExpChannelFilter(e.target.value)}
                      className="min-h-[44px] px-2.5 rounded-[var(--radius-md)] border border-border bg-bg text-ink text-base md:text-xs"
                    >
                      <option value="all">{t('সব চ্যানেল', 'All Channels')}</option>
                      {['facebook', 'instagram', 'whatsapp', 'storefront', 'general'].map((ch) => (
                        <option key={ch} value={ch}>
                          {ORDER_CHANNEL_LABELS[ch]?.[locale] ?? ch}
                        </option>
                      ))}
                    </select>

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        downloadCsv('expense-ledger.csv', [
                          [
                            'date',
                            'category',
                            'channel',
                            'campaign',
                            'recurring',
                            'amountBdt',
                            'note',
                            'recordedBy',
                          ],
                          ...filteredExpenses.map((e) => [
                            e.expenseDate,
                            e.category,
                            e.sourceChannel,
                            e.campaignName,
                            e.isRecurring ? 'yes' : 'no',
                            (e.amountPoisha / 100).toFixed(2),
                            localizedField(e, 'noteBn', locale),
                            e.recordedByUsername,
                          ]),
                        ])
                      }
                      leftIcon={<Download className="w-3.5 h-3.5" aria-hidden="true" />}
                    >
                      {t('খরচ CSV', 'Export CSV')}
                    </Button>
                  </div>

                  {filteredExpenses.length === 0 ? (
                    <p className="text-xs text-muted py-5 text-center border border-dashed border-border rounded-[var(--radius-md)]">
                      {t('এই ফিল্টারে কোনো খরচ রেকর্ড নেই।', 'No expense entries match this filter.')}
                    </p>
                  ) : (
                    <>
                      <div className="divide-y divide-border border border-border rounded-[var(--radius-md)] text-xs">
                        {(showAllExpenses ? filteredExpenses : filteredExpenses.slice(0, 10)).map(
                          (exp) => (
                            <div
                              key={exp.id}
                              className="p-3 bg-bg flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                            >
                              <div className="space-y-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Badge status="neutral">
                                    {EXPENSE_CATEGORY_LABELS[exp.category]?.[locale] ?? exp.category}
                                  </Badge>
                                  <span className="font-mono text-[11px] text-muted">
                                    {exp.expenseDate}
                                  </span>
                                  {exp.isRecurring && (
                                    <Badge status="info">{t('পুনরাবৃত্তি', 'Recurring')}</Badge>
                                  )}
                                </div>
                                <p className="text-ink font-medium break-words">
                                  {localizedField(exp, 'noteBn', locale)}{' '}
                                  <span className="text-muted font-normal">({exp.campaignName})</span>
                                </p>
                                <p className="text-[11px] font-mono text-muted">
                                  {ORDER_CHANNEL_LABELS[exp.sourceChannel]?.[locale] ??
                                    exp.sourceChannel}{' '}
                                  · @{exp.recordedByUsername}
                                </p>
                              </div>
                              <span className="font-mono font-bold text-ink tabular-nums shrink-0">
                                {formatPoishaToBdt(exp.amountPoisha, locale)}
                              </span>
                            </div>
                          ),
                        )}
                      </div>
                      {filteredExpenses.length > 10 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setShowAllExpenses((prev) => !prev)}
                        >
                          {showAllExpenses
                            ? t('কম দেখুন', 'Show fewer')
                            : t(
                                `আরও দেখুন (${formatLocaleNumber(filteredExpenses.length - 10, locale)})`,
                                `Show all (${filteredExpenses.length})`,
                              )}
                        </Button>
                      )}
                    </>
                  )}
                </Card>

                {/* Add Expense / Ad Spend Form */}
                <Card surface="surface" padding="md" className="lg:col-span-5 space-y-3 h-fit">
                  <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
                    <div className="flex items-center gap-1.5">
                      <h2 className="text-sm font-bold text-ink">
                        {t('নতুন খরচ / অ্যাড স্পেন্ড যোগ করুন', 'Record Expense / Ad Spend')}
                      </h2>
                      <FunctionInfoBadge
                        locale={locale}
                        titleBn="খরচ ও অ্যাড স্পেন্ড এন্ট্রি"
                        termEn="Expense Entry"
                        explanationBn="ফেসবুক/ইনস্টাগ্রাম বুস্টিং, প্যাকেজিং, কুরিয়ার রিটার্ন লস, ড্যামেজ বা অফিস পরিচালনা খরচ যুক্ত করুন।"
                        explanationEn="Logs campaign ad spend, packaging supplies, courier return losses, damage write-offs, or office overhead."
                        formula="Marketing Manager -> Ad Spend only  |  Super Admin -> All 5 Categories"
                        impactBn="সাবমিট করার সাথে সাথে অডিট লগ তৈরি হয় এবং অটো নেট প্রফিট ও ROAS আপডেট হয়।"
                        impactEn="Creates an immutable audit log entry and updates Auto Net Profit & Channel ROAS."
                      />
                    </div>
                  </div>

                  <form onSubmit={handleAddExpense} className="space-y-3 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label
                          htmlFor="finance-exp-category"
                          className="block font-medium text-ink mb-1"
                        >
                          {t('ক্যাটাগরি', 'Category')}
                        </label>
                        <select
                          id="finance-exp-category"
                          value={expCategory}
                          onChange={(e) => setExpCategory(e.target.value as ExpenseCategoryKey)}
                          className="w-full min-h-[44px] px-2.5 rounded-[var(--radius-md)] border border-border bg-bg text-ink text-base md:text-xs"
                        >
                          <option value="ad_spend">{EXPENSE_CATEGORY_LABELS.ad_spend[locale]}</option>
                          {isSuperAdmin && (
                            <>
                              <option value="packaging">
                                {EXPENSE_CATEGORY_LABELS.packaging[locale]}
                              </option>
                              <option value="courier_return_loss">
                                {EXPENSE_CATEGORY_LABELS.courier_return_loss[locale]}
                              </option>
                              <option value="damage_compensation">
                                {EXPENSE_CATEGORY_LABELS.damage_compensation[locale]}
                              </option>
                              <option value="office_ops">
                                {EXPENSE_CATEGORY_LABELS.office_ops[locale]}
                              </option>
                            </>
                          )}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="finance-exp-channel"
                          className="block font-medium text-ink mb-1"
                        >
                          {t('চ্যানেল', 'Channel')}
                        </label>
                        <select
                          id="finance-exp-channel"
                          value={expChannel}
                          onChange={(e) => setExpChannel(e.target.value as OrderSource | 'general')}
                          className="w-full min-h-[44px] px-2.5 rounded-[var(--radius-md)] border border-border bg-bg text-ink text-base md:text-xs"
                        >
                          <option value="facebook">{ORDER_CHANNEL_LABELS.facebook[locale]}</option>
                          <option value="instagram">
                            {ORDER_CHANNEL_LABELS.instagram[locale]}
                          </option>
                          <option value="whatsapp">{ORDER_CHANNEL_LABELS.whatsapp[locale]}</option>
                          <option value="storefront">
                            {ORDER_CHANNEL_LABELS.storefront[locale]}
                          </option>
                          <option value="general">{ORDER_CHANNEL_LABELS.general[locale]}</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <Input
                        id="finance-exp-campaign"
                        label={t('ক্যাম্পেইন কোড', 'Campaign Name')}
                        value={expCampaign}
                        onChange={(e) => setExpCampaign(e.target.value)}
                      />
                      <Input
                        id="finance-exp-amount"
                        label={t('পরিমাণ (টাকা BDT) *', 'Amount (BDT) *')}
                        type="number"
                        min={1}
                        step="0.01"
                        value={expAmountTaka}
                        onChange={(e) => setExpAmountTaka(e.target.value)}
                        required
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                      <Input
                        id="finance-exp-date"
                        label={t('খরচের তারিখ', 'Expense Date')}
                        type="date"
                        value={expDate}
                        onChange={(e) => setExpDate(e.target.value)}
                      />
                      <label className="min-h-[44px] px-3 rounded-[var(--radius-md)] border border-border bg-bg flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={expRecurring}
                          onChange={(e) => setExpRecurring(e.target.checked)}
                          className="w-4 h-4 accent-ink"
                        />
                        <span className="text-xs font-medium text-ink">
                          {t('মাসিক পুনরাবৃত্ত খরচ', 'Recurring Expense')}
                        </span>
                      </label>
                    </div>

                    <Input
                      id="finance-exp-note"
                      label={t('বিবরণ / নোট *', 'Description / Note *')}
                      value={expNoteBn}
                      onChange={(e) => setExpNoteBn(e.target.value)}
                      required
                    />

                    <Button
                      type="submit"
                      variant="primary"
                      size="md"
                      disabled={submittingExp}
                      className="w-full"
                    >
                      {submittingExp
                        ? t('সংরক্ষণ হচ্ছে...', 'Saving...')
                        : t('খরচ লেজারে যুক্ত করুন', 'Add to Expense Ledger')}
                    </Button>
                  </form>
                </Card>
              </div>
            </>
          )}

          {/* ==================================================================
              TAB 4: EXECUTIVE 5% MARGIN VAT, 7-DAY ESCROW & CUSTOMER REFUNDS
             ================================================================== */}
          {financeTab === 'vat_escrow' && isSuperAdmin && (
            <>
              {executiveAccounting ? (
                <>
                  {/* 5% Margin VAT & Executive Accounting Card */}
                  <Card surface="surface" padding="md" className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                      <div className="flex items-center gap-1.5">
                        <FileSpreadsheet className="w-4 h-4 text-ink" aria-hidden="true" />
                        <h2 className="text-sm font-bold text-ink">
                          {t(
                            `এক্সিকিউটিভ বিডিটি একাউন্টিং ও ${vatPctBn} ভ্যাট লেজার`,
                            `Executive BDT Accounting & ${vatPctEn} Margin VAT Ledger`,
                          )}
                        </h2>
                        <FunctionInfoBadge
                          locale={locale}
                          titleBn={`এক্সিকিউটিভ একাউন্টিং ও ${vatPctBn} ভ্যাট`}
                          termEn={`${vatPctEn} VAT on Margin`}
                          explanationBn={`ভেন্ডর প্রিন্সিপাল বা মূলধনের ওপর নয় — শুধুমাত্র প্ল্যাটফর্মের অর্জিত নিট কমিশন মার্জিনের ওপর সাইট সেটিংসে নির্ধারিত ${vatPctBn} (${effectiveVatBps} bp) ভ্যাট প্রভিশন হিসাব করা হয়।`}
                          explanationEn={`Computes company revenue, courier receivables, platform margin, and ${vatPctEn} (${effectiveVatBps} bp) Site Settings VAT strictly on net commission margin (never vendor principal).`}
                          formula={`VAT = ${vatPctEn} of max(0, Gross Commission - Promo Subsidy)`}
                          impactBn="সাইট সেটিংস থেকে ভ্যাট হার পরিবর্তন করলে এই লেজার ও প্রোমো সিমুলেটর সাথে সাথে আপডেট হয়।"
                          impactEn={`Estimated provisioning under the configured ${vatPctEn} Site Settings rate; tax compliance requires independent reconciliation.`}
                        />
                      </div>
                      <Badge status="info">{t(`সাইট ভ্যাট ${vatPctBn}`, `Site VAT ${vatPctEn}`)}</Badge>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                      <div className="lg:col-span-9 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                        <div className="p-3 border border-border rounded-[var(--radius-md)] bg-bg">
                          <p className="text-muted">
                            {t('ডেলিভারিকৃত গ্রস রেভিনিউ', 'Delivered Gross Revenue')}
                          </p>
                          <p className="mt-1 text-base font-bold text-ink">
                            <AnimatedPoishaCounter
                              valuePoisha={executiveAccounting.totalDeliveredGrossRevenuePoisha}
                              locale={locale}
                            />
                          </p>
                        </div>

                        <div className="p-3 border border-border rounded-[var(--radius-md)] bg-bg">
                          <p className="text-muted">
                            {t('নগদ প্রাপ্তি (COD + Advance)', 'Cash Received (COD + Advance)')}
                          </p>
                          <p className="mt-1 text-base font-bold text-success">
                            <AnimatedPoishaCounter
                              valuePoisha={executiveAccounting.totalCashRemittedAndAdvancePoisha}
                              locale={locale}
                            />
                          </p>
                          <p className="mt-1 text-[10px] leading-snug text-muted">
                            {t(
                              'যাচাইকৃত বিকাশ অগ্রিম + নথিভুক্ত (অযাচাইকৃত) কুরিয়ার রেমিট্যান্স, প্রদত্ত রিফান্ড বাদে।',
                              'Verified bKash advances + recorded (unverified) manual courier remittances, net of disbursed refunds.',
                            )}
                          </p>
                        </div>

                        <div className="p-3 border border-border rounded-[var(--radius-md)] bg-bg">
                          <p className="text-muted">
                            {t('কুরিয়ারে বকেয়া রিসিভেবল', 'Courier Unsettled Receivable')}
                          </p>
                          <p className="mt-1 text-base font-bold text-warning">
                            <AnimatedPoishaCounter
                              valuePoisha={executiveAccounting.totalCourierUnsettledReceivablePoisha}
                              locale={locale}
                            />
                          </p>
                        </div>

                        <div className="p-3 border border-border rounded-[var(--radius-md)] bg-bg">
                          <p className="text-muted">
                            {t('মোট পরিচালনা ও অ্যাড খরচ', 'Operating & Ad Expenses')}
                          </p>
                          <p className="mt-1 text-base font-bold text-danger">
                            <AnimatedPoishaCounter
                              valuePoisha={executiveAccounting.totalOperatingAndAdExpensesPoisha}
                              locale={locale}
                              prefix="-"
                            />
                          </p>
                        </div>

                        <div className="p-3 border border-border rounded-[var(--radius-md)] bg-bg">
                          <p className="text-muted">
                            {t('প্ল্যাটফর্ম গ্রস কমিশন মার্জিন', 'Gross Platform Commission')}
                          </p>
                          <p className="mt-1 text-base font-bold text-ink">
                            <AnimatedPoishaCounter
                              valuePoisha={executiveAccounting.grossPlatformCommissionEarnedPoisha}
                              locale={locale}
                            />
                          </p>
                        </div>

                        <div className="p-3 border border-border rounded-[var(--radius-md)] bg-bg">
                          <p className="text-muted">
                            {t('প্রোমো ও ফ্ল্যাশ ভর্তুকি', 'Promo & Flash Subsidy')}
                          </p>
                          <p className="mt-1 text-base font-bold text-danger">
                            <AnimatedPoishaCounter
                              valuePoisha={executiveAccounting.totalPromoAndFlashSubsidyPoisha}
                              locale={locale}
                              prefix="-"
                            />
                          </p>
                        </div>

                        <div className="p-3 border border-border rounded-[var(--radius-md)] bg-bg">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-muted">
                              {t(`মার্জিনের ওপর ${vatPctBn} ভ্যাট প্রভিশন`, `${vatPctEn} VAT Provision (Margin)`)}
                            </span>
                            <FunctionInfoBadge
                              locale={locale}
                              titleBn={`${vatPctBn} ভ্যাট প্রভিশন`}
                              termEn={`${effectiveVatBps} bp Margin VAT`}
                              explanationBn={`কনসাইনমেন্ট মার্কেটপ্লেস মডেলে কেবল প্ল্যাটফর্মের নিট কমিশন আয়ের ওপর সাইট সেটিংসে নির্ধারিত ${vatPctBn} ভ্যাট প্রযোজ্য।`}
                              explanationEn={`Only net platform commission margin after subsidies is subject to the ${effectiveVatBps} bp (${vatPctEn}) Site Settings VAT provision.`}
                              formula={`max(0, Gross Commission - Promo Subsidy) * ${vatPctEn}`}
                              impactBn="নিট রিটেইনড প্ল্যাটফর্ম প্রফিট থেকে স্বয়ংক্রিয়ভাবে প্রভিশন হিসেবে বাদ যায়।"
                              impactEn="Automatically reserved before calculating Net Retained Platform Profit."
                            />
                          </div>
                          <p className="mt-1 text-base font-bold text-warning">
                            <AnimatedPoishaCounter
                              valuePoisha={executiveAccounting.estimatedVatOnMarginPoisha}
                              locale={locale}
                              prefix="-"
                            />
                          </p>
                        </div>

                        <div className="p-3 border border-ink rounded-[var(--radius-md)] bg-surface">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-muted font-semibold">
                              {t('নিট রিটেইনড প্ল্যাটফর্ম প্রফিট', 'Net Retained Platform Profit')}
                            </span>
                            <FunctionInfoBadge
                              locale={locale}
                              titleBn="নিট রিটেইনড প্রফিট"
                              termEn="Retained Earnings"
                              explanationBn={`কমিশন থেকে প্রোমো ভর্তুকি, অপারেটিং/অ্যাড খরচ এবং ${vatPctBn} ভ্যাট বাদ দিয়ে চূড়ান্ত প্ল্যাটফর্ম আয়।`}
                              explanationEn={`Final bottom-line profit after subtracting promo/flash subsidies, operating/ad expenses, and ${vatPctEn} margin VAT.`}
                              formula="Pre-VAT P&L - Estimated Margin VAT"
                              impactBn="বর্তমান অর্ডার ও খরচভিত্তিক অনুমান; গ্রাহক রিফান্ড ও পুরোনো ব্যালেন্সের পূর্ণ সমন্বয় হয়নি।"
                              impactEn="Order/expense-based estimate; customer refund and historical-balance reconciliation remain incomplete."
                            />
                          </div>
                          <p
                            className={`mt-1 text-base font-bold ${
                              executiveAccounting.netRetainedPlatformProfitPoisha < 0
                                ? 'text-danger'
                                : 'text-success'
                            }`}
                          >
                            <AnimatedPoishaCounter
                              valuePoisha={executiveAccounting.netRetainedPlatformProfitPoisha}
                              locale={locale}
                            />
                          </p>
                        </div>
                      </div>

                      <div className="lg:col-span-3 flex flex-col justify-center">
                        {(() => {
                          const grossComm = Math.max(
                            1,
                            executiveAccounting.grossPlatformCommissionEarnedPoisha,
                          );
                          const effectiveVatRatePct = Number(
                            (
                              (executiveAccounting.estimatedVatOnMarginPoisha / grossComm) *
                              100
                            ).toFixed(2),
                          );
                          const retainedPct = Number(
                            (
                              (executiveAccounting.netRetainedPlatformProfitPoisha / grossComm) *
                              100
                            ).toFixed(1),
                          );
                          return (
                            <FinanceRadialGauge
                              label={t('কমিশন থেকে নিট প্রফিট', 'Retained Share of Commission')}
                              valuePercent={Math.max(0, Math.min(100, retainedPct))}
                              displayText={`${retainedPct}%`}
                              subtitle={t(
                                `কার্যকর ভ্যাট: ${effectiveVatRatePct}%`,
                                `Effective VAT: ${effectiveVatRatePct}% of gross commission`,
                              )}
                              tone={
                                retainedPct <= 0
                                  ? 'danger'
                                  : retainedPct >= 40
                                    ? 'success'
                                    : 'warning'
                              }
                            />
                          );
                        })()}
                      </div>
                    </div>
                  </Card>

                  {/* 7-Day Escrow Maturity Pipeline */}
                  <EscrowMaturityPipelineCard locale={locale} accounting={executiveAccounting} />

                  {/* Payout Channel Fee Schedule */}
                  <Card surface="surface" padding="md" className="space-y-3">
                    <div className="flex items-center gap-1.5 border-b border-border pb-2">
                      <ShieldCheck className="w-4 h-4 text-ink" aria-hidden="true" />
                      <h3 className="text-sm font-bold text-ink">
                        {t(
                          'পেআউট চ্যানেল চার্জ শিডিউল (৳১০,০০০ রেফারেন্স)',
                          'Payout Channel Fee Schedule (৳10,000 Reference)',
                        )}
                      </h3>
                      <FunctionInfoBadge
                        locale={locale}
                        titleBn="পেআউট চ্যানেল চার্জ শিডিউল"
                        termEn="Payout Fees"
                        explanationBn="বিকাশ ও ব্যাংক চ্যানেলে প্রতি ১০,০০০ টাকা পেআউটে প্রযোজ্য চার্জ হার এবং ভেন্ডর বা প্রাপকের নিট প্রাপ্তির তুলনামূলক তালিকা।"
                        explanationEn="Reference fee deduction table per ৳10,000 disbursement across bKash Merchant and Bank Transfer."
                        formula="Net Received = Gross - round(Gross * FeeRateBp / 10000)"
                        impactBn="ভেন্ডর পেআউট অনুমোদনের সময় সঠিক নেট ট্রান্সফার অঙ্ক নির্ধারণ করে।"
                        impactEn="Ensures transparent fee calculation during vendor payout approval."
                      />
                    </div>

                    {/* Mobile Cards */}
                    <div className="sm:hidden space-y-2">
                      {executiveAccounting.payoutFeeSchedule.map((row) => (
                        <div
                          key={row.methodNameBn}
                          className="p-3 rounded-[var(--radius-md)] border border-border bg-bg space-y-1.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-ink">
                              {localizedField(row, 'methodNameBn', locale)}
                            </span>
                            <span className="font-mono text-muted">
                              {(row.feeRateBp / 100).toFixed(2)}%
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
                            <div>
                              <span className="text-muted block font-sans">{t('গ্রস', 'Gross')}</span>
                              {formatPoishaToBdt(row.sample10kPayoutGrossPoisha, locale)}
                            </div>
                            <div>
                              <span className="text-muted block font-sans">{t('চার্জ', 'Fee')}</span>
                              <span className="text-danger">
                                -{formatPoishaToBdt(row.sample10kFeeDeductedPoisha, locale)}
                              </span>
                            </div>
                            <div>
                              <span className="text-muted block font-sans">{t('নিট', 'Net')}</span>
                              <span className="font-bold text-success">
                                {formatPoishaToBdt(row.sample10kNetReceivedPoisha, locale)}
                              </span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Desktop Table */}
                    <div
                      tabIndex={0}
                      role="region"
                      aria-label={t('পেআউট চার্জ শিডিউল টেবিল', 'Payout fee schedule table')}
                      className="hidden sm:block overflow-x-auto"
                    >
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-border text-muted">
                            <th className="py-2 px-2">{t('মাধ্যম', 'Channel')}</th>
                            <th className="py-2 px-2">{t('চার্জ হার', 'Rate')}</th>
                            <th className="py-2 px-2 text-right">{t('গ্রস', 'Gross')}</th>
                            <th className="py-2 px-2 text-right">{t('চার্জ', 'Fee')}</th>
                            <th className="py-2 px-2 text-right">{t('নিট প্রাপ্তি', 'Net Received')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {executiveAccounting.payoutFeeSchedule.map((row) => (
                            <tr key={row.methodNameBn}>
                              <td className="py-2 px-2 font-medium text-ink">
                                {localizedField(row, 'methodNameBn', locale)}
                              </td>
                              <td className="py-2 px-2 font-mono text-muted">
                                {(row.feeRateBp / 100).toFixed(2)}% ({row.feeRateBp} bp)
                              </td>
                              <td className="py-2 px-2 text-right font-mono tabular-nums text-ink">
                                {formatPoishaToBdt(row.sample10kPayoutGrossPoisha, locale)}
                              </td>
                              <td className="py-2 px-2 text-right font-mono tabular-nums text-danger">
                                -{formatPoishaToBdt(row.sample10kFeeDeductedPoisha, locale)}
                              </td>
                              <td className="py-2 px-2 text-right font-mono font-bold tabular-nums text-success">
                                {formatPoishaToBdt(row.sample10kNetReceivedPoisha, locale)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </Card>
                </>
              ) : (
                <Card surface="surface" padding="md">
                  <p className="text-xs text-muted py-6 text-center">
                    {t(
                      'এক্সিকিউটিভ একাউন্টিং ও ভ্যাট ডেটা লোড হয়নি।',
                      'Executive accounting metrics are not available yet.',
                    )}
                  </p>
                </Card>
              )}

              {/* Customer Refund Execution & Register */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <Card surface="surface" padding="md" className="lg:col-span-5 space-y-3 h-fit">
                  <div className="border-b border-border pb-2.5">
                    <div className="flex items-center gap-1.5">
                      <h3 className="text-sm font-bold text-ink">
                        {t('ম্যানুয়াল গ্রাহক রিফান্ড রেকর্ড', 'Record Manual Customer Refund')}
                      </h3>
                      <FunctionInfoBadge
                        locale={locale}
                        titleBn="ম্যানুয়াল গ্রাহক রিফান্ড রেকর্ড"
                        termEn="Customer Refund"
                        explanationBn="বাইরে সম্পন্ন করা বিকাশ বা ব্যাংক রিফান্ড অনন্য রেফারেন্সসহ রেকর্ড করুন। এই ফর্ম টাকা পাঠায় না, ভেন্ডর ডেবিট বা ডাবল-এন্ট্রি ভাউচার পোস্ট করে না।"
                        explanationEn="Records an externally completed bKash/bank refund with a unique reference. Does not transfer funds, debit vendors or post a double-entry voucher."
                        formula="Total Paid + Pending Refunds <= Evidenced Order Receipts"
                        impactBn="আংশিক রিফান্ডে আগের পেমেন্ট স্ট্যাটাস থাকে; সম্পূর্ণ আদায়কৃত টাকা ফেরত হলে refunded হয়। অডিট লগ সংরক্ষিত হয়।"
                        impactEn="Partial refunds retain the payment status; refunded is set once all evidenced receipts have been returned. An audit log is persisted."
                      />
                    </div>
                    <p className="text-xs text-muted mt-0.5">
                      {t(
                        'আগে সম্পন্ন করা রিফান্ডের ব্যাংক/বিকাশ প্রমাণ মিলিয়ে রেকর্ড করুন; এখানে টাকা ট্রান্সফার হয় না।',
                        'Record a refund already completed externally after checking bank/MFS proof; this form does not transfer funds.',
                      )}
                    </p>
                  </div>

                  <form onSubmit={handleExecuteCustomerRefund} className="space-y-3 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label
                          htmlFor="finance-refund-order-no"
                          className="block font-medium text-ink mb-1"
                        >
                          {t('অর্ডার নম্বর *', 'Order No *')}
                        </label>
                        <input
                          id="finance-refund-order-no"
                          type="text"
                          list="finance-refund-orders"
                          value={refundOrderNo}
                          onChange={(e) => setRefundOrderNo(e.target.value)}
                          required
                          className="w-full min-h-[44px] px-2.5 rounded-[var(--radius-md)] border border-border bg-bg font-mono text-ink text-base md:text-xs"
                        />
                        <datalist id="finance-refund-orders">
                          {availableOrderNos.slice(0, 30).map((ord) => (
                            <option key={ord} value={ord} />
                          ))}
                        </datalist>
                      </div>
                      <Input
                        id="finance-refund-amount"
                        label={t('পরিমাণ (টাকা BDT) *', 'Amount (BDT) *')}
                        type="number"
                        min={1}
                        step="0.01"
                        value={refundAmountBdt}
                        onChange={(e) => setRefundAmountBdt(e.target.value)}
                        required
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label
                          htmlFor="finance-refund-channel"
                          className="block font-medium text-ink mb-1"
                        >
                          {t('রিফান্ড মাধ্যম', 'Channel')}
                        </label>
                        <select
                          id="finance-refund-channel"
                          value={refundChannel}
                          onChange={(e) =>
                            setRefundChannel(e.target.value as 'bkash_manual' | 'bank_transfer')
                          }
                          className="w-full min-h-[44px] px-2.5 rounded-[var(--radius-md)] border border-border bg-bg text-ink text-base md:text-xs"
                        >
                          <option value="bkash_manual">
                            {t('ম্যানুয়াল বিকাশ', 'bKash Manual')}
                          </option>
                          <option value="bank_transfer">
                            {t('ব্যাংক ট্রান্সফার', 'Bank Transfer')}
                          </option>
                        </select>
                      </div>
                      <Input
                        id="finance-refund-trx"
                        label={t('TrxID / ভাউচার রেফ *', 'TrxID / Ref *')}
                        value={refundTrxRef}
                        onChange={(e) => setRefundTrxRef(e.target.value)}
                        placeholder="BKS-REF-..."
                        required
                      />
                    </div>

                    <Input
                      id="finance-refund-reason"
                      label={t('রিফান্ড কারণ *', 'Reason *')}
                      value={refundReasonBn}
                      onChange={(e) => setRefundReasonBn(e.target.value)}
                      required
                    />

                    <Button
                      type="submit"
                      variant="primary"
                      size="md"
                      disabled={submittingRefund}
                      className="w-full"
                    >
                      {submittingRefund
                        ? t('প্রসেস হচ্ছে...', 'Processing...')
                        : t('ম্যানুয়াল রিফান্ড রেকর্ড করুন', 'Record Manual Refund')}
                    </Button>
                  </form>
                </Card>

                <Card surface="surface" padding="md" className="lg:col-span-7 space-y-3">
                  <div className="flex items-center justify-between border-b border-border pb-2.5">
                    <div className="flex items-center gap-1.5">
                      <h3 className="text-sm font-bold text-ink">
                        {t('সম্পন্ন ও মুলতুবি গ্রাহক রিফান্ড রেজিস্টার', 'Customer Refund Register')}
                      </h3>
                      <FunctionInfoBadge
                        locale={locale}
                        titleBn="গ্রাহক রিফান্ড রেজিস্টার"
                        termEn="Refund Audit Register"
                        explanationBn="প্রতিটি রিফান্ডের স্ট্যাটাস, ভেন্ডর ক্ল-ব্যাক বনাম প্ল্যাটফর্ম ভর্তুকি এবং মেকার-চেকার অনুমোদন ইতিহাস প্রদর্শন করে।"
                        explanationEn="Lists every refund voucher, its vendor clawback vs platform subsidy split, TrxID proof, and approval buttons for pending maker requests."
                        impactBn="অপেক্ষমাণ (Pending) রিফান্ড অনুমোদন না হওয়া পর্যন্ত গ্রাহকের পেমেন্ট স্ট্যাটাস পরিবর্তন হয় না।"
                        impactEn="Pending maker-requested refunds settle once approved here by Super Admin."
                      />
                    </div>
                    <span className="font-mono text-xs text-muted tabular-nums">
                      {formatLocaleNumber(customerRefunds.length, locale)}
                    </span>
                  </div>

                  {customerRefunds.length === 0 ? (
                    <p className="text-xs text-muted py-6 text-center">
                      {t('এখনো কোনো গ্রাহক রিফান্ড রেকর্ড নেই।', 'No customer refunds recorded yet.')}
                    </p>
                  ) : (
                    <div className="divide-y divide-border border border-border rounded-[var(--radius-md)]">
                      {customerRefunds.map((rf) => (
                        <div key={rf.refundId} className="p-3 bg-bg text-xs space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <span className="font-mono font-bold text-ink">
                                {rf.refundCode} · {rf.orderNo}
                              </span>
                              <span className="text-muted">({rf.customerName})</span>
                              <Badge
                                status={
                                  rf.status === 'approved_paid'
                                    ? 'success'
                                    : rf.status === 'rejected'
                                      ? 'danger'
                                      : 'warning'
                                }
                              >
                                {rf.status === 'approved_paid'
                                  ? t('পরিশোধিত', 'Approved & Paid')
                                  : rf.status === 'rejected'
                                    ? t('প্রত্যাখ্যাত', 'Rejected')
                                    : t('অনুমোদন বাকি', 'Pending Approval')}
                              </Badge>
                            </div>
                            <span className="font-mono font-bold tabular-nums text-ink">
                              {formatPoishaToBdt(rf.refundAmountPoisha, locale)}
                            </span>
                          </div>

                          <p className="font-mono text-[11px] text-muted">
                            {rf.refundChannel} · TrxID: {rf.refundTrxId || '—'} · @
                            {rf.approvedByUsername ?? rf.requestedByUsername} ·{' '}
                            {t('ক্ল-ব্যাক:', 'Clawback:')}{' '}
                            {formatPoishaToBdt(rf.vendorClawbackPoisha, locale)} ·{' '}
                            {t('ভর্তুকি:', 'Subsidy:')}{' '}
                            {formatPoishaToBdt(rf.platformSubsidyPoisha, locale)}
                          </p>

                          <p className="text-ink">{rf.reasonBn}</p>

                          {rf.status === 'pending_approval' && isSuperAdmin && (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <Button
                                type="button"
                                size="sm"
                                variant="primary"
                                disabled={resolvingRefundId === rf.refundId}
                                onClick={() =>
                                  void handleResolveCustomerRefund(rf.refundId, 'approve')
                                }
                              >
                                {t('অনুমোদন ও পরিশোধ', 'Approve Refund')}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={resolvingRefundId === rf.refundId}
                                onClick={() =>
                                  void handleResolveCustomerRefund(rf.refundId, 'reject')
                                }
                              >
                                {t('প্রত্যাখ্যান', 'Reject')}
                              </Button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            </>
          )}

          {/* ==================================================================
              TAB 5: PROMO SIMULATOR, PROMO DIRECTORY & FLASH CAMPAIGNS
             ================================================================== */}
          {financeTab === 'promos' && (
            <>
              <PromoVatSimulatorCard
                locale={locale}
                product360={product360}
                isSuperAdmin={isSuperAdmin}
                vatOnMarginBps={effectiveVatBps}
                onApplyToPromoForm={(rule) => {
                  setEditingPromoCode(null);
                  setPromoType(rule.discountType);
                  setPromoValueInput(rule.valueInput);
                  setPromoMinOrderTaka(rule.minOrderTaka);
                  setPromoMaxCapTaka(rule.maxCapTaka);
                  setFeedback({
                    type: 'success',
                    text: t(
                      'সিমুলেটরের মান প্রোমো রুল ফর্মে লোড করা হয়েছে।',
                      'Simulator values loaded into Promo Rule form.',
                    ),
                  });
                }}
              />

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left: Existing Promo Code Directory */}
                <Card
                  surface="surface"
                  padding="md"
                  className={`${isSuperAdmin ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-4`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                    <div className="flex items-center gap-1.5">
                      <Tag className="w-4 h-4 text-ink" aria-hidden="true" />
                      <h2 className="text-sm font-bold text-ink">
                        {t('সক্রিয় ও বিরত প্রোমো কোড তালিকা', 'Promo Codes Directory')}
                      </h2>
                      <FunctionInfoBadge
                        locale={locale}
                        titleBn="প্রোমো কোড ডিরেক্টরি"
                        termEn="Promo Directory"
                        explanationBn="সকল তৈরি করা প্রোমো কোডের তালিকা, সর্বনিম্ন অর্ডার শর্ত, সর্বোচ্চ ডিসকাউন্ট সীমা ও মেয়াদ দেখা যায়। সুপার অ্যাডমিন এক ক্লিকে কোড চালু বা বিরত করতে পারেন।"
                        explanationEn="Lists every configured discount code, minimum cart threshold, max cap, expiry, and lets Super Admin activate or pause codes instantly."
                        formula="Checkout Discount deducted strictly from Platform Commission Margin"
                        impactBn="কোনো কোড 'বিরত (Paused)' করলে চেকআউট ও স্মার্ট অর্ডারে তা আর প্রয়োগ হবে না।"
                        impactEn="Paused codes immediately stop applying at storefront checkout and manual order entry."
                      />
                    </div>
                    <Badge status="info">
                      {formatLocaleNumber(activePromoCount, locale)} /{' '}
                      {formatLocaleNumber(promoCodes.length, locale)} {t('সক্রিয়', 'Active')}
                    </Badge>
                  </div>

                  {/* Directory search & status filter */}
                  {promoCodes.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <div className="relative flex-1 min-w-[160px]">
                        <Search
                          className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                          aria-hidden="true"
                        />
                        <input
                          type="search"
                          aria-label={t('প্রোমো কোড খুঁজুন', 'Search promo code')}
                          placeholder={t('কোড খুঁজুন...', 'Search code...')}
                          value={promoSearch}
                          onChange={(e) => setPromoSearch(e.target.value)}
                          className="w-full min-h-[44px] pl-8 pr-3 rounded-[var(--radius-md)] border border-border bg-bg text-ink text-base md:text-xs"
                        />
                      </div>
                      <select
                        aria-label={t('প্রোমো স্ট্যাটাস ফিল্টার', 'Filter promo status')}
                        value={promoStatusFilter}
                        onChange={(e) =>
                          setPromoStatusFilter(e.target.value as 'all' | 'active' | 'paused')
                        }
                        className="min-h-[44px] px-2.5 rounded-[var(--radius-md)] border border-border bg-bg text-ink text-base md:text-xs"
                      >
                        <option value="all">{t('সব কোড', 'All Status')}</option>
                        <option value="active">{t('সক্রিয়', 'Active')}</option>
                        <option value="paused">{t('বিরত', 'Paused')}</option>
                      </select>
                    </div>
                  )}

                  {filteredPromoCodes.length === 0 ? (
                    <p className="text-xs text-muted py-6 text-center border border-dashed border-border rounded-[var(--radius-md)]">
                      {promoCodes.length === 0
                        ? t('এখনো কোনো প্রোমো কোড তৈরি করা হয়নি।', 'No promo codes configured yet.')
                        : t('খোঁজার সাথে কোনো প্রোমো কোড মেলেনি।', 'No promo codes match your search.')}
                    </p>
                  ) : (
                    <div className="divide-y divide-border border border-border rounded-[var(--radius-md)]">
                      {filteredPromoCodes.map((p) => {
                        const valueLabel =
                          p.discountType === 'percentage_bp'
                            ? `${new Intl.NumberFormat(isBn ? 'bn-BD' : 'en-BD', { maximumFractionDigits: 2 }).format(p.discountValue / 100)}%`
                            : formatPoishaToBdt(p.discountValue, locale);
                        const isExpired = Boolean(
                          p.expiresAt &&
                            Number.isFinite(Date.parse(p.expiresAt)) &&
                            Date.parse(p.expiresAt) < Date.now(),
                        );
                        return (
                          <div
                            key={p.code}
                            className="p-3 bg-bg flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono font-bold text-sm text-ink">{p.code}</span>
                                <Badge status={p.isActive ? 'success' : 'neutral'}>
                                  {p.isActive ? t('সক্রিয়', 'Active') : t('বিরত', 'Paused')}
                                </Badge>
                                {isExpired && (
                                  <Badge status="danger">{t('মেয়াদোত্তীর্ণ', 'Expired')}</Badge>
                                )}
                                <span className="font-mono font-semibold text-ink">
                                  -{valueLabel}
                                </span>
                              </div>
                              <p className="text-[11px] font-mono text-muted">
                                {t('সর্বনিম্ন অর্ডার:', 'Min Order:')}{' '}
                                {formatPoishaToBdt(p.minOrderSubtotalPoisha, locale)}
                                {p.maxDiscountPoisha
                                  ? ` · ${t('সর্বোচ্চ ছাড়:', 'Cap:')} ${formatPoishaToBdt(p.maxDiscountPoisha, locale)}`
                                  : ''}{' '}
                                · {t('মেয়াদ:', 'Expires:')}{' '}
                                {p.expiresAt
                                  ? formatLocaleDateTime(p.expiresAt, locale)
                                  : t('সীমাহীন', 'No Expiry')}
                              </p>
                            </div>

                            {isSuperAdmin && (
                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setEditingPromoCode(p.code);
                                    setPromoCodeStr(p.code);
                                    setPromoType(p.discountType);
                                    setPromoValueInput(String(p.discountValue / 100));
                                    setPromoMinOrderTaka(
                                      String(p.minOrderSubtotalPoisha / 100),
                                    );
                                    setPromoMaxCapTaka(
                                      p.maxDiscountPoisha
                                        ? String(p.maxDiscountPoisha / 100)
                                        : '',
                                    );
                                    setPromoExpiresDate(
                                      p.expiresAt ? dashboardDayKey(new Date(p.expiresAt)) : '',
                                    );
                                    setPromoIsActive(p.isActive);
                                  }}
                                >
                                  {t('সম্পাদনা', 'Edit')}
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={p.isActive ? 'outline' : 'primary'}
                                  disabled={togglingPromoCode === p.code}
                                  onClick={() => void handleTogglePromoActive(p)}
                                >
                                  {togglingPromoCode === p.code
                                    ? t('আপডেট হচ্ছে...', 'Updating...')
                                    : p.isActive
                                      ? t('বিরত করুন', 'Pause')
                                      : t('চালু করুন', 'Activate')}
                                </Button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>

                {/* Right: Promo Code Rule Engine Form */}
                {isSuperAdmin && (
                  <Card surface="surface" padding="md" className="lg:col-span-5 space-y-3 h-fit">
                    <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
                      <div className="flex items-center gap-1.5">
                        <Percent className="w-4 h-4 text-ink" aria-hidden="true" />
                        <h2 className="text-sm font-bold text-ink">
                          {t('প্রোমো কোড তৈরি / আপডেট', 'Create / Update Promo Rule')}
                        </h2>
                        <FunctionInfoBadge
                          locale={locale}
                          titleBn="প্রোমো রুল ইঞ্জিন"
                          termEn="Margin Promo Engine"
                          explanationBn="নতুন প্রোমো কোড তৈরি বা পুরোনো কোডের ছাড়, সর্বনিম্ন অর্ডার শর্ত এবং সর্বোচ্চ ছাড় সীমা পরিবর্তন করুন।"
                          explanationEn="Creates or updates checkout coupon rules with fixed BDT or percentage % discounts and optional max BDT cap."
                          formula="Discount reduces platform margin, not vendor payable; oversized discounts can create a loss"
                          impactBn="চেকআউটে কোড ব্যবহার করলে ছাড় সরাসরি প্ল্যাটফর্ম মার্জিন থেকে সমন্বয় হয়।"
                          impactEn="Live immediately on storefront checkout and admin Smart Order Entry."
                        />
                      </div>
                    </div>

                    <form onSubmit={handleUpsertPromo} className="space-y-3 text-xs">
                      {editingPromoCode && (
                        <div
                          role="status"
                          className="p-2.5 rounded-[var(--radius-md)] border border-ink bg-bg flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <span className="font-medium text-ink">
                            {t(
                              `সম্পাদনা মোড: ${editingPromoCode}`,
                              `Editing Promo Rule: ${editingPromoCode}`,
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={resetPromoForm}
                            className="underline font-medium text-ink cursor-pointer min-h-[32px] px-1"
                          >
                            {t('বাতিল করুন', 'Cancel Edit')}
                          </button>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <Input
                          id="finance-promo-code"
                          label={t('প্রোমো কোড *', 'Promo Code *')}
                          value={promoCodeStr}
                          onChange={(e) => setPromoCodeStr(e.target.value)}
                          required
                        />
                        <div>
                          <label
                            htmlFor="finance-promo-discount-type"
                            className="block font-medium text-ink mb-1"
                          >
                            {t('ডিসকাউন্ট ধরন', 'Discount Type')}
                          </label>
                          <select
                            id="finance-promo-discount-type"
                            value={promoType}
                            onChange={(e) =>
                              setPromoType(e.target.value as 'percentage_bp' | 'fixed_poisha')
                            }
                            className="w-full min-h-[44px] px-2.5 rounded-[var(--radius-md)] border border-border bg-bg text-ink text-base md:text-xs"
                          >
                            <option value="fixed_poisha">
                              {t('নির্দিষ্ট টাকা (Fixed BDT)', 'Fixed BDT')}
                            </option>
                            <option value="percentage_bp">
                              {t('শতকরা হার (Percentage %)', 'Percentage (%)')}
                            </option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <Input
                          id="finance-promo-value"
                          label={
                            promoType === 'percentage_bp'
                              ? t('ডিসকাউন্ট শতকরা (%) *', 'Discount Percentage (%) *')
                              : t('ডিসকাউন্ট টাকা (BDT) *', 'Discount Amount (BDT) *')
                          }
                          type="number"
                          min={0.01}
                          max={promoType === 'percentage_bp' ? 100 : undefined}
                          step="0.01"
                          value={promoValueInput}
                          onChange={(e) => setPromoValueInput(e.target.value)}
                          required
                        />
                        <Input
                          id="finance-promo-min-order"
                          label={t('সর্বনিম্ন অর্ডার (BDT) *', 'Min Order (BDT) *')}
                          type="number"
                          min={0}
                          value={promoMinOrderTaka}
                          step="0.01"
                          onChange={(e) => setPromoMinOrderTaka(e.target.value)}
                          required
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <Input
                          id="finance-promo-max-cap"
                          label={t('সর্বোচ্চ ছাড় সীমা (ঐচ্ছিক BDT)', 'Max Cap (Optional BDT)')}
                          type="number"
                          min={0.01}
                          placeholder={t('সীমাহীন', 'No cap')}
                          step="0.01"
                          value={promoMaxCapTaka}
                          onChange={(e) => setPromoMaxCapTaka(e.target.value)}
                        />
                        <Input
                          id="finance-promo-expiry-date"
                          label={t('মেয়াদ শেষের তারিখ (ঐচ্ছিক)', 'Expiry Date (Optional)')}
                          type="date"
                          value={promoExpiresDate}
                          onChange={(e) => setPromoExpiresDate(e.target.value)}
                        />
                      </div>

                      <label className="min-h-[44px] px-3 rounded-[var(--radius-md)] border border-border bg-bg flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={promoIsActive}
                          onChange={(e) => setPromoIsActive(e.target.checked)}
                          className="w-4 h-4 accent-ink"
                        />
                        <span className="text-xs font-medium text-ink">
                          {t('সংরক্ষণের পর সক্রিয় রাখুন', 'Active immediately')}
                        </span>
                      </label>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="md"
                          onClick={resetPromoForm}
                          disabled={submittingPromo}
                          leftIcon={<RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />}
                        >
                          {editingPromoCode
                            ? t('বাতিল', 'Cancel')
                            : t('রিসেট', 'Reset')}
                        </Button>
                        <Button
                          type="submit"
                          variant="primary"
                          size="md"
                          disabled={submittingPromo}
                          className="sm:col-span-2 w-full"
                        >
                          {submittingPromo
                            ? t('সংরক্ষণ হচ্ছে...', 'Saving...')
                            : editingPromoCode
                              ? t('প্রোমো কোড আপডেট করুন', 'Update Promo Code')
                              : t('প্রোমো কোড সংরক্ষণ করুন', 'Save Promo Code')}
                        </Button>
                      </div>
                    </form>
                  </Card>
                )}
              </div>

              {/* Owner-approved quarantine: retain code/data, hide the campaign section. */}
              {canCreateFlashCampaign && <Card surface="surface" padding="md" className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                  <div className="flex items-center gap-1.5">
                    <Flame className="w-4 h-4 text-ink" aria-hidden="true" />
                    <h2 className="text-sm font-bold text-ink">
                      {t(
                        'মার্জিন-সেফ ফ্ল্যাশ ক্যাম্পেইন ইঞ্জিন',
                        'Margin-Safe Flash Campaign Engine',
                      )}
                    </h2>
                    <FunctionInfoBadge
                      locale={locale}
                      titleBn="মার্জিন-সেফ ফ্ল্যাশ সেল (Golden Rule)"
                      termEn="Margin-Safe Flash"
                      explanationBn="প্ল্যাটফর্মের নিজস্ব মার্জিন সীমার ভেতরে নির্দিষ্ট কোটা (Quota) পর্যন্ত ফ্ল্যাশ ছাড় দেয়। ফ্ল্যাশ ছাড় কখনোই ভেন্ডর প্রদেয় বা প্ল্যাটফর্ম মার্জিনের সমান বা বেশি হতে পারে না।"
                      explanationEn="Launches limited-unit flash discounts verified against the product's platform margin so supplier payable is never reduced."
                      formula="Guard: Flash Discount (BDT) < Platform Margin (BDT)"
                      impactBn="সিস্টেম ও সিকিউরিটি সেটিংস থেকে D-08 ফ্ল্যাশ ফিচার ফ্ল্যাগ চালু থাকলেই কেবল নতুন ক্যাম্পেইন চালু করা যায়।"
                      impactEn="Guarded by D-08 feature flag in Site Settings; protects against negative unit economics."
                    />
                  </div>
                  <Badge status={canCreateFlashCampaign ? 'success' : 'warning'}>
                    {canCreateFlashCampaign
                      ? t('D-08 চালু (Enabled)', 'D-08 Enabled')
                      : t('সার্ভারে কোয়ারেন্টিনে', 'Server Quarantined')}
                  </Badge>
                </div>

                {!canCreateFlashCampaign ? (
                  <div className="p-4 rounded-[var(--radius-md)] border border-border bg-bg text-xs text-muted space-y-1">
                    <p className="font-semibold text-ink">
                      {t(
                        'নিরাপদ স্টক ও লেজার সংযোগ যাচাই না হওয়ায় সার্ভারে নতুন ফ্ল্যাশ ক্যাম্পেইন তৈরি বন্ধ আছে।',
                        'Flash campaign creation is quarantined on the server pending stock and ledger integration.',
                      )}
                    </p>
                    <p>
                      {t(
                        'শুধু স্টোরফ্রন্ট সেটিংস চালু করলে এই নিষেধাজ্ঞা উঠবে না; এখানে কোনো ক্যাম্পেইন তৈরি করা হয়নি।',
                        'Enabling the storefront flag does not remove this server restriction; no campaign has been created here.',
                      )}
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <form
                      onSubmit={handleCreateFlashCampaign}
                      className="lg:col-span-5 space-y-3 text-xs p-3 rounded-[var(--radius-md)] border border-border bg-bg"
                    >
                      <div>
                        <label
                          htmlFor="finance-flash-variant"
                          className="block font-medium text-ink mb-1"
                        >
                          {t('পণ্য ভ্যারিয়েন্ট নির্বাচন *', 'Select SKU Variant *')}
                        </label>
                        <select
                          id="finance-flash-variant"
                          value={flashVariantId}
                          onChange={(e) => setFlashVariantId(e.target.value)}
                          className="w-full min-h-[44px] px-2.5 rounded-[var(--radius-md)] border border-border bg-surface text-ink text-base md:text-xs"
                        >
                          {variantOptions.map((v) => (
                            <option key={v.variantId} value={v.variantId}>
                              {localizedField(v, 'productNameBn', locale)} · {v.publicSku}
                            </option>
                          ))}
                        </select>
                      </div>

                      {selectedFlashProductMeta &&
                        selectedFlashProductMeta.platformMarginPoisha !== undefined && (
                          <div className="p-2.5 rounded-[var(--radius-sm)] border border-border bg-surface text-[11px] font-mono space-y-0.5">
                            <div className="flex justify-between">
                              <span className="text-muted font-sans">
                                {t('বিক্রয় মূল্য:', 'Regular Price:')}
                              </span>
                              <span>
                                {formatPoishaToBdt(selectedFlashProductMeta.salePricePoisha, locale)}
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-muted font-sans">
                                {t('প্ল্যাটফর্ম মার্জিন:', 'Max Margin Guard:')}
                              </span>
                              <span className="font-bold text-success">
                                {formatPoishaToBdt(
                                  selectedFlashProductMeta.platformMarginPoisha,
                                  locale,
                                )}
                              </span>
                            </div>
                          </div>
                        )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <Input
                          label={t('ক্যাম্পেইন কোড *', 'Campaign Code *')}
                          value={flashCode}
                          onChange={(e) => setFlashCode(e.target.value)}
                          required
                        />
                        <Input
                          label={t('শিরোনাম *', 'Title *')}
                          value={flashTitleBn}
                          onChange={(e) => setFlashTitleBn(e.target.value)}
                          required
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <Input
                          label={t('ফ্ল্যাশ ছাড় (BDT) *', 'Flash Discount (BDT) *')}
                          type="number"
                          min={1}
                          value={flashDiscountTaka}
                          onChange={(e) => setFlashDiscountTaka(e.target.value)}
                          required
                        />
                        <Input
                          label={t('সর্বোচ্চ ইউনিট কোটা *', 'Max Units Quota *')}
                          type="number"
                          min={1}
                          value={flashQuota}
                          onChange={(e) => setFlashQuota(e.target.value)}
                          required
                        />
                      </div>

                      <Button
                        type="submit"
                        variant="primary"
                        size="md"
                        disabled={submittingFlash}
                        className="w-full"
                      >
                        {submittingFlash
                          ? t('চালু হচ্ছে...', 'Creating...')
                          : t('ফ্ল্যাশ ক্যাম্পেইন চালু করুন', 'Launch Flash Campaign')}
                      </Button>
                    </form>

                    <div className="lg:col-span-7 space-y-2.5">
                      {flashCampaigns.length === 0 ? (
                        <p className="text-xs text-muted py-6 text-center border border-dashed border-border rounded-[var(--radius-md)]">
                          {t('কোনো সক্রিয় ফ্ল্যাশ ক্যাম্পেইন নেই।', 'No active flash campaigns.')}
                        </p>
                      ) : (
                        <div className="divide-y divide-border border border-border rounded-[var(--radius-md)]">
                          {flashCampaigns.map((fc) => {
                            const quotaPct =
                              fc.maxUnitsQuota > 0
                                ? Math.min(
                                    100,
                                    Math.round((fc.soldUnitsCount / fc.maxUnitsQuota) * 100),
                                  )
                                : 0;
                            return (
                              <div key={fc.campaignId} className="p-3 bg-bg text-xs space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-mono font-bold text-ink">
                                    {fc.campaignCode} · {fc.publicSku}
                                  </span>
                                  <Badge status={fc.isActive ? 'success' : 'neutral'}>
                                    {formatLocaleNumber(fc.soldUnitsCount, locale)}/
                                    {formatLocaleNumber(fc.maxUnitsQuota, locale)}{' '}
                                    {t('বিক্রি', 'sold')}
                                  </Badge>
                                </div>
                                <p className="text-ink font-medium">{fc.titleBn}</p>
                                <div className="h-1.5 w-full rounded-[var(--radius-sm)] bg-surface overflow-hidden">
                                  <motion.div
                                    className="h-full bg-success"
                                    initial={
                                      prefersReduced
                                        ? { width: `${quotaPct}%` }
                                        : { width: '0%' }
                                    }
                                    animate={{ width: `${quotaPct}%` }}
                                    transition={{ duration: 0.45 }}
                                  />
                                </div>
                                <p className="font-mono text-[11px] text-muted tabular-nums">
                                  {t('ফ্ল্যাশ মূল্য:', 'Flash:')}{' '}
                                  {formatPoishaToBdt(fc.flashSalePricePoisha, locale)} ·{' '}
                                  {t('বাকি মার্জিন:', 'Margin Left:')}{' '}
                                  {formatPoishaToBdt(fc.remainingPlatformMarginPoisha, locale)}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </Card>}
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </section>
  );
}
