'use client';

import * as React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  Calculator,
  CheckCircle2,
  Clock,
  Landmark,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Truck,
  Wallet,
} from 'lucide-react';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { localizedField } from '@/lib/i18n/ui-text';
import { formatPoishaToBdt, parseTakaStringToPoisha } from '@/lib/money';
import type { Poisha, PromoRuleInput } from '@/types/domain';
import {
  simulatePromoVatImpact,
  type CashflowPipelineModel,
  type ExpenseCategorySummary,
  type PnlWaterfallResult,
  type ProductMarginRankingItem,
  type WaterfallStep,
} from '@/lib/admin/finance-analytics';
import type { Product360VariantDTO } from '@/lib/admin/phase4c-service';
import type { ExecutiveAccountingSummaryDTO } from '@/lib/admin/phase7-service';
import { Badge, Button, Card, FunctionInfoBadge, Input } from '../ui/primitives';

type SupportedLocale = 'bn' | 'en';

// ---------------------------------------------------------------------------
// 1. Animated Poisha & Numeric Counters
// ---------------------------------------------------------------------------

export function AnimatedPoishaCounter({
  valuePoisha,
  locale,
  className = '',
  prefix = '',
}: {
  valuePoisha: Poisha;
  locale: SupportedLocale;
  className?: string;
  prefix?: string;
}) {
  const prefersReduced = useReducedMotion();
  const [displayPoisha, setDisplayPoisha] = React.useState<Poisha>(valuePoisha);
  const prevRef = React.useRef<Poisha>(valuePoisha);

  React.useEffect(() => {
    if (prefersReduced) {
      setDisplayPoisha(valuePoisha);
      prevRef.current = valuePoisha;
      return;
    }

    const startVal = prevRef.current;
    const endVal = valuePoisha;
    if (startVal === endVal) {
      setDisplayPoisha(endVal);
      return;
    }

    let rafId = 0;
    const duration = 550;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const interpolated = Math.round(startVal + (endVal - startVal) * eased);
      setDisplayPoisha(interpolated);
      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        prevRef.current = endVal;
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      prevRef.current = endVal;
    };
  }, [valuePoisha, prefersReduced]);

  return (
    <span className={`font-mono tabular-nums ${className}`}>
      {prefix}
      {formatPoishaToBdt(displayPoisha, locale)}
    </span>
  );
}

export function AnimatedPercentCounter({
  value,
  locale,
  suffix = '%',
  decimals = 1,
  className = '',
}: {
  value: number;
  locale: SupportedLocale;
  suffix?: string;
  decimals?: number;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();
  const [display, setDisplay] = React.useState<number>(value);
  const prevRef = React.useRef<number>(value);

  React.useEffect(() => {
    if (prefersReduced) {
      setDisplay(value);
      prevRef.current = value;
      return;
    }

    const startVal = prevRef.current;
    const endVal = value;
    if (startVal === endVal) {
      setDisplay(endVal);
      return;
    }

    let rafId = 0;
    const duration = 500;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(startVal + (endVal - startVal) * eased);
      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        prevRef.current = endVal;
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      prevRef.current = endVal;
    };
  }, [value, prefersReduced]);

  const rounded = Number(display.toFixed(decimals));
  const formatted =
    locale === 'bn'
      ? rounded.toLocaleString('bn-BD', {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        })
      : rounded.toLocaleString('en-US', {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        });

  return (
    <span className={`font-mono tabular-nums ${className}`}>
      {formatted}
      {suffix}
    </span>
  );
}

// ---------------------------------------------------------------------------
// 2. Semi-Circular SVG Radial Gauge
// ---------------------------------------------------------------------------

export function FinanceRadialGauge({
  label,
  valuePercent,
  displayText,
  subtitle,
  tone = 'success',
  maxScale = 100,
}: {
  label: string;
  valuePercent: number;
  displayText: string;
  subtitle: string;
  tone?: 'success' | 'warning' | 'danger' | 'info' | 'ink';
  maxScale?: number;
}) {
  const prefersReduced = useReducedMotion();
  const clampedRatio = Math.max(0, Math.min(1, valuePercent / maxScale));

  const strokeToken =
    tone === 'success'
      ? 'var(--color-success)'
      : tone === 'warning'
        ? 'var(--color-warning)'
        : tone === 'danger'
          ? 'var(--color-danger)'
          : tone === 'info'
            ? 'var(--color-info)'
            : 'var(--color-ink)';

  const textTone =
    tone === 'success'
      ? 'text-success'
      : tone === 'warning'
        ? 'text-warning'
        : tone === 'danger'
          ? 'text-danger'
          : tone === 'info'
            ? 'text-info'
            : 'text-ink';

  // Semi-circle path centered at (90, 88) radius 68
  const arcPath = 'M 22 88 A 68 68 0 0 1 158 88';

  return (
    <div className="p-3.5 rounded-[var(--radius-md)] border border-border bg-bg flex flex-col items-center justify-between text-center gap-1.5">
      <span className="text-[11px] font-medium text-muted leading-tight">{label}</span>

      <div className="relative w-full max-w-[172px] pt-1">
        <svg
          viewBox="0 0 180 100"
          className="w-full h-auto overflow-visible"
          role="img"
          aria-label={`${label}: ${displayText}`}
        >
          <path
            d={arcPath}
            fill="none"
            stroke="var(--color-border)"
            strokeWidth="12"
            strokeLinecap="round"
          />
          <motion.path
            d={arcPath}
            fill="none"
            stroke={strokeToken}
            strokeWidth="12"
            strokeLinecap="round"
            initial={prefersReduced ? { pathLength: clampedRatio } : { pathLength: 0 }}
            animate={{ pathLength: clampedRatio }}
            transition={{ duration: prefersReduced ? 0 : 0.7, ease: [0.22, 1, 0.36, 1] }}
          />
        </svg>
        <div className="absolute inset-x-0 bottom-1 flex flex-col items-center">
          <span className={`admin-figure text-xl sm:text-2xl font-bold tabular-nums ${textTone}`}>
            {displayText}
          </span>
        </div>
      </div>

      <span className="text-[11px] text-muted leading-snug">{subtitle}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. Courier-to-Liquid-Cash Pipeline Map (Money Map Tab)
// ---------------------------------------------------------------------------

export function CourierEscrowCashflowMap({
  locale,
  pipeline,
}: {
  locale: SupportedLocale;
  pipeline: CashflowPipelineModel;
}) {
  const prefersReduced = useReducedMotion();
  const t = (bn: string, en: string) => (locale === 'bn' ? bn : en);

  const collectedTotal = Math.max(
    1,
    pipeline.totalEscrowOwedPoisha + Math.max(0, pipeline.ownLiquidCashPoisha),
  );
  const escrowSharePct = Math.round(
    (pipeline.totalEscrowOwedPoisha / collectedTotal) * 100,
  );
  const ownCashSharePct = Math.max(0, 100 - escrowSharePct);

  const stages = [
    {
      key: 'in_transit',
      step: '01',
      icon: Truck,
      title: t('কুরিয়ার ইন-ট্রানজিট', 'Courier In-Transit COD'),
      amountPoisha: pipeline.inTransitCodPoisha,
      desc: t('রাইডারের হাতে চলমান পার্সেল', 'Out for delivery parcels'),
      toneClass: 'text-ink',
    },
    {
      key: 'unsettled',
      step: '02',
      icon: Clock,
      title: t('ডেলিভারড বকেয়া COD', 'Delivered Unsettled'),
      amountPoisha: pipeline.deliveredUnsettledCodPoisha,
      desc: t('ব্যাংকে রেমিট্যান্স বাকি', 'Collected by courier, pending bank'),
      toneClass: 'text-warning',
    },
    {
      key: 'remitted',
      step: '03',
      icon: Landmark,
      title: t('আদায়কৃত মোট তহবিল', 'Cash Remitted + Advance'),
      amountPoisha: pipeline.cashCollectedAndRemittedPoisha,
      desc: t('অ্যাকাউন্টে জমা ক্যাশ', 'Cash received in platform bank/MFS'),
      toneClass: 'text-info',
    },
  ];

  return (
    <Card surface="surface" padding="md" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
        <div className="flex items-center gap-2">
          <Wallet className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
          <h2 className="text-sm font-bold text-ink">
            {t('ক্যাশ-ফ্লো পাইপলাইন ও এসক্রো স্প্লিট', 'Cashflow Pipeline & Escrow Split')}
          </h2>
          <FunctionInfoBadge
            locale={locale}
            titleBn="কুরিয়ার থেকে তরল ক্যাশ প্রবাহ"
            termEn="Cashflow Flow Map"
            explanationBn="কুরিয়ার পাওনা, মোট আদায়, ভেন্ডর দায় ও অপরিশোধিত ক্যাশ অনুমানের তুলনা; এগুলো সমন্বিত ব্যাংক ব্যালেন্সের বিভাজন নয়।"
            explanationEn="Compares courier receivables, gross receipts, vendor obligations and an unreconciled cash estimate. These are not partitions of a reconciled bank balance."
            formula="Cash Estimate = Verified Advances + Courier Remittances - Paid Payouts - Approved Refunds - Logged Expenses - All Vendor Escrow"
            impactBn="অর্থ ছাড়ের আগে পেআউট, রিফান্ড ও ব্যাংক স্টেটমেন্ট মিলিয়ে নিন।"
            impactEn="Reconcile payouts, refunds and bank statements before authorizing funds."
          />
        </div>
        <span className="font-mono text-[11px] text-muted tabular-nums">
          {t('মোট কুরিয়ার পাইপলাইন:', 'Courier Pipeline:')}{' '}
          <strong className="text-ink">
            {formatPoishaToBdt(pipeline.totalCourierPipelinePoisha, locale)}
          </strong>
        </span>
      </div>

      {/* 3 Upstream Pipeline Nodes -> Split into Escrow vs Own Liquid */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-stretch">
        <div className="md:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {stages.map((st, idx) => {
            const Icon = st.icon;
            return (
              <motion.div
                key={st.key}
                initial={prefersReduced ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25, delay: idx * 0.06 }}
                className="relative p-3 rounded-[var(--radius-md)] border border-border bg-bg flex flex-col justify-between gap-2"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono text-[10px] font-bold text-muted">{st.step}</span>
                  <Icon className={`w-3.5 h-3.5 ${st.toneClass}`} aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs font-medium text-muted leading-snug">{st.title}</p>
                  <p className={`mt-1 text-base font-bold ${st.toneClass}`}>
                    <AnimatedPoishaCounter valuePoisha={st.amountPoisha} locale={locale} />
                  </p>
                </div>
                <p className="text-[11px] text-muted leading-tight">{st.desc}</p>
                {idx < stages.length - 1 && (
                  <ArrowRight
                    className="hidden sm:block w-3.5 h-3.5 text-muted absolute -right-2.5 top-1/2 -translate-y-1/2 bg-surface rounded-full z-10"
                    aria-hidden="true"
                  />
                )}
              </motion.div>
            );
          })}
        </div>

        {/* Downstream Split: Vendor Escrow vs Own Liquid Cash */}
        <motion.div
          initial={prefersReduced ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, delay: 0.18 }}
          className="md:col-span-5 p-3.5 rounded-[var(--radius-md)] border border-border bg-bg flex flex-col justify-between gap-3"
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-ink">
              {t('দায় বনাম ক্যাশ অনুমান', 'Liability vs Cash Estimate')}
            </span>
            <span className="font-mono text-[11px] text-muted tabular-nums">
              {t('ভেন্ডর', 'Escrow')} {formatLocaleNumber(escrowSharePct, locale)}% ·{' '}
              {t('নিজস্ব', 'Own')} {formatLocaleNumber(ownCashSharePct, locale)}%
            </span>
          </div>

          {/* Animated proportional bar */}
          <div className="h-2.5 w-full rounded-[var(--radius-sm)] bg-surface border border-border overflow-hidden flex">
            <motion.div
              className="h-full bg-warning"
              initial={prefersReduced ? { width: `${escrowSharePct}%` } : { width: '0%' }}
              animate={{ width: `${escrowSharePct}%` }}
              transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
              title={t('ভেন্ডর এসক্রো সংরক্ষিত', 'Vendor Escrow Reserved')}
            />
            <motion.div
              className="h-full bg-success"
              initial={prefersReduced ? { width: `${ownCashSharePct}%` } : { width: '0%' }}
              animate={{ width: `${ownCashSharePct}%` }}
              transition={{ duration: 0.6, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
              title={t('ক্যাশ অনুমান', 'Cash Estimate')}
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="p-2.5 rounded-[var(--radius-sm)] border border-border bg-surface">
              <span className="text-[11px] text-muted block">
                {t('ভেন্ডর এসক্রো দায়', 'Vendor Escrow Held')}
              </span>
              <span className="mt-0.5 block font-mono font-bold text-warning tabular-nums">
                <AnimatedPoishaCounter valuePoisha={pipeline.totalEscrowOwedPoisha} locale={locale} />
              </span>
            </div>
            <div className="p-2.5 rounded-[var(--radius-sm)] border border-ink bg-surface">
              <span className="text-[11px] font-semibold text-ink block">
                {t('ক্যাশ অনুমান', 'Cash Estimate')}
              </span>
              <span
                className={`mt-0.5 block font-mono font-bold tabular-nums ${
                  pipeline.ownLiquidCashPoisha < 0 ? 'text-danger' : 'text-success'
                }`}
              >
                <AnimatedPoishaCounter valuePoisha={pipeline.ownLiquidCashPoisha} locale={locale} />
              </span>
            </div>
          </div>
        </motion.div>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// 4. P&L Waterfall Chart (P&L Tab)
// ---------------------------------------------------------------------------

interface WaterfallChartDatum {
  label: string;
  range: [number, number];
  step: WaterfallStep;
}

export function PnlWaterfallChart({
  locale,
  waterfall,
}: {
  locale: SupportedLocale;
  waterfall: PnlWaterfallResult;
}) {
  const prefersReduced = useReducedMotion();
  const t = (bn: string, en: string) => (locale === 'bn' ? bn : en);

  const chartData: WaterfallChartDatum[] = React.useMemo(
    () =>
      waterfall.steps.map((step) => ({
        label: locale === 'bn' ? step.labelBn : step.labelEn,
        range: [step.basePoisha / 100, step.topPoisha / 100],
        step,
      })),
    [waterfall.steps, locale],
  );

  const isEmpty =
    waterfall.grossSalesPoisha === 0 && waterfall.netProfitPoisha === 0;

  return (
    <Card surface="surface" padding="md" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
        <div className="flex items-center gap-1.5">
          <TrendingUp className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
          <h2 className="text-sm font-bold text-ink">
            {t('লাভ-ক্ষতি ওয়াটারফল চার্ট (P&L Waterfall)', 'Auto Net Profit Waterfall (P&L)')}
          </h2>
          <FunctionInfoBadge
            locale={locale}
            titleBn="P&L ওয়াটারফল বিশ্লেষণ"
            termEn="Waterfall Chart"
            explanationBn="মোট ডেলিভারড বিক্রি থেকে সাপ্লায়ার প্রদেয়, প্রোমো ভর্তুকি, অ্যাড স্পেন্ড ও অপারেশন খরচ ধাপে ধাপে বাদ হয়ে চূড়ান্ত নিট মুনাফা বা ক্ষতি কীভাবে তৈরি হচ্ছে তা দেখায়।"
            explanationEn="Visualizes step-by-step margin erosion from Delivered Sales through supplier payouts, promos, ad spend, and return losses down to Net Profit."
            impactBn="কোন খাতে সবচেয়ে বেশি মার্জিন কমে যাচ্ছে তা তাৎক্ষণিক ধরা যায়।"
            impactEn="Pinpoints the largest cost drivers eating into gross order revenue."
          />
        </div>
        <Badge status={waterfall.netProfitPoisha < 0 ? 'danger' : 'success'}>
          {waterfall.netProfitPoisha < 0
            ? t('নেট ক্ষতি', 'Net Loss')
            : t('নেট মুনাফা', 'Net Profit')}{' '}
          ({waterfall.netMarginPercent}%)
        </Badge>
      </div>

      {isEmpty ? (
        <div className="h-[240px] flex flex-col items-center justify-center border border-dashed border-border rounded-[var(--radius-md)] text-xs text-muted p-4 text-center">
          <p className="font-medium text-ink">
            {t('এখনো ডেলিভারিকৃত বিক্রয়ের ডেটা নেই।', 'No delivered sales data recorded yet.')}
          </p>
          <p className="mt-1">
            {t(
              'অর্ডার ডেলিভারি সম্পন্ন হলে ওয়াটারফল চার্ট স্বয়ংক্রিয়ভাবে প্রদর্শিত হবে।',
              'Waterfall steps populate automatically once orders are delivered.',
            )}
          </p>
        </div>
      ) : (
        <div className="h-[270px] w-full min-w-[240px]">
          <ResponsiveContainer width="100%" height="100%" minWidth={240} minHeight={220}>
            <BarChart
              data={chartData}
              margin={{ top: 12, right: 12, left: 4, bottom: 8 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: 'var(--color-muted)', fontSize: 11 }}
                tickLine={false}
                axisLine={{ stroke: 'var(--color-border)' }}
                interval={0}
              />
              <YAxis
                tick={{ fill: 'var(--color-muted)', fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                width={58}
                tickFormatter={(val: number) => `৳${val.toLocaleString('en-US')}`}
              />
              <ReferenceLine y={0} stroke="var(--color-border)" />
              <Tooltip
                cursor={{ fill: 'var(--color-surface)', opacity: 0.6 }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const datum = payload[0].payload as WaterfallChartDatum;
                  return (
                    <div className="p-2.5 rounded-[var(--radius-md)] border border-border bg-bg text-xs space-y-1">
                      <p className="font-bold text-ink">{datum.label}</p>
                      <p className="font-mono tabular-nums text-ink">
                        {t('ধাপের পরিবর্তন:', 'Step Delta:')}{' '}
                        <strong>
                          {datum.step.deltaPoisha > 0 && datum.step.kind !== 'inflow' ? '+' : ''}
                          {formatPoishaToBdt(datum.step.deltaPoisha, locale)}
                        </strong>
                      </p>
                      <p className="font-mono text-[11px] tabular-nums text-muted">
                        {t('চলমান ব্যালেন্স:', 'Running Balance:')}{' '}
                        {formatPoishaToBdt(datum.step.runningPoisha, locale)}
                      </p>
                    </div>
                  );
                }}
              />
              <Bar
                dataKey="range"
                radius={[4, 4, 4, 4]}
                isAnimationActive={!prefersReduced}
                animationDuration={650}
              >
                {chartData.map((entry) => {
                  const color =
                    entry.step.kind === 'inflow'
                      ? 'var(--color-ink)'
                      : entry.step.kind === 'deduction'
                        ? entry.step.key === 'ad_spend' || entry.step.key === 'ops_return_loss'
                          ? 'var(--color-danger)'
                          : 'var(--color-warning)'
                        : entry.step.kind === 'result_profit'
                          ? 'var(--color-success)'
                          : 'var(--color-danger)';
                  return <Cell key={entry.step.key} fill={color} />;
                })}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// 5. Expense Category Breakdown Chart (Expenses Tab)
// ---------------------------------------------------------------------------

const EXPENSE_LABELS: Record<string, { bn: string; en: string }> = {
  ad_spend: { bn: 'অ্যাড স্পেন্ড', en: 'Ad Spend' },
  packaging: { bn: 'প্যাকেজিং', en: 'Packaging' },
  courier_return_loss: { bn: 'রিটার্ন ক্ষতি', en: 'Return Loss' },
  damage_compensation: { bn: 'ড্যামেজ', en: 'Damage Loss' },
  office_ops: { bn: 'অফিস খরচ', en: 'Office Ops' },
};

export function ExpenseCategoryBreakdownChart({
  locale,
  categories,
  totalPoisha,
  recurringPoisha,
}: {
  locale: SupportedLocale;
  categories: ExpenseCategorySummary[];
  totalPoisha: Poisha;
  recurringPoisha: Poisha;
}) {
  const prefersReduced = useReducedMotion();
  const t = (bn: string, en: string) => (locale === 'bn' ? bn : en);

  const chartData = React.useMemo(
    () =>
      categories.map((cat) => ({
        name: EXPENSE_LABELS[cat.category]?.[locale] ?? cat.category,
        amountBdt: cat.totalPoisha / 100,
        totalPoisha: cat.totalPoisha,
        sharePercent: cat.sharePercent,
        entriesCount: cat.entriesCount,
      })),
    [categories, locale],
  );

  return (
    <Card surface="surface" padding="md" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
        <div className="flex items-center gap-1.5">
          <TrendingDown className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
          <h2 className="text-sm font-bold text-ink">
            {t('খরচের ক্যাটাগরি বিভাজন', 'Expense Category Breakdown')}
          </h2>
        </div>
        <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
          <span className="text-muted">
            {t('পুনরাবৃত্ত:', 'Recurring:')}{' '}
            <strong className="text-ink">{formatPoishaToBdt(recurringPoisha, locale)}</strong>
          </span>
          <span className="font-bold text-ink">
            {t('মোট:', 'Total:')} {formatPoishaToBdt(totalPoisha, locale)}
          </span>
        </div>
      </div>

      {totalPoisha === 0 ? (
        <p className="text-xs text-muted py-8 text-center border border-dashed border-border rounded-[var(--radius-md)]">
          {t('এখনো কোনো খরচ রেকর্ড যোগ করা হয়নি।', 'No expense entries logged yet.')}
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
          <div className="md:col-span-7 h-[220px] min-w-[220px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={220} minHeight={200}>
              <BarChart
                data={chartData}
                layout="vertical"
                margin={{ top: 4, right: 16, left: 6, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" horizontal={false} />
                <XAxis
                  type="number"
                  tick={{ fill: 'var(--color-muted)', fontSize: 11 }}
                  tickFormatter={(val: number) => `৳${val.toLocaleString('en-US')}`}
                  axisLine={{ stroke: 'var(--color-border)' }}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={95}
                  tick={{ fill: 'var(--color-ink)', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: 'var(--color-surface)', opacity: 0.6 }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const item = payload[0].payload as (typeof chartData)[number];
                    return (
                      <div className="p-2.5 rounded-[var(--radius-md)] border border-border bg-bg text-xs space-y-0.5">
                        <p className="font-bold text-ink">{item.name}</p>
                        <p className="font-mono tabular-nums text-ink">
                          {formatPoishaToBdt(item.totalPoisha, locale)} ({item.sharePercent}%)
                        </p>
                        <p className="text-[11px] text-muted">
                          {formatLocaleNumber(item.entriesCount, locale)} {t('এন্ট্রি', 'entries')}
                        </p>
                      </div>
                    );
                  }}
                />
                <Bar
                  dataKey="amountBdt"
                  radius={[0, 4, 4, 0]}
                  isAnimationActive={!prefersReduced}
                  animationDuration={600}
                >
                  {chartData.map((entry, idx) => (
                    <Cell
                      key={entry.name}
                      fill={
                        idx === 0
                          ? 'var(--color-danger)'
                          : idx === 1
                            ? 'var(--color-warning)'
                            : 'var(--color-ink)'
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="md:col-span-5 space-y-2 text-xs">
            {categories.map((cat) => (
              <div
                key={cat.category}
                className="p-2.5 rounded-[var(--radius-md)] border border-border bg-bg space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-ink">
                    {EXPENSE_LABELS[cat.category]?.[locale] ?? cat.category}
                  </span>
                  <span className="font-mono font-bold tabular-nums text-ink">
                    {formatPoishaToBdt(cat.totalPoisha, locale)}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-1.5 rounded-[var(--radius-sm)] bg-surface overflow-hidden">
                    <motion.div
                      className="h-full bg-ink"
                      initial={
                        prefersReduced ? { width: `${cat.sharePercent}%` } : { width: '0%' }
                      }
                      animate={{ width: `${cat.sharePercent}%` }}
                      transition={{ duration: 0.5 }}
                    />
                  </div>
                  <span className="font-mono text-[11px] text-muted tabular-nums w-12 text-right">
                    {cat.sharePercent}%
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// 6. 7-Day Escrow Maturity Pipeline (VAT & Escrow Tab)
// ---------------------------------------------------------------------------

export function EscrowMaturityPipelineCard({
  locale,
  accounting,
}: {
  locale: SupportedLocale;
  accounting: ExecutiveAccountingSummaryDTO;
}) {
  const prefersReduced = useReducedMotion();
  const t = (bn: string, en: string) => (locale === 'bn' ? bn : en);

  const stages = [
    {
      key: 'pending',
      label: t('পেন্ডিং এসক্রো', 'Pending Pre-Delivery'),
      sub: t('ডেলিভারির অপেক্ষায়', 'Confirmed / Shipped'),
      amountPoisha: accounting.totalVendorPendingLiabilityPoisha,
      toneClass: 'text-ink',
      barClass: 'bg-ink',
    },
    {
      key: 'locked',
      label: t('৭-দিন লকড হোল্ড', '7-Day Return Hold'),
      sub: t('রিটার্ন সুরক্ষা উইন্ডো', 'Post-delivery protection'),
      amountPoisha: accounting.totalVendorLockedLiabilityPoisha,
      toneClass: 'text-warning',
      barClass: 'bg-warning',
    },
    {
      key: 'available',
      label: t('উত্তোলনযোগ্য ব্যালেন্স', 'Withdrawable Available'),
      sub: t('পেআউট রিকোয়েস্টের জন্য প্রস্তুত', 'Matured & eligible'),
      amountPoisha: accounting.totalVendorAvailableLiabilityPoisha,
      toneClass: 'text-success',
      barClass: 'bg-success',
    },
    {
      key: 'payout_hold',
      label: t('পেআউট হোল্ড (প্রসেসিং)', 'Payout Hold (In Review)'),
      sub: t('রিকোয়েস্ট / অনুমোদিত, পরিশোধ বাকি', 'Requested / approved, awaiting payout'),
      amountPoisha: accounting.totalVendorPayoutHoldLiabilityPoisha ?? 0,
      toneClass: 'text-warning',
      barClass: 'bg-warning',
    },
    {
      key: 'disbursed',
      label: t('পরিশোধিত পেআউট', 'Disbursed Payouts'),
      sub: t('বিকাশ / ব্যাংক সেটেল্ড', 'Historical cleared'),
      amountPoisha: accounting.totalVendorPaidDisbursedPoisha,
      toneClass: 'text-info',
      barClass: 'bg-info',
    },
  ];

  const maxAmount = Math.max(1, ...stages.map((s) => s.amountPoisha));

  return (
    <Card surface="surface" padding="md" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
        <div className="flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
          <h2 className="text-sm font-bold text-ink">
            {t('৭-দিনের এসক্রো ম্যাচুরিটি পাইপলাইন', '7-Day Escrow Maturity & Settlement Pipeline')}
          </h2>
          <FunctionInfoBadge
            locale={locale}
            titleBn="৭-দিনের এসক্রো ম্যাচুরিটি"
            termEn="Escrow Maturity Flow"
            explanationBn="অর্ডার কনফার্ম হলে পেন্ডিং, ডেলিভারড হলে ৭ দিনের লকড হোল্ড, ম্যাচুরিটির পর উত্তোলনযোগ্য, রিকোয়েস্ট করলে পেআউট হোল্ড এবং শেষে পরিশোধিত ধাপে যায়।"
            explanationEn="Tracks consignor payables through 5 lifecycle stages: Pending -> 7-Day Locked Hold -> Withdrawable -> Payout Hold -> Disbursed."
            formula="Pending -> Locked (7d) -> Available -> Payout Hold -> Disbursed"
            impactBn="রিটার্ন ক্ষতি ও অপরিপক্ব পেআউট ঝুঁকি থেকে প্ল্যাটফর্মকে রক্ষা করে এবং রিকোয়েস্টকৃত ফান্ডের স্বচ্ছ হিসাব রাখে।"
            impactEn="Protects cashflow during the courier return window and keeps held payout liabilities visible."
          />
        </div>
        <span className="font-mono text-[11px] text-muted tabular-nums">
          {t('কুরিয়ার রিসিভেবল:', 'Courier Unsettled:')}{' '}
          <strong className="text-warning">
            {formatPoishaToBdt(accounting.totalCourierUnsettledReceivablePoisha, locale)}
          </strong>
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
        {stages.map((st, idx) => {
          const fillPct = Math.round((st.amountPoisha / maxAmount) * 100);
          return (
            <motion.div
              key={st.key}
              initial={prefersReduced ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, delay: idx * 0.05 }}
              className="p-3 rounded-[var(--radius-md)] border border-border bg-bg space-y-2"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-medium text-ink">{st.label}</span>
                <span className="font-mono text-[10px] text-muted">0{idx + 1}</span>
              </div>
              <p className={`text-base font-bold ${st.toneClass}`}>
                <AnimatedPoishaCounter valuePoisha={st.amountPoisha} locale={locale} />
              </p>
              <div className="h-1.5 w-full rounded-[var(--radius-sm)] bg-surface overflow-hidden">
                <motion.div
                  className={`h-full ${st.barClass}`}
                  initial={prefersReduced ? { width: `${fillPct}%` } : { width: '0%' }}
                  animate={{ width: `${fillPct}%` }}
                  transition={{ duration: 0.55, delay: idx * 0.05 }}
                />
              </div>
              <p className="text-[11px] text-muted">{st.sub}</p>
            </motion.div>
          );
        })}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// 7. Top Profitable vs Thin/Loss Product Margin Ranking (P&L Tab)
// ---------------------------------------------------------------------------

export function ProductMarginRankingCard({
  locale,
  topProfitable,
  thinOrLossRisk,
  averageMarginPercent,
}: {
  locale: SupportedLocale;
  topProfitable: ProductMarginRankingItem[];
  thinOrLossRisk: ProductMarginRankingItem[];
  averageMarginPercent: number;
}) {
  const prefersReduced = useReducedMotion();
  const [viewMode, setViewMode] = React.useState<'split' | 'profitable' | 'risk'>('split');
  const t = (bn: string, en: string) => (locale === 'bn' ? bn : en);

  const renderItem = (item: ProductMarginRankingItem, variant: 'profit' | 'risk') => {
    const barPct = Math.max(0, Math.min(100, Math.abs(item.marginPercent)));
    return (
      <div
        key={item.variantId}
        className="p-3 rounded-[var(--radius-md)] border border-border bg-bg space-y-2 text-xs"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-bold text-ink truncate">
              {item.productNameBn}{' '}
              <span className="font-normal text-muted">· {item.variantTitleBn}</span>
            </p>
            <p className="font-mono text-[11px] text-muted truncate">
              {item.publicSku} · {item.vendorNameBn}
            </p>
          </div>
          <span
            className={`font-mono font-bold tabular-nums shrink-0 ${
              item.platformMarginPoisha <= 0
                ? 'text-danger'
                : variant === 'risk'
                  ? 'text-warning'
                  : 'text-success'
            }`}
          >
            {item.marginPercent}%
          </span>
        </div>

        <div className="h-1.5 w-full rounded-[var(--radius-sm)] bg-surface overflow-hidden">
          <motion.div
            className={`h-full ${
              item.platformMarginPoisha <= 0
                ? 'bg-danger'
                : variant === 'risk'
                  ? 'bg-warning'
                  : 'bg-success'
            }`}
            initial={prefersReduced ? { width: `${barPct}%` } : { width: '0%' }}
            animate={{ width: `${barPct}%` }}
            transition={{ duration: 0.45 }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-muted">
          <span>
            {t('ইউনিট মার্জিন:', 'Unit Margin:')}{' '}
            <strong className="text-ink">
              {formatPoishaToBdt(item.platformMarginPoisha, locale)}
            </strong>
          </span>
          <span>
            {t('৩০ দিন বিক্রি:', '30d:')}{' '}
            {formatLocaleNumber(item.soldLast30Days, locale)} · {t('রিটার্ন:', 'Ret:')}{' '}
            <span className={item.returnRatePercent >= 15 ? 'text-danger font-bold' : ''}>
              {item.returnRatePercent}%
            </span>
          </span>
        </div>
      </div>
    );
  };

  return (
    <Card surface="surface" padding="md" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
        <div className="flex items-center gap-1.5">
          <TrendingUp className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
          <h2 className="text-sm font-bold text-ink">
            {t(
              'সর্বাধিক লাভজনক বনাম কম মার্জিন / ঝুঁকিপূর্ণ পণ্য',
              'Top Profitable vs Thin-Margin & High-Return SKUs',
            )}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[11px] text-muted tabular-nums">
            {t('গড় মার্জিন:', 'Avg Margin:')} <strong className="text-ink">{averageMarginPercent}%</strong>
          </span>
          <div className="flex items-center rounded-[var(--radius-sm)] border border-border bg-bg p-0.5 text-[11px]">
            {(
              [
                { id: 'split', bn: 'উভয়', en: 'Split' },
                { id: 'profitable', bn: 'শীর্ষ লাভ', en: 'Top Profit' },
                { id: 'risk', bn: 'সতর্কতা', en: 'At Risk' },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setViewMode(btn.id)}
                className={`min-h-[36px] px-2.5 rounded-[var(--radius-sm)] whitespace-nowrap shrink-0 cursor-pointer font-medium transition-colors ${
                  viewMode === btn.id ? 'bg-ink text-bg' : 'text-muted hover:text-ink'
                }`}
              >
                {locale === 'bn' ? btn.bn : btn.en}
              </button>
            ))}
          </div>
        </div>
      </div>

      {topProfitable.length === 0 && thinOrLossRisk.length === 0 ? (
        <p className="text-xs text-muted py-6 text-center border border-dashed border-border rounded-[var(--radius-md)]">
          {t('পণ্য ৩৬০ মার্জিন ডেটা পাওয়া যায়নি।', 'No SKU margin data available yet.')}
        </p>
      ) : (
        <div
          className={`grid grid-cols-1 gap-5 ${
            viewMode === 'split' ? 'lg:grid-cols-2' : ''
          }`}
        >
          {viewMode !== 'risk' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs font-semibold text-success">
                <span className="inline-flex items-center gap-1.5">
                  <ArrowDownRight className="w-3.5 h-3.5 rotate-[-90deg]" aria-hidden="true" />
                  {t('শীর্ষ লাভজনক SKU', 'Highest Profit Contribution')}
                </span>
                <span className="font-mono text-[11px] text-muted">
                  {formatLocaleNumber(topProfitable.length, locale)}
                </span>
              </div>
              <div className="space-y-2">
                {topProfitable.map((item) => renderItem(item, 'profit'))}
              </div>
            </div>
          )}

          {viewMode !== 'profitable' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs font-semibold text-warning">
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('পাতলা মার্জিন বা উচ্চ রিটার্ন ঝুঁকি', 'Thin Margin / High-Return Watch')}
                </span>
                <span className="font-mono text-[11px] text-muted">
                  {formatLocaleNumber(thinOrLossRisk.length, locale)}
                </span>
              </div>
              <div className="space-y-2">
                {thinOrLossRisk.map((item) => renderItem(item, 'risk'))}
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// 8. Interactive Promo Margin & Dynamic VAT Calculator Simulator (Promos Tab)
// ---------------------------------------------------------------------------

function safeSimPoisha(raw: string): Poisha {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  try {
    const parsed = parseTakaStringToPoisha(trimmed);
    return parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export function PromoVatSimulatorCard({
  locale,
  product360,
  isSuperAdmin,
  vatOnMarginBps = 500,
  onApplyToPromoForm,
}: {
  locale: SupportedLocale;
  product360: Product360VariantDTO[];
  isSuperAdmin: boolean;
  vatOnMarginBps?: number;
  onApplyToPromoForm?: (rule: {
    discountType: PromoRuleInput['discountType'];
    valueInput: string;
    minOrderTaka: string;
    maxCapTaka: string;
  }) => void;
}) {
  const t = (bn: string, en: string) => (locale === 'bn' ? bn : en);
  const safeVatBps =
    Number.isSafeInteger(vatOnMarginBps) && vatOnMarginBps >= 0 && vatOnMarginBps <= 2500
      ? vatOnMarginBps
      : 500;
  const vatPctEn = `${new Intl.NumberFormat('en-BD', { maximumFractionDigits: 2 }).format(safeVatBps / 100)}%`;
  const vatPctBn = `${new Intl.NumberFormat('bn-BD', { maximumFractionDigits: 2 }).format(safeVatBps / 100)}%`;

  const [selectedSkuId, setSelectedSkuId] = React.useState<string>(
    product360[0]?.variantId ?? 'custom',
  );
  const [subtotalBdt, setSubtotalBdt] = React.useState<string>(() => {
    const first = product360[0];
    return first ? String(first.salePricePoisha / 100) : '2000';
  });
  const [payableBdt, setPayableBdt] = React.useState<string>(() => {
    const first = product360[0];
    if (!first) return '1450';
    const payable = first.supplierPayablePoisha ?? first.supplierCostPoisha ?? 0;
    return String(payable / 100);
  });
  const [simType, setSimType] = React.useState<PromoRuleInput['discountType']>('fixed_poisha');
  const [simValue, setSimValue] = React.useState<string>('150');
  const [simMaxCap, setSimMaxCap] = React.useState<string>('');

  const handleSelectSku = (variantId: string) => {
    setSelectedSkuId(variantId);
    if (variantId === 'custom') return;
    const match = product360.find((p) => p.variantId === variantId);
    if (!match) return;
    setSubtotalBdt(String(match.salePricePoisha / 100));
    const payable = match.supplierPayablePoisha ?? match.supplierCostPoisha ?? 0;
    setPayableBdt(String(payable / 100));
  };

  const simResult = React.useMemo(() => {
    const subtotalPoisha = safeSimPoisha(subtotalBdt);
    const payablePoisha = safeSimPoisha(payableBdt);
    const rawValueUnits = safeSimPoisha(simValue);
    const capPoisha = safeSimPoisha(simMaxCap);

    return simulatePromoVatImpact({
      orderSubtotalPoisha: subtotalPoisha,
      supplierPayablePoisha: payablePoisha,
      discountType: simType,
      discountValue:
        simType === 'percentage_bp' ? Math.min(10000, rawValueUnits) : rawValueUnits,
      maxDiscountPoisha: capPoisha > 0 ? capPoisha : null,
      vatOnMarginBps: safeVatBps,
    });
  }, [subtotalBdt, payableBdt, simType, simValue, simMaxCap, safeVatBps]);

  const safetyTone =
    simResult.safetyStatus === 'safe'
      ? 'success'
      : simResult.safetyStatus === 'thin'
        ? 'warning'
        : 'danger';

  const safetyLabel =
    simResult.safetyStatus === 'safe'
      ? t('নিরাপদ মার্জিন (Safe)', 'Margin Safe')
      : simResult.safetyStatus === 'thin'
        ? t('সতর্কতা: পাতলা মার্জিন', 'Thin Headroom')
        : t('ক্ষতি ঝুঁকি (Erosion!)', 'Margin Erosion!');

  return (
    <Card surface="surface" padding="md" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
        <div className="flex items-center gap-1.5">
          <Calculator className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
          <h2 className="text-sm font-bold text-ink">
            {t(
              `প্রোমো মার্জিন ও ${vatPctBn} ভ্যাট ক্যালকুলেটর সিমুলেটর`,
              `Promo Margin & ${vatPctEn} VAT Impact Simulator`,
            )}
          </h2>
          <FunctionInfoBadge
            locale={locale}
            titleBn="প্রোমো মার্জিন সিমুলেটর"
            termEn="What-If Margin & VAT"
            explanationBn={`লাইভ প্রোমো কোড প্রকাশ করার আগে অর্ডার মূল্য ও ছাড়ের ফলে প্ল্যাটফর্ম মার্জিন, সাইট সেটিংসের ${vatPctBn} ভ্যাট এবং নিট লাভ কত থাকে তা পরীক্ষা করুন।`}
            explanationEn={`Simulates net platform margin, Site Settings ${vatPctEn} Margin VAT (${safeVatBps} bp), and final post-VAT retained profit before publishing a discount rule.`}
            formula={`VAT = ${vatPctEn} of max(0, Platform Margin - Discount)`}
            impactBn="ডিসকাউন্ট ভেন্ডর প্রদেয় কমাতে পারে না—তাই মার্জিনের চেয়ে বেশি ছাড় দিলে সরাসরি প্ল্যাটফর্মের লোকসান হবে।"
            impactEn="Alerts immediately if a discount exceeds available platform margin headroom."
          />
        </div>
        <Badge status={safetyTone}>{safetyLabel}</Badge>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Controls */}
        <div className="lg:col-span-6 space-y-3 text-xs">
          {product360.length > 0 && (
            <div>
              <label
                htmlFor="finance-sim-sku"
                className="block font-medium text-ink mb-1"
              >
                {t('SKU প্রিসেট নির্বাচন বা কাস্টম অর্ডার', 'Preset SKU or Custom Order')}
              </label>
              <select
                id="finance-sim-sku"
                value={selectedSkuId}
                onChange={(e) => handleSelectSku(e.target.value)}
                className="w-full min-h-[44px] px-2.5 rounded-[var(--radius-md)] border border-border bg-bg text-ink text-base md:text-xs"
              >
                <option value="custom">{t('কাস্টম হিসাব', 'Custom Entry')}</option>
                {product360.slice(0, 35).map((p) => (
                  <option key={p.variantId} value={p.variantId}>
                    {localizedField(p, 'productNameBn', locale)} · {p.publicSku} ({formatPoishaToBdt(p.salePricePoisha, locale)})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <Input
              label={t('অর্ডার সাবটোটাল (BDT)', 'Order Subtotal (BDT)')}
              type="number"
              min={10}
              step="0.01"
              value={subtotalBdt}
              onChange={(e) => {
                setSelectedSkuId('custom');
                setSubtotalBdt(e.target.value);
              }}
            />
            <Input
              label={t('সাপ্লায়ার প্রদেয় (BDT)', 'Supplier Payable (BDT)')}
              type="number"
              min={0}
              step="0.01"
              value={payableBdt}
              onChange={(e) => {
                setSelectedSkuId('custom');
                setPayableBdt(e.target.value);
              }}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label
                htmlFor="finance-sim-type"
                className="block font-medium text-ink mb-1"
              >
                {t('ছাড়ের ধরন', 'Discount Type')}
              </label>
              <select
                id="finance-sim-type"
                value={simType}
                onChange={(e) =>
                  setSimType(e.target.value as PromoRuleInput['discountType'])
                }
                className="w-full min-h-[44px] px-2.5 rounded-[var(--radius-md)] border border-border bg-bg text-ink text-base md:text-xs"
              >
                <option value="fixed_poisha">{t('নির্দিষ্ট টাকা (BDT)', 'Fixed BDT')}</option>
                <option value="percentage_bp">{t('শতকরা (%)', 'Percent (%)')}</option>
              </select>
            </div>

            <Input
              label={simType === 'percentage_bp' ? t('ছাড় (%)', 'Percent (%)') : t('ছাড় (BDT)', 'Amount (BDT)')}
              type="number"
              min={0}
              max={simType === 'percentage_bp' ? 100 : undefined}
              step="0.01"
              value={simValue}
              onChange={(e) => setSimValue(e.target.value)}
            />

            <Input
              label={t('সর্বোচ্চ ক্যাপ (BDT)', 'Max Cap (BDT)')}
              type="number"
              min={0}
              step="0.01"
              placeholder={t('সীমাহীন', 'No cap')}
              value={simMaxCap}
              onChange={(e) => setSimMaxCap(e.target.value)}
            />
          </div>

          {isSuperAdmin && onApplyToPromoForm && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                onApplyToPromoForm({
                  discountType: simType,
                  valueInput: simValue || '100',
                  minOrderTaka: subtotalBdt || '1000',
                  maxCapTaka: simMaxCap,
                })
              }
            >
              {t('এই হিসাব প্রোমো ফর্মে লোড করুন', 'Load Values into Promo Form')}
            </Button>
          )}
        </div>

        {/* Live Output Gauge & Exact Breakdown */}
        <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-12 gap-3 items-stretch">
          <div className="sm:col-span-5 flex flex-col justify-between gap-2">
            <FinanceRadialGauge
              label={t('মার্জিন ধরে রাখার হার', 'Margin Retained')}
              valuePercent={Math.max(0, simResult.marginRetainedPercent)}
              displayText={`${simResult.marginRetainedPercent}%`}
              subtitle={t(
                `সর্বোচ্চ নিরাপদ ছাড়: ${formatPoishaToBdt(simResult.maxSafeDiscountPoisha, locale)}`,
                `Max safe ceiling: ${formatPoishaToBdt(simResult.maxSafeDiscountPoisha, locale)}`,
              )}
              tone={safetyTone}
            />
          </div>

          <div className="sm:col-span-7 p-3 rounded-[var(--radius-md)] border border-border bg-bg space-y-2 text-xs font-mono">
            <div className="flex justify-between gap-2">
              <span className="font-sans text-muted">{t('গ্রস প্ল্যাটফর্ম মার্জিন:', 'Gross Margin:')}</span>
              <span className="font-semibold text-ink tabular-nums">
                {formatPoishaToBdt(simResult.grossPlatformMarginPoisha, locale)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="font-sans text-muted">{t('(-) প্রোমো ভর্তুকি:', '(-) Promo Subsidy:')}</span>
              <span className="text-danger tabular-nums">
                -{formatPoishaToBdt(simResult.appliedDiscountPoisha, locale)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="font-sans text-muted">{t('ভ্যাট-পূর্ব নিট মার্জিন:', 'Net Margin (Pre-VAT):')}</span>
              <span
                className={`font-semibold tabular-nums ${
                  simResult.netMarginBeforeVatPoisha < 0 ? 'text-danger' : 'text-ink'
                }`}
              >
                {formatPoishaToBdt(simResult.netMarginBeforeVatPoisha, locale)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="font-sans text-muted">{t(`(-) মার্জিনে ${vatPctBn} ভ্যাট:`, `(-) ${vatPctEn} Margin VAT:`)}</span>
              <span className="text-warning tabular-nums">
                -{formatPoishaToBdt(simResult.vatOnMarginPoisha, locale)}
              </span>
            </div>
            <div className="pt-2 border-t border-border flex justify-between gap-2 text-sm font-bold">
              <span className="font-sans text-ink">{t('নিট রিটেইনড লাভ:', 'Retained Profit:')}</span>
              <span
                className={`tabular-nums ${
                  simResult.retainedPlatformProfitPoisha <= 0 ? 'text-danger' : 'text-success'
                }`}
              >
                {formatPoishaToBdt(simResult.retainedPlatformProfitPoisha, locale)}
              </span>
            </div>
            <div className="pt-1 flex items-center gap-1.5 text-[11px] font-sans text-muted">
              {simResult.safetyStatus === 'safe' ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0" aria-hidden="true" />
              ) : (
                <AlertTriangle className={`w-3.5 h-3.5 shrink-0 ${simResult.safetyStatus === 'erosion' ? 'text-danger' : 'text-warning'}`} aria-hidden="true" />
              )}
              <span>
                {t(
                  `গ্রাহক পেমেন্ট: ${formatPoishaToBdt(simResult.customerPayablePoisha, locale)}`,
                  `Customer pays: ${formatPoishaToBdt(simResult.customerPayablePoisha, locale)}`,
                )}
              </span>
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}
