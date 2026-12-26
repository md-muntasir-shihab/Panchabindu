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
import { returnFaultLabel } from '../../artifacts/panchabindu/src/lib/vendor/commission-history';
import { exportOrderPdfs } from '../../artifacts/panchabindu/src/lib/admin/bulk-pdf-export';
import {
  captureRecoveryParamsFromLocation,
  clearCapturedRecoveryParams,
  hasRecoveryCallback,
  readCapturedRecoveryParams,
} from '../../artifacts/panchabindu/src/lib/recovery-url-state';
import { normalizeTotpCodeInput } from '../../artifacts/panchabindu/src/components/security/two-factor-setup';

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

test('REG-084: ResetPasswordPage strips recovery params from URL safely while preserving captured token across remounts', () => {
  const src = readSrc('artifacts/panchabindu/src/pages/reset-password.tsx');
  assert.match(src, /'access_token', 'token_hash', 'code', 'error', 'error_description'/);
  assert.match(src, /params\.delete\(key\)/);
  assert.match(src, /readCapturedRecoveryParams\(\)/);
  assert.match(src, /clearCapturedRecoveryParams\(\)/);

  const appSrc = readSrc('artifacts/panchabindu/src/App.tsx');
  assert.match(appSrc, /hasRecoveryCallback\(\)/);
  assert.match(appSrc, /to="\/reset-password"/);

  clearCapturedRecoveryParams();
  captureRecoveryParamsFromLocation({
    hash: '#access_token=tok_abc123&type=recovery',
    search: '',
  });
  assert.equal(hasRecoveryCallback({ hash: '', search: '' }), true);
  assert.equal(readCapturedRecoveryParams({ hash: '', search: '' }).accessToken, 'tok_abc123');
  clearCapturedRecoveryParams();
  assert.equal(hasRecoveryCallback({ hash: '', search: '' }), false);
});

test('REG-090: Universal TOTP Bangla digit normalization, CSRF hydration, and fixed-Taka commission UI', () => {
  assert.equal(normalizeTotpCodeInput('১২৩ ৪৫৬'), '123456');
  assert.equal(normalizeTotpCodeInput('১২৩-৪৫৬'), '123456');
  assert.equal(normalizeTotpCodeInput('ABCD-1234'), 'ABCD-1234');

  const secSrc = readSrc('artifacts/panchabindu/src/components/security/account-security.tsx');
  assert.match(secSrc, /credentials:\s*'include'/);
  assert.match(secSrc, /fetch\('\/api\/admin\/auth'/);
  assert.match(secSrc, /csrfToken:\s*data\.csrfToken/);

  const vendorClientSrc = readSrc('artifacts/panchabindu/src/components/vendor/vendor-client.tsx');
  assert.doesNotMatch(vendorClientSrc, /\n\s+mandatory2fa\r?\n/);
  assert.match(vendorClientSrc, /onSecurityChanged=\{async \(\{ csrfToken \}\)/);

  const studioSrc = readSrc('artifacts/panchabindu/src/components/admin/product-studio-panel.tsx');
  assert.doesNotMatch(studioSrc, /পণ্যের কমিশন \(%\)/);
  assert.doesNotMatch(studioSrc, /Product commission \(%\)/);
  assert.match(studioSrc, /৩\. প্ল্যাটফর্ম কমিশন \(৳\)/);
  assert.match(studioSrc, /commissionOverrideBp:\s*null/);

  const printSrc = readSrc('artifacts/panchabindu/src/components/admin/print-engine-panel.tsx');
  assert.doesNotMatch(printSrc, /\(\(line\.commissionBp \?\? 0\) \/ 100\)\.toFixed\(1\)%/);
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
  assert.match(src, /isSuperAdmin \? \(initialTab \?\? 'overview'\) : 'bulk_export'/);
  assert.match(src, /const effectiveTab: CourierCenterTab = isSuperAdmin \? activeTab : 'bulk_export'/);
  assert.match(src, /\{isSuperAdmin && effectiveTab === 'overview' &&/);
  assert.match(src, /\{isSuperAdmin && effectiveTab === 'district_rates' &&/);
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

test('REG-088 & Control Center centralization: no duplicate Resend key input or header JSON backup, localized feedback', () => {
  const src = readSrc('artifacts/panchabindu/src/components/admin/phase4c-panels.tsx');
  assert.doesNotMatch(src, /handleSaveResendKey/);
  assert.doesNotMatch(src, /resendKeyInput/);
  assert.doesNotMatch(src, /Export Full JSON Backup/);
  assert.match(src, /Manage Resend API Key in Credential Vault/);
  assert.match(src, /setSelectedCredKey\('RESEND_API_KEY'\)/);
  assert.match(src, /setControlSubTab\('vault'\)/);
  assert.match(src, /Export Settings & Snapshot Manifest \(JSON\)/);
  assert.match(src, /pg_dump \+ age/);
});

test('REG-089 & REG-060: AdminErpClient removes dead notification drawer, lazy-loads OrderPrintPreviewSheet, localizes Suspense', () => {
  const src = readSrc('artifacts/panchabindu/src/components/admin/admin-erp-client.tsx');
  assert.doesNotMatch(src, /isNotificationOpen/);
  assert.doesNotMatch(src, /filteredNotifications/);
  assert.doesNotMatch(src, /handleMarkAllNotificationsAsRead/);
  assert.match(src, /<AdminNotificationCenter[\s\S]{0,200}notifications=\{allNotifications\}/);
  assert.doesNotMatch(src, /import \{ OrderPrintPreviewSheet \} from '\.\/order-print-preview-sheet'/);
  assert.match(src, /const OrderPrintPreviewSheet = lazyWithRetry\(/);
  assert.match(src, /\{printPreviewOrderNo && \(\s*<React\.Suspense fallback=\{null\}>/);
  assert.doesNotMatch(src, />লোড হচ্ছে…<\/div>/);
});

test('REG-086 & REG-087: Zero unlabeled role="region" in admin panels, Smart Order labels/touch targets, keyboard-accessible rows', () => {
  const adminDir = path.join(ROOT, 'artifacts/panchabindu/src/components/admin');
  const tsxFiles = fs.readdirSync(adminDir).filter((f) => f.endsWith('.tsx'));
  const unlabeled: string[] = [];
  for (const file of tsxFiles) {
    const src = fs.readFileSync(path.join(adminDir, file), 'utf8');
    const regex = /<[^>]*role="region"[^>]*>/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(src)) !== null) {
      if (!/aria-label(?:ledby)?=/.test(match[0])) {
        unlabeled.push(`${file}: ${match[0].slice(0, 120)}`);
      }
    }
  }
  assert.deepEqual(unlabeled, [], `Unlabeled role="region" elements found:\n${unlabeled.join('\n')}`);

  const erpSrc = readSrc('artifacts/panchabindu/src/components/admin/admin-erp-client.tsx');
  for (const id of ['smart-order-source', 'smart-order-delivery-method', 'smart-order-payment-method']) {
    assert.match(erpSrc, new RegExp(`htmlFor="${id}"`), `Missing label htmlFor="${id}"`);
    assert.match(erpSrc, new RegExp(`id="${id}"`), `Missing select id="${id}"`);
  }
  assert.doesNotMatch(erpSrc, /Decrease \$\{product\.nameEn\} quantity`\} className="grid h-7 w-7/);
  assert.doesNotMatch(erpSrc, /Increase \$\{product\.nameEn\} quantity`\} className="grid h-7 w-7/);
  assert.doesNotMatch(erpSrc, /Remove \$\{product\.nameEn\}`\} className="grid h-8 w-8/);

  for (const rel of [
    'artifacts/panchabindu/src/components/admin/vendor-payouts-ledger-panel.tsx',
    'artifacts/panchabindu/src/components/admin/vendor-ledger-supply-panel.tsx',
  ]) {
    const src = readSrc(rel);
    assert.match(src, /<tr[\s\S]{0,120}tabIndex=/, `${rel} clickable <tr> must set tabIndex`);
    assert.match(src, /<tr[\s\S]{0,400}onKeyDown=/, `${rel} clickable <tr> must handle onKeyDown`);
    assert.match(src, /focus-visible:outline-2/, `${rel} clickable <tr> must have visible focus ring`);
  }
});

test('REG-009: returnFaultLabel supports canonical ReturnFaultType and legacy codes in BN and EN', () => {
  assert.equal(returnFaultLabel('WAREHOUSE_PACKAGING_FAULT', 'en'), 'Warehouse / packaging fault');
  assert.equal(returnFaultLabel('SUPPLIER_DEFECT', 'en'), 'Supplier defect');
  assert.equal(returnFaultLabel('CUSTOMER_INTACT_RETURN', 'en'), 'Customer intact return');
  assert.equal(returnFaultLabel('COURIER_NEGLIGENCE', 'en'), 'Courier negligence');
  assert.notEqual(returnFaultLabel('SUPPLIER_DEFECT', 'bn'), 'SUPPLIER_DEFECT');
  assert.equal(returnFaultLabel('damaged_in_transit', 'en'), 'Damaged in transit');
  assert.equal(returnFaultLabel(null, 'en'), '');
});

test('REG-077: exportOrderPdfs streams intermediate NDJSON progress and falls back cleanly without body', async () => {
  const ndjson = [
    JSON.stringify({ type: 'progress', orderNo: 'ORD1', status: 'queued' }),
    JSON.stringify({ type: 'progress', orderNo: 'ORD1', status: 'rendering' }),
    JSON.stringify({
      type: 'error',
      code: 'NO_DOCUMENT_GENERATED',
      failures: [{ orderNo: 'ORD1', error: 'ORDER_NOT_FOUND' }],
    }),
  ].join('\n') + '\n';

  const streamedEvents: string[] = [];
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(ndjson.slice(0, 45)));
      controller.enqueue(encoder.encode(ndjson.slice(45)));
      controller.close();
    },
  });
  const streamed = await exportOrderPdfs({
    orderNos: ['ORD1'],
    reprintReason: '',
    bn: false,
    request: async () => new Response(stream, { status: 200 }),
    onProgress: (ev) => streamedEvents.push(ev.status),
  });
  assert.equal(streamed.failures[0]?.kind, 'failed');
  assert.deepEqual(streamedEvents, ['queued', 'rendering', 'failed']);

  // Fallback path when response.body is null
  const fallbackEvents: string[] = [];
  const fakeResponse = {
    ok: true,
    status: 200,
    headers: new Headers(),
    body: null,
    text: async () => ndjson,
  } as unknown as Response;
  const fallback = await exportOrderPdfs({
    orderNos: ['ORD1'],
    reprintReason: '',
    bn: false,
    request: async () => fakeResponse,
    onProgress: (ev) => fallbackEvents.push(ev.status),
  });
  assert.equal(fallback.failures[0]?.kind, 'failed');
  assert.deepEqual(fallbackEvents, ['queued', 'rendering', 'failed']);
});
