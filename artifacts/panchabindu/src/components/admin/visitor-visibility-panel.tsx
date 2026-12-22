'use client';

/**
 * Admin Visitor Visibility board — "who is on the shop right now, and what are they seeing".
 *
 * Five questions, five blocks, in the order an operator asks them:
 *   1. LIVE      — current sessions with account badge, page, product, dwell, geo, browser, network
 *   2. PRODUCTS  — per-product views, distinct viewers, cart rate, average dwell & scroll
 *   3. GEOGRAPHY — country / division / district, with an honest "how we know" coverage bar
 *   4. JOURNEYS  — one row per visitor: sessions, active minutes, products walked, paths
 *   5. NETWORK   — connection classes, TTFB p75, failing endpoints (the real connectivity health)
 *
 * Privacy is a first-class part of the UI, not a footnote: the panel renders masked account
 * handles and short IP digests only, and says so in the header. `.admin-theme` semantic tokens.
 */
import * as React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  Clock,
  Compass,
  Download,
  Eye,
  Gauge,
  Globe2,
  MapPin,
  Monitor,
  Radio,
  RefreshCw,
  Route,
  Search,
  ShieldCheck,
  ShoppingCart,
  Signal,
  Smartphone,
  Tablet,
  UserCheck,
  Users,
  WifiOff,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { adminFetch as fetch } from '@/lib/admin/admin-fetch';
import { downloadCsv } from '@/lib/analytics/csv';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { Badge, Button, Card } from '../ui/primitives';

type Locale = 'bn' | 'en';

export interface VisibilityLiveRow {
  vid: string;
  sid: string;
  lastSeenAt: string;
  activeSeconds: number;
  currentPath: string | null;
  productId: string | null;
  device: string | null;
  browser: string | null;
  os: string | null;
  locale: string | null;
  region: string | null;
  country: string | null;
  net: string | null;
  signedIn: boolean;
  accountLabel: string | null;
  ipHint: string | null;
  events: number;
}

export interface VisibilityDTO {
  success: boolean;
  generatedAt: string;
  rangeDays: number;
  liveWindowSeconds: number;
  live: { liveNow: number; rows: VisibilityLiveRow[] };
  products: Array<{
    productId: string;
    nameBn?: string;
    nameEn?: string;
    slug?: string;
    views: number;
    uniqueViewers: number;
    addToCarts: number;
    avgDwellMs: number;
    avgScrollPct: number;
    cartRatePct: number;
  }>;
  geo: {
    country: Array<{ key: string; sessions: number; visitors: number }>;
    division: Array<{ key: string; nameBn?: string; nameEn?: string; sessions: number; visitors: number }>;
    district: Array<{ key: string; nameBn?: string; nameEn?: string; sessions: number; visitors: number }>;
    coverage: Array<{ source: string; sessions: number }>;
  };
  journeys: {
    totalVisitors: number;
    rows: Array<{
      vid: string;
      sessions: number;
      firstSeenAt: string;
      lastSeenAt: string;
      totalActiveMs: number;
      pageViews: number;
      productViews: number;
      addToCarts: number;
      device: string | null;
      region: string | null;
      country: string | null;
      districtNameBn: string | null;
      net: string | null;
      signedIn: boolean;
      accountLabel: string | null;
      ipHint: string | null;
      productIds: string[];
      paths: string[];
      geoSrc: string;
      lat: number | null;
      lon: number | null;
    }>;
  };
  connectivity: {
    network: Array<{ key: string; sessions: number }>;
    ttfb: { p75: number | null; count: number };
    apiFailureSessionPct: number;
    failingEndpoints: Array<{
      path: string;
      failures: number;
      sessions: number;
      avgLatencyMs: number | null;
      lastStatus: number | null;
    }>;
    daily: Array<{ day: string; sessions: number; apiFailureSessions: number; ttfbP75: number | null }>;
  };
  privacy: {
    noteBn: string;
    noteEn: string;
    geoPrecision: string[];
    retentionDays: number;
  };
  storage: { eventsStored: number; maxEvents: number };
}

export interface VisitorVisibilityPanelProps {
  locale: Locale;
  isSuperAdmin: boolean;
  /**
   * Embedded inside the single Analytics dashboard: no separate title/range bar (the parent
   * owns the window) and no duplicate CSV button. This keeps the whole feature on ONE screen.
   */
  embedded?: boolean;
  /** Catalog lookup so a product id renders as a name. */
  products?: Array<{ productId?: string; nameBn?: string; nameEn?: string }>;
  /** Controlled window; the parent owns the range so Health/Analytics stay in sync. */
  rangeDays?: number;
  onRangeDaysChange?: (days: number) => void;
}

const RANGE_OPTIONS = [
  { days: 1, bn: 'আজ', en: 'Today' },
  { days: 7, bn: '৭ দিন', en: '7 days' },
  { days: 30, bn: '৩০ দিন', en: '30 days' },
] as const;

const GEO_SOURCE_LABEL: Record<string, { bn: string; en: string }> = {
  edge: { bn: 'নেটওয়ার্ক (মোটা)', en: 'Network (coarse)' },
  checkout: { bn: 'চেকআউট ঠিকানা', en: 'Checkout address' },
  account: { bn: 'অ্যাকাউন্ট প্রোফাইল', en: 'Account profile' },
  gps: { bn: 'GPS (সম্মতিতে)', en: 'GPS (opt-in)' },
  none: { bn: 'অজানা', en: 'Unknown' },
};

const NETWORK_LABEL: Record<string, { bn: string; en: string }> = {
  wifi: { bn: 'ওয়াইফাই', en: 'Wi-Fi' },
  ethernet: { bn: 'ল্যান', en: 'Ethernet' },
  mobile: { bn: 'মোবাইল (৪জি)', en: 'Mobile (4G)' },
  slow: { bn: 'ধীর (২জি/৩জি)', en: 'Slow (2G/3G)' },
};

function deviceIcon(device: string | null) {
  if (device === 'mobile') return Smartphone;
  if (device === 'tablet') return Tablet;
  return Monitor;
}

function formatDuration(seconds: number, locale: Locale): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${formatLocaleNumber(s, locale)}${locale === 'bn' ? 'সে' : 's'}`;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  if (m < 60) return `${formatLocaleNumber(m, locale)}${locale === 'bn' ? 'মি' : 'm'} ${formatLocaleNumber(rest, locale)}${locale === 'bn' ? 'সে' : 's'}`;
  return `${formatLocaleNumber(Math.floor(m / 60), locale)}${locale === 'bn' ? 'ঘ' : 'h'} ${formatLocaleNumber(m % 60, locale)}${locale === 'bn' ? 'মি' : 'm'}`;
}

function relativeSeconds(iso: string): number {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 0;
  return Math.max(0, Math.round((Date.now() - ms) / 1000));
}

const T = {
  title: { bn: 'লাইভ ভিজিটর ভিজিবিলিটি', en: 'Live Visitor Visibility' },
  subtitle: {
    bn: 'এখন কে আছে, কী দেখছে, কতক্ষণ, কোথা থেকে — নাম/ফোন ছাড়া, শুধু হ্যাশড ও মাস্কড পরিচয়',
    en: 'Who is here now, what they read, for how long, from where — no names or phones, only hashed & masked identity',
  },
  liveNow: { bn: 'এখন অনলাইনে', en: 'Live now' },
  liveWindow: { bn: 'লাইভ উইন্ডো', en: 'Live window' },
  visitors: { bn: 'ভিজিটর', en: 'Visitors' },
  products: { bn: 'পণ্য আগ্রহ', en: 'Product interest' },
  geography: { bn: 'ভূগোল', en: 'Geography' },
  journeys: { bn: 'ভিজিটর জার্নি', en: 'Visitor journeys' },
  network: { bn: 'নেটওয়ার্ক স্বাস্থ্য', en: 'Network health' },
  refresh: { bn: 'রিফ্রেশ', en: 'Refresh' },
  csv: { bn: 'CSV এক্সপোর্ট', en: 'Export CSV' },
  empty: { bn: 'এই উইন্ডোতে কোনো ডেটা নেই।', en: 'No data in this window yet.' },
  failed: { bn: 'লোড করা যায়নি।', en: 'Could not load.' },
  retry: { bn: 'আবার চেষ্টা', en: 'Retry' },
  search: { bn: 'খুঁজুন (পথ, জেলা, অ্যাকাউন্ট)', en: 'Search (path, district, account)' },
  account: { bn: 'অ্যাকাউন্ট', en: 'Account' },
  anonymous: { bn: 'অতিথি', en: 'Guest' },
  page: { bn: 'বর্তমান পথ', en: 'Current page' },
  dwell: { bn: 'সক্রিয় সময়', en: 'Active time' },
  geo: { bn: 'অবস্থান', en: 'Location' },
  device: { bn: 'ডিভাইস', en: 'Device' },
  net: { bn: 'নেটওয়ার্ক', en: 'Network' },
  ip: { bn: 'আইপি হিন্ট', en: 'IP hint' },
  lastSeen: { bn: 'শেষ দেখা', en: 'Last seen' },
  views: { bn: 'ভিউ', en: 'Views' },
  viewers: { bn: 'স্বতন্ত্র দর্শক', en: 'Unique viewers' },
  atc: { bn: 'কার্টে', en: 'Cart' },
  cartRate: { bn: 'কার্ট রেট', en: 'Cart rate' },
  avgDwell: { bn: 'গড় সময়', en: 'Avg dwell' },
  scroll: { bn: 'স্ক্রল', en: 'Scroll' },
  country: { bn: 'দেশ', en: 'Country' },
  division: { bn: 'বিভাগ', en: 'Division' },
  district: { bn: 'জেলা', en: 'District' },
  coverage: { bn: 'কীভাবে জানা গেল', en: 'How we know' },
  sessions: { bn: 'সেশন', en: 'Sessions' },
  paths: { bn: 'পথ', en: 'Paths' },
  productsWalked: { bn: 'দেখা পণ্য', en: 'Products walked' },
  ttfb: { bn: 'TTFB p75', en: 'TTFB p75' },
  failing: { bn: 'ব্যর্থ রিকোয়েস্ট', en: 'Failing requests' },
  failingSessions: { bn: 'ব্যর্থ API সহ সেশন', en: 'Sessions with API failures' },
  endpoint: { bn: 'এন্ডপয়েন্ট', en: 'Endpoint' },
  failures: { bn: 'ব্যর্থতা', en: 'Failures' },
  latency: { bn: 'গড় লেটেন্সি', en: 'Avg latency' },
  status: { bn: 'শেষ স্ট্যাটাস', en: 'Last status' },
  privacyNote: { bn: 'গোপনীয়তা', en: 'Privacy' },
  storage: { bn: 'স্টোরেজ', en: 'Storage' },
} as const;

export function VisitorVisibilityPanel({
  locale,
  isSuperAdmin,
  products = [],
  rangeDays: controlledRange,
  onRangeDaysChange,
  embedded = false,
}: VisitorVisibilityPanelProps) {
  const prefersReduced = useReducedMotion();
  const bn = locale === 'bn';
  const t = React.useCallback((k: keyof typeof T) => T[k][locale], [locale]);

  const [internalRange, setInternalRange] = React.useState(1);
  const rangeDays = controlledRange ?? internalRange;
  const setRangeDays = onRangeDaysChange ?? setInternalRange;

  const [data, setData] = React.useState<VisibilityDTO | null>(null);
  const [state, setState] = React.useState<'loading' | 'ready' | 'error'>('loading');
  const [query, setQuery] = React.useState('');
  const [nowTick, setNowTick] = React.useState(0);

  const productNames = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      if (!p.productId) continue;
      map.set(p.productId, (bn ? p.nameBn : p.nameEn) || p.nameBn || p.nameEn || p.productId);
    }
    return map;
  }, [products, bn]);

  const load = React.useCallback(async () => {
    if (!isSuperAdmin) {
      setState('error');
      return;
    }
    setState((prev) => (prev === 'ready' ? prev : 'loading'));
    try {
      const res = await fetch(`/api/admin/analytics/visibility?days=${rangeDays}`, {
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(String(res.status));
      const payload = (await res.json()) as VisibilityDTO;
      if (!payload.success) throw new Error('failed');
      setData(payload);
      setState('ready');
    } catch {
      setState('error');
    }
  }, [isSuperAdmin, rangeDays]);

  React.useEffect(() => {
    void load();
  }, [load]);

  // Keep the "live now" board honest without hammering the API: refresh every 30 s while
  // the tab is visible. Analytics must never be a polling tax on the server.
  React.useEffect(() => {
    if (!isSuperAdmin) return undefined;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 30_000);
    return () => clearInterval(timer);
  }, [isSuperAdmin, load]);

  React.useEffect(() => {
    const timer = setInterval(() => setNowTick((n) => n + 1), 5_000);
    return () => clearInterval(timer);
  }, []);

  const q = query.trim().toLowerCase();
  const liveRows = React.useMemo(() => {
    const rows = data?.live.rows ?? [];
    if (!q) return rows;
    return rows.filter((r) =>
      `${r.currentPath ?? ''} ${r.region ?? ''} ${r.country ?? ''} ${r.accountLabel ?? ''} ${r.browser ?? ''} ${r.os ?? ''} ${r.ipHint ?? ''}`
        .toLowerCase()
        .includes(q),
    );
  }, [data?.live.rows, q]);

  const journeyRows = React.useMemo(() => {
    const rows = data?.journeys.rows ?? [];
    if (!q) return rows;
    return rows.filter((r) =>
      `${r.region ?? ''} ${r.country ?? ''} ${r.districtNameBn ?? ''} ${r.accountLabel ?? ''} ${r.paths.join(' ')} ${r.ipHint ?? ''}`
        .toLowerCase()
        .includes(q),
    );
  }, [data?.journeys.rows, q]);

  const geoBars = React.useMemo(
    () =>
      (data?.geo.district ?? []).slice(0, 10).map((d) => ({
        name: (bn ? d.nameBn : d.nameEn) || d.nameEn || d.nameBn || d.key,
        sessions: d.sessions,
      })),
    [data?.geo.district, bn],
  );

  const coverageTotal = React.useMemo(
    () => Math.max(1, (data?.geo.coverage ?? []).reduce((sum, c) => sum + c.sessions, 0)),
    [data?.geo.coverage],
  );

  const exportCsv = React.useCallback(() => {
    if (!data) return;
    downloadCsv(`visitors-${rangeDays}d.csv`, [
      ['vid', 'sessions', 'activeSeconds', 'pageViews', 'productViews', 'addToCarts', 'device', 'region', 'country', 'district', 'network', 'signedIn', 'account', 'ipHint', 'firstSeen', 'lastSeen', 'paths', 'products'],
      ...data.journeys.rows.map((r) => [
        r.vid,
        r.sessions,
        Math.round(r.totalActiveMs / 1000),
        r.pageViews,
        r.productViews,
        r.addToCarts,
        r.device ?? '',
        r.region ?? '',
        r.country ?? '',
        r.districtNameBn ?? '',
        r.net ?? '',
        r.signedIn ? 'yes' : 'no',
        r.accountLabel ?? '',
        r.ipHint ?? '',
        r.firstSeenAt,
        r.lastSeenAt,
        r.paths.join(' > '),
        r.productIds.join(' | '),
      ]),
    ]);
  }, [data, rangeDays]);

  if (!isSuperAdmin) {
    return (
      <Card surface="bg" padding="md">
        <p className="text-sm text-muted">{t('failed')}</p>
      </Card>
    );
  }

  return (
    <div className={embedded ? 'space-y-5' : 'space-y-5'}>
      {/* Controls — embedded mode inherits the parent dashboard's window + refresh */}
      {!embedded && (
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-[var(--radius-md)] border border-border bg-surface p-3.5">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-ink flex items-center gap-2">
            <Radio className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
            {t('title')}
          </h2>
          <p className="text-xs text-muted">{t('subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label={bn ? 'সময়সীমা নির্বাচন' : 'Select time window'}
            className="inline-flex items-center gap-1 rounded-[var(--radius-md)] border border-border bg-bg p-1"
          >
            {RANGE_OPTIONS.map((opt) => {
              const active = rangeDays === opt.days;
              return (
                <button
                  key={opt.days}
                  type="button"
                  onClick={() => setRangeDays(opt.days)}
                  aria-pressed={active}
                  className={`relative min-h-[44px] px-3 rounded-[var(--radius-sm)] text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active ? 'text-bg font-semibold' : 'text-muted hover:text-ink'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="visibility-range-pill"
                      transition={prefersReduced ? { duration: 0 } : { type: 'spring', stiffness: 450, damping: 32 }}
                      className="absolute inset-0 rounded-[var(--radius-sm)] bg-ink z-0"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10">{opt[locale]}</span>
                </button>
              );
            })}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void load()}
            leftIcon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
          >
            {t('refresh')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={exportCsv}
            disabled={!data}
            leftIcon={<Download className="w-3.5 h-3.5" aria-hidden="true" />}
          >
            {t('csv')}
          </Button>
        </div>
      </div>
      )}

      {state === 'loading' && !data && (
        <div className="space-y-4" aria-busy="true">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="h-24 rounded-[var(--radius-md)] border border-border bg-surface animate-pulse" />
            ))}
          </div>
          <div className="h-64 rounded-[var(--radius-md)] border border-border bg-surface animate-pulse" />
        </div>
      )}

      {state === 'error' && (
        <Card surface="surface" padding="md" className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-danger font-medium">{t('failed')}</p>
          <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
            {t('retry')}
          </Button>
        </Card>
      )}

      {state === 'ready' && data && (
        <span className="hidden" aria-live="polite">
          {data.generatedAt}-{nowTick}
        </span>
      )}

      {data && (
        <>
          {/* KPI strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Card surface="surface" padding="md" className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-muted">
                <span>{t('liveNow')}</span>
                <Activity className="w-3.5 h-3.5 text-success" aria-hidden="true" />
              </div>
              <p className="text-xl font-bold text-success">{formatLocaleNumber(data.live.liveNow, locale)}</p>
              <p className="text-[11px] font-mono text-muted">
                {t('liveWindow')}: {data.liveWindowSeconds}s
              </p>
            </Card>
            <Card surface="surface" padding="md" className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-muted">
                <span>{t('visitors')}</span>
                <Users className="w-3.5 h-3.5 text-info" aria-hidden="true" />
              </div>
              <p className="text-xl font-bold text-ink">{formatLocaleNumber(data.journeys.totalVisitors, locale)}</p>
              <p className="text-[11px] text-muted">
                {bn ? 'সর্বশেষ' : 'last'} {data.rangeDays}{bn ? ' দিনে' : 'd'}
              </p>
            </Card>
            <Card surface="surface" padding="md" className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-muted">
                <span>{t('ttfb')}</span>
                <Gauge className="w-3.5 h-3.5 text-ink" aria-hidden="true" />
              </div>
              <p className="text-xl font-bold text-ink">
                {data.connectivity.ttfb.p75 === null
                  ? '—'
                  : `${formatLocaleNumber(data.connectivity.ttfb.p75, locale)}ms`}
              </p>
              <p className="text-[11px] font-mono text-muted">{data.connectivity.ttfb.count} {bn ? 'নমুনা' : 'samples'}</p>
            </Card>
            <Card surface="surface" padding="md" className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-muted">
                <span>{t('failingSessions')}</span>
                <AlertTriangle
                  className={`w-3.5 h-3.5 ${data.connectivity.apiFailureSessionPct > 5 ? 'text-danger' : 'text-success'}`}
                  aria-hidden="true"
                />
              </div>
              <p
                className={`text-xl font-bold ${data.connectivity.apiFailureSessionPct > 5 ? 'text-danger' : 'text-success'}`}
              >
                {data.connectivity.apiFailureSessionPct}%
              </p>
              <p className="text-[11px] text-muted">{t('failing')}</p>
            </Card>
          </div>

          {/* Search */}
          <div className="relative">
            <Search
              className="w-4 h-4 text-muted absolute start-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('search')}
              aria-label={t('search')}
              className="w-full min-h-[44px] ps-9 pe-3 rounded-[var(--radius-md)] border border-border bg-surface text-base md:text-sm text-ink placeholder:text-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
          </div>

          {/* 1. LIVE */}
          <Card surface="surface" padding="md" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
              <h3 className="text-sm font-bold text-ink flex items-center gap-1.5">
                <Radio className="w-4 h-4 text-success" aria-hidden="true" />
                {t('liveNow')}
              </h3>
              <span className="text-[11px] font-mono text-muted tabular-nums">
                {formatLocaleNumber(liveRows.length, locale)} {t('sessions')} · {data.liveWindowSeconds}s
              </span>
            </div>

            {liveRows.length === 0 ? (
              <p className="text-xs text-muted py-6 text-center">{t('empty')}</p>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label={bn ? 'লাইভ ভিজিটর সেশন টেবিল' : 'Live visitor sessions table'}
                className="overflow-x-auto"
              >
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-[11px] text-muted text-start">
                      <th className="py-2 pe-3 font-medium text-start">{t('account')}</th>
                      <th className="py-2 pe-3 font-medium text-start">{t('page')}</th>
                      <th className="py-2 pe-3 font-medium text-start">{t('dwell')}</th>
                      <th className="py-2 pe-3 font-medium text-start">{t('geo')}</th>
                      <th className="py-2 pe-3 font-medium text-start">{t('device')}</th>
                      <th className="py-2 pe-3 font-medium text-start">{t('net')}</th>
                      <th className="py-2 pe-3 font-medium text-start">{t('ip')}</th>
                      <th className="py-2 font-medium text-start">{t('lastSeen')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {liveRows.map((row) => {
                      const DeviceIcon = deviceIcon(row.device);
                      const productName = row.productId ? productNames.get(row.productId) : null;
                      return (
                        <tr key={row.sid} className="border-t border-border align-top">
                          <td className="py-2 pe-3">
                            <div className="flex items-center gap-1.5">
                              {row.signedIn ? (
                                <UserCheck className="w-3.5 h-3.5 text-success shrink-0" aria-hidden="true" />
                              ) : (
                                <Users className="w-3.5 h-3.5 text-muted shrink-0" aria-hidden="true" />
                              )}
                              <span className={row.signedIn ? 'text-ink font-medium' : 'text-muted'}>
                                {row.signedIn ? row.accountLabel ?? t('account') : t('anonymous')}
                              </span>
                            </div>
                          </td>
                          <td className="py-2 pe-3 max-w-[220px]">
                            <p className="font-mono text-ink truncate" title={row.currentPath ?? ''}>
                              {row.currentPath ?? '—'}
                            </p>
                            {productName && <p className="text-muted truncate">{productName}</p>}
                          </td>
                          <td className="py-2 pe-3 font-mono tabular-nums text-ink whitespace-nowrap">
                            {formatDuration(row.activeSeconds, locale)}
                          </td>
                          <td className="py-2 pe-3 text-ink whitespace-nowrap">
                            {row.region || row.country ? (
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="w-3 h-3 text-muted" aria-hidden="true" />
                                {[row.region, row.country].filter(Boolean).join(' · ')}
                              </span>
                            ) : (
                              <span className="text-muted">—</span>
                            )}
                          </td>
                          <td className="py-2 pe-3 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1 text-ink">
                              <DeviceIcon className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
                              {row.browser ?? row.device ?? '—'}
                            </span>
                            {row.os && <span className="block text-[10px] text-muted">{row.os}</span>}
                          </td>
                          <td className="py-2 pe-3 whitespace-nowrap">
                            {row.net ? (
                              <span className="inline-flex items-center gap-1 text-ink">
                                <Signal className="w-3 h-3 text-muted" aria-hidden="true" />
                                {NETWORK_LABEL[row.net]?.[locale] ?? row.net}
                              </span>
                            ) : (
                              <span className="text-muted">—</span>
                            )}
                          </td>
                          <td className="py-2 pe-3 font-mono text-muted">{row.ipHint ?? '—'}</td>
                          <td className="py-2 font-mono tabular-nums text-muted whitespace-nowrap">
                            {formatDuration(relativeSeconds(row.lastSeenAt), locale)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {/* 2. PRODUCTS */}
          <Card surface="surface" padding="md" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
              <h3 className="text-sm font-bold text-ink flex items-center gap-1.5">
                <Eye className="w-4 h-4 text-ink" aria-hidden="true" />
                {t('products')}
              </h3>
              <span className="text-[11px] font-mono text-muted">
                {bn ? `সর্বশেষ ${rangeDays} দিন` : `Last ${rangeDays}d`}
              </span>
            </div>
            {data.products.length === 0 ? (
              <p className="text-xs text-muted py-6 text-center">{t('empty')}</p>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label={bn ? 'পণ্য দর্শন আগ্রহ টেবিল' : 'Product view interest table'}
                className="overflow-x-auto"
              >
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-[11px] text-muted">
                      <th className="py-2 pe-3 font-medium text-start">{bn ? 'পণ্য' : 'Product'}</th>
                      <th className="py-2 pe-3 font-medium text-end">{t('views')}</th>
                      <th className="py-2 pe-3 font-medium text-end">{t('viewers')}</th>
                      <th className="py-2 pe-3 font-medium text-end">{t('atc')}</th>
                      <th className="py-2 pe-3 font-medium text-end">{t('cartRate')}</th>
                      <th className="py-2 pe-3 font-medium text-end">{t('avgDwell')}</th>
                      <th className="py-2 font-medium text-end">{t('scroll')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.products.slice(0, 15).map((p) => (
                      <tr key={p.productId} className="border-t border-border">
                        <td className="py-2 pe-3 text-ink max-w-[260px] truncate">
                          {(bn ? p.nameBn : p.nameEn) || p.nameEn || p.nameBn || p.productId}
                        </td>
                        <td className="py-2 pe-3 text-end font-mono tabular-nums">{formatLocaleNumber(p.views, locale)}</td>
                        <td className="py-2 pe-3 text-end font-mono tabular-nums">{formatLocaleNumber(p.uniqueViewers, locale)}</td>
                        <td className="py-2 pe-3 text-end font-mono tabular-nums">{formatLocaleNumber(p.addToCarts, locale)}</td>
                        <td className="py-2 pe-3 text-end font-mono tabular-nums">
                          <Badge status={p.cartRatePct >= 10 ? 'success' : p.cartRatePct >= 3 ? 'warning' : 'neutral'}>
                            {p.cartRatePct}%
                          </Badge>
                        </td>
                        <td className="py-2 pe-3 text-end font-mono tabular-nums">
                          {formatDuration(Math.round(p.avgDwellMs / 1000), locale)}
                        </td>
                        <td className="py-2 text-end font-mono tabular-nums text-muted">{p.avgScrollPct}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {/* 3. GEOGRAPHY */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <Card surface="surface" padding="md" className="lg:col-span-7 space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
                <h3 className="text-sm font-bold text-ink flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-ink" aria-hidden="true" />
                  {t('geography')}
                </h3>
                <span className="text-[11px] font-mono text-muted">{t('sessions')}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <p className="text-[11px] uppercase tracking-wide text-muted mb-1.5">{t('country')}</p>
                  <ul className="space-y-1">
                    {(data.geo.country.length ? data.geo.country : []).slice(0, 8).map((c) => (
                      <li key={c.key} className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 text-ink">
                          <Globe2 className="w-3 h-3 text-muted" aria-hidden="true" />
                          {c.key}
                        </span>
                        <span className="font-mono tabular-nums text-muted">
                          {formatLocaleNumber(c.sessions, locale)}
                        </span>
                      </li>
                    ))}
                    {data.geo.country.length === 0 && <li className="text-xs text-muted">—</li>}
                  </ul>
                </div>
                <div>
                  <p className="text-[11px] uppercase tracking-wide text-muted mb-1.5">{t('division')}</p>
                  <ul className="space-y-1">
                    {data.geo.division.slice(0, 8).map((d) => (
                      <li key={d.key} className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-ink truncate">{(bn ? d.nameBn : d.nameEn) || d.nameEn || d.key}</span>
                        <span className="font-mono tabular-nums text-muted">
                          {formatLocaleNumber(d.sessions, locale)}
                        </span>
                      </li>
                    ))}
                    {data.geo.division.length === 0 && <li className="text-xs text-muted">—</li>}
                  </ul>
                </div>
              </div>

              {geoBars.length > 0 && (
                <div className="h-[190px] w-full min-w-[220px]">
                  <ResponsiveContainer width="100%" height="100%" minWidth={220} minHeight={170}>
                    <BarChart data={geoBars} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
                      <XAxis
                        dataKey="name"
                        tick={{ fill: 'var(--color-muted)', fontSize: 10 }}
                        tickLine={false}
                        axisLine={{ stroke: 'var(--color-border)' }}
                        interval={0}
                        angle={-25}
                        textAnchor="end"
                        height={54}
                      />
                      <YAxis
                        tick={{ fill: 'var(--color-muted)', fontSize: 10 }}
                        tickLine={false}
                        axisLine={false}
                        allowDecimals={false}
                      />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const pt = payload[0].payload as (typeof geoBars)[number];
                          return (
                            <div className="p-2 rounded-[var(--radius-sm)] border border-border bg-bg text-xs">
                              <p className="font-medium text-ink">{pt.name}</p>
                              <p className="font-mono text-muted">
                                {t('sessions')}: {pt.sessions}
                              </p>
                            </div>
                          );
                        }}
                      />
                      <Bar dataKey="sessions" radius={[3, 3, 0, 0]} isAnimationActive={!prefersReduced}>
                        {geoBars.map((_, i) => (
                          <Cell key={i} fill={i === 0 ? 'var(--color-ink)' : 'var(--color-info)'} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}

              <p className="text-[11px] text-muted">
                {t('district')}: {(data.geo.district.slice(0, 6).map((d) => (bn ? d.nameBn : d.nameEn)).filter(Boolean) as string[]).join(' · ') || '—'}
              </p>
            </Card>

            <Card surface="surface" padding="md" className="lg:col-span-5 space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
                <h3 className="text-sm font-bold text-ink flex items-center gap-1.5">
                  <Compass className="w-4 h-4 text-ink" aria-hidden="true" />
                  {t('coverage')}
                </h3>
                <ShieldCheck className="w-4 h-4 text-success" aria-hidden="true" />
              </div>
              <div className="space-y-2">
                {data.geo.coverage.map((c) => {
                  const pct = Math.round((c.sessions / coverageTotal) * 100);
                  const label = GEO_SOURCE_LABEL[c.source]?.[locale] ?? c.source;
                  return (
                    <div key={c.source} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-ink">{label}</span>
                        <span className="font-mono tabular-nums text-muted">
                          {formatLocaleNumber(c.sessions, locale)} · {pct}%
                        </span>
                      </div>
                      <div className="h-1.5 rounded-[var(--radius-sm)] bg-bg overflow-hidden">
                        <div
                          className={`h-full ${c.source === 'none' ? 'bg-muted' : 'bg-success'}`}
                          style={{ width: `${Math.max(2, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
                {data.geo.coverage.length === 0 && <p className="text-xs text-muted">{t('empty')}</p>}
              </div>
              <div className="rounded-[var(--radius-sm)] border border-border bg-bg p-2.5 space-y-1">
                <p className="text-[11px] font-semibold text-ink flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-success" aria-hidden="true" />
                  {t('privacyNote')}
                </p>
                <p className="text-[11px] leading-relaxed text-muted">
                  {bn ? data.privacy.noteBn : data.privacy.noteEn}
                </p>
                <p className="text-[10px] font-mono text-muted">
                  {data.privacy.geoPrecision.join(' · ')} · {data.privacy.retentionDays}d
                </p>
              </div>
            </Card>
          </div>

          {/* 4. JOURNEYS */}
          <Card surface="surface" padding="md" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
              <h3 className="text-sm font-bold text-ink flex items-center gap-1.5">
                <Route className="w-4 h-4 text-ink" aria-hidden="true" />
                {t('journeys')}
              </h3>
              <span className="text-[11px] font-mono text-muted">
                {formatLocaleNumber(data.journeys.totalVisitors, locale)} {t('visitors')}
              </span>
            </div>
            {journeyRows.length === 0 ? (
              <p className="text-xs text-muted py-6 text-center">{t('empty')}</p>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label={bn ? 'ভিজিটর ভ্রমণ সারাংশ টেবিল' : 'Visitor journeys summary table'}
                className="overflow-x-auto"
              >
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-[11px] text-muted">
                      <th className="py-2 pe-3 font-medium text-start">{t('account')}</th>
                      <th className="py-2 pe-3 font-medium text-end">{t('sessions')}</th>
                      <th className="py-2 pe-3 font-medium text-end">{t('dwell')}</th>
                      <th className="py-2 pe-3 font-medium text-end">{t('views')}</th>
                      <th className="py-2 pe-3 font-medium text-end">{t('productsWalked')}</th>
                      <th className="py-2 pe-3 font-medium text-end">{t('atc')}</th>
                      <th className="py-2 pe-3 font-medium text-start">{t('geo')}</th>
                      <th className="py-2 pe-3 font-medium text-start">{t('paths')}</th>
                      <th className="py-2 font-medium text-start">{t('ip')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {journeyRows.slice(0, 25).map((r) => (
                      <tr key={r.vid} className="border-t border-border align-top">
                        <td className="py-2 pe-3">
                          <span className={r.signedIn ? 'text-ink font-medium' : 'text-muted'}>
                            {r.signedIn ? r.accountLabel ?? t('account') : t('anonymous')}
                          </span>
                        </td>
                        <td className="py-2 pe-3 text-end font-mono tabular-nums">{r.sessions}</td>
                        <td className="py-2 pe-3 text-end font-mono tabular-nums whitespace-nowrap">
                          {formatDuration(Math.round(r.totalActiveMs / 1000), locale)}
                        </td>
                        <td className="py-2 pe-3 text-end font-mono tabular-nums">{r.pageViews}</td>
                        <td className="py-2 pe-3 text-end font-mono tabular-nums">{r.productViews}</td>
                        <td className="py-2 pe-3 text-end font-mono tabular-nums">{r.addToCarts}</td>
                        <td className="py-2 pe-3 whitespace-nowrap text-ink">
                          {[r.districtNameBn, r.region, r.country].filter(Boolean).join(' · ') || '—'}
                        </td>
                        <td className="py-2 pe-3 max-w-[260px]">
                          <span className="font-mono text-muted truncate block" title={r.paths.join(' > ')}>
                            {r.paths.slice(0, 3).join(' > ') || '—'}
                          </span>
                        </td>
                        <td className="py-2 font-mono text-muted">{r.ipHint ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {/* 5. NETWORK / CONNECTIVITY */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <Card surface="surface" padding="md" className="lg:col-span-5 space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
                <h3 className="text-sm font-bold text-ink flex items-center gap-1.5">
                  <Signal className="w-4 h-4 text-ink" aria-hidden="true" />
                  {t('network')}
                </h3>
                <WifiOff className="w-4 h-4 text-muted" aria-hidden="true" />
              </div>
              <div className="space-y-2">
                {data.connectivity.network.map((n) => {
                  const total = Math.max(
                    1,
                    data.connectivity.network.reduce((s, x) => s + x.sessions, 0),
                  );
                  const pct = Math.round((n.sessions / total) * 100);
                  return (
                    <div key={n.key} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-ink">{NETWORK_LABEL[n.key]?.[locale] ?? n.key}</span>
                        <span className="font-mono tabular-nums text-muted">
                          {formatLocaleNumber(n.sessions, locale)} · {pct}%
                        </span>
                      </div>
                      <div className="h-1.5 rounded-[var(--radius-sm)] bg-bg overflow-hidden">
                        <div
                          className={`h-full ${n.key === 'slow' ? 'bg-warning' : 'bg-ink'}`}
                          style={{ width: `${Math.max(2, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
                {data.connectivity.network.length === 0 && <p className="text-xs text-muted">{t('empty')}</p>}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-[var(--radius-sm)] border border-border bg-bg p-2">
                  <p className="text-[10px] text-muted uppercase">{t('ttfb')}</p>
                  <p className="text-sm font-bold font-mono text-ink">
                    {data.connectivity.ttfb.p75 === null ? '—' : `${data.connectivity.ttfb.p75}ms`}
                  </p>
                </div>
                <div className="rounded-[var(--radius-sm)] border border-border bg-bg p-2">
                  <p className="text-[10px] text-muted uppercase">{t('storage')}</p>
                  <p className="text-sm font-bold font-mono text-ink">
                    {formatLocaleNumber(data.storage.eventsStored, locale)}
                  </p>
                </div>
              </div>
            </Card>

            <Card surface="surface" padding="md" className="lg:col-span-7 space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
                <h3 className="text-sm font-bold text-ink flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-danger" aria-hidden="true" />
                  {t('failing')}
                </h3>
                <span className="text-[11px] font-mono text-muted">{t('endpoint')}</span>
              </div>
              {data.connectivity.failingEndpoints.length === 0 ? (
                <p className="text-xs text-success py-6 text-center">
                  {bn ? 'কোনো ব্যর্থ API কল নেই — সংযোগ সুস্থ।' : 'No failing API calls — connectivity is healthy.'}
                </p>
              ) : (
                <div
                  tabIndex={0}
                  role="region"
                  aria-label={bn ? 'ব্যর্থ API এন্ডপয়েন্ট টেবিল' : 'Failing API endpoints table'}
                  className="overflow-x-auto"
                >
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-[11px] text-muted">
                        <th className="py-2 pe-3 font-medium text-start">{t('endpoint')}</th>
                        <th className="py-2 pe-3 font-medium text-end">{t('failures')}</th>
                        <th className="py-2 pe-3 font-medium text-end">{t('sessions')}</th>
                        <th className="py-2 pe-3 font-medium text-end">{t('latency')}</th>
                        <th className="py-2 font-medium text-end">{t('status')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.connectivity.failingEndpoints.map((f) => (
                        <tr key={f.path} className="border-t border-border">
                          <td className="py-2 pe-3 font-mono text-ink truncate max-w-[240px]" title={f.path}>
                            {f.path}
                          </td>
                          <td className="py-2 pe-3 text-end font-mono tabular-nums text-danger">{f.failures}</td>
                          <td className="py-2 pe-3 text-end font-mono tabular-nums">{f.sessions}</td>
                          <td className="py-2 pe-3 text-end font-mono tabular-nums text-muted">
                            {f.avgLatencyMs === null ? '—' : `${f.avgLatencyMs}ms`}
                          </td>
                          <td className="py-2 text-end">
                            <Badge status={f.lastStatus && f.lastStatus >= 500 ? 'warning' : 'neutral'}>
                              {f.lastStatus ?? '—'}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="flex items-center gap-2 text-[11px] text-muted pt-1">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                {bn ? 'সর্বশেষ আপডেট' : 'Updated'}: {new Date(data.generatedAt).toLocaleTimeString(bn ? 'bn-BD' : 'en-GB')}
                <span className="mx-1 text-border">·</span>
                <ShoppingCart className="w-3.5 h-3.5" aria-hidden="true" />
                {bn ? '৫ মিনিট লাইভ উইন্ডো' : '5-minute live window'}
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
