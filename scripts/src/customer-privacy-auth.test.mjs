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
