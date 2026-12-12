'use client';
import * as React from 'react';
import { adminFetch } from '@/lib/admin/admin-fetch';

interface Message { id: string; status: string; createdAt: string; updatedAt: string }
interface GatewayData { configured: boolean; configuredAt: string | null; stopped: boolean; workerEnabled: boolean; backgroundEnabled: boolean; automaticEnabled: boolean; messages: Message[] }

/** Super-admin UI only; all credentials and queue validation are enforced on the server. */
export function SmsGatewayPanel({ locale, mode = 'operations' }: { locale: 'bn' | 'en'; mode?: 'operations' | 'credentials' }) {
  const bn = locale === 'bn';
  const t = (b: string, e: string) => bn ? b : e;
  const [data, setData] = React.useState<GatewayData | null>(null);
  const [username, setUsername] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [text, setText] = React.useState('');
  const [evidence, setEvidence] = React.useState('');
  const [consent, setConsent] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState('');
  const requestKey = React.useRef<string | null>(null);
  const load = React.useCallback(async () => {
    const response = await adminFetch('/api/admin/sms-gateway', { cache: 'no-store' });
    if (!response.ok) throw new Error('load_failed');
    setData(await response.json() as GatewayData);
  }, []);
  React.useEffect(() => { void load().catch(() => setNotice(bn ? 'Gateway অবস্থা পাওয়া যায়নি।' : 'Could not load gateway status.')); }, [load, bn]);
  async function action(body: Record<string, unknown>): Promise<boolean> {
    setBusy(true); setNotice('');
    try {
      const response = await adminFetch('/api/admin/sms-gateway', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const result = await response.json() as GatewayData & { success?: boolean; code?: string };
      if (!response.ok || !result.success) {
        setNotice(t(`অনুরোধ সফল হয়নি (${result.code || response.status})।`, `Request failed (${result.code || response.status}).`));
        return false;
      }
      setData(result); return true;
    } catch { setNotice(t('নেটওয়ার্ক ত্রুটি। একই অনুরোধ আবার চেষ্টা করলে আগের ID ব্যবহার হবে।', 'Network error. Retrying uses the same request ID.')); return false; }
    finally { setBusy(false); }
  }
  async function sendQueued(id: string) {
    if (!window.confirm(t('SIM থেকে এই SMS পাঠানোর অনুরোধ করবেন?', 'Send this SMS from the connected SIM?'))) return;
    setBusy(true); setNotice('');
    try {
      const response = await adminFetch('/api/admin/sms-gateway/dispatch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
      const result = await response.json() as { success?: boolean; code?: string; message?: Message };
      if (!response.ok || !result.success) setNotice(t(`ফল নিশ্চিত নয় বা পাঠানো যায়নি (${result.code || response.status}); পুনরায় পাঠানোর আগে অবস্থা যাচাই করুন।`, `Unable to confirm send (${result.code || response.status}); check status before retrying.`));
      else setNotice(t(`Gateway অবস্থা: ${result.message?.status}। গ্রহণ করা মানে পৌঁছানো নয়।`, `Gateway status: ${result.message?.status}. Acceptance is not delivery.`));
      await load();
    } catch { setNotice(t('ফল নিশ্চিত নয়। আবার পাঠানোর আগে যাচাই করুন।', 'Outcome unknown. Check status before retrying.')); }
    finally { setBusy(false); }
  }
  async function refreshStatus(id: string) {
    setBusy(true); setNotice('');
    try {
      const response = await adminFetch('/api/admin/sms-gateway/status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
      const result = await response.json() as { success?: boolean; code?: string; message?: Message };
      setNotice(response.ok && result.success ? t(`Gateway অবস্থা: ${result.message?.status}`, `Gateway status: ${result.message?.status}`) : t(`অবস্থা নিশ্চিত নয় (${result.code || response.status})।`, `Status could not be confirmed (${result.code || response.status}).`));
      await load();
    } catch { setNotice(t('অবস্থা জানা যায়নি।', 'Could not determine status.')); }
    finally { setBusy(false); }
  }
  const field = 'w-full min-h-[44px] rounded border border-border bg-surface px-3 py-2 text-ink';
  return <section className="rounded border border-border bg-bg p-4 space-y-4" aria-label="Android SMS Gateway">
    <div className="space-y-1"><h2 className="font-bold text-ink">{mode === 'credentials' ? 'Android SIM · Cloud credentials' : 'Android SIM SMS Gateway'}</h2>
      <p className="text-sm text-muted">{t('ব্যাকগ্রাউন্ড worker চালু থাকলে queued SMS পর্যায়ক্রমে পাঠানোর চেষ্টা হবে। অর্ডার-স্ট্যাটাস স্বয়ংক্রিয় SMS নিচেই চালু/বন্ধ করুন।', 'If enabled, the background worker attempts queued SMS. Enable or disable automatic order-status SMS below.')}</p>
      <p className="text-xs text-muted">{t('অ্যাপের Cloud credentials শুধু এখানে দিন, চ্যাটে নয়। Cloud relay গ্রাহকের নম্বর ও মেসেজ দেখতে পারে; end-to-end encryption এখনো চালু নয়।', 'Enter Cloud credentials here, never in chat. The cloud relay can see recipient and message; end-to-end encryption is not implemented.')}</p>
      <a className="text-sm underline" href="https://github.com/capcom6/android-sms-gateway" target="_blank" rel="noopener noreferrer">{t('অফিসিয়াল Android অ্যাপ', 'Official Android app')} ↗</a>
    </div>
    {notice && <p role="status" className="text-sm text-ink">{notice}</p>}
    <p className="text-sm">{t('Credentials', 'Credentials')}: {data?.configured ? t('সংরক্ষিত', 'Stored') : t('সংরক্ষিত নয়', 'Not stored')} · {data?.stopped ? t('কিল সুইচ চালু', 'Kill switch active') : t('কিল সুইচ বন্ধ', 'Kill switch off')}</p>
    {mode === 'credentials' && <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); void action({ action: 'save_credentials', username, password }).then((ok) => { if (ok) { setUsername(''); setPassword(''); setNotice(t('Credentials সংরক্ষিত।', 'Credentials saved.')); } }); }}>
      <label className="block text-xs">{t('Cloud username', 'Cloud username')}<input className={field} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" required maxLength={128} /></label>
      <label className="block text-xs">{t('Cloud password', 'Cloud password')}<input type="password" className={field} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required maxLength={512} /></label>
      <div className="flex gap-2 flex-wrap"><button disabled={busy} className="min-h-[44px] rounded border border-border px-4" type="submit">{t('সংরক্ষণ', 'Save')}</button><button disabled={busy || !data?.configured} className="min-h-[44px] rounded border border-border px-4" type="button" onClick={() => void action({ action: 'revoke_credentials' })}>{t('সংযোগ প্রত্যাহার', 'Revoke')}</button></div>
    </form>}
    {mode === 'operations' && <>
    <div className="border-t border-border pt-3 space-y-2"><p className="text-sm">{t('ব্যাকগ্রাউন্ড worker', 'Background worker')}: {data?.backgroundEnabled ? t('চালু', 'Enabled') : t('বন্ধ', 'Disabled')}</p><p className="text-xs text-muted">{t('সক্রিয় করলে নির্ধারিত scheduler চলার সময় queued মেসেজ SIM থেকে পাঠানোর চেষ্টা হবে; প্রতিবার একটি। ডিফল্ট সূচি দিনে একবার (২০:০৫ UTC)। বন্ধ করলে শুরু না হওয়া মেসেজ বন্ধ থাকবে।', 'When enabled, the scheduler attempts one queued message per run. The default schedule is daily at 20:05 UTC. Disabling stops messages not yet claimed.')}</p><button type="button" className="min-h-[44px] rounded border border-border px-4" disabled={busy || (!data?.backgroundEnabled && (!data?.configured || data?.stopped))} onClick={() => { const enabled = !data?.backgroundEnabled; if (enabled && !window.confirm(t('সম্মতি-নথিভুক্ত queued SMS ব্যাকগ্রাউন্ডে পাঠানো চালু করবেন?', 'Enable background sending of consent-attested queued SMS?'))) return; void action({ action: 'set_background', enabled }); }}>{data?.backgroundEnabled ? t('বন্ধ করুন', 'Disable') : t('চালু করুন', 'Enable')}</button></div>
    <div className="border-t border-border pt-3 space-y-2"><p className="text-sm">{t('অর্ডার-স্ট্যাটাস স্বয়ংক্রিয় SMS', 'Order-status SMS automation')}: {data?.automaticEnabled ? t('চালু', 'Enabled') : t('বন্ধ', 'Disabled')}</p><p className="text-xs text-muted">{t('এটি Super Admin-এর স্পষ্ট সিদ্ধান্ত; ফোন নম্বর থাকা অর্ডারের স্ট্যাটাস পরিবর্তনে ট্রানজেকশনাল SMS-এর চেষ্টা হবে। ডেলিভারি নিশ্চিত নয়।', 'Enabling is an explicit Super Admin decision; status changes on orders with phone numbers attempt a transactional SMS. Delivery is not guaranteed.')}</p><button type="button" className="min-h-[44px] rounded border border-border px-4" disabled={busy || (!data?.automaticEnabled && (!data?.configured || data?.stopped))} onClick={() => { const enabled = !data?.automaticEnabled; if (enabled && !window.confirm(t('ফোন নম্বর থাকা সব অর্ডারের স্ট্যাটাস পরিবর্তনে SMS পাঠানোর চেষ্টা চালু করবেন?', 'Enable SMS attempts for status changes on every order with a phone number?'))) return; void action({ action: 'set_status_auto', enabled }); }}>{data?.automaticEnabled ? t('বন্ধ করুন', 'Disable') : t('চালু করুন', 'Enable')}</button></div>
    <form className="space-y-2 border-t border-border pt-3" onSubmit={(event) => { event.preventDefault(); if (!requestKey.current) requestKey.current = crypto.randomUUID(); void action({ action: 'queue', idempotencyKey: requestKey.current, phone, text, consentConfirmed: consent, consentEvidence: evidence }).then((ok) => { if (ok) { requestKey.current = null; setText(''); setEvidence(''); setConsent(false); setNotice(t('Queue-তে সংরক্ষিত; পাঠানো হয়নি।', 'Queued; not sent.')); } }); }}>
      <h3 className="font-semibold text-sm">{t('ম্যানুয়াল SMS queue', 'Manual SMS queue')}</h3>
      <label className="block text-xs">{t('প্রাপকের নম্বর (+880...)', 'Recipient (+880...)')}<input className={field} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+8801XXXXXXXXX" required pattern={"\\+8801[3-9][0-9]{8}"} /></label>
      <label className="block text-xs">{t('মেসেজ', 'Message')}<textarea className={field} value={text} onChange={(e) => setText(e.target.value)} maxLength={1200} required /></label>
      <label className="block text-xs">{t('সম্মতির প্রমাণ / উৎস', 'Consent evidence / source')}<input className={field} value={evidence} onChange={(e) => setEvidence(e.target.value)} minLength={5} maxLength={300} required /></label>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} required />{t('প্রাপকের সম্মতি আছে বলে নিশ্চিত করছি।', 'I confirm recipient consent.')}</label>
      <button type="submit" disabled={busy || !consent || data?.stopped} className="min-h-[44px] rounded border border-border px-4">{t('Queue-তে রাখুন', 'Queue message')}</button>
    </form>
    <div className="border-t border-border pt-3 space-y-2"><h3 className="font-semibold text-sm">{t('Queue ইতিহাস', 'Queue history')}</h3>
      {!data?.messages.length && <p className="text-xs text-muted">{t('কোনো রেকর্ড নেই।', 'No records.')}</p>}
      <ul className="space-y-1">{data?.messages.map((m) => <li key={m.id} className="flex flex-wrap gap-2 items-center text-xs"><span className="break-all">{m.id}</span><strong>{m.status}</strong><span>{m.createdAt}</span>{['accepted', 'sent', 'unknown', 'dispatching'].includes(m.status) && <button type="button" disabled={busy || !data?.configured} className="min-h-[44px] px-3 border border-border rounded" onClick={() => void refreshStatus(m.id)}>{t('অবস্থা যাচাই', 'Check status')}</button>}{m.status === 'queued' && <><button type="button" disabled={busy || !data?.configured || data?.stopped} className="min-h-[44px] px-3 border border-border rounded" onClick={() => void sendQueued(m.id)}>{t('পাঠান', 'Send')}</button><button type="button" disabled={busy} className="min-h-[44px] px-3 border border-border rounded" onClick={() => void action({ action: 'cancel', id: m.id })}>{t('বাতিল', 'Cancel')}</button></>}</li>)}</ul>
    </div></>}
  </section>;
}
