import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
import { createStaffSession, loginAdmin, startDisposableServer } from './admin-test-helpers.mjs';
const AxeBuilder = createRequire(import.meta.url)('@axe-core/playwright').default;

test('Finance five tabs, keyboard, expense/CSV/promo workflows and role isolation at 1440/360px', { timeout: 240000 }, async (t) => {
  const server = await startDisposableServer({ label: 'finance-browser' });
  t.after(() => server.stop());
  const owner = await loginAdmin(server.baseUrl);
  const marketing = await createStaffSession(server.baseUrl, owner);
  const packaging = await createStaffSession(server.baseUrl, owner, { roleSlug: 'packaging_manager' });
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined });
  t.after(() => browser.close());

  async function open(session, locale = 'en') {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce', timezoneId: 'America/Los_Angeles', serviceWorkers: 'block', acceptDownloads: true });
    await context.route('**/*', (route) => new URL(route.request().url()).origin === server.baseUrl ? route.continue() : route.abort());
    await context.addInitScript(({ origin, locale }) => {
      if (location.origin === origin) localStorage.setItem('bongoconsign-locale-v2',
        JSON.stringify({ state: { locale: 'bn', adminLocale: locale }, version: 0 }));
    }, { origin: server.baseUrl, locale });
    await context.addCookies(session.cookie.split('; ').map((cookie) => {
      const i = cookie.indexOf('=');
      return { name: cookie.slice(0, i), value: cookie.slice(i + 1), url: server.baseUrl };
    }));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`${server.baseUrl}/admin`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('region', { name: /^(Dashboard|ড্যাশবোর্ড)$/ }).waitFor({ timeout: 90000 });
    return { context, page, errors };
  }
  async function enterFinance(page) {
    const group = page.locator('button[aria-controls="admin-nav-finance"]');
    if (await group.getAttribute('aria-expanded') !== 'true') await group.click();
    await page.locator('#admin-nav-finance button').first().click();
    await page.getByRole('tablist', { name: /Finance sections|ফাইন্যান্স বিভাগসমূহ/ }).waitFor();
  }
  const admin = await open(owner, 'bn');
  const { page } = admin;
  await enterFinance(page);
  await page.getByRole('heading', { name: 'ফাইন্যান্স, মানি ম্যাপ, ভ্যাট ও প্রোমো', exact: true }).waitFor();
  await page.getByRole('button', { name: /^Switch admin language to English:/ }).click();
  const tabs = page.getByRole('tablist', { name: 'Finance sections' });
  assert.equal(await tabs.getByRole('tab').count(), 5);
  const money = tabs.getByRole('tab', { name: 'Money Map', exact: true });
  await money.focus();
  await money.press('ArrowRight');
  assert.equal(await tabs.getByRole('tab', { name: 'P&L', exact: true }).getAttribute('aria-selected'), 'true');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'finance-tab-pnl');
  await tabs.getByRole('tab', { name: 'P&L', exact: true }).press('End');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'finance-tab-promos');
  await page.locator('#finance-tab-promos').press('Home');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'finance-tab-money_map');

  // Reconcile header Escrow Owed counter with Money Map Vendor Escrow Owed card
  const headerEscrowAmount = await page.getByText('Escrow Owed', { exact: true }).locator('..').locator('span').nth(1).textContent();
  const cardEscrowAmount = await page.getByRole('tabpanel').getByText('Vendor Escrow Owed', { exact: true }).locator('..').locator('..').locator('p').textContent();
  assert.equal(cardEscrowAmount?.trim(), headerEscrowAmount?.trim());

  await tabs.getByRole('tab', { name: 'Expenses', exact: true }).click();
  let panel = page.getByRole('tabpanel');
  await panel.getByRole('heading', { name: 'Record Expense / Ad Spend', exact: true }).waitFor();
  const expectedDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  assert.equal(await panel.getByLabel('Expense Date', { exact: true }).inputValue(), expectedDay);
  await panel.getByLabel('Campaign Name', { exact: true }).fill('Finance browser fixture');
  await panel.getByLabel('Amount (BDT) *', { exact: true }).fill('12.34');
  await panel.getByLabel('Description / Note *', { exact: true }).fill('Disposable browser expense');
  const saved = page.waitForResponse((res) => res.url().endsWith('/api/admin/workspace') && res.request().method() === 'POST');
  await panel.locator('form button[type="submit"]').click();
  assert.equal((await saved).status(), 201);
  await panel.getByText('(Finance browser fixture)', { exact: true }).waitFor();
  assert.equal(await panel.getByLabel('Campaign Name', { exact: true }).inputValue(), '');
  assert.equal(await panel.getByLabel('Amount (BDT) *', { exact: true }).inputValue(), '');
  await panel.getByLabel('Filter expense category').selectOption('ad_spend');
  const downloaded = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Export CSV', exact: true }).click();
  const download = await downloaded;
  const csv = await fs.readFile(await download.path(), 'utf8');
  assert.match(csv, /Finance browser fixture/);
  assert.match(csv, /12\.34/);

  await tabs.getByRole('tab', { name: /VAT & Escrow/ }).click();
  panel = page.getByRole('tabpanel');
  await panel.getByRole('heading', { name: 'Record Manual Customer Refund', exact: true }).waitFor();
  // A reference-less refund cannot submit. Real provider transfers are not run.
  assert.equal(await panel.getByLabel(/TrxID|Reference/).count() > 0, true);
  await page.locator('#finance-tab-promos').click();
  panel = page.getByRole('tabpanel');
  await panel.getByRole('heading', { name: 'Create / Update Promo Rule', exact: true }).waitFor();
  assert.equal(await panel.getByRole('heading', { name: 'Margin-Safe Flash Campaign Engine' }).count(), 0);
  assert.equal(await panel.locator('#finance-flash-variant').count(), 0);
  await panel.getByLabel('Promo Code *', { exact: true }).fill('BROWSERFIN');
  await panel.getByLabel('Discount Amount (BDT) *', { exact: true }).fill('12.34');
  await panel.getByLabel('Min Order (BDT) *', { exact: true }).fill('1500.56');
  await panel.getByLabel('Max Cap (Optional BDT)', { exact: true }).fill('22.78');
  await panel.getByLabel('Expiry Date (Optional)', { exact: true }).fill('2027-08-15');
  const invalidPromoFields = await panel.locator('form').evaluate((form) =>
    [...form.elements].filter((input) => input.willValidate && !input.validity.valid)
      .map((input) => ({ name: input.id || input.name, value: input.value, message: input.validationMessage })));
  assert.deepEqual(invalidPromoFields, [], 'Promo form must accept exact fractional BDT');
  const promoSaved = page.waitForResponse((res) => res.url().endsWith('/api/admin/workspace') && res.request().method() === 'POST');
  await panel.locator('form button[type="submit"]').click();
  assert.equal((await promoSaved).status(), 200);
  await panel.getByText('BROWSERFIN', { exact: true }).waitFor();
  const promoRow = panel.getByText('BROWSERFIN', { exact: true }).locator('..').locator('..').locator('..');
  await promoRow.getByRole('button', { name: 'Edit', exact: true }).click();
  await panel.getByText('Editing Promo Rule: BROWSERFIN', { exact: true }).waitFor();
  assert.equal(await panel.getByLabel('Discount Amount (BDT) *', { exact: true }).inputValue(), '12.34');
  assert.equal(await panel.getByLabel('Min Order (BDT) *', { exact: true }).inputValue(), '1500.56');
  assert.equal(await panel.getByLabel('Max Cap (Optional BDT)', { exact: true }).inputValue(), '22.78');
  assert.equal(await panel.getByLabel('Expiry Date (Optional)', { exact: true }).inputValue(), '2027-08-15');
  await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.equal(await panel.getByText('Editing Promo Rule: BROWSERFIN', { exact: true }).count(), 0);
  assert.equal(await panel.getByLabel('Promo Code *', { exact: true }).inputValue(), '');
  assert.equal(await panel.getByLabel('Expiry Date (Optional)', { exact: true }).inputValue(), '');

  const toggled = page.waitForResponse((res) => res.url().endsWith('/api/admin/workspace') && res.request().method() === 'POST');
  await promoRow.getByRole('button', { name: /Pause/ }).click();
  assert.equal((await toggled).status(), 200);
  await promoRow.getByRole('button', { name: /Activate/ }).waitFor();

  await page.setViewportSize({ width: 360, height: 800 });
  for (const id of ['money_map', 'pnl', 'expenses', 'vat_escrow', 'promos']) {
    await page.locator(`#finance-tab-${id}`).click();
    await page.locator(`#finance-panel-${id}`).waitFor();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.equal(overflow, 0, `${id} overflows at 360px by ${overflow}px`);
    const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    assert.deepEqual(audit.violations.map((violation) => ({ id: violation.id,
      nodes: violation.nodes.map((node) => node.target) })), [], `360px ${id} accessibility`);
  }
  assert.deepEqual(admin.errors, []);
  await admin.context.close();

  const staff = await open(marketing);
  await enterFinance(staff.page);
  assert.equal(await staff.page.getByRole('tablist', { name: 'Finance sections' }).getByRole('tab').count(), 1);
  const category = staff.page.locator('#finance-exp-category');
  assert.deepEqual(await category.locator('option').evaluateAll((options) => options.map((option) => option.value)), ['ad_spend']);
  assert.equal(await staff.page.getByText('Cash Estimate', { exact: true }).count(), 0);
  assert.deepEqual(staff.errors, []);
  await staff.context.close();
  const pack = await open(packaging);
  assert.equal(await pack.page.locator('#admin-nav-finance button').count(), 0);
  assert.deepEqual(pack.errors, []);
  await pack.context.close();
});