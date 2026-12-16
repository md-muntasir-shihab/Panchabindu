import { useEffect, useState } from 'react';
import { BellRing, ChevronDown, Mail, Radio } from 'lucide-react';
import { ownerEvents, type OwnerNotificationSettings, type OwnerNotificationView } from '../../../../../lib/owner-notification-contract.mjs';
import { adminFetch } from '@/lib/admin/admin-fetch';

const path = '/api/admin/notifications';
const button = 'rounded-lg border border-border px-3 py-2 font-semibold text-ink hover:bg-canvas disabled:opacity-50 cursor-pointer';
const field = 'w-full rounded-lg border border-border bg-surface px-3 py-2 text-ink';
const deliveryNames = { queued: 'সারিতে আছে', sending: 'পাঠানো হচ্ছে', accepted: 'প্রদানকারী গ্রহণ করেছে', sent: 'পাঠানো হয়েছে', delivered: 'ডেলিভারি নিশ্চিত', delayed: 'বিলম্বিত', failed: 'ব্যর্থ', bounced: 'ফেরত এসেছে', complained: 'অভিযোগ', unknown: 'ফল অজানা', cancelled: 'বাতিল' };
async function send(payload: object) {
  const response = await adminFetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.code ?? 'REQUEST_FAILED');
}
function keyBytes(encoded: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(encoded.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
}

export function OwnerNotificationsPanel({ locale, onConfigured }: { locale: string; onConfigured: (configured: boolean) => void }) {
  const bn = locale === 'bn';
  const tr = (en: string, bnText: string) => bn ? bnText : en;
  const [view, setView] = useState<OwnerNotificationView>();
  const [settings, setSettings] = useState<OwnerNotificationSettings>();
  const [recipients, setRecipients] = useState('');
  const [deviceLabel, setDeviceLabel] = useState('');
  const [totp, setTotp] = useState('');
  const [selected, setSelected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [loadError, setLoadError] = useState(false);
  const [mode, setMode] = useState<'settings' | 'history'>('settings');
  const [historyFilter, setHistoryFilter] = useState<'all' | 'failed' | 'fallback' | 'email' | 'push'>('all');
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);

  async function refresh(reset = false) {
    const response = await adminFetch(path);
    if (!response.ok) throw new Error('LOAD_FAILED');
    const data = await response.json() as OwnerNotificationView;
    setView(data); onConfigured(data.configured); setLoadError(false);
    if (reset) { setSettings(data.settings); setRecipients(data.settings.recipients.join(', ')); }
  }
  useEffect(() => {
    let active = true;
    void adminFetch(path).then(async response => {
      if (!response.ok) throw new Error();
      const data = await response.json() as OwnerNotificationView;
      if (!active) return;
      setView(data); setSettings(data.settings); setRecipients(data.settings.recipients.join(', ')); onConfigured(data.configured);
    }).catch(() => { if (active) setLoadError(true); });
    return () => { active = false; };
  }, [onConfigured]);
  async function action(fn: () => Promise<void>, message: string, reset = false) {
    setBusy(true); setNotice('');
    try { await fn(); await refresh(reset); setNotice(message); }
    catch (err) { setNotice(`${tr('Could not complete the action', 'কাজটি সম্পন্ন হয়নি')}: ${err instanceof Error && /^[A-Z_]+$/.test(err.message) ? err.message : 'REQUEST_FAILED'}`); }
    finally { setTotp(''); setBusy(false); }
  }
  function subscribe() {
    return action(async () => {
      if (!view?.ready.pushPublicKey || !('serviceWorker' in navigator) || !('PushManager' in window)) throw new Error('PUSH_NOT_SUPPORTED');
      if ((await Notification.requestPermission()) !== 'granted') throw new Error('PUSH_PERMISSION_NOT_GRANTED');
      const registration = await navigator.serviceWorker.register('/sw.js');
      const ready = registration.active ? registration : await Promise.race([navigator.serviceWorker.ready, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('WORKER_NOT_READY')), 6000))]);
      const applicationServerKey = keyBytes(view.ready.pushPublicKey);
      let subscription = await ready.pushManager.getSubscription();
      const existingKey = subscription?.options.applicationServerKey;
      if (subscription && (!existingKey || String(new Uint8Array(existingKey)) !== String(applicationServerKey))) {
        await subscription.unsubscribe(); subscription = null;
      }
      subscription ??= await ready.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
      const payload = subscription.toJSON();
      await send({ action: 'subscribe', label: deviceLabel.trim() || tr('This browser', 'এই ব্রাউজার'), endpoint: subscription.endpoint, p256dh: payload.keys?.p256dh, auth: payload.keys?.auth });
    }, tr('Device linked.', 'ডিভাইস যুক্ত হয়েছে।'));
  }
  const queued = tr('Delivery attempt completed or safely queued. See Delivery history for provider & fallback details.', 'পাঠানোর চেষ্টা সম্পন্ন হয়েছে বা নিরাপদে সারিতে আছে। প্রোভাইডার ও ফলব্যাক বিবরণ ডেলিভারি ইতিহাসে দেখুন।');
  const issueNames: Record<string, string> = {
    SAVE_SETTINGS_FIRST: tr('Save your alert settings to start the persistent inbox.', 'স্থায়ী ইনবক্স চালু করতে সতর্কতার সেটিংস সংরক্ষণ করুন।'),
    ALERTS_DISABLED: tr('Owner alerts are switched off.', 'মালিকের সতর্কতা বন্ধ আছে।'),
    CRON_AUTH_MISSING: tr('Set CRON_SECRET (24+ characters) in the server environment and configure the matching external scheduler token.', 'সার্ভারে CRON_SECRET (২৪+ অক্ষর) এবং বাহ্যিক শিডিউলারে একই টোকেন কনফিগার করুন।'),
    RESEND_KEY_MISSING: tr('No email API key configured (Resend or Brevo). Configure in the Email Providers card below.', 'কোনো ইমেইল API কী (Resend বা Brevo) নেই। নিচের ইমেইল প্রোভাইডার কার্ডে সেট করুন।'),
    EMAIL_KEY_MISSING: tr('No email API key configured (Resend or Brevo). Configure in the Email Providers card below.', 'কোনো ইমেইল API কী (Resend বা Brevo) নেই। নিচের ইমেইল প্রোভাইডার কার্ডে সেট করুন।'),
    EMAIL_SETTINGS_REQUIRED: tr('Owner email and a verified sender are required.', 'মালিকের ইমেইল ও যাচাইকৃত প্রেরক প্রয়োজন।'),
    WEBHOOK_MISSING: tr('Delivery receipts are unavailable: configure RESEND_WEBHOOK_SECRET and /api/webhooks/resend in Resend.', 'ডেলিভারি রসিদ নেই: RESEND_WEBHOOK_SECRET এবং Resend-এ /api/webhooks/resend কনফিগার করুন।'),
    VAPID_KEYS_MISSING: tr('Browser push needs stable server VAPID keys.', 'ব্রাউজার পুশের জন্য সার্ভারে স্থায়ী VAPID কী প্রয়োজন।'),
    NO_PUSH_DEVICES: tr('No push devices linked. Enable push on this browser below.', 'পুশ ডিভাইস নেই। নিচে এই ব্রাউজারে পুশ চালু করুন।'),
    WORKER_NEVER_RUN: tr('The scheduled/report worker has not run. Process alerts now and configure the scheduler for unattended delivery and reports.', 'শিডিউল/প্রতিবেদন ওয়ার্কার এখনও চলেনি। এখন সারি চালান এবং স্বয়ংক্রিয় ডেলিভারি ও প্রতিবেদনের শিডিউলার সেট করুন।'),
    WORKER_STALE: tr('No scheduled/manual report-worker activity for 15 minutes. Check the external scheduler.', '১৫ মিনিট ধরে শিডিউল/ম্যানুয়াল প্রতিবেদন ওয়ার্কার চলেনি। বাহ্যিক শিডিউলার পরীক্ষা করুন।'),
  };
  const initial = !view?.configured;
  if (!view || !settings) return <section className="rounded-xl border border-border p-4 text-sm text-muted">{loadError ? <button className={button} onClick={() => void action(async () => {}, '', true)}>{tr('Notification settings unavailable · Retry', 'নোটিফিকেশন সেটিংস পাওয়া যায়নি · আবার চেষ্টা করুন')}</button> : tr('Loading owner alerts…', 'মালিকের সতর্কতা লোড হচ্ছে…')}</section>;

  const anyEmailKeyReady = Boolean(view.ready.resend || view.ready.brevo);
  const primaryEmailLabel = view.ready.emailPrimary === 'brevo' ? 'Brevo' : 'Resend';
  const fallbackEmailLabel = view.ready.emailPrimary === 'brevo' ? 'Resend' : 'Brevo';
  const filteredHistory = view.history.filter((entry) => {
    if (historyFilter === 'failed') return entry.status === 'failed' || entry.status === 'bounced';
    if (historyFilter === 'fallback') return entry.fallbackUsed === true;
    if (historyFilter === 'email') return entry.channel === 'email';
    if (historyFilter === 'push') return entry.channel === 'push';
    return true;
  });

  return <section className="overflow-hidden rounded-xl border border-border bg-surface text-sm lg:col-span-12" aria-label={tr('Owner alerts', 'মালিকের সতর্কতা')}>
    <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border bg-canvas px-5 py-4">
      <div><h2 className="flex items-center gap-2 text-base font-bold text-ink"><BellRing size={17} aria-hidden />{tr('Owner alerts', 'মালিকের সতর্কতা')}</h2>
        <p className="mt-1 text-xs text-muted">{tr('Business alerts across the inbox, browser push, and Resend / Brevo email with automatic failover.', 'ইনবক্স, ব্রাউজার পুশ ও Resend / Brevo অটো-ফলব্যাক ইমেইলে ব্যবসায়িক সতর্কতা।')}</p></div>
      <div className="flex gap-1">{(['settings', 'history'] as const).map(tab => <button key={tab} className={button} type="button" aria-pressed={mode === tab} onClick={() => setMode(tab)}>{tab === 'settings' ? tr('Settings', 'সেটিংস') : `${tr('Delivery history', 'ডেলিভারি ইতিহাস')} (${view.history.length})`}</button>)}</div>
    </header>
    {notice && <p role="status" className="border-b border-border px-5 py-3 text-xs text-ink">{notice}</p>}
    <section className="grid gap-3 border-b border-border bg-emerald-500/5 p-5 sm:grid-cols-3" aria-label={tr('Delivery health', 'ডেলিভারির স্বাস্থ্য')}>
      {[ [tr('Pending deliveries', 'অপেক্ষমাণ ডেলিভারি'), view.queue.pending], [tr('Failures / unknown outcomes', 'ব্যর্থ / অজানা ফল'), view.queue.failed], [tr('Last worker activity', 'শেষ ওয়ার্কার কার্যক্রম'), view.lastRunAt ? new Date(view.lastRunAt).toLocaleString(bn ? 'bn-BD' : 'en-BD', { timeZone: 'Asia/Dhaka' }) : tr('Never run', 'কখনও চলেনি')] ].map(([label, value]) => <div key={label} className="rounded-lg border border-border bg-surface p-3"><p className="text-xs text-muted">{label}</p><strong className="mt-1 block text-base text-ink">{value}</strong></div>)}
      {view.queue.issues.length > 0 && <ul className="space-y-1 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-ink sm:col-span-3">{view.queue.issues.map(code => <li key={code}>• {issueNames[code] ?? code}</li>)}</ul>}
      <div className="flex flex-wrap items-center gap-3 sm:col-span-3"><button className={`${button} bg-surface`} type="button" disabled={busy || initial} onClick={() => void action(() => send({ action: 'process' }), queued)}>{tr('Process pending alerts now', 'অপেক্ষমাণ সতর্কতা এখন পাঠান')}</button><p className="max-w-2xl text-xs text-muted">{tr('Processes up to 4 due deliveries. Automatic reports and retries need the external scheduler.', 'সর্বোচ্চ ৪টি নির্ধারিত ডেলিভারি চালায়। স্বয়ংক্রিয় প্রতিবেদন ও পুনঃচেষ্টার জন্য বাহ্যিক শিডিউলার প্রয়োজন।')}</p></div>
    </section>
    {mode === 'settings' ? <div className="grid gap-6 p-5 lg:grid-cols-[1.35fr_1fr]">
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); void action(() => send({ action: 'save', ...settings, recipients: recipients.split(/[,\n]/).map(s => s.trim()).filter(Boolean), ...(totp ? { totp } : {}) }), tr('Settings saved.', 'সেটিংস সংরক্ষিত হয়েছে।'), true); }}>
        {initial && <p className="text-xs font-semibold text-muted">{tr('Saving for the first time replaces legacy automatic order emails with the queued system. Configure a scheduler first.', 'প্রথমবার সংরক্ষণ করলে পুরোনো স্বয়ংক্রিয় অর্ডার ইমেইলের বদলে নতুন সারি ব্যবহৃত হবে। আগে শিডিউলার কনফিগার করুন।')}</p>}
        <label className="flex items-center gap-2 font-bold"><input type="checkbox" checked={settings.enabled} onChange={e => setSettings({ ...settings, enabled: e.target.checked })} />{tr('Enable owner alerts', 'মালিকের সতর্কতা চালু করুন')}</label>
        <fieldset className="flex flex-wrap gap-4 rounded-lg border border-border px-3 py-2"><legend className="px-1 font-semibold">{tr('Channels', 'চ্যানেল')}</legend>
          {Object.entries({ inApp: tr('In-app inbox', 'অ্যাপের ইনবক্স'), push: tr('Browser push', 'ব্রাউজার পুশ'), email: tr('Email (Resend / Brevo)', 'ইমেইল (Resend / Brevo)') }).map(([raw, label]) => {
            const key = raw as keyof typeof settings.channels;
            return <label className="flex items-center gap-2" key={key}><input type="checkbox" checked={settings.channels[key]} onChange={e => setSettings({ ...settings, channels: { ...settings.channels, [key]: e.target.checked } })} />{label}</label>;
          })}
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>{tr('Owner email', 'মালিকের ইমেইল')}<input className={field} type="email" value={settings.ownerEmail} required={settings.channels.email} onChange={e => setSettings({ ...settings, ownerEmail: e.target.value })} /></label>
          <label>{tr('Verified sender', 'যাচাইকৃত প্রেরক')}<input className={field} value={settings.fromEmail} required={settings.channels.email} onChange={e => setSettings({ ...settings, fromEmail: e.target.value })} /></label>
          <label className="sm:col-span-2">{tr('Additional email recipients (up to 5, separated by commas)', 'অতিরিক্ত ইমেইল প্রাপক (সর্বোচ্চ ৫টি, কমা দিয়ে আলাদা করুন)')}<textarea className={field} rows={2} value={recipients} onChange={e => setRecipients(e.target.value)} /></label>
          <label>{tr('Report time (Asia/Dhaka)', 'প্রতিবেদনের সময় (এশিয়া/ঢাকা)')}<input className={field} type="time" required value={settings.reportTime} onChange={e => setSettings({ ...settings, reportTime: e.target.value })} /></label>
          <label>{tr('2FA code (if enabled)', '২এফএ কোড (চালু থাকলে)')}<input className={field} value={totp} inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" onChange={e => setTotp(e.target.value)} /></label>
        </div>
        <p className="text-xs text-muted">{tr('Daily: prior day. Weekly: prior Monday–Sunday, normally sent Monday at the same time. Profit is an operational estimate, not a ledger P&L.', 'দৈনিক: আগের দিন। সাপ্তাহিক: আগের সোমবার–রবিবার; সাধারণত সোমবার একই সময়ে। মুনাফা পরিচালনাগত অনুমান, লেজারের হিসাব নয়।')}</p>
        <details className="rounded-lg border border-border p-3"><summary className="cursor-pointer font-semibold">{tr('Event switches', 'ইভেন্ট সুইচ')}</summary>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">{Object.entries(ownerEvents).map(([raw, names]) => { const key = raw as keyof typeof ownerEvents;
            return <label className="flex items-center gap-2 text-xs" key={key}><input type="checkbox" checked={settings.events[key]} onChange={e => setSettings({ ...settings, events: { ...settings.events, [key]: e.target.checked } })} />{names[bn ? 1 : 0]}</label>;
          })}</div></details>
        <button className={`${button} bg-canvas`} disabled={busy}>{tr('Save alert settings', 'সতর্কতার সেটিংস সংরক্ষণ')}</button>
      </form>
      <aside className="space-y-4 rounded-xl border border-border p-4">
        <h3 className="flex items-center gap-2 font-bold"><Radio size={15} aria-hidden />{tr('Connected devices', 'যুক্ত ডিভাইস')}</h3>
        <label className="block">{tr('Device label', 'ডিভাইসের নাম')}<input className={field} maxLength={40} value={deviceLabel} onChange={e => setDeviceLabel(e.target.value)} /></label>
        <button className={button} type="button" disabled={busy || initial || !view.ready.pushPublicKey} onClick={() => void subscribe()}>{tr('Enable push on this browser', 'এই ব্রাউজারে পুশ চালু করুন')}</button>
        {!view.ready.pushPublicKey && <p className="text-xs text-muted">{tr('Server VAPID keys are not configured.', 'সার্ভারে VAPID কী কনফিগার করা নেই।')}</p>}
        <ul className="space-y-2">{view.devices.map(device => <li className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2" key={device.id}>
          <span className="break-all text-xs font-semibold">{device.label}</span><div className="flex gap-1"><button className={button} disabled={busy} onClick={() => void action(() => send({ action: 'test_push', id: device.id }), queued)}>{tr('Test push', 'পুশ পরীক্ষা')}</button><button className={button} disabled={busy} onClick={() => void action(() => send({ action: 'unsubscribe', id: device.id }), tr('Device removed from delivery.', 'ডেলিভারি থেকে ডিভাইস সরানো হয়েছে।'))}>{tr('Remove', 'সরান')}</button></div>
        </li>)}</ul>
        <div className="space-y-2.5 border-t border-border pt-4">
          <h3 className="flex items-center gap-2 font-bold"><Mail size={15} aria-hidden />{tr('Email Providers (Resend · Brevo)', 'ইমেইল প্রোভাইডার (Resend · Brevo)')}</h3>
          <p className="text-xs text-muted">
            {tr('Primary', 'প্রাইমারি')}: <strong className="text-ink">{primaryEmailLabel}</strong>
            {' → '}
            {tr('Fallback', 'ফলব্যাক')}: <strong className="text-ink">{view.ready.emailFallbackEnabled !== false ? fallbackEmailLabel : tr('Off', 'বন্ধ')}</strong>
          </p>
          <p className="text-xs text-muted">
            Resend: <strong className="text-ink">{view.ready.resend ? tr('Key set', 'কী আছে') : tr('Not set', 'নেই')}</strong>
            {' · '}
            Brevo: <strong className="text-ink">{view.ready.brevo ? tr('Key set', 'কী আছে') : tr('Not set', 'নেই')}</strong>
            {' · '}
            {view.ready.webhook ? tr('Webhook ready', 'ওয়েবহুক প্রস্তুত') : tr('No webhook', 'ওয়েবহুক নেই')}
          </p>
          <div className="flex flex-wrap gap-1.5">
            <button
              className={button}
              type="button"
              disabled={busy || initial || !anyEmailKeyReady || !view.settings.ownerEmail || !view.settings.fromEmail}
              onClick={() => void action(() => send({ action: 'test_email', provider: 'auto' }), queued)}
            >
              {tr('Test Auto (Primary → Fallback)', 'টেস্ট অটো (প্রাইমারি → ফলব্যাক)')}
            </button>
            <button
              className={button}
              type="button"
              disabled={busy || initial || !view.ready.resend || !view.settings.ownerEmail || !view.settings.fromEmail}
              onClick={() => void action(() => send({ action: 'test_email', provider: 'resend' }), queued)}
            >
              {tr('Test Resend', 'টেস্ট Resend')}
            </button>
            <button
              className={button}
              type="button"
              disabled={busy || initial || !view.ready.brevo || !view.settings.ownerEmail || !view.settings.fromEmail}
              onClick={() => void action(() => send({ action: 'test_email', provider: 'brevo' }), queued)}
            >
              {tr('Test Brevo', 'টেস্ট Brevo')}
            </button>
          </div>
          <p className="text-[11px] text-muted">{tr('Change Primary/Fallback order or API keys in the Email Providers card below.', 'প্রাইমারি/ফলব্যাক ক্রম বা API কী নিচের ইমেইল প্রোভাইডার কার্ড থেকে পরিবর্তন করুন।')}</p>
        </div>
      </aside>
    </div> : <div className="space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1">
          {([
            ['all', tr('All', 'সব')],
            ['email', tr('Email', 'ইমেইল')],
            ['push', tr('Push', 'পুশ')],
            ['fallback', tr('Fallback', 'ফলব্যাক')],
            ['failed', tr('Failed', 'ব্যর্থ')],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setHistoryFilter(key)}
              className={`rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer ${historyFilter === key ? 'border-ink bg-ink text-bg' : 'border-border bg-surface text-muted hover:text-ink'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <button className={button} disabled={busy} onClick={() => void action(async () => {}, tr('History refreshed.', 'ইতিহাস রিফ্রেশ হয়েছে।'))}>{tr('Refresh', 'রিফ্রেশ')}</button>
      </div>
      <p className="text-xs text-muted">{tr('Provider acceptance is not proof of delivery. Last scheduler run:', 'প্রদানকারী গ্রহণ করলেই ডেলিভারি নিশ্চিত নয়। শিডিউলার শেষ চলেছে:')} {view.lastRunAt ? new Date(view.lastRunAt).toLocaleString() : '—'}</p>
      {!filteredHistory.length ? <p className="text-xs text-muted">{tr('No deliveries match this filter.', 'এই ফিল্টারে কোনো ডেলিভারি নেই।')}</p> : <ul className="divide-y divide-border rounded-lg border border-border bg-bg">{filteredHistory.map(entry => {
        const expanded = expandedHistoryId === entry.id;
        const providerName = entry.providerUsed === 'brevo' ? 'Brevo' : entry.providerUsed === 'resend' ? 'Resend' : null;
        return <li key={entry.id} className="p-3 text-xs space-y-1.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <button type="button" onClick={() => setExpandedHistoryId(expanded ? null : entry.id)} className="text-left flex-1 min-w-0 cursor-pointer">
              <p className="font-semibold text-ink flex flex-wrap items-center gap-1.5">
                <ChevronDown size={13} className={`transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden />
                <span>{entry.event === 'test' ? tr('Test notification', 'পরীক্ষামূলক নোটিফিকেশন') : ownerEvents[entry.event][bn ? 1 : 0]}</span>
                <span className="text-muted">· {entry.channel}</span>
                {entry.ref && <span className="font-mono text-muted">· {entry.ref}</span>}
              </p>
              <p className="text-muted pl-5">{entry.target} · {new Date(entry.at).toLocaleString()} · {tr('Attempts', 'চেষ্টা')}: {entry.attempts}{entry.code ? ` · ${entry.code}` : ''}</p>
            </button>
            <div className="flex flex-wrap items-center gap-1.5">
              {providerName && <span className="rounded border border-border bg-surface px-2 py-0.5 font-semibold text-ink">{providerName}</span>}
              {entry.fallbackUsed && <span className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-semibold text-ink">{tr('Fallback', 'ফলব্যাক')}</span>}
              <span className="rounded bg-canvas px-2 py-1 font-semibold text-ink">{bn ? deliveryNames[entry.status] : entry.status === 'accepted' ? 'Provider accepted' : entry.status}</span>
              {entry.retryable && <button className={button} disabled={busy} onClick={() => void action(() => send({ action: 'retry', id: entry.id }), queued)}>{tr('Retry sooner', 'দ্রুত পুনরায় চেষ্টা')}</button>}
            </div>
          </div>
          {entry.fallbackUsed && entry.primaryFailedReason && <p className="ml-5 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] text-ink"><strong>{tr('Fallback reason:', 'ফলব্যাক কারণ:')}</strong> {entry.primaryFailedReason}</p>}
          {expanded && <div className="ml-5 pt-1.5 border-t border-border space-y-1 text-[11px] text-muted">
            {entry.detail && <p className="text-ink whitespace-pre-line">{entry.detail}</p>}
            {entry.providerId && <p className="font-mono">Message ID: {entry.providerId}</p>}
            {entry.attemptTraces && entry.attemptTraces.length > 0 && <ol className="space-y-1">
              {entry.attemptTraces.map((att, idx) => <li key={`${entry.id}-t-${idx}`} className="flex flex-wrap gap-x-2 rounded border border-border bg-surface px-2 py-1">
                <span className="font-semibold text-ink uppercase text-[10px]">{att.role}</span>
                <span className="font-semibold text-ink">{att.provider === 'brevo' ? 'Brevo' : 'Resend'}</span>
                <span className={att.ok ? 'text-emerald-600' : 'text-rose-600'}>{att.ok ? 'OK' : 'FAIL'}</span>
                {att.httpStatus ? <span className="font-mono">HTTP {att.httpStatus}</span> : null}
                <span className="font-mono">{att.durationMs}ms</span>
                {att.errorEn && <span className="text-rose-600">· {att.errorEn}</span>}
              </li>)}
            </ol>}
          </div>}
        </li>;
      })}</ul>}
    </div>}
    {view.inbox.length > 0 && <details open={selected} onToggle={event => setSelected(event.currentTarget.open)} className="border-t border-border p-5">
      <summary className="cursor-pointer font-bold">{tr('Owner inbox', 'মালিকের ইনবক্স')} · {view.inbox.filter(item => !item.read).length} {tr('unread', 'অপঠিত')}</summary>
      <ul className="mt-3 divide-y divide-border">{view.inbox.map(item => <li className="py-3" key={item.id}>
        <p className={`text-xs ${item.read ? 'text-muted' : 'font-bold text-ink'}`}>{ownerEvents[item.event][bn ? 1 : 0]} {item.ref && `· ${item.ref}`} · {new Date(item.at).toLocaleString()}</p>
        {item.detail && <p className="my-1 whitespace-pre-line text-xs text-muted">{item.detail}</p>}
        <button className="text-xs font-semibold underline" disabled={busy} onClick={() => void action(() => send({ action: 'read', id: item.id, read: !item.read }), '')}>{item.read ? tr('Mark unread', 'অপঠিত করুন') : tr('Mark read', 'পঠিত করুন')}</button>
      </li>)}</ul>
    </details>}
  </section>;
}