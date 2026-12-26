import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { resolveSelectedOption } from './messaging-selection';

(globalThis as unknown as { React: typeof React }).React = React;

/**
 * Messaging Hub regressions.
 *
 *  - The order/template selection must stay in sync with the options that arrive after
 *    mount. A stuck `''` left "Generate Preview" disabled while the <select> showed an
 *    order; a stale event key rendered a preview for a template that was not on screen.
 *  - Filter chips and the call/WhatsApp links must keep 44px touch targets, and search
 *    inputs must not drop below 16px on mobile (iOS zoom).
 */

const inquiry = {
  id: 'inq-1',
  name: 'রহিম উদ্দিন',
  phone: '01712345678',
  subject: 'ডেলিভারি সময়',
  message: 'আমার অর্ডার কবে পাব?',
  status: 'unread',
  createdAt: '2026-12-01T10:00:00.000Z',
  priority: 'normal',
  assignedTo: null,
  adminNotes: '',
  revision: 1,
  activity: [],
};

const template = {
  eventKey: 'ORDER_CONFIRMED',
  eventLabelBn: 'অর্ডার কনফার্ম',
  templateBn: 'প্রিয় {customer_name}, অর্ডার {order_id} কনফার্ম হয়েছে।',
  templateEn: 'Dear {customer_name}, order {order_id} is confirmed.',
  waMeFreeEnabled: true,
  smsLinkFreeEnabled: true,
  whatsappCloudPaidEnabled: false,
  httpSmsGatewayEnabled: false,
  emailResendEnabled: false,
  delayMinutes: 0,
};

async function renderPanel(props: Record<string, unknown> = {}): Promise<string> {
  const { MessagingHubPanel } = await import('@/components/admin/messaging-hub-panel');
  return renderToStaticMarkup(
    React.createElement(MessagingHubPanel as never, {
      locale: 'bn',
      isSuperAdmin: false,
      inquiries: [inquiry],
      users: [],
      vendors: [],
      availableOrderNos: [],
      messageTemplates: [],
      messageLogs: [],
      automationKillSwitchActive: false,
      automationRules: [],
      automationLogs: [],
      onRefreshWorkspace: async () => {},
      ...props,
    } as never)
  );
}

test('a late-arriving option list adopts its first value instead of leaving the field empty', () => {
  assert.equal(resolveSelectedOption('', ['A', 'B']), 'A');
  assert.equal(resolveSelectedOption('B', ['A', 'B']), 'B');
  assert.equal(resolveSelectedOption('GONE', ['A', 'B']), 'A');
  assert.equal(resolveSelectedOption('', []), '');
  assert.equal(resolveSelectedOption('A', []), '');
});

test('with no orders the generator says so and keeps Generate disabled', async () => {
  const html = await renderPanel({ initialSubTab: 'templates' });
  assert.match(html, /কোনো অর্ডার নেই/);
  assert.match(html, /disabled/);
});

test('the inquiry workspace keeps 44px hit targets and 16px mobile inputs', async () => {
  const html = await renderPanel();
  assert.doesNotMatch(html, /min-h-\[38px\]/);
  assert.doesNotMatch(html, /min-h-\[40px\]/);
  assert.match(html, /min-h-\[44px\]/);
  assert.match(html, /text-base md:text-sm/);
});

test('only a super admin sees the template editor controls', async () => {
  const staff = await renderPanel({ initialSubTab: 'templates', messageTemplates: [template] });
  assert.doesNotMatch(staff, /টেমপ্লেট এডিট/);

  const admin = await renderPanel({
    initialSubTab: 'templates',
    isSuperAdmin: true,
    messageTemplates: [template],
  });
  assert.match(admin, /মেসেজ টেমপ্লেট এডিটর/);
  assert.match(admin, /টেমপ্লেট এডিট/);
  // The editor opens on demand; its form must not be rendered up front.
  assert.doesNotMatch(admin, /টেমপ্লেট সেভ করুন/);
  // Placeholder tokens supported by renderOrderMessagePreview are listed for the editor.
  assert.match(admin, /\{customer_name\}/);
  assert.match(admin, /\{tracking_link\}/);
});

test('the inquiry detail offers call/WhatsApp for a valid BD number and no auto-send claim', async () => {
  const html = await renderPanel({ locale: 'en' });
  assert.match(html, /tel:01712345678/);
  assert.match(html, /https:\/\/wa\.me\/8801712345678/);
  assert.match(html, /no message is sent automatically/);
});

test('MessagingHubPanel consolidates SMS setup into Setup tab and keeps 44px targets there too', async () => {
  const staffHtml = await renderPanel({ isSuperAdmin: false, messageTemplates: [template] });
  assert.match(staffHtml, /মেসেজ ও লগস/);
  assert.doesNotMatch(staffHtml, /SMS সেটআপ/);

  const setupHtml = await renderPanel({ isSuperAdmin: true, initialSubTab: 'setup' });
  assert.match(setupHtml, /SMS গেটওয়ে, রাউটিং ও অটোমেশন সেটআপ/);
  assert.doesNotMatch(setupHtml, /min-h-\[38px\]/);
  assert.doesNotMatch(setupHtml, /min-h-\[40px\]/);
  assert.match(setupHtml, /min-h-\[44px\]/);
  assert.match(setupHtml, /text-base md:text-sm/);

  // Templates tab no longer renders the duplicated Recent message preview log card or SmsGatewayPanel
  const tplHtml = await renderPanel({
    isSuperAdmin: true,
    initialSubTab: 'templates',
    messageTemplates: [template],
    messageLogs: [
      {
        id: 'log-dup',
        orderNo: 'ORD-99',
        eventKey: 'ORDER_CONFIRMED',
        channel: 'wa.me (Free)',
        deepLinkUrl: '',
        recipientPhone: '01712345678',
        renderedMessage: 'test preview',
        status: 'ready_deep_link',
        createdAt: '2026-12-01T10:00:00.000Z',
      },
    ],
  });
  assert.doesNotMatch(tplHtml, /সাম্প্রতিক মেসেজ প্রিভিউ লগ/);
  assert.doesNotMatch(tplHtml, /১\. ফোন SMS গেটওয়ে/);
});
