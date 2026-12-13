import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AdminCommandDashboard, type AdminCommandDashboardProps } from './admin-command-dashboard';
import { DASHBOARD_HELP_CONTENT, type DashboardHelpKey } from './dashboard-help-content';
import { FunctionInfoBadge } from '@/components/ui/primitives';

const now = new Date('2026-11-21T19:00:00.000Z'); // November 22 in Dhaka.
const snapshot = {
  orders: [
    { createdAt: '2026-11-21T18:15:00Z', nextBestAction: 'CALL_TO_CONFIRM' },
    { createdAt: '2026-11-21T18:30:00Z', nextBestAction: 'VERIFY_BKASH_TRX' },
    { createdAt: '2026-11-21T17:45:00Z', nextBestAction: 'VERIFY_BKASH_TRX' },
    { createdAt: 'invalid', nextBestAction: 'COMPLETED' },
  ],
  inquiries: [{ status: 'unread' }, { status: 'replied' }],
  phase6Overview: { abandonedCarts: [{ isRecovered: true }, { isRecovered: false }] },
  phase7Overview: {
    consignmentLots: [{ status: 'pending_qc' }, { status: 'approved' }],
    priceProposals: [{ status: 'pending_review' }, { status: 'rejected' }],
  },
  pendingVendorRequests: [{ id: 'vr-1' }],
  pendingVendorKycDocs: [{ id: 'kyc-1' }, { id: 'kyc-2' }],
  vendorEscrow: { payoutRequests: [{ status: 'requested' }, { status: 'approved' }, { status: 'paid' }] },
  moneyMapPnl: { autoNetProfitPoisha: 115_000, isNetLoss: false },
};

function render(overrides: Partial<AdminCommandDashboardProps> = {}) {
  return renderToStaticMarkup(createElement(AdminCommandDashboard, {
    locale: 'en',
    snapshot,
    loadedAt: now,
    isSuperAdmin: true,
    canOpenFinance: true,
    roleLabel: 'Super Admin',
    brandName: 'Panchabindu',
    stockAlertCounts: { low: 2, out: 1 },
    pendingReviewCount: 2,
    onRefresh: async () => undefined,
    onOpen: () => undefined,
    ...overrides,
  }));
}

test('header renders brand, role, Dhaka time, snapshot status, and never fakes LIVE status', () => {
  const html = render();
  assert.match(html, /Panchabindu/);
  assert.match(html, /Super Admin/);
  assert.match(html, /Operations overview/);
  assert.match(html, /Snapshot ready/);
  assert.match(html, /Dhaka/);
  assert.doesNotMatch(html, /\bLIVE\b/);
  assert.doesNotMatch(html, /Quick summary|Executive KPI/i);
});

test('one queue per action, no duplicate payment or inline order/finance workspaces', () => {
  const html = render();
  assert.equal(html.match(/Payment verification/g)?.length, 1);
  assert.match(html, /Payment verification.*?tabular-nums[^>]*>2<\/span>/);
  assert.match(html, /Confirmation calls/);
  assert.ok(html.indexOf('Payment verification') < html.indexOf('Confirmation calls'));
  for (const removed of ['Manual Claims', 'Ready to pack', 'Order pipeline by status', 'Liquid cash', 'Top products', 'Expense breakdown', 'tel:']) {
    assert.ok(!html.includes(removed), removed);
  }
  assert.match(html, /Net profit.*?1,150/);
  assert.equal(html.match(/Net profit/g)?.length, 1);
});

test('the order pulse buckets dates in Dhaka, clarifies orders created not revenue, and marks today', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const html = render();
  assert.match(html, /Orders created \(not revenue\)/);
  assert.match(html, />Today<\/span><span[^>]+>2<span class="sr-only"> orders/);
  assert.match(html, />21 Nov<\/span><span[^>]+>1<span class="sr-only"> order<\/span>/);
  assert.match(html, /Last 7 days · Dhaka time/);
  assert.equal(html.match(/aria-current="date"/g)?.length, 1);
});

test('follow-ups group Customer, Product (split low vs out), and all 6 Vendor items while omitting zero-count rows', () => {
  const html = render();
  for (const heading of ['Customer operations', 'Product operations', 'Vendor operations']) {
    assert.ok(html.includes(heading), `Missing group: ${heading}`);
  }
  for (const label of [
    'Unread customer inquiries',
    'Unrecovered abandoned carts',
    'Out of stock',
    'Low stock',
    'Pending product reviews',
    'Vendor onboarding requests',
    'Pending KYC verification',
    'Consignment QC',
    'Vendor price proposals awaiting review',
    'Payouts awaiting approval',
    'Approved payouts awaiting settlement',
  ]) {
    assert.ok(html.includes(label), `Missing follow-up: ${label}`);
  }

  // Legacy single-count fallback when stockAlertCounts is not provided
  const legacyHtml = render({ stockAlertCounts: undefined, stockAlertCount: 3 });
  assert.ok(legacyHtml.includes('Low or out of stock'));

  // Zero counts hide individual rows and empty groups
  const clearedHtml = render({
    stockAlertCounts: { low: 0, out: 0 },
    stockAlertCount: 0,
    pendingReviewCount: 0,
    snapshot: {
      ...snapshot,
      inquiries: [],
      phase6Overview: { abandonedCarts: [] },
      phase7Overview: { consignmentLots: [], priceProposals: [] },
      pendingVendorRequests: [],
      pendingVendorKycDocs: [],
      vendorEscrow: { payoutRequests: [] },
    },
  });
  assert.doesNotMatch(
    clearedHtml,
    /Customer operations|Product operations|Vendor operations|Pending activities &amp; follow-ups/
  );
});

test('only the executive projection and eligible role can show net profit or loss or vendor operations', () => {
  const loss = { ...snapshot, moneyMapPnl: { autoNetProfitPoisha: -25_000, isNetLoss: true } };
  const lossBnHtml = render({ locale: 'bn', snapshot: loss });
  assert.match(lossBnHtml, /<span>নিট লোকসান /);
  assert.doesNotMatch(lossBnHtml, /<span>নিট লাভ /);
  assert.doesNotMatch(render({ snapshot: { ...snapshot, moneyMapPnl: null } }), /Net profit|Net loss/);
  const marketing = render({ isSuperAdmin: false });
  assert.match(marketing, /Expenses &amp; ROAS/);
  assert.doesNotMatch(marketing, /Net profit|Money Map|Vendor operations|Payouts awaiting approval/);
  assert.doesNotMatch(
    render({ isSuperAdmin: false, canOpenFinance: false }),
    /Expenses &amp; ROAS|Net profit|Money Map|Vendor operations|Payouts awaiting approval/
  );
});

test('absent and empty snapshots show distinct messages and 7-day zero-activity notice', () => {
  const overrides = {
    stockAlertCounts: undefined,
    stockAlertCount: undefined,
    pendingReviewCount: undefined,
    canOpenFinance: false,
  };
  const absent = render({ ...overrides, snapshot: {} });
  assert.match(absent, /Order information is unavailable/);
  assert.doesNotMatch(absent, /New orders|Pending activities &amp; follow-ups/);
  const empty = render({ ...overrides, snapshot: { orders: [] } });
  assert.match(empty, /No visible orders need action/);
  assert.match(empty, /New orders/);
  assert.match(empty, /No new orders created in the last 7 Dhaka calendar days/);
  assert.doesNotMatch(empty, /Pending activities &amp; follow-ups/);
});

test('contextual ! help buttons exist for sections and rows without nested buttons', () => {
  const html = render();
  assert.match(html, /aria-label="Details about Operations Overview"/);
  assert.match(html, /aria-label="Details about Priority Operations Center"/);
  assert.match(html, /aria-label="Details about Payment Verification"/);
  assert.match(html, /aria-label="Details about New Orders — Last 7 Days \(Dhaka Time\)"/);
  assert.match(html, /aria-label="Details about Pending Activities &amp; Follow-ups"/);
  assert.match(html, /aria-label="Details about Financial Overview &amp; Business Insights"/);
  assert.match(html, /aria-label="Details about Net Profit \/ Net Loss"/);
  assert.doesNotMatch(html, /<button\b[^>]*>(?:(?!<\/button>).)*<button\b/s);
});

test('DASHBOARD_HELP_CONTENT covers every key cleanly in bn/en without false accuracy claims', () => {
  const keys = Object.keys(DASHBOARD_HELP_CONTENT) as DashboardHelpKey[];
  assert.equal(keys.length, 32);
  for (const key of keys) {
    const entry = DASHBOARD_HELP_CONTENT[key];
    assert.ok(entry.titleBn.trim().length > 0, `${key}: missing titleBn`);
    assert.ok(entry.titleEn.trim().length > 0, `${key}: missing titleEn`);
    assert.ok(entry.explanationBn.trim().length > 0, `${key}: missing explanationBn`);
    assert.ok(entry.explanationEn.trim().length > 0, `${key}: missing explanationEn`);
    assert.ok(entry.purposeBn.trim().length > 0, `${key}: missing purposeBn`);
    assert.ok(entry.purposeEn.trim().length > 0, `${key}: missing purposeEn`);
    assert.ok(entry.workflowBn.length > 0, `${key}: missing workflowBn`);
    assert.ok(entry.workflowEn.length > 0, `${key}: missing workflowEn`);
    assert.ok(entry.dataSourceBn.trim().length > 0, `${key}: missing dataSourceBn`);
    assert.ok(entry.dataSourceEn.trim().length > 0, `${key}: missing dataSourceEn`);
    assert.ok(entry.permissionsBn.trim().length > 0, `${key}: missing permissionsBn`);
    assert.ok(entry.permissionsEn.trim().length > 0, `${key}: missing permissionsEn`);
    assert.ok(entry.impactBn.trim().length > 0, `${key}: missing impactBn`);
    assert.ok(entry.impactEn.trim().length > 0, `${key}: missing impactEn`);
    const combinedEn = JSON.stringify(entry);
    assert.doesNotMatch(combinedEn, /LIVE\s*(DB|database|status)|100%\s*accura/i, `${key}: forbidden accuracy claim`);
  }
  assert.doesNotMatch(render({ stockAlertCount: 0, pendingReviewCount: 0 }), /Low or out of stock|Pending reviews/);
});

test('FunctionInfoBadge respects dashboard locale on trigger label', () => {
  const enHtml = renderToStaticMarkup(
    createElement(FunctionInfoBadge, {
      locale: 'en',
      titleBn: 'পরীক্ষা',
      titleEn: 'Audit Probe',
      explanationBn: 'বিবরণ',
      explanationEn: 'Probe explanation',
    })
  );
  assert.match(enHtml, /Details about Audit Probe/);
  const bnHtml = renderToStaticMarkup(
    createElement(FunctionInfoBadge, {
      locale: 'bn',
      titleBn: 'পরীক্ষা',
      titleEn: 'Audit Probe',
      explanationBn: 'বিবরণ',
      explanationEn: 'Probe explanation',
    })
  );
  assert.match(bnHtml, /পরীক্ষা সম্পর্কে বিস্তারিত পপ-আপ গাইড/);
});