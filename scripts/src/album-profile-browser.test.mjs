import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { startDisposableServer } from './admin-test-helpers.mjs';

test('album fills larger frames and customer profile uses a shared icon on desktop and mobile', { timeout: 90000 }, async () => {
  const server = await startDisposableServer({label:'album-profile'});
  let browser;
  try {
    browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,args:['--no-sandbox']});
    for (const width of [390, 1440]) {
      const page = await browser.newPage({viewport:{width,height:800}, reducedMotion:'reduce'});
      await page.goto(`${server.baseUrl}/about`);
      const album = page.locator('section[aria-label="আমাদের ছবির অ্যালবাম"], section[aria-label="Our photo album"]');
      await album.waitFor();
      const img = album.locator('img').first();
      await img.waitFor();
      const metrics = await img.evaluate(el => { const a=el.getBoundingClientRect(), b=el.parentElement.getBoundingClientRect(); return {width:a.width, height:a.height, frameWidth:b.width, frameHeight:b.height, fit:getComputedStyle(el).objectFit}; });
      assert.ok(metrics.width > (width === 390 ? 250 : 400), JSON.stringify(metrics));
      assert.ok(Math.abs(metrics.width-metrics.frameWidth)<1 && Math.abs(metrics.height-metrics.frameHeight)<1, JSON.stringify(metrics));
      assert.equal(metrics.fit, 'cover');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
      const dismiss = page.getByRole('dialog', {name:/অ্যাপ ইনস্টল|Install app/}).getByRole('button', {name:/পরে দেখব|Not now/});
      if (await dismiss.isVisible().catch(()=>false)) await dismiss.click();
      const dots = album.getByRole('button', {name:/ছবি 2 দেখুন|View image 2/});
      if (await dots.count()) { await dots.click(); await page.waitForTimeout(800); assert.equal(await dots.getAttribute('aria-current'),'true'); }
      await page.goto(`${server.baseUrl}/account`);
      await page.locator('.account-profile-card svg.lucide-user-round').waitFor();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
      await page.close();
    }
  } finally { await browser?.close(); await server.stop(); }
});
