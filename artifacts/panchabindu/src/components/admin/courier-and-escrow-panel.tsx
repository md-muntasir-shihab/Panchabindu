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
import { Button, Card, Input } from '../ui/primitives';
import { CourierReceivablesPanel } from './courier-receivables-panel';
import { CourierBulkCsvPanel } from './courier-bulk-csv-panel';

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
  onRefreshWorkspace: () => Promise<void>;
}

export function Courier360AndRatesPanel({
  locale,
  isSuperAdmin,
  districtRates,
  orders = [],
  remittanceLedger,
  courierClaims,
  pickupBatches,
  manualCourierParcels = [],
  courierAccountsSummary = null,
  onRefreshWorkspace,
}: Courier360AndRatesPanelProps) {
  const [subTab, setSubTab] = React.useState<'overview' | 'bulk_csv' | 'district_rates'>('overview');
  const [feedback, setFeedback] = React.useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [selectedDistrictId, setSelectedDistrictId] = React.useState<number>(47);
  const selectedDistRecord = districtRates.find((d) => d.districtId === selectedDistrictId) ?? districtRates[0];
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

  if (!isSuperAdmin) {
    return (
      <section role="note" className="p-4 border border-border rounded">
        {locale === 'bn'
          ? 'কুরিয়ার আর্থিক হিসাব শুধু সুপার অ্যাডমিন দেখতে পারবেন।'
          : 'Courier financial details are available to super admins only.'}
      </section>
    );
  }

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div>
          <h1 className="text-xl font-bold">
            {locale === 'bn'
              ? 'কুরিয়ার হিসাব, বাল্ক CSV ইমপোর্ট শিট ও ডেলিভারি রেট'
              : 'Courier accounts, Bulk CSV & District rates'}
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
      <div className="flex flex-wrap gap-2 border-b border-border pb-2">
        <Button
          variant={subTab === 'overview' ? 'primary' : 'outline'}
          size="sm"
          onClick={() => setSubTab('overview')}
        >
          {locale === 'bn' ? 'কুরিয়ারের হিসাব' : 'Courier accounts'}
        </Button>
        <Button
          variant={subTab === 'bulk_csv' ? 'primary' : 'outline'}
          size="sm"
          onClick={() => setSubTab('bulk_csv')}
        >
          {locale === 'bn' ? 'Pathao / Steadfast / BD Post বাল্ক CSV' : 'Bulk Courier CSV Export'}
        </Button>
        <Button
          variant={subTab === 'district_rates' ? 'primary' : 'outline'}
          size="sm"
          onClick={() => setSubTab('district_rates')}
        >
          {locale === 'bn' ? 'জেলাভিত্তিক রেট' : 'District rates'}
        </Button>
      </div>
      {subTab === 'bulk_csv' && (
        <CourierBulkCsvPanel
          orders={orders}
          onExecuteOperation={async (payload) => {
            const res = await fetch('/api/admin/workspace', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            });
            const data = await res.json();
            if (data.success) {
              setFeedback({
                type: 'success',
                text: data.messageBn || 'কুরিয়ার ও এরিয়া তথ্য সফলভাবে আপডেট হয়েছে।',
              });
              await onRefreshWorkspace();
            } else {
              setFeedback({
                type: 'error',
                text: data.errorBn || 'আপডেট ব্যর্থ হয়েছে।',
              });
            }
          }}
        />
      )}
      {subTab === 'overview' && (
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
      {subTab === 'district_rates' && isSuperAdmin && (
        <Card surface="bg" padding="md" className="space-y-4">
          <div className="border-b border-border pb-2">
            <h2 className="text-base font-bold text-ink">
              <LocalizedText source={'৬৪ জেলার ডেলিভারি রেট টেবিল ও ফ্রি ডেলিভারি ওভাররাইড'} area="admin" />{' '}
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
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await fetch('/api/admin/workspace', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  operation: 'upsert_district_rate',
                  districtId: selectedDistrictId,
                  base1KgPoisha: Math.round((Number(rateBase1KgTaka) || 0) * 100),
                  extraPerKgPoisha: Math.round((Number(rateExtraKgTaka) || 0) * 100),
                  bdPostPerKgPoisha: Math.round((Number(rateBdPostKgTaka) || 0) * 100),
                  isFreeDeliveryDistrict: rateFreeDist,
                }),
              });
              if (res.ok) {
                setFeedback({
                  type: 'success',
                  text: 'নির্বাচিত জেলার ডেলিভারি চার্জ সফলভাবে আপডেট হয়েছে।',
                });
                await onRefreshWorkspace();
              }
            }}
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
              value={rateBase1KgTaka}
              onChange={(e) => setRateBase1KgTaka(e.target.value)}
              required
            />

            <Input
              label="অতিরিক্ত প্রতি কেজি (৳)"
              type="number"
              value={rateExtraKgTaka}
              onChange={(e) => setRateExtraKgTaka(e.target.value)}
              required
            />

            <Input
              label="ডাক বিভাগ প্রতি কেজি (৳)"
              type="number"
              value={rateBdPostKgTaka}
              onChange={(e) => setRateBdPostKgTaka(e.target.value)}
              required
            />

            <div className="flex flex-col gap-2">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rateFreeDist}
                  onChange={(e) => setRateFreeDist(e.target.checked)}
                  className="accent-ink"
                />
                <span>
                  <LocalizedText source={'এই জেলায় ফ্রি ডেলিভারি'} area="admin" />
                </span>
              </label>
              <Button type="submit" variant="primary" size="sm">
                <LocalizedText source={'রেট সংরক্ষণ করুন'} area="admin" />{' '}
              </Button>
            </div>
          </form>
        </Card>
      )}
    </section>
  );
}
