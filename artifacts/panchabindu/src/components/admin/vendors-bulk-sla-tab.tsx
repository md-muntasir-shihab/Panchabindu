'use client';

// Tab 5 of the unified 'ভেন্ডরস' dashboard:
//   1. Bulk Export (CSV & JSON) for Vendor Profiles, Payouts Register, and Escrow Ledger
//   2. 2-Step Bulk Import (Upload/Paste -> Dry-Run Preview & Validation -> Commit Valid Rows)
//   3. SLA Scorecard & Multi-Supplier Offers + Cross-Vendor Commission Register

import * as React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  AlertCircle,
  Award,
  CheckCircle2,
  Download,
  FileJson,
  FileSpreadsheet,
  Play,
  ReceiptText,
  Upload,
} from 'lucide-react';
import { adminFetch as fetch } from '@/lib/admin/admin-fetch';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { formatPoishaToBdt } from '@/lib/money';
import { Badge, Button, Card, EmptyState } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';
import { VendorCommissionPanel } from './vendor-commission-panel';
import { MultiSupplierOffersSection } from './vendors-hub-panel';
import type { OrderGridRowDTO } from '@/types/domain';
import type { VendorProfileRecord } from '@/lib/admin/phase4b-service';
import type { Product360VariantDTO } from '@/lib/admin/phase4c-service';
import type { VendorScorecardRowDTO } from '@/lib/admin/phase6-service';
import type {
  SupplierProductOfferRecord,
  VendorFulfillmentGroupRecord,
} from '@/lib/admin/phase7-service';
import type {
  AdminVendorBulkDataset,
  AdminVendorBulkFormat,
  AdminVendorBulkImportResult,
} from '@/lib/vendor/vendor-types';

export interface VendorsBulkSlaTabProps {
  locale: 'bn' | 'en';
  isSuperAdmin: boolean;
  vendors: VendorProfileRecord[];
  product360: Product360VariantDTO[];
  orders: Array<Partial<OrderGridRowDTO>>;
  vendorScorecards: VendorScorecardRowDTO[];
  supplierOffers: SupplierProductOfferRecord[];
  fulfillmentGroups: VendorFulfillmentGroupRecord[];
  busyAction: string | null;
  onPostWorkspace: (
    actionKey: string,
    body: Record<string, unknown>,
    successMsg: string
  ) => Promise<Record<string, unknown> | null>;
  onRefreshAll: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'warning') => void;
  onOpenVendorProfile: (vendorId: string, initialTab?: 'overview' | 'commissions') => void;
}

const SAMPLE_TEMPLATES: Record<AdminVendorBulkDataset, Record<AdminVendorBulkFormat, string>> = {
  profiles: {
    csv: [
      'businessNameBn,businessNameEn,ownerNameBn,contactPhone,payoutMethodBn,payoutAccountNo,escrowHoldDaysOverride,status',
      'ঢাকা ক্র্যাফটস,Dhaka Crafts,করিম আহমেদ,01711223344,বিকাশ মার্চেন্ট,01711223344,7,pending_onboarding',
    ].join('\n'),
    json: JSON.stringify(
      [
        {
          businessNameBn: 'ঢাকা ক্র্যাফটস',
          businessNameEn: 'Dhaka Crafts',
          ownerNameBn: 'করিম আহমেদ',
          contactPhone: '01711223344',
          payoutMethodBn: 'বিকাশ মার্চেন্ট',
          payoutAccountNo: '01711223344',
          escrowHoldDaysOverride: 7,
          status: 'pending_onboarding',
        },
      ],
      null,
      2
    ),
  },
  payouts: {
    csv: [
      'vendorCode,requestedAmountBdt,feeBdt,payoutMethodBn,payoutAccountNo,paymentTrxId,noteBn',
      'VND-1001,2500,46.25,বিকাশ (bKash),01711223344,TRX-BULK-001,ব্যাংক/বিকাশ বাল্ক পেআউট',
    ].join('\n'),
    json: JSON.stringify(
      [
        {
          vendorCode: 'VND-1001',
          requestedAmountBdt: 2500,
          feeBdt: 46.25,
          payoutMethodBn: 'বিকাশ (bKash)',
          payoutAccountNo: '01711223344',
          paymentTrxId: 'TRX-BULK-001',
          noteBn: 'ব্যাংক/বিকাশ বাল্ক পেআউট',
        },
      ],
      null,
      2
    ),
  },
  ledger: {
    csv: [
      'vendorCode,entryType,escrowBucket,amountBdt,orderNo,referenceNo,descriptionBn',
      'VND-1001,MANUAL_ADJUSTMENT,available,500,,ADJ-2026-01,বোনাস বা সমন্বয় ক্রেডিট',
    ].join('\n'),
    json: JSON.stringify(
      [
        {
          vendorCode: 'VND-1001',
          entryType: 'MANUAL_ADJUSTMENT',
          escrowBucket: 'available',
          amountBdt: 500,
          orderNo: '',
          referenceNo: 'ADJ-2026-01',
          descriptionBn: 'বোনাস বা সমন্বয় ক্রেডিট',
        },
      ],
      null,
      2
    ),
  },
};

export function VendorsBulkSlaTab({
  locale,
  isSuperAdmin,
  vendors,
  product360,
  orders,
  vendorScorecards,
  supplierOffers,
  fulfillmentGroups,
  busyAction,
  onPostWorkspace,
  onRefreshAll,
  onNotify,
  onOpenVendorProfile,
}: VendorsBulkSlaTabProps) {
  const bn = locale === 'bn';
  const t = (b: string, e: string) => (bn ? b : e);
  const money = (p: number) => formatPoishaToBdt(p, locale);
  const num = (n: number) => formatLocaleNumber(n, locale);
  const prefersReducedMotion = useReducedMotion();

  const [dataset, setDataset] = React.useState<AdminVendorBulkDataset>('profiles');
  const [format, setFormat] = React.useState<AdminVendorBulkFormat>('csv');
  const [rawPayload, setRawPayload] = React.useState('');
  const [exportingKey, setExportingKey] = React.useState<string | null>(null);
  const [importBusy, setImportBusy] = React.useState<'dry_run' | 'commit' | null>(null);
  const [previewResult, setPreviewResult] = React.useState<AdminVendorBulkImportResult | null>(
    null
  );
  const [activeSubSection, setActiveSubSection] = React.useState<
    'bulk' | 'sla' | 'commissions'
  >('bulk');

  // Reset preview whenever dataset, format, or text payload changes
  const handlePayloadChange = (next: string) => {
    setRawPayload(next);
    if (previewResult) setPreviewResult(null);
  };

  const handleDownloadExport = async (
    targetDataset: AdminVendorBulkDataset,
    targetFormat: AdminVendorBulkFormat
  ) => {
    const key = `${targetDataset}:${targetFormat}`;
    setExportingKey(key);
    try {
      const res = await fetch(
        `/api/admin/vendors?export=${encodeURIComponent(targetFormat)}&dataset=${encodeURIComponent(targetDataset)}`,
        { cache: 'no-store' }
      );
      if (!res.ok) {
        onNotify(t('এক্সপোর্ট ডাউনলোড ব্যর্থ হয়েছে।', 'Export download failed.'), 'error');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `panchabindu-vendors-${targetDataset}-${new Date().toISOString().slice(0, 10)}.${targetFormat}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify(
        t(
          `${targetDataset.toUpperCase()} (${targetFormat.toUpperCase()}) ফাইল ডাউনলোড হয়েছে।`,
          `Downloaded ${targetDataset}.${targetFormat}`
        ),
        'success'
      );
    } catch {
      onNotify(t('এক্সপোর্ট করার সময় নেটওয়ার্ক ত্রুটি হয়েছে।', 'Network error during export.'), 'error');
    } finally {
      setExportingKey(null);
    }
  };

  const handleFileUpload = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    if (file.name.toLowerCase().endsWith('.json')) {
      setFormat('json');
    } else if (file.name.toLowerCase().endsWith('.csv')) {
      setFormat('csv');
    }
    handlePayloadChange(text);
  };

  const runBulkImport = async (dryRun: boolean) => {
    if (!rawPayload.trim()) {
      onNotify(t('অনুগ্রহ করে CSV বা JSON ডেটা দিন।', 'Please provide CSV or JSON data.'), 'warning');
      return;
    }
    setImportBusy(dryRun ? 'dry_run' : 'commit');
    try {
      const res = await fetch('/api/admin/vendors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // `content` is the key the server schema requires (POST /api/admin/vendors,
        // operation "bulk_import"); it rejected a `rawPayload` body with a 400.
        body: JSON.stringify({
          operation: 'bulk_import',
          dataset,
          format,
          content: rawPayload,
          dryRun,
        }),
      });
      const data = (await res.json()) as AdminVendorBulkImportResult;
      if (!res.ok || !data.success) {
        onNotify(
          (locale === 'bn' && data.errorBn) || t('বাল্ক ইমপোর্ট প্রসেস ব্যর্থ হয়েছে।', 'Bulk import processing failed.'),
          'error'
        );
        return;
      }
      setPreviewResult(data);
      if (dryRun) {
        onNotify(
          t(
            `ড্রাই-রান সম্পন্ন: ${data.validCount}টি ভ্যালিড, ${data.duplicateSkippedCount}টি ডুপ্লিকেট, ${data.errorCount}টি ত্রুটি।`,
            `Dry-run complete: ${data.validCount} valid, ${data.duplicateSkippedCount} duplicates, ${data.errorCount} errors.`
          ),
          data.errorCount > 0 ? 'warning' : 'success'
        );
      } else {
        onNotify(
          t(
            `ইমপোর্ট সফল: ${data.committedCount}টি নতুন রেকর্ড সংরক্ষিত হয়েছে।`,
            `Import committed: ${data.committedCount} records saved.`
          ),
          'success'
        );
        await onRefreshAll();
      }
    } catch {
      onNotify(t('বাল্ক ইমপোর্টে নেটওয়ার্ক ত্রুটি হয়েছে।', 'Network error during bulk import.'), 'error');
    } finally {
      setImportBusy(null);
    }
  };

  const datasetsMeta: Array<{
    key: AdminVendorBulkDataset;
    labelBn: string;
    labelEn: string;
    hintBn: string;
    hintEn: string;
  }> = [
    {
      key: 'profiles',
      labelBn: 'ভেন্ডর প্রোফাইল ও শর্ত',
      labelEn: 'Vendor Profiles & Terms',
      hintBn: 'নাম, কোড, মালিক, ফোন, পেআউট মাধ্যম ও হোল্ড দিন',
      hintEn: 'Business, owner, phone, payout channel, hold days',
    },
    {
      key: 'payouts',
      labelBn: 'পেআউট রেজিস্টার',
      labelEn: 'Payouts Register',
      hintBn: 'ভেন্ডর কোড, পরিশোধিত টাকা, ফি, মাধ্যম, অ্যাকাউন্ট ও TrxID',
      hintEn: 'Vendor code, amount, fee, channel, account, TrxID',
    },
    {
      key: 'ledger',
      labelBn: 'এসক্রো ও অ্যাডজাস্টমেন্ট লেজার',
      labelEn: 'Escrow & Adjustment Ledger',
      hintBn: 'ভেন্ডর কোড, বাকেট, ক্রেডিট/ডেবিট টাকা ও রেফারেন্স',
      hintEn: 'Vendor code, bucket, signed amount, order/ref, note',
    },
  ];

  return (
    <motion.div
      initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-5"
    >
      {/* Internal Sub-switcher */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            {
              key: 'bulk' as const,
              label: t('CSV / JSON বাল্ক ইমপোর্ট ও এক্সপোর্ট', 'CSV / JSON Bulk Import & Export'),
              icon: <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />,
            },
            {
              key: 'sla' as const,
              label: t('SLA স্কোরকার্ড ও মাল্টি-সাপ্লায়ার', 'SLA Scorecard & Multi-Supplier'),
              icon: <Award className="h-3.5 w-3.5" aria-hidden="true" />,
            },
            {
              key: 'commissions' as const,
              label: t('কমিশন রেজিস্টার', 'Commission Register'),
              icon: <ReceiptText className="h-3.5 w-3.5" aria-hidden="true" />,
            },
          ] as const
        ).filter(tab => isSuperAdmin || tab.key !== 'commissions').map((tab) => {
          const active = activeSubSection === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              data-tool={tab.key}
              aria-pressed={active}
              onClick={() => setActiveSubSection(tab.key)}
              className={cn(
                'inline-flex min-h-[40px] items-center gap-1.5 rounded-[var(--radius-md)] border px-3 py-1.5 text-xs font-semibold max-w-full whitespace-normal transition-colors cursor-pointer',
                active
                  ? 'border-ink bg-ink text-bg'
                  : 'border-border bg-bg text-ink hover:bg-surface'
              )}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* SECTION A: BULK EXPORT & 2-STEP IMPORT */}
      {activeSubSection === 'bulk' && (
        <div className="space-y-5">
          {/* Bulk Export Cards */}
          <Card surface="bg" padding="md" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-ink">
                  {t('বাল্ক এক্সপোর্ট (CSV ও JSON)', 'Bulk Export (CSV & JSON)')}
                </h3>
                <p className="text-[11px] text-muted">
                  {t(
                    'যেকোনো সময় ভেন্ডর প্রোফাইল, পেআউট ইতিহাস এবং এসক্রো লেজার সম্পূর্ণ ব্যাকআপ বা অডিটের জন্য ডাউনলোড করুন।',
                    'Download authenticated snapshots of vendor profiles, payouts, or ledger entries for backup or external audit.'
                  )}
                </p>
              </div>
            </div>

            {!isSuperAdmin ? (
              <p className="text-xs text-muted">
                {t(
                  'বাল্ক ইমপোর্ট ও এক্সপোর্ট শুধুমাত্র সুপার অ্যাডমিনের জন্য সংরক্ষিত।',
                  'Bulk import and export require Super Admin permission.'
                )}
              </p>
            ) : (
              <div className="grid gap-3 md:grid-cols-3">
                {datasetsMeta.map((ds) => (
                  <div
                    key={ds.key}
                    className="flex flex-col justify-between gap-3 rounded-[var(--radius-md)] border border-border bg-surface/40 p-3.5"
                  >
                    <div>
                      <p className="text-xs font-bold text-ink">{t(ds.labelBn, ds.labelEn)}</p>
                      <p className="mt-1 text-[11px] text-muted">{t(ds.hintBn, ds.hintEn)}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        isLoading={exportingKey === `${ds.key}:csv`}
                        onClick={() => void handleDownloadExport(ds.key, 'csv')}
                        leftIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
                      >
                        CSV
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        isLoading={exportingKey === `${ds.key}:json`}
                        onClick={() => void handleDownloadExport(ds.key, 'json')}
                        leftIcon={<FileJson className="h-3.5 w-3.5" aria-hidden="true" />}
                      >
                        JSON
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* 2-Step Bulk Import */}
          {isSuperAdmin && (
            <Card surface="bg" padding="md" className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-ink">
                    {t(
                      'বাল্ক ইমপোর্ট (২-ধাপ: ড্রাই-রান প্রিভিউ → সেভ)',
                      'Bulk Import (2-Step: Dry-Run Preview → Commit)'
                    )}
                  </h3>
                  <p className="text-[11px] text-muted">
                    {t(
                      'ডেটাবেসে সেভ করার আগে প্রতিটি সারি যাচাই হবে এবং ডুপ্লিকেট বা ভুল সারি আলাদাভাবে দেখাবে।',
                      'Every row is validated before writing. Duplicates and malformed rows are surfaced cleanly.'
                    )}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => handlePayloadChange(SAMPLE_TEMPLATES[dataset][format])}
                >
                  {t('নমুনা ডেটা লোড করুন', 'Load Sample Template')}
                </Button>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-ink">{t('ডেটাসেট', 'Dataset')}</span>
                  <select
                    value={dataset}
                    onChange={(e) => {
                      setDataset(e.target.value as AdminVendorBulkDataset);
                      setPreviewResult(null);
                    }}
                    className="w-full min-h-[44px] rounded-[var(--radius-md)] border border-border bg-bg px-3 py-2 text-base md:text-xs text-ink"
                  >
                    {datasetsMeta.map((ds) => (
                      <option key={ds.key} value={ds.key}>
                        {t(ds.labelBn, ds.labelEn)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-ink">{t('ফরম্যাট', 'Format')}</span>
                  <select
                    value={format}
                    onChange={(e) => {
                      setFormat(e.target.value as AdminVendorBulkFormat);
                      setPreviewResult(null);
                    }}
                    className="w-full min-h-[44px] rounded-[var(--radius-md)] border border-border bg-bg px-3 py-2 text-base md:text-xs text-ink"
                  >
                    <option value="csv">CSV (.csv)</option>
                    <option value="json">JSON (.json)</option>
                  </select>
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-ink">
                    {t('ফাইল আপলোড (.csv / .json)', 'Upload File (.csv / .json)')}
                  </span>
                  <div className="relative flex min-h-[44px] items-center rounded-[var(--radius-md)] border border-dashed border-border bg-surface/50 px-3">
                    <Upload className="mr-2 h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
                    <input
                      type="file"
                      accept=".csv,.json,text/csv,application/json"
                      onChange={(e) => void handleFileUpload(e.target.files?.[0])}
                      className="w-full text-xs text-muted file:mr-2 file:border-0 file:bg-transparent file:text-xs file:font-semibold file:text-ink cursor-pointer"
                    />
                  </div>
                </label>
              </div>

              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-ink">
                  {t('অথবা এখানে CSV / JSON পেস্ট করুন', 'Or paste raw CSV / JSON rows')}
                </span>
                <textarea
                  rows={7}
                  value={rawPayload}
                  onChange={(e) => handlePayloadChange(e.target.value)}
                  placeholder={SAMPLE_TEMPLATES[dataset][format]}
                  className="w-full rounded-[var(--radius-md)] border border-border bg-surface/30 p-3 font-mono text-base md:text-xs text-ink focus:outline-2 focus:outline-offset-0 focus:outline-ink"
                />
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  isLoading={importBusy === 'dry_run'}
                  disabled={!rawPayload.trim()}
                  onClick={() => void runBulkImport(true)}
                  leftIcon={<Play className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  {t('ধাপ ১: ড্রাই-রান প্রিভিউ ও যাচাই', 'Step 1: Dry-Run Validate')}
                </Button>

                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  isLoading={importBusy === 'commit'}
                  disabled={!previewResult || previewResult.validCount === 0}
                  onClick={() => void runBulkImport(false)}
                  leftIcon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  {t(
                    `ধাপ ২: ভ্যালিড সারি সংরক্ষণ (${previewResult?.validCount ?? 0})`,
                    `Step 2: Commit Valid Rows (${previewResult?.validCount ?? 0})`
                  )}
                </Button>
              </div>

              {/* Validation Report Table */}
              {previewResult && (
                <div className="space-y-3 border-t border-border pt-3">
                  <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums">
                    <span>
                      {t('মোট:', 'Total:')} <strong className="text-ink">{num(previewResult.totalRows)}</strong>
                    </span>
                    <span className="text-muted">·</span>
                    <span className="text-success">
                      {t('ভ্যালিড:', 'Valid:')} <strong>{num(previewResult.validCount)}</strong>
                    </span>
                    <span className="text-muted">·</span>
                    <span className="text-warning">
                      {t('ডুপ্লিকেট স্কিপড:', 'Duplicates:')} <strong>{num(previewResult.duplicateSkippedCount)}</strong>
                    </span>
                    <span className="text-muted">·</span>
                    <span className="text-danger">
                      {t('ত্রুটি:', 'Errors:')} <strong>{num(previewResult.errorCount)}</strong>
                    </span>
                    {!previewResult.dryRun && (
                      <>
                        <span className="text-muted">·</span>
                        <span className="font-bold text-emerald-700 dark:text-emerald-300">
                          {t('সংরক্ষিত:', 'Committed:')} {num(previewResult.committedCount)}
                        </span>
                      </>
                    )}
                  </div>

                  {previewResult.rows.length > 0 && (
                    <div className="max-h-72 overflow-auto rounded-[var(--radius-sm)] border border-border">
                      <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-border bg-surface text-[11px] font-semibold text-muted">
                            <th scope="col" className="py-2 px-3">#</th>
                            <th scope="col" className="py-2 px-3">{t('আইডেন্টিফায়ার', 'Identifier')}</th>
                            <th scope="col" className="py-2 px-3">{t('অবস্থা', 'Status')}</th>
                            <th scope="col" className="py-2 px-3">{t('বিস্তারিত', 'Details')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {previewResult.rows.map((r) => (
                            <tr key={`${r.rowNumber}-${r.identifier}`}>
                              <td className="py-2 px-3 font-mono text-muted">{r.rowNumber}</td>
                              <td className="py-2 px-3 font-mono font-medium text-ink">{r.identifier}</td>
                              <td className="py-2 px-3">
                                <Badge
                                  status={
                                    r.status === 'valid'
                                      ? 'success'
                                      : r.status === 'duplicate_skipped'
                                        ? 'warning'
                                        : 'danger'
                                  }
                                >
                                  {r.status === 'valid'
                                    ? t('ভ্যালিড', 'Valid')
                                    : r.status === 'duplicate_skipped'
                                      ? t('ডুপ্লিকেট', 'Duplicate')
                                      : t('ত্রুটি', 'Error')}
                                </Badge>
                              </td>
                              <td className="py-2 px-3 text-ink">
                                <span className="inline-flex items-center gap-1">
                                  {r.status === 'error' && (
                                    <AlertCircle className="h-3.5 w-3.5 text-danger shrink-0" aria-hidden="true" />
                                  )}
                                  {t(r.summaryBn, r.summaryEn)}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </Card>
          )}
        </div>
      )}

      {/* SECTION B: SLA SCORECARDS & MULTI-SUPPLIER OFFERS */}
      {activeSubSection === 'sla' && (
        <div className="space-y-6">
          <div className="space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-ink">
                {t('ভেন্ডর পারফরম্যান্স ও SLA স্কোরকার্ড', 'Vendor Performance & SLA Scorecard')}
              </h3>
              <p className="text-xs text-muted">
                {t(
                  'যেকোনো ভেন্ডরে ক্লিক করলে তাদের ৩৬০° প্রোফাইল ও সম্পূর্ণ হিসাব খুলবে।',
                  'Click any vendor row to open their 360° profile and full history.'
                )}
              </p>
            </div>

            {vendorScorecards.length === 0 ? (
              <EmptyState
                title={t('কোনো স্কোরকার্ড ডেটা নেই', 'No scorecard data yet')}
                description={t(
                  'অর্ডার সম্পন্ন হলে SLA স্কোরকার্ড স্বয়ংক্রিয়ভাবে হিসাব হবে।',
                  'SLA scorecards populate automatically as orders are fulfilled.'
                )}
              />
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label={t('ভেন্ডর SLA স্কোরকার্ড টেবিল', 'Vendor SLA scorecard table')}
                className="overflow-x-auto rounded-[var(--radius-md)] border border-border bg-bg"
              >
                <table className="w-full min-w-[740px] border-collapse text-left text-xs">
                <caption className="sr-only">{t('কর্মদক্ষতা', 'SLA scorecard')}</caption>
                  <thead>
                    <tr className="border-b border-border bg-surface/70 text-[11px] font-semibold text-muted">
                      <th scope="col" className="py-2.5 px-3.5">{t('ভেন্ডর', 'Vendor')}</th>
                      <th scope="col" className="py-2.5 px-3 text-right">{t('পণ্য', 'Products')}</th>
                      <th scope="col" className="py-2.5 px-3 text-right">{t('বিক্রিত', 'Sold')}</th>
                      <th scope="col" className="py-2.5 px-3 text-right">{t('রিটার্ন %', 'Return %')}</th>
                      <th scope="col" className="py-2.5 px-3 text-right">{t('মোট বিক্রয়', 'Gross Sales')}</th>
                      <th scope="col" className="py-2.5 px-3 text-right">{t('ভেন্ডর প্রাপ্য', 'Payable')}</th>
                      <th scope="col" className="py-2.5 px-3 text-right">{t('প্ল্যাটফর্ম মার্জিন', 'Margin')}</th>
                      <th scope="col" className="py-2.5 px-3.5 text-right">SLA</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {vendorScorecards.map((row) => (
                      <tr
                        key={row.vendorId}
                        className="transition-colors hover:bg-surface/60"
                      >
                        <td className="py-2.5 px-3.5">
                          <button type="button" className="font-semibold text-ink underline" onClick={() => onOpenVendorProfile(row.vendorId, 'overview')}>{row.businessNameBn}</button>
                          <p className="text-[11px] font-mono text-muted">
                            {row.vendorCode} · {row.ownerNameBn}
                          </p>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink">
                          {row.activeProductsCount}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink">
                          {row.totalUnitsSold}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink">
                          {(row.returnRateBp / 100).toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink">
                          {money(row.grossSalesPoisha)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink">
                          {money(row.netVendorPayablePoisha)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-ink">
                          {money(row.platformMarginGeneratedPoisha)}
                        </td>
                        <td className="py-2.5 px-3.5 text-right">
                          <Badge
                            status={
                              row.slaGrade === 'A+' || row.slaGrade === 'A'
                                ? 'success'
                                : row.slaGrade === 'B'
                                  ? 'warning'
                                  : 'danger'
                            }
                          >
                            {row.slaGrade}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {isSuperAdmin && (
            <MultiSupplierOffersSection
              locale={locale}
              vendors={vendors}
              productVariants={product360}
              orders={orders}
              supplierOffers={supplierOffers}
              fulfillmentGroups={fulfillmentGroups}
              busyAction={busyAction}
              onUpsertOffer={(payload) =>
                void onPostWorkspace(
                  'upsert-offer',
                  { operation: 'upsert_supplier_offer', ...payload },
                  t('সাপ্লায়ার অফার সংরক্ষিত হয়েছে।', 'Supplier offer saved.')
                )
              }
              onSplitOrder={(payload) =>
                void onPostWorkspace(
                  'split-order',
                  { operation: 'split_order_fulfillment_groups', ...payload },
                  t('অর্ডার ভেন্ডর ফুলফিলমেন্ট গ্রুপে বিভক্ত হয়েছে।', 'Order split into fulfillment groups.')
                )
              }
            />
          )}
        </div>
      )}

      {/* SECTION C: CROSS-VENDOR COMMISSION REGISTER */}
      {activeSubSection === 'commissions' && isSuperAdmin && (
        <VendorCommissionPanel
          locale={locale}
          onOpenVendor={(vendorId) => onOpenVendorProfile(vendorId, 'commissions')}
        />
      )}
    </motion.div>
  );
}
