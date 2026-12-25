import * as React from 'react';
import type { CourierBulkExportFormat } from '@/types/domain';
import {
  getCourierAddressHeader,
  getCourierAmountHeader,
  type CourierPreviewRow,
} from '@/lib/courier/bulk-csv-exporter';
import { formatPoishaToBdt } from '@/lib/money';
import { tryParseNonNegativeTakaToPoisha } from '@/lib/admin/money-input';

/** Deliberately accepts courier-safe preview rows, never whole orders or finance DTOs. */
export function CourierManifestDocument({ rows, locale, brandName, format }: {
  rows: CourierPreviewRow[];
  locale: 'bn' | 'en';
  brandName: string;
  format: CourierBulkExportFormat;
}) {
  const bn = locale === 'bn';
  const pages = Array.from({ length: Math.ceil(rows.length / 8) }, (_, page) => rows.slice(page * 8, page * 8 + 8));
  const amountKey = getCourierAmountHeader(format);
  const addressKey = getCourierAddressHeader(format);
  return (
    <div className="print-slips text-ink">
      {pages.map((pageRows, pageIndex) => (
        <article key={pageIndex} className="print-a4-sheet bg-bg" style={{ padding: '8mm', fontSize: '11px', lineHeight: 1.5 }}>
          <header className="border-b-2 border-ink pb-4">
            <p className="text-xs font-semibold uppercase tracking-widest">{brandName} · {format.toUpperCase()}</p>
            <h1 className="mt-2 text-xl font-bold">{bn ? 'কুরিয়ার হস্তান্তর ম্যানিফেস্ট' : 'Courier handover manifest'}</h1>
            <p className="mt-1 text-muted">{bn ? 'শুধু ডেলিভারির তথ্য • হস্তান্তরের আগে প্রতিটি পার্সেল মিলিয়ে নিন' : 'Delivery details only • Verify each parcel before handover'}</p>
          </header>
          <table className="mt-4 w-full border-collapse text-left" style={{ tableLayout: 'fixed' }}>
            <caption className="pb-3 text-left font-semibold">
              {bn ? 'পার্সেল' : 'Parcels'}: {pageRows.length} · {bn ? 'পৃষ্ঠা' : 'Page'} {pageIndex + 1}/{pages.length}
            </caption>
            <thead>
              <tr className="border-y border-ink bg-surface">
                <th scope="col" style={{ width: '7%', padding: '8px 4px' }}>#</th>
                <th scope="col" style={{ width: '23%', padding: '8px 4px' }}>{bn ? 'অর্ডার / প্রাপক' : 'Order / Recipient'}</th>
                <th scope="col" style={{ width: '48%', padding: '8px 4px' }}>{bn ? 'ঠিকানা / নির্দেশনা' : 'Address / Instructions'}</th>
                <th scope="col" style={{ width: '22%', padding: '8px 4px', textAlign: 'right' }}>COD / {bn ? 'ওজন' : 'Weight'}</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((row, index) => (
                <tr key={row.orderNo} className="border-b border-border align-top" style={{ breakInside: 'avoid' }}>
                  <td style={{ padding: '10px 4px' }}>{pageIndex * 8 + index + 1}</td>
                  <td style={{ padding: '10px 4px', overflowWrap: 'anywhere' }}>
                    <p className="font-mono font-bold">{row.orderNo}</p>
                    <p className="mt-1 font-semibold">{row.editSeed.customerName}</p>
                    <p>{row.editSeed.customerPhone}</p>
                  </td>
                  <td style={{ padding: '10px 4px', overflowWrap: 'anywhere' }}>
                    <p>{row.values[addressKey] ?? row.editSeed.streetAddress}</p>
                    <p>{[row.editSeed.recipientCity, row.editSeed.recipientZone, row.editSeed.postCode].filter(Boolean).join(' · ')}</p>
                    {row.editSeed.specialInstruction && <p className="mt-1">{row.editSeed.specialInstruction}</p>}
                    {!row.isReady && <p className="mt-1 font-bold">{bn ? 'অসম্পূর্ণ তথ্য — আগে যাচাই করুন' : 'Incomplete details — verify before handover'}</p>}
                  </td>
                  <td style={{ padding: '10px 4px', textAlign: 'right' }}>
                    <p className="font-bold">{formatPoishaToBdt(tryParseNonNegativeTakaToPoisha(String(row.values[amountKey] ?? '0')) ?? 0, locale)}</p>
                    <p>{(row.editSeed.totalWeightGrams / 1000).toFixed(2)} kg</p>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-4 text-right font-bold">
            {bn ? 'এই পাতার সংগ্রহযোগ্য COD' : 'Collectable COD on this page'}: {formatPoishaToBdt(pageRows.reduce((total, row) => total + (tryParseNonNegativeTakaToPoisha(String(row.values[amountKey] ?? '0')) ?? 0), 0), locale)}
          </p>
          <footer className="mt-10 grid grid-cols-2 gap-12 text-xs">
            <p className="border-t border-ink pt-2">{bn ? 'হস্তান্তরকারী / তারিখ' : 'Handed over by / Date'}</p>
            <p className="border-t border-ink pt-2">{bn ? 'কুরিয়ার গ্রহণকারী / স্বাক্ষর' : 'Courier recipient / Signature'}</p>
          </footer>
        </article>
      ))}
    </div>
  );
}