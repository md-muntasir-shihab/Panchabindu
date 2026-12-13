import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, RefreshCw } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { ExecutiveAlert, ExecutiveAuditEvent, ExecutiveFindingStatus, ExecutiveModule, ExecutiveRange, ExecutiveResponse } from '../../../../../lib/executive-contract';
import { adminFetch } from '@/lib/admin/admin-fetch';
import { formatPoishaToBdt } from '@/lib/money';
import type { DashboardDestination } from './admin-command-dashboard';
import { alertCopy, checks, layers, ranges, states, type Copy } from './executive-copy';

const panes = { overview: ['সারাংশ', 'Overview'], briefing: ['ব্যবসায়িক ব্রিফিং', 'Executive briefing'], reconciliation: ['হিসাব মিল', 'Reconciliation'], alerts: ['সতর্কতা', 'Alerts'] } as const;
const severity = { critical: ['জরুরি', 'Critical'], high: ['উচ্চ', 'High'], medium: ['মাঝারি', 'Medium'], low: ['কম', 'Low'] } as const;
const actions = { capture: ['হিসাবের স্ন্যাপশট', 'Captured reconciliation'], acknowledge: ['স্বীকার করা হয়েছে', 'Acknowledged'], assign: ['দায়িত্ব দেওয়া হয়েছে', 'Assigned'], resolve: ['পর্যালোচনা বন্ধ হয়েছে', 'Review closed'] } as const;
const panel = 'min-w-0 rounded-xl border border-border bg-bg p-4 sm:p-5';
const control = 'inline-flex min-h-11 max-w-full items-center gap-2 rounded-md border border-border bg-bg px-3 py-2 text-sm font-semibold text-ink hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-50';
const small = 'text-sm leading-relaxed text-muted';

export default function ExecutiveDashboard({ locale, userId, requiresTotp, onOpen }: { locale: 'bn' | 'en'; userId: string; requiresTotp: boolean; onOpen: (target: DashboardDestination) => void }) {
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
  const module = (key: ExecutiveModule, date?: string) => {
    if (key === 'reconciliation') { setPane('reconciliation'); return; }
    if (key === 'orders') onOpen({ kind: 'orders', date, period: !date ? period?.dates : undefined });
    else if (key === 'finance') onOpen({ kind: 'finance', view: 'pnl' });
    else if (key === 'stock') onOpen({ kind: 'catalog', view: 'stock' });
    else if (key === 'payouts') onOpen({ kind: 'vendor_payouts', status: 'requested' });
    else if (key === 'payments') onOpen({ kind: 'queue', queue: 'VERIFY_BKASH_TRX' });
    else onOpen({ kind: 'executive_module', module: key });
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
  const metric = (title: string, value: number | null, target: ExecutiveModule, description: string, isMoney = false, prior?: number | null, navigate?: () => void) => (
    <div key={title} className="min-w-0 space-y-2 p-4">
      <button type="button" className="flex min-h-8 w-full items-center justify-between gap-2 text-left text-sm font-semibold text-ink hover:underline focus-visible:outline-2" onClick={navigate ?? (() => module(target))}>{title}<ArrowUpRight className="size-4 shrink-0" aria-hidden="true" /></button>
      <p className="break-words font-display text-xl font-semibold tabular-nums sm:text-2xl">{isMoney ? bdt(value) : number(value)}</p>
      {prior !== undefined && <p className="text-xs text-muted">{t('আগের সময়', 'Prior period')}: {isMoney ? bdt(prior) : number(prior)}</p>}
      <p className="text-xs leading-relaxed text-muted">{description}</p>
    </div>
  );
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

  return <section aria-label={t('ব্যবসায়িক বিশ্লেষণ', 'Executive intelligence')} className="min-w-0 space-y-4 text-ink sm:space-y-6">
    <header className="rounded-xl border border-border bg-surface p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><p className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted">Panchabindu · Asia/Dhaka</p>
          <h2 className="font-display text-2xl font-bold sm:text-4xl">{t('ব্যবসায়িক বিশ্লেষণ', 'Executive intelligence')}</h2>
          <p className={`mt-2 ${small}`}>{t('ব্যবসার কার্যক্রম, হিসাবের প্রমাণ এবং পরবর্তী করণীয়।', 'Business performance, reconciliation evidence, and management priorities.')}</p></div>
        <button type="button" className={control} disabled={query.isFetching || (range === 'custom' && !custom)} onClick={() => void query.refetch()}><RefreshCw aria-hidden="true" className="size-4" />{t('প্রতিবেদন রিফ্রেশ', 'Refresh report')}</button>
      </div>
      <p className="mt-3 text-xs text-muted" role="status">{data ? <>{t('শেষ সফল আপডেট', 'Last successful refresh')}: <time dateTime={data.generatedAt}>{timestamp(data.generatedAt)}</time></> : query.isFetching ? t('প্রতিবেদন লোড হচ্ছে…', 'Loading report…') : null}</p>
    </header>
    <nav aria-label={t('বিশ্লেষণের বিভাগ', 'Intelligence sections')} className="flex flex-wrap gap-2">
      {Object.entries(panes).map(([key, copy]) => <button type="button" key={key} className={`${control} ${pane === key ? 'underline underline-offset-4 ring-1 ring-current' : ''}`} aria-pressed={pane === key} onClick={() => { setPane(key as keyof typeof panes); setFeedback(undefined); }}>{label(copy)}</button>)}
    </nav>
    {(pane === 'overview' || pane === 'briefing') && <div className={`${panel} flex flex-wrap items-end gap-3`}>
      <label className="flex flex-col gap-1 text-xs font-semibold">{t('প্রতিবেদনের সময়সীমা', 'Report period')}
        <select className={control} value={range} onChange={e => { setRange(e.target.value as ExecutiveRange); setCustom(undefined); }}>
          {(['today', 'yesterday', '7', '30', '90', 'custom'] as const).map(key => <option key={key} value={key}>{label(ranges[key])}</option>)}
        </select>
      </label>
      {range === 'custom' && <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); setCustom({ start, end }); }}>
        <label className="grid gap-1 text-xs font-semibold">{t('শুরু', 'From')}<input required className={control} type="date" value={start} onChange={e => setStart(e.target.value)} /></label>
        <label className="grid gap-1 text-xs font-semibold">{t('শেষ', 'To')}<input required className={control} type="date" min={start || undefined} value={end} onChange={e => setEnd(e.target.value)} /></label>
        <button className={control} type="submit">{t('প্রয়োগ করুন', 'Apply range')}</button>
      </form>}
      {period && previous && <p className="max-w-full text-xs leading-relaxed text-muted"><bdi>{period.dates.start} → {period.dates.end}</bdi><br />{t('তুলনা', 'Compared with')} <bdi>{previous.dates.start} → {previous.dates.end}</bdi></p>}
      {period && data && period.dates.end === data.today.dates.end && <p className="text-xs text-muted">{t('আজকের দিন এখনও সম্পূর্ণ হয়নি।', 'Today is partial; the previous window uses complete dates.')}</p>}
    </div>}
    {query.isError && <p role="alert" className={panel}>{query.error.message === '400' ? t('সর্বোচ্চ ৯০ দিনের বৈধ অতীত বা বর্তমান সময়সীমা নির্বাচন করুন।', 'Choose a valid date range of up to 90 days ending today or earlier.') : t('তথ্য হালনাগাদ করা যায়নি।', 'Could not refresh intelligence.')}</p>}
    {feedback && <p role="status" className={panel}>{feedback === 'saved' ? t('অডিট লগে নথিভুক্ত হয়েছে।', 'Recorded in the audit log.') : feedback === 'conflict' ? t('প্রমাণ বা পর্যালোচনার অবস্থা বদলেছে।', 'Current evidence or review status changed.') : feedback === 'limited' ? t('আরেকটি স্ন্যাপশটের আগে এক মিনিট অপেক্ষা করুন।', 'Wait one minute before capturing another snapshot.') : feedback === 'denied' ? t('অনুমতি বা যাচাই ব্যর্থ হয়েছে।', 'Authorization or verification failed.') : t('পরিবর্তন সংরক্ষণ করা যায়নি।', 'Could not save the review action.')}</p>}

    {data && period && previous && pane === 'overview' && <>
      <section aria-label={t('সময়সীমার সূচক', 'Period indicators')} className="grid min-w-0 grid-cols-1 rounded-xl border border-border bg-bg min-[420px]:grid-cols-2 xl:grid-cols-4">
        {metric(t('অর্ডার', 'Orders'), period.orders, 'orders', cohortNote, false, previous.orders)}
        {metric(t('ডেলিভার্ড অর্ডার', 'Delivered orders'), period.delivered, 'orders', t('নির্বাচিত সময়ে তৈরি, বর্তমানে ডেলিভার্ড।', 'Placed in the selected period and currently delivered.'), false, previous.delivered)}
        {metric(t('ডেলিভার্ড পণ্য বিক্রি', 'Delivered item sales'), period.grossSalesPoisha, 'orders', t('ছাড় ও ডেলিভারি চার্জ বাদ দেওয়ার আগের পণ্য সাবটোটাল।', 'Gross item subtotal, excluding delivery charges and before discounts.'), true, previous.grossSalesPoisha)}
        {metric(t('মোট প্ল্যাটফর্ম কমিশন', 'Gross platform commission'), period.commissionPoisha, 'finance', t('পণ্য বিক্রি থেকে স্ন্যাপশটের সরবরাহকারী পাওনা বাদ।', 'Delivered item sales less snapshotted supplier principal, before discounts.'), true, previous.commissionPoisha)}
        {metric(t('ছাড়ের পর প্ল্যাটফর্ম মার্জিন', 'Platform margin after discounts'), period.marginPoisha, 'finance', t('খরচ, ভ্যাট ও রিফান্ডের আগে।', 'Before expenses, VAT and refunds.'), true, previous.marginPoisha)}
        {metric(t('নথিভুক্ত খরচ', 'Recorded expenses'), period.expensesPoisha, 'finance', t('নির্বাচিত তারিখের খরচের এন্ট্রি; নগদ প্রবাহ নয়।', 'Dated expense entries, not cash flow.'), true, previous.expensesPoisha)}
        {metric(t('কর-পূর্ব আনুমানিক ফল', 'Estimated pre-VAT result'), period.profitEstimatePoisha, 'finance', t('ছাড়, নথিভুক্ত খরচ ও রিটার্ন রেজল্যুশন ক্ষতি বাদ; ব্যাংকের সঙ্গে মেলানো নয়।', 'Net of discounts, recorded expenses and return resolution losses; not bank-reconciled.'), true, previous.profitEstimatePoisha)}
        {metric(t('পর্যবেক্ষিত দর্শক', 'Observed visitors'), period.visitors, 'analytics', t('কেবল সম্মতি দেওয়া দর্শক; সংরক্ষিত ইভেন্টের সীমা প্রযোজ্য।', 'Consenting visitors only; retained event coverage applies.'), false, previous.visitors)}
        {metric(t('চিহ্নিত গ্রাহক', 'Identified customers'), period.identifiedCustomers, 'customers', t('গ্রাহক আইডি যুক্ত অর্ডার; অতিথি অন্তর্ভুক্ত নয়।', 'Distinct linked customer IDs; excludes guest orders.'), false, previous.identifiedCustomers)}
        {metric(t('ফেরত আসা গ্রাহক', 'Returning customers'), period.returningCustomers, 'customers', t('যাদের ঐ সময়ের আগে অর্ডার ছিল।', 'Linked customers with an earlier recorded order.'), false, previous.returningCustomers)}
        {metric(t('রিটার্ন / বাতিল', 'Returned or cancelled'), period.returned + period.cancelled, 'orders', t('অর্ডারের বর্তমান অবস্থা।', 'Current status of orders placed in this period.'), false, previous.returned + previous.cancelled)}
        {metric(t('নথিভুক্ত পেআউট', 'Gross recorded payouts'), data.balances.recordedPayoutPoisha, 'payouts', t('পেমেন্ট তারিখ অনুযায়ী; ব্যাংক যাচাই করা নয়।', 'By recorded payment date; not verified against bank statements.'), true, undefined, () => onOpen({ kind: 'vendor_payouts', status: 'paid' }))}
      </section>
      <section className={panel} aria-labelledby="executive-chart-title">
        <h3 id="executive-chart-title" className="font-display text-lg font-semibold">{t('পণ্য বিক্রি বনাম নথিভুক্ত খরচ', 'Delivered item sales vs recorded expenses')}</h3>
        <p className={small}>{cohortNote}</p>
        {data.series.some(s => s.grossSalesPoisha || s.expensesPoisha) ? <div className="mt-4 h-64 min-w-0">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <BarChart data={data.series} accessibilityLayer title={t('দৈনিক বিক্রি ও খরচ', 'Daily item sales and expenses')} margin={{ left: 8, right: 8 }}>
              <CartesianGrid vertical={false} stroke="var(--color-border)" /><XAxis dataKey="day" tickFormatter={v => v.slice(5)} tick={{ fill: 'var(--color-muted)', fontSize: 11 }} minTickGap={14} />
              <YAxis width={68} tickFormatter={v => (Number(v) / 100).toLocaleString(lang, { notation: 'compact' })} tick={{ fill: 'var(--color-muted)', fontSize: 11 }} />
              <Tooltip formatter={v => bdt(Number(v))} contentStyle={{ backgroundColor: 'var(--color-bg)', color: 'var(--color-ink)', borderColor: 'var(--color-border)' }} />
              <Legend wrapperStyle={{ fontSize: '0.75rem' }} /><Bar dataKey="grossSalesPoisha" name={t('বিক্রি', 'Sales')} fill="var(--color-success)" isAnimationActive={false} /><Bar dataKey="expensesPoisha" name={t('খরচ', 'Expenses')} fill="var(--color-info)" isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div> : <p className={`mt-4 ${small}`}>{t('এই সময়ে চার্টের জন্য বিক্রি বা খরচ রেকর্ড নেই।', 'No nonzero sales or expense values for this range.')}</p>}
        <details className="mt-3 rounded-md border border-border p-3"><summary className="cursor-pointer text-sm font-semibold">{t('দিনভিত্তিক ডেটা ও অর্ডার খুলুন', 'Daily values and order drill-down')}</summary>
          <ul className="mt-2 divide-y divide-border">{data.series.map(row => <li key={row.day} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"><bdi>{row.day}</bdi><span>{bdt(row.grossSalesPoisha)} / {bdt(row.expensesPoisha)}</span>{link(t('অর্ডার', 'Orders'), () => module('orders', row.day))}</li>)}</ul></details>
      </section>
      <div className="grid gap-4 lg:grid-cols-2">{leaders(data.leaders.products, t('শীর্ষ পণ্য', 'Top products by gross item sales'), 'stock')}{leaders(data.leaders.vendors, t('শীর্ষ ভেন্ডর', 'Top vendors by gross item sales'), 'vendor')}</div>
      <section className={panel}><h3 className="font-display text-lg font-semibold">{t('বর্তমান স্থিতি', 'Current balances and activity')}</h3>
        <div className="mt-2 grid gap-1 sm:grid-cols-2 xl:grid-cols-3">
          {metric(t('ভেন্ডর পাওনা: অপেক্ষমাণ', 'Vendor pending liability'), data.balances.pendingPoisha, 'vendor', t('এখনকার লেজার স্থিতি।', 'Current ledger balance.'), true)}
          {metric(t('ভেন্ডর পাওনা: লকড', 'Vendor locked liability'), data.balances.lockedPoisha, 'vendor', t('এখনও তোলা যাবে না।', 'Not yet withdrawable.'), true)}
          {metric(t('ভেন্ডর পাওনা: উত্তোলনযোগ্য', 'Vendor withdrawable liability'), data.balances.availablePoisha, 'vendor', t('ভেন্ডরের পাওনা; প্ল্যাটফর্ম লাভ নয়।', 'Owed to vendors; not platform profit.'), true)}
          {metric(t('কুরিয়ার সিওডি পাওনা', 'Courier COD receivables'), data.balances.codReceivablePoisha, 'courier', t('কুরিয়ার হিসাবের নিট পাওনা; নগদ নয়।', 'Net receivable per courier accounts; not cash collected.'), true)}
          {metric(t('আনুমানিক তারল্য', 'Estimated liquidity'), data.balances.estimatedCashPoisha, 'finance', t('মানি ম্যাপের মডেল; ব্যাংক ব্যালান্স বা পেআউট সীমা নয়।', 'Money Map model; not a bank balance or payout budget.'), true)}
          {metric(t('অপেক্ষমাণ পেআউট', 'Pending payouts'), data.balances.pendingPayouts, 'payouts', t('অনুরোধ করা বা অনুমোদিত, পরিশোধিত নয়।', 'Requested or approved, not paid.'))}
          {metric(t('ভেন্ডর', 'Vendors'), data.balances.vendors, 'vendor', t('নথিভুক্ত ভেন্ডর প্রোফাইল।', 'Recorded vendor profiles.'))}
          {metric(t('স্টক কম বা শেষ', 'Low or out of stock'), data.balances.stockLow + data.balances.stockOut, 'stock', t('আর্কাইভ নয় এমন পণ্যের ভ্যারিয়েন্ট।', 'Variants of non-archived products.'))}
          {metric(t('সক্রিয় সেশন', 'Active sessions'), data.activeSessions, 'analytics', t('শেষ ৫ মিনিটের সম্মতিভিত্তিক হার্টবিট।', 'Consented sessions with a heartbeat in the last five minutes.'))}
        </div>
      </section>
    </>}

    {data && pane === 'briefing' && <>
      <section className={panel}>
        <h3 className="font-display text-lg font-semibold">{t('মালিকের দৈনিক ব্রিফিং', 'Owner’s daily briefing')}</h3>
        <p className={small}>{cohortNote}</p>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {[data.today, data.yesterday].map((p, index) => <article key={p.dates.start} className="min-w-0 rounded-md border border-border p-3">
            <h4 className="font-semibold">{index ? t('গতকাল', 'Yesterday') : t('আজ', 'Today')} · <bdi>{p.dates.start}</bdi></h4>
            <p className="my-2 text-sm">{t('অর্ডার', 'Orders')}: {number(p.orders)} · {t('নিশ্চিতকরণ বাকি', 'Pending confirmation')}: {number(p.pendingConfirmation)} · {t('ডেলিভার্ড', 'Delivered')}: {number(p.delivered)}</p>
            <p className="mb-2 text-sm">{t('পণ্য বিক্রি', 'Item sales')}: {bdt(p.grossSalesPoisha)} · {t('খরচ', 'Expenses')}: {bdt(p.expensesPoisha)} · {t('আনুমানিক ফল', 'Estimated result')}: {bdt(p.profitEstimatePoisha)}</p>
            {link(t('অর্ডার খুলুন', 'Open orders'), () => module('orders', p.dates.start))}
          </article>)}
        </div>
        <h4 className="mt-4 font-semibold">{t('নির্বাচিত সময় বনাম আগের সময়', 'Selected period vs preceding period')}</h4>
        <ul className="mt-2 space-y-1 text-sm">
          <li>{t('ডেলিভার্ড পণ্য বিক্রি', 'Delivered item sales')}: {bdt(data.period.grossSalesPoisha)} / {bdt(data.previous.grossSalesPoisha)}</li>
          <li>{t('নথিভুক্ত খরচ', 'Recorded expenses')}: {bdt(data.period.expensesPoisha)} / {bdt(data.previous.expensesPoisha)}</li>
          <li>{t('দর্শক', 'Observed visitors')}: {number(data.period.visitors)} / {number(data.previous.visitors)}</li>
          <li>{t('চিহ্নিত গ্রাহক', 'Identified customers')}: {number(data.period.identifiedCustomers)} / {number(data.previous.identifiedCustomers)}</li>
        </ul>
        <h4 className="mt-4 font-semibold">{t('এখনকার দায় ও পাওনা', 'Current liabilities and receivables')}</h4>
        <p className={`mt-2 ${small}`}>{t('অপেক্ষমাণ', 'Pending')}: {bdt(data.balances.pendingPoisha)} · {t('লকড', 'Locked')}: {bdt(data.balances.lockedPoisha)} · {t('উত্তোলনযোগ্য', 'Withdrawable')}: {bdt(data.balances.availablePoisha)} · {t('পেআউট হোল্ড', 'Payout holds')}: {bdt(data.balances.holdPoisha)} · {t('পেআউট অনুরোধ', 'Pending payouts')}: {number(data.balances.pendingPayouts)} · {t('কুরিয়ার পাওনা', 'Courier receivables')}: {bdt(data.balances.codReceivablePoisha)}.</p>
      </section>
      <div className="grid gap-4 lg:grid-cols-2">{leaders(data.leaders.products, t('শীর্ষ পণ্য', 'Top products'), 'stock')}{leaders(data.leaders.vendors, t('শীর্ষ ভেন্ডর', 'Top vendors'), 'vendor')}</div>
      <section className={panel}><h3 className="font-display text-lg font-semibold">{t('ব্যবস্থাপনার অগ্রাধিকার', 'Management priorities')}</h3>
        {!data.alerts.length && <p className={small}>{t('যেসব নিয়মে পর্যাপ্ত প্রমাণ আছে, সেখানে কোনো সতর্কতা ধরা পড়েনি।', 'No alerts triggered on checks with enough evidence.')}</p>}
        <ol className="my-3 space-y-2 text-sm">{[...data.alerts].sort((a, b) => Object.keys(severity).indexOf(a.severity) - Object.keys(severity).indexOf(b.severity)).slice(0, 4).map(a => <li key={a.code}><strong>{label(alertCopy[a.code].title)}:</strong> {evidence(a.actual, a.unit)}. {label(alertCopy[a.code].next)}</li>)}</ol>
        {link(t('সতর্কতা পর্যালোচনা করুন', 'Review alerts'), () => setPane('alerts'))}
      </section>
    </>}

    {data && pane === 'reconciliation' && <>
      <section className={panel}>
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-display text-lg font-semibold">{t('আর্থিক হিসাব মিল', 'Financial reconciliation')}</h3><p className={small}>{t('সমস্ত সংরক্ষিত রেকর্ড। অভ্যন্তরীণ মিল ব্যাংক বা এমএফএস সেটেলমেন্টের প্রমাণ নয়।', 'All retained records. An internal match is not evidence of bank or MFS settlement.')}</p></div>
          <button className={control} type="button" disabled={posting} onClick={() => void post({ action: 'capture' })}>{t('স্ন্যাপশট সংরক্ষণ', 'Capture snapshot')}</button></div>
        <p className={`mt-3 ${small}`}>{t('ট্রায়াল ব্যালেন্স', 'Trial balance')}: {t('পোস্টেড/রিভার্সড জার্নাল', 'Posted/reversed journals')} {number(data.reconciliation.trialBalance.posted)} · {t('ডেবিট', 'Debit')} {bdt(data.reconciliation.trialBalance.debitPoisha)} · {t('ক্রেডিট', 'Credit')} {bdt(data.reconciliation.trialBalance.creditPoisha)}.</p>
        {data.reconciliation.accounts.length > 0 && <details className="mt-3 rounded-md border border-border p-3">
          <summary className="cursor-pointer text-sm font-semibold">{t('অ্যাকাউন্টভিত্তিক ট্রায়াল ব্যালেন্স', 'Trial balance by account')}</summary>
          <ul className="mt-2 divide-y divide-border">{data.reconciliation.accounts.map(a => <li key={a.code} className="py-2 text-sm"><strong>{a.code} · {t(a.nameBn, a.nameEn)}</strong><p className="text-muted">{t('ডেবিট', 'Debit')}: {bdt(a.debitPoisha)} · {t('ক্রেডিট', 'Credit')}: {bdt(a.creditPoisha)} · {t('স্থিতি', 'Balance')}: {bdt(a.balancePoisha)}</p></li>)}</ul>
        </details>}
        <label className="mt-4 grid w-fit max-w-full gap-1 text-xs font-semibold">{t('মিলের অবস্থা', 'Finding status')}
          <select className={control} value={filter} onChange={e => { setFilter(e.target.value as typeof filter); setPage(1); }}><option value="">{t('সব', 'All')}</option>{Object.entries(states).map(([key, value]) => <option key={key} value={key}>{label(value)}</option>)}</select>
        </label>
        <div className="my-4 flex flex-wrap gap-2">{Object.entries(data.reconciliation.counts).map(([key, count]) => <button key={key} className={control} aria-pressed={filter === key} type="button" onClick={() => { setFilter(key as ExecutiveFindingStatus); setPage(1); }}>{label(states[key as ExecutiveFindingStatus])} · {number(count)}</button>)}</div>
        <p className={small}>{t('মিল পাওয়া রেকর্ড', 'Findings shown')}: {number(data.reconciliation.total)}</p>
        {!data.reconciliation.findings.length && <p className={small}>{t('এই ফিল্টারে কোনো রেকর্ড নেই।', 'No findings on this page for the selected filter.')}</p>}
        <ul className="mt-2 divide-y divide-border">{data.reconciliation.findings.map(f => <li key={f.id} className="grid min-w-0 gap-2 py-3 text-sm sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className="min-w-0 [overflow-wrap:anywhere]"><p className="font-semibold">{label(checks[f.check])} · {label(layers[f.layer])}</p><p className="text-muted">{f.record} · {label(states[f.status])}</p></div>
          <div className="min-w-0 space-y-1"><p>{t('প্রত্যাশিত', 'Expected')}: {bdt(f.expectedPoisha)} · {t('নথিভুক্ত', 'Observed')}: {bdt(f.observedPoisha)}</p>
            {f.expectedPoisha !== null && f.observedPoisha !== null && Number.isSafeInteger(f.observedPoisha - f.expectedPoisha) && <p>{t('পার্থক্য', 'Difference')}: {bdt(f.observedPoisha - f.expectedPoisha)}</p>}
            {f.orderNo ? link(t('অর্ডার রেকর্ড', 'Open order record'), () => onOpen({ kind: 'order_record', orderNo: f.orderNo! })) : f.check === 'payout' ? link(t('পেআউট', 'Open vendor workspace'), () => module('vendor')) : null}</div>
        </li>)}</ul>
        <div className="mt-3 flex flex-wrap items-center gap-2"><button className={control} disabled={page === 1} onClick={() => setPage(p => p - 1)} type="button">{t('আগের পৃষ্ঠা', 'Previous page')}</button><span className={small}>{number(page)}</span><button className={control} disabled={page * 25 >= data.reconciliation.total} onClick={() => setPage(p => p + 1)} type="button">{t('পরের পৃষ্ঠা', 'Next page')}</button></div>
      </section>
      <section className={panel}><h3 className="font-display text-lg font-semibold">{t('হিসাব মিলের ইতিহাস', 'Reconciliation history')}</h3>{history(data.history.filter(e => e.action === 'capture'))}</section>
    </>}

    {data && pane === 'alerts' && <>
      <section className={panel}><h3 className="font-display text-lg font-semibold">{t('প্রমাণভিত্তিক সতর্কতা', 'Evidence-based alerts')}</h3>
        <p className={small}>{t('শুধু পর্যালোচনা; স্বয়ংক্রিয় পেমেন্ট বা রেকর্ড পরিবর্তন হয় না।', 'Review only. Alerts never initiate payments or change business records.')}</p>
        {data.alertCoverageGaps.length > 0 && <p className={`mt-2 ${small}`}>{t('পর্যাপ্ত তথ্য নেই', 'Insufficient evidence')}: {data.alertCoverageGaps.map(code => label(alertCopy[code].title)).join(' · ')}.</p>}
        {!data.alerts.length && <p className={`mt-3 ${small}`}>{t('সক্রিয় সতর্কতা নেই।', 'No active alerts.')}</p>}
        <div className="mt-3 grid gap-3 lg:grid-cols-2">{data.alerts.map(a => {
          const review = data.openReviews.find(e => e.target === a.code);
          return <article key={a.code} className="min-w-0 space-y-2 rounded-lg border border-border p-3 text-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label(severity[a.severity])} · <time dateTime={data.generatedAt}>{timestamp(data.generatedAt)}</time></p>
            <h4 className="text-base font-semibold">{label(alertCopy[a.code].title)}</h4>
            <p>{t('পর্যবেক্ষণ', 'Observed')}: <strong>{evidence(a.actual, a.unit)}</strong>{a.baseline !== null && <> · {t('বেসলাইন বা সীমা', 'Baseline or threshold')}: {evidence(a.baseline, a.unit)}</>}</p>
            <p className={small}>{label(alertCopy[a.code].next)}</p>
            {review && <p className={small}>{label(actions[review.action])}{review.assignee && ` · ${review.assignee}`}</p>}
            <div className="flex flex-wrap gap-2">{link(t('সংশ্লিষ্ট মডিউল', 'Open owning module'), () => a.code === 'stock_out' || a.code === 'stock_low' ? onOpen({ kind: 'catalog', view: a.code === 'stock_out' ? 'out_of_stock' : 'low_stock' }) : module(a.module))}
              <button className={control} disabled={posting || review?.action === 'acknowledge'} type="button" onClick={() => void post({ action: 'acknowledge', code: a.code })}>{t('স্বীকার করুন', 'Acknowledge')}</button></div>
            <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); const owner = new FormData(e.currentTarget).get('assignee'); if (typeof owner === 'string') void post({ action: 'assign', code: a.code, assignee: owner }); }}>
              <label className="grid max-w-full gap-1 text-xs font-semibold">{t('দায়িত্বপ্রাপ্ত', 'Assign to')}<select name="assignee" className={control} required defaultValue=""><option value="">{t('অ্যাডমিন নির্বাচন করুন', 'Select an admin')}</option>{data.alertOwners.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
              <button className={control} disabled={posting} type="submit">{t('দায়িত্ব দিন', 'Assign')}</button>
            </form>
          </article>;
        })}</div>
      </section>
      {data.openReviews.filter(e => !data.alerts.some(a => a.code === e.target) && !data.alertCoverageGaps.some(code => code === e.target) && e.target in alertCopy).map(e => <form key={e.id} className={`${panel} space-y-3`} onSubmit={async event => {
        event.preventDefault(); const form = event.currentTarget; const values = new FormData(form);
        if (await post({ action: 'resolve', code: e.target, note: String(values.get('note')), evidenceRef: String(values.get('evidence')), ...(requiresTotp ? { totpCode: String(values.get('totp')) } : {}) })) form.reset();
      }}>
        <h3 className="font-semibold">{t('পর্যালোচনা বন্ধ করুন', 'Close review')} · {label(alertCopy[e.target as keyof typeof alertCopy].title)}</h3>
        <p className={small}>{t('বর্তমান গণনায় শর্তটি আর সক্রিয় নেই। যাচাই করা প্রমাণের রেফারেন্স দিন।', 'The condition is no longer detected. Enter the reference to the evidence you verified.')}</p>
        <label className="grid gap-1 text-sm font-semibold">{t('প্রমাণের রেফারেন্স', 'Evidence reference')}<input className={control} name="evidence" required minLength={3} maxLength={80} /></label>
        <label className="grid gap-1 text-sm font-semibold">{t('পর্যালোচনার কারণ', 'Review note')}<textarea className={control} name="note" required minLength={12} maxLength={240} /></label>
        {requiresTotp && <label className="grid gap-1 text-sm font-semibold">{t('অথেন্টিকেটর কোড', 'Authenticator code')}<input className={control} name="totp" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" /></label>}
        <button className={control} disabled={posting} type="submit">{t('পর্যালোচনা বন্ধ করুন', 'Close review')}</button>
      </form>)}
      <section className={panel}><h3 className="font-display text-lg font-semibold">{t('সতর্কতা পর্যালোচনার ইতিহাস', 'Alert review history')}</h3>{history(data.history.filter(e => e.action !== 'capture'))}</section>
    </>}
  </section>;
}