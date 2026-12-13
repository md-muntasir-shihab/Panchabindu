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

function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address();
      const port = typeof addr === 'object' && addr ? addr.port : 3299;
      s.close(() => resolve(String(port)));
    });
    s.on('error', reject);
  });
}

const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(import.meta.url);

const VIEWPORTS = [
  { name: 'mobile-360', width: 360, height: 800, touch: true },
  { name: 'mobile-390', width: 390, height: 844, touch: true },
  { name: 'mobile-430', width: 430, height: 932, touch: true },
  { name: 'mobile-landscape', width: 844, height: 390, touch: true },
  { name: 'tablet-768', width: 768, height: 1024, touch: true },
  { name: 'laptop-1024', width: 1024, height: 768, touch: false },
  { name: 'desktop-1280', width: 1280, height: 800, touch: false },
  { name: 'desktop-1440', width: 1440, height: 900, touch: false },
  { name: 'desktop-1920', width: 1920, height: 1080, touch: false },
];

const VENDOR_PASS = 'VendorAudit#2026!Secret99';
const VENDOR_ROTATED_PASS = 'VendorAuditRotated#2026!99';
const ADMIN_PASS = 'AdminAudit#2026!Secret99';
let activeVendorPass = VENDOR_PASS;

async function startDisposableServer() {
  const freePort = await getFreePort();
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'panchabindu-vendor-audit-'));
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
      PANCHABINDU_PREVIEW_PORT: freePort,
      PANCHABINDU_PERSISTENCE: 'json',
      PANCHABINDU_ENABLE_SANDBOX_AUTH: '1',
      PANCHABINDU_SANDBOX_DISABLE_2FA: '1',
      PANCHABINDU_BYPASS_AUTH: '0',
      PANCHABINDU_SANDBOX_ADMIN_USERNAME: 'preview_admin',
      PANCHABINDU_SANDBOX_ADMIN_PASSWORD: ADMIN_PASS,
      PANCHABINDU_SANDBOX_VENDOR_PASSWORD: VENDOR_PASS,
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

  return { baseUrl: `http://127.0.0.1:${port}`, stop, fixture };
}

async function loginVendor(page, baseUrl) {
  await page.goto(`${baseUrl}/vendor`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
  const signInHeading = page.locator('h1');
  await signInHeading.waitFor({ state: 'visible', timeout: 45_000 });
  await page.locator('input[autocomplete="username"]').waitFor({ state: 'visible', timeout: 15_000 });

  // Switch to EN first so selectors are predictable, then we test BN toggle too
  const langBtn = page.locator('button').filter({ hasText: /^English$/ }).first();
  if (await langBtn.isVisible().catch(() => false)) {
    await langBtn.click();
    await page.waitForTimeout(150);
  }

  await page.locator('input[autocomplete="username"]').fill('rupganj_vendor');
  await page.locator('input[autocomplete="current-password"]').fill(activeVendorPass);
  await page.locator('button[type="submit"]').click();

  const nav = page.locator('nav[aria-label*="Vendor" i], nav[aria-label*="ভেন্ডর" i]');
  const newPassInput = page.locator('input[autocomplete="new-password"]');
  const landed = await Promise.race([
    nav.waitFor({ state: 'visible', timeout: 20_000 }).then(() => 'nav'),
    newPassInput.waitFor({ state: 'visible', timeout: 20_000 }).then(() => 'enroll'),
  ]);
  if (landed === 'enroll') {
    await newPassInput.fill(VENDOR_ROTATED_PASS);
    await page.locator('button[type="submit"]').click();
    activeVendorPass = VENDOR_ROTATED_PASS;
    await nav.waitFor({ state: 'visible', timeout: 20_000 });
  }
  await page.waitForTimeout(400);
}

// Let entrance animations finish before measuring contrast: axe multiplies an
// element's effective opacity into the ratio, so a row that is still fading in
// reports false color-contrast failures. Bounded so infinite animations cannot hang.
async function settleAnimations(page) {
  await page.evaluate(
    () =>
      Promise.race([
        Promise.all(
          document.getAnimations().map((animation) => animation.finished.catch(() => undefined))
        ),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ])
  );
}

// axe-core preloads cross-origin stylesheets with an XHR to read their rules. The app's
// CSP (correctly) does not allow connect-src to fonts.googleapis.com, so every axe run
// logs one blocked fetch from axe's own injected script — a tooling artifact that is
// reported separately instead of being counted as an app console error.
const AXE_CSSOM_PRELOAD_CSP =
  /Connecting to 'https:\/\/fonts\.googleapis\.com\/[^']*' violates the following Content Security Policy directive: "connect-src/;
const axePages = new WeakSet();
let axePreloadNotices = 0;
const isAppConsoleError = (page, text) => {
  if (axePages.has(page) && AXE_CSSOM_PRELOAD_CSP.test(text)) {
    axePreloadNotices += 1;
    return false;
  }
  return true;
};

async function runAxe(page, label) {
  axePages.add(page);
  await settleAnimations(page);
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return {
    label,
    violations: results.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      count: v.nodes.length,
      targets: v.nodes.slice(0, 3).map((n) => n.target.join(' ')),
    })),
  };
}

async function inspectLayout(page, isMobileWidth) {
  return page.evaluate((mobile) => {
    const overflowX = document.documentElement.scrollWidth - window.innerWidth;
    const smallInputs = [];
    const smallTargets = [];
    document
      .querySelectorAll('input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="file"]), select, textarea')
      .forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const fs = parseFloat(getComputedStyle(el).fontSize);
          if (mobile && fs < 16) smallInputs.push({ tag: el.tagName, fs, name: el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('type') });
          if (rect.height < 43.5) smallTargets.push({ tag: el.tagName, h: Math.round(rect.height), label: el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.tagName });
        }
      });
    document.querySelectorAll('button, a[href], summary').forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && rect.height < 43.5) {
        smallTargets.push({ tag: el.tagName, h: Math.round(rect.height), label: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 40) });
      }
    });
    return { overflowX, smallInputs, smallTargets };
  }, isMobileWidth);
}

// Vendor portal information architecture: five header tabs, and the "Earnings" tab
// hosts three in-page sections (role="tab"). "Orders & Returns" and "Commission
// History" were standalone header tabs before the segmented switcher replaced the
// duplicate standalone tabs, so a header-nav lookup for them can never resolve.
const HEADER_TABS = ['Dashboard', 'Products & History', 'Earnings', 'Support', 'Profile'];
const EARNINGS_SECTIONS = ['Escrow & Payouts', 'Orders & Returns', 'Commission History'];
const tab = (name) => ({ kind: 'tab', name });
const section = (name) => ({ kind: 'section', name });
const DESKTOP_DESTINATIONS = [
  tab('Dashboard'),
  tab('Products & History'),
  ...EARNINGS_SECTIONS.map(section),
  tab('Support'),
  tab('Profile'),
];
const RESPONSIVE_DESTINATIONS = [
  tab('Dashboard'),
  ...EARNINGS_SECTIONS.map(section),
  tab('Support'),
  tab('Profile'),
];

function destinationLabel(dest) {
  return dest.kind === 'tab' ? `Tab:${dest.name}` : `Earnings > Section:${dest.name}`;
}

async function openDestination(page, dest, settleMs = 450) {
  if (dest.kind === 'section') {
    await openDestination(page, tab('Earnings'), settleMs);
    const sectionTab = page
      .locator('[role="tablist"] [role="tab"]')
      .filter({ hasText: dest.name })
      .first();
    await sectionTab.waitFor({ state: 'visible', timeout: 10_000 });
    await sectionTab.click();
  } else {
    const btn = page.locator('header nav button').filter({ hasText: dest.name }).first();
    await btn.waitFor({ state: 'visible', timeout: 10_000 });
    await btn.click();
  }
  await page.waitForTimeout(settleMs);
}

async function main() {
  const server = await startDisposableServer();
  console.log(`Server ready at ${server.baseUrl}`);
  const findings = [];
  const consoleErrors = [];
  const pageErrors = [];
  const failedResponses = [];

  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined, args: ['--no-sandbox'] });
  try {
    // 1. Auth screen + staff rejection + Axe on Login
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      page.on('console', (m) => { if (m.type() === 'error' && isAppConsoleError(page, m.text())) consoleErrors.push(`[login] ${m.text()}`); });
      page.on('pageerror', (e) => pageErrors.push(`[login] ${e.message}`));
      await page.goto(`${server.baseUrl}/vendor`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
      await page.locator('input[autocomplete="username"]').waitFor({ state: 'visible', timeout: 45_000 });
      const axeLogin = await runAxe(page, 'Login');
      if (axeLogin.violations.length) findings.push({ area: 'Login Axe', violations: axeLogin.violations });

      // Staff rejection check
      await page.locator('input[autocomplete="username"]').fill('preview_admin');
      await page.locator('input[autocomplete="current-password"]').fill(ADMIN_PASS);
      await page.locator('button[type="submit"]').click();
      await page.locator('[role="alert"]').waitFor({ state: 'visible', timeout: 10_000 });
      console.log('Staff rejection alert:', await page.locator('[role="alert"]').textContent());
      await ctx.close();
    }

    // 2. All 5 header tabs + the 3 Earnings sections + Request Payout drawer on 1440x900 desktop
    //    (Axe + interactive functional checks)
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      page.on('console', (m) => { if (m.type() === 'error' && isAppConsoleError(page, m.text())) consoleErrors.push(`[desktop] ${m.text()}`); });
      page.on('pageerror', (e) => pageErrors.push(`[desktop] ${e.message}`));
      let loggedIn = false;
      page.on('response', (r) => {
        if (r.status() >= 400 && !r.url().includes('/api/vendor/kyc')) {
          if (!loggedIn && r.status() === 401 && r.url().includes('/api/vendor/workspace')) return;
          failedResponses.push(`[desktop] ${r.status()} ${r.url()}`);
        }
      });

      await loginVendor(page, server.baseUrl);
      loggedIn = true;
      await page.getByText('Available to withdraw', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'View earnings' }).click();
      await page.getByRole('tab', { name: /Escrow & Payouts/ }).waitFor();
      // Fail loudly on navigation drift instead of timing out on a locator later.
      for (const name of HEADER_TABS) {
        assert.equal(
          (await page.locator('header nav button').filter({ hasText: name }).count()) > 0,
          true,
          `header tab "${name}" is missing — update HEADER_TABS/EARNINGS_SECTIONS to the current portal IA`
        );
      }
      for (const dest of DESKTOP_DESTINATIONS) {
        await openDestination(page, dest);
        const tabName = dest.name;
        if (tabName === 'Support') {
          await page.locator('h2').filter({ hasText: /Vendor support/i }).waitFor({ state: 'visible', timeout: 5_000 });
          await page.waitForTimeout(400);
          const supportText = await page.locator('main').textContent();
          assert.equal(supportText?.includes('Loading…') || supportText?.includes('Loading...'), false, 'Support loading spinner must settle');
          // Functional E2E: submit a support ticket and verify it appears cleanly
          await page.locator('main input').first().fill('Audit browser ticket');
          await page.locator('main textarea').first().fill('<script>window.__xssSupport=true</script> Hello support team');
          await page.locator('main button[type="submit"]').first().click();
          await page.locator('main h3').filter({ hasText: 'Audit browser ticket' }).waitFor({ state: 'visible', timeout: 8_000 });
          assert.equal(await page.evaluate(() => Boolean(window.__xssSupport)), false, 'XSS payload in support ticket must not execute');
        }
        if (tabName === 'Orders & Returns') {
          const mainText = await page.locator('main').textContent();
          assert.equal(/Payment:\s*(Unpaid|Partially paid|Payment verified|Remitted|Refunded)/.test(mainText || ''), true, `Expected localized Payment status, got: ${(mainText || '').slice(0, 300)}`);
          assert.equal(/Payment:\s*[a-z]/.test(mainText || ''), false, 'Payment status must not render raw lowercase enum in EN mode');
        }
        const layout = await inspectLayout(page, false);
        const axe = await runAxe(page, destinationLabel(dest));
        if (axe.violations.length || layout.overflowX > 1 || layout.smallTargets.length) {
          findings.push({
            area: `Desktop 1440 ${destinationLabel(dest)}`,
            axe: axe.violations,
            overflowX: layout.overflowX,
            smallTargets: layout.smallTargets,
          });
        }
      }

      // Open Request Payout drawer and inspect banner + Axe
      await page.locator('header button').filter({ hasText: /Request Payout/i }).first().click();
      await page.locator('[data-vaul-drawer], [role="dialog"]').last().waitFor({ state: 'visible', timeout: 5_000 });
      await page.waitForTimeout(300);
      const drawerMetrics = await page.evaluate(() => {
        const banner = document.querySelector('body > [role="status"]');
        const bRect = banner ? banner.getBoundingClientRect() : null;
        const d = Array.from(document.querySelectorAll('[data-vaul-drawer], [role="dialog"]')).at(-1);
        const dRect = d ? d.getBoundingClientRect() : null;
        return { bannerBottom: bRect?.bottom ?? 0, dialogTop: dRect?.top ?? -1 };
      });
      const axeDrawer = await runAxe(page, 'Request Payout Drawer');
      if (axeDrawer.violations.length || drawerMetrics.dialogTop < drawerMetrics.bannerBottom - 1) {
        findings.push({ area: 'Request Payout Drawer', axe: axeDrawer.violations, drawerMetrics });
      }

      await ctx.close();
    }

    // 3. Responsive Matrix across all 9 viewports on Key Tabs (Chromium) + 390/1280 in Firefox & WebKit
    for (const vp of VIEWPORTS) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch });
      const page = await ctx.newPage();
      await loginVendor(page, server.baseUrl);
      for (const dest of RESPONSIVE_DESTINATIONS) {
        await openDestination(page, dest, 250);
        const layout = await inspectLayout(page, vp.width <= 900);
        if (layout.overflowX > 1 || layout.smallInputs.length || layout.smallTargets.length) {
          findings.push({
            area: `VP:${vp.name} ${destinationLabel(dest)}`,
            overflowX: layout.overflowX,
            smallInputs: layout.smallInputs,
            smallTargets: layout.smallTargets,
          });
        }
      }
      await ctx.close();
    }

    for (const [bName, launcher] of [['firefox', firefox], ['webkit', webkit]]) {
      const b = await launcher.launch({ headless: true });
      try {
        for (const vp of [{ name: 'mobile-390', width: 390, height: 844, touch: true }, { name: 'desktop-1280', width: 1280, height: 800, touch: false }]) {
          const ctx = await b.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch });
          const page = await ctx.newPage();
          await loginVendor(page, server.baseUrl);
          const layout = await inspectLayout(page, vp.width <= 900);
          if (layout.overflowX > 1 || layout.smallInputs.length || layout.smallTargets.length) {
            findings.push({ area: `${bName}:${vp.name}`, ...layout });
          }
          await ctx.close();
        }
      } finally {
        await b.close();
      }
    }

    console.log('\n=== VENDOR PORTAL AUDIT SUMMARY ===');
    const relevantConsoleErrors = consoleErrors.filter((e) => !e.includes('401 (Unauthorized)'));
    console.log('consoleErrors (non-401-probe):', relevantConsoleErrors.length, relevantConsoleErrors);
    console.log('axe stylesheet-preload CSP notices ignored (tooling artifact):', axePreloadNotices);
    console.log('pageErrors:', pageErrors.length, pageErrors);
    console.log('failedResponses:', failedResponses.length, failedResponses);
    console.log('findingsCount:', findings.length);
    if (findings.length > 0) {
      console.log(JSON.stringify(findings, null, 2));
    }
    assert.equal(pageErrors.length, 0, `Unexpected pageErrors: ${JSON.stringify(pageErrors)}`);
    assert.equal(failedResponses.length, 0, `Unexpected failed HTTP responses: ${JSON.stringify(failedResponses)}`);
    assert.equal(findings.length, 0, `Responsive / Axe / Touch findings remain: ${findings.length}`);
  } finally {
    await browser.close();
    await server.stop();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
