import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { chromium, firefox, webkit } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { loginAdmin, startDisposableServer } from './admin-test-helpers.mjs';

const EXTERNAL_BASE_URL = (process.env.AUDIT_BASE_URL || '').trim().replace(/\/$/, '');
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
  { key: 'orders_grid', groupId: 'orders', titleEn: 'Orders Grid', titleBn: 'অর্ডার গ্রিড', axe: true, mobileCheck: true },
  { key: 'smart_order_entry', groupId: 'orders', titleEn: 'New Order', titleBn: 'নতুন অর্ডার', axe: true, mobileCheck: true },
  { key: 'product_studio', groupId: 'catalog', titleEn: 'Product Studio', titleBn: 'প্রোডাক্ট স্টুডিও', axe: true, mobileCheck: true },
  { key: 'vendors', groupId: 'vendors', titleEn: 'Vendors', titleBn: 'ভেন্ডরস', axe: true, mobileCheck: true },
  { key: 'courier_360', groupId: 'orders', titleEn: 'Courier & Rates', titleBn: 'কুরিয়ার ও রেট', axe: true, mobileCheck: true },
  { key: 'finance_product360', groupId: 'finance', titleEn: 'Finance & Money Map', titleBn: 'ফাইন্যান্স ও মানি-ম্যাপ', axe: true, mobileCheck: true },
  { key: 'crm_contacts', groupId: 'operations', titleEn: 'CRM & Contacts', titleBn: 'সিআরএম ও কন্টাক্টস', axe: true, mobileCheck: true },
  { key: 'messaging_hub', groupId: 'operations', titleEn: 'Messaging', titleBn: 'মেসেজিং', axe: true, mobileCheck: true },
  { key: 'print_engine', groupId: 'orders', titleEn: 'Print & Invoice', titleBn: 'প্রিন্ট ও ইনভয়েস', axe: true, mobileCheck: true },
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
const EXPECTED_AUTH_CONSOLE = /status of 40[13]\b/i;
const axePages = new WeakSet();
let axePreloadNotices = 0;

function parseCookieHeader(cookieHeader, url) {
  if (!cookieHeader) return [];
  return cookieHeader
    .split('; ')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const idx = entry.indexOf('=');
      if (idx <= 0) return null;
      return { name: entry.slice(0, idx), value: entry.slice(idx + 1), url };
    })
    .filter(Boolean);
}

async function resolveAuditTarget() {
  if (!EXTERNAL_BASE_URL) {
    const vendorPassword = `Pass!9${randomBytes(18).toString('hex')}`;
    const server = await startDisposableServer({ label: 'admin-full-panel', vendorPassword });
    try {
      const session = await loginAdmin(server.baseUrl);
      const vendorSession = await loginAdmin(server.baseUrl, {
        username: 'rupganj_vendor',
        password: vendorPassword,
      });
      return {
        baseUrl: server.baseUrl,
        session,
        vendorSession,
        managed: true,
        stop: () => server.stop(),
      };
    } catch (error) {
      await server.stop();
      throw error;
    }
  }

  let session = null;
  const authProbe = await fetch(`${EXTERNAL_BASE_URL}/api/admin/auth`, { cache: 'no-store' }).catch(() => null);
  const authData = authProbe && authProbe.ok ? await authProbe.json().catch(() => ({})) : {};
  if (!authData?.isBypassSession) {
    session = await loginAdmin(EXTERNAL_BASE_URL, {
      username: process.env.AUDIT_ADMIN_USERNAME || undefined,
      password: process.env.AUDIT_ADMIN_PASSWORD || undefined,
    });
  }
  return {
    baseUrl: EXTERNAL_BASE_URL,
    session,
    vendorSession: null,
    managed: false,
    stop: async () => {},
  };
}

async function createAuditContext(browser, baseUrl, session, options = {}) {
  const context = await browser.newContext({
    serviceWorkers: 'block',
    ...options,
  });
  if (session?.cookie) {
    const cookies = parseCookieHeader(session.cookie, baseUrl);
    if (cookies.length > 0) {
      await context.addCookies(cookies);
    }
  }
  if (session?.csrfToken) {
    await context.addInitScript(
      (csrf) => sessionStorage.setItem('bg_admin_csrf_token', csrf),
      session.csrfToken,
    );
  }
  return context;
}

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
  await page.locator('header h1, main h1, header h2, main h2, h1, h2').first().waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => undefined);
  await page.waitForTimeout(250);
}

async function waitForAuthenticatedAdminShell(page) {
  // Confirm the authenticated Admin ERP workspace rendered (sidebar nav group toggle present,
  // not the unauthenticated login form).
  await page.locator('button[aria-controls^="admin-nav-"]').first().waitFor({ state: 'attached', timeout: 30000 });
  await page.locator('header h1, main h1, header h2, main h2').first().waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => undefined);
  await page.waitForTimeout(250);
}

async function waitForTabContentSettled(page) {
  await page
    .waitForFunction(
      () => {
        const text = (document.querySelector('main')?.textContent || '').trim();
        return text.length > 40 && !/Loading\.{3}|লোড হচ্ছে\.{3}/i.test(text);
      },
      undefined,
      { timeout: 10000 },
    )
    .catch(() => undefined);
  await page.waitForTimeout(250);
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
  await page.waitForTimeout(150);
  await waitForTabContentSettled(page);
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

function attachGuards(page, baseUrl, errors, nativeDialogs, { allowAuth401 = false } = {}) {
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (text.includes('ERR_NAME_NOT_RESOLVED')) return;
    if (axePages.has(page) && AXE_CSSOM_PRELOAD_CSP.test(text)) {
      axePreloadNotices += 1;
      return;
    }
    if (allowAuth401 && EXPECTED_AUTH_CONSOLE.test(text)) return;
    errors.console.push(text);
  });
  page.on('pageerror', (err) => errors.page.push(err.message));
  page.on('response', (res) => {
    const threshold = allowAuth401 ? 500 : 400;
    if (res.url().startsWith(baseUrl) && res.status() >= threshold) {
      errors.server.push(`${res.status()} ${res.url()}`);
    }
  });
  page.on('dialog', async (dialog) => {
    nativeDialogs.push(`${dialog.type()}: ${dialog.message()}`);
    await dialog.dismiss();
  });
}

async function runCrossBrowserSmoke(baseUrl, session, vendorSession = null) {
  const browsers = [
    { name: 'chromium', type: chromium, options: CHROME_PATH ? { executablePath: CHROME_PATH, headless: true, args: ['--no-sandbox'] } : { headless: true, args: ['--no-sandbox'] } },
    { name: 'firefox', type: firefox, options: { headless: true } },
    { name: 'webkit', type: webkit, options: { headless: true } },
  ];

  const smokeViewports = [
    { name: 'desktop-1280', width: 1280, height: 800, touch: false },
    { name: 'mobile-390', width: 390, height: 844, touch: true },
  ];

  for (const spec of browsers) {
    const browser = await spec.type.launch(spec.options);
    try {
      for (const vp of smokeViewports) {
        // 1. Authenticated /admin check across all 3 engines
        const adminContext = await createAuditContext(browser, baseUrl, session, {
          viewport: { width: vp.width, height: vp.height },
          hasTouch: vp.touch,
        });
        const adminPage = await adminContext.newPage();
        const adminErrors = { console: [], page: [], server: [] };
        const adminDialogs = [];
        attachGuards(adminPage, baseUrl, adminErrors, adminDialogs);

        await adminPage.goto(`${baseUrl}/admin`, { waitUntil: 'domcontentloaded' });
        await waitForAuthenticatedAdminShell(adminPage);
        const m = await collectViewportMetrics(adminPage, vp.touch);
        assert.ok(m.overflowX <= 1, `[${spec.name}][/admin][${vp.name}] overflow=${m.overflowX}px`);
        assert.equal(m.consentBannerCount, 0, `[${spec.name}][/admin] ConsentBanner must not render on admin routes`);
        assert.deepEqual(m.smallInputs, [], `[${spec.name}][/admin][${vp.name}] <16px inputs: ${JSON.stringify(m.smallInputs)}`);
        assert.deepEqual(adminDialogs, [], `[${spec.name}][/admin] native alert/confirm/prompt detected`);
        assert.deepEqual(adminErrors.console, [], `[${spec.name}][/admin] console errors: ${adminErrors.console.join('; ')}`);
        assert.deepEqual(adminErrors.page, [], `[${spec.name}][/admin] page errors: ${adminErrors.page.join('; ')}`);
        assert.deepEqual(adminErrors.server, [], `[${spec.name}][/admin] HTTP >=400 responses: ${adminErrors.server.join('; ')}`);
        await adminContext.close();

        // 2. Clean /vendor check (dedicated vendor session when managed, or unauthenticated so admin session is never mutated)
        const vendorContext = await createAuditContext(browser, baseUrl, vendorSession, {
          viewport: { width: vp.width, height: vp.height },
          hasTouch: vp.touch,
        });
        const vendorPage = await vendorContext.newPage();
        const vendorErrors = { console: [], page: [], server: [] };
        const vendorDialogs = [];
        attachGuards(vendorPage, baseUrl, vendorErrors, vendorDialogs, { allowAuth401: !vendorSession });

        await vendorPage.goto(`${baseUrl}/vendor`, { waitUntil: 'domcontentloaded' });
        await waitForWorkspaceShell(vendorPage);
        const vm = await collectViewportMetrics(vendorPage, vp.touch);
        assert.ok(vm.overflowX <= 1, `[${spec.name}][/vendor][${vp.name}] overflow=${vm.overflowX}px`);
        assert.equal(vm.consentBannerCount, 0, `[${spec.name}][/vendor] ConsentBanner must not render on vendor routes`);
        assert.deepEqual(vm.smallInputs, [], `[${spec.name}][/vendor][${vp.name}] <16px inputs: ${JSON.stringify(vm.smallInputs)}`);
        assert.deepEqual(vendorDialogs, [], `[${spec.name}][/vendor] native alert/confirm/prompt detected`);
        assert.deepEqual(vendorErrors.console, [], `[${spec.name}][/vendor] console errors: ${vendorErrors.console.join('; ')}`);
        assert.deepEqual(vendorErrors.page, [], `[${spec.name}][/vendor] page errors: ${vendorErrors.page.join('; ')}`);
        assert.deepEqual(vendorErrors.server, [], `[${spec.name}][/vendor] 5xx responses: ${vendorErrors.server.join('; ')}`);
        await vendorContext.close();
      }
      console.log(`PASS 3-browser smoke (${spec.name}): authenticated /admin + clean /vendor (desktop 1280x800 & mobile 390x844)`);
    } finally {
      await browser.close();
    }
  }
}

async function runZoomReflowCheck(browser, baseUrl, session) {
  // Desktop 1280x800 at 200% browser zoom = 640x400 CSS viewport with deviceScaleFactor: 2.
  const context = await createAuditContext(browser, baseUrl, session, {
    viewport: { width: 640, height: 400 },
    deviceScaleFactor: 2,
    hasTouch: false,
  });
  try {
    const page = await context.newPage();
    const errors = { console: [], page: [], server: [] };
    const nativeDialogs = [];
    attachGuards(page, baseUrl, errors, nativeDialogs);

    await page.goto(`${baseUrl}/admin`, { waitUntil: 'domcontentloaded' });
    await waitForAuthenticatedAdminShell(page);

    const m = await collectViewportMetrics(page, false);
    assert.ok(m.overflowX <= 1, `[zoom-200][640x400@2x] overflow=${m.overflowX}px`);
    assert.equal(m.consentBannerCount, 0, '[zoom-200] ConsentBanner must not render on /admin');
    assert.ok(m.mainTextLen > 40, `[zoom-200] Main content looks blank (len=${m.mainTextLen})`);

    // Verify navigation remains visible and operable at 200% zoom
    const mobileMenuBtn = page
      .locator('header button[aria-label*="Sidebar" i], header button[aria-label*="সাইডবার" i], header button[aria-label*="Navigation" i]')
      .first();
    const navToggleVisible = await mobileMenuBtn.isVisible().catch(() => false);
    if (navToggleVisible) {
      await mobileMenuBtn.click();
      await page.waitForTimeout(250);
      await page.locator('button[aria-controls="admin-nav-overview"]').first().waitFor({ state: 'visible', timeout: 5000 });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
    } else {
      await page.locator('button[aria-controls="admin-nav-overview"]').first().waitFor({ state: 'visible', timeout: 5000 });
    }

    const postMetrics = await collectViewportMetrics(page, false);
    assert.ok(postMetrics.overflowX <= 1, `[zoom-200][post-nav] overflow=${postMetrics.overflowX}px`);
    assert.deepEqual(nativeDialogs, [], `[zoom-200] native dialogs: ${nativeDialogs.join('; ')}`);
    assert.deepEqual(errors.console, [], `[zoom-200] console errors: ${errors.console.join('; ')}`);
    assert.deepEqual(errors.page, [], `[zoom-200] page errors: ${errors.page.join('; ')}`);
    assert.deepEqual(errors.server, [], `[zoom-200] HTTP >=400 responses: ${errors.server.join('; ')}`);
    console.log(
      `PASS 200%-zoom-reflow (640x400 @ 2x DPR = 1280x800 200% zoom): overflow=${postMetrics.overflowX}px, navToggle=${navToggleVisible}, mainTextLen=${postMetrics.mainTextLen}`,
    );
  } finally {
    await context.close();
  }
}

async function verifyBilingualAdminRendering(page) {
  const localeToggle = page
    .locator(
      'header button[title="Switch to English"], header button[title="বাংলায় পরিবর্তন করুন"], header button[title="বাংলায় পরিবর্তন করুন"]',
    )
    .or(page.getByRole('button', { name: /Switch admin language to English|অ্যাডমিন ভাষা বাংলা/i }))
    .first();
  await localeToggle.waitFor({ state: 'visible', timeout: 10000 });

  const inspectLocaleState = async () =>
    page.evaluate(() => ({
      lang: document.documentElement.lang,
      headerText: (document.querySelector('header')?.textContent || '').trim(),
      mainText: (document.querySelector('main')?.textContent || '').trim(),
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
    }));

  const first = await inspectLocaleState();
  assert.ok(first.lang === 'en' || first.lang === 'bn', `Unexpected initial admin lang: "${first.lang}"`);
  assert.ok(first.overflowX <= 1, `[bilingual][${first.lang}] overflow=${first.overflowX}px`);

  await localeToggle.click();
  await page.waitForFunction((prev) => document.documentElement.lang !== prev, first.lang, { timeout: 5000 });
  await page.waitForTimeout(250);

  const second = await inspectLocaleState();
  assert.notEqual(second.lang, first.lang, 'Locale toggle must switch document.documentElement.lang cleanly');
  assert.ok(second.lang === 'en' || second.lang === 'bn', `Unexpected toggled admin lang: "${second.lang}"`);
  assert.ok(second.overflowX <= 1, `[bilingual][${second.lang}] overflow=${second.overflowX}px`);

  const byLang = { [first.lang]: first, [second.lang]: second };
  assert.ok(byLang.en && byLang.bn, 'Both EN and BN locales must be exercised by the admin locale toggle');
  assert.match(`${byLang.bn.headerText} ${byLang.bn.mainText}`, /[\u0980-\u09FF]/, 'BN locale must render Bengali copy on /admin');
  assert.match(`${byLang.en.headerText} ${byLang.en.mainText}`, /Dashboard|Overview/i, 'EN locale must render English headings on /admin');

  // Leave the session in English for deterministic tab auditing.
  if (second.lang !== 'en') {
    await localeToggle.click();
    await page.waitForFunction(() => document.documentElement.lang === 'en', undefined, { timeout: 5000 });
    await page.waitForTimeout(250);
  }
  console.log(`PASS bilingual EN/BN rendering: ${first.lang} <-> ${second.lang} verified (overflowX <= 1 in both)`);
}

async function runFullAdminSweep(baseUrl, session) {
  const browser = await chromium.launch(
    CHROME_PATH ? { executablePath: CHROME_PATH, headless: true, args: ['--no-sandbox'] } : { headless: true, args: ['--no-sandbox'] },
  );

  try {
    // 1. All 9 Viewports Check on authenticated /admin
    for (const vp of VIEWPORTS) {
      const context = await createAuditContext(browser, baseUrl, session, {
        viewport: { width: vp.width, height: vp.height },
        hasTouch: vp.touch,
      });
      const page = await context.newPage();
      const errors = { console: [], page: [], server: [] };
      const nativeDialogs = [];
      attachGuards(page, baseUrl, errors, nativeDialogs);

      await page.goto(`${baseUrl}/admin`, { waitUntil: 'domcontentloaded' });
      await waitForAuthenticatedAdminShell(page);
      const m = await collectViewportMetrics(page, vp.touch);
      assert.ok(m.overflowX <= 1, `[9-vp][${vp.name}] overflow=${m.overflowX}px`);
      assert.equal(m.consentBannerCount, 0, `[9-vp][${vp.name}] ConsentBanner must not render on /admin`);
      assert.deepEqual(m.smallInputs, [], `[9-vp][${vp.name}] <16px inputs: ${JSON.stringify(m.smallInputs)}`);
      assert.deepEqual(nativeDialogs, [], `[9-vp][${vp.name}] native dialogs: ${nativeDialogs.join('; ')}`);
      assert.deepEqual(errors.console, [], `[9-vp][${vp.name}] console errors: ${errors.console.join('; ')}`);
      assert.deepEqual(errors.page, [], `[9-vp][${vp.name}] page errors: ${errors.page.join('; ')}`);
      assert.deepEqual(errors.server, [], `[9-vp][${vp.name}] HTTP >=400 errors: ${errors.server.join('; ')}`);
      console.log(`PASS 9-viewport (${vp.name} ${vp.width}x${vp.height}): overflow=${m.overflowX}px, smallInputs=0, consentBanner=0`);
      await context.close();
    }

    // 2. 200% Zoom Reflow Check (1280x800 @ 200% zoom -> 640x400 CSS px @ 2x DPR)
    await runZoomReflowCheck(browser, baseUrl, session);

    // 3. All 15 Consolidated Admin Tabs + Bilingual EN/BN + Interactive Functional Regression + Axe WCAG 2.1 AA (Desktop 1280x800 + Mobile 360x800)
    const context = await createAuditContext(browser, baseUrl, session, { viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const errors = { console: [], page: [], server: [] };
    const nativeDialogs = [];
    attachGuards(page, baseUrl, errors, nativeDialogs);

    await page.goto(`${baseUrl}/admin`, { waitUntil: 'domcontentloaded' });
    await waitForAuthenticatedAdminShell(page);

    await verifyBilingualAdminRendering(page);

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
          await page
            .locator('main')
            .getByRole('heading', { name: /Security & finance checks|নিরাপত্তা ও ফিন্যান্স চেক/i })
            .first()
            .waitFor({ state: 'visible', timeout: 10000 });
          await page.getByText('CHK-13', { exact: true }).waitFor({ timeout: 10000 });
          const auditText = await page.locator('main').textContent();
          assert.match(
            auditText || '',
            /Security & Finance Audit|Security & finance checks|সিকিউরিটি ও ফিন্যান্স অডিট|নিরাপত্তা ও ফিন্যান্স চেক/i,
            'Phase5ReadinessPanel must render non-blank Security & Finance Audit content',
          );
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
        console.log(`tab desktop [${tab.key}]: len=${m.mainTextLen}, overflow=${m.overflowX}px, axe=${tab.axe ? 'checked' : 'skipped'}`);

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

    // Check mobile 360x800 input sizing, touch targets & overflow on ALL 15 admin tabs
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
    if (errors.server.length > 0) findings.push(`Server HTTP >=400 errors: ${errors.server.join('; ')}`);
    console.log(`axe stylesheet-preload CSP notices ignored (tooling artifact): ${axePreloadNotices}`);
    assert.deepEqual(findings, [], `Admin sweep findings (${findings.length}):\n - ${findings.join('\n - ')}`);
    await context.close();
  } finally {
    await browser.close();
  }
}

async function main() {
  const target = await resolveAuditTarget();
  try {
    console.log(
      `Auditing full 15-tab Admin ERP at ${target.baseUrl} (${target.managed ? 'self-contained disposable server, strict-auth' : 'external AUDIT_BASE_URL'})`,
    );
    await runCrossBrowserSmoke(target.baseUrl, target.session, target.vendorSession);
    await runFullAdminSweep(target.baseUrl, target.session);
    console.log('ALL FULL ADMIN ERP BROWSER AUDITS PASSED!');
  } finally {
    await target.stop();
  }
}

main().catch((err) => {
  console.error('FULL ADMIN BROWSER AUDIT FAILED:', err);
  process.exit(1);
});
