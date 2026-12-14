import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { chromium } from 'playwright';
import { startDisposableServer } from './admin-test-helpers.mjs';
const require = createRequire(new URL('../../artifacts/api-server/package.json', import.meta.url));
const sharp = require('sharp');

test('footer paints above the animated storefront background and shop count has no decorative logo', {timeout:90000}, async () => {
  const server = await startDisposableServer({label:'footer-visibility'});
  let browser;
  try {
    browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,args:['--no-sandbox']});
    for (const width of [390,1440]) {
      const context = await browser.newContext({viewport:{width,height:680},reducedMotion:'reduce'});
      const page = await context.newPage(), errors=[];
      page.on('pageerror', e => errors.push(e.message));
      await page.goto(`${server.baseUrl}/`);
      await page.waitForTimeout(1300);
      const close=page.getByRole('button',{name:/বন্ধ করুন|Dismiss/}).last();
      if(await close.isVisible().catch(()=>false)) await close.click();
      await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
      await page.waitForTimeout(400);
      const footer=page.locator('footer.store-footer');
      const box=await footer.boundingBox(); assert.ok(box && box.height>0 && box.y>=0 && box.y<680);
      // Screenshot pixels verify actual painting, not just DOM hit testing: the
      // pointer-events-none WebGL layer previously painted over a visible footer.
      const screen=await page.screenshot();
      const pixel=await sharp(screen).extract({left:width-10,top:Math.floor(box.y)+8,width:1,height:1}).removeAlpha().raw().toBuffer();
      assert.deepEqual([...pixel],[244,246,239]);
      await page.goto(`${server.baseUrl}/shop`);
      await page.locator('.shop-catalog__hero-stat').waitFor();
      assert.equal(await page.locator('.shop-catalog__ornament').count(),0);
      assert.match(await page.locator('.shop-catalog__hero-stat').innerText(),/মোট পণ্য|Total products/);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
      assert.deepEqual(errors,[]);
      await context.close();
    }
  } finally { await browser?.close(); await server.stop(); }
});
