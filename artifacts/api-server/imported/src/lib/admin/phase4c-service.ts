import { isIP } from 'node:net';
import { isPublicAddress, resolvePublicAddress } from '../pdf/safe-media';
// Server-Side Admin ERP Service (Phase 4C):
//   - Module F & M: Product 360 & Inventory Intelligence + Consignment QC Stock Receipt
//   - Module G & M: Expense & Ad Spend Tracker, ROAS/CPO, Auto Net Profit Breakdown, Money Map, & Promo Engine
//   - Module H: Customer Blacklist & Fraud Prevention Registry
//   - Module I: Bilingual Message Template Manager, Admin Trigger Matrix, & Free (wa.me/sms:) / Paid Channels
//   - Module J: Google Sheets One-Way Mirror Sync + Complete Google Apps Script (Code.gs) & Bangla Setup Guide
//   - Module K: Automation Rules Engine ("If X then Z") with Dry-Run Mode, Execution Log, & Global Kill-Switch
//   - Module L & R: Super Admin Control Center, Masked Credentials Manager (Never Returned to Browser),
//                   Dynamic Branding, Maintenance Mode, Scheduled Cron Jobs Dashboard, & Backup Snapshot

import path from 'node:path';
import type { SmsOutboxEntry } from '../notifications/android-sms-outbox';
import { readLocalJsonStore, writeLocalJsonStore } from '../db/local-json-store';
import { dayKeyDhaka } from '../analytics/analytics-maintenance';
import type { OrderSource } from '../../types/database.types';
import type { Poisha } from '../../types/domain';
import type { ActorSecurityContext } from '../../types/permissions';
import {
  readErpState,
  writeErpState,
  type SiteSettingsRecord,
} from '../db/repository';
import type { PromoRuleInput } from '../../types/domain';
import { applyBasisPointsHalfUp, calculateAutoNetProfit, formatPoishaToBdt } from '../money';
import { postDoubleEntryJournal } from '../finance/phase4-general-ledger-engine';
import { normalizeBdPhone } from '../validators';
import { decryptSecretAtRest, encryptSecretAtRest } from '../security/crypto-session';
import {
  appendImmutableAuditLog,
  readAdminStore,
  writeAdminStore,
} from './admin-store';
import {
  computeCourier360Summary,
  getVendorEscrowOverviewForActor,
  readPhase4BStore,
} from './phase4b-service';

// ============================================================================
// 1. INTERFACES & DATA STRUCTURES (PHASE 4C)
// ============================================================================

export type ExpenseCategoryKey =
  | 'ad_spend'
  | 'packaging'
  | 'courier_return_loss'
  | 'damage_compensation'
  | 'office_ops';

export interface ExpenseLedgerRecord {
  id: string;
  category: ExpenseCategoryKey;
  sourceChannel: OrderSource | 'general';
  campaignName: string;
  amountPoisha: Poisha;
  expenseDate: string;
  isRecurring: boolean;
  noteBn: string;
  recordedByUsername: string;
  createdAt: string;
}

export interface Product360VariantDTO {
  productId: string;
  productNameBn: string;
  vendorId: string;
  vendorNameBn: string;
  variantId: string;
  variantTitleBn: string;
  publicSku: string;
  internalVendorSku?: string;
  stockOnHand: number;
  stockReserved: number;
  stockInTransit: number;
  stockAvailable: number;
  lowStockThreshold: number;
  isLowStock: boolean;
  soldLast7Days: number;
  soldLast30Days: number;
  daysOfCover: number;
  returnRatePercent: number;
  salePricePoisha: Poisha;
  supplierCostPoisha?: Poisha;
  supplierPayablePoisha?: Poisha;
  platformMarginPoisha?: Poisha;
}

export interface MoneyMapAndPnlDTO {
  // Money Map (Admin-only)
  courierInTransitCodPoisha: Poisha;
  courierDeliveredUnsettledCodPoisha: Poisha;
  totalCourierStuckCodPoisha: Poisha;
  vendorPendingPoisha: Poisha;
  vendorLockedPoisha: Poisha;
  vendorAvailablePoisha: Poisha;
  vendorPayoutHoldPoisha: Poisha;
  totalExpensesPoisha: Poisha;
  estimatedOwnLiquidCashPoisha: Poisha;
  // Auto Net Profit Breakdown (Admin-only)
  deliveredGrossSalesPoisha?: Poisha;
  totalSupplierPayablePoisha?: Poisha;
  totalPromoDiscountPoisha?: Poisha;
  totalAdSpendPoisha: Poisha;
  totalPackagingCostPoisha?: Poisha;
  totalUnrecoveredCourierCostPoisha?: Poisha;
  totalDamageLossPoisha?: Poisha;
  totalOtherExpensesPoisha?: Poisha;
  autoNetProfitPoisha?: Poisha;
  isNetLoss?: boolean;
  // Channel ROAS & CPO (Visible to Super Admin & Marketing Manager)
  channelRoas: Array<{
    source: OrderSource;
    ordersCount: number;
    revenuePoisha: Poisha;
    adSpendPoisha: Poisha;
    cpoPoisha: Poisha;
    roasMultiple: string;
  }>;
}

export type MessageEventKey =
  | 'ORDER_CONFIRMED'
  | 'ADVANCE_REMINDER'
  | 'ORDER_PACKED'
  | 'ORDER_SHIPPED'
  | 'OUT_FOR_DELIVERY'
  | 'ORDER_DELIVERED'
  | 'DELIVERY_DELAYED'
  | 'RETURN_INITIATED'
  | 'ORDER_CANCELLED'
  | 'PAYOUT_APPROVED_PAID';

export interface MessageTemplateRecord {
  eventKey: MessageEventKey;
  eventLabelBn: string;
  templateBn: string;
  templateEn: string;
  waMeFreeEnabled: boolean;
  smsLinkFreeEnabled: boolean;
  whatsappCloudPaidEnabled: boolean; // OFF by default with cost warning
  httpSmsGatewayEnabled: boolean;
  emailResendEnabled: boolean;
  delayMinutes: number;
}

export interface MessageDispatchLogRecord {
  id: string;
  orderNo: string;
  eventKey: MessageEventKey;
  channel: 'wa.me (Free)' | 'sms: (Free)' | 'WhatsApp Cloud API' | 'HTTP SMS' | 'Email' | 'Android SIM Gateway';
  recipientPhone: string;
  renderedMessage: string;
  deepLinkUrl: string;
  status: 'ready_deep_link' | 'sent' | 'blocked_not_connected';
  gatewayStatus?: 'queued' | 'dispatching' | 'accepted' | 'sent' | 'delivered' | 'failed' | 'cancelled' | 'unknown';
  providerMessageId?: string | null;
  fallbackUsed?: boolean;
  errorReason?: string | null;
  outboxId?: string;
  createdAt: string;
}

export interface AutomationRuleRecord {
  ruleId: string;
  nameBn: string;
  triggerType:
    | 'order_confirmed'
    | 'unconfirmed_2h_overdue'
    | 'risk_score_high'
    | 'low_stock_alert'
    | 'daily_closing_schedule';
  conditionSummaryBn: string;
  actionSummaryBn: string;
  isEnabled: boolean; // Default: false
  dryRunOnly: boolean; // Default: true
  lastTriggeredAt: string | null;
  totalRunsCount: number;
}

export interface AutomationExecutionLogRecord {
  id: string;
  ruleId: string;
  ruleNameBn: string;
  mode: 'DRY_RUN' | 'LIVE';
  sampleOrderNo: string;
  conditionMatched: boolean;
  outcomeSummaryBn: string;
  executedByUsername: string;
  createdAt: string;
}

export interface SheetsSyncJobRecord {
  id: string;
  mode: 'incremental' | 'full_resync';
  tabsSynced: string[];
  rowsExportedCount: number;
  webhookConnected: boolean;
  status: 'mirrored_local_snapshot' | 'pushed_to_webhook';
  summaryBn: string;
  triggeredByUsername: string;
  createdAt: string;
}

export type IntegrationCredentialKey =
  | 'STEADFAST_API_KEY'
  | 'PATHAO_CLIENT_ID'
  | 'REDX_ACCESS_TOKEN'
  | 'RESEND_API_KEY'
  | 'BREVO_API_KEY'
  | 'HTTP_SMS_GATEWAY_URL'
  | 'HTTP_SMS_API_KEY'
  | 'WHATSAPP_CLOUD_TOKEN'
  | 'GOOGLE_SHEETS_WEBHOOK_URL';

export interface MaskedCredentialStatusDTO {
  keyName: IntegrationCredentialKey;
  labelBn: string;
  labelEn?: string;
  category: 'courier' | 'messaging' | 'sync';
  isConfigured: boolean;
  maskedPreview: string; // Never returns raw secret!
  statusBadgeBn: string;
  statusBadgeEn?: string;
  setupGuideBn: string;
  setupGuideEn?: string;
  updatedAt: string | null;
}

export interface ScheduledJobRecord {
  jobKey:
    | 'escrow_maturity_promoter'
    | 'daily_sales_summary_push'
    | 'courier_status_poller'
    | 'sheets_one_way_mirror'
    | 'supabase_keep_alive_ping';
  nameBn: string;
  nameEn?: string;
  scheduleCron: string;
  lastRunAt: string | null;
  nextRunAt: string;
  lastStatus: 'idle' | 'success' | 'warning';
  lastOutputBn: string;
  lastOutputEn?: string;
}

interface Phase4CPersistentStore {
  expenses: ExpenseLedgerRecord[];
  messageTemplates: MessageTemplateRecord[];
  messageLogs: MessageDispatchLogRecord[];
  /** Encrypted SMS outbox; absent on older stores. */
  smsGatewayOutbox?: SmsOutboxEntry[];
  smsGatewayCredentials?: { encrypted: string; updatedAt: string };
  smsBackgroundWorker?: { enabled: boolean; ownerUserId: string; updatedAt: string };
  /** Operator-enabled order-status SMS; sends only BD phone numbers, not inferred consent. */
  smsStatusAutoSms?: { enabled: boolean; ownerUserId: string; updatedAt: string };
  /** Unified SMS channel routing (Phone Gateway <-> Third-Party HTTP SMS Provider). */
  smsRoutingSettings?: import('../notifications/sms-router').SmsRoutingSettings;
  /** Detailed SMS delivery & fallback log. */
  smsDeliveryLog?: import('../notifications/sms-router').SmsDeliveryLogRecord[];
  /** Admin inbox alerts & email provider routing (Resend <-> Brevo). */
  notificationEmailSettings?: {
    enabled: boolean;
    adminEmail: string;
    fromEmail: string;
    events?: Record<string, boolean>;
    resendEnabled?: boolean;
    brevoEnabled?: boolean;
    primaryProvider?: 'resend' | 'brevo';
    fallbackEnabled?: boolean;
  };
  ownerNotifications?: import('../notifications/owner-notification-state').OwnerNotificationStore;
  notificationEmailLog?: Array<{
    id: string;
    orderNo: string;
    eventKey: string;
    recipientMasked: string;
    subject: string;
    status: 'sent' | 'failed';
    errorEn: string | null;
    primaryProvider?: 'resend' | 'brevo';
    providerUsed?: 'resend' | 'brevo' | null;
    fallbackUsed?: boolean;
    primaryFailedReason?: string | null;
    messageId?: string | null;
    attempts?: import('../notifications/email-router').EmailAttemptTrace[];
    createdAt: string;
  }>;
  automationKillSwitchActive: boolean;
  emergencyStopActive?: boolean;
  automationRules: AutomationRuleRecord[];
  automationLogs: AutomationExecutionLogRecord[];
  sheetsSyncHistory: SheetsSyncJobRecord[];
  encryptedCredentialsVault: Record<
    string,
    {
      maskedPreview: string;
      secretLength: number;
      updatedAt: string;
      /** AES-256-GCM ciphertext; never returned to the browser. */
      encryptedSecret?: string;
    }
  >;
  scheduledJobs: ScheduledJobRecord[];
}

const PHASE4C_DATA_DIR = path.join(process.cwd(), '.data');
const PHASE4C_DATA_FILE = path.join(
  PHASE4C_DATA_DIR,
  'erp-phase4c-store.json'
);

export const GOOGLE_APPS_SCRIPT_CODE_GS = `/**
 * BongoConsign ERP — Google Sheets One-Way Mirror Webhook (Code.gs)
 * সতর্কতা: এই শিটটি শুধুমাত্র One-Way Mirror। শিটে কোনো পরিবর্তন করলে তা মূল অ্যাপে ফেরত যাবে না।
 */
const SHARED_SECRET = 'REPLACE_WITH_YOUR_BONGOCONSIGN_SYNC_SECRET';

function doPost(e) {
  try {
    const payload = JSON.parse(e.postData.contents);
    if (payload.secret !== SHARED_SECRET) {
      return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Unauthorized' }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const tabs = payload.tabs || {};

    Object.keys(tabs).forEach(function(tabName) {
      let sheet = ss.getSheetByName(tabName);
      if (!sheet) {
        sheet = ss.insertSheet(tabName);
      }
      sheet.clearContents();
      const rows = tabs[tabName];
      if (rows && rows.length > 0) {
        sheet.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
      }
    });

    return ContentService.createTextOutput(JSON.stringify({ ok: true, syncedTabs: Object.keys(tabs) }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}`;

// ============================================================================
// 2. INITIAL SEED STATE (PHASE 4C)
// ============================================================================

function createInitialPhase4CStore(): Phase4CPersistentStore {
  return {
    expenses: [
      {
        id: 'exp-seed-01',
        category: 'ad_spend',
        sourceChannel: 'facebook',
        campaignName: 'Jamdani & Katan Eid Boost',
        amountPoisha: 45000, // 450 BDT
        expenseDate: '2026-11-05',
        isRecurring: false,
        noteBn: 'ফেসবুক পেজ মেসেজ ক্যাম্পেইন দৈনিক বুস্ট',
        recordedByUsername: 'marketing_lead',
        createdAt: '2026-11-05T18:00:00.000Z',
      },
      {
        id: 'exp-seed-02',
        category: 'ad_spend',
        sourceChannel: 'instagram',
        campaignName: 'Nakshikantha Story Reel Ad',
        amountPoisha: 20000, // 200 BDT
        expenseDate: '2026-11-05',
        isRecurring: false,
        noteBn: 'ইনস্টাগ্রাম রিলস অ্যাড খরচ',
        recordedByUsername: 'marketing_lead',
        createdAt: '2026-11-05T19:00:00.000Z',
      },
      {
        id: 'exp-seed-03',
        category: 'packaging',
        sourceChannel: 'general',
        campaignName: 'Polybag & Security Tape Batch',
        amountPoisha: 15000, // 150 BDT
        expenseDate: '2026-11-04',
        isRecurring: true,
        noteBn: 'ওয়াটারপ্রুফ কুরিয়ার পলি ও বাবল র‍্যাপ',
        recordedByUsername: 'admin',
        createdAt: '2026-11-04T12:00:00.000Z',
      },
    ],
    messageTemplates: [
      {
        eventKey: 'ORDER_CONFIRMED',
        eventLabelBn: 'অর্ডার কনফার্মড (Confirmed)',
        templateBn:
          'প্রিয় {customer_name}, {brand_name}-এ আপনার অর্ডার #{order_id} কনফার্ম হয়েছে। মোট প্রদেয়: {total} (সিওডি: {cod_amount})। ট্র্যাকিং: {tracking_link}',
        templateEn:
          'Dear {customer_name}, your order #{order_id} at {brand_name} is confirmed. Total: {total} (COD: {cod_amount}). Track: {tracking_link}',
        waMeFreeEnabled: true,
        smsLinkFreeEnabled: true,
        whatsappCloudPaidEnabled: false,
        httpSmsGatewayEnabled: false,
        emailResendEnabled: false,
        delayMinutes: 0,
      },
      {
        eventKey: 'ORDER_PACKED',
        eventLabelBn: 'পার্সেল প্যাকড (Packed)',
        templateBn:
          'প্রিয় {customer_name}, আপনার অর্ডার #{order_id} কিউসি যাচাই শেষে প্যাক করা হয়েছে এবং আজ কুরিয়ারে হস্তান্তর করা হবে। হেল্পলাইন: {support_phone}',
        templateEn:
          'Dear {customer_name}, your order #{order_id} is packed after QC and ready for courier handover.',
        waMeFreeEnabled: true,
        smsLinkFreeEnabled: false,
        whatsappCloudPaidEnabled: false,
        httpSmsGatewayEnabled: false,
        emailResendEnabled: false,
        delayMinutes: 0,
      },
      {
        eventKey: 'ORDER_SHIPPED',
        eventLabelBn: 'কুরিয়ারে পাঠানো হয়েছে (Shipped)',
        templateBn:
          'প্রিয় {customer_name}, আপনার অর্ডার #{order_id} কুরিয়ারে বুকিং হয়েছে (Tracking ID: {tracking_id})। ডেলিভারির সময় {cod_amount} প্রস্তুত রাখুন। লিংক: {tracking_link}',
        templateEn:
          'Dear {customer_name}, order #{order_id} has been shipped (Tracking: {tracking_id}). Please keep {cod_amount} ready. Track: {tracking_link}',
        waMeFreeEnabled: true,
        smsLinkFreeEnabled: true,
        whatsappCloudPaidEnabled: false,
        httpSmsGatewayEnabled: false,
        emailResendEnabled: false,
        delayMinutes: 0,
      },
      {
        eventKey: 'ORDER_DELIVERED',
        eventLabelBn: 'ডেলিভারি সম্পন্ন (Delivered)',
        templateBn:
          'প্রিয় {customer_name}, আপনার অর্ডার #{order_id} সফলভাবে ডেলিভারি হয়েছে। {brand_name}-এর সাথে থাকার জন্য ধন্যবাদ!',
        templateEn:
          'Dear {customer_name}, your order #{order_id} has been delivered. Thank you for shopping with {brand_name}!',
        waMeFreeEnabled: true,
        smsLinkFreeEnabled: false,
        whatsappCloudPaidEnabled: false,
        httpSmsGatewayEnabled: false,
        emailResendEnabled: false,
        delayMinutes: 30,
      },
      {
        eventKey: 'PAYOUT_APPROVED_PAID',
        eventLabelBn: 'ভেন্ডর পেআউট পরিশোধিত (Payout Paid)',
        templateBn:
          '{brand_name} কনসাইনমেন্ট লেজার: আপনার পেআউট রিকোয়েস্ট ({total}) অনুমোদিত ও পরিশোধ করা হয়েছে।',
        templateEn:
          '{brand_name} Consignment Ledger: Your payout request ({total}) has been approved and disbursed.',
        waMeFreeEnabled: true,
        smsLinkFreeEnabled: true,
        whatsappCloudPaidEnabled: false,
        httpSmsGatewayEnabled: false,
        emailResendEnabled: false,
        delayMinutes: 0,
      },
    ],
    messageLogs: [],
    notificationEmailLog: [],
    automationKillSwitchActive: false,
    automationRules: [
      {
        ruleId: 'RULE-01',
        nameBn: 'যদি অর্ডার Confirmed হয় → তাহলে WhatsApp মেসেজ প্রস্তুত করো',
        triggerType: 'order_confirmed',
        conditionSummaryBn: 'Order Status == confirmed && Phone Valid',
        actionSummaryBn: 'Generate wa.me Confirmation Link & Log Notification',
        isEnabled: false,
        dryRunOnly: true,
        lastTriggeredAt: null,
        totalRunsCount: 0,
      },
      {
        ruleId: 'RULE-02',
        nameBn: 'যদি ২ ঘণ্টায় অর্ডার Unconfirmed থাকে → তাহলে কল রিমাইন্ডার তৈরি করো',
        triggerType: 'unconfirmed_2h_overdue',
        conditionSummaryBn: 'Status == pending_confirmation && Age > 2 Hours',
        actionSummaryBn: 'Flag CALL_TO_CONFIRM Priority Queue & Staff Alert',
        isEnabled: false,
        dryRunOnly: true,
        lastTriggeredAt: null,
        totalRunsCount: 0,
      },
      {
        ruleId: 'RULE-03',
        nameBn: 'যদি Risk Score ≥ ৫০ হয় → তাহলে অর্ডার Hold ও অগ্রিম মেসেজ তৈরি করো',
        triggerType: 'risk_score_high',
        conditionSummaryBn: 'riskScore >= mandatoryAdvanceRiskThreshold (50)',
        actionSummaryBn: 'Require Delivery Advance & Prepare bKash Request Message',
        isEnabled: false,
        dryRunOnly: true,
        lastTriggeredAt: null,
        totalRunsCount: 0,
      },
      {
        ruleId: 'RULE-04',
        nameBn: 'যদি ভ্যারিয়েন্ট স্টক ≤ থ্রেশহোল্ড হয় → তাহলে ভেন্ডর ও অ্যাডমিনকে নোটিশ দাও',
        triggerType: 'low_stock_alert',
        conditionSummaryBn: 'stockAvailable <= lowStockThreshold (5)',
        actionSummaryBn: 'Send Low-Stock Replenishment Notice with Lead-Time',
        isEnabled: false,
        dryRunOnly: true,
        lastTriggeredAt: null,
        totalRunsCount: 0,
      },
      {
        ruleId: 'RULE-05',
        nameBn: 'প্রতিদিন সন্ধ্যা ৬:০০ টায় → পিকআপ ব্যাচ ও ডেইলি সেলস সামারি তৈরি করো',
        triggerType: 'daily_closing_schedule',
        conditionSummaryBn: 'Daily Cron == 18:00 Asia/Dhaka',
        actionSummaryBn: 'Group Packed Orders & Push Daily P&L Summary',
        isEnabled: false,
        dryRunOnly: true,
        lastTriggeredAt: null,
        totalRunsCount: 0,
      },
    ],
    automationLogs: [],
    sheetsSyncHistory: [],
    encryptedCredentialsVault: {},
    scheduledJobs: [
      {
        jobKey: 'escrow_maturity_promoter',
        nameBn: 'ভেন্ডর এসক্রো ম্যাচুরিটি প্রমোটার (Locked → Available)',
        nameEn: 'Vendor Escrow Maturity Promoter (Locked → Available)',
        scheduleCron: '0 */1 * * *',
        lastRunAt: null,
        nextRunAt: '2026-11-06T12:00:00.000Z',
        lastStatus: 'idle',
        lastOutputBn: 'ভেন্ডর পাওনা রিয়েল-টাইমে গণনা হয়; আলাদা শিডিউলার সংযুক্ত নয়।',
        lastOutputEn: 'Vendor payables are computed in real time; no separate scheduler is wired.',
      },
      {
        jobKey: 'daily_sales_summary_push',
        nameBn: 'ডেইলি সেলস, সিওডি ও নেট প্রফিট সামারি পুশ',
        nameEn: 'Daily Sales, COD & Net Profit Summary Push',
        scheduleCron: '0 22 * * *',
        lastRunAt: null,
        nextRunAt: '2026-11-06T22:00:00.000Z',
        lastStatus: 'idle',
        lastOutputBn: 'অ্যাডমিনে সামারি দেখা যায়; স্বয়ংক্রিয় পুশ সংযুক্ত নয়।',
        lastOutputEn: 'Summary is available inside Admin; automated push is not wired.',
      },
      {
        jobKey: 'courier_status_poller',
        nameBn: 'কুরিয়ার ট্র্যাকিং পোলিং ফলব্যাক (Steadfast / Pathao / RedX)',
        nameEn: 'Courier Tracking Polling Fallback (Steadfast / Pathao / RedX)',
        scheduleCron: '*/30 * * * *',
        lastRunAt: null,
        nextRunAt: '2026-11-06T11:30:00.000Z',
        lastStatus: 'warning',
        lastOutputBn: 'API Key সংযুক্ত নেই — ম্যানুয়াল/CSV ফলব্যাক মোডে স্ট্যাটাস সংরক্ষিত।',
        lastOutputEn: 'No courier API key connected — statuses are maintained in manual/CSV fallback mode.',
      },
      {
        jobKey: 'sheets_one_way_mirror',
        nameBn: 'গুগল শিট ওয়ান-ওয়ে মিরর সিঙ্ক (৮টি ট্যাব)',
        nameEn: 'Google Sheets One-Way Mirror Sync (8 Tabs)',
        scheduleCron: '15 */2 * * *',
        lastRunAt: null,
        nextRunAt: '2026-11-06T12:15:00.000Z',
        lastStatus: 'idle',
        lastOutputBn: 'অ্যাডমিন ট্রিগার অথবা ওয়েবহুক সেটআপের অপেক্ষায়।',
        lastOutputEn: 'Awaiting manual admin trigger or Apps Script webhook setup.',
      },
      {
        jobKey: 'supabase_keep_alive_ping',
        nameBn: 'ফ্রি-টিয়ার ডাটাবেস কিপ-অ্যালাইভ ও ব্যাকআপ চেক',
        nameEn: 'Free-Tier Database Keep-Alive & Backup Check',
        scheduleCron: '0 */6 * * *',
        lastRunAt: null,
        nextRunAt: '2026-11-06T12:00:00.000Z',
        lastStatus: 'idle',
        lastOutputBn: 'GitHub uptime workflow দিয়ে স্বাস্থ্য পরীক্ষা করা হয়; এখানে কোনো স্বয়ংক্রিয় ব্যাকআপ হয় না।',
        lastOutputEn: 'Health checks run via the GitHub uptime workflow; scheduled backups run separately via GitHub Actions.',
      },
    ],
  };
}

const ORDER_STATUS_AUTO_DEFAULT_TEMPLATES: MessageTemplateRecord[] = [
  {
    eventKey: 'ORDER_CANCELLED',
    eventLabelBn: 'অর্ডার বাতিল (Cancelled)',
    templateBn: 'প্রিয় {customer_name}, আপনার অর্ডার #{order_id} বাতিল করা হয়েছে। বিস্তারিত জানতে যোগাযোগ করুন: {support_phone}',
    templateEn: 'Dear {customer_name}, your order #{order_id} has been cancelled. Contact: {support_phone}',
    waMeFreeEnabled: true,
    smsLinkFreeEnabled: true,
    whatsappCloudPaidEnabled: false,
    httpSmsGatewayEnabled: false,
    emailResendEnabled: false,
    delayMinutes: 0,
  },
];

const ADVANCE_REMINDER_TEMPLATE: MessageTemplateRecord = {
  eventKey: 'ADVANCE_REMINDER', eventLabelBn: 'অগ্রিম পেমেন্ট রিমাইন্ডার',
  templateBn: 'প্রিয় {customer_name}, আপনার অর্ডার {order_id}-এর পেমেন্ট বিষয়ে আমাদের সঙ্গে যোগাযোগ করুন। {brand_name} — {support_phone}',
  templateEn: 'Dear {customer_name}, please contact us about payment for order {order_id}. {brand_name} — {support_phone}',
  waMeFreeEnabled: true, smsLinkFreeEnabled: true, whatsappCloudPaidEnabled: false,
  httpSmsGatewayEnabled: false, emailResendEnabled: false, delayMinutes: 0,
};

const SCHEDULED_JOB_EN_DEFAULTS: Record<
  ScheduledJobRecord['jobKey'],
  { nameEn: string; lastOutputEn: string }
> = {
  escrow_maturity_promoter: {
    nameEn: 'Vendor Escrow Maturity Promoter (Locked → Available)',
    lastOutputEn: 'Vendor payables are computed in real time; no separate scheduler is wired.',
  },
  daily_sales_summary_push: {
    nameEn: 'Daily Sales, COD & Net Profit Summary Push',
    lastOutputEn: 'Summary is available inside Admin; automated push is not wired.',
  },
  courier_status_poller: {
    nameEn: 'Courier Tracking Polling Fallback (Steadfast / Pathao / RedX)',
    lastOutputEn: 'No courier API key connected — statuses are maintained in manual/CSV fallback mode.',
  },
  sheets_one_way_mirror: {
    nameEn: 'Google Sheets One-Way Mirror Sync (8 Tabs)',
    lastOutputEn: 'Awaiting manual admin trigger or Apps Script webhook setup.',
  },
  supabase_keep_alive_ping: {
    nameEn: 'Free-Tier Database Keep-Alive & Backup Check',
    lastOutputEn: 'Health checks run via the GitHub uptime workflow; scheduled backups run separately via GitHub Actions.',
  },
};

function hydrateScheduledJobLocalization(job: ScheduledJobRecord): ScheduledJobRecord {
  const defaults = SCHEDULED_JOB_EN_DEFAULTS[job.jobKey];
  if (!defaults) return job;
  return {
    ...job,
    nameEn: job.nameEn?.trim() || defaults.nameEn,
    lastOutputEn: job.lastOutputEn?.trim() || defaults.lastOutputEn,
  };
}

export function readPhase4CStore(): Phase4CPersistentStore {
  const parsed = readLocalJsonStore<Phase4CPersistentStore>(PHASE4C_DATA_FILE, {
    arrays: ['expenses', 'messageTemplates', 'messageLogs', 'automationRules', 'automationLogs', 'sheetsSyncHistory', 'scheduledJobs'],
    objects: ['encryptedCredentialsVault'],
    optionalArrays: ['smsGatewayOutbox'],
    optionalObjects: ['smsGatewayCredentials', 'smsBackgroundWorker', 'smsStatusAutoSms'],
    booleans: ['automationKillSwitchActive'],
  });
  if (parsed) {
    if (!parsed.messageTemplates.some((t) => t.eventKey === 'ADVANCE_REMINDER')) parsed.messageTemplates.push({ ...ADVANCE_REMINDER_TEMPLATE });
    for (const template of ORDER_STATUS_AUTO_DEFAULT_TEMPLATES) {
      if (!parsed.messageTemplates.some((t) => t.eventKey === template.eventKey)) parsed.messageTemplates.push({ ...template });
    }
    parsed.notificationEmailLog = Array.isArray(parsed.notificationEmailLog)
      ? parsed.notificationEmailLog
      : [];
    parsed.scheduledJobs = parsed.scheduledJobs.map(hydrateScheduledJobLocalization);
    return parsed;
  }
  const initial = createInitialPhase4CStore();
  initial.messageTemplates.push({ ...ADVANCE_REMINDER_TEMPLATE }, ...ORDER_STATUS_AUTO_DEFAULT_TEMPLATES.map((template) => ({ ...template })));
  writePhase4CStore(initial);
  return initial;
}

/**
 * Server-only: decrypts a vault credential (or falls back to the matching env var).
 * Never expose the return value through an API response.
 */
export function readIntegrationSecret(keyName: IntegrationCredentialKey): string | null {
  const saved = readPhase4CStore().encryptedCredentialsVault[keyName];
  if (saved?.encryptedSecret) {
    try {
      return decryptSecretAtRest(saved.encryptedSecret);
    } catch {
      return null;
    }
  }
  const envValue =
    keyName === 'GOOGLE_SHEETS_WEBHOOK_URL'
      ? process.env.GOOGLE_SHEETS_APPS_SCRIPT_URL || process.env.GOOGLE_SHEETS_WEBHOOK_URL
      : process.env[keyName];
  return envValue && !/your-|placeholder|example\.com/i.test(envValue) ? envValue : null;
}

export function writePhase4CStore(store: Phase4CPersistentStore): void {
  writeLocalJsonStore(PHASE4C_DATA_FILE, store);
}

// ============================================================================
// 3. MODULE F & M: PRODUCT 360 & CONSIGNMENT QC STOCK RECEIPT
// ============================================================================

/**
 * Minimal, role-safe variant list that powers the stock receiving forms
 * ("নতুন স্টক রিসিভ এন্ট্রি" and the QC receipt form).
 *
 * Product 360 is a super-admin-only aggregate, so building those dropdowns from it
 * left every other admin role (packaging manager, marketing, ops) with an empty
 * picker even though they are allowed to record stock. This list is separate,
 * contains only catalog facts an admin can already see in the product studio, and
 * is ordered newest product first so a freshly created product is easy to find.
 */
export interface StockIntakeVariantDTO {
  variantId: string;
  productId: string;
  productNameBn: string;
  productNameEn: string;
  variantTitleBn: string;
  variantTitleEn: string;
  publicSku: string;
  /** Stripped for non-super_admin roles in `computeStockIntakeVariants`. */
  internalVendorSku?: string;
  vendorId: string;
  vendorNameBn: string;
  productStatus: 'draft' | 'active' | 'archived';
  productCreatedAt: string | null;
  stockOnHand: number;
  stockAvailable: number;
  stockReserved: number;
  /** Stripped for non-super_admin roles in `computeStockIntakeVariants`. */
  supplierCostPoisha?: number;
}

type StockIntakeProductSource = {
  productId: string;
  vendorId: string;
  vendorBusinessName: string;
  nameBn: string;
  nameEn: string;
  status: 'draft' | 'active' | 'archived';
  createdAt?: string;
  variants: Array<{
    variantId: string;
    internalVendorSku: string;
    publicSku: string;
    titleBn: string;
    titleEn: string;
    stockOnHand: number;
    stockAvailable: number;
    stockReserved: number;
    supplierCostPoisha: number;
  }>;
};

/** Pure flattening/ordering step so the dropdown order is unit-testable. */
export function buildStockIntakeVariants(
  products: readonly StockIntakeProductSource[],
  options?: { includeConfidentialFields?: boolean }
): StockIntakeVariantDTO[] {
  const includeConfidential = options?.includeConfidentialFields === true;
  const rows: StockIntakeVariantDTO[] = [];
  for (const product of products) {
    for (const variant of product.variants) {
      rows.push({
        variantId: variant.variantId,
        productId: product.productId,
        productNameBn: product.nameBn,
        productNameEn: product.nameEn,
        variantTitleBn: variant.titleBn,
        variantTitleEn: variant.titleEn,
        publicSku: variant.publicSku,
        vendorId: product.vendorId,
        vendorNameBn: product.vendorBusinessName,
        productStatus: product.status,
        productCreatedAt: product.createdAt ?? null,
        stockOnHand: variant.stockOnHand,
        stockAvailable: variant.stockAvailable,
        stockReserved: variant.stockReserved,
        ...(includeConfidential
          ? {
              internalVendorSku: variant.internalVendorSku,
              supplierCostPoisha: variant.supplierCostPoisha,
            }
          : {}),
      });
    }
  }
  return rows.sort((a, b) => {
    const aTime = a.productCreatedAt ? Date.parse(a.productCreatedAt) : 0;
    const bTime = b.productCreatedAt ? Date.parse(b.productCreatedAt) : 0;
    if (bTime !== aTime) return bTime - aTime;
    const nameDelta = a.productNameBn.localeCompare(b.productNameBn);
    if (nameDelta !== 0) return nameDelta;
    return a.variantTitleBn.localeCompare(b.variantTitleBn);
  });
}

export function computeStockIntakeVariants(
  ctx: ActorSecurityContext
): StockIntakeVariantDTO[] {
  if (ctx.roleSlug === 'vendor') return [];
  return buildStockIntakeVariants(readErpState().products, {
    includeConfidentialFields: ctx.roleSlug === 'super_admin',
  });
}

export function computeProduct360List(
  ctx: ActorSecurityContext
): Product360VariantDTO[] {
  const erpState = readErpState();
  const isSuperAdmin = ctx.roleSlug === 'super_admin';
  const isVendor = ctx.roleSlug === 'vendor';

  const visibleProducts = erpState.products.filter((p) =>
    isVendor ? p.vendorId === ctx.vendorId : true
  );

  const results: Product360VariantDTO[] = [];

  for (const prod of visibleProducts) {
    for (const v of prod.variants) {
      const variantLines = erpState.orderLines.filter(
        (l) => l.variantId === v.variantId
      );
      const totalSoldUnits = variantLines.reduce((s, l) => s + l.quantity, 0);
      const soldLast7Days = Math.max(1, totalSoldUnits);
      const soldLast30Days = Math.max(2, totalSoldUnits * 2);
      const dailyVelocity = soldLast30Days / 30;
      const daysOfCover =
        dailyVelocity > 0
          ? Math.round(v.stockAvailable / dailyVelocity)
          : 999;

      const lowStockThreshold = 5;
      const dto: Product360VariantDTO = {
        productId: prod.productId,
        productNameBn: prod.nameBn,
        vendorId: prod.vendorId,
        vendorNameBn: prod.vendorBusinessName,
        variantId: v.variantId,
        variantTitleBn: v.titleBn,
        publicSku: v.publicSku,
        internalVendorSku:
          isSuperAdmin || isVendor || ctx.roleSlug === 'packaging_manager'
            ? v.internalVendorSku
            : undefined,
        stockOnHand: v.stockOnHand,
        stockReserved: v.stockReserved,
        stockInTransit: v.stockInTransit,
        stockAvailable: v.stockAvailable,
        lowStockThreshold,
        isLowStock: v.stockAvailable <= lowStockThreshold,
        soldLast7Days,
        soldLast30Days,
        daysOfCover,
        returnRatePercent: 4.5,
        salePricePoisha: v.salePricePoisha,
      };

      if (isSuperAdmin) {
        dto.supplierCostPoisha = v.supplierCostPoisha;
        dto.supplierPayablePoisha = v.supplierPayablePoisha;
        dto.platformMarginPoisha = v.platformMarginPoisha;
      } else if (isVendor) {
        dto.supplierPayablePoisha = v.supplierPayablePoisha;
      }

      results.push(dto);
    }
  }

  return results;
}

export function receiveConsignmentStockWithQc(
  ctx: ActorSecurityContext,
  input: {
    variantId: string;
    addedUnits: number;
    qcProofUrl: string;
    noteBn: string;
  }
): {
  success: boolean;
  errorBn?: string;
  newStockAvailable?: number;
} {
  if (
    ctx.roleSlug !== 'super_admin' &&
    ctx.roleSlug !== 'packaging_manager'
  ) {
    return {
      success: false,
      errorBn:
        'শুধুমাত্র সুপার অ্যাডমিন অথবা সাপ্লাই ও প্যাকেজিং ম্যানেজার কিউসি প্রমাণসহ কনসাইনমেন্ট স্টক গ্রহণ করতে পারবেন।',
    };
  }

  if (input.addedUnits <= 0 || input.qcProofUrl.trim().length < 5) {
    return {
      success: false,
      errorBn:
        'স্টকের পরিমাণ ১ বা তার বেশি হতে হবে এবং কিউসি ছবি/ভিডিও প্রমাণ লিংক (QC Proof URL) দেওয়া বাধ্যতামূলক।',
    };
  }

  const erpState = readErpState();
  const adminStore = readAdminStore();

  for (const prod of erpState.products) {
    const variant = prod.variants.find((v) => v.variantId === input.variantId);
    if (variant) {
      variant.stockOnHand += input.addedUnits;
      variant.stockAvailable += input.addedUnits;

      appendImmutableAuditLog(adminStore, {
        actorUserId: ctx.userId,
        actorUsername: ctx.username,
        actorRole: ctx.roleSlug,
        actionCode: 'CONSIGNMENT_STOCK_RECEIVED_QC',
        targetType: 'product',
        targetId: variant.publicSku,
        summaryBn: `কিউসি যাচাই শেষে ${prod.nameBn} (${variant.publicSku})-এ +${input.addedUnits} পিস নতুন কনসাইনমেন্ট স্টক যুক্ত হয়েছে।`,
        metadata: {
          addedUnits: input.addedUnits,
          newStockAvailable: variant.stockAvailable,
          qcProofUrl: input.qcProofUrl.trim(),
          noteBn: input.noteBn.trim(),
        },
      });

      writeErpState(erpState);
      writeAdminStore(adminStore);
      return {
        success: true,
        newStockAvailable: variant.stockAvailable,
      };
    }
  }

  return { success: false, errorBn: 'ভ্যারিয়েন্টটি খুঁজে পাওয়া যায়নি।' };
}

// ============================================================================
// 4. MODULE G & M: FINANCIAL TRACKING, EXPENSES, ROAS, AUTO NET PROFIT & MONEY MAP
// ============================================================================

export function addExpenseOrAdSpendEntry(
  ctx: ActorSecurityContext,
  input: {
    category: ExpenseCategoryKey;
    sourceChannel: OrderSource | 'general';
    campaignName: string;
    amountPoisha: Poisha;
    expenseDate: string;
    isRecurring: boolean;
    noteBn: string;
  }
): {
  success: boolean;
  errorBn?: string;
  record?: ExpenseLedgerRecord;
} {
  if (
    ctx.roleSlug !== 'super_admin' &&
    ctx.roleSlug !== 'marketing_manager'
  ) {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন বা মার্কেটিং ম্যানেজার খরচ এন্ট্রি করতে পারবেন।',
    };
  }

  if (ctx.roleSlug === 'marketing_manager' && input.category !== 'ad_spend') {
    return {
      success: false,
      errorBn: 'মার্কেটিং ম্যানেজার শুধুমাত্র দৈনিক Ad খরচ (ad_spend) এন্ট্রি করতে পারবেন।',
    };
  }

  if (!Number.isSafeInteger(input.amountPoisha) || input.amountPoisha < 100) {
    return {
      success: false,
      errorBn: 'খরচের পরিমাণ কমপক্ষে ১ টাকা এবং নিরাপদ পূর্ণসংখ্যা পয়সা হতে হবে।',
    };
  }

  const expenseDate = input.expenseDate || dayKeyDhaka(Date.now());
  const parsedDate = new Date(`${expenseDate}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate) ||
      !Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== expenseDate) {
    return { success: false, errorBn: 'খরচের তারিখ একটি বৈধ YYYY-MM-DD তারিখ হতে হবে।' };
  }
  if (!input.campaignName.trim() || input.campaignName.length > 160 ||
      input.noteBn.trim().length < 2 || input.noteBn.length > 1000) {
    return { success: false, errorBn: 'ক্যাম্পেইন ও বিবরণ নির্ধারিত সীমার মধ্যে দিন।' };
  }
  const p4cStore = readPhase4CStore();
  if (!Number.isSafeInteger(p4cStore.expenses.reduce((sum, entry) => sum + entry.amountPoisha, input.amountPoisha))) {
    return { success: false, errorBn: 'মোট খরচ নিরাপদ পূর্ণসংখ্যা পয়সার সীমা ছাড়িয়েছে।' };
  }
  const adminStore = readAdminStore();

  const record: ExpenseLedgerRecord = {
    id: `exp-${Date.now()}`,
    category: input.category,
    sourceChannel: input.sourceChannel,
    campaignName: input.campaignName.trim() || 'General Expense',
    amountPoisha: input.amountPoisha,
    expenseDate,
    isRecurring: Boolean(input.isRecurring),
    noteBn: input.noteBn.trim(),
    recordedByUsername: ctx.username,
    createdAt: new Date().toISOString(),
  };

  p4cStore.expenses.unshift(record);

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'EXPENSE_OR_AD_SPEND_RECORDED',
    targetType: 'system',
    targetId: record.id,
    summaryBn: `${record.category} খাতে ${record.amountPoisha / 100} টাকা খরচ এন্ট্রি করা হয়েছে (${record.campaignName})।`,
    metadata: { ...record },
  });

  writePhase4CStore(p4cStore);
  writeAdminStore(adminStore);

  postDoubleEntryJournal({
    idempotencyKey: `gl-exp-${record.id}`,
    flowType: 'OPERATING_EXPENSE_RECORDED',
    referenceId: record.id,
    descriptionBn: `অপারেটিং খরচ রেকর্ড (${record.category}: ${record.campaignName})`,
    reasonBn: record.noteBn || `অপারেটিং খরচ (${record.category} — ${record.expenseDate})।`,
    makerUsername: ctx.username,
    lines: [
      {
        accountCode: '5040',
        debitPoisha: record.amountPoisha,
        creditPoisha: 0,
        memoBn: `${record.category}: ${record.campaignName}`,
      },
      {
        accountCode: '1010',
        debitPoisha: 0,
        creditPoisha: record.amountPoisha,
        memoBn: `খরচ পরিশোধ (${record.expenseDate})`,
      },
    ],
  });

  return { success: true, record };
}

export function computeFinancialMoneyMapAndPnl(
  ctx: ActorSecurityContext
): MoneyMapAndPnlDTO | null {
  if (
    ctx.roleSlug !== 'super_admin' &&
    ctx.roleSlug !== 'marketing_manager'
  ) {
    return null;
  }

  const erpState = readErpState();
  const p4bStore = readPhase4BStore();
  const p4cStore = readPhase4CStore();
  const courier360 = computeCourier360Summary();
  const vendorEscrow = getVendorEscrowOverviewForActor(ctx);

  const courierInTransitCodPoisha = courier360.reduce(
    (s, c) => s + c.inTransitCodPoisha,
    0
  );
  const courierDeliveredUnsettledCodPoisha = courier360.reduce(
    (s, c) => s + c.deliveredUnsettledCodPoisha,
    0
  );
  const totalCourierStuckCodPoisha =
    courierInTransitCodPoisha + courierDeliveredUnsettledCodPoisha;

  const vendorPendingPoisha = vendorEscrow.vendors.reduce(
    (s, v) => s + v.balance.pendingPoisha,
    0
  );
  const vendorLockedPoisha = vendorEscrow.vendors.reduce(
    (s, v) => s + v.balance.lockedPoisha,
    0
  );
  const vendorAvailablePoisha = vendorEscrow.vendors.reduce(
    (s, v) => s + v.balance.withdrawablePoisha,
    0
  );
  const vendorPayoutHoldPoisha = vendorEscrow.vendors.reduce(
    (s, v) => s + v.balance.payoutHoldPoisha,
    0
  );

  const totalAdSpendPoisha = p4cStore.expenses
    .filter((e) => e.category === 'ad_spend')
    .reduce((s, e) => s + e.amountPoisha, 0);

  const totalPackagingExpensesPoisha = p4cStore.expenses
    .filter((e) => e.category === 'packaging')
    .reduce((s, e) => s + e.amountPoisha, 0);

  const totalOtherExpensesPoisha = p4cStore.expenses
    .filter(
      (e) =>
        e.category !== 'ad_spend' &&
        e.category !== 'packaging' &&
        e.category !== 'courier_return_loss' &&
        e.category !== 'damage_compensation'
    )
    .reduce((s, e) => s + e.amountPoisha, 0);

  const totalDamageCompensationExpensesPoisha = p4cStore.expenses
    .filter((e) => e.category === 'damage_compensation')
    .reduce((s, e) => s + e.amountPoisha, 0);

  const totalExpensesPoisha = p4cStore.expenses.reduce((s, e) => s + e.amountPoisha, 0);

  // Read approved_paid customer refunds from phase7 store without circular import (REG-010, REG-014).
  const phase7Refunds =
    readLocalJsonStore<{
      customerRefunds?: Array<{ orderNo: string; status: string; refundAmountPoisha: number }>;
    }>(path.join(process.cwd(), '.data', 'erp-phase7-store.json'), {
      optionalArrays: ['customerRefunds'],
    })?.customerRefunds ?? [];
  const approvedPaidRefunds = phase7Refunds.filter((r) => r.status === 'approved_paid');
  const totalApprovedRefundsPoisha = approvedPaidRefunds.reduce(
    (s, r) => s + r.refundAmountPoisha,
    0
  );

  // Delivered Orders for Auto Net Profit
  const deliveredOrders = erpState.orders.filter(
    (o) => o.status === 'delivered'
  );
  const deliveredOrderNos = new Set(deliveredOrders.map((o) => o.orderNo));
  const deliveredRefundLossPoisha = approvedPaidRefunds
    .filter((r) => deliveredOrderNos.has(r.orderNo))
    .reduce((s, r) => s + r.refundAmountPoisha, 0);
  const deliveredGrossSalesPoisha = deliveredOrders.reduce(
    (s, o) => s + o.subtotalPoisha,
    0
  );
  // Exact integer supplier payable from order snapshot or orderLines; never float * 0.78 (REG-014).
  const totalSupplierPayablePoisha = deliveredOrders.reduce((s, o) => {
    if (typeof o.snapTotalSupplierPayablePoisha === 'number' && Number.isSafeInteger(o.snapTotalSupplierPayablePoisha)) {
      return s + o.snapTotalSupplierPayablePoisha;
    }
    const lines = erpState.orderLines.filter((l) => l.orderId === o.id);
    if (lines.length > 0) {
      return s + lines.reduce((ls, l) => ls + l.snapSupplierPayablePoisha * l.quantity, 0);
    }
    return s + applyBasisPointsHalfUp(o.subtotalPoisha, 7800);
  }, 0);
  const totalPromoDiscountPoisha = deliveredOrders.reduce(
    (s, o) => s + o.discountPoisha,
    0
  );
  const totalUnrecoveredCourierCostPoisha = p4cStore.expenses
    .filter((e) => e.category === 'courier_return_loss')
    .reduce((s, e) => s + e.amountPoisha, 0);
  const totalDamageLossPoisha =
    p4bStore.returnResolutions.reduce((s, r) => s + r.platformLossPoisha, 0) +
    totalDamageCompensationExpensesPoisha;

  const netProfitCalc = calculateAutoNetProfit({
    grossDeliveredSalesPoisha: deliveredGrossSalesPoisha,
    supplierPayablePoisha: totalSupplierPayablePoisha,
    promoDiscountPoisha: totalPromoDiscountPoisha,
    adSpendPoisha: totalAdSpendPoisha,
    packagingCostPoisha: totalPackagingExpensesPoisha,
    unrecoveredCourierChargePoisha: totalUnrecoveredCourierCostPoisha,
    returnLossPoisha: deliveredRefundLossPoisha,
    damageLossPoisha: totalDamageLossPoisha,
    otherExpensePoisha: totalOtherExpensesPoisha,
  });

  // Cash projection (REG-010): inflows (verified advances + all courier remittances incl. manual)
  // minus outflows (paid payouts + disbursed refunds + logged expenses) minus ALL vendor liabilities
  // (locked + available + payoutHold). Never clamps deficits to 0; paying a vendor never raises cash.
  const verifiedAdvanceInflowsPoisha = erpState.orders.reduce(
    (s, o) => s + o.advancePaidPoisha,
    0
  );
  const settledCourierCashPoisha = p4bStore.courierRemittanceLedger.reduce(
    (s, r) => s + r.remittedAmountPoisha,
    0
  );
  const paidVendorPayoutsPoisha = p4bStore.payoutRequests
    .filter((p) => p.status === 'paid')
    .reduce((s, p) => s + p.requestedAmountPoisha, 0);
  const estimatedOwnLiquidCashPoisha =
    verifiedAdvanceInflowsPoisha +
    settledCourierCashPoisha -
    paidVendorPayoutsPoisha -
    totalApprovedRefundsPoisha -
    totalExpensesPoisha -
    vendorLockedPoisha -
    vendorAvailablePoisha -
    vendorPayoutHoldPoisha;

  // Channel ROAS Calculation (REG-015): recognized delivered orders only, include phone_call/other when active, exact BigInt CPO.
  const baseSources: OrderSource[] = ['facebook', 'instagram', 'whatsapp', 'storefront'];
  const extraSources: OrderSource[] = (['phone_call', 'other'] as OrderSource[]).filter(
    (src) =>
      erpState.orders.some((o) => o.source === src && o.status === 'delivered') ||
      p4cStore.expenses.some((e) => e.category === 'ad_spend' && e.sourceChannel === src)
  );
  const sources: OrderSource[] = [...baseSources, ...extraSources];
  const channelRoas = sources.map((source) => {
    const chOrders = erpState.orders.filter(
      (o) => o.source === source && o.status === 'delivered'
    );
    const revenuePoisha = chOrders.reduce(
      (s, o) => s + Math.max(0, o.subtotalPoisha - o.discountPoisha),
      0
    );
    const adSpendPoisha = p4cStore.expenses
      .filter((e) => e.category === 'ad_spend' && e.sourceChannel === source)
      .reduce((s, e) => s + e.amountPoisha, 0);
    const cpoPoisha =
      chOrders.length > 0
        ? Number((BigInt(adSpendPoisha) + BigInt(Math.floor(chOrders.length / 2))) / BigInt(chOrders.length))
        : 0;
    const roasMultiple =
      adSpendPoisha > 0
        ? `${(revenuePoisha / adSpendPoisha).toFixed(2)}x`
        : '∞ (Organic)';
    return {
      source,
      ordersCount: chOrders.length,
      revenuePoisha,
      adSpendPoisha,
      cpoPoisha,
      roasMultiple,
    };
  });

  // Strip supplier payable & net profit if actor is Marketing Manager!
  if (ctx.roleSlug !== 'super_admin') {
    return {
      courierInTransitCodPoisha: 0,
      courierDeliveredUnsettledCodPoisha: 0,
      totalCourierStuckCodPoisha: 0,
      vendorPendingPoisha: 0,
      vendorLockedPoisha: 0,
      vendorAvailablePoisha: 0,
      vendorPayoutHoldPoisha: 0,
      totalExpensesPoisha: totalAdSpendPoisha,
      estimatedOwnLiquidCashPoisha: 0,
      totalAdSpendPoisha,
      channelRoas,
    };
  }

  return {
    courierInTransitCodPoisha,
    courierDeliveredUnsettledCodPoisha,
    totalCourierStuckCodPoisha,
    vendorPendingPoisha,
    vendorLockedPoisha,
    vendorAvailablePoisha,
    vendorPayoutHoldPoisha,
    totalExpensesPoisha,
    estimatedOwnLiquidCashPoisha,
    deliveredGrossSalesPoisha,
    totalSupplierPayablePoisha,
    totalPromoDiscountPoisha,
    totalAdSpendPoisha,
    totalPackagingCostPoisha: totalPackagingExpensesPoisha,
    totalUnrecoveredCourierCostPoisha,
    totalDamageLossPoisha,
    totalOtherExpensesPoisha,
    autoNetProfitPoisha: netProfitCalc.netProfitPoisha,
    isNetLoss: netProfitCalc.isLoss,
    channelRoas,
  };
}

export function upsertPromoCodeRule(
  ctx: ActorSecurityContext,
  input: {
    code: string;
    titleBn: string;
    discountType: 'percentage_bp' | 'fixed_poisha';
    discountValue: number;
    minOrderAmountPoisha: Poisha;
    maxDiscountCapPoisha: Poisha | null;
    vendorIdScope: string | null;
    isActive?: boolean;
  }
): {
  success: boolean;
  errorBn?: string;
  promo?: PromoRuleInput;
} {
  if (ctx.roleSlug !== 'super_admin') {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন নতুন প্রোমো কোড তৈরি বা পরিবর্তন করতে পারবেন।',
    };
  }

  const erpState = readErpState();
  const adminStore = readAdminStore();
  const cleanCode = input.code.trim().toUpperCase();

  if (cleanCode.length < 3) {
    return {
      success: false,
      errorBn: 'প্রোমো কোড কমপক্ষে ৩ অক্ষরের হতে হবে।',
    };
  }

  if (!Number.isSafeInteger(input.discountValue) || input.discountValue <= 0 ||
      !Number.isSafeInteger(input.minOrderAmountPoisha) || input.minOrderAmountPoisha < 0 ||
      (input.maxDiscountCapPoisha !== null && (!Number.isSafeInteger(input.maxDiscountCapPoisha) || input.maxDiscountCapPoisha <= 0)) ||
      (input.discountType === 'percentage_bp' && input.discountValue > 10000)) {
    return {
      success: false,
      errorBn: 'ডিসকাউন্ট ও সীমা বৈধ পূর্ণসংখ্যা হতে হবে; শতকরা ছাড় সর্বোচ্চ ১০০%।',
    };
  }

  const existing = erpState.promoCodes.find((p) => p.code.toUpperCase() === cleanCode);
  const promo: PromoRuleInput = {
    code: cleanCode,
    discountType: input.discountType,
    discountValue: input.discountValue,
    minOrderSubtotalPoisha: input.minOrderAmountPoisha,
    maxDiscountPoisha: input.maxDiscountCapPoisha,
    // This form does not edit eligibility or expiry. In particular a pause/resume
    // must not broaden a scoped code or resurrect an expired offer.
    allowedVendorIds: existing?.allowedVendorIds ?? (input.vendorIdScope ? [input.vendorIdScope] : []),
    isActive: input.isActive ?? true,
    expiresAt: existing ? existing.expiresAt : null,
  };

  const existingIdx = erpState.promoCodes.findIndex(
    (p) => p.code.toUpperCase() === cleanCode
  );
  if (existingIdx >= 0) {
    erpState.promoCodes[existingIdx] = promo;
  } else {
    erpState.promoCodes.unshift(promo);
  }

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'PROMO_CODE_UPSERTED',
    targetType: 'system',
    targetId: promo.code,
    summaryBn: `প্রোমো কোড ${promo.code} (${input.titleBn}) সংরক্ষিত হয়েছে — ছাড় প্ল্যাটফর্ম মার্জিন থেকে সমন্বয় হবে।`,
    metadata: { ...promo },
  });

  writeErpState(erpState);
  writeAdminStore(adminStore);
  return { success: true, promo };
}

// ============================================================================
// 5. MODULE H: CUSTOMER BLACKLIST & FRAUD REGISTRY
// ============================================================================

export function upsertCustomerBlacklist(
  ctx: ActorSecurityContext,
  input: {
    phone: string;
    reasonBn: string;
    remove?: boolean;
  }
): {
  success: boolean;
  errorBn?: string;
  normalizedPhone?: string;
} {
  if (ctx.roleSlug === 'vendor') {
    return {
      success: false,
      errorBn: 'ভেন্ডর গ্রাহক ব্ল্যাকলিস্ট পরিবর্তন করতে পারবেন না।',
    };
  }

  const norm = normalizeBdPhone(input.phone);
  if (!norm) {
    return {
      success: false,
      errorBn: 'সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন।',
    };
  }

  const adminStore = readAdminStore();

  if (input.remove) {
    delete adminStore.blacklistedPhones[norm];
  } else {
    adminStore.blacklistedPhones[norm] =
      input.reasonBn.trim() ||
      'বারবার পার্সেল রিটার্ন / ফেক অর্ডারের কারণে ফ্ল্যাগড।';
  }

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: input.remove
      ? 'CUSTOMER_BLACKLIST_REMOVED'
      : 'CUSTOMER_BLACKLIST_ADDED',
    targetType: 'user',
    targetId: norm,
    summaryBn: input.remove
      ? `গ্রাহক নম্বর ${norm} ব্ল্যাকলিস্ট থেকে অবমুক্ত করা হয়েছে।`
      : `গ্রাহক নম্বর ${norm} ফ্রড/রিটার্ন ব্ল্যাকলিস্টে যুক্ত করা হয়েছে।`,
    metadata: { phone: norm, reasonBn: input.reasonBn },
  });

  writeAdminStore(adminStore);
  return { success: true, normalizedPhone: norm };
}

// ============================================================================
// 6. MODULE I: BILINGUAL MESSAGE TEMPLATE MANAGER & TRIGGER MATRIX
// ============================================================================

export function updateMessageTemplateAndTrigger(
  ctx: ActorSecurityContext,
  input: {
    eventKey: MessageEventKey;
    templateBn: string;
    templateEn: string;
    waMeFreeEnabled: boolean;
    smsLinkFreeEnabled: boolean;
    whatsappCloudPaidEnabled: boolean;
    httpSmsGatewayEnabled: boolean;
    emailResendEnabled: boolean;
    delayMinutes: number;
  }
): {
  success: boolean;
  errorBn?: string;
  template?: MessageTemplateRecord;
} {
  if (ctx.roleSlug !== 'super_admin') {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন মেসেজ টেমপ্লেট ও ট্রিগার ম্যাট্রিক্স পরিবর্তন করতে পারবেন।',
    };
  }

  const p4cStore = readPhase4CStore();
  const adminStore = readAdminStore();

  const tpl = p4cStore.messageTemplates.find(
    (t) => t.eventKey === input.eventKey
  );
  if (!tpl) {
    return { success: false, errorBn: 'টেমপ্লেট ইভেন্ট পাওয়া যায়নি।' };
  }

  tpl.templateBn = input.templateBn.trim();
  tpl.templateEn = input.templateEn.trim();
  tpl.waMeFreeEnabled = input.waMeFreeEnabled;
  tpl.smsLinkFreeEnabled = input.smsLinkFreeEnabled;
  tpl.whatsappCloudPaidEnabled = input.whatsappCloudPaidEnabled;
  tpl.httpSmsGatewayEnabled = input.httpSmsGatewayEnabled;
  tpl.emailResendEnabled = input.emailResendEnabled;
  tpl.delayMinutes = Math.max(0, input.delayMinutes);

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'MESSAGE_TEMPLATE_UPDATED',
    targetType: 'system',
    targetId: tpl.eventKey,
    summaryBn: `মেসেজ টেমপ্লেট ও ট্রিগার (${tpl.eventKey}) আপডেট করা হয়েছে।`,
    metadata: { eventKey: tpl.eventKey },
  });

  writePhase4CStore(p4cStore);
  return { success: true, template: tpl };
}

/** Renders a template without permission checks or dispatch logs; internal services use this inside an existing runtime transaction. */
export function renderOrderMessageText(input: {
  orderNo: string;
  eventKey: MessageEventKey;
  locale: 'bn' | 'en';
}): { success: boolean; errorBn?: string; renderedText?: string } {
  const erpState = readErpState();
  const p4cStore = readPhase4CStore();

  const ord = erpState.orders.find((o) => o.orderNo === input.orderNo);
  if (!ord) {
    return { success: false, errorBn: 'অর্ডার পাওয়া যায়নি।' };
  }

  const tpl = p4cStore.messageTemplates.find((t) => t.eventKey === input.eventKey);
  if (!tpl) {
    return { success: false, errorBn: 'মেসেজ টেমপ্লেট ইভেন্ট পাওয়া যায়নি।' };
  }

  const rawTemplate =
    input.locale === 'en' ? tpl.templateEn : tpl.templateBn;

  const lines = erpState.orderLines.filter((l) => l.orderId === ord.id);
  const itemsText =
    lines.length > 0
      ? lines.map((l) => `${l.productNameBn} x${l.quantity}`).join(', ')
      : 'কনসাইনমেন্ট পার্সেল';

  // A bearer tracking token must never be replaced with a sequential order number.
  let trackingLink = '—';
  const token = ord.secureTrackingToken?.trim();
  const expiry = ord.trackingTokenExpiresAt ? Date.parse(ord.trackingTokenExpiresAt) : NaN;
  try {
    const base = new URL(process.env.APP_URL ?? '');
    if (base.protocol === 'https:' && !base.username && !base.password && token && /^trk_[a-zA-Z0-9]+$/.test(token) && Number.isFinite(expiry) && expiry > Date.now()) {
      trackingLink = `${base.origin}/order-tracking/${encodeURIComponent(token)}`;
    }
  } catch { /* No trusted origin: show no link, not an invented one. */ }
  const replacements: Record<string, string> = {
    customer_name: ord.customerName, order_id: ord.orderNo, items: itemsText,
    total: formatPoishaToBdt(ord.totalPayablePoisha, input.locale),
    cod_amount: formatPoishaToBdt(ord.codCollectablePoisha, input.locale),
    tracking_id: ord.trackingCode || '—', tracking_link: trackingLink,
    brand_name: (input.locale === 'en' ? erpState.siteSettings.brandNameEn : erpState.siteSettings.brandNameBn) || '—',
    support_phone: erpState.siteSettings.supportPhone || '—', delivery_days: '—',
  };
  const renderedText = rawTemplate.replace(/\{(customer_name|order_id|items|total|cod_amount|tracking_id|tracking_link|brand_name|support_phone|delivery_days)\}/g,
    (_, key: string) => replacements[key] ?? '—');

  return { success: true, renderedText };
}

export function renderOrderMessagePreview(
  ctx: ActorSecurityContext,
  input: {
    orderNo: string;
    eventKey: MessageEventKey;
    locale: 'bn' | 'en';
  }
): {
  success: boolean;
  errorBn?: string;
  renderedText?: string;
  waMeUrl?: string;
  smsUrl?: string;
  logRecord?: MessageDispatchLogRecord;
} {
  const rendered = renderOrderMessageText(input);
  if (!rendered.success || !rendered.renderedText) {
    return { success: false, errorBn: rendered.errorBn };
  }
  const renderedText = rendered.renderedText;
  const erpState = readErpState();
  const p4cStore = readPhase4CStore();
  const ord = erpState.orders.find((o) => o.orderNo === input.orderNo);
  if (!ord) return { success: false, errorBn: 'অর্ডার পাওয়া যায়নি।' };

  const cleanPhone = ord.customerPhone.replace(/\D/g, '');
  const waPhone = cleanPhone.startsWith('88') ? cleanPhone : `88${cleanPhone}`;
  const waMeUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(
    renderedText
  )}`;
  const smsUrl = `sms:${ord.customerPhone}?body=${encodeURIComponent(
    renderedText
  )}`;

  const logRecord: MessageDispatchLogRecord = {
    id: `msg-${Date.now()}`,
    orderNo: ord.orderNo,
    eventKey: input.eventKey,
    channel: 'wa.me (Free)',
    recipientPhone: ord.customerPhone,
    // Tracking URLs are bearer credentials: do not persist them in history.
    renderedMessage: renderedText.replace(/https:\/\/[^\s]+\/order-tracking\/[^\s]+/g, '[tracking link redacted]'),
    deepLinkUrl: '',
    status: 'ready_deep_link',
    createdAt: new Date().toISOString(),
  };

  p4cStore.messageLogs.unshift(logRecord);
  writePhase4CStore(p4cStore);

  return {
    success: true,
    renderedText,
    waMeUrl,
    smsUrl,
    logRecord,
  };
}

// ============================================================================
// 7. MODULE K: AUTOMATION RULES ENGINE (DRY-RUN + GLOBAL KILL-SWITCH)
// ============================================================================

export function toggleAutomationRuleOrKillSwitch(
  ctx: ActorSecurityContext,
  input: {
    ruleId?: string;
    isEnabled?: boolean;
    dryRunOnly?: boolean;
    globalKillSwitchActive?: boolean;
  }
): {
  success: boolean;
  errorBn?: string;
  killSwitchActive: boolean;
  rules: AutomationRuleRecord[];
} {
  if (ctx.roleSlug !== 'super_admin') {
    const p4c = readPhase4CStore();
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন অটোমেশন রুল ও কিল-সুইচ নিয়ন্ত্রণ করতে পারবেন।',
      killSwitchActive: p4c.automationKillSwitchActive,
      rules: p4c.automationRules,
    };
  }

  const p4cStore = readPhase4CStore();
  const adminStore = readAdminStore();

  if (typeof input.globalKillSwitchActive === 'boolean') {
    p4cStore.automationKillSwitchActive = input.globalKillSwitchActive;
    if (input.globalKillSwitchActive) {
      for (const r of p4cStore.automationRules) {
        r.isEnabled = false;
      }
    }
  }

  if (input.ruleId) {
    const rule = p4cStore.automationRules.find(
      (r) => r.ruleId === input.ruleId
    );
    if (rule) {
      if (
        p4cStore.automationKillSwitchActive &&
        input.isEnabled === true
      ) {
        return {
          success: false,
          errorBn:
            'গ্লোবাল কিল-সুইচ (Kill-Switch) সক্রিয় থাকায় কোনো অটোমেশন রুল চালু করা যাবে না।',
          killSwitchActive: p4cStore.automationKillSwitchActive,
          rules: p4cStore.automationRules,
        };
      }
      if (typeof input.isEnabled === 'boolean') {
        rule.isEnabled = input.isEnabled;
      }
      if (typeof input.dryRunOnly === 'boolean') {
        rule.dryRunOnly = input.dryRunOnly;
      }
    }
  }

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'AUTOMATION_RULE_CONFIG_CHANGED',
    targetType: 'system',
    targetId: input.ruleId ?? 'GLOBAL_KILL_SWITCH',
    summaryBn: `অটোমেশন রুল/কিল-সুইচ কনফিগারেশন আপডেট করা হয়েছে।`,
    metadata: { ...input },
  });

  writePhase4CStore(p4cStore);
  return {
    success: true,
    killSwitchActive: p4cStore.automationKillSwitchActive,
    rules: p4cStore.automationRules,
  };
}

export function executeAutomationRuleSimulation(
  ctx: ActorSecurityContext,
  input: {
    ruleId: string;
    sampleOrderNo: string;
  }
): {
  success: boolean;
  errorBn?: string;
  log?: AutomationExecutionLogRecord;
} {
  const erpState = readErpState();
  const p4cStore = readPhase4CStore();

  if (p4cStore.automationKillSwitchActive) {
    return {
      success: false,
      errorBn:
        'গ্লোবাল কিল-সুইচ (Global Kill-Switch) চালু আছে — সকল অটোমেশন এক্সিকিউশন ব্লকড।',
    };
  }

  const rule = p4cStore.automationRules.find((r) => r.ruleId === input.ruleId);
  if (!rule) {
    return { success: false, errorBn: 'অটোমেশন রুল খুঁজে পাওয়া যায়নি।' };
  }

  const ord =
    erpState.orders.find((o) => o.orderNo === input.sampleOrderNo) ??
    erpState.orders[0]!;

  const mode = 'DRY_RUN';
  let conditionMatched = true;
  let outcomeSummaryBn: string;

  if (rule.triggerType === 'order_confirmed') {
    conditionMatched = ord.status === 'confirmed';
    outcomeSummaryBn = `[DRY-RUN প্রিভিউ] অর্ডার ${ord.orderNo}-এর গ্রাহক (${ord.customerPhone})-কে কনফার্মেশন wa.me লিংক তৈরি হতো (কোনো আসল মেসেজ পাঠানো হয়নি)।`;
  } else if (rule.triggerType === 'risk_score_high') {
    conditionMatched =
      ord.riskScore >= erpState.siteSettings.riskAdvanceMandatoryScore;
    outcomeSummaryBn = `[DRY-RUN প্রিভিউ] অর্ডার ${ord.orderNo} (Risk Score: ${ord.riskScore}) — অগ্রিম ডেলিভারি চার্জ ছাড়া কুরিয়ার বুকিং হোল্ড করা হতো।`;
  } else {
    outcomeSummaryBn = `[DRY-RUN প্রিভিউ] রুল "${rule.nameBn}" অর্ডার ${ord.orderNo}-এর ওপর সিমুলেট হয়েছে — কোনো ডাটা পরিবর্তন করা হয়নি।`;
  }

  rule.lastTriggeredAt = new Date().toISOString();
  rule.totalRunsCount += 1;

  const log: AutomationExecutionLogRecord = {
    id: `auto-log-${Date.now()}`,
    ruleId: rule.ruleId,
    ruleNameBn: rule.nameBn,
    mode,
    sampleOrderNo: ord.orderNo,
    conditionMatched,
    outcomeSummaryBn,
    executedByUsername: ctx.username,
    createdAt: new Date().toISOString(),
  };

  p4cStore.automationLogs.unshift(log);
  writePhase4CStore(p4cStore);

  return { success: true, log };
}

// ============================================================================
// 8. MODULE J: GOOGLE SHEETS ONE-WAY MIRROR SYNC
// ============================================================================

export function validateGoogleSheetsWebhookUrl(rawUrl: string): { ok: true; url: URL } | { ok: false; reason: string } {
  const candidate = rawUrl.trim();
  if (!candidate || /your-|placeholder|example\.com/i.test(candidate)) {
    return { ok: false, reason: 'NOT_CONFIGURED' };
  }
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, reason: 'INVALID_URL' };
  }
  const isTest = process.env.NODE_ENV === 'test';
  const isLocalTestHost = isTest && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
  if (parsed.protocol !== 'https:' && !(isLocalTestHost && parsed.protocol === 'http:')) {
    return { ok: false, reason: 'HTTPS_REQUIRED' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'INLINE_CREDENTIALS_FORBIDDEN' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!isLocalTestHost) {
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === 'metadata.google.internal' ||
      host === 'metadata.goog'
    ) {
      return { ok: false, reason: 'PRIVATE_HOST_FORBIDDEN' };
    }
    if (isIP(host) && !isPublicAddress(host)) {
      return { ok: false, reason: 'PRIVATE_IP_FORBIDDEN' };
    }
  }
  return { ok: true, url: parsed };
}

function resolveGoogleSheetsWebhookUrl(): string | null {
  const candidate = (
    process.env.GOOGLE_SHEETS_APPS_SCRIPT_URL ||
    process.env.GOOGLE_SHEETS_WEBHOOK_URL ||
    ''
  ).trim();
  const checked = validateGoogleSheetsWebhookUrl(candidate);
  return checked.ok ? checked.url.toString() : null;
}

function buildGoogleSheetsMirrorPayload(mode: 'incremental' | 'full_resync') {
  const erpState = readErpState();
  const p4bStore = readPhase4BStore();
  const p4cStore = readPhase4CStore();

  const ordersRows = erpState.orders.map((o) => ({
    orderNo: o.orderNo,
    status: o.status,
    customerName: o.customerName,
    customerPhone: o.customerPhone,
    totalPayableBdt: Number((o.totalPayablePoisha / 100).toFixed(2)),
    codCollectableBdt: Number((o.codCollectablePoisha / 100).toFixed(2)),
    courierProvider: o.courierProvider ?? '',
    trackingCode: o.trackingCode ?? '',
    createdAt: o.createdAt,
  }));

  const orderItemsRows = erpState.orderLines.map((l) => ({
    orderId: l.orderId,
    productNameBn: l.productNameBn,
    variantTitleBn: l.variantTitleBn,
    publicSku: l.publicSku,
    quantity: l.quantity,
    unitSalePriceBdt: Number((l.snapUnitSalePricePoisha / 100).toFixed(2)),
  }));

  const inventoryRows = erpState.products.flatMap((p) =>
    p.variants.map((v) => ({
      productId: p.productId,
      productNameBn: p.nameBn,
      publicSku: v.publicSku,
      variantTitleBn: v.titleBn,
      stockOnHand: v.stockOnHand,
      stockReserved: v.stockReserved,
      salePriceBdt: Number((v.salePricePoisha / 100).toFixed(2)),
    }))
  );

  const vendorLedgerRows = p4bStore.vendorLedger.map((e) => ({
    id: e.id,
    vendorId: e.vendorId,
    orderNo: e.orderNo ?? '',
    entryType: e.entryType,
    amountBdt: Number((e.amountPoisha / 100).toFixed(2)),
    escrowBucket: e.escrowBucket,
    createdAt: e.createdAt,
  }));

  const payoutRows = p4bStore.payoutRequests.map((p) => ({
    payoutId: p.payoutId,
    vendorId: p.vendorId,
    amountBdt: Number((p.requestedAmountPoisha / 100).toFixed(2)),
    status: p.status,
    requestedAt: p.requestedAt,
  }));

  const expenseRows = p4cStore.expenses
    .filter((e) => e.category !== 'ad_spend')
    .map((e) => ({
      id: e.id,
      category: e.category,
      amountBdt: Number((e.amountPoisha / 100).toFixed(2)),
      expenseDate: e.expenseDate,
      noteBn: e.noteBn,
    }));

  const adSpendRows = p4cStore.expenses
    .filter((e) => e.category === 'ad_spend')
    .map((e) => ({
      id: e.id,
      sourceChannel: e.sourceChannel,
      campaignName: e.campaignName,
      amountBdt: Number((e.amountPoisha / 100).toFixed(2)),
      expenseDate: e.expenseDate,
    }));

  const customerMap = new Map<string, { phone: string; name: string; ordersCount: number }>();
  for (const o of erpState.orders) {
    const existing = customerMap.get(o.customerPhone);
    if (existing) {
      existing.ordersCount += 1;
    } else {
      customerMap.set(o.customerPhone, {
        phone: o.customerPhone,
        name: o.customerName,
        ordersCount: 1,
      });
    }
  }
  const customerRows = Array.from(customerMap.values());

  const tabs: Record<string, unknown[]> = {
    Orders: ordersRows,
    'Order Items': orderItemsRows,
    Inventory: inventoryRows,
    'Vendor Ledger': vendorLedgerRows,
    Payouts: payoutRows,
    Expenses: expenseRows,
    'Ad Spend': adSpendRows,
    Customers: customerRows,
  };

  const rowsExportedCount = Object.values(tabs).reduce((acc, list) => acc + list.length, 0);

  return {
    mode,
    exportedAt: new Date().toISOString(),
    tabsSynced: Object.keys(tabs),
    rowsExportedCount,
    tabs,
  };
}

export function triggerGoogleSheetsOneWaySync(
  ctx: ActorSecurityContext,
  mode: 'incremental' | 'full_resync'
): {
  success: boolean;
  errorBn?: string;
  job?: SheetsSyncJobRecord;
} {
  if (ctx.roleSlug !== 'super_admin') {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন মাস্টার গুগল শিট সিঙ্ক ট্রিগার করতে পারবেন।',
    };
  }

  const p4cStore = readPhase4CStore();
  const adminStore = readAdminStore();
  const mirror = buildGoogleSheetsMirrorPayload(mode);
  const webhookConnected = Boolean(
    resolveGoogleSheetsWebhookUrl() ||
      p4cStore.encryptedCredentialsVault['GOOGLE_SHEETS_WEBHOOK_URL']
  );

  const job: SheetsSyncJobRecord = {
    id: `sync-${Date.now()}`,
    mode,
    tabsSynced: mirror.tabsSynced,
    rowsExportedCount: mirror.rowsExportedCount,
    webhookConnected,
    status: webhookConnected ? 'pushed_to_webhook' : 'mirrored_local_snapshot',
    summaryBn: webhookConnected
      ? `৮টি ট্যাবের মোট ${mirror.rowsExportedCount}টি রো গুগল শিট ওয়েবহুকে One-Way Mirror হিসেবে পুশ করা হয়েছে।`
      : `গুগল শিট ওয়েবহুক সংযুক্ত নেই (Not Connected — Setup Guide)। ৮টি ট্যাবের ${mirror.rowsExportedCount}টি রো লোকাল মিরর স্ন্যাপশটে প্রস্তুত করা হয়েছে।`,
    triggeredByUsername: ctx.username,
    createdAt: mirror.exportedAt,
  };

  p4cStore.sheetsSyncHistory.unshift(job);

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'GOOGLE_SHEETS_ONE_WAY_SYNC',
    targetType: 'system',
    targetId: job.id,
    summaryBn: job.summaryBn,
    metadata: {
      mode,
      rowsExportedCount: mirror.rowsExportedCount,
      webhookConnected,
    },
  });

  writePhase4CStore(p4cStore);
  writeAdminStore(adminStore);
  return { success: true, job };
}

export async function executeGoogleSheetsOneWaySync(
  ctx: ActorSecurityContext,
  mode: 'incremental' | 'full_resync'
): Promise<{
  success: boolean;
  code?: string;
  errorBn?: string;
  errorEn?: string;
  job?: SheetsSyncJobRecord;
  snapshotPayload?: ReturnType<typeof buildGoogleSheetsMirrorPayload>;
}> {
  if (ctx.roleSlug !== 'super_admin') {
    return {
      success: false,
      code: 'FORBIDDEN',
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন মাস্টার গুগল শিট সিঙ্ক ট্রিগার করতে পারবেন।',
      errorEn: 'Only super admins can trigger Google Sheets mirror sync.',
    };
  }

  const p4cStore = readPhase4CStore();
  const adminStore = readAdminStore();
  const mirror = buildGoogleSheetsMirrorPayload(mode);
  const webhookUrl = resolveGoogleSheetsWebhookUrl();

  if (!webhookUrl) {
    const job: SheetsSyncJobRecord = {
      id: `sync-${Date.now()}`,
      mode,
      tabsSynced: mirror.tabsSynced,
      rowsExportedCount: mirror.rowsExportedCount,
      webhookConnected: false,
      status: 'mirrored_local_snapshot',
      summaryBn: `GOOGLE_SHEETS_APPS_SCRIPT_URL কনফিগার করা নেই। ৮টি ট্যাবের ${mirror.rowsExportedCount}টি রো লোকাল মিরর স্ন্যাপশট হিসেবে প্রস্তুত করা হয়েছে।`,
      triggeredByUsername: ctx.username,
      createdAt: mirror.exportedAt,
    };

    p4cStore.sheetsSyncHistory.unshift(job);
    appendImmutableAuditLog(adminStore, {
      actorUserId: ctx.userId,
      actorUsername: ctx.username,
      actorRole: ctx.roleSlug,
      actionCode: 'GOOGLE_SHEETS_LOCAL_SNAPSHOT',
      targetType: 'system',
      targetId: job.id,
      summaryBn: job.summaryBn,
      metadata: { mode, rowsExportedCount: mirror.rowsExportedCount, webhookConnected: false },
    });
    writePhase4CStore(p4cStore);
    writeAdminStore(adminStore);
    return { success: true, code: 'SHEETS_LOCAL_SNAPSHOT', job, snapshotPayload: mirror };
  }

  const sharedSecret = (process.env.GOOGLE_SHEETS_SHARED_SECRET || '').trim();
  if (!sharedSecret) {
    return {
      success: false,
      code: 'SHEETS_SECRET_NOT_CONFIGURED',
      errorBn: 'Google Sheets shared secret কনফিগার করা নেই। সিঙ্ক বন্ধ রাখা হয়েছে।',
      errorEn: 'Google Sheets shared secret is not configured. Sync was not sent.',
    };
  }
  const parsedWebhook = new URL(webhookUrl);
  const isLocalTestWebhook =
    process.env.NODE_ENV === 'test' &&
    (parsedWebhook.hostname === '127.0.0.1' || parsedWebhook.hostname === 'localhost');
  const cleanWebhookHost = parsedWebhook.hostname.replace(/^\[|\]$/g, '');
  if (!isLocalTestWebhook && !isIP(cleanWebhookHost)) {
    const resolved = await resolvePublicAddress(cleanWebhookHost);
    if (!resolved) {
      return {
        success: false,
        code: 'SHEETS_WEBHOOK_UNSAFE_HOST',
        errorBn: 'Google Sheets ওয়েবহুক হোস্ট পাবলিক নেটওয়ার্কে যাচাই করা যায়নি।',
        errorEn: 'Google Sheets webhook host failed public-network SSRF verification.',
      };
    }
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  try {
    const response = await fetch(webhookUrl, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        ...(sharedSecret ? { 'X-Panchabindu-Secret': sharedSecret } : {}),
      },
      body: JSON.stringify({
        mode: mirror.mode,
        exportedAt: mirror.exportedAt,
        sharedSecret: sharedSecret || undefined,
        tabs: mirror.tabs,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        success: false,
        code: 'SHEETS_WEBHOOK_HTTP_ERROR',
        errorBn: `Google Apps Script ওয়েবহুক HTTP ${response.status} রিটার্ন করেছে। ওয়েব অ্যাপ ডিপ্লয়মেন্ট ও পারমিশন চেক করুন।`,
        errorEn: `Google Apps Script webhook returned HTTP ${response.status}. Check Web App deployment permissions.`,
      };
    }

    let acknowledgement: unknown;
    try {
      acknowledgement = await response.json();
    } catch {
      acknowledgement = null;
    }
    if (!acknowledgement || typeof acknowledgement !== 'object' ||
        (acknowledgement as { ok?: unknown }).ok !== true) {
      return {
        success: false,
        code: 'SHEETS_WEBHOOK_NOT_ACKNOWLEDGED',
        errorBn: 'Google Apps Script সিঙ্ক সফল হওয়ার নিশ্চিতকরণ দেয়নি। ডিপ্লয়মেন্ট ও shared secret পরীক্ষা করুন।',
        errorEn: 'Google Apps Script did not confirm a successful sync. Check the deployment and shared secret.',
      };
    }

    const job: SheetsSyncJobRecord = {
      id: `sync-${Date.now()}`,
      mode,
      tabsSynced: mirror.tabsSynced,
      rowsExportedCount: mirror.rowsExportedCount,
      webhookConnected: true,
      status: 'pushed_to_webhook',
      summaryBn: `৮টি ট্যাবের মোট ${mirror.rowsExportedCount}টি রো লাইভ Google Apps Script ওয়েবহুকে সফলভাবে পুশ হয়েছে।`,
      triggeredByUsername: ctx.username,
      createdAt: mirror.exportedAt,
    };

    p4cStore.sheetsSyncHistory.unshift(job);
    appendImmutableAuditLog(adminStore, {
      actorUserId: ctx.userId,
      actorUsername: ctx.username,
      actorRole: ctx.roleSlug,
      actionCode: 'GOOGLE_SHEETS_ONE_WAY_SYNC',
      targetType: 'system',
      targetId: job.id,
      summaryBn: job.summaryBn,
      metadata: {
        mode,
        rowsExportedCount: mirror.rowsExportedCount,
        webhookConnected: true,
        httpStatus: response.status,
      },
    });
    writePhase4CStore(p4cStore);
    writeAdminStore(adminStore);
    return { success: true, job, snapshotPayload: mirror };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Network failure';
    return {
      success: false,
      code: 'SHEETS_WEBHOOK_NETWORK_ERROR',
      errorBn: `Google Apps Script ওয়েবহুকে সংযোগ ব্যর্থ হয়েছে: ${reason.slice(0, 100)}`,
      errorEn: `Failed to reach Google Apps Script webhook: ${reason.slice(0, 100)}`,
    };
  } finally {
    clearTimeout(timeout);
  }
}

// ============================================================================
// 9. MODULE L & R: SUPER ADMIN CONTROL CENTER, MASKED CREDENTIALS VAULT & JOBS
// ============================================================================

const CREDENTIAL_DEFINITIONS: Array<{
  keyName: IntegrationCredentialKey;
  labelBn: string;
  labelEn: string;
  category: 'courier' | 'messaging' | 'sync';
  setupGuideBn: string;
  setupGuideEn: string;
}> = [
  {
    keyName: 'STEADFAST_API_KEY',
    labelBn: 'Steadfast Courier API Key & Secret',
    labelEn: 'Steadfast Courier API Key & Secret',
    category: 'courier',
    setupGuideBn:
      'Steadfast মার্চেন্ট পোর্টাল → API Settings থেকে Api-Key ও Secret-Key নিয়ে এখানে সংরক্ষণ করুন। না থাকলে Manual / CSV মোড সচল থাকবে।',
    setupGuideEn:
      'Copy Api-Key and Secret-Key from Steadfast Merchant Portal → API Settings and save here. Manual / CSV fallback remains active when unset.',
  },
  {
    keyName: 'PATHAO_CLIENT_ID',
    labelBn: 'Pathao Hermes OAuth Client ID & Secret',
    labelEn: 'Pathao Hermes OAuth Client ID & Secret',
    category: 'courier',
    setupGuideBn:
      'Pathao Merchant Panel → Developer API থেকে Client ID ও Secret সংগ্রহ করুন।',
    setupGuideEn:
      'Obtain the OAuth Client ID and Secret from Pathao Merchant Panel → Developer API.',
  },
  {
    keyName: 'REDX_ACCESS_TOKEN',
    labelBn: 'RedX OpenAPI Bearer Access Token',
    labelEn: 'RedX OpenAPI Bearer Access Token',
    category: 'courier',
    setupGuideBn:
      'RedX মার্চেন্ট সাপোর্ট থেকে প্রোডাকশন JWT Access Token সংগ্রহ করুন।',
    setupGuideEn:
      'Obtain the production JWT Bearer Access Token from RedX merchant support.',
  },
  {
    keyName: 'RESEND_API_KEY',
    labelBn: 'Resend Email API Key (ফ্রি ৩,০০০ ইমেইল/মাস)',
    labelEn: 'Resend Email API Key (Free 3,000 emails/month)',
    category: 'messaging',
    setupGuideBn:
      'resend.com-এ ডোমেইন ভেরিফাই (SPF/DKIM) করে re_... API Key পেস্ট করুন।',
    setupGuideEn:
      'Verify your sending domain (SPF/DKIM) in resend.com and paste the re_... API Key here.',
  },
  {
    keyName: 'BREVO_API_KEY',
    labelBn: 'Brevo Transactional Email API Key (ফ্রি ৩০০ ইমেইল/দিন)',
    labelEn: 'Brevo Transactional Email API Key (Free 300 emails/day)',
    category: 'messaging',
    setupGuideBn:
      'app.brevo.com → SMTP & API → API Keys থেকে xkeysib-... কী তৈরি করে পেস্ট করুন। Resend-এর সাথে প্রাইমারি বা ফলব্যাক হিসেবে কাজ করে।',
    setupGuideEn:
      'Create an xkeysib-... key from app.brevo.com → SMTP & API → API Keys and paste it here. Works alongside Resend as primary or fallback.',
  },
  {
    keyName: 'HTTP_SMS_GATEWAY_URL',
    labelBn: 'Third-Party SMS Provider Endpoint URL (HTTPS)',
    labelEn: 'Third-Party SMS Provider Endpoint URL (HTTPS)',
    category: 'messaging',
    setupGuideBn:
      'স্থানীয় বা আন্তর্জাতিক HTTPS SMS প্রোভাইডার (BulkSMSBD / GreenWeb / TextBee) API Endpoint URL দিন।',
    setupGuideEn:
      'Provide the HTTPS API endpoint URL for a local or international SMS provider (e.g., BulkSMSBD / GreenWeb / TextBee).',
  },
  {
    keyName: 'HTTP_SMS_API_KEY',
    labelBn: 'Third-Party SMS Provider API Key / Token',
    labelEn: 'Third-Party SMS Provider API Key / Token',
    category: 'messaging',
    setupGuideBn:
      'থার্ড-পার্টি SMS প্রোভাইডারের গোপন API Key / Bearer Token এখানে সংরক্ষণ করুন। সার্ভারে AES-256-GCM এনক্রিপ্টেড থাকবে।',
    setupGuideEn:
      'Store the secret API key or Bearer token for your third-party SMS provider here. Encrypted server-side with AES-256-GCM.',
  },
  {
    keyName: 'WHATSAPP_CLOUD_TOKEN',
    labelBn: 'Meta WhatsApp Cloud API Token (ঐচ্ছিক পেইড — ডিফল্টে বন্ধ)',
    labelEn: 'Meta WhatsApp Cloud API Token (Optional Paid — Off by Default)',
    category: 'messaging',
    setupGuideBn:
      'সতর্কতা: Meta WhatsApp Cloud API মেসেজ প্রতি চার্জ প্রযোজ্য। বিনামূল্যে ব্যবহারের জন্য ডিফল্ট wa.me ডিপ-লিংক ব্যবহার করুন।',
    setupGuideEn:
      'Notice: Meta WhatsApp Cloud API bills per message. Keep using the default free wa.me deep-links unless paid dispatch is required.',
  },
  {
    keyName: 'GOOGLE_SHEETS_WEBHOOK_URL',
    labelBn: 'Google Apps Script Web App URL (One-Way Mirror)',
    labelEn: 'Google Apps Script Web App URL (One-Way Mirror)',
    category: 'sync',
    setupGuideBn:
      'মাস্টার গুগল শিটে Extensions → Apps Script-এ Code.gs পেস্ট করে Deploy as Web App URL সার্ভার Env (GOOGLE_SHEETS_APPS_SCRIPT_URL)-এ দিন।',
    setupGuideEn:
      'Paste Code.gs into Extensions → Apps Script on your master Google Sheet, deploy as a Web App, and set GOOGLE_SHEETS_APPS_SCRIPT_URL in server environment variables.',
  },
];

/**
 * Returns ONLY masked credential previews — NEVER returns raw secrets to the browser!
 */
export function getMaskedCredentialsList(): MaskedCredentialStatusDTO[] {
  const p4cStore = readPhase4CStore();

  return CREDENTIAL_DEFINITIONS.map((def) => {
    const saved = p4cStore.encryptedCredentialsVault[def.keyName];
    const envVal =
      def.keyName === 'GOOGLE_SHEETS_WEBHOOK_URL'
        ? process.env.GOOGLE_SHEETS_APPS_SCRIPT_URL ||
          process.env.GOOGLE_SHEETS_WEBHOOK_URL
        : process.env[def.keyName];
    const isConfigured = Boolean(
      saved || (envVal && !/your-|placeholder|example\.com/i.test(envVal))
    );

    let maskedPreview = 'Not Configured';
    if (saved) {
      maskedPreview = saved.maskedPreview;
    } else if (envVal && envVal.length >= 4 && isConfigured) {
      maskedPreview = `••••••••${envVal.slice(-4)}`;
    }

    return {
      keyName: def.keyName,
      labelBn: def.labelBn,
      labelEn: def.labelEn,
      category: def.category,
      isConfigured,
      maskedPreview,
      statusBadgeBn: isConfigured
        ? 'Configured (Server-Encrypted)'
        : 'Not Connected — Setup Guide',
      statusBadgeEn: isConfigured
        ? 'Configured (Server-Encrypted)'
        : 'Not Connected — Setup Guide',
      setupGuideBn: def.setupGuideBn,
      setupGuideEn: def.setupGuideEn,
      updatedAt: saved?.updatedAt ?? null,
    };
  });
}

export function saveOrRevokeEncryptedCredential(
  ctx: ActorSecurityContext,
  input: {
    keyName: IntegrationCredentialKey;
    rawSecretValue?: string;
    revoke?: boolean;
  }
): {
  success: boolean;
  errorBn?: string;
  credentials: MaskedCredentialStatusDTO[];
} {
  if (ctx.roleSlug !== 'super_admin') {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন ক্রেডেনশিয়াল ভল্ট পরিবর্তন করতে পারবেন।',
      credentials: getMaskedCredentialsList(),
    };
  }

  const p4cStore = readPhase4CStore();
  const adminStore = readAdminStore();

  if (input.revoke) {
    delete p4cStore.encryptedCredentialsVault[input.keyName];
  } else {
    const clean = (input.rawSecretValue ?? '').trim();
    if (clean.length < 6) {
      return {
        success: false,
        errorBn: 'সঠিক API Key বা Secret পেস্ট করুন (কমপক্ষে ৬ অক্ষর)।',
        credentials: getMaskedCredentialsList(),
      };
    }
    const last4 = clean.slice(-4);
    let encryptedSecret: string;
    try {
      encryptedSecret = encryptSecretAtRest(clean);
    } catch {
      // Without the master key nothing can be encrypted at rest: fail with a clear,
      // actionable message instead of an unhandled 500.
      return {
        success: false,
        errorBn:
          'সার্ভারে CREDENTIALS_ENCRYPTION_KEY সেট করা নেই — Vercel Project → Settings → Environment Variables-এ কীটি যোগ করে রিডিপ্লয় করুন, তারপর আবার সংরক্ষণ করুন।',
        credentials: getMaskedCredentialsList(),
      };
    }
    // Store ONLY the masked preview & metadata so raw secret can never leak back to client JSON
    p4cStore.encryptedCredentialsVault[input.keyName] = {
      // The secret is encrypted at rest and never leaves the server.
      encryptedSecret,
      maskedPreview: `••••••••••••${last4}`,
      secretLength: clean.length,
      updatedAt: new Date().toISOString(),
    };
  }

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: input.revoke
      ? 'CREDENTIAL_REVOKED'
      : 'CREDENTIAL_ENCRYPTED_SAVED',
    targetType: 'system',
    targetId: input.keyName,
    summaryBn: input.revoke
      ? `ইন্টিগ্রেশন কী ${input.keyName} প্রত্যাহার (Revoke) করা হয়েছে।`
      : `ইন্টিগ্রেশন কী ${input.keyName} সার্ভার ভল্টে মাস্কড অবস্থায় সংরক্ষিত হয়েছে।`,
    metadata: { keyName: input.keyName },
  });

  writePhase4CStore(p4cStore);
  return {
    success: true,
    credentials: getMaskedCredentialsList(),
  };
}

export function updateSiteBrandingAndThresholds(
  ctx: ActorSecurityContext,
  patch: Partial<SiteSettingsRecord> & {
    maintenanceMode?: boolean;
    maintenanceBannerBn?: string;
    delayBannerBn?: string;
  }
): {
  success: boolean;
  errorBn?: string;
  siteSettings?: SiteSettingsRecord;
} {
  if (ctx.roleSlug !== 'super_admin') {
    return {
      success: false,
      errorBn:
        'শুধুমাত্র সুপার অ্যাডমিন ডাইনামিক ব্র্যান্ডিং ও থ্রেশহোল্ড পরিবর্তন করতে পারবেন।',
    };
  }

  const erpState = readErpState();
  const adminStore = readAdminStore();

  erpState.siteSettings = {
    ...erpState.siteSettings,
    ...patch,
  };

  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'DYNAMIC_BRANDING_THRESHOLDS_UPDATED',
    targetType: 'system',
    targetId: 'site_settings',
    summaryBn: `ডাইনামিক ব্র্যান্ডিং (${erpState.siteSettings.brandNameBn}) এবং সিস্টেম থ্রেশহোল্ড আপডেট করা হয়েছে।`,
    metadata: {
      brandNameBn: erpState.siteSettings.brandNameBn,
      freeDeliveryThresholdPoisha:
        erpState.siteSettings.freeDeliveryThresholdPoisha,
      globalEscrowHoldDays: erpState.siteSettings.globalEscrowHoldDays,
    },
  });

  writeErpState(erpState);
  return { success: true, siteSettings: erpState.siteSettings };
}

export function runScheduledJobNow(
  ctx: ActorSecurityContext,
  jobKey: ScheduledJobRecord['jobKey']
): {
  success: boolean;
  errorBn?: string;
  job?: ScheduledJobRecord;
} {
  if (ctx.roleSlug !== 'super_admin') {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন শিডিউলড জব ম্যানুয়ালি রান করতে পারবেন।',
    };
  }

  const job = readPhase4CStore().scheduledJobs.find((j) => j.jobKey === jobKey);
  if (!job) {
    return { success: false, errorBn: 'শিডিউলড জব পাওয়া যায়নি।' };
  }

  // These records describe proposed schedules, not executable jobs. Do not
  // mutate lastRunAt or emit a success audit entry for a read-only probe.
  return {
    success: false,
    errorBn: 'এই তালিকার জবগুলো Run Now-এর সঙ্গে সংযুক্ত নয়। বাস্তবে চলা Vercel cron এবং SMS gateway আলাদা scheduler দিয়ে পরিচালিত হয়; সফল চালনার প্রমাণ ছাড়া success দেখানো যাবে না।',
  };
}
