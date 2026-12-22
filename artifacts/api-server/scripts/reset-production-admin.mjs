// One-time, operator-run recovery CLI for an existing super_admin in the production runtime database.
// Never expose this operation as an HTTP endpoint or commit its output file.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as OTPAuth from 'otpauth';

const defaultFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.data/PRODUCTION-ADMIN-RESET.txt');
const USERNAME_PATTERN = /^[a-z0-9_]{3,40}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function encryptedSecret(secret, masterKey) {
  const key = crypto.createHmac('sha256', masterKey).update('panchagarh-kdf-v1:aes-256-gcm-at-rest').digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return `enc:v1:${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${ciphertext.toString('hex')}`;
}

function passwordHash(password) {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$8$1$${salt.toString('hex')}$${derived.toString('hex')}`;
}

function resolveTargetUser(users, requestedTarget) {
  if (requestedTarget) {
    const clean = requestedTarget.trim().toLowerCase();
    const matched = users.find((u) => String(u.username || '').trim().toLowerCase() === clean);
    if (!matched) {
      throw new Error(`No admin account found with username "${clean}".`);
    }
    if (matched.roleSlug !== 'super_admin') {
      throw new Error(`Account "${clean}" is not a super_admin (role: ${matched.roleSlug}). Refusing to reset.`);
    }
    return matched;
  }

  const superAdmins = users.filter((u) => u.roleSlug === 'super_admin');
  if (superAdmins.length === 1) return superAdmins[0];
  if (superAdmins.length > 1) {
    const list = superAdmins.map((u) => u.username).join(', ');
    throw new Error(`Multiple super_admin accounts exist (${list}). Set PANCHABINDU_RESET_ADMIN_TARGET_USERNAME to choose one.`);
  }

  const adminByName = users.find((u) => String(u.username || '').trim().toLowerCase() === 'admin');
  if (adminByName && adminByName.roleSlug === 'super_admin') return adminByName;

  throw new Error('No existing super_admin account was found. Run production:setup-admin instead.');
}

function revokeTargetSessions(sessionDoc, targetUserId, nowIso) {
  if (!sessionDoc || !Array.isArray(sessionDoc.adminSessions)) return { updatedDoc: null, revokedCount: 0 };
  let revokedCount = 0;
  const adminSessions = sessionDoc.adminSessions.map((session) => {
    if (session && session.userId === targetUserId && !session.revokedAt) {
      revokedCount += 1;
      return { ...session, revokedAt: nowIso };
    }
    return session;
  });
  return {
    updatedDoc: revokedCount > 0 ? { ...sessionDoc, adminSessions } : null,
    revokedCount,
  };
}

export async function resetProductionAdmin({ env = process.env, fetchImpl = fetch, loginFile = defaultFile } = {}) {
  const masterKey = env.CREDENTIALS_ENCRYPTION_KEY?.trim();
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const rawUrl = (env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL)?.trim();
  if (!masterKey || masterKey.length < 32 || /^0+$/.test(masterKey) || /placeholder|replace|your-/i.test(masterKey)) {
    throw new Error('CREDENTIALS_ENCRYPTION_KEY must be the production key (at least 32 characters).');
  }
  if (!serviceKey || !rawUrl) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
  }
  const url = new URL(rawUrl);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('SUPABASE_URL must be a valid HTTPS project URL.');
  }

  const requestedTarget = env.PANCHABINDU_RESET_ADMIN_TARGET_USERNAME?.trim() || '';
  const requestedNewUsername = env.PANCHABINDU_RESET_ADMIN_NEW_USERNAME?.trim().toLowerCase() || '';
  const requestedPassword = env.PANCHABINDU_RESET_ADMIN_PASSWORD?.trim() || '';
  const requestedEmail = env.PANCHABINDU_RESET_ADMIN_EMAIL?.trim().toLowerCase() || '';

  if (requestedNewUsername && !USERNAME_PATTERN.test(requestedNewUsername)) {
    throw new Error('PANCHABINDU_RESET_ADMIN_NEW_USERNAME must match ^[a-z0-9_]{3,40}$.');
  }
  if (requestedPassword && requestedPassword.length < 16) {
    throw new Error('PANCHABINDU_RESET_ADMIN_PASSWORD must be at least 16 characters.');
  }
  if (requestedEmail && (requestedEmail.length > 254 || !EMAIL_PATTERN.test(requestedEmail))) {
    throw new Error('PANCHABINDU_RESET_ADMIN_EMAIL must be a valid email address.');
  }

  const root = url.href.replace(/\/$/, '');
  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
  };
  const rpc = async (name, body) => {
    const response = await fetchImpl(`${root}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`${name} failed (HTTP ${response.status}).`);
    return response.json();
  };

  const state = await rpc('erp_read_runtime_state', {});
  const store = state?.documents?.['erp-admin-store.json'];
  if (!state?.revision || !store || !Array.isArray(store.users) || !Array.isArray(store.roles) || !Array.isArray(store.auditLogs)) {
    throw new Error('Initialized runtime database required before resetting an admin.');
  }

  const target = resolveTargetUser(store.users, requestedTarget);
  const previousUsername = String(target.username);
  const nextUsername = requestedNewUsername || previousUsername;

  if (
    nextUsername !== previousUsername &&
    store.users.some((u) => u.userId !== target.userId && String(u.username || '').trim().toLowerCase() === nextUsername)
  ) {
    throw new Error(`Username "${nextUsername}" is already used by another account.`);
  }
  if (
    requestedEmail &&
    store.users.some((u) => u.userId !== target.userId && String(u.email || '').trim().toLowerCase() === requestedEmail)
  ) {
    throw new Error('PANCHABINDU_RESET_ADMIN_EMAIL is already used by another account.');
  }

  const tempPassword = requestedPassword || crypto.randomBytes(24).toString('base64url');
  const nextTotpSecret = new OTPAuth.Secret({ size: 20 }).base32;
  const now = new Date().toISOString();
  const nextEmail = requestedEmail || target.email;

  const updatedUser = {
    ...target,
    username: nextUsername,
    internalEmailAlias:
      nextUsername !== previousUsername
        ? `${nextUsername}@internal.bongoconsign.local`
        : target.internalEmailAlias,
    ...(requestedEmail ? { email: nextEmail } : {}),
    passwordHash: passwordHash(tempPassword),
    mustChangePassword: true,
    temporaryPasswordExpiresAt: null,
    require2fa: true,
    totpEnrolled: false,
    totpSecretEncrypted: encryptedSecret(nextTotpSecret, masterKey),
    lastUsedTotpStep: null,
    backupCodeHashes: [],
    isActive: true,
    failedLoginAttempts: 0,
    lockedUntilIso: null,
  };

  const auditEntry = {
    id: `aud-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
    actorUserId: 'cli-operator',
    actorUsername: 'cli-recovery',
    actorRole: 'system',
    actionCode: 'CLI_SUPER_ADMIN_RECOVERY_RESET',
    targetType: 'user',
    targetId: String(target.userId),
    summaryBn: `${previousUsername} সুপার অ্যাডমিন অ্যাকাউন্টের পাসওয়ার্ড, লকআউট এবং 2FA এনরোলমেন্ট CLI রিকভারির মাধ্যমে রিসেট করা হয়েছে।`,
    metadata: {
      previousUsername,
      nextUsername,
      emailUpdated: Boolean(requestedEmail),
      generatedPassword: !requestedPassword,
    },
    createdAt: now,
  };

  const updatedUsers = store.users.map((u) => (u.userId === target.userId ? updatedUser : u));
  const updatedStore = {
    ...store,
    users: updatedUsers,
    auditLogs: [auditEntry, ...store.auditLogs],
  };

  const sessionDoc = state?.documents?.['erp-security-sessions.json'];
  const { updatedDoc: updatedSessionsDoc, revokedCount } = revokeTargetSessions(sessionDoc, target.userId, now);
  const changes = {
    'erp-admin-store.json': updatedStore,
    ...(updatedSessionsDoc ? { 'erp-security-sessions.json': updatedSessionsDoc } : {}),
  };

  // Write the one-time credential before committing so a transient network drop
  // after server commit never loses the only copy. Never overwrite an existing file.
  fs.mkdirSync(path.dirname(loginFile), { recursive: true, mode: 0o700 });
  const lines = [
    'PRIVATE PRODUCTION ADMIN RECOVERY CREDENTIALS',
    `Username: ${nextUsername}`,
    `Temporary password: ${tempPassword}`,
    ...(requestedEmail ? [`Email: ${requestedEmail}`] : []),
    `Revoked active sessions: ${revokedCount}`,
    '',
    'Open /admin and sign in with the username and temporary password above.',
    'On first login, set a new permanent password and enroll your authenticator app (2FA).',
    'Delete this file once you have saved your new password and recovery backup codes.',
    'If the command reported an error, check the database before retrying; the commit may have succeeded.',
    '',
  ];
  fs.writeFileSync(loginFile, lines.join('\n'), { flag: 'wx', mode: 0o600 });

  try {
    await rpc('erp_commit_runtime_state', {
      expected_revision: String(state.revision),
      changes,
    });
  } catch {
    throw new Error(`Database update failed or its result is unknown. Keep ${loginFile} private and check the database before retrying.`);
  }

  return { loginFile, username: nextUsername, revokedSessions: revokedCount };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  resetProductionAdmin()
    .then(({ loginFile, username, revokedSessions }) => {
      console.log(`Reset super_admin "${username}" (revoked ${revokedSessions} session(s)). Read the temporary password privately from ${loginFile}.`);
    })
    .catch((error) => {
      console.error(error instanceof Error ? error.message : 'Admin recovery reset failed.');
      process.exitCode = 1;
    });
}
