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