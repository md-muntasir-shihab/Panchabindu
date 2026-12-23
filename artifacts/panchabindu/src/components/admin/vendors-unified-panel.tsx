'use client';

// Unified Admin → 'ভেন্ডরস' (Vendors) Dashboard
// Merges Vendor Payouts & Escrow Ledger + Vendors & Partners into one minimalist,
// colorful, responsive control center:
//   Tab 1: সার্বিক হিসাব (Overview) — strictly read-only store-to-vendor accounting
//   Tab 2: ভেন্ডর কার্ড ও ৩৬০° (Vendor Cards) — sortable card grid + 360° drawer
//   Tab 3: পেআউট ও এসক্রো (Payouts & Escrow) — unified payout register, ledger & returns
//   Tab 4: অনুমোদন ও স্টক কিউ (Approvals & QC) — consignment QC, price proposals, KYC & intake
//   Tab 5: CSV/JSON ও পারফরমেন্স (Bulk & SLA) — CSV/JSON export/import + SLA + commissions

import * as React from 'react';
import { isSafeProofHref } from '@/lib/security/safe-url';
import { focusTargetAttr } from './admin-deep-link';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowDownUp,
  ArrowUpRight,
  Banknote,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  History,
  LayoutGrid,
  MessageSquare,
  PackagePlus,
  Plus,
  RefreshCw,
  Search,
  Store,
  XCircle,
} from 'lucide-react';
import { adminFetch as fetch } from '@/lib/admin/admin-fetch';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { localizedField } from '@/lib/i18n/ui-text';
import { formatPoishaToBdt } from '@/lib/money';
import { Badge, Button, EmptyState, FunctionInfoBadge, Skeleton } from '@/components/ui/primitives';
import { ResponsiveSheet } from '@/components/ui/responsive-sheet';
import { KycPanel } from '@/components/vendor/kyc-panel';
import { cn } from '@/lib/utils';
import { resolveStockIntakeOptions } from '@/lib/admin/stock-intake-options';
import { summarizeSupply, type SupplySummary } from './vendor-ledger-summary';
import {
  VendorPayoutsLedgerPanel,
  type PayoutsLedgerSubTab,
} from './vendor-payouts-ledger-panel';
import {
  AdminStockIntakeForm,
  NewVendorForm,
  STATUS_META,
  Vendor360ProfileBody,
  VendorRequestRow,
  VendorTempCredentialCard,
  type ProfileTab,
  type UnifiedVendorRow,
  type VendorControlActionResult,
} from './vendors-hub-panel';
import { VendorsOverviewTab, type VendorsOverviewVendorSummary } from './vendors-overview-tab';
import { VendorHistoryPanel } from './vendor-history-panel';
import type { LockedEscrowDiagnosticsSummary } from './vendor-escrow-release-form';
import { VendorsBulkSlaTab } from './vendors-bulk-sla-tab';
import type { OrderGridRowDTO, VendorEscrowBalance } from '@/types/domain';
import type {
  ImmutableVendorLedgerRecord,
  ManualCourierParcelRecord,
  ReturnResolutionRecord,
  VendorPayoutRequestRecord,
  VendorProfileRecord,
} from '@/lib/admin/phase4b-service';
import type {
  Product360VariantDTO,
  StockIntakeVariantDTO,
} from '@/lib/admin/phase4c-service';
import type { VendorScorecardRowDTO } from '@/lib/admin/phase6-service';
import type {
  ConsignmentDispatchLotRecord,
  Phase7WorkspaceOverviewDTO,
  VendorPriceProposalRecord,
} from '@/lib/admin/phase7-service';
import type {
  AdminPayoutStatus,
  AdminVendorControlSnapshot,
  AdminVendorRequestDTO,
} from '@/lib/vendor/vendor-types';

export type VendorsUnifiedSubTab =
  | 'overview'
  | 'directory'
  | 'payouts'
  | 'approvals'
  | 'bulk_sla'
  | 'history';

export type VendorSortKey =
  | 'highest_owed'
  | 'escrow_locked'
  | 'total_earned'
  | 'total_paid'
  | 'name'
  | 'newest';

export interface VendorsUnifiedPanelProps {
  locale: 'bn' | 'en';
  isSuperAdmin: boolean;
  currentUserRequiresTotp?: boolean;
  initialSubTab?: VendorsUnifiedSubTab;
  initialPayoutSubTab?: PayoutsLedgerSubTab;
  initialPayoutVendorFilter?: string | null;
  initialPayoutStatusFilter?: 'all' | AdminPayoutStatus;
  initialPayoutOpenCreateMode?: 'request' | 'direct' | null;
  focusedVendorId?: string | null;
  initialStatusFilter?: 'all' | 'active' | 'pending_onboarding' | 'suspended';
  initialApprovalFilter?: 'all' | 'lots' | 'proposals' | 'profile_kyc';
  vendorsEscrow: Array<{
    profile: VendorProfileRecord;
    balance: VendorEscrowBalance;
  }>;
  ledgerEntries: ImmutableVendorLedgerRecord[];
  lockedEscrowDiagnostics?: LockedEscrowDiagnosticsSummary | null;
  payoutRequests: VendorPayoutRequestRecord[];
  returnResolutions: ReturnResolutionRecord[];
  manualCourierParcels: ManualCourierParcelRecord[];
  product360: Product360VariantDTO[];
  stockIntakeVariants?: StockIntakeVariantDTO[];
  orders: Array<Partial<OrderGridRowDTO>>;
  phase7Overview: Phase7WorkspaceOverviewDTO | null;
  vendorScorecards: VendorScorecardRowDTO[];
  openSupportCount: number;
  pendingKycCount: number;
  onRefreshWorkspace: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'warning') => void;
  onOpenOrderDetails: (orderNo: string) => void;
  onOpenProductStudio: () => void;
  onOpenVendorInbox: () => void;
  onClearFocusedVendor?: () => void;
  onConsumeDeepLink?: () => void;
}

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

export function VendorsUnifiedPanel({
  locale,
  isSuperAdmin,
  currentUserRequiresTotp = false,
  initialSubTab,
  initialPayoutSubTab,
  initialPayoutVendorFilter,
  initialPayoutStatusFilter,
  initialPayoutOpenCreateMode,
  focusedVendorId,
  initialStatusFilter,
  initialApprovalFilter,
  vendorsEscrow,
  ledgerEntries,
  lockedEscrowDiagnostics,
  payoutRequests,
  returnResolutions,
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
  onOpenOrderDetails,
  onOpenProductStudio,
  onOpenVendorInbox,
  onClearFocusedVendor,
  onConsumeDeepLink,
}: VendorsUnifiedPanelProps) {
  const bn = locale === 'bn';
  const t = React.useCallback((b: string, e: string) => (bn ? b : e), [bn]);
  const money = React.useCallback((p: number) => formatPoishaToBdt(p, locale), [locale]);
  const num = React.useCallback((n: number) => formatLocaleNumber(n, locale), [locale]);
  const prefersReducedMotion = useReducedMotion();

  const [subTab, setSubTab] = React.useState<VendorsUnifiedSubTab>(initialSubTab ?? 'overview');
  const [payoutSubTab, setPayoutSubTab] = React.useState<PayoutsLedgerSubTab>(
    initialPayoutSubTab ?? 'register'
  );
  const [payoutVendorFilter, setPayoutVendorFilter] = React.useState<string | null>(
    initialPayoutVendorFilter ?? null
  );
  const [payoutStatusFilter, setPayoutStatusFilter] = React.useState<'all' | AdminPayoutStatus>(
    initialPayoutStatusFilter ?? 'all'
  );
  const [payoutCreateMode, setPayoutCreateMode] = React.useState<'request' | 'direct' | null>(
    initialPayoutOpenCreateMode ?? null
  );
  const [historyVendorId, setHistoryVendorId] = React.useState('');
  const [historyRefreshKey, setHistoryRefreshKey] = React.useState(0);
  const [openReversals, setOpenReversals] = React.useState(false);
  const consumePayoutDeepLink = React.useCallback(() => {
    setPayoutCreateMode(null);
    setOpenReversals(false);
    onConsumeDeepLink?.();
  }, [onConsumeDeepLink]);

  // Directory filters & sort
  const [statusFilter, setStatusFilter] = React.useState<
    'all' | 'active' | 'pending_onboarding' | 'suspended'
  >(initialStatusFilter ?? 'all');
  const [channelFilter, setChannelFilter] = React.useState<string>('all');
  const [sortBy, setSortBy] = React.useState<VendorSortKey>('highest_owed');
  const [search, setSearch] = React.useState('');

  // Control API snapshot (/api/admin/vendors)
  const [snapshot, setControlSnapshot] = React.useState<AdminVendorControlSnapshot | null>(
    null
  );
  const controlSnapshot = isSuperAdmin ? snapshot : null;
  const [controlLoading, setControlLoading] = React.useState(true);
  const [controlError, setControlError] = React.useState('');
  const [busyAction, setBusyAction] = React.useState<string | null>(null);

  // Selected vendor for 360° Profile Drawer
  const [drawerVendorId, setDrawerVendorId] = React.useState<string | null>(
    focusedVendorId ?? null
  );
  const [profileTab, setProfileTab] = React.useState<ProfileTab>('overview');
  const [showNewVendorSheet, setShowNewVendorSheet] = React.useState(false);
  const [createdVendorTempCred, setCreatedVendorTempCred] = React.useState<{
    username: string;
    tempPassword: string;
  } | null>(null);

  // Approvals queue state
  const [approvalFilter, setApprovalFilter] = React.useState<
    'all' | 'lots' | 'proposals' | 'profile_kyc'
  >(initialApprovalFilter ?? 'all');
  const [showIntakeForm, setShowIntakeForm] = React.useState(false);
  const [qcRejectByLot, setQcRejectByLot] = React.useState<Record<string, string>>({});

  // Sync external deep-link props
  React.useEffect(() => {
    if (initialSubTab) setSubTab(initialSubTab);
  }, [initialSubTab]);

  React.useEffect(() => {
    if (initialPayoutSubTab) setPayoutSubTab(initialPayoutSubTab);
  }, [initialPayoutSubTab]);

  React.useEffect(() => {
    if (initialPayoutVendorFilter !== undefined) setPayoutVendorFilter(initialPayoutVendorFilter);
  }, [initialPayoutVendorFilter]);

  React.useEffect(() => {
    if (initialPayoutStatusFilter) setPayoutStatusFilter(initialPayoutStatusFilter);
  }, [initialPayoutStatusFilter]);

  React.useEffect(() => {
    if (initialPayoutOpenCreateMode !== undefined) setPayoutCreateMode(initialPayoutOpenCreateMode);
  }, [initialPayoutOpenCreateMode]);

  React.useEffect(() => {
    if (initialStatusFilter) setStatusFilter(initialStatusFilter);
  }, [initialStatusFilter]);

  React.useEffect(() => {
    if (initialApprovalFilter) setApprovalFilter(initialApprovalFilter);
  }, [initialApprovalFilter]);

  React.useEffect(() => {
    if (focusedVendorId) {
      setDrawerVendorId(focusedVendorId);
      setProfileTab('overview');
    }
  }, [focusedVendorId]);

  const requestVersion = React.useRef(0);
  const loadControlSnapshot = React.useCallback(async () => {
    const version = ++requestVersion.current;
    setControlError('');
    setControlLoading(true);
    if (!isSuperAdmin) {
      setControlSnapshot(null);
      setControlLoading(false);
      return;
    }
    try {
      const res = await fetch('/api/admin/vendors', { cache: 'no-store' });
      const data = (await res.json()) as AdminVendorControlSnapshot;
      if (version !== requestVersion.current) return;
      if (!res.ok || !data.success || !data.overviewTotals) {
        setControlError(t('সার্ভার সারাংশ পাওয়া যায়নি।', 'Server totals are unavailable.'));
        return;
      }
      setControlSnapshot(data);
      setHistoryRefreshKey(key => key + 1);
      setControlError('');
    } catch {
      if (version === requestVersion.current) setControlError(t('সার্ভার সারাংশ পাওয়া যায়নি।', 'Server totals are unavailable.'));
    } finally {
      if (version === requestVersion.current) setControlLoading(false);
    }
  }, [isSuperAdmin, t]);

  React.useEffect(() => {
    void loadControlSnapshot();
  }, [loadControlSnapshot]);

  const refreshAll = React.useCallback(async () => {
    setBusyAction('refresh');
    try {
      await Promise.all([onRefreshWorkspace(), loadControlSnapshot()]);
      setHistoryRefreshKey((k) => k + 1);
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
            (bn ? data.errorBn : data.errorEn) ||
              t('কাজটি সম্পন্ন করা যায়নি।', 'Action failed.'),
            'error'
          );
          return false;
        }
        onNotify(bn ? successMsg.bn : successMsg.en, 'success');
        await Promise.all([loadControlSnapshot(), onRefreshWorkspace()]);
        setHistoryRefreshKey((k) => k + 1);
        return {
          vendorId: typeof data.vendorId === 'string' ? data.vendorId : undefined,
          vendorCode: typeof data.vendorCode === 'string' ? data.vendorCode : undefined,
          oneTimeTempPassword:
            typeof data.oneTimeTempPassword === 'string' ? data.oneTimeTempPassword : undefined,
          passwordSet: typeof data.passwordSet === 'boolean' ? data.passwordSet : undefined,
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
            String((bn ? data.errorBn : undefined) ?? t('কাজটি সম্পন্ন করা যায়নি।', 'Action failed.')),
            'error'
          );
          return null;
        }
        onNotify(successMsg, 'success');
        await Promise.all([onRefreshWorkspace(), loadControlSnapshot()]);
        setHistoryRefreshKey((k) => k + 1);
        return data;
      } catch {
        onNotify(t('নেটওয়ার্ক সমস্যা হয়েছে।', 'Network error.'), 'error');
        return null;
      } finally {
        setBusyAction(null);
      }
    },
    [bn, loadControlSnapshot, onNotify, onRefreshWorkspace, t]
  );

  // Merge escrow & control rows into unified view model
  const lots: ConsignmentDispatchLotRecord[] = phase7Overview?.consignmentLots ?? [];
  const intakeVariantOptions = resolveStockIntakeOptions(stockIntakeVariants, product360);
  const proposals: VendorPriceProposalRecord[] = phase7Overview?.priceProposals ?? [];
  const supplierOffers = phase7Overview?.supplierProductOffers ?? [];
  const fulfillmentGroups = phase7Overview?.fulfillmentGroups ?? [];
  const vendorRequests: AdminVendorRequestDTO[] = controlSnapshot?.requests ?? [];

  const pendingLots = lots.filter((l) => l.status === 'pending_qc');
  const pendingProposals = proposals.filter((p) => p.status === 'pending_review');
  const pendingProfileRequests = vendorRequests.filter((r) => r.status === 'pending_review');
  const totalApprovalsPending =
    pendingLots.length +
    pendingProposals.length +
    pendingProfileRequests.length +
    pendingKycCount;

  const pendingPayoutsCount = payoutRequests.filter(
    (p) => p.status === 'requested' || p.status === 'approved'
  ).length;
  const pendingReversalsCount = (phase7Overview?.ledgerReversals ?? []).filter(
    (r) => r.status === 'pending_checker_approval'
  ).length;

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

  const unifiedVendors = React.useMemo<UnifiedVendorRow[]>(() => {
    const controlById = new Map(
      (controlSnapshot?.vendors ?? []).map((row) => [row.vendorId, row])
    );
    const scorecardById = new Map(vendorScorecards.map((s) => [s.vendorId, s]));

    return vendorsEscrow.map(({ profile, balance }) => {
      const ctrl = controlById.get(profile.vendorId) ?? null;
      const score = scorecardById.get(profile.vendorId) ?? null;
      const vendorProducts = product360.filter((p) => p.vendorId === profile.vendorId);
      const vendorPayouts = payoutRequests.filter((p) => p.vendorId === profile.vendorId);
      const paidPoisha =
        ctrl?.totalPaidPoisha ??
        vendorPayouts
          .filter((p) => p.status === 'paid')
          .reduce((sum, p) => sum + p.requestedAmountPoisha, 0);
      const pendingPayoutCount = vendorPayouts.filter(
        (p) => p.status === 'requested' || p.status === 'approved'
      ).length;
      const totalOwedPoisha =
        ctrl?.totalOwedPoisha ??
        Math.max(0, balance.pendingPoisha + balance.lockedPoisha + balance.availablePoisha + balance.payoutHoldPoisha);
      const totalEarnedPoisha = ctrl?.totalEarnedPoisha ?? paidPoisha + totalOwedPoisha;
      const totalUnits = vendorProducts.reduce((sum, p) => sum + p.stockAvailable, 0);

      return {
        profile,
        balance: ctrl ? { ...balance, ...ctrl.balance } : balance,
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

  const overviewSummaries = React.useMemo<VendorsOverviewVendorSummary[]>(
    () =>
      unifiedVendors.map((v) => {
        const supply = supplyByVendor.get(v.profile.vendorId);
        return {
          profile: v.profile,
          balance: v.balance,
          scorecard: v.scorecard,
          productsCount: v.productsCount,
          totalUnits: v.totalUnits,
          paidPoisha: v.paidPoisha,
          totalOwedPoisha: v.totalOwedPoisha,
          totalEarnedPoisha: v.totalEarnedPoisha,
          unresolvedSupplyQty: supply?.unresolvedQty ?? 0,
          pendingSupplyValuePoisha: supply?.pendingValuePoisha ?? 0,
        };
      }),
    [supplyByVendor, unifiedVendors]
  );

  const uniqueChannels = React.useMemo(() => {
    const set = new Set<string>();
    for (const v of unifiedVendors) {
      if (v.profile.payoutMethodBn?.trim()) set.add(v.profile.payoutMethodBn.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [unifiedVendors]);

  const filteredAndSortedVendors = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = unifiedVendors.filter((row) => {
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
      if (channelFilter !== 'all' && row.profile.payoutMethodBn.trim() !== channelFilter) {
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

    const sorted = [...list];
    sorted.sort((a, b) => {
      switch (sortBy) {
        case 'highest_owed':
          return b.totalOwedPoisha - a.totalOwedPoisha;
        case 'escrow_locked':
          return (
            b.balance.pendingPoisha +
            b.balance.lockedPoisha -
            (a.balance.pendingPoisha + a.balance.lockedPoisha)
          );
        case 'total_earned':
          return b.totalEarnedPoisha - a.totalEarnedPoisha;
        case 'total_paid':
          return b.paidPoisha - a.paidPoisha;
        case 'name':
          return a.profile.businessNameBn.localeCompare(b.profile.businessNameBn);
        case 'newest':
          return Date.parse(b.profile.createdAt) - Date.parse(a.profile.createdAt);
        default:
          return 0;
      }
    });
    return sorted;
  }, [channelFilter, search, sortBy, statusFilter, unifiedVendors]);

  const selectedVendor = React.useMemo(
    () => unifiedVendors.find((v) => v.profile.vendorId === drawerVendorId) ?? null,
    [drawerVendorId, unifiedVendors]
  );

  const openPayoutsForVendor = React.useCallback(
    (vendorId: string, mode?: 'register' | 'direct_pay' | 'ledger') => {
      setDrawerVendorId(null);
      setPayoutVendorFilter(vendorId);
      setPayoutStatusFilter('all');
      if (mode === 'ledger') {
        setPayoutSubTab('ledger');
        setPayoutCreateMode(null);
      } else if (mode === 'direct_pay') {
        setPayoutSubTab('register');
        setPayoutCreateMode('direct');
      } else {
        setPayoutSubTab('register');
        setPayoutCreateMode(null);
      }
      setSubTab('payouts');
    },
    []
  );

  return (
    <section data-vendors="" aria-label={t('ভেন্ডর ব্যবস্থাপনা', 'Vendor management')} className="min-w-0 space-y-4 [overflow-wrap:anywhere] [&_button]:min-h-11 [&_button]:min-w-6 [&_select]:max-w-full [&_input]:min-w-0 [&_button]:max-w-full [&_button]:whitespace-normal [&_button:focus-visible]:outline-2">
      {/* Unified Header Bar */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300">
              <Store className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-lg font-bold tracking-tight text-ink flex items-center gap-2">
                <span>{t('ভেন্ডরস', 'Vendors')}</span>
                <FunctionInfoBadge
                  locale={locale}
                  titleBn="সমন্বিত ভেন্ডরস ও এসক্রো ড্যাশবোর্ড"
                  titleEn="Unified Vendors & Escrow Dashboard"
                  descriptionBn="স্টোর-টু-ভেন্ডর সম্পূর্ণ হিসাব-নিকাশ, ভেন্ডর প্রোফাইল কার্ড, পোর্টাল অনুমতি ও দৃশ্যমানতা নিয়ন্ত্রণ, পেআউট-এসক্রো লেজার, অনুমোদন কিউ এবং CSV/JSON বাল্ক ইমপোর্ট-এক্সপোর্ট এক জায়গায়।"
                  descriptionEn="Unified dashboard combining read-only store accounting overview, sortable vendor cards with 360° drawer, payouts & escrow ledger, approvals QC queue, and CSV/JSON bulk operations."
                  whereItWorksBn="• সার্বিক হিসাব: শুধুমাত্র দেখার জন্য (কোনো এডিট নেই)। • ভেন্ডর কার্ড: কার্ডে ক্লিক করলে ৩৬০° প্রোফাইল, অনুমতি ও দৃশ্যমানতা সুইচ খুলবে। • পেআউট ও এসক্রো: সরাসরি পেআউট, মেকার-চেকার, ৭-দিন ম্যাচুরিটি ও ৪-মুখী রিটার্ন। • CSV/JSON: ড্রাই-রান প্রিভিউ সহ বাল্ক ইমপোর্ট ও এক্সপোর্ট।"
                  whereItWorksEn="• Overview: strictly read-only accounting. • Vendor Cards: click a card for the 360° drawer and portal visibility controls. • Payouts & Escrow: settlement, maturity & 4-way returns. • Bulk & SLA: validated CSV/JSON import/export & scorecards."
                  impactBn="অ্যাডমিন ও ভেন্ডর দুই প্যানেলের হিসাব, অনুমতি এবং আর্থিক অখণ্ডতা সরাসরি নিয়ন্ত্রণ করে।"
                  impactEn="Single source of truth governing admin operations and vendor portal visibility."
                />
              </h2>
              <p className="mt-0.5 hidden text-xs text-muted sm:block">
                {t(
                'পণ্যের নির্ধারিত ফি, ভেন্ডরের পাওনা, এসক্রো ও অনুমোদন আলাদা করে দেখুন।',
                'Track fixed product fees, vendor balances, escrow, and approvals separately.'
                )}
              </p>
            </div>
          </div>
        </div>

        <div className="flex max-w-full flex-wrap items-center gap-2">
          {openSupportCount > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={onOpenVendorInbox}
              leftIcon={<MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              {t(`ইনবক্স (${num(openSupportCount)})`, `Inbox (${num(openSupportCount)})`)}
            </Button>
          )}
          <Button
            variant="outline"
            size="md"
            disabled={busyAction === 'refresh'} onClick={() => void refreshAll()}
            leftIcon={
              <RefreshCw
                className={cn('h-3.5 w-3.5', busyAction === 'refresh' && 'motion-safe:animate-spin')}
                aria-hidden="true"
              />
            }
          >
            {t('রিফ্রেশ', 'Refresh')}
          </Button>
          {isSuperAdmin && (
            <Button
              variant="primary"
              size="md"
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

      {/* Unified Navigation */}
      <div className="grid grid-cols-2 gap-1.5 border-b border-border pb-3 sm:flex sm:flex-wrap sm:items-center">
        {(
          [
            {
              key: 'overview' as const,
              label: t('সার্বিক হিসাব', 'Overview'),
              badge: t('শুধু দেখা', 'Read-only'),
              icon: <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />,
            },
            {
              key: 'directory' as const,
              label: t('ভেন্ডর কার্ড ও ৩৬০°', 'Vendor Cards'),
              count: unifiedVendors.length,
              icon: <LayoutGrid className="h-4 w-4 shrink-0" aria-hidden="true" />,
            },
            {
              key: 'payouts' as const,
              label: t('পেআউট ও এসক্রো', 'Payouts & Escrow'),
              count: pendingPayoutsCount + pendingReversalsCount,
              highlight: pendingPayoutsCount + pendingReversalsCount > 0,
              icon: <Banknote className="h-4 w-4 shrink-0" aria-hidden="true" />,
            },
            {
              key: 'approvals' as const,
              label: t('অনুমোদন ও স্টক কিউ', 'Approvals & QC'),
              count: totalApprovalsPending,
              highlight: totalApprovalsPending > 0,
              icon: <ClipboardCheck className="h-4 w-4 shrink-0" aria-hidden="true" />,
            },
            {
              key: 'history' as const,
              label: t('হিস্টোরি', 'History'),
              icon: <History className="h-4 w-4 shrink-0" aria-hidden="true" />,
            },
            {
              key: 'bulk_sla' as const,
              label: t('CSV/JSON ও পারফরমেন্স', 'Bulk & SLA'),
              icon: <FileSpreadsheet className="h-4 w-4 shrink-0" aria-hidden="true" />,
            },
          ] as Array<{
            key: VendorsUnifiedSubTab;
            label: string;
            icon: React.ReactNode;
            count?: number;
            badge?: string;
            highlight?: boolean;
          }>
        ).filter(tab => isSuperAdmin || tab.key !== 'history').map((tab) => {
          const active = subTab === tab.key;
          return (
            <button
              key={tab.key}
              data-section={tab.key}
              type="button"
              onClick={() => { if (tab.key === 'history') setHistoryVendorId(''); setSubTab(tab.key); }}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'inline-flex min-h-[44px] max-w-full items-center justify-between gap-1 rounded-[var(--radius-md)] border px-2 py-2 text-left sm:gap-2 sm:px-3.5 max-sm:[&_svg]:hidden text-xs font-semibold transition-colors cursor-pointer',
                active
                  ? 'border-ink bg-ink text-bg shadow-[var(--shadow-xs)]'
                  : 'border-border bg-bg text-ink hover:bg-surface'
              )}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {tab.badge && (
                <span
                  className={cn(
                    'hidden text-[10px] font-medium sm:inline',
                    active ? 'text-bg/75' : 'text-sky-700 dark:text-sky-300'
                  )}
                >
                  · {tab.badge}
                </span>
              )}
              {typeof tab.count === 'number' && (
                <span
                  className={cn(
                    'shrink-0 whitespace-nowrap font-mono text-[11px] tabular-nums',
                    active
                      ? 'text-bg/85'
                      : tab.highlight
                        ? 'font-bold text-ink'
                        : 'text-muted'
                  )}
                >
                  ({num(tab.count)})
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
          TAB 1: সার্বিক হিসাব (STRICTLY READ-ONLY ACCOUNTING OVERVIEW)
         ==================================================================== */}
      {subTab === 'overview' && isSuperAdmin && (
        <p role="status" className="text-xs text-muted">
          {controlLoading ? t('সার্ভার হিসাব লোড হচ্ছে…', 'Loading server totals…') : controlError
            ? controlSnapshot && t('আগের হিসাব দেখানো হচ্ছে।', 'Stale data · showing the last successful snapshot.')
            : t('সার্ভার হিসাব · শুধু দেখা', 'Server totals · Read-only')}
        </p>
      )}
      {subTab === 'overview' && !isSuperAdmin && !vendorsEscrow.length && (
        <p role="status" className="rounded-[var(--radius-md)] bg-surface p-4 text-sm text-ink">
          {t('আপনার ভূমিকায় ভেন্ডরের আর্থিক সারাংশ দেখা যায় না।', 'Vendor financial totals are restricted for your role.')}
        </p>
      )}
      {subTab === 'overview' && (isSuperAdmin ? controlSnapshot : vendorsEscrow.length > 0) && (
        <VendorsOverviewTab
          locale={locale}
          overviewTotals={controlSnapshot?.overviewTotals ?? null}
          onProfile={(id) => { setDrawerVendorId(id); setProfileTab('overview'); }}
          onPayouts={isSuperAdmin ? openPayoutsForVendor : undefined}
          approvals={phase7Overview ? { lots: pendingLots.length, proposals: pendingProposals.length,
            profile: isSuperAdmin && controlSnapshot ? pendingProfileRequests.length : undefined,
            kyc: isSuperAdmin ? pendingKycCount : undefined, reversals: isSuperAdmin ? pendingReversalsCount : undefined } : undefined}
          onQueue={(key) => {
            if (key === 'requested' || key === 'approved' || key === 'ledger') {
              setOpenReversals(key === 'ledger');
              setPayoutSubTab(key === 'ledger' ? 'ledger' : 'register');
              setPayoutStatusFilter(key === 'ledger' ? 'all' : key);
              setPayoutVendorFilter(null);
              setPayoutCreateMode(null);
              setSubTab('payouts');
            } else if (key === 'onboarding') {
              setSearch(''); setStatusFilter('pending_onboarding'); setChannelFilter('all'); setSubTab('directory');
            } else { setApprovalFilter(key); setSubTab('approvals'); }
          }}
          vendors={overviewSummaries}
          payoutRequests={payoutRequests}
          ledgerEntries={ledgerEntries}
          product360={product360}
          lots={lots}
        />
      )}

      {/* ====================================================================
          TAB 2: ভেন্ডর কার্ড ও ৩৬০° (SORTABLE CARDS + 360° DRAWER)
         ==================================================================== */}
      {subTab === 'directory' && (
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18 }}
          className="space-y-4"
        >
          {/* Search + Status Filter + Channel Filter + Sort */}
          <div className="grid gap-2.5 lg:grid-cols-12">
            <div className="relative lg:col-span-5">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                aria-label={t('ভেন্ডর খুঁজুন', 'Search vendors')}
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t(
                  'ভেন্ডরের নাম, কোড, মালিক বা ফোন দিয়ে খুঁজুন...',
                  'Search vendor, code, owner, or phone...'
                )}
                className="w-full min-h-[44px] rounded-[var(--radius-md)] border border-border bg-bg pl-9 pr-3 py-2 text-base md:text-xs text-ink focus:outline-2 focus:outline-offset-0 focus:outline-ink"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-[var(--radius-md)] border border-border bg-surface p-1 lg:col-span-4">
              {(
                [
                  ['all', t('সব', 'All')],
                  ['active', t('সক্রিয়', 'Active')],
                  ['pending_onboarding', t('অপেক্ষমাণ', 'Pending')],
                  ['suspended', t('স্থগিত', 'Suspended')],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={statusFilter === key}
                  onClick={() => setStatusFilter(key)}
                  className={cn(
                    'flex-1 min-h-[34px] rounded-[var(--radius-sm)] px-2 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors',
                    statusFilter === key
                      ? 'bg-bg text-ink font-semibold shadow-xs'
                      : 'text-muted hover:text-ink'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2 lg:col-span-3">
              <select
                aria-label={t('পেমেন্ট মাধ্যম ফিল্টার', 'Filter payout channel')}
                value={channelFilter}
                onChange={(e) => setChannelFilter(e.target.value)}
                className="min-h-[44px] rounded-[var(--radius-md)] border border-border bg-bg px-2.5 text-base md:text-xs text-ink"
              >
                <option value="all">{t('সব মাধ্যম', 'All Channels')}</option>
                {uniqueChannels.map((ch) => (
                  <option key={ch} value={ch}>
                    {ch}
                  </option>
                ))}
              </select>

              <div className="relative flex items-center">
                <ArrowDownUp
                  className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted"
                  aria-hidden="true"
                />
                <select
                  aria-label={t('সর্ট করুন', 'Sort vendors')}
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as VendorSortKey)}
                  className="w-full min-h-[44px] rounded-[var(--radius-md)] border border-border bg-bg pl-8 pr-2.5 text-base md:text-xs font-medium text-ink"
                >
                  <option value="highest_owed">{t('সর্বোচ্চ পাওনা', 'Highest Owed')}</option>
                  <option value="escrow_locked">{t('এসক্রো হোল্ড', 'Escrow Locked')}</option>
                  <option value="total_earned">{t('সর্বোচ্চ আয়', 'Total Earned')}</option>
                  <option value="total_paid">{t('সর্বোচ্চ পরিশোধ', 'Total Paid')}</option>
                  <option value="name">{t('নাম (A–Z)', 'Name')}</option>
                  <option value="newest">{t('নতুন যোগদান', 'Newest')}</option>
                </select>
              </div>
            </div>
          </div>

          {controlLoading && unifiedVendors.length === 0 ? (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              <Skeleton className="h-48 w-full" />
              <Skeleton className="h-48 w-full" />
              <Skeleton className="h-48 w-full" />
            </div>
          ) : filteredAndSortedVendors.length === 0 ? (
            <EmptyState
              icon={<Building2 className="h-6 w-6" aria-hidden="true" />}
              title={t('কোনো ভেন্ডর পাওয়া যায়নি', 'No matching vendors')}
              description={t(
                'সার্চ বা স্ট্যাটাস ফিল্টার পরিবর্তন করুন অথবা নতুন ভেন্ডর যুক্ত করুন।',
                'Adjust your search or filter, or onboard a new vendor.'
              )}
              actionLabel={
                isSuperAdmin ? t('নতুন ভেন্ডর যুক্ত করুন', 'Add New Vendor') : undefined
              }
              onAction={isSuperAdmin ? () => setShowNewVendorSheet(true) : undefined}
            />
          ) : (
            <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">
              {filteredAndSortedVendors.map((row) => {
                const meta = STATUS_META[row.profile.status] ?? {
                  bn: row.profile.status,
                  en: row.profile.status,
                  tone: 'neutral' as const,
                };
                const supply = supplyByVendor.get(row.profile.vendorId);
                return (
                  <button
                    key={row.profile.vendorId}
                    data-focus-target={focusTargetAttr('vendor', row.profile.vendorId)}
                    type="button"
                    onClick={() => {
                      setDrawerVendorId(row.profile.vendorId);
                      setProfileTab('overview');
                    }}
                    className="group flex flex-col justify-between gap-3.5 rounded-[var(--radius-md)] border border-border bg-bg p-4 text-left transition-all hover:border-ink hover:shadow-[var(--shadow-sm)] cursor-pointer"
                  >
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-2.5 w-full">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-ink group-hover:underline">
                          {localizedField(row.profile, 'businessNameBn', locale)}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-muted">
                          <span className="font-mono font-semibold text-ink/80">
                            {row.profile.vendorCode}
                          </span>
                          {' · '}
                          <span>{row.profile.ownerNameBn}</span>
                          {' · '}
                          <span className="font-mono">{row.profile.contactPhone}</span>
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <Badge status={meta.tone}>{t(meta.bn, meta.en)}</Badge>
                        {row.scorecard && (
                          <span
                            className={cn(
                              'font-mono text-[11px] font-bold',
                              row.scorecard.slaGrade === 'A+' || row.scorecard.slaGrade === 'A'
                                ? 'text-success'
                                : row.scorecard.slaGrade === 'B'
                                  ? 'text-warning'
                                  : 'text-danger'
                            )}
                          >
                            SLA {row.scorecard.slaGrade}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* 4 Monetary / Stock Cells */}
                    <div className="grid grid-cols-2 gap-2 w-full rounded-[var(--radius-sm)] border border-border bg-surface/40 p-2.5 text-xs">
                      <div>
                        <p className="text-[10px] text-muted">{t('মোট অর্জিত', 'Total Earned')}</p>
                        <p className="font-mono font-semibold tabular-nums text-ink">
                          {money(row.totalEarnedPoisha)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-muted">{t('পরিশোধিত', 'Paid')}</p>
                        <p className="font-mono font-semibold tabular-nums text-success">
                          {money(row.paidPoisha)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-muted">
                          {t('পাওনা / উত্তোলনযোগ্য', 'Owed / Avail')}
                        </p>
                        <p className="font-mono font-bold tabular-nums text-warning">
                          {money(row.totalOwedPoisha)}
                          <span className="block text-[10px] font-normal text-emerald-700 dark:text-emerald-300">
                            {t('উত্তোলন:', 'Avail:')} {money(row.balance.withdrawablePoisha)}
                          </span>
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-muted">{t('পণ্য ও স্টক', 'SKUs & Stock')}</p>
                        <p className="font-mono font-semibold tabular-nums text-ink">
                          {num(row.productsCount)} ({num(row.totalUnits)})
                          {supply && supply.unresolvedQty > 0 && (
                            <span className="block text-[10px] text-danger">
                              {num(supply.unresolvedQty)} {t('পিস বাকি', 'pcs due')}
                            </span>
                          )}
                        </p>
                      </div>
                    </div>

                    {/* Card Footer */}
                    <div className="flex items-center justify-between gap-2 w-full border-t border-border/70 pt-2.5 text-[11px] text-muted">
                      <span className="truncate font-mono">
                        {row.profile.payoutMethodBn}{isSuperAdmin && ` · ${row.profile.payoutAccountNo}`}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {(row.pendingPayoutCount > 0 || row.pendingRequests > 0) && (
                          <span className="font-semibold text-warning">
                            {row.pendingPayoutCount > 0 &&
                              t(`${row.pendingPayoutCount} পেআউট`, `${row.pendingPayoutCount} pay`)}
                            {row.pendingPayoutCount > 0 && row.pendingRequests > 0 && ' · '}
                            {row.pendingRequests > 0 &&
                              t(`${row.pendingRequests} অনুরোধ`, `${row.pendingRequests} req`)}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-0.5 font-semibold text-ink">
                          {t('৩৬০°', '360°')}
                          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </motion.div>
      )}

      {/* ====================================================================
          TAB 3: পেআউট ও এসক্রো (UNIFIED SETTLEMENT ENGINE)
         ==================================================================== */}
      {subTab === 'payouts' && !isSuperAdmin && <p role="status">{t('পেআউট রেজিস্টার শুধু সুপার অ্যাডমিনের জন্য।', 'The payout register requires Super Admin access.')}</p>}
      {subTab === 'payouts' && isSuperAdmin && (
        <VendorPayoutsLedgerPanel
          embedded
          locale={locale}
          isSuperAdmin={isSuperAdmin}
          currentUserRequiresTotp={currentUserRequiresTotp}
          initialShowReversals={openReversals}
          initialSubTab={payoutSubTab}
          initialVendorFilter={payoutVendorFilter}
          initialStatusFilter={payoutStatusFilter}
          openCreateMode={payoutCreateMode}
          vendorsEscrow={vendorsEscrow}
          ledgerEntries={ledgerEntries}
          returnResolutions={returnResolutions}
          maturityBatches={phase7Overview?.maturityBatches ?? []}
          ledgerReversals={phase7Overview?.ledgerReversals ?? []}
          availableOrderNos={orders.map((o) => o.orderNo!).filter(Boolean)}
          lockedEscrowDiagnostics={lockedEscrowDiagnostics}
          onRefreshWorkspace={refreshAll}
          onNotify={(msg, tone) => onNotify(msg, tone)}
          onOpenVendorProfile={(vendorId, initialTab) => {
            setDrawerVendorId(vendorId);
            setProfileTab(initialTab ?? 'overview');
            setSubTab('directory');
          }}
          onConsumeDeepLink={consumePayoutDeepLink}
        />
      )}

      {/* ====================================================================
          TAB 4: অনুমোদন ও স্টক কিউ (CONSIGNMENT QC, PRICE PROPOSALS, KYC)
         ==================================================================== */}
      {subTab === 'approvals' && (
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18 }}
          className="space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-border bg-surface p-4">
            <div className="min-w-0">
              <h3 className="font-bold text-ink">{t('ভেন্ডর অনুমোদন কিউ', 'Vendor approval queue')}</h3>
              <p className="mt-1 text-xs text-muted">{t('স্টক, দাম ও প্রোফাইলের আবেদন এখানে। টাকা ছাড় বা পরিশোধ আলাদা পেআউট বিভাগে।', 'Review stock, price, and profile requests here. Escrow releases and payments are handled in Payouts.')}</p>
            </div>
            {isSuperAdmin && <Button size="sm" variant="outline" onClick={() => setSubTab('payouts')}>{t('পেআউট বিভাগে যান', 'Go to payouts')}</Button>}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1 rounded-[var(--radius-md)] border border-border bg-surface p-1">
              {(
                [
                  ['all', t(`সব (${num(totalApprovalsPending)})`, `All (${num(totalApprovalsPending)})`)],
                  ['lots', t(`স্টক চালান (${num(pendingLots.length)})`, `Stock Lots (${num(pendingLots.length)})`)],
                  [
                    'proposals',
                    t(
                      `দাম প্রস্তাব (${num(pendingProposals.length)})`,
                      `Price Proposals (${num(pendingProposals.length)})`
                    ),
                  ],
                  [
                    'profile_kyc',
                    t(
                      `প্রোফাইল ও KYC (${num(pendingProfileRequests.length + pendingKycCount)})`,
                      `Profile & KYC (${num(pendingProfileRequests.length + pendingKycCount)})`
                    ),
                  ],
                ] as const
              ).filter(([key]) => isSuperAdmin || key !== 'profile_kyc').map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  data-approval={key}
                  onClick={() => setApprovalFilter(key)}
                  aria-pressed={approvalFilter === key}
                  className={cn(
                    'min-h-[36px] rounded-[var(--radius-sm)] px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                    approvalFilter === key
                      ? 'bg-bg text-ink font-semibold shadow-xs'
                      : 'text-muted hover:text-ink'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            <div
              data-focus-target={focusTargetAttr('section', 'vendor-approvals')}
              className="flex flex-wrap items-center gap-1"
            >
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

          {/* 1. Consignment Stock Lots QC */}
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
                      <div
                        key={lot.lotId}
                        data-focus-target={focusTargetAttr('lot', lot.lotId)}
                        className="p-3.5 space-y-2.5"
                      >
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

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted font-mono tabular-nums">
                          <span>
                            {t('পাঠানো:', 'Sent:')} <strong className="text-ink">{lot.dispatchedQty}</strong>
                          </span>
                          {lot.qcAcceptedQty !== null && (
                            <span>
                              {t('গৃহীত:', 'Accepted:')} <strong className="text-success">{lot.qcAcceptedQty}</strong>
                            </span>
                          )}
                          {lot.qcRejectedQty !== null && lot.qcRejectedQty > 0 && (
                            <span>
                              {t('বাতিল:', 'Rejected:')} <strong className="text-danger">{lot.qcRejectedQty}</strong>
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

          {/* 2. Price Proposals */}
          {(approvalFilter === 'all' || approvalFilter === 'proposals') && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-ink">
                  {t('ভেন্ডর মূল্য পরিবর্তন প্রস্তাব', 'Vendor Price Change Proposals')}
                </h3>
                <span className="font-mono text-xs text-muted tabular-nums">
                  {pendingProposals.length} {t('অপেক্ষমাণ', 'pending')} · {proposals.length} {t('মোট', 'total')}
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
                      <div
                        key={prop.proposalId}
                        data-focus-target={focusTargetAttr('proposal', prop.proposalId)}
                        className="p-3.5 space-y-2"
                      >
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

          {/* 3. Profile Requests & KYC */}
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
                      <div
                        key={req.requestId}
                        data-focus-target={focusTargetAttr('vendor_request', req.requestId)}
                      >
                        <VendorRequestRow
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
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <KycPanel locale={locale} mode="admin" />
              </div>
            </div>
          )}
        </motion.div>
      )}

      {/* ====================================================================
          TAB 5: CSV/JSON ও পারফরমেন্স (BULK IMPORT/EXPORT + SLA + COMMISSIONS)
         ==================================================================== */}
      {subTab === 'bulk_sla' && (
        <VendorsBulkSlaTab
          locale={locale}
          isSuperAdmin={isSuperAdmin}
          vendors={vendorsEscrow.map((v) => v.profile)}
          product360={product360}
          orders={orders}
          vendorScorecards={vendorScorecards}
          supplierOffers={supplierOffers}
          fulfillmentGroups={fulfillmentGroups}
          busyAction={busyAction}
          onPostWorkspace={postWorkspace}
          onRefreshAll={refreshAll}
          onNotify={onNotify}
          onOpenVendorProfile={(vendorId, initialTab) => {
            setDrawerVendorId(vendorId);
            setProfileTab(initialTab ?? 'overview');
          }}
        />
      )}

      {isSuperAdmin && subTab === 'history' && (
        <VendorHistoryPanel
          key={historyVendorId}
          locale={locale}
          initialVendorId={historyVendorId}
          refreshKey={historyRefreshKey}
          onProfile={(id) => { setDrawerVendorId(id); setProfileTab('overview'); }}
          canOpenProfile={(id) => unifiedVendors.some((v) => v.profile.vendorId === id)}
          onOpenOrderDetails={onOpenOrderDetails}
        />
      )}

      {/* ====================================================================
          360° VENDOR PROFILE DRAWER
         ==================================================================== */}
      <ResponsiveSheet
        manageFocus
        locale={locale}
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
            lockedEscrowDiagnostics={lockedEscrowDiagnostics?.items.filter(
              (item) => item.vendorId === selectedVendor.profile.vendorId
            )}
            orders={orders}
            manualCourierParcels={manualCourierParcels}
            busyAction={busyAction}
            onPostControl={postVendorControl}
            onPostWorkspace={postWorkspace}
            onOpenHistory={isSuperAdmin ? () => {
              setHistoryVendorId(selectedVendor.profile.vendorId);
              setDrawerVendorId(null);
              onClearFocusedVendor?.();
              setSubTab('history');
            } : undefined}
            onOpenPayouts={(mode) => openPayoutsForVendor(selectedVendor.profile.vendorId, mode)}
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
          NEW VENDOR ONBOARDING SHEET
         ==================================================================== */}
      <ResponsiveSheet
        manageFocus
        locale={locale}
        open={showNewVendorSheet}
        onOpenChange={setShowNewVendorSheet}
        title={t('নতুন ভেন্ডর যুক্ত করুন', 'Onboard New Vendor')}
        description={t(
          '১৫-প্রশ্নের কনসাইনমেন্ট চুক্তি ও পোর্টাল লগইনসহ নতুন ভেন্ডর তৈরি করুন।',
          'Create a vendor with its 15-question consignment agreement and portal login.'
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

export default VendorsUnifiedPanel;
