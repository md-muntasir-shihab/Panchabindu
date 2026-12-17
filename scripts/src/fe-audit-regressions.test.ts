import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { isSafeProofHref } from '../../artifacts/panchabindu/src/lib/security/safe-url';
import {
  poishaToExactTakaString,
  tryParseNonNegativeTakaToPoisha,
} from '../../artifacts/panchabindu/src/lib/admin/money-input';
import { buildCashflowPipeline } from '../../artifacts/panchabindu/src/lib/admin/finance-analytics';
import { parseRateTakaToPoisha } from '../../artifacts/panchabindu/src/components/admin/courier-receivables';
import { calculateCartFreeDeliveryProgress, useCartStoreBase } from '../../artifacts/panchabindu/src/store/use-cart-store';
import { parseTaka as parseVendorTaka } from '../../artifacts/panchabindu/src/components/vendor/vendor-tabs';

import { queryStorefrontCatalog } from '../../artifacts/panchabindu/src/lib/storefront/phase6-catalog-facets';
import type { StorefrontProductDTO } from '../../artifacts/panchabindu/src/types/domain';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('storefront cart uses current stock and price on duplicate adds, rejects invalid units and caps quantities', () => {
  const cart = useCartStoreBase.getState();
  const item = {
    productId: 'shirt', variantId: 'shirt-m', slug: 'shirt', publicSku: 'SHIRT-M',
    nameEn: 'Shirt', nameBn: 'শার্ট', variantTitleBn: 'এম', variantTitleEn: 'M',
    unitSalePricePoisha: 66000, compareAtPricePoisha: null, imageUrl: null,
    maxStockAvailable: 150, weightGrams: 325, isFreeDeliveryProduct: false,
  };
  try {
    cart.addItem({ ...item, maxStockAvailable: 0 });
    for (const qty of [0, -1, 1.5, NaN, Infinity]) cart.addItem(item, qty);
    assert.equal(cart.getTotalCount(), 0);
    cart.addItem(item, 105);
    assert.equal(cart.getTotalCount(), 100);
    cart.updateQuantity(item.variantId, 120);
    assert.equal(cart.getTotalCount(), 100);
    cart.addItem({ ...item, maxStockAvailable: 2, unitSalePricePoisha: 67250 });
    cart.updateQuantity(item.variantId, 3);
    cart.updateQuantity(item.variantId, NaN);
    assert.equal(cart.getTotalCount(), 2);
    assert.equal(cart.getSubtotalPoisha(), 134500);
    assert.equal(useCartStoreBase.getState().items.length, 1);
  } finally {
    cart.clearCart();
    cart.setDrawerOpen(false);
  }
});

test('REG-064: ForgotPasswordForm is never nested inside a login <form>', () => {
  for (const rel of [
    'artifacts/panchabindu/src/components/storefront/account-client.tsx',
    'artifacts/panchabindu/src/components/vendor/vendor-client.tsx',
    'artifacts/panchabindu/src/components/admin/admin-erp-client.tsx',
  ]) {
    const src = readSrc(rel);
    const idx = src.indexOf('<ForgotPasswordForm');
    assert.ok(idx > 0, `${rel} should render <ForgotPasswordForm>`);
    // Count unclosed <form> tags before <ForgotPasswordForm
    const prefix = src.slice(0, idx);
    const openForms = (prefix.match(/<form[\s>]/g) || []).length;
    const closeForms = (prefix.match(/<\/form>/g) || []).length;
    assert.equal(
      openForms,
      closeForms,
      `${rel} must close all preceding <form> tags before rendering <ForgotPasswordForm> (open=${openForms}, close=${closeForms})`,
    );
  }
});

test('REG-065: isSafeProofHref blocks javascript:/data:/protocol-relative URLs and admin panels gate proof links', () => {
  assert.equal(isSafeProofHref('https://cdn.panchabindu.bd/proof.png'), true);
  assert.equal(isSafeProofHref('http://127.0.0.1:3000/api/media/proof.png'), true);
  assert.equal(isSafeProofHref('/api/media/proof.png'), true);
  assert.equal(isSafeProofHref('javascript:alert(1)'), false);
  assert.equal(isSafeProofHref('JAVASCRIPT:alert(1)'), false);
  assert.equal(isSafeProofHref('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeProofHref('vbscript:msgbox(1)'), false);
  assert.equal(isSafeProofHref('//evil.example/phish'), false);
  assert.equal(isSafeProofHref(''), false);
  assert.equal(isSafeProofHref(null), false);

  for (const rel of [
    'artifacts/panchabindu/src/components/admin/vendor-payouts-ledger-panel.tsx',
    'artifacts/panchabindu/src/components/admin/vendors-hub-panel.tsx',
    'artifacts/panchabindu/src/components/admin/vendors-unified-panel.tsx',
    'artifacts/panchabindu/src/components/admin/courier-receivables-panel.tsx',
  ]) {
    const src = readSrc(rel);
    assert.match(src, /isSafeProofHref\(/, `${rel} must gate proof URLs with isSafeProofHref`);
    assert.doesNotMatch(
      src,
      /href=\{(?:row|p|r)\.proofUrl\}[\s\S]{0,80}rel="noreferrer"/,
      `${rel} must use rel="noopener noreferrer" on proof links`,
    );
  }
});

test('REG-066: VendorClient clears all vendor-scoped state and CSRF on logout and 401/403', () => {
  const src = readSrc('artifacts/panchabindu/src/components/vendor/vendor-client.tsx');
  assert.match(src, /const clearSessionState = useCallback/);
  assert.match(src, /response\.status === 401 \|\| response\.status === 403\) \{\s*clearSessionState\(\);/);
  assert.match(src, /setPayoutAmount\(''\)/);
  assert.match(src, /setPayoutOpen\(false\)/);
  assert.match(src, /setTab\('overview'\)/);
  assert.match(src, /setUsername\(''\)/);
  assert.match(src, /setAuthMeta\(\{/);
});

test('REG-067: Customer logout clears localStorage bg_recent_orders, bg_saved_addresses, and prof* React state', () => {
  const accountSrc = readSrc('artifacts/panchabindu/src/components/storefront/account-client.tsx');
  const shellSrc = readSrc('artifacts/panchabindu/src/components/storefront/storefront-shell.tsx');
  assert.match(accountSrc, /removeItem\('bg_recent_orders'\)/);
  assert.match(accountSrc, /removeItem\('bg_saved_addresses'\)/);
  assert.match(accountSrc, /setProfStreet\(''\)/);
  assert.match(accountSrc, /setProfLandmark\(''\)/);
  assert.match(shellSrc, /removeItem\('bg_recent_orders'\)/);
  assert.match(shellSrc, /removeItem\('bg_saved_addresses'\)/);
});

test('REG-068 & REG-070: Exact integer-poisha formatting and Bangla-digit parsing with zero float math', () => {
  assert.equal(poishaToExactTakaString(1550), '15.50');
  assert.equal(poishaToExactTakaString(6525), '65.25');
  assert.equal(poishaToExactTakaString(12000), '120');
  assert.equal(poishaToExactTakaString(0), '0');

  assert.equal(tryParseNonNegativeTakaToPoisha('15.50'), 1550);
  assert.equal(tryParseNonNegativeTakaToPoisha('65.25'), 6525);
  assert.equal(tryParseNonNegativeTakaToPoisha('19.99'), 1999);
  assert.equal(tryParseNonNegativeTakaToPoisha('১২০'), 12000);
  assert.equal(tryParseNonNegativeTakaToPoisha('১২৫০.৫০'), 125050);
  assert.equal(tryParseNonNegativeTakaToPoisha('1,500'), 150000);
  assert.equal(tryParseNonNegativeTakaToPoisha('120abc'), null);
  assert.equal(tryParseNonNegativeTakaToPoisha('-10'), null);

  // Round-trip fractional poisha without whole-taka truncation
  for (const poisha of [0, 50, 1550, 6525, 1999, 125050]) {
    assert.equal(tryParseNonNegativeTakaToPoisha(poishaToExactTakaString(poisha)), poisha);
  }

  const checkoutSrc = readSrc('artifacts/panchabindu/src/components/storefront/checkout-client.tsx');
  assert.doesNotMatch(checkoutSrc, /Number\.parseFloat\(manualAmountTaka\)/);
  assert.match(checkoutSrc, /tryParseNonNegativeTakaToPoisha\(manualAmountTaka\)/);
});

test('REG-069: SuperAdminControlCenterPanel handles decimal freeDeliveryTaka safely and catches network errors', () => {
  const src = readSrc('artifacts/panchabindu/src/components/admin/phase4c-panels.tsx');
  assert.doesNotMatch(src, /takaToPoisha\(\s*Number\(freeDeliveryTaka\)/);
  assert.match(src, /tryParseNonNegativeTakaToPoisha\(freeDeliveryTaka\)/);
  const catchCount = (src.match(/\} catch \{/g) || []).length;
  assert.ok(catchCount >= 6, `Expected at least 6 catch blocks in phase4c-panels.tsx, found ${catchCount}`);
});

test('REG-071: Checkout Order Summary uses unified displayedAdvancePoisha matching Step 3', () => {
  const src = readSrc('artifacts/panchabindu/src/components/storefront/checkout-client.tsx');
  assert.match(src, /const displayedAdvancePoisha = isManualPayment/);
  assert.match(src, /formatPoishaToBdt\(displayedAdvancePoisha, locale\)/);
  assert.match(src, /Math\.max\(0, totalPayablePoisha - displayedAdvancePoisha\)/);
});

test('REG-072: Vendor OrdersTab calls all hooks before early canViewOrders return', () => {
  const src = readSrc('artifacts/panchabindu/src/components/vendor/vendor-tabs.tsx');
  const start = src.indexOf('export function OrdersTab');
  assert.ok(start > 0);
  const body = src.slice(start, start + 2500);
  const guardIdx = body.indexOf('if (!vis.canViewOrders)');
  const memo1Idx = body.indexOf('const returnByOrderNo = useMemo');
  const memo2Idx = body.indexOf('const visibleOrders = useMemo');
  assert.ok(memo1Idx > 0 && memo2Idx > 0 && guardIdx > 0);
  assert.ok(memo1Idx < guardIdx && memo2Idx < guardIdx, 'Both useMemo calls must precede early return');
});

test('REG-017: CourierReceivablesPanel does not mislabel manual receipts as verified with proof', () => {
  const src = readSrc('artifacts/panchabindu/src/components/admin/courier-receivables-panel.tsx');
  assert.doesNotMatch(src, /Verified receipts with proof/);
  assert.match(src, /Recorded courier receipts \(bank\/MFS verification separate\)/);
});

test('REG-073: buildCashflowPipeline keeps totalEscrowOwedPoisha invariant when available moves to payoutHold', () => {
  const baseMap = {
    courierInTransitCodPoisha: 0,
    courierDeliveredUnsettledCodPoisha: 0,
    vendorPendingPoisha: 50_000,
    vendorLockedPoisha: 100_000,
    vendorAvailablePoisha: 200_000,
    vendorPayoutHoldPoisha: 0,
    estimatedOwnLiquidCashPoisha: 300_000,
  } as Parameters<typeof buildCashflowPipeline>[0];

  const afterRequest = {
    ...baseMap,
    vendorAvailablePoisha: 120_000,
    vendorPayoutHoldPoisha: 80_000,
  } as Parameters<typeof buildCashflowPipeline>[0];

  const before = buildCashflowPipeline(baseMap, null);
  const after = buildCashflowPipeline(afterRequest, null);
  assert.equal(before.totalEscrowOwedPoisha, 300_000);
  assert.equal(after.totalEscrowOwedPoisha, 300_000);
  assert.equal(after.vendorPayoutHoldPoisha, 80_000);
  assert.equal(after.liquidityCoveragePercent, before.liquidityCoveragePercent);
});

test('REG-074: VendorsOverviewTab surfaces clawback reconciliation when clawbackDebtPoisha > 0', () => {
  const src = readSrc('artifacts/panchabindu/src/components/admin/vendors-overview-tab.tsx');
  assert.match(src, /summary\.clawbackDebtPoisha > 0/);
  assert.match(src, /Net after clawback/);
});

test('REG-076: Admin mobile bottom nav gates Vendors by role and uses dynamic flex layout', () => {
  const src = readSrc('artifacts/panchabindu/src/components/admin/admin-erp-client.tsx');
  const navStart = src.indexOf('Admin Mobile Bottom Navigation');
  assert.ok(navStart > 0);
  const navBlock = src.slice(navStart, navStart + 2500);
  assert.doesNotMatch(navBlock, /grid-cols-5/);
  assert.match(navBlock, /!isVendor && \(isSuperAdmin \|\| Boolean\(snapshot\.vendorEscrow\)\)/);
});

test('REG-084: ResetPasswordPage strips token_hash and access_token from window.location.search too', () => {
  const src = readSrc('artifacts/panchabindu/src/pages/reset-password.tsx');
  assert.match(src, /'access_token', 'token_hash', 'error', 'error_description'/);
  assert.match(src, /params\.delete\(key\)/);
});

test('REG-011: Finance Cash Received card subtitle clarifies verified advances + unverified manual remittances net of refunds', () => {
  const src = readSrc('artifacts/panchabindu/src/components/admin/finance-panel.tsx');
  assert.match(src, /Verified bKash advances \+ recorded \(unverified\) manual courier remittances, net of disbursed refunds\./);
});

test('REG-018: Admin courier & payout Taka parsers use exact integer-poisha math (Bangla digits & commas)', () => {
  assert.equal(parseRateTakaToPoisha('1,500'), 150000);
  assert.equal(parseRateTakaToPoisha('1.005'), null);
  assert.equal(parseRateTakaToPoisha('19.99'), 1999);
  assert.equal(parseRateTakaToPoisha('১২০'), 12000);
  assert.equal(parseRateTakaToPoisha('-10'), null);
  assert.equal(parseRateTakaToPoisha(''), null);

  for (const rel of [
    'artifacts/panchabindu/src/components/admin/courier-receivables-panel.tsx',
    'artifacts/panchabindu/src/components/admin/courier-manifest.tsx',
    'artifacts/panchabindu/src/components/admin/vendor-payouts-ledger-panel.tsx',
  ]) {
    const src = readSrc(rel);
    assert.match(src, /tryParseNonNegativeTakaToPoisha/);
    assert.doesNotMatch(src, /Math\.round\([^)]*\*\s*100\)/);
  }
});

test('REG-075: Courier360AndRatesPanel allows non-super_admin staff to access Bulk CSV while gating financial tabs', () => {
  const src = readSrc('artifacts/panchabindu/src/components/admin/courier-and-escrow-panel.tsx');
  assert.match(src, /isSuperAdmin \? 'overview' : 'bulk_csv'/);
  assert.match(src, /const effectiveSubTab = isSuperAdmin \? subTab : 'bulk_csv'/);
  assert.match(src, /\{isSuperAdmin && effectiveSubTab === 'overview' &&/);
  assert.match(src, /\{effectiveSubTab === 'district_rates' && isSuperAdmin &&/);
});

test('REG-078: calculateCartFreeDeliveryProgress treats freeDeliveryThresholdPoisha <= 0 as disabled (matching money.ts)', () => {
  const items = [{ unitSalePricePoisha: 50_000, quantity: 1, isFreeDeliveryProduct: false }] as Parameters<typeof calculateCartFreeDeliveryProgress>[0];
  const disabled = calculateCartFreeDeliveryProgress(items, 0, false);
  assert.equal(disabled.isQualifiedForFreeDelivery, false);
  assert.equal(disabled.progressPercent, 0);

  const globalFree = calculateCartFreeDeliveryProgress(items, 0, true);
  assert.equal(globalFree.isQualifiedForFreeDelivery, true);
  assert.equal(globalFree.progressPercent, 100);
});

test('REG-080: Vendor ProfileTab onboarding submit merges untouched pre-filled answers', () => {
  const src = readSrc('artifacts/panchabindu/src/components/vendor/vendor-tabs.tsx');
  assert.match(src, /const mergedAnswers: Record<string, string> = \{\};/);
  assert.match(src, /send\('\/api\/vendor\/onboarding', \{ answers15: mergedAnswers \}/);
});

test('REG-081: Vendor ProductEditor locks price by variantId (not product) and parseTaka supports Bangla digits', () => {
  assert.equal(parseVendorTaka('৫০০'), 50000);
  assert.equal(parseVendorTaka('৫০০.৫০'), 50050);
  assert.equal(parseVendorTaka('99999999999999999'), null);
  assert.equal(parseVendorTaka(''), null);

  const src = readSrc('artifacts/panchabindu/src/components/vendor/vendor-tabs.tsx');
  assert.match(src, /disabled=\{Boolean\(variant\.variantId\)\}/);
  assert.doesNotMatch(src, /disabled=\{Boolean\(product\)\}/);
});

test('REG-082: CommissionHistoryTab uses authoritative history.totals when unfiltered', () => {
  const src = readSrc('artifacts/panchabindu/src/components/vendor/commission-history-tab.tsx');
  assert.match(src, /!filtered && history\?\.totals \? history\.totals : summarizeCommission\(visible\)/);
});

test('REG-083: CategoryDetailClient computes dynamic budgetLimit, facets fix Bangla size key, and search dropdown navigates', () => {
  const catSrc = readSrc('artifacts/panchabindu/src/components/storefront/category-detail-client.tsx');
  assert.match(catSrc, /const budgetLimit = React\.useMemo/);
  assert.doesNotMatch(catSrc, /useState<number>\(10000\)/);
  assert.doesNotMatch(catSrc, /max=\{15000\}/);

  const facetSrc = readSrc('artifacts/panchabindu/src/lib/storefront/phase6-catalog-facets.ts');
  assert.doesNotMatch(facetSrc, /' সাইজ'/);
  assert.match(facetSrc, /keyLower === 'সাইজ'/);

  const shellSrc = readSrc('artifacts/panchabindu/src/components/storefront/storefront-shell.tsx');
  assert.match(shellSrc, /else navigate\(`\/category\/\$\{encodeURIComponent\(c\.slug\)\}`\)/);
});


test('shop price facets, filters and sorting follow the card SKU', () => {
  const product = (productId: string, variants: Array<[number, number]>) => ({
    productId,
    variants: variants.map(([salePricePoisha, stockAvailable]) => ({ salePricePoisha, stockAvailable })),
  }) as StorefrontProductDTO;
  const products = [
    product('available', [[55000, 0], [66000, 8], [57000, 1]]),
    product('single', [[60000, 2]]),
    product('sold-out', [[70000, 0], [50000, 0]]),
  ];

  const ascending = queryStorefrontCatalog(products, [], { sortBy: 'price_asc' });
  assert.equal(ascending.facets.minPricePoisha, 60000);
  assert.equal(ascending.facets.maxPricePoisha, 70000);
  assert.deepEqual(ascending.items.map(p => p.productId), ['single', 'available', 'sold-out']);
  assert.deepEqual(
    queryStorefrontCatalog(products, [], { sortBy: 'price_desc', minPricePoisha: 60000, maxPricePoisha: 66000 })
      .items.map(p => p.productId),
    ['available', 'single'],
  );
});
