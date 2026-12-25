// src/lib/admin/admin-store.ts
// Durable admin store: accounts, roles, audit log and order call/note metadata.
// Extracted from phase4a-service.ts so every phase service can share one store.
import crypto from 'node:crypto';
import path from 'node:path';
import { cryptoRandomBase36 } from '../security/secure-id';
import { readLocalJsonStore, writeLocalJsonStore } from '../db/local-json-store';
import { hasDurableRuntimeContext } from '../db/runtime-persistence';
import {
  deriveSeededUserTotpSecret,
  encryptSecretAtRest,
  generateRecoveryBackupCodes,
  generateTotpCode,
  generateUniqueTotpSecret,
  hashPassword,
  hasValidMasterEncryptionKey,
  isAuthBypassEnabled,
  tryDecryptTotpBase32Secret,
  verifyTotpWithReplayGuard,
} from '../security/crypto-session';
import { normalizeEmail, normalizePhone } from '../identity/contact';
import {
  DEFAULT_ROLE_MODULE_PERMISSIONS,
  type ModulePermissionRule,
  type PermissionModuleKey,
  type SystemRoleSlug,
} from '../../types/permissions';

export interface AdminUserAccount {
  userId: string;
  username: string;
  /** Real, deliverable mailbox. Required for every active account (password recovery needs it). */
  email?: string | null;
  /** Contact number in local form 01XXXXXXXXX. */
  phone?: string | null;
  internalEmailAlias: string;
  displayNameBn: string;
  displayNameEn: string;
  roleSlug: SystemRoleSlug;
  vendorId: string | null;
  passwordHash: string; // Salted scrypt hash (never plaintext)
  temporaryPasswordExpiresAt?: string | null;
  mustChangePassword: boolean;
  totpEnrolled: boolean;
  require2fa: boolean;
  pendingTotpSecretEncrypted?: string | null;
  pendingTotpExpiresAt?: string | null;
  totpSecretEncrypted: string; // AES-256-GCM encrypted Base32 secret at rest
  lastUsedTotpStep?: number | null;
  backupCodeHashes?: string[];
  maxDiscountBp: number;
  maskCustomerPiiForVendor: boolean;
  isActive: boolean;
  failedLoginAttempts: number;
  lockedUntilIso: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface SanitizedAdminUserDTO {
  userId: string;
  username: string;
  email: string | null;
  phone: string | null;
  internalEmailAlias: string;
  displayNameBn: string;
  displayNameEn: string;
  roleSlug: SystemRoleSlug;
  vendorId: string | null;
  mustChangePassword: boolean;
  totpEnrolled: boolean;
  require2fa: boolean;
  maxDiscountBp: number;
  maskCustomerPiiForVendor: boolean;
  isActive: boolean;
  failedLoginAttempts: number;
  lockedUntilIso: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface RoleDefinitionRecord {
  roleSlug: SystemRoleSlug;
  nameBn: string;
  nameEn: string;
  isSystem: boolean;
  require2fa: boolean;
  maxDiscountBp: number;
  maskCustomerPiiForVendor: boolean;
  permissions: Record<PermissionModuleKey, ModulePermissionRule>;
}

export interface ImmutableAuditLogRecord {
  id: string;
  actorUserId: string;
  actorUsername: string;
  actorRole: string;
  actionCode: string;
  targetType: 'order' | 'user' | 'role' | 'product' | 'system' | 'customer' | 'settings' | 'review';
  targetId: string;
  summaryBn: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export type ConfirmationCallStatus =
  | 'pending'
  | 'confirmed_yes'
  | 'not_answered_busy'
  | 'cancelled_no'
  | 'call_back_requested';

export interface OrderCallAndNoteMeta {
  orderNo: string;
  callAttempts: number;
  lastCalledAt: string | null;
  callStatus?: ConfirmationCallStatus;
  callStatusNote?: string;
  internalStaffNote: string;
  addressOverrideReason: string | null;
  /**
   * Why staff bypassed the duplicate bKash TrxID / courier ID guard for this order.
   * Optional so orders stored before the guard existed keep loading.
   */
  duplicateOverrideReason?: string | null;
}

export interface AdminPersistentStore {
  users: AdminUserAccount[];
  roles: RoleDefinitionRecord[];
  auditLogs: ImmutableAuditLogRecord[];
  orderMeta: Record<string, OrderCallAndNoteMeta>;
  blacklistedPhones: Record<string, string>; // phone -> reasonBn
  consumedRecoveryTokens?: Record<string, number>;
  twoFactorDefaultOffRepairV3At?: string;
  previewAdminClaimedAt?: string;
}

const ADMIN_DATA_DIR = path.join(process.cwd(), '.data');
const ADMIN_DATA_FILE = path.join(ADMIN_DATA_DIR, 'erp-admin-store.json');

export function isLocalSandboxTwoFactorDisabled(): boolean {
  return process.env.NODE_ENV !== 'production' &&
    process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH === '1' &&
    process.env.PANCHABINDU_SANDBOX_DISABLE_2FA === '1';
}

export function requireTwoFactorByDefault(): boolean {
  return (
    process.env.PANCHABINDU_REQUIRE_2FA_BY_DEFAULT === '1' ||
    process.env.PANCHAGARH_REQUIRE_2FA_BY_DEFAULT === '1'
  ) && !isLocalSandboxTwoFactorDisabled();
}

export const ALL_MODULES: PermissionModuleKey[] = [
  'today_screen',
  'orders',
  'print_engine',
  'packaging',
  'couriers',
  'vendors',
  'vendor_ledger',
  'payouts',
  'catalog',
  'inventory',
  'finance',
  'expenses',
  'promos',
  'messaging',
  'automation',
  'google_sync',
  'settings_control_center',
  'users_security',
  'audit_logs',
];

export function buildDefaultRolePermissions(
  roleSlug: SystemRoleSlug
): Record<PermissionModuleKey, ModulePermissionRule> {
  const matrix = {} as Record<PermissionModuleKey, ModulePermissionRule>;
  const defaults = DEFAULT_ROLE_MODULE_PERMISSIONS[roleSlug];

  for (const mod of ALL_MODULES) {
    const base = defaults?.[mod];
    const isImmutableDelete = mod === 'audit_logs' || mod === 'vendor_ledger';
    matrix[mod] = {
      moduleKey: mod,
      canRead: Boolean(base?.read),
      canCreate: Boolean(base?.create),
      canUpdate: Boolean(base?.update),
      canDelete: isImmutableDelete ? false : Boolean(base?.delete),
      allowedFields: ['*'],
      hiddenFields:
        roleSlug === 'super_admin'
          ? []
          : roleSlug === 'vendor'
            ? [
                'platformMarginPoisha',
                'estimatedNetProfitPoisha',
                'internalStaffNote',
              ]
            : roleSlug === 'marketing_manager'
              ? [
                  'supplierCostPoisha',
                  'snapTotalSupplierPayablePoisha',
                  'platformMarginPoisha',
                  'estimatedNetProfitPoisha',
                ]
              : [
                  'supplierCostPoisha',
                  'platformMarginPoisha',
                  'estimatedNetProfitPoisha',
                ],
      maskedFields:
        roleSlug === 'vendor' ? ['customerPhone', 'streetAddress'] : [],
    };
  }

  return matrix;
}

function getInitialAdminStore(): AdminPersistentStore {
  const require2faByDefault = requireTwoFactorByDefault();
  const adminUsername = isLocalSandboxTwoFactorDisabled()
    ? process.env.PANCHABINDU_SANDBOX_ADMIN_USERNAME?.trim().toLowerCase() || 'admin'
    : 'admin';
  const sandboxBootstrap = (role: 'ADMIN' | 'VENDOR', userId: string, testPassword: string) => {
    if (process.env.NODE_ENV === 'production') throw new Error('Sandbox identity cannot be seeded in production.');
    const password = process.env[`PANCHABINDU_SANDBOX_${role}_PASSWORD`];
    if (process.env.NODE_ENV === 'test') {
      // Legacy test fixtures are ONLY available in the isolated NODE_ENV=test runner.
      return { passwordHash: hashPassword(testPassword), totpSecretEncrypted: encryptSecretAtRest(deriveSeededUserTotpSecret(userId)), firstLogin: false };
    }
    if (isAuthBypassEnabled()) {
      return {
        passwordHash: hashPassword(password && password.length >= 24 ? password : testPassword),
        totpSecretEncrypted: encryptSecretAtRest(deriveSeededUserTotpSecret(userId)),
        firstLogin: false,
      };
    }
    if (!password || password.length < 24) throw new Error('Sandbox bootstrap credentials are required before creating accounts.');
    return { passwordHash: hashPassword(password), totpSecretEncrypted: encryptSecretAtRest(generateUniqueTotpSecret()), firstLogin: true };
  };
  const adminBootstrap = sandboxBootstrap('ADMIN', 'usr-super-admin', 'Admin#2026');
  const vendorBootstrap = sandboxBootstrap('VENDOR', 'usr-vendor-001', 'Vendor#2026');
  const roles: RoleDefinitionRecord[] = [
    {
      roleSlug: 'super_admin',
      nameBn: 'সুপার অ্যাডমিন (Super Admin)',
      nameEn: 'Super Admin',
      isSystem: true,
      require2fa: require2faByDefault,
      maxDiscountBp: 5000, // 50%
      maskCustomerPiiForVendor: false,
      permissions: buildDefaultRolePermissions('super_admin'),
    },
    {
      roleSlug: 'admin',
      nameBn: 'অ্যাডমিন (Admin)',
      nameEn: 'Admin',
      isSystem: true,
      require2fa: require2faByDefault,
      maxDiscountBp: 3000,
      maskCustomerPiiForVendor: false,
      permissions: buildDefaultRolePermissions('admin'),
    },
    {
      roleSlug: 'customer_support',
      nameBn: 'কাস্টমার সাপোর্ট (Customer Support)',
      nameEn: 'Customer Support',
      isSystem: true,
      require2fa: require2faByDefault,
      maxDiscountBp: 1000,
      maskCustomerPiiForVendor: false,
      permissions: buildDefaultRolePermissions('customer_support'),
    },
    {
      roleSlug: 'order_manager',
      nameBn: 'অর্ডার ম্যানেজার (Order Manager)',
      nameEn: 'Order Manager',
      isSystem: true,
      require2fa: require2faByDefault,
      maxDiscountBp: 1000,
      maskCustomerPiiForVendor: false,
      permissions: buildDefaultRolePermissions('order_manager'),
    },
    {
      roleSlug: 'finance_manager',
      nameBn: 'ফাইন্যান্স ম্যানেজার (Finance Manager)',
      nameEn: 'Finance Manager',
      isSystem: true,
      require2fa: require2faByDefault,
      maxDiscountBp: 0,
      maskCustomerPiiForVendor: false,
      permissions: buildDefaultRolePermissions('finance_manager'),
    },
    {
      roleSlug: 'vendor',
      nameBn: 'সাপ্লায়ার / ভেন্ডর (Vendor)',
      nameEn: 'Vendor / Supplier',
      isSystem: true,
      require2fa: require2faByDefault,
      maxDiscountBp: 0,
      maskCustomerPiiForVendor: true,
      permissions: buildDefaultRolePermissions('vendor'),
    },
    {
      roleSlug: 'marketing_manager',
      nameBn: 'মার্কেটিং ম্যানেজার (Marketing)',
      nameEn: 'Marketing Manager',
      isSystem: true,
      require2fa: require2faByDefault,
      maxDiscountBp: 1500, // Max 15% discount without approval
      maskCustomerPiiForVendor: false,
      permissions: buildDefaultRolePermissions('marketing_manager'),
    },
    {
      roleSlug: 'packaging_manager',
      nameBn: 'সাপ্লাই ও প্যাকেজিং ম্যানেজার (Packaging)',
      nameEn: 'Supply & Packaging Manager',
      isSystem: true,
      require2fa: require2faByDefault,
      maxDiscountBp: 0,
      maskCustomerPiiForVendor: false,
      permissions: buildDefaultRolePermissions('packaging_manager'),
    },
  ];

  const users: AdminUserAccount[] = [
    {
      userId: 'usr-super-admin',
      username: adminUsername,
      internalEmailAlias: `${adminUsername}@internal.bongoconsign.local`,
      displayNameBn: 'মুনতাসির শিহাব (সুপার অ্যাডমিন)',
      displayNameEn: 'Muntasir Shihab (Super Admin)',
      roleSlug: 'super_admin',
      vendorId: null,
      passwordHash: adminBootstrap.passwordHash,
      mustChangePassword: adminBootstrap.firstLogin,
      totpEnrolled: !adminBootstrap.firstLogin,
      require2fa: require2faByDefault,
      totpSecretEncrypted: adminBootstrap.totpSecretEncrypted,
      lastUsedTotpStep: null,
      backupCodeHashes: generateRecoveryBackupCodes(4).codeHashes,
      maxDiscountBp: 5000,
      maskCustomerPiiForVendor: false,
      isActive: true,
      failedLoginAttempts: 0,
      lockedUntilIso: null,
      lastLoginAt: '2026-11-06T08:00:00.000Z',
      createdAt: '2026-11-01T00:00:00.000Z',
    },
    {
      userId: 'usr-vendor-001',
      username: 'rupganj_vendor',
      internalEmailAlias: 'rupganj_vendor@internal.bongoconsign.local',
      displayNameBn: 'রূপগঞ্জ উইভার্স (VND-001)',
      displayNameEn: 'Rupganj Weavers (VND-001)',
      roleSlug: 'vendor',
      vendorId: '00000000-0000-4000-8000-000000000901',
      passwordHash: vendorBootstrap.passwordHash,
      mustChangePassword: vendorBootstrap.firstLogin,
      totpEnrolled: !vendorBootstrap.firstLogin,
      require2fa: require2faByDefault,
      totpSecretEncrypted: vendorBootstrap.totpSecretEncrypted,
      lastUsedTotpStep: null,
      backupCodeHashes: generateRecoveryBackupCodes(4).codeHashes,
      maxDiscountBp: 0,
      maskCustomerPiiForVendor: true,
      isActive: true,
      failedLoginAttempts: 0,
      lockedUntilIso: null,
      lastLoginAt: '2026-11-06T07:30:00.000Z',
      createdAt: '2026-11-01T00:00:00.000Z',
    },
    {
      userId: 'usr-marketing-01',
      username: 'marketing_lead',
      internalEmailAlias: 'marketing_lead@internal.bongoconsign.local',
      displayNameBn: 'মুনতাসির শিহাব (মার্কেটিং)',
      displayNameEn: 'Muntasir Shihab (Marketing)',
      roleSlug: 'marketing_manager',
      vendorId: null,
      passwordHash: hashPassword('Market#2026'),
      mustChangePassword: false,
      totpEnrolled: true,
      require2fa: require2faByDefault,
      totpSecretEncrypted: encryptSecretAtRest(
        deriveSeededUserTotpSecret('usr-marketing-01')
      ),
      lastUsedTotpStep: null,
      backupCodeHashes: generateRecoveryBackupCodes(4).codeHashes,
      maxDiscountBp: 1500,
      maskCustomerPiiForVendor: false,
      isActive: true,
      failedLoginAttempts: 0,
      lockedUntilIso: null,
      lastLoginAt: '2026-11-06T07:45:00.000Z',
      createdAt: '2026-11-01T00:00:00.000Z',
    },
    {
      userId: 'usr-packaging-01',
      username: 'packing_lead',
      internalEmailAlias: 'packing_lead@internal.bongoconsign.local',
      displayNameBn: 'মুনতাসির শিহাব (প্যাকেজিং ও কিউসি)',
      displayNameEn: 'Muntasir Shihab (Packaging & QC)',
      roleSlug: 'packaging_manager',
      vendorId: null,
      passwordHash: hashPassword('Pack#2026'),
      mustChangePassword: false,
      totpEnrolled: true,
      require2fa: require2faByDefault,
      totpSecretEncrypted: encryptSecretAtRest(
        deriveSeededUserTotpSecret('usr-packaging-01')
      ),
      lastUsedTotpStep: null,
      backupCodeHashes: generateRecoveryBackupCodes(4).codeHashes,
      maxDiscountBp: 0,
      maskCustomerPiiForVendor: false,
      isActive: true,
      failedLoginAttempts: 0,
      lockedUntilIso: null,
      lastLoginAt: '2026-11-06T07:50:00.000Z',
      createdAt: '2026-11-01T00:00:00.000Z',
    },
    {
      userId: 'usr-first-login-demo',
      username: 'new_staff',
      internalEmailAlias: 'new_staff@internal.bongoconsign.local',
      displayNameBn: 'মুনতাসির শিহাব (নতুন স্টাফ — First Login Gate)',
      displayNameEn: 'Muntasir Shihab (First-Login Gate Demo)',
      roleSlug: 'marketing_manager',
      vendorId: null,
      passwordHash: hashPassword('Temp#2026'),
      mustChangePassword: true,
      totpEnrolled: false,
      require2fa: require2faByDefault,
      totpSecretEncrypted: encryptSecretAtRest(
        deriveSeededUserTotpSecret('usr-first-login-demo')
      ),
      lastUsedTotpStep: null,
      backupCodeHashes: generateRecoveryBackupCodes(4).codeHashes,
      maxDiscountBp: 1000,
      maskCustomerPiiForVendor: false,
      isActive: true,
      failedLoginAttempts: 0,
      lockedUntilIso: null,
      lastLoginAt: null,
      createdAt: '2026-11-06T05:00:00.000Z',
    },
  ];

  const auditLogs: ImmutableAuditLogRecord[] = [
    {
      id: 'aud-initial-1',
      actorUserId: 'usr-super-admin',
      actorUsername: 'admin',
      actorRole: 'super_admin',
      actionCode: 'SYSTEM_BOOTSTRAPPED',
      targetType: 'system',
      targetId: 'bongoconsign-erp',
      summaryBn:
        'কনসাইনমেন্ট ইআরপি সিকিউরিটি, ৪টি মূল রোল এবং ২এফএ গেট সক্রিয় করা হয়েছে।',
      metadata: { rlsEnforced: true, appendOnlyLedger: true },
      createdAt: '2026-11-06T06:00:00.000Z',
    },
  ];

  return {
    // Legacy demonstration accounts must never be activated by a local dev boot.
    // NODE_ENV=test retains the old synthetic fixtures for existing regression tests.
    users: process.env.NODE_ENV === 'test' ? users : users.filter((user) =>
      user.userId === 'usr-super-admin' || user.userId === 'usr-vendor-001'),
    roles,
    auditLogs,
    orderMeta: {
      'ORD-261106-0001': {
        orderNo: 'ORD-261106-0001',
        callAttempts: 1,
        lastCalledAt: '2026-11-06T06:45:00.000Z',
        internalStaffNote: 'গ্রাহক ফোনে অর্ডার কনফার্ম করেছেন, দ্রুত প্যাকিং করুন।',
        addressOverrideReason: null,
      },
      'ORD-261106-0002': {
        orderNo: 'ORD-261106-0002',
        callAttempts: 0,
        lastCalledAt: null,
        internalStaffNote: 'বিকাশ TrxID যাচাই করে কল দিতে হবে।',
        addressOverrideReason: null,
      },
    },
    blacklistedPhones: {
      '01799998888': 'পরপর ৩টি পার্সেল ডেলিভারি ম্যানের কাছ থেকে রিসিভ না করে ফেরত দিয়েছেন।',
    },
    consumedRecoveryTokens: {},
    twoFactorDefaultOffRepairV3At: require2faByDefault ? undefined : new Date().toISOString(),
  };
}

export function readAdminStore(): AdminPersistentStore {
  if (!hasDurableRuntimeContext() && (process.env.NODE_ENV === 'production' || (process.env.NODE_ENV !== 'test' && process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH !== '1'))) throw new Error('ADMIN_IDENTITY_NOT_INTEGRATED: local sandbox identity is disabled.');
  try {
    const parsed = readLocalJsonStore<AdminPersistentStore>(ADMIN_DATA_FILE, {
      arrays: ['users', 'roles', 'auditLogs'], objects: ['orderMeta', 'blacklistedPhones'],
    });
    if (parsed) {
      // Generating demo password hashes on every identity read is expensive and
      // must never replace an existing malformed identity registry with defaults.
      if (!Array.isArray(parsed.users) || !Array.isArray(parsed.roles) || !Array.isArray(parsed.auditLogs)) {
        throw new Error('Invalid admin identity registry.');
      }
      const rawUsers = parsed.users;
      let migratedSecrets = false;
      const localTwoFactorDisabled = isLocalSandboxTwoFactorDisabled();
      const defaultRequire2fa = requireTwoFactorByDefault();
      const shouldApplyDefaultOffRepair = !defaultRequire2fa && !parsed.twoFactorDefaultOffRepairV3At;

      const orderMeta =
        parsed.orderMeta && typeof parsed.orderMeta === 'object' && !Array.isArray(parsed.orderMeta)
          ? parsed.orderMeta
          : ((migratedSecrets = true), {});
      const blacklistedPhones =
        parsed.blacklistedPhones && typeof parsed.blacklistedPhones === 'object' && !Array.isArray(parsed.blacklistedPhones)
          ? parsed.blacklistedPhones
          : ((migratedSecrets = true), {});

      const sanitizedUsers: AdminUserAccount[] = rawUsers.map((u) => {
        const legacy = u as unknown as Record<string, unknown>;
        let passwordHash =
          typeof u.passwordHash === 'string' && u.passwordHash.startsWith('scrypt$')
            ? u.passwordHash
            : '';
        if (!passwordHash) {
          if (process.env.NODE_ENV !== 'test') throw new Error('Legacy plaintext identity cannot be auto-migrated in a sandbox.');
          const legacyPlain =
            typeof legacy.passwordPlainDemo === 'string'
              ? legacy.passwordPlainDemo
              : 'Admin#2026';
          passwordHash = hashPassword(legacyPlain);
          migratedSecrets = true;
        }

        const hasEncryptedPrefix =
          typeof u.totpSecretEncrypted === 'string' &&
          u.totpSecretEncrypted.startsWith('enc:v1:');
        const hasEncryptionKey = hasValidMasterEncryptionKey();
        const decryptedBase32 =
          hasEncryptedPrefix && hasEncryptionKey
            ? tryDecryptTotpBase32Secret(u.totpSecretEncrypted)
            : null;
        let totpSecretEncrypted =
          hasEncryptedPrefix && (!hasEncryptionKey || decryptedBase32)
            ? u.totpSecretEncrypted
            : '';
        let totpEnrolled = Boolean(u.totpEnrolled);
        let lastUsedTotpStep = u.lastUsedTotpStep ?? null;

        if (!totpSecretEncrypted && hasEncryptionKey) {
          totpSecretEncrypted = encryptSecretAtRest(generateUniqueTotpSecret());
          totpEnrolled = false;
          lastUsedTotpStep = null;
          migratedSecrets = true;
        }

        if ('passwordPlainDemo' in legacy || 'totpSecretDemo' in legacy) {
          migratedSecrets = true;
        }

        const bypassGate =
          isAuthBypassEnabled() &&
          (u.userId === 'usr-super-admin' || u.userId === 'usr-vendor-001');
        // Preserve explicitly enabled 2FA enrollments; only bypass unconfigured login gates during local auth bypass.
        let require2fa = bypassGate
          ? Boolean(u.require2fa && totpEnrolled)
          : (u.require2fa ?? defaultRequire2fa);
        if (shouldApplyDefaultOffRepair && require2fa) {
          require2fa = false;
        }
        if (require2fa !== u.require2fa) migratedSecrets = true;

        return {
          userId: u.userId,
          username: u.username,
          email: normalizeEmail(u.email),
          phone: normalizePhone(u.phone),
          internalEmailAlias: u.internalEmailAlias,
          displayNameBn: u.displayNameBn,
          displayNameEn: u.displayNameEn,
          roleSlug: u.roleSlug,
          vendorId: u.vendorId,
          passwordHash,
          temporaryPasswordExpiresAt: u.temporaryPasswordExpiresAt ?? null,
          mustChangePassword: bypassGate ? false : Boolean(u.mustChangePassword),
          totpEnrolled: bypassGate ? true : totpEnrolled,
          require2fa,
          totpSecretEncrypted,
          pendingTotpSecretEncrypted: u.pendingTotpSecretEncrypted ?? null,
          pendingTotpExpiresAt: u.pendingTotpExpiresAt ?? null,
          lastUsedTotpStep,
          backupCodeHashes: Array.isArray(u.backupCodeHashes)
            ? u.backupCodeHashes
            : [],
          maxDiscountBp: u.maxDiscountBp ?? 0,
          maskCustomerPiiForVendor: Boolean(u.maskCustomerPiiForVendor),
          isActive: u.isActive ?? true,
          failedLoginAttempts: u.failedLoginAttempts ?? 0,
          lockedUntilIso: u.lockedUntilIso ?? null,
          lastLoginAt: u.lastLoginAt ?? null,
          createdAt: u.createdAt ?? new Date().toISOString(),
        };
      });

      const baseRoles = localTwoFactorDisabled || shouldApplyDefaultOffRepair
        ? parsed.roles.map((role) => {
            if (!role.require2fa) return role;
            migratedSecrets = true;
            return { ...role, require2fa: false };
          })
        : [...parsed.roles];

      // Ensure new built-in system roles exist on pre-existing stores without overwriting custom overrides.
      const existingRoleSlugs = new Set(baseRoles.map((r) => r.roleSlug));
      const extraSystemRoles: Array<{ roleSlug: SystemRoleSlug; nameBn: string; nameEn: string; maxDiscountBp: number }> = [
        { roleSlug: 'admin', nameBn: 'অ্যাডমিন (Admin)', nameEn: 'Admin', maxDiscountBp: 3000 },
        { roleSlug: 'customer_support', nameBn: 'কাস্টমার সাপোর্ট (Customer Support)', nameEn: 'Customer Support', maxDiscountBp: 1000 },
        { roleSlug: 'order_manager', nameBn: 'অর্ডার ম্যানেজার (Order Manager)', nameEn: 'Order Manager', maxDiscountBp: 1000 },
        { roleSlug: 'finance_manager', nameBn: 'ফাইন্যান্স ম্যানেজার (Finance Manager)', nameEn: 'Finance Manager', maxDiscountBp: 0 },
      ];
      for (const spec of extraSystemRoles) {
        if (!existingRoleSlugs.has(spec.roleSlug)) {
          baseRoles.push({
            roleSlug: spec.roleSlug,
            nameBn: spec.nameBn,
            nameEn: spec.nameEn,
            isSystem: true,
            require2fa: localTwoFactorDisabled ? false : defaultRequire2fa,
            maxDiscountBp: spec.maxDiscountBp,
            maskCustomerPiiForVendor: false,
            permissions: buildDefaultRolePermissions(spec.roleSlug),
          });
          migratedSecrets = true;
        }
      }
      const roles = baseRoles;

      let twoFactorDefaultOffRepairV3At = parsed.twoFactorDefaultOffRepairV3At;
      if (shouldApplyDefaultOffRepair) {
        twoFactorDefaultOffRepairV3At = new Date().toISOString();
        migratedSecrets = true;
      }

      const store: AdminPersistentStore = {
        users: sanitizedUsers,
        roles,
        auditLogs: parsed.auditLogs,
        orderMeta,
        blacklistedPhones,
        ...(parsed.consumedRecoveryTokens && typeof parsed.consumedRecoveryTokens === 'object'
          ? { consumedRecoveryTokens: parsed.consumedRecoveryTokens }
          : {}),
        ...(twoFactorDefaultOffRepairV3At ? { twoFactorDefaultOffRepairV3At } : {}),
        ...(typeof parsed.previewAdminClaimedAt === 'string'
          ? { previewAdminClaimedAt: parsed.previewAdminClaimedAt }
          : {}),
      };

      if (migratedSecrets) {
        writeAdminStore(store);
      }
      return store;
    }
  } catch (err) {
    const errName = err instanceof Error ? err.name : 'UnknownError';
    const errCode = (err as { code?: string })?.code ?? 'NONE';
    console.error(`[admin-store] readAdminStore failed (${errName}/${errCode})`);
    throw new Error('Admin identity store is unavailable.', { cause: err });
  }

  const initial = getInitialAdminStore();
  writeAdminStore(initial);
  return initial;
}

export function writeAdminStore(store: AdminPersistentStore): void {
  writeLocalJsonStore(ADMIN_DATA_FILE, store);
}

export function sanitizeUserAccount(u: AdminUserAccount): SanitizedAdminUserDTO {
  return {
    userId: u.userId,
    username: u.username,
    email: normalizeEmail(u.email),
    phone: normalizePhone(u.phone),
    internalEmailAlias: u.internalEmailAlias,
    displayNameBn: u.displayNameBn,
    displayNameEn: u.displayNameEn,
    roleSlug: u.roleSlug,
    vendorId: u.vendorId,
    mustChangePassword: u.mustChangePassword,
    totpEnrolled: u.totpEnrolled,
    require2fa: u.require2fa,
    maxDiscountBp: u.maxDiscountBp,
    maskCustomerPiiForVendor: u.maskCustomerPiiForVendor,
    isActive: u.isActive,
    failedLoginAttempts: u.failedLoginAttempts,
    lockedUntilIso: u.lockedUntilIso,
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
  };
}

export function appendImmutableAuditLog(
  store: AdminPersistentStore,
  entry: Omit<ImmutableAuditLogRecord, 'id' | 'createdAt'>
): ImmutableAuditLogRecord {
  const record: ImmutableAuditLogRecord = {
    id: `aud-${Date.now()}-${cryptoRandomBase36(6)}`,
    createdAt: new Date().toISOString(),
    ...entry,
  };
  // Append-only: unshift for newest-first display, never mutate or delete existing items
  store.auditLogs.unshift(record);
  return record;
}


/**
 * Helper to generate the current genuine RFC 6238 6-digit TOTP code for a user.
 * Used by automated tests and local sandbox verification.
 */
export function getCurrentTotpCodeForUser(
  userIdOrUsername: string,
  timestampMs: number = Date.now()
): string {
  const store = readAdminStore();
  const clean = userIdOrUsername.trim().toLowerCase();
  const user = store.users.find(
    (u) => u.userId.toLowerCase() === clean || u.username.toLowerCase() === clean
  );
  const base32 =
    (user ? tryDecryptTotpBase32Secret(user.totpSecretEncrypted) : null) ??
    deriveSeededUserTotpSecret(userIdOrUsername);
  return generateTotpCode(base32, timestampMs);
}

/**
 * Verifies a user's RFC 6238 TOTP code (or recovery backup code) with replay protection.
 */
export function verifyAdminActorTotp(
  userIdOrUsername: string,
  totpCode: string,
  options?: { enforceReplayGuard?: boolean; timestampMs?: number }
): { valid: boolean; reasonBn?: string } {
  const store = readAdminStore();
  const clean = userIdOrUsername.trim().toLowerCase();
  const user = store.users.find(
    (u) => u.userId.toLowerCase() === clean || u.username.toLowerCase() === clean
  );
  if (!user) {
    return { valid: false, reasonBn: 'ইউজার খুঁজে পাওয়া যায়নি।' };
  }
  const base32 = tryDecryptTotpBase32Secret(user.totpSecretEncrypted);
  if (!base32) {
    return { valid: false, reasonBn: 'TOTP সিক্রেট যাচাই করা যায়নি। অনুগ্রহ করে 2FA পুনরায় সেটআপ করুন।' };
  }
  const enforceReplay = options?.enforceReplayGuard ?? false;
  const check = verifyTotpWithReplayGuard({
    base32Secret: base32,
    token: totpCode,
    lastUsedStep: enforceReplay ? user.lastUsedTotpStep : null,
    backupCodeHashes: user.backupCodeHashes,
    timestampMs: options?.timestampMs,
  });

  if (!check.valid) {
    return { valid: false, reasonBn: check.reasonBn };
  }

  if (check.usedBackupCodeHash && user.backupCodeHashes) {
    user.backupCodeHashes = user.backupCodeHashes.filter(
      (h) => h !== check.usedBackupCodeHash
    );
    writeAdminStore(store);
  } else if (enforceReplay && check.matchedStep !== undefined) {
    user.lastUsedTotpStep = check.matchedStep;
    writeAdminStore(store);
  }

  return { valid: true };
}
