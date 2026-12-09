import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { OrdersGridMinimal } from './orders-grid-minimal';
(globalThis as unknown as { React: typeof React }).React = React;

test('Dhaka-day groups, CRM role boundary and completed payment actions', () => {
  type Props = React.ComponentProps<typeof OrdersGridMinimal>;
  const first = { orderNo: 'TEST-1', createdAt: '2026-12-08T20:30:00Z', customerName: 'Example', customerPhone: '01700000000', callAttempts: 0, status: 'confirmed', totalPayablePoisha: 20000, advancePaidPoisha: 5000, codCollectablePoisha: 15000, manualPaymentTrxId: 'TEST-TRX', paymentStatus: 'unpaid' };
  const second = { ...first, orderNo: 'TEST-2', createdAt: '2026-12-07T10:00:00Z' };
  const noop = () => {};
  const props = { orders: [first, second], filteredOrders: [first, second], manualPaymentSubmissions: [{ orderNo: 'TEST-1', trxId: 'TEST-TRX', status: 'approved', submittedAmountPoisha: 5000 }], locale: 'en', isVendor: false, isSuperAdmin: true, stageFilter: 'all', queueFilter: 'ALL', searchQuery: '', selectedOrderNos: [], pendingActionOrderNos: [], trackingSyncAvailable: false, isSyncingTracking: false, orderDate: '', onOrderDateChange: noop, onPrintSelected: noop, onStageFilterChange: noop, onQueueFilterChange: noop, onSearchQueryChange: noop, onSelectedOrderNosChange: noop, onSyncTracking: noop, onExportOrders: noop, onOpenBulkCsv: noop, onNewOrder: noop, onUpdateStatus: noop, onLogCall: noop, onOpenDispatch: noop, onOpenMfs: noop, onOpenMessage: noop, onOpenPrint: noop, onOpenDetails: noop, onOpenCustomerProfile: noop } as unknown as Props;
  const html = renderToStaticMarkup(React.createElement(OrdersGridMinimal, props));
  assert.match(html, /2026-12-09/);
  assert.match(html, /2026-12-07/);
  assert.match(html, /aria-expanded="true"/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /CRM customer profile/);
  assert.doesNotMatch(html, /Verify bKash \(TEST-TRX\)/);
  assert.doesNotMatch(html, /\+ Verify bKash/);
  const pending = renderToStaticMarkup(React.createElement(OrdersGridMinimal, { ...props, manualPaymentSubmissions: [...props.manualPaymentSubmissions, { orderNo: 'TEST-1', trxId: 'NEW-TRX', status: 'submitted', submittedAmountPoisha: 1000 }] }));
  assert.match(pending, /Verify bKash \(NEW-TRX\)/);
  const fullyPaid = { ...first, advancePaidPoisha: 20000, codCollectablePoisha: 0 };
  const pendingAfterFullPayment = renderToStaticMarkup(React.createElement(OrdersGridMinimal, { ...props, orders: [fullyPaid], filteredOrders: [fullyPaid], manualPaymentSubmissions: [...props.manualPaymentSubmissions, { orderNo: 'TEST-1', trxId: 'NEW-TRX', status: 'submitted', submittedAmountPoisha: 1000 }] }));
  assert.match(pendingAfterFullPayment, /Verify bKash \(NEW-TRX\)/);
  const vendor = renderToStaticMarkup(React.createElement(OrdersGridMinimal, { ...props, isVendor: true }));
  assert.doesNotMatch(vendor, /CRM customer profile/);
});
