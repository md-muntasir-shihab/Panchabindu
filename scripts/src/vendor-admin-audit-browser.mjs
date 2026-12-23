// Authenticated Vendors UI smoke test in the same disposable fixture
// used by the admin HTTP suites. Never connect to a user-supplied server.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
import {
  adminRequest,
  createStaffSession,
  loginAdmin,
  startDisposableServer,
} from './admin-test-helpers.mjs';

const server = await startDisposableServer({ label: 'vendor-admin-browser' });
const AxeBuilder = createRequire(import.meta.url)('@axe-core/playwright').default;
let browser;
try {
  const session = await loginAdmin(server.baseUrl);
  const orderNo = 'ORD-261106-0001';
  const vendorId = '00000000-0000-4000-8000-000000000901';
  const remit = await adminRequest(server.baseUrl, session, 'POST', '/api/admin/workspace', {
    operation: 'record_manual_courier_remittance',
    isStandalone: false,
    orderNo,
    courierProvider: 'steadfast',
    settlementRef: 'UI-SANDBOX-COLLECTION',
    paymentChannelBn: 'Bank',
    expectedCodPoisha: 245000,
    courierFeeDeductedPoisha: 7000,
    remittedAmountPoisha: 238000,
  });
  assert.equal(remit.json.success, true, remit.text);
  const request = await adminRequest(server.baseUrl, session, 'POST', '/api/admin/vendor-payouts', {
    operation: 'create_payout',
    vendorId,
    requestedAmountPoisha: 100000,
    payoutMethodBn: 'nagad',
    payoutAccountNo: '01800000000',
  });
  assert.equal(request.status, 201, request.text);
  const staff = await createStaffSession(server.baseUrl, session);
  for (const path of ['/api/admin/vendors', '/api/admin/vendor-payouts', '/api/admin/vendors?history=1']) {
    assert.equal((await adminRequest(server.baseUrl, staff, 'GET', path)).status, 403);
  }
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox'],
  });
  for (const width of [1280, 360]) {
    const locale = width === 360 ? 'bn' : 'en';
    const context = await browser.newContext({
      reducedMotion: 'reduce',
      viewport: { width, height: 850 },
    });
    const [name, value] = session.cookie.split(';')[0].split('=');
    await context.addCookies([{ name, value, url: server.baseUrl }]);
    await context.addInitScript(
      (csrf) => sessionStorage.setItem('bg_admin_csrf_token', csrf),
      session.csrfToken
    );
    await context.addInitScript(
      (adminLocale) =>
        localStorage.setItem(
          'bongoconsign-locale-v2',
          JSON.stringify({ state: { adminLocale }, version: 0 })
        ),
      locale
    );
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await context.route('**/*', (route) =>
      new URL(route.request().url()).origin === server.baseUrl ? route.continue() : route.abort()
    );
    const errors = [];
    let simulateError = false;
    page.on('response', (response) => {
      const url = new URL(response.url());
      if (
        url.origin === server.baseUrl &&
        url.pathname.startsWith('/api/') &&
        response.status() >= 400 &&
        !(simulateError && url.pathname === '/api/admin/vendors' && response.status() === 503)
      )
        errors.push(`${response.status()} ${url.pathname}`);
    });
    page.on('requestfailed', (req) => {
      if (
        req.url().startsWith(`${server.baseUrl}/api/`) &&
        req.failure()?.errorText !== 'net::ERR_ABORTED'
      )
        errors.push(req.url());
    });
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`${server.baseUrl}/admin`, {
      waitUntil: 'domcontentloaded',
    });
    await page.getByRole('region', { name: /^(Dashboard|ড্যাশবোর্ড)$/ }).waitFor({ timeout: 90_000 });
    const menu = page.locator('header button.lg\\:hidden[aria-expanded]').first();
    if (width < 1024) await menu.click();
    const group = page.locator('button[aria-controls="admin-nav-vendors"]');
    await group.waitFor({ state: 'visible', timeout: 30000 });
    if ((await group.getAttribute('aria-expanded')) !== 'true') await group.click();
    const nav = page
      .locator(
        '#admin-nav-vendors button[title="Vendors"], #admin-nav-vendors button[title="ভেন্ডরস"]'
      )
      .first();
    await nav.click();
    const main = page.locator('main');
    const panel = page.locator('[data-vendors]');
    const section = (key) => panel.locator(`[data-section="${key}"]`);
    const payouts = section('payouts');
    const search = panel.getByRole('searchbox');
    await search.waitFor({ timeout: 45000 });
    assert.equal(await page.locator('html').getAttribute('lang'), locale);
    await panel
      .getByText(locale === 'bn' ? 'মোট পাওনা' : 'Total Vendor Owed', {
        exact: true,
      })
      .first()
      .waitFor();
    const reflow = async (label) => {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(overflow <= 1, `${label} horizontal overflow: ${overflow}px`);
    };
    const scan = async (selector) => {
      const axe = await new AxeBuilder({ page })
        .include(selector)
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      assert.deepEqual(
        axe.violations.map(({ id, nodes }) => [
          id,
          nodes.slice(0, 4).map((n) => [n.target, n.failureSummary]),
        ]),
        []
      );
    };
    const widths = width === 1280 ? [1920, 1440, 1024, 844, 768, 1280] : [320, 390, 430, 360];
    for (const size of widths) {
      await page.setViewportSize({
        width: size,
        height: size === 844 ? 390 : 850,
      });
      for (const key of ['directory', 'payouts', 'approvals', 'bulk_sla', 'history', 'overview']) {
        await section(key).click();
        await panel.locator(`[data-section="${key}"][aria-current]`).waitFor();
        if (key === 'overview') await search.waitFor();
        if (key === 'history') await panel.getByRole('heading', { name: /Vendor history|ভেন্ডর হিস্টোরি/ }).waitFor();
        if (key === 'payouts') await panel.locator('[data-finance="register"]').waitFor();
        assert.ok((await panel.innerText()).trim().length > 100);
        await reflow(`${size} ${key}`);
        if (size === 1280) await scan('[data-vendors]');
      }
      if (size === 320) {
        await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
        await reflow('200%');
        const clipped = await page
          .locator('header button, [data-vendors] button')
          .evaluateAll((buttons) =>
            buttons
              .filter((button) => {
                if (button.closest('[role="region"][tabindex]')) return false;
                const rect = button.getBoundingClientRect();
                return rect.width && (rect.left < -1 || rect.right > innerWidth + 1);
              })
              .map((button) => button.getAttribute('aria-label') || button.textContent)
          );
        assert.deepEqual(clipped, []);
        await page.evaluate(() => document.documentElement.style.removeProperty('font-size'));
      }
      console.log(`PASS ${size}px ${locale} navigation and reflow`);
    }
    await search.fill('no-such-vendor');
    await panel.getByText(/No matching vendors|কোনো ভেন্ডর পাওয়া যায়নি/).waitFor();
    await search.fill('VND-001');
    assert.equal(await panel.locator('tbody tr').count(), 1);
    await panel.locator('select').first().selectOption('active');
    const profile = panel.locator('tbody button').first();
    await profile.press('Enter');
    await page
      .getByRole('button', { name: locale === 'bn' ? 'প্যানেল বন্ধ করুন' : 'Close panel' })
      .waitFor();
    for (const tab of [
      'permissions',
      'ledger_supply',
      'products_stock',
      'orders_payouts',
      'commissions',
      'kyc_onboarding',
      'overview',
    ]) {
      const button = page.locator(`[data-profile="${tab}"]`);
      await button.press('Enter');
      assert.equal(await button.getAttribute('aria-pressed'), 'true');
      await reflow(tab);
      if (width === 1280) await scan('[role="dialog"]');
    }
    await page.keyboard.press('Escape');
    await page.locator('[data-profile]').first().waitFor({ state: 'hidden' });
    await panel.locator('tbody button:focus').waitFor();
    assert.ok(await profile.evaluate((el) => document.activeElement === el));
    await panel.locator('tbody button').nth(1).click();
    await panel.locator('tbody button[aria-pressed="true"]').waitFor();
    await section('overview').click();
    await panel.getByRole('button', { name: /Review payouts|পেআউট অনুমোদন/ }).click();
    await panel.getByRole('button', { name: /Requested|অনুরোধকৃত/, pressed: true }).waitFor();
    await section('overview').click();
    await panel.getByRole('button', { name: /Price proposals|দাম প্রস্তাব/ }).click();
    await panel.locator('[data-approval="proposals"][aria-pressed="true"]').waitFor();
    await section('overview').click();
    await panel.getByRole('button', { name: /Stock QC|স্টক পরীক্ষা/ }).click();
    await panel.locator('[data-approval="lots"][aria-pressed="true"]').waitFor();
    for (const filter of ['proposals', 'profile_kyc', 'all']) {
      await panel.locator(`[data-approval="${filter}"]`).click();
      await panel.locator(`[data-approval="${filter}"][aria-pressed="true"]`).waitFor();
    }
    await section('bulk_sla').click();
    for (const tool of ['sla', 'commissions', 'bulk']) {
      await panel.locator(`[data-tool="${tool}"]`).click();
      await panel.locator(`[data-tool="${tool}"][aria-pressed="true"]`).waitFor();
      await reflow(tool);
      if (width === 1280) await scan('[data-vendors]');
    }
    await panel.locator('textarea').waitFor();
    await section('overview').click();
    await search.waitFor();
    simulateError = true;
    let unblock;
    const gate = new Promise((resolve) => {
      unblock = resolve;
    });
    await page.route(
      '**/api/admin/vendors',
      async (route) => {
        await gate;
        await route.fulfill({ status: 503, json: { success: false } });
      },
      { times: 1 }
    );
    const workspace = page.waitForResponse(
      (r) => r.url().includes('/api/admin/workspace') && r.ok()
    );
    await panel.getByRole('button', { name: /^Refresh$|^রিফ্রেশ$/ }).click();
    await panel.getByText(/Loading server totals|সার্ভার হিসাব লোড/).waitFor();
    unblock();
    await panel.getByText(/Stale data|আগের হিসাব/).waitFor();
    await workspace;
    simulateError = false;
    await panel.getByRole('button', { name: /Retry|আবার চেষ্টা করুন/ }).click();
    await panel.getByText(/Server totals ·|সার্ভার হিসাব ·/).waitFor();
    await payouts.click();
    await panel.locator('[data-finance="returns"]').click();
    if (width === 1280) await scan('[data-vendors]');
    await panel.locator('[data-finance="register"]').click();
    await payouts.click();
    await main
      .getByRole('button', {
        name: /Payout Register & Settlement|পেআউট রেজিস্টার ও নিষ্পত্তি/,
      })
      .first()
      .waitFor({ state: 'visible' });
    await main
      .getByRole('button', {
        name: /Escrow Ledger & Maturity|এসক্রো লেজার ও ম্যাচুরিটি/,
      })
      .click();
    await main
      .getByRole('heading', {
        name: /Escrow Maturity Readiness|এসক্রো ম্যাচুরিটি সারসংক্ষেপ/,
      })
      .waitFor();
    await main
      .getByRole('button', {
        name: /Open Vendor Profile to Unlock|ভেন্ডর প্রোফাইলে আনলক করুন/,
      })
      .waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth <= 1));
    if (width === 1280) {
      await scan('[data-vendors]');
    }
    const register = await page.request.get(`${server.baseUrl}/api/admin/vendor-payouts`, {
      headers: { Cookie: session.cookie },
    });
    assert.equal(register.status(), 200);
    const snapshot = await register.json();
    assert.ok(Array.isArray(snapshot.rows));
    if (width === 360) {
      await section('overview').click();
      await search.fill('VND-001');
      await panel.locator('tbody button').first().press('Enter');
      const dialog = page.getByRole('dialog');
      await dialog.locator('[data-profile="ledger_supply"]').press('Enter');
      await dialog
        .getByRole('heading', { name: /Locked Money Unlock Console|লকড টাকা আনলক কনসোল/ })
        .waitFor();

      // 1) Custom PARTIAL unlock inside Vendor Profile
      await dialog.getByLabel(/Select locked order|লকড অর্ডার নির্বাচন করুন/).selectOption(orderNo);
      await dialog.getByRole('button', { name: /Custom partial amount|আংশিক \/ কাস্টম টাকা/ }).click();
      const partialTakaInput = dialog.getByLabel(/Amount to unlock|কত টাকা আনলক করবেন/);
      await partialTakaInput.fill('500');
      await dialog
        .getByLabel(/Reason|আনলকের কারণ/)
        .fill('Fixture partial unlock: verified courier statement');
      const partialConfirm = dialog.getByRole('checkbox', {
        name: /I confirm partial release|আংশিক .* আনলক নিশ্চিত করছি/,
      });
      const partialBtn = dialog.getByRole('button', {
        name: /Unlock .+ \(partial\)|আংশিক .+ আনলক করুন/,
      });
      assert.equal(await partialBtn.isDisabled(), true);
      await partialConfirm.focus();
      await partialConfirm.press('Space');
      assert.equal(await partialConfirm.isChecked(), true);
      const partialResPromise = page.waitForResponse(
        (r) => r.url().endsWith('/api/admin/workspace') && r.request().method() === 'POST'
      );
      await partialBtn.press('Enter');
      const partialRes = await partialResPromise;
      assert.equal(partialRes.status(), 200, await partialRes.text());
      const partialAmount = (await partialRes.json()).batch.totalPromotedPoisha;
      assert.equal(partialAmount, 50000);
      await dialog.getByRole('status').filter({ hasText: orderNo }).waitFor();

      // 2) FULL remaining unlock for the same order inside Vendor Profile
      await dialog.getByLabel(/Select locked order|লকড অর্ডার নির্বাচন করুন/).selectOption(orderNo);
      await dialog
        .getByLabel(/Reason|আনলকের কারণ/)
        .fill('Fixture full unlock: releasing remaining locked balance');
      const fullConfirm = dialog.getByRole('checkbox', {
        name: /I confirm releasing|সম্পূর্ণ .* আনলক নিশ্চিত করছি/,
      });
      const fullBtn = dialog.getByRole('button', {
        name: /Release .+ to balance|.+ উত্তোলনযোগ্য করুন/,
      });
      assert.equal(await fullBtn.isDisabled(), true);
      await fullConfirm.focus();
      await fullConfirm.press('Space');
      assert.equal(await fullConfirm.isChecked(), true);
      const fullResPromise = page.waitForResponse(
        (r) => r.url().endsWith('/api/admin/workspace') && r.request().method() === 'POST'
      );
      await fullBtn.press('Enter');
      const fullRes = await fullResPromise;
      assert.equal(fullRes.status(), 200, await fullRes.text());
      const remainingAmount = (await fullRes.json()).batch.totalPromotedPoisha;
      assert.ok(remainingAmount > 0, 'remaining locked balance should be positive');
      const amount = partialAmount + remainingAmount;
      await dialog.getByRole('status').filter({ hasText: orderNo }).waitFor();

      // 3) Verify BOTH partial & full unlock records in A-to-Z History + clickable Order Details drawer
      await dialog.locator('[data-profile="overview"]').click();
      await dialog.getByRole('button', { name: /This vendor’s history|এই ভেন্ডরের হিস্টোরি/ }).click();
      await panel.locator('[data-section="history"][aria-current]').waitFor();
      assert.equal(await panel.getByRole('combobox', { name: /^(Vendor|ভেন্ডর)$/ }).inputValue(), vendorId);
      const unlockEvents = panel.locator('ol > li').filter({ hasText: /Locked money unlocked|লকড টাকা আনলক/ });
      await unlockEvents.first().waitFor();
      await panel.getByRole('combobox', { name: /Activity type|কাজের ধরন/ }).selectOption('escrow');
      await panel.getByRole('button', { name: /Apply filters|ফিল্টার প্রয়োগ করুন/ }).click();
      await panel.getByRole('status').filter({ hasText: /^(?:2 records|২টি রেকর্ড)$/ }).waitFor();
      assert.equal(await unlockEvents.count(), 2);
      const historyText = await panel.locator('ol').innerText();
      assert.match(historyText, /Fixture partial unlock: verified courier statement/);
      assert.match(historyText, /Fixture full unlock: releasing remaining locked balance/);
      assert.match(historyText, /আংশিক আনলক|Partial unlock/);
      assert.match(historyText, /সম্পূর্ণ আনলক|Full unlock/);
      assert.match(historyText, new RegExp(orderNo));

      // Clickable order button in History opens Order Details sheet directly
      const orderBtn = unlockEvents.first().getByRole('button', { name: new RegExp(orderNo) });
      await orderBtn.click();
      const orderSheet = page.getByRole('dialog');
      await orderSheet.waitFor();
      assert.match(await orderSheet.innerText(), new RegExp(orderNo));
      await page.keyboard.press('Escape');
      await orderSheet.waitFor({ state: 'hidden' });

      const ledgerHistory = await (await page.request.get(
        `${server.baseUrl}/api/admin/vendors?history=1&category=ledger&vendorId=${vendorId}&q=${orderNo}`
      )).json();
      assert.ok(ledgerHistory.entries.some(row => row.action === 'EARNING_MATURED' &&
        row.bucket === 'available' && row.amountPoisha === partialAmount));
      assert.ok(ledgerHistory.entries.some(row => row.action === 'EARNING_MATURED' &&
        row.bucket === 'available' && row.amountPoisha === remainingAmount));
      assert.ok(ledgerHistory.entries.some(row => row.action === 'MANUAL_ADJUSTMENT' &&
        row.bucket === 'locked' && row.amountPoisha === -partialAmount));
      assert.ok(ledgerHistory.entries.some(row => row.action === 'MANUAL_ADJUSTMENT' &&
        row.bucket === 'locked' && row.amountPoisha === -remainingAmount));
      await reflow('vendor history');
      await scan('[data-vendors]');
      const updated = await (
        await page.request.get(`${server.baseUrl}/api/admin/vendor-payouts`)
      ).json();
      assert.equal(updated.totals.totalDisbursedPoisha, snapshot.totals.totalDisbursedPoisha);
      await payouts.click();
      await main.getByRole('button', { name: /New Payout \/ Pay|নতুন পেআউট \/ পরিশোধ/ }).click();
      await main.getByRole('button', { name: /Record external payment|পরিশোধ রেকর্ড/ }).click();
      await main.getByLabel(/^(Vendor|ভেন্ডর) \*/).selectOption(vendorId);
      await main.getByLabel(/Amount \(৳\)|পরিমাণ \(৳\)/).fill((amount / 100).toFixed(2));
      await main.getByLabel(/TrxID \/ Reference|TrxID \/ রেফারেন্স/).fill('UI-SANDBOX-TRANSFER');
      await main.getByLabel(/Vendor Account|ভেন্ডরের অ্যাকাউন্ট/).fill('0123456789');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth <= 1));
      const paidPromise = page.waitForResponse(
        (r) => r.url().endsWith('/api/admin/vendor-payouts') && r.request().method() === 'POST'
      );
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
