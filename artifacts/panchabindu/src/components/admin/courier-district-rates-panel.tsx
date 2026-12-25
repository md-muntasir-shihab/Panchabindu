'use client';

import * as React from 'react';
import {
  Calculator,
  Check,
  Edit3,
  Layers,
  MapPin,
  RotateCcw,
  Save,
  Search,
  Settings2,
  X,
} from 'lucide-react';
import { adminFetch as fetch } from '@/lib/admin/admin-fetch';
import type { DistrictRateOverrideRecord } from '@/lib/admin/phase4b-service';
import type { CourierProviderPublicDTO } from '@/types/domain';
import {
  BD_DISTRICTS,
  getDistrictDeliveryRates,
} from '@/lib/geo/bd-geocode';
import { BD_DIVISIONS } from '@/lib/geo/bd-address-directory';
import { calculateDeliveryCharge, formatPoishaToBdt } from '@/lib/money';
import { Button, FunctionInfoBadge, Input } from '@/components/ui/primitives';
import { ResponsiveSheet } from '@/components/ui/responsive-sheet';
import { parseRateTakaToPoisha } from './courier-receivables';

export interface DistrictRatesSiteSettingsInput {
  globalFreeDelivery?: boolean;
  freeDeliveryThresholdPoisha?: number;
  bdPostDefaultPerKgPoisha?: number;
}

export interface CourierDistrictRatesPanelProps {
  locale: 'bn' | 'en';
  isSuperAdmin: boolean;
  districtRates: DistrictRateOverrideRecord[];
  siteSettings?: DistrictRatesSiteSettingsInput;
  hubProviders?: CourierProviderPublicDTO[];
  onRefreshWorkspace: () => Promise<void>;
}

type DeliveryZoneKey = 'inside_dhaka' | 'sub_dhaka' | 'outside_dhaka';
type BulkScopeKey =
  | 'inside_dhaka'
  | 'sub_dhaka'
  | 'outside_dhaka'
  | 'all'
  | 'selected'
  | `division:${number}`;
type BulkFreeAction = 'keep' | 'free' | 'paid';

const DHAKA_DISTRICT_ID = 47;
const SUB_DHAKA_DISTRICT_IDS = new Set<number>([40, 41, 43, 46, 48]);

const DISTRICT_META_MAP = new Map(BD_DISTRICTS.map((d) => [d.id, d]));
const DIVISION_META_MAP = new Map(BD_DIVISIONS.map((d) => [d.id, d]));

function getDistrictZone(districtId: number): DeliveryZoneKey {
  if (districtId === DHAKA_DISTRICT_ID) return 'inside_dhaka';
  if (SUB_DHAKA_DISTRICT_IDS.has(districtId)) return 'sub_dhaka';
  return 'outside_dhaka';
}

function zoneLabel(zone: DeliveryZoneKey, bn: boolean): string {
  if (zone === 'inside_dhaka') return bn ? 'ঢাকার ভেতরে' : 'Inside Dhaka';
  if (zone === 'sub_dhaka') return bn ? 'সাব-ঢাকা' : 'Sub-Dhaka';
  return bn ? 'ঢাকার বাইরে' : 'Outside Dhaka';
}

const WEIGHT_PRESETS_GRAMS = [500, 1000, 1500, 2000, 3000] as const;

export function CourierDistrictRatesPanel({
  locale,
  isSuperAdmin,
  districtRates,
  siteSettings,
  hubProviders = [],
  onRefreshWorkspace,
}: CourierDistrictRatesPanelProps) {
  const bn = locale === 'bn';
  const idPrefix = React.useId();

  // Global Delivery & COD Rules state
  const [globalFreeDelivery, setGlobalFreeDelivery] = React.useState<boolean>(
    Boolean(siteSettings?.globalFreeDelivery)
  );
  const [thresholdTaka, setThresholdTaka] = React.useState<string>(
    String((siteSettings?.freeDeliveryThresholdPoisha ?? 0) / 100)
  );
  const [bdPostDefaultTaka, setBdPostDefaultTaka] = React.useState<string>(
    String((siteSettings?.bdPostDefaultPerKgPoisha ?? 1000) / 100)
  );
  const [savingGlobal, setSavingGlobal] = React.useState(false);

  React.useEffect(() => {
    setGlobalFreeDelivery(Boolean(siteSettings?.globalFreeDelivery));
    setThresholdTaka(String((siteSettings?.freeDeliveryThresholdPoisha ?? 0) / 100));
    setBdPostDefaultTaka(String((siteSettings?.bdPostDefaultPerKgPoisha ?? 1000) / 100));
  }, [
    siteSettings?.globalFreeDelivery,
    siteSettings?.freeDeliveryThresholdPoisha,
    siteSettings?.bdPostDefaultPerKgPoisha,
  ]);

  // Feedback banner
  const [feedback, setFeedback] = React.useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Table Filters & Multi-Select
  const [searchQuery, setSearchQuery] = React.useState('');
  const [divisionFilter, setDivisionFilter] = React.useState<number | 'all'>('all');
  const [zoneFilter, setZoneFilter] = React.useState<DeliveryZoneKey | 'all'>('all');
  const [statusFilter, setStatusFilter] = React.useState<'all' | 'customized' | 'free'>('all');
  const [selectedDistrictIds, setSelectedDistrictIds] = React.useState<Set<number>>(
    () => new Set()
  );

  // Bulk Zone / Division Editor state
  const [bulkScope, setBulkScope] = React.useState<BulkScopeKey>('outside_dhaka');
  const [bulkBase1KgTaka, setBulkBase1KgTaka] = React.useState<string>('');
  const [bulkExtraKgTaka, setBulkExtraKgTaka] = React.useState<string>('');
  const [bulkBdPostKgTaka, setBulkBdPostKgTaka] = React.useState<string>('');
  const [bulkFreeAction, setBulkFreeAction] = React.useState<BulkFreeAction>('keep');
  const [savingBulk, setSavingBulk] = React.useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = React.useState(false);

  // Single-district edit sheet state
  const [editingDistrict, setEditingDistrict] =
    React.useState<DistrictRateOverrideRecord | null>(null);
  const [editBase1KgTaka, setEditBase1KgTaka] = React.useState('');
  const [editExtraKgTaka, setEditExtraKgTaka] = React.useState('');
  const [editBdPostKgTaka, setEditBdPostKgTaka] = React.useState('');
  const [editFreeDistrict, setEditFreeDistrict] = React.useState(false);
  const [savingSingle, setSavingSingle] = React.useState(false);

  // Live Checkout & Delivery Fee Simulator state
  const [simDistrictId, setSimDistrictId] = React.useState<number>(DHAKA_DISTRICT_ID);
  const [simWeightGrams, setSimWeightGrams] = React.useState<number>(1000);
  const [simSubtotalTaka, setSimSubtotalTaka] = React.useState<string>('1200');
  const [simMethod, setSimMethod] = React.useState<'courier' | 'post_office'>('courier');
  const [simPayment, setSimPayment] = React.useState<'cod' | 'prepaid'>('cod');
  const defaultHubProvider = React.useMemo(
    () =>
      hubProviders.find((p) => p.isDefault && p.isActive) ??
      hubProviders.find((p) => p.isActive) ??
      null,
    [hubProviders]
  );
  const [simCodPercent, setSimCodPercent] = React.useState<string>(() =>
    String(defaultHubProvider?.defaultCodFeePercent ?? 1)
  );

  const bdPostBaselinePoisha = siteSettings?.bdPostDefaultPerKgPoisha ?? 1000;

  const enrichedRates = React.useMemo(() => {
    return districtRates.map((record) => {
      const meta = DISTRICT_META_MAP.get(record.districtId);
      const divisionId = meta?.division_id ?? 6;
      const division = DIVISION_META_MAP.get(divisionId);
      const zone = getDistrictZone(record.districtId);
      const defaults = getDistrictDeliveryRates(record.districtId, bdPostBaselinePoisha);
      const isCustomized =
        record.base1KgPoisha !== defaults.base1KgPoisha ||
        record.extraPerKgPoisha !== defaults.extraPerKgPoisha ||
        record.bdPostPerKgPoisha !== defaults.bdPostPerKgPoisha ||
        record.isFreeDeliveryDistrict !== Boolean(siteSettings?.globalFreeDelivery);
      return {
        record,
        divisionId,
        divisionNameBn: division?.name_bn ?? 'ঢাকা',
        divisionNameEn: division?.name_en ?? 'Dhaka',
        zone,
        isCustomized,
      };
    });
  }, [districtRates, bdPostBaselinePoisha, siteSettings?.globalFreeDelivery]);

  const filteredRates = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedRates.filter((item) => {
      if (divisionFilter !== 'all' && item.divisionId !== divisionFilter) return false;
      if (zoneFilter !== 'all' && item.zone !== zoneFilter) return false;
      if (statusFilter === 'customized' && !item.isCustomized) return false;
      if (statusFilter === 'free' && !item.record.isFreeDeliveryDistrict) return false;
      if (q) {
        const hay = `${item.record.districtNameBn} ${item.record.districtNameEn} ${item.divisionNameBn} ${item.divisionNameEn}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enrichedRates, searchQuery, divisionFilter, zoneFilter, statusFilter]);

  const targetBulkDistrictIds = React.useMemo<number[]>(() => {
    if (bulkScope === 'inside_dhaka') return [DHAKA_DISTRICT_ID];
    if (bulkScope === 'sub_dhaka') return Array.from(SUB_DHAKA_DISTRICT_IDS);
    if (bulkScope === 'outside_dhaka') {
      return BD_DISTRICTS.filter(
        (d) => d.id !== DHAKA_DISTRICT_ID && !SUB_DHAKA_DISTRICT_IDS.has(d.id)
      ).map((d) => d.id);
    }
    if (bulkScope === 'all') return BD_DISTRICTS.map((d) => d.id);
    if (bulkScope === 'selected') return Array.from(selectedDistrictIds);
    if (bulkScope.startsWith('division:')) {
      const divId = Number(bulkScope.slice('division:'.length));
      return BD_DISTRICTS.filter((d) => d.division_id === divId).map((d) => d.id);
    }
    return [];
  }, [bulkScope, selectedDistrictIds]);

  const summaryStats = React.useMemo(() => {
    let customizedCount = 0;
    let freeCount = 0;
    for (const item of enrichedRates) {
      if (item.isCustomized) customizedCount += 1;
      if (item.record.isFreeDeliveryDistrict) freeCount += 1;
    }
    return { total: enrichedRates.length, customizedCount, freeCount };
  }, [enrichedRates]);

  const allFilteredSelected =
    filteredRates.length > 0 &&
    filteredRates.every((item) => selectedDistrictIds.has(item.record.districtId));

  const toggleSelectAllFiltered = () => {
    setSelectedDistrictIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const item of filteredRates) next.delete(item.record.districtId);
      } else {
        for (const item of filteredRates) next.add(item.record.districtId);
      }
      return next;
    });
  };

  const toggleDistrictRow = (districtId: number) => {
    setSelectedDistrictIds((prev) => {
      const next = new Set(prev);
      if (next.has(districtId)) next.delete(districtId);
      else next.add(districtId);
      return next;
    });
  };

  const openEditSheet = (record: DistrictRateOverrideRecord) => {
    setEditingDistrict(record);
    setEditBase1KgTaka(String(record.base1KgPoisha / 100));
    setEditExtraKgTaka(String(record.extraPerKgPoisha / 100));
    setEditBdPostKgTaka(String(record.bdPostPerKgPoisha / 100));
    setEditFreeDistrict(Boolean(record.isFreeDeliveryDistrict));
  };

  const handleSaveGlobalRules = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || savingGlobal) return;
    const parsedThreshold = parseRateTakaToPoisha(thresholdTaka);
    const parsedBdPost = parseRateTakaToPoisha(bdPostDefaultTaka);
    if (parsedThreshold === null || parsedBdPost === null) {
      setFeedback({
        type: 'error',
        text: bn
          ? 'ফ্রি ডেলিভারি সীমা ও ডাক বিভাগ রেট শূন্য বা ধনাত্মক সংখ্যা হতে হবে।'
          : 'Free delivery threshold and BD Post default rate must be zero or positive numbers.',
      });
      return;
    }
    setFeedback(null);
    setSavingGlobal(true);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'update_branding_thresholds',
          patch: {
            globalFreeDelivery,
            freeDeliveryThresholdPoisha: parsedThreshold,
            bdPostDefaultPerKgPoisha: parsedBdPost,
          },
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        errorBn?: string;
        errorEn?: string;
      };
      if (!res.ok || !data.success) {
        setFeedback({
          type: 'error',
          text:
            (bn ? data.errorBn : data.errorEn) ??
            (bn ? 'গ্লোবাল ডেলিভারি নিয়ম সংরক্ষণ করা যায়নি।' : 'Could not save global delivery rules.'),
        });
        return;
      }
      setFeedback({
        type: 'success',
        text: bn
          ? 'গ্লোবাল ডেলিভারি ও ফ্রি-শিপিং নিয়ম সংরক্ষিত হয়েছে।'
          : 'Global delivery and free-shipping rules saved.',
      });
      await onRefreshWorkspace();
    } catch {
      setFeedback({
        type: 'error',
        text: bn
          ? 'নেটওয়ার্ক ত্রুটি: গ্লোবাল নিয়ম সংরক্ষণ করা যায়নি।'
          : 'Network error while saving global rules.',
      });
    } finally {
      setSavingGlobal(false);
    }
  };

  const handleApplyBulkUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || savingBulk) return;
    if (targetBulkDistrictIds.length === 0) {
      setFeedback({
        type: 'error',
        text: bn
          ? 'বাল্ক আপডেটের জন্য অন্তত একটি জেলা নির্বাচন করুন।'
          : 'Select at least one district for bulk update.',
      });
      return;
    }

    const payload: Record<string, unknown> = {
      operation: 'bulk_upsert_district_rates',
      districtIds: targetBulkDistrictIds,
    };

    if (bulkBase1KgTaka.trim() !== '') {
      const val = parseRateTakaToPoisha(bulkBase1KgTaka);
      if (val === null) {
        setFeedback({
          type: 'error',
          text: bn ? 'সঠিক ১ম কেজি রেট দিন।' : 'Enter a valid Base 1kg rate.',
        });
        return;
      }
      payload.base1KgPoisha = val;
    }
    if (bulkExtraKgTaka.trim() !== '') {
      const val = parseRateTakaToPoisha(bulkExtraKgTaka);
      if (val === null) {
        setFeedback({
          type: 'error',
          text: bn ? 'সঠিক অতিরিক্ত কেজি রেট দিন।' : 'Enter a valid Extra/kg rate.',
        });
        return;
      }
      payload.extraPerKgPoisha = val;
    }
    if (bulkBdPostKgTaka.trim() !== '') {
      const val = parseRateTakaToPoisha(bulkBdPostKgTaka);
      if (val === null) {
        setFeedback({
          type: 'error',
          text: bn ? 'সঠিক ডাক বিভাগ রেট দিন।' : 'Enter a valid BD Post/kg rate.',
        });
        return;
      }
      payload.bdPostPerKgPoisha = val;
    }
    if (bulkFreeAction === 'free') payload.isFreeDeliveryDistrict = true;
    if (bulkFreeAction === 'paid') payload.isFreeDeliveryDistrict = false;

    if (
      payload.base1KgPoisha === undefined &&
      payload.extraPerKgPoisha === undefined &&
      payload.bdPostPerKgPoisha === undefined &&
      payload.isFreeDeliveryDistrict === undefined
    ) {
      setFeedback({
        type: 'error',
        text: bn
          ? 'অন্তত একটি রেট বা ফ্রি ডেলিভারি অপশন পরিবর্তন করুন।'
          : 'Enter at least one rate or free-delivery toggle to apply.',
      });
      return;
    }

    setFeedback(null);
    setSavingBulk(true);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        success?: boolean;
        updatedCount?: number;
        errorBn?: string;
        errorEn?: string;
      };
      if (!res.ok || !data.success) {
        setFeedback({
          type: 'error',
          text:
            (bn ? data.errorBn : data.errorEn) ??
            (bn ? 'বাল্ক রেট আপডেট করা যায়নি।' : 'Bulk rate update failed.'),
        });
        return;
      }
      setFeedback({
        type: 'success',
        text: bn
          ? `${data.updatedCount ?? targetBulkDistrictIds.length}টি জেলার ডেলিভারি রেট একসাথে আপডেট হয়েছে।`
          : `Updated delivery rates for ${data.updatedCount ?? targetBulkDistrictIds.length} districts.`,
      });
      setBulkBase1KgTaka('');
      setBulkExtraKgTaka('');
      setBulkBdPostKgTaka('');
      setBulkFreeAction('keep');
      await onRefreshWorkspace();
    } catch {
      setFeedback({
        type: 'error',
        text: bn ? 'নেটওয়ার্ক ত্রুটি: বাল্ক আপডেট হয়নি।' : 'Network error during bulk update.',
      });
    } finally {
      setSavingBulk(false);
    }
  };

  const handleConfirmResetDefaults = async () => {
    if (!isSuperAdmin || savingBulk) return;
    const idsToReset =
      targetBulkDistrictIds.length > 0
        ? targetBulkDistrictIds
        : BD_DISTRICTS.map((d) => d.id);
    setFeedback(null);
    setSavingBulk(true);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'bulk_upsert_district_rates',
          districtIds: idsToReset,
          resetToDefaults: true,
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        updatedCount?: number;
        errorBn?: string;
        errorEn?: string;
      };
      if (!res.ok || !data.success) {
        setFeedback({
          type: 'error',
          text:
            (bn ? data.errorBn : data.errorEn) ??
            (bn ? 'ডিফল্ট রেট রিসেট করা যায়নি।' : 'Could not reset to system defaults.'),
        });
        return;
      }
      setConfirmResetOpen(false);
      setFeedback({
        type: 'success',
        text: bn
          ? `${data.updatedCount ?? idsToReset.length}টি জেলা সিস্টেম ডিফল্ট রেটে রিসেট হয়েছে।`
          : `Reset ${data.updatedCount ?? idsToReset.length} districts to system defaults.`,
      });
      await onRefreshWorkspace();
    } catch {
      setFeedback({
        type: 'error',
        text: bn ? 'নেটওয়ার্ক ত্রুটি: রিসেট সম্পন্ন হয়নি।' : 'Network error during reset.',
      });
    } finally {
      setSavingBulk(false);
    }
  };

  const handleSaveSingleDistrict = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDistrict || !isSuperAdmin || savingSingle) return;
    const basePoisha = parseRateTakaToPoisha(editBase1KgTaka);
    const extraPoisha = parseRateTakaToPoisha(editExtraKgTaka);
    const bdPostPoisha = parseRateTakaToPoisha(editBdPostKgTaka);
    if (basePoisha === null || extraPoisha === null || bdPostPoisha === null) {
      setFeedback({
        type: 'error',
        text: bn
          ? 'প্রতিটি রেট শূন্য বা ধনাত্মক সংখ্যা হতে হবে।'
          : 'Every rate must be zero or a positive number.',
      });
      return;
    }
    setFeedback(null);
    setSavingSingle(true);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'upsert_district_rate',
          districtId: editingDistrict.districtId,
          base1KgPoisha: basePoisha,
          extraPerKgPoisha: extraPoisha,
          bdPostPerKgPoisha: bdPostPoisha,
          isFreeDeliveryDistrict: editFreeDistrict,
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        errorBn?: string;
        errorEn?: string;
      };
      if (!res.ok || !data.success) {
        setFeedback({
          type: 'error',
          text:
            (bn ? data.errorBn : data.errorEn) ??
            (bn ? 'জেলার রেট সংরক্ষণ করা যায়নি।' : 'Could not save district rate.'),
        });
        return;
      }
      setFeedback({
        type: 'success',
        text: bn
          ? `${editingDistrict.districtNameBn} জেলার ডেলিভারি রেট আপডেট হয়েছে।`
          : `Updated delivery rate for ${editingDistrict.districtNameEn}.`,
      });
      setEditingDistrict(null);
      await onRefreshWorkspace();
    } catch {
      setFeedback({
        type: 'error',
        text: bn ? 'নেটওয়ার্ক ত্রুটি: রেট সংরক্ষণ হয়নি।' : 'Network error while saving rate.',
      });
    } finally {
      setSavingSingle(false);
    }
  };

  // Live Simulator Calculation (exact same calculateDeliveryCharge engine as checkout!)
  const simResult = React.useMemo(() => {
    const rate =
      districtRates.find((d) => d.districtId === simDistrictId) ??
      districtRates[0] ?? {
        districtId: DHAKA_DISTRICT_ID,
        districtNameBn: 'ঢাকা',
        districtNameEn: 'Dhaka',
        base1KgPoisha: 6000,
        extraPerKgPoisha: 2000,
        bdPostPerKgPoisha: 1000,
        isFreeDeliveryDistrict: false,
      };
    const subtotalPoisha = Math.max(0, Math.round((Number(simSubtotalTaka) || 0) * 100));
    const thresholdPoisha = Math.max(0, Math.round((Number(thresholdTaka) || 0) * 100));
    const calc = calculateDeliveryCharge({
      method: simMethod,
      totalWeightGrams: Math.max(100, simWeightGrams),
      orderSubtotalPoisha: subtotalPoisha,
      freeDeliveryThresholdPoisha: thresholdPoisha,
      isGlobalFreeDelivery: globalFreeDelivery,
      isAllItemsFreeDelivery: rate.isFreeDeliveryDistrict,
      courierBaseRate1KgPoisha: rate.base1KgPoisha,
      courierExtraPerKgPoisha: rate.extraPerKgPoisha,
      bdPostPerKgPoisha: rate.bdPostPerKgPoisha,
    });
    const codPercent = Math.max(0, Number(simCodPercent) || 0);
    const totalPayablePoisha = subtotalPoisha + calc.finalChargePoisha;
    const estimatedCodFeePoisha =
      simPayment === 'cod' ? Math.round((totalPayablePoisha * codPercent) / 100) : 0;
    const merchantSubsidyPoisha = Math.max(
      0,
      calc.actualCourierCostPoisha - calc.finalChargePoisha
    );
    const remainingForFreePoisha =
      !calc.isFreeDeliveryApplied && thresholdPoisha > 0 && subtotalPoisha < thresholdPoisha
        ? thresholdPoisha - subtotalPoisha
        : 0;
    const freeReason = !calc.isFreeDeliveryApplied
      ? null
      : globalFreeDelivery
      ? bn
        ? 'গ্লোবাল ফ্রি ডেলিভারি চালু'
        : 'Global Free Delivery ON'
      : rate.isFreeDeliveryDistrict
      ? bn
        ? 'এই জেলায় ফ্রি ডেলিভারি চালু'
        : 'District Free Delivery ON'
      : bn
      ? 'মিনিমাম অর্ডার সীমা পূর্ণ হয়েছে'
      : 'Free-shipping threshold reached';

    return {
      rate,
      calc,
      subtotalPoisha,
      totalPayablePoisha,
      estimatedCodFeePoisha,
      merchantSubsidyPoisha,
      remainingForFreePoisha,
      freeReason,
      billedKg: Math.max(1, Math.ceil(Math.max(100, simWeightGrams) / 1000)),
    };
  }, [
    districtRates,
    simDistrictId,
    simWeightGrams,
    simSubtotalTaka,
    simMethod,
    simPayment,
    simCodPercent,
    thresholdTaka,
    globalFreeDelivery,
    bn,
  ]);

  return (
    <div className="space-y-4 [&_input:not([type=checkbox])]:text-base [&_select]:text-base lg:[&_input:not([type=checkbox])]:text-sm lg:[&_select]:text-sm">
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
            aria-label={bn ? 'বার্তা বন্ধ করুন' : 'Dismiss message'}
            className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* 1. Global Delivery & COD Rules Bar */}
      <form
        onSubmit={handleSaveGlobalRules}
        className="rounded-[var(--radius-md)] border border-border bg-surface p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <Settings2 className="h-4 w-4 text-ink shrink-0" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-ink flex items-center gap-1.5">
                <span>
                  {bn ? 'গ্লোবাল ডেলিভারি, ওজন ও COD নিয়ম' : 'Global Delivery, Weight & COD Rules'}
                </span>
                <FunctionInfoBadge
                  locale={locale}
                  titleBn="ডেলিভারি রেট ও ফ্রি শিপিং সূত্র"
                  titleEn="Delivery Rate & Free Shipping Formula"
                  explanationBn="মোট ডেলিভারি চার্জ = ১ম কেজি রেট + (অতিরিক্ত কেজি × অতিরিক্ত রেট)। গ্লোবাল ফ্রি ডেলিভারি বা নির্দিষ্ট টাকার বেশি অর্ডারে ফ্রি শিপিং চালু করলে কাস্টমার ৳০ দিবে কিন্তু কুরিয়ার খরচ নিচের সিমুলেটরে দেখা যাবে।"
                  explanationEn="Total fee = Base 1kg + (Extra kg × Extra/kg). When Global Free Delivery or minimum subtotal threshold triggers, customers pay ৳0 while merchant courier cost is tracked."
                />
              </h2>
              <p className="text-[11px] text-muted">
                {bn
                  ? 'চেকআউট ও অ্যাডমিন স্মার্ট অর্ডার এন্ট্রিতে তাৎক্ষণিক প্রয়োগ হয়।'
                  : 'Applies immediately to storefront checkout and Admin Smart Order Entry.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-muted tabular-nums">
            <span>
              {bn ? 'মোট জেলা:' : 'Districts:'}{' '}
              <strong className="text-ink">{summaryStats.total}</strong>
            </span>
            <span>
              {bn ? 'কাস্টমাইজড:' : 'Customized:'}{' '}
              <strong className="text-ink">{summaryStats.customizedCount}</strong>
            </span>
            <span>
              {bn ? 'ফ্রি জেলা:' : 'Free:'}{' '}
              <strong className="text-ink">{summaryStats.freeCount}</strong>
            </span>
            {defaultHubProvider && (
              <span>
                {bn ? 'ডিফল্ট COD চার্জ:' : 'Default COD fee:'}{' '}
                <strong className="text-ink">
                  {defaultHubProvider.name} ({defaultHubProvider.defaultCodFeePercent}%)
                </strong>
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-3">
            <label className="flex min-h-[44px] items-center gap-2.5 rounded-[var(--radius-md)] border border-border bg-bg px-3 py-2 cursor-pointer">
              <input
                type="checkbox"
                checked={globalFreeDelivery}
                disabled={!isSuperAdmin || savingGlobal}
                onChange={(e) => setGlobalFreeDelivery(e.target.checked)}
                className="h-4 w-4 accent-ink"
              />
              <span className="text-xs font-medium text-ink">
                {bn ? 'সারা দেশে গ্লোবাল ফ্রি ডেলিভারি' : 'Global Free Delivery (All 64)'}
              </span>
            </label>
          </div>

          <div className="lg:col-span-3">
            <label
              htmlFor={`${idPrefix}-free-threshold`}
              className="mb-1 block text-[11px] font-medium text-muted"
            >
              {bn ? 'ফ্রি ডেলিভারি মিনিমাম অর্ডার (৳)' : 'Free Delivery Threshold (৳)'}
            </label>
            <Input
              id={`${idPrefix}-free-threshold`}
              type="number"
              min="0"
              step="1"
              disabled={!isSuperAdmin || savingGlobal}
              value={thresholdTaka}
              onChange={(e) => setThresholdTaka(e.target.value)}
              placeholder="0 = off"
            />
          </div>

          <div className="lg:col-span-3">
            <label
              htmlFor={`${idPrefix}-bdpost-default`}
              className="mb-1 block text-[11px] font-medium text-muted"
            >
              {bn ? 'ডাক বিভাগ ডিফল্ট প্রতি কেজি (৳)' : 'BD Post Default / kg (৳)'}
            </label>
            <Input
              id={`${idPrefix}-bdpost-default`}
              type="number"
              min="0"
              step="0.01"
              disabled={!isSuperAdmin || savingGlobal}
              value={bdPostDefaultTaka}
              onChange={(e) => setBdPostDefaultTaka(e.target.value)}
            />
          </div>

          <div className="lg:col-span-3 flex justify-end">
            <Button
              type="submit"
              variant="primary"
              size="sm"
              isLoading={savingGlobal}
              disabled={!isSuperAdmin}
              className="w-full sm:w-auto"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              {bn ? 'গ্লোবাল নিয়ম সেভ করুন' : 'Save Global Rules'}
            </Button>
          </div>
        </div>
      </form>

      {/* 2. Bulk Zone / Division / Selected Editor */}
      <form
        onSubmit={handleApplyBulkUpdate}
        className="rounded-[var(--radius-md)] border border-border bg-surface p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-ink shrink-0" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-ink">
              {bn ? 'জোন / বিভাগভিত্তিক বাল্ক রেট আপডেট' : 'Bulk Zone & Division Rate Editor'}
            </h3>
            <span className="text-xs text-muted tabular-nums">
              ({targetBulkDistrictIds.length} {bn ? 'জেলা লক্ষ্যভুক্ত' : 'districts targeted'})
            </span>
          </div>

          <div className="flex items-center gap-2">
            {!confirmResetOpen ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!isSuperAdmin || savingBulk}
                onClick={() => setConfirmResetOpen(true)}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                {bn ? 'সিস্টেম ডিফল্টে রিসেট' : 'Reset to Defaults'}
              </Button>
            ) : (
              <div className="flex flex-wrap items-center gap-2 rounded-[var(--radius-sm)] border border-danger/40 bg-danger/10 px-2.5 py-1 text-xs">
                <span className="font-medium text-danger">
                  {bn
                    ? `${targetBulkDistrictIds.length || 64}টি জেলা ডিফল্টে ফেরত নেবেন?`
                    : `Reset ${targetBulkDistrictIds.length || 64} districts to defaults?`}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  isLoading={savingBulk}
                  onClick={() => void handleConfirmResetDefaults()}
                >
                  {bn ? 'হ্যাঁ, রিসেট করুন' : 'Confirm Reset'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setConfirmResetOpen(false)}
                >
                  {bn ? 'বাতিল' : 'Cancel'}
                </Button>
              </div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-3">
            <label
              htmlFor={`${idPrefix}-bulk-scope`}
              className="mb-1 block text-[11px] font-medium text-muted"
            >
              {bn ? 'টার্গেট জোন / বিভাগ' : 'Target Zone / Scope'}
            </label>
            <select
              id={`${idPrefix}-bulk-scope`}
              value={bulkScope}
              onChange={(e) => setBulkScope(e.target.value as BulkScopeKey)}
              className="w-full min-h-[44px] px-3 py-2 text-xs border border-border rounded-[var(--radius-md)] bg-bg text-ink"
            >
              <option value="inside_dhaka">
                {bn ? 'ঢাকার ভেতরে (১ জেলা — ঢাকা)' : 'Inside Dhaka (1 district)'}
              </option>
              <option value="sub_dhaka">
                {bn
                  ? 'সাব-ঢাকা (৫ জেলা — গাজীপুর, নারায়ণগঞ্জ…)'
                  : 'Sub-Dhaka (5 districts)'}
              </option>
              <option value="outside_dhaka">
                {bn ? 'ঢাকার বাইরে (৫৮ জেলা)' : 'Outside Dhaka (58 districts)'}
              </option>
              <option value="selected">
                {bn
                  ? `সিলেক্টেড সারি (${selectedDistrictIds.size})`
                  : `Selected Rows (${selectedDistrictIds.size})`}
              </option>
              <option value="all">{bn ? 'সব ৬৪ জেলা' : 'All 64 Districts'}</option>
              <optgroup label={bn ? '৮টি বিভাগ' : '8 Divisions'}>
                {BD_DIVISIONS.map((div) => (
                  <option key={div.id} value={`division:${div.id}`}>
                    {bn
                      ? `${div.name_bn} বিভাগ (${div.districtCount} জেলা)`
                      : `${div.name_en} Division (${div.districtCount})`}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

          <div className="lg:col-span-2">
            <label
              htmlFor={`${idPrefix}-bulk-base`}
              className="mb-1 block text-[11px] font-medium text-muted"
            >
              {bn ? '১ম কেজি রেট (৳)' : 'Base 1kg (৳)'}
            </label>
            <Input
              id={`${idPrefix}-bulk-base`}
              type="number"
              min="0"
              step="0.01"
              value={bulkBase1KgTaka}
              onChange={(e) => setBulkBase1KgTaka(e.target.value)}
              placeholder={bn ? 'অপরিবর্তিত' : 'Keep'}
            />
          </div>

          <div className="lg:col-span-2">
            <label
              htmlFor={`${idPrefix}-bulk-extra`}
              className="mb-1 block text-[11px] font-medium text-muted"
            >
              {bn ? 'অতিরিক্ত / কেজি (৳)' : 'Extra / kg (৳)'}
            </label>
            <Input
              id={`${idPrefix}-bulk-extra`}
              type="number"
              min="0"
              step="0.01"
              value={bulkExtraKgTaka}
              onChange={(e) => setBulkExtraKgTaka(e.target.value)}
              placeholder={bn ? 'অপরিবর্তিত' : 'Keep'}
            />
          </div>

          <div className="lg:col-span-2">
            <label
              htmlFor={`${idPrefix}-bulk-bdpost`}
              className="mb-1 block text-[11px] font-medium text-muted"
            >
              {bn ? 'ডাক বিভাগ / কেজি (৳)' : 'BD Post / kg (৳)'}
            </label>
            <Input
              id={`${idPrefix}-bulk-bdpost`}
              type="number"
              min="0"
              step="0.01"
              value={bulkBdPostKgTaka}
              onChange={(e) => setBulkBdPostKgTaka(e.target.value)}
              placeholder={bn ? 'অপরিবর্তিত' : 'Keep'}
            />
          </div>

          <div className="lg:col-span-2">
            <label
              htmlFor={`${idPrefix}-bulk-free`}
              className="mb-1 block text-[11px] font-medium text-muted"
            >
              {bn ? 'ফ্রি ডেলিভারি' : 'Free Delivery'}
            </label>
            <select
              id={`${idPrefix}-bulk-free`}
              value={bulkFreeAction}
              onChange={(e) => setBulkFreeAction(e.target.value as BulkFreeAction)}
              className="w-full min-h-[44px] px-2.5 py-2 text-xs border border-border rounded-[var(--radius-md)] bg-bg text-ink"
            >
              <option value="keep">{bn ? 'অপরিবর্তিত' : 'Keep current'}</option>
              <option value="free">{bn ? 'ফ্রি চালু করুন' : 'Enable Free'}</option>
              <option value="paid">{bn ? 'ফ্রি বন্ধ (পেইড)' : 'Disable Free'}</option>
            </select>
          </div>

          <div className="lg:col-span-1 flex justify-end">
            <Button
              type="submit"
              variant="primary"
              size="sm"
              isLoading={savingBulk}
              disabled={!isSuperAdmin || targetBulkDistrictIds.length === 0}
              className="w-full"
            >
              {bn ? 'প্রয়োগ' : 'Apply'}
            </Button>
          </div>
        </div>
      </form>

      {/* 3. Main 2-Column Workspace: 64-District Interactive Table (8 cols) + Live Checkout Simulator (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: 64-District Interactive Table */}
        <div className="lg:col-span-8 rounded-[var(--radius-md)] border border-border bg-surface overflow-hidden">
          <div className="p-3 border-b border-border bg-bg/50 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-ink shrink-0" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-ink">
                  {bn ? '৬৪ জেলার ডেলিভারি রেট টেবিল' : '64-District Delivery Rate Table'}
                </h3>
                <span className="text-xs text-muted tabular-nums">
                  ({filteredRates.length}/{enrichedRates.length})
                </span>
              </div>
              {selectedDistrictIds.size > 0 && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-medium text-ink tabular-nums">
                    {selectedDistrictIds.size} {bn ? 'সিলেক্টেড' : 'selected'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setBulkScope('selected')}
                    className="underline text-ink hover:opacity-80 cursor-pointer"
                  >
                    {bn ? 'বাল্ক এডিটে নিন' : 'Use in bulk edit'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedDistrictIds(new Set())}
                    className="underline text-muted hover:text-ink cursor-pointer"
                  >
                    {bn ? 'মুছুন' : 'Clear'}
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted"
                  aria-hidden="true"
                />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={bn ? 'জেলা খুঁজুন…' : 'Search district…'}
                  className="pl-8"
                />
              </div>

              <select
                aria-label={bn ? 'বিভাগ ফিল্টার' : 'Filter by division'}
                value={divisionFilter}
                onChange={(e) =>
                  setDivisionFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
                }
                className="w-full min-h-[44px] px-2.5 py-2 text-xs border border-border rounded-[var(--radius-md)] bg-bg text-ink"
              >
                <option value="all">{bn ? 'সব বিভাগ (৮)' : 'All Divisions (8)'}</option>
                {BD_DIVISIONS.map((div) => (
                  <option key={div.id} value={div.id}>
                    {bn ? div.name_bn : div.name_en}
                  </option>
                ))}
              </select>

              <select
                aria-label={bn ? 'জোন ফিল্টার' : 'Filter by zone'}
                value={zoneFilter}
                onChange={(e) => setZoneFilter(e.target.value as DeliveryZoneKey | 'all')}
                className="w-full min-h-[44px] px-2.5 py-2 text-xs border border-border rounded-[var(--radius-md)] bg-bg text-ink"
              >
                <option value="all">{bn ? 'সব জোন' : 'All Zones'}</option>
                <option value="inside_dhaka">{bn ? 'ঢাকার ভেতরে' : 'Inside Dhaka'}</option>
                <option value="sub_dhaka">{bn ? 'সাব-ঢাকা' : 'Sub-Dhaka'}</option>
                <option value="outside_dhaka">{bn ? 'ঢাকার বাইরে' : 'Outside Dhaka'}</option>
              </select>

              <select
                aria-label={bn ? 'স্ট্যাটাস ফিল্টার' : 'Filter by status'}
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'all' | 'customized' | 'free')
                }
                className="w-full min-h-[44px] px-2.5 py-2 text-xs border border-border rounded-[var(--radius-md)] bg-bg text-ink"
              >
                <option value="all">{bn ? 'সব জেলা' : 'All Statuses'}</option>
                <option value="customized">
                  {bn ? `কাস্টমাইজড (${summaryStats.customizedCount})` : `Customized (${summaryStats.customizedCount})`}
                </option>
                <option value="free">
                  {bn ? `ফ্রি ডেলিভারি (${summaryStats.freeCount})` : `Free Delivery (${summaryStats.freeCount})`}
                </option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-bg border-b border-border text-[11px] font-semibold text-muted">
                <tr>
                  <th className="px-3 py-2.5 w-10 text-center">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAllFiltered}
                      aria-label={bn ? 'সব ফিল্টারকৃত জেলা সিলেক্ট করুন' : 'Select all filtered districts'}
                      className="h-4 w-4 cursor-pointer accent-ink"
                    />
                  </th>
                  <th className="px-3 py-2.5">{bn ? 'জেলা ও বিভাগ' : 'District & Division'}</th>
                  <th className="px-3 py-2.5">{bn ? 'জোন' : 'Zone'}</th>
                  <th className="px-3 py-2.5 text-right">{bn ? '১ম কেজি' : 'Base 1kg'}</th>
                  <th className="px-3 py-2.5 text-right">{bn ? 'অতিরিক্ত/কেজি' : 'Extra/kg'}</th>
                  <th className="px-3 py-2.5 text-right">{bn ? 'ডাক/কেজি' : 'BD Post/kg'}</th>
                  <th className="px-3 py-2.5 text-center">{bn ? 'ফ্রি?' : 'Free?'}</th>
                  <th className="px-3 py-2.5 text-right">{bn ? 'এডিট' : 'Edit'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredRates.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-xs text-muted">
                      {bn ? 'কোনো জেলা পাওয়া যায়নি।' : 'No matching districts found.'}
                    </td>
                  </tr>
                ) : (
                  filteredRates.map(({ record, divisionNameBn, divisionNameEn, zone, isCustomized }) => {
                    const checked = selectedDistrictIds.has(record.districtId);
                    return (
                      <tr
                        key={record.districtId}
                        className={`transition ${
                          checked ? 'bg-ink/[0.04]' : 'hover:bg-bg/60'
                        }`}
                      >
                        <td className="px-3 py-2 text-center">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleDistrictRow(record.districtId)}
                            aria-label={record.districtNameEn}
                            className="h-4 w-4 cursor-pointer accent-ink"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium text-ink">
                              {bn ? record.districtNameBn : record.districtNameEn}
                            </span>
                            {isCustomized && (
                              <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                                {bn ? 'কাস্টম' : 'Custom'}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-muted">
                            {bn
                              ? `${record.districtNameEn} · ${divisionNameBn}`
                              : `${record.districtNameBn} · ${divisionNameEn}`}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-muted whitespace-nowrap">
                          {zoneLabel(zone, bn)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-ink whitespace-nowrap">
                          {formatPoishaToBdt(record.base1KgPoisha, locale)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-ink whitespace-nowrap">
                          {formatPoishaToBdt(record.extraPerKgPoisha, locale)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-ink whitespace-nowrap">
                          {formatPoishaToBdt(record.bdPostPerKgPoisha, locale)}
                        </td>
                        <td className="px-3 py-2 text-center">
                          {record.isFreeDeliveryDistrict || globalFreeDelivery ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              {bn ? 'ফ্রি' : 'Free'}
                            </span>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setSimDistrictId(record.districtId)}
                              title={bn ? 'সিমুলেটরে টেস্ট করুন' : 'Test in simulator'}
                              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-[var(--radius-sm)] text-muted hover:text-ink hover:bg-bg transition cursor-pointer"
                            >
                              <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={!isSuperAdmin}
                              onClick={() => openEditSheet(record)}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-[var(--radius-sm)] border border-border bg-bg px-2.5 py-1 text-[11px] font-medium text-ink hover:bg-ink hover:text-bg transition disabled:opacity-50 cursor-pointer"
                            >
                              <Edit3 className="h-3 w-3" aria-hidden="true" />
                              {bn ? 'এডিট' : 'Edit'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right: Live Checkout & Delivery Cost Simulator */}
        <div className="lg:col-span-4 rounded-[var(--radius-md)] border border-border bg-surface p-4 space-y-4 lg:sticky lg:top-4">
          <div className="flex items-center gap-2 border-b border-border pb-2.5">
            <Calculator className="h-4 w-4 text-ink shrink-0" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-semibold text-ink">
                {bn ? 'লাইভ চেকআউট ডেলিভারি সিমুলেটর' : 'Live Checkout Fee Simulator'}
              </h3>
              <p className="text-[11px] text-muted">
                {bn
                  ? 'কাস্টমারের বিল বনাম আপনার প্রকৃত কুরিয়ার খরচ যাচাই করুন'
                  : 'Preview customer delivery charge vs merchant courier cost'}
              </p>
            </div>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label
                htmlFor={`${idPrefix}-sim-district`}
                className="mb-1 block text-[11px] font-medium text-muted"
              >
                {bn ? 'জেলা নির্বাচন' : 'District'}
              </label>
              <select
                id={`${idPrefix}-sim-district`}
                value={simDistrictId}
                onChange={(e) => setSimDistrictId(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 py-2 text-xs border border-border rounded-[var(--radius-md)] bg-bg text-ink"
              >
                {districtRates.map((d) => (
                  <option key={d.districtId} value={d.districtId}>
                    {bn ? `${d.districtNameBn} (${d.districtNameEn})` : `${d.districtNameEn} (${d.districtNameBn})`}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor={`${idPrefix}-sim-weight`}
                  className="text-[11px] font-medium text-muted"
                >
                  {bn ? 'মোট ওজন (গ্রাম)' : 'Parcel Weight (grams)'}
                </label>
                <span className="text-[11px] font-mono tabular-nums text-muted">
                  {(simWeightGrams / 1000).toFixed(2)} kg → {simResult.billedKg} kg{' '}
                  {bn ? 'স্ল্যাব' : 'slab'}
                </span>
              </div>
              <Input
                id={`${idPrefix}-sim-weight`}
                type="number"
                min={100}
                step={100}
                value={simWeightGrams}
                onChange={(e) => setSimWeightGrams(Math.max(100, Number(e.target.value) || 500))}
              />
              <div className="mt-1.5 flex flex-wrap gap-1">
                {WEIGHT_PRESETS_GRAMS.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setSimWeightGrams(g)}
                    className={`rounded-[var(--radius-sm)] border px-2 py-1 text-[11px] font-mono tabular-nums transition cursor-pointer ${
                      simWeightGrams === g
                        ? 'border-ink bg-ink text-bg'
                        : 'border-border bg-bg text-muted hover:text-ink'
                    }`}
                  >
                    {g >= 1000 ? `${g / 1000}kg` : `${g}g`}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor={`${idPrefix}-sim-subtotal`}
                  className="mb-1 block text-[11px] font-medium text-muted"
                >
                  {bn ? 'অর্ডার সাবটোটাল (৳)' : 'Order Subtotal (৳)'}
                </label>
                <Input
                  id={`${idPrefix}-sim-subtotal`}
                  type="number"
                  min={0}
                  step={50}
                  value={simSubtotalTaka}
                  onChange={(e) => setSimSubtotalTaka(e.target.value)}
                />
              </div>
              <div>
                <label
                  htmlFor={`${idPrefix}-sim-cod-pct`}
                  className="mb-1 block text-[11px] font-medium text-muted"
                >
                  {bn ? 'কুরিয়ার COD ফি (%)' : 'Courier COD Fee (%)'}
                </label>
                <Input
                  id={`${idPrefix}-sim-cod-pct`}
                  type="number"
                  min={0}
                  max={10}
                  step={0.1}
                  value={simCodPercent}
                  onChange={(e) => setSimCodPercent(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="mb-1 block text-[11px] font-medium text-muted">
                  {bn ? 'ডেলিভারি মাধ্যম' : 'Method'}
                </span>
                <div className="grid grid-cols-2 rounded-[var(--radius-sm)] border border-border bg-bg p-0.5">
                  <button
                    type="button"
                    onClick={() => setSimMethod('courier')}
                    className={`min-h-[36px] text-[11px] font-medium rounded-[var(--radius-sm)] cursor-pointer ${
                      simMethod === 'courier' ? 'bg-ink text-bg' : 'text-muted hover:text-ink'
                    }`}
                  >
                    {bn ? 'কুরিয়ার' : 'Courier'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSimMethod('post_office')}
                    className={`min-h-[36px] text-[11px] font-medium rounded-[var(--radius-sm)] cursor-pointer ${
                      simMethod === 'post_office' ? 'bg-ink text-bg' : 'text-muted hover:text-ink'
                    }`}
                  >
                    {bn ? 'ডাক বিভাগ' : 'BD Post'}
                  </button>
                </div>
              </div>

              <div>
                <span className="mb-1 block text-[11px] font-medium text-muted">
                  {bn ? 'পেমেন্ট ধরন' : 'Payment'}
                </span>
                <div className="grid grid-cols-2 rounded-[var(--radius-sm)] border border-border bg-bg p-0.5">
                  <button
                    type="button"
                    onClick={() => setSimPayment('cod')}
                    className={`min-h-[36px] text-[11px] font-medium rounded-[var(--radius-sm)] cursor-pointer ${
                      simPayment === 'cod' ? 'bg-ink text-bg' : 'text-muted hover:text-ink'
                    }`}
                  >
                    COD
                  </button>
                  <button
                    type="button"
                    onClick={() => setSimPayment('prepaid')}
                    className={`min-h-[36px] text-[11px] font-medium rounded-[var(--radius-sm)] cursor-pointer ${
                      simPayment === 'prepaid' ? 'bg-ink text-bg' : 'text-muted hover:text-ink'
                    }`}
                  >
                    {bn ? 'প্রিপেইড' : 'Prepaid'}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Live Breakdown Output */}
          <div className="rounded-[var(--radius-sm)] border border-border bg-bg p-3.5 space-y-2.5 text-xs">
            <div className="flex items-baseline justify-between">
              <span className="text-muted">
                {bn ? 'কাস্টমারের ডেলিভারি চার্জ' : 'Customer Delivery Fee'}
              </span>
              <span className="text-lg font-semibold font-mono tabular-nums text-ink">
                {formatPoishaToBdt(simResult.calc.finalChargePoisha, locale)}
              </span>
            </div>

            {simResult.freeReason && (
              <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                {simResult.freeReason}
              </div>
            )}

            {simResult.remainingForFreePoisha > 0 && (
              <div className="text-[11px] text-muted tabular-nums">
                {bn
                  ? `আরও ${formatPoishaToBdt(simResult.remainingForFreePoisha, locale)} অর্ডার করলে ফ্রি ডেলিভারি আনলক হবে।`
                  : `Add ${formatPoishaToBdt(simResult.remainingForFreePoisha, locale)} more to unlock free shipping.`}
              </div>
            )}

            <div className="border-t border-border pt-2 space-y-1.5 tabular-nums">
              <div className="flex items-center justify-between">
                <span className="text-muted">
                  {bn ? 'কুরিয়ারের প্রকৃত খরচ' : 'Actual Courier Cost'}
                </span>
                <span className="font-mono text-ink">
                  {formatPoishaToBdt(simResult.calc.actualCourierCostPoisha, locale)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted">
                  {bn ? 'মার্চেন্ট ডেলিভারি ভর্তুকি' : 'Merchant Delivery Subsidy'}
                </span>
                <span
                  className={`font-mono ${
                    simResult.merchantSubsidyPoisha > 0
                      ? 'font-semibold text-amber-700 dark:text-amber-400'
                      : 'text-muted'
                  }`}
                >
                  {formatPoishaToBdt(simResult.merchantSubsidyPoisha, locale)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted">
                  {bn ? `আনুমানিক COD ফি (${simCodPercent || 0}%)` : `Est. COD Fee (${simCodPercent || 0}%)`}
                </span>
                <span className="font-mono text-ink">
                  {formatPoishaToBdt(simResult.estimatedCodFeePoisha, locale)}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-border pt-1.5 font-semibold text-ink">
                <span>{bn ? 'গ্রাহকের সর্বমোট বিল' : 'Customer Total Payable'}</span>
                <span className="font-mono">
                  {formatPoishaToBdt(simResult.totalPayablePoisha, locale)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Single-District Edit Sheet */}
      <ResponsiveSheet
        open={Boolean(editingDistrict)}
        onOpenChange={(open) => {
          if (!open) setEditingDistrict(null);
        }}
        title={
          editingDistrict
            ? bn
              ? `${editingDistrict.districtNameBn} (${editingDistrict.districtNameEn}) — রেট এডিট`
              : `Edit Rate — ${editingDistrict.districtNameEn}`
            : bn
            ? 'ডেলিভারি রেট এডিট'
            : 'Edit Delivery Rate'
        }
      >
        {editingDistrict && (
          <form onSubmit={handleSaveSingleDistrict} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Input
                label={bn ? 'কুরিয়ার ১ম কেজি (৳)' : 'Courier Base 1kg (৳)'}
                type="number"
                min="0"
                step="0.01"
                value={editBase1KgTaka}
                onChange={(e) => setEditBase1KgTaka(e.target.value)}
                required
              />
              <Input
                label={bn ? 'অতিরিক্ত প্রতি কেজি (৳)' : 'Extra per kg (৳)'}
                type="number"
                min="0"
                step="0.01"
                value={editExtraKgTaka}
                onChange={(e) => setEditExtraKgTaka(e.target.value)}
                required
              />
              <Input
                label={bn ? 'ডাক বিভাগ প্রতি কেজি (৳)' : 'BD Post per kg (৳)'}
                type="number"
                min="0"
                step="0.01"
                value={editBdPostKgTaka}
                onChange={(e) => setEditBdPostKgTaka(e.target.value)}
                required
              />
            </div>

            <label className="flex min-h-[44px] items-center gap-2.5 rounded-[var(--radius-md)] border border-border bg-bg px-3 py-2 cursor-pointer">
              <input
                type="checkbox"
                checked={editFreeDistrict}
                onChange={(e) => setEditFreeDistrict(e.target.checked)}
                className="h-4 w-4 accent-ink"
              />
              <span className="font-medium text-ink">
                {bn ? 'এই জেলায় ফ্রি ডেলিভারি চালু করুন (৳০)' : 'Enable Free Delivery in this district (৳0)'}
              </span>
            </label>

            <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setEditingDistrict(null)}
              >
                {bn ? 'বাতিল' : 'Cancel'}
              </Button>
              <Button type="submit" variant="primary" isLoading={savingSingle}>
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                {bn ? 'সংরক্ষণ করুন' : 'Save Rate'}
              </Button>
            </div>
          </form>
        )}
      </ResponsiveSheet>
    </div>
  );
}
