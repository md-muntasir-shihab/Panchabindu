import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';

// No external TEST_BASE_URL: every write is to this launcher's disposable fixture.
const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(import.meta.url);
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'panchabindu-print-courier-browser-'));
const evidence = fs.mkdtempSync(path.join(os.tmpdir(), 'panchabindu-print-courier-evidence-'));
fs.mkdirSync(path.join(fixture, '.data'));
const secret = () => randomBytes(32).toString('hex');
const password = secret();
const child = fork(path.join(root, 'scripts/src/sandbox-fixture-app.mjs'), [], {
  cwd: fixture, execArgv: ['--import', pathToFileURL(require.resolve('tsx/esm')).href],
  env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: fixture, TMPDIR: fixture,
    NODE_ENV: 'development', LOG_LEVEL: 'silent', PORT: '3000', BASE_PATH: '/',
    TSX_TSCONFIG_PATH: path.join(root, 'artifacts/api-server/tsconfig.json'),
    PANCHABINDU_SANDBOX_FIXTURE: fixture, PANCHABINDU_ISOLATED_PREVIEW: '1',
    PANCHABINDU_PREVIEW_PORT: '0', PANCHABINDU_PERSISTENCE: 'json',
    PANCHABINDU_ENABLE_SANDBOX_AUTH: '1', PANCHABINDU_SANDBOX_DISABLE_2FA: '1',
    PANCHABINDU_BYPASS_AUTH: '0', PANCHABINDU_SANDBOX_ADMIN_USERNAME: 'preview_admin',
    PANCHABINDU_SANDBOX_ADMIN_PASSWORD: password, PANCHABINDU_SANDBOX_VENDOR_PASSWORD: secret(),
    CREDENTIALS_ENCRYPTION_KEY: secret(), SESSION_SECRET: secret() },
  stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
});
let browser;
const report = [];
try {
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Fixture startup timeout')), 45_000);
    child.on('message', (message) => { if (message?.type === 'ready') { clearTimeout(timer); resolve(message.port); } });
    child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`Fixture exited ${code}`)); });
  });
  const base = `http://127.0.0.1:${port}`;
  const login = await fetch(`${base}/api/admin/auth`, { method: 'POST',
    headers: { Origin: base, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'login', username: 'preview_admin', password }) });
  assert.equal(login.status, 200);
  const loginBody = await login.json();
  let sessionCookies = login.headers.getSetCookie();
  if (loginBody.requiresFirstLoginGate) {
    const complete = await fetch(`${base}/api/admin/auth`, { method: 'POST',
      headers: { Origin: base, 'Content-Type': 'application/json',
        Cookie: sessionCookies.map((value) => value.split(';')[0]).join('; '), 'x-csrf-token': loginBody.csrfToken },
      body: JSON.stringify({ action: 'complete_first_login', userId: loginBody.user.userId,
        currentPassword: password, newPassword: `Fixture#${secret()}!`, totpCode: '000000' }) });
    assert.equal(complete.status, 200);
    sessionCookies = complete.headers.getSetCookie();
  }
  const cookie = sessionCookies.map((value) => value.split(';')[0]).join('; ');
  const ws = await fetch(`${base}/api/admin/workspace`, { headers: { Cookie: cookie, Origin: base } });
  const snapshot = await ws.json();
  assert.ok(snapshot.authorized);
  const orderNos = snapshot.orders.map((order) => order.orderNo);
  assert.ok(orderNos.length >= 2);
  browser = await chromium.launch({ headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}) });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
  await context.route('**/*', (route) => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await context.addCookies(sessionCookies.map((value) => {
    const pair = value.split(';')[0]; const index = pair.indexOf('=');
    return { name: pair.slice(0, index), value: pair.slice(index + 1), url: base };
  }));
  await context.addInitScript(() => {
    window.__manifestHtml = '';
    window.__printCount = 0;
    const create = document.createElement.bind(document);
    document.createElement = function (tag, ...args) {
      const element = create(tag, ...args);
      if (tag.toLowerCase() === 'iframe') {
        const descriptor = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');
        Object.defineProperty(element, 'contentWindow', { get() {
          const win = descriptor.get.call(this);
          if (win) win.print = () => {
            window.__printCount++;
            window.__manifestHtml = win.document.documentElement.outerHTML;
            setTimeout(() => win.onafterprint?.(), 50);
          };
          return win;
        } });
      }
      return element;
    };
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${base}/admin`, { waitUntil: 'domcontentloaded' });
  await page.locator('aside').waitFor({ timeout: 60_000 });
  async function navigate(name) {
    await page.setViewportSize({ width: 1440, height: 900 });
    let button = page.locator('aside button').filter({ hasText: name }).first();
    if (!await button.isVisible()) {
      const group = page.locator('aside button').filter({ hasText: /Orders & Delivery|অর্ডার ও ডেলিভারি/ }).first();
      if (await group.isVisible()) await group.click();
    }
    await button.click();
  }
  async function check(label, axe = true) {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(overflow <= 1, `${label}: viewport overflow ${overflow}`);
    if (axe) {
      const result = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      assert.deepEqual(result.violations.map((v) => ({ id: v.id, targets: v.nodes.map((n) => n.target) })), [], `${label}: accessibility`);
    }
    report.push(`${label}: PASS`);
    console.log(report.at(-1));
  }
  await navigate(/Print & Invoice|প্রিন্ট ও ইনভয়েস/);
  await page.locator('.print-slips').first().waitFor();
  await page.getByRole('region', { name: /A–Z/ }).waitFor();
  assert.equal(await page.locator('input[type="radio"]').first().isChecked(), true);
  const search = page.locator('input[type="search"]').first();
  await search.fill(orderNos[0]);
  await page.waitForTimeout(150);
  const exportRequest = page.waitForRequest((request) => request.url().endsWith('/api/admin/print/bulk/stream'));
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /PDF ডাউনলোড|Download PDF/ }).click();
  const request = await exportRequest;
  assert.deepEqual(request.postDataJSON().orderNos, [orderNos[0]]);
  assert.equal(request.postDataJSON().copy, 'customer');
  const download = await downloadPromise;
  assert.match(download.suggestedFilename(), /\.pdf$/);
  await download.saveAs(path.join(evidence, 'customer-batch.pdf'));
  await search.fill('');
  for (const width of [360, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await check(`Print queue ${width}`, width === 360 || width === 1440);
    if (width === 1440) await page.screenshot({ path: path.join(evidence, 'print-studio.png'), fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('tab', { name: /টেম্পলেট|Template settings/ }).click();
  await check('Print template settings');
  await page.getByRole('tab', { name: /ইতিহাস|Print history/ }).click();
  await check('Print history');
  await navigate(/Courier & Rates|কুরিয়ার ও রেট/);
  await page.getByRole('button', { name: /কুরিয়ারের হিসাব|Courier accounts/, exact: true }).waitFor();
  await check('Courier accounts');
  await page.getByRole('button', { name: /জেলাভিত্তিক রেট|District rates/, exact: true }).click();
  const rates = page.locator('form').last();
  const district = rates.locator('select');
  const rateRecord = snapshot.districtRates.find((record) => record.districtId === Number(snapshot.districtRates.some((record) => record.districtId === 47) ? 47 : snapshot.districtRates[0].districtId));
  await rates.locator('input[type="number"]').first().fill('60.25');
  await page.getByRole('button', { name: /রেট সংরক্ষণ|Save rate/ }).click();
  await page.getByRole('status').filter({ hasText: /সফলভাবে আপডেট|updated/ }).waitFor();
  await page.waitForFunction(() => !document.querySelector('form button[type="submit"]')?.disabled);
  assert.equal(Number(await district.inputValue()), rateRecord.districtId);
  await check('District rate decimal save');
  await page.locator('button[aria-pressed]').filter({ hasText: /বাল্ক CSV|Bulk Courier CSV Export/ }).click();
  await page.getByRole('button', { name: /A4 ম্যানিফেস্ট/ }).waitFor();
  const csvSearch = page.locator('input[id$="-search-orders"]').first();
  if (await csvSearch.count()) {
    await csvSearch.fill(orderNos[0]);
    await page.waitForTimeout(150);
  }
  // Explicit opt-in is necessary if this known fixture lacks complete courier fields.
  const forceLabel = page.locator('label').filter({ hasText: 'Force Export All' });
  await forceLabel.locator('input').check();
  const manifestButton = page.getByRole('button', { name: /A4 ম্যানিফেস্ট/ });
  if (await manifestButton.isDisabled()) {
    if (await csvSearch.count()) await csvSearch.fill('');
  }
  const csvDownloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /ডাউনলোড \.CSV/ }).click();
  const csvDownload = await csvDownloadPromise;
  const csvPath = path.join(evidence, 'courier-scoped.csv');
  await csvDownload.saveAs(csvPath);
  const csv = fs.readFileSync(csvPath, 'utf8');
  assert.ok(csv.includes(orderNos[0]));
  assert.ok(!csv.includes(orderNos[1]), 'search-hidden order must not be exported');
  await page.getByRole('button', { name: `ঠিক করুন — কুরিয়ার তথ্য ${orderNos[0]}`, exact: true }).click();
  const editDialog = page.getByRole('dialog').last();
  await editDialog.waitFor();
  const privateNote = snapshot.orders.find((order) => order.orderNo === orderNos[0])?.internalStaffNote;
  const instruction = await editDialog.locator('input[id$="-fix-instruction"]').inputValue();
  if (privateNote) assert.notEqual(instruction, privateNote, 'private staff note must not seed courier instruction');
  await page.route(`${base}/api/admin/workspace`, async (route) => {
    if (route.request().method() === 'POST' && route.request().postDataJSON()?.operation === 'update_order_courier_meta') {
      return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ success: false, errorBn: 'Fixture save denied' }) });
    }
    return route.fallback();
  });
  await editDialog.getByRole('button', { name: /সংরক্ষণ|Save/ }).last().click();
  await editDialog.getByRole('alert').filter({ hasText: 'Fixture save denied' }).waitFor();
  assert.equal(await editDialog.isVisible(), true, 'rejected save keeps the draft open');
  await editDialog.getByRole('button', { name: 'বাতিল', exact: true }).click();
  await page.unroute(`${base}/api/admin/workspace`);
  await manifestButton.click();
  await page.waitForFunction(() => window.__printCount > 0);
  const manifestHtml = await page.evaluate(() => window.__manifestHtml);
  assert.match(manifestHtml, /কুরিয়ার হস্তান্তর ম্যানিফেস্ট/);
  assert.doesNotMatch(manifestHtml, /internalStaffNote|supplierCost|অভ্যন্তরীণ রিপোর্ট/);
  fs.writeFileSync(path.join(evidence, 'courier-manifest.html'), manifestHtml);
  const printPage = await context.newPage();
  await printPage.setViewportSize({ width: 794, height: 1123 });
  await printPage.setContent(manifestHtml, { waitUntil: 'domcontentloaded' });
  await printPage.screenshot({ path: path.join(evidence, 'courier-manifest.png'), fullPage: true });
  await printPage.pdf({ path: path.join(evidence, 'courier-manifest.pdf'), preferCSSPageSize: true, printBackground: true });
  await printPage.close();
  await check('Courier manifest and scoped export');
  for (const width of [360, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await check(`Courier CSV ${width}`, width === 360 || width === 1440);
    if (width === 1440) await page.screenshot({ path: path.join(evidence, 'courier-studio.png'), fullPage: true });
  }
  assert.deepEqual(errors, []);
  fs.writeFileSync(path.join(evidence, 'checks.json'), JSON.stringify(report, null, 2));
  console.log(`Evidence (sample data only): ${evidence}`);
} finally {
  await browser?.close();
  if (child.exitCode === null) { const exited = once(child, 'exit'); child.kill('SIGTERM'); await exited; }
  fs.rmSync(fixture, { recursive: true, force: true });
}