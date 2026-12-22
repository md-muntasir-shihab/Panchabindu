import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resetProductionAdmin } from './reset-production-admin.mjs';

const baseEnv = {
  SUPABASE_URL: 'https://example.invalid',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
  CREDENTIALS_ENCRYPTION_KEY: 'a-unique-private-key-for-testing-only-123',
};

function makeAdmin(overrides = {}) {
  return {
    userId: 'usr-super-admin',
    username: 'admin',
    internalEmailAlias: 'admin@internal.bongoconsign.local',
    email: null,
    displayNameBn: 'সুপার অ্যাডমিন',
    displayNameEn: 'Super Admin',
    roleSlug: 'super_admin',
    vendorId: null,
    passwordHash: 'scrypt$16384$8$1$00$00',
    mustChangePassword: false,
    temporaryPasswordExpiresAt: '2020-01-01T00:00:00.000Z',
    totpEnrolled: true,
    require2fa: true,
    totpSecretEncrypted: 'enc:v1:corrupt',
    lastUsedTotpStep: 12345,
    backupCodeHashes: ['old-hash'],
    maxDiscountBp: 5000,
    maskCustomerPiiForVendor: false,
    isActive: false,
    failedLoginAttempts: 5,
    lockedUntilIso: '2099-01-01T00:00:00.000Z',
    lastLoginAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

test('resets locked super_admin with fresh Base32 TOTP secret, revokes sessions, logs audit without secrets', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-reset-test-'));
  const loginFile = path.join(dir, 'reset.txt');
  const store = {
    users: [makeAdmin(), makeAdmin({ userId: 'usr-staff', username: 'staff1', roleSlug: 'admin', isActive: true })],
    roles: [{ roleSlug: 'super_admin' }],
    auditLogs: [],
  };
  const sessions = {
    adminSessions: [
      { sessionId: 's1', userId: 'usr-super-admin', revokedAt: null },
      { sessionId: 's2', userId: 'usr-staff', revokedAt: null },
    ],
  };
  let commit;
  const fetchImpl = async (url, options) => {
    assert.equal(options.headers.Authorization, `Bearer ${baseEnv.SUPABASE_SERVICE_ROLE_KEY}`);
    if (url.endsWith('/erp_read_runtime_state')) {
      return new Response(
        JSON.stringify({
          revision: '7',
          documents: {
            'erp-admin-store.json': store,
            'erp-security-sessions.json': sessions,
          },
        }),
        { status: 200 },
      );
    }
    assert.ok(fs.existsSync(loginFile));
    commit = JSON.parse(options.body);
    return new Response(JSON.stringify('8'), { status: 200 });
  };

  try {
    const result = await resetProductionAdmin({
      env: {
        ...baseEnv,
        PANCHABINDU_RESET_ADMIN_NEW_USERNAME: 'owner_admin',
        PANCHABINDU_RESET_ADMIN_EMAIL: 'Owner@Example.com',
      },
      fetchImpl,
      loginFile,
    });

    assert.equal(result.username, 'owner_admin');
    assert.equal(result.revokedSessions, 1);
    const content = fs.readFileSync(loginFile, 'utf8');
    const password = content.match(/Temporary password: (\S+)/)?.[1];
    assert.ok(password && password.length >= 24);
    if (process.platform !== 'win32') assert.equal(fs.statSync(loginFile).mode & 0o777, 0o600);

    assert.equal(commit.expected_revision, '7');
    const nextAdmin = commit.changes['erp-admin-store.json'].users.find((u) => u.userId === 'usr-super-admin');
    assert.equal(nextAdmin.username, 'owner_admin');
    assert.equal(nextAdmin.internalEmailAlias, 'owner_admin@internal.bongoconsign.local');
    assert.equal(nextAdmin.email, 'owner@example.com');
    assert.equal(nextAdmin.isActive, true);
    assert.equal(nextAdmin.mustChangePassword, true);
    assert.equal(nextAdmin.temporaryPasswordExpiresAt, null);
    assert.equal(nextAdmin.failedLoginAttempts, 0);
    assert.equal(nextAdmin.lockedUntilIso, null);
    assert.equal(nextAdmin.require2fa, true);
    assert.equal(nextAdmin.totpEnrolled, false);
    assert.equal(nextAdmin.lastUsedTotpStep, null);
    assert.deepEqual(nextAdmin.backupCodeHashes, []);

    const [, n, r, p, salt, hash] = nextAdmin.passwordHash.split('$');
    assert.equal(
      crypto.scryptSync(password, Buffer.from(salt, 'hex'), 64, { N: Number(n), r: Number(r), p: Number(p) }).toString('hex'),
      hash,
    );

    const [, , iv, tag, ciphertext] = nextAdmin.totpSecretEncrypted.split(':');
    const key = crypto.createHmac('sha256', baseEnv.CREDENTIALS_ENCRYPTION_KEY).update('panchagarh-kdf-v1:aes-256-gcm-at-rest').digest();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'hex'));
    decipher.setAuthTag(Buffer.from(tag, 'hex'));
    const plainBase32 = Buffer.concat([decipher.update(Buffer.from(ciphertext, 'hex')), decipher.final()]).toString('utf8');
    assert.match(plainBase32, /^[A-Z2-7]{16,}$/);

    const audit = commit.changes['erp-admin-store.json'].auditLogs[0];
    assert.equal(audit.actionCode, 'CLI_SUPER_ADMIN_RECOVERY_RESET');
    assert.equal(JSON.stringify(audit).includes(password), false);
    assert.equal(JSON.stringify(audit).includes(plainBase32), false);

    const updatedSessions = commit.changes['erp-security-sessions.json'].adminSessions;
    assert.ok(updatedSessions.find((s) => s.sessionId === 's1').revokedAt);
    assert.equal(updatedSessions.find((s) => s.sessionId === 's2').revokedAt, null);

    await assert.rejects(resetProductionAdmin({ env: baseEnv, fetchImpl, loginFile }), /EEXIST/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('refuses ambiguous multiple super_admins, non-super_admin targets, weak inputs, and username conflicts', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-reset-guard-'));
  const store = {
    users: [
      makeAdmin({ userId: 'u1', username: 'owner_one' }),
      makeAdmin({ userId: 'u2', username: 'owner_two' }),
      makeAdmin({ userId: 'u3', username: 'staff_one', roleSlug: 'admin', email: 'taken@example.com' }),
    ],
    roles: [{ roleSlug: 'super_admin' }],
    auditLogs: [],
  };
  const fetchImpl = async () =>
    new Response(JSON.stringify({ revision: '3', documents: { 'erp-admin-store.json': store } }), { status: 200 });

  try {
    await assert.rejects(
      resetProductionAdmin({ env: baseEnv, fetchImpl, loginFile: path.join(dir, 'a.txt') }),
      /Multiple super_admin/,
    );
    await assert.rejects(
      resetProductionAdmin({
        env: { ...baseEnv, PANCHABINDU_RESET_ADMIN_TARGET_USERNAME: 'staff_one' },
        fetchImpl,
        loginFile: path.join(dir, 'b.txt'),
      }),
      /not a super_admin/,
    );
    await assert.rejects(
      resetProductionAdmin({
        env: {
          ...baseEnv,
          PANCHABINDU_RESET_ADMIN_TARGET_USERNAME: 'owner_one',
          PANCHABINDU_RESET_ADMIN_NEW_USERNAME: 'owner_two',
        },
        fetchImpl,
        loginFile: path.join(dir, 'c.txt'),
      }),
      /already used/,
    );
    await assert.rejects(
      resetProductionAdmin({
        env: {
          ...baseEnv,
          PANCHABINDU_RESET_ADMIN_TARGET_USERNAME: 'owner_one',
          PANCHABINDU_RESET_ADMIN_EMAIL: 'taken@example.com',
        },
        fetchImpl,
        loginFile: path.join(dir, 'd.txt'),
      }),
      /already used/,
    );
    await assert.rejects(
      resetProductionAdmin({
        env: { ...baseEnv, PANCHABINDU_RESET_ADMIN_PASSWORD: 'short' },
        fetchImpl,
        loginFile: path.join(dir, 'e.txt'),
      }),
      /at least 16 characters/,
    );
    await assert.rejects(
      resetProductionAdmin({
        env: { ...baseEnv, PANCHABINDU_RESET_ADMIN_NEW_USERNAME: 'bad user!' },
        fetchImpl,
        loginFile: path.join(dir, 'f.txt'),
      }),
      /must match/,
    );
    assert.equal(fs.readdirSync(dir).length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
