/**
 * Admin Analytics view — first-party consent-gated visitor, funnel & product interest metrics.
 * Uses only `.admin-theme` semantic tokens and workspace order totals for conversion counts.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, Button, Card } from '../ui/primitives';
import { adminFetch as fetch } from '@/lib/admin/admin-fetch';
import { downloadCsv } from '@/lib/analytics/csv';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';

type Locale = 'bn' | 'en';

export interface AnalyticsOverviewDTO {
  success: boolean;
  generatedAt: string;
  rangeDays: number;
  views: number;
  uniqueVisitors: number;
  sessions: number;
  newVisitors: number;
  returningVisitors: number;
  liveNow: number;
  addToCarts: number;
  jsErrors: number;
  eventsStored: number;
  retentionDays: number;
  storage?: {
    eventsStored: number;
    maxEvents: number;
    estimatedBytes: number;
    warningAt: number;
  };
  series: Array<{ day: string; views: number; sessions: number; addToCarts: number }>;
  topProducts: Array<{ productId: string; views: number; dwellMs: number; dwellCount: number }>;
  topSources: Array<{ source: string; sessions: number }>;
  devices: Array<{ device: string; sessions: number }>;
  hourly: Array<{ hour: number; views: number }>;
  funnel: Array<{ step: string; count: number }>;
}

export interface AnalyticsProductLookup {
  productId?: string;
  nameBn?: string;
  nameEn?: string;
  variants?: Array<{ publicSku?: string }>;
}

export interface AnalyticsOrderLookup {
  status?: string;
  createdAt?: string;
}

export interface AnalyticsPanelProps {
  locale: Locale;
  isSuperAdmin: boolean;
  embedded?: boolean;
  products?: AnalyticsProductLookup[];
  orders?: AnalyticsOrderLookup[];
  rangeDays?: number;
  onRangeDaysChange?: (days: number) => void;
  externalData?: AnalyticsOverviewDTO | null;
  externalState?: 'loading' | 'ready' | 'error';
  onExternalReload?: () => Promise<void> | void;
}

const RANGE_OPTIONS = [
  { days: 1, bn: 'আজ', en: 'Today' },
  { days: 7, bn: '৭ দিন', en: '7 days' },
  { days: 30, bn: '৩০ দিন', en: '30 days' },
] as const;

const FUNNEL_LABELS: Record<string, { bn: string; en: string }> = {
  product_view: { bn: 'পণ্য দেখা (Product View)', en: 'Product View' },
  add_to_cart: { bn: 'কার্টে যোগ (Add to Cart)', en: 'Add to Cart' },
  checkout: { bn: 'চেকআউট শুরু (Checkout)', en: 'Checkout Started' },
  server_orders: { bn: 'বৈধ অর্ডার (সার্ভার সত্য)', en: 'Confirmed / Valid Orders (Server)' },
};

const T = {
  title: { bn: 'ভিজিটর ও পণ্য অ্যানালিটিক্স', en: 'Visitor & Product Analytics' },
  subtitle: {
    bn: 'প্রথম-পক্ষের কনসেন্ট-গেটেড ট্রাফিক, প্রোডাক্ট আগ্রহ ও ফানেল (অর্ডার সংখ্যা সার্ভার থেকে)',
    en: 'First-party consent-gated traffic, product interest & funnel (order counts from server truth)',
  },
  liveNow: { bn: 'এখন সক্রিয়', en: 'Live now' },
  views: { bn: 'পেজ ভিউ', en: 'Page views' },
  visitors: { bn: 'অনন্য ভিজিটর', en: 'Unique visitors' },
  sessions: { bn: 'সেশন', en: 'Sessions' },
  newVisitors: { bn: 'নতুন', en: 'New' },
  returning: { bn: 'পুরনো', en: 'Returning' },
  atc: { bn: 'কার্টে যোগ', en: 'Add to cart' },
  errors: { bn: 'জেএস/এপিআই ত্রুটি', en: 'JS / API errors' },
  eventsStored: { bn: 'সংরক্ষিত ইভেন্ট', en: 'Events stored' },
  retention: { bn: 'দিন রিটেনশন', en: 'd retention' },
  products: { bn: 'সর্বাধিক দেখা পণ্য', en: 'Top viewed products' },
  sources: { bn: 'ট্রাফিক সোর্স', en: 'Traffic sources' },
  devices: { bn: 'ডিভাইস বিভাজন', en: 'Devices' },
  funnel: { bn: 'কনভার্সন ফানেল', en: 'Conversion funnel' },
  hoursHeatmap: { bn: '২৪-ঘণ্টা ভিউ (ঢাকা সময়)', en: '24h activity heatmap (Dhaka)' },
  storage: { bn: 'ইভেন্ট স্টোরেজ হেলথ', en: 'Event storage health' },
  storageOk: { bn: 'স্বাভাবিক', en: 'Within budget' },
  storageWarn: { bn: 'সতর্কতা: ৭০%+', en: 'Warning: 70%+' },
  csv: { bn: 'CSV ডাউনলোড', en: 'Download CSV' },
  empty: {
    bn: 'এখনো কোনো ডেটা নেই (সম্মতি ছাড়া ট্র্যাকিং হয় না)।',
    en: 'No visitor events recorded in this range (tracking runs only after consent).',
  },
  failed: { bn: 'অ্যানালিটিক্স লোড করা যায়নি', en: 'Failed to load analytics' },
  retry: { bn: 'পুনরায় চেষ্টা', en: 'Retry' },
} as const;

function t(key: keyof typeof T, locale: Locale): string {
  return T[key][locale];
}

function Stat({
  label,
  value,
  tone = 'ink',
}: {
  label: string;
  value: string | number;
  tone?: 'ink' | 'danger' | 'success';
}) {
  const toneCls =
    tone === 'danger' ? 'text-danger' : tone === 'success' ? 'text-success' : 'text-ink';
  return (
    <Card surface="bg" padding="md" className="space-y-1">
      <p className="text-[11px] text-muted truncate">{label}</p>
      <p className={`text-xl font-bold font-mono tabular-nums ${toneCls}`}>{value}</p>
    </Card>
  );
}

export function AnalyticsPanel({
  locale,
  isSuperAdmin,
  embedded = false,
  products = [],
  orders = [],
  rangeDays: controlledRange,
  onRangeDaysChange,
  externalData,
  externalState,
  onExternalReload,
}: AnalyticsPanelProps) {
  const bn = locale === 'bn';
  const [internalRange, setInternalRange] = useState(7);
  const rangeDays = controlledRange ?? internalRange;
  const setRangeDays = onRangeDaysChange ?? setInternalRange;

  const [internalData, setInternalData] = useState<AnalyticsOverviewDTO | null>(null);
  const [internalState, setInternalState] = useState<'loading' | 'ready' | 'error'>('loading');

  const usesExternal = externalData !== undefined || externalState !== undefined;
  const data = usesExternal ? (externalData ?? null) : internalData;
  const state = usesExternal ? (externalState ?? 'loading') : internalState;

  const loadInternal = useCallback(async () => {
    setInternalState('loading');
    try {
      const res = await fetch(`/api/admin/analytics?days=${rangeDays}`, {
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) throw new Error('LOAD_FAILED');
      const body = (await res.json()) as AnalyticsOverviewDTO;
      setInternalData(body);
      setInternalState('ready');
    } catch {
      setInternalState('error');
    }
  }, [rangeDays]);

  useEffect(() => {
    if (!usesExternal && isSuperAdmin) {
      void loadInternal();
    }
  }, [usesExternal, isSuperAdmin, loadInternal]);

  const reload = useCallback(() => {
    if (usesExternal && onExternalReload) return onExternalReload();
    return loadInternal();
  }, [usesExternal, onExternalReload, loadInternal]);

  const productMap = useMemo(() => {
    const map = new Map<string, { name: string; sku: string }>();
    for (const p of products) {
      if (!p.productId) continue;
      map.set(p.productId, {
        name: (bn ? p.nameBn : p.nameEn) || p.nameBn || p.nameEn || p.productId,
        sku: p.variants?.[0]?.publicSku ?? '',
      });
    }
    return map;
  }, [products, bn]);

  const serverOrdersInRange = useMemo(() => {
    const cutoff = Date.now() - rangeDays * 24 * 3_600_000;
    return orders.filter((o) => {
      if (o.status === 'cancelled' || o.status === 'returned') return false;
      if (!o.createdAt) return false;
      const ms = Date.parse(o.createdAt);
      return Number.isFinite(ms) && ms >= cutoff;
    }).length;
  }, [orders, rangeDays]);

  const enrichedFunnel = useMemo(() => {
    const base = data?.funnel ?? [];
    if (orders.length === 0) return base;
    return [...base, { step: 'server_orders', count: serverOrdersInRange }];
  }, [data?.funnel, orders.length, serverOrdersInRange]);

  const funnelMax = useMemo(
    () => Math.max(1, ...enrichedFunnel.map((f) => f.count)),
    [enrichedFunnel],
  );

  if (!isSuperAdmin) {
    return (
      <Card surface="bg" padding="md">
        <p className="text-sm text-muted">{t('failed', locale)}</p>
      </Card>
    );
  }

  return (
    <div className={embedded ? 'space-y-5' : 'space-y-6'}>
      {/* Controls bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {!embedded ? (
          <div>
            <h2 className="text-lg font-bold text-ink">{t('title', locale)}</h2>
            <p className="text-xs text-muted">{t('subtitle', locale)}</p>
          </div>
        ) : (
          <p className="text-xs text-muted">{t('subtitle', locale)}</p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-[var(--radius-md)] border border-border bg-surface p-0.5">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.days}
                type="button"
                onClick={() => setRangeDays(opt.days)}
                aria-pressed={rangeDays === opt.days}
                className={`min-h-[36px] px-3 rounded-[var(--radius-sm)] text-xs font-medium transition-colors cursor-pointer ${
                  rangeDays === opt.days
                    ? 'bg-ink text-bg font-semibold'
                    : 'text-muted hover:text-ink'
                }`}
              >
                {opt[locale]}
              </button>
            ))}
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              data &&
              downloadCsv(`analytics-${rangeDays}d.csv`, [
                ['day', 'views', 'sessions', 'addToCarts'],
                ...data.series.map((s) => [s.day, s.views, s.sessions, s.addToCarts]),
              ])
            }
            disabled={!data}
          >
            {t('csv', locale)}
          </Button>
        </div>
      </div>

      {state === 'loading' && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => (
            <Card key={i} surface="bg" padding="md" className="h-20 animate-pulse" />
          ))}
        </div>
      )}

      {state === 'error' && (
        <Card surface="bg" padding="md" className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-danger font-medium">{t('failed', locale)}</p>
          <Button size="sm" variant="outline" onClick={() => void reload()}>
            {t('retry', locale)}
          </Button>
        </Card>
      )}

      {state === 'ready' && data && (
        <>
          {data.views === 0 && data.sessions === 0 ? (
            <Card surface="surface" padding="md">
              <p className="text-xs text-muted">{t('empty', locale)}</p>
            </Card>
          ) : null}

          {/* Overview stats — now includes explicit JS / API error telemetry */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Stat
              label={`${t('liveNow', locale)} · ${t('sessions', locale)}`}
              value={formatLocaleNumber(data.liveNow, locale)}
              tone="success"
            />
            <Stat label={t('views', locale)} value={formatLocaleNumber(data.views, locale)} />
            <Stat label={t('visitors', locale)} value={formatLocaleNumber(data.uniqueVisitors, locale)} />
            <Stat
              label={`${t('newVisitors', locale)} / ${t('returning', locale)}`}
              value={`${formatLocaleNumber(data.newVisitors, locale)} / ${formatLocaleNumber(data.returningVisitors, locale)}`}
            />
            <Stat label={t('atc', locale)} value={formatLocaleNumber(data.addToCarts, locale)} />
            <Stat
              label={t('errors', locale)}
              value={formatLocaleNumber(data.jsErrors, locale)}
              tone={data.jsErrors > 0 ? 'danger' : 'ink'}
            />
          </div>

          {/* Standalone storage health only when NOT embedded inside SyncHealthPanel */}
          {!embedded && data.storage && (
            <Card surface="bg" padding="md" className="space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-bold text-ink">{t('storage', locale)}</p>
                <Badge status={data.storage.eventsStored >= data.storage.warningAt ? 'warning' : 'success'}>
                  {data.storage.eventsStored >= data.storage.warningAt
                    ? t('storageWarn', locale)
                    : t('storageOk', locale)}
                </Badge>
              </div>
              <div className="h-2 rounded-full border border-border bg-surface overflow-hidden">
                <div
                  className={`h-full ${
                    data.storage.eventsStored >= data.storage.warningAt ? 'bg-warning' : 'bg-ink'
                  }`}
                  style={{
                    width: `${Math.min(100, Math.round((data.storage.eventsStored / Math.max(1, data.storage.maxEvents)) * 100))}%`,
                  }}
                />
              </div>
              <p className="text-xs font-mono text-muted tabular-nums">
                {data.storage.eventsStored} / {data.storage.maxEvents} ·{' '}
                {Math.round(data.storage.estimatedBytes / 1024)} KB
              </p>
            </Card>
          )}

          {/* Daily Trend + Conversion Funnel */}
          <div className="grid gap-3 lg:grid-cols-2">
            <Card surface="bg" padding="md" className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-bold text-ink">{bn ? 'দৈনিক ভিজিট ট্রেন্ড' : 'Daily traffic trend'}</p>
                <p className="text-[11px] font-mono text-muted tabular-nums">
                  {t('eventsStored', locale)}: {formatLocaleNumber(data.eventsStored, locale)} · {data.retentionDays}
                  {t('retention', locale)}
                </p>
              </div>
              {data.series.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted">{t('empty', locale)}</p>
              ) : (
                <div className="flex h-28 items-end gap-1 pt-2">
                  {data.series.map((s) => {
                    const max = Math.max(1, ...data.series.map((x) => x.views));
                    return (
                      <div
                        key={s.day}
                        className="flex-1 flex flex-col items-center gap-1 h-full justify-end"
                        title={`${s.day}: ${s.views} views, ${s.addToCarts} ATC`}
                      >
                        <div
                          className="w-full rounded-t-sm bg-ink/80"
                          style={{ height: `${Math.max(4, Math.round((s.views / max) * 100))}%` }}
                        />
                        <span className="text-[9px] font-mono text-muted truncate max-w-full">
                          {s.day.slice(5)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            <Card surface="bg" padding="md" className="space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-sm font-bold text-ink">{t('funnel', locale)}</p>
                <span className="text-[11px] font-mono text-muted">
                  {bn ? `সর্বশেষ ${rangeDays} দিন` : `Last ${rangeDays}d`}
                </span>
              </div>
              <div className="space-y-2.5">
                {enrichedFunnel.map((f) => {
                  const lbl = FUNNEL_LABELS[f.step]?.[locale] ?? f.step;
                  const pct = Math.round((f.count / funnelMax) * 100);
                  return (
                    <div key={f.step} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-ink font-medium">{lbl}</span>
                        <span className="font-mono font-semibold tabular-nums text-ink">
                          {formatLocaleNumber(f.count, locale)}
                        </span>
                      </div>
                      <div className="h-2 rounded-full border border-border bg-surface overflow-hidden">
                        <div
                          className={`h-full rounded-full ${f.step === 'server_orders' ? 'bg-success' : 'bg-ink'}`}
                          style={{ width: `${Math.max(f.count > 0 ? 3 : 0, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          </div>

          {/* Products / Sources / Devices / 24h Dhaka Heatmap */}
          <div className="grid gap-3 lg:grid-cols-2">
            <Card surface="bg" padding="md" className="space-y-2.5">
              <p className="text-sm font-bold text-ink">{t('products', locale)}</p>
              {data.topProducts.length === 0 ? (
                <p className="text-xs text-muted">{t('empty', locale)}</p>
              ) : (
                <ul className="divide-y divide-border text-xs">
                  {data.topProducts.slice(0, 8).map((p) => {
                    const meta = productMap.get(p.productId);
                    const avgDwellSec =
                      p.dwellCount > 0 ? Math.round(p.dwellMs / p.dwellCount / 1000) : 0;
                    return (
                      <li key={p.productId} className="py-1.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="block truncate font-medium text-ink">
                            {meta?.name ?? p.productId}
                          </span>
                          {meta?.sku && (
                            <span className="font-mono text-[10px] text-muted">{meta.sku}</span>
                          )}
                        </div>
                        <span className="shrink-0 font-mono tabular-nums text-muted">
                          {formatLocaleNumber(p.views, locale)} {bn ? 'ভিউ' : 'views'} · {avgDwellSec}s {bn ? 'গড়' : 'avg'}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>

            <Card surface="bg" padding="md" className="space-y-2.5">
              <p className="text-sm font-bold text-ink">{t('sources', locale)}</p>
              {data.topSources.length === 0 ? (
                <p className="text-xs text-muted">{t('empty', locale)}</p>
              ) : (
                <ul className="divide-y divide-border text-xs">
                  {data.topSources.slice(0, 8).map((s) => (
                    <li key={s.source} className="py-1.5 flex justify-between gap-2">
                      <span className="truncate font-medium text-ink">{s.source}</span>
                      <span className="font-mono tabular-nums text-muted">
                        {formatLocaleNumber(s.sessions, locale)} {bn ? 'সেশন' : 'sessions'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card surface="bg" padding="md" className="space-y-2.5">
              <p className="text-sm font-bold text-ink">{t('devices', locale)}</p>
              {data.devices.length === 0 ? (
                <p className="text-xs text-muted">{t('empty', locale)}</p>
              ) : (
                <ul className="divide-y divide-border text-xs">
                  {data.devices.map((d) => (
                    <li key={d.device} className="py-1.5 flex justify-between gap-2">
                      <span className="capitalize font-medium text-ink">{d.device}</span>
                      <span className="font-mono tabular-nums text-muted">
                        {formatLocaleNumber(d.sessions, locale)} {bn ? 'সেশন' : 'sessions'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card surface="bg" padding="md" className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-bold text-ink">{t('hoursHeatmap', locale)}</p>
                <span className="text-[10px] font-mono text-muted">UTC+6</span>
              </div>
              <div className="grid grid-cols-12 gap-1">
                {Array.from({ length: 24 }, (_, h) => {
                  const count = data.hourly.find((x) => x.hour === h)?.views ?? 0;
                  const max = Math.max(1, ...data.hourly.map((x) => x.views));
                  const opacity = count === 0 ? 0.08 : 0.25 + (count / max) * 0.75;
                  return (
                    <div
                      key={h}
                      title={`${String(h).padStart(2, '0')}:00 — ${count} views`}
                      className="aspect-square rounded-[var(--radius-sm)] border border-border/50 bg-ink"
                      style={{ opacity }}
                    />
                  );
                })}
              </div>
              <div className="flex justify-between text-[10px] font-mono text-muted">
                <span>00h</span>
                <span>06h</span>
                <span>12h</span>
                <span>18h</span>
                <span>23h</span>
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
