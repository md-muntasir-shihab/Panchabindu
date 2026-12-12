// Regression: vendor profile guard — VP-01 (payout account masked in request
// DTOs) + VP-02 (onboarding answers accept only the 15 known question keys).
// Runs against a disposable strict-auth preview; never depends on port 3000.
// Fails before the VP-01/VP-02 fixes land; must pass after.

import test from 'node:test';
import assert from 'node:assert/strict';
import { loginAdmin, useServer } from './admin-test-helpers.mjs';

const VENDOR_PASSWORD = 'VendorProfileAudit#2026!Pass99';
const server = useServer({ label: 'vendor-profile', vendorPassword: VENDOR_PASSWORD });
let vendorSession;

async function getVendorContext() {
  const BASE = server.baseUrl;
  vendorSession ??= loginAdmin(BASE, { username: 'rupganj_vendor', password: VENDOR_PASSWORD, rotatedPassword: 'VendorProfileRotated#2026!Pass99' });
  const session = await vendorSession;
  const res = await fetch(`${BASE}/api/vendor/workspace`, {
    headers: { Origin: BASE, Cookie: session.cookie },
  });
  assert.equal(res.status, 200, `Expected 200 from GET /api/vendor/workspace, got ${res.status}`);
  const data = await res.json();
  assert.equal(data.success, true, 'Vendor workspace must be authorized in preview');
  return {
    csrfToken: data.csrfToken || session.csrfToken,
    cookie: session.cookie,
    workspace: data.workspace,
  };
}

function vendorHeaders(ctx) {
  const headers = { Origin: server.baseUrl, 'Content-Type': 'application/json' };
  if (ctx.csrfToken) headers['x-csrf-token'] = ctx.csrfToken;
  if (ctx.cookie) headers['Cookie'] = ctx.cookie;
  return headers;
}

test('VP-01: a pending profile-change request returns a MASKED payout account in the vendor workspace', async () => {
  const ctx = await getVendorContext();

  // File a payout-account change request first.
  const file = await fetch(`${server.baseUrl}/api/vendor/profile`, {
    method: 'POST',
    headers: vendorHeaders(ctx),
    body: JSON.stringify({ payoutAccountNo: '01712345678' }),
  });
  // 201 = filed; 400 = one is already pending (also fine — reuse it below).
  assert.ok([201, 400].includes(file.status), `profile request failed: ${file.status}`);

  const res = await fetch(`${server.baseUrl}/api/vendor/workspace`, { headers: { Origin: server.baseUrl, Cookie: ctx.cookie } });
  const data = await res.json();
  assert.equal(data.success, true);

  const requests = data.workspace.requests ?? [];
  const withPayout = requests.filter(
    (r) => typeof r.payload?.payoutAccountNo === 'string' && r.payload.payoutAccountNo.length > 0
  );
  for (const r of withPayout) {
    assert.match(
      r.payload.payoutAccountNo,
      /^•+|^\*+|^\d{0,4}$/,
      `VP-01: vendor-visible request payload must mask the payout account, got "${r.payload.payoutAccountNo}"`
    );
    assert.notEqual(
      r.payload.payoutAccountNo,
      '01712345678',
      'VP-01: full payout account number must never reach the vendor workspace request DTO'
    );
  }
});

test('VP-02: onboarding POST with an unknown answer key is rejected with 400', async () => {
  const ctx = await getVendorContext();

  const res = await fetch(`${server.baseUrl}/api/vendor/onboarding`, {
    method: 'POST',
    headers: vendorHeaders(ctx),
    body: JSON.stringify({ answers15: { __not_a_real_question__: 'x' } }),
  });
  assert.equal(res.status, 400, `Unknown onboarding key must be rejected, got ${res.status}`);
  const data = await res.json();
  assert.equal(data.success, false);
});

test('VP-02 (guard parity): a known onboarding question key is still accepted', async () => {
  const ctx = await getVendorContext();

  // q1 is the first onboarding question key in every seed; if the preview
  // schema whitelists the 15 real keys this passes. Use the workspace-provided
  // question list when present so the test does not hardcode keys.
  const keys = (ctx.workspace.profile?.onboardingAnswers ?? []).map((a) => a.key);
  const firstKey = keys[0] ?? 'q1';
  const res = await fetch(`${server.baseUrl}/api/vendor/onboarding`, {
    method: 'POST',
    headers: vendorHeaders(ctx),
    body: JSON.stringify({ answers15: { [firstKey]: 'VP-02 প্যারিটি পরীক্ষা উত্তর' } }),
  });
  // 201 = filed. 400 is valid ONLY when the request passes schema validation
  // and hits a documented business-rule guard (capability disabled, incomplete
  // 15-question form, or an already-pending request), never key rejection.
  if (res.status === 400) {
    const data = await res.json();
    const err = data.errorBn ?? '';
    assert.ok(
      err.includes('অপেক্ষায়') || err.includes('বন্ধ রেখেছেন') || err.includes('অসম্পূর্ণ'),
      `400 must come from a domain guard (not unknown-key rejection), got: ${err}`
    );
    assert.ok(!err.includes('অজানা অনবোর্ডিং'), `Valid key ${firstKey} triggered key-whitelist error`);
  } else {
    assert.equal(res.status, 201, `Legit onboarding answer must be accepted, got ${res.status}`);
  }
});
