// Authenticated Vendors UI smoke test in the same disposable fixture
// used by the admin HTTP suites. Never connect to a user-supplied server.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
import { adminRequest, loginAdmin, startDisposableServer } from './admin-test-helpers.mjs';

const server = await startDisposableServer({ label: 'vendor-admin-browser' });
const AxeBuilder = createRequire(import.meta.url)('@axe-core/playwright').default;
let browser;
try {
  const session = await loginAdmin(server.baseUrl);
  const orderNo = 'ORD-261106-0001';
  const vendorId = '00000000-0000-4000-8000-000000000901';
  const remit = await adminRequest(server.baseUrl, session, 'POST', '/api/admin/workspace', {
    operation: 'record_manual_courier_remittance', isStandalone: false, orderNo,
    courierProvider: 'steadfast', settlementRef: 'UI-SANDBOX-COLLECTION', paymentChannelBn: 'Bank',
    expectedCodPoisha: 245000, courierFeeDeductedPoisha: 7000, remittedAmountPoisha: 238000,
  });
  assert.equal(remit.json.success, true, remit.text);
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined, args: ['--no-sandbox'] });
  for (const width of [1280, 360]) {
    const context = await browser.newContext({ viewport: { width, height: 850 } });
    const [name, value] = session.cookie.split(';')[0].split('=');
    await context.addCookies([{ name, value, url: server.baseUrl }]);
    await context.addInitScript((csrf) => sessionStorage.setItem('bg_admin_csrf_token', csrf), session.csrfToken);
    const page = await context.newPage();
    await context.route('**/*', (route) => new URL(route.request().url()).origin === server.baseUrl ? route.continue() : route.abort());
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`${server.baseUrl}/admin`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('region', { name: /^(Dashboard|ড্যাশবোর্ড)$/ }).waitFor({ timeout: 90_000 });
    const menu = page.locator('header button.lg\\:hidden[aria-expanded]').first();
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
    await main.getByRole('button', { name: /Escrow Ledger & Maturity|এসক্রো লেজার ও ম্যাচুরিটি/ }).click();
    await main.getByRole('heading', { name: /Release locked funds for one order|নির্দিষ্ট অর্ডারের লকড টাকা ছাড়/ }).waitFor();
    assert.equal(await main.getByRole('button', { name: /^(Release to balance|উত্তোলনযোগ্য করুন)$/ }).isDisabled(), true);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth <= 1));
    const axe = await new AxeBuilder({ page }).include('main form').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    assert.deepEqual(axe.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) })), []);
    const register = await page.request.get(`${server.baseUrl}/api/admin/vendor-payouts`, {
      headers: { Cookie: session.cookie },
    });
    assert.equal(register.status(), 200);
    const snapshot = await register.json();
    assert.ok(Array.isArray(snapshot.rows));
    if (width === 360) {
      await main.getByLabel(/Select Vendor|ভেন্ডর নির্বাচন করুন/).selectOption(vendorId);
      await main.getByLabel(/Locked order|লকড অর্ডার/).selectOption(orderNo);
      await main.getByLabel(/Early-release reason|আগাম ছাড়ের কারণ/).fill('Fixture: confirmed collection against statement');
      const confirm = main.getByRole('checkbox', { name: /I confirm the|ছাড় নিশ্চিত করছি/ });
      const release = main.getByRole('button', { name: /Release .+ to balance|.+ উত্তোলনযোগ্য করুন/ });
      assert.equal(await release.isDisabled(), true);
      await confirm.focus();
      await confirm.press('Space');
      assert.equal(await confirm.isChecked(), true);
      const releasedPromise = page.waitForResponse((r) => r.url().endsWith('/api/admin/workspace') && r.request().method() === 'POST');
      await release.press('Enter');
      const released = await releasedPromise;
      assert.equal(released.status(), 200, await released.text());
      const amount = (await released.json()).batch.totalPromotedPoisha;
      await main.getByRole('button', { name: /^(Release to balance|উত্তোলনযোগ্য করুন)$/ }).waitFor();
      const updated = await (await page.request.get(`${server.baseUrl}/api/admin/vendor-payouts`)).json();
      assert.equal(updated.totals.totalDisbursedPoisha, snapshot.totals.totalDisbursedPoisha);
      await main.getByRole('button', { name: /New Payout \/ Pay|নতুন পেআউট \/ পরিশোধ/ }).click();
      await main.getByRole('button', { name: /Record external payment|পরিশোধ রেকর্ড/ }).click();
      await main.getByLabel(/^(Vendor|ভেন্ডর) \*/).selectOption(vendorId);
      await main.getByLabel(/Amount \(৳\)|পরিমাণ \(৳\)/).fill((amount / 100).toFixed(2));
      await main.getByLabel(/TrxID \/ Reference|TrxID \/ রেফারেন্স/).fill('UI-SANDBOX-TRANSFER');
      await main.getByLabel(/Vendor Account|ভেন্ডরের অ্যাকাউন্ট/).fill('0123456789');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth <= 1));
      const paidPromise = page.waitForResponse((r) => r.url().endsWith('/api/admin/vendor-payouts') && r.request().method() === 'POST');
      await main.getByRole('button', { name: /Save Direct Payment|পরিশোধ সংরক্ষণ করুন/ }).click();
      const paid = await paidPromise;
      assert.equal(paid.status(), 201, await paid.text());
      assert.equal((await paid.json()).payout.netPaidPoisha, amount);
    }
    assert.deepEqual(errors, [], `${width}px Vendors page errors`);
    console.log(`PASS Vendors tabs + payout register at ${width}px`);
    await context.close();
  }
} finally {
  await browser?.close();
  await server.stop();
}