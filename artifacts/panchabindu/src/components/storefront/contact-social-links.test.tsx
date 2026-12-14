import React from 'react';
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { ContactSocialLinks } from './contact-social-links';

const link = (id: string, href: string, enabled = true) => ({ id, href, enabled, labelBn: id, labelEn: id });
test('requested platforms show without links, as non-clickable placeholders', () => {
  const html = renderToStaticMarkup(<ContactSocialLinks locale="en" links={[]} />);
  for (const name of ['Facebook', 'Instagram', 'X', 'LinkedIn', 'WhatsApp Channel', 'Telegram', 'Threads']) assert.ok(html.includes(name));
  assert.equal((html.match(/aria-disabled="true"/g) || []).length, 7);
  assert.doesNotMatch(html, /<a /);
});
test('configured links work, disabled platforms stay hidden and direct WhatsApp is removed', () => {
  const html = renderToStaticMarkup(<ContactSocialLinks locale="en" links={[
    link('Facebook', 'https://facebook.com/example'), link('Instagram', '', false),
    link('WhatsApp Channel', 'https://whatsapp.com/channel/example'), link('WhatsApp', 'https://wa.me/8801711002233'),
    link('unsafe', 'javascript:alert(1)'),
  ]} />);
  assert.match(html, /https:\/\/facebook\.com\/example/);
  assert.match(html, /https:\/\/whatsapp\.com\/channel\/example/);
  assert.doesNotMatch(html, /instagram|wa\.me|javascript:/i);
  assert.match(html, /noopener noreferrer/);
});
