import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const seedPath = path.join(root, 'scripts', 'database', 'runtime-state-seed.json');

function requiredEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

function requiredSupabaseUrl() {
  const value = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL)?.trim();
  if (!value) throw new Error('SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL is required.');
  return value;
}

function projectUrl(raw) {
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('SUPABASE_URL / NEXT_PUBLIC_SUPABASE_URL must be a plain HTTPS project URL.');
  }
  return url.href.replace(/\/$/, '');
}

function bootstrapPassword(primaryName, fallbackName) {
  const value = (process.env[primaryName] || process.env[fallbackName] || '').trim();
  if (!value) return null;
  if (value.length < 16 || /^0+$/.test(value) || /placeholder|replace|your-|changeme/i.test(value)) {
    throw new Error(`${primaryName} (or ${fallbackName}) must be a non-placeholder password of at least 16 characters.`);
  }
  return value;
}

function bootstrapEmail(primaryName, fallbackName) {
  const value = (process.env[primaryName] || process.env[fallbackName] || '').trim().toLowerCase();
  if (!value) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : null;
}

function requireTwoFactorByDefault() {
  return (
    process.env.PANCHABINDU_REQUIRE_2FA_BY_DEFAULT === '1' ||
    process.env.PANCHAGARH_REQUIRE_2FA_BY_DEFAULT === '1'
  );
}

function getValidMasterKey({ required }) {
  const value = process.env.CREDENTIALS_ENCRYPTION_KEY?.trim();
  if (!value) {
    if (required) throw new Error('CREDENTIALS_ENCRYPTION_KEY is required.');
    return null;
  }
  if (value.length < 32 || /^0+$/.test(value) || /placeholder|replace|your-/i.test(value)) {
    if (required) {
      throw new Error('CREDENTIALS_ENCRYPTION_KEY must be a non-placeholder key of at least 32 characters.');
    }
    return null;
  }
  return value;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$8$1$${salt.toString('hex')}$${derived.toString('hex')}`;
}

function encryptSecret(secret, masterKey) {
  const key = crypto.createHmac('sha256', masterKey).update('panchagarh-kdf-v1:aes-256-gcm-at-rest').digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return `enc:v1:${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${ciphertext.toString('hex')}`;
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function toBase32(bytes) {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function createBootstrapUsers(documents) {
  const adminPassword = bootstrapPassword(
    'PANCHABINDU_BOOTSTRAP_ADMIN_PASSWORD',
    'PANCHAGARH_BOOTSTRAP_ADMIN_PASSWORD'
  );
  const vendorPassword = bootstrapPassword(
    'PANCHABINDU_BOOTSTRAP_VENDOR_PASSWORD',
    'PANCHAGARH_BOOTSTRAP_VENDOR_PASSWORD'
  );
  const adminEmail = bootstrapEmail(
    'PANCHABINDU_BOOTSTRAP_ADMIN_EMAIL',
    'PANCHAGARH_BOOTSTRAP_ADMIN_EMAIL'
  );
  const vendorEmail = bootstrapEmail(
    'PANCHABINDU_BOOTSTRAP_VENDOR_EMAIL',
    'PANCHAGARH_BOOTSTRAP_VENDOR_EMAIL'
  );
  if (!adminPassword && !vendorPassword) return null;
  const masterKey = getValidMasterKey({ required: true });
  const now = new Date().toISOString();
  const require2faDefault = requireTwoFactorByDefault();
  const totpSecret = () => encryptSecret(toBase32(crypto.randomBytes(20)), masterKey);
  const common = {
    mustChangePassword: true,
    totpEnrolled: false,
    require2fa: require2faDefault,
    lastUsedTotpStep: null,
    backupCodeHashes: [],
    isActive: true,
    failedLoginAttempts: 0,
    lockedUntilIso: null,
    lastLoginAt: null,
    createdAt: now,
  };
  const users = [];
  if (adminPassword) {
    users.push({
      ...common,
      userId: 'usr-super-admin',
      username: 'admin',
      ...(adminEmail ? { email: adminEmail } : {}),
      internalEmailAlias: 'admin@internal.bongoconsign.local',
      displayNameBn: 'সুপার অ্যাডমিন',
      displayNameEn: 'Super Admin',
      roleSlug: 'super_admin',
      vendorId: null,
      passwordHash: hashPassword(adminPassword),
      totpSecretEncrypted: totpSecret(),
      maxDiscountBp: 5000,
      maskCustomerPiiForVendor: false,
    });
  }
  if (vendorPassword) {
    users.push({
      ...common,
      userId: 'usr-vendor-001',
      username: 'rupganj_vendor',
      ...(vendorEmail ? { email: vendorEmail } : {}),
      internalEmailAlias: 'rupganj_vendor@internal.bongoconsign.local',
      displayNameBn: 'রূপগঞ্জ উইভার্স',
      displayNameEn: 'Rupganj Weavers',
      roleSlug: 'vendor',
      vendorId: '00000000-0000-4000-8000-000000000901',
      passwordHash: hashPassword(vendorPassword),
      totpSecretEncrypted: totpSecret(),
      maxDiscountBp: 0,
      maskCustomerPiiForVendor: true,
    });
  }
  const adminStore = documents['erp-admin-store.json'];
  adminStore.users = users;
  adminStore.roles = adminStore.roles.map((role) => ({ ...role, require2fa: require2faDefault }));
  if (!require2faDefault) {
    adminStore.twoFactorDefaultOffRepairV3At = now;
  }
  return users;
}

function repairExistingAdminStore(adminStore) {
  if (!adminStore || typeof adminStore !== 'object') return false;
  let changed = false;
  const masterKey = getValidMasterKey({ required: false });
  const adminEmail = bootstrapEmail(
    'PANCHABINDU_BOOTSTRAP_ADMIN_EMAIL',
    'PANCHAGARH_BOOTSTRAP_ADMIN_EMAIL'
  );
  const vendorEmail = bootstrapEmail(
    'PANCHABINDU_BOOTSTRAP_VENDOR_EMAIL',
    'PANCHAGARH_BOOTSTRAP_VENDOR_EMAIL'
  );
  const shouldApplyDefaultOffRepair =
    !requireTwoFactorByDefault() && !adminStore.twoFactorDefaultOffRepairV3At;

  if (Array.isArray(adminStore.users)) {
    for (const user of adminStore.users) {
      if (
        typeof user.totpSecretEncrypted !== 'string' ||
        !user.totpSecretEncrypted.startsWith('enc:v1:')
      ) {
        if (masterKey) {
          user.totpSecretEncrypted = encryptSecret(toBase32(crypto.randomBytes(20)), masterKey);
          user.totpEnrolled = false;
          user.lastUsedTotpStep = null;
          changed = true;
        }
      }
      if (shouldApplyDefaultOffRepair && user.require2fa) {
        user.require2fa = false;
        changed = true;
      }
      if (user.userId === 'usr-super-admin' && !user.email && adminEmail) {
        user.email = adminEmail;
        changed = true;
      }
      if (user.userId === 'usr-vendor-001' && !user.email && vendorEmail) {
        user.email = vendorEmail;
        changed = true;
      }
    }
  }
  if (shouldApplyDefaultOffRepair && Array.isArray(adminStore.roles)) {
    for (const role of adminStore.roles) {
      if (role.require2fa) {
        role.require2fa = false;
        changed = true;
      }
    }
  }
  if (shouldApplyDefaultOffRepair) {
    adminStore.twoFactorDefaultOffRepairV3At = new Date().toISOString();
    changed = true;
  }
  return changed;
}

async function rpc(rootUrl, serviceKey, name, body) {
  const response = await fetch(`${rootUrl}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(`${name} returned invalid JSON (HTTP ${response.status}).`);
  }
  if (!response.ok) {
    throw new Error(`${name} failed (HTTP ${response.status}): ${data?.message || data?.hint || text || 'unknown error'}`);
  }
  return data;
}

const serviceKey = requiredEnv('SUPABASE_SERVICE_ROLE_KEY');
const rootUrl = projectUrl(requiredSupabaseUrl());
const documents = JSON.parse(await fs.readFile(seedPath, 'utf8'));
const current = await rpc(rootUrl, serviceKey, 'erp_read_runtime_state', {});

if (current?.revision && current?.documents) {
  const adminStore = current.documents['erp-admin-store.json'];
  const existingUsers = adminStore?.users;
  if (Array.isArray(existingUsers) && existingUsers.length > 0) {
    const repaired = repairExistingAdminStore(adminStore);
    if (repaired) {
      await rpc(rootUrl, serviceKey, 'erp_commit_runtime_state', {
        expected_revision: String(current.revision),
        changes: { 'erp-admin-store.json': adminStore },
      });
      console.log(`Repaired existing runtime admin store at revision ${current.revision} (TOTP/2FA default-off alignment).`);
    } else {
      console.log(`Runtime state already initialized at revision ${current.revision}; existing accounts were preserved.`);
    }
    process.exit(0);
  }
  const users = createBootstrapUsers(current.documents);
  if (!users) {
    console.log(`Runtime state already initialized at revision ${current.revision}; no bootstrap passwords were supplied.`);
    process.exit(0);
  }
  await rpc(rootUrl, serviceKey, 'erp_commit_runtime_state', {
    expected_revision: String(current.revision),
    changes: { 'erp-admin-store.json': current.documents['erp-admin-store.json'] },
  });
  console.log(`Added ${users.length} bootstrap account(s) with 2FA ${requireTwoFactorByDefault() ? 'enabled' : 'disabled'} by default.`);
  process.exit(0);
}

createBootstrapUsers(documents);
await rpc(rootUrl, serviceKey, 'erp_initialize_runtime_state', {
  initial_documents: documents,
});
console.log('Initialized the empty production runtime state without overwriting existing data.');
