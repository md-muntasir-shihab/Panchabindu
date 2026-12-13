import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { chromium } from 'playwright';
import { createStaffSession, loginAdmin, readWorkspace, startDisposableServer } from './admin-test-helpers.mjs';

const AxeBuilder = createRequire(import.meta.url)('@axe-core/playwright').default;

test('Users & Roles: localized names, safe credentials, permission editor, and mobile access', { timeout: 240_000 }, async (t) => {
  const server = await startDisposableServer({ label: 'rbac-browser' });
  t.after(() => server.stop());
  const admin = await loginAdmin(server.baseUrl);
  const staff = await createStaffSession(server.baseUrl, admin, { roleSlug: 'packaging_manager' });
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined });
  t.after(() => browser.close());

  async function open(session, adminLocale, viewport) {
    const context = await browser.newContext({ viewport, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await context.route('**/*', (route) => new URL(route.request().url()).origin === server.baseUrl ? route.continue() : route.abort());
    await context.addInitScript(({ origin, adminLocale }) => {
      if (location.origin === origin) localStorage.setItem('bongoconsign-locale-v2',
        JSON.stringify({ state: { locale: 'bn', adminLocale }, version: 0 }));
    }, { origin: server.baseUrl, adminLocale });
    await context.addCookies(session.cookie.split('; ').map((cookie) => {
      const index = cookie.indexOf('=');
      return { name: cookie.slice(0, index), value: cookie.slice(index + 1), url: server.baseUrl };
    }));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`${server.baseUrl}/admin`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('region', { name: /^(Dashboard|ড্যাশবোর্ড)$/ }).waitFor({ timeout: 90_000 });
    if (viewport.width < 1024) {
      const mobileMenu = page.locator('header button.lg\\:hidden[aria-expanded]').first();
      await mobileMenu.click();
      assert.equal(await mobileMenu.getAttribute('aria-expanded'), 'true');
    }
    const group = page.locator('button[aria-controls="admin-nav-settings"]');
    await group.waitFor({ timeout: 90_000 });
    if (await group.getAttribute('aria-expanded') !== 'true') await group.click();
    await page.locator('#admin-nav-settings').getByTitle(/^(Users & Roles|ইউজার ও রোল)$/).click();
    return { page, errors };
  }

  const { page, errors } = await open(admin, 'en', { width: 1440, height: 900 });
  const region = page.getByRole('region', { name: 'Users & RBAC Security Matrix' });
  const tabs = region.getByRole('tablist', { name: 'Security sections' });
  await tabs.getByRole('tab', { name: 'Staff directory' }).press('ArrowRight');
  assert.equal(await tabs.getByRole('tab', { name: 'Role matrix' }).getAttribute('aria-selected'), 'true');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'rbac-tab-matrix');
  let panel = region.getByRole('tabpanel');
  const roleSelect = panel.getByLabel('Select System Role *');
  assert.deepEqual((await roleSelect.locator('option').allTextContents()).sort(),
    ['Marketing Manager', 'Super Admin', 'Supply & Packaging Manager', 'Vendor / Supplier']);
  await roleSelect.selectOption('super_admin');
  await panel.getByText(/Super Admin has built-in access/).waitFor();
  assert.equal(await panel.getByRole('table').getByRole('checkbox').count(), 0);
  await roleSelect.selectOption('marketing_manager');
  await panel.getByLabel('Search modules').fill('audit_logs');
  assert.equal(await panel.getByRole('row').count(), 2);
  await panel.getByText('Audit Logs · Delete · Locked', { exact: true }).waitFor({ state: 'attached' });
  assert.equal(await panel.getByRole('button', { name: 'Save role changes' }).isEnabled(), false);
  await panel.getByLabel('Audit Logs · Read').setChecked(true);
  await panel.getByRole('button', { name: 'Discard changes' }).click();
  assert.equal(await panel.getByLabel('Audit Logs · Read').isChecked(), false);

  const before = await readWorkspace(server.baseUrl, admin);
  const original = before.roles.find((role) => role.roleSlug === 'marketing_manager');
  await panel.getByLabel('Role Name (EN) *').fill('Marketing Lead Fixture');
  const response = page.waitForResponse((res) => res.url().endsWith('/api/admin/workspace') && res.request().method() === 'POST');
  await panel.getByRole('button', { name: 'Save role changes' }).click();
  const saved = await response;
  assert.equal(saved.status(), 200);
  assert.deepEqual(saved.request().postDataJSON().moduleUpdates, []);
  const after = await readWorkspace(server.baseUrl, admin);
  assert.deepEqual(after.roles.find((role) => role.roleSlug === original.roleSlug), { ...original, nameEn: 'Marketing Lead Fixture' });
  assert.deepEqual(after.users, before.users);

  await region.getByRole('button', { name: 'Add staff' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create staff account' });
  await dialog.getByLabel(/Username/).fill('rbac_fixture');
  await dialog.getByLabel(/Email/).fill('rbac_fixture@example.test');
  await dialog.getByLabel('Display Name (BN) *').fill('পরীক্ষামূলক স্টাফ');
  await dialog.getByLabel('Display Name (EN)').fill('Fixture Staff');
  await dialog.getByRole('button', { name: 'Create User & Generate Temp Password' }).click();
  const credential = region.getByRole('complementary', { name: 'One-time temporary password' });
  await credential.waitFor();
  assert.equal(await credential.getByRole('link').count(), 0);
  await credential.getByRole('button', { name: 'Show password' }).click();
  await credential.getByRole('button', { name: 'Hide password' }).click();
  await credential.getByRole('button', { name: 'Dismiss' }).click();
  await credential.waitFor({ state: 'hidden' });

  await tabs.getByRole('tab', { name: 'Staff directory' }).click();
  panel = region.getByRole('tabpanel');
  await panel.getByLabel('Search users').fill('@rbac_fixture');
  assert.equal(await panel.getByRole('listitem').count(), 1);
  await panel.getByRole('button', { name: 'Manage account @rbac_fixture' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reset password', exact: true }).click();
  await page.getByRole('dialog', { name: 'Reset password for @rbac_fixture' }).getByRole('button', { name: 'Cancel' }).click();
  await credential.waitFor({ state: 'hidden' });

  await page.setViewportSize({ width: 360, height: 800 });
  for (const name of ['Staff directory', 'Role matrix', 'Audit log', 'My security']) {
    await tabs.getByRole('tab', { name }).click();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), name);
    const results = await new AxeBuilder({ page }).include('section[aria-labelledby="rbac-title"]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    assert.deepEqual(results.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) })), [], name);
  }
  assert.deepEqual(errors, []);

  const personal = await open(staff, 'bn', { width: 360, height: 800 });
  const own = personal.page.getByRole('region', { name: 'নিজের অ্যাকাউন্ট ও নিরাপত্তা' });
  await own.waitFor();
  assert.equal(await own.getByRole('tablist').count(), 0);
  assert.equal(await own.getByRole('button', { name: /স্টাফ যোগ করুন/ }).count(), 0);
  await own.getByText(/সাপ্লাই ও প্যাকেজিং ম্যানেজার/).first().waitFor();
  assert.deepEqual(personal.errors, []);
});