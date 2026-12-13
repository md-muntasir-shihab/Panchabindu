import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AdminCommandDashboard, type AdminCommandDashboardProps } from './admin-command-dashboard';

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
  vendorEscrow: { payoutRequests: [{ status: 'requested' }, { status: 'approved' }, { status: 'paid' }] },
  moneyMapPnl: { autoNetProfitPoisha: 115_000, isNetLoss: false },
};

function render(overrides: Partial<AdminCommandDashboardProps> = {}) {
  return renderToStaticMarkup(createElement(AdminCommandDashboard, {
    locale: 'en', snapshot, loadedAt: now, isSuperAdmin: true, canOpenFinance: true,
    stockAlertCount: 3, pendingReviewCount: 2, onRefresh: async () => undefined, onOpen: () => undefined,
    ...overrides,
  }));
}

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

test('the order pulse buckets dates in Dhaka, including the previous browser-local day', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const html = render();
  assert.match(html, />Today<\/span><span[^>]+>2<span class="sr-only"> orders/);
  assert.match(html, />21 Nov<\/span><span[^>]+>1<span class="sr-only"> order<\/span>/);
  assert.match(html, /Last 7 days · Dhaka time/);
  assert.equal(html.match(/aria-current="date"/g)?.length, 1);
});

test('follow-ups distinguish requested and approved payouts and omit cleared work', () => {
  const html = render();
  for (const label of ['Low or out of stock', 'Pending reviews', 'Unread customer inquiries', 'Unrecovered carts', 'Payouts awaiting approval', 'Approved payouts to settle']) {
    assert.ok(html.includes(label), `Missing follow-up: ${label}`);
  }
  assert.doesNotMatch(render({ stockAlertCount: 0, pendingReviewCount: 0 }), /Low or out of stock|Pending reviews/);
});

test('only the executive projection and eligible role can show net profit or loss', () => {
  const loss = { ...snapshot, moneyMapPnl: { autoNetProfitPoisha: -25_000, isNetLoss: true } };
  assert.match(render({ locale: 'bn', snapshot: loss }), /নিট লোকসান/);
  assert.doesNotMatch(render({ locale: 'bn', snapshot: loss }), /নিট লাভ/);
  assert.doesNotMatch(render({ snapshot: { ...snapshot, moneyMapPnl: null } }), /Net profit|Net loss/);
  const marketing = render({ isSuperAdmin: false });
  assert.match(marketing, /Expenses &amp; ROAS/);
  assert.doesNotMatch(marketing, /Net profit|Money Map|Payouts awaiting approval/);
  assert.doesNotMatch(render({ isSuperAdmin: false, canOpenFinance: false }), /Expenses &amp; ROAS|Net profit|Money Map|Payouts awaiting approval/);
});

test('absent and empty snapshots do not claim the same state', () => {
  const overrides = { stockAlertCount: undefined, pendingReviewCount: undefined, canOpenFinance: false };
  const absent = render({ ...overrides, snapshot: {} });
  assert.match(absent, /Order information is unavailable/);
  assert.doesNotMatch(absent, /New orders|Other work waiting/);
  const empty = render({ ...overrides, snapshot: { orders: [] } });
  assert.match(empty, /No visible orders need action/);
  assert.match(empty, /New orders/);
  assert.doesNotMatch(empty, /Other work waiting/);
});