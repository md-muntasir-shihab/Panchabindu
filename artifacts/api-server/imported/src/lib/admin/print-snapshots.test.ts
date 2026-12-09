import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

/**
 * Print snapshots and design settings live in the runtime JSON store, whose path is resolved from
 * the process working directory at module load. This file switches to a temporary directory first,
 * then imports the service, so the test never touches the real `.data` folder.
 */

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'panchabindu-print-'));
process.chdir(tempDir);
// The admin store refuses to read a local identity unless sandbox auth is enabled.
process.env.NODE_ENV = 'test';
process.env.PANCHABINDU_PERSISTENCE = 'json';
process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH = '1';
process.env.CREDENTIALS_ENCRYPTION_KEY = 'test-credentials-encryption-key-32-chars-min';

const service = await import('./phase4b-service');

const ctx = {
  userId: 'usr-test-super',
  username: 'test-admin',
  roleSlug: 'super_admin',
  vendorId: null,
  maskCustomerPiiForVendor: false,
} as unknown as Parameters<typeof service.recordPrintSnapshots>[0];

function readStore(): {
  printSnapshots?: Array<{ orderNo: string; version: number; copyType: string; auditLogId?: string; fileName: string }>;
  printConfigV2?: { layout: { accentHex: string; logoPosition: string }; typography: { fontScale: number } };
} {
  const file = path.join(tempDir, '.data', 'erp-phase4b-store.json');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

test('recordPrintSnapshot stores copy type, file name and audit link, and bumps the version', () => {
  service.recordPrintSnapshot(ctx, 'ORD-1', 'full', 'PB_20261208_ORDER-ORD-1_FULL.pdf', 'hash-1', { a: 1 }, 'aud-1');
  service.recordPrintSnapshot(ctx, 'ORD-1', 'customer', 'PB_20261208_ORDER-ORD-1_CUSTOMER.pdf', 'hash-2', { a: 2 }, 'aud-2');

  const rows = readStore().printSnapshots ?? [];
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.version, 1);
  assert.equal(rows[1]?.version, 2);
  assert.equal(rows[1]?.copyType, 'customer');
  assert.equal(rows[1]?.auditLogId, 'aud-2');
  assert.equal(rows[1]?.fileName, 'PB_20261208_ORDER-ORD-1_CUSTOMER.pdf');
});

test('recordPrintSnapshots writes a whole batch in one go', () => {
  service.recordPrintSnapshots(ctx, [
    { orderNo: 'ORD-2', copyType: 'full', fileName: 'a.pdf', sha256: 'h1', snapshot: {} },
    { orderNo: 'ORD-3', copyType: 'full', fileName: 'b.pdf', sha256: 'h2', snapshot: {} },
  ]);
  const rows = readStore().printSnapshots ?? [];
  assert.equal(rows.filter((row) => row.orderNo === 'ORD-2').length, 1);
  assert.equal(rows.filter((row) => row.orderNo === 'ORD-3').length, 1);
});

test('design updates are validated and audited; locked fields cannot be hidden', () => {
  const ok = service.updatePrintDesignSettings(ctx, {
    accentHex: '#0f6bff',
    logoPosition: 'right',
    fontScale: 1.1,
    showNotes: false,
    fields: { customerEmail: false },
  });
  assert.equal(ok.success, true);
  const stored = readStore().printConfigV2;
  assert.equal(stored?.layout.accentHex, '#0f6bff');
  assert.equal(stored?.layout.logoPosition, 'right');
  assert.equal(stored?.typography.fontScale, 1.1);

  const locked = service.updatePrintDesignSettings(ctx, { fields: { customerPhone: false } });
  assert.equal(locked.success, false);

  const badColour = service.updatePrintDesignSettings(ctx, { accentHex: 'blue' });
  assert.equal(badColour.success, false);

  const badScale = service.updatePrintDesignSettings(ctx, { fontScale: 3 });
  assert.equal(badScale.success, false);

  const vendor = service.updatePrintDesignSettings(
    { ...ctx, roleSlug: 'vendor' } as typeof ctx,
    { accentHex: '#000000' },
  );
  assert.equal(vendor.success, false);
});

test('courier config rejects secrets-shaped input and bad tracking templates', () => {
  assert.equal(
    service.upsertCourierConfig(ctx, 'steadfast', { trackingUrlTemplate: 'http://x.test/?id={tracking}' }).success,
    false,
  );
  assert.equal(
    service.upsertCourierConfig(ctx, 'steadfast', { trackingUrlTemplate: 'https://x.test/?id={tracking}' }).success,
    true,
  );
  assert.equal(
    service.upsertCourierConfig(ctx, 'steadfast', { logoDataUrl: 'data:image/jpeg;base64,AAAA' }).success,
    false,
  );
  assert.equal(
    service.upsertCourierConfig({ ...ctx, roleSlug: 'packaging_manager' } as typeof ctx, 'pathao', { isActive: false })
      .success,
    false,
  );
});

test('packaging updates reject unknown statuses and non-boolean checks', () => {
  const ok = service.updateOrderPackaging(ctx, 'ORD-9', {
    status: 'packed',
    qualityChecked: true,
  });
  assert.equal(ok.success, true);
  assert.equal(service.updateOrderPackaging(ctx, 'ORD-9', { status: 'lost' as never }).success, false);
  assert.equal(
    service.updateOrderPackaging(ctx, 'ORD-9', { qualityChecked: 'yes' as never }).success,
    false,
  );
  assert.equal(
    service.updateOrderPackaging({ ...ctx, roleSlug: 'vendor' } as typeof ctx, 'ORD-9', { status: 'packed' })
      .success,
    false,
  );
});
