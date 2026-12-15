import * as React from 'react';
import { Button } from '@/components/ui/primitives';
import { adminFetch } from '@/lib/admin/admin-fetch';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { formatPoishaToBdt } from '@/lib/money';

type Vendor = { id: string; code: string; nameBn: string; nameEn: string | null };
type Entry = {
  id: string;
  at: string;
  actor: string;
  action: string;
  category: keyof typeof categories;
  source: 'audit' | 'ledger';
  vendors: Vendor[];
  reference: string | null;
  amountPoisha: number | null;
  reason: string | null;
  bucket: string | null;
};

const categories = {
  escrow: ['এসক্রো ছাড়', 'Escrow releases'],
  payout: ['পেআউট', 'Payouts'],
  ledger: ['লেজার', 'Ledger'],
  stock: ['স্টক ও মূল্য', 'Stock & pricing'],
  profile: ['প্রোফাইল ও অনুমতি', 'Profile & permissions'],
  kyc: ['KYC', 'KYC'],
  orders: ['অর্ডার ও রিটার্ন', 'Orders & returns'],
  support: ['সহায়তা', 'Support'],
} as const;

const actionNames: Record<string, [string, string]> = {
  VENDOR_ESCROW_EARLY_RELEASE: ['আগাম এসক্রো ছাড়', 'Early escrow release'],
  ESCROW_MATURITY_BATCH_EXECUTED: ['মেয়াদ শেষে এসক্রো ছাড়', 'Escrow maturity batch'],
  EARNING_MATURED: ['উত্তোলনযোগ্য ব্যালেন্সে জমা', 'Credit to withdrawable balance'],
  EARNING_LOCKED: ['আয় লক করা হয়েছে', 'Earnings locked'],
  EARNING_PENDING: ['অপেক্ষমাণ আয়', 'Pending earnings'],
  MANUAL_ADJUSTMENT: ['হিসাব সমন্বয়', 'Ledger adjustment'],
  VENDOR_PAYOUT_REQUESTED: ['পেআউট অনুরোধ', 'Payout requested'],
  VENDOR_PAYOUT_APPROVE: ['পেআউট অনুমোদিত', 'Payout approved'],
  VENDOR_PAYOUT_MARK_PAID: ['পেআউট পরিশোধিত হিসেবে রেকর্ড', 'Payout recorded as paid'],
  VENDOR_PAYOUT_REJECT: ['পেআউট বাতিল', 'Payout rejected'],
  VENDOR_ONBOARDED_15Q: ['ভেন্ডর তৈরি', 'Vendor created'],
  VENDOR_PROFILE_UPDATED_BY_ADMIN: ['প্রোফাইল হালনাগাদ', 'Profile updated'],
  VENDOR_CAPABILITIES_UPDATED: ['কাজের অনুমতি হালনাগাদ', 'Capabilities updated'],
  VENDOR_VISIBILITY_UPDATED: ['দেখার অনুমতি হালনাগাদ', 'Visibility updated'],
  VENDOR_PROFILE_CHANGE_REQUESTED: ['প্রোফাইল পরিবর্তনের অনুরোধ', 'Profile change requested'],
  VENDOR_REQUEST_APPROVED: ['ভেন্ডর অনুরোধ অনুমোদিত', 'Vendor request approved'],
  VENDOR_REQUEST_REJECTED: ['ভেন্ডর অনুরোধ বাতিল', 'Vendor request rejected'],
  CONSIGNMENT_LOT_SUBMITTED: ['চালান জমা', 'Consignment submitted'],
  CONSIGNMENT_INTAKE_RECORDED: ['স্টক গ্রহণ রেকর্ড', 'Stock intake recorded'],
  VENDOR_PRICE_PROPOSAL_SUBMITTED: ['মূল্য প্রস্তাব জমা', 'Price proposal submitted'],
  VENDOR_KYC_SUBMITTED: ['KYC জমা', 'KYC submitted'],
  VENDOR_KYC_APPROVED: ['KYC অনুমোদিত', 'KYC approved'],
  VENDOR_KYC_REJECTED: ['KYC বাতিল', 'KYC rejected'],
  VENDOR_SUPPORT_CREATED: ['সহায়তা টিকিট তৈরি', 'Support ticket opened'],
  VENDOR_SUPPORT_REPLIED: ['সহায়তা টিকিটে উত্তর', 'Support ticket replied to'],
  VENDOR_SUPPORT_CLOSED: ['সহায়তা টিকিট বন্ধ', 'Support ticket closed'],
};
const bucketNames: Record<string, [string, string]> = {
  pending: ['অপেক্ষমাণ', 'Pending'],
  locked: ['লকড', 'Locked'],
  available: ['উত্তোলনযোগ্য', 'Withdrawable'],
  payout_hold: ['পেআউট হোল্ড', 'Payout hold'],
};
const field = 'block w-full min-h-11 min-w-0 rounded-[var(--radius-sm)] border border-border bg-bg px-2 text-base text-ink focus-visible:outline-2 focus-visible:outline-ink sm:text-sm';

export function VendorHistoryPanel({ locale, initialVendorId, refreshKey, onProfile, canOpenProfile }: {
  locale: 'bn' | 'en';
  initialVendorId: string;
  refreshKey: number;
  onProfile: (id: string) => void;
  canOpenProfile: (id: string) => boolean;
}) {
  const t = (bn: string, en: string) => locale === 'bn' ? bn : en;
  const idx = locale === 'bn' ? 0 : 1;
  const [draft, setDraft] = React.useState({ vendorId: initialVendorId, category: '', from: '', to: '', q: '' });
  const [filters, setFilters] = React.useState(draft);
  const [page, setPage] = React.useState(1);
  const [retry, setRetry] = React.useState(0);
  const [directory, setDirectory] = React.useState<Vendor[]>([]);
  const [result, setResult] = React.useState<{ entries: Entry[]; total: number; pageSize: number } | null>(null);
  const [status, setStatus] = React.useState<'loading' | 'error' | 'ready'>('loading');

  React.useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ history: '1', page: String(page) });
    for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
    setStatus('loading');
    void (async () => {
      try {
        const response = await adminFetch(`/api/admin/vendors?${params}`, { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) throw new Error('history');
        const data = await response.json();
        if (controller.signal.aborted) return;
        setDirectory(data.vendors);
        setResult(data);
        setStatus('ready');
      } catch {
        if (!controller.signal.aborted) setStatus('error');
      }
    })();
    return () => controller.abort();
  }, [filters, page, refreshKey, retry]);

  const date = new Intl.DateTimeFormat(locale === 'bn' ? 'bn-BD' : 'en-GB', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka',
  });
  const vendorName = (vendor: Vendor) => (locale === 'en' ? vendor.nameEn || vendor.nameBn : vendor.nameBn) || vendor.code;
  const lastPage = Math.max(1, Math.ceil((result?.total ?? 0) / (result?.pageSize ?? 25)));

  return (
    <section aria-labelledby="vendor-history-heading" className="min-w-0 space-y-4">
      <header>
        <h2 id="vendor-history-heading" className="font-bold text-ink">{t('ভেন্ডর হিস্টোরি', 'Vendor history')}</h2>
        <p className="mt-1 text-sm text-muted">{t(
          'রেকর্ড করা কাজ ও হিসাব, নতুনটি আগে। সময় বাংলাদেশ অনুযায়ী। একই কাজের অডিট এবং লেজার এন্ট্রি আলাদা রেকর্ড।',
          'Recorded activity, newest first, in Bangladesh time. An action and its accounting entries are separate records.'
        )}</p>
      </header>
      <form className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" onSubmit={event => {
        event.preventDefault();
        setPage(1);
        setFilters({ ...draft });
      }}>
        <label className="min-w-0 space-y-1 text-sm">
          <span>{t('ভেন্ডর', 'Vendor')}</span>
          <select className={field} value={draft.vendorId} onChange={e => setDraft({ ...draft, vendorId: e.target.value })}>
            <option value="">{t('সব ভেন্ডর', 'All vendors')}</option>
            {draft.vendorId && !directory.some(v => v.id === draft.vendorId) && <option value={draft.vendorId}>{draft.vendorId}</option>}
            {directory.map(v => <option key={v.id} value={v.id}>{v.code} · {vendorName(v)}</option>)}
          </select>
        </label>
        <label className="min-w-0 space-y-1 text-sm">
          <span>{t('কাজের ধরন', 'Activity type')}</span>
          <select className={field} value={draft.category} onChange={e => setDraft({ ...draft, category: e.target.value })}>
            <option value="">{t('সব কাজ', 'All activity')}</option>
            {Object.entries(categories).map(([value, label]) => <option key={value} value={value}>{label[idx]}</option>)}
          </select>
        </label>
        <label className="min-w-0 space-y-1 text-sm">
          <span>{t('খুঁজুন (ভেন্ডর, রেফারেন্স বা ব্যবহারকারী)', 'Search (vendor, reference or user)')}</span>
          <input className={field} type="search" maxLength={120} value={draft.q} onChange={e => setDraft({ ...draft, q: e.target.value })} />
        </label>
        <label className="min-w-0 space-y-1 text-sm">
          <span>{t('শুরুর তারিখ', 'From date')}</span>
          <input className={field} type="date" max={draft.to || undefined} value={draft.from} onChange={e => setDraft({ ...draft, from: e.target.value })} />
        </label>
        <label className="min-w-0 space-y-1 text-sm">
          <span>{t('শেষ তারিখ', 'To date')}</span>
          <input className={field} type="date" min={draft.from || undefined} value={draft.to} onChange={e => setDraft({ ...draft, to: e.target.value })} />
        </label>
        <div className="flex items-end"><Button type="submit">{t('ফিল্টার প্রয়োগ করুন', 'Apply filters')}</Button></div>
      </form>
      {status === 'loading' && <p role="status">{t('হিস্টোরি লোড হচ্ছে…', 'Loading history…')}</p>}
      {status === 'error' && <div className="space-y-2">
        <p role="alert">{t('হিস্টোরি পাওয়া যায়নি।', 'History is unavailable.')}</p>
        <Button variant="secondary" onClick={() => setRetry(n => n + 1)}>{t('আবার চেষ্টা করুন', 'Retry')}</Button>
      </div>}
      {status === 'ready' && result && (
        <>
          <p role="status" className="text-sm text-muted">
            {result.total ? t(`${formatLocaleNumber(result.total, locale)}টি রেকর্ড`, `${formatLocaleNumber(result.total, locale)} records`)
              : t('এই ফিল্টারে কোনো রেকর্ড নেই।', 'No records match these filters.')}
          </p>
          <ol className="space-y-2">
            {result.entries.map(row => {
              const title = actionNames[row.action]?.[idx] ?? categories[row.category][idx];
              return <li key={`${row.source}:${row.id}`} className="space-y-1 break-words rounded-[var(--radius-md)] border border-border bg-surface p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <h3 className="font-semibold text-ink">{title}</h3>
                  <time dateTime={row.at} className="text-sm text-muted">{date.format(new Date(row.at))}</time>
                </div>
                <p className="text-sm text-muted">{row.source === 'ledger' ? t('হিসাব এন্ট্রি', 'Accounting entry') : t('অডিট', 'Audit')} · {row.actor ? `@${row.actor}` : '—'}
                  {row.reference && <> · {row.reference}</>}
                </p>
                {row.vendors.length ? <ul className="flex flex-wrap gap-x-3">
                  {row.vendors.map(v => <li key={v.id} className="min-w-0">
                    {canOpenProfile(v.id) ? <button type="button" className="min-h-11 text-left text-sm font-semibold text-ink underline focus-visible:outline-2" onClick={() => onProfile(v.id)}>
                      {v.code} · {vendorName(v)}
                    </button> : <span>{v.code} · {vendorName(v)}</span>}
                  </li>)}
                </ul> : <p className="text-sm text-muted">{t('কোনো নির্দিষ্ট ভেন্ডর যুক্ত নেই', 'No specific vendor linked')}</p>}
                {row.amountPoisha !== null && <p className="text-sm font-semibold tabular-nums">
                  {formatPoishaToBdt(row.amountPoisha, locale)}
                  {row.bucket && <> · {bucketNames[row.bucket]?.[idx] ?? row.bucket}</>}
                </p>}
                {row.reason && <p className="text-sm">{t('কারণ:', 'Reason:')} {row.reason}</p>}
                {row.action === 'VENDOR_ESCROW_EARLY_RELEASE' && <p className="text-sm text-muted">{t('লকড থেকে উত্তোলনযোগ্য। টাকা পাঠানো হয়নি।', 'Locked → withdrawable. No money sent.')}</p>}
                {!actionNames[row.action] && <code className="text-xs text-muted">{row.action}</code>}
              </li>;
            })}
          </ol>
          {(lastPage > 1 || page > 1) && <nav className="flex flex-wrap items-center gap-3" aria-label={t('হিস্টোরির পৃষ্ঠা', 'History pages')}>
            <Button variant="secondary" disabled={page === 1} onClick={() => setPage(n => n - 1)}>{t('আগের পৃষ্ঠা', 'Previous')}</Button>
            <span className="text-sm">{formatLocaleNumber(page, locale)} / {formatLocaleNumber(lastPage, locale)}</span>
            <Button variant="secondary" disabled={page >= lastPage} onClick={() => setPage(n => n + 1)}>{t('পরের পৃষ্ঠা', 'Next')}</Button>
          </nav>}
        </>
      )}
    </section>
  );
}
