/**
 * Regression tests for the consented visitor → customer analytics link (Phase 7).
 * Run: pnpm run test:analytics
 *
 * Uses an isolated temporary working directory because the JSON runtime store is
 * rooted at `process.cwd()/.data`.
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
process.chdir(await mkdtemp(join(tmpdir(), 'pb-c360-')));

const link = await import(
  new URL('../../artifacts/api-server/imported/src/lib/analytics/analytics-link.ts', import.meta.url).href
);
const phase6 = await import(
  new URL('../../artifacts/api-server/imported/src/lib/admin/phase6-service.ts', import.meta.url).href
);
const repository = await import(
  new URL('../../artifacts/api-server/imported/src/lib/db/repository.ts', import.meta.url).href
);

const {
  hasAnalyticsConsent,
  linkVisitorOnSignIn,
  linkVisitorToCustomer,
  linkedCustomerIdForVisitor,
  customerIdsForPhoneKey,
  activityForCustomerIds,
  consentRecordForCustomer,
  scrubAnalyticsForCustomerIds,
} = link;
const { readPhase6Store, writePhase6Store } = phase6;

const VID = '11111111-2222-3333-4444-555555555555';
const OTHER_VID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const PHONE = '01712345678';
const CUSTOMER = 'cust-0001';

function seedStore(patch) {
  const store = readPhase6Store();
  writePhase6Store({ ...store, ...patch });
}

function events() {
  return readPhase6Store().analyticsEvents ?? [];
}

test.beforeEach(() => {
  seedStore({ analyticsEvents: [], analyticsVisitorLinks: {}, analyticsConsentRecords: {} });
});

test('consent is read from the first-party cookie only', () => {
  const req = (cookie) => ({ headers: { get: (name) => (name === 'cookie' ? cookie : null) } });
  assert.equal(hasAnalyticsConsent(req('pb_analytics_consent=1')), true);
  assert.equal(hasAnalyticsConsent(req('a=b; pb_analytics_consent=1; c=d')), true);
  assert.equal(hasAnalyticsConsent(req('pb_analytics_consent=0')), false);
  assert.equal(hasAnalyticsConsent(req('other=1')), false);
  assert.equal(hasAnalyticsConsent(req(null)), false);
});

function requestWithCookie(cookie) {
  return { headers: { get: (name) => (name === 'cookie' ? cookie : null) } };
}

function linkState() {
  const store = readPhase6Store();
  return {
    links: store.analyticsVisitorLinks ?? {},
    consent: store.analyticsConsentRecords ?? {},
    events: store.analyticsEvents ?? [],
  };
}

function seedVisitor() {
  seedStore({
    analyticsEvents: [
      { ts: 2, euid: 'v1', type: 'page_view', vid: VID },
      { ts: 1, euid: 'v2', type: 'product_view', vid: VID, product_id: 'p1' },
    ],
  });
}

// --- the four cookie states the banner can actually produce -------------------------------

// tracker.ts writes `pb_analytics_consent=1` for BOTH accept and choose, and deletes the cookie
// on decline. So the cookie is a yes/no gate; the label comes from the browser's own choice.
test('accept: cookie=1 links the visitor once and records choice=accept', () => {
  seedVisitor();
  const first = linkVisitorOnSignIn(requestWithCookie('pb_analytics_consent=1'), {
    customerId: CUSTOMER,
    vid: VID,
    choice: 'accept',
  });
  assert.deepEqual(first, { linked: true, attributed: 2 });
  assert.equal(linkState().links[VID].customerId, CUSTOMER);
  assert.equal(linkState().consent[CUSTOMER].choice, 'accept');

  const second = linkVisitorOnSignIn(requestWithCookie('pb_analytics_consent=1'), {
    customerId: CUSTOMER,
    vid: VID,
    choice: 'accept',
  });
  assert.deepEqual(second, { linked: true, attributed: 0 }, 'second sign-in must attribute nothing new');
  assert.equal(linkState().events.filter((e) => e.customer_id === CUSTOMER).length, 2);
});

test('choose: the same cookie value links, but the record keeps the choose label', () => {
  seedVisitor();
  const result = linkVisitorOnSignIn(requestWithCookie('pb_analytics_consent=1'), {
    customerId: CUSTOMER,
    vid: VID,
    choice: 'choose',
  });
  assert.deepEqual(result, { linked: true, attributed: 2 });
  assert.equal(linkState().consent[CUSTOMER].choice, 'choose');
});

test('no consent cookie: nothing links, nothing is recorded as accepted', () => {
  seedVisitor();
  const result = linkVisitorOnSignIn(requestWithCookie(null), {
    customerId: CUSTOMER,
    vid: VID,
    choice: 'accept',
  });
  assert.deepEqual(result, { linked: false, attributed: 0 });
  assert.deepEqual(linkState().links, {});
  assert.deepEqual(linkState().consent, {});
  assert.ok(linkState().events.every((e) => e.customer_id === undefined));
});

test('declined visitor (cookie cleared or 0) is never recorded as accepting', () => {
  for (const cookie of ['pb_analytics_consent=', 'pb_analytics_consent=0', null]) {
    seedVisitor();
    const result = linkVisitorOnSignIn(requestWithCookie(cookie), {
      customerId: CUSTOMER,
      vid: VID,
      choice: 'accept',
    });
    assert.deepEqual(result, { linked: false, attributed: 0 }, `cookie ${JSON.stringify(cookie)}`);
    assert.deepEqual(linkState().consent, {});
    assert.deepEqual(linkState().links, {});
  }
});

test('a garbage cookie value is treated as no consent', () => {
  for (const value of ['yes', 'true', '%31%31', '2', 'on']) {
    seedVisitor();
    const result = linkVisitorOnSignIn(requestWithCookie(`pb_analytics_consent=${value}`), {
      customerId: CUSTOMER,
      vid: VID,
      choice: 'accept',
    });
    assert.equal(result.linked, false, `value ${JSON.stringify(value)}`);
    assert.deepEqual(linkState().consent, {});
  }
});

test('surrounding whitespace around a valid 1 is tolerated', () => {
  seedVisitor();
  const result = linkVisitorOnSignIn(requestWithCookie('pb_analytics_consent= 1 '), {
    customerId: CUSTOMER,
    vid: VID,
    choice: 'accept',
  });
  assert.deepEqual(result, { linked: true, attributed: 2 });
});

test('consented but malformed visitor id links nothing', () => {
  seedVisitor();
  const result = linkVisitorOnSignIn(requestWithCookie('pb_analytics_consent=1'), {
    customerId: CUSTOMER,
    vid: 'not-a-uuid',
    choice: 'accept',
  });
  assert.deepEqual(result, { linked: false, attributed: 0 });
  assert.deepEqual(linkState().links, {});
});

test('pre-login events are attributed on link, and a second run is a no-op', () => {
  seedStore({
    analyticsEvents: [
      { ts: 3, euid: 'e1', type: 'page_view', vid: VID },
      { ts: 2, euid: 'e2', type: 'product_view', vid: VID, product_id: 'p1' },
      { ts: 1, euid: 'e3', type: 'page_view', vid: OTHER_VID },
    ],
  });

  const first = linkVisitorToCustomer({ customerId: CUSTOMER, vid: VID, choice: 'accept' });
  assert.equal(first.linked, true);
  assert.equal(first.attributed, 2);
  assert.equal(linkedCustomerIdForVisitor(VID), CUSTOMER);
  // The other visitor is untouched.
  assert.equal(events().find((e) => e.euid === 'e3').customer_id, undefined);

  const snapshot = JSON.stringify({ events: events(), consent: readPhase6Store().analyticsConsentRecords });

  const second = linkVisitorToCustomer({ customerId: CUSTOMER, vid: VID, choice: 'accept' });
  assert.equal(second.linked, true);
  assert.equal(second.attributed, 0, 'second run must not re-attribute anything');
  assert.equal(
    JSON.stringify({ events: events(), consent: readPhase6Store().analyticsConsentRecords }),
    snapshot,
    'second run must not change stored data',
  );

  assert.equal(consentRecordForCustomer(CUSTOMER).choice, 'accept');
});

test('a visitor already linked to another customer is never re-linked', () => {
  seedStore({ analyticsEvents: [{ ts: 5, euid: 'e1', type: 'page_view', vid: VID }] });
  assert.equal(linkVisitorToCustomer({ customerId: 'cust-A', vid: VID, choice: 'accept' }).linked, true);

  const stolen = linkVisitorToCustomer({ customerId: 'cust-B', vid: VID, choice: 'accept' });
  assert.equal(stolen.linked, false);
  assert.equal(stolen.reason, 'VID_LINKED_TO_ANOTHER_CUSTOMER');
  assert.equal(linkedCustomerIdForVisitor(VID), 'cust-A');
  assert.equal(events()[0].customer_id, 'cust-A');
});

test('a malformed visitor id links nothing', () => {
  const result = linkVisitorToCustomer({ customerId: CUSTOMER, vid: 'x', choice: 'accept' });
  assert.equal(result.linked, false);
  assert.deepEqual(readPhase6Store().analyticsVisitorLinks, {});
});

test('activity is scoped to the linked customer and resolved from the CRM phone key', () => {
  const state = repository.readErpState();
  state.orders.push({
    id: 'order-1',
    orderNo: 'PB-1001',
    customerId: CUSTOMER,
    customerName: 'Test Customer',
    customerPhone: PHONE,
    districtId: 47,
    districtNameBn: 'ঢাকা',
    upazilaId: 365,
    upazilaNameBn: 'ধানমন্ডি',
    streetAddress: 'রোড ১',
    landmark: 'মসজিদ',
    status: 'delivered',
    paymentStatus: 'paid',
    paymentMethod: 'cod',
    deliveryMethod: 'home',
    courierProvider: 'pathao',
    consignmentId: null,
    trackingCode: null,
    addressQualityScore: 90,
    addressFlags: [],
    source: 'web',
    subtotalPoisha: 100000,
    discountPoisha: 0,
    deliveryChargePoisha: 0,
    totalPayablePoisha: 100000,
    advancePaidPoisha: 0,
    codCollectablePoisha: 100000,
    manualPaymentTrxId: null,
  });
  repository.writeErpState(state);

  seedStore({
    analyticsEvents: [
      { ts: 1_000, euid: 'e1', type: 'product_view', vid: VID, product_id: 'p9' },
      { ts: 2_000, euid: 'e2', type: 'page_view', vid: OTHER_VID },
    ],
  });
  linkVisitorToCustomer({ customerId: CUSTOMER, vid: VID, choice: 'accept' });

  const ids = customerIdsForPhoneKey(PHONE);
  assert.deepEqual(ids, [CUSTOMER]);
  const activity = activityForCustomerIds(ids);
  assert.equal(activity.length, 1, 'unlinked visitor events must not appear');
  assert.equal(activity[0].type, 'product_view');
  assert.equal(activity[0].productId, 'p9');
});

test('an unlinked (never consented) visitor leaves no activity at all', () => {
  seedStore({ analyticsEvents: [{ ts: 1, euid: 'e1', type: 'page_view', vid: OTHER_VID }] });
  assert.equal(linkedCustomerIdForVisitor(OTHER_VID), null);
  assert.deepEqual(activityForCustomerIds(['cust-nobody']), []);
});

test('erasure unlinks events, drops links and consent, and is idempotent', () => {
  seedStore({ analyticsEvents: [{ ts: 1, euid: 'e1', type: 'page_view', vid: VID }] });
  linkVisitorToCustomer({ customerId: CUSTOMER, vid: VID, choice: 'accept' });

  const first = scrubAnalyticsForCustomerIds([CUSTOMER]);
  assert.equal(first.eventsUnlinked, 1);
  assert.equal(first.linksRemoved, 1);
  assert.equal(first.consentRecordsRemoved, 1);
  assert.equal(events()[0].customer_id, undefined);
  assert.equal(linkedCustomerIdForVisitor(VID), null);

  const second = scrubAnalyticsForCustomerIds([CUSTOMER]);
  assert.deepEqual(second, { eventsUnlinked: 0, linksRemoved: 0, consentRecordsRemoved: 0 });
});
