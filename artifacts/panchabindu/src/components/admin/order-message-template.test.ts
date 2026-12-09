import test from 'node:test';
import assert from 'node:assert/strict';
import { renderQuickOrderTemplate } from './order-message-template';
import type { MessageTemplateRecord } from '@/lib/admin/phase4c-service';

test('quick message uses saved language-specific template without recursive substitutions', () => {
  const entries = [{ eventKey: 'ORDER_SHIPPED', templateBn: 'কাস্টম {customer_name} {tracking_link}', templateEn: 'Custom {customer_name} {tracking_link}' }] as MessageTemplateRecord[];
  assert.equal(renderQuickOrderTemplate(entries, 'tracking_link', 'bn', { customer_name: '{tracking_link}', tracking_link: 'https://example.test/order-tracking/trk_123' }), 'কাস্টম {tracking_link} https://example.test/order-tracking/trk_123');
  assert.equal(renderQuickOrderTemplate(entries, 'tracking_link', 'en', { customer_name: 'Example' }), 'Custom Example —');
  assert.equal(renderQuickOrderTemplate(entries, 'advance_reminder', 'bn', {}), null);
});
