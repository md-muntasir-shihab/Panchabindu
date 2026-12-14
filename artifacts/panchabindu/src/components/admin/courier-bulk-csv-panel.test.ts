import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CourierBulkCsvPanel } from './courier-bulk-csv-panel';

(globalThis as unknown as { React: typeof React }).React = React;

const order = {
  id: 'panel-order',
  orderNo: 'PB-PATHAO-1',
  customerName: 'Fixture Customer',
  customerPhone: '01711000000',
  districtId: 47,
  upazilaId: 5064,
  streetAddress: 'House 24, Road 7/A',
  status: 'delivered' as const,
  courierProvider: 'manual' as const,
  codCollectablePoisha: 123400,
  createdAt: '2026-12-12T10:00:00Z',
  items: [],
};

const render = (initialStatuses?: Array<typeof order.status>) => renderToStaticMarkup(
  React.createElement(CourierBulkCsvPanel, {
    orders: [order],
    products: [],
    siteSettings: { pathaoDefaultStoreName: 'Panchabindu' },
    ...(initialStatuses ? { initialStatuses } : {}),
    onExecuteOperation: async () => {},
  }),
);

test('order-list launch defaults Pathao and includes selected non-default-status orders', () => {
  const html = render(['delivered']);
  assert.match(html, /aria-pressed="true"[^>]*>Pathao Courier \(14-Column Official CSV\)/);
  assert.match(html, /aria-pressed="true"[^>]*>✓ ডেলিভারড \(Delivered\)/);
  assert.match(html, /PB-PATHAO-1/);
  assert.match(html, /Dhanmondi/);
  assert.match(html, /ডাউনলোড .CSV \(1 অর্ডার\)/);
});

test('unselected launch keeps the safe confirmed-and-packed scope', () => {
  const html = render();
  assert.match(html, /aria-pressed="true"[^>]*>Pathao Courier \(14-Column Official CSV\)/);
  assert.match(html, /aria-pressed="true"[^>]*>✓ কনফার্মড \(Confirmed\)/);
  assert.match(html, /aria-pressed="true"[^>]*>✓ প্যাকড \(Packed\)/);
  assert.doesNotMatch(html, /ডাউনলোড .CSV \(1 অর্ডার\)/);
});
