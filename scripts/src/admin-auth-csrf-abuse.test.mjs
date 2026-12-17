import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const fixtureDir = mkdtempSync(path.join(tmpdir(), 'pb-admin-abuse-'));
mkdirSync(path.join(fixtureDir, '.data'), { recursive: true });
const origCwd = process.cwd();
process.chdir(fixtureDir);

process.env.NODE_ENV = 'test';
delete process.env.APP_URL;
process.env.PANCHABINDU_BYPASS_AUTH = '0';
process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH = '1';
process.env.PANCHABINDU_PERSISTENCE = 'json';
process.env.CREDENTIALS_ENCRYPTION_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const { default: app } = await import(
  new URL('../../artifacts/api-server/src/app.ts', import.meta.url).href
);
const cryptoMod = await import(
  new URL('../../artifacts/api-server/imported/src/lib/security/crypto-session.ts', import.meta.url).href
);
const { readAdminStore } = await import(
  new URL('../../artifacts/api-server/imported/src/lib/admin/phase4a-service.ts', import.meta.url).href
);

let server;
let base;

test.before(async () => {
  server = http.createServer(app);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) {
    server.closeAllConnections?.();
    server.close();
    await once(server, 'close');
  }
  process.chdir(origCwd);
  try {
    rmSync(fixtureDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  } catch {
    // Best-effort temp cleanup on Windows handle release
  }
});

test('unauthenticated callers are rejected across all hardened admin endpoints', async () => {
  const ws = await fetch(`${base}/api/admin/workspace`);
  assert.equal(ws.status, 401);

  const analytics = await fetch(`${base}/api/admin/analytics`);
  assert.equal(analytics.status, 403);

  const vendors = await fetch(`${base}/api/admin/vendors`);
  assert.equal(vendors.status, 401);

  const payouts = await fetch(`${base}/api/admin/vendor-payouts`);
  assert.equal(payouts.status, 401);

  const priv = await fetch(`${base}/api/admin/customer-privacy?phoneKey=01712345678`);
  assert.equal(priv.status, 403);
});

test('diagnostics requires super_admin auth, enforces CSRF on POST, and enforces 1 MiB body limit', async () => {
  const unauthGet = await fetch(`${base}/api/diagnostics`);
  assert.equal(unauthGet.status, 401);

  const unauthPost = await fetch(`${base}/api/diagnostics`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', connection: 'close' },
    body: JSON.stringify({ hello: 'world' }),
  });
  assert.equal(unauthPost.status, 401);

  const admin = readAdminStore().users.find((u) => u.roleSlug === 'super_admin');
  assert.ok(admin);
  const session = cryptoMod.createAdminSession({
    userId: admin.userId,
    username: admin.username,
    roleSlug: 'super_admin',
  });
  const cookie = `${cryptoMod.ADMIN_SESSION_COOKIE_NAME}=${session.token}`;

  const getRes = await fetch(`${base}/api/diagnostics`, {
    headers: { Cookie: cookie },
  });
  assert.equal(getRes.status, 200);
  const body = await getRes.json();
  assert.equal('persistenceEnvVar' in (body.configuration ?? {}), false);

  const noCsrfPost = await fetch(`${base}/api/diagnostics`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Origin: base, Cookie: cookie, connection: 'close' },
    body: JSON.stringify({ hello: 'world' }),
  });
  assert.equal(noCsrfPost.status, 403);

  const oversizeRes = await fetch(`${base}/api/diagnostics`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      Origin: base,
      Cookie: cookie,
      'x-csrf-token': session.csrfToken,
      connection: 'close',
    },
    body: JSON.stringify({ payload: 'x'.repeat(1024 * 1024 + 128) }),
  });
  assert.equal(oversizeRes.status, 413);
});

test('non-super_admin staff cannot read confidential stock intake fields, analytics, or publish products', async () => {
  const users = readAdminStore().users;
  const staff = users.find((u) => u.roleSlug === 'packaging_manager' || u.roleSlug === 'marketing_manager');
  assert.ok(staff, 'Seeded non-super_admin staff user must exist in test fixture');
  const session = cryptoMod.createAdminSession({
    userId: staff.userId,
    username: staff.username,
    roleSlug: staff.roleSlug,
  });

  const cookie = `${cryptoMod.ADMIN_SESSION_COOKIE_NAME}=${session.token}`;
  const analyticsRes = await fetch(`${base}/api/admin/analytics`, { headers: { Cookie: cookie } });
  assert.equal(analyticsRes.status, 403);

  const wsRes = await fetch(`${base}/api/admin/workspace`, { headers: { Cookie: cookie } });
  assert.equal(wsRes.status, 200);
  const wsData = await wsRes.json();
  for (const row of wsData.stockIntakeVariants ?? []) {
    assert.equal(row.internalVendorSku, undefined, 'internalVendorSku must be stripped for non-super_admin');
    assert.equal(row.supplierCostPoisha, undefined, 'supplierCostPoisha must be stripped for non-super_admin');
  }

  const pubRes = await fetch(`${base}/api/admin/workspace`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      Origin: base,
      Cookie: cookie,
      'x-csrf-token': session.csrfToken,
    },
    body: JSON.stringify({
      operation: 'set_product_status',
      productId: '00000000-0000-4000-8000-000000000101',
      status: 'active',
    }),
  });
  assert.equal(pubRes.status, 403);
});

test('super_admin customer-privacy POST requires CSRF and analytics returns 200', async () => {
  const admin = readAdminStore().users.find((u) => u.roleSlug === 'super_admin');
  assert.ok(admin);
  const session = cryptoMod.createAdminSession({
    userId: admin.userId,
    username: admin.username,
    roleSlug: 'super_admin',
  });
  const cookie = `${cryptoMod.ADMIN_SESSION_COOKIE_NAME}=${session.token}`;

  const noCsrf = await fetch(`${base}/api/admin/customer-privacy`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Origin: base, Cookie: cookie },
    body: JSON.stringify({ action: 'reveal', phoneKey: '01712345678' }),
  });
  assert.equal(noCsrf.status, 403);

  const okPrivacy = await fetch(`${base}/api/admin/customer-privacy`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      Origin: base,
      Cookie: cookie,
      'x-csrf-token': session.csrfToken,
    },
    body: JSON.stringify({ action: 'reveal', phoneKey: '01712345678' }),
  });
  assert.equal(okPrivacy.status, 200);

  const analyticsRes = await fetch(`${base}/api/admin/analytics`, { headers: { Cookie: cookie } });
  assert.equal(analyticsRes.status, 200);
});

test('vendor onboarding rejects unknown question keys with 400 under strict auth', async () => {
  const vendorUser = readAdminStore().users.find((u) => u.roleSlug === 'vendor');
  assert.ok(vendorUser);
  const session = cryptoMod.createAdminSession({
    userId: vendorUser.userId,
    username: vendorUser.username,
    roleSlug: 'vendor',
  });
  const res = await fetch(`${base}/api/vendor/onboarding`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      Origin: base,
      Cookie: `${cryptoMod.ADMIN_SESSION_COOKIE_NAME}=${session.token}`,
      'x-csrf-token': session.csrfToken,
    },
    body: JSON.stringify({ answers15: { __unknown_key__: 'inject' } }),
  });
  assert.equal(res.status, 400);
});
