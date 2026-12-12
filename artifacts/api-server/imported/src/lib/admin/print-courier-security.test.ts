import assert from 'node:assert/strict';
import test from 'node:test';
import { getActorSecurityContext } from './phase4a-service';
import { generateOrderPrintSlips, readPhase4BStore, upsertManualCourierParcel } from './phase4b-service';
import { buildSingleOrderPdf, PrintPermissionError } from './print-v2-service';

test('direct parcel writes cannot settle COD and do not mutate parcel state', () => {
  const actor = getActorSecurityContext('usr-super-admin')!;
  const before = JSON.stringify(readPhase4BStore().manualCourierParcels);
  const result = upsertManualCourierParcel(actor, {
    isStandalone: true, courierProvider: 'manual', deliveryMethodBn: 'Fixture delivery',
    trackingCode: 'AUDIT-SETTLE-REJECT', collectableCodPoisha: 10000,
    courierChargePoisha: 500, status: 'settled',
  });
  assert.equal(result.success, false);
  assert.equal(JSON.stringify(readPhase4BStore().manualCourierParcels), before);
});

test('server removes stale delivery and return dates when a parcel is back in transit', () => {
  const actor = getActorSecurityContext('usr-super-admin')!;
  const result = upsertManualCourierParcel(actor, {
    isStandalone: true, courierProvider: 'manual', deliveryMethodBn: 'Fixture delivery',
    trackingCode: 'AUDIT-TRANSIT-DATES', collectableCodPoisha: 10000,
    courierChargePoisha: 500, status: 'in_transit',
    deliveredAt: '2026-12-01T10:00:00Z', returnedAt: '2026-12-02T10:00:00Z',
  });
  assert.equal(result.success, true, result.errorBn);
  assert.equal(result.parcel?.deliveredAt, null);
  assert.equal(result.parcel?.returnedAt, null);
});

test('packaging staff get redacted DTOs and customer PDF but cannot build internal PDF', async () => {
  const staff = getActorSecurityContext('usr-packaging-01')!;
  const result = generateOrderPrintSlips(staff, { orderNos: ['ORD-261106-0001'] });
  assert.equal(result.success, true);
  assert.equal(result.slips[0]?.internalPart3, null);
  assert.doesNotMatch(JSON.stringify(result.slips), /supplierCostPoisha|internalVendorSku|payoutAccountNo|internalStaffNote/);
  await assert.rejects(() => buildSingleOrderPdf(staff, 'ORD-261106-0001', 'full'), PrintPermissionError);
  const customer = await buildSingleOrderPdf(staff, 'ORD-261106-0001', 'customer');
  assert.equal(customer.includedPage2, false);
  assert.equal(customer.document.page2, undefined);
  assert.equal(Buffer.from(customer.bytes).subarray(0, 4).toString(), '%PDF');
});