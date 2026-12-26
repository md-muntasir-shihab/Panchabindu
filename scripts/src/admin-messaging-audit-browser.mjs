// Read-only desktop/mobile Messaging, Vendor, Users & Roles smoke on a disposable strict-auth server.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { loginAdmin, startDisposableServer } from './admin-test-helpers.mjs';

const server = await startDisposableServer({ label: 'messaging-browser' });
let browser;
try {
  const session = await loginAdmin(server.baseUrl);
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox'],
  });
  for (const width of [1280, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 850 }, hasTouch: width < 500 });
    const [name, value] = session.cookie.split(';')[0].split('=');
    await context.addCookies([{ name, value, url: server.baseUrl }]);
    await context.addInitScript((csrf) => sessionStorage.setItem('bg_admin_csrf_token', csrf), session.csrfToken);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`${server.baseUrl}/admin`, { waitUntil: 'domcontentloaded' });
    const main = page.locator('main');
    async function navigate(groupId, title) {
      if (width < 1024) await page.locator('header button[aria-expanded]').first().click();
      const toggle = page.locator(`button[aria-controls="admin-nav-${groupId}"]`).first();
      await toggle.waitFor({ state: 'visible', timeout: 30000 });
      if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
      await page.locator(`#admin-nav-${groupId} button[title="${title}"]`).first().click();
    }
    await navigate('operations', 'Messaging');
    await main.getByRole('tab', { name: /Messages & Logs|মেসেজ ও লগস/ }).click();
    const phone = main.locator('#history-compose-phone');
    const text = main.locator('#history-composer');
    await phone.fill('01712345678');
    await text.fill('Synthetic draft only');
    assert.equal(await main.getByRole('link', { name: 'SMS app' }).getAttribute('href'), 'sms:01712345678?body=Synthetic%20draft%20only');
    assert.match(await main.getByRole('link', { name: 'WhatsApp' }).getAttribute('href'), /wa\.me\/8801712345678\?text=Synthetic%20draft%20only/);
    await main.locator('#history-consent-evidence').fill('Synthetic consent source');
    const sim = main.getByRole('button', { name: /Send via SIM|SIM দিয়ে পাঠান/ });
    assert.equal(await sim.isDisabled(), true, 'no gateway credentials: never permit real send');
    // Dispatch Audit is the audit counterpart inside Messages & Logs: dispatch rows, SIM lifecycle, automation runs.
    await main.getByRole('tab', { name: /Dispatch Audit|ডিসপ্যাচ অডিট/ }).click();
    await main.getByRole('heading', { name: /Message dispatch log|মেসেজ ডিসপ্যাচ লগ/ }).waitFor();
    await main.getByRole('tab', { name: /Threads|নম্বর থ্রেড/ }).click();
    await main.getByRole('tab', { name: /Customer Inbox|কাস্টমার ইনবক্স/ }).click();
    await main.getByRole('tab', { name: /Vendor Inbox|ভেন্ডর ইনবক্স/ }).click();
    await navigate('settings', 'Users & Roles');
    await main.getByRole('heading', { name: /Users & RBAC Security Matrix|ইউজার ও RBAC/ }).waitFor();
    assert.ok((await main.innerText()).length > 100);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(overflow <= 1, `${width}px horizontal overflow: ${overflow}`);
    assert.deepEqual(errors, [], `${width}px console page errors`);
    console.log(`PASS Messaging + Users & Roles UI at ${width}px`);
    await context.close();
  }

  // Browser-only gateway responses: never configure a SIM or reach a provider.
  // Exercise the confirmation and ambiguous-dispatch lock on a disposable server.
  const context = await browser.newContext({ viewport: { width: 390, height: 850 }, hasTouch: true });
  const [name, value] = session.cookie.split(';')[0].split('=');
  await context.addCookies([{ name, value, url: server.baseUrl }]);
  await context.addInitScript((csrf) => sessionStorage.setItem('bg_admin_csrf_token', csrf), session.csrfToken);
  const page = await context.newPage();
  let queueCount = 0;
  let dispatchCount = 0;
  await page.route('**/api/admin/sms-gateway', async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ json: { success: true, configured: true, stopped: false, messages: [] } });
    } else {
      const payload = route.request().postDataJSON();
      assert.equal(payload.action, 'queue');
      assert.equal(payload.phone, '+8801712345678');
      assert.equal(payload.consentEvidence, 'Synthetic consent source');
      queueCount += 1;
      await route.fulfill({ json: { success: true, message: { id: 'synthetic-outbox-id' } } });
    }
  });
  await page.route('**/api/admin/sms-gateway/dispatch', async (route) => {
    dispatchCount += 1;
    await route.fulfill({ status: 503, json: { success: false, code: 'SYNTHETIC_UNKNOWN' } });
  });
  await page.goto(`${server.baseUrl}/admin`, { waitUntil: 'domcontentloaded' });
  await page.locator('header button[aria-expanded]').first().click();
  const operations = page.locator('button[aria-controls="admin-nav-operations"]').first();
  await operations.waitFor({ state: 'visible' });
  if ((await operations.getAttribute('aria-expanded')) !== 'true') await operations.click();
  await page.locator('#admin-nav-operations button[title="Messaging"]').first().click();
  const main = page.locator('main');
  await main.getByRole('tab', { name: /Messages & Logs|মেসেজ ও লগস/ }).click();
  await main.locator('#history-compose-phone').fill('01712345678');
  await main.locator('#history-composer').fill('Synthetic draft only');
  await main.locator('#history-consent-evidence').fill('Synthetic consent source');
  const send = main.getByRole('button', { name: 'Send via SIM (Android)' });
  await send.click();
  const confirmation = main.getByRole('group', { name: 'Confirm SIM send' });
  await confirmation.getByText('Synthetic draft only').waitFor();
  assert.equal(queueCount, 0, 'opening confirmation must not queue');
  await confirmation.getByRole('button', { name: 'Cancel' }).click();
  assert.equal(queueCount, 0, 'cancelling confirmation must not queue');
  await send.click();
  await confirmation.getByRole('button', { name: 'Confirm send attempt' }).click();
  await main.getByRole('button', { name: 'Check outbox' }).waitFor();
  assert.equal(queueCount, 1);
  assert.equal(dispatchCount, 1);
  assert.equal(await send.isDisabled(), true, 'unclear dispatch must lock SIM retry');
  await main.getByRole('button', { name: 'Check outbox' }).click();
  assert.equal(await send.isDisabled(), true, 'refresh alone must not release an uncertain send');
  await main.getByRole('button', { name: 'Start new message after verification' }).click();
  assert.equal(await main.locator('#history-composer').inputValue(), '');
  assert.equal(await main.locator('#history-consent-evidence').inputValue(), '');
  assert.equal(await send.isDisabled(), true, 'a cleared draft cannot accidentally resend');
  assert.equal(queueCount, 1);
  assert.equal(dispatchCount, 1);
  console.log('PASS mocked SIM confirmation/cancel/ambiguous-dispatch lock at 390px (no SMS sent)');
  await context.close();
} finally {
  await browser?.close();
  await server.stop();
}