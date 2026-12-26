'use client';

import * as React from 'react';
import { ArrowUpRight, Compass, KeyRound, Mail, MessageSquare, Server, Smartphone, Table2, Truck } from 'lucide-react';

export type SetupControlSection = 'storefront' | 'about_cms' | 'operations' | 'vault' | 'jobs_backups';

export interface SetupNavTarget {
  tab: 'messaging_hub' | 'control_center' | 'courier_360';
  controlSection?: SetupControlSection;
  messagingSubTab?: 'customer' | 'vendor' | 'messages' | 'templates' | 'setup' | 'history' | 'logs';
  courierTab?: 'overview' | 'profiles' | 'bulk_export' | 'district_rates';
}

export interface IntegrationSetupDirectoryProps {
  locale: 'bn' | 'en';
  phoneGatewayConfigured?: boolean;
  thirdPartySmsConfigured?: boolean;
  thirdPartySmsKeySet?: boolean;
  onNavigateSetup?: (target: SetupNavTarget) => void;
  compact?: boolean;
}

interface DirectoryEntry {
  id: string;
  icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
  titleBn: string;
  titleEn: string;
  locationBn: string;
  locationEn: string;
  detailBn: string;
  detailEn: string;
  statusBn?: string;
  statusEn?: string;
  statusTone?: 'ok' | 'muted' | 'warn';
  target?: SetupNavTarget;
}

export function IntegrationSetupDirectory({
  locale,
  phoneGatewayConfigured,
  thirdPartySmsConfigured,
  thirdPartySmsKeySet,
  onNavigateSetup,
  compact = false,
}: IntegrationSetupDirectoryProps) {
  const bn = locale === 'bn';
  const t = (b: string, e: string) => (bn ? b : e);

  const entries: DirectoryEntry[] = [
    {
      id: 'android_sms',
      icon: Smartphone,
      titleBn: 'Phone SMS Gateway (Android SIM)',
      titleEn: 'Phone SMS Gateway (Android SIM)',
      locationBn: 'সিআরএম ও মেসেজিং → মেসেজিং → SMS সেটআপ',
      locationEn: 'CRM & Messaging → Messaging → SMS Setup',
      detailBn: 'Cloud (api.sms-gate.app) বা Private HTTPS সার্ভার, Basic Auth, Device ID ও SIM slot।',
      detailEn: 'Cloud (api.sms-gate.app) or Private HTTPS server, Basic Auth, Device ID & SIM slot.',
      statusBn:
        phoneGatewayConfigured === undefined
          ? undefined
          : phoneGatewayConfigured
          ? 'কনফিগার্ড'
          : 'সেট করা হয়নি',
      statusEn:
        phoneGatewayConfigured === undefined
          ? undefined
          : phoneGatewayConfigured
          ? 'Configured'
          : 'Not set',
      statusTone: phoneGatewayConfigured ? 'ok' : 'warn',
      target: { tab: 'messaging_hub', messagingSubTab: 'setup' },
    },
    {
      id: 'third_party_sms',
      icon: Server,
      titleBn: 'Third-Party SMS Provider API',
      titleEn: 'Third-Party SMS Provider API',
      locationBn: 'সিআরএম ও মেসেজিং → মেসেজিং → SMS সেটআপ',
      locationEn: 'CRM & Messaging → Messaging → SMS Setup',
      detailBn: 'BulkSMSBD, GreenWeb, SSL Wireless ইত্যাদি HTTPS API (api.sms-gate.app নয়)।',
      detailEn: 'BulkSMSBD, GreenWeb, SSL Wireless HTTPS APIs (do not enter api.sms-gate.app here).',
      statusBn:
        thirdPartySmsConfigured === undefined
          ? undefined
          : thirdPartySmsConfigured
          ? thirdPartySmsKeySet
            ? 'URL ও Key সেট'
            : 'URL সেট'
          : thirdPartySmsKeySet
          ? 'Key আছে, URL নেই'
          : 'সেট করা হয়নি',
      statusEn:
        thirdPartySmsConfigured === undefined
          ? undefined
          : thirdPartySmsConfigured
          ? thirdPartySmsKeySet
            ? 'URL & Key set'
            : 'URL set'
          : thirdPartySmsKeySet
          ? 'Key set, no URL'
          : 'Not set',
      statusTone: thirdPartySmsConfigured ? 'ok' : 'muted',
      target: { tab: 'messaging_hub', messagingSubTab: 'setup' },
    },
    {
      id: 'email_providers',
      icon: Mail,
      titleBn: 'ইমেইল প্রোভাইডার (Resend ও Brevo)',
      titleEn: 'Email Providers (Resend & Brevo)',
      locationBn: 'Control Center → Operations ও Vault',
      locationEn: 'Control Center → Operations & Vault',
      detailBn: 'প্রাইমারি/ফলব্যাক রাউটিং, ভেরিফাইড সেন্ডার ও টেস্ট ইমেইল (কী ভল্টে সংরক্ষিত)।',
      detailEn: 'Primary/Fallback routing, verified sender & test email (API keys live in Vault).',
      target: { tab: 'control_center', controlSection: 'operations' },
    },
    {
      id: 'courier_apis',
      icon: Truck,
      titleBn: 'কুরিয়ার API (Steadfast / Pathao / RedX / CarryBee / Paperfly / eCourier)',
      titleEn: 'Courier APIs (Steadfast / Pathao / RedX / CarryBee / Paperfly / eCourier)',
      locationBn: 'Courier Command Center → Courier Profiles',
      locationEn: 'Courier Command Center → Courier Profiles',
      detailBn: 'কুরিয়ার API ক্রেডেনশিয়াল, ওয়েবহুক সিক্রেট, কানেকশন টেস্ট ও ডিফল্ট কুরিয়ার সেটিংস।',
      detailEn: 'Courier API credentials, webhook secrets, connection tests & default courier settings.',
      target: { tab: 'courier_360', courierTab: 'profiles' },
    },
    {
      id: 'vault_secrets',
      icon: KeyRound,
      titleBn: 'ইমেইল ও সিঙ্ক API কী ভল্ট (AES-256-GCM)',
      titleEn: 'Email & Sync API Keys Vault (AES-256-GCM)',
      locationBn: 'Control Center → Credential Vault',
      locationEn: 'Control Center → Credential Vault',
      detailBn: 'Resend, Brevo, WhatsApp Cloud ও Google Sheets সিক্রেট এনক্রিপ্টেড ভল্টে।',
      detailEn: 'Central encrypted vault for Resend, Brevo, WhatsApp Cloud & Google Sheets secrets.',
      target: { tab: 'control_center', controlSection: 'vault' },
    },
    {
      id: 'whatsapp_sheets',
      icon: Table2,
      titleBn: 'WhatsApp Cloud ও Google Sheets Mirror',
      titleEn: 'WhatsApp Cloud & Google Sheets Mirror',
      locationBn: 'Control Center → Credential Vault',
      locationEn: 'Control Center → Credential Vault',
      detailBn: 'ফ্রি wa.me ডিফল্টে সচল। পেইড WhatsApp Cloud ও Google Apps Script URL ভল্টে।',
      detailEn: 'Free wa.me is active by default. Optional paid WhatsApp & Sheets URL in Vault.',
      target: { tab: 'control_center', controlSection: 'vault' },
    },
    {
      id: 'branding_jobs',
      icon: MessageSquare,
      titleBn: 'ব্র্যান্ডিং, থ্রেশহোল্ড ও ব্যাকগ্রাউন্ড জব',
      titleEn: 'Branding, Thresholds & Scheduled Jobs',
      locationBn: 'Control Center → Storefront / Jobs',
      locationEn: 'Control Center → Storefront / Jobs',
      detailBn: 'মেইনটেন্যান্স মোড, bKash নম্বর, কুরিয়ার সেন্ডার ও ক্রন জব/ব্যাকআপ নিয়ন্ত্রণ।',
      detailEn: 'Maintenance mode, bKash number, courier sender defaults & cron jobs/backups.',
      target: { tab: 'control_center', controlSection: 'jobs_backups' },
    },
  ];

  return (
    <details
      className="rounded border border-border bg-surface"
      open={!compact}
    >
      <summary className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 cursor-pointer list-none select-none hover:bg-bg/60">
        <span className="flex items-center gap-2 text-xs font-semibold text-ink">
          <Compass className="w-4 h-4 text-muted shrink-0" aria-hidden="true" />
          <span>{t('সকল ইন্টিগ্রেশন সেটআপ ডিরেক্টরি (কোন সেটিং কোথায়)', 'Integration Setup Directory (Where Everything Lives)')}</span>
        </span>
        <span className="text-[11px] text-muted tabular-nums">
          {entries.length} {t('টি সেকশন', 'sections')}
        </span>
      </summary>

      <div className="border-t border-border divide-y divide-border">
        {entries.map((entry) => {
          const Icon = entry.icon;
          const statusLabel = bn ? entry.statusBn : entry.statusEn;
          const statusClass =
            entry.statusTone === 'ok'
              ? 'text-emerald-700 dark:text-emerald-400'
              : entry.statusTone === 'warn'
              ? 'text-amber-700 dark:text-amber-400'
              : 'text-muted';
          return (
            <div
              key={entry.id}
              className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <Icon className="w-3.5 h-3.5 text-muted shrink-0" aria-hidden="true" />
                  <span className="font-semibold text-ink">{bn ? entry.titleBn : entry.titleEn}</span>
                  {statusLabel && (
                    <>
                      <span className="text-muted" aria-hidden="true">·</span>
                      <span className={`font-medium ${statusClass}`}>{statusLabel}</span>
                    </>
                  )}
                </div>
                <p className="text-[11px] text-muted pl-5 leading-snug">
                  <span className="font-medium text-ink/80">{bn ? entry.locationBn : entry.locationEn}</span>
                  <span aria-hidden="true"> · </span>
                  <span>{bn ? entry.detailBn : entry.detailEn}</span>
                </p>
              </div>

              {onNavigateSetup && entry.target && (
                <button
                  type="button"
                  onClick={() => onNavigateSetup(entry.target!)}
                  className="min-h-[36px] sm:min-h-[32px] px-3 py-1 rounded border border-border bg-bg text-xs font-medium text-ink hover:bg-surface whitespace-nowrap shrink-0 inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>{t('খুলুন', 'Open')}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </details>
  );
}
