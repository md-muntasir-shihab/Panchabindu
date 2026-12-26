import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-sms-route-'));
const originalCwd = process.cwd();
process.chdir(fixture);
process.env.NODE_ENV = 'test';
delete process.env.APP_URL;
delete process.env.CORS_ALLOWED_ORIGINS;
process.env.PANCHABINDU_PERSISTENCE = 'json';
process.env.CREDENTIALS_ENCRYPTION_KEY = 'isolated-synthetic-credentials-key-test-2026';
process.env.SESSION_SECRET = 'isolated-synthetic-session-secret-key-test-2026';
const { ApiRequest } = await import('../http');
const { createAdminSession } = await import('../security/crypto-session');
const { readAdminStore, writeAdminStore } = await import('../admin/admin-store');
const { GET, POST } = await import('../../../app/api/admin/sms-gateway/route');
const { withRuntimePersistence } = await import('../db/runtime-persistence');
const { readPhase4CStore, writePhase4CStore } = await import('../admin/phase4c-service');
const { POST: dispatch } = await import('../../../app/api/admin/sms-gateway/dispatch/route');
const { POST: status } = await import('../../../app/api/admin/sms-gateway/status/route');
const { GET: cron } = await import('../../../app/api/cron/sms-gateway/route');
process.env.CRON_SECRET = 'synthetic-cron-secret-for-tests-only';
const store = readAdminStore();
for (const user of store.users) if (user.userId === 'usr-super-admin' || user.userId === 'usr-marketing-01') { user.mustChangePassword = false; user.totpEnrolled = true; }
writeAdminStore(store);
const admin = createAdminSession({ userId: 'usr-super-admin', username: 'synthetic-admin', roleSlug: 'super_admin' });
const staff = createAdminSession({ userId: 'usr-marketing-01', username: 'synthetic-staff', roleSlug: 'marketing_manager' });
function req(method: string, body?: unknown, token?: string, csrf?: string, origin = 'http://localhost') {
  return new ApiRequest('http://localhost/api/admin/sms-gateway', { method, headers: { host: 'localhost', origin, ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { cookie: `bg_admin_session=${token}` } : {}), ...(csrf ? { 'x-csrf-token': csrf } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
}

test('credentials and queue are super-admin only, CSRF protected, encrypted, and never returned', async () => {
  assert.equal((await GET(req('GET'))).status, 403);
  assert.equal((await GET(req('GET', undefined, staff.token))).status, 403);
  assert.equal((await POST(req('POST', { action: 'save_credentials', username: 'synthetic-user', password: 'synthetic-password' }, admin.token))).status, 403);
  assert.equal((await POST(req('POST', { action: 'save_credentials', username: 'synthetic-user', password: 'synthetic-password' }, admin.token, admin.csrfToken, 'https://evil.example'))).status, 403);
  const saved = await POST(req('POST', { action: 'save_credentials', username: 'synthetic-user', password: 'synthetic-password' }, admin.token, admin.csrfToken));
  assert.equal(saved.status, 200, await saved.clone().text());
  const body = await saved.text();
  assert.doesNotMatch(body, /synthetic-password|synthetic-user|encrypted/);
  assert.match(body, /"configured":true/);
  const raw = fs.readFileSync(path.join(fixture, '.data/erp-phase4c-store.json'), 'utf8');
  assert.doesNotMatch(raw, /synthetic-password|synthetic-user/);
  assert.ok(readAdminStore().auditLogs.some((entry) => entry.actionCode === 'SMS_GATEWAY_CREDENTIALS_SAVED'));
  const message = { action: 'queue', idempotencyKey: 'synthetic-request-1234', phone: '+8801712345678', text: 'secret synthetic text', consentConfirmed: true, consentEvidence: 'recorded synthetic consent' };
  const queued = await POST(req('POST', message, admin.token, admin.csrfToken));
  assert.equal(queued.status, 200, await queued.clone().text());
  const data = await queued.json();
  assert.equal(data.message.status, 'queued');
  assert.equal(data.workerEnabled, true);
  assert.doesNotMatch(JSON.stringify(data), /secret synthetic text|8801712345678|encryptedPayload/);
  const retry = await POST(req('POST', message, admin.token, admin.csrfToken));
  assert.equal((await retry.json()).message.id, data.message.id);
  assert.equal((await dispatch(new ApiRequest('http://localhost/api/admin/sms-gateway/dispatch', { method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/json' }, body: JSON.stringify({ id: data.message.id }) }))).status, 403);
  let calls = 0;
  const previousFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url, init) => { calls++; assert.equal(url, 'https://api.sms-gate.app/3rdparty/v1/messages'); const payload = JSON.parse(String(init?.body)); return Response.json({ id: payload.id, state: 'Pending' }, { status: 202 }); };
    const sendReq = () => new ApiRequest('http://localhost/api/admin/sms-gateway/dispatch', { method: 'POST', headers: { origin: 'http://localhost', host: 'localhost', cookie: `bg_admin_session=${admin.token}`, 'x-csrf-token': admin.csrfToken, 'content-type': 'application/json' }, body: JSON.stringify({ id: data.message.id }) });
    await withRuntimePersistence(() => { const settings = readPhase4CStore(); settings.automationKillSwitchActive = true; writePhase4CStore(settings); });
    assert.equal((await dispatch(sendReq())).status, 409);
    assert.equal(calls, 0);
    await withRuntimePersistence(() => { const settings = readPhase4CStore(); settings.automationKillSwitchActive = false; writePhase4CStore(settings); });
    const responses = await Promise.all([dispatch(sendReq()), dispatch(sendReq())]);
    assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
    assert.equal(calls, 1);
    const sentResult = await responses.find((r) => r.status === 200)!.json();
    assert.equal(sentResult.message.status, 'accepted');
    globalThis.fetch = async (url) => { assert.equal(url, `https://api.sms-gate.app/3rdparty/v1/messages/${data.message.id}`); return Response.json({ id: data.message.id, state: 'Delivered' }); };
    const statusReq = new ApiRequest('http://localhost/api/admin/sms-gateway/status', { method: 'POST', headers: { origin: 'http://localhost', host: 'localhost', cookie: `bg_admin_session=${admin.token}`, 'x-csrf-token': admin.csrfToken, 'content-type': 'application/json' }, body: JSON.stringify({ id: data.message.id }) });
    const checked = await status(statusReq);
    assert.equal(checked.status, 200, await checked.clone().text());
    assert.equal((await checked.json()).message.status, 'delivered');
  } finally { globalThis.fetch = previousFetch; }
  const next = await POST(req('POST', { ...message, idempotencyKey: 'synthetic-request-4567' }, admin.token, admin.csrfToken));
  const nextData = await next.json();
  const cancelled = await POST(req('POST', { action: 'cancel', id: nextData.message.id }, admin.token, admin.csrfToken));
  assert.equal((await cancelled.json()).message.status, 'cancelled');
  const revoked = await POST(req('POST', { action: 'revoke_credentials' }, admin.token, admin.csrfToken));
  assert.equal((await revoked.json()).configured, false);
});
test('background worker is opt-in, authenticated, and claims only once', async () => {
  const workerReq = (key?: string) => new ApiRequest('http://localhost/api/cron/sms-gateway', { headers: key ? { authorization: `Bearer ${key}` } : {} });
  assert.equal((await cron(workerReq())).status, 401);
  assert.equal((await cron(workerReq('wrong'))).status, 401);
  assert.equal((await cron(workerReq(process.env.CRON_SECRET))).status, 200);
  const credentials = await POST(req('POST', { action: 'save_credentials', username: 'synthetic-user', password: 'synthetic-password' }, admin.token, admin.csrfToken));
  assert.equal(credentials.status, 200);
  const message = { action: 'queue', idempotencyKey: 'synthetic-worker-1234', phone: '+8801712345678', text: 'synthetic worker', consentConfirmed: true, consentEvidence: 'synthetic consent note' };
  const queued = await POST(req('POST', message, admin.token, admin.csrfToken));
  const item = (await queued.json()).message;
  assert.equal((await cron(workerReq(process.env.CRON_SECRET))).status, 200);
  const before = await GET(req('GET', undefined, admin.token));
  assert.equal((await before.json()).messages.find((entry: { id: string }) => entry.id === item.id).status, 'queued');
  assert.equal((await POST(req('POST', { action: 'set_background', enabled: true }, staff.token, staff.csrfToken))).status, 403);
  assert.equal((await POST(req('POST', { action: 'set_background', enabled: true }, admin.token, admin.csrfToken))).status, 200);
  let calls = 0; const previous = globalThis.fetch;
  try {
    globalThis.fetch = async (url, init) => { calls++; assert.equal(url, 'https://api.sms-gate.app/3rdparty/v1/messages'); const payload = JSON.parse(String(init?.body)); return Response.json({ id: payload.id, state: 'Pending' }, { status: 202 }); };
    await withRuntimePersistence(() => { const settings = readPhase4CStore(); settings.automationKillSwitchActive = true; writePhase4CStore(settings); });
    assert.equal((await cron(workerReq(process.env.CRON_SECRET))).status, 200);
    assert.equal(calls, 0);
    await withRuntimePersistence(() => { const settings = readPhase4CStore(); settings.automationKillSwitchActive = false; writePhase4CStore(settings); });
    const responses = await Promise.all([cron(workerReq(process.env.CRON_SECRET)), cron(workerReq(process.env.CRON_SECRET))]);
    assert.ok(responses.every((r) => r.status === 200));
    assert.equal(calls, 1);
    const after = await GET(req('GET', undefined, admin.token));
    assert.equal((await after.json()).messages.find((entry: { id: string }) => entry.id === item.id).status, 'accepted');
  } finally { globalThis.fetch = previous; }
  assert.equal((await POST(req('POST', { action: 'set_background', enabled: false }, admin.token, admin.csrfToken))).status, 200);
});
test('route auto-clears api.sms-gate.app/mobile/v1, rejects saving it, normalizes 01..., and supports Private metadata + test_connection + status refresh', async () => {
  await withRuntimePersistence(() => {
    const s = readPhase4CStore();
    s.smsRoutingSettings = {
      androidGatewayEnabled: true,
      httpProviderEnabled: true,
      primaryChannel: 'android_gateway',
      fallbackEnabled: true,
      events: {},
      httpProviderConfig: {
        providerName: 'Third-Party SMS Provider',
        endpointUrl: 'https://api.sms-gate.app/mobile/v1',
        httpMethod: 'POST_JSON',
        authMode: 'bearer',
        senderId: 'LVB00D',
        apiKeyParam: 'api_key',
        toParam: 'to',
        messageParam: 'message',
        senderParam: 'senderid',
      },
    };
    writePhase4CStore(s);
  });

  const cleanedRes = await GET(req('GET', undefined, admin.token));
  assert.equal(cleanedRes.status, 200);
  const cleaned = await cleanedRes.json();
  assert.equal(cleaned.clearedMisconfiguredHttpUrl, 'https://api.sms-gate.app/mobile/v1');
  assert.equal(cleaned.routing.httpProviderConfig.endpointUrl, '');
  assert.equal(cleaned.routing.httpProviderEnabled, false);

  const rejectRouting = await POST(req('POST', {
    action: 'save_routing',
    androidGatewayEnabled: true,
    httpProviderEnabled: true,
    primaryChannel: 'android_gateway',
    fallbackEnabled: true,
    httpProviderConfig: {
      providerName: 'Wrong',
      endpointUrl: 'https://api.sms-gate.app/mobile/v1',
      httpMethod: 'POST_JSON',
      authMode: 'bearer',
      senderId: '',
      apiKeyParam: 'api_key',
      toParam: 'to',
      messageParam: 'message',
      senderParam: 'senderid',
    },
  }, admin.token, admin.csrfToken));
  assert.equal(rejectRouting.status, 400);

  let queuedItemId = '';
  const server = http.createServer((reqMsg, resMsg) => {
    const reqUrl = reqMsg.url ?? '';
    if (reqMsg.method === 'GET' && reqUrl === '/3rdparty/v1/devices') {
      resMsg.writeHead(200, { 'content-type': 'application/json' });
      resMsg.end(JSON.stringify([{ id: 'phone-1', name: 'Office Android' }]));
      return;
    }
    if (reqMsg.method === 'POST' && reqUrl === '/3rdparty/v1/messages') {
      const chunks: Buffer[] = [];
      reqMsg.on('data', (chunk) => chunks.push(chunk));
      reqMsg.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        assert.deepEqual(body.phoneNumbers, ['+8801712345678']);
        assert.equal(body.deviceId, 'phone-1');
        assert.equal(body.simNumber, 2);
        resMsg.writeHead(202, { 'content-type': 'application/json' });
        resMsg.end(JSON.stringify({ id: body.id, state: 'Pending' }));
      });
      return;
    }
    if (reqMsg.method === 'GET' && reqUrl === `/3rdparty/v1/messages/${queuedItemId}`) {
      resMsg.writeHead(200, { 'content-type': 'application/json' });
      resMsg.end(JSON.stringify({ id: queuedItemId, state: 'Delivered' }));
      return;
    }
    resMsg.writeHead(404);
    resMsg.end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const localServerUrl = `http://127.0.0.1:${address.port}`;

  try {
    const saveMeta = await POST(req('POST', {
      action: 'save_credentials',
      username: 'priv-user',
      password: 'priv-password',
      serverMode: 'private',
      serverUrl: localServerUrl,
      deviceId: 'phone-1',
      defaultSimNumber: 2,
    }, admin.token, admin.csrfToken));
    assert.equal(saveMeta.status, 200, await saveMeta.clone().text());
    const metaJson = await saveMeta.json();
    assert.equal(metaJson.gatewayMeta.serverMode, 'private');
    assert.equal(metaJson.gatewayMeta.serverUrl, localServerUrl);
    assert.equal(metaJson.gatewayMeta.deviceId, 'phone-1');
    assert.equal(metaJson.gatewayMeta.defaultSimNumber, 2);
    assert.doesNotMatch(JSON.stringify(metaJson), /priv-password|priv-user/);

    const queued01 = await POST(req('POST', {
      action: 'queue',
      idempotencyKey: 'local-phone-norm-1234',
      phone: '01712345678',
      text: 'Normalized local BD phone',
      consentConfirmed: true,
      consentEvidence: 'operator test note',
    }, admin.token, admin.csrfToken));
    assert.equal(queued01.status, 200, await queued01.clone().text());
    const queuedItem = (await queued01.json()).message;
    queuedItemId = queuedItem.id;

    const connRes = await POST(req('POST', { action: 'test_connection' }, admin.token, admin.csrfToken));
    assert.equal(connRes.status, 200, await connRes.clone().text());
    const connJson = await connRes.json();
    assert.equal(connJson.devices.length, 1);
    assert.equal(connJson.devices[0].id, 'phone-1');

    const disp = await dispatch(new ApiRequest('http://localhost/api/admin/sms-gateway/dispatch', {
      method: 'POST',
      headers: { origin: 'http://localhost', host: 'localhost', cookie: `bg_admin_session=${admin.token}`, 'x-csrf-token': admin.csrfToken, 'content-type': 'application/json' },
      body: JSON.stringify({ id: queuedItem.id }),
    }));
    assert.equal(disp.status, 200, await disp.clone().text());

    const st = await status(new ApiRequest('http://localhost/api/admin/sms-gateway/status', {
      method: 'POST',
      headers: { origin: 'http://localhost', host: 'localhost', cookie: `bg_admin_session=${admin.token}`, 'x-csrf-token': admin.csrfToken, 'content-type': 'application/json' },
      body: JSON.stringify({ id: queuedItem.id }),
    }));
    assert.equal(st.status, 200, await st.clone().text());
    assert.equal((await st.json()).message.status, 'delivered');
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});

test('route cleans legacy Vault HTTP_SMS_GATEWAY_URL /mobile/v1, supports resume_kill_switch, and surfaces gateway 400 details', async () => {
  const { encryptSecretAtRest } = await import('../security/crypto-session');
  await withRuntimePersistence(() => {
    const s = readPhase4CStore();
    s.automationKillSwitchActive = true;
    s.encryptedCredentialsVault.HTTP_SMS_GATEWAY_URL = {
      encryptedSecret: encryptSecretAtRest('https://api.sms-gate.app/mobile/v1'),
      maskedPreview: 'https://a•••v1',
      updatedAt: new Date().toISOString(),
    };
    writePhase4CStore(s);
  });

  const getRes = await GET(req('GET', undefined, admin.token));
  assert.equal(getRes.status, 200);
  const getJson = await getRes.json();
  assert.equal(getJson.clearedMisconfiguredHttpUrl, 'https://api.sms-gate.app/mobile/v1');
  assert.equal(getJson.killSwitchActive, true);
  assert.equal(getJson.stopped, true);

  const resumed = await POST(req('POST', { action: 'resume_kill_switch' }, admin.token, admin.csrfToken));
  assert.equal(resumed.status, 200, await resumed.clone().text());
  const resumedJson = await resumed.json();
  assert.equal(resumedJson.killSwitchActive, false);
  assert.equal(resumedJson.stopped, false);

  const saveCreds = await POST(req('POST', {
    action: 'save_credentials',
    username: 'cloud-user',
    password: 'cloud-password',
    serverMode: 'cloud',
  }, admin.token, admin.csrfToken));
  assert.equal(saveCreds.status, 200);

  const prevFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json({ message: 'Device offline or invalid simNumber' }, { status: 400 });
    const failTest = await POST(req('POST', {
      action: 'test_sms',
      phone: '01712345678',
      channel: 'android_gateway',
    }, admin.token, admin.csrfToken));
    assert.equal(failTest.status, 400);
    const failJson = await failTest.json();
    assert.equal(failJson.testResult.ok, false);
    assert.match(failJson.testResult.errorEn, /Device offline or invalid simNumber/);
  } finally {
    globalThis.fetch = prevFetch;
  }
});
test.after(() => { process.chdir(originalCwd); fs.rmSync(fixture, { recursive: true, force: true }); });
