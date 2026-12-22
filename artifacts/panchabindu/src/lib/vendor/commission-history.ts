// src/lib/vendor/commission-history.ts
// Client-side helpers for the per-product commission history: stage labels,
// filtering, roll-up of the visible rows, and the CSV a vendor/accountant files.
//
// The server already sends authoritative totals for the applied server filters;
// these helpers exist so the *visible* rows (after the panel's own quick filters)
// always agree with the cards above them.

import { escapeCsvCell } from '@/lib/courier/bulk-csv-exporter';
import type {
  CommissionEscrowStage,
  VendorCommissionEntryDTO,
  VendorCommissionMonthDTO,
  VendorCommissionProductDTO,
  VendorCommissionTotalsDTO,
} from '@/lib/vendor/vendor-types';

export type CommissionLocale = 'bn' | 'en';

export const COMMISSION_STAGE_META: Record<
  CommissionEscrowStage,
  { bn: string; en: string; tone: 'neutral' | 'warning' | 'success' | 'danger' }
> = {
  pending: { bn: 'ডেলিভারির অপেক্ষায়', en: 'Awaiting delivery', tone: 'neutral' },
  locked: { bn: 'হোল্ড পিরিয়ডে', en: 'In hold period', tone: 'warning' },
  available: { bn: 'উত্তোলনযোগ্য', en: 'Withdrawable', tone: 'success' },
  reversed: { bn: 'বাতিল / ফেরত', en: 'Cancelled / returned', tone: 'danger' },
};

/** Human labels for the return fault codes carried on a commission line (canonical + legacy). */
export const RETURN_FAULT_LABELS: Record<string, { bn: string; en: string }> = {
  // Canonical ReturnFaultType values (src/types/database.types.ts)
  WAREHOUSE_PACKAGING_FAULT: { bn: 'ওয়্যারহাউস/প্যাকেজিং ত্রুটি', en: 'Warehouse / packaging fault' },
  SUPPLIER_DEFECT: { bn: 'সাপ্লায়ার/কোয়ালিটি ত্রুটি', en: 'Supplier defect' },
  CUSTOMER_INTACT_RETURN: { bn: 'ক্রেতা অক্ষত পণ্য ফেরত দিয়েছেন', en: 'Customer intact return' },
  COURIER_NEGLIGENCE: { bn: 'কুরিয়ার অবহেলা/ক্ষতি', en: 'Courier negligence' },
  // Legacy lowercase codes
  damaged_in_transit: { bn: 'ট্রানজিটে ক্ষতিগ্রস্ত', en: 'Damaged in transit' },
  wrong_item_sent: { bn: 'ভুল পণ্য পাঠানো', en: 'Wrong item sent' },
  quality_defect: { bn: 'কোয়ালিটি ত্রুটি', en: 'Quality defect' },
  size_or_variant_mismatch: { bn: 'সাইজ/ভ্যারিয়েন্ট মিলছে না', en: 'Size/variant mismatch' },
  customer_rejection: { bn: 'ক্রেতা গ্রহণ করেননি', en: 'Customer rejection' },
  courier_lost: { bn: 'কুরিয়ারে হারিয়ে গেছে', en: 'Lost in courier' },
};

export function returnFaultLabel(code: string | null, locale: CommissionLocale): string {
  if (!code) return '';
  const trimmed = code.trim();
  const label =
    RETURN_FAULT_LABELS[trimmed] ??
    RETURN_FAULT_LABELS[trimmed.toUpperCase()] ??
    RETURN_FAULT_LABELS[trimmed.toLowerCase()];
  if (!label) return trimmed;
  return locale === 'bn' ? label.bn : label.en;
}

export interface CommissionQuickFilters {
  search: string;
  month: string;
  stage: CommissionEscrowStage | 'all';
  productId: string;
}

export const EMPTY_COMMISSION_FILTERS: CommissionQuickFilters = {
  search: '',
  month: 'all',
  stage: 'all',
  productId: 'all',
};

function haystack(entry: VendorCommissionEntryDTO): string {
  return [
    entry.orderNo,
    entry.productNameBn,
    entry.productNameEn,
    entry.variantTitleBn,
    entry.variantTitleEn,
    entry.publicSku,
  ]
    .join(' ')
    .toLowerCase();
}

export function filterCommissionEntries(
  entries: VendorCommissionEntryDTO[],
  filters: CommissionQuickFilters
): VendorCommissionEntryDTO[] {
  const needle = filters.search.trim().toLowerCase();
  return entries.filter((entry) => {
    if (filters.month !== 'all' && entry.orderedAt.slice(0, 7) !== filters.month) return false;
    if (filters.stage !== 'all' && entry.escrowStage !== filters.stage) return false;
    if (filters.productId !== 'all' && entry.productId !== filters.productId) return false;
    if (needle && !haystack(entry).includes(needle)) return false;
    return true;
  });
}

export function summarizeCommission(
  entries: VendorCommissionEntryDTO[]
): VendorCommissionTotalsDTO {
  const sum = (pick: (entry: VendorCommissionEntryDTO) => number) =>
    entries.reduce((total, entry) => total + pick(entry), 0);

  const netSalePoisha = sum((entry) => entry.netSalePoisha);
  const commissionPoisha = sum((entry) => entry.commissionPoisha);
  const payablePoisha = sum((entry) => entry.payablePoisha);
  const settledPoisha = sum((entry) => entry.settledPoisha);
  const orderedDates = entries.map((entry) => entry.orderedAt).sort();

  return {
    entries: entries.length,
    units: sum((entry) => entry.quantity),
    grossSalePoisha: sum((entry) => entry.lineSubtotalPoisha),
    discountPoisha: sum((entry) => entry.lineDiscountPoisha),
    netSalePoisha,
    commissionPoisha,
    effectiveCommissionBp: netSalePoisha > 0 ? Math.round((commissionPoisha * 10_000) / netSalePoisha) : 0,
    payablePoisha,
    settledPoisha,
    unsettledPoisha: Math.max(0, payablePoisha - settledPoisha),
    returnDebitPoisha: sum((entry) => entry.returnDebitPoisha),
    firstOrderAt: orderedDates[0] ?? null,
    lastOrderAt: orderedDates.at(-1) ?? null,
  };
}

export function summarizeCommissionByMonth(
  entries: VendorCommissionEntryDTO[]
): VendorCommissionMonthDTO[] {
  const rows = new Map<string, VendorCommissionMonthDTO>();
  for (const entry of entries) {
    const month = entry.orderedAt.slice(0, 7);
    const row =
      rows.get(month) ??
      ({
        month,
        entries: 0,
        units: 0,
        netSalePoisha: 0,
        commissionPoisha: 0,
        payablePoisha: 0,
        settledPoisha: 0,
      } satisfies VendorCommissionMonthDTO);
    row.entries += 1;
    row.units += entry.quantity;
    row.netSalePoisha += entry.netSalePoisha;
    row.commissionPoisha += entry.commissionPoisha;
    row.payablePoisha += entry.payablePoisha;
    row.settledPoisha += entry.settledPoisha;
    rows.set(month, row);
  }
  return [...rows.values()].sort((a, b) => b.month.localeCompare(a.month));
}

export function summarizeCommissionByProduct(
  entries: VendorCommissionEntryDTO[]
): VendorCommissionProductDTO[] {
  const rows = new Map<string, VendorCommissionProductDTO>();
  for (const entry of entries) {
    const row =
      rows.get(entry.productId) ??
      ({
        productId: entry.productId,
        productNameBn: entry.productNameBn,
        productNameEn: entry.productNameEn,
        publicSku: entry.publicSku,
        units: 0,
        netSalePoisha: 0,
        commissionPoisha: 0,
        payablePoisha: 0,
        lastOrderedAt: entry.orderedAt,
      } satisfies VendorCommissionProductDTO);
    row.units += entry.quantity;
    row.netSalePoisha += entry.netSalePoisha;
    row.commissionPoisha += entry.commissionPoisha;
    row.payablePoisha += entry.payablePoisha;
    if (entry.orderedAt > row.lastOrderedAt) row.lastOrderedAt = entry.orderedAt;
    rows.set(entry.productId, row);
  }
  return [...rows.values()].sort(
    (a, b) => b.payablePoisha - a.payablePoisha || a.productNameBn.localeCompare(b.productNameBn)
  );
}

export function formatBp(bp: number, locale: CommissionLocale): string {
  const percent = bp / 100;
  const text = Number.isInteger(percent) ? String(percent) : percent.toFixed(2);
  return `${locale === 'bn' ? toBnDigits(text) : text}%`;
}

function toBnDigits(value: string): string {
  const digits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return value.replace(/\d/g, (digit) => digits[Number(digit)]);
}

export function formatCommissionDate(iso: string | null, locale: CommissionLocale): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(locale === 'bn' ? 'bn-BD' : 'en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

/** Money stays integer poisha; this only formats for display inside the CSV. */
function taka(poisha: number): string {
  return (poisha / 100).toFixed(2);
}

/**
 * RFC-4180 CSV with a BOM so Excel opens Bangla headers correctly. Every cell
 * goes through the shared formula-injection-safe escaper.
 */
export function buildCommissionCsv(
  entries: VendorCommissionEntryDTO[],
  locale: CommissionLocale
): string {
  const bn = locale === 'bn';
  const header = bn
    ? [
        'তারিখ',
        'অর্ডার নম্বর',
        'পণ্য',
        'ভ্যারিয়েন্ট',
        'SKU',
        'পরিমাণ',
        'একক বিক্রয় মূল্য (৳)',
        'লাইন মোট (৳)',
        'ডিসকাউন্ট (৳)',
        'নিট বিক্রয় (৳)',
        'একক প্ল্যাটফর্ম ফি (৳)',
        'নিট প্ল্যাটফর্ম আয় (৳)',
        'ভেন্ডর প্রাপ্য (৳)',
        'পরিশোধিত (৳)',
        'এসক্রো অবস্থা',
        'উত্তোলনযোগ্য তারিখ',
        'পেআউট রেফারেন্স',
        'ফেরত ডেবিট (৳)',
        'রিটার্ন কারণ',
      ]
    : [
        'Date',
        'Order No',
        'Product',
        'Variant',
        'SKU',
        'Qty',
        'Unit price (BDT)',
        'Line total (BDT)',
        'Discount (BDT)',
        'Net sale (BDT)',
        'Platform fee per unit (BDT)',
        'Net platform amount (BDT)',
        'Vendor payable (BDT)',
        'Settled (BDT)',
        'Escrow stage',
        'Withdrawable at',
        'Payout reference',
        'Return debit (BDT)',
        'Return reason',
      ];

  const rows = entries.map((entry) => [
    formatCommissionDate(entry.orderedAt, locale),
    entry.orderNo,
    bn ? entry.productNameBn : entry.productNameEn,
    bn ? entry.variantTitleBn : entry.variantTitleEn,
    entry.publicSku,
    String(entry.quantity),
    taka(entry.unitSalePricePoisha),
    taka(entry.lineSubtotalPoisha),
    taka(entry.lineDiscountPoisha),
    taka(entry.netSalePoisha),
    taka(entry.unitPlatformFeePoisha),
    taka(entry.commissionPoisha),
    taka(entry.payablePoisha),
    taka(entry.settledPoisha),
    bn ? COMMISSION_STAGE_META[entry.escrowStage].bn : COMMISSION_STAGE_META[entry.escrowStage].en,
    formatCommissionDate(entry.maturesAt, locale),
    entry.payoutIds.join(' '),
    taka(entry.returnDebitPoisha),
    returnFaultLabel(entry.returnFaultBn, locale),
  ]);

  return [header, ...rows].map((cells) => cells.map(escapeCsvCell).join(',')).join('\r\n');
}

export function downloadCommissionCsv(
  entries: VendorCommissionEntryDTO[],
  fileName: string,
  locale: CommissionLocale
): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([`\uFEFF${buildCommissionCsv(entries, locale)}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
