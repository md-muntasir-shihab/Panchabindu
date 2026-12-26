import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

(globalThis as unknown as { React: typeof React }).React = React;

/**
 * Messaging Hub → unified মেসেজ ও লগস (Messages & Logs) audit & automation views.
 *
 * Tests Dispatch Audit, Super-Admin SIM Outbox privacy guarantees, Automation Runs,
 * and ensures legacy `initialSubTab="logs"` routes cleanly into the unified Audit view.
 */

const inquiry = {
  id: 'inq-9',
  name: 'রহিম উদ্দিন',
  phone: '01712345678',
  subject: 'ডেলিভারি',
  message: 'কবে পাব?',
  status: 'unread' as const,
  createdAt: '2026-12-01T10:00:00.000Z',
  priority: 'normal' as const,
  assignedTo: null,
  adminNotes: '',
  revision: 1,
  activity: [],
};

const logBase = {
  eventKey: 'ORDER_SHIPPED' as const,
  channel: 'wa.me (Free)' as const,
  deepLinkUrl: '',
};

const messageLogs = [
  {
    ...logBase,
    id: 'log-1',
    orderNo: 'ORD-1001',
    recipientPhone: '8801712345678',
    renderedMessage: 'প্রিয় রহিম, আপনার অর্ডার ORD-1001 শিপ হয়েছে',
    status: 'ready_deep_link' as const,
    createdAt: '2026-12-02T10:00:00.000Z',
  },
  {
    ...logBase,
    id: 'log-2',
    orderNo: 'ORD-1002',
    recipientPhone: '01712345678',
    renderedMessage: 'প্রিয় রহিম, ORD-1002 পৌঁছানোর পথে',
    status: 'sent' as const,
    createdAt: '2026-12-03T10:00:00.000Z',
  },
  {
    ...logBase,
    id: 'log-3',
    orderNo: 'ORD-1003',
    recipientPhone: '01898765432',
    renderedMessage: 'প্রিয় গ্রাহক, ORD-1003 বাতিল হয়েছে',
    status: 'blocked_not_connected' as const,
    createdAt: '2026-12-04T10:00:00.000Z',
  },
];

const automationLogs = [
  {
    id: 'auto-1',
    ruleId: 'rule-1',
    ruleNameBn: 'অর্ডার কনফার্ম রিমাইন্ডার',
    mode: 'DRY_RUN' as const,
    sampleOrderNo: 'ORD-1001',
    conditionMatched: true,
    outcomeSummaryBn: 'ড্রাই-রান সফল',
    executedByUsername: 'admin',
    createdAt: '2026-12-04T09:00:00.000Z',
  },
];

async function renderAudit(props: Record<string, unknown> = {}) {
  const { MessageLogsPanel } = await import('@/components/admin/message-logs-panel');
  return renderToStaticMarkup(
    React.createElement(MessageLogsPanel as never, {
      locale: 'bn',
      isSuperAdmin: false,
      messageLogs,
      inquiries: [inquiry],
      automationLogs,
      ...props,
    })
  );
}

async function renderUnified(props: Record<string, unknown> = {}) {
  const { MessageHistoryPanel } = await import('@/components/admin/message-history-panel');
  return renderToStaticMarkup(
    React.createElement(MessageHistoryPanel as never, {
      locale: 'bn',
      isSuperAdmin: false,
      messageLogs,
      inquiries: [inquiry],
      automationLogs,
      ...props,
    })
  );
}

test('every dispatch log row carries the normalized number, message, status and counterpart name', async () => {
  const html = await renderAudit();
  assert.match(html, /01712345678/);
  assert.doesNotMatch(html, /8801712345678/);
  assert.match(html, /ORD-1001/);
  assert.match(html, /ORD-1002/);
  assert.match(html, /আপনার অর্ডার ORD-1001 শিপ হয়েছে/);
  assert.match(html, /wa\.me \(Free\)/);
  assert.match(html, /প্রিভিউ \(পাঠানো হয়নি\)/);
  assert.match(html, /পুরোনো রেকর্ড: পাঠানো/);
  assert.match(html, /সংযোগ নেই/);
  assert.match(html, /রহিম উদ্দিন/);
});

test('the audit view never claims a preview is proof of delivery', async () => {
  const html = await renderAudit();
  assert.match(html, /গ্রহণ মানে ডেলিভারি নয়/);
  assert.match(html, /প্রিভিউ লগ পাঠানোর প্রমাণ নয়/);
});

test('empty dispatch and automation log views render clean empty states', async () => {
  const emptyAudit = await renderAudit({ messageLogs: [], automationLogs: [] });
  assert.match(emptyAudit, /এখনও কোনো ডিসপ্যাচ লগ নেই/);

  const emptyAuto = await renderUnified({
    messageLogs: [],
    automationLogs: [],
    initialViewFilter: 'automation',
  });
  assert.match(emptyAuto, /এখনও কোনো অটোমেশন রান হয়নি/);
});

test('the Android SIM outbox privacy section is Super Admin only', async () => {
  const staff = await renderUnified({ isSuperAdmin: false, initialViewFilter: 'sim' });
  assert.doesNotMatch(staff, /<span>SIM আউটবক্স<\/span>/);
  assert.doesNotMatch(staff, /নম্বর ও মেসেজের লেখা সার্ভারে সংরক্ষণ করা হয় না/);

  const admin = await renderUnified({ isSuperAdmin: true, initialViewFilter: 'sim' });
  assert.match(admin, /<span>SIM আউটবক্স<\/span>/);
  assert.match(admin, /Android SIM আউটবক্স/);
  assert.match(admin, /নম্বর ও মেসেজের লেখা সার্ভারে সংরক্ষণ করা হয় না/);
});

test('automation runs view lists mode without implying live sending', async () => {
  const html = await renderUnified({ initialViewFilter: 'automation' });
  assert.match(html, /অটোমেশন রান লগ/);
  assert.match(html, /অর্ডার কনফার্ম রিমাইন্ডার/);
  assert.match(html, /ড্রাই-রান/);
});

test('the messaging hub merges History and Logs into Messages & Logs and adds Setup for Super Admin', async () => {
  const { MessagingHubPanel } = await import('@/components/admin/messaging-hub-panel');
  const html = renderToStaticMarkup(
    React.createElement(MessagingHubPanel as never, {
      locale: 'bn',
      isSuperAdmin: true,
      initialSubTab: 'logs',
      inquiries: [],
      users: [],
      vendors: [],
      availableOrderNos: [],
      messageTemplates: [],
      messageLogs,
      automationKillSwitchActive: false,
      automationRules: [],
      automationLogs,
      onRefreshWorkspace: async () => undefined,
    })
  );
  assert.match(html, /মেসেজ ও লগস/);
  assert.match(html, /SMS সেটআপ/);
  // Legacy initialSubTab='logs' deep links land on the Dispatch Audit view cleanly
  assert.match(html, /মেসেজ ডিসপ্যাচ লগ/);
});
