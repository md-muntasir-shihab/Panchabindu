import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { loginAdmin, startDisposableServer } from './admin-test-helpers.mjs';
import { createRequire } from 'node:module';
import { chromium, firefox, webkit } from 'playwright';

const require = createRequire(import.meta.url);
const AxeBuilder = require('@axe-core/playwright').default;

let BASE_URL = (process.env.AUDIT_BASE_URL || '').replace(/\/$/, '');
const sessions = new Map();
async function openPage(context, route = '/admin') {
  const session = sessions.get(route);
  if (session) {
    const [name, value] = session.cookie.split(';')[0].split('=');
    await context.addCookies([{name, value, url: BASE_URL}]);
    await context.addInitScript(csrf => sessionStorage.setItem('bg_admin_csrf_token', csrf), session.csrfToken);
  }
  return context.newPage();
}
const DEFAULT_LINUX_CHROME = '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';
const CHROME_PATH =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
  (fs.existsSync(DEFAULT_LINUX_CHROME) ? DEFAULT_LINUX_CHROME : undefined);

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

const ALL_ADMIN_TABS = [
  { key: 'dashboard', groupId: 'overview', titleEn: 'Dashboard', titleBn: 'ড্যাশবোর্ড', axe: true, mobileCheck: true },
  { key: 'orders_grid', groupId: 'orders', titleEn: 'Orders Grid', titleBn: 'অর্ডার গ্রিড', axe: false, mobileCheck: false },
  { key: 'smart_order_entry', groupId: 'orders', titleEn: 'New Order', titleBn: 'নতুন অর্ডার', axe: true, mobileCheck: true },
  { key: 'product_studio', groupId: 'catalog', titleEn: 'Product Studio', titleBn: 'প্রোডাক্ট স্টুডিও', axe: false, mobileCheck: false },
  { key: 'vendors', groupId: 'vendors', titleEn: 'Vendors', titleBn: 'ভেন্ডরস', axe: true, mobileCheck: true },
  { key: 'courier_360', groupId: 'orders', titleEn: 'Courier & Rates', titleBn: 'কুরিয়ার ও রেট', axe: true, mobileCheck: true },
  { key: 'finance_product360', groupId: 'finance', titleEn: 'Finance & Money Map', titleBn: 'ফাইন্যান্স ও মানি-ম্যাপ', axe: true, mobileCheck: true },
  { key: 'crm_contacts', groupId: 'operations', titleEn: 'CRM & Contacts', titleBn: 'সিআরএম ও কন্টাক্টস', axe: true, mobileCheck: true },
  { key: 'messaging_hub', groupId: 'operations', titleEn: 'Messaging', titleBn: 'মেসেজিং', axe: true, mobileCheck: true },
  { key: 'print_engine', groupId: 'orders', titleEn: 'Print & Invoice', titleBn: 'প্রিন্ট ও ইনভয়েস', axe: false, mobileCheck: false },
  { key: 'sync_health', groupId: 'settings', titleEn: 'Sync & Health', titleBn: 'সিঙ্ক ও হেলথ', axe: true, mobileCheck: true },
  { key: 'visitor_analytics', groupId: 'settings', titleEn: 'Visitor Analytics', titleBn: 'ভিজিটর অ্যানালিটিক্স', axe: true, mobileCheck: true },
  { key: 'phase5_readiness', groupId: 'settings', titleEn: 'Audit Reports', titleBn: 'অডিট রিপোর্ট', axe: true, mobileCheck: true },
  { key: 'users_and_rbac', groupId: 'settings', titleEn: 'Users & Roles', titleBn: 'ইউজার ও রোল', axe: true, mobileCheck: true },
  { key: 'control_center', groupId: 'settings', titleEn: 'Control Center & Store Design', titleBn: 'কন্ট্রোল সেন্টার ও স্টোর ডিজাইন', axe: true, mobileCheck: true },
];

// axe-core preloads cross-origin stylesheets with an XHR to read their rules. The app's
// CSP (correctly) does not allow connect-src to fonts.googleapis.com, so every axe run
// logs one blocked fetch from axe's own injected script — a tooling artifact that is
// counted separately instead of being reported as an app console error.
const AXE_CSSOM_PRELOAD_CSP =
  /Connecting to 'https:\/\/fonts\.googleapis\.com\/[^']*' violates the following Content Security Policy directive: "connect-src/;
const axePages = new WeakSet();
let axePreloadNotices = 0;

// Let entrance animations finish before measuring contrast: axe multiplies an
// element's effective opacity into the ratio, so a row still fading in reports false
// color-contrast failures. Bounded so infinite animations cannot hang.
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

/** Runs axe and returns a compact violation list; callers decide how to report. */
async function runAxeAudit(page) {
  axePages.add(page);
  await settleAnimations(page);
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return results.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    count: v.nodes.length,
    nodes: v.nodes.slice(0, 3).map((n) => ({ target: n.target, summary: n.failureSummary })),
  }));
}

async function waitForWorkspaceShell(page) {
  await page.locator('header h1, main h1, header h2, main h2').first().waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForTimeout(300);
}

async function openSidebarAndSelectTab(page, tab) {
  const mobileMenuBtn = page
    .locator('header button[aria-label*="Sidebar" i], header button[aria-label*="সাইডবার" i], header button[aria-label*="Navigation" i]')
    .first();
  if (await mobileMenuBtn.isVisible().catch(() => false)) {
    const expanded = await mobileMenuBtn.getAttribute('aria-expanded').catch(() => 'false');
    if (expanded !== 'true') {
      await mobileMenuBtn.click();
      await page.waitForTimeout(250);
    }
  }
  const groupToggle = page.locator(`button[aria-controls="admin-nav-${tab.groupId}"]`).first();
  await groupToggle.waitFor({ state: 'visible', timeout: 10000 });
  if ((await groupToggle.getAttribute('aria-expanded')) !== 'true') {
    await groupToggle.click();
    await page.waitForTimeout(200);
  }
  const navBtn = page
    .locator(`#admin-nav-${tab.groupId} button[title="${tab.titleEn}"], #admin-nav-${tab.groupId} button[title="${tab.titleBn}"]`)
    .first();
  await navBtn.waitFor({ state: 'visible', timeout: 10000 });
  await navBtn.scrollIntoViewIfNeeded();
  await navBtn.click();
  await page.waitForTimeout(350);
}

async function collectViewportMetrics(page, touch) {
  return page.evaluate((isTouch) => {
    const overflowX = document.documentElement.scrollWidth - window.innerWidth;
    const smallInputs = [];
    // Touch-sized screens: interactive controls must offer a >= 44px tall target.
    const smallTargets = [];
    if (isTouch) {
      for (const el of document.querySelectorAll(
        'main button, main select, main summary, main [role="tab"], main input:not([type="checkbox"]):not([type="radio"])'
      )) {
        const rect = el.getBoundingClientRect();
        // 1x1 boxes are visually-hidden file inputs driven by a visible label.
        if (rect.width <= 1 || rect.height <= 1 || rect.height >= 43.5) continue;
        if (window.getComputedStyle(el).visibility === 'hidden') continue;
        const path = [];
        for (let node = el, i = 0; node && i < 4; node = node.parentElement, i += 1) {
          path.unshift(node.tagName.toLowerCase() + (node.id ? `#${node.id}` : ''));
        }
        smallTargets.push({
          tag: el.tagName.toLowerCase(),
          h: Math.round(rect.height),
          w: Math.round(rect.width),
          label: (el.textContent || el.getAttribute('aria-label') || '')
            .trim()
            .replace(/\s+/g, ' ')
            .slice(0, 30),
          path: path.join(' > '),
        });
      }
    }
    if (isTouch && window.innerWidth < 768) {
      for (const el of document.querySelectorAll('input, select, textarea')) {
        const rect = el.getBoundingClientRect();
        const style = window.getComputedStyle(el);
        const type = (el.getAttribute('type') || '').toLowerCase();
        if (rect.width === 0 || rect.height === 0 || style.display === 'none' || style.visibility === 'hidden') continue;
        if (type === 'hidden' || type === 'checkbox' || type === 'radio' || type === 'color' || type === 'file') continue;
        const fontSize = parseFloat(style.fontSize || '0');
        if (fontSize < 15.9) {
          smallInputs.push({
            tag: el.tagName.toLowerCase(),
            type,
            fontSize,
            id: el.id || null,
            ariaLabel: el.getAttribute('aria-label') || null,
          });
        }
      }
    }
    const consentDialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter((el) =>
      /consent|cookie|privacy|অ্যানালিটিক্স সম্মতি/i.test(el.textContent || ''),
    );
    const hasLoadingText = /Loading\.{3}|লোড হচ্ছে\.{3}/i.test(document.querySelector('main')?.textContent || '');
    return {
      overflowX,
      smallInputs,
      smallTargets,
      consentBannerCount: consentDialogs.length,
      mainTextLen: (document.querySelector('main')?.textContent || '').trim().length,
      hasLoadingText,
    };
  }, touch);
}

function attachGuards(page, errors, nativeDialogs) {
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (text.includes('ERR_NAME_NOT_RESOLVED')) return;
    if (axePages.has(page) && AXE_CSSOM_PRELOAD_CSP.test(text)) {
      axePreloadNotices += 1;
      return;
    }
    errors.console.push(text);
  });
  page.on('pageerror', (err) => errors.page.push(err.message));
  page.on('response', (res) => {
    if (res.url().startsWith(BASE_URL) && res.status() >= 400) {
      errors.server.push(`${res.status()} ${res.url()}`);
    }
  });
  page.on('dialog', async (dialog) => {
    nativeDialogs.push(`${dialog.type()}: ${dialog.message()}`);
    await dialog.dismiss();
  });
}

async function runCrossBrowserSmoke() {
  const browsers = [
    { name: 'chromium', type: chromium, options: CHROME_PATH ? { executablePath: CHROME_PATH, headless: true, args: ['--no-sandbox'] } : { headless: true, args: ['--no-sandbox'] } },
    { name: 'firefox', type: firefox, options: { headless: true } },
    { name: 'webkit', type: webkit, options: { headless: true } },
  ];

  for (const spec of browsers) {
    const browser = await spec.type.launch(spec.options);
    try {
      for (const route of ['/admin', '/vendor']) {
        for (const vp of [
          { name: 'desktop-1280', width: 1280, height: 800, touch: false },
          { name: 'mobile-390', width: 390, height: 844, touch: true },
        ]) {
          const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch });
          const page = await openPage(context, route);
          const errors = { console: [], page: [], server: [] };
          const nativeDialogs = [];
          attachGuards(page, errors, nativeDialogs);

          await page.goto(`${BASE_URL}${route}`, { waitUntil: 'networkidle' });
          await waitForWorkspaceShell(page);
          const m = await collectViewportMetrics(page, vp.touch);
          assert.ok(m.overflowX <= 1, `[${spec.name}][${route}][${vp.name}] overflow=${m.overflowX}px`);
          assert.equal(m.consentBannerCount, 0, `[${spec.name}][${route}] ConsentBanner must not render on admin/vendor routes`);
          assert.deepEqual(m.smallInputs, [], `[${spec.name}][${route}][${vp.name}] <16px inputs: ${JSON.stringify(m.smallInputs)}`);
          assert.deepEqual(nativeDialogs, [], `[${spec.name}][${route}] native alert/confirm/prompt detected`);
          assert.deepEqual(errors.console, [], `[${spec.name}][${route}] console errors: ${errors.console.join('; ')}`);
          assert.deepEqual(errors.page, [], `[${spec.name}][${route}] page errors: ${errors.page.join('; ')}`);
          assert.deepEqual(errors.server, [], `[${spec.name}][${route}] 5xx responses: ${errors.server.join('; ')}`);
          await context.close();
        }
      }
      console.log(`PASS 3-browser smoke (${spec.name}): /admin + /vendor desktop & mobile`);
    } finally {
      await browser.close();
    }
  }
}

async function runFullAdminSweep() {
  const browser = await chromium.launch(
    CHROME_PATH ? { executablePath: CHROME_PATH, headless: true, args: ['--no-sandbox'] } : { headless: true, args: ['--no-sandbox'] },
  );

  try {
    // 1. All 9 Viewports Check on /admin
    for (const vp of VIEWPORTS) {
      const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch });
      const page = await openPage(context);
      const errors = { console: [], page: [], server: [] };
      const nativeDialogs = [];
      attachGuards(page, errors, nativeDialogs);

      await page.goto(`${BASE_URL}/admin`, { waitUntil: 'networkidle' });
      await waitForWorkspaceShell(page);
      const m = await collectViewportMetrics(page, vp.touch);
      assert.ok(m.overflowX <= 1, `[9-vp][${vp.name}] overflow=${m.overflowX}px`);
      assert.deepEqual(m.smallInputs, [], `[9-vp][${vp.name}] <16px inputs: ${JSON.stringify(m.smallInputs)}`);
      assert.deepEqual(errors.console, [], `[9-vp][${vp.name}] console errors`);
      assert.deepEqual(errors.page, [], `[9-vp][${vp.name}] page errors`);
      assert.deepEqual(errors.server, [], `[9-vp][${vp.name}] 5xx errors`);
      console.log(`PASS 9-viewport (${vp.name} ${vp.width}x${vp.height}): overflow=${m.overflowX}px, smallInputs=0`);
      await context.close();
    }

    // 2. All 15 Consolidated Admin Tabs + Interactive Functional Regression + Axe WCAG 2.1 AA (Desktop 1280x800 + Mobile 360x800)
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await openPage(context);
    const errors = { console: [], page: [], server: [] };
    const nativeDialogs = [];
    attachGuards(page, errors, nativeDialogs);

    await page.goto(`${BASE_URL}/admin`, { waitUntil: 'networkidle' });
    await waitForWorkspaceShell(page);

    // Ensure English locale or toggle test cleanly
    const localeToggle = page.locator('header button[aria-label*="Language" i], header button[aria-label*="ভাষা" i], header button').filter({ hasText: /^(EN|BN|বাংলা|English)$/i }).first();
    if (await localeToggle.isVisible().catch(() => false)) {
      const beforeLang = await page.evaluate(() => document.documentElement.lang);
      await localeToggle.click();
      await page.waitForTimeout(250);
      const afterLang = await page.evaluate(() => document.documentElement.lang);
      assert.notEqual(afterLang, beforeLang, 'Locale toggle must switch document lang cleanly');
      // Restore BN or keep deterministic EN/BN checks working via bilingual patterns
      if (afterLang !== 'en') {
        await localeToggle.click();
        await page.waitForTimeout(250);
      }
    }

    // Fail-soft: every tab is audited even when an earlier one fails, and all findings
    // are reported together at the end so one run gives the complete picture.
    const findings = [];
    for (const tab of ALL_ADMIN_TABS) {
      try {
      await openSidebarAndSelectTab(page, tab);
      if (tab.key === 'finance_product360') {
        await page.getByRole('navigation', { name: /Finance workspace tabs|ফাইন্যান্স ট্যাবসমূহ/ }).waitFor();
      }
      // Wait slightly longer on async tabs (sync_health/analytics & phase5 auto-fetch)
      if (tab.key === 'sync_health' || tab.key === 'visitor_analytics' || tab.key === 'phase5_readiness') {
        await page.waitForTimeout(700);
      }
      const m = await collectViewportMetrics(page, false);
      assert.ok(m.mainTextLen > 40, `[${tab.key}] Rendered main content looks blank (len=${m.mainTextLen})`);
      assert.ok(m.overflowX <= 1, `[${tab.key}][1280x800] horizontal overflow=${m.overflowX}px`);

      if (tab.key === 'phase5_readiness') {
        await page.getByText('CHK-13', { exact: true }).waitFor();
        const auditText = await page.locator('main').textContent();
        // The original 12 checks plus CHK-13 are rendered individually, with a dynamic count.
        for (let n = 1; n <= 13; n++) {
          const id = `CHK-${String(n).padStart(2, '0')}`;
          assert.ok(auditText?.includes(id), `Phase5ReadinessPanel missing audit result ${id}`);
        }
      }

      if (tab.key === 'finance_product360') {
        const finText = await page.locator('main').textContent();
        assert.ok(!/\[(?:ad_spend|packaging|courier_return_loss|damage_compensation|office_ops)\]/.test(finText || ''), 'FIN-02: Finance expenses must show localized labels, not raw enum keys');
      }

      if (tab.key === 'control_center') {
        const stopBtn = page.locator('main button').filter({ hasText: /Activate emergency stop|Resume operations|জরুরি বন্ধ চালু করুন|কার্যক্রম পুনরায় চালু করুন/i }).first();
        await stopBtn.waitFor({ state: 'visible', timeout: 5000 });
        await stopBtn.click();
        const reasonInput = page.locator('main form input').first();
        await reasonInput.waitFor({ state: 'visible', timeout: 5000 });
        const cancelBtn = page.locator('main form button').filter({ hasText: /^(Cancel|বাতিল)$/i }).first();
        await cancelBtn.click();
      }

      if (tab.key === 'users_and_rbac') {
        await page.getByRole('button', { name: /^(Manage account|অ্যাকাউন্ট পরিচালনা করুন) @/ }).first().click();
        await page.getByRole('dialog').getByRole('button', { name: /^(Reset password|পাসওয়ার্ড রিসেট)$/ }).click();
        const dialog = page.getByRole('dialog', { name: /Reset password for|পাসওয়ার্ড রিসেট করুন/ });
        await dialog.getByRole('button', { name: /^(Cancel|বাতিল)$/ }).click();
        await dialog.waitFor({ state: 'hidden' });
      }

      if (tab.axe) {
        const violations = await runAxeAudit(page);
        if (violations.length > 0) {
          findings.push(`[axe][${tab.key} (1280x800)] ${JSON.stringify(violations)}`);
        }
      }
      console.log(`tab desktop [${tab.key}]: len=${m.mainTextLen}, overflow=${m.overflowX}px, axe=${tab.axe ? 'checked' : 'covered'}`);

      // Sub-tabs inside the tab (segmented switchers) are screens of their own: audit
      // every one of them for content, overflow and WCAG violations.
      const tablist = page.locator('main [role="tablist"]').first();
      const subCount = await tablist.locator('[role="tab"]').count();
      for (let index = 0; index < subCount; index += 1) {
        const subTab = tablist.locator('[role="tab"]').nth(index);
        const name = ((await subTab.textContent()) || '').trim().replace(/\s+/g, ' ').slice(0, 40);
        try {
          await subTab.scrollIntoViewIfNeeded();
          await subTab.click();
          await page.waitForTimeout(500);
          const subMetrics = await collectViewportMetrics(page, false);
          if (subMetrics.mainTextLen <= 40) findings.push(`[${tab.key}/${name}] rendered main content looks blank`);
          if (subMetrics.overflowX > 1) findings.push(`[${tab.key}/${name}] horizontal overflow=${subMetrics.overflowX}px`);
          const subViolations = await runAxeAudit(page);
          if (subViolations.length > 0) findings.push(`[axe][${tab.key}/${name}] ${JSON.stringify(subViolations)}`);
          console.log(`  sub-tab [${tab.key}/${name}]: len=${subMetrics.mainTextLen}, overflow=${subMetrics.overflowX}px, axe=${subViolations.length} violation(s)`);
        } catch (error) {
          findings.push(`[${tab.key}/${name}] ${String(error.message).split('\n')[0]}`);
        }
      }
      } catch (error) {
        findings.push(`[${tab.key}] ${String(error.message).split('\n')[0]}`);
      }
    }

    // Check mobile 360x800 input sizing & overflow on remaining admin tabs
    await page.setViewportSize({ width: 360, height: 800 });
    await page.waitForTimeout(250);
    for (const tab of ALL_ADMIN_TABS.filter((t) => t.mobileCheck)) {
      try {
        await openSidebarAndSelectTab(page, tab);
        const m = await collectViewportMetrics(page, true);
        if (m.overflowX > 1) findings.push(`[${tab.key}][360x800] horizontal overflow=${m.overflowX}px`);
        if (m.smallInputs.length > 0) findings.push(`[${tab.key}][360x800] inputs < 16px: ${JSON.stringify(m.smallInputs.slice(0, 5))}`);
        if (m.smallTargets.length > 0) findings.push(`[${tab.key}][360x800] touch targets < 44px: ${JSON.stringify(m.smallTargets.slice(0, 8))}`);
        console.log(`tab mobile [${tab.key}]: overflow=${m.overflowX}px, smallInputs=${m.smallInputs.length}, smallTargets=${m.smallTargets.length}`);
      } catch (error) {
        findings.push(`[${tab.key}][360x800] ${String(error.message).split('\n')[0]}`);
      }
    }

    if (nativeDialogs.length > 0) findings.push(`Native browser alert/confirm/prompt fired: ${nativeDialogs.join('; ')}`);
    if (errors.console.length > 0) findings.push(`Console errors: ${errors.console.join('; ')}`);
    if (errors.page.length > 0) findings.push(`Page errors: ${errors.page.join('; ')}`);
    if (errors.server.length > 0) findings.push(`Server 5xx errors: ${errors.server.join('; ')}`);
    console.log(`axe stylesheet-preload CSP notices ignored (tooling artifact): ${axePreloadNotices}`);
    assert.deepEqual(findings, [], `Admin sweep findings (${findings.length}):\n - ${findings.join('\n - ')}`);
    await context.close();
  } finally {
    await browser.close();
  }
}

async function main() {
  // Only the local disposable fixture receives generated test identities.
  const vendorPassword = `Pass!9${randomBytes(18).toString('hex')}`;
  const fixture = BASE_URL ? null : await startDisposableServer({label: 'admin-panel', vendorPassword});
  try {
    if (fixture) {
      BASE_URL = fixture.baseUrl;
      sessions.set('/admin', await loginAdmin(BASE_URL));
      sessions.set('/vendor', await loginAdmin(BASE_URL, {username: 'rupganj_vendor', password: vendorPassword}));
    }
    console.log(`Auditing full 15-tab Admin ERP at ${BASE_URL}`);
    await runCrossBrowserSmoke();
    await runFullAdminSweep();
    console.log('ALL FULL ADMIN ERP BROWSER AUDITS PASSED!');
  } finally {
    await fixture?.stop();
  }
}

main().catch((err) => {
  console.error('FULL ADMIN BROWSER AUDIT FAILED:', err);
  process.exit(1);
});
