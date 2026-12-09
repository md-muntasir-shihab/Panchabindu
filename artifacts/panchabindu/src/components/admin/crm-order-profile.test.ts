import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CrmContactsPanel } from './crm-contacts-panel';
(globalThis as unknown as { React: typeof React }).React = React;

test('order profile fails closed when the phone is missing or masked', () => {
  type Props = React.ComponentProps<typeof CrmContactsPanel>;
  const props = { locale: 'en', isSuperAdmin: true, customers360: [], orders: [{ orderNo: 'TEST-1', customerPhone: '01******00' }], inquiries: [], abandonedCarts: [], blacklistedPhones: {}, onRefreshWorkspace: async () => {}, profileOrderNo: 'TEST-1' } as unknown as Props;
  const html = renderToStaticMarkup(React.createElement(CrmContactsPanel, props));
  assert.match(html, /No valid customer phone or CRM profile/);
  assert.doesNotMatch(html, /CRM, Contacts Directory/);
});

test('order opens the same CRM profile and does not fall back to a different order', () => {
  type Props = React.ComponentProps<typeof CrmContactsPanel>;
  const props = { locale: 'en', isSuperAdmin: true, customers360: [], orders: [{ orderNo: 'TEST-1', customerPhone: '01700000000', customerName: 'Synthetic Customer', createdAt: '2026-12-08T20:30:00Z', status: 'confirmed', totalPayablePoisha: 0, items: [] }], inquiries: [], abandonedCarts: [], blacklistedPhones: {}, onRefreshWorkspace: async () => {}, profileOrderNo: 'TEST-1' } as unknown as Props;
  const html = renderToStaticMarkup(React.createElement(CrmContactsPanel, props));
  assert.match(html, /Synthetic Customer/);
  assert.match(html, /TEST-1/);
  const missing = renderToStaticMarkup(React.createElement(CrmContactsPanel, { ...props, profileOrderNo: 'OTHER' }));
  assert.match(missing, /No valid customer phone or CRM profile/);
  assert.doesNotMatch(missing, /Synthetic Customer/);
});
