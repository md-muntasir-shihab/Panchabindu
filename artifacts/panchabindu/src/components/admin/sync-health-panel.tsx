'use client';

import * as React from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock3,
  Cloud,
  Copy,
  Database,
  Download,
  FileSpreadsheet,
  HardDrive,
  Layers,
  RefreshCw,
  Server,
  ShieldAlert,
  Terminal,
  Zap,
} from 'lucide-react';
import { adminFetch } from '@/lib/admin/admin-fetch';
import type { SheetsSyncJobRecord } from '@/lib/admin/phase4c-service';
import { formatLocaleDateTime, formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { Badge, Button, Card, EmptyState, Skeleton } from '../ui/primitives';
import {
  AnalyticsPanel,
  type AnalyticsOrderLookup,
  type AnalyticsOverviewDTO,
  type AnalyticsProductLookup,
} from './analytics-panel';

type HealthStatus = 'healthy' | 'warning' | 'degraded' | 'not_configured';
type HealthCategoryFilter = 'all' | 'infrastructure' | 'integrations' | 'automation';

interface HealthCheckItem {
  key: string;
  labelBn: string;
  labelEn: string;
  category: 'infrastructure' | 'integrations' | 'automation';
  status: HealthStatus;
  detailBn: string;
  detailEn: string;
  latencyMs?: number | null;
  actionHintBn?: string;
  actionHintEn?: string;
}

interface SystemHealthPayload {
  success: boolean;
  checkedAt: string;
  runtime: {
    nodeEnv: string;
    isVercel: boolean;
    vercelEnv: string | null;
    vercelRegion: string | null;
    persistenceMode: 'postgres_supabase' | 'local_json_dev';
  };
  summary: {
    healthy: number;
    warning: number;
    degraded: number;
    notConfigured: number;
  };
  checks: HealthCheckItem[];
}

export interface SyncHealthPanelProps {
  locale: 'bn' | 'en';
  isSuperAdmin: boolean;
  sheetsSyncHistory: SheetsSyncJobRecord[];
  products?: AnalyticsProductLookup[];
  orders?: AnalyticsOrderLookup[];
  onRefreshWorkspace: () => Promise<void>;
}

const MIRROR_TABS: ReadonlyArray<{ key: string; labelBn: string; labelEn: string }> = [
  { key: 'Orders', labelBn: 'অর্ডার', labelEn: 'Orders' },
  { key: 'Order Items', labelBn: 'অর্ডার আইটেম', labelEn: 'Order Items' },
  { key: 'Inventory', labelBn: 'ইনভেন্টরি', labelEn: 'Inventory' },
  { key: 'Vendor Ledger', labelBn: 'ভেন্ডর লেজার', labelEn: 'Vendor Ledger' },
  { key: 'Payouts', labelBn: 'পেআউট', labelEn: 'Payouts' },
  { key: 'Expenses', labelBn: 'খরচ', labelEn: 'Expenses' },
  { key: 'Ad Spend', labelBn: 'অ্যাড খরচ', labelEn: 'Ad Spend' },
  { key: 'Customers', labelBn: 'গ্রাহক', labelEn: 'Customers' },
];

const CATEGORY_META: Record<
  HealthCheckItem['category'],
  { bn: string; en: string }
> = {
  infrastructure: { bn: 'অবকাঠামো', en: 'Infrastructure' },
  integrations: { bn: 'ইন্টিগ্রেশন', en: 'Integrations' },
  automation: { bn: 'অটোমেশন', en: 'Automation' },
};

const APPS_SCRIPT_CODE_GS = `function doPost(e) {
  var payload = JSON.parse(e.postData.contents || '{}');
  var expectedSecret = PropertiesService.getScriptProperties().getProperty('PANCHABINDU_SHARED_SECRET');
  if (expectedSecret && payload.sharedSecret !== expectedSecret) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'unauthorized' }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var tabs = payload.tabs || {};
  Object.keys(tabs).forEach(function (tabName) {
    var rows = tabs[tabName] || [];
    var sheet = ss.getSheetByName(tabName) || ss.insertSheet(tabName);
    sheet.clearContents();
    if (!rows.length) return;
    var headers = Object.keys(rows[0]);
    var values = [headers].concat(rows.map(function (r) {
      return headers.map(function (h) { return r[h] == null ? '' : r[h]; });
    }));
    sheet.getRange(1, 1, values.length, headers.length).setValues(values);
  });
  return ContentService.createTextOutput(JSON.stringify({ ok: true, syncedAt: new Date().toISOString() }))
    .setMimeType(ContentService.MimeType.JSON);
}`;

export function SyncHealthPanel({
  locale,
  isSuperAdmin,
  sheetsSyncHistory,
  products = [],
  orders = [],
  onRefreshWorkspace,
}: SyncHealthPanelProps) {
  const bn = locale === 'bn';
  const t = React.useCallback((b: string, e: string) => (bn ? b : e), [bn]);

  const [subTab, setSubTab] = React.useState<'health' | 'sheets' | 'analytics'>('health');
  const [categoryFilter, setCategoryFilter] =
    React.useState<HealthCategoryFilter>('all');
  const [health, setHealth] = React.useState<SystemHealthPayload | null>(null);
  const [healthLoading, setHealthLoading] = React.useState(true);
  const [healthError, setHealthError] = React.useState('');
  const [clientBridgeMs, setClientBridgeMs] = React.useState<number | null>(null);
  const [clientBridgeOk, setClientBridgeOk] = React.useState<boolean | null>(null);

  const [analyticsDays, setAnalyticsDays] = React.useState<number>(7);
  const [analyticsData, setAnalyticsData] = React.useState<AnalyticsOverviewDTO | null>(null);
  const [analyticsState, setAnalyticsState] = React.useState<'loading' | 'ready' | 'error'>('loading');

  const [syncBusy, setSyncBusy] = React.useState(false);
  const [syncNotice, setSyncNotice] = React.useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);
  const [latestSnapshotPayload, setLatestSnapshotPayload] = React.useState<unknown>(null);
  const [copiedCodeGs, setCopiedCodeGs] = React.useState(false);

  const loadAnalytics = React.useCallback(async () => {
    if (!isSuperAdmin) {
      setAnalyticsState('error');
      return;
    }
    setAnalyticsState('loading');
    try {
      const res = await adminFetch(`/api/admin/analytics?days=${analyticsDays}`, {
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(String(res.status));
      const payload = (await res.json()) as AnalyticsOverviewDTO;
      if (!payload.success) throw new Error('failed');
      setAnalyticsData(payload);
      setAnalyticsState('ready');
    } catch {
      setAnalyticsState('error');
    }
  }, [analyticsDays, isSuperAdmin]);

  const runHealthCheck = React.useCallback(async () => {
    setHealthLoading(true);
    setHealthError('');

    const bridgeStart = performance.now();
    try {
      const bridgeRes = await fetch('/api/healthz', { cache: 'no-store' });
      setClientBridgeMs(Math.round(performance.now() - bridgeStart));
      setClientBridgeOk(bridgeRes.ok);
    } catch {
      setClientBridgeMs(null);
      setClientBridgeOk(false);
    }

    if (!isSuperAdmin) {
      setHealthLoading(false);
      return;
    }

    try {
      const res = await adminFetch('/api/admin/system-health', { cache: 'no-store' });
      const data = (await res.json()) as SystemHealthPayload & {
        errorBn?: string;
        errorEn?: string;
      };
      if (!res.ok || !data.success) {
        setHealthError(
          (bn ? data.errorBn : data.errorEn) ||
            t('সিস্টেম হেলথ তথ্য লোড করা যায়নি।', 'Could not load system health diagnostics.')
        );
        setHealth(null);
        return;
      }
      setHealth(data);
    } catch {
      setHealthError(
        t('সার্ভারের সাথে সংযোগ বিচ্ছিন্ন। পুনরায় চেষ্টা করুন।', 'Unable to reach backend API.')
      );
      setHealth(null);
    } finally {
      setHealthLoading(false);
    }
  }, [bn, isSuperAdmin, t]);

  React.useEffect(() => {
    void runHealthCheck();
  }, [runHealthCheck]);

  React.useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const handleSheetsSync = async (mode: 'incremental' | 'full_resync') => {
    setSyncBusy(true);
    setSyncNotice(null);
    try {
      const res = await adminFetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operation: 'trigger_sheets_sync', mode }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        job?: SheetsSyncJobRecord;
        snapshotPayload?: unknown;
        errorBn?: string;
        errorEn?: string;
      };
      if (!res.ok || !data.success) {
        setSyncNotice({
          tone: 'error',
          text:
            (bn ? data.errorBn : data.errorEn || data.errorBn) ||
            t('সিঙ্ক ব্যর্থ হয়েছে।', 'Sync failed.'),
        });
        return;
      }
      if (data.snapshotPayload) {
        setLatestSnapshotPayload(data.snapshotPayload);
      }
      setSyncNotice({
        tone: 'success',
        text: data.job?.summaryBn || t('সিঙ্ক সম্পন্ন হয়েছে।', 'Sync completed.'),
      });
      await onRefreshWorkspace();
    } catch {
      setSyncNotice({
        tone: 'error',
        text: t('সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।', 'Server connection failed.'),
      });
    } finally {
      setSyncBusy(false);
    }
  };

  const handleDownloadMirrorJson = () => {
    if (!latestSnapshotPayload) return;
    const blob = new Blob([JSON.stringify(latestSnapshotPayload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `panchabindu-sheets-mirror-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const sheetsHealthCheck = health?.checks.find((c) => c.key === 'google_sheets_sync');
  const filteredChecks = React.useMemo(() => {
    if (!health) return [];
    if (categoryFilter === 'all') return health.checks;
    return health.checks.filter((c) => c.category === categoryFilter);
  }, [health, categoryFilter]);

  const latestSyncJob = sheetsSyncHistory[0] ?? null;
  const totalChecks = health?.checks.length ?? 0;

  const statusBadge = (status: HealthStatus) => {
    switch (status) {
      case 'healthy':
        return <Badge status="success">{t('সচল', 'Healthy')}</Badge>;
      case 'warning':
        return <Badge status="warning">{t('সতর্কতা', 'Warning')}</Badge>;
      case 'degraded':
        return <Badge status="danger">{t('সমস্যা', 'Degraded')}</Badge>;
      default:
        return <Badge status="neutral">{t('কনফিগার করা নেই', 'Not configured')}</Badge>;
    }
  };

  return (
    <section className="space-y-5">
      {/* 1. Executive Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-border pb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-[var(--radius-md)] border border-border bg-surface flex items-center justify-center shrink-0">
            <Activity className="w-5 h-5 text-ink" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-bold text-ink tracking-tight">
                {t(
                  'সিস্টেম সিঙ্ক, হেলথ ও ভিজিটর অ্যানালিটিক্স',
                  'Sync, Connectivity Health & Visitor Analytics'
                )}
              </h1>
              {health && (
                <Badge
                  status={
                    health.summary.degraded > 0
                      ? 'danger'
                      : health.summary.warning > 0
                        ? 'warning'
                        : 'success'
                  }
                >
                  {health.summary.degraded > 0
                    ? t('মনোযোগ প্রয়োজন', 'Action Needed')
                    : health.summary.warning > 0
                      ? t('সতর্কতা সক্রিয়', 'Warnings Active')
                      : t('সব সিস্টেম সচল', 'All Operational')}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted mt-1 max-w-2xl">
              {t(
                'Supabase ডাটাবেজ, Vercel রানটাইম, ইভেন্ট স্টোরেজ ও কুরিয়ার সংযোগ ডায়াগনস্টিকস, ৮-ট্যাব Google Sheets মিরর এবং সম্মতিভিত্তিক ভিজিটর ও পণ্য অ্যানালিটিক্স।',
                'System & Security hub combining live Supabase/Vercel/courier diagnostics, event storage cap, 8-tab Google Sheets mirror, and consent-first visitor & product analytics.'
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={healthLoading || analyticsState === 'loading'}
            onClick={() => {
              void runHealthCheck();
              void loadAnalytics();
            }}
            leftIcon={
              <RefreshCw
                className={`w-3.5 h-3.5 ${healthLoading || analyticsState === 'loading' ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            }
          >
            {healthLoading || analyticsState === 'loading'
              ? t('যাচাই চলছে...', 'Checking...')
              : t('সব রিফ্রেশ করুন', 'Refresh All')}
          </Button>
        </div>
      </div>

      {/* 2. Clean Underline Sub-Navigation */}
      <div
        role="tablist"
        aria-label={t('সিঙ্ক ও হেলথ সেকশন', 'Sync and health sections')}
        className="flex items-center gap-1 overflow-x-auto border-b border-border"
      >
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'health'}
          onClick={() => setSubTab('health')}
          className={`min-h-[44px] px-4 py-2 text-xs whitespace-nowrap shrink-0 border-b-2 -mb-px transition-colors cursor-pointer inline-flex items-center gap-2 ${
            subTab === 'health'
              ? 'border-ink text-ink font-semibold'
              : 'border-transparent text-muted hover:text-ink font-medium'
          }`}
        >
          <Activity className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{t('লাইভ কানেক্টিভিটি হেলথ', 'Live Connectivity Health')}</span>
          {totalChecks > 0 && (
            <span className="px-1.5 py-0.5 rounded-[var(--radius-sm)] border border-border bg-surface text-[10px] font-mono tabular-nums">
              {formatLocaleNumber(health?.summary.healthy ?? 0, locale)}/
              {formatLocaleNumber(totalChecks, locale)}
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'sheets'}
          onClick={() => setSubTab('sheets')}
          className={`min-h-[44px] px-4 py-2 text-xs whitespace-nowrap shrink-0 border-b-2 -mb-px transition-colors cursor-pointer inline-flex items-center gap-2 ${
            subTab === 'sheets'
              ? 'border-ink text-ink font-semibold'
              : 'border-transparent text-muted hover:text-ink font-medium'
          }`}
        >
          <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{t('Google Sheets ওয়ান-ওয়ে মিরর', 'Google Sheets One-Way Mirror')}</span>
          <span className="px-1.5 py-0.5 rounded-[var(--radius-sm)] border border-border bg-surface text-[10px] font-mono tabular-nums">
            {formatLocaleNumber(sheetsSyncHistory.length, locale)}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'analytics'}
          onClick={() => setSubTab('analytics')}
          className={`min-h-[44px] px-4 py-2 text-xs whitespace-nowrap shrink-0 border-b-2 -mb-px transition-colors cursor-pointer inline-flex items-center gap-2 ${
            subTab === 'analytics'
              ? 'border-ink text-ink font-semibold'
              : 'border-transparent text-muted hover:text-ink font-medium'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{t('ভিজিটর ও পণ্য অ্যানালিটিক্স', 'Visitor & Product Analytics')}</span>
          {analyticsData && (
            <span className="px-1.5 py-0.5 rounded-[var(--radius-sm)] border border-border bg-surface text-[10px] font-mono tabular-nums">
              {formatLocaleNumber(analyticsData.views, locale)}
            </span>
          )}
        </button>
      </div>

      {/* ====================================================================
          TAB 1: LIVE BACKEND-FRONTEND CONNECTIVITY HEALTH
         ==================================================================== */}
      {subTab === 'health' && (
        <div className="space-y-5">
          {/* Runtime Telemetry Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-[var(--radius-md)] border border-border bg-surface p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>{t('ফ্রন্টএন্ড ↔ API ব্রিজ', 'Frontend ↔ API Bridge')}</span>
                <Server className="w-4 h-4 text-muted" aria-hidden="true" />
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-base font-bold text-ink tabular-nums">
                  {clientBridgeOk === null
                    ? '—'
                    : clientBridgeOk
                      ? t('সংযুক্ত', 'Connected')
                      : t('বিচ্ছিন্ন', 'Unreachable')}
                </p>
                {clientBridgeMs !== null && (
                  <span className="text-xs font-mono text-success tabular-nums">
                    {clientBridgeMs}ms
                  </span>
                )}
              </div>
              <p className="text-[11px] font-mono text-muted">GET /api/healthz</p>
            </div>

            <div className="rounded-[var(--radius-md)] border border-border bg-surface p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>{t('ডাটাবেজ ইঞ্জিন', 'Persistence Engine')}</span>
                <Database className="w-4 h-4 text-muted" aria-hidden="true" />
              </div>
              <p className="text-base font-bold text-ink">
                {health
                  ? health.runtime.persistenceMode === 'postgres_supabase'
                    ? 'Supabase Postgres'
                    : t('লোকাল JSON (Dev)', 'Local JSON (Dev)')
                  : '—'}
              </p>
              <p className="text-[11px] text-muted">
                {health?.runtime.persistenceMode === 'postgres_supabase'
                  ? t('প্রোডাকশন ট্রানজ্যাকশনাল স্টোরেজ', 'Production transactional store')
                  : t('ডেভেলপমেন্ট ফাইল-বেজড স্টোরেজ', 'Development file-backed store')}
              </p>
            </div>

            <div className="rounded-[var(--radius-md)] border border-border bg-surface p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>{t('হোস্টিং রানটাইম', 'Hosting Runtime')}</span>
                <Cloud className="w-4 h-4 text-muted" aria-hidden="true" />
              </div>
              <p className="text-base font-bold text-ink">
                {health
                  ? health.runtime.isVercel
                    ? `Vercel (${health.runtime.vercelEnv ?? 'prod'})`
                    : `Node (${health.runtime.nodeEnv})`
                  : '—'}
              </p>
              <p className="text-[11px] font-mono text-muted">
                {health?.runtime.vercelRegion
                  ? `Region: ${health.runtime.vercelRegion}`
                  : t('লোকাল / সার্ভারলেস', 'Local / Serverless')}
              </p>
            </div>

            <div className="rounded-[var(--radius-md)] border border-border bg-surface p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>{t('চেক সারাংশ ও সময়', 'Diagnostic Summary')}</span>
                <Clock3 className="w-4 h-4 text-muted" aria-hidden="true" />
              </div>
              {health ? (
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
                  <span className="text-success font-bold">
                    {formatLocaleNumber(health.summary.healthy, locale)} OK
                  </span>
                  <span className="text-muted">·</span>
                  <span className="text-warning font-semibold">
                    {formatLocaleNumber(health.summary.warning, locale)} Warn
                  </span>
                  <span className="text-muted">·</span>
                  <span className="text-danger font-semibold">
                    {formatLocaleNumber(health.summary.degraded, locale)} Err
                  </span>
                </div>
              ) : (
                <p className="text-base font-bold text-ink">—</p>
              )}
              <p className="text-[11px] text-muted tabular-nums truncate">
                {health ? formatLocaleDateTime(health.checkedAt, locale) : '—'}
              </p>
            </div>
          </div>

          {/* Unified Event Storage & Live Telemetry Strip (eliminates standalone duplicate storage card) */}
          {analyticsData?.storage && (
            <div className="rounded-[var(--radius-md)] border border-border bg-surface p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-muted" aria-hidden="true" />
                  <h2 className="text-sm font-bold text-ink">
                    {t('ইভেন্ট স্টোরেজ ও লাইভ টেলিমেট্রি', 'Event Storage & Live Telemetry')}
                  </h2>
                  <Badge
                    status={
                      analyticsData.storage.eventsStored >= analyticsData.storage.warningAt
                        ? 'warning'
                        : 'success'
                    }
                  >
                    {analyticsData.storage.eventsStored >= analyticsData.storage.warningAt
                      ? t('৭০%+ পূর্ণ — আর্কাইভ বা পরিষ্কার বিবেচনা করুন', '70%+ Cap Warning')
                      : t('স্বাভাবিক স্টোরেজ (৯০ দিনের রিটেনশন)', 'Healthy Storage (90d Retention)')}
                  </Badge>
                </div>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setSubTab('analytics')}
                >
                  {t('বিস্তারিত অ্যানালিটিক্স দেখুন', 'Open Visitor Analytics')}
                </Button>
              </div>

              <div className="h-2 rounded-full border border-border bg-bg overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    analyticsData.storage.eventsStored >= analyticsData.storage.warningAt
                      ? 'bg-warning'
                      : 'bg-ink'
                  }`}
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round(
                        (analyticsData.storage.eventsStored /
                          Math.max(1, analyticsData.storage.maxEvents)) *
                          100,
                      ),
                    )}%`,
                  }}
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <span className="text-muted block">{t('সংরক্ষিত ইভেন্ট', 'Events Stored')}</span>
                  <span className="font-mono font-semibold text-ink tabular-nums">
                    {formatLocaleNumber(analyticsData.storage.eventsStored, locale)} /{' '}
                    {formatLocaleNumber(analyticsData.storage.maxEvents, locale)} (
                    {Math.round(analyticsData.storage.estimatedBytes / 1024)} KB)
                  </span>
                </div>
                <div>
                  <span className="text-muted block">{t('এখন সক্রিয় ভিজিটর', 'Live Visitors')}</span>
                  <span className="font-mono font-semibold text-success tabular-nums">
                    {formatLocaleNumber(analyticsData.liveNow, locale)}
                  </span>
                </div>
                <div>
                  <span className="text-muted block">{t('JS / ক্লায়েন্ট এরর', 'JS / Client Errors')}</span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      analyticsData.jsErrors > 0 ? 'text-danger' : 'text-ink'
                    }`}
                  >
                    {formatLocaleNumber(analyticsData.jsErrors, locale)}
                  </span>
                </div>
                <div>
                  <span className="text-muted block">
                    {t(
                      `ফানেল উইন্ডো (${analyticsData.rangeDays} দিন)`,
                      `Funnel Window (${analyticsData.rangeDays}d)`,
                    )}
                  </span>
                  <span className="font-mono font-semibold text-ink tabular-nums">
                    {formatLocaleNumber(analyticsData.views, locale)} {t('ভিউ', 'views')} ·{' '}
                    {formatLocaleNumber(analyticsData.addToCarts, locale)} {t('কার্ট', 'ATC')}
                  </span>
                </div>
              </div>
            </div>
          )}

          {healthError && (
            <div
              role="alert"
              className="rounded-[var(--radius-md)] border border-danger bg-surface px-4 py-3 text-xs text-danger flex flex-wrap items-center justify-between gap-3"
            >
              <span className="flex items-center gap-2 font-medium">
                <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
                {healthError}
              </span>
              <Button type="button" size="sm" variant="outline" onClick={() => void runHealthCheck()}>
                {t('পুনরায় যাচাই', 'Retry')}
              </Button>
            </div>
          )}

          {/* Category Filter Chips */}
          {health && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('ক্যাটাগরি ফিল্টার', 'Category filter')}>
                {(
                  [
                    ['all', t('সব চেক', 'All Checks')],
                    ['infrastructure', t('অবকাঠামো', 'Infrastructure')],
                    ['integrations', t('ইন্টিগ্রেশন', 'Integrations')],
                    ['automation', t('অটোমেশন', 'Automation')],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCategoryFilter(key)}
                    className={`min-h-[36px] px-3 py-1 rounded-[var(--radius-sm)] border text-xs font-medium transition-colors cursor-pointer ${
                      categoryFilter === key
                        ? 'bg-ink text-bg border-ink'
                        : 'bg-bg text-ink border-border hover:border-ink'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-muted tabular-nums">
                {formatLocaleNumber(filteredChecks.length, locale)}{' '}
                {t('টি ডায়াগনস্টিক চেক', 'diagnostic checks')}
              </span>
            </div>
          )}

          {healthLoading && !health ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
            </div>
          ) : health ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredChecks.map((item) => (
                <div
                  key={item.key}
                  className="p-4 border border-border rounded-[var(--radius-md)] bg-surface flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-mono uppercase tracking-wide px-1.5 py-0.5 rounded-[var(--radius-sm)] border border-border bg-bg text-muted">
                            {bn ? CATEGORY_META[item.category].bn : CATEGORY_META[item.category].en}
                          </span>
                          {typeof item.latencyMs === 'number' && item.latencyMs > 0 && (
                            <span className="text-[10px] font-mono text-muted tabular-nums">
                              {item.latencyMs}ms
                            </span>
                          )}
                        </div>
                        <h2 className="text-sm font-bold text-ink">
                          {bn ? item.labelBn : item.labelEn}
                        </h2>
                      </div>
                      <div className="shrink-0">{statusBadge(item.status)}</div>
                    </div>

                    <p className="text-xs text-muted leading-relaxed">
                      {bn ? item.detailBn : item.detailEn}
                    </p>
                  </div>

                  {(item.actionHintBn || item.actionHintEn) && (
                    <div className="p-2.5 rounded-[var(--radius-sm)] border border-border bg-bg text-xs text-ink flex items-start gap-2">
                      <AlertTriangle
                        className="w-3.5 h-3.5 text-warning shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <span>{bn ? item.actionHintBn : item.actionHintEn}</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      )}

      {/* ====================================================================
          TAB 2: GOOGLE SHEETS ONE-WAY MIRROR SYNC
         ==================================================================== */}
      {subTab === 'sheets' && (
        <div className="space-y-5">
          {syncNotice && (
            <div
              role="status"
              className={`rounded-[var(--radius-md)] border px-4 py-3 text-xs font-medium flex items-center gap-2 ${
                syncNotice.tone === 'success'
                  ? 'border-success bg-surface text-success'
                  : 'border-danger bg-surface text-danger'
              }`}
            >
              {syncNotice.tone === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              ) : (
                <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span>{syncNotice.text}</span>
            </div>
          )}

          {/* Mirror Control & 8-Tab Topology */}
          <Card surface="bg" padding="md" className="space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-border pb-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-bold text-ink">
                    {t(
                      'মাস্টার গুগল শিট ওয়ান-ওয়ে মিরর (৮ ট্যাব)',
                      'Master Google Sheet One-Way Mirror (8 Tabs)'
                    )}
                  </h2>
                  {sheetsHealthCheck && statusBadge(sheetsHealthCheck.status)}
                </div>
                <p className="text-xs text-muted">
                  {sheetsHealthCheck
                    ? bn
                      ? sheetsHealthCheck.detailBn
                      : sheetsHealthCheck.detailEn
                    : t(
                        'PostgreSQL সোর্স অব ট্রুথ থেকে নিরাপদ ওয়ান-ওয়ে এক্সেল/শিট মিরর।',
                        'Safe one-way spreadsheet mirror from the PostgreSQL source of truth.'
                      )}
                </p>
              </div>

              {latestSyncJob && (
                <div className="text-xs border border-border rounded-[var(--radius-md)] bg-surface px-3 py-2 shrink-0">
                  <span className="text-[11px] text-muted block">
                    {t('সর্বশেষ সিঙ্ক', 'Last Mirror Sync')}
                  </span>
                  <span className="font-mono font-semibold text-ink tabular-nums">
                    {formatLocaleNumber(latestSyncJob.rowsExportedCount, locale)}{' '}
                    {t('রো', 'rows')} · {formatLocaleDateTime(latestSyncJob.createdAt, locale)}
                  </span>
                </div>
              )}
            </div>

            {/* 8-Tab Visual Map */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted uppercase tracking-wide">
                <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('মিররকৃত ৮টি ডাটা ট্যাব', '8 Mirrored Data Tabs')}</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {MIRROR_TABS.map((tab, idx) => (
                  <div
                    key={tab.key}
                    className="px-3 py-2 rounded-[var(--radius-sm)] border border-border bg-surface text-xs flex items-center justify-between gap-2"
                  >
                    <span className="font-medium text-ink truncate">
                      {bn ? tab.labelBn : tab.labelEn}
                    </span>
                    <span className="font-mono text-[10px] text-muted shrink-0">
                      0{idx + 1}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Sync Trigger Bar */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <Button
                type="button"
                size="sm"
                variant="primary"
                disabled={syncBusy || !isSuperAdmin}
                onClick={() => void handleSheetsSync('incremental')}
                leftIcon={
                  <Zap
                    className={`w-3.5 h-3.5 ${syncBusy ? 'animate-pulse' : ''}`}
                    aria-hidden="true"
                  />
                }
              >
                {t('ইনক্রিমেন্টাল সিঙ্ক চালান', 'Run Incremental Sync')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={syncBusy || !isSuperAdmin}
                onClick={() => void handleSheetsSync('full_resync')}
                leftIcon={
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${syncBusy ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                }
              >
                {t('ফুল রিসিঙ্ক (৮ ট্যাব)', 'Full Resync (8 Tabs)')}
              </Button>
              {latestSnapshotPayload !== null && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleDownloadMirrorJson}
                  leftIcon={<Download className="w-3.5 h-3.5" aria-hidden="true" />}
                >
                  {t('৮-ট্যাব JSON ডাউনলোড', 'Download 8-Tab JSON')}
                </Button>
              )}
            </div>

            {/* Collapsible Apps Script Setup Guide */}
            <details className="text-xs border-t border-border pt-3">
              <summary className="cursor-pointer min-h-[44px] flex items-center gap-2 font-semibold text-ink">
                <Terminal className="w-4 h-4 text-muted" aria-hidden="true" />
                <span>
                  {t(
                    'Google Apps Script (Code.gs) সেটআপ গাইড দেখুন',
                    'View Google Apps Script (Code.gs) Setup Guide'
                  )}
                </span>
              </summary>
              <div className="mt-2 space-y-3 rounded-[var(--radius-md)] border border-border bg-surface p-3.5">
                <ol className="space-y-1.5 text-muted list-decimal list-inside">
                  <li>
                    {t(
                      'Google Sheet খুলে Extensions → Apps Script-এ নিচের কোড পেস্ট করুন।',
                      'Open your Google Sheet → Extensions → Apps Script and paste the script below.'
                    )}
                  </li>
                  <li>
                    {t(
                      'Script Properties-এ PANCHABINDU_SHARED_SECRET সেট করুন (ঐচ্ছিক কিন্তু সুপারিশকৃত)।',
                      'Set PANCHABINDU_SHARED_SECRET in Script Properties (optional, recommended).'
                    )}
                  </li>
                  <li>
                    {t(
                      'Deploy → Web App করে পাওয়া URL-টি সার্ভার এনভায়রনমেন্ট GOOGLE_SHEETS_APPS_SCRIPT_URL হিসেবে দিন।',
                      'Deploy as a Web App and configure GOOGLE_SHEETS_APPS_SCRIPT_URL in environment variables.'
                    )}
                  </li>
                </ol>
                <div className="rounded-[var(--radius-md)] border border-border bg-bg overflow-hidden">
                  <div className="flex items-center justify-between px-3 py-2 border-b border-border bg-surface">
                    <span className="font-mono text-[11px] font-semibold text-ink">
                      Code.gs
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(APPS_SCRIPT_CODE_GS);
                          setCopiedCodeGs(true);
                          setTimeout(() => setCopiedCodeGs(false), 2500);
                        } catch {
                          // ignore clipboard failure
                        }
                      }}
                    >
                      {copiedCodeGs ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
                          {t('কপি হয়েছে', 'Copied')}
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
                          {t('Code.gs কপি করুন', 'Copy Code.gs')}
                        </>
                      )}
                    </Button>
                  </div>
                  <pre className="p-3 text-[11px] font-mono overflow-x-auto text-ink leading-relaxed">
                    {APPS_SCRIPT_CODE_GS}
                  </pre>
                </div>
              </div>
            </details>
          </Card>

          {/* Sync Job History */}
          <Card surface="bg" padding="md" className="space-y-3">
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <h2 className="text-sm font-bold text-ink">
                {t('সিঙ্ক জব হিস্ট্রি', 'Sync Job History')}
              </h2>
              <span className="text-xs font-mono text-muted tabular-nums">
                {formatLocaleNumber(sheetsSyncHistory.length, locale)}{' '}
                {t('টি রেকর্ড', 'records')}
              </span>
            </div>

            {sheetsSyncHistory.length === 0 ? (
              <EmptyState
                title={t('এখনো কোনো সিঙ্ক চালানো হয়নি', 'No sync jobs yet')}
                description={t(
                  'উপরের বাটন থেকে প্রথম ইনক্রিমেন্টাল বা ফুল মিরর সিঙ্ক তৈরি করুন।',
                  'Run your first incremental or full mirror sync above.'
                )}
              />
            ) : (
              <div className="divide-y divide-border border border-border rounded-[var(--radius-md)] bg-surface">
                {sheetsSyncHistory.slice(0, 15).map((job) => (
                  <div
                    key={job.id}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge status={job.status === 'pushed_to_webhook' ? 'success' : 'neutral'}>
                          {job.status === 'pushed_to_webhook'
                            ? t('লাইভ ওয়েবহুকে পুশড', 'Pushed Live')
                            : t('লোকাল স্ন্যাপশট', 'Local Snapshot')}
                        </Badge>
                        <span className="font-mono text-[11px] px-1.5 py-0.5 rounded-[var(--radius-sm)] border border-border bg-bg text-muted">
                          {job.mode}
                        </span>
                        <span className="text-ink font-semibold tabular-nums">
                          {formatLocaleNumber(job.rowsExportedCount, locale)} {t('রো', 'rows')}
                        </span>
                      </div>
                      <p className="text-muted">{job.summaryBn}</p>
                    </div>
                    <span className="text-[11px] font-mono text-muted tabular-nums shrink-0">
                      @{job.triggeredByUsername} · {formatLocaleDateTime(job.createdAt, locale)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* ====================================================================
          TAB 3: CONSENT-GATED VISITOR & PRODUCT ANALYTICS
         ==================================================================== */}
      {subTab === 'analytics' && (
        <AnalyticsPanel
          locale={locale}
          isSuperAdmin={isSuperAdmin}
          embedded
          products={products}
          orders={orders}
          rangeDays={analyticsDays}
          onRangeDaysChange={setAnalyticsDays}
          externalData={analyticsData}
          externalState={analyticsState}
          onExternalReload={loadAnalytics}
        />
      )}
    </section>
  );
}
