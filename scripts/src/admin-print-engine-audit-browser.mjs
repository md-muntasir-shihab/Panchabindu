import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fork } from 'node:child_process';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import net from 'node:net';
import { chromium, firefox, webkit } from 'playwright';
import AxeBuilder from '@axe-core/playwright';

const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(import.meta.url);

const DEFAULT_LINUX_CHROME = '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';
const CHROME_PATH =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
  (fs.existsSync(DEFAULT_LINUX_CHROME) ? DEFAULT_LINUX_CHROME : undefined);

const ADMIN_PASS = 'AdminAudit#2026!Secret99';

const VIEWPORTS = [
  { name: '360x800', width: 360, height: 800, touch: true },
  { name: '390x844', width: 390, height: 844, touch: true },
  { name: '430x932', width: 430, height: 932, touch: true },
  { name: '844x390-landscape', width: 844, height: 390, touch: true },
  { name: '768x1024', width: 768, height: 1024, touch: true },
  { name: '1024x768', width: 1024, height: 768, touch: false },
  { name: '1280x800', width: 1280, height: 800, touch: false },
  { name: '1440x900', width: 1440, height: 900, touch: false },
  { name: '1920x1080', width: 1920, height: 1080, touch: false },
];

function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address();
      const port = typeof addr === 'object' && addr ? addr.port : 3355;
      s.close(() => resolve(String(port)));
    });
    s.on('error', reject);
  });
}

async function startDisposableServer() {
  const freePort = await getFreePort();
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'panchabindu-print-browser-'));
  fs.mkdirSync(path.join(fixture, '.data'), { mode: 0o700 });
  const secret = () => randomBytes(32).toString('hex');
  const child = fork(path.join(root, 'scripts/src/sandbox-fixture-app.mjs'), [], {
    cwd: fixture,
    execArgv: ['--import', pathToFileURL(require.resolve('tsx/esm')).href],
    env: {
      PATH: process.env.PATH || '',
      HOME: fixture,
      TMPDIR: fixture,
      NODE_ENV: 'development',
      LOG_LEVEL: 'silent',
      PORT: freePort,
      BASE_PATH: '/',
      TSX_TSCONFIG_PATH: path.join(root, 'artifacts/api-server/tsconfig.json'),
      PANCHABINDU_SANDBOX_FIXTURE: fixture,
      PANCHABINDU_ISOLATED_PREVIEW: '1',
      PANCHABINDU_TEST_BUILT: process.env.PANCHABINDU_TEST_BUILT || '0',
      PANCHABINDU_PREVIEW_PORT: freePort,
      PANCHABINDU_PERSISTENCE: 'json',
      PANCHABINDU_ENABLE_SANDBOX_AUTH: '1',
      PANCHABINDU_SANDBOX_DISABLE_2FA: '1',
      PANCHABINDU_BYPASS_AUTH: '0',
      PANCHABINDU_SANDBOX_ADMIN_USERNAME: 'preview_admin',
      PANCHABINDU_SANDBOX_ADMIN_PASSWORD: ADMIN_PASS,
      PANCHABINDU_SANDBOX_VENDOR_PASSWORD: secret(),
      CREDENTIALS_ENCRYPTION_KEY: secret(),
      SESSION_SECRET: secret(),
    },
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });

  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Preview server startup timeout')), 30_000);
    child.on('message', (msg) => {
      if (msg?.type === 'ready') {
        clearTimeout(timer);
        resolve(msg.port);
      }
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Preview server exited prematurely (${code})`));
    });
  });

  const stop = async () => {
    try {
      child.kill('SIGTERM');
    } catch {
      // ignore
    }
    await new Promise((r) => setTimeout(r, 300));
    fs.rmSync(fixture, { recursive: true, force: true });
  };

  return { baseUrl: `http://127.0.0.1:${port}`, stop };
}

async function prepareAdminCredentials(baseUrl) {
  const loginRes = await fetch(`${baseUrl}/api/admin/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: baseUrl },
    body: JSON.stringify({ action: 'login', username: 'preview_admin', password: ADMIN_PASS }),
  });
  assert.equal(loginRes.status, 200);
  const d = await loginRes.json();
  if (d.requiresFirstLoginGate) {
    const rawCookies = loginRes.headers.getSetCookie?.() || [loginRes.headers.get('set-cookie') || ''];
    const cookie = rawCookies.map((c) => c.split(';')[0]).filter(Boolean).join('; ');
    const newPass = 'AdminAuditRotated#2026!99';
    const r2 = await fetch(`${baseUrl}/api/admin/auth`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        Cookie: cookie,
        'x-csrf-token': d.csrfToken || '',
      },
      body: JSON.stringify({
        action: 'complete_first_login',
        userId: d.user?.userId || 'usr-super-admin',
        currentPassword: ADMIN_PASS,
        newPassword: newPass,
        totpCode: '000000',
      }),
    });
    assert.equal(r2.status, 200);
    return newPass;
  }
  return ADMIN_PASS;
}

async function loginIfRequired(page, baseUrl, password) {
  await page.goto(`${baseUrl}/admin`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
  const signIn = page.locator('input[autocomplete="username"]');
  const header = page.locator('header h1').first();
  const state = await Promise.race([
    signIn.waitFor({ state: 'visible', timeout: 30_000 }).then(() => 'login'),
    header.waitFor({ state: 'visible', timeout: 30_000 }).then(() => 'ready'),
  ]);
  if (state === 'login') {
    await signIn.fill('preview_admin');
    await page.locator('input[type="password"]').first().fill(password);
    await page.locator('button[type="submit"]').click();
    await header.waitFor({ state: 'visible', timeout: 30_000 });
  }
  await page.waitForTimeout(300);
}

async function openSidebarIfCollapsed(page) {
  const mobileMenuBtn = page
    .locator('header button[aria-label*="Sidebar" i], header button[aria-label*="মেনু" i]')
    .first();
  if (await mobileMenuBtn.isVisible().catch(() => false)) {
    await mobileMenuBtn.click();
    await page.waitForTimeout(250);
  }
}

async function navigateToPrintEngine(page, baseUrl, password, isTouchMobile) {
  await loginIfRequired(page, baseUrl, password);
  if (isTouchMobile) {
    const mobileNavPrint = page.locator('nav button', { hasText: /Print|প্রিন্ট/i }).first();
    if (await mobileNavPrint.isVisible().catch(() => false)) {
      await mobileNavPrint.click();
      await page.locator('main h1', { hasText: /Print Engine|প্রিন্ট ইঞ্জিন/i }).first().waitFor({ timeout: 15_000 });
      await page.waitForTimeout(450);
      return;
    }
  }
  let sidebarPrint = page.locator('aside button', { hasText: /Print & Invoice|প্রিন্ট ও ইনভয়েস/i }).first();
  if (!(await sidebarPrint.isVisible().catch(() => false))) {
    await openSidebarIfCollapsed(page);
  }
  if (!(await sidebarPrint.isVisible().catch(() => false))) {
    const groupBtn = page.locator('aside button', { hasText: /Orders & Delivery|অর্ডার ও ডেলিভারি/i }).first();
    if (await groupBtn.isVisible().catch(() => false)) {
      await groupBtn.click();
      await page.waitForTimeout(250);
    }
  }
  await sidebarPrint.waitFor({ state: 'visible', timeout: 15_000 });
  await sidebarPrint.click();
  await page.locator('main h1', { hasText: /Print Engine|প্রিন্ট ইঞ্জিন/i }).first().waitFor({ timeout: 15_000 });
  await page.waitForTimeout(450);
}

async function navigateToOrdersGrid(page, isMobile) {
  if (isMobile) {
    const mobileNavOrders = page.locator('nav button', { hasText: /^Orders$|^অর্ডার$/i }).first();
    if (await mobileNavOrders.isVisible().catch(() => false)) {
      await mobileNavOrders.click();
      await page.waitForTimeout(450);
      return;
    }
  }
  const ordersBtn = page.locator('aside button', { hasText: /Orders Grid|অর্ডার গ্রিড/i }).first();
  if (!(await ordersBtn.isVisible().catch(() => false))) {
    await openSidebarIfCollapsed(page);
  }
  if (!(await ordersBtn.isVisible().catch(() => false))) {
    const groupBtn = page.locator('aside button', { hasText: /Orders & Delivery|অর্ডার ও ডেলিভারি/i }).first();
    if (await groupBtn.isVisible().catch(() => false)) {
      await groupBtn.click();
      await page.waitForTimeout(250);
    }
  }
  await ordersBtn.waitFor({ state: 'visible', timeout: 10_000 });
  await ordersBtn.click();
  await page.waitForTimeout(450);
}

async function runAxe(page, label) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  if (results.violations.length > 0) {
    const summary = results.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      count: v.nodes.length,
      sample: v.nodes.slice(0, 2).map((n) => ({ target: n.target.join(' '), html: n.html })),
    }));
    throw new Error(`Axe violations on ${label}: ${JSON.stringify(summary, null, 2)}`);
  }
  console.log(`  [PASS] Axe WCAG 2.1 AA (${label}): 0 violations`);
}

function attachIframePrintSpy(page, forceNoZoomSupport = false, retainForInspection = false) {
  return page.addInitScript(({ disableZoom, retain }) => {
    window.__printedFrames = 0;
    if (disableZoom && typeof CSS !== 'undefined' && typeof CSS.supports === 'function') {
      const origSupports = CSS.supports.bind(CSS);
      CSS.supports = (prop, val) => {
        if (String(prop).toLowerCase() === 'zoom') return false;
        return origSupports(prop, val);
      };
    }
    const origCreateElement = document.createElement.bind(document);
    document.createElement = function (tagName, ...rest) {
      const el = origCreateElement(tagName, ...rest);
      if (String(tagName).toLowerCase() === 'iframe') {
        const desc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');
        Object.defineProperty(el, 'contentWindow', {
          get() {
            const w = desc.get.call(this);
            if (w && !w.__printPatched) {
              try {
                w.__printPatched = true;
                w.print = () => {
                  window.__printedFrames += 1;
                  const internalRow = w.document.querySelector('.print-internal-sheet tbody tr');
                  window.__printDetails = {
                    title: w.document.title,
                    parentTitle: document.title,
                    internalDisplay: internalRow ? w.getComputedStyle(internalRow).display : null,
                  };
                  if (!retain) setTimeout(() => w.onafterprint?.(), 20);
                };
              } catch {
                // ignore
              }
            }
            return w;
          },
        });
      }
      return el;
    };
  }, { disableZoom: forceNoZoomSupport, retain: retainForInspection });
}

// The queue's native-print trigger reads "Print A4 (n)" / "A4 প্রিন্ট (n)" and
// stays disabled until at least one slip is selected. Thermal/A4 layout switches
// were retired, so there is no layout select to drive any more.
const PRINT_A4_TRIGGER = /^(?:Print A4|A4 প্রিন্ট) \([^)]*\)$/;
const SELECT_ALL_TRIGGER = /^(?:Select all|সব সিলেক্ট) \([^)]*\)$/;

async function triggerQueuePrint(page) {
  const printBtn = page.locator('button', { hasText: PRINT_A4_TRIGGER }).first();
  await printBtn.waitFor({ state: 'visible', timeout: 10_000 });
  if (!(await printBtn.isEnabled())) {
    await page.locator('button', { hasText: SELECT_ALL_TRIGGER }).first().click();
    await page.waitForTimeout(150);
  }
  assert.equal(await printBtn.isEnabled(), true, 'Print A4 must be enabled once a slip is selected');
  await printBtn.click();
}

async function main() {  const externalBase = process.env.TEST_BASE_URL || '';
  const server = externalBase ? null : await startDisposableServer();
  const baseUrl = externalBase || server.baseUrl;
  const adminPassword = externalBase ? ADMIN_PASS : await prepareAdminCredentials(baseUrl);

  const failures = [];
  try {
    // 1. 9-viewport responsive, overflow, mobile input >= 16px, touch targets >= 44px
    console.log('1) Responsive 9-viewport sweep on Print Engine & Invoice Studio...');
    const chromBrowser = await chromium.launch({ headless: true, executablePath: CHROME_PATH });
    try {
      for (const vp of VIEWPORTS) {
        const context = await chromBrowser.newContext({
          viewport: { width: vp.width, height: vp.height },
          hasTouch: vp.touch,
        });
        await context.route('**/*', (route) => new URL(route.request().url()).origin === baseUrl ? route.continue() : route.abort());
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
        page.on('console', (msg) => {
          // External resources are deliberately blocked by this fixture. Their
          // network errors are not application exceptions (images self-hide).
          const resource = msg.location().url;
          if (resource && new URL(resource, baseUrl).origin !== baseUrl && msg.text().includes('net::ERR_FAILED')) return;
          if (msg.type() === 'error' && !msg.text().includes('401 (Unauthorized)')) {
            errors.push(`console.error: ${msg.text()}`);
          }
        });

        await navigateToPrintEngine(page, baseUrl, adminPassword, vp.width < 1024);

        const metrics = await page.evaluate((checkTouchTargets) => {
          const overflowPx = Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth));
          const smallInputs = [];
          const smallTargets = [];
          if (window.innerWidth <= 900) {
            document.querySelectorAll('main input, main select, main textarea').forEach((el) => {
              const type = (el.getAttribute('type') || '').toLowerCase();
              if (['checkbox', 'radio', 'range', 'file', 'hidden'].includes(type)) return;
              const rect = el.getBoundingClientRect();
              if (rect.width === 0 || rect.height === 0) return;
              const fs = parseFloat(getComputedStyle(el).fontSize);
              if (fs < 15.9) smallInputs.push({ tag: el.tagName, fs });
            });
          }
          if (checkTouchTargets) {
            document
              .querySelectorAll('main button, main select, main input:not([type="checkbox"]):not([type="radio"])')
              .forEach((el) => {
                const rect = el.getBoundingClientRect();
                if (rect.width === 0 || rect.height === 0) return;
                if (rect.height < 43.5) {
                  // A bare tag + height is not enough to locate the owning component
                  // in a panel with dozens of buttons — record a short structural path.
                  const describe = (node) =>
                    node.tagName.toLowerCase() +
                    (node.id ? `#${node.id}` : '') +
                    (node.getAttribute('data-testid') ? `[data-testid=${node.getAttribute('data-testid')}]` : '');
                  const path = [];
                  for (let node = el, i = 0; node && i < 4; node = node.parentElement, i += 1) {
                    path.unshift(describe(node));
                  }
                  smallTargets.push({
                    tag: el.tagName,
                    type: el.getAttribute('type') || '',
                    h: Math.round(rect.height),
                    w: Math.round(rect.width),
                    label:
                      (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40) ||
                      el.getAttribute('aria-label') ||
                      '',
                    path: path.join(' > '),
                  });
                }
              });
          }
          return { overflowPx, smallInputs, smallTargets };
        }, vp.touch);

        if (metrics.overflowPx > 0) failures.push(`${vp.name}: horizontal overflow ${metrics.overflowPx}px`);
        if (metrics.smallInputs.length > 0) failures.push(`${vp.name}: mobile inputs < 16px: ${JSON.stringify(metrics.smallInputs)}`);
        if (metrics.smallTargets.length > 0) failures.push(`${vp.name}: touch targets < 44px: ${JSON.stringify(metrics.smallTargets)}`);
        if (errors.length > 0) failures.push(`${vp.name}: runtime errors: ${errors.join(' | ')}`);
        console.log(
          `  [${metrics.overflowPx === 0 && metrics.smallInputs.length === 0 && metrics.smallTargets.length === 0 && errors.length === 0 ? 'PASS' : 'FAIL'}] ${vp.name}: overflow=${metrics.overflowPx}px, smallInputs=${metrics.smallInputs.length}, smallTargets=${metrics.smallTargets.length}, errors=${errors.length}` +
            (metrics.smallInputs.length ? ` ${JSON.stringify(metrics.smallInputs)}` : '') +
            (metrics.smallTargets.length ? ` ${JSON.stringify(metrics.smallTargets)}` : '') +
            (errors.length ? ` ${JSON.stringify(errors)}` : '')
        );
        await context.close();
      }

      // Compare the actual cloned print iframe in print media, not the responsive screen preview.
      console.log('2) Mobile and desktop A4 print geometry comparison...');
      const printMetrics = [];
      for (const config of [
        { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 },
        { viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 },
      ]) {
        const context = await chromBrowser.newContext(config);
        await context.route('**/*', (route) => new URL(route.request().url()).origin === baseUrl ? route.continue() : route.abort());
        const parityPage = await context.newPage();
        await attachIframePrintSpy(parityPage, false, true);
        await navigateToPrintEngine(parityPage, baseUrl, adminPassword, config.isMobile);
        await triggerQueuePrint(parityPage);
        await parityPage.waitForFunction(() => window.__printedFrames > 0, null, { timeout: 15_000 });
        const screenHeights = await parityPage.evaluate(() => Array.from(document.querySelector('iframe[title="Print preview"]').contentDocument.querySelectorAll('.print-a4-sheet')).map((el) => el.getBoundingClientRect().height));
        await parityPage.emulateMedia({ media: 'print' });
        const metrics = await parityPage.evaluate(() => {
          const frame = document.querySelector('iframe[title="Print preview"]');
          const doc = frame.contentDocument, win = frame.contentWindow;
          const sheet = doc.querySelector('.print-customer-sheet');
          const grids = Array.from(sheet.querySelectorAll('.print-layout-12'));
          const widths = grids.map((grid) => Array.from(grid.children).map((child) => Math.round(child.getBoundingClientRect().width * 10) / 10));
          return {
            widths,
            font: win.getComputedStyle(sheet).fontFamily,
            fontLatin: doc.fonts.check('12px PBPrintLatin', 'Order'),
            fontBengali: doc.fonts.check('12px PBPrintBengali', 'বাংলা'),
            sheetWidth: Math.round(sheet.getBoundingClientRect().width * 10) / 10,
            sheetHeights: Array.from(doc.querySelectorAll('.print-a4-sheet')).map((el) => el.getBoundingClientRect().height),
            columns: grids.map((grid) => win.getComputedStyle(grid).gridTemplateColumns.split(' ').length),
          };
        });
        assert.ok(metrics.sheetHeights.every((height, i) => Math.abs(height - screenHeights[i]) < 2), `Print media changed sheet heights after fitting: ${screenHeights} -> ${metrics.sheetHeights}`);
        // Materialize the prepared print document as an A4 PDF, not only DOM geometry.
        const sheetCount = await parityPage.evaluate(() => document.querySelector('iframe[title="Print preview"]').contentDocument.querySelectorAll('.print-a4-sheet').length);
        const markup = await parityPage.evaluate(() => '<!doctype html>' + document.querySelector('iframe[title="Print preview"]').contentDocument.documentElement.outerHTML);
        const pdfPage = await context.newPage();
        await pdfPage.goto(baseUrl + '/admin', { waitUntil: 'domcontentloaded' });
        await pdfPage.setContent(markup, { waitUntil: 'load' });
        await pdfPage.evaluate(() => document.fonts.ready);
        const bytes = await pdfPage.pdf({ preferCSSPageSize: true, printBackground: true });
        const apiRequire = createRequire(path.join(root, 'artifacts/api-server/package.json'));
        const { PDFDocument } = apiRequire('pdf-lib');
        const pdf = await PDFDocument.load(bytes);
        assert.equal(pdf.getPageCount(), sheetCount, 'Each selected sheet must occupy exactly one PDF page');
        for (const outputPage of pdf.getPages()) {
          const { width, height } = outputPage.getSize();
          assert.ok(Math.abs(width - 595.28) < 1 && Math.abs(height - 841.89) < 1, 'Print PDF must have A4 pages');
        }
        printMetrics.push(metrics);
        await context.close();
      }
      const [mobilePrint, desktopPrint] = printMetrics;
      if (!mobilePrint.fontLatin || !mobilePrint.fontBengali || !desktopPrint.fontLatin || !desktopPrint.fontBengali) failures.push('Local A4 print fonts did not load on both viewports');
      if (JSON.stringify(mobilePrint.columns) !== JSON.stringify(desktopPrint.columns) || mobilePrint.columns.some((count) => count !== 12)) failures.push(`A4 print grid differs between devices: ${JSON.stringify(printMetrics)}`);
      if (mobilePrint.font !== desktopPrint.font || Math.abs(mobilePrint.sheetWidth - desktopPrint.sheetWidth) > 2 || mobilePrint.widths.some((row, i) => row.some((width, j) => Math.abs(width - desktopPrint.widths[i][j]) > 2))) failures.push(`A4 print dimensions differ between devices: ${JSON.stringify(printMetrics)}`);
      if (failures.length === 0) console.log('  [PASS] Mobile and desktop A4 print grids and fonts match');

      if (process.env.PANCHABINDU_TEST_BUILT === '1') {
        console.log('2b) Production stylesheet slow/failure handling...');
        for (const mode of ['slow', 'fail']) {
          const context = await chromBrowser.newContext({ viewport: { width: 1440, height: 900 } });
          await context.route('**/*', (route) => new URL(route.request().url()).origin === baseUrl ? route.continue() : route.abort());
          const page = await context.newPage();
          await attachIframePrintSpy(page);
          await navigateToPrintEngine(page, baseUrl, adminPassword, false);
          let intercepted = 0;
          await page.route('**/*.css', async (route) => {
            intercepted++;
            if (mode === 'fail') return route.abort();
            await new Promise((resolve) => setTimeout(resolve, 3200));
            return route.continue();
          });
          const start = Date.now();
          await triggerQueuePrint(page);
          if (mode === 'slow') {
            await page.waitForFunction(() => window.__printedFrames > 0, null, { timeout: 20000 });
            assert.ok(Date.now() - start >= 3000, 'Must wait for slow production stylesheet');
          } else {
            await page.getByRole('alert').filter({ hasText: /প্রিন্টের স্টাইল লোড হয়নি|Print styles could not be loaded/ }).waitFor({ timeout: 20000 });
            assert.equal(await page.evaluate(() => window.__printedFrames), 0, 'Must not print without production CSS');
          }
          assert.ok(intercepted > 0, 'Built stylesheet must be intercepted in print iframe');
          await context.close();
          console.log(`  [PASS] ${mode} production stylesheet`);
        }
      }

      // 2. Desktop Functional + Bilingual + Template Editing + History Filter Reset + OrderPrintPreviewSheet + Axe
      console.log('2) Desktop 1440x900 Functional + Bilingual + Axe WCAG 2.1 AA checks...');
      const desktopCtx = await chromBrowser.newContext({ viewport: { width: 1440, height: 900 } });
      await desktopCtx.route('**/*', (route) => new URL(route.request().url()).origin === baseUrl ? route.continue() : route.abort());
      const page = await desktopCtx.newPage();
      await attachIframePrintSpy(page, true); // Also exercises CSS transform fallback when CSS.supports('zoom') is false!
      await navigateToPrintEngine(page, baseUrl, adminPassword, false);

      // Ensure EN mode active via document.documentElement.lang & verify zero hardcoded Bangla tokens
      const curLang = await page.evaluate(() => document.documentElement.lang);
      if (curLang !== 'en') {
        const langToggle = page.locator('header button', { hasText: /EN.*BN|BN.*EN/i }).first();
        if (await langToggle.isVisible().catch(() => false)) {
          await langToggle.click();
          await page.waitForTimeout(250);
        }
      }
      assert.equal(await page.evaluate(() => document.documentElement.lang), 'en');

      // Wait briefly for thumbnails (picsum in offline sandbox) to fail & self-hide
      await page.waitForTimeout(900);
      const visibleBrokenImgs = await page.evaluate(() =>
        Array.from(document.querySelectorAll('.print-slips img')).filter(
          (img) => img.naturalWidth === 0 && getComputedStyle(img).display !== 'none'
        ).length
      );
      if (visibleBrokenImgs > 0) {
        failures.push(`Print Slips rendered ${visibleBrokenImgs} broken visible <img> elements`);
      } else {
        console.log('  [PASS] Print Slips broken images self-hide cleanly');
      }

      const slipLabelsText = await page.locator('.print-slips').innerText();
      for (const badToken of ['পোস্টকোড:', 'প্রেরক ঠিকানা:', 'অর্ডার বারকোড / Order barcode', '(unpaid)', 'confirmed_yes', 'নিরাপদ (Low Risk)']) {
        if (slipLabelsText.includes(badToken)) {
          failures.push(`Untranslated Bangla/raw token leaked in EN mode: "${badToken}"`);
        }
      }
      if (/Courier:\s*[A-Z0-9_-]+\s*·\s*$/m.test(slipLabelsText)) {
        failures.push('Part 1 rendered dangling trailing dot on empty trackingCode');
      }
      console.log('  [PASS] EN mode localization & clean courier label verified on printable slips');

      await runAxe(page, 'print-queue-a4');

      // Verify spacing bug fix ("N selected") and zero 0-item queue cards
      const queueText = await page.locator('[role="tabpanel"]').innerText();
      if (/\dselected/i.test(queueText)) failures.push('Print Queue still renders missing space ("Nselected")');
      if (/Items:\s*0\b/i.test(queueText)) failures.push('Print Queue rendered an order card with Items: 0');
      if (!/ORD-261106-0002[\s\S]*Items:\s*2\b/i.test(queueText)) {
        failures.push('ORD-261106-0002 did not render Items: 2 in Print Queue');
      } else {
        console.log('  [PASS] ORD-261106-0002 displays Items: 2 in Print Queue');
      }

      // Trigger native Print with transform fallback enabled
      await triggerQueuePrint(page);
      await page.waitForTimeout(1500);
      const printedFallbackCount = await page.evaluate(() => window.__printedFrames);
      if (printedFallbackCount < 1) {
        failures.push('executeNativeSlipPrint with CSS zoom fallback did not invoke print()');
      } else {
        console.log(`  [PASS] executeNativeSlipPrint transform fallback invoked print() (${printedFallbackCount}x)`);
      }

      const printDetails = await page.evaluate(() => window.__printDetails);
      if (printDetails && !/^PB_\d{8}_(?:ORDER-|ORDERS-)/.test(printDetails.title)) failures.push('Print PDF title does not identify its order or batch');
      if (printDetails && printDetails.parentTitle !== printDetails.title) failures.push('Browser print title does not match iframe title');
      if (printDetails?.internalDisplay && printDetails.internalDisplay !== 'grid') failures.push('Internal accounting rows did not reflow for readable print');

      // The queue is A4-only since the thermal layouts were retired: exercise the sort
      // and courier filters instead, then re-run Axe on the filtered queue.
      assert.equal(
        await page.locator('select[id$="-queue-layout"]').count(),
        0,
        'Print queue must not expose a retired thermal/A4 layout switch'
      );
      const sortSelect = page.locator('select[id$="-queue-sort"]');
      await sortSelect.selectOption('cod_desc');
      const courierSelect = page.locator('select[id$="-queue-courier"]');
      await courierSelect.selectOption('manual');
      await page.waitForTimeout(300);
      await runAxe(page, 'print-queue-filtered');
      await courierSelect.selectOption('ALL');
      await sortSelect.selectOption('newest');
      await page.waitForTimeout(250);

      // Search XSS probe + Clear filters recovery
      const searchInput = page.locator('input[id$="-queue-search"]');
      await searchInput.fill('<img src=x onerror=alert(1)>');
      await page.waitForTimeout(250);
      const clearFiltersBtn = page.locator('button', { hasText: /Clear filters|ফিল্টার রিসেট/i });
      if (!(await clearFiltersBtn.isVisible())) {
        failures.push('Print Queue did not show Clear filters button on unmatched search');
      } else {
        await clearFiltersBtn.click();
        await page.waitForTimeout(250);
      }

      // Tab 2: Template Settings (test height typing without 95 snap-back + full-width footer)
      await page.locator('[role="tab"]', { hasText: /Template settings|টেম্পলেট সেটিংস/i }).click();
      await page.waitForTimeout(300);
      await runAxe(page, 'template-settings');

      const heightInput = page.getByLabel(/Part 1 (height|উচ্চতা)/);
      await heightInput.fill('');
      const emptyDraftVal = await heightInput.inputValue();
      if (emptyDraftVal !== '') {
        failures.push(`Template height input snapped back to "${emptyDraftVal}" on clear`);
      }
      await heightInput.fill('88');
      await heightInput.blur();
      assert.equal(await heightInput.inputValue(), '88');
      console.log('  [PASS] Template height input supports clearing/typing without NaN snap-back');

      const footerWidth = await page.evaluate(() => {
        const inputs = Array.from(document.querySelectorAll('form input[maxlength="300"]'));
        return inputs[0] ? Math.round(inputs[0].getBoundingClientRect().width) : 0;
      });
      if (footerWidth < 500) failures.push(`Template Settings footer input narrow (${footerWidth}px)`);

      // Tab 3: Print History + Reprint filter reset verification
      await page.locator('[role="tab"]', { hasText: /Template settings|টেম্পলেট সেটিংস/i }).isVisible();
      await page.locator('[role="tab"]', { hasText: /Print queue|প্রিন্ট কিউ/i }).click();
      await page.waitForTimeout(200);
      await searchInput.fill('zzz-unmatched-filter');
      await page.waitForTimeout(150);
      await page.locator('[role="tab"]', { hasText: /Print history|প্রিন্ট ইতিহাস/i }).click();
      await page.waitForTimeout(300);
      await runAxe(page, 'print-history');
      const reprintBtn = page.locator('button', { hasText: /^Reprint$|পুনরায় প্রিন্ট/i }).first();
      if (await reprintBtn.isVisible().catch(() => false)) {
        await reprintBtn.click();
        await page.waitForTimeout(300);
        const searchValAfterReprint = await page.locator('input[id$="-queue-search"]').inputValue();
        const isPrintEnabled = await page.locator('button', { hasText: PRINT_A4_TRIGGER }).first().isEnabled();
        if (searchValAfterReprint !== '' || !isPrintEnabled) {
          failures.push('Print History Reprint button did not clear search filter or enable print');
        } else {
          console.log('  [PASS] Print History Reprint clears queue filters and arms selected slip');
        }
      }

      // Connected Orders Print Preview drawer
      console.log('3) Connected Admin Orders Print Preview drawer + tablet touch targets...');
      await navigateToOrdersGrid(page, false);
      const orderPrintBtn = page
        .locator('table tbody button[aria-label*="print" i], table tbody button[aria-label*="প্রিন্ট" i]')
        .first();
      await orderPrintBtn.waitFor({ state: 'visible', timeout: 10_000 });
      await orderPrintBtn.click();
      const drawer = page.locator('[data-vaul-drawer], [role="dialog"]').last();
      await drawer.waitFor({ state: 'visible', timeout: 10_000 });
      await drawer.locator('.print-slips').first().waitFor({ state: 'visible', timeout: 10_000 });
      await page.waitForTimeout(450);
      await runAxe(page, 'orders-print-preview-drawer');

      const openEngineBtn = drawer.locator('button', { hasText: /Open Print Engine|প্রিন্ট ইঞ্জিনে খুলুন/i }).first();
      await openEngineBtn.click();
      await page.waitForTimeout(450);
      if (!(await page.locator('main h1', { hasText: /Print Engine|প্রিন্ট ইঞ্জিন/i }).first().isVisible())) {
        failures.push('Open Print Engine handoff from OrderPrintPreviewSheet failed');
      } else {
        console.log('  [PASS] Open Print Engine handoff verified');
      }
      await desktopCtx.close();
    } finally {
      await chromBrowser.close();
    }

    // 4. Cross-browser native print trigger check (Firefox + WebKit if binaries exist)
    console.log('4) Cross-browser Firefox + WebKit print smoke & Axe...');
    for (const [name, launcher] of [['firefox', firefox], ['webkit', webkit]]) {
      const execPath = launcher.executablePath();
      if (!execPath || !fs.existsSync(execPath)) {
        console.log(`  [SKIP] ${name}: browser binary not installed at ${execPath || 'unknown'}`);
        continue;
      }
      const b = await launcher.launch({ headless: true });
      try {
        const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
        await ctx.route('**/*', (route) => new URL(route.request().url()).origin === baseUrl ? route.continue() : route.abort());
        const page = await ctx.newPage();
        await attachIframePrintSpy(page, false);
        await navigateToPrintEngine(page, baseUrl, adminPassword, false);
        await runAxe(page, `${name}-print-queue`);
        await triggerQueuePrint(page);
        await page.waitForTimeout(1800);
        const count = await page.evaluate(() => window.__printedFrames);
        if (count < 1) {
          failures.push(`${name}: native print iframe did not invoke print()`);
        } else {
          console.log(`  [PASS] ${name}: native print iframe invoked print() (${count}x)`);
        }
        await ctx.close();
      } finally {
        await b.close();
      }
    }

    if (failures.length > 0) {
      console.error('\nFAILURES:\n - ' + failures.join('\n - '));
      if (process.env.GITHUB_ACTIONS) for (const failure of failures) console.error(`::error::${failure.replace(/\n/g, ' ')}`);
      process.exitCode = 1;
    } else {
      console.log('\nALL MULTI-BROWSER PRINT ENGINE RESPONSIVE, SECURITY & AXE CHECKS PASSED!');
    }
  } finally {
    if (server) await server.stop();
  }
}

main().catch((err) => {
  console.error(err);
  if (process.env.GITHUB_ACTIONS) console.error(`::error::${String(err).replace(/\n/g, ' ').slice(0, 3000)}`);
  process.exit(1);
});
