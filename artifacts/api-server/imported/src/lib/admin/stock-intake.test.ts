import assert from 'node:assert/strict';
import test from 'node:test';
import { buildStockIntakeVariants } from './phase4c-service';

/**
 * Stock receiving must never depend on the super-admin-only Product 360 aggregate.
 * `buildStockIntakeVariants` is the pure flattening step behind the new
 * `stockIntakeVariants` snapshot field: newest product first, drafts included,
 * zero-stock rows included.
 */

const product = (
  productId: string,
  nameBn: string,
  createdAt: string,
  status: 'draft' | 'active',
  variant: { variantId: string; stock: number }
) => ({
  productId,
  vendorId: 'v-1',
  vendorBusinessName: 'ভেন্ডর',
  nameBn,
  nameEn: productId,
  status,
  createdAt,
  variants: [
    {
      variantId: variant.variantId,
      internalVendorSku: `VND-${variant.variantId}`,
      publicSku: `BG-${variant.variantId}`,
      titleBn: 'ফ্রি',
      titleEn: 'Free',
      stockOnHand: variant.stock,
      stockAvailable: variant.stock,
      stockReserved: 0,
      supplierCostPoisha: 10_000,
    },
  ],
});

test('newest product comes first so a just-added product is at the top', () => {
  const rows = buildStockIntakeVariants([
    product('old', 'পুরনো পণ্য', '2026-01-01T00:00:00.000Z', 'active', {
      variantId: 'a',
      stock: 5,
    }),
    product('new', 'নতুন পণ্য', '2026-11-19T00:00:00.000Z', 'draft', {
      variantId: 'b',
      stock: 0,
    }),
  ]);
  assert.deepEqual(
    rows.map((row) => row.productId),
    ['new', 'old']
  );
});

test('draft and zero-stock variants stay in the list', () => {
  const rows = buildStockIntakeVariants([
    product('draft-zero', 'ড্রাফট', '2026-11-19T00:00:00.000Z', 'draft', {
      variantId: 'd',
      stock: 0,
    }),
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.productStatus, 'draft');
  assert.equal(rows[0]!.stockOnHand, 0);
  assert.equal(rows[0]!.variantId, 'd');
});

test('missing add-dates are not invented', () => {
  const rows = buildStockIntakeVariants([
    {
      ...product('legacy', 'পুরনো', '2026-01-01T00:00:00.000Z', 'active', {
        variantId: 'l',
        stock: 3,
      }),
      createdAt: undefined,
    },
  ]);
  assert.equal(rows[0]!.productCreatedAt, null);
});

test('non-super_admin projection strips internalVendorSku and supplierCostPoisha', () => {
  const secretProduct = product('sec', 'গোপন পণ্য', '2026-11-19T00:00:00.000Z', 'active', {
    variantId: 's',
    stock: 4,
  });
  const staffRows = buildStockIntakeVariants([secretProduct], { includeConfidentialFields: false });
  assert.equal('internalVendorSku' in staffRows[0]!, false);
  assert.equal('supplierCostPoisha' in staffRows[0]!, false);

  const adminRows = buildStockIntakeVariants([secretProduct], { includeConfidentialFields: true });
  assert.equal(adminRows[0]!.internalVendorSku, 'VND-s');
  assert.equal(adminRows[0]!.supplierCostPoisha, 10_000);
});
