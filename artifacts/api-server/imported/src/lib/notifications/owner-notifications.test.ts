import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, createHmac, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const home = process.cwd(), fixture = mkdtempSync(path.join(tmpdir(), 'pb-owner-alerts-'));
process.chdir(fixture);
process.env.NODE_ENV = 'test'; process.env.PANCHABINDU_PERSISTENCE = 'json';
mkdirSync('.data');
after(async () => { process.chdir(home); await rm(fixture, { recursive: true, force: true, maxRetries: 12, retryDelay: 200 }); });

const { captureOwnerChanges, defaultOwnerNotificationSettings, emptyOwnerNotifications, enqueueOwnerSignal, getOwnerState, notificationDocument } = await import('./owner-notification-state');
const { claimOwnerDelivery, dueOwnerReports, recordOwnerWebhook, runOwnerWorker, verifyOwnerWebhook } = await import('./owner-notification-worker');
const { deliverOwnerPush, encryptPushMessage, ownerVapid, parsePushSubscription } = await import('./owner-web-push');
const { withRuntimePersistence, readRuntimeDocument, writeRuntimeDocument, hasActiveRuntimeContext } = await import('../db/runtime-persistence');
const { GET: getSettings, POST: postSettings } = await import('../../../app/api/admin/notifications/route');
const { POST: postWebhook } = await import('../../../app/api/webhooks/resend/route');
const { GET: cron } = await import('../../../app/api/cron/owner-notifications/route');
const { ApiRequest } = await import('../http');
const now = Date.parse('2026-12-14T02:02:00Z');
const settings = () => defaultOwnerNotificationSettings({ enabled: true, adminEmail: 'owner@example.net', fromEmail: 'Store <sender@example.net>' });
const fresh = () => emptyOwnerNotifications(settings());

test('committed business deltas exclude PII and replay; covers bulk/import and manual verification without double firing', () => {
  const erp = 'erp-store.json', vendor = 'erp-phase4b-store.json', admin = 'erp-admin-store.json';
  const state = fresh();
  const order = { id: 'ord1', orderNo: 'ORD-1234', status: 'confirmed', paymentStatus: 'unpaid', customerName: 'Private Customer', customerPhone: '+88012345678' };
  const product = { productId: 'item1', status: 'active', lowStockThreshold: 3, variants: [{ variantId: 'v1', stockAvailable: 8 }, { variantId: 'v2', stockAvailable: 1 }] };
  const before = { [erp]: { orders: [order], products: [product], inquiries: [], manualBkashSubmissions: [{ submissionId: 'p1', orderNo: order.orderNo, status: 'pending_verification' }] },
    [vendor]: { vendors: [], payoutRequests: [], courierRemittanceLedger: [] }, [admin]: { users: [{ userId: 'staff', lockedUntilIso: null }] }, [notificationDocument]: { ownerNotifications: state } };
  const after = { ...before, [erp]: { orders: [{ ...order, status: 'cancelled', paymentStatus: 'paid_verified' }, { ...order, id: 'ord2', status: 'pending_confirmation', paymentStatus: 'unpaid' }],
    products: [{ ...product, variants: [{ variantId: 'v1', stockAvailable: 2 }, { variantId: 'v2', stockAvailable: 0 }] }], inquiries: [{ id: 'inq1', priority: 'normal' }, { id: 'inq2', priority: 'high' }],
    manualBkashSubmissions: [{ submissionId: 'p1', orderNo: order.orderNo, status: 'approved' }, { submissionId: 'p2', orderNo: order.orderNo, status: 'rejected', trxId: 'private-trx' }] },
    [vendor]: { vendors: [{ vendorId: 'v', status: 'pending_onboarding' }], payoutRequests: [{ payoutId: 'p', status: 'requested' }, { payoutId: 'q', status: 'paid' }],
      courierRemittanceLedger: [{ id: 'r', isShortPaymentFlagged: true }, { id: 'batch', isShortPaymentFlagged: true, isStandalone: true }] },
    [admin]: { users: [{ userId: 'staff', lockedUntilIso: new Date(now + 60_000).toISOString() }] } };
  const dirty = new Set([erp, vendor, admin]);
  const captured = captureOwnerChanges(before, after, dirty, now);
  const result = getOwnerState(captured)!;
  assert.deepEqual(result.signals.map(s => s.event).sort(), ['new_order', 'payment_received', 'payment_verified', 'payment_rejected', 'order_cancelled', 'vendor_application', 'payout_request', 'payout_payment', 'courier_problem', 'low_stock', 'out_of_stock', 'important_inquiry', 'security_alert'].sort());
  assert.equal(result.deliveries.length, result.signals.length);
  assert.doesNotMatch(JSON.stringify(result), /Private Customer|88012345678|private-trx/);
  assert.equal(captureOwnerChanges(after, { ...after, [notificationDocument]: captured }, dirty, now), undefined);
});

test('stable event keys and per-target fanout; delivery claim snapshots do not retry ambiguous push', () => {
  const state = fresh(); state.settings.recipients = [state.settings.ownerEmail, 'backup@example.net']; state.settings.channels.push = true;
  state.devices.push({ id: 'device', label: 'test', userId: 'admin', keyId: 'test', secret: 'fixture', createdAt: new Date(now).toISOString() });
  enqueueOwnerSignal(state, { event: 'new_order', key: 'order-1' }, now);
  assert.equal(enqueueOwnerSignal(state, { event: 'new_order', key: 'order-1' }, now), false);
  assert.equal(state.deliveries.length, 3);
  const push = state.deliveries.find(d => d.channel === 'push')!;
  assert.equal(claimOwnerDelivery(state, now, push.id)?.attempts, 1);
  assert.equal(claimOwnerDelivery(state, now, push.id), undefined);
  assert.equal(claimOwnerDelivery(state, now + 120_001, push.id), undefined);
  assert.equal(push.status, 'unknown');
});

test('Dhaka closed-day / closed-week reports observe saved time and dedup keys', () => {
  const state = fresh();
  assert.deepEqual(dueOwnerReports(state, now - 180_000), []);
  assert.deepEqual(dueOwnerReports(state, now), [
    { event: 'daily_report', key: '2026-12-14', start: '2026-12-13', end: '2026-12-13' },
    { event: 'weekly_report', key: '2026-12-14', start: '2026-12-07', end: '2026-12-13' },
  ]);
  state.reportKeys = { daily_report: '2026-12-14', weekly_report: '2026-12-14' };
  assert.deepEqual(dueOwnerReports(state, now + 3_600_000), []);
});

test('digest callback uses raw bytes, rejects tampering/replay and does not regress delivered state', () => {
  const number = Math.floor(now / 1000), key = randomBytes(32), secret = `whsec_${key.toString('base64')}`, id = 'msg_testing';
  const body = Buffer.from('{ "type": "email.delivered" }');
  const signature = createHmac('sha256', key).update(`${id}.${number}.`).update(body).digest('base64');
  const headers = new Headers({ 'svix-id': id, 'svix-timestamp': String(number), 'svix-signature': `v1,${signature}` });
  assert.equal(verifyOwnerWebhook(body, headers, secret, now), true);
  assert.equal(verifyOwnerWebhook(Buffer.from('{"type":"email.delivered"}'), headers, secret, now), false);
  assert.equal(verifyOwnerWebhook(body, headers, secret, now + 301_000), false);
  const state = fresh(); enqueueOwnerSignal(state, { event: 'new_order' }, now);
  state.deliveries[0]!.providerId = 'provider-id';
  assert.equal(recordOwnerWebhook(state, 'provider-id', 'email.delivered', now, id), 'applied');
  assert.equal(recordOwnerWebhook(state, 'provider-id', 'email.delivered', now, id), 'ignored');
  assert.equal(recordOwnerWebhook(state, 'provider-id', 'email.sent', now + 1, 'msg_late'), 'ignored');
  assert.equal(state.deliveries[0]?.status, 'delivered');
});

test('Push encrypts for the browser key, sends signed VAPID to allowed endpoints only', async t => {
  const browser = createECDH('prime256v1'), browserPub = browser.generateKeys();
  const vapidPair = createECDH('prime256v1'); const vapidPub = vapidPair.generateKeys();
  process.env.OWNER_PUSH_VAPID_PUBLIC_KEY = vapidPub.toString('base64url');
  process.env.OWNER_PUSH_VAPID_PRIVATE_KEY = Buffer.concat([Buffer.alloc(32), vapidPair.getPrivateKey()]).subarray(-32).toString('base64url');
  process.env.OWNER_PUSH_VAPID_SUBJECT = 'mailto:owner@example.net';
  const auth = randomBytes(16), push = { endpoint: 'https://fcm.googleapis.com/fcm/send/demo-token', p256dh: browserPub.toString('base64url'), auth: auth.toString('base64url') };
  for (const endpoint of ['http://fcm.googleapis.com/fcm/send/demo', 'https://localhost/admin', 'https://fcm.googleapis.com.example.net/send/demo', 'https://example.net@fcm.googleapis.com/send/demo']) assert.equal(parsePushSubscription({ ...push, endpoint }), null);
  assert.deepEqual(parsePushSubscription(push), push);
  const encoded = encryptPushMessage(push, Buffer.from('demo'));
  const salt = encoded.subarray(0, 16), sender = encoded.subarray(21, 86), ciphertext = encoded.subarray(86);
  assert.equal(encoded.readUInt32BE(16), 4096); assert.equal(encoded[20], 65);
  const hkdf = (ikm: Buffer, s: Buffer, info: Buffer | string, len: number) => Buffer.from(hkdfSync('sha256', ikm, s, info, len));
  const ikm = hkdf(browser.computeSecret(sender), auth, Buffer.concat([Buffer.from('WebPush: info\0'), browserPub, sender]), 32);
  const decipher = createDecipheriv('aes-128-gcm', hkdf(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), hkdf(ikm, salt, 'Content-Encoding: nonce\0', 12));
  decipher.setAuthTag(ciphertext.subarray(-16));
  assert.deepEqual(Buffer.concat([decipher.update(ciphertext.subarray(0, -16)), decipher.final()]), Buffer.from('demo\u0002'));
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, push.endpoint); assert.equal(init.redirect, 'error');
    const headers = new Headers(init.headers); assert.equal(headers.get('content-encoding'), 'aes128gcm');
    const match = /^vapid t=([\w.-]+), k=([\w-]+)$/.exec(headers.get('authorization')!);
    assert.equal(match?.[2], vapidPub.toString('base64url'));
    const [header, body, sig] = match![1]!.split('.') as [string, string, string];
    const token = JSON.parse(Buffer.from(body, 'base64url').toString()); assert.equal(token.aud, 'https://fcm.googleapis.com');
    const key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: vapidPub.subarray(1, 33).toString('base64url'), y: vapidPub.subarray(33).toString('base64url') } });
    assert.equal(verify('sha256', Buffer.from(`${header}.${body}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')), true);
    return new Response(null, { status: 201 });
  });
  assert.equal((await deliverOwnerPush(push, ownerVapid()!, 'sample-delivery')).status, 201);
});

test('failed runtime mutation emits nothing; failed provider cannot roll back order; scheduler retry reuses key', async t => {
  const db = 'erp-store.json', initial = fresh();
  const phase4 = { ownerNotifications: initial, expenses: [], messageTemplates: [], messageLogs: [], automationRules: [], automationLogs: [], sheetsSyncHistory: [], scheduledJobs: [], encryptedCredentialsVault: {}, automationKillSwitchActive: false };
  writeFileSync(`.data/${db}`, JSON.stringify({ orders: [] }));
  writeFileSync(`.data/${notificationDocument}`, JSON.stringify(phase4));
  const order = { id: 'committed', status: 'pending_confirmation', orderNo: 'ORD-TEST' };
  const mutate = async (ok: boolean) => withRuntimePersistence(() => {
    writeRuntimeDocument(db, { orders: [order] }); return new Response(null, { status: ok ? 201 : 422 });
  });
  const read = async () => withRuntimePersistence(() => getOwnerState(readRuntimeDocument(notificationDocument).value)!);
  await mutate(false); assert.equal((await read()).signals.length, 0);
  await mutate(true); await mutate(true);
  const stored = await read(); assert.equal(stored.signals.length, 1);
  const id = stored.deliveries[0]!.id; const later = Date.now();
  process.env.RESEND_API_KEY = 'fixture-resend-key';
  let attempt = 0;
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    assert.equal(hasActiveRuntimeContext(), false);
    assert.equal(new Headers(init.headers).get('idempotency-key'), `owner-notification/${id}`);
    return ++attempt === 1 ? Response.json({ message: 'retry' }, { status: 500 }) : Response.json({ id: 'fixture-provider' });
  });
  assert.equal(await runOwnerWorker(id, later), true);
  assert.equal((await read()).deliveries[0]?.status, 'queued');
  assert.deepEqual(await withRuntimePersistence(() => readRuntimeDocument(db).value), { orders: [order] });
  assert.equal(await runOwnerWorker(id, later + 300_000), true);
  assert.equal((await read()).deliveries[0]?.status, 'accepted');
  assert.equal(attempt, 2);

  const timestamp = String(Math.floor(Date.now() / 1000)), secret = randomBytes(32), eventId = 'msg_delivery_fixture';
  process.env.RESEND_WEBHOOK_SECRET = `whsec_${secret.toString('base64')}`;
  const raw = `{ "type": "email.delivered", "created_at": "${new Date().toISOString()}", "data": { "email_id": "fixture-provider" } }`;
  const signature = createHmac('sha256', secret).update(`${eventId}.${timestamp}.${raw}`).digest('base64');
  const callback = () => new ApiRequest('http://local.test/api/webhooks/resend', { method: 'POST', body: raw, headers: { 'svix-id': eventId, 'svix-timestamp': timestamp, 'svix-signature': `v1,${signature}` } });
  assert.equal((await postWebhook(callback())).status, 204); assert.equal((await postWebhook(callback())).status, 204);
  assert.equal((await read()).deliveries[0]?.status, 'delivered');
});

test('anonymous settings changes, device subscription and cron are denied', async () => {
  assert.equal((await getSettings(new ApiRequest('http://local.test/api/admin/notifications'))).status, 403);
  assert.equal((await postSettings(new ApiRequest('http://local.test/api/admin/notifications', { method: 'POST', body: JSON.stringify({ action: 'subscribe' }) }))).status, 403);
  assert.equal((await cron(new ApiRequest('http://local.test/api/cron/owner-notifications'))).status, 401);
});

test('post-commit fast path sends only after durable success and never rolls back a business write', async t => {
  const { backendRoute } = await import('../db/backend-route');
  const { hasActiveRuntimeContext } = await import('../db/runtime-persistence');
  const state = fresh();
  writeFileSync('.data/erp-phase4c-store.json', JSON.stringify({ ownerNotifications: state, automationKillSwitchActive: false, expenses: [], messageTemplates: [], messageLogs: [], automationRules: [], automationLogs: [], sheetsSyncHistory: [], scheduledJobs: [], encryptedCredentialsVault: {} }));
  writeFileSync('.data/erp-store.json', JSON.stringify({ orders: [] }));
  let sends = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    assert.equal(hasActiveRuntimeContext(), false, 'provider must be outside runtime commit');
    const persisted = await withRuntimePersistence(() => readRuntimeDocument('erp-store.json').value as { orders: { id: string }[] });
    assert.equal(persisted.orders[0]?.id, 'fast-order');
    sends++;
    return Response.json({ id: 'post-commit-provider' });
  });
  const route = backendRoute(async (request: InstanceType<typeof ApiRequest>) => {
    const body = await request.json() as { ok: boolean };
    writeRuntimeDocument('erp-store.json', { orders: [{ id: 'fast-order', orderNo: 'ORD-FAST', status: 'confirmed' }] });
    return Response.json({ success: body.ok }, { status: body.ok ? 201 : 422 });
  });
  const request = (ok: boolean) => new ApiRequest('http://local.test/api/orders', { method: 'POST', body: JSON.stringify({ ok }) });
  assert.equal((await route(request(false))).status, 422); assert.equal(sends, 0);
  assert.equal((await route(request(true))).status, 201); assert.equal(sends, 1);
  const stored = await withRuntimePersistence(() => getOwnerState(readRuntimeDocument(notificationDocument).value)!);
  assert.equal(stored.deliveries[0]?.status, 'accepted');
  assert.equal((await route(request(true))).status, 201); assert.equal(sends, 1, 'replayed business state must not send twice');
});

test('authenticated test-send processes immediately after commit, preserves provider rejection and requires CSRF', async t => {
  process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH = '1';
  process.env.PANCHABINDU_SANDBOX_DISABLE_2FA = '1';
  process.env.CREDENTIALS_ENCRYPTION_KEY = 'owner-alerts-fixture-master-key-never-production';
  process.env.SESSION_SECRET = 'owner-alerts-fixture-session-key-never-production';
  const { readAdminStore, writeAdminStore } = await import('../admin/admin-store');
  const { createAdminSession } = await import('../security/crypto-session');
  const session = await withRuntimePersistence(() => {
    const admin = readAdminStore();
    const user = admin.users.find(u => u.roleSlug === 'super_admin')!;
    user.mustChangePassword = false; user.require2fa = false; user.totpEnrolled = false;
    writeAdminStore(admin);
    return createAdminSession({ userId: user.userId, username: user.username, roleSlug: 'super_admin' });
  });
  const call = (body: object, csrf = true) => postSettings(new ApiRequest('http://local.test/api/admin/notifications', { method: 'POST', headers: { origin: 'http://local.test', cookie: `bg_admin_session=${session.token}`, ...(csrf ? { 'x-csrf-token': session.csrfToken } : {}) }, body: JSON.stringify(body) }));
  assert.equal((await call({ action: 'test_email' }, false)).status, 403);
  let sends = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    assert.equal(hasActiveRuntimeContext(), false);
    sends++;
    return Response.json({ message: 'sender domain is not verified' }, { status: 403 });
  });
  const response = await call({ action: 'test_email' });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, 'processed');
  assert.equal(sends, 1);
  const view = await getSettings(new ApiRequest('http://local.test/api/admin/notifications', { headers: { cookie: `bg_admin_session=${session.token}` } }));
  const data = await view.json();
  assert.equal(data.history[0].status, 'failed');
  assert.equal(data.history[0].code, 'resend_403');
  assert.ok(data.queue.failed > 0);
  assert.equal((await call({ action: 'test_email' })).status, 429, 'rate-limit repeated test sends');
  assert.equal((await call({ action: 'process' })).status, 200);
  assert.equal((await call({ action: 'process' })).status, 429, 'rate-limit manual queue processing');
});