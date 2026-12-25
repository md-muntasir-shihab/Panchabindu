'use client';

import * as React from 'react';
import { AlertTriangle, CheckCircle2, Clock, ExternalLink, Lock, Unlock } from 'lucide-react';
import { Button } from '@/components/ui/primitives';
import type { ImmutableVendorLedgerRecord } from '@/lib/admin/phase4b-service';
import { poishaToExactTakaString, tryParseNonNegativeTakaToPoisha } from '@/lib/admin/money-input';
import { formatPoishaToBdt } from '@/lib/money';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';

export type LockedEscrowDiagnosticStatus =
  | 'ready_to_release'
  | 'in_hold_countdown'
  | 'awaiting_remittance'
  | 'blocked';

export interface LockedEscrowDiagnosticItem {
  sourceLedgerEntryId: string;
  vendorId: string;
  vendorCode: string;
  vendorNameBn: string;
  orderNo: string;
  originalLockedPoisha: number;
  alreadyUnlockedPoisha: number;
  remainingLockedPoisha: number;
  deliveredAt: string | null;
  maturesAt: string | null;
  remainingMs: number;
  remainingDays: number;
  isPastMaturity: boolean;
  requiresRemittance: boolean;
  collectionStatus: 'cod_remitted' | 'cod_awaiting_remittance' | 'prepaid_verified' | 'prepaid_unverified';
  status: LockedEscrowDiagnosticStatus;
  blockerCode: string | null;
  blockerBn: string | null;
  blockerEn: string | null;
  courierProvider: string | null;
  orderPaymentStatus: string | null;
  orderStatus: string | null;
}

export interface LockedEscrowDiagnosticsSummary {
  totalLockedOrders: number;
  readyCount: number;
  readyAmountPoisha: number;
  countdownCount: number;
  countdownAmountPoisha: number;
  awaitingRemittanceCount: number;
  awaitingRemittanceAmountPoisha: number;
  blockedCount: number;
  blockedAmountPoisha: number;
  overdueAwaitingRemittanceCount: number;
  overdueAwaitingRemittanceAmountPoisha: number;
  items: LockedEscrowDiagnosticItem[];
}

const inputCls =
  'block w-full min-h-11 rounded-[var(--radius-sm)] border border-border bg-bg px-3 py-2 text-base text-ink focus-visible:outline-2 focus-visible:outline-ink sm:text-sm';

function fmtShortDate(iso: string | null | undefined, locale: 'bn' | 'en'): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(locale === 'bn' ? 'bn-BD' : 'en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Dhaka',
  });
}

function statusMeta(status: LockedEscrowDiagnosticStatus, locale: 'bn' | 'en') {
  const bn = locale === 'bn';
  switch (status) {
    case 'ready_to_release':
      return {
        label: bn ? 'মুক্তির জন্য প্রস্তুত' : 'Ready to release',
        cls: 'border-success/40 bg-success/10 text-success-ink',
        Icon: CheckCircle2,
      };
    case 'in_hold_countdown':
      return {
        label: bn ? 'হোল্ড চলছে' : 'Hold active',
        cls: 'border-border bg-bg text-ink',
        Icon: Clock,
      };
    case 'awaiting_remittance':
      return {
        label: bn ? 'রেমিট্যান্সের অপেক্ষায়' : 'Awaiting remittance',
        cls: 'border-warning/40 bg-warning/10 text-warning-ink',
        Icon: AlertTriangle,
      };
    default:
      return {
        label: bn ? 'ব্লকড' : 'Blocked',
        cls: 'border-danger/40 bg-danger/10 text-ink',
        Icon: Lock,
      };
  }
}

export function VendorEscrowReleaseForm({
  vendorId,
  locale,
  ledgerEntries,
  diagnosticsItems,
  currentUserRequiresTotp,
  busy,
  postWorkspace,
  onOpenOrderDetails,
}: {
  vendorId: string;
  locale: 'bn' | 'en';
  ledgerEntries: ImmutableVendorLedgerRecord[];
  diagnosticsItems?: LockedEscrowDiagnosticItem[];
  currentUserRequiresTotp: boolean;
  busy: boolean;
  postWorkspace: (body: Record<string, unknown>, successMessage: string) => Promise<boolean>;
  onOpenOrderDetails?: (orderNo: string) => void;
}) {
  const t = (bn: string, en: string) => (locale === 'bn' ? bn : en);
  const money = (amount: number) => formatPoishaToBdt(amount, locale);
  const num = (n: number) => formatLocaleNumber(n, locale);

  const [releasedMessage, setReleasedMessage] = React.useState('');
  const [formError, setFormError] = React.useState('');
  const [releaseOrderNo, setReleaseOrderNo] = React.useState('');
  const [releaseMode, setReleaseMode] = React.useState<'full' | 'partial'>('full');
  const [customAmountTaka, setCustomAmountTaka] = React.useState('');
  const [releaseReason, setReleaseReason] = React.useState('');
  const [releaseTotp, setReleaseTotp] = React.useState('');
  const [confirmedPoisha, setConfirmedPoisha] = React.useState<number | null>(null);

  const vendorDiag = React.useMemo(() => {
    const items = (diagnosticsItems ?? []).filter((item) => item.vendorId === vendorId);
    const byOrder = new Map(items.map((item) => [item.orderNo, item]));
    return { items, byOrder };
  }, [diagnosticsItems, vendorId]);

  // Fallback map when diagnostics aren't loaded yet; server always re-verifies authoritatively.
  const lockedOptions = React.useMemo(() => {
    if (vendorDiag.items.length > 0) {
      return vendorDiag.items.map((item) => ({
        orderNo: item.orderNo,
        remainingLockedPoisha: item.remainingLockedPoisha,
        diag: item,
      }));
    }
    const map = new Map<string, number>();
    for (const entry of ledgerEntries) {
      if (entry.vendorId !== vendorId || entry.escrowBucket !== 'locked' || !entry.orderNo) continue;
      map.set(entry.orderNo, (map.get(entry.orderNo) ?? 0) + entry.amountPoisha);
    }
    return [...map.entries()]
      .filter(([, amount]) => amount > 0)
      .map(([orderNo, remainingLockedPoisha]) => ({
        orderNo,
        remainingLockedPoisha,
        diag: undefined as LockedEscrowDiagnosticItem | undefined,
      }));
  }, [vendorDiag.items, ledgerEntries, vendorId]);

  const summary = React.useMemo(() => {
    let totalLocked = 0;
    let readyCount = 0;
    let readyAmount = 0;
    let countdownCount = 0;
    let awaitingCount = 0;
    let blockedCount = 0;
    for (const opt of lockedOptions) {
      totalLocked += opt.remainingLockedPoisha;
      if (!opt.diag) continue;
      if (opt.diag.status === 'ready_to_release') {
        readyCount += 1;
        readyAmount += opt.remainingLockedPoisha;
      } else if (opt.diag.status === 'in_hold_countdown') {
        countdownCount += 1;
      } else if (opt.diag.status === 'awaiting_remittance') {
        awaitingCount += 1;
      } else {
        blockedCount += 1;
      }
    }
    return { totalLocked, readyCount, readyAmount, countdownCount, awaitingCount, blockedCount };
  }, [lockedOptions]);

  const selectedOption = lockedOptions.find((opt) => opt.orderNo === releaseOrderNo);
  const maxLockedPoisha = selectedOption?.remainingLockedPoisha ?? 0;
  const selectedDiag = selectedOption?.diag;

  const parsedPartialPoisha = React.useMemo(() => {
    if (releaseMode !== 'partial') return maxLockedPoisha;
    const trimmed = customAmountTaka.trim();
    if (!trimmed) return null;
    const parsed = tryParseNonNegativeTakaToPoisha(trimmed);
    return parsed === null || parsed <= 0 ? null : parsed;
  }, [releaseMode, customAmountTaka, maxLockedPoisha]);

  const releasePoisha =
    releaseMode === 'full' ? maxLockedPoisha : parsedPartialPoisha ?? 0;
  const remainingAfterPoisha = Math.max(0, maxLockedPoisha - releasePoisha);
  const partialInvalid =
    releaseMode === 'partial' &&
    customAmountTaka.trim().length > 0 &&
    (parsedPartialPoisha === null || parsedPartialPoisha <= 0 || parsedPartialPoisha > maxLockedPoisha);
  const canReleaseOrder =
    maxLockedPoisha > 0 &&
    releasePoisha > 0 &&
    releasePoisha <= maxLockedPoisha &&
    !partialInvalid;
  const orderBlockedByServer =
    selectedDiag !== undefined &&
    (selectedDiag.status === 'blocked' || selectedDiag.status === 'awaiting_remittance');

  return (
    <div className="min-w-0 space-y-4 rounded-[var(--radius-md)] border border-border bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-sm font-bold text-ink">
            <Unlock className="h-4 w-4 text-ink" aria-hidden="true" />
            {t('লকড টাকা আনলক কনসোল (একক নিয়ন্ত্রণ কেন্দ্র)', 'Locked Money Unlock Console')}
          </h3>
          <p className="mt-1 text-xs text-muted">
            {t(
              'শুধুমাত্র এই ভেন্ডর প্রোফাইল থেকেই সম্পূর্ণ বা আংশিক টাকা আনলক করা যাবে। টাকা বাইরে পাঠানো হয় না—উত্তোলনযোগ্য ব্যালেন্সে যোগ হয় ও অডিট হিস্টোরিতে সংরক্ষিত থাকে।',
              'Unlock full or custom partial locked funds only from this Vendor Profile. No money is sent externally; it moves to withdrawable balance and logs to History.'
            )}
          </p>
        </div>

        {summary.readyCount > 0 && (
          <Button
            type="button"
            size="sm"
            variant="primary"
            isLoading={busy}
            onClick={async () => {
              setFormError('');
              setReleasedMessage('');
              const ok = await postWorkspace(
                { operation: 'promote_matured_escrow', vendorId },
                t(
                  `এই ভেন্ডরের ${num(summary.readyCount)}টি মেয়াদোত্তীর্ণ অর্ডারের (${money(summary.readyAmount)}) অর্থ উত্তোলনযোগ্য হয়েছে।`,
                  `Released ${num(summary.readyCount)} matured order(s) (${money(summary.readyAmount)}) for this vendor.`
                )
              );
              if (ok) {
                setReleaseOrderNo('');
                setCustomAmountTaka('');
                setReleaseMode('full');
                setConfirmedPoisha(null);
                setReleasedMessage(
                  t(
                    `${num(summary.readyCount)}টি মেয়াদোত্তীর্ণ অর্ডার উত্তোলনযোগ্য ব্যালেন্সে স্থানান্তরিত হয়েছে।`,
                    `${num(summary.readyCount)} matured order(s) promoted to withdrawable balance.`
                  )
                );
              }
            }}
          >
            {t(
              `প্রস্তুত সব ছাড়ুন (${num(summary.readyCount)} · ${money(summary.readyAmount)})`,
              `Release All Matured (${num(summary.readyCount)} · ${money(summary.readyAmount)})`
            )}
          </Button>
        )}
      </div>

      {/* Vendor Locked Breakdown */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-[var(--radius-sm)] border border-border bg-bg p-2.5">
          <p className="text-[11px] text-muted">{t('মোট লকড', 'Total Locked')}</p>
          <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-ink">{money(summary.totalLocked)}</p>
        </div>
        <div className="rounded-[var(--radius-sm)] border border-border bg-bg p-2.5">
          <p className="text-[11px] text-muted">{t('ছাড়ের জন্য প্রস্তুত', 'Ready to Release')}</p>
          <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-success-ink">
            {num(summary.readyCount)} · {money(summary.readyAmount)}
          </p>
        </div>
        <div className="rounded-[var(--radius-sm)] border border-border bg-bg p-2.5">
          <p className="text-[11px] text-muted">{t('রেমিট্যান্সের অপেক্ষায়', 'Awaiting Remittance')}</p>
          <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-warning-ink">{num(summary.awaitingCount)}</p>
        </div>
        <div className="rounded-[var(--radius-sm)] border border-border bg-bg p-2.5">
          <p className="text-[11px] text-muted">{t('হোল্ড / ব্লকড', 'Countdown / Blocked')}</p>
          <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-ink">
            {num(summary.countdownCount)} / {num(summary.blockedCount)}
          </p>
        </div>
      </div>

      <form
        className="space-y-3 border-t border-border pt-3"
        onSubmit={async (event) => {
          event.preventDefault();
          setFormError('');
          setReleasedMessage('');
          if (busy || !canReleaseOrder || orderBlockedByServer) return;
          if (confirmedPoisha !== releasePoisha) {
            setFormError(t('অনুগ্রহ করে আনলকের পরিমাণ নিশ্চিতকরণ বক্সে টিক দিন।', 'Please confirm the exact unlock amount.'));
            return;
          }
          if (releaseReason.trim().length < 10) {
            setFormError(t('কমপক্ষে ১০ অক্ষরের স্পষ্ট কারণ লিখুন।', 'Enter a reason of at least 10 characters.'));
            return;
          }
          if (currentUserRequiresTotp && !/^\d{6}$/.test(releaseTotp)) {
            setFormError(t('৬ সংখ্যার অথেন্টিকেটর কোড দিন।', 'Enter a 6-digit authenticator code.'));
            return;
          }

          const isPartial = releasePoisha < maxLockedPoisha;
          const ok = await postWorkspace(
            {
              operation: 'release_order_escrow_early',
              earlyRelease: {
                vendorId,
                orderNo: releaseOrderNo,
                expectedAmountPoisha: maxLockedPoisha,
                releaseAmountPoisha: releasePoisha,
                reasonBn: releaseReason.trim(),
                totpCode: currentUserRequiresTotp ? releaseTotp : undefined,
              },
            },
            isPartial
              ? t(
                  `অর্ডার ${releaseOrderNo} থেকে আংশিক ${money(releasePoisha)} উত্তোলনযোগ্য হয়েছে (বাকি লকড: ${money(remainingAfterPoisha)})।`,
                  `Partially released ${money(releasePoisha)} from ${releaseOrderNo} (${money(remainingAfterPoisha)} still locked).`
                )
              : t(
                  `অর্ডার ${releaseOrderNo}-এর সম্পূর্ণ ${money(releasePoisha)} উত্তোলনযোগ্য হয়েছে। বাইরে টাকা পাঠানো হয়নি।`,
                  `Fully released ${money(releasePoisha)} for ${releaseOrderNo}. No money was sent.`
                )
          );
          setReleaseTotp('');
          setConfirmedPoisha(null);
          if (ok) {
            setReleasedMessage(
              isPartial
                ? t(
                    `অর্ডার ${releaseOrderNo} থেকে ${money(releasePoisha)} আনলক হয়েছে (বাকি লকড: ${money(remainingAfterPoisha)})। হিস্টোরি ও লেজারে সংরক্ষিত আছে।`,
                    `Unlocked ${money(releasePoisha)} from ${releaseOrderNo} (${money(remainingAfterPoisha)} remaining locked). Recorded in History and Ledger.`
                  )
                : t(
                    `অর্ডার ${releaseOrderNo}-এর সম্পূর্ণ ${money(releasePoisha)} আনলক হয়েছে। হিস্টোরি ও লেজারে সংরক্ষিত আছে।`,
                    `Unlocked full ${money(releasePoisha)} for ${releaseOrderNo}. Recorded in History and Ledger.`
                  )
            );
            if (!isPartial) setReleaseOrderNo('');
            setCustomAmountTaka('');
            setReleaseMode('full');
            setReleaseReason('');
          }
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="min-w-0 space-y-1 text-xs font-semibold text-ink">
            <span>{t('লকড অর্ডার নির্বাচন করুন', 'Select locked order')}</span>
            <select
              className={inputCls}
              value={releaseOrderNo}
              onChange={(e) => {
                setReleasedMessage('');
                setFormError('');
                setReleaseOrderNo(e.target.value);
                setReleaseMode('full');
                setCustomAmountTaka('');
                setConfirmedPoisha(null);
                setReleaseTotp('');
              }}
              required
            >
              <option value="">{t('অর্ডার নির্বাচন করুন', 'Select an order')}</option>
              {lockedOptions.map((opt) => {
                const tag = opt.diag ? ` · ${statusMeta(opt.diag.status, locale).label}` : '';
                return (
                  <option key={opt.orderNo} value={opt.orderNo}>
                    {opt.orderNo} · {money(opt.remainingLockedPoisha)}
                    {tag}
                  </option>
                );
              })}
            </select>
          </label>

          <label className="min-w-0 space-y-1 text-xs font-semibold text-ink">
            <span>{t('আনলকের কারণ (১০–৪০০ অক্ষর, অডিট লগে থাকবে)', 'Reason (10–400 chars, logged in audit)')}</span>
            <textarea
              className={inputCls}
              value={releaseReason}
              onChange={(e) => setReleaseReason(e.target.value)}
              minLength={10}
              maxLength={400}
              rows={2}
              placeholder={t('কেন এই টাকা আনলক করছেন তা স্পষ্টভাবে লিখুন…', 'Explain why these funds are being unlocked…')}
              required
            />
          </label>
        </div>

        {/* Selected Order Diagnostic Strip */}
        {selectedOption && (
          <div className="space-y-2 rounded-[var(--radius-sm)] border border-border bg-bg p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-bold text-ink">{selectedOption.orderNo}</span>
                {selectedDiag && (() => {
                  const meta = statusMeta(selectedDiag.status, locale);
                  return (
                    <span className={`inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-[11px] font-semibold ${meta.cls}`}>
                      <meta.Icon className="h-3 w-3" aria-hidden="true" />
                      {meta.label}
                    </span>
                  );
                })()}
              </div>
              {onOpenOrderDetails && (
                <button
                  type="button"
                  onClick={() => onOpenOrderDetails(selectedOption.orderNo)}
                  className="inline-flex min-h-8 items-center gap-1 text-xs font-semibold text-ink underline hover:opacity-80"
                >
                  {t('অর্ডার ডিটেইলস দেখুন', 'View Order Details')}
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>

            {selectedDiag && (
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted">
                <span>{t('ডেলিভারি:', 'Delivered:')} <strong className="text-ink">{fmtShortDate(selectedDiag.deliveredAt, locale)}</strong></span>
                <span>{t('ম্যাচুরিটি:', 'Matures:')} <strong className="text-ink">{fmtShortDate(selectedDiag.maturesAt, locale)}</strong></span>
                <span>{t('বাকি লকড:', 'Remaining locked:')} <strong className="font-mono tabular-nums text-ink">{money(selectedDiag.remainingLockedPoisha)}</strong></span>
                {selectedDiag.alreadyUnlockedPoisha > 0 && (
                  <span>{t('পূর্বে আনলকড:', 'Previously unlocked:')} <strong className="font-mono tabular-nums text-success">{money(selectedDiag.alreadyUnlockedPoisha)}</strong></span>
                )}
              </div>
            )}

            {selectedDiag?.blockerBn && (
              <p
                role={orderBlockedByServer ? 'alert' : 'status'}
                className={`text-xs font-medium ${orderBlockedByServer ? 'text-danger' : 'text-muted'}`}
              >
                {locale === 'bn' ? selectedDiag.blockerBn : selectedDiag.blockerEn ?? selectedDiag.blockerBn}
              </p>
            )}
          </div>
        )}

        {/* Full vs Custom Partial Amount Toggle */}
        {maxLockedPoisha > 0 && (
          <div className="space-y-2.5 rounded-[var(--radius-sm)] border border-border bg-bg p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-ink">{t('আনলকের পরিমাণ:', 'Unlock amount:')}</span>
              <div className="inline-flex rounded-[var(--radius-sm)] border border-border bg-surface p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setReleaseMode('full');
                    setCustomAmountTaka('');
                    setConfirmedPoisha(null);
                  }}
                  className={`min-h-9 rounded-[var(--radius-sm)] px-3 text-xs font-semibold transition-colors ${
                    releaseMode === 'full' ? 'bg-ink text-surface' : 'text-muted hover:text-ink'
                  }`}
                >
                  {t(`সম্পূর্ণ বাকি (${money(maxLockedPoisha)})`, `Full remaining (${money(maxLockedPoisha)})`)}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReleaseMode('partial');
                    setConfirmedPoisha(null);
                  }}
                  className={`min-h-9 rounded-[var(--radius-sm)] px-3 text-xs font-semibold transition-colors ${
                    releaseMode === 'partial' ? 'bg-ink text-surface' : 'text-muted hover:text-ink'
                  }`}
                >
                  {t('আংশিক / কাস্টম টাকা', 'Custom partial amount')}
                </button>
              </div>
            </div>

            {releaseMode === 'partial' && (
              <div className="grid gap-2.5 sm:grid-cols-2">
                <label className="min-w-0 space-y-1 text-xs font-semibold text-ink">
                  <span>{t('কত টাকা আনলক করবেন (৳)', 'Amount to unlock (৳)')}</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    className={inputCls}
                    placeholder={t(`যেমন: 500 (সর্বোচ্চ ${poishaToExactTakaString(maxLockedPoisha)})`, `e.g. 500 (max ${poishaToExactTakaString(maxLockedPoisha)})`)}
                    value={customAmountTaka}
                    onChange={(e) => {
                      setCustomAmountTaka(e.target.value);
                      setConfirmedPoisha(null);
                      setFormError('');
                    }}
                    required
                  />
                </label>
                <div className="flex flex-col justify-end text-xs">
                  {partialInvalid ? (
                    <p role="alert" className="font-semibold text-danger">
                      {t(
                        `০.০১ থেকে ${money(maxLockedPoisha)}-এর মধ্যে সঠিক টাকার অঙ্ক লিখুন।`,
                        `Enter a valid amount between 0.01 and ${money(maxLockedPoisha)}.`
                      )}
                    </p>
                  ) : releasePoisha > 0 ? (
                    <p className="text-muted">
                      {t('আনলক হবে:', 'Unlocking:')}{' '}
                      <strong className="font-mono tabular-nums text-success">{money(releasePoisha)}</strong> ·{' '}
                      {t('বাকি লকড থাকবে:', 'Still locked:')}{' '}
                      <strong className="font-mono tabular-nums text-ink">{money(remainingAfterPoisha)}</strong>
                    </p>
                  ) : (
                    <p className="text-muted">{t('বাংলা বা ইংরেজি সংখ্যায় লিখতে পারবেন।', 'Bangla or English digits accepted.')}</p>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {currentUserRequiresTotp && (
          <label className="block max-w-xs space-y-1 text-xs font-semibold text-ink">
            <span>{t('৬-সংখ্যার অথেন্টিকেটর কোড', '6-digit authenticator code')}</span>
            <input
              className={inputCls}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={releaseTotp}
              onChange={(e) => setReleaseTotp(e.target.value.replace(/[^0-9]/g, ''))}
              required
            />
          </label>
        )}

        {canReleaseOrder && !orderBlockedByServer && (
          <label className="flex min-h-11 items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={confirmedPoisha === releasePoisha}
              onChange={(e) => setConfirmedPoisha(e.target.checked ? releasePoisha : null)}
              required
            />
            {releasePoisha < maxLockedPoisha
              ? t(
                  `${releaseOrderNo} থেকে আংশিক ${money(releasePoisha)} আনলক নিশ্চিত করছি (বাকি ${money(remainingAfterPoisha)} লকড থাকবে)। টাকা পাঠানো হবে না।`,
                  `I confirm partial release of ${money(releasePoisha)} for ${releaseOrderNo} (${money(remainingAfterPoisha)} remains locked). No money will be sent.`
                )
              : t(
                  `${releaseOrderNo}-এর সম্পূর্ণ ${money(releasePoisha)} আনলক নিশ্চিত করছি। টাকা পাঠানো হবে না।`,
                  `I confirm releasing ${money(releasePoisha)} for ${releaseOrderNo}. No money will be sent.`
                )}
          </label>
        )}

        {formError && (
          <p role="alert" className="text-xs font-semibold text-danger">
            {formError}
          </p>
        )}

        <Button
          type="submit"
          size="sm"
          isLoading={busy}
          disabled={
            !canReleaseOrder ||
            orderBlockedByServer ||
            confirmedPoisha !== releasePoisha ||
            releaseReason.trim().length < 10 ||
            (currentUserRequiresTotp && releaseTotp.length !== 6)
          }
        >
          {canReleaseOrder
            ? releasePoisha < maxLockedPoisha
              ? t(`আংশিক ${money(releasePoisha)} আনলক করুন`, `Unlock ${money(releasePoisha)} (partial)`)
              : t(`${money(releasePoisha)} উত্তোলনযোগ্য করুন`, `Release ${money(releasePoisha)} to balance`)
            : t('উত্তোলনযোগ্য করুন', 'Release to balance')}
        </Button>

        {lockedOptions.length === 0 && (
          <p className="text-xs text-muted">
            {t('ছাড় দেওয়ার মতো কোনো লকড অর্ডার পাওয়া যায়নি।', 'No orders with a positive locked balance were found.')}
          </p>
        )}

        {releasedMessage && (
          <p role="status" className="text-sm font-semibold text-success">
            {releasedMessage}
          </p>
        )}

        <p className="text-xs text-muted">
          {t(
            'এরপর বাইরে টাকা পাঠালে পেআউট রেজিস্টারে TrxID দিয়ে পরিশোধ রেকর্ড করুন।',
            'After sending funds externally, record the payout with its TrxID in the payout register.'
          )}
        </p>
      </form>
    </div>
  );
}
