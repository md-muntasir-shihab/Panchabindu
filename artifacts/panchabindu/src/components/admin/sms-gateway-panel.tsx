'use client';
import * as React from 'react';
import { ArrowLeftRight, ChevronDown, Send, Server, Smartphone } from 'lucide-react';
import { adminFetch } from '@/lib/admin/admin-fetch';

type SmsChannelId = 'android_gateway' | 'http_provider';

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
  configuredAt: string | null;
  httpProviderConfigured?: boolean;
  httpApiKeyConfigured?: boolean;
  anyChannelReady?: boolean;
  routing?: SmsRoutingSettings;
  stopped: boolean;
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
  { key: 'ORDER_SHIPPED', bn: 'কুরিয়ারে হস্তান্তর (শিপিং)', en: 'Order shipped' },
  { key: 'OUT_FOR_DELIVERY', bn: 'ডেলিভারির পথে', en: 'Out for delivery' },
  { key: 'ORDER_DELIVERED', bn: 'ডেলিভারি সম্পন্ন', en: 'Order delivered' },
  { key: 'RETURN_INITIATED', bn: 'রিটার্ন শুরু / ফেরত', en: 'Return initiated' },
  { key: 'ORDER_CANCELLED', bn: 'অর্ডার বাতিল', en: 'Order cancelled' },
  { key: 'ABANDONED_CART', bn: 'কার্ট অ্যাবানডনমেন্ট', en: 'Cart abandonment' },
];

/** Super-admin UI only; all credentials, routing, and queue validation are enforced on the server. */
export function SmsGatewayPanel({ locale, mode = 'operations' }: { locale: 'bn' | 'en'; mode?: 'operations' | 'credentials' }) {
  const bn = locale === 'bn';
  const t = React.useCallback((b: string, e: string) => (bn ? b : e), [bn]);
  const channelLabel = React.useCallback(
    (ch: SmsChannelId | null | undefined) =>
      ch === 'http_provider'
        ? t('SMS প্রোভাইডার (API)', 'SMS Provider (API)')
        : ch === 'android_gateway'
        ? t('ফোন SMS গেটওয়ে', 'Phone SMS Gateway')
        : '—',
    [t]
  );

  const [data, setData] = React.useState<GatewayData | null>(null);
  const [username, setUsername] = React.useState('');
  const [password, setPassword] = React.useState('');

  // Routing & Third-Party HTTP SMS Provider state
  const [androidEnabled, setAndroidEnabled] = React.useState(true);
  const [httpEnabled, setHttpEnabled] = React.useState(false);
  const [primaryChannel, setPrimaryChannel] = React.useState<SmsChannelId>('android_gateway');
  const [fallbackEnabled, setFallbackEnabled] = React.useState(true);
  const [smsEvents, setSmsEvents] = React.useState<Record<string, boolean>>({});
  const [httpCfg, setHttpCfg] = React.useState<HttpSmsProviderConfig>(DEFAULT_HTTP_CFG);
  const [httpApiKeyInput, setHttpApiKeyInput] = React.useState('');

  // Direct / Failover Test SMS state
  const [testPhone, setTestPhone] = React.useState('');
  const [testText, setTestText] = React.useState('');
  const [testingChannel, setTestingChannel] = React.useState<null | 'auto' | SmsChannelId>(null);

  // Manual queue state
  const [phone, setPhone] = React.useState('');
  const [text, setText] = React.useState('');
  const [evidence, setEvidence] = React.useState('');
  const [consent, setConsent] = React.useState(false);

  // History filter state
  const [logFilter, setLogFilter] = React.useState<'all' | 'sent' | 'failed' | 'fallback' | 'android_gateway' | 'http_provider'>('all');
  const [expandedLogId, setExpandedLogId] = React.useState<string | null>(null);

  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState('');
  const requestKey = React.useRef<string | null>(null);

  const syncFromPayload = React.useCallback((payload: GatewayData) => {
    setData(payload);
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
    const response = await adminFetch('/api/admin/sms-gateway', { cache: 'no-store' });
    if (!response.ok) throw new Error('load_failed');
    syncFromPayload((await response.json()) as GatewayData);
  }, [syncFromPayload]);

  React.useEffect(() => {
    void load().catch(() => setNotice(bn ? 'SMS Gateway অবস্থা পাওয়া যায়নি।' : 'Could not load SMS gateway status.'));
  }, [load, bn]);

  async function action(body: Record<string, unknown>, successMsg?: string): Promise<boolean> {
    setBusy(true);
    setNotice('');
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
        const detail = result.errorBn || result.errorEn || result.code || String(response.status);
        setNotice(t(`অনুরোধ সফল হয়নি (${detail})।`, `Request failed (${detail}).`));
        return false;
      }
      syncFromPayload(result);
      if (successMsg) setNotice(successMsg);
      return true;
    } catch {
      setNotice(t('নেটওয়ার্ক ত্রুটি। একই অনুরোধ আবার চেষ্টা করলে আগের ID ব্যবহার হবে।', 'Network error. Retrying uses the same request ID.'));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveRouting(extra?: { revokeHttpApiKey?: boolean }) {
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
        ? t('SMS প্রোভাইডার API কী প্রত্যাহার করা হয়েছে।', 'Third-Party SMS Provider API key revoked.')
        : t('SMS চ্যানেল রাউটিং, প্রোভাইডার কনফিগ ও ইভেন্ট সুইচ সংরক্ষিত হয়েছে।', 'SMS channel routing, provider config & event toggles saved.')
    );
    if (ok) setHttpApiKeyInput('');
  }

  async function runTestSms(channel: 'auto' | SmsChannelId) {
    if (!/^\+8801[3-9]\d{8}$/.test(testPhone.trim())) {
      setNotice(t('সঠিক বাংলাদেশি নম্বর দিন (+8801XXXXXXXXX)।', 'Enter a valid Bangladesh phone number (+8801XXXXXXXXX).'));
      return;
    }
    setTestingChannel(channel);
    setNotice('');
    try {
      const response = await adminFetch('/api/admin/sms-gateway', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test_sms',
          phone: testPhone.trim(),
          ...(testText.trim() ? { text: testText.trim() } : {}),
          channel,
        }),
      });
      const result = (await response.json()) as GatewayData & {
        success?: boolean;
        code?: string;
        testResult?: {
          ok: boolean;
          primaryChannel: SmsChannelId;
          channelUsed: SmsChannelId | null;
          fallbackUsed: boolean;
          primaryFailedReason: string | null;
          status: string;
          errorEn: string | null;
        };
      };
      if (result.messages) syncFromPayload(result);
      if (result.success && result.testResult) {
        const used = channelLabel(result.testResult.channelUsed);
        const fb = result.testResult.fallbackUsed
          ? t(
              ` (প্রাইমারি ব্যর্থ হওয়ায় স্বয়ংক্রিয়ভাবে ${used} ফলব্যাকে পাঠানো হয়েছে — কারণ: ${result.testResult.primaryFailedReason ?? 'error'})`,
              ` (Auto-switched to ${used} fallback after primary failed: ${result.testResult.primaryFailedReason ?? 'error'})`
            )
          : ` (${used})`;
        setNotice(`${t('টেস্ট SMS পাঠানো হয়েছে', 'Test SMS sent')}${fb}.`);
      } else {
        setNotice(
          t(
            `টেস্ট SMS ব্যর্থ: ${result.testResult?.errorEn || result.code || response.status}`,
            `Test SMS failed: ${result.testResult?.errorEn || result.code || response.status}`
          )
        );
      }
    } catch {
      setNotice(t('টেস্ট SMS পাঠাতে নেটওয়ার্ক ত্রুটি হয়েছে।', 'Network error while sending test SMS.'));
    } finally {
      setTestingChannel(null);
    }
  }

  async function sendQueued(id: string) {
    if (!window.confirm(t('সক্রিয় SMS চ্যানেল দিয়ে এই queued SMS পাঠানোর অনুরোধ করবেন?', 'Dispatch this queued SMS via the active SMS channel?'))) return;
    setBusy(true);
    setNotice('');
    try {
      const response = await adminFetch('/api/admin/sms-gateway/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const result = (await response.json()) as { success?: boolean; code?: string; message?: Message };
      if (!response.ok || !result.success) {
        setNotice(t(`ফল নিশ্চিত নয় বা পাঠানো যায়নি (${result.code || response.status}); পুনরায় পাঠানোর আগে অবস্থা যাচাই করুন।`, `Unable to confirm send (${result.code || response.status}); check status before retrying.`));
      } else {
        const fbNote = result.message?.fallbackUsed ? t(' (ফলব্যাক ব্যবহৃত)', ' (fallback used)') : '';
        setNotice(t(`SMS অবস্থা: ${result.message?.status}${fbNote}। গ্রহণ করা মানে পৌঁছানো নয়।`, `SMS status: ${result.message?.status}${fbNote}. Acceptance is not delivery.`));
      }
      await load();
    } catch {
      setNotice(t('ফল নিশ্চিত নয়। আবার পাঠানোর আগে যাচাই করুন।', 'Outcome unknown. Check status before retrying.'));
    } finally {
      setBusy(false);
    }
  }

  async function refreshStatus(id: string) {
    setBusy(true);
    setNotice('');
    try {
      const response = await adminFetch('/api/admin/sms-gateway/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const result = (await response.json()) as { success?: boolean; code?: string; message?: Message };
      setNotice(
        response.ok && result.success
          ? t(`Gateway অবস্থা: ${result.message?.status}`, `Gateway status: ${result.message?.status}`)
          : t(`অবস্থা নিশ্চিত নয় (${result.code || response.status})।`, `Status could not be confirmed (${result.code || response.status}).`)
      );
      await load();
    } catch {
      setNotice(t('অবস্থা জানা যায়নি।', 'Could not determine status.'));
    } finally {
      setBusy(false);
    }
  }

  const field = 'w-full min-h-[42px] rounded border border-border bg-surface px-3 py-2 text-ink text-xs';
  const btn = 'min-h-[40px] rounded border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-bg disabled:opacity-50 cursor-pointer';
  const anyReady = data?.anyChannelReady === true || data?.configured === true;
  const deliveryLogs = data?.deliveryLogs ?? [];
  const filteredLogs = deliveryLogs.filter((entry) => {
    if (logFilter === 'sent') return entry.status === 'sent' || entry.status === 'accepted';
    if (logFilter === 'failed') return entry.status === 'failed' || entry.status === 'unknown';
    if (logFilter === 'fallback') return entry.fallbackUsed === true;
    if (logFilter === 'android_gateway') return entry.channelUsed === 'android_gateway';
    if (logFilter === 'http_provider') return entry.channelUsed === 'http_provider';
    return true;
  });

  return (
    <section className="rounded border border-border bg-bg p-4 space-y-4" aria-label="SMS Channels & Fallback">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h2 className="font-bold text-ink flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-muted" aria-hidden="true" />
            <span>
              {mode === 'credentials'
                ? t('SMS চ্যানেল ক্রেডেনশিয়াল (ফোন গেটওয়ে ও থার্ড-পার্টি API)', 'SMS Channel Credentials (Phone Gateway & Third-Party API)')
                : t('SMS চ্যানেল ও ফলব্যাক কন্ট্রোল (ফোন গেটওয়ে ↔ থার্ড-পার্টি প্রোভাইডার)', 'SMS Channels & Fallback Control (Phone Gateway ↔ Third-Party Provider)')}
            </span>
          </h2>
          <p className="text-xs text-muted">
            {t(
              'ফোনভিত্তিক Android SIM গেটওয়ে এবং থার্ড-পার্টি HTTP SMS প্রোভাইডারের মধ্যে প্রাইমারি/ফলব্যাক রাউটিং নিয়ন্ত্রণ করুন। এক সময়ে শুধু ১টি সক্রিয় চ্যানেল কাজ করবে; প্রাইমারি ব্যর্থ হলেই অটো-ফলব্যাক চলবে।',
              'Control Primary/Fallback routing between the phone-based Android SIM Gateway and Third-Party HTTP SMS Provider. Strictly one channel runs at a time; fallback fires only on primary failure.'
            )}
          </p>
        </div>
        <a
          className="text-xs underline text-muted hover:text-ink shrink-0"
          href="https://github.com/capcom6/android-sms-gateway"
          target="_blank"
          rel="noopener noreferrer"
        >
          {t('অফিসিয়াল Android অ্যাপ', 'Official Android app')} ↗
        </a>
      </div>

      {notice && (
        <p role="status" className="text-xs font-medium text-ink rounded border border-border bg-surface px-3 py-2">
          {notice}
        </p>
      )}

      <div className="flex flex-wrap gap-3 text-xs rounded border border-border bg-surface px-3 py-2">
        <span>
          {t('ফোন গেটওয়ে:', 'Phone Gateway:')}{' '}
          <strong>{data?.configured ? t('সংরক্ষিত', 'Configured') : t('নেই', 'Not set')}</strong>
        </span>
        <span>·</span>
        <span>
          {t('থার্ড-পার্টি API:', 'Third-Party API:')}{' '}
          <strong>{data?.httpProviderConfigured ? t('কনফিগার্ড', 'Configured') : t('নেই', 'Not set')}</strong>
          {data?.httpApiKeyConfigured ? ` (${t('কী আছে', 'Key set')})` : ''}
        </span>
        <span>·</span>
        <span>
          {t('প্রাইমারি:', 'Primary:')}{' '}
          <strong>{channelLabel(primaryChannel)}</strong>
        </span>
        <span>·</span>
        <span>
          {data?.stopped ? t('কিল সুইচ চালু', 'Kill switch active') : t('কিল সুইচ বন্ধ', 'Kill switch off')}
        </span>
      </div>

      {mode === 'credentials' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form
            className="space-y-2.5 rounded border border-border bg-surface p-3.5"
            onSubmit={(event) => {
              event.preventDefault();
              void action(
                { action: 'save_credentials', username, password },
                t('Android SMS Gateway Credentials সংরক্ষিত।', 'Android SMS Gateway credentials saved.')
              ).then((ok) => {
                if (ok) {
                  setUsername('');
                  setPassword('');
                }
              });
            }}
          >
            <h3 className="text-xs font-bold text-ink flex items-center gap-1.5">
              <Smartphone className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
              {t('১. ফোন SMS গেটওয়ে (Android SIM Cloud)', '1. Phone SMS Gateway (Android SIM Cloud)')}
            </h3>
            <label className="block text-xs">
              {t('Cloud username', 'Cloud username')}
              <input className={field} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" required maxLength={128} />
            </label>
            <label className="block text-xs">
              {t('Cloud password', 'Cloud password')}
              <input type="password" className={field} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required maxLength={512} />
            </label>
            <div className="flex gap-2 flex-wrap">
              <button disabled={busy} className={btn} type="submit">{t('সংরক্ষণ', 'Save')}</button>
              <button
                disabled={busy || !data?.configured}
                className={btn}
                type="button"
                onClick={() => void action({ action: 'revoke_credentials' }, t('সংযোগ প্রত্যাহার হয়েছে।', 'Credentials revoked.'))}
              >
                {t('সংযোগ প্রত্যাহার', 'Revoke')}
              </button>
            </div>
          </form>

          <form
            className="space-y-2.5 rounded border border-border bg-surface p-3.5"
            onSubmit={(e) => {
              e.preventDefault();
              void saveRouting();
            }}
          >
            <h3 className="text-xs font-bold text-ink flex items-center gap-1.5">
              <Server className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
              {t('২. থার্ড-পার্টি SMS প্রোভাইডার API (HTTPS)', '2. Third-Party SMS Provider API (HTTPS)')}
            </h3>
            <label className="block text-xs">
              {t('প্রোভাইডার নাম', 'Provider name')}
              <input
                className={field}
                value={httpCfg.providerName}
                onChange={(e) => setHttpCfg((p) => ({ ...p, providerName: e.target.value }))}
                placeholder="BulkSMSBD / SSL Wireless / Alpha SMS"
                maxLength={80}
              />
            </label>
            <label className="block text-xs">
              {t('API Endpoint URL (HTTPS)', 'API Endpoint URL (HTTPS)')}
              <input
                className={field}
                type="url"
                value={httpCfg.endpointUrl}
                onChange={(e) => setHttpCfg((p) => ({ ...p, endpointUrl: e.target.value }))}
                placeholder="https://api.smsprovider.com/v1/send"
              />
            </label>
            <label className="block text-xs">
              {t('API Key / Token (এনক্রিপ্টেড ভল্টে সংরক্ষিত হবে)', 'API Key / Token (stored encrypted)')}
              <input
                type="password"
                className={field}
                value={httpApiKeyInput}
                onChange={(e) => setHttpApiKeyInput(e.target.value)}
                placeholder={data?.httpApiKeyConfigured ? '•••••••• (saved — enter new to replace)' : 'Paste provider API key'}
              />
            </label>
            <div className="flex gap-2 flex-wrap">
              <button disabled={busy} className={btn} type="submit">{t('সংরক্ষণ', 'Save Provider')}</button>
              {data?.httpApiKeyConfigured && (
                <button disabled={busy} className={btn} type="button" onClick={() => void saveRouting({ revokeHttpApiKey: true })}>
                  {t('API কী প্রত্যাহার', 'Revoke Key')}
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {mode === 'operations' && (
        <>
          {/* 1. Primary -> Fallback Routing, HTTP Provider Config & Per-Event Toggles */}
          <form
            className="border-t border-border pt-3 space-y-3.5 text-xs"
            onSubmit={(e) => {
              e.preventDefault();
              void saveRouting();
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-ink flex items-center gap-1.5">
                <ArrowLeftRight className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
                <span>{t('SMS প্রাইমারি ও ফলব্যাক রাউটিং', 'SMS Primary & Fallback Routing')}</span>
              </h3>
              <span className="text-[11px] text-muted">
                {t(
                  `প্রাইমারি: ${channelLabel(primaryChannel)} → ফলব্যাক: ${fallbackEnabled ? channelLabel(primaryChannel === 'android_gateway' ? 'http_provider' : 'android_gateway') : 'বন্ধ'}`,
                  `Primary: ${channelLabel(primaryChannel)} → Fallback: ${fallbackEnabled ? channelLabel(primaryChannel === 'android_gateway' ? 'http_provider' : 'android_gateway') : 'Off'}`
                )}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="flex items-center justify-between gap-2 min-h-[42px] px-3 py-2 rounded border border-border bg-surface cursor-pointer">
                <span className="flex items-center gap-2 font-semibold text-ink">
                  <input type="checkbox" className="w-4 h-4" checked={androidEnabled} onChange={(e) => setAndroidEnabled(e.target.checked)} />
                  <span>{t('ফোন SMS গেটওয়ে (Android SIM)', 'Phone SMS Gateway (Android SIM)')}</span>
                </span>
                <span className="text-[11px] text-muted">
                  {data?.configured ? t('প্রস্তুত', 'Ready') : t('ক্রেডেনশিয়াল নেই', 'Not set')}
                </span>
              </label>

              <label className="flex items-center justify-between gap-2 min-h-[42px] px-3 py-2 rounded border border-border bg-surface cursor-pointer">
                <span className="flex items-center gap-2 font-semibold text-ink">
                  <input type="checkbox" className="w-4 h-4" checked={httpEnabled} onChange={(e) => setHttpEnabled(e.target.checked)} />
                  <span>{t('থার্ড-পার্টি SMS প্রোভাইডার (API)', 'Third-Party SMS Provider (API)')}</span>
                </span>
                <span className="text-[11px] text-muted">
                  {data?.httpProviderConfigured ? t('কনফিগার্ড', 'Ready') : t('URL নেই', 'No URL')}
                </span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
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
              <label className="flex items-center gap-2 min-h-[42px] px-3 rounded border border-border bg-surface cursor-pointer">
                <input type="checkbox" className="w-4 h-4" checked={fallbackEnabled} onChange={(e) => setFallbackEnabled(e.target.checked)} />
                <span className="font-medium text-ink">
                  {t('প্রাইমারি ব্যর্থ হলে স্বয়ংক্রিয় ফলব্যাক চালু রাখুন', 'Enable automatic fallback on primary failure')}
                </span>
              </label>
            </div>

            {/* Third-Party HTTP SMS Provider Configuration */}
            <details className="rounded border border-border bg-surface p-3" open={httpEnabled || !data?.httpProviderConfigured}>
              <summary className="cursor-pointer font-semibold text-ink">
                {t('থার্ড-পার্টি SMS প্রোভাইডার API কনফিগারেশন', 'Third-Party SMS Provider API Configuration')}
                {data?.httpProviderConfigured ? ` · ${httpCfg.providerName}` : ''}
              </summary>
              <div className="mt-3 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="block">
                    {t('প্রোভাইডার নাম', 'Provider Name')}
                    <input className={field} value={httpCfg.providerName} onChange={(e) => setHttpCfg((p) => ({ ...p, providerName: e.target.value }))} maxLength={80} />
                  </label>
                  <label className="block">
                    {t('Sender ID / Masking (ঐচ্ছিক)', 'Sender ID / Masking (optional)')}
                    <input className={field} value={httpCfg.senderId} onChange={(e) => setHttpCfg((p) => ({ ...p, senderId: e.target.value }))} placeholder="PANCHABINDU" maxLength={40} />
                  </label>
                </div>
                <label className="block">
                  {t('API Endpoint URL (শুধু HTTPS)', 'API Endpoint URL (HTTPS only)')}
                  <input className={field} type="url" value={httpCfg.endpointUrl} onChange={(e) => setHttpCfg((p) => ({ ...p, endpointUrl: e.target.value }))} placeholder="https://bulksmsbd.net/api/smsapi" />
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <label className="block">
                    {t('HTTP মেথড', 'HTTP Method')}
                    <select className={field} value={httpCfg.httpMethod} onChange={(e) => setHttpCfg((p) => ({ ...p, httpMethod: e.target.value as HttpSmsProviderConfig['httpMethod'] }))}>
                      <option value="POST_JSON">POST (JSON)</option>
                      <option value="POST_FORM">POST (Form URL-encoded)</option>
                      <option value="GET_QUERY">GET (Query Params)</option>
                    </select>
                  </label>
                  <label className="block">
                    {t('Auth পদ্ধতি', 'Auth Mode')}
                    <select className={field} value={httpCfg.authMode} onChange={(e) => setHttpCfg((p) => ({ ...p, authMode: e.target.value as HttpSmsProviderConfig['authMode'] }))}>
                      <option value="bearer">Authorization: Bearer</option>
                      <option value="header_x_api_key">Header: x-api-key</option>
                      <option value="body_param">Body Parameter</option>
                      <option value="query_param">Query Parameter</option>
                    </select>
                  </label>
                  <label className="block">
                    {t('API Key (এনক্রিপ্টেড)', 'API Key (Encrypted)')}
                    <input
                      type="password"
                      className={field}
                      value={httpApiKeyInput}
                      onChange={(e) => setHttpApiKeyInput(e.target.value)}
                      placeholder={data?.httpApiKeyConfigured ? '•••••••• (saved)' : 'Paste API key'}
                    />
                  </label>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <label className="block">
                    To param
                    <input className={field} value={httpCfg.toParam} onChange={(e) => setHttpCfg((p) => ({ ...p, toParam: e.target.value }))} maxLength={40} />
                  </label>
                  <label className="block">
                    Message param
                    <input className={field} value={httpCfg.messageParam} onChange={(e) => setHttpCfg((p) => ({ ...p, messageParam: e.target.value }))} maxLength={40} />
                  </label>
                  <label className="block">
                    Sender param
                    <input className={field} value={httpCfg.senderParam} onChange={(e) => setHttpCfg((p) => ({ ...p, senderParam: e.target.value }))} maxLength={40} />
                  </label>
                  <label className="block">
                    API key param
                    <input className={field} value={httpCfg.apiKeyParam} onChange={(e) => setHttpCfg((p) => ({ ...p, apiKeyParam: e.target.value }))} maxLength={40} />
                  </label>
                </div>
                {data?.httpApiKeyConfigured && (
                  <button type="button" disabled={busy} className={btn} onClick={() => void saveRouting({ revokeHttpApiKey: true })}>
                    {t('সংরক্ষিত API কী মুছুন', 'Revoke Saved API Key')}
                  </button>
                )}
              </div>
            </details>

            {/* Per-event SMS notification switches */}
            <fieldset className="space-y-1.5">
              <legend className="font-semibold text-ink">
                {t('কোন কোন ইভেন্টে SMS যাবে (অর্ডার ও কার্ট)', 'SMS Trigger Events (Orders & Cart)')}
              </legend>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-1.5">
                {SMS_EVENT_OPTIONS.map((ev) => (
                  <label key={ev.key} className="flex items-center gap-2 min-h-[38px] px-2.5 rounded border border-border bg-surface cursor-pointer">
                    <input
                      type="checkbox"
                      className="w-4 h-4"
                      checked={smsEvents[ev.key] !== false}
                      onChange={(e) => setSmsEvents((prev) => ({ ...prev, [ev.key]: e.target.checked }))}
                    />
                    <span className="text-ink">{bn ? ev.bn : ev.en}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <button type="submit" disabled={busy} className={btn}>
              {t('SMS রাউটিং ও প্রোভাইডার সেভ করুন', 'Save SMS Routing & Provider')}
            </button>
          </form>

          {/* 2. Separate Test SMS Section */}
          <div className="border-t border-border pt-3 space-y-2.5 text-xs">
            <h3 className="font-bold text-ink flex items-center gap-1.5">
              <Send className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
              <span>{t('আলাদাভাবে SMS চ্যানেল ও ফলব্যাক টেস্ট করুন', 'Test SMS Channels & Fallback Individually')}</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="block">
                {t('টেস্ট নম্বর (+8801XXXXXXXXX)', 'Test recipient (+8801XXXXXXXXX)')}
                <input className={field} value={testPhone} onChange={(e) => setTestPhone(e.target.value)} placeholder="+8801XXXXXXXXX" />
              </label>
              <label className="block">
                {t('টেস্ট মেসেজ (ঐচ্ছিক)', 'Test message (optional)')}
                <input className={field} value={testText} onChange={(e) => setTestText(e.target.value)} placeholder={t('ফাঁকা রাখলে ডিফল্ট টেস্ট বার্তা যাবে', 'Leave empty for default test text')} maxLength={400} />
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
          </div>

          {/* 3. Background Worker & Order-Status Automation Switches */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-border pt-3">
            <div className="rounded border border-border bg-surface p-3 space-y-2">
              <p className="text-xs font-semibold text-ink">
                {t('ব্যাকগ্রাউন্ড worker', 'Background worker')}: {data?.backgroundEnabled ? t('চালু', 'Enabled') : t('বন্ধ', 'Disabled')}
              </p>
              <p className="text-[11px] text-muted">
                {t('সক্রিয় করলে নির্ধারিত scheduler চলার সময় queued মেসেজ সক্রিয় প্রাইমারি/ফলব্যাক চ্যানেলে পাঠানোর চেষ্টা হবে।', 'When enabled, the scheduler dispatches queued SMS through Primary → Fallback routing.')}
              </p>
              <button
                type="button"
                className={btn}
                disabled={busy || (!data?.backgroundEnabled && (!anyReady || data?.stopped))}
                onClick={() => {
                  const enabled = !data?.backgroundEnabled;
                  if (enabled && !window.confirm(t('সম্মতি-নথিভুক্ত queued SMS ব্যাকগ্রাউন্ডে পাঠানো চালু করবেন?', 'Enable background sending of consent-attested queued SMS?'))) return;
                  void action({ action: 'set_background', enabled });
                }}
              >
                {data?.backgroundEnabled ? t('বন্ধ করুন', 'Disable') : t('চালু করুন', 'Enable')}
              </button>
            </div>

            <div className="rounded border border-border bg-surface p-3 space-y-2">
              <p className="text-xs font-semibold text-ink">
                {t('অর্ডার ও কার্ট স্বয়ংক্রিয় SMS', 'Automated Order & Cart SMS')}: {data?.automaticEnabled ? t('চালু', 'Enabled') : t('বন্ধ', 'Disabled')}
              </p>
              <p className="text-[11px] text-muted">
                {t('চালু করলে উপরের টিক দেওয়া ইভেন্টগুলোতে স্বয়ংক্রিয়ভাবে প্রাইমারি/ফলব্যাক চ্যানেলে SMS যাবে।', 'When enabled, checked events above automatically dispatch SMS via Primary → Fallback.')}
              </p>
              <button
                type="button"
                className={btn}
                disabled={busy || (!data?.automaticEnabled && (!anyReady || data?.stopped))}
                onClick={() => {
                  const enabled = !data?.automaticEnabled;
                  if (enabled && !window.confirm(t('স্বয়ংক্রিয় অর্ডার ও কার্ট SMS চালু করবেন?', 'Enable automated order & cart SMS?'))) return;
                  void action({ action: 'set_status_auto', enabled });
                }}
              >
                {data?.automaticEnabled ? t('বন্ধ করুন', 'Disable') : t('চালু করুন', 'Enable')}
              </button>
            </div>
          </div>

          {/* 4. Manual SMS Queue */}
          <form
            className="space-y-2 border-t border-border pt-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (!requestKey.current) requestKey.current = crypto.randomUUID();
              void action(
                { action: 'queue', idempotencyKey: requestKey.current, phone, text, consentConfirmed: consent, consentEvidence: evidence },
                t('Queue-তে সংরক্ষিত; পাঠানো হয়নি।', 'Queued; not sent.')
              ).then((ok) => {
                if (ok) {
                  requestKey.current = null;
                  setText('');
                  setEvidence('');
                  setConsent(false);
                }
              });
            }}
          >
            <h3 className="font-semibold text-xs text-ink">{t('ম্যানুয়াল SMS queue', 'Manual SMS queue')}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="block text-xs">
                {t('প্রাপকের নম্বর (+880...)', 'Recipient (+880...)')}
                <input className={field} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+8801XXXXXXXXX" required pattern={'\\+8801[3-9][0-9]{8}'} />
              </label>
              <label className="block text-xs">
                {t('সম্মতির প্রমাণ / উৎস', 'Consent evidence / source')}
                <input className={field} value={evidence} onChange={(e) => setEvidence(e.target.value)} minLength={5} maxLength={300} required />
              </label>
            </div>
            <label className="block text-xs">
              {t('মেসেজ', 'Message')}
              <textarea className={field} value={text} onChange={(e) => setText(e.target.value)} maxLength={1200} required />
            </label>
            <label className="flex gap-2 text-xs">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} required />
              {t('প্রাপকের সম্মতি আছে বলে নিশ্চিত করছি।', 'I confirm recipient consent.')}
            </label>
            <button type="submit" disabled={busy || !consent || data?.stopped} className={btn}>
              {t('Queue-তে রাখুন', 'Queue message')}
            </button>
          </form>

          {/* 5. Queue History */}
          <div className="border-t border-border pt-3 space-y-2">
            <h3 className="font-semibold text-xs text-ink">{t('Queue ইতিহাস', 'Queue history')}</h3>
            {!data?.messages.length && <p className="text-xs text-muted">{t('কোনো রেকর্ড নেই।', 'No records.')}</p>}
            <ul className="space-y-1.5">
              {data?.messages.map((m) => (
                <li key={m.id} className="flex flex-wrap gap-2 items-center text-xs rounded border border-border bg-surface px-2.5 py-2">
                  <span className="font-mono break-all">{m.id.slice(0, 12)}</span>
                  <strong className="uppercase">{m.status}</strong>
                  {m.channelUsed && <span className="rounded border border-border px-1.5 py-0.5 text-[11px]">{channelLabel(m.channelUsed)}</span>}
                  {m.fallbackUsed && <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[11px] font-semibold">{t('ফলব্যাক', 'Fallback')}</span>}
                  <span className="text-muted text-[11px]">{new Date(m.createdAt).toLocaleString(bn ? 'bn-BD' : 'en-GB')}</span>
                  {['accepted', 'sent', 'unknown', 'dispatching'].includes(m.status) && m.channelUsed !== 'http_provider' && (
                    <button type="button" disabled={busy || !data?.configured} className={btn} onClick={() => void refreshStatus(m.id)}>
                      {t('অবস্থা যাচাই', 'Check status')}
                    </button>
                  )}
                  {m.status === 'queued' && (
                    <>
                      <button type="button" disabled={busy || !anyReady || data?.stopped} className={btn} onClick={() => void sendQueued(m.id)}>
                        {t('পাঠান', 'Send')}
                      </button>
                      <button type="button" disabled={busy} className={btn} onClick={() => void action({ action: 'cancel', id: m.id })}>
                        {t('বাতিল', 'Cancel')}
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>

          {/* 6. Detailed SMS Delivery & Fallback History */}
          <div className="border-t border-border pt-3 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-ink">
                {t('সম্পূর্ণ SMS ডেলিভারি ও ফলব্যাক ইতিহাস', 'SMS Delivery & Fallback History')}
                <span className="ml-1.5 font-mono text-[11px] text-muted">({deliveryLogs.length})</span>
              </h3>
              <div className="flex flex-wrap gap-1">
                {([
                  ['all', t('সব', 'All')],
                  ['sent', t('সফল', 'Sent')],
                  ['failed', t('ব্যর্থ', 'Failed')],
                  ['fallback', t('ফলব্যাক', 'Fallback')],
                  ['android_gateway', t('ফোন গেটওয়ে', 'Phone Gateway')],
                  ['http_provider', t('SMS প্রোভাইডার', 'SMS Provider')],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setLogFilter(key)}
                    className={`px-2 py-1 rounded text-[11px] border cursor-pointer ${logFilter === key ? 'bg-ink text-bg border-ink font-semibold' : 'bg-surface text-muted border-border hover:text-ink'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {filteredLogs.length === 0 ? (
              <p className="text-[11px] text-muted">{t('এই ফিল্টারে কোনো SMS ডেলিভারি লগ নেই।', 'No SMS delivery logs match this filter.')}</p>
            ) : (
              <ul className="divide-y divide-border border border-border rounded bg-surface max-h-[380px] overflow-y-auto">
                {filteredLogs.map((entry) => {
                  const expanded = expandedLogId === entry.id;
                  const ok = entry.status === 'sent' || entry.status === 'accepted';
                  return (
                    <li key={entry.id} className="p-2.5 space-y-1.5">
                      <button
                        type="button"
                        aria-expanded={expanded}
                        onClick={() => setExpandedLogId(expanded ? null : entry.id)}
                        className="w-full text-left flex flex-wrap items-start justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            <ChevronDown className={`w-3.5 h-3.5 text-muted shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
                            <span className="font-mono font-semibold text-ink">{entry.orderNo}</span>
                            <span className="text-muted">· {entry.eventKey}</span>
                            <span className="text-muted font-mono">· {entry.recipientMasked}</span>
                          </div>
                          <p className="text-[11px] text-muted pl-5 tabular-nums">
                            {new Date(entry.createdAt).toLocaleString(bn ? 'bn-BD' : 'en-GB')}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <span className="rounded border border-border bg-bg px-2 py-0.5 text-[11px] font-semibold text-ink">
                            {channelLabel(entry.channelUsed)}
                          </span>
                          {entry.fallbackUsed && (
                            <span className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-ink">
                              {t('ফলব্যাক', 'Fallback')}
                            </span>
                          )}
                          <span className={`rounded px-2 py-0.5 text-[11px] font-semibold ${ok ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'}`}>
                            {entry.status}
                          </span>
                        </div>
                      </button>

                      {entry.fallbackUsed && entry.primaryFailedReason && (
                        <p className="ml-5 px-2 py-1 rounded bg-amber-500/10 border border-amber-500/30 text-[11px] text-ink">
                          <strong>{t('ফলব্যাক কারণ:', 'Fallback reason:')}</strong> {entry.primaryFailedReason}
                        </p>
                      )}
                      {!ok && entry.errorEn && (
                        <p className="ml-5 text-[11px] text-danger break-words">{entry.errorEn}</p>
                      )}

                      {expanded && (
                        <div className="ml-5 mt-1 pt-2 border-t border-border space-y-1.5 text-[11px]">
                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted">
                            <span>{t('প্রাইমারি:', 'Primary:')} <strong className="text-ink">{channelLabel(entry.primaryChannel)}</strong></span>
                            <span>{t('ব্যবহৃত:', 'Used:')} <strong className="text-ink">{channelLabel(entry.channelUsed)}</strong></span>
                            {entry.providerMessageId && <span className="font-mono">ID: {entry.providerMessageId}</span>}
                          </div>
                          {entry.attempts.length > 0 && (
                            <ol className="space-y-1">
                              {entry.attempts.map((att, idx) => (
                                <li key={`${entry.id}-att-${idx}`} className="flex flex-wrap items-center gap-x-2 text-muted bg-bg px-2 py-1 rounded border border-border">
                                  <span className="font-semibold text-ink uppercase text-[10px]">{att.role}</span>
                                  <span className="font-semibold text-ink">{channelLabel(att.channel)}</span>
                                  <span className={att.ok ? 'text-emerald-600' : 'text-rose-600'}>{att.ok ? 'OK' : 'FAIL'}</span>
                                  {att.httpStatus ? <span className="font-mono">HTTP {att.httpStatus}</span> : null}
                                  <span className="font-mono tabular-nums">{att.durationMs}ms</span>
                                  {att.providerMessageId && <span className="font-mono">({att.providerMessageId})</span>}
                                  {att.errorEn && <span className="text-rose-600 break-words">· {att.errorEn}</span>}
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
            )}
          </div>
        </>
      )}
    </section>
  );
}

