/**
 * Route-level coverage for the consent → link mapping on POST /api/account/orders.
 *
 * This drives the real route module (schema validation + `linkAnalyticsOnSignIn`), not just the
 * linker helper, so the zod rejection of a decline/unknown `consentChoice` and the "links once,
 * idempotent on repeat" guarantee are exercised end to end without a server process.
 *
 * Run: pnpm run test:analytics
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.NODE_ENV = 'development';
process.env.PANCHABINDU_PERSISTENCE = 'json';
// The route's CSRF guard is bypassed for sandbox identities; this is a local fixture only.
process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH = '1';
process.env.CREDENTIALS_ENCRYPTION_KEY = 'isolated-consent-route-fixture-key-2026';
process.chdir(await mkdtemp(join(tmpdir(), 'pb-consent-route-')));

const route = await import(
  new URL('../../artifacts/api-server/imported/app/api/account/orders/route.ts', import.meta.url).href
);
const phase6 = await import(
  new URL('../../artifacts/api-server/imported/src/lib/admin/phase6-service.ts', import.meta.url).href
);

const CONSENT = 'pb_analytics_consent=1';
const PASSWORD = 'Sup3rSecret123';

function signIn(body, cookie) {
  // The route requires a same-origin Origin header (CSRF guard); browsers always send it.
  const headers = { 'content-type': 'application/json', origin: 'http://127.0.0.1' };
  if (cookie) headers.cookie = cookie;
  return route.POST(
    new Request('http://127.0.0.1/api/account/orders', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    })
  );
}

async function signInJson(body, cookie) {
  const response = await signIn(body, cookie);
  return { status: response.status, body: await response.json() };
}

function linkState() {
  const store = phase6.readPhase6Store();
  return {
    links: store.analyticsVisitorLinks ?? {},
    consent: store.analyticsConsentRecords ?? {},
    events: store.analyticsEvents ?? [],
  };
}

function seedVisitor(vid) {
  const store = phase6.readPhase6Store();
  phase6.writePhase6Store({
    ...store,
    analyticsEvents: [{ ts: Date.now(), euid: crypto.randomUUID(), type: 'page_view', vid }],
    analyticsVisitorLinks: {},
    analyticsConsentRecords: {},
  });
}

test('a declined consentChoice is refused by the route and records nothing', async () => {
  const vid = crypto.randomUUID();
  seedVisitor(vid);
  const result = await signInJson(
    { action: 'register', fullName: 'Consent Tester', phone: '01817000001', email: 'c01817000001@example.test', password: PASSWORD, vid, consentChoice: 'decline' },
    CONSENT
  );
  assert.equal(result.status, 400);
  assert.equal(result.body?.success, false);
  assert.deepEqual(linkState().links, {});
  assert.deepEqual(linkState().consent, {});
  assert.equal(linkState().events[0].customer_id, undefined);
});

test('an unknown consentChoice is refused by the route and records nothing', async () => {
  const vid = crypto.randomUUID();
  seedVisitor(vid);
  for (const choice of ['yes', '1', '', 'Accept']) {
    const result = await signInJson(
      { action: 'register', fullName: 'Consent Tester', phone: '01817000002', email: 'c01817000002@example.test', password: PASSWORD, vid, consentChoice: choice },
      CONSENT
    );
    assert.equal(result.status, 400, `choice ${JSON.stringify(choice)}`);
    assert.deepEqual(linkState().consent, {});
  }
});

test("'accept' links once, attributes the pre-login event, and stays idempotent", async () => {
  const vid = crypto.randomUUID();
  seedVisitor(vid);

  const first = await signInJson(
    { action: 'register', fullName: 'Consent Tester', phone: '01817000003', email: 'c01817000003@example.test', password: PASSWORD, vid, consentChoice: 'accept' },
    CONSENT
  );
  assert.equal(first.status, 200);
  assert.equal(first.body?.analyticsLinked, true);

  const state = linkState();
  const customerId = Object.keys(state.consent)[0];
  assert.equal(state.consent[customerId].choice, 'accept');
  assert.equal(state.links[vid].customerId, customerId);
  assert.equal(state.events.filter((event) => event.customer_id === customerId).length, 1);

  const repeat = await signInJson(
    { action: 'login', identifier: '01817000003', password: PASSWORD, vid, consentChoice: 'accept' },
    CONSENT
  );
  assert.equal(repeat.status, 200);
  assert.equal(repeat.body?.analyticsLinked, true);
  const after = linkState();
  assert.deepEqual(Object.keys(after.consent), Object.keys(state.consent));
  assert.equal(after.events.filter((event) => event.customer_id === customerId).length, 1);
  assert.deepEqual(after.links, state.links);
});

test("'choose' links once and the record keeps the choose label", async () => {
  const vid = crypto.randomUUID();
  seedVisitor(vid);

  const first = await signInJson(
    { action: 'register', fullName: 'Consent Tester', phone: '01817000004', email: 'c01817000004@example.test', password: PASSWORD, vid, consentChoice: 'choose' },
    CONSENT
  );
  assert.equal(first.status, 200);
  assert.equal(first.body?.analyticsLinked, true);

  const repeat = await signInJson(
    { action: 'login', identifier: '01817000004', password: PASSWORD, vid, consentChoice: 'choose' },
    CONSENT
  );
  assert.equal(repeat.body?.analyticsLinked, true);

  const state = linkState();
  const records = Object.values(state.consent).filter((record) => record.choice === 'choose');
  assert.equal(records.length, 1, 'a repeat sign-in must not add a second record');
});

test('without the consent cookie the route links nothing even with consentChoice=accept', async () => {
  const vid = crypto.randomUUID();
  seedVisitor(vid);

  const result = await signInJson(
    { action: 'register', fullName: 'Consent Tester', phone: '01817000005', email: 'c01817000005@example.test', password: PASSWORD, vid, consentChoice: 'accept' },
    null
  );
  assert.equal(result.status, 200);
  assert.equal(result.body?.analyticsLinked, false);
  assert.deepEqual(linkState().links, {});
  assert.deepEqual(linkState().consent, {});
  assert.equal(linkState().events[0].customer_id, undefined);
});
