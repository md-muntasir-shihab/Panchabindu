import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

(globalThis as unknown as { React: typeof React }).React = React;

/**
 * Message history (logs) panel — chat-style thread view.
 *
 * - Preview logs are grouped per normalized BD phone into WhatsApp-style bubbles
 *   (orders + message text visible, phone normalized to 01XXXXXXXXX).
 * - The composer and Android SIM outbox are Super Admin only.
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
  status: 'ready_deep_link' as const,
};

const messageLogs = [
  { ...logBase, id: 'log-1', orderNo: 'ORD-1', recipientPhone: '8801712345678', renderedMessage: 'প্রিয় রহিম, আপনার অর্ডার ORD-1 শিপ হয়েছে', createdAt: '2026-12-02T10:00:00.000Z' },
  { ...logBase, id: 'log-2', orderNo: 'ORD-2', recipientPhone: '01712345678', renderedMessage: 'প্রিয় রহিম, ORD-2 পৌঁছানোর পথে', createdAt: '2026-12-03T10:00:00.000Z' },
];

async function renderPanel(props: Record<string, unknown> = {}) {
  const { MessageHistoryPanel } = await import('@/components/admin/message-history-panel');
  return renderToStaticMarkup(
    React.createElement(MessageHistoryPanel as never, {
      locale: 'bn',
      isSuperAdmin: false,
      messageLogs,
      inquiries: [inquiry],
      ...props,
    })
  );
}

test('preview logs group by phone into chat threads with order history', async () => {
  const html = await renderPanel();
  assert.match(html, /রহিম উদ্দিন/); // counterpart name from inquiries
  assert.match(html, /01712345678/); // normalized thread phone
  assert.match(html, /ORD-1/);
  assert.match(html, /ORD-2/);
  assert.match(html, /প্রিভিউ কথোপকথন/);
});

test('the custom-message composer is everyone; the Android SIM send is super-admin only', async () => {
  const staffView = await renderPanel({ isSuperAdmin: false });
  assert.match(staffView, /id="history-composer"/);
  assert.match(staffView, /id="history-compose-phone"/);
  assert.match(staffView, /WhatsApp/);
  assert.doesNotMatch(staffView, /aria-label="SIM দিয়ে পাঠান \(Android\)"/);
  assert.match(staffView, /মেসেজ পাঠানো শুধু Super Admin/);

  const adminView = await renderPanel({ isSuperAdmin: true });
  assert.match(adminView, /id="history-composer"/);
  assert.match(adminView, /aria-label="SIM দিয়ে পাঠান \(Android\)"/);
  assert.match(adminView, /history-consent-evidence/);
  assert.match(adminView, /aria-disabled="true"/);
});

test('empty preview logs show a designed empty state', async () => {
  const html = await renderPanel({ messageLogs: [] });
  assert.match(html, /এখনও কোনো মেসেজ লগ নেই/);
});

test('when composeRequest includes an orderNo, transactional consent is auto-filled', async () => {
  const html = await renderPanel({
    isSuperAdmin: true,
    composeRequest: { phone: '+8801712345678', text: 'Order confirmed', orderNo: 'ORD-555' },
  });
  assert.match(html, /অর্ডার #ORD-555 লেনদেন সংক্রান্ত আপডেট/);
});

test('the hub renders unified Messages & Logs, Templates, and Super Admin SMS Setup tabs without duplicate History/Logs tabs', async () => {
  const { MessagingHubPanel } = await import('@/components/admin/messaging-hub-panel');
  const html = renderToStaticMarkup(
    React.createElement(MessagingHubPanel as never, {
      locale: 'bn',
      isSuperAdmin: true,
      inquiries: [],
      users: [],
      vendors: [],
      availableOrderNos: [],
      messageTemplates: [],
      messageLogs: [],
      automationKillSwitchActive: false,
      automationRules: [],
      automationLogs: [],
      onRefreshWorkspace: async () => undefined,
    })
  );
  assert.match(html, /কাস্টমার ইনবক্স/);
  assert.match(html, /ভেন্ডর ইনবক্স/);
  assert.match(html, /মেসেজ ও লগস/);
  assert.match(html, /টেমপ্লেট ও অটোমেশন/);
  assert.match(html, /SMS সেটআপ/);
  assert.doesNotMatch(html, />মেসেজ হিস্টোরি</);
  assert.doesNotMatch(html, />লগস</);
});

test('numeric-only thread avatar labels render the last 2 digits rather than a single digit', async () => {
  const { MessageAvatar } = await import('@/components/admin/message-avatar');
  const avatarHtml = renderToStaticMarkup(
    React.createElement(MessageAvatar, { label: '01317138570', tone: 'subtle' })
  );
  assert.match(avatarHtml, />70</);
});

