'use client';

// src/components/admin/vendors-hub-panel.tsx
// Unified Admin → Vendors Hub
// Consolidates Vendor Directory, 360° Partner Profile (Terms, Portal Permissions,
// Products & Stock Intake History, Linked Orders & Payouts, KYC & 15Q Onboarding),
// Approvals & Stock Queue (Consignment Lots QC, Price Proposals, Profile Requests, KYC),
// and SLA Performance & Multi-Supplier Offers into one minimalist, deeply connected workspace.

import {
  VendorEscrowReleaseForm,
  type LockedEscrowDiagnosticItem,
} from './vendor-escrow-release-form';
import * as React from 'react';
import { isSafeProofHref } from '@/lib/security/safe-url';
import {
  ArrowUpRight,
  Award,
  Banknote,
  Building2,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Coins,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  GitFork,
  KeyRound,
  MessageSquare,
  Package,
  PackagePlus,
  Plus,
  Printer,
  ReceiptText,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  User,
  UserPlus,
  Wallet,
  XCircle,
} from 'lucide-react';
import { adminFetch as fetch } from '@/lib/admin/admin-fetch';
import { formatPoishaToBdt } from '@/lib/money';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { localizedField } from '@/lib/i18n/ui-text';
import { Badge, Button, Card, EmptyState, FunctionInfoBadge, Skeleton } from '@/components/ui/primitives';
import { ResponsiveSheet } from '@/components/ui/responsive-sheet';
import { PasswordStrengthChecklist } from '@/components/security/password-strength-checklist';
import {
  PASSWORD_MIN_LENGTH,
  suggestStrongPassword,
  validateStrongPassword,
} from '@/lib/security/password-policy';
import { KycPanel } from '@/components/vendor/kyc-panel';
import { VendorLedgerSupplyPanel } from './vendor-ledger-supply-panel';
import { VendorCommissionPanel } from './vendor-commission-panel';
import { summarizeSupply, type SupplySummary } from './vendor-ledger-summary';
import { cn } from '@/lib/utils';
import type { OrderGridRowDTO, VendorEscrowBalance } from '@/types/domain';
import type {
  ImmutableVendorLedgerRecord,
  ManualCourierParcelRecord,
  VendorPayoutRequestRecord,
  VendorProfileRecord,
} from '@/lib/admin/phase4b-service';
import { VENDOR_ONBOARDING_15_QUESTIONS } from '@/lib/admin/vendor-onboarding-questions';
import type {
  Product360VariantDTO,
  StockIntakeVariantDTO,
} from '@/lib/admin/phase4c-service';
import {
  formatStockIntakeOptionLabel,
  isRecentlyAddedOption,
  resolveStockIntakeOptions,
  toStockIntakeOption,
} from '@/lib/admin/stock-intake-options';
import type { VendorScorecardRowDTO } from '@/lib/admin/phase6-service';
import type {
  ConsignmentDispatchLotRecord,
  Phase7WorkspaceOverviewDTO,
  SupplierProductOfferRecord,
  VendorFulfillmentGroupRecord,
  VendorPriceProposalRecord,
} from '@/lib/admin/phase7-service';
import type {
  AdminVendorControlSnapshot,
  AdminVendorRequestDTO,
  AdminVendorRowDTO,
  VendorCapabilityFlags,
  VendorVisibilityFlags,
} from '@/lib/vendor/vendor-types';

export type VendorsHubSubTab = 'directory' | 'approvals' | 'ledger_supply' | 'performance' | 'commissions';

export interface VendorsHubPanelProps {
  locale: 'bn' | 'en';
  isSuperAdmin: boolean;
  currentUserRequiresTotp?: boolean;
  initialSubTab?: VendorsHubSubTab;
  focusedVendorId?: string | null;
  initialStatusFilter?: 'all' | 'active' | 'pending_onboarding' | 'suspended';
  vendorsEscrow: Array<{
    profile: VendorProfileRecord;
    balance: VendorEscrowBalance;
  }>;
  ledgerEntries: ImmutableVendorLedgerRecord[];
  payoutRequests: VendorPayoutRequestRecord[];
  manualCourierParcels: ManualCourierParcelRecord[];
  product360: Product360VariantDTO[];
  /** Variant picker rows for the stock intake form; falls back to Product 360. */
  stockIntakeVariants?: StockIntakeVariantDTO[];
  orders: Array<Partial<OrderGridRowDTO>>;
  phase7Overview: Phase7WorkspaceOverviewDTO | null;
  vendorScorecards: VendorScorecardRowDTO[];
  openSupportCount: number;
  pendingKycCount: number;
  onRefreshWorkspace: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'warning') => void;
  onOpenPayoutsForVendor: (
    vendorId: string,
    mode?: 'register' | 'direct_pay' | 'ledger'
  ) => void;
  onOpenOrderDetails: (orderNo: string) => void;
  onOpenProductStudio: () => void;
  onOpenVendorInbox: () => void;
  onClearFocusedVendor?: () => void;
}

export interface VendorControlActionResult {
  vendorId?: string;
  vendorCode?: string;
  oneTimeTempPassword?: string;
  passwordSet?: boolean;
  user?: { username?: string };
}

export function VendorTempCredentialCard({
  locale,
  username,
  tempPassword,
  onDismiss,
}: {
  locale: 'bn' | 'en';
  username: string;
  tempPassword: string;
  onDismiss?: () => void;
}) {
  const bn = locale === 'bn';
  const t = (b: string, e: string) => (bn ? b : e);
  const [copied, setCopied] = React.useState(false);

  const shareMessage = `BongoConsign Vendor Portal (/vendor)\nUsername: ${username}\nTemp Password: ${tempPassword}\nলগইনের পর নতুন পাসওয়ার্ড ও 2FA সেটআপ বাধ্যতামূলক (৩০ মিনিটে মেয়াদ শেষ)।`;

  return (
    <div className="rounded-[var(--radius-md)] border border-warning/60 bg-bg p-3.5 space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge status="warning">
          {t(
            '১-কালীন টেম্পোরারি পাসওয়ার্ড (৩০ মিনিট মেয়াদ — এখনই কপি বা শেয়ার করুন)',
            'One-Time Temporary Password (30m TTL — copy or share now)'
          )}
        </Badge>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="text-[11px] text-muted hover:text-ink underline cursor-pointer"
          >
            {t('বন্ধ করুন', 'Dismiss')}
          </button>
        )}
      </div>
      <div className="rounded-[var(--radius-sm)] border border-border bg-surface p-2.5 font-mono text-ink space-y-1">
        <p>
          Username: <strong>@{username}</strong>
        </p>
        <p className="break-all">
          Temp Password: <strong>{tempPassword}</strong>
        </p>
      </div>
      <p className="text-[11px] text-muted">
        {t(
          'প্রথম লগইনে ভেন্ডরকে ১২+ অক্ষরের নতুন পাসওয়ার্ড এবং Authenticator 2FA সেটআপ করতে হবে।',
          'Vendor will be required to set a new 12+ character password and enroll 2FA on next sign-in.'
        )}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            void navigator.clipboard?.writeText(shareMessage);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          }}
          leftIcon={copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          {copied ? t('কপি হয়েছে', 'Copied') : t('লগইন তথ্য কপি করুন', 'Copy Credentials')}
        </Button>
        <a
          href={`https://wa.me/?text=${encodeURIComponent(shareMessage)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-1.5 border border-border rounded-[var(--radius-sm)] bg-surface text-ink hover:border-ink font-semibold text-xs"
        >
          <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{t('WhatsApp-এ শেয়ার', 'Share on WhatsApp')}</span>
        </a>
      </div>
    </div>
  );
}

export type ProfileTab =
  | 'overview'
  | 'permissions'
  | 'ledger_supply'
  | 'products_stock'
  | 'orders_payouts'
  | 'kyc_onboarding'
  | 'commissions';

// ONE definition of the 15 consignment questions, shared with the API. The old local copy
// here had different keys (q11_no_direct_customer_contact vs q11_no_customer_contact) and
// different wording, so answers typed in this form never satisfied server validation.
const ONBOARDING_15Q = VENDOR_ONBOARDING_15_QUESTIONS;

export const STATUS_META: Record<
  string,
  { bn: string; en: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  active: { bn: 'সক্রিয়', en: 'Active', tone: 'success' },
  pending_onboarding: { bn: 'অনবোর্ডিং অপেক্ষমাণ', en: 'Pending Onboarding', tone: 'warning' },
  suspended: { bn: 'স্থগিত', en: 'Suspended', tone: 'danger' },
  closing_audit: { bn: 'ক্লোজিং অডিট', en: 'Closing Audit', tone: 'warning' },
  closed: { bn: 'বন্ধ', en: 'Closed', tone: 'neutral' },
};

const FIELD_LABELS: Record<string, { bn: string; en: string }> = {
  businessNameBn: { bn: 'ব্যবসার নাম (বাংলা)', en: 'Business Name (Bn)' },
  businessNameEn: { bn: 'ব্যবসার নাম (ইংরেজি)', en: 'Business Name (En)' },
  ownerNameBn: { bn: 'মালিকের নাম', en: 'Owner Name' },
  contactPhone: { bn: 'যোগাযোগ নম্বর', en: 'Contact Phone' },
  payoutMethodBn: { bn: 'পেআউট মাধ্যম', en: 'Payout Method' },
  payoutAccountNo: { bn: 'পেআউট অ্যাকাউন্ট', en: 'Payout Account' },
  answers15: { bn: 'অনবোর্ডিং উত্তর', en: 'Onboarding Answers' },
};

const inputCls =
  'w-full min-h-[44px] px-3 py-2 text-base md:text-xs bg-bg text-ink border border-border rounded-[var(--radius-md)] focus:outline-2 focus:outline-offset-0 focus:outline-ink';

function fmtDate(iso: string | null | undefined, locale: 'bn' | 'en'): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(locale === 'bn' ? 'bn-BD' : 'en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function fmtDateTime(iso: string | null | undefined, locale: 'bn' | 'en'): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(locale === 'bn' ? 'bn-BD' : 'en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function VendorsHubPanel({
  locale,
  isSuperAdmin,
  currentUserRequiresTotp = false,
  initialSubTab,
  focusedVendorId,
  initialStatusFilter,
  vendorsEscrow,
  ledgerEntries,
  payoutRequests,
  manualCourierParcels,
  product360,
  stockIntakeVariants,
  orders,
  phase7Overview,
  vendorScorecards,
  openSupportCount,
  pendingKycCount,
  onRefreshWorkspace,
  onNotify,
  onOpenPayoutsForVendor,
  onOpenOrderDetails,
  onOpenProductStudio,
  onOpenVendorInbox,
  onClearFocusedVendor,
}: VendorsHubPanelProps) {
  const bn = locale === 'bn';
  const t = React.useCallback((b: string, e: string) => (bn ? b : e), [bn]);
  const money = React.useCallback((p: number) => formatPoishaToBdt(p, locale), [locale]);

  const [subTab, setSubTab] = React.useState<VendorsHubSubTab>(initialSubTab ?? 'directory');
  const [statusFilter, setStatusFilter] = React.useState<
    'all' | 'active' | 'pending_onboarding' | 'suspended'
  >(initialStatusFilter ?? 'all');
  const [search, setSearch] = React.useState('');

  // Control API snapshot (/api/admin/vendors)
  const [controlSnapshot, setControlSnapshot] = React.useState<AdminVendorControlSnapshot | null>(
    null
  );
  const [controlLoading, setControlLoading] = React.useState(true);
  const [controlError, setControlError] = React.useState('');
  const [busyAction, setBusyAction] = React.useState<string | null>(null);

  // Selected vendor for 360° Profile Drawer
  const [drawerVendorId, setDrawerVendorId] = React.useState<string | null>(
    focusedVendorId ?? null
  );
  const [profileTab, setProfileTab] = React.useState<ProfileTab>('overview');

  // New Vendor Onboarding Sheet & generated temp credential banner
  const [showNewVendorSheet, setShowNewVendorSheet] = React.useState(false);
  const [createdVendorTempCred, setCreatedVendorTempCred] = React.useState<{
    username: string;
    tempPassword: string;
  } | null>(null);

  // Approvals sub-filter & Stock Intake drawer/collapse
  const [approvalFilter, setApprovalFilter] = React.useState<
    'all' | 'lots' | 'proposals' | 'profile_kyc'
  >('all');
  const [showIntakeForm, setShowIntakeForm] = React.useState(false);
  const [qcRejectByLot, setQcRejectByLot] = React.useState<Record<string, string>>({});

  // Sync external deep-link props
  React.useEffect(() => {
    if (initialSubTab) setSubTab(initialSubTab);
  }, [initialSubTab]);

  React.useEffect(() => {
    if (initialStatusFilter) setStatusFilter(initialStatusFilter);
  }, [initialStatusFilter]);

  React.useEffect(() => {
    if (focusedVendorId) {
      setDrawerVendorId(focusedVendorId);
      setProfileTab('overview');
    }
  }, [focusedVendorId]);

  const loadControlSnapshot = React.useCallback(async () => {
    if (!isSuperAdmin) {
      setControlLoading(false);
      return;
    }
    try {
      const res = await fetch('/api/admin/vendors', { cache: 'no-store' });
      const data = (await res.json()) as AdminVendorControlSnapshot;
      if (!res.ok || !data.success) {
        setControlError(
          data.errorBn || t('ভেন্ডর কন্ট্রোল ডেটা লোড হয়নি।', 'Could not load vendor controls.')
        );
        return;
      }
      setControlSnapshot(data);
      setControlError('');
    } catch {
      setControlError(t('নেটওয়ার্ক ত্রুটি হয়েছে।', 'Network error while loading vendors.'));
    } finally {
      setControlLoading(false);
    }
  }, [isSuperAdmin, t]);

  React.useEffect(() => {
    void loadControlSnapshot();
  }, [loadControlSnapshot]);

  const refreshAll = React.useCallback(async () => {
    setBusyAction('refresh');
    try {
      await Promise.all([onRefreshWorkspace(), loadControlSnapshot()]);
    } finally {
      setBusyAction(null);
    }
  }, [loadControlSnapshot, onRefreshWorkspace]);

  const postVendorControl = React.useCallback(
    async (
      actionKey: string,
      body: Record<string, unknown>,
      successMsg: { bn: string; en: string }
    ): Promise<false | VendorControlActionResult> => {
      setBusyAction(actionKey);
      try {
        const res = await fetch('/api/admin/vendors', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const data = (await res.json()) as {
          success?: boolean;
          errorBn?: string;
          errorEn?: string;
          vendorId?: string;
          vendorCode?: string;
          oneTimeTempPassword?: string;
          passwordSet?: boolean;
          user?: { username?: string };
        };
        if (!res.ok || !data.success) {
          onNotify(
            (bn ? data.errorBn : data.errorEn || data.errorBn) ||
              t('কাজটি সম্পন্ন করা যায়নি।', 'Action failed.'),
            'error'
          );
          return false;
        }
        onNotify(bn ? successMsg.bn : successMsg.en, 'success');
        await Promise.all([loadControlSnapshot(), onRefreshWorkspace()]);
        return {
          vendorId: typeof data.vendorId === 'string' ? data.vendorId : undefined,
          vendorCode: typeof data.vendorCode === 'string' ? data.vendorCode : undefined,
          oneTimeTempPassword:
            typeof data.oneTimeTempPassword === 'string' ? data.oneTimeTempPassword : undefined,
          passwordSet: Boolean(data.passwordSet),
          user: data.user,
        };
      } catch {
        onNotify(t('নেটওয়ার্ক সমস্যা হয়েছে।', 'Network error.'), 'error');
        return false;
      } finally {
        setBusyAction(null);
      }
    },
    [bn, loadControlSnapshot, onNotify, onRefreshWorkspace, t]
  );

  const postWorkspace = React.useCallback(
    async (
      actionKey: string,
      body: Record<string, unknown>,
      successMsg: string
    ): Promise<Record<string, unknown> | null> => {
      setBusyAction(actionKey);
      try {
        const res = await fetch('/api/admin/workspace', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const data = (await res.json()) as Record<string, unknown> & {
          success?: boolean;
          errorBn?: string;
        };
        if (!res.ok || data.success === false) {
          onNotify(
            String(data.errorBn ?? t('কাজটি সম্পন্ন করা যায়নি।', 'Action failed.')),
            'error'
          );
          return null;
        }
        onNotify(successMsg, 'success');
        await Promise.all([onRefreshWorkspace(), loadControlSnapshot()]);
        return data;
      } catch {
        onNotify(t('নেটওয়ার্ক সমস্যা হয়েছে।', 'Network error.'), 'error');
        return null;
      } finally {
        setBusyAction(null);
      }
    },
    [loadControlSnapshot, onNotify, onRefreshWorkspace, t]
  );

  // Merge escrow & control rows into one clean directory model
  const lots: ConsignmentDispatchLotRecord[] = phase7Overview?.consignmentLots ?? [];
  const intakeVariantOptions = resolveStockIntakeOptions(stockIntakeVariants, product360);
  const proposals: VendorPriceProposalRecord[] = phase7Overview?.priceProposals ?? [];
  const supplierOffers: SupplierProductOfferRecord[] =
    phase7Overview?.supplierProductOffers ?? [];
  const fulfillmentGroups: VendorFulfillmentGroupRecord[] =
    phase7Overview?.fulfillmentGroups ?? [];
  const vendorRequests: AdminVendorRequestDTO[] = controlSnapshot?.requests ?? [];

  const pendingLots = lots.filter((l) => l.status === 'pending_qc');
  const pendingProposals = proposals.filter((p) => p.status === 'pending_review');
  const pendingProfileRequests = vendorRequests.filter((r) => r.status === 'pending_review');
  const totalApprovalsPending =
    pendingLots.length +
    pendingProposals.length +
    pendingProfileRequests.length +
    pendingKycCount;

  const unifiedVendors = React.useMemo(() => {
    const controlById = new Map(
      (controlSnapshot?.vendors ?? []).map((row) => [row.vendorId, row])
    );
    const scorecardById = new Map(vendorScorecards.map((s) => [s.vendorId, s]));

    return vendorsEscrow.map(({ profile, balance }) => {
      const ctrl = controlById.get(profile.vendorId) ?? null;
      const score = scorecardById.get(profile.vendorId) ?? null;
      const vendorProducts = product360.filter((p) => p.vendorId === profile.vendorId);
      const vendorPayouts = payoutRequests.filter((p) => p.vendorId === profile.vendorId);
      const paidPoisha = vendorPayouts
        .filter((p) => p.status === 'paid')
        .reduce((sum, p) => sum + p.requestedAmountPoisha, 0);
      const pendingPayoutCount = vendorPayouts.filter(
        (p) => p.status === 'requested' || p.status === 'approved'
      ).length;
      const totalOwedPoisha = Math.max(
        0,
        balance.pendingPoisha + balance.lockedPoisha + balance.withdrawablePoisha
      );
      const totalEarnedPoisha = paidPoisha + totalOwedPoisha;
      const totalUnits = vendorProducts.reduce((sum, p) => sum + p.stockAvailable, 0);

      return {
        profile,
        balance,
        control: ctrl,
        scorecard: score,
        productsCount: vendorProducts.length,
        totalUnits,
        paidPoisha,
        totalOwedPoisha,
        totalEarnedPoisha,
        pendingPayoutCount,
        pendingRequests: ctrl?.pendingRequests ?? 0,
      };
    });
  }, [controlSnapshot, payoutRequests, product360, vendorScorecards, vendorsEscrow]);

  // Stock still missing per vendor, so the directory itself shows who owes goods (not only taka).
  const supplyByVendor = React.useMemo(() => {
    const grouped = new Map<string, typeof lots>();
    for (const lot of lots) {
      const list = grouped.get(lot.vendorId) ?? [];
      list.push(lot);
      grouped.set(lot.vendorId, list);
    }
    const summary = new Map<string, SupplySummary>();
    for (const [vendorId, vendorLots] of grouped) summary.set(vendorId, summarizeSupply(vendorLots));
    return summary;
  }, [lots]);

  const filteredVendors = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return unifiedVendors.filter((row) => {
      if (statusFilter === 'active' && row.profile.status !== 'active') return false;
      if (statusFilter === 'pending_onboarding' && row.profile.status !== 'pending_onboarding') {
        return false;
      }
      if (
        statusFilter === 'suspended' &&
        row.profile.status !== 'suspended' &&
        row.profile.status !== 'closing_audit' &&
        row.profile.status !== 'closed'
      ) {
        return false;
      }
      if (!q) return true;
      return [
        row.profile.vendorCode,
        row.profile.businessNameBn,
        row.profile.businessNameEn,
        row.profile.ownerNameBn,
        row.profile.contactPhone,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [search, statusFilter, unifiedVendors]);

  const totalOwedAllPoisha = unifiedVendors.reduce((sum, v) => sum + v.totalOwedPoisha, 0);
  const activeCount = unifiedVendors.filter((v) => v.profile.status === 'active').length;

  const selectedVendor = React.useMemo(
    () => unifiedVendors.find((v) => v.profile.vendorId === drawerVendorId) ?? null,
    [drawerVendorId, unifiedVendors]
  );

  return (
    <section className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
        <div className="min-w-0">
          <h2 className="text-lg font-bold tracking-tight text-ink flex items-center gap-2">
            <span>{t('ভেন্ডর ও পার্টনার', 'Vendors & Partners')}</span>
            <FunctionInfoBadge
              locale={locale}
              titleBn="ভেন্ডর ও পার্টনার ৩৬০° কন্ট্রোল হাব"
              titleEn="Vendors & Partners 360° Control Hub"
              descriptionBn="সব ভেন্ডরের তালিকা, ১৫-প্রশ্নের কনসাইনমেন্ট অনবোর্ডিং, পোর্টাল অনুমতি (On/Off), স্টক চালান QC অনুমোদন, মূল্য প্রস্তাব, কমিশন হিস্টোরি এবং SLA স্কোরকার্ড এক জায়গা থেকে পরিচালনা করার কেন্দ্র।"
              descriptionEn="Central hub for vendor directory, 15-question consignment onboarding, portal permissions (On/Off), stock lot QC approvals, price proposals, commission history, and SLA scorecards."
              whereItWorksBn="১. ডিরেক্টরি ও ৩৬০° প্রোফাইল: যেকোনো ভেন্ডরের ওপর ক্লিক করলে তার সম্পূর্ণ প্রোফাইল, লগইন অ্যাকাউন্ট ও পোর্টাল পারমিশন ড্রয়ার খুলে যায়। ২. অনুমোদন ও স্টক কিউ: ভেন্ডরের পাঠানো মালের চালান (QC) ও দামের প্রস্তাব অনুমোদন করা হয়। ৩. হিসাব ও সরবরাহ: কার কাছে কত পিস মাল বাকি ও কত টাকা পাওনা তা এক নজরে দেখায়।"
              whereItWorksEn="1. Directory & 360° Profiles: click any vendor to open their full profile, login accounts, and portal permissions. 2. Approvals & Stock Queue: approve consignment lots (QC) and price proposals. 3. Money & Supply: tracks missing units and payable balances."
              onOffBehaviorBn="• ভেন্ডর প্রোফাইলের স্ট্যাটাস 'সক্রিয় (Active)' থেকে 'স্থগিত (Suspended)' করলে ওই ভেন্ডরের সব কার্যক্রম তাৎক্ষণিক ব্লক হয়ে যাবে। • 'পোর্টাল অনুমতি' ট্যাবে গিয়ে প্রতিটি ফিচার আলাদাভাবে চালু (On) বা বন্ধ (Off) করা যায়।"
              onOffBehaviorEn="• Switching vendor status from 'Active' to 'Suspended' immediately blocks all vendor operations. • Inside 'Permissions', each portal capability can be toggled On or Off individually."
              impactBn="ভেন্ডর পোর্টাল (/vendor), প্রোডাক্ট স্টক, এসক্রো লেজার এবং অর্ডার ফুলফিলমেন্টে সরাসরি প্রভাব ফেলে।"
              impactEn="Directly governs the Vendor Portal (/vendor), product inventory, escrow ledger, and order fulfillment."
            />
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            {t(
              'ভেন্ডর প্রোফাইল, পোর্টাল অনুমতি, পণ্যের চালান ইতিহাস, মূল্য প্রস্তাব এবং KYC অনুমোদন এক জায়গায়।',
              'Manage vendor profiles, portal permissions, consignment stock intake, price proposals, and KYC in one place.'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refreshAll()}
            leftIcon={
              <RefreshCw
                className={cn('h-3.5 w-3.5', busyAction === 'refresh' && 'animate-spin')}
                aria-hidden="true"
              />
            }
          >
            {t('রিফ্রেশ', 'Refresh')}
          </Button>
          {isSuperAdmin && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => setShowNewVendorSheet(true)}
              leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              {t('নতুন ভেন্ডর', 'New Vendor')}
            </Button>
          )}
        </div>
      </div>

      {createdVendorTempCred && (
        <VendorTempCredentialCard
          locale={locale}
          username={createdVendorTempCred.username}
          tempPassword={createdVendorTempCred.tempPassword}
          onDismiss={() => setCreatedVendorTempCred(null)}
        />
      )}

      {/* 4-Metric KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-[var(--radius-md)] border border-border bg-bg p-3.5">
          <p className="text-xs text-muted">{t('সক্রিয় ভেন্ডর', 'Active Vendors')}</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-ink">
            {formatLocaleNumber(activeCount, locale)}
            <span className="ml-1 text-xs font-normal text-muted">
              / {formatLocaleNumber(unifiedVendors.length, locale)}
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => setSubTab('approvals')}
          className="rounded-[var(--radius-md)] border border-border bg-bg p-3.5 text-left transition-colors hover:border-ink cursor-pointer"
        >
          <p className="text-xs text-muted">{t('অপেক্ষমাণ অনুমোদন', 'Pending Approvals')}</p>
          <p
            className={cn(
              'mt-1 font-mono text-xl font-bold tabular-nums',
              totalApprovalsPending > 0 ? 'text-warning' : 'text-ink'
            )}
          >
            {formatLocaleNumber(totalApprovalsPending, locale)}
          </p>
          <p className="mt-0.5 text-[11px] text-muted truncate">
            {t(
              `${pendingLots.length} চালান · ${pendingProposals.length} দাম · ${pendingProfileRequests.length + pendingKycCount} KYC/প্রোফাইল`,
              `${pendingLots.length} lots · ${pendingProposals.length} prices · ${pendingProfileRequests.length + pendingKycCount} KYC/profile`
            )}
          </p>
        </button>

        <div className="rounded-[var(--radius-md)] border border-border bg-bg p-3.5">
          <p className="text-xs text-muted">{t('মোট ভেন্ডর পাওনা', 'Total Vendor Owed')}</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-ink">
            {money(totalOwedAllPoisha)}
          </p>
          <p className="mt-0.5 text-[11px] text-muted">
            {t('পেন্ডিং + লকড + উত্তোলনযোগ্য', 'Pending + locked + withdrawable')}
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenVendorInbox}
          className="rounded-[var(--radius-md)] border border-border bg-bg p-3.5 text-left transition-colors hover:border-ink cursor-pointer"
        >
          <div className="flex items-center justify-between gap-1">
            <p className="text-xs text-muted">{t('খোলা সাপোর্ট টিকিট', 'Open Support Tickets')}</p>
            <ArrowUpRight className="h-3.5 w-3.5 text-muted shrink-0" aria-hidden="true" />
          </div>
          <p
            className={cn(
              'mt-1 font-mono text-xl font-bold tabular-nums',
              openSupportCount > 0 ? 'text-warning' : 'text-ink'
            )}
          >
            {formatLocaleNumber(openSupportCount, locale)}
          </p>
          <p className="mt-0.5 text-[11px] text-muted">
            {t('মেসেজিং → ভেন্ডর ইনবক্স', 'Messaging → Vendor Inbox')}
          </p>
        </button>
      </div>

      {/* Segmented Sub-Tab Navigation */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border pb-3">
        {(
          [
            {
              key: 'directory' as const,
              label: t('ডিরেক্টরি ও ৩৬০° প্রোফাইল', 'Directory & 360° Profiles'),
              icon: <Building2 className="h-4 w-4 shrink-0" aria-hidden="true" />,
              count: unifiedVendors.length,
            },
            {
              key: 'approvals' as const,
              label: t('অনুমোদন ও স্টক কিউ', 'Approvals & Stock Queue'),
              icon: <ClipboardCheck className="h-4 w-4 shrink-0" aria-hidden="true" />,
              count: totalApprovalsPending,
              highlight: totalApprovalsPending > 0,
            },
            {
              key: 'ledger_supply' as const,
              label: t('হিসাব ও সরবরাহ', 'Money & Supply'),
              icon: <Coins className="h-4 w-4 shrink-0" aria-hidden="true" />,
              count: pendingLots.length,
              highlight: pendingLots.length > 0,
            },
            {
              key: 'commissions' as const,
              label: t('কমিশন হিস্টোরি', 'Commission History'),
              icon: <ReceiptText className="h-4 w-4 shrink-0" aria-hidden="true" />,
            },
            {
              key: 'performance' as const,
              label: t('SLA স্কোরকার্ড ও সাপ্লাই', 'SLA & Multi-Supplier'),
              icon: <Award className="h-4 w-4 shrink-0" aria-hidden="true" />,
            },
          ] as Array<{
            key: VendorsHubSubTab;
            label: string;
            icon: React.ReactNode;
            count?: number;
            highlight?: boolean;
          }>
        ).map((tab) => {
          const active = subTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setSubTab(tab.key)}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'inline-flex min-h-[42px] items-center gap-2 rounded-[var(--radius-md)] border px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                active
                  ? 'border-ink bg-ink text-bg'
                  : 'border-border bg-bg text-ink hover:bg-surface'
              )}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span
                  className={cn(
                    'font-mono text-[11px] tabular-nums',
                    active
                      ? 'text-bg/80'
                      : tab.highlight
                        ? 'font-bold text-warning'
                        : 'text-muted'
                  )}
                >
                  ({tab.count})
                </span>
              )}
            </button>
          );
        })}
      </div>

      {controlError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-danger/50 bg-danger/5 px-3.5 py-2.5 text-xs text-danger"
        >
          <span>{controlError}</span>
          <Button variant="outline" size="sm" onClick={() => void loadControlSnapshot()}>
            {t('আবার চেষ্টা করুন', 'Retry')}
          </Button>
        </div>
      )}

      {/* ====================================================================
          SUB-TAB 1: DIRECTORY & 360° PROFILES
         ==================================================================== */}
      {subTab === 'directory' && (
        <div className="space-y-4">
          {/* Search + Status Filter Bar */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t(
                  'ভেন্ডরের নাম, কোড, মালিক বা ফোন দিয়ে খুঁজুন...',
                  'Search by business name, code, owner, or phone...'
                )}
                className={cn(inputCls, 'pl-9')}
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-[var(--radius-md)] border border-border bg-surface p-1">
              {(
                [
                  ['all', t('সব', 'All')],
                  ['active', t('সক্রিয়', 'Active')],
                  ['pending_onboarding', t('অপেক্ষমাণ', 'Pending')],
                  ['suspended', t('স্থগিত / অডিট', 'Suspended / Audit')],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatusFilter(key)}
                  className={cn(
                    'min-h-[34px] rounded-[var(--radius-sm)] px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                    statusFilter === key
                      ? 'bg-bg text-ink font-semibold shadow-xs'
                      : 'text-muted hover:text-ink'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Clean Vendor Directory Table */}
          {controlLoading && unifiedVendors.length === 0 ? (
            <div className="space-y-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : filteredVendors.length === 0 ? (
            <EmptyState
              icon={<Building2 className="h-6 w-6" aria-hidden="true" />}
              title={t('কোনো ভেন্ডর পাওয়া যায়নি', 'No matching vendors')}
              description={t(
                'সার্চ বা স্ট্যাটাস ফিল্টার পরিবর্তন করুন অথবা নতুন ভেন্ডর যুক্ত করুন।',
                'Adjust your search or status filter, or onboard a new vendor.'
              )}
              actionLabel={
                isSuperAdmin ? t('নতুন ভেন্ডর যুক্ত করুন', 'Add New Vendor') : undefined
              }
              onAction={isSuperAdmin ? () => setShowNewVendorSheet(true) : undefined}
            />
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-label={t('ভেন্ডর ডিরেক্টরি টেবিল', 'Vendors directory table')}
              className="overflow-x-auto rounded-[var(--radius-md)] border border-border bg-bg"
            >
              <table className="w-full min-w-[900px] border-collapse text-left text-xs">
                <caption className="sr-only">{t('ভেন্ডর তালিকা', 'Vendor directory')}</caption>
                <thead>
                  <tr className="border-b border-border bg-surface/70 text-[11px] font-semibold text-muted">
                    <th scope="col" className="py-2.5 px-3.5">{t('ভেন্ডর', 'Vendor')}</th>
                    <th scope="col" className="py-2.5 px-3">{t('স্ট্যাটাস', 'Status')}</th>
                    <th scope="col" className="py-2.5 px-3 text-right">{t('পণ্য (স্টক)', 'Products (Stock)')}</th>
                    <th scope="col" className="py-2.5 px-3 text-right">{t('মোট অর্জিত', 'Total Earned')}</th>
                    <th scope="col" className="py-2.5 px-3 text-right">{t('পরিশোধিত', 'Paid')}</th>
                    <th scope="col" className="py-2.5 px-3 text-right">{t('মাল বাকি', 'Stock pending')}</th>
                    <th scope="col" className="py-2.5 px-3 text-right">{t('পাওনা / উত্তোলনযোগ্য', 'Owed / Withdrawable')}</th>
                    <th scope="col" className="py-2.5 px-3 text-right">SLA</th>
                    <th scope="col" className="py-2.5 px-3.5 text-right">{t('অ্যাকশন', 'Action')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredVendors.map((row) => {
                    const meta = STATUS_META[row.profile.status] ?? {
                      bn: row.profile.status,
                      en: row.profile.status,
                      tone: 'neutral' as const,
                    };
                    return (
                      <tr
                        key={row.profile.vendorId}
                        onClick={() => {
                          setDrawerVendorId(row.profile.vendorId);
                          setProfileTab('overview');
                        }}
                        className="group cursor-pointer transition-colors hover:bg-surface/60"
                      >
                        <td className="py-3 px-3.5">
                          <p className="font-semibold text-ink">
                            {localizedField(row.profile, 'businessNameBn', locale)}
                          </p>
                          <p className="mt-0.5 text-[11px] text-muted">
                            <span className="font-mono">{row.profile.vendorCode}</span>
                            <span aria-hidden="true"> · </span>
                            <span>{row.profile.ownerNameBn}</span>
                            <span aria-hidden="true"> · </span>
                            <span className="font-mono">{row.profile.contactPhone}</span>
                          </p>
                        </td>

                        <td className="py-3 px-3 whitespace-nowrap">
                          <Badge status={meta.tone}>{t(meta.bn, meta.en)}</Badge>
                          {(row.pendingRequests > 0 || row.pendingPayoutCount > 0) && (
                            <p className="mt-1 text-[11px] text-warning font-medium">
                              {row.pendingPayoutCount > 0 &&
                                t(`${row.pendingPayoutCount} পেআউট`, `${row.pendingPayoutCount} payout`)}
                              {row.pendingPayoutCount > 0 && row.pendingRequests > 0 && ' · '}
                              {row.pendingRequests > 0 &&
                                t(`${row.pendingRequests} অনুরোধ`, `${row.pendingRequests} req`)}
                            </p>
                          )}
                        </td>

                        <td className="py-3 px-3 text-right font-mono tabular-nums text-ink whitespace-nowrap">
                          {formatLocaleNumber(row.productsCount, locale)}
                          <span className="text-muted"> ({row.totalUnits})</span>
                        </td>

                        <td className="py-3 px-3 text-right font-mono tabular-nums text-ink whitespace-nowrap">
                          {money(row.totalEarnedPoisha)}
                        </td>

                        <td className="py-3 px-3 text-right font-mono tabular-nums text-success whitespace-nowrap">
                          {money(row.paidPoisha)}
                        </td>

                        <td className="py-3 px-3 text-right whitespace-nowrap">
                          {(() => {
                            const supply = supplyByVendor.get(row.profile.vendorId);
                            if (!supply || supply.lotCount === 0) {
                              return <span className="text-muted">—</span>;
                            }
                            if (supply.unresolvedQty === 0) {
                              return (
                                <span className="inline-flex items-center gap-1 text-[11px] text-success">
                                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  {t('সব পেয়েছি', 'all received')}
                                </span>
                              );
                            }
                            return (
                              <span className="inline-flex flex-col items-end">
                                <span className="font-mono font-semibold tabular-nums text-danger">
                                  {formatLocaleNumber(supply.unresolvedQty, locale)} {t('পিস', 'pcs')}
                                </span>
                                <span className="text-[10px] text-muted">
                                  {money(supply.pendingValuePoisha)}
                                  {supply.oldestPendingDays > 0
                                    ? ` · ${formatLocaleNumber(supply.oldestPendingDays, locale)} ${t('দিন', 'd')}`
                                    : ''}
                                </span>
                              </span>
                            );
                          })()}
                        </td>

                        <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <span className="font-semibold text-ink">{money(row.totalOwedPoisha)}</span>
                          <span className="block text-[11px] text-muted">
                            {t('উত্তোলন:', 'Avail:')} {money(row.balance.withdrawablePoisha)}
                          </span>
                        </td>

                        <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {row.scorecard ? (
                            <span
                              className={cn(
                                'font-semibold',
                                row.scorecard.slaGrade === 'A+' || row.scorecard.slaGrade === 'A'
                                  ? 'text-success'
                                  : row.scorecard.slaGrade === 'B'
                                    ? 'text-warning'
                                    : 'text-danger'
                              )}
                            >
                              {row.scorecard.slaGrade}
                            </span>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>

                        <td className="py-3 px-3.5 text-right whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-ink group-hover:underline">
                            {t('প্রোফাইল', 'Profile')}
                            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ====================================================================
          SUB-TAB 2: APPROVALS & STOCK QUEUE
         ==================================================================== */}
      {subTab === 'approvals' && (
        <div className="space-y-5">
          {/* Top toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1 rounded-[var(--radius-md)] border border-border bg-surface p-1">
              {(
                [
                  ['all', t(`সব (${totalApprovalsPending})`, `All (${totalApprovalsPending})`)],
                  ['lots', t(`স্টক চালান (${pendingLots.length})`, `Stock Lots (${pendingLots.length})`)],
                  [
                    'proposals',
                    t(`দাম প্রস্তাব (${pendingProposals.length})`, `Price Proposals (${pendingProposals.length})`),
                  ],
                  [
                    'profile_kyc',
                    t(
                      `প্রোফাইল ও KYC (${pendingProfileRequests.length + pendingKycCount})`,
                      `Profile & KYC (${pendingProfileRequests.length + pendingKycCount})`
                    ),
                  ],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setApprovalFilter(key)}
                  className={cn(
                    'min-h-[34px] rounded-[var(--radius-sm)] px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                    approvalFilter === key
                      ? 'bg-bg text-ink font-semibold shadow-xs'
                      : 'text-muted hover:text-ink'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {openSupportCount > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={onOpenVendorInbox}
                  leftIcon={<MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  {t(`ভেন্ডর ইনবক্স (${openSupportCount})`, `Vendor Inbox (${openSupportCount})`)}
                </Button>
              )}
              <Button
                variant={showIntakeForm ? 'secondary' : 'primary'}
                size="sm"
                onClick={() => setShowIntakeForm((v) => !v)}
                leftIcon={<PackagePlus className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                {showIntakeForm
                  ? t('ফর্ম বন্ধ করুন', 'Close Intake Form')
                  : t('নতুন স্টক রিসিভ এন্ট্রি', 'Record Stock Received')}
              </Button>
            </div>
          </div>

          {/* Collapsible Admin Stock Receiving Intake Form */}
          {showIntakeForm && (
            <AdminStockIntakeForm
              locale={locale}
              isSuperAdmin={isSuperAdmin}
              productVariants={intakeVariantOptions}
              busy={busyAction === 'stock-intake'}
              onSubmit={async (payload) => {
                const res = await postWorkspace(
                  'stock-intake',
                  { operation: 'record_admin_consignment_intake', ...payload },
                  t('কনসাইনমেন্ট স্টক সফলভাবে গ্রহণ ও স্টকে যোগ হয়েছে।', 'Stock received and added to inventory.')
                );
                if (res) setShowIntakeForm(false);
              }}
            />
          )}

          {/* 1. Consignment Stock Lots & QC Queue */}
          {(approvalFilter === 'all' || approvalFilter === 'lots') && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-ink">
                  {t('কনসাইনমেন্ট স্টক চালান ও QC কিউ', 'Consignment Stock Lots & QC Queue')}
                </h3>
                <span className="font-mono text-xs text-muted tabular-nums">
                  {pendingLots.length} {t('অপেক্ষমাণ', 'pending')} · {lots.length} {t('মোট', 'total')}
                </span>
              </div>

              {lots.length === 0 ? (
                <EmptyState
                  title={t('কোনো কনসাইনমেন্ট চালান নেই', 'No consignment lots yet')}
                  description={t(
                    'ভেন্ডর চালান পাঠালে বা অ্যাডমিন স্টক রিসিভ এন্ট্রি দিলে এখানে দেখা যাবে।',
                    'Incoming vendor stock dispatches and admin receipts appear here.'
                  )}
                />
              ) : (
                <div className="divide-y divide-border rounded-[var(--radius-md)] border border-border bg-bg">
                  {lots.map((lot) => {
                    const isPending = lot.status === 'pending_qc';
                    return (
                      <div key={lot.lotId} className="p-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-ink">
                              {localizedField(lot, 'productNameBn', locale)}{' '}
                              <span className="font-normal text-muted">
                                ({localizedField(lot, 'variantTitleBn', locale)})
                              </span>
                            </p>
                            <p className="mt-0.5 text-[11px] text-muted">
                              <span className="font-mono">{lot.lotCode}</span>
                              {' · '}
                              <button
                                type="button"
                                onClick={() => {
                                  setDrawerVendorId(lot.vendorId);
                                  setProfileTab('products_stock');
                                }}
                                className="font-medium text-ink underline-offset-2 hover:underline cursor-pointer"
                              >
                                {localizedField(lot, 'vendorNameBn', locale)}
                              </button>
                              {' · '}
                              <span className="font-mono">{lot.publicSku}</span>
                              {' · '}
                              {t('চালান:', 'Challan:')} <span className="font-mono">{lot.challanRef}</span>
                            </p>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <Badge
                              status={
                                lot.status === 'approved_stocked'
                                  ? 'success'
                                  : lot.status === 'rejected'
                                    ? 'danger'
                                    : 'warning'
                              }
                            >
                              {lot.status === 'approved_stocked'
                                ? t('গৃহীত', 'Approved')
                                : lot.status === 'rejected'
                                  ? t('বাতিল', 'Rejected')
                                  : t('QC অপেক্ষমাণ', 'Pending QC')}
                            </Badge>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted font-mono tabular-nums">
                          <span>
                            {t('পাঠানো:', 'Sent:')} <strong className="text-ink">{lot.dispatchedQty}</strong>
                          </span>
                          {lot.qcAcceptedQty !== null && (
                            <span>
                              {t('গৃহীত:', 'Accepted:')}{' '}
                              <strong className="text-success">{lot.qcAcceptedQty}</strong>
                            </span>
                          )}
                          {lot.qcRejectedQty !== null && lot.qcRejectedQty > 0 && (
                            <span>
                              {t('বাতিল:', 'Rejected:')}{' '}
                              <strong className="text-danger">{lot.qcRejectedQty}</strong>
                            </span>
                          )}
                          {lot.unitSupplierCostPoisha ? (
                            <span>
                              {t('ইউনিট দাম:', 'Unit Cost:')} {money(lot.unitSupplierCostPoisha)}
                            </span>
                          ) : null}
                          <span>
                            {t('তারিখ:', 'Date:')} {fmtDate(lot.dispatchedAt ?? lot.createdAt, locale)}
                          </span>
                          {isSafeProofHref(lot.qcProofUrl) && (
                            <a
                              href={lot.qcProofUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-sans text-ink underline"
                            >
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                              {t('প্রমাণ', 'Proof')}
                            </a>
                          )}
                        </div>

                        {lot.noteBn && <p className="text-[11px] text-muted">{lot.noteBn}</p>}

                        {isPending && isSuperAdmin && (
                          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2.5">
                            <label className="flex items-center gap-1.5 text-[11px] text-muted">
                              <span>{t('ত্রুটিপূর্ণ/বাতিল (পিস):', 'Rejected qty:')}</span>
                              <input
                                type="number"
                                min={0}
                                max={lot.dispatchedQty}
                                value={qcRejectByLot[lot.lotId] ?? '0'}
                                onChange={(e) =>
                                  setQcRejectByLot((prev) => ({
                                    ...prev,
                                    [lot.lotId]: e.target.value,
                                  }))
                                }
                                className="h-9 w-20 rounded-[var(--radius-sm)] border border-border bg-bg px-2 font-mono text-xs text-ink"
                              />
                            </label>
                            <Button
                              variant="primary"
                              size="sm"
                              isLoading={busyAction === `lot-${lot.lotId}-approve`}
                              onClick={() =>
                                void postWorkspace(
                                  `lot-${lot.lotId}-approve`,
                                  {
                                    operation: 'review_consignment_lot',
                                    lotId: lot.lotId,
                                    decision: 'approve',
                                    qcRejectedQty: Number(qcRejectByLot[lot.lotId] ?? '0') || 0,
                                  },
                                  t('চালান QC অনুমোদিত ও স্টকে যুক্ত হয়েছে।', 'Lot approved and added to stock.')
                                )
                              }
                              leftIcon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                            >
                              {t('QC অনুমোদন', 'Approve QC')}
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              isLoading={busyAction === `lot-${lot.lotId}-reject`}
                              onClick={() =>
                                void postWorkspace(
                                  `lot-${lot.lotId}-reject`,
                                  {
                                    operation: 'review_consignment_lot',
                                    lotId: lot.lotId,
                                    decision: 'reject',
                                    qcRejectedQty: lot.dispatchedQty,
                                  },
                                  t('চালান বাতিল করা হয়েছে।', 'Lot rejected.')
                                )
                              }
                              leftIcon={<XCircle className="h-3.5 w-3.5" aria-hidden="true" />}
                            >
                              {t('বাতিল', 'Reject')}
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 2. Vendor Price Change Proposals */}
          {(approvalFilter === 'all' || approvalFilter === 'proposals') && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-ink">
                  {t('ভেন্ডর মূল্য পরিবর্তন প্রস্তাব', 'Vendor Price Change Proposals')}
                </h3>
                <span className="font-mono text-xs text-muted tabular-nums">
                  {pendingProposals.length} {t('অপেক্ষমাণ', 'pending')} · {proposals.length}{' '}
                  {t('মোট', 'total')}
                </span>
              </div>

              {proposals.length === 0 ? (
                <EmptyState
                  title={t('কোনো মূল্য প্রস্তাব নেই', 'No price proposals')}
                  description={t(
                    'ভেন্ডর কোনো পণ্যের দাম পরিবর্তনের প্রস্তাব দিলে এখানে রিভিউ করতে পারবেন।',
                    'Supplier price change proposals appear here for review.'
                  )}
                />
              ) : (
                <div className="divide-y divide-border rounded-[var(--radius-md)] border border-border bg-bg">
                  {proposals.map((prop) => {
                    const pending = prop.status === 'pending_review';
                    return (
                      <div key={prop.proposalId} className="p-3.5 space-y-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-semibold text-ink">
                              {localizedField(prop, 'productNameBn', locale)}{' '}
                              <span className="font-mono text-[11px] font-normal text-muted">
                                · {prop.publicSku}
                              </span>
                            </p>
                            <p className="mt-0.5 text-[11px] text-muted">
                              <button
                                type="button"
                                onClick={() => {
                                  setDrawerVendorId(prop.vendorId);
                                  setProfileTab('products_stock');
                                }}
                                className="font-medium text-ink hover:underline cursor-pointer"
                              >
                                {localizedField(prop, 'vendorNameBn', locale)}
                              </button>
                              {' · '}
                              {fmtDate(prop.createdAt, locale)}
                            </p>
                          </div>
                          <Badge
                            status={
                              prop.status === 'approved'
                                ? 'success'
                                : prop.status === 'rejected'
                                  ? 'danger'
                                  : 'warning'
                            }
                          >
                            {prop.status === 'approved'
                              ? t('অনুমোদিত', 'Approved')
                              : prop.status === 'rejected'
                                ? t('বাতিল', 'Rejected')
                                : t('রিভিউ বাকি', 'Pending Review')}
                          </Badge>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] tabular-nums">
                          <span className="text-muted">
                            {t('সাপ্লায়ার কস্ট:', 'Supplier Cost:')}{' '}
                            {money(prop.currentSupplierCostPoisha)} →{' '}
                            <strong className="text-ink">{money(prop.proposedSupplierCostPoisha)}</strong>
                          </span>
                          <span className="text-muted">
                            {t('বিক্রয় মূল্য:', 'Sale Price:')}{' '}
                            {money(prop.currentSalePricePoisha)} →{' '}
                            <strong className="text-ink">{money(prop.proposedSalePricePoisha)}</strong>
                          </span>
                          <span className="text-muted">
                            {t('প্ল্যাটফর্ম কমিশন (৳):', 'Platform Commission (৳):')}{' '}
                            <strong className="text-ink">
                              {money(
                                (prop as { proposedPlatformMarginPoisha?: number }).proposedPlatformMarginPoisha ??
                                  prop.projectedPlatformMarginPoisha ??
                                  Math.max(0, prop.proposedSalePricePoisha - prop.proposedSupplierCostPoisha),
                              )}
                            </strong>
                          </span>
                        </div>

                        {prop.reasonBn && <p className="text-[11px] text-muted">{prop.reasonBn}</p>}

                        {pending && isSuperAdmin && (
                          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2">
                            <Button
                              variant="primary"
                              size="sm"
                              isLoading={busyAction === `prop-${prop.proposalId}-approved`}
                              onClick={() =>
                                void postWorkspace(
                                  `prop-${prop.proposalId}-approved`,
                                  {
                                    operation: 'resolve_price_proposal',
                                    proposalId: prop.proposalId,
                                    decision: 'approved',
                                  },
                                  t('মূল্য প্রস্তাব অনুমোদিত হয়েছে।', 'Price proposal approved.')
                                )
                              }
                              leftIcon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                            >
                              {t('অনুমোদন', 'Approve')}
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              isLoading={busyAction === `prop-${prop.proposalId}-rejected`}
                              onClick={() =>
                                void postWorkspace(
                                  `prop-${prop.proposalId}-rejected`,
                                  {
                                    operation: 'resolve_price_proposal',
                                    proposalId: prop.proposalId,
                                    decision: 'rejected',
                                  },
                                  t('মূল্য প্রস্তাব বাতিল করা হয়েছে।', 'Price proposal rejected.')
                                )
                              }
                              leftIcon={<XCircle className="h-3.5 w-3.5" aria-hidden="true" />}
                            >
                              {t('বাতিল', 'Reject')}
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 3. Profile Change Requests & KYC Documents */}
          {(approvalFilter === 'all' || approvalFilter === 'profile_kyc') && isSuperAdmin && (
            <div className="space-y-5">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-ink">
                    {t('প্রোফাইল ও পেআউট অ্যাকাউন্ট পরিবর্তনের অনুরোধ', 'Profile & Payout Account Requests')}
                  </h3>
                  <span className="font-mono text-xs text-muted tabular-nums">
                    {pendingProfileRequests.length} {t('অপেক্ষমাণ', 'pending')}
                  </span>
                </div>

                {vendorRequests.length === 0 ? (
                  <EmptyState
                    title={t('কোনো প্রোফাইল অনুরোধ নেই', 'No profile requests')}
                    description={t(
                      'ভেন্ডর প্রোফাইল বা পেআউট অ্যাকাউন্ট পরিবর্তনের অনুরোধ করলে এখানে দেখা যাবে।',
                      'Vendor-submitted profile and payout account updates appear here.'
                    )}
                  />
                ) : (
                  <div className="space-y-2">
                    {vendorRequests.map((req) => (
                      <VendorRequestRow
                        key={req.requestId}
                        request={req}
                        locale={locale}
                        busy={busyAction === `req-${req.requestId}`}
                        onOpenVendor={() => {
                          setDrawerVendorId(req.vendorId);
                          setProfileTab('overview');
                        }}
                        onDecide={(decision, reviewNoteBn) =>
                          void postVendorControl(
                            `req-${req.requestId}`,
                            {
                              operation: 'decide_vendor_request',
                              requestId: req.requestId,
                              decision,
                              reviewNoteBn: reviewNoteBn || undefined,
                            },
                            decision === 'approve'
                              ? { bn: 'অনুরোধ অনুমোদিত হয়েছে।', en: 'Request approved.' }
                              : { bn: 'অনুরোধ প্রত্যাখ্যান করা হয়েছে।', en: 'Request rejected.' }
                          )
                        }
                      />
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <KycPanel locale={locale} mode="admin" />
              </div>
            </div>
          )}
        </div>
      )}

      {/* ====================================================================
          SUB-TAB 3: SLA SCORECARD & MULTI-SUPPLIER OFFERS
         ==================================================================== */}
      {/* ====================================================================
          SUB-TAB: MONEY TIMELINE & STOCK SUPPLY (received / not received)
         ==================================================================== */}
      {subTab === 'ledger_supply' && (
        <VendorLedgerSupplyPanel
          locale={locale}
          vendors={vendorsEscrow}
          ledgerEntries={ledgerEntries}
          payoutRequests={payoutRequests}
          lots={lots}
          variant="hub"
          onOpenVendor={(vendorId) => {
            setDrawerVendorId(vendorId);
            setProfileTab('ledger_supply');
          }}
          onViewPayouts={(vendorId) => onOpenPayoutsForVendor(vendorId, 'register')}
        />
      )}

      {subTab === 'commissions' && (
        <VendorCommissionPanel
          locale={locale}
          onOpenVendor={(vendorId) => {
            setDrawerVendorId(vendorId);
            setProfileTab('commissions');
          }}
        />
      )}

      {subTab === 'performance' && (
        <div className="space-y-6">
          <div className="space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-ink">
                {t('ভেন্ডর পারফরম্যান্স ও SLA স্কোরকার্ড', 'Vendor Performance & SLA Scorecard')}
              </h3>
              <p className="text-xs text-muted">
                {t(
                  'যেকোনো ভেন্ডরে ক্লিক করলে তাদের ৩৬০° প্রোফাইল ও সম্পূর্ণ হিসাব খুলবে।',
                  'Click any vendor row to open their 360° profile and full history.'
                )}
              </p>
            </div>

            {vendorScorecards.length === 0 ? (
              <EmptyState
                title={t('কোনো স্কোরকার্ড ডেটা নেই', 'No scorecard data yet')}
                description={t(
                  'অর্ডার সম্পন্ন হলে SLA স্কোরকার্ড স্বয়ংক্রিয়ভাবে হিসাব হবে।',
                  'SLA scorecards populate automatically as orders are fulfilled.'
                )}
              />
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label={t('ভেন্ডর SLA স্কোরকার্ড টেবিল', 'Vendor SLA scorecard table')}
                className="overflow-x-auto rounded-[var(--radius-md)] border border-border bg-bg"
              >
                <table className="w-full min-w-[740px] border-collapse text-left text-xs">
                <caption className="sr-only">{t('কর্মদক্ষতা', 'Vendor performance')}</caption>
                  <thead>
                    <tr className="border-b border-border bg-surface/70 text-[11px] font-semibold text-muted">
                      <th scope="col" className="py-2.5 px-3.5">{t('ভেন্ডর', 'Vendor')}</th>
                      <th scope="col" className="py-2.5 px-3 text-right">{t('পণ্য', 'Products')}</th>
                      <th scope="col" className="py-2.5 px-3 text-right">{t('বিক্রিত', 'Sold')}</th>
                      <th scope="col" className="py-2.5 px-3 text-right">{t('রিটার্ন %', 'Return %')}</th>
                      <th scope="col" className="py-2.5 px-3 text-right">{t('মোট বিক্রয়', 'Gross Sales')}</th>
                      <th scope="col" className="py-2.5 px-3 text-right">{t('ভেন্ডর প্রাপ্য', 'Payable')}</th>
                      <th scope="col" className="py-2.5 px-3 text-right">{t('প্ল্যাটফর্ম মার্জিন', 'Margin')}</th>
                      <th scope="col" className="py-2.5 px-3.5 text-right">SLA</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {vendorScorecards.map((row) => (
                      <tr
                        key={row.vendorId}
                        onClick={() => {
                          setDrawerVendorId(row.vendorId);
                          setProfileTab('overview');
                        }}
                        className="cursor-pointer transition-colors hover:bg-surface/60"
                      >
                        <td className="py-2.5 px-3.5">
                          <p className="font-semibold text-ink">{row.businessNameBn}</p>
                          <p className="text-[11px] font-mono text-muted">
                            {row.vendorCode} · {row.ownerNameBn}
                          </p>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink">
                          {row.activeProductsCount}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink">
                          {row.totalUnitsSold}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink">
                          {(row.returnRateBp / 100).toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink">
                          {money(row.grossSalesPoisha)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink">
                          {money(row.netVendorPayablePoisha)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-ink">
                          {money(row.platformMarginGeneratedPoisha)}
                        </td>
                        <td className="py-2.5 px-3.5 text-right">
                          <Badge
                            status={
                              row.slaGrade === 'A+' || row.slaGrade === 'A'
                                ? 'success'
                                : row.slaGrade === 'B'
                                  ? 'warning'
                                  : 'danger'
                            }
                          >
                            {row.slaGrade}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Collapsible Multi-Supplier Offers & Split Allocation */}
          {isSuperAdmin && (
            <MultiSupplierOffersSection
              locale={locale}
              vendors={vendorsEscrow.map((v) => v.profile)}
              productVariants={product360}
              orders={orders}
              supplierOffers={supplierOffers}
              fulfillmentGroups={fulfillmentGroups}
              busyAction={busyAction}
              onUpsertOffer={(payload) =>
                void postWorkspace(
                  'upsert-offer',
                  { operation: 'upsert_supplier_offer', ...payload },
                  t('সাপ্লায়ার অফার সংরক্ষিত হয়েছে।', 'Supplier offer saved.')
                )
              }
              onSplitOrder={(payload) =>
                void postWorkspace(
                  'split-order',
                  { operation: 'split_order_fulfillment_groups', ...payload },
                  t('অর্ডার ভেন্ডর ফুলফিলমেন্ট গ্রুপে বিভক্ত হয়েছে।', 'Order split into fulfillment groups.')
                )
              }
            />
          )}
        </div>
      )}

      {/* ====================================================================
          360° VENDOR PROFILE DRAWER
         ==================================================================== */}
      <ResponsiveSheet
        open={Boolean(selectedVendor)}
        onOpenChange={(open) => {
          if (!open) {
            setDrawerVendorId(null);
            onClearFocusedVendor?.();
          }
        }}
        size="wide"
        title={
          selectedVendor
            ? `${localizedField(selectedVendor.profile, 'businessNameBn', locale)} (${selectedVendor.profile.vendorCode})`
            : t('ভেন্ডর প্রোফাইল', 'Vendor Profile')
        }
        description={
          selectedVendor
            ? `${selectedVendor.profile.ownerNameBn} · ${selectedVendor.profile.contactPhone} · ${t('যোগদান:', 'Joined:')} ${fmtDate(selectedVendor.profile.createdAt, locale)}`
            : undefined
        }
      >
        {selectedVendor && (
          <Vendor360ProfileBody
            locale={locale}
            isSuperAdmin={isSuperAdmin}
            currentUserRequiresTotp={currentUserRequiresTotp}
            vendor={selectedVendor}
            controlSnapshot={controlSnapshot}
            activeTab={profileTab}
            onTabChange={setProfileTab}
            products={product360.filter((p) => p.vendorId === selectedVendor.profile.vendorId)}
            lots={lots.filter((l) => l.vendorId === selectedVendor.profile.vendorId)}
            payouts={payoutRequests.filter((p) => p.vendorId === selectedVendor.profile.vendorId)}
            ledger={ledgerEntries.filter((e) => e.vendorId === selectedVendor.profile.vendorId)}
            orders={orders}
            manualCourierParcels={manualCourierParcels}
            busyAction={busyAction}
            onPostControl={postVendorControl}
            onPostWorkspace={postWorkspace}
            onOpenPayouts={(mode) => {
              setDrawerVendorId(null);
              onOpenPayoutsForVendor(selectedVendor.profile.vendorId, mode);
            }}
            onOpenOrderDetails={onOpenOrderDetails}
            onOpenProductStudio={() => {
              setDrawerVendorId(null);
              onOpenProductStudio();
            }}
            onOpenVendorInbox={() => {
              setDrawerVendorId(null);
              onOpenVendorInbox();
            }}
          />
        )}
      </ResponsiveSheet>

      {/* ====================================================================
          UNIFIED NEW VENDOR ONBOARDING SHEET
         ==================================================================== */}
      <ResponsiveSheet
        open={showNewVendorSheet}
        onOpenChange={setShowNewVendorSheet}
        title={t('নতুন ভেন্ডর যুক্ত করুন', 'Onboard New Vendor')}
        description={t(
          'দ্রুত নতুন ভেন্ডর তৈরি করুন অথবা ১৫-প্রশ্নের কনসাইনমেন্ট চুক্তিসহ অনবোর্ড করুন।',
          'Create a vendor quickly or complete the 15-question consignment onboarding agreement.'
        )}
      >
        <NewVendorForm
          locale={locale}
          defaultHoldDays={controlSnapshot?.globalRules.globalEscrowHoldDays ?? 7}
          busy={busyAction === 'create-vendor' || busyAction === 'create-vendor-login'}
          onCreateVendor={async ({ vendor, login }) => {
            const created = await postVendorControl(
              'create-vendor',
              { operation: 'create_vendor', ...vendor },
              { bn: 'ভেন্ডর প্রোফাইল তৈরি হয়েছে।', en: 'Vendor profile created.' }
            );
            if (!created) return false;

            const vendorCode = created.vendorCode;
            const vendorId = created.vendorId;

            if (login) {
              if (!vendorId) {
                onNotify(
                  t(
                    'ভেন্ডর তৈরি হয়েছে, কিন্তু লগইন তৈরির জন্য আইডি পাওয়া যায়নি। প্রোফাইল থেকে লগইন যোগ করুন।',
                    'Vendor created, but its id was missing for login creation. Add the login from the profile drawer.'
                  ),
                  'error'
                );
              } else {
                const userRes = await postVendorControl(
                  'create-vendor-login',
                  {
                    operation: 'create_vendor_login',
                    vendorId,
                    username: login.username,
                    email: login.email,
                    phone: login.phone || null,
                    displayNameBn: login.displayNameBn,
                    displayNameEn: login.displayNameEn,
                    initialPassword: login.password || undefined,
                  },
                  {
                    bn: `ভেন্ডর ও লগইন তৈরি হয়েছে (@${login.username}).`,
                    en: `Vendor and login created (@${login.username}).`,
                  }
                );
                if (!userRes) {
                  onNotify(
                    t(
                      'ভেন্ডর প্রোফাইল তৈরি হয়েছে, কিন্তু লগইন তৈরি হয়নি। প্রোফাইল থেকে আবার চেষ্টা করুন।',
                      'The vendor profile was created but the login was not. Retry from the profile drawer.'
                    ),
                    'error'
                  );
                } else if (userRes.oneTimeTempPassword) {
                  setCreatedVendorTempCred({
                    username: userRes.user?.username ?? login.username,
                    tempPassword: userRes.oneTimeTempPassword,
                  });
                }
              }
            } else if (vendorCode) {
              onNotify(
                t(
                  `${vendorCode} তৈরি হয়েছে — এখনো লগইন নেই, তাই ভেন্ডর পোর্টালে ঢুকতে পারবে না।`,
                  `${vendorCode} created — it has no login yet, so the vendor cannot sign in.`
                ),
                'warning'
              );
            }
            setShowNewVendorSheet(false);
            return true;
          }}
          onCancel={() => setShowNewVendorSheet(false)}
        />
      </ResponsiveSheet>
    </section>
  );
}

// ---------------------------------------------------------------------------
// 360° VENDOR PROFILE DRAWER BODY
// ---------------------------------------------------------------------------

export interface UnifiedVendorRow {
  profile: VendorProfileRecord;
  balance: VendorEscrowBalance;
  control: AdminVendorRowDTO | null;
  scorecard: VendorScorecardRowDTO | null;
  productsCount: number;
  totalUnits: number;
  paidPoisha: number;
  totalOwedPoisha: number;
  totalEarnedPoisha: number;
  pendingPayoutCount: number;
  pendingRequests: number;
}

export function Vendor360ProfileBody({
  locale,
  isSuperAdmin,
  currentUserRequiresTotp = false,
  vendor,
  controlSnapshot,
  activeTab,
  onTabChange,
  products,
  lots,
  payouts,
  ledger,
  lockedEscrowDiagnostics,
  orders,
  manualCourierParcels,
  busyAction,
  onPostControl,
  onPostWorkspace,
  onOpenPayouts,
  onOpenHistory,
  onOpenOrderDetails,
  onOpenProductStudio,
  onOpenVendorInbox,
}: {
  locale: 'bn' | 'en';
  isSuperAdmin: boolean;
  currentUserRequiresTotp?: boolean;
  vendor: UnifiedVendorRow;
  controlSnapshot: AdminVendorControlSnapshot | null;
  activeTab: ProfileTab;
  onTabChange: (tab: ProfileTab) => void;
  products: Product360VariantDTO[];
  lots: ConsignmentDispatchLotRecord[];
  payouts: VendorPayoutRequestRecord[];
  ledger: ImmutableVendorLedgerRecord[];
  lockedEscrowDiagnostics?: LockedEscrowDiagnosticItem[];
  orders: Array<Partial<OrderGridRowDTO>>;
  manualCourierParcels: ManualCourierParcelRecord[];
  busyAction: string | null;
  onPostControl: (
    key: string,
    body: Record<string, unknown>,
    successMsg: { bn: string; en: string }
  ) => Promise<false | VendorControlActionResult>;
  onPostWorkspace: (
    key: string,
    body: Record<string, unknown>,
    successMsg: string
  ) => Promise<Record<string, unknown> | null>;
  onOpenHistory?: () => void;
  onOpenPayouts: (mode: 'register' | 'direct_pay' | 'ledger') => void;
  onOpenOrderDetails: (orderNo: string) => void;
  onOpenProductStudio: () => void;
  onOpenVendorInbox: () => void;
}) {
  const bn = locale === 'bn';
  const t = (b: string, e: string) => (bn ? b : e);
  const money = (p: number) => formatPoishaToBdt(p, locale);
  // Vendor-scoped rows for the single-vendor stock intake form.
  const intakeOptions = React.useMemo(() => products.map(toStockIntakeOption), [products]);

  // Terms Edit State
  const [form, setForm] = React.useState({
    businessNameBn: vendor.profile.businessNameBn,
    businessNameEn: vendor.profile.businessNameEn,
    ownerNameBn: vendor.profile.ownerNameBn,
    contactPhone: vendor.profile.contactPhone,
    payoutMethodBn: vendor.profile.payoutMethodBn,
    payoutAccountNo: vendor.profile.payoutAccountNo,
    holdDays:
      vendor.profile.escrowHoldDaysOverride === null
        ? ''
        : String(vendor.profile.escrowHoldDaysOverride),
    status: vendor.profile.status,
    activationReason: '',
  });

  // Permissions & Visibility State
  const [capDraft, setCapDraft] = React.useState<VendorCapabilityFlags | null>(
    vendor.control ? { ...vendor.control.capabilities } : null
  );
  const [visDraft, setVisDraft] = React.useState<VendorVisibilityFlags | null>(
    vendor.control?.visibility ? { ...vendor.control.visibility } : null
  );
  const [maxProducts, setMaxProducts] = React.useState(
    vendor.control ? String(vendor.control.capabilities.maxActiveProducts) : '0'
  );
  const [restrictionNote, setRestrictionNote] = React.useState(
    vendor.control?.restrictionNoteBn ?? ''
  );

  // Inline Stock Intake toggle inside 360° profile
  const [showProfileIntake, setShowProfileIntake] = React.useState(false);

  // Linked Vendor Login account management state (Single Source of Truth -> /api/admin/vendors)
  const [showCreateVendorUser, setShowCreateVendorUser] = React.useState(false);
  const [newVUsername, setNewVUsername] = React.useState('');
  const [newVEmail, setNewVEmail] = React.useState('');
  const [newVPhone, setNewVPhone] = React.useState(vendor.profile.contactPhone);
  const [newVNameBn, setNewVNameBn] = React.useState(vendor.profile.ownerNameBn);
  const [newVNameEn, setNewVNameEn] = React.useState(vendor.profile.businessNameEn);
  const [newVPass, setNewVPass] = React.useState('');
  const [showNewVPass, setShowNewVPass] = React.useState(false);
  const [newVFormError, setNewVFormError] = React.useState('');
  const [vendorTempCredential, setVendorTempCredential] = React.useState<{
    username: string;
    tempPassword: string;
  } | null>(null);

  const [activeVendorUserId, setActiveVendorUserId] = React.useState<string | null>(null);
  const [vendorUserMode, setVendorUserMode] = React.useState<'edit' | 'password'>('edit');
  const [editVNameBn, setEditVNameBn] = React.useState('');
  const [editVNameEn, setEditVNameEn] = React.useState('');
  const [editVEmail, setEditVEmail] = React.useState('');
  const [editVPhone, setEditVPhone] = React.useState('');
  const [editVIsActive, setEditVIsActive] = React.useState(true);
  const [editVNewPass, setEditVNewPass] = React.useState('');
  const [showEditVPass, setShowEditVPass] = React.useState(false);
  const [editVAdminTotp, setEditVAdminTotp] = React.useState('');
  const [editVPassError, setEditVPassError] = React.useState('');
  const adminTotpInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    setForm({
      businessNameBn: vendor.profile.businessNameBn,
      businessNameEn: vendor.profile.businessNameEn,
      ownerNameBn: vendor.profile.ownerNameBn,
      contactPhone: vendor.profile.contactPhone,
      payoutMethodBn: vendor.profile.payoutMethodBn,
      payoutAccountNo: vendor.profile.payoutAccountNo,
      holdDays:
        vendor.profile.escrowHoldDaysOverride === null
          ? ''
          : String(vendor.profile.escrowHoldDaysOverride),
      status: vendor.profile.status,
      activationReason: '',
    });
    if (vendor.control) {
      setCapDraft({ ...vendor.control.capabilities });
      setVisDraft(vendor.control.visibility ? { ...vendor.control.visibility } : null);
      setMaxProducts(String(vendor.control.capabilities.maxActiveProducts));
      setRestrictionNote(vendor.control.restrictionNoteBn ?? '');
    } else {
      setCapDraft(null);
      setVisDraft(null);
      setMaxProducts('0');
      setRestrictionNote('');
    }
    setNewVNameBn(vendor.profile.ownerNameBn);
    setNewVNameEn(vendor.profile.businessNameEn);
    setNewVPhone(vendor.profile.contactPhone);
    setNewVEmail('');
    setNewVPass('');
    setNewVFormError('');
    setShowCreateVendorUser(false);
    setActiveVendorUserId(null);
    setEditVPassError('');
    setVendorTempCredential(null);
  }, [vendor.profile, vendor.control]);

  // Orders & parcels connected to this vendor
  const vendorOrders = React.useMemo(() => {
    const skus = new Set(products.map((p) => p.publicSku));
    const prodIds = new Set(products.map((p) => p.productId));
    return orders.filter((o) => {
      const items = (
        o as { items?: Array<{ productId: string; publicSku: string }> }
      ).items;
      return items?.some((i) => skus.has(i.publicSku) || prodIds.has(i.productId));
    });
  }, [orders, products]);

  const vendorParcels = React.useMemo(() => {
    const orderNos = new Set(vendorOrders.map((o) => o.orderNo));
    return manualCourierParcels.filter(
      (p) =>
        p.vendorIds.includes(vendor.profile.vendorId) ||
        (p.orderNo ? orderNos.has(p.orderNo) : false)
    );
  }, [manualCourierParcels, vendor.profile.vendorId, vendorOrders]);

  const statusMeta = STATUS_META[vendor.profile.status] ?? {
    bn: vendor.profile.status,
    en: vendor.profile.status,
    tone: 'neutral' as const,
  };

  const needsActivationReason =
    vendor.profile.status === 'pending_onboarding' && form.status === 'active';

  const booleanCapKeys = (controlSnapshot?.capabilityLabels ?? [])
    .map((l) => l.key)
    .filter((k) => k !== 'maxActiveProducts');

  return (
    <div className="space-y-5">
      {/* Quick Connected Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge status={statusMeta.tone}>{t(statusMeta.bn, statusMeta.en)}</Badge>
          {vendor.scorecard && (
            <span className="font-mono text-xs text-muted">
              SLA <strong className="text-ink">{vendor.scorecard.slaGrade}</strong>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {isSuperAdmin && <>
          <Button
            variant="primary"
            size="sm"
            onClick={() => onOpenPayouts('direct_pay')}
            leftIcon={<Banknote className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            {t('পেমেন্ট / পেআউট', 'Pay / Payout')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onOpenPayouts('ledger')}
            leftIcon={<Wallet className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            {t('পূর্ণ লেজার', 'Full Ledger')}
          </Button>
          </>}
          <Button
            variant="outline"
            size="sm"
            onClick={onOpenVendorInbox}
            leftIcon={<MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            {t('ইনবক্স', 'Inbox')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => window.print()}
            leftIcon={<Printer className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            {t('প্রিন্ট', 'Print')}
          </Button>
        </div>
      </div>

      {/* 4-Column Financial Balance Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-[var(--radius-md)] border border-border bg-surface/50 p-3">
          <p className="text-[11px] text-muted">{t('মোট অর্জিত', 'Total Earned')}</p>
          <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-ink">
            {money(vendor.totalEarnedPoisha)}
          </p>
        </div>
        <div className="rounded-[var(--radius-md)] border border-border bg-surface/50 p-3">
          <p className="text-[11px] text-muted">{t('মোট পরিশোধিত', 'Total Paid')}</p>
          <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-success">
            {money(vendor.paidPoisha)}
          </p>
        </div>
        <div className="rounded-[var(--radius-md)] border border-border bg-surface/50 p-3">
          <p className="text-[11px] text-muted">{t('উত্তোলনযোগ্য', 'Withdrawable')}</p>
          <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-ink">
            {money(vendor.balance.withdrawablePoisha)}
          </p>
        </div>
        <div className="rounded-[var(--radius-md)] border border-border bg-surface/50 p-3">
          <p className="text-[11px] text-muted">{t('পেন্ডিং / লকড', 'Pending / Locked')}</p>
          <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-warning">
            {money(vendor.balance.pendingPoisha + vendor.balance.lockedPoisha)}
          </p>
        </div>
      </div>

      {/* Profile Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-border pb-2.5">
        {(
          [
            ['overview', t('তথ্য ও শর্তাবলি', 'Profile & Terms')],
            ['permissions', t('পোর্টাল অনুমতি', 'Permissions')],
            ['ledger_supply', t('হিসাব ও সরবরাহ', 'Money & Supply')],
            [
              'products_stock',
              t(`পণ্য ও চালান (${products.length}/${lots.length})`, `Products & Stock (${products.length}/${lots.length})`),
            ],
            [
              'orders_payouts',
              t(`অর্ডার ও পেআউট (${vendorOrders.length}/${payouts.length})`, `Orders & Payouts (${vendorOrders.length}/${payouts.length})`),
            ],
            ['commissions', t('কমিশন হিস্টোরি', 'Commission History')],
            ['kyc_onboarding', t('চুক্তি ও KYC', 'Contract & KYC')],
          ] as Array<[ProfileTab, string]>
        ).filter(([key]) => isSuperAdmin || key !== 'commissions').map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={activeTab === key}
            data-profile={key}
            onClick={() => onTabChange(key)}
            className={cn(
              'min-h-11 max-w-full rounded-[var(--radius-sm)] border px-3 text-xs font-semibold whitespace-normal transition-colors cursor-pointer',
              activeTab === key
                ? 'border-ink bg-ink text-bg'
                : 'border-border bg-bg text-ink hover:bg-surface'
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB A: PROFILE & TERMS */}
      {activeTab === 'overview' && (
        <div className="space-y-5">
          {isSuperAdmin && <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => onTabChange('ledger_supply')}>
              {t('লকড টাকা ছাড় করুন', 'Release locked funds')}
            </Button>
            {onOpenHistory && <Button variant="secondary" onClick={onOpenHistory}>
              {t('এই ভেন্ডরের হিস্টোরি', 'This vendor’s history')}
            </Button>}
          </div>}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (needsActivationReason && form.activationReason.trim().length < 5) return;
              await onPostControl(
                'update-vendor',
                {
                  operation: 'update_vendor',
                  vendorId: vendor.profile.vendorId,
                  businessNameBn: form.businessNameBn.trim(),
                  businessNameEn: form.businessNameEn.trim() || undefined,
                  ownerNameBn: form.ownerNameBn.trim(),
                  contactPhone: form.contactPhone.trim(),
                  payoutMethodBn: form.payoutMethodBn.trim(),
                  payoutAccountNo: form.payoutAccountNo.trim(),
                  escrowHoldDaysOverride: form.holdDays ? Number(form.holdDays) : null,
                  status: form.status,
                  activationReason: needsActivationReason
                    ? form.activationReason.trim()
                    : undefined,
                },
                { bn: 'ভেন্ডর প্রোফাইল ও শর্তাবলি আপডেট হয়েছে।', en: 'Vendor profile and terms updated.' }
              );
            }}
            className="grid gap-3 sm:grid-cols-2"
          >
            <label className="space-y-1 text-xs font-medium">
              <span>{t('ব্যবসার নাম (বাংলা)', 'Business Name (Bangla)')}</span>
              <input
                className={inputCls}
                value={form.businessNameBn}
                onChange={(e) => setForm((f) => ({ ...f, businessNameBn: e.target.value }))}
                required
                minLength={2}
              />
            </label>
            <label className="space-y-1 text-xs font-medium">
              <span>{t('ব্যবসার নাম (ইংরেজি)', 'Business Name (English)')}</span>
              <input
                className={inputCls}
                value={form.businessNameEn}
                onChange={(e) => setForm((f) => ({ ...f, businessNameEn: e.target.value }))}
              />
            </label>
            <label className="space-y-1 text-xs font-medium">
              <span>{t('মালিকের নাম', 'Owner Name')}</span>
              <input
                className={inputCls}
                value={form.ownerNameBn}
                onChange={(e) => setForm((f) => ({ ...f, ownerNameBn: e.target.value }))}
                required
                minLength={2}
              />
            </label>
            <label className="space-y-1 text-xs font-medium">
              <span>{t('যোগাযোগ নম্বর', 'Contact Phone')}</span>
              <input
                className={cn(inputCls, 'font-mono')}
                inputMode="tel"
                value={form.contactPhone}
                onChange={(e) => setForm((f) => ({ ...f, contactPhone: e.target.value }))}
                required
                minLength={11}
              />
            </label>
            <label className="space-y-1 text-xs font-medium">
              <span>{t('পেআউট মাধ্যম', 'Payout Method')}</span>
              <input
                className={inputCls}
                value={form.payoutMethodBn}
                onChange={(e) => setForm((f) => ({ ...f, payoutMethodBn: e.target.value }))}
              />
            </label>
            <label className="space-y-1 text-xs font-medium">
              <span>{t('পেআউট অ্যাকাউন্ট নম্বর', 'Payout Account Number')}</span>
              <input
                className={cn(inputCls, 'font-mono')}
                value={form.payoutAccountNo}
                onChange={(e) => setForm((f) => ({ ...f, payoutAccountNo: e.target.value }))}
              />
            </label>
            <label className="space-y-1 text-xs font-medium">
              <span>{t('এসক্রো হোল্ড (দিন)', 'Escrow Hold (days)')}</span>
              <input
                className={cn(inputCls, 'font-mono')}
                inputMode="numeric"
                value={form.holdDays}
                onChange={(e) =>
                  setForm((f) => ({ ...f, holdDays: e.target.value.replace(/\D/g, '') }))
                }
                placeholder={String(controlSnapshot?.globalRules.globalEscrowHoldDays ?? 7)}
              />
            </label>
            <label className="space-y-1 text-xs font-medium sm:col-span-2">
              <span>{t('অ্যাকাউন্ট স্ট্যাটাস', 'Account Status')}</span>
              <select
                className={inputCls}
                value={form.status}
                onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as typeof f.status }))}
              >
                <option value="active">{t('সক্রিয়', 'Active')}</option>
                <option value="pending_onboarding">{t('অনবোর্ডিং অপেক্ষমাণ', 'Pending Onboarding')}</option>
                <option value="suspended">{t('স্থগিত (সব কাজ বন্ধ)', 'Suspended (All Actions Blocked)')}</option>
                <option value="closing_audit">{t('ক্লোজিং অডিট', 'Closing Audit')}</option>
                {vendor.profile.status === 'closed' && (
                  <option value="closed">{t('বন্ধ', 'Closed')}</option>
                )}
              </select>
            </label>

            {needsActivationReason && (
              <label className="space-y-1 text-xs font-medium sm:col-span-2">
                <span className="text-warning">
                  {t(
                    'অ্যাক্টিভেশন রিভিউ নোট (কমপক্ষে ৫ অক্ষর) *',
                    'Onboarding activation review note (min 5 chars) *'
                  )}
                </span>
                <input
                  className={inputCls}
                  value={form.activationReason}
                  onChange={(e) => setForm((f) => ({ ...f, activationReason: e.target.value }))}
                  placeholder={t(
                    'যেমন: অনবোর্ডিং চুক্তি ও প্রাথমিক তথ্য যাচাই সম্পন্ন',
                    'e.g. Onboarding answers verified and approved'
                  )}
                  required
                  minLength={5}
                />
              </label>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 sm:col-span-2">
              <Button
                type="submit"
                variant="primary"
                size="sm"
                isLoading={busyAction === 'update-vendor'}
                leftIcon={<Save className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                {t('পরিবর্তন সংরক্ষণ', 'Save Changes')}
              </Button>

              {isSuperAdmin && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  isLoading={busyAction === 'closure-audit'}
                  onClick={async () => {
                    const data = await onPostWorkspace(
                      'closure-audit',
                      {
                        operation: 'audit_vendor_closure',
                        vendorId: vendor.profile.vendorId,
                      },
                      t('চুক্তি সমাপ্তি অডিট সম্পন্ন হয়েছে।', 'Closure audit evaluated.')
                    );
                    if (data && typeof data.reasonBn === 'string') {
                      // Backend returns detailed reasonBn
                    }
                  }}
                  leftIcon={<ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  {t('চুক্তি সমাপ্তি অডিট', 'Closure Audit')}
                </Button>
              )}
            </div>
          </form>

          {/* Linked Login Accounts — Single Source of Truth (/api/admin/vendors) */}
          <div className="rounded-[var(--radius-md)] border border-border bg-surface/50 p-3.5 text-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <p className="font-semibold text-ink">
                  {t('লিংকড ভেন্ডর পোর্টাল লগইন (/vendor)', 'Linked Vendor Portal Login (/vendor)')}
                </p>
                <p className="text-[11px] text-muted">
                  {t(
                    'পাসওয়ার্ড সেট, রিসেট, অ্যাকাউন্ট আনলক ও 2FA সব এখান থেকেই নিয়ন্ত্রিত হয়।',
                    'Password set/reset, account unlock, and mandatory 2FA are managed directly here.'
                  )}
                </p>
              </div>
              {isSuperAdmin && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setNewVFormError('');
                    setShowCreateVendorUser((v) => !v);
                  }}
                  leftIcon={<UserPlus className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  {showCreateVendorUser
                    ? t('বন্ধ করুন', 'Close')
                    : t('নতুন লগইন তৈরি', 'Create Vendor Login')}
                </Button>
              )}
            </div>

            {showCreateVendorUser && isSuperAdmin && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setNewVFormError('');
                  if (newVPass.length > 0) {
                    const strength = validateStrongPassword(newVPass, {
                      username: newVUsername,
                      email: newVEmail,
                    });
                    if (!strength.valid) {
                      setNewVFormError(bn ? strength.errorBn : strength.errorEn);
                      return;
                    }
                  }
                  const data = await onPostControl(
                    'create-vendor-user',
                    {
                      operation: 'create_vendor_login',
                      vendorId: vendor.profile.vendorId,
                      username: newVUsername.trim(),
                      email: newVEmail.trim(),
                      phone: newVPhone.trim() || null,
                      displayNameBn: newVNameBn.trim(),
                      displayNameEn: newVNameEn.trim() || newVNameBn.trim(),
                      initialPassword: newVPass.length > 0 ? newVPass : undefined,
                    },
                    {
                      bn: 'ভেন্ডর লগইন অ্যাকাউন্ট তৈরি হয়েছে।',
                      en: 'Vendor login account created.',
                    }
                  );
                  if (data) {
                    if (typeof data.oneTimeTempPassword === 'string') {
                      setVendorTempCredential({
                        username: data.user?.username ?? newVUsername.trim(),
                        tempPassword: data.oneTimeTempPassword,
                      });
                    }
                    setNewVUsername('');
                    setNewVEmail('');
                    setNewVPass('');
                    setNewVFormError('');
                    setShowCreateVendorUser(false);
                  }
                }}
                className="space-y-3 rounded-[var(--radius-sm)] border border-border bg-bg p-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="font-medium text-ink">{t('ইউজারনেম *', 'Username *')}</span>
                    <input
                      className={cn(inputCls, 'font-mono')}
                      value={newVUsername}
                      onChange={(e) => setNewVUsername(e.target.value)}
                      placeholder={`vendor_${vendor.profile.vendorCode.toLowerCase().replace(/[^a-z0-9]/g, '')}`}
                      required
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-ink">{t('ইমেইল (রিকভারি) *', 'Recovery Email *')}</span>
                    <input
                      type="email"
                      className={inputCls}
                      value={newVEmail}
                      onChange={(e) => setNewVEmail(e.target.value)}
                      placeholder="vendor@example.com"
                      required
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-ink">{t('মোবাইল (ঐচ্ছিক)', 'Mobile (optional)')}</span>
                    <input
                      type="tel"
                      className={cn(inputCls, 'font-mono')}
                      value={newVPhone}
                      onChange={(e) => setNewVPhone(e.target.value)}
                      placeholder="017XXXXXXXX"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-ink">{t('বাংলা নাম *', 'Display Name (BN) *')}</span>
                    <input
                      className={inputCls}
                      value={newVNameBn}
                      onChange={(e) => setNewVNameBn(e.target.value)}
                      required
                    />
                  </label>
                  <label className="space-y-1 sm:col-span-2">
                    <span className="font-medium text-ink">{t('ইংরেজি নাম', 'Display Name (EN)')}</span>
                    <input
                      className={inputCls}
                      value={newVNameEn}
                      onChange={(e) => setNewVNameEn(e.target.value)}
                    />
                  </label>
                  <div className="space-y-1.5 sm:col-span-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-ink">
                        {t(
                          'পাসওয়ার্ড (১২+ অক্ষর — খালি রাখলে অটো টেম্প পাসওয়ার্ড তৈরি হবে)',
                          'Password (12+ chars — leave blank for auto 1-time temp pass)'
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setNewVPass(suggestStrongPassword(16));
                          setShowNewVPass(true);
                          setNewVFormError('');
                        }}
                        className="inline-flex items-center gap-1 min-h-[32px] px-2.5 py-1 rounded-[var(--radius-sm)] border border-border bg-surface text-[11px] font-medium text-ink hover:border-ink cursor-pointer"
                      >
                        <KeyRound className="w-3 h-3" aria-hidden="true" />
                        <span>{t('শক্তিশালী পাসওয়ার্ড', 'Suggest Strong')}</span>
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        type={showNewVPass ? 'text' : 'password'}
                        className={cn(inputCls, 'pr-10 font-mono')}
                        value={newVPass}
                        onChange={(e) => {
                          setNewVPass(e.target.value);
                          setNewVFormError('');
                        }}
                        placeholder={t('কমপক্ষে ১২ অক্ষর (Aa1@) বা খালি রাখুন...', 'Min 12 chars (Aa1@) or leave blank...')}
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewVPass((v) => !v)}
                        aria-label={showNewVPass ? t('লুকান', 'Hide') : t('দেখুন', 'Show')}
                        className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-muted hover:text-ink cursor-pointer"
                      >
                        {showNewVPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    {newVPass.length > 0 && (
                      <PasswordStrengthChecklist
                        password={newVPass}
                        username={newVUsername}
                        email={newVEmail}
                        locale={locale}
                      />
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 rounded-[var(--radius-sm)] border border-border bg-surface/60 p-2.5 text-[11px] text-ink">
                  <Badge status="info">
                    <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                    <span>{t('2FA (Authenticator) বাধ্যতামূলক', '2FA Mandatory')}</span>
                  </Badge>
                  <Badge status="warning">
                    <KeyRound className="w-3 h-3" aria-hidden="true" />
                    <span>{t('প্রথম লগইনে পাসওয়ার্ড বদল বাধ্যতামূলক', 'Must Change Password on First Login')}</span>
                  </Badge>
                </div>

                {newVFormError && (
                  <p className="text-[11px] font-medium text-danger">{newVFormError}</p>
                )}

                <div className="flex justify-end">
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    isLoading={busyAction === 'create-vendor-user'}
                  >
                    {newVPass.length > 0
                      ? t('কাস্টম পাসওয়ার্ডসহ তৈরি করুন', 'Create with Custom Password')
                      : t('অটো টেম্প পাসওয়ার্ডসহ তৈরি করুন', 'Create with Temp Password')}
                  </Button>
                </div>
              </form>
            )}

            {vendorTempCredential && (
              <VendorTempCredentialCard
                locale={locale}
                username={vendorTempCredential.username}
                tempPassword={vendorTempCredential.tempPassword}
                onDismiss={() => setVendorTempCredential(null)}
              />
            )}

            {!vendor.control || vendor.control.linkedUsers.length === 0 ? (
              <p className="text-muted">
                {t(
                  'এখনো কোনো লগইন অ্যাকাউন্ট যুক্ত নেই — উপরের "নতুন লগইন তৈরি" বাটন থেকে তৈরি করুন।',
                  'No login linked yet — click "Create Vendor Login" above to add one.'
                )}
              </p>
            ) : (
              <ul className="space-y-2.5">
                {vendor.control.linkedUsers.map((u) => {
                  const isLocked = Boolean(
                    u.lockedUntilIso && Date.parse(u.lockedUntilIso) > Date.now()
                  );
                  const isEditingThis = activeVendorUserId === u.userId;
                  return (
                    <li
                      key={u.userId}
                      className="rounded-[var(--radius-sm)] border border-border bg-bg p-2.5 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <User className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                            <span className="font-semibold text-ink">
                              {bn ? u.displayNameBn : u.displayNameEn}
                            </span>
                            <span className="font-mono text-muted">@{u.username}</span>
                            <span className={u.isActive ? 'text-success font-medium' : 'text-danger font-medium'}>
                              {u.isActive ? t('সক্রিয়', 'Active') : t('নিষ্ক্রিয়', 'Inactive')}
                            </span>
                            {isLocked && (
                              <Badge status="danger">{t('লকড', 'Locked')}</Badge>
                            )}
                            {u.mustChangePassword && (
                              <Badge status="warning">
                                {t('পাসওয়ার্ড বদল বাকি', 'Rotation pending')}
                              </Badge>
                            )}
                            <Badge status={u.totpEnrolled ? 'success' : 'info'}>
                              {u.totpEnrolled
                                ? t('2FA সক্রিয়', '2FA Enrolled')
                                : t('2FA বাধ্যতামূলক (সেটআপ বাকি)', '2FA Mandatory (Pending)')}
                            </Badge>
                          </div>
                          {(u.email || u.phone) && (
                            <p className="text-[11px] text-muted pl-5 break-all">
                              {u.email ? u.email : t('ইমেইল নেই', 'No email')}
                              {u.phone ? ` · ${u.phone}` : ''}
                            </p>
                          )}
                        </div>

                        {isSuperAdmin && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                if (isEditingThis && vendorUserMode === 'edit') {
                                  setActiveVendorUserId(null);
                                  return;
                                }
                                setActiveVendorUserId(u.userId);
                                setVendorUserMode('edit');
                                setEditVNameBn(u.displayNameBn);
                                setEditVNameEn(u.displayNameEn);
                                setEditVEmail(u.email ?? '');
                                setEditVPhone(u.phone ?? '');
                                setEditVIsActive(u.isActive);
                              }}
                              leftIcon={<Edit3 className="h-3 w-3" aria-hidden="true" />}
                            >
                              {t('তথ্য / স্ট্যাটাস', 'Edit Profile')}
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                if (isEditingThis && vendorUserMode === 'password') {
                                  setActiveVendorUserId(null);
                                  return;
                                }
                                setActiveVendorUserId(u.userId);
                                setVendorUserMode('password');
                                setEditVNewPass('');
                                setShowEditVPass(false);
                                setEditVAdminTotp('');
                                setEditVPassError('');
                              }}
                              leftIcon={<KeyRound className="h-3 w-3" aria-hidden="true" />}
                            >
                              {t('পাসওয়ার্ড ও 2FA', 'Password & 2FA')}
                            </Button>
                            {isLocked && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                isLoading={busyAction === `unlock-${u.userId}`}
                                onClick={() =>
                                  void onPostControl(
                                    `unlock-${u.userId}`,
                                    {
                                      operation: 'reset_vendor_security',
                                      vendorId: vendor.profile.vendorId,
                                      targetUserId: u.userId,
                                      action: 'unlock_account',
                                    },
                                    {
                                      bn: `@${u.username} আনলক হয়েছে।`,
                                      en: `@${u.username} unlocked.`,
                                    }
                                  )
                                }
                                leftIcon={<Unlock className="h-3 w-3" aria-hidden="true" />}
                              >
                                {t('আনলক', 'Unlock')}
                              </Button>
                            )}
                          </div>
                        )}
                      </div>

                      {isEditingThis && vendorUserMode === 'edit' && (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            const res = await onPostControl(
                              `edit-vuser-${u.userId}`,
                              {
                                operation: 'update_vendor_login',
                                vendorId: vendor.profile.vendorId,
                                targetUserId: u.userId,
                                email: editVEmail.trim(),
                                phone: editVPhone.trim() || null,
                                displayNameBn: editVNameBn.trim(),
                                displayNameEn: editVNameEn.trim() || editVNameBn.trim(),
                                isActive: editVIsActive,
                              },
                              {
                                bn: `@${u.username}-এর তথ্য আপডেট হয়েছে।`,
                                en: `Updated @${u.username}.`,
                              }
                            );
                            if (res) setActiveVendorUserId(null);
                          }}
                          className="space-y-2.5 border-t border-border pt-2.5"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <label className="space-y-1">
                              <span className="font-medium">{t('বাংলা নাম *', 'Name (BN) *')}</span>
                              <input
                                className={inputCls}
                                value={editVNameBn}
                                onChange={(e) => setEditVNameBn(e.target.value)}
                                required
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="font-medium">{t('ইংরেজি নাম', 'Name (EN)')}</span>
                              <input
                                className={inputCls}
                                value={editVNameEn}
                                onChange={(e) => setEditVNameEn(e.target.value)}
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="font-medium">{t('ইমেইল (রিকভারি) *', 'Email *')}</span>
                              <input
                                type="email"
                                className={inputCls}
                                value={editVEmail}
                                onChange={(e) => setEditVEmail(e.target.value)}
                                required
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="font-medium">{t('মোবাইল নম্বর', 'Mobile Phone')}</span>
                              <input
                                type="tel"
                                className={cn(inputCls, 'font-mono')}
                                value={editVPhone}
                                onChange={(e) => setEditVPhone(e.target.value)}
                              />
                            </label>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <label className="flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={editVIsActive}
                                onChange={(e) => setEditVIsActive(e.target.checked)}
                                className="h-4 w-4 accent-ink"
                              />
                              <span>{t('লগইন সক্রিয় (Active)', 'Login Active')}</span>
                            </label>
                            <Badge status="info">
                              {t('2FA স্থায়ীভাবে বাধ্যতামূলক', '2FA Locked Required')}
                            </Badge>
                          </div>
                          <div className="flex justify-end gap-2">
                            <Button type="button" variant="ghost" size="sm" onClick={() => setActiveVendorUserId(null)}>
                              {t('বাতিল', 'Cancel')}
                            </Button>
                            <Button
                              type="submit"
                              variant="primary"
                              size="sm"
                              isLoading={busyAction === `edit-vuser-${u.userId}`}
                            >
                              {t('সংরক্ষণ করুন', 'Save')}
                            </Button>
                          </div>
                        </form>
                      )}

                      {isEditingThis && vendorUserMode === 'password' && (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            setEditVPassError('');
                            const strength = validateStrongPassword(editVNewPass, {
                              username: u.username,
                              email: u.email,
                            });
                            if (!strength.valid) {
                              setEditVPassError(bn ? strength.errorBn : strength.errorEn);
                              return;
                            }
                            if (currentUserRequiresTotp && editVAdminTotp.trim().length < 6) {
                              setEditVPassError(
                                t('আগে আপনার ৬-ডিজিট অ্যাডমিন 2FA কোড দিন।', 'Enter your 6-digit Admin 2FA code first.')
                              );
                              adminTotpInputRef.current?.focus();
                              return;
                            }
                            const res = await onPostControl(
                              `pass-vuser-${u.userId}`,
                              {
                                operation: 'reset_vendor_security',
                                vendorId: vendor.profile.vendorId,
                                targetUserId: u.userId,
                                action: 'set_password',
                                newPassword: editVNewPass,
                                adminTotpCode: editVAdminTotp.trim(),
                              },
                              {
                                bn: `@${u.username}-এর নতুন পাসওয়ার্ড সেট হয়েছে — পরবর্তী লগইনে বদল ও 2FA বাধ্যতামূলক।`,
                                en: `Password set for @${u.username} — rotation and 2FA enforced on next login.`,
                              }
                            );
                            if (res) {
                              setEditVNewPass('');
                              setEditVAdminTotp('');
                              setEditVPassError('');
                              setActiveVendorUserId(null);
                            }
                          }}
                          className="space-y-3 border-t border-border pt-2.5"
                        >
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-medium text-ink">
                                {t('কাস্টম পাসওয়ার্ড (কমপক্ষে ১২ অক্ষর) *', 'Custom Password (12+ chars) *')}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditVNewPass(suggestStrongPassword(16));
                                  setShowEditVPass(true);
                                  setEditVPassError('');
                                }}
                                className="inline-flex items-center gap-1 min-h-[32px] px-2.5 py-1 rounded-[var(--radius-sm)] border border-border bg-surface text-[11px] font-medium text-ink hover:border-ink cursor-pointer"
                              >
                                <KeyRound className="w-3 h-3" aria-hidden="true" />
                                <span>{t('শক্তিশালী পাসওয়ার্ড', 'Suggest Strong')}</span>
                              </button>
                            </div>
                            <div className="relative">
                              <input
                                type={showEditVPass ? 'text' : 'password'}
                                className={cn(inputCls, 'pr-10 font-mono')}
                                value={editVNewPass}
                                onChange={(e) => {
                                  setEditVNewPass(e.target.value);
                                  setEditVPassError('');
                                }}
                                minLength={PASSWORD_MIN_LENGTH}
                                placeholder={t('১২+ অক্ষরের জটিল পাসওয়ার্ড...', '12+ character strong password...')}
                              />
                              <button
                                type="button"
                                onClick={() => setShowEditVPass((v) => !v)}
                                aria-label={showEditVPass ? t('লুকান', 'Hide') : t('দেখুন', 'Show')}
                                className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-muted hover:text-ink cursor-pointer"
                              >
                                {showEditVPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                              </button>
                            </div>
                            {editVNewPass.length > 0 && (
                              <PasswordStrengthChecklist
                                password={editVNewPass}
                                username={u.username}
                                email={u.email}
                                locale={locale}
                              />
                            )}
                          </div>

                          {currentUserRequiresTotp && (
                            <label className="block space-y-1">
                              <span className="font-medium text-ink">
                                {t('আপনার অ্যাডমিন 2FA কোড (পাসওয়ার্ড/2FA রিসেটের জন্য) *', 'Your Admin 2FA Code (required for security actions) *')}
                              </span>
                              <input
                                ref={adminTotpInputRef}
                                inputMode="numeric"
                                autoComplete="one-time-code"
                                className={cn(inputCls, 'font-mono')}
                                value={editVAdminTotp}
                                onChange={(e) => {
                                  setEditVAdminTotp(e.target.value);
                                  setEditVPassError('');
                                }}
                                placeholder="123456"
                              />
                            </label>
                          )}

                          <div className="flex flex-wrap gap-2 rounded-[var(--radius-sm)] border border-border bg-surface/60 p-2 text-[11px] text-ink">
                            <Badge status="warning">
                              {t('পরবর্তী লগইনে পাসওয়ার্ড বদল বাধ্যতামূলক', 'Must change password on next login')}
                            </Badge>
                            <Badge status="info">
                              {t('2FA বাধ্যতামূলক থাকবে & সব পুরনো সেশন বাতিল হবে', '2FA stays mandatory & active sessions revoked')}
                            </Badge>
                          </div>

                          {editVPassError && (
                            <p className="text-[11px] font-medium text-danger">{editVPassError}</p>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap gap-1.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                isLoading={busyAction === `temp-vuser-${u.userId}`}
                                onClick={async () => {
                                  setEditVPassError('');
                                  if (currentUserRequiresTotp && editVAdminTotp.trim().length < 6) {
                                    setEditVPassError(
                                      t('টেম্প পাসওয়ার্ড তৈরি করতে আগে আপনার ৬-ডিজিট অ্যাডমিন 2FA কোড দিন।', 'Enter your 6-digit Admin 2FA code above to generate a temp password.')
                                    );
                                    adminTotpInputRef.current?.focus();
                                    return;
                                  }
                                  const res = await onPostControl(
                                    `temp-vuser-${u.userId}`,
                                    {
                                      operation: 'reset_vendor_security',
                                      vendorId: vendor.profile.vendorId,
                                      targetUserId: u.userId,
                                      action: 'reset_password',
                                      adminTotpCode: editVAdminTotp.trim(),
                                    },
                                    {
                                      bn: `@${u.username}-এর ১-কালীন টেম্প পাসওয়ার্ড তৈরি হয়েছে।`,
                                      en: `One-time temporary password created for @${u.username}.`,
                                    }
                                  );
                                  if (res && typeof res.oneTimeTempPassword === 'string') {
                                    setVendorTempCredential({
                                      username: u.username,
                                      tempPassword: res.oneTimeTempPassword,
                                    });
                                    setEditVAdminTotp('');
                                  }
                                }}
                              >
                                {t('১-কালীন টেম্প পাস তৈরি', '1-Time Temp Pass')}
                              </Button>
                              {u.totpEnrolled && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  isLoading={busyAction === `2fa-vuser-${u.userId}`}
                                  onClick={async () => {
                                    setEditVPassError('');
                                    if (currentUserRequiresTotp && editVAdminTotp.trim().length < 6) {
                                      setEditVPassError(
                                        t('ভেন্ডরের 2FA রিসেট করতে আগে আপনার ৬-ডিজিট অ্যাডমিন 2FA কোড দিন।', 'Enter your 6-digit Admin 2FA code above to reset vendor 2FA.')
                                      );
                                      adminTotpInputRef.current?.focus();
                                      return;
                                    }
                                    const res = await onPostControl(
                                      `2fa-vuser-${u.userId}`,
                                      {
                                        operation: 'reset_vendor_security',
                                        vendorId: vendor.profile.vendorId,
                                        targetUserId: u.userId,
                                        action: 'reset_2fa',
                                        adminTotpCode: editVAdminTotp.trim(),
                                      },
                                      {
                                        bn: `@${u.username}-এর 2FA রিসেট হয়েছে — পরবর্তী লগইনে নতুন করে সেটআপ করতে হবে।`,
                                        en: `2FA reset for @${u.username} — vendor must re-enroll on next login.`,
                                      }
                                    );
                                    if (res) {
                                      setEditVAdminTotp('');
                                    }
                                  }}
                                >
                                  {t('2FA রিসেট', 'Reset 2FA')}
                                </Button>
                              )}
                            </div>
                            <Button
                              type="submit"
                              variant="primary"
                              size="sm"
                              isLoading={busyAction === `pass-vuser-${u.userId}`}
                            >
                              {t('পাসওয়ার্ড সেট করুন', 'Set Custom Password')}
                            </Button>
                          </div>
                        </form>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* TAB B: SERVER-ENFORCED PORTAL PERMISSIONS */}
      {activeTab === 'permissions' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted">
              {t(
                'বন্ধ রাখা সুবিধা ভেন্ডর প্যানেলে সার্ভার-সাইড থেকে ব্লক থাকবে — শুধু বাটন লুকানো নয়।',
                'Disabled capabilities are strictly enforced server-side on /api/vendor/*.'
              )}
            </p>
            <FunctionInfoBadge
              locale={locale}
              titleBn="ভেন্ডর পোর্টাল অনুমতি সুইচ (চালু / বন্ধ)"
              titleEn="Vendor Portal Permission Switches (On / Off)"
              descriptionBn="ভেন্ডর তার নিজস্ব প্যানেলে (/vendor) লগইন করে কী কী কাজ করতে পারবে বা দেখতে পারবে তা এখানকার প্রতিটি সুইচ দিয়ে নিয়ন্ত্রণ করা হয়।"
              descriptionEn="Controls exactly which actions and views this vendor can access inside the Vendor Portal (/vendor)."
              whereItWorksBn="ভেন্ডর ৩৬০° প্রোফাইল ড্রয়ারের 'পোর্টাল অনুমতি' ট্যাবে এবং সার্ভারের `/api/vendor/*` সিকিউরিটি গার্ডে সরাসরি কাজ করে।"
              whereItWorksEn="Operates in the Vendor 360° Profile Drawer under 'Permissions' and enforces server-side guards on `/api/vendor/*`."
              onOffBehaviorBn="• যেকোনো অপশন 'চালু (On)' রাখলে ভেন্ডর সেই কাজটি করতে পারবে (যেমন: নতুন পণ্য যোগ, স্টক পাঠানো, পেআউট অনুরোধ)। • 'বন্ধ (Off)' করে 'অনুমতি সংরক্ষণ করুন' চাপলে ভেন্ডর প্যানেল ও সার্ভার দুই জায়গা থেকেই সেই ফিচারটি সাথে সাথে লক হয়ে যাবে।"
              onOffBehaviorEn="• Setting an option to 'On' enables that capability for the vendor (e.g. product creation, stock dispatch, payout request). • Setting it to 'Off' and clicking 'Save Permissions' immediately blocks the feature on both UI and server."
              impactBn="ভেন্ডরের অ্যাক্সেস কন্ট্রোল ও প্ল্যাটফর্মের আর্থিক নিরাপত্তা ১০০% নিশ্চিত করে।"
              impactEn="Enforces strict per-vendor access control and financial safety."
            />
          </div>

          {!capDraft || !controlSnapshot ? (
            <EmptyState
              title={t('অনুমতি ডেটা লোড হয়নি', 'Permissions unavailable')}
              description={t(
                'ভেন্ডর কন্ট্রোল ডেটা রিফ্রেশ করে আবার চেষ্টা করুন।',
                'Refresh the Vendors workspace to load portal permissions.'
              )}
            />
          ) : (
            <>
              <ul className="divide-y divide-border rounded-[var(--radius-md)] border border-border bg-bg">
                {booleanCapKeys.map((key) => {
                  const meta = controlSnapshot.capabilityLabels.find((l) => l.key === key);
                  if (!meta) return null;
                  const enabled = capDraft[key] === true;
                  return (
                    <li
                      key={key}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-ink">
                          {t(meta.labelBn, meta.labelEn)}
                        </p>
                        <p className="text-[11px] text-muted">{t(meta.hintBn, meta.hintEn)}</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        aria-label={t(meta.labelBn, meta.labelEn)}
                        onClick={() =>
                          setCapDraft((curr) =>
                            curr ? { ...curr, [key]: !curr[key] } : curr
                          )
                        }
                        className={cn(
                          'inline-flex min-h-[36px] min-w-[68px] shrink-0 items-center justify-center gap-1 rounded-[var(--radius-sm)] border px-2.5 text-[11px] font-semibold cursor-pointer transition-colors',
                          enabled
                            ? 'border-success/60 bg-success/5 text-success-ink'
                            : 'border-danger/60 bg-danger/5 text-danger'
                        )}
                      >
                        {enabled ? t('চালু', 'On') : t('বন্ধ', 'Off')}
                      </button>
                    </li>
                  );
                })}
              </ul>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs font-medium">
                  <span>{t('সর্বোচ্চ সক্রিয় পণ্য (০ = সীমাহীন)', 'Max Active Products (0 = unlimited)')}</span>
                  <input
                    className={cn(inputCls, 'font-mono')}
                    inputMode="numeric"
                    value={maxProducts}
                    onChange={(e) => setMaxProducts(e.target.value.replace(/\D/g, ''))}
                  />
                </label>
                <label className="space-y-1 text-xs font-medium">
                  <span>{t('ভেন্ডরকে দেখানো নোট (ঐচ্ছিক)', 'Vendor Notice (optional)')}</span>
                  <input
                    className={inputCls}
                    value={restrictionNote}
                    onChange={(e) => setRestrictionNote(e.target.value)}
                    placeholder={t(
                      'যেমন: KYC যাচাই সম্পন্ন না হওয়া পর্যন্ত পেআউট বন্ধ',
                      'e.g. Payouts paused pending KYC review'
                    )}
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  isLoading={busyAction === 'save-caps'}
                  onClick={() =>
                    void onPostControl(
                      'save-caps',
                      {
                        operation: 'set_capabilities',
                        vendorId: vendor.profile.vendorId,
                        capabilities: {
                          ...capDraft,
                          maxActiveProducts: Number(maxProducts) || 0,
                        },
                        restrictionNoteBn: restrictionNote.trim() || undefined,
                      },
                      { bn: 'ভেন্ডর পোর্টালের অনুমতি আপডেট হয়েছে।', en: 'Vendor portal permissions saved.' }
                    )
                  }
                  leftIcon={<KeyRound className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  {t('অনুমতি সংরক্ষণ করুন', 'Save Permissions')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  isLoading={busyAction === 'reset-caps'}
                  onClick={() =>
                    void onPostControl(
                      'reset-caps',
                      { operation: 'reset_capabilities', vendorId: vendor.profile.vendorId },
                      { bn: 'ডিফল্ট অনুমতিতে ফিরিয়ে নেওয়া হয়েছে।', en: 'Reset to default permissions.' }
                    )
                  }
                >
                  {t('ডিফল্টে ফেরান', 'Reset to Default')}
                </Button>
              </div>

              {/* Server-Enforced Portal Section Visibility Switches */}
              {visDraft && (controlSnapshot.visibilityLabels ?? []).length > 0 && (
                <div className="space-y-3 border-t border-border pt-4">
                  <div>
                    <h4 className="text-xs font-bold text-ink">
                      {t(
                        'পোর্টাল দৃশ্যমানতা সুইচ (সার্ভার-নিয়ন্ত্রিত Visibility)',
                        'Portal Visibility Switches (Server-Enforced)'
                      )}
                    </h4>
                    <p className="mt-0.5 text-[11px] text-muted">
                      {t(
                        'যেকোনো সেকশন বন্ধ করলে ভেন্ডর পোর্টাল ও API থেকে ওই ডেটা সম্পূর্ণ লুকানো থাকবে।',
                        'Turning off a section hides and redacts that data from the vendor portal and API.'
                      )}
                    </p>
                  </div>

                  <ul className="divide-y divide-border rounded-[var(--radius-md)] border border-border bg-bg">
                    {(controlSnapshot.visibilityLabels ?? []).map((meta) => {
                      const enabled = visDraft[meta.key] !== false;
                      return (
                        <li
                          key={meta.key}
                          className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-ink">
                              {t(meta.labelBn, meta.labelEn)}
                            </p>
                            <p className="text-[11px] text-muted">{t(meta.hintBn, meta.hintEn)}</p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={enabled}
                            aria-label={t(meta.labelBn, meta.labelEn)}
                            onClick={() =>
                              setVisDraft((curr) =>
                                curr ? { ...curr, [meta.key]: !enabled } : curr
                              )
                            }
                            className={cn(
                              'inline-flex min-h-[36px] min-w-[68px] shrink-0 items-center justify-center gap-1 rounded-[var(--radius-sm)] border px-2.5 text-[11px] font-semibold cursor-pointer transition-colors',
                              enabled
                                ? 'border-success/60 bg-success/5 text-success-ink'
                                : 'border-danger/60 bg-danger/5 text-danger'
                            )}
                          >
                            {enabled ? t('দৃশ্যমান', 'Visible') : t('লুকানো', 'Hidden')}
                          </button>
                        </li>
                      );
                    })}
                  </ul>

                  <div>
                    <Button
                      variant="primary"
                      size="sm"
                      isLoading={busyAction === 'save-visibility'}
                      onClick={() =>
                        void onPostControl(
                          'save-visibility',
                          {
                            operation: 'set_visibility',
                            vendorId: vendor.profile.vendorId,
                            visibility: visDraft,
                          },
                          {
                            bn: 'ভেন্ডর পোর্টালের দৃশ্যমানতা সংরক্ষিত হয়েছে।',
                            en: 'Vendor portal visibility settings saved.',
                          }
                        )
                      }
                      leftIcon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
                    >
                      {t('দৃশ্যমানতা সংরক্ষণ করুন', 'Save Visibility')}
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB C: PRODUCTS & CONSIGNMENT STOCK INTAKE HISTORY */}
      {activeTab === 'ledger_supply' && (
        <div className="space-y-4">
          {isSuperAdmin && (
            <VendorEscrowReleaseForm
              key={vendor.profile.vendorId}
              vendorId={vendor.profile.vendorId}
              locale={locale}
              ledgerEntries={ledger}
              diagnosticsItems={lockedEscrowDiagnostics}
              busy={busyAction !== null}
              currentUserRequiresTotp={currentUserRequiresTotp}
              postWorkspace={async (body, message) =>
                Boolean(await onPostWorkspace('release-vendor-escrow', body, message))}
              onOpenOrderDetails={onOpenOrderDetails}
            />
          )}
          <VendorLedgerSupplyPanel
            locale={locale}
            vendors={[{ profile: vendor.profile, balance: vendor.balance }]}
            ledgerEntries={ledger}
            payoutRequests={payouts}
            lots={lots}
            variant="vendor"
            vendorId={vendor.profile.vendorId}
            onViewPayouts={isSuperAdmin ? () => onOpenPayouts('register') : undefined}
          />
        </div>
      )}

      {activeTab === 'products_stock' && (
        <div className="space-y-5">
          {/* Supplied Products */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-semibold text-ink">
                {t(`সরবরাহকৃত পণ্য (${products.length})`, `Supplied Products (${products.length})`)}
              </h4>
              <div className="flex items-center gap-2">
                {products.length > 0 && (
                  <Button
                    variant={showProfileIntake ? 'secondary' : 'primary'}
                    size="sm"
                    onClick={() => setShowProfileIntake((v) => !v)}
                    leftIcon={<PackagePlus className="h-3.5 w-3.5" aria-hidden="true" />}
                  >
                    {t('স্টক রিসিভ এন্ট্রি', 'Receive Stock')}
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={onOpenProductStudio}
                  leftIcon={<Package className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  {t('প্রোডাক্ট স্টুডিও', 'Product Studio')}
                </Button>
              </div>
            </div>

            {showProfileIntake && intakeOptions.length > 0 && (
              <AdminStockIntakeForm
                locale={locale}
                isSuperAdmin={isSuperAdmin}
                productVariants={intakeOptions}
                busy={busyAction === 'profile-stock-intake'}
                onSubmit={async (payload) => {
                  const res = await onPostWorkspace(
                    'profile-stock-intake',
                    { operation: 'record_admin_consignment_intake', ...payload },
                    t('স্টক গ্রহণ সম্পন্ন ও ইতিহাসে যুক্ত হয়েছে।', 'Stock received and recorded.')
                  );
                  if (res) setShowProfileIntake(false);
                }}
              />
            )}

            {products.length === 0 ? (
              <EmptyState
                title={t('কোনো পণ্য যুক্ত নেই', 'No products linked')}
                description={t(
                  'প্রোডাক্ট স্টুডিও থেকে এই ভেন্ডরের পণ্য যুক্ত করুন।',
                  'Link products to this vendor in Product Studio.'
                )}
              />
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label={t('ভেন্ডরের সংযুক্ত পণ্যের টেবিল', 'Vendor linked products table')}
                className="overflow-x-auto rounded-[var(--radius-md)] border border-border bg-bg"
              >
                <table className="w-full min-w-[560px] border-collapse text-left text-xs">
                <caption className="sr-only">{t('পণ্য ও স্টক', 'Products and stock')}</caption>
                  <thead>
                    <tr className="border-b border-border bg-surface/60 text-[11px] font-semibold text-muted">
                      <th scope="col" className="py-2 px-3">{t('পণ্য ও SKU', 'Product & SKU')}</th>
                      <th scope="col" className="py-2 px-2.5 text-right">{t('স্টক', 'Stock')}</th>
                      <th scope="col" className="py-2 px-2.5 text-right">{t('৩০ দিনে বিক্রি', '30d Sold')}</th>
                      <th scope="col" className="py-2 px-2.5 text-right">{t('প্রদেয়', 'Payable')}</th>
                      <th scope="col" className="py-2 px-2.5 text-right">{t('বিক্রয় মূল্য', 'Sale')}</th>
                      <th scope="col" className="py-2 px-3 text-right">{t('মার্জিন', 'Margin')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {products.map((p) => (
                      <tr key={p.variantId}>
                        <td className="py-2 px-3">
                          <p className="font-medium text-ink">
                            {localizedField(p, 'productNameBn', locale)}
                          </p>
                          <p className="text-[11px] text-muted">
                            {localizedField(p, 'variantTitleBn', locale)} ·{' '}
                            <span className="font-mono">{p.publicSku}</span>
                          </p>
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono tabular-nums text-ink">
                          {p.stockAvailable}
                          {p.isLowStock && (
                            <span className="ml-1 text-[10px] text-danger">!</span>
                          )}
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono tabular-nums text-muted">
                          {p.soldLast30Days}
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono tabular-nums text-ink">
                          {p.supplierPayablePoisha !== undefined
                            ? money(p.supplierPayablePoisha)
                            : '—'}
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono tabular-nums text-ink">
                          {money(p.salePricePoisha)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-success">
                          {p.platformMarginPoisha !== undefined
                            ? money(p.platformMarginPoisha)
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Consignment Stock Intake History */}
          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold text-ink">
              {t(
                `পণ্য সরবরাহ ও স্টক চালান ইতিহাস (${lots.length})`,
                `Stock Supply & Challan History (${lots.length})`
              )}
            </h4>
            {lots.length === 0 ? (
              <p className="rounded-[var(--radius-md)] border border-border bg-surface/40 p-3 text-xs text-muted">
                {t(
                  'এই ভেন্ডরের কোনো স্টক চালান এখনো রেকর্ড হয়নি।',
                  'No consignment stock deliveries recorded for this vendor yet.'
                )}
              </p>
            ) : (
              <div className="divide-y divide-border rounded-[var(--radius-md)] border border-border bg-bg">
                {lots.map((lot) => (
                  <div key={lot.lotId} className="p-3 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-ink">
                        {localizedField(lot, 'productNameBn', locale)} ({lot.publicSku})
                      </span>
                      <Badge
                        status={
                          lot.status === 'approved_stocked'
                            ? 'success'
                            : lot.status === 'rejected'
                              ? 'danger'
                              : 'warning'
                        }
                      >
                        {lot.status === 'approved_stocked'
                          ? t('গৃহীত', 'Accepted')
                          : lot.status === 'rejected'
                            ? t('বাতিল', 'Rejected')
                            : t('QC বাকি', 'Pending QC')}
                      </Badge>
                    </div>
                    <p className="font-mono text-[11px] text-muted tabular-nums">
                      {lot.lotCode} · {t('চালান', 'Challan')} {lot.challanRef} · {t('পাঠানো', 'Sent')}{' '}
                      {lot.dispatchedQty}
                      {lot.qcAcceptedQty !== null
                        ? ` · ${t('গৃহীত', 'Acc')} ${lot.qcAcceptedQty}`
                        : ''}
                      {lot.unitSupplierCostPoisha
                        ? ` · ${money(lot.unitSupplierCostPoisha)}/pc`
                        : ''}
                      {' · '}
                      {fmtDate(lot.dispatchedAt ?? lot.createdAt, locale)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB D: LINKED ORDERS, PARCELS & PAYOUT HISTORY */}
      {activeTab === 'orders_payouts' && (
        <div className="space-y-5">
          {/* Payout History */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-semibold text-ink">
                {t(`পেআউট ও পরিশোধ ইতিহাস (${payouts.length})`, `Payout History (${payouts.length})`)}
              </h4>
              {isSuperAdmin && <Button variant="outline" size="sm" onClick={() => onOpenPayouts('register')}>
                {t('পেআউট রেজিস্টারে দেখুন', 'Open in Payout Register')}
              </Button>}
            </div>
            {payouts.length === 0 ? (
              <p className="rounded-[var(--radius-md)] border border-border bg-surface/40 p-3 text-xs text-muted">
                {t('এখনো কোনো পেআউট হয়নি।', 'No payouts recorded yet.')}
              </p>
            ) : (
              <div className="divide-y divide-border rounded-[var(--radius-md)] border border-border bg-bg">
                {payouts.map((p) => (
                  <div
                    key={p.payoutId}
                    className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs"
                  >
                    <div>
                      <p className="font-mono font-semibold text-ink">
                        {p.payoutId} · {p.payoutMethodBn}
                      </p>
                      <p className="text-[11px] text-muted">
                        {fmtDateTime(p.requestedAt, locale)}
                        {p.paymentTrxId ? ` · TrxID: ${p.paymentTrxId}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge
                        status={
                          p.status === 'paid'
                            ? 'success'
                            : p.status === 'rejected'
                              ? 'danger'
                              : p.status === 'approved'
                                ? 'info'
                                : 'warning'
                        }
                      >
                        {p.status}
                      </Badge>
                      <span className="font-mono font-bold tabular-nums text-ink">
                        {money(p.requestedAmountPoisha)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Linked Orders */}
          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold text-ink">
              {t(
                `সংশ্লিষ্ট কাস্টমার অর্ডার (${vendorOrders.length}) ও পার্সেল (${vendorParcels.length})`,
                `Linked Customer Orders (${vendorOrders.length}) & Parcels (${vendorParcels.length})`
              )}
            </h4>
            {vendorOrders.length === 0 ? (
              <p className="rounded-[var(--radius-md)] border border-border bg-surface/40 p-3 text-xs text-muted">
                {t('এই ভেন্ডরের পণ্যে এখনো কোনো অর্ডার নেই।', 'No customer orders for this vendor yet.')}
              </p>
            ) : (
              <div className="divide-y divide-border rounded-[var(--radius-md)] border border-border bg-bg">
                {vendorOrders.slice(0, 20).map((ord) => (
                  <button
                    key={ord.orderNo}
                    type="button"
                    onClick={() => ord.orderNo && onOpenOrderDetails(ord.orderNo)}
                    className="flex w-full items-center justify-between gap-2 p-3 text-left text-xs transition-colors hover:bg-surface/60 cursor-pointer"
                  >
                    <div>
                      <p className="font-mono font-semibold text-ink">{ord.orderNo}</p>
                      <p className="text-[11px] text-muted">
                        {ord.customerName} · {fmtDate(ord.createdAt, locale)}
                        {ord.trackingCode ? ` · ${ord.trackingCode}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge status="neutral">{ord.status ?? '—'}</Badge>
                      <span className="font-mono font-semibold tabular-nums text-ink">
                        {money(ord.totalPayablePoisha ?? 0)}
                      </span>
                      <ArrowUpRight className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Recent Ledger Entries */}
          <div className="space-y-2">
            <h4 className="text-xs font-semibold text-ink">
              {t(`সাম্প্রতিক লেজার এন্ট্রি (${ledger.length})`, `Recent Ledger Entries (${ledger.length})`)}
            </h4>
            {ledger.length === 0 ? (
              <p className="rounded-[var(--radius-md)] border border-border bg-surface/40 p-3 text-xs text-muted">
                {t('কোনো লেজার এন্ট্রি নেই।', 'No ledger entries yet.')}
              </p>
            ) : (
              <div className="divide-y divide-border rounded-[var(--radius-md)] border border-border bg-bg">
                {ledger.slice(0, 8).map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-ink">{entry.descriptionBn}</p>
                      <p className="font-mono text-[10px] text-muted">
                        {entry.escrowBucket} · {entry.orderNo ?? entry.id} ·{' '}
                        {fmtDate(entry.createdAt, locale)}
                      </p>
                    </div>
                    <span
                      className={cn(
                        'font-mono font-semibold tabular-nums shrink-0',
                        entry.amountPoisha >= 0 ? 'text-success' : 'text-danger'
                      )}
                    >
                      {entry.amountPoisha >= 0 ? '+' : ''}
                      {money(entry.amountPoisha)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB F: PER-PRODUCT COMMISSION HISTORY */}
      {activeTab === 'commissions' && isSuperAdmin && (
        <VendorCommissionPanel locale={locale} vendorId={vendor.profile.vendorId} />
      )}

      {/* TAB E: 15-QUESTION CONTRACT & KYC */}
      {activeTab === 'kyc_onboarding' && (
        <div className="space-y-4">
          <VendorContractEditor
            locale={locale}
            isSuperAdmin={isSuperAdmin}
            vendor={vendor}
            busyAction={busyAction}
            onSaveAnswers={async (answers15, noteBn) => {
              const res = await onPostWorkspace(
                'save-onboarding-answers',
                {
                  operation: 'update_onboarding_answers',
                  vendorId: vendor.profile.vendorId,
                  answers15,
                  replace: true,
                  noteBn,
                },
                t('অনবোর্ডিং উত্তর সংরক্ষণ হয়েছে।', 'Onboarding answers saved.')
              );
              return Boolean(res);
            }}
          />

          {/*
            KYC is reference-only by design: the admin verifies the physical papers and records
            what was seen. Nothing is uploaded, so there is no second upload UI to keep in sync
            and no personal document bytes in storage.
          */}
          <VendorKycReferencePanel
            locale={locale}
            isSuperAdmin={isSuperAdmin}
            vendorId={vendor.profile.vendorId}
            busyAction={busyAction}
            onRecord={async (payload) => {
              const res = await onPostWorkspace(
                'record-kyc',
                { ...payload, vendorId: vendor.profile.vendorId },
                t('KYC নথির রেফারেন্স রেকর্ড হয়েছে।', 'KYC document reference recorded.')
              );
              return Boolean(res);
            }}
          />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// VENDOR CONTRACT EDITOR — the admin's single editor for the 15-question agreement
// ---------------------------------------------------------------------------

/**
 * The agreement is admin-owned data, not a vendor self-service form.
 *
 * Before: answers could be typed in three different places (quick create, the 15Q create sheet,
 * the vendor portal) with two different question lists, so a saved profile could be "complete"
 * in one screen and permanently blocked in another. Now: one editor, one question list, one
 * write path (`update_onboarding_answers`), and the vendor only ever reads the result.
 */
function VendorContractEditor({
  locale,
  isSuperAdmin,
  vendor,
  busyAction,
  onSaveAnswers,
}: {
  locale: 'bn' | 'en';
  isSuperAdmin: boolean;
  vendor: UnifiedVendorRow;
  busyAction: string | null;
  onSaveAnswers: (answers15: Record<string, string>, noteBn?: string) => Promise<boolean>;
}) {
  const bn = locale === 'bn';
  const t = (b: string, e: string) => (bn ? b : e);

  const savedAnswers = vendor.profile.onboardingAnswers15 ?? {};
  const [draft, setDraft] = React.useState<Record<string, string>>({});
  const [noteBn, setNoteBn] = React.useState('');
  const [editing, setEditing] = React.useState(false);

  // Re-seed whenever the drawer switches vendor so one vendor's answers can never be
  // submitted against another.
  const vendorId = vendor.profile.vendorId;
  React.useEffect(() => {
    setDraft({ ...savedAnswers });
    setNoteBn('');
    setEditing(false);
  }, [vendorId]);

  const answered = ONBOARDING_15Q.filter(
    (q) => (savedAnswers[q.key] ?? '').trim().length >= 2
  ).length;
  const total = ONBOARDING_15Q.length;
  const complete = answered === total;
  const dirty = ONBOARDING_15Q.some(
    (q) => (draft[q.key] ?? '').trim() !== (savedAnswers[q.key] ?? '').trim()
  );

  return (
    <Card surface="bg" padding="md" className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-ink">
            {t('কনসাইনমেন্ট চুক্তি — ১৫টি প্রশ্ন', 'Consignment contract — 15 questions')}
          </h3>
          <p className="mt-0.5 text-[11px] text-muted">
            {t(
              'এই উত্তরগুলোই ভেন্ডর তার প্রোফাইলে পড়তে পাবে। ভেন্ডর নিজে বদলাতে পারে না; শুধু আপনি (সুপার অ্যাডমিন) সম্পাদনা করতে পারেন।',
              'These answers are what the vendor reads on their profile. The vendor cannot edit them; only a super admin can.'
            )}
          </p>
        </div>
        <span
          className={cn(
            'rounded-full border px-2.5 py-1 font-mono text-[11px] font-bold tabular-nums',
            complete
              ? 'border-success/35 bg-success/10 text-success-ink'
              : 'border-warning/35 bg-warning/10 text-warning-ink'
          )}
        >
          {answered}/{total}
        </span>
      </div>

      {!complete && (
        <p className="rounded-[var(--radius-md)] border border-warning/40 bg-warning/10 px-3 py-2 text-[11px] text-ink">
          {t(
            'উত্তর অসম্পূর্ণ — ভেন্ডরকে সক্রিয় (Active) করা যাবে না যতক্ষণ ১৫টি উত্তরই না থাকে।',
            'Answers incomplete — the vendor cannot be activated until all 15 are answered.'
          )}
        </p>
      )}

      {!editing ? (
        <>
          <dl className="divide-y divide-border rounded-[var(--radius-md)] border border-border bg-surface">
            {ONBOARDING_15Q.map((q, index) => (
              <div key={q.key} className="p-3">
                <dt className="text-[11px] font-medium text-muted">
                  <span className="font-mono">{String(index + 1).padStart(2, '0')}</span>{' '}
                  {q.questionBn}
                </dt>
                <dd className={cn('mt-0.5 text-xs', (savedAnswers[q.key] ?? '').trim() ? 'text-ink' : 'text-muted italic')}>
                  {(savedAnswers[q.key] ?? '').trim() || t('উত্তর দেওয়া হয়নি', 'Not answered')}
                </dd>
              </div>
            ))}
          </dl>
          {isSuperAdmin && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setEditing(true)}
              leftIcon={<Edit3 className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              {t('উত্তর সম্পাদনা করুন', 'Edit answers')}
            </Button>
          )}
        </>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await onSaveAnswers(
              Object.fromEntries(
                ONBOARDING_15Q.map((q) => [q.key, (draft[q.key] ?? '').trim()])
              ),
              noteBn.trim() || undefined
            );
            if (ok) setEditing(false);
          }}
          className="space-y-2.5"
        >
          <ol className="space-y-2">
            {ONBOARDING_15Q.map((q, index) => (
              <li key={q.key}>
                <label className="block space-y-1 text-xs">
                  <span className="text-[11px] font-medium text-ink">
                    <span className="font-mono text-muted">{String(index + 1).padStart(2, '0')}</span>{' '}
                    {q.questionBn}
                  </span>
                  <input
                    className={inputCls}
                    value={draft[q.key] ?? ''}
                    onChange={(e) => setDraft((prev) => ({ ...prev, [q.key]: e.target.value }))}
                    placeholder={q.placeholderBn}
                    minLength={2}
                    maxLength={1000}
                    required
                  />
                </label>
              </li>
            ))}
          </ol>
          <label className="block space-y-1 text-xs">
            <span className="text-[11px] font-medium text-muted">
              {t('পরিবর্তনের কারণ (অডিট লগে যাবে)', 'Reason for the change (goes to the audit log)')}
            </span>
            <input
              className={inputCls}
              value={noteBn}
              onChange={(e) => setNoteBn(e.target.value)}
              maxLength={400}
              placeholder={t('যেমন: ভেন্ডরের দেওয়া ট্রেড লাইসেন্স নম্বর সংশোধন', 'e.g. corrected trade licence number')}
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="submit"
              variant="primary"
              size="sm"
              isLoading={busyAction === 'save-onboarding-answers'}
              disabled={!dirty}
              leftIcon={<Save className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              {t('উত্তর সংরক্ষণ করুন', 'Save answers')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setDraft({ ...savedAnswers });
                setNoteBn('');
                setEditing(false);
              }}
            >
              {t('বাতিল', 'Cancel')}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// VENDOR KYC REFERENCE PANEL — record what the admin verified, no upload
// ---------------------------------------------------------------------------

/**
 * KYC without file uploads.
 *
 * The vendor ships nothing: the admin looks at the physical NID / trade licence, types the
 * reference number, and that becomes the reviewed KYC record. This replaces the old admin
 * screen that only mirrored the vendor upload form (and therefore always looked empty for a
 * vendor onboarded by an admin).
 */
function VendorKycReferencePanel({
  locale,
  isSuperAdmin,
  vendorId,
  busyAction,
  onRecord,
}: {
  locale: 'bn' | 'en';
  isSuperAdmin: boolean;
  vendorId: string;
  busyAction: string | null;
  onRecord: (payload: { category: string; reference: string; note?: string }) => Promise<boolean>;
}) {
  const bn = locale === 'bn';
  const t = (b: string, e: string) => (bn ? b : e);

  const [category, setCategory] = React.useState('identity');
  const [reference, setReference] = React.useState('');
  const [note, setNote] = React.useState('');

  const categories = [
    { key: 'identity', label: t('পরিচয়পত্র (NID/পাসপোর্ট)', 'Identity (NID / passport)') },
    { key: 'business', label: t('ট্রেড লাইসেন্স / TIN', 'Trade licence / TIN') },
    { key: 'other', label: t('অন্যান্য', 'Other') },
  ];

  return (
    <Card surface="bg" padding="md" className="space-y-3">
      <div>
        <h3 className="text-sm font-bold text-ink">{t('KYC যাচাই', 'KYC verification')}</h3>
        <p className="mt-0.5 text-[11px] text-muted">
          {t(
            'কোনো নথি আপলোড করতে হবে না। ভেন্ডরের কাগজ হাতে দেখে রেফারেন্স নম্বরটি লিখে রেকর্ড করুন — ব্যক্তিগত নথি স্টোরেজে থাকবে না, শুধু কে কী যাচাই করেছে তার অডিট থাকবে।',
            'No uploads. Inspect the papers and log the reference number — no personal documents are stored, only the audit of what was verified.'
          )}
        </p>
      </div>

      {isSuperAdmin && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (reference.trim().length < 4) return;
            const ok = await onRecord({ category, reference: reference.trim(), note: note.trim() || undefined });
            if (ok) {
              setReference('');
              setNote('');
            }
          }}
          className="grid gap-2.5 sm:grid-cols-2"
        >
          <label className="space-y-1 text-xs">
            <span className="font-medium text-ink">{t('নথির ধরন', 'Document type')}</span>
            <select
              className={inputCls}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {categories.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs">
            <span className="font-medium text-ink">{t('রেফারেন্স নম্বর *', 'Reference number *')}</span>
            <input
              className={cn(inputCls, 'font-mono')}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              minLength={4}
              maxLength={120}
              required
              placeholder="1992269000123"
            />
          </label>
          <label className="space-y-1 text-xs sm:col-span-2">
            <span className="font-medium text-muted">{t('নোট (ঐচ্ছিক)', 'Note (optional)')}</span>
            <input
              className={inputCls}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={400}
              placeholder={t('যেমন: মূল কপি দেখা হয়েছে, নাম মিলেছে', 'e.g. original seen, name matches')}
            />
          </label>
          <div className="sm:col-span-2">
            <Button
              type="submit"
              variant="primary"
              size="sm"
              isLoading={busyAction === 'record-kyc'}
              leftIcon={<ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              {t('যাচাই রেকর্ড করুন', 'Record verification')}
            </Button>
          </div>
        </form>
      )}

      {/* The record list (read-only) lives in the shared KycPanel, scoped to this vendor by the
          admin route's authorisation rule — one renderer, not two. */}
      <div className="border-t border-border pt-3">
        <KycPanel locale={locale} mode="admin" vendorId={vendorId} compact />
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// ADMIN STOCK RECEIVING INTAKE FORM (Reusable in Queue & 360° Profile)
// ---------------------------------------------------------------------------

export function AdminStockIntakeForm({
  locale,
  isSuperAdmin = false,
  productVariants,
  busy,
  onSubmit,
}: {
  locale: 'bn' | 'en';
  isSuperAdmin?: boolean;
  productVariants: StockIntakeVariantDTO[];
  busy: boolean;
  onSubmit: (payload: {
    variantId: string;
    dispatchedQty: number;
    qcRejectedQty: number;
    unitSupplierCostPoisha?: number;
    challanRef: string;
    dispatchedAt?: string;
    receivedAt?: string;
    qcProofUrl?: string;
    noteBn: string;
  }) => Promise<void>;
}) {
  const bn = locale === 'bn';
  const t = (b: string, e: string) => (bn ? b : e);

  const [variantId, setVariantId] = React.useState(productVariants[0]?.variantId ?? '');
  const [sentQty, setSentQty] = React.useState('10');
  const [rejectedQty, setRejectedQty] = React.useState('0');
  const [unitCostBdt, setUnitCostBdt] = React.useState(
    typeof productVariants[0]?.supplierCostPoisha === 'number'
      ? String(Math.round(productVariants[0].supplierCostPoisha / 100))
      : ''
  );
  const [challanRef, setChallanRef] = React.useState(`CH-${new Date().toISOString().slice(0, 10)}`);
  const [dispatchedAt, setDispatchedAt] = React.useState(() => new Date().toISOString().slice(0, 16));
  const [receivedAt, setReceivedAt] = React.useState(() => new Date().toISOString().slice(0, 16));
  const [proofUrl, setProofUrl] = React.useState('');
  const [noteBn, setNoteBn] = React.useState(
    t('কনসাইনমেন্ট স্টক চালান গুদামে গৃহীত।', 'Consignment stock received at warehouse.')
  );

  const accepted = Math.max(0, (Number(sentQty) || 0) - (Number(rejectedQty) || 0));

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!variantId) return;
        const unitCostPoisha = Math.round((Number(unitCostBdt) || 0) * 100);
        await onSubmit({
          variantId,
          dispatchedQty: Math.max(1, Number(sentQty) || 1),
          qcRejectedQty: Math.max(0, Number(rejectedQty) || 0),
          unitSupplierCostPoisha: unitCostPoisha >= 100 ? unitCostPoisha : undefined,
          challanRef: challanRef.trim(),
          dispatchedAt: dispatchedAt ? new Date(dispatchedAt).toISOString() : undefined,
          receivedAt: receivedAt ? new Date(receivedAt).toISOString() : undefined,
          qcProofUrl: proofUrl.trim() || undefined,
          noteBn: noteBn.trim(),
        });
      }}
      className="rounded-[var(--radius-md)] border border-border bg-surface/60 p-4 space-y-3 text-xs"
    >
      <h4 className="font-semibold text-ink">
        {t('কনসাইনমেন্ট স্টক রিসিভ এন্ট্রি', 'Record Consignment Stock Received')}
      </h4>

      <div className="grid gap-2.5 sm:grid-cols-2">
        <label className="space-y-1 sm:col-span-2">
          <span className="font-medium text-ink">{t('পণ্য ও ভ্যারিয়েন্ট *', 'Product Variant *')}</span>
          <select
            className={inputCls}
            value={variantId}
            onChange={(e) => {
              const id = e.target.value;
              setVariantId(id);
              const matched = productVariants.find((v) => v.variantId === id);
              if (typeof matched?.supplierCostPoisha === 'number') {
                setUnitCostBdt(String(Math.round(matched.supplierCostPoisha / 100)));
              }
            }}
            required
          >
            {productVariants.map((v) => (
              <option key={v.variantId} value={v.variantId}>
                {formatStockIntakeOptionLabel(v, locale)}
                {isRecentlyAddedOption(v) ? t(' · নতুন', ' · new') : ''}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1">
          <span className="font-medium text-ink">{t('পাঠানো সংখ্যা (পিস) *', 'Sent Qty *')}</span>
          <input
            type="number"
            min={1}
            className={cn(inputCls, 'font-mono')}
            value={sentQty}
            onChange={(e) => setSentQty(e.target.value)}
            required
          />
        </label>
        <label className="space-y-1">
          <span className="font-medium text-ink">{t('বাতিল / ত্রুটি (পিস)', 'Rejected Qty')}</span>
          <input
            type="number"
            min={0}
            max={Math.max(0, Number(sentQty) || 0)}
            className={cn(inputCls, 'font-mono')}
            value={rejectedQty}
            onChange={(e) => setRejectedQty(e.target.value)}
          />
        </label>
        {isSuperAdmin && (
          <label className="space-y-1">
            <span className="font-medium text-ink">{t('ইউনিট ক্রয়মূল্য (৳)', 'Unit Cost (৳)')}</span>
            <input
              type="number"
              min={1}
              className={cn(inputCls, 'font-mono')}
              value={unitCostBdt}
              onChange={(e) => setUnitCostBdt(e.target.value)}
            />
          </label>
        )}
        <label className="space-y-1">
          <span className="font-medium text-ink">{t('চালান নম্বর *', 'Challan Ref *')}</span>
          <input
            className={cn(inputCls, 'font-mono')}
            value={challanRef}
            onChange={(e) => setChallanRef(e.target.value)}
            required
          />
        </label>
        <label className="space-y-1">
          <span className="font-medium text-ink">{t('পাঠানোর তারিখ', 'Sent Date')}</span>
          <input
            type="datetime-local"
            className={cn(inputCls, 'font-mono')}
            value={dispatchedAt}
            onChange={(e) => setDispatchedAt(e.target.value)}
          />
        </label>
        <label className="space-y-1">
          <span className="font-medium text-ink">{t('রিসিভ তারিখ', 'Received Date')}</span>
          <input
            type="datetime-local"
            className={cn(inputCls, 'font-mono')}
            value={receivedAt}
            onChange={(e) => setReceivedAt(e.target.value)}
          />
        </label>
        <label className="space-y-1">
          <span className="font-medium text-ink">{t('চালান ছবির লিংক (ঐচ্ছিক)', 'Proof URL (optional)')}</span>
          <input
            type="url"
            placeholder="https://..."
            className={inputCls}
            value={proofUrl}
            onChange={(e) => setProofUrl(e.target.value)}
          />
        </label>
        <label className="space-y-1">
          <span className="font-medium text-ink">{t('নোট *', 'Note *')}</span>
          <input
            className={inputCls}
            value={noteBn}
            onChange={(e) => setNoteBn(e.target.value)}
            required
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <p className="font-mono text-[11px] text-muted tabular-nums">
          {t('স্টকে যোগ হবে:', 'Accepted to stock:')}{' '}
          <strong className="text-ink">{accepted}</strong> {t('পিস', 'pcs')}
        </p>
        <Button type="submit" variant="primary" size="sm" isLoading={busy}>
          {t('স্টক গ্রহণ সংরক্ষণ করুন', 'Save Stock Receipt')}
        </Button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// VENDOR PROFILE / ONBOARDING REQUEST ROW
// ---------------------------------------------------------------------------

export function VendorRequestRow({
  request,
  locale,
  busy,
  onOpenVendor,
  onDecide,
}: {
  request: AdminVendorRequestDTO;
  locale: 'bn' | 'en';
  busy: boolean;
  onOpenVendor: () => void;
  onDecide: (decision: 'approve' | 'reject', note: string) => void;
}) {
  const bn = locale === 'bn';
  const t = (b: string, e: string) => (bn ? b : e);
  const [note, setNote] = React.useState('');
  const pending = request.status === 'pending_review';

  return (
    <div className="rounded-[var(--radius-md)] border border-border bg-bg p-3.5 space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            status={
              request.status === 'approved'
                ? 'success'
                : request.status === 'rejected'
                  ? 'danger'
                  : 'warning'
            }
          >
            {request.status === 'approved'
              ? t('অনুমোদিত', 'Approved')
              : request.status === 'rejected'
                ? t('প্রত্যাখ্যাত', 'Rejected')
                : t('অপেক্ষমাণ', 'Pending')}
          </Badge>
          <button
            type="button"
            onClick={onOpenVendor}
            className="font-semibold text-ink hover:underline cursor-pointer"
          >
            {request.vendorNameBn}
          </button>
          <span className="font-mono text-[11px] text-muted">{request.vendorCode}</span>
          <span className="text-muted">·</span>
          <span className="text-muted">
            {request.kind === 'profile_update'
              ? t('প্রোফাইল পরিবর্তন', 'Profile change')
              : t('অনবোর্ডিং উত্তর', 'Onboarding answers')}
          </span>
        </div>
        <span className="font-mono text-[11px] text-muted">
          {fmtDateTime(request.createdAt, locale)}
        </span>
      </div>

      <dl className="grid gap-1.5 text-[11px] sm:grid-cols-2">
        {Object.entries(request.payload).map(([key, value]) => {
          const label = FIELD_LABELS[key] ? t(FIELD_LABELS[key].bn, FIELD_LABELS[key].en) : key;
          return (
            <div key={key} className="min-w-0">
              <dt className="font-semibold text-muted">{label}</dt>
              <dd className="break-words text-ink">
                {typeof value === 'object' && value !== null
                  ? Object.entries(value as Record<string, unknown>)
                      .map(([k, v]) => `${k}: ${String(v)}`)
                      .join(' · ')
                  : String(value)}
              </dd>
            </div>
          );
        })}
      </dl>

      {request.reviewNoteBn && (
        <p className="text-[11px] text-muted">
          {t('রিভিউ নোট:', 'Review note:')} {request.reviewNoteBn}
        </p>
      )}

      {pending && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2.5">
          <input
            className={cn(inputCls, 'flex-1 min-w-[180px]')}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t('রিভিউ নোট (প্রত্যাখ্যানে আবশ্যক)', 'Review note (required to reject)')}
          />
          <Button
            variant="primary"
            size="sm"
            isLoading={busy}
            onClick={() => onDecide('approve', note.trim())}
            leftIcon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            {t('অনুমোদন', 'Approve')}
          </Button>
          <Button
            variant="danger"
            size="sm"
            isLoading={busy}
            disabled={note.trim().length < 2}
            onClick={() => onDecide('reject', note.trim())}
            leftIcon={<XCircle className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            {t('প্রত্যাখ্যান', 'Reject')}
          </Button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// UNIFIED NEW VENDOR ONBOARDING FORM (Quick Create + Optional 15Q)
// ---------------------------------------------------------------------------

export function NewVendorForm({
  locale,
  defaultHoldDays,
  busy,
  onCreateVendor,
  onCancel,
}: {
  locale: 'bn' | 'en';
  defaultHoldDays: number;
  busy: boolean;
  onCreateVendor: (payload: {
    vendor: Record<string, unknown>;
    login?: {
      username: string;
      email: string;
      phone?: string;
      password?: string;
      displayNameBn: string;
      displayNameEn: string;
    };
  }) => Promise<boolean>;
  onCancel: () => void;
}) {
  const bn = locale === 'bn';
  const t = (b: string, e: string) => (bn ? b : e);

  const [businessNameBn, setBusinessNameBn] = React.useState('');
  const [businessNameEn, setBusinessNameEn] = React.useState('');
  const [ownerNameBn, setOwnerNameBn] = React.useState('');
  const [contactPhone, setContactPhone] = React.useState('');
  const [payoutMethodBn, setPayoutMethodBn] = React.useState('বিকাশ মার্চেন্ট');
  const [payoutAccountNo, setPayoutAccountNo] = React.useState('');
  const [holdDays, setHoldDays] = React.useState(String(defaultHoldDays));

  // Login credentials — set here, by the admin, at creation time (mandatory 2FA & rotation on login).
  const [username, setUsername] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);
  const [loginError, setLoginError] = React.useState('');

  // The 15-question agreement is mandatory: the admin answers it on the vendor's behalf.
  const [answers15, setAnswers15] = React.useState<Record<string, string>>({});

  const answeredCount = ONBOARDING_15Q.filter(
    (q) => (answers15[q.key] ?? '').trim().length >= 2
  ).length;
  const allAnswered = answeredCount === ONBOARDING_15Q.length;

  // Username suggestion follows the business name until the admin types their own.
  const [usernameTouched, setUsernameTouched] = React.useState(false);
  const suggestUsername = (raw: string) =>
    raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 24);

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!allAnswered) return;
        setLoginError('');
        if (username.trim() && password.length > 0) {
          const strength = validateStrongPassword(password, {
            username: username.trim(),
            email: email.trim(),
          });
          if (!strength.valid) {
            setLoginError(bn ? strength.errorBn : strength.errorEn);
            return;
          }
        }
        const holdNum = Math.max(1, Number(holdDays) || defaultHoldDays);
        const ok = await onCreateVendor({
          vendor: {
            businessNameBn: businessNameBn.trim(),
            businessNameEn: businessNameEn.trim() || undefined,
            ownerNameBn: ownerNameBn.trim(),
            contactPhone: contactPhone.trim(),
            escrowHoldDaysOverride: holdNum,
            payoutMethodBn: payoutMethodBn.trim() || 'বিকাশ মার্চেন্ট',
            payoutAccountNo: payoutAccountNo.trim() || contactPhone.trim(),
            answers15,
          },
          login: username.trim()
            ? {
                username: username.trim(),
                email: email.trim(),
                phone: contactPhone.trim() || undefined,
                password: password.length > 0 ? password : undefined,
                displayNameBn: ownerNameBn.trim() || businessNameBn.trim(),
                displayNameEn: businessNameEn.trim() || businessNameBn.trim(),
              }
            : undefined,
        });
        if (ok) {
          setAnswers15({});
          setPassword('');
          setLoginError('');
        }
      }}
      className="space-y-5 text-xs"
    >
      {/* 1. Business profile */}
      <section className="space-y-2.5">
        <h3 className="text-xs font-bold text-ink">{t('১. ব্যবসার পরিচিতি', '1. Business profile')}</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 font-medium">
            <span>{t('ব্যবসার নাম (বাংলা) *', 'Business Name (Bn) *')}</span>
            <input
              className={inputCls}
              value={businessNameBn}
              onChange={(e) => {
                setBusinessNameBn(e.target.value);
                if (!usernameTouched) setUsername(suggestUsername(e.target.value));
              }}
              required
              minLength={2}
            />
          </label>
          <label className="space-y-1 font-medium">
            <span>{t('ব্যবসার নাম (ইংরেজি)', 'Business Name (En)')}</span>
            <input
              className={inputCls}
              value={businessNameEn}
              onChange={(e) => setBusinessNameEn(e.target.value)}
            />
          </label>
          <label className="space-y-1 font-medium">
            <span>{t('মালিকের নাম *', 'Owner Name *')}</span>
            <input
              className={inputCls}
              value={ownerNameBn}
              onChange={(e) => setOwnerNameBn(e.target.value)}
              required
              minLength={2}
            />
          </label>
          <label className="space-y-1 font-medium">
            <span>{t('যোগাযোগ নম্বর *', 'Contact Phone *')}</span>
            <input
              className={cn(inputCls, 'font-mono')}
              inputMode="tel"
              placeholder="017XXXXXXXX"
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              required
              minLength={11}
            />
          </label>
          <label className="space-y-1 font-medium">
            <span>{t('পেআউট মাধ্যম', 'Payout Method')}</span>
            <input
              className={inputCls}
              value={payoutMethodBn}
              onChange={(e) => setPayoutMethodBn(e.target.value)}
            />
          </label>
          <label className="space-y-1 font-medium">
            <span>{t('পেআউট অ্যাকাউন্ট', 'Payout Account')}</span>
            <input
              className={cn(inputCls, 'font-mono')}
              value={payoutAccountNo}
              onChange={(e) => setPayoutAccountNo(e.target.value)}
            />
          </label>
          <label className="space-y-1 font-medium">
            <span>{t('এসক্রো হোল্ড (দিন)', 'Escrow Hold (days)')}</span>
            <input
              className={cn(inputCls, 'font-mono')}
              inputMode="numeric"
              value={holdDays}
              onChange={(e) => setHoldDays(e.target.value.replace(/\D/g, ''))}
            />
          </label>
        </div>
      </section>

      {/* 2. Portal login — admin sets the username and optional strong or auto temp password */}
      <section className="space-y-2.5 rounded-[var(--radius-md)] border border-border bg-bg p-3">
        <div>
          <h3 className="text-xs font-bold text-ink">
            {t('২. ভেন্ডর পোর্টাল লগইন (এখানেই সেট করুন)', '2. Vendor portal login (set it here)')}
          </h3>
          <p className="mt-0.5 text-[11px] text-muted">
            {t(
              'ইউজারনেম ও ইমেইল দিন; পাসওয়ার্ড কাস্টম (১২+ অক্ষর) দিতে পারেন বা খালি রাখলে ১-কালীন টেম্প পাসওয়ার্ড তৈরি হবে। পরে প্রোফাইল ড্রয়ার থেকেও লগইন বা পাসওয়ার্ড পরিচালনা করা যাবে।',
              'Provide username and email; either set a 12+ character custom password or leave blank for a 1-time temp password. You can also manage credentials later from the vendor profile.'
            )}
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 font-medium">
            <span>{t('ইউজারনেম', 'Username')}</span>
            <input
              className={cn(inputCls, 'font-mono')}
              value={username}
              onChange={(e) => {
                setUsernameTouched(true);
                setUsername(suggestUsername(e.target.value));
              }}
              minLength={3}
              placeholder="vendor_rupganj"
            />
          </label>
          <label className="space-y-1 font-medium">
            <span>
              {t('ইমেইল (পাসওয়ার্ড রিসেটের জন্য)', 'Email (for password reset)')}
              {username.trim() ? ' *' : ''}
            </span>
            <input
              type="email"
              className={inputCls}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required={Boolean(username.trim())}
              placeholder="vendor@example.com"
            />
          </label>
          <div className="space-y-1.5 sm:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-ink">
                {t(
                  'পাসওয়ার্ড (ঐচ্ছিক — ১২+ অক্ষর বা খালি রাখলে অটো টেম্প পাসওয়ার্ড)',
                  'Password (optional — 12+ chars or leave blank for auto temp pass)'
                )}
              </span>
              <button
                type="button"
                onClick={() => {
                  setPassword(suggestStrongPassword(16));
                  setShowPassword(true);
                  setLoginError('');
                }}
                className="inline-flex items-center gap-1 min-h-[32px] px-2.5 py-1 rounded-[var(--radius-sm)] border border-border bg-surface text-[11px] font-medium text-ink hover:border-ink cursor-pointer"
              >
                <KeyRound className="w-3 h-3" aria-hidden="true" />
                <span>{t('শক্তিশালী পাসওয়ার্ড', 'Suggest Strong')}</span>
              </button>
            </div>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                className={cn(inputCls, 'pr-10 font-mono')}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setLoginError('');
                }}
                minLength={PASSWORD_MIN_LENGTH}
                maxLength={128}
                placeholder={t('কমপক্ষে ১২ অক্ষর (Aa1@) বা খালি রাখুন', 'Min 12 chars (Aa1@) or leave blank')}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? t('পাসওয়ার্ড লুকান', 'Hide password') : t('পাসওয়ার্ড দেখান', 'Show password')}
                className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center text-muted hover:text-ink"
              >
                {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
            {password.length > 0 && (
              <PasswordStrengthChecklist
                password={password}
                username={username}
                email={email}
                locale={locale}
              />
            )}
          </div>
          <div className="sm:col-span-2 flex flex-wrap gap-2 rounded-[var(--radius-sm)] border border-border bg-surface/60 p-2.5 text-[11px] text-ink">
            <Badge status="warning">
              {t('প্রথম লগইনে পাসওয়ার্ড পরিবর্তন বাধ্যতামূলক', 'Must change password on first login')}
            </Badge>
            <Badge status="info">
              {t('লগইনে 2FA (Authenticator) বাধ্যতামূলক', '2FA (Authenticator) mandatory on login')}
            </Badge>
          </div>
        </div>
        {loginError && (
          <p className="text-[11px] font-medium text-danger">{loginError}</p>
        )}
      </section>

      {/* 3. Mandatory 15-question agreement */}
      <section className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold text-ink">
            {t('৩. কনসাইনমেন্ট চুক্তির ১৫টি প্রশ্ন *', '3. 15-question consignment agreement *')}
          </h3>
          <span
            className={cn(
              'rounded-full border px-2 py-0.5 font-mono text-[11px] tabular-nums',
              allAnswered
                ? 'border-success/35 bg-success/10 text-success-ink'
                : 'border-warning/35 bg-warning/10 text-warning-ink'
            )}
          >
            {answeredCount}/{ONBOARDING_15Q.length}
          </span>
        </div>
        <p className="text-[11px] text-muted">
          {t(
            'আপনি ভেন্ডরের পক্ষ থেকে উত্তরগুলো লিখে দিচ্ছেন। ভেন্ডর নিজে এগুলো বদলাতে পারবে না — শুধু নিজের প্রোফাইলে পড়তে পারবে। পরে পরিবর্তন করতে হলে "চুক্তি ও KYC" ট্যাব থেকে অনুমতি দিয়ে বদলাতে হবে।',
            'You are answering on the vendor\'s behalf. The vendor can only read these on their own profile and cannot edit them; later changes require the "Contract & KYC" tab.'
          )}
        </p>
        <ul className="space-y-2">
          {ONBOARDING_15Q.map((q, index) => (
            <li key={q.key}>
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-ink">
                  <span className="font-mono text-muted">{String(index + 1).padStart(2, '0')}</span>{' '}
                  {q.questionBn}
                </span>
                <input
                  className={inputCls}
                  value={answers15[q.key] ?? ''}
                  onChange={(e) => setAnswers15((prev) => ({ ...prev, [q.key]: e.target.value }))}
                  placeholder={q.placeholderBn}
                  required
                  minLength={2}
                  maxLength={1000}
                />
              </label>
            </li>
          ))}
        </ul>
      </section>

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
        <Button
          type="submit"
          variant="primary"
          size="sm"
          isLoading={busy}
          disabled={!allAnswered}
        >
          {t('ভেন্ডর ও লগইন তৈরি করুন', 'Create vendor & login')}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onCancel}>
          {t('বাতিল', 'Cancel')}
        </Button>
        {!allAnswered && (
          <span className="text-[11px] text-muted">
            {t(
              `আরও ${ONBOARDING_15Q.length - answeredCount}টি উত্তর বাকি`,
              `${ONBOARDING_15Q.length - answeredCount} answers remaining`
            )}
          </span>
        )}
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// MULTI-SUPPLIER OFFERS & ORDER SPLIT (Compact Collapsible Tool)
// ---------------------------------------------------------------------------

export function MultiSupplierOffersSection({
  locale,
  vendors,
  productVariants,
  orders,
  supplierOffers,
  fulfillmentGroups,
  busyAction,
  onUpsertOffer,
  onSplitOrder,
}: {
  locale: 'bn' | 'en';
  vendors: VendorProfileRecord[];
  productVariants: Product360VariantDTO[];
  orders: Array<Partial<OrderGridRowDTO>>;
  supplierOffers: SupplierProductOfferRecord[];
  fulfillmentGroups: VendorFulfillmentGroupRecord[];
  busyAction: string | null;
  onUpsertOffer: (payload: Record<string, unknown>) => void;
  onSplitOrder: (payload: Record<string, unknown>) => void;
}) {
  const bn = locale === 'bn';
  const t = (b: string, e: string) => (bn ? b : e);
  const money = (p: number) => formatPoishaToBdt(p, locale);

  const [expanded, setExpanded] = React.useState(false);
  const [variantId, setVariantId] = React.useState(productVariants[0]?.variantId ?? '');
  const [vendorId, setVendorId] = React.useState(vendors[0]?.vendorId ?? '');
  const [internalSku, setInternalSku] = React.useState('');
  const [costBdt, setCostBdt] = React.useState('1500');
  const [profitBdt, setProfitBdt] = React.useState('200');
  const [rank, setRank] = React.useState('1');
  const [stock, setStock] = React.useState('10');

  const [splitOrderNo, setSplitOrderNo] = React.useState(orders[0]?.orderNo ?? '');
  const [splitPolicy, setSplitPolicy] = React.useState<
    'priority_rank' | 'lowest_payable_highest_margin' | 'highest_stock'
  >('priority_rank');

  return (
    <div className="rounded-[var(--radius-md)] border border-border bg-bg">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left cursor-pointer hover:bg-surface/50"
      >
        <div className="flex items-center gap-2">
          <GitFork className="h-4 w-4 text-muted" aria-hidden="true" />
          <div>
            <p className="text-xs font-semibold text-ink">
              {t('মাল্টি-সাপ্লায়ার অফার ও অর্ডার স্প্লিট', 'Multi-Supplier Offers & Order Split')}
            </p>
            <p className="text-[11px] text-muted">
              {t(
                `${supplierOffers.length}টি অফার · ${fulfillmentGroups.length}টি ফুলফিলমেন্ট গ্রুপ`,
                `${supplierOffers.length} offers · ${fulfillmentGroups.length} fulfillment groups`
              )}
            </p>
          </div>
        </div>
        <ChevronRight
          className={cn('h-4 w-4 text-muted transition-transform', expanded && 'rotate-90')}
          aria-hidden="true"
        />
      </button>

      {expanded && (
        <div className="grid gap-5 border-t border-border p-4 lg:grid-cols-2 text-xs">
          {/* Left: Offers */}
          <div className="space-y-3">
            <h4 className="font-semibold text-ink">
              {t('সাপ্লায়ার অফার অ্যালোকেশন', 'Supplier Offer Allocation')}
            </h4>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onUpsertOffer({
                  variantId,
                  vendorId,
                  internalVendorSku: internalSku.trim() || `SKU-${Date.now()}`,
                  supplierCostPoisha: Math.round((Number(costBdt) || 0) * 100),
                  supplierProfitPoisha: Math.round((Number(profitBdt) || 0) * 100),
                  priorityRank: Math.max(1, Number(rank) || 1),
                  stockAvailable: Math.max(0, Number(stock) || 0),
                });
              }}
              className="grid gap-2 sm:grid-cols-2"
            >
              <select
                className={inputCls}
                value={variantId}
                onChange={(e) => setVariantId(e.target.value)}
              >
                {productVariants.map((v) => (
                  <option key={v.variantId} value={v.variantId}>
                    {v.publicSku} — {localizedField(v, 'productNameBn', locale)}
                  </option>
                ))}
              </select>
              <select
                className={inputCls}
                value={vendorId}
                onChange={(e) => setVendorId(e.target.value)}
              >
                {vendors.map((v) => (
                  <option key={v.vendorId} value={v.vendorId}>
                    {v.vendorCode} — {localizedField(v, 'businessNameBn', locale)}
                  </option>
                ))}
              </select>
              <input
                className={cn(inputCls, 'font-mono')}
                placeholder={t('ইন্টারনাল SKU', 'Internal SKU')}
                value={internalSku}
                onChange={(e) => setInternalSku(e.target.value)}
              />
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="number"
                  className={cn(inputCls, 'font-mono')}
                  placeholder={t('কস্ট ৳', 'Cost ৳')}
                  value={costBdt}
                  onChange={(e) => setCostBdt(e.target.value)}
                />
                <input
                  type="number"
                  className={cn(inputCls, 'font-mono')}
                  placeholder={t('লাভ ৳', 'Profit ৳')}
                  value={profitBdt}
                  onChange={(e) => setProfitBdt(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="number"
                  min={1}
                  className={cn(inputCls, 'font-mono')}
                  placeholder={t('র‍্যাংক', 'Rank')}
                  value={rank}
                  onChange={(e) => setRank(e.target.value)}
                />
                <input
                  type="number"
                  min={0}
                  className={cn(inputCls, 'font-mono')}
                  placeholder={t('স্টক', 'Stock')}
                  value={stock}
                  onChange={(e) => setStock(e.target.value)}
                />
              </div>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                isLoading={busyAction === 'upsert-offer'}
              >
                {t('অফার সংরক্ষণ', 'Save Offer')}
              </Button>
            </form>

            {supplierOffers.length > 0 && (
              <div className="divide-y divide-border rounded-[var(--radius-sm)] border border-border">
                {supplierOffers.map((o) => (
                  <div key={o.offerId} className="p-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-ink truncate">
                        #{o.priorityRank} · {o.vendorCode} · {o.publicSku}
                      </p>
                      <p className="text-[11px] text-muted truncate">
                        {localizedField(o, 'productNameBn', locale)}
                      </p>
                    </div>
                    <span className="font-mono text-[11px] tabular-nums shrink-0 text-ink">
                      {money(o.supplierPayablePoisha)} · {o.stockAvailable} pcs
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Right: Fulfillment Split */}
          <div className="space-y-3">
            <h4 className="font-semibold text-ink">
              {t('অর্ডার ফুলফিলমেন্ট স্প্লিট', 'Order Fulfillment Split')}
            </h4>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!splitOrderNo.trim()) return;
                onSplitOrder({
                  orderNo: splitOrderNo.trim(),
                  allocationPolicy: splitPolicy,
                });
              }}
              className="grid gap-2 sm:grid-cols-3"
            >
              <input
                className={cn(inputCls, 'font-mono')}
                placeholder="ORD-..."
                value={splitOrderNo}
                onChange={(e) => setSplitOrderNo(e.target.value)}
              />
              <select
                className={inputCls}
                value={splitPolicy}
                onChange={(e) =>
                  setSplitPolicy(
                    e.target.value as
                      | 'priority_rank'
                      | 'lowest_payable_highest_margin'
                      | 'highest_stock'
                  )
                }
              >
                <option value="priority_rank">{t('অগ্রাধিকার র‍্যাংক', 'Priority Rank')}</option>
                <option value="lowest_payable_highest_margin">
                  {t('সর্বোচ্চ মার্জিন', 'Highest Margin')}
                </option>
                <option value="highest_stock">{t('সর্বোচ্চ স্টক', 'Highest Stock')}</option>
              </select>
              <Button
                type="submit"
                variant="outline"
                size="sm"
                isLoading={busyAction === 'split-order'}
              >
                {t('অর্ডার স্প্লিট', 'Split Order')}
              </Button>
            </form>

            {fulfillmentGroups.length > 0 && (
              <div className="divide-y divide-border rounded-[var(--radius-sm)] border border-border">
                {fulfillmentGroups.map((fg) => (
                  <div key={fg.groupId} className="p-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono font-medium text-ink">
                        {fg.groupCode} · {fg.orderNo}
                      </p>
                      <p className="text-[11px] text-muted">
                        {fg.vendorCode} · {fg.totalUnits} pcs
                      </p>
                    </div>
                    <span className="font-mono text-[11px] tabular-nums shrink-0 text-ink">
                      {money(fg.groupSupplierPayablePoisha)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default VendorsHubPanel;
