import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { adminRequest, createStaffSession, loginAdmin, startDisposableServer } from './admin-test-helpers.mjs';

test('Executive intelligence: real fixture session, evidence actions, responsive and accessibility matrix', { timeout: 270_000 }, async t => {
  const server = await startDisposableServer({ label: 'executive-browser' });
  t.after(() => server.stop());
  const base = server.baseUrl;
  const owner = await loginAdmin(base);
  const market = await createStaffSession(base, owner);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const expense = await adminRequest(base, owner, 'POST', '/api/admin/workspace', { operation: 'add_expense_or_ad', category: 'office_ops', sourceChannel: 'general', campaignName: 'Chart fixture', amountPoisha: 50567, expenseDate: today, noteBn: 'Browser fixture only' });
  assert.equal(expense.status, 201, expense.text);
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined });
  t.after(() => browser.close());
  const errors = [];
  async function open(session, locale) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 920 }, reducedMotion: 'reduce', serviceWorkers: 'block', timezoneId: 'America/Los_Angeles' });
    await context.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
    await context.addInitScript(({ locale, base }) => {
      if (location.origin !== base) return;
      localStorage.setItem('bongoconsign-locale-v2', JSON.stringify({ state: { locale: 'bn', adminLocale: locale }, version: 0 }));
    }, { base, locale });
    await context.addCookies(session.cookie.split('; ').map(cookie => ({ name: cookie.slice(0, cookie.indexOf('=')), value: cookie.slice(cookie.indexOf('=') + 1), url: base })));
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${base}/admin`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('region', { name: /^(Dashboard|ড্যাশবোর্ড)$/ }).waitFor({ timeout: 90_000 });
    return { page, context };
  }
  const { page, context } = await open(owner, 'bn');
  const bn = page.getByRole('region', { name: 'ড্যাশবোর্ড', exact: true });
  await bn.getByRole('heading', { name: 'বিক্রি বনাম নথিভুক্ত খরচ' }).waitFor();
  await page.getByRole('button', { name: /^Switch admin language to English:/ }).click();
  const center = page.getByRole('region', { name: 'Dashboard', exact: true });
  assert.equal(await page.getByRole('button', { name: 'Executive intelligence', exact: true }).count(), 0);
  const chart = center.locator('.recharts-surface').first();
  await chart.waitFor();
  const checkWidth = async width => {
    const bounds = await center.evaluate(el => ({ right: el.getBoundingClientRect().right, region: el.clientWidth, scroll: el.scrollWidth, document: document.documentElement.scrollWidth, viewport: document.documentElement.clientWidth,
      overflow: [...el.querySelectorAll('*')].filter(node => node.getBoundingClientRect().width > 0 && node.getBoundingClientRect().right > el.getBoundingClientRect().right + 1).slice(0, 8).map(node => ({ tag: node.tagName, class: node.className, width: node.getBoundingClientRect().width, text: node.textContent?.slice(0, 80) })) }));
    assert.ok(bounds.scroll <= bounds.region + 1 && bounds.document <= bounds.viewport + 1 && bounds.right <= bounds.viewport + 1, `${width}: ${JSON.stringify(bounds)}`);
  };
  for (const width of [360, 390, 768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await checkWidth(width);
    const box = await chart.boundingBox();
    assert.ok(box && box.width > 120 && box.width <= width);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({ path: process.env.DASHBOARD_SCREENSHOT || `${server.fixture}/dashboard.png`, fullPage: true });
  await center.getByLabel('Report period').selectOption('custom');
  await center.getByLabel('From', { exact: true }).fill(today);
  await center.getByLabel('To', { exact: true }).fill(today);
  await center.getByRole('button', { name: 'Apply range' }).click();
  await center.getByText('Last successful refresh', { exact: false }).waitFor();
  await center.getByRole('region', { name: 'Period indicators' }).getByRole('button', { name: 'Total orders', exact: true }).press('Enter');
  await page.getByText('Order placement range:', { exact: false }).waitFor();
  await page.getByRole('navigation', { name: /Admin ERP Sidebar/i }).getByRole('button', { name: 'Dashboard', exact: true }).click();
  await page.setViewportSize({ width: 360, height: 900 });
  for (const section of ['Overview', 'Executive briefing', 'Reconciliation', 'Alerts']) {
    await center.getByRole('button', { name: section, exact: true }).click();
    await center.getByText('Last successful refresh', { exact: false }).waitFor();
    await checkWidth(360);
    for (const theme of ['light', 'dark']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      // Theme tokens transition in the shared shell. Audit the settled theme, not
      // an intermediate frame (dark ink against a transitioning light surface).
      await page.waitForTimeout(500);
      const result = await new AxeBuilder({ page }).include('section[aria-label="Dashboard"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      assert.deepEqual(result.violations.map(v => ({ id: v.id, elements: v.nodes.map(n => ({ target: n.target, html: n.html, details: n.failureSummary })) })), [], `${section} ${theme}`);
    }
  }
  await center.getByRole('button', { name: 'Acknowledge', exact: true }).first().click();
  await center.getByText('Recorded in the audit log.').waitFor();
  await center.getByRole('button', { name: 'Reconciliation', exact: true }).click();
  await center.getByRole('button', { name: 'Capture snapshot' }).click();
  await center.getByText('Captured reconciliation', { exact: true }).waitFor();
  await center.getByLabel('Finding status').selectOption('unverified');
  await center.getByText('Findings shown:', { exact: false }).waitFor();
  assert.equal(await center.getByLabel('Finding status').inputValue(), 'unverified');

  const staff = await open(market, 'en');
  assert.equal(await staff.page.getByRole('region', { name: 'Period indicators' }).count(), 0);
  assert.equal(await staff.page.getByRole('button', { name: 'Executive intelligence', exact: true }).count(), 0);
  assert.deepEqual(errors, []);
  await Promise.all([staff.context.close(), context.close()]);
});