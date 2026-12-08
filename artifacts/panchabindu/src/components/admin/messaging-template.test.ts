import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildTemplateUpdatePayload,
  draftFromTemplate,
  messageTemplateIssueText,
  MESSAGE_DELAY_MAX_MINUTES,
  MESSAGE_TEMPLATE_MAX_LENGTH,
} from './messaging-template';

const template = {
  eventKey: 'ORDER_CONFIRMED' as const,
  eventLabelBn: 'অর্ডার কনফার্ম',
  templateBn: 'প্রিয় {customer_name}, অর্ডার {order_id} কনফার্ম হয়েছে।',
  templateEn: 'Dear {customer_name}, order {order_id} is confirmed.',
  waMeFreeEnabled: true,
  smsLinkFreeEnabled: true,
  whatsappCloudPaidEnabled: false,
  httpSmsGatewayEnabled: false,
  emailResendEnabled: false,
  delayMinutes: 15,
};

test('the draft mirrors every stored field', () => {
  assert.deepEqual(draftFromTemplate(template), {
    templateBn: template.templateBn,
    templateEn: template.templateEn,
    waMeFreeEnabled: true,
    smsLinkFreeEnabled: true,
    whatsappCloudPaidEnabled: false,
    httpSmsGatewayEnabled: false,
    emailResendEnabled: false,
    delayMinutes: '15',
  });
});

test('the payload carries the complete record so the server cannot blank a field', () => {
  const result = buildTemplateUpdatePayload(template, draftFromTemplate(template));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(Object.keys(result.payload).sort(), [
    'delayMinutes',
    'emailResendEnabled',
    'eventKey',
    'httpSmsGatewayEnabled',
    'operation',
    'smsLinkFreeEnabled',
    'templateBn',
    'templateEn',
    'waMeFreeEnabled',
    'whatsappCloudPaidEnabled',
  ]);
  assert.equal(result.payload.operation, 'update_message_template');
  assert.equal(result.payload.delayMinutes, 15);
  // Editing one channel must not silently reset the others.
  const edited = buildTemplateUpdatePayload(template, {
    ...draftFromTemplate(template),
    whatsappCloudPaidEnabled: true,
    templateEn: '  Updated text  ',
  });
  assert.equal(edited.ok, true);
  if (!edited.ok) return;
  assert.equal(edited.payload.templateEn, 'Updated text');
  assert.equal(edited.payload.waMeFreeEnabled, true);
  assert.equal(edited.payload.emailResendEnabled, false);
});

test('an empty or oversized template and a bad delay are refused before any request', () => {
  const empty = buildTemplateUpdatePayload(template, {
    ...draftFromTemplate(template),
    templateBn: '   ',
    templateEn: '',
  });
  assert.equal(empty.ok, false);
  if (empty.ok) return;
  assert.deepEqual(empty.issues, ['empty_bn', 'empty_en']);

  const tooLong = buildTemplateUpdatePayload(template, {
    ...draftFromTemplate(template),
    templateBn: 'ক'.repeat(MESSAGE_TEMPLATE_MAX_LENGTH + 1),
  });
  assert.equal(tooLong.ok, false);
  if (tooLong.ok) return;
  assert.deepEqual(tooLong.issues, ['too_long_bn']);

  for (const bad of ['', '-1', '1.5', 'abc', String(MESSAGE_DELAY_MAX_MINUTES + 1)]) {
    const result = buildTemplateUpdatePayload(template, {
      ...draftFromTemplate(template),
      delayMinutes: bad,
    });
    assert.equal(result.ok, false, `delay ${JSON.stringify(bad)} must be refused`);
    if (!result.ok) assert.deepEqual(result.issues, ['bad_delay']);
  }
});

test('issue text is bilingual for every issue code', () => {
  for (const issue of ['empty_bn', 'empty_en', 'too_long_bn', 'too_long_en', 'bad_delay'] as const) {
    assert.ok(messageTemplateIssueText(issue, true).length > 0);
    assert.ok(messageTemplateIssueText(issue, false).length > 0);
  }
});
