'use client';

import * as React from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Banknote,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  ExternalLink,
  FileWarning,
  KeyRound,
  MapPin,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Star,
  Webhook,
  X,
} from 'lucide-react';
import { adminFetch as fetch } from '@/lib/admin/admin-fetch';
import { isSafeProofHref } from '@/lib/security/safe-url';
import { tryParseNonNegativeTakaToPoisha } from '@/lib/admin/money-input';
import { formatPoishaToBdt } from '@/lib/money';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { cn } from '@/lib/utils';
import { Button, Input } from '@/components/ui/primitives';
import { ResponsiveSheet } from '@/components/ui/responsive-sheet';
import type {
  CourierClaimCategory,
  CourierClaimRecord,
  CourierRemittanceLedgerRecord,
  DistrictRateOverrideRecord,
  ManualCourierAccountsSummary,
  ManualCourierParcelRecord,
  ManualParcelStatus,
} from '@/lib/admin/phase4b-service';
import type { CourierProvider } from '@/types/database.types';
import type {
  CourierEnvironment,
  CourierHubAdapterType,
  CourierProviderPublicDTO,
  CourierWebhookLogDTO,
} from '@/types/domain';
import {
  canSelectParcelStatus,
  courierStage,
  nextParcelDeliveredAt,
  validPoisha,
  type CourierOrder,
} from './courier-receivables';

export type ProfileDetailTab = 'parcels' | 'remittances' | 'claims' | 'settings';

export interface CourierProfilesPanelProps {
  locale: 'bn' | 'en';
  isSuperAdmin: boolean;
  orders: CourierOrder[];
  manualCourierParcels: ManualCourierParcelRecord[];
  remittanceLedger: CourierRemittanceLedgerRecord[];
  courierClaims: CourierClaimRecord[];
  courierAccountsSummary: ManualCourierAccountsSummary | null;
  districtRates: DistrictRateOverrideRecord[];
  hubProviders: CourierProviderPublicDTO[];
  webhookLogs: CourierWebhookLogDTO[];
  hasEncryptionKey: boolean;
  selectedSlug: string | null;
  detailTab: ProfileDetailTab;
  onSelectProfile: (slug: string | null, tab?: ProfileDetailTab) => void;
  onDetailTabChange: (tab: ProfileDetailTab) => void;
  onOpenOrder?: (orderNo: string) => void;
  onRefreshWorkspace: () => Promise<void>;
  onRefreshHub: () => Promise<void>;
}

const KNOWN_PROVIDERS: readonly CourierProvider[] = [
  'steadfast',
  'pathao',
  'bd_post',
  'manual',
  'redx',
  'carrybee',
  'paperfly',
  'ecourier',
];

function isKnownCourierProvider(slug: string): slug is CourierProvider {
  return (KNOWN_PROVIDERS as readonly string[]).includes(slug);
}

interface CredentialFieldSpec {
  key: string;
  labelEn: string;
  labelBn: string;
  type: 'text' | 'password';
  placeholder: string;
}

const ADAPTER_CREDENTIAL_FIELDS: Record<CourierHubAdapterType, CredentialFieldSpec[]> = {
  pathao: [
    { key: 'api_token', labelEn: 'V2.0 API Access Token (Optional if OAuth set)', labelBn: 'V2.0 API অ্যাক্সেস টোকেন', type: 'password', placeholder: 'eyJhbGci...' },
    { key: 'refresh_token', labelEn: 'V2.0 Refresh Token', labelBn: 'V2.0 রিফ্রেশ টোকেন', type: 'password', placeholder: 'def50200...' },
    { key: 'client_id', labelEn: 'OAuth Client ID', labelBn: 'OAuth Client ID', type: 'text', placeholder: 'Pathao Client ID' },
    { key: 'client_secret', labelEn: 'OAuth Client Secret', labelBn: 'OAuth Client Secret', type: 'password', placeholder: 'Pathao Client Secret' },
    { key: 'username', labelEn: 'Merchant Email / Username', labelBn: 'মার্চেন্ট ইমেইল / ইউজারনেম', type: 'text', placeholder: 'merchant@example.com' },
    { key: 'password', labelEn: 'Merchant Password', labelBn: 'মার্চেন্ট পাসওয়ার্ড', type: 'password', placeholder: '••••••••' },
    { key: 'store_id', labelEn: 'Default Store ID', labelBn: 'ডিফল্ট Store ID', type: 'text', placeholder: 'e.g. 12345' },
  ],
  steadfast: [
    { key: 'api_key', labelEn: 'Api-Key (Packzy Portal)', labelBn: 'Api-Key (Packzy পোর্টাল)', type: 'password', placeholder: 'Steadfast Api-Key' },
    { key: 'secret_key', labelEn: 'Secret-Key', labelBn: 'Secret-Key', type: 'password', placeholder: 'Steadfast Secret-Key' },
  ],
  redx: [
    { key: 'access_token', labelEn: 'API-ACCESS-TOKEN (JWT)', labelBn: 'API-ACCESS-TOKEN (JWT)', type: 'password', placeholder: 'eyJhbGci...' },
    { key: 'store_id', labelEn: 'Default Pickup Store ID', labelBn: 'ডিফল্ট Pickup Store ID', type: 'text', placeholder: 'e.g. 5421' },
  ],
  carrybee: [
    { key: 'client_id', labelEn: 'Client ID', labelBn: 'Client ID', type: 'text', placeholder: 'CarryBee Client ID' },
    { key: 'client_secret', labelEn: 'Client Secret', labelBn: 'Client Secret', type: 'password', placeholder: 'CarryBee Client Secret' },
    { key: 'client_context', labelEn: 'Client Context', labelBn: 'Client Context', type: 'text', placeholder: 'CarryBee Client Context' },
    { key: 'store_id', labelEn: 'Default Store ID (Optional)', labelBn: 'ডিফল্ট Store ID (ঐচ্ছিক)', type: 'text', placeholder: 'Store ID' },
  ],
  paperfly: [
    { key: 'paperfly_key', labelEn: 'paperflykey Header', labelBn: 'paperflykey হেডার', type: 'password', placeholder: 'Paperfly API Key' },
    { key: 'username', labelEn: 'Merchant Username', labelBn: 'মার্চেন্ট ইউজারনেম', type: 'text', placeholder: 'Merchant username' },
    { key: 'password', labelEn: 'Merchant Password', labelBn: 'মার্চেন্ট পাসওয়ার্ড', type: 'password', placeholder: '••••••••' },
    { key: 'merchant_name', labelEn: 'Pickup Merchant Name', labelBn: 'পিকআপ মার্চেন্ট নাম', type: 'text', placeholder: 'Panchabindu' },
    { key: 'pickup_phone', labelEn: 'Pickup Phone', labelBn: 'পিকআপ ফোন', type: 'text', placeholder: '017XXXXXXXX' },
    { key: 'pickup_address', labelEn: 'Pickup Address', labelBn: 'পিকআপ ঠিকানা', type: 'text', placeholder: 'Warehouse address' },
    { key: 'pickup_thana', labelEn: 'Pickup Thana', labelBn: 'পিকআপ থানা', type: 'text', placeholder: 'e.g. Dhanmondi' },
    { key: 'pickup_district', labelEn: 'Pickup District', labelBn: 'পিকআপ জেলা', type: 'text', placeholder: 'e.g. Dhaka' },
  ],
  ecourier: [
    { key: 'api_key', labelEn: 'API-KEY', labelBn: 'API-KEY', type: 'password', placeholder: 'eCourier API-KEY' },
    { key: 'api_secret', labelEn: 'API-SECRET', labelBn: 'API-SECRET', type: 'password', placeholder: 'eCourier API-SECRET' },
    { key: 'user_id', labelEn: 'USER-ID', labelBn: 'USER-ID', type: 'text', placeholder: 'eCourier USER-ID' },
    { key: 'package_code', labelEn: 'Default Package Code', labelBn: 'ডিফল্ট প্যাকেজ কোড', type: 'text', placeholder: '#2416' },
  ],
  manual: [],
};

const MANUAL_PRESETS: ReadonlyArray<{
  slug: string;
  name: string;
  nameBn: string;
  trackingUrlTemplate: string;
  codFee: string;
  deliveryTaka: string;
  csvFormat: string;
}> = [
  {
    slug: 'sundarban',
    name: 'Sundarban Courier Service',
    nameBn: 'সুন্দরবন কুরিয়ার সার্ভিস',
    trackingUrlTemplate: 'https://tracking.sundarbancourierltd.com/?cn={tracking_code}',
    codFee: '0',
    deliveryTaka: '100',
    csvFormat: 'generic',
  },
  {
    slug: 'sa_paribahan',
    name: 'SA Paribahan',
    nameBn: 'এস এ পরিবহন',
    trackingUrlTemplate: '',
    codFee: '0',
    deliveryTaka: '120',
    csvFormat: 'generic',
  },
  {
    slug: 'bd_post',
    name: 'Bangladesh Post Office',
    nameBn: 'বাংলাদেশ ডাক বিভাগ',
    trackingUrlTemplate: 'https://bdpost.gov.bd/tracking/{tracking_code}',
    codFee: '0',
    deliveryTaka: '50',
    csvFormat: 'bd_post',
  },
  {
    slug: 'local_rider',
    name: 'Local Rider / Own Delivery',
    nameBn: 'লোকাল রাইডার / নিজস্ব ডেলিভারি',
    trackingUrlTemplate: '',
    codFee: '0',
    deliveryTaka: '60',
    csvFormat: 'generic',
  },
];

const PARCEL_STATUS_META: Record<
  ManualParcelStatus,
  { bn: string; en: string; colorClass: string }
> = {
  dispatched: { bn: 'ডিসপ্যাচড', en: 'Dispatched', colorClass: 'text-ink' },
  in_transit: { bn: 'পথে আছে', en: 'In Transit', colorClass: 'text-warning' },
  delivered: { bn: 'ডেলিভারড', en: 'Delivered', colorClass: 'text-success' },
  returned: { bn: 'রিটার্ন (RTO)', en: 'Returned', colorClass: 'text-danger' },
  settled: { bn: 'নিষ্পন্ন', en: 'Settled', colorClass: 'text-success' },
};

const CLAIM_CATEGORY_LABELS: Record<CourierClaimCategory, { bn: string; en: string }> = {
  short_payment: { bn: 'শর্ট-পেমেন্ট / টাকা কম জমা', en: 'Short Payment / Missing COD' },
  overcharge: { bn: 'অতিরিক্ত ফি / ওজন চার্জ', en: 'Fee / Weight Overcharge' },
  damaged: { bn: 'পার্সেল ড্যামেজ / ক্ষতি', en: 'Damaged Parcel' },
  lost: { bn: 'পার্সেল হারিয়ে গেছে', en: 'Lost Parcel' },
  rto_dispute: { bn: 'রিটার্ন / RTO বিরোধ', en: 'Return / RTO Dispute' },
  other: { bn: 'অন্যান্য সমস্যা', en: 'Other Issue' },
};

const CLAIM_STATUS_LABELS: Record<
  CourierClaimRecord['status'],
  { bn: string; en: string; colorClass: string }
> = {
  open: { bn: 'খোলা (Open)', en: 'Open', colorClass: 'text-danger' },
  under_review: { bn: 'পর্যালোচনাধীন', en: 'Under Review', colorClass: 'text-warning' },
  settled: { bn: 'নিষ্পন্ন (Recovered)', en: 'Settled', colorClass: 'text-success' },
  rejected: { bn: 'প্রত্যাখ্যাত', en: 'Rejected', colorClass: 'text-muted' },
};

const inputCls =
  'w-full min-h-[44px] px-3 py-2 text-base md:text-sm bg-bg text-ink border border-border rounded-[var(--radius-md)] focus:outline-2 focus:outline-offset-0 focus:outline-ink';

function safeDateTime(value: string | null | undefined, bn: boolean): string {
  if (!value) return '—';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  return date.toLocaleString(bn ? 'bn-BD' : 'en-GB', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function toDatetimeLocalValue(iso?: string | null): string {
  const date = iso && Number.isFinite(Date.parse(iso)) ? new Date(iso) : new Date();
  const offsetMs = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
}

function parseTakaToPoisha(value: string): number {
  return tryParseNonNegativeTakaToPoisha(value) ?? 0;
}

function isSafeProofUrl(url: string): boolean {
  const trimmed = url.trim();
  return !trimmed || trimmed.startsWith('https://') || trimmed.startsWith('http://') || trimmed.startsWith('/');
}

function buildTrackingHref(template: string | null | undefined, code: string | null | undefined): string | null {
  if (!template?.trim() || !code?.trim()) return null;
  const url = template.replace(/\{tracking_code\}/g, encodeURIComponent(code.trim()));
  return isSafeProofHref(url) ? url : null;
}

export function CourierProfilesPanel({
  locale,
  isSuperAdmin,
  orders,
  manualCourierParcels,
  remittanceLedger,
  courierClaims,
  courierAccountsSummary,
  districtRates,
  hubProviders,
  webhookLogs,
  hasEncryptionKey,
  selectedSlug,
  detailTab,
  onSelectProfile,
  onDetailTabChange,
  onOpenOrder,
  onRefreshWorkspace,
  onRefreshHub,
}: CourierProfilesPanelProps) {
  const bn = locale === 'bn';
  const t = React.useCallback((bnText: string, enText: string) => (bn ? bnText : enText), [bn]);
  const money = (value: unknown) =>
    validPoisha(value) ? formatPoishaToBdt(value, locale) : t('তথ্য অসম্পূর্ণ', 'Incomplete');

  // Directory filters
  const [directoryFilter, setDirectoryFilter] = React.useState<'all' | 'api' | 'manual' | 'due'>('all');
  const [directorySearch, setDirectorySearch] = React.useState('');

  // Detail filters
  const [stageFilter, setStageFilter] = React.useState<'all' | 'transit' | 'delivered' | 'settled' | 'returned'>('all');
  const [detailSearch, setDetailSearch] = React.useState('');

  // Feedback & busy states
  const [saving, setSaving] = React.useState(false);
  const [busyAction, setBusyAction] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);
  const [rotatedSecret, setRotatedSecret] = React.useState<{ name: string; secret: string } | null>(null);

  // Sheet modals
  const [activeSheet, setActiveSheet] = React.useState<'none' | 'parcel' | 'remittance' | 'claim' | 'add_custom'>('none');

  // Parcel Form State
  const [editingParcelId, setEditingParcelId] = React.useState<string | undefined>(undefined);
  const [parcelStandalone, setParcelStandalone] = React.useState(false);
  const [parcelOrderNo, setParcelOrderNo] = React.useState('');
  const [parcelProvider, setParcelProvider] = React.useState<CourierProvider>('steadfast');
  const [parcelDeliveryMethod, setParcelDeliveryMethod] = React.useState('হোম ডেলিভারি (COD)');
  const [parcelConsignmentId, setParcelConsignmentId] = React.useState('');
  const [parcelTrackingCode, setParcelTrackingCode] = React.useState('');
  const [parcelDistrictId, setParcelDistrictId] = React.useState<number>(47);
  const [parcelUpazilaName, setParcelUpazilaName] = React.useState('');
  const [parcelAddress, setParcelAddress] = React.useState('');
  const [parcelDispatchedAt, setParcelDispatchedAt] = React.useState(() => toDatetimeLocalValue());
  const [parcelDeliveredAt, setParcelDeliveredAt] = React.useState('');
  const [parcelStatus, setParcelStatus] = React.useState<ManualParcelStatus>('dispatched');
  const [parcelCodTaka, setParcelCodTaka] = React.useState('0');
  const [parcelChargeTaka, setParcelChargeTaka] = React.useState('60');
  const [parcelRiderName, setParcelRiderName] = React.useState('');
  const [parcelRiderPhone, setParcelRiderPhone] = React.useState('');
  const [parcelProofRef, setParcelProofRef] = React.useState('');
  const [parcelProofUrl, setParcelProofUrl] = React.useState('');
  const [parcelNote, setParcelNote] = React.useState('');

  // Remittance Form State
  const [remitStandalone, setRemitStandalone] = React.useState(false);
  const [remitProvider, setRemitProvider] = React.useState<CourierProvider>('steadfast');
  const [remitParcelId, setRemitParcelId] = React.useState('');
  const [remitOrderNo, setRemitOrderNo] = React.useState('');
  const [remitConsignmentId, setRemitConsignmentId] = React.useState('');
  const [remitRef, setRemitRef] = React.useState('');
  const [remitChannel, setRemitChannel] = React.useState('ব্যাংক ট্রান্সফার (Bank Transfer)');
  const [remitExpectedCodTaka, setRemitExpectedCodTaka] = React.useState('0');
  const [remitFeeTaka, setRemitFeeTaka] = React.useState('60');
  const [remitAdjTaka, setRemitAdjTaka] = React.useState('0');
  const [remitReceivedTaka, setRemitReceivedTaka] = React.useState('0');
  const [remitSettledAt, setRemitSettledAt] = React.useState(() => toDatetimeLocalValue());
  const [remitProofUrl, setRemitProofUrl] = React.useState('');
  const [remitNote, setRemitNote] = React.useState('');

  // Claim Form State
  const [editingClaimId, setEditingClaimId] = React.useState<string | undefined>(undefined);
  const [claimProvider, setClaimProvider] = React.useState<CourierProvider>('steadfast');
  const [claimOrderNo, setClaimOrderNo] = React.useState('');
  const [claimParcelId, setClaimParcelId] = React.useState('');
  const [claimConsignmentId, setClaimConsignmentId] = React.useState('');
  const [claimCategory, setClaimCategory] = React.useState<CourierClaimCategory>('short_payment');
  const [claimAmountTaka, setClaimAmountTaka] = React.useState('0');
  const [claimResolvedTaka, setClaimResolvedTaka] = React.useState('0');
  const [claimStatus, setClaimStatus] = React.useState<CourierClaimRecord['status']>('open');
  const [claimReason, setClaimReason] = React.useState('');
  const [claimResolutionNote, setClaimResolutionNote] = React.useState('');
  const [claimProofUrl, setClaimProofUrl] = React.useState('');

  // Settings form state (synced when selected profile changes)
  const [cfgName, setCfgName] = React.useState('');
  const [cfgNameBn, setCfgNameBn] = React.useState('');
  const [cfgEnv, setCfgEnv] = React.useState<CourierEnvironment>('sandbox');
  const [cfgAutoBook, setCfgAutoBook] = React.useState(true);
  const [cfgCodFee, setCfgCodFee] = React.useState('1');
  const [cfgDeliveryTaka, setCfgDeliveryTaka] = React.useState('70');
  const [cfgTrackingTemplate, setCfgTrackingTemplate] = React.useState('');
  const [cfgCsvFormat, setCfgCsvFormat] = React.useState('generic');
  const [cfgDefaultStoreId, setCfgDefaultStoreId] = React.useState('');
  const [cfgCredentials, setCfgCredentials] = React.useState<Record<string, string>>({});
  const [cfgWebhookSecret, setCfgWebhookSecret] = React.useState('');
  const [confirmClearCreds, setConfirmClearCreds] = React.useState(false);

  // Add Custom Courier State
  const [newSlug, setNewSlug] = React.useState('');
  const [newName, setNewName] = React.useState('');
  const [newNameBn, setNewNameBn] = React.useState('');
  const [newTrackingTemplate, setNewTrackingTemplate] = React.useState('');
  const [newCodFee, setNewCodFee] = React.useState('0');
  const [newDeliveryTaka, setNewDeliveryTaka] = React.useState('80');
  const [newCsvFormat, setNewCsvFormat] = React.useState('generic');

  // Build unified profile list merging Hub Providers + Account Summaries
  const unifiedProfiles = React.useMemo(() => {
    const accountMap = new Map(
      (courierAccountsSummary?.providers ?? []).map((p) => [p.provider as string, p])
    );
    const seen = new Set<string>();
    const list: Array<{
      slug: string;
      name: string;
      nameBn: string;
      mode: 'api' | 'manual';
      adapterType: CourierHubAdapterType;
      environment: CourierEnvironment;
      isActive: boolean;
      isDefault: boolean;
      hasCredentials: boolean;
      hubProvider: CourierProviderPublicDTO | null;
      account: NonNullable<ManualCourierAccountsSummary['providers'][number]> | null;
    }> = [];

    for (const hub of hubProviders) {
      seen.add(hub.slug);
      list.push({
        slug: hub.slug,
        name: hub.name,
        nameBn: hub.nameBn,
        mode: hub.mode,
        adapterType: hub.adapterType,
        environment: hub.environment,
        isActive: hub.isActive,
        isDefault: hub.isDefault,
        hasCredentials: hub.hasCredentials,
        hubProvider: hub,
        account: accountMap.get(hub.slug) ?? null,
      });
    }

    for (const acct of courierAccountsSummary?.providers ?? []) {
      if (seen.has(acct.provider)) continue;
      list.push({
        slug: acct.provider,
        name: acct.providerLabelEn,
        nameBn: acct.providerLabelBn,
        mode: 'manual',
        adapterType: 'manual',
        environment: 'production',
        isActive: acct.provider !== 'redx',
        isDefault: false,
        hasCredentials: false,
        hubProvider: null,
        account: acct,
      });
    }

    return list;
  }, [hubProviders, courierAccountsSummary]);

  const activeProfile = React.useMemo(
    () => (selectedSlug ? unifiedProfiles.find((p) => p.slug === selectedSlug) ?? null : null),
    [selectedSlug, unifiedProfiles]
  );

  // Sync settings inputs whenever selected profile changes
  const activeHubSlug = activeProfile?.hubProvider?.slug ?? null;
  const activeHubUpdatedAt = activeProfile?.hubProvider?.updatedAt ?? '';
  React.useEffect(() => {
    const hub = activeProfile?.hubProvider;
    if (!hub) return;
    setCfgName(hub.name);
    setCfgNameBn(hub.nameBn);
    setCfgEnv(hub.environment);
    setCfgAutoBook(Boolean(hub.settings.autoBookOnOutForDelivery));
    setCfgCodFee(String(hub.defaultCodFeePercent));
    setCfgDeliveryTaka(String(Math.round(hub.defaultDeliveryChargePoisha / 100)));
    setCfgTrackingTemplate(hub.trackingUrlTemplate ?? '');
    setCfgCsvFormat(hub.csvExportFormat || 'generic');
    setCfgDefaultStoreId(hub.settings.defaultStoreId ?? '');
    setCfgCredentials({});
    setCfgWebhookSecret('');
    setConfirmClearCreds(false);
  }, [activeHubSlug, activeHubUpdatedAt]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 2000);
    } catch {
      setFeedback({ type: 'error', text: t('ক্লিপবোর্ডে কপি করা যায়নি।', 'Failed to copy to clipboard.') });
    }
  };

  // Helper: map any profile slug to a valid CourierProvider for ledger/parcel mutations
  const ledgerProviderForSlug = (slug: string | null): CourierProvider => {
    if (slug && isKnownCourierProvider(slug)) return slug;
    return 'manual';
  };

  // --- Parcel Editor Helpers ---
  const applyOrderDefaultsToParcelForm = (orderNoVal: string) => {
    setParcelOrderNo(orderNoVal);
    const ord = orders.find((o) => o.orderNo === orderNoVal);
    if (!ord) return;
    if (ord.courierProvider && isKnownCourierProvider(ord.courierProvider)) {
      setParcelProvider(ord.courierProvider);
    }
    setParcelConsignmentId(ord.consignmentId ?? '');
    setParcelTrackingCode(ord.trackingCode ?? '');
    if (ord.districtId) setParcelDistrictId(ord.districtId);
    setParcelUpazilaName(ord.upazilaNameBn ?? '');
    setParcelAddress(ord.streetAddress ?? '');
    setParcelCodTaka(String((ord.codCollectablePoisha ?? 0) / 100));
    if (ord.status === 'delivered') {
      const existingParcel = manualCourierParcels.find((p) => p.orderNo === ord.orderNo);
      setParcelStatus('delivered');
      setParcelDeliveredAt(toDatetimeLocalValue(existingParcel?.deliveredAt));
    } else if (ord.status === 'out_for_delivery') {
      setParcelStatus('in_transit');
    } else if (ord.status === 'returned') {
      setParcelStatus('returned');
    } else {
      setParcelStatus('dispatched');
    }
  };

  const openParcelSheet = (parcel?: ManualCourierParcelRecord, prefillOrderNo?: string) => {
    setFeedback(null);
    const defaultProv = ledgerProviderForSlug(selectedSlug);
    if (parcel) {
      setEditingParcelId(parcel.parcelId);
      setParcelStandalone(parcel.isStandalone);
      setParcelOrderNo(parcel.orderNo ?? '');
      setParcelProvider(parcel.courierProvider);
      setParcelDeliveryMethod(parcel.deliveryMethodBn);
      setParcelConsignmentId(parcel.consignmentId);
      setParcelTrackingCode(parcel.trackingCode);
      setParcelDistrictId(parcel.districtId ?? 47);
      setParcelUpazilaName(parcel.upazilaNameBn);
      setParcelAddress(parcel.destinationAddressBn);
      setParcelDispatchedAt(toDatetimeLocalValue(parcel.dispatchedAt));
      setParcelDeliveredAt(parcel.deliveredAt ? toDatetimeLocalValue(parcel.deliveredAt) : '');
      setParcelStatus(parcel.status);
      setParcelCodTaka(String(parcel.collectableCodPoisha / 100));
      setParcelChargeTaka(String(parcel.courierChargePoisha / 100));
      setParcelRiderName(parcel.riderName ?? '');
      setParcelRiderPhone(parcel.riderPhone ?? '');
      setParcelProofRef(parcel.proofRef ?? '');
      setParcelProofUrl(parcel.proofUrl ?? '');
      setParcelNote(parcel.noteBn ?? '');
    } else {
      setEditingParcelId(undefined);
      setParcelProvider(defaultProv);
      setParcelStandalone(!prefillOrderNo && orders.length === 0);
      if (prefillOrderNo) {
        applyOrderDefaultsToParcelForm(prefillOrderNo);
      } else {
        const provOrder = orders.find((o) => o.courierProvider === defaultProv) ?? orders[0];
        if (provOrder?.orderNo) {
          applyOrderDefaultsToParcelForm(provOrder.orderNo);
          setParcelProvider(defaultProv);
        } else {
          setParcelOrderNo('');
          setParcelCodTaka('0');
        }
      }
      const defaultCharge = activeProfile?.hubProvider
        ? Math.round(activeProfile.hubProvider.defaultDeliveryChargePoisha / 100)
        : 60;
      setParcelChargeTaka(String(defaultCharge));
      setParcelDispatchedAt(toDatetimeLocalValue());
      setParcelDeliveredAt('');
      setParcelProofRef('');
      setParcelProofUrl('');
      setParcelNote('');
    }
    setActiveSheet('parcel');
  };

  const openRemittanceSheet = (params: {
    parcelId?: string;
    orderNo?: string | null;
    courierProvider?: CourierProvider | null;
    consignmentId?: string | null;
    expectedCodPoisha?: number;
    feePoisha?: number;
  }) => {
    setFeedback(null);
    const prov = params.courierProvider ?? ledgerProviderForSlug(selectedSlug);
    const expected = params.expectedCodPoisha ?? 0;
    const hasPrevious = remittanceLedger.some(
      (row) =>
        !row.isStandalone &&
        row.courierProvider === prov &&
        ((params.orderNo && row.orderNo?.trim().toUpperCase() === params.orderNo.trim().toUpperCase()) ||
          (params.parcelId && row.parcelId === params.parcelId))
    );
    const fee = hasPrevious ? 0 : (params.feePoisha ?? 0);
    const net = hasPrevious ? 0 : Math.max(0, expected - fee);
    setRemitStandalone(!params.parcelId && !params.orderNo);
    setRemitProvider(prov);
    setRemitParcelId(params.parcelId ?? '');
    setRemitOrderNo(params.orderNo ?? '');
    setRemitConsignmentId(params.consignmentId ?? '');
    setRemitExpectedCodTaka(String((hasPrevious ? 0 : expected) / 100));
    setRemitFeeTaka(String(fee / 100));
    setRemitAdjTaka('0');
    setRemitReceivedTaka(String(net / 100));
    setRemitSettledAt(toDatetimeLocalValue());
    setRemitRef('');
    setRemitProofUrl('');
    setRemitNote('');
    setActiveSheet('remittance');
  };

  const openClaimSheet = (params?: {
    existing?: CourierClaimRecord;
    orderNo?: string | null;
    parcelId?: string | null;
    consignmentId?: string | null;
    category?: CourierClaimCategory;
    amountPoisha?: number;
    reasonBn?: string;
  }) => {
    setFeedback(null);
    const existing = params?.existing;
    if (existing) {
      setEditingClaimId(existing.claimId);
      setClaimProvider(existing.courierProvider);
      setClaimOrderNo(existing.orderNo === 'STANDALONE' ? '' : existing.orderNo);
      setClaimParcelId(existing.parcelId ?? '');
      setClaimConsignmentId(existing.consignmentId === '—' ? '' : existing.consignmentId);
      setClaimCategory(existing.claimCategory ?? 'short_payment');
      setClaimAmountTaka(String(existing.claimAmountPoisha / 100));
      setClaimResolvedTaka(String((existing.resolvedAmountPoisha ?? 0) / 100));
      setClaimStatus(existing.status);
      setClaimReason(existing.reasonBn);
      setClaimResolutionNote(existing.resolutionNoteBn ?? '');
      setClaimProofUrl(existing.proofUrl ?? '');
    } else {
      setEditingClaimId(undefined);
      setClaimProvider(ledgerProviderForSlug(selectedSlug));
      setClaimOrderNo(params?.orderNo ?? '');
      setClaimParcelId(params?.parcelId ?? '');
      setClaimConsignmentId(params?.consignmentId ?? '');
      setClaimCategory(params?.category ?? 'short_payment');
      setClaimAmountTaka(String((params?.amountPoisha ?? 0) / 100));
      setClaimResolvedTaka('0');
      setClaimStatus('open');
      setClaimReason(params?.reasonBn ?? '');
      setClaimResolutionNote('');
      setClaimProofUrl('');
    }
    setActiveSheet('claim');
  };

  // --- Mutations ---
  const handleSaveParcel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSafeProofUrl(parcelProofUrl)) {
      setFeedback({ type: 'error', text: t('প্রুফ লিংক অবশ্যই https://, http:// বা / হতে হবে।', 'Proof URL must start with https://, http://, or /.') });
      return;
    }
    const dist = districtRates.find((d) => d.districtId === parcelDistrictId);
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'upsert_manual_courier_parcel',
          parcelId: editingParcelId,
          isStandalone: parcelStandalone,
          orderNo: parcelStandalone ? null : parcelOrderNo || null,
          courierProvider: parcelProvider,
          deliveryMethodBn: parcelDeliveryMethod,
          consignmentId: parcelConsignmentId || undefined,
          trackingCode: parcelTrackingCode || undefined,
          districtId: parcelDistrictId || null,
          districtNameBn: dist?.districtNameBn,
          upazilaNameBn: parcelUpazilaName,
          destinationAddressBn: parcelAddress || dist?.districtNameBn || 'বাংলাদেশ',
          dispatchedAt: parcelDispatchedAt ? new Date(parcelDispatchedAt).toISOString() : undefined,
          deliveredAt: parcelDeliveredAt ? new Date(parcelDeliveredAt).toISOString() : null,
          collectableCodPoisha: parseTakaToPoisha(parcelCodTaka),
          courierChargePoisha: parseTakaToPoisha(parcelChargeTaka),
          riderName: parcelRiderName || null,
          riderPhone: parcelRiderPhone || null,
          status: parcelStatus,
          proofRef: parcelProofRef || null,
          proofUrl: parcelProofUrl || null,
          noteBn: parcelNote,
        }),
      });
      const data = (await res.json()) as { success?: boolean; errorBn?: string; parcel?: ManualCourierParcelRecord };
      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: data.errorBn ?? t('পার্সেল সংরক্ষণ করা যায়নি।', 'Could not save parcel.') });
        return;
      }
      setActiveSheet('none');
      setEditingParcelId(undefined);
      setFeedback({
        type: 'success',
        text: t(`পার্সেল ${data.parcel?.parcelId ?? ''} সংরক্ষিত হয়েছে।`, `Parcel ${data.parcel?.parcelId ?? ''} saved.`),
      });
      await onRefreshWorkspace();
    } catch {
      setFeedback({ type: 'error', text: t('নেটওয়ার্ক ত্রুটি।', 'Network error.') });
    } finally {
      setSaving(false);
    }
  };

  const handleQuickParcelStatus = async (parcel: ManualCourierParcelRecord, nextStatus: ManualParcelStatus) => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'upsert_manual_courier_parcel',
          parcelId: parcel.parcelId,
          isStandalone: parcel.isStandalone,
          orderNo: parcel.orderNo,
          courierProvider: parcel.courierProvider,
          deliveryMethodBn: parcel.deliveryMethodBn,
          consignmentId: parcel.consignmentId,
          trackingCode: parcel.trackingCode,
          districtId: parcel.districtId,
          districtNameBn: parcel.districtNameBn,
          upazilaNameBn: parcel.upazilaNameBn,
          destinationAddressBn: parcel.destinationAddressBn,
          dispatchedAt: parcel.dispatchedAt,
          deliveredAt: nextParcelDeliveredAt(parcel.deliveredAt, nextStatus),
          collectableCodPoisha: parcel.collectableCodPoisha,
          courierChargePoisha: parcel.courierChargePoisha,
          riderName: parcel.riderName,
          riderPhone: parcel.riderPhone,
          status: nextStatus,
          proofRef: parcel.proofRef,
          proofUrl: parcel.proofUrl,
          noteBn: parcel.noteBn,
        }),
      });
      const data = (await res.json()) as { success?: boolean; errorBn?: string };
      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: data.errorBn ?? t('স্ট্যাটাস আপডেট হয়নি।', 'Status update failed.') });
        return;
      }
      setFeedback({
        type: 'success',
        text: t(
          `পার্সেল ${parcel.parcelId} "${PARCEL_STATUS_META[nextStatus].bn}" হিসেবে আপডেট হয়েছে।`,
          `Parcel ${parcel.parcelId} updated to ${PARCEL_STATUS_META[nextStatus].en}.`
        ),
      });
      await onRefreshWorkspace();
    } catch {
      setFeedback({ type: 'error', text: t('নেটওয়ার্ক ত্রুটি।', 'Network error.') });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveRemittance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSafeProofUrl(remitProofUrl)) {
      setFeedback({ type: 'error', text: t('প্রুফ লিংক বৈধ নয়।', 'Invalid proof URL.') });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'record_manual_courier_remittance',
          isStandalone: remitStandalone,
          parcelId: remitStandalone ? null : remitParcelId || null,
          orderNo: remitStandalone ? null : remitOrderNo || null,
          courierProvider: remitProvider,
          consignmentId: remitConsignmentId || undefined,
          settlementRef: remitRef,
          paymentChannelBn: remitChannel,
          expectedCodPoisha: parseTakaToPoisha(remitExpectedCodTaka),
          courierFeeDeductedPoisha: parseTakaToPoisha(remitFeeTaka),
          adjustmentPoisha: parseTakaToPoisha(remitAdjTaka),
          remittedAmountPoisha: parseTakaToPoisha(remitReceivedTaka),
          settledAt: remitSettledAt ? new Date(remitSettledAt).toISOString() : undefined,
          proofUrl: remitProofUrl || null,
          noteBn: remitNote,
        }),
      });
      const data = (await res.json()) as { success?: boolean; errorBn?: string };
      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: data.errorBn ?? t('রেমিট্যান্স রেকর্ড করা যায়নি।', 'Could not record remittance.') });
        return;
      }
      setActiveSheet('none');
      setFeedback({
        type: 'success',
        text: t(`পেমেন্ট গ্রহণ (Ref: ${remitRef}) লেজারে যুক্ত হয়েছে।`, `Remittance (Ref: ${remitRef}) recorded.`),
      });
      await onRefreshWorkspace();
    } catch {
      setFeedback({ type: 'error', text: t('নেটওয়ার্ক ত্রুটি।', 'Network error.') });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSafeProofUrl(claimProofUrl)) {
      setFeedback({ type: 'error', text: t('প্রুফ লিংক বৈধ নয়।', 'Invalid proof URL.') });
      return;
    }
    const amountPoisha = parseTakaToPoisha(claimAmountTaka);
    if (amountPoisha <= 0) {
      setFeedback({ type: 'error', text: t('ক্লেইম টাকার পরিমাণ ০-এর বেশি হতে হবে।', 'Claim amount must be greater than 0.') });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'upsert_courier_claim',
          claimId: editingClaimId,
          courierProvider: claimProvider,
          orderNo: claimOrderNo.trim() || null,
          parcelId: claimParcelId.trim() || null,
          consignmentId: claimConsignmentId.trim() || undefined,
          claimCategory,
          claimAmountPoisha: amountPoisha,
          resolvedAmountPoisha: parseTakaToPoisha(claimResolvedTaka),
          reasonBn: claimReason.trim(),
          resolutionNoteBn: claimResolutionNote.trim() || undefined,
          proofUrl: claimProofUrl.trim() || undefined,
          status: claimStatus,
        }),
      });
      const data = (await res.json()) as { success?: boolean; errorBn?: string; claim?: CourierClaimRecord };
      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: data.errorBn ?? t('ক্লেইম সংরক্ষণ করা যায়নি।', 'Could not save claim.') });
        return;
      }
      setActiveSheet('none');
      setEditingClaimId(undefined);
      setFeedback({
        type: 'success',
        text: t(`ক্লেইম ${data.claim?.claimId ?? ''} সংরক্ষিত হয়েছে।`, `Claim ${data.claim?.claimId ?? ''} saved.`),
      });
      await onRefreshWorkspace();
    } catch {
      setFeedback({ type: 'error', text: t('নেটওয়ার্ক ত্রুটি।', 'Network error.') });
    } finally {
      setSaving(false);
    }
  };

  // --- Hub API / Settings Mutations ---
  const handleQuickHubPatch = async (
    slug: string,
    patch: Record<string, unknown>,
    successBn: string,
    successEn: string
  ) => {
    if (!isSuperAdmin || busyAction) return;
    setBusyAction(`patch:${slug}`);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/couriers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'upsert_provider', slug, ...patch }),
      });
      const data = (await res.json()) as { success?: boolean; errorBn?: string; errorEn?: string };
      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: (bn ? data.errorBn : data.errorEn) || t('আপডেট ব্যর্থ।', 'Update failed.') });
        return;
      }
      setFeedback({ type: 'success', text: bn ? successBn : successEn });
      await Promise.all([onRefreshHub(), onRefreshWorkspace()]);
    } catch {
      setFeedback({ type: 'error', text: t('নেটওয়ার্ক ত্রুটি।', 'Network error.') });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveHubSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const hub = activeProfile?.hubProvider;
    if (!hub || !isSuperAdmin || busyAction) return;
    setBusyAction('save_settings');
    setFeedback(null);
    try {
      const nonEmptyCreds: Record<string, string> = {};
      for (const [k, v] of Object.entries(cfgCredentials)) {
        if (v.trim()) nonEmptyCreds[k] = v.trim();
      }
      const res = await fetch('/api/admin/couriers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'upsert_provider',
          slug: hub.slug,
          name: cfgName.trim() || hub.name,
          nameBn: cfgNameBn.trim() || cfgName.trim() || hub.nameBn,
          environment: cfgEnv,
          defaultCodFeePercent: Math.max(0, Number(cfgCodFee) || 0),
          defaultDeliveryChargePoisha: Math.max(0, Math.round((Number(cfgDeliveryTaka) || 0) * 100)),
          trackingUrlTemplate: cfgTrackingTemplate.trim() || null,
          csvExportFormat: cfgCsvFormat.trim() || 'generic',
          ...(Object.keys(nonEmptyCreds).length > 0 ? { credentials: nonEmptyCreds } : {}),
          ...(cfgWebhookSecret.trim() ? { webhookSecret: cfgWebhookSecret.trim() } : {}),
          settings: {
            autoBookOnOutForDelivery: hub.mode === 'api' ? cfgAutoBook : false,
            defaultStoreId: cfgDefaultStoreId.trim() || null,
          },
        }),
      });
      const data = (await res.json()) as { success?: boolean; errorBn?: string; errorEn?: string };
      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: (bn ? data.errorBn : data.errorEn) || t('সেটিংস সেভ করা যায়নি।', 'Failed to save settings.') });
        return;
      }
      setCfgCredentials({});
      setCfgWebhookSecret('');
      setFeedback({
        type: 'success',
        text: t('কুরিয়ার কনফিগারেশন এনক্রিপ্টেড অবস্থায় সংরক্ষিত হয়েছে।', 'Courier configuration saved securely (AES-256-GCM).'),
      });
      await Promise.all([onRefreshHub(), onRefreshWorkspace()]);
    } catch {
      setFeedback({ type: 'error', text: t('নেটওয়ার্ক ত্রুটি।', 'Network error.') });
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearHubCredentials = async () => {
    const hub = activeProfile?.hubProvider;
    if (!hub || !isSuperAdmin || busyAction) return;
    setBusyAction('clear_creds');
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/couriers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'upsert_provider',
          slug: hub.slug,
          clearCredentials: true,
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        errorBn?: string;
        errorEn?: string;
        provider?: CourierProviderPublicDTO;
      };
      if (!res.ok || !data.success) {
        setFeedback({
          type: 'error',
          text: (bn ? data.errorBn : data.errorEn) || t('ক্রেডেনশিয়াল মুছে ফেলা যায়নি।', 'Failed to revoke credentials.'),
        });
        return;
      }
      setCfgCredentials({});
      setConfirmClearCreds(false);
      const stillHasEnv = Boolean(data.provider?.hasCredentials);
      setFeedback({
        type: 'success',
        text: stillHasEnv
          ? t(
              'সংরক্ষিত API ক্রেডেনশিয়াল মুছে ফেলা হয়েছে (তবে সার্ভার .env ফলব্যাক এখনো সক্রিয় আছে)।',
              'Saved API credentials removed (note: server .env fallback credentials are still active).'
            )
          : t(
              'API ক্রেডেনশিয়াল প্রত্যাহার ও মুছে ফেলা হয়েছে।',
              'API credentials revoked and removed.'
            ),
      });
      await Promise.all([onRefreshHub(), onRefreshWorkspace()]);
    } catch {
      setFeedback({ type: 'error', text: t('নেটওয়ার্ক ত্রুটি।', 'Network error.') });
    } finally {
      setBusyAction(null);
    }
  };

  const handleTestConnection = async (slug: string) => {
    if (!isSuperAdmin || busyAction) return;
    setBusyAction(`test:${slug}`);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/couriers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test_connection', slug }),
      });
      const data = (await res.json()) as { success?: boolean; messageBn?: string; messageEn?: string };
      setFeedback({
        type: data.success ? 'success' : 'error',
        text: (bn ? data.messageBn : data.messageEn) || (data.success ? 'Connected' : 'Connection failed'),
      });
      await onRefreshHub();
    } catch {
      setFeedback({ type: 'error', text: t('কানেকশন টেস্টে নেটওয়ার্ক ত্রুটি।', 'Network error during test.') });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRotateWebhookSecret = async (hub: CourierProviderPublicDTO) => {
    if (!isSuperAdmin || busyAction) return;
    setBusyAction(`rotate:${hub.slug}`);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/couriers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'rotate_webhook_secret', slug: hub.slug }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        rotatedSecretOnce?: string;
        errorBn?: string;
        errorEn?: string;
      };
      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: (bn ? data.errorBn : data.errorEn) || t('সিক্রেট রোটেট ব্যর্থ।', 'Rotation failed.') });
        return;
      }
      if (data.rotatedSecretOnce) {
        setRotatedSecret({ name: bn ? hub.nameBn : hub.name, secret: data.rotatedSecretOnce });
      }
      setFeedback({
        type: 'success',
        text: t('নতুন ওয়েবহুক সিক্রেট তৈরি হয়েছে — এখনই কপি করে রাখুন।', 'New webhook secret generated — copy it now.'),
      });
      await onRefreshHub();
    } catch {
      setFeedback({ type: 'error', text: t('নেটওয়ার্ক ত্রুটি।', 'Network error.') });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateCustomCourier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || busyAction) return;
    const normalizedSlug = newSlug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '');
    if (normalizedSlug.length < 2 || !newName.trim()) {
      setFeedback({ type: 'error', text: t('সঠিক slug (কমপক্ষে ২ অক্ষর) ও কুরিয়ারের নাম দিন।', 'Enter a valid slug and name.') });
      return;
    }
    setBusyAction('create_custom');
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/couriers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'upsert_provider',
          slug: normalizedSlug,
          name: newName.trim(),
          nameBn: newNameBn.trim() || newName.trim(),
          mode: 'manual',
          adapterType: 'manual',
          environment: 'production',
          isActive: true,
          defaultCodFeePercent: Math.max(0, Number(newCodFee) || 0),
          defaultDeliveryChargePoisha: Math.max(0, Math.round((Number(newDeliveryTaka) || 0) * 100)),
          trackingUrlTemplate: newTrackingTemplate.trim() || null,
          csvExportFormat: newCsvFormat.trim() || 'generic',
          settings: { autoBookOnOutForDelivery: false },
        }),
      });
      const data = (await res.json()) as { success?: boolean; errorBn?: string; errorEn?: string };
      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: (bn ? data.errorBn : data.errorEn) || t('কাস্টম কুরিয়ার যোগ করা যায়নি।', 'Failed to add custom courier.') });
        return;
      }
      setActiveSheet('none');
      setNewSlug('');
      setNewName('');
      setNewNameBn('');
      setNewTrackingTemplate('');
      setFeedback({
        type: 'success',
        text: t(`"${newNameBn || newName}" কুরিয়ার প্রোফাইল যুক্ত হয়েছে।`, `Courier profile "${newName}" added.`),
      });
      await Promise.all([onRefreshHub(), onRefreshWorkspace()]);
      onSelectProfile(normalizedSlug, 'settings');
    } catch {
      setFeedback({ type: 'error', text: t('নেটওয়ার্ক ত্রুটি।', 'Network error.') });
    } finally {
      setBusyAction(null);
    }
  };

  // Remittance live shortfall calculation
  const remitExpectedPoisha = parseTakaToPoisha(remitExpectedCodTaka);
  const remitFeePoisha = parseTakaToPoisha(remitFeeTaka);
  const remitAdjPoisha = parseTakaToPoisha(remitAdjTaka);
  const remitReceivedPoisha = parseTakaToPoisha(remitReceivedTaka);
  const remitNetExpectedPoisha = Math.max(0, remitExpectedPoisha - remitFeePoisha - remitAdjPoisha);
  const remitShortPoisha = remitExpectedPoisha > 0 ? Math.max(0, remitNetExpectedPoisha - remitReceivedPoisha) : 0;
  const remitExcessPoisha =
    remitExpectedPoisha > 0 ? Math.max(0, remitReceivedPoisha - remitNetExpectedPoisha) : 0;

  // ============================================================================
  // LEVEL 1: COURIER PROFILES DIRECTORY (No profile selected)
  // ============================================================================
  const filteredProfiles = React.useMemo(() => {
    const q = directorySearch.trim().toLowerCase();
    return unifiedProfiles.filter((p) => {
      if (directoryFilter === 'api' && p.mode !== 'api') return false;
      if (directoryFilter === 'manual' && p.mode !== 'manual') return false;
      if (directoryFilter === 'due' && (p.account?.netReceivablePoisha ?? 0) <= 0) return false;
      if (!q) return true;
      return `${p.name} ${p.nameBn} ${p.slug}`.toLowerCase().includes(q);
    });
  }, [unifiedProfiles, directoryFilter, directorySearch]);

  // ============================================================================
  // LEVEL 2: SELECTED PROFILE DATA SCOPING
  // ============================================================================
  const profileNeedle = detailSearch.trim().toLowerCase();
  const profileParcels = React.useMemo(() => {
    if (!activeProfile) return [];
    const target = activeProfile.slug;
    return manualCourierParcels.filter((p) => {
      if (p.courierProvider !== target) return false;
      if (stageFilter === 'transit' && p.status !== 'dispatched' && p.status !== 'in_transit') return false;
      if (stageFilter === 'delivered' && p.status !== 'delivered') return false;
      if (stageFilter === 'settled' && p.status !== 'settled') return false;
      if (stageFilter === 'returned' && p.status !== 'returned') return false;
      if (!profileNeedle) return true;
      return [p.parcelId, p.orderNo ?? '', p.consignmentId, p.trackingCode, p.districtNameBn, p.upazilaNameBn, p.destinationAddressBn, p.noteBn]
        .join(' ')
        .toLowerCase()
        .includes(profileNeedle);
    });
  }, [activeProfile, manualCourierParcels, stageFilter, profileNeedle]);

  const profileUnlinkedOrders = React.useMemo(() => {
    if (!activeProfile) return [];
    const target = activeProfile.slug;
    const loggedOrderNos = new Set(
      manualCourierParcels.filter((p) => p.orderNo).map((p) => p.orderNo!.trim().toUpperCase())
    );
    return orders.filter((o) => {
      if (o.orderNo && loggedOrderNos.has(o.orderNo.trim().toUpperCase())) return false;
      const prov = o.courierProvider?.trim() || 'manual';
      if (prov !== target) return false;
      if (stageFilter !== 'all') {
        const stg = courierStage(o.status);
        if (stageFilter === 'transit' && stg !== 'transit') return false;
        if (stageFilter === 'delivered' && (stg !== 'delivered' || o.paymentStatus === 'remitted')) return false;
        if (stageFilter === 'settled' && o.paymentStatus !== 'remitted') return false;
        if (stageFilter === 'returned' && o.status !== 'returned') return false;
      }
      if (!profileNeedle) return true;
      return [o.orderNo, o.trackingCode, o.consignmentId, o.districtNameBn, o.streetAddress]
        .some((v) => v?.toLowerCase().includes(profileNeedle));
    });
  }, [activeProfile, orders, manualCourierParcels, stageFilter, profileNeedle]);

  const profileRemittances = React.useMemo(() => {
    if (!activeProfile) return [];
    const target = activeProfile.slug;
    return remittanceLedger.filter((r) => {
      if (r.courierProvider !== target) return false;
      if (!profileNeedle) return true;
      return [r.orderNo, r.settlementRef, r.consignmentId, r.paymentChannelBn, r.noteBn]
        .some((v) => v?.toLowerCase().includes(profileNeedle));
    });
  }, [activeProfile, remittanceLedger, profileNeedle]);

  const profileClaims = React.useMemo(() => {
    if (!activeProfile) return [];
    const target = activeProfile.slug;
    return courierClaims.filter((c) => c.courierProvider === target);
  }, [activeProfile, courierClaims]);

  const profileWebhookLogs = React.useMemo(() => {
    if (!activeProfile) return [];
    return webhookLogs.filter((l) => l.providerSlug === activeProfile.slug);
  }, [activeProfile, webhookLogs]);

  return (
    <div className="space-y-5">
      {/* Feedback Banner */}
      {feedback && (
        <div
          role="status"
          className={`p-3.5 rounded-[var(--radius-md)] border text-xs font-semibold flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'border-success bg-surface text-success'
              : 'border-danger bg-surface text-danger'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-ink cursor-pointer"
            aria-label={t('বন্ধ করুন', 'Dismiss')}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {rotatedSecret && (
        <div role="alert" className="p-4 rounded-[var(--radius-md)] border border-warning bg-surface space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs font-bold text-ink">
            <span className="inline-flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 text-warning" aria-hidden="true" />
              {rotatedSecret.name} — {t('নতুন ওয়েবহুক সিক্রেট (শুধু একবার দেখানো হচ্ছে)', 'New Webhook Secret (Shown Once)')}
            </span>
            <button type="button" onClick={() => setRotatedSecret(null)} className="underline text-muted cursor-pointer">
              {t('বন্ধ করুন', 'Dismiss')}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <code className="px-2.5 py-1.5 rounded bg-bg border border-border text-xs font-mono break-all">
              {rotatedSecret.secret}
            </code>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void copyText('rotated_secret', rotatedSecret.secret)}
              className="min-h-[40px]"
            >
              {copiedKey === 'rotated_secret' ? <Check className="w-3.5 h-3.5 mr-1" /> : <Copy className="w-3.5 h-3.5 mr-1" />}
              {copiedKey === 'rotated_secret' ? t('কপি হয়েছে', 'Copied') : t('কপি করুন', 'Copy')}
            </Button>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* LEVEL 1: PROFILE DIRECTORY GRID                                      */}
      {/* ==================================================================== */}
      {!activeProfile ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-ink">
                {t('কুরিয়ার প্রোফাইলস (অ্যাকাউন্ট, পার্সেল ও API)', 'Courier Profiles (Accounts, Parcels & API)')}
              </h2>
              <p className="text-xs text-muted mt-0.5">
                {t(
                  'যেকোনো কুরিয়ার প্রোফাইলে ক্লিক করে তার ডিসপ্যাচড পার্সেল রেজিস্টার, পেমেন্ট লেজার, ক্লেইম ও API সেটিংস পরিচালনা করুন।',
                  'Select any courier profile to open its dedicated parcel register, remittance ledger, claims, and API settings.'
                )}
              </p>
            </div>
            {isSuperAdmin && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setActiveSheet('add_custom')}
                className="min-h-[44px] sm:min-h-[38px] whitespace-nowrap shrink-0"
                leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
              >
                {t('কাস্টম / ব্রাঞ্চ কুরিয়ার যোগ করুন', 'Add Custom Courier')}
              </Button>
            )}
          </div>

          {/* Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('প্রোফাইল ফিল্টার', 'Profile filter')}>
              {(
                [
                  ['all', t('সব প্রোফাইল', 'All')],
                  ['api', t('API অটোমেটেড', 'API Automated')],
                  ['manual', t('ম্যানুয়াল / ব্রাঞ্চ', 'Manual / Branch')],
                  ['due', t('পাওনা বাকি আছে', 'Balance Due')],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={directoryFilter === key}
                  onClick={() => setDirectoryFilter(key)}
                  className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-[var(--radius-sm)] border transition-colors cursor-pointer whitespace-nowrap ${
                    directoryFilter === key
                      ? 'border-ink bg-ink text-bg'
                      : 'border-border bg-surface text-muted hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
              <input
                type="search"
                value={directorySearch}
                onChange={(e) => setDirectorySearch(e.target.value)}
                placeholder={t('কুরিয়ার খুঁজুন…', 'Search courier…')}
                className="w-full min-h-[40px] pl-9 pr-3 py-1.5 text-base sm:text-xs bg-surface text-ink border border-border rounded-[var(--radius-md)]"
              />
            </div>
          </div>

          {/* Profile Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredProfiles.map((prof) => {
              const acct = prof.account;
              const netDue = acct?.netReceivablePoisha ?? 0;
              const overpayCredit = acct?.overpaymentCreditPoisha ?? 0;
              const openClaimsAmt = acct?.openClaimsPoisha ?? 0;
              const shortfallAmt = acct?.shortPaymentTotalPoisha ?? 0;
              return (
                <button
                  key={prof.slug}
                  type="button"
                  onClick={() => {
                    setStageFilter('all');
                    setDetailSearch('');
                    onSelectProfile(prof.slug, 'parcels');
                  }}
                  className="group text-left border border-border rounded-[var(--radius-md)] bg-surface p-4 hover:border-ink transition-colors cursor-pointer flex flex-col justify-between space-y-4"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              prof.isActive ? 'bg-success' : 'bg-muted/40'
                            }`}
                            aria-hidden="true"
                          />
                          <h3 className="font-bold text-sm text-ink truncate group-hover:underline">
                            {bn ? prof.nameBn : prof.name}
                          </h3>
                        </div>
                        <p className="text-[11px] text-muted mt-0.5">
                          {prof.mode === 'api'
                            ? `API · ${prof.environment === 'production' ? 'Production' : 'Sandbox'}`
                            : t('ম্যানুয়াল / ব্রাঞ্চ', 'Manual / Branch')}
                          {prof.isDefault ? ` · ${t('ডিফল্ট', 'Default')}` : ''}
                          {!prof.isActive ? ` · ${t('নিষ্ক্রিয়', 'Inactive')}` : ''}
                        </p>
                      </div>
                      <span className="font-mono text-[11px] text-muted shrink-0">
                        {formatLocaleNumber(acct?.totalParcelsSent ?? 0, locale)}{' '}
                        {t('পার্সেল', 'parcels')}
                      </span>
                    </div>
                  </div>

                  {/* Clean Tabular Key-Value Metrics */}
                  <div className="space-y-1.5 text-xs font-mono tabular-nums border-t border-border pt-3">
                    <div className="flex justify-between">
                      <span className="font-sans text-muted">{t('ইন-ট্রানজিট COD', 'In-Transit COD')}</span>
                      <span className="text-ink">
                        {formatPoishaToBdt(acct?.inTransitCodPoisha ?? 0, locale)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-sans text-muted">{t('ডেলিভারড COD', 'Delivered COD')}</span>
                      <span className="text-ink">
                        {formatPoishaToBdt(acct?.deliveredCollectableCodPoisha ?? 0, locale)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-sans text-muted">{t('প্রাপ্ত টাকা', 'Received')}</span>
                      <span className="text-success">
                        {formatPoishaToBdt(acct?.totalReceivedPoisha ?? 0, locale)}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-border pt-2 font-bold">
                      <span className="font-sans text-ink">{t('পাওনা বাকি', 'Net Owed')}</span>
                      <span className={netDue > 0 ? 'text-warning' : 'text-success'}>
                        {formatPoishaToBdt(netDue, locale)}
                      </span>
                    </div>
                  </div>

                  {/* Footer Cue */}
                  <div className="flex items-center justify-between gap-2 text-[11px] pt-1">
                    <span className="text-muted truncate">
                      {overpayCredit > 0 ? (
                        <span className="text-ink font-medium">
                          {t('ক্রেডিট:', 'Credit:')} {formatPoishaToBdt(overpayCredit, locale)}
                        </span>
                      ) : openClaimsAmt > 0 ? (
                        <span className="text-danger font-medium">
                          {t('ক্লেইম:', 'Claims:')} {formatPoishaToBdt(openClaimsAmt, locale)}
                        </span>
                      ) : shortfallAmt > 0 ? (
                        <span className="text-warning font-medium">
                          {t('ঘাটতি:', 'Shortfall:')} {formatPoishaToBdt(shortfallAmt, locale)}
                        </span>
                      ) : prof.mode === 'api' ? (
                        prof.hasCredentials
                          ? t('API ক্রেডেনশিয়াল সংরক্ষিত', 'API credentials ready')
                          : t('API সেটআপ বাকি', 'API setup needed')
                      ) : (
                        t('রেজিস্টার ও সেটিংস দেখুন', 'Open register & settings')
                      )}
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-ink shrink-0">
                      {t('বিস্তারিত', 'Open')}
                      <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        /* ================================================================== */
        /* LEVEL 2: DEDICATED FULL COURIER PROFILE DETAIL PANEL + BACK BUTTON */
        /* ================================================================== */
        <div className="space-y-5">
          {/* Top Breadcrumb & Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
            <div className="flex items-center gap-3 min-w-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onSelectProfile(null)}
                className="min-h-[44px] sm:min-h-[38px] whitespace-nowrap shrink-0"
                leftIcon={<ArrowLeft className="w-4 h-4" aria-hidden="true" />}
              >
                {t('সব প্রোফাইলে ফিরুন', 'Back to Profiles')}
              </Button>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base font-bold text-ink truncate">
                    {bn ? activeProfile.nameBn : activeProfile.name}
                  </h2>
                  <span className="text-[11px] font-mono text-muted">
                    {activeProfile.mode === 'api'
                      ? `API · ${activeProfile.environment}`
                      : t('ম্যানুয়াল / ব্রাঞ্চ', 'Manual')}
                    {activeProfile.isDefault ? ` · ${t('ডিফল্ট', 'Default')}` : ''}
                    {!activeProfile.isActive ? ` · ${t('নিষ্ক্রিয়', 'Inactive')}` : ''}
                  </span>
                </div>
                <p className="text-xs text-muted mt-0.5">
                  {t(
                    'এই কুরিয়ারের ডিসপ্যাচড পার্সেল রেজিস্টার, রেমিট্যান্স লেজার, ক্লেইম ও API কনফিগারেশন',
                    'Dedicated parcel register, remittance ledger, claims, and configuration for this courier'
                  )}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openParcelSheet()}
                className="min-h-[44px] sm:min-h-[36px] whitespace-nowrap shrink-0"
                leftIcon={<Plus className="w-3.5 h-3.5" aria-hidden="true" />}
              >
                {t('পার্সেল লগ', 'Log Dispatch')}
              </Button>
              {isSuperAdmin && (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => openRemittanceSheet({ courierProvider: ledgerProviderForSlug(activeProfile.slug) })}
                    className="min-h-[44px] sm:min-h-[36px] whitespace-nowrap shrink-0"
                    leftIcon={<Banknote className="w-3.5 h-3.5" aria-hidden="true" />}
                  >
                    {t('পেমেন্ট গ্রহণ', 'Record Remittance')}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => openClaimSheet()}
                    className="min-h-[44px] sm:min-h-[36px] whitespace-nowrap shrink-0"
                    leftIcon={<FileWarning className="w-3.5 h-3.5" aria-hidden="true" />}
                  >
                    {t('ক্লেইম / সমস্যা', 'File Claim')}
                  </Button>
                </>
              )}
            </div>
          </div>

          {/* 5-Cell Scoped Financial Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-5 border border-border rounded-[var(--radius-md)] bg-surface divide-y lg:divide-y-0 lg:divide-x divide-border overflow-hidden text-xs">
            <div className="p-3.5 space-y-0.5">
              <div className="text-muted">{t('ইন-ট্রানজিট COD', 'In-Transit COD')}</div>
              <div className="font-mono tabular-nums text-base font-bold text-ink">
                {formatPoishaToBdt(activeProfile.account?.inTransitCodPoisha ?? 0, locale)}
              </div>
              <div className="text-[11px] text-muted">
                {formatLocaleNumber(activeProfile.account?.inTransitParcels ?? 0, locale)} {t('পার্সেল', 'parcels')}
              </div>
            </div>
            <div className="p-3.5 space-y-0.5">
              <div className="text-muted">{t('ডেলিভারড COD', 'Delivered COD')}</div>
              <div className="font-mono tabular-nums text-base font-bold text-ink">
                {formatPoishaToBdt(activeProfile.account?.deliveredCollectableCodPoisha ?? 0, locale)}
              </div>
              <div className="text-[11px] text-muted">
                {formatLocaleNumber(activeProfile.account?.deliveredParcels ?? 0, locale)} {t('ডেলিভারড', 'delivered')} ·{' '}
                {formatLocaleNumber(activeProfile.account?.returnedParcels ?? 0, locale)} {t('রিটার্ন', 'RTO')}
              </div>
            </div>
            <div className="p-3.5 space-y-0.5">
              <div className="text-muted">{t('চার্জ ও সমন্বয়', 'Fees & Adjustments')}</div>
              <div className="font-mono tabular-nums text-base font-bold text-danger">
                -{formatPoishaToBdt(
                  (activeProfile.account?.totalCourierFeesPoisha ?? 0) +
                    (activeProfile.account?.totalAdjustmentsPoisha ?? 0),
                  locale
                )}
              </div>
              <div className="text-[11px] text-muted">
                {t('শর্ট-পে:', 'Shortfall:')}{' '}
                {formatPoishaToBdt(activeProfile.account?.shortPaymentTotalPoisha ?? 0, locale)}
              </div>
            </div>
            <div className="p-3.5 space-y-0.5">
              <div className="text-muted">{t('মোট প্রাপ্ত', 'Total Received')}</div>
              <div className="font-mono tabular-nums text-base font-bold text-success">
                {formatPoishaToBdt(activeProfile.account?.totalReceivedPoisha ?? 0, locale)}
              </div>
              <div className="text-[11px] text-muted">
                {formatLocaleNumber(profileRemittances.length, locale)} {t('টি জমা', 'receipts')}
              </div>
            </div>
            <div className="p-3.5 space-y-0.5 bg-bg/60 col-span-2 lg:col-span-1">
              <div className="font-semibold text-ink">{t('পাওনা বাকি', 'Net Receivable Owed')}</div>
              <div
                className={`font-mono tabular-nums text-base font-bold ${
                  (activeProfile.account?.netReceivablePoisha ?? 0) > 0 ? 'text-warning' : 'text-success'
                }`}
              >
                {formatPoishaToBdt(activeProfile.account?.netReceivablePoisha ?? 0, locale)}
              </div>
              <div className="text-[11px] text-muted space-y-0.5">
                {(activeProfile.account?.overpaymentCreditPoisha ?? 0) > 0 && (
                  <div className="text-ink font-medium">
                    {t('বাড়তি প্রাপ্ত (ক্রেডিট):', 'Overpayment credit:')}{' '}
                    {formatPoishaToBdt(activeProfile.account?.overpaymentCreditPoisha ?? 0, locale)}
                  </div>
                )}
                <div>
                  {t('চলমান ক্লেইম:', 'Open claims:')}{' '}
                  {formatPoishaToBdt(activeProfile.account?.openClaimsPoisha ?? 0, locale)}
                </div>
              </div>
            </div>
          </div>

          {/* Detail Sub-Tabs */}
          <div className="flex flex-wrap items-center gap-1 border-b border-border" role="tablist">
            {(
              [
                ['parcels', `${t('ডিসপ্যাচড পার্সেল ও অর্ডার রেজিস্টার', 'Dispatched Parcels & Register')} (${profileParcels.length + profileUnlinkedOrders.length})`],
                ['remittances', `${t('পেমেন্ট ও শর্ট-পে লেজার', 'Remittances')} (${profileRemittances.length})`],
                ['claims', `${t('ক্লেইম ও সমস্যা সমাধান', 'Claims & Disputes')} (${profileClaims.length})`],
                ['settings', t('API, ওয়েবহুক ও সেটিংস', 'API, Webhooks & Settings')],
              ] as Array<[ProfileDetailTab, string]>
            ).map(([tabKey, label]) => (
              <button
                key={tabKey}
                type="button"
                role="tab"
                aria-selected={detailTab === tabKey}
                onClick={() => onDetailTabChange(tabKey)}
                className={`min-h-[44px] px-4 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  detailTab === tabKey
                    ? 'border-ink text-ink'
                    : 'border-transparent text-muted hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* ============================================================== */}
          {/* SUB-TAB 1: DISPATCHED PARCELS & ORDER REGISTER                 */}
          {/* ============================================================== */}
          {detailTab === 'parcels' && (
            <div className="space-y-4">
              {/* Filter + Search Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ['all', t('সব', 'All')],
                      ['transit', t('পথে / ইন-ট্রানজিট', 'In-Transit')],
                      ['delivered', t('ডেলিভারড (বকেয়া)', 'Delivered (Due)')],
                      ['settled', t('নিষ্পন্ন', 'Settled')],
                      ['returned', t('রিটার্ন (RTO)', 'Returned')],
                    ] as const
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setStageFilter(k)}
                      className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-[var(--radius-sm)] border cursor-pointer transition-colors ${
                        stageFilter === k
                          ? 'border-ink bg-ink text-bg'
                          : 'border-border bg-surface text-muted hover:text-ink'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <div className="relative w-full sm:w-72">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
                  <input
                    type="search"
                    value={detailSearch}
                    onChange={(e) => setDetailSearch(e.target.value)}
                    placeholder={t('অর্ডার, পার্সেল, ট্র্যাকিং, জেলা…', 'Order, parcel, tracking, district…')}
                    className="w-full min-h-[40px] pl-9 pr-3 py-1.5 text-base sm:text-xs bg-surface text-ink border border-border rounded-[var(--radius-md)]"
                  />
                </div>
              </div>

              {profileParcels.length === 0 && profileUnlinkedOrders.length === 0 ? (
                <div className="border border-dashed border-border rounded-[var(--radius-md)] bg-surface py-10 px-4 text-center space-y-2">
                  <p className="text-sm font-semibold text-ink">
                    {t('এই কুরিয়ারে এই ফিল্টারে কোনো পার্সেল বা অর্ডার নেই।', 'No parcels or orders match this filter.')}
                  </p>
                  <p className="text-xs text-muted">
                    {t('নতুন ডিসপ্যাচ লগ করতে উপরের "পার্সেল লগ" বাটনে ক্লিক করুন।', 'Use "Log Dispatch" above to record a parcel for this courier.')}
                  </p>
                </div>
              ) : (
                <div className="border border-border rounded-[var(--radius-md)] bg-surface divide-y divide-border overflow-hidden">
                  {profileParcels.map((p) => {
                    const st = PARCEL_STATUS_META[p.status];
                    const trackHref = buildTrackingHref(
                      activeProfile.hubProvider?.trackingUrlTemplate,
                      p.trackingCode || p.consignmentId
                    );
                    const parcelNet = Math.max(0, p.collectableCodPoisha - p.courierChargePoisha);
                    return (
                      <div key={p.parcelId} className="p-4 hover:bg-bg/40 transition-colors space-y-3 text-xs">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-bold text-sm text-ink">{p.parcelId}</span>
                              {p.orderNo ? (
                                <button
                                  type="button"
                                  onClick={() => onOpenOrder?.(p.orderNo!)}
                                  className="font-mono text-xs font-semibold text-ink underline cursor-pointer"
                                >
                                  {p.orderNo}
                                </button>
                              ) : (
                                <span className="text-[11px] text-muted">{t('স্বতন্ত্র পার্সেল', 'Standalone')}</span>
                              )}
                              <span className="text-muted">·</span>
                              <span className={`font-semibold ${st.colorClass}`}>{bn ? st.bn : st.en}</span>
                            </div>
                            <div className="text-[11px] text-muted flex flex-wrap items-center gap-x-3 gap-y-0.5">
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="w-3 h-3" aria-hidden="true" />
                                {p.districtNameBn}
                                {p.upazilaNameBn ? `, ${p.upazilaNameBn}` : ''}
                                {p.destinationAddressBn ? ` — ${p.destinationAddressBn}` : ''}
                              </span>
                            </div>
                          </div>

                          <div className="text-right font-mono tabular-nums shrink-0">
                            <div className="text-sm font-bold text-ink">
                              COD {money(p.collectableCodPoisha)}
                            </div>
                            <div className="text-[11px] text-muted">
                              {t('চার্জ:', 'Fee:')} <span className="text-danger">-{money(p.courierChargePoisha)}</span>
                              {' · '}
                              {t('নিট:', 'Net:')} <strong className="text-ink">{money(parcelNet)}</strong>
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-muted">
                          <div>
                            <span className="font-semibold text-ink">{t('সময়:', 'Timing:')}</span>{' '}
                            <span className="font-mono">{safeDateTime(p.dispatchedAt, bn)}</span>
                            {p.deliveredAt && (
                              <span className="block text-success font-mono">
                                {t('ডেলিভারি:', 'Delivered:')} {safeDateTime(p.deliveredAt, bn)}
                              </span>
                            )}
                          </div>
                          <div>
                            <span className="font-semibold text-ink">{t('ট্র্যাকিং / কনসাইনমেন্ট:', 'Tracking / CN:')}</span>{' '}
                            {trackHref ? (
                              <a
                                href={trackHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-mono text-ink underline inline-flex items-center gap-1"
                              >
                                {p.trackingCode || p.consignmentId}
                                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                              </a>
                            ) : (
                              <span className="font-mono text-ink">
                                {p.trackingCode || '—'} / {p.consignmentId || '—'}
                              </span>
                            )}
                            {p.riderName && (
                              <span className="block">
                                {t('রাইডার:', 'Rider:')} {p.riderName} {p.riderPhone ? `(${p.riderPhone})` : ''}
                              </span>
                            )}
                          </div>
                          <div>
                            <span className="font-semibold text-ink">{t('প্রমাণ ও নোট:', 'Proof & Note:')}</span>{' '}
                            <span>{p.proofRef || p.noteBn || '—'}</span>
                            {isSafeProofHref(p.proofUrl) && (
                              <a
                                href={p.proofUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="ml-2 underline text-ink inline-flex items-center gap-0.5"
                              >
                                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                {t('প্রুফ', 'Proof')}
                              </a>
                            )}
                          </div>
                        </div>

                        {/* Minimalist Action Row */}
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {p.status === 'dispatched' && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={saving}
                              onClick={() => void handleQuickParcelStatus(p, 'in_transit')}
                              className="min-h-[36px]"
                            >
                              {t('ইন-ট্রানজিট করুন', 'Mark In-Transit')}
                            </Button>
                          )}
                          {(p.status === 'dispatched' || p.status === 'in_transit') && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={saving}
                              onClick={() => void handleQuickParcelStatus(p, 'delivered')}
                              className="min-h-[36px]"
                              leftIcon={<CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                            >
                              {t('ডেলিভারড (এসক্রো সিঙ্ক)', 'Mark Delivered')}
                            </Button>
                          )}
                          {isSuperAdmin && p.status !== 'settled' && p.status !== 'returned' && (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                openRemittanceSheet({
                                  parcelId: p.parcelId,
                                  orderNo: p.orderNo,
                                  courierProvider: p.courierProvider,
                                  consignmentId: p.consignmentId,
                                  expectedCodPoisha: p.collectableCodPoisha,
                                  feePoisha: p.courierChargePoisha,
                                })
                              }
                              className="min-h-[36px]"
                              leftIcon={<Banknote className="w-3.5 h-3.5" aria-hidden="true" />}
                            >
                              {t('পেমেন্ট গ্রহণ', 'Record Payment')}
                            </Button>
                          )}
                          {isSuperAdmin && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                openClaimSheet({
                                  orderNo: p.orderNo,
                                  parcelId: p.parcelId,
                                  consignmentId: p.consignmentId,
                                  amountPoisha: p.collectableCodPoisha || p.courierChargePoisha,
                                  category: p.status === 'returned' ? 'rto_dispute' : 'short_payment',
                                })
                              }
                              className="min-h-[36px]"
                            >
                              {t('ক্লেইম', 'Claim')}
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => openParcelSheet(p)}
                            className="min-h-[36px]"
                            leftIcon={<Edit3 className="w-3.5 h-3.5" aria-hidden="true" />}
                          >
                            {t('সম্পাদনা', 'Edit')}
                          </Button>
                        </div>
                      </div>
                    );
                  })}

                  {/* Unlinked Orders Assigned to This Courier */}
                  {profileUnlinkedOrders.map((o, idx) => (
                    <div
                      key={`${o.id ?? o.orderNo ?? 'unlinked'}-${idx}`}
                      className="p-4 bg-bg/30 hover:bg-bg/60 transition-colors flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => o.orderNo && onOpenOrder?.(o.orderNo)}
                            className="font-mono font-bold text-ink underline cursor-pointer"
                          >
                            {o.orderNo || '—'}
                          </button>
                          <span className="text-muted">·</span>
                          <span className="text-muted">{t('পার্সেল লগ করা বাকি', 'Not logged as parcel')}</span>
                          <span className="text-muted">·</span>
                          <span className="font-mono text-ink">{o.status}</span>
                        </div>
                        <div className="text-[11px] text-muted">
                          {o.districtNameBn || '—'}
                          {o.upazilaNameBn ? `, ${o.upazilaNameBn}` : ''} · {safeDateTime(o.createdAt, bn)}
                          {o.trackingCode ? ` · ${o.trackingCode}` : ''}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono tabular-nums font-bold text-ink mr-2">
                          {money(o.codCollectablePoisha)}
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => openParcelSheet(undefined, o.orderNo)}
                          className="min-h-[36px]"
                          leftIcon={<PackageCheck className="w-3.5 h-3.5" aria-hidden="true" />}
                        >
                          {t('পার্সেল লগ করুন', 'Log Dispatch')}
                        </Button>
                        {isSuperAdmin && (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              openRemittanceSheet({
                                orderNo: o.orderNo,
                                courierProvider: o.courierProvider ?? ledgerProviderForSlug(activeProfile.slug),
                                consignmentId: o.consignmentId,
                                expectedCodPoisha: o.codCollectablePoisha,
                                feePoisha: activeProfile.hubProvider?.defaultDeliveryChargePoisha ?? 6000,
                              })
                            }
                            className="min-h-[36px]"
                          >
                            {t('পেমেন্ট গ্রহণ', 'Record Payment')}
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* SUB-TAB 2: REMITTANCES & SHORTFALL LEDGER                      */}
          {/* ============================================================== */}
          {detailTab === 'remittances' && (
            <div className="border border-border rounded-[var(--radius-md)] bg-surface overflow-hidden">
              {profileRemittances.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <p className="text-sm font-semibold text-ink">
                    {t('এই কুরিয়ারের কোনো পেমেন্ট/রেমিট্যান্স রেকর্ড নেই।', 'No remittance receipts recorded for this courier yet.')}
                  </p>
                  {isSuperAdmin && (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => openRemittanceSheet({ courierProvider: ledgerProviderForSlug(activeProfile.slug) })}
                    >
                      {t('প্রথম পেমেন্ট রেকর্ড করুন', 'Record First Remittance')}
                    </Button>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs min-w-[760px] border-collapse">
                    <thead>
                      <tr className="border-b border-border bg-bg/60 text-[11px] font-semibold text-muted">
                        <th className="py-2.5 px-3">{t('তারিখ ও সময়', 'Settled Date')}</th>
                        <th className="py-2.5 px-3">{t('অর্ডার / পার্সেল / রেফারেন্স', 'Order / Ref')}</th>
                        <th className="py-2.5 px-3">{t('মাধ্যম ও প্রমাণ', 'Channel & Proof')}</th>
                        <th className="py-2.5 px-3 text-right">{t('প্রত্যাশিত COD', 'Expected COD')}</th>
                        <th className="py-2.5 px-3 text-right">{t('ফি ও সমন্বয়', 'Fees & Adj')}</th>
                        <th className="py-2.5 px-3 text-right">{t('প্রাপ্ত / ঘাটতি', 'Received / Shortfall')}</th>
                        <th className="py-2.5 px-3 text-right">{t('অ্যাকশন', 'Action')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border font-mono tabular-nums">
                      {profileRemittances.map((r, i) => (
                        <tr key={`${r.id}-${i}`} className="hover:bg-bg/40">
                          <td className="py-3 px-3 font-sans text-ink">
                            <span className="font-mono block">{safeDateTime(r.settledAt ?? r.createdAt, bn)}</span>
                            <span className="text-[11px] text-muted">{r.recordedByUsername}</span>
                          </td>
                          <td className="py-3 px-3">
                            <span className="font-bold text-ink block">{r.orderNo || 'STANDALONE'}</span>
                            <span className="text-[11px] text-muted block">Ref: {r.settlementRef || '—'}</span>
                          </td>
                          <td className="py-3 px-3 font-sans">
                            <span className="block text-ink">{r.paymentChannelBn || '—'}</span>
                            {isSafeProofHref(r.proofUrl) && (
                              <a
                                href={r.proofUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 underline text-ink text-[11px]"
                              >
                                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                {t('প্রুফ দেখুন', 'View proof')}
                              </a>
                            )}
                            {r.noteBn && <span className="block text-[11px] text-muted">{r.noteBn}</span>}
                          </td>
                          <td className="py-3 px-3 text-right text-ink">{money(r.expectedCodPoisha)}</td>
                          <td className="py-3 px-3 text-right text-danger">
                            -{money((r.courierFeeDeductedPoisha || 0) + (r.adjustmentPoisha || 0))}
                          </td>
                          <td className="py-3 px-3 text-right">
                            <strong className="text-success block">{money(r.remittedAmountPoisha)}</strong>
                            {r.shortPaymentPoisha > 0 && (
                              <span className="text-[11px] text-danger font-semibold block">
                                {t('ঘাটতি:', 'Short:')} {money(r.shortPaymentPoisha)}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right font-sans">
                            {isSuperAdmin && r.shortPaymentPoisha > 0 && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  openClaimSheet({
                                    orderNo: r.orderNo === 'STANDALONE' ? '' : r.orderNo,
                                    parcelId: r.parcelId,
                                    consignmentId: r.consignmentId,
                                    category: 'short_payment',
                                    amountPoisha: r.shortPaymentPoisha,
                                    reasonBn: `রেমিট্যান্স ${r.settlementRef}-এ ৳${r.shortPaymentPoisha / 100} শর্ট-পেমেন্ট ঘাটতি।`,
                                  })
                                }
                                className="min-h-[34px] whitespace-nowrap"
                              >
                                {t('ক্লেইম করুন', 'File Claim')}
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* SUB-TAB 3: REAL-WORLD CLAIMS, DISPUTES & RTO RESOLUTION        */}
          {/* ============================================================== */}
          {detailTab === 'claims' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <p className="text-muted">
                  {t(
                    'টাকা কম জমা (শর্ট-পেমেন্ট), অতিরিক্ত চার্জ, হারানো/ড্যামেজড পার্সেল বা রিটার্ন বিরোধ — সব ক্লেইম ও রিকভারি এখানে ট্র্যাক করুন।',
                    'Track short-payments, fee overcharges, lost/damaged parcels, and RTO disputes with recovery progress.'
                  )}
                </p>
                {isSuperAdmin && (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => openClaimSheet()}
                    className="min-h-[38px]"
                    leftIcon={<Plus className="w-3.5 h-3.5" aria-hidden="true" />}
                  >
                    {t('নতুন ক্লেইম দায়ের করুন', 'New Claim')}
                  </Button>
                )}
              </div>

              {profileClaims.length === 0 ? (
                <div className="border border-dashed border-border rounded-[var(--radius-md)] bg-surface py-10 px-4 text-center space-y-2">
                  <p className="text-sm font-semibold text-ink">
                    {t('এই কুরিয়ারে কোনো ক্লেইম বা ডিসপিউট নেই।', 'No claims or disputes filed for this courier.')}
                  </p>
                </div>
              ) : (
                <div className="border border-border rounded-[var(--radius-md)] bg-surface divide-y divide-border">
                  {profileClaims.map((c) => {
                    const cat = CLAIM_CATEGORY_LABELS[c.claimCategory ?? 'other'];
                    const st = CLAIM_STATUS_LABELS[c.status];
                    return (
                      <div key={c.claimId} className="p-4 flex flex-wrap items-start justify-between gap-3 text-xs">
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-ink">{c.claimId}</span>
                            <span className="text-muted">·</span>
                            <span className="font-semibold text-ink">{bn ? cat.bn : cat.en}</span>
                            <span className="text-muted">·</span>
                            <span className={`font-semibold ${st.colorClass}`}>{bn ? st.bn : st.en}</span>
                          </div>
                          <div className="text-[11px] text-muted font-mono">
                            {t('অর্ডার:', 'Order:')} {c.orderNo} · CN: {c.consignmentId} · {safeDateTime(c.createdAt, bn)}
                          </div>
                          <p className="text-ink break-words">{c.reasonBn}</p>
                          {c.resolutionNoteBn && (
                            <p className="text-[11px] text-muted">
                              <strong className="text-ink">{t('সমাধান নোট:', 'Resolution:')}</strong> {c.resolutionNoteBn}
                            </p>
                          )}
                          {isSafeProofHref(c.proofUrl) && (
                            <a
                              href={c.proofUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 underline text-ink text-[11px]"
                            >
                              <ExternalLink className="w-3 h-3" aria-hidden="true" />
                              {t('প্রুফ / স্ক্রিনশট', 'Proof / Screenshot')}
                            </a>
                          )}
                        </div>
                        <div className="text-right space-y-2 shrink-0">
                          <div className="font-mono tabular-nums">
                            <div className="text-sm font-bold text-danger">{money(c.claimAmountPoisha)}</div>
                            {(c.resolvedAmountPoisha ?? 0) > 0 && (
                              <div className="text-[11px] text-success">
                                {t('রিকভার্ড:', 'Recovered:')} {money(c.resolvedAmountPoisha)}
                              </div>
                            )}
                          </div>
                          {isSuperAdmin && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openClaimSheet({ existing: c })}
                              className="min-h-[36px]"
                            >
                              {t('স্ট্যাটাস / আপডেট', 'Update Claim')}
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* SUB-TAB 4: API, WEBHOOK & PROFILE SETTINGS                     */}
          {/* ============================================================== */}
          {detailTab === 'settings' && (
            <div className="space-y-5">
              {!activeProfile.hubProvider ? (
                <div className="border border-border rounded-[var(--radius-md)] bg-surface p-6 text-xs text-muted">
                  {t(
                    'এই প্রোফাইলটি হিস্টোরিক্যাল লেজার রেকর্ড। কাস্টম কুরিয়ার হিসেবে কনফিগার করতে প্রোফাইল লিস্ট থেকে যোগ করুন।',
                    'This profile comes from historical ledger records.'
                  )}
                </div>
              ) : (
                <>
                  {/* Quick Controls Header */}
                  <div className="border border-border rounded-[var(--radius-md)] bg-surface p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                        <ShieldCheck className={`w-4 h-4 ${hasEncryptionKey ? 'text-success' : 'text-warning'}`} aria-hidden="true" />
                        <span>
                          {hasEncryptionKey
                            ? t('AES-256-GCM ক্রেডেনশিয়াল এনক্রিপশন সক্রিয়', 'AES-256-GCM Credential Vault Ready')
                            : t(
                                'সার্ভারে COURIER_ENCRYPTION_KEY (বা CREDENTIALS_ENCRYPTION_KEY, ন্যূনতম ৩২ অক্ষর) সেট নেই — এনক্রিপ্টেড কী সেভ করতে এটি যোগ করুন।',
                                'Server COURIER_ENCRYPTION_KEY (or CREDENTIALS_ENCRYPTION_KEY, min 32 chars) is missing — set it to save encrypted credentials.'
                              )}
                        </span>
                      </div>
                      {activeProfile.hubProvider.settings.lastConnectionMessage && (
                        <p
                          className={`text-xs ${
                            activeProfile.hubProvider.settings.lastConnectionStatus === 'ok'
                              ? 'text-success'
                              : 'text-danger'
                          }`}
                        >
                          {t('শেষ কানেকশন টেস্ট:', 'Last connection check:')}{' '}
                          {activeProfile.hubProvider.settings.lastConnectionMessage}
                        </p>
                      )}
                    </div>

                    {isSuperAdmin && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant={activeProfile.hubProvider.isActive ? 'primary' : 'outline'}
                          disabled={Boolean(busyAction)}
                          onClick={() =>
                            void handleQuickHubPatch(
                              activeProfile.hubProvider!.slug,
                              { isActive: !activeProfile.hubProvider!.isActive },
                              `${activeProfile.nameBn} ${!activeProfile.hubProvider!.isActive ? 'চালু' : 'বন্ধ'} করা হয়েছে।`,
                              `${activeProfile.name} ${!activeProfile.hubProvider!.isActive ? 'enabled' : 'disabled'}.`
                            )
                          }
                          className="min-h-[44px]"
                        >
                          {activeProfile.hubProvider.isActive ? t('সক্রিয় (Active)', 'Active') : t('নিষ্ক্রিয় (Inactive)', 'Inactive')}
                        </Button>
                        {!activeProfile.hubProvider.isDefault && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={Boolean(busyAction)}
                            onClick={() =>
                              void handleQuickHubPatch(
                                activeProfile.hubProvider!.slug,
                                { isDefault: true, isActive: true },
                                `${activeProfile.nameBn} সিস্টেম ডিফল্ট কুরিয়ার করা হয়েছে।`,
                                `${activeProfile.name} set as default courier.`
                              )
                            }
                            className="min-h-[44px]"
                            leftIcon={<Star className="w-3.5 h-3.5" aria-hidden="true" />}
                          >
                            {t('সিস্টেম ডিফল্ট করুন', 'Set Default')}
                          </Button>
                        )}
                        {activeProfile.hubProvider.mode === 'api' && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={Boolean(busyAction)}
                            onClick={() => void handleTestConnection(activeProfile.hubProvider!.slug)}
                            className="min-h-[44px]"
                            leftIcon={<Activity className="w-3.5 h-3.5" aria-hidden="true" />}
                          >
                            {busyAction === `test:${activeProfile.hubProvider.slug}`
                              ? t('টেস্ট হচ্ছে…', 'Testing…')
                              : t('কানেকশন টেস্ট', 'Test Connection')}
                          </Button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Webhook URL & Secret Card (API couriers) */}
                  {activeProfile.hubProvider.mode === 'api' && (
                    <div className="border border-border rounded-[var(--radius-md)] bg-surface p-4 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-ink inline-flex items-center gap-1.5">
                          <Webhook className="w-4 h-4" aria-hidden="true" />
                          {t('ওয়েবহুক এন্ডপয়েন্ট ও সিক্রেট', 'Webhook Endpoint & Secret')}
                        </span>
                        <span className="font-mono text-muted">
                          {activeProfile.hubProvider.hasWebhookSecret
                            ? `${t('সিক্রেট:', 'Secret:')} ${activeProfile.hubProvider.webhookSecretMasked}`
                            : t('সিক্রেট সেট নেই', 'No secret configured')}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <code className="flex-1 min-w-[200px] px-3 py-2 rounded-[var(--radius-sm)] bg-bg border border-border font-mono text-[11px] break-all">
                          {typeof window !== 'undefined'
                            ? `${window.location.origin}${activeProfile.hubProvider.webhookPath}`
                            : activeProfile.hubProvider.webhookPath}
                        </code>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            void copyText(
                              `wh_${activeProfile.hubProvider!.slug}`,
                              typeof window !== 'undefined'
                                ? `${window.location.origin}${activeProfile.hubProvider!.webhookPath}`
                                : activeProfile.hubProvider!.webhookPath
                            )
                          }
                          className="min-h-[38px]"
                        >
                          {copiedKey === `wh_${activeProfile.hubProvider.slug}` ? (
                            <Check className="w-3.5 h-3.5 mr-1" />
                          ) : (
                            <Copy className="w-3.5 h-3.5 mr-1" />
                          )}
                          {copiedKey === `wh_${activeProfile.hubProvider.slug}` ? t('কপি হয়েছে', 'Copied') : t('URL কপি', 'Copy URL')}
                        </Button>
                        {isSuperAdmin && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={Boolean(busyAction)}
                            onClick={() => void handleRotateWebhookSecret(activeProfile.hubProvider!)}
                            className="min-h-[38px]"
                            leftIcon={<KeyRound className="w-3.5 h-3.5" aria-hidden="true" />}
                          >
                            {t('সিক্রেট রোটেট', 'Rotate Secret')}
                          </Button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Configuration & Encrypted Credentials Form */}
                  <form
                    onSubmit={handleSaveHubSettings}
                    className="border border-border rounded-[var(--radius-md)] bg-surface p-5 space-y-4 text-xs"
                  >
                    <h3 className="text-sm font-bold text-ink flex items-center gap-1.5">
                      <Settings2 className="w-4 h-4" aria-hidden="true" />
                      <span>{t('প্রোফাইল সেটিংস ও ক্রেডেনশিয়াল', 'Profile Settings & Credentials')}</span>
                    </h3>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <label className="block space-y-1">
                        <span className="font-semibold text-ink">{t('নাম (English)', 'Name (English)')}</span>
                        <input
                          className={inputCls}
                          value={cfgName}
                          onChange={(e) => setCfgName(e.target.value)}
                          disabled={!isSuperAdmin}
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="font-semibold text-ink">{t('নাম (বাংলা)', 'Name (Bangla)')}</span>
                        <input
                          className={inputCls}
                          value={cfgNameBn}
                          onChange={(e) => setCfgNameBn(e.target.value)}
                          disabled={!isSuperAdmin}
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="font-semibold text-ink">{t('ডিফল্ট COD ফি (%)', 'Default COD Fee (%)')}</span>
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          max="20"
                          className={cn(inputCls, 'font-mono')}
                          value={cfgCodFee}
                          onChange={(e) => setCfgCodFee(e.target.value)}
                          disabled={!isSuperAdmin}
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="font-semibold text-ink">{t('ডিফল্ট ডেলিভারি চার্জ (৳)', 'Default Charge (৳)')}</span>
                        <input
                          type="number"
                          min="0"
                          className={cn(inputCls, 'font-mono')}
                          value={cfgDeliveryTaka}
                          onChange={(e) => setCfgDeliveryTaka(e.target.value)}
                          disabled={!isSuperAdmin}
                        />
                      </label>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      <label className="block space-y-1 sm:col-span-2">
                        <span className="font-semibold text-ink">
                          {t('ট্র্যাকিং URL টেমপ্লেট ({tracking_code})', 'Tracking URL Template ({tracking_code})')}
                        </span>
                        <input
                          className={cn(inputCls, 'font-mono')}
                          value={cfgTrackingTemplate}
                          onChange={(e) => setCfgTrackingTemplate(e.target.value)}
                          placeholder="https://portal.example.com/track/{tracking_code}"
                          disabled={!isSuperAdmin}
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="font-semibold text-ink">{t('বাল্ক CSV ফরম্যাট', 'Bulk CSV Format')}</span>
                        <select
                          className={inputCls}
                          value={cfgCsvFormat}
                          onChange={(e) => setCfgCsvFormat(e.target.value)}
                          disabled={!isSuperAdmin}
                        >
                          <option value="pathao">Pathao (14-Column)</option>
                          <option value="steadfast">Steadfast (6-Column)</option>
                          <option value="bd_post">BD Post (18-Column)</option>
                          <option value="redx">RedX Bulk CSV</option>
                          <option value="carrybee">CarryBee Bulk CSV</option>
                          <option value="paperfly">Paperfly WINGS CSV</option>
                          <option value="ecourier">eCourier Bulk CSV</option>
                          <option value="generic">Generic / Branch CSV</option>
                        </select>
                      </label>
                    </div>

                    {activeProfile.hubProvider.mode === 'api' && (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-border">
                          <label className="block space-y-1">
                            <span className="font-semibold text-ink">{t('এনভায়রনমেন্ট', 'Environment')}</span>
                            <select
                              className={inputCls}
                              value={cfgEnv}
                              onChange={(e) => setCfgEnv(e.target.value as CourierEnvironment)}
                              disabled={!isSuperAdmin}
                            >
                              <option value="sandbox">Sandbox (Test)</option>
                              <option value="production">Production (Live)</option>
                            </select>
                          </label>
                          <label className="block space-y-1">
                            <span className="font-semibold text-ink">{t('ডিফল্ট Store ID', 'Default Store ID')}</span>
                            <input
                              className={cn(inputCls, 'font-mono')}
                              value={cfgDefaultStoreId}
                              onChange={(e) => setCfgDefaultStoreId(e.target.value)}
                              disabled={!isSuperAdmin}
                            />
                          </label>
                          <label className="flex items-center gap-2 pt-6 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={cfgAutoBook}
                              onChange={(e) => setCfgAutoBook(e.target.checked)}
                              disabled={!isSuperAdmin}
                            />
                            <span className="font-semibold text-ink">
                              {t('Out for Delivery হলে অটো-বুক', 'Auto-book on Out for Delivery')}
                            </span>
                          </label>
                        </div>

                        {/* Encrypted Credentials Inputs */}
                        <div className="space-y-2.5 pt-2 border-t border-border">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-ink">
                              {t('এনক্রিপ্টেড API ক্রেডেনশিয়াল (খালি রাখলে আগের মান অপরিবর্তিত থাকবে)', 'Encrypted API Credentials (leave blank to keep existing)')}
                            </span>
                            {Object.keys(activeProfile.hubProvider.credentialsMaskedPreview).length > 0 && (
                              <span className="font-mono text-[11px] text-muted">
                                {Object.entries(activeProfile.hubProvider.credentialsMaskedPreview)
                                  .slice(0, 3)
                                  .map(([k, v]) => `${k}: ${v}`)
                                  .join(' · ')}
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                            {(ADAPTER_CREDENTIAL_FIELDS[activeProfile.hubProvider.adapterType] ?? []).map((spec) => (
                              <label key={spec.key} className="block space-y-1">
                                <span className="font-medium text-ink">
                                  {bn ? spec.labelBn : spec.labelEn}
                                </span>
                                <input
                                  type={spec.type}
                                  className={cn(inputCls, 'font-mono')}
                                  value={cfgCredentials[spec.key] ?? ''}
                                  onChange={(e) =>
                                    setCfgCredentials((prev) => ({ ...prev, [spec.key]: e.target.value }))
                                  }
                                  placeholder={
                                    activeProfile.hubProvider?.credentialsMaskedPreview[spec.key] ||
                                    spec.placeholder
                                  }
                                  autoComplete="off"
                                  disabled={!isSuperAdmin}
                                />
                              </label>
                            ))}
                            <label className="block space-y-1">
                              <span className="font-medium text-ink">
                                {t('কাস্টম ওয়েবহুক সিক্রেট (ঐচ্ছিক)', 'Custom Webhook Secret (Optional)')}
                              </span>
                              <input
                                type="password"
                                className={cn(inputCls, 'font-mono')}
                                value={cfgWebhookSecret}
                                onChange={(e) => setCfgWebhookSecret(e.target.value)}
                                placeholder={activeProfile.hubProvider.webhookSecretMasked || '••••••••'}
                                autoComplete="off"
                                disabled={!isSuperAdmin}
                              />
                            </label>
                          </div>
                        </div>
                      </>
                    )}

                    {isSuperAdmin && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border">
                        <div className="flex flex-wrap items-center gap-2">
                          {activeProfile.hubProvider.mode === 'api' &&
                            Object.keys(activeProfile.hubProvider.credentialsMaskedPreview).length > 0 &&
                            (confirmClearCreds ? (
                              <>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  isLoading={busyAction === 'clear_creds'}
                                  disabled={Boolean(busyAction)}
                                  onClick={() => void handleClearHubCredentials()}
                                  className="min-h-[44px] border-danger/50 text-danger"
                                >
                                  {t('হ্যাঁ, কী প্রত্যাহার করুন', 'Confirm Revoke')}
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  disabled={Boolean(busyAction)}
                                  onClick={() => setConfirmClearCreds(false)}
                                  className="min-h-[44px]"
                                >
                                  {t('বাতিল', 'Cancel')}
                                </Button>
                              </>
                            ) : (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={Boolean(busyAction)}
                                onClick={() => setConfirmClearCreds(true)}
                                className="min-h-[44px]"
                              >
                                {t('ক্রেডেনশিয়াল প্রত্যাহার', 'Revoke Credentials')}
                              </Button>
                            ))}
                        </div>
                        <Button
                          type="submit"
                          variant="primary"
                          size="sm"
                          isLoading={busyAction === 'save_settings'}
                          disabled={Boolean(busyAction)}
                          className="min-h-[44px]"
                        >
                          {t('কনফিগারেশন সংরক্ষণ করুন', 'Save Configuration')}
                        </Button>
                      </div>
                    )}
                  </form>

                  {/* Provider-Scoped Webhook Logs */}
                  {activeProfile.hubProvider.mode === 'api' && isSuperAdmin && (
                    <div className="border border-border rounded-[var(--radius-md)] bg-surface overflow-hidden">
                      <div className="px-4 py-3 border-b border-border flex items-center justify-between">
                        <h4 className="text-xs font-bold text-ink">
                          {t('এই কুরিয়ারের ওয়েবহুক লগ', 'Webhook Diagnostics Log')} ({profileWebhookLogs.length})
                        </h4>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void onRefreshHub()}
                          leftIcon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
                        >
                          {t('রিফ্রেশ', 'Refresh')}
                        </Button>
                      </div>
                      {profileWebhookLogs.length === 0 ? (
                        <p className="p-4 text-xs text-muted">
                          {t('এখনো কোনো ইনকামিং ওয়েবহুক লগ পাওয়া যায়নি।', 'No incoming webhook logs yet.')}
                        </p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs border-collapse">
                            <thead>
                              <tr className="border-b border-border bg-bg/60 text-[11px] text-muted">
                                <th className="py-2 px-3">{t('সময়', 'Received')}</th>
                                <th className="py-2 px-3">{t('ভেরিফিকেশন', 'Verification')}</th>
                                <th className="py-2 px-3">{t('অর্ডার / CN', 'Order / CN')}</th>
                                <th className="py-2 px-3">{t('স্ট্যাটাস', 'Status')}</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border font-mono">
                              {profileWebhookLogs.slice(0, 20).map((log) => (
                                <tr key={log.id}>
                                  <td className="py-2 px-3 text-[11px]">{safeDateTime(log.receivedAt, bn)}</td>
                                  <td className="py-2 px-3">
                                    <span
                                      className={
                                        log.verificationStatus === 'verified' ||
                                        log.verificationStatus === 'handshake'
                                          ? 'text-success font-semibold'
                                          : 'text-danger font-semibold'
                                      }
                                    >
                                      {log.verificationStatus}
                                    </span>
                                    {log.verificationError ? (
                                      <span className="block text-[10px] text-muted">
                                        {log.verificationError}
                                      </span>
                                    ) : null}
                                  </td>
                                  <td className="py-2 px-3">
                                    {log.matchedOrderNo || log.consignmentId || '—'}
                                  </td>
                                  <td className="py-2 px-3 font-sans">
                                    {log.processingStatus}
                                    {log.normalizedStatus ? ` -> ${log.normalizedStatus}` : ''}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* SLIDE-OVER SHEETS: PARCEL / REMITTANCE / CLAIM / ADD CUSTOM COURIER  */}
      {/* ==================================================================== */}

      {/* Sheet 1: Log / Edit Parcel Dispatch */}
      <ResponsiveSheet
        open={activeSheet === 'parcel'}
        onOpenChange={(open) => !open && setActiveSheet('none')}
        title={
          editingParcelId
            ? t(`পার্সেল সম্পাদনা (${editingParcelId})`, `Edit Parcel (${editingParcelId})`)
            : t('নতুন পার্সেল / ডিসপ্যাচ লগ', 'Log Courier Parcel Dispatch')
        }
      >
        <form onSubmit={handleSaveParcel} className="space-y-3 text-xs">
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant={!parcelStandalone ? 'primary' : 'outline'}
              onClick={() => setParcelStandalone(false)}
            >
              {t('অর্ডার-লিঙ্কড', 'Order-Linked')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={parcelStandalone ? 'primary' : 'outline'}
              onClick={() => setParcelStandalone(true)}
            >
              {t('স্বতন্ত্র পার্সেল', 'Standalone')}
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {!parcelStandalone && (
              <label className="block space-y-1">
                <span className="font-semibold text-ink">{t('অর্ডার নম্বর *', 'Linked Order *')}</span>
                <select
                  className={cn(inputCls, 'font-mono')}
                  value={parcelOrderNo}
                  onChange={(e) => applyOrderDefaultsToParcelForm(e.target.value)}
                  required={!parcelStandalone}
                >
                  <option value="">{t('— অর্ডার বেছে নিন —', '— Select order —')}</option>
                  {orders.map((o) => (
                    <option key={o.orderNo} value={o.orderNo}>
                      {o.orderNo} ({formatPoishaToBdt(o.codCollectablePoisha ?? 0, locale)})
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('কুরিয়ার *', 'Courier *')}</span>
              <select
                className={inputCls}
                value={parcelProvider}
                onChange={(e) => setParcelProvider(e.target.value as CourierProvider)}
              >
                {KNOWN_PROVIDERS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('ডেলিভারি ধরন *', 'Delivery Method *')}</span>
              <input
                className={inputCls}
                value={parcelDeliveryMethod}
                onChange={(e) => setParcelDeliveryMethod(e.target.value)}
                required
              />
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('স্ট্যাটাস *', 'Status *')}</span>
              <select
                className={inputCls}
                value={parcelStatus}
                onChange={(e) => setParcelStatus(e.target.value as ManualParcelStatus)}
              >
                {(Object.keys(PARCEL_STATUS_META) as ManualParcelStatus[])
                  .filter((st) => canSelectParcelStatus(st, parcelStatus))
                  .map((st) => (
                    <option key={st} value={st}>
                      {bn ? PARCEL_STATUS_META[st].bn : PARCEL_STATUS_META[st].en}
                    </option>
                  ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('কনসাইনমেন্ট আইডি', 'Consignment ID')}</span>
              <input
                className={cn(inputCls, 'font-mono')}
                value={parcelConsignmentId}
                onChange={(e) => setParcelConsignmentId(e.target.value)}
              />
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('ট্র্যাকিং কোড', 'Tracking Code')}</span>
              <input
                className={cn(inputCls, 'font-mono')}
                value={parcelTrackingCode}
                onChange={(e) => setParcelTrackingCode(e.target.value)}
              />
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('সংগ্রহযোগ্য COD (৳) *', 'Collectable COD (৳) *')}</span>
              <input
                type="number"
                step="0.01"
                min="0"
                className={cn(inputCls, 'font-mono')}
                value={parcelCodTaka}
                onChange={(e) => setParcelCodTaka(e.target.value)}
                required
              />
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('কুরিয়ার ফি (৳) *', 'Courier Charge (৳) *')}</span>
              <input
                type="number"
                step="0.01"
                min="0"
                className={cn(inputCls, 'font-mono')}
                value={parcelChargeTaka}
                onChange={(e) => setParcelChargeTaka(e.target.value)}
                required
              />
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('জেলা', 'District')}</span>
              <select
                className={inputCls}
                value={parcelDistrictId}
                onChange={(e) => setParcelDistrictId(Number(e.target.value))}
              >
                {districtRates.map((d) => (
                  <option key={d.districtId} value={d.districtId}>
                    {bn ? d.districtNameBn : d.districtNameEn}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('উপজেলা / থানা', 'Upazila / Area')}</span>
              <input
                className={inputCls}
                value={parcelUpazilaName}
                onChange={(e) => setParcelUpazilaName(e.target.value)}
              />
            </label>

            <label className="block space-y-1 sm:col-span-2">
              <span className="font-semibold text-ink">{t('গন্তব্যের ঠিকানা *', 'Destination Address *')}</span>
              <input
                className={inputCls}
                value={parcelAddress}
                onChange={(e) => setParcelAddress(e.target.value)}
                required
              />
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('ডিসপ্যাচ সময় *', 'Dispatched At *')}</span>
              <input
                type="datetime-local"
                className={cn(inputCls, 'font-mono')}
                value={parcelDispatchedAt}
                onChange={(e) => setParcelDispatchedAt(e.target.value)}
                required
              />
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('ডেলিভারি সময় (ঐচ্ছিক)', 'Delivered At (optional)')}</span>
              <input
                type="datetime-local"
                className={cn(inputCls, 'font-mono')}
                value={parcelDeliveredAt}
                onChange={(e) => setParcelDeliveredAt(e.target.value)}
              />
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('রাইডার নাম', 'Rider Name')}</span>
              <input className={inputCls} value={parcelRiderName} onChange={(e) => setParcelRiderName(e.target.value)} />
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('রাইডার ফোন', 'Rider Phone')}</span>
              <input className={cn(inputCls, 'font-mono')} value={parcelRiderPhone} onChange={(e) => setParcelRiderPhone(e.target.value)} />
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('প্রুফ রেফারেন্স', 'Proof Ref')}</span>
              <input className={cn(inputCls, 'font-mono')} value={parcelProofRef} onChange={(e) => setParcelProofRef(e.target.value)} />
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('প্রুফ URL', 'Proof URL')}</span>
              <input className={cn(inputCls, 'font-mono')} value={parcelProofUrl} onChange={(e) => setParcelProofUrl(e.target.value)} placeholder="https://..." />
            </label>

            <label className="block space-y-1 sm:col-span-2">
              <span className="font-semibold text-ink">{t('নোট', 'Note')}</span>
              <input className={inputCls} value={parcelNote} onChange={(e) => setParcelNote(e.target.value)} />
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <Button type="button" variant="outline" size="sm" onClick={() => setActiveSheet('none')}>
              {t('বাতিল', 'Cancel')}
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={saving}>
              {t('পার্সেল সংরক্ষণ করুন', 'Save Parcel')}
            </Button>
          </div>
        </form>
      </ResponsiveSheet>

      {/* Sheet 2: Record Courier Remittance */}
      <ResponsiveSheet
        open={activeSheet === 'remittance'}
        onOpenChange={(open) => !open && setActiveSheet('none')}
        title={t('কুরিয়ার পেমেন্ট / রেমিট্যান্স গ্রহণ', 'Record Courier Remittance')}
      >
        <form onSubmit={handleSaveRemittance} className="space-y-3 text-xs">
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant={!remitStandalone ? 'primary' : 'outline'}
              onClick={() => setRemitStandalone(false)}
            >
              {t('অর্ডার/পার্সেল-লিঙ্কড', 'Parcel / Order-Linked')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={remitStandalone ? 'primary' : 'outline'}
              onClick={() => setRemitStandalone(true)}
            >
              {t('থোক / ব্যাচ জমা (Standalone)', 'Standalone Batch')}
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('কুরিয়ার *', 'Courier *')}</span>
              <select
                className={inputCls}
                value={remitProvider}
                onChange={(e) => setRemitProvider(e.target.value as CourierProvider)}
              >
                {KNOWN_PROVIDERS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('টাকা গ্রহণের মাধ্যম *', 'Payment Channel *')}</span>
              <select className={inputCls} value={remitChannel} onChange={(e) => setRemitChannel(e.target.value)}>
                <option value="ব্যাংক ট্রান্সফার (Bank Transfer)">{t('ব্যাংক ট্রান্সফার', 'Bank Transfer')}</option>
                <option value="বিকাশ (bKash)">{t('বিকাশ (bKash)', 'bKash')}</option>
                <option value="নগদ ক্যাশ / অফিস কালেকশন (Cash)">{t('নগদ ক্যাশ', 'Cash / Office')}</option>
              </select>
            </label>

            {!remitStandalone && (
              <>
                <label className="block space-y-1">
                  <span className="font-semibold text-ink">{t('অর্ডার নম্বর', 'Order No')}</span>
                  <input
                    className={cn(inputCls, 'font-mono')}
                    value={remitOrderNo}
                    onChange={(e) => setRemitOrderNo(e.target.value)}
                    placeholder="ORD-..."
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-semibold text-ink">{t('পার্সেল আইডি (ঐচ্ছিক)', 'Parcel ID (optional)')}</span>
                  <input
                    className={cn(inputCls, 'font-mono')}
                    value={remitParcelId}
                    onChange={(e) => setRemitParcelId(e.target.value)}
                  />
                </label>
              </>
            )}

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('প্রত্যাশিত COD (৳) *', 'Expected COD (৳) *')}</span>
              <input
                type="number"
                step="0.01"
                min="0"
                className={cn(inputCls, 'font-mono')}
                value={remitExpectedCodTaka}
                onChange={(e) => setRemitExpectedCodTaka(e.target.value)}
                required
              />
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('কুরিয়ার ফি কর্তন (৳) *', 'Courier Fee (৳) *')}</span>
              <input
                type="number"
                step="0.01"
                min="0"
                className={cn(inputCls, 'font-mono')}
                value={remitFeeTaka}
                onChange={(e) => setRemitFeeTaka(e.target.value)}
                required
              />
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('সমন্বয় / ক্ষতি (৳)', 'Adjustment (৳)')}</span>
              <input
                type="number"
                step="0.01"
                min="0"
                className={cn(inputCls, 'font-mono')}
                value={remitAdjTaka}
                onChange={(e) => setRemitAdjTaka(e.target.value)}
              />
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('বাস্তবে পাওয়া টাকা (৳) *', 'Actual Received (৳) *')}</span>
              <input
                type="number"
                step="0.01"
                min="0"
                className={cn(inputCls, 'font-mono font-bold')}
                value={remitReceivedTaka}
                onChange={(e) => setRemitReceivedTaka(e.target.value)}
                required
              />
            </label>

            <div className="sm:col-span-2 p-2.5 rounded-[var(--radius-sm)] border border-border bg-bg flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
              <span>
                {t('নিট প্রাপ্য:', 'Net expected:')} <strong>{formatPoishaToBdt(remitNetExpectedPoisha, locale)}</strong>
              </span>
              <span>
                {remitShortPoisha > 0 ? (
                  <strong className="text-danger">
                    {t('ঘাটতি (Shortfall):', 'Shortfall:')} {formatPoishaToBdt(remitShortPoisha, locale)}
                  </strong>
                ) : remitExcessPoisha > 0 ? (
                  <strong className="text-warning">
                    {remitStandalone
                      ? t('বাড়তি প্রাপ্ত (ক্রেডিট):', 'Overpayment credit:')
                      : t('বাড়তি — সার্ভার ব্লক করবে:', 'Exceeds COD — blocked:')}{' '}
                    {formatPoishaToBdt(remitExcessPoisha, locale)}
                  </strong>
                ) : (
                  <strong className="text-success">{t('কোনো ঘাটতি নেই', 'No shortfall on entry')}</strong>
                )}
              </span>
            </div>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('TrxID / ব্যাংক রেফ *', 'TrxID / Bank Ref *')}</span>
              <input
                className={cn(inputCls, 'font-mono')}
                value={remitRef}
                onChange={(e) => setRemitRef(e.target.value)}
                required
              />
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('জমার সময় *', 'Settled At *')}</span>
              <input
                type="datetime-local"
                className={cn(inputCls, 'font-mono')}
                value={remitSettledAt}
                onChange={(e) => setRemitSettledAt(e.target.value)}
                required
              />
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('প্রুফ URL', 'Proof URL')}</span>
              <input
                className={cn(inputCls, 'font-mono')}
                value={remitProofUrl}
                onChange={(e) => setRemitProofUrl(e.target.value)}
                placeholder="https://..."
              />
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('নোট', 'Note')}</span>
              <input className={inputCls} value={remitNote} onChange={(e) => setRemitNote(e.target.value)} />
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <Button type="button" variant="outline" size="sm" onClick={() => setActiveSheet('none')}>
              {t('বাতিল', 'Cancel')}
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={saving}>
              {t('রেমিট্যান্স সংরক্ষণ করুন', 'Save Remittance')}
            </Button>
          </div>
        </form>
      </ResponsiveSheet>

      {/* Sheet 3: File / Update Courier Claim */}
      <ResponsiveSheet
        open={activeSheet === 'claim'}
        onOpenChange={(open) => !open && setActiveSheet('none')}
        title={
          editingClaimId
            ? t(`ক্লেইম আপডেট (${editingClaimId})`, `Update Claim (${editingClaimId})`)
            : t('নতুন কুরিয়ার ক্লেইম / ডিসপিউট', 'File Courier Claim / Dispute')
        }
      >
        <form onSubmit={handleSaveClaim} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('কুরিয়ার *', 'Courier *')}</span>
              <select
                className={inputCls}
                value={claimProvider}
                onChange={(e) => setClaimProvider(e.target.value as CourierProvider)}
              >
                {KNOWN_PROVIDERS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('সমস্যার ধরন *', 'Issue Category *')}</span>
              <select
                className={inputCls}
                value={claimCategory}
                onChange={(e) => setClaimCategory(e.target.value as CourierClaimCategory)}
              >
                {(Object.keys(CLAIM_CATEGORY_LABELS) as CourierClaimCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {bn ? CLAIM_CATEGORY_LABELS[cat].bn : CLAIM_CATEGORY_LABELS[cat].en}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('অর্ডার নম্বর (ঐচ্ছিক)', 'Order No (optional)')}</span>
              <input
                className={cn(inputCls, 'font-mono')}
                value={claimOrderNo}
                onChange={(e) => setClaimOrderNo(e.target.value)}
                placeholder="ORD-..."
              />
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('কনসাইনমেন্ট / ট্র্যাকিং', 'Consignment / Tracking')}</span>
              <input
                className={cn(inputCls, 'font-mono')}
                value={claimConsignmentId}
                onChange={(e) => setClaimConsignmentId(e.target.value)}
              />
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('দাবিকৃত টাকা (৳) *', 'Claimed Amount (৳) *')}</span>
              <input
                type="number"
                step="0.01"
                min="1"
                className={cn(inputCls, 'font-mono font-bold')}
                value={claimAmountTaka}
                onChange={(e) => setClaimAmountTaka(e.target.value)}
                required
              />
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('ক্লেইম স্ট্যাটাস', 'Claim Status')}</span>
              <select
                className={inputCls}
                value={claimStatus}
                onChange={(e) => setClaimStatus(e.target.value as CourierClaimRecord['status'])}
              >
                {(Object.keys(CLAIM_STATUS_LABELS) as CourierClaimRecord['status'][]).map((st) => (
                  <option key={st} value={st}>
                    {bn ? CLAIM_STATUS_LABELS[st].bn : CLAIM_STATUS_LABELS[st].en}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('রিকভার্ড / প্রাপ্ত টাকা (৳)', 'Recovered Amount (৳)')}</span>
              <input
                type="number"
                step="0.01"
                min="0"
                className={cn(inputCls, 'font-mono')}
                value={claimResolvedTaka}
                onChange={(e) => setClaimResolvedTaka(e.target.value)}
              />
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('প্রুফ / স্ক্রিনশট URL', 'Proof / Screenshot URL')}</span>
              <input
                className={cn(inputCls, 'font-mono')}
                value={claimProofUrl}
                onChange={(e) => setClaimProofUrl(e.target.value)}
                placeholder="https://..."
              />
            </label>

            <label className="block space-y-1 sm:col-span-2">
              <span className="font-semibold text-ink">{t('বিস্তারিত কারণ *', 'Detailed Reason *')}</span>
              <textarea
                rows={3}
                className={inputCls}
                value={claimReason}
                onChange={(e) => setClaimReason(e.target.value)}
                placeholder={t('কত টাকা কম দিয়েছে, কোন পার্সেল নষ্ট বা হারিয়েছে তা স্পষ্ট লিখুন…', 'Describe exact shortfall, overcharge, or damage…')}
                required
              />
            </label>

            <label className="block space-y-1 sm:col-span-2">
              <span className="font-semibold text-ink">{t('ফলো-আপ / সমাধান নোট', 'Follow-up / Resolution Note')}</span>
              <input
                className={inputCls}
                value={claimResolutionNote}
                onChange={(e) => setClaimResolutionNote(e.target.value)}
                placeholder={t('কুরিয়ার সাপোর্ট টিকিট নম্বর বা নিষ্পত্তির বিবরণ…', 'Support ticket ID or resolution remarks…')}
              />
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <Button type="button" variant="outline" size="sm" onClick={() => setActiveSheet('none')}>
              {t('বাতিল', 'Cancel')}
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={saving}>
              {t('ক্লেইম সংরক্ষণ করুন', 'Save Claim')}
            </Button>
          </div>
        </form>
      </ResponsiveSheet>

      {/* Sheet 4: Add Custom / Manual Courier */}
      <ResponsiveSheet
        open={activeSheet === 'add_custom'}
        onOpenChange={(open) => !open && setActiveSheet('none')}
        title={t('নতুন ম্যানুয়াল / ব্রাঞ্চ কুরিয়ার যোগ করুন', 'Add Manual / Custom Courier')}
      >
        <form onSubmit={handleCreateCustomCourier} className="space-y-4 text-xs">
          <div className="space-y-1.5">
            <span className="font-semibold text-muted block">{t('কুইক প্রিসেট:', 'Quick Presets:')}</span>
            <div className="flex flex-wrap gap-1.5">
              {MANUAL_PRESETS.map((preset) => (
                <button
                  key={preset.slug}
                  type="button"
                  onClick={() => {
                    setNewSlug(preset.slug);
                    setNewName(preset.name);
                    setNewNameBn(preset.nameBn);
                    setNewTrackingTemplate(preset.trackingUrlTemplate);
                    setNewCodFee(preset.codFee);
                    setNewDeliveryTaka(preset.deliveryTaka);
                    setNewCsvFormat(preset.csvFormat);
                  }}
                  className="px-2.5 py-1.5 rounded-[var(--radius-sm)] border border-border bg-bg hover:border-ink text-xs font-medium cursor-pointer"
                >
                  {bn ? preset.nameBn : preset.name}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('স্লাগ (Slug) *', 'Slug *')}</span>
              <Input
                value={newSlug}
                onChange={(e) => setNewSlug(e.target.value)}
                placeholder="sundarban"
                required
              />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('নাম (English) *', 'Name (English) *')}</span>
              <Input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Sundarban Courier Service"
                required
              />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('নাম (বাংলা)', 'Name (Bangla)')}</span>
              <Input
                value={newNameBn}
                onChange={(e) => setNewNameBn(e.target.value)}
                placeholder="সুন্দরবন কুরিয়ার সার্ভিস"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('CSV ফরম্যাট', 'CSV Format')}</span>
              <select className={inputCls} value={newCsvFormat} onChange={(e) => setNewCsvFormat(e.target.value)}>
                <option value="generic">Generic / Branch CSV</option>
                <option value="bd_post">BD Post (18-Column)</option>
                <option value="steadfast">Steadfast (6-Column)</option>
                <option value="pathao">Pathao (14-Column)</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('ডিফল্ট COD ফি (%)', 'Default COD Fee (%)')}</span>
              <Input type="number" step="0.1" min="0" value={newCodFee} onChange={(e) => setNewCodFee(e.target.value)} />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold text-ink">{t('ডিফল্ট ডেলিভারি চার্জ (৳)', 'Default Charge (৳)')}</span>
              <Input type="number" min="0" value={newDeliveryTaka} onChange={(e) => setNewDeliveryTaka(e.target.value)} />
            </label>
            <label className="block space-y-1 sm:col-span-2">
              <span className="font-semibold text-ink">{t('ট্র্যাকিং URL টেমপ্লেট (ঐচ্ছিক)', 'Tracking URL Template (optional)')}</span>
              <Input
                value={newTrackingTemplate}
                onChange={(e) => setNewTrackingTemplate(e.target.value)}
                placeholder="https://.../?cn={tracking_code}"
              />
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <Button type="button" variant="outline" size="sm" onClick={() => setActiveSheet('none')}>
              {t('বাতিল', 'Cancel')}
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={busyAction === 'create_custom'}>
              {t('প্রোফাইল তৈরি করুন', 'Create Profile')}
            </Button>
          </div>
        </form>
      </ResponsiveSheet>
    </div>
  );
}
