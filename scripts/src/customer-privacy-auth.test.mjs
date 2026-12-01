/**
 * Authorization regression tests for /api/admin/customer-privacy (Phase 7).
 * Proves export/anonymize answer 403 without an admin identity — never 503, never 200.
 * Run: pnpm run test:analytics
 *
 * The route reads its JSON runtime store from `process.cwd()/.data`, so the test runs in
 * an isolated temp directory to avoid touching real dev data.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.NODE_ENV = 'development';
process.env.PANCHABINDU_PERSISTENCE = 'json';
delete process.env.PANCHABINDU_ENABLE_SANDBOX_ADMIN;
delete process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH;
process.chdir(await mkdtemp(join(tmpdir(), 'pb-privacy-auth-')));

const route = await import(
  new URL('../../artifacts/api-server/imported/app/api/admin/customer-privacy/route.ts', import.meta.url).href
);

const PHONE = '01712345678';

function postRequest(body) {
  return new Request('http://127.0.0.1:3112/api/admin/customer-privacy', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

test('unauthenticated GET activity is rejected with 403', async () => {
  const response = await route.GET(
    new Request(`http://127.0.0.1:3112/api/admin/customer-privacy?phoneKey=${PHONE}`)
  );
  assert.equal(response.status, 403);
  const body = await response.json();
  assert.equal(body.success, false);
});

test('unauthenticated export is rejected with 403 and returns no payload', async () => {
  const response = await route.POST(postRequest({ action: 'export', phoneKey: PHONE }));
  assert.equal(response.status, 403);
  const body = await response.json();
  assert.equal(body.success, false);
  assert.equal(body.exportPayload, undefined);
});

test('unauthenticated anonymize is rejected with 403 and scrubs nothing', async () => {
  const response = await route.POST(
    postRequest({ action: 'anonymize', phoneKey: PHONE, confirm: 'ANONYMIZE' })
  );
  assert.equal(response.status, 403);
  const body = await response.json();
  assert.equal(body.success, false);
  assert.equal(body.anonymized, undefined);
});

test('unauthenticated reveal is rejected with 403 and leaks no phone', async () => {
  const response = await route.POST(postRequest({ action: 'reveal', phoneKey: PHONE }));
  assert.equal(response.status, 403);
  const body = await response.json();
  assert.equal(body.fullPhone, undefined);
});

test('authenticated reveal without CSRF token is rejected with 403 and leaks no phone', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevSandbox = process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH;
  const prevBypass = process.env.PANCHABINDU_BYPASS_AUTH;
  const prevEncKey = process.env.CREDENTIALS_ENCRYPTION_KEY;
  process.env.NODE_ENV = 'test';
  process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH = '1';
  process.env.PANCHABINDU_BYPASS_AUTH = '0';
  process.env.CREDENTIALS_ENCRYPTION_KEY =
    prevEncKey || '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const cryptoMod = await import(
    new URL('../../artifacts/api-server/imported/src/lib/security/crypto-session.ts', import.meta.url).href
  );
  const { readAdminStore } = await import(
    new URL('../../artifacts/api-server/imported/src/lib/admin/phase4a-service.ts', import.meta.url).href
  );
  const adminUser = readAdminStore().users.find((u) => u.roleSlug === 'super_admin');
  assert.ok(adminUser);
  const session = cryptoMod.createAdminSession({
    userId: adminUser.userId,
    username: adminUser.username,
    roleSlug: 'super_admin',
  });
  try {
    const response = await route.POST(
      new Request('http://127.0.0.1:3112/api/admin/customer-privacy', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://127.0.0.1:3112',
          cookie: `${cryptoMod.ADMIN_SESSION_COOKIE_NAME}=${session.token}`,
        },
        body: JSON.stringify({ action: 'reveal', phoneKey: PHONE }),
      })
    );
    assert.equal(response.status, 403);
    const body = await response.json();
    assert.equal(body.fullPhone, undefined);
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevSandbox === undefined) delete process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH;
    else process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH = prevSandbox;
    if (prevBypass === undefined) delete process.env.PANCHABINDU_BYPASS_AUTH;
    else process.env.PANCHABINDU_BYPASS_AUTH = prevBypass;
    if (prevEncKey === undefined) delete process.env.CREDENTIALS_ENCRYPTION_KEY;
    else process.env.CREDENTIALS_ENCRYPTION_KEY = prevEncKey;
  }
});
