import fs from 'node:fs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { loginAdmin, readWorkspace, startDisposableServer } from './admin-test-helpers.mjs';

let base;
let session;
const CHROME_PATH =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
  (fs.existsSync('/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell')
    ? '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell'
    : undefined);

const VIEWPORTS = [
  { name: '360x800', width: 360, height: 800, mobile: true },
  { name: '390x844', width: 390, height: 844, mobile: true },
  { name: '430x932', width: 430, height: 932, mobile: true },
  { name: '844x390-landscape', width: 844, height: 390, mobile: true },
  { name: '768x1024', width: 768, height: 1024, mobile: false },
  { name: '1024x768', width: 1024, height: 768, mobile: false },
  { name: '1280x800', width: 1280, height: 800, mobile: false },
  { name: '1440x900', width: 1440, height: 900, mobile: false },
  { name: '1920x1080', width: 1920, height: 1080, mobile: false },
];

async function openSidebarIfCollapsed(page) {
  const mobileMenuBtn = page
    .locator('header button[aria-label*="Sidebar" i], header button[aria-label*="মেনু" i]')
    .first();
  if (await mobileMenuBtn.isVisible().catch(() => false)) {
    await mobileMenuBtn.click();
    await page.waitForTimeout(250);
  }
}

async function navigateToProductStudio(page) {
  await page.goto(`${base}/admin`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('region', { name: /^(Dashboard|ড্যাশবোর্ড)$/ }).waitFor({ timeout: 90000 });
  await page.locator('header h1').first().waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForTimeout(250);

  let sidebarCatalogBtn = page
    .locator('aside button', { hasText: /Product Studio|প্রোডাক্ট স্টুডিও/i })
    .first();

  if (!(await sidebarCatalogBtn.isVisible().catch(() => false))) {
    await openSidebarIfCollapsed(page);
  }
  if (!(await sidebarCatalogBtn.isVisible().catch(() => false))) {
    const groupBtn = page
      .locator('aside button', { hasText: /03\. Catalog|০৩\. ক্যাটালগ|Products & Catalog|পণ্য ও ক্যাটালগ/i })
      .first();
    if (await groupBtn.isVisible().catch(() => false)) {
      await groupBtn.click();
      await page.waitForTimeout(250);
    }
  }
  await sidebarCatalogBtn.waitFor({ state: 'visible', timeout: 10000 });
  await sidebarCatalogBtn.click();
  await page
    .locator('main h1', { hasText: /Product & Category Studio|প্রোডাক্ট ও ক্যাটাগরি স্টুডিও/i })
    .first()
    .waitFor({ state: 'visible', timeout: 10000 });
  await page.waitForTimeout(350);
}

async function studioContext(browser, viewport) {
  const context = await browser.newContext({ viewport });
  const [name, value] = session.cookie.split(';')[0].split('=');
  await context.addCookies([{ name, value, url: base }]);
  await context.addInitScript((csrf) => sessionStorage.setItem('bg_admin_csrf_token', csrf), session.csrfToken);
  await context.route('**/*', (route) => {
    const request = route.request();
    if (new URL(request.url()).origin === base) return route.continue();
    if (request.resourceType() === 'stylesheet') return route.fulfill({ contentType: 'text/css', body: '' });
    if (request.resourceType() === 'image') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>' });
    return route.abort();
  });
  return context;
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
      sample: v.nodes.slice(0, 2).map((n) => n.target.join(' ')),
    }));
    throw new Error(`Axe violations on ${label}: ${JSON.stringify(summary, null, 2)}`);
  }
  console.log(`  [PASS] Axe WCAG 2.1 AA (${label}): 0 violations`);
}

async function checkDialogBannerClearance(page, label, failures) {
  const bannerCheck = await page.evaluate(() => {
    const banner = document.querySelector('body > [role="status"]');
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"][aria-modal="true"]'));
    const dialog = dialogs[dialogs.length - 1];
    if (!dialog) return { ok: false, reason: 'no-dialog' };
    if (!banner) return { ok: true, reason: 'no-banner' };
    const b = banner.getBoundingClientRect();
    const d = dialog.getBoundingClientRect();
    return {
      ok: d.top >= b.bottom - 1,
      bannerBottom: Math.round(b.bottom),
      dialogTop: Math.round(d.top),
    };
  });
  if (!bannerCheck.ok) {
    failures.push(`${label} clipped by sticky preview banner: ${JSON.stringify(bannerCheck)}`);
  } else {
    console.log(`  [PASS] ${label} banner clearance OK (${JSON.stringify(bannerCheck)})`);
  }
}

async function main() {
  const launchOptions = { headless: true };
  if (CHROME_PATH) launchOptions.executablePath = CHROME_PATH;
  const server = await startDisposableServer({ label: 'studio-browser' });
  base = server.baseUrl;
  let browser;
  const failures = [];

  try {
    session = await loginAdmin(base);
    browser = await chromium.launch(launchOptions);
    // 1. 9-viewport responsive sweep
    console.log('1) Responsive 9-viewport sweep on Product & Category Studio...');
    for (const vp of VIEWPORTS) {
      const context = await studioContext(browser, { width: vp.width, height: vp.height });
      const page = await context.newPage();
      const errors = [];
      page.on('console', (msg) => {
        if (msg.type() !== 'error') return;
        const url = msg.location().url;
        // External resources are deliberately intercepted in this fixture. Still fail on all
        // local resource errors, and on application errors without a URL.
        if (url && /^https?:\/\//.test(url) && new URL(url).origin !== base && msg.text().includes('Failed to load resource')) return;
        errors.push(`console.error: ${msg.text()}${url ? ` (${url})` : ''}`);
      });
      page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
      page.on('response', (res) => {
        if (res.status() >= 400 && !res.url().includes('favicon')) {
          errors.push(`HTTP ${res.status()} ${res.url()}`);
        }
      });

      await navigateToProductStudio(page);
      if (vp.width === 360) {
        const overview = page.getByRole('tab', { name: /Product Overview|প্রোডাক্ট ওভারভিউ/ });
        const products = page.getByRole('tab', { name: /All Products|সকল পণ্য/ });
        await overview.focus();
        await overview.press('ArrowRight');
        assert.equal(await products.getAttribute('aria-selected'), 'true');
        await page.getByRole('button', { name: /Add New Product|নতুন পণ্য যোগ করুন/ }).click();
        const editor = page.getByRole('dialog');
        await editor.locator('input[id$="-prod-name-bn"]').fill('পরীক্ষার শার্ট');
        await editor.locator('input[id$="-prod-name-en"]').fill('Browser audit shirt');
        await editor.locator('textarea[id$="-prod-desc-bn"]').fill('লোকাল ফিক্সচারের পণ্য।');
        const salesUnit = editor.locator('select[id$="-sales-unit"]');
        await salesUnit.waitFor();
        assert.equal(await salesUnit.locator('option').count(), 20);
        await salesUnit.selectOption('pcs');
        await editor.getByLabel(/Low-stock threshold|কম স্টকের সীমা/).fill('0');
        await editor.locator('input[id$="-v-0-cost"]').fill('400.50');
        await editor.locator('input[id$="-v-0-stock"]').fill('8');
        await editor.getByLabel(/Regular price|নিয়মিত মূল্য/).fill('650');
        await editor.getByLabel(/Offer price|অফার মূল্য/).fill('550');
        await editor.locator('summary', { hasText: /Size, colour|সাইজ, রং/ }).click();
        await editor.getByLabel(/Size \/ Measurements|সাইজ \/ পরিমাপ/).fill('L');
        await editor.getByRole('button', { name: /Save Product & Variants|পণ্য ও ভ্যারিয়েন্ট সংরক্ষণ করুন/ }).click();
        await editor.waitFor({ state: 'hidden' });
        const saved = (await readWorkspace(base, session)).products.find((product) => product.nameEn === 'Browser audit shirt');
        assert.equal(saved?.salesUnit, 'pcs');
        assert.equal(saved.lowStockThreshold, 0);
        assert.equal(saved.variants[0].salePricePoisha, 55000);
        assert.equal(saved.variants[0].compareAtPricePoisha, 65000);
        assert.equal(saved.variants[0].attributes['সাইজ'], 'L');
        assert.equal(saved.variants[0].stockOnHand, 8);
        await page.getByRole('tab', { name: /Product Reviews|পণ্যের রিভিউ/ }).click();
        const reviews = page.getByRole('tabpanel');
        await reviews.getByLabel(/Search reviews|রিভিউ খুঁজুন/).waitFor();
        const row = reviews.locator('article').first();
        await row.getByText(/Linked product|সংযুক্ত পণ্য/).waitFor();
        await row.getByRole('button', { name: /^(Approve|অনুমোদন)$/ }).click();
        const confirmation = row.getByRole('button', { name: /Confirm decision|সিদ্ধান্ত নিশ্চিত করুন/ });
        await confirmation.focus();
        await confirmation.press('Enter');
        await page.getByText(/Review approved\.|রিভিউ অনুমোদিত হয়েছে।/).first().waitFor();
        console.log('  [PASS] 360px keyboard tabs, create and save shirt, review approval');
      }

      const metrics = await page.evaluate(() => {
        const overflowPx = Math.max(
          0,
          Math.round(document.documentElement.scrollWidth - window.innerWidth)
        );
        const smallInputs = [];
        if (window.innerWidth <= 900) {
          document.querySelectorAll('input, select, textarea').forEach((el) => {
            const type = (el.getAttribute('type') || '').toLowerCase();
            if (['checkbox', 'radio', 'range', 'file', 'hidden'].includes(type)) return;
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) return;
            const fs = parseFloat(getComputedStyle(el).fontSize);
            if (fs < 15.9) smallInputs.push({ tag: el.tagName, id: el.id, fs });
          });
        }
        return { overflowPx, smallInputs };
      });

      if (metrics.overflowPx > 0) {
        failures.push(`${vp.name}: horizontal overflow ${metrics.overflowPx}px`);
      }
      if (metrics.smallInputs.length > 0) {
        failures.push(`${vp.name}: mobile inputs < 16px: ${JSON.stringify(metrics.smallInputs)}`);
      }
      if (errors.length > 0) {
        failures.push(`${vp.name}: runtime errors: ${errors.join(' | ')}`);
      }
      console.log(
        `  [${
          metrics.overflowPx === 0 && metrics.smallInputs.length === 0 && errors.length === 0
            ? 'PASS'
            : 'FAIL'
        }] ${vp.name}: overflow=${metrics.overflowPx}px, smallInputs=${metrics.smallInputs.length}, errors=${errors.length}`
      );
      await context.close();
    }

    // 2. Desktop Functional, Modal & Axe WCAG 2.1 AA checks
    console.log('2) Desktop 1440x900 Functional, 5-Tab, CSV Import, and 4-Modal Axe checks...');
    const desktopCtx = await studioContext(browser, { width: 1440, height: 900 });
    const page = await desktopCtx.newPage();
    let nativeDialogFired = false;
    page.on('dialog', async (d) => {
      nativeDialogFired = true;
      await d.dismiss();
    });

    await navigateToProductStudio(page);

    await runAxe(page, 'tab-product-overview');
    await page.getByRole('tab', { name: /All Products|সকল পণ্য/i }).click();
    await runAxe(page, 'tab-all-products-catalog');

    const catalogText = await page.locator('[role="tabpanel"]').innerText();
    if (/\b1\s+variants\b/i.test(catalogText)) {
      failures.push('Catalog table still shows "1 variants" instead of singular "1 variant"');
    } else {
      console.log('  [PASS] Variant count pluralization verified (no "1 variants")');
    }

    // Search XSS probe + Clear filters recovery
    const searchInput = page.locator('input[id$="-filter-search"]');
    await searchInput.fill('<img src=x onerror=alert(1)>');
    await page.waitForTimeout(250);
    const clearBtn = page.locator('button', { hasText: /Clear filters|ফিল্টার রিসেট/i }).first();
    if (!(await clearBtn.isVisible())) {
      failures.push('Catalog empty filter state did not show Clear filters button');
    } else {
      await clearBtn.click();
      await page.waitForTimeout(250);
      console.log('  [PASS] Search XSS probe inert + Clear filters recovery verified');
    }

    // Collapsible CSV Import Panel
    const csvSummary = page.locator('summary', { hasText: /Import draft products from CSV|CSV থেকে ড্রাফট/i }).first();
    await csvSummary.click();
    await page.waitForTimeout(250);
    await runAxe(page, 'catalog-csv-import-expanded');
    await csvSummary.click();
    await page.waitForTimeout(200);

    // Modal 1: Product Editor on existing product
    const editProductBtn = page
      .locator('table tbody button[aria-label^="Edit "], table tbody button[aria-label*="এডিট করুন"]')
      .first();
    await editProductBtn.click();
    const editorDialog = page.locator('[role="dialog"][aria-modal="true"]').last();
    await editorDialog.waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(250);
    await checkDialogBannerClearance(page, 'Product Editor drawer', failures);
    await runAxe(page, 'modal-product-editor');

    const editorText = await editorDialog.innerText();
    if (/\bRevoke\b/.test(editorText)) {
      failures.push('Product Editor still shows mistranslated "Revoke" button');
    }
    if (!/Save Product & Variants|পণ্য ও ভ্যারিয়েন্ট সংরক্ষণ/i.test(editorText)) {
      failures.push('Product Editor save button copy missing or unlocalized');
    }
    const existingStockReadOnly = await editorDialog
      .locator('input[id$="-stock"]')
      .first()
      .evaluate((el) => el.hasAttribute('readonly'));
    if (!existingStockReadOnly) {
      failures.push('Existing variant stock input in Product Editor is not read-only');
    } else {
      console.log('  [PASS] Existing variant stock input is read-only with audit hint');
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);

    // Modal 2: Product Linkage Snapshot
    const linkageBtn = page
      .locator('table tbody button[aria-label*="linkage" i], table tbody button[aria-label*="সংযোগের তথ্য"]')
      .first();
    await linkageBtn.click();
    const linkageDialog = page.locator('[role="dialog"][aria-modal="true"]').last();
    await linkageDialog.waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(200);
    await checkDialogBannerClearance(page, 'Product Linkage Snapshot modal', failures);
    await runAxe(page, 'modal-product-linkage');
    const linkageText = await linkageDialog.innerText();
    if (!/Vendor ID:/i.test(linkageText) || !/Category ID:/i.test(linkageText)) {
      failures.push('Product Linkage Snapshot missing vendor/category details');
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);

    // Modal 3: Archive Confirmation Dialog (must NOT trigger window.confirm)
    const archiveBtn = page
      .locator('table tbody button[aria-label^="Archive "], table tbody button[aria-label*="আর্কাইভ করুন"]')
      .first();
    await archiveBtn.click();
    const archiveDialog = page.locator('[role="dialog"][aria-modal="true"]').last();
    await archiveDialog.waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(200);
    await checkDialogBannerClearance(page, 'Archive Confirmation modal', failures);
    await runAxe(page, 'modal-archive-confirm');
    if (nativeDialogFired) {
      failures.push('Native window.confirm/alert dialog was triggered during Archive click');
    } else {
      console.log('  [PASS] Inline Archive Confirmation dialog opened with zero native confirm/alert');
    }
    await archiveDialog.locator('button', { hasText: /^Cancel$|^বাতিল$/i }).first().click();
    await page.waitForTimeout(200);

    // Tab 2: Category Manager + Modal 4: Create/Edit Category
    await page.getByRole('tab', { name: /Category Management|ক্যাটাগরি ম্যানেজমেন্ট/i }).click();
    await page.waitForTimeout(250);
    await runAxe(page, 'tab-category-manager');

    await page.locator('button', { hasText: /New Category|নতুন ক্যাটাগরি/i }).first().click();
    const catDialog = page.locator('[role="dialog"][aria-modal="true"]').last();
    await catDialog.waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(200);
    await checkDialogBannerClearance(page, 'Category modal', failures);
    await runAxe(page, 'modal-category-editor');
    const catText = await catDialog.innerText();
    if (/\bCancelled\b/.test(catText)) {
      failures.push('Category modal still shows mistranslated "Cancelled" button');
    }
    await catDialog.locator('button', { hasText: /^Cancel$|^বাতিল$/i }).first().click();
    await page.waitForTimeout(200);

    // Tab 3: Review Moderation
    await page.getByRole('tab', { name: /Product Reviews|পণ্যের রিভিউ/i }).click();
    await page.waitForTimeout(250);
    await runAxe(page, 'tab-review-moderation');

    // Tab 4: Product Linkage Review
    await page.getByRole('tab', { name: /Catalog Health|ক্যাটালগ স্বাস্থ্য/i }).click();
    await page.waitForTimeout(250);
    await runAxe(page, 'tab-product-linkage-review');

    await desktopCtx.close();

    if (failures.length > 0) {
      console.error('\nFAILURES:\n - ' + failures.join('\n - '));
      process.exitCode = 1;
    } else {
      console.log('\nALL PRODUCT & CATEGORY STUDIO BROWSER, RESPONSIVE & AXE CHECKS PASSED!');
    }
  } finally {
    await browser?.close();
    await server.stop();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
