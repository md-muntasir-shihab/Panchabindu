import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readErpState, writeErpState } from '../db/repository';
import { getActorSecurityContext } from '../admin/phase4a-service';
import { readAdminStore, writeAdminStore } from '../admin/admin-store';
import { readPhase4BStore, writePhase4BStore } from '../admin/phase4b-service';
import {
  computeHmacSha256Hex,
  decryptCourierJson,
  encryptCourierJson,
  maskSecretPreview,
  sanitizeWebhookHeaders,
} from './courier-crypto';
import {
  mapCanonicalCourierStatusToOrderStatus,
  normalizeCourierStatus,
  shouldApplyCourierOrderStatusTransition,
} from './courier-status-normalizer';
import { getMultiCourierAdapter, type FetchLike } from './courier-adapters';
import {
  autoBookOrderWithCourier,
  getCourierProviderBySlugInternal,
  listCourierProvidersPublic,
  listCourierWebhookLogs,
  processDynamicCourierWebhook,
  rotateCourierWebhookSecret,
  syncCourierOrdersStatus,
  testCourierProviderConnection,
  upsertCourierProvider,
} from './courier-registry-service';

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function getSuperAdminCtx() {
  const adminStore = readAdminStore();
  const sa = adminStore.users.find((u) => u.roleSlug === 'super_admin');
  assert.ok(sa, 'Super admin user must exist');
  if (sa.mustChangePassword || (sa.require2fa && !sa.totpEnrolled)) {
    const next = structuredClone(adminStore);
    const mutable = next.users.find((u) => u.userId === sa.userId)!;
    mutable.mustChangePassword = false;
    mutable.require2fa = false;
    writeAdminStore(next);
  }
  const ctx = getActorSecurityContext(sa.userId, { totpVerifiedThisSession: true });
  assert.ok(ctx, 'Super admin context must exist');
  return ctx;
}

function mutateErpState(mutator: (draft: ReturnType<typeof readErpState>) => void) {
  const draft = structuredClone(readErpState());
  mutator(draft);
  writeErpState(draft);
}

describe('Multi-Courier Hub — Crypto, Adapters, Registry, Auto-Book & Webhooks', () => {
  let erpSnapshot: ReturnType<typeof readErpState>;
  let adminSnapshot: ReturnType<typeof readAdminStore>;
  let p4bSnapshot: ReturnType<typeof readPhase4BStore>;

  beforeEach(() => {
    process.env.COURIER_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
    erpSnapshot = structuredClone(readErpState());
    adminSnapshot = structuredClone(readAdminStore());
    p4bSnapshot = structuredClone(readPhase4BStore());
  });

  afterEach(() => {
    writeErpState(erpSnapshot);
    writeAdminStore(adminSnapshot);
    writePhase4BStore(p4bSnapshot);
  });

  it('encrypts credentials with AES-256-GCM and never leaks plaintext in public DTOs', async () => {
    const secretPayload = { api_key: 'sf_live_super_secret_9876', secret_key: 'sk_live_hidden_4321' };
    const cipher = encryptCourierJson(secretPayload);
    assert.ok(!cipher.includes('sf_live_super_secret_9876'));
    assert.ok(!cipher.includes('sk_live_hidden_4321'));
    assert.deepEqual(decryptCourierJson(cipher), secretPayload);

    const ctx = getSuperAdminCtx();
    const saveRes = await upsertCourierProvider(ctx, {
      slug: 'steadfast',
      isActive: true,
      credentials: secretPayload,
    });
    assert.equal(saveRes.success, true);

    const publicList = listCourierProvidersPublic();
    const sf = publicList.find((p) => p.slug === 'steadfast');
    assert.ok(sf);
    assert.equal(sf.hasCredentials, true);
    assert.equal(sf.credentialsMaskedPreview.api_key, maskSecretPreview(secretPayload.api_key));
    const serialized = JSON.stringify(publicList);
    assert.ok(!serialized.includes('sf_live_super_secret_9876'), 'Plaintext API key leaked!');
    assert.ok(!serialized.includes('sk_live_hidden_4321'), 'Plaintext Secret key leaked!');
  });

  it('redacts sensitive authorization/signature headers in webhook logs', () => {
    const clean = sanitizeWebhookHeaders({
      authorization: 'Bearer whsec_super_secret_token',
      'x-pathao-signature': 'sig_abc123456789',
      'content-type': 'application/json',
    });
    assert.ok(!clean.authorization.includes('whsec_super_secret_token'));
    assert.ok(!clean['x-pathao-signature'].includes('sig_abc123456789'));
    assert.equal(clean['content-type'], 'application/json');
  });

  it('normalizes statuses across all 6 couriers into canonical 8-value enum and guards terminal states', () => {
    assert.equal(normalizeCourierStatus('order.created'), 'booked');
    assert.equal(normalizeCourierStatus('picked_up'), 'picked_up');
    assert.equal(normalizeCourierStatus('in_review'), 'booked');
    assert.equal(normalizeCourierStatus('in_transit'), 'in_transit');
    assert.equal(normalizeCourierStatus('out_for_delivery'), 'out_for_delivery');
    assert.equal(normalizeCourierStatus('delivered'), 'delivered');
    assert.equal(normalizeCourierStatus('partial_delivered'), 'partial_delivered');
    assert.equal(normalizeCourierStatus('returned_to_merchant'), 'returned');
    assert.equal(normalizeCourierStatus('cancelled'), 'cancelled');

    assert.equal(mapCanonicalCourierStatusToOrderStatus('partial_delivered'), 'partial_delivered');
    assert.equal(mapCanonicalCourierStatusToOrderStatus('returned'), 'returned');
    assert.equal(mapCanonicalCourierStatusToOrderStatus('cancelled'), 'cancelled');

    // Terminal order must NOT regress to in_transit
    assert.equal(shouldApplyCourierOrderStatusTransition('delivered', 'in_transit').apply, false);
    assert.equal(shouldApplyCourierOrderStatusTransition('cancelled', 'out_for_delivery').apply, false);
    assert.equal(shouldApplyCourierOrderStatusTransition('shipped', 'delivered').apply, true);
  });

  it('Pathao V2.0 adapter auto-refreshes expired token on single 401 retry and handles 202 webhook handshake', async () => {
    const calls: Array<{ url: string; auth: string | null }> = [];
    let refreshedTokens: Record<string, string> | null = null;

    const mockFetch: FetchLike = async (url, init) => {
      const headers = new Headers(init?.headers);
      calls.push({ url, auth: headers.get('Authorization') });
      if (url.includes('/issue-token')) {
        return makeJsonResponse({
          access_token: 'fresh_pathao_access_token',
          refresh_token: 'fresh_pathao_refresh_token',
          expires_in: 3600,
        });
      }
      if (headers.get('Authorization') === 'Bearer expired_token') {
        return makeJsonResponse({ message: 'Unauthenticated' }, 401);
      }
      if (url.includes('/city-list')) {
        return makeJsonResponse({ data: { data: [{ city_id: 1, city_name: 'Dhaka' }] } });
      }
      if (url.includes('/zone-list')) {
        return makeJsonResponse({ data: { data: [{ zone_id: 10, zone_name: 'Dhanmondi' }] } });
      }
      return makeJsonResponse({
        data: { consignment_id: 'PT-CONSIGN-777', order_status: 'Pending' },
      });
    };

    const adapter = getMultiCourierAdapter('pathao');
    const res = await adapter.bookParcel(
      {
        slug: 'pathao',
        name: 'Pathao',
        adapterType: 'pathao',
        environment: 'sandbox',
        credentials: {
          api_token: 'expired_token',
          refresh_token: 'old_refresh',
          client_id: 'cid',
          client_secret: 'csec',
          store_id: '101',
        },
        settings: { autoBookOnOutForDelivery: true, defaultStoreId: '101' },
        fetchFn: mockFetch,
        onTokensUpdated: (next) => {
          refreshedTokens = next;
        },
      },
      {
        orderNo: 'PB-2026-PATHAO',
        recipientName: 'Rahim',
        recipientPhone: '01711111111',
        recipientAddress: 'House 12, Dhanmondi, Dhaka',
        recipientCity: 'Dhaka',
        recipientZone: 'Dhanmondi',
        recipientArea: 'Dhanmondi 27',
        districtName: 'Dhaka',
        upazilaName: 'Dhanmondi',
        codAmountTaka: 1200,
        weightGrams: 500,
        itemQuantity: 1,
        itemDescription: 'Shirt',
      }
    );

    assert.equal(res.success, true, res.error);
    assert.equal(res.consignmentId, 'PT-CONSIGN-777');
    assert.ok(calls.some((c) => c.url.includes('courier-api-sandbox.pathao.com')));
    assert.ok(calls.some((c) => c.url.includes('/issue-token')));
    assert.equal(refreshedTokens?.access_token, 'fresh_pathao_access_token');

    // Webhook handshake returns HTTP 202 + X-Pathao-Merchant-Webhook-Integration-Secret
    const handshakePayload = JSON.stringify({ event: 'webhook_integration' });
    const parsedHandshake = adapter.parseWebhook({
      slug: 'pathao',
      adapterType: 'pathao',
      rawBody: handshakePayload,
      parsedBody: { event: 'webhook_integration' },
      headers: {},
      webhookSecret: 'whsec_pathao_secret',
    });
    assert.equal(parsedHandshake.verified, true);
    assert.equal(parsedHandshake.isHandshake, true);
    assert.equal(parsedHandshake.httpStatus, 202);
    assert.equal(
      parsedHandshake.responseHeaders?.['X-Pathao-Merchant-Webhook-Integration-Secret'],
      'whsec_pathao_secret'
    );
  });

  it('Steadfast adapter sends Api-Key + Secret-Key (never outbound Bearer) and verifies inbound Bearer webhook', async () => {
    let seenHeaders: Headers | null = null;
    const mockFetch: FetchLike = async (_url, init) => {
      seenHeaders = new Headers(init?.headers);
      return makeJsonResponse({
        status: 200,
        consignment: {
          consignment_id: 889900,
          tracking_code: 'SF-TRK-8899',
          status: 'in_review',
        },
      });
    };

    const adapter = getMultiCourierAdapter('steadfast');
    const book = await adapter.bookParcel(
      {
        slug: 'steadfast',
        name: 'Steadfast',
        adapterType: 'steadfast',
        environment: 'production',
        credentials: { api_key: 'sf_key_123', secret_key: 'sf_sec_456' },
        settings: { autoBookOnOutForDelivery: true },
        fetchFn: mockFetch,
      },
      {
        orderNo: 'PB-2026-SF',
        recipientName: 'Karim',
        recipientPhone: '01811111111',
        recipientAddress: 'Mirpur 10, Dhaka',
        recipientCity: 'Dhaka',
        recipientZone: 'Mirpur',
        recipientArea: 'Mirpur 10',
        districtName: 'Dhaka',
        upazilaName: 'Mirpur',
        codAmountTaka: 950,
        weightGrams: 400,
        itemQuantity: 1,
        itemDescription: 'Panjabi',
      }
    );

    assert.equal(book.success, true, book.error);
    assert.equal(book.consignmentId, '889900');
    assert.equal(book.trackingCode, 'SF-TRK-8899');
    assert.equal(seenHeaders?.get('Api-Key'), 'sf_key_123');
    assert.equal(seenHeaders?.get('Secret-Key'), 'sf_sec_456');
    assert.equal(seenHeaders?.get('Authorization'), null);

    // Verify inbound Bearer webhook
    const okHook = adapter.parseWebhook({
      slug: 'steadfast',
      adapterType: 'steadfast',
      rawBody: JSON.stringify({
        consignment_id: 889900,
        invoice: 'PB-2026-SF',
        status: 'delivered',
      }),
      parsedBody: { consignment_id: 889900, invoice: 'PB-2026-SF', status: 'delivered' },
      headers: { authorization: 'Bearer whsec_sf_token' },
      webhookSecret: 'whsec_sf_token',
    });
    assert.equal(okHook.verified, true);
    assert.equal(okHook.canonicalStatus, 'delivered');

    const badHook = adapter.parseWebhook({
      slug: 'steadfast',
      adapterType: 'steadfast',
      rawBody: '{}',
      parsedBody: {},
      headers: { authorization: 'Bearer wrong_secret' },
      webhookSecret: 'whsec_sf_token',
    });
    assert.equal(badHook.verified, false);
    assert.equal(badHook.httpStatus, 401);
  });

  it('RedX, CarryBee (with handshake), Paperfly, eCourier & Manual adapters send provider-exact auth headers', async () => {
    // RedX
    let redxAuth = '';
    const redxRes = await getMultiCourierAdapter('redx').bookParcel(
      {
        slug: 'redx',
        name: 'RedX',
        adapterType: 'redx',
        environment: 'sandbox',
        credentials: { access_token: 'redx_tok', pickup_store_id: '77' },
        settings: { autoBookOnOutForDelivery: true, defaultStoreId: '77' },
        fetchFn: async (_url, init) => {
          redxAuth = new Headers(init?.headers).get('API-ACCESS-TOKEN') ?? '';
          return makeJsonResponse({ tracking_id: 'REDX-5544' });
        },
      },
      {
        orderNo: 'PB-RX',
        recipientName: 'Nadia',
        recipientPhone: '01722222222',
        recipientAddress: 'Uttara Sector 7',
        recipientCity: 'Dhaka',
        recipientZone: 'Uttara',
        recipientArea: 'Sector 7',
        districtName: 'Dhaka',
        upazilaName: 'Uttara',
        codAmountTaka: 600,
        weightGrams: 300,
        itemQuantity: 1,
        itemDescription: 'Scarf',
        deliveryAreaId: 12,
      }
    );
    assert.equal(redxRes.success, true, redxRes.error);
    assert.equal(redxAuth, 'Bearer redx_tok');

    // CarryBee headers + handshake
    let cbHeaders: Headers | null = null;
    const cbAdapter = getMultiCourierAdapter('carrybee');
    const cbRes = await cbAdapter.bookParcel(
      {
        slug: 'carrybee',
        name: 'CarryBee',
        adapterType: 'carrybee',
        environment: 'sandbox',
        credentials: { client_id: 'cb_id', client_secret: 'cb_sec', client_context: 'cb_ctx', store_id: 'S1' },
        settings: { autoBookOnOutForDelivery: true, defaultStoreId: 'S1' },
        fetchFn: async (url, init) => {
          cbHeaders = new Headers(init?.headers);
          if (url.includes('/cities')) {
            return makeJsonResponse({ data: { cities: [{ id: 1, name: 'Dhaka' }] } });
          }
          if (url.includes('/zones')) {
            return makeJsonResponse({ data: { zones: [{ id: 10, name: 'Banani' }] } });
          }
          return makeJsonResponse({ data: { order: { consignment_id: 'CB-1001' } } });
        },
      },
      {
        orderNo: 'PB-CB',
        recipientName: 'Sadia',
        recipientPhone: '01733333333',
        recipientAddress: 'Banani',
        recipientCity: 'Dhaka',
        recipientZone: 'Banani',
        recipientArea: 'Block C',
        districtName: 'Dhaka',
        upazilaName: 'Banani',
        codAmountTaka: 800,
        weightGrams: 400,
        itemQuantity: 1,
        itemDescription: 'Bag',
      }
    );
    assert.equal(cbRes.success, true, cbRes.error);
    assert.equal(cbHeaders?.get('Client-ID'), 'cb_id');
    assert.equal(cbHeaders?.get('Client-Secret'), 'cb_sec');
    assert.equal(cbHeaders?.get('Client-Context'), 'cb_ctx');

    const cbHandshake = cbAdapter.parseWebhook({
      slug: 'carrybee',
      adapterType: 'carrybee',
      rawBody: JSON.stringify({ event: 'webhook_integration' }),
      parsedBody: { event: 'webhook_integration' },
      headers: { 'x-cb-webhook-integration-header': 'verify_me' },
      webhookSecret: 'whsec_cb_key',
    });
    assert.equal(cbHandshake.verified, true);
    assert.equal(cbHandshake.isHandshake, true);
    assert.equal(cbHandshake.responseHeaders?.['X-CB-Webhook-Integration-Header'], 'verify_me');

    // Paperfly paperflykey + Basic Auth
    let pfHeaders: Headers | null = null;
    const pfRes = await getMultiCourierAdapter('paperfly').bookParcel(
      {
        slug: 'paperfly',
        name: 'Paperfly',
        adapterType: 'paperfly',
        environment: 'production',
        credentials: { paperfly_key: 'pf_key_9', username: 'm_user', password: 'm_pass' },
        settings: { autoBookOnOutForDelivery: true },
        fetchFn: async (_url, init) => {
          pfHeaders = new Headers(init?.headers);
          return makeJsonResponse({ response_code: 200, success: { tracking_number: 'PF-7711' } });
        },
      },
      {
        orderNo: 'PB-PF',
        recipientName: 'Hasan',
        recipientPhone: '01744444444',
        recipientAddress: 'Chattogram GEC',
        recipientCity: 'Chattogram',
        recipientZone: 'GEC',
        recipientArea: 'GEC Circle',
        districtName: 'Chattogram',
        upazilaName: 'Panchlaish',
        codAmountTaka: 1100,
        weightGrams: 600,
        itemQuantity: 1,
        itemDescription: 'Kurti',
      }
    );
    assert.equal(pfRes.success, true, pfRes.error);
    assert.equal(pfHeaders?.get('paperflykey'), 'pf_key_9');
    assert.ok((pfHeaders?.get('Authorization') ?? '').startsWith('Basic '));

    // eCourier headers
    let ecHeaders: Headers | null = null;
    const ecRes = await getMultiCourierAdapter('ecourier').bookParcel(
      {
        slug: 'ecourier',
        name: 'eCourier',
        adapterType: 'ecourier',
        environment: 'production',
        credentials: { api_key: 'ec_k', api_secret: 'ec_s', user_id: 'ec_u' },
        settings: { autoBookOnOutForDelivery: true, defaultPackageCode: '#2416' },
        fetchFn: async (_url, init) => {
          ecHeaders = new Headers(init?.headers);
          return makeJsonResponse({ success: true, ID: 'ECR-9001' });
        },
      },
      {
        orderNo: 'PB-EC',
        recipientName: 'Tariq',
        recipientPhone: '01755555555',
        recipientAddress: 'Sylhet Zindabazar',
        recipientCity: 'Sylhet',
        recipientZone: 'Sadar',
        recipientArea: 'Zindabazar',
        districtName: 'Sylhet',
        upazilaName: 'Sylhet Sadar',
        codAmountTaka: 550,
        weightGrams: 300,
        itemQuantity: 1,
        itemDescription: 'Tea',
      }
    );
    assert.equal(ecRes.success, true, ecRes.error);
    assert.equal(ecHeaders?.get('API-KEY'), 'ec_k');
    assert.equal(ecHeaders?.get('API-SECRET'), 'ec_s');
    assert.equal(ecHeaders?.get('USER-ID'), 'ec_u');

    // Manual / Branch courier makes ZERO outbound HTTP calls
    let fetchCalled = false;
    const manRes = await getMultiCourierAdapter('manual').bookParcel(
      {
        slug: 'sundarban',
        name: 'Sundarban Courier Service',
        adapterType: 'manual',
        environment: 'production',
        credentials: {},
        settings: { autoBookOnOutForDelivery: false },
        fetchFn: async () => {
          fetchCalled = true;
          return makeJsonResponse({});
        },
      },
      {
        orderNo: 'PB-SB',
        recipientName: 'Mina',
        recipientPhone: '01766666666',
        recipientAddress: 'Rajshahi',
        recipientCity: 'Rajshahi',
        recipientZone: 'Boalia',
        recipientArea: 'Shaheb Bazar',
        districtName: 'Rajshahi',
        upazilaName: 'Boalia',
        codAmountTaka: 700,
        weightGrams: 500,
        itemQuantity: 1,
        itemDescription: 'Silk',
      }
    );
    assert.equal(manRes.manualMode, true);
    assert.equal(fetchCalled, false, 'Manual courier must never trigger outbound HTTP');
  });

  it('autoBookOrderWithCourier enforces duplicate booking guard and keeps order status unchanged on API failure', async () => {
    const ctx = getSuperAdminCtx();
    await upsertCourierProvider(ctx, {
      slug: 'steadfast',
      isActive: true,
      credentials: { api_key: 'sf_k', secret_key: 'sf_s' },
    });

    // Pick an unbooked order and set to shipped
    const state = readErpState();
    const targetOrder = state.orders.find((o) => !o.trackingCode && !o.consignmentId) ?? state.orders[0];
    mutateErpState((draft) => {
      const ord = draft.orders.find((o) => o.orderNo === targetOrder.orderNo)!;
      ord.status = 'shipped';
      ord.trackingCode = null;
      ord.consignmentId = null;
      ord.courierBookingStatus = 'unbooked';
    });

    // 1. Failing API call must NOT change order status to out_for_delivery
    const failRes = await autoBookOrderWithCourier(ctx, targetOrder.orderNo, {
      courierSlug: 'steadfast',
      advanceToOutForDelivery: true,
      fetchFn: async () => makeJsonResponse({ message: 'Invalid recipient phone' }, 422),
    });
    assert.equal(failRes.success, false);
    const afterFail = readErpState().orders.find((o) => o.orderNo === targetOrder.orderNo)!;
    assert.equal(afterFail.status, 'shipped', 'Status must remain unchanged on booking failure');
    assert.equal(afterFail.courierBookingStatus, 'failed');
    assert.ok(afterFail.courierBookingError);

    // 2. Successful booking saves consignmentId + trackingCode and advances to out_for_delivery
    let apiCalls = 0;
    const okRes = await autoBookOrderWithCourier(ctx, targetOrder.orderNo, {
      courierSlug: 'steadfast',
      advanceToOutForDelivery: true,
      fetchFn: async () => {
        apiCalls += 1;
        return makeJsonResponse({
          status: 200,
          consignment: { consignment_id: 551122, tracking_code: 'SF-551122', status: 'in_review' },
        });
      },
    });
    assert.equal(okRes.success, true, okRes.errorEn);
    assert.equal(okRes.consignmentId, '551122');
    assert.equal(apiCalls, 1);

    const afterOk = readErpState().orders.find((o) => o.orderNo === targetOrder.orderNo)!;
    assert.equal(afterOk.status, 'out_for_delivery');
    assert.equal(afterOk.consignmentId, '551122');
    assert.equal(afterOk.courierBookingStatus, 'booked');

    // 3. Second call is strictly blocked by duplicate guard — zero extra API calls
    const dupRes = await autoBookOrderWithCourier(ctx, targetOrder.orderNo, {
      courierSlug: 'steadfast',
      advanceToOutForDelivery: true,
      fetchFn: async () => {
        apiCalls += 1;
        return makeJsonResponse({});
      },
    });
    assert.equal(dupRes.success, true);
    assert.equal(dupRes.alreadyBooked, true);
    assert.equal(apiCalls, 1, 'Duplicate booking must not call provider API again');
  });

  it('processes dynamic webhooks with secret rotation, consignment fallback matching, logging, and polling sync', async () => {
    const ctx = getSuperAdminCtx();
    await upsertCourierProvider(ctx, {
      slug: 'steadfast',
      isActive: true,
      credentials: { api_key: 'sf_k', secret_key: 'sf_s' },
    });
    const rot = await rotateCourierWebhookSecret(ctx, 'steadfast');
    assert.equal(rot.success, true);
    assert.ok(rot.rotatedSecretOnce && rot.rotatedSecretOnce.startsWith('whsec_'));

    const targetOrder = readErpState().orders[0];
    mutateErpState((draft) => {
      const ord = draft.orders.find((o) => o.orderNo === targetOrder.orderNo)!;
      ord.status = 'out_for_delivery';
      ord.courierProvider = 'steadfast';
      ord.courierSlug = 'steadfast';
      ord.consignmentId = '774411';
      ord.trackingCode = 'SF-774411';
      ord.courierBookingStatus = 'booked';
    });

    // Reject forged signature and record log
    const forged = await processDynamicCourierWebhook({
      providerSlug: 'steadfast',
      rawBody: JSON.stringify({ consignment_id: 774411, status: 'delivered' }),
      headers: { authorization: 'Bearer invalid_secret' },
    });
    assert.equal(forged.httpStatus, 401);

    // Accept valid webhook matched by consignment_id ONLY (no invoice/orderNo supplied)
    const valid = await processDynamicCourierWebhook({
      providerSlug: 'steadfast',
      rawBody: JSON.stringify({ consignment_id: 774411, status: 'partial_delivered' }),
      headers: { authorization: `Bearer ${rot.rotatedSecretOnce}` },
    });
    assert.equal(valid.httpStatus, 200);
    assert.equal(valid.success, true);
    assert.equal(valid.body.orderNo, targetOrder.orderNo);
    const updatedOrder = readErpState().orders.find((o) => o.orderNo === targetOrder.orderNo)!;
    assert.equal(updatedOrder.status, 'partial_delivered');
    assert.equal(updatedOrder.courierStatus, 'partial_delivered');

    const logs = listCourierWebhookLogs({ providerSlug: 'steadfast' });
    assert.ok(logs.length >= 2);
    assert.ok(logs.some((l) => l.verificationStatus === 'rejected_signature'));
    assert.ok(logs.some((l) => l.verificationStatus === 'verified' && l.matchedOrderNo === targetOrder.orderNo));

    // Polling sync updates order from partial_delivered -> delivered
    const syncRes = await syncCourierOrdersStatus(ctx, {
      orderNos: [targetOrder.orderNo],
      fetchFn: async () =>
        makeJsonResponse({ status: 200, delivery_status: 'delivered' }),
    });
    assert.equal(syncRes.success, true);
    assert.equal(syncRes.updatedCount, 1);
    assert.equal(
      readErpState().orders.find((o) => o.orderNo === targetOrder.orderNo)!.status,
      'delivered'
    );

    // Test connection caches stores / balance
    const connRes = await testCourierProviderConnection(ctx, 'steadfast', async () =>
      makeJsonResponse({ status: 200, current_balance: 14500 })
    );
    assert.equal(connRes.success, true);
    assert.equal(getCourierProviderBySlugInternal('steadfast')?.settings.lastConnectionStatus, 'ok');

    // Verify CarryBee HMAC webhook signature path end-to-end
    await upsertCourierProvider(ctx, {
      slug: 'carrybee',
      isActive: true,
      credentials: { client_id: 'a', client_secret: 'b', client_context: 'c' },
    });
    const cbRot = await rotateCourierWebhookSecret(ctx, 'carrybee');
    const cbBody = JSON.stringify({ consignment_id: 'CB-NOPE', status: 'in_transit' });
    const cbSig = computeHmacSha256Hex(cbRot.rotatedSecretOnce!, cbBody);
    const cbHook = await processDynamicCourierWebhook({
      providerSlug: 'carrybee',
      rawBody: cbBody,
      headers: { 'x-cb-signature': cbSig },
    });
    assert.equal(cbHook.httpStatus, 404);
    const cbLogs = listCourierWebhookLogs({ providerSlug: 'carrybee' });
    assert.ok(cbLogs.some((l) => l.verificationStatus === 'verified' && l.processingStatus === 'order_not_found'));
  });
});
