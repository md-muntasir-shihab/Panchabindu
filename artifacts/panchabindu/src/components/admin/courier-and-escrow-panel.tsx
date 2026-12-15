'use client';
import { localizedField, uiText } from '@/lib/i18n/ui-text';
import { LocalizedText } from '@/components/ui/localized-text';

// src/components/admin/courier-and-escrow-panel.tsx
// Phase 4B UI Panel:
//   Courier360AndRatesPanel (Modules C, D & M): Courier 360 Aging Buckets, Pickup Batch & Handover Manifest,
//   COD Remittance Settlement + Short-Payment Detector, Courier Claims, & 64-District Delivery Rate Table

import * as React from 'react';
import { adminFetch as fetch } from '@/lib/admin/admin-fetch';
import type { OrderGridRowDTO } from '@/types/domain';
import type {
  CourierClaimRecord,
  CourierRemittanceLedgerRecord,
  DistrictRateOverrideRecord,
  ManualCourierAccountsSummary,
  ManualCourierParcelRecord,
  PickupBatchRecord,
} from '@/lib/admin/phase4b-service';
import { Button, Card, FunctionInfoBadge, Input } from '../ui/primitives';
import { CourierReceivablesPanel } from './courier-receivables-panel';
import { CourierBulkCsvPanel } from './courier-bulk-csv-panel';
import type { ExporterProductWeightLookup, ExporterSiteSettingsInput } from '@/lib/courier/bulk-csv-exporter';
import { parseRateTakaToPoisha } from './courier-receivables';

// ============================================================================
// COURIER 360, PICKUP BATCH MANIFEST, REMITTANCE & DELIVERY RATES PANEL
// ============================================================================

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
  siteSettings?: ExporterSiteSettingsInput;
  onRefreshWorkspace: () => Promise<void>;
  onOpenOrder?: (orderNo: string) => void;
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
  pickupBatches,
  manualCourierParcels = [],
  courierAccountsSummary = null,
  onRefreshWorkspace,
  onOpenOrder,
}: Courier360AndRatesPanelProps) {
  const [subTab, setSubTab] = React.useState<'overview' | 'bulk_csv' | 'district_rates'>(
    isSuperAdmin ? 'overview' : 'bulk_csv'
  );
  React.useEffect(() => {
    if (!isSuperAdmin && subTab !== 'bulk_csv') {
      setSubTab('bulk_csv');
    }
  }, [isSuperAdmin, subTab]);
  const [feedback, setFeedback] = React.useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [savingRate, setSavingRate] = React.useState(false);
  const [selectedDistrictId, setSelectedDistrictId] = React.useState<number>(() =>
    districtRates.find((district) => district.districtId === 47)?.districtId ?? districtRates[0]?.districtId ?? 47,
  );
  const selectedDistRecord = districtRates.find((d) => d.districtId === selectedDistrictId);
  const [rateBase1KgTaka, setRateBase1KgTaka] = React.useState(String((selectedDistRecord?.base1KgPoisha ?? 6000) / 100));
  const [rateExtraKgTaka, setRateExtraKgTaka] = React.useState(String((selectedDistRecord?.extraPerKgPoisha ?? 2000) / 100));
  const [rateBdPostKgTaka, setRateBdPostKgTaka] = React.useState(String((selectedDistRecord?.bdPostPerKgPoisha ?? 1000) / 100));
  const [rateFreeDist, setRateFreeDist] = React.useState(Boolean(selectedDistRecord?.isFreeDeliveryDistrict));

  const handleDistrictSelectionChange = (id: number) => {
    setSelectedDistrictId(id);
    const record = districtRates.find((d) => d.districtId === id);
    if (record) {
      setRateBase1KgTaka(String(record.base1KgPoisha / 100));
      setRateExtraKgTaka(String(record.extraPerKgPoisha / 100));
      setRateBdPostKgTaka(String(record.bdPostPerKgPoisha / 100));
      setRateFreeDist(record.isFreeDeliveryDistrict);
    }
  };

  const handleSaveDistrictRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRate || !isSuperAdmin || !selectedDistRecord) return;
    const basePoisha = parseRateTakaToPoisha(rateBase1KgTaka);
    const extraPoisha = parseRateTakaToPoisha(rateExtraKgTaka);
    const bdPostPoisha = parseRateTakaToPoisha(rateBdPostKgTaka);
    if (basePoisha === null || extraPoisha === null || bdPostPoisha === null) {
      setFeedback({
        type: 'error',
        text:
          locale === 'bn'
            ? 'প্রতিটি রেট শূন্য বা ধনাত্মক সংখ্যা হতে হবে (খালি বা ঋণাত্মক ঘর গ্রহণযোগ্য নয়)।'
            : 'Every rate must be zero or a positive number (blank or negative values are rejected).',
      });
      return;
    }
    setFeedback(null);
    setSavingRate(true);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'upsert_district_rate',
          districtId: selectedDistrictId,
          base1KgPoisha: basePoisha,
          extraPerKgPoisha: extraPoisha,
          bdPostPerKgPoisha: bdPostPoisha,
          isFreeDeliveryDistrict: rateFreeDist,
        }),
      });
      const data = (await res.json()) as { success?: boolean; errorBn?: string; errorEn?: string };
      if (!res.ok || !data.success) {
        setFeedback({
          type: 'error',
          text:
            (locale === 'en' ? data.errorEn : data.errorBn) ??
            (locale === 'bn'
              ? 'জেলাভিত্তিক রেট সংরক্ষণ করা যায়নি।'
              : 'Could not save the district rate.'),
        });
        return;
      }
      setFeedback({
        type: 'success',
        text:
          locale === 'bn'
            ? 'নির্বাচিত জেলার ডেলিভারি চার্জ সফলভাবে আপডেট হয়েছে।'
            : 'The selected district delivery rate was updated.',
      });
      await onRefreshWorkspace();
    } catch {
      setFeedback({
        type: 'error',
        text:
          locale === 'bn'
            ? 'নেটওয়ার্ক ত্রুটি: জেলাভিত্তিক রেট সংরক্ষণ করা যায়নি।'
            : 'Network error: the district rate was not saved.',
      });
    } finally {
      setSavingRate(false);
    }
  };

  const effectiveSubTab = isSuperAdmin ? subTab : 'bulk_csv';

  return (
    <section className="space-y-5 [&_h1_button]:min-h-[44px] [&_h1_button]:min-w-[44px] [&_input:not([type=checkbox])]:text-base [&_select]:text-base lg:[&_input:not([type=checkbox])]:text-sm lg:[&_select]:text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <span>
              {locale === 'bn'
                ? 'কুরিয়ার হিসাব, বাল্ক CSV ইমপোর্ট শিট ও ডেলিভারি রেট'
                : 'Courier accounts, Bulk CSV & District rates'}
            </span>
            <FunctionInfoBadge
              locale={locale}
              titleBn="কুরিয়ার ৩৬০°, বাল্ক CSV ও ডেলিভারি রেট ইঞ্জিন"
              titleEn="Courier 360°, Bulk CSV & Delivery Rate Engine"
              descriptionBn="কুরিয়ার কোম্পানির কাছে কত টাকা COD পাওনা আছে (Aging Buckets), ব্যাংক রেমিট্যান্স মিলানো, বাল্ক CSV এক্সপোর্ট এবং ৬৪ জেলার ডেলিভারি চার্জ এখান থেকে নিয়ন্ত্রণ করা হয়।"
              descriptionEn="Controls COD receivables by aging buckets, bank remittance reconciliation, bulk CSV exports, and 64-district delivery rate overrides."
              whereItWorksBn="১. কুরিয়ারের হিসাব ট্যাব: পিকআপ ম্যানিফেস্ট, COD রেমিট্যান্স ও শর্ট-পেমেন্ট ক্লেম ট্র্যাক করে। ২. বাল্ক CSV ট্যাব: Pathao, Steadfast ও BD Post-এর ফরম্যাটে এক ক্লিকে অর্ডার শিট ডাউনলোড করে। ৩. জেলাভিত্তিক রেট ট্যাব: ৬৪ জেলার কুরিয়ার ও ডাক বিভাগের চার্জ আপডেট করে।"
              whereItWorksEn="1. Courier Accounts: tracks pickup manifests, COD remittances, and short-payment claims. 2. Bulk CSV: exports ready-to-upload sheets for Pathao, Steadfast, and BD Post. 3. District Rates: updates 64-district courier and postal rates."
              onOffBehaviorBn="• সাব-ট্যাব বাটনে ক্লিক করলে সংশ্লিষ্ট মডিউল খুলবে। • 'এই জেলায় ফ্রি ডেলিভারি' চেকবক্স অন (On) করলে ওই জেলার সব অর্ডারে ডেলিভারি চার্জ ৳০ হবে; অফ (Off) করলে নির্ধারিত কেজি রেট প্রযোজ্য হবে।"
              onOffBehaviorEn="• Clicking sub-tab buttons switches modules. • Turning On 'Free delivery in this district' sets delivery fee to ৳0 for that district; turning it Off applies the configured per-kg rate."
              impactBn="ড্যাশবোর্ডের কুরিয়ার রিকনসিলিয়েশন, চেকআউট ডেলিভারি ফি এবং ভেন্ডর এসক্রো ম্যাচুরিটিতে সরাসরি প্রভাব ফেলে।"
              impactEn="Directly impacts dashboard courier reconciliation, checkout delivery fees, and vendor escrow maturity."
            />
          </h1>
          <p className="text-xs text-muted">
            {locale === 'bn'
              ? 'Pathao / Steadfast / BD Post বাল্ক CSV এক্সপোর্ট, পার্সেল ডিসপ্যাচ ও রেমিট্যান্স সমন্বয়।'
              : 'Pathao / Steadfast / BD Post bulk CSV export, parcel dispatch, and remittance reconciliation.'}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={onRefreshWorkspace}>
          {locale === 'bn' ? 'রিফ্রেশ' : 'Refresh'}
        </Button>
      </div>
      {feedback && (
        <div role="status" className="p-3 border border-border rounded text-sm">
          {feedback.text}
        </div>
      )}
      <div role="group" aria-label={locale === 'bn' ? 'কুরিয়ার মডিউল' : 'Courier modules'} className="flex flex-wrap gap-2 border-b border-border pb-2">
        {isSuperAdmin && (
          <Button
            variant={effectiveSubTab === 'overview' ? 'primary' : 'outline'}
            size="sm"
            onClick={() => setSubTab('overview')}
            aria-pressed={effectiveSubTab === 'overview'}
          >
            {locale === 'bn' ? 'কুরিয়ারের হিসাব' : 'Courier accounts'}
          </Button>
        )}
        <Button
          variant={effectiveSubTab === 'bulk_csv' ? 'primary' : 'outline'}
          size="sm"
          onClick={() => setSubTab('bulk_csv')}
          aria-pressed={effectiveSubTab === 'bulk_csv'}
        >
          {locale === 'bn' ? 'Pathao / Steadfast / BD Post বাল্ক CSV' : 'Bulk Courier CSV Export'}
        </Button>
        {isSuperAdmin && (
          <Button
            variant={effectiveSubTab === 'district_rates' ? 'primary' : 'outline'}
            size="sm"
            onClick={() => setSubTab('district_rates')}
            aria-pressed={effectiveSubTab === 'district_rates'}
          >
            {locale === 'bn' ? 'জেলাভিত্তিক রেট' : 'District rates'}
          </Button>
        )}
      </div>
      {effectiveSubTab === 'bulk_csv' && (
        <CourierBulkCsvPanel
          orders={orders}
          products={products}
          onOpenOrderEditor={onOpenOrder}
          siteSettings={siteSettings}
          onExecuteOperation={async (payload) => {
            const res = await fetch('/api/admin/workspace', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            });
            const data = await res.json();
            if (res.ok && data.success) {
              setFeedback({
                type: 'success',
                text: data.messageBn || 'কুরিয়ার ও এরিয়া তথ্য সফলভাবে আপডেট হয়েছে।',
              });
              await onRefreshWorkspace();
            } else {
              throw new Error(data.errorBn || 'আপডেট ব্যর্থ হয়েছে।');
            }
          }}
        />
      )}
      {isSuperAdmin && effectiveSubTab === 'overview' && (
        <CourierReceivablesPanel
          locale={locale}
          orders={orders}
          ledger={remittanceLedger}
          claims={courierClaims}
          batches={pickupBatches}
          manualCourierParcels={manualCourierParcels}
          courierAccountsSummary={courierAccountsSummary}
          districtRates={districtRates}
          onRefreshWorkspace={onRefreshWorkspace}
        />
      )}
      {effectiveSubTab === 'district_rates' && isSuperAdmin && (
        <Card surface="bg" padding="md" className="space-y-4">
          <div className="border-b border-border pb-2">
            <h2 className="text-base font-bold text-ink flex items-center gap-1.5">
              <LocalizedText source={'৬৪ জেলার ডেলিভারি রেট টেবিল ও ফ্রি ডেলিভারি ওভাররাইড'} area="admin" />{' '}
              <FunctionInfoBadge
                locale={locale}
                titleBn="৬৪ জেলার ডেলিভারি চার্জ ও ফ্রি ডেলিভারি সুইচ"
                titleEn="64-District Delivery Charge & Free Delivery Switch"
                descriptionBn="প্রতিটি জেলার জন্য কুরিয়ার হোম ডেলিভারির প্রথম ১ কেজির রেট, অতিরিক্ত প্রতি কেজির রেট এবং ডাক বিভাগের (BD Post) রেট আলাদাভাবে নির্ধারণ করার ফাংশন।"
                descriptionEn="Configures first 1kg courier rate, additional per-kg rate, and BD Post per-kg rate for each of the 64 districts."
                whereItWorksBn="ওয়েবসাইটের চেকআউট পেজে কাস্টমার জেলা সিলেক্ট করলে এবং অ্যাডমিনের স্মার্ট অর্ডার এন্ট্রিতে পণ্যের মোট ওজন অনুযায়ী স্বয়ংক্রিয়ভাবে এই রেট বসে যায়।"
                whereItWorksEn="Automatically calculates delivery fee on storefront checkout and Admin Smart Order Entry based on selected district and total cart weight."
                onOffBehaviorBn="• 'এই জেলায় ফ্রি ডেলিভারি' অপশনটি টিক (On) দিলে সেই জেলায় কাস্টমারকে কোনো ডেলিভারি চার্জ দিতে হবে না (৳০)। • টিক তুলে দিলে (Off) নিচের ১ কেজি ও অতিরিক্ত কেজির সূত্র অনুযায়ী চার্জ হিসাব হবে।"
                onOffBehaviorEn="• Checking 'Free delivery in this district' (On) waives delivery charges (৳0) for that district. • Unchecking it (Off) calculates charges using the 1kg base + extra per-kg formula."
                formulaBn="মোট ডেলিভারি চার্জ = ১ম কেজি রেট + (অতিরিক্ত কেজি × অতিরিক্ত কেজি রেট)"
                formulaEn="Total Delivery Fee = Base 1kg Rate + (Extra kg × Extra per-kg Rate)"
                impactBn="চেকআউট পেজের মোট বিল ও কুরিয়ার খরচ হিসাবে তাৎক্ষণিক পরিবর্তন আনে।"
                impactEn="Immediately updates checkout totals and courier fee calculations."
              />
            </h2>
            <p className="text-xs text-muted">
              <LocalizedText
                source={
                  'যেকোনো জেলার কুরিয়ার হোম ডেলিভারি (প্রথম ১ কেজি ও অতিরিক্ত প্রতি কেজি) এবং বাংলাদেশ ডাক বিভাগের (BD Post per-kg) রেট পরিবর্তন করুন।'
                }
                area="admin"
              />{' '}
            </p>
          </div>

          <form
            onSubmit={handleSaveDistrictRate}
            className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end text-xs"
          >
            <div className="space-y-1.5">
              <label htmlFor="courier-rate-district-select" className="block font-medium text-ink">
                <LocalizedText source={'জেলা নির্বাচন'} area="admin" />
              </label>
              <select
                id="courier-rate-district-select"
                aria-label={uiText('Select district to edit rate', locale)}
                value={selectedDistrictId}
                disabled={savingRate || !districtRates.length}
                onChange={(e) => handleDistrictSelectionChange(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 py-1.5 bg-bg text-ink text-base md:text-xs border border-border rounded-[var(--radius-md)]"
              >
                {districtRates.map((d) => (
                  <option key={d.districtId} value={d.districtId}>
                    {localizedField(d, 'districtNameBn', locale)} ({d.districtNameEn})
                  </option>
                ))}
              </select>
            </div>

            <Input
              label="কুরিয়ার ১ কেজি রেট (৳)"
              type="number"
              min="0"
              step="0.01"
              disabled={savingRate || !selectedDistRecord}
              value={rateBase1KgTaka}
              onChange={(e) => setRateBase1KgTaka(e.target.value)}
              required
            />

            <Input
              label="অতিরিক্ত প্রতি কেজি (৳)"
              type="number"
              min="0"
              step="0.01"
              disabled={savingRate || !selectedDistRecord}
              value={rateExtraKgTaka}
              onChange={(e) => setRateExtraKgTaka(e.target.value)}
              required
            />

            <Input
              label="ডাক বিভাগ প্রতি কেজি (৳)"
              type="number"
              min="0"
              step="0.01"
              disabled={savingRate || !selectedDistRecord}
              value={rateBdPostKgTaka}
              onChange={(e) => setRateBdPostKgTaka(e.target.value)}
              required
            />

            <div className="flex flex-col gap-2">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rateFreeDist}
                  disabled={savingRate || !selectedDistRecord}
                  onChange={(e) => setRateFreeDist(e.target.checked)}
                  className="accent-ink"
                />
                <span>
                  <LocalizedText source={'এই জেলায় ফ্রি ডেলিভারি'} area="admin" />
                </span>
              </label>
              <Button type="submit" variant="primary" size="sm" isLoading={savingRate} disabled={!selectedDistRecord}>
                <LocalizedText source={'রেট সংরক্ষণ করুন'} area="admin" />{' '}
              </Button>
            </div>
          </form>
        </Card>
      )}
    </section>
  );
}
