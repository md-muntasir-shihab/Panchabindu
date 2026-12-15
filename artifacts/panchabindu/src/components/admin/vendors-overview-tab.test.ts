import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

(globalThis as unknown as { React: typeof React }).React = React;

/**
 * Report-driven regressions for the vendors "সার্বিক হিসাব" tab.
 *
 *  - The stock-valuation KPI must not print ৳0 when purchase cost is redacted for the
 *    signed-in role (only super admins receive `supplierCostPoisha` in Product 360).
 *  - When `/api/admin/vendors` totals are unavailable the tab recomputes from the
 *    workspace snapshot, which uses different definitions — that has to be said out loud.
 *  - The "Total Vendor Earned" caption says the same thing in both locales (net sales).
 */

const balance = {
  vendorId: 'v1',
  pendingPoisha: 312_000,
  lockedPoisha: 2_420_000,
  availablePoisha: 0,
  withdrawablePoisha: 0,
  payoutHoldPoisha: 400_000,
  clawbackDebtPoisha: 0,
  totalWithdrawnPoisha: 0,
  clawbackRecoveredPoisha: 0,
};

const vendorSummary = {
  profile: {
    vendorId: 'v1',
    vendorCode: 'VND-001',
    businessNameBn: 'রংপুর উদ্ভাস',
    businessNameEn: 'Rangpur Unnvas',
    ownerNameBn: 'মালিক',
    contactPhone: '01700000000',
    status: 'active',
    escrowHoldDaysOverride: null,
    payoutMethodBn: 'বিকাশ',
    payoutAccountNo: '01700000000',
    createdAt: '2026-12-01T00:00:00.000Z',
  },
  balance,
  scorecard: null,
  productsCount: 3,
  totalUnits: 24,
  paidPoisha: 0,
  totalOwedPoisha: 3_132_000,
  totalEarnedPoisha: 3_132_000,
  unresolvedSupplyQty: 0,
  pendingSupplyValuePoisha: 0,
};

const totals = {
  totalVendors: 5,
  activeVendors: 4,
  pendingOnboardingVendors: 1,
  suspendedVendors: 0,
  pendingPoisha: 312_000,
  lockedPoisha: 2_420_000,
  availablePoisha: 0,
  payoutHoldPoisha: 400_000,
  clawbackDebtPoisha: 0,
  withdrawablePoisha: 0,
  totalEarnedPoisha: 3_122_000,
  totalPaidPoisha: 0,
  totalOwedPoisha: 3_122_000,
  outstandingPayoutRequestsPoisha: 400_000,
  totalCommissionPoisha: 887_000,
  totalNetSalesPoisha: 5_987_000,
  totalReturnDebitPoisha: 0,
  totalReturnCount: 0,
  totalConsignmentLots: 0,
  pendingStockLots: 0,
  pendingStockUnits: 0,
  pendingStockValuePoisha: 0,
  totalActiveProducts: 6,
  totalStoreStockUnits: 113,
  totalStoreStockCostPoisha: 10_924_000,
  payoutChannelBreakdown: [],
};

const productWithoutCost = {
  variantId: 'p1-v1',
  productId: 'p1',
  vendorId: 'v1',
  productNameBn: 'পণ্য',
  publicSku: 'BG-1',
  stockAvailable: 24,
};

async function renderTab(
  props: Record<string, unknown>,
  locale: 'bn' | 'en' = 'bn'
): Promise<string> {
  const { VendorsOverviewTab } = await import('@/components/admin/vendors-overview-tab');
  return renderToStaticMarkup(
    React.createElement(VendorsOverviewTab as never, {
      locale,
      overviewTotals: null,
      vendors: [vendorSummary],
      payoutRequests: [],
      ledgerEntries: [],
      product360: [productWithoutCost],
      lots: [],
      ...props,
    } as never)
  );
}

test('a role without purchase-cost data sees an unknown stock value, not ৳0', async () => {
  const html = await renderTab({});
  assert.match(html, /ক্রয়মূল্য আপনার রোলে দেখা যায় না/);
  assert.match(html, /সার্ভার সারাংশ পাওয়া যায়নি/);
  // The valuation slot itself must be an em dash, not a money figure.
  assert.match(html, /tabular-nums text-ink">—<\/p>/);
});

test('server totals suppress the estimate notice and print the real valuation', async () => {
  const html = await renderTab({ overviewTotals: totals });
  assert.match(html, /৳ ১,০৯,২৪০/);
  assert.doesNotMatch(html, /সার্ভার সারাংশ পাওয়া যায়নি/);
  assert.doesNotMatch(html, /ক্রয়মূল্য আপনার রোলে দেখা যায় না/);
});

test('the escrow bar stays inside its track even with a tiny bucket', async () => {
  const html = await renderTab({
    overviewTotals: {
      ...totals,
      pendingPoisha: 3_120_000,
      lockedPoisha: 32_000_000,
      withdrawablePoisha: 0,
      payoutHoldPoisha: 100_000, // 0.28% — used to be floored to 2% and overflow the row
    },
  });
  const widths = [...html.matchAll(/style="width:([0-9.]+)%"/g)].map((m) => Number(m[1]));
  assert.equal(widths.length, 3, 'a zero bucket draws no segment');
  assert.ok(
    widths.every((w) => w > 0 && w <= 100),
    `every segment fits the track: ${widths.join(', ')}`
  );
  const sum = widths.reduce((a, w) => a + w, 0);
  assert.ok(Math.abs(sum - 100) < 0.01, `segments fill the track exactly: ${sum}`);
});

test('the earned-card caption says net sales in both locales', async () => {
  const bn = await renderTab({ overviewTotals: totals }, 'bn');
  const en = await renderTab({ overviewTotals: totals }, 'en');
  // BN renders the net-sales figure under the earned KPI; EN must name the same metric.
  assert.match(bn, /৳ ৫৯,৮৭০/);
  assert.match(en, /Net Sales:/);
  assert.doesNotMatch(en, /Gross Sales:/);
});


test('clawback and unmatched holds explain the server liability without applying another debit', async () => {
  const html = await renderTab({overviewTotals: {...totals, clawbackDebtPoisha: 1200, orphanedHoldPoisha: 800, totalOwedPoisha: 32500}}, 'en');
  assert.match(html, /Net after clawback: ৳ 325/);
  assert.match(html, /Unmatched holds[^<]+৳ 8/);
});
