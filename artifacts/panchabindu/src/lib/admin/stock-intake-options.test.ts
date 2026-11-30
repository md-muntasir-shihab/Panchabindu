import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatStockIntakeOptionLabel,
  isRecentlyAddedOption,
  resolveStockIntakeOptions,
  toStockIntakeOption,
} from './stock-intake-options';
import type {
  Product360VariantDTO,
  StockIntakeVariantDTO,
} from './phase4c-service';

/**
 * The stock-receipt dropdown used to be built from Product 360, a super-admin-only
 * aggregate — so for every other admin role the picker was empty and a newly added
 * product "could not be found". These checks lock the fallback and the wording.
 */

const serverRow: StockIntakeVariantDTO = {
  variantId: 'var-1',
  productId: 'prod-1',
  productNameBn: 'নতুন পণ্য',
  productNameEn: 'New product',
  variantTitleBn: 'ফ্রি',
  variantTitleEn: 'Free',
  publicSku: 'BG-NEW-001',
  internalVendorSku: 'VND-001',
  vendorId: 'v-1',
  vendorNameBn: 'ভেন্ডর',
  productStatus: 'draft',
  productCreatedAt: '2026-11-18T10:00:00.000Z',
  stockOnHand: 0,
  stockAvailable: 0,
  stockReserved: 0,
  supplierCostPoisha: 45_000,
};

test('server list wins when present', () => {
  const options = resolveStockIntakeOptions([serverRow], []);
  assert.equal(options.length, 1);
  assert.equal(options[0]!.variantId, 'var-1');
});

test('Product 360 is used as a fallback so the picker is never empty', () => {
  const product360: Product360VariantDTO[] = [
    {
      variantId: 'var-9',
      productId: 'prod-9',
      productNameBn: 'পুরনো পণ্য',
      variantTitleBn: 'মিডিয়াম',
      publicSku: 'BG-OLD-009',
      internalVendorSku: 'VND-009',
      vendorId: 'v-9',
      vendorNameBn: 'ভেন্ডর ৯',
      stockOnHand: 12,
      stockAvailable: 12,
      stockReserved: 0,
      supplierCostPoisha: 30_000,
      platformMarginPoisha: 5_000,
      salePricePoisha: 40_000,
    } as Product360VariantDTO,
  ];
  const options = resolveStockIntakeOptions(undefined, product360);
  assert.equal(options.length, 1);
  assert.equal(options[0]!.variantId, 'var-9');
  assert.equal(options[0]!.productStatus, 'active');
});

test('draft variants are listed, never filtered out of the picker', () => {
  const options = resolveStockIntakeOptions([serverRow], []);
  assert.equal(options[0]!.productStatus, 'draft');
  // Zero stock must not remove it either — receiving stock is exactly the point.
  assert.equal(options[0]!.stockAvailable, 0);
});

test('labels carry SKU, Bangla digits and the draft marker', () => {
  const label = formatStockIntakeOptionLabel({ ...serverRow, stockAvailable: 7 }, 'bn');
  assert.match(label, /^BG-NEW-001 — নতুন পণ্য \(ফ্রি\)/);
  assert.match(label, /স্টক: ৭/);
  assert.match(label, /ড্রাফট/);

  const en = formatStockIntakeOptionLabel({ ...serverRow, productStatus: 'active' }, 'en');
  assert.match(en, /Stock: 0/);
  assert.match(en, /Active/);
});

test('a just-created product is flagged as new, an old one is not', () => {
  const now = '2026-11-19T10:00:00.000Z';
  assert.equal(isRecentlyAddedOption(serverRow, { now }), true);
  assert.equal(
    isRecentlyAddedOption({ ...serverRow, productCreatedAt: '2026-09-01T00:00:00.000Z' }, { now }),
    false
  );
  assert.equal(isRecentlyAddedOption({ ...serverRow, productCreatedAt: null }, { now }), false);
});

test('Product 360 adapter never invents fields', () => {
  const adapted = toStockIntakeOption({
    variantId: 'var-9',
    productId: 'prod-9',
    productNameBn: 'পুরনো পণ্য',
    variantTitleBn: 'মিডিয়াম',
    publicSku: 'BG-OLD-009',
    internalVendorSku: 'VND-009',
    vendorId: 'v-9',
    vendorNameBn: 'ভেন্ডর ৯',
    stockOnHand: 0,
    stockAvailable: 0,
    stockReserved: 0,
    supplierCostPoisha: 0,
  } as Product360VariantDTO);
  assert.equal(adapted.productCreatedAt, null);
  assert.equal(adapted.supplierCostPoisha, 0);
});
