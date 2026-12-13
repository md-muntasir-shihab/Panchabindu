import * as React from 'react';
import { Activity, ArrowUpRight, BellRing, ChartNoAxesCombined, CircleCheck, Crown, Layers, Package, Radio, Scale, ShoppingCart, Target, Truck, Users, Wallet } from 'lucide-react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { ExecutiveModule, ExecutiveResponse } from '../../../../../lib/executive-contract';
import { formatPoishaToBdt } from '@/lib/money';
import { alertCopy, states } from './executive-copy';
import './dashboard-command.css';

type Props = { data: ExecutiveResponse; locale: 'bn' | 'en'; open: (module: ExecutiveModule) => void; inspect: (pane: 'briefing' | 'reconciliation' | 'alerts') => void; order: (orderNo: string) => void };
const palette = ['#16834a', '#3b82f6', '#f5b72e', '#ed6464', '#8b74d8', '#20ada8', '#93a6a0'];

export function DashboardCommandOverview({ data: d, locale, open, inspect, order }: Props) {
  const bn = locale === 'bn';
  const t = (b: string, e: string) => bn ? b : e;
  const n = (v: number | null) => v === null ? t('তথ্য নেই', 'Unavailable') : v.toLocaleString(bn ? 'bn-BD' : 'en-BD');
  const money = (v: number | null) => v === null ? n(null) : formatPoishaToBdt(v, locale);
  const compact = (v: number) => (v / 100).toLocaleString(bn ? 'bn-BD' : 'en-BD', { notation: 'compact', maximumFractionDigits: 1 });
  const [animate, setAnimate] = React.useState(false);
  React.useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setAnimate(!media.matches);
    update(); media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const gradient = React.useId().replace(/:/g, '');
  const p = d.period, prior = d.previous, b = d.balances;
  const tip = { backgroundColor: 'var(--color-bg)', color: 'var(--color-ink)', border: '1px solid var(--color-border)', borderRadius: 10, fontSize: 12 };
  const tick = { fill: 'var(--color-muted)', fontSize: 10 };
  const labelStatus = (status: string) => ({ delivered: t('ডেলিভার্ড', 'Delivered'), cancelled: t('বাতিল', 'Cancelled'), returned: t('ফেরত', 'Returned'), pending_confirmation: t('নিশ্চিতকরণ বাকি', 'Pending'), confirmed: t('নিশ্চিত', 'Confirmed'), packed: t('প্যাকড', 'Packed'), shipped: t('পাঠানো', 'Shipped'), out_for_delivery: t('ডেলিভারির পথে', 'Out for delivery'), return_initiated: t('রিটার্ন শুরু', 'Return initiated') }[status] ?? status.replaceAll('_', ' '));
  const panelTitle = (Icon: typeof Users, title: string, action?: () => void) => <div className="dc-panel-heading"><h3><Icon size={16} aria-hidden />{title}</h3>{action && <button type="button" onClick={action} className="dc-link">{t('দেখুন', 'View')}<ArrowUpRight size={13} aria-hidden /></button>}</div>;
  const empty = (text = t('এই সময়সীমায় কোনো রেকর্ড নেই।', 'No records in this period.')) => <p className="dc-empty">{text}</p>;
  const delta = (current: number | null, previous: number | null | undefined) => {
    if (previous === undefined) return t('বর্তমান স্থিতি', 'Current snapshot');
    if (current === null || previous === null) return t('তুলনার তথ্য নেই', 'Comparison unavailable');
    if (previous <= 0) return previous === current ? t('অপরিবর্তিত', 'No change') : t('আগের ভিত্তি নেই', 'No positive baseline');
    const value = (current - previous) / previous * 100;
    return `${value >= 0 ? '↗ +' : '↘ '}${value.toLocaleString(bn ? 'bn-BD' : 'en-BD', { maximumFractionDigits: 1 })}% ${t('আগের সময় থেকে', 'vs prior period')}`;
  };
  const kpis = [
    { title: t('দর্শক', 'Observed visitors'), value: p.visitors, previous: prior.visitors, icon: Users, module: 'analytics', tone: 'green', hint: t('সম্মতিভিত্তিক দর্শক; সম্পূর্ণ কভারেজ না থাকলে তথ্য নেই।', 'Consented unique visitors; unavailable when coverage is incomplete.') },
    { title: t('সক্রিয় সেশন', 'Active sessions'), value: d.activeSessions, icon: Radio, module: 'analytics', tone: 'teal', hint: t('গত ৫ মিনিটের হার্টবিট।', 'Consented heartbeats in the last five minutes.') },
    { title: t('মোট অর্ডার', 'Total orders'), value: p.orders, previous: prior.orders, icon: ShoppingCart, module: 'orders', tone: 'blue', hint: t('নির্বাচিত সময়ে তৈরি অর্ডার।', 'Orders placed in the selected date range.') },
    { title: t('ডেলিভার্ড বিক্রি', 'Delivered item sales'), value: p.grossSalesPoisha, previous: prior.grossSalesPoisha, icon: Package, module: 'orders', tone: 'green', money: true, hint: t('পণ্য সাবটোটাল; চার্জ ও ছাড়ের আগে।', 'Gross item subtotal before discounts; excludes shipping.') },
    { title: t('আনুমানিক মুনাফা / ক্ষতি', 'Est. profit / loss'), value: p.profitEstimatePoisha, previous: prior.profitEstimatePoisha, icon: ChartNoAxesCombined, module: 'finance', tone: 'violet', money: true, hint: t('কর-পূর্ব পরিচালনাগত অনুমান; GL P&L নয়।', 'Pre-VAT operational estimate, not a reconciled GL P&L.') },
    { title: t('ভেন্ডর পাওনা', 'Vendor liability'), value: b.pendingPoisha + b.lockedPoisha + b.availablePoisha, icon: Layers, module: 'vendor', tone: 'amber', money: true, hint: t('অপেক্ষমাণ + লকড + উত্তোলনযোগ্য।', 'Current pending + locked + withdrawable buckets.') },
    { title: t('কুরিয়ার পাওনা', 'Courier receivables'), value: b.codReceivablePoisha, icon: Truck, module: 'courier', tone: 'teal', money: true, hint: t('বর্তমান নথিভুক্ত নিট পাওনা; নগদ নয়।', 'Current recorded net receivables, not collected cash.') },
    { title: t('কম / শেষ স্টক', 'Low / out of stock'), value: b.stockLow + b.stockOut, icon: Package, module: 'stock', tone: 'rose', hint: t('আর্কাইভ নয় এমন পণ্যের ভ্যারিয়েন্ট।', 'Variants of non-archived products.') },
  ] as const;
  const statusData = d.orderStatuses.map(s => ({ name: labelStatus(s.status), value: s.count }));
  const liability = [{ name: t('অপেক্ষমাণ', 'Pending'), value: b.pendingPoisha }, { name: t('লকড', 'Locked'), value: b.lockedPoisha }, { name: t('উত্তোলনযোগ্য', 'Withdrawable'), value: b.availablePoisha }];
  const inventory = [{ name: t('স্টক আছে', 'In stock'), value: d.inventory.inStock }, { name: t('কম স্টক', 'Low stock'), value: d.inventory.lowStock }, { name: t('স্টক নেই', 'Out of stock'), value: d.inventory.outOfStock }];
  const totalInventory = inventory.reduce((sum, row) => sum + row.value, 0);
  const funnelLabels = { product_view: t('পণ্য দেখা', 'Product views'), add_to_cart: t('কার্টে যোগ', 'Add to cart'), checkout_step: t('চেকআউট ধাপের ইভেন্ট', 'Checkout step events') };
  const ratio = (value: number, total: number) => total > 0 ? `${(value / total * 100).toLocaleString(bn ? 'bn-BD' : 'en-BD', { maximumFractionDigits: 1 })}%` : '—';

  return <div className="dc-overview">
    <section aria-label={t('সময়সীমার সূচক', 'Period indicators')} className="dc-kpis">
      {kpis.map((k, i) => <article key={k.title} className={`dc-kpi dc-tone-${k.tone}`} style={{ '--dc-delay': `${i * 35}ms` } as React.CSSProperties}>
        <button type="button" aria-label={k.title} onClick={() => open(k.module)} title={k.hint}><span className="dc-icon"><k.icon size={17} aria-hidden /></span><span>{k.title}</span><ArrowUpRight size={13} className="dc-kpi-arrow" aria-hidden /></button>
        <p className="dc-kpi-value">{'money' in k && k.money ? money(k.value) : n(k.value)}</p>
        <p className="dc-kpi-change">{delta(k.value, 'previous' in k ? k.previous : undefined)}</p>
        <p className="dc-kpi-note">{k.hint}</p>
      </article>)}
    </section>

    <div className="dc-brief-grid">
      <section className="dc-panel">{panelTitle(Target, t('দৈনিক ব্রিফিং', 'Executive daily briefing'), () => inspect('briefing'))}
        <dl className="dc-brief-list">
          <div><dt>{t('গতকালের বিক্রি', 'Yesterday’s item sales')}</dt><dd>{money(d.yesterday.grossSalesPoisha)}</dd></div>
          <div><dt>{t('আজ নিশ্চিতকরণ বাকি', 'Today’s pending confirmation')}</dt><dd className="dc-pill dc-amber">{n(d.today.pendingConfirmation)}</dd></div>
          <div><dt><Crown size={14} aria-hidden />{t('শীর্ষ ভেন্ডর', 'Top vendor')}</dt><dd>{d.leaders.vendors[0] ? (bn ? d.leaders.vendors[0].nameBn : d.leaders.vendors[0].nameEn) : '—'}</dd></div>
        </dl>
        <div className="dc-priority"><span>{t('পরবর্তী করণীয়', 'Management priority')}</span><p>{d.alerts[0] ? alertCopy[d.alerts[0].code].next[bn ? 0 : 1] : t('বর্তমান রেকর্ড পর্যালোচনা করুন; সব বাহ্যিক সেটেলমেন্ট যাচাইকৃত নয়।', 'Review current records; external settlements are not all verified.')}</p></div>
      </section>
      <section className="dc-panel">{panelTitle(Scale, t('আর্থিক হিসাব মিল', 'Financial reconciliation center'), () => inspect('reconciliation'))}
        <div className="dc-reconcile-counts">{(['matched', 'amount_mismatch', 'unbalanced', 'unverified'] as const).map((s, i) => <button key={s} type="button" onClick={() => inspect('reconciliation')} className={`dc-reconcile-${i}`}><span>{states[s][bn ? 0 : 1]}</span><strong>{n(d.reconciliation.counts[s])}</strong></button>)}</div>
        <div className="dc-mini-row"><span>{t('পোস্টেড জার্নাল', 'Posted / reversed journals')}</span><strong>{n(d.reconciliation.trialBalance.posted)}</strong></div>
        <div className="dc-mini-row"><span>{t('মোট ডেবিট / ক্রেডিট', 'Total debit / credit')}</span><strong>{money(d.reconciliation.trialBalance.debitPoisha)} / {money(d.reconciliation.trialBalance.creditPoisha)}</strong></div>
        <p className="dc-footnote">{t('অভ্যন্তরীণ মিল ব্যাংক বা MFS সেটেলমেন্টের প্রমাণ নয়।', 'Internal matches do not confirm bank or MFS settlement.')}</p>
      </section>
      <section className="dc-panel">{panelTitle(BellRing, t('ব্যবসায়িক সতর্কতা', 'Business intelligence alerts'), () => inspect('alerts'))}
        {d.alerts.length ? <ul className="dc-alert-list">{d.alerts.slice(0, 4).map(a => <li key={a.code}><button type="button" onClick={() => inspect('alerts')}><span className={`dc-alert-dot dc-severity-${a.severity}`} /><span>{alertCopy[a.code].title[bn ? 0 : 1]}</span><span className={`dc-pill ${a.severity === 'critical' || a.severity === 'high' ? 'dc-rose' : 'dc-amber'}`}>{n(a.actual)}{a.unit === 'bp' ? ' bp' : a.unit === 'poisha' ? ' p' : ''}</span></button></li>)}</ul> : <p className="dc-empty"><CircleCheck size={20} aria-hidden />{t('সক্রিয় সতর্কতা নেই।', 'No active alerts detected.')}</p>}
        <p className="dc-footnote">{t('অসম্পূর্ণ প্রমাণের নিয়ম', 'Checks with incomplete evidence')}: {n(d.alertCoverageGaps.length)}</p>
      </section>
    </div>

    <div className="dc-chart-grid">
      <section className="dc-panel">{panelTitle(Users, t('দর্শকের ধারা', 'Visitor trend'), () => open('analytics'))}
        {d.series.some(s => s.visitors !== null) ? <div className="dc-chart"><ResponsiveContainer width="100%" height="100%" minWidth={0}><AreaChart data={d.series} accessibilityLayer title={t('দৈনিক সম্মতিভিত্তিক দর্শক', 'Daily consented visitors')} margin={{ top: 10, right: 12, bottom: 0, left: -18 }}>
          <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#32b368" stopOpacity={0.4} /><stop offset="100%" stopColor="#32b368" stopOpacity={0.02} /></linearGradient></defs>
          <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 4" /><XAxis dataKey="day" tickFormatter={v => String(v).slice(5)} tick={tick} minTickGap={24} /><YAxis tick={tick} allowDecimals={false} /><Tooltip contentStyle={tip} /><Area dataKey="visitors" name={t('দর্শক', 'Visitors')} type="monotone" stroke="#16834a" strokeWidth={2.5} fill={`url(#${gradient})`} connectNulls={false} isAnimationActive={animate} /></AreaChart></ResponsiveContainer></div> : empty(t('সম্মতিভিত্তিক analytics-এর সম্পূর্ণ কভারেজ নেই। কোনো অনুমান দেখানো হচ্ছে না।', 'Consented analytics coverage is incomplete. No estimated visitor counts are shown.'))}
      </section>
      <section className="dc-panel">{panelTitle(ShoppingCart, t('অর্ডারের অবস্থা', 'Order status'), () => open('orders'))}
        {p.orders ? <div className="dc-donut-layout"><div className="dc-donut"><ResponsiveContainer width="100%" height="100%" minWidth={0}><PieChart><Pie data={statusData} dataKey="value" innerRadius="67%" outerRadius="94%" paddingAngle={3} stroke="none" isAnimationActive={animate}>{statusData.map((row, i) => <Cell key={row.name} fill={palette[i % palette.length]} />)}</Pie><Tooltip contentStyle={tip} /></PieChart></ResponsiveContainer><div className="dc-donut-label"><strong>{n(p.orders)}</strong><span>{t('মোট অর্ডার', 'Total orders')}</span></div></div><ul className="dc-legend">{statusData.map((row, i) => <li key={row.name}><span style={{ background: palette[i % palette.length] }} /><span>{row.name}</span><strong>{n(row.value)}</strong></li>)}</ul></div> : empty()}
      </section>
      <section className="dc-panel dc-sales">{panelTitle(ChartNoAxesCombined, t('বিক্রি বনাম নথিভুক্ত খরচ', 'Sales vs recorded expenses'), () => open('finance'))}
        <div className="dc-chart"><ResponsiveContainer width="100%" height="100%" minWidth={0}><ComposedChart data={d.series} accessibilityLayer title={t('দৈনিক বিক্রি, খরচ ও আনুমানিক ফল', 'Daily sales, expenses and estimated result')} margin={{ top: 12, right: 12, bottom: 0, left: -5 }}>
          <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 4" /><XAxis dataKey="day" tickFormatter={v => String(v).slice(5)} tick={tick} minTickGap={24} /><YAxis width={48} tickFormatter={compact} tick={tick} /><Tooltip formatter={v => money(Number(v))} contentStyle={tip} />
          <Bar dataKey="grossSalesPoisha" name={t('বিক্রি', 'Sales')} fill="#16834a" radius={[3, 3, 0, 0]} isAnimationActive={animate} /><Bar dataKey="expensesPoisha" name={t('খরচ', 'Expenses')} fill="#92d66d" radius={[3, 3, 0, 0]} isAnimationActive={animate} /><Line dataKey="profitEstimatePoisha" name={t('আনুমানিক ফল', 'Estimated result')} stroke="#db8b19" strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={animate} />
        </ComposedChart></ResponsiveContainer></div><p className="dc-chart-key"><span>● {t('বিক্রি', 'Sales')}</span><span>● {t('খরচ', 'Expenses')}</span><span>━ {t('আনুমানিক ফল', 'Estimated result')}</span></p>
      </section>
      <section className="dc-panel">{panelTitle(Wallet, t('ভেন্ডর পাওনার বিভাজন', 'Vendor liability breakdown'), () => open('vendor'))}
        {liability.some(r => r.value !== 0) ? <div className="dc-chart"><ResponsiveContainer width="100%" height="100%" minWidth={0}><BarChart data={liability} accessibilityLayer title={t('বর্তমান ভেন্ডর পাওনা', 'Current vendor liabilities')} margin={{ left: -8, right: 12, top: 12 }}><CartesianGrid vertical={false} stroke="var(--color-border)" /><XAxis dataKey="name" tick={tick} interval={0} /><YAxis width={50} tickFormatter={compact} tick={tick} /><Tooltip formatter={v => money(Number(v))} contentStyle={tip} /><Bar dataKey="value" name={t('পাওনা', 'Liability')} radius={[4, 4, 0, 0]} isAnimationActive={animate}>{liability.map((r, i) => <Cell key={r.name} fill={['#16834a', '#f5b72e', '#20ada8'][i]} />)}</Bar></BarChart></ResponsiveContainer></div> : empty()}
      </section>
      <section className="dc-panel">{panelTitle(Target, t('গ্রাহক কার্যক্রম', 'Customer activity'))}<p className="dc-footnote">{t('স্বতন্ত্র গ্রাহকের funnel নয়; সম্মতিভিত্তিক ইভেন্টের সংখ্যা।', 'Consented event counts, not a unique-customer conversion funnel.')}</p>
        <ol className="dc-funnel">{d.funnel.map((row, i) => <li key={row.step} style={{ width: `${100 - i * 14}%`, background: ['#125c39', '#176a40', '#285f43'][i] }}><span>{funnelLabels[row.step]}</span><strong>{n(row.count)}</strong></li>)}</ol>
      </section>
      <section className="dc-panel">{panelTitle(Activity, t('মূল সূচক', 'Key metrics snapshot'))}
        <dl className="dc-brief-list"><div><dt>{t('গড় ডেলিভার্ড অর্ডার মূল্য', 'Avg. delivered item value')}</dt><dd>{p.delivered && p.grossSalesPoisha !== null ? money(Math.round(p.grossSalesPoisha / p.delivered)) : '—'}</dd></div><div><dt>{t('রিটার্ন / বাতিলের হার', 'Return / cancel rate')}</dt><dd>{ratio(p.returned + p.cancelled, p.orders)}</dd></div><div><dt>{t('ছাড়ের পর মার্জিন', 'Post-discount margin')}</dt><dd>{p.marginPoisha !== null && p.grossSalesPoisha !== null ? ratio(p.marginPoisha, p.grossSalesPoisha) : '—'}</dd></div><div><dt>{t('ফিরে আসা গ্রাহক', 'Returning customers')}</dt><dd>{n(p.returningCustomers)} / {n(p.identifiedCustomers)}</dd></div></dl>
      </section>
    </div>

    <div className="dc-bottom-grid">
      {(['vendors', 'products'] as const).map((key, i) => <section className="dc-panel" key={key}>{panelTitle(i ? Package : Crown, i ? t('শীর্ষ পণ্য', 'Top products') : t('ভেন্ডর পারফরম্যান্স', 'Vendor performance'), () => open(i ? 'stock' : 'vendor'))}
        {d.leaders[key].length ? <ol className="dc-ranking">{d.leaders[key].map((row, index) => <li key={row.id}><span className="dc-rank">{index + 1}</span><span>{bn ? row.nameBn : row.nameEn}</span><strong>{money(row.grossSalesPoisha)}</strong></li>)}</ol> : empty(t('এই সময়ে ডেলিভার্ড অর্ডার লাইন নেই।', 'No delivered order lines in this range.'))}
      </section>)}
      <section className="dc-panel">{panelTitle(ShoppingCart, t('সাম্প্রতিক অর্ডার', 'Recent orders'), () => open('orders'))}
        {d.recentOrders.length ? <ul className="dc-orders">{d.recentOrders.map(row => <li key={row.orderNo}><button type="button" onClick={() => order(row.orderNo)}><span><strong>{row.orderNo}</strong><small>{labelStatus(row.status)}</small></span><b>{money(row.subtotalPoisha)}</b><ArrowUpRight size={13} aria-hidden /></button></li>)}</ul> : empty()}
      </section>
      <section className="dc-panel">{panelTitle(Package, t('ইনভেন্টরির অবস্থা', 'Inventory health'), () => open('stock'))}
        <dl className="dc-inventory">{inventory.map((row, i) => <div key={row.name}><dt><span style={{ background: palette[[0, 2, 3][i]] }} />{row.name}</dt><dd>{n(row.value)}<small>{ratio(row.value, totalInventory)}</small></dd></div>)}</dl>
        <p className="dc-footnote">{t('বর্তমান ভ্যারিয়েন্টের সংখ্যা; পণ্যের মোট ইউনিট নয়।', 'Current variant counts, not total inventory units.')}</p>
      </section>
    </div>
    <p className="dc-data-note">{t('সূত্র: সংরক্ষিত ব্যবসায়িক রেকর্ড · সময়: এশিয়া/ঢাকা · বিক্রি অর্ডার তৈরির তারিখ ও বর্তমান অবস্থা অনুযায়ী। অজানা তথ্যকে শূন্য বা নমুনা ডেটা দিয়ে পূরণ করা হয়নি।', 'Source: persisted business records · Asia/Dhaka · Sales use order placement cohorts and current status. Unknown values are never replaced with zeros or sample data.')}</p>
    <details className="dc-panel"><summary className="cursor-pointer text-sm font-semibold">{t('সম্পূর্ণ সূচক ও চার্টের ডেটা', 'All indicators & chart data')}</summary>
      <dl className="dc-brief-list">{[
        [t('ডেলিভার্ড অর্ডার', 'Delivered orders'), n(p.delivered)],
        [t('মোট প্ল্যাটফর্ম কমিশন', 'Gross platform commission'), money(p.commissionPoisha)],
        [t('ছাড়ের পর মার্জিন', 'Platform margin after discounts'), money(p.marginPoisha)],
        [t('নথিভুক্ত খরচ', 'Recorded expenses'), money(p.expensesPoisha)],
        [t('নথিভুক্ত পেআউট', 'Gross recorded payouts'), money(b.recordedPayoutPoisha)],
        [t('আনুমানিক তারল্য — ব্যাংক ব্যালান্স নয়', 'Estimated liquidity — not a bank balance'), money(b.estimatedCashPoisha)],
        [t('অপেক্ষমাণ পেআউট', 'Pending payouts'), n(b.pendingPayouts)],
      ].map(([title, value]) => <div key={title}><dt>{title}</dt><dd>{value}</dd></div>)}</dl>
      <div className="mt-4 overflow-x-auto"><table className="w-full text-left text-xs"><caption className="mb-2 text-left font-semibold">{t('দিনভিত্তিক মান — চার্টের বিকল্প', 'Daily values — chart alternative')}</caption><thead><tr>{[t('তারিখ', 'Date'), t('অর্ডার', 'Orders'), t('দর্শক', 'Visitors'), t('বিক্রি', 'Item sales'), t('খরচ', 'Expenses'), t('আনুমানিক ফল', 'Est. result')].map(h => <th key={h} scope="col" className="p-2">{h}</th>)}</tr></thead><tbody>{d.series.map(row => <tr className="border-t border-border" key={row.day}><th scope="row" className="whitespace-nowrap p-2 font-normal">{row.day}</th><td className="p-2">{n(row.orders)}</td><td className="p-2">{n(row.visitors)}</td><td className="p-2">{money(row.grossSalesPoisha)}</td><td className="p-2">{money(row.expensesPoisha)}</td><td className="p-2">{money(row.profitEstimatePoisha)}</td></tr>)}</tbody></table></div>
    </details>
  </div>;
}