import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// The real password-reset adapter writes identity state. Never run it against the
// repository's persistent .data directory or reuse credentials between test runs.
const originalCwd = process.cwd();
const fixtureCwd = mkdtempSync(path.join(tmpdir(), 'panchabindu-password-reset-'));
process.chdir(fixtureCwd);
after(() => {
  process.chdir(originalCwd);
  rmSync(fixtureCwd, { recursive: true, force: true });
});

// The identity modules read their env on first call; keep the runner hermetic.
process.env.NODE_ENV = 'test';
process.env.PANCHABINDU_PERSISTENCE = 'json';
process.env.CREDENTIALS_ENCRYPTION_KEY = 'test-key-0123456789abcdef0123456789abcdef';
process.env.APP_URL = 'https://shop.example.test';

const { normalizeEmail, normalizePhone, maskEmail, maskPhone } = await import(
  '../../artifacts/api-server/imported/src/lib/identity/contact'
);
const { requestPasswordReset, completePasswordReset, buildRecoveryRedirect, RESET_REQUEST_MESSAGE_BN } =
  await import('../../artifacts/api-server/imported/src/lib/identity/password-reset');
const { checkRateLimit, resetRateLimitsForTest } = await import(
  '../../artifacts/api-server/imported/src/lib/security/crypto-session'
);

function fakeGateway(overrides: Record<string, unknown> = {}) {
  const calls: string[] = [];
  const gateway = {
    configured: true,
    ensureMailbox: async (email: string) => {
      calls.push(`ensure:${email}`);
      return true;
    },
    sendRecoveryEmail: async (email: string, redirectTo: string) => {
      calls.push(`send:${email}:${redirectTo}`);
      return { ok: true };
    },
    verifyRecoveryToken: async (token: string) => (token === 'staff-token' ? 'staff@example.com' : null),
    verifyRecoveryOtp: async (hash: string) => (hash === 'customer-hash' ? 'shopper@example.com' : null),
    ...overrides,
  };
  return { gateway, calls };
}

// ---------------------------------------------------------------------------
// contact normalisation (shared by admin, vendor and customer accounts)
// ---------------------------------------------------------------------------

test('emails are trimmed, lower-cased and validated', () => {
  assert.equal(normalizeEmail('  Muntasir@Example.COM '), 'muntasir@example.com');
  assert.equal(normalizeEmail('not-an-email'), null);
  assert.equal(normalizeEmail('a..b@example.com'), null);
  assert.equal(normalizeEmail('x'.repeat(250) + '@example.com'), null);
  assert.equal(normalizeEmail(42), null);
});

test('Bangladeshi phone numbers normalise to 01XXXXXXXXX', () => {
  assert.equal(normalizePhone('+8801711002233'), '01711002233');
  assert.equal(normalizePhone('8801711002233'), '01711002233');
  assert.equal(normalizePhone('017 1100 2233'), '01711002233');
  assert.equal(normalizePhone('1711002233'), '01711002233');
  assert.equal(normalizePhone('0123456789'), null);
});

test('log/UI masking hides most of the identifier', () => {
  assert.equal(maskEmail('muntasir@example.com'), 'mu******@example.com');
  assert.equal(maskPhone('01711002233'), '017****2233');
  assert.equal(maskEmail(null), null);
});

// ---------------------------------------------------------------------------
// requesting a recovery link
// ---------------------------------------------------------------------------

test('unknown addresses get the same generic answer and no mail is sent', async () => {
  const { gateway, calls } = fakeGateway();
  const result = await requestPasswordReset(
    { email: 'nobody@example.com' },
    { gateway, lookupStaff: () => null, lookupCustomer: () => null, rateLimit: () => ({ allowed: true }) }
  );
  assert.equal(result.success, true);
  assert.equal(result.messageBn, RESET_REQUEST_MESSAGE_BN);
  assert.equal(result.delivered, false);
  assert.deepEqual(calls, []);
});

test('a staff/vendor mailbox is mirrored into Supabase and receives the link', async () => {
  const { gateway, calls } = fakeGateway();
  const result = await requestPasswordReset(
    { email: 'Staff@Example.com', scope: 'staff' },
    { gateway, lookupStaff: () => ({ userId: 'usr-1' }), lookupCustomer: () => null, rateLimit: () => ({ allowed: true }) }
  );
  assert.equal(result.success, true);
  assert.equal(result.delivered, true);
  assert.deepEqual(calls, [
    'ensure:staff@example.com',
    'send:staff@example.com:https://shop.example.test/reset-password',
  ]);
});

test('customer scope never looks at staff accounts', async () => {
  const { gateway, calls } = fakeGateway();
  let staffLookups = 0;
  const result = await requestPasswordReset(
    { email: 'shopper@example.com', scope: 'customer' },
    {
      gateway,
      lookupStaff: () => {
        staffLookups += 1;
        return { userId: 'usr-1' };
      },
      lookupCustomer: () => ({ customerId: 'cust-1' }),
      rateLimit: () => ({ allowed: true }),
    }
  );
  assert.equal(result.success, true);
  assert.equal(staffLookups, 0);
  assert.equal(calls[1], 'send:shopper@example.com:https://shop.example.test/reset-password');
});

test('invalid email addresses are rejected before any lookup', async () => {
  const { gateway, calls } = fakeGateway();
  const result = await requestPasswordReset(
    { email: 'nope' },
    { gateway, rateLimit: () => ({ allowed: true }), lookupStaff: () => null, lookupCustomer: () => null }
  );
  assert.equal(result.success, false);
  assert.deepEqual(calls, []);
});

test('the real rate limiter stops the fourth request for the same mailbox', async () => {
  resetRateLimitsForTest();
  const { gateway } = fakeGateway();
  const deps = { gateway, lookupStaff: () => null, lookupCustomer: () => null, rateLimit: checkRateLimit };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const allowed = await requestPasswordReset({ email: 'limit@example.com' }, deps);
    assert.equal(allowed.success, true);
  }
  const blocked = await requestPasswordReset({ email: 'limit@example.com' }, deps);
  assert.equal(blocked.success, false);
  assert.match(String(blocked.errorBn), /১৫ মিনিট/);
  resetRateLimitsForTest();
});

test('an unconfigured gateway answers with a help message instead of pretending', async () => {
  const result = await requestPasswordReset(
    { email: 'staff@example.com' },
    {
      gateway: { ...fakeGateway().gateway, configured: false },
      lookupStaff: () => ({ userId: 'usr-1' }),
      lookupCustomer: () => null,
      rateLimit: () => ({ allowed: true }),
    }
  );
  assert.equal(result.success, false);
  assert.match(String(result.errorBn), /কনফিগার/);
});

// ---------------------------------------------------------------------------
// completing a reset
// ---------------------------------------------------------------------------

test('a recovery token swaps the password of the account Supabase verified', async () => {
  const { gateway } = fakeGateway();
  const applied: Array<[string, string]> = [];
  const result = await completePasswordReset(
    { accessToken: 'staff-token', newPassword: 'Brand#NewPass9' },
    {
      gateway,
      setStaffPassword: (email, password) => {
        applied.push([email, password]);
        return { success: true };
      },
      setCustomerPassword: () => false,
      rateLimit: () => ({ allowed: true }),
    }
  );
  assert.equal(result.success, true);
  assert.equal(result.accountKind, 'staff');
  assert.deepEqual(applied, [['staff@example.com', 'Brand#NewPass9']]);
});

test('a token_hash link falls back to the storefront customer account', async () => {
  const { gateway } = fakeGateway();
  const result = await completePasswordReset(
    { tokenHash: 'customer-hash', newPassword: 'Shopper#2026' },
    {
      gateway,
      setStaffPassword: () => ({ success: false }),
      setCustomerPassword: (email) => email === 'shopper@example.com',
      rateLimit: () => ({ allowed: true }),
    }
  );
  assert.equal(result.success, true);
  assert.equal(result.accountKind, 'customer');
});

test('invalid or missing tokens and weak passwords are refused', async () => {
  const { gateway } = fakeGateway();
  const deps = {
    gateway,
    setStaffPassword: () => ({ success: true }),
    setCustomerPassword: () => true,
    rateLimit: () => ({ allowed: true }),
  };
  assert.equal((await completePasswordReset({ accessToken: 'bogus', newPassword: 'LongEnough#1' }, deps)).success, false);
  assert.equal((await completePasswordReset({ newPassword: 'LongEnough#1' }, deps)).success, false);
  assert.equal((await completePasswordReset({ accessToken: 'staff-token', newPassword: 'short' }, deps)).success, false);
  assert.equal((await completePasswordReset({ accessToken: 'staff-token', newPassword: 'alllowercase12' }, deps)).success, false);

  const { setAdminPasswordByEmail, readAdminStore, writeAdminStore } = await import(
    '../../artifacts/api-server/imported/src/lib/admin/phase4a-service'
  );
  const store = readAdminStore();
  const vnd = store.users.find((u) => u.roleSlug === 'vendor')!;
  const vendorRole = store.roles.find((r) => r.roleSlug === 'vendor')!;
  const prevEmail = vnd.email;
  const prevReq = vnd.require2fa;
  const prevRoleReq = vendorRole.require2fa;
  vnd.email = 'vendor-reset-check@panchabindu.test';
  vnd.require2fa = false;
  vendorRole.require2fa = false;
  writeAdminStore(store);
  try {
    // When vendor role has optional 2FA, password reset does NOT force 2FA on.
    const resOptional = setAdminPasswordByEmail('vendor-reset-check@panchabindu.test', 'ResetVendor#2026');
    assert.equal(resOptional.success, true);
    const afterOptional = readAdminStore().users.find((u) => u.userId === vnd.userId)!;
    assert.equal(afterOptional.require2fa, false);
    assert.equal(afterOptional.mustChangePassword, false);

    // When vendor role explicitly mandates 2FA, password reset enforces require2fa = true.
    const mandatoryStore = readAdminStore();
    mandatoryStore.roles.find((r) => r.roleSlug === 'vendor')!.require2fa = true;
    writeAdminStore(mandatoryStore);
    const resMandatory = setAdminPasswordByEmail('vendor-reset-check@panchabindu.test', 'ResetVendor2#2026');
    assert.equal(resMandatory.success, true);
    const afterMandatory = readAdminStore().users.find((u) => u.userId === vnd.userId)!;
    assert.equal(afterMandatory.require2fa, true);
    assert.equal(afterMandatory.mustChangePassword, false);
  } finally {
    const restore = readAdminStore();
    const target = restore.users.find((u) => u.userId === vnd.userId)!;
    target.email = prevEmail;
    target.require2fa = prevReq;
    restore.roles.find((r) => r.roleSlug === 'vendor')!.require2fa = prevRoleReq;
    writeAdminStore(restore);
  }
});

test('the redirect target always points at the clean reset page without scope query params', () => {
  assert.equal(
    buildRecoveryRedirect('any', 'https://panchabindu.vercel.app/'),
    'https://panchabindu.vercel.app/reset-password'
  );
  assert.equal(
    buildRecoveryRedirect('staff', 'https://panchabindu.vercel.app/'),
    'https://panchabindu.vercel.app/reset-password'
  );
});

test('tokenHash recovery tokens are single-use and replay is rejected', async () => {
  const { gateway } = fakeGateway({
    verifyRecoveryOtp: async (hash: string) =>
      hash === 'one-time-token-hash-xyz' ? 'singleuse@example.com' : null,
  });
  const deps = {
    gateway,
    setStaffPassword: () => ({ success: false, errorBn: 'অ্যাকাউন্ট পাওয়া যায়নি।' }),
    setCustomerPassword: (email: string) => email === 'singleuse@example.com',
    rateLimit: () => ({ allowed: true }),
  };
  const first = await completePasswordReset(
    { tokenHash: 'one-time-token-hash-xyz', newPassword: 'SingleUse#2026!' },
    deps
  );
  assert.equal(first.success, true);
  assert.equal(first.accountKind, 'customer');

  const replay = await completePasswordReset(
    { tokenHash: 'one-time-token-hash-xyz', newPassword: 'SecondTry#2026!' },
    deps
  );
  assert.equal(replay.success, false);
  assert.equal(replay.reason, 'invalid_token');
});

test('recovery gateway classifies email_exists / 422 errors and builds direct token_hash URLs', async () => {
  const { isMailboxAlreadyExistsError, buildDirectRecoveryResetUrl } = await import(
    '../../artifacts/api-server/imported/src/lib/identity/recovery-gateway'
  );
  assert.equal(isMailboxAlreadyExistsError({ code: 'email_exists', message: 'User exists' }), true);
  assert.equal(isMailboxAlreadyExistsError({ status: 422, message: '' }), true);
  assert.equal(isMailboxAlreadyExistsError({ message: 'A user with this email address has already been registered' }), true);
  assert.equal(isMailboxAlreadyExistsError({ status: 422, code: 'validation_failed', message: 'Invalid email' }), false);
  assert.equal(isMailboxAlreadyExistsError({ status: 500, message: 'Internal error' }), false);

  assert.equal(
    buildDirectRecoveryResetUrl('https://panchabindu.vercel.app/reset-password', 'tok+abc/123='),
    'https://panchabindu.vercel.app/reset-password?token_hash=tok%2Babc%2F123%3D&type=recovery'
  );
});

test('customer OTP principal with verified email can recover password and upgrades to password auth', async () => {
  const {
    requestCustomerPhoneOtp,
    verifyCustomerPhoneOtp,
    updateCustomerEmailVerified,
    findPasswordCustomerByEmail,
    resetCustomerPasswordByEmail,
    loginPasswordCustomer,
    verifyCustomerSessionToken,
  } = await import('../../artifacts/api-server/imported/src/lib/security/crypto-session');

  const phone = '01744556677';
  const email = 'otp-upgrade-customer@panchabindu.test';
  const issued = requestCustomerPhoneOtp(phone);
  assert.equal(issued.success, true);
  const verified = verifyCustomerPhoneOtp(phone, issued.sandboxOtpCode!);
  assert.equal(verified.success, true);
  const oldToken = verified.sessionToken!;
  const emailRes = updateCustomerEmailVerified(verified.session!.customerId, email);
  assert.equal(emailRes.success, true);

  const found = findPasswordCustomerByEmail(email);
  assert.ok(found, 'OTP customer with email must be discoverable for password recovery');
  assert.equal(found!.phone, phone);

  const resetOk = resetCustomerPasswordByEmail(email, 'UpgradedPass#2026!');
  assert.equal(resetOk, true);
  assert.equal(verifyCustomerSessionToken(oldToken), null, 'prior OTP sessions must be revoked on reset');

  const login = loginPasswordCustomer(email, 'UpgradedPass#2026!');
  assert.equal(login.success, true, 'upgraded customer must be able to sign in with email + password');
});

test('bootstrap admin email env fallback matches usr-super-admin when email is unset and persists it', async () => {
  const { findAdminUserByEmail, setAdminPasswordByEmail, readAdminStore, writeAdminStore } = await import(
    '../../artifacts/api-server/imported/src/lib/admin/phase4a-service'
  );
  const prevEnv = process.env.PANCHAGARH_BOOTSTRAP_ADMIN_EMAIL;
  const store = readAdminStore();
  const superAdmin = store.users.find((u) => u.userId === 'usr-super-admin')!;
  const prevEmail = superAdmin.email;
  const prevHash = superAdmin.passwordHash;
  superAdmin.email = null;
  writeAdminStore(store);
  process.env.PANCHAGARH_BOOTSTRAP_ADMIN_EMAIL = 'Bootstrap.Admin@Panchabindu.Test';

  try {
    const matched = findAdminUserByEmail('bootstrap.admin@panchabindu.test');
    assert.ok(matched);
    assert.equal(matched!.userId, 'usr-super-admin');
    assert.equal(matched!.email, 'bootstrap.admin@panchabindu.test');

    // Also verify setAdminPasswordByEmail works when email is cleared again
    const s2 = readAdminStore();
    s2.users.find((u) => u.userId === 'usr-super-admin')!.email = null;
    writeAdminStore(s2);
    const reset = setAdminPasswordByEmail('bootstrap.admin@panchabindu.test', 'RecoveredSuper#2026!');
    assert.equal(reset.success, true, reset.errorBn);
    const after = readAdminStore().users.find((u) => u.userId === 'usr-super-admin')!;
    assert.equal(after.email, 'bootstrap.admin@panchabindu.test');
  } finally {
    if (prevEnv === undefined) delete process.env.PANCHAGARH_BOOTSTRAP_ADMIN_EMAIL;
    else process.env.PANCHAGARH_BOOTSTRAP_ADMIN_EMAIL = prevEnv;
    const restore = readAdminStore();
    const target = restore.users.find((u) => u.userId === 'usr-super-admin')!;
    target.email = prevEmail;
    target.passwordHash = prevHash;
    writeAdminStore(restore);
  }
});

// ---------------------------------------------------------------------------
// admin-created accounts must carry a recovery mailbox
// ---------------------------------------------------------------------------

test('create_user refuses accounts without a valid email', async () => {
  resetRateLimitsForTest();
  // The identity store persists between runs, so every username/email is unique per run.
  const run = Math.random().toString(36).slice(2, 10);
  const uniquePhone = `017${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  const { createAdminUserBySuperAdmin, getActorSecurityContext } = await import(
    '../../artifacts/api-server/imported/src/lib/admin/phase4a-service'
  );
  const ctx = getActorSecurityContext('usr-super-admin');
  assert.ok(ctx, 'the seeded super admin exists in the test store');

  const missing = createAdminUserBySuperAdmin(ctx!, {
    username: `no_email_${run}`,
    email: '',
    displayNameBn: 'নো ইমেইল',
    displayNameEn: 'No Email',
    roleSlug: 'marketing_manager',
  });
  assert.equal(missing.success, false);
  assert.match(String(missing.errorBn), /ইমেইল/);

  const invalid = createAdminUserBySuperAdmin(ctx!, {
    username: `bad_email_${run}`,
    email: 'not-an-email',
    displayNameBn: 'খারাপ ইমেইল',
    displayNameEn: 'Bad Email',
    roleSlug: 'marketing_manager',
  });
  assert.equal(invalid.success, false);

  const created = createAdminUserBySuperAdmin(ctx!, {
    username: `with_email_${run}`,
    email: `Staff.Member.${run}@Example.com`,
    phone: `+880${uniquePhone.slice(1)}`,
    displayNameBn: 'ইমেইলসহ স্টাফ',
    displayNameEn: 'Staff With Email',
    roleSlug: 'marketing_manager',
  });
  assert.equal(created.success, true, created.errorBn);
  assert.equal(created.user?.email, `staff.member.${run}@example.com`);
  assert.equal(created.user?.phone, uniquePhone);

  const duplicate = createAdminUserBySuperAdmin(ctx!, {
    username: `duplicate_email_${run}`,
    email: `Staff.Member.${run}@Example.com`,
    displayNameBn: 'ডুপ্লিকেট',
    displayNameEn: 'Duplicate',
    roleSlug: 'marketing_manager',
  });
  assert.equal(duplicate.success, false);
  assert.match(String(duplicate.errorBn), /ইমেইল/);
});
