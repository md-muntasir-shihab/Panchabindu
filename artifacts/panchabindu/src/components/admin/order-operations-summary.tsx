import * as React from 'react';
import type { OrderPrintSlipBundle } from '@/lib/admin/phase4b-service';
import { formatPrintAddress } from '@/lib/admin/print-address';
import { formatPoishaToBdt } from '@/lib/money';

/** Admin workspace only. Never mount inside .print-slips or a customer/courier document. */
export function OrderOperationsSummary({ slip, locale, isSuperAdmin, onOpenOrder }: {
  slip: OrderPrintSlipBundle;
  locale: 'bn' | 'en';
  isSuperAdmin: boolean;
  onOpenOrder?: (orderNo: string) => void;
}) {
  if (!isSuperAdmin || !slip.internalPart3) return null;
  const bn = locale === 'bn';
  const p = slip.customerAndCourierPart;
  const internal = slip.internalPart3;
  const accounting = internal.accountingSummary;
  const money = (value: number | null | undefined) => value == null ? '—' : formatPoishaToBdt(value, locale);
  const sections: Array<{ title: string; rows: Array<[string, React.ReactNode]> }> = [
    { title: bn ? 'A · অর্ডার ও গ্রাহক' : 'A · Order & customer', rows: [
      [bn ? 'অর্ডার' : 'Order', p.orderNo], [bn ? 'অবস্থা / উৎস' : 'Status / source', [internal.orderStatus, internal.orderSource].filter(Boolean).join(' · ')],
      [bn ? 'গ্রাহক' : 'Customer', p.customerName], [bn ? 'ফোন' : 'Phone', p.customerPhone],
      [bn ? 'ঠিকানা' : 'Address', formatPrintAddress(p)],
    ] },
    { title: bn ? 'B · পণ্য ও পরিমাণ' : 'B · Items & quantities', rows: p.items.map((item) => [item.productNameBn, `${item.variantTitleBn || item.publicSku} × ${item.quantity} · ${money(item.lineSubtotalPoisha)}`]) },
    { title: bn ? 'C · পেমেন্ট ও সংগ্রহ' : 'C · Payment & collection', rows: [
      [bn ? 'মোট বিল' : 'Total payable', money(p.totalPayablePoisha)], [bn ? 'অগ্রিম' : 'Advance', money(p.advancePaidPoisha)],
      ['COD', money(p.codCollectablePoisha)], [bn ? 'পেমেন্ট' : 'Payment', [p.paymentMethod, p.paymentStatus].join(' · ')],
      ['Trx ID', internal.manualPaymentTrxId],
    ] },
    { title: bn ? 'D · কুরিয়ার ও প্রস্তুতি' : 'D · Courier & readiness', rows: [
      [bn ? 'কুরিয়ার' : 'Courier', p.courierProvider], [bn ? 'কনসাইনমেন্ট' : 'Consignment', p.consignmentId],
      [bn ? 'ট্র্যাকিং' : 'Tracking', p.trackingCode], [bn ? 'ওজন (গ্রাম)' : 'Weight (g)', p.totalWeightGrams],
      [bn ? 'প্রস্তুতি' : 'Readiness', internal.courierReadinessReady ? (bn ? 'প্রস্তুত' : 'Ready') : internal.courierMissingSummaryBn || '—'],
      [bn ? 'ডেলিভারি নির্দেশনা' : 'Delivery instructions', p.specialInstruction],
    ] },
    { title: bn ? 'E · অভ্যন্তরীণ হিসাব' : 'E · Internal finance', rows: [
      [bn ? 'সরবরাহ খরচ' : 'Supplier cost', money(accounting?.totalSupplierCostPoisha)],
      [bn ? 'ভেন্ডর প্রাপ্য' : 'Vendor payable', money(accounting?.totalSupplierPayableEscrowPoisha)],
      [bn ? 'গ্রস মার্জিন' : 'Gross margin', money(accounting?.grossPlatformMarginPoisha)],
      [bn ? 'আনুমানিক লাভ' : 'Estimated profit', money(accounting?.netPlatformRetainedProfitPoisha)],
      [bn ? 'এস্ক্রো হোল্ড (দিন)' : 'Escrow hold (days)', internal.escrowHoldDays],
    ] },
    { title: bn ? 'F · যাচাই ও ইতিহাস' : 'F · Checks & history', rows: [
      [bn ? 'কল' : 'Call', internal.callStatus], [bn ? 'ঝুঁকি' : 'Risk', internal.fraudRiskTierBn],
      [bn ? 'স্টাফ নোট' : 'Staff note', internal.internalStaffNote], [bn ? 'প্রিন্ট অনুরোধ' : 'Print requests', slip.printCount],
      [bn ? 'শেষ প্রিন্টকারী' : 'Last printed by', slip.lastPrintedBy],
    ] },
  ];
  return (
    <section className="print:hidden rounded-[var(--radius-lg)] border border-border bg-bg" aria-label={bn ? 'অর্ডারের A–Z সারাংশ' : 'A–Z order overview'}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
        <div>
          <h2 className="text-sm font-bold text-ink">{bn ? 'অর্ডারের A–Z সারাংশ' : 'A–Z order overview'}</h2>
          <p className="mt-1 text-xs text-muted">{bn ? 'শুধু সুপার অ্যাডমিন • প্রিন্ট বা কুরিয়ার ম্যানিফেস্টের অংশ নয়' : 'Super admin only • Not included in customer print or courier manifests'}</p>
        </div>
        {onOpenOrder && <button type="button" onClick={() => onOpenOrder(p.orderNo)} className="min-h-[44px] rounded-[var(--radius-md)] border border-border px-3 text-xs font-semibold text-ink hover:bg-surface">{bn ? 'সম্পূর্ণ অর্ডার খুলুন' : 'Open complete order'}</button>}
      </div>
      <div className="grid gap-px bg-border md:grid-cols-2 xl:grid-cols-3">
        {sections.map((section) => (
          <details key={section.title} open className="min-w-0 bg-bg p-4">
            <summary className="min-h-[44px] cursor-pointer text-xs font-bold text-ink">{section.title}</summary>
            <dl className="space-y-2 text-xs">
              {section.rows.map(([label, value], index) => <div key={`${label}-${index}`} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-3">
                <dt className="text-muted">{label}</dt><dd className="break-words font-medium text-ink [overflow-wrap:anywhere]">{value == null || value === '' ? '—' : value}</dd>
              </div>)}
            </dl>
          </details>
        ))}
      </div>
    </section>
  );
}