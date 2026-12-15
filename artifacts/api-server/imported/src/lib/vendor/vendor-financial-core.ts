// src/lib/vendor/vendor-financial-core.ts
// Single source of financial math, account masking, and spreadsheet-safe CSV/JSON
// serialization & parsing shared across Admin Vendor Hub, Payout Register,
// Vendor Workspace, and Bulk Import/Export routes.

import type { Poisha, VendorEscrowBalance } from '../../types/domain';
import { computeVendorEscrowBalance } from '../money';

export function maskPayoutAccount(accountNo: string | null | undefined): string {
  const clean = (accountNo ?? '').replace(/\s+/g, '').trim();
  if (clean.length <= 4) return '••••';
  return `${'•'.repeat(Math.max(2, clean.length - 4))}${clean.slice(-4)}`;
}

export interface VendorFinancialTotals {
  totalEarnedPoisha: Poisha;
  totalPaidPoisha: Poisha;
  unpaidHeldPayoutsPoisha: Poisha;
  orphanedHoldPoisha?: Poisha;
  totalOwedPoisha: Poisha;
}

const INTERNAL_PAYOUT_MOVEMENT_TYPES = new Set([
  'PAYOUT_HOLD',
  'PAYOUT_HOLD_RELEASE',
  'PAYOUT_DISBURSED',
]);

export function computeVendorBalanceWithPayouts(
  vendorId: string,
  entries: readonly (Parameters<typeof computeVendorEscrowBalance>[1][number] & { payoutId?: string | null })[],
  payouts: readonly { payoutId: string; vendorId: string; status: string; holdLedgerEntryId: string; requestedAmountPoisha: number }[],
): VendorEscrowBalance {
  const balance = computeVendorEscrowBalance(vendorId, entries);
  const holds = new Map<string, (typeof entries)[number] | null>();
  for (const entry of entries) {
    if (entry.entryType === 'PAYOUT_HOLD' && entry.escrowBucket === 'available') {
      holds.set(entry.id, holds.has(entry.id) ? null : entry);
    }
  }
  const references = new Map<string, number>();
  for (const payout of payouts) references.set(payout.holdLedgerEntryId, (references.get(payout.holdLedgerEntryId) ?? 0) + 1);
  // Outstanding holds have explicit source IDs. Closed requests and direct
  // disbursements cannot cancel another request's reservation.
  balance.payoutHoldPoisha = payouts.reduce((sum, payout) => {
    const hold = holds.get(payout.holdLedgerEntryId);
    if (payout.vendorId !== vendorId || !['requested', 'approved'].includes(payout.status) ||
        !hold || hold.amountPoisha !== -payout.requestedAmountPoisha || references.get(hold.id) !== 1 ||
        (hold.payoutId && hold.payoutId !== payout.payoutId)) return sum;
    return sum + payout.requestedAmountPoisha;
  }, 0);
  return balance;
}

export function computeVendorFinancialTotals(params: {
  balance: VendorEscrowBalance;
  entries: Array<{ entryType: string; amountPoisha: number }>;
  payouts: Array<{ status: string; requestedAmountPoisha: number }>;
}): VendorFinancialTotals {
  const { balance, entries, payouts } = params;

  const totalEarnedPoisha = Math.max(
    0,
    entries
      .filter((entry) => !INTERNAL_PAYOUT_MOVEMENT_TYPES.has(entry.entryType))
      .reduce((sum, entry) => sum + entry.amountPoisha, 0)
  );

  const totalPaidPoisha = payouts
    .filter((payout) => payout.status === 'paid')
    .reduce((sum, payout) => sum + payout.requestedAmountPoisha, 0);

  const unpaidHeldPayoutsPoisha = balance.payoutHoldPoisha;

  // Orphaned PAYOUT_HOLD debits (unmatched to any open/settled payout) reduce
  // availablePoisha in the ledger without entering balance.payoutHoldPoisha.
  // Surface them and include them in totalOwedPoisha so liability is never
  // silently understated (REG-003; historical records are not rewritten).
  const totalHoldDebits = entries
    .filter((entry) => entry.entryType === 'PAYOUT_HOLD')
    .reduce((sum, entry) => sum + Math.abs(entry.amountPoisha), 0);
  const totalHoldReleases = entries
    .filter((entry) => entry.entryType === 'PAYOUT_HOLD_RELEASE')
    .reduce((sum, entry) => sum + Math.abs(entry.amountPoisha), 0);
  const settledRequestedPayouts = payouts
    .filter((payout) => payout.status === 'paid' && (payout as { entryType?: string }).entryType !== 'direct_settlement')
    .reduce((sum, payout) => sum + payout.requestedAmountPoisha, 0);
  const orphanedHoldPoisha = Math.max(
    0,
    totalHoldDebits - totalHoldReleases - settledRequestedPayouts - unpaidHeldPayoutsPoisha
  );

  // balance.availablePoisha already accounts for negative POST_PAYOUT_CLAWBACK
  // entries, so clawbackDebtPoisha is never subtracted a second time.
  const totalOwedPoisha = Math.max(
    0,
    balance.pendingPoisha +
      balance.lockedPoisha +
      balance.availablePoisha +
      unpaidHeldPayoutsPoisha +
      orphanedHoldPoisha
  );

  return {
    totalEarnedPoisha,
    totalPaidPoisha,
    unpaidHeldPayoutsPoisha,
    orphanedHoldPoisha,
    totalOwedPoisha,
  };
}

/**
 * Spreadsheet formula injection guard (RFC-4180 CSV + leading control/whitespace/fullwidth).
 */
export function escapeCsvTextCell(value: string | null | undefined): string {
  const normalized = String(value ?? '').replace(/\r\n|\r|\n/g, ' ');
  let firstVisibleIndex = 0;
  while (
    firstVisibleIndex < normalized.length &&
    (normalized.charCodeAt(firstVisibleIndex) <= 0x20 ||
      normalized.charCodeAt(firstVisibleIndex) === 0x7f)
  ) {
    firstVisibleIndex += 1;
  }
  const firstVisibleChar = normalized.charAt(firstVisibleIndex);
  const needsPrefix =
    normalized.startsWith('\t') ||
    firstVisibleChar === '=' ||
    firstVisibleChar === '+' ||
    firstVisibleChar === '-' ||
    firstVisibleChar === '@' ||
    firstVisibleChar === '|' ||
    firstVisibleChar === '\uFF1D' ||
    firstVisibleChar === '\uFF0B' ||
    firstVisibleChar === '\uFF0D' ||
    firstVisibleChar === '\uFF20';
  const safe = needsPrefix ? `'${normalized}` : normalized;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildCsvDocument(headers: string[], rows: Array<Array<string | number | null | undefined>>): string {
  const headerLine = headers.map((h) => escapeCsvTextCell(h)).join(',');
  const dataLines = rows.map((row) =>
    row
      .map((cell) => {
        if (typeof cell === 'number' && Number.isFinite(cell)) return String(cell);
        return escapeCsvTextCell(cell === null || cell === undefined ? '' : String(cell));
      })
      .join(',')
  );
  return '\uFEFF' + [headerLine, ...dataLines].join('\r\n') + '\r\n';
}

export function parseBulkCsvRows(source: string, maxRows = 500): string[][] {
  if (new TextEncoder().encode(source).byteLength > 512 * 1024) {
    throw new Error('CSV_TOO_LARGE');
  }
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let closedQuote = false;
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

  for (let index = 0; index <= text.length; index++) {
    const character = text[index];
    if (character === '"') {
      if (quoted && text[index + 1] === '"') {
        field += '"';
        index++;
      } else if (!quoted && field) {
        throw new Error('INVALID_CSV_QUOTE');
      } else {
        quoted = !quoted;
        closedQuote = !quoted;
      }
    } else if ((character === ',' || character === '\n' || character === undefined) && !quoted) {
      row.push(field.trim());
      field = '';
      closedQuote = false;
      if (character !== ',') {
        if (row.some((value) => value)) rows.push(row);
        row = [];
        if (rows.length > maxRows + 1) throw new Error('CSV_ROW_LIMIT');
      }
    } else if (character !== undefined) {
      if (closedQuote && !/\s/.test(character)) throw new Error('INVALID_CSV_QUOTE');
      if (!closedQuote) field += character;
    }
  }

  if (quoted) throw new Error('INVALID_CSV_QUOTE');
  if (!rows.length) throw new Error('EMPTY_CSV');
  return rows;
}
