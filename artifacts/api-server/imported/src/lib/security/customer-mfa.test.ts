import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiRequest } from '../http';
import { GET as accountGET, POST as accountPOST } from '../../../app/api/account/orders/route';
import { GET as adminAuthGET, POST as adminAuthPOST } from '../../../app/api/admin/auth/route';
import { readAdminStore, writeAdminStore } from '../admin/phase4a-service';
import {
  CUSTOMER_SESSION_COOKIE_NAME,
  generateTotpCode,
  hashPassword,
} from './crypto-session';

const accountReq = (body: object, cookie?: string) =>
  new ApiRequest('http://localhost/api/account/orders', {
    method: 'POST',
    headers: {
      host: 'localhost',
      origin: 'http://localhost',
      'content-type': 'application/json',
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  });

const accountGetReq = (cookie?: string) =>
  new ApiRequest('http://localhost/api/account/orders', {
    method: 'GET',
    headers: {
      host: 'localhost',
      ...(cookie ? { cookie } : {}),
    },
  });

const adminReq = (body: object, cookie?: string, csrf?: string) =>
  new ApiRequest('http://localhost/api/admin/auth', {
    method: 'POST',
    headers: {
      host: 'localhost',
      origin: 'http://localhost',
      'content-type': 'application/json',
      ...(cookie ? { cookie } : {}),
      ...(csrf ? { 'x-csrf-token': csrf } : {}),
    },
    body: JSON.stringify(body),
  });

const adminGetReq = (cookie?: string) =>
  new ApiRequest('http://localhost/api/admin/auth', {
    method: 'GET',
    headers: {
      host: 'localhost',
      ...(cookie ? { cookie } : {}),
    },
  });

function cookieFromResponse(response: Response, name: string): string | undefined {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return response.headers
    .getSetCookie()
    .map((raw) => raw.match(new RegExp(`^${escaped}=([^;]+)`))?.[1])
    .find((val): val is string => Boolean(val));
}

test('Customer TOTP 2FA setup, 2-step login challenge, single-use backup codes & disable flow', async () => {
  const uniqueSuffix = Date.now().toString().slice(-6);
  const phone = `01799${uniqueSuffix}`;
  const email = `mfa-${uniqueSuffix}@example.com`;
  const password = 'CustomerSecure#2026';

  // 1. Register customer
  const regRes = await accountPOST(
    accountReq({ action: 'register', fullName: 'MFA Test Customer', phone, email, password }),
  );
  assert.equal(regRes.status, 200, await regRes.clone().text());
  const regData = (await regRes.json()) as { success: boolean; totpEnabled?: boolean };
  assert.equal(regData.success, true);
  assert.equal(regData.totpEnabled, false);
  const initialToken = cookieFromResponse(regRes, CUSTOMER_SESSION_COOKIE_NAME);
  assert.ok(initialToken);
  const cookie = `${CUSTOMER_SESSION_COOKIE_NAME}=${initialToken}`;

  // 2. Wrong password rejected when starting 2FA
  const wrongPwStart = await accountPOST(
    accountReq({ action: 'start_mfa', currentPassword: 'WrongPassword!' }, cookie),
  );
  assert.equal(wrongPwStart.status, 400);

  // 3. Start 2FA returns otpauth URI + manual Base32 secret
  const startRes = await accountPOST(
    accountReq({ action: 'start_mfa', currentPassword: password }, cookie),
  );
  assert.equal(startRes.status, 200, await startRes.clone().text());
  const startData = (await startRes.json()) as {
    success: boolean;
    setupUri: string;
    manualSecret: string;
  };
  assert.equal(startData.success, true);
  assert.ok(startData.setupUri.startsWith('otpauth://totp/'));
  assert.ok(startData.manualSecret.length >= 16);
  assert.equal(new URL(startData.setupUri).searchParams.get('secret'), startData.manualSecret);

  // 4. Enable 2FA with valid TOTP code -> returns 8 backup codes & refreshed cookie
  const enableRes = await accountPOST(
    accountReq(
      {
        action: 'enable_mfa',
        currentPassword: password,
        totpCode: generateTotpCode(startData.manualSecret),
      },
      cookie,
    ),
  );
  assert.equal(enableRes.status, 200, await enableRes.clone().text());
  const enableData = (await enableRes.json()) as {
    success: boolean;
    recoveryBackupCodes: string[];
    totpEnabled: boolean;
  };
  assert.equal(enableData.success, true);
  assert.equal(enableData.totpEnabled, true);
  assert.equal(enableData.recoveryBackupCodes.length, 8);
  const refreshedToken = cookieFromResponse(enableRes, CUSTOMER_SESSION_COOKIE_NAME);
  assert.ok(refreshedToken);
  const activeCookie = `${CUSTOMER_SESSION_COOKIE_NAME}=${refreshedToken}`;

  // 5. GET /api/account/orders reflects totpEnabled: true
  const profileRes = await accountGET(accountGetReq(activeCookie));
  assert.equal(profileRes.status, 200);
  const profileData = (await profileRes.json()) as { totpEnabled?: boolean };
  assert.equal(profileData.totpEnabled, true);

  // 6. Password-only login triggers two-step MFA challenge
  const challengeRes = await accountPOST(
    accountReq({ action: 'login', identifier: phone, password }),
  );
  assert.equal(challengeRes.status, 200);
  const challengeData = (await challengeRes.json()) as {
    success: boolean;
    requiresTotp?: boolean;
    mfaChallengeToken?: string;
  };
  assert.equal(challengeData.success, false);
  assert.equal(challengeData.requiresTotp, true);
  assert.ok(challengeData.mfaChallengeToken);

  // Wrong code rejected with 401
  const badVerify = await accountPOST(
    accountReq({
      action: 'verify_mfa_login',
      mfaChallengeToken: challengeData.mfaChallengeToken,
      totpCode: '000000',
    }),
  );
  assert.equal(badVerify.status, 401);

  // Single-use backup code completes sign-in; reusing same backup code is rejected
  const backupVerify = await accountPOST(
    accountReq({
      action: 'verify_mfa_login',
      mfaChallengeToken: challengeData.mfaChallengeToken,
      totpCode: enableData.recoveryBackupCodes[0],
    }),
  );
  assert.equal(backupVerify.status, 200, await backupVerify.clone().text());
  const verifiedData = (await backupVerify.json()) as { success: boolean; totpEnabled?: boolean };
  assert.equal(verifiedData.success, true);
  assert.equal(verifiedData.totpEnabled, true);

  const reuseBackup = await accountPOST(
    accountReq({
      action: 'verify_mfa_login',
      mfaChallengeToken: challengeData.mfaChallengeToken,
      totpCode: enableData.recoveryBackupCodes[0],
    }),
  );
  assert.equal(reuseBackup.status, 401);

  // 7. Disable 2FA rejects backup codes and requires live TOTP + password
  const backupDisable = await accountPOST(
    accountReq(
      {
        action: 'disable_mfa',
        currentPassword: password,
        totpCode: enableData.recoveryBackupCodes[1],
      },
      activeCookie,
    ),
  );
  assert.equal(backupDisable.status, 400);

  const nextStepTotp = generateTotpCode(startData.manualSecret, Date.now() + 30_000);
  const disableRes = await accountPOST(
    accountReq(
      {
        action: 'disable_mfa',
        currentPassword: password,
        totpCode: nextStepTotp,
      },
      activeCookie,
    ),
  );
  assert.equal(disableRes.status, 200, await disableRes.clone().text());
  const afterDisableCookie = `${CUSTOMER_SESSION_COOKIE_NAME}=${cookieFromResponse(disableRes, CUSTOMER_SESSION_COOKIE_NAME)}`;

  const afterDisableProfile = (await (
    await accountGET(accountGetReq(afterDisableCookie))
  ).json()) as { totpEnabled?: boolean };
  assert.equal(afterDisableProfile.totpEnabled, false);

  // Login without 2FA now succeeds directly
  const directLogin = await accountPOST(
    accountReq({ action: 'login', identifier: phone, password }),
  );
  assert.equal(directLogin.status, 200);
  const directData = (await directLogin.json()) as { success: boolean; totpEnabled?: boolean };
  assert.equal(directData.success, true);
  assert.equal(directData.totpEnabled, false);
});

test('Staff TOTP status endpoint & rotate flow preserves existing enrollment until verified', async () => {
  const store = readAdminStore();
  const staff = store.users.find((u) => u.roleSlug === 'order_staff') ?? store.users.find((u) => u.roleSlug === 'marketing_manager')!;
  staff.passwordHash = hashPassword('StaffRotate#2026');
  staff.mustChangePassword = false;
  staff.require2fa = false;
  staff.totpEnrolled = false;
  staff.failedLoginAttempts = 0;
  staff.lockedUntilIso = null;
  writeAdminStore(store);

  const loginRes = await adminAuthPOST(
    adminReq({ action: 'login', username: staff.username, password: 'StaffRotate#2026' }),
  );
  assert.equal(loginRes.status, 200, await loginRes.clone().text());
  const loginBody = (await loginRes.json()) as { csrfToken: string };
  const token = cookieFromResponse(loginRes, 'bg_admin_session');
  assert.ok(token);
  const cookie = `bg_admin_session=${token}`;

  const statusBefore = (await (await adminAuthGET(adminGetReq(cookie))).json()) as {
    authenticated?: boolean;
    user?: { twoFactorActive?: boolean } | null;
  };
  assert.equal(statusBefore.authenticated, true);
  assert.equal(statusBefore.user?.twoFactorActive, false);

  const start1 = await adminAuthPOST(
    adminReq({ action: 'start_mfa', currentPassword: 'StaffRotate#2026' }, cookie, loginBody.csrfToken),
  );
  assert.equal(start1.status, 200);
  const { manualSecret: secret1 } = (await start1.json()) as { manualSecret: string };

  const enable1 = await adminAuthPOST(
    adminReq(
      { action: 'enable_mfa', currentPassword: 'StaffRotate#2026', totpCode: generateTotpCode(secret1) },
      cookie,
      loginBody.csrfToken,
    ),
  );
  assert.equal(enable1.status, 200);

  // Re-login using secret1
  const reloginRes = await adminAuthPOST(
    adminReq({
      action: 'login',
      username: staff.username,
      password: 'StaffRotate#2026',
      totpCode: generateTotpCode(secret1, Date.now() + 30_000),
    }),
  );
  assert.equal(reloginRes.status, 200, await reloginRes.clone().text());
  const reloginBody = (await reloginRes.json()) as { csrfToken: string };
  const token2 = cookieFromResponse(reloginRes, 'bg_admin_session')!;
  const cookie2 = `bg_admin_session=${token2}`;

  const statusAfter = (await (await adminAuthGET(adminGetReq(cookie2))).json()) as {
    user?: { twoFactorActive?: boolean } | null;
  };
  assert.equal(statusAfter.user?.twoFactorActive, true);

  // Calling start_mfa without rotate: true must fail cleanly when 2FA is active
  const blockedNoRotate = await adminAuthPOST(
    adminReq({ action: 'start_mfa', currentPassword: 'StaffRotate#2026' }, cookie2, reloginBody.csrfToken),
  );
  assert.equal(blockedNoRotate.status, 400);

  // Calling start_mfa with rotate: true issues a pending secret without disabling 2FA
  const rotateRes = await adminAuthPOST(
    adminReq({ action: 'start_mfa', currentPassword: 'StaffRotate#2026', rotate: true }, cookie2, reloginBody.csrfToken),
  );
  assert.equal(rotateRes.status, 200, await rotateRes.clone().text());
  const { manualSecret: secret2 } = (await rotateRes.json()) as { manualSecret: string };
  assert.notEqual(secret2, secret1);

  const enableRotated = await adminAuthPOST(
    adminReq(
      { action: 'enable_mfa', currentPassword: 'StaffRotate#2026', totpCode: generateTotpCode(secret2) },
      cookie2,
      reloginBody.csrfToken,
    ),
  );
  assert.equal(enableRotated.status, 200, await enableRotated.clone().text());
});
