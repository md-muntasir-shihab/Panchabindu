import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { DashboardTab, ProductsTab } from './vendor-tabs';
import type { VendorWorkspaceDTO } from '@/lib/vendor/vendor-types';

/**
 * The vendor panel must answer "নতুন কতগুলো পণ্য যোগ হলো" in both places:
 *  - the dashboard card (today / 7 days / this month / last month + day & month buckets),
 *  - the products tab (a monthly strip plus the add-date on every product row),
 * and it must never invent a date for products created before timestamps existed.
 */

const dayAgo = (days: number) =>
  new Date(Date.now() - days * 86_400_000).toISOString();

const product = (overrides: Record<string, unknown>) => ({
  productId: 'p-1',
  nameBn: 'ঢাকাই হাফ-সিল্ক জামদানি শাড়ি',
  nameEn: 'Dhakai Half Silk Jamdani Saree',
  slug: 'jamdani',
  categoryId: 'cat-fashion',
  categoryNameBn: 'ঐতিহ্যবাহী পোশাক',
  categoryNameEn: 'Traditional Wear',
  status: 'active',
  images: [],
  descriptionBn: 'বিবরণ',
  descriptionEn: 'Description',
  specs: [],
  isFreeDelivery: false,
  lowStockThreshold: 5,
  leadTimeDays: 3,
  totalSoldCount: 12,
  totalReturnedCount: 0,
  ratingAvgBp: 480,
  reviewCount: 4,
  createdAt: dayAgo(2),
  updatedAt: dayAgo(2),
  variants: [
    {
      variantId: 'v-1',
      publicSku: 'BG-JAM-201',
      titleBn: 'মেরুন',
      titleEn: 'Maroon',
      attributes: {},
      imageUrl: null,
      supplierCostPoisha: 100_000,
      supplierPayablePoisha: 120_000,
      salePricePoisha: 150_000,
      weightGrams: 500,
      stockAvailable: 10,
      stockReserved: 0,
      stockInTransit: 0,
      lowStock: false,
    },
  ],
  ...overrides,
});

const workspace = {
  profile: {
    vendorCode: 'VND-001',
    businessNameBn: 'রূপগঞ্জ উইভার্স',
    businessNameEn: 'Rupganj Weavers',
    payoutMethodBn: 'বিকাশ',
    payoutAccountMasked: '01711****01',
    escrowHoldDaysOverride: null,
  },
  rules: { globalEscrowHoldDays: 7, minPayoutRequestPoisha: 50_000 },
  capabilities: {
    canRequestPayout: true,
    canCreateProduct: false,
    canEditProduct: false,
    canChangeProductStatus: false,
  },
  counters: {
    activeProducts: 2,
    lowStockVariants: 0,
    openOrders: 1,
    pendingPayouts: 0,
    openSupportTickets: 0,
  },
  escrow: {
    totalOwedPoisha: 0,
    totalPaidPoisha: 0,
    withdrawablePoisha: 0,
    lockedPoisha: 0,
    pendingPoisha: 0,
  },
  lots: [],
  approvedReviews: [],
  categories: [{ id: 'cat-fashion', nameBn: 'ঐতিহ্যবাহী পোশাক', nameEn: 'Traditional Wear' }],
  products: [
    product({ productId: 'p-new', nameBn: 'নতুন জামদানি', createdAt: dayAgo(1) }),
    product({ productId: 'p-old', nameBn: 'পুরনো ওয়ালেট', createdAt: dayAgo(120) }),
    product({ productId: 'p-legacy', nameBn: 'পুরনো রেকর্ড পণ্য', createdAt: null }),
  ],
} as unknown as VendorWorkspaceDTO;

const t = (bn: string) => bn;
const num = (value: number) => new Intl.NumberFormat('bn-BD').format(value).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)] ?? d);
const money = (poisha: number) => `৳${poisha / 100}`;
const noop = async () => true;

test('vendor dashboard shows the catalog intake card with day and month buckets', () => {
  const html = renderToString(
    createElement(DashboardTab, {
      workspace,
      onNavigate: () => undefined,
      onOpenPayout: () => undefined,
      t,
      num,
      money,
      bn: true,
    })
  );

  assert.match(html, /নতুন পণ্য যোগ হয়েছে/);
  assert.match(html, /শেষ ৩০ দিন/);
  assert.match(html, /মাসভিত্তিক হিসাব/);
  assert.match(html, /আজ/);
  assert.match(html, /গত ৭ দিন/);
  assert.match(html, /গত মাসে/);
  assert.match(html, /নতুন জামদানি/);
  // Legacy record is disclosed instead of being dated.
  assert.match(html, /তারিখ সংরক্ষিত নেই/);
});

test('vendor products tab prints the add-date for every product', () => {
  const html = renderToString(
    createElement(ProductsTab, {
      workspace,
      t,
      num,
      money,
      bn: true,
      busy: false,
      send: noop,
    })
  );

  assert.match(html, /নতুন পণ্য — আজ/);
  assert.match(html, /এই মাসে/);
  assert.match(html, /গত মাসে/);
  assert.match(html, /যোগ হয়েছে:/);
  assert.match(html, /নতুন জামদানি/);
  assert.match(html, /পুরনো ওয়ালেট/);
  // "নতুন" badge only for the item added yesterday/within a week.
  assert.match(html, /নতুন<\/span>/);
  // Legacy row states the missing date instead of showing a fake one.
  assert.match(html, /যোগদানের তারিখ নেই/);
});
