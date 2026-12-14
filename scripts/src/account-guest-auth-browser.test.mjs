import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { startDisposableServer } from './admin-test-helpers.mjs';

test('guest gate, real account registration and session invalidation follow the server', { timeout: 90000 }, async () => {
  const server=await startDisposableServer({label:'guest-account-auth'});
  let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined,args:['--no-sandbox']});
    const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
    await context.addInitScript(()=>sessionStorage.setItem('pb_install_prompt_dismissed','1'));
    const page=await context.newPage(),errors=[]; page.on('pageerror',e=>errors.push(e.message));
    await page.goto(`${server.baseUrl}/account`);
    const nav=page.getByRole('navigation',{name:/অ্যাকাউন্ট মেনু|Account navigation/}); await nav.waitFor();
    await page.getByText(/গেস্ট অ্যাকাউন্ট|Guest Account/).waitFor();
    for(const name of [/অর্ডার স্ট্যাটাস|Order Status/,/হিস্ট্রি|History/,/প্রোফাইল ও ঠিকানা|Profile & Addresses/]) {
      await nav.getByRole('button',{name}).click();
      const prompt=page.getByRole('dialog',{name:/আপনার অ্যাকাউন্ট তৈরি করুন|Create your account/}); await prompt.waitFor();
      await prompt.getByRole('button',{name:'Close'}).click(); await prompt.waitFor({state:'hidden'});
    }
    await nav.getByRole('button',{name:/হিস্ট্রি|History/}).click();
    const prompt=page.getByRole('dialog',{name:/আপনার অ্যাকাউন্ট তৈরি করুন|Create your account/});
    await prompt.getByRole('button',{name:/অ্যাকাউন্ট তৈরি করুন|Create account/}).click();
    await page.locator('#account-login-identifier').fill('guest-audit@example.com');
    await page.locator('#account-login-password').fill('secure password audit');
    const post=page.waitForResponse(res=>res.url().endsWith('/api/account/orders') && res.request().method()==='POST');
    await page.locator('#account-login-password').locator('xpath=ancestor::form').getByRole('button',{name:/অ্যাকাউন্ট তৈরি করুন|Create Account/}).click();
    assert.equal((await post).status(),200);
    await page.getByText(/লগইন করা আছে|Signed in/).waitFor();
    await nav.getByRole('button',{name:/প্রোফাইল ও ঠিকানা|Profile & Addresses/}).click();
    await page.locator('#customer-2fa-section').waitFor();
    // Revoke the real cookie via the server, then trigger the account's session refresh.
    const result=await page.evaluate(async()=>{let r=await fetch('/api/account/orders',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'logout'})});return r.status});
    assert.equal(result,200);
    await page.locator('header button[title]').filter({hasText:/BN|EN/}).first().click();
    await page.getByText(/গেস্ট অ্যাকাউন্ট|Guest Account/).waitFor();
    assert.equal(await page.locator('#customer-2fa-section').count(),0);
    await page.getByRole('navigation',{name:/অ্যাকাউন্ট মেনু|Account navigation/}).getByRole('button',{name:/উইশলিস্ট|পছন্দের তালিকা|Wishlist/}).click();
    assert.equal(await page.getByRole('dialog',{name:/আপনার অ্যাকাউন্ট তৈরি করুন|Create your account/}).count(),0);
    assert.deepEqual(errors,[]); await context.close();
  } finally { await browser?.close(); await server.stop(); }
});
