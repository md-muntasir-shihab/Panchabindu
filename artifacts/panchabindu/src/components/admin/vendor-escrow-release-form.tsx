import * as React from 'react';
import { Button } from '@/components/ui/primitives';
import type { ImmutableVendorLedgerRecord } from '@/lib/admin/phase4b-service';
import { formatPoishaToBdt } from '@/lib/money';

const inputCls = 'block w-full min-h-11 rounded-[var(--radius-sm)] border border-border bg-bg px-3 py-2 text-base text-ink focus-visible:outline-2 focus-visible:outline-ink sm:text-sm';

export function VendorEscrowReleaseForm({
  vendorId, locale, ledgerEntries, currentUserRequiresTotp, busy, postWorkspace,
}: {
  vendorId: string;
  locale: 'bn' | 'en';
  ledgerEntries: ImmutableVendorLedgerRecord[];
  currentUserRequiresTotp: boolean;
  busy: boolean;
  postWorkspace: (body: Record<string, unknown>, successMessage: string) => Promise<boolean>;
}) {
  const t = (bn: string, en: string) => locale === 'bn' ? bn : en;
  const money = (amount: number) => formatPoishaToBdt(amount, locale);
  const [releasedOrder, setReleasedOrder] = React.useState('');
  const [releaseOrderNo, setReleaseOrderNo] = React.useState('');
  const [releaseReason, setReleaseReason] = React.useState('');
  const [releaseTotp, setReleaseTotp] = React.useState('');
  const [releaseConfirmedAmount, setReleaseConfirmedAmount] = React.useState<number | null>(null);

  // For confirmation only. The server independently verifies the order and exact net amount.
  const lockedOrders = new Map<string, number>();
  for (const entry of ledgerEntries) {
    if (entry.vendorId !== vendorId || entry.escrowBucket !== 'locked' || !entry.orderNo) continue;
    lockedOrders.set(entry.orderNo, (lockedOrders.get(entry.orderNo) ?? 0) + entry.amountPoisha);
  }
  const releaseAmount = lockedOrders.get(releaseOrderNo) ?? 0;

  return (
    <form className="min-w-0 space-y-3 rounded-[var(--radius-md)] border border-border bg-surface p-4" onSubmit={async (event) => {
      event.preventDefault();
      if (busy || releaseAmount <= 0 || releaseConfirmedAmount !== releaseAmount || releaseReason.trim().length < 10 || (currentUserRequiresTotp && !/^\d{6}$/.test(releaseTotp))) return;
      const ok = await postWorkspace({ operation: 'release_order_escrow_early', earlyRelease: {
        vendorId, orderNo: releaseOrderNo,
        expectedAmountPoisha: releaseConfirmedAmount, reasonBn: releaseReason.trim(), totpCode: currentUserRequiresTotp ? releaseTotp : undefined,
      } }, t('টাকা উত্তোলনযোগ্য হয়েছে। বাইরে টাকা পাঠানো হয়নি।', 'Available to withdraw. No money was sent.'));
      setReleaseTotp('');
      setReleaseConfirmedAmount(null);
      if (ok) { setReleaseOrderNo(''); setReleaseReason(''); setReleasedOrder(releaseOrderNo); }
    }}>
      <div>
        <h3 className="font-bold text-ink">{t('নির্দিষ্ট অর্ডারের লকড টাকা ছাড়', 'Release locked funds for one order')}</h3>
        <p className="mt-1 text-xs text-muted">{t('ডেলিভারি ও টাকা আদায় নিশ্চিত হলে আগাম ছাড় দেওয়া যাবে। শুধু ভেন্ডরের উত্তোলনযোগ্য ব্যালেন্স বদলাবে; টাকা পাঠানো হবে না।', 'Early release requires verified delivery and collection. It moves funds to the vendor’s withdrawable balance without sending money.')}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="min-w-0 space-y-1 text-xs font-semibold">
          <span>{t('লকড অর্ডার', 'Locked order')}</span>
          <select className={inputCls} value={releaseOrderNo} onChange={(e) => { setReleasedOrder(''); setReleaseOrderNo(e.target.value); setReleaseConfirmedAmount(null); setReleaseTotp(''); }} required>
            <option value="">{t('অর্ডার নির্বাচন করুন', 'Select an order')}</option>
            {[...lockedOrders].filter(([, amount]) => amount > 0).map(([orderNo, amount]) => <option key={orderNo} value={orderNo}>{orderNo} · {money(amount)}</option>)}
          </select>
        </label>
        <label className="min-w-0 space-y-1 text-xs font-semibold">
          <span>{t('আগাম ছাড়ের কারণ (অডিট লগে থাকবে)', 'Early-release reason (recorded in audit log)')}</span>
          <textarea className={inputCls} value={releaseReason} onChange={(e) => setReleaseReason(e.target.value)} minLength={10} maxLength={400} required rows={2} />
        </label>
      </div>
      {currentUserRequiresTotp && <label className="block max-w-xs space-y-1 text-xs font-semibold">
        <span>{t('অথেন্টিকেটর কোড', 'Authenticator code')}</span>
        <input className={inputCls} type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={releaseTotp} onChange={(e) => setReleaseTotp(e.target.value.replace(/[^0-9]/g, ''))} required />
      </label>}
      {releaseAmount > 0 && <label className="flex min-h-11 items-center gap-2 text-sm text-ink">
        <input type="checkbox" checked={releaseConfirmedAmount === releaseAmount} onChange={(e) => setReleaseConfirmedAmount(e.target.checked ? releaseAmount : null)} required />
        {t(`${releaseOrderNo}-এর ${money(releaseAmount)} ছাড় নিশ্চিত করছি। টাকা পাঠানো হবে না।`, `I confirm the ${money(releaseAmount)} release for ${releaseOrderNo}. No money will be sent.`)}
      </label>}
      <Button type="submit" size="sm" isLoading={busy} disabled={releaseAmount <= 0 || releaseConfirmedAmount !== releaseAmount || releaseReason.trim().length < 10 || (currentUserRequiresTotp && releaseTotp.length !== 6)}>
        {releaseAmount > 0 ? t(`${money(releaseAmount)} উত্তোলনযোগ্য করুন`, `Release ${money(releaseAmount)} to balance`) : t('উত্তোলনযোগ্য করুন', 'Release to balance')}
      </Button>
      {![...lockedOrders.values()].some((amount) => amount > 0) && <p className="text-xs text-muted">{t('ছাড় দেওয়ার মতো কোনো লকড অর্ডার পাওয়া যায়নি।', 'No orders with a positive locked balance were found.')}</p>}
      {releasedOrder && <p role="status" className="text-sm font-semibold text-ink">{t(`অর্ডার ${releasedOrder}-এর ছাড় নিচের লেজারে ও ভেন্ডর হিস্টোরিতে দেখা যাবে।`, `The release for ${releasedOrder} is recorded in the escrow ledger and vendor history.`)}</p>}
      <p className="text-xs text-muted">{t('এরপর বাইরে টাকা পাঠালে পেআউট রেজিস্টারে TrxID দিয়ে রেকর্ড করুন।', 'After sending money externally, record the transfer with its reference in the payout register.')}</p>
    </form>
  );
}
