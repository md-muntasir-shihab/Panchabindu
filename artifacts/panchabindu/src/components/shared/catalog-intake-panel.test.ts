import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { CatalogIntakePanel } from './catalog-intake-panel';

/**
 * Render-level regression test for the shared "নতুন পণ্য যোগ হয়েছে" panel.
 *
 * It must answer, in one card, how many products were added today / this month /
 * last month, keep the per-day and per-month buckets visible, and list the newest
 * products with their exact add-date — without inventing a date for legacy rows.
 */

const NOW = '2026-11-19T12:00:00.000Z';

const product = (
  productId: string,
  createdAt: string | null,
  extra: { vendorId?: string; vendorBusinessName?: string; nameBn?: string } = {}
) => ({
  productId,
  createdAt,
  nameBn: extra.nameBn ?? `পণ্য ${productId}`,
  vendorId: extra.vendorId ?? 'v-1',
  vendorBusinessName: extra.vendorBusinessName ?? 'রূপগঞ্জ উইভার্স',
  status: 'active',
});

test('vendor view shows daily + monthly counts and the exact add-date', () => {
  const html = renderToString(
    createElement(CatalogIntakePanel, {
      isBn: true,
      now: NOW,
      products: [
        product('p-1', '2026-11-19T08:00:00.000Z', { nameBn: 'জামদানি শাড়ি' }),
        product('p-2', '2026-11-17T08:00:00.000Z', { nameBn: 'চামড়ার ওয়ালেট' }),
        product('p-3', '2026-10-14T08:00:00.000Z', { nameBn: 'খলিশা মধু' }),
      ],
    })
  );

  assert.match(html, /নতুন পণ্য যোগ হয়েছে/);
  assert.match(html, /আজ/);
  assert.match(html, /গত ৭ দিন/);
  assert.match(html, /এই মাসে/);
  assert.match(html, /গত মাসে/);
  assert.match(html, /শেষ ৩০ দিন/);
  assert.match(html, /মাসভিত্তিক হিসাব/);
  assert.match(html, /নভেম্বর ২০২৬/);
  assert.match(html, /অক্টোবর ২০২৬/);
  // Newest first, with the Bangla add-date of each product.
  assert.match(html, /জামদানি শাড়ি/);
  assert.match(html, /১৯ নভেম্বর ২০২৬/);
  assert.match(html, /১৭ নভেম্বর ২০২৬/);
  // Vendor roll-up belongs to the admin (full) variant only.
  assert.doesNotMatch(html, /ভেন্ডর অনুযায়ী নতুন পণ্য/);
});

test('admin view adds the per-vendor roll-up and flags legacy rows honestly', () => {
  const html = renderToString(
    createElement(CatalogIntakePanel, {
      isBn: true,
      now: NOW,
      variant: 'full',
      products: [
        product('p-1', '2026-11-19T08:00:00.000Z', {
          vendorId: 'v-1',
          vendorBusinessName: 'রূপগঞ্জ উইভার্স',
          nameBn: 'জামদানি শাড়ি',
        }),
        product('p-2', '2026-11-12T08:00:00.000Z', {
          vendorId: 'v-2',
          vendorBusinessName: 'সুন্দরবন মধু',
          nameBn: 'খলিশা মধু',
        }),
        product('p-legacy', null, { nameBn: 'পুরনো পণ্য' }),
      ],
    })
  );

  assert.match(html, /ভেন্ডর অনুযায়ী নতুন পণ্য/);
  assert.match(html, /রূপগঞ্জ উইভার্স/);
  assert.match(html, /সুন্দরবন মধু/);
  // Legacy product without a timestamp is disclosed, never bucketed.
  assert.match(html, /তারিখ সংরক্ষিত নেই/);
});

test('English locale renders English copy and Latin digits', () => {
  const html = renderToString(
    createElement(CatalogIntakePanel, {
      isBn: false,
      now: NOW,
      products: [product('p-1', '2026-11-19T08:00:00.000Z', { nameBn: 'Jamdani saree' })],
    })
  );

  assert.match(html, /Products added/);
  assert.match(html, /Last 30 days/);
  assert.match(html, /Monthly breakdown/);
  assert.match(html, /19 November 2026/);
});

test('empty catalog stays calm and asks for no data', () => {
  const html = renderToString(
    createElement(CatalogIntakePanel, { isBn: true, now: NOW, products: [] })
  );
  assert.match(html, /নতুন পণ্য যোগ হয়েছে/);
  assert.match(html, /এখনো কোনো পণ্য যোগ হয়নি/);
});
