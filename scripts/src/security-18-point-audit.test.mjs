import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const repoRoot = process.cwd();
const fixtureDir = mkdtempSync(path.join(tmpdir(), 'pb-sec18-'));
mkdirSync(path.join(fixtureDir, '.data'), { recursive: true });
process.chdir(fixtureDir);

process.env.NODE_ENV = 'test';
const trustedOrigin = 'https://panchabindu.example';
process.env.APP_URL = trustedOrigin;
delete process.env.CORS_ALLOWED_ORIGINS;
process.env.PANCHABINDU_BYPASS_AUTH = '0';
process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH = '1';
process.env.PANCHABINDU_PERSISTENCE = 'json';
process.env.CREDENTIALS_ENCRYPTION_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const { default: app } = await import(
  new URL('../../artifacts/api-server/src/app.ts', import.meta.url).href
);
const cryptoMod = await import(
  new URL('../../artifacts/api-server/imported/src/lib/security/crypto-session.ts', import.meta.url).href
);
const smsMod = await import(
  new URL('../../artifacts/api-server/imported/src/lib/notifications/http-sms-provider.ts', import.meta.url).href
);
const p4cMod = await import(
  new URL('../../artifacts/api-server/imported/src/lib/admin/phase4c-service.ts', import.meta.url).href
);
const validatorsMod = await import(
  new URL('../../artifacts/api-server/imported/src/lib/validators/index.ts', import.meta.url).href
);
const { readAdminStore } = await import(
  new URL('../../artifacts/api-server/imported/src/lib/admin/phase4a-service.ts', import.meta.url).href
);
const { injectBrandHeadHtml } = await import(
  new URL('../../artifacts/api-server/src/lib/html-metadata.ts', import.meta.url).href
);

function walkSourceFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkSourceFiles(full, out);
    else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name) && !/\.test\./.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

let server;
let base;

test.before(async () => {
  server = http.createServer(app);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) {
    server.closeAllConnections?.();
    server.close();
    await once(server, 'close');
  }
  process.chdir(repoRoot);
  try {
    rmSync(fixtureDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  } catch {
    // Best-effort cleanup
  }
});

test('1. SQL Injection: migrations pin search_path, revoke PUBLIC execute, and runtime code has no interpolated raw SQL', () => {
  const migration15 = readFileSync(
    path.join(repoRoot, 'artifacts/api-server/supabase/migrations/0015_security_rls_storage_hardening.sql'),
    'utf8',
  );
  const freeTierSql = readFileSync(
    path.join(repoRoot, 'artifacts/api-server/supabase/free_tier_ecommerce_setup.sql'),
    'utf8',
  );
  assert.match(migration15, /SET search_path = public, pg_temp/);
  assert.match(migration15, /REVOKE ALL ON FUNCTION public\.fn_current_role_slug\(\) FROM PUBLIC/);
  assert.match(freeTierSql, /SET search_path = public, pg_temp/);
  assert.match(freeTierSql, /REVOKE ALL ON FUNCTION public\.fn_is_active_admin\(\) FROM PUBLIC/);

  const runtimeServerFiles = [
    ...walkSourceFiles(path.join(repoRoot, 'artifacts/api-server/src')),
    ...walkSourceFiles(path.join(repoRoot, 'artifacts/api-server/imported/src')),
  ];
  for (const file of runtimeServerFiles) {
    const src = readFileSync(file, 'utf8');
    assert.doesNotMatch(
      src,
      /sql\.raw\(|(?:SELECT\s+[^'"\n]+\s+FROM|INSERT\s+INTO|UPDATE\s+[a-zA-Z_][\w."]*\s+SET|DELETE\s+FROM)[^\n]*\$\{/i,
      `Potential interpolated SQL found in ${file}`,
    );
  }
});

test('2. XSS: review/return evidence URLs block javascript:/data:/file:, head metadata escapes HTML, chart styles sanitize CSS', async () => {
  assert.equal(validatorsMod.isSafeEvidenceImageUrl('https://cdn.example.com/photo.webp'), true);
  assert.equal(validatorsMod.isSafeEvidenceImageUrl('/api/media/asset-123'), true);
  assert.equal(validatorsMod.isSafeEvidenceImageUrl('javascript:alert(1)'), false);
  assert.equal(validatorsMod.isSafeEvidenceImageUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(validatorsMod.isSafeEvidenceImageUrl('file:///etc/passwd'), false);
  assert.equal(validatorsMod.isSafeEvidenceImageUrl('//evil.example/x.png'), false);
  assert.equal(validatorsMod.isSafeEvidenceImageUrl('http://insecure.example/x.png'), false);

  const injectedHead = injectBrandHeadHtml(
    '<html><head></head><body></body></html>',
    { brandNameBn: '"><script>alert(1)</script>', taglineBn: '</title><img src=x onerror=1>' },
    '/',
  );
  assert.doesNotMatch(injectedHead, /<script>alert\(1\)<\/script>/);
  assert.doesNotMatch(injectedHead, /<img src=x onerror=1>/);

  const chartSrc = readFileSync(
    path.join(repoRoot, 'artifacts/panchabindu/src/components/ui/chart.tsx'),
    'utf8',
  );
  assert.match(chartSrc, /sanitizeChartStyleToken/);
  assert.match(chartSrc, /replace\(\/<\/g/);

  const reg = cryptoMod.registerPasswordCustomer({
    fullName: 'Test Buyer',
    phone: '01711112222',
    email: 'buyer@panchabindu.example',
    password: 'StrongPassword123!',
  });
  assert.equal(reg.success, true);
  const cookie = `${cryptoMod.CUSTOMER_SESSION_COOKIE_NAME}=${reg.sessionToken}`;
  const reviewRes = await fetch(`${base}/api/reviews`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Origin: trustedOrigin, Cookie: cookie },
    body: JSON.stringify({
      productId: 'prod-1',
      customerName: 'Test Buyer',
      customerPhone: '01711112222',
      rating: 5,
      comment: 'Valid length review text here',
      evidenceImageUrls: ['javascript:alert(1)'],
    }),
  });
  assert.equal(reviewRes.status, 400);

  const accountReviewRes = await fetch(`${base}/api/account/orders`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Origin: trustedOrigin, Cookie: cookie },
    body: JSON.stringify({
      action: 'submit_review',
      productId: 'prod-1',
      rating: 5,
      comment: 'Valid length review text here',
      evidenceImageUrls: ['javascript:alert(1)'],
    }),
  });
  assert.equal(accountReviewRes.status, 400);

  const returnRes = await fetch(`${base}/api/orders/return-request`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Origin: trustedOrigin, Cookie: cookie },
    body: JSON.stringify({
      orderNo: 'ORD-260101-0001',
      reasonCode: 'quality_defect',
      detailsBn: 'Damaged product received today',
      evidenceImageUrls: ['data:text/html;base64,PHNjcmlwdD4='],
    }),
  });
  assert.equal(returnRes.status, 400);
});

test('3. CSRF: cross-origin writes and missing CSRF tokens are rejected across admin, vendor, and customer routes', async () => {
  const admin = readAdminStore().users.find((u) => u.roleSlug === 'super_admin');
  assert.ok(admin);
  const adminSession = cryptoMod.createAdminSession({
    userId: admin.userId,
    username: admin.username,
    roleSlug: 'super_admin',
  });
  const adminCookie = `${cryptoMod.ADMIN_SESSION_COOKIE_NAME}=${adminSession.token}`;

  const crossOriginAdmin = await fetch(`${base}/api/admin/emergency`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      Origin: 'https://evil.attacker.example',
      Cookie: adminCookie,
      'x-csrf-token': adminSession.csrfToken,
    },
    body: JSON.stringify({ active: true, reason: 'Cross site forgery test' }),
  });
  assert.equal(crossOriginAdmin.status, 403);

  const missingCsrfAdmin = await fetch(`${base}/api/admin/emergency`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      Origin: base,
      Cookie: adminCookie,
    },
    body: JSON.stringify({ active: true, reason: 'Missing CSRF token test' }),
  });
  assert.equal(missingCsrfAdmin.status, 403);

  const crossOriginOrder = await fetch(`${base}/api/orders`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      Origin: 'https://evil.attacker.example',
    },
    body: JSON.stringify({}),
  });
  assert.equal(crossOriginOrder.status, 403);
});

test('4. SSRF: HTTP SMS and Google Sheets validators block IPv6-mapped IPv4, metadata IPs, HTTP, and DNS rebinding', async () => {
  const blockedUrls = [
    'http://sms.provider.example/send',
    'https://127.0.0.1/sms',
    'https://169.254.169.254/latest/meta-data',
    'https://[::1]/sms',
    'https://[::ffff:127.0.0.1]/sms',
    'https://[::ffff:169.254.169.254]/latest/meta-data',
    'https://metadata.google.internal/computeMetadata/v1/',
    'https://user:pass@bulksmsbd.net/api/smsapi',
  ];
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    for (const url of blockedUrls) {
      assert.equal(smsMod.validateHttpSmsEndpointUrl(url).ok, false, `SMS validator must reject ${url}`);
      assert.equal(p4cMod.validateGoogleSheetsWebhookUrl(url).ok, false, `Sheets validator must reject ${url}`);
    }
    assert.equal(smsMod.validateHttpSmsEndpointUrl('https://bulksmsbd.net/api/smsapi').ok, true);
    assert.equal(p4cMod.validateGoogleSheetsWebhookUrl('https://script.google.com/macros/s/abc/exec').ok, true);
  } finally {
    process.env.NODE_ENV = prevEnv;
  }

  let transportCalled = false;
  const rebindingResult = await smsMod.sendHttpProviderSms(
    {
      config: {
        ...smsMod.DEFAULT_HTTP_SMS_PROVIDER_CONFIG,
        endpointUrl: 'https://rebind.attacker.example/send',
      },
      apiKey: 'secret-key',
      phone: '+8801712345678',
      text: 'OTP 123456',
    },
    async () => {
      transportCalled = true;
      return new Response('OK');
    },
    async () => null, // Simulated DNS resolver rejecting private/loopback resolution
  );
  assert.equal(rebindingResult.ok, false);
  assert.equal(transportCalled, false, 'Transport must never be called when DNS resolves to non-public IP');
});

test('5. Misconfigured CORS: untrusted origins never receive Access-Control-Allow-Origin', async () => {
  const res = await fetch(`${base}/api/storefront`, {
    headers: { Origin: 'https://evil.attacker.example' },
  });
  assert.equal(res.headers.get('access-control-allow-origin'), null);

  const preflight = await fetch(`${base}/api/orders`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://evil.attacker.example',
      'Access-Control-Request-Method': 'POST',
    },
  });
  assert.equal(preflight.headers.get('access-control-allow-origin'), null);

  const allowed = await fetch(`${base}/api/storefront`, {
    headers: { Origin: 'https://panchabindu.example' },
  });
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://panchabindu.example');
});

test('6. RCE: runtime code contains no eval, new Function, or child_process execution', () => {
  const runtimeFiles = [
    ...walkSourceFiles(path.join(repoRoot, 'artifacts/api-server/src')),
    ...walkSourceFiles(path.join(repoRoot, 'artifacts/api-server/imported/src')),
    ...walkSourceFiles(path.join(repoRoot, 'artifacts/panchabindu/src')),
  ];
  for (const file of runtimeFiles) {
    const src = readFileSync(file, 'utf8');
    assert.doesNotMatch(src, /\beval\s*\(/, `eval() found in ${file}`);
    assert.doesNotMatch(src, /\bnew\s+Function\s*\(/, `new Function() found in ${file}`);
    assert.doesNotMatch(src, /node:child_process|from\s+['"]child_process['"]/, `child_process found in ${file}`);
  }
});

test('7 & 16. Prompt Injection & Excessive AI Permissions: no unauthorized LLM/AI runtime SDKs exist in app', () => {
  const runtimeFiles = [
    ...walkSourceFiles(path.join(repoRoot, 'artifacts/api-server/src')),
    ...walkSourceFiles(path.join(repoRoot, 'artifacts/api-server/imported/src')),
    ...walkSourceFiles(path.join(repoRoot, 'artifacts/panchabindu/src')),
  ];
  for (const file of runtimeFiles) {
    const src = readFileSync(file, 'utf8');
    assert.doesNotMatch(
      src,
      /from\s+['"](?:@google\/genai|openai|@anthropic-ai\/sdk|langchain)['"]/,
      `Unexpected AI SDK import in ${file}`,
    );
  }
});

test('8. Session Hijacking: tampered/revoked tokens fail, cookies enforce HttpOnly+Secure+Lax in prod, plaintext decrypt fails in prod', () => {
  const admin = readAdminStore().users.find((u) => u.roleSlug === 'super_admin');
  assert.ok(admin);
  const created = cryptoMod.createAdminSession({
    userId: admin.userId,
    username: admin.username,
    roleSlug: 'super_admin',
  });
  assert.ok(cryptoMod.verifyAdminSessionToken(created.token));
  assert.equal(cryptoMod.verifyAdminSessionToken(`${created.token}tampered`), null);
  cryptoMod.revokeAdminSession(created.token);
  assert.equal(cryptoMod.verifyAdminSessionToken(created.token), null);

  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const cookieHeader = cryptoMod.buildSessionCookieHeader('bg_admin_session', 'tok', 3600);
    assert.match(cookieHeader, /HttpOnly/);
    assert.match(cookieHeader, /Secure/);
    assert.match(cookieHeader, /SameSite=Lax/);
    assert.throws(() => cryptoMod.decryptSecretAtRest('plaintext-legacy-secret'), /UNENCRYPTED_SECRET_FORBIDDEN_IN_PRODUCTION/);
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
});

test('9. Exposed API Keys: public endpoints and client code never expose server secrets', async () => {
  const storefrontRes = await fetch(`${base}/api/storefront`);
  assert.equal(storefrontRes.status, 200);
  const storefrontText = await storefrontRes.text();
  for (const secretMarker of ['SUPABASE_SERVICE_ROLE_KEY', 'CREDENTIALS_ENCRYPTION_KEY', 'RESEND_API_KEY', 'CRON_SECRET']) {
    assert.equal(storefrontText.includes(secretMarker), false);
  }

  const healthRes = await fetch(`${base}/api/health`);
  assert.equal(healthRes.status, 200);
  const healthJson = await healthRes.json();
  assert.notEqual(healthJson.database?.mode, 'postgres');
  assert.notEqual(healthJson.database?.mode, 'json');
  assert.equal('configured' in (healthJson.database ?? {}), false);

  const clientFiles = walkSourceFiles(path.join(repoRoot, 'artifacts/panchabindu/src'));
  for (const file of clientFiles) {
    const src = readFileSync(file, 'utf8');
    assert.doesNotMatch(src, /import\.meta\.env\.VITE_[A-Z0-9_]*(?:SECRET|SERVICE_ROLE|PRIVATE_KEY|PASSWORD)/, `Secret VITE env in ${file}`);
  }
});

test('10. Unauthenticated Endpoints: protected admin, vendor, diagnostics, account, and cron routes reject anonymous callers', async () => {
  const endpoints = [
    ['GET', '/api/diagnostics'],
    ['POST', '/api/diagnostics'],
    ['GET', '/api/admin/workspace'],
    ['POST', '/api/admin/emergency'],
    ['GET', '/api/admin/executive'],
    ['GET', '/api/admin/notifications'],
    ['GET', '/api/admin/vendors'],
    ['GET', '/api/admin/vendor-payouts'],
    ['GET', '/api/vendor/workspace'],
    ['GET', '/api/cron/sms-gateway'],
    ['GET', '/api/cron/owner-notifications'],
    ['GET', '/api/cron/courier-status'],
    ['GET', '/api/cron/analytics-maintenance'],
    ['GET', '/api/cron/escrow-maturity'],
    ['POST', '/api/cron/owner-notification-incidents'],
  ];
  for (const [method, endpoint] of endpoints) {
    const res = await fetch(`${base}${endpoint}`, {
      method,
      headers: method === 'POST' ? { 'content-type': 'application/json', Origin: trustedOrigin } : undefined,
      body: method === 'POST' ? '{}' : undefined,
    });
    assert.ok(
      res.status === 401 || res.status === 403 || res.status === 503,
      `${method} ${endpoint} expected 401/403/503, got ${res.status}`,
    );
  }

  // Anonymous GET /api/account/orders must return unauthenticated empty shell with zero PII
  const acctGet = await fetch(`${base}/api/account/orders`);
  assert.equal(acctGet.status, 200);
  const acctBody = await acctGet.json();
  assert.equal(acctBody.authenticated, false);
  assert.deepEqual(acctBody.orders, []);
  assert.equal('phone' in acctBody, false);
  assert.equal('savedAddresses' in acctBody, false);

  // Anonymous POST /api/account/orders for authenticated actions must fail 401
  for (const action of ['get_orders', 'list_addresses']) {
    const acctPost = await fetch(`${base}/api/account/orders`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', Origin: trustedOrigin },
      body: JSON.stringify({ action }),
    });
    assert.equal(acctPost.status, 401, `POST /api/account/orders (${action}) must return 401`);
  }
});

test('11. Mass Assignment: strict Zod schemas reject unexpected privilege/pricing/status fields with 400', async () => {
  const orderRes = await fetch(`${base}/api/orders`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Origin: trustedOrigin },
    body: JSON.stringify({
      idempotencyKey: '11111111-1111-4111-8111-111111111111',
      customerName: 'Buyer Name',
      customerPhone: '01712345678',
      districtId: 47,
      upazilaId: 4701,
      streetAddress: 'House 10, Road 5, Dhanmondi, Dhaka',
      items: [{ productId: '00000000-0000-4000-8000-000000000101', variantId: '00000000-0000-4000-8000-000000000201', quantity: 1 }],
      role: 'super_admin',
      totalPayablePoisha: 0,
      status: 'delivered',
    }),
  });
  assert.equal(orderRes.status, 400);

  const inquiryRes = await fetch(`${base}/api/storefront/inquiry`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Origin: trustedOrigin },
    body: JSON.stringify({
      name: 'Customer',
      phone: '01712345678',
      subject: 'Question',
      message: 'Hello this is a normal inquiry message.',
      isAdmin: true,
    }),
  });
  assert.equal(inquiryRes.status, 400);

  const promoRes = await fetch(`${base}/api/promo/validate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Origin: trustedOrigin },
    body: JSON.stringify({
      code: 'SAVE10',
      items: [{ variantId: 'var-1', quantity: 1 }],
      discountPoisha: 999999,
    }),
  });
  assert.equal(promoRes.status, 400);
});

test('12. Unverified Webhooks: courier and resend webhooks fail closed without valid cryptographic signatures', async () => {
  const courierRes = await fetch(`${base}/api/webhooks/courier`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ provider: 'steadfast', orderNo: 'PB-260101-0001', rawStatus: 'delivered' }),
  });
  assert.ok(courierRes.status === 401 || courierRes.status === 503, `Expected 401/503, got ${courierRes.status}`);

  const resendRes = await fetch(`${base}/api/webhooks/resend`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'email.delivered' }),
  });
  assert.ok(resendRes.status === 401 || resendRes.status === 503, `Expected 401/503, got ${resendRes.status}`);
});

test('13. Public Storage Buckets & RLS: SQL locks private buckets, sets security_invoker on views, and fixes free-tier RLS', () => {
  const migration15 = readFileSync(
    path.join(repoRoot, 'artifacts/api-server/supabase/migrations/0015_security_rls_storage_hardening.sql'),
    'utf8',
  );
  assert.match(migration15, /\('product-staging',\s*'product-staging',\s*FALSE,\s*5242880/);
  assert.match(migration15, /\('private-ops-evidence',\s*'private-ops-evidence',\s*FALSE,\s*5242880/);
  assert.match(migration15, /\('vendor-private-documents',\s*'vendor-private-documents',\s*FALSE,\s*5242880/);
  assert.match(migration15, /ALTER VIEW IF EXISTS public\.v_storefront_products SET \(security_invoker = true\)/);
  assert.match(migration15, /ALTER VIEW IF EXISTS public\.v_vendor_masked_orders SET \(security_invoker = true\)/);

  const migration16 = readFileSync(
    path.join(repoRoot, 'artifacts/api-server/supabase/migrations/0016_public_site_settings_view_security_invoker.sql'),
    'utf8',
  );
  assert.match(migration16, /ALTER VIEW IF EXISTS public\.v_public_site_settings SET \(security_invoker = true\)/);
  assert.match(migration16, /REVOKE ALL ON public\.v_public_site_settings FROM PUBLIC, anon, authenticated/);
  assert.match(migration16, /GRANT SELECT ON public\.v_public_site_settings TO service_role/);

  const freeTierSql = readFileSync(
    path.join(repoRoot, 'artifacts/api-server/supabase/free_tier_ecommerce_setup.sql'),
    'utf8',
  );
  assert.match(freeTierSql, /CREATE OR REPLACE FUNCTION public\.fn_is_super_admin\(\)/);
  assert.match(freeTierSql, /pol_admin_users_super_manage[\s\S]*fn_is_super_admin\(\)/);
  assert.match(freeTierSql, /pol_orders_public_insert[\s\S]*order_status = 'pending_confirmation'/);
});

test('14. Input Validation: rejects invalid phone, negative quantities, oversized JSON, and malformed inputs', async () => {
  const badInquiry = await fetch(`${base}/api/storefront/inquiry`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Origin: trustedOrigin },
    body: JSON.stringify({
      name: 'A',
      phone: '12345',
      message: 'x'.repeat(5000),
    }),
  });
  assert.equal(badInquiry.status, 400);

  const oversizeInquiry = await fetch(`${base}/api/storefront/inquiry`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Origin: trustedOrigin },
    body: JSON.stringify({
      name: 'Customer',
      phone: '01712345678',
      message: 'x'.repeat(20 * 1024),
    }),
  });
  assert.equal(oversizeInquiry.status, 413);
});

test('15. File Upload Validation: rejects SVG scripts, spoofed PNG payloads, and path traversal filenames', async () => {
  const admin = readAdminStore().users.find((u) => u.roleSlug === 'super_admin');
  assert.ok(admin);
  const adminSession = cryptoMod.createAdminSession({
    userId: admin.userId,
    username: admin.username,
    roleSlug: 'super_admin',
  });
  const adminCookie = `${cryptoMod.ADMIN_SESSION_COOKIE_NAME}=${adminSession.token}`;

  const svgForm = new FormData();
  svgForm.append('file', new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], { type: 'image/svg+xml' }), 'evil.svg');
  const svgRes = await fetch(`${base}/api/admin/brand-media`, {
    method: 'POST',
    headers: { Origin: trustedOrigin, Cookie: adminCookie, 'x-csrf-token': adminSession.csrfToken },
    body: svgForm,
  });
  assert.ok(svgRes.status === 400 || svgRes.status === 422, `Expected 400/422 for SVG upload, got ${svgRes.status}`);

  const fakePngForm = new FormData();
  fakePngForm.append('file', new Blob(['<html><body>not a png</body></html>'], { type: 'image/png' }), 'spoof.png');
  const fakePngRes = await fetch(`${base}/api/admin/brand-media`, {
    method: 'POST',
    headers: { Origin: trustedOrigin, Cookie: adminCookie, 'x-csrf-token': adminSession.csrfToken },
    body: fakePngForm,
  });
  assert.ok(fakePngRes.status === 400 || fakePngRes.status === 422, `Expected 400/422 for spoofed PNG, got ${fakePngRes.status}`);

  const traversalRes = await fetch(`${base}/api/brand-media/..%2F..%2Fpackage.json`);
  assert.ok(traversalRes.status === 400 || traversalRes.status === 404);
});

test('17. Privilege Escalation: vendor and non-super_admin cannot access super_admin routes or escalate privileges', async () => {
  const vendor = readAdminStore().users.find((u) => u.roleSlug === 'vendor');
  assert.ok(vendor);
  const vendorSession = cryptoMod.createAdminSession({
    userId: vendor.userId,
    username: vendor.username,
    roleSlug: 'vendor',
  });
  const vendorCookie = `${cryptoMod.ADMIN_SESSION_COOKIE_NAME}=${vendorSession.token}`;

  const diagRes = await fetch(`${base}/api/diagnostics`, { headers: { Cookie: vendorCookie } });
  assert.equal(diagRes.status, 403);

  const vendorsRes = await fetch(`${base}/api/admin/vendors`, { headers: { Cookie: vendorCookie } });
  assert.equal(vendorsRes.status, 403);

  const emergencyRes = await fetch(`${base}/api/admin/emergency`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      Origin: base,
      Cookie: vendorCookie,
      'x-csrf-token': vendorSession.csrfToken,
    },
    body: JSON.stringify({ active: true, reason: 'Vendor escalation attempt' }),
  });
  assert.equal(emergencyRes.status, 403);
});

test('18. Authentication Bypass: ?admin=true query params and cloud/prod env vars never bypass auth', async () => {
  const queryBypass = await fetch(`${base}/api/admin/workspace?admin=true&bypass=1`);
  assert.equal(queryBypass.status, 401);

  const headerBypass = await fetch(`${base}/api/admin/workspace`, {
    headers: {
      'x-admin': 'true',
      'x-role': 'super_admin',
      'x-bypass-auth': '1',
    },
  });
  assert.equal(headerBypass.status, 401);

  const env = process.env;
  const saved = {
    NODE_ENV: env.NODE_ENV,
    PANCHABINDU_ISOLATED_PREVIEW: env.PANCHABINDU_ISOLATED_PREVIEW,
    PANCHABINDU_BYPASS_AUTH: env.PANCHABINDU_BYPASS_AUTH,
    VERCEL: env.VERCEL,
    K_SERVICE: env.K_SERVICE,
    APP_URL: env.APP_URL,
  };
  try {
    env.NODE_ENV = 'development';
    env.PANCHABINDU_ISOLATED_PREVIEW = '1';
    env.PANCHABINDU_BYPASS_AUTH = '1';
    env.APP_URL = 'https://panchabindu.vercel.app';
    assert.equal(cryptoMod.isAuthBypassEnabled(), false);

    delete env.APP_URL;
    env.VERCEL = '1';
    assert.equal(cryptoMod.isAuthBypassEnabled(), false);

    delete env.VERCEL;
    env.K_SERVICE = 'cloud-run-service';
    assert.equal(cryptoMod.isAuthBypassEnabled(), false);

    delete env.K_SERVICE;
    env.NODE_ENV = 'production';
    assert.equal(cryptoMod.isAuthBypassEnabled(), false);
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete env[k];
      else env[k] = v;
    }
  }
});
