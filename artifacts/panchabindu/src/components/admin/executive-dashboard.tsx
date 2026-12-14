import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, ArrowUpRight, CalendarDays, CheckCircle2, ClipboardList, RefreshCw, Scale, ShieldAlert } from 'lucide-react';
import { DashboardCommandOverview } from './dashboard-command-overview';
import type { ExecutiveAlert, ExecutiveAuditEvent, ExecutiveFindingStatus, ExecutiveModule, ExecutiveRange, ExecutiveResponse } from '../../../../../lib/executive-contract';
import { adminFetch } from '@/lib/admin/admin-fetch';
import { formatPoishaToBdt } from '@/lib/money';
import type { DashboardDestination } from './admin-command-dashboard';
import { alertCopy, checks, layers, ranges, states, type Copy } from './executive-copy';

const panes = { overview: ['সারাংশ', 'Overview'], briefing: ['ব্যবসায়িক ব্রিফিং', 'Executive briefing'], reconciliation: ['হিসাব মিল', 'Reconciliation'], alerts: ['সতর্কতা', 'Alerts'] } as const;
const severity = { critical: ['জরুরি', 'Critical'], high: ['উচ্চ', 'High'], medium: ['মাঝারি', 'Medium'], low: ['কম', 'Low'] } as const;
const actions = { capture: ['হিসাবের স্ন্যাপশট', 'Captured reconciliation'], acknowledge: ['স্বীকার করা হয়েছে', 'Acknowledged'], assign: ['দায়িত্ব দেওয়া হয়েছে', 'Assigned'], resolve: ['পর্যালোচনা বন্ধ হয়েছে', 'Review closed'] } as const;
const panel = 'min-w-0 rounded-2xl border border-border bg-surface p-4 shadow-[var(--shadow-xs)] sm:p-5';
const control = 'inline-flex min-h-11 min-w-0 max-w-full items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-sm font-semibold text-ink transition-colors hover:bg-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-50';
const small = 'text-sm leading-relaxed text-muted';
const paneIcons = { overview: Activity, briefing: ClipboardList, reconciliation: Scale, alerts: ShieldAlert } as const;
const severityTone = { critical: 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200', high: 'border-orange-300 bg-orange-50 text-orange-800 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-200', medium: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200', low: 'border-border bg-bg text-muted' } as const;
const findingTone: Record<ExecutiveFindingStatus, string> = { matched: 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200', unmatched: 'border-orange-300 bg-orange-50 text-orange-800 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-200', missing_ledger: 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200', duplicate: 'border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-900 dark:bg-violet-950/40 dark:text-violet-200', amount_mismatch: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200', unsettled: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200', unverified: 'border-border bg-bg text-muted', unbalanced: 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200' };
const metricCard = 'min-w-0 rounded-xl border border-border bg-bg p-3.5';

export default function ExecutiveDashboard({ locale, userId, requiresTotp, onOpen, onRefreshWorkspace, children }: { locale: 'bn' | 'en'; userId: string; requiresTotp: boolean; onOpen: (target: DashboardDestination) => void; onRefreshWorkspace?: () => Promise<unknown>; children?: React.ReactNode }) {
  const t = (bn: string, en: string) => locale === 'bn' ? bn : en;
  const label = (copy: Copy) => t(...copy);
  const lang = locale === 'bn' ? 'bn-BD' : 'en-BD';
  const unavailable = t('তথ্য নেই', 'Unavailable');
  const number = (v: number | null) => v === null ? unavailable : v.toLocaleString(lang);
  const bdt = (v: number | null) => v === null ? unavailable : formatPoishaToBdt(v, locale);
  const timestamp = (v: string) => new Date(v).toLocaleString(lang, { timeZone: 'Asia/Dhaka', dateStyle: 'medium', timeStyle: 'short' });
  const [pane, setPane] = React.useState<keyof typeof panes>('overview');
  const [range, setRange] = React.useState<ExecutiveRange>('7');
  const [start, setStart] = React.useState('');
  const [end, setEnd] = React.useState('');
  const [custom, setCustom] = React.useState<{ start: string; end: string }>();
  const [filter, setFilter] = React.useState<ExecutiveFindingStatus | ''>('');
  const [page, setPage] = React.useState(1);
  const [posting, setPosting] = React.useState(false);
  const [feedback, setFeedback] = React.useState<'saved' | 'conflict' | 'failed' | 'denied' | 'limited'>();
  const queryClient = useQueryClient();
  const baseKey = ['executive-intelligence', userId];
  const query = useQuery({
    queryKey: [...baseKey, range, range === 'custom' ? custom : null, filter, page], enabled: range !== 'custom' || !!custom,
    staleTime: 60_000, gcTime: 0, refetchInterval: 120_000, refetchOnWindowFocus: false, retry: false,
    queryFn: async ({ signal }): Promise<ExecutiveResponse> => {
      const args = new URLSearchParams({ range, page: String(page) });
      if (filter) args.set('status', filter);
      if (range === 'custom' && custom) { args.set('start', custom.start); args.set('end', custom.end); }
      const response = await adminFetch(`/api/admin/executive?${args}`, { signal, cache: 'no-store' });
      if (!response.ok) throw new Error(String(response.status));
      return response.json();
    },
  });
  const data = query.error?.message === '403' ? undefined : query.data;
  const period = data?.period;
  const previous = data?.previous;
  const findingCounts = data?.reconciliation.counts;
  const findingCountTotal = findingCounts ? Object.values(findingCounts).reduce((sum, value) => sum + value, 0) : 0;
  const matchedCount = findingCounts?.matched ?? 0;
  const matchPercent = findingCountTotal > 0 ? Math.round((matchedCount / findingCountTotal) * 100) : 0;
  const updateRange = (value: ExecutiveRange) => {
    setRange(value);
    setCustom(undefined);
    setPage(1);
  };
  const module = (key: ExecutiveModule, date?: string) => {
    if (key === 'reconciliation') { setPane('reconciliation'); return; }
    if (key === 'orders') onOpen({ kind: 'orders', date, period: !date ? period?.dates : undefined });
    else if (key === 'finance') onOpen({ kind: 'finance', view: 'pnl' });
    else if (key === 'stock') onOpen({ kind: 'catalog', view: 'stock' });
    else if (key === 'payouts') onOpen({ kind: 'vendor_payouts', status: 'requested' });
    else if (key === 'payments') onOpen({ kind: 'queue', queue: 'VERIFY_BKASH_TRX' });
    else onOpen({ kind: 'executive_module', module: key });
  };
  const openAlertModule = (alert: ExecutiveAlert) => {
    if (alert.code === 'stock_out' || alert.code === 'stock_low') {
      onOpen({ kind: 'catalog', view: alert.code === 'stock_out' ? 'out_of_stock' : 'low_stock' });
      return;
    }
    module(alert.module);
  };
  const link = (text: string, navigate: () => void) => <button className={control} type="button" onClick={navigate}>{text}<ArrowUpRight className="size-4 shrink-0" aria-hidden="true" /></button>;
  const post = async (body: Record<string, string>) => {
    setPosting(true);
    setFeedback(undefined);
    try {
      const response = await adminFetch('/api/admin/executive', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      setFeedback(response.ok ? 'saved' : response.status === 409 ? 'conflict' : response.status === 403 ? 'denied' : response.status === 429 ? 'limited' : 'failed');
      if (response.ok || response.status === 409) await queryClient.invalidateQueries({ queryKey: baseKey });
      return response.ok;
    } catch { setFeedback('failed'); return false; }
    finally { setPosting(false); }
  };
  const evidence = (v: number | null, unit: ExecutiveAlert['unit']) => unit === 'poisha' ? bdt(v) : unit === 'bp' && v !== null ? (v / 10_000).toLocaleString(lang, { style: 'percent', maximumFractionDigits: 2 }) : number(v);
  const history = (events: ExecutiveAuditEvent[]) => events.length ? <ol className="divide-y divide-border">
    {events.map(e => <li key={e.id} className="space-y-1 py-3 text-sm [overflow-wrap:anywhere]">
      <p className="font-semibold">{label(actions[e.action])}{e.target in alertCopy ? ` · ${label(alertCopy[e.target as keyof typeof alertCopy].title)}` : ''}</p>
      <p className="text-muted">{e.actor} · <time dateTime={e.at}>{timestamp(e.at)}</time>{e.assignee && ` · ${e.assignee}`}</p>
      {e.note && <p>{e.note}</p>}{e.evidenceRef && <p>{t('প্রমাণের রেফারেন্স', 'Evidence reference')}: {e.evidenceRef}</p>}
      {e.counts && <p className="text-muted">{Object.entries(e.counts).map(([status, count]) => `${label(states[status as ExecutiveFindingStatus])}: ${number(count)}`).join(' · ')}</p>}
    </li>)}
  </ol> : <p className={small}>{t('এখনও কোনো ইতিহাস নেই।', 'No audit events yet.')}</p>;
  const cohortNote = t('অর্ডার তৈরির ঢাকা তারিখ ও বর্তমান স্ট্যাটাস অনুযায়ী। ডেলিভারির তারিখ বা সমন্বিত হিসাব নয়।', 'Uses Dhaka order placement date and current status, not delivery date or recognized ledger revenue.');
  const leaders = (rows: ExecutiveResponse['leaders']['products'], heading: string, target: ExecutiveModule) => <section className={panel}>
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{heading}</h3>{link(t('মডিউল খুলুন', 'Open module'), () => module(target))}</div>
    {rows.length ? <ol className="mt-2 divide-y divide-border">{rows.map(r => <li key={r.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><span className="min-w-0 break-words">{t(r.nameBn, r.nameEn)}</span><strong className="tabular-nums">{bdt(r.grossSalesPoisha)}</strong></li>)}</ol> : <p className={small}>{t('র‍্যাংকিংয়ের জন্য ডেলিভার্ড অর্ডার লাইন নেই।', 'No delivered order lines to rank for this period.')}</p>}
  </section>;

  return <section aria-label={t('ড্যাশবোর্ড', 'Dashboard')} className="unified-dashboard min-w-0 space-y-4 text-ink">
    <header className="relative overflow-hidden rounded-2xl border border-emerald-800 bg-[#0c3527] p-5 text-[#f1fff5] sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><p className="mb-2 text-[10px] font-semibold uppercase tracking-[.22em] text-[#b0e2c5]">Panchabindu · {t('এশিয়া/ঢাকা', 'Asia/Dhaka')}</p>
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('ড্যাশবোর্ড', 'Dashboard')}</h2>
          <p className="mt-1 text-sm text-[#bfe4ce]">{t('ব্যবসা, কার্যক্রম ও বিশ্লেষণ — এক নজরে।', 'Your business. Every signal. One command center.')}</p></div>
        <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#5d9776] bg-[#216841] px-4 py-2 text-sm font-semibold text-white hover:bg-[#2a7b4f] disabled:opacity-50" disabled={query.isFetching || (range === 'custom' && !custom)} onClick={() => { void query.refetch(); void onRefreshWorkspace?.(); }}><RefreshCw aria-hidden="true" className={`size-4 ${query.isFetching ? 'motion-safe:animate-spin' : ''}`} />{t('রিফ্রেশ', 'Refresh')}</button>
      </div>
      <p className="mt-3 text-[11px] text-[#bfe4ce]" role="status">{data ? <>{t('শেষ সফল আপডেট', 'Last successful refresh')}: <time dateTime={data.generatedAt}>{timestamp(data.generatedAt)}</time></> : query.isFetching ? t('প্রতিবেদন লোড হচ্ছে…', 'Loading report…') : null}</p>
    </header>
    <nav aria-label={t('বিশ্লেষণের বিভাগ', 'Intelligence sections')} className="flex gap-1 overflow-x-auto rounded-2xl border border-border bg-surface p-1.5 shadow-[var(--shadow-xs)]">
      {Object.entries(panes).map(([key, copy]) => {
        const Icon = paneIcons[key as keyof typeof panes];
        const selected = pane === key;
        const count = key === 'alerts' ? data?.alerts.length : key === 'reconciliation' ? data?.reconciliation.total : undefined;
        return <button type="button" key={key} className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${selected ? 'bg-[#0c3527] text-white shadow-sm' : 'text-muted hover:bg-bg hover:text-ink'}`} aria-label={label(copy)} aria-pressed={selected} onClick={() => { setPane(key as keyof typeof panes); setFeedback(undefined); }}>
          <Icon className="size-4" aria-hidden="true" />{label(copy)}{count !== undefined && <span aria-hidden="true" className={`rounded-full px-2 py-0.5 font-mono text-[10px] tabular-nums ${selected ? 'bg-white/15 text-white' : 'bg-bg text-muted'}`}>{number(count)}</span>}
        </button>;
      })}
    </nav>
    <section aria-label={t('ড্যাশবোর্ড রিপোর্ট নিয়ন্ত্রণ', 'Dashboard reporting controls')} className={`${panel} flex flex-wrap items-center justify-between gap-4`}>
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700/10 text-emerald-800 dark:text-emerald-300"><CalendarDays className="size-5" aria-hidden="true" /></span>
        <div><p className="text-sm font-semibold text-ink">{t('সময়সীমা ও তুলনা', 'Reporting window')}</p>
          <p className="mt-0.5 text-xs text-muted">{period && previous ? <><bdi>{period.dates.start} → {period.dates.end}</bdi> · {t('আগের সময়', 'Previous')}: <bdi>{previous.dates.start} → {previous.dates.end}</bdi></> : t('রিপোর্টের সময়সীমা নির্বাচন করুন।', 'Choose a reporting window.')}</p>
        </div>
      </div>
      <div className="flex min-w-0 flex-wrap items-end gap-3">
        <div role="group" aria-label={t('দ্রুত সময়সীমা', 'Quick date ranges')} className="flex flex-wrap gap-1 rounded-xl border border-border bg-bg p-1">
          {(['today', '7', '30'] as const).map(key => <button key={key} type="button" className={`min-h-10 rounded-lg px-3 text-sm font-semibold transition-colors ${range === key ? 'bg-[#0c3527] text-white shadow-sm' : 'text-muted hover:bg-surface hover:text-ink'}`} aria-pressed={range === key} onClick={() => updateRange(key)}>{label(ranges[key])}</button>)}
        </div>
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted">{t('আরও সময়সীমা', 'More ranges')}
          <select aria-label={t('প্রতিবেদনের সময়সীমা', 'Report period')} className={control} value={range} onChange={e => updateRange(e.target.value as ExecutiveRange)}>
            {(['today', 'yesterday', '7', '30', '90', 'custom'] as const).map(key => <option key={key} value={key}>{label(ranges[key])}</option>)}
          </select>
        </label>
        {range === 'custom' && <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); setCustom({ start, end }); setPage(1); }}>
          <label className="grid gap-1 text-xs font-semibold">{t('শুরু', 'From')}<input required className={control} type="date" value={start} onChange={e => setStart(e.target.value)} /></label>
          <label className="grid gap-1 text-xs font-semibold">{t('শেষ', 'To')}<input required className={control} type="date" min={start || undefined} value={end} onChange={e => setEnd(e.target.value)} /></label>
          <button className={`${control} bg-[#0c3527] text-white hover:bg-emerald-900`} type="submit">{t('প্রয়োগ করুন', 'Apply range')}</button>
        </form>}
        {period && period.dates.end === data?.today.dates.end && <p className="max-w-48 text-xs leading-relaxed text-muted">{t('আজকের দিন এখনও সম্পূর্ণ হয়নি।', 'Today is partial.')}</p>}
      </div>
    </section>
    {query.isError && <div role="alert" className={`${panel} flex flex-wrap items-center justify-between gap-3 border-rose-300 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/30`}><div><p className="font-semibold text-rose-900 dark:text-rose-100">{t('রিপোর্ট হালনাগাদ করা যায়নি', 'Report could not be refreshed')}</p><p className="mt-1 text-sm text-rose-800 dark:text-rose-200">{query.error.message === '400' ? t('সর্বোচ্চ ৯০ দিনের বৈধ অতীত বা বর্তমান সময়সীমা নির্বাচন করুন।', 'Choose a valid date range of up to 90 days ending today or earlier.') : t('সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।', 'Check the connection and try again.')}</p></div><button type="button" className={control} disabled={query.isFetching} onClick={() => void query.refetch()}><RefreshCw className={`size-4 ${query.isFetching ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />{t('আবার চেষ্টা করুন', 'Retry')}</button></div>}
    {feedback && <p role="status" className={panel}>{feedback === 'saved' ? t('অডিট লগে নথিভুক্ত হয়েছে।', 'Recorded in the audit log.') : feedback === 'conflict' ? t('প্রমাণ বা পর্যালোচনার অবস্থা বদলেছে।', 'Current evidence or review status changed.') : feedback === 'limited' ? t('আরেকটি স্ন্যাপশটের আগে এক মিনিট অপেক্ষা করুন।', 'Wait one minute before capturing another snapshot.') : feedback === 'denied' ? t('অনুমতি বা যাচাই ব্যর্থ হয়েছে।', 'Authorization or verification failed.') : t('পরিবর্তন সংরক্ষণ করা যায়নি।', 'Could not save the review action.')}</p>}
    {!data && query.isFetching && <div role="status" className="grid grid-cols-2 gap-3 lg:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <div key={i} className="h-28 rounded-xl border border-border bg-surface motion-safe:animate-pulse" />)}<span className="sr-only">{t('ড্যাশবোর্ড লোড হচ্ছে', 'Loading dashboard')}</span></div>}

    {data && pane === 'overview' && <DashboardCommandOverview data={data} locale={locale} open={module} inspect={setPane} order={orderNo => onOpen({ kind: 'order_record', orderNo })} />}

    {data && pane === 'briefing' && <div className="space-y-4">
      <section className={`${panel} overflow-hidden`}>
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700/10 text-emerald-800 dark:text-emerald-300"><ClipboardList className="size-5" aria-hidden="true" /></span>
            <div><p className="font-mono text-[10px] font-semibold uppercase tracking-[.16em] text-muted">{t('মালিকের দৈনিক সারাংশ', 'Owner briefing')}</p>
              <h3 className="mt-1 font-display text-xl font-semibold text-ink">{t('দৈনিক ব্যবসায়িক ব্রিফিং', 'Executive briefing')}</h3>
              <p className={`mt-1 ${small}`}>{cohortNote}</p>
            </div>
          </div>
          {link(t('ফাইন্যান্স খুলুন', 'Open finance'), () => module('finance'))}
        </div>
        <div className="mt-4 grid gap-3 xl:grid-cols-2">
          {[data.today, data.yesterday].map((p, index) => <article key={p.dates.start} className="min-w-0 rounded-2xl border border-border bg-bg p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-semibold text-ink">{index ? t('গতকাল', 'Yesterday') : t('আজ', 'Today')}</h4>
              <time className="rounded-full border border-border bg-surface px-2.5 py-1 font-mono text-xs text-muted" dateTime={p.dates.start}>{p.dates.start}</time>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {[
                [t('অর্ডার', 'Orders'), number(p.orders)],
                [t('ডেলিভার্ড', 'Delivered'), number(p.delivered)],
                [t('নিশ্চিতকরণ বাকি', 'Pending confirmation'), number(p.pendingConfirmation)],
                [t('পণ্য বিক্রি', 'Item sales'), bdt(p.grossSalesPoisha)],
                [t('নথিভুক্ত খরচ', 'Recorded expenses'), bdt(p.expensesPoisha)],
                [t('আনুমানিক ফল', 'Estimated result'), bdt(p.profitEstimatePoisha)],
              ].map(([name, value], i) => <div key={name} className={`${metricCard} ${i === 5 ? 'border-emerald-700/20 bg-emerald-700/5' : ''}`}>
                <p className="text-xs text-muted">{name}</p><p className={`mt-1 break-words text-base font-bold tabular-nums ${i === 5 ? 'text-emerald-800 dark:text-emerald-300' : 'text-ink'}`}>{value}</p>
              </div>)}
            </div>
            <div className="mt-3">{link(t('এই দিনের অর্ডার খুলুন', 'Open this day’s orders'), () => module('orders', p.dates.start))}</div>
          </article>)}
        </div>
      </section>

      <section className={panel}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><p className="font-mono text-[10px] font-semibold uppercase tracking-[.16em] text-muted">{t('সময়কালভিত্তিক তুলনা', 'Period comparison')}</p>
            <h3 className="mt-1 font-display text-lg font-semibold">{t('নির্বাচিত সময় বনাম আগের সময়', 'Selected period vs preceding period')}</h3>
          </div>
          <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-muted"><bdi>{period?.dates.start} → {period?.dates.end}</bdi></span>{link(t('ভিজিটর অ্যানালিটিক্স', 'Open visitor analytics'), () => module('analytics'))}</div>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {[
            [t('ডেলিভার্ড পণ্য বিক্রি', 'Delivered item sales'), bdt(data.period.grossSalesPoisha), bdt(data.previous.grossSalesPoisha)],
            [t('নথিভুক্ত খরচ', 'Recorded expenses'), bdt(data.period.expensesPoisha), bdt(data.previous.expensesPoisha)],
            [t('দর্শক', 'Observed visitors'), number(data.period.visitors), number(data.previous.visitors)],
            [t('চিহ্নিত গ্রাহক', 'Identified customers'), number(data.period.identifiedCustomers), number(data.previous.identifiedCustomers)],
          ].map(([title, current, prior]) => <article key={title} className={metricCard}>
            <p className="text-xs text-muted">{title}</p><div className="mt-2 flex flex-wrap items-baseline justify-between gap-1"><strong className="text-lg tabular-nums text-ink">{current}</strong><span className="text-xs text-muted">{t('আগে', 'Prior')}: {prior}</span></div>
          </article>)}
        </div>
      </section>

      <section className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="font-mono text-[10px] font-semibold uppercase tracking-[.16em] text-muted">{t('ক্যাশ ও সেটেলমেন্ট', 'Cash & settlement')}</p><h3 className="mt-1 font-display text-lg font-semibold">{t('এখনকার দায় ও পাওনা', 'Current liabilities and receivables')}</h3></div>
          {link(t('পেআউট পর্যালোচনা', 'Review payouts'), () => module('payouts'))}
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {[
            [t('অপেক্ষমাণ', 'Pending'), bdt(data.balances.pendingPoisha)],
            [t('লকড', 'Locked'), bdt(data.balances.lockedPoisha)],
            [t('উত্তোলনযোগ্য', 'Withdrawable'), bdt(data.balances.availablePoisha)],
            [t('পেআউট হোল্ড', 'Payout holds'), bdt(data.balances.holdPoisha)],
            [t('পেআউট অনুরোধ', 'Pending payouts'), number(data.balances.pendingPayouts)],
            [t('কুরিয়ার পাওনা', 'Courier receivables'), bdt(data.balances.codReceivablePoisha)],
          ].map(([title, value]) => <div key={title} className={metricCard}><p className="text-xs text-muted">{title}</p><p className="mt-1 break-words font-semibold tabular-nums text-ink">{value}</p></div>)}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">{link(t('কুরিয়ার পাওনা খুলুন', 'Open courier receivables'), () => module('courier'))}{link(t('হিসাব মিল দেখুন', 'Review reconciliation'), () => setPane('reconciliation'))}</div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">{leaders(data.leaders.products, t('শীর্ষ পণ্য', 'Top products'), 'stock')}{leaders(data.leaders.vendors, t('শীর্ষ ভেন্ডর', 'Top vendors'), 'vendor')}</div>
      <section className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-mono text-[10px] font-semibold uppercase tracking-[.16em] text-muted">{t('পর্যালোচনা প্রয়োজন', 'Needs review')}</p><h3 className="mt-1 font-display text-lg font-semibold">{t('ব্যবস্থাপনার অগ্রাধিকার', 'Management priorities')}</h3></div>{link(t('সব সতর্কতা', 'All alerts'), () => setPane('alerts'))}</div>
        {!data.alerts.length && <p className={`mt-3 rounded-xl border border-emerald-700/20 bg-emerald-700/5 p-3 ${small}`}>{t('যেসব নিয়মে পর্যাপ্ত প্রমাণ আছে, সেখানে কোনো সতর্কতা ধরা পড়েনি।', 'No alerts triggered on checks with enough evidence.')}</p>}
        <ol className="mt-3 grid gap-2 md:grid-cols-2">{[...data.alerts].sort((a, b) => Object.keys(severity).indexOf(a.severity) - Object.keys(severity).indexOf(b.severity)).slice(0, 4).map(a => <li key={a.code} className={`rounded-xl border p-3 text-sm ${severityTone[a.severity]}`}><div className="flex items-start justify-between gap-2"><div><p className="text-[10px] font-bold uppercase tracking-[.14em]">{label(severity[a.severity])}</p><p className="mt-1 font-semibold">{label(alertCopy[a.code].title)}</p></div><span className="font-mono text-xs font-bold tabular-nums">{evidence(a.actual, a.unit)}</span></div><p className="mt-1 text-xs leading-relaxed">{label(alertCopy[a.code].next)}</p><button type="button" className="mt-2 inline-flex min-h-9 items-center gap-1 text-xs font-semibold underline underline-offset-4" onClick={() => openAlertModule(a)}>{t('সংশ্লিষ্ট মডিউল খুলুন', 'Open owning module')}<ArrowUpRight className="size-3.5" aria-hidden="true" /></button></li>)}</ol>
      </section>
    </div>}

    {data && pane === 'reconciliation' && <div className="space-y-4">
      <section className={panel}>
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
          <div className="flex items-start gap-3"><span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-sky-700/10 text-sky-800 dark:text-sky-300"><Scale className="size-5" aria-hidden="true" /></span>
            <div><p className="font-mono text-[10px] font-semibold uppercase tracking-[.16em] text-muted">{t('অপারেশনাল ও অ্যাকাউন্টিং প্রমাণ', 'Operational & accounting evidence')}</p><h3 className="mt-1 font-display text-xl font-semibold">{t('আর্থিক হিসাব মিল', 'Financial reconciliation')}</h3><p className={`mt-1 max-w-3xl ${small}`}>{t('অভ্যন্তরীণ রেকর্ডের তুলনা। এটি ব্যাংক বা এমএফএস সেটেলমেন্টের প্রমাণ নয় এবং কোনো রেকর্ড স্বয়ংক্রিয়ভাবে সংশোধন করে না।', 'Compares internal records. This is not bank or MFS settlement proof and never repairs records automatically.')}</p></div>
          </div>
          <button className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#0c3527] px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-50" type="button" disabled={posting} onClick={() => void post({ action: 'capture' })}><ClipboardList className="size-4" aria-hidden="true" />{t('স্ন্যাপশট সংরক্ষণ', 'Capture snapshot')}</button>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {[
            [t('পোস্টেড জার্নাল', 'Posted / reversed journals'), number(data.reconciliation.trialBalance.posted)],
            [t('মোট ডেবিট', 'Total debits'), bdt(data.reconciliation.trialBalance.debitPoisha)],
            [t('মোট ক্রেডিট', 'Total credits'), bdt(data.reconciliation.trialBalance.creditPoisha)],
            [t('মিল পাওয়া রেকর্ড', 'Reconciliation findings'), number(data.reconciliation.total)],
          ].map(([title, value], i) => <article key={title} className={metricCard}><p className="text-xs text-muted">{title}</p><p className={`mt-1 break-words text-lg font-bold tabular-nums ${i === 3 && data.reconciliation.total > 0 ? 'text-amber-800 dark:text-amber-300' : 'text-ink'}`}>{value}</p></article>)}
        </div>
        <div className="mt-3 rounded-xl border border-border bg-bg p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-semibold text-ink">{t('অভ্যন্তরীণ মিলের অনুপাত', 'Internal match ratio')}</p><p className="font-mono text-sm font-bold tabular-nums text-emerald-800 dark:text-emerald-300">{number(matchedCount)} / {number(findingCountTotal)} · {number(matchPercent)}%</p></div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface" role="progressbar" aria-label={t('অভ্যন্তরীণ মিলের অনুপাত', 'Internal match ratio')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={matchPercent}><div className="h-full rounded-full bg-emerald-700 transition-[width] duration-300" style={{ width: `${matchPercent}%` }} /></div>
          <p className="mt-2 text-[11px] leading-relaxed text-muted">{t('এটি কেবল অভ্যন্তরীণ রেকর্ডের তুলনা; ব্যাংক বা এমএফএস সেটেলমেন্ট নিশ্চিত করে না।', 'This compares internal records only; it does not confirm bank or MFS settlement.')}</p>
        </div>
        {data.reconciliation.accounts.length > 0 && <details className="mt-3 rounded-xl border border-border bg-bg p-3">
          <summary className="cursor-pointer text-sm font-semibold">{t('অ্যাকাউন্টভিত্তিক ট্রায়াল ব্যালেন্স', 'Trial balance by account')}</summary>
          <ul className="mt-2 divide-y divide-border">{data.reconciliation.accounts.map(a => <li key={a.code} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><span><strong>{a.code}</strong> · {t(a.nameBn, a.nameEn)}</span><span className="text-muted">{t('ডেবিট', 'Debit')}: {bdt(a.debitPoisha)} · {t('ক্রেডিট', 'Credit')}: {bdt(a.creditPoisha)} · {t('স্থিতি', 'Balance')}: {bdt(a.balancePoisha)}</span></li>)}</ul>
        </details>}
      </section>

      <section className={panel}>
        <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="font-mono text-[10px] font-semibold uppercase tracking-[.16em] text-muted">{t('রেকর্ডভিত্তিক পরীক্ষা', 'Record-level checks')}</p><h3 className="mt-1 font-display text-lg font-semibold">{t('মিল ও অমিল', 'Findings & exceptions')}</h3></div>
          <label className="grid w-fit max-w-full gap-1 text-xs font-semibold">{t('মিলের অবস্থা', 'Finding status')}<select className={control} value={filter} onChange={e => { setFilter(e.target.value as typeof filter); setPage(1); }}><option value="">{t('সব অবস্থা', 'All statuses')}</option>{Object.entries(states).map(([key, value]) => <option key={key} value={key}>{label(value)}</option>)}</select></label>
        </div>
        <div className="my-3 flex flex-wrap gap-2">{Object.entries(data.reconciliation.counts).map(([key, count]) => <button key={key} className={`inline-flex min-h-10 items-center gap-2 rounded-full border px-3 text-xs font-semibold transition-colors ${filter === key ? findingTone[key as ExecutiveFindingStatus] : 'border-border bg-bg text-muted hover:text-ink'}`} aria-pressed={filter === key} type="button" onClick={() => { setFilter(key as ExecutiveFindingStatus); setPage(1); }}>{label(states[key as ExecutiveFindingStatus])}<span className="font-mono tabular-nums">{number(count)}</span></button>)}</div>
        <p className={`${small} mb-2`}>{t('প্রদর্শিত রেকর্ড', 'Findings shown')}: <strong className="font-mono tabular-nums text-ink">{number(data.reconciliation.total)}</strong></p>
        {!data.reconciliation.findings.length && <div className="rounded-xl border border-dashed border-border bg-bg p-5 text-center"><CheckCircle2 className="mx-auto size-6 text-emerald-700" aria-hidden="true" /><p className="mt-2 text-sm font-semibold text-ink">{t('এই ফিল্টারে কোনো রেকর্ড নেই।', 'No findings on this page for the selected filter.')}</p><p className={small}>{t('অন্য অবস্থা বেছে দেখুন অথবা বর্তমান সময়সীমা বদলান।', 'Try another status or change the reporting period.')}</p></div>}
        <ul className="grid gap-2">{data.reconciliation.findings.map(f => <li key={f.id} className="grid min-w-0 gap-3 rounded-xl border border-border bg-bg p-3 sm:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] sm:p-4">
          <div className="min-w-0 [overflow-wrap:anywhere]"><div className="flex flex-wrap items-center gap-2"><h4 className="font-semibold">{label(checks[f.check])}</h4><span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${findingTone[f.status]}`}>{label(states[f.status])}</span></div><p className="mt-1 text-xs text-muted">{f.record} · {label(layers[f.layer])}</p></div>
          <div className="min-w-0 rounded-lg border border-border bg-surface p-3 text-sm"><div className="grid grid-cols-2 gap-2"><p className="text-muted">{t('প্রত্যাশিত', 'Expected')}<strong className="mt-1 block break-words text-ink">{bdt(f.expectedPoisha)}</strong></p><p className="text-muted">{t('নথিভুক্ত', 'Observed')}<strong className="mt-1 block break-words text-ink">{bdt(f.observedPoisha)}</strong></p></div>
            {f.expectedPoisha !== null && f.observedPoisha !== null && Number.isSafeInteger(f.observedPoisha - f.expectedPoisha) && <p className="mt-2 border-t border-border pt-2 font-semibold">{t('পার্থক্য', 'Difference')}: {bdt(f.observedPoisha - f.expectedPoisha)}</p>}
            <div className="mt-2 flex flex-wrap gap-2">{f.orderNo ? link(t('অর্ডার রেকর্ড', 'Open order record'), () => onOpen({ kind: 'order_record', orderNo: f.orderNo! })) : f.check === 'payout' ? link(t('পেআউট', 'Open vendor workspace'), () => module('vendor')) : null}</div>
          </div>
        </li>)}</ul>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3"><p className={small}>{t('পৃষ্ঠা', 'Page')} {number(page)} · {t('প্রতি পৃষ্ঠায় ২৫টি', '25 findings per page')}</p><div className="flex flex-wrap gap-2"><button className={control} disabled={page === 1} onClick={() => setPage(p => p - 1)} type="button">{t('আগের পৃষ্ঠা', 'Previous page')}</button><button className={control} disabled={page * 25 >= data.reconciliation.total} onClick={() => setPage(p => p + 1)} type="button">{t('পরের পৃষ্ঠা', 'Next page')}</button></div></div>
      </section>
      <section className={panel}><div className="flex items-center gap-2"><ClipboardList className="size-4 text-muted" aria-hidden="true"/><h3 className="font-display text-lg font-semibold">{t('হিসাব মিলের ইতিহাস', 'Reconciliation history')}</h3></div>{history(data.history.filter(e => e.action === 'capture'))}</section>
    </div>}

    {data && pane === 'alerts' && <div className="space-y-4">
      <section className={panel}>
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
          <div className="flex items-start gap-3"><span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-700/10 text-amber-800 dark:text-amber-300"><ShieldAlert className="size-5" aria-hidden="true" /></span>
            <div><p className="font-mono text-[10px] font-semibold uppercase tracking-[.16em] text-muted">{t('পর্যালোচনা ও দায়িত্ব', 'Review & ownership')}</p><h3 className="mt-1 font-display text-xl font-semibold">{t('প্রমাণভিত্তিক সতর্কতা', 'Evidence-based alerts')}</h3><p className={`mt-1 ${small}`}>{t('সতর্কতাগুলো পর্যালোচনার জন্য। এগুলো স্বয়ংক্রিয়ভাবে পেমেন্ট বা ব্যবসায়িক রেকর্ড বদলায় না।', 'Alerts are for review only. They do not initiate payments or change business records.')}</p></div>
          </div>
          <div className="flex flex-wrap gap-2"><span className="rounded-full border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">{t('সক্রিয় সতর্কতা', 'Active alerts')}: {number(data.alerts.length)}</span><span className="rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{t('প্রমাণ ঘাটতি', 'Coverage gaps')}: {number(data.alertCoverageGaps.length)}</span></div>
        </div>
        {data.alertCoverageGaps.length > 0 && <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100"><p className="font-semibold">{t('কিছু সতর্কতার জন্য পর্যাপ্ত তথ্য নেই', 'Some checks have insufficient evidence')}</p><p className="mt-1 text-xs leading-relaxed">{data.alertCoverageGaps.map(code => label(alertCopy[code].title)).join(' · ')} · {t('এগুলোকে নিরাপদ বা সমাধান হয়েছে ধরে নেওয়া যাবে না।', 'Do not treat these checks as clear or resolved.')}</p></div>}
        {!data.alerts.length && <div className="mt-3 rounded-xl border border-dashed border-border bg-bg p-5 text-center"><CheckCircle2 className="mx-auto size-6 text-emerald-700" aria-hidden="true"/><p className="mt-2 text-sm font-semibold text-ink">{t('সক্রিয় সতর্কতা নেই।', 'No active alerts.')}</p><p className={small}>{t('পর্যাপ্ত প্রমাণ পাওয়া চেকগুলোতে এখন কোনো সতর্কতা নেই।', 'No alerts were triggered among checks with enough evidence.')}</p></div>}
        <div className="mt-3 grid gap-3 xl:grid-cols-2">{data.alerts.map(a => {
          const review = data.openReviews.find(e => e.target === a.code);
          return <article key={a.code} className={`min-w-0 space-y-3 rounded-2xl border-l-4 bg-bg p-4 shadow-[var(--shadow-xs)] ${severityTone[a.severity]}`}>
            <div className="flex flex-wrap items-start justify-between gap-2"><div><span className={`inline-flex rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.12em] ${severityTone[a.severity]}`}>{label(severity[a.severity])}</span><h4 className="mt-2 text-base font-semibold text-ink">{label(alertCopy[a.code].title)}</h4></div><time className="text-right text-[11px] text-muted" dateTime={data.generatedAt}>{timestamp(data.generatedAt)}</time></div>
            <div className="grid grid-cols-2 gap-2">{[[t('পর্যবেক্ষণ', 'Observed'), evidence(a.actual, a.unit)], ...(a.baseline !== null ? [[t('বেসলাইন / সীমা', 'Baseline / threshold'), evidence(a.baseline, a.unit)]] : [])].map(([title, value]) => <div key={title} className="rounded-lg border border-border bg-surface p-2.5"><p className="text-[11px] text-muted">{title}</p><p className="mt-1 break-words text-sm font-bold tabular-nums text-ink">{value}</p></div>)}</div>
            <p className="text-sm leading-relaxed text-muted">{label(alertCopy[a.code].next)}</p>
            {review && <p className="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-muted">{label(actions[review.action])}{review.assignee && ` · ${review.assignee}`}</p>}
            <div className="flex flex-wrap gap-2">{link(t('সংশ্লিষ্ট মডিউল', 'Open owning module'), () => openAlertModule(a))}
              <button className={`${control} bg-surface`} disabled={posting || review?.action === 'acknowledge'} type="button" onClick={() => void post({ action: 'acknowledge', code: a.code })}>{review?.action === 'acknowledge' ? t('স্বীকৃত', 'Acknowledged') : t('স্বীকার করুন', 'Acknowledge')}</button></div>
            <form className="flex flex-wrap items-end gap-2 border-t border-border pt-3" onSubmit={e => { e.preventDefault(); const owner = new FormData(e.currentTarget).get('assignee'); if (typeof owner === 'string') void post({ action: 'assign', code: a.code, assignee: owner }); }}>
              <label className="grid min-w-0 flex-1 gap-1 text-xs font-semibold">{t('দায়িত্বপ্রাপ্ত', 'Assign to')}<select name="assignee" className={`${control} w-full`} required defaultValue=""><option value="">{t('অ্যাডমিন নির্বাচন করুন', 'Select an admin')}</option>{data.alertOwners.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
              <button className={`${control} bg-surface`} disabled={posting} type="submit">{t('দায়িত্ব দিন', 'Assign')}</button>
            </form>
          </article>;
        })}</div>
      </section>
      {data.openReviews.filter(e => !data.alerts.some(a => a.code === e.target) && !data.alertCoverageGaps.some(code => code === e.target) && e.target in alertCopy).map(e => <form key={e.id} className={`${panel} space-y-3`} onSubmit={async event => {
        event.preventDefault(); const form = event.currentTarget; const values = new FormData(form);
        if (await post({ action: 'resolve', code: e.target, note: String(values.get('note')), evidenceRef: String(values.get('evidence')), ...(requiresTotp ? { totpCode: String(values.get('totp')) } : {}) })) form.reset();
      }}>
        <div className="flex items-start gap-3"><span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-sky-700/10 text-sky-800 dark:text-sky-300"><CheckCircle2 className="size-4" aria-hidden="true" /></span><div><p className="font-mono text-[10px] font-semibold uppercase tracking-[.14em] text-muted">{t('প্রমাণসহ বন্ধ করুন', 'Close with evidence')}</p><h3 className="mt-1 font-semibold">{label(alertCopy[e.target as keyof typeof alertCopy].title)}</h3></div></div>
        <p className={small}>{t('বর্তমান গণনায় শর্তটি আর সক্রিয় নেই। যাচাই করা প্রমাণের রেফারেন্স দিন।', 'The condition is no longer detected. Enter the reference to the evidence you verified.')}</p>
        <div className="grid gap-3 sm:grid-cols-2"><label className="grid min-w-0 gap-1 text-sm font-semibold">{t('প্রমাণের রেফারেন্স', 'Evidence reference')}<input className={`${control} w-full`} name="evidence" required minLength={3} maxLength={80} /></label>
        <label className="grid min-w-0 gap-1 text-sm font-semibold">{t('পর্যালোচনার কারণ', 'Review note')}<textarea className={`${control} min-h-24 w-full`} name="note" required minLength={12} maxLength={240} /></label></div>
        {requiresTotp && <label className="grid max-w-xs gap-1 text-sm font-semibold">{t('অথেন্টিকেটর কোড', 'Authenticator code')}<input className={`${control} w-full`} name="totp" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" /></label>}
        <button className={`${control} bg-[#0c3527] text-white hover:bg-emerald-900`} disabled={posting} type="submit">{t('পর্যালোচনা বন্ধ করুন', 'Close review')}</button>
      </form>)}
      <section className={panel}><h3 className="font-display text-lg font-semibold">{t('সতর্কতা পর্যালোচনার ইতিহাস', 'Alert review history')}</h3>{history(data.history.filter(e => e.action !== 'capture'))}</section>
    </div>}
    {pane === 'overview' && children}
  </section>;
}