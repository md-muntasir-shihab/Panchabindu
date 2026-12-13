import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_COMMISSION_FILTERS,
  buildCommissionCsv,
  filterCommissionEntries,
  formatBp,
  summarizeCommission,
  summarizeCommissionByMonth,
  summarizeCommissionByProduct,
} from '../../artifacts/panchabindu/src/lib/vendor/commission-history';
import type { VendorCommissionEntryDTO } from '../../artifacts/panchabindu/src/lib/vendor/vendor-types';

const entry = (
  overrides: Partial<VendorCommissionEntryDTO> & Pick<VendorCommissionEntryDTO, 'entryId'>
): VendorCommissionEntryDTO => ({
  orderNo: 'ORD-261106-0001',
  orderStatus: 'delivered',
  paymentStatus: 'remitted',
  orderedAt: '2026-11-06T06:30:00.000Z',
  deliveredAt: '2026-11-08T06:30:00.000Z',
  productId: 'p1',
  productNameBn: 'ঢাকাই হাফ সিল্ক জামদানি শাড়ি',
  productNameEn: 'Dhakai Half Silk Jamdani Saree',
  variantId: 'v1',
  variantTitleBn: 'লাল',
  variantTitleEn: 'Red',
  publicSku: 'BG-JAM-201',
  quantity: 1,
  unitSalePricePoisha: 245_000,
  unitPlatformFeePoisha: 45_000,
  lineSubtotalPoisha: 245_000,
  lineDiscountPoisha: 0,
  netSalePoisha: 245_000,
  commissionBp: 1837,
  effectiveCommissionBp: 1837,
  commissionPoisha: 45_000,
  payablePoisha: 200_000,
  grossPayablePoisha: 200_000,
  returnedQuantity: 0,
  returnDebitPoisha: 0,
  returnFaultBn: null,
  vendorCostPoisha: 160_000,
  escrowStage: 'locked',
  escrowBucket: 'locked',
  escrowLedgerEntryId: 'vled-1',
  maturesAt: '2026-11-15T06:30:00.000Z',
  payoutIds: [],
  settledPoisha: 0,
  settledAt: null,
  ...overrides,
});

const rows: VendorCommissionEntryDTO[] = [
  entry({ entryId: 'a', publicSku: 'BG-JAM-201' }),
  entry({
    entryId: 'b',
    orderNo: 'ORD-261103-0098',
    orderedAt: '2026-11-03T10:00:00.000Z',
    productId: 'p2',
    productNameBn: 'সুন্দরবনের খলিশা ফুলের মধু',
    productNameEn: 'Sundarbans Khalisha Flower Honey',
    variantTitleBn: '৫০০ গ্রাম',
    variantTitleEn: '500g',
    publicSku: 'BG-HNY-050',
    quantity: 2,
    unitSalePricePoisha: 85_000,
    lineSubtotalPoisha: 170_000,
    lineDiscountPoisha: 20_000,
    netSalePoisha: 150_000,
    commissionBp: 1500,
    effectiveCommissionBp: 1000,
    commissionPoisha: 15_000,
    payablePoisha: 135_000,
    grossPayablePoisha: 135_000,
    vendorCostPoisha: 100_000,
    escrowStage: 'available',
    escrowBucket: 'available',
    maturesAt: '2026-11-10T10:00:00.000Z',
    payoutIds: ['PAY-7'],
    settledPoisha: 135_000,
    settledAt: '2026-11-12T10:00:00.000Z',
  }),
  entry({
    entryId: 'c',
    orderNo: 'ORD-261025-0091',
    orderedAt: '2026-10-25T10:00:00.000Z',
    productId: 'p3',
    productNameBn: 'জামালপুরের নকশি কাঁথা',
    productNameEn: 'Jamalpur Nakshi Kantha',
    variantTitleBn: 'সিঙ্গেল',
    variantTitleEn: 'Single',
    publicSku: 'BG-KNT-010',
    escrowStage: 'reversed',
    escrowBucket: 'reversed',
    escrowLedgerEntryId: null,
    maturesAt: null,
    returnedQuantity: 1,
    returnDebitPoisha: 200_000,
    payablePoisha: 0,
    commissionPoisha: 0,
    effectiveCommissionBp: 0,
  }),
];

test('quick filters narrow by month, stage, product and free text', () => {
  assert.equal(filterCommissionEntries(rows, EMPTY_COMMISSION_FILTERS).length, 3);

  const november = filterCommissionEntries(rows, { ...EMPTY_COMMISSION_FILTERS, month: '2026-11' });
  assert.deepEqual(november.map((row) => row.entryId), ['a', 'b']);

  const available = filterCommissionEntries(rows, { ...EMPTY_COMMISSION_FILTERS, stage: 'available' });
  assert.deepEqual(available.map((row) => row.entryId), ['b']);

  const byProduct = filterCommissionEntries(rows, { ...EMPTY_COMMISSION_FILTERS, productId: 'p3' });
  assert.deepEqual(byProduct.map((row) => row.entryId), ['c']);

  assert.equal(
    filterCommissionEntries(rows, { ...EMPTY_COMMISSION_FILTERS, search: 'bg-hny-050' }).length,
    1
  );
  assert.equal(
    filterCommissionEntries(rows, { ...EMPTY_COMMISSION_FILTERS, search: 'নকশি' }).length,
    1
  );
  assert.equal(
    filterCommissionEntries(rows, { ...EMPTY_COMMISSION_FILTERS, search: 'nothing-matches' }).length,
    0
  );
});

test('summary of the visible rows is internally consistent', () => {
  const totals = summarizeCommission(rows);
  assert.equal(totals.entries, 3);
  assert.equal(totals.units, 4);
  assert.equal(totals.netSalePoisha, 245_000 + 150_000 + 245_000);
  assert.equal(totals.commissionPoisha, 45_000 + 15_000 + 0);
  assert.equal(totals.payablePoisha, 200_000 + 135_000 + 0);
  assert.equal(totals.settledPoisha, 135_000);
  assert.equal(totals.unsettledPoisha, 335_000 - 135_000);
  assert.equal(totals.returnDebitPoisha, 200_000);
  assert.equal(totals.effectiveCommissionBp, Math.round((60_000 * 10_000) / 640_000));
  assert.equal(totals.firstOrderAt, '2026-10-25T10:00:00.000Z');
  assert.equal(totals.lastOrderAt, '2026-11-06T06:30:00.000Z');
});

test('monthly and product roll-ups add back to the summary', () => {
  const months = summarizeCommissionByMonth(rows);
  assert.deepEqual(months.map((row) => row.month), ['2026-11', '2026-10']);
  assert.equal(
    months.reduce((sum, row) => sum + row.commissionPoisha, 0),
    summarizeCommission(rows).commissionPoisha
  );

  const products = summarizeCommissionByProduct(rows);
  assert.equal(products.length, 3);
  assert.equal(products[0].payablePoisha, 200_000);
  assert.equal(products.find((row) => row.productId === 'p2')?.units, 2);
});

test('rate formatting keeps basis points honest in both locales', () => {
  assert.equal(formatBp(1837, 'en'), '18.37%');
  assert.equal(formatBp(1500, 'bn'), '১৫%');
  assert.equal(formatBp(0, 'en'), '0%');
});

test('CSV carries every line, escapes cells and blocks formula injection', () => {
  const csv = buildCommissionCsv(
    [
      ...rows,
      entry({
        entryId: 'd',
        productNameBn: '=HYPERLINK("http://evil")',
        productNameEn: '=HYPERLINK("http://evil")',
        variantTitleBn: 'লাল, নীল',
        variantTitleEn: 'Red, Blue',
      }),
    ],
    'bn'
  );

  const lines = csv.split('\r\n');
  assert.equal(lines.length, 5);
  assert.equal(lines[0].split(',').length, 19);
  assert.ok(lines[0].startsWith('তারিখ,'));

  const bLine = lines[2];
  // Bangla locale renders the date in Bangla digits, so assert on the order key.
  assert.ok(bLine.includes('ORD-261103-0098'));
  assert.ok(bLine.includes('1500.00'));

  const injection = lines[4];
  assert.ok(injection.includes(`"'=HYPERLINK(""http://evil"")"`));
  assert.ok(injection.includes('"লাল, নীল"'));

  // Money is exported in taka with two decimals, never raw poisha.
  assert.ok(lines[1].includes('2450.00'));
  assert.ok(lines[1].includes('450.00'));
});

test('an empty history still produces a header-only CSV', () => {
  const csv = buildCommissionCsv([], 'en');
  assert.equal(csv.split('\r\n').length, 1);
});
