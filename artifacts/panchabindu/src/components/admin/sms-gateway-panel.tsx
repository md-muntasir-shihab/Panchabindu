'use client';
import * as React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Globe,
  ListChecks,
  Loader2,
  PlugZap,
  Power,
  Send,
  Smartphone,
  Trash2,
  XCircle,
} from 'lucide-react';
import { adminFetch } from '@/lib/admin/admin-fetch';

type SmsChannelId = 'android_gateway' | 'http_provider';
type GatewayServerMode = 'cloud' | 'private';

interface GatewayMeta {
  serverMode: GatewayServerMode;
  serverUrl: string;
  deviceId: string;
  defaultSimNumber: number | null;
}

interface GatewayDevice {
  id: string;
  name?: string;
  lastSeen?: string;
}

interface HttpSmsProviderConfig {
  providerName: string;
  endpointUrl: string;
  httpMethod: 'POST_JSON' | 'POST_FORM' | 'GET_QUERY';
  authMode: 'bearer' | 'header_x_api_key' | 'body_param' | 'query_param';
  senderId: string;
  apiKeyParam: string;
  toParam: string;
  messageParam: string;
  senderParam: string;
}

interface SmsRoutingSettings {
  androidGatewayEnabled: boolean;
  httpProviderEnabled: boolean;
  primaryChannel: SmsChannelId;
  fallbackEnabled: boolean;
  events: Record<string, boolean>;
  httpProviderConfig: HttpSmsProviderConfig;
}

interface SmsAttemptTrace {
  channel: SmsChannelId;
  role: 'primary' | 'fallback' | 'direct_test';
  attemptedAt: string;
  durationMs: number;
  ok: boolean;
  httpStatus?: number;
  providerMessageId?: string;
  errorEn?: string;
}

interface SmsDeliveryLog {
  id: string;
  outboxId?: string;
  orderNo: string;
  eventKey: string;
  recipientMasked: string;
  primaryChannel: SmsChannelId;
  channelUsed: SmsChannelId | null;
  fallbackUsed: boolean;
  primaryFailedReason: string | null;
  status: 'accepted' | 'sent' | 'failed' | 'unknown';
  providerMessageId: string | null;
  errorEn: string | null;
  attempts: SmsAttemptTrace[];
  createdAt: string;
}

interface Message {
  id: string;
  status: string;
  channelUsed?: SmsChannelId | null;
  fallbackUsed?: boolean;
  primaryFailedReason?: string | null;
  createdAt: string;
  updatedAt: string;
}

interface GatewayData {
  configured: boolean;
  credentialsKeyMismatch?: boolean;
  configuredAt: string | null;
  gatewayMeta?: GatewayMeta;
  httpProviderConfigured?: boolean;
  httpProviderMisconfigured?: boolean;
  clearedMisconfiguredHttpUrl?: string | null;
  httpApiKeyConfigured?: boolean;
  anyChannelReady?: boolean;
  routing?: SmsRoutingSettings;
  stopped: boolean;
  killSwitchActive?: boolean;
  emergencyStopActive?: boolean;
  workerEnabled: boolean;
  backgroundEnabled: boolean;
  automaticEnabled: boolean;
  messages: Message[];
  deliveryLogs?: SmsDeliveryLog[];
}

const DEFAULT_HTTP_CFG: HttpSmsProviderConfig = {
  providerName: 'Third-Party SMS Provider',
  endpointUrl: '',
  httpMethod: 'POST_JSON',
  authMode: 'bearer',
  senderId: '',
  apiKeyParam: 'api_key',
  toParam: 'to',
  messageParam: 'message',
  senderParam: 'sender_id',
};

const SMS_EVENT_OPTIONS: Array<{ key: string; bn: string; en: string }> = [
  { key: 'ORDER_CONFIRMED', bn: 'অর্ডার কনফার্মড', en: 'Order confirmed' },
  { key: 'ORDER_PACKED', bn: 'প্যাকিং সম্পন্ন', en: 'Order packed' },
  { key: 'ORDER_SHIPPED', bn: 'কুরিয়ারে হস্তান্তর (শিপিং)', en: 'Order shipped' },
  { key: 'OUT_FOR_DELIVERY', bn: 'ডেলিভারির পথে', en: 'Out for delivery' },
  { key: 'ORDER_DELIVERED', bn: 'ডেলিভারি সম্পন্ন', en: 'Order delivered' },
  { key: 'RETURN_INITIATED', bn: 'রিটার্ন শুরু / ফেরত', en: 'Return initiated' },
  { key: 'ORDER_CANCELLED', bn: 'অর্ডার বাতিল', en: 'Order cancelled' },
  { key: 'ABANDONED_CART', bn: 'কার্ট অ্যাবানডনমেন্ট', en: 'Cart abandonment' },
];

const BENGALI_DIGITS: Record<string, string> = {
  '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
  '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
};

function normalizeClientBdPhone(raw: string): string | null {
  const ascii = raw.replace(/[০-৯]/g, (ch) => BENGALI_DIGITS[ch] ?? ch).trim();
  const stripped = ascii.replace(/[\s\-()]/g, '');
  if (!/^\+?\d+$/.test(stripped)) return null;
  const digits = stripped.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('01') && /^01[3-9]\d{8}$/.test(digits)) {
    return `+88${digits}`;
  }
  if (digits.length === 13 && digits.startsWith('8801') && /^8801[3-9]\d{8}$/.test(digits)) {
    return `+${digits}`;
  }
  return null;
}

function isAndroidGatewayHostInThirdParty(url: string): boolean {
  const clean = url.trim();
  if (!clean) return false;
  return /sms-gate\.app|\/mobile\/v1(?:\/|$)/i.test(clean);
}

/**
 * Single authoritative SMS Setup workspace inside Messaging Hub.
 * Super-admin UI only; credentials, routing, and validation are enforced server-side.
 */
export function SmsGatewayPanel({
  locale,
  onOpenMessagesLogs,
}: {
  locale: 'bn' | 'en';
  onOpenMessagesLogs?: () => void;
}) {
  const bn = locale === 'bn';
  const prefersReducedMotion = useReducedMotion();
  const t = React.useCallback((b: string, e: string) => (bn ? b : e), [bn]);
  const channelLabel = React.useCallback(
    (ch: SmsChannelId | null | undefined) =>
      ch === 'http_provider'
        ? t('SMS প্রোভাইডার (API)', 'HTTP SMS Provider')
        : ch === 'android_gateway'
          ? t('ফোন SMS গেটওয়ে', 'Android SIM Gateway')
          : '—',
    [t]
  );

  const [data, setData] = React.useState<GatewayData | null>(null);
  const [loadingInitial, setLoadingInitial] = React.useState(true);

  const [serverMode, setServerMode] = React.useState<GatewayServerMode>('cloud');
  const [serverUrl, setServerUrl] = React.useState('');
  const [username, setUsername] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [deviceId, setDeviceId] = React.useState('');
  const [defaultSim, setDefaultSim] = React.useState<string>('');
  const [testingConn, setTestingConn] = React.useState(false);
  const [confirmRevokeGateway, setConfirmRevokeGateway] = React.useState(false);
  const [connResult, setConnResult] = React.useState<{
    ok: boolean;
    message: string;
    devices?: GatewayDevice[];
    endpointUrl?: string;
  } | null>(null);

  const [clearedUrlWarning, setClearedUrlWarning] = React.useState<string | null>(null);

  const [androidEnabled, setAndroidEnabled] = React.useState(true);
  const [httpEnabled, setHttpEnabled] = React.useState(false);
  const [primaryChannel, setPrimaryChannel] = React.useState<SmsChannelId>('android_gateway');
  const [fallbackEnabled, setFallbackEnabled] = React.useState(true);
  const [smsEvents, setSmsEvents] = React.useState<Record<string, boolean>>({});
  const [httpCfg, setHttpCfg] = React.useState<HttpSmsProviderConfig>(DEFAULT_HTTP_CFG);
  const [httpApiKeyInput, setHttpApiKeyInput] = React.useState('');

  const [testPhone, setTestPhone] = React.useState('');
  const [testText, setTestText] = React.useState('');
  const [testSimOverride, setTestSimOverride] = React.useState<string>('');
  const [testingChannel, setTestingChannel] = React.useState<null | 'auto' | SmsChannelId>(null);
  const [testOutcome, setTestOutcome] = React.useState<{
    ok: boolean;
    summary: string;
    errorEn?: string | null;
    attempts?: SmsAttemptTrace[];
  } | null>(null);

  const [pendingSwitchConfirm, setPendingSwitchConfirm] = React.useState<'background' | 'auto' | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState<{ tone: 'info' | 'error' | 'success'; text: string } | null>(null);

  const syncFromPayload = React.useCallback((payload: GatewayData) => {
    setData(payload);
    if (payload.clearedMisconfiguredHttpUrl) {
      setClearedUrlWarning(payload.clearedMisconfiguredHttpUrl);
    }
    if (payload.gatewayMeta) {
      setServerMode(payload.gatewayMeta.serverMode === 'private' ? 'private' : 'cloud');
      setServerUrl(payload.gatewayMeta.serverUrl ?? '');
      setDeviceId(payload.gatewayMeta.deviceId ?? '');
      setDefaultSim(payload.gatewayMeta.defaultSimNumber ? String(payload.gatewayMeta.defaultSimNumber) : '');
    }
    if (payload.routing) {
      setAndroidEnabled(payload.routing.androidGatewayEnabled);
      setHttpEnabled(payload.routing.httpProviderEnabled);
      setPrimaryChannel(payload.routing.primaryChannel);
      setFallbackEnabled(payload.routing.fallbackEnabled);
      setSmsEvents(payload.routing.events ?? {});
      setHttpCfg({ ...DEFAULT_HTTP_CFG, ...(payload.routing.httpProviderConfig ?? {}) });
    }
  }, []);

  const load = React.useCallback(async () => {
    try {
      const response = await adminFetch('/api/admin/sms-gateway', { cache: 'no-store' });
      if (!response.ok) throw new Error('load_failed');
      syncFromPayload((await response.json()) as GatewayData);
    } finally {
      setLoadingInitial(false);
    }
  }, [syncFromPayload]);

  React.useEffect(() => {
    void load().catch(() =>
      setNotice({
        tone: 'error',
        text: bn ? 'SMS Gateway অবস্থা পাওয়া যায়নি।' : 'Could not load SMS gateway status.',
      })
    );
  }, [load, bn]);

  async function action(body: Record<string, unknown>, successMsg?: string): Promise<boolean> {
    setBusy(true);
    setNotice(null);
    setPendingSwitchConfirm(null);
    setConfirmRevokeGateway(false);
    try {
      const response = await adminFetch('/api/admin/sms-gateway', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = (await response.json()) as GatewayData & {
        success?: boolean;
        code?: string;
        errorEn?: string;
        errorBn?: string;
      };
      if (!response.ok || !result.success) {
        const detail =
          (bn ? result.errorBn : result.errorEn) ||
          result.errorBn ||
          result.errorEn ||
          result.code ||
          String(response.status);
        setNotice({
          tone: 'error',
          text: t(`অনুরোধ সফল হয়নি: ${detail}`, `Request failed: ${detail}`),
        });
        return false;
      }
      syncFromPayload(result);
      if (successMsg) setNotice({ tone: 'success', text: successMsg });
      return true;
    } catch {
      setNotice({
        tone: 'error',
        text: t('নেটওয়ার্ক ত্রুটি। একটু পর আবার চেষ্টা করুন।', 'Network error. Please retry.'),
      });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveAndroidGateway(event: React.FormEvent) {
    event.preventDefault();
    if (!data?.configured && (!username.trim() || !password)) {
      setNotice({
        tone: 'error',
        text: t('প্রথমবার সংযোগের জন্য Username ও Password উভয়ই দিন।', 'Enter both Username and Password for initial setup.'),
      });
      return;
    }
    if (serverMode === 'private' && !serverUrl.trim()) {
      setNotice({
        tone: 'error',
        text: t('Private সার্ভারের HTTPS URL দিন।', 'Enter your private server HTTPS URL.'),
      });
      return;
    }
    if (serverMode === 'private' && /\/mobile\/v1(?:\/|$)/i.test(serverUrl)) {
      setNotice({
        tone: 'error',
        text: t(
          '/mobile/v1 শুধু Android অ্যাপের রেজিস্ট্রেশন URL। শুধু সার্ভার ডোমেইন দিন (যেমন: https://sms.yourdomain.com)।',
          '/mobile/v1 is for the Android app registration API. Enter only the server root URL (e.g., https://sms.yourdomain.com).'
        ),
      });
      return;
    }

    const ok = await action(
      {
        action: 'save_credentials',
        ...(username.trim() ? { username: username.trim() } : {}),
        ...(password ? { password } : {}),
        serverMode,
        ...(serverMode === 'private' ? { serverUrl: serverUrl.trim() } : { serverUrl: '' }),
        deviceId: deviceId.trim(),
        defaultSimNumber: defaultSim ? Number(defaultSim) : null,
      },
      t('Phone SMS Gateway সেটিংস এনক্রিপ্ট করে সংরক্ষিত হয়েছে।', 'Phone SMS Gateway settings encrypted and saved.')
    );
    if (ok) {
      setUsername('');
      setPassword('');
    }
  }

  async function testAndroidConnection() {
    setTestingConn(true);
    setConnResult(null);
    setNotice(null);
    try {
      const response = await adminFetch('/api/admin/sms-gateway', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test_connection',
          ...(username.trim() ? { username: username.trim() } : {}),
          ...(password ? { password } : {}),
          serverMode,
          ...(serverMode === 'private' ? { serverUrl: serverUrl.trim() } : { serverUrl: '' }),
        }),
      });
      const result = (await response.json()) as {
        success?: boolean;
        devices?: GatewayDevice[];
        endpointUrl?: string;
        errorEn?: string;
        errorBn?: string;
        code?: string;
      };
      if (response.ok && result.success) {
        const list = result.devices ?? [];
        setConnResult({
          ok: true,
          devices: list,
          endpointUrl: result.endpointUrl,
          message:
            list.length > 0
              ? t(`সংযোগ সফল। ${list.length}টি Android ডিভাইস পাওয়া গেছে।`, `Connected. Found ${list.length} Android device(s).`)
              : t(
                  'সংযোগ ও লগইন সফল, কিন্তু এখনো কোনো ডিভাইস রেজিস্টার করা দেখাচ্ছে না।',
                  'Connected and authenticated, but no registered Android devices were returned yet.'
                ),
        });
      } else {
        setConnResult({
          ok: false,
          message:
            (bn ? result.errorBn : result.errorEn) ||
            result.errorEn ||
            result.errorBn ||
            result.code ||
            `HTTP ${response.status}`,
        });
      }
    } catch {
      setConnResult({
        ok: false,
        message: t('নেটওয়ার্ক ত্রুটি। সার্ভার URL ও সংযোগ পরীক্ষা করুন।', 'Network error while testing connection.'),
      });
    } finally {
      setTestingConn(false);
    }
  }

  async function saveRouting(extra?: { revokeHttpApiKey?: boolean }) {
    if (isAndroidGatewayHostInThirdParty(httpCfg.endpointUrl)) {
      setNotice({
        tone: 'error',
        text: t(
          'api.sms-gate.app বা /mobile/v1 Third-Party API ঘরে দেবেন না — উপরের Phone SMS Gateway ফর্মে Basic Auth দিয়ে সেট করুন।',
          'Do not enter api.sms-gate.app or /mobile/v1 in Third-Party API — configure it inside the Phone SMS Gateway form above using Basic Auth.'
        ),
      });
      return;
    }
    const ok = await action(
      {
        action: 'save_routing',
        androidGatewayEnabled: androidEnabled,
        httpProviderEnabled: httpEnabled,
        primaryChannel,
        fallbackEnabled,
        events: smsEvents,
        httpProviderConfig: httpCfg,
        ...(httpApiKeyInput.trim() ? { httpApiKey: httpApiKeyInput.trim() } : {}),
        ...(extra?.revokeHttpApiKey ? { revokeHttpApiKey: true } : {}),
      },
      extra?.revokeHttpApiKey
        ? t('SMS প্রোভাইডার API কী প্রত্যাহার করা হয়েছে।', 'Third-Party SMS Provider API key revoked.')
        : t('SMS চ্যানেল রাউটিং, প্রোভাইডার কনফিগ ও ইভেন্ট সুইচ সংরক্ষিত হয়েছে।', 'SMS channel routing, provider config & event toggles saved.')
    );
    if (ok) setHttpApiKeyInput('');
  }

  async function runTestSms(channel: 'auto' | SmsChannelId) {
    const normalized = normalizeClientBdPhone(testPhone);
    if (!normalized) {
      setNotice({
        tone: 'error',
        text: t(
          'সঠিক বাংলাদেশি নম্বর দিন (01XXXXXXXXX বা +8801XXXXXXXXX)।',
          'Enter a valid Bangladesh phone number (01XXXXXXXXX or +8801XXXXXXXXX).'
        ),
      });
      return;
    }
    setTestPhone(normalized);
    setTestingChannel(channel);
    setNotice(null);
    setTestOutcome(null);
    try {
      const response = await adminFetch('/api/admin/sms-gateway', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test_sms',
          phone: normalized,
          ...(testText.trim() ? { text: testText.trim() } : {}),
          ...(testSimOverride ? { simNumber: Number(testSimOverride) } : {}),
          channel,
        }),
      });
      const result = (await response.json()) as GatewayData & {
        success?: boolean;
        code?: string;
        errorEn?: string;
        errorBn?: string;
        testResult?: {
          ok: boolean;
          primaryChannel: SmsChannelId;
          channelUsed: SmsChannelId | null;
          fallbackUsed: boolean;
          primaryFailedReason: string | null;
          status: string;
          errorEn: string | null;
          attempts?: SmsAttemptTrace[];
        };
      };
      if (result.messages) syncFromPayload(result);
      if (result.success && result.testResult?.ok) {
        const used = channelLabel(result.testResult.channelUsed);
        const fb = result.testResult.fallbackUsed
          ? t(
              ` (প্রাইমারি ব্যর্থ হওয়ায় স্বয়ংক্রিয়ভাবে ${used} ফলব্যাকে পাঠানো হয়েছে — কারণ: ${result.testResult.primaryFailedReason ?? 'error'})`,
              ` (Auto-switched to ${used} fallback after primary failed: ${result.testResult.primaryFailedReason ?? 'error'})`
            )
          : ` (${used})`;
        const summary = `${t('টেস্ট SMS পাঠানো হয়েছে', 'Test SMS accepted by gateway')}${fb}.`;
        setNotice({ tone: 'success', text: summary });
        setTestOutcome({ ok: true, summary, attempts: result.testResult.attempts });
      } else {
        const reason =
          result.testResult?.errorEn ||
          (bn ? result.errorBn : result.errorEn) ||
          result.errorEn ||
          result.errorBn ||
          result.code ||
          `HTTP ${response.status}`;
        const summary = t(`টেস্ট SMS ব্যর্থ: ${reason}`, `Test SMS failed: ${reason}`);
        setNotice({ tone: 'error', text: summary });
        setTestOutcome({
          ok: false,
          summary,
          errorEn: result.testResult?.errorEn ?? reason,
          attempts: result.testResult?.attempts,
        });
      }
    } catch {
      const summary = t('টেস্ট SMS পাঠাতে নেটওয়ার্ক ত্রুটি হয়েছে।', 'Network error while sending test SMS.');
      setNotice({ tone: 'error', text: summary });
      setTestOutcome({ ok: false, summary });
    } finally {
      setTestingChannel(null);
    }
  }

  const field =
    'w-full min-h-[44px] rounded-[var(--radius-md)] border border-border bg-bg px-3 py-2 text-ink text-base md:text-sm focus:outline-none focus:border-ink';
  const btn =
    'min-h-[44px] rounded-[var(--radius-md)] border border-border bg-bg px-3.5 py-2 text-xs font-semibold text-ink hover:bg-surface disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-1.5 transition-colors';
  const btnPrimary =
    'min-h-[44px] rounded-[var(--radius-md)] bg-ink px-4 py-2 text-xs font-semibold text-bg hover:opacity-90 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-1.5 transition-opacity';

  const anyReady =
    typeof data?.anyChannelReady === 'boolean' ? data.anyChannelReady : data?.configured === true;
  const thirdPartyUrlInvalid = isAndroidGatewayHostInThirdParty(httpCfg.endpointUrl);

  const secondaryChannel: SmsChannelId =
    primaryChannel === 'android_gateway' ? 'http_provider' : 'android_gateway';
  const channelIsReady = (ch: SmsChannelId) =>
    ch === 'android_gateway'
      ? Boolean(data?.configured && androidEnabled)
      : Boolean(data?.httpProviderConfigured && httpEnabled);

  const primaryNodeReady = !data?.stopped && channelIsReady(primaryChannel);
  const fallbackNodeReady = !data?.stopped && fallbackEnabled && channelIsReady(secondaryChannel);
  const isCheckingLive = loadingInitial || testingConn || testingChannel !== null;

  return (
    <section className="space-y-4" aria-label="SMS Channels & Setup">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <h2 className="text-base font-bold text-ink flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-muted shrink-0" aria-hidden="true" />
            <span>{t('SMS গেটওয়ে, রাউটিং ও অটোমেশন সেটআপ', 'SMS Gateway, Routing & Automation Setup')}</span>
          </h2>
          <p className="text-xs text-muted">
            {t(
              'ফোনভিত্তিক Android SIM গেটওয়ে, থার্ড-পার্টি HTTP SMS প্রোভাইডার, প্রাইমারি/ফলব্যাক এবং অটো-ট্রিগার সেটআপ।',
              'Single setup hub for Phone Android SIM Gateway, Third-Party HTTP SMS Provider, Primary/Fallback routing, and order/cart auto-triggers.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onOpenMessagesLogs && (
            <button type="button" onClick={onOpenMessagesLogs} className={btn}>
              <ListChecks className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
              <span>{t('মেসেজ ও লগস দেখুন', 'Open Messages & Logs')}</span>
            </button>
          )}
          <a
            className="inline-flex min-h-[44px] items-center px-2.5 text-xs underline text-muted hover:text-ink shrink-0"
            href="https://github.com/capcom6/android-sms-gateway"
            target="_blank"
            rel="noopener noreferrer"
          >
            {t('অফিসিয়াল Android অ্যাপ', 'Official Android app')} ↗
          </a>
        </div>
      </div>

      {/* Diagnostic / Critical Alerts */}
      {data?.credentialsKeyMismatch && (
        <div
          role="alert"
          className="rounded-[var(--radius-md)] border border-warning/40 bg-warning/10 px-3.5 py-2.5 text-xs text-ink flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 text-warning-ink shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-0.5">
            <p className="font-semibold text-warning-ink">
              {t('সংরক্ষিত গেটওয়ে পাসওয়ার্ড ডিক্রিপ্ট করা যায়নি', 'Saved gateway credentials cannot be decrypted')}
            </p>
            <p className="text-muted">
              {t(
                'সার্ভার এনক্রিপশন কী পরিবর্তিত হয়েছে বলে আগের সেভ করা লগইন পড়া যাচ্ছে না। নিচে Username ও Password আবার দিয়ে সেভ করুন।',
                'The stored encrypted password does not match the active server encryption key. Re-enter Username and Password below and save.'
              )}
            </p>
          </div>
        </div>
      )}

      {data?.stopped && (
        <div
          role="alert"
          className="rounded-[var(--radius-md)] border border-danger/40 bg-danger/10 px-3.5 py-3 text-xs text-ink flex flex-wrap items-center justify-between gap-3"
        >
          <div className="space-y-0.5 min-w-0 flex-1">
            <p className="font-bold flex items-center gap-1.5 text-danger">
              <Power className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {data.emergencyStopActive
                  ? t('গ্লোবাল ইমার্জেন্সি স্টপ চালু — সকল SMS পাঠানো বন্ধ', 'Global Emergency Stop active — all SMS sending paused')
                  : t('SMS কিল সুইচ চালু — সরাসরি ও অটো SMS সাময়িকভাবে বন্ধ', 'SMS Kill Switch active — direct & automated SMS paused')}
              </span>
            </p>
            <p className="text-muted">
              {data.emergencyStopActive
                ? t(
                    'ড্যাশবোর্ড / কন্ট্রোল সেন্টার থেকে Emergency Stop বন্ধ করলে SMS পাঠানো পুনরায় চালু হবে।',
                    'Turn off Emergency Stop from the header or Control Center to resume SMS sending.'
                  )
                : t(
                    'আগে জরুরি কিল-সুইচ চালু করা হয়েছিল বলে কোনো SMS যাচ্ছে না। পাশের বাটনে ক্লিক করে আবার চালু করুন।',
                    'SMS dispatching is paused because the Automation Kill Switch is active. Click Resume to re-enable SMS sending.'
                  )}
            </p>
          </div>
          {!data.emergencyStopActive && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void action(
                  { action: 'resume_kill_switch' },
                  t('SMS পাঠানো পুনরায় চালু করা হয়েছে।', 'SMS sending has been resumed.')
                )
              }
              className={btnPrimary}
            >
              {t('SMS পুনরায় চালু করুন', 'Resume SMS Sending')}
            </button>
          )}
        </div>
      )}

      {clearedUrlWarning && (
        <div
          role="alert"
          className="rounded-[var(--radius-md)] border border-warning/40 bg-warning/10 px-3.5 py-2.5 text-xs text-ink flex items-start justify-between gap-2"
        >
          <div className="space-y-0.5">
            <p className="font-semibold flex items-center gap-1.5 text-warning-ink">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {t('Third-Party SMS API থেকে ভুল URL সরিয়ে দেওয়া হয়েছে', 'Removed misconfigured URL from Third-Party SMS API')}
              </span>
            </p>
            <p className="text-muted">
              {t(
                `আগে Third-Party API ঘরে "${clearedUrlWarning}" দেওয়া ছিল। ওটা Android অ্যাপের রেজিস্ট্রেশন URL। নিচের "Phone SMS Gateway" সেকশনে অ্যাপের Username ও Password দিন।`,
                `"${clearedUrlWarning}" was saved under Third-Party SMS API, which is the Android app registration path. Use the Phone SMS Gateway section below instead.`
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setClearedUrlWarning(null)}
            className="min-h-[44px] px-2.5 text-xs underline text-muted hover:text-ink shrink-0 cursor-pointer"
          >
            {t('বন্ধ', 'Dismiss')}
          </button>
        </div>
      )}

      {notice && (
        <p
          role="status"
          className={`text-xs font-medium rounded-[var(--radius-md)] border px-3.5 py-2.5 ${
            notice.tone === 'error'
              ? 'border-danger/35 bg-danger/10 text-danger'
              : notice.tone === 'success'
                ? 'border-success/35 bg-success/10 text-success-ink'
                : 'border-border bg-surface text-ink'
          }`}
        >
          {notice.text}
        </p>
      )}

      {/* Single-Elevation Unified Workspace Container */}
      <div className="rounded-[var(--radius-lg)] border border-border bg-bg shadow-[var(--shadow-xs)] divide-y divide-border overflow-hidden">
        {/* Live Connection Telemetry & Primary -> Fallback Signal Path */}
        <div className="bg-surface/40 px-4 py-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2.5 text-xs font-semibold text-ink">
              <span className="relative flex h-3 w-3 items-center justify-center shrink-0" aria-hidden="true">
                {!prefersReducedMotion && (anyReady && !data?.stopped || isCheckingLive) && (
                  <motion.span
                    className={`absolute inset-0 rounded-full ${isCheckingLive ? 'bg-info' : 'bg-success'}`}
                    animate={{ scale: [1, 2], opacity: [0.6, 0] }}
                    transition={{ duration: 1.8, repeat: Infinity, ease: 'easeOut' }}
                  />
                )}
                <span
                  className={`relative h-2 w-2 rounded-full ${
                    isCheckingLive
                      ? 'bg-info'
                      : data?.stopped
                        ? 'bg-danger'
                        : anyReady
                          ? 'bg-success'
                          : 'bg-warning'
                  }`}
                />
              </span>
              <span>
                {isCheckingLive
                  ? t('গেটওয়ে সংযোগ যাচাই হচ্ছে…', 'Verifying gateway route…')
                  : data?.stopped
                    ? t('বন্ধ — জরুরি কিল সুইচ সক্রিয়', 'Paused — Kill switch active')
                    : connResult?.ok
                      ? t(
                          `সংযুক্ত ও লাইভ (${connResult.devices?.length ?? 0} ডিভাইস)`,
                          `Live & verified (${connResult.devices?.length ?? 0} device(s))`
                        )
                      : anyReady
                        ? t('সক্রিয় — অন্তত একটি SMS চ্যানেল প্রস্তুত', 'Active — SMS route ready')
                        : t('সংযুক্ত নয় — নিচে অন্তত একটি চ্যানেল সেট করুন', 'Not connected — configure a channel below')}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
              <span>
                {t('Phone:', 'Phone:')}{' '}
                <strong className={data?.configured ? 'text-success-ink' : 'text-ink'}>
                  {data?.configured
                    ? t(
                        `সংরক্ষিত (${data.gatewayMeta?.serverMode === 'private' ? 'Private' : 'Cloud'})`,
                        `Configured (${data.gatewayMeta?.serverMode === 'private' ? 'Private' : 'Cloud'})`
                      )
                    : t('সেট নেই', 'Not set')}
                </strong>
                {data?.gatewayMeta?.defaultSimNumber ? ` · SIM ${data.gatewayMeta.defaultSimNumber}` : ''}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {t('HTTP API:', 'HTTP API:')}{' '}
                <strong className={data?.httpProviderConfigured ? 'text-success-ink' : 'text-ink'}>
                  {data?.httpProviderConfigured
                    ? t('কনফিগার্ড', 'Configured')
                    : data?.httpApiKeyConfigured
                      ? t('কী আছে · URL দিন', 'Key saved · Add URL')
                      : t('নেই', 'Not set')}
                </strong>
              </span>
            </div>
          </div>

          {/* Animated Live Primary -> Fallback Routing Visualizer */}
          <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-center gap-2.5 text-xs">
            <div
              className={`flex items-center justify-between gap-2.5 rounded-[var(--radius-md)] border px-3 py-2 ${
                primaryNodeReady ? 'border-success/35 bg-bg' : 'border-border bg-bg'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {primaryChannel === 'android_gateway' ? (
                  <Smartphone className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                ) : (
                  <Globe className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                )}
                <div className="min-w-0">
                  <span className="block text-[10px] uppercase tracking-wider text-muted font-semibold">
                    {t('প্রাইমারি রুট', 'Primary Route')}
                  </span>
                  <span className="block font-semibold text-ink truncate">{channelLabel(primaryChannel)}</span>
                </div>
              </div>
              <span className={`text-[11px] font-semibold shrink-0 ${primaryNodeReady ? 'text-success-ink' : 'text-muted'}`}>
                {data?.stopped
                  ? t('বন্ধ', 'Paused')
                  : primaryNodeReady
                    ? t('প্রস্তুত', 'Ready')
                    : !channelIsReady(primaryChannel) && (primaryChannel === 'android_gateway' ? !androidEnabled : !httpEnabled)
                      ? t('অফ', 'Off')
                      : t('অসম্পূর্ণ', 'Not set')}
              </span>
            </div>

            <div className="flex items-center justify-center px-1 py-0.5" aria-hidden="true">
              <div className="relative flex items-center gap-1.5 text-[11px] text-muted">
                <div className="relative w-12 h-1 rounded-full bg-border overflow-hidden">
                  {!prefersReducedMotion && (primaryNodeReady || fallbackNodeReady) && (
                    <motion.span
                      className="absolute top-0 bottom-0 w-4 rounded-full bg-success"
                      animate={{ x: [-16, 48] }}
                      transition={{ duration: 1.6, repeat: Infinity, ease: 'linear' }}
                    />
                  )}
                </div>
                <ArrowRight className={`w-3.5 h-3.5 ${fallbackEnabled ? 'text-ink' : 'text-muted'}`} />
              </div>
            </div>

            <div
              className={`flex items-center justify-between gap-2.5 rounded-[var(--radius-md)] border px-3 py-2 ${
                fallbackNodeReady ? 'border-success/35 bg-bg' : 'border-border bg-bg'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {secondaryChannel === 'android_gateway' ? (
                  <Smartphone className="w-4 h-4 text-muted shrink-0" aria-hidden="true" />
                ) : (
                  <Globe className="w-4 h-4 text-muted shrink-0" aria-hidden="true" />
                )}
                <div className="min-w-0">
                  <span className="block text-[10px] uppercase tracking-wider text-muted font-semibold">
                    {t('ফলব্যাক রুট', 'Fallback Route')}
                  </span>
                  <span className="block font-semibold text-ink truncate">
                    {fallbackEnabled ? channelLabel(secondaryChannel) : t('ফলব্যাক বন্ধ', 'Fallback Disabled')}
                  </span>
                </div>
              </div>
              <span className={`text-[11px] font-semibold shrink-0 ${fallbackNodeReady ? 'text-success-ink' : 'text-muted'}`}>
                {!fallbackEnabled
                  ? t('নিষ্ক্রিয়', 'Off')
                  : fallbackNodeReady
                    ? t('সতর্ক প্রস্তুত', 'Armed')
                    : t('সেট নেই', 'Not ready')}
              </span>
            </div>
          </div>
        </div>

        {/* 1. Phone SMS Gateway */}
        <form className="p-4 sm:p-5 space-y-3.5 text-xs" onSubmit={saveAndroidGateway}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-0.5">
              <h3 className="text-sm font-bold text-ink flex items-center gap-1.5">
                <Smartphone className="w-4 h-4 text-muted shrink-0" aria-hidden="true" />
                <span>{t('১. ফোন SMS গেটওয়ে (capcom6/android-sms-gateway)', '1. Phone SMS Gateway (capcom6/android-sms-gateway)')}</span>
              </h3>
              <p className="text-xs text-muted">
                {t(
                  'অ্যাপ খুলে Cloud Server (অথবা আপনার Private HTTPS Server) চালু করে সেখানকার Username ও Password দিন। HTTP Basic Auth ব্যবহৃত হয়।',
                  'Open the Android app, enable Cloud Server (or your Private HTTPS Server), and enter the generated Username and Password. Uses HTTP Basic Auth.'
                )}
              </p>
            </div>
            <span className={`text-[11px] font-semibold shrink-0 ${data?.configured ? 'text-success-ink' : 'text-muted'}`}>
              {data?.configured
                ? t(
                    `সংরক্ষিত (${data.gatewayMeta?.serverMode === 'private' ? 'Private' : 'Cloud'})`,
                    `Configured (${data.gatewayMeta?.serverMode === 'private' ? 'Private' : 'Cloud'})`
                  )
                : t('এখনো সেট করা হয়নি', 'Not configured')}
            </span>
          </div>

          <div className="flex flex-wrap gap-1 p-1 bg-surface border border-border rounded-[var(--radius-md)] w-fit">
            <button
              type="button"
              onClick={() => setServerMode('cloud')}
              className={`min-h-[44px] px-3.5 rounded-[var(--radius-sm)] text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                serverMode === 'cloud'
                  ? 'bg-bg text-ink border border-border font-semibold shadow-[var(--shadow-xs)]'
                  : 'text-muted hover:text-ink'
              }`}
            >
              {t('Cloud (api.sms-gate.app)', 'Cloud (api.sms-gate.app)')}
            </button>
            <button
              type="button"
              onClick={() => setServerMode('private')}
              className={`min-h-[44px] px-3.5 rounded-[var(--radius-sm)] text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                serverMode === 'private'
                  ? 'bg-bg text-ink border border-border font-semibold shadow-[var(--shadow-xs)]'
                  : 'text-muted hover:text-ink'
              }`}
            >
              {t('Private HTTPS Server', 'Private HTTPS Server')}
            </button>
          </div>

          {serverMode === 'private' ? (
            <label className="block space-y-1">
              <span className="font-medium text-ink">
                {t('Private Server Base URL (শুধু HTTPS)', 'Private Server Base URL (HTTPS only)')}
              </span>
              <input
                type="url"
                className={field}
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                placeholder="https://sms.yourdomain.com"
                required
              />
              <span className="block text-[11px] text-muted">
                {t(
                  'সার্ভার URL অটোমেটিক /3rdparty/v1/messages-এ সেট হবে। /mobile/v1 বা লোকাল Wi-Fi IP (192.168.x.x) দেবেন না।',
                  'Automatically appends /3rdparty/v1/messages. Do not enter /mobile/v1 or local Wi-Fi IPs (192.168.x.x).'
                )}
              </span>
            </label>
          ) : (
            <p className="text-[11px] text-muted bg-surface border border-border rounded-[var(--radius-md)] px-3 py-2 font-mono break-all">
              Endpoint: https://api.sms-gate.app/3rdparty/v1/messages · Auth: Basic
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="font-medium text-ink">{t('Username (অ্যাপ থেকে)', 'Username (from app)')}</span>
              <input
                className={field}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="off"
                maxLength={128}
                required={!data?.configured}
                placeholder={data?.configured ? t('সংরক্ষিত — বদলাতে নতুন লিখুন', 'Saved — enter new to replace') : 'App Cloud username'}
              />
            </label>
            <label className="block space-y-1">
              <span className="font-medium text-ink">{t('Password (অ্যাপ থেকে)', 'Password (from app)')}</span>
              <input
                type="password"
                className={field}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                maxLength={512}
                required={!data?.configured}
                placeholder={data?.configured ? t('•••••••• (সংরক্ষিত)', '•••••••• (saved)') : 'App Cloud password'}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="font-medium text-ink">{t('Device ID (ঐচ্ছিক — একাধিক ফোন থাকলে)', 'Device ID (optional — multi-phone)')}</span>
              <input
                className={field}
                value={deviceId}
                onChange={(e) => setDeviceId(e.target.value)}
                autoComplete="off"
                maxLength={128}
                placeholder={t('ফাঁকা রাখলে ডিফল্ট ফোন', 'Blank = default device')}
              />
            </label>
            <label className="block space-y-1">
              <span className="font-medium text-ink">{t('ডিফল্ট SIM Slot', 'Default SIM Slot')}</span>
              <select
                className={field}
                value={defaultSim}
                onChange={(e) => setDefaultSim(e.target.value)}
              >
                <option value="">{t('Auto (ফোনের ডিফল্ট SIM)', 'Auto (phone default SIM)')}</option>
                <option value="1">SIM 1</option>
                <option value="2">SIM 2</option>
                <option value="3">SIM 3</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button disabled={busy} className={btnPrimary} type="submit">
              {t('Phone Gateway সংরক্ষণ', 'Save Phone Gateway')}
            </button>
            <button
              disabled={busy || testingConn}
              className={btn}
              type="button"
              onClick={() => void testAndroidConnection()}
            >
              {testingConn ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-ink" aria-hidden="true" />
              ) : (
                <PlugZap className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
              )}
              <span>{testingConn ? t('যাচাই হচ্ছে...', 'Checking...') : t('সংযোগ ও Device ID চেক', 'Test Connection & Devices')}</span>
            </button>
            {data?.configured && !confirmRevokeGateway && (
              <button
                disabled={busy}
                className={btn}
                type="button"
                onClick={() => setConfirmRevokeGateway(true)}
              >
                {t('সংযোগ প্রত্যাহার', 'Revoke')}
              </button>
            )}
          </div>

          {confirmRevokeGateway && (
            <div
              role="group"
              className="rounded-[var(--radius-md)] border border-danger/35 bg-danger/10 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-ink"
            >
              <span>
                {t(
                  'সংরক্ষিত Phone SMS Gateway Username ও Password মুছে ফেলবেন?',
                  'Revoke and delete saved Phone SMS Gateway credentials?'
                )}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className={btn}
                  onClick={() => setConfirmRevokeGateway(false)}
                >
                  {t('বাতিল', 'Cancel')}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void action(
                      { action: 'revoke_credentials' },
                      t('সংযোগ প্রত্যাহার হয়েছে।', 'Credentials revoked.')
                    )
                  }
                  className="min-h-[44px] rounded-[var(--radius-md)] bg-danger px-3.5 py-2 text-xs font-semibold text-bg hover:opacity-90 cursor-pointer"
                >
                  {t('হ্যাঁ, মুছে ফেলুন', 'Confirm revoke')}
                </button>
              </div>
            </div>
          )}

          {connResult && (
            <div
              role="status"
              className={`rounded-[var(--radius-md)] border px-3.5 py-2.5 space-y-2 text-xs ${
                connResult.ok
                  ? 'border-success/35 bg-success/10 text-ink'
                  : 'border-danger/35 bg-danger/10 text-ink'
              }`}
            >
              <p className="font-semibold flex items-center gap-1.5">
                {connResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-success-ink shrink-0" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-danger shrink-0" aria-hidden="true" />
                )}
                <span>{connResult.message}</span>
              </p>
              {connResult.devices && connResult.devices.length > 0 && (
                <ul className="divide-y divide-border border border-border rounded-[var(--radius-md)] bg-bg">
                  {connResult.devices.map((dev) => (
                    <li key={dev.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-ink break-all">{dev.id}</span>
                        {dev.name && <span className="text-muted"> · {dev.name}</span>}
                        {dev.lastSeen && (
                          <span className="text-muted tabular-nums">
                            {' '}· {new Date(dev.lastSeen).toLocaleString(bn ? 'bn-BD' : 'en-GB')}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setDeviceId(dev.id);
                          setNotice({
                            tone: 'info',
                            text: t(`Device ID নির্বাচিত: ${dev.id}। সেভ বাটনে ক্লিক করুন।`, `Selected Device ID: ${dev.id}. Click Save to persist.`),
                          });
                        }}
                        className={btn}
                      >
                        {t('ব্যবহার করুন', 'Use')}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </form>

        {/* 2. Primary -> Fallback Routing, Third-Party HTTP Provider & Auto-Trigger Events */}
        <form
          className="p-4 sm:p-5 space-y-4 text-xs"
          onSubmit={(e) => {
            e.preventDefault();
            void saveRouting();
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-ink flex items-center gap-1.5">
              <ArrowLeftRight className="w-4 h-4 text-muted" aria-hidden="true" />
              <span>{t('২. SMS প্রাইমারি ও ফলব্যাক রাউটিং', '2. SMS Primary & Fallback Routing')}</span>
            </h3>
            <span className="text-xs text-muted">
              {t(
                `প্রাইমারি: ${channelLabel(primaryChannel)} → ফলব্যাক: ${fallbackEnabled ? channelLabel(secondaryChannel) : 'বন্ধ'}`,
                `Primary: ${channelLabel(primaryChannel)} → Fallback: ${fallbackEnabled ? channelLabel(secondaryChannel) : 'Off'}`
              )}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="flex items-center justify-between gap-2 min-h-[44px] px-3.5 py-2 rounded-[var(--radius-md)] border border-border bg-surface/50 cursor-pointer">
              <span className="flex items-center gap-2 font-semibold text-ink">
                <input type="checkbox" className="w-4 h-4" checked={androidEnabled} onChange={(e) => setAndroidEnabled(e.target.checked)} />
                <span>{t('ফোন SMS গেটওয়ে (Android SIM)', 'Phone SMS Gateway (Android SIM)')}</span>
              </span>
              <span className={`text-xs font-medium ${data?.configured ? 'text-success-ink' : 'text-muted'}`}>
                {data?.configured ? t('প্রস্তুত', 'Ready') : t('সেট করা হয়নি', 'Not set')}
              </span>
            </label>

            <label className="flex items-center justify-between gap-2 min-h-[44px] px-3.5 py-2 rounded-[var(--radius-md)] border border-border bg-surface/50 cursor-pointer">
              <span className="flex items-center gap-2 font-semibold text-ink">
                <input type="checkbox" className="w-4 h-4" checked={httpEnabled} onChange={(e) => setHttpEnabled(e.target.checked)} />
                <span>{t('থার্ড-পার্টি SMS প্রোভাইডার (API)', 'Third-Party SMS Provider (API)')}</span>
              </span>
              <span className={`text-xs font-medium ${data?.httpProviderConfigured ? 'text-success-ink' : 'text-muted'}`}>
                {data?.httpProviderConfigured ? t('কনফিগার্ড', 'Ready') : t('URL নেই', 'No URL')}
              </span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <div>
              <label htmlFor="sms-primary-channel" className="block font-medium text-ink mb-1">
                {t('প্রাইমারি SMS চ্যানেল', 'Primary SMS Channel')}
              </label>
              <select
                id="sms-primary-channel"
                value={primaryChannel}
                onChange={(e) => setPrimaryChannel(e.target.value === 'http_provider' ? 'http_provider' : 'android_gateway')}
                className={field}
              >
                <option value="android_gateway">
                  {t('ফোন SMS গেটওয়ে (প্রাইমারি) → SMS প্রোভাইডার (ফলব্যাক)', 'Phone SMS Gateway (Primary) → SMS Provider (Fallback)')}
                </option>
                <option value="http_provider">
                  {t('SMS প্রোভাইডার (প্রাইমারি) → ফোন SMS গেটওয়ে (ফলব্যাক)', 'SMS Provider (Primary) → Phone SMS Gateway (Fallback)')}
                </option>
              </select>
            </div>
            <label className="flex items-center gap-2 min-h-[44px] px-3.5 rounded-[var(--radius-md)] border border-border bg-surface/50 cursor-pointer">
              <input type="checkbox" className="w-4 h-4" checked={fallbackEnabled} onChange={(e) => setFallbackEnabled(e.target.checked)} />
              <span className="font-medium text-ink">
                {t('প্রাইমারি ব্যর্থ হলে স্বয়ংক্রিয় ফলব্যাক চালু রাখুন', 'Enable automatic fallback on primary failure')}
              </span>
            </label>
          </div>

          {/* Third-Party HTTP SMS Provider Configuration */}
          <details className="rounded-[var(--radius-md)] border border-border bg-surface/40 px-3.5 py-1.5" open={httpEnabled || thirdPartyUrlInvalid}>
            <summary className="cursor-pointer font-semibold text-ink min-h-[44px] flex items-center justify-between gap-2 select-none">
              <span>
                {t(
                  'থার্ড-পার্টি SMS প্রোভাইডার API কনফিগারেশন (ঐচ্ছিক — BulkSMSBD / GreenWeb)',
                  'Third-Party SMS Provider API Configuration (Optional — BulkSMSBD / GreenWeb)'
                )}
                {data?.httpProviderConfigured ? ` · ${httpCfg.providerName}` : ''}
              </span>
              <ChevronDown className="w-4 h-4 text-muted shrink-0" aria-hidden="true" />
            </summary>
            <div className="pt-2 pb-3 space-y-3 border-t border-border mt-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-medium text-ink">{t('প্রোভাইডার নাম', 'Provider Name')}</span>
                  <input className={field} value={httpCfg.providerName} onChange={(e) => setHttpCfg((p) => ({ ...p, providerName: e.target.value }))} maxLength={80} />
                </label>
                <label className="block space-y-1">
                  <span className="font-medium text-ink">{t('Sender ID / Masking (ঐচ্ছিক)', 'Sender ID / Masking (optional)')}</span>
                  <input className={field} value={httpCfg.senderId} onChange={(e) => setHttpCfg((p) => ({ ...p, senderId: e.target.value }))} placeholder="PANCHABINDU" maxLength={40} />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="font-medium text-ink">{t('API Endpoint URL (শুধু HTTPS — api.sms-gate.app নয়)', 'API Endpoint URL (HTTPS only — NOT api.sms-gate.app)')}</span>
                <input className={field} type="url" value={httpCfg.endpointUrl} onChange={(e) => setHttpCfg((p) => ({ ...p, endpointUrl: e.target.value }))} placeholder="https://bulksmsbd.net/api/smsapi" />
              </label>
              {thirdPartyUrlInvalid && (
                <p className="text-xs text-danger">
                  {t(
                    'এটি Android SMS Gateway URL — উপরের "১. ফোন SMS গেটওয়ে" সেকশন ব্যবহার করুন।',
                    'This is an Android SMS Gateway URL — use section "1. Phone SMS Gateway" above.'
                  )}
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block space-y-1">
                  <span className="font-medium text-ink">{t('HTTP মেথড', 'HTTP Method')}</span>
                  <select className={field} value={httpCfg.httpMethod} onChange={(e) => setHttpCfg((p) => ({ ...p, httpMethod: e.target.value as HttpSmsProviderConfig['httpMethod'] }))}>
                    <option value="POST_JSON">POST (JSON)</option>
                    <option value="POST_FORM">POST (Form URL-encoded)</option>
                    <option value="GET_QUERY">GET (Query Params)</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="font-medium text-ink">{t('Auth পদ্ধতি', 'Auth Mode')}</span>
                  <select className={field} value={httpCfg.authMode} onChange={(e) => setHttpCfg((p) => ({ ...p, authMode: e.target.value as HttpSmsProviderConfig['authMode'] }))}>
                    <option value="bearer">Authorization: Bearer</option>
                    <option value="header_x_api_key">Header: x-api-key</option>
                    <option value="body_param">Body Parameter</option>
                    <option value="query_param">Query Parameter</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="font-medium text-ink">{t('API Key (এনক্রিপ্টেড)', 'API Key (Encrypted)')}</span>
                  <input
                    type="password"
                    className={field}
                    value={httpApiKeyInput}
                    onChange={(e) => setHttpApiKeyInput(e.target.value)}
                    placeholder={data?.httpApiKeyConfigured ? '•••••••• (saved)' : 'Paste API key'}
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-muted">To param</span>
                  <input className={field} value={httpCfg.toParam} onChange={(e) => setHttpCfg((p) => ({ ...p, toParam: e.target.value }))} maxLength={40} />
                </label>
                <label className="block space-y-1">
                  <span className="text-muted">Message param</span>
                  <input className={field} value={httpCfg.messageParam} onChange={(e) => setHttpCfg((p) => ({ ...p, messageParam: e.target.value }))} maxLength={40} />
                </label>
                <label className="block space-y-1">
                  <span className="text-muted">Sender param</span>
                  <input className={field} value={httpCfg.senderParam} onChange={(e) => setHttpCfg((p) => ({ ...p, senderParam: e.target.value }))} maxLength={40} />
                </label>
                <label className="block space-y-1">
                  <span className="text-muted">API key param</span>
                  <input className={field} value={httpCfg.apiKeyParam} onChange={(e) => setHttpCfg((p) => ({ ...p, apiKeyParam: e.target.value }))} maxLength={40} />
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                {httpCfg.endpointUrl && (
                  <button
                    type="button"
                    disabled={busy}
                    className={btn}
                    onClick={() => void action({ action: 'clear_http_endpoint' }, t('Third-Party Endpoint URL মুছে দেওয়া হয়েছে।', 'Third-Party endpoint URL cleared.'))}
                  >
                    <Trash2 className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
                    <span>{t('Endpoint URL মুছুন', 'Clear Endpoint URL')}</span>
                  </button>
                )}
                {data?.httpApiKeyConfigured && (
                  <button type="button" disabled={busy} className={btn} onClick={() => void saveRouting({ revokeHttpApiKey: true })}>
                    {t('সংরক্ষিত API কী মুছুন', 'Revoke Saved API Key')}
                  </button>
                )}
              </div>
            </div>
          </details>

          {/* Per-event SMS notification switches */}
          <fieldset className="space-y-2">
            <legend className="font-semibold text-ink">
              {t('কোন কোন ইভেন্টে অটো SMS যাবে (অর্ডার ও কার্ট)', 'Automatic SMS Trigger Events (Orders & Cart)')}
            </legend>
            <p className="text-xs text-muted">
              {t(
                'ইমেইল অটো-ইভেন্টগুলো আলাদাভাবে Control Center → Operations ট্যাবে নিয়ন্ত্রিত হয়।',
                'Email trigger events are managed separately inside Control Center → Operations.'
              )}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {SMS_EVENT_OPTIONS.map((ev) => (
                <label
                  key={ev.key}
                  className="flex items-center gap-2 min-h-[44px] px-3 rounded-[var(--radius-md)] border border-border bg-surface/40 cursor-pointer hover:bg-surface"
                >
                  <input
                    type="checkbox"
                    className="w-4 h-4 shrink-0"
                    checked={smsEvents[ev.key] !== false}
                    onChange={(e) => setSmsEvents((prev) => ({ ...prev, [ev.key]: e.target.checked }))}
                  />
                  <span className="text-ink">{bn ? ev.bn : ev.en}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <button type="submit" disabled={busy || thirdPartyUrlInvalid} className={btnPrimary}>
            {t('SMS রাউটিং, প্রোভাইডার ও ইভেন্ট সেভ করুন', 'Save SMS Routing, Provider & Events')}
          </button>
        </form>

        {/* 3. Automation Switches (Inline Confirmation — Zero window.confirm) */}
        <div className="p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-bold text-ink">
            {t('৩. অটোমেশন ও ব্যাকগ্রাউন্ড ডিসপ্যাচ সুইচ', '3. Automation & Background Dispatch Switches')}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-[var(--radius-md)] border border-border bg-surface/40 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-ink inline-flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full ${data?.backgroundEnabled && !data?.stopped ? 'bg-success' : 'bg-muted'}`} aria-hidden="true" />
                  <span>
                    {t('ব্যাকগ্রাউন্ড worker', 'Background worker')}:{' '}
                    <span className={data?.backgroundEnabled ? 'text-success-ink' : 'text-muted'}>
                      {data?.backgroundEnabled ? t('চালু', 'Enabled') : t('বন্ধ', 'Disabled')}
                    </span>
                  </span>
                </p>
                <button
                  type="button"
                  className={btn}
                  disabled={busy || (!data?.backgroundEnabled && (!anyReady || data?.stopped))}
                  onClick={() => {
                    const enabled = !data?.backgroundEnabled;
                    if (enabled) {
                      setPendingSwitchConfirm('background');
                    } else {
                      void action({ action: 'set_background', enabled: false });
                    }
                  }}
                >
                  {data?.backgroundEnabled ? t('বন্ধ করুন', 'Disable') : t('চালু করুন', 'Enable')}
                </button>
              </div>
              <p className="text-xs text-muted">
                {t(
                  'সক্রিয় করলে নির্ধারিত scheduler চলার সময় queued মেসেজ সক্রিয় প্রাইমারি/ফলব্যাক চ্যানেলে পাঠানোর চেষ্টা হবে।',
                  'When enabled, the scheduler dispatches queued SMS through Primary → Fallback routing.'
                )}
              </p>
              {pendingSwitchConfirm === 'background' && (
                <div role="group" className="rounded-[var(--radius-md)] border border-warning/40 bg-bg p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span>{t('সম্মতি-নথিভুক্ত queued SMS ব্যাকগ্রাউন্ডে পাঠানো চালু করবেন?', 'Enable background sending of consent-attested queued SMS?')}</span>
                  <div className="flex items-center gap-2">
                    <button type="button" className={btn} onClick={() => setPendingSwitchConfirm(null)}>
                      {t('বাতিল', 'Cancel')}
                    </button>
                    <button type="button" disabled={busy} className={btnPrimary} onClick={() => void action({ action: 'set_background', enabled: true })}>
                      {t('নিশ্চিত করুন', 'Confirm enable')}
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-[var(--radius-md)] border border-border bg-surface/40 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-ink inline-flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full ${data?.automaticEnabled && !data?.stopped ? 'bg-success' : 'bg-muted'}`} aria-hidden="true" />
                  <span>
                    {t('অর্ডার ও কার্ট স্বয়ংক্রিয় SMS', 'Automated Order & Cart SMS')}:{' '}
                    <span className={data?.automaticEnabled ? 'text-success-ink' : 'text-muted'}>
                      {data?.automaticEnabled ? t('চালু', 'Enabled') : t('বন্ধ', 'Disabled')}
                    </span>
                  </span>
                </p>
                <button
                  type="button"
                  className={btn}
                  disabled={busy || (!data?.automaticEnabled && (!anyReady || data?.stopped))}
                  onClick={() => {
                    const enabled = !data?.automaticEnabled;
                    if (enabled) {
                      setPendingSwitchConfirm('auto');
                    } else {
                      void action({ action: 'set_status_auto', enabled: false });
                    }
                  }}
                >
                  {data?.automaticEnabled ? t('বন্ধ করুন', 'Disable') : t('চালু করুন', 'Enable')}
                </button>
              </div>
              <p className="text-xs text-muted">
                {t(
                  'চালু করলে উপরের টিক দেওয়া ইভেন্টগুলোতে স্বয়ংক্রিয়ভাবে প্রাইমারি/ফলব্যাক চ্যানেলে SMS যাবে।',
                  'When enabled, checked events above automatically dispatch SMS via Primary → Fallback.'
                )}
              </p>
              {pendingSwitchConfirm === 'auto' && (
                <div role="group" className="rounded-[var(--radius-md)] border border-warning/40 bg-bg p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span>{t('স্বয়ংক্রিয় অর্ডার ও কার্ট SMS চালু করবেন?', 'Enable automated order & cart SMS?')}</span>
                  <div className="flex items-center gap-2">
                    <button type="button" className={btn} onClick={() => setPendingSwitchConfirm(null)}>
                      {t('বাতিল', 'Cancel')}
                    </button>
                    <button type="button" disabled={busy} className={btnPrimary} onClick={() => void action({ action: 'set_status_auto', enabled: true })}>
                      {t('নিশ্চিত করুন', 'Confirm enable')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 4. Test SMS Runner */}
        <div className="p-4 sm:p-5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-ink flex items-center gap-1.5">
              <Send className="w-4 h-4 text-muted" aria-hidden="true" />
              <span>{t('৪. আলাদাভাবে SMS চ্যানেল ও ফলব্যাক টেস্ট করুন', '4. Test SMS Channels & Fallback Individually')}</span>
            </h3>
            {testingChannel !== null && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-info">
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                {t('টেস্ট SMS পাঠানো হচ্ছে…', 'Dispatching live test SMS…')}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <label className="block space-y-1 sm:col-span-4">
              <span className="font-medium text-ink">{t('টেস্ট নম্বর (01... বা +8801...)', 'Test recipient (01... or +8801...)')}</span>
              <input className={field} value={testPhone} onChange={(e) => setTestPhone(e.target.value)} placeholder="01712345678" />
            </label>
            <label className="block space-y-1 sm:col-span-5">
              <span className="font-medium text-ink">{t('টেস্ট মেসেজ (ঐচ্ছিক)', 'Test message (optional)')}</span>
              <input className={field} value={testText} onChange={(e) => setTestText(e.target.value)} placeholder={t('ফাঁকা রাখলে ডিফল্ট টেস্ট বার্তা যাবে', 'Leave empty for default test text')} maxLength={400} />
            </label>
            <label className="block space-y-1 sm:col-span-3">
              <span className="font-medium text-ink">{t('SIM Override', 'SIM Override')}</span>
              <select className={field} value={testSimOverride} onChange={(e) => setTestSimOverride(e.target.value)}>
                <option value="">{t('ডিফল্ট SIM', 'Default SIM')}</option>
                <option value="1">SIM 1</option>
                <option value="2">SIM 2</option>
                <option value="3">SIM 3</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || testingChannel !== null || data?.stopped} className={btn} onClick={() => void runTestSms('auto')}>
              {testingChannel === 'auto' ? t('পাঠানো হচ্ছে...', 'Sending...') : t('টেস্ট (প্রাইমারি → ফলব্যাক)', 'Test Primary → Fallback')}
            </button>
            <button type="button" disabled={busy || testingChannel !== null || !data?.configured || data?.stopped} className={btn} onClick={() => void runTestSms('android_gateway')}>
              {testingChannel === 'android_gateway' ? t('পাঠানো হচ্ছে...', 'Sending...') : t('টেস্ট ফোন গেটওয়ে', 'Test Phone Gateway')}
            </button>
            <button type="button" disabled={busy || testingChannel !== null || !data?.httpProviderConfigured || data?.stopped} className={btn} onClick={() => void runTestSms('http_provider')}>
              {testingChannel === 'http_provider' ? t('পাঠানো হচ্ছে...', 'Sending...') : t('টেস্ট SMS প্রোভাইডার', 'Test SMS Provider')}
            </button>
          </div>

          {testOutcome && (
            <div
              role="status"
              className={`rounded-[var(--radius-md)] border px-3.5 py-2.5 space-y-2 text-xs ${
                testOutcome.ok
                  ? 'border-success/35 bg-success/10 text-ink'
                  : 'border-danger/35 bg-danger/10 text-ink'
              }`}
            >
              <p className="font-semibold flex items-center gap-1.5">
                {testOutcome.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-success-ink shrink-0" aria-hidden="true" />
                ) : (
                  <XCircle className="w-4 h-4 text-danger shrink-0" aria-hidden="true" />
                )}
                <span>{testOutcome.summary}</span>
              </p>
              {!testOutcome.ok && testOutcome.errorEn && (
                <p className="font-mono text-xs text-danger break-words">{testOutcome.errorEn}</p>
              )}
              {testOutcome.attempts && testOutcome.attempts.length > 0 && (
                <ol className="divide-y divide-border border border-border rounded-[var(--radius-md)] bg-bg">
                  {testOutcome.attempts.map((att, idx) => (
                    <li key={`test-att-${idx}`} className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-3 py-2 text-muted">
                      <span className="font-semibold text-ink uppercase text-[10px]">{att.role}</span>
                      <span className="font-semibold text-ink">{channelLabel(att.channel)}</span>
                      <span className={`font-semibold ${att.ok ? 'text-success-ink' : 'text-danger'}`}>{att.ok ? 'OK' : 'FAIL'}</span>
                      {att.httpStatus ? <span className="font-mono">HTTP {att.httpStatus}</span> : null}
                      <span className="font-mono tabular-nums">{att.durationMs}ms</span>
                      {att.errorEn && <span className="text-danger break-words">· {att.errorEn}</span>}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
