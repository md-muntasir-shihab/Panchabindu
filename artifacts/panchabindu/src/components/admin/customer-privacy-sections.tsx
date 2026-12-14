/**
 * Customer 360 — Activity + Privacy tab components for the profile view.
 * Privacy-by-default: the full phone is fetched ONLY on explicit Reveal, which
 * the server audit-logs (CUSTOMER_PII_REVEALED) before returning it.
 * Activity events are consent-gated; without a linked+consented visitor id the
 * list stays empty. Events come from GET /api/admin/customer-privacy?phoneKey=…,
 * assembled on the server from consented visitor links only.
 */
import * as React from 'react';
import { Eye, Download, ShieldCheck } from 'lucide-react';
import { Button, EmptyState } from '../ui/primitives';
import { formatLocaleDateTime } from '@/lib/i18n/dictionaries';

export interface CustomerActivityEvent {
  ts: number;
  type: string;
  path?: string | null;
  productId?: string | null;
  dwellSeconds?: number | null;
  scrollPct?: number | null;
}

export interface CustomerConsentRecord {
  choice: 'accept' | 'decline' | 'choose';
  version: number;
  recordedAt: string;
}

const ACTIVITY_TYPE_LABELS: Record<string, { bn: string; en: string }> = {
  page_view: { bn: 'পেজ ভিউ', en: 'Page view' },
  product_view: { bn: 'পণ্য দেখেছে', en: 'Viewed product' },
  product_dwell: { bn: 'পণ্যে সময়', en: 'Product dwell' },
  add_to_cart: { bn: 'কার্টে যোগ', en: 'Add to cart' },
  checkout_step: { bn: 'চেকআউট ধাপ', en: 'Checkout step' },
  search: { bn: 'সার্চ', en: 'Search' },
};

const CONSENT_LABELS: Record<string, { bn: string; en: string }> = {
  accept: { bn: 'গৃহীত', en: 'Accepted' },
  decline: { bn: 'প্রত্যাখ্যাত', en: 'Declined' },
  choose: { bn: 'নির্বাচিত', en: 'Chosen' },
};

function t(bn: string, en: string, locale: 'bn' | 'en'): string {
  return locale === 'bn' ? bn : en;
}

/**
 * Privacy section: consent record + masked-by-default reveal + DSR export button.
 * All mutations go through POST /api/admin/customer-privacy which audit-logs server-side.
 */
export function CustomerPrivacySection({
  phoneKey,
  displayPhone,
  locale,
  consent,
  busyKey,
  canAnonymize,
  onReveal,
  onExport,
  onAnonymize,
}: {
  phoneKey: string;
  displayPhone: string;
  locale: 'bn' | 'en';
  consent: CustomerConsentRecord | null;
  busyKey: string | null;
  /** anonymise is super-admin only, mirroring the server check */
  canAnonymize: boolean;
  onReveal: () => Promise<string | null>;
  onExport: () => Promise<boolean | void>;
  onAnonymize: () => Promise<{ ordersScrubbed: number } | null>;
}) {
  const [revealed, setRevealed] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [confirmAnonymize, setConfirmAnonymize] = React.useState(false);
  const [anonymized, setAnonymized] = React.useState<number | null>(null);

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {/* Consent record */}
      <div className="rounded-2xl border border-border bg-surface p-5 shadow-[var(--shadow-xs)] space-y-2">
        <p className="text-xs font-semibold flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4" aria-hidden="true" />
          {t('অ্যানালিটিক্স সম্মতি', 'Analytics consent', locale)}
        </p>
        {consent ? (
          <p className="text-xs text-muted">
            {CONSENT_LABELS[consent.choice]?.[locale] ?? consent.choice} · v{consent.version} ·{' '}
            {formatLocaleDateTime(consent.recordedAt, locale)}
          </p>
        ) : (
          <p className="text-xs text-muted">
            {t(
              'কোনো সম্মতি রেকর্ড নেই — আচরণ-ট্র্যাকিং লিংক নিষ্ক্রিয়।',
              'No consent record — behavior tracking link is inactive.',
              locale,
            )}
          </p>
        )}
      </div>

      {/* Masked-by-default reveal */}
      <div className="rounded-2xl border border-border bg-surface p-5 shadow-[var(--shadow-xs)] space-y-2">
        <p className="text-xs font-semibold">{t('ফোন নম্বর', 'Phone number', locale)}</p>
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-mono text-sm tabular-nums">{revealed ?? displayPhone}</span>
          {!revealed && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-[44px]"
              disabled={busy || busyKey === `c360-reveal:${phoneKey}`}
              onClick={() => {
                setBusy(true);
                setError(null);
                void onReveal()
                  .then((full) => {
                    if (full) setRevealed(full);
                    else setError(t('রিভিল ব্যর্থ হয়েছে।', 'Reveal failed.', locale));
                  })
                  .finally(() => setBusy(false));
              }}
            >
              <Eye className="w-4 h-4" aria-hidden="true" />
              {t('দেখুন (লগ হবে)', 'Reveal (logged)', locale)}
            </Button>
          )}
        </div>
        <p className="text-[11px] text-muted">
          {t(
            'প্রতিটি রিভিল অ্যাপেন্ড-অনলি অডিট লগে সংরক্ষিত হয়।',
            'Every reveal is written to the append-only audit log.',
            locale,
          )}
        </p>
      </div>

      {/* DSR export */}
      <div className="rounded-2xl border border-border bg-surface p-5 shadow-[var(--shadow-xs)] space-y-2">
        <p className="text-xs font-semibold">
          {t('নিজের তথ্য এক্সপোর্ট (DSR)', 'Export my data (DSR)', locale)}
        </p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="min-h-[44px]"
          disabled={busy || busyKey === `c360-export:${phoneKey}`}
          onClick={() => {
            setBusy(true);
            setError(null);
            void onExport()
              .then((ok) => {
                if (ok === false) setError(t('এক্সপোর্ট ব্যর্থ হয়েছে।', 'Export failed.', locale));
              })
              .catch(() => setError(t('এক্সপোর্ট ব্যর্থ হয়েছে।', 'Export failed.', locale)))
              .finally(() => setBusy(false));
          }}
        >
          <Download className="w-4 h-4" aria-hidden="true" />
          {t('JSON ডাউনলোড', 'Download JSON', locale)}
        </Button>
      </div>

      {/* Anonymise (erasure) — irreversible, so it asks for a second click */}
      <div className="rounded-2xl border border-danger/40 bg-surface p-5 shadow-[var(--shadow-xs)] space-y-2">
        <p className="text-xs font-semibold text-danger">
          {t('পরিচয় মুছুন (Anonymise)', 'Erase identity (anonymise)', locale)}
        </p>
        <p className="text-[11px] text-muted">
          {t(
            'নাম, ফোন ও ঠিকানা মুছে যাবে। অর্ডার, টাকা ও ট্যাক্স রেকর্ড অপরিবর্তিত থাকবে। এটি ফেরানো যাবে না।',
            'Name, phone and address are erased. Orders, money and tax records stay intact. This cannot be undone.',
            locale,
          )}
        </p>
        {anonymized !== null ? (
          <p role="status" className="text-xs text-success">
            {t(
              `সম্পন্ন — ${anonymized}টি অর্ডারের পরিচয় মুছে ফেলা হয়েছে।`,
              `Done — identity erased on ${anonymized} order(s).`,
              locale,
            )}
          </p>
        ) : !canAnonymize ? (
          <p className="text-[11px] text-muted">
            {t('শুধুমাত্র সুপার অ্যাডমিন এই কাজটি করতে পারবেন।', 'Only a super admin can do this.', locale)}
          </p>
        ) : confirmAnonymize ? (
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              type="button"
              size="sm"
              variant="danger"
              className="min-h-[44px]"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                setError(null);
                void onAnonymize()
                  .then((result) => {
                    if (result) {
                      setAnonymized(result.ordersScrubbed);
                      setConfirmAnonymize(false);
                      setRevealed(null);
                    } else setError(t('মুছে ফেলা যায়নি।', 'Anonymise failed.', locale));
                  })
                  .finally(() => setBusy(false));
              }}
            >
              {t('হ্যাঁ, মুছে ফেলুন', 'Yes, erase', locale)}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-[44px]"
              disabled={busy}
              onClick={() => setConfirmAnonymize(false)}
            >
              {t('বাতিল', 'Cancel', locale)}
            </Button>
          </div>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-[44px] text-danger"
            disabled={busy || busyKey === `c360-anonymize:${phoneKey}`}
            onClick={() => setConfirmAnonymize(true)}
          >
            {t('পরিচয় মুছুন', 'Erase identity', locale)}
          </Button>
        )}
      </div>

      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Activity section: consent-gated browsing timeline (products viewed with dwell,
 * searches, cart adds), newest first, last 90 days. Events arrive pre-filtered
 * server-side; without consent this list is empty by design.
 */
export function CustomerActivitySection({
  events,
  locale,
}: {
  events: CustomerActivityEvent[];
  locale: 'bn' | 'en';
}) {
  if (events.length === 0) {
    return (
      <EmptyState
        title={t('আচরণ-অ্যাক্টিভিটি নেই', 'No behavior activity', locale)}
        description={t(
          'গ্রাহক সম্মতি না দিলে বা লিংক না হলে এই তালিকা ইচ্ছাকৃতভাবে খালি থাকে। অর্ডার-ভিত্তিক ইতিহাস "সম্পূর্ণ টাইমলাইন" ট্যাবে আছে।',
          'Without customer consent or a linked visitor, this list stays empty by design. Order-based history is in the Timeline tab.',
          locale,
        )}
      />
    );
  }
  return (
    <div className="rounded-2xl border border-border bg-surface p-5 shadow-[var(--shadow-xs)]">
      <ol className="relative ml-2 space-y-4 border-l border-border pl-6">
      {events.map((e, i) => (
        <li key={`${e.ts}-${i}`} className="relative space-y-0.5">
          <span
            aria-hidden="true"
            className="absolute -left-[29px] top-1.5 w-2 h-2 rounded-full bg-border border border-surface"
          />
          <p className="text-xs font-semibold">
            {ACTIVITY_TYPE_LABELS[e.type]?.[locale] ?? e.type}
            {e.productId ? <span className="font-mono text-muted"> · {e.productId}</span> : null}
            {e.dwellSeconds !== undefined ? (
              <span className="text-muted"> · {e.dwellSeconds}s</span>
            ) : null}
          </p>
          <time className="text-[11px] text-muted tabular-nums">
            {formatLocaleDateTime(new Date(e.ts).toISOString(), locale)}
          </time>
        </li>
      ))}
      </ol>
    </div>
  );
}
