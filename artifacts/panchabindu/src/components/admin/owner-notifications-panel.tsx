import { useEffect, useState } from 'react';
import { BellRing, Mail, Radio } from 'lucide-react';
import { ownerEvents, type OwnerNotificationSettings, type OwnerNotificationView } from '../../../../../lib/owner-notification-contract.mjs';
import { adminFetch } from '@/lib/admin/admin-fetch';

const path = '/api/admin/notifications';
const button = 'rounded-lg border border-border px-3 py-2 font-semibold text-ink hover:bg-canvas disabled:opacity-50';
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
      // Request permission directly during the click gesture (required by some browsers).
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
  const queued = tr('Delivery attempt completed or safely queued. See Delivery history for the provider result; this is not delivery confirmation.', 'পাঠানোর চেষ্টা সম্পন্ন হয়েছে বা নিরাপদে সারিতে আছে। প্রদানকারীর ফল ডেলিভারি ইতিহাসে দেখুন; এটি ডেলিভারির নিশ্চয়তা নয়।');
  const issueNames: Record<string, string> = {
    SAVE_SETTINGS_FIRST: tr('Save your alert settings to start the persistent inbox.', 'স্থায়ী ইনবক্স চালু করতে সতর্কতার সেটিংস সংরক্ষণ করুন।'),
    ALERTS_DISABLED: tr('Owner alerts are switched off.', 'মালিকের সতর্কতা বন্ধ আছে।'),
    CRON_AUTH_MISSING: tr('Set CRON_SECRET (24+ characters) in the server environment and configure the matching external scheduler token.', 'সার্ভারে CRON_SECRET (২৪+ অক্ষর) এবং বাহ্যিক শিডিউলারে একই টোকেন কনফিগার করুন।'),
    RESEND_KEY_MISSING: tr('Resend API key is missing. Configure it in the credential card below.', 'Resend API কী নেই। নিচের ক্রেডেনশিয়াল কার্ডে সেট করুন।'),
    EMAIL_SETTINGS_REQUIRED: tr('Owner email and a Resend-verified sender are required.', 'মালিকের ইমেইল ও Resend-এ যাচাইকৃত প্রেরক প্রয়োজন।'),
    WEBHOOK_MISSING: tr('Delivery receipts are unavailable: configure RESEND_WEBHOOK_SECRET and /api/webhooks/resend in Resend.', 'ডেলিভারি রসিদ নেই: RESEND_WEBHOOK_SECRET এবং Resend-এ /api/webhooks/resend কনফিগার করুন।'),
    VAPID_KEYS_MISSING: tr('Browser push needs stable server VAPID keys.', 'ব্রাউজার পুশের জন্য সার্ভারে স্থায়ী VAPID কী প্রয়োজন।'),
    NO_PUSH_DEVICES: tr('No push devices linked. Enable push on this browser below.', 'পুশ ডিভাইস নেই। নিচে এই ব্রাউজারে পুশ চালু করুন।'),
    WORKER_NEVER_RUN: tr('The scheduled/report worker has not run. Process alerts now and configure the scheduler for unattended delivery and reports.', 'শিডিউল/প্রতিবেদন ওয়ার্কার এখনও চলেনি। এখন সারি চালান এবং স্বয়ংক্রিয় ডেলিভারি ও প্রতিবেদনের শিডিউলার সেট করুন।'),
    WORKER_STALE: tr('No scheduled/manual report-worker activity for 15 minutes. Check the external scheduler.', '১৫ মিনিট ধরে শিডিউল/ম্যানুয়াল প্রতিবেদন ওয়ার্কার চলেনি। বাহ্যিক শিডিউলার পরীক্ষা করুন।'),
  };
  const initial = !view?.configured;
  if (!view || !settings) return <section className="rounded-xl border border-border p-4 text-sm text-muted">{loadError ? <button className={button} onClick={() => void action(async () => {}, '', true)}>{tr('Notification settings unavailable · Retry', 'নোটিফিকেশন সেটিংস পাওয়া যায়নি · আবার চেষ্টা করুন')}</button> : tr('Loading owner alerts…', 'মালিকের সতর্কতা লোড হচ্ছে…')}</section>;
  return <section className="overflow-hidden rounded-xl border border-border bg-surface text-sm lg:col-span-12" aria-label={tr('Owner alerts', 'মালিকের সতর্কতা')}>
    <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border bg-canvas px-5 py-4">
      <div><h2 className="flex items-center gap-2 text-base font-bold text-ink"><BellRing size={17} aria-hidden />{tr('Owner alerts', 'মালিকের সতর্কতা')}</h2>
        <p className="mt-1 text-xs text-muted">{tr('Business alerts across the inbox, browser push and Resend.', 'ইনবক্স, ব্রাউজার পুশ ও Resend-এ ব্যবসায়িক সতর্কতা।')}</p></div>
      <div className="flex gap-1">{(['settings', 'history'] as const).map(tab => <button key={tab} className={button} type="button" aria-pressed={mode === tab} onClick={() => setMode(tab)}>{tab === 'settings' ? tr('Settings', 'সেটিংস') : tr('Delivery history', 'ডেলিভারি ইতিহাস')}</button>)}</div>
    </header>
    {notice && <p role="status" className="border-b border-border px-5 py-3 text-xs text-ink">{notice}</p>}
    <section className="grid gap-3 border-b border-border bg-emerald-500/5 p-5 sm:grid-cols-3" aria-label={tr('Delivery health', 'ডেলিভারির স্বাস্থ্য')}>
      {[ [tr('Pending deliveries', 'অপেক্ষমাণ ডেলিভারি'), view.queue.pending], [tr('Failures / unknown outcomes', 'ব্যর্থ / অজানা ফল'), view.queue.failed], [tr('Last worker activity', 'শেষ ওয়ার্কার কার্যক্রম'), view.lastRunAt ? new Date(view.lastRunAt).toLocaleString(bn ? 'bn-BD' : 'en-BD', { timeZone: 'Asia/Dhaka' }) : tr('Never run', 'কখনও চলেনি')] ].map(([label, value]) => <div key={label} className="rounded-lg border border-border bg-surface p-3"><p className="text-xs text-muted">{label}</p><strong className="mt-1 block text-base text-ink">{value}</strong></div>)}
      {view.queue.issues.length > 0 && <ul className="space-y-1 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-ink sm:col-span-3">{view.queue.issues.map(code => <li key={code}>• {issueNames[code] ?? code}</li>)}</ul>}
      <div className="flex flex-wrap items-center gap-3 sm:col-span-3"><button className={`${button} bg-surface`} type="button" disabled={busy || initial} onClick={() => void action(() => send({ action: 'process' }), queued)}>{tr('Process pending alerts now', 'অপেক্ষমাণ সতর্কতা এখন পাঠান')}</button><p className="max-w-2xl text-xs text-muted">{tr('Processes up to 4 due deliveries. Automatic reports and retries need the external scheduler. Never run production with staging credentials.', 'সর্বোচ্চ ৪টি নির্ধারিত ডেলিভারি চালায়। স্বয়ংক্রিয় প্রতিবেদন ও পুনঃচেষ্টার জন্য বাহ্যিক শিডিউলার প্রয়োজন।')}</p></div>
    </section>
    {mode === 'settings' ? <div className="grid gap-6 p-5 lg:grid-cols-[1.35fr_1fr]">
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); void action(() => send({ action: 'save', ...settings, recipients: recipients.split(/[,\n]/).map(s => s.trim()).filter(Boolean), ...(totp ? { totp } : {}) }), tr('Settings saved.', 'সেটিংস সংরক্ষিত হয়েছে।'), true); }}>
        {initial && <p className="text-xs font-semibold text-muted">{tr('Saving for the first time replaces legacy automatic order emails with the queued system. Configure a scheduler first.', 'প্রথমবার সংরক্ষণ করলে পুরোনো স্বয়ংক্রিয় অর্ডার ইমেইলের বদলে নতুন সারি ব্যবহৃত হবে। আগে শিডিউলার কনফিগার করুন।')}</p>}
        <label className="flex items-center gap-2 font-bold"><input type="checkbox" checked={settings.enabled} onChange={e => setSettings({ ...settings, enabled: e.target.checked })} />{tr('Enable owner alerts', 'মালিকের সতর্কতা চালু করুন')}</label>
        <fieldset className="flex flex-wrap gap-4 rounded-lg border border-border px-3 py-2"><legend className="px-1 font-semibold">{tr('Channels', 'চ্যানেল')}</legend>
          {Object.entries({ inApp: tr('In-app inbox', 'অ্যাপের ইনবক্স'), push: tr('Browser push', 'ব্রাউজার পুশ'), email: tr('Resend email', 'Resend ইমেইল') }).map(([raw, label]) => {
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
        <div className="space-y-2 border-t border-border pt-4"><h3 className="flex items-center gap-2 font-bold"><Mail size={15} aria-hidden />Resend</h3>
          <p className="text-xs text-muted">{view.ready.resend ? tr('API key configured', 'API কী সেট করা') : tr('Configure API key in the legacy card below', 'নিচের কার্ডে API কী কনফিগার করুন')} · {view.ready.webhook ? tr('Webhook secret configured', 'ওয়েবহুক সিক্রেট সেট করা') : tr('No delivery webhook configured', 'ডেলিভারি ওয়েবহুক সেট করা নেই')}</p>
          <button className={button} disabled={busy || initial || !view.ready.resend || !view.settings.ownerEmail || !view.settings.fromEmail} onClick={() => void action(() => send({ action: 'test_email' }), queued)}>{tr('Queue test email to owner', 'মালিকের পরীক্ষামূলক ইমেইল সারিতে দিন')}</button>
        </div>
      </aside>
    </div> : <div className="space-y-3 p-5">
      <div className="flex flex-wrap justify-between gap-2"><p className="max-w-xl text-xs text-muted">{tr('Provider acceptance is not proof of delivery. Push has no receipt confirmation. Last scheduler run:', 'প্রদানকারী গ্রহণ করলেই ডেলিভারি নিশ্চিত নয়। পুশে প্রাপ্তির রসিদ নেই। শিডিউলার শেষ চলেছে:')} {view.lastRunAt ? new Date(view.lastRunAt).toLocaleString() : '—'}</p><button className={button} disabled={busy} onClick={() => void action(async () => {}, tr('History refreshed.', 'ইতিহাস রিফ্রেশ হয়েছে।'))}>{tr('Refresh', 'রিফ্রেশ')}</button></div>
      {!view.history.length ? <p>{tr('No deliveries yet.', 'এখনও কোনো ডেলিভারি নেই।')}</p> : <ul className="divide-y divide-border">{view.history.map(entry => <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs">
        <div><p className="font-semibold text-ink">{entry.event === 'test' ? tr('Test notification', 'পরীক্ষামূলক নোটিফিকেশন') : ownerEvents[entry.event][bn ? 1 : 0]} · {entry.channel}</p><p className="text-muted">{entry.target} · {new Date(entry.at).toLocaleString()} · {tr('Attempts', 'চেষ্টা')}: {entry.attempts}{entry.code ? ` · ${entry.code}` : ''}</p></div>
        <span className="rounded bg-canvas px-2 py-1 font-semibold text-ink">{bn ? deliveryNames[entry.status] : entry.status === 'accepted' ? 'Provider accepted' : entry.status}</span>
        {entry.retryable && <button className={button} disabled={busy} onClick={() => void action(() => send({ action: 'retry', id: entry.id }), queued)}>{tr('Retry sooner', 'দ্রুত পুনরায় চেষ্টা')}</button>}
      </li>)}</ul>}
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