import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { loginAdmin, readWorkspace, startDisposableServer } from './admin-test-helpers.mjs';

test('about album upload, permanent social examples and real save progress', {timeout:90000}, async()=>{
  const server=await startDisposableServer({label:'about-social-progress'}); let browser;
  try {
    const session=await loginAdmin(server.baseUrl);
    browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined,args:['--no-sandbox']});
    const context=await browser.newContext({viewport:{width:1280,height:900},reducedMotion:'reduce'});
    const [name,value]=session.cookie.split(';')[0].split('='); await context.addCookies([{name,value,url:server.baseUrl}]);
    await context.addInitScript(csrf=>{sessionStorage.setItem('bg_admin_csrf_token',csrf);sessionStorage.setItem('pb_install_prompt_dismissed','1')},session.csrfToken);
    const page=await context.newPage(); const errors=[]; page.on('pageerror',e=>errors.push(e.message));
    await page.goto(`${server.baseUrl}/admin`); await page.getByRole('region',{name:/^(Dashboard|ড্যাশবোর্ড)$/}).waitFor({timeout:60000});
    await page.locator('aside button',{hasText:/Control Center|কন্ট্রোল সেন্টার/i}).first().click();
    await page.getByRole('link',{name:/About photo uploads|পরিচিতির ছবি আপলোড/}).click();
    const album=page.locator('#store-album'); await album.waitFor();
    await album.getByRole('button',{name:/Add item|নতুন আইটেম যোগ করুন/}).click();
    assert.match(await album.innerText(),/1200 × 1200|১২০০ × ১২০০/);
    let purpose;
    await page.route('**/api/admin/brand-media',async route=>{purpose=/name="purpose"\r\n\r\n(\w+)/.exec(route.request().postData())?.[1]; await route.fulfill({json:{success:true,url:'/assets/hero-handloom.jpg'}})});
    await album.locator('input[type=file]').setInputFiles({name:'album.png',mimeType:'image/png',buffer:Buffer.from('mock')});
    await page.getByRole('status').filter({hasText:/Image uploaded|ছবি আপলোড হয়েছে/}).waitFor(); assert.equal(purpose,'album');
    const social=page.locator('#store-socials');
    for(const platform of ['Facebook','Instagram','X','LinkedIn','WhatsApp Channel','Telegram','Threads']) assert.equal(await social.locator(`[id="social-preset-${platform}"]`).count(),1);
    // A mismatched URL must not make the same saved item appear in two presets.
    await social.locator('[id="social-preset-Facebook"]').fill('https://instagram.com/mismatched');
    assert.equal(await social.locator('[id="social-preset-Instagram"]').inputValue(),'');
    await social.locator('[id="social-preset-Facebook"]').fill('https://facebook.com/panchabindu.test');
    let failSave=false;
    await page.route('**/api/admin/workspace', async route=>{
      if(route.request().method()==='POST' && route.request().postData()?.includes('update_storefront_content')) {
        await new Promise(resolve=>setTimeout(resolve,1000));
        if (failSave) return route.fulfill({status:503,json:{success:false,errorBn:'পরীক্ষায় সেভ ব্যর্থ',errorEn:'Test save failed'}});
      }
      await route.continue();
    });
    const save=page.getByRole('button',{name:/Save store changes|স্টোরের পরিবর্তন সেভ করুন/});
    await save.click(); const pending=page.locator('button[aria-busy=true]'); await pending.getByRole('progressbar').waitFor(); assert.equal(await pending.getAttribute('aria-busy'),'true');
    await page.getByRole('status').filter({hasText:/Store settings saved|স্টোরের সেটিংস সেভ হয়েছে/}).waitFor();
    assert.equal(await page.getByRole('progressbar').count(),0);
    const saved=(await readWorkspace(server.baseUrl,session)).siteSettings;
    assert.equal(saved.storefront.contactAlbum[0].imageUrl,'/assets/hero-handloom.jpg');
    assert.equal(saved.storefront.socialLinks.find(x=>x.labelEn==='Facebook').href,'https://facebook.com/panchabindu.test');
    assert.equal(saved.storefront.socialLinks.some(x=>x.labelEn==='Instagram'),false);
    failSave=true; await social.locator('[id="social-preset-Instagram"]').fill('https://instagram.com/example');
    await page.getByRole('button',{name:/Save store changes|স্টোরের পরিবর্তন সেভ করুন/}).click();
    await page.locator('button[aria-busy=true]').getByRole('progressbar').waitFor();
    await page.getByRole('alert').filter({hasText:/Test save failed|পরীক্ষায় সেভ ব্যর্থ/}).waitFor();
    assert.equal(await page.getByRole('progressbar').count(),0);
    assert.equal(await social.locator('[id="social-preset-Instagram"]').inputValue(),'https://instagram.com/example');
    assert.equal((await readWorkspace(server.baseUrl,session)).siteSettings.storefront.socialLinks.some(x=>x.labelEn==='Instagram'),false);
    const about=await (await fetch(`${server.baseUrl}/api/page-data?pagePath=%2Fabout`)).json();
    assert.equal(about.data.props.siteSettings.storefront.contactAlbum[0].imageUrl,'/assets/hero-handloom.jpg');
    await page.goto(`${server.baseUrl}/contact`);
    const facebook=page.locator('a[href="https://facebook.com/panchabindu.test"]').first(); await facebook.waitFor();
    assert.deepEqual(errors,[]); await context.close();
  } finally {await browser?.close(); await server.stop();}
});
