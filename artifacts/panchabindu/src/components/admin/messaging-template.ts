import type { MessageTemplateRecord } from '@/lib/admin/phase4c-service';

/**
 * Helpers for the Messaging Hub template editor.
 *
 * `POST /api/admin/workspace` with `update_message_template` overwrites the whole record:
 * the route fills every omitted field with a default (`templateBn: ''`, channels
 * `true`/`false`, `delayMinutes: 0`). So the editor must always send the complete set —
 * `buildTemplateUpdatePayload` guarantees that and refuses invalid drafts instead of
 * letting the server blank a template.
 */

export const MESSAGE_TEMPLATE_MAX_LENGTH = 1200;
export const MESSAGE_DELAY_MAX_MINUTES = 1440;

export const MESSAGE_TEMPLATE_PLACEHOLDERS = [
  '{customer_name}',
  '{order_id}',
  '{items}',
  '{total}',
  '{cod_amount}',
  '{tracking_id}',
  '{tracking_link}',
  '{brand_name}',
  '{support_phone}',
  '{delivery_days}',
] as const;

export interface MessageTemplateDraft {
  templateBn: string;
  templateEn: string;
  waMeFreeEnabled: boolean;
  smsLinkFreeEnabled: boolean;
  whatsappCloudPaidEnabled: boolean;
  httpSmsGatewayEnabled: boolean;
  emailResendEnabled: boolean;
  delayMinutes: string;
}

export type MessageTemplateIssue =
  | 'empty_bn'
  | 'empty_en'
  | 'too_long_bn'
  | 'too_long_en'
  | 'bad_delay';

export function draftFromTemplate(template: MessageTemplateRecord): MessageTemplateDraft {
  return {
    templateBn: template.templateBn,
    templateEn: template.templateEn,
    waMeFreeEnabled: template.waMeFreeEnabled,
    smsLinkFreeEnabled: template.smsLinkFreeEnabled,
    whatsappCloudPaidEnabled: template.whatsappCloudPaidEnabled,
    httpSmsGatewayEnabled: template.httpSmsGatewayEnabled,
    emailResendEnabled: template.emailResendEnabled,
    delayMinutes: String(template.delayMinutes),
  };
}

export type MessageTemplatePayload = {
  operation: 'update_message_template';
  eventKey: MessageTemplateRecord['eventKey'];
  templateBn: string;
  templateEn: string;
  waMeFreeEnabled: boolean;
  smsLinkFreeEnabled: boolean;
  whatsappCloudPaidEnabled: boolean;
  httpSmsGatewayEnabled: boolean;
  emailResendEnabled: boolean;
  delayMinutes: number;
};

export function buildTemplateUpdatePayload(
  template: MessageTemplateRecord,
  draft: MessageTemplateDraft
): { ok: true; payload: MessageTemplatePayload } | { ok: false; issues: MessageTemplateIssue[] } {
  const templateBn = draft.templateBn.trim();
  const templateEn = draft.templateEn.trim();
  const delayRaw = draft.delayMinutes.trim();
  const delayMinutes = Number(delayRaw);

  const issues: MessageTemplateIssue[] = [];
  if (!templateBn) issues.push('empty_bn');
  if (!templateEn) issues.push('empty_en');
  if (templateBn.length > MESSAGE_TEMPLATE_MAX_LENGTH) issues.push('too_long_bn');
  if (templateEn.length > MESSAGE_TEMPLATE_MAX_LENGTH) issues.push('too_long_en');
  if (
    delayRaw === '' ||
    !Number.isInteger(delayMinutes) ||
    delayMinutes < 0 ||
    delayMinutes > MESSAGE_DELAY_MAX_MINUTES
  ) {
    issues.push('bad_delay');
  }
  if (issues.length > 0) return { ok: false, issues };

  return {
    ok: true,
    payload: {
      operation: 'update_message_template',
      eventKey: template.eventKey,
      templateBn,
      templateEn,
      waMeFreeEnabled: draft.waMeFreeEnabled,
      smsLinkFreeEnabled: draft.smsLinkFreeEnabled,
      whatsappCloudPaidEnabled: draft.whatsappCloudPaidEnabled,
      httpSmsGatewayEnabled: draft.httpSmsGatewayEnabled,
      emailResendEnabled: draft.emailResendEnabled,
      delayMinutes,
    },
  };
}

export function messageTemplateIssueText(issue: MessageTemplateIssue, bn: boolean): string {
  switch (issue) {
    case 'empty_bn':
      return bn ? 'বাংলা টেমপ্লেট খালি রাখা যাবে না।' : 'The Bangla template cannot be empty.';
    case 'empty_en':
      return bn ? 'ইংরেজি টেমপ্লেট খালি রাখা যাবে না।' : 'The English template cannot be empty.';
    case 'too_long_bn':
      return bn
        ? `বাংলা টেমপ্লেট সর্বোচ্চ ${MESSAGE_TEMPLATE_MAX_LENGTH} অক্ষর।`
        : `The Bangla template is limited to ${MESSAGE_TEMPLATE_MAX_LENGTH} characters.`;
    case 'too_long_en':
      return bn
        ? `ইংরেজি টেমপ্লেট সর্বোচ্চ ${MESSAGE_TEMPLATE_MAX_LENGTH} অক্ষর।`
        : `The English template is limited to ${MESSAGE_TEMPLATE_MAX_LENGTH} characters.`;
    case 'bad_delay':
      return bn
        ? `ডিলে ০ থেকে ${MESSAGE_DELAY_MAX_MINUTES} মিনিটের মধ্যে পূর্ণ সংখ্যা হতে হবে।`
        : `Delay must be a whole number between 0 and ${MESSAGE_DELAY_MAX_MINUTES} minutes.`;
  }
}
