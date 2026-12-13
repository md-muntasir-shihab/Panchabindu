// Isolated verification for the admin order-email pipeline (Resend):
// encrypted key storage, settings validation, real HTTP payloads against a local mock provider,
// per-event toggles and provider-failure logging.

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { ActorSecurityContext } from '../../types/permissions';

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'panchabindu-admin-email-'));
process.chdir(fixture);
process.env.NODE_ENV = 'test';
process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH = '1';
process.env.CREDENTIALS_ENCRYPTION_KEY = 'isolated-admin-email-fixture-key-2026-abcdef';

const received: Array<{ auth: string | undefined; body: Record<string, unknown> }> = [];
let providerResponse: { status: number; body: unknown } = { status: 200, body: { id: 'msg_mock_1' } };

const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (chunk: Buffer) => chunks.push(chunk));
  req.on('end', () => {
    received.push({
      auth: req.headers.authorization,
      body: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown>,
    });
    res.writeHead(providerResponse.status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(providerResponse.body));
  });
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
process.env.RESEND_API_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  // Leave the fixture before deleting it — Windows refuses to remove a live cwd.
  process.chdir(os.tmpdir());
  fs.rmSync(fixture, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const { getMaskedCredentialsList, readIntegrationSecret, saveOrRevokeEncryptedCredential } = await import(
  '../admin/phase4c-service'
);
const {
  getNotificationEmailSettings,
  getRecentNotificationEmailLogs,
  sendOrderStatusEmail,
  sendTestAdminEmail,
  updateNotificationEmailSettings,
} = await import('./admin-email');
const { readErpState, writeErpState } = await import('../db/repository');

const superAdmin = {
  userId: 'usr-super-admin',
  username: 'admin',
  roleSlug: 'super_admin',
  vendorId: null,
  mustChangePassword: false,
  totpEnrolled: true,
  require2fa: true,
  maxDiscountBp: 0,
  maskCustomerPiiForVendor: false,
} as unknown as ActorSecurityContext;

test('the Resend key is encrypted at rest and never returned to the browser', () => {
  const saved = saveOrRevokeEncryptedCredential(superAdmin, {
    keyName: 'RESEND_API_KEY',
    rawSecretValue: 're_test_secret_123456',
  });
  assert.equal(saved.success, true);
  assert.equal(readIntegrationSecret('RESEND_API_KEY'), 're_test_secret_123456');
  assert.ok(!JSON.stringify(getMaskedCredentialsList()).includes('re_test_secret_123456'));
});

test('notification settings reject invalid addresses and store the sender/toggles', () => {
  const invalidAdmin = updateNotificationEmailSettings(superAdmin, {
    enabled: true,
    adminEmail: 'not-an-email',
    fromEmail: 'orders@example.com',
  });
  assert.equal(invalidAdmin.success, false);

  const invalidFrom = updateNotificationEmailSettings(superAdmin, {
    enabled: true,
    adminEmail: 'owner@example.com',
    fromEmail: 'nope',
  });
  assert.equal(invalidFrom.success, false);

  const saved = updateNotificationEmailSettings(superAdmin, {
    enabled: true,
    adminEmail: 'owner@example.com',
    fromEmail: 'Panchabindu Orders <orders@example.com>',
  });
  assert.equal(saved.success, true);
  assert.equal(saved.settings.enabled, true);
  assert.equal(saved.settings.adminEmail, 'owner@example.com');
  assert.equal(saved.settings.resendKeyConfigured, true);
  assert.equal(saved.settings.events.ORDER_DELIVERED, true);
  assert.equal(getNotificationEmailSettings().fromEmail, 'Panchabindu Orders <orders@example.com>');
});

test('the test email reaches Resend with the stored key and recipient', async () => {
  const result = await sendTestAdminEmail(superAdmin);
  assert.equal(result.success, true);
  const request = received.at(-1)!;
  assert.equal(request.auth, 'Bearer re_test_secret_123456');
  assert.deepEqual(request.body.to, ['owner@example.com']);
  assert.match(String(request.body.subject), /টেস্ট নোটিফিকেশন/);
  assert.equal(getRecentNotificationEmailLogs(1)[0]!.status, 'sent');
});

test('an order status change emails the owner and honours the per-event toggle', async (t) => {
  const erp = readErpState();
  const seed = erp.orders[0];
  if (!seed) {
    t.skip('no seeded order available in this fixture');
    return;
  }

  const orderNo = 'ORD-MAIL-TEST-1';
  erp.orders = [
    {
      ...seed,
      orderNo,
      status: 'shipped' as typeof seed.status,
      customerName: 'Rahim Uddin',
      customerPhone: '01712345678',
      totalPayablePoisha: 120000,
      codCollectablePoisha: 120000,
      paymentStatus: 'unpaid' as typeof seed.paymentStatus,
      trackingCode: 'SF-1234',
    },
    ...erp.orders.filter((order) => order.orderNo !== orderNo),
  ];
  writeErpState(erp);

  const before = received.length;
  await sendOrderStatusEmail({ orderNo, previousStatus: 'packed', actorUsername: 'admin' });
  assert.equal(received.length, before + 1, 'one email is sent for the shipped order');

  const mail = received.at(-1)!.body;
  assert.match(String(mail.subject), /ORD-MAIL-TEST-1/);
  assert.match(String(mail.text), /SF-1234/);
  assert.match(String(mail.text), /Rahim Uddin/);
  assert.equal(getRecentNotificationEmailLogs(1)[0]!.status, 'sent');

  updateNotificationEmailSettings(superAdmin, {
    enabled: true,
    adminEmail: 'owner@example.com',
    fromEmail: 'orders@example.com',
    events: { ORDER_SHIPPED: false },
  });
  const beforeToggle = received.length;
  await sendOrderStatusEmail({ orderNo, previousStatus: 'packed', actorUsername: 'admin' });
  assert.equal(received.length, beforeToggle, 'a disabled event sends nothing');
});

test('omitting events keeps the stored toggles and a partial patch only touches named keys', () => {
  // State left by the previous test: ORDER_SHIPPED is off, every other event is on.
  const sender = {
    enabled: true,
    adminEmail: 'owner@example.com',
    fromEmail: 'orders@example.com',
  };

  // 1. A save that only changes the sender must not re-enable a muted event.
  const kept = updateNotificationEmailSettings(superAdmin, { ...sender });
  assert.equal(kept.success, true);
  assert.equal(kept.settings.events.ORDER_SHIPPED, false, 'omitted events keep the stored toggles');
  assert.equal(kept.settings.events.ORDER_CONFIRMED, true);
  assert.equal(getNotificationEmailSettings().events.ORDER_SHIPPED, false, 'toggles survive the read path');

  // 2. A partial patch flips only the keys it names.
  const patched = updateNotificationEmailSettings(superAdmin, {
    ...sender,
    events: { ORDER_CANCELLED: false },
  });
  assert.equal(patched.success, true);
  assert.equal(patched.settings.events.ORDER_CANCELLED, false);
  assert.equal(patched.settings.events.ORDER_SHIPPED, false, 'unnamed toggles keep their stored value');
  assert.equal(patched.settings.events.ORDER_CONFIRMED, true);

  // 3. Naming a key explicitly still turns it back on.
  const restored = updateNotificationEmailSettings(superAdmin, {
    ...sender,
    events: { ORDER_SHIPPED: true, ORDER_CANCELLED: true },
  });
  assert.equal(restored.settings.events.ORDER_SHIPPED, true);
  assert.equal(restored.settings.events.ORDER_CANCELLED, true);
});

test('a provider rejection is recorded in the delivery log instead of throwing', async () => {
  updateNotificationEmailSettings(superAdmin, {
    enabled: true,
    adminEmail: 'owner@example.com',
    fromEmail: 'orders@example.com',
  });
  providerResponse = { status: 422, body: { message: 'The example.com domain is not verified' } };

  const result = await sendTestAdminEmail(superAdmin);
  assert.equal(result.success, false);
  assert.match(result.errorEn ?? '', /422/);
  assert.equal(getRecentNotificationEmailLogs(1)[0]!.status, 'failed');
  assert.match(getRecentNotificationEmailLogs(1)[0]!.errorEn ?? '', /not verified/);

  providerResponse = { status: 200, body: { id: 'msg_mock_2' } };
});

test('an order state transition delivers the alert through the post-response drain', async () => {
  // Regression: the transition used to fire-and-forget the email; on serverless the
  // invocation froze before the send. Now the task is tracked and drained by the
  // request wrapper — this exercises exactly that chain.
  const { executeOrderStateTransition } = await import('../inventory/phase3-inventory-order-engine');
  const { drainPostResponseTasks } = await import('./post-response-tasks');

  updateNotificationEmailSettings(superAdmin, {
    enabled: true,
    adminEmail: 'owner@example.com',
    fromEmail: 'orders@example.com',
  });
  providerResponse = { status: 200, body: { id: 'msg_mock_drain' } };

  const erp = readErpState();
  const seed = erp.orders[0]!;
  const orderNo = 'ORD-MAIL-DRAIN-1';
  erp.orders = [
    {
      ...seed,
      orderNo,
      status: 'pending_confirmation' as typeof seed.status,
      customerName: 'Karim Bepari',
      customerPhone: '01812345678',
      totalPayablePoisha: 99000,
      codCollectablePoisha: 99000,
    },
    ...erp.orders.filter((order) => order.orderNo !== orderNo),
  ];
  writeErpState(erp);

  const before = received.length;
  const transition = executeOrderStateTransition({
    orderNo,
    toState: 'confirmed',
    actorUsername: 'admin',
    actorRole: 'super_admin',
    idempotencyKey: `tr-drain-${orderNo}`,
    reasonBn: 'কল কনফার্মেশন সম্পন্ন',
  });
  assert.equal(transition.success, true, transition.errorBn);

  await drainPostResponseTasks();
  assert.equal(received.length, before + 1, 'the drained task sends exactly one email');
  assert.match(String(received.at(-1)!.body.subject), /ORD-MAIL-DRAIN-1/);
  assert.equal(
    getRecentNotificationEmailLogs(5).find((log) => log.orderNo === orderNo)?.status,
    'sent'
  );
});

test('saving a credential without the master key fails with guidance, not a 500', async () => {
  const priorKey = process.env.CREDENTIALS_ENCRYPTION_KEY;
  delete process.env.CREDENTIALS_ENCRYPTION_KEY;
  try {
    const result = saveOrRevokeEncryptedCredential(superAdmin, {
      keyName: 'RESEND_API_KEY',
      rawSecretValue: 're_should_not_be_stored',
    });
    assert.equal(result.success, false);
    assert.match(result.errorBn ?? '', /CREDENTIALS_ENCRYPTION_KEY/);
  } finally {
    process.env.CREDENTIALS_ENCRYPTION_KEY = priorKey;
  }
  // Nothing was written: the previously saved key is still the one the vault reports.
  assert.equal(readIntegrationSecret('RESEND_API_KEY'), 're_test_secret_123456');
});
