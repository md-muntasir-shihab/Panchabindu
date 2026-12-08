import * as React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Lock, MessageSquare, Send, ShieldCheck, Store } from 'lucide-react';
import { adminFetch } from '@/lib/admin/admin-fetch';
import { localizedFetch } from '@/lib/i18n/localized-fetch';
import { Skeleton } from '@/components/ui/primitives';

export interface VendorSupportTicketDTO {
  ticketId: string;
  vendorId?: string;
  subject: string;
  status: 'open' | 'closed';
  updatedAt: string;
  messages: Array<{
    messageId: string;
    sender: 'vendor' | 'admin';
    text: string;
    createdAt: string;
  }>;
}

export interface VendorLookupItem {
  vendorId: string;
  vendorCode: string;
  businessNameBn: string;
  businessNameEn?: string;
}

export function SupportPanel({
  locale,
  mode,
  vendors,
}: {
  locale: 'bn' | 'en';
  mode: 'vendor' | 'admin';
  vendors?: VendorLookupItem[];
}) {
  const t = React.useCallback((bn: string, en: string) => (locale === 'bn' ? bn : en), [locale]);
  const reduceMotion = useReducedMotion();
  const url = mode === 'vendor' ? '/api/vendor/support' : '/api/admin/vendor-support';
  const fetcher = React.useCallback(
    (input: RequestInfo | URL, init?: RequestInit) =>
      mode === 'admin' ? adminFetch(input, init) : localizedFetch(input, init, 'admin'),
    [mode]
  );
  const [tickets, setTickets] = React.useState<VendorSupportTicketDTO[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState('');
  const [subject, setSubject] = React.useState('');
  const [text, setText] = React.useState('');
  const [replies, setReplies] = React.useState<Record<string, string>>({});
  const [confirmCloseId, setConfirmCloseId] = React.useState<string | null>(null);

  const vendorMap = React.useMemo(() => {
    const map = new Map<string, VendorLookupItem>();
    for (const v of vendors ?? []) map.set(v.vendorId, v);
    return map;
  }, [vendors]);

  const counts = React.useMemo(() => {
    let open = 0;
    let awaitingVendorReply = 0;
    for (const ticket of tickets) {
      if (ticket.status === 'open') {
        open += 1;
        const last = ticket.messages[ticket.messages.length - 1];
        if (last && last.sender !== mode) awaitingVendorReply += 1;
      }
    }
    return { total: tickets.length, open, closed: tickets.length - open, awaitingReply: awaitingVendorReply };
  }, [tickets, mode]);

  const input =
    'block w-full min-h-[44px] rounded-[var(--radius-md)] border border-border bg-bg px-3 py-2 text-base md:text-sm text-ink focus:outline-none focus:border-ink';
  const textarea =
    'block w-full min-h-[88px] rounded-[var(--radius-md)] border border-border bg-bg px-3 py-2 text-base md:text-sm text-ink focus:outline-none focus:border-ink';
  const button =
    'min-h-[44px] rounded-[var(--radius-md)] border border-border px-3.5 text-xs font-semibold text-ink hover:bg-bg disabled:opacity-50 transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0';

  const mountedRef = React.useRef(true);
  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetcher(url, { cache: 'no-store' });
      const data = (await res.json()) as {
        success?: boolean;
        tickets?: VendorSupportTicketDTO[];
      };
      if (!res.ok || !data.success || !Array.isArray(data.tickets)) throw new Error();
      if (mountedRef.current) setTickets(data.tickets);
      return true;
    } catch {
      if (mountedRef.current) {
        setNotice(t('সহায়তার তালিকা লোড করা যায়নি।', 'Could not load support tickets.'));
      }
      return false;
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [fetcher, url, t]);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function send(body: Record<string, string>) {
    setBusy(true);
    setNotice('');
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (mode === 'vendor') {
        try {
          headers['x-csrf-token'] = window.sessionStorage.getItem('bg_vendor_csrf_token') || '';
        } catch {
          // Ignore restricted sessionStorage contexts.
        }
      }
      const res = await fetcher(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error();
      if (body.action === 'create') {
        setSubject('');
        setText('');
      }
      if (body.action === 'reply') {
        setReplies((old) => ({ ...old, [body.ticketId]: '' }));
      }
      if (body.action === 'close') {
        setConfirmCloseId(null);
      }
      if (await load()) setNotice(t('সংরক্ষণ করা হয়েছে।', 'Saved.'));
    } catch {
      setNotice(
        t(
          'সংরক্ষণ করা যায়নি। সেশন বা টিকিটের অবস্থা পরীক্ষা করে আবার চেষ্টা করুন।',
          'Could not save. Check your session or ticket status and try again.'
        )
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4 rounded-[var(--radius-md)] border border-border bg-surface p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
        <div>
          <h2 className="flex items-center gap-2 font-bold text-ink">
            <MessageSquare className="h-4 w-4 text-ink" aria-hidden="true" />
            <span>{t('ভেন্ডর সহায়তা কেন্দ্র', 'Vendor Support Desk')}</span>
          </h2>
          <p className="mt-1 text-xs text-muted">
            {t(
              'পাসওয়ার্ড, পরিচয়পত্র বা ব্যাংক তথ্য পাঠাবেন না। এটি সাধারণ সহায়তা; আনুষ্ঠানিক বিরোধ নিষ্পত্তি নয়।',
              'Do not send passwords, identity documents or bank details. This is general support, not a formal dispute process.'
            )}
          </p>
        </div>

        <p className="font-mono text-xs text-muted tabular-nums">
          {t('মোট', 'Total')}: <strong className="text-ink">{counts.total}</strong>
          {' · '}
          {t('খোলা', 'Open')}: <strong className="text-ink">{counts.open}</strong>
          {counts.awaitingReply > 0 ? (
            <>
              {' · '}
              <span className="font-semibold text-warning">
                {t('নতুন উত্তর', 'New reply')}: {counts.awaitingReply}
              </span>
            </>
          ) : null}
        </p>
      </div>

      {mode === 'vendor' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const cleanSubject = subject.trim();
            const cleanText = text.trim();
            if (cleanSubject.length < 3 || cleanText.length < 3) {
              setNotice(t('বিষয় ও বার্তায় কমপক্ষে ৩ অক্ষর লিখুন।', 'Subject and message must each be at least 3 characters.'));
              return;
            }
            void send({ action: 'create', subject: cleanSubject, text: cleanText });
          }}
          className="space-y-3 rounded-[var(--radius-md)] border border-border bg-bg p-3.5"
        >
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-ink">
              <label htmlFor="support-ticket-subject">{t('বিষয়', 'Subject')}</label>
              <span className="font-mono text-[11px] text-muted tabular-nums">{subject.length}/160</span>
            </div>
            <input
              id="support-ticket-subject"
              required
              minLength={3}
              maxLength={160}
              className={`${input} bg-surface`}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder={t('যেমন: পেআউট বা চালান সংক্রান্ত প্রশ্ন', 'e.g. Question about payout or challan')}
            />
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-ink">
              <label htmlFor="support-ticket-message">{t('বার্তা', 'Message')}</label>
              <span className="font-mono text-[11px] text-muted tabular-nums">{text.length}/2000</span>
            </div>
            <textarea
              id="support-ticket-message"
              required
              minLength={3}
              maxLength={2000}
              rows={3}
              className={`${textarea} bg-surface`}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t('বিস্তারিত লিখুন যাতে দ্রুত সমাধান করা যায়...', 'Describe clearly for quick resolution...')}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="submit"
              className="min-h-[44px] rounded-[var(--radius-md)] bg-ink px-4 text-xs font-semibold text-bg hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
              disabled={busy}
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('টিকিট তৈরি করুন', 'Create ticket')}</span>
            </button>
            <span className="text-xs text-muted">
              {t('একসাথে সর্বোচ্চ ২০টি খোলা টিকিট।', 'At most 20 open tickets at a time.')}
            </span>
          </div>
        </form>
      )}

      {notice && (
        <p role="status" className="text-xs font-medium text-ink border border-border rounded-[var(--radius-md)] bg-bg px-3 py-2.5">
          {notice}
        </p>
      )}

      {loading ? (
        <div className="space-y-2" aria-busy="true" aria-label={t('লোড হচ্ছে…', 'Loading…')}>
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : tickets.length === 0 ? (
        <p className="rounded-[var(--radius-md)] border border-border bg-bg px-4 py-6 text-center text-xs text-muted">
          {t('কোনো সাপোর্ট টিকিট নেই।', 'No support tickets yet.')}
        </p>
      ) : (
        <ul className="space-y-3">
          {tickets.map((ticket, index) => {
            const vendorInfo = ticket.vendorId ? vendorMap.get(ticket.vendorId) : undefined;
            const lastMsg = ticket.messages[ticket.messages.length - 1];
            const hasNewResponse = ticket.status === 'open' && lastMsg && lastMsg.sender !== mode;

            return (
              <motion.li
                key={ticket.ticketId}
                initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={reduceMotion ? { duration: 0 } : { duration: 0.2, delay: Math.min(index * 0.03, 0.15) }}
                className="space-y-3 rounded-[var(--radius-md)] border border-border bg-bg p-3.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/70 pb-2.5">
                  <div className="min-w-0 space-y-0.5">
                    <h3 className="font-bold text-ink break-words">{ticket.subject}</h3>
                    {mode === 'admin' && (
                      <p className="text-xs text-muted">
                        {vendorInfo
                          ? `${locale === 'bn' ? vendorInfo.businessNameBn : vendorInfo.businessNameEn || vendorInfo.businessNameBn} · ${vendorInfo.vendorCode}`
                          : `${t('ভেন্ডর ID', 'Vendor ID')}: ${ticket.vendorId ?? '—'}`}
                      </p>
                    )}
                  </div>
                  <div className="text-right text-xs font-mono tabular-nums text-muted">
                    <span className={ticket.status === 'open' ? (hasNewResponse ? 'font-bold text-warning' : 'font-semibold text-success') : 'text-muted'}>
                      {ticket.status === 'closed'
                        ? t('বন্ধ', 'Closed')
                        : hasNewResponse
                        ? t('নতুন উত্তর এসেছে', 'New reply')
                        : t('খোলা', 'Open')}
                    </span>
                    {' · '}
                    <span>{ticket.messages.length} {t('বার্তা', 'msgs')}</span>
                    {' · '}
                    <span>{new Date(ticket.updatedAt).toLocaleString(locale === 'bn' ? 'bn-BD' : 'en-GB')}</span>
                  </div>
                </div>

                <ol className="space-y-2">
                  {ticket.messages.map((message) => {
                    const isAdminMsg = message.sender === 'admin';
                    return (
                      <li
                        key={message.messageId}
                        className={`rounded-[var(--radius-sm)] border p-3 text-xs ${
                          isAdminMsg
                            ? 'border-ink/25 bg-surface ml-0 sm:ml-4'
                            : 'border-border bg-bg mr-0 sm:mr-4'
                        }`}
                      >
                        <div className="mb-1 flex items-center justify-between gap-2 text-muted">
                          <strong className="inline-flex items-center gap-1.5 text-ink">
                            {isAdminMsg ? (
                              <ShieldCheck className="h-3.5 w-3.5 text-ink" aria-hidden="true" />
                            ) : (
                              <Store className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                            )}
                            {isAdminMsg ? t('অ্যাডমিন টিম', 'Admin Team') : t('ভেন্ডর', 'Vendor')}
                          </strong>
                          <span className="font-mono text-[11px] tabular-nums">
                            {new Date(message.createdAt).toLocaleString(locale === 'bn' ? 'bn-BD' : 'en-GB')}
                          </span>
                        </div>
                        <p className="whitespace-pre-wrap break-words text-ink leading-relaxed">{message.text}</p>
                      </li>
                    );
                  })}
                </ol>

                {ticket.status === 'closed' ? (
                  <p className="flex items-center gap-1.5 text-xs text-muted pt-1">
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('এই টিকিটটি বন্ধ ও আর্কাইভ করা হয়েছে।', 'This ticket is closed and archived.')}
                  </p>
                ) : (
                  <div className="space-y-2 border-t border-border/70 pt-2.5">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const replyText = (replies[ticket.ticketId] || '').trim();
                        if (!replyText) return;
                        void send({
                          action: 'reply',
                          ticketId: ticket.ticketId,
                          text: replyText,
                        });
                      }}
                      className="space-y-2"
                    >
                      <label className="block text-xs font-medium text-ink">
                        {t('উত্তর লিখুন', 'Reply')}
                        <textarea
                          className={`${textarea} mt-1 bg-surface`}
                          required
                          rows={2}
                          maxLength={2000}
                          value={replies[ticket.ticketId] || ''}
                          onChange={(e) =>
                            setReplies((old) => ({ ...old, [ticket.ticketId]: e.target.value }))
                          }
                          placeholder={t('আপনার উত্তর লিখুন...', 'Write your reply...')}
                        />
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="submit"
                          className={button}
                          disabled={busy || ticket.messages.length >= 100 || !(replies[ticket.ticketId] || '').trim()}
                        >
                          <Send className="h-3.5 w-3.5" aria-hidden="true" />
                          {t('উত্তর পাঠান', 'Send reply')}
                        </button>
                        {mode === 'admin' &&
                          (confirmCloseId === ticket.ticketId ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                className="min-h-[44px] rounded-[var(--radius-md)] border border-danger bg-danger/10 px-3 text-xs font-semibold text-danger whitespace-nowrap"
                                disabled={busy}
                                onClick={() =>
                                  void send({ action: 'close', ticketId: ticket.ticketId })
                                }
                              >
                                {t('হ্যাঁ, বন্ধ করুন', 'Confirm close')}
                              </button>
                              <button
                                type="button"
                                className={button}
                                disabled={busy}
                                onClick={() => setConfirmCloseId(null)}
                              >
                                {t('বাতিল', 'Cancel')}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className={button}
                              disabled={busy}
                              onClick={() => setConfirmCloseId(ticket.ticketId)}
                            >
                              {t('টিকিট বন্ধ করুন', 'Close ticket')}
                            </button>
                          ))}
                      </div>
                    </form>
                    {ticket.messages.length >= 100 && (
                      <p className="text-xs text-muted">
                        {t(
                          'বার্তার সীমা পূর্ণ; প্রয়োজন হলে নতুন টিকিট তৈরি করুন।',
                          'Message limit reached; create a new ticket if needed.'
                        )}
                      </p>
                    )}
                  </div>
                )}
              </motion.li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

