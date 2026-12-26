'use client';
import { renderQuickOrderTemplate } from './order-message-template';
import { OrderMessageChannelModal } from './order-message-channel-modal';
import { ForgotPasswordForm } from '@/components/auth/forgot-password';
import { AccountSecurity } from '@/components/security/account-security';
import { localizedField } from '@/lib/i18n/ui-text';

import { LocalizedText } from '@/components/ui/localized-text';
import { uiText } from '@/lib/i18n/ui-text';


// src/components/admin/admin-erp-client.tsx
// Phase 4A: Multi-Vendor Consignment Admin ERP Workspace
//   - Strict Login Screen (Username + Password + 6-Digit TOTP 2FA + 5-Attempt Lockout)
//   - Forced First-Login Password Rotation & TOTP 2FA Enrollment Gate
//   - Module M: Today Operational Command Screen (Role-Aware 1-Tap Queues)
//   - Module N: Orders Grid — One-Click Action System (Row + Bulk Actions, Next Best Action Chips, Mobile Bottom Sheet)
//   - Module A: Smart Order Entry (Live Phone History/Fraud Check, 24h Duplicate Guard, Profit-at-Entry, Stock Safety)
//   - Module P & RBAC: User Management (One-Time Temp Password + WhatsApp Share), 2FA Reset, Custom Role Matrix, & Immutable Audit Logs

import * as React from 'react';
import { TwoFactorSetup, normalizeTotpCodeInput } from '@/components/security/two-factor-setup';
import { PasswordStrengthChecklist } from '@/components/security/password-strength-checklist';
import {
  PASSWORD_MIN_LENGTH,
  suggestStrongPassword,
  validateStrongPassword,
} from '@/lib/security/password-policy';
import { Link } from 'wouter';
import { adminApiRequest, type AdminFetchOptions } from '@/lib/admin/admin-fetch';
import { tryParseNonNegativeTakaToPoisha } from '@/lib/admin/money-input';
import { lazyWithRetry } from '@/lib/lazy-with-retry';
import { cryptoRandomBase36 } from '@/lib/security/secure-id';
import { resolveWorkspaceLoadOutcome } from '@/lib/admin/workspace-load-state';
import type { AdminTabKey } from './admin-types';
import type { DashboardDestination } from './admin-command-dashboard';
import { dashboardDayKey } from './dashboard-summary';
import { countStockAlerts, summarizeStockAlertCounts } from '@/lib/admin/variant-stock';
import { resolveVisibleFinanceTabs } from '@/lib/admin/finance-analytics';
import type {
  AdminCustomerAccountSummary,
  AdminGuestCustomerProfileSummary,
} from './customer-admin-controls';

/**
 * Custom API request wrapper for Admin ERP dashboard.
 * Wraps 'fetch' calls internally to inject session/CSRF authentication headers
 * and handle request/response logging, preventing the runtime TypeError:
 * 'Cannot set property fetch of #<Window> which has only a getter'.
 */
const customApiRequest = (
  input: RequestInfo | URL,
  init?: AdminFetchOptions
): Promise<Response> => {
  return adminApiRequest(input, init);
};

// Internal API client reference — replaces any window.fetch overrides
const fetch = customApiRequest;
import {
  ShieldCheck,
  Lock,
  LogOut,
  ClipboardList,
  PlusCircle,
  Users,
  CheckCircle2,
  AlertCircle,
  MessageSquare,
  Truck,
  RefreshCw,
  KeyRound,
  LayoutDashboard,
  Package,
  Store,
  Minus,
  Trash2,
  Printer,
  TrendingUp,
  Sliders,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Menu,
  ArrowUpRight,
  Activity,
  BarChart3,
  ShieldAlert,
  Eye,
  EyeOff,
  Unlock,
  X,
  RotateCcw,
  Tag,
  UserCheck,
  Pencil,
} from 'lucide-react';
import type {
  CourierProvider,
  OrderSource,
  OrderStatus,
} from '@/types/database.types';
import type { OrderGridRowDTO } from '@/types/domain';
import type {
  ImmutableAuditLogRecord,
  RoleDefinitionRecord,
  SanitizedAdminUserDTO,
} from '@/lib/admin/phase4a-service';
import type {
  Courier360ProviderSummary,
  CourierClaimRecord,
  CourierRemittanceLedgerRecord,
  DistrictRateOverrideRecord,
  ImmutableVendorLedgerRecord,
  ManualCourierAccountsSummary,
  ManualCourierParcelRecord,
  PickupBatchRecord,
  PrintTemplateConfig,
  ReturnResolutionRecord,
  VendorPayoutRequestRecord,
  VendorProfileRecord,
} from '@/lib/admin/phase4b-service';
import type { PdfDesignConfigDTO, CourierConfigUI } from './print-engine-panel';
import type { OrderPackagingRecord } from '@/types/domain';
import type {
  AutomationExecutionLogRecord,
  AutomationRuleRecord,
  ExpenseLedgerRecord,
  MaskedCredentialStatusDTO,
  MessageDispatchLogRecord,
  MessageTemplateRecord,
  MoneyMapAndPnlDTO,
  Product360VariantDTO,
  ScheduledJobRecord,
  SheetsSyncJobRecord,
} from '@/lib/admin/phase4c-service';
import type {
  AboutContactPageSettings,
  CategoryRecord,
  CustomerInquiryRecord,
  InternalProductRecord,
  SiteSettingsRecord,
  PublicSafeSiteSettingsDTO,
} from '@/lib/db/repository';
import type { PromoRuleInput, VendorEscrowBalance } from '@/types/domain';
import {
  getDistrictById,
  getDistrictDeliveryRates,
} from '@/lib/geo/bd-geocode';
import {
  applyBasisPointsHalfUp,
  buildOrderItemPricingSnapshot,
  calculateAutoNetProfit,
  calculateDeliveryCharge,
  calculatePromoDiscount,
  formatPoishaToBdt,
} from '@/lib/money';
import {
  evaluateAddressQuality,
  normalizeBdPhone,
} from '@/lib/validators';
import { useLocaleStore } from '@/store/use-locale-store';
import { Badge, Button, Card, FunctionInfoBadge, Input } from '../ui/primitives';
import { ResponsiveSheet } from '../ui/responsive-sheet';
import type { MessagingHubSubTab } from './messaging-hub-panel';
import type { VendorsUnifiedSubTab } from './vendors-unified-panel';
import type { PayoutsLedgerSubTab } from './vendor-payouts-ledger-panel';
import type { AdminPayoutStatus } from '@/lib/vendor/vendor-types';
import type { SecurityResetTarget } from './users-rbac-panel';
import { roleDisplayName } from '@/lib/admin/role-display';
import { productImageFallback } from '@/lib/storefront/product-image';
import {
  addSmartOrderCartItem,
  resolveProductVariantImage,
  setSmartOrderCartItemQuantity,
  switchSmartOrderCartVariant,
  type SmartOrderCartItem,
} from '@/lib/admin/smart-order-cart';
import { SmartCatalogProductPicker } from './smart-catalog-product-picker';
import { SmartRecentOrdersPanel } from './smart-recent-orders-panel';
import { parseSocialOrderMessage } from '@/lib/admin/smart-order-paste-parser';

const SMART_ORDER_DRAFT_STORAGE_KEY = 'pb_smart_order_draft_v1';
import type {
  ConsignmentLifecycleDryRunDTO,
  Phase5AuditReportDTO,
  RoleSanitizationInspectionDTO,
} from '@/lib/admin/phase5-service';
import type { ModeratedReviewItemDTO, Phase6WorkspaceOverviewDTO } from '@/lib/admin/phase6-service';
import type { Phase7WorkspaceOverviewDTO } from '@/lib/admin/phase7-service';
import { OperationalHelpModal } from './operational-help-modal';
import { AdminNotificationCenter } from './admin-notification-center';
const PrintEnginePanel = lazyWithRetry(() =>
  import('./print-engine-panel').then((m) => ({ default: m.PrintEnginePanel })),
);
const CrmContactsPanel = lazyWithRetry(() =>
  import('./crm-contacts-panel').then((m) => ({ default: m.CrmContactsPanel })),
);
const MessagingHubPanel = lazyWithRetry(() =>
  import('./messaging-hub-panel').then((m) => ({ default: m.MessagingHubPanel })),
);
const SyncHealthPanel = lazyWithRetry(() =>
  import('./sync-health-panel').then((m) => ({ default: m.SyncHealthPanel })),
);
const AnalyticsPanel = lazyWithRetry(() =>
  import('./analytics-panel').then((m) => ({ default: m.AnalyticsPanel })),
);
const Courier360AndRatesPanel = lazyWithRetry(() =>
  import('./courier-and-escrow-panel').then((m) => ({ default: m.Courier360AndRatesPanel })),
);
const VendorsUnifiedPanel = lazyWithRetry(() =>
  import('./vendors-unified-panel').then((m) => ({ default: m.VendorsUnifiedPanel })),
);
const FinanceProduct360AndExpensesPanel = lazyWithRetry(() =>
  import('./phase4c-panels').then((m) => ({ default: m.FinanceProduct360AndExpensesPanel })),
);
const SuperAdminControlCenterPanel = lazyWithRetry(() =>
  import('./phase4c-panels').then((m) => ({ default: m.SuperAdminControlCenterPanel })),
);
const Phase5ReadinessPanel = lazyWithRetry(() =>
  import('./phase5-readiness-panel').then((m) => ({ default: m.Phase5ReadinessPanel })),
);
const UsersRbacPanel = lazyWithRetry(() =>
  import('./users-rbac-panel').then((m) => ({ default: m.UsersRbacPanel })),
);
const ProductManagementStudioPanel = lazyWithRetry(() =>
  import('./product-studio-panel').then((m) => ({ default: m.ProductManagementStudioPanel })),
);
const CourierBulkCsvPanel = lazyWithRetry(() =>
  import('./courier-bulk-csv-panel').then((m) => ({ default: m.CourierBulkCsvPanel })),
);
// The dashboard pulls in the chart/animation layer, which the storefront never needs, so it is
// split into its own chunk and requested only when an admin actually lands on it.
const AdminCommandDashboard = lazyWithRetry(() =>
  import('./admin-command-dashboard').then((module) => ({ default: module.AdminCommandDashboard })),
);
const ExecutiveDashboard = lazyWithRetry(() => import('./executive-dashboard'));
import {
  OrderDispatchSheet,
  type DispatchSheetMode,
  type DispatchSubmitPayload,
} from './order-dispatch-sheet';
import { OrdersGridMinimal } from './orders-grid-minimal';
import { OrderDetailsSheet } from './order-details-sheet';
const OrderPrintPreviewSheet = lazyWithRetry(() =>
  import('./order-print-preview-sheet').then((m) => ({ default: m.OrderPrintPreviewSheet })),
);
import {
  focusTargetAttr,
  useEntityHighlight,
  type FocusHighlight,
  type FocusScope,
} from './admin-deep-link';
import type { LowStockQuickItem } from './dashboard-command-overview';
import type { AdminNotificationItem } from './admin-notification-center';
import {
  filterOrdersMinimal,
  findClientDuplicateBkashTrx,
  type OrderQueueFilter,
  type OrderStageTab,
  type PendingMfsSubmissionLike,
} from '@/lib/admin/order-management';
import {
  composeCourierRecipientArea,
  deriveCourierFieldsFromAddress,
  extractLocalityArea,
  resolveCourierGeoForAddress,
} from '@/lib/geo/bd-courier-geo';
import {
  getDivisionForDistrict,
  resolveDirectoryDefaultsForGeo,
} from '@/lib/geo/bd-address-directory';
import { BangladeshAddressPicker } from '@/components/geo/bangladesh-address-picker';
import { summarizeProductIntake } from '@/lib/catalog/product-intake';
import { resolveStockIntakeOptions } from '@/lib/admin/stock-intake-options';
import type { StockIntakeVariantDTO } from '@/lib/admin/phase4c-service';

export interface AdminErpClientProps {
  siteSettings: PublicSafeSiteSettingsDTO;
}

type EnrichedOrderRow = Partial<OrderGridRowDTO> & {
  callAttempts: number;
  callStatus?:
    | 'pending'
    | 'confirmed_yes'
    | 'not_answered_busy'
    | 'cancelled_no'
    | 'call_back_requested';
  callStatusNote?: string;
  internalStaffNote?: string;
  paymentTransactions?: Array<{
    trxId: string;
    provider: 'bkash' | 'nagad' | 'rocket';
    amountPoisha: number;
    status: string;
    submittedAt: string;
  }>;
  items?: Array<{
    productId: string;
    variantId: string;
    productNameBn: string;
    variantTitleBn: string;
    publicSku: string;
    quantity: number;
    unitSalePricePoisha: number;
    lineSubtotalPoisha: number;
  }>;
};

interface WorkspaceSnapshotResponse {
  manualPaymentSubmissions?: PendingMfsSubmissionLike[];
  csrfToken?: string;
  emergencyStopActive?: boolean;
  siteSettings?: SiteSettingsRecord;
  authorized: boolean;
  requiresFirstLoginGate?: boolean;
  errorBn?: string;
  currentUser?: SanitizedAdminUserDTO;
  activeRole?: RoleDefinitionRecord;
  orders?: EnrichedOrderRow[];
  products?: Array<Partial<InternalProductRecord>>;
  users?: SanitizedAdminUserDTO[];
  roles?: RoleDefinitionRecord[];
  auditLogs?: ImmutableAuditLogRecord[];
  todayQueues?: {
    callToConfirmCount: number;
    fixAddressCount: number;
    verifyBkashCount: number;
    readyToPackCount: number;
    readyToBookCourierCount: number;
    awaitingCodRemittanceCount: number;
    lowStockVariantsCount: number;
    missingCourierInfoCount?: number;
  };
  printConfig?: PrintTemplateConfig;
  printConfigV2?: PdfDesignConfigDTO;
  courierConfigs?: CourierConfigUI[];
  courierHubProviders?: import('@/types/domain').CourierProviderPublicDTO[];
  orderPackagingRecords?: OrderPackagingRecord[];
  districtRates?: DistrictRateOverrideRecord[];
  courier360?: Courier360ProviderSummary[];
  manualCourierParcels?: ManualCourierParcelRecord[];
  courierAccountsSummary?: ManualCourierAccountsSummary | null;
  pickupBatches?: PickupBatchRecord[];
  remittanceLedger?: CourierRemittanceLedgerRecord[];
  courierClaims?: CourierClaimRecord[];
  vendorEscrow?: {
    vendors: Array<{
      profile: VendorProfileRecord;
      balance: VendorEscrowBalance;
    }>;
    ledgerEntries: ImmutableVendorLedgerRecord[];
    payoutRequests: VendorPayoutRequestRecord[];
    returnResolutions: ReturnResolutionRecord[];
    lockedEscrowDiagnostics?: import('./vendor-escrow-release-form').LockedEscrowDiagnosticsSummary | null;
  };
  product360?: Product360VariantDTO[];
  /** Minimal variant picker rows for the stock receiving forms (all non-vendor roles). */
  stockIntakeVariants?: StockIntakeVariantDTO[];
  moneyMapPnl?: MoneyMapAndPnlDTO | null;
  expenses?: ExpenseLedgerRecord[];
  promoCodes?: PromoRuleInput[];
  blacklistedPhones?: Record<
    string,
    string | { reasonBn: string; blacklistedAt?: string }
  >;
  messageTemplates?: MessageTemplateRecord[];
  messageLogs?: MessageDispatchLogRecord[];
  automationKillSwitchActive?: boolean;
  automationRules?: AutomationRuleRecord[];
  automationLogs?: AutomationExecutionLogRecord[];
  sheetsSyncHistory?: SheetsSyncJobRecord[];
  maskedCredentials?: MaskedCredentialStatusDTO[];
  notificationEmailSettings?: {
    enabled: boolean;
    adminEmail: string;
    fromEmail: string;
    events: Record<string, boolean>;
    resendEnabled?: boolean;
    brevoEnabled?: boolean;
    primaryProvider?: 'resend' | 'brevo';
    fallbackEnabled?: boolean;
    resendKeyConfigured: boolean;
    brevoKeyConfigured?: boolean;
  } | null;
  notificationEmailLogs?: Array<{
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
    attempts?: Array<{
      provider: 'resend' | 'brevo';
      role: 'primary' | 'fallback' | 'direct_test';
      attemptedAt: string;
      durationMs: number;
      ok: boolean;
      httpStatus?: number;
      messageId?: string;
      errorEn?: string;
    }>;
    createdAt: string;
  }>;
  scheduledJobs?: ScheduledJobRecord[];
  phase5Audit?: Phase5AuditReportDTO | null;
  phase5RoleInspection?: RoleSanitizationInspectionDTO | null;
  phase5LifecycleDryRun?: ConsignmentLifecycleDryRunDTO | null;
  phase6Overview?: Phase6WorkspaceOverviewDTO | null;
  moderatedReviews?: ModeratedReviewItemDTO[];
  canModerateProductReviews?: boolean;
  phase7Overview?: Phase7WorkspaceOverviewDTO | null;
  categories?: CategoryRecord[];
  vendors?: VendorProfileRecord[];
  vendorSupportTickets?: Array<{
    ticketId: string;
    vendorId: string;
    vendorCode: string;
    vendorNameBn: string;
    subject: string;
    status: 'open' | 'closed';
    lastSender: 'vendor' | 'admin';
    messageCount: number;
    updatedAt: string;
  }>;
  pendingVendorRequests?: Array<{
    requestId: string;
    vendorId: string;
    vendorCode: string;
    vendorNameBn: string;
    kind: string;
    summaryBn?: string;
    createdAt: string;
  }>;
  pendingVendorKycDocs?: Array<{
    documentId: string;
    vendorId: string;
    vendorCode: string;
    vendorNameBn: string;
    category: string;
    createdAt: string;
  }>;
  inquiries?: CustomerInquiryRecord[];
  aboutContactPage?: AboutContactPageSettings;
  customerAccounts?: AdminCustomerAccountSummary[];
  guestCustomerProfiles?: AdminGuestCustomerProfileSummary[];
  returnWindowHours?: number;
}

/** Customer-facing order status uses a secret, expiring token, not a sequential order number. */
function getOrderStatusUrl(order: Partial<OrderGridRowDTO>): string {
  const token = order.secureTrackingToken?.trim();
  if (!token || !/^trk_[a-zA-Z0-9]+$/.test(token) || typeof window === 'undefined' ||
      (order.trackingTokenExpiresAt && Date.parse(order.trackingTokenExpiresAt) <= Date.now())) return '';
  return `${window.location.origin}/order-tracking/${encodeURIComponent(token)}`;
}

// Each existing page has exactly one home in the navigation; role filtering still
// happens on the original items, not on these presentation groups.
const ADMIN_NAV_GROUPS: Array<{ id: string; bn: string; en: string; keys: AdminTabKey[] }> = [
  { id: 'overview', bn: 'ওভারভিউ', en: 'Overview', keys: ['dashboard'] },
  { id: 'orders', bn: 'অর্ডার ও ডেলিভারি', en: 'Orders & Delivery', keys: ['orders_grid', 'smart_order_entry', 'courier_360', 'print_engine'] },
  { id: 'catalog', bn: 'পণ্য ও ক্যাটালগ', en: 'Products & Catalog', keys: ['product_studio'] },
  { id: 'vendors', bn: 'ভেন্ডরস', en: 'Vendors', keys: ['vendors'] },
  { id: 'finance', bn: 'ফাইন্যান্স', en: 'Finance', keys: ['finance_product360'] },
  { id: 'operations', bn: 'সিআরএম ও মেসেজিং', en: 'CRM & Messaging', keys: ['crm_contacts', 'messaging_hub'] },
  { id: 'settings', bn: 'সিস্টেম ও নিরাপত্তা', en: 'System & Security', keys: ['sync_health', 'visitor_analytics', 'phase5_readiness', 'users_and_rbac', 'control_center'] },
];

/**
 * Navigation groups keep a single hue accent each (only a 2px dot, and the number
 * chip when active) on top of one calm surface system. The previous version gave
 * every group its own gradient card, icon tint and badge colour, which made a
 * 15-item rail read as a rainbow and was the main source of "অতিরিক্ত কমপ্লেক্স".
 */
const NAV_GROUP_THEMES: Record<
  string,
  {
    headerTint: string;
    chipNum: string;
    dot: string;
    activeCard: string;
    activeBar: string;
    activeIcon: string;
    restIcon: string;
    activeBadge: string;
    hoverItem: string;
  }
> = {
  overview: {
    headerTint: 'text-ink',
    chipNum: 'border-border bg-bg text-muted',
    dot: 'bg-emerald-500',
    activeCard: 'border-border bg-bg text-ink shadow-[var(--shadow-xs)]',
    activeBar: 'bg-ink',
    activeIcon: 'bg-ink text-bg',
    restIcon: 'bg-bg text-muted group-hover:text-ink',
    activeBadge: 'bg-ink text-bg',
    hoverItem: 'hover:border-border hover:bg-bg',
  },
  orders: {
    headerTint: 'text-ink',
    chipNum: 'border-border bg-bg text-muted',
    dot: 'bg-blue-500',
    activeCard: 'border-border bg-bg text-ink shadow-[var(--shadow-xs)]',
    activeBar: 'bg-ink',
    activeIcon: 'bg-ink text-bg',
    restIcon: 'bg-bg text-muted group-hover:text-ink',
    activeBadge: 'bg-ink text-bg',
    hoverItem: 'hover:border-border hover:bg-bg',
  },
  catalog: {
    headerTint: 'text-ink',
    chipNum: 'border-border bg-bg text-muted',
    dot: 'bg-amber-500',
    activeCard: 'border-border bg-bg text-ink shadow-[var(--shadow-xs)]',
    activeBar: 'bg-ink',
    activeIcon: 'bg-ink text-bg',
    restIcon: 'bg-bg text-muted group-hover:text-ink',
    activeBadge: 'bg-ink text-bg',
    hoverItem: 'hover:border-border hover:bg-bg',
  },
  vendors: {
    headerTint: 'text-ink',
    chipNum: 'border-border bg-bg text-muted',
    dot: 'bg-cyan-500',
    activeCard: 'border-border bg-bg text-ink shadow-[var(--shadow-xs)]',
    activeBar: 'bg-ink',
    activeIcon: 'bg-ink text-bg',
    restIcon: 'bg-bg text-muted group-hover:text-ink',
    activeBadge: 'bg-ink text-bg',
    hoverItem: 'hover:border-border hover:bg-bg',
  },
  finance: {
    headerTint: 'text-ink',
    chipNum: 'border-border bg-bg text-muted',
    dot: 'bg-violet-500',
    activeCard: 'border-border bg-bg text-ink shadow-[var(--shadow-xs)]',
    activeBar: 'bg-ink',
    activeIcon: 'bg-ink text-bg',
    restIcon: 'bg-bg text-muted group-hover:text-ink',
    activeBadge: 'bg-ink text-bg',
    hoverItem: 'hover:border-border hover:bg-bg',
  },
  operations: {
    headerTint: 'text-ink',
    chipNum: 'border-border bg-bg text-muted',
    dot: 'bg-sky-500',
    activeCard: 'border-border bg-bg text-ink shadow-[var(--shadow-xs)]',
    activeBar: 'bg-ink',
    activeIcon: 'bg-ink text-bg',
    restIcon: 'bg-bg text-muted group-hover:text-ink',
    activeBadge: 'bg-ink text-bg',
    hoverItem: 'hover:border-border hover:bg-bg',
  },
  settings: {
    headerTint: 'text-ink',
    chipNum: 'border-border bg-bg text-muted',
    dot: 'bg-slate-500',
    activeCard: 'border-border bg-bg text-ink shadow-[var(--shadow-xs)]',
    activeBar: 'bg-ink',
    activeIcon: 'bg-ink text-bg',
    restIcon: 'bg-bg text-muted group-hover:text-ink',
    activeBadge: 'bg-ink text-bg',
    hoverItem: 'hover:border-border hover:bg-bg',
  },
};

export function AdminErpClient({ siteSettings: publicSettings }: AdminErpClientProps) {
  const locale = useLocaleStore((s) => s.adminLocale);
  const toggleLocale = useLocaleStore((s) => s.toggleAdminLocale);
  React.useEffect(() => { document.documentElement.lang = locale; }, [locale]);

  // Strict Authentication & First-Login Gate State
  const [isCheckingSession, setIsCheckingSession] = React.useState(true);
  const [workspaceLoadFailed, setWorkspaceLoadFailed] = React.useState(false);
  // HTTP status behind the failure banner (0 = the request never reached the service).
  // Kept so the notice can name the real cause instead of a generic apology.
  const [workspaceLoadStatus, setWorkspaceLoadStatus] = React.useState<number | null>(null);
  const [snapshot, setSnapshot] =
    React.useState<WorkspaceSnapshotResponse | null>(null);
  const [snapshotLoadedAt, setSnapshotLoadedAt] = React.useState<Date | null>(null);
  const siteSettings = snapshot?.siteSettings ?? publicSettings;

  // Login Form State
  const [loginUsername, setLoginUsername] = React.useState('');
  const [loginPassword, setLoginPassword] = React.useState('');
  const [showLoginPassword, setShowLoginPassword] = React.useState(false);
  const [loginTotp, setLoginTotp] = React.useState('');
  const [loginTotpEnabled, setLoginTotpEnabled] = React.useState(false);
  const [loginLoading, setLoginLoading] = React.useState(false);
  const [loginError, setLoginError] = React.useState<string | null>(null);
  const [previewSetupAvailable, setPreviewSetupAvailable] = React.useState(false);
  const [previewNewPass, setPreviewNewPass] = React.useState('');
  const [previewSetupBusy, setPreviewSetupBusy] = React.useState(false);
  const [previewSetupError, setPreviewSetupError] = React.useState<string | null>(null);

  // First-Login Gate State
  const [gateUser, setGateUser] = React.useState<SanitizedAdminUserDTO | null>(
    null
  );
  const [gateCurrentPass, setGateCurrentPass] = React.useState('');
  const [gateNewPass, setGateNewPass] = React.useState('');
  const [gateTotp, setGateTotp] = React.useState('');
  const [gateTotpUri, setGateTotpUri] = React.useState<string | null>(null);
  const [gateTotpSecret, setGateTotpSecret] = React.useState<string | null>(null);
  const [gateError, setGateError] = React.useState<string | null>(null);
  const [gateSubmitting, setGateSubmitting] = React.useState(false);
  const [authTwoFactorActive, setAuthTwoFactorActive] = React.useState(false);
  const [isBypassSession, setIsBypassSession] = React.useState(false);
  const [profileSheetOpen, setProfileSheetOpen] = React.useState(false);

  const syncAuthState = React.useCallback(async (isCancelled?: () => boolean) => {
    try {
      const res = await fetch('/api/admin/auth', { cache: 'no-store' });
      const data = (await res.json()) as {
        twoFactorLoginEnabled?: boolean;
        defaultAdminUsername?: string;
        previewSetupAvailable?: boolean;
        csrfToken?: string;
        isBypassSession?: boolean;
        user?: { twoFactorActive?: boolean } | null;
      };
      if (isCancelled?.()) return;
      if (data.csrfToken && typeof window !== 'undefined') {
        window.sessionStorage.setItem('bg_admin_csrf_token', data.csrfToken);
      }
      setLoginTotpEnabled(data.twoFactorLoginEnabled === true);
      if (data.defaultAdminUsername) setLoginUsername(data.defaultAdminUsername);
      setPreviewSetupAvailable(data.previewSetupAvailable === true);
      setIsBypassSession(Boolean(data.isBypassSession));
      setAuthTwoFactorActive(Boolean(data.user?.twoFactorActive));
    } catch {
      if (!isCancelled?.()) setLoginTotpEnabled(true);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    void syncAuthState(() => !active);
    return () => { active = false; };
  }, [syncAuthState]);

  // Workspace Navigation & Toast Banner State
  const [activeTab, setActiveTab] = React.useState<AdminTabKey>('dashboard');
  const [dashboardEntry, setDashboardEntry] = React.useState<DashboardDestination | null>(null);
  const focusWorkspaceOnChange = React.useRef(false);
  const skipNextTabScrollReset = React.useRef(false);
  const workspaceBody = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    if (activeTab === 'dashboard') setDashboardEntry(null);
    if (!focusWorkspaceOnChange.current) return;
    focusWorkspaceOnChange.current = false;
    workspaceBody.current?.focus({ preventScroll: true });
    if (skipNextTabScrollReset.current) {
      skipNextTabScrollReset.current = false;
      return;
    }
    window.scrollTo(0, 0);
  }, [activeTab]);
  const [vendorsSubTab, setVendorsSubTab] = React.useState<VendorsUnifiedSubTab>('overview');
  const [focusedVendorId, setFocusedVendorId] = React.useState<string | null>(null);
  const [vendorsStatusFilter, setVendorsStatusFilter] = React.useState<
    'all' | 'active' | 'pending_onboarding' | 'suspended'
  >('all');
  const [vendorsApprovalFilter, setVendorsApprovalFilter] = React.useState<
    'all' | 'lots' | 'proposals' | 'profile_kyc'
  >('all');
  const [payoutsSubTab, setPayoutsSubTab] = React.useState<PayoutsLedgerSubTab>('register');
  const [payoutsVendorFilter, setPayoutsVendorFilter] = React.useState<string | null>(null);
  const [payoutsStatusFilter, setPayoutsStatusFilter] = React.useState<'all' | AdminPayoutStatus>('all');
  const [payoutsOpenCreateMode, setPayoutsOpenCreateMode] = React.useState<'request' | 'direct' | null>(null);
  const [messagingSubTab, setMessagingSubTab] = React.useState<MessagingHubSubTab>('customer');
  const [focusedInquiryId, setFocusedInquiryId] = React.useState<string | null>(null);
  const [focusedSupportTicketId, setFocusedSupportTicketId] = React.useState<string | null>(null);
  const [focusedProductId, setFocusedProductId] = React.useState<string | null>(null);
  const [focusedVariantId, setFocusedVariantId] = React.useState<string | null>(null);
  const [productStudioViewNonce, setProductStudioViewNonce] = React.useState<number>(0);
  const [productStudioStockView, setProductStudioStockView] = React.useState<
    'all' | 'stock' | 'low_stock' | 'out_of_stock' | 'drafts' | 'reviews'
  >('all');
  const [crmAbandonedNonce, setCrmAbandonedNonce] = React.useState<number>(0);
  const [dashboardExpandSection, setDashboardExpandSection] = React.useState<
    'reconciliation' | 'alerts' | null
  >(null);
  const [focusHighlight, setFocusHighlight] = React.useState<FocusHighlight | null>(null);
  const triggerFocusHighlight = React.useCallback((scope: FocusScope, id: string) => {
    if (!id) return;
    skipNextTabScrollReset.current = true;
    setFocusHighlight({ scope, id, nonce: Date.now() });
  }, []);
  useEntityHighlight(focusHighlight, {
    onSettled: () => setFocusHighlight(null),
  });
  const [controlInitialSection, setControlInitialSection] = React.useState<'storefront' | 'about_cms' | 'operations' | 'vault' | 'jobs_backups'>('storefront');
  const [courierInitialTab, setCourierInitialTab] = React.useState<{
    tab: 'overview' | 'profiles' | 'bulk_export' | 'district_rates';
    nonce: number;
  } | null>(null);
  const handleNavigateSetup = React.useCallback(
    (target: {
      tab: 'messaging_hub' | 'control_center' | 'courier_360';
      controlSection?: 'storefront' | 'about_cms' | 'operations' | 'vault' | 'jobs_backups';
      messagingSubTab?: MessagingHubSubTab;
      courierTab?: 'overview' | 'profiles' | 'bulk_export' | 'district_rates';
    }) => {
      if (target.tab === 'control_center') {
        setControlInitialSection(target.controlSection ?? 'operations');
        setActiveTab('control_center');
        return;
      }
      if (target.tab === 'messaging_hub') {
        if (target.messagingSubTab) setMessagingSubTab(target.messagingSubTab);
        setActiveTab('messaging_hub');
        return;
      }
      if (target.courierTab) {
        setCourierInitialTab({ tab: target.courierTab, nonce: Date.now() });
      }
      setActiveTab('courier_360');
    },
    []
  );
  const [openNavGroups, setOpenNavGroups] = React.useState<string[]>(['overview', 'settings']);
  React.useEffect(() => {
    const group = ADMIN_NAV_GROUPS.find((entry) => entry.keys.includes(activeTab));
    if (group) setOpenNavGroups((open) => open.includes(group.id) ? open : [...open, group.id]);
  }, [activeTab]);
  const [helpModalTab, setHelpModalTab] = React.useState<AdminTabKey | null>(null);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = React.useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = React.useState(false);
  React.useEffect(() => {
    if (!isMobileSidebarOpen) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsMobileSidebarOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMobileSidebarOpen]);
  const [actionFeedback, setActionFeedback] = React.useState<{
    type: 'success' | 'error' | 'warning';
    text: string;
  } | null>(null);

  // Track top sticky preview banner height so sticky sidebar and top bar never clip below the viewport
  const [previewBannerHeight, setPreviewBannerHeight] = React.useState(0);
  React.useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const measureBanner = () => {
      const banner = document.querySelector('body > [role="status"]') as HTMLElement | null;
      const height = banner ? Math.ceil(banner.getBoundingClientRect().height) : 0;
      setPreviewBannerHeight(height);
      document.documentElement.style.setProperty('--preview-banner-h', `${height}px`);
    };
    measureBanner();
    window.addEventListener('resize', measureBanner);
    return () => {
      window.removeEventListener('resize', measureBanner);
      document.documentElement.style.removeProperty('--preview-banner-h');
    };
  }, []);

  // Track in-flight order actions to prevent duplicate double-click submissions
  const [pendingActionOrderNos, setPendingActionOrderNos] = React.useState<string[]>([]);

  // Admin Notification System Items (consumed by header <AdminNotificationCenter />)
  const allNotifications = React.useMemo(() => {
    if (!snapshot) return [];
    const list: Array<
      AdminNotificationItem & {
        targetTab: AdminTabKey;
      }
    > = [];

    // 0. System, Security, Audit & Email Alerts
    if (snapshot.emergencyStopActive) {
      list.push({
        id: 'sys-emergency-stop',
        type: 'system_alert',
        titleBn: 'জরুরি কার্যক্রম বন্ধ (Emergency Stop) চালু আছে',
        titleEn: 'Emergency Stop Is Active',
        descBn: 'নতুন অর্ডার, পেমেন্ট ও ব্যবসায়িক কার্যক্রম সাময়িকভাবে ব্লক করা হয়েছে।',
        descEn: 'New orders, payouts, and business mutations are currently blocked.',
        timestampBn: 'জরুরি',
        timestampEn: 'Critical',
        targetTab: 'control_center',
        deepLink: { kind: 'system_alert', tab: 'control_center', section: 'emergency_stop' },
        severity: 'danger',
      });
    }

    if (
      snapshot.notificationEmailSettings?.enabled &&
      !snapshot.notificationEmailSettings.resendKeyConfigured &&
      !snapshot.notificationEmailSettings.brevoKeyConfigured
    ) {
      list.push({
        id: 'sys-resend-key-missing',
        type: 'system_alert',
        titleBn: 'অ্যাডমিন ইমেইল অ্যালার্ট চালু, কিন্তু কোনো Email API Key নেই',
        titleEn: 'Order Email Alerts Enabled Without Email API Key',
        descBn: 'কন্ট্রোল সেন্টারে Resend বা Brevo API Key সেভ না করা পর্যন্ত ইমেইল যাবে না।',
        descEn: 'Configure a Resend or Brevo API Key in Control Center so alerts can deliver.',
        timestampBn: 'কনফিগ',
        timestampEn: 'Config',
        targetTab: 'control_center',
        deepLink: { kind: 'system_alert', tab: 'control_center', section: 'email_settings' },
        severity: 'warning',
      });
    }

    if (snapshot.notificationEmailLogs) {
      for (const emailLog of snapshot.notificationEmailLogs
        .filter((e) => e.status === 'failed')
        .slice(0, 5)) {
        list.push({
          id: `sys-email-fail-${emailLog.id}`,
          type: 'system_alert',
          titleBn: `ইমেইল পাঠানো ব্যর্থ: ${emailLog.orderNo}`,
          titleEn: `Email Alert Failed: ${emailLog.orderNo}`,
          descBn: `${emailLog.subject} (${emailLog.recipientMasked}) — ${emailLog.errorEn ?? 'ডেলিভারি ব্যর্থ'}`,
          descEn: `${emailLog.subject} (${emailLog.recipientMasked}) — ${emailLog.errorEn ?? 'Delivery failed'}`,
          timestampBn: 'ইমেইল ব্যর্থ',
          timestampEn: 'Email Failed',
          targetTab: 'control_center',
          deepLink: {
            kind: 'system_alert',
            tab: 'control_center',
            section: 'email_logs',
            emailLogId: emailLog.id,
          },
          severity: 'warning',
        });
      }
    }

    if (
      snapshot.phase5Audit &&
      snapshot.phase5Audit.passedChecks < snapshot.phase5Audit.totalChecks
    ) {
      list.push({
        id: 'sys-phase5-audit',
        type: 'system_alert',
        titleBn: `অডিট চেক সতর্কতা: ${snapshot.phase5Audit.passedChecks}/${snapshot.phase5Audit.totalChecks} পাস`,
        titleEn: `Pre-Launch Audit Alert: ${snapshot.phase5Audit.passedChecks}/${snapshot.phase5Audit.totalChecks} Passed`,
        descBn: 'অবশিষ্ট নিরাপত্তা ও অপারেশনাল চেকগুলো অডিট রিপোর্ট ট্যাব থেকে যাচাই করুন।',
        descEn: 'Review remaining readiness checks in the Audit Reports tab.',
        timestampBn: 'অডিট',
        timestampEn: 'Audit',
        targetTab: 'phase5_readiness',
        deepLink: { kind: 'system_alert', tab: 'phase5_readiness' },
        severity: 'warning',
      });
    }

    // 1. Vendor Approvals, Payouts, Stock Lots, Proposals, KYC, Reversals & Support
    if (snapshot.vendorEscrow?.vendors) {
      for (const v of snapshot.vendorEscrow.vendors) {
        if (v.profile.status === 'pending_onboarding') {
          list.push({
            id: `vendor-appr-${v.profile.vendorId}`,
            type: 'vendor_approval',
            titleBn: `ভেন্ডর অনবোর্ডিং অনুমোদন: ${v.profile.businessNameBn}`,
            titleEn: `Vendor Onboarding Approval: ${v.profile.businessNameEn}`,
            descBn: `মালিক: ${v.profile.ownerNameBn} (${v.profile.vendorCode}) — অ্যাক্টিভেশনের অপেক্ষায়`,
            descEn: `Owner: ${v.profile.ownerNameBn} (${v.profile.vendorCode}) — awaiting activation`,
            timestampBn: 'অনবোর্ডিং',
            timestampEn: 'Onboarding',
            targetTab: 'vendors',
            targetQueue: `VENDORS_ONBOARDING:${v.profile.vendorId}`,
            deepLink: { kind: 'vendor_record', vendorId: v.profile.vendorId },
            severity: 'warning',
          });
        }
      }
    }

    if (snapshot.vendorEscrow?.payoutRequests) {
      for (const pr of snapshot.vendorEscrow.payoutRequests) {
        if (pr.status === 'requested') {
          list.push({
            id: `vendor-payout-req-${pr.payoutId}`,
            type: 'vendor_approval',
            titleBn: `পেআউট অনুরোধ: ${pr.vendorNameBn} (${formatPoishaToBdt(pr.requestedAmountPoisha, 'bn')})`,
            titleEn: `Payout Request: ${pr.vendorNameBn} (${formatPoishaToBdt(pr.requestedAmountPoisha, 'en')})`,
            descBn: `${pr.payoutMethodBn} · অ্যাকাউন্ট: ${pr.payoutAccountNo} — অনুমোদনের অপেক্ষায়`,
            descEn: `${pr.payoutMethodBn} · Account: ${pr.payoutAccountNo} — awaiting approval`,
            timestampBn: 'পেআউট অনুরোধ',
            timestampEn: 'Payout Request',
            targetTab: 'vendors',
            targetQueue: `PAYOUTS_REQUESTED:${pr.vendorId}`,
            deepLink: {
              kind: 'vendor_payouts',
              status: 'requested',
              vendorId: pr.vendorId,
              payoutId: pr.payoutId,
            },
            severity: 'warning',
          });
        } else if (pr.status === 'approved') {
          list.push({
            id: `vendor-payout-appr-${pr.payoutId}`,
            type: 'vendor_approval',
            titleBn: `পেআউট পরিশোধ বাকি: ${pr.vendorNameBn} (${formatPoishaToBdt(pr.requestedAmountPoisha, 'bn')})`,
            titleEn: `Approved Payout Awaiting Transfer: ${pr.vendorNameBn} (${formatPoishaToBdt(pr.requestedAmountPoisha, 'en')})`,
            descBn: `${pr.payoutMethodBn} · ${pr.payoutAccountNo} — টাকা পাঠিয়ে TrxID দিন`,
            descEn: `${pr.payoutMethodBn} · ${pr.payoutAccountNo} — send transfer & record TrxID`,
            timestampBn: 'পরিশোধ বাকি',
            timestampEn: 'Ready to Pay',
            targetTab: 'vendors',
            targetQueue: `PAYOUTS_APPROVED:${pr.vendorId}`,
            deepLink: {
              kind: 'vendor_payouts',
              status: 'approved',
              vendorId: pr.vendorId,
              payoutId: pr.payoutId,
            },
            severity: 'info',
          });
        }
      }
    }

    if (snapshot.pendingVendorRequests) {
      for (const req of snapshot.pendingVendorRequests) {
        const kindBn =
          req.kind === 'onboarding_update'
            ? 'অনবোর্ডিং তথ্য পরিবর্তনের অনুরোধ'
            : 'প্রোফাইল বা পেআউট তথ্য পরিবর্তনের অনুরোধ';
        const kindEn =
          req.kind === 'onboarding_update'
            ? 'Onboarding information update request'
            : 'Profile or payout details update request';
        list.push({
          id: `vendor-req-${req.requestId}`,
          type: 'vendor_approval',
          titleBn: `ভেন্ডর প্রোফাইল অনুরোধ: ${req.vendorNameBn} (${req.vendorCode})`,
          titleEn: `Vendor Profile Request: ${req.vendorNameBn} (${req.vendorCode})`,
          descBn: req.summaryBn ?? kindBn,
          descEn: req.summaryBn ?? kindEn,
          timestampBn: 'প্রোফাইল অনুরোধ',
          timestampEn: 'Profile Request',
          targetTab: 'vendors',
          targetQueue: 'VENDORS_APPROVALS',
          deepLink: {
            kind: 'vendor_approvals',
            filter: 'profile_kyc',
            focusScope: 'vendor_request',
            focusId: req.requestId,
          },
          severity: 'warning',
        });
      }
    }

    if (snapshot.pendingVendorKycDocs) {
      for (const doc of snapshot.pendingVendorKycDocs) {
        list.push({
          id: `vendor-kyc-${doc.documentId}`,
          type: 'vendor_approval',
          titleBn: `ভেন্ডর KYC যাচাই: ${doc.vendorNameBn} (${doc.vendorCode})`,
          titleEn: `Vendor KYC Verification: ${doc.vendorNameBn} (${doc.vendorCode})`,
          descBn: `ডকুমেন্ট (${doc.category}) রিভিউয়ের অপেক্ষায় রয়েছে।`,
          descEn: `Document (${doc.category}) awaiting admin verification.`,
          timestampBn: 'KYC পেন্ডিং',
          timestampEn: 'KYC Pending',
          targetTab: 'vendors',
          targetQueue: 'VENDORS_APPROVALS',
          deepLink: {
            kind: 'vendor_approvals',
            filter: 'profile_kyc',
            focusScope: 'kyc',
            focusId: doc.documentId,
          },
          severity: 'warning',
        });
      }
    }

    if (snapshot.phase7Overview?.consignmentLots) {
      for (const lot of snapshot.phase7Overview.consignmentLots) {
        if (lot.status === 'pending_qc') {
          list.push({
            id: `vendor-lot-${lot.lotId}`,
            type: 'vendor_approval',
            titleBn: `স্টক চালান QC বাকি: ${lot.vendorNameBn} (${lot.challanRef})`,
            titleEn: `Stock Lot QC Pending: ${lot.vendorNameBn} (${lot.challanRef})`,
            descBn: `${lot.productNameBn} — ${lot.dispatchedQty} পিস গুদামে যাচাইয়ের অপেক্ষায়`,
            descEn: `${lot.productNameBn} — ${lot.dispatchedQty} pcs awaiting warehouse QC`,
            timestampBn: 'চালান QC',
            timestampEn: 'Lot QC',
            targetTab: 'vendors',
            targetQueue: 'VENDORS_APPROVALS',
            deepLink: {
              kind: 'vendor_approvals',
              filter: 'lots',
              focusScope: 'lot',
              focusId: lot.lotId,
            },
            severity: 'warning',
          });
        }
      }
    }

    if (snapshot.phase7Overview?.priceProposals) {
      for (const prop of snapshot.phase7Overview.priceProposals) {
        if (prop.status === 'pending_review') {
          list.push({
            id: `vendor-price-${prop.proposalId}`,
            type: 'vendor_approval',
            titleBn: `মূল্য পরিবর্তন প্রস্তাব: ${prop.vendorNameBn} (${prop.publicSku})`,
            titleEn: `Price Change Proposal: ${prop.vendorNameBn} (${prop.publicSku})`,
            descBn: `${prop.productNameBn} — প্রস্তাবিত বিক্রয়মূল্য ${formatPoishaToBdt(prop.proposedSalePricePoisha, 'bn')}`,
            descEn: `${prop.productNameBn} — proposed sale price ${formatPoishaToBdt(prop.proposedSalePricePoisha, 'en')}`,
            timestampBn: 'মূল্য প্রস্তাব',
            timestampEn: 'Price Proposal',
            targetTab: 'vendors',
            targetQueue: 'VENDORS_APPROVALS',
            deepLink: {
              kind: 'vendor_approvals',
              filter: 'proposals',
              focusScope: 'proposal',
              focusId: prop.proposalId,
            },
            severity: 'warning',
          });
        }
      }
    }

    if (snapshot.phase7Overview?.ledgerReversals) {
      for (const rev of snapshot.phase7Overview.ledgerReversals) {
        if (rev.status === 'pending_checker_approval') {
          list.push({
            id: `vendor-rev-${rev.reversalId}`,
            type: 'vendor_approval',
            titleBn: `লেজার রিভার্সাল চেকার অনুমোদন: ${rev.reversalCode}`,
            titleEn: `Ledger Reversal Approval: ${rev.reversalCode}`,
            descBn: `${rev.reasonBn} — মেকার @${rev.createdByUsername}`,
            descEn: `${rev.reasonBn} — maker @${rev.createdByUsername}`,
            timestampBn: 'রিভার্সাল',
            timestampEn: 'Reversal',
            targetTab: 'vendors',
            targetQueue: 'PAYOUTS_LEDGER',
            deepLink: {
              kind: 'vendor_payouts',
              status: 'requested',
              reversalId: rev.reversalId,
              subTab: 'ledger',
            },
            severity: 'danger',
          });
        }
      }
    }

    if (snapshot.vendorSupportTickets) {
      for (const st of snapshot.vendorSupportTickets) {
        if (st.status === 'open') {
          list.push({
            id: `vendor-support-${st.ticketId}-${st.messageCount}`,
            type: 'vendor_approval',
            titleBn: `ভেন্ডর সাপোর্ট টিকিট: ${st.vendorNameBn} (${st.vendorCode})`,
            titleEn: `Vendor Support Ticket: ${st.vendorNameBn} (${st.vendorCode})`,
            descBn: `${st.subject} · (${st.lastSender === 'vendor' ? 'ভেন্ডরের নতুন বার্তা' : 'খোলা টিকিট'})`,
            descEn: `${st.subject} · (${st.lastSender === 'vendor' ? 'New vendor message' : 'Open ticket'})`,
            timestampBn: st.lastSender === 'vendor' ? 'উত্তর দিন' : 'খোলা',
            timestampEn: st.lastSender === 'vendor' ? 'Reply Needed' : 'Open',
            targetTab: 'messaging_hub',
            targetQueue: 'VENDOR_SUPPORT_INBOX',
            deepLink: {
              kind: 'inbox',
              channel: 'vendor',
              supportTicketId: st.ticketId,
            },
            severity: st.lastSender === 'vendor' ? 'warning' : 'info',
          });
        }
      }
    }

    // 2. Low & Out-of-Stock Variant Alerts + Draft Products + Pending Reviews
    if (snapshot.products) {
      let draftCount = 0;
      for (const p of snapshot.products) {
        if (p.status === 'draft') draftCount += 1;
        if (p.variants) {
          for (const varItem of p.variants) {
            if (varItem.stockAvailable <= (p.lowStockThreshold ?? 5)) {
              const isOut = varItem.stockAvailable <= 0;
              list.push({
                id: `stock-low-${varItem.variantId}`,
                type: 'stock_alert',
                titleBn: `${isOut ? 'স্টক শেষ' : 'স্টক সতর্কতা'}: ${p.nameBn} (${varItem.titleBn})`,
                titleEn: `${isOut ? 'Out of Stock' : 'Low Stock Alert'}: ${p.nameEn} (${varItem.titleEn})`,
                descBn: `স্টকে মাত্র ${varItem.stockAvailable} টি অবশিষ্ট (সীমা: ${p.lowStockThreshold ?? 5})`,
                descEn: `Only ${varItem.stockAvailable} items remaining (threshold: ${p.lowStockThreshold ?? 5})`,
                timestampBn: isOut ? 'স্টক শূন্য' : 'জরুরি',
                timestampEn: isOut ? 'Out of Stock' : 'Urgent',
                targetTab: 'product_studio',
                deepLink: p.productId
                  ? {
                      kind: 'product_record',
                      productId: p.productId,
                      variantId: varItem.variantId,
                    }
                  : { kind: 'catalog', view: isOut ? 'out_of_stock' : 'low_stock' },
                severity: 'danger',
              });
            }
          }
        }
      }
      if (draftCount > 0) {
        list.push({
          id: 'catalog-draft-products',
          type: 'stock_alert',
          titleBn: `${draftCount} টি ড্রাফট পণ্য স্টোরফ্রন্টে অপ্রকাশিত`,
          titleEn: `${draftCount} Draft Products Hidden From Storefront`,
          descBn: 'প্রোডাক্ট স্টুডিও থেকে যাচাই করে এক ক্লিকে লাইভ (Active) করুন।',
          descEn: 'Review in Product Studio and publish live when ready.',
          timestampBn: 'ড্রাফট পণ্য',
          timestampEn: 'Draft Catalog',
          targetTab: 'product_studio',
          deepLink: { kind: 'catalog', view: 'drafts' },
          severity: 'info',
        });
      }
    }

    const catalogReviews = snapshot.phase6Overview?.moderatedReviews ?? snapshot.moderatedReviews;
    if (catalogReviews) {
      const pendingReviews = catalogReviews.filter(
        (r) => r.moderationStatus === 'pending'
      );
      if (pendingReviews.length > 0) {
        list.push({
          id: 'catalog-pending-reviews',
          type: 'stock_alert',
          titleBn: `${pendingReviews.length} টি কাস্টমার রিভিউ অনুমোদনের অপেক্ষায়`,
          titleEn: `${pendingReviews.length} Customer Reviews Awaiting Moderation`,
          descBn: 'প্রোডাক্ট স্টুডিওর রিভিউ মডারেশন ট্যাব থেকে অনুমোদন বা বাতিল করুন।',
          descEn: 'Approve or reject pending customer reviews in Product Studio.',
          timestampBn: 'রিভিউ',
          timestampEn: 'Reviews',
          targetTab: 'product_studio',
          deepLink: { kind: 'catalog', view: 'reviews' },
          severity: 'info',
        });
      }
    }

    // 3. Call Confirmation Queue
    if (snapshot.todayQueues?.callToConfirmCount && snapshot.todayQueues.callToConfirmCount > 0) {
      list.push({
        id: 'ord-call-confirm-queue',
        type: 'order_alert',
        titleBn: `ফোন কনফার্মেশন পেন্ডিং: ${snapshot.todayQueues.callToConfirmCount} টি অর্ডার`,
        titleEn: `Call Confirmation Pending: ${snapshot.todayQueues.callToConfirmCount} orders`,
        descBn: `নতুন কাস্টমার অর্ডারের ফোন কল যাচাইকরণ সম্পন্ন করুন।`,
        descEn: `Perform call verification for newly placed storefront orders.`,
        timestampBn: 'লাইভ কিউ',
        timestampEn: 'Live Queue',
        targetTab: 'orders_grid',
        targetQueue: 'CALL_TO_CONFIRM',
        deepLink: { kind: 'queue', queue: 'CALL_TO_CONFIRM' },
        severity: 'info',
      });
    }

    // 4. Address Fix Needed Queue
    if (snapshot.todayQueues?.fixAddressCount && snapshot.todayQueues.fixAddressCount > 0) {
      list.push({
        id: 'ord-fix-addr-queue',
        type: 'address_alert',
        titleBn: `ঠিকানা সংশোধন প্রয়োজন: ${snapshot.todayQueues.fixAddressCount} টি অর্ডার`,
        titleEn: `Address Fix Needed: ${snapshot.todayQueues.fixAddressCount} orders`,
        descBn: `কুরিয়ার বুকিংয়ের আগে গ্রাহকের বাসা/রোড নম্বর কনফার্ম করুন।`,
        descEn: `Confirm customer house/road details prior to courier booking.`,
        timestampBn: 'লাইভ কিউ',
        timestampEn: 'Live Queue',
        targetTab: 'orders_grid',
        targetQueue: 'FIX_ADDRESS',
        deepLink: { kind: 'queue', queue: 'FIX_ADDRESS' },
        severity: 'warning',
      });
    }

    // 5. Manual bKash TrxID Verification Queue & Pending Submissions
    if (snapshot.todayQueues?.verifyBkashCount && snapshot.todayQueues.verifyBkashCount > 0) {
      list.push({
        id: 'ord-verify-bkash-queue',
        type: 'order_alert',
        titleBn: `বিকাশ TrxID যাচাই বাকি: ${snapshot.todayQueues.verifyBkashCount} টি অর্ডার`,
        titleEn: `bKash TrxID Verification Pending: ${snapshot.todayQueues.verifyBkashCount} orders`,
        descBn: `ম্যানুয়াল বিকাশ পেমেন্ট দাবির TrxID যাচাই করুন।`,
        descEn: `Verify manual bKash payment claims against merchant statements.`,
        timestampBn: 'লাইভ কিউ',
        timestampEn: 'Live Queue',
        targetTab: 'orders_grid',
        targetQueue: 'VERIFY_BKASH_TRX',
        deepLink: { kind: 'queue', queue: 'VERIFY_BKASH_TRX' },
        severity: 'warning',
      });
    }

    if (snapshot.manualPaymentSubmissions) {
      for (const sub of snapshot.manualPaymentSubmissions) {
        if (sub.status === 'pending' || sub.status === 'submitted') {
          list.push({
            id: `mfs-sub-${sub.submissionId ?? `${sub.orderNo}-${sub.trxId}`}`,
            type: 'order_alert',
            titleBn: `MFS পেমেন্ট দাবি: ${sub.orderNo} (${formatPoishaToBdt(sub.submittedAmountPoisha, 'bn')})`,
            titleEn: `MFS Payment Claim: ${sub.orderNo} (${formatPoishaToBdt(sub.submittedAmountPoisha, 'en')})`,
            descBn: `TrxID: ${sub.trxId} · মাধ্যম: ${sub.provider ?? 'bkash'} — যাচাইয়ের অপেক্ষায়`,
            descEn: `TrxID: ${sub.trxId} · Provider: ${sub.provider ?? 'bkash'} — awaiting verification`,
            timestampBn: 'পেমেন্ট দাবি',
            timestampEn: 'Payment Claim',
            targetTab: 'orders_grid',
            targetQueue: 'VERIFY_BKASH_TRX',
            deepLink: { kind: 'order_record', orderNo: sub.orderNo, focusTab: 'payment' },
            severity: 'warning',
          });
        }
      }
    }

    // 5b. Ready to Pack, Ready to Book Courier, Missing Courier Info & COD Remittance Queues
    if (snapshot.todayQueues?.readyToPackCount && snapshot.todayQueues.readyToPackCount > 0) {
      list.push({
        id: 'ord-ready-pack-queue',
        type: 'order_alert',
        titleBn: `প্যাকিংয়ের জন্য প্রস্তুত: ${snapshot.todayQueues.readyToPackCount} টি অর্ডার`,
        titleEn: `Ready to Pack: ${snapshot.todayQueues.readyToPackCount} orders`,
        descBn: 'অর্ডার প্যাক করে প্রিন্ট ও কুরিয়ার হ্যান্ডওভারের জন্য প্রস্তুত করুন।',
        descEn: 'Pack confirmed orders and prepare invoices for courier handover.',
        timestampBn: 'প্যাকিং কিউ',
        timestampEn: 'Packing Queue',
        targetTab: 'orders_grid',
        targetQueue: 'READY_TO_PACK',
        deepLink: { kind: 'queue', queue: 'READY_TO_PACK' },
        severity: 'info',
      });
    }

    if (
      snapshot.todayQueues?.readyToBookCourierCount &&
      snapshot.todayQueues.readyToBookCourierCount > 0
    ) {
      list.push({
        id: 'ord-ready-courier-queue',
        type: 'order_alert',
        titleBn: `কুরিয়ার বুকিং বাকি: ${snapshot.todayQueues.readyToBookCourierCount} টি অর্ডার`,
        titleEn: `Ready to Book Courier: ${snapshot.todayQueues.readyToBookCourierCount} orders`,
        descBn: 'প্যাকড অর্ডারে কুরিয়ার ট্র্যাকিং ও পার্সেল বুকিং সম্পন্ন করুন।',
        descEn: 'Assign courier & tracking code to packed orders.',
        timestampBn: 'ডিসপ্যাচ বাকি',
        timestampEn: 'Dispatch Pending',
        targetTab: 'orders_grid',
        targetQueue: 'READY_TO_BOOK_COURIER',
        deepLink: { kind: 'queue', queue: 'READY_TO_BOOK_COURIER' },
        severity: 'warning',
      });
    }

    if (
      snapshot.todayQueues?.missingCourierInfoCount &&
      snapshot.todayQueues.missingCourierInfoCount > 0
    ) {
      list.push({
        id: 'ord-missing-courier-info',
        type: 'address_alert',
        titleBn: `কুরিয়ার/জেলা তথ্য অসম্পূর্ণ: ${snapshot.todayQueues.missingCourierInfoCount} টি অর্ডার`,
        titleEn: `Incomplete Courier Info: ${snapshot.todayQueues.missingCourierInfoCount} orders`,
        descBn: 'ডেলিভারি জেলা, ওজন বা কুরিয়ার তথ্য সম্পূর্ণ করুন।',
        descEn: 'Complete missing delivery district, weight, or courier details.',
        timestampBn: 'তথ্য বাকি',
        timestampEn: 'Missing Info',
        targetTab: 'orders_grid',
        targetQueue: 'MISSING_COURIER',
        deepLink: { kind: 'queue', queue: 'MISSING_COURIER' },
        severity: 'warning',
      });
    }

    if (
      snapshot.todayQueues?.awaitingCodRemittanceCount &&
      snapshot.todayQueues.awaitingCodRemittanceCount > 0
    ) {
      list.push({
        id: 'courier-awaiting-cod',
        type: 'order_alert',
        titleBn: `COD টাকা আদায় বাকি: ${snapshot.todayQueues.awaitingCodRemittanceCount} টি ডেলিভারি`,
        titleEn: `COD Remittance Pending: ${snapshot.todayQueues.awaitingCodRemittanceCount} delivered orders`,
        descBn: 'কুরিয়ার ৩৬০ থেকে ডেলিভারি হওয়া অর্ডারের COD রেমিট্যান্স মিলিয়ে নিন।',
        descEn: 'Reconcile pending COD remittance from courier deliveries in Courier 360.',
        timestampBn: 'COD আদায়',
        timestampEn: 'COD Pending',
        targetTab: 'courier_360',
        deepLink: { kind: 'executive_module', module: 'courier' },
        severity: 'info',
      });
    }

    if (snapshot.courierClaims) {
      for (const claim of snapshot.courierClaims) {
        if (claim.status === 'open' || claim.status === 'under_review') {
          list.push({
            id: `courier-claim-${claim.claimId}`,
            type: 'order_alert',
            titleBn: `কুরিয়ার ক্লেইম: ${claim.orderNo} (${formatPoishaToBdt(claim.claimAmountPoisha, 'bn')})`,
            titleEn: `Courier Claim: ${claim.orderNo} (${formatPoishaToBdt(claim.claimAmountPoisha, 'en')})`,
            descBn: `${claim.courierProvider} · ${claim.reasonBn}`,
            descEn: `${claim.courierProvider} · ${claim.reasonBn}`,
            timestampBn: claim.status === 'open' ? 'খোলা ক্লেইম' : 'পর্যালোচনায়',
            timestampEn: claim.status === 'open' ? 'Open Claim' : 'Under Review',
            targetTab: 'courier_360',
            deepLink: {
              kind: 'courier_claim',
              claimId: claim.claimId,
              orderNo: claim.orderNo,
            },
            severity: claim.status === 'open' ? 'danger' : 'warning',
          });
        }
      }
    }

    // 6. Unread Customer Inquiries & Unrecovered Abandoned Carts (CRM & Inbox)
    if (snapshot.inquiries) {
      const unread = snapshot.inquiries.filter((i) => i.status === 'unread');
      for (const inq of unread) {
        list.push({
          id: `inquiry-${inq.id}`,
          type: 'crm_inbox',
          titleBn: `নতুন কাস্টমার বার্তা: ${inq.name} (${inq.phone})`,
          titleEn: `New Customer Message: ${inq.name} (${inq.phone})`,
          descBn: `${inq.subject}: ${inq.message.slice(0, 60)}...`,
          descEn: `${inq.subject}: ${inq.message.slice(0, 60)}...`,
          timestampBn: 'নতুন বার্তা',
          timestampEn: 'New Inquiry',
          targetTab: 'messaging_hub',
          targetQueue: `CUSTOMER_INQUIRY:${inq.id}`,
          deepLink: { kind: 'inbox', channel: 'customer', inquiryId: inq.id },
          severity: 'info',
        });
      }
    }

    if (snapshot.phase6Overview?.abandonedCarts) {
      const unrecovered = snapshot.phase6Overview.abandonedCarts.filter(
        (c) => !c.isRecovered
      );
      if (unrecovered.length > 0) {
        const totalPoisha = unrecovered.reduce(
          (sum, c) => sum + (c.subtotalPoisha || 0),
          0
        );
        list.push({
          id: 'crm-abandoned-carts',
          type: 'crm_inbox',
          titleBn: `${unrecovered.length} টি পরিত্যক্ত কার্ট রিকভারি বাকি (${formatPoishaToBdt(totalPoisha, 'bn')})`,
          titleEn: `${unrecovered.length} Abandoned Carts Awaiting Recovery (${formatPoishaToBdt(totalPoisha, 'en')})`,
          descBn: 'সিআরএম ও কন্টাক্টস ট্যাব থেকে WhatsApp/কল রিকভারি লিংক পাঠান।',
          descEn: 'Send WhatsApp or call recovery follow-ups from CRM & Contacts.',
          timestampBn: 'কার্ট রিকভারি',
          timestampEn: 'Abandoned Cart',
          targetTab: 'crm_contacts',
          deepLink: { kind: 'cart_recovery' },
          severity: 'warning',
        });
      }
    }

    return list;
  }, [snapshot]);

  // Orders Grid Filter & Selection State
  const [orderSearch, setOrderSearch] = React.useState('');
  const [orderDate, setOrderDate] = React.useState('');
  const [orderPeriod, setOrderPeriod] = React.useState<{ start: string; end: string }>();
  const [crmOrderNo, setCrmOrderNo] = React.useState<string | null>(null);
  const [stageFilter, setStageFilter] = React.useState<OrderStageTab>('all');
  const [queueFilter, setQueueFilter] = React.useState<OrderQueueFilter>('ALL');
  const [showBulkCsvModal, setShowBulkCsvModal] = React.useState(false);
  const [bulkCsvSession, setBulkCsvSession] = React.useState(0);
  const [selectedOrderNos, setSelectedOrderNos] = React.useState<string[]>([]);
  const [detailsSheetState, setDetailsSheetState] = React.useState<{
    orderNo: string;
    initialFocus?: 'top' | 'payment' | 'courier';
  } | null>(null);
  const [printPreviewOrderNo, setPrintPreviewOrderNo] = React.useState<string | null>(null);

  // Compose requests handed off to the Messaging Hub (Messages & Logs tab) — the one place to compose and send a custom message.
  const [logsCompose, setLogsCompose] = React.useState<{ phone: string; text: string; orderNo?: string } | null>(null);
  const [orderMessageChoice, setOrderMessageChoice] = React.useState<EnrichedOrderRow | null>(null);

  // Live Courier Tracking Sync State
  const [isSyncingTracking, setIsSyncingTracking] = React.useState(false);
  // Tracks whether sync_courier_tracking is actually allowed, so the grid can
  // hide/disable the control instead of failing on every click.
  const [trackingSyncAvailable, setTrackingSyncAvailable] = React.useState(false);
  const [emergencyConfirmOpen, setEmergencyConfirmOpen] = React.useState(false);
  const [emergencyReason, setEmergencyReason] = React.useState('');
  const [emergencySubmitting, setEmergencySubmitting] = React.useState(false);
  const [securityResetModal, setSecurityResetModal] = React.useState<SecurityResetTarget | null>(null);
  const [securityResetTotp, setSecurityResetTotp] = React.useState('');
  const [securityResetNewPass, setSecurityResetNewPass] = React.useState('');
  const [securityResetMustChange, setSecurityResetMustChange] = React.useState(false);
  const [securityResetShowPass, setSecurityResetShowPass] = React.useState(false);
  const [securityResetSubmitting, setSecurityResetSubmitting] = React.useState(false);

  // Smart Order Entry State
  const initialSmartDistrictId = 47;
  const initialSmartUpazilaId = 365;
  const initialSmartGeo = React.useMemo(
    () =>
      resolveCourierGeoForAddress({
        districtId: initialSmartDistrictId,
        upazilaId: initialSmartUpazilaId,
      }),
    []
  );
  const initialSmartDirDefaults = React.useMemo(
    () =>
      resolveDirectoryDefaultsForGeo({
        districtId: initialSmartDistrictId,
        upazilaId: initialSmartUpazilaId,
        existingPostCode: initialSmartGeo.postCode,
      }),
    [initialSmartGeo.postCode]
  );
  const [smartPhone, setSmartPhone] = React.useState('');
  const [smartName, setSmartName] = React.useState('');
  const [smartSource, setSmartSource] = React.useState<OrderSource>('facebook');
  const [smartDivisionId, setSmartDivisionId] = React.useState<number>(
    initialSmartDirDefaults.divisionId
  );
  const [smartDistrictId, setSmartDistrictId] = React.useState<number>(initialSmartDistrictId);
  const [smartUpazilaId, setSmartUpazilaId] = React.useState<number>(initialSmartUpazilaId);
  const [smartLocalityArea, setSmartLocalityArea] = React.useState<string>(
    initialSmartDirDefaults.area
  );
  const [smartPostOffice, setSmartPostOffice] = React.useState<string>(
    initialSmartDirDefaults.postOffice
  );
  const [smartPostCode, setSmartPostCode] = React.useState<string>(
    initialSmartDirDefaults.postCode || initialSmartGeo.postCode
  );
  const [smartRecipientCity, setSmartRecipientCity] = React.useState<string>(initialSmartGeo.recipientCity);
  const [smartRecipientZone, setSmartRecipientZone] = React.useState<string>(initialSmartGeo.recipientZone);
  const [smartRecipientArea, setSmartRecipientArea] = React.useState<string>(initialSmartGeo.recipientArea);
  const [smartStreet, setSmartStreet] = React.useState('');
  const [smartLandmark, setSmartLandmark] = React.useState('');
  const [smartItems, setSmartItems] = React.useState<SmartOrderCartItem[]>([]);
  const [smartDeliveryMethod, setSmartDeliveryMethod] = React.useState<
    'courier' | 'post_office'
  >('courier');
  const [smartPaymentMethod, setSmartPaymentMethod] = React.useState<
    'cod' | 'bkash_manual'
  >('cod');
  const [smartTrxId, setSmartTrxId] = React.useState('');
  const [smartSenderPhone, setSmartSenderPhone] = React.useState('');
  const [smartAdvanceTaka, setSmartAdvanceTaka] = React.useState('');
  const [smartBdPostServiceType, setSmartBdPostServiceType] = React.useState<
    'VPP_PARCEL' | 'REGISTERED_PARCEL' | 'GEP' | 'EMS_DAK'
  >('VPP_PARCEL');
  const [smartPromoCode, setSmartPromoCode] = React.useState('');
  const [smartCustomDiscountTaka, setSmartCustomDiscountTaka] = React.useState('');
  const [smartCustomerNote, setSmartCustomerNote] = React.useState('');
  const [smartSpecialInstruction, setSmartSpecialInstruction] = React.useState('');
  const [smartPathaoItemType, setSmartPathaoItemType] = React.useState<
    'parcel' | 'document' | 'fragile'
  >('parcel');
  const [smartStaffNote, setSmartStaffNote] = React.useState('');
  const [smartDupOverride, setSmartDupOverride] = React.useState('');
  const [smartEntryView, setSmartEntryView] = React.useState<'entry' | 'recent'>('entry');
  const [smartPasteOpen, setSmartPasteOpen] = React.useState(false);
  const [smartPasteText, setSmartPasteText] = React.useState('');
  const [smartDraftRestored, setSmartDraftRestored] = React.useState(false);
  const [lastCreatedSmartOrder, setLastCreatedSmartOrder] = React.useState<{
    orderNo: string;
    customerName: string;
    customerPhone: string;
    totalPayablePoisha: number;
  } | null>(null);
  const [smartCustomerHistory, setSmartCustomerHistory] = React.useState<{
    validPhone: boolean;
    normalizedPhone: string | null;
    totalOrders: number;
    deliveredOrders: number;
    returnedOrders: number;
    activeUnfinishedOrders: number;
    isBlacklisted: boolean;
    blacklistReasonBn: string | null;
    hasDuplicateWithin24h: boolean;
    recentOrderNos: string[];
    savedProfile?: {
      customerName?: string;
      divisionId?: number;
      districtId: number;
      upazilaId: number;
      postCode: string;
      postOffice?: string;
      recipientCity: string;
      recipientZone: string;
      recipientArea?: string;
      streetAddress: string;
      landmark?: string;
    } | null;
  } | null>(null);
  const [smartSubmitting, setSmartSubmitting] = React.useState(false);

  // User & RBAC Creation State (one-time credential display shared with security reset modal)
  const [createdTempCredentials, setCreatedTempCredentials] = React.useState<{
    username: string;
    tempPassword: string;
    roleSlug: string;
  } | null>(null);
  React.useEffect(() => {
    if (createdTempCredentials && (activeTab !== 'users_and_rbac' || snapshot?.currentUser?.roleSlug !== 'super_admin')) {
      setCreatedTempCredentials(null);
    }
  }, [activeTab, createdTempCredentials, snapshot?.currentUser?.roleSlug]);

  const createSmartDraftKey = () =>
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${cryptoRandomBase36(8)}`;
  const smartDraftKeyRef = React.useRef<string>(createSmartDraftKey());
  const smartLookupSeqRef = React.useRef<number>(0);
  const smartFormRef = React.useRef<HTMLFormElement | null>(null);
  const smartDraftHydratedRef = React.useRef<boolean>(false);

  // Restore saved Smart Order draft once on mount (never persists sensitive bKash TrxID)
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(SMART_ORDER_DRAFT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        const restoredItems: SmartOrderCartItem[] = Array.isArray(parsed.items)
          ? parsed.items.filter(
              (item): item is SmartOrderCartItem =>
                Boolean(item) &&
                typeof (item as SmartOrderCartItem).productId === 'string' &&
                typeof (item as SmartOrderCartItem).variantId === 'string' &&
                typeof (item as SmartOrderCartItem).quantity === 'number' &&
                (item as SmartOrderCartItem).quantity > 0,
            )
          : [];
        const hasMeaningfulDraft =
          (typeof parsed.phone === 'string' && parsed.phone.trim().length > 0) ||
          (typeof parsed.name === 'string' && parsed.name.trim().length > 0) ||
          (typeof parsed.street === 'string' && parsed.street.trim().length > 0) ||
          restoredItems.length > 0;
        if (hasMeaningfulDraft) {
          if (typeof parsed.phone === 'string') setSmartPhone(parsed.phone);
          if (typeof parsed.name === 'string') setSmartName(parsed.name);
          if (
            parsed.source === 'facebook' ||
            parsed.source === 'whatsapp' ||
            parsed.source === 'instagram' ||
            parsed.source === 'phone_call' ||
            parsed.source === 'other'
          ) {
            setSmartSource(parsed.source);
          }
          if (typeof parsed.divisionId === 'number') setSmartDivisionId(parsed.divisionId);
          if (typeof parsed.districtId === 'number') setSmartDistrictId(parsed.districtId);
          if (typeof parsed.upazilaId === 'number') setSmartUpazilaId(parsed.upazilaId);
          if (typeof parsed.localityArea === 'string') setSmartLocalityArea(parsed.localityArea);
          if (typeof parsed.postOffice === 'string') setSmartPostOffice(parsed.postOffice);
          if (typeof parsed.postCode === 'string') setSmartPostCode(parsed.postCode);
          if (typeof parsed.recipientCity === 'string') setSmartRecipientCity(parsed.recipientCity);
          if (typeof parsed.recipientZone === 'string') setSmartRecipientZone(parsed.recipientZone);
          if (typeof parsed.recipientArea === 'string') setSmartRecipientArea(parsed.recipientArea);
          if (typeof parsed.street === 'string') setSmartStreet(parsed.street);
          if (typeof parsed.landmark === 'string') setSmartLandmark(parsed.landmark);
          if (restoredItems.length > 0) setSmartItems(restoredItems);
          if (parsed.deliveryMethod === 'courier' || parsed.deliveryMethod === 'post_office') {
            setSmartDeliveryMethod(parsed.deliveryMethod);
          }
          if (
            parsed.bdPostServiceType === 'VPP_PARCEL' ||
            parsed.bdPostServiceType === 'REGISTERED_PARCEL' ||
            parsed.bdPostServiceType === 'GEP' ||
            parsed.bdPostServiceType === 'EMS_DAK'
          ) {
            setSmartBdPostServiceType(parsed.bdPostServiceType);
          }
          if (parsed.paymentMethod === 'cod' || parsed.paymentMethod === 'bkash_manual') {
            setSmartPaymentMethod(parsed.paymentMethod);
          }
          if (typeof parsed.senderPhone === 'string') setSmartSenderPhone(parsed.senderPhone);
          if (typeof parsed.advanceTaka === 'string') setSmartAdvanceTaka(parsed.advanceTaka);
          if (typeof parsed.promoCode === 'string') setSmartPromoCode(parsed.promoCode);
          if (typeof parsed.customDiscountTaka === 'string') {
            setSmartCustomDiscountTaka(parsed.customDiscountTaka);
          }
          if (typeof parsed.customerNote === 'string') setSmartCustomerNote(parsed.customerNote);
          if (typeof parsed.specialInstruction === 'string') {
            setSmartSpecialInstruction(parsed.specialInstruction);
          }
          if (
            parsed.pathaoItemType === 'parcel' ||
            parsed.pathaoItemType === 'document' ||
            parsed.pathaoItemType === 'fragile'
          ) {
            setSmartPathaoItemType(parsed.pathaoItemType);
          }
          if (typeof parsed.staffNote === 'string') setSmartStaffNote(parsed.staffNote);
          setSmartDraftRestored(true);
        }
      }
    } catch {
      // Ignore malformed draft
    } finally {
      smartDraftHydratedRef.current = true;
    }
  }, []);

  const smartItemsSerialized = JSON.stringify(smartItems);

  // Debounced auto-save for Smart Order Entry draft (excludes sensitive TrxID)
  React.useEffect(() => {
    if (typeof window === 'undefined' || !smartDraftHydratedRef.current) return;
    const hasDraft =
      Boolean(smartPhone.trim()) ||
      Boolean(smartName.trim()) ||
      Boolean(smartStreet.trim()) ||
      Boolean(smartLandmark.trim()) ||
      Boolean(smartCustomerNote.trim()) ||
      Boolean(smartSpecialInstruction.trim()) ||
      Boolean(smartStaffNote.trim()) ||
      Boolean(smartPromoCode.trim()) ||
      Boolean(smartCustomDiscountTaka.trim()) ||
      smartItemsSerialized !== '[]';

    const timer = window.setTimeout(() => {
      try {
        if (!hasDraft) {
          window.localStorage.removeItem(SMART_ORDER_DRAFT_STORAGE_KEY);
          return;
        }
        window.localStorage.setItem(
          SMART_ORDER_DRAFT_STORAGE_KEY,
          JSON.stringify({
            phone: smartPhone,
            name: smartName,
            source: smartSource,
            divisionId: smartDivisionId,
            districtId: smartDistrictId,
            upazilaId: smartUpazilaId,
            localityArea: smartLocalityArea,
            postOffice: smartPostOffice,
            postCode: smartPostCode,
            recipientCity: smartRecipientCity,
            recipientZone: smartRecipientZone,
            recipientArea: smartRecipientArea,
            street: smartStreet,
            landmark: smartLandmark,
            items: JSON.parse(smartItemsSerialized),
            deliveryMethod: smartDeliveryMethod,
            bdPostServiceType: smartBdPostServiceType,
            paymentMethod: smartPaymentMethod,
            senderPhone: smartSenderPhone,
            advanceTaka: smartAdvanceTaka,
            promoCode: smartPromoCode,
            customDiscountTaka: smartCustomDiscountTaka,
            customerNote: smartCustomerNote,
            specialInstruction: smartSpecialInstruction,
            pathaoItemType: smartPathaoItemType,
            staffNote: smartStaffNote,
          }),
        );
      } catch {
        // Ignore storage quota errors
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [
    smartPhone,
    smartName,
    smartSource,
    smartDivisionId,
    smartDistrictId,
    smartUpazilaId,
    smartLocalityArea,
    smartPostOffice,
    smartPostCode,
    smartRecipientCity,
    smartRecipientZone,
    smartRecipientArea,
    smartStreet,
    smartLandmark,
    smartItemsSerialized,
    smartDeliveryMethod,
    smartBdPostServiceType,
    smartPaymentMethod,
    smartSenderPhone,
    smartAdvanceTaka,
    smartPromoCode,
    smartCustomDiscountTaka,
    smartCustomerNote,
    smartSpecialInstruction,
    smartPathaoItemType,
    smartStaffNote,
  ]);

  // Keyboard shortcut (Ctrl+Enter / Cmd+Enter) when focus is inside the Smart Order form
  React.useEffect(() => {
    if (typeof window === 'undefined' || activeTab !== 'smart_order_entry' || smartEntryView !== 'entry') {
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key !== 'Enter') return;
      const formEl = smartFormRef.current;
      if (!formEl) return;
      const activeEl = document.activeElement;
      if (activeEl && !formEl.contains(activeEl)) return;
      if (activeEl instanceof HTMLTextAreaElement && activeEl.id === 'smart-quick-paste-input') return;
      e.preventDefault();
      formEl.requestSubmit();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTab, smartEntryView]);

  // The only code path that reads /api/admin/workspace. The initial session probe, the post-login
  // refresh, the first-login completion and every workspace mutation resolve through it, so the auth
  // gate can never reach a different conclusion in one call site than in another.
  const fetchWorkspace = React.useCallback(async (isCancelled?: () => boolean) => {
    try {
      const res = await fetch('/api/admin/workspace', {
        cache: 'no-store',
      });
      // Edge layers (WAF challenge pages, proxies) can answer HTML where the API
      // promises JSON. Parse defensively so an HTML 401 still resolves to the
      // signed-out gate instead of crashing into the "service unavailable" banner.
      let data: WorkspaceSnapshotResponse | null = null;
      try {
        data = (await res.json()) as WorkspaceSnapshotResponse;
      } catch {
        data = null;
      }
      if (isCancelled?.()) return;
      // The resolver already requires a payload for `snapshot` and a `currentUser` for the gate, so
      // these branches switch on the outcome alone instead of re-testing the same fields.
      const outcome =
        res.ok && !data ? 'failed' : resolveWorkspaceLoadOutcome(res.ok, res.status, data);
      if (outcome === 'snapshot' && data) {
        if (data.csrfToken) window.sessionStorage.setItem('bg_admin_csrf_token', data.csrfToken);
        setSnapshot(data);
        setSnapshotLoadedAt(new Date());
        setGateUser(null);
        setWorkspaceLoadFailed(false);
        setWorkspaceLoadStatus(null);
        void syncAuthState(isCancelled);
      } else if (outcome === 'first_login_gate') {
        setGateUser(data?.currentUser ?? null);
        setSnapshot(null);
        setWorkspaceLoadFailed(false);
        setWorkspaceLoadStatus(null);
      } else {
        setSnapshot(null);
        setWorkspaceLoadFailed(outcome === 'failed');
        setWorkspaceLoadStatus(outcome === 'failed' ? res.status : null);
      }
    } catch {
      if (isCancelled?.()) return;
      setSnapshot(null);
      setWorkspaceLoadFailed(true);
      setWorkspaceLoadStatus(0);
    }
    setIsCheckingSession(false);
  }, [syncAuthState]);

  React.useEffect(() => {
    let cancelled = false;
    void fetchWorkspace(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [fetchWorkspace]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginLoading(true);
    try {
      const totpToUse = normalizeTotpCodeInput(loginTotp);

      const res = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'login',
          username: loginUsername,
          password: loginPassword,
          totpCode: totpToUse,
        }),
      });
      const data = (await res.json()) as {
        success: boolean;
        requiresFirstLoginGate?: boolean;
        totpSetupUri?: string;
        totpManualSecret?: string;
        sessionToken?: string;
        csrfToken?: string;
        errorBn?: string;
        user?: SanitizedAdminUserDTO;
      };

      if (!res.ok || !data.success) {
        setLoginError(data.errorBn ?? 'লগইন ব্যর্থ হয়েছে।');
      } else if (data.requiresFirstLoginGate && data.user) {
        if (data.csrfToken) {
          window.sessionStorage.setItem('bg_admin_csrf_token', data.csrfToken);
        }
        setGateUser(data.user);
        setGateCurrentPass(loginPassword);
        setGateTotpUri(data.totpSetupUri ?? null);
        setGateTotpSecret(data.totpManualSecret ?? null);
      } else {
        if (typeof window !== 'undefined' && data.csrfToken) {
          window.sessionStorage.setItem('bg_admin_csrf_token', data.csrfToken);
        }
        await fetchWorkspace();
      }
    } catch {
      setLoginError('নেটওয়ার্ক ত্রুটি।');
    } finally {
      setLoginLoading(false);
    }
  };

  const handlePreviewSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPreviewSetupError(null);
    if (previewNewPass.length < 8) {
      setPreviewSetupError(
        locale === 'bn'
          ? 'কমপক্ষে ৮ অক্ষরের পাসওয়ার্ড দিন।'
          : 'Enter a password of at least 8 characters.'
      );
      return;
    }
    setPreviewSetupBusy(true);
    try {
      const res = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'preview_setup_admin',
          password: previewNewPass,
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        csrfToken?: string;
        errorBn?: string;
      };
      if (!res.ok || !data.success) {
        setPreviewSetupError(
          data.errorBn ??
            (locale === 'bn'
              ? 'প্রিভিউ পাসওয়ার্ড সেট করা যায়নি।'
              : 'Could not configure preview admin access.')
        );
        if (res.status === 409) setPreviewSetupAvailable(false);
        return;
      }
      if (typeof window !== 'undefined' && data.csrfToken) {
        window.sessionStorage.setItem('bg_admin_csrf_token', data.csrfToken);
      }
      setPreviewSetupAvailable(false);
      setPreviewNewPass('');
      await fetchWorkspace();
    } catch {
      setPreviewSetupError(
        locale === 'bn' ? 'নেটওয়ার্ক ত্রুটি।' : 'Network error.'
      );
    } finally {
      setPreviewSetupBusy(false);
    }
  };

  const handleCompleteFirstLoginGate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gateUser) return;
    setGateError(null);
    if (gateUser.mustChangePassword || gateNewPass.length > 0) {
      const strength = validateStrongPassword(gateNewPass, {
        username: gateUser.username,
      });
      if (!strength.valid) {
        setGateError(locale === 'bn' ? strength.errorBn : strength.errorEn);
        return;
      }
    }
    setGateSubmitting(true);
    try {
      const res = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-csrf-token': window.sessionStorage.getItem('bg_admin_csrf_token') ?? '' },
        body: JSON.stringify({
          action: 'complete_first_login',
          userId: gateUser.userId,
          currentPassword: gateCurrentPass,
          ...(gateUser.mustChangePassword || gateNewPass.length > 0 ? { newPassword: gateNewPass } : {}),
          totpCode: normalizeTotpCodeInput(gateTotp),
        }),
      });
      const data = (await res.json()) as {
        success: boolean;
        sessionToken?: string;
        csrfToken?: string;
        errorBn?: string;
        recoveryBackupCodes?: string[];
      };
      if (!res.ok || !data.success) {
        setGateError(
          data.errorBn ?? 'প্রথম লগইন ভেরিফিকেশন সম্পন্ন করা যায়নি।'
        );
      } else {
        if (typeof window !== 'undefined' && data.csrfToken) {
          window.sessionStorage.setItem('bg_admin_csrf_token', data.csrfToken);
        }
        setLoginUsername(gateUser.username);
        setLoginPassword(gateNewPass || gateCurrentPass);
        setGateCurrentPass('');
        setGateNewPass('');
        setGateTotp('');
        setGateUser(null);
        await fetchWorkspace();
      }
    } catch {
      setGateError('নেটওয়ার্ক ত্রুটি।');
    } finally {
      setGateSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/api/admin/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-csrf-token': window.sessionStorage.getItem('bg_admin_csrf_token') ?? '' },
      body: JSON.stringify({ action: 'logout' }),
    });
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem('bg_admin_csrf_token');
    }
    setSnapshot(null);
    setGateUser(null);
    setCreatedTempCredentials(null);
    setSecurityResetModal(null);
  };

  // Unified Courier Dispatch & Tracking Sheet (used for Ship, Out for Delivery review, and Edit)
  const [dispatchDialogState, setDispatchDialogState] = React.useState<{
    order: (typeof orders)[number];
    mode: DispatchSheetMode;
  } | null>(null);
  const [isSavingTracking, setIsSavingTracking] = React.useState(false);

  const [dispatchServerError, setDispatchServerError] = React.useState<string | null>(null);

  const openDispatchSheet = (
    ord: (typeof orders)[number],
    mode: DispatchSheetMode = 'edit'
  ) => {
    setDispatchServerError(null);
    setDispatchDialogState({ order: ord, mode });
  };

  const handleSubmitDispatch = async (
    payload: DispatchSubmitPayload
  ): Promise<boolean> => {
    setIsSavingTracking(true);
    setDispatchServerError(null);
    try {
      const outcome = await executeGridActionWithResult({
        orderNos: [payload.orderNo],
        actionType: 'attach_tracking',
        courierProvider: payload.courierProvider,
        customCourierName: payload.customCourierName,
        trackingCode: payload.trackingCode,
        consignmentId: payload.consignmentId ?? '',
        customTrackingUrl: payload.customTrackingUrl,
        advanceToStatus: payload.advanceToStatus,
      });
      if (!outcome.ok) {
        setDispatchServerError(outcome.message);
      }
      return outcome.ok;
    } finally {
      setIsSavingTracking(false);
    }
  };

  const executeGridActionWithResult = async (payload: {
    orderNos: string[];
    actionType:
      | 'update_status'
      | 'fix_address'
      | 'verify_bkash'
      | 'book_courier'
      | 'log_call_attempt'
      | 'log_call_status'
      | 'add_staff_note'
      | 'attach_tracking';
    newStatus?: OrderStatus;
    courierProvider?: CourierProvider;
    customCourierName?: string | null;
    customTrackingUrl?: string | null;
    advanceToStatus?: 'shipped' | 'out_for_delivery';
    callStatus?:
      | 'pending'
      | 'confirmed_yes'
      | 'not_answered_busy'
      | 'cancelled_no'
      | 'call_back_requested';
    callStatusNote?: string;
    streetAddress?: string;
    landmark?: string;
    addressOverrideReason?: string;
    staffNote?: string;
    trackingCode?: string;
    consignmentId?: string;
    selfApprovalOverrideReasonBn?: string;
  }): Promise<{ ok: boolean; message: string }> => {
    setActionFeedback(null);
    setPendingActionOrderNos((prev) =>
      Array.from(new Set([...prev, ...payload.orderNos]))
    );
    try {
      // The workspace POST enforces the signed session's CSRF token; without it
      // every grid action (confirm, verify bKash, status bulk update) is refused
      // with a 403 before it ever reaches the domain service.
      const csrfToken = window.sessionStorage.getItem('bg_admin_csrf_token');
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(csrfToken ? { 'x-csrf-token': csrfToken } : {}),
        },
        body: JSON.stringify({
          operation: 'order_grid_action',
          ...payload,
        }),
      });
      const data = (await res.json()) as {
        success: boolean;
        errorBn?: string;
        results?: Array<{ orderNo: string; ok: boolean; messageBn: string }>;
      };

      const allRowResultsOk =
        !data.results || data.results.every((r) => r.ok !== false);
      const isSuccess = Boolean(res.ok && data.success && allRowResultsOk);

      const summaryText =
        data.results?.map((r) => `${r.orderNo}: ${r.messageBn}`).join(' | ') ??
        data.errorBn ??
        'অ্যাকশন সম্পন্ন হয়েছে।';

      setActionFeedback({
        type: isSuccess ? 'success' : 'error',
        text: summaryText,
      });
      await fetchWorkspace();
      return { ok: isSuccess, message: summaryText };
    } catch {
      const msg = locale === 'bn' ? 'সার্ভারে যোগাযোগ করা যায়নি।' : 'Unable to reach server.';
      setActionFeedback({
        type: 'error',
        text: msg,
      });
      return { ok: false, message: msg };
    } finally {
      setPendingActionOrderNos((prev) =>
        prev.filter((no) => !payload.orderNos.includes(no))
      );
    }
  };

  const executeGridAction = async (
    payload: Parameters<typeof executeGridActionWithResult>[0]
  ): Promise<boolean> => {
    const outcome = await executeGridActionWithResult(payload);
    return outcome.ok;
  };

  const handleExportOrders = () => {
    const exportRows = filteredOrders.filter((order) => !selectedOrderNos.length || (order.orderNo && selectedOrderNos.includes(order.orderNo))).map((order) => ({
      orderNo: order.orderNo ?? '',
      createdAt: order.createdAt ?? '',
      customerName: order.customerName ?? '',
      customerPhone: order.customerPhone ?? '',
      districtNameBn: order.districtNameBn ?? '',
      upazilaNameBn: order.upazilaNameBn ?? '',
      streetAddress: order.streetAddress ?? '',
      itemDescSummary:
        order.itemDescSummary ||
        (order.items ?? [])
          .map((i) => `${i.productNameBn} (${i.variantTitleBn}) x${i.quantity}`)
          .join('; '),
      totalPayableBdt: ((order.totalPayablePoisha ?? 0) / 100).toFixed(2),
      deliveryChargeBdt: ((order.deliveryChargePoisha ?? 0) / 100).toFixed(2),
      paymentMethod: order.paymentMethod ?? '',
      manualPaymentTrxId: order.manualPaymentTrxId ?? '',
      customerNote: order.customerNote || order.specialInstruction || '',
      status: order.status ?? '',
      ...order,
    }));
    if (exportRows.length === 0) {
      setActionFeedback({
        type: 'error',
        text:
          locale === 'bn'
            ? 'এক্সপোর্ট করার মতো কোনো অর্ডার নেই।'
            : 'No matching orders to export.',
      });
      return;
    }

    const priorityKeys = [
      'orderNo',
      'createdAt',
      'customerName',
      'customerPhone',
      'districtNameBn',
      'upazilaNameBn',
      'streetAddress',
      'itemDescSummary',
      'totalPayableBdt',
      'deliveryChargeBdt',
      'paymentMethod',
      'manualPaymentTrxId',
      'customerNote',
      'status',
    ];
    const allKeys = Array.from(new Set(exportRows.flatMap((order) => Object.keys(order))));
    const keys = [
      ...priorityKeys,
      ...allKeys.filter((k) => !priorityKeys.includes(k)),
    ];
    const csvValue = (value: unknown) => {
      const raw = (typeof value === 'string' ? value : JSON.stringify(value ?? '')).replace(
        /\r\n|\r|\n/g,
        ' '
      );
      let idx = 0;
      while (idx < raw.length && (raw.charCodeAt(idx) <= 0x20 || raw.charCodeAt(idx) === 0x7f)) {
        idx += 1;
      }
      const lead = raw.charAt(idx);
      const text =
        lead === '=' ||
        lead === '+' ||
        lead === '-' ||
        lead === '@' ||
        lead === '|' ||
        lead === '\uFF1D' ||
        lead === '\uFF0B' ||
        lead === '\uFF0D' ||
        lead === '\uFF20'
          ? `'${raw}`
          : raw;
      return `"${text.replace(/"/g, '""')}"`;
    };
    const csv = [
      keys.map(csvValue).join(','),
      ...exportRows.map((order) => keys.map((key) => csvValue((order as Record<string, unknown>)[key])).join(',')),
    ].join('\r\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `orders-backup-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setActionFeedback({
      type: 'success',
      text:
        locale === 'bn'
          ? `${exportRows.length} টি অর্ডারের CSV ব্যাকআপ ফাইল সফলভাবে ডাউনলোড হয়েছে।`
          : `Downloaded CSV backup for ${exportRows.length} order(s).`,
    });
  };

  const handleSyncCourierTracking = async () => {
    setIsSyncingTracking(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (snapshot?.csrfToken) headers['X-CSRF-Token'] = snapshot.csrfToken;
      const res = await fetch('/api/admin/couriers', {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'sync_status' }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        checkedCount?: number;
        updatedCount?: number;
        messageBn?: string;
        messageEn?: string;
        errorBn?: string;
        errorEn?: string;
      };

      if (res.ok && data.success) {
        setActionFeedback({
          type: 'success',
          text:
            (locale === 'bn' ? data.messageBn : data.messageEn) ||
            (locale === 'bn'
              ? `কুরিয়ার স্ট্যাটাস সিঙ্ক সম্পন্ন (${data.checkedCount ?? 0}টি যাচাই, ${data.updatedCount ?? 0}টি আপডেট)।`
              : `Courier status sync complete (${data.checkedCount ?? 0} checked, ${data.updatedCount ?? 0} updated).`),
        });
        setTrackingSyncAvailable(true);
        await fetchWorkspace();
      } else {
        setActionFeedback({
          type: 'error',
          text:
            (locale === 'bn'
              ? data.errorBn || data.errorEn
              : data.errorEn || data.errorBn) ||
            (locale === 'bn'
              ? 'কুরিয়ার ট্র্যাকিং সিঙ্ক ব্যর্থ হয়েছে।'
              : 'Courier status sync failed.'),
        });
      }
    } catch {
      setActionFeedback({
        type: 'error',
        text: 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।',
      });
    } finally {
      setIsSyncingTracking(false);
    }
  };

  const openOrderDetailsSheet = (
    ord: EnrichedOrderRow,
    initialFocus: 'top' | 'payment' | 'courier' = 'top'
  ) => {
    if (!ord.orderNo) return;
    setDetailsSheetState({ orderNo: ord.orderNo, initialFocus });
  };

  const buildOrderMessageText = (
    ord: EnrichedOrderRow,
    type: 'tracking_link' | 'order_confirmed' | 'delivered' | 'advance_reminder'
  ) => {
    return renderQuickOrderTemplate(snapshot?.messageTemplates ?? [], type, locale, {
      customer_name: ord.customerName || '—', order_id: ord.orderNo || '—',
      brand_name: (locale === 'bn' ? siteSettings.brandNameBn : siteSettings.brandNameEn) || '—',
      total: typeof ord.totalPayablePoisha === 'number' ? formatPoishaToBdt(ord.totalPayablePoisha, locale) : '—',
      cod_amount: typeof ord.codCollectablePoisha === 'number' ? formatPoishaToBdt(ord.codCollectablePoisha, locale) : '—',
      tracking_id: ord.trackingCode || '—', tracking_link: getOrderStatusUrl(ord) || '—',
      items: ord.items?.map((item) => `${item.productNameBn} (${item.variantTitleBn}) × ${item.quantity}`).join(', ') || '—',
      support_phone: siteSettings.supportPhone || '—', delivery_days: '—',
    }) ?? '';

  };

  const openOrderMessageChoice = (ord: EnrichedOrderRow) => setOrderMessageChoice(ord);
  const choiceType = orderMessageChoice
    ? (orderMessageChoice.status === 'delivered' ? 'delivered' : orderMessageChoice.trackingCode ? 'tracking_link' : 'order_confirmed')
    : 'order_confirmed';
  const choiceEventKey: 'ORDER_DELIVERED' | 'ORDER_SHIPPED' | 'ORDER_CONFIRMED' =
    choiceType === 'delivered' ? 'ORDER_DELIVERED' : choiceType === 'tracking_link' ? 'ORDER_SHIPPED' : 'ORDER_CONFIRMED';
  const choiceText = orderMessageChoice ? buildOrderMessageText(orderMessageChoice, choiceType) : '';
  const choicePhoneLocal = normalizeBdPhone(orderMessageChoice?.customerPhone ?? '') ?? '';
  const choicePhoneE164 = choicePhoneLocal ? `+88${choicePhoneLocal}` : '';
  const recordOrderMessageHandoff = (channel: 'wa_me' | 'sms_app' | 'copy_clipboard') => {
    if (!orderMessageChoice?.orderNo || !choicePhoneLocal || !choiceText.trim()) return;
    void fetch('/api/admin/workspace', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        operation: 'record_dispatched_message',
        orderNo: orderMessageChoice.orderNo,
        eventKey: choiceEventKey,
        channel,
        recipientPhone: choicePhoneE164 || choicePhoneLocal,
        messageText: choiceText,
      }),
    })
      .then((r) => (r.ok ? fetchWorkspace() : undefined))
      .catch(() => undefined);
  };

  const handleOpenMfsModal = (ord: EnrichedOrderRow) => {
    openOrderDetailsSheet(ord, 'payment');
  };

  React.useEffect(() => {
    // Only poll while the operation is actually permitted; otherwise this
    // interval would hit a denied endpoint every five minutes forever.
    if (!trackingSyncAvailable) return;
    const timer = setInterval(() => {
      fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operation: 'sync_courier_tracking' }),
      })
        .then((r) => r.json())
        .then((data) => {
          if (data?.success && data?.updatedCount > 0) {
            fetchWorkspace();
          } else if (data && data.success === false) {
            setTrackingSyncAvailable(false);
          }
        })
        .catch(() => {});
    }, 5 * 60 * 1000);
    return () => clearInterval(timer);
  }, [fetchWorkspace, trackingSyncAvailable]);

  const handlePhoneLookupInSmartEntry = async (phoneVal: string) => {
    setSmartPhone(phoneVal);
    smartDraftKeyRef.current = createSmartDraftKey();
    const seq = ++smartLookupSeqRef.current;
    const norm = normalizeBdPhone(phoneVal);
    if (!norm) {
      setSmartCustomerHistory(null);
      return;
    }
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'lookup_phone',
          phone: norm,
        }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        success: boolean;
        history?: typeof smartCustomerHistory;
      };
      if (seq !== smartLookupSeqRef.current) return;
      if (data.success && data.history) {
        setSmartCustomerHistory(data.history);
        const prof = data.history.savedProfile;
        if (prof) {
          if (prof.customerName && !smartName.trim()) {
            setSmartName(prof.customerName);
          }
          const dId = prof.districtId || smartDistrictId;
          const uId = prof.upazilaId || smartUpazilaId;
          const nextStreet =
            prof.streetAddress && !smartStreet.trim()
              ? prof.streetAddress
              : smartStreet;
          const extractedArea = extractLocalityArea(
            prof.recipientArea,
            nextStreet
          );
          const dirDefaults = resolveDirectoryDefaultsForGeo({
            districtId: dId,
            upazilaId: uId,
            existingPostCode: prof.postCode,
            existingArea: extractedArea,
            existingPostOffice: prof.postOffice,
          });
          setSmartDivisionId(
            prof.divisionId ??
              getDivisionForDistrict(dId)?.id ??
              dirDefaults.divisionId
          );
          setSmartDistrictId(dId);
          setSmartUpazilaId(uId);
          setSmartLocalityArea(extractedArea || dirDefaults.area);
          setSmartPostOffice(prof.postOffice || dirDefaults.postOffice);
          const geoFallback = resolveCourierGeoForAddress({
            districtId: dId,
            upazilaId: uId,
            streetAddress: nextStreet,
          });
          setSmartPostCode(
            prof.postCode || dirDefaults.postCode || geoFallback.postCode
          );
          setSmartRecipientCity(prof.recipientCity || geoFallback.recipientCity);
          setSmartRecipientZone(prof.recipientZone || geoFallback.recipientZone);
          setSmartRecipientArea(
            prof.recipientArea ||
              composeCourierRecipientArea(
                extractedArea || dirDefaults.area,
                nextStreet
              ) ||
              geoFallback.recipientArea
          );
          if (prof.streetAddress && !smartStreet.trim()) {
            setSmartStreet(prof.streetAddress);
          }
          if (prof.landmark && !smartLandmark.trim()) {
            setSmartLandmark(prof.landmark);
          }
        }
      }
    } catch {
      // Ignore lookup error
    }
  };

  const brandName =
    locale === 'bn' ? siteSettings.brandNameBn : siteSettings.brandNameEn;

  // ============================================================================
  // VIEW 1: LOADING STATE
  // ============================================================================
  if (isCheckingSession) {
    return (
      <div className="auth-portal min-h-screen flex items-center justify-center p-6">
        <div className="auth-tint auth-tint-a" aria-hidden="true" />
        <div className="auth-tint auth-tint-b" aria-hidden="true" />
        <div className="max-w-sm w-full border border-border rounded-[var(--radius-lg)] p-6 bg-surface text-center space-y-2">
          <p className="text-sm font-bold text-ink">
            {locale === 'bn'
              ? 'অ্যাডমিন সিকিউরিটি সেশন যাচাই হচ্ছে...'
              : 'Verifying Admin Security Session...'}
          </p>
          <p className="text-xs text-muted"><LocalizedText source={"RBAC + TOTP 2FA Gate"} area="admin" /></p>
        </div>
      </div>
    );
  }

  // ============================================================================
  // VIEW 2: FIRST-LOGIN PASSWORD ROTATION & MANDATORY TOTP 2FA ENROLLMENT GATE
  // ============================================================================
  if (gateUser) {
    return (
      <div className="auth-portal min-h-screen flex items-center justify-center p-4">
        <div className="auth-tint auth-tint-a" aria-hidden="true" />
        <div className="auth-tint auth-tint-b" aria-hidden="true" />
        <div data-auth-rise="1" className="max-w-lg w-full">
          <Card surface="surface" padding="lg" className="auth-card space-y-6">
          <div className="flex items-center justify-between border-b border-border pb-4">
            <div className="space-y-1">
              <Badge status="warning">
                {locale === 'bn'
                  ? 'বাধ্যতামূলক প্রথম লগইন সিকিউরিটি গেট'
                  : 'Mandatory First-Login Security Gate'}
              </Badge>
              <h1 className="text-lg sm:text-xl font-bold text-ink">
                {locale === 'bn'
                  ? 'পাসওয়ার্ড পরিবর্তন ও TOTP 2FA এনরোলমেন্ট'
                  : 'Password Rotation & TOTP 2FA Enrollment'}
              </h1>
            </div>
            <KeyRound className="w-6 h-6 text-ink shrink-0" aria-hidden="true" />
          </div>

          <div className="p-3.5 border border-border rounded-[var(--radius-md)] bg-bg text-xs space-y-1.5">
            <p className="font-semibold text-ink">
              <LocalizedText source={"ইউজার:"} area="admin" />{" "}<span className="font-mono">@{gateUser.username}</span> (
              {gateUser.roleSlug})
            </p>
            <p className="text-muted">
              {gateUser.mustChangePassword && gateUser.require2fa
                ? <LocalizedText source={"নিরাপত্তা নীতিমালা অনুযায়ী টেম্পোরারি পাসওয়ার্ড পরিবর্তন এবং Google Authenticator 2FA সক্রিয় না করা পর্যন্ত কোনো পেজ বা API অ্যাক্সেস করা যাবে না।"} area="admin" />
                : gateUser.require2fa && !gateUser.mustChangePassword
                  ? (locale === 'bn'
                      ? 'আপনার অ্যাকাউন্টের জন্য 2FA (Authenticator) সেটআপ বাধ্যতামূলক। নিচের QR স্ক্যান করে ৬ সংখ্যার কোড দিন।'
                      : '2FA enrollment is required for your account. Scan the QR code below and enter the 6-digit code.')
                  : (locale === 'bn' ? 'প্রথম লগইনে টেম্পোরারি পাসওয়ার্ড পরিবর্তন করুন। 2FA আপাতত বন্ধ আছে।' : 'Change your temporary password at first login. 2FA is currently off.')}
            </p>
            <TwoFactorSetup
              open={Boolean(gateUser.require2fa && gateTotpUri)}
              setupUri={gateTotpUri ?? ''}
              manualSecret={gateTotpSecret ?? undefined}
              locale={locale}
              qrSize={136}
              showVerificationForm={false}
              className="mt-2"
            />
          </div>

          <form onSubmit={handleCompleteFirstLoginGate} className="space-y-4">
            <Input
              label={
                gateUser.mustChangePassword
                  ? locale === 'bn'
                    ? 'বর্তমান টেম্পোরারি পাসওয়ার্ড *'
                    : 'Current Temporary Password *'
                  : locale === 'bn'
                    ? 'বর্তমান পাসওয়ার্ড *'
                    : 'Current Password *'
              }
              type="password"
              value={gateCurrentPass}
              onChange={(e) => setGateCurrentPass(e.target.value)}
              required
            />
            {gateUser.mustChangePassword && (
              <div className="space-y-1.5">
                <Input
                  label={
                    locale === 'bn'
                      ? 'নতুন পাসওয়ার্ড (কমপক্ষে ১২ অক্ষর) *'
                      : 'New Password (Min 12 Characters) *'
                  }
                  type="password"
                  value={gateNewPass}
                  onChange={(e) => setGateNewPass(e.target.value)}
                  minLength={PASSWORD_MIN_LENGTH}
                  placeholder="Min 12 chars (Aa1@)..."
                  required
                />
                {gateNewPass.length > 0 && (
                  <PasswordStrengthChecklist
                    password={gateNewPass}
                    username={gateUser.username}
                    locale={locale}
                  />
                )}
              </div>
            )}
            {gateUser.require2fa && (
              <Input
                label={
                  locale === 'bn'
                    ? '৬ সংখ্যার Google Authenticator TOTP কোড *'
                    : '6-Digit TOTP Verification Code *'
                }
                value={gateTotp}
                onChange={(e) => setGateTotp(normalizeTotpCodeInput(e.target.value))}
                placeholder="123456"
                required
              />
            )}

            {gateError && (
              <p className="text-xs font-medium text-danger">{gateError}</p>
            )}

            <div className="flex items-center justify-between gap-3 pt-2">
              <Button
                type="button"
                variant="outline"
                size="md"
                onClick={() => setGateUser(null)}
              >
                {locale === 'bn' ? 'ফিরে যান' : 'Back to Login'}
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={gateSubmitting}
              >
                {gateSubmitting
                  ? locale === 'bn'
                    ? 'যাচাই হচ্ছে...'
                    : 'Verifying...'
                  : gateUser.mustChangePassword
                    ? locale === 'bn'
                      ? 'পাসওয়ার্ড ও 2FA নিশ্চিত করুন'
                      : 'Complete Security Gate'
                    : locale === 'bn'
                      ? '2FA সক্রিয় করে প্রবেশ করুন'
                      : 'Enable 2FA & Sign In'}
              </Button>
            </div>
          </form>
          </Card>
        </div>
      </div>
    );
  }

  // ============================================================================
  // VIEW 3: STRICT ADMIN ERP LOGIN GATE (CONFIRMED DECISION 2)
  // ============================================================================
  if (!snapshot || !snapshot.authorized || !snapshot.currentUser) {
    return (
      <div className="auth-portal min-h-screen flex flex-col justify-center py-12 px-4 sm:px-6">
        <div className="auth-tint auth-tint-a" aria-hidden="true" />
        <div className="auth-tint auth-tint-b" aria-hidden="true" />
        <div className="relative max-w-4xl mx-auto w-full grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {workspaceLoadFailed && (
            <div
              data-auth-alert
              role="alert"
              className="lg:col-span-12 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-[#b45309]/30 bg-[#fffbeb] p-4 text-sm text-ink"
            >
              <span className="flex items-start gap-2">
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0 text-[#b45309]"
                  aria-hidden="true"
                />
                <span>
                {locale === 'bn'
                  ? 'অ্যাডমিন সার্ভার এখন সাড়া দিচ্ছে না। লগইন করার আগে সংযোগ আবার চেষ্টা করুন।'
                  : 'The admin service is unavailable. Please retry the connection before signing in.'}
                  {workspaceLoadStatus !== null && (
                    <span className="ml-1.5 font-mono text-[11px] text-muted">
                      {workspaceLoadStatus === 0
                        ? '(network)'
                        : `(HTTP ${workspaceLoadStatus})`}
                    </span>
                  )}
                </span>
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void fetchWorkspace()}
              >
                {locale === 'bn' ? 'আবার চেষ্টা করুন' : 'Retry'}
              </Button>
            </div>
          )}
          {/* Left: Strict Username + Password + TOTP 2FA Login Card */}
          <div data-auth-rise="2" className="lg:col-span-6">
            <Card surface="surface" padding="lg" className="auth-card space-y-6">
            <div className="flex items-center justify-between border-b border-border pb-4">
              <div className="flex items-start gap-3">
                {(() => {
                  const logoSrc = (siteSettings?.storefront?.logoUrl || siteSettings?.storefront?.faviconUrl || '').trim();
                  return logoSrc ? (
                    <img
                      src={logoSrc}
                      alt={brandName}
                      width={44}
                      height={44}
                      referrerPolicy="no-referrer"
                      className="h-11 w-11 shrink-0 rounded-xl object-contain bg-white border border-border"
                    />
                  ) : (
                    <div className="h-11 w-11 shrink-0 rounded-xl bg-ink text-bg flex items-center justify-center font-bold text-lg">
                      প
                    </div>
                  );
                })()}
                <div>
                  <span className="panchabindu-loader mb-2" aria-hidden="true">
                    <span /><span /><span /><span /><span />
                  </span>
                  <p className="text-xs font-mono uppercase text-muted">
                    <LocalizedText source={"CONSIGNMENT ERP AUTH GATE"} area="admin" />{" "}</p>
                  <h1 className="auth-display text-2xl font-bold text-ink mt-0.5">
                    {brandName} — {locale === 'bn' ? 'অ্যাডমিন লগইন' : 'Admin Login'}
                  </h1>
                  <p className="mt-1.5 text-xs text-muted">{locale === 'bn' ? 'অনুমোদিত টিম সদস্যদের নিরাপদ প্রবেশপথ' : 'Secure access for authorized team members'}</p>
                </div>
              </div>
              <Lock className="w-5 h-5 text-ink" aria-hidden="true" />
            </div>

            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <Input
                label={
                  locale === 'bn'
                    ? 'ইউজারনেম (Username) *'
                    : 'Username (Lowercase) *'
                }
                value={loginUsername}
                onChange={(e) => setLoginUsername(e.target.value)}
                placeholder={locale === 'bn' ? 'আপনার ইউজারনেম' : 'Your username'}
                autoComplete="username"
                required
              />
              <div className="relative">
                <Input
                  label={locale === 'bn' ? 'পাসওয়ার্ড (Password) *' : 'Password *'}
                  type={showLoginPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  required
                />
                <button type="button" onClick={() => setShowLoginPassword((value) => !value)}
                  aria-label={showLoginPassword ? (locale === 'bn' ? 'পাসওয়ার্ড লুকান' : 'Hide password') : (locale === 'bn' ? 'পাসওয়ার্ড দেখুন' : 'Show password')}
                  className="absolute bottom-0 right-1 flex h-11 w-11 items-center justify-center rounded-md text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">
                  {showLoginPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                </button>
              </div>
              {loginTotpEnabled && <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-ink">
                    {locale === 'bn'
                    ? 'RFC 6238 TOTP কোড (শুধু 2FA চালু থাকলে)'
                    : 'Authenticator code (only when 2FA is enabled)'}
                  </span>
                </div>
                <Input
                  value={loginTotp}
                  onChange={(e) => setLoginTotp(normalizeTotpCodeInput(e.target.value))}
                  placeholder={
                    locale === 'bn'
                      ? 'অথেনটিকেটর অ্যাপের ৬ সংখ্যার TOTP কোড'
                      : '6-Digit RFC 6238 TOTP'
                  }
                />
              </div>}

              {loginError && (
                <div
                  role="alert"
                  className="p-3 border border-danger rounded-[var(--radius-md)] bg-bg text-xs font-medium text-danger flex items-center gap-2"
                >
                  <AlertCircle
                    className="w-4 h-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{loginError}</span>
                </div>
              )}

              <Button
                type="submit"
                variant="primary"
                size="lg"
                disabled={loginLoading}
                className="w-full"
                leftIcon={
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                }
              >
                {loginLoading
                  ? locale === 'bn'
                    ? 'লগইন যাচাই হচ্ছে...'
                    : 'Authenticating...'
                  : locale === 'bn'
                  ? 'লগইন করে ইআরপি-তে প্রবেশ করুন'
                  : 'Log in to Admin ERP'}
              </Button>
            </form>

            <ForgotPasswordForm scope="staff" locale={locale} />

            <div className="pt-2 border-t border-border flex items-center justify-between text-xs text-muted">
              <span><LocalizedText source={"৫ বার ভুল চেষ্টায় ৩০ মিনিট অটো-লকআউট"} area="admin" /></span>
              <Link href="/" className="text-ink font-semibold hover:underline">
                {locale === 'bn' ? 'স্টোরফ্রন্টে ফিরুন' : 'Back to Storefront'}
              </Link>
            </div>
            </Card>
          </div>

          {/* Same layout; no published credentials or TOTP previews. */}
          <div data-auth-rise="3" className="lg:col-span-6">
            <Card surface="bg" padding="lg" className="auth-card space-y-4">
            <div className="border-b border-border pb-3">
              <h2 className="auth-display text-base font-bold text-ink">
                {locale === 'bn'
                  ? 'নিরাপদ অ্যাকাউন্ট প্রবেশ'
                  : 'Secure Account Access'}
              </h2>
              <p className="text-xs text-muted mt-0.5">
                {locale === 'bn' ? 'আপনার অনুমোদিত ইউজারনেম ও পাসওয়ার্ড ব্যবহার করুন; 2FA চালু থাকলেই শুধু অথেনটিকেটর কোড দিন। এখানে কোনো ডেমো পাসওয়ার্ড বা 2FA প্রিভিউ দেওয়া হয় না।' : 'Use your authorized username and password; enter an authenticator code only when 2FA is enabled for the account. Demo passwords and 2FA previews are not published here.'}
              </p>
            </div>

            <div className="space-y-3">
              {previewSetupAvailable ? (
                <form onSubmit={handlePreviewSetupSubmit} className="space-y-3 rounded-[var(--radius-md)] border border-border bg-surface p-4">
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-ink">
                      {locale === 'bn'
                        ? 'ডেমো প্রিভিউ — অ্যাডমিন এক্সেস সেটআপ'
                        : 'Demo Preview — Set Admin Access'}
                    </p>
                    <p className="text-[11px] leading-relaxed text-muted">
                      {locale === 'bn'
                        ? `এটি আইসোলেটেড ডেমো প্রিভিউ। ইউজারনেম "${loginUsername || 'preview_admin'}"-এর জন্য যেকোনো ৮+ অক্ষরের পাসওয়ার্ড দিয়ে সরাসরি অ্যাডমিন প্যানেলে প্রবেশ করুন। (প্রোডাকশনে এটি বন্ধ থাকে; একবার সেট করলে লক হয়ে যাবে।)`
                        : `Isolated demo preview only. Set any 8+ character password for "${loginUsername || 'preview_admin'}" to sign in right away. (Disabled in production and locks once claimed.)`}
                    </p>
                  </div>
                  <Input
                    label={locale === 'bn' ? 'নতুন প্রিভিউ পাসওয়ার্ড (৮+ অক্ষর) *' : 'New preview password (8+ chars) *'}
                    type="password"
                    autoComplete="new-password"
                    minLength={8}
                    maxLength={128}
                    value={previewNewPass}
                    onChange={(e) => setPreviewNewPass(e.target.value)}
                    placeholder={locale === 'bn' ? 'যেকোনো ৮+ অক্ষরের পাসওয়ার্ড' : 'Any 8+ character password'}
                    required
                  />
                  {previewSetupError && (
                    <p role="alert" className="text-xs text-danger font-medium">
                      {previewSetupError}
                    </p>
                  )}
                  <Button
                    type="submit"
                    variant="primary"
                    size="md"
                    disabled={previewSetupBusy || previewNewPass.length < 8}
                    className="w-full"
                    leftIcon={<KeyRound className="w-4 h-4" aria-hidden="true" />}
                  >
                    {previewSetupBusy
                      ? locale === 'bn'
                        ? 'সেটআপ হচ্ছে…'
                        : 'Setting up…'
                      : locale === 'bn'
                        ? 'পাসওয়ার্ড সেট করে অ্যাডমিন প্যানেলে ঢুকুন'
                        : 'Set Password & Enter Admin'}
                  </Button>
                </form>
              ) : (
                <div className="flex items-start gap-3 rounded-[var(--radius-md)] border border-border bg-surface p-4">
                  <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden="true" />
                  <p className="text-xs leading-relaxed text-muted">{locale === 'bn' ? 'প্রথম প্রবেশে পাসওয়ার্ড পরিবর্তন ও অ্যাকাউন্টে চালু থাকলে 2FA যাচাই সম্পন্ন করুন। আপনার লগইন তথ্য কারও সঙ্গে শেয়ার করবেন না।' : 'Complete password rotation on first access and 2FA when enabled for your account. Never share your credentials.'}</p>
                </div>
              )}
              <p className="text-xs text-muted">{locale === 'bn' ? 'প্রবেশে সমস্যা হলে অনুমোদিত অ্যাডমিনের সঙ্গে যোগাযোগ করুন।' : 'If access fails, contact your authorized administrator.'}</p>
            </div>
            </Card>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // VIEW 4: AUTHENTICATED ADMIN ERP WORKSPACE (PHASE 4A)
  // ============================================================================
  const currentUser = snapshot.currentUser;
  const isSuperAdmin = currentUser.roleSlug === 'super_admin';
  const isVendor = currentUser.roleSlug === 'vendor';
  const orders = snapshot.orders ?? [];
  const activeDetailsOrder = detailsSheetState
    ? orders.find((o) => o.orderNo === detailsSheetState.orderNo) ?? null
    : null;
  const products = snapshot.products ?? [];
  const canModerateReviews = snapshot.canModerateProductReviews ?? isSuperAdmin;
  const catalogReviews = snapshot.phase6Overview?.moderatedReviews ?? snapshot.moderatedReviews ?? [];
  const canOpenFinance = !isVendor && resolveVisibleFinanceTabs(isSuperAdmin, currentUser.roleSlug).length > 0;
  const openOrderQueue = (action: string) => {
    setOrderSearch('');
    setOrderDate('');
    setOrderPeriod(undefined);
    setStageFilter('all');
    setQueueFilter((action as OrderQueueFilter) || 'ALL');
    setSelectedOrderNos([]);
    setActiveTab('orders_grid');
  };

  const openDashboardDestination = (target: DashboardDestination) => {
    if (target.kind === 'executive_module' && !isSuperAdmin) return;
    if (
      (target.kind === 'finance' && !canOpenFinance) ||
      (target.kind === 'catalog' && target.view === 'reviews' && !canModerateReviews) ||
      ((target.kind === 'vendor_payouts' ||
        target.kind === 'vendor_approvals' ||
        target.kind === 'vendor_record') &&
        !isSuperAdmin) ||
      ((target.kind === 'inbox' || target.kind === 'cart_recovery') && isVendor)
    ) {
      return;
    }
    focusWorkspaceOnChange.current = true;
    setDashboardEntry(target);
    switch (target.kind) {
      case 'orders':
        openOrderQueue('ALL');
        setOrderDate(target.date ?? '');
        setOrderPeriod(target.period);
        triggerFocusHighlight('section', 'orders-queue');
        break;
      case 'order_record': {
        openOrderQueue('ALL');
        setOrderSearch(target.orderNo);
        triggerFocusHighlight('order', target.orderNo);
        setDetailsSheetState({
          orderNo: target.orderNo,
          initialFocus: target.focusTab ?? 'top',
        });
        break;
      }
      case 'product_record': {
        setFocusedProductId(target.productId);
        setFocusedVariantId(target.variantId ?? null);
        setProductStudioStockView('all');
        setProductStudioViewNonce((v) => v + 1);
        setActiveTab('product_studio');
        triggerFocusHighlight(
          target.variantId ? 'variant' : 'product',
          target.variantId ?? target.productId
        );
        break;
      }
      case 'vendor_record': {
        setVendorsStatusFilter('all');
        setVendorsSubTab('directory');
        setFocusedVendorId(target.vendorId);
        setActiveTab('vendors');
        triggerFocusHighlight('vendor', target.vendorId);
        break;
      }
      case 'executive_module': {
        if (target.module === 'vendor') setVendorsSubTab('overview');
        if (target.module === 'notifications') setControlInitialSection('operations');
        setActiveTab(
          (
            {
              analytics: 'visitor_analytics',
              courier: 'courier_360',
              vendor: 'vendors',
              customers: 'crm_contacts',
              notifications: 'control_center',
              security: 'users_and_rbac',
            } as const
          )[target.module]
        );
        if (target.module === 'courier') triggerFocusHighlight('section', 'courier-cod');
        else if (target.module === 'security') triggerFocusHighlight('section', 'security-rbac');
        else if (target.module === 'notifications') triggerFocusHighlight('section', 'email-settings');
        else if (target.module === 'customers') triggerFocusHighlight('section', 'crm-abandoned-carts');
        break;
      }
      case 'queue':
        openOrderQueue(target.queue);
        triggerFocusHighlight('section', 'orders-queue');
        break;
      case 'catalog':
        setFocusedProductId(target.productId ?? null);
        setFocusedVariantId(target.variantId ?? null);
        setProductStudioStockView(target.view);
        setProductStudioViewNonce((v) => v + 1);
        setActiveTab('product_studio');
        if (target.variantId) triggerFocusHighlight('variant', target.variantId);
        else if (target.productId) triggerFocusHighlight('product', target.productId);
        else if (target.view === 'reviews') triggerFocusHighlight('section', 'catalog-reviews');
        else triggerFocusHighlight('section', 'catalog-products');
        break;
      case 'inbox':
        setFocusedInquiryId(target.inquiryId ?? null);
        setFocusedSupportTicketId(target.supportTicketId ?? null);
        setMessagingSubTab(target.channel ?? (target.supportTicketId ? 'vendor' : 'customer'));
        setActiveTab('messaging_hub');
        if (target.supportTicketId) {
          triggerFocusHighlight('support_ticket', target.supportTicketId);
        } else if (target.inquiryId) {
          triggerFocusHighlight('inquiry', target.inquiryId);
        } else {
          triggerFocusHighlight('section', 'messaging-inbox');
        }
        break;
      case 'cart_recovery':
        setCrmAbandonedNonce((v) => v + 1);
        setActiveTab('crm_contacts');
        triggerFocusHighlight('section', 'crm-abandoned-carts');
        break;
      case 'vendor_approvals':
        setFocusedVendorId(null);
        setVendorsApprovalFilter(target.filter ?? 'all');
        setVendorsSubTab('approvals');
        setActiveTab('vendors');
        if (target.focusScope && target.focusId) {
          triggerFocusHighlight(target.focusScope, target.focusId);
        } else {
          triggerFocusHighlight('section', 'vendor-approvals');
        }
        break;
      case 'vendor_payouts':
        setFocusedVendorId(null);
        setPayoutsSubTab(target.subTab ?? 'register');
        setPayoutsVendorFilter(target.vendorId ?? null);
        setPayoutsStatusFilter(target.status);
        setPayoutsOpenCreateMode(null);
        setVendorsSubTab('payouts');
        setActiveTab('vendors');
        if (target.reversalId) {
          triggerFocusHighlight('reversal', target.reversalId);
        } else if (target.payoutId) {
          triggerFocusHighlight('payout', target.payoutId);
        } else {
          triggerFocusHighlight('section', 'vendor-payouts');
        }
        break;
      case 'courier_claim':
        setActiveTab('courier_360');
        if (target.claimId) {
          triggerFocusHighlight('courier_claim', target.claimId);
        } else if (target.orderNo) {
          triggerFocusHighlight('order', target.orderNo);
          setDetailsSheetState({ orderNo: target.orderNo, initialFocus: 'courier' });
        } else {
          triggerFocusHighlight('section', 'courier-cod');
        }
        break;
      case 'system_alert':
        if (target.tab === 'phase5_readiness') {
          setActiveTab('phase5_readiness');
          triggerFocusHighlight('section', 'phase5-audit');
        } else {
          setControlInitialSection('operations');
          setActiveTab('control_center');
          if (target.emailLogId) {
            triggerFocusHighlight('email_log', target.emailLogId);
          } else if (target.section === 'emergency_stop') {
            triggerFocusHighlight('section', 'emergency-stop');
          } else {
            triggerFocusHighlight('section', 'email-settings');
          }
        }
        break;
      case 'finance':
        setActiveTab('finance_product360');
        break;
    }
  };

  const handleOpenNotification = (n: AdminNotificationItem) => {
    // 1. Owner Inbox financial mismatch jumps to single Dashboard with Reconciliation expanded inline
    if (n.ownerEvent === 'financial_mismatch') {
      setDashboardExpandSection('reconciliation');
      setActiveTab('dashboard');
      return;
    }

    // 2. Owner Inbox stock/vendor/order events with entityRef resolve to exact record when found
    if (n.entityRef) {
      const ref = n.entityRef.trim();
      if (n.type === 'stock_alert') {
        for (const p of products) {
          if (p.productId === ref || p.nameEn === ref || p.nameBn === ref) {
            if (p.productId) {
              openDashboardDestination({ kind: 'product_record', productId: p.productId });
              return;
            }
          }
          const matchedVariant = (p.variants ?? []).find(
            (v) =>
              v.variantId === ref ||
              v.publicSku === ref ||
              v.internalVendorSku === ref
          );
          if (matchedVariant && p.productId) {
            openDashboardDestination({
              kind: 'product_record',
              productId: p.productId,
              variantId: matchedVariant.variantId,
            });
            return;
          }
        }
      }
      if (n.type === 'vendor_approval') {
        const matchedVendor = (snapshot.vendorEscrow?.vendors ?? []).find(
          (v) => v.profile.vendorId === ref || v.profile.vendorCode === ref
        );
        if (matchedVendor && n.ownerEvent === 'vendor_application') {
          openDashboardDestination({ kind: 'vendor_record', vendorId: matchedVendor.profile.vendorId });
          return;
        }
        const matchedPayout = (snapshot.vendorEscrow?.payoutRequests ?? []).find(
          (p) => p.payoutId === ref || p.vendorId === ref
        );
        if (matchedPayout && (n.ownerEvent === 'payout_request' || n.ownerEvent === 'payout_payment')) {
          openDashboardDestination({
            kind: 'vendor_payouts',
            status: n.ownerEvent === 'payout_payment' ? 'paid' : 'requested',
            vendorId: matchedPayout.vendorId,
            payoutId: matchedPayout.payoutId,
          });
          return;
        }
      }
    }

    // 3. Primary typed deepLink path
    if (n.deepLink) {
      openDashboardDestination(n.deepLink);
      return;
    }

    // 4. Legacy fallback path
    if (n.targetTab === 'control_center') setControlInitialSection('operations');
    if (n.targetQueue === 'VENDOR_SUPPORT_INBOX') {
      openDashboardDestination({ kind: 'inbox', channel: 'vendor' });
    } else if (n.targetQueue === 'VENDORS_APPROVALS') {
      openDashboardDestination({ kind: 'vendor_approvals', filter: 'all' });
    } else if (n.targetQueue?.startsWith('VENDORS_ONBOARDING:')) {
      const vid = n.targetQueue.slice('VENDORS_ONBOARDING:'.length);
      if (vid) openDashboardDestination({ kind: 'vendor_record', vendorId: vid });
      else openDashboardDestination({ kind: 'vendor_approvals', filter: 'profile_kyc' });
    } else if (n.targetQueue?.startsWith('PAYOUTS_REQUESTED:')) {
      const vid = n.targetQueue.slice('PAYOUTS_REQUESTED:'.length);
      openDashboardDestination({ kind: 'vendor_payouts', status: 'requested', vendorId: vid || undefined });
    } else if (n.targetQueue?.startsWith('PAYOUTS_APPROVED:')) {
      const vid = n.targetQueue.slice('PAYOUTS_APPROVED:'.length);
      openDashboardDestination({ kind: 'vendor_payouts', status: 'approved', vendorId: vid || undefined });
    } else if (n.targetQueue === 'PAYOUTS_LEDGER') {
      openDashboardDestination({ kind: 'vendor_payouts', status: 'requested', subTab: 'ledger' });
    } else if (n.targetQueue?.startsWith('CUSTOMER_INQUIRY:')) {
      const inqId = n.targetQueue.slice('CUSTOMER_INQUIRY:'.length);
      openDashboardDestination({ kind: 'inbox', channel: 'customer', inquiryId: inqId || undefined });
    } else if (n.targetQueue) {
      openOrderQueue(n.targetQueue);
    } else {
      setActiveTab(n.targetTab as AdminTabKey);
    }
  };

  // Filtered Orders for Minimalist Orders Management
  const filteredOrders = filterOrdersMinimal(orders, {
    stage: stageFilter,
    queueFilter,
    search: orderSearch,
  }).filter((order) => {
    if (!orderDate && !orderPeriod) return true;
    const key = order.createdAt ? dashboardDayKey(order.createdAt) : '';
    return orderDate ? key === orderDate : !!orderPeriod && key >= orderPeriod.start && key <= orderPeriod.end;
  });

  // Smart Order Entry Live Profit, Promo, Discount & Delivery Calculation
  const allVariantsFlat = products
    .filter((p) => p.status !== 'archived' && p.status !== 'draft')
    .flatMap((p) =>
      (p.variants ?? []).map((v) => ({
        product: p,
        variant: v,
      }))
    );

  const smartDistrict =
    getDistrictById(smartDistrictId) ?? getDistrictById(47)!;
  const smartBaseRates = getDistrictDeliveryRates(
    smartDistrict.id,
    siteSettings.bdPostDefaultPerKgPoisha
  );
  const smartOverride =
    snapshot?.districtRates?.find((r) => r.districtId === smartDistrict.id) ??
    siteSettings.districtRateOverrides?.[smartDistrict.id];
  const smartRates = {
    base1KgPoisha: smartOverride?.base1KgPoisha ?? smartBaseRates.base1KgPoisha,
    extraPerKgPoisha:
      smartOverride?.extraPerKgPoisha ?? smartBaseRates.extraPerKgPoisha,
    bdPostPerKgPoisha:
      smartOverride?.bdPostPerKgPoisha ?? smartBaseRates.bdPostPerKgPoisha,
    isFreeDeliveryDistrict: Boolean(smartOverride?.isFreeDeliveryDistrict),
  };

  const smartCartLines = smartItems.flatMap((item) => {
    const pair = allVariantsFlat.find(({ product, variant }) =>
      product.productId === item.productId && variant.variantId === item.variantId,
    );
    return pair ? [{ ...item, ...pair }] : [];
  });
  const smartCartQtyMap: Record<string, number> = {};
  for (const line of smartCartLines) {
    smartCartQtyMap[line.variant.variantId] = line.quantity;
  }
  const smartCartHasMissingItems = smartCartLines.length !== smartItems.length;
  const smartCartHasStockIssue = smartCartLines.some(
    ({ quantity, variant }) => quantity > Math.min(100, variant.stockAvailable),
  );
  const smartLineSubtotalPoisha = smartCartLines.reduce(
    (total, { quantity, variant }) => total + variant.salePricePoisha * quantity,
    0,
  );
  const smartLineWeightGrams = smartCartLines.reduce(
    (total, { quantity, variant }) => total + (variant.weightGrams || 500) * quantity,
    0,
  );
  const smartCartHasWeightIssue = smartCartLines.length > 0 && (smartLineWeightGrams < 100 || smartLineWeightGrams > 50000);

  const smartDeliveryCalc = calculateDeliveryCharge({
    method: smartDeliveryMethod,
    totalWeightGrams: smartLineWeightGrams,
    orderSubtotalPoisha: smartLineSubtotalPoisha,
    freeDeliveryThresholdPoisha: siteSettings.freeDeliveryThresholdPoisha,
    isGlobalFreeDelivery:
      siteSettings.globalFreeDelivery || smartRates.isFreeDeliveryDistrict,
    isAllItemsFreeDelivery: smartCartLines.length > 0 && smartCartLines.every(({ product }) => product.isFreeDelivery),
    courierBaseRate1KgPoisha: smartRates.base1KgPoisha,
    courierExtraPerKgPoisha: smartRates.extraPerKgPoisha,
    bdPostPerKgPoisha: smartRates.bdPostPerKgPoisha,
  });

  const smartAddrQuality = evaluateAddressQuality({
    districtId: smartDistrict.id,
    upazilaId: smartUpazilaId,
    streetAddress: smartStreet,
    landmark: smartLandmark,
    customerPhone: smartPhone || '01700000000',
  });

  // Profit-at-Entry, Promo & Manual Discount (Poisha-exact, server-revalidated on submit)
  const smartSupplierPayablePoisha = smartCartLines.reduce(
    (total, { quantity, variant }) => total + variant.supplierPayablePoisha * quantity,
    0,
  );
  const smartTotalPlatformMarginPoisha = smartCartLines.reduce(
    (total, { quantity, variant }) =>
      total + Math.max(0, (variant.salePricePoisha - variant.supplierPayablePoisha) * quantity),
    0,
  );
  const smartActivePromos = (snapshot?.promoCodes ?? []).filter(
    (p) => p.isActive && (!p.expiresAt || Date.parse(p.expiresAt) > Date.now()),
  );
  const smartMatchedPromo = smartPromoCode.trim()
    ? (snapshot?.promoCodes ?? []).find(
        (p) => p.code.toUpperCase() === smartPromoCode.trim().toUpperCase(),
      )
    : undefined;
  const smartPromoEval =
    smartMatchedPromo && smartCartLines.length > 0
      ? calculatePromoDiscount({
          promo: smartMatchedPromo,
          items: smartCartLines.map(({ product, variant, quantity }) =>
            buildOrderItemPricingSnapshot({
              unitSupplierCostPoisha: variant.supplierCostPoisha,
              unitSupplierProfitPoisha: variant.supplierProfitPoisha,
              unitPlatformMarginPoisha: Math.max(0, variant.salePricePoisha - variant.supplierPayablePoisha),
              quantity,
              productCommissionOverrideBp: product.commissionOverrideBp ?? null,
              globalDefaultCommissionBp: snapshot?.siteSettings?.globalDefaultCommissionBp ?? 0,
              globalHoldDays: snapshot?.siteSettings?.globalEscrowHoldDays ?? 7,
            }),
          ),
          itemVendorIds: smartCartLines.map(({ product }) => product.vendorId ?? ''),
        })
      : null;
  const smartPromoDiscountPoisha = smartPromoEval?.valid ? smartPromoEval.discountPoisha : 0;
  const smartParsedCustomDiscountPoisha = smartCustomDiscountTaka.trim()
    ? tryParseNonNegativeTakaToPoisha(smartCustomDiscountTaka)
    : 0;
  const smartCustomDiscountInvalid =
    Boolean(smartCustomDiscountTaka.trim()) &&
    (smartParsedCustomDiscountPoisha === null ||
      !Number.isSafeInteger(smartParsedCustomDiscountPoisha) ||
      smartParsedCustomDiscountPoisha < 0);
  const smartCustomDiscountRawPoisha =
    !smartCustomDiscountInvalid && smartParsedCustomDiscountPoisha !== null
      ? smartParsedCustomDiscountPoisha
      : 0;
  const smartActorMaxDiscountBp = Math.max(
    0,
    Math.min(
      10000,
      Math.round(
        currentUser.maxDiscountBp ??
          snapshot.activeRole?.maxDiscountBp ??
          (isSuperAdmin ? 5000 : 0),
      ),
    ),
  );
  const smartActorMaxDiscountPctLabel =
    smartActorMaxDiscountBp % 100 === 0
      ? String(smartActorMaxDiscountBp / 100)
      : (smartActorMaxDiscountBp / 100).toFixed(2);
  const smartRoleMaxDiscountPoisha = Math.floor(
    (smartLineSubtotalPoisha * smartActorMaxDiscountBp) / 10000,
  );
  const smartCombinedRequestedDiscountPoisha =
    smartPromoDiscountPoisha + smartCustomDiscountRawPoisha;
  const smartRemainingMarginForManualPoisha = Math.max(
    0,
    smartTotalPlatformMarginPoisha - smartPromoDiscountPoisha,
  );
  const smartRemainingRoleForManualPoisha = Math.max(
    0,
    smartRoleMaxDiscountPoisha - smartPromoDiscountPoisha,
  );
  const smartEffectiveRemainingManualPoisha = Math.min(
    smartRemainingMarginForManualPoisha,
    smartRemainingRoleForManualPoisha,
  );
  const smartCustomDiscountExceedsMargin =
    smartCartLines.length > 0 &&
    smartCustomDiscountRawPoisha > 0 &&
    smartCombinedRequestedDiscountPoisha > smartTotalPlatformMarginPoisha;
  const smartCustomDiscountExceedsRoleCap =
    smartCartLines.length > 0 &&
    smartCustomDiscountRawPoisha > 0 &&
    smartCombinedRequestedDiscountPoisha > smartRoleMaxDiscountPoisha;
  const smartCombinedDiscountPoisha = Math.min(
    smartTotalPlatformMarginPoisha,
    smartCombinedRequestedDiscountPoisha,
  );
  const smartDuplicateBkashTrx =
    smartPaymentMethod === 'bkash_manual' && smartTrxId.trim().length >= 4
      ? findClientDuplicateBkashTrx(
          orders,
          snapshot?.manualPaymentSubmissions ?? [],
          smartTrxId,
        )
      : null;
  const smartSenderPhoneInvalid =
    smartPaymentMethod === 'bkash_manual' &&
    Boolean(smartSenderPhone.trim()) &&
    !normalizeBdPhone(smartSenderPhone);
  const smartFreeDeliveryRemainingPoisha =
    (siteSettings.freeDeliveryThresholdPoisha ?? 0) > 0 &&
    !smartDeliveryCalc.isFreeDeliveryApplied &&
    smartLineSubtotalPoisha > 0
      ? Math.max(0, siteSettings.freeDeliveryThresholdPoisha - smartLineSubtotalPoisha)
      : 0;
  const smartParsedPaste = smartPasteText.trim()
    ? parseSocialOrderMessage(smartPasteText)
    : null;
  const smartRepeatCustomerSource = (() => {
    if (!smartCustomerHistory?.validPhone || !smartCustomerHistory.normalizedPhone) return null;
    if (smartCustomerHistory.savedProfile) {
      return {
        customerName: smartCustomerHistory.savedProfile.customerName,
        divisionId: smartCustomerHistory.savedProfile.divisionId,
        districtId: smartCustomerHistory.savedProfile.districtId,
        upazilaId: smartCustomerHistory.savedProfile.upazilaId,
        postCode: smartCustomerHistory.savedProfile.postCode,
        postOffice: smartCustomerHistory.savedProfile.postOffice,
        recipientCity: smartCustomerHistory.savedProfile.recipientCity,
        recipientZone: smartCustomerHistory.savedProfile.recipientZone,
        recipientArea: smartCustomerHistory.savedProfile.recipientArea,
        streetAddress: smartCustomerHistory.savedProfile.streetAddress,
        landmark: smartCustomerHistory.savedProfile.landmark,
      };
    }
    const pastOrder = orders.find(
      (o) => normalizeBdPhone(o.customerPhone ?? '') === smartCustomerHistory.normalizedPhone,
    );
    if (!pastOrder) return null;
    return {
      customerName: pastOrder.customerName,
      divisionId: pastOrder.divisionId,
      districtId: pastOrder.districtId,
      upazilaId: pastOrder.upazilaId,
      postCode: pastOrder.postCode,
      postOffice: pastOrder.postOffice,
      recipientCity: pastOrder.recipientCity,
      recipientZone: pastOrder.recipientZone,
      recipientArea: pastOrder.recipientArea,
      streetAddress: pastOrder.streetAddress,
      landmark: pastOrder.landmark,
    };
  })();

  const applyRepeatCustomerProfile = () => {
    if (!smartRepeatCustomerSource) return;
    if (smartRepeatCustomerSource.customerName) {
      setSmartName(smartRepeatCustomerSource.customerName);
    }
    const dId = smartRepeatCustomerSource.districtId || smartDistrictId;
    const uId = smartRepeatCustomerSource.upazilaId || smartUpazilaId;
    const nextStreet = smartRepeatCustomerSource.streetAddress || smartStreet;
    const extractedArea = extractLocalityArea(
      smartRepeatCustomerSource.recipientArea,
      nextStreet,
    );
    const dirDefaults = resolveDirectoryDefaultsForGeo({
      districtId: dId,
      upazilaId: uId,
      existingPostCode: smartRepeatCustomerSource.postCode || undefined,
      existingArea: extractedArea,
      existingPostOffice: smartRepeatCustomerSource.postOffice || undefined,
    });
    const derivedCourier = deriveCourierFieldsFromAddress({
      districtId: dId,
      upazilaId: uId,
      area: extractedArea || dirDefaults.area,
      streetAddress: nextStreet,
      postCode: smartRepeatCustomerSource.postCode || dirDefaults.postCode,
    });
    setSmartDivisionId(
      smartRepeatCustomerSource.divisionId ??
        getDivisionForDistrict(dId)?.id ??
        dirDefaults.divisionId,
    );
    setSmartDistrictId(dId);
    setSmartUpazilaId(uId);
    setSmartLocalityArea(extractedArea || dirDefaults.area);
    setSmartPostOffice(smartRepeatCustomerSource.postOffice || dirDefaults.postOffice);
    setSmartPostCode(smartRepeatCustomerSource.postCode || derivedCourier.postCode);
    setSmartRecipientCity(
      smartRepeatCustomerSource.recipientCity || derivedCourier.recipientCity,
    );
    setSmartRecipientZone(
      smartRepeatCustomerSource.recipientZone || derivedCourier.recipientZone,
    );
    setSmartRecipientArea(
      smartRepeatCustomerSource.recipientArea || derivedCourier.recipientArea,
    );
    if (smartRepeatCustomerSource.streetAddress) {
      setSmartStreet(smartRepeatCustomerSource.streetAddress);
    }
    if (smartRepeatCustomerSource.landmark) {
      setSmartLandmark(smartRepeatCustomerSource.landmark);
    }
  };

  const applyParsedSocialPaste = () => {
    if (!smartParsedPaste || smartParsedPaste.fieldCount === 0) return;
    if (smartParsedPaste.phone) {
      void handlePhoneLookupInSmartEntry(smartParsedPaste.phone);
    }
    if (smartParsedPaste.name) {
      setSmartName(smartParsedPaste.name);
    }
    const nextStreet = smartParsedPaste.streetAddress ?? smartStreet;
    if (smartParsedPaste.streetAddress) {
      setSmartStreet(smartParsedPaste.streetAddress);
    }
    if (smartParsedPaste.customerNote) {
      setSmartCustomerNote(smartParsedPaste.customerNote);
    }
    if (smartParsedPaste.districtId && smartParsedPaste.upazilaId) {
      const dId = smartParsedPaste.districtId;
      const uId = smartParsedPaste.upazilaId;
      const dirDefaults = resolveDirectoryDefaultsForGeo({
        districtId: dId,
        upazilaId: uId,
        existingPostCode: smartParsedPaste.postCode,
        existingArea: smartParsedPaste.area,
        existingPostOffice: smartParsedPaste.postOffice,
      });
      const derivedCourier = deriveCourierFieldsFromAddress({
        districtId: dId,
        upazilaId: uId,
        area: smartParsedPaste.area || dirDefaults.area,
        streetAddress: nextStreet,
        postCode: smartParsedPaste.postCode || dirDefaults.postCode,
      });
      setSmartDivisionId(
        smartParsedPaste.divisionId ??
          getDivisionForDistrict(dId)?.id ??
          dirDefaults.divisionId,
      );
      setSmartDistrictId(dId);
      setSmartUpazilaId(uId);
      setSmartLocalityArea(smartParsedPaste.area || dirDefaults.area);
      setSmartPostOffice(smartParsedPaste.postOffice || dirDefaults.postOffice);
      setSmartPostCode(smartParsedPaste.postCode || derivedCourier.postCode);
      setSmartRecipientCity(derivedCourier.recipientCity);
      setSmartRecipientZone(derivedCourier.recipientZone);
      setSmartRecipientArea(derivedCourier.recipientArea);
    }
    setSmartPasteText('');
    setSmartPasteOpen(false);
  };

  const smartDeliverySubsidyPoisha = Math.max(
    0,
    smartDeliveryCalc.actualCourierCostPoisha -
      smartDeliveryCalc.finalChargePoisha
  );
  const smartTotalPayablePoisha = Math.max(
    0,
    smartLineSubtotalPoisha -
      smartCombinedDiscountPoisha +
      smartDeliveryCalc.finalChargePoisha,
  );
  const smartParsedAdvancePreview =
    smartPaymentMethod === 'bkash_manual' && smartAdvanceTaka.trim()
      ? tryParseNonNegativeTakaToPoisha(smartAdvanceTaka)
      : 0;
  const smartPreviewAdvancePoisha =
    smartPaymentMethod === 'bkash_manual'
      ? Math.min(
          smartTotalPayablePoisha,
          (smartParsedAdvancePreview ?? 0) > 0
            ? (smartParsedAdvancePreview ?? 0)
            : smartDeliveryCalc.finalChargePoisha,
        )
      : 0;
  const smartEstimatedCodPoisha = Math.max(
    0,
    smartTotalPayablePoisha - smartPreviewAdvancePoisha,
  );
  const smartCodFeePoisha = applyBasisPointsHalfUp(smartEstimatedCodPoisha, 100);
  const smartEstimatedProfitPoisha = calculateAutoNetProfit({
    grossDeliveredSalesPoisha: smartLineSubtotalPoisha,
    supplierPayablePoisha: smartSupplierPayablePoisha,
    promoDiscountPoisha: smartCombinedDiscountPoisha,
    adSpendPoisha: 0,
    packagingCostPoisha: snapshot?.siteSettings?.defaultPackagingCostPoisha ?? 0,
    unrecoveredCourierChargePoisha: smartDeliverySubsidyPoisha,
    returnLossPoisha: 0,
    damageLossPoisha: 0,
    otherExpensePoisha: smartCodFeePoisha,
  }).netProfitPoisha;

  const resetSmartOrderDraft = () => {
    smartDraftKeyRef.current = createSmartDraftKey();
    setSmartPhone('');
    setSmartName('');
    setSmartSource('facebook');
    setSmartStreet('');
    setSmartLandmark('');
    setSmartStaffNote('');
    setSmartCustomerNote('');
    setSmartSpecialInstruction('');
    setSmartPathaoItemType('parcel');
    setSmartPromoCode('');
    setSmartCustomDiscountTaka('');
    setSmartDupOverride('');
    setSmartTrxId('');
    setSmartSenderPhone('');
    setSmartAdvanceTaka('');
    setSmartBdPostServiceType('VPP_PARCEL');
    setSmartItems([]);
    setSmartDeliveryMethod('courier');
    setSmartPaymentMethod('cod');
    setSmartCustomerHistory(null);
    setSmartDraftRestored(false);
    setSmartDivisionId(initialSmartDirDefaults.divisionId);
    setSmartDistrictId(initialSmartDistrictId);
    setSmartUpazilaId(initialSmartUpazilaId);
    setSmartLocalityArea(initialSmartDirDefaults.area);
    setSmartPostOffice(initialSmartDirDefaults.postOffice);
    setSmartPostCode(initialSmartDirDefaults.postCode || initialSmartGeo.postCode);
    setSmartRecipientCity(initialSmartGeo.recipientCity);
    setSmartRecipientZone(initialSmartGeo.recipientZone);
    setSmartRecipientArea(initialSmartGeo.recipientArea);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(SMART_ORDER_DRAFT_STORAGE_KEY);
      } catch {
        // Ignore storage error
      }
    }
  };

  const duplicateOrderToSmartEntry = (ord: EnrichedOrderRow) => {
    smartDraftKeyRef.current = createSmartDraftKey();
    setSmartName(ord.customerName ?? '');
    void handlePhoneLookupInSmartEntry(ord.customerPhone ?? '');
    const validSources: OrderSource[] = [
      'facebook',
      'whatsapp',
      'instagram',
      'phone_call',
      'other',
    ];
    const nextSource: OrderSource =
      ord.source && validSources.includes(ord.source) ? ord.source : 'facebook';
    setSmartSource(nextSource);

    const dId = ord.districtId || initialSmartDistrictId;
    const uId = ord.upazilaId || initialSmartUpazilaId;
    const extractedArea = extractLocalityArea(ord.recipientArea, ord.streetAddress ?? '');
    const dirDefaults = resolveDirectoryDefaultsForGeo({
      districtId: dId,
      upazilaId: uId,
      existingPostCode: ord.postCode ?? undefined,
      existingArea: extractedArea,
      existingPostOffice: ord.postOffice ?? undefined,
    });
    const derivedCourier = deriveCourierFieldsFromAddress({
      districtId: dId,
      upazilaId: uId,
      area: extractedArea || dirDefaults.area,
      streetAddress: ord.streetAddress ?? '',
      postCode: ord.postCode ?? dirDefaults.postCode,
    });
    setSmartDivisionId(
      ord.divisionId ?? getDivisionForDistrict(dId)?.id ?? dirDefaults.divisionId,
    );
    setSmartDistrictId(dId);
    setSmartUpazilaId(uId);
    setSmartLocalityArea(extractedArea || dirDefaults.area);
    setSmartPostOffice(ord.postOffice || dirDefaults.postOffice);
    setSmartPostCode(ord.postCode || derivedCourier.postCode);
    setSmartRecipientCity(ord.recipientCity || derivedCourier.recipientCity);
    setSmartRecipientZone(ord.recipientZone || derivedCourier.recipientZone);
    setSmartRecipientArea(ord.recipientArea || derivedCourier.recipientArea);
    setSmartStreet(ord.streetAddress ?? '');
    setSmartLandmark(ord.landmark ?? '');
    setSmartDeliveryMethod(
      ord.deliveryMethod === 'post_office' ? 'post_office' : 'courier',
    );
    setSmartBdPostServiceType(
      ord.bdPostServiceType === 'REGISTERED_PARCEL' ||
        ord.bdPostServiceType === 'GEP' ||
        ord.bdPostServiceType === 'EMS_DAK'
        ? ord.bdPostServiceType
        : 'VPP_PARCEL',
    );
    setSmartPaymentMethod('cod');
    setSmartTrxId('');
    setSmartSenderPhone('');
    setSmartAdvanceTaka('');
    setLastCreatedSmartOrder(null);
    setSmartPromoCode('');
    setSmartCustomDiscountTaka('');
    setSmartCustomerNote(ord.customerNote ?? '');
    setSmartSpecialInstruction(ord.specialInstruction ?? '');
    setSmartPathaoItemType(
      ord.pathaoItemType === 'document' || ord.pathaoItemType === 'fragile'
        ? ord.pathaoItemType
        : 'parcel',
    );
    setSmartStaffNote(ord.internalStaffNote ?? '');
    setSmartDupOverride('');

    let nextCart: SmartOrderCartItem[] = [];
    let skippedCount = 0;
    for (const line of ord.items ?? []) {
      const pair = allVariantsFlat.find((x) => x.variant.variantId === line.variantId);
      if (pair && pair.product.productId && pair.variant.stockAvailable > 0) {
        nextCart = addSmartOrderCartItem(
          nextCart,
          {
            productId: pair.product.productId,
            variantId: pair.variant.variantId,
            quantity: line.quantity,
          },
          pair.variant.stockAvailable,
        );
      } else {
        skippedCount += 1;
      }
    }
    setSmartItems(nextCart);
    setSmartEntryView('entry');
    setActionFeedback({
      type: skippedCount > 0 ? 'warning' : 'success',
      text:
        locale === 'bn'
          ? skippedCount > 0
            ? `${ord.orderNo} থেকে তথ্য ফর্মে কপি হয়েছে (${skippedCount}টি স্টক-আউট পণ্য বাদ পড়েছে)। প্রয়োজনমতো পরিবর্তন করে সাবমিট করুন।`
            : `${ord.orderNo} থেকে তথ্য ও পণ্য ফর্মে কপি হয়েছে। প্রয়োজনমতো পরিবর্তন করে নতুন অর্ডার সাবমিট করুন।`
          : skippedCount > 0
            ? `Copied ${ord.orderNo} into the form (${skippedCount} out-of-stock item(s) skipped). Review and submit.`
            : `Copied ${ord.orderNo} into the Smart Order form. Review and submit.`,
    });
  };

  // Catalog intake for the sidebar badge: "how many products were added this month".
  // Computed inline (no hook) so it stays above any early return in this component.
  const catalogIntake = summarizeProductIntake(
    (snapshot?.products ?? []).map((product) => ({
      productId: product.productId ?? '',
      createdAt: product.createdAt ?? null,
      status: product.status,
      vendorId: product.vendorId,
      vendorBusinessName: product.vendorBusinessName,
      nameBn: product.nameBn,
    })),
    { dayWindow: 7, monthWindow: 2, recentLimit: 0 }
  );

  // Stock receiving pickers: server list first, Product 360 as a fallback so the
  // dropdown is never empty (this was why new products looked "missing").
  const stockIntakeOptions = resolveStockIntakeOptions(
    snapshot?.stockIntakeVariants,
    snapshot?.product360
  );

  const NAV_SECTIONS: Array<{
    groupLabelBn: string;
    groupLabelEn: string;
    items: Array<{
      key: AdminTabKey;
      /** Short label for the sidebar; must stay readable when truncated. */
      labelBn: string;
      labelEn: string;
      /** Optional descriptive title used in the page header only. */
      fullLabelBn?: string;
      fullLabelEn?: string;
      icon: React.ReactNode;
      badge?: number | string;
      badgeStatus?: 'neutral' | 'success' | 'warning' | 'danger' | 'info';
      hidden?: boolean;
    }>;
  }> = [
    {
      groupLabelBn: '০১. ওভারভিউ',
      groupLabelEn: '01. Overview',
      items: [
        {
          key: 'dashboard',
          labelBn: 'ড্যাশবোর্ড',
          labelEn: 'Dashboard',
          icon: <LayoutDashboard className="w-4 h-4 shrink-0" aria-hidden="true" />,
        },
      ],
    },
    {
      groupLabelBn: '০২. অর্ডার',
      groupLabelEn: '02. Orders',
      items: [
        {
          key: 'orders_grid',
          labelBn: 'অর্ডার গ্রিড',
          labelEn: 'Orders Grid',
          fullLabelBn: 'অর্ডার গ্রিড ও ভেরিফিকেশন',
          fullLabelEn: 'Orders Grid & Verification',
          icon: <ClipboardList className="w-4 h-4 shrink-0" aria-hidden="true" />,
          badge: orders.length,
          badgeStatus: 'neutral',
        },
        {
          key: 'smart_order_entry',
          labelBn: 'নতুন অর্ডার',
          labelEn: 'New Order',
          fullLabelBn: 'নতুন স্মার্ট অর্ডার এন্ট্রি',
          fullLabelEn: 'Smart Order Entry',
          icon: <PlusCircle className="w-4 h-4 shrink-0" aria-hidden="true" />,
          hidden: isVendor,
        },
      ],
    },
    {
      groupLabelBn: '০৩. ক্যাটালগ',
      groupLabelEn: '03. Catalog',
      items: [
        {
          key: 'product_studio',
          labelBn: 'প্রোডাক্ট স্টুডিও',
          labelEn: 'Product Studio',
          fullLabelBn: 'প্রোডাক্ট ও ক্যাটাগরি স্টুডিও',
          fullLabelEn: 'Product & Category Studio',
          icon: <Package className="w-4 h-4 shrink-0" aria-hidden="true" />,
          badge: snapshot.products
            ? catalogIntake.thisMonth > 0
              ? `+${catalogIntake.thisMonth} · ${snapshot.products.length}`
              : `${snapshot.products.length}`
            : undefined,
        },
      ],
    },
    {
      groupLabelBn: '০৪. ভেন্ডরস',
      groupLabelEn: '04. Vendors',
      items: [
        {
          key: 'vendors',
          labelBn: 'ভেন্ডরস',
          labelEn: 'Vendors',
          fullLabelBn: 'ভেন্ডর ব্যবস্থাপনা',
          fullLabelEn: 'Vendor Management',
          icon: <Store className="w-4 h-4 shrink-0" aria-hidden="true" />,
          hidden: isVendor || (!isSuperAdmin && !snapshot.vendorEscrow),
          badge: (() => {
            const pendingOnboarding = (snapshot.vendorEscrow?.vendors ?? []).filter(
              (v) => v.profile.status === 'pending_onboarding'
            ).length;
            const pendingLots = (snapshot.phase7Overview?.consignmentLots ?? []).filter(
              (l) => l.status === 'pending_qc'
            ).length;
            const pendingProposals = (snapshot.phase7Overview?.priceProposals ?? []).filter(
              (p) => p.status === 'pending_review'
            ).length;
            const pendingReqs = (snapshot.pendingVendorRequests ?? []).length;
            const pendingKyc = (snapshot.pendingVendorKycDocs ?? []).length;
            const pendingPayouts = (snapshot.vendorEscrow?.payoutRequests ?? []).filter(
              (p) => p.status === 'requested' || p.status === 'approved'
            ).length;
            const pendingReversals = (snapshot.phase7Overview?.ledgerReversals ?? []).filter(
              (r) => r.status === 'pending_checker_approval'
            ).length;
            const totalPending =
              pendingOnboarding +
              pendingLots +
              pendingProposals +
              pendingReqs +
              pendingKyc +
              pendingPayouts +
              pendingReversals;
            return totalPending > 0 ? totalPending : snapshot.vendors?.length || undefined;
          })(),
          badgeStatus: (() => {
            const pendingCount =
              (snapshot.vendorEscrow?.vendors ?? []).filter(
                (v) => v.profile.status === 'pending_onboarding'
              ).length +
              (snapshot.phase7Overview?.consignmentLots ?? []).filter(
                (l) => l.status === 'pending_qc'
              ).length +
              (snapshot.phase7Overview?.priceProposals ?? []).filter(
                (p) => p.status === 'pending_review'
              ).length +
              (snapshot.pendingVendorRequests ?? []).length +
              (snapshot.pendingVendorKycDocs ?? []).length +
              (snapshot.vendorEscrow?.payoutRequests ?? []).filter(
                (p) => p.status === 'requested' || p.status === 'approved'
              ).length +
              (snapshot.phase7Overview?.ledgerReversals ?? []).filter(
                (r) => r.status === 'pending_checker_approval'
              ).length;
            return pendingCount > 0 ? 'warning' : 'neutral';
          })(),
        },
      ],
    },
    {
      groupLabelBn: '০৬. কুরিয়ার',
      groupLabelEn: '06. Courier',
      items: [
        {
          key: 'courier_360',
          labelBn: 'কুরিয়ার ও রেট',
          labelEn: 'Courier & Rates',
          fullLabelBn: 'কুরিয়ার ৩৬০, ম্যানিফেস্ট ও রেট',
          fullLabelEn: 'Courier 360, Manifest & Rates',
          icon: <Truck className="w-4 h-4 shrink-0" aria-hidden="true" />,
          hidden: isVendor,
        },
      ],
    },
    {
      groupLabelBn: '০৭. ফাইন্যান্স',
      groupLabelEn: '07. Finance',
      items: [
        {
          key: 'finance_product360',
          hidden: !canOpenFinance,
          labelBn: 'ফাইন্যান্স ও মানি-ম্যাপ',
          labelEn: 'Finance & Money Map',
          fullLabelBn: 'ফাইন্যান্স, মানি-ম্যাপ, ভ্যাট ও প্রোমো',
          fullLabelEn: 'Finance, Money Map, VAT & Promo',
          icon: <TrendingUp className="w-4 h-4 shrink-0" aria-hidden="true" />,
        },
      ],
    },
    {
      groupLabelBn: '০৮. সিআরএম ও মেসেজিং',
      groupLabelEn: '08. CRM & Messaging',
      items: [
        {
          key: 'crm_contacts',
          labelBn: 'সিআরএম ও কন্টাক্টস',
          labelEn: 'CRM & Contacts',
          fullLabelBn: 'সিআরএম, কন্টাক্ট ডিরেক্টরি, কার্ট রিকভারি ও ব্ল্যাকলিস্ট',
          fullLabelEn: 'CRM, Contacts Directory, Cart Recovery & Blacklist',
          icon: <Users className="w-4 h-4 shrink-0" aria-hidden="true" />,
          hidden: isVendor,
          badge: snapshot.phase6Overview
            ? snapshot.phase6Overview.abandonedCarts.filter((c) => !c.isRecovered).length || undefined
            : undefined,
          badgeStatus: 'warning',
        },
        {
          key: 'messaging_hub',
          labelBn: 'মেসেজিং',
          labelEn: 'Messaging',
          fullLabelBn: 'কাস্টমার ইনবক্স, ভেন্ডর ইনবক্স ও টেমপ্লেট',
          fullLabelEn: 'Customer Inbox, Vendor Inbox & Templates',
          icon: <MessageSquare className="w-4 h-4 shrink-0" aria-hidden="true" />,
          hidden: isVendor,
          badge: (() => {
            const unreadInq = (snapshot.inquiries ?? []).filter((i) => i.status === 'unread').length;
            const openVendor = (snapshot.vendorSupportTickets ?? []).filter((st) => st.status === 'open').length;
            const total = unreadInq + (isSuperAdmin ? openVendor : 0);
            return total > 0 ? total : undefined;
          })(),
          badgeStatus: 'warning',
        },
        {
          key: 'sync_health',
          labelBn: 'সিঙ্ক ও হেলথ',
          labelEn: 'Sync & Health',
          fullLabelBn: 'লাইভ হেলথ ও Google Sheets সিঙ্ক',
          fullLabelEn: 'Live Health & Google Sheets Sync',
          icon: <Activity className="w-4 h-4 shrink-0" aria-hidden="true" />,
          hidden: !isSuperAdmin,
        },
        {
          key: 'visitor_analytics',
          labelBn: 'ভিজিটর অ্যানালিটিক্স',
          labelEn: 'Visitor Analytics',
          fullLabelBn: 'ভিজিটর ও পণ্য অ্যানালিটিক্স',
          fullLabelEn: 'Visitor & Product Analytics',
          icon: <BarChart3 className="w-4 h-4 shrink-0" aria-hidden="true" />,
          hidden: !isSuperAdmin,
        },
      ],
    },
    {
      groupLabelBn: '১০. প্রিন্ট ও ইনভয়েস',
      groupLabelEn: '10. Print & Invoice',
      items: [
        {
          key: 'print_engine',
          labelBn: 'প্রিন্ট ও ইনভয়েস',
          labelEn: 'Print & Invoice',
          fullLabelBn: 'প্রিন্ট ইঞ্জিন ও ইনভয়েস স্টুডিও',
          fullLabelEn: 'Print Engine & Invoice Studio',
          icon: <Printer className="w-4 h-4 shrink-0" aria-hidden="true" />,
        },
      ],
    },
    {
      groupLabelBn: '১১. অডিট ও সিকিউরিটি',
      groupLabelEn: '11. Audit & Security',
      items: [
        {
          key: 'phase5_readiness',
          labelBn: 'অডিট রিপোর্ট',
          labelEn: 'Audit Reports',
          fullLabelBn: 'প্রি-লঞ্চ অডিট ও সিকিউরিটি রিপোর্টস',
          fullLabelEn: 'Pre-Launch Audit & Security Reports',
          icon: <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />,
          hidden: !isSuperAdmin,
          badge: snapshot.phase5Audit
            ? `${snapshot.phase5Audit.passedChecks}/${snapshot.phase5Audit.totalChecks}`
            : undefined,
        },
      ],
    },
    {
      groupLabelBn: '১২. টিম ও অ্যাক্সেস',
      groupLabelEn: '12. Team & Access',
      items: [
        {
          key: 'users_and_rbac',
          labelBn: 'ইউজার ও রোল',
          labelEn: 'Users & Roles',
          fullLabelBn: 'ইউজার ও RBAC সিকিউরিটি ম্যাট্রিক্স',
          fullLabelEn: 'Users & RBAC Security Matrix',
          icon: <Users className="w-4 h-4 shrink-0" aria-hidden="true" />,
        },
      ],
    },
    {
      groupLabelBn: '১৩. সিস্টেম',
      groupLabelEn: '13. System',
      items: [
        {
          key: 'control_center',
          labelBn: 'কন্ট্রোল সেন্টার ও স্টোর ডিজাইন',
          labelEn: 'Control Center & Store Design',
          fullLabelBn: 'স্টোর ডিজাইন, কনটেন্ট ও কন্ট্রোল সেন্টার',
          fullLabelEn: 'Store Design, Content & Control Center',
          icon: <Sliders className="w-4 h-4 shrink-0" aria-hidden="true" />,
          hidden: !isSuperAdmin,
        },
      ],
    },
  ];

  const currentTabTitle =
    NAV_SECTIONS.flatMap((s) => s.items).find((i) => i.key === activeTab);
  const currentGroup = NAV_SECTIONS.find((section) =>
    section.items.some((item) => item.key === activeTab)
  );

  const stickyOffsetStyle = {
    '--preview-banner-h': `${previewBannerHeight}px`,
  } as React.CSSProperties;

  return (
    <div
      style={stickyOffsetStyle}
      className="admin-theme min-h-[calc(100dvh-var(--preview-banner-h,0px))] flex bg-bg text-ink pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-0"
    >
      {/* Mobile Drawer Overlay */}
      {isMobileSidebarOpen && (
        <div
          role="button"
          tabIndex={0}
          aria-label={uiText("Close Mobile Sidebar", locale)}
          onClick={() => setIsMobileSidebarOpen(false)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') setIsMobileSidebarOpen(false);
          }}
          className="fixed inset-0 z-50 bg-ink/40 lg:hidden"
        />
      )}

      {/* Admin ERP Side Navigation Panel — colorful executive rail */}
      <aside
        aria-label={locale === 'bn' ? 'অ্যাডমিন নেভিগেশন' : 'Admin navigation'}
        className={`fixed lg:sticky top-0 lg:top-[var(--preview-banner-h,0px)] left-0 z-50 flex h-[100dvh] shrink-0 flex-col border-r border-border bg-surface shadow-[var(--shadow-md)] transition-[width,transform] duration-200 ease-out motion-reduce:transition-none lg:h-[calc(100dvh-var(--preview-banner-h,0px))] w-[min(17.5rem,86vw)] ${
          isMobileSidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        } ${activeTab === 'vendors' && !isMobileSidebarOpen ? 'max-lg:invisible' : ''
        } ${isSidebarCollapsed ? 'lg:w-[4.75rem]' : 'lg:w-[17.5rem]'}`}
      >
        {/* Brand zone — vivid emerald brand crest + user badge */}
        <div className="shrink-0 border-b border-border bg-bg">
          <div className="flex min-h-[3.75rem] items-center justify-between gap-2.5 px-3.5 py-2.5">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-ink text-sm font-bold text-bg shadow-[var(--shadow-xs)]">
                <LocalizedText source={"প"} area="admin" />{" "}
              </div>
              {!isSidebarCollapsed && (
                <div className="min-w-0">
                  <p className="truncate font-display text-[1.18rem] font-bold leading-tight tracking-tight text-ink">
                    {brandName}
                  </p>
                  <p className="truncate font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                    <LocalizedText source={"Panchabindu ERP"} area="admin" />{" "}
                  </p>
                </div>
              )}
            </div>

            {/* Collapse / Close Buttons */}
            <div className="flex items-center">
              <button
                type="button"
                onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
                className="hidden lg:flex min-w-11 min-h-11 items-center justify-center rounded-lg border border-transparent text-muted transition-colors hover:border-emerald-500/30 hover:bg-emerald-500/10 hover:text-emerald-800 dark:hover:text-emerald-200 cursor-pointer"
                title={isSidebarCollapsed ? 'সাইডবার প্রসারিত করুন' : 'সাইডবার সংকুচিত করুন'}
                aria-label={isSidebarCollapsed ? (locale === 'bn' ? 'সাইডবার প্রসারিত করুন' : 'Expand sidebar') : (locale === 'bn' ? 'সাইডবার সংকুচিত করুন' : 'Collapse sidebar')}
              >
                {isSidebarCollapsed ? (
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setIsMobileSidebarOpen(false)}
                className="lg:hidden w-11 h-11 flex items-center justify-center rounded-lg border border-transparent text-muted cursor-pointer hover:border-emerald-500/30 hover:bg-emerald-500/10 hover:text-ink"
                aria-label={locale === 'bn' ? 'মেনু বন্ধ করুন' : 'Close menu'}
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Account chip — clickable profile & 2FA drawer trigger for all roles */}
          <div className={isSidebarCollapsed ? 'px-2 pb-3 lg:px-2' : 'px-3.5 pb-3.5'}>
            <button
              type="button"
              onClick={() => {
                setIsMobileSidebarOpen(false);
                setProfileSheetOpen(true);
              }}
              title={locale === 'bn' ? 'প্রোফাইল, পাসওয়ার্ড ও 2FA সেটিংস' : 'Profile, Password & 2FA Settings'}
              // Deliberately no aria-label: it replaced the visible name/handle as the
              // accessible name (WCAG 2.5.3 label-in-name). The sr-only suffix below
              // adds the action while the visible text stays part of the name.
              className={`w-full text-left flex items-center gap-2.5 rounded-xl border border-emerald-500/25 bg-surface/90 px-3 py-2.5 shadow-xs transition-colors hover:border-emerald-500/60 hover:bg-surface cursor-pointer ${
                isSidebarCollapsed ? 'justify-center px-1.5' : ''
              }`}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-600 to-cyan-600 font-mono text-[11px] font-bold text-white shadow-xs">
                {(currentUser.displayNameEn || currentUser.username).slice(0, 2).toUpperCase()}
              </span>
              {!isSidebarCollapsed && (
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold leading-tight text-ink">
                    {localizedField(currentUser, 'displayNameBn', locale) || `@${currentUser.username}`}
                  </p>
                  <div className="mt-1 flex items-center gap-1.5 min-w-0">
                    <span className="truncate font-mono text-[10px] text-muted">
                      @{currentUser.username}
                    </span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider ${
                        (currentUser.require2fa && currentUser.totpEnrolled) || authTwoFactorActive
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {(currentUser.require2fa && currentUser.totpEnrolled) || authTwoFactorActive ? '2FA ON' : '2FA OFF'}
                    </span>
                  </div>
                </div>
              )}
              <span className="sr-only">
                {locale === 'bn'
                  ? ' — প্রোফাইল, পাসওয়ার্ড ও 2FA সেটিংস খুলুন'
                  : ' — open profile, password & 2FA settings'}
              </span>
            </button>
          </div>
        </div>

        {/* Grouped navigation; each group carries its own harmonious color system. */}
        <nav
          aria-label={uiText("Admin ERP Sidebar", locale)}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-2.5 py-2.5 space-y-2 text-xs font-medium"
        >
          {ADMIN_NAV_GROUPS.map((group, groupIndex) => {
            const allItems = NAV_SECTIONS.flatMap((section) => section.items);
            const visibleItems = group.keys
              .map((key) => allItems.find((item) => item.key === key))
              .filter((item): item is (typeof allItems)[number] => Boolean(item && !item.hidden));
            if (visibleItems.length === 0) return null;
            const isOpen = openNavGroups.includes(group.id);
            const hasActive = visibleItems.some((item) => item.key === activeTab);
            const groupName = locale === 'bn' ? group.bn : group.en;
            const theme = NAV_GROUP_THEMES[group.id] ?? NAV_GROUP_THEMES.overview;
            return (
              <div
                key={group.id}
                data-nav-group={group.id}
                className={
                  isSidebarCollapsed && groupIndex > 0
                    ? 'mt-1.5 border-t border-border/60 pt-1.5'
                    : 'rounded-xl'
                }
              >
                {!isSidebarCollapsed && (
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={`admin-nav-${group.id}`}
                    onClick={() =>
                      setOpenNavGroups((open) =>
                        isOpen ? open.filter((id) => id !== group.id) : [...open, group.id]
                      )
                    }
                    className={`flex w-full min-h-11 items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink cursor-pointer ${
                      hasActive ? `${theme.headerTint} font-bold` : `text-muted ${theme.headerTint}`
                    }`}
                  >
                    <span
                      className={`inline-flex h-5 min-w-5 items-center justify-center rounded-md border px-1 font-mono text-[10px] font-bold tabular-nums ${theme.chipNum}`}
                    >
                      {String(groupIndex + 1).padStart(2, '0')}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[11px] font-bold tracking-wide">
                      {groupName}
                    </span>
                    {hasActive && (
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${theme.dot}`}
                        aria-hidden="true"
                      />
                    )}
                    <ChevronDown
                      className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 motion-reduce:transition-none ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                )}
                <div
                  id={`admin-nav-${group.id}`}
                  hidden={!isSidebarCollapsed && !isOpen}
                  className={isSidebarCollapsed ? 'space-y-1' : 'mt-1 space-y-1 pl-1'}
                >
                  {visibleItems.map((item) => {
                    const isActive = activeTab === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => {
                          setDashboardEntry(null);
                          setActiveTab(item.key);
                          setIsMobileSidebarOpen(false);
                        }}
                        title={locale === 'bn' ? item.labelBn : item.labelEn}
                        aria-current={isActive ? 'page' : undefined}
                        className={`group relative w-full min-h-11 flex items-center gap-2.5 rounded-xl border px-2.5 py-1.5 text-left transition-all duration-150 motion-reduce:transition-none cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink ${
                          isActive
                            ? `${theme.activeCard} font-bold`
                            : `border-transparent text-ink/90 ${theme.hoverItem} hover:text-ink`
                        } ${isSidebarCollapsed ? 'justify-center px-0' : 'justify-between'}`}
                      >
                        {isActive && !isSidebarCollapsed && (
                          <span
                            aria-hidden="true"
                            className={`absolute left-0 top-2 bottom-2 w-1 rounded-r-full ${theme.activeBar}`}
                          />
                        )}
                        <span className="flex min-w-0 items-center gap-2.5">
                          <span
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-all ${
                              isActive ? theme.activeIcon : theme.restIcon
                            }`}
                          >
                            {item.icon}
                          </span>
                          {!isSidebarCollapsed && (
                            <span className="min-w-0 break-words leading-snug">
                              {locale === 'bn' ? item.labelBn : item.labelEn}
                            </span>
                          )}
                        </span>
                        {!isSidebarCollapsed && item.badge !== undefined && (
                          <span
                            className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                              isActive
                                ? theme.activeBadge
                                : item.badgeStatus === 'warning'
                                  ? 'border border-amber-500/35 bg-amber-500/15 text-amber-800 dark:text-amber-200'
                                  : 'border border-border bg-bg text-muted'
                            }`}
                          >
                            {item.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        {/* Footer — storefront + locale share one polished action bar */}
        <div className="shrink-0 border-t border-border/80 bg-gradient-to-t from-emerald-500/[0.06] to-transparent px-3 py-2.5">
          {!isSidebarCollapsed ? (
            <div className="flex items-center gap-2">
              <Link
                href="/"
                className="inline-flex flex-1 min-h-11 items-center gap-2 rounded-xl border border-emerald-500/25 bg-surface px-3 py-2 text-xs font-semibold text-ink shadow-xs transition-colors hover:border-emerald-500/60 hover:bg-emerald-500/10"
              >
                <Store className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                <span className="truncate">{locale === 'bn' ? 'স্টোরফ্রন্ট দেখুন' : 'View Store'}</span>
                <ArrowUpRight className="ml-auto w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              </Link>
              <button
                type="button"
                onClick={toggleLocale}
                title={locale === 'bn' ? 'Switch to English' : 'বাংলায় পরিবর্তন করুন'}
                className="min-w-11 min-h-11 shrink-0 inline-flex items-center justify-center rounded-xl border border-indigo-500/25 bg-surface px-2.5 font-mono text-[11px] font-bold text-indigo-700 dark:text-indigo-300 shadow-xs transition-colors hover:border-indigo-500/60 hover:bg-indigo-500/10 cursor-pointer"
              >
                <span aria-hidden="true">{locale === 'bn' ? 'EN' : 'বাং'}</span>
                <span className="sr-only">{locale === 'bn' ? 'Switch to English (EN)' : 'বাংলায় পরিবর্তন করুন (বাং)'}</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-1.5">
              <Link
                href="/"
                title={uiText("স্টোরফ্রন্ট", locale)}
                aria-label={locale === 'bn' ? 'স্টোরফ্রন্ট' : 'Store'}
                className="w-11 h-11 flex items-center justify-center rounded-xl border border-emerald-500/25 bg-surface text-emerald-700 dark:text-emerald-300 hover:border-emerald-500/60 hover:bg-emerald-500/10"
              >
                <Store className="w-4 h-4" aria-hidden="true" />
              </Link>
              <button
                type="button"
                onClick={toggleLocale}
                title={locale === 'bn' ? 'Switch to English' : 'বাংলায় পরিবর্তন করুন'}
                className="w-11 h-11 flex items-center justify-center rounded-xl border border-indigo-500/25 bg-surface text-xs font-mono font-bold text-indigo-700 dark:text-indigo-300 hover:border-indigo-500/60 hover:bg-indigo-500/10 cursor-pointer"
              >
                <span aria-hidden="true">{locale === 'bn' ? 'EN' : 'বাং'}</span>
                <span className="sr-only">
                  {locale === 'bn' ? 'Switch to English (EN)' : 'বাংলায় পরিবর্তন করুন (বাং)'}
                </span>
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Workspace Layout */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Sticky Top Bar for Workspace Status, Title & Quick Actions */}
        <header className={`${activeTab === 'vendors' ? 'sm:sticky max-sm:[&_button]:min-h-[44px] max-sm:[&_button]:min-w-[44px] max-sm:[&_button]:h-auto max-sm:[&_button]:w-auto max-sm:[&_button]:px-1 max-sm:[&_svg]:size-[18px]' : 'sticky'} top-[var(--preview-banner-h,0px)] z-40 flex min-h-[3.75rem] min-w-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-bg/95 px-3 py-1.5 shadow-[var(--shadow-xs)] backdrop-blur-xs sm:flex-nowrap sm:gap-2.5 sm:px-4 xl:gap-4 xl:px-6`}>
          <div className="flex flex-1 min-w-0 items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={() => {
                setIsSidebarCollapsed(false);
                setIsMobileSidebarOpen(true);
              }}
              className="lg:hidden w-11 h-11 shrink-0 flex items-center justify-center rounded-[var(--radius-sm)] border border-border bg-surface text-ink cursor-pointer"
              aria-label={uiText("Open Sidebar Menu", locale)}
              aria-expanded={isMobileSidebarOpen}
            >
              <Menu className="w-4 h-4" aria-hidden="true" />
            </button>
            <div className="flex min-w-0 flex-col gap-0.5 py-0.5">
              {currentGroup && (
                <p className="admin-eyebrow truncate">
                  {locale === 'bn' ? currentGroup.groupLabelBn : currentGroup.groupLabelEn}
                </p>
              )}
              <div className="flex items-center gap-2 min-w-0">
                <h1 className={`${activeTab === 'vendors' ? '[overflow-wrap:anywhere]' : 'truncate'} text-[1.0625rem] leading-tight text-ink sm:text-xl`}>
                  {locale === 'bn'
                    ? currentTabTitle?.fullLabelBn ?? currentTabTitle?.labelBn
                    : currentTabTitle?.fullLabelEn ?? currentTabTitle?.labelEn}
                </h1>
                <button
                  type="button"
                  onClick={() => setHelpModalTab(activeTab)}
                  className="min-w-11 min-h-11 -m-1.5 flex items-center justify-center shrink-0 cursor-pointer group"
                  title={locale === 'bn' ? 'মডিউল কার্যপ্রণালী গাইড (!)' : 'Module Help Guide (!)'}
                  aria-label={uiText("Module Help Guide", locale)}
                >
                  <span className="w-6 h-6 rounded-full border border-amber-500/50 bg-amber-500/10 text-amber-600 dark:text-amber-400 font-mono font-bold text-xs flex items-center justify-center group-hover:bg-amber-500 group-hover:text-white transition-colors">
                    !
                  </span>
                </button>
                <span className="hidden xl:inline-flex items-center rounded-full border border-border/70 bg-surface px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.1em] text-muted shrink-0">
                  {roleDisplayName(currentUser.roleSlug, locale, snapshot.activeRole)}
                </span>
              </div>
            </div>
          </div>

          <div className={`flex items-center gap-1 sm:gap-2 shrink-0 ml-auto ${activeTab === 'vendors' ? 'max-w-full flex-wrap' : ''}`}>
            {/* Bilingual Toggle Button (EN / বাং) */}
            <button
              type="button"
              onClick={toggleLocale}
              className="flex items-center text-xs font-semibold border border-border rounded-full px-1.5 py-1 bg-surface min-h-11 transition-colors cursor-pointer"
              title={locale === 'bn' ? 'Switch to English' : 'বাংলায় পরিবর্তন করুন'}
            >
              <span className="sr-only">
                {locale === 'bn' ? 'Switch admin language to English:' : 'অ্যাডমিন ভাষা বাংলায় পরিবর্তন করুন:'}{' '}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] transition-colors ${
                  locale === 'en'
                    ? 'bg-ink text-bg font-bold'
                    : 'text-muted hover:text-ink'
                }`}
              >
                <LocalizedText source={"EN"} area="admin" />{" "}</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] transition-colors ${
                  locale === 'bn'
                    ? 'bg-ink text-bg font-bold'
                    : 'text-muted hover:text-ink'
                }`}
              >
                <LocalizedText source={"বাং"} area="admin" />{" "}</span>
            </button>

            <AdminNotificationCenter
              locale={locale}
              notifications={allNotifications}
              ownerInboxEnabled={isSuperAdmin}
              onOpenNotification={handleOpenNotification}
              onRefresh={() => void fetchWorkspace()}
            />
            <Button
              variant="outline"
              size="sm"
              className="min-w-11 min-h-11 sm:min-w-0"
              onClick={() => setProfileSheetOpen(true)}
              aria-label={locale === 'bn' ? 'প্রোফাইল ও 2FA' : 'Profile & 2FA'}
              leftIcon={
                <ShieldCheck
                  className={`w-3.5 h-3.5 ${(currentUser.require2fa && currentUser.totpEnrolled) || authTwoFactorActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}
                  aria-hidden="true"
                />
              }
            >
              <span className="hidden sm:inline">{locale === 'bn' ? 'প্রোফাইল ও 2FA' : 'Profile & 2FA'}</span>
            </Button>
            {activeTab !== 'dashboard' && activeTab !== 'vendors' && <Button
              variant="outline"
              size="sm"
              className="min-w-11 min-h-11 sm:min-w-0"
              onClick={() => void fetchWorkspace()}
              aria-label={locale === 'bn' ? 'রিফ্রেশ' : 'Refresh'}
              leftIcon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
            >
              <span className="hidden sm:inline">{locale === 'bn' ? 'রিফ্রেশ' : 'Refresh'}</span>
            </Button>}
            {typeof window !== 'undefined' &&
              window.sessionStorage.getItem('bg_admin_csrf_token') !== 'bypass-csrf-token' && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="min-w-11 min-h-11 sm:min-w-0"
                  onClick={handleLogout}
                  aria-label={locale === 'bn' ? 'লগআউট' : 'Logout'}
                  leftIcon={<LogOut className="w-3.5 h-3.5" aria-hidden="true" />}
                >
                  <span className="hidden sm:inline">{locale === 'bn' ? 'লগআউট' : 'Logout'}</span>
                </Button>
              )}
          </div>
        </header>

        {/* Workspace Body */}
        <main ref={workspaceBody} tabIndex={-1} className="mx-auto w-full min-w-0 max-w-7xl flex-1 space-y-5 px-3 py-4 focus:outline-none sm:space-y-6 sm:px-6 sm:py-6 lg:px-8">
        {activeTab === 'control_center' && isSuperAdmin && (
          <section
            data-focus-target={focusTargetAttr('section', 'emergency-stop')}
            className={`border rounded-[var(--radius-md)] p-4 space-y-3 ${
              snapshot.emergencyStopActive
                ? 'border-danger bg-surface'
                : 'border-border bg-surface'
            }`}
            aria-label={locale === 'bn' ? 'জরুরি নিয়ন্ত্রণ' : 'Emergency control'}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <ShieldAlert
                  className={`w-4 h-4 mt-0.5 shrink-0 ${
                    snapshot.emergencyStopActive ? 'text-danger' : 'text-amber-700 dark:text-amber-400'
                  }`}
                  aria-hidden="true"
                />
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-bold text-sm text-ink">
                      {locale === 'bn' ? 'জরুরি কার্যক্রম নিয়ন্ত্রণ' : 'Emergency operations control'}
                    </h2>
                    <FunctionInfoBadge
                      locale={locale}
                      titleBn="জরুরি কার্যক্রম বন্ধ / চালু সুইচ (Emergency Kill-Switch)"
                      termEn="Emergency Stop"
                      explanationBn="যেকোনো জরুরি কারিগরি সমস্যা, ডেটাবেস আপগ্রেড বা নিরাপত্তা ঝুঁকির সময় পুরো সিস্টেমে নতুন অর্ডার ও পরিবর্তন তাৎক্ষণিকভাবে সাময়িক বন্ধ রাখার মাস্টার সুইচ।"
                      explanationEn="Master emergency kill-switch to immediately pause all new orders and database writes during maintenance or security incidents."
                      whereItWorksBn="কন্ট্রোল সেন্টারের একদম উপরে এবং সক্রিয় থাকলে পুরো অ্যাডমিন ও স্টোরফ্রন্ট জুড়ে কাজ করে।"
                      onOffBehaviorBn="• অন (জরুরি বন্ধ চালু): নতুন অর্ডার, পেআউট ও ডেটা পরিবর্তন বন্ধ হয়ে যায় (অন্তত ৫ অক্ষরের কারণ লিখতে হয়)। • অফ (কার্যক্রম পুনরায় চালু): সব অপারেশন আবার স্বাভাবিকভাবে চালু হয়।"
                      impactBn="জরুরি মুহূর্তে ডেটা হারানো বা ভুল লেনদেন হওয়া থেকে পুরো ওয়েবসাইটকে সুরক্ষিত রাখে।"
                    />
                    <Badge status={snapshot.emergencyStopActive ? 'danger' : 'success'}>
                      {snapshot.emergencyStopActive
                        ? locale === 'bn' ? 'স্টপ চালু' : 'Stop Active'
                        : locale === 'bn' ? 'স্বাভাবিক' : 'Operational'}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted">
                    {snapshot.emergencyStopActive
                      ? locale === 'bn'
                        ? 'জরুরি বন্ধ চালু: নতুন ব্যবসায়িক কার্যক্রম বন্ধ আছে।'
                        : 'Emergency stop is active: new business operations are blocked.'
                      : locale === 'bn'
                        ? 'জরুরি বন্ধ চালু করলে নতুন ব্যবসায়িক কার্যক্রম বন্ধ হবে; লগইন ও পুনরুদ্ধার চালু থাকবে।'
                        : 'Activating emergency stop blocks new business operations; sign-in and recovery remain available.'}
                  </p>
                </div>
              </div>

              {!emergencyConfirmOpen && (
                <Button
                  variant={snapshot.emergencyStopActive ? 'primary' : 'outline'}
                  size="sm"
                  className="shrink-0"
                  onClick={() => {
                    setEmergencyReason('');
                    setEmergencyConfirmOpen(true);
                  }}
                >
                  {snapshot.emergencyStopActive
                    ? locale === 'bn' ? 'কার্যক্রম পুনরায় চালু করুন' : 'Resume operations'
                    : locale === 'bn' ? 'জরুরি বন্ধ চালু করুন' : 'Activate emergency stop'}
                </Button>
              )}
            </div>

            {emergencyConfirmOpen && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const active = !snapshot.emergencyStopActive;
                  const reason = emergencyReason.trim();
                  if (reason.length < 5) {
                    setActionFeedback({
                      type: 'error',
                      text:
                        locale === 'bn'
                          ? 'অন্তত ৫ অক্ষরের কারণ প্রয়োজন।'
                          : 'A reason of at least 5 characters is required.',
                    });
                    return;
                  }
                  setEmergencySubmitting(true);
                  try {
                    const res = await fetch('/api/admin/emergency', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ active, reason }),
                    });
                    const data = (await res.json()) as {
                      success?: boolean;
                      errorBn?: string;
                      errorEn?: string;
                    };
                    if (!res.ok || !data.success) {
                      setActionFeedback({
                        type: 'error',
                        text:
                          (locale === 'bn' ? data.errorBn : data.errorEn) ||
                          (locale === 'bn'
                            ? 'পরিবর্তন করা যায়নি।'
                            : 'Unable to change emergency status.'),
                      });
                      return;
                    }
                    setEmergencyConfirmOpen(false);
                    setEmergencyReason('');
                    await fetchWorkspace();
                    setActionFeedback({
                      type: 'success',
                      text: active
                        ? locale === 'bn'
                          ? 'জরুরি বন্ধ চালু হয়েছে।'
                          : 'Emergency stop activated.'
                        : locale === 'bn'
                          ? 'কার্যক্রম পুনরায় চালু হয়েছে।'
                          : 'Operations resumed.',
                    });
                  } catch {
                    setActionFeedback({
                      type: 'error',
                      text: locale === 'bn' ? 'নেটওয়ার্ক সমস্যা হয়েছে।' : 'Network error.',
                    });
                  } finally {
                    setEmergencySubmitting(false);
                  }
                }}
                className="space-y-3 border border-border rounded-[var(--radius-sm)] bg-bg p-3.5"
              >
                <Input
                  label={
                    locale === 'bn'
                      ? 'কারণ লিখুন (অন্তত ৫ অক্ষর; ব্যক্তিগত তথ্য নয়)'
                      : 'Reason (at least 5 characters; no personal data)'
                  }
                  value={emergencyReason}
                  onChange={(e) => setEmergencyReason(e.target.value)}
                  minLength={5}
                  required
                />
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" variant="primary" size="sm" disabled={emergencySubmitting}>
                    {emergencySubmitting
                      ? locale === 'bn' ? 'প্রক্রিয়াকরণ...' : 'Processing...'
                      : snapshot.emergencyStopActive
                        ? locale === 'bn' ? 'নিশ্চিত ও চালু করুন' : 'Confirm Resume'
                        : locale === 'bn' ? 'নিশ্চিত ও বন্ধ করুন' : 'Confirm Stop'}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setEmergencyConfirmOpen(false)}
                  >
                    {locale === 'bn' ? 'বাতিল' : 'Cancel'}
                  </Button>
                </div>
              </form>
            )}
          </section>
        )}
        {snapshot.emergencyStopActive && activeTab !== 'control_center' && (
          <div role="alert" className="border border-danger bg-surface rounded-[var(--radius-md)] p-3 text-sm text-danger">
            {locale === 'bn' ? 'জরুরি বন্ধ চালু: নতুন ব্যবসায়িক কার্যক্রম বন্ধ আছে।' : 'Emergency stop is active: new business operations are blocked.'}
            {isSuperAdmin && <button type="button" className="ml-3 underline" onClick={() => setActiveTab('control_center')}>{locale === 'bn' ? 'কন্ট্রোল সেন্টার' : 'Control Center'}</button>}
          </div>
        )}
        {/* Action Feedback Toast Banner */}
        {actionFeedback && (
          <div
            role="status"
            className={`p-3 border rounded-[var(--radius-md)] bg-surface flex items-center justify-between gap-3 text-xs font-medium ${
              actionFeedback.type === 'success'
                ? 'border-success text-success'
                : actionFeedback.type === 'warning'
                  ? 'border-warning text-warning'
                  : 'border-danger text-danger'
            }`}
          >
            <div className="flex items-center gap-2">
              {actionFeedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span>{actionFeedback.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionFeedback(null)}
              className="underline cursor-pointer text-ink"
            >
              <LocalizedText source={"বন্ধ করুন"} area="admin" />{" "}</button>
          </div>
        )}

        {/* ==================================================================
            TAB 1: TODAY OPERATIONAL COMMAND SCREEN (MODULE M)
           ================================================================== */}
        {activeTab === 'dashboard' && (
          <React.Suspense
            fallback={
              <div className="space-y-5" role="status">
                <span className="sr-only">{locale === 'bn' ? 'ড্যাশবোর্ড লোড হচ্ছে' : 'Loading dashboard'}</span>
                <div aria-hidden="true" className="h-32 rounded-xl bg-surface motion-safe:animate-pulse" />
                <div aria-hidden="true" className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
                  <div className="h-52 rounded-xl bg-surface motion-safe:animate-pulse" />
                  <div className="h-44 rounded-xl bg-surface motion-safe:animate-pulse" />
                </div>
              </div>
            }
          >
          {isSuperAdmin ? (
            <ExecutiveDashboard
              locale={locale}
              userId={currentUser.userId}
              requiresTotp={Boolean(currentUser.require2fa || currentUser.totpEnrolled)}
              onOpen={openDashboardDestination}
              onRefreshWorkspace={fetchWorkspace}
              opsSnapshot={snapshot}
              pendingReviewCount={
                canModerateReviews
                  ? catalogReviews.filter((review) => review.moderationStatus === 'pending').length
                  : undefined
              }
              draftProductCount={products.filter((p) => p.status === 'draft').length}
              lowStockItems={products
                .filter((p) => p.status !== 'archived' && p.productId)
                .flatMap((p) =>
                  (p.variants ?? [])
                    .filter((v) => v.stockAvailable <= (p.lowStockThreshold ?? 5))
                    .map(
                      (v): LowStockQuickItem => ({
                        productId: p.productId!,
                        variantId: v.variantId,
                        productNameBn: p.nameBn ?? '',
                        productNameEn: p.nameEn ?? p.nameBn ?? '',
                        variantTitleBn: v.titleBn ?? '',
                        variantTitleEn: v.titleEn ?? v.titleBn ?? '',
                        stockAvailable: v.stockAvailable,
                      })
                    )
                )
                .sort((a, b) => a.stockAvailable - b.stockAvailable)}
              initialExpandSection={dashboardExpandSection}
            />
          ) : (
            <AdminCommandDashboard
              locale={locale}
              snapshot={snapshot}
              loadedAt={snapshotLoadedAt}
              isSuperAdmin={isSuperAdmin}
              canOpenFinance={canOpenFinance}
              roleLabel={roleDisplayName(currentUser.roleSlug, locale, snapshot.activeRole)}
              brandName={brandName}
              refreshError={
                workspaceLoadFailed
                  ? locale === 'bn'
                    ? 'তথ্য রিফ্রেশ করা যায়নি'
                    : 'Unable to refresh workspace'
                  : null
              }
              stockAlertCount={countStockAlerts(products)}
              stockAlertCounts={summarizeStockAlertCounts(products)}
              pendingReviewCount={
                canModerateReviews
                  ? catalogReviews.filter((review) => review.moderationStatus === 'pending').length
                  : undefined
              }
              onRefresh={fetchWorkspace}
              onOpen={openDashboardDestination}
            />
          )}
          </React.Suspense>
        )}

        {/* ==================================================================
            TAB 2: ORDERS MANAGEMENT (MINIMALIST)
           ================================================================== */}
        {activeTab === 'orders_grid' && (
          <OrdersGridMinimal
            orders={orders}
            filteredOrders={filteredOrders}
            manualPaymentSubmissions={snapshot?.manualPaymentSubmissions ?? []}
            courierHubProviders={snapshot?.courierHubProviders ?? []}
            locale={locale}
            isVendor={isVendor}
            isSuperAdmin={isSuperAdmin}
            stageFilter={stageFilter}
            onStageFilterChange={setStageFilter}
            queueFilter={queueFilter}
            onQueueFilterChange={setQueueFilter}
            searchQuery={orderSearch}
            onSearchQueryChange={setOrderSearch}
            selectedOrderNos={selectedOrderNos}
            onSelectedOrderNosChange={setSelectedOrderNos}
            pendingActionOrderNos={pendingActionOrderNos}
            trackingSyncAvailable={trackingSyncAvailable}
            isSyncingTracking={isSyncingTracking}
            onSyncTracking={() => void handleSyncCourierTracking()}
            onExportOrders={handleExportOrders}
            onOpenBulkCsv={() => {
              setBulkCsvSession((session) => session + 1);
              setShowBulkCsvModal(true);
            }}
            onNewOrder={() => setActiveTab('smart_order_entry')}
            onUpdateStatus={(orderNos, newStatus) =>
              void executeGridAction({
                orderNos,
                actionType: 'update_status',
                newStatus,
              })
            }
            onLogCall={(orderNo) =>
              void executeGridAction({
                orderNos: [orderNo],
                actionType: 'log_call_attempt',
              })
            }
            onOpenDispatch={(ord, mode) => openDispatchSheet(ord, mode)}
            onOpenMfs={(ord) => handleOpenMfsModal(ord)}
            onOpenMessage={(ord) => openOrderMessageChoice(ord)}
            onOpenPrint={(orderNo) => setPrintPreviewOrderNo(orderNo)}
            onOpenDetails={(ord) => openOrderDetailsSheet(ord, 'top')}
            onOpenCustomerProfile={(ord) => { if (ord.orderNo && !isVendor) setCrmOrderNo(ord.orderNo); }}
            orderDate={orderDate}
            orderPeriod={orderPeriod}
            onOrderDateChange={(date) => { setOrderDate(date); setOrderPeriod(undefined); setSelectedOrderNos([]); }}
            onPrintSelected={() => { if (selectedOrderNos.length) setActiveTab('print_engine'); }}
          />
        )}

        {/* ==================================================================
            TAB 3: SMART ORDER ENTRY (MODULE A & MODULE M)
           ================================================================== */}
        {activeTab === 'smart_order_entry' && !isVendor && (
          <section className="space-y-5 min-w-0">
            {/* Minimalist Botanical Smart Order Entry Header */}
            <div className="relative overflow-hidden rounded-2xl border border-emerald-900/15 dark:border-emerald-500/20 bg-gradient-to-r from-[#0c3527]/[0.06] via-bg to-teal-500/[0.04] dark:from-emerald-950/50 dark:via-surface dark:to-teal-950/25 p-4 sm:p-5 shadow-[var(--shadow-xs)]">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-[#0c3527] via-[#16834a] to-teal-500"
              />
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex min-w-0 items-center gap-3.5">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0c3527] to-[#16834a] text-white shadow-sm">
                    <ClipboardList className="size-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h1 className="text-lg sm:text-xl font-bold text-[#0c3527] dark:text-emerald-100 tracking-tight">
                        {locale === 'bn'
                          ? 'স্মার্ট অর্ডার এন্ট্রি ও ম্যানেজমেন্ট'
                          : 'Smart Order Entry & Management'}
                      </h1>
                      <FunctionInfoBadge
                        locale={locale}
                        titleBn="স্মার্ট অর্ডার এন্ট্রি নির্দেশনা"
                        termEn="Smart Order Entry"
                        explanationBn="১) ১১ ডিজিটের মোবাইল নম্বর লিখলে গ্রাহকের পুরোনো অর্ডার, ঠিকানা, রিটার্ন ও ঝুঁকি স্বয়ংক্রিয়ভাবে লোড হয়। ২) ছবিসহ ক্যাটালগ থেকে একাধিক পণ্য ১ ক্লিকে যোগ করুন ও কার্টেই ভ্যারিয়েন্ট/পরিমাণ বদলান। ৩) প্রোমো কোড, ম্যানুয়াল ডিসকাউন্ট, গ্রাহকের নোট ও বিকাশ অগ্রিম যোগ করে সাবমিট করুন। ৪) ‘সাম্প্রতিক অর্ডার’ ট্যাব থেকে যেকোনো অর্ডার এডিট, কপি বা বাতিল করতে পারবেন।"
                        explanationEn="1) Enter the 11-digit phone number for automatic customer profile, history and risk lookup. 2) Add multiple products with photos in 1 click and edit variants/quantities inline. 3) Apply promo code, manual discount, customer note and bKash advance. 4) Use Recent Orders to edit, duplicate or cancel orders."
                      />
                    </div>
                    <p className="mt-0.5 text-xs text-muted">
                      {locale === 'bn'
                        ? 'Facebook, WhatsApp, Instagram বা ফোনের অর্ডার ছবিসহ পণ্য বেছে তৈরি করুন, আর যেকোনো অর্ডার এডিট, কপি বা বাতিল করুন।'
                        : 'Create manual & social orders with visual product selection, or edit, duplicate and cancel recent orders.'}
                    </p>
                  </div>
                </div>

                {/* Mode Switcher + Reset */}
                <div className="flex flex-wrap items-center gap-2">
                  <div
                    className="inline-flex rounded-xl border border-border bg-bg/90 p-0.5 text-xs shadow-[var(--shadow-xs)]"
                    role="tablist"
                    aria-label={locale === 'bn' ? 'স্মার্ট অর্ডার ভিউ' : 'Smart order view'}
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={smartEntryView === 'entry'}
                      onClick={() => setSmartEntryView('entry')}
                      className={`min-h-[38px] rounded-lg px-3.5 font-semibold transition-colors cursor-pointer ${
                        smartEntryView === 'entry'
                          ? 'bg-[#0c3527] text-white dark:bg-emerald-700'
                          : 'text-muted hover:text-ink'
                      }`}
                    >
                      {locale === 'bn' ? 'নতুন অর্ডার' : 'New Order'}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={smartEntryView === 'recent'}
                      onClick={() => setSmartEntryView('recent')}
                      className={`min-h-[38px] rounded-lg px-3.5 font-semibold transition-colors cursor-pointer tabular-nums ${
                        smartEntryView === 'recent'
                          ? 'bg-[#0c3527] text-white dark:bg-emerald-700'
                          : 'text-muted hover:text-ink'
                      }`}
                    >
                      {locale === 'bn'
                        ? `অর্ডার এডিট ও তালিকা (${orders.length})`
                        : `Edit & Orders (${orders.length})`}
                    </button>
                  </div>

                  {smartEntryView === 'entry' && (
                    <button
                      type="button"
                      onClick={resetSmartOrderDraft}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-border bg-bg px-3 text-xs font-semibold text-muted hover:text-ink hover:border-ink/30 transition-colors cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{locale === 'bn' ? 'রিসেট' : 'Reset'}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Compact Live Readiness Bar */}
              {smartEntryView === 'entry' && (
                <div className="mt-3 pt-3 border-t border-border/60 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums text-muted">
                  <span className="font-semibold text-teal-800 dark:text-teal-300">
                    {locale === 'bn' ? 'ঠিকানা:' : 'Address:'}{' '}
                    <span className="font-mono font-bold">{smartAddrQuality.score}%</span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-violet-800 dark:text-violet-300">
                    {locale === 'bn' ? 'পণ্য:' : 'Items:'}{' '}
                    <span className="font-mono font-bold">
                      {smartCartLines.reduce((sum, line) => sum + line.quantity, 0)}
                    </span>
                  </span>
                  {smartCombinedDiscountPoisha > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-amber-800 dark:text-amber-300">
                        {locale === 'bn' ? 'ডিসকাউন্ট:' : 'Discount:'}{' '}
                        <span className="font-mono font-bold">
                          -{formatPoishaToBdt(smartCombinedDiscountPoisha, locale)}
                        </span>
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-[#0c3527] dark:text-emerald-300">
                    {locale === 'bn' ? 'মোট প্রদেয়:' : 'Total:'}{' '}
                    <span className="font-mono font-bold">
                      {formatPoishaToBdt(smartTotalPayablePoisha, locale)}
                    </span>
                  </span>
                </div>
              )}
            </div>

            {smartEntryView === 'recent' ? (
              <SmartRecentOrdersPanel
                locale={locale}
                isSuperAdmin={isSuperAdmin}
                orders={orders}
                products={products}
                pendingOrderNos={pendingActionOrderNos}
                onEditOrder={(ord) => openOrderDetailsSheet(ord, 'top')}
                onDuplicateOrder={duplicateOrderToSmartEntry}
                onPrintOrder={(orderNo) => setPrintPreviewOrderNo(orderNo)}
                onCancelOrder={async (orderNo) => {
                  await executeGridAction({
                    orderNos: [orderNo],
                    actionType: 'update_status',
                    newStatus: 'cancelled',
                  });
                }}
                onOpenOrdersTable={(orderNo) => {
                  openOrderQueue('ALL');
                  if (orderNo) {
                    setOrderSearch(orderNo);
                    triggerFocusHighlight('order', orderNo);
                  }
                }}
              />
            ) : (
            <>
            {/* Post-Submit Quick Actions Bar */}
            {lastCreatedSmartOrder && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-700/25 dark:border-emerald-700/50 bg-emerald-50/75 dark:bg-emerald-950/35 px-4 py-3 text-xs shadow-[var(--shadow-xs)]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="font-bold text-[#0c3527] dark:text-emerald-200 tabular-nums">
                      {locale === 'bn'
                        ? `অর্ডার ${lastCreatedSmartOrder.orderNo} তৈরি হয়েছে · ${formatPoishaToBdt(lastCreatedSmartOrder.totalPayablePoisha, locale)}`
                        : `Order ${lastCreatedSmartOrder.orderNo} created · ${formatPoishaToBdt(lastCreatedSmartOrder.totalPayablePoisha, locale)}`}
                    </p>
                    <p className="truncate text-[11px] text-muted">
                      {lastCreatedSmartOrder.customerName} · {lastCreatedSmartOrder.customerPhone}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPrintPreviewOrderNo(lastCreatedSmartOrder.orderNo)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-emerald-800/20 bg-bg px-2.5 text-xs font-semibold text-[#0c3527] hover:bg-emerald-50 dark:text-emerald-200 dark:hover:bg-emerald-950/60 cursor-pointer whitespace-nowrap"
                  >
                    <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{locale === 'bn' ? 'ইনভয়েস প্রিন্ট' : 'Print Invoice'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const createdOrd = orders.find(
                        (o) => o.orderNo === lastCreatedSmartOrder.orderNo,
                      );
                      if (createdOrd) {
                        openOrderMessageChoice(createdOrd);
                      }
                    }}
                    disabled={!orders.some((o) => o.orderNo === lastCreatedSmartOrder.orderNo)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-emerald-800/20 bg-bg px-2.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50 dark:text-emerald-300 dark:hover:bg-emerald-950/60 cursor-pointer whitespace-nowrap"
                  >
                    <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{locale === 'bn' ? 'WhatsApp মেসেজ' : 'WhatsApp'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const createdOrd = orders.find(
                        (o) => o.orderNo === lastCreatedSmartOrder.orderNo,
                      );
                      if (createdOrd) {
                        openOrderDetailsSheet(createdOrd, 'top');
                      }
                    }}
                    disabled={!orders.some((o) => o.orderNo === lastCreatedSmartOrder.orderNo)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-border bg-bg px-2.5 text-xs font-semibold text-ink hover:border-emerald-700/40 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{locale === 'bn' ? 'এডিট' : 'Edit'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      openOrderQueue('ALL');
                      setOrderSearch(lastCreatedSmartOrder.orderNo);
                      triggerFocusHighlight('order', lastCreatedSmartOrder.orderNo);
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#0c3527] px-2.5 text-xs font-semibold text-white hover:bg-[#124835] dark:bg-emerald-700 cursor-pointer whitespace-nowrap"
                  >
                    <span>{locale === 'bn' ? 'অর্ডার টেবিলে দেখুন' : 'Open in Orders'}</span>
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={locale === 'bn' ? 'বন্ধ করুন' : 'Dismiss'}
                    onClick={() => setLastCreatedSmartOrder(null)}
                    className="grid min-h-[36px] min-w-[36px] place-items-center rounded-lg text-muted hover:text-ink cursor-pointer"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}

            {/* Draft Restored Subtle Bar */}
            {smartDraftRestored && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-700/20 bg-amber-50/55 dark:border-amber-800/50 dark:bg-amber-950/25 px-3.5 py-2 text-xs">
                <span className="font-medium text-amber-950 dark:text-amber-200">
                  {locale === 'bn'
                    ? 'আগের অসম্পূর্ণ খসড়া (Draft) স্বয়ংক্রিয়ভাবে পুনরুদ্ধার করা হয়েছে।'
                    : 'Your unsaved order draft was automatically restored.'}
                </span>
                <button
                  type="button"
                  onClick={resetSmartOrderDraft}
                  className="font-semibold text-amber-900 underline hover:text-ink dark:text-amber-300 cursor-pointer"
                >
                  {locale === 'bn' ? 'খসড়া মুছুন' : 'Discard Draft'}
                </button>
              </div>
            )}

            <form
              ref={smartFormRef}
              onSubmit={async (e) => {
                e.preventDefault();
                if (smartSubmitting || !smartCartLines.length || smartCartHasMissingItems) return;
                const stockIssue = smartCartLines.find(({ quantity, variant }) => quantity > variant.stockAvailable);
                if (stockIssue) {
                  setActionFeedback({
                    type: 'error',
                    text: locale === 'bn'
                      ? `${stockIssue.product.nameBn} — ${stockIssue.variant.titleBn}: পর্যাপ্ত স্টক নেই (মজুত ${stockIssue.variant.stockAvailable} টি)।`
                      : `${stockIssue.product.nameEn} — ${stockIssue.variant.titleEn}: insufficient stock (${stockIssue.variant.stockAvailable} available).`,
                  });
                  return;
                }
                if (smartCartHasWeightIssue) {
                  setActionFeedback({
                    type: 'error',
                    text: locale === 'bn'
                      ? 'অর্ডারের মোট ওজন ১০০ গ্রাম থেকে ৫০ কেজির মধ্যে হতে হবে।'
                      : 'Combined order weight must be between 100 g and 50 kg.',
                  });
                  return;
                }
                if (smartCustomDiscountInvalid) {
                  setActionFeedback({
                    type: 'error',
                    text:
                      locale === 'bn'
                        ? 'ম্যানুয়াল ডিসকাউন্টে সঠিক অঙ্ক লিখুন (বাংলা বা ইংরেজি সংখ্যা)।'
                        : 'Enter a valid non-negative manual discount amount.',
                  });
                  return;
                }
                if (smartCustomDiscountExceedsRoleCap) {
                  setActionFeedback({
                    type: 'error',
                    text:
                      locale === 'bn'
                        ? `প্রোমো ও ম্যানুয়াল ডিসকাউন্ট একত্রে আপনার রোল সীমা (${smartActorMaxDiscountPctLabel}% · সর্বোচ্চ ${formatPoishaToBdt(smartRoleMaxDiscountPoisha, locale)}) অতিক্রম করেছে।`
                        : `Combined promo & manual discount exceeds your role limit (${smartActorMaxDiscountPctLabel}% · max ${formatPoishaToBdt(smartRoleMaxDiscountPoisha, locale)}).`,
                  });
                  return;
                }
                if (smartCustomDiscountExceedsMargin) {
                  setActionFeedback({
                    type: 'error',
                    text:
                      locale === 'bn'
                        ? `প্রোমো ও ম্যানুয়াল ডিসকাউন্ট একত্রে প্ল্যাটফর্ম মার্জিন (সর্বোচ্চ অতিরিক্ত ${formatPoishaToBdt(smartRemainingMarginForManualPoisha, locale)}) অতিক্রম করেছে।`
                        : `Combined promo & manual discount exceeds available platform margin (max extra ${formatPoishaToBdt(smartRemainingMarginForManualPoisha, locale)}).`,
                  });
                  return;
                }
                if (smartDuplicateBkashTrx) {
                  setActionFeedback({
                    type: 'error',
                    text:
                      locale === 'bn'
                        ? `ডুপ্লিকেট বিকাশ TrxID: "${smartDuplicateBkashTrx.trxId}" ইতোমধ্যে অর্ডার ${smartDuplicateBkashTrx.conflictOrderNo}-এ ব্যবহৃত হয়েছে।`
                        : `Duplicate bKash TrxID: "${smartDuplicateBkashTrx.trxId}" is already used on order ${smartDuplicateBkashTrx.conflictOrderNo}.`,
                  });
                  return;
                }
                if (smartSenderPhoneInvalid) {
                  setActionFeedback({
                    type: 'error',
                    text:
                      locale === 'bn'
                        ? 'বিকাশ সেন্ডার মোবাইল নম্বর সঠিক ১১ ডিজিটের (01XXXXXXXXX) হতে হবে।'
                        : 'bKash sender phone must be a valid 11-digit BD number (01XXXXXXXXX).',
                  });
                  return;
                }
                const parsedAdvancePoisha =
                  smartPaymentMethod === 'bkash_manual' && smartAdvanceTaka.trim()
                    ? tryParseNonNegativeTakaToPoisha(smartAdvanceTaka)
                    : 0;
                if (
                  smartPaymentMethod === 'bkash_manual' &&
                  smartAdvanceTaka.trim() &&
                  (parsedAdvancePoisha === null ||
                    !Number.isSafeInteger(parsedAdvancePoisha) ||
                    parsedAdvancePoisha < 0 ||
                    parsedAdvancePoisha > smartTotalPayablePoisha)
                ) {
                  setActionFeedback({
                    type: 'error',
                    text:
                      locale === 'bn'
                        ? 'দাবিকৃত বিকাশ অগ্রিম ০ থেকে মোট বিলের মধ্যে সঠিক অঙ্ক হতে হবে।'
                        : 'Claimed bKash advance must be between ৳0 and the total payable amount.',
                  });
                  return;
                }
                setSmartSubmitting(true);
                setActionFeedback(null);
                const submittedCustomerName = smartName.trim();
                const submittedCustomerPhone = smartPhone.trim();
                const submittedTotalPoisha = smartTotalPayablePoisha;
                const idemKey = `adm-ord-${smartDraftKeyRef.current}`;
                const normalizedSenderPhone =
                  smartPaymentMethod === 'bkash_manual' && smartSenderPhone.trim()
                    ? normalizeBdPhone(smartSenderPhone) ?? undefined
                    : undefined;
                try {
                  const res = await fetch('/api/admin/workspace', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      operation: 'create_smart_order',
                      duplicateOverrideReason:
                        smartDupOverride.trim() || undefined,
                      customDiscountPoisha:
                        smartCustomDiscountRawPoisha > 0
                          ? smartCustomDiscountRawPoisha
                          : undefined,
                      orderInput: {
                        idempotencyKey: idemKey,
                        customerName: submittedCustomerName,
                        customerPhone: submittedCustomerPhone,
                        divisionId: smartDivisionId,
                        districtId: smartDistrictId,
                        upazilaId: smartUpazilaId,
                        postCode: smartPostCode.trim() || undefined,
                        postOffice: smartPostOffice.trim() || undefined,
                        recipientCity: smartRecipientCity.trim() || undefined,
                        recipientZone: smartRecipientZone.trim() || undefined,
                        recipientArea: smartRecipientArea.trim() || undefined,
                        pathaoItemType: smartPathaoItemType,
                        bdPostServiceType:
                          smartDeliveryMethod === 'post_office'
                            ? smartBdPostServiceType
                            : undefined,
                        specialInstruction: smartSpecialInstruction.trim() || undefined,
                        totalWeightGrams: smartLineWeightGrams,
                        streetAddress: smartStreet.trim(),
                        landmark: smartLandmark.trim(),
                        source: smartSource,
                        deliveryMethod: smartDeliveryMethod,
                        paymentMethod: smartPaymentMethod,
                        manualPaymentTrxId:
                          smartPaymentMethod === 'bkash_manual'
                            ? smartTrxId.trim().toUpperCase()
                            : undefined,
                        manualPaymentSenderPhone: normalizedSenderPhone,
                        advancePaidPoisha:
                          smartPaymentMethod === 'bkash_manual'
                            ? (parsedAdvancePoisha ?? 0) > 0
                              ? (parsedAdvancePoisha ?? 0)
                              : Math.min(smartTotalPayablePoisha, smartDeliveryCalc.finalChargePoisha)
                            : 0,
                        promoCode: smartPromoCode.trim()
                          ? smartPromoCode.trim().toUpperCase()
                          : undefined,
                        customerNote: smartCustomerNote.trim(),
                        internalStaffNote: smartStaffNote.trim(),
                        items: smartCartLines.map(({ product, variant, quantity }) => ({
                          productId: product.productId,
                          variantId: variant.variantId,
                          quantity,
                        })),
                      },
                    }),
                  });
                  const data = (await res.json()) as {
                    success: boolean;
                    errorBn?: string;
                    errorEn?: string;
                    orderNo?: string;
                  };
                  if (!res.ok || !data.success) {
                    setActionFeedback({
                      type: 'error',
                      text:
                        (locale === 'bn' ? data.errorBn : data.errorEn || data.errorBn) ??
                        (locale === 'bn' ? 'অর্ডার তৈরি ব্যর্থ হয়েছে।' : 'Failed to create smart order.'),
                    });
                  } else {
                    if (data.orderNo) {
                      setLastCreatedSmartOrder({
                        orderNo: data.orderNo,
                        customerName: submittedCustomerName,
                        customerPhone: submittedCustomerPhone,
                        totalPayablePoisha: submittedTotalPoisha,
                      });
                    }
                    setActionFeedback({
                      type: 'success',
                      text:
                        locale === 'bn'
                          ? `স্মার্ট অর্ডার ${data.orderNo} সফলভাবে তৈরি হয়েছে! উপরের কুইক অ্যাকশন বা নিচের সাম্প্রতিক তালিকা থেকে প্রিন্ট, WhatsApp বা এডিট করুন।`
                          : `Smart order ${data.orderNo} created! Use Quick Actions above or Recent Orders below to print, message or edit.`,
                    });
                    resetSmartOrderDraft();
                    await fetchWorkspace();
                  }
                } catch {
                  setActionFeedback({
                    type: 'error',
                    text: locale === 'bn' ? 'নেটওয়ার্ক ত্রুটি।' : 'Network error. Please retry.',
                  });
                } finally {
                  setSmartSubmitting(false);
                }
              }}
              className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
            >
              {/* Left: Quick Paste Bar, Customer, Geo Cascade, Visual Product Picker & Payment */}
              <Card
                surface="bg"
                padding="md"
                className="lg:col-span-7 space-y-6 rounded-2xl border-emerald-900/15 dark:border-border"
              >
                {/* Collapsible Quick Paste & Auto-Fill Bar (FB / WhatsApp Messages) */}
                <div className="rounded-xl border border-emerald-900/15 dark:border-emerald-800/50 bg-emerald-50/35 dark:bg-emerald-950/20 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setSmartPasteOpen((open) => !open)}
                    aria-expanded={smartPasteOpen}
                    className="flex w-full min-h-[44px] items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-semibold text-[#0c3527] dark:text-emerald-200 hover:bg-emerald-50/80 dark:hover:bg-emerald-950/40 transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <ClipboardPaste className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                      <span className="truncate">
                        {locale === 'bn'
                          ? 'FB / WhatsApp মেসেজ পেস্ট করে ১ ক্লিকে Auto-Fill করুন'
                          : 'Quick Paste FB / WhatsApp Message to Auto-Fill'}
                      </span>
                    </span>
                    {smartPasteOpen ? (
                      <ChevronUp className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                    )}
                  </button>
                  {smartPasteOpen && (
                    <div className="space-y-3 border-t border-emerald-900/10 dark:border-emerald-800/40 bg-bg/70 p-3.5">
                      <label htmlFor="smart-quick-paste-input" className="block text-[11px] text-muted">
                        {locale === 'bn'
                          ? 'গ্রাহকের মেসেজ সরাসরি পেস্ট করুন (নাম, ফোন, জেলা/থানা, পোস্টকোড, ঠিকানা স্বয়ংক্রিয়ভাবে আলাদা হবে):'
                          : 'Paste customer message directly (phone, name, district/thana, postcode & street auto-detected):'}
                      </label>
                      <textarea
                        id="smart-quick-paste-input"
                        rows={3}
                        value={smartPasteText}
                        onChange={(e) => setSmartPasteText(e.target.value)}
                        placeholder={
                          locale === 'bn'
                            ? 'নাম: রাহাত ইসলাম\nফোন: ০১৭১২৩৪৫৬৭৮\nঠিকানা: বাড়ি ১২, রোড ৪, ধানমন্ডি, ঢাকা ১২০৯'
                            : 'Name: Rahat Islam\nPhone: 01712345678\nAddress: House 12, Road 4, Dhanmondi, Dhaka 1209'
                        }
                        className="w-full rounded-xl border border-border bg-bg p-3 text-base md:text-xs text-ink focus:border-[#0c3527] focus:outline-none focus:ring-2 focus:ring-emerald-700/20"
                      />
                      {smartParsedPaste && smartParsedPaste.fieldCount > 0 && (
                        <div className="rounded-lg border border-emerald-800/15 bg-emerald-50/50 dark:bg-emerald-950/30 px-3 py-2 text-[11px] text-ink space-y-0.5">
                          <p className="font-semibold text-[#0c3527] dark:text-emerald-300">
                            {locale === 'bn'
                              ? `শনাক্ত হয়েছে (${smartParsedPaste.fieldCount}টি তথ্য):`
                              : `Detected (${smartParsedPaste.fieldCount} fields):`}
                          </p>
                          <p className="text-muted break-words">
                            {[
                              smartParsedPaste.phone && `${locale === 'bn' ? 'ফোন' : 'Phone'}: ${smartParsedPaste.phone}`,
                              smartParsedPaste.name && `${locale === 'bn' ? 'নাম' : 'Name'}: ${smartParsedPaste.name}`,
                              smartParsedPaste.matchedLocationLabel && `${locale === 'bn' ? 'এলাকা' : 'Location'}: ${smartParsedPaste.matchedLocationLabel}`,
                              smartParsedPaste.streetAddress && `${locale === 'bn' ? 'ঠিকানা' : 'Address'}: ${smartParsedPaste.streetAddress}`,
                              smartParsedPaste.customerNote && `${locale === 'bn' ? 'নোট' : 'Note'}: ${smartParsedPaste.customerNote}`,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        </div>
                      )}
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setSmartPasteText('')}
                          disabled={!smartPasteText}
                          className="min-h-[36px] rounded-lg border border-border bg-bg px-3 text-xs font-semibold text-muted hover:text-ink disabled:opacity-40 cursor-pointer"
                        >
                          {locale === 'bn' ? 'মুছুন' : 'Clear'}
                        </button>
                        <button
                          type="button"
                          onClick={applyParsedSocialPaste}
                          disabled={!smartParsedPaste || smartParsedPaste.fieldCount === 0}
                          className="min-h-[36px] rounded-lg bg-[#0c3527] px-3.5 text-xs font-semibold text-white hover:bg-[#124835] disabled:opacity-40 dark:bg-emerald-700 cursor-pointer"
                        >
                          {locale === 'bn' ? 'ফর্মে বসান (Auto-Fill)' : 'Apply to Form'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Step 01: Customer & Channel */}
                <div className="space-y-4">
                  <div className="flex items-center gap-2.5 pb-2 border-b border-border/80">
                    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-[#0c3527] dark:bg-emerald-950/70 dark:text-emerald-300 font-mono text-xs font-bold">
                      01
                    </span>
                    <Users className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                    <h2 className="text-sm font-bold text-ink">
                      {locale === 'bn' ? 'গ্রাহকের তথ্য ও অর্ডার চ্যানেল' : 'Customer Details & Channel'}
                    </h2>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <Input
                      label={locale === 'bn' ? 'গ্রাহকের মোবাইল নম্বর (১১ ডিজিট) *' : 'Customer Phone (11 Digits) *'}
                      value={smartPhone}
                      onChange={(e) =>
                        void handlePhoneLookupInSmartEntry(e.target.value)
                      }
                      placeholder="01712345678"
                      required
                    />
                    <Input
                      label={locale === 'bn' ? 'গ্রাহকের নাম *' : 'Customer Name *'}
                      value={smartName}
                      onChange={(e) => setSmartName(e.target.value)}
                      placeholder={locale === 'bn' ? 'যেমন: তানভীর আহমেদ' : 'e.g. Tanvir Ahmed'}
                      required
                    />
                    <div className="space-y-1.5">
                      <label htmlFor="smart-order-source" className="block text-sm font-medium text-ink">
                        {locale === 'bn' ? 'অর্ডার সোর্স (Source) *' : 'Order Source *'}
                      </label>
                      <select
                        id="smart-order-source"
                        aria-label={uiText("Order source", locale)}
                        value={smartSource}
                        onChange={(e) =>
                          setSmartSource(e.target.value as OrderSource)
                        }
                        className="w-full min-h-[44px] px-3 py-2 text-base md:text-sm bg-bg text-ink border border-border rounded-[var(--radius-md)]"
                      >
                        <option value="facebook"><LocalizedText source={"Facebook Page"} area="admin" /></option>
                        <option value="whatsapp">WhatsApp Direct</option>
                        <option value="instagram"><LocalizedText source={"Instagram DM"} area="admin" /></option>
                        <option value="phone_call"><LocalizedText source={"Phone Call"} area="admin" /></option>
                        <option value="other"><LocalizedText source={"Other"} area="admin" /></option>
                      </select>
                    </div>
                  </div>

                  {/* Live Customer Fraud/Return History & 24h Duplicate Guard Box */}
                  {smartCustomerHistory && smartCustomerHistory.validPhone && (
                    <div
                      className={`p-3.5 border rounded-xl space-y-2.5 text-xs ${
                        smartCustomerHistory.isBlacklisted
                          ? 'border-rose-300 bg-rose-50/80 dark:border-rose-800 dark:bg-rose-950/35'
                          : smartCustomerHistory.hasDuplicateWithin24h
                            ? 'border-amber-300 bg-amber-50/80 dark:border-amber-800 dark:bg-amber-950/35'
                            : 'border-emerald-300/70 bg-emerald-50/55 dark:border-emerald-800/60 dark:bg-emerald-950/30'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-ink inline-flex items-center gap-1.5">
                          {smartCustomerHistory.isBlacklisted ? (
                            <ShieldAlert className="w-4 h-4 text-rose-700 dark:text-rose-400" aria-hidden="true" />
                          ) : smartCustomerHistory.hasDuplicateWithin24h ? (
                            <AlertCircle className="w-4 h-4 text-amber-700 dark:text-amber-400" aria-hidden="true" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                          )}
                          <span>
                            {locale === 'bn'
                              ? `গ্রাহক হিস্ট্রি (${smartCustomerHistory.normalizedPhone}):`
                              : `Customer History (${smartCustomerHistory.normalizedPhone}):`}
                          </span>
                        </span>
                        <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                          <span className="font-semibold text-ink">
                            {locale === 'bn'
                              ? `মোট অর্ডার: ${smartCustomerHistory.totalOrders}`
                              : `Total Orders: ${smartCustomerHistory.totalOrders}`}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                            {locale === 'bn'
                              ? `ডেলিভারড: ${smartCustomerHistory.deliveredOrders}`
                              : `Delivered: ${smartCustomerHistory.deliveredOrders}`}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-rose-700 dark:text-rose-400">
                            {locale === 'bn'
                              ? `রিটার্ন: ${smartCustomerHistory.returnedOrders}`
                              : `Returned: ${smartCustomerHistory.returnedOrders}`}
                          </span>
                        </div>
                      </div>

                      {smartRepeatCustomerSource && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-emerald-700/15 dark:border-emerald-800/40">
                          <p className="text-[11px] text-muted truncate">
                            {locale === 'bn'
                              ? `সংরক্ষিত ঠিকানা: ${smartRepeatCustomerSource.streetAddress || smartRepeatCustomerSource.recipientZone || ''}`
                              : `Saved address: ${smartRepeatCustomerSource.streetAddress || smartRepeatCustomerSource.recipientZone || ''}`}
                          </p>
                          <button
                            type="button"
                            onClick={applyRepeatCustomerProfile}
                            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-emerald-800/25 bg-bg px-2.5 text-[11px] font-semibold text-[#0c3527] hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/50 cursor-pointer whitespace-nowrap"
                          >
                            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {locale === 'bn' ? 'আগের ঠিকানা ১ ক্লিকে বসান' : 'Auto-Fill Saved Address'}
                            </span>
                          </button>
                        </div>
                      )}

                      {smartCustomerHistory.isBlacklisted && (
                        <p className="font-bold text-rose-800 dark:text-rose-300">
                          {locale === 'bn'
                            ? `ব্ল্যাকলিস্ট সতর্কতা: ${smartCustomerHistory.blacklistReasonBn}`
                            : `Blacklist Alert: ${smartCustomerHistory.blacklistReasonBn}`}
                        </p>
                      )}

                      {smartCustomerHistory.hasDuplicateWithin24h && (
                        <div className="space-y-2 pt-2 border-t border-amber-300/70 dark:border-amber-800/70">
                          <p className="font-semibold text-amber-900 dark:text-amber-200">
                            {locale === 'bn'
                              ? `ডুপ্লিকেট অর্ডার গার্ড: গত ২৪ ঘণ্টায় এই নম্বরে অর্ডার (${smartCustomerHistory.recentOrderNos.join(', ')}) রয়েছে!`
                              : `Duplicate Guard: Order exists within last 24h (${smartCustomerHistory.recentOrderNos.join(', ')})!`}
                          </p>
                          <Input
                            label={locale === 'bn' ? 'ডুপ্লিকেট ওভাররাইড কারণ (বাধ্যতামূলক) *' : 'Duplicate Override Reason (Required) *'}
                            value={smartDupOverride}
                            onChange={(e) => setSmartDupOverride(e.target.value)}
                            placeholder={locale === 'bn' ? 'যেমন: গ্রাহক ফোনে দ্বিতীয় পার্সেল কনফার্ম করেছেন' : 'e.g. Customer verbally confirmed 2nd parcel'}
                            required
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Step 02: Delivery Address & Courier Routing */}
                <div className="space-y-4 pt-2 border-t border-border/80">
                  <div className="flex items-center gap-2.5 pb-2 border-b border-border/80">
                    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-100 text-teal-900 dark:bg-teal-950/70 dark:text-teal-300 font-mono text-xs font-bold">
                      02
                    </span>
                    <Truck className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
                    <h2 className="text-sm font-bold text-ink">
                      {locale === 'bn' ? 'ডেলিভারি ঠিকানা ও কুরিয়ার রাউটিং' : 'Delivery Address & Courier Routing'}
                    </h2>
                  </div>

                  <BangladeshAddressPicker
                    variant="checkout"
                    locale={locale}
                    idPrefix="smart-order"
                    divisionId={smartDivisionId}
                    districtId={smartDistrictId}
                    upazilaId={smartUpazilaId}
                    area={smartLocalityArea}
                    postOffice={smartPostOffice}
                    postCode={smartPostCode}
                    onChange={(patch) => {
                      const nextDistrictId = patch.districtId ?? smartDistrictId;
                      const nextUpazilaId = patch.upazilaId ?? smartUpazilaId;
                      const nextArea = patch.area ?? smartLocalityArea;
                      const nextPostCode = patch.postCode ?? smartPostCode;
                      if (patch.divisionId !== undefined) {
                        setSmartDivisionId(patch.divisionId);
                      }
                      if (patch.districtId !== undefined) {
                        setSmartDistrictId(patch.districtId);
                      }
                      if (patch.upazilaId !== undefined) {
                        setSmartUpazilaId(patch.upazilaId);
                      }
                      if (patch.area !== undefined) {
                        setSmartLocalityArea(patch.area);
                      }
                      if (patch.postOffice !== undefined) {
                        setSmartPostOffice(patch.postOffice);
                      }
                      const derivedCourier = deriveCourierFieldsFromAddress({
                        districtId: nextDistrictId,
                        upazilaId: nextUpazilaId,
                        area: nextArea,
                        streetAddress: smartStreet,
                        postCode: nextPostCode,
                      });
                      setSmartPostCode(derivedCourier.postCode);
                      setSmartRecipientCity(derivedCourier.recipientCity);
                      setSmartRecipientZone(derivedCourier.recipientZone);
                      setSmartRecipientArea(derivedCourier.recipientArea);
                    }}
                  />

                  {/* Delivery Method Smart Toggle: Pathao Routing vs BD Post Service */}
                  {smartDeliveryMethod === 'courier' ? (
                    <div className="space-y-2.5 p-3.5 border border-teal-700/20 dark:border-teal-800/60 rounded-xl bg-teal-50/40 dark:bg-teal-950/20 text-xs">
                      <p className="text-[11px] font-semibold text-teal-800 dark:text-teal-300">
                        {locale === 'bn'
                          ? 'স্বয়ংক্রিয় পাঠাও কুরিয়ার জোন (প্রয়োজনে সম্পাদনা করুন)'
                          : 'Auto-synced Pathao courier routing (editable)'}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <Input
                          label="Pathao City(*)"
                          value={smartRecipientCity}
                          onChange={(e) => setSmartRecipientCity(e.target.value)}
                        />
                        <Input
                          label="Pathao Zone(*)"
                          value={smartRecipientZone}
                          onChange={(e) => setSmartRecipientZone(e.target.value)}
                        />
                        <Input
                          label="Pathao Area"
                          value={smartRecipientArea}
                          onChange={(e) => setSmartRecipientArea(e.target.value)}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2 p-3.5 border border-teal-700/20 dark:border-teal-800/60 rounded-xl bg-teal-50/40 dark:bg-teal-950/20 text-xs">
                      <label
                        htmlFor="smart-order-bdpost-service"
                        className="block text-[11px] font-semibold text-teal-800 dark:text-teal-300"
                      >
                        {locale === 'bn'
                          ? 'বাংলাদেশ ডাক বিভাগ সার্ভিস ধরন (BD Post Service)'
                          : 'Bangladesh Post Service Type'}
                      </label>
                      <select
                        id="smart-order-bdpost-service"
                        value={smartBdPostServiceType}
                        onChange={(e) =>
                          setSmartBdPostServiceType(
                            e.target.value as 'VPP_PARCEL' | 'REGISTERED_PARCEL' | 'GEP' | 'EMS_DAK',
                          )
                        }
                        className="w-full min-h-[44px] px-3 py-2 text-base md:text-sm bg-bg text-ink border border-border rounded-[var(--radius-md)]"
                      >
                        <option value="VPP_PARCEL">
                          {locale === 'bn' ? 'ভিপিপি পার্সেল (VPP — পোস্ট অফিস COD)' : 'VPP Parcel (Post Office COD)'}
                        </option>
                        <option value="REGISTERED_PARCEL">
                          {locale === 'bn' ? 'রেজিস্টার্ড পার্সেল (Registered Parcel)' : 'Registered Parcel'}
                        </option>
                        <option value="GEP">
                          {locale === 'bn' ? 'জিইপি এক্সপ্রেস (Guaranteed Express Post)' : 'GEP (Guaranteed Express Post)'}
                        </option>
                        <option value="EMS_DAK">
                          {locale === 'bn' ? 'ইএমএস ডাক (EMS Express)' : 'EMS Dak (Express)'}
                        </option>
                      </select>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Input
                      label={locale === 'bn' ? 'বাড়ি, রোড ও এলাকার ঠিকানা *' : 'Street Address & House *'}
                      value={smartStreet}
                      onChange={(e) => {
                        const nextStreet = e.target.value;
                        setSmartStreet(nextStreet);
                        const derivedCourier = deriveCourierFieldsFromAddress({
                          districtId: smartDistrictId,
                          upazilaId: smartUpazilaId,
                          area: smartLocalityArea,
                          streetAddress: nextStreet,
                          postCode: smartPostCode,
                        });
                        setSmartRecipientArea(derivedCourier.recipientArea);
                      }}
                      placeholder={locale === 'bn' ? 'বাড়ি ২৪, রোড ৭/এ, ধানমন্ডি' : 'House 24, Road 7/A, Dhanmondi'}
                      required
                    />
                    <Input
                      label={locale === 'bn' ? 'পরিচিত ল্যান্ডমার্ক (Landmark)' : 'Landmark (Optional)'}
                      value={smartLandmark}
                      onChange={(e) => setSmartLandmark(e.target.value)}
                      placeholder={locale === 'bn' ? 'সাত মসজিদ রোড ওভারব্রিজের পাশে' : 'Near Sat Masjid Road Overbridge'}
                    />
                  </div>
                </div>

                {/* Step 03: Visual Multi-Product Picker (with real photos) + Editable Cart */}
                <div className="space-y-4 pt-2 border-t border-border/80">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border/80">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-violet-100 text-violet-900 dark:bg-violet-950/70 dark:text-violet-300 font-mono text-xs font-bold">
                        03
                      </span>
                      <Package className="w-4 h-4 text-violet-700 dark:text-violet-400 shrink-0" aria-hidden="true" />
                      <div className="flex items-center gap-1.5 text-sm font-bold text-ink">
                        <span>{locale === 'bn' ? 'অর্ডারের পণ্যসমূহ (ছবিসহ)' : 'Order Items (Visual Catalog)'}</span>
                        <FunctionInfoBadge
                          locale={locale}
                          titleBn="ছবিসহ একাধিক পণ্য নির্বাচন ও এডিট"
                          termEn="Visual Multi-Item Cart"
                          explanationBn="নিচের ছবিসহ ক্যাটালগ থেকে সার্চ বা ক্যাটাগরি দিয়ে ১ ক্লিকে একাধিক পণ্য যোগ করুন। নির্বাচিত কার্টে সরাসরি ভ্যারিয়েন্ট বদলানো, পরিমাণ লেখা বা পণ্য বাদ দেওয়া যাবে। স্টক, ওজন, ডেলিভারি চার্জ, ডিসকাউন্ট ও লাভ সব লাইভ হিসাব হবে।"
                          explanationEn="Search or filter the visual catalog with real product photos and add multiple items in 1 click. Edit variants, type quantities, or remove items inline. Stock, weight, delivery, discount and margin recalculate live."
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 text-xs tabular-nums">
                      <span className="font-mono font-semibold text-violet-800 dark:text-violet-300">
                        {smartCartLines.length} {locale === 'bn' ? 'ধরন' : 'items'} · {smartCartLines.reduce((sum, line) => sum + line.quantity, 0)} {locale === 'bn' ? 'টি' : 'units'}
                      </span>
                      {smartCartLines.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSmartItems([])}
                          className="text-[11px] font-semibold text-rose-700 hover:underline dark:text-rose-400 cursor-pointer"
                        >
                          {locale === 'bn' ? 'কার্ট খালি করুন' : 'Clear cart'}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Visual Searchable Catalog Picker with Real Product/Variant Photos */}
                  <SmartCatalogProductPicker
                    locale={locale}
                    products={products}
                    categories={snapshot?.categories ?? []}
                    selectedQuantities={smartCartQtyMap}
                    onAddVariant={(productId, variantId, stockAvailable) => {
                      setSmartItems((current) =>
                        addSmartOrderCartItem(
                          current,
                          { productId, variantId, quantity: 1 },
                          stockAvailable,
                        ),
                      );
                    }}
                    onChangeQuantity={(variantId, nextQuantity, stockAvailable) => {
                      setSmartItems((current) =>
                        setSmartOrderCartItemQuantity(
                          current,
                          variantId,
                          nextQuantity,
                          stockAvailable,
                        ),
                      );
                    }}
                    onRemoveVariant={(variantId) => {
                      setSmartItems((current) =>
                        current.filter((item) => item.variantId !== variantId),
                      );
                    }}
                  />

                  {/* Selected Order Cart with Inline Variant Switch, Quantity Input & Remove */}
                  {smartCartLines.length > 0 ? (
                    <div className="space-y-2.5" aria-label={locale === 'bn' ? 'অর্ডারের পণ্য তালিকা' : 'Order item list'}>
                      <p className="text-xs font-semibold text-ink">
                        {locale === 'bn' ? 'নির্বাচিত পণ্যের তালিকা (এডিটযোগ্য)' : 'Selected Order Items (Editable)'}
                      </p>
                      {smartCartLines.map(({ product, variant, quantity }) => {
                        const siblingVariants = (product.variants ?? []).filter(
                          (v) => v.stockAvailable > 0 || v.variantId === variant.variantId,
                        );
                        const thumbUrl = resolveProductVariantImage(product, variant);
                        const maxQty = Math.min(100, Math.max(1, variant.stockAvailable));
                        return (
                          <div
                            key={variant.variantId}
                            className="flex flex-col gap-2.5 rounded-xl border border-emerald-900/15 dark:border-border bg-surface/50 p-3 shadow-[var(--shadow-xs)] sm:flex-row sm:items-center"
                          >
                            <div className="flex items-start gap-3 min-w-0 flex-1">
                              <img
                                src={thumbUrl}
                                onError={productImageFallback}
                                alt={locale === 'bn' ? product.nameBn : product.nameEn}
                                referrerPolicy="no-referrer"
                                className="h-14 w-14 shrink-0 rounded-lg border border-border bg-bg object-cover"
                                loading="lazy"
                              />
                              <div className="min-w-0 flex-1 space-y-1">
                                <p className="truncate text-xs font-bold text-ink">
                                  {locale === 'bn' ? product.nameBn : product.nameEn}
                                </p>
                                {siblingVariants.length > 1 && product.productId ? (
                                  <select
                                    aria-label={
                                      locale === 'bn'
                                        ? `${product.nameBn} ভ্যারিয়েন্ট পরিবর্তন`
                                        : `Switch ${product.nameEn} variant`
                                    }
                                    value={variant.variantId}
                                    onChange={(e) => {
                                      const nextVar = siblingVariants.find(
                                        (v) => v.variantId === e.target.value,
                                      );
                                      if (!nextVar || !product.productId) return;
                                      setSmartItems((current) =>
                                        switchSmartOrderCartVariant(
                                          current,
                                          variant.variantId,
                                          nextVar.variantId,
                                          product.productId!,
                                          nextVar.stockAvailable,
                                        ),
                                      );
                                    }}
                                    className="max-w-full rounded-lg border border-border bg-bg px-2 py-1 text-[11px] font-medium text-ink"
                                  >
                                    {siblingVariants.map((sv) => (
                                      <option key={sv.variantId} value={sv.variantId}>
                                        {locale === 'bn' ? sv.titleBn : sv.titleEn} · {formatPoishaToBdt(sv.salePricePoisha, locale)} ({locale === 'bn' ? 'স্টক' : 'Stock'} {sv.stockAvailable})
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <p className="truncate text-[11px] text-muted">
                                    {locale === 'bn' ? variant.titleBn : variant.titleEn} · {variant.publicSku}
                                  </p>
                                )}
                                <p className="text-[11px] text-muted tabular-nums">
                                  {locale === 'bn' ? 'একক মূল্য' : 'Unit'} {formatPoishaToBdt(variant.salePricePoisha, locale)} · {locale === 'bn' ? 'স্টক' : 'Stock'} {variant.stockAvailable} · {Math.round((variant.weightGrams || 500) * quantity)}g
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-2 sm:justify-end shrink-0">
                              <div className="flex items-center gap-0.5 rounded-xl border border-border bg-bg p-0.5">
                                <button
                                  type="button"
                                  aria-label={locale === 'bn' ? `${product.nameBn} পরিমাণ কমান` : `Decrease ${product.nameEn} quantity`}
                                  className="grid min-h-[44px] min-w-[44px] place-items-center rounded-lg text-ink hover:bg-emerald-50 hover:text-[#0c3527] dark:hover:bg-emerald-950/50 disabled:opacity-40 cursor-pointer"
                                  disabled={quantity <= 1}
                                  onClick={() =>
                                    setSmartItems((current) =>
                                      setSmartOrderCartItemQuantity(
                                        current,
                                        variant.variantId,
                                        quantity - 1,
                                        variant.stockAvailable,
                                      ),
                                    )
                                  }
                                >
                                  <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                                <input
                                  type="number"
                                  min={1}
                                  max={maxQty}
                                  aria-label={locale === 'bn' ? `${product.nameBn} পরিমাণ` : `${product.nameEn} quantity`}
                                  value={quantity}
                                  onChange={(e) => {
                                    const parsed = parseInt(e.target.value, 10);
                                    if (!Number.isNaN(parsed)) {
                                      setSmartItems((current) =>
                                        setSmartOrderCartItemQuantity(
                                          current,
                                          variant.variantId,
                                          parsed,
                                          variant.stockAvailable,
                                        ),
                                      );
                                    }
                                  }}
                                  className="w-11 bg-transparent text-center font-mono text-xs font-bold text-ink tabular-nums focus:outline-none"
                                />
                                <button
                                  type="button"
                                  aria-label={locale === 'bn' ? `${product.nameBn} পরিমাণ বাড়ান` : `Increase ${product.nameEn} quantity`}
                                  className="grid min-h-[44px] min-w-[44px] place-items-center rounded-lg text-ink hover:bg-emerald-50 hover:text-[#0c3527] dark:hover:bg-emerald-950/50 disabled:opacity-40 cursor-pointer"
                                  disabled={quantity >= maxQty}
                                  onClick={() =>
                                    setSmartItems((current) =>
                                      setSmartOrderCartItemQuantity(
                                        current,
                                        variant.variantId,
                                        quantity + 1,
                                        variant.stockAvailable,
                                      ),
                                    )
                                  }
                                >
                                  <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </div>

                              <span className="min-w-[64px] text-right font-mono text-xs font-bold text-[#0c3527] dark:text-emerald-300 tabular-nums">
                                {formatPoishaToBdt(variant.salePricePoisha * quantity, locale)}
                              </span>

                              <button
                                type="button"
                                aria-label={locale === 'bn' ? `${product.nameBn} সরান` : `Remove ${product.nameEn}`}
                                className="grid min-h-[44px] min-w-[44px] place-items-center rounded-lg text-muted hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/40 dark:hover:text-rose-300 cursor-pointer transition-colors"
                                onClick={() =>
                                  setSmartItems((current) =>
                                    current.filter((item) => item.variantId !== variant.variantId),
                                  )
                                }
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-violet-300/80 dark:border-violet-800/60 bg-violet-50/20 dark:bg-violet-950/15 p-4 text-center text-xs text-muted">
                      <p className="font-medium text-ink">
                        {locale === 'bn'
                          ? 'উপরের ছবিসহ ক্যাটালগ থেকে অন্তত ১টি পণ্য যোগ করুন।'
                          : 'Add at least 1 product from the visual catalog above.'}
                      </p>
                    </div>
                  )}
                  {smartCartHasStockIssue && (
                    <p role="alert" className="text-xs font-semibold text-danger">
                      {locale === 'bn'
                        ? 'একটি বা একাধিক পণ্যের পরিমাণ বর্তমান স্টকের বেশি।'
                        : 'One or more item quantities exceed available stock.'}
                    </p>
                  )}
                </div>

                {/* Step 04: Delivery, Payment, Discount & Notes */}
                <div className="space-y-4 pt-2 border-t border-border/80">
                  <div className="flex items-center gap-2.5 pb-2 border-b border-border/80">
                    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-300 font-mono text-xs font-bold">
                      04
                    </span>
                    <ShieldCheck className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" aria-hidden="true" />
                    <h2 className="text-sm font-bold text-ink">
                      {locale === 'bn' ? 'ডেলিভারি, পেমেন্ট, ডিসকাউন্ট ও নোট' : 'Delivery, Payment, Discount & Notes'}
                    </h2>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="space-y-1.5">
                      <label htmlFor="smart-order-delivery-method" className="block text-sm font-medium text-ink">
                        {locale === 'bn' ? 'ডেলিভারি মাধ্যম' : 'Delivery Method'}
                      </label>
                      <select
                        id="smart-order-delivery-method"
                        aria-label={uiText("Delivery method", locale)}
                        value={smartDeliveryMethod}
                        onChange={(e) =>
                          setSmartDeliveryMethod(
                            e.target.value as 'courier' | 'post_office'
                          )
                        }
                        className="w-full min-h-[44px] px-3 py-2 text-base md:text-sm bg-bg text-ink border border-border rounded-[var(--radius-md)]"
                      >
                        <option value="courier">{locale === 'bn' ? 'কুরিয়ার হোম ডেলিভারি' : 'Courier Home Delivery'}</option>
                        <option value="post_office">
                          {locale === 'bn' ? 'বাংলাদেশ ডাক বিভাগ (BD Post)' : 'Bangladesh Post Office (BD Post)'}
                        </option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="smart-order-payment-method" className="block text-sm font-medium text-ink">
                        {locale === 'bn' ? 'পেমেন্ট মাধ্যম' : 'Payment Method'}
                      </label>
                      <select
                        id="smart-order-payment-method"
                        aria-label={uiText("Payment method", locale)}
                        value={smartPaymentMethod}
                        onChange={(e) => {
                          const nextMethod = e.target.value as 'cod' | 'bkash_manual';
                          setSmartPaymentMethod(nextMethod);
                          if (nextMethod !== 'bkash_manual') {
                            setSmartTrxId('');
                            setSmartSenderPhone('');
                            setSmartAdvanceTaka('');
                          } else if (!smartAdvanceTaka && smartDeliveryCalc.finalChargePoisha > 0) {
                            setSmartAdvanceTaka(String(smartDeliveryCalc.finalChargePoisha / 100));
                          }
                        }}
                        className="w-full min-h-[44px] px-3 py-2 text-base md:text-sm bg-bg text-ink border border-border rounded-[var(--radius-md)]"
                      >
                        <option value="cod">{locale === 'bn' ? 'ক্যাশ অন ডেলিভারি (COD)' : 'Cash on Delivery (COD)'}</option>
                        <option value="bkash_manual">
                          {locale === 'bn' ? 'বিকাশ সেন্ড মানি (Manual TrxID)' : 'bKash Send Money (Manual TrxID)'}
                        </option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="smart-order-item-type" className="block text-sm font-medium text-ink">
                        {locale === 'bn' ? 'পার্সেল ধরন' : 'Parcel Type'}
                      </label>
                      <select
                        id="smart-order-item-type"
                        value={smartPathaoItemType}
                        onChange={(e) =>
                          setSmartPathaoItemType(
                            e.target.value as 'parcel' | 'document' | 'fragile',
                          )
                        }
                        className="w-full min-h-[44px] px-3 py-2 text-base md:text-sm bg-bg text-ink border border-border rounded-[var(--radius-md)]"
                      >
                        <option value="parcel">{locale === 'bn' ? 'সাধারণ পার্সেল' : 'Parcel'}</option>
                        <option value="fragile">{locale === 'bn' ? 'ভঙ্গুর (Fragile)' : 'Fragile'}</option>
                        <option value="document">{locale === 'bn' ? 'ডকুমেন্ট' : 'Document'}</option>
                      </select>
                    </div>
                  </div>

                  {/* Promo Code & Manual Discount (Server-validated against Platform Margin & Role Cap) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-amber-700/20 dark:border-amber-800/50 bg-amber-50/35 dark:bg-amber-950/20 p-3.5">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="smart-order-promo-code"
                        className="flex items-center gap-1.5 text-xs font-semibold text-ink"
                      >
                        <Tag className="h-3.5 w-3.5 text-amber-700 dark:text-amber-300" aria-hidden="true" />
                        <span>{locale === 'bn' ? 'প্রোমো কোড (ঐচ্ছিক)' : 'Promo Code (Optional)'}</span>
                      </label>
                      <select
                        id="smart-order-promo-code"
                        value={smartPromoCode}
                        onChange={(e) => setSmartPromoCode(e.target.value)}
                        className="w-full min-h-[44px] px-3 py-2 text-base md:text-sm bg-bg text-ink border border-border rounded-[var(--radius-md)]"
                      >
                        <option value="">
                          {locale === 'bn' ? '— প্রোমো কোড নেই —' : '— No promo code —'}
                        </option>
                        {smartActivePromos.map((p) => (
                          <option key={p.code} value={p.code}>
                            {p.code} (
                            {p.discountType === 'fixed_poisha'
                              ? formatPoishaToBdt(p.discountValue, locale)
                              : `${(p.discountValue / 100).toFixed(0)}%`}
                            )
                          </option>
                        ))}
                      </select>
                      {smartPromoCode && smartPromoEval && !smartPromoEval.valid && (
                        <p className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                          {smartPromoEval.reasonBn}
                        </p>
                      )}
                      {smartPromoDiscountPoisha > 0 && (
                        <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          {locale === 'bn'
                            ? `প্রোমো ছাড়: -${formatPoishaToBdt(smartPromoDiscountPoisha, locale)}`
                            : `Promo applied: -${formatPoishaToBdt(smartPromoDiscountPoisha, locale)}`}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1">
                      <Input
                        label={locale === 'bn' ? 'ম্যানুয়াল ডিসকাউন্ট (৳, ঐচ্ছিক)' : 'Manual Discount (৳, Optional)'}
                        type="text"
                        inputMode="decimal"
                        value={smartCustomDiscountTaka}
                        onChange={(e) => setSmartCustomDiscountTaka(e.target.value)}
                        placeholder={locale === 'bn' ? 'যেমন: ৫০ বা 50' : 'e.g. 50'}
                      />
                      {smartCustomDiscountInvalid ? (
                        <p role="alert" className="text-[11px] font-semibold text-rose-700 dark:text-rose-400">
                          {locale === 'bn'
                            ? 'সঠিক অঙ্ক লিখুন (যেমন: ৫০ বা 50)।'
                            : 'Enter a valid non-negative number (e.g. 50).'}
                        </p>
                      ) : smartCustomDiscountExceedsRoleCap ? (
                        <p role="alert" className="text-[11px] font-semibold text-rose-700 dark:text-rose-400 tabular-nums">
                          {locale === 'bn'
                            ? `রোল সীমা অতিক্রান্ত (${smartActorMaxDiscountPctLabel}%): সর্বোচ্চ অতিরিক্ত ছাড় ${formatPoishaToBdt(smartRemainingRoleForManualPoisha, locale)}`
                            : `Exceeds role cap (${smartActorMaxDiscountPctLabel}%): max extra discount ${formatPoishaToBdt(smartRemainingRoleForManualPoisha, locale)}`}
                        </p>
                      ) : smartCustomDiscountExceedsMargin ? (
                        <p role="alert" className="text-[11px] font-semibold text-rose-700 dark:text-rose-400 tabular-nums">
                          {locale === 'bn'
                            ? `সর্বোচ্চ অনুমোদিত মার্জিন ছাড়: ${formatPoishaToBdt(smartRemainingMarginForManualPoisha, locale)}`
                            : `Max margin discount available: ${formatPoishaToBdt(smartRemainingMarginForManualPoisha, locale)}`}
                        </p>
                      ) : (
                        <p className="text-[11px] text-muted tabular-nums">
                          {locale === 'bn'
                            ? `সর্বোচ্চ অনুমোদিত ছাড়: ${formatPoishaToBdt(smartEffectiveRemainingManualPoisha, locale)} (রোল সীমা ${smartActorMaxDiscountPctLabel}% · ভেন্ডর প্রাপ্য সুরক্ষিত)।`
                            : `Max allowed extra: ${formatPoishaToBdt(smartEffectiveRemainingManualPoisha, locale)} (role cap ${smartActorMaxDiscountPctLabel}% · vendor payable protected).`}
                        </p>
                      )}
                    </div>
                  </div>

                  {smartPaymentMethod === 'bkash_manual' && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 rounded-xl border border-rose-300/70 dark:border-rose-800/60 bg-rose-50/45 dark:bg-rose-950/25 p-3.5">
                      <div className="space-y-1">
                        <Input
                          label={locale === 'bn' ? 'বিকাশ TrxID *' : 'bKash TrxID *'}
                          value={smartTrxId}
                          onChange={(e) => setSmartTrxId(e.target.value.toUpperCase())}
                          placeholder="BK98234XZA"
                          required
                        />
                        {smartDuplicateBkashTrx && (
                          <p
                            role="alert"
                            className="text-[11px] font-semibold text-rose-700 dark:text-rose-400"
                          >
                            {locale === 'bn'
                              ? `ডুপ্লিকেট বিকাশ TrxID: "${smartDuplicateBkashTrx.trxId}" ইতোমধ্যে অর্ডার ${smartDuplicateBkashTrx.conflictOrderNo}-এ ব্যবহৃত হয়েছে।`
                              : `Duplicate bKash TrxID: "${smartDuplicateBkashTrx.trxId}" is already used on order ${smartDuplicateBkashTrx.conflictOrderNo}.`}
                          </p>
                        )}
                      </div>
                      <div className="space-y-1">
                        <Input
                          label={locale === 'bn' ? 'বিকাশ সেন্ডার নম্বর (ঐচ্ছিক)' : 'bKash Sender Phone (Optional)'}
                          type="tel"
                          value={smartSenderPhone}
                          onChange={(e) => setSmartSenderPhone(e.target.value)}
                          placeholder="017XXXXXXXX"
                        />
                        {smartSenderPhoneInvalid && (
                          <p role="alert" className="text-[11px] font-semibold text-rose-700 dark:text-rose-400">
                            {locale === 'bn'
                              ? 'সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন।'
                              : 'Enter a valid 11-digit BD number.'}
                          </p>
                        )}
                      </div>
                      <Input
                        label={
                          locale === 'bn'
                            ? 'দাবিকৃত অগ্রিম (৳, ঐচ্ছিক)'
                            : 'Claimed Advance (৳, optional)'
                        }
                        type="text"
                        inputMode="decimal"
                        value={smartAdvanceTaka}
                        onChange={(e) => setSmartAdvanceTaka(e.target.value)}
                        placeholder={
                          smartDeliveryCalc.finalChargePoisha > 0
                            ? String(smartDeliveryCalc.finalChargePoisha / 100)
                            : String(Math.floor(smartTotalPayablePoisha / 100))
                        }
                      />
                    </div>
                  )}

                  {/* Customer Note, Special Courier Instruction & Internal Staff Note */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Input
                      label={locale === 'bn' ? 'গ্রাহকের নোট (ইনভয়েসে দেখাবে)' : 'Customer Note (Shown on Invoice)'}
                      value={smartCustomerNote}
                      onChange={(e) => setSmartCustomerNote(e.target.value)}
                      placeholder={locale === 'bn' ? 'যেমন: বিকেল ৫টার পরে কল দিয়ে ডেলিভারি দেবেন' : 'e.g. Please call before delivery after 5 PM'}
                    />
                    <Input
                      label={locale === 'bn' ? 'কুরিয়ার নির্দেশনা (Special Instruction)' : 'Courier Instruction (Optional)'}
                      value={smartSpecialInstruction}
                      onChange={(e) => setSmartSpecialInstruction(e.target.value)}
                      placeholder={locale === 'bn' ? 'যেমন: কাঁচের জার, সাবধানে হ্যান্ডেল করুন' : 'e.g. Fragile glass jar, handle with care'}
                    />
                  </div>

                  <div>
                    <Input
                      label={locale === 'bn' ? 'ইন্টারনাল স্টাফ নোট (শুধু টিমের জন্য)' : 'Internal Staff Note (Team Only)'}
                      value={smartStaffNote}
                      onChange={(e) => setSmartStaffNote(e.target.value)}
                      placeholder={locale === 'bn' ? 'দ্রুত প্যাকিং প্রয়োজন' : 'Urgent dispatch requested'}
                    />
                  </div>
                </div>
              </Card>

              {/* Right: Sticky Live Profit-at-Entry, Address Quality & Confirm Box */}
              <Card
                surface="bg"
                padding="none"
                className="lg:col-span-5 lg:sticky lg:top-20 overflow-hidden rounded-2xl border-emerald-900/20 dark:border-emerald-700/40 shadow-[var(--shadow-sm)]"
              >
                {/* Signature Botanical Emerald Summary Header */}
                <div className="bg-gradient-to-r from-[#0c3527] to-[#166534] px-5 py-4 text-white flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-white leading-snug">
                      {locale === 'bn'
                        ? 'স্মার্ট অর্ডার প্রিভিউ ও হিসাব (Poisha Exact)'
                        : 'Smart Order Preview & Breakdown (Exact Poisha)'}
                    </h2>
                    <p className="text-[11px] text-emerald-100/90 mt-0.5">
                      {locale === 'bn'
                        ? 'লাইভ ওজন, ডিসকাউন্ট, ডেলিভারি ও লাভ বিশ্লেষণ'
                        : 'Live weight, discount, delivery & margin breakdown'}
                    </p>
                  </div>
                  <FunctionInfoBadge
                    tone="inverted"
                    locale={locale}
                    titleBn="পয়সা-নিখুঁত অর্ডার ও লাভ হিসাব"
                    termEn="Poisha Exact Math"
                    explanationBn="সব হিসাব পূর্ণ সংখ্যা পয়সায় (১ টাকা = ১০০ পয়সা) হয় যাতে কোনো দশমিক গড়মিল না থাকে। মোট প্রদেয় = পণ্য সাবটোটাল − ডিসকাউন্ট + ডেলিভারি চার্জ।"
                    explanationEn="All calculations run in exact integer Poisha (1 BDT = 100 Poisha) with zero floating-point drift. Total Payable = Subtotal − Discount + Delivery."
                    formula="Net Profit = Subtotal − Discount − COGS − Commission − Delivery Subsidy"
                  />
                </div>

                <div className="p-5 space-y-4">
                  {/* Address Quality Meter */}
                  <div className="rounded-xl border border-border bg-surface/60 p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-ink">
                        {locale === 'bn' ? 'ঠিকানা কোয়ালিটি স্কোর:' : 'Address Quality Score:'}
                      </span>
                      <Badge
                        status={
                          smartAddrQuality.score >= 70 ? 'success' : 'warning'
                        }
                      >
                        {smartAddrQuality.score}%
                      </Badge>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-border/80">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          smartAddrQuality.score >= 70
                            ? 'bg-emerald-600'
                            : smartAddrQuality.score >= 40
                              ? 'bg-amber-500'
                              : 'bg-rose-600'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(0, smartAddrQuality.score))}%` }}
                      />
                    </div>
                  </div>

                  {/* Order Totals Breakdown */}
                  <div className="space-y-2.5 text-xs tabular-nums">
                    <div className="flex items-center justify-between">
                      <span className="text-muted">{locale === 'bn' ? 'পণ্যের সাবটোটাল:' : 'Product Subtotal:'}</span>
                      <span className="font-mono font-bold text-ink">
                        {formatPoishaToBdt(smartLineSubtotalPoisha, locale)}
                      </span>
                    </div>
                    {smartCombinedDiscountPoisha > 0 && (
                      <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400">
                        <span>{locale === 'bn' ? 'মোট ডিসকাউন্ট:' : 'Total Discount:'}</span>
                        <span className="font-mono font-bold">
                          -{formatPoishaToBdt(smartCombinedDiscountPoisha, locale)}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <span className="text-muted">{locale === 'bn' ? 'মোট ওজন:' : 'Combined weight:'}</span>
                      <span className="font-mono font-semibold text-ink">{(smartLineWeightGrams / 1000).toFixed(2)} kg</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted">
                        {locale === 'bn'
                          ? `ডেলিভারি চার্জ (${smartDistrict.name_bn}):`
                          : `Delivery Charge (${smartDistrict.name_en}):`}
                      </span>
                      <span
                        className={`font-mono font-bold ${
                          smartDeliveryCalc.isFreeDeliveryApplied
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-ink'
                        }`}
                      >
                        {smartDeliveryCalc.isFreeDeliveryApplied
                          ? (locale === 'bn' ? 'ফ্রি ডেলিভারি' : 'Free Delivery')
                          : formatPoishaToBdt(
                              smartDeliveryCalc.finalChargePoisha,
                              locale
                            )}
                      </span>
                    </div>

                    {smartFreeDeliveryRemainingPoisha > 0 && (
                      <div className="rounded-lg border border-emerald-700/20 bg-emerald-50/55 dark:border-emerald-800/50 dark:bg-emerald-950/30 px-3 py-2 text-[11px] font-medium text-[#0c3527] dark:text-emerald-200 tabular-nums">
                        {locale === 'bn'
                          ? `আর ${formatPoishaToBdt(smartFreeDeliveryRemainingPoisha, locale)} এর পণ্য যোগ করলে ফ্রি ডেলিভারি পাওয়া যাবে।`
                          : `Add ${formatPoishaToBdt(smartFreeDeliveryRemainingPoisha, locale)} more to unlock Free Delivery.`}
                      </div>
                    )}

                    <div className="flex items-center justify-between rounded-xl border border-emerald-700/20 dark:border-emerald-700/50 bg-emerald-50/75 dark:bg-emerald-950/40 px-3.5 py-3 text-sm font-bold text-[#0c3527] dark:text-emerald-100">
                      <span>{locale === 'bn' ? 'গ্রাহকের মোট প্রদেয়:' : 'Total Payable:'}</span>
                      <span className="font-mono text-base">
                        {formatPoishaToBdt(smartTotalPayablePoisha, locale)}
                      </span>
                    </div>

                    {smartPaymentMethod === 'bkash_manual' && smartPreviewAdvancePoisha > 0 && (
                      <div className="space-y-1.5 rounded-xl border border-border bg-surface/50 px-3.5 py-2.5">
                        <div className="flex items-center justify-between text-rose-700 dark:text-rose-300">
                          <span>{locale === 'bn' ? 'বিকাশ অগ্রিম (যাচাই সাপেক্ষে):' : 'bKash Advance (pending verify):'}</span>
                          <span className="font-mono font-semibold">
                            -{formatPoishaToBdt(smartPreviewAdvancePoisha, locale)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between font-bold text-ink">
                          <span>{locale === 'bn' ? 'সম্ভাব্য COD বাকি:' : 'Est. COD Collectable:'}</span>
                          <span className="font-mono">
                            {formatPoishaToBdt(smartEstimatedCodPoisha, locale)}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Profit-at-Entry (Visible ONLY to Super Admin) */}
                  {isSuperAdmin && (
                    <div className="overflow-hidden rounded-xl border border-amber-700/20 dark:border-amber-800/50 bg-bg shadow-[var(--shadow-xs)] text-xs tabular-nums">
                      <div className="flex items-center gap-2 border-b border-amber-700/15 dark:border-amber-800/40 bg-amber-50/65 dark:bg-amber-950/30 px-3.5 py-2.5">
                        <TrendingUp className="w-3.5 h-3.5 text-amber-800 dark:text-amber-300 shrink-0" aria-hidden="true" />
                        <p className="font-bold text-amber-950 dark:text-amber-200">
                          {locale === 'bn'
                            ? 'Profit-at-Entry (সুপার অ্যাডমিন প্রিভিউ):'
                            : 'Profit-at-Entry (Super Admin Only):'}
                        </p>
                      </div>
                      <div className="p-3.5 space-y-1.5">
                        <div className="flex justify-between text-muted">
                          <span>{locale === 'bn' ? 'সাপ্লায়ার প্রদেয় (Payable):' : 'Supplier Payable:'}</span>
                          <span className="font-mono text-ink/90">
                            -{formatPoishaToBdt(smartSupplierPayablePoisha, locale)}
                          </span>
                        </div>
                        {smartCombinedDiscountPoisha > 0 && (
                          <div className="flex justify-between text-muted">
                            <span>{locale === 'bn' ? 'প্রোমো/ম্যানুয়াল ডিসকাউন্ট:' : 'Promo/Manual Discount:'}</span>
                            <span className="font-mono text-ink/90">
                              -{formatPoishaToBdt(smartCombinedDiscountPoisha, locale)}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between text-muted">
                          <span>{locale === 'bn' ? 'প্যাকেজিং ও ডেলিভারি ভর্তুকি:' : 'Packaging & Subsidy:'}</span>
                          <span className="font-mono text-ink/90">
                            -
                            {formatPoishaToBdt(
                              (snapshot?.siteSettings?.defaultPackagingCostPoisha ?? 0) +
                                smartDeliverySubsidyPoisha,
                              locale
                            )}
                          </span>
                        </div>
                        <div className="flex justify-between text-muted">
                          <span>{locale === 'bn' ? '১% COD চার্জ (আনুমানিক):' : 'Est. COD Fee (1%):'}</span>
                          <span className="font-mono text-ink/90">
                            -{formatPoishaToBdt(smartCodFeePoisha, locale)}
                          </span>
                        </div>
                        <div
                          className={`mt-2 flex items-center justify-between rounded-lg border px-3 py-2 font-bold ${
                            smartEstimatedProfitPoisha < 0
                              ? 'border-rose-300/80 bg-rose-50/80 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                              : 'border-emerald-300/80 bg-emerald-50/80 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                          }`}
                        >
                          <span>{locale === 'bn' ? 'আনুমানিক নেট লাভ:' : 'Estimated Net Profit:'}</span>
                          <span className="font-mono">
                            {formatPoishaToBdt(smartEstimatedProfitPoisha, locale)}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}

                  {smartCartHasWeightIssue && (
                    <p role="alert" className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-2.5 text-xs font-semibold text-amber-900 dark:text-amber-200">
                      {locale === 'bn' ? 'মোট ওজন ১০০ গ্রাম–৫০ কেজির মধ্যে রাখুন।' : 'Combined weight must be between 100 g and 50 kg.'}
                    </p>
                  )}
                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    disabled={
                      smartSubmitting ||
                      smartCartLines.length === 0 ||
                      smartCartHasMissingItems ||
                      smartCartHasStockIssue ||
                      smartCartHasWeightIssue ||
                      smartCustomDiscountInvalid ||
                      smartCustomDiscountExceedsMargin ||
                      smartCustomDiscountExceedsRoleCap ||
                      Boolean(smartDuplicateBkashTrx) ||
                      smartSenderPhoneInvalid
                    }
                    className="w-full !bg-gradient-to-r !from-[#0c3527] !to-[#16834a] !border-[#0c3527] !text-white hover:!from-[#124835] hover:!to-[#15803d] shadow-sm"
                  >
                    {smartSubmitting
                      ? (locale === 'bn' ? 'অর্ডার তৈরি হচ্ছে...' : 'Creating Order...')
                      : (locale === 'bn' ? 'স্মার্ট অর্ডার সাবমিট করুন' : 'Submit Smart Order')}
                  </Button>
                  <p className="text-center text-[11px] text-muted">
                    {locale === 'bn'
                      ? 'দ্রুত সাবমিট করতে Ctrl + Enter চাপুন'
                      : 'Tip: Press Ctrl + Enter to submit quickly'}
                  </p>
                </div>
              </Card>
            </form>

            {/* Quick Connected Recent Orders List right underneath for 1-click Edit / Copy / Cancel */}
            <SmartRecentOrdersPanel
              locale={locale}
              isSuperAdmin={isSuperAdmin}
              orders={orders}
              products={products}
              pendingOrderNos={pendingActionOrderNos}
              onEditOrder={(ord) => openOrderDetailsSheet(ord, 'top')}
              onDuplicateOrder={duplicateOrderToSmartEntry}
              onPrintOrder={(orderNo) => setPrintPreviewOrderNo(orderNo)}
              onCancelOrder={async (orderNo) => {
                await executeGridAction({
                  orderNos: [orderNo],
                  actionType: 'update_status',
                  newStatus: 'cancelled',
                });
              }}
              onOpenOrdersTable={(orderNo) => {
                openOrderQueue('ALL');
                if (orderNo) {
                  setOrderSearch(orderNo);
                  triggerFocusHighlight('order', orderNo);
                }
              }}
            />
            </>
            )}
          </section>
        )}

        {/* ==================================================================
            TAB 4: USERS, FORCED 2FA, CUSTOM ROLES & IMMUTABLE AUDIT LOG
           ================================================================== */}
        {/* ==================================================================
            TAB 4: USERS, OPTIONAL 2FA & GRANULAR RBAC MATRIX
           ================================================================== */}
        {activeTab === 'users_and_rbac' && (
          <div data-focus-target={focusTargetAttr('section', 'security-rbac')}>
          <React.Suspense fallback={<div className="p-6 text-xs text-muted">{locale === 'bn' ? 'লোড হচ্ছে…' : 'Loading…'}</div>}>
          <UsersRbacPanel
            locale={locale}
            isSuperAdmin={isSuperAdmin}
            personalSecurity={
              <div className="space-y-3">
                {!currentUser.email && (
                  <div
                    role="status"
                    className="rounded-[var(--radius-md)] border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs font-medium text-amber-900 dark:text-amber-200"
                  >
                    {locale === 'bn'
                      ? 'আপনার অ্যাডমিন অ্যাকাউন্টে রিকভারি ইমেইল যুক্ত নেই। পাসওয়ার্ড ভুলে গেলে নিজে রিসেট করার জন্য নিচে সচল ইমেইল সংরক্ষণ করুন।'
                      : 'No recovery email is saved on your admin account. Save a valid email below so you can use self-service password reset.'}
                  </div>
                )}
                <AccountSecurity
                  locale={locale}
                  mode="staff"
                  defaultOpen
                  csrfKey="bg_admin_csrf_token"
                  accountLabel={`@${currentUser.username} · ${roleDisplayName(currentUser.roleSlug, locale, snapshot.activeRole)}`}
                  initialDisplayNameBn={currentUser.displayNameBn}
                  initialDisplayNameEn={currentUser.displayNameEn}
                  initialEmail={currentUser.email ?? ''}
                  initialPhone={currentUser.phone ?? ''}
                  initialTotpActive={Boolean((currentUser.require2fa && currentUser.totpEnrolled) || authTwoFactorActive)}
                  isBypassSession={isBypassSession}
                  onProfileUpdated={fetchWorkspace}
                  onSecurityChanged={async ({ csrfToken }) => {
                    if (csrfToken && typeof window !== 'undefined') {
                      window.sessionStorage.setItem('bg_admin_csrf_token', csrfToken);
                    }
                    await syncAuthState();
                    await fetchWorkspace();
                  }}
                />
              </div>
            }
            currentUserId={currentUser.userId}
            currentUserRequiresTotp={Boolean(currentUser.require2fa && currentUser.totpEnrolled)}
            activeRole={snapshot.activeRole}
            users={snapshot.users ?? []}
            roles={snapshot.roles ?? []}
            auditLogs={snapshot.auditLogs ?? []}
            createdTempCredentials={createdTempCredentials}
            onCreatedTempCredentialsChange={setCreatedTempCredentials}
            onOpenSecurityReset={(target) => {
              setCreatedTempCredentials(null);
              setSecurityResetTotp('');
              setSecurityResetNewPass('');
              setSecurityResetMustChange(false);
              setSecurityResetShowPass(false);
              setSecurityResetModal(target);
            }}
            onActionFeedback={setActionFeedback}
            onRefreshWorkspace={fetchWorkspace}
          />
          </React.Suspense>
          </div>
        )}

        {/* ==================================================================
            TAB 5: PHASE 4B — A4 ORDER PRINT ENGINE (MODULE B & O)
           ================================================================== */}
        {activeTab === 'print_engine' && snapshot.printConfig && (
          <React.Suspense fallback={<div className="p-6 text-xs text-muted">{locale === 'bn' ? 'লোড হচ্ছে…' : 'Loading…'}</div>}>
          <PrintEnginePanel
            locale={locale}
            isSuperAdmin={isSuperAdmin}
            isVendor={isVendor}
            availableOrderNos={orders.map((o) => o.orderNo!).filter(Boolean)}
            initialSelectedOrderNos={selectedOrderNos}
            initialPrintConfig={snapshot.printConfig}
            initialPrintDesign={snapshot.printConfigV2}
            initialCourierConfigs={snapshot.courierConfigs}
            siteSettings={siteSettings}
            onRefreshWorkspace={fetchWorkspace}
            onOpenOrder={(orderNo) => setDetailsSheetState({ orderNo, initialFocus: 'top' })}
          />
          </React.Suspense>
        )}

        {/* ==================================================================
            TAB 6: PHASE 4B — COURIER 360, BATCH MANIFEST & 64-DISTRICT RATES
           ================================================================== */}
        {activeTab === 'courier_360' &&
          !isVendor &&
          snapshot.courier360 && (
            <React.Suspense fallback={<div className="p-6 text-xs text-muted">{locale === 'bn' ? 'লোড হচ্ছে…' : 'Loading…'}</div>}>
            <Courier360AndRatesPanel
              locale={locale}
              isSuperAdmin={isSuperAdmin}
              isVendor={isVendor}
              manualCourierParcels={snapshot.manualCourierParcels ?? []}
              courierAccountsSummary={snapshot.courierAccountsSummary ?? null}
              pickupBatches={snapshot.pickupBatches ?? []}
              remittanceLedger={snapshot.remittanceLedger ?? []}
              courierClaims={snapshot.courierClaims ?? []}
              districtRates={snapshot.districtRates ?? []}
              orders={orders}
              onOpenOrder={(orderNo) => setDetailsSheetState({ orderNo, initialFocus: 'courier' })}
              products={products.flatMap((product) => product.productId ? [{ productId: product.productId, variants: (product.variants ?? []).map((variant) => ({ variantId: variant.variantId, weightGrams: variant.weightGrams })) }] : [])}
              siteSettings={siteSettings}
              initialTab={courierInitialTab?.tab}
              initialTabNonce={courierInitialTab?.nonce}
              onRefreshWorkspace={fetchWorkspace}
            />
            </React.Suspense>
          )}

        {/* ==================================================================
            TAB: UNIFIED 'ভেন্ডরস' DASHBOARD (Overview, Cards, Payouts, QC & Bulk)
           ================================================================== */}
        {activeTab === 'vendors' && !isVendor && (isSuperAdmin || Boolean(snapshot.vendorEscrow)) && (
          <React.Suspense fallback={<div role="status" className="p-6 text-xs text-muted">{locale === 'bn' ? 'লোড হচ্ছে…' : 'Loading vendors…'}</div>}>
          <VendorsUnifiedPanel
            locale={locale}
            isSuperAdmin={isSuperAdmin}
            currentUserRequiresTotp={Boolean(currentUser.require2fa || currentUser.totpEnrolled)}
            initialSubTab={vendorsSubTab}
            initialPayoutSubTab={payoutsSubTab}
            initialPayoutVendorFilter={payoutsVendorFilter}
            initialPayoutStatusFilter={payoutsStatusFilter}
            initialPayoutOpenCreateMode={payoutsOpenCreateMode}
            focusedVendorId={focusedVendorId}
            initialStatusFilter={vendorsStatusFilter}
            initialApprovalFilter={vendorsApprovalFilter}
            vendorsEscrow={snapshot.vendorEscrow?.vendors ?? []}
            ledgerEntries={snapshot.vendorEscrow?.ledgerEntries ?? []}
            lockedEscrowDiagnostics={snapshot.vendorEscrow?.lockedEscrowDiagnostics ?? null}
            payoutRequests={snapshot.vendorEscrow?.payoutRequests ?? []}
            returnResolutions={snapshot.vendorEscrow?.returnResolutions ?? []}
            manualCourierParcels={snapshot.manualCourierParcels ?? []}
            product360={snapshot.product360 ?? []}
            stockIntakeVariants={stockIntakeOptions}
            orders={orders as unknown as Array<Partial<OrderGridRowDTO>>}
            phase7Overview={snapshot.phase7Overview ?? null}
            vendorScorecards={snapshot.phase6Overview?.vendorScorecards ?? []}
            openSupportCount={
              (snapshot.vendorSupportTickets ?? []).filter((tkt) => tkt.status === 'open').length
            }
            pendingKycCount={(snapshot.pendingVendorKycDocs ?? []).length}
            onRefreshWorkspace={fetchWorkspace}
            onNotify={(msg, tone) =>
              setActionFeedback({ type: tone ?? 'success', text: msg })
            }
            onOpenOrderDetails={(orderNo) =>
              setDetailsSheetState({ orderNo, initialFocus: 'top' })
            }
            onOpenProductStudio={() => setActiveTab('product_studio')}
            onOpenVendorInbox={() => {
              setMessagingSubTab('vendor');
              setActiveTab('messaging_hub');
            }}
            onClearFocusedVendor={() => {
              setFocusedVendorId(null);
              setVendorsStatusFilter('all');
            }}
            onConsumeDeepLink={() => setPayoutsOpenCreateMode(null)}
          />
          </React.Suspense>
        )}

        {/* ==================================================================
            TAB: PRODUCT & CATEGORY STUDIO (CRUD, 3-TIER PRICING, REVIEWS & LINKAGE)
           ================================================================== */}
        {activeTab === 'product_studio' && (
          <React.Suspense fallback={<div className="p-6 text-xs text-muted">{locale === 'bn' ? 'লোড হচ্ছে…' : 'Loading…'}</div>}>
          <ProductManagementStudioPanel
            products={(snapshot.products || []) as InternalProductRecord[]}
            categories={snapshot.categories || []}
            vendors={
              snapshot.vendors ||
              snapshot.vendorEscrow?.vendors.map((v) => v.profile) ||
              []
            }
            orders={orders}
            districtRates={snapshot.districtRates}
             moderatedReviews={catalogReviews}
             canModerateReviews={canModerateReviews}
             initialTab={
               productStudioStockView === 'reviews'
                 ? 'reviews'
                 : productStudioStockView !== 'all' || focusedProductId
                 ? 'products'
                 : undefined
             }
             initialStockAlertFilter={
               productStudioStockView === 'stock' ||
               productStudioStockView === 'low_stock' ||
               productStudioStockView === 'out_of_stock'
             }
             initialStockMode={
               productStudioStockView === 'low_stock' || productStudioStockView === 'out_of_stock'
                 ? productStudioStockView
                 : undefined
             }
             initialStatusFilter={productStudioStockView === 'drafts' ? 'draft' : undefined}
             focusedProductId={focusedProductId}
             focusedVariantId={focusedVariantId}
             deepLinkNonce={productStudioViewNonce}
             onConsumeDeepLink={() => {
               setFocusedProductId(null);
               setFocusedVariantId(null);
             }}
            onOpenDestination={openDashboardDestination}
            onRefresh={fetchWorkspace}
            currentUserId={currentUser.userId}
            userRole={currentUser.roleSlug}
            locale={locale}
          />
          </React.Suspense>
        )}

        {/* ==================================================================
            TAB: FINANCE, MONEY MAP, ACCOUNTING, VAT & PROMOS
           ================================================================== */}
        {activeTab === 'finance_product360' && canOpenFinance && (
          <React.Suspense fallback={<div className="p-6 text-xs text-muted">{locale === 'bn' ? 'লোড হচ্ছে…' : 'Loading…'}</div>}>
          <FinanceProduct360AndExpensesPanel
            locale={locale}
            isSuperAdmin={isSuperAdmin}
            isVendor={isVendor}
            roleSlug={currentUser.roleSlug}
            initialTab={dashboardEntry?.kind === 'finance' ? dashboardEntry.view : undefined}
            product360={snapshot.product360 ?? []}
            stockVariantOptions={stockIntakeOptions}
            moneyMapPnl={snapshot.moneyMapPnl ?? null}
            expenses={snapshot.expenses ?? []}
            promoCodes={snapshot.promoCodes ?? []}
            flashCampaigns={snapshot.phase7Overview?.flashCampaigns ?? []}
            flashCampaignsEnabled={snapshot.phase7Overview?.flashCampaignsEnabled ?? false}
            executiveAccounting={snapshot.phase7Overview?.executiveAccounting ?? null}
            vatOnMarginBps={
              snapshot.siteSettings?.vatOnMarginBps ??
              snapshot.phase7Overview?.executiveAccounting?.vatOnMarginBps ??
              500
            }
            customerRefunds={snapshot.phase7Overview?.customerRefunds ?? []}
            availableOrderNos={orders.map((o) => o.orderNo!).filter(Boolean)}
            onRefreshWorkspace={fetchWorkspace}
          />
          </React.Suspense>
        )}

        {/* ==================================================================
            TAB: CRM & CONTACTS (Unified Directory, Cart Recovery & Blacklist)
           ================================================================== */}
        {activeTab === 'crm_contacts' && !isVendor && (
          <React.Suspense fallback={<div className="p-6 text-xs text-muted">{locale === 'bn' ? 'লোড হচ্ছে…' : 'Loading…'}</div>}>
          <CrmContactsPanel
            locale={locale}
            isSuperAdmin={isSuperAdmin}
            actorRole={currentUser.roleSlug}
            customerAccounts={snapshot.customerAccounts ?? []}
            guestCustomerProfiles={snapshot.guestCustomerProfiles ?? []}
            returnWindowHours={snapshot.returnWindowHours ?? 24}
            openPendingCarts={dashboardEntry?.kind === 'cart_recovery'}
            openPendingCartsNonce={crmAbandonedNonce}
            customers360={snapshot.phase6Overview?.customers360 ?? []}
            orders={orders}
            inquiries={snapshot.inquiries ?? []}
            abandonedCarts={snapshot.phase6Overview?.abandonedCarts ?? []}
            manualPaymentSubmissions={snapshot.manualPaymentSubmissions ?? []}
            messageLogs={snapshot.messageLogs ?? []}
            returnResolutions={snapshot.vendorEscrow?.returnResolutions ?? []}
            customerRefunds={snapshot.phase7Overview?.customerRefunds ?? []}
            auditLogs={snapshot.auditLogs ?? []}
            blacklistedPhones={Object.fromEntries(
              Object.entries(snapshot.blacklistedPhones ?? {}).map(([phone, val]) => [
                phone,
                typeof val === 'string'
                  ? { reasonBn: val, addedAt: new Date().toISOString() }
                  : {
                      reasonBn: val.reasonBn,
                      addedAt: val.blacklistedAt ?? new Date().toISOString(),
                    },
              ])
            )}
            onOpenInquiryInInbox={(inquiryId) => {
              setFocusedInquiryId(inquiryId);
              setMessagingSubTab('customer');
              setActiveTab('messaging_hub');
            }}
            onRefreshWorkspace={fetchWorkspace}
          />
          </React.Suspense>
        )}

        {/* ==================================================================
            TAB: MESSAGING HUB (Customer Inbox, Vendor Inbox & Templates)
           ================================================================== */}
        {activeTab === 'messaging_hub' && !isVendor && (
          <React.Suspense fallback={<div className="p-6 text-xs text-muted">{locale === 'bn' ? 'লোড হচ্ছে…' : 'Loading…'}</div>}>
          <MessagingHubPanel
            openUnreadOnly={dashboardEntry?.kind === 'inbox' && !focusedInquiryId}
            locale={locale}
            isSuperAdmin={isSuperAdmin}
            initialSubTab={messagingSubTab}
            logsCompose={logsCompose}
            initialInquiryId={focusedInquiryId}
            initialSupportTicketId={focusedSupportTicketId}
            inquiries={snapshot.inquiries ?? []}
            users={snapshot.users ?? []}
            vendors={(
              snapshot.vendors ??
              snapshot.vendorEscrow?.vendors.map((v) => v.profile) ??
              []
            ).map((v) => ({
              vendorId: v.vendorId,
              vendorCode: v.vendorCode,
              businessNameBn: v.businessNameBn,
              businessNameEn: v.businessNameEn,
            }))}
            availableOrderNos={orders.map((o) => o.orderNo!).filter(Boolean)}
            messageTemplates={snapshot.messageTemplates ?? []}
            messageLogs={snapshot.messageLogs ?? []}
            automationKillSwitchActive={Boolean(snapshot.automationKillSwitchActive)}
            automationRules={snapshot.automationRules ?? []}
            automationLogs={snapshot.automationLogs ?? []}
            onRefreshWorkspace={fetchWorkspace}
          />
          </React.Suspense>
        )}

        {/* ==================================================================
            TAB: SYNC, LIVE HEALTH & ANALYTICS (System & Security)
           ================================================================== */}
        {activeTab === 'sync_health' && isSuperAdmin && (
          <React.Suspense fallback={<div className="p-6 text-xs text-muted">{locale === 'bn' ? 'লোড হচ্ছে…' : 'Loading…'}</div>}>
          <SyncHealthPanel
            locale={locale}
            isSuperAdmin={isSuperAdmin}
            sheetsSyncHistory={snapshot.sheetsSyncHistory ?? []}
            onRefreshWorkspace={fetchWorkspace}
            onOpenAnalytics={() => setActiveTab('visitor_analytics')}
          />
          </React.Suspense>
        )}

        {activeTab === 'visitor_analytics' && isSuperAdmin && (
          <React.Suspense fallback={<div className="p-6 text-xs text-muted">{locale === 'bn' ? 'লোড হচ্ছে…' : 'Loading…'}</div>}>
            <AnalyticsPanel locale={locale} isSuperAdmin={isSuperAdmin} products={products} orders={orders} />
          </React.Suspense>
        )}

        {/* ==================================================================
            TAB: SUPER ADMIN CONTROL CENTER, CREDENTIALS, CRON & BACKUPS
           ================================================================== */}
        {activeTab === 'control_center' && isSuperAdmin && (
          <React.Suspense fallback={<div className="p-6 text-xs text-muted">{locale === 'bn' ? 'লোড হচ্ছে…' : 'Loading…'}</div>}>
          <SuperAdminControlCenterPanel
            initialSection={controlInitialSection}
            siteSettings={snapshot.siteSettings!}
            maskedCredentials={snapshot.maskedCredentials ?? []}
            notificationEmail={snapshot.notificationEmailSettings ?? null}
            notificationEmailLogs={snapshot.notificationEmailLogs ?? []}
            scheduledJobs={snapshot.scheduledJobs ?? []}
            backupSnapshots={snapshot.phase6Overview?.backupSnapshots ?? []}
            platformVendors={snapshot.vendorEscrow?.vendors?.map((v) => v.profile) ?? []}
            onRefreshWorkspace={fetchWorkspace}
            onNavigateSetup={handleNavigateSetup}
            locale={locale}
          />
          </React.Suspense>
        )}

        {/* ==================================================================
            TAB: PRE-LAUNCH SECURITY AUDIT & GO-LIVE CENTER
           ================================================================== */}
        {activeTab === 'phase5_readiness' && isSuperAdmin && (
            <div data-focus-target={focusTargetAttr('section', 'phase5-audit')}>
            <React.Suspense fallback={<div className="p-6 text-xs text-muted">{locale === 'bn' ? 'লোড হচ্ছে…' : 'Loading…'}</div>}>
            <Phase5ReadinessPanel
              locale={locale}
              initialAuditReport={snapshot.phase5Audit ?? null}
              initialRoleInspection={snapshot.phase5RoleInspection ?? null}
              initialLifecycleDryRun={snapshot.phase5LifecycleDryRun ?? null}
              onRefreshWorkspace={fetchWorkspace}
            />
            </React.Suspense>
            </div>
          )}

      </main>
      </div>

      {/* Mobile Bottom Tab Bar (<= 768px) */}
      <nav
        aria-label={uiText("Admin Mobile Bottom Navigation", locale)}
        className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-border bg-bg safe-bottom"
      >
        <div className={`flex h-14 text-[11px] ${activeTab === 'vendors' ? '[&_button]:min-w-0 [overflow-wrap:anywhere]' : ''}`}>
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className={`flex-1 flex flex-col items-center justify-center gap-1 cursor-pointer ${
              activeTab === 'dashboard'
                ? 'text-ink font-bold'
                : 'text-muted'
            }`}
          >
            <LayoutDashboard className="w-4 h-4" aria-hidden="true" />
            <span>{locale === 'bn' ? 'ড্যাশবোর্ড' : 'Dashboard'}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('orders_grid')}
            className={`flex-1 flex flex-col items-center justify-center gap-1 cursor-pointer ${
              activeTab === 'orders_grid' ? 'text-ink font-bold' : 'text-muted'
            }`}
          >
            <ClipboardList className="w-4 h-4" aria-hidden="true" />
            <span>{locale === 'bn' ? 'অর্ডারসমূহ' : 'Orders'}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('print_engine')}
            className={`flex-1 flex flex-col items-center justify-center gap-1 cursor-pointer ${
              activeTab === 'print_engine'
                ? 'text-ink font-bold'
                : 'text-muted'
            }`}
          >
            <Printer className="w-4 h-4" aria-hidden="true" />
            <span>{locale === 'bn' ? 'প্রিন্ট' : 'Print'}</span>
          </button>
          {!isVendor && (
            <button
              type="button"
              onClick={() => setActiveTab('courier_360')}
              className={`flex-1 flex flex-col items-center justify-center gap-1 cursor-pointer ${
                activeTab === 'courier_360'
                  ? 'text-ink font-bold'
                  : 'text-muted'
              }`}
            >
              <Truck className="w-4 h-4" aria-hidden="true" />
              <span>{locale === 'bn' ? 'কুরিয়ার' : 'Courier'}</span>
            </button>
          )}
          {!isVendor && (isSuperAdmin || Boolean(snapshot.vendorEscrow)) && (
            <button
              type="button"
              onClick={() => setActiveTab('vendors')}
              className={`flex-1 flex flex-col items-center justify-center gap-1 cursor-pointer ${
                activeTab === 'vendors'
                  ? 'text-ink font-bold'
                  : 'text-muted'
              }`}
            >
              <Store className="w-4 h-4" aria-hidden="true" />
              <span>{locale === 'bn' ? 'ভেন্ডরস' : 'Vendors'}</span>
            </button>
          )}
        </div>
      </nav>

      {orderMessageChoice && (
        <OrderMessageChannelModal
          orderNo={orderMessageChoice.orderNo ?? ''}
          customerName={orderMessageChoice.customerName ?? ''}
          phoneLocal={choicePhoneLocal}
          phoneE164={choicePhoneE164}
          eventKey={choiceEventKey}
          messageText={choiceText}
          isSuperAdmin={isSuperAdmin}
          locale={locale}
          onClose={() => setOrderMessageChoice(null)}
          onHandoffLog={recordOrderMessageHandoff}
          onGatewayDispatched={() => fetchWorkspace()}
          onOpenMessageHistory={() => {
            setLogsCompose({
              phone: choicePhoneE164 || choicePhoneLocal,
              text: choiceText,
              orderNo: orderMessageChoice.orderNo ?? undefined,
            });
            setMessagingSubTab('messages');
            setActiveTab('messaging_hub');
          }}
          onOpenGatewaySettings={() => {
            setMessagingSubTab('setup');
            setActiveTab('messaging_hub');
          }}
        />
      )}

      {/* =====================================================================
          1. UNIFIED ORDER DETAILS, PAYMENT/ADVANCE & COURIER MASTER SHEET
         ===================================================================== */}
      <OrderDetailsSheet
        order={activeDetailsOrder}
        initialFocus={detailsSheetState?.initialFocus ?? 'top'}
        locale={locale}
        isVendor={isVendor}
        isSuperAdmin={isSuperAdmin}
        currentUsername={currentUser.username}
        products={products}
        categories={snapshot?.categories ?? []}
        allOrders={orders}
        manualPaymentSubmissions={snapshot?.manualPaymentSubmissions ?? []}
        courierHubProviders={snapshot?.courierHubProviders ?? []}
        siteSettings={siteSettings}
        getOrderStatusUrl={getOrderStatusUrl}
        onClose={() => setDetailsSheetState(null)}
        onRefreshWorkspace={fetchWorkspace}
        onLogCall={(orderNo) =>
          void executeGridAction({
            orderNos: [orderNo],
            actionType: 'log_call_attempt',
          })
        }
        onOpenMessage={(ord) => openOrderMessageChoice(ord)}
        onOpenPrint={(orderNo) => setPrintPreviewOrderNo(orderNo)}
        onFeedback={(fb) => setActionFeedback(fb)}
      />

      {/* =====================================================================
          1A. DIRECT SINGLE-ORDER PRINT PREVIEW SHEET (Lazy-loaded on demand)
         ===================================================================== */}
      {printPreviewOrderNo && (
        <React.Suspense fallback={null}>
          <OrderPrintPreviewSheet
            orderNo={printPreviewOrderNo}
            locale={locale}
            isSuperAdmin={isSuperAdmin}
            isVendor={isVendor}
            printConfig={
              snapshot?.printConfig ?? {
                defaultMode: 'a4_3part',
                part1TitleBn: 'গ্রাহক কপি (ইনভয়েস)',
                part1TitleEn: 'Customer Invoice',
                part2TitleBn: 'কুরিয়ার বক্স স্টিকার',
                part2TitleEn: 'Courier Box Sticker',
                part3TitleBn: 'অফিস ও প্যাকিং স্লিপ',
                part3TitleEn: 'Office & Packing Slip',
                part1HeightMm: 95,
                part2HeightMm: 100,
                part3HeightMm: 92,
                checklistItemsBn: [],
                footerNoteBn: '',
              }
            }
            printDesign={snapshot?.printConfigV2}
            siteSettings={siteSettings}
            onClose={() => setPrintPreviewOrderNo(null)}
            onOpenPrintEngineTab={(orderNo) => {
              setPrintPreviewOrderNo(null);
              setSelectedOrderNos([orderNo]);
              setActiveTab('print_engine');
            }}
            onRefreshWorkspace={fetchWorkspace}
          />
        </React.Suspense>
      )}

      {!isVendor && crmOrderNo && <ResponsiveSheet open={true} onOpenChange={(open) => { if (!open) setCrmOrderNo(null); }} title={locale === 'bn' ? 'গ্রাহকের CRM প্রোফাইল' : 'Customer CRM profile'} size="wide">
        <React.Suspense fallback={<div className="p-6 text-xs text-muted">{locale === 'bn' ? 'লোড হচ্ছে…' : 'Loading…'}</div>}>
          <CrmContactsPanel
            profileOrderNo={crmOrderNo ?? undefined}
            onCloseProfile={() => setCrmOrderNo(null)}
            locale={locale}
            isSuperAdmin={isSuperAdmin}
            actorRole={currentUser.roleSlug}
            customerAccounts={snapshot.customerAccounts ?? []}
            guestCustomerProfiles={snapshot.guestCustomerProfiles ?? []}
            returnWindowHours={snapshot.returnWindowHours ?? 24}
            customers360={snapshot.phase6Overview?.customers360 ?? []}
            orders={orders}
            inquiries={snapshot.inquiries ?? []}
            abandonedCarts={snapshot.phase6Overview?.abandonedCarts ?? []}
            manualPaymentSubmissions={snapshot.manualPaymentSubmissions ?? []}
            messageLogs={snapshot.messageLogs ?? []}
            returnResolutions={snapshot.vendorEscrow?.returnResolutions ?? []}
            customerRefunds={snapshot.phase7Overview?.customerRefunds ?? []}
            auditLogs={snapshot.auditLogs ?? []}
            blacklistedPhones={Object.fromEntries(
              Object.entries(snapshot.blacklistedPhones ?? {}).map(([phone, val]) => [
                phone,
                typeof val === 'string'
                  ? { reasonBn: val, addedAt: new Date().toISOString() }
                  : {
                      reasonBn: val.reasonBn,
                      addedAt: val.blacklistedAt ?? new Date().toISOString(),
                    },
              ])
            )}
            onOpenInquiryInInbox={(inquiryId) => {
              setCrmOrderNo(null);
              setFocusedInquiryId(inquiryId);
              setMessagingSubTab('customer');
              setActiveTab('messaging_hub');
            }}
            onRefreshWorkspace={fetchWorkspace}
          />
        </React.Suspense>
      </ResponsiveSheet>}

      {/* =====================================================================
          1B. DATE-RANGE COURIER BULK CSV EXPORT STUDIO RESPONSIVE SHEET
         ===================================================================== */}
      <ResponsiveSheet
        open={showBulkCsvModal}
        onOpenChange={setShowBulkCsvModal}
        title={
          locale === 'bn'
            ? 'কুরিয়ার বাল্ক CSV এক্সপোর্ট ও অটো-সিঙ্ক স্টুডিও (Pathao / Steadfast / BD Post)'
            : 'Courier Bulk CSV Export & Auto-Sync Studio'
        }
      >
        <React.Suspense fallback={<div className="p-6 text-xs text-muted">{locale === 'bn' ? 'লোড হচ্ছে…' : 'Loading…'}</div>}>
        <CourierBulkCsvPanel
          key={bulkCsvSession}
          products={products.flatMap((product) => product.productId ? [{ productId: product.productId, variants: (product.variants ?? []).map((variant) => ({ variantId: variant.variantId, weightGrams: variant.weightGrams })) }] : [])}
          orders={selectedOrderNos.length ? orders.filter((order) => order.orderNo && selectedOrderNos.includes(order.orderNo)) : filteredOrders}
          initialStatuses={selectedOrderNos.length ? [...new Set(orders.filter((order) => order.orderNo && selectedOrderNos.includes(order.orderNo)).map((order) => order.status).filter((status): status is OrderStatus => Boolean(status)))] : undefined}
          siteSettings={siteSettings}
          hubProviders={snapshot?.courierHubProviders ?? []}
          onOpenOrderEditor={(orderNo) => {
            setShowBulkCsvModal(false);
            setDetailsSheetState({ orderNo, initialFocus: 'courier' });
          }}
          onExecuteOperation={async (payload) => {
            const res = await fetch('/api/admin/workspace', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            });
            const data = await res.json();
            if (res.ok && data.success) {
              setActionFeedback({
                type: 'success',
                text:
                  (locale === 'bn' ? data.messageBn : data.messageEn || data.messageBn) ||
                  (locale === 'bn'
                    ? 'কুরিয়ার ও এরিয়া তথ্য সফলভাবে আপডেট ও সিঙ্ক হয়েছে।'
                    : 'Courier and area details updated and synced successfully.'),
              });
              await fetchWorkspace();
            } else {
              throw new Error(
                (locale === 'bn' ? data.errorBn : data.errorEn || data.errorBn) ||
                  (locale === 'bn' ? 'আপডেট ব্যর্থ হয়েছে।' : 'Update failed.')
              );
            }
          }}
        />
        </React.Suspense>
      </ResponsiveSheet>

      {/* =====================================================================
          3. COURIER DISPATCH, CUSTOM COURIER & EDITABLE TRACKING LINK SHEET
         ===================================================================== */}
      <OrderDispatchSheet
        order={dispatchDialogState?.order ?? null}
        allOrders={orders}
        courierHubProviders={snapshot?.courierHubProviders ?? []}
        csrfToken={snapshot?.csrfToken}
        mode={dispatchDialogState?.mode ?? 'edit'}
        locale={locale}
        isSubmitting={isSavingTracking}
        serverError={dispatchServerError}
        onClose={() => {
          setDispatchServerError(null);
          setDispatchDialogState(null);
        }}
        onSubmit={handleSubmitDispatch}
        onAutoBookSuccess={fetchWorkspace}
      />

      <ResponsiveSheet
        open={Boolean(securityResetModal)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setSecurityResetModal(null);
            setSecurityResetTotp('');
            setSecurityResetNewPass('');
            setSecurityResetMustChange(false);
            setSecurityResetShowPass(false);
          }
        }}
        title={
          securityResetModal?.action === 'reset_2fa'
            ? locale === 'bn'
              ? `@${securityResetModal.username}-এর 2FA রিসেট করুন`
              : `Reset 2FA for @${securityResetModal.username}`
            : securityResetModal?.action === 'set_password'
              ? locale === 'bn'
                ? `@${securityResetModal.username}-এর নতুন পাসওয়ার্ড সেট করুন`
                : `Set new password for @${securityResetModal.username}`
              : securityResetModal?.action === 'unlock_account'
                ? locale === 'bn'
                  ? `@${securityResetModal.username} অ্যাকাউন্ট আনলক করুন`
                  : `Unlock account @${securityResetModal.username}`
                : securityResetModal?.action === 'toggle_active'
                  ? locale === 'bn'
                    ? `@${securityResetModal.username} স্ট্যাটাস পরিবর্তন করুন`
                    : `Toggle active status for @${securityResetModal.username}`
                  : locale === 'bn'
                    ? `@${securityResetModal?.username ?? ''}-এর পাসওয়ার্ড রিসেট করুন`
                    : `Reset password for @${securityResetModal?.username ?? ''}`
        }
      >
        {securityResetModal && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const actorNeedsTotp = Boolean(currentUser.require2fa && currentUser.totpEnrolled);
              const adminTotpCode = normalizeTotpCodeInput(securityResetTotp);
              if (actorNeedsTotp && !adminTotpCode) return;
              if (securityResetModal.action === 'set_password') {
                const strength = validateStrongPassword(securityResetNewPass, {
                  username: securityResetModal.username,
                });
                if (!strength.valid) {
                  setActionFeedback({
                    type: 'error',
                    text: locale === 'bn' ? strength.errorBn : strength.errorEn,
                  });
                  return;
                }
              }
              setSecurityResetSubmitting(true);
              try {
                const payload: Record<string, unknown> = {
                  operation: 'reset_user_security',
                  targetUserId: securityResetModal.userId,
                  action: securityResetModal.action,
                };
                if (adminTotpCode) {
                  payload.adminTotpCode = adminTotpCode;
                }
                if (securityResetModal.action === 'set_password') {
                  payload.newPassword = securityResetNewPass;
                  payload.mustChangePassword = securityResetMustChange;
                }
                const res = await fetch('/api/admin/workspace', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(payload),
                });
                const data = (await res.json()) as {
                  success?: boolean;
                  oneTimeTempPassword?: string;
                  errorBn?: string;
                };
                if (!res.ok || !data.success) {
                  setActionFeedback({
                    type: 'error',
                    text:
                      data.errorBn ||
                      (locale === 'bn'
                        ? 'নিরাপত্তা অপারেশন সম্পন্ন হয়নি।'
                        : 'Security operation failed.'),
                  });
                  return;
                }
                if (securityResetModal.action === 'reset_password') {
                  if (!data.oneTimeTempPassword) {
                    setActionFeedback({
                      type: 'error',
                      text:
                        data.errorBn ||
                        (locale === 'bn'
                          ? 'পাসওয়ার্ড রিসেট হয়নি।'
                          : 'Password reset failed.'),
                    });
                    return;
                  }
                  setCreatedTempCredentials({
                    username: securityResetModal.username,
                    tempPassword: data.oneTimeTempPassword,
                    roleSlug: securityResetModal.roleSlug,
                  });
                  setActionFeedback({
                    type: 'success',
                    text:
                      locale === 'bn'
                         ? 'অস্থায়ী পাসওয়ার্ড নিরাপত্তা পেজে প্রস্তুত।'
                         : 'Temporary password is ready in Users & Roles.',
                  });
                } else if (securityResetModal.action === 'set_password') {
                  setActionFeedback({
                    type: 'success',
                    text:
                      locale === 'bn'
                        ? `@${securityResetModal.username}-এর নতুন পাসওয়ার্ড সেট করা হয়েছে।`
                        : `New password has been set for @${securityResetModal.username}.`,
                  });
                } else if (securityResetModal.action === 'unlock_account') {
                  setActionFeedback({
                    type: 'success',
                    text:
                      locale === 'bn'
                        ? `@${securityResetModal.username}-এর অ্যাকাউন্ট আনলক করা হয়েছে।`
                        : `Account @${securityResetModal.username} has been unlocked.`,
                  });
                } else if (securityResetModal.action === 'toggle_active') {
                  setActionFeedback({
                    type: 'success',
                    text:
                      locale === 'bn'
                        ? `@${securityResetModal.username}-এর অ্যাকাউন্ট স্ট্যাটাস আপডেট করা হয়েছে।`
                        : `Active status updated for @${securityResetModal.username}.`,
                  });
                } else {
                  setActionFeedback({
                    type: 'success',
                    text:
                      locale === 'bn'
                        ? `@${securityResetModal.username}-এর 2FA রিসেট করা হয়েছে; ব্যবহারকারী আবার সেটআপ করতে পারবেন।`
                        : `2FA has been reset for @${securityResetModal.username}; they can re-enroll on next login.`,
                  });
                }
                setSecurityResetModal(null);
                setSecurityResetTotp('');
                setSecurityResetNewPass('');
                setSecurityResetMustChange(false);
                setSecurityResetShowPass(false);
                await fetchWorkspace();
              } catch {
                setActionFeedback({
                  type: 'error',
                  text: locale === 'bn' ? 'নেটওয়ার্ক ত্রুটি।' : 'Network error.',
                });
              } finally {
                setSecurityResetSubmitting(false);
              }
            }}
            className="space-y-4 text-xs"
          >
            {securityResetModal.action === 'reset_password' && (
              <p className="rounded-lg border border-border bg-surface p-3 text-sm text-ink">
                {locale === 'bn'
                  ? 'বর্তমান পাসওয়ার্ড ও সেশন বাতিল হবে। নতুন অস্থায়ী পাসওয়ার্ডের মেয়াদ ৩০ মিনিট।'
                  : 'The current password and active sessions will be revoked. The new temporary password expires after 30 minutes.'}
              </p>
            )}
            {securityResetModal.action === 'reset_2fa' && (
              <p className="rounded-lg border border-border bg-surface p-3 text-sm text-ink">
                {locale === 'bn'
                  ? 'বর্তমান অথেনটিকেটর, ব্যাকআপ কোড ও সেশন বাতিল হবে।'
                  : 'The current authenticator, backup codes, and active sessions will be revoked.'}
              </p>
            )}
            {securityResetModal.action === 'set_password' && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="block font-semibold text-ink">
                      {locale === 'bn'
                        ? 'নতুন পাসওয়ার্ড (কমপক্ষে ১২ অক্ষর) *'
                        : 'New Password (min 12 chars) *'}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setSecurityResetNewPass(suggestStrongPassword(16));
                        setSecurityResetShowPass(true);
                      }}
                      className="inline-flex items-center gap-1 min-h-[32px] px-2.5 py-1 rounded-[var(--radius-sm)] border border-border bg-bg text-[11px] font-medium text-ink hover:border-ink cursor-pointer"
                    >
                      <KeyRound className="w-3 h-3" aria-hidden="true" />
                      <span>{locale === 'bn' ? 'শক্তিশালী পাসওয়ার্ড' : 'Suggest Strong'}</span>
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type={securityResetShowPass ? 'text' : 'password'}
                      value={securityResetNewPass}
                      onChange={(e) => setSecurityResetNewPass(e.target.value)}
                      minLength={PASSWORD_MIN_LENGTH}
                      required
                      autoComplete="new-password"
                      placeholder={
                        locale === 'bn' ? 'কমপক্ষে ১২ অক্ষরের জটিল পাসওয়ার্ড' : 'At least 12 characters'
                      }
                      className="flex-1 min-h-[44px] px-3 py-2 text-base md:text-xs bg-bg text-ink border border-border rounded-[var(--radius-md)] focus:outline-2 focus:outline-offset-0 focus:outline-ink"
                    />
                    <button
                      type="button"
                      onClick={() => setSecurityResetShowPass((prev) => !prev)}
                      aria-label={
                        securityResetShowPass
                          ? locale === 'bn'
                            ? 'পাসওয়ার্ড লুকান'
                            : 'Hide password'
                          : locale === 'bn'
                            ? 'পাসওয়ার্ড দেখুন'
                            : 'Show password'
                      }
                      className="min-w-11 min-h-11 inline-flex items-center justify-center rounded-[var(--radius-md)] border border-border bg-bg text-ink hover:bg-surface cursor-pointer"
                    >
                      {securityResetShowPass ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  {securityResetNewPass.length > 0 && (
                    <PasswordStrengthChecklist
                      password={securityResetNewPass}
                      username={securityResetModal.username}
                      locale={locale}
                    />
                  )}
                </div>
                <label className="flex items-center gap-2.5 min-h-[44px] cursor-pointer text-ink">
                  <input
                    type="checkbox"
                    checked={securityResetMustChange}
                    onChange={(e) => setSecurityResetMustChange(e.target.checked)}
                    className="h-4 w-4 accent-emerald-600"
                  />
                  <span>
                    {locale === 'bn'
                      ? 'পরবর্তী লগইনে পাসওয়ার্ড পরিবর্তন বাধ্যতামূলক করুন'
                      : 'Require password change on next sign-in'}
                  </span>
                </label>
              </div>
            )}

            {currentUser.require2fa && currentUser.totpEnrolled ? (
              <Input
                label={
                  locale === 'bn'
                    ? 'আপনার অথেনটিকেটর অ্যাপের নতুন ৬-ডিজিট TOTP কোড দিন *'
                    : 'Enter a fresh 6-digit authenticator TOTP code *'
                }
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={securityResetTotp}
                onChange={(e) => setSecurityResetTotp(normalizeTotpCodeInput(e.target.value))}
                required
              />
            ) : (
              <div className="rounded-[var(--radius-md)] border border-border bg-bg px-3 py-2.5 text-[11px] text-muted flex items-center gap-2">
                {securityResetModal.action === 'unlock_account' ? (
                  <Unlock className="w-4 h-4 shrink-0 text-emerald-600" aria-hidden="true" />
                ) : (
                  <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600" aria-hidden="true" />
                )}
                <span>
                  {locale === 'bn'
                    ? 'আপনার অ্যাকাউন্টে 2FA সক্রিয় নেই, তাই অতিরিক্ত TOTP কোড ছাড়াই নিশ্চিত করতে পারবেন।'
                    : '2FA is not enrolled on your admin account, so you can confirm directly.'}
                </span>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setSecurityResetModal(null);
                  setSecurityResetTotp('');
                  setSecurityResetNewPass('');
                  setSecurityResetMustChange(false);
                  setSecurityResetShowPass(false);
                }}
              >
                {locale === 'bn' ? 'বাতিল' : 'Cancel'}
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={
                  securityResetSubmitting ||
                  (Boolean(currentUser.require2fa && currentUser.totpEnrolled) &&
                    !securityResetTotp.trim()) ||
                  (securityResetModal.action === 'set_password' &&
                    !validateStrongPassword(securityResetNewPass, {
                      username: securityResetModal.username,
                    }).valid)
                }
              >
                {securityResetSubmitting
                  ? locale === 'bn'
                    ? 'প্রক্রিয়াকরণ...'
                    : 'Processing...'
                  : locale === 'bn'
                    ? 'নিশ্চিত ও সেভ করুন'
                    : 'Confirm & Apply'}
              </Button>
            </div>
          </form>
        )}
      </ResponsiveSheet>

      <ResponsiveSheet
        open={profileSheetOpen}
        onOpenChange={setProfileSheetOpen}
        title={locale === 'bn' ? 'নিজস্ব প্রোফাইল ও 2FA নিরাপত্তা' : 'Personal Profile & 2FA Security'}
        description={`@${currentUser.username} · ${roleDisplayName(currentUser.roleSlug, locale, snapshot.activeRole)}`}
        size="wide"
      >
        {!currentUser.email && (
          <div
            role="status"
            className="mb-4 rounded-[var(--radius-md)] border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs font-medium text-amber-900 dark:text-amber-200"
          >
            {locale === 'bn'
              ? 'আপনার অ্যাডমিন অ্যাকাউন্টে রিকভারি ইমেইল যুক্ত নেই। পাসওয়ার্ড ভুলে গেলে নিজে রিসেট করার জন্য নিচে সচল ইমেইল সংরক্ষণ করুন।'
              : 'No recovery email is saved on your admin account. Save a valid email below so you can use self-service password reset.'}
          </div>
        )}
        <AccountSecurity
          locale={locale}
          mode="staff"
          embedded
          defaultOpen
          csrfKey="bg_admin_csrf_token"
          accountLabel={`@${currentUser.username} · ${roleDisplayName(currentUser.roleSlug, locale, snapshot.activeRole)}`}
          initialDisplayNameBn={currentUser.displayNameBn}
          initialDisplayNameEn={currentUser.displayNameEn}
          initialEmail={currentUser.email ?? ''}
          initialPhone={currentUser.phone ?? ''}
          initialTotpActive={Boolean((currentUser.require2fa && currentUser.totpEnrolled) || authTwoFactorActive)}
          isBypassSession={isBypassSession}
          onProfileUpdated={fetchWorkspace}
          onSecurityChanged={async ({ csrfToken }) => {
            if (csrfToken && typeof window !== 'undefined') {
              window.sessionStorage.setItem('bg_admin_csrf_token', csrfToken);
            }
            await syncAuthState();
            await fetchWorkspace();
          }}
        />
      </ResponsiveSheet>

      <OperationalHelpModal
        tabKey={helpModalTab}
        locale={locale}
        onClose={() => setHelpModalTab(null)}
      />
    </div>
  );
}
