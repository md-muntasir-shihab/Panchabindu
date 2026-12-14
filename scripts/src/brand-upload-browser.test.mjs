import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { loginAdmin, readWorkspace, startDisposableServer } from './admin-test-helpers.mjs';

test('logo and favicon uploads are labelled, sent with their own purposes and saved separately', {timeout:90000}, async()=>{
  const server=await startDisposableServer({label:'brand-upload'}); let browser;
  try {
    const session=await loginAdmin(server.baseUrl);
    browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined,args:['--no-sandbox']});
    const context=await browser.newContext({viewport:{width:1280,height:900}});
    const [name,value]=session.cookie.split(';')[0].split('='); await context.addCookies([{name,value,url:server.baseUrl}]);
    await context.addInitScript(csrf=>sessionStorage.setItem('bg_admin_csrf_token',csrf),session.csrfToken);
    const page=await context.newPage(); await page.goto(`${server.baseUrl}/admin`);
    await page.getByRole('region',{name:/^(Dashboard|ড্যাশবোর্ড)$/}).waitFor({timeout:60000});
    await page.locator('aside button',{hasText:/Control Center|কন্ট্রোল সেন্টার/i}).first().click();
    await page.locator('#store-section-storefront summary').click();
    const section=page.locator('#store-section-storefront');
    assert.match(await section.innerText(),/800 × 300|৮০০ × ৩০০/);
    assert.match(await section.innerText(),/512 × 512|৫১২ × ৫১২/);
    assert.match(await section.innerText(),/32–200|৩২–২০০/);
    for (const [id, size] of [['logoUrl','800 × 300 px'],['faviconUrl','512 × 512 px']]) {
      const field=section.locator(`#store-storefront-${id}`).locator('xpath=..');
      assert.equal(await field.locator(`#store-storefront-${id}-guide`).isVisible(), true);
      assert.match(await field.locator(`#store-storefront-${id}-guide`).innerText(),new RegExp(size));
      assert.equal(await field.locator('input[type=file]').getAttribute('aria-describedby'), `store-storefront-${id}-guide`);
    }
    const calls=[];
    await page.route('**/api/admin/brand-media',async route=>{
      const body=route.request().postData(); const purpose=/name="purpose"\r\n\r\n(\w+)/.exec(body)?.[1]; calls.push(purpose);
      await route.fulfill({status:200,json:{success:true,url:purpose==='logo'?'/assets/hero-handloom.jpg':'/favicon.svg'}});
    });
    const image={name:'test.png',mimeType:'image/png',buffer:Buffer.from('test data')};
    for(const id of ['logoUrl','faviconUrl']) {
      await section.locator(`#store-storefront-${id}`).locator('xpath=..').locator('input[type=file]').setInputFiles(image);
      await page.getByRole('status').filter({hasText:/Image uploaded|ছবি আপলোড হয়েছে/}).waitFor();
    }
    assert.deepEqual(calls,['logo','favicon']);
    assert.equal(await section.locator('#store-storefront-logoUrl').inputValue(),'/assets/hero-handloom.jpg');
    assert.equal(await section.locator('#store-storefront-faviconUrl').inputValue(),'/favicon.svg');
    const saved=page.waitForResponse(r=>r.url().endsWith('/api/admin/workspace')&&r.request().method()==='POST'&&r.request().postData()?.includes('update_storefront_content'));
    await page.getByRole('button',{name:/Save store changes|স্টোরের পরিবর্তন সেভ করুন/}).click(); assert.equal((await saved).status(),200);
    const ws=await readWorkspace(server.baseUrl,session); assert.equal(ws.siteSettings.storefront.logoUrl,'/assets/hero-handloom.jpg'); assert.equal(ws.siteSettings.storefront.faviconUrl,'/favicon.svg');
    const publicPage=await (await fetch(`${server.baseUrl}/api/page-data?pagePath=%2F`)).json(); assert.match(JSON.stringify(publicPage),/browser=1/);
    const icon=await fetch(`${server.baseUrl}/api/brand-icon?size=32&browser=1`), appIcon=await fetch(`${server.baseUrl}/api/brand-icon?size=32`);
    assert.equal(icon.status,200); assert.equal(appIcon.status,200);
    assert.notDeepEqual(Buffer.from(await icon.arrayBuffer()),Buffer.from(await appIcon.arrayBuffer()));
    await page.goto(`${server.baseUrl}/`);
    const headerLogo=page.locator('header img[src="/assets/hero-handloom.jpg"]').first(); await headerLogo.waitFor();
    await page.waitForFunction(() => {const image=document.querySelector('header img[src="/assets/hero-handloom.jpg"]'); return image && image.complete && image.naturalWidth > 0;});
    for (const width of [375,1280]) {
      await page.setViewportSize({width,height:900});
      const dimensions=await headerLogo.evaluate(el=>({natural:el.naturalWidth/el.naturalHeight,display:el.getBoundingClientRect().width/el.getBoundingClientRect().height}));
      assert.ok(Math.abs(dimensions.natural-dimensions.display)<0.02,`distorted logo at ${width}px`);
    }
    await context.close();
  } finally {await browser?.close(); await server.stop();}
});
