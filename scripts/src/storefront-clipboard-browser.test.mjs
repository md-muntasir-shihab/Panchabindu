import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { startDisposableServer } from './admin-test-helpers.mjs';

test('blocked, missing and successful clipboard actions have accurate feedback without runtime errors', { timeout: 90000 }, async () => {
  const server = await startDisposableServer({ label:'clipboard-ui' });
  let browser;
  try {
    browser = await chromium.launch({ executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined, args:['--no-sandbox'] });
    const response=await fetch(`${server.baseUrl}/api/page-data?pagePath=%2F`);
    const data=await response.json();
    const slug=data.data.props.products[0].slug;
    for (const mode of ['blocked','missing','success']) {
      const context=await browser.newContext({ viewport:{width:390,height:844}, reducedMotion:'reduce' });
      await context.addInitScript(mode => {
        sessionStorage.setItem('pb_install_prompt_dismissed', '1');
        const clipboard = mode === 'missing' ? undefined : {writeText: mode === 'blocked' ? () => Promise.reject(new DOMException('Permissions policy blocked clipboard', 'NotAllowedError')) : async text => { window.__copied = text; }};
        Object.defineProperty(navigator, 'clipboard', { configurable:true, value:clipboard });
      }, mode);
      const page=await context.newPage();
      const errors=[];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(server.baseUrl);
      const installClose=page.getByRole('button',{name:/বন্ধ করুন|Dismiss/}).last();
      if (await installClose.isVisible().catch(()=>false)) await installClose.click();
      const coupon=page.getByRole('button',{name:/কুপন কোড .* কপি করুন|Copy promo code/});
      await coupon.waitFor();
      await coupon.click();
      const couponInput=page.getByRole('textbox',{name:/কপি করার কুপন কোড|Coupon code to copy/});
      if (mode==='success') {
        assert.equal(await couponInput.count(),0);
        assert.ok(await page.evaluate(()=>window.__copied));
      } else {
        await couponInput.waitFor();
        assert.ok(await couponInput.inputValue());
        await couponInput.focus();
        assert.equal(await couponInput.evaluate(e=>e.selectionEnd-e.selectionStart),(await couponInput.inputValue()).length);
      }
      await page.goto(`${server.baseUrl}/product/${slug}`);
      if (await installClose.isVisible().catch(()=>false)) await installClose.click();
      const share=page.getByRole('button',{name:/^শেয়ার$|^Share$/});
      await share.waitFor(); await share.click();
      const shareInput=page.getByRole('textbox',{name:/শেয়ার করার লিংক|Link to share/});
      if (mode==='success') {
        await page.getByRole('button',{name:/লিংক কপি হয়েছে|Link Copied/}).waitFor();
        assert.match(await page.evaluate(()=>window.__copied), /\/product\//);
        assert.equal(await shareInput.count(),0);
      } else { await shareInput.waitFor(); assert.match(await shareInput.inputValue(), /\/product\//); }
      assert.deepEqual(errors,[]);
      await context.close();
    }
  } finally { await browser?.close(); await server.stop(); }
});
