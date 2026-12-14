import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { adminRequest, createStaffSession, loginAdmin, startDisposableServer } from './admin-test-helpers.mjs';

test('Super Admin can configure owner alerts and persist an in-app read; service worker serves push hooks', { timeout: 160_000 }, async t => {
  const server = await startDisposableServer({ label: 'owner-notifications-browser' });
  t.after(() => server.stop());
  const base = server.baseUrl, api = '/api/admin/notifications';
  const owner = await loginAdmin(base), staff = await createStaffSession(base, owner);
  assert.equal((await adminRequest(base, staff, 'GET', api)).status, 403);
  const initial = await adminRequest(base, owner, 'GET', api);
  assert.equal(initial.status, 200); assert.equal(initial.json.configured, false);
  assert.equal((await adminRequest(base, owner, 'POST', api, { action: 'save', ...initial.json.settings }, { csrf: false })).status, 403);
  const sw = await fetch(`${base}/sw.js`);
  assert.equal(sw.status, 200); assert.match(sw.headers.get('content-type'), /javascript/);
  assert.match(await sw.text(), /showNotification/);

  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'allow' });
  await context.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await context.addInitScript(({ base, csrf }) => {
    if (location.origin !== base) return;
    localStorage.setItem('bongoconsign-locale-v2', JSON.stringify({ state: { locale: 'bn', adminLocale: 'en' }, version: 0 }));
    sessionStorage.setItem('bg_admin_csrf_token', csrf);
  }, { base, csrf: owner.csrfToken });
  await context.addCookies(owner.cookie.split('; ').map(cookie => ({ name: cookie.slice(0, cookie.indexOf('=')), value: cookie.slice(cookie.indexOf('=') + 1), url: base })));
  const page = await context.newPage();
  await page.goto(`${base}/admin`);
  await page.getByRole('button', { name: /Control Center.*Store Design|Store Design.*Control Center/i }).first().click({ timeout: 90_000 });
  await page.getByRole('tab', { name: /Branding, Courier & Email/ }).click();
  const panel = page.getByRole('region', { name: 'Owner alerts', exact: true });
  await panel.getByRole('region', { name: 'Delivery health' }).waitFor();
  assert.equal(await panel.getByRole('button', { name: 'Process pending alerts now' }).isDisabled(), true);
  await panel.getByLabel('Owner email').fill('owner@example.net');
  await panel.getByLabel('Report time (Asia/Dhaka)').fill('09:30');
  await panel.getByRole('button', { name: 'Save alert settings' }).click();
  await panel.getByText('Settings saved.', { exact: true }).waitFor();
  assert.equal((await adminRequest(base, owner, 'GET', api)).json.settings.reportTime, '09:30');
  await panel.getByRole('button', { name: 'Process pending alerts now' }).click();
  await panel.getByText('Delivery attempt completed or safely queued.', { exact: false }).waitFor();
  assert.ok((await adminRequest(base, owner, 'GET', api)).json.lastRunAt);

  const em = await adminRequest(base, owner, 'POST', '/api/admin/emergency', { active: true, reason: 'Owner alert browser smoke test' });
  assert.equal(em.status, 200, em.text);
  const data = await adminRequest(base, owner, 'GET', `${api}?view=inbox`);
  const item = data.json.inbox.find(entry => entry.event === 'security_alert');
  assert.ok(item); assert.equal(item.read, false);
  assert.equal((await adminRequest(base, owner, 'POST', '/api/admin/emergency', { active: false, reason: 'Owner alert browser smoke test complete' })).status, 200);
  await page.getByRole('button', { name: /^Notification Center(?: \d+\+?)?$/ }).click();
  const list = page.getByRole('heading', { name: 'Admin security alert', exact: true });
  await list.waitFor();
  await Promise.all([
    page.waitForResponse(r => r.url().endsWith(api) && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Mark All Read', exact: true }).click(),
  ]);
  assert.equal((await adminRequest(base, owner, 'GET', `${api}?view=inbox`)).json.inbox.find(entry => entry.id === item.id)?.read, true);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
});