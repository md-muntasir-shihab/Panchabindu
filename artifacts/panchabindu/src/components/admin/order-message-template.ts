import type { MessageTemplateRecord } from '@/lib/admin/phase4c-service';

type QuickMessageType = 'tracking_link' | 'order_confirmed' | 'delivered' | 'advance_reminder';
const eventForType: Record<QuickMessageType, MessageTemplateRecord['eventKey']> = {
  tracking_link: 'ORDER_SHIPPED', order_confirmed: 'ORDER_CONFIRMED',
  delivered: 'ORDER_DELIVERED', advance_reminder: 'ADVANCE_REMINDER',
};

/** Expand only explicitly supported placeholders; user content is never interpreted as a template. */
export function renderQuickOrderTemplate(
  templates: MessageTemplateRecord[], type: QuickMessageType, locale: 'bn' | 'en',
  values: Record<string, string>,
): string | null {
  const record = templates.find((entry) => entry.eventKey === eventForType[type]);
  const text = locale === 'bn' ? record?.templateBn : record?.templateEn;
  if (!text?.trim()) return null;
  return text.replace(/\{(customer_name|order_id|items|total|cod_amount|tracking_id|tracking_link|brand_name|support_phone|delivery_days)\}/g,
    (_, key: string) => values[key] ?? '—');
}
