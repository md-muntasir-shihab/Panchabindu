import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { loginAdmin, startDisposableServer } from './admin-test-helpers.mjs';

test('category upload UI handles failures, stages image and publishes on save', { timeout: 90000 }, async () => {
  const server = await startDisposableServer({ label: 'category-upload-ui' });
  let browser;
  try {
    const session = await loginAdmin(server.baseUrl);
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined, args: ['--no-sandbox'] });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const [name, value] = session.cookie.split(';')[0].split('=');
    await context.addCookies([{ name, value, url: server.baseUrl }]);
    await context.addInitScript(csrf => sessionStorage.setItem('bg_admin_csrf_token', csrf), session.csrfToken);
    const page = await context.newPage();
    await page.goto(`${server.baseUrl}/admin`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('region', { name: /^(Dashboard|ড্যাশবোর্ড)$/ }).waitFor({ timeout: 60000 });
    let studio = page.locator('aside button', { hasText: /Product Studio|প্রোডাক্ট স্টুডিও/i }).first();
    if (!(await studio.isVisible())) await page.locator('aside button', { hasText: /03\. Catalog|০৩\. ক্যাটালগ|Products & Catalog|পণ্য ও ক্যাটালগ/i }).first().click();
    await studio.click();
    await page.getByRole('tab', { name: /Category Management|ক্যাটাগরি ম্যানেজমেন্ট/i }).click();
    await page.getByRole('button', { name: /Add Category|ক্যাটাগরি যোগ করুন/ }).first().click();
    const dialog = page.getByRole('dialog').last();
    await dialog.waitFor();
    assert.match(await dialog.innerText(), /১২০০ × ৯০০|1200 × 900/);
    const upload = dialog.locator('input[type=file]');
    const image = { name:'test.png', mimeType:'image/png', buffer:Buffer.from('test payload') };
    let calls = 0;
    await page.route('**/api/admin/brand-media', async route => {
      calls++;
      assert.match(route.request().postData(), /name="purpose"\r\n\r\ncategory/);
      if (calls === 1) await route.fulfill({ status:503, json:{ success:false, errorBn:'পরীক্ষার স্টোরেজ ত্রুটি', errorEn:'Storage unavailable' } });
      else await route.fulfill({ status:200, json:{ success:true, url:'/assets/hero-handloom.jpg' } });
    });
    await upload.setInputFiles(image);
    await dialog.getByRole('alert').filter({ hasText:/পরীক্ষার স্টোরেজ ত্রুটি|Storage unavailable/ }).waitFor();
    await upload.setInputFiles(image);
    await dialog.getByRole('status').filter({ hasText:/আপলোড হয়েছে|Image uploaded/ }).waitFor();
    assert.equal(await dialog.locator('input[id$="-category-image"]').inputValue(), '/assets/hero-handloom.jpg');
    await dialog.locator('input[id$="-cat-name-bn"]').fill('নতুন পরীক্ষা ক্যাটাগরি');
    await dialog.locator('input[id$="-cat-name-en"]').fill('Upload Test Category');
    await dialog.locator('textarea[id$="-cat-desc-bn"]').fill('পরীক্ষার বিবরণ');
    await dialog.locator('textarea[id$="-cat-desc-en"]').fill('Test description');
    await dialog.getByRole('button', { name:/Save|সংরক্ষণ করুন/ }).click();
    await dialog.waitFor({ state:'hidden' });
    const data = await (await fetch(`${server.baseUrl}/api/page-data?pagePath=%2F`)).json();
    assert.equal(data.data.props.categories.find(c=>c.nameEn==='Upload Test Category')?.imageUrl, '/assets/hero-handloom.jpg');
    await context.close();
  } finally { await browser?.close(); await server.stop(); }
});
