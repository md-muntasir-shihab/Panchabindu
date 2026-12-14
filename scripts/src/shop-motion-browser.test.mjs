import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { startDisposableServer } from './admin-test-helpers.mjs';

test('frameless product cards animate successful wishlist/cart additions and respect reduced motion', {timeout:90000}, async()=>{
  const server=await startDisposableServer({label:'shop-motion'}); let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined,args:['--no-sandbox']});
    for (const width of [375,1280]) {
      const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'no-preference'});
      await context.addInitScript(()=>sessionStorage.setItem('pb_install_prompt_dismissed','1'));
      const page=await context.newPage(); let errors=[]; page.on('pageerror',e=>errors.push(e.message));
      await page.goto(`${server.baseUrl}/shop`); const card=page.locator('.shop-catalog__grid article').filter({has:page.locator('button[aria-pressed]')}).first(); await card.waitFor();
      assert.equal(await card.evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');
      assert.equal(await card.locator('.store-product-media').evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');
      const wish=card.locator('button[aria-pressed]'); await wish.click(); assert.equal(await wish.getAttribute('aria-pressed'),'true');
      await page.locator('.store-flying-item').waitFor({state:'visible',timeout:3000});
      await page.locator('.store-flying-item').waitFor({state:'detached'});
      await wish.click(); assert.equal(await wish.getAttribute('aria-pressed'),'false'); assert.equal(await page.locator('.store-flying-item').count(),0);
      const add=card.getByRole('button',{name:/Add to Cart|কার্টে যোগ/}).last();
      if(width>=640) await card.hover(); await add.click();
      await page.locator('.store-flying-item').waitFor({state:'visible',timeout:3000});
      assert.ok(await page.getByRole('dialog').count() > 0);
      assert.deepEqual(errors,[]); await context.close();
    }
    const reduced=await browser.newContext({viewport:{width:1280,height:900},reducedMotion:'reduce'});
    await reduced.addInitScript(()=>sessionStorage.setItem('pb_install_prompt_dismissed','1'));
    const page=await reduced.newPage(); await page.goto(`${server.baseUrl}/shop`);
    const wish=page.locator('.shop-catalog__grid article button[aria-pressed]').first(); await wish.waitFor(); await wish.click();
    assert.equal(await wish.getAttribute('aria-pressed'),'true'); assert.equal(await page.locator('.store-flying-item').count(),0);
    await reduced.close();
  } finally {await browser?.close(); await server.stop();}
});
