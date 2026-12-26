'use client';

import * as React from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  HelpCircle,
  Loader2,
  MessageSquare,
  Send,
  Settings2,
  ShieldCheck,
  Smartphone,
  X,
  XCircle,
} from 'lucide-react';
import { adminFetch } from '@/lib/admin/admin-fetch';
import type { MessageEventKey } from '@/lib/admin/phase4c-service';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { messageAppLinks } from './message-app-links';

type GatewayProbeState = {
  loading: boolean;
  error: string | null;
  anyChannelReady: boolean;
  androidConfigured: boolean;
  httpConfigured: boolean;
  primaryChannel: 'android_gateway' | 'http_provider';
  fallbackEnabled: boolean;
  stopped: boolean;
};

type DispatchResultState = {
  tone: 'success' | 'warning' | 'danger';
  statusLabel: string;
  gatewayStatus?: string;
  channelUsed?: 'android_gateway' | 'http_provider' | null;
  fallbackUsed?: boolean;
  primaryFailedReason?: string | null;
  providerMessageId?: string | null;
  detail: string;
  outcomeUnknown?: boolean;
};

export interface OrderMessageChannelModalProps {
  orderNo: string;
  customerName: string;
  phoneLocal: string;
  phoneE164: string;
  eventKey: MessageEventKey;
  messageText: string;
  isSuperAdmin: boolean;
  locale: 'bn' | 'en';
  onClose: () => void;
  onHandoffLog: (channel: 'wa_me' | 'sms_app' | 'copy_clipboard') => void;
  onGatewayDispatched: () => Promise<void>;
  onOpenMessageHistory: () => void;
  onOpenGatewaySettings: () => void;
}

function estimateSmsSegments(text: string): { segments: number; encoding: 'GSM' | 'Unicode' } {
  if (!text) return { segments: 0, encoding: 'GSM' };
  const isUnicode = /[^\x20-\x7E\r\n]/.test(text);
  const singleLimit = isUnicode ? 70 : 160;
  const multiLimit = isUnicode ? 67 : 153;
  const segments = text.length <= singleLimit ? 1 : Math.ceil(text.length / multiLimit);
  return { segments, encoding: isUnicode ? 'Unicode' : 'GSM' };
}

function gatewayStatusText(status: string, bn: boolean): string {
  switch (status) {
    case 'delivered': return bn ? 'ডেলিভারি সম্পন্ন' : 'Delivered';
    case 'sent': return bn ? 'গেটওয়ে থেকে পাঠানো হয়েছে' : 'Sent by gateway';
    case 'accepted': return bn ? 'গেটওয়ে গ্রহণ করেছে' : 'Accepted by gateway';
    case 'queued': return bn ? 'অপেক্ষমাণ (Queued)' : 'Queued';
    case 'dispatching': return bn ? 'পাঠানো হচ্ছে' : 'Dispatching';
    case 'failed': return bn ? 'পাঠানো ব্যর্থ' : 'Failed';
    case 'cancelled': return bn ? 'বাতিল' : 'Cancelled';
    case 'unknown': return bn ? 'ফলাফল অনিশ্চিত' : 'Outcome unknown';
    default: return status;
  }
}

function buildDefaultOrderConsent(orderNo: string, bn: boolean): string {
  const clean = orderNo.trim();
  if (!clean) return '';
  return bn
    ? `অর্ডার #${clean} লেনদেন সংক্রান্ত আপডেট`
    : `Transactional update for order #${clean}`;
}

export function OrderMessageChannelModal({
  orderNo,
  customerName,
  phoneLocal,
  phoneE164,
  eventKey,
  messageText,
  isSuperAdmin,
  locale,
  onClose,
  onHandoffLog,
  onGatewayDispatched,
  onOpenMessageHistory,
  onOpenGatewaySettings,
}: OrderMessageChannelModalProps) {
  const bn = locale === 'bn';
  const t = React.useCallback((b: string, e: string) => (bn ? b : e), [bn]);

  const [isIos, setIsIos] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const initialConsent = buildDefaultOrderConsent(orderNo, bn);
  const [consentEvidence, setConsentEvidence] = React.useState(initialConsent);
  const autoConsentRef = React.useRef(initialConsent);
  const [sending, setSending] = React.useState(false);
  const [dispatchResult, setDispatchResult] = React.useState<DispatchResultState | null>(null);
  const requestKeyRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    const nextAuto = buildDefaultOrderConsent(orderNo, bn);
    setConsentEvidence((prev) => {
      if (!prev.trim() || prev === autoConsentRef.current) {
        autoConsentRef.current = nextAuto;
        return nextAuto;
      }
      autoConsentRef.current = nextAuto;
      return prev;
    });
  }, [orderNo, bn]);

  const [probe, setProbe] = React.useState<GatewayProbeState>({
    loading: isSuperAdmin,
    error: null,
    anyChannelReady: false,
    androidConfigured: false,
    httpConfigured: false,
    primaryChannel: 'android_gateway',
    fallbackEnabled: false,
    stopped: false,
  });

  React.useEffect(() => {
    setIsIos(
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    );
  }, []);

  const loadGatewayStatus = React.useCallback(async () => {
    if (!isSuperAdmin) return;
    setProbe((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const res = await adminFetch('/api/admin/sms-gateway', { cache: 'no-store' });
      const data = (await res.json()) as {
        success?: boolean;
        configured?: boolean;
        httpProviderConfigured?: boolean;
        anyChannelReady?: boolean;
        stopped?: boolean;
        routing?: {
          primaryChannel?: 'android_gateway' | 'http_provider';
          fallbackEnabled?: boolean;
        };
      };
      if (!res.ok || !data.success) {
        setProbe({
          loading: false,
          error: t('গেটওয়ে অবস্থা যাচাই করা যায়নি।', 'Could not check gateway status.'),
          anyChannelReady: false,
          androidConfigured: false,
          httpConfigured: false,
          primaryChannel: 'android_gateway',
          fallbackEnabled: false,
          stopped: false,
        });
        return;
      }
      const androidConfigured = data.configured === true;
      const httpConfigured = data.httpProviderConfigured === true;
      setProbe({
        loading: false,
        error: null,
        anyChannelReady: data.anyChannelReady === true || androidConfigured,
        androidConfigured,
        httpConfigured,
        primaryChannel: data.routing?.primaryChannel === 'http_provider' ? 'http_provider' : 'android_gateway',
        fallbackEnabled: data.routing?.fallbackEnabled === true,
        stopped: data.stopped === true,
      });
    } catch {
      setProbe({
        loading: false,
        error: t('গেটওয়ে সংযোগ যাচাইয়ে নেটওয়ার্ক ত্রুটি।', 'Network error while checking gateway status.'),
        anyChannelReady: false,
        androidConfigured: false,
        httpConfigured: false,
        primaryChannel: 'android_gateway',
        fallbackEnabled: false,
        stopped: false,
      });
    }
  }, [isSuperAdmin, t]);

  React.useEffect(() => {
    void loadGatewayStatus();
  }, [loadGatewayStatus]);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !sending) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, sending]);

  const appLinks = phoneLocal && messageText ? messageAppLinks(phoneLocal, messageText, isIos) : null;
  const smsMeta = estimateSmsSegments(messageText);
  const canSendGateway =
    isSuperAdmin &&
    Boolean(phoneE164) &&
    Boolean(messageText.trim()) &&
    messageText.length <= 1200 &&
    probe.anyChannelReady &&
    !probe.stopped &&
    !sending &&
    !dispatchResult?.outcomeUnknown &&
    consentEvidence.trim().length >= 5;

  const handleCopy = async () => {
    if (!messageText.trim()) return;
    try {
      await navigator.clipboard.writeText(messageText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
      onHandoffLog('copy_clipboard');
    } catch {
      setCopied(false);
    }
  };

  const handleDirectSend = async () => {
    if (!canSendGateway) return;
    setSending(true);
    setDispatchResult(null);
    if (!requestKeyRef.current) {
      requestKeyRef.current = crypto.randomUUID();
    }
    try {
      const queueRes = await adminFetch('/api/admin/sms-gateway', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'queue',
          idempotencyKey: requestKeyRef.current,
          phone: phoneE164,
          text: messageText,
          consentConfirmed: true,
          consentEvidence: consentEvidence.trim(),
          orderNo,
          eventKey,
        }),
      });
      const queueData = (await queueRes.json()) as {
        success?: boolean;
        code?: string;
        errorEn?: string;
        errorBn?: string;
        message?: { id?: string };
      };
      if (!queueRes.ok || !queueData.success || !queueData.message?.id) {
        const isUncertain = queueRes.status >= 500;
        const qDetail =
          (bn ? queueData.errorBn : queueData.errorEn) ||
          queueData.errorEn ||
          queueData.errorBn ||
          t(
            `সার্ভার কোড: ${queueData.code ?? queueRes.status}। গেটওয়ে সেটিংস ও অনুমতি যাচাই করুন।`,
            `Server code: ${queueData.code ?? queueRes.status}. Verify gateway settings and try again.`
          );
        if (!isUncertain) requestKeyRef.current = null;
        setDispatchResult({
          tone: isUncertain ? 'warning' : 'danger',
          statusLabel: isUncertain
            ? t('ফলাফল অনিশ্চিত', 'Outcome unknown')
            : t('পাঠানো শুরু হয়নি', 'Could not queue message'),
          detail: qDetail,
          outcomeUnknown: isUncertain,
        });
        return;
      }

      const dispatchRes = await adminFetch('/api/admin/sms-gateway/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: queueData.message.id }),
      });
      const dispatchData = (await dispatchRes.json()) as {
        success?: boolean;
        code?: string;
        errorEn?: string;
        errorBn?: string;
        message?: { status?: string; channelUsed?: 'android_gateway' | 'http_provider' | null; fallbackUsed?: boolean; primaryFailedReason?: string | null; providerMessageId?: string | null };
        dispatchResult?: {
          ok?: boolean;
          status?: string;
          channelUsed?: 'android_gateway' | 'http_provider' | null;
          fallbackUsed?: boolean;
          primaryFailedReason?: string | null;
          errorEn?: string | null;
          providerMessageId?: string | null;
        };
      };

      if (!dispatchRes.ok || !dispatchData.success) {
        const isUncertain =
          dispatchRes.status >= 500 ||
          dispatchData.dispatchResult?.status === 'unknown';
        if (!isUncertain) requestKeyRef.current = null;
        const errDetail =
          (bn ? dispatchData.errorBn : dispatchData.errorEn) ||
          dispatchData.dispatchResult?.errorEn ||
          dispatchData.errorEn ||
          dispatchData.errorBn ||
          t(
            `কোড: ${dispatchData.code ?? dispatchRes.status}। মেসেজ ও লগস বা আউটবক্সে বাস্তব অবস্থা যাচাই করুন।`,
            `Code: ${dispatchData.code ?? dispatchRes.status}. Check Messages & Logs or the outbox before retrying.`
          );
        setDispatchResult({
          tone: isUncertain ? 'warning' : 'danger',
          statusLabel: isUncertain
            ? t('ফলাফল অনিশ্চিত — পুনরায় পাঠাবেন না', 'Outcome unknown — do not retry blindly')
            : t('পাঠানো হয়নি', 'Message not sent'),
          detail: errDetail,
          outcomeUnknown: isUncertain,
        });
        await onGatewayDispatched();
        return;
      }

      requestKeyRef.current = null;
      const meta = dispatchData.dispatchResult;
      const st = meta?.status ?? dispatchData.message?.status ?? 'accepted';
      const channelUsed = meta?.channelUsed ?? dispatchData.message?.channelUsed ?? null;
      const fallbackUsed = Boolean(meta?.fallbackUsed ?? dispatchData.message?.fallbackUsed);
      const isOk = meta?.ok !== false && (st === 'accepted' || st === 'sent' || st === 'delivered');
      const isUnknown = st === 'unknown';

      setDispatchResult({
        tone: isOk ? 'success' : isUnknown ? 'warning' : 'danger',
        statusLabel: gatewayStatusText(st, bn),
        gatewayStatus: st,
        channelUsed,
        fallbackUsed,
        primaryFailedReason: meta?.primaryFailedReason ?? dispatchData.message?.primaryFailedReason ?? null,
        providerMessageId: meta?.providerMessageId ?? dispatchData.message?.providerMessageId ?? null,
        detail: isOk
          ? t(
              'মেসেজটি "মেসেজ ও লগস" ট্যাবে সেভ হয়েছে। মনে রাখবেন: গেটওয়ে গ্রহণ মানেই ডেলিভারি নিশ্চিত নয়।',
              'Saved to Messages & Logs. Note: gateway acceptance is not proof of delivery.'
            )
          : isUnknown
            ? t(
                meta?.errorEn || 'গেটওয়ের ফলাফল অনিশ্চিত (timeout/409/5xx)। স্বয়ংক্রিয় রিট্রাই নেই।',
                meta?.errorEn || 'Gateway outcome is uncertain (timeout/409/5xx). No automatic retry.'
              )
            : t(
                meta?.errorEn || 'গেটওয়ে মেসেজটি পাঠাতে পারেনি। কারণটি "মেসেজ ও লগস" ট্যাবে সংরক্ষিত হয়েছে।',
                meta?.errorEn || 'Gateway could not send the message. Error reason saved in Messages & Logs.'
              ),
        outcomeUnknown: isUnknown,
      });

      await onGatewayDispatched();
    } catch {
      setDispatchResult({
        tone: 'warning',
        statusLabel: t('নেটওয়ার্ক ত্রুটি — ফলাফল অনিশ্চিত', 'Network error — outcome unknown'),
        detail: t(
          'পুনরায় পাঠানোর আগে মেসেজ হিস্টোরি ও আউটবক্সে অবস্থা যাচাই করুন।',
          'Check Message History and the gateway outbox before attempting another send.'
        ),
        outcomeUnknown: true,
      });
    } finally {
      setSending(false);
    }
  };

  const quickPresets = React.useMemo(() => {
    const orderNote = buildDefaultOrderConsent(orderNo, bn);
    const base = bn
      ? ['অর্ডার ফর্মে সম্মতি', 'ফোন কলে অর্ডার নিশ্চিত']
      : ['Order form consent', 'Confirmed on order call'];
    return orderNote ? [orderNote, ...base] : base;
  }, [orderNo, bn]);

  const channelLabel =
    probe.primaryChannel === 'http_provider'
      ? t('HTTP SMS গেটওয়ে', 'HTTP SMS gateway')
      : t('Android SIM গেটওয়ে', 'Android SIM gateway');

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/55 p-3 sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !sending) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('মেসেজ পাঠানোর মাধ্যম', 'Choose message channel')}
        className="w-full max-w-lg max-h-[92vh] overflow-y-auto space-y-4 rounded-2xl border border-border bg-bg p-4 sm:p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[11px] font-mono font-semibold uppercase tracking-wider text-muted">
                {orderNo}
              </p>
              {isSuperAdmin && !probe.loading && !probe.error && (
                <span
                  className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${
                    probe.stopped
                      ? 'border-danger/30 bg-danger/10 text-danger'
                      : probe.anyChannelReady
                        ? 'border-success/30 bg-success/10 text-success'
                        : 'border-warning/30 bg-warning/10 text-warning'
                  }`}
                >
                  {probe.stopped
                    ? t('গেটওয়ে বন্ধ (Kill switch)', 'Gateway stopped')
                    : probe.anyChannelReady
                      ? `${channelLabel} · ${t('প্রস্তুত', 'Ready')}`
                      : t('গেটওয়ে কনফিগার করা হয়নি', 'Gateway not configured')}
                </span>
              )}
            </div>
            <h2 className="mt-1 text-lg font-bold text-ink">
              {t('কোন মাধ্যমে পাঠাবেন?', 'Choose a channel')}
            </h2>
            <p className="text-xs text-muted truncate">
              {customerName} {phoneLocal ? `· ${phoneLocal}` : ''}
            </p>
          </div>
          <button
            type="button"
            aria-label={t('বন্ধ করুন', 'Close')}
            disabled={sending}
            onClick={onClose}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted hover:bg-surface hover:text-ink disabled:opacity-50"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
            <span className="font-medium text-ink">{t('মেসেজ প্রিভিউ', 'Message preview')}</span>
            <span className="font-mono tabular-nums">
              {formatLocaleNumber(messageText.length, locale)}/1200 · {formatLocaleNumber(smsMeta.segments, locale)}{' '}
              {t('পর্ব', 'SMS')} ({smsMeta.encoding})
            </span>
          </div>
          <div className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-border bg-surface p-3 text-xs leading-relaxed text-ink">
            {messageText || t('এই ইভেন্টের কোনো টেমপ্লেট নেই।', 'No template for this event.')}
          </div>
        </div>

        {!appLinks && (
          <p role="alert" className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
            {t('বৈধ ফোন নম্বর ও টেমপ্লেট ছাড়া পাঠানো যাবে না।', 'A valid phone number and message template are required.')}
          </p>
        )}

        {dispatchResult && (
          <div
            role="status"
            className={`rounded-xl border p-3 text-xs space-y-1.5 ${
              dispatchResult.tone === 'success'
                ? 'border-success/40 bg-success/10 text-ink'
                : dispatchResult.tone === 'warning'
                  ? 'border-warning/40 bg-warning/10 text-ink'
                  : 'border-danger/40 bg-danger/10 text-ink'
            }`}
          >
            <div className="flex items-center gap-2 font-semibold">
              {dispatchResult.tone === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
              ) : dispatchResult.tone === 'warning' ? (
                <AlertTriangle className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
              ) : (
                <XCircle className="h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
              )}
              <span>{dispatchResult.statusLabel}</span>
              {dispatchResult.fallbackUsed && (
                <span className="rounded border border-warning/40 bg-surface px-1.5 py-0.5 text-[10px] font-medium text-warning">
                  {t('ফলব্যাক ব্যবহৃত', 'Fallback used')}
                </span>
              )}
            </div>
            <p className="text-[11px] text-muted">{dispatchResult.detail}</p>
            {(dispatchResult.channelUsed || dispatchResult.providerMessageId) && (
              <p className="font-mono text-[10px] text-muted tabular-nums">
                {dispatchResult.channelUsed === 'http_provider'
                  ? 'HTTP SMS'
                  : dispatchResult.channelUsed === 'android_gateway'
                    ? 'Android SIM Gateway'
                    : ''}
                {dispatchResult.providerMessageId ? ` · ID: ${dispatchResult.providerMessageId}` : ''}
              </p>
            )}
            <div className="pt-1 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  onOpenMessageHistory();
                  onClose();
                }}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-[11px] font-medium text-ink hover:border-ink"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                {t('মেসেজ ও লগস-এ দেখুন', 'View in Messages & Logs')}
              </button>
            </div>
          </div>
        )}

        {isSuperAdmin ? (
          <div className="space-y-2.5 rounded-xl border border-border bg-surface p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                <ShieldCheck className="h-4 w-4 text-ink" aria-hidden="true" />
                <span>{t('গেটওয়ে দিয়ে সরাসরি পাঠান', 'Send directly via Gateway')}</span>
              </div>
              {probe.loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted" aria-hidden="true" />}
            </div>

            {probe.error && (
              <p className="text-[11px] text-danger">{probe.error}</p>
            )}

            {!probe.loading && !probe.error && (!probe.anyChannelReady || probe.stopped) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-[11px] text-ink">
                <span>
                  {probe.stopped
                    ? t('কিল সুইচ/ইমার্জেন্সি স্টপ চালু আছে — পাঠানো বন্ধ।', 'Kill switch / emergency stop is active — sending is paused.')
                    : t('কোনো SMS গেটওয়ে এখনও সংযুক্ত নয়।', 'No SMS gateway is connected yet.')}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onOpenGatewaySettings();
                    onClose();
                  }}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-border bg-surface px-2.5 text-[11px] font-semibold text-ink hover:border-ink"
                >
                  <Settings2 className="h-3 w-3" aria-hidden="true" />
                  {t('গেটওয়ে সেটিংস', 'Gateway settings')}
                </button>
              </div>
            )}

            {!probe.loading && probe.anyChannelReady && !probe.stopped && (
              <div className="space-y-2">
                <label htmlFor="modal-consent-evidence" className="block text-[11px] font-medium text-ink">
                  {t('প্রাপকের সম্মতির উৎস (আবশ্যক)', 'Recipient consent source (required)')}
                </label>
                <input
                  id="modal-consent-evidence"
                  type="text"
                  maxLength={300}
                  value={consentEvidence}
                  onChange={(e) => setConsentEvidence(e.target.value)}
                  disabled={sending || Boolean(dispatchResult?.outcomeUnknown)}
                  placeholder={t('যেমন: অর্ডার ফর্মে সম্মতি বা ফোন কলে নিশ্চিত', 'e.g. Order form consent or confirmed on call')}
                  className="w-full min-h-[44px] rounded-lg border border-border bg-bg px-3 text-base md:text-sm text-ink focus:border-ink focus:outline-none disabled:opacity-60"
                />
                <div className="flex flex-wrap gap-1.5">
                  {quickPresets.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={sending || Boolean(dispatchResult?.outcomeUnknown)}
                      onClick={() => setConsentEvidence(preset)}
                      className="min-h-[32px] rounded-md border border-border bg-bg px-2.5 text-[11px] text-muted hover:border-ink hover:text-ink disabled:opacity-50"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={!canSendGateway}
              onClick={() => void handleDirectSend()}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-ink px-4 text-sm font-semibold text-bg hover:opacity-95 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {sending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>{t('গেটওয়ে দিয়ে পাঠানো হচ্ছে…', 'Sending via gateway…')}</span>
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" aria-hidden="true" />
                  <span>{t('গেটওয়েতে সরাসরি পাঠান', 'Send now via Gateway')}</span>
                </>
              )}
            </button>

            {dispatchResult?.outcomeUnknown && (
              <p className="flex items-center gap-1.5 text-[11px] text-warning">
                <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t('ডুপ্লিকেট এড়াতে পুনরায় পাঠানো লক করা হয়েছে।', 'Resend is locked to avoid duplicates.')}</span>
              </p>
            )}
          </div>
        ) : (
          <p className="rounded-xl border border-border bg-surface px-3 py-2 text-xs text-muted">
            {t('সরাসরি গেটওয়ে থেকে পাঠানো শুধু Super Admin করতে পারেন। নিচের মাধ্যমগুলো ব্যবহার করুন।', 'Direct gateway sending is Super Admin only. Use the handoff buttons below.')}
          </p>
        )}

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {appLinks && (
            <a
              href={appLinks.whatsapp}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                onHandoffLog('wa_me');
              }}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-semibold text-ink hover:border-ink"
            >
              <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
              <span>WhatsApp</span>
            </a>
          )}
          {appLinks && (
            <a
              href={appLinks.sms}
              onClick={() => {
                onHandoffLog('sms_app');
              }}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-semibold text-ink hover:border-ink"
            >
              <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('SMS অ্যাপ', 'SMS app')}</span>
            </a>
          )}
          <button
            type="button"
            disabled={!messageText.trim()}
            onClick={() => void handleCopy()}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-semibold text-ink hover:border-ink disabled:opacity-50"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
            <span>{copied ? t('কপি হয়েছে', 'Copied') : t('কপি', 'Copy')}</span>
          </button>
        </div>

        <p className="text-[11px] text-muted">
          {t(
            'সব অ্যাকশন স্বয়ংক্রিয়ভাবে "মেসেজ ও লগস" ট্যাবে সংরক্ষিত হয়। অ্যাপে খোলা মানেই পাঠানো হয়েছে নয় — আর গেটওয়ে গ্রহণ মানেই ডেলিভারি নিশ্চিত নয়।',
            'Every action is logged in Messages & Logs. Opening an app does not prove sending, and gateway acceptance does not prove delivery.'
          )}
        </p>
      </div>
    </div>
  );
}
