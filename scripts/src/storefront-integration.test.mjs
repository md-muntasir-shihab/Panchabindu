import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { chromium, firefox, webkit } from 'playwright';
import { adminRequest, loginAdmin, readWorkspace, startDisposableServer } from './admin-test-helpers.mjs';

const engines = process.env.PB_STOREFRONT_MATRIX === '1' ? [chromium, firefox, webkit] : [chromium];
const cartKey = 'bongoconsign-cart-v1';
const AxeBuilder = createRequire(import.meta.url)('@axe-core/playwright').default;
let server, admin, product, input;
const workspace = () => readWorkspace(server.baseUrl, admin);
const save = async (value) => {
  const response = await adminRequest(server.baseUrl, admin, 'POST', '/api/admin/workspace', {
    operation: 'upsert_product', product: value,
  });
  assert.equal(response.status, 200, 'admin save');
  return response.json.product;
};

test.before(async () => {
  server = await startDisposableServer({ label: 'storefront-journey', built: process.env.PANCHABINDU_TEST_BUILT === '1' });
  admin = await loginAdmin(server.baseUrl);
  const setup = await workspace();
  const variant = {
    publicSku: 'JUNIPER-S', titleBn: 'এস', titleEn: 'S', attributes: { size: 'S' },
    supplierCostPoisha: 40000, supplierProfitPoisha: 5000, platformMarginPoisha: 10000,
    salePricePoisha: 55000, stockOnHand: 0, weightGrams: 325,
  };
  input = {
    nameBn: 'পরীক্ষার পোশাক', nameEn: 'Juniper fixture shirt', descriptionBn: 'নমুনা পোশাক।',
    vendorId: setup.vendors.find(v => v.status === 'active').vendorId,
    categoryId: setup.categories.find(c => c.isActive).id, status: 'active', salesUnit: 'pcs',
    lowStockThreshold: 1,
    variants: [variant, { ...variant, publicSku: 'JUNIPER-M', titleBn: 'এম', titleEn: 'M',
      attributes: { size: 'M' }, platformMarginPoisha: 21000, salePricePoisha: 66000, stockOnHand: 8 }],
  };
  product = await save(input);
  const stored = (await workspace()).products.find(p => p.productId === product.productId);
  assert.deepEqual(stored.variants.map(v => v.salePricePoisha), [55000, 66000]);
});
test.after(async () => server?.stop());

async function shopper(t, engine, width = 1280, locale = 'en') {
  const browser = await engine.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({ baseURL: server.baseUrl, serviceWorkers: 'block', viewport: { width, height: 850 } });
  await context.route('**/*', route => new URL(route.request().url()).origin === server.baseUrl
    ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  let errors = 0;
  page.on('pageerror', error => {
    errors++;
    // Keep URLs, order references and user input out of diagnostics.
    const location = error.stack?.match(/\/assets\/[\w.-]+\.js:\d+:\d+/)?.[0];
    t.diagnostic(`browser ${error.name} at ${location ?? 'unmapped location'}`);
  });
  t.after(() => assert.equal(errors, 0, 'uncaught exceptions'));
  await page.addInitScript(language => {
    const key = 'bongoconsign-locale-v2';
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ state: { locale: language, adminLocale: 'en' }, version: 0 }));
  }, locale);
  return page;
}

async function search(page) {
  await page.goto('/search?q=Juniper');
  const card = page.getByRole('article').filter({ hasText: input.nameEn });
  await card.waitFor();
  const decline = page.getByRole('button', { name: 'No, thanks' });
  if (await decline.isVisible()) {
    await decline.click();
    await decline.waitFor({ state: 'hidden' });
  }
  return card;
}

// Read only the isolated app's own JSON file. Never dump a response, cookie or tracking link.
function persisted() {
  return JSON.parse(readFileSync(path.join(server.fixture, '.data', 'erp-store.json'), 'utf8'));
}

function post(endpoint, body, cookie = '') {
  return fetch(server.baseUrl + endpoint, {
    method: 'POST', headers: { Origin: server.baseUrl, 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify(body),
  });
}

const account = '/api/account/orders';
async function register(name, phone) {
  const email = `${name}@example.test`;
  const password = `Test-${randomUUID()}-9`;
  const created = await post(account, { action: 'register', email, phone, password });
  assert.equal(created.status, 200, 'register');
  const cookie = created.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
  assert.equal((await post(account, { action: 'logout' }, cookie)).status, 200);
  assert.equal((await history(cookie)).authenticated, false);
  const login = await post(account, { action: 'login', identifier: email, password });
  assert.equal(login.status, 200, 'login');
  return login.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
}

async function history(cookie) {
  const res = await fetch(server.baseUrl + account, { headers: { Cookie: cookie } });
  assert.equal(res.status, 200);
  return res.json();
}

function orderInput(customerPhone) {
  return {
    idempotencyKey: randomUUID(), customerName: 'Store Test', customerPhone,
    districtId: 47, upazilaId: 365, streetAddress: 'House 12 Test Road',
    deliveryMethod: 'courier', paymentMethod: 'cod',
    items: [{ productId: product.productId, variantId: product.variants[1].variantId, quantity: 1 }],
  };
}

const stock = () => persisted().products.find(p => p.productId === product.productId).variants[1].stockReserved;

test('two customer sessions: quote, replay, invoice ownership, return eligibility, cancellation and release', async () => {
  const phone = '01700000071';
  const owner = await register('juniper', phone);
  const other = await register('maple', '01700000072');
  const body = orderInput(phone);
  const params = new URLSearchParams({ pagePath: '/checkout', q: JSON.stringify({ districtId: 47, items: body.items }) });
  const quoteResponse = await fetch(`${server.baseUrl}/api/page-data?${params}`);
  const { quote } = (await quoteResponse.json()).data.props.checkout;
  const total = quote.deliveryQuotes.find(q => q.method === 'courier').totalPayablePoisha;
  const before = stock();
  const stale = await post('/api/orders', { ...body, expectedTotalPoisha: total - 1 }, owner);
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).code, 'QUOTE_CHANGED');
  assert.equal(stock(), before);
  assert.equal((await history(owner)).orders.length, 0);
  const place = () => post('/api/orders', { ...body, expectedTotalPoisha: total }, owner);
  const response = await place();
  assert.equal(response.status, 200, 'authenticated checkout');
  const { order } = await response.json();
  assert.equal(order.totalPayablePoisha, total);
  assert.equal((await (await place()).json()).order?.orderNo === order.orderNo, true, 'same order on retry');
  assert.equal(stock(), before + 1);
  const mine = await history(owner);
  assert.equal(mine.authenticated && !mine.authBypassed, true);
  assert.equal(mine.orders.length, 1);
  assert.equal(mine.orders[0].totalPayablePoisha, total);
  assert.equal((await history(other)).orders.length, 0);
  const review = { productId: product.productId, customerName: 'Test Reviewer', customerPhone: phone,
    rating: 4, comment: 'Juniper fixture review' };
  assert.equal((await post('/api/reviews', review)).status, 401);
  const reviewed = await post('/api/reviews', review, owner);
  assert.equal(reviewed.status, 201);
  const pending = (await reviewed.json()).review;
  assert.equal(pending.isVerifiedPurchase, false, 'pending order is not delivered');
  assert.ok((await workspace()).phase6Overview.moderatedReviews.some(item => item.reviewId === pending.id));
  const state = persisted();
  const saved = state.orders.find(o => o.orderNo === order.orderNo);
  assert.ok(saved?.customerId);
  const lines = state.orderLines.filter(l => l.orderId === saved.id);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].variantId, body.items[0].variantId);
  assert.equal(lines[0].lineSubtotalPoisha, quote.lines[0].lineSubtotalPoisha);
  assert.equal((await workspace()).orders.find(o => o.orderNo === order.orderNo)?.totalPayablePoisha, total);
  const confirmed = await adminRequest(server.baseUrl, admin, 'POST', '/api/admin/workspace', {
    operation: 'order_grid_action', actionType: 'update_status', orderNos: [order.orderNo], newStatus: 'confirmed',
  });
  assert.equal(confirmed.status, 200);
  assert.equal((await history(owner)).orders[0].status, 'confirmed');
  const invoice = cookie => fetch(`${server.baseUrl}${account}/${encodeURIComponent(order.orderNo)}/invoice`, { headers: { Cookie: cookie } });
  assert.equal((await invoice('')).status, 401);
  assert.equal((await invoice(other)).status, 404);
  const pdf = await invoice(owner);
  assert.equal(pdf.status, 200, 'owner invoice');
  assert.match(pdf.headers.get('cache-control'), /no-store/);
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
  const returns = cookie => post('/api/orders/return-request', { orderNo: order.orderNo, reasonCode: 'quality_defect', detailsBn: 'Fixture return' }, cookie);
  assert.equal((await returns(other)).status, 404);
  assert.equal((await returns(owner)).status, 400, 'undelivered item');
  const cancel = cookie => post('/api/orders/cancellation-request', { orderNo: order.orderNo, customerPhone: phone, reasonBn: 'Fixture cancellation' }, cookie);
  assert.equal((await cancel(other)).status, 403);
  assert.equal(stock(), before + 1);
  assert.equal((await cancel(owner)).status, 200);
  assert.equal((await history(owner)).orders[0].status, 'cancelled');
  assert.equal((await cancel(owner)).status, 200);
  assert.equal(stock(), before);
});

test('manual bKash evidence is pending, replay-safe and never a confirmed receipt', async () => {
  const body = { ...orderInput('01700000074'), paymentMethod: 'bkash_manual',
    manualPaymentTrxId: randomUUID().replaceAll('-', '').slice(0, 10).toUpperCase(), advancePaidPoisha: 21000 };
  const res = await post('/api/orders', body);
  assert.equal(res.status, 200);
  const { order } = await res.json();
  assert.equal(order.paymentStatus, 'unpaid');
  assert.equal(order.advancePaidPoisha, 0);
  assert.equal(order.codCollectablePoisha, order.totalPayablePoisha);
  assert.equal((await post('/api/orders', body)).status, 200);
  const conflict = await post('/api/orders', { ...body, idempotencyKey: randomUUID() });
  assert.equal(conflict.status, 422);
  const reason = (await conflict.json()).errorBn;
  assert.ok(!reason.includes(order.orderNo) && !reason.includes(body.manualPaymentTrxId), 'no private reference in the error');
  const claims = persisted().manualBkashSubmissions.filter(c => c.orderNo === order.orderNo);
  assert.equal(claims.length, 1);
  assert.equal(claims[0].status, 'pending_verification');
  assert.equal(claims[0].submittedAmountPoisha, body.advancePaidPoisha);
  const session = await register('birch', body.customerPhone);
  assert.equal((await history(session)).orders.length, 0, 'registering with guest phone does not claim order');
});

for (const engine of engines) {
  test(`${engine.name()} REG-091: advertised price, quick-add and detail agree`, async t => {
    const page = await shopper(t, engine);
    const card = await search(page);
    const text = await card.innerText();
    if (process.env.PB_CAPTURE) await card.screenshot({ path: `${process.env.PB_CAPTURE}-card.png`, animations: 'disabled' });
    await card.getByRole('button', { name: /add to cart/i }).click();
    const [line] = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).state.items, cartKey);
    assert.equal(line.variantId, product.variants[1].variantId);
    assert.equal(line.unitSalePricePoisha, 66000);
    assert.match(text, /৳\s*660/);
    await page.goto(`/product/${product.slug}`);
    await page.getByText('JUNIPER-M', { exact: false }).first().waitFor();
    await page.getByRole('main').getByRole('button', { name: /buy now/i }).waitFor();
  });

  test(`${engine.name()} REG-079: stale cart cannot set checkout row price or image`, async t => {
    const page = await shopper(t, engine, 390);
    const card = await search(page);
    await card.getByRole('button', { name: /add to cart/i }).click();
    await page.evaluate(key => {
      const cart = JSON.parse(localStorage.getItem(key));
      Object.assign(cart.state.items[0], { unitSalePricePoisha: 99900, imageUrl: 'http://example.invalid/stale.png' });
      localStorage.setItem(key, JSON.stringify(cart));
    }, cartKey);
    await page.goto('/checkout');
    await page.locator('#checkout-district').selectOption('47');
    const row = page.getByRole('listitem').filter({ hasText: input.nameEn });
    await row.waitFor();
    const [response] = await Promise.all([
      page.waitForResponse(r => {
        const url = new URL(r.url());
        return url.pathname === '/api/page-data' && url.searchParams.get('pagePath') === '/checkout'
          && JSON.parse(url.searchParams.get('q'))?.items[0].quantity === 2;
      }),
      row.getByRole('button', { name: /increase quantity/i }).click(),
    ]);
    assert.equal(response.status(), 200);
    const { quote } = (await response.json()).data.props.checkout;
    assert.equal(quote.subtotalPoisha, 132000);
    await page.getByText('৳ 1,320', { exact: true }).first().waitFor();
    if (process.env.PB_CAPTURE) await row.screenshot({ path: `${process.env.PB_CAPTURE}-row.png`, animations: 'disabled' });
    assert.match(await row.innerText(), /৳\s*1,320/);
    assert.equal(await row.locator('img').getAttribute('src'), '/assets/product-placeholder.svg');
  });
}

test('failure injection: malformed quote, service outage and successful retry', async t => {
  const page = await shopper(t, chromium);
  const card = await search(page);
  await card.getByRole('button', { name: /add to cart/i }).click();
  const isQuote = url => url.pathname === '/api/page-data' && url.searchParams.get('pagePath') === '/checkout' && url.searchParams.has('q');
  await page.route(isQuote, async route => {
    const response = await route.fetch();
    const json = await response.json();
    json.data.props.checkout.quote.lines[0].quantity += 1;
    await route.fulfill({ response, json });
  });
  await page.goto('/checkout');
  const retry = page.getByRole('button', { name: 'Retry', exact: true });
  await retry.waitFor();
  assert.equal(await page.locator('button.checkout-confirm:enabled').count(), 0);
  await page.unroute(isQuote);
  await page.route(isQuote, route => route.fulfill({ status: 503, json: { success: false } }));
  await Promise.all([page.waitForResponse(response => response.status() === 503), retry.click()]);
  await retry.waitFor();
  await page.unroute(isQuote);
  await retry.click();
  await page.locator('#checkout-district').selectOption('47');
  await page.getByRole('listitem').filter({ hasText: input.nameEn }).getByText('৳ 660', { exact: true }).waitFor();
  assert.equal(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).state.items.length, cartKey), 1);
});

test('changed quote preserves manual payment through a failed refresh and retry', async t => {
  const page = await shopper(t, chromium);
  const card = await search(page);
  await card.getByRole('button', { name: /add to cart/i }).click();
  await page.goto('/checkout');
  await page.getByLabel(/full name/i).fill('Guest Test');
  await page.getByLabel(/mobile number/i).fill('01700000063');
  await page.locator('#checkout-district').selectOption('47');
  await page.locator('#checkout-upazila').selectOption({ index: 1 });
  await page.getByLabel(/street address/i).fill('House 12 Test Road');
  await page.locator('.checkout-choice').filter({ hasText: /bKash Send Money/i }).click();
  const amount = page.getByLabel(/amount sent via/i);
  const transaction = page.getByLabel(/transaction id/i);
  await amount.fill('123.45');
  await transaction.fill('TESTTRX123');

  const isQuote = url => url.pathname === '/api/page-data' && url.searchParams.get('pagePath') === '/checkout';
  await page.route(isQuote, route => route.fulfill({ status: 503, json: { success: false } }));
  await page.route('**/api/orders', route => route.fulfill({ status: 409, json: { success: false, code: 'QUOTE_CHANGED' } }));
  const confirm = page.locator('button.checkout-confirm:visible');
  await confirm.click();
  await page.getByText('Your total changed.', { exact: false }).waitFor();
  const retry = page.getByRole('button', { name: 'Retry', exact: true });
  await retry.waitFor();
  assert.ok(await confirm.isDisabled());
  await page.unroute(isQuote);
  await retry.click();
  await page.locator('button.checkout-confirm:visible:enabled').waitFor();
  assert.equal(await amount.inputValue(), '123.45');
  assert.equal(await transaction.inputValue(), 'TESTTRX123');
});

test('REG-085: bilingual navigation, keyboard, touch size, overflow and axe', async t => {
  const page = await shopper(t, chromium, 844, 'bn');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto('/');
  await page.getByRole('article').first().waitFor();
  const language = page.locator('header button[title]').filter({ hasText: /EN/ }).first();
  await language.waitFor();
  assert.ok((await language.boundingBox()).height >= 44);
  await language.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: /add to cart/i }).first().waitFor();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: /কার্টে যোগ/ }).first().waitFor();
  const problems = [];
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'মেনু খুলুন' }).click();
  const menu = page.locator('.storefront-menu');
  await menu.waitFor();
  const drawerScan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  for (const issue of drawerScan.violations) problems.push(['menu', issue.id, issue.nodes[0].target]);
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'অনুসন্ধান খুলুন' }).click();
  const mobileSearch = page.locator('header input[type="search"]:visible');
  await mobileSearch.waitFor();
  const searchScan = await new AxeBuilder({ page }).withTags(['wcag2aa']).analyze();
  for (const issue of searchScan.violations) problems.push(['mobile search', issue.id, issue.nodes[0].target]);
  await mobileSearch.fill('Juniper');
  await mobileSearch.press('Enter');
  await page.getByRole('article').filter({ hasText: input.nameBn }).first().waitFor();
  assert.equal(new URL(page.url()).searchParams.get('q'), 'Juniper');
  await page.goto('/');
  await page.getByRole('article').first().waitFor();
  await page.setViewportSize({ width: 844, height: 390 });
  const routes = ['/', '/account'];
  if (process.env.PB_STOREFRONT_MATRIX === '1') {
    const { categories } = await workspace();
    const category = categories.find(c => c.id === input.categoryId);
    routes.push('/shop', '/search?q=Juniper', `/category/${category.slug}`, `/product/${product.slug}`, '/contact', '/order-tracking');
  }
  for (const route of routes) {
    if (route !== '/') await page.goto(route);
    await page.locator('main').first().waitFor();
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    for (const issue of results.violations) problems.push([route, issue.id, issue.nodes.length, issue.nodes[0].target]);
    for (const width of [320, 360, 375, 390, 430, 768, 844, 1024, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: width === 844 ? 390 : 850 });
      const overflow = await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() =>
        requestAnimationFrame(() => resolve(document.documentElement.scrollWidth - innerWidth)))));
      if (overflow > 0) problems.push([route, width, overflow]);
    }
    await page.setViewportSize({ width: 844, height: 390 });
  }
  assert.deepEqual(problems, []);
});

test('wishlist reload, cart undo, guest COD, persisted order, tracking and cleanup', async t => {
  const page = await shopper(t, chromium);
  const card = await search(page);
  const wish = card.getByRole('button', { name: /wishlist/i });
  await wish.click();
  await page.reload();
  assert.equal(await wish.getAttribute('aria-pressed'), 'true');
  await wish.click();
  assert.equal(await wish.getAttribute('aria-pressed'), 'false');
  await card.getByRole('button', { name: /add to cart/i }).click();
  const drawer = page.getByRole('dialog').filter({ has: page.locator('a[href="/checkout"]') });
  await drawer.getByRole('button', { name: /increase quantity/i }).click();
  await drawer.getByText('৳ 1,320', { exact: true }).first().waitFor();
  await drawer.getByRole('button', { name: /decrease quantity/i }).click();
  await drawer.getByRole('button', { name: /remove juniper/i }).click();
  await page.getByRole('button', { name: /undo/i }).click();
  await drawer.locator('a[href="/checkout"]').click();
  await page.getByLabel(/full name/i).fill('Guest Test');
  await page.getByLabel(/mobile number/i).fill('০১৭০০০০০০৬৩');
  await page.locator('#checkout-district').selectOption('47');
  const thana = page.locator('#checkout-upazila');
  await thana.selectOption({ index: 1 });
  assert.ok(Number(await thana.inputValue()) > 0);
  await page.getByLabel(/street address/i).fill('House 12 Test Road');
  const [response] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === '/api/orders' && r.request().method() === 'POST'),
    page.locator('button.checkout-confirm:visible').first().click(),
  ]);
  assert.equal(response.status(), 200);
  const { order } = await response.json();
  assert.ok(order?.secureTrackingToken);
  assert.equal(order.subtotalPoisha, 66000);
  assert.equal(order.items[0].publicSku, 'JUNIPER-M');
  assert.equal(order.totalPayablePoisha, response.request().postDataJSON().expectedTotalPoisha);
  const tracked = () => page.waitForFunction(no => location.pathname.startsWith('/order-tracking/') &&
    document.querySelector('main')?.innerText.includes(no), order.orderNo);
  await tracked();
  assert.equal(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).state.items.length, cartKey), 0);
  const saved = (await workspace()).orders.filter(row => row.orderNo === order.orderNo);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].totalPayablePoisha, order.totalPayablePoisha);
  await page.reload();
  await tracked();
});

test('customer UI: register, sign back in, submit a review, buy a selected SKU and find the order', async t => {
  const page = await shopper(t, chromium);
  const email = 'juniper-browser@example.test';
  const phone = '01700000082';
  const password = `Test-${randomUUID()}-9`;
  const submit = async (endpoint, button) => {
    const [response] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname === endpoint && r.request().method() === 'POST'),
      button.click(),
    ]);
    assert.ok(response.ok(), `${endpoint}: ${response.status()}`);
    return response.json();
  };
  const main = page.getByRole('main');
  const logout = main.getByRole('button', { name: /log out/i });
  await page.goto('/account?tab=orders');
  const prompt = page.getByRole('dialog', { name: /create your account/i });
  await prompt.getByRole('button', { name: /create account/i }).click();
  await page.getByLabel('Email address *').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Phone number (optional)').fill(phone);
  const authSubmit = main.locator('form:has(#account-login-identifier) button[type="submit"]');
  assert.ok((await submit(account, authSubmit)).success);
  await logout.waitFor();
  assert.ok((await submit(account, logout)).success);
  await prompt.getByRole('button', { name: /sign in/i }).click();
  await page.getByLabel('Phone Number or Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  assert.ok((await submit(account, authSubmit)).success);
  await logout.waitFor();
  await page.goto(`/product/${product.slug}`);
  const write = main.getByRole('button', { name: /write a review/i });
  await write.waitFor();
  const decline = page.getByRole('button', { name: 'No, thanks' });
  if (await decline.isVisible()) await decline.click();
  await write.click();
  const sheet = page.getByRole('dialog').filter({ has: page.locator('textarea') });
  await sheet.getByLabel(/your name/i).fill('Fixture Customer');
  await sheet.getByLabel(/mobile number/i).fill(phone);
  await sheet.getByRole('button', { name: '4', exact: true }).click();
  await sheet.getByPlaceholder(/share your experience/i).fill('A synthetic customer review.');
  const { review } = await submit('/api/reviews', sheet.getByRole('button', { name: /submit review/i }));
  assert.equal(review.rating, 4);
  await page.getByText(/review submitted/i).waitFor();
  const queue = (await workspace()).phase6Overview.moderatedReviews;
  assert.ok(queue.some(r => r.reviewId === review.id && r.moderationStatus === 'pending'));
  const buy = main.getByRole('button', { name: /buy now/i });
  await main.getByRole('button', { name: /^S\s*\(/i }).click();
  assert.equal(await buy.isDisabled(), true);
  await main.getByRole('button', { name: /^M\s*\(/i }).click();
  await main.getByRole('button', { name: /increase quantity/i }).click();
  await main.getByRole('button', { name: /decrease quantity/i }).click();
  await buy.click();
  await page.getByLabel(/full name/i).fill('Fixture Customer');
  await page.waitForFunction(() => document.querySelector('main input[type=tel]')?.value.length >= 11);
  await page.getByLabel(/email \(optional\)/i).fill(email);
  await page.locator('#checkout-district').selectOption('47');
  await page.locator('#checkout-upazila').selectOption({ index: 1 });
  await page.getByLabel(/street address/i).fill('House 10 Fixture Lane');
  await page.getByLabel(/nearby landmark/i).fill('Test Park');
  await page.getByLabel(/delivery note/i).fill('Synthetic note');
  const postal = main.getByRole('button', { name: /Bangladesh Post Office/i });
  const courier = main.getByRole('button', { name: /Courier Home Delivery/i });
  await postal.click();
  assert.equal(await postal.getAttribute('aria-pressed'), 'true');
  await courier.click();
  assert.equal(await courier.getAttribute('aria-pressed'), 'true');
  const promo = page.getByLabel(/promo code/i);
  await promo.fill('EID10');
  const apply = main.getByRole('button', { name: /^apply$/i });
  assert.equal((await submit('/api/promo/validate', apply)).discountPoisha, 6600);
  await main.getByText(/-৳\s*66/).first().waitFor();
  await main.getByRole('button', { name: /^remove$/i }).click();
  assert.equal(await promo.inputValue(), '');
  const { order } = await submit('/api/orders', page.locator('button.checkout-confirm:visible').first());
  assert.equal(order.items[0].publicSku, 'JUNIPER-M');
  assert.equal(order.subtotalPoisha, 66000);
  assert.equal(order.discountPoisha, 0);
  assert.ok(persisted().orders.some(o => o.orderNo === order.orderNo && o.customerId && o.customerNote === 'Synthetic note'));
  await page.waitForFunction(() => location.pathname.startsWith('/order-tracking/'));
  await page.goto('/account?tab=orders');
  const searchHistory = page.getByRole('searchbox', { name: /search order history/i });
  await searchHistory.fill('no-match');
  await page.waitForFunction(no => !document.querySelector('main')?.innerText.includes(no), order.orderNo);
  await searchHistory.fill(order.orderNo);
  await page.waitForFunction(no => document.querySelector('main')?.innerText.includes(no), order.orderNo);
  const [download, invoiceResponse] = await Promise.all([
    page.waitForEvent('download'),
    page.waitForResponse(r => new URL(r.url()).pathname.endsWith('/invoice')),
    main.getByRole('button', { name: /download invoice/i }).click(),
  ]);
  assert.equal(invoiceResponse.status(), 200);
  assert.match(invoiceResponse.headers()['cache-control'], /no-store/);
  assert.equal(await download.failure(), null);
  const downloaded = readFileSync(await download.path());
  assert.ok(downloaded.length > 500 && downloaded.subarray(0, 5).toString() === '%PDF-');
  await download.delete();
  await main.getByRole('link', { name: /track & details/i }).click();
  await page.waitForFunction(no => location.pathname.startsWith('/order-tracking/') &&
    document.querySelector('main')?.innerText.includes(no), order.orderNo);
});

test('failure injection: header logout never reports a failed revocation as success', async t => {
  const page = await shopper(t, chromium);
  const response = await page.request.post('/api/account/orders', {
    headers: { Origin: server.baseUrl },
    data: { action: 'register', email: 'logout@example.test', password: `Test-${randomUUID()}-9` },
  });
  assert.equal(response.status(), 200);
  await page.goto('/shop');
  await page.locator('header').getByRole('button', { name: /account/i }).click();
  const logout = page.getByRole('menuitem', { name: /log out/i });
  await logout.waitFor();
  await page.route('**/api/account/orders', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 503, json: { success: false } }) : route.continue());
  await logout.click();
  await page.getByRole('alert').filter({ hasText: /sign out|log out/i }).waitFor({ timeout: 6000 });
  assert.equal(new URL(page.url()).pathname, '/shop');
  assert.equal((await (await page.request.get(account)).json()).authenticated, true);
  await page.unroute('**/api/account/orders');
  // Deliver headers and a partial JSON body that only settles on abort.
  await page.evaluate(() => {
    const fetch = window.fetch;
    const setTimeout = window.setTimeout;
    window.setTimeout = (handler, delay, ...args) =>
      setTimeout(handler, delay === 30_000 ? 1000 : delay, ...args);
    window.fetch = async (input, init) => {
      if (input !== '/api/account/orders' || init?.method !== 'POST') return fetch(input, init);
      window.fetch = fetch;
      window.setTimeout = setTimeout;
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"success":'));
          init.signal.addEventListener('abort', () => controller.error(init.signal.reason), { once: true });
        },
      });
      return new Response(body, { headers: { 'Content-Type': 'application/json' } });
    };
  });
  await logout.click();
  await page.getByRole('alert').filter({ hasText: /sign out|log out/i }).waitFor({ timeout: 6000 });
  assert.equal(new URL(page.url()).pathname, '/shop');
  assert.equal((await (await page.request.get(account)).json()).authenticated, true);
  await logout.click();
  await page.waitForURL('**/account');
  assert.equal((await (await page.request.get(account)).json()).authenticated, false);
});

test('contact form submits to the unread admin queue and clears on success', async t => {
  const page = await shopper(t, chromium, 390);
  await page.goto('/contact');
  const name = page.getByLabel('Your Name', { exact: false });
  await name.waitFor();
  const decline = page.getByRole('button', { name: 'No, thanks' });
  if (await decline.isVisible()) await decline.click();
  await name.fill('Test Visitor');
  await page.getByLabel(/phone number/i).fill('01700000079');
  await page.getByLabel('Subject').fill('Juniper question');
  const message = 'Can I order the medium shirt?';
  await page.getByLabel(/your message/i).fill(message);
  const [reply] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === '/api/storefront/inquiry' && r.request().method() === 'POST'),
    page.getByRole('button', { name: /send message/i }).click(),
  ]);
  assert.ok(reply.ok() && (await reply.json()).success);
  await page.getByText('Your message has been received.').waitFor();
  assert.equal(await name.inputValue(), '');
  assert.equal((await workspace()).inquiries.filter(i => i.message === message && i.status === 'unread').length, 1);
});

test('admin settings and publication round trip; contact reaches admin inbox', async t => {
  const page = await shopper(t, chromium);
  const update = async body => {
    const res = await adminRequest(server.baseUrl, admin, 'POST', '/api/admin/workspace', body);
    assert.equal(res.status, 200, body.operation);
    assert.equal(res.json.success, true, body.operation);
  };
  const props = async pagePath => {
    const res = await fetch(`${server.baseUrl}/api/page-data?${new URLSearchParams({ pagePath })}`);
    assert.equal(res.status, 200);
    return (await res.json()).data.props;
  };
  const original = (await props('/')).siteSettings;
  const content = {
    ...original, brandNameEn: 'Test Market', supportEmail: 'help@example.test',
    maintenanceMessageEn: 'Offline for testing',
    heroBanners: original.heroBanners.map(b => ({ ...b, titleEn: 'Juniper collection' })),
    legalPages: { ...original.legalPages, fixture: { titleBn: 'নীতিমালা', titleEn: 'Test policy', contentBn: 'পরীক্ষা', contentEn: 'Juniper policy text' } },
    storefront: { ...original.storefront, footerNoteEn: 'Juniper footer note' },
  };
  await update({ operation: 'update_storefront_content', content });
  const home = await props('/');
  assert.equal(home.siteSettings.brandNameEn, content.brandNameEn);
  assert.equal(home.siteSettings.heroBanners[0].titleEn, 'Juniper collection');
  assert.equal(home.siteSettings.supportEmail, content.supportEmail);
  assert.equal((await props('/legal/fixture')).page.contentEn, 'Juniper policy text');
  await page.goto('/legal/fixture');
  await page.getByText('Juniper policy text', { exact: false }).first().waitFor();
  await update({ operation: 'update_branding_thresholds', patch: { freeDeliveryThresholdPoisha: 66000 } });
  const q = JSON.stringify({ districtId: 47, items: orderInput('01700000076').items });
  const response = await fetch(`${server.baseUrl}/api/page-data?${new URLSearchParams({ pagePath: '/checkout', q })}`);
  const { quote } = (await response.json()).data.props.checkout;
  assert.ok(quote.deliveryQuotes.every(d => d.isFreeDeliveryApplied && d.finalChargePoisha === 0));
  const promo = { operation: 'upsert_promo_code', code: 'JUNIPER', discountType: 'fixed_poisha', value: 1200, minOrderSubtotalPoisha: 0 };
  for (const isActive of [true, false]) {
    await update({ ...promo, isActive });
    const check = await post('/api/promo/validate', { code: promo.code, items: [{ variantId: product.variants[1].variantId, quantity: 1 }] });
    const result = await check.json();
    assert.equal(result.valid, isActive);
    assert.equal(result.discountPoisha, isActive ? 1200 : 0);
  }
  const inquiry = { name: 'Test Visitor', phone: '01700000078', subject: 'Fixture stock', message: 'Is the Juniper shirt available?' };
  const submitted = await post('/api/storefront/inquiry', inquiry);
  assert.ok(submitted.ok);
  assert.equal((await workspace()).inquiries.filter(i => i.message === inquiry.message && i.status === 'unread').length, 1);
  for (const status of ['draft', 'active', 'archived']) {
    await update({ operation: 'set_product_status', productId: product.productId, status });
    const catalog = await props('/shop');
    assert.equal(catalog.products.some(p => p.productId === product.productId), status === 'active');
  }
});

if (process.env.PB_STOREFRONT_MATRIX === '1') {
  test('failure injection: unlinked background program leaves a usable CSS-only storefront', async t => {
    const page = await shopper(t, chromium);
    await page.addInitScript(() => {
      const prototype = WebGL2RenderingContext.prototype;
      const read = prototype.getProgramParameter;
      prototype.getProgramParameter = function (program, parameter) {
        if (parameter === this.LINK_STATUS) {
          window.failedLinkObserved = true;
          return false;
        }
        return read.call(this, program, parameter);
      };
    });
    await page.goto('/shop');
    await page.getByRole('article').first().waitFor();
    await page.waitForFunction(() => window.failedLinkObserved);
    await page.locator('.storefront-wave-background canvas').waitFor({ state: 'detached', timeout: 5000 });
    await page.getByRole('article').getByRole('button', { name: /add to cart/i, disabled: false }).first().click();
    await page.getByRole('dialog').locator('a[href="/checkout"]').waitFor();
  });

  test('REG-091: navigate a clamped result page, Bangla search and category budget reset', async t => {
    const page = await shopper(t, chromium, 1440);
    const category = (await workspace()).categories.find(c => c.id === input.categoryId);
    for (let i = 0; i < 17; i++) {
      const variant = { ...input.variants[1], publicSku: `CASCADE-${i}` };
      if (!i) Object.assign(variant, { salePricePoisha: 1250000, platformMarginPoisha: 1205000 });
      await save({ ...input, nameBn: `পরীক্ষা রং ${i}`, nameEn: `Cascade ${i < 9 ? 'Indigo' : 'Gold'} ${i}`, variants: [variant] });
    }
    await page.goto('/search?q=Cascade');
    const main = page.getByRole('main');
    const nav = main.getByRole('navigation', { name: /pagination/i });
    const current = number => nav.getByRole('button', { name: String(number), exact: true }).getAttribute('aria-current');
    await nav.getByRole('button', { name: '3', exact: true }).click();
    assert.equal(await current(3), 'page');
    const refine = main.getByRole('searchbox', { name: 'Search products' });
    await refine.fill('Indigo');
    assert.equal(await current(2), 'page');
    await nav.getByRole('button', { name: /previous/i }).click();
    assert.equal(await current(1), 'page');
    const cards = main.getByRole('article');
    const names = () => cards.locator('a[href^="/product/"]:first-of-type').evaluateAll(links => [...new Set(links.map(a => a.pathname))]);
    const first = await names();
    assert.equal(first.length, 8);
    await nav.getByRole('button', { name: /next/i }).click();
    assert.equal(await current(2), 'page');
    const second = await names();
    assert.equal(second.length, 1);
    assert.equal(new Set([...first, ...second]).size, 9);
    await refine.fill('পরীক্ষা রং 16');
    await cards.filter({ hasText: 'Cascade Gold 16' }).waitFor();
    await page.goto(`/category/${category.slug}`);
    const expensive = cards.filter({ hasText: 'Cascade Indigo 0' });
    await expensive.waitFor();
    await main.getByRole('slider').press('Home');
    await expensive.waitFor({ state: 'hidden' });
    await main.getByRole('button', { name: 'Reset', exact: true }).click();
    await expensive.waitFor({ timeout: 6000 });
  });
}