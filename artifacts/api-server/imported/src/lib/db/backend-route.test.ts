import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiRequest as NextRequest } from '@/src/lib/http';
import { backendRoute } from './backend-route';

test('oversized streamed requests are rejected before business handlers run', async () => {
  let calls = 0;
  const route = backendRoute(async (request: NextRequest) => { calls++; assert.ok(request); return Response.json({ success: true }); });
  const response = await route(new NextRequest('http://localhost/api/orders', { method: 'POST', body: 'x'.repeat(70 * 1024) }));
  assert.equal(response.status, 413);
  assert.equal((await response.json()).code, 'PAYLOAD_TOO_LARGE');
  assert.equal(calls, 0);
});

test('bounded requests retain their cookies and get language-aware safe responses', async () => {
  const route = backendRoute(async (request: NextRequest) => {
    assert.equal(request.cookies.get('synthetic')?.value, 'test');
    assert.deepEqual(await request.json(), { action: 'check' });
    return Response.json({ success: false, errorBn: 'অর্ডারটি খুঁজে পাওয়া যায়নি।' }, { status: 404 });
  });
  const response = await route(new NextRequest('http://localhost/api/orders', { method: 'POST',
    headers: { cookie: 'synthetic=test', 'accept-language': 'en-BD' }, body: JSON.stringify({ action: 'check' }),
  }));
  assert.equal(response.status, 404);
  const body = await response.json();
  assert.equal(body.errorEn, 'Order not found.');
  assert.equal(body.code, 'NOT_FOUND');
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
});
test('untranslated Bangla API errors answer with a status-specific English message', async () => {
  const cases: Array<[number, string]> = [
    [401, 'Please log in again to continue.'],
    [403, 'You do not have permission to perform this action.'],
    [404, 'The requested record was not found.'],
    [409, 'The record changed in the meantime. Refresh and try again.'],
    [429, 'Too many attempts. Please wait a moment and try again.'],
    [503, 'The service is unavailable right now. Please try again shortly.'],
  ];
  for (const [status, expected] of cases) {
    const route = backendRoute(async () => Response.json({ success: false, errorBn: 'নিরাপত্তা যাচাই ব্যর্থ হয়েছে।' }, { status }));
    const response = await route(new NextRequest('http://localhost/api/admin/auth', { headers: { 'accept-language': 'en-US' } }));
    const body = await response.json();
    assert.equal(body.errorBn, 'নিরাপত্তা যাচাই ব্যর্থ হয়েছে।', `Bangla message is kept for Bangla readers at ${status}`);
    assert.equal(body.errorEn, expected, `status ${status} gets its own English message`);
  }
});

test('the message field follows the same status-specific English fallback', async () => {
  const route = backendRoute(async () => Response.json({ success: false, message: 'সার্ভারে ত্রুটি ঘটেছে।' }, { status: 422 }));
  const response = await route(new NextRequest('http://localhost/api/admin/orders', { headers: { 'accept-language': 'en' } }));
  const body = await response.json();
  assert.equal(body.message, 'Please check the submitted details and try again.');
  assert.equal(body.code, 'VALIDATION_FAILED');
});

test('body caps match /api/admin/vendors (560KB) and /api/vendor/products (128KB) and emergency stop allows verify_mfa_login', async () => {
  const vendorsRoute = backendRoute(async () => Response.json({ success: true }));
  const okVendorBulk = await vendorsRoute(new NextRequest('http://localhost/api/admin/vendors', { method: 'POST', body: 'a'.repeat(100 * 1024) }));
  assert.equal(okVendorBulk.status, 200);
  const tooBigVendorBulk = await vendorsRoute(new NextRequest('http://localhost/api/admin/vendors', { method: 'POST', body: 'a'.repeat(561 * 1024) }));
  assert.equal(tooBigVendorBulk.status, 413);

  const vendorProdRoute = backendRoute(async () => Response.json({ success: true }));
  const okVendorProd = await vendorProdRoute(new NextRequest('http://localhost/api/vendor/products', { method: 'POST', body: 'b'.repeat(100 * 1024) }));
  assert.equal(okVendorProd.status, 200);
  const tooBigVendorProd = await vendorProdRoute(new NextRequest('http://localhost/api/vendor/products', { method: 'POST', body: 'b'.repeat(129 * 1024) }));
  assert.equal(tooBigVendorProd.status, 413);
});

test('emergency stop allows customer verify_mfa_login on /api/account/orders while blocking other writes', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const originalCwd = process.cwd();
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'panchabindu-emg-mfa-'));
  process.chdir(fixture);
  try {
    fs.mkdirSync(path.join(fixture, '.data'), { recursive: true });
    fs.writeFileSync(
      path.join(fixture, '.data/erp-phase4c-store.json'),
      JSON.stringify({ emergencyStopActive: true, automationKillSwitchActive: false, expenses: [], messageTemplates: [], messageLogs: [], automationRules: [], automationLogs: [], sheetsSyncHistory: [], scheduledJobs: [], encryptedCredentialsVault: {} })
    );
    const route = backendRoute(async () => Response.json({ success: true }));
    const mfaRes = await route(new NextRequest('http://localhost/api/account/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'verify_mfa_login', code: '123456' }),
    }));
    assert.equal(mfaRes.status, 200);
    const blockedRes = await route(new NextRequest('http://localhost/api/account/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'update_profile' }),
    }));
    assert.equal(blockedRes.status, 503);
    assert.equal((await blockedRes.json()).code, 'EMERGENCY_STOP');
  } finally {
    process.chdir(originalCwd);
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});
