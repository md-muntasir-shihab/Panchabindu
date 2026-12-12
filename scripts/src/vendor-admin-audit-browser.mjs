// Read-only authenticated Vendors UI smoke test in the same disposable fixture
// used by the admin HTTP suites. Never connect to a user-supplied server.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { loginAdmin, startDisposableServer } from './admin-test-helpers.mjs';

const server = await startDisposableServer({ label: 'vendor-admin-browser' });
let browser;
try {
  const session = await loginAdmin(server.baseUrl);
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  for (const width of [1280, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 850 } });
    const [name, value] = session.cookie.split(';')[0].split('=');
    await context.addCookies([{ name, value, url: server.baseUrl }]);
    await context.addInitScript((csrf) => sessionStorage.setItem('bg_admin_csrf_token', csrf), session.csrfToken);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`${server.baseUrl}/admin`, { waitUntil: 'domcontentloaded' });
    const menu = page.locator('header button[aria-expanded]').first();
    if (width < 1024) await menu.click();
    const group = page.locator('button[aria-controls="admin-nav-vendors"]');
    await group.waitFor({ state: 'visible', timeout: 30000 });
    if ((await group.getAttribute('aria-expanded')) !== 'true') await group.click();
    const nav = page.locator('#admin-nav-vendors button[title="Vendors"], #admin-nav-vendors button[title="ভেন্ডরস"]').first();
    await nav.click();
    const main = page.locator('main');
    const tabs = [
      /Overview|সার্বিক হিসাব/,
      /Vendor Cards|ভেন্ডর কার্ড/,
      /Payouts & Escrow|পেআউট ও এসক্রো/,
      /Approvals & QC|অনুমোদন ও স্টক কিউ/,
      /Bulk & SLA|CSV\/JSON ও পারফরমেন্স/,
    ];
    for (const pattern of tabs) {
      const tab = main.getByRole('button', { name: pattern }).first();
      await tab.waitFor({ state: 'visible', timeout: 15000 });
      await tab.click();
      assert.ok((await main.innerText()).trim().length > 100, `${width}px ${pattern} rendered blank`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(overflow <= 1, `${width}px ${pattern} horizontal overflow: ${overflow}px`);
    }
    const payouts = main.getByRole('button', { name: tabs[2] }).first();
    await payouts.click();
    await main.getByRole('button', { name: /Payout Register & Settlement|পেআউট রেজিস্টার ও নিষ্পত্তি/ }).first().waitFor({ state: 'visible' });
    const register = await page.request.get(`${server.baseUrl}/api/admin/vendor-payouts`, {
      headers: { Cookie: session.cookie },
    });
    assert.equal(register.status(), 200);
    assert.ok(Array.isArray((await register.json()).rows));
    assert.deepEqual(errors, [], `${width}px Vendors page errors`);
    console.log(`PASS Vendors tabs + payout register at ${width}px`);
    await context.close();
  }
} finally {
  await browser?.close();
  await server.stop();
}