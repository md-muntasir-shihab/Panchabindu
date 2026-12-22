import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { CommissionHistoryTab } from './commission-history-tab';
import { VendorCommissionPanel } from '@/components/admin/vendor-commission-panel';
import type {
  VendorCommissionEntryDTO,
  VendorWorkspaceDTO,
} from '@/lib/vendor/vendor-types';

/**
 * Render-level regression test for the per-product commission surfaces.
 *
 * The money view must show the product, the date, the commission charged and what
 * the vendor is owed — and it must never print a platform-profit field.
 */

const entry: VendorCommissionEntryDTO = {
  entryId: 'ORD-261106-0001:var-201',
  orderNo: 'ORD-261106-0001',
  orderStatus: 'delivered',
  paymentStatus: 'remitted',
  orderedAt: '2026-11-06T06:30:00.000Z',
  deliveredAt: '2026-11-08T06:30:00.000Z',
  productId: 'p-101',
  productNameBn: 'ঢাকাই হাফ-সিল্ক জামদানি শাড়ি',
  productNameEn: 'Dhakai Half Silk Jamdani Saree',
  variantId: 'var-201',
  variantTitleBn: 'মেরুন ও গোল্ডেন জরি',
  variantTitleEn: 'Maroon & Golden Zari',
  publicSku: 'BG-JAM-201',
  quantity: 2,
  unitSalePricePoisha: 245_000,
  unitPlatformFeePoisha: 45_000,
  lineSubtotalPoisha: 490_000,
  lineDiscountPoisha: 30_000,
  netSalePoisha: 460_000,
  commissionBp: 1837,
  effectiveCommissionBp: 1304,
  commissionPoisha: 60_000,
  payablePoisha: 400_000,
  grossPayablePoisha: 400_000,
  returnedQuantity: 0,
  returnDebitPoisha: 0,
  returnFaultBn: null,
  vendorCostPoisha: 320_000,
  escrowStage: 'locked',
  escrowBucket: 'locked',
  escrowLedgerEntryId: 'vled-1',
  maturesAt: '2026-11-15T06:30:00.000Z',
  payoutIds: [],
  settledPoisha: 0,
  settledAt: null,
};

const workspace = {
  commissionHistory: {
    generatedAt: '2026-11-19T06:00:00.000Z',
    entries: [entry],
    totals: {
      entries: 1,
      units: 2,
      grossSalePoisha: 490_000,
      discountPoisha: 30_000,
      netSalePoisha: 460_000,
      commissionPoisha: 60_000,
      effectiveCommissionBp: 1304,
      payablePoisha: 400_000,
      settledPoisha: 0,
      unsettledPoisha: 400_000,
      returnDebitPoisha: 0,
      firstOrderAt: entry.orderedAt,
      lastOrderAt: entry.orderedAt,
    },
    months: [
      {
        month: '2026-11',
        entries: 1,
        units: 2,
        netSalePoisha: 460_000,
        commissionPoisha: 60_000,
        payablePoisha: 400_000,
        settledPoisha: 0,
      },
    ],
    products: [
      {
        productId: 'p-101',
        productNameBn: 'ঢাকাই হাফ-সিল্ক জামদানি শাড়ি',
        productNameEn: 'Dhakai Half Silk Jamdani Saree',
        publicSku: 'BG-JAM-201',
        units: 2,
        netSalePoisha: 460_000,
        commissionPoisha: 60_000,
        payablePoisha: 400_000,
        lastOrderedAt: entry.orderedAt,
      },
    ],
    truncated: false,
  },
} as unknown as VendorWorkspaceDTO;

const t = (bn: string) => bn;
const num = (value: number) => String(value);
const money = (poisha: number) => `৳${poisha / 100}`;

test('commission history tab renders the product, rate, commission and payable', () => {
  const html = renderToString(
    createElement(CommissionHistoryTab, { workspace, t, num, money, bn: true })
  );

  assert.ok(html.includes('কমিশন হিস্টোরি'));
  assert.ok(html.includes('ঢাকাই হাফ-সিল্ক জামদানি শাড়ি'));
  assert.ok(html.includes('BG-JAM-201'));
  assert.ok(html.includes('ORD-261106-0001'));
  assert.ok(!html.includes('১৮.৩৭%'), 'pricing must not imply a percentage charge');
  assert.ok(!html.includes('কী হারে'), 'subtitle must use fixed Taka wording instead of rate phrasing');
  assert.ok(html.includes('কত টাকা (৳)'), 'subtitle uses direct fixed Taka wording');
  assert.ok(html.includes('একক প্ল্যাটফর্ম ফি'), 'fixed per-unit amount is shown');
  assert.ok(!html.includes('১৩.০৪%'), 'net platform amount is not expressed as a rate');
  assert.ok(html.includes('৳600'), 'commission amount is shown');
  assert.ok(html.includes('৳4000'), 'vendor payable is shown');
  assert.ok(html.includes('হোল্ড পিরিয়ডে'), 'escrow stage is shown');
  assert.ok(html.includes('CSV'));
  assert.ok(!html.toLowerCase().includes('margin'), 'no platform margin leak');
});

test('commission history tab degrades to a helpful empty state', () => {
  const empty = {
    commissionHistory: {
      ...workspace.commissionHistory,
      entries: [],
      months: [],
      products: [],
      totals: {
        ...workspace.commissionHistory.totals,
        entries: 0,
        units: 0,
        netSalePoisha: 0,
        commissionPoisha: 0,
        payablePoisha: 0,
        settledPoisha: 0,
        unsettledPoisha: 0,
        effectiveCommissionBp: 0,
        firstOrderAt: null,
        lastOrderAt: null,
      },
    },
  } as unknown as VendorWorkspaceDTO;

  const html = renderToString(
    createElement(CommissionHistoryTab, { workspace: empty, t, num, money, bn: true })
  );
  assert.ok(html.includes('কোনো কমিশন লাইন পাওয়া যায়নি'));
  assert.ok(html.includes('কমিশন হিস্টোরি'));
});

test('admin commission panel renders its header and loading frame', () => {
  const html = renderToString(
    createElement(VendorCommissionPanel, { locale: 'bn' })
  );
  assert.ok(html.includes('সব ভেন্ডরের কমিশন হিস্টোরি'));
  assert.ok(html.includes('CSV'));
});

test('admin vendor-scoped commission panel labels the vendor scope', () => {
  const html = renderToString(
    createElement(VendorCommissionPanel, { locale: 'bn', vendorId: 'vendor-901' })
  );
  assert.ok(html.includes('ভেন্ডরের কমিশন হিস্টোরি'));
});
