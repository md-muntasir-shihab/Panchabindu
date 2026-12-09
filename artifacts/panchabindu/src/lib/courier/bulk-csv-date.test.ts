import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCourierBulkExportBundle } from './bulk-csv-exporter';
import { courierInstructionDraft } from '../../components/admin/courier-bulk-csv-panel';

test('courier date filters use Bangladesh time and preserve both distinct notes', () => {
  type Args = Parameters<typeof buildCourierBulkExportBundle>[0];
  const base = { id: '1', orderNo: 'TEST-1', customerName: 'Example', customerPhone: '01700000000', districtId: 47, upazilaId: 365, streetAddress: 'Example street', status: 'confirmed', courierProvider: 'steadfast', codCollectablePoisha: 10000, specialInstruction: 'Delivery instruction', customerNote: 'Customer note', items: [] };
  const orders = [{ ...base, createdAt: '2026-12-08T17:59:59Z' }, { ...base, id: '2', orderNo: 'TEST-2', createdAt: '2026-12-08T18:00:00Z' }, { ...base, id: '3', orderNo: 'TEST-3', createdAt: 'invalid' }];
  const result = buildCourierBulkExportBundle({ orders, orderLines: [], products: [], format: 'steadfast', fromDate: '2026-12-09', toDate: '2026-12-09', forceExportFlagged: true } as unknown as Args);
  assert.deepEqual(result.previewRows.map((r) => r.orderNo), ['TEST-2']);
  assert.match(result.previewRows[0]!.values.Note!, /Delivery instruction/);
  assert.match(result.previewRows[0]!.values.Note!, /Customer note/);
});


test('courier edit never copies a private staff note or invents a store name', () => {
  const privateOnly = { specialInstruction: '', internalStaffNote: 'SYNTHETIC-PRIVATE' };
  assert.equal(courierInstructionDraft(privateOnly), '');
  type Args = Parameters<typeof buildCourierBulkExportBundle>[0];
  const input = { id: '1', orderNo: 'TEST-1', customerName: 'Example', customerPhone: '01700000000', districtId: 47, upazilaId: 365, streetAddress: 'Example street', status: 'confirmed', courierProvider: 'pathao', codCollectablePoisha: 10000, createdAt: '2026-12-08T20:00:00Z', ...privateOnly, items: [] };
  const result = buildCourierBulkExportBundle({ orders: [input], orderLines: [], products: [], format: 'pathao', forceExportFlagged: true } as unknown as Args);
  assert.equal(result.previewRows[0]!.editSeed.pathaoStoreName, '');
  assert.doesNotMatch(result.csvContent, /SYNTHETIC-PRIVATE/);
});
