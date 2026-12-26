'use client';

// src/components/admin/courier-and-escrow-panel.tsx
// Unified 4-Tab Courier Command Center:
//   1. Overview / Dashboard (KPIs, COD Receivable Aging, Balances, Alerts)
//   2. Courier Profiles (Master Profile Cards -> Dedicated Full Detail Panel w/ Back button:
//      Dispatched Parcels & Order Register, Remittances & Shortfalls, Claims & Disputes, API/Webhooks/Settings)
//   3. Bulk Export (8 Courier CSV Formats + Row Selection + Batch Totals + A4 Handover Manifest)
//   4. District Rates (Global Delivery/COD Rules + Bulk Zone/Division Editor + 64-District Table + Live Simulator)

import * as React from 'react';
import {
  FileSpreadsheet,
  LayoutDashboard,
  MapPin,
  RefreshCw,
  Truck,
  X,
} from 'lucide-react';
import { adminFetch as fetch } from '@/lib/admin/admin-fetch';
import type {
  CourierProviderPublicDTO,
  CourierWebhookLogDTO,
  OrderGridRowDTO,
} from '@/types/domain';
import type {
  CourierClaimRecord,
  CourierRemittanceLedgerRecord,
  DistrictRateOverrideRecord,
  ManualCourierAccountsSummary,
  ManualCourierParcelRecord,
  PickupBatchRecord,
} from '@/lib/admin/phase4b-service';
import type {
  ExporterProductWeightLookup,
  ExporterSiteSettingsInput,
} from '@/lib/courier/bulk-csv-exporter';
import { Button, FunctionInfoBadge } from '../ui/primitives';
import { CourierOverviewDashboard } from './courier-overview-dashboard';
import {
  CourierProfilesPanel,
  type ProfileDetailTab,
} from './courier-profiles-panel';
import { CourierBulkCsvPanel } from './courier-bulk-csv-panel';
import {
  CourierDistrictRatesPanel,
  type DistrictRatesSiteSettingsInput,
} from './courier-district-rates-panel';

export type CourierCenterTab =
  | 'overview'
  | 'profiles'
  | 'bulk_export'
  | 'district_rates';

export interface Courier360AndRatesPanelProps {
  locale: 'bn' | 'en';
  isSuperAdmin: boolean;
  isVendor: boolean;
  manualCourierParcels?: ManualCourierParcelRecord[];
  courierAccountsSummary?: ManualCourierAccountsSummary | null;
  pickupBatches: PickupBatchRecord[];
  remittanceLedger: CourierRemittanceLedgerRecord[];
  courierClaims: CourierClaimRecord[];
  districtRates: DistrictRateOverrideRecord[];
  orders?: Array<Partial<OrderGridRowDTO>>;
  products?: ExporterProductWeightLookup[];
  siteSettings?: ExporterSiteSettingsInput & DistrictRatesSiteSettingsInput;
  onRefreshWorkspace: () => Promise<void>;
  onOpenOrder?: (orderNo: string) => void;
  initialTab?: CourierCenterTab;
  initialTabNonce?: number;
}

export function Courier360AndRatesPanel({
  locale,
  isSuperAdmin,
  districtRates,
  orders = [],
  products = [],
  siteSettings,
  remittanceLedger,
  courierClaims,
  manualCourierParcels = [],
  courierAccountsSummary = null,
  onRefreshWorkspace,
  onOpenOrder,
  initialTab,
  initialTabNonce,
}: Courier360AndRatesPanelProps) {
  const bn = locale === 'bn';

  const [activeTab, setActiveTab] = React.useState<CourierCenterTab>(
    isSuperAdmin ? (initialTab ?? 'overview') : 'bulk_export'
  );
  React.useEffect(() => {
    if (!isSuperAdmin || !initialTab) return;
    setActiveTab(initialTab);
  }, [isSuperAdmin, initialTab, initialTabNonce]);
  const [selectedProfileSlug, setSelectedProfileSlug] = React.useState<string | null>(null);
  const [profileDetailTab, setProfileDetailTab] =
    React.useState<ProfileDetailTab>('parcels');

  // Shared Multi-Courier Hub state fetched once for Overview, Profiles, Bulk Export, and District Rates
  const [hubProviders, setHubProviders] = React.useState<CourierProviderPublicDTO[]>([]);
  const [webhookLogs, setWebhookLogs] = React.useState<CourierWebhookLogDTO[]>([]);
  const [hasEncryptionKey, setHasEncryptionKey] = React.useState<boolean>(true);
  const [syncingAll, setSyncingAll] = React.useState<boolean>(false);
  const [refreshing, setRefreshing] = React.useState<boolean>(false);
  const [feedback, setFeedback] = React.useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  React.useEffect(() => {
    if (!isSuperAdmin && activeTab !== 'bulk_export') {
      setActiveTab('bulk_export');
    }
  }, [isSuperAdmin, activeTab]);

  const loadHub = React.useCallback(async () => {
    if (!isSuperAdmin) return;
    try {
      const res = await fetch('/api/admin/couriers');
      if (!res.ok) return;
      const data = (await res.json()) as {
        success?: boolean;
        providers?: CourierProviderPublicDTO[];
        webhookLogs?: CourierWebhookLogDTO[];
        hasEncryptionKey?: boolean;
      };
      if (data.success) {
        setHubProviders(data.providers ?? []);
        setWebhookLogs(data.webhookLogs ?? []);
        setHasEncryptionKey(data.hasEncryptionKey !== false);
      }
    } catch {
      // Non-blocking: financial workspace data still renders cleanly from snapshot props
    }
  }, [isSuperAdmin]);

  React.useEffect(() => {
    void loadHub();
  }, [loadHub]);

  const handleRefreshAll = React.useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await Promise.all([onRefreshWorkspace(), loadHub()]);
    } finally {
      setRefreshing(false);
    }
  }, [refreshing, onRefreshWorkspace, loadHub]);

  const handleSyncAllOrders = React.useCallback(async () => {
    if (!isSuperAdmin || syncingAll) return;
    setSyncingAll(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/couriers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'sync_status' }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        messageBn?: string;
        messageEn?: string;
      };
      setFeedback({
        type: data.success ? 'success' : 'error',
        text:
          (bn ? data.messageBn : data.messageEn) ||
          (bn ? 'কুরিয়ার স্ট্যাটাস সিংক সম্পন্ন হয়েছে।' : 'Courier status sync completed.'),
      });
      await Promise.all([onRefreshWorkspace(), loadHub()]);
    } catch {
      setFeedback({
        type: 'error',
        text: bn
          ? 'স্ট্যাটাস সিংক নেটওয়ার্ক ত্রুটি।'
          : 'Network error while syncing courier statuses.',
      });
    } finally {
      setSyncingAll(false);
    }
  }, [isSuperAdmin, syncingAll, bn, onRefreshWorkspace, loadHub]);

  const handleOpenCourierProfile = React.useCallback(
    (slug: string, initialDetailTab?: ProfileDetailTab) => {
      setSelectedProfileSlug(slug);
      setProfileDetailTab(initialDetailTab ?? 'parcels');
      setActiveTab('profiles');
    },
    []
  );

  const handleSelectProfile = React.useCallback(
    (slug: string | null, tab?: ProfileDetailTab) => {
      setSelectedProfileSlug(slug);
      if (tab) setProfileDetailTab(tab);
    },
    []
  );

  const effectiveTab: CourierCenterTab = isSuperAdmin ? activeTab : 'bulk_export';

  const tabs: Array<{
    key: CourierCenterTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    visible: boolean;
  }> = [
    {
      key: 'overview',
      label: bn ? 'ওভারভিউ' : 'Overview',
      icon: LayoutDashboard,
      visible: isSuperAdmin,
    },
    {
      key: 'profiles',
      label: bn ? 'কুরিয়ার প্রোফাইলস' : 'Courier Profiles',
      icon: Truck,
      visible: isSuperAdmin,
    },
    {
      key: 'bulk_export',
      label: bn ? 'বাল্ক এক্সপোর্ট' : 'Bulk Export',
      icon: FileSpreadsheet,
      visible: true,
    },
    {
      key: 'district_rates',
      label: bn ? 'ডিস্ট্রিক্ট রেটস' : 'District Rates',
      icon: MapPin,
      visible: isSuperAdmin,
    },
  ];

  return (
    <section className="space-y-5 [&_h1_button]:min-h-[44px] [&_h1_button]:min-w-[44px] [&_input:not([type=checkbox])]:text-base [&_select]:text-base lg:[&_input:not([type=checkbox])]:text-sm lg:[&_select]:text-sm">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-ink tracking-tight flex items-center gap-2">
            <span>
              {bn
                ? 'কুরিয়ার কমান্ড সেন্টার ও ডেলিভারি রেট'
                : 'Courier Command Center & Delivery Rates'}
            </span>
            <FunctionInfoBadge
              locale={locale}
              titleBn="৪-ট্যাব কুরিয়ার কমান্ড সেন্টার"
              titleEn="4-Tab Courier Command Center"
              descriptionBn="এক জায়গা থেকে সব কুরিয়ারের COD হিসাব, ডিসপ্যাচ পার্সেল, রেমিট্যান্স, ক্লেম, API/ওয়েবহুক, বাল্ক CSV এক্সপোর্ট এবং ৬৪ জেলার ডেলিভারি রেট পরিচালনা করুন।"
              descriptionEn="Manage COD receivables, dispatched parcels, remittances, claims, API/webhooks, bulk CSV exports, and 64-district delivery rates in one 4-tab workspace."
              whereItWorksBn="১. ওভারভিউ: COD এজিং ও কুরিয়ার ব্যালেন্স। ২. কুরিয়ার প্রোফাইলস: প্রতিটি কুরিয়ারের আলাদা পার্সেল রেজিস্টার, রেমিট্যান্স, ক্লেম ও API সেটিংস। ৩. বাল্ক এক্সপোর্ট: ৮টি ফরম্যাটে CSV ও A4 ম্যানিফেস্ট। ৪. ডিস্ট্রিক্ট রেটস: ৬৪ জেলার রেট, জোন বাল্ক এডিট ও চেকআউট সিমুলেটর।"
              whereItWorksEn="1. Overview: COD aging & balances. 2. Courier Profiles: per-courier parcel register, remittances, claims & API settings. 3. Bulk Export: 8 CSV templates & A4 manifests. 4. District Rates: 64-district table, zone bulk edit & live simulator."
            />
          </h1>
          <p className="text-xs text-muted mt-0.5">
            {bn
              ? 'কুরিয়ার প্রোফাইল, COD রিকনসিলিয়েশন, API অটোমেশন, বাল্ক এক্সপোর্ট ও ৬৪ জেলার ডেলিভারি রেট।'
              : 'Courier profiles, COD reconciliation, API automation, bulk export, and 64-district delivery rates.'}
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => void handleRefreshAll()}
          disabled={refreshing}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          {bn ? 'রিফ্রেশ' : 'Refresh'}
        </Button>
      </div>

      {/* Global Toast / Feedback Strip */}
      {feedback && (
        <div
          role="status"
          className={`flex items-center justify-between gap-2 rounded-[var(--radius-md)] border px-4 py-2.5 text-xs font-medium ${
            feedback.type === 'error'
              ? 'border-danger/40 bg-danger/10 text-danger'
              : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label={bn ? 'বার্তা বন্ধ করুন' : 'Dismiss'}
            className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Clean 4-Tab Underline Navigation */}
      <nav
        aria-label={bn ? 'কুরিয়ার ট্যাবসমূহ' : 'Courier tabs'}
        className="border-b border-border overflow-x-auto"
      >
        <div className="flex min-w-max items-center gap-1">
          {tabs
            .filter((t) => t.visible)
            .map((tab) => {
              const Icon = tab.icon;
              const isActive = effectiveTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => {
                    setActiveTab(tab.key);
                    if (tab.key === 'profiles' && effectiveTab === 'profiles') {
                      setSelectedProfileSlug(null);
                    }
                  }}
                  className={`relative inline-flex min-h-[44px] items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-medium transition cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'text-ink'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{tab.label}</span>
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-0.5 bg-ink"
                    />
                  )}
                </button>
              );
            })}
        </div>
      </nav>

      {/* Tab 1: Overview / Dashboard */}
      {isSuperAdmin && effectiveTab === 'overview' && (
        <CourierOverviewDashboard
          locale={locale}
          orders={orders}
          manualCourierParcels={manualCourierParcels}
          remittanceLedger={remittanceLedger}
          courierClaims={courierClaims}
          courierAccountsSummary={courierAccountsSummary}
          hubProviders={hubProviders}
          syncingAll={syncingAll}
          onSyncAllOrders={handleSyncAllOrders}
          onOpenCourierProfile={handleOpenCourierProfile}
          onJumpToTab={(tab) => setActiveTab(tab)}
        />
      )}

      {/* Tab 2: Courier Profiles (Master Cards -> Dedicated Full Detail View with Back Button) */}
      {isSuperAdmin && effectiveTab === 'profiles' && (
        <CourierProfilesPanel
          locale={locale}
          isSuperAdmin={isSuperAdmin}
          orders={orders}
          manualCourierParcels={manualCourierParcels}
          remittanceLedger={remittanceLedger}
          courierClaims={courierClaims}
          courierAccountsSummary={courierAccountsSummary}
          districtRates={districtRates}
          hubProviders={hubProviders}
          webhookLogs={webhookLogs}
          hasEncryptionKey={hasEncryptionKey}
          selectedSlug={selectedProfileSlug}
          detailTab={profileDetailTab}
          onSelectProfile={handleSelectProfile}
          onDetailTabChange={setProfileDetailTab}
          onOpenOrder={onOpenOrder}
          onRefreshWorkspace={onRefreshWorkspace}
          onRefreshHub={loadHub}
        />
      )}

      {/* Tab 3: Bulk Export Studio */}
      {effectiveTab === 'bulk_export' && (
        <CourierBulkCsvPanel
          orders={orders}
          products={products}
          hubProviders={hubProviders}
          locale={locale}
          isSuperAdmin={isSuperAdmin}
          onOpenOrderEditor={onOpenOrder}
          siteSettings={siteSettings}
          onExecuteOperation={async (payload) => {
            const res = await fetch('/api/admin/workspace', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            });
            const data = (await res.json()) as {
              success?: boolean;
              messageBn?: string;
              errorBn?: string;
              errorEn?: string;
            };
            if (res.ok && data.success) {
              setFeedback({
                type: 'success',
                text:
                  data.messageBn ||
                  (bn
                    ? 'কুরিয়ার ও এরিয়া তথ্য সফলভাবে আপডেট হয়েছে।'
                    : 'Courier and area info updated successfully.'),
              });
              await onRefreshWorkspace();
            } else {
              throw new Error(
                (bn ? data.errorBn : data.errorEn) ||
                  data.errorBn ||
                  (bn ? 'আপডেট ব্যর্থ হয়েছে।' : 'Update failed.')
              );
            }
          }}
        />
      )}

      {/* Tab 4: District Rates & Live Checkout Simulator */}
      {isSuperAdmin && effectiveTab === 'district_rates' && (
        <CourierDistrictRatesPanel
          locale={locale}
          isSuperAdmin={isSuperAdmin}
          districtRates={districtRates}
          siteSettings={siteSettings}
          hubProviders={hubProviders}
          onRefreshWorkspace={onRefreshWorkspace}
        />
      )}
    </section>
  );
}
