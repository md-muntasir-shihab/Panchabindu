'use client';
import { StorefrontContentPanel } from './storefront-content-panel';
import { localizedField } from '@/lib/i18n/ui-text';

import { LocalizedText } from '@/components/ui/localized-text';


// src/components/admin/phase4c-panels.tsx
// Phase 4C Admin ERP UI Panels:
//   1. FinanceProduct360AndExpensesPanel (Module F, G & M: Money Map, Auto Net Profit, ROAS/CPO, Expenses, Promo Engine, Product 360 & QC Stock Receipt)
//   2. MessagingAutomationAndSheetsPanel (Module H, I, J & K: Bilingual Message Templates, Trigger Matrix, Customer Blacklist, Automation Rules & Kill-Switch, Google Sheets One-Way Mirror + Code.gs)
//   3. SuperAdminControlCenterPanel (Module L & R: Dynamic Branding, Maintenance Mode, Masked Credentials Vault, Scheduled Cron Jobs & Backup Export)

import * as React from 'react';
import { adminFetch as fetch } from '@/lib/admin/admin-fetch';
import {
  TrendingUp,
  Package,
  Tag,
  MessageSquare,
  Zap,
  FileSpreadsheet,
  ShieldAlert,
  KeyRound,
  Settings,
  Play,
  Copy,
  Check,
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Download,
  Lock,
  Mail,
  Palette,
  Sliders,
  Database,
  Clock3,
} from 'lucide-react';
import type { OrderSource } from '@/types/database.types';
import type { PromoRuleInput } from '@/types/domain';
import type {
  SiteSettingsRecord,
} from '@/lib/db/repository';
import type { SystemBackupSnapshotMeta } from '@/lib/admin/phase6-service';
import type {
  AutomationExecutionLogRecord,
  AutomationRuleRecord,
  ExpenseCategoryKey,
  ExpenseLedgerRecord,
  IntegrationCredentialKey,
  MaskedCredentialStatusDTO,
  MessageDispatchLogRecord,
  MessageEventKey,
  MessageTemplateRecord,
  MoneyMapAndPnlDTO,
  Product360VariantDTO,
  StockIntakeVariantDTO,
  ScheduledJobRecord,
  SheetsSyncJobRecord,
} from '@/lib/admin/phase4c-service';
import type {
  CustomerRefundExecutionRecord,
  ExecutiveAccountingSummaryDTO,
} from '@/lib/admin/phase7-service';
import { formatPoishaToBdt, takaToPoisha } from '@/lib/money';
import { Badge, Button, Card, Input } from '../ui/primitives';
import {
  formatStockIntakeOptionLabel,
  resolveStockIntakeOptions,
} from '@/lib/admin/stock-intake-options';

type SupportedLocale = 'bn' | 'en';

const EXPENSE_CATEGORY_LABELS: Record<string, { bn: string; en: string }> = {
  ad_spend: { bn: 'অ্যাড স্পেন্ড (বুস্টিং)', en: 'Ad Spend' },
  packaging: { bn: 'প্যাকেজিং', en: 'Packaging' },
  courier_return_loss: { bn: 'কুরিয়ার রিটার্ন ক্ষতি', en: 'Courier Return Loss' },
  damage_compensation: { bn: 'ড্যামেজ / ক্ষতিপূরণ', en: 'Damage Loss' },
  office_ops: { bn: 'অফিস পরিচালনা খরচ', en: 'Office Operations' },
};

const ORDER_CHANNEL_LABELS: Record<string, { bn: string; en: string }> = {
  storefront: { bn: 'স্টোরফ্রন্ট', en: 'Storefront' },
  facebook: { bn: 'ফেসবুক', en: 'Facebook' },
  whatsapp: { bn: 'হোয়াটসঅ্যাপ', en: 'WhatsApp' },
  instagram: { bn: 'ইনস্টাগ্রাম', en: 'Instagram' },
  phone_call: { bn: 'ফোন কল', en: 'Phone Call' },
  general: { bn: 'সাধারণ', en: 'General' },
  other: { bn: 'অন্যান্য', en: 'Other' },
};

const CLIENT_GOOGLE_APPS_SCRIPT_CODE_GS = `/**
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
      if (payload.mode === 'full_resync') {
        sheet.clearContents();
      }
      const rows = tabs[tabName] || [];
      if (rows.length > 0) {
        sheet.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
      }
    });
    return ContentService.createTextOutput(JSON.stringify({ ok: true, syncedAt: new Date().toISOString() }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}`;

// ============================================================================
// 1. FINANCE, MONEY MAP, AUTO NET PROFIT, ROAS/CPO, PROMO & PRODUCT 360 PANEL
// ============================================================================

export interface FinanceProduct360AndExpensesPanelProps {
  locale: SupportedLocale;
  isSuperAdmin: boolean;
  isVendor: boolean;
  roleSlug: string;
  product360: Product360VariantDTO[];
  /** Variant picker rows for the QC receipt form; falls back to Product 360. */
  stockVariantOptions?: StockIntakeVariantDTO[];
  moneyMapPnl: MoneyMapAndPnlDTO | null;
  expenses: ExpenseLedgerRecord[];
  promoCodes: PromoRuleInput[];
  executiveAccounting?: ExecutiveAccountingSummaryDTO | null;
  customerRefunds?: CustomerRefundExecutionRecord[];
  availableOrderNos?: string[];
  onRefreshWorkspace: () => Promise<void>;
}

export function FinanceProduct360AndExpensesPanel({
  locale,
  isSuperAdmin,
  isVendor,
  roleSlug: _roleSlug,
  product360,
  stockVariantOptions,
  moneyMapPnl,
  expenses,
  promoCodes,
  executiveAccounting,
  customerRefunds = [],
  availableOrderNos = [],
  onRefreshWorkspace,
}: FinanceProduct360AndExpensesPanelProps) {
  const isBn = locale === 'bn';
  const qcVariantOptions = resolveStockIntakeOptions(stockVariantOptions, product360);
  const [financeTab, setFinanceTab] = React.useState<
    'overview' | 'accounting' | 'product360'
  >('overview');
  const [feedback, setFeedback] = React.useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Customer Refund Form State
  const [refundOrderNo, setRefundOrderNo] = React.useState<string>(
    availableOrderNos[0] ?? 'ORD-261106-0001'
  );
  const [refundAmountBdt, setRefundAmountBdt] = React.useState<string>('500');
  const [refundChannel, setRefundChannel] = React.useState<
    'bkash_manual' | 'bank_transfer'
  >('bkash_manual');
  const [refundTrxRef, setRefundTrxRef] = React.useState<string>('');
  const [refundReasonBn, setRefundReasonBn] = React.useState<string>(
    'অর্ডার বাতিল বা রিটার্নের কারণে গ্রাহক রিফান্ড।'
  );
  const [submittingRefund, setSubmittingRefund] = React.useState(false);

  // Consignment QC Stock Receipt State
  const [qcVariantId, setQcVariantId] = React.useState<string>(
    qcVariantOptions[0]?.variantId ?? ''
  );
  // Options load after the first paint; keep the picker on a real variant.
  React.useEffect(() => {
    if (!qcVariantId && qcVariantOptions[0]) setQcVariantId(qcVariantOptions[0].variantId);
  }, [qcVariantId, qcVariantOptions]);
  const [qcReceivedQty, setQcReceivedQty] = React.useState<string>('15');
  const [qcRejectedQty, setQcRejectedQty] = React.useState<string>('0');
  const [qcProofUrl, setQcProofUrl] = React.useState<string>(
    'https://picsum.photos/seed/qcproof2026/600/400'
  );
  const [qcNoteBn, setQcNoteBn] = React.useState<string>(
    'লট #১২ কিউসি পাস — তাঁত ও জামদানি ভ্যারিয়েন্ট গুদামে গ্রহণ'
  );
  const [submittingQc, setSubmittingQc] = React.useState(false);

  // Expense / Ad Spend Form State
  const [expCategory, setExpCategory] =
    React.useState<ExpenseCategoryKey>('ad_spend');
  const [expChannel, setExpChannel] = React.useState<OrderSource | 'general'>(
    'facebook'
  );
  const [expCampaign, setExpCampaign] = React.useState<string>(
    'FB-Boost-Winter-Wedding'
  );
  const [expAmountTaka, setExpAmountTaka] = React.useState<string>('1500');
  const [expNoteBn, setExpNoteBn] = React.useState<string>(
    'ফেসবুক বুস্টিং ও রিলস অ্যাড স্পেন্ড'
  );
  const [submittingExp, setSubmittingExp] = React.useState(false);

  // Promo Code Rule Form State
  const [promoCodeStr, setPromoCodeStr] = React.useState<string>('WINTER150');
  const [promoType, setPromoType] = React.useState<
    'percentage_bp' | 'fixed_poisha'
  >('fixed_poisha');
  const [promoValueInput, setPromoValueInput] = React.useState<string>('150');
  const [promoMinOrderTaka, setPromoMinOrderTaka] =
    React.useState<string>('1500');
  const [submittingPromo, setSubmittingPromo] = React.useState(false);

  const handleReceiveQcStock = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingQc(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'receive_qc_stock',
          variantId: qcVariantId,
          receivedQty: Math.max(1, Number(qcReceivedQty) || 1),
          qcRejectedQty: Math.max(0, Number(qcRejectedQty) || 0),
          qcProofUrl,
          noteBn: qcNoteBn,
        }),
      });
      const data = (await res.json()) as {
        success: boolean;
        errorBn?: string;
        newStockAvailable?: number;
      };
      if (res.ok && data.success) {
        setFeedback({
          type: 'success',
          text: `কনসাইনমেন্ট QC স্টক যুক্ত হয়েছে (নতুন Available: ${data.newStockAvailable})।`,
        });
        await onRefreshWorkspace();
      } else {
        setFeedback({
          type: 'error',
          text: data.errorBn ?? 'স্টক গ্রহণ ব্যর্থ হয়েছে।',
        });
      }
    } catch {
      setFeedback({ type: 'error', text: 'নেটওয়ার্ক ত্রুটি।' });
    } finally {
      setSubmittingQc(false);
    }
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingExp(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'add_expense_or_ad',
          category: expCategory,
          sourceChannel: expChannel,
          campaignName: expCampaign,
          amountPoisha: takaToPoisha(Number(expAmountTaka) || 0),
          isRecurring: false,
          noteBn: expNoteBn,
        }),
      });
      const data = (await res.json()) as {
        success: boolean;
        errorBn?: string;
      };
      if (res.ok && data.success) {
        setFeedback({
          type: 'success',
          text: 'খরচ / অ্যাড স্পেন্ড লেজারে সংরক্ষিত হয়েছে।',
        });
        await onRefreshWorkspace();
      } else {
        setFeedback({
          type: 'error',
          text: data.errorBn ?? 'খরচ সংরক্ষণ ব্যর্থ হয়েছে।',
        });
      }
    } catch {
      setFeedback({ type: 'error', text: 'নেটওয়ার্ক ত্রুটি।' });
    } finally {
      setSubmittingExp(false);
    }
  };

  const handleUpsertPromo = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingPromo(true);
    setFeedback(null);
    try {
      const rawVal = Number(promoValueInput) || 0;
      const value =
        promoType === 'percentage_bp'
          ? Math.round(rawVal * 100)
          : takaToPoisha(rawVal);

      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'upsert_promo_code',
          code: promoCodeStr,
          discountType: promoType,
          value,
          minOrderSubtotalPoisha: takaToPoisha(Number(promoMinOrderTaka) || 0),
          maxDiscountCapPoisha: null,
          isActive: true,
        }),
      });
      const data = (await res.json()) as {
        success: boolean;
        errorBn?: string;
      };
      if (res.ok && data.success) {
        setFeedback({
          type: 'success',
          text: `প্রোমো কোড ${promoCodeStr.toUpperCase()} সংরক্ষিত হয়েছে (প্ল্যাটফর্ম মার্জিন থেকে কর্তনযোগ্য)।`,
        });
        await onRefreshWorkspace();
      } else {
        setFeedback({
          type: 'error',
          text: data.errorBn ?? 'প্রোমো কোড সংরক্ষণ করা যায়নি।',
        });
      }
    } catch {
      setFeedback({ type: 'error', text: 'নেটওয়ার্ক ত্রুটি।' });
    } finally {
      setSubmittingPromo(false);
    }
  };

  const handleExecuteCustomerRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingRefund(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'execute_customer_refund',
          orderNo: refundOrderNo.trim(),
          refundAmountPoisha: takaToPoisha(Number(refundAmountBdt) || 0),
          refundChannel,
          refundTrxId: refundTrxRef.trim(),
          reasonBn: refundReasonBn.trim(),
        }),
      });
      const data = (await res.json()) as {
        success: boolean;
        errorBn?: string;
        refund?: { refundCode: string };
      };
      if (res.ok && data.success) {
        setFeedback({
          type: 'success',
          text: isBn
            ? `গ্রাহক রিফান্ড (${data.refund?.refundCode ?? ''}) ও লেজার ভাউচার সম্পন্ন হয়েছে।`
            : `Customer refund (${data.refund?.refundCode ?? ''}) and double-entry voucher posted.`,
        });
        setRefundTrxRef('');
        await onRefreshWorkspace();
      } else {
        setFeedback({
          type: 'error',
          text: data.errorBn ?? (isBn ? 'রিফান্ড সম্পন্ন করা যায়নি।' : 'Failed to execute refund.'),
        });
      }
    } catch {
      setFeedback({ type: 'error', text: isBn ? 'নেটওয়ার্ক ত্রুটি।' : 'Network error.' });
    } finally {
      setSubmittingRefund(false);
    }
  };

  return (
    <section className="space-y-6 pb-6 scroll-mt-24">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div>
          <h1 className="text-xl font-bold text-ink">
            {isBn
              ? 'ফাইন্যান্স, একাউন্টিং ও প্রোডাক্ট ৩৬০'
              : 'Finance, Accounting & Product 360'}
          </h1>
          <p className="text-xs text-muted mt-0.5">
            {isSuperAdmin
              ? isBn
                ? 'মানি ম্যাপ, অটো নেট প্রফিট, ৫% ভ্যাট লেজার, গ্রাহক রিফান্ড, ROAS/CPO এবং ইনভেন্টরি কভারেজ'
                : 'Money map, net P&L, 5% VAT ledger, customer refunds, ROAS/CPO and inventory coverage'
              : isBn
                ? 'ইনভেন্টরি ৩৬০, চ্যানেল ROAS/CPO এবং কনসাইনমেন্ট স্টক স্ট্যাটাস'
                : 'Product 360, channel ROAS/CPO and consignment stock status'}
          </p>
        </div>
        <div className="inline-flex flex-wrap items-center rounded-md border border-border bg-surface p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setFinanceTab('overview')}
            className={`min-h-9 px-3 rounded font-medium transition-colors cursor-pointer ${
              financeTab === 'overview'
                ? 'bg-ink text-bg'
                : 'text-muted hover:text-ink'
            }`}
          >
            {isBn ? 'মানি ম্যাপ ও খরচ' : 'Money Map & P&L'}
          </button>
          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => setFinanceTab('accounting')}
              className={`min-h-9 px-3 rounded font-medium transition-colors cursor-pointer ${
                financeTab === 'accounting'
                  ? 'bg-ink text-bg'
                  : 'text-muted hover:text-ink'
              }`}
            >
              {isBn ? 'একাউন্টিং, ভ্যাট ও রিফান্ড' : 'Accounting, VAT & Refunds'}
              {customerRefunds.length > 0 && (
                <span className="ml-1.5 font-mono text-[10px]">
                  ({customerRefunds.length})
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => setFinanceTab('product360')}
            className={`min-h-9 px-3 rounded font-medium transition-colors cursor-pointer ${
              financeTab === 'product360'
                ? 'bg-ink text-bg'
                : 'text-muted hover:text-ink'
            }`}
          >
            {isBn ? 'প্রোডাক্ট ৩৬০ ও স্টক' : 'Product 360 & Stock'}
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-3 border rounded-[var(--radius-md)] bg-surface flex items-center justify-between gap-2 text-xs font-medium ${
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
            className="underline cursor-pointer text-ink"
          >
            <LocalizedText source={"বন্ধ করুন"} area="admin" />{" "}</button>
        </div>
      )}

      {/* TAB 1: MONEY MAP, P&L, EXPENSES & PROMO CODES */}
      {financeTab === 'overview' && (
        <div className="space-y-6">
      {/* SUPER ADMIN ONLY: MONEY MAP & AUTO NET PROFIT BREAKDOWN */}
      {isSuperAdmin && moneyMapPnl && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card
            surface="surface"
            padding="md"
            className="lg:col-span-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-border pb-2">
              <h2 className="text-sm font-bold text-ink flex items-center gap-2">
                <TrendingUp className="w-4 h-4" aria-hidden="true" />
                <span><LocalizedText source={"মানি ম্যাপ: কোথায় কত টাকা আটকে আছে (Money Map)"} area="admin" /></span>
              </h2>
              <Badge status="info"><LocalizedText source={"Super Admin Only"} area="admin" /></Badge>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 border border-border rounded-[var(--radius-md)] bg-bg space-y-1">
                <p className="text-muted"><LocalizedText source={"কুরিয়ার ইন-ট্রানজিট COD"} area="admin" /></p>
                <p className="text-base font-bold font-mono text-ink tabular-nums">
                  {formatPoishaToBdt(
                    moneyMapPnl.courierInTransitCodPoisha,
                    locale
                  )}
                </p>
              </div>
              <div className="p-3 border border-border rounded-[var(--radius-md)] bg-bg space-y-1">
                <p className="text-muted"><LocalizedText source={"ডেলিভারড কিন্তু কুরিয়ারে বকেয়া"} area="admin" /></p>
                <p className="text-base font-bold font-mono text-warning tabular-nums">
                  {formatPoishaToBdt(
                    moneyMapPnl.courierDeliveredUnsettledCodPoisha,
                    locale
                  )}
                </p>
              </div>
              <div className="p-3 border border-border rounded-[var(--radius-md)] bg-bg space-y-1">
                <p className="text-muted"><LocalizedText source={"ভেন্ডর লকড + উত্তোলনযোগ্য"} area="admin" /></p>
                <p className="text-base font-bold font-mono text-ink tabular-nums">
                  {formatPoishaToBdt(
                    moneyMapPnl.vendorLockedPoisha +
                      moneyMapPnl.vendorAvailablePoisha,
                    locale
                  )}
                </p>
              </div>
              <div className="p-3 border border-ink rounded-[var(--radius-md)] bg-surface space-y-1">
                <p className="text-muted"><LocalizedText source={"আনুমানিক নিজস্ব তরল ক্যাশ"} area="admin" /></p>
                <p className="text-base font-bold font-mono text-success tabular-nums">
                  {formatPoishaToBdt(
                    moneyMapPnl.estimatedOwnLiquidCashPoisha,
                    locale
                  )}
                </p>
              </div>
            </div>
          </Card>

          <Card
            surface="surface"
            padding="md"
            className="lg:col-span-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-border pb-2">
              <h2 className="text-sm font-bold text-ink">
                <LocalizedText source={"অটো নেট প্রফিট ব্রেকডাউন (Auto Net Profit Formula)"} area="admin" />{" "}</h2>
              <Badge status={moneyMapPnl.isNetLoss ? 'danger' : 'success'}>
                {moneyMapPnl.isNetLoss ? 'NET LOSS' : 'NET PROFIT'}
              </Badge>
            </div>
            <div className="space-y-1.5 text-xs font-mono">
              <div className="flex justify-between">
                <span className="text-muted"><LocalizedText source={"(+) ডেলিভারড গ্রস সেলস:"} area="admin" /></span>
                <span className="font-bold text-ink">
                  {formatPoishaToBdt(
                    moneyMapPnl.deliveredGrossSalesPoisha ?? 0,
                    locale
                  )}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted"><LocalizedText source={"(-) সাপ্লায়ার প্রদেয় (Payable):"} area="admin" /></span>
                <span>
                  {formatPoishaToBdt(
                    moneyMapPnl.totalSupplierPayablePoisha ?? 0,
                    locale
                  )}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted"><LocalizedText source={"(-) প্রোমো ডিসকাউন্ট ভর্তুকি:"} area="admin" /></span>
                <span>
                  {formatPoishaToBdt(
                    moneyMapPnl.totalPromoDiscountPoisha ?? 0,
                    locale
                  )}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted"><LocalizedText source={"(-) মার্কেটিং ও অ্যাড স্পেন্ড:"} area="admin" /></span>
                <span>
                  {formatPoishaToBdt(moneyMapPnl.totalAdSpendPoisha, locale)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">
                  <LocalizedText source={"(-) প্যাকেজিং + কুরিয়ার রিটার্ন লস + ড্যামেজ:"} area="admin" />{" "}</span>
                <span>
                  {formatPoishaToBdt(
                    (moneyMapPnl.totalPackagingCostPoisha ?? 0) +
                      (moneyMapPnl.totalUnrecoveredCourierCostPoisha ?? 0) +
                      (moneyMapPnl.totalDamageLossPoisha ?? 0) +
                      (moneyMapPnl.totalOtherExpensesPoisha ?? 0),
                    locale
                  )}
                </span>
              </div>
              <div className="pt-2 border-t border-border flex justify-between text-sm font-bold">
                <span className="text-ink"><LocalizedText source={"(=) চূড়ান্ত অটো নেট প্রফিট:"} area="admin" /></span>
                <span
                  className={
                    moneyMapPnl.isNetLoss ? 'text-danger' : 'text-success'
                  }
                >
                  {formatPoishaToBdt(
                    moneyMapPnl.autoNetProfitPoisha ?? 0,
                    locale
                  )}
                </span>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* CHANNEL ROAS/CPO & EXPENSE / PROMO FORMS (Non-Vendor) */}
      {!isVendor && moneyMapPnl && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card
            surface="surface"
            padding="md"
            className="lg:col-span-7 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-border pb-2">
              <h2 className="text-sm font-bold text-ink">
                <LocalizedText source={"চ্যানেল ভিত্তিক ROAS এবং Cost Per Order (CPO)"} area="admin" />{" "}</h2>
              <Badge status="neutral"><LocalizedText source={"Marketing & Super Admin"} area="admin" /></Badge>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-border text-muted">
                    <th className="py-2 px-2"><LocalizedText source={"সোর্স চ্যানেল"} area="admin" /></th>
                    <th className="py-2 px-2"><LocalizedText source={"অর্ডার সংখ্যা"} area="admin" /></th>
                    <th className="py-2 px-2"><LocalizedText source={"রেভিনিউ"} area="admin" /></th>
                    <th className="py-2 px-2"><LocalizedText source={"অ্যাড স্পেন্ড"} area="admin" /></th>
                    <th className="py-2 px-2"><LocalizedText source={"CPO"} area="admin" /></th>
                    <th className="py-2 px-2"><LocalizedText source={"ROAS"} area="admin" /></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border font-mono">
                  {moneyMapPnl.channelRoas.map((ch) => (
                    <tr key={ch.source}>
                      <td className="py-2 px-2 font-sans font-bold text-ink">
                        {ORDER_CHANNEL_LABELS[ch.source]?.[locale] ?? ch.source}
                      </td>
                      <td className="py-2 px-2">{ch.ordersCount}</td>
                      <td className="py-2 px-2">
                        {formatPoishaToBdt(ch.revenuePoisha, locale)}
                      </td>
                      <td className="py-2 px-2">
                        {formatPoishaToBdt(ch.adSpendPoisha, locale)}
                      </td>
                      <td className="py-2 px-2">
                        {ch.ordersCount > 0 ? formatPoishaToBdt(ch.cpoPoisha, locale) : '—'}
                      </td>
                      <td className="py-2 px-2 font-bold text-success">
                        {ch.roasMultiple}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="pt-3 border-t border-border space-y-2">
              <h3 className="text-xs font-bold text-ink">
                <LocalizedText source={"সাম্প্রতিক খরচ ও অ্যাড স্পেন্ড এন্ট্রি সমূহ ("} area="admin" />{expenses.length})
              </h3>
              <div className="max-h-40 overflow-y-auto divide-y divide-border border border-border rounded-[var(--radius-md)] text-xs">
                {expenses.map((exp) => (
                  <div
                    key={exp.id}
                    className="p-2.5 bg-bg flex items-center justify-between gap-2"
                  >
                    <div>
                      <span className="font-semibold text-ink">
                        [{EXPENSE_CATEGORY_LABELS[exp.category]?.[locale] ?? exp.category}]
                      </span>{' '}
                      <span>{localizedField(exp, "noteBn", locale)}</span>{' '}
                      <span className="text-muted">({exp.campaignName})</span>
                    </div>
                    <span className="font-mono font-bold text-ink shrink-0">
                      {formatPoishaToBdt(exp.amountPoisha, locale)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </Card>

          <div className="lg:col-span-5 space-y-6">
            {/* Add Expense / Ad Spend Card */}
            <Card surface="surface" padding="md" className="space-y-3">
              <h2 className="text-sm font-bold text-ink border-b border-border pb-2">
                <LocalizedText source={"নতুন খরচ / অ্যাড স্পেন্ড যোগ করুন"} area="admin" />{" "}</h2>
              <form onSubmit={handleAddExpense} className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="finance-exp-category" className="block font-medium text-ink mb-1">
                      <LocalizedText source={"ক্যাটাগরি"} area="admin" />{" "}</label>
                    <select
                      id="finance-exp-category"
                      value={expCategory}
                      onChange={(e) =>
                        setExpCategory(e.target.value as ExpenseCategoryKey)
                      }
                      className="w-full min-h-[44px] px-2 rounded-[var(--radius-md)] border border-border bg-bg text-ink text-base md:text-xs"
                    >
                      <option value="ad_spend">{EXPENSE_CATEGORY_LABELS.ad_spend[locale]}</option>
                      {isSuperAdmin && (
                        <>
                          <option value="packaging">{EXPENSE_CATEGORY_LABELS.packaging[locale]}</option>
                          <option value="courier_return_loss">{EXPENSE_CATEGORY_LABELS.courier_return_loss[locale]}</option>
                          <option value="damage_compensation">{EXPENSE_CATEGORY_LABELS.damage_compensation[locale]}</option>
                          <option value="office_ops">{EXPENSE_CATEGORY_LABELS.office_ops[locale]}</option>
                        </>
                      )}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="finance-exp-channel" className="block font-medium text-ink mb-1">
                      <LocalizedText source={"চ্যানেল"} area="admin" />{" "}</label>
                    <select
                      id="finance-exp-channel"
                      value={expChannel}
                      onChange={(e) =>
                        setExpChannel(e.target.value as OrderSource | 'general')
                      }
                      className="w-full min-h-[44px] px-2 rounded-[var(--radius-md)] border border-border bg-bg text-ink text-base md:text-xs"
                    >
                      <option value="facebook">{ORDER_CHANNEL_LABELS.facebook[locale]}</option>
                      <option value="instagram">{ORDER_CHANNEL_LABELS.instagram[locale]}</option>
                      <option value="whatsapp">{ORDER_CHANNEL_LABELS.whatsapp[locale]}</option>
                      <option value="storefront">{ORDER_CHANNEL_LABELS.storefront[locale]}</option>
                      <option value="general">{ORDER_CHANNEL_LABELS.general[locale]}</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    label="ক্যাম্পেইন কোড"
                    value={expCampaign}
                    onChange={(e) => setExpCampaign(e.target.value)}
                  />
                  <Input
                    label="পরিমাণ (টাকা BDT) *"
                    type="number"
                    value={expAmountTaka}
                    onChange={(e) => setExpAmountTaka(e.target.value)}
                    required
                  />
                </div>
                <Input
                  label="বিবরণ (বাংলায়) *"
                  value={expNoteBn}
                  onChange={(e) => setExpNoteBn(e.target.value)}
                  required
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={submittingExp}
                  className="w-full"
                >
                  {submittingExp ? 'সংরক্ষণ হচ্ছে...' : 'খরচ লেজারে যুক্ত করুন'}
                </Button>
              </form>
            </Card>

            {/* Super Admin Promo Code Rule Engine */}
            {isSuperAdmin && (
              <Card surface="surface" padding="md" className="space-y-3">
                <div className="flex items-center justify-between border-b border-border pb-2">
                  <h2 className="text-sm font-bold text-ink flex items-center gap-1.5">
                    <Tag className="w-4 h-4" aria-hidden="true" />
                    <span><LocalizedText source={"প্রোমো কোড ইঞ্জিন (মার্জিন থেকে কর্তন)"} area="admin" /></span>
                  </h2>
                  <Badge status="info">{promoCodes.length} {" "}<LocalizedText source={"সক্রিয়"} area="admin" /></Badge>
                </div>
                <form
                  onSubmit={handleUpsertPromo}
                  className="space-y-2.5 text-xs"
                >
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      label="প্রোমো কোড *"
                      value={promoCodeStr}
                      onChange={(e) => setPromoCodeStr(e.target.value)}
                      required
                    />
                    <div>
                      <label htmlFor="finance-promo-discount-type" className="block font-medium text-ink mb-1">
                        <LocalizedText source={"ডিসকাউন্ট ধরন"} area="admin" />{" "}</label>
                      <select
                        id="finance-promo-discount-type"
                        value={promoType}
                        onChange={(e) =>
                          setPromoType(
                            e.target.value as 'percentage_bp' | 'fixed_poisha'
                          )
                        }
                        className="w-full min-h-[44px] px-2 rounded-[var(--radius-md)] border border-border bg-bg text-ink text-base md:text-xs"
                      >
                        <option value="fixed_poisha">{isBn ? 'Fixed BDT (টাকা)' : 'Fixed BDT'}</option>
                        <option value="percentage_bp">{isBn ? 'Percentage (%)' : 'Percentage (%)'}</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      label={
                        promoType === 'percentage_bp'
                          ? 'ডিসকাউন্ট শতকরা (%) *'
                          : 'ডিসকাউন্ট টাকা (BDT) *'
                      }
                      type="number"
                      value={promoValueInput}
                      onChange={(e) => setPromoValueInput(e.target.value)}
                      required
                    />
                    <Input
                      label="সর্বনিম্ন অর্ডার (BDT) *"
                      type="number"
                      value={promoMinOrderTaka}
                      onChange={(e) => setPromoMinOrderTaka(e.target.value)}
                      required
                    />
                  </div>
                  <Button
                    type="submit"
                    variant="outline"
                    size="sm"
                    disabled={submittingPromo}
                    className="w-full"
                  >
                    <LocalizedText source={"প্রোমো কোড সংরক্ষণ করুন"} area="admin" />{" "}</Button>
                </form>
              </Card>
            )}
          </div>
        </div>
      )}
        </div>
      )}

      {/* TAB 2: EXECUTIVE ACCOUNTING, 5% VAT LEDGER & CUSTOMER REFUNDS */}
      {financeTab === 'accounting' && isSuperAdmin && (
        <div className="space-y-6">
          {executiveAccounting && (
            <>
              <Card surface="surface" padding="md" className="space-y-4">
                <div className="border-b border-border pb-2.5">
                  <h2 className="text-sm font-bold text-ink flex items-center gap-2">
                    <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
                    <span>
                      {isBn
                        ? 'এক্সিকিউটিভ বিডিটি একাউন্টিং, এসক্রো দায় ও ৫% ভ্যাট লেজার'
                        : 'Executive BDT Accounting, Escrow Liability & 5% VAT Ledger'}
                    </span>
                  </h2>
                  <p className="text-xs text-muted mt-0.5">
                    {isBn
                      ? 'সকল হিসাব পূর্ণসংখ্যা পয়সায় সংরক্ষিত। ৫% ভ্যাট শুধুমাত্র প্ল্যাটফর্মের নিট কমিশন মার্জিনের ওপর প্রযোজ্য।'
                      : 'All figures stored in integer Poisha. 5% VAT applies strictly to net platform commission margin, never vendor principal.'}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 border border-border rounded-md bg-bg">
                    <p className="text-muted">
                      {isBn ? 'ডেলিভারিকৃত গ্রস রেভিনিউ' : 'Delivered Gross Revenue'}
                    </p>
                    <p className="mt-1 font-mono text-base font-bold tabular-nums text-ink">
                      {formatPoishaToBdt(executiveAccounting.totalDeliveredGrossRevenuePoisha, locale)}
                    </p>
                  </div>
                  <div className="p-3 border border-border rounded-md bg-bg">
                    <p className="text-muted">
                      {isBn ? 'নগদ প্রাপ্তি (COD + Advance)' : 'Cash Received (COD + Advance)'}
                    </p>
                    <p className="mt-1 font-mono text-base font-bold tabular-nums text-success">
                      {formatPoishaToBdt(executiveAccounting.totalCashRemittedAndAdvancePoisha, locale)}
                    </p>
                  </div>
                  <div className="p-3 border border-border rounded-md bg-bg">
                    <p className="text-muted">
                      {isBn ? 'কুরিয়ারে বকেয়া রিসিভেবল' : 'Courier Unsettled Receivable'}
                    </p>
                    <p className="mt-1 font-mono text-base font-bold tabular-nums text-warning">
                      {formatPoishaToBdt(executiveAccounting.totalCourierUnsettledReceivablePoisha, locale)}
                    </p>
                  </div>
                  <div className="p-3 border border-border rounded-md bg-bg">
                    <p className="text-muted">
                      {isBn ? 'ভেন্ডর পেআউট পরিশোধিত' : 'Vendor Payouts Disbursed'}
                    </p>
                    <p className="mt-1 font-mono text-base font-bold tabular-nums text-ink">
                      {formatPoishaToBdt(executiveAccounting.totalVendorPaidDisbursedPoisha, locale)}
                    </p>
                  </div>
                  <div className="p-3 border border-border rounded-md bg-bg">
                    <p className="text-muted">
                      {isBn ? 'প্ল্যাটফর্ম গ্রস কমিশন মার্জিন' : 'Gross Platform Margin'}
                    </p>
                    <p className="mt-1 font-mono text-base font-bold tabular-nums text-ink">
                      {formatPoishaToBdt(executiveAccounting.grossPlatformCommissionEarnedPoisha, locale)}
                    </p>
                  </div>
                  <div className="p-3 border border-border rounded-md bg-bg">
                    <p className="text-muted">
                      {isBn ? 'প্রোমো ডিসকাউন্ট ভর্তুকি' : 'Promo Subsidy'}
                    </p>
                    <p className="mt-1 font-mono text-base font-bold tabular-nums text-danger">
                      -{formatPoishaToBdt(executiveAccounting.totalPromoAndFlashSubsidyPoisha, locale)}
                    </p>
                  </div>
                  <div className="p-3 border border-border rounded-md bg-bg">
                    <p className="text-muted">
                      {isBn ? 'মার্জিনের ওপর ৫% ভ্যাট প্রভিশন' : '5% VAT Provision on Margin'}
                    </p>
                    <p className="mt-1 font-mono text-base font-bold tabular-nums text-warning">
                      -{formatPoishaToBdt(executiveAccounting.estimatedVatOnMarginPoisha, locale)}
                    </p>
                  </div>
                  <div className="p-3 border border-border rounded-md bg-bg">
                    <p className="text-muted">
                      {isBn ? 'নিট রিটেইনড প্ল্যাটফর্ম প্রফিট' : 'Net Retained Platform Profit'}
                    </p>
                    <p className="mt-1 font-mono text-base font-bold tabular-nums text-success">
                      {formatPoishaToBdt(executiveAccounting.netRetainedPlatformProfitPoisha, locale)}
                    </p>
                  </div>
                </div>
              </Card>

              <Card surface="surface" padding="md" className="space-y-3">
                <h3 className="text-sm font-bold text-ink border-b border-border pb-2">
                  {isBn
                    ? 'পেআউট চ্যানেল চার্জ শিডিউল (৳১০,০০০ উদাহরণ)'
                    : 'Payout Channel Fee Schedule (৳10,000 Reference)'}
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-muted">
                        <th className="py-2 px-2">{isBn ? 'মাধ্যম' : 'Channel'}</th>
                        <th className="py-2 px-2">{isBn ? 'চার্জ হার' : 'Rate'}</th>
                        <th className="py-2 px-2 text-right">{isBn ? 'গ্রস' : 'Gross'}</th>
                        <th className="py-2 px-2 text-right">{isBn ? 'চার্জ' : 'Fee'}</th>
                        <th className="py-2 px-2 text-right">{isBn ? 'নিট প্রাপ্তি' : 'Net'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {executiveAccounting.payoutFeeSchedule.map((row) => (
                        <tr key={row.methodNameBn}>
                          <td className="py-2 px-2 font-medium text-ink">
                            {localizedField(row, 'methodNameBn', locale)}
                          </td>
                          <td className="py-2 px-2 font-mono text-muted">
                            {(row.feeRateBp / 100).toFixed(2)}% ({row.feeRateBp} bp)
                          </td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums text-ink">
                            {formatPoishaToBdt(row.sample10kPayoutGrossPoisha, locale)}
                          </td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums text-danger">
                            -{formatPoishaToBdt(row.sample10kFeeDeductedPoisha, locale)}
                          </td>
                          <td className="py-2 px-2 text-right font-mono font-bold tabular-nums text-success">
                            {formatPoishaToBdt(row.sample10kNetReceivedPoisha, locale)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          )}

          {/* Customer Refund Execution & History */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Card surface="surface" padding="md" className="lg:col-span-5 space-y-3">
              <div className="border-b border-border pb-2">
                <h3 className="text-sm font-bold text-ink">
                  {isBn ? 'গ্রাহক রিফান্ড এক্সিকিউশন' : 'Execute Customer Refund'}
                </h3>
                <p className="text-xs text-muted mt-0.5">
                  {isBn
                    ? 'অর্ডার বাতিল বা রিটার্নের পর বিকাশ/ব্যাংক রিফান্ড ও ডাবল-এন্ট্রি ভাউচার পোস্ট করুন।'
                    : 'Issue bKash or bank refund and post balanced double-entry refund voucher.'}
                </p>
              </div>
              <form onSubmit={handleExecuteCustomerRefund} className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-medium text-ink mb-1">
                      {isBn ? 'অর্ডার নম্বর *' : 'Order No *'}
                    </label>
                    <input
                      type="text"
                      list="finance-refund-orders"
                      value={refundOrderNo}
                      onChange={(e) => setRefundOrderNo(e.target.value)}
                      required
                      className="w-full h-9 px-2.5 rounded-[var(--radius-md)] border border-border bg-bg font-mono text-ink"
                    />
                    <datalist id="finance-refund-orders">
                      {availableOrderNos.slice(0, 30).map((ord) => (
                        <option key={ord} value={ord} />
                      ))}
                    </datalist>
                  </div>
                  <Input
                    label={isBn ? 'পরিমাণ (টাকা BDT) *' : 'Amount (BDT) *'}
                    type="number"
                    min={10}
                    value={refundAmountBdt}
                    onChange={(e) => setRefundAmountBdt(e.target.value)}
                    required
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="finance-refund-channel" className="block font-medium text-ink mb-1">
                      {isBn ? 'রিফান্ড মাধ্যম' : 'Channel'}
                    </label>
                    <select
                      id="finance-refund-channel"
                      value={refundChannel}
                      onChange={(e) =>
                        setRefundChannel(e.target.value as 'bkash_manual' | 'bank_transfer')
                      }
                      className="w-full min-h-[44px] px-2 rounded-[var(--radius-md)] border border-border bg-bg text-ink text-base md:text-xs"
                    >
                      <option value="bkash_manual">
                        {isBn ? 'ম্যানুয়াল বিকাশ' : 'bKash Manual'}
                      </option>
                      <option value="bank_transfer">
                        {isBn ? 'ব্যাংক ট্রান্সফার' : 'Bank Transfer'}
                      </option>
                    </select>
                  </div>
                  <Input
                    label={isBn ? 'TrxID / ভাউচার রেফ *' : 'TrxID / Ref *'}
                    value={refundTrxRef}
                    onChange={(e) => setRefundTrxRef(e.target.value)}
                    placeholder="BKS-REF-..."
                    required
                  />
                </div>
                <Input
                  label={isBn ? 'রিফান্ড কারণ *' : 'Reason *'}
                  value={refundReasonBn}
                  onChange={(e) => setRefundReasonBn(e.target.value)}
                  required
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={submittingRefund}
                  className="w-full"
                >
                  {submittingRefund
                    ? isBn ? 'প্রসেস হচ্ছে...' : 'Processing...'
                    : isBn ? 'রিফান্ড কার্যকর ও লেজার পোস্ট করুন' : 'Execute Refund & Post Ledger'}
                </Button>
              </form>
            </Card>

            <Card surface="surface" padding="md" className="lg:col-span-7 space-y-3">
              <div className="flex items-center justify-between border-b border-border pb-2">
                <h3 className="text-sm font-bold text-ink">
                  {isBn ? 'সম্পন্ন গ্রাহক রিফান্ড রেজিস্টার' : 'Customer Refund Register'}
                </h3>
                <span className="font-mono text-xs text-muted">{customerRefunds.length}</span>
              </div>
              {customerRefunds.length === 0 ? (
                <p className="text-xs text-muted py-6 text-center">
                  {isBn ? 'এখনো কোনো গ্রাহক রিফান্ড রেকর্ড নেই।' : 'No customer refunds recorded yet.'}
                </p>
              ) : (
                <div className="divide-y divide-border border border-border rounded-md">
                  {customerRefunds.map((rf) => (
                    <div key={rf.refundId} className="p-3 bg-bg text-xs space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono font-bold text-ink">
                          {rf.refundCode} · {rf.orderNo}{' '}
                          <span className="font-sans font-normal text-muted">
                            ({rf.customerName})
                          </span>
                        </span>
                        <span className="font-mono font-bold tabular-nums text-success">
                          {formatPoishaToBdt(rf.refundAmountPoisha, locale)}
                        </span>
                      </div>
                      <p className="font-mono text-[11px] text-muted">
                        {rf.refundChannel} · TrxID: {rf.refundTrxId} · @
                        {rf.approvedByUsername ?? rf.requestedByUsername}
                      </p>
                      <p className="text-ink">{rf.reasonBn}</p>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      )}

      {/* TAB 3: PRODUCT 360 & CONSIGNMENT QC STOCK RECEIPT */}
      {financeTab === 'product360' && (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card
          surface="surface"
          padding="md"
          className="lg:col-span-8 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-border pb-2">
            <h2 className="text-sm font-bold text-ink flex items-center gap-2">
              <Package className="w-4 h-4" aria-hidden="true" />
              <span><LocalizedText source={"প্রোডাক্ট ৩৬০ ও ইনভেন্টরি কভারেজ (Product 360)"} area="admin" /></span>
            </h2>
            <Badge status="neutral">{product360.length} {" "}<LocalizedText source={"ভ্যারিয়েন্ট"} area="admin" /></Badge>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border text-muted">
                  <th className="py-2 px-2"><LocalizedText source={"পণ্য ও ভ্যারিয়েন্ট"} area="admin" /></th>
                  <th className="py-2 px-2"><LocalizedText source={"On-Hand / Avail"} area="admin" /></th>
                  <th className="py-2 px-2"><LocalizedText source={"৩০ দিনে বিক্রি"} area="admin" /></th>
                  <th className="py-2 px-2"><LocalizedText source={"Days of Cover"} area="admin" /></th>
                  <th className="py-2 px-2"><LocalizedText source={"বিক্রয় মূল্য"} area="admin" /></th>
                  {(isSuperAdmin || isVendor) && (
                    <th className="py-2 px-2"><LocalizedText source={"সাপ্লায়ার প্রদেয়"} area="admin" /></th>
                  )}
                  {isSuperAdmin && (
                    <th className="py-2 px-2"><LocalizedText source={"প্ল্যাটফর্ম মার্জিন"} area="admin" /></th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {product360.map((v) => (
                  <tr key={v.variantId}>
                    <td className="py-2.5 px-2">
                      <p className="font-bold text-ink">{localizedField(v, "productNameBn", locale)}</p>
                      <p className="text-muted">
                        {localizedField(v, "variantTitleBn", locale)} ·{' '}
                        <span className="font-mono">{v.publicSku}</span>
                      </p>
                    </td>
                    <td className="py-2.5 px-2 font-mono">
                      <span className="font-bold text-ink">
                        {v.stockOnHand}
                      </span>{' '}
                      / <span className="text-success">{v.stockAvailable}</span>{' '}
                      {v.isLowStock && (
                        <Badge status="danger"><LocalizedText source={"Low Stock"} area="admin" /></Badge>
                      )}
                    </td>
                    <td className="py-2.5 px-2 font-mono">
                      {v.soldLast30Days} {" "}<LocalizedText source={"টি (7d:"} area="admin" />{" "}{v.soldLast7Days})
                    </td>
                    <td className="py-2.5 px-2 font-mono">
                      {v.daysOfCover} {" "}<LocalizedText source={"দিন"} area="admin" />{" "}</td>
                    <td className="py-2.5 px-2 font-mono font-bold text-ink">
                      {formatPoishaToBdt(v.salePricePoisha, locale)}
                    </td>
                    {(isSuperAdmin || isVendor) && (
                      <td className="py-2.5 px-2 font-mono text-ink">
                        {v.supplierPayablePoisha !== undefined
                          ? formatPoishaToBdt(v.supplierPayablePoisha, locale)
                          : 'HIDDEN'}
                      </td>
                    )}
                    {isSuperAdmin && (
                      <td className="py-2.5 px-2 font-mono font-bold text-success">
                        {v.platformMarginPoisha !== undefined
                          ? formatPoishaToBdt(v.platformMarginPoisha, locale)
                          : 'HIDDEN'}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        {!isVendor && (
          <Card
            surface="surface"
            padding="md"
            className="lg:col-span-4 space-y-3"
          >
            <h2 className="text-sm font-bold text-ink border-b border-border pb-2">
              <LocalizedText source={"কনসাইনমেন্ট স্টক QC রিসিপ্ট (QC Proof Mandatory)"} area="admin" />{" "}</h2>
            <form onSubmit={handleReceiveQcStock} className="space-y-3 text-xs">
              <div>
                <label htmlFor="finance-qc-variant-select" className="block font-medium text-ink mb-1">
                  <LocalizedText source={"ভ্যারিয়েন্ট নির্বাচন করুন *"} area="admin" />{" "}</label>
                <select
                  id="finance-qc-variant-select"
                  value={qcVariantId}
                  onChange={(e) => setQcVariantId(e.target.value)}
                  className="w-full min-h-[44px] px-2 rounded-[var(--radius-md)] border border-border bg-bg text-ink text-base md:text-xs"
                >
                  {qcVariantOptions.map((v) => (
                    <option key={v.variantId} value={v.variantId}>
                      {formatStockIntakeOptionLabel(v, locale)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  label="গৃহীত QC Pass সংখ্যা *"
                  type="number"
                  value={qcReceivedQty}
                  onChange={(e) => setQcReceivedQty(e.target.value)}
                  required
                />
                <Input
                  label="QC বাতিল সংখ্যা"
                  type="number"
                  value={qcRejectedQty}
                  onChange={(e) => setQcRejectedQty(e.target.value)}
                />
              </div>
              <Input
                label="QC ছবির / ভিডিওর প্রমাণ লিংক (Proof URL) *"
                value={qcProofUrl}
                onChange={(e) => setQcProofUrl(e.target.value)}
                required
              />
              <Input
                label="QC নোট *"
                value={qcNoteBn}
                onChange={(e) => setQcNoteBn(e.target.value)}
                required
              />
              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={submittingQc}
                className="w-full"
              >
                {submittingQc
                  ? 'স্টক আপডেট হচ্ছে...'
                  : 'QC যাচাই করে স্টকে যুক্ত করুন'}
              </Button>
            </form>
          </Card>
        )}
      </div>
      )}
    </section>
  );
}

// ============================================================================
// 2. MESSAGING, BLACKLIST, AUTOMATION ENGINE & GOOGLE SHEETS ONE-WAY MIRROR
// ============================================================================

export interface MessagingAutomationAndSheetsPanelProps {
  locale: SupportedLocale;
  isSuperAdmin: boolean;
  availableOrderNos: string[];
  blacklistedPhones: Record<
    string,
    string | { reasonBn: string; blacklistedAt?: string }
  >;
  messageTemplates: MessageTemplateRecord[];
  messageLogs: MessageDispatchLogRecord[];
  automationKillSwitchActive: boolean;
  automationRules: AutomationRuleRecord[];
  automationLogs: AutomationExecutionLogRecord[];
  sheetsSyncHistory: SheetsSyncJobRecord[];
  onRefreshWorkspace: () => Promise<void>;
}

export function MessagingAutomationAndSheetsPanel({
  locale = 'en',
  availableOrderNos,
  blacklistedPhones,
  messageTemplates,
  messageLogs,
  automationKillSwitchActive,
  automationRules,
  automationLogs,
  sheetsSyncHistory,
  onRefreshWorkspace,
}: MessagingAutomationAndSheetsPanelProps) {
  const [feedback, setFeedback] = React.useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Message Preview State
  const [selectedEventKey, setSelectedEventKey] =
    React.useState<MessageEventKey>('ORDER_CONFIRMED');
  const [previewOrderNo, setPreviewOrderNo] = React.useState<string>(
    availableOrderNos[0] ?? 'ORD-261106-0001'
  );
  const [previewResult, setPreviewResult] = React.useState<{
    renderedBn: string;
    waMeDeepLink: string;
    smsDeepLink: string;
    paidWhatsappWarningBn: string | null;
  } | null>(null);

  // Blacklist Form State
  const [blPhone, setBlPhone] = React.useState<string>('01999888777');
  const [blReasonBn, setBlReasonBn] = React.useState<string>(
    'পরপর ৩ বার ভুয়া অর্ডার ও পার্সেল রিসিভ না করার রেকর্ড'
  );

  // Sheets Copy State
  const [copiedCodeGs, setCopiedCodeGs] = React.useState(false);
  const [syncingSheets, setSyncingSheets] = React.useState(false);

  const handleGenerateMessagePreview = async () => {
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'preview_order_message',
          orderNo: previewOrderNo,
          eventKey: selectedEventKey,
        }),
      });
      const data = (await res.json()) as {
        success: boolean;
        errorBn?: string;
        renderedText?: string;
        waMeUrl?: string;
        smsUrl?: string;
      };
      if (res.ok && data.success && data.renderedText) {
        setPreviewResult({
          renderedBn: data.renderedText,
          waMeDeepLink: data.waMeUrl ?? '',
          smsDeepLink: data.smsUrl ?? '',
          paidWhatsappWarningBn: null,
        });
        await onRefreshWorkspace();
      } else {
        setFeedback({
          type: 'error',
          text: data.errorBn ?? 'মেসেজ প্রিভিউ তৈরি করা যায়নি।',
        });
      }
    } catch {
      setFeedback({ type: 'error', text: 'নেটওয়ার্ক ত্রুটি।' });
    }
  };

  const handleUpsertBlacklist = async (action: 'add' | 'remove') => {
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'upsert_blacklist',
          phone: blPhone,
          action,
          reasonBn: blReasonBn,
        }),
      });
      const data = (await res.json()) as {
        success: boolean;
        errorBn?: string;
      };
      if (res.ok && data.success) {
        setFeedback({
          type: 'success',
          text:
            action === 'add'
              ? `${blPhone} নম্বরটি ব্ল্যাকলিস্টে যুক্ত হয়েছে।`
              : `${blPhone} নম্বরটি ব্ল্যাকলিস্ট থেকে সরানো হয়েছে।`,
        });
        await onRefreshWorkspace();
      } else {
        setFeedback({
          type: 'error',
          text: data.errorBn ?? 'ব্ল্যাকলিস্ট আপডেট ব্যর্থ হয়েছে।',
        });
      }
    } catch {
      setFeedback({ type: 'error', text: 'নেটওয়ার্ক ত্রুটি।' });
    }
  };

  const handleToggleAutomation = async (payload: {
    globalKillSwitchActive?: boolean;
    ruleId?: string;
    isEnabled?: boolean;
    dryRunOnly?: boolean;
  }) => {
    setFeedback(null);
    const res = await fetch('/api/admin/workspace', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        operation: 'toggle_automation_rule',
        ...payload,
      }),
    });
    const data = (await res.json()) as { success: boolean; errorBn?: string };
    if (res.ok && data.success) {
      setFeedback({
        type: 'success',
        text: 'অটোমেশন কনফিগারেশন আপডেট হয়েছে।',
      });
      await onRefreshWorkspace();
    } else {
      setFeedback({
        type: 'error',
        text: data.errorBn ?? 'অটোমেশন আপডেট ব্যর্থ।',
      });
    }
  };

  const handleSimulateAutomation = async (ruleId: string) => {
    setFeedback(null);
    const res = await fetch('/api/admin/workspace', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        operation: 'simulate_automation_rule',
        ruleId,
        sampleOrderNo: previewOrderNo,
      }),
    });
    const data = (await res.json()) as {
      success: boolean;
      errorBn?: string;
      log?: AutomationExecutionLogRecord;
    };
    if (res.ok && data.success && data.log) {
      setFeedback({
        type: 'success',
        text: `${data.log.outcomeSummaryBn}`,
      });
      await onRefreshWorkspace();
    } else {
      setFeedback({
        type: 'error',
        text: data.errorBn ?? 'অটোমেশন রান ব্যর্থ হয়েছে।',
      });
    }
  };

  const handleTriggerSheetsSync = async (
    mode: 'incremental' | 'full_resync'
  ) => {
    setSyncingSheets(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'trigger_sheets_sync',
          mode,
        }),
      });
      const data = (await res.json()) as {
        success: boolean;
        errorBn?: string;
        job?: SheetsSyncJobRecord;
      };
      if (res.ok && data.success && data.job) {
        setFeedback({
          type: 'success',
          text: data.job.summaryBn,
        });
        await onRefreshWorkspace();
      } else {
        setFeedback({
          type: 'error',
          text: data.errorBn ?? 'গুগল শিট সিঙ্ক ব্যর্থ।',
        });
      }
    } finally {
      setSyncingSheets(false);
    }
  };

  return (
    <section className="space-y-6 pb-6 scroll-mt-24">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div>
          <h1 className="text-xl font-bold text-ink">
            {locale === 'bn'
              ? 'মেসেজিং, ফ্রড ব্ল্যাকলিস্ট, অটোমেশন ও গুগল শিট সিঙ্ক'
              : 'Messaging, Fraud Blacklist, Automation & Google Sheets Sync'}
          </h1>
          <p className="text-xs text-muted mt-0.5">
            {locale === 'bn'
              ? 'ফ্রি wa.me / sms: ডিপ-লিংক, অটোমেশন কিল-সুইচ ও ড্রাই-রান এবং ৮-ট্যাব গুগল শিট ওয়ান-ওয়ে মিরর'
              : 'Free wa.me / sms: deep-links, automation kill-switch, dry-runs, and 8-tab Google Sheets one-way mirror'}
          </p>
        </div>
        <Badge status={automationKillSwitchActive ? 'danger' : 'success'}>
          {automationKillSwitchActive
            ? 'Automation Kill-Switch ACTIVE'
            : 'Automation Engine Ready'}
        </Badge>
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-3 border rounded-[var(--radius-md)] bg-surface flex items-center justify-between gap-2 text-xs font-medium ${
            feedback.type === 'success'
              ? 'border-success text-success'
              : 'border-danger text-danger'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline cursor-pointer text-ink"
          >
            <LocalizedText source={"বন্ধ করুন"} area="admin" />{" "}</button>
        </div>
      )}

      {/* ROW 1: MESSAGE TEMPLATES + 1-CLICK WA.ME/SMS DEEP LINK & CUSTOMER BLACKLIST */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card
          surface="surface"
          padding="md"
          className="lg:col-span-7 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-border pb-2">
            <h2 className="text-sm font-bold text-ink flex items-center gap-2">
              <MessageSquare className="w-4 h-4" aria-hidden="true" />
              <span><LocalizedText source={"বাইলিঙ্গুয়াল মেসেজ টেমপ্লেট ও ১-ক্লিক ডিপ-লিংক জেনারেটর"} area="admin" /></span>
            </h2>
            <Badge status="success"><LocalizedText source={"wa.me + sms: Free Active"} area="admin" /></Badge>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            <div>
              <label htmlFor="msg-template-event-select" className="block font-medium text-ink mb-1">
                <LocalizedText source={"ইভেন্ট ট্রিগার"} area="admin" />{" "}</label>
              <select
                id="msg-template-event-select"
                value={selectedEventKey}
                onChange={(e) =>
                  setSelectedEventKey(e.target.value as MessageEventKey)
                }
                className="w-full min-h-[44px] px-2 rounded-[var(--radius-md)] border border-border bg-bg text-ink text-base md:text-xs"
              >
                {messageTemplates.map((t) => (
                  <option key={t.eventKey} value={t.eventKey}>
                    {localizedField(t, "eventLabelBn", locale)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="msg-preview-order-select" className="block font-medium text-ink mb-1">
                <LocalizedText source={"অর্ডার নম্বর"} area="admin" />{" "}</label>
              <select
                id="msg-preview-order-select"
                value={previewOrderNo}
                onChange={(e) => setPreviewOrderNo(e.target.value)}
                className="w-full min-h-[44px] px-2 rounded-[var(--radius-md)] border border-border bg-bg text-ink font-mono text-base md:text-xs"
              >
                {availableOrderNos.map((no) => (
                  <option key={no} value={no}>
                    {no}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end">
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={handleGenerateMessagePreview}
                className="w-full"
              >
                <LocalizedText source={"মেসেজ ও লিংক তৈরি করুন"} area="admin" />{" "}</Button>
            </div>
          </div>

          {previewResult && (
            <div className="p-3 border border-border rounded-[var(--radius-md)] bg-bg space-y-2.5 text-xs">
              <p className="font-bold text-ink"><LocalizedText source={"জেনারেটেড বাংলা মেসেজ:"} area="admin" /></p>
              <p className="p-2.5 border border-border rounded-[var(--radius-sm)] bg-surface text-ink">
                {localizedField(previewResult, "renderedBn", locale)}
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <a
                  href={previewResult.waMeDeepLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-md)] border border-ink bg-ink text-bg font-bold"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  <span><LocalizedText source={"Open Free WhatsApp (wa.me)"} area="admin" /></span>
                </a>
                <a
                  href={previewResult.smsDeepLink}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-md)] border border-border bg-surface text-ink font-bold"
                >
                  <span><LocalizedText source={"Open Phone SMS (sms:)"} area="admin" /></span>
                </a>
                <Badge status="warning">
                  <LocalizedText source={"Paid WhatsApp Cloud API: OFF (Per-Message Meta Cost Warning)"} area="admin" />{" "}</Badge>
              </div>
            </div>
          )}

          <div className="space-y-1.5 text-xs">
            <p className="font-bold text-ink">
              <LocalizedText source={"সাম্প্রতিক মেসেজ ডিসপ্যাচ লগ ("} area="admin" />{messageLogs.length})
            </p>
            <div className="max-h-36 overflow-y-auto divide-y divide-border border border-border rounded-[var(--radius-md)]">
              {messageLogs.slice(0, 6).map((m) => (
                <div
                  key={m.id}
                  className="p-2 bg-bg flex items-center justify-between gap-2"
                >
                  <div>
                    <span className="font-mono font-bold text-ink">
                      {m.orderNo}
                    </span>{' '}
                    · <span>{m.eventKey}</span> ({m.channel})
                  </div>
                  <Badge status="info">{m.status}</Badge>
                </div>
              ))}
            </div>
          </div>
        </Card>

        {/* Customer Blacklist & Fraud Registry */}
        <Card
          surface="surface"
          padding="md"
          className="lg:col-span-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-border pb-2">
            <h2 className="text-sm font-bold text-ink flex items-center gap-2">
              <ShieldAlert className="w-4 h-4" aria-hidden="true" />
              <span>
                {locale === 'bn'
                  ? 'গ্রাহক ব্ল্যাকলিস্ট ও ফ্রড রেজিস্ট্রি'
                  : 'Customer Blacklist & Fraud Registry'}
              </span>
            </h2>
            <Badge status="danger">
              {Object.keys(blacklistedPhones).length}{' '}
              {locale === 'bn' ? 'ব্লকড' : 'Blocked'}
            </Badge>
          </div>
          <div className="space-y-3 text-xs">
            <Input
              label="১১ ডিজিটের বাংলাদেশী মোবাইল নম্বর *"
              value={blPhone}
              onChange={(e) => setBlPhone(e.target.value)}
              placeholder="01999888777"
            />
            <Input
              label="ব্ল্যাকলিস্ট করার কারণ *"
              value={blReasonBn}
              onChange={(e) => setBlReasonBn(e.target.value)}
            />
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => void handleUpsertBlacklist('add')}
              >
                <LocalizedText source={"ব্ল্যাকলিস্টে যুক্ত করুন"} area="admin" />{" "}</Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleUpsertBlacklist('remove')}
              >
                <LocalizedText source={"ব্ল্যাকলিস্ট থেকে সরান"} area="admin" />{" "}</Button>
            </div>

            <div className="pt-2 border-t border-border space-y-1.5">
              <p className="font-bold text-ink"><LocalizedText source={"বর্তমানে ব্ল্যাকলিস্টেড নম্বরসমূহ:"} area="admin" /></p>
              <div className="divide-y divide-border border border-border rounded-[var(--radius-md)] max-h-40 overflow-y-auto">
                {Object.entries(blacklistedPhones).map(([phone, info]) => (
                  <div
                    key={phone}
                    className="p-2.5 bg-bg flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="font-mono font-bold text-danger">{phone}</p>
                      <p className="text-muted">
                        {typeof info === 'string' ? info : info.reasonBn}
                      </p>
                    </div>
                    <Badge status="danger"><LocalizedText source={"BLOCKED"} area="admin" /></Badge>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </Card>
      </div>

      {/* ROW 2: AUTOMATION ENGINE ("IF X THEN Z") & GOOGLE SHEETS ONE-WAY MIRROR */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card
          surface="surface"
          padding="md"
          className="lg:col-span-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
            <h2 className="text-sm font-bold text-ink flex items-center gap-2">
              <Zap className="w-4 h-4" aria-hidden="true" />
              <span>
                {locale === 'bn'
                  ? 'অটোমেশন রুলস ইঞ্জিন ("যদি X হয়, তাহলে Z করো")'
                  : 'Automation Rules Engine ("If X then Z")'}
              </span>
            </h2>
            <Button
              type="button"
              variant={automationKillSwitchActive ? 'primary' : 'danger'}
              size="sm"
              onClick={() =>
                void handleToggleAutomation({
                  globalKillSwitchActive: !automationKillSwitchActive,
                })
              }
            >
              {automationKillSwitchActive
                ? 'Kill-Switch বন্ধ করুন (Resume)'
                : 'Global Kill-Switch চালু করুন'}
            </Button>
          </div>

          <div className="space-y-2.5 text-xs">
            {automationRules.map((rule) => (
              <div
                key={rule.ruleId}
                className="p-3 border border-border rounded-[var(--radius-md)] bg-bg space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-ink">{localizedField(rule, "nameBn", locale)}</p>
                  <div className="flex items-center gap-1.5">
                    <Badge status={rule.isEnabled ? 'success' : 'neutral'}>
                      {rule.isEnabled ? 'Enabled' : 'Disabled (Default)'}
                    </Badge>
                    <Badge status={rule.dryRunOnly ? 'info' : 'warning'}>
                      {rule.dryRunOnly ? 'DRY-RUN ONLY' : 'LIVE MODE'}
                    </Badge>
                  </div>
                </div>
                <p className="text-muted">
                  <strong><LocalizedText source={"শর্ত:"} area="admin" /></strong> {localizedField(rule, "conditionSummaryBn", locale)} →{' '}
                  <strong><LocalizedText source={"অ্যাকশন:"} area="admin" /></strong> {localizedField(rule, "actionSummaryBn", locale)}
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      void handleToggleAutomation({
                        ruleId: rule.ruleId,
                        isEnabled: !rule.isEnabled,
                      })
                    }
                  >
                    {rule.isEnabled ? 'নিষ্ক্রিয় করুন' : 'সক্রিয় করুন'}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      void handleToggleAutomation({
                        ruleId: rule.ruleId,
                        dryRunOnly: !rule.dryRunOnly,
                      })
                    }
                  >
                    {rule.dryRunOnly ? 'Switch to LIVE' : 'Switch to DRY-RUN'}
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => void handleSimulateAutomation(rule.ruleId)}
                    leftIcon={<Play className="w-3.5 h-3.5" aria-hidden="true" />}
                  >
                    <LocalizedText source={"টেস্ট সিমুলেশন চালান"} area="admin" />{" "}</Button>
                </div>
              </div>
            ))}
          </div>

          {automationLogs.length > 0 && (
            <div className="pt-2 border-t border-border space-y-1.5 text-xs">
              <p className="font-bold text-ink">
                <LocalizedText source={"অটোমেশন এক্সিকিউশন লগ ("} area="admin" />{automationLogs.length})
              </p>
              <div className="max-h-36 overflow-y-auto divide-y divide-border border border-border rounded-[var(--radius-md)]">
                {automationLogs.slice(0, 5).map((log) => (
                  <div key={log.id} className="p-2 bg-bg">
                    <span className="font-mono font-bold text-ink">
                      [{log.mode}]
                    </span>{' '}
                    <span>{localizedField(log, "outcomeSummaryBn", locale)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>

        {/* Google Sheets One-Way Mirror Sync + Complete Code.gs */}
        <Card
          surface="surface"
          padding="md"
          className="lg:col-span-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
            <h2 className="text-sm font-bold text-ink flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
              <span>
                {locale === 'bn'
                  ? 'গুগল শিট ৮-ট্যাব ওয়ান-ওয়ে মিরর সিঙ্ক'
                  : 'Google Sheets 8-Tab One-Way Mirror Sync'}
              </span>
            </h2>
            <Badge status="warning"><LocalizedText source={"One-Way Mirror Only"} area="admin" /></Badge>
          </div>

          <div className="p-3 border border-border rounded-[var(--radius-md)] bg-bg text-xs space-y-1.5">
            <p className="font-bold text-ink">
              <LocalizedText source={"গুরুত্বপূর্ণ সতর্কতা (One-Way Mirror Policy):"} area="admin" />{" "}</p>
            <p className="text-muted">
              <LocalizedText source={"এই গুগল শিট ইন্টিগ্রেশনটি শুধুমাত্র"} area="admin" />{" "}<strong><LocalizedText source={"One-Way Mirror"} area="admin" /></strong> {" "}<LocalizedText source={"(Orders, Order Items, Inventory, Vendor Ledger, Payouts, Expenses, Ad Spend, Customers)। গুগল শিটে কোনো সংখ্যা বা স্ট্যাটাস এডিট করলে তা কখনোই মূল ইআরপি ডাটাবেসে ফেরত যাবে না।"} area="admin" />{" "}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={syncingSheets}
              onClick={() => void handleTriggerSheetsSync('incremental')}
            >
              {syncingSheets ? 'সিঙ্ক হচ্ছে...' : 'Incremental Sync (নতুন রো)'}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={syncingSheets}
              onClick={() => void handleTriggerSheetsSync('full_resync')}
            >
              <LocalizedText source={"Full Resync (সম্পূর্ণ ৮-ট্যাব রিবিল্ড)"} area="admin" />{" "}</Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={async () => {
                await navigator.clipboard.writeText(
                  CLIENT_GOOGLE_APPS_SCRIPT_CODE_GS
                );
                setCopiedCodeGs(true);
                setTimeout(() => setCopiedCodeGs(false), 2000);
              }}
              leftIcon={
                copiedCodeGs ? (
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )
              }
            >
              {copiedCodeGs ? 'Code.gs কপি হয়েছে!' : 'Apps Script (Code.gs) কপি করুন'}
            </Button>
          </div>

          <pre className="p-3 border border-border rounded-[var(--radius-md)] bg-bg text-[11px] font-mono overflow-x-auto max-h-44">
            {CLIENT_GOOGLE_APPS_SCRIPT_CODE_GS}
          </pre>

          <div className="space-y-1.5 text-xs">
            <p className="font-bold text-ink">
              <LocalizedText source={"সাম্প্রতিক শিট সিঙ্ক জব ("} area="admin" />{sheetsSyncHistory.length})
            </p>
            {sheetsSyncHistory.slice(0, 3).map((job) => (
              <div
                key={job.id}
                className="p-2.5 border border-border rounded-[var(--radius-md)] bg-bg flex items-center justify-between gap-2"
              >
                <div>
                  <p className="font-bold text-ink">{job.summaryBn}</p>
                  <p className="text-muted font-mono">
                    <LocalizedText source={"Mode:"} area="admin" />{" "}{job.mode} {" "}<LocalizedText source={"· Rows:"} area="admin" />{" "}{job.rowsExportedCount}
                  </p>
                </div>
                <Badge status={job.webhookConnected ? 'success' : 'warning'}>
                  {job.webhookConnected
                    ? 'Webhook Pushed'
                    : 'Local Snapshot Ready'}
                </Badge>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </section>
  );
}

// ============================================================================
// 3. SUPER ADMIN CONTROL CENTER, MASKED CREDENTIALS VAULT & CRON JOBS PANEL
// ============================================================================

export interface NotificationEmailSettingsDTO {
  enabled: boolean;
  adminEmail: string;
  fromEmail: string;
  events: Record<string, boolean>;
  resendKeyConfigured: boolean;
}

export interface NotificationEmailLogDTO {
  id: string;
  orderNo: string;
  eventKey: string;
  recipientMasked: string;
  subject: string;
  status: 'sent' | 'failed';
  errorEn: string | null;
  createdAt: string;
}

/** The order events that can reach the admin inbox; kept in server order. */
export const NOTIFICATION_EMAIL_EVENT_OPTIONS: Array<{ key: string; bn: string; en: string }> = [
  { key: 'ORDER_CONFIRMED', bn: 'অর্ডার কনফার্মড', en: 'Order confirmed' },
  { key: 'ORDER_PACKED', bn: 'প্যাকিং সম্পন্ন', en: 'Order packed' },
  { key: 'ORDER_SHIPPED', bn: 'কুরিয়ারে হস্তান্তর', en: 'Order shipped' },
  { key: 'OUT_FOR_DELIVERY', bn: 'ডেলিভারির পথে', en: 'Out for delivery' },
  { key: 'ORDER_DELIVERED', bn: 'ডেলিভারি সম্পন্ন', en: 'Order delivered' },
  { key: 'RETURN_INITIATED', bn: 'রিটার্ন শুরু / ফেরত', en: 'Return initiated' },
  { key: 'ORDER_CANCELLED', bn: 'অর্ডার বাতিল', en: 'Order cancelled' },
];

export interface SuperAdminControlCenterPanelProps {
  siteSettings: SiteSettingsRecord;
  maskedCredentials: MaskedCredentialStatusDTO[];
  scheduledJobs: ScheduledJobRecord[];
  backupSnapshots?: SystemBackupSnapshotMeta[];
  notificationEmail?: NotificationEmailSettingsDTO | null;
  notificationEmailLogs?: NotificationEmailLogDTO[];
  onRefreshWorkspace: () => Promise<void>;
  locale?: SupportedLocale;
}

export function SuperAdminControlCenterPanel({
  siteSettings,
  maskedCredentials,
  scheduledJobs,
  backupSnapshots = [],
  notificationEmail = null,
  notificationEmailLogs = [],
  onRefreshWorkspace,
  locale = 'en',
}: SuperAdminControlCenterPanelProps) {
  const bn = locale === 'bn';
  const t = React.useCallback((b: string, e: string) => (bn ? b : e), [bn]);
  const [controlSubTab, setControlSubTab] = React.useState<
    'storefront' | 'operations' | 'vault' | 'jobs_backups'
  >('storefront');
  const [creatingSnapshot, setCreatingSnapshot] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Contact Page Content Editor State
  const aboutContact = siteSettings.aboutContactPage;
  const [aboutTitleBn, setAboutTitleBn] = React.useState(aboutContact?.titleBn ?? 'যোগাযোগ ও আমাদের পরিচিতি');
  const [aboutTitleEn, setAboutTitleEn] = React.useState(aboutContact?.titleEn ?? 'Contact & About Us');
  const [aboutSubtitleBn, setAboutSubtitleBn] = React.useState(aboutContact?.subtitleBn ?? 'বাংলাদেশের তৃণমূল কারিগর ও গ্রাহকদের মাঝে নির্ভরযোগ্য, কিউসি-যাচাইকৃত কনসাইনমেন্ট প্ল্যাটফর্ম।');
  const [aboutSubtitleEn, setAboutSubtitleEn] = React.useState(aboutContact?.subtitleEn ?? 'Reliable, QC-verified consignment platform bridging authentic artisans and valued customers.');
  const [storyTitleBn, setStoryTitleBn] = React.useState(aboutContact?.storyTitleBn ?? 'পঞ্চবিন্দু (PANCHABINDU) কীভাবে কাজ করে?');
  const [storyTitleEn, setStoryTitleEn] = React.useState(aboutContact?.storyTitleEn ?? 'How PANCHABINDU Works');
  const [storyP1Bn, setStoryP1Bn] = React.useState(aboutContact?.storyParagraph1Bn ?? 'পঞ্চবিন্দু একটি আধুনিক মাল্টি-ভেন্ডর কনসাইনমেন্ট কমার্স প্ল্যাটফর্ম। আমরা বাংলাদেশের স্থানীয় তাঁতি, চাষী ও কারিগরদের সাথে সরাসরি কাজ করি। প্রতিটি পণ্য আমাদের নিজস্ব সেন্ট্রাল ওয়্যারহাউসে রিসিভ করে অভিজ্ঞ টিম দ্বারা গুণগত মান (QC) নিশ্চিত করার পর প্যাকেজিং ও ডেলিভারি করা হয়।');
  const [storyP1En, setStoryP1En] = React.useState(aboutContact?.storyParagraph1En ?? 'PANCHABINDU is a transparent consignment commerce platform connecting verified regional artisans with consumers nationwide.');
  const [storyP2Bn, setStoryP2Bn] = React.useState(aboutContact?.storyParagraph2Bn ?? 'আমাদের প্রধান লক্ষ্য হলো—ক্রেতা যেন ঘরে বসেই শতভাগ খাঁটি পণ্য পান, এবং প্রান্তিক উৎপাদক যেন তাদের পণ্যের সঠিক ন্যায্যমূল্য ও সঠিক সময়ে পেমেন্ট পান।');
  const [storyP2En, setStoryP2En] = React.useState(aboutContact?.storyParagraph2En ?? 'Our mission is simple: ensure authentic provenance and fair trade for suppliers, while guaranteeing pristine product quality and peace of mind for every customer.');
  const [warehouseAddressBn, setWarehouseAddressBn] = React.useState(aboutContact?.warehouseAddressBn ?? 'প্লট ১২, রোড ৪/এ, ধানমন্ডি আ/এ, ঢাকা-১২০৯');
  const [warehouseAddressEn, setWarehouseAddressEn] = React.useState(aboutContact?.warehouseAddressEn ?? 'Plot 12, Road 4/A, Dhanmondi R/A, Dhaka-1209');
  const [helplineHoursBn, setHelplineHoursBn] = React.useState(aboutContact?.helplineHoursBn ?? 'সকাল ৯টা – রাত ১০টা (প্রতিদিন)');
  const [helplineHoursEn, setHelplineHoursEn] = React.useState(aboutContact?.helplineHoursEn ?? '9 AM – 10 PM Everyday');
  const [savingAboutPage, setSavingAboutPage] = React.useState(false);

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
  // Admin email notification settings (Resend)
  const [emailAdminInput, setEmailAdminInput] = React.useState(notificationEmail?.adminEmail ?? '');
  const [emailFromInput, setEmailFromInput] = React.useState(notificationEmail?.fromEmail ?? '');
  const [emailEnabledInput, setEmailEnabledInput] = React.useState(notificationEmail?.enabled ?? false);
  const [emailEventInputs, setEmailEventInputs] = React.useState<Record<string, boolean>>(
    notificationEmail?.events ?? {}
  );
  const [resendKeyInput, setResendKeyInput] = React.useState('');
  const [savingEmailSettings, setSavingEmailSettings] = React.useState(false);
  const [savingResendKey, setSavingResendKey] = React.useState(false);
  const [sendingTestEmail, setSendingTestEmail] = React.useState(false);

  React.useEffect(() => {
    if (!notificationEmail) return;
    setEmailAdminInput(notificationEmail.adminEmail);
    setEmailFromInput(notificationEmail.fromEmail);
    setEmailEnabledInput(notificationEmail.enabled);
    setEmailEventInputs(notificationEmail.events);
  }, [notificationEmail]);

  const [selectedCredKey, setSelectedCredKey] =
    React.useState<IntegrationCredentialKey>('STEADFAST_API_KEY');
  const [rawSecretInput, setRawSecretInput] = React.useState('');
  const [savingCred, setSavingCred] = React.useState(false);

  const handleSaveAboutPage = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAboutPage(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'update_about_contact_settings',
          patch: {
            titleBn: aboutTitleBn,
            titleEn: aboutTitleEn,
            subtitleBn: aboutSubtitleBn,
            subtitleEn: aboutSubtitleEn,
            storyTitleBn,
            storyTitleEn,
            storyParagraph1Bn: storyP1Bn,
            storyParagraph1En: storyP1En,
            storyParagraph2Bn: storyP2Bn,
            storyParagraph2En: storyP2En,
            warehouseAddressBn,
            warehouseAddressEn,
            helplineHoursBn,
            helplineHoursEn,
          },
        }),
      });
      const data = await res.json();
      if (data.success) {
        setFeedback({
          type: 'success',
          text: 'কন্টাক্ট ও আমাদের পরিচিতি পেজের তথ্য সফলভাবে সংরক্ষিত হয়েছে।',
        });
        await onRefreshWorkspace();
      } else {
        setFeedback({
          type: 'error',
          text: data.errorBn || 'সংরক্ষণ করতে সমস্যা হয়েছে।',
        });
      }
    } finally {
      setSavingAboutPage(false);
    }
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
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
            freeDeliveryThresholdPoisha: takaToPoisha(
              Number(freeDeliveryTaka) || 0
            ),
            globalEscrowHoldDays: Math.max(1, Number(escrowHoldDays) || 7),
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
      };
      if (res.ok && data.success) {
        setFeedback({
          type: 'success',
          text: 'ব্র্যান্ডিং, কুরিয়ার স্টোরনেম, প্রেরকের ঠিকানা এবং মেইনটেন্যান্স সেটিংস আপডেট হয়েছে।',
        });
        await onRefreshWorkspace();
      } else {
        setFeedback({
          type: 'error',
          text: data.errorBn ?? 'সেটিংস সংরক্ষণ ব্যর্থ।',
        });
      }
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveOrRevokeCredential = async (action: 'save' | 'revoke') => {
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
      };
      if (res.ok && data.success) {
        setRawSecretInput('');
        setFeedback({
          type: 'success',
          text:
            action === 'save'
              ? `${selectedCredKey} এনক্রিপ্টেড ভল্টে সংরক্ষিত হয়েছে (ব্রাউজারে কখনোই মূল মান ফেরত আসবে না)।`
              : `${selectedCredKey} প্রত্যাহার (Revoke) করা হয়েছে।`,
        });
        await onRefreshWorkspace();
      } else {
        setFeedback({
          type: 'error',
          text: data.errorBn ?? 'ক্রেডেনশিয়াল আপডেট ব্যর্থ।',
        });
      }
    } finally {
      setSavingCred(false);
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
          events: emailEventInputs,
        }),
      });
      const data = (await res.json()) as { success: boolean; errorBn?: string };
      if (res.ok && data.success) {
        setFeedback({ type: 'success', text: 'ইমেইল নোটিফিকেশন সেটিংস সংরক্ষিত হয়েছে।' });
        await onRefreshWorkspace();
      } else {
        setFeedback({ type: 'error', text: data.errorBn ?? 'ইমেইল সেটিংস সংরক্ষণ ব্যর্থ।' });
      }
    } finally {
      setSavingEmailSettings(false);
    }
  };

  const handleSendTestEmail = async () => {
    setSendingTestEmail(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operation: 'send_test_notification_email' }),
      });
      const data = (await res.json()) as { success: boolean; errorBn?: string; errorEn?: string };
      if (res.ok && data.success) {
        setFeedback({ type: 'success', text: 'টেস্ট ইমেইল পাঠানো হয়েছে (ডেলিভারি লগ দেখুন)।' });
        await onRefreshWorkspace();
      } else {
        setFeedback({
          type: 'error',
          text: [data.errorBn, data.errorEn].filter(Boolean).join(' — ') || 'টেস্ট ইমেইল ব্যর্থ।',
        });
      }
    } finally {
      setSendingTestEmail(false);
    }
  };

  const handleSaveResendKey = async () => {
    setSavingResendKey(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'save_or_revoke_credential',
          keyName: 'RESEND_API_KEY',
          action: 'save',
          rawSecretValue: resendKeyInput,
        }),
      });
      const data = (await res.json()) as { success: boolean; errorBn?: string };
      if (res.ok && data.success) {
        setResendKeyInput('');
        setFeedback({ type: 'success', text: 'Resend API Key এনক্রিপ্টেড ভল্টে সংরক্ষিত হয়েছে।' });
        await onRefreshWorkspace();
      } else {
        setFeedback({ type: 'error', text: data.errorBn ?? 'Resend কী সংরক্ষণ ব্যর্থ।' });
      }
    } finally {
      setSavingResendKey(false);
    }
  };

  const handleRunCronJobNow = async (
    jobKey: ScheduledJobRecord['jobKey']
  ) => {
    setFeedback(null);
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
      job?: ScheduledJobRecord;
    };
    if (res.ok && data.success && data.job) {
      setFeedback({
        type: 'success',
        text: `${data.job.nameBn}: ${data.job.lastOutputBn}`,
      });
      await onRefreshWorkspace();
    } else {
      setFeedback({
        type: 'error',
        text: data.errorBn ?? 'শিডিউলড জব রান ব্যর্থ।',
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
      };
      if (res.ok && data.success && data.snapshot) {
        setFeedback({
          type: 'success',
          text: `SHA-256 ব্যাকআপ স্ন্যাপশট তৈরি হয়েছে (${data.snapshot.snapshotId}, ${data.snapshot.totalOrdersCount} অর্ডার)।`,
        });
        await onRefreshWorkspace();
      } else {
        setFeedback({
          type: 'error',
          text: data.errorBn ?? 'ব্যাকআপ স্ন্যাপশট তৈরি ব্যর্থ হয়েছে।',
        });
      }
    } catch {
      setFeedback({
        type: 'error',
        text: 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।',
      });
    } finally {
      setCreatingSnapshot(false);
    }
  };

  const configuredCredCount = maskedCredentials.filter((c) => c.isConfigured).length;

  return (
    <section className="space-y-5 pb-6 scroll-mt-24">
      {/* 1. Executive Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-border pb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-[var(--radius-md)] border border-border bg-surface flex items-center justify-center shrink-0">
            <Sliders className="w-5 h-5 text-ink" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-bold text-ink tracking-tight">
                {t(
                  'স্টোর ডিজাইন, কনটেন্ট ও কন্ট্রোল সেন্টার',
                  'Store Design, Content & Control Center'
                )}
              </h1>
              <Badge status={maintenanceMode ? 'danger' : 'success'}>
                {maintenanceMode
                  ? t('মেইনটেন্যান্স চালু', 'Maintenance ON')
                  : t('স্টোরফ্রন্ট লাইভ', 'Storefront Live')}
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

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleDownloadBackupJson}
          leftIcon={<Download className="w-3.5 h-3.5" aria-hidden="true" />}
        >
          {t('সম্পূর্ণ JSON ব্যাকআপ এক্সপোর্ট', 'Export Full JSON Backup')}
        </Button>
      </div>

      {/* 2. Control Center Status KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 border border-border rounded-[var(--radius-md)] bg-surface space-y-1">
          <span className="text-xs text-muted">{t('স্টোরফ্রন্ট অবস্থা', 'Storefront Status')}</span>
          <p
            className={`text-base font-bold ${
              maintenanceMode
                ? 'text-rose-700 dark:text-rose-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {maintenanceMode ? t('মেইনটেন্যান্স মোড', 'Maintenance Mode') : t('লাইভ ও সক্রিয়', 'Live & Active')}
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
          <span className="text-xs text-muted">{t('ইমেইল অ্যালার্ট (Resend)', 'Email Alerts (Resend)')}</span>
          <p
            className={`text-base font-bold ${
              notificationEmail?.enabled
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {notificationEmail?.enabled ? t('সক্রিয়', 'Active') : t('নিষ্ক্রিয়', 'Inactive')}
          </p>
          <p className="text-[11px] text-muted">
            {notificationEmail?.resendKeyConfigured
              ? t('Resend API কী সংরক্ষিত', 'Resend API key saved')
              : t('Resend API কী যুক্ত নেই', 'Resend API key missing')}
          </p>
        </div>

        <div className="p-4 border border-border rounded-[var(--radius-md)] bg-surface space-y-1">
          <span className="text-xs text-muted">{t('ক্রন ও ব্যাকআপ', 'Cron & Backups')}</span>
          <p className="text-base font-bold font-mono text-ink tabular-nums">
            {scheduledJobs.length} {t('জব', 'Jobs')} · {backupSnapshots.length} {t('স্ন্যাপশট', 'Snapshots')}
          </p>
          <p className="text-[11px] text-muted">
            {t('SHA-256 অখণ্ডতা যাচাইকৃত', 'SHA-256 integrity verified')}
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
        className="border-b border-border flex items-center gap-1 overflow-x-auto"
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
              key: 'operations' as const,
              icon: Settings,
              labelBn: '২. ব্র্যান্ডিং, কুরিয়ার ও ইমেইল',
              labelEn: '2. Branding, Courier & Email',
            },
            {
              key: 'vault' as const,
              icon: KeyRound,
              labelBn: `৩. ক্রেডেনশিয়াল ভল্ট (${configuredCredCount}/${maskedCredentials.length})`,
              labelEn: `3. Credential Vault (${configuredCredCount}/${maskedCredentials.length})`,
            },
            {
              key: 'jobs_backups' as const,
              icon: Clock3,
              labelBn: `৪. ক্রন জবস ও ব্যাকআপ (${scheduledJobs.length})`,
              labelEn: `4. Cron Jobs & Backups (${scheduledJobs.length})`,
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
              className={`min-h-[44px] px-3.5 py-2 text-xs whitespace-nowrap shrink-0 border-b-2 -mb-px transition-colors cursor-pointer inline-flex items-center gap-2 ${
                active
                  ? 'border-ink text-ink font-semibold'
                  : 'border-transparent text-muted hover:text-ink font-medium'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{bn ? tab.labelBn : tab.labelEn}</span>
            </button>
          );
        })}
      </div>

      {/* SUB-TAB 1: STORE DESIGN, CONTENT & ABOUT PAGE EDITOR */}
      {controlSubTab === 'storefront' && (
        <div className="space-y-6">
          <StorefrontContentPanel siteSettings={siteSettings} onRefresh={onRefreshWorkspace} />

          <Card surface="surface" padding="md" className="space-y-4">
            <div className="border-b border-border pb-3">
              <h2 className="text-sm font-bold text-ink flex items-center gap-2">
                <Settings className="w-4 h-4 text-muted" aria-hidden="true" />
                <span>
                  {t(
                    'কন্টাক্ট ও আমাদের পরিচিতি পেজ কনটেন্ট এডিটর',
                    'Contact & About Us Page Content Editor'
                  )}
                </span>
              </h2>
              <p className="text-xs text-muted mt-0.5">
                {t(
                  'স্টোরফ্রন্টের "যোগাযোগ ও পরিচিতি" পেজের সকল টেক্সট, হেডলাইন, ঠিকানা ও হেল্পলাইন আওয়ার্স সরাসরি সম্পাদনা করুন।',
                  'Edit headlines, brand story, warehouse address, and helpline hours for the storefront Contact & About page.'
                )}
              </p>
            </div>

            <form onSubmit={handleSaveAboutPage} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Input
                  label={t('পেজ টাইটেল (বাংলা) *', 'Page Title (Bangla) *')}
                  value={aboutTitleBn}
                  onChange={(e) => setAboutTitleBn(e.target.value)}
                  required
                />
                <Input
                  label="Page Title (English) *"
                  value={aboutTitleEn}
                  onChange={(e) => setAboutTitleEn(e.target.value)}
                  required
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Input
                  label={t('পেজ সাবটাইটেল (বাংলা) *', 'Page Subtitle (Bangla) *')}
                  value={aboutSubtitleBn}
                  onChange={(e) => setAboutSubtitleBn(e.target.value)}
                  required
                />
                <Input
                  label="Page Subtitle (English) *"
                  value={aboutSubtitleEn}
                  onChange={(e) => setAboutSubtitleEn(e.target.value)}
                  required
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Input
                  label={t('গল্প ও দর্শন শিরোনাম (বাংলা) *', 'Story Title (Bangla) *')}
                  value={storyTitleBn}
                  onChange={(e) => setStoryTitleBn(e.target.value)}
                  required
                />
                <Input
                  label="Story Title (English) *"
                  value={storyTitleEn}
                  onChange={(e) => setStoryTitleEn(e.target.value)}
                  required
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="brand-story-p1-bn" className="block font-medium text-ink mb-1.5">
                    {t('আমাদের গল্প প্যারাগ্রাফ ১ (বাংলা) *', 'Our Story Paragraph 1 (Bangla) *')}
                  </label>
                  <textarea
                    id="brand-story-p1-bn"
                    rows={3}
                    value={storyP1Bn}
                    onChange={(e) => setStoryP1Bn(e.target.value)}
                    required
                    className="w-full p-2.5 rounded-[var(--radius-sm)] border border-border bg-bg text-ink text-base md:text-xs focus:outline-none focus:border-ink"
                  />
                </div>
                <div>
                  <label htmlFor="brand-story-p1-en" className="block font-medium text-ink mb-1.5">
                    Our Story Paragraph 1 (English) *
                  </label>
                  <textarea
                    id="brand-story-p1-en"
                    rows={3}
                    value={storyP1En}
                    onChange={(e) => setStoryP1En(e.target.value)}
                    required
                    className="w-full p-2.5 rounded-[var(--radius-sm)] border border-border bg-bg text-ink text-base md:text-xs focus:outline-none focus:border-ink"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="brand-story-p2-bn" className="block font-medium text-ink mb-1.5">
                    {t('আমাদের গল্প প্যারাগ্রাফ ২ (বাংলা) *', 'Our Story Paragraph 2 (Bangla) *')}
                  </label>
                  <textarea
                    id="brand-story-p2-bn"
                    rows={3}
                    value={storyP2Bn}
                    onChange={(e) => setStoryP2Bn(e.target.value)}
                    required
                    className="w-full p-2.5 rounded-[var(--radius-sm)] border border-border bg-bg text-ink text-base md:text-xs focus:outline-none focus:border-ink"
                  />
                </div>
                <div>
                  <label htmlFor="brand-story-p2-en" className="block font-medium text-ink mb-1.5">
                    Our Story Paragraph 2 (English) *
                  </label>
                  <textarea
                    id="brand-story-p2-en"
                    rows={3}
                    value={storyP2En}
                    onChange={(e) => setStoryP2En(e.target.value)}
                    required
                    className="w-full p-2.5 rounded-[var(--radius-sm)] border border-border bg-bg text-ink text-base md:text-xs focus:outline-none focus:border-ink"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Input
                  label={t('সেন্ট্রাল ওয়্যারহাউস ঠিকানা (বাংলা) *', 'Central Warehouse Address (Bangla) *')}
                  value={warehouseAddressBn}
                  onChange={(e) => setWarehouseAddressBn(e.target.value)}
                  required
                />
                <Input
                  label="Central Warehouse Address (English) *"
                  value={warehouseAddressEn}
                  onChange={(e) => setWarehouseAddressEn(e.target.value)}
                  required
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Input
                  label={t('হেল্পলাইন কর্মঘণ্টা (বাংলা) *', 'Helpline Hours (Bangla) *')}
                  value={helplineHoursBn}
                  onChange={(e) => setHelplineHoursBn(e.target.value)}
                  required
                />
                <Input
                  label="Helpline Hours (English) *"
                  value={helplineHoursEn}
                  onChange={(e) => setHelplineHoursEn(e.target.value)}
                  required
                />
              </div>

              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={savingAboutPage}
                className="w-full md:w-auto"
              >
                {savingAboutPage
                  ? t('সংরক্ষণ হচ্ছে...', 'Saving...')
                  : t('কন্টাক্ট পেজ কনটেন্ট সেভ করুন', 'Save Contact Page Content')}
              </Button>
            </form>
          </Card>
        </div>
      )}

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
              </h2>
              <Badge status={maintenanceMode ? 'danger' : 'success'}>
                {maintenanceMode ? 'Maintenance ON' : 'Storefront Live'}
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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label={t('ফ্রি ডেলিভারি থ্রেশহোল্ড (BDT)', 'Free Delivery Threshold (BDT)')}
                  type="number"
                  value={freeDeliveryTaka}
                  onChange={(e) => setFreeDeliveryTaka(e.target.value)}
                />
                <Input
                  label={t('এসক্রো হোল্ড পিরিয়ড (দিন)', 'Escrow Hold Period (Days)')}
                  type="number"
                  value={escrowHoldDays}
                  onChange={(e) => setEscrowHoldDays(e.target.value)}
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
              </label>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={savingSettings}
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

          {/* Admin email alerts (Resend) */}
          <Card surface="surface" padding="md" className="lg:col-span-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
              <h2 className="text-sm font-bold text-ink flex items-center gap-2">
                <Mail className="w-4 h-4 text-muted" aria-hidden="true" />
                <span>{t('অ্যাডমিন ইমেইল অ্যালার্ট (Resend)', 'Admin Email Alerts (Resend)')}</span>
              </h2>
              <Badge status={notificationEmail?.enabled ? 'success' : 'warning'}>
                {notificationEmail?.enabled ? t('চালু', 'Active') : t('বন্ধ', 'Off')}
                {' · '}
                {notificationEmail?.resendKeyConfigured
                  ? t('কী সংরক্ষিত', 'Key saved')
                  : t('কী নেই', 'No key')}
              </Badge>
            </div>

            <form onSubmit={handleSaveNotificationEmail} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Input
                  label={t('অ্যাডমিন ইমেইল (অ্যালার্ট কোথায় যাবে)', 'Admin Email (Recipient)')}
                  type="email"
                  value={emailAdminInput}
                  onChange={(e) => setEmailAdminInput(e.target.value)}
                  placeholder="owner@yourdomain.com"
                />
                <Input
                  label={t('প্রেরক ইমেইল (Resend-এ ভেরিফাইড)', 'From Email (Verified in Resend)')}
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
                <span>{t('অর্ডার আপডেট ইমেইল চালু রাখুন', 'Enable order update emails')}</span>
              </label>

              <fieldset className="space-y-2">
                <legend className="font-medium text-ink">
                  {t('কোন কোন ইভেন্টে ইমেইল যাবে', 'Trigger events')}
                </legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {NOTIFICATION_EMAIL_EVENT_OPTIONS.map((option) => (
                    <label
                      key={option.key}
                      className="flex items-center gap-2 min-h-[44px] px-2.5 rounded-[var(--radius-sm)] border border-border bg-bg cursor-pointer"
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

              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="primary" size="sm" disabled={savingEmailSettings}>
                  {t('ইমেইল সেটিংস সংরক্ষণ', 'Save Email Settings')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={sendingTestEmail}
                  onClick={() => void handleSendTestEmail()}
                >
                  {t('টেস্ট ইমেইল পাঠান', 'Send Test Email')}
                </Button>
              </div>
            </form>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end border-t border-border pt-3">
              <div className="sm:col-span-8">
                <Input
                  label="Resend API Key (re_...)"
                  type="password"
                  value={resendKeyInput}
                  onChange={(e) => setResendKeyInput(e.target.value)}
                  placeholder="re_xxxxxxxx"
                />
              </div>
              <div className="sm:col-span-4">
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  className="w-full"
                  disabled={savingResendKey || resendKeyInput.trim().length < 6}
                  onClick={() => void handleSaveResendKey()}
                >
                  {t('কী সংরক্ষণ করুন', 'Save Key')}
                </Button>
              </div>
            </div>
            <p className="text-[11px] text-muted leading-relaxed">
              {t(
                'resend.com → Domains-এ ডোমেইন ভেরিফাই করে re_ কী নিন। কী AES-256-GCM এনক্রিপ্টেড অবস্থায় সার্ভারে থাকে; ব্রাউজারে কখনোই ফেরত আসে না।',
                'Verify your domain in Resend → Domains and paste your re_ key. Keys are encrypted at rest with AES-256-GCM and never returned to the browser.'
              )}
            </p>

            <div className="border-t border-border pt-3 text-xs space-y-2">
              <p className="font-semibold text-ink">
                {t('সাম্প্রতিক ইমেইল ডেলিভারি', 'Recent Email Deliveries')}
              </p>
              {notificationEmailLogs.length === 0 ? (
                <p className="text-muted text-[11px]">
                  {t('এখনো কোনো ইমেইল পাঠানো হয়নি।', 'No emails sent yet.')}
                </p>
              ) : (
                <ul className="divide-y divide-border border border-border rounded-[var(--radius-sm)] bg-bg">
                  {notificationEmailLogs.map((entry) => (
                    <li key={entry.id} className="px-3 py-2 flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-ink">{entry.subject}</span>
                      <span className="flex items-center gap-2 shrink-0">
                        <span className="font-mono text-[10px] text-muted tabular-nums">
                          {new Date(entry.createdAt).toLocaleString(bn ? 'bn-BD' : 'en-GB')}
                        </span>
                        <Badge status={entry.status === 'sent' ? 'success' : 'danger'}>
                          {entry.status === 'sent' ? t('পাঠানো হয়েছে', 'Sent') : t('ব্যর্থ', 'Failed')}
                        </Badge>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
        </div>
      )}

      {/* SUB-TAB 3: MASKED CREDENTIALS VAULT */}
      {controlSubTab === 'vault' && (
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
                placeholder="sk_live_..."
              />
            </div>
            <div className="sm:col-span-3 flex gap-2">
              <Button
                type="button"
                variant="primary"
                size="sm"
                className="flex-1"
                disabled={savingCred}
                onClick={() => void handleSaveOrRevokeCredential('save')}
              >
                {t('সংরক্ষণ', 'Save')}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="flex-1"
                disabled={savingCred}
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
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              {scheduledJobs.map((job) => (
                <div
                  key={job.jobKey}
                  className="p-3.5 border border-border rounded-[var(--radius-md)] bg-bg flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-bold text-ink">{localizedField(job, 'nameBn', locale)}</p>
                      <Badge status={job.lastStatus === 'success' ? 'success' : 'info'}>
                        {job.scheduleCron}
                      </Badge>
                    </div>
                    <p className="text-muted text-[11px] leading-relaxed">
                      {localizedField(job, 'lastOutputBn', locale)}
                    </p>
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
                      onClick={() => void handleRunCronJobNow(job.jobKey)}
                      leftIcon={<Play className="w-3.5 h-3.5" aria-hidden="true" />}
                    >
                      {t('এখনই চালান', 'Run Now')}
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
                  <h2 className="text-sm font-bold text-ink">
                    {t(
                      'সিস্টেম ব্যাকআপ স্ন্যাপশট (SHA-256 চেকসাম)',
                      'System Backup Snapshots (SHA-256 Checksum)'
                    )}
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
                  {t('কনফিগ JSON এক্সপোর্ট', 'Export Config JSON')}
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
