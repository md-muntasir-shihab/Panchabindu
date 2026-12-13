import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { adminRequest, createStaffSession, loginAdmin, readWorkspace, startDisposableServer } from './admin-test-helpers.mjs';

test('Operations desk routes each queue to its owner and respects staff visibility', { timeout: 240_000 }, async (t) => {
  const server = await startDisposableServer({ label: 'dashboard-browser' });
  t.after(() => server.stop());
  const base = server.baseUrl;
  const owner = await loginAdmin(base);
  const marketing = await createStaffSession(base, owner);
  const packaging = await createStaffSession(base, owner, { roleSlug: 'packaging_manager' });
  const inquiry = await adminRequest(base, owner, 'POST', '/api/storefront/inquiry', {
    name: 'Dashboard Fixture', phone: '01700000023', subject: 'Dashboard inbox fixture', message: 'Please confirm the order office hours.',
  });
  assert.equal(inquiry.json?.success, true, inquiry.text);
  const vendorId = (await readWorkspace(base, owner)).vendorEscrow.vendors.find((vendor) => vendor.profile.status === 'active')?.profile.vendorId;
  assert.ok(vendorId);
  const credit = await adminRequest(base, owner, 'POST', '/api/admin/workspace', {
    operation: 'record_manual_vendor_ledger', vendorId, escrowBucket: 'available', direction: 'credit',
    amountPoisha: 200_000, descriptionBn: 'Dashboard fixture ledger credit',
  });
  assert.equal(credit.json?.success, true, credit.text);
  const payout = await adminRequest(base, owner, 'POST', '/api/admin/vendor-payouts', {
    operation: 'create_payout', vendorId, requestedAmountPoisha: 50_000,
    payoutMethodBn: 'bkash', payoutAccountNo: '01700000001',
  });
  assert.equal(payout.status, 201, payout.text);
  const snapshot = await readWorkspace(base, owner);
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
  });
  t.after(() => browser.close());

  async function openDashboard(session, locale = 'en') {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block',
      timezoneId: 'America/Los_Angeles',
    });
    await context.route('**/*', (route) => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
    await context.addInitScript(({ origin, locale }) => {
      if (location.origin === origin) {
        localStorage.setItem('bongoconsign-locale-v2', JSON.stringify({ state: { locale: 'bn', adminLocale: locale }, version: 0 }));
      }
    }, { origin: base, locale });
    await context.addCookies(session.cookie.split('; ').map((cookie) => {
      const index = cookie.indexOf('=');
      return { name: cookie.slice(0, index), value: cookie.slice(index + 1), url: base };
    }));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`${base}/admin`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('region', { name: /^(Dashboard|ড্যাশবোর্ড)$/ }).waitFor({ timeout: 90_000 });
    return { context, page, errors };
  }

  const admin = await openDashboard(owner, 'bn');
  const { page } = admin;
  const bangla = page.getByRole('region', { name: 'ড্যাশবোর্ড', exact: true });
  await bangla.getByRole('heading', { name: 'ড্যাশবোর্ড' }).waitFor();
  await page.getByRole('button', { name: /^Switch admin language to English:/ }).click();
  const dashboard = page.getByRole('region', { name: 'Dashboard', exact: true });
  await dashboard.getByRole('heading', { name: 'Dashboard', exact: true }).waitFor();
  assert.equal(await dashboard.getByText(/\bLIVE\b/).count(), 0);
  const backToDashboard = async () => {
    const navigation = page.viewportSize().width < 768 ? /Mobile Bottom Navigation/i : /Admin ERP Sidebar/i;
    await page.getByRole('navigation', { name: navigation }).getByRole('button', { name: 'Dashboard', exact: true }).click();
    await dashboard.waitFor();
  };
  const queue = page.getByRole('combobox', { name: 'Filter by queue' });
  const date = page.getByLabel('Order date (Bangladesh time)');
  const dhakaToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

  // Contextual (!) help popup: initializes in current admin locale, toggles language cleanly, closes on Escape / outside / X, and restores focus
  const headerHelpBtn = dashboard.getByRole('button', { name: 'Details about Priority Operations' });
  await headerHelpBtn.click();
  const helpDialog = page.getByRole('dialog');
  await helpDialog.waitFor();
  assert.equal(await helpDialog.getByRole('button', { name: 'EN', exact: true }).getAttribute('aria-pressed'), 'true');
  await helpDialog.getByText('Data Source').waitFor();
  await helpDialog.getByRole('button', { name: 'বাংলা', exact: true }).click();
  assert.equal(await helpDialog.getByRole('button', { name: 'বাংলা', exact: true }).getAttribute('aria-pressed'), 'true');
  await helpDialog.getByText('তথ্যের উৎস (Data Source)').waitFor();
  await page.keyboard.press('Escape');
  await helpDialog.waitFor({ state: 'detached' });
  assert.equal(await headerHelpBtn.evaluate((el) => el === document.activeElement), true);

  await headerHelpBtn.click();
  await helpDialog.waitFor();
  await page.mouse.click(100, 400);
  await helpDialog.waitFor({ state: 'detached' });

  await headerHelpBtn.click();
  await helpDialog.waitFor();
  await helpDialog.getByRole('button', { name: 'Close details popup' }).click();
  await helpDialog.waitFor({ state: 'detached' });
  const refresh = page.waitForResponse((response) => response.url() === `${base}/api/admin/workspace` && response.request().method() === 'GET');
  assert.equal(await page.getByRole('button', { name: 'Refresh', exact: true }).count(), 1);
  await dashboard.getByRole('button', { name: 'Refresh', exact: true }).click();
  assert.equal((await refresh).status(), 200);
  await dashboard.getByRole('button', { name: /^Today \d+ orders?$/ }).press('Enter');
  await date.waitFor();
  assert.equal(await date.inputValue(), dhakaToday);
  assert.equal(await queue.inputValue(), 'ALL');
  assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'MAIN');
  await backToDashboard();
  const confirmationCount = snapshot.orders.filter((order) => order.nextBestAction === 'CALL_TO_CONFIRM').length;
  assert.ok(confirmationCount > 0, 'fixture must contain a confirmation queue');
  await dashboard.getByRole('button', { name: `Confirmation calls ${confirmationCount}` }).click();
  await queue.waitFor();
  assert.equal(await queue.inputValue(), 'CALL_TO_CONFIRM');
  assert.equal(await date.inputValue(), '', 'a dated view must not narrow the incoming queue');
  await backToDashboard();

  await dashboard.getByRole('button', { name: /^Pending product reviews/ }).click();
  await page.getByRole('tab', { name: 'Product Reviews', selected: true }).waitFor();
  await backToDashboard();

  await dashboard.getByRole('region', { name: 'Operations desk' }).getByRole('button', { name: /^(Out of stock|Low stock) / }).first().click();
  await page.getByRole('tab', { name: 'All Products', selected: true }).waitFor();
  const stockFilter = page.getByRole('checkbox', { name: 'Low or out of stock' });
  assert.equal(await stockFilter.isChecked(), true);
  await stockFilter.uncheck();
  assert.equal(await stockFilter.isChecked(), false);
  await backToDashboard();

  await dashboard.getByRole('button', { name: /^Unrecovered abandoned carts/ }).click();
  await page.getByRole('tab', { name: /^Abandoned Carts/, selected: true }).waitFor();
  await page.getByRole('button', { name: /^Pending \(/, pressed: true }).waitFor();
  await backToDashboard();

  await dashboard.getByRole('button', { name: /^Unread customer inquiries/ }).click();
  await page.getByRole('tab', { name: /^Customer Inbox/, selected: true }).waitFor();
  await page.getByRole('button', { name: 'Unread', pressed: true }).waitFor();
  await backToDashboard();

  await dashboard.getByRole('button', { name: /^Payouts awaiting approval/ }).click();
  await page.getByRole('button', { name: /^Payouts & Escrow/, current: 'page' }).waitFor();
  await page.getByRole('button', { name: /^Requested/, pressed: true }).waitFor();
  await backToDashboard();

  await dashboard.getByRole('button', { name: /^Net (profit|loss)/ }).click();
  await page.getByRole('tab', { name: 'P&L', selected: true }).waitFor();
  await backToDashboard();
  await dashboard.getByRole('button', { name: 'Money Map', exact: true }).click();
  await page.getByRole('tab', { name: 'Money Map', selected: true }).waitFor();
  await backToDashboard();

  for (const width of [1440, 1024, 768, 360]) {
    await page.setViewportSize({ width, height: 800 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.equal(overflow, 0, `${width}px Dashboard layout overflows by ${overflow}px`);
    if (width === 360) {
      await dashboard.getByRole('button', { name: 'Details about Priority Operations' }).click();
      await helpDialog.waitFor();
      const modalOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.equal(modalOverflow, 0, `360px help popup overflows by ${modalOverflow}px`);
      await page.keyboard.press('Escape');
      await helpDialog.waitFor({ state: 'detached' });
    }
  }
  const accessibility = await new AxeBuilder({ page }).include('main section[aria-label="Dashboard"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  assert.deepEqual(accessibility.violations.map((item) => [item.id, item.nodes.map((node) => node.target)]), []);
  await dashboard.getByRole('button', { name: 'All orders' }).click();
  await queue.waitFor();
  assert.equal(await queue.inputValue(), 'ALL');
  await backToDashboard();
  assert.deepEqual(admin.errors, []);
  await admin.context.close();

  const staff = await openDashboard(marketing);
  const staffView = staff.page.getByRole('region', { name: 'Dashboard', exact: true });
  assert.equal(await staffView.getByRole('button', { name: /^Net (profit|loss)|^Money Map|^Payouts awaiting approval|^Vendor onboarding/ }).count(), 0);
  await staffView.getByRole('button', { name: /^Pending product reviews/ }).click();
  await staff.page.getByRole('tab', { name: 'Product Reviews', selected: true }).waitFor();
  await staff.page.getByRole('navigation', { name: /Admin ERP Sidebar/i }).getByRole('button', { name: 'Dashboard', exact: true }).click();
  await staffView.getByRole('button', { name: 'Expenses & ROAS', exact: true }).click();
  await staff.page.getByRole('tab', { name: 'Expenses', selected: true }).waitFor();
  assert.equal(await staff.page.getByRole('tab', { name: 'P&L' }).count(), 0);
  assert.deepEqual(staff.errors, []);
  await staff.context.close();

  const restricted = await openDashboard(packaging);
  const restrictedView = restricted.page.getByRole('region', { name: 'Dashboard', exact: true });
  assert.equal(await restrictedView.getByRole('heading', { name: 'Finance' }).count(), 0);
  assert.equal(await restrictedView.getByRole('button', { name: /^Pending product reviews|^Payouts awaiting approval|^Vendor onboarding/ }).count(), 0);
  assert.deepEqual(restricted.errors, []);
  await restricted.context.close();
});