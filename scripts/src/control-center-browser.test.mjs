import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { loginAdmin, readWorkspace, startDisposableServer } from './admin-test-helpers.mjs';

test('control center retains draft across tabs and publishes edited content', {timeout: 90000}, async () => {
  const server=await startDisposableServer({label:'control-center-ui'}); let browser;
  try {
    const session=await loginAdmin(server.baseUrl);
    browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined,args:['--no-sandbox']});
    const context=await browser.newContext({viewport:{width:1280,height:900},reducedMotion:'reduce'});
    const [name,value]=session.cookie.split(';')[0].split('='); await context.addCookies([{name,value,url:server.baseUrl}]);
    await context.addInitScript(csrf=>sessionStorage.setItem('bg_admin_csrf_token',csrf),session.csrfToken);
    const page=await context.newPage(); const errors=[]; page.on('pageerror',e=>errors.push(e.message));
    await page.goto(`${server.baseUrl}/admin`,{waitUntil:'domcontentloaded'});
    await page.getByRole('region',{name:/^(Dashboard|ড্যাশবোর্ড)$/}).waitFor({timeout:60000});
    const control=page.locator('aside button',{hasText:/Control Center|কন্ট্রোল সেন্টার/i}).first();
    if (!(await control.isVisible())) {
      const parents=page.locator('aside button'); console.log('Sidebar:',await parents.allTextContents());
    }
    await control.click();
    const field=page.locator('#store-brandNameEn'); await field.waitFor();
    const before=(await readWorkspace(server.baseUrl,session)).siteSettings.legalPages.about;
    const policy=page.locator('#store-section-legalPages'); await policy.locator('summary').first().click();
    assert.equal(await policy.locator('#store-legalPages-about-contentBn').count(),0);
    assert.equal(await policy.locator('#store-legalPages-about-titleBn').count(),1);
    assert.equal(await policy.getByRole('link',{name:/Edit About page content|পরিচিতির মূল লেখা সম্পাদনা করুন/}).count(),1);
    await field.fill('Control Center Test Store');
    await page.getByRole('tab',{name:/Branding, Courier|ব্র্যান্ডিং, কুরিয়ার/}).click();
    await page.getByRole('tab',{name:/Store Design & Content|স্টোর ডিজাইন ও কনটেন্ট/}).click();
    assert.equal(await field.inputValue(),'Control Center Test Store');
    const quick=page.getByRole('link',{name:/Hero banners|হোমপেজ ব্যানার/}).first(); await quick.click();
    assert.equal(await page.locator('#store-section-heroBanners').evaluate(el=>el.open),true);
    const saved=page.waitForResponse(r=>r.url().endsWith('/api/admin/workspace')&&r.request().method()==='POST'&&r.request().postData()?.includes('update_storefront_content'));
    await page.getByRole('button',{name:/Save store changes|স্টোরের পরিবর্তন সেভ করুন/}).click();
    assert.equal((await saved).status(),200);
    await page.getByRole('status').filter({hasText:/Store settings saved|স্টোরের সেটিংস সেভ হয়েছে/}).waitFor();
    assert.equal((await readWorkspace(server.baseUrl,session)).siteSettings.brandNameEn,'Control Center Test Store');
    assert.deepEqual((await readWorkspace(server.baseUrl,session)).siteSettings.legalPages.about,before);
    const publicData=await (await fetch(`${server.baseUrl}/api/page-data?pagePath=%2F`)).json();
    assert.equal(publicData.data.props.siteSettings.brandNameEn,'Control Center Test Store');
    const editor=page.locator('#store-about-editor');
    await editor.getByLabel('Story Title (English) *').fill('A browser tested story');
    const aboutSave=page.waitForResponse(r=>r.url().endsWith('/api/admin/workspace')&&r.request().method()==='POST'&&r.request().postData()?.includes('update_about_contact_settings'));
    await editor.getByRole('button',{name:/Save About & Contact Content|পরিচিতি ও যোগাযোগের লেখা সেভ করুন/}).click();
    assert.equal((await aboutSave).status(),200);
    await editor.getByRole('status').waitFor();
    const about=await (await fetch(`${server.baseUrl}/api/page-data?pagePath=%2Fabout`)).json();
    assert.equal(about.data.props.siteSettings.aboutContactPage.storyTitleEn,'A browser tested story');
    await page.reload(); await page.getByRole('region',{name:/^(Dashboard|ড্যাশবোর্ড)$/}).waitFor({timeout:60000});
    await page.locator('aside button',{hasText:/Control Center|কন্ট্রোল সেন্টার/i}).first().click(); await page.locator('#store-brandNameEn').waitFor();
    assert.equal(await page.locator('#store-brandNameEn').inputValue(),'Control Center Test Store');
    assert.deepEqual(errors,[]); await context.close();
  } finally {await browser?.close(); await server.stop();}
});

test('control center has one page title and usable responsive navigation', {timeout: 90000}, async () => {
  const server=await startDisposableServer({label:'control-center-responsive'}); let browser;
  try {
    const session=await loginAdmin(server.baseUrl);
    browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined,args:['--no-sandbox']});
    for (const width of [390, 1280]) {
      const context=await browser.newContext({viewport:{width,height:800},reducedMotion:'reduce'});
      const [name,value]=session.cookie.split(';')[0].split('='); await context.addCookies([{name,value,url:server.baseUrl}]);
      await context.addInitScript(csrf=>sessionStorage.setItem('bg_admin_csrf_token',csrf),session.csrfToken);
      const page=await context.newPage();
      await page.goto(`${server.baseUrl}/admin`);
      await page.getByRole('region',{name:/^(Dashboard|ড্যাশবোর্ড)$/}).waitFor({timeout:60000});
      if (width < 1024) await page.getByRole('button',{name:/Open Sidebar Menu|সাইডবার মেনু/}).click();
      await page.locator('aside button',{hasText:/Control Center|কন্ট্রোল সেন্টার/i}).first().click();
      await page.locator('#store-brandNameEn').waitFor();
      assert.equal(await page.locator('.control-center h1').count(),0);
      assert.equal(await page.getByRole('tablist',{name:/Control center sections|কন্ট্রোল সেন্টার সেকশন/}).getByRole('tab').count(),4);
      for (const name of [/Branding, Courier|ব্র্যান্ডিং, কুরিয়ার/, /Credential Vault|ক্রেডেনশিয়াল ভল্ট/, /Cron Jobs|ক্রন জবস/, /Store Design & Content|স্টোর ডিজাইন ও কনটেন্ট/]) {
        const tab=page.getByRole('tab',{name}); await tab.click(); assert.equal(await tab.getAttribute('aria-selected'),'true');
      }
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
      await context.close();
    }
  } finally { await browser?.close(); await server.stop(); }
});
