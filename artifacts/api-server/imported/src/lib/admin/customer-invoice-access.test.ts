import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

// Set paths and credentials before loading modules. This fixture never touches real data.
const originalCwd = process.cwd();
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-invoice-access-'));
process.chdir(fixture);
process.env.NODE_ENV = 'test';
process.env.PANCHABINDU_PERSISTENCE = 'json';
process.env.CREDENTIALS_ENCRYPTION_KEY = 'isolated-customer-invoice-key-for-testing-only-2026';
const { ApiRequest } = await import('../http');
const { registerPasswordCustomer } = await import('../security/crypto-session');
const { readErpState, writeErpState } = await import('../db/repository');
const { RUNTIME_DOCUMENTS } = await import('../db/runtime-persistence');
const { GET } = await import('../../../app/api/account/orders/[orderNo]/invoice/route');

function request(orderNo: string, token?: string) {
  return GET(new ApiRequest(`http://localhost/api/account/orders/${orderNo}/invoice`, {
    headers: token ? { cookie: `bg_customer_session=${token}` } : {},
  }), { params: Promise.resolve({ orderNo }) });
}

test('customer invoice requires the linked principal, not an unverified matching phone', async () => {
  const state = readErpState();
  const order = state.orders[0]!;
  const owner = registerPasswordCustomer({ email: 'owner@example.test', phone: '01722223333', password: 'test-password-123' });
  const attacker = registerPasswordCustomer({ email: 'other@example.test', phone: order.customerPhone, password: 'test-password-456' });
  assert.ok(owner.success && attacker.success);
  order.customerId = owner.session.customerId;
  writeErpState(state);
  assert.equal((await request(order.orderNo)).status, 401);
  assert.equal((await request(order.orderNo, attacker.sessionToken)).status, 404);
  assert.equal((await request('MISSING-ORDER', attacker.sessionToken)).status, 404);
  const response = await request(order.orderNo, owner.sessionToken);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control') ?? '', /no-store/);
  assert.match(response.headers.get('content-type') ?? '', /application\/pdf/);
  assert.equal(Buffer.from(await response.arrayBuffer()).subarray(0, 4).toString(), '%PDF');
  const guest = readErpState();
  guest.orders[0]!.customerId = null;
  writeErpState(guest);
  assert.equal((await request(order.orderNo, attacker.sessionToken)).status, 404);
});

test('customer invoice enters durable runtime context before verifying a production session', async () => {
  const state = readErpState();
  const order = state.orders[0]!;
  const owner = registerPasswordCustomer({ email: 'durable@example.test', phone: '01733334444', password: 'test-password-789' });
  assert.ok(owner.success);
  order.customerId = owner.session.customerId;
  writeErpState(state);
  // Initialise all stores used by the renderer in the disposable JSON fixture.
  assert.equal((await request(order.orderNo, owner.sessionToken)).status, 200);
  const documents: Record<string, unknown> = {};
  for (const name of RUNTIME_DOCUMENTS) {
    const file = path.join(fixture, '.data', name);
    if (fs.existsSync(file)) documents[name] = JSON.parse(fs.readFileSync(file, 'utf8'));
  }
  const originalFetch = globalThis.fetch;
  const previous = { nodeEnv: process.env.NODE_ENV, mode: process.env.PANCHABINDU_PERSISTENCE, url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY };
  let reads = 0;
  try {
    process.env.NODE_ENV = 'production';
    process.env.PANCHABINDU_PERSISTENCE = 'postgres';
    process.env.SUPABASE_URL = 'https://database.invalid';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'isolated-test-only-key';
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/rpc/erp_read_runtime_state')) {
        reads++;
        return Response.json({ revision: 1, documents });
      }
      if (url.endsWith('/rpc/erp_commit_runtime_state')) {
        const body = JSON.parse(String(init?.body));
        Object.assign(documents, body.changes);
        return Response.json('2');
      }
      throw new Error('Unexpected network request');
    };
    const response = await request(order.orderNo, owner.sessionToken);
    assert.equal(response.status, 200, await response.clone().text().catch(() => ''));
    assert.equal(Buffer.from(await response.arrayBuffer()).subarray(0, 4).toString(), '%PDF');
    assert.equal(reads, 1);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries({ NODE_ENV: previous.nodeEnv, PANCHABINDU_PERSISTENCE: previous.mode, SUPABASE_URL: previous.url, SUPABASE_SERVICE_ROLE_KEY: previous.key })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test('customer invoice in isolated preview bypass mode downloads preview-visible orders', async () => {
  const state = readErpState();
  const order = state.orders[0]!;
  order.customerId = null;
  writeErpState(state);

  const prev = {
    nodeEnv: process.env.NODE_ENV,
    isolated: process.env.PANCHABINDU_ISOLATED_PREVIEW,
    bypass: process.env.PANCHABINDU_BYPASS_AUTH,
  };
  try {
    process.env.NODE_ENV = 'development';
    process.env.PANCHABINDU_ISOLATED_PREVIEW = '1';
    process.env.PANCHABINDU_BYPASS_AUTH = '1';
    const response = await request(order.orderNo);
    assert.equal(response.status, 200, await response.clone().text().catch(() => ''));
    assert.equal(Buffer.from(await response.arrayBuffer()).subarray(0, 4).toString(), '%PDF');
  } finally {
    for (const [key, value] of Object.entries({
      NODE_ENV: prev.nodeEnv,
      PANCHABINDU_ISOLATED_PREVIEW: prev.isolated,
      PANCHABINDU_BYPASS_AUTH: prev.bypass,
    })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test.after(() => {
  process.chdir(originalCwd);
  fs.rmSync(fixture, { recursive: true, force: true });
});
