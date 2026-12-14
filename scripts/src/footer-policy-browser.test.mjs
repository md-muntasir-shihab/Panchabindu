import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { startDisposableServer } from './admin-test-helpers.mjs';

test('footer links route correctly and cookie settings reopen on mobile and desktop', { timeout: 90000 }, async () => {
  const server = await startDisposableServer({ label:'footer-policy-browser' });
  let browser;
  try {
    browser = await chromium.launch({ executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined, args:['--no-sandbox'] });
    for (const width of [320,768,1440]) {
      const context = await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
      const page=await context.newPage(), errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      await page.goto(`${server.baseUrl}/shop`);
      const footer=page.locator('footer.store-footer'); await footer.waitFor();
      const dismiss=page.getByRole('button',{name:/পরে দেখব|Maybe later/});
      if (await dismiss.isVisible().catch(()=>false)) await dismiss.click();
      const consent=page.getByRole('dialog',{name:/কুকিজ ও পরিসংখ্যান|Cookies & stats/});
      if(await consent.isVisible().catch(()=>false)){await consent.getByRole('button',{name:/না, দরকার নেই|Decline/}).click();await consent.waitFor({state:'hidden'});}
      assert.equal(await footer.getByRole('link',{name:'আমাদের সম্পর্কে'}).getAttribute('href'),'/about');
      for(const [name,slug] of [['গোপনীয়তা নীতি','privacy'],['রিটার্ন ও রিফান্ড নীতি','return_policy'],['শর্তাবলী','terms']]) {
        const link=footer.getByRole('link',{name}); assert.equal(await link.getAttribute('href'),`/legal/${slug}`);
        const response=await page.request.get(`${server.baseUrl}/api/page-data?${new URLSearchParams({pagePath:`/legal/${slug}`})}`);
        assert.equal((await response.json()).data.page,'legal');
      }
      await footer.getByRole('button',{name:'কুকি সেটিংস'}).click(); await consent.waitFor();
      await consent.getByRole('button',{name:/না, দরকার নেই|Decline/}).click(); await consent.waitFor({state:'hidden'});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
      await footer.getByRole('link',{name:'আমাদের সম্পর্কে'}).click(); await page.waitForURL('**/about'); await page.locator('#contact-story-heading').waitFor();
      assert.deepEqual(errors,[]); await context.close();
    }
  } finally { await browser?.close(); await server.stop(); }
});
