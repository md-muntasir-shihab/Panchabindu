import test from 'node:test';
import assert from 'node:assert/strict';
import { enqueueGatewaySms, getGatewaySmsState } from './android-sms-gateway';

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
  assert.deepEqual(await enqueueGatewaySms(credentials, message, conflict), { kind: 'unknown', reason: 'conflict' });
});

test('invalid destination, redirect, wrong ID or unknown response never reports delivery', async () => {
  let calls = 0;
  const mock: typeof fetch = async () => { calls++; return Response.json({ id: 'different', state: 'Delivered' }, { status: 202 }); };
  assert.deepEqual(await enqueueGatewaySms(credentials, { ...message, phone: 'http://example.test' }, mock), { kind: 'rejected', reason: 'invalid_input' });
  assert.equal(calls, 0);
  assert.deepEqual(await enqueueGatewaySms(credentials, message, mock), { kind: 'unknown', reason: 'invalid_response' });
  const redirect: typeof fetch = async () => new Response('', { status: 302 });
  assert.deepEqual(await enqueueGatewaySms(credentials, message, redirect), { kind: 'unknown', reason: 'gateway' });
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
