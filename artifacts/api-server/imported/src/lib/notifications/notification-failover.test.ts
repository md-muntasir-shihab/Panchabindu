// Comprehensive verification for Email (Resend <-> Brevo) and SMS (Phone Gateway <-> Third-Party HTTP Provider)
// Primary -> Fallback routing, zero-duplicate guarantees, direct provider testing, endpoint validation,
// encrypted vault storage, and durable delivery/audit logging.

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { ActorSecurityContext } from '../../types/permissions';

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'panchabindu-notif-failover-'));
process.chdir(fixture);
process.env.NODE_ENV = 'test';
process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH = '1';
process.env.CREDENTIALS_ENCRYPTION_KEY = 'isolated-failover-fixture-key-2026-abcdef';

// Local mock HTTP servers for Resend and Brevo
const resendHits: Array<{ auth: string | undefined; body: Record<string, unknown> }> = [];
const brevoHits: Array<{ apiKey: string | undefined; body: Record<string, unknown> }> = [];

let resendResponse: { status: number; body: unknown } = { status: 200, body: { id: 're_msg_100' } };
let brevoResponse: { status: number; body: unknown } = { status: 201, body: { messageId: '<brevo_msg_200@brevo.com>' } };

const resendServer = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (chunk: Buffer) => chunks.push(chunk));
  req.on('end', () => {
    resendHits.push({
      auth: req.headers.authorization,
      body: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown>,
    });
    res.writeHead(resendResponse.status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(resendResponse.body));
  });
});

const brevoServer = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (chunk: Buffer) => chunks.push(chunk));
  req.on('end', () => {
    brevoHits.push({
      apiKey: typeof req.headers['api-key'] === 'string' ? req.headers['api-key'] : undefined,
      body: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown>,
    });
    res.writeHead(brevoResponse.status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(brevoResponse.body));
  });
});

await Promise.all([
  new Promise<void>((resolve) => resendServer.listen(0, '127.0.0.1', resolve)),
  new Promise<void>((resolve) => brevoServer.listen(0, '127.0.0.1', resolve)),
]);

process.env.RESEND_API_BASE_URL = `http://127.0.0.1:${(resendServer.address() as AddressInfo).port}`;
process.env.BREVO_API_BASE_URL = `http://127.0.0.1:${(brevoServer.address() as AddressInfo).port}`;

after(async () => {
  await Promise.all([
    new Promise<void>((resolve) => resendServer.close(() => resolve())),
    new Promise<void>((resolve) => brevoServer.close(() => resolve())),
  ]);
  process.chdir(os.tmpdir());
  fs.rmSync(fixture, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const { parseBrevoSender, sendBrevoEmail } = await import('./brevo-client');
const { sendRoutedEmail } = await import('./email-router');
const {
  DEFAULT_HTTP_SMS_PROVIDER_CONFIG,
  sendHttpProviderSms,
  validateHttpSmsEndpointUrl,
} = await import('./http-sms-provider');
const {
  defaultSmsEventToggles,
  getRecentSmsDeliveryLogs,
  maskPhoneForLog,
  recordSmsDeliveryLog,
  sendRoutedSms,
} = await import('./sms-router');
const {
  getNotificationEmailSettings,
  getRecentNotificationEmailLogs,
  sendTestAdminEmail,
  updateNotificationEmailSettings,
} = await import('./admin-email');
const {
  getMaskedCredentialsList,
  readIntegrationSecret,
  saveOrRevokeEncryptedCredential,
} = await import('../admin/phase4c-service');
const { readAdminStore } = await import('../admin/admin-store');

const superAdmin = {
  userId: 'usr-super-admin',
  username: 'admin',
  roleSlug: 'super_admin',
  vendorId: null,
  mustChangePassword: false,
  totpEnrolled: true,
  require2fa: true,
  maxDiscountBp: 0,
  maskCustomerPiiForVendor: false,
} as unknown as ActorSecurityContext;

// ─── 1. Brevo Client ──────────────────────────────────────────────────────────

test('parseBrevoSender extracts display name and rejects malformed addresses', () => {
  assert.deepEqual(parseBrevoSender('Panchabindu <orders@example.com>'), {
    email: 'orders@example.com',
    name: 'Panchabindu',
  });
  assert.deepEqual(parseBrevoSender('orders@example.com'), {
    email: 'orders@example.com',
  });
  assert.equal(parseBrevoSender('not-an-email'), null);
});

test('sendBrevoEmail sends expected payload, extracts messageId, and maps HTTP errors', async () => {
  const before = brevoHits.length;
  brevoResponse = { status: 201, body: { messageId: '<brevo-ok-1@brevo.com>' } };
  const okRes = await sendBrevoEmail({
    apiKey: 'xkeysib-test-secret-001',
    from: 'Panchabindu <orders@example.com>',
    to: 'owner@example.com',
    subject: 'Brevo direct test',
    text: 'Hello from Brevo',
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.messageId, '<brevo-ok-1@brevo.com>');
  assert.equal(brevoHits.length, before + 1);
  assert.equal(brevoHits.at(-1)!.apiKey, 'xkeysib-test-secret-001');
  assert.deepEqual(brevoHits.at(-1)!.body.sender, { email: 'orders@example.com', name: 'Panchabindu' });

  brevoResponse = { status: 401, body: { message: 'Key not found' } };
  const unauth = await sendBrevoEmail({
    apiKey: 'xkeysib-bad',
    from: 'orders@example.com',
    to: 'owner@example.com',
    subject: 'Brevo 401',
    text: 'Body',
  });
  assert.equal(unauth.ok, false);
  assert.equal(unauth.httpStatus, 401);
  assert.match(unauth.errorEn ?? '', /Brevo rejected the API key/i);

  brevoResponse = { status: 201, body: {} };
  const noId = await sendBrevoEmail({
    apiKey: 'xkeysib-ok',
    from: 'orders@example.com',
    to: 'owner@example.com',
    subject: 'No id',
    text: 'Body',
  });
  assert.equal(noId.ok, false);
  assert.match(noId.errorEn ?? '', /messageId/i);

  brevoResponse = { status: 201, body: { messageId: '<brevo_msg_200@brevo.com>' } };
});

// ─── 2. Email Router (Primary -> Fallback & Zero Duplicates) ──────────────────

test('sendRoutedEmail: Primary success NEVER calls Fallback (zero duplicate emails)', async () => {
  resendResponse = { status: 200, body: { id: 're_primary_ok' } };
  brevoResponse = { status: 201, body: { messageId: '<brevo_unused>' } };
  const rBefore = resendHits.length;
  const bBefore = brevoHits.length;

  const res = await sendRoutedEmail({
    from: 'orders@example.com',
    to: 'owner@example.com',
    subject: 'Primary only',
    text: 'Order confirmed',
    routing: {
      resendEnabled: true,
      brevoEnabled: true,
      primaryProvider: 'resend',
      fallbackEnabled: true,
    },
    keys: { resend: 're_key_1', brevo: 'xkeysib_key_2' },
  });

  assert.equal(res.ok, true);
  assert.equal(res.usedProvider, 'resend');
  assert.equal(res.fallbackUsed, false);
  assert.equal(res.primaryFailedReason, null);
  assert.equal(res.attempts.length, 1);
  assert.equal(resendHits.length, rBefore + 1);
  assert.equal(brevoHits.length, bBefore, 'Brevo MUST NOT be called when Resend succeeds');
});

test('sendRoutedEmail: Resend Primary failure automatically falls back to Brevo', async () => {
  resendResponse = { status: 500, body: { message: 'Resend outage' } };
  brevoResponse = { status: 201, body: { messageId: '<brevo_fallback_ok>' } };
  const rBefore = resendHits.length;
  const bBefore = brevoHits.length;

  const res = await sendRoutedEmail({
    from: 'orders@example.com',
    to: 'owner@example.com',
    subject: 'Fallback to Brevo',
    text: 'Order shipped',
    routing: {
      resendEnabled: true,
      brevoEnabled: true,
      primaryProvider: 'resend',
      fallbackEnabled: true,
    },
    keys: { resend: 're_key_1', brevo: 'xkeysib_key_2' },
  });

  assert.equal(res.ok, true);
  assert.equal(res.primaryProvider, 'resend');
  assert.equal(res.usedProvider, 'brevo');
  assert.equal(res.fallbackUsed, true);
  assert.equal(res.messageId, '<brevo_fallback_ok>');
  assert.match(res.primaryFailedReason ?? '', /500|Resend/i);
  assert.equal(res.attempts.length, 2);
  assert.equal(res.attempts[0]!.role, 'primary');
  assert.equal(res.attempts[0]!.ok, false);
  assert.equal(res.attempts[1]!.role, 'fallback');
  assert.equal(res.attempts[1]!.ok, true);
  assert.equal(resendHits.length, rBefore + 1);
  assert.equal(brevoHits.length, bBefore + 1);
});

test('sendRoutedEmail: Brevo Primary failure falls back to Resend; fallbackEnabled=false and forceProvider never fallback', async () => {
  brevoResponse = { status: 503, body: { message: 'Brevo temporary error' } };
  resendResponse = { status: 200, body: { id: 're_fallback_ok' } };

  const reversed = await sendRoutedEmail({
    from: 'orders@example.com',
    to: 'owner@example.com',
    subject: 'Brevo primary -> Resend fallback',
    text: 'Delivered',
    routing: {
      resendEnabled: true,
      brevoEnabled: true,
      primaryProvider: 'brevo',
      fallbackEnabled: true,
    },
    keys: { resend: 're_key_1', brevo: 'xkeysib_key_2' },
  });
  assert.equal(reversed.ok, true);
  assert.equal(reversed.primaryProvider, 'brevo');
  assert.equal(reversed.usedProvider, 'resend');
  assert.equal(reversed.fallbackUsed, true);

  // fallbackEnabled = false must NOT call Resend
  const rBeforeDisabled = resendHits.length;
  const noFallback = await sendRoutedEmail({
    from: 'orders@example.com',
    to: 'owner@example.com',
    subject: 'No fallback',
    text: 'Body',
    routing: {
      resendEnabled: true,
      brevoEnabled: true,
      primaryProvider: 'brevo',
      fallbackEnabled: false,
    },
    keys: { resend: 're_key_1', brevo: 'xkeysib_key_2' },
  });
  assert.equal(noFallback.ok, false);
  assert.equal(noFallback.fallbackUsed, false);
  assert.equal(resendHits.length, rBeforeDisabled);

  // forceProvider = 'brevo' must NOT call Resend even if fallbackEnabled is true
  const rBeforeDirect = resendHits.length;
  const direct = await sendRoutedEmail({
    from: 'orders@example.com',
    to: 'owner@example.com',
    subject: 'Direct Brevo test',
    text: 'Body',
    routing: {
      resendEnabled: true,
      brevoEnabled: true,
      primaryProvider: 'resend',
      fallbackEnabled: true,
    },
    keys: { resend: 're_key_1', brevo: 'xkeysib_key_2' },
    forceProvider: 'brevo',
  });
  assert.equal(direct.ok, false);
  assert.equal(direct.fallbackUsed, false);
  assert.equal(direct.attempts.length, 1);
  assert.equal(direct.attempts[0]!.role, 'direct_test');
  assert.equal(resendHits.length, rBeforeDirect);

  brevoResponse = { status: 201, body: { messageId: '<brevo_msg_200@brevo.com>' } };
});

// ─── 3. Third-Party HTTP SMS Provider ─────────────────────────────────────────

test('validateHttpSmsEndpointUrl enforces HTTPS and blocks private/metadata hosts and inline credentials', () => {
  assert.equal(validateHttpSmsEndpointUrl('https://bulksmsbd.net/api/smsapi').ok, true);
  assert.equal(validateHttpSmsEndpointUrl('http://bulksmsbd.net/api/smsapi').ok, false);
  assert.equal(validateHttpSmsEndpointUrl('https://user:pass@bulksmsbd.net/api/smsapi').ok, false);
  assert.equal(validateHttpSmsEndpointUrl('https://169.254.169.254/latest/meta-data').ok, false);
  assert.equal(validateHttpSmsEndpointUrl('https://10.0.0.5/sms').ok, false);
  assert.equal(validateHttpSmsEndpointUrl('https://192.168.1.50/sms').ok, false);
  assert.equal(validateHttpSmsEndpointUrl('https://api.sms-gate.app/mobile/v1').ok, false);
  assert.equal(validateHttpSmsEndpointUrl('https://api.sms-gate.app/3rdparty/v1/messages').ok, false);
});

test('sendHttpProviderSms supports POST_JSON, POST_FORM, GET_QUERY and catches provider body errors', async () => {
  const seen: Array<{ url: string; method: string; headers: Record<string, string>; body?: string }> = [];
  const makeTransport = (status: number, bodyText: string): typeof fetch =>
    (async (url, init) => {
      seen.push({
        url: String(url),
        method: String(init?.method ?? 'GET'),
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: typeof init?.body === 'string' ? init.body : undefined,
      });
      return new Response(bodyText, { status, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;

  // POST_JSON with Bearer
  const r1 = await sendHttpProviderSms(
    {
      config: {
        ...DEFAULT_HTTP_SMS_PROVIDER_CONFIG,
        providerName: 'BulkSMSBD',
        endpointUrl: 'https://sms.example.com/v1/send',
        httpMethod: 'POST_JSON',
        authMode: 'bearer',
        senderId: 'PANCHA',
      },
      apiKey: 'secret-sms-key',
      phone: '+8801712345678',
      text: 'Your order is confirmed.',
    },
    makeTransport(200, JSON.stringify({ success: true, message_id: 'http-msg-1' }))
  );
  assert.equal(r1.ok, true);
  assert.equal(r1.messageId, 'http-msg-1');
  assert.equal(seen.at(-1)!.headers.Authorization, 'Bearer secret-sms-key');
  assert.equal(seen.at(-1)!.method, 'POST');

  // POST_FORM with x-api-key
  const r2 = await sendHttpProviderSms(
    {
      config: {
        ...DEFAULT_HTTP_SMS_PROVIDER_CONFIG,
        endpointUrl: 'https://sms.example.com/form',
        httpMethod: 'POST_FORM',
        authMode: 'header_x_api_key',
        toParam: 'number',
        messageParam: 'msg',
      },
      apiKey: 'header-key-99',
      phone: '+8801712345678',
      text: 'Packed',
    },
    makeTransport(200, JSON.stringify({ id: 'form-msg-2' }))
  );
  assert.equal(r2.ok, true);
  assert.equal(r2.messageId, 'form-msg-2');
  assert.equal(seen.at(-1)!.headers['x-api-key'], 'header-key-99');
  assert.match(seen.at(-1)!.body ?? '', /number=%2B8801712345678/);

  // GET_QUERY with query_param auth
  const r3 = await sendHttpProviderSms(
    {
      config: {
        ...DEFAULT_HTTP_SMS_PROVIDER_CONFIG,
        endpointUrl: 'https://sms.example.com/get',
        httpMethod: 'GET_QUERY',
        authMode: 'query_param',
        apiKeyParam: 'token',
      },
      apiKey: 'q-key-77',
      phone: '+8801712345678',
      text: 'Delivered',
    },
    makeTransport(200, 'OK: 999')
  );
  assert.equal(r3.ok, true);
  assert.equal(seen.at(-1)!.method, 'GET');
  assert.match(seen.at(-1)!.url, /token=q-key-77/);

  // HTTP 200 with BulkSMSBD error response_code -> rejected
  const r4 = await sendHttpProviderSms(
    {
      config: {
        ...DEFAULT_HTTP_SMS_PROVIDER_CONFIG,
        endpointUrl: 'https://sms.example.com/v1/send',
      },
      apiKey: 'bad-key',
      phone: '+8801712345678',
      text: 'Fail test',
    },
    makeTransport(200, JSON.stringify({ response_code: 1007, error_message: 'Insufficient balance' }))
  );
  assert.equal(r4.ok, false);
  assert.match(r4.errorEn ?? '', /Insufficient balance/);
});

// ─── 4. SMS Router (Primary -> Fallback & Zero Duplicates) ────────────────────

test('sendRoutedSms: Primary success never touches Fallback; Primary failure triggers Fallback; 409 never falls back', async () => {
  const baseRouting = {
    androidGatewayEnabled: true,
    httpProviderEnabled: true,
    primaryChannel: 'android_gateway' as const,
    fallbackEnabled: true,
    events: defaultSmsEventToggles(),
    httpProviderConfig: {
      ...DEFAULT_HTTP_SMS_PROVIDER_CONFIG,
      providerName: 'BulkSMSBD',
      endpointUrl: 'https://sms.example.com/send',
    },
  };
  const androidCreds = { username: 'gw-user', password: 'gw-password' };
  const msg = { id: 'sms-id-1', phone: '+8801712345678', text: 'Order confirmed' };

  // Case A: Phone Gateway succeeds -> HTTP provider NEVER called
  const callsA: string[] = [];
  const transportA: typeof fetch = (async (url) => {
    const u = String(url);
    callsA.push(u);
    if (u.includes('sms-gate.app')) {
      return new Response(JSON.stringify({ id: msg.id, state: 'Pending' }), { status: 202 });
    }
    return new Response(JSON.stringify({ message_id: 'should-never-run' }), { status: 200 });
  }) as typeof fetch;

  const resA = await sendRoutedSms({
    message: msg,
    routing: baseRouting,
    androidCredentials: androidCreds,
    httpApiKey: 'http-secret',
    transport: transportA,
  });
  assert.equal(resA.ok, true);
  assert.equal(resA.channelUsed, 'android_gateway');
  assert.equal(resA.fallbackUsed, false);
  assert.equal(callsA.length, 1);
  assert.ok(callsA[0]!.includes('sms-gate.app'));

  // Case B: Phone Gateway returns 503 -> automatic fallback to HTTP Provider succeeds
  const callsB: string[] = [];
  const transportB: typeof fetch = (async (url) => {
    const u = String(url);
    callsB.push(u);
    if (u.includes('sms-gate.app')) {
      return new Response('Service Unavailable', { status: 503 });
    }
    return new Response(JSON.stringify({ success: true, message_id: 'http-fb-42' }), { status: 200 });
  }) as typeof fetch;

  const resB = await sendRoutedSms({
    message: msg,
    routing: baseRouting,
    androidCredentials: androidCreds,
    httpApiKey: 'http-secret',
    transport: transportB,
  });
  assert.equal(resB.ok, true);
  assert.equal(resB.primaryChannel, 'android_gateway');
  assert.equal(resB.channelUsed, 'http_provider');
  assert.equal(resB.fallbackUsed, true);
  assert.equal(resB.providerMessageId, 'http-fb-42');
  assert.match(resB.primaryFailedReason ?? '', /5xx|server error/i);
  assert.equal(resB.attempts.length, 2);
  assert.equal(callsB.length, 2);

  // Case C: HTTP Provider is Primary and fails (500) -> automatic fallback to Phone Gateway succeeds
  const callsC: string[] = [];
  const transportC: typeof fetch = (async (url) => {
    const u = String(url);
    callsC.push(u);
    if (u.includes('sms.example.com')) {
      return new Response(JSON.stringify({ error: 'Upstream down' }), { status: 500 });
    }
    return new Response(JSON.stringify({ id: msg.id, state: 'Pending' }), { status: 202 });
  }) as typeof fetch;

  const resC = await sendRoutedSms({
    message: msg,
    routing: { ...baseRouting, primaryChannel: 'http_provider' },
    androidCredentials: androidCreds,
    httpApiKey: 'http-secret',
    transport: transportC,
  });
  assert.equal(resC.ok, true);
  assert.equal(resC.primaryChannel, 'http_provider');
  assert.equal(resC.channelUsed, 'android_gateway');
  assert.equal(resC.fallbackUsed, true);
  assert.equal(resC.providerMessageId, msg.id);
  assert.equal(callsC.length, 2);

  // Case D: Phone Gateway 409 duplicate-ID conflict MUST NOT trigger fallback (zero duplicate SMS)
  const callsD: string[] = [];
  const transportD: typeof fetch = (async (url) => {
    const u = String(url);
    callsD.push(u);
    return new Response('Conflict', { status: 409 });
  }) as typeof fetch;

  const resD = await sendRoutedSms({
    message: msg,
    routing: baseRouting,
    androidCredentials: androidCreds,
    httpApiKey: 'http-secret',
    transport: transportD,
  });
  assert.equal(resD.ok, false);
  assert.equal(resD.fallbackUsed, false);
  assert.equal(callsD.length, 1, '409 duplicate conflict must NOT fall back to HTTP provider');

  // Case E: forceChannel isolates direct test with no fallback
  const callsE: string[] = [];
  const resE = await sendRoutedSms({
    message: msg,
    routing: baseRouting,
    androidCredentials: androidCreds,
    httpApiKey: 'http-secret',
    forceChannel: 'http_provider',
    transport: (async (url) => {
      callsE.push(String(url));
      return new Response('Unauthorized', { status: 401 });
    }) as typeof fetch,
  });
  assert.equal(resE.ok, false);
  assert.equal(resE.fallbackUsed, false);
  assert.equal(resE.attempts[0]!.role, 'direct_test');
  assert.equal(callsE.length, 1);
});

// ─── 5. Vault Encryption + Durable Delivery & Audit Logs ──────────────────────

test('encrypted Brevo & HTTP SMS secrets stay hidden and fallback writes immutable audit logs', async () => {
  const savedResend = saveOrRevokeEncryptedCredential(superAdmin, {
    keyName: 'RESEND_API_KEY',
    rawSecretValue: 're_vault_live_111',
  });
  const savedBrevo = saveOrRevokeEncryptedCredential(superAdmin, {
    keyName: 'BREVO_API_KEY',
    rawSecretValue: 'xkeysib_vault_live_222',
  });
  const savedHttpSms = saveOrRevokeEncryptedCredential(superAdmin, {
    keyName: 'HTTP_SMS_API_KEY',
    rawSecretValue: 'http_sms_vault_live_333',
  });
  assert.equal(savedResend.success, true);
  assert.equal(savedBrevo.success, true);
  assert.equal(savedHttpSms.success, true);

  assert.equal(readIntegrationSecret('BREVO_API_KEY'), 'xkeysib_vault_live_222');
  assert.equal(readIntegrationSecret('HTTP_SMS_API_KEY'), 'http_sms_vault_live_333');
  const maskedJson = JSON.stringify(getMaskedCredentialsList());
  assert.ok(!maskedJson.includes('xkeysib_vault_live_222'));
  assert.ok(!maskedJson.includes('http_sms_vault_live_333'));

  const updated = updateNotificationEmailSettings(superAdmin, {
    enabled: true,
    adminEmail: 'owner@example.com',
    fromEmail: 'Panchabindu <orders@example.com>',
    resendEnabled: true,
    brevoEnabled: true,
    primaryProvider: 'resend',
    fallbackEnabled: true,
    events: { ABANDONED_CART: true },
  });
  assert.equal(updated.success, true);
  assert.equal(getNotificationEmailSettings().brevoKeyConfigured, true);
  assert.equal(getNotificationEmailSettings().events.ABANDONED_CART, true);

  // Trigger live Primary (Resend 500) -> Fallback (Brevo 201) via sendTestAdminEmail
  resendResponse = { status: 500, body: { message: 'Resend down' } };
  brevoResponse = { status: 201, body: { messageId: '<brevo_audit_ok>' } };

  const testMail = await sendTestAdminEmail(superAdmin);
  assert.equal(testMail.success, true);
  assert.equal(testMail.providerUsed, 'brevo');
  assert.equal(testMail.fallbackUsed, true);
  assert.match(testMail.primaryFailedReason ?? '', /500|Resend/i);

  const latestEmailLog = getRecentNotificationEmailLogs(1)[0]!;
  assert.equal(latestEmailLog.status, 'sent');
  assert.equal(latestEmailLog.providerUsed, 'brevo');
  assert.equal(latestEmailLog.fallbackUsed, true);
  assert.equal(latestEmailLog.attempts?.length, 2);

  // Record SMS fallback log and verify phone masking + audit entry
  const masked = maskPhoneForLog('+8801712345678');
  assert.equal(masked, '+88017••••78');
  assert.ok(!masked.includes('123456'));

  recordSmsDeliveryLog(
    {
      orderNo: 'ORD-SMS-FB-1',
      eventKey: 'ORDER_CONFIRMED',
      recipientMasked: masked,
      primaryChannel: 'android_gateway',
      channelUsed: 'http_provider',
      fallbackUsed: true,
      primaryFailedReason: 'Phone SMS Gateway server error (5xx).',
      status: 'sent',
      providerMessageId: 'http-audit-99',
      errorEn: null,
      attempts: [],
    },
    superAdmin
  );

  const smsLog = getRecentSmsDeliveryLogs(1)[0]!;
  assert.equal(smsLog.channelUsed, 'http_provider');
  assert.equal(smsLog.fallbackUsed, true);
  assert.equal(smsLog.recipientMasked, '+88017••••78');

  const auditActions = readAdminStore().auditLogs.map((a) => a.actionCode);
  assert.ok(auditActions.includes('EMAIL_FALLBACK_TRIGGERED'), 'EMAIL_FALLBACK_TRIGGERED audit log recorded');
  assert.ok(auditActions.includes('SMS_FALLBACK_TRIGGERED'), 'SMS_FALLBACK_TRIGGERED audit log recorded');
});
