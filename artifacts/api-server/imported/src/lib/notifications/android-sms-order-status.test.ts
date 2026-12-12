import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

// Disposable local fixture only; no real gateway call is ever made (global fetch is mocked).
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-sms-order-status-'));
const originalCwd = process.cwd();
process.chdir(fixture);
process.env.NODE_ENV = 'test';
process.env.PANCHABINDU_PERSISTENCE = 'json';
process.env.CREDENTIALS_ENCRYPTION_KEY = 'isolated-synthetic-key-only-for-test-2026';

const gatewayPassword = 'synthetic-gateway-password-do-not-log';
const rawOrderPhone = '01712345678';
const normalizedOrderPhone = '+8801712345678';

const fetchCalls: Array<{ url: string; body: string }> = [];
const originalFetch = globalThis.fetch;
globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
  const bodyText = String(init?.body ?? '');
  fetchCalls.push({ url: String(url), body: bodyText });
  const parsed = JSON.parse(bodyText) as { id?: string };
  return Response.json({ id: parsed.id, state: 'Pending' }, { status: 202 });
}) as typeof fetch;

const { withRuntimePersistence } = await import('../db/runtime-persistence');
const { readErpState } = await import('../db/repository');
const { readPhase4CStore, writePhase4CStore } = await import('../admin/phase4c-service');
const { encryptSecretAtRest } = await import('../security/crypto-session');
const { listSmsOutbox } = await import('./android-sms-outbox');
const { drainPostResponseTasks } = await import('./post-response-tasks');
const { queueOrderStatusSmsIfEnabled } = await import('./android-sms-order-status');

// Operator explicitly enables Android SIM order-status SMS and stores gateway credentials.
{
  const store = readPhase4CStore();
  store.smsGatewayCredentials = {
    encrypted: encryptSecretAtRest(JSON.stringify({ username: 'synthetic-user', password: gatewayPassword })),
    updatedAt: new Date().toISOString(),
  };
  store.smsStatusAutoSms = { enabled: true, ownerUserId: 'usr-super-admin', updatedAt: new Date().toISOString() };
  writePhase4CStore(store);
}

test('order status change queues and dispatches exactly one SMS after commit', async () => {
  const orderNo = 'ORD-261106-0001';
  const seed = readErpState().orders.find((o) => o.orderNo === orderNo);
  assert.ok(seed, 'seed order exists');
  assert.equal(seed.customerPhone, rawOrderPhone);

  const queued = await withRuntimePersistence(() =>
    queueOrderStatusSmsIfEnabled({
      orderNo,
      previousStatus: 'confirmed',
      nextStatus: 'shipped',
      eventId: 'synthetic-transition-0001',
    })
  );
  assert.ok(queued, 'SMS queued when automation is enabled');
  await drainPostResponseTasks();

  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0]!.url, 'https://api.sms-gate.app/3rdparty/v1/messages');
  const sentBody = JSON.parse(fetchCalls[0]!.body) as { id: string; phoneNumbers: string[] };
  assert.deepEqual(sentBody.phoneNumbers, [normalizedOrderPhone]);

  const raw = fs.readFileSync(path.join(fixture, '.data/erp-phase4c-store.json'), 'utf8');
  assert.doesNotMatch(raw, /synthetic-gateway-password-do-not-log/);
  assert.doesNotMatch(raw, /\+8801712345678/);
  assert.doesNotMatch(raw, /8801712345678/);

  const list = await withRuntimePersistence(() => listSmsOutbox({ userId: 'usr-super-admin', roleSlug: 'super_admin' } as never));
  const entry = list.find((item) => item.id === queued.id);
  assert.equal(entry?.status, 'accepted');
});

test('the same transition eventId never enqueues or sends a second SMS', async () => {
  const before = fetchCalls.length;
  const repeat = await withRuntimePersistence(() =>
    queueOrderStatusSmsIfEnabled({
      orderNo: 'ORD-261106-0001',
      previousStatus: 'confirmed',
      nextStatus: 'shipped',
      eventId: 'synthetic-transition-0001',
    })
  );
  await drainPostResponseTasks();
  assert.ok(repeat, 'idempotent repeat returns the existing entry instead of duplicating');
  assert.equal(fetchCalls.length, before);
});

test('a no-op status edit enqueues nothing', async () => {
  const before = fetchCalls.length;
  const result = await withRuntimePersistence(() =>
    queueOrderStatusSmsIfEnabled({
      orderNo: 'ORD-261106-0001',
      previousStatus: 'shipped',
      nextStatus: 'shipped',
      eventId: 'synthetic-transition-noop',
    })
  );
  await drainPostResponseTasks();
  assert.equal(result, null);
  assert.equal(fetchCalls.length, before);
});

test('disabling automation queues and sends nothing', async () => {
  const store = readPhase4CStore();
  store.smsStatusAutoSms = { enabled: false, ownerUserId: 'usr-super-admin', updatedAt: new Date().toISOString() };
  writePhase4CStore(store);
  const result = await withRuntimePersistence(() =>
    queueOrderStatusSmsIfEnabled({
      orderNo: 'ORD-261106-0001',
      previousStatus: 'shipped',
      nextStatus: 'delivered',
      eventId: 'synthetic-transition-disabled',
    })
  );
  await drainPostResponseTasks();
  assert.equal(result, null);
  // Re-enable for any later checks.
  const reopened = readPhase4CStore();
  reopened.smsStatusAutoSms = { enabled: true, ownerUserId: 'usr-super-admin', updatedAt: new Date().toISOString() };
  writePhase4CStore(reopened);
});

test.after(() => {
  globalThis.fetch = originalFetch;
  process.chdir(originalCwd);
  fs.rmSync(fixture, { recursive: true, force: true });
});
