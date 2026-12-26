'use client';

import * as React from 'react';
import type { CustomerInquiryRecord } from '@/lib/db/repository';
import type {
  AutomationExecutionLogRecord,
  MessageDispatchLogRecord,
} from '@/lib/admin/phase4c-service';
import { MessageHistoryPanel } from './message-history-panel';

/**
 * Compatibility adapter over unified MessageHistoryPanel (Audit view).
 * Kept so any external import resolves cleanly with zero duplicated log markup.
 */
export function MessageLogsPanel({
  locale,
  isSuperAdmin,
  messageLogs,
  inquiries,
  automationLogs,
  onRefreshWorkspace,
}: {
  locale: 'bn' | 'en';
  isSuperAdmin: boolean;
  messageLogs: MessageDispatchLogRecord[];
  inquiries: CustomerInquiryRecord[];
  automationLogs: AutomationExecutionLogRecord[];
  onRefreshWorkspace?: () => Promise<void>;
}) {
  return (
    <MessageHistoryPanel
      locale={locale}
      isSuperAdmin={isSuperAdmin}
      messageLogs={messageLogs}
      inquiries={inquiries}
      automationLogs={automationLogs}
      initialViewFilter="audit"
      onRefreshWorkspace={onRefreshWorkspace}
    />
  );
}
