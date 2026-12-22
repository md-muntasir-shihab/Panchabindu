import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiRequest } from '../http';
import { GET, POST } from '../../../app/api/admin/auth/route';
import { readAdminStore, writeAdminStore } from '../admin/phase4a-service';
import { hashPassword, generateTotpCode, verifyAdminSessionToken } from './crypto-session';

// AUTH-01: login responses no longer echo the full session token in the body;
// the HttpOnly Set-Cookie header is the only carrier. Tests read the token from
// the response's set-cookie header instead of the JSON body.

const req = (body: object, cookie?: string, csrf?: string) => new ApiRequest('http://localhost/api/admin/auth', { method: 'POST', headers: { host: 'localhost', origin: 'http://localhost', 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...(csrf ? { 'x-csrf-token': csrf } : {}) }, body: JSON.stringify(body) });
const getReq = (cookie?: string) => new ApiRequest('http://localhost/api/admin/auth', { method: 'GET', headers: { host: 'localhost', origin: 'http://localhost', ...(cookie ? { cookie } : {}) } });

/** Extract the bg_admin_session value from a Response's set-cookie headers. */
function sessionTokenFromResponse(response: Response): string | undefined {
  return response.headers
    .getSetCookie()
    .map((raw: string) => raw.match(/^bg_admin_session=([^;]+)/)?.[1])
    .find((value: string | undefined): value is string => Boolean(value));
}

test('self-service MFA setup, backup codes, password and session revocation', async () => {
  const store = readAdminStore();
  const user = store.users.find(u => u.roleSlug === 'marketing_manager')!;
  user.passwordHash = hashPassword('InitialTest#2026'); user.mustChangePassword = false; user.temporaryPasswordExpiresAt = null;
  // An old inactive enrollment must be replaced only after the new code is verified.
  user.require2fa = false; user.totpEnrolled = true; user.failedLoginAttempts = 0; user.lockedUntilIso = null;
  writeAdminStore(store);
  const login = async (password: string, totpCode = '') => POST(req({ action: 'login', username: user.username, password, totpCode }));
  const initial = await login('InitialTest#2026');
  assert.equal(initial.status, 200, await initial.clone().text());
  const first = await initial.json() as { csrfToken: string };
  // AUTH-01: the body must NOT carry the session token any more.
  assert.equal((first as { sessionToken?: string }).sessionToken, undefined);
  const firstToken = sessionTokenFromResponse(initial);
  assert.ok(firstToken, 'set-cookie must carry bg_admin_session');
  const cookie = `bg_admin_session=${firstToken}`;
  assert.equal((await POST(req({ action: 'start_mfa', currentPassword: 'InitialTest#2026' }, cookie))).status, 403);
  const start = await POST(req({ action: 'start_mfa', currentPassword: 'InitialTest#2026' }, cookie, first.csrfToken));
  assert.equal(start.status, 200, await start.clone().text());
  const { setupUri } = await start.json() as { setupUri: string };
  const secret = new URL(setupUri).searchParams.get('secret')!;
  assert.ok(secret);
  const invalid = await POST(req({ action: 'enable_mfa', currentPassword: 'InitialTest#2026', totpCode: 'not-a-code' }, cookie, first.csrfToken));
  assert.equal(invalid.status, 400);
  const enable = await POST(req({ action: 'enable_mfa', currentPassword: 'InitialTest#2026', totpCode: generateTotpCode(secret) }, cookie, first.csrfToken));
  assert.equal(enable.status, 200, await enable.clone().text());
  const enableBody = await enable.json() as { recoveryBackupCodes: string[]; sessionRotated?: boolean; csrfToken?: string };
  const { recoveryBackupCodes } = enableBody;
  assert.equal(recoveryBackupCodes.length, 8);
  assert.equal(enableBody.sessionRotated, true);
  assert.ok(enableBody.csrfToken, 'rotated session must supply a fresh csrfToken');
  const rotatedToken = sessionTokenFromResponse(enable);
  assert.ok(rotatedToken && rotatedToken !== firstToken, 'enable_mfa must rotate the session cookie');
  assert.equal(verifyAdminSessionToken(firstToken), null);
  const meAfterEnable = await GET(getReq(`bg_admin_session=${rotatedToken}`));
  assert.equal(meAfterEnable.status, 200);
  const meBody = await meAfterEnable.json() as { authenticated: boolean; csrfToken?: string };
  assert.equal(meBody.authenticated, true);
  assert.ok(meBody.csrfToken, 'GET /api/admin/auth must return csrfToken for hydrated sessions');
  assert.equal((await login('InitialTest#2026')).status, 401);
  const backupLogin = await login('InitialTest#2026', recoveryBackupCodes[0]);
  assert.equal(backupLogin.status, 200, await backupLogin.clone().text());
  assert.equal((await login('InitialTest#2026', recoveryBackupCodes[0])).status, 401);
  const active = await backupLogin.json() as { csrfToken: string };
  const activeToken = sessionTokenFromResponse(backupLogin);
  assert.ok(activeToken);
  const activeCookie = `bg_admin_session=${activeToken}`;
  assert.equal((await POST(req({ action: 'disable_mfa', currentPassword: 'wrong', totpCode: recoveryBackupCodes[1] }, activeCookie, active.csrfToken))).status, 400);
  assert.equal((await POST(req({ action: 'disable_mfa', currentPassword: 'InitialTest#2026', totpCode: recoveryBackupCodes[1] }, activeCookie, active.csrfToken))).status, 400);
  const disable = await POST(req({ action: 'disable_mfa', currentPassword: 'InitialTest#2026', totpCode: generateTotpCode(secret, Date.now() + 30_000) }, activeCookie, active.csrfToken));
  assert.equal(disable.status, 200, await disable.clone().text());
  assert.equal(verifyAdminSessionToken(activeToken), null);
  const withoutMfa = await login('InitialTest#2026'); assert.equal(withoutMfa.status, 200);
  const changedSession = await withoutMfa.json() as { csrfToken: string };
  const changedToken = sessionTokenFromResponse(withoutMfa);
  assert.ok(changedToken);
  const change = await POST(req({ action: 'change_password', currentPassword: 'InitialTest#2026', newPassword: 'AnotherSecure#2026' }, `bg_admin_session=${changedToken}`, changedSession.csrfToken));
  assert.equal(change.status, 200, await change.clone().text());
  assert.equal(verifyAdminSessionToken(changedToken), null);
  assert.equal((await login('InitialTest#2026')).status, 401);
  assert.equal((await login('AnotherSecure#2026')).status, 200);
});

test('own profile recovery email/phone update, vendor optional vs role-mandatory 2FA, Bangla-digit TOTP, and 2FA-only first-login gate', async () => {
  const toBanglaDigits = (s: string) =>
    s.replace(/\d/g, (d) => String.fromCharCode(0x09e6 + Number(d)));
  const store = readAdminStore();
  const user = store.users.find(u => u.roleSlug === 'vendor')!;
  const vendorRole = store.roles.find(r => r.roleSlug === 'vendor')!;
  const prevRoleRequire2fa = vendorRole.require2fa;
  vendorRole.require2fa = true;
  user.passwordHash = hashPassword('VendorGate#2026');
  user.mustChangePassword = false;
  user.temporaryPasswordExpiresAt = null;
  user.require2fa = true;
  user.totpEnrolled = false;
  user.failedLoginAttempts = 0;
  user.lockedUntilIso = null;
  writeAdminStore(store);

  try {
    const gateLogin = await POST(req({ action: 'login', username: user.username, password: 'VendorGate#2026' }));
    assert.equal(gateLogin.status, 200, await gateLogin.clone().text());
    const gateData = await gateLogin.json() as { requiresFirstLoginGate?: boolean; totpSetupUri?: string; csrfToken?: string; user?: { userId: string } };
    assert.equal(gateData.requiresFirstLoginGate, true);
    assert.ok(gateData.totpSetupUri);
    const gateToken = sessionTokenFromResponse(gateLogin);
    assert.ok(gateToken);
    const secret = new URL(gateData.totpSetupUri!).searchParams.get('secret')!;

    // Completing 2FA-only gate without supplying newPassword (using Bangla digits + hyphen) must succeed.
    const rawCode = generateTotpCode(secret);
    const banglaCode = `${toBanglaDigits(rawCode.slice(0, 3))}-${toBanglaDigits(rawCode.slice(3))}`;
    const completed = await POST(
      req(
        {
          action: 'complete_first_login',
          userId: gateData.user?.userId ?? user.userId,
          currentPassword: 'VendorGate#2026',
          totpCode: banglaCode,
        },
        `bg_admin_session=${gateToken}`,
        gateData.csrfToken
      )
    );
    assert.equal(completed.status, 200, await completed.clone().text());
    const fullToken = sessionTokenFromResponse(completed);
    const completedBody = await completed.json() as { csrfToken: string };
    assert.ok(fullToken);

    // When the vendor role explicitly requires 2FA, vendor cannot disable it.
    const blockedDisable = await POST(
      req(
        {
          action: 'disable_mfa',
          currentPassword: 'VendorGate#2026',
          totpCode: generateTotpCode(secret, Date.now() + 30_000),
        },
        `bg_admin_session=${fullToken}`,
        completedBody.csrfToken
      )
    );
    assert.equal(blockedDisable.status, 400);

    // Own profile update saves recovery email + phone and GET reflects them.
    const updated = await POST(
      req(
        {
          action: 'update_profile',
          displayNameBn: 'ভেন্ডর প্রোফাইল টেস্ট',
          displayNameEn: 'Vendor Profile Test',
          email: 'vendor.recovery@panchabindu.test',
          phone: '01799887766',
        },
        `bg_admin_session=${fullToken}`,
        completedBody.csrfToken
      )
    );
    assert.equal(updated.status, 200, await updated.clone().text());
    const sessionCheck = await GET(getReq(`bg_admin_session=${fullToken}`));
    assert.equal(sessionCheck.status, 200);
    const sessionData = await sessionCheck.json() as { user?: { email?: string; phone?: string; roleRequire2fa?: boolean } };
    assert.equal(sessionData.user?.email, 'vendor.recovery@panchabindu.test');
    assert.equal(sessionData.user?.phone, '01799887766');
    assert.equal(sessionData.user?.roleRequire2fa, true);

    // When the vendor role has require2fa === false (default universal optional 2FA), vendor CAN disable optional 2FA.
    const storeOptional = readAdminStore();
    storeOptional.roles.find(r => r.roleSlug === 'vendor')!.require2fa = false;
    writeAdminStore(storeOptional);
    const sessionOptional = await GET(getReq(`bg_admin_session=${fullToken}`));
    assert.equal(sessionOptional.status, 200);
    const sessionOptionalData = await sessionOptional.json() as { user?: { roleRequire2fa?: boolean } };
    assert.equal(sessionOptionalData.user?.roleRequire2fa, false);
    const allowedDisable = await POST(
      req(
        {
          action: 'disable_mfa',
          currentPassword: 'VendorGate#2026',
          totpCode: generateTotpCode(secret, Date.now() + 60_000),
        },
        `bg_admin_session=${fullToken}`,
        completedBody.csrfToken
      )
    );
    assert.equal(allowedDisable.status, 200, await allowedDisable.clone().text());
  } finally {
    const restore = readAdminStore();
    restore.roles.find(r => r.roleSlug === 'vendor')!.require2fa = prevRoleRequire2fa;
    writeAdminStore(restore);
  }
});
