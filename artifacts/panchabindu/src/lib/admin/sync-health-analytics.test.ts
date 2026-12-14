import assert from 'node:assert/strict';
import test from 'node:test';
import * as React from 'react';
import { renderToString } from 'react-dom/server';
import { AnalyticsPanel, type AnalyticsOverviewDTO } from '../../components/admin/analytics-panel';
import { SyncHealthPanel } from '../../components/admin/sync-health-panel';
import { VisitorVisibilityPanel } from '../../components/admin/visitor-visibility-panel';
import {
  buildAnalyticsConversionMetrics,
  buildHourlyActivityMetrics,
  computeHealthReadinessPercent,
  computeStorageBudget,
  filterHealthChecks,
  type SyncHealthCheckItem,
} from './sync-health-analytics';

test('computeHealthReadinessPercent resolves overall readiness and status cleanly', () => {
  const op = computeHealthReadinessPercent({
    healthy: 8,
    warning: 0,
    degraded: 0,
    notConfigured: 0,
  });
  assert.equal(op.readinessPercent, 100);
  assert.equal(op.overallState, 'operational');
  assert.equal(op.attentionCount, 0);
  const configOnly = computeHealthReadinessPercent({ healthy: 0, unverified: 3, warning: 0, degraded: 0, notConfigured: 0 });
  assert.deepEqual(configOnly, { readinessPercent: 0, attentionCount: 3, totalChecks: 3, overallState: 'warning' });

  const degraded = computeHealthReadinessPercent({
    healthy: 6,
    warning: 1,
    degraded: 1,
    notConfigured: 2,
  });
  assert.equal(degraded.readinessPercent, 60);
  assert.equal(degraded.overallState, 'degraded');
  assert.equal(degraded.attentionCount, 4);
});

test('computeStorageBudget flags warning threshold accurately', () => {
  const normal = computeStorageBudget({
    eventsStored: 3_000,
    maxEvents: 10_000,
    estimatedBytes: 204_800,
    warningAt: 7_000,
  });
  assert.equal(normal.usagePercent, 30);
  assert.equal(normal.remainingEvents, 7_000);
  assert.equal(normal.estimatedKb, 200);
  assert.equal(normal.isNearCap, false);

  const warn = computeStorageBudget({
    eventsStored: 7_500,
    maxEvents: 10_000,
    estimatedBytes: 512_000,
    warningAt: 7_000,
  });
  assert.equal(warn.usagePercent, 75);
  assert.equal(warn.isNearCap, true);
});

test('filterHealthChecks supports category, status, and search filters', () => {
  const checks: SyncHealthCheckItem[] = [
    {
      key: 'supabase_db',
      labelBn: 'সুপাবেস ডাটাবেজ',
      labelEn: 'Supabase Database',
      category: 'infrastructure',
      status: 'healthy',
      detailBn: 'সংযুক্ত',
      detailEn: 'Connected',
    },
    {
      key: 'google_sheets_sync',
      labelBn: 'গুগল শিট মিরর',
      labelEn: 'Google Sheets Mirror',
      category: 'integrations',
      status: 'warning',
      detailBn: 'ওয়েবহুক বাকি',
      detailEn: 'Webhook pending',
    },
  ];

  assert.equal(
    filterHealthChecks(checks, { category: 'all', status: 'attention', query: '' }).length,
    1,
  );
  assert.equal(
    filterHealthChecks(checks, { category: 'infrastructure', status: 'all', query: 'supabase' })
      .length,
    1,
  );
  assert.equal(
    filterHealthChecks(checks, { category: 'automation', status: 'all', query: '' }).length,
    0,
  );
});

test('buildAnalyticsConversionMetrics computes view-to-cart, cart-to-order, and funnel step rates', () => {
  const summary = buildAnalyticsConversionMetrics({
    views: 500,
    uniqueVisitors: 200,
    newVisitors: 150,
    returningVisitors: 50,
    addToCarts: 50,
    serverOrdersCount: 10,
    funnel: [
      { step: 'product_view', count: 500 },
      { step: 'add_to_cart', count: 50 },
      { step: 'checkout', count: 20 },
      { step: 'server_orders', count: 10 },
    ],
  });

  assert.equal(summary.viewToCartPercent, 10);
  assert.equal(summary.cartToOrderPercent, 20);
  assert.equal(summary.visitorToOrderPercent, 5);
  assert.equal(summary.returningSharePercent, 25);
  assert.equal(summary.funnelWithRates[1].stepConversionPercent, 10);
  assert.equal(summary.funnelWithRates[2].stepConversionPercent, 40);
  assert.equal(summary.funnelWithRates[3].stepConversionPercent, 50);
});

test('buildHourlyActivityMetrics identifies peak hour and builds 24 bins', () => {
  const metrics = buildHourlyActivityMetrics([
    { hour: 9, views: 25 },
    { hour: 21, views: 120 },
  ]);
  assert.equal(metrics.points.length, 24);
  assert.equal(metrics.peakHour, 21);
  assert.equal(metrics.peakViews, 120);
  assert.equal(metrics.totalHourlyViews, 145);
});

test('AnalyticsPanel and SyncHealthPanel render cleanly via SSR', () => {
  const sampleAnalytics: AnalyticsOverviewDTO = {
    success: true,
    generatedAt: '2026-12-05T12:00:00.000Z',
    rangeDays: 7,
    views: 1240,
    uniqueVisitors: 640,
    sessions: 780,
    newVisitors: 500,
    returningVisitors: 140,
    liveNow: 12,
    addToCarts: 95,
    jsErrors: 0,
    eventsStored: 2400,
    retentionDays: 90,
    storage: {
      eventsStored: 2400,
      maxEvents: 10000,
      estimatedBytes: 409600,
      warningAt: 7000,
    },
    series: [
      { day: '2026-12-01', views: 180, sessions: 110, addToCarts: 14 },
      { day: '2026-12-02', views: 220, sessions: 140, addToCarts: 18 },
    ],
    topProducts: [{ productId: 'prod-1', views: 150, dwellMs: 450000, dwellCount: 30 }],
    topSources: [{ source: 'facebook', sessions: 300 }],
    devices: [{ device: 'mobile', sessions: 600 }],
    hourly: [{ hour: 21, views: 95 }],
    funnel: [
      { step: 'product_view', count: 600 },
      { step: 'add_to_cart', count: 95 },
      { step: 'checkout', count: 40 },
    ],
  };

  const analyticsHtml = renderToString(
    React.createElement(AnalyticsPanel, {
      locale: 'en',
      isSuperAdmin: true,
      externalData: sampleAnalytics,
      externalState: 'ready',
    }),
  );
  assert.ok(analyticsHtml.includes('Visitor &amp; Product Analytics'));
  assert.ok(analyticsHtml.includes('System &amp; Security · Visitor Insights'));
  assert.ok(analyticsHtml.includes('Consent-based · First-party'));
  assert.ok(analyticsHtml.includes('Daily Traffic &amp; Add-to-Cart Trend'));
  assert.ok(analyticsHtml.includes('Conversion funnel'));
  // Single-screen contract: the live-visitor board is a section of THIS panel, not a sibling tab.
  assert.ok(analyticsHtml.includes('Who is here — in detail'));
  assert.ok(analyticsHtml.includes('বিস্তারিত') === false);

  const restrictedHtml = renderToString(
    React.createElement(AnalyticsPanel, {
      locale: 'en',
      isSuperAdmin: false,
    }),
  );
  assert.ok(restrictedHtml.includes('Failed to load analytics'));

  const syncHtml = renderToString(
    React.createElement(SyncHealthPanel, {
      locale: 'en',
      isSuperAdmin: true,
      sheetsSyncHistory: [],
      products: [],
      orders: [],
      onRefreshWorkspace: async () => {},
    }),
  );
  assert.ok(syncHtml.includes('Sync &amp; Connectivity Health'));
  assert.ok(syncHtml.includes('Connectivity &amp; Configuration'));
  assert.ok(syncHtml.includes('Google Sheets Mirror'));
  assert.ok(!syncHtml.includes('Visitor &amp; Product Analytics'));
  assert.ok(!syncHtml.includes('Visitor Analytics'));
});


test('VisitorVisibilityPanel renders for a super admin and stays closed otherwise', () => {
  const restricted = renderToString(
    React.createElement(VisitorVisibilityPanel, { locale: 'en', isSuperAdmin: false }),
  );
  // A non-super-admin sees no visitor data at all.
  assert.ok(!restricted.includes('Live now'));
  assert.ok(restricted.includes('Could not load'));

  const loading = renderToString(
    React.createElement(VisitorVisibilityPanel, {
      locale: 'bn',
      isSuperAdmin: true,
      products: [{ productId: 'prod-1', nameBn: 'শার্ট', nameEn: 'Shirt' }],
    }),
  );
  // Loading skeleton renders the header + controls without throwing.
  assert.ok(loading.includes('লাইভ ভিজিটর ভিজিবিলিটি'));
});
