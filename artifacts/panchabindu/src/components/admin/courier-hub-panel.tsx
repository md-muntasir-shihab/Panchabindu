'use client';

import * as React from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Star,
  Truck,
  Webhook,
  X,
} from 'lucide-react';
import { adminFetch as fetch } from '@/lib/admin/admin-fetch';
import { Button, Card, Input } from '@/components/ui/primitives';
import { ResponsiveSheet } from '@/components/ui/responsive-sheet';
import type {
  CourierEnvironment,
  CourierHubAdapterType,
  CourierProviderPublicDTO,
  CourierWebhookLogDTO,
} from '@/types/domain';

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

export interface CourierHubPanelProps {
  locale: 'bn' | 'en';
  isSuperAdmin: boolean;
  onOpenOrder?: (orderNo: string) => void;
  onRefreshWorkspace: () => Promise<void>;
}

export function CourierHubPanel({
  locale,
  isSuperAdmin,
  onOpenOrder,
  onRefreshWorkspace,
}: CourierHubPanelProps) {
  const bn = locale === 'bn';
  const [providers, setProviders] = React.useState<CourierProviderPublicDTO[]>([]);
  const [webhookLogs, setWebhookLogs] = React.useState<CourierWebhookLogDTO[]>([]);
  const [hasEncryptionKey, setHasEncryptionKey] = React.useState<boolean>(true);
  const [loading, setLoading] = React.useState<boolean>(true);
  const [busySlug, setBusySlug] = React.useState<string | null>(null);
  const [syncingAll, setSyncingAll] = React.useState<boolean>(false);
  const [feedback, setFeedback] = React.useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [rotatedSecretBanner, setRotatedSecretBanner] = React.useState<{
    slug: string;
    name: string;
    secret: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);
  const [logFilterSlug, setLogFilterSlug] = React.useState<string>('all');

  // Config modal state
  const [editingProvider, setEditingProvider] = React.useState<CourierProviderPublicDTO | null>(null);
  const [editName, setEditName] = React.useState('');
  const [editNameBn, setEditNameBn] = React.useState('');
  const [editEnv, setEditEnv] = React.useState<CourierEnvironment>('sandbox');
  const [editAutoBook, setEditAutoBook] = React.useState(true);
  const [editCodFee, setEditCodFee] = React.useState('1');
  const [editDeliveryTaka, setEditDeliveryTaka] = React.useState('70');
  const [editTrackingTemplate, setEditTrackingTemplate] = React.useState('');
  const [editCsvFormat, setEditCsvFormat] = React.useState('generic');
  const [editDefaultStoreId, setEditDefaultStoreId] = React.useState('');
  const [editCredentials, setEditCredentials] = React.useState<Record<string, string>>({});
  const [editWebhookSecret, setEditWebhookSecret] = React.useState('');
  const [savingEdit, setSavingEdit] = React.useState(false);

  // Add manual/custom courier modal state
  const [addModalOpen, setAddModalOpen] = React.useState(false);
  const [newSlug, setNewSlug] = React.useState('');
  const [newName, setNewName] = React.useState('');
  const [newNameBn, setNewNameBn] = React.useState('');
  const [newTrackingTemplate, setNewTrackingTemplate] = React.useState('');
  const [newCodFee, setNewCodFee] = React.useState('0');
  const [newDeliveryTaka, setNewDeliveryTaka] = React.useState('80');
  const [newCsvFormat, setNewCsvFormat] = React.useState('generic');
  const [creatingCustom, setCreatingCustom] = React.useState(false);

  const loadHub = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/couriers');
      const data = (await res.json()) as {
        success?: boolean;
        providers?: CourierProviderPublicDTO[];
        webhookLogs?: CourierWebhookLogDTO[];
        hasEncryptionKey?: boolean;
        errorBn?: string;
        errorEn?: string;
      };
      if (res.ok && data.success) {
        setProviders(data.providers ?? []);
        setWebhookLogs(data.webhookLogs ?? []);
        setHasEncryptionKey(data.hasEncryptionKey !== false);
      } else {
        setFeedback({
          type: 'error',
          text: (bn ? data.errorBn : data.errorEn) || (bn ? 'কুরিয়ার হাব লোড করা যায়নি।' : 'Failed to load courier hub.'),
        });
      }
    } catch {
      setFeedback({
        type: 'error',
        text: bn ? 'নেটওয়ার্ক ত্রুটি: কুরিয়ার হাব লোড করা যায়নি।' : 'Network error loading courier hub.',
      });
    } finally {
      setLoading(false);
    }
  }, [bn]);

  React.useEffect(() => {
    void loadHub();
  }, [loadHub]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 2000);
    } catch {
      setFeedback({
        type: 'error',
        text: bn ? 'ক্লিপবোর্ডে কপি করা যায়নি।' : 'Could not copy to clipboard.',
      });
    }
  };

  const getFullWebhookUrl = (webhookPath: string) => {
    if (typeof window === 'undefined') return webhookPath;
    return `${window.location.origin}${webhookPath}`;
  };

  const openEditModal = (prov: CourierProviderPublicDTO) => {
    setEditingProvider(prov);
    setEditName(prov.name);
    setEditNameBn(prov.nameBn);
    setEditEnv(prov.environment);
    setEditAutoBook(Boolean(prov.settings.autoBookOnOutForDelivery));
    setEditCodFee(String(prov.defaultCodFeePercent));
    setEditDeliveryTaka(String(Math.round(prov.defaultDeliveryChargePoisha / 100)));
    setEditTrackingTemplate(prov.trackingUrlTemplate ?? '');
    setEditCsvFormat(prov.csvExportFormat || 'generic');
    setEditDefaultStoreId(prov.settings.defaultStoreId ?? '');
    setEditCredentials({});
    setEditWebhookSecret('');
  };

  const handleQuickPatch = async (
    prov: CourierProviderPublicDTO,
    patch: Record<string, unknown>,
    successMsgBn: string,
    successMsgEn: string
  ) => {
    if (!isSuperAdmin || busySlug) return;
    setBusySlug(prov.slug);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/couriers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'upsert_provider', slug: prov.slug, ...patch }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        providers?: CourierProviderPublicDTO[];
        errorBn?: string;
        errorEn?: string;
      };
      if (!res.ok || !data.success) {
        setFeedback({
          type: 'error',
          text: (bn ? data.errorBn : data.errorEn) || (bn ? 'আপডেট ব্যর্থ।' : 'Update failed.'),
        });
        return;
      }
      if (data.providers) setProviders(data.providers);
      setFeedback({ type: 'success', text: bn ? successMsgBn : successMsgEn });
      await onRefreshWorkspace();
    } catch {
      setFeedback({
        type: 'error',
        text: bn ? 'নেটওয়ার্ক ত্রুটি।' : 'Network error.',
      });
    } finally {
      setBusySlug(null);
    }
  };

  const handleTestConnection = async (prov: CourierProviderPublicDTO) => {
    if (!isSuperAdmin || busySlug) return;
    setBusySlug(prov.slug);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/couriers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test_connection', slug: prov.slug }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        messageBn?: string;
        messageEn?: string;
        providers?: CourierProviderPublicDTO[];
      };
      if (data.providers) setProviders(data.providers);
      setFeedback({
        type: data.success ? 'success' : 'error',
        text: (bn ? data.messageBn : data.messageEn) || (data.success ? 'Connected' : 'Connection failed'),
      });
    } catch {
      setFeedback({
        type: 'error',
        text: bn ? 'কানেকশন টেস্টে নেটওয়ার্ক ত্রুটি।' : 'Network error during connection test.',
      });
    } finally {
      setBusySlug(null);
    }
  };

  const handleRotateWebhookSecret = async (prov: CourierProviderPublicDTO) => {
    if (!isSuperAdmin || busySlug) return;
    setBusySlug(prov.slug);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/couriers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'rotate_webhook_secret', slug: prov.slug }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        rotatedSecretOnce?: string;
        providers?: CourierProviderPublicDTO[];
        errorBn?: string;
        errorEn?: string;
      };
      if (!res.ok || !data.success) {
        setFeedback({
          type: 'error',
          text: (bn ? data.errorBn : data.errorEn) || (bn ? 'সিক্রেট রোটেট ব্যর্থ।' : 'Secret rotation failed.'),
        });
        return;
      }
      if (data.providers) setProviders(data.providers);
      if (data.rotatedSecretOnce) {
        setRotatedSecretBanner({
          slug: prov.slug,
          name: bn ? prov.nameBn : prov.name,
          secret: data.rotatedSecretOnce,
        });
      }
      setFeedback({
        type: 'success',
        text: bn
          ? `${prov.nameBn}-এর ওয়েবহুক সিক্রেট নতুন করে জেনারেট হয়েছে। নিচের বক্স থেকে এখনই কপি করে রাখুন।`
          : `New webhook secret generated for ${prov.name}. Copy it from the banner below now.`,
      });
    } catch {
      setFeedback({ type: 'error', text: bn ? 'নেটওয়ার্ক ত্রুটি।' : 'Network error.' });
    } finally {
      setBusySlug(null);
    }
  };

  const handleSaveEditModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProvider || savingEdit) return;
    setSavingEdit(true);
    setFeedback(null);
    try {
      const codNum = Number(editCodFee);
      const delivPoisha = Math.max(0, Math.round((Number(editDeliveryTaka) || 0) * 100));
      const nonEmptyCreds: Record<string, string> = {};
      for (const [k, v] of Object.entries(editCredentials)) {
        if (v.trim()) nonEmptyCreds[k] = v.trim();
      }
      const res = await fetch('/api/admin/couriers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'upsert_provider',
          slug: editingProvider.slug,
          name: editName.trim(),
          nameBn: editNameBn.trim() || editName.trim(),
          environment: editEnv,
          defaultCodFeePercent: Number.isFinite(codNum) ? codNum : 0,
          defaultDeliveryChargePoisha: delivPoisha,
          trackingUrlTemplate: editTrackingTemplate.trim() || null,
          csvExportFormat: editCsvFormat.trim() || 'generic',
          ...(Object.keys(nonEmptyCreds).length > 0 ? { credentials: nonEmptyCreds } : {}),
          ...(editWebhookSecret.trim() ? { webhookSecret: editWebhookSecret.trim() } : {}),
          settings: {
            autoBookOnOutForDelivery: editingProvider.mode === 'api' ? editAutoBook : false,
            defaultStoreId: editDefaultStoreId.trim() || null,
          },
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        providers?: CourierProviderPublicDTO[];
        errorBn?: string;
        errorEn?: string;
      };
      if (!res.ok || !data.success) {
        setFeedback({
          type: 'error',
          text: (bn ? data.errorBn : data.errorEn) || (bn ? 'সেটিংস সেভ করা যায়নি।' : 'Could not save settings.'),
        });
        return;
      }
      if (data.providers) setProviders(data.providers);
      setEditingProvider(null);
      setFeedback({
        type: 'success',
        text: bn
          ? `${editNameBn || editName} কুরিয়ার কনফিগারেশন এনক্রিপ্টেড অবস্থায় সংরক্ষিত হয়েছে।`
          : `${editName} courier configuration saved securely (AES-256-GCM).`,
      });
      await onRefreshWorkspace();
    } catch {
      setFeedback({ type: 'error', text: bn ? 'নেটওয়ার্ক ত্রুটি।' : 'Network error.' });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCreateCustomCourier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingCustom) return;
    const normalizedSlug = newSlug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '');
    if (normalizedSlug.length < 2 || !newName.trim()) {
      setFeedback({
        type: 'error',
        text: bn ? 'সঠিক slug (কমপক্ষে ২ অক্ষর) ও কুরিয়ারের নাম দিন।' : 'Enter a valid slug (min 2 chars) and courier name.',
      });
      return;
    }
    setCreatingCustom(true);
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
      const data = (await res.json()) as {
        success?: boolean;
        providers?: CourierProviderPublicDTO[];
        errorBn?: string;
        errorEn?: string;
      };
      if (!res.ok || !data.success) {
        setFeedback({
          type: 'error',
          text: (bn ? data.errorBn : data.errorEn) || (bn ? 'কাস্টম কুরিয়ার যোগ করা যায়নি।' : 'Failed to add custom courier.'),
        });
        return;
      }
      if (data.providers) setProviders(data.providers);
      setAddModalOpen(false);
      setNewSlug('');
      setNewName('');
      setNewNameBn('');
      setNewTrackingTemplate('');
      setFeedback({
        type: 'success',
        text: bn
          ? `ম্যানুয়াল কুরিয়ার "${newNameBn || newName}" সফলভাবে যুক্ত হয়েছে।`
          : `Manual courier "${newName}" added successfully.`,
      });
      await onRefreshWorkspace();
    } catch {
      setFeedback({ type: 'error', text: bn ? 'নেটওয়ার্ক ত্রুটি।' : 'Network error.' });
    } finally {
      setCreatingCustom(false);
    }
  };

  const handleSyncAllOrders = async () => {
    if (syncingAll) return;
    setSyncingAll(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/couriers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'sync_status' }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        messageBn?: string;
        messageEn?: string;
      };
      setFeedback({
        type: data.success ? 'success' : 'error',
        text: (bn ? data.messageBn : data.messageEn) || (bn ? 'সিংক সম্পন্ন।' : 'Sync complete.'),
      });
      await onRefreshWorkspace();
      await loadHub();
    } catch {
      setFeedback({
        type: 'error',
        text: bn ? 'স্ট্যাটাস সিংক নেটওয়ার্ক ত্রুটি।' : 'Network error while syncing statuses.',
      });
    } finally {
      setSyncingAll(false);
    }
  };

  const apiProviders = providers.filter((p) => p.mode === 'api');
  const manualProviders = providers.filter((p) => p.mode === 'manual');
  const activeApiCount = apiProviders.filter((p) => p.isActive).length;
  const activeManualCount = manualProviders.filter((p) => p.isActive).length;
  const defaultProvider = providers.find((p) => p.isDefault);
  const filteredLogs =
    logFilterSlug === 'all'
      ? webhookLogs
      : webhookLogs.filter((l) => l.providerSlug === logFilterSlug);

  if (loading && providers.length === 0) {
    return (
      <div className="p-6 text-sm text-muted">
        {bn ? 'মাল্টি-কুরিয়ার হাব লোড হচ্ছে…' : 'Loading Multi-Courier Hub…'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Status & Action Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-3.5 space-y-1">
          <div className="text-xs text-muted">{bn ? 'সক্রিয় API কুরিয়ার' : 'Active API Couriers'}</div>
          <div className="text-xl font-bold">{activeApiCount} / {apiProviders.length}</div>
        </Card>
        <Card className="p-3.5 space-y-1">
          <div className="text-xs text-muted">{bn ? 'ম্যানুয়াল / ব্রাঞ্চ কুরিয়ার' : 'Manual / Branch Couriers'}</div>
          <div className="text-xl font-bold">{activeManualCount} / {manualProviders.length}</div>
        </Card>
        <Card className="p-3.5 space-y-1">
          <div className="text-xs text-muted">{bn ? 'সিস্টেম ডিফল্ট কুরিয়ার' : 'System Default Courier'}</div>
          <div className="text-base font-bold truncate">
            {defaultProvider ? (bn ? defaultProvider.nameBn : defaultProvider.name) : '—'}
          </div>
        </Card>
        <Card className="p-3.5 space-y-1">
          <div className="text-xs text-muted">{bn ? 'ক্রেডেনশিয়াল এনক্রিপশন ভল্ট' : 'Credential Encryption Vault'}</div>
          <div className="flex items-center gap-1.5 text-sm font-semibold">
            {hasEncryptionKey ? (
              <>
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                <span className="text-emerald-700 dark:text-emerald-300">AES-256-GCM Ready</span>
              </>
            ) : (
              <>
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                <span className="text-amber-700 dark:text-amber-300">
                  {bn ? 'COURIER_ENCRYPTION_KEY নেই' : 'Missing Encryption Key'}
                </span>
              </>
            )}
          </div>
        </Card>
      </div>

      {/* Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-muted">
          {bn
            ? 'কোনো কোড বা .env এডিট না করেই এখান থেকে সব API ও ম্যানুয়াল কুরিয়ার কনফিগার, টেস্ট এবং চালু/বন্ধ করুন।'
            : 'Configure, test, and toggle all API and manual/branch couriers directly from here without editing code or per-provider .env keys.'}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={syncingAll}
            onClick={handleSyncAllOrders}
            className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingAll ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{bn ? 'সব সক্রিয় অর্ডার সিংক' : 'Sync Active Orders'}</span>
          </Button>
          {isSuperAdmin && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => setAddModalOpen(true)}
              className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{bn ? 'ম্যানুয়াল / কাস্টম কুরিয়ার যোগ করুন' : 'Add Manual / Custom Courier'}</span>
            </Button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-3 rounded-[var(--radius-md)] border text-sm flex items-start justify-between gap-2 ${
            feedback.type === 'success'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-900 dark:text-rose-200'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label={bn ? 'বন্ধ করুন' : 'Dismiss'}
            className="p-1 rounded hover:bg-black/10"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {rotatedSecretBanner && (
        <div
          role="alert"
          className="p-4 rounded-[var(--radius-md)] border border-amber-500/50 bg-amber-500/10 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="text-sm font-semibold text-amber-950 dark:text-amber-200 flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {bn
                  ? `${rotatedSecretBanner.name} — নতুন ওয়েবহুক সিক্রেট (শুধু একবার দেখানো হচ্ছে)`
                  : `${rotatedSecretBanner.name} — New Webhook Secret (Shown Once)`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setRotatedSecretBanner(null)}
              className="text-xs underline"
            >
              {bn ? 'বন্ধ করুন' : 'Dismiss'}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <code className="px-2.5 py-1.5 rounded bg-surface border border-border text-xs font-mono break-all">
              {rotatedSecretBanner.secret}
            </code>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void copyText('rotated_secret', rotatedSecretBanner.secret)}
              className="min-h-[44px] sm:min-h-[34px] inline-flex items-center gap-1"
            >
              {copiedKey === 'rotated_secret' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedKey === 'rotated_secret' ? (bn ? 'কপি হয়েছে' : 'Copied') : (bn ? 'কপি' : 'Copy')}</span>
            </Button>
          </div>
        </div>
      )}

      {/* Section 1: API Automated Couriers */}
      <div className="space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wide text-muted flex items-center gap-1.5">
          <Truck className="w-4 h-4" aria-hidden="true" />
          <span>{bn ? 'API অটোমেটেড কুরিয়ার (৬টি অ্যাডাপ্টার)' : 'API Automated Couriers (6 Adapters)'}</span>
        </h2>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {apiProviders.map((prov) => {
            const isBusy = busySlug === prov.slug;
            const fullWebhookUrl = getFullWebhookUrl(prov.webhookPath);
            return (
              <Card key={prov.slug} className="p-4 space-y-3 border border-border">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-bold text-base">{bn ? prov.nameBn : prov.name}</h3>
                      <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-surface-subtle border border-border">
                        {prov.slug}
                      </span>
                      {prov.isDefault && (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 inline-flex items-center gap-1">
                          <Star className="w-3 h-3" aria-hidden="true" />
                          {bn ? 'ডিফল্ট' : 'Default'}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted mt-0.5">
                      {bn ? 'অ্যাডাপ্টার:' : 'Adapter:'} <span className="font-mono">{prov.adapterType}</span> ·{' '}
                      COD {prov.defaultCodFeePercent}% · ৳{Math.round(prov.defaultDeliveryChargePoisha / 100)}
                    </p>
                  </div>

                  {isSuperAdmin && (
                    <div className="flex items-center gap-2">
                      <select
                        aria-label={`${prov.name} environment`}
                        value={prov.environment}
                        disabled={isBusy}
                        onChange={(e) =>
                          void handleQuickPatch(
                            prov,
                            { environment: e.target.value },
                            `${prov.nameBn} এনভায়রনমেন্ট ${e.target.value}-এ পরিবর্তন হয়েছে।`,
                            `${prov.name} switched to ${e.target.value}.`
                          )
                        }
                        className="min-h-[38px] px-2 py-1 text-xs rounded border border-border bg-surface"
                      >
                        <option value="sandbox">Sandbox</option>
                        <option value="production">Production</option>
                      </select>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void handleQuickPatch(
                            prov,
                            { isActive: !prov.isActive },
                            `${prov.nameBn} ${!prov.isActive ? 'চালু' : 'বন্ধ'} করা হয়েছে।`,
                            `${prov.name} ${!prov.isActive ? 'enabled' : 'disabled'}.`
                          )
                        }
                        className={`min-h-[38px] px-3 py-1 rounded text-xs font-semibold border cursor-pointer disabled:opacity-50 ${
                          prov.isActive
                            ? 'bg-emerald-600 text-white border-emerald-700'
                            : 'bg-surface border-border text-muted'
                        }`}
                      >
                        {prov.isActive ? (bn ? 'সক্রিয়' : 'Active') : (bn ? 'নিষ্ক্রিয়' : 'Inactive')}
                      </button>
                    </div>
                  )}
                </div>

                {/* Credentials & Auto-Book status strip */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs bg-surface-subtle/60 p-2.5 rounded border border-border/70">
                  <div>
                    <div className="text-muted">{bn ? 'ক্রেডেনশিয়াল স্ট্যাটাস' : 'Credentials'}</div>
                    <div className="font-semibold mt-0.5 flex items-center gap-1">
                      {prov.hasCredentials ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                          <span>{bn ? 'সংরক্ষিত (এনক্রিপ্টেড)' : 'Configured (Encrypted)'}</span>
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-hidden="true" />
                          <span>{bn ? 'সেট করা নেই' : 'Not Configured'}</span>
                        </>
                      )}
                    </div>
                    {Object.keys(prov.credentialsMaskedPreview).length > 0 && (
                      <div className="text-[11px] font-mono text-muted mt-0.5 truncate">
                        {Object.entries(prov.credentialsMaskedPreview)
                          .slice(0, 2)
                          .map(([k, v]) => `${k}: ${v}`)
                          .join(' · ')}
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="text-muted">{bn ? 'অটো-বুকিং ও কানেকশন' : 'Auto-Book & Health'}</div>
                    <div className="font-semibold mt-0.5">
                      {prov.settings.autoBookOnOutForDelivery
                        ? bn ? 'Out for Delivery-তে অটো-বুক চালু' : 'Auto-book on Out for Delivery: ON'
                        : bn ? 'অটো-বুক বন্ধ' : 'Auto-book: OFF'}
                    </div>
                    {prov.settings.lastConnectionStatus && (
                      <div
                        className={`text-[11px] mt-0.5 truncate ${
                          prov.settings.lastConnectionStatus === 'ok'
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {prov.settings.lastConnectionMessage}
                      </div>
                    )}
                  </div>
                </div>

                {/* Webhook URL & Secret Strip */}
                <div className="p-2.5 rounded border border-border/70 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold inline-flex items-center gap-1 text-muted">
                      <Webhook className="w-3.5 h-3.5" aria-hidden="true" />
                      {bn ? 'ওয়েবহুক URL' : 'Webhook URL'}
                    </span>
                    <span className="text-[11px] font-mono text-muted">
                      {prov.hasWebhookSecret
                        ? `${bn ? 'সিক্রেট:' : 'Secret:'} ${prov.webhookSecretMasked}`
                        : bn ? 'সিক্রেট সেট নেই' : 'No secret'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <code className="flex-1 min-w-0 px-2 py-1 rounded bg-surface-subtle border border-border text-[11px] font-mono truncate">
                      {fullWebhookUrl}
                    </code>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void copyText(`wh_${prov.slug}`, fullWebhookUrl)}
                      className="min-h-[36px] inline-flex items-center gap-1"
                    >
                      {copiedKey === `wh_${prov.slug}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedKey === `wh_${prov.slug}` ? (bn ? 'কপি' : 'Copied') : (bn ? 'কপি' : 'Copy')}</span>
                    </Button>
                    {isSuperAdmin && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => void handleRotateWebhookSecret(prov)}
                        className="min-h-[36px] inline-flex items-center gap-1"
                      >
                        <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{bn ? 'সিক্রেট জেনারেট' : 'Rotate Secret'}</span>
                      </Button>
                    )}
                  </div>
                </div>

                {/* Card Footer Actions */}
                {isSuperAdmin && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={isBusy}
                      onClick={() => openEditModal(prov)}
                      className="min-h-[40px] inline-flex items-center gap-1.5"
                    >
                      <Settings2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{bn ? 'ক্রেডেনশিয়াল ও সেটিংস' : 'Configure'}</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isBusy}
                      onClick={() => void handleTestConnection(prov)}
                      className="min-h-[40px] inline-flex items-center gap-1.5"
                    >
                      <Activity className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{isBusy ? (bn ? 'টেস্ট হচ্ছে…' : 'Testing…') : (bn ? 'কানেকশন টেস্ট' : 'Test Connection')}</span>
                    </Button>
                    {!prov.isDefault && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() =>
                          void handleQuickPatch(
                            prov,
                            { isDefault: true, isActive: true },
                            `${prov.nameBn} সিস্টেম ডিফল্ট কুরিয়ার করা হয়েছে।`,
                            `${prov.name} set as system default courier.`
                          )
                        }
                        className="min-h-[40px]"
                      >
                        {bn ? 'ডিফল্ট করুন' : 'Set Default'}
                      </Button>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      </div>

      {/* Section 2: Manual / Branch & Custom Couriers */}
      <div className="space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wide text-muted">
          {bn ? 'ম্যানুয়াল / ব্রাঞ্চ ও কাস্টম কুরিয়ার (API ছাড়া)' : 'Manual / Branch & Custom Couriers (No API)'}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {manualProviders.map((prov) => {
            const isBusy = busySlug === prov.slug;
            return (
              <Card key={prov.slug} className="p-4 space-y-2.5 border border-border">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h3 className="font-bold text-sm">{bn ? prov.nameBn : prov.name}</h3>
                      {prov.isDefault && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 font-semibold">
                          {bn ? 'ডিফল্ট' : 'Default'}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-muted font-mono">{prov.slug} · CSV: {prov.csvExportFormat}</div>
                  </div>
                  {isSuperAdmin && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        void handleQuickPatch(
                          prov,
                          { isActive: !prov.isActive },
                          `${prov.nameBn} ${!prov.isActive ? 'চালু' : 'বন্ধ'} করা হয়েছে।`,
                          `${prov.name} ${!prov.isActive ? 'enabled' : 'disabled'}.`
                        )
                      }
                      className={`min-h-[34px] px-2.5 py-1 rounded text-xs font-semibold border cursor-pointer ${
                        prov.isActive
                          ? 'bg-emerald-600 text-white border-emerald-700'
                          : 'bg-surface border-border text-muted'
                      }`}
                    >
                      {prov.isActive ? (bn ? 'সক্রিয়' : 'Active') : (bn ? 'নিষ্ক্রিয়' : 'Inactive')}
                    </button>
                  )}
                </div>
                <div className="text-xs text-muted space-y-0.5">
                  <div>
                    COD: {prov.defaultCodFeePercent}% · {bn ? 'ডিফল্ট চার্জ:' : 'Default Charge:'} ৳
                    {Math.round(prov.defaultDeliveryChargePoisha / 100)}
                  </div>
                  <div className="truncate font-mono text-[11px]">
                    {prov.trackingUrlTemplate || (bn ? 'কাস্টম ট্র্যাকিং URL নেই' : 'No tracking URL template')}
                  </div>
                </div>
                {isSuperAdmin && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button size="sm" variant="outline" onClick={() => openEditModal(prov)} className="min-h-[36px]">
                      {bn ? 'সম্পাদনা' : 'Edit'}
                    </Button>
                    {!prov.isDefault && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() =>
                          void handleQuickPatch(
                            prov,
                            { isDefault: true, isActive: true },
                            `${prov.nameBn} সিস্টেম ডিফল্ট কুরিয়ার করা হয়েছে।`,
                            `${prov.name} set as default courier.`
                          )
                        }
                        className="min-h-[36px]"
                      >
                        {bn ? 'ডিফল্ট করুন' : 'Set Default'}
                      </Button>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      </div>

      {/* Section 3: Incoming Webhook Logs */}
      {isSuperAdmin && (
        <Card className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold flex items-center gap-1.5">
                <Webhook className="w-4 h-4" aria-hidden="true" />
                <span>{bn ? 'ওয়েবহুক অডিট ও ডায়াগনস্টিকস লগ' : 'Incoming Courier Webhook Logs'}</span>
              </h2>
              <p className="text-xs text-muted">
                {bn
                  ? 'প্রতিটি ওয়েবহুক পেলোড, ভেরিফিকেশন ফলাফল, অর্ডার ম্যাচ ও স্ট্যাটাস নরমালাইজেশন রেকর্ড।'
                  : 'Tracks every incoming courier webhook verification result, matched order, and status mapping.'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                aria-label="Filter webhook logs by provider"
                value={logFilterSlug}
                onChange={(e) => setLogFilterSlug(e.target.value)}
                className="min-h-[36px] px-2.5 py-1 text-xs rounded border border-border bg-surface"
              >
                <option value="all">{bn ? 'সব কুরিয়ার' : 'All Couriers'}</option>
                {apiProviders.map((p) => (
                  <option key={p.slug} value={p.slug}>
                    {bn ? p.nameBn : p.name}
                  </option>
                ))}
              </select>
              <Button size="sm" variant="outline" onClick={() => void loadHub()} className="min-h-[36px]">
                {bn ? 'রিফ্রেশ' : 'Refresh'}
              </Button>
            </div>
          </div>

          {filteredLogs.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted border border-dashed border-border rounded">
              {bn
                ? 'এখনো কোনো ওয়েবহুক লগ রেকর্ড হয়নি। কুরিয়ার পোর্টালে উপরের ওয়েবহুক URL ও সিক্রেট বসালে এখানে ইভেন্ট দেখা যাবে।'
                : 'No webhook events recorded yet. Configure the webhook URL & secret in your courier portal to see live logs here.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-border text-muted">
                    <th className="py-2 pr-3">{bn ? 'সময়' : 'Time'}</th>
                    <th className="py-2 pr-3">{bn ? 'কুরিয়ার' : 'Provider'}</th>
                    <th className="py-2 pr-3">{bn ? 'ভেরিফিকেশন' : 'Verification'}</th>
                    <th className="py-2 pr-3">{bn ? 'অর্ডার / CN' : 'Order / CN'}</th>
                    <th className="py-2 pr-3">{bn ? 'স্ট্যাটাস' : 'Status'}</th>
                    <th className="py-2">{bn ? 'প্রসেসিং' : 'Result'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filteredLogs.slice(0, 30).map((log) => (
                    <tr key={log.id}>
                      <td className="py-2 pr-3 whitespace-nowrap text-muted">
                        {new Date(log.receivedAt).toLocaleString(bn ? 'bn-BD' : 'en-GB')}
                      </td>
                      <td className="py-2 pr-3 font-mono font-semibold">{log.providerSlug}</td>
                      <td className="py-2 pr-3">
                        <span
                          className={`px-1.5 py-0.5 rounded font-semibold ${
                            log.verificationStatus === 'verified' || log.verificationStatus === 'handshake'
                              ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-200'
                              : 'bg-rose-500/15 text-rose-800 dark:text-rose-200'
                          }`}
                        >
                          {log.verificationStatus}
                        </span>
                      </td>
                      <td className="py-2 pr-3">
                        {log.matchedOrderNo ? (
                          onOpenOrder ? (
                            <button
                              type="button"
                              onClick={() => onOpenOrder(log.matchedOrderNo!)}
                              className="font-mono font-semibold text-teal-700 dark:text-teal-300 hover:underline"
                            >
                              {log.matchedOrderNo}
                            </button>
                          ) : (
                            <span className="font-mono font-semibold">{log.matchedOrderNo}</span>
                          )
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                        {log.consignmentId && (
                          <div className="text-[11px] font-mono text-muted">{log.consignmentId}</div>
                        )}
                      </td>
                      <td className="py-2 pr-3 font-mono">
                        {log.rawStatus || '—'}
                        {log.normalizedStatus ? ` → ${log.normalizedStatus}` : ''}
                      </td>
                      <td className="py-2">
                        <span className="font-medium">{log.processingStatus}</span>
                        {log.errorMessage && (
                          <div className="text-[11px] text-rose-700 dark:text-rose-300 max-w-[260px] truncate">
                            {log.errorMessage}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Provider Config Modal */}
      <ResponsiveSheet
        open={Boolean(editingProvider)}
        onOpenChange={(open) => {
          if (!open) setEditingProvider(null);
        }}
        title={
          editingProvider
            ? bn
              ? `${editingProvider.nameBn} — কনফিগারেশন ও ক্রেডেনশিয়াল`
              : `Configure ${editingProvider.name}`
            : ''
        }
      >
        {editingProvider && (
          <form onSubmit={handleSaveEditModal} className="space-y-4 pb-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1 text-xs">
                <span className="font-semibold">{bn ? 'নাম (English)' : 'Display Name (EN)'}</span>
                <Input value={editName} onChange={(e) => setEditName(e.target.value)} required />
              </label>
              <label className="block space-y-1 text-xs">
                <span className="font-semibold">{bn ? 'নাম (বাংলা)' : 'Display Name (BN)'}</span>
                <Input value={editNameBn} onChange={(e) => setEditNameBn(e.target.value)} required />
              </label>
            </div>

            {editingProvider.mode === 'api' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1 text-xs">
                  <span className="font-semibold">{bn ? 'এনভায়রনমেন্ট' : 'Environment'}</span>
                  <select
                    value={editEnv}
                    onChange={(e) => setEditEnv(e.target.value as CourierEnvironment)}
                    className="w-full min-h-[42px] px-3 rounded border border-border bg-surface text-sm"
                  >
                    <option value="sandbox">Sandbox</option>
                    <option value="production">Production</option>
                  </select>
                </label>
                <label className="flex items-center gap-2 text-xs pt-5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editAutoBook}
                    onChange={(e) => setEditAutoBook(e.target.checked)}
                    className="w-4 h-4"
                  />
                  <span className="font-semibold">
                    {bn ? '"Out for Delivery"-তে অটো-বুক চালু' : 'Auto-book on "Out for Delivery"'}
                  </span>
                </label>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block space-y-1 text-xs">
                <span className="font-semibold">{bn ? 'COD ফি (%)' : 'COD Fee (%)'}</span>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={editCodFee}
                  onChange={(e) => setEditCodFee(e.target.value)}
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span className="font-semibold">{bn ? 'ডিফল্ট চার্জ (৳)' : 'Default Charge (BDT)'}</span>
                <Input
                  type="number"
                  min="0"
                  value={editDeliveryTaka}
                  onChange={(e) => setEditDeliveryTaka(e.target.value)}
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span className="font-semibold">{bn ? 'CSV ফরম্যাট' : 'CSV Format'}</span>
                <select
                  value={editCsvFormat}
                  onChange={(e) => setEditCsvFormat(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded border border-border bg-surface text-sm"
                >
                  <option value="generic">Generic</option>
                  <option value="steadfast">Steadfast</option>
                  <option value="pathao">Pathao</option>
                  <option value="redx">RedX</option>
                  <option value="bd_post">BD Post</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="font-semibold">
                {bn ? 'ট্র্যাকিং URL টেমপ্লেট ({tracking_code} ব্যবহার করুন)' : 'Tracking URL Template (use {tracking_code})'}
              </span>
              <Input
                value={editTrackingTemplate}
                onChange={(e) => setEditTrackingTemplate(e.target.value)}
                placeholder="https://example.com/track/{tracking_code}"
              />
            </label>

            {editingProvider.mode === 'api' && (
              <>
                {editingProvider.settings.cachedStores && editingProvider.settings.cachedStores.length > 0 && (
                  <label className="block space-y-1 text-xs">
                    <span className="font-semibold">{bn ? 'ডিফল্ট স্টোর (ক্যাশড তালিকা)' : 'Default Store (Cached)'}</span>
                    <select
                      value={editDefaultStoreId}
                      onChange={(e) => setEditDefaultStoreId(e.target.value)}
                      className="w-full min-h-[42px] px-3 rounded border border-border bg-surface text-sm"
                    >
                      <option value="">{bn ? 'স্টোর বেছে নিন' : 'Select a store'}</option>
                      {editingProvider.settings.cachedStores.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} (ID: {s.id})
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <div className="space-y-2.5 pt-2 border-t border-border">
                  <div className="text-xs font-bold flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                    <span>
                      {bn
                        ? 'এনক্রিপ্টেড API ক্রেডেনশিয়াল (খালি রাখলে আগেরটি অপরিবর্তিত থাকবে)'
                        : 'Encrypted API Credentials (leave blank to keep existing)'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(ADAPTER_CREDENTIAL_FIELDS[editingProvider.adapterType] ?? []).map((field) => {
                      const existingMasked = editingProvider.credentialsMaskedPreview[field.key];
                      return (
                        <label key={field.key} className="block space-y-1 text-xs">
                          <span className="font-semibold flex items-center justify-between gap-1">
                            <span>{bn ? field.labelBn : field.labelEn}</span>
                            {existingMasked && (
                              <span className="font-mono text-[10px] text-emerald-700 dark:text-emerald-300">
                                {existingMasked}
                              </span>
                            )}
                          </span>
                          <Input
                            type={field.type}
                            autoComplete="off"
                            value={editCredentials[field.key] ?? ''}
                            onChange={(e) =>
                              setEditCredentials((prev) => ({ ...prev, [field.key]: e.target.value }))
                            }
                            placeholder={existingMasked ? `${existingMasked} (unchanged)` : field.placeholder}
                          />
                        </label>
                      );
                    })}
                  </div>
                </div>

                <label className="block space-y-1 text-xs pt-2 border-t border-border">
                  <span className="font-semibold flex items-center justify-between">
                    <span>{bn ? 'কাস্টম ওয়েবহুক সিক্রেট (ঐচ্ছিক)' : 'Custom Webhook Secret (Optional)'}</span>
                    {editingProvider.webhookSecretMasked && (
                      <span className="font-mono text-[10px] text-emerald-700 dark:text-emerald-300">
                        {editingProvider.webhookSecretMasked}
                      </span>
                    )}
                  </span>
                  <Input
                    type="password"
                    autoComplete="off"
                    value={editWebhookSecret}
                    onChange={(e) => setEditWebhookSecret(e.target.value)}
                    placeholder={
                      editingProvider.webhookSecretMasked
                        ? `${editingProvider.webhookSecretMasked} (leave blank to keep)`
                        : 'Enter or use Rotate Secret button'
                    }
                  />
                </label>
              </>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setEditingProvider(null)}>
                {bn ? 'বাতিল' : 'Cancel'}
              </Button>
              <Button type="submit" variant="primary" disabled={savingEdit}>
                {savingEdit ? (bn ? 'সংরক্ষণ হচ্ছে…' : 'Saving…') : (bn ? 'সংরক্ষণ করুন' : 'Save Configuration')}
              </Button>
            </div>
          </form>
        )}
      </ResponsiveSheet>

      {/* Add Manual / Custom Courier Modal */}
      <ResponsiveSheet
        open={addModalOpen}
        onOpenChange={setAddModalOpen}
        title={bn ? 'নতুন ম্যানুয়াল / ব্রাঞ্চ কুরিয়ার যুক্ত করুন' : 'Add Manual / Branch Courier'}
      >
        <form onSubmit={handleCreateCustomCourier} className="space-y-4 pb-6">
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-muted">{bn ? 'কুইক প্রিসেট:' : 'Quick Presets:'}</div>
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
                  className="px-2.5 py-1.5 text-xs rounded border border-border bg-surface-subtle hover:bg-surface cursor-pointer"
                >
                  {bn ? preset.nameBn : preset.name}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1 text-xs">
              <label htmlFor="hub-new-slug" className="block font-semibold">
                Slug (lowercase, a-z0-9_)
              </label>
              <Input
                id="hub-new-slug"
                value={newSlug}
                onChange={(e) => setNewSlug(e.target.value)}
                placeholder="e.g. korotoa_courier"
                required
              />
            </div>
            <div className="space-y-1 text-xs">
              <label htmlFor="hub-new-name" className="block font-semibold">
                {bn ? 'কুরিয়ারের নাম (English)' : 'Courier Name (EN)'}
              </label>
              <Input
                id="hub-new-name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Korotoa Courier Service"
                required
              />
            </div>
          </div>

          <div className="space-y-1 text-xs">
            <label htmlFor="hub-new-name-bn" className="block font-semibold">
              {bn ? 'কুরিয়ারের নাম (বাংলা)' : 'Courier Name (BN)'}
            </label>
            <Input
              id="hub-new-name-bn"
              value={newNameBn}
              onChange={(e) => setNewNameBn(e.target.value)}
              placeholder="যেমন: করতোয়া কুরিয়ার সার্ভিস"
            />
          </div>

          <div className="space-y-1 text-xs">
            <label htmlFor="hub-new-tracking-template" className="block font-semibold">
              {bn ? 'কাস্টম ট্র্যাকিং URL টেমপ্লেট (ঐচ্ছিক)' : 'Custom Tracking URL Template (Optional)'}
            </label>
            <Input
              id="hub-new-tracking-template"
              value={newTrackingTemplate}
              onChange={(e) => setNewTrackingTemplate(e.target.value)}
              placeholder="https://tracking.example.com/?cn={tracking_code}"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1 text-xs">
              <label htmlFor="hub-new-cod-fee" className="block font-semibold">
                {bn ? 'COD ফি (%)' : 'COD Fee (%)'}
              </label>
              <Input
                id="hub-new-cod-fee"
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={newCodFee}
                onChange={(e) => setNewCodFee(e.target.value)}
              />
            </div>
            <div className="space-y-1 text-xs">
              <label htmlFor="hub-new-delivery-charge" className="block font-semibold">
                {bn ? 'ডিফল্ট চার্জ (৳)' : 'Default Charge (BDT)'}
              </label>
              <Input
                id="hub-new-delivery-charge"
                type="number"
                min="0"
                value={newDeliveryTaka}
                onChange={(e) => setNewDeliveryTaka(e.target.value)}
              />
            </div>
            <div className="space-y-1 text-xs">
              <label htmlFor="hub-new-csv-format" className="block font-semibold">
                {bn ? 'CSV এক্সপোর্ট ফরম্যাট' : 'CSV Export Format'}
              </label>
              <select
                id="hub-new-csv-format"
                value={newCsvFormat}
                onChange={(e) => setNewCsvFormat(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded border border-border bg-surface text-sm"
              >
                <option value="generic">Generic</option>
                <option value="bd_post">BD Post</option>
                <option value="steadfast">Steadfast</option>
                <option value="pathao">Pathao</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setAddModalOpen(false)}>
              {bn ? 'বাতিল' : 'Cancel'}
            </Button>
            <Button type="submit" variant="primary" disabled={creatingCustom}>
              {creatingCustom ? (bn ? 'যোগ হচ্ছে…' : 'Adding…') : (bn ? 'কুরিয়ার যোগ করুন' : 'Add Courier')}
            </Button>
          </div>
        </form>
      </ResponsiveSheet>
    </div>
  );
}
