import test from 'node:test';
import assert from 'node:assert/strict';
import {
  enqueueGatewaySms,
  getGatewaySmsState,
  isAndroidSmsGateMobilePath,
  isAndroidSmsGateUrl,
  listGatewayDevices,
  normalizeBdPhoneToE164,
  resolveGatewayEndpoints,
} from './android-sms-gateway';

const credentials = { username: 'synthetic-user', password: 'synthetic-secret' };
const message = { id: 'synthetic-123', phone: '+8801712345678', text: 'Synthetic test only', simNumber: 1 };

test('gateway request uses fixed HTTPS endpoint and treats acceptance as pending', async () => {
  const mock: typeof fetch = async (url, init) => {
    assert.equal(url, 'https://api.sms-gate.app/3rdparty/v1/messages');
    assert.equal(init?.redirect, 'error');
    assert.deepEqual(JSON.parse(String(init?.body)), { id: message.id, phoneNumbers: [message.phone], textMessage: { text: message.text }, withDeliveryReport: true, simNumber: 1 });
    return Response.json({ id: message.id, state: 'Pending' }, { status: 202 });
  };
  assert.deepEqual(await enqueueGatewaySms(credentials, message, mock), { kind: 'accepted', id: message.id, state: 'Pending' });
});

test('timeouts and duplicate IDs are uncertain, never successful or automatically retried', async () => {
  let calls = 0;
  const timeout: typeof fetch = async () => { calls++; throw new Error('synthetic secret must not escape'); };
  assert.deepEqual(await enqueueGatewaySms(credentials, message, timeout), { kind: 'unknown', reason: 'network' });
  assert.equal(calls, 1);
  const conflict: typeof fetch = async () => new Response('', { status: 409 });
  assert.deepEqual(await enqueueGatewaySms(credentials, message, conflict), { kind: 'unknown', reason: 'conflict', httpStatus: 409 });
});

test('invalid destination, redirect, wrong ID or unknown response never reports delivery', async () => {
  let calls = 0;
  const mock: typeof fetch = async () => { calls++; return Response.json({ id: 'different', state: 'Delivered' }, { status: 202 }); };
  assert.deepEqual(await enqueueGatewaySms(credentials, { ...message, phone: 'http://example.test' }, mock), { kind: 'rejected', reason: 'invalid_input' });
  assert.equal(calls, 0);
  assert.deepEqual(await enqueueGatewaySms(credentials, message, mock), { kind: 'unknown', reason: 'invalid_response' });
  const redirect: typeof fetch = async () => new Response('', { status: 302 });
  assert.deepEqual(await enqueueGatewaySms(credentials, message, redirect), { kind: 'unknown', reason: 'gateway', httpStatus: 302 });
});

test('status lookup uses original ID and preserves carrier state without exposing payload', async () => {
  const mock: typeof fetch = async (url) => {
    assert.equal(url, `https://api.sms-gate.app/3rdparty/v1/messages/${message.id}`);
    return Response.json({ id: message.id, state: 'Delivered', textMessage: { text: 'private' }, recipients: [{ phoneNumber: message.phone }] });
  };
  assert.deepEqual(await getGatewaySmsState(credentials, message.id, mock), { kind: 'accepted', id: message.id, state: 'Delivered' });
  assert.deepEqual(await getGatewaySmsState(credentials, '../secret', mock), { kind: 'rejected', reason: 'invalid_input' });
});

test('oversized responses are rejected rather than accepted or fully buffered', async () => {
  const mock: typeof fetch = async () => new Response('X'.repeat(70_000), { status: 202 });
  assert.deepEqual(await enqueueGatewaySms(credentials, message, mock), { kind: 'unknown', reason: 'invalid_response' });
});

test('normalizeBdPhoneToE164 converts 01..., 8801..., Bengali digits, and spaces cleanly', () => {
  assert.equal(normalizeBdPhoneToE164('01712345678'), '+8801712345678');
  assert.equal(normalizeBdPhoneToE164('8801812345678'), '+8801812345678');
  assert.equal(normalizeBdPhoneToE164('+88019-1234 5678'), '+8801912345678');
  assert.equal(normalizeBdPhoneToE164('০১৭১২৩৪৫৬৭৮'), '+8801712345678');
  assert.equal(normalizeBdPhoneToE164('01212345678'), null);
  assert.equal(normalizeBdPhoneToE164('12345'), null);
  assert.equal(normalizeBdPhoneToE164('http://example.test'), null);
});

test('resolveGatewayEndpoints normalizes Cloud & Private HTTPS URLs and blocks /mobile/v1 or private IPs', () => {
  assert.equal(isAndroidSmsGateUrl('https://api.sms-gate.app/mobile/v1'), true);
  assert.equal(isAndroidSmsGateMobilePath('https://api.sms-gate.app/mobile/v1'), true);
  assert.equal(isAndroidSmsGateUrl('https://bulksmsbd.net/api/smsapi'), false);

  const cloud = resolveGatewayEndpoints({ serverMode: 'cloud' });
  assert.equal(cloud.ok, true);
  if (cloud.ok) {
    assert.equal(cloud.messagesUrl, 'https://api.sms-gate.app/3rdparty/v1/messages');
    assert.equal(cloud.devicesUrl, 'https://api.sms-gate.app/3rdparty/v1/devices');
  }

  const privRoot = resolveGatewayEndpoints({ serverMode: 'private', serverUrl: 'https://sms.example.com/' });
  assert.equal(privRoot.ok, true);
  if (privRoot.ok) {
    assert.equal(privRoot.messagesUrl, 'https://sms.example.com/3rdparty/v1/messages');
    assert.equal(privRoot.devicesUrl, 'https://sms.example.com/3rdparty/v1/devices');
  }

  const privApi = resolveGatewayEndpoints({ serverMode: 'private', serverUrl: 'https://sms.example.com/api/3rdparty/v1/messages' });
  assert.equal(privApi.ok, true);
  if (privApi.ok) {
    assert.equal(privApi.messagesUrl, 'https://sms.example.com/api/3rdparty/v1/messages');
    assert.equal(privApi.devicesUrl, 'https://sms.example.com/api/3rdparty/v1/devices');
  }

  const mobile = resolveGatewayEndpoints({ serverMode: 'private', serverUrl: 'https://api.sms-gate.app/mobile/v1' });
  assert.equal(mobile.ok, false);
  if (!mobile.ok) assert.equal(mobile.reason, 'mobile_endpoint_not_supported');

  assert.equal(resolveGatewayEndpoints({ serverMode: 'private', serverUrl: 'http://sms.example.com' }).ok, false);
  assert.equal(resolveGatewayEndpoints({ serverMode: 'private', serverUrl: 'https://192.168.1.50:8080' }).ok, false);
  assert.equal(resolveGatewayEndpoints({ serverMode: 'private', serverUrl: 'https://10.0.0.2' }).ok, false);
  assert.equal(resolveGatewayEndpoints({ serverMode: 'private', serverUrl: 'https://169.254.169.254/latest' }).ok, false);
  assert.equal(resolveGatewayEndpoints({ serverMode: 'private', serverUrl: 'https://u:p@sms.example.com' }).ok, false);
});

test('listGatewayDevices checks /3rdparty/v1/devices and enqueue forwards deviceId, defaultSimNumber, and normalized 01 phone', async () => {
  const privCreds = {
    ...credentials,
    serverMode: 'private' as const,
    serverUrl: 'https://sms.example.com/api',
    deviceId: 'dev-alpha-1',
    defaultSimNumber: 2,
  };

  const devMock: typeof fetch = async (url, init) => {
    assert.equal(url, 'https://sms.example.com/api/3rdparty/v1/devices');
    assert.equal(init?.method, 'GET');
    assert.match(String((init?.headers as Record<string, string>).Authorization), /^Basic /);
    return Response.json([{ id: 'dev-alpha-1', name: 'Warehouse Phone', lastSeen: '2026-12-26T00:00:00Z' }]);
  };
  const devRes = await listGatewayDevices(privCreds, devMock);
  assert.equal(devRes.kind, 'ok');
  if (devRes.kind === 'ok') {
    assert.equal(devRes.devices.length, 1);
    assert.equal(devRes.devices[0]!.id, 'dev-alpha-1');
    assert.equal(devRes.devices[0]!.name, 'Warehouse Phone');
  }

  const unauthMock: typeof fetch = async () => new Response('Unauthorized', { status: 401 });
  assert.deepEqual(await listGatewayDevices(privCreds, unauthMock), { kind: 'rejected', reason: 'unauthorized', httpStatus: 401, detail: 'Unauthorized' });

  const sendMock: typeof fetch = async (url, init) => {
    assert.equal(url, 'https://sms.example.com/api/3rdparty/v1/messages');
    assert.deepEqual(JSON.parse(String(init?.body)), {
      id: 'priv-1',
      phoneNumbers: ['+8801712345678'],
      textMessage: { text: 'Hello' },
      withDeliveryReport: true,
      simNumber: 2,
      deviceId: 'dev-alpha-1',
    });
    return Response.json({ id: 'priv-1', state: 'Pending' }, { status: 202 });
  };
  assert.deepEqual(
    await enqueueGatewaySms(privCreds, { id: 'priv-1', phone: '01712345678', text: 'Hello' }, sendMock),
    { kind: 'accepted', id: 'priv-1', state: 'Pending' }
  );
});

test('gateway accepts Processing state and extracts bounded error details for 400/404 responses', async () => {
  const processingMock: typeof fetch = async () => Response.json({ id: message.id, state: 'Processing' }, { status: 202 });
  assert.deepEqual(await enqueueGatewaySms(credentials, message, processingMock), {
    kind: 'accepted',
    id: message.id,
    state: 'Processing',
  });

  const notFoundDeviceMock: typeof fetch = async () =>
    Response.json({ message: 'Device dev-missing not found on account' }, { status: 404 });
  assert.deepEqual(await enqueueGatewaySms(credentials, message, notFoundDeviceMock), {
    kind: 'rejected',
    reason: 'invalid_request',
    httpStatus: 404,
    detail: 'Device dev-missing not found on account',
  });
});
