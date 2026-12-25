'use client';

import * as React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  FileSpreadsheet,
  MapPin,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  Truck,
} from 'lucide-react';
import type {
  CourierClaimRecord,
  CourierRemittanceLedgerRecord,
  ManualCourierAccountsSummary,
  ManualCourierParcelRecord,
} from '@/lib/admin/phase4b-service';
import type { CourierProviderPublicDTO } from '@/types/domain';
import { formatPoishaToBdt } from '@/lib/money';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { Button, InfoTooltip } from '@/components/ui/primitives';
import type { CourierOrder } from './courier-receivables';

export interface CourierOverviewDashboardProps {
  locale: 'bn' | 'en';
  orders: CourierOrder[];
  manualCourierParcels: ManualCourierParcelRecord[];
  remittanceLedger: CourierRemittanceLedgerRecord[];
  courierClaims: CourierClaimRecord[];
  courierAccountsSummary: ManualCourierAccountsSummary | null;
  hubProviders: CourierProviderPublicDTO[];
  syncingAll: boolean;
  onSyncAllOrders: () => Promise<void>;
  onOpenCourierProfile: (slug: string, initialDetailTab?: 'parcels' | 'remittances' | 'claims' | 'settings') => void;
  onJumpToTab: (tab: 'profiles' | 'bulk_export' | 'district_rates') => void;
}

interface AgingBucket {
  key: '0_3' | '4_7' | '8_14' | '15_plus';
  labelBn: string;
  labelEn: string;
  count: number;
  amountPoisha: number;
  toneClass: string;
  barClass: string;
}

function providerDisplayName(slug: string, hubProviders: CourierProviderPublicDTO[], bn: boolean): string {
  const hub = hubProviders.find((p) => p.slug === slug);
  if (hub) return bn ? hub.nameBn : hub.name;
  if (slug === 'steadfast') return 'Steadfast Courier';
  if (slug === 'pathao') return 'Pathao Courier';
  if (slug === 'bd_post') return bn ? 'বাংলাদেশ ডাক বিভাগ' : 'Bangladesh Post';
  if (slug === 'redx') return 'RedX Courier';
  if (slug === 'carrybee') return 'CarryBee Courier';
  if (slug === 'paperfly') return 'Paperfly Courier';
  if (slug === 'ecourier') return 'eCourier';
  if (slug === 'manual' || slug === 'unassigned') {
    return bn ? 'ম্যানুয়াল / নিজস্ব রাইডার' : 'Manual / Own Rider';
  }
  return slug;
}

export function CourierOverviewDashboard({
  locale,
  orders,
  manualCourierParcels,
  remittanceLedger,
  courierClaims,
  courierAccountsSummary,
  hubProviders,
  syncingAll,
  onSyncAllOrders,
  onOpenCourierProfile,
  onJumpToTab,
}: CourierOverviewDashboardProps) {
  const bn = locale === 'bn';
  const t = React.useCallback((bnText: string, enText: string) => (bn ? bnText : enText), [bn]);

  const totals = courierAccountsSummary?.totals ?? {
    totalParcelsSent: manualCourierParcels.length,
    inTransitCodPoisha: 0,
    deliveredCollectableCodPoisha: 0,
    totalCourierFeesPoisha: 0,
    totalAdjustmentsPoisha: 0,
    totalReceivedPoisha: 0,
    netReceivablePoisha: 0,
    overpaymentCreditPoisha: 0,
  };

  // Compute COD Aging Buckets from delivered-but-unsettled parcels & unremitted delivered orders
  const agingAnalysis = React.useMemo(() => {
    const nowMs = Date.now();
    const buckets: AgingBucket[] = [
      { key: '0_3', labelBn: '০–৩ দিন (স্বাভাবিক)', labelEn: '0–3 days (Normal)', count: 0, amountPoisha: 0, toneClass: 'text-ink', barClass: 'bg-ink/70' },
      { key: '4_7', labelBn: '৪–৭ দিন (নজরদারি)', labelEn: '4–7 days (Watch)', count: 0, amountPoisha: 0, toneClass: 'text-warning', barClass: 'bg-warning' },
      { key: '8_14', labelBn: '৮–১৪ দিন (বিলম্বিত)', labelEn: '8–14 days (Delayed)', count: 0, amountPoisha: 0, toneClass: 'text-warning', barClass: 'bg-warning' },
      { key: '15_plus', labelBn: '১৫+ দিন (অতি-বিলম্বিত)', labelEn: '15+ days (Overdue)', count: 0, amountPoisha: 0, toneClass: 'text-danger', barClass: 'bg-danger' },
    ];

    const addItem = (iso: string | null | undefined, codPoisha: number) => {
      if (codPoisha <= 0) return;
      const ts = iso ? Date.parse(iso) : NaN;
      const ageDays = Number.isFinite(ts) ? Math.max(0, Math.floor((nowMs - ts) / 86_400_000)) : 0;
      const idx = ageDays <= 3 ? 0 : ageDays <= 7 ? 1 : ageDays <= 14 ? 2 : 3;
      buckets[idx].count += 1;
      buckets[idx].amountPoisha += codPoisha;
    };

    const sumMatchingRemittances = (parcelId: string | null, orderKey: string) => {
      let received = 0;
      let fee = 0;
      let adj = 0;
      let hasRemit = false;
      for (const r of remittanceLedger) {
        const matchParcel = Boolean(parcelId && r.parcelId === parcelId);
        const matchOrder = Boolean(
          orderKey &&
            orderKey !== 'STANDALONE' &&
            r.orderNo?.trim().toUpperCase() === orderKey
        );
        if (!matchParcel && !matchOrder) continue;
        hasRemit = true;
        received += r.remittedAmountPoisha;
        fee += r.courierFeeDeductedPoisha;
        adj += r.adjustmentPoisha ?? 0;
      }
      return { received, fee, adj, hasRemit };
    };

    const parcelOrderSet = new Set<string>();
    for (const p of manualCourierParcels) {
      const orderKey = p.orderNo?.trim().toUpperCase() || '';
      if (orderKey) parcelOrderSet.add(orderKey);
      if (p.status === 'delivered') {
        const remit = sumMatchingRemittances(p.parcelId, orderKey);
        const deductedFee = remit.hasRemit ? remit.fee : p.courierChargePoisha;
        const remaining = Math.max(
          0,
          p.collectableCodPoisha - deductedFee - remit.adj - remit.received
        );
        addItem(p.deliveredAt ?? p.dispatchedAt ?? p.createdAt, remaining);
      }
    }

    for (const o of orders) {
      const orderKey = o.orderNo?.trim().toUpperCase() || '';
      if (orderKey && parcelOrderSet.has(orderKey)) continue;
      if (o.status === 'delivered' && o.paymentStatus !== 'remitted' && (o.codCollectablePoisha ?? 0) > 0) {
        const remit = sumMatchingRemittances(null, orderKey);
        const remaining = Math.max(
          0,
          (o.codCollectablePoisha ?? 0) - remit.fee - remit.adj - remit.received
        );
        addItem(o.deliveredAt ?? o.createdAt, remaining);
      }
    }

    const totalAgingPoisha = buckets.reduce((s, b) => s + b.amountPoisha, 0);
    const overdueCount = buckets[2].count + buckets[3].count;
    const overduePoisha = buckets[2].amountPoisha + buckets[3].amountPoisha;
    return { buckets, totalAgingPoisha, overdueCount, overduePoisha };
  }, [manualCourierParcels, orders, remittanceLedger]);

  // Delivery pipeline stats across all providers
  const pipelineStats = React.useMemo(() => {
    const providers = courierAccountsSummary?.providers ?? [];
    const inTransit = providers.reduce((s, p) => s + p.inTransitParcels, 0);
    const delivered = providers.reduce((s, p) => s + p.deliveredParcels, 0);
    const settled = providers.reduce((s, p) => s + p.settledParcels, 0);
    const returned = providers.reduce((s, p) => s + p.returnedParcels, 0);
    const completed = delivered + returned;
    const deliveryRate = completed > 0 ? Math.round((delivered / completed) * 100) : 0;
    const returnRate = completed > 0 ? Math.round((returned / completed) * 100) : 0;
    return { inTransit, delivered, settled, returned, deliveryRate, returnRate };
  }, [courierAccountsSummary]);

  // Exceptions / action-needed queue
  const shortPaidRemittances = React.useMemo(
    () => remittanceLedger.filter((r) => r.shortPaymentPoisha > 0),
    [remittanceLedger]
  );
  const totalShortfallPoisha = React.useMemo(
    () => shortPaidRemittances.reduce((s, r) => s + r.shortPaymentPoisha, 0),
    [shortPaidRemittances]
  );
  const openClaims = React.useMemo(
    () => courierClaims.filter((c) => c.status === 'open' || c.status === 'under_review'),
    [courierClaims]
  );
  const totalOpenClaimsPoisha = React.useMemo(
    () => openClaims.reduce((s, c) => s + c.claimAmountPoisha, 0),
    [openClaims]
  );
  const apiAttentionProviders = React.useMemo(
    () =>
      hubProviders.filter(
        (p) =>
          p.mode === 'api' &&
          p.isActive &&
          (!p.hasCredentials || p.settings.lastConnectionStatus === 'error')
      ),
    [hubProviders]
  );

  // Unified ranked courier rows (Hub + Financial Summary)
  const rankedCouriers = React.useMemo(() => {
    const accountMap = new Map(
      (courierAccountsSummary?.providers ?? []).map((p) => [p.provider as string, p])
    );
    const seen = new Set<string>();
    const rows: Array<{
      slug: string;
      name: string;
      mode: 'api' | 'manual';
      isActive: boolean;
      isDefault: boolean;
      hasCredentials: boolean;
      connectionStatus: 'ok' | 'error' | null | undefined;
      totalParcels: number;
      inTransitParcels: number;
      deliveredParcels: number;
      returnedParcels: number;
      deliveredCodPoisha: number;
      receivedPoisha: number;
      netReceivablePoisha: number;
      overpaymentCreditPoisha: number;
      openClaimsPoisha: number;
    }> = [];

    for (const hub of hubProviders) {
      seen.add(hub.slug);
      const acct = accountMap.get(hub.slug);
      rows.push({
        slug: hub.slug,
        name: bn ? hub.nameBn : hub.name,
        mode: hub.mode,
        isActive: hub.isActive,
        isDefault: hub.isDefault,
        hasCredentials: hub.hasCredentials,
        connectionStatus: hub.settings.lastConnectionStatus,
        totalParcels: acct?.totalParcelsSent ?? 0,
        inTransitParcels: acct?.inTransitParcels ?? 0,
        deliveredParcels: acct?.deliveredParcels ?? 0,
        returnedParcels: acct?.returnedParcels ?? 0,
        deliveredCodPoisha: acct?.deliveredCollectableCodPoisha ?? 0,
        receivedPoisha: acct?.totalReceivedPoisha ?? 0,
        netReceivablePoisha: acct?.netReceivablePoisha ?? 0,
        overpaymentCreditPoisha: acct?.overpaymentCreditPoisha ?? 0,
        openClaimsPoisha: acct?.openClaimsPoisha ?? 0,
      });
    }

    for (const acct of courierAccountsSummary?.providers ?? []) {
      if (seen.has(acct.provider)) continue;
      rows.push({
        slug: acct.provider,
        name: providerDisplayName(acct.provider, hubProviders, bn),
        mode: 'manual',
        isActive: acct.provider !== 'redx',
        isDefault: false,
        hasCredentials: false,
        connectionStatus: null,
        totalParcels: acct.totalParcelsSent,
        inTransitParcels: acct.inTransitParcels,
        deliveredParcels: acct.deliveredParcels,
        returnedParcels: acct.returnedParcels,
        deliveredCodPoisha: acct.deliveredCollectableCodPoisha,
        receivedPoisha: acct.totalReceivedPoisha,
        netReceivablePoisha: acct.netReceivablePoisha,
        overpaymentCreditPoisha: acct.overpaymentCreditPoisha ?? 0,
        openClaimsPoisha: acct.openClaimsPoisha,
      });
    }

    return rows
      .filter(
        (r) =>
          r.isActive ||
          r.totalParcels > 0 ||
          r.netReceivablePoisha > 0 ||
          r.overpaymentCreditPoisha > 0 ||
          r.openClaimsPoisha > 0
      )
      .sort((a, b) => b.netReceivablePoisha - a.netReceivablePoisha || b.overpaymentCreditPoisha - a.overpaymentCreditPoisha || b.totalParcels - a.totalParcels);
  }, [hubProviders, courierAccountsSummary, bn]);

  const overpaidRows = React.useMemo(
    () => rankedCouriers.filter((r) => r.overpaymentCreditPoisha > 0),
    [rankedCouriers]
  );
  const totalOverpaymentCreditPoisha =
    totals.overpaymentCreditPoisha ??
    overpaidRows.reduce((s, r) => s + r.overpaymentCreditPoisha, 0);

  const activeApiCount = hubProviders.filter((p) => p.mode === 'api' && p.isActive).length;
  const activeManualCount = hubProviders.filter((p) => p.mode === 'manual' && p.isActive).length;
  const hasAlerts =
    shortPaidRemittances.length > 0 ||
    openClaims.length > 0 ||
    overpaidRows.length > 0 ||
    apiAttentionProviders.length > 0 ||
    agingAnalysis.overdueCount > 0;

  return (
    <div className="space-y-6">
      {/* Top Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-ink">
            {t('কুরিয়ার ফিন্যান্স ও অপারেশনস ওভারভিউ', 'Courier Finance & Operations Overview')}
          </h2>
          <p className="text-xs text-muted mt-0.5">
            {t(
              `সক্রিয় API কুরিয়ার: ${formatLocaleNumber(activeApiCount, locale)} · ম্যানুয়াল/ব্রাঞ্চ: ${formatLocaleNumber(activeManualCount, locale)} · মোট পার্সেল: ${formatLocaleNumber(totals.totalParcelsSent, locale)}`,
              `Active API Couriers: ${activeApiCount} · Manual/Branch: ${activeManualCount} · Total Parcels: ${totals.totalParcelsSent}`
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={syncingAll}
            onClick={() => void onSyncAllOrders()}
            className="min-h-[44px] sm:min-h-[36px] whitespace-nowrap shrink-0"
            leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${syncingAll ? 'animate-spin' : ''}`} aria-hidden="true" />}
          >
            {syncingAll ? t('সিঙ্ক হচ্ছে…', 'Syncing…') : t('API অর্ডার সিঙ্ক', 'Sync API Orders')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onJumpToTab('bulk_export')}
            className="min-h-[44px] sm:min-h-[36px] whitespace-nowrap shrink-0"
            leftIcon={<FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />}
          >
            {t('বাল্ক এক্সপোর্ট', 'Bulk Export')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onJumpToTab('district_rates')}
            className="min-h-[44px] sm:min-h-[36px] whitespace-nowrap shrink-0"
            leftIcon={<MapPin className="w-3.5 h-3.5" aria-hidden="true" />}
          >
            {t('৬৪ জেলা রেট', 'District Rates')}
          </Button>
        </div>
      </div>

      {/* Primary 4 Financial KPI Cells (Flat Single-Elevation Bordered Grid) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-border rounded-[var(--radius-md)] bg-surface divide-y sm:divide-y-0 sm:divide-x divide-border overflow-hidden">
        <div className="p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted">
            <span className="font-medium flex items-center gap-1">
              {t('ইন-ট্রানজিট COD', 'In-Transit COD')}
              <InfoTooltip
                titleBn="পথে থাকা পার্সেলের COD"
                termEn="In-Transit Collectable COD"
                explanationBn="যেসব পার্সেল পাঠানো হয়েছে কিন্তু এখনো ডেলিভারি হয়নি সেগুলোর সংগ্রহযোগ্য COD।"
                explanationEn="Collectable COD across dispatched and in-transit parcels awaiting delivery."
                locale={locale}
              />
            </span>
            <Truck className="w-4 h-4 text-muted" aria-hidden="true" />
          </div>
          <p className="font-mono tabular-nums text-2xl font-bold text-ink tracking-tight">
            {formatPoishaToBdt(totals.inTransitCodPoisha, locale)}
          </p>
          <p className="text-[11px] text-muted tabular-nums">
            {formatLocaleNumber(pipelineStats.inTransit, locale)}{' '}
            {t('টি পার্সেল পথে আছে', 'parcels in transit')}
          </p>
        </div>

        <div className="p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted">
            <span className="font-medium">{t('ডেলিভারড COD (আদায়যোগ্য)', 'Delivered Collectable COD')}</span>
            <TrendingUp className="w-4 h-4 text-muted" aria-hidden="true" />
          </div>
          <p className="font-mono tabular-nums text-2xl font-bold text-ink tracking-tight">
            {formatPoishaToBdt(totals.deliveredCollectableCodPoisha, locale)}
          </p>
          <p className="text-[11px] text-muted tabular-nums">
            {t('চার্জ ও সমন্বয়:', 'Fees & Adj:')}{' '}
            <span className="font-mono text-danger font-medium">
              -{formatPoishaToBdt(totals.totalCourierFeesPoisha + totals.totalAdjustmentsPoisha, locale)}
            </span>
          </p>
        </div>

        <div className="p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted">
            <span className="font-medium">{t('কুরিয়ার থেকে প্রাপ্ত', 'Received from Couriers')}</span>
            <span className="text-[11px] font-mono text-success font-semibold">
              {formatLocaleNumber(remittanceLedger.length, locale)} {t('জমা', 'receipts')}
            </span>
          </div>
          <p className="font-mono tabular-nums text-2xl font-bold text-success tracking-tight">
            {formatPoishaToBdt(totals.totalReceivedPoisha, locale)}
          </p>
          <p className="text-[11px] text-muted tabular-nums">
            {formatLocaleNumber(pipelineStats.settled, locale)} {t('টি পার্সেল নিষ্পন্ন', 'parcels fully settled')}
          </p>
        </div>

        <div className="p-4 space-y-1.5 bg-bg/50">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-ink flex items-center gap-1">
              {t('কুরিয়ারের কাছে পাওনা বাকি', 'Net Receivable Owed')}
              <InfoTooltip termKey="cod_receivable" locale={locale} />
            </span>
            <Clock className="w-4 h-4 text-warning" aria-hidden="true" />
          </div>
          <p
            className={`font-mono tabular-nums text-2xl font-bold tracking-tight ${
              totals.netReceivablePoisha > 0 ? 'text-warning' : 'text-success'
            }`}
          >
            {formatPoishaToBdt(totals.netReceivablePoisha, locale)}
          </p>
          <p className="text-[11px] text-muted tabular-nums space-y-0.5">
            {totalOverpaymentCreditPoisha > 0 && (
              <span className="block text-ink font-medium">
                {t('বাড়তি প্রাপ্ত (ক্রেডিট):', 'Overpayment credit:')}{' '}
                {formatPoishaToBdt(totalOverpaymentCreditPoisha, locale)}
              </span>
            )}
            {agingAnalysis.overdueCount > 0 ? (
              <span className="text-danger font-medium">
                {formatLocaleNumber(agingAnalysis.overdueCount, locale)}{' '}
                {t('টি পার্সেল ৮+ দিন ধরে বকেয়া', 'parcels overdue 8+ days')}
              </span>
            ) : (
              <span>{t('কোনো অতি-বিলম্বিত বকেয়া নেই', 'No overdue aging buckets')}</span>
            )}
          </p>
        </div>
      </div>

      {/* Main 2-Column Visual Grid: Aging & Pipeline + Courier Balances */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Aging Breakdown + Delivery Health (5 cols) */}
        <div className="lg:col-span-5 border border-border rounded-[var(--radius-md)] bg-surface p-5 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-ink">
                  {t('বকেয়া COD এজিং বিশ্লেষণ', 'Unsettled COD Aging')}
                </h3>
                <p className="text-[11px] text-muted mt-0.5">
                  {t(
                    'ডেলিভারি হওয়ার পর কতদিন ধরে কুরিয়ারে টাকা আটকে আছে',
                    'Time elapsed since delivery for unsettled COD parcels'
                  )}
                </p>
              </div>
              <span className="font-mono tabular-nums text-xs font-semibold text-ink">
                {formatPoishaToBdt(agingAnalysis.totalAgingPoisha, locale)}
              </span>
            </div>

            <div className="space-y-3">
              {agingAnalysis.buckets.map((bucket) => {
                const pct =
                  agingAnalysis.totalAgingPoisha > 0
                    ? Math.max(
                        bucket.amountPoisha > 0 ? 4 : 0,
                        Math.round((bucket.amountPoisha / agingAnalysis.totalAgingPoisha) * 100)
                      )
                    : 0;
                return (
                  <div key={bucket.key} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className={`font-medium ${bucket.toneClass}`}>
                        {bn ? bucket.labelBn : bucket.labelEn}
                      </span>
                      <span className="font-mono tabular-nums text-ink">
                        {formatPoishaToBdt(bucket.amountPoisha, locale)}
                        <span className="text-muted ml-1.5">
                          ({formatLocaleNumber(bucket.count, locale)})
                        </span>
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-bg overflow-hidden border border-border/50">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${bucket.barClass}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Delivery Pipeline Strip */}
          <div className="border-t border-border pt-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-ink">
                {t('ডেলিভারি ও রিটার্ন হার', 'Delivery & Return Ratio')}
              </span>
              <span className="font-mono tabular-nums text-muted">
                {t('সাফল্য', 'Delivered')}: <strong className="text-success">{pipelineStats.deliveryRate}%</strong>
                {' · '}
                {t('রিটার্ন', 'RTO')}: <strong className="text-danger">{pipelineStats.returnRate}%</strong>
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2 text-center pt-1">
              <div className="border border-border rounded-[var(--radius-sm)] bg-bg py-2 px-1">
                <div className="font-mono tabular-nums text-sm font-bold text-ink">
                  {formatLocaleNumber(pipelineStats.inTransit, locale)}
                </div>
                <div className="text-[10px] text-muted">{t('পথে', 'Transit')}</div>
              </div>
              <div className="border border-border rounded-[var(--radius-sm)] bg-bg py-2 px-1">
                <div className="font-mono tabular-nums text-sm font-bold text-ink">
                  {formatLocaleNumber(pipelineStats.delivered, locale)}
                </div>
                <div className="text-[10px] text-muted">{t('ডেলিভারড', 'Delivered')}</div>
              </div>
              <div className="border border-border rounded-[var(--radius-sm)] bg-bg py-2 px-1">
                <div className="font-mono tabular-nums text-sm font-bold text-success">
                  {formatLocaleNumber(pipelineStats.settled, locale)}
                </div>
                <div className="text-[10px] text-muted">{t('নিষ্পন্ন', 'Settled')}</div>
              </div>
              <div className="border border-border rounded-[var(--radius-sm)] bg-bg py-2 px-1">
                <div className="font-mono tabular-nums text-sm font-bold text-danger">
                  {formatLocaleNumber(pipelineStats.returned, locale)}
                </div>
                <div className="text-[10px] text-muted">{t('রিটার্ন', 'Returned')}</div>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Courier Balance & Health Leaderboard (7 cols) */}
        <div className="lg:col-span-7 border border-border rounded-[var(--radius-md)] bg-surface overflow-hidden flex flex-col">
          <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-border">
            <div>
              <h3 className="text-sm font-bold text-ink">
                {t('কুরিয়ার-ভিত্তিক ব্যালেন্স ও অবস্থা', 'Courier Balances & Health')}
              </h3>
              <p className="text-[11px] text-muted mt-0.5">
                {t(
                  'যেকোনো কুরিয়ারে ক্লিক করলে সরাসরি তার প্রোফাইল ও ডিসপ্যাচ রেজিস্টার খুলবে',
                  'Click any courier row to open its dedicated profile and parcel register'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onJumpToTab('profiles')}
              className="text-xs font-semibold text-ink hover:underline inline-flex items-center gap-1 min-h-[36px] px-2 cursor-pointer"
            >
              <span>{t('সব প্রোফাইল', 'All Profiles')}</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-border bg-bg/60 text-[11px] text-muted font-semibold">
                  <th className="py-2.5 px-4">{t('কুরিয়ার', 'Courier')}</th>
                  <th className="py-2.5 px-3 text-right">{t('পার্সেল', 'Parcels')}</th>
                  <th className="py-2.5 px-3 text-right">{t('ডেলিভারড COD', 'Delivered COD')}</th>
                  <th className="py-2.5 px-3 text-right">{t('প্রাপ্ত', 'Received')}</th>
                  <th className="py-2.5 px-4 text-right">{t('পাওনা বাকি', 'Net Owed')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rankedCouriers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 px-4 text-center text-muted">
                      {t('কোনো কুরিয়ার রেকর্ড পাওয়া যায়নি।', 'No courier activity yet.')}
                    </td>
                  </tr>
                ) : (
                  rankedCouriers.map((row) => (
                    <tr
                      key={row.slug}
                      onClick={() => onOpenCourierProfile(row.slug, 'parcels')}
                      className="hover:bg-bg/70 transition-colors cursor-pointer group"
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              !row.isActive
                                ? 'bg-muted/40'
                                : row.mode === 'api' && row.connectionStatus === 'error'
                                ? 'bg-danger'
                                : 'bg-success'
                            }`}
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-ink group-hover:underline truncate">
                              {row.name}
                            </div>
                            <div className="text-[11px] text-muted">
                              {row.mode === 'api' ? 'API' : t('ম্যানুয়াল', 'Manual')}
                              {row.isDefault ? ` · ${t('ডিফল্ট', 'Default')}` : ''}
                              {row.openClaimsPoisha > 0
                                ? ` · ${t('ক্লেইম:', 'Claim:')} ${formatPoishaToBdt(row.openClaimsPoisha, locale)}`
                                : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-ink">
                        {formatLocaleNumber(row.totalParcels, locale)}
                        {row.inTransitParcels > 0 && (
                          <span className="block text-[10px] text-muted">
                            {formatLocaleNumber(row.inTransitParcels, locale)} {t('পথে', 'transit')}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-ink">
                        {formatPoishaToBdt(row.deliveredCodPoisha, locale)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-success">
                        {formatPoishaToBdt(row.receivedPoisha, locale)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        <span
                          className={`font-bold ${
                            row.netReceivablePoisha > 0 ? 'text-warning' : 'text-success'
                          }`}
                        >
                          {formatPoishaToBdt(row.netReceivablePoisha, locale)}
                        </span>
                        {row.overpaymentCreditPoisha > 0 && (
                          <span className="block text-[10px] font-medium text-ink">
                            {t('ক্রেডিট:', 'Credit:')}{' '}
                            {formatPoishaToBdt(row.overpaymentCreditPoisha, locale)}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Action Required Exceptions Strip (Only rendered when real exceptions exist) */}
      {hasAlerts && (
        <div className="border border-border rounded-[var(--radius-md)] bg-surface p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-ink">
            <ShieldAlert className="w-4 h-4 text-warning shrink-0" aria-hidden="true" />
            <span>{t('জরুরি নজরদারি ও সমাধান প্রয়োজন', 'Attention Required')}</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            {shortPaidRemittances.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onOpenCourierProfile(shortPaidRemittances[0].courierProvider, 'remittances')
                }
                className="text-left p-3 border border-border rounded-[var(--radius-sm)] bg-bg hover:border-ink transition-colors cursor-pointer space-y-1"
              >
                <div className="font-semibold text-danger flex items-center justify-between gap-2">
                  <span>{t('শর্ট-পেমেন্ট ঘাটতি', 'Short-Payment Discrepancies')}</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                </div>
                <p className="font-mono tabular-nums text-sm font-bold text-ink">
                  {formatPoishaToBdt(totalShortfallPoisha, locale)}
                </p>
                <p className="text-[11px] text-muted">
                  {formatLocaleNumber(shortPaidRemittances.length, locale)}{' '}
                  {t('টি রেমিট্যান্সে টাকা কম জমা হয়েছে', 'remittances received less than expected')}
                </p>
              </button>
            )}

            {openClaims.length > 0 && (
              <button
                type="button"
                onClick={() => onOpenCourierProfile(openClaims[0].courierProvider, 'claims')}
                className="text-left p-3 border border-border rounded-[var(--radius-sm)] bg-bg hover:border-ink transition-colors cursor-pointer space-y-1"
              >
                <div className="font-semibold text-warning flex items-center justify-between gap-2">
                  <span>{t('চলমান কুরিয়ার ক্লেইম', 'Open Courier Claims')}</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                </div>
                <p className="font-mono tabular-nums text-sm font-bold text-ink">
                  {formatPoishaToBdt(totalOpenClaimsPoisha, locale)}
                </p>
                <p className="text-[11px] text-muted">
                  {formatLocaleNumber(openClaims.length, locale)}{' '}
                  {t('টি ক্লেইম নিষ্পত্তির অপেক্ষায়', 'claims pending courier resolution')}
                </p>
              </button>
            )}

            {apiAttentionProviders.length > 0 && (
              <button
                type="button"
                onClick={() => onOpenCourierProfile(apiAttentionProviders[0].slug, 'settings')}
                className="text-left p-3 border border-border rounded-[var(--radius-sm)] bg-bg hover:border-ink transition-colors cursor-pointer space-y-1"
              >
                <div className="font-semibold text-ink flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 text-warning" aria-hidden="true" />
                    {t('API কানেকশন যাচাই বাকি', 'API Configuration Needed')}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                </div>
                <p className="text-sm font-bold text-ink truncate">
                  {apiAttentionProviders.map((p) => (bn ? p.nameBn : p.name)).join(', ')}
                </p>
                <p className="text-[11px] text-muted">
                  {t('ক্রেডেনশিয়াল বা কানেকশন টেস্ট সম্পন্ন করুন', 'Add credentials or re-test live connection')}
                </p>
              </button>
            )}
            {overpaidRows.length > 0 && (
              <button
                type="button"
                onClick={() => onOpenCourierProfile(overpaidRows[0].slug, 'remittances')}
                className="text-left p-3 border border-border rounded-[var(--radius-sm)] bg-bg hover:border-ink transition-colors cursor-pointer space-y-1"
              >
                <div className="font-semibold text-ink flex items-center justify-between gap-2">
                  <span>{t('বাড়তি প্রাপ্ত (Overpayment Credit)', 'Overpayment Credit')}</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                </div>
                <p className="font-mono tabular-nums text-sm font-bold text-ink">
                  {formatPoishaToBdt(totalOverpaymentCreditPoisha, locale)}
                </p>
                <p className="text-[11px] text-muted">
                  {overpaidRows.map((r) => r.name).join(', ')} —{' '}
                  {t('পাওনার চেয়ে বেশি জমা যাচাই করুন', 'verify excess settlement received')}
                </p>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
