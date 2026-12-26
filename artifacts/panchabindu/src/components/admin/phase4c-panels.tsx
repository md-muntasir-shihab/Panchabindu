'use client';
import { StorefrontContentPanel } from './storefront-content-panel';
import {
  AboutPageCmsPanel,
  type PlatformVendorImportOption,
} from './about-page-cms-panel';
import './control-center.css';
import { localizedField } from '@/lib/i18n/ui-text';

import { LocalizedText } from '@/components/ui/localized-text';
import { OwnerNotificationsPanel } from './owner-notifications-panel';


// src/components/admin/phase4c-panels.tsx
// Phase 4C Admin ERP UI Panels:
//   1. FinanceProduct360AndExpensesPanel -> extracted to ./finance-panel
//   2. SuperAdminControlCenterPanel (Module L & R: Dynamic Branding, Maintenance Mode, Masked Credentials Vault, Scheduled Cron Jobs & Backup Export)

import * as React from 'react';
import {
  IntegrationSetupDirectory,
  type SetupControlSection,
  type SetupNavTarget,
} from './integration-setup-directory';
import { adminFetch as fetch } from '@/lib/admin/admin-fetch';
import { tryParseNonNegativeTakaToPoisha } from '@/lib/admin/money-input';
import {
  KeyRound,
  Settings,
  Play,
  AlertCircle,
  CheckCircle2,
  Download,
  Lock,
  Mail,
  Palette,
  Database,
  Clock3,
  ChevronDown,
  ArrowLeftRight,
  Send,
  BookOpen,
} from 'lucide-react';
import { focusTargetAttr } from './admin-deep-link';
import type { SiteSettingsRecord } from '@/lib/db/repository';
import type { SystemBackupSnapshotMeta } from '@/lib/admin/phase6-service';
import type {
  IntegrationCredentialKey,
  MaskedCredentialStatusDTO,
  ScheduledJobRecord,
} from '@/lib/admin/phase4c-service';
import { Badge, Button, Card, FunctionInfoBadge, Input } from '../ui/primitives';

type SupportedLocale = 'bn' | 'en';

export {
  FinanceProduct360AndExpensesPanel,
  type FinanceProduct360AndExpensesPanelProps,
} from './finance-panel';

// ============================================================================
// 3. SUPER ADMIN CONTROL CENTER, MASKED CREDENTIALS VAULT & CRON JOBS PANEL
// ============================================================================

export type EmailProviderIdDTO = 'resend' | 'brevo';

export interface EmailAttemptTraceDTO {
  provider: EmailProviderIdDTO;
  role: 'primary' | 'fallback' | 'direct_test';
  attemptedAt: string;
  durationMs: number;
  ok: boolean;
  httpStatus?: number;
  messageId?: string;
  errorEn?: string;
}

export interface NotificationEmailSettingsDTO {
  enabled: boolean;
  adminEmail: string;
  fromEmail: string;
  events: Record<string, boolean>;
  resendEnabled?: boolean;
  brevoEnabled?: boolean;
  primaryProvider?: EmailProviderIdDTO;
  fallbackEnabled?: boolean;
  resendKeyConfigured: boolean;
  brevoKeyConfigured?: boolean;
}

export interface NotificationEmailLogDTO {
  id: string;
  orderNo: string;
  eventKey: string;
  recipientMasked: string;
  subject: string;
  status: 'sent' | 'failed';
  errorEn: string | null;
  primaryProvider?: EmailProviderIdDTO;
  providerUsed?: EmailProviderIdDTO | null;
  fallbackUsed?: boolean;
  primaryFailedReason?: string | null;
  messageId?: string | null;
  attempts?: EmailAttemptTraceDTO[];
  createdAt: string;
}

/** The order & cart events that can reach the admin inbox; kept in server order. */
const NOTIFICATION_EMAIL_EVENT_OPTIONS: Array<{ key: string; bn: string; en: string }> = [
  { key: 'ORDER_CONFIRMED', bn: 'অর্ডার কনফার্মড', en: 'Order confirmed' },
  { key: 'ORDER_PACKED', bn: 'প্যাকিং সম্পন্ন', en: 'Order packed' },
  { key: 'ORDER_SHIPPED', bn: 'কুরিয়ারে হস্তান্তর', en: 'Order shipped' },
  { key: 'OUT_FOR_DELIVERY', bn: 'ডেলিভারির পথে', en: 'Out for delivery' },
  { key: 'ORDER_DELIVERED', bn: 'ডেলিভারি সম্পন্ন', en: 'Order delivered' },
  { key: 'RETURN_INITIATED', bn: 'রিটার্ন শুরু / ফেরত', en: 'Return initiated' },
  { key: 'ORDER_CANCELLED', bn: 'অর্ডার বাতিল', en: 'Order cancelled' },
  { key: 'ABANDONED_CART', bn: 'কার্ট অ্যাবানডনমেন্ট', en: 'Cart abandonment' },
];

export interface SuperAdminControlCenterPanelProps {
  siteSettings: SiteSettingsRecord;
  maskedCredentials: MaskedCredentialStatusDTO[];
  scheduledJobs: ScheduledJobRecord[];
  backupSnapshots?: SystemBackupSnapshotMeta[];
  notificationEmail?: NotificationEmailSettingsDTO | null;
  notificationEmailLogs?: NotificationEmailLogDTO[];
  platformVendors?: PlatformVendorImportOption[];
  onRefreshWorkspace: () => Promise<void>;
  locale?: SupportedLocale;
  initialSection?: SetupControlSection;
  onNavigateSetup?: (target: SetupNavTarget) => void;
}

export function SuperAdminControlCenterPanel({
  siteSettings,
  maskedCredentials,
  scheduledJobs,
  backupSnapshots = [],
  notificationEmail = null,
  notificationEmailLogs = [],
  platformVendors = [],
  onRefreshWorkspace,
  locale = 'en',
  initialSection = 'storefront',
  onNavigateSetup,
}: SuperAdminControlCenterPanelProps) {
  const bn = locale === 'bn';
  const t = React.useCallback((b: string, e: string) => (bn ? b : e), [bn]);
  const [controlSubTab, setControlSubTab] = React.useState<SetupControlSection>(initialSection);
  React.useEffect(() => {
    setControlSubTab(initialSection);
  }, [initialSection]);
  const [ownerAlertsConfigured, setOwnerAlertsConfigured] = React.useState(false);
  const [creatingSnapshot, setCreatingSnapshot] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Branding, Thresholds & Courier Dispatch Defaults State
  const [bkashManualNumber, setBkashManualNumber] = React.useState(
    siteSettings.bkashManualNumber
  );
  const [freeDeliveryTaka, setFreeDeliveryTaka] = React.useState(
    String(Math.round(siteSettings.freeDeliveryThresholdPoisha / 100))
  );
  const [escrowHoldDays, setEscrowHoldDays] = React.useState(
    String(siteSettings.globalEscrowHoldDays)
  );
  const [vatMarginPctInput, setVatMarginPctInput] = React.useState(
    String((siteSettings.vatOnMarginBps ?? 500) / 100)
  );
  React.useEffect(() => {
    setVatMarginPctInput(String((siteSettings.vatOnMarginBps ?? 500) / 100));
  }, [siteSettings.vatOnMarginBps]);
  const [maintenanceMode, setMaintenanceMode] = React.useState(
    siteSettings.maintenanceMode
  );
  const [pathaoDefaultStoreName, setPathaoDefaultStoreName] = React.useState(
    siteSettings.pathaoDefaultStoreName ?? 'Panchabindu Store'
  );
  const [pathaoDefaultItemType, setPathaoDefaultItemType] = React.useState<
    'parcel' | 'document' | 'fragile'
  >(siteSettings.pathaoDefaultItemType ?? 'parcel');
  const [courierSenderNameBn, setCourierSenderNameBn] = React.useState(
    siteSettings.courierSenderNameBn ?? siteSettings.brandNameBn
  );
  const [courierSenderPhone, setCourierSenderPhone] = React.useState(
    siteSettings.courierSenderPhone ?? siteSettings.supportPhone
  );
  const [courierSenderAddressBn, setCourierSenderAddressBn] = React.useState(
    siteSettings.courierSenderAddressBn ?? 'প্লট ১২, রোড ৪/এ, ধানমন্ডি, ঢাকা'
  );
  const [courierSenderPostCode, setCourierSenderPostCode] = React.useState(
    siteSettings.courierSenderPostCode ?? '1209'
  );
  const [defaultBdPostServiceType, setDefaultBdPostServiceType] = React.useState<
    string
  >(siteSettings.defaultBdPostServiceType ?? 'vpp_cod');
  const [savingSettings, setSavingSettings] = React.useState(false);

  // Masked Credentials Input State
  // Admin email notification settings (Resend + Brevo Primary -> Fallback)
  const [emailAdminInput, setEmailAdminInput] = React.useState(notificationEmail?.adminEmail ?? '');
  const [emailFromInput, setEmailFromInput] = React.useState(notificationEmail?.fromEmail ?? '');
  const [emailEnabledInput, setEmailEnabledInput] = React.useState(notificationEmail?.enabled ?? false);
  const [emailEventInputs, setEmailEventInputs] = React.useState<Record<string, boolean>>(
    notificationEmail?.events ?? {}
  );
  const [resendEnabledInput, setResendEnabledInput] = React.useState(
    notificationEmail?.resendEnabled !== false
  );
  const [brevoEnabledInput, setBrevoEnabledInput] = React.useState(
    notificationEmail?.brevoEnabled === true
  );
  const [primaryEmailProviderInput, setPrimaryEmailProviderInput] =
    React.useState<EmailProviderIdDTO>(
      notificationEmail?.primaryProvider === 'brevo' ? 'brevo' : 'resend'
    );
  const [emailFallbackEnabledInput, setEmailFallbackEnabledInput] = React.useState(
    notificationEmail?.fallbackEnabled !== false
  );
  const [savingEmailSettings, setSavingEmailSettings] = React.useState(false);
  const [testingEmailMode, setTestingEmailMode] = React.useState<
    null | 'auto' | 'resend' | 'brevo'
  >(null);
  const [emailLogFilter, setEmailLogFilter] = React.useState<
    'all' | 'sent' | 'failed' | 'fallback' | 'resend' | 'brevo'
  >('all');
  const [expandedEmailLogId, setExpandedEmailLogId] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!notificationEmail) return;
    setEmailAdminInput(notificationEmail.adminEmail);
    setEmailFromInput(notificationEmail.fromEmail);
    setEmailEnabledInput(notificationEmail.enabled);
    setEmailEventInputs(notificationEmail.events);
    setResendEnabledInput(notificationEmail.resendEnabled !== false);
    setBrevoEnabledInput(notificationEmail.brevoEnabled === true);
    setPrimaryEmailProviderInput(
      notificationEmail.primaryProvider === 'brevo' ? 'brevo' : 'resend'
    );
    setEmailFallbackEnabledInput(notificationEmail.fallbackEnabled !== false);
  }, [notificationEmail]);

  const [selectedCredKey, setSelectedCredKey] =
    React.useState<IntegrationCredentialKey>('RESEND_API_KEY');
  const [rawSecretInput, setRawSecretInput] = React.useState('');
  const [savingCred, setSavingCred] = React.useState(false);
  const [credentialAction, setCredentialAction] = React.useState<'save' | 'revoke' | null>(null);


  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    const freeDeliveryThresholdPoisha = tryParseNonNegativeTakaToPoisha(freeDeliveryTaka);
    if (freeDeliveryThresholdPoisha === null) {
      setFeedback({
        type: 'error',
        text: t('সঠিক ফ্রি ডেলিভারি থ্রেশহোল্ড (টাকা) দিন।', 'Enter a valid non-negative Free Delivery Threshold in BDT.'),
      });
      return;
    }
    const vatOnMarginBps = tryParseNonNegativeTakaToPoisha(vatMarginPctInput);
    if (vatOnMarginBps === null || vatOnMarginBps > 2500) {
      setFeedback({
        type: 'error',
        text: t(
          'মার্জিনের ওপর ভ্যাট হার ০% থেকে ২৫%-এর মধ্যে হতে হবে।',
          'Margin VAT rate must be between 0% and 25%.'
        ),
      });
      return;
    }
    setSavingSettings(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'update_branding_thresholds',
          patch: {
            bkashManualNumber,
            freeDeliveryThresholdPoisha,
            globalEscrowHoldDays: Math.max(1, Number(escrowHoldDays) || 7),
            vatOnMarginBps,
            maintenanceMode,
            pathaoDefaultStoreName: pathaoDefaultStoreName.trim() || 'Panchabindu Store',
            pathaoDefaultItemType,
            courierSenderNameBn: courierSenderNameBn.trim() || siteSettings.brandNameBn,
            courierSenderPhone: courierSenderPhone.trim() || siteSettings.supportPhone,
            courierSenderAddressBn: courierSenderAddressBn.trim(),
            courierSenderPostCode: courierSenderPostCode.trim() || '1209',
            defaultBdPostServiceType,
          },
        }),
      });
      const data = (await res.json()) as {
        success: boolean;
        errorBn?: string;
        errorEn?: string;
      };
      if (res.ok && data.success) {
        setFeedback({
          type: 'success',
          text: t(
            'ব্র্যান্ডিং, কুরিয়ার স্টোরনেম, প্রেরকের ঠিকানা এবং মেইনটেন্যান্স সেটিংস আপডেট হয়েছে।',
            'Branding, courier defaults, sender address, and maintenance settings updated.'
          ),
        });
        await onRefreshWorkspace();
      } else {
        setFeedback({
          type: 'error',
          text:
            (bn ? data.errorBn : data.errorEn || data.errorBn) ??
            t('সেটিংস সংরক্ষণ ব্যর্থ।', 'Failed to save settings.'),
        });
      }
    } catch {
      setFeedback({
        type: 'error',
        text: t('সেটিংস সংরক্ষণে নেটওয়ার্ক ত্রুটি হয়েছে।', 'Network error while saving settings.'),
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveOrRevokeCredential = async (action: 'save' | 'revoke') => {
    setCredentialAction(action);
    setSavingCred(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'save_or_revoke_credential',
          keyName: selectedCredKey,
          action,
          rawSecretValue: rawSecretInput,
        }),
      });
      const data = (await res.json()) as {
        success: boolean;
        errorBn?: string;
        errorEn?: string;
      };
      if (res.ok && data.success) {
        setRawSecretInput('');
        setFeedback({
          type: 'success',
          text:
            action === 'save'
              ? t(
                  `${selectedCredKey} এনক্রিপ্টেড ভল্টে সংরক্ষিত হয়েছে (ব্রাউজারে কখনোই মূল মান ফেরত আসবে না)।`,
                  `${selectedCredKey} saved to the encrypted vault (raw values are never returned to the browser).`
                )
              : t(
                  `${selectedCredKey} প্রত্যাহার (Revoke) করা হয়েছে।`,
                  `${selectedCredKey} has been revoked.`
                ),
        });
        await onRefreshWorkspace();
      } else {
        setFeedback({
          type: 'error',
          text:
            (bn ? data.errorBn : data.errorEn || data.errorBn) ??
            t('ক্রেডেনশিয়াল আপডেট ব্যর্থ।', 'Failed to update credential.'),
        });
      }
    } catch {
      setFeedback({
        type: 'error',
        text: t('ক্রেডেনশিয়াল আপডেটে নেটওয়ার্ক ত্রুটি হয়েছে।', 'Network error while updating credential.'),
      });
    } finally {
      setSavingCred(false);
      setCredentialAction(null);
    }
  };

  const handleSaveNotificationEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingEmailSettings(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'update_notification_email_settings',
          enabled: emailEnabledInput,
          adminEmail: emailAdminInput.trim(),
          fromEmail: emailFromInput.trim(),
          resendEnabled: resendEnabledInput,
          brevoEnabled: brevoEnabledInput,
          primaryProvider: primaryEmailProviderInput,
          fallbackEnabled: emailFallbackEnabledInput,
          events: emailEventInputs,
        }),
      });
      const data = (await res.json()) as { success: boolean; errorBn?: string; errorEn?: string };
      if (res.ok && data.success) {
        setFeedback({
          type: 'success',
          text: t(
            'ইমেইল প্রোভাইডার রাউটিং ও নোটিফিকেশন সেটিংস সংরক্ষিত হয়েছে।',
            'Email provider routing & notification settings saved.'
          ),
        });
        await onRefreshWorkspace();
      } else {
        setFeedback({
          type: 'error',
          text:
            (bn ? data.errorBn : data.errorEn || data.errorBn) ??
            t('ইমেইল সেটিংস সংরক্ষণ ব্যর্থ।', 'Failed to save email settings.'),
        });
      }
    } catch {
      setFeedback({
        type: 'error',
        text: t('ইমেইল সেটিংস সংরক্ষণে নেটওয়ার্ক ত্রুটি হয়েছে।', 'Network error while saving email settings.'),
      });
    } finally {
      setSavingEmailSettings(false);
    }
  };

  const handleSendTestEmail = async (provider: 'auto' | 'resend' | 'brevo' = 'auto') => {
    setTestingEmailMode(provider);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operation: 'send_test_notification_email', provider }),
      });
      const data = (await res.json()) as {
        success: boolean;
        errorBn?: string;
        errorEn?: string;
        providerUsed?: EmailProviderIdDTO | null;
        fallbackUsed?: boolean;
        primaryFailedReason?: string | null;
      };
      if (res.ok && data.success) {
        const usedLabel = data.providerUsed === 'brevo' ? 'Brevo' : 'Resend';
        const fallbackNote = data.fallbackUsed
          ? t(
              ` (প্রাইমারি ব্যর্থ হওয়ায় স্বয়ংক্রিয়ভাবে ${usedLabel} ফলব্যাকে পাঠানো হয়েছে — কারণ: ${data.primaryFailedReason ?? 'provider error'})`,
              ` (Auto-switched to ${usedLabel} fallback after primary failed: ${data.primaryFailedReason ?? 'provider error'})`
            )
          : ` (${usedLabel})`;
        setFeedback({
          type: 'success',
          text: `${t('টেস্ট ইমেইল পাঠানো হয়েছে', 'Test email sent')}${fallbackNote}.`,
        });
        await onRefreshWorkspace();
      } else {
        setFeedback({
          type: 'error',
          text:
            (bn ? data.errorBn || data.errorEn : data.errorEn || data.errorBn) ||
            t('টেস্ট ইমেইল ব্যর্থ।', 'Test email failed.'),
        });
        await onRefreshWorkspace();
      }
    } catch {
      setFeedback({
        type: 'error',
        text: t('টেস্ট ইমেইল পাঠাতে নেটওয়ার্ক ত্রুটি হয়েছে।', 'Network error while sending test email.'),
      });
    } finally {
      setTestingEmailMode(null);
    }
  };

  const handleRunCronJobNow = async (
    jobKey: ScheduledJobRecord['jobKey']
  ) => {
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'run_scheduled_job_now',
          jobKey,
        }),
      });
      const data = (await res.json()) as {
        success: boolean;
        errorBn?: string;
        errorEn?: string;
        job?: ScheduledJobRecord;
      };
      if (res.ok && data.success && data.job) {
        setFeedback({
          type: 'success',
          text: `${localizedField(data.job, 'nameBn', locale)}: ${localizedField(data.job, 'lastOutputBn', locale)}`,
        });
        await onRefreshWorkspace();
      } else {
        setFeedback({
          type: 'error',
          text:
            (bn ? data.errorBn : data.errorEn || data.errorBn) ??
            t('শিডিউলড জব রান ব্যর্থ।', 'Scheduled job run failed.'),
        });
      }
    } catch {
      setFeedback({
        type: 'error',
        text: t('শিডিউলড জব চালাতে নেটওয়ার্ক ত্রুটি হয়েছে।', 'Network error while running scheduled job.'),
      });
    }
  };

  const handleDownloadBackupJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      brandNameBn: siteSettings.brandNameBn,
      siteSettings,
      maskedCredentials,
      scheduledJobs,
      backupSnapshots,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `panchabindu-erp-backup-${new Date()
      .toISOString()
      .slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCreateSystemBackupSnapshot = async () => {
    setCreatingSnapshot(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'create_system_backup_snapshot',
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        snapshot?: SystemBackupSnapshotMeta;
        errorBn?: string;
        errorEn?: string;
      };
      if (res.ok && data.success && data.snapshot) {
        setFeedback({
          type: 'success',
          text: t(
            `SHA-256 ব্যাকআপ স্ন্যাপশট তৈরি হয়েছে (${data.snapshot.snapshotId}, ${data.snapshot.totalOrdersCount} অর্ডার)।`,
            `SHA-256 backup snapshot created (${data.snapshot.snapshotId}, ${data.snapshot.totalOrdersCount} orders).`
          ),
        });
        await onRefreshWorkspace();
      } else {
        setFeedback({
          type: 'error',
          text:
            (bn ? data.errorBn : data.errorEn || data.errorBn) ??
            t('ব্যাকআপ স্ন্যাপশট তৈরি ব্যর্থ হয়েছে।', 'Failed to create backup snapshot.'),
        });
      }
    } catch {
      setFeedback({
        type: 'error',
        text: t('সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।', 'Failed to connect to the server.'),
      });
    } finally {
      setCreatingSnapshot(false);
    }
  };

  const configuredCredCount = maskedCredentials.filter((c) => c.isConfigured).length;

  return (
    <section className="control-center space-y-5 pb-6 scroll-mt-24">
      {/* 1. Executive Header */}
      <div className="control-center__intro flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <FunctionInfoBadge
                locale={locale}
                titleBn="স্টোর ডিজাইন, ব্র্যান্ডিং, ক্রেডেনশিয়াল ভল্ট ও ব্যাকআপ কন্ট্রোল সেন্টার"
                titleEn="Store Design, Branding, Credential Vault & Backup Control Center"
                descriptionBn="পুরো ওয়েবসাইটের ডিজাইন ও লেখা পরিবর্তন, ফ্রি ডেলিভারি ও এসক্রো হোল্ডের নিয়ম, মেইনটেন্যান্স মোড (On/Off), গোপন API Key ভল্ট, ইমেইল নোটিফিকেশন এবং SHA-256 ব্যাকআপ এখান থেকে নিয়ন্ত্রণ করা হয়।"
                descriptionEn="Master control center for storefront design & copy, free-delivery and escrow thresholds, Maintenance Mode (On/Off), encrypted API key vault, email alerts, and SHA-256 backups."
                whereItWorksBn="১. স্টোর ডিজাইন ও কনটেন্ট: হোমপেজ ব্যানার, ঘোষণা ও কন্টাক্ট পেজ এডিট করে। ২. ব্র্যান্ডিং, কুরিয়ার ও ইমেইল: বিকাশ নম্বর, ফ্রি ডেলিভারি সীমা, মেইনটেন্যান্স সুইচ ও ইমেইল অ্যালার্ট সেট করে। ৩. ক্রেডেনশিয়াল ভল্ট: ইমেইল, WhatsApp Cloud ও Google Sheets API Key AES-256-GCM এনক্রিপশনে সেভ করে (কুরিয়ার API রয়েছে Courier Profiles-এ)। ৪. ক্রন জবস ও ব্যাকআপ: শিডিউলড জব রান ও পূর্ণ JSON ব্যাকআপ তৈরি করে।"
                whereItWorksEn="1. Store Design & Content: edits storefront banners, announcements, and About/Contact copy. 2. Branding, Courier & Email: sets bKash number, free-delivery threshold, Maintenance Mode, and email alerts. 3. Credential Vault: stores encrypted email, WhatsApp Cloud, and Google Sheets secrets (courier APIs live in Courier Profiles). 4. Cron Jobs & Backups: runs background jobs and creates SHA-256 backups."
                onOffBehaviorBn="• 'মেইনটেন্যান্স মোড সক্রিয় করুন' অন (On) করলে স্টোরফ্রন্টে মেইনটেন্যান্স ব্যানার দেখাবে ও নতুন অর্ডার সাময়িক বন্ধ থাকবে; অফ (Off) করলে স্টোরফ্রন্ট স্বাভাবিক লাইভ থাকবে। • 'অর্ডার আপডেট ইমেইল চালু রাখুন' অন (On) করলে টিক দেওয়া ইভেন্টগুলোতে স্বয়ংক্রিয়ভাবে অ্যাডমিন ইমেইলে অ্যালার্ট যাবে।"
                onOffBehaviorEn="• Turning On 'Enable Maintenance Mode' activates the storefront maintenance state; turning it Off keeps the storefront live. • Turning On 'Enable order update emails' sends automated emails for checked order events."
                impactBn="ওয়েবসাইটের লাইভ উপস্থিতি, কুরিয়ার ও ইমেইল ইন্টিগ্রেশন এবং ডিজাস্টার রিকভারি নিরাপত্তায় সরাসরি প্রভাব ফেলে।"
                impactEn="Directly governs storefront availability, external integrations, and disaster recovery safety."
              />
              <Badge status={maintenanceMode ? 'danger' : 'success'}>
                {maintenanceMode
                  ? t('মেইনটেন্যান্স চালু', 'Maintenance ON')
                  : t('মেইনটেন্যান্স বন্ধ', 'Maintenance off')}
              </Badge>
            </div>
            <p className="text-xs text-muted mt-1 max-w-2xl">
              {t(
                'স্টোর ডিজাইন ও পেজ কনটেন্ট, ব্র্যান্ডিং ও কুরিয়ার ডিফল্ট, মাস্কড ইন্টিগ্রেশন ভল্ট, ইমেইল অ্যালার্ট, ক্রন জব ও SHA-256 ব্যাকআপ পরিচালনা।',
                'Manage storefront design & content, branding & courier defaults, masked credential vault, email alerts, cron jobs, and SHA-256 backups.'
              )}
            </p>
          </div>
        </div>
      </div>

      {/* 2. Control Center Status KPI Strip */}
      <div className="control-center__stats grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 border border-border rounded-[var(--radius-md)] bg-surface space-y-1">
          <span className="text-xs text-muted">{t('স্টোরফ্রন্ট অবস্থা', 'Storefront Status')}</span>
          <p
            className={`text-base font-bold ${
              maintenanceMode
                ? 'text-rose-700 dark:text-rose-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {maintenanceMode ? t('মেইনটেন্যান্স মোড', 'Maintenance Mode') : t('মেইনটেন্যান্স বন্ধ', 'Maintenance off')}
          </p>
          <p className="text-[11px] font-mono text-muted tabular-nums">
            {t('ফ্রি ডেলিভারি:', 'Free del:')} ৳{freeDeliveryTaka || 0} · {escrowHoldDays}d Escrow
          </p>
        </div>

        <div className="p-4 border border-border rounded-[var(--radius-md)] bg-surface space-y-1">
          <span className="text-xs text-muted">{t('ক্রেডেনশিয়াল ভল্ট', 'Credential Vault')}</span>
          <p className="text-base font-bold font-mono text-ink tabular-nums">
            {configuredCredCount} / {maskedCredentials.length} {t('কনফিগার্ড', 'Configured')}
          </p>
          <p className="text-[11px] text-muted">
            {t('AES-256-GCM সার্ভার-সাইড মাস্কড', 'Server-side masked secrets')}
          </p>
        </div>

        <div className="p-4 border border-border rounded-[var(--radius-md)] bg-surface space-y-1">
          <span className="text-xs text-muted">{t('ইমেইল চ্যানেল (Resend · Brevo)', 'Email Channel (Resend · Brevo)')}</span>
          <p
            className={`text-base font-bold ${
              notificationEmail?.resendKeyConfigured || notificationEmail?.brevoKeyConfigured
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {t('প্রাইমারি:', 'Primary:')}{' '}
            {notificationEmail?.primaryProvider === 'brevo' ? 'Brevo' : 'Resend'}
          </p>
          <p className="text-[11px] text-muted">
            Resend: {notificationEmail?.resendKeyConfigured ? t('কী আছে', 'Key set') : t('নেই', 'None')}
            {' · '}
            Brevo: {notificationEmail?.brevoKeyConfigured ? t('কী আছে', 'Key set') : t('নেই', 'None')}
          </p>
        </div>

        <div className="p-4 border border-border rounded-[var(--radius-md)] bg-surface space-y-1">
          <span className="text-xs text-muted">{t('ক্রন ও ব্যাকআপ', 'Cron & Backups')}</span>
          <p className="text-base font-bold font-mono text-ink tabular-nums">
            {scheduledJobs.length} {t('জব', 'Jobs')} · {backupSnapshots.length} {t('স্ন্যাপশট', 'Snapshots')}
          </p>
          <p className="text-[11px] text-muted">
            {t('স্ন্যাপশটে SHA-256 চেকসাম থাকে', 'Snapshots include SHA-256 checksums')}
          </p>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`px-4 py-3 border rounded-[var(--radius-md)] bg-surface flex items-center justify-between gap-2 text-xs font-medium ${
            feedback.type === 'success'
              ? 'border-success text-success'
              : 'border-danger text-danger'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline cursor-pointer text-ink shrink-0"
          >
            {t('বন্ধ করুন', 'Dismiss')}
          </button>
        </div>
      )}

      {/* 3. Clean Underline Sub-Navigation */}
      <div
        role="tablist"
        aria-label={t('কন্ট্রোল সেন্টার সেকশন', 'Control center sections')}
        className="control-center__tabs flex items-center gap-2 overflow-x-auto"
      >
        {(
          [
            {
              key: 'storefront' as const,
              icon: Palette,
              labelBn: '১. স্টোর ডিজাইন ও কনটেন্ট',
              labelEn: '1. Store Design & Content',
            },
            {
              key: 'about_cms' as const,
              icon: BookOpen,
              labelBn: '২. আমাদের পরিচিতি, ছবি ও ভেন্ডর',
              labelEn: '2. About Page, Gallery & Vendors',
            },
            {
              key: 'operations' as const,
              icon: Settings,
              labelBn: '৩. ব্র্যান্ডিং, কুরিয়ার ও ইমেইল',
              labelEn: '3. Branding, Courier & Email',
            },
            {
              key: 'vault' as const,
              icon: KeyRound,
              labelBn: `৪. ক্রেডেনশিয়াল ভল্ট (${configuredCredCount}/${maskedCredentials.length})`,
              labelEn: `4. Credential Vault (${configuredCredCount}/${maskedCredentials.length})`,
            },
            {
              key: 'jobs_backups' as const,
              icon: Clock3,
              labelBn: `৫. ক্রন জবস ও ব্যাকআপ (${scheduledJobs.length})`,
              labelEn: `5. Cron Jobs & Backups (${scheduledJobs.length})`,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = controlSubTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setControlSubTab(tab.key)}
              className={`control-center__tab min-h-[44px] px-4 py-2 text-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer inline-flex items-center gap-2 ${
                active ? 'is-active font-semibold' : 'text-muted font-medium'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{bn ? tab.labelBn : tab.labelEn}</span>
            </button>
          );
        })}
      </div>

      {/* SUB-TAB 1: STORE DESIGN & CONTENT */}
      <div hidden={controlSubTab !== 'storefront'}>
        <StorefrontContentPanel
          siteSettings={siteSettings}
          onRefresh={onRefreshWorkspace}
          onOpenAboutStudio={() => setControlSubTab('about_cms')}
        />
      </div>

      {/* SUB-TAB 2: DEDICATED ABOUT PAGE, GALLERY (MAX 20), HISTORY & VENDORS STUDIO */}
      <div hidden={controlSubTab !== 'about_cms'}>
        <AboutPageCmsPanel
          siteSettings={siteSettings}
          platformVendors={platformVendors}
          onRefresh={onRefreshWorkspace}
          locale={locale}
        />
      </div>

      {/* SUB-TAB 2: BRANDING, COURIER DEFAULTS, THRESHOLDS & EMAIL ALERTS */}
      {controlSubTab === 'operations' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Dynamic Branding, Financial Thresholds, Courier StoreName & Maintenance Mode */}
          <Card
            surface="surface"
            padding="md"
            className="lg:col-span-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <h2 className="text-sm font-bold text-ink flex items-center gap-2">
                <Settings className="w-4 h-4 text-muted" aria-hidden="true" />
                <span>
                  {t(
                    'ডায়নামিক ব্র্যান্ডিং, কুরিয়ার ডিফল্ট ও থ্রেশহোল্ড',
                    'Dynamic Branding, Courier Defaults & Thresholds'
                  )}
                </span>
                <FunctionInfoBadge
                  locale={locale}
                  titleBn="ফ্রি ডেলিভারি সীমা, এসক্রো হোল্ড ও কুরিয়ার ডিফল্ট"
                  titleEn="Free Delivery Threshold, Escrow Hold & Courier Defaults"
                  descriptionBn="চেকআউটে স্বয়ংক্রিয় ফ্রি ডেলিভারির ন্যূনতম অর্ডার মূল্য, ডেলিভারির পর ভেন্ডর এসক্রো হোল্ডের দিনসংখ্যা এবং ম্যানুয়াল বিকাশ ও কুরিয়ার প্রেরকের ডিফল্ট তথ্য নির্ধারণ করে।"
                  descriptionEn="Configures checkout free-delivery threshold, post-delivery vendor escrow hold days, manual bKash merchant number, and courier sender defaults."
                  whereItWorksBn="স্টোরফ্রন্ট কার্ট/চেকআউট, ভেন্ডর এসক্রো ম্যাচুরিটি এবং প্রিন্ট/বাল্ক কুরিয়ার CSV-এ সরাসরি ব্যবহৃত হয়।"
                  whereItWorksEn="Applied directly across storefront cart/checkout, vendor escrow maturity, and courier bulk CSV / print slips."
                  impactBn="চেকআউট ডেলিভারি চার্জ ও ভেন্ডর পেআউট রিলিজের সময়সূচি নিয়ন্ত্রণ করে।"
                  impactEn="Controls checkout delivery pricing and vendor payout release timing."
                />
              </h2>
              <Badge status={maintenanceMode ? 'danger' : 'success'}>
                {maintenanceMode ? t('মেইনটেন্যান্স চালু', 'Maintenance ON') : t('স্টোরফ্রন্ট লাইভ', 'Storefront Live')}
              </Badge>
            </div>
            <form onSubmit={handleSaveBranding} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label={t('বিকাশ মার্চেন্ট নম্বর *', 'bKash Merchant Number *')}
                  value={bkashManualNumber}
                  onChange={(e) => setBkashManualNumber(e.target.value)}
                  required
                />
                <Input
                  label={t('Pathao ডিফল্ট StoreName *', 'Pathao Default StoreName *')}
                  value={pathaoDefaultStoreName}
                  onChange={(e) => setPathaoDefaultStoreName(e.target.value)}
                  placeholder="Panchabindu Store"
                  required
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Input
                  label={t('ফ্রি ডেলিভারি থ্রেশহোল্ড (BDT)', 'Free Delivery Threshold (BDT)')}
                  type="number"
                  min={0}
                  step="0.01"
                  value={freeDeliveryTaka}
                  onChange={(e) => setFreeDeliveryTaka(e.target.value)}
                />
                <Input
                  label={t('এসক্রো হোল্ড পিরিয়ড (দিন)', 'Escrow Hold Period (Days)')}
                  type="number"
                  value={escrowHoldDays}
                  onChange={(e) => setEscrowHoldDays(e.target.value)}
                />
                <Input
                  id="control-vat-margin-pct"
                  label={t('মার্জিন ভ্যাট হার (% · 0–25)', 'Margin VAT Rate (% · 0–25)')}
                  type="number"
                  min={0}
                  max={25}
                  step="0.01"
                  value={vatMarginPctInput}
                  onChange={(e) => setVatMarginPctInput(e.target.value)}
                />
              </div>
              <div className="border-t border-border pt-3 space-y-3">
                <p className="font-bold text-ink text-xs">
                  {t(
                    'কুরিয়ার প্রেরক ও ডাক বিভাগ ডিফল্ট (Pathao / Steadfast / BD Post)',
                    'Courier Sender & BD Post Defaults (Pathao / Steadfast / BD Post)'
                  )}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label={t('প্রেরকের নাম (Sender Name)', 'Sender Name')}
                    value={courierSenderNameBn}
                    onChange={(e) => setCourierSenderNameBn(e.target.value)}
                  />
                  <Input
                    label={t('প্রেরকের ফোন (Sender Phone)', 'Sender Phone')}
                    value={courierSenderPhone}
                    onChange={(e) => setCourierSenderPhone(e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <Input
                      label={t('প্রেরকের রিটার্ন ঠিকানা', 'Sender Return Address')}
                      value={courierSenderAddressBn}
                      onChange={(e) => setCourierSenderAddressBn(e.target.value)}
                    />
                  </div>
                  <Input
                    label={t('পোস্টকোড', 'Post Code')}
                    value={courierSenderPostCode}
                    onChange={(e) => setCourierSenderPostCode(e.target.value)}
                    maxLength={4}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="control-pathao-item-type"
                      className="block font-medium text-ink mb-1.5"
                    >
                      {t('Pathao ডিফল্ট ItemType', 'Pathao Default ItemType')}
                    </label>
                    <select
                      id="control-pathao-item-type"
                      value={pathaoDefaultItemType}
                      onChange={(e) =>
                        setPathaoDefaultItemType(
                          e.target.value as 'parcel' | 'document' | 'fragile'
                        )
                      }
                      className="w-full min-h-[44px] px-3 rounded-[var(--radius-sm)] border border-border bg-bg text-ink text-base md:text-xs"
                    >
                      <option value="parcel">parcel</option>
                      <option value="document">document</option>
                      <option value="fragile">fragile</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="control-bd-post-service"
                      className="block font-medium text-ink mb-1.5"
                    >
                      {t('BD Post ডিফল্ট সার্ভিস', 'BD Post Default Service')}
                    </label>
                    <select
                      id="control-bd-post-service"
                      value={defaultBdPostServiceType}
                      onChange={(e) =>
                        setDefaultBdPostServiceType(
                          e.target.value as
                            | 'gep'
                            | 'ems'
                            | 'vpp_cod'
                            | 'registered_parcel'
                        )
                      }
                      className="w-full min-h-[44px] px-3 rounded-[var(--radius-sm)] border border-border bg-bg text-ink text-base md:text-xs"
                    >
                      <option value="vpp_cod">VPP / COD</option>
                      <option value="gep">GEP</option>
                      <option value="ems">EMS</option>
                      <option value="registered_parcel">Registered Parcel</option>
                    </select>
                  </div>
                </div>
              </div>
              <label className="flex items-center gap-2.5 min-h-[44px] px-3 py-2 rounded-[var(--radius-sm)] border border-border bg-bg cursor-pointer">
                <input
                  type="checkbox"
                  className="w-4 h-4"
                  checked={maintenanceMode}
                  onChange={(e) => setMaintenanceMode(e.target.checked)}
                />
                <span className="font-semibold text-ink">
                  {t(
                    'মেইনটেন্যান্স মোড সক্রিয় করুন (Storefront Maintenance Banner)',
                    'Enable Maintenance Mode (Storefront Maintenance Banner)'
                  )}
                </span>
                <FunctionInfoBadge
                  locale={locale}
                  titleBn="স্টোরফ্রন্ট মেইনটেন্যান্স মোড সুইচ (On / Off)"
                  titleEn="Storefront Maintenance Mode Switch (On / Off)"
                  descriptionBn="ওয়েবসাইটে বড় কোনো আপডেট বা রক্ষণাবেক্ষণের সময় কাস্টমারদের মেইনটেন্যান্স বার্তা দেখানোর সুইচ।"
                  descriptionEn="Toggles storefront maintenance banner and maintenance state during major updates."
                  whereItWorksBn="কন্ট্রোল সেন্টারের 'ব্র্যান্ডিং, কুরিয়ার ও ইমেইল' ট্যাবে এবং পাবলিক স্টোরফ্রন্টের হেডার/চেকআউটে কাজ করে।"
                  whereItWorksEn="Operates in Control Center → Branding & Courier and directly updates the public storefront."
                  onOffBehaviorBn="• টিক দিয়ে (On) সেভ করলে স্টোরফ্রন্টে 'মেইনটেন্যান্স চালু' ব্যাজ ও নোটিশ সক্রিয় হবে। • টিক তুলে (Off) সেভ করলে স্টোরফ্রন্ট সাথে সাথে স্বাভাবিক লাইভ মোডে ফিরে যাবে।"
                  onOffBehaviorEn="• Checking (On) and saving activates the maintenance banner on the storefront. • Unchecking (Off) and saving restores normal live storefront mode."
                  impactBn="কাস্টমারদের কাছে স্টোরের বর্তমান অবস্থা স্পষ্ট রাখে।"
                  impactEn="Communicates live store availability to customers."
                />
              </label>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={savingSettings} isLoading={savingSettings}
                className="w-full"
              >
                {savingSettings
                  ? t('সংরক্ষণ হচ্ছে...', 'Saving...')
                  : t(
                      'ব্র্যান্ডিং, কুরিয়ার ও থ্রেশহোল্ড সেভ করুন',
                      'Save Branding, Courier & Thresholds'
                    )}
              </Button>
            </form>
          </Card>

          <OwnerNotificationsPanel locale={locale} onConfigured={setOwnerAlertsConfigured} />
          {/* Email Channel Routing (Resend & Brevo Primary -> Fallback), API Keys & Detailed Delivery History */}
          <div
            data-focus-target={focusTargetAttr('section', 'email-settings')}
            className="lg:col-span-6"
          >
          <Card surface="surface" padding="md" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
              <h2 className="text-sm font-bold text-ink flex items-center gap-2">
                <Mail className="w-4 h-4 text-muted" aria-hidden="true" />
                <span>
                  {t(
                    'ইমেইল প্রোভাইডার ও ফলব্যাক কন্ট্রোল (Resend · Brevo)',
                    'Email Providers & Fallback Control (Resend · Brevo)'
                  )}
                </span>
              </h2>
              <Badge
                status={
                  notificationEmail?.resendKeyConfigured || notificationEmail?.brevoKeyConfigured
                    ? 'success'
                    : 'warning'
                }
              >
                {t('প্রাইমারি:', 'Primary:')}{' '}
                {primaryEmailProviderInput === 'brevo' ? 'Brevo' : 'Resend'}
                {' · '}
                {emailFallbackEnabledInput
                  ? t('ফলব্যাক চালু', 'Fallback ON')
                  : t('ফলব্যাক বন্ধ', 'Fallback OFF')}
              </Badge>
            </div>

            {ownerAlertsConfigured && (
              <p className="text-xs text-muted rounded-[var(--radius-sm)] border border-border bg-bg px-3 py-2">
                {t(
                  'মালিকের সতর্কতা (Owner Alerts) চালু থাকায় ইভেন্ট ও প্রাপক উপরের কার্ড থেকে নিয়ন্ত্রিত হয়। Resend বনাম Brevo প্রাইমারি/ফলব্যাক রাউটিং, API কী এবং টেস্ট এখানেই নিয়ন্ত্রণ করুন।',
                  'Owner Alerts manages recipients and schedules above. Configure Resend vs Brevo Primary/Fallback routing, API keys, and direct tests right here.'
                )}
              </p>
            )}

            <form onSubmit={handleSaveNotificationEmail} className="space-y-3.5 text-xs">
              {/* Primary -> Fallback Routing Box */}
              <div className="rounded-[var(--radius-md)] border border-border bg-bg p-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-ink flex items-center gap-1.5">
                    <ArrowLeftRight className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
                    <span>
                      {t('ইমেইল চ্যানেল রাউটিং (এক সময়ে শুধু ১টি সক্রিয়)', 'Email Channel Routing (Single Active at a Time)')}
                    </span>
                  </p>
                  <span className="text-[11px] text-muted">
                    {t(
                      `সক্রিয় প্রাইমারি: ${primaryEmailProviderInput === 'brevo' ? 'Brevo' : 'Resend'} → ফলব্যাক: ${primaryEmailProviderInput === 'brevo' ? 'Resend' : 'Brevo'}`,
                      `Primary: ${primaryEmailProviderInput === 'brevo' ? 'Brevo' : 'Resend'} → Fallback: ${primaryEmailProviderInput === 'brevo' ? 'Resend' : 'Brevo'}`
                    )}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="flex items-center justify-between gap-2 min-h-[44px] px-3 py-2 rounded-[var(--radius-sm)] border border-border bg-surface cursor-pointer">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        className="w-4 h-4"
                        checked={resendEnabledInput}
                        onChange={(e) => setResendEnabledInput(e.target.checked)}
                      />
                      <span className="font-semibold text-ink">Resend</span>
                    </span>
                    <Badge status={notificationEmail?.resendKeyConfigured ? 'success' : 'warning'}>
                      {notificationEmail?.resendKeyConfigured ? t('কী আছে', 'Key set') : t('কী নেই', 'No key')}
                    </Badge>
                  </label>

                  <label className="flex items-center justify-between gap-2 min-h-[44px] px-3 py-2 rounded-[var(--radius-sm)] border border-border bg-surface cursor-pointer">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        className="w-4 h-4"
                        checked={brevoEnabledInput}
                        onChange={(e) => setBrevoEnabledInput(e.target.checked)}
                      />
                      <span className="font-semibold text-ink">Brevo</span>
                    </span>
                    <Badge status={notificationEmail?.brevoKeyConfigured ? 'success' : 'warning'}>
                      {notificationEmail?.brevoKeyConfigured ? t('কী আছে', 'Key set') : t('কী নেই', 'No key')}
                    </Badge>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                  <div>
                    <label
                      htmlFor="email-primary-provider"
                      className="block font-medium text-ink mb-1"
                    >
                      {t('প্রাইমারি ইমেইল প্রোভাইডার', 'Primary Email Provider')}
                    </label>
                    <select
                      id="email-primary-provider"
                      value={primaryEmailProviderInput}
                      onChange={(e) =>
                        setPrimaryEmailProviderInput(
                          e.target.value === 'brevo' ? 'brevo' : 'resend'
                        )
                      }
                      className="w-full min-h-[40px] px-3 rounded-[var(--radius-sm)] border border-border bg-surface text-ink text-xs"
                    >
                      <option value="resend">
                        {t('Resend (প্রাইমারি) → Brevo (ফলব্যাক)', 'Resend (Primary) → Brevo (Fallback)')}
                      </option>
                      <option value="brevo">
                        {t('Brevo (প্রাইমারি) → Resend (ফলব্যাক)', 'Brevo (Primary) → Resend (Fallback)')}
                      </option>
                    </select>
                  </div>

                  <label className="flex items-center gap-2 min-h-[40px] px-3 rounded-[var(--radius-sm)] border border-border bg-surface cursor-pointer">
                    <input
                      type="checkbox"
                      className="w-4 h-4"
                      checked={emailFallbackEnabledInput}
                      onChange={(e) => setEmailFallbackEnabledInput(e.target.checked)}
                    />
                    <span className="text-ink font-medium">
                      {t('প্রাইমারি ব্যর্থ হলে অটো-ফলব্যাক', 'Auto-fallback if Primary fails')}
                    </span>
                  </label>
                </div>
                <p className="text-[11px] text-muted">
                  {t(
                    'প্রাইমারি সফল হলে ফলব্যাক কখনোই চলবে না (ডুপ্লিকেট ইমেইল যাবে না)। শুধু API এরর, টাইমআউট বা প্রাইমারি বন্ধ থাকলে স্বয়ংক্রিয়ভাবে ফলব্যাক চেষ্টা করবে।',
                    'Fallback never fires when Primary succeeds (zero duplicate emails). It triggers only on API error, timeout, or if Primary is disabled/unconfigured.'
                  )}
                </p>
              </div>

              {!ownerAlertsConfigured && (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <Input
                      label={t('অ্যাডমিন ইমেইল (অ্যালার্ট কোথায় যাবে)', 'Admin Email (Recipient)')}
                      type="email"
                      value={emailAdminInput}
                      onChange={(e) => setEmailAdminInput(e.target.value)}
                      placeholder="owner@yourdomain.com"
                    />
                    <Input
                      label={t('প্রেরক ইমেইল (ভেরিফাইড সেন্ডার)', 'From Email (Verified Sender)')}
                      type="email"
                      value={emailFromInput}
                      onChange={(e) => setEmailFromInput(e.target.value)}
                      placeholder="orders@yourdomain.com"
                    />
                  </div>

                  <label className="flex items-center gap-2.5 min-h-[44px] px-3 py-2 rounded-[var(--radius-sm)] border border-border bg-bg text-ink font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      className="w-4 h-4"
                      checked={emailEnabledInput}
                      onChange={(e) => setEmailEnabledInput(e.target.checked)}
                    />
                    <span>{t('অর্ডার ও কার্ট আপডেট ইমেইল চালু রাখুন', 'Enable order & cart update emails')}</span>
                    <FunctionInfoBadge
                      locale={locale}
                      titleBn="অ্যাডমিন ইমেইল অ্যালার্ট ও প্রাইমারি/ফলব্যাক সুইচ"
                      titleEn="Admin Email Alert & Primary/Fallback Switches"
                      descriptionBn="অর্ডার কনফার্ম, প্যাকিং, শিপমেন্ট, ডেলিভারি, রিটার্ন বা কার্ট অ্যাবানডনমেন্টে Resend/Brevo দিয়ে অ্যাডমিনের ইমেইলে অ্যালার্ট পাঠায়।"
                      descriptionEn="Sends automated emails via Resend/Brevo (strict Primary → Fallback) for checked lifecycle events."
                      whereItWorksBn="কন্ট্রোল সেন্টারের ইমেইল কার্ড এবং অর্ডার/অ্যালার্ট ইঞ্জিনে কাজ করে।"
                      whereItWorksEn="Operates in Control Center and hooks into order & alert engines."
                      onOffBehaviorBn="• মূল সুইচ অন (On) থাকলে টিক দেওয়া ইভেন্টে প্রাইমারি প্রোভাইডার দিয়ে ইমেইল যাবে; ব্যর্থ হলে ফলব্যাক চলবে। • অফ (Off) থাকলে ইমেইল বন্ধ থাকবে।"
                      onOffBehaviorEn="• When On, checked events dispatch via Primary and auto-fallback on failure. • When Off, automatic emails stop."
                      impactBn="কোনো একটি ইমেইল সার্ভিস ডাউন থাকলেও অ্যালার্ট ডেলিভারি সচল রাখে।"
                      impactEn="Keeps critical order notifications delivering even if one provider has an outage."
                    />
                  </label>

                  <fieldset className="space-y-2">
                    <legend className="font-medium text-ink">
                      {t('কোন কোন ইভেন্টে ইমেইল যাবে', 'Trigger events')}
                    </legend>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {NOTIFICATION_EMAIL_EVENT_OPTIONS.map((option) => (
                        <label
                          key={option.key}
                          className="flex items-center gap-2 min-h-[40px] px-2.5 rounded-[var(--radius-sm)] border border-border bg-bg cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            className="w-4 h-4"
                            checked={emailEventInputs[option.key] !== false}
                            onChange={(e) =>
                              setEmailEventInputs((prev) => ({
                                ...prev,
                                [option.key]: e.target.checked,
                              }))
                            }
                          />
                          <span className="text-ink">{bn ? option.bn : option.en}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                </>
              )}

              <div className="flex flex-wrap gap-2">
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={savingEmailSettings}
                  isLoading={savingEmailSettings}
                >
                  {t('ইমেইল রাউটিং ও সেটিংস সংরক্ষণ', 'Save Email Routing & Settings')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={testingEmailMode !== null}
                  isLoading={testingEmailMode === 'auto'}
                  leftIcon={<Send className="w-3.5 h-3.5" aria-hidden="true" />}
                  onClick={() => void handleSendTestEmail('auto')}
                >
                  {t('টেস্ট (প্রাইমারি → ফলব্যাক)', 'Test Primary → Fallback')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={testingEmailMode !== null || !notificationEmail?.resendKeyConfigured}
                  isLoading={testingEmailMode === 'resend'}
                  onClick={() => void handleSendTestEmail('resend')}
                >
                  {t('টেস্ট Resend', 'Test Resend')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={testingEmailMode !== null || !notificationEmail?.brevoKeyConfigured}
                  isLoading={testingEmailMode === 'brevo'}
                  onClick={() => void handleSendTestEmail('brevo')}
                >
                  {t('টেস্ট Brevo', 'Test Brevo')}
                </Button>
              </div>
            </form>

            {/* Centralized Encrypted API Keys for Resend & Brevo (Credential Vault) */}
            <div className="border-t border-border pt-3 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-border bg-bg p-3">
                <div className="min-w-0 space-y-0.5">
                  <p className="font-semibold text-ink flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-muted shrink-0" aria-hidden="true" />
                    <span>{t('Resend API কী (ক্রেডেনশিয়াল ভল্ট)', 'Resend API Key (Credential Vault)')}</span>
                  </p>
                  <p className="font-mono text-[11px] text-muted">
                    {maskedCredentials.find((c) => c.keyName === 'RESEND_API_KEY')?.maskedPreview ||
                      (notificationEmail?.resendKeyConfigured
                        ? t('এনক্রিপ্টেড ভল্টে সংরক্ষিত', 'Saved in encrypted vault')
                        : t('এখনো সেট করা হয়নি', 'Not configured yet'))}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-[44px]"
                  onClick={() => {
                    setSelectedCredKey('RESEND_API_KEY');
                    setControlSubTab('vault');
                  }}
                >
                  {t('ভল্টে Resend API কী পরিচালনা করুন', 'Manage Resend API Key in Credential Vault')}
                </Button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-border bg-bg p-3">
                <div className="min-w-0 space-y-0.5">
                  <p className="font-semibold text-ink flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-muted shrink-0" aria-hidden="true" />
                    <span>{t('Brevo API কী (ক্রেডেনশিয়াল ভল্ট)', 'Brevo API Key (Credential Vault)')}</span>
                  </p>
                  <p className="font-mono text-[11px] text-muted">
                    {maskedCredentials.find((c) => c.keyName === 'BREVO_API_KEY')?.maskedPreview ||
                      (notificationEmail?.brevoKeyConfigured
                        ? t('এনক্রিপ্টেড ভল্টে সংরক্ষিত', 'Saved in encrypted vault')
                        : t('এখনো সেট করা হয়নি', 'Not configured yet'))}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-[44px]"
                  onClick={() => {
                    setSelectedCredKey('BREVO_API_KEY');
                    setControlSubTab('vault');
                  }}
                >
                  {t('ভল্টে Brevo API কী পরিচালনা করুন', 'Manage Brevo API Key in Credential Vault')}
                </Button>
              </div>

              <p className="text-[11px] text-muted leading-relaxed">
                {t(
                  'Resend (resend.com → Domains) এবং Brevo (app.brevo.com → SMTP & API) থেকে ভেরিফাইড সেন্ডার ও API কী নিন। সব গোপন API কী শুধুমাত্র ক্রেডেনশিয়াল ভল্টে AES-256-GCM এনক্রিপশনে সংরক্ষিত থাকে; ব্রাউজারে কখনোই মূল মান ফেরত আসে না।',
                  'Verify your sender in Resend (Domains) and Brevo (SMTP & API) before configuring keys. All secret API keys are managed solely inside the Credential Vault with AES-256-GCM encryption; raw values are never returned to the browser.'
                )}
              </p>
            </div>

            {/* Detailed Email Delivery & Fallback History */}
            <div className="border-t border-border pt-3 text-xs space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-ink">
                  {t('সম্পূর্ণ ইমেইল ডেলিভারি ও ফলব্যাক ইতিহাস', 'Email Delivery & Fallback History')}
                  <span className="ml-1.5 font-mono text-[11px] text-muted">
                    ({notificationEmailLogs.length})
                  </span>
                </p>
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      ['all', t('সব', 'All')],
                      ['sent', t('সফল', 'Sent')],
                      ['failed', t('ব্যর্থ', 'Failed')],
                      ['fallback', t('ফলব্যাক', 'Fallback')],
                      ['resend', 'Resend'],
                      ['brevo', 'Brevo'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setEmailLogFilter(key)}
                      className={`px-2 py-1 rounded-[var(--radius-sm)] text-[11px] border transition-colors cursor-pointer ${
                        emailLogFilter === key
                          ? 'bg-ink text-bg border-ink font-semibold'
                          : 'bg-bg text-muted border-border hover:text-ink'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {(() => {
                const filtered = notificationEmailLogs.filter((entry) => {
                  if (emailLogFilter === 'sent') return entry.status === 'sent';
                  if (emailLogFilter === 'failed') return entry.status === 'failed';
                  if (emailLogFilter === 'fallback') return entry.fallbackUsed === true;
                  if (emailLogFilter === 'resend') return entry.providerUsed === 'resend';
                  if (emailLogFilter === 'brevo') return entry.providerUsed === 'brevo';
                  return true;
                });

                if (filtered.length === 0) {
                  return (
                    <p className="text-muted text-[11px]">
                      {t('এই ফিল্টারে কোনো ইমেইল লগ নেই।', 'No email logs match this filter.')}
                    </p>
                  );
                }

                return (
                  <ul className="divide-y divide-border border border-border rounded-[var(--radius-sm)] bg-bg max-h-[380px] overflow-y-auto">
                    {filtered.map((entry) => {
                      const expanded = expandedEmailLogId === entry.id;
                      const usedName =
                        entry.providerUsed === 'brevo'
                          ? 'Brevo'
                          : entry.providerUsed === 'resend'
                          ? 'Resend'
                          : '—';
                      return (
                        <li
                          key={entry.id}
                          data-focus-target={focusTargetAttr('email_log', entry.id)}
                          className="p-2.5 space-y-1.5"
                        >
                          <button
                            type="button"
                            aria-expanded={expanded}
                            onClick={() => setExpandedEmailLogId(expanded ? null : entry.id)}
                            className="w-full text-left flex flex-wrap items-start justify-between gap-2 cursor-pointer"
                          >
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <ChevronDown
                                  className={`w-3.5 h-3.5 text-muted shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`}
                                  aria-hidden="true"
                                />
                                <span className="font-semibold text-ink truncate">
                                  {entry.subject}
                                </span>
                              </div>
                              <p className="text-[11px] text-muted pl-5">
                                <span className="font-mono">{entry.orderNo}</span> · {entry.eventKey} ·{' '}
                                {entry.recipientMasked} ·{' '}
                                <span className="tabular-nums">
                                  {new Date(entry.createdAt).toLocaleString(bn ? 'bn-BD' : 'en-GB')}
                                </span>
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <Badge status="info">{usedName}</Badge>
                              {entry.fallbackUsed && (
                                <Badge status="warning">{t('ফলব্যাক', 'Fallback')}</Badge>
                              )}
                              <Badge status={entry.status === 'sent' ? 'success' : 'danger'}>
                                {entry.status === 'sent' ? t('পাঠানো', 'Sent') : t('ব্যর্থ', 'Failed')}
                              </Badge>
                            </div>
                          </button>

                          {entry.fallbackUsed && entry.primaryFailedReason && (
                            <p className="ml-5 px-2 py-1 rounded bg-amber-500/10 border border-amber-500/30 text-[11px] text-ink">
                              <strong>{t('ফলব্যাক কারণ:', 'Fallback reason:')}</strong>{' '}
                              {entry.primaryFailedReason}
                            </p>
                          )}

                          {entry.status === 'failed' && entry.errorEn && (
                            <p className="ml-5 text-[11px] text-danger break-words">{entry.errorEn}</p>
                          )}

                          {expanded && (
                            <div className="ml-5 mt-1.5 pt-2 border-t border-border space-y-1.5 text-[11px]">
                              <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted">
                                <span>
                                  {t('প্রাইমারি:', 'Primary:')}{' '}
                                  <strong className="text-ink">
                                    {entry.primaryProvider === 'brevo' ? 'Brevo' : 'Resend'}
                                  </strong>
                                </span>
                                <span>
                                  {t('ব্যবহৃত:', 'Used:')}{' '}
                                  <strong className="text-ink">{usedName}</strong>
                                </span>
                                {entry.messageId && (
                                  <span className="font-mono">ID: {entry.messageId}</span>
                                )}
                              </div>
                              {entry.attempts && entry.attempts.length > 0 && (
                                <ol className="space-y-1">
                                  {entry.attempts.map((att, idx) => (
                                    <li
                                      key={`${entry.id}-att-${idx}`}
                                      className="flex flex-wrap items-center gap-x-2 text-muted bg-surface px-2 py-1 rounded border border-border"
                                    >
                                      <span className="font-semibold text-ink uppercase text-[10px]">
                                        {att.role}
                                      </span>
                                      <span className="font-semibold text-ink">
                                        {att.provider === 'brevo' ? 'Brevo' : 'Resend'}
                                      </span>
                                      <span className={att.ok ? 'text-success' : 'text-danger'}>
                                        {att.ok ? 'OK' : 'FAIL'}
                                      </span>
                                      {att.httpStatus ? (
                                        <span className="font-mono">HTTP {att.httpStatus}</span>
                                      ) : null}
                                      <span className="font-mono tabular-nums">{att.durationMs}ms</span>
                                      {att.messageId && (
                                        <span className="font-mono">({att.messageId})</span>
                                      )}
                                      {att.errorEn && (
                                        <span className="text-danger break-words">· {att.errorEn}</span>
                                      )}
                                    </li>
                                  ))}
                                </ol>
                              )}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                );
              })()}
            </div>
          </Card>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: MASKED CREDENTIALS VAULT */}
      {controlSubTab === 'vault' && (
        <div className="space-y-4">
          <IntegrationSetupDirectory
            locale={locale === 'bn' ? 'bn' : 'en'}
            onNavigateSetup={onNavigateSetup}
          />
          <Card surface="surface" padding="md" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <div>
              <h2 className="text-sm font-bold text-ink flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-muted" aria-hidden="true" />
                <span>
                  {t(
                    'মাস্কড ইন্টিগ্রেশন ক্রেডেনশিয়াল ভল্ট (Server-Side Masked)',
                    'Masked Integration Credential Vault (Server-Side Masked)'
                  )}
                </span>
                <FunctionInfoBadge
                  locale={locale}
                  titleBn="সার্ভার-সাইড এনক্রিপ্টেড ক্রেডেনশিয়াল ভল্ট"
                  titleEn="Server-Side Encrypted Credential Vault"
                  descriptionBn="Resend, Brevo, WhatsApp Cloud ও Google Sheets API কী এক জায়গায় AES-256-GCM এনক্রিপ্ট করে সংরক্ষণ বা প্রত্যাহার করার কেন্দ্র। কুরিয়ার API কী এখন Courier Profiles-এ থাকে।"
                  descriptionEn="Central vault to store or revoke Resend, Brevo, WhatsApp Cloud, and Google Sheets secrets with AES-256-GCM encryption at rest. Courier API keys live in Courier Profiles."
                  whereItWorksBn="কন্ট্রোল সেন্টারের ক্রেডেনশিয়াল ভল্ট ট্যাবে কাজ করে; সংরক্ষিত কী কখনোই ব্রাউজারে প্লেইনটেক্সটে ফেরত পাঠানো হয় না।"
                  whereItWorksEn="Operates in Control Center → Credential Vault; saved secrets are never sent back to the browser in plaintext."
                  impactBn="সকল বাহ্যিক ইন্টিগ্রেশনের API কী নিরাপদে এক স্থান থেকে পরিচালনা নিশ্চিত করে।"
                  impactEn="Centralizes external integration secrets with zero raw key exposure in client state."
                />
              </h2>
              <p className="text-xs text-muted mt-0.5">
                {t(
                  'সমস্ত API কী ও সিক্রেট সার্ভারে এনক্রিপ্টেড থাকে; ব্রাউজারে কেবল মাস্কড প্রিভিউ প্রদর্শিত হয়।',
                  'All API keys and secrets are stored server-side; only masked previews are exposed to the browser.'
                )}
              </p>
            </div>
            <Badge status="info">
              <LocalizedText source="Zero Raw Key Exposure" area="admin" />
            </Badge>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs items-end p-3.5 rounded-[var(--radius-md)] border border-border bg-bg">
            <div className="sm:col-span-5">
              <label htmlFor="control-center-cred-key" className="block font-medium text-ink mb-1.5">
                {t('ইন্টিগ্রেশন কী নির্বাচন করুন', 'Select Integration Key')}
              </label>
              <select
                id="control-center-cred-key"
                value={selectedCredKey}
                onChange={(e) =>
                  setSelectedCredKey(e.target.value as IntegrationCredentialKey)
                }
                className="w-full min-h-[44px] px-3 rounded-[var(--radius-sm)] border border-border bg-surface text-ink font-mono text-base md:text-xs"
              >
                {maskedCredentials.map((c) => (
                  <option key={c.keyName} value={c.keyName}>
                    {c.keyName}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-4">
              <Input
                label={t('নতুন সিক্রেট টোকেন / API Key', 'New Secret Token / API Key')}
                type="password"
                value={rawSecretInput}
                onChange={(e) => setRawSecretInput(e.target.value)}
                placeholder={
                  selectedCredKey === 'RESEND_API_KEY'
                    ? 're_...'
                    : selectedCredKey === 'BREVO_API_KEY'
                      ? 'xkeysib-...'
                      : selectedCredKey === 'WHATSAPP_CLOUD_TOKEN'
                        ? 'EAAG...'
                        : selectedCredKey === 'GOOGLE_SHEETS_WEBHOOK_URL'
                          ? 'https://script.google.com/macros/s/.../exec'
                          : '••••••••'
                }
              />
            </div>
            <div className="sm:col-span-3 flex gap-2">
              <Button
                type="button"
                variant="primary"
                size="sm"
                className="flex-1"
                disabled={savingCred} isLoading={savingCred && credentialAction === 'save'}
                onClick={() => void handleSaveOrRevokeCredential('save')}
              >
                {t('সংরক্ষণ', 'Save')}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="flex-1"
                disabled={savingCred} isLoading={savingCred && credentialAction === 'revoke'}
                onClick={() => void handleSaveOrRevokeCredential('revoke')}
              >
                {t('প্রত্যাহার', 'Revoke')}
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {maskedCredentials.map((cred) => (
              <div
                key={cred.keyName}
                className="p-3.5 rounded-[var(--radius-md)] border border-border bg-bg flex flex-col justify-between gap-2.5"
              >
                <div className="space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-bold text-ink flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-muted shrink-0" aria-hidden="true" />
                      <span>{localizedField(cred, 'labelBn', locale)}</span>
                    </p>
                    <Badge status={cred.isConfigured ? 'success' : 'warning'}>
                      {localizedField(cred, 'statusBadgeBn', locale)}
                    </Badge>
                  </div>
                  <p className="font-mono text-[11px] text-muted">{cred.keyName}</p>
                  <p className="text-muted text-[11px] leading-relaxed">
                    {localizedField(cred, 'setupGuideBn', locale)}
                  </p>
                </div>
                <div className="pt-2 border-t border-border flex items-center justify-between gap-2">
                  <span className="text-[11px] text-muted">{t('মাস্কড মান:', 'Masked:')}</span>
                  <span className="font-mono text-ink bg-surface px-2 py-0.5 border border-border rounded-[var(--radius-sm)]">
                    {cred.maskedPreview}
                  </span>
                </div>
              </div>
            ))}
          </div>
          </Card>
          <Card surface="surface" padding="md" className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5 min-w-0">
              <p className="font-bold text-ink">
                {t(
                  'Phone SMS Gateway ও Third-Party SMS API এখন এক জায়গায় সেটআপ হয়',
                  'Phone SMS Gateway & Third-Party SMS API are configured in one place'
                )}
              </p>
              <p className="text-[11px] text-muted">
                {t(
                  'ডুপ্লিকেট ফর্ম এড়াতে Android SMS Gateway (Cloud/Private), SIM ও HTTP SMS সেটিংস সিআরএম ও মেসেজিং → মেসেজিং → SMS সেটআপ ট্যাবে সরানো হয়েছে।',
                  'To avoid duplicate forms, Android SMS Gateway (Cloud/Private), SIM, and HTTP SMS settings now live solely in CRM & Messaging → Messaging → SMS Setup.'
                )}
              </p>
            </div>
            {onNavigateSetup && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onNavigateSetup({ tab: 'messaging_hub', messagingSubTab: 'setup' })}
              >
                {t('SMS সেটআপ খুলুন', 'Open SMS Setup')}
              </Button>
            )}
          </Card>
          <Card surface="surface" padding="md" className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5 min-w-0">
              <p className="font-bold text-ink">
                {t(
                  'কুরিয়ার API কী ও ওয়েবহুক এখন এক জায়গায় সেটআপ হয়',
                  'Courier API keys & webhooks are configured in one place'
                )}
              </p>
              <p className="text-[11px] text-muted">
                {t(
                  'ডুপ্লিকেট ফর্ম এড়াতে Steadfast, Pathao, RedX, CarryBee, Paperfly ও eCourier-এর API ক্রেডেনশিয়াল ও ওয়েবহুক সিক্রেট শুধু Courier Command Center → Courier Profiles-এ থাকে।',
                  'To avoid duplicate settings, Steadfast, Pathao, RedX, CarryBee, Paperfly, and eCourier API credentials and webhook secrets live solely in Courier Command Center → Courier Profiles.'
                )}
              </p>
            </div>
            {onNavigateSetup && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onNavigateSetup({ tab: 'courier_360', courierTab: 'profiles' })}
              >
                {t('কুরিয়ার প্রোফাইলস খুলুন', 'Open Courier Profiles')}
              </Button>
            )}
          </Card>
        </div>
      )}

      {/* SUB-TAB 4: SCHEDULED CRON JOBS & SHA-256 BACKUPS */}
      {controlSubTab === 'jobs_backups' && (
        <div className="space-y-5">
          {/* Scheduled Cron Jobs Dashboard */}
          <Card surface="surface" padding="md" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
              <h2 className="text-sm font-bold text-ink flex items-center gap-2">
                <Clock3 className="w-4 h-4 text-muted" aria-hidden="true" />
                <span>
                  {t(
                    'শিডিউলড ব্যাকগ্রাউন্ড জবস ড্যাশবোর্ড (Scheduled Jobs & Manual Run)',
                    'Scheduled Background Jobs Dashboard'
                  )}
                </span>
              </h2>
              <Badge status="success">
                {scheduledJobs.length} {t('ক্রন জবস', 'Cron Jobs')}
              </Badge>
            </div>
            <p className="text-xs text-muted">{t('এই তালিকার সময়সূচি সবগুলো সার্ভারে সক্রিয় আছে বোঝায় না। লাইভ ট্রিগার: Vercel analytics-maintenance ও SMS gateway; GitHub uptime ও শর্তাধীন encrypted backup। অন্য জবগুলি সংযুক্ত না থাকলে Run Now ব্যর্থ দেখাবে।', 'Listed schedules are not proof of an active scheduler. Deployed triggers: Vercel analytics-maintenance and SMS gateway; GitHub uptime and conditional encrypted backup. Unwired jobs fail closed on Run Now.')}</p>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              {scheduledJobs.map((job) => (
                <div
                  key={job.jobKey}
                  className="p-3.5 border border-border rounded-[var(--radius-md)] bg-bg flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-bold text-ink">{localizedField(job, 'nameBn', locale)}</p>
                      <Badge status="info">{t('শিডিউলার অনিশ্চিত', 'Scheduler unverified')}</Badge>
                    </div>
                    <p className="text-muted text-[11px] leading-relaxed">
                      {localizedField(job, 'lastOutputBn', locale)}
                    </p>
                    <span className="text-[10px] font-mono text-muted">{job.scheduleCron} UTC · {t('নির্ধারিত (সংযোগ নিশ্চিত নয়)', 'Listed only (not verified)')}</span>
                  </div>
                  <div className="flex items-center justify-between pt-2.5 border-t border-border">
                    <span className="font-mono text-[11px] text-muted tabular-nums">
                      {job.lastRunAt
                        ? `Last: ${new Date(job.lastRunAt).toLocaleTimeString(bn ? 'bn-BD' : 'en-GB')}`
                        : t('এখনো রান হয়নি', 'Not run yet')}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled
                      onClick={() => void handleRunCronJobNow(job.jobKey)}
                      leftIcon={<Play className="w-3.5 h-3.5" aria-hidden="true" />}
                    >
                      {t('সংযুক্ত নয়', 'Not wired')}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          {/* Disaster Recovery & SHA-256 System Backup Snapshots */}
          <Card surface="surface" padding="md" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
              <div className="flex items-start gap-2">
                <Database className="w-4 h-4 text-muted mt-0.5" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-bold text-ink flex items-center gap-2">
                    <span>
                      {t(
                        'সিস্টেম ব্যাকআপ স্ন্যাপশট (SHA-256 চেকসাম)',
                        'System Backup Snapshots (SHA-256 Checksum)'
                      )}
                    </span>
                    <FunctionInfoBadge
                      locale={locale}
                      titleBn="স্ন্যাপশট ও কনফিগ ম্যানিফেস্ট বনাম পূর্ণ ডাটাবেস ব্যাকআপ"
                      titleEn="Snapshot & Config Manifest vs Full Encrypted Database Backup"
                      descriptionBn="পূর্ণ এনক্রিপ্টেড PostgreSQL ব্যাকআপ স্বয়ংক্রিয়ভাবে pg_dump + age দিয়ে তৈরি ও সংরক্ষিত হয়। এখানকার JSON এক্সপোর্টে কেবল অ-গোপন কনফিগারেশন, মাস্কড ক্রেডেনশিয়াল স্ট্যাটাস ও SHA-256 স্ন্যাপশট মেটাডেটা থাকে।"
                      descriptionEn="Full encrypted database backups run via automated pg_dump + age workflows. This JSON export contains only non-secret configuration, masked credential status, and SHA-256 snapshot metadata."
                      whereItWorksBn="কন্ট্রোল সেন্টারের 'ক্রন জবস ও ব্যাকআপ' ট্যাবে অখণ্ডতা যাচাই ও সেটিংস আর্কাইভের জন্য ব্যবহৃত হয়।"
                      whereItWorksEn="Used in Control Center → Cron Jobs & Backups for integrity verification and non-secret config archiving."
                      impactBn="সিস্টেমের অখণ্ডতা চেকসাম রেকর্ড রাখে এবং কোনো গোপন কী বা কাঁচা গ্রাহক তথ্য ব্রাউজার ফাইলে লিক হতে দেয় না।"
                      impactEn="Tracks integrity checksums without leaking raw secrets or full database dumps into browser downloads."
                    />
                  </h2>
                  <p className="text-xs text-muted mt-0.5">
                    {t(
                      'অর্ডার, পণ্য, ভেন্ডর লেজার ও অডিট লগের অখণ্ডতা যাচাইকৃত স্ন্যাপশট তৈরি করুন।',
                      'Generate checksummed snapshots covering orders, products, vendor ledger, and audit logs.'
                    )}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={creatingSnapshot}
                  onClick={() => void handleCreateSystemBackupSnapshot()}
                >
                  {creatingSnapshot
                    ? t('তৈরি হচ্ছে...', 'Creating...')
                    : t('নতুন SHA-256 স্ন্যাপশট', 'Create SHA-256 Snapshot')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadBackupJson}
                  leftIcon={<Download className="w-3.5 h-3.5" aria-hidden="true" />}
                >
                  {t('কনফিগ ও স্ন্যাপশট ম্যানিফেস্ট JSON এক্সপোর্ট', 'Export Settings & Snapshot Manifest (JSON)')}
                </Button>
              </div>
            </div>

            {backupSnapshots.length === 0 ? (
              <p className="text-xs text-muted">
                {t(
                  'এখনো কোনো SHA-256 ব্যাকআপ স্ন্যাপশট তৈরি হয়নি।',
                  'No SHA-256 backup snapshots created yet.'
                )}
              </p>
            ) : (
              <div className="divide-y divide-border border border-border rounded-[var(--radius-md)] bg-bg text-xs">
                {backupSnapshots.slice(0, 10).map((snap) => (
                  <div
                    key={snap.snapshotId}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-mono font-semibold text-ink">
                        {snap.snapshotId}{' '}
                        <span className="text-muted font-normal">
                          · SHA256: {snap.sha256Checksum.slice(0, 16)}…
                        </span>
                      </p>
                      <p className="text-muted tabular-nums">
                        {snap.totalOrdersCount} orders · {snap.totalProductsCount} products ·{' '}
                        {snap.totalVendorsCount} vendors · {snap.totalLedgerEntriesCount} ledger ·{' '}
                        {(snap.payloadSizeBytes / 1024).toFixed(1)} KB
                      </p>
                    </div>
                    <span className="font-mono text-[11px] text-muted tabular-nums shrink-0">
                      @{snap.createdByUsername} ·{' '}
                      {new Date(snap.createdAt).toLocaleString(bn ? 'bn-BD' : 'en-GB')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}
    </section>
  );
}
