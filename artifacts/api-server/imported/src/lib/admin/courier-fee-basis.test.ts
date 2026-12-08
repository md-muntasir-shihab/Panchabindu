import assert from 'node:assert/strict';
import test from 'node:test';
import { computeCourierProviderFees } from './phase4b-service';

/**
 * CR2-07 regression: a provider's payable is COD minus fees actually kept by the courier.
 * Fees used to fall back to "remittance fees only" as soon as one remittance existed, which
 * dropped the charge of every delivered parcel that had not been settled yet.
 */

const parcel = (
  parcelId: string,
  status: 'dispatched' | 'in_transit' | 'delivered' | 'returned' | 'settled',
  codPoisha: number,
  feePoisha: number,
  orderNo: string | null = null
) => ({
  parcelId,
  orderNo,
  status,
  collectableCodPoisha: codPoisha,
  courierChargePoisha: feePoisha,
});

const remittance = (
  input: {
    parcelId?: string | null;
    orderNo?: string | null;
    isStandalone?: boolean;
    expectedCodPoisha?: number;
    feePoisha?: number;
  } = {}
) => ({
  parcelId: input.parcelId ?? null,
  orderNo: input.orderNo ?? null,
  isStandalone: input.isStandalone ?? false,
  expectedCodPoisha: input.expectedCodPoisha ?? 0,
  courierFeeDeductedPoisha: input.feePoisha ?? 0,
});

test('a parcel-linked remittance is counted once, not on top of the parcel charge', () => {
  const result = computeCourierProviderFees({
    parcels: [parcel('PCL-1', 'settled', 150000, 6000, 'ORD-1')],
    remittances: [remittance({ parcelId: 'PCL-1', orderNo: 'ORD-1', feePoisha: 6000 })],
  });
  assert.equal(result.remittanceFeeTotal, 6000);
  assert.equal(result.accruedUncoveredFeesPoisha, 0);
  assert.equal(result.effectiveFeesPoisha, 6000);
});

test('the charge of an unremitted delivered parcel still reduces the receivable', () => {
  const result = computeCourierProviderFees({
    parcels: [parcel('PCL-1', 'delivered', 100000, 5000, 'ORD-1')],
    remittances: [],
  });
  assert.equal(result.effectiveFeesPoisha, 5000);
});

test('in-transit and returned parcels do not accrue a fee before money moves', () => {
  const result = computeCourierProviderFees({
    parcels: [parcel('PCL-1', 'in_transit', 80000, 4000), parcel('PCL-2', 'returned', 60000, 3000)],
    remittances: [],
  });
  assert.equal(result.effectiveFeesPoisha, 0);
});

test('a standalone batch remittance settles the oldest uncovered parcel instead of double counting', () => {
  // The 2026-11 fixture: one delivered Pathao parcel (COD ৳1500, fee ৳110) settled by a
  // standalone ৳1500 batch remittance that also reports ৳110 fee.
  const result = computeCourierProviderFees({
    parcels: [parcel('PCL-P1', 'delivered', 150000, 11000)],
    remittances: [remittance({ isStandalone: true, expectedCodPoisha: 150000, feePoisha: 11000 })],
  });
  assert.equal(result.remittanceFeeTotal, 11000);
  assert.equal(result.accruedUncoveredFeesPoisha, 0);
  assert.equal(result.effectiveFeesPoisha, 11000);
});

test('a batch remittance that only covers one parcel leaves the other parcel fee accrued', () => {
  const result = computeCourierProviderFees({
    parcels: [
      parcel('PCL-1', 'delivered', 50000, 3000),
      parcel('PCL-2', 'delivered', 70000, 4000),
    ],
    remittances: [remittance({ isStandalone: true, expectedCodPoisha: 50000, feePoisha: 1000 })],
  });
  assert.equal(result.remittanceFeeTotal, 1000);
  assert.equal(result.accruedUncoveredFeesPoisha, 4000);
  assert.equal(result.effectiveFeesPoisha, 5000);
});

test('an order-linked remittance also covers that order\'s parcel charge', () => {
  const result = computeCourierProviderFees({
    parcels: [parcel('PCL-1', 'delivered', 40000, 2500, 'ORD-9')],
    remittances: [remittance({ orderNo: 'ORD-9', feePoisha: 2500 })],
  });
  assert.equal(result.effectiveFeesPoisha, 2500);
});
