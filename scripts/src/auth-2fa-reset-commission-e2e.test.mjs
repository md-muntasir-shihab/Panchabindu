// Dedicated isolated Playwright E2E verification for the 5 production fixes:
//   1. /admin Login + Full TOTP 2FA Lifecycle (with Bangla digits ০-৯) + Logout/Relogin + Disable
//   2. /vendor Login + Optional 2FA + Rotated CSRF Continuity + Logout/Relogin + Disable
//   3. /account Customer Register + 2FA (Bangla digits) + MFA Challenge Login + Disable
//   4. Supabase "/" Site URL Recovery Callback -> /reset-password Redirect & Expired-Link Fallback
//   5. /admin Product Studio Fixed-Taka Commission UI + Print Engine Part 3 & Vendor Commission History
//
// Runs strictly against an isolated disposable server backed by the production build
// (`built: true`, temp fixture dir in os.tmpdir()); never touches production or repo `.data/`.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { chromium } from 'playwright';
import {
  ADMIN_PASSWORD,
  ADMIN_USERNAME,
  ROTATED_ADMIN_PASSWORD,
  startDisposableServer,
} from './admin-test-helpers.mjs';

const VENDOR_USERNAME = 'rupganj_vendor';
const VENDOR_PASSWORD = 'VendorAudit#2026!Secret99';
const ROTATED_VENDOR_PASSWORD = 'VendorAuditRotated#2026!99';

const BANGLA_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
function toBanglaDigits(asciiDigits) {
  return String(asciiDigits).replace(/[0-9]/g, (d) => BANGLA_DIGITS[Number(d)]);
}

/** Pure RFC 4648 Base32 decode + RFC 6238 HMAC-SHA1 6-digit TOTP (30s period). */
function decodeBase32(input) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = String(input).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const ch of clean) {
    const idx = alphabet.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function generateTotp(base32Secret, timestampMs = Date.now()) {
  const key = decodeBase32(base32Secret);
  const counter = Math.floor(timestampMs / 1000 / 30);
  const msg = Buffer.alloc(8);
  msg.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  msg.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    (((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff)) %
    1_000_000;
  return String(code).padStart(6, '0');
}

function attachPageGuards(page, baseUrl, errors) {
  page.on('pageerror', (err) => errors.page.push(String(err)));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    // Unauthenticated probe 401s on initial portal load are expected before login
    if (/status of 401/i.test(text) || /Failed to load resource.*401/i.test(text)) return;
    errors.console.push(text);
  });
  page.on('response', (res) => {
    const url = res.url();
    if (!url.startsWith(baseUrl)) return;
    if (res.status() >= 500) {
      errors.server.push(`${res.status()} ${res.request().method()} ${url}`);
    }
  });
}

async function assertZeroOverflow(page, label) {
  const overflow = await page.evaluate(
    () => Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))
  );
  assert.ok(overflow <= 1, `[${label}] expected <=1px horizontal overflow, got ${overflow}px`);
}

async function extractBase32SecretFromSetup(setupContainer) {
  const qrSvg = setupContainer.locator('svg').first();
  await qrSvg.waitFor({ state: 'visible', timeout: 10_000 });
  const box = await qrSvg.boundingBox();
  assert.ok(box && box.width >= 100 && box.height >= 100, `QR <svg> must be visible >=100px, got ${JSON.stringify(box)}`);
  const codeEl = setupContainer.locator('code').first();
  if (await codeEl.isVisible().catch(() => false)) {
    const codeText = ((await codeEl.textContent()) || '').replace(/\s+/g, '').trim();
    if (/^[A-Z2-7]{16,64}$/.test(codeText)) return codeText;
  }
  const text = (await setupContainer.textContent()) || '';
  const match = text.match(/[A-Z2-7]{16,64}/);
  assert.ok(match, `Manual Base32 TOTP secret not found inside TwoFactorSetup: ${text.slice(0, 300)}`);
  return match[0];
}

async function openAdminTab(page, labelRegex) {
  const collapsed = page.locator('aside button[aria-controls^="admin-nav-"][aria-expanded="false"]');
  const count = await collapsed.count();
  for (let i = 0; i < count; i += 1) {
    await collapsed.nth(0).click().catch(() => {});
  }
  const btn = page.locator('aside button').filter({ hasText: labelRegex }).first();
  await btn.waitFor({ state: 'visible', timeout: 10_000 });
  await btn.click();
}

let server;
let browser;

test.before(async () => {
  server = await startDisposableServer({
    label: 'auth-2fa-reset-comm',
    vendorPassword: VENDOR_PASSWORD,
    built: true,
  });
  browser = await chromium.launch({ headless: true });
});

test.after(async () => {
  if (browser) await browser.close();
  if (server) await server.stop();
});

test('1. /admin Login + 2FA Full Lifecycle (Bangla digits ০-৯) + Relogin + Disable', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors = { console: [], page: [], server: [] };
  attachPageGuards(page, server.baseUrl, errors);

  try {
    await page.goto(`${server.baseUrl}/admin`, { waitUntil: 'domcontentloaded' });
    await page.locator('input[placeholder*="username" i], input[placeholder*="ইউজারনেম"]').first().waitFor({ state: 'visible', timeout: 15_000 });
    await page.locator('input[placeholder*="username" i], input[placeholder*="ইউজারনেম"]').first().fill(ADMIN_USERNAME);
    await page.locator('input[type="password"]').first().fill(ADMIN_PASSWORD);
    await page.locator('button[type="submit"]').first().click();

    // Handle first-login password rotation gate if active
    const newPassInput = page.locator('input[placeholder*="Min 12" i], input[autocomplete="new-password"]').first();
    const profileBtn = page.locator('button[aria-label="Profile & 2FA"], button[aria-label="প্রোফাইল ও 2FA"]').first();
    await Promise.race([
      newPassInput.waitFor({ state: 'visible', timeout: 15_000 }),
      profileBtn.waitFor({ state: 'visible', timeout: 15_000 }),
    ]);

    let activeAdminPassword = ADMIN_PASSWORD;
    if (await newPassInput.isVisible().catch(() => false)) {
      await newPassInput.fill(ROTATED_ADMIN_PASSWORD);
      activeAdminPassword = ROTATED_ADMIN_PASSWORD;
      await page.locator('button[type="submit"]').first().click();
      await profileBtn.waitFor({ state: 'visible', timeout: 15_000 });
    }
    await assertZeroOverflow(page, 'admin-authenticated');

    // Open Profile & 2FA sheet
    await profileBtn.click();
    const sheet = page.locator('[role="dialog"]').last();
    await sheet.waitFor({ state: 'visible', timeout: 10_000 });

    // Enter current password and start 2FA setup
    await sheet.locator('input[autocomplete="current-password"]').first().fill(activeAdminPassword);
    await sheet.getByRole('button', { name: /Set up Free 2FA|ফ্রি 2FA সেটআপ শুরু করুন/i }).click();

    const setup = sheet.locator('[data-testid="two-factor-setup"]');
    await setup.waitFor({ state: 'visible', timeout: 10_000 });
    const secret = await extractBase32SecretFromSetup(setup);

    // Step -1 TOTP mapped to Bangla digits ০-৯ (proves Bangla normalization + window: 2 tolerance)
    const now = Date.now();
    const codeEnableBangla = toBanglaDigits(generateTotp(secret, now - 30_000));
    const totpInput = setup.locator('input[autocomplete="one-time-code"], input[inputmode="numeric"]').first();
    await totpInput.fill(codeEnableBangla);
    const normalizedVal = await totpInput.inputValue();
    assert.match(normalizedVal, /^[0-9]{6}$/, `Bangla TOTP input must normalize to 6 ASCII digits, got "${normalizedVal}"`);

    await setup.locator('button').filter({ hasText: /Verify|Enable|সক্রিয়|যাচাই/i }).last().click();
    await sheet.getByText(/Recovery|ব্যাকআপ কোড|Backup Codes/i).first().waitFor({ state: 'visible', timeout: 10_000 });

    // Close sheet and logout
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    await page.locator('button[aria-label="Logout"], button[aria-label="লগআউট"]').first().click();
    await page.locator('input[placeholder*="username" i], input[placeholder*="ইউজারনেম"]').first().waitFor({ state: 'visible', timeout: 10_000 });

    // Log back in with password + step 0 TOTP (Bangla digits)
    await page.locator('input[placeholder*="username" i], input[placeholder*="ইউজারনেম"]').first().fill(ADMIN_USERNAME);
    await page.locator('input[type="password"]').first().fill(activeAdminPassword);
    const totpSelector = 'input[autocomplete="one-time-code"], input[placeholder*="TOTP" i], input[placeholder*="123456"]';
    const loginTotp = page.locator(totpSelector).first();
    const hadTotpBeforeSubmit = await loginTotp.isVisible().catch(() => false);
    if (hadTotpBeforeSubmit) {
      await loginTotp.fill(toBanglaDigits(generateTotp(secret, now)));
    }
    await page.locator('button[type="submit"]').first().click();
    // If TOTP input wasn't visible before submit, wait for either login success or server 2FA challenge
    if (!hadTotpBeforeSubmit) {
      await Promise.race([
        profileBtn.waitFor({ state: 'visible', timeout: 10_000 }),
        loginTotp.waitFor({ state: 'visible', timeout: 10_000 }),
      ]);
      if (await loginTotp.isVisible().catch(() => false)) {
        await loginTotp.fill(toBanglaDigits(generateTotp(secret, now)));
        await page.locator('button[type="submit"]').first().click();
      }
    }
    await profileBtn.waitFor({ state: 'visible', timeout: 15_000 });

    // Disable 2FA cleanly using step +1 TOTP
    await profileBtn.click();
    const sheet2 = page.locator('[role="dialog"]').last();
    await sheet2.waitFor({ state: 'visible', timeout: 10_000 });
    await sheet2.locator('input[autocomplete="current-password"]').first().fill(activeAdminPassword);
    await sheet2.getByRole('button', { name: /^(Disable 2FA|2FA বন্ধ করুন)$/i }).click();
    await sheet2.locator('input[autocomplete="one-time-code"]').first().fill(generateTotp(secret, now + 30_000));
    await sheet2.getByRole('button', { name: /Confirm Disable 2FA|নিশ্চিত করে 2FA বন্ধ করুন/i }).click();
    await sheet2.getByRole('button', { name: /Set up Free 2FA|ফ্রি 2FA সেটআপ শুরু করুন/i }).waitFor({ state: 'visible', timeout: 10_000 });

    assert.deepEqual(errors.page, [], `Page errors: ${errors.page.join('; ')}`);
    assert.deepEqual(errors.console, [], `Console errors: ${errors.console.join('; ')}`);
    assert.deepEqual(errors.server, [], `Server 5xx errors: ${errors.server.join('; ')}`);
  } finally {
    await context.close();
  }
});

test('2. /vendor Login + Optional 2FA + Rotated CSRF Continuity + Relogin + Disable', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors = { console: [], page: [], server: [] };
  attachPageGuards(page, server.baseUrl, errors);

  try {
    await page.goto(`${server.baseUrl}/vendor`, { waitUntil: 'domcontentloaded' });
    await page.locator('input[type="text"], input[autocomplete="username"]').first().waitFor({ state: 'visible', timeout: 15_000 });
    await page.locator('input[type="text"], input[autocomplete="username"]').first().fill(VENDOR_USERNAME);
    await page.locator('input[type="password"]').first().fill(VENDOR_PASSWORD);
    await page.locator('button[type="submit"]').first().click();

    const logoutBtn = page.getByRole('button', { name: /Log out|লগআউট/i }).first();
    const newPassInput = page.locator('input[autocomplete="new-password"]').first();
    await Promise.race([
      logoutBtn.waitFor({ state: 'visible', timeout: 15_000 }),
      newPassInput.waitFor({ state: 'visible', timeout: 15_000 }),
    ]);

    let activeVendorPassword = VENDOR_PASSWORD;
    if (await newPassInput.isVisible().catch(() => false)) {
      await newPassInput.fill(ROTATED_VENDOR_PASSWORD);
      activeVendorPassword = ROTATED_VENDOR_PASSWORD;
      await page.locator('button[type="submit"]').first().click();
      await logoutBtn.waitFor({ state: 'visible', timeout: 15_000 });
    }
    await assertZeroOverflow(page, 'vendor-authenticated');

    // Go to Profile tab -> AccountSecurity
    await page.getByRole('button', { name: /^Profile$|^প্রোফাইল$/i }).first().click();
    const securitySummary = page.locator('summary').filter({ hasText: /My Profile, Password & 2FA|নিজস্ব প্রোফাইল, পাসওয়ার্ড ও 2FA/i }).first();
    if (await securitySummary.isVisible().catch(() => false)) {
      const isOpen = await securitySummary.evaluate((el) => el.closest('details')?.open === true);
      if (!isOpen) await securitySummary.click();
    }

    await page.locator('input[autocomplete="current-password"]').first().fill(activeVendorPassword);
    await page.getByRole('button', { name: /Set up Free 2FA|ফ্রি 2FA সেটআপ শুরু করুন/i }).click();

    const setup = page.locator('[data-testid="two-factor-setup"]');
    await setup.waitFor({ state: 'visible', timeout: 10_000 });
    const secret = await extractBase32SecretFromSetup(setup);

    const now = Date.now();
    await setup.locator('input[autocomplete="one-time-code"], input[inputmode="numeric"]').first().fill(generateTotp(secret, now - 30_000));
    await setup.locator('button').filter({ hasText: /Verify|Enable|সক্রিয়|যাচাই/i }).last().click();
    await page.getByText(/Recovery|ব্যাকআপ কোড|Backup Codes/i).first().waitFor({ state: 'visible', timeout: 10_000 });

    // Verify rotated CSRF token works immediately on a subsequent authenticated Vendor Portal POST (Support ticket)
    await page.getByRole('button', { name: /^Support$|^সহায়তা$/i }).first().click();
    const subjectInput = page.locator('#support-ticket-subject');
    await subjectInput.waitFor({ state: 'visible', timeout: 10_000 });
    const supportRespPromise = page.waitForResponse(
      (res) => res.url().includes('/api/vendor/support') && res.request().method() === 'POST',
      { timeout: 10_000 }
    );
    await subjectInput.fill('CSRF rotation check after 2FA');
    await page.locator('#support-ticket-message').fill('Verifying vendor session CSRF continuity after enabling TOTP.');
    await page.getByRole('button', { name: /Create ticket|টিকিট তৈরি করুন/i }).first().click();
    const supportResp = await supportRespPromise;
    assert.ok(
      supportResp.status() >= 200 && supportResp.status() < 300,
      `Vendor POST after 2FA rotation must not fail CSRF (got HTTP ${supportResp.status()})`
    );

    // Logout & re-login with TOTP
    await logoutBtn.click();
    await page.locator('input[type="text"], input[autocomplete="username"]').first().waitFor({ state: 'visible', timeout: 10_000 });
    await page.locator('input[type="text"], input[autocomplete="username"]').first().fill(VENDOR_USERNAME);
    await page.locator('input[type="password"]').first().fill(activeVendorPassword);
    const vTotp = page.locator('input[autocomplete="one-time-code"], input[placeholder*="TOTP" i], input[placeholder*="123456"]').first();
    const vHadTotp = await vTotp.isVisible().catch(() => false);
    if (vHadTotp) {
      await vTotp.fill(generateTotp(secret, now));
    }
    await page.locator('button[type="submit"]').first().click();
    if (!vHadTotp) {
      await Promise.race([
        logoutBtn.waitFor({ state: 'visible', timeout: 10_000 }),
        vTotp.waitFor({ state: 'visible', timeout: 10_000 }),
      ]);
      if (await vTotp.isVisible().catch(() => false)) {
        await vTotp.fill(generateTotp(secret, now));
        await page.locator('button[type="submit"]').first().click();
      }
    }
    await logoutBtn.waitFor({ state: 'visible', timeout: 15_000 });

    // Disable optional vendor 2FA cleanly
    await page.getByRole('button', { name: /^Profile$|^প্রোফাইল$/i }).first().click();
    const securitySummary2 = page.locator('summary').filter({ hasText: /My Profile, Password & 2FA|নিজস্ব প্রোফাইল, পাসওয়ার্ড ও 2FA/i }).first();
    if (await securitySummary2.isVisible().catch(() => false)) {
      const isOpen = await securitySummary2.evaluate((el) => el.closest('details')?.open === true);
      if (!isOpen) await securitySummary2.click();
    }
    await page.locator('input[autocomplete="current-password"]').first().fill(activeVendorPassword);
    await page.getByRole('button', { name: /^(Disable 2FA|2FA বন্ধ করুন)$/i }).click();
    await page.locator('input[autocomplete="one-time-code"]').first().fill(generateTotp(secret, now + 30_000));
    await page.getByRole('button', { name: /Confirm Disable 2FA|নিশ্চিত করে 2FA বন্ধ করুন/i }).click();
    await page.getByRole('button', { name: /Set up Free 2FA|ফ্রি 2FA সেটআপ শুরু করুন/i }).waitFor({ state: 'visible', timeout: 10_000 });

    assert.deepEqual(errors.page, [], `Page errors: ${errors.page.join('; ')}`);
    assert.deepEqual(errors.console, [], `Console errors: ${errors.console.join('; ')}`);
    assert.deepEqual(errors.server, [], `Server 5xx errors: ${errors.server.join('; ')}`);
  } finally {
    await context.close();
  }
});

test('3. /account Customer Register + 2FA (Bangla digits) + MFA Challenge Login + Disable', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors = { console: [], page: [], server: [] };
  attachPageGuards(page, server.baseUrl, errors);

  const custPhone = '01799887766';
  const custEmail = 'customer-2fa-e2e@example.test';
  const custPassword = 'Customer2FA#2026!Pass';

  try {
    await page.goto(`${server.baseUrl}/account`, { waitUntil: 'domcontentloaded' });
    const signUpBtn = page.getByRole('button', { name: /Sign up|সাইন আপ|Create Account|নতুন অ্যাকাউন্ট/i }).first();
    await signUpBtn.waitFor({ state: 'visible', timeout: 15_000 });
    await assertZeroOverflow(page, 'account-login');

    // Open Create Account modal / form and register
    await signUpBtn.click();
    const authDialog = page.locator('[role="dialog"]').last();
    const hasDialog = await authDialog.waitFor({ state: 'visible', timeout: 3_000 }).then(() => true).catch(() => false);
    const form = hasDialog ? authDialog.locator('form').first() : page.locator('main form').first();
    await form.locator('input[autocomplete="name"], input[type="text"]').first().fill('E2E Customer');
    await form.locator('input[type="tel"], input[autocomplete="tel"]').first().fill(custPhone);
    const emailInput = form.locator('input[type="email"], input[autocomplete="email"]').first();
    if (await emailInput.isVisible().catch(() => false)) {
      await emailInput.fill(custEmail);
    }
    await form.locator('input[type="password"]').first().fill(custPassword);
    await form.locator('button[type="submit"]').first().click();

    // Wait for authenticated logout button, then switch to Addresses & Profile tab where AccountSecurity mounts
    const custLogoutBtn = page.getByRole('button', { name: /Sign out|Log out|লগ আউট|লগআউট/i }).first();
    await custLogoutBtn.waitFor({ state: 'visible', timeout: 15_000 });
    await page.locator('button').filter({ hasText: /Profile|Addresses|প্রোফাইল|ঠিকানা/i }).first().click();
    const secSummary = page.locator('summary').filter({ hasText: /My Profile, Password & 2FA|নিজস্ব প্রোফাইল, পাসওয়ার্ড ও 2FA/i }).first();
    const embeddedSetUp = page.getByRole('button', { name: /Set up Free 2FA|ফ্রি 2FA সেটআপ শুরু করুন/i }).first();
    await Promise.race([
      secSummary.waitFor({ state: 'visible', timeout: 15_000 }),
      embeddedSetUp.waitFor({ state: 'visible', timeout: 15_000 }),
    ]);
    await assertZeroOverflow(page, 'account-authenticated');

    if (await secSummary.isVisible().catch(() => false)) {
      const isOpen = await secSummary.evaluate((el) => el.closest('details')?.open === true);
      if (!isOpen) await secSummary.click();
    }

    await page.locator('input[autocomplete="current-password"]').first().fill(custPassword);
    await page.getByRole('button', { name: /Set up Free 2FA|ফ্রি 2FA সেটআপ শুরু করুন/i }).click();

    const setup = page.locator('[data-testid="two-factor-setup"]');
    await setup.waitFor({ state: 'visible', timeout: 10_000 });
    const secret = await extractBase32SecretFromSetup(setup);

    const now = Date.now();
    await setup.locator('input[autocomplete="one-time-code"], input[inputmode="numeric"]').first().fill(toBanglaDigits(generateTotp(secret, now - 30_000)));
    await setup.locator('button').filter({ hasText: /Verify|Enable|সক্রিয়|যাচাই/i }).last().click();
    await page.getByText(/Recovery|ব্যাকআপ কোড|Backup Codes/i).first().waitFor({ state: 'visible', timeout: 10_000 });

    // Logout customer
    await page.getByRole('button', { name: /Sign out|Log out|লগ আউট|লগআউট/i }).first().click();
    const signInBtn = page.getByRole('button', { name: /Sign in|সাইন ইন/i }).first();
    await signInBtn.waitFor({ state: 'visible', timeout: 10_000 });
    await signInBtn.click();

    // Sign in -> triggers verify_mfa_login challenge step
    const loginDialog = page.locator('[role="dialog"]').last();
    const hasLoginDialog = await loginDialog.waitFor({ state: 'visible', timeout: 3_000 }).then(() => true).catch(() => false);
    const loginContainer = hasLoginDialog ? loginDialog : page.locator('main');
    const loginForm = loginContainer.locator('form').first();
    await loginForm.locator('input[type="text"], input[autocomplete="username"], input[inputmode="email"], input[type="tel"]').first().fill(custPhone);
    await loginForm.locator('input[type="password"]').first().fill(custPassword);
    await loginForm.locator('button[type="submit"]').first().click();

    const mfaBtn = loginContainer.getByRole('button', { name: /Verify & sign in|কোড যাচাই করে প্রবেশ করুন|যাচাই করে লগইন করুন/i }).first();
    await mfaBtn.waitFor({ state: 'visible', timeout: 10_000 });
    await loginContainer.locator('form input[autocomplete="one-time-code"], form input[inputmode="numeric"], form input').first().fill(toBanglaDigits(generateTotp(secret, now)));
    await mfaBtn.click();

    await custLogoutBtn.waitFor({ state: 'visible', timeout: 15_000 });
    await page.locator('button').filter({ hasText: /Profile|Addresses|প্রোফাইল|ঠিকানা/i }).first().click();
    const secSummary2 = page.locator('summary').filter({ hasText: /My Profile, Password & 2FA|নিজস্ব প্রোফাইল, পাসওয়ার্ড ও 2FA/i }).first();
    const disableBtn2 = page.getByRole('button', { name: /^(Disable 2FA|2FA বন্ধ করুন)$/i }).first();
    await Promise.race([
      secSummary2.waitFor({ state: 'visible', timeout: 15_000 }),
      disableBtn2.waitFor({ state: 'visible', timeout: 15_000 }),
    ]);
    if (await secSummary2.isVisible().catch(() => false)) {
      const isOpen2 = await secSummary2.evaluate((el) => el.closest('details')?.open === true);
      if (!isOpen2) await secSummary2.click();
    }
    await page.locator('input[autocomplete="current-password"]').first().fill(custPassword);
    await page.getByRole('button', { name: /^(Disable 2FA|2FA বন্ধ করুন)$/i }).click();
    await page.locator('input[autocomplete="one-time-code"]').first().fill(generateTotp(secret, now + 30_000));
    await page.getByRole('button', { name: /Confirm Disable 2FA|নিশ্চিত করে 2FA বন্ধ করুন/i }).click();
    await page.getByRole('button', { name: /Set up Free 2FA|ফ্রি 2FA সেটআপ শুরু করুন/i }).waitFor({ state: 'visible', timeout: 10_000 });

    assert.deepEqual(errors.page, [], `Page errors: ${errors.page.join('; ')}`);
    assert.deepEqual(errors.console, [], `Console errors: ${errors.console.join('; ')}`);
    assert.deepEqual(errors.server, [], `Server 5xx errors: ${errors.server.join('; ')}`);
  } finally {
    await context.close();
  }
});

test('4. Supabase "/" Recovery Callback -> /reset-password Redirect & Expired-Link Fallback', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors = { console: [], page: [], server: [] };
  attachPageGuards(page, server.baseUrl, errors);

  try {
    // 4a. Supabase Site URL "/" redirect with hash recovery token
    await page.goto(`${server.baseUrl}/#access_token=dummy-test-token-e2e-2026&type=recovery`, {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForURL((url) => url.pathname === '/reset-password', { waitUntil: 'commit', timeout: 10_000 });
    await page.locator('input[autocomplete="new-password"]').first().waitFor({ state: 'visible', timeout: 10_000 });

    // Confirm URL hash/query were scrubbed while form remained visible (not prematurely rejected)
    const loc = await page.evaluate(() => ({
      pathname: window.location.pathname,
      hash: window.location.hash,
      search: window.location.search,
      text: document.body.innerText,
    }));
    assert.equal(loc.pathname, '/reset-password');
    assert.equal(loc.hash, '', 'Recovery hash must be scrubbed from URL');
    assert.equal(loc.search, '', 'Recovery search params must be scrubbed from URL');
    assert.doesNotMatch(loc.text, /অবৈধ বা মেয়াদোত্তীর্ণ|অবৈধ বা মেয়াদোত্তীর্ণ/, 'Valid captured token must render password form, not invalid-link screen');
    await assertZeroOverflow(page, 'reset-password-valid');

    // 4b. Expired/error callback renders inline ForgotPasswordForm re-request form
    await page.goto(
      `${server.baseUrl}/reset-password?error=access_denied&error_description=otp_expired#error_description=expired`,
      { waitUntil: 'domcontentloaded' }
    );
    const forgotTrigger = page.locator('main button').filter({ hasText: /পাসওয়ার্ড ভুলে গেছেন|পাসওয়ার্ড ভুলে গেছেন|Forgot password/i }).first();
    await forgotTrigger.waitFor({ state: 'visible', timeout: 10_000 });
    await forgotTrigger.click();
    await page.locator('main input[type="email"], main input[autocomplete="email"]').first().waitFor({
      state: 'visible',
      timeout: 10_000,
    });
    const expiredText = await page.locator('main').innerText();
    assert.match(expiredText, /মেয়াদ শেষ|মেয়াদ শেষ|রিসেট লিংক|নতুন লিংক/, 'Expired callback must show recovery guidance and re-request form');
    await assertZeroOverflow(page, 'reset-password-expired');

    assert.deepEqual(errors.page, [], `Page errors: ${errors.page.join('; ')}`);
    assert.deepEqual(errors.console, [], `Console errors: ${errors.console.join('; ')}`);
    assert.deepEqual(errors.server, [], `Server 5xx errors: ${errors.server.join('; ')}`);
  } finally {
    await context.close();
  }
});

test('5. /admin Product Studio Fixed-Taka Commission UI + Print Engine Part 3 & Vendor Commission History', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors = { console: [], page: [], server: [] };
  attachPageGuards(page, server.baseUrl, errors);

  try {
    // Log in to /admin (using rotated password from test 1, or ADMIN_PASSWORD if standalone)
    await page.goto(`${server.baseUrl}/admin`, { waitUntil: 'domcontentloaded' });
    await page.locator('input[placeholder*="username" i], input[placeholder*="ইউজারনেম"]').first().waitFor({ state: 'visible', timeout: 15_000 });
    await page.locator('input[placeholder*="username" i], input[placeholder*="ইউজারনেম"]').first().fill(ADMIN_USERNAME);
    await page.locator('input[type="password"]').first().fill(ROTATED_ADMIN_PASSWORD);
    await page.locator('button[type="submit"]').first().click();

    const profileBtn = page.locator('button[aria-label="Profile & 2FA"], button[aria-label="প্রোফাইল ও 2FA"]').first();
    const ok = await profileBtn.waitFor({ state: 'visible', timeout: 8_000 }).then(() => true).catch(() => false);
    if (!ok) {
      await page.locator('input[type="password"]').first().fill(ADMIN_PASSWORD);
      await page.locator('button[type="submit"]').first().click();
      await profileBtn.waitFor({ state: 'visible', timeout: 15_000 });
    }

    // Open Product Studio tab -> Add New Product
    await openAdminTab(page, /Product Studio|পণ্য স্টুডিও/i);
    await page.getByRole('button', { name: /Add New Product|নতুন পণ্য যোগ করুন|নতুন পণ্য যুক্ত করুন/i }).first().click();
    const dialog = page.locator('[role="dialog"]').last();
    await dialog.waitFor({ state: 'visible', timeout: 10_000 });

    const dialogText = await dialog.innerText();
    assert.doesNotMatch(dialogText, /Product commission \(%\)|পণ্যের কমিশন \(%\)/i, 'Percentage commission input must be removed');
    assert.match(dialogText, /3\. Platform Commission \(৳\) \*|৩\. প্ল্যাটফর্ম কমিশন \(৳\) \*/, 'Direct fixed-Taka Platform Commission (৳) input must be present');

    // Fill minimal required product fields + fixed-Taka pricing (Cost 500 + Profit 100 + Commission 150 = Sale 750)
    const uniqueName = `FixedTakaE2E-${Date.now()}`;
    await dialog.getByLabel(/Product Name \(Bangla\)|পণ্যের নাম \(বাংলা\)/i).first().fill(uniqueName);
    await dialog.getByLabel(/Product Name \(English\)|পণ্যের নাম \(ইংরেজি\)/i).first().fill(uniqueName);
    await dialog.getByLabel(/Product Description \(Bangla\)|পণ্যের বিবরণ \(বাংলা\)/i).first().fill('ই২ই ফিক্সড টাকা কমিশন টেস্ট পণ্য');
    await dialog.getByLabel(/1\. Supplier Cost|১\. সাপ্লায়ার খরচ/i).first().fill('500');
    await dialog.getByLabel(/2\. Supplier Profit|২\. সাপ্লায়ার লাভ/i).first().fill('100');
    await dialog.getByLabel(/3\. Platform Commission|৩\. প্ল্যাটফর্ম কমিশন/i).first().fill('150');

    const savePromise = page.waitForResponse(
      (res) => res.url().includes('/api/admin/workspace') && res.request().method() === 'POST',
      { timeout: 15_000 }
    );
    await dialog.locator('button[type="submit"]').last().click();
    const saveRes = await savePromise;
    assert.equal(saveRes.status(), 200, `Save product expected HTTP 200, got ${saveRes.status()}`);
    const saveJson = await saveRes.json();
    assert.equal(saveJson.success, true, `Save product failed: ${JSON.stringify(saveJson)}`);

    // Verify stored product via GET /api/admin/workspace has commissionOverrideBp === null & exact platformMarginPoisha === 15000
    const workspace = await page.evaluate(async () => {
      const r = await fetch('/api/admin/workspace', { credentials: 'include' });
      return r.json();
    });
    const savedProd = (workspace.products || []).find((p) => p.nameEn === uniqueName || p.nameBn === uniqueName);
    assert.ok(savedProd, 'Saved product must exist in workspace snapshot');
    assert.equal(savedProd.commissionOverrideBp ?? null, null, 'commissionOverrideBp must be null');
    assert.equal(savedProd.variants[0].platformMarginPoisha, 15000, 'platformMarginPoisha must equal 15000 (৳150)');
    assert.equal(savedProd.variants[0].salePricePoisha, 75000, 'salePricePoisha must equal 75000 (৳750)');

    // Close modal if still open and verify Print Engine Part 3 preview shows Taka (৳) without % commission
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    await openAdminTab(page, /Print|প্রিন্ট/i);
    await page.waitForTimeout(800);
    const printText = await page.locator('main').innerText();
    assert.doesNotMatch(printText, /\b\d+%?\s*(?:commission|কমিশন)\s*\(%\)/i, 'Print Engine preview must not show % commission rate');
    assert.doesNotMatch(printText, /কমিশন \(bp\)/i, 'Print Engine preview must not show bp commission label');

    // Verify Vendors -> Commissions tab uses Taka phrasing without percentage commission rates
    await openAdminTab(page, /Vendors|ভেন্ডর/i);
    await page.waitForTimeout(600);
    const commTab = page.locator('main [role="tab"]').filter({ hasText: /Commission|কমিশন/i }).first();
    if (await commTab.isVisible().catch(() => false)) {
      await commTab.click();
      await page.waitForTimeout(600);
      const commText = await page.locator('main').innerText();
      assert.doesNotMatch(commText, /কী হারে/, 'Commission History must use direct Taka phrasing, not percentage rate wording');
    }
    await assertZeroOverflow(page, 'admin-fixed-taka-e2e');

    assert.deepEqual(errors.page, [], `Page errors: ${errors.page.join('; ')}`);
    assert.deepEqual(errors.console, [], `Console errors: ${errors.console.join('; ')}`);
    assert.deepEqual(errors.server, [], `Server 5xx errors: ${errors.server.join('; ')}`);
  } finally {
    await context.close();
  }
});
