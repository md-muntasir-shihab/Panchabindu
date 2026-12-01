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
