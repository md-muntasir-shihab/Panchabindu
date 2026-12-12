import assert from 'node:assert/strict';
import test from 'node:test';
import { messageAppLinks } from './message-app-links';

test('Android SMS app and WhatsApp links encode the draft for a verified BD number', () => {
  const links = messageAppLinks('01712345678', 'Hello & বাংলা?', false);
  assert.equal(links?.sms, 'sms:01712345678?body=Hello%20%26%20%E0%A6%AC%E0%A6%BE%E0%A6%82%E0%A6%B2%E0%A6%BE%3F');
  assert.equal(links?.whatsapp, 'https://wa.me/8801712345678?text=Hello%20%26%20%E0%A6%AC%E0%A6%BE%E0%A6%82%E0%A6%B2%E0%A6%BE%3F');
});

test('iOS uses a supported phone-only SMS URI; empty text and invalid numbers cannot open apps', () => {
  assert.equal(messageAppLinks('01712345678', 'Message', true)?.sms, 'sms:01712345678');
  assert.equal(messageAppLinks('12345', 'Message', false), null);
  assert.equal(messageAppLinks('01712345678', '   ', true), null);
});